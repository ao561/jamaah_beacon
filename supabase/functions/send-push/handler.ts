// Collects the messages that are due from the database, sends them, and reports back.

import { write, type Claimed } from './messages.ts';
import { authorization, encrypt, isPushService, signingKeys, type SigningKeys } from './webpush.ts';

export interface Settings {
  supabaseUrl: string;
  /** The project's secret key: only this program may collect messages. */
  secretKey: string;
  publicKey: string;
  privateKey: string;
  /** The app's address, which notifications open. */
  appUrl: string;
}

/** Each call may use 2 seconds of processor time. 200 messages took under 0.1 s on a laptop, so this leaves plenty. */
const BATCH = 100;
const BATCHES = 5;
const AT_ONCE = 20;
const TIMEOUT_MS = 10_000;

type Outcome = 'sent' | 'drop' | 'retry' | 'gone';

export function createHandler(settings: Settings, send: typeof fetch = fetch) {
  let keys: Promise<SigningKeys> | null = null;
  const appUrl = settings.appUrl.replace(/\/+$/, '');

  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const legacy = settings.secretKey.startsWith('eyJ');
    const response = await send(`${settings.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: settings.secretKey,
        ...(legacy ? { authorization: `Bearer ${settings.secretKey}` } : {}),
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.text();
    if (!response.ok) throw Object.assign(new Error(`${fn}: ${response.status} ${body.slice(0, 200)}`), { status: response.status });
    return (body ? JSON.parse(body) : null) as T;
  }

  async function deliver(m: Claimed, signatures: Map<string, Promise<string>>): Promise<Outcome> {
    if (!isPushService(m.endpoint)) return 'gone';
    const message = write(m);
    if (!message) return 'drop';

    const about = m.kind === 'series' || m.kind === 'ended' ? m.beacon?.id : m.prayer_id;
    const navigate = m.kind === 'report' ? `${appUrl}/?reports` : about ? `${appUrl}/?b=${about}` : `${appUrl}/`;
    // Laid out so that newer iPhones can show it by themselves ("declarative web push"). Everywhere
    // else the app's service worker reads the same thing.
    const payload = JSON.stringify({
      web_push: 8030,
      notification: { title: message.title, body: message.body, navigate, tag: message.tag, lang: 'en' },
    });
    const origin = new URL(m.endpoint).origin;
    if (!signatures.has(origin)) signatures.set(origin, keys!.then((k) => authorization(m.endpoint, k)));

    let status: number;
    try {
      const response = await send(m.endpoint, {
        method: 'POST',
        headers: {
          authorization: await signatures.get(origin)!,
          'content-type': 'application/octet-stream',
          'content-encoding': 'aes128gcm',
          ttl: String(Math.max(60, Math.round((Date.parse(m.expires_at) - Date.now()) / 1000))),
          // Anything less can wait until the phone is next picked up.
          urgency: 'high',
          // Replaces an older one still on its way. At most 32 characters, which is an id without its dashes.
          topic: `${message.tag.endsWith('-joins') ? 'j' : m.kind === 'report' ? 'r' : ''}${(m.kind === 'update' ? m.details.update_id! : m.prayer_id).replaceAll('-', '')}`.slice(0, 32),
        },
        body: await encrypt(payload, m),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      await response.body?.cancel();
    } catch {
      return 'retry';
    }
    if (status >= 200 && status < 300) return 'sent';
    if (status === 404 || status === 410) return 'gone';
    if (status === 429 || status >= 500) return 'retry';
    // Ours to fix, so it has to show in the logs. Never log the address: it's personal.
    console.error(`Push service ${new URL(m.endpoint).hostname} refused a message: ${status}`);
    return 'drop';
  }

  async function sendBatch(key: string, signatures: Map<string, Promise<string>>): Promise<number> {
    const waiting = await rpc<Claimed[]>('claim_push', { key, most: BATCH });
    if (waiting.length === 0) return 0;
    const results: Record<Outcome, number[]> = { sent: [], drop: [], retry: [], gone: [] };
    const rest = [...waiting];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let m = rest.shift(); m; m = rest.shift()) {
          // One bad message must not hold up the others.
          const outcome = await deliver(m, signatures).catch((err: unknown): Outcome => {
            console.error('Message not sent', err instanceof Error ? err.message : err);
            return 'drop';
          });
          results[outcome].push(m.id);
        }
      }),
    );
    await rpc('finish_push', {
      key,
      done: [...results.sent, ...results.drop],
      retry: results.retry,
      gone: results.gone,
      sent: results.sent.length,
    });
    return waiting.length;
  }

  return async (request: Request): Promise<Response> => {
    const key = request.headers.get('x-push-key');
    if (request.method !== 'POST' || !key) return new Response('Not allowed', { status: 403 });
    try {
      keys ??= signingKeys(settings.publicKey, settings.privateKey, appUrl);
      await keys;
      const signatures = new Map<string, Promise<string>>();
      let handled = 0;
      for (let i = 0; i < BATCHES; i++) {
        const count = await sendBatch(key, signatures);
        handled += count;
        if (count < BATCH) break;
      }
      return Response.json({ handled });
    } catch (err) {
      const status = (err as { status?: number }).status;
      // The database refused the key.
      if (status === 401 || status === 403) return new Response('Not allowed', { status: 403 });
      keys = null;
      console.error('Sending failed', err instanceof Error ? err.message : err);
      return new Response('Failed', { status: 500 });
    }
  };
}
