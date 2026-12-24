// Saved places, and changing every day of a regular jama'ah.
import { EVERY_DAY, TIME_ZONE, at, beacon, create, phone, queue, resetLimits, save, take, update } from './beacons.mjs';
import { check, db, query, refusal, value } from './database.mjs';

const as = async (u) => db.exec(`set test.uid='${u ?? ''}'`);
const today = await value(`select extract(dow from now() at time zone '${TIME_ZONE}')::int`);
const series = async (m, days = EVERY_DAY, x = {}) => {
  await resetLimits();
  const c = await value('select create_regular_prayer($1,$2,$3)', [beacon(m, x), days, TIME_ZONE]);
  await db.exec('select private.materialize_regular_prayers()');
  return c;
};
const days = async (s) =>
  query(
    `select id,salah_name,location_name,location_notes,latitude,sisters_friendly s,iqamah_time,occurrence_date::text d,to_char(iqamah_time at time zone '${TIME_ZONE}','HH24:MI') t,updated_at,hidden_at,photo_updated_at ph from prayers where regular_id=$1 order by occurrence_date`,
    [s.regular_id],
  );
const tpl = async (s) => (await query('select *,time_of_day::text t from regular_prayers where id=$1', [s.regular_id]))[0];
const edit = async (id, t, ch) => {
  await resetLimits();
  return value('select update_regular_prayer($1,$2,$3)', [id, t, ch]);
};
const editErr = async (...a) => {
  try {
    await edit(...a);
    return null;
  } catch (e) {
    return e.message;
  }
};
const hm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString();
// the day of the first one depends on when this runs, so tomorrow's is added by hand
const more = async (s) => {
  const d = await days(s);
  if (d.length < 2) {
    await query(
      `insert into prayers(salah_name,latitude,longitude,location_name,location_notes,iqamah_time,regular_id,occurrence_date,repeat_days) select salah_name,latitude,longitude,location_name,location_notes,iqamah_time+interval '1 day',regular_id,occurrence_date+1,repeat_days from prayers where id=$1`,
      [d[0].id],
    );
  }
  return days(s);
};
let r = await series(60, EVERY_DAY, { location_notes: 'By the door' });
let d = await more(r);
check('two days posted', d.length === 2, d);
let to = at(90).iqamah_time;
let back = await edit(d[0].id, r.host_token, { iqamah_time: to });
let a = await days(r);
const same = hm(to);
const crosses = (await value(`select (($1::timestamptz at time zone '${TIME_ZONE}')::date)::text`, [to])) !== d[0].d;
check('later days take the new time', a[1].t === same && (await tpl(r)).t.slice(0, 5) === same, [a, to]);
check('and so does this one', crosses || (a[0].t === same && hm(back.iqamah_time) === same), a);
check(
  'each stays on its own day',
  a.every((x, i) => x.d === d[i].d && (crosses || hm(x.iqamah_time) === same)),
  a,
);
check(
  'the rest is unchanged',
  a.every((x) => x.location_name === 'Library' && x.location_notes === 'By the door'),
  a,
);
// a time that's already gone today
const early = addDays(at(-120).iqamah_time, 1);
const gone = (await value(`select (($1::timestamptz at time zone '${TIME_ZONE}')::date)::text`, [at(-120).iqamah_time])) === d[0].d;
const was = (await days(r))[0].t;
await edit(d[0].id, r.host_token, { iqamah_time: early });
a = await days(r);
check('a time already gone leaves today alone', !gone || (a[0].t === was && a[1].t === hm(early) && (await tpl(r)).t.slice(0, 5) === hm(early)), [
  was,
  a,
]);
// one-off differences
await resetLimits();
await value('select update_prayer($1,$2,$3)', [d[0].id, r.host_token, { location_name: 'Hall' }]);
await edit(d[0].id, r.host_token, { sisters_friendly: true });
a = await days(r);
check(
  'one-off changes do not spread',
  a[0].location_name === 'Hall' &&
    a[1].location_name === 'Library' &&
    (await tpl(r)).location_name === 'Library' &&
    a.every((x) => x.s === true) &&
    (await tpl(r)).sisters_friendly === true,
  a,
);
await edit(d[1].id, r.host_token, { location_name: ' Gym ', latitude: 51.6, location_notes: '' });
a = await days(r);
check(
  'from a later day, earlier ones stay',
  a[0].location_name === 'Hall' &&
    a[1].location_name === 'Gym' &&
    a[1].latitude === 51.6 &&
    a[1].location_notes === null &&
    (await tpl(r)).location_name === 'Gym',
  a,
);
await db.exec(`delete from prayers where id='${d[1].id}'`);
await query("update regular_prayers set time_of_day=((now()+interval '3 hours') at time zone $1)::time where id=$2", [TIME_ZONE, r.regular_id]);
await db.exec('delete from private.regular_skips');
await db.exec('select private.materialize_regular_prayers()');
a = (await days(r)).filter((x) => x.id !== d[0].id);
check(
  'new days use the changes',
  a.every((x) => x.location_name === 'Gym' && x.s === true),
  a,
);
check('only the host', /Only the host/.test(await editErr(d[0].id, 'nope', { location_name: 'X' })));
const single = await create(30);
check('not for one-offs', /no longer repeats/.test(await editErr(single.prayer.id, single.host_token, { location_name: 'X' })));
check('Jumuah only on Fridays', /Fridays/.test(await editErr(d[0].id, r.host_token, { salah_name: 'Jumuah' })));
check('bad names refused', (await editErr(d[0].id, r.host_token, { location_name: '' })) !== null);
check('and nothing half saved', (await tpl(r)).location_name === 'Gym');
await resetLimits();
await value('select stop_regular_prayer($1,$2)', [r.regular_id, r.host_token]);
check('not once stopped', /no longer repeats/.test(await editErr(d[0].id, r.host_token, { location_name: 'X' })));
// clocks: the same wall time either side of a change
const c1 = await value(`select to_char(((date '2027-03-27'+time '13:30') at time zone '${TIME_ZONE}') at time zone 'UTC','HH24:MI')`),
  c2 = await value(`select to_char(((date '2027-03-28'+time '13:30') at time zone '${TIME_ZONE}') at time zone 'UTC','HH24:MI')`);
