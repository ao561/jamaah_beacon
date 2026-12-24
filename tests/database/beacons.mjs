// Every migration, applied the way the live database had them, and helpers that act as the app.
import crypto from 'node:crypto';
import { check, db, migrate, migrations, query, refusal, value } from './database.mjs';

export const TIME_ZONE = 'Europe/London';
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const inMinutes = (minutes) => new Date(Date.now() + minutes * 6e4).toISOString();
export const at = (minutes) => ({ iqamah_time: inMinutes(minutes) });
export const beacon = (minutes, more = {}) => ({
  salah_name: 'Asr',
  latitude: 51.5,
  longitude: -0.1,
  location_name: 'Library',
  ...at(minutes),
  ...more,
});

export const resetLimits = () => db.exec('delete from private.rate_limits');
export const create = async (minutes, more) => {
  await resetLimits();
  return value('select create_prayer($1)', [beacon(minutes, more)]);
};
export const join = async (id) => {
  await resetLimits();
  return value('select join_prayer($1)', [id]);
};
export const update = async (created, changes) => {
  await resetLimits();
  return value('select update_prayer($1,$2,$3)', [created.prayer.id, created.host_token, changes]);
};

// People were already using the app when 0010 arrived, so start with a beacon from before it. From
// there every file says it's safe to run twice, so run them twice.
const PUSH_KEY = "select secret from vault.secrets where name='push_key'";
for (const file of migrations) if (file < '0010') await migrate(file);
const earlier = await create(30);
await migrate('0010_notifications.sql');
/** What the sending program has to know. */
export const pushKey = await value(PUSH_KEY);
for (const file of migrations) {
  if (file < '0010') continue;
  await migrate(file);
  await migrate(file);
}
check('migrations can be run twice', true);
check('an earlier beacon is untouched', (await query('select 1 from prayers where id=$1', [earlier.prayer.id])).length === 1);
check('the sending key stays the same', (await value(PUSH_KEY)) === pushKey && pushKey.length > 60);
check('sending is checked every 10 seconds', (await value("select s from cron.job where name='send-push'")) === '10 seconds');

// --- Phones with notifications on ---

const SETTINGS = {
  reminder_minutes: 15,
  changes: true,
  joins: true,
  quiet_from: null,
  quiet_to: null,
  hide_details: false,
  timezone: TIME_ZONE,
};

let phones = 0;
export const phone = () => ({
  secret: crypto.randomBytes(16).toString('hex'),
  sub: { endpoint: `https://fcm.googleapis.com/fcm/send/p${++phones}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } },
});
/** How a phone proves what it joined or hosts. */
export const holding = (id, token) => [{ id, token }];

const saving = (phone, beacons = [], series = [], settings = {}, sub = {}) => [
  phone.secret,
  { ...phone.sub, ...sub },
  { ...SETTINGS, ...settings },
  JSON.stringify(beacons),
  JSON.stringify(series),
];
const SAVE = 'select save_push($1,$2,$3,$4,$5)';
export const save = async (...args) => {
  await resetLimits();
  return value(SAVE, saving(...args));
};
export const saveRefusal = async (...args) => {
  await resetLimits();
  return refusal(SAVE, saving(...args));
};
/** Null if whoever is asking now, such as the public, may save this phone. */
export const saveAsIs = (phone) => refusal(SAVE, saving(phone));

// --- The sending program ---

export const claim = (most = 100) => value('select claim_push($1,$2)', [pushKey, most]);
export const finish = (done = [], retry = [], gone = [], sent = 0) => query('select finish_push($1,$2,$3,$4,$5)', [pushKey, done, retry, gone, sent]);
export const queue = () => query('select * from private.push_queue');
export const emptyQueue = () => db.exec('delete from private.push_queue');
export const skipWaiting = () => query("update private.push_queue set send_after=now()-interval '1 second' where claimed_at is null");
/** Sends everything that's queued, without waiting for it to be due. */
export const take = async () => {
  await skipWaiting();
  const claimed = await claim();
  await finish(claimed.map((m) => m.id));
  return claimed;
};
export const follows = () => query('select * from private.push_follows');
export const due = () => value('select private.send_push()');
