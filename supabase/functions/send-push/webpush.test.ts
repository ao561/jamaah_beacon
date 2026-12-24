import { describe, expect, it } from 'vitest';
import { authorization, encrypt, fromBase64Url, isPushService, signingKeys, toBase64Url } from './webpush.ts';

// RFC 8291, section 5 and appendix A.
const EXAMPLE = {
  text: 'When I grow up, I want to be a watermelon',
  serverPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  serverPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  phonePublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

async function exampleKeys(): Promise<CryptoKeyPair> {
  const point = fromBase64Url(EXAMPLE.serverPublic);
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)) };
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  return {
    publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: EXAMPLE.serverPrivate }, curve, false, ['deriveBits']),
  };
}

const phone = { endpoint: 'https://fcm.googleapis.com/x', p256dh: EXAMPLE.phonePublic, auth: EXAMPLE.auth };

it("matches the standard's own example exactly", async () => {
  const sealed = await encrypt(EXAMPLE.text, phone, { keys: await exampleKeys(), salt: fromBase64Url(EXAMPLE.salt) });
  expect(toBase64Url(sealed)).toBe(EXAMPLE.message);
});

it('never repeats itself', async () => {
  expect(toBase64Url(await encrypt('x', phone))).not.toBe(toBase64Url(await encrypt('x', phone)));
});

it('signs for the push service it is sent to', async () => {
  const keys = await signingKeys(EXAMPLE.serverPublic, EXAMPLE.serverPrivate, 'https://app.test');
  const header = await authorization('https://web.push.apple.com/abc', keys, Date.UTC(2026, 11, 24));
  const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
  const [head, claims, signature] = token.split('.');
  const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
  expect(read(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
  expect(read(claims)).toEqual({ aud: 'https://web.push.apple.com', exp: Date.UTC(2026, 11, 24, 12) / 1000, sub: 'https://app.test' });
  expect(key).toBe(EXAMPLE.serverPublic);
  const check = await crypto.subtle.importKey('raw', fromBase64Url(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(`${head}.${claims}`);
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, check, fromBase64Url(signature), signed)).toBe(true);
});

describe('isPushService', () => {
  it.each(['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/Q', 'https://updates.push.services.mozilla.com/wpush/v2/g', 'https://wns2-ln2p.notify.windows.com/w/?token=x'])(
    'allows %s',
    (url) => expect(isPushService(url)).toBe(true),
  );
  it.each(['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://notpush.apple.com.test/', 'nonsense'])(
    'refuses %s',
    (url) => expect(isPushService(url)).toBe(false),
  );
});
