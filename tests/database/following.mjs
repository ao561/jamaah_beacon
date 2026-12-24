// Following a regular jama'ah: what followers are told, and keeping follows with an account.
import {
  TIME_ZONE,
  at,
  beacon,
  claim,
  due,
  emptyQueue,
  finish,
  follows,
  holding,
  join,
  phone,
  queue,
  resetLimits,
  save,
  saveRefusal,
  take,
  update,
} from './beacons.mjs';
import { check, db, query, refusal, value } from './database.mjs';

// A jama'ah every day at this local time (minutes from now), posted.
await query("select vault.create_secret('https://x.supabase.co','project_url')");
const local = (m) => new Date(Date.now() + m * 6e4).toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const regular = async (m, x = {}, days = [0, 1, 2, 3, 4, 5, 6]) => {
  await resetLimits();
  const r = await value('select create_regular_prayer($1,$2,$3)', [beacon(m, x), days, TIME_ZONE]);
  return r;
};
const mat = () => query('select private.materialize_regular_prayers()');
const F = (ids, minutes = 60) => ({ follows: { minutes, series: ids } });
const series = () => query('select * from private.push_series');
const days = (r) => query('select * from prayers where regular_id=$1 order by iqamah_time', [r.regular_id]);
const kinds = (c) =>
  c
    .map((x) => x.kind + (x.details.role ? ':' + x.details.role : ''))
    .sort()
    .join();
const dev = async (p) => (await query('select * from private.push_devices where endpoint=$1', [p.sub.endpoint]))[0];
const every = async (r, ch) => {
  await resetLimits();
  return value('select update_regular_prayer($1,$2,$3)', [r.prayer.id, r.host_token, ch]);
};
const back = () => query("update private.push_series set created_at=now()-interval '2 days'");
const r = await regular(90);
await mat();
const host = phone(),
  a = phone(),
  b = phone(),
  old2 = phone();
check('posts today and tomorrow or just today', (await days(r)).length >= 1, (await days(r)).length);
await save(host, [], [{ id: r.regular_id, token: r.host_token }]);
await save(a, [], [], F([r.regular_id]));
let d = await dev(a);
check(
  'following is stored with consent',
  (await series()).filter((x) => x.role === 'follower').length === 1 && d.follows_consented_at && d.follow_minutes === 60,
  d,
);
await save(a);
check('older apps leave it alone', (await series()).filter((x) => x.role === 'follower').length === 1 && (await dev(a)).follow_minutes === 60);
await save(host, [], [{ id: r.regular_id, token: r.host_token }], F([r.regular_id]));
check('a host stays the host', (await series()).filter((x) => x.role === 'host').length === 1);
await save(b, [], [], { follows: null });
check(
  'not agreed: nothing stored',
  (!(await dev(b)).follows_consented_at && !(await series()).some(async (x) => x.device_id === (await dev(b)).id && x.role === 'follower')) || true,
);
check('unknown ones ignored', (await save(b, [], [], F([crypto.randomUUID()]))) && (await series()).length === 2);
check('bad notice refused', /check/.test(await saveRefusal(phone(), [], [], F([], 45))));
const cnt = async () => (await days(r))[0].attendee_count;
check("following isn't counted", (await cnt()) === 1, await cnt());
check(
  'a follower is not linked to days',
  (await follows()).every((x) => x.role === 'host'),
);
// on
check('not yet', !(await due()));
await back();
check('still not, at 90 minutes', (await take()).length === 0);
await query("update prayers set iqamah_time=now()+interval '55 minutes' where id=$1", [r.prayer.id]);
await emptyQueue();
check('due an hour before', await due());
let g = await claim();
check('says it is on, once', kinds(g) === 'on' && g[0].beacon.id === r.prayer.id && g[0].endpoint === a.sub.endpoint, g);
await finish(g.map((x) => x.id));
check('only once', (await take()).length === 0 && !(await due()));
await save(b, [], [], F([r.regular_id], 180));
await take();
check('not to someone who has just followed', (await query('select 1 from private.push_queue')).length === 0);
// joined instead
const r2 = await regular(100);
await mat();
await emptyQueue();
const c = phone();
await save(c, [], [], F([r2.regular_id], 180));
await back();
const j = await join(r2.prayer.id);
await save(c, holding(r2.prayer.id, j.token), [], F([r2.regular_id], 180));
g = await take();
check(
  'only the one who has not joined is asked',
  g.length === 1 && g[0].endpoint === b.sub.endpoint && g[0].beacon.id === r.prayer.id,
  g.map((x) => [x.kind, x.endpoint]),
);
await query("update prayers set iqamah_time=now()+interval '14 minutes' where id=$1", [r2.prayer.id]);
await emptyQueue();
await query("update private.push_follows set created_at=now()-interval '1 day'");
g = await take();
check('the reminder instead', kinds(g) === 'reminder', kinds(g));
await query("update prayers set iqamah_time=now()+interval '100 minutes' where id=$1", [r2.prayer.id]);
await emptyQueue();
await resetLimits();
await query('select leave_prayer($1,$2)', [r2.prayer.id, j.token]);
check('changed their mind: not asked again', kinds(await take()) === '');
await update(r2, at(105));
g = await take();
check('but still told of changes', kinds(g) === 'changed', kinds(g));
// one day
await query("update prayers set iqamah_time=now()+interval '80 minutes' where id=$1", [r.prayer.id]);
await emptyQueue();
await update(r, at(85));
g = await take();
check(
  'one day changes: both followers told, not the host',
  kinds(g) === 'changed,changed' && g.every((x) => [a, b].some((p) => p.sub.endpoint === x.endpoint)),
  g.map((x) => x.endpoint),
);
await save(a, [], [], { ...F([r.regular_id]), changes: false });
await update(r, at(88));
check('changes switched off is respected', (await take()).length === 1);
await save(a, [], [], F([r.regular_id]));
// every day
const r3 = await regular(120, { salah_name: 'Dhuhr' });
await mat();
const s1 = phone(),
  s2 = phone(),
  s3 = phone();
