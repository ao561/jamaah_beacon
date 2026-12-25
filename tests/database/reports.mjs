// Reports: who hears about them, what an admin can do, and that nobody else can.
import { beacon, create, emptyQueue, EVERY_DAY, holding, join, phone, resetLimits, save, take, TIME_ZONE, update } from './beacons.mjs';
import { check, db, query, refusal, value } from './database.mjs';

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const HOST = '00000000-0000-4000-8000-00000000000b';
await query("insert into auth.users values ($1,'admin@example.com'),($2,'host@example.com')", [ADMIN, HOST]);
await query("insert into private.admins (user_id) select id from auth.users where email='admin@example.com'");

/** Does something signed in as someone, with only the permissions the app has. Null is a visitor. */
const as = async (user, work) => {
  await db.exec(`set test.uid='${user ?? ''}'; set role ${user ? 'authenticated' : 'anon'}`);
  try {
    return await work();
  } finally {
    await db.exec("reset role; set test.uid=''");
  }
};
const report = async (id, device, reason = 'not_real') => {
  await resetLimits();
  return as(null, () => value('select report_prayer($1,$2,$3)', [id, 'device-' + device, reason]));
};
const reports = () => as(ADMIN, () => value('select get_reports()'));
const review = (id, down) => as(ADMIN, () => value('select review_report($1,$2)', [id, down]));
const up = async (id) => (await query('select hidden_at from prayers where id=$1', [id]))[0].hidden_at === null;
const kinds = (list) =>
  list
    .map((m) => m.kind)
    .sort()
    .join();
const told = (list, phone) => list.filter((m) => m.endpoint === phone.sub.endpoint);
/** Signed in while the phone saves, as the app does. Straight through the function, as `save` has its own set-up to do. */
const saveAs = async (user, ...args) => {
  await db.exec(`set test.uid='${user ?? ''}'`);
  await save(...args);
  await db.exec("set test.uid=''");
};

// --- Which phones ---
const mine = phone();
const theirs = phone();
const guest = phone();
await saveAs(ADMIN, mine);
await saveAs(HOST, theirs);
await save(guest);
const linked = async () => (await query('select endpoint from private.push_devices where admin_id is not null')).map((d) => d.endpoint);
check('only the phone of the admin is linked', (await linked()).join() === mine.sub.endpoint, await linked());

const a = await create(60, { location_name: 'Hall' });
await emptyQueue();
await report(a.prayer.id, 'one', 'wrong_location');
let sent = await take();
check('only that phone is told', kinds(sent) === 'report' && told(sent, mine).length === 1, sent);
check(
  'what and where, not who',
  sent[0].details.reason === 'wrong_location' &&
    sent[0].details.location_name === 'Hall' &&
    sent[0].details.count === 1 &&
    sent[0].details.hidden === false &&
    !JSON.stringify(sent[0].details).includes('device-'),
  sent[0].details,
);
await report(a.prayer.id, 'one');
check('the same device again says nothing', (await take()).length === 0);

await save(mine);
check('signing out unlinks it', (await linked()).length === 0);
await report(a.prayer.id, 'two');
check('and then it is not told', (await take()).length === 0);
await saveAs(ADMIN, mine);
await query('delete from private.admins');
check('removing the admin unlinks it at once', (await linked()).length === 0);
await query('insert into private.admins (user_id) values ($1)', [ADMIN]);
check('and adding them back does not link phones by itself', (await linked()).length === 0);
await saveAs(ADMIN, mine);

// --- Nobody else ---
for (const [who, user] of [
  ['visitors', null],
  ['other accounts', HOST],
]) {
  const tries = [
    ['see reports', 'select get_reports()', []],
    ['take one down', 'select review_report($1,true)', [a.prayer.id]],
    ['put one back', 'select review_report($1,false)', [a.prayer.id]],
    ['touch updates', 'select review_update($1,true)', [a.prayer.id]],
    ['read the list of admins', 'select * from private.admins', []],
    ['add themselves', 'insert into private.admins (user_id) values ($1)', [HOST]],
    ['call what is behind it', 'select private.take_down($1)', [a.prayer.id]],
    ['read the reports table', 'select * from prayer_reports', []],
  ];
  for (const [what, sql, params] of tries) check(`${who} cannot ${what}`, (await as(user, () => refusal(sql, params))) !== null);
}
check('other accounts are told they are not one', (await as(HOST, () => value('select is_admin()'))) === false);
check('the admin is', (await as(ADMIN, () => value('select is_admin()'))) === true);
check('nothing they tried did anything', await up(a.prayer.id));

