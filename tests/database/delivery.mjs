// From the database to the phone: the real functions and the real sender, with phones that decrypt what they get.
import crypto from 'node:crypto';
import { createHandler } from '../../supabase/functions/send-push/handler.ts';
import { fromBase64Url as un64, toBase64Url as b64 } from '../../supabase/functions/send-push/webpush.ts';
import { at, beacon, create, follows, holding, join, phone, pushKey, queue, resetLimits, save, skipWaiting, update } from './beacons.mjs';
import { check, db, query, value } from './database.mjs';

const sub = globalThis.crypto.subtle;
const enc = new TextEncoder();
const cat = (...a) => new Uint8Array(Buffer.concat(a.map((x) => Buffer.from(x))));
const hk = async (ikm, salt, info, n) =>
  new Uint8Array(
    await sub.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await sub.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8),
  );
const real = async (name) => {
  const k = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = new Uint8Array(await sub.exportKey('raw', k.publicKey));
  const auth = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return {
    name,
    k,
    pub,
    auth,
    got: [],
    secret: crypto.randomBytes(32).toString('hex'),
    sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + name, keys: { p256dh: b64(pub), auth: b64(auth) } },
  };
};
const open = async (ph, m) => {
  const salt = m.slice(0, 16),
    len = m[20],
    from = m.slice(21, 21 + len),
    body = m.slice(21 + len);
  const sh = new Uint8Array(
    await sub.deriveBits(
      { name: 'ECDH', public: await sub.importKey('raw', from, { name: 'ECDH', namedCurve: 'P-256' }, false, []) },
      ph.k.privateKey,
      256,
    ),
  );
  const s = await hk(sh, ph.auth, cat(enc.encode('WebPush: info\0'), ph.pub, from), 32);
  const key = await hk(s, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16),
    iv = await hk(s, salt, enc.encode('Content-Encoding: nonce\0'), 12);
  const out = new Uint8Array(await sub.decrypt({ name: 'AES-GCM', iv }, await sub.importKey('raw', key, 'AES-GCM', false, ['decrypt']), body));
  return JSON.parse(new TextDecoder().decode(out.slice(0, -1))).notification;
};
const H = await real('host'),
  A = await real('guest'),
  Q = await real('hidden'),
  G = await real('gone');
const phones = [H, A, Q, G];
let status = { gone: 410 };
const pair = await sub.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const publicKey = b64(new Uint8Array(await sub.exportKey('raw', pair.publicKey))),
  privateKey = (await sub.exportKey('jwk', pair.privateKey)).d;
const send = async (u, i) => {
  u = String(u);
  if (u.startsWith('https://db.test')) {
    const fn = u.split('/').pop(),
      a = JSON.parse(i.body);
    try {
      await db.exec('set role service_role');
      const r =
        fn === 'claim_push'
          ? await value('select public.claim_push(key=>$1,most=>$2)', [a.key, a.most])
          : (await query('select public.finish_push(key=>$1,done=>$2,retry=>$3,gone=>$4,sent=>$5)', [a.key, a.done, a.retry, a.gone, a.sent]), null);
      return Response.json(r);
    } catch (e) {
      return new Response(JSON.stringify({ message: e.message }), { status: e.code === '42501' || /allowed/i.test(e.message) ? 403 : 400 });
    } finally {
      await db.exec('reset role');
    }
  }
  const ph = phones.find((p) => u.endsWith('/' + p.name));
  const st = status[ph.name] ?? 201;
  if (st === 201) ph.got.push(await open(ph, new Uint8Array(i.body)));
  return new Response(null, { status: st });
};
const handler = createHandler({ supabaseUrl: 'https://db.test', secretKey: 'sb_secret_x', publicKey, privateKey, appUrl: 'https://app.test' }, send);
const go = async (key = pushKey) => {
  await skipWaiting();
  const r = await handler(new Request('https://fn.test', { method: 'POST', headers: { 'x-push-key': key } }));
  return [r.status, await r.text()];
};
const all = () => phones.map((p) => p.got.splice(0).map((n) => n.title + ' | ' + n.body));
const e = await create(60);
await save(H, holding(e.prayer.id, e.host_token));
for (const [p, s] of [
  [A, {}],
  [Q, { hide_details: true }],
  [G, {}],
]) {
  const j = await join(e.prayer.id);
  await save(p, holding(e.prayer.id, j.token), [], s);
}
const wait = async (k) =>
  Math.round(
    Number(await value('select extract(epoch from send_after-now()) from private.push_queue where kind=$1 and claimed_at is null limit 1', [k])),
  );