check('clocks change underneath', c1 === '13:30' && c2 === '12:30', [c1, c2]);
// people who joined are told
const e = await series(70);
let ed = await more(e);
const ph = phone();
await resetLimits();
const j = await value('select join_prayer($1)', [ed[0].id]);
await save(ph, [{ id: ed[0].id, token: j.token }]);
await db.exec('delete from private.push_queue');
await edit(ed[0].id, e.host_token, { location_name: 'Hall' });
let qd = await queue();
check('people who joined are told once', qd.length === 1 && qd[0].kind === 'changed' && qd[0].prayer_id === ed[0].id, qd);
// photos
const jpg = Buffer.from([255, 216, 255, 1]).toString('base64');
const photo = async (id, t, i, ev) => {
  await resetLimits();
  return ev === undefined
    ? value('select set_prayer_photo(prayer_id=>$1,token=>$2,image_base64=>$3)', [id, t, i])
    : value('select set_prayer_photo($1,$2,$3,$4)', [id, t, i, ev]);
};
const has = async () => [(await days(e)).map((x) => !!x.ph), (await tpl(e)).photo !== null, (await query('select 1 from prayer_photos')).length];
await photo(ed[0].id, e.host_token, jpg, false);
check('photo for one day only', JSON.stringify(await has()) === '[[true,false],false,1]', await has());
await photo(ed[0].id, e.host_token, jpg, true);
check('photo for every day', JSON.stringify(await has()) === '[[true,true],true,2]', await has());
await photo(ed[0].id, e.host_token, null, false);
check('removed for one day', JSON.stringify(await has()) === '[[false,true],true,1]', await has());
await photo(ed[0].id, e.host_token, null);
check('older apps: every day', JSON.stringify(await has()) === '[[false,false],false,0]', await has());
const oneoff = await create(30);
await photo(oneoff.prayer.id, oneoff.host_token, jpg);
check('one-off photos leave others alone', (await query('select 1 from prayer_photos')).length === 1);
// saved places
const U = '11111111-1111-4111-8111-111111111111',
  V = '22222222-2222-4222-8222-222222222222';
await db.exec(`insert into auth.users values('${U}','a'),('${V}','b')`);
const pid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (n, x = {}) => ({ id: pid(n), name: 'Place ' + n, notes: null, latitude: 51, longitude: 0, sisters: false, wudu: true, ...x });
const sync = async (s = [], rm = []) => {
  await resetLimits();
  return value('select sync_places($1,$2)', [JSON.stringify(s), rm]);
};
const keep = async (s = []) => {
  await resetLimits();
  return value('select keep_places($1)', [JSON.stringify(s)]);
};
const errOf = async (f) => {
  try {
    await f();
    return null;
  } catch (x) {
    return x.message;
  }
};
const rows = async () => (await query('select user_id,id from private.saved_places')).length;
check('needs an account', /Sign in/.test(await errOf(() => sync([P(1)]))) && /Sign in/.test(await errOf(() => keep([P(1)]))));
await as(U);
check('nothing stored without agreeing', (await sync([P(1)])) === null && (await rows()) === 0);
let l = await keep([P(1), P(2)]);
check('agreeing keeps them, in order', l.map((x) => x.name).join() === 'Place 1,Place 2' && l[0].wudu === true, l);
l = await sync([P(1, { name: ' Home ', notes: ' ' })], [pid(2)]);
check('changes and removals', l.length === 1 && l[0].name === 'Home' && l[0].notes === null, l);
l = await keep([P(3)]);
check('a second phone adds its own', l.length === 2 && l[0].name === 'Place 3', l);
await as(V);
check('others see none of it', (await sync()) === null && (await keep()).length === 0);
await sync([P(1)]);
await sync([], [pid(3)]);
await as(U);
check('nor can they change it', (await sync()).length === 2 && (await sync()).find((x) => x.id === pid(1)).name === 'Home');
check('bad ones refused', (await errOf(() => sync([P(9, { name: ' ' })]))) !== null && (await errOf(() => sync([P(9, { latitude: 99 })]))) !== null);
l = await sync(Array.from({ length: 60 }, (_, i) => P(100 + i)));
check('no more than 40', l.length === 40, l.length);
for (const [role, fn] of [
  ['anon', "select public.sync_places('[]','{}')"],
  ['anon', "select public.keep_places('[]')"],
  ['anon', 'select public.forget_places()'],
  ['authenticated', 'select * from private.saved_places'],
  ['authenticated', `select private.places_of('${V}')`],
]) {
  await db.exec('set role ' + role);
  const m = await refusal(fn);
  await db.exec('reset role');
  check(role + ' refused: ' + fn.slice(7, 40), /permission denied/.test(m ?? ''), m);
}
await db.exec('set role authenticated');
check('signed in is allowed', Array.isArray(await value("select public.sync_places('[]','{}')")));
await db.exec('reset role');
await value('select forget_places()');
check('switching off deletes mine only', (await rows()) === 1 && (await sync()) === null);
await as(V);
await value('select delete_my_account()');
check('so does deleting the account', (await rows()) === 0 && (await query('select 1 from private.place_keepers')).length === 0);