// --- Three reports, then putting it back ---
const j = await join(a.prayer.id);
await save(theirs, holding(a.prayer.id, a.host_token));
await save(guest, holding(a.prayer.id, j.token));
await emptyQueue();
check('the third takes it down', (await report(a.prayer.id, 'three', 'inappropriate')) === true && !(await up(a.prayer.id)));
sent = await take();
check('the admin hears that', told(sent, mine)[0]?.details.hidden === true && told(sent, mine)[0].details.count === 3, sent);
check('its host and guests too', kinds(sent) === 'cancelled,cancelled,report', kinds(sent));
let list = await reports();
check(
  'it is on the list, with every reason',
  list.length === 1 && list[0].hidden_at && !list[0].kept && list[0].reports.map((r) => r.reason).join() === 'inappropriate,not_real,wrong_location',
  list,
);
check('the list never says who', !/device/.test(JSON.stringify(list)));

list = await review(a.prayer.id, false);
check('put back', (await up(a.prayer.id)) && list[0].kept && !list[0].hidden_at, list);
sent = await take();
check(
  'people who were told hear it is on again',
  kinds(sent) === 'restored,restored' && !told(sent, mine).length && sent.every((m) => m.beacon?.location_name === 'Hall'),
  sent,
);
for (const d of ['four', 'five', 'six', 'seven']) check('reports no longer take it down: ' + d, (await report(a.prayer.id, d)) === false);
check('still up', await up(a.prayer.id));
await emptyQueue();
await report(a.prayer.id, 'eight');
check('and the admin is not told forever', (await take()).length === 0);

await update(a, { location_name: 'Somewhere else' });
check('until its host changes it', (await report(a.prayer.id, 'nine')) === true && !(await up(a.prayer.id)));

// --- Before their messages had gone ---
await emptyQueue();
await review(a.prayer.id, false);
await emptyQueue();
await review(a.prayer.id, true);
check('an admin can take it down alone', !(await up(a.prayer.id)));
await review(a.prayer.id, false);
check('put back before anyone was told: nothing to say', (await take()).length === 0);

// --- One that is fine ---
const b = await create(50);
await report(b.prayer.id, 'one');
list = await review(b.prayer.id, false);
check('kept while still up', (await up(b.prayer.id)) && list.find((p) => p.id === b.prayer.id).kept);
for (const d of ['two', 'three', 'four', 'five']) await report(b.prayer.id, d);
check('made-up devices cannot take it down', await up(b.prayer.id));
check('the last reported is first', (await reports())[0].id === b.prayer.id);
await query('select cancel_prayer($1,$2)', [b.prayer.id, b.host_token]);
check('gone from the list once cancelled', !(await reports()).some((p) => p.id === b.prayer.id));
check('and says so', /already over/.test(await as(ADMIN, () => refusal('select review_report($1,false)', [b.prayer.id]))));
check('taking it down then is harmless', Array.isArray(await review(b.prayer.id, true)));

