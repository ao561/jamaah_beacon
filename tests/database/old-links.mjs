// What an old link was for, once the jama'ah it points to is over or gone.
import { EVERY_DAY, TIME_ZONE, beacon, create, resetLimits } from './beacons.mjs';
import { check, db, query, value } from './database.mjs';

const NOBODY = '00000000-0000-4000-8000-00000000dead';
/** As a visitor, who can't read the tables behind it. */
const link = async (prayer, series = null) => {
  await db.exec('set role anon');
  try {
    return (await query('select old_link($1,$2) as l', [prayer, series]))[0]?.l ?? null;
  } finally {
    await db.exec('reset role');
  }
};
const started = (id, hoursAgo) =>
  query("update prayers set iqamah_time=now()-$2*interval '1 hour', created_at=now()-interval '2 days' where id=$1", [id, hoursAgo]);

const once = await create(30, { salah_name: 'Dhuhr' });
await started(once.prayer.id, 6);
let l = await link(once.prayer.id);
check('says what it was, hours later', l.salah_name === 'Dhuhr' && l.location_name === 'Library' && l.latitude === 51.5 && l.series === null, l);
check('and when', Math.abs(Date.parse(l.was) - Date.now() + 6 * 3600e3) < 5000, l.was);
check('nothing private', Object.keys(l).join() === 'salah_name,location_name,latitude,longitude,was,series', Object.keys(l));
check('nothing for one that never was', (await link(NOBODY)) === null && (await link(NOBODY, NOBODY)) === null);

await resetLimits();
const regular = await value('select create_regular_prayer($1,$2,$3)', [beacon(40, { location_name: 'Hall' }), EVERY_DAY, TIME_ZONE]);
await started(regular.prayer.id, 1);
l = await link(regular.prayer.id);
check('a regular one says when it is next', l.series.id === regular.regular_id && l.series.active && Date.parse(l.series.next_at) > Date.now(), l);
await query('delete from prayers where id=$1', [regular.prayer.id]);
check('which is lost with that day, without the series in the link', (await link(regular.prayer.id)) === null);
l = await link(regular.prayer.id, regular.regular_id);
check('but not with it', l.location_name === 'Hall' && l.was === null && Date.parse(l.series.next_at) > Date.now(), l);
await query('update regular_prayers set active=false where id=$1', [regular.regular_id]);
l = await link(regular.prayer.id, regular.regular_id);
check('says when it no longer repeats', l.series.active === false && l.series.next_at === null, l);

const bad = await create(30);
await query('update prayers set hidden_at=now() where id=$1', [bad.prayer.id]);
check('nothing about one that was taken down', (await link(bad.prayer.id)) === null);
await query('update regular_prayers set active=true, taken_down_at=now() where id=$1', [regular.regular_id]);
check('or a series that was', (await link(regular.prayer.id, regular.regular_id)) === null);
