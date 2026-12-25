// The weekly backup: copy everything, lose it, and put it back.
import { BACKUP_SQL, KEPT, checkBackup, restoreSql } from '../../scripts/backup.mjs';
import { EVERY_DAY, TIME_ZONE, beacon, resetLimits } from './beacons.mjs';
import { check, db, query, value } from './database.mjs';

// The rest of Supabase's sign-in tables, as far as backups go.
await db.exec(`
  alter table auth.users add instance_id uuid, add aud text, add role text, add email_confirmed_at timestamptz, add last_sign_in_at timestamptz,
    add raw_app_meta_data jsonb, add raw_user_meta_data jsonb, add created_at timestamptz default now(), add updated_at timestamptz,
    add is_sso_user boolean not null default false, add is_anonymous boolean not null default false, add encrypted_password text,
    add confirmation_token text, add recovery_token text, add email_change_token_new text, add email_change text;
  create unique index on auth.users (email) where not is_sso_user;
  create table auth.identities (id uuid primary key default gen_random_uuid(), provider_id text, provider text, unique (provider_id, provider),
    user_id uuid not null references auth.users (id) on delete cascade, identity_data jsonb, email text generated always as (lower(identity_data ->> 'email')) stored,
    last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
`);

const [ANNA, BILAL] = ['a', 'b'].map((c) => `${c.repeat(8)}-0000-4000-8000-000000000001`);
const DEVICE = 'd'.repeat(8) + '-0000-4000-8000-000000000001';
for (const [uid, name] of [
  [ANNA, 'anna'],
  [BILAL, 'bilal'],
]) {
  await query(
    "insert into auth.users (id, email, encrypted_password, recovery_token, raw_user_meta_data) values ($1,$2,'secret-hash','secret-code',$3)",
    [uid, `${name}@example.com`, { note: `it's "${name}" \\ $$ ☪` }],
  );
  await query("insert into auth.identities (provider_id, provider, user_id, identity_data) values ($1,'google',$2,$3)", [
    name,
    uid,
    { email: `${name}@example.com` },
  ]);
  await query('insert into profiles (id, display_name) values ($1,$2)', [uid, name]);
}
await resetLimits();
const made = await value('select create_regular_prayer($1,$2,$3)', [
  beacon(40, { location_name: "St John's; room\n2", location_notes: '\\ring the bell\\' }),
  EVERY_DAY,
  TIME_ZONE,
]);
const series = made.regular_id;
await query("update regular_prayers set owner_id=$2, photo='\\x00ff10'::bytea, photo_type='image/webp' where id=$1", [series, ANNA]);
await db.exec(`
  insert into private.admins (user_id) values ('${ANNA}');
  insert into private.regular_skips values ('${series}', current_date + 3);
  insert into private.place_keepers (user_id) values ('${ANNA}');
  insert into private.saved_places (user_id, id, name, latitude, longitude) values ('${ANNA}', gen_random_uuid(), 'Work', 51.5, -0.1);
  insert into private.follow_keepers (user_id) values ('${BILAL}');
  insert into private.kept_follows (user_id, regular_id) values ('${BILAL}', '${series}');
  insert into private.push_devices (id, secret_hash, endpoint, p256dh, auth, timezone, admin_id, changes, joins, hide_details) values ('${DEVICE}', repeat('a', 64), 'https://web.push.apple.com/1', repeat('k', 87), repeat('s', 22), 'Europe/London', '${ANNA}', true, true, false);
  insert into private.push_series (device_id, regular_id, role) values ('${DEVICE}', '${series}', 'follower');
  delete from private.push_queue;
`);

const copy = async () => (await query(BACKUP_SQL))[0].backup;
const lose = () =>
  db.exec(
    'delete from prayers; delete from regular_prayers; delete from private.push_devices; delete from auth.users; delete from private.daily_stats; delete from private.push_queue',
  );
const saved = JSON.parse(JSON.stringify(await copy()));

check('every table is either kept or left out', saved.unknown.length === 0, saved.unknown);
check(
  'it has everything',
  checkBackup(saved) && Object.values(saved.tables).every((rows) => rows.length),
  Object.entries(saved.tables).filter(([, rows]) => !rows.length),
);
check('except passwords and sign-in codes', !/secret-hash|secret-code/.test(JSON.stringify(saved)));
check(
  'and who joined',
  !JSON.stringify(saved).includes(made.host_token) && !Object.keys(saved.tables).some((t) => /prayer_tokens|\.prayers/.test(t)),
);

await lose();
check(
  'then it is all gone',
  Object.values((await copy()).tables).every((rows) => !rows.length),
);
await db.exec(restoreSql(saved));
const back = await copy();
for (const table of Object.keys(KEPT)) {
  check(`${table} comes back the same`, JSON.stringify(back.tables[table]) === JSON.stringify(saved.tables[table]), [
    back.tables[table],
    saved.tables[table],
  ]);
}
check(
  'sign-in will work',
  (await value(
    "select count(*) from auth.users where confirmation_token='' and recovery_token='' and email_change_token_new='' and email_change=''",
  )) == 2,
);
check('nobody is notified', (await value('select count(*) from private.push_queue')) == 0);
check('triggers are back on', (await value("select count(*) from pg_trigger where tgenabled='D'")) == 0);
await db.exec(restoreSql(saved));
check('twice does no harm', JSON.stringify((await copy()).tables) === JSON.stringify(back.tables));

await query("update profiles set display_name='newer' where id=$1", [ANNA]);
await query('delete from regular_prayers');
await db.exec(restoreSql(saved, ['public.regular_prayers', 'private.push_series']));
check(
  'one part can be put back alone',
  (await value('select count(*) from private.push_series')) == 1 && (await value('select count(*) from private.kept_follows')) == 0,
);
check('without undoing newer changes', (await value('select display_name from profiles where id=$1', [ANNA])) === 'newer');

await lose();
await query("insert into auth.users (id, email) values (gen_random_uuid(), 'anna@example.com')");
await db.exec(restoreSql(saved));
check(
  'someone who has signed up again keeps their new account',
  (await value("select count(*) from auth.users where email='anna@example.com' and id<>$1", [ANNA])) == 1,
);
check(
  'and their old one is left out',
  (await value('select count(*) from profiles')) == 1 && (await value('select count(*) from private.saved_places')) == 0,
);
check('but what they hosted still comes back', (await query('select owner_id from regular_prayers'))[0].owner_id === null);
check('and so does their phone', (await query('select admin_id from private.push_devices'))[0].admin_id === null);
