import { beforeAll, expect, it, vi } from 'vitest';
import { createHandler } from './handler.ts';
import { toBase64Url } from './webpush.ts';

const PHONE = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
let publicKey: string;
let privateKey: string;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
  publicKey = toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!;
});

const message = (id: number, endpoint: string) => ({
  id,
  kind: 'reminder',
  prayer_id: '00000000-0000-4000-8000-000000000001',
  details: {},
  expires_at: new Date(Date.now() + 900_000).toISOString(),
  endpoint,
  p256dh: PHONE,
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  timezone: 'Europe/London',
  hide_details: false,
  beacon: { salah_name: 'Asr', location_name: 'Library', iqamah_time: new Date(Date.now() + 900_000).toISOString(), attendee_count: 2 },
});

function setUp(waiting: ReturnType<typeof message>[], service: (url: string) => number | Error) {
  const calls: { url: string; init: RequestInit; args?: Record<string, unknown> }[] = [];
  const queue = [...waiting];
  const send = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.startsWith('https://db.test')) {
      const args = JSON.parse(init.body as string);
      calls.push({ url: url.split('/').pop()!, init, args });
      if (args.key !== 'right') return new Response('{"message":"Not allowed."}', { status: 403 });
      return Response.json(url.endsWith('claim_push') ? queue.splice(0, args.most) : null);
    }
    calls.push({ url, init });
    const result = service(url);
    if (result instanceof Error) throw result;
    return new Response(null, { status: result });
  });
  const handler = createHandler({ supabaseUrl: 'https://db.test', secretKey: 'sb_secret_x', publicKey, privateKey, appUrl: 'https://app.test/' }, send as typeof fetch);
  const call = (key: string | null = 'right') => handler(new Request('https://fn.test', { method: 'POST', headers: key ? { 'x-push-key': key } : {} }));
  return { call, calls, finished: () => calls.find((c) => c.url === 'finish_push')?.args };
}

it('sends, and reports what happened to each', async () => {
  const at = 'https://fcm.googleapis.com/';
  const outcomes: Record<string, number | Error> = { ok: 201, gone: 410, missing: 404, busy: 429, down: 503, refused: 400, cut: new TypeError('network') };
  const names = Object.keys(outcomes);
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { call, finished } = setUp(names.map((name, i) => message(i, at + name)), (url) => outcomes[url.slice(at.length)]);
  expect(await (await call()).json()).toEqual({ handled: 7 });
  const ids = (list: unknown) => (list as number[]).map((i) => names[i]).sort();
  const { done, retry, gone, sent } = finished()!;
  expect(ids(done)).toEqual(['ok', 'refused']);
  expect(ids(retry)).toEqual(['busy', 'cut', 'down']);
  expect(ids(gone)).toEqual(['gone', 'missing']);
  expect(sent).toBe(1);
  // An address is personal, so it never reaches the logs.
  expect(JSON.stringify(quiet.mock.calls)).not.toContain('/refused');
  quiet.mockRestore();
});

it('sends what push services ask for', async () => {
  const { call, calls } = setUp([message(1, 'https://web.push.apple.com/a'), message(2, 'https://web.push.apple.com/b')], () => 201);
  await call();
  const [first, second] = calls.filter((c) => c.url.includes('apple')).map((c) => c.init.headers as Record<string, string>);
  expect(first.topic).toMatch(/^[\w-]{32}$/);
  expect(Number(first.ttl)).toBeGreaterThan(800);
  expect(first).toMatchObject({ 'content-encoding': 'aes128gcm', urgency: 'high' });
  expect(second.authorization).toBe(first.authorization);
});

it('never contacts any other address', async () => {
  const { call, calls, finished } = setUp([message(1, 'https://169.254.169.254/latest')], () => 201);
  await call();
  expect(calls.map((c) => c.url)).toEqual(['claim_push', 'finish_push']);
  expect(finished()!.gone).toEqual([1]);
});

it('only answers the database', async () => {
  const { call, calls } = setUp([message(1, 'https://fcm.googleapis.com/a')], () => 201);
  expect((await call(null)).status).toBe(403);
  expect((await call('wrong')).status).toBe(403);
  expect(calls.map((c) => c.url)).toEqual(['claim_push']);
});

it('does a limited amount in one go', async () => {
  const many = Array.from({ length: 650 }, (_, i) => message(i, `https://fcm.googleapis.com/${i}`));
  const { call } = setUp(many, () => 201);
  expect(await (await call()).json()).toEqual({ handled: 500 });
});
