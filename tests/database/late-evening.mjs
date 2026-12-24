// Stopping a regular jama'ah at 23:45, when the next one is just after midnight.
globalThis.startAt = [23, 45];
const { EVERY_DAY, beacon, emptyQueue, holding, join, phone, resetLimits, save, take } = await import('./beacons.mjs');
const { check, db, query, refusal, value } = await import('./database.mjs');

/** A daily one, starting this many minutes from now, with someone who's joined it. Its times are in UTC, like the clock. */
async function daily(minutes) {
  await resetLimits();
  const series = await value('select create_regular_prayer($1,$2,$3)', [beacon(minutes), EVERY_DAY, 'UTC']);
  const guest = phone();
  await save(guest, holding(series.prayer.id, (await join(series.prayer.id)).token));
  await emptyQueue();
  return { ...series, guest };
}
const posted = (series) =>
  query('select id, iqamah_time, repeat_days, occurrence_date::text as day from prayers where regular_id=$1 order by iqamah_time', [
    series.regular_id,
  ]);
const stop = async (series) => {
  await resetLimits();
  return value('select stop_regular_prayer($1,$2)', [series.regular_id, series.host_token]);
};
const today = new Date().toISOString().slice(0, 10);

const soon = await daily(25);
check('the next one is dated tomorrow', (await posted(soon))[0].day > today, await posted(soon));
check('stopping works', await stop(soon));
let left = await posted(soon);
check(
  "one that's about to start stays, and no longer repeats",
  left.length === 1 && left[0].id === soon.prayer.id && left[0].repeat_days === null,
  left,
);
check("people who joined aren't told it's off", !(await take()).some((m) => m.kind === 'cancelled'));
await query('select private.materialize_regular_prayers()');
check('nothing new is posted', (await posted(soon)).length === 1);
check('people can still join it', Boolean((await join(soon.prayer.id)).token));
await resetLimits();
check('and its host can still cancel it', await value('select cancel_prayer($1,$2)', [soon.prayer.id, soon.host_token]));
await emptyQueue();

const almost = await daily(175);
await stop(almost);
check('so does one just under 3 hours away', (await posted(almost)).length === 1);

const later = await daily(190);
await stop(later);
check('one more than 3 hours away goes', (await posted(later)).length === 0);
check(
  "and people who joined are told it's off",
  (await take()).some((m) => m.kind === 'cancelled' && m.prayer_id === later.prayer.id),
);

// Both at once: tonight's just after midnight, and the day after's by hand, as if it had been posted.
const both = await daily(10);
await query(
  `insert into prayers (salah_name, latitude, longitude, location_name, iqamah_time, regular_id, occurrence_date)
   select salah_name, latitude, longitude, location_name, iqamah_time + interval '1 day', regular_id, occurrence_date + 1 from prayers where id = $1`,
  [both.prayer.id],
);
await stop(both);
left = await posted(both);
check('only the next one stays', left.length === 1 && left[0].id === both.prayer.id, left);

const user = '33333333-3333-4333-8333-333333333333';
await query('insert into auth.users values ($1, $2)', [user, 'test@example.com']);
await db.exec(`set test.uid = '${user}'`);
const owned = await daily(25);
await query('select delete_my_account()');
await db.exec("set test.uid = ''");
check('the same when a host deletes their account', (await posted(owned)).length === 1);

await db.exec('set role anon');
check("the public can't call it", /denied/.test((await refusal('select private.remove_later_days($1)', [both.regular_id])) ?? ''));
