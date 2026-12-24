// Encrypts and signs a message for a browser's push service, with the platform's own cryptography:
// RFC 8291 (encryption), RFC 8188 (its container) and RFC 8292 (the signature, "VAPID").

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface SigningKeys {
  /** The public key as the browser wants it: base64url, uncompressed. */
  publicKey: string;
  privateKey: CryptoKey;
  /** Who's sending, for the push service to contact: a web or mailto address. */
  subject: string;
}

type Bytes = Uint8Array<ArrayBuffer>;

const text = (s: string): Bytes => new TextEncoder().encode(s);

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export const fromBase64Url = (s: string): Bytes =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const P256 = { name: 'ECDH', namedCurve: 'P-256' };
const RECORD_SIZE = 4096;

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** `fixed` is only for checking against the example in the standard; both must be new every time. */
export async function encrypt(message: string, to: Subscription, fixed?: { keys: CryptoKeyPair; salt: Bytes }): Promise<Bytes> {
  const phoneKey = fromBase64Url(to.p256dh);
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(P256, false, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ourKey = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));

  const theirs = await crypto.subtle.importKey('raw', phoneKey, P256, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, keys.privateKey, 256));
  const secret = await hkdf(shared, fromBase64Url(to.auth), join(text('WebPush: info\0'), phoneKey, ourKey), 32);
  const [contentKey, nonce] = await Promise.all([
    hkdf(secret, salt, text('Content-Encoding: aes128gcm\0'), 16),
    hkdf(secret, salt, text('Content-Encoding: nonce\0'), 12),
  ]);

  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // The 2 marks the last (here, only) record.
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(text(message), new Uint8Array([2])));

  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return join(salt, size, new Uint8Array([ourKey.length]), ourKey, new Uint8Array(sealed));
}

/** Reads the pair made by scripts/push-keys.mjs. */
export async function signingKeys(publicKey: string, privateKey: string, subject: string): Promise<SigningKeys> {
  const point = fromBase64Url(publicKey);
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33, 65)), d: privateKey };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { publicKey, privateKey: key, subject };
}

const HOURS_VALID = 12;

/** Signed for one push service, and good for many messages to it. */
export async function authorization(endpoint: string, keys: SigningKeys, now = Date.now()): Promise<string> {
  const part = (value: unknown) => toBase64Url(text(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + HOURS_VALID * 3600, sub: keys.subject };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, text(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** The browsers' own services. The database checks this too; a made-up address must never be contacted. */
export function isPushService(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    /^(fcm\.googleapis\.com|(.+\.)?push\.apple\.com|(.+\.)?push\.services\.mozilla\.com|(.+\.)?notify\.windows\.com)$/.test(url.hostname)
  );
}