check('joins: waits 5s', (await wait('joined')) <= 5 && (await wait('joined')) >= 3, await wait('joined'));
let r = await go();
let g = all();
check(
  'host hears who joined',
  r[0] === 200 && g[0].length === 1 && /3 more people are coming \| \d in total for Asr at \d\d:\d\d/.test(g[0][0]) && !g[1].length,
  [r, g],
);
await update(e, at(80));
check('changes: waits 15s', (await wait('changed')) <= 15 && (await wait('changed')) >= 13, await wait('changed'));
r = await go();
g = all();
check('guest told of the new time', g[1].length === 1 && /^Asr is now at .* \| It was .*Library$/.test(g[1][0]), [r, g]);
check('hidden phone gives nothing away', g[2][0] === 'The time has changed | Open to see the details.', g[2]);
check('host not told of their own edit', !g[0].length, g[0]);
check('dead address forgotten', (await query("select 1 from private.push_devices where endpoint like '%/gone'")).length === 0);
status = { guest: 503 };
await update(e, at(90));
await go();
check('busy service: kept for later', (await queue()).length === 1 && !A.got.length, await queue());
all();
status = {};
await go();
g = all();
check('then delivered once', g[1].length === 1 && !(await queue()).length, g);
await db.exec("update public.prayers set iqamah_time=now()+interval '14 minutes'");
await skipWaiting();
await go();
all();
await db.exec("update private.push_follows set reminded=false, created_at=now()-interval '1 day'");
await go();
g = all();
check(
  'everyone reminded',
  /^Asr in 14 min/.test(g[0][0]) && /^Asr in 14 min/.test(g[1][0]) && g[2][0] === 'Starting in 14 min | Open to see the details.',
  g,
);
await go();
check('only once', all().flat().length === 0);
check('wrong key refused', (await go('nope'))[0] === 403);
await resetLimits();
await value('select cancel_prayer($1,$2)', [e.prayer.id, e.host_token]).catch(async (x) => {
  console.log('cancel fn:', x.message);
  await query('delete from prayers where id=$1', [e.prayer.id]);
});
await go();
g = all();
check(
  'cancellation reaches guests only',
  /^Cancelled: Asr at/.test(g[1][0] ?? '') && !g[0].length && g[2][0] === 'One you joined is cancelled | Open to see the details.',
  g,
);
check('nothing left behind', !(await queue()).length && !(await follows()).length);

const urls = () => phones.map((p) => p.got.splice(0).map((n) => [n.title, n.body, n.navigate]));
await resetLimits();
const R = await value('select create_regular_prayer($1,$2,$3)', [beacon(100, { salah_name: 'Dhuhr' }), [0, 1, 2, 3, 4, 5, 6], 'Europe/London']);
await save(A, [], [], { follows: { minutes: 60, series: [R.regular_id] } });
await save(Q, [], [], { hide_details: true, follows: { minutes: 60, series: [R.regular_id] } });
await db.exec("update private.push_series set created_at=now()-interval '2 days'; delete from private.push_queue");
await go();
urls();
await db.exec("update public.prayers set iqamah_time=now()+interval '50 minutes'");
await db.exec('delete from private.push_queue');
await go();
g = urls();
check(
  'follower hears it is on',
  g[1].length === 1 &&
    /^Dhuhr at \d\d:\d\d( today| tomorrow)$/.test(g[1][0][0]) &&
    g[1][0][1] === 'Library. Are you coming?' &&
    g[1][0][2].endsWith('?b=' + R.prayer.id),
  g,
);
check('hidden', g[2][0][0] === 'One you follow is on soon', g[2]);
await resetLimits();
await value('select update_regular_prayer($1,$2,$3)', [R.prayer.id, R.host_token, at(120)]);
await go();
g = urls();
check(
  'every day changes',
  g[1].length === 1 &&
    /^Dhuhr is now at/.test(g[1][0][0]) &&
    /^Every day, Library\. It was/.test(g[1][0][1]) &&
    g[1][0][2].endsWith('?b=' + R.prayer.id),
  g[1],
);
await resetLimits();
await value('select stop_regular_prayer($1,$2)', [R.regular_id, R.host_token]);
await go();
g = urls();
check('ending, with a last day', /^Dhuhr is ending$/.test(g[1][0]?.[0]) && g[1].length === 1, g[1]);
await resetLimits();
await value('select cancel_prayer($1,$2)', [R.prayer.id, R.host_token]).catch(() => {});
await go();
g = urls();
check('and then that is off', /^No Dhuhr/.test(g[1][0]?.[0]), g[1]);

{
  const e = await create(60);
  for (const [p, x] of [
    [A, {}],
    [Q, { hide_details: true }],
  ]) {
    const j = await join(e.prayer.id);
    await save(p, holding(e.prayer.id, j.token), [], x);
  }
  await go();
  urls();
  await resetLimits();
  await value('select send_update($1,$2,$3)', [e.prayer.id, e.host_token, 'Use the side entrance']);
  await go();
  g = urls();
  check(
    'an update arrives, quoted',
    /^The host of Asr at .* says$/.test(g[1][0]?.[0]) &&
      g[1][0][1] === '“Use the side entrance”' &&
      g[1][0][2].endsWith('?b=' + e.prayer.id) &&
      g[2][0][0] === 'An update from a host',
    g,
  );
}
{
  // Someone who looks after the app, on the phone called guest.
  const admin = '00000000-0000-4000-8000-00000000000a';
  await query('insert into auth.users values ($1)', [admin]);
  await query('insert into private.admins (user_id) values ($1)', [admin]);
  await db.exec(`set test.uid='${admin}'`);
  await save(A);
  await db.exec("set test.uid=''");
  const e = await create(60);
  await go();
  urls();
  const report = async (device) => {
    await resetLimits();
    await query('select report_prayer($1,$2,$3)', [e.prayer.id, 'device-' + device, 'inappropriate']);
    await go();
    return urls();
  };
  g = await report('one');
  check(
    'a report arrives, on that phone only',
    g[1].length === 1 && /^Reported: Asr at /.test(g[1][0][0]) && /Inappropriate content/.test(g[1][0][1]) && !g[0].length && !g[2].length,
    g,
  );
  check('and opens the reports', g[1][0][2] === 'https://app.test/?reports', g[1]);
  await report('two');
  g = await report('three');
  check('then that it was taken down', g[1].length === 1 && /^Taken down: Asr/.test(g[1][0][0]) && /3 reports/.test(g[1][0][1]), g);
}
