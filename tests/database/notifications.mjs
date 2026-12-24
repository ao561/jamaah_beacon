// Notifications: who hears what, when, and that a fault never gets in anyone's way.
import {
  at,
  beacon,
  claim,
  create,
  due,
  finish,
  follows,
  holding,
  join,
  phone,
  pushKey,
  queue,
  resetLimits,
  save,
  saveRefusal,
  skipWaiting,
  take,
  update,
  saveAsIs,
} from './beacons.mjs';
import { check, db, query, refusal, value } from './database.mjs';

// saving
const host = phone(),
  a = phone(),
  c = phone();
const e = await create(60);
const ja = await join(e.prayer.id),
  jc = await join(e.prayer.id);
await save(host, holding(e.prayer.id, e.host_token));
await save(a, holding(e.prayer.id, ja.token));
await save(c, holding(e.prayer.id, 'not-the-token'));
let f = await follows();
check('a real token is needed to follow', f.length === 2 && f.some((x) => x.role === 'host') && f.some((x) => x.role === 'attendee'), f);
await save(c, holding(e.prayer.id, jc.token));
await save(c, holding(e.prayer.id, jc.token));
check('saving again changes nothing', (await follows()).length === 3);
check(
  'other addresses refused',
  /check/.test(await saveRefusal(phone(), [], [], {}, { endpoint: 'https://evil.example/x' })) &&
    /check/.test(await saveRefusal(phone(), [], [], {}, { endpoint: 'https://fcm.googleapis.com.evil.example/x' })) &&
    /check/.test(await saveRefusal(phone(), [], [], {}, { endpoint: 'http://fcm.googleapis.com/x' })),
);
check(
  'real ones accepted',
  (await save(phone(), [], [], {}, { endpoint: 'https://web.push.apple.com/QAbc' })) &&
    (await save(phone(), [], [], {}, { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/g' })) &&
    (await save(phone(), [], [], {}, { endpoint: 'https://wns2-ln2p.notify.windows.com/w/?token=1' })),
);
check(
  'odd settings refused',
  /check/.test(await saveRefusal(phone(), [], [], { reminder_minutes: 7 })) &&
    /time zone/.test(await saveRefusal(phone(), [], [], { timezone: 'Mars/One' })) &&
    /check/.test(await saveRefusal(phone(), [], [], { quiet_from: '22:00' })),
);
check('weak secret refused', /could not be saved/.test(await saveRefusal({ ...phone(), secret: 'short' })));
const again = { ...phone(), sub: a.sub };
await save(again, holding(e.prayer.id, ja.token));
check(
  'same browser with a new secret replaces the old',
  (await query('select 1 from private.push_devices where endpoint=$1', [a.sub.endpoint])).length === 1 && (await follows()).length === 3,
);
Object.assign(a, again);
// changes
check('nothing due yet', !(await due()) && (await claim()).length === 0);
await update(e, at(70));
await update(e, { location_name: 'Hall' });
await update(e, at(80));
let w = await queue();
check('three edits, one message each to those who joined', w.length === 2 && w.every((x) => x.kind === 'changed'), w);
check('waits for the edits to settle', !(await due()));
let g = await take();
check(
  'compares with what they last knew',
  g.length === 2 &&
    g.every((x) => x.details.moved && Math.abs(new Date(x.details.from_time) - Date.now() - 36e5) < 9e4 && x.beacon.location_name === 'Hall'),
  g,
);
check('has what sending needs', g[0].endpoint && g[0].p256dh && g[0].timezone === 'Europe/London');
check('finished means gone', (await queue()).length === 0);
await update(e, { location_notes: 'Upstairs', sisters_friendly: true });
check('other edits are quiet', (await queue()).length === 0);
// joins
const j1 = await join(e.prayer.id);
await join(e.prayer.id);
w = await queue();
check('host told once for a burst', w.length === 1 && w[0].kind === 'joined' && w[0].details.from_count === 3, w);
g = await take();
check('with the latest total', g[0].beacon.attendee_count === 5, g);
await join(e.prayer.id);
w = await queue();
check('then at most every 10 minutes', w.length === 1 && new Date(w[0].send_after) - Date.now() > 9 * 6e4, w);
await resetLimits();
await value('select leave_prayer($1,$2)', [e.prayer.id, j1.token]);
check('leaving adds nothing', (await queue()).length === 1);
await db.exec('delete from private.push_queue');
// quiet hours
const qh = async (t, a, b, z) => {
  const r = await value('select private.quiet_until($1,$2,$3,$4)', [t, a, b, z]);
  return r && new Date(r).toISOString();
};
check(
  'quiet hours across midnight',
  (await qh('2026-12-24T23:30:00Z', '22:00', '07:00', 'Europe/London')) === '2026-12-25T07:00:00.000Z' &&
    (await qh('2026-12-25T03:00:00Z', '22:00', '07:00', 'Europe/London')) === '2026-12-25T07:00:00.000Z' &&
    (await qh('2026-12-25T07:00:00Z', '22:00', '07:00', 'Europe/London')) === null &&
    (await qh('2026-12-24T21:59:00Z', '22:00', '07:00', 'Europe/London')) === null,
);
check('within a day', (await qh('2026-06-10T12:30:00Z', '13:00', '15:00', 'Europe/London')) === '2026-06-10T14:00:00.000Z');
check('when the clocks change', (await qh('2026-03-29T00:30:00Z', '22:00', '07:00', 'Europe/London')) === '2026-03-29T06:00:00.000Z');
check('none set', (await qh('2026-06-10T12:30:00Z', null, null, 'Europe/London')) === null);
const hm = (d) => new Date(Date.now() + d * 36e5).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
await save(host, [], [], { quiet_from: hm(-1), quiet_to: hm(1) });
await save(a, [], [], { quiet_from: hm(-1), quiet_to: hm(1) });
await db.exec('update private.push_follows set joins_told_at=null');
await join(e.prayer.id);
await update(e, at(90));
await skipWaiting();
g = await claim();
check(
  'quiet hours hold joins but not changes',
  g.length === 2 && g.every((x) => x.kind === 'changed'),
  g.map((x) => x.kind),
);
await finish(g.map((x) => x.id));
w = await queue();
check('held until they end', w.length === 1 && new Date(w[0].send_after) - Date.now() > 50 * 6e4, w);
await db.exec('delete from private.push_queue');
// reminders
const r = await create(40);
const jr = await join(r.prayer.id);
await save(a, holding(r.prayer.id, jr.token));
check('no reminder at 40 min', !(await due()));
await db.exec("update private.push_follows set created_at=now()-interval '1 day'");
const mv = async (m) => {
  await query('update prayers set iqamah_time=$2 where id=$1', [r.prayer.id, at(m).iqamah_time]);
  await db.exec("delete from private.push_queue where kind='changed'");
};
await mv(14);
check('due at 14 min', (await query('select 1 from private.push_reminders_due')).length === 1);
check('and it calls nobody until set up', !(await due()));
await query("select vault.create_secret('https://x.supabase.co','project_url')");
check('then calls the sender', await due());
const call = (await query('select * from net.calls'))[0];
check('with its key', call.url === 'https://x.supabase.co/functions/v1/send-push' && call.headers['x-push-key'] === pushKey, call);
g = await take();
check('reminded once', g.length === 1 && g[0].kind === 'reminder' && (await take()).length === 0, g);
await mv(50);
check(
  'put back: another reminder later',
  (await query('select 1 from private.push_follows where reminded')).length === 0 && (await take()).length === 0,
);
await mv(12);
check('which comes', (await take()).length === 1);
const late = await create(10);
const jl = await join(late.prayer.id);
await save(c, holding(late.prayer.id, jl.token));
check('joined too late for a reminder', (await take()).length === 0);
const off = await create(40);
const jo = await join(off.prayer.id);
await save(c, holding(off.prayer.id, jo.token), [], { reminder_minutes: null, changes: false });
await db.exec("update private.push_follows set created_at=now()-interval '1 day'");
await query('update prayers set iqamah_time=$2 where id=$1', [off.prayer.id, at(9).iqamah_time]);
check('switches are respected', !(await take()).some((x) => x.prayer_id === off.prayer.id));
// clocks: reminders use exact times, so check across a change of clocks in view
// leaving, cancelling
await resetLimits();
await value('select leave_prayer($1,$2)', [r.prayer.id, jr.token]);
check('leaving stops following', (await query('select 1 from private.push_follows where prayer_id=$1', [r.prayer.id])).length === 0);
await save(c);
await update(e, at(95));
await resetLimits();
check('cancel still works', await value('select cancel_prayer($1,$2)', [e.prayer.id, e.host_token]));
w = (await queue()).filter((x) => x.prayer_id === e.prayer.id);
check(
  'cancelled replaces anything waiting, not to the host',
  w.length === 2 && w.every((x) => x.kind === 'cancelled' && x.details.role === 'attendee'),
  w,
);
check('at once', await due());
g = (await take()).filter((x) => x.prayer_id === e.prayer.id);
check(
  'with its own details',
  g.length === 2 && g.every((x) => x.beacon === null && x.details.location_name === 'Hall' && x.details.salah_name === 'Asr'),
  g,
);
// reports
const h = await create(60);
const jh = await join(h.prayer.id);
await save(host, holding(h.prayer.id, h.host_token));
await save(a, holding(h.prayer.id, jh.token));
for (const d of ['device-aaaaaaaa', 'device-bbbbbbbb', 'device-cccccccc']) {
  await resetLimits();
  await query("select report_prayer($1,$2,'not_real')", [h.prayer.id, d]);
}
g = await take();
check(
  'reports tell both',
  g.length === 2 &&
    g.every((x) => x.kind === 'cancelled' && x.details.reported) &&
    g
      .map((x) => x.details.role)
      .sort()
      .join() === 'attendee,host',
  g,
);
await query('delete from prayers where id=$1', [h.prayer.id]);
check('tidying it later says nothing', (await queue()).length === 0);
const past = await create(5);
const jp = await join(past.prayer.id);
await save(a, holding(past.prayer.id, jp.token));
await query("update prayers set iqamah_time=now()-interval '2 days' where id=$1", [past.prayer.id]);
await query('select private.prune_expired_beacons()');
check(
  'nor does the hourly clean-up',
  (await queue()).length === 0 && (await query('select 1 from private.push_follows where prayer_id=$1', [past.prayer.id])).length === 0,
);
// series
await resetLimits();
const s = await value("select create_regular_prayer($1,'{0,1,2,3,4,5,6}'::smallint[],'UTC')", [beacon(60)]);
await save(host, [], holding(s.regular_id, s.host_token));
check(
  'host follows the day and the series',
  (await query("select 1 from private.push_follows where prayer_id=$1 and role='host'", [s.prayer.id])).length === 1 &&
    (await query('select 1 from private.push_series')).length === 1,
);
await query("update regular_prayers set time_of_day=(now() at time zone 'UTC'-interval '5 minutes')::time where id=$1", [s.regular_id]);
await query("update prayers set iqamah_time=now()-interval '5 minutes' where id=$1", [s.prayer.id]);
await query('select private.materialize_regular_prayers()');
const next = (await query('select id from prayers where regular_id=$1 and iqamah_time>now()', [s.regular_id]))[0];
check("and tomorrow's when it appears", next && (await query('select 1 from private.push_follows where prayer_id=$1', [next.id])).length === 1);
const js = await join(next.id);
await save(a, holding(next.id, js.token));
await db.exec('delete from private.push_queue');
await resetLimits();
await value('select stop_regular_prayer($1,$2)', [s.regular_id, s.host_token]);
w = await queue();
check('stopping the series tells those who joined later days', w.length === 1 && w[0].kind === 'cancelled', w);
await db.exec('delete from private.push_queue');
// accounts
const uid = '33333333-3333-4333-8333-333333333333';
await query('insert into auth.users values($1,$2)', [uid, 't@example.com']);
const uset = (v) => query("select set_config('test.uid',$1,false)", [v]);
await uset(uid);
const own = await create(60);
const oth = await create(50);
await uset('');
const o2 = await create(55);
await uset(uid);
await join(o2.prayer.id);
const acc = phone();
await save(acc);
f = await query('select f.prayer_id,f.role from private.push_follows f join private.push_devices d on d.id=f.device_id where d.endpoint=$1', [
  acc.sub.endpoint,
]);
check('a signed-in phone follows what the account joined or hosts', f.length === 3 && f.filter((x) => x.role === 'host').length === 2, f);
await query('select delete_my_account()');
await uset('');
check('deleting the account still works', (await query('select 1 from auth.users')).length === 0);
check(
  'turning off forgets the phone',
  (await value('select remove_push($1)', [acc.secret])) &&
    (await query('select 1 from private.push_devices where endpoint=$1', [acc.sub.endpoint])).length === 0,
);
check('only with its secret', !(await value('select remove_push($1)', ['x'.repeat(40)])));
// sending outcomes
const z = await create(60);
const p1 = phone(),
  p2 = phone(),
  p3 = phone();
for (const p of [p1, p2, p3]) {
  const t = await join(z.prayer.id);
  await save(p, holding(z.prayer.id, t.token));
}
await db.exec('delete from private.push_queue');
await update(z, at(75));
await skipWaiting();
g = await claim(2);
check('claims up to the limit', g.length === 2);
check('nobody else gets those', (await claim()).length === 1);
await finish([], [g[0].id], [g[1].id], 0);
w = await queue();
check(
  'busy: tried again soon',
  w.some((x) => x.id === g[0].id && !x.claimed_at && new Date(x.send_after) > new Date()),
  w,
);
check('dead address: phone forgotten', (await query('select 1 from private.push_devices where endpoint=$1', [g[1].endpoint])).length === 0);
await query("update private.push_queue set claimed_at=now()-interval '4 minutes' where claimed_at is not null");
check('cut off: tried again', (await claim()).length === 1);
for (let i = 0; i < 4; i++) {
  await skipWaiting();
  await claim();
  await query('update private.push_queue set claimed_at=null');
}
check('gives up after three', (await claim()).length === 0 && (await queue()).length === 0);
await finish([], [], [], 4);
check('daily total only', (await query("select count::int from private.daily_stats where metric='push_sent'"))[0].count === 4);
await query("update private.push_devices set seen_at=now()-interval '91 days' where endpoint=$1", [p1.sub.endpoint]);
await query("insert into cron.job_run_details values(now()-interval '8 days'),(now())");
await query('select private.prune_push()');
check(
  'forgotten after 90 days',
  (await query('select 1 from private.push_devices where endpoint=$1', [p1.sub.endpoint])).length === 0 &&
    (await query('select 1 from private.push_devices')).length > 0,
);
check('scheduler log tidied', (await query('select 1 from cron.job_run_details')).length === 1);
// faults never get in the way
const v = await create(60);
const jv = await join(v.prayer.id);
await save(host, holding(v.prayer.id, v.host_token));
await save(a, holding(v.prayer.id, jv.token));
await db.exec('alter table private.push_queue rename to broken');
check('with the queue broken, people can still join', !!(await join(v.prayer.id))?.token);
check('and hosts edit', !!(await update(v, at(65))).id);
await resetLimits();
check('and cancel', await value('select cancel_prayer($1,$2)', [v.prayer.id, v.host_token]));
await db.exec('alter table private.broken rename to push_queue');
// permissions
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  check(
    role + " can't read the tables",
    /denied/.test(await refusal('select * from private.push_devices')) &&
      /denied/.test(await refusal('select * from private.push_follows')) &&
      /denied/.test(await refusal('select * from private.push_queue')) &&
      /denied/.test(await refusal('select * from private.push_reminders_due')),
  );
  check(
    role + " can't collect messages",
    /denied/.test(await refusal('select claim_push($1,1)', [pushKey])) &&
      /denied/.test(await refusal('select finish_push($1,$2,$2,$2,0)', [pushKey, []])),
  );
  check(role + ' can save its own', (await saveAsIs(host)) === null);
  await db.exec('reset role');
}
await db.exec('set role service_role');
check(
  'the sender needs the key',
  /Not allowed/.test(await refusal('select claim_push($1,1)', ['nope'])) && (await refusal('select claim_push($1,1)', [pushKey])) === null,
);
await db.exec('reset role');
