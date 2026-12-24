// Short updates from hosts: what is refused, who is told, limits and reports.
import { at, beacon, create, emptyQueue, follows, holding, join, phone, queue, resetLimits, save, take, update } from './beacons.mjs';
import { check, db, query, refusal, value } from './database.mjs';

const say = async (e, b) => {
  await resetLimits();
  return value('select send_update($1,$2,$3)', [e.prayer.id, e.host_token, b]);
};
const sayErr = async (e, b) => {
  try {
    await say(e, b);
    return null;
  } catch (x) {
    return x.message;
  }
};
const age = () => db.exec("update private.host_updates set created_at=created_at-interval '3 minutes'");
const list = (id) => value('select get_updates($1)', [id]);
const stamp = async (id) => (await query('select updates_changed_at s from prayers where id=$1', [id]))[0].s;
const kinds = (c) =>
  c
    .map((x) => x.kind)
    .sort()
    .join();
// words
const bad1 = [
  'see example.com',
  'http://x',
  'www site',
  'mail me@x',
  'WhatsApp 07700 900123',
  'call +44 (0)7700-900-123',
  'ｅｘａｍｐｌｅ．ｃｏｍ',
  'ex\u200bample.\u200bcom',
  '٠٧٧٠٠٩٠٠١٢٣',
  '۰۷۷۰۰۹۰۰۱۲۳',
  'example dot com',
  't.me/abc',
  '0 7 7 0 0 9 0 0',
  '@handle',
  'join bit.ly now',
  '07700.900.123',
];
for (const w of bad1) check('refused: ' + w, (await value('select private.has_contact_details($1)', [w])) === true);
const good = [
  'Use the side entrance',
  'Look for us at the main doors',
  'Bring your own prayer mat',
  "It's busy, please come early",
  'Iqamah at 13.15, room 204',
  'We are on floor 3. Use the lift.',
  '13:15 then 13:45',
  'Wudu is on the 2nd floor, e.g. near the lifts',
  'Gate 12, code 4471',
  'مرحبا بكم',
  'Come at 1.30pm',
];
for (const w of good) check('fine: ' + w, (await value('select private.has_contact_details($1)', [w])) === false);
// sending
const e = await create(60);
const A = phone(),
  B = phone(),
  C = phone(),
  H = phone(),
  X = phone();
const ja = await join(e.prayer.id),
  jb = await join(e.prayer.id),
  jc = await join(e.prayer.id);