// --- One that repeats ---
await resetLimits();
await db.exec(`set test.uid='${HOST}'`);
const s = await value('select create_regular_prayer($1,$2,$3)', [beacon(60, { location_name: 'Weekly' }), EVERY_DAY, TIME_ZONE]);
await db.exec("set test.uid=''");
await query('select private.materialize_regular_prayers()');
const days = async () => query('select id, hidden_at from prayers where regular_id=$1 order by iqamah_time', [s.regular_id]);
const active = () => value('select active from regular_prayers where id=$1', [s.regular_id]);
const follower = phone();
await save(follower, [], [], { follows: { minutes: 60, series: [s.regular_id] } });
await emptyQueue();
await report(s.prayer.id, 'one');
await review(s.prayer.id, true);
check('every day goes', (await days()).every((d) => d.hidden_at) && !(await active()), await days());
sent = await take();
check('its followers hear once', kinds(told(sent, follower)) === 'ended' && told(sent, follower)[0].details.reported, sent);
const restart = () => as(HOST, () => refusal('select restart_regular_prayer($1)', [s.regular_id]));
check('its host cannot restart it', /taken down/.test(await restart()) && !(await active()), await restart());
await query('select private.materialize_regular_prayers()');
check(
  'and no more days are posted',
  (await days()).every((d) => d.hidden_at),
);
await review(s.prayer.id, false);
check('all of it comes back', (await days()).every((d) => !d.hidden_at) && (await active()), await days());
sent = await take();
check('and followers hear that', told(sent, follower).length > 0 && told(sent, follower).every((m) => m.kind === 'restored'), sent);
await query('select stop_regular_prayer($1,$2)', [s.regular_id, s.host_token]);
check('a host who stops their own can still restart it', (await restart()) === null && (await active()));

// --- What hosts write ---
const say = async (created, words) => {
  await resetLimits();
  await db.exec("update private.host_updates set created_at=created_at-interval '3 minutes'");
  return (await value('select send_update($1,$2,$3)', [created.prayer.id, created.host_token, words]))[0].id;
};
const reportUpdate = async (id, device) => {
  await resetLimits();
  return as(null, () => value('select report_update($1,$2)', [id, 'device-' + device]));
};
const c = await create(40, { location_name: 'Office' });
const u = await say(c, 'Use the side entrance');
await emptyQueue();
await reportUpdate(u, 'one');
sent = await take();
check('told about a reported update', kinds(sent) === 'report' && sent[0].details.about === 'update' && !sent[0].details.hidden, sent);
check('its words are not kept in the message', !JSON.stringify(sent[0].details).includes('side'));
await reportUpdate(u, 'two');
sent = await take();
check('and when it goes', sent[0]?.details.hidden === true, sent);
const office = async () => (await reports()).find((p) => p.id === c.prayer.id);
let o = await office();
check(
  'listed with its words',
  o.updates.length === 1 && o.updates[0].body === 'Use the side entrance' && o.updates[0].hidden && o.updates[0].count === 2,
  o,
);
const seen = () => value('select get_updates($1)', [c.prayer.id]);
await as(ADMIN, () => query('select review_update($1,false)', [u]));
check('put back', (await seen()).length === 1 && (await office()).updates[0].kept);
check('reports leave it alone', (await reportUpdate(u, 'three')) === false && (await seen()).length === 1 && (await take()).length === 0);
check('and its host can write again', (await say(c, 'Bring a mat')) !== u);
await as(ADMIN, () => query('select review_update($1,true)', [u]));
check('an admin can take it away', (await seen()).length === 1 && (await office()).updates.find((x) => x.id === u).hidden);
await query('select delete_update($1,$2)', [u, c.host_token]);
check('one its host deleted is not shown', !(await office())?.updates.length, await office());

// --- Photos ---
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex').toString('base64');
await resetLimits();
await query('select set_prayer_photo($1,$2,$3)', [c.prayer.id, c.host_token, JPEG]);
await report(c.prayer.id, 'one', 'inappropriate');
await review(c.prayer.id, true);
const photo = () => value('select get_prayer_photo($1)', [c.prayer.id]);
check('the admin can still see its photo', /^data:image/.test(await as(ADMIN, photo)));
check('nobody else can', (await as(HOST, photo)) === null && (await as(null, photo)) === null);

// --- Trouble with notifications ---
await db.exec('alter table private.push_queue rename to elsewhere');
const d = await create(30);
await report(d.prayer.id, 'one');
await report(d.prayer.id, 'two');
check('a report still counts if nobody can be told', (await report(d.prayer.id, 'three')) === true);
await db.exec('alter table private.elsewhere rename to push_queue');
await query("update prayers set iqamah_time=now()-interval '2 days'");
await query('select private.prune_expired_beacons()');
check('nothing is kept afterwards', (await reports()).length === 0 && !(await query('select 1 from private.kept_prayers')).length);
await query('delete from auth.users where id=$1', [ADMIN]);
check('deleting the account ends it', (await query('select 1 from private.admins')).length === 0 && (await linked()).length === 0);
