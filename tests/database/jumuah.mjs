// Jumu'ah is only on Fridays, even for someone who goes around the app. It's a Thursday here, at 12:30, so
// today is refused and the same time tomorrow is fine.
globalThis.startOn = 4;
const { EVERY_DAY, TIME_ZONE, at, beacon, create, resetLimits, update } = await import('./beacons.mjs');
const { check, db, query, refusal, value } = await import('./database.mjs');

const JUMUAH = { salah_name: 'Jumuah' };
const TODAY = 60;
const TOMORROW = 23.5 * 60;
const CREATE = 'select create_prayer($1)';
const REGULAR = 'select create_regular_prayer($1,$2,$3)';
const attempt = async (sql, params) => {
  await resetLimits();
  return refusal(sql, params);
};
const onlyFridays = (message) => /only on Fridays/.test(message ?? '');

// one-offs
check('refused on a Thursday', onlyFridays(await attempt(CREATE, [beacon(TODAY, JUMUAH)])));
check('other prayers are fine on a Thursday', (await attempt(CREATE, [beacon(TODAY)])) === null);
const friday = await create(TOMORROW, JUMUAH);
check('fine on the Friday', friday.prayer.salah_name === 'Jumuah');

// changing one
const EDIT = 'select update_prayer($1,$2,$3)';
const dhuhr = await create(TODAY, { salah_name: 'Dhuhr' });
const change = (made, changes) => attempt(EDIT, [made.prayer.id, made.host_token, changes]);
check("Thursday's Dhuhr can't become Jumu'ah", onlyFridays(await change(dhuhr, JUMUAH)));
check('nor move to a Thursday', onlyFridays(await change(friday, at(TODAY))));
check('both together are fine', (await update(dhuhr, { ...JUMUAH, ...at(TOMORROW) })).salah_name === 'Jumuah');
check('running late is fine', (await change(friday, at(TOMORROW + 10))) === null);

// regular ones
check("can't start on a Thursday", onlyFridays(await attempt(REGULAR, [beacon(TODAY, JUMUAH), [5], TIME_ZONE])));
check('and nothing is left behind', (await query('select 1 from regular_prayers')).length === 0);
await resetLimits();
const weekly = await value(REGULAR, [beacon(TOMORROW, JUMUAH), [5], TIME_ZONE]);
check('starting on the Friday is fine', weekly.prayer.salah_name === 'Jumuah');
await resetLimits();
const daily = await value(REGULAR, [beacon(TODAY, { salah_name: 'Dhuhr' }), EVERY_DAY, TIME_ZONE]);
check("one Thursday of a daily Dhuhr can't become Jumu'ah", onlyFridays(await change(daily, JUMUAH)));

// next week's is posted by the timer: it must never be stopped, or no regular jama'ah would be posted
await query('delete from prayers where id=$1', [weekly.prayer.id]);
await query('select private.materialize_regular_prayers()');
check('the timer still posts it', (await query('select 1 from prayers where regular_id=$1', [weekly.regular_id])).length === 1);

// one from before this rule, on the wrong day
const [{ id }] = await query(
  `insert into prayers (salah_name, latitude, longitude, location_name, iqamah_time) values ('Dhuhr', 51.5, -0.1, 'Old', $1) returning id`,
  [at(TODAY).iqamah_time],
);
await db.exec('alter table prayers disable trigger jumuah_on_fridays');
await query("update prayers set salah_name='Jumuah' where id=$1", [id]);
await db.exec('alter table prayers enable trigger jumuah_on_fridays');
check('people can still join an earlier one', (await attempt('select join_prayer($1)', [id])) === null);
check('and it can be tidied away', (await refusal('delete from prayers where id=$1', [id])) === null);

// around the world: half past one on their clocks
const could = (moment, longitude, timezone = null) => value('select private.could_be_friday($1,$2,$3)', [moment, longitude, timezone]);
const PLACES = {
  London: [-0.1, 'Europe/London'],
  Makkah: [39.8, 'Asia/Riyadh'],
  Jakarta: [106.8, 'Asia/Jakarta'],
  Kashgar: [76, 'Asia/Shanghai'],
  Auckland: [174.8, 'Pacific/Auckland'],
  'Los Angeles': [-118.2, 'America/Los_Angeles'],
  Honolulu: [-157.9, 'Pacific/Honolulu'],
  Apia: [-171.8, 'Pacific/Apia'],
};
for (const [name, [longitude, zone]] of Object.entries(PLACES)) {
  const on = (day) => value("select (($1::date + time '13:30') at time zone $2)::text", [day, zone]);
  check(`${name}: Friday is fine`, (await could(await on('2026-06-12'), longitude)) && (await could(await on('2026-06-12'), longitude, zone)));
  check(
    `${name}: Wednesday and Sunday aren't`,
    !(await could(await on('2026-06-10'), longitude)) && !(await could(await on('2026-06-14'), longitude)),
  );
  // Beside the date line, the longitude alone can't tell one day from the next.
  if (longitude > -150)
    check(
      `${name}: nor Thursday and Saturday`,
      !(await could(await on('2026-06-11'), longitude)) && !(await could(await on('2026-06-13'), longitude)),
    );
}

await db.exec('set role anon');
check("the public can't call it", /denied/.test((await refusal('select private.could_be_friday(now(), 0, null)')) ?? ''));