await save(H, holding(e.prayer.id, e.host_token));
await save(A, holding(e.prayer.id, ja.token));
await save(B, holding(e.prayer.id, jb.token), [], { updates: false });
await save(C, holding(e.prayer.id, jc.token));
await save(X);
await emptyQueue();
check('only the host', /Only the host/.test(await sayErr({ prayer: e.prayer, host_token: ja.token }, 'Hi there')));
check('nothing to begin with', (await list(e.prayer.id)).length === 0 && !(await stamp(e.prayer.id)));
let l = await say(e, '  Use the\n side   entrance ');
check('sent, tidied', l.length === 1 && l[0].body === 'Use the side entrance' && Object.keys(l[0]).sort().join() === 'body,created_at,id', l);
check('apps are told to look', !!(await stamp(e.prayer.id)));
const w = await value("select max(send_after)-now() < interval '6 seconds' from private.push_queue");
check('goes within seconds', w === true);
let g = await take();
check(
  'only people who joined, who want them',
  kinds(g) === 'update,update' &&
    g.every((x) => [A, C].some((p) => p.sub.endpoint === x.endpoint)) &&
    g[0].update === 'Use the side entrance' &&
    g[0].beacon.salah_name === 'Asr',
  g.map((x) => [x.kind, x.endpoint]),
);
check('two minutes apart', /wait 2 minutes/.test(await sayErr(e, 'Another')));
check('refuses contact details', /links, email/.test(await sayErr(e, 'Text 07700 900123')));
check('refuses empty', /Write something/.test(await sayErr(e, ' \n ')));
check('refuses long', /140/.test(await sayErr(e, 'a'.repeat(141))));
await age();
l = await say(e, 'a'.repeat(140));
check('140 is fine, newest first', l.length === 2 && l[0].body.length === 140);
// delete
await resetLimits();
check('others cannot delete', /Only the host/.test(await refusal('select delete_update($1,$2)', [l[0].id, ja.token])));
l = await value('select delete_update($1,$2)', [l[0].id, e.host_token]);
check('deleted', l.length === 1 && (await query('select body from private.host_updates where deleted_at is not null'))[0].body === null);
g = await take();
check(
  'deleted before it went: no words',
  g.every((x) => x.update === null),
  g.map((x) => x.update),
);
// limit
for (let i = 0; i < 3; i++) {
  await age();
  await say(e, 'Update ' + i);
}
await age();
check('five at most, deleted ones included', /most for one/.test(await sayErr(e, 'Sixth')));
await emptyQueue();
// joining late, leaving
const e2 = await create(50);
const D = phone();
const jd = await join(e2.prayer.id);
await save(D, holding(e2.prayer.id, jd.token));
await resetLimits();
await value('select leave_prayer($1,$2)', [e2.prayer.id, jd.token]);
await emptyQueue();
await say(e2, 'Bring a mat');
check('not people who left', (await take()).length === 0);
// reports
const rpt = async (id, d) => {
  await resetLimits();
  return value('select report_update($1,$2)', [id, d]);
};
let u = (await list(e2.prayer.id))[0].id;
check(
  'one report is not enough',
  (await rpt(u, 'device-one')) === false && (await rpt(u, 'device-one')) === false && (await list(e2.prayer.id)).length === 1,
);
check('two are', (await rpt(u, 'device-two')) === true && (await list(e2.prayer.id)).length === 0 && !(await stamp(e2.prayer.id)));
await age();
check('then no more', /People reported/.test(await sayErr(e2, 'Hello')));
check('the jamaah stays', (await query('select 1 from prayers where id=$1 and hidden_at is null', [e2.prayer.id])).length === 1);
const e3 = await create(40);
const E = phone();
const je = await join(e3.prayer.id);
await save(E, holding(e3.prayer.id, je.token));
await emptyQueue();
await say(e3, 'Rude words');
u = (await list(e3.prayer.id))[0].id;
await rpt(u, 'device-one');
await rpt(u, 'device-two');
g = await take();
check(
  'reported before it went: no words',
  g.every((x) => x.update === null),
);
// followers, regular days
await resetLimits();
const r = await value('select create_regular_prayer($1,$2,$3)', [beacon(70), [0, 1, 2, 3, 4, 5, 6], 'Europe/London']);
const F = phone();
await save(F, [], [], { follows: { minutes: 60, series: [r.regular_id] } });
await emptyQueue();
await say({ prayer: r.prayer, host_token: r.host_token }, 'Main doors');
check('not followers who have not joined', (await take()).length === 0);
check('nor anything else about it', (await query('select updated_at from prayers where id=$1', [r.prayer.id]))[0].updated_at === null);
// ended, cancelled, hidden
await query("update prayers set iqamah_time=now()-interval '50 minutes' where id=$1", [r.prayer.id]);
check('not once it has ended', /has ended/.test(await sayErr({ prayer: r.prayer, host_token: r.host_token }, 'Late')));
await query('update prayers set hidden_at=now() where id=$1', [e.prayer.id]);
check('hidden with the jamaah', (await list(e.prayer.id)).length === 0);
await query('delete from prayers where id=$1', [e.prayer.id]);
check('gone with the jamaah', (await query('select 1 from private.host_updates where prayer_id=$1', [e.prayer.id])).length === 0);
// settings, faults, permissions
await save(B, [], [], {});
check(
  'older apps leave the choice alone',
  (await query('select updates from private.push_devices where endpoint=$1', [B.sub.endpoint]))[0].updates === false,
);
const e4 = await create(30);
await db.exec('alter table private.push_queue rename to broken');
check('with the queue broken, hosts can still send', (await say(e4, 'Hello')).length === 1);
await db.exec('alter table private.broken rename to push_queue');
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  check(
    role + " can't read the tables",
    /denied/.test(await refusal('select * from private.host_updates')) && /denied/.test(await refusal('select * from private.host_update_reports')),
  );
  check(role + ' can read a list', (await refusal('select get_updates($1)', [e4.prayer.id])) === null);
  check(role + " can't set the stamp", /denied/.test((await refusal('update public.prayers set updates_changed_at=now()')) ?? ''));
  await db.exec('reset role');
}

// the beacons table itself is read-only
await db.exec('set role anon');
for (const sql of [
  "update prayers set location_name='x'",
  'delete from prayers',
  'truncate prayers cascade',
  "insert into prayers(location_name) values('x')",
])
  check("the public can't " + sql.split(' ')[0], /denied/.test((await refusal(sql)) ?? ''));
check('but can read it', (await refusal('select id,updates_changed_at from prayers')) === null);
await db.exec('reset role');