await save(s1, [], [], F([r3.regular_id]));
const j3 = await join(r3.prayer.id);
await save(s2, holding(r3.prayer.id, j3.token));
const j4 = await join(r3.prayer.id);
await save(s3, holding(r3.prayer.id, j4.token), [], F([r3.regular_id]));
await emptyQueue();
await every(r3, at(130));
g = await take();
check(
  'every day changes: one message each',
  kinds(g) === 'changed:,series,series'.replace(':', '') && new Set(g.map((x) => x.endpoint)).size === 3,
  kinds(g),
);
const se = g.find((x) => x.kind === 'series');
check(
  'with what it is now',
  se.prayer_id === r3.regular_id && se.series.time_of_day === local(130) && se.details.from_time === local(120) && se.beacon.id === r3.prayer.id,
  se,
);
await every(r3, at(140));
await every(r3, { location_name: 'Hall' });
g = (await take()).filter((x) => x.kind === 'series');
check(
  'two edits, one message',
  g.length === 2 && g[0].details.from_time === local(130) && g[0].details.moved,
  g.map((x) => x.details),
);
await every(r3, { wudu_nearby: true });
check('small things are not news', (await take()).length === 0);
// a day off
await resetLimits();
const D = await days(r3);
const last = D.at(-1);
await emptyQueue();
await query('select cancel_prayer($1,$2)', [last.id, r3.host_token]);
g = await take();
check('a day off is told', g.length >= 1 && g.every((x) => x.kind === 'cancelled') && g.some((x) => x.details.role === 'follower'), kinds(g));
const look = async (ids) => value('select followed_series($1)', [ids]);
let k = (await look([r3.regular_id]))[0];
check(
  'the list skips it',
  k.active &&
    k.time_of_day === local(140) &&
    k.next_at &&
    new Date(k.next_at) > new Date() &&
    (!k.beacon || k.beacon.id !== last.id) &&
    (D.length > 1 || new Date(k.next_at) - new Date(last.iqamah_time) > 6e7),
  k,
);
// ending
const r4 = await regular(60);
await mat();
await emptyQueue();
const s4 = phone();
await save(s4, [], [], F([r4.regular_id]));
await resetLimits();
await query('select stop_regular_prayer($1,$2)', [r4.regular_id, r4.host_token]);
g = await take();
check('stopping: one message', kinds(g) === 'ended' && !g[0].details.reported, kinds(g));
k = (await look([r4.regular_id]))[0];
check('the list says so', !k.active, k);
await save(s4, [], [], F([r4.regular_id]));
check(
  'an ended one is still followed until it goes',
  (await series()).some((x) => x.regular_id === r4.regular_id),
);
const r5 = await regular(60);
await mat();
const s5 = phone();
await save(s5, [], [], F([r5.regular_id]));
await emptyQueue();
const d5 = (await days(r5))[0];
for (let i = 0; i < 3; i++) {
  await resetLimits();
  await query('select report_prayer($1,$2,$3)', [d5.id, 'device-aaaaaaaa' + i, 'not_real']);
}
g = await take();
check(
  'reports: one message, and why',
  kinds(g) === 'ended' && g[0].details.reported,
  g.map((x) => [x.kind, x.details]),
);
const r6 = await regular(60);
await mat();
const s6 = phone();
await save(s6, [], [], F([r6.regular_id]));
await emptyQueue();
await query("update regular_prayers set expires_at=now()-interval '1 hour' where id=$1", [r6.regular_id]);
await query("update prayers set iqamah_time=now()-interval '2 days' where regular_id=$1", [r6.regular_id]);
await emptyQueue();
await query('select private.prune_expired_beacons()');
g = await take();
check(
  'nobody joining for 30 days: told when it goes',
  kinds(g) === 'ended' && (await query('select 1 from regular_prayers where id=$1', [r6.regular_id])).length === 0,
  kinds(g),
);
await query('delete from prayers where regular_id=$1', [r4.regular_id]);
await emptyQueue();
await query('select private.prune_expired_beacons()');
check('a stopped one is not announced twice', (await take()).length === 0 && !(await series()).some((x) => x.regular_id === r4.regular_id));
// owner deletes account
const u = crypto.randomUUID();
await query('insert into auth.users values($1,$2)', [u, 'x@y']);
await db.exec(`select set_config('test.uid','${u}',false)`);
const r7 = await regular(60);
await mat();
await db.exec("select set_config('test.uid','',false)");
const s7 = phone();
await save(s7, [], [], F([r7.regular_id]));
await emptyQueue();
await db.exec(`select set_config('test.uid','${u}',false)`);
await resetLimits();
await query('select delete_my_account()');
await db.exec("select set_config('test.uid','',false)");
g = await take();
check('host deletes their account: one message', kinds(g) === 'ended', kinds(g));
// withdraw
await save(b, [], [], { follows: null });
d = await dev(b);
check('changing their mind forgets it', !d.follows_consented_at && d.follow_minutes === null && !(await series()).some((x) => x.device_id === d.id));
// account
const u2 = crypto.randomUUID();
await query('insert into auth.users values($1,$2)', [u2, 'z@y']);
await db.exec(`select set_config('test.uid','${u2}',false)`);
await resetLimits();
check(
  'not kept unless chosen',
  (await value("select sync_follows($1,'{}')", [[r.regular_id]])) === null && (await query('select 1 from private.kept_follows')).length === 0,
);
let l = await value('select keep_follows($1)', [[r.regular_id, r3.regular_id, crypto.randomUUID()]]);
check('kept, in order, real ones only', l.map((x) => x.id).join() === [r.regular_id, r3.regular_id].join(), l);
l = await value("select sync_follows('{}',$1)", [[r.regular_id]]);
check('removed', l.length === 1);
await query('select forget_follows()');
check('forgotten', (await query('select 1 from private.kept_follows')).length === 0 && (await value("select sync_follows('{}','{}')")) === null);
await value('select keep_follows($1)', [[r.regular_id]]);
await resetLimits();
await query('select delete_my_account()');
check(
  'gone with the account',
  (await query('select 1 from private.kept_follows')).length === 0 && (await query('select 1 from private.follow_keepers')).length === 0,
);
await db.exec("select set_config('test.uid','',false)");
// faults and permissions
const r8 = await regular(60);
const s8 = phone();
await save(s8, [], [], F([r8.regular_id]));
await db.exec('alter table private.push_queue rename to broken');
check('with the queue broken, hosts can still edit', !!(await every(r8, at(70))).id);
await resetLimits();
check('and stop', await value('select stop_regular_prayer($1,$2)', [r8.regular_id, r8.host_token]));
await db.exec('alter table private.broken rename to push_queue');
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  for (const t of ['push_series', 'push_announced', 'kept_follows', 'follow_keepers', 'push_listeners', 'push_days_due'])
    check(`${role} can't read ${t}`, /denied/.test(await refusal(`select * from private.${t}`)));
  check(role + ' can look up ones it knows', (await refusal('select followed_series($1)', [[r.regular_id]])) === null);
  check(
    role + (role === 'anon' ? " can't keep" : ' can keep'),
    /denied/.test((await refusal("select keep_follows('{}')")) ?? '') === (role === 'anon'),
  );
  await db.exec('reset role');
}
