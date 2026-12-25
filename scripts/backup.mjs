// A weekly copy of the live database, kept on this Mac. See "Backups" in docs/SETUP.md.
//
//   node scripts/backup.mjs install          back up now, then every week
//   node scripts/backup.mjs now              back up once
//   node scripts/backup.mjs restore <file>   write the SQL that puts back what's missing. Changes nothing itself
//   node scripts/backup.mjs uninstall        stop. The copies stay until you delete them
//
// Installing copies this file next to the backups, so it still runs if the project is moved. That's why it
// uses nothing but Node, and why it needs installing again after a change here.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const DAY = 864e5;
export const EVERY_DAYS = 7;
/** The privacy policy says about four weeks. */
export const KEEP_DAYS = 28;
/** Missed by this long, it's worth interrupting someone. Until then, tomorrow's try will probably do. */
const LATE_DAYS = 10;

const LABEL = 'jamaah-beacon.backup';
const HOME = path.join(os.homedir(), 'Library/Application Support/Jamaah Beacon');
export const FOLDER = path.join(HOME, 'backups');
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);

/**
 * What's kept, parents first, as that's the order it goes back in.
 *   needs: skip a row if what it belongs to isn't there.  unlink: keep the row, without the link.
 */
export const KEPT = {
  // Not passwords or sign-in codes. Sign-in fails if those codes are null, so they go back in as empty.
  'auth.users': {
    columns:
      'instance_id, id, aud, role, email, email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous',
    blank: ['confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change'],
  },
  'auth.identities': {
    columns: 'provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, id',
    needs: { user_id: 'auth.users.id' },
  },
  'public.profiles': { needs: { id: 'auth.users.id' } },
  'private.admins': { needs: { user_id: 'auth.users.id' } },
  'public.regular_prayers': { unlink: { owner_id: 'auth.users.id' } },
  'private.regular_skips': { needs: { regular_id: 'public.regular_prayers.id' } },
  'private.place_keepers': { needs: { user_id: 'auth.users.id' } },
  'private.saved_places': { needs: { user_id: 'private.place_keepers.user_id' } },
  'private.follow_keepers': { needs: { user_id: 'auth.users.id' } },
  'private.kept_follows': { needs: { user_id: 'private.follow_keepers.user_id', regular_id: 'public.regular_prayers.id' } },
  'private.push_devices': { unlink: { admin_id: 'private.admins.user_id' } },
  'private.push_series': { needs: { device_id: 'private.push_devices.id', regular_id: 'public.regular_prayers.id' } },
  'private.daily_stats': {},
};

/** Each day's jama'ahs and everything about them, which are deleted within about a day anyway. */
export const LEFT_OUT = [
  'public.prayers',
  'public.prayer_photos',
  'public.prayer_reports',
  'public.prayer_tokens',
  'private.prayer_owners',
  'private.kept_prayers',
  'private.host_updates',
  'private.host_update_reports',
  'private.push_announced',
  'private.push_follows',
  'private.push_queue',
  'private.rate_limits',
];

const text = (value) => `'${value.replaceAll("'", "''")}'`;

/** One query, so everything is from the same moment. */
export const BACKUP_SQL = `select json_build_object(
  'made_at', now(),
  'sees_all', (select rolbypassrls or rolsuper from pg_roles where rolname = current_user),
  'unknown', (select coalesce(json_agg(schemaname || '.' || tablename), '[]') from pg_tables
    where schemaname in ('public', 'private') and schemaname || '.' || tablename not in (${[...Object.keys(KEPT), ...LEFT_OUT].map(text).join(', ')})),
  'tables', json_build_object(${Object.entries(KEPT)
    .map(([table, { columns = '*' }]) => `${text(table)}, (select coalesce(json_agg(t), '[]') from (select ${columns} from ${table}) t)`)
    .join(',\n    ')})
) as backup`;

/** Stops rather than keep a copy with something missing. */
export function checkBackup(backup) {
  if (!backup?.sees_all) throw new Error("The database login can't see every row");
  for (const table of Object.keys(KEPT)) if (!Array.isArray(backup.tables?.[table])) throw new Error(`${table} is missing`);
  return backup;
}

const column = (ref) => ref.slice(ref.lastIndexOf('.') + 1);
const parent = (ref) => ref.slice(0, ref.lastIndexOf('.'));

/** Adds rows that are missing and leaves the rest alone. Nobody is notified, and it's all or nothing. */
export function restoreSql(backup, only = Object.keys(KEPT)) {
  const unknown = only.filter((table) => !KEPT[table]);
  if (unknown.length) throw new Error(`Not in backups: ${unknown.join(', ')}`);
  const steps = Object.keys(KEPT)
    .filter((table) => only.includes(table) && backup.tables[table].length)
    .map((table) => {
      const { needs = {}, unlink = {}, blank = [] } = KEPT[table];
      const rows = backup.tables[table];
      const names = Object.keys(rows[0]);
      const link = (name, ref) => `(select p.${column(ref)} from ${parent(ref)} p where p.${column(ref)} = r.${name})`;
      const values = [...names.map((name) => (unlink[name] ? link(name, unlink[name]) : `r."${name}"`)), ...blank.map(() => "''")];
      const where = Object.entries(needs).map(([name, ref]) => `${link(name, ref)} is not null`);
      const insert = `insert into ${table} (${[...names, ...blank].map((name) => `"${name}"`).join(', ')})
select ${values.join(', ')}
  from json_populate_recordset(null::${table}, ${text(JSON.stringify(rows))}) r
${where.length ? ` where ${where.join(' and ')}\n` : ''}on conflict do nothing;`;
      // Supabase looks after the auth tables, and there are no triggers of ours on them.
      return table.startsWith('auth.') ? insert : `alter table ${table} disable trigger user;\n${insert}\nalter table ${table} enable trigger user;`;
    });
  return `-- What's missing, from the backup made at ${backup.made_at}. Holds personal data: delete it afterwards.\nbegin;\n${steps.join('\n\n')}\ncommit;\n`;
}

const NAME = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z\.json\.gz$/;
const madeAt = (name) => Date.parse(name.replace(NAME, '$1T$2:$3:$4Z'));
/** Oldest first. */
export const copies = (folder = FOLDER) =>
  fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter((f) => NAME.test(f))
        .sort()
    : [];
/** Infinity if there's never been one. */
export const daysSince = (folder = FOLDER, now = Date.now()) => {
  const last = copies(folder).at(-1);
  return last ? (now - madeAt(last)) / DAY : Infinity;
};
export const readBackup = (file) => checkBackup(JSON.parse(gunzipSync(fs.readFileSync(file))));

/** Saves it, reads it back, and only then clears out the old ones. */
export function save(backup, folder = FOLDER, now = new Date()) {
  checkBackup(backup);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.chmodSync(folder, 0o700);
  const file = path.join(folder, `${now.toISOString().slice(0, 19).replaceAll(':', '-')}Z.json.gz`);
  const partial = `${file}.part`;
  const json = JSON.stringify(backup);
  fs.writeFileSync(partial, gzipSync(json), { mode: 0o600 });
  if (JSON.stringify(readBackup(partial)) !== json) throw new Error("The saved copy doesn't match");
  fs.renameSync(partial, file);
  for (const old of copies(folder)) if (now - madeAt(old) >= KEEP_DAYS * DAY - DAY / 2) fs.rmSync(path.join(folder, old));
  // Left behind by a restore, or by a backup that was cut off.
  for (const f of fs.readdirSync(folder)) if (/^restore-.*\.sql$|\.part$/.test(f)) fs.rmSync(path.join(folder, f));
  return file;
}

function download(project) {
  const query = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'backup-')), 'query.sql');
  fs.writeFileSync(query, BACKUP_SQL);
  try {
    const args = ['db', 'query', `--remote=${project}`, '--read-only', '--agent', 'no', '-o', 'json', '-f', query];
    // Its messages are shown on failure, and never what it downloaded.
    const out = execFileSync('supabase', args, {
      cwd: os.tmpdir(),
      encoding: 'utf8',
      maxBuffer: 2 ** 30,
      timeout: 3e5,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(out)[0].backup;
  } catch (err) {
    throw new Error(
      `Couldn't download it: ${String(err.stderr || err.code || err.name)
        .trim()
        .slice(-300)}`,
    );
  } finally {
    fs.rmSync(path.dirname(query), { recursive: true });
  }
}

function backUp(project) {
  const backup = download(project);
  const file = save(backup);
  const rows = Object.values(backup.tables).reduce((sum, table) => sum + table.length, 0);
  console.log(`${new Date().toISOString()} Saved ${rows} rows to ${file}`);
  if (backup.unknown.length) {
    tell(
      'The backup needs updating',
      `It was saved, but without these new tables: ${backup.unknown.join(', ')}. Add them to scripts/backup.mjs and install it again.`,
    );
  }
}

function tell(title, message) {
  console.error(`${title}. ${message}`);
  if (process.platform !== 'darwin' || !process.argv.includes('--scheduled')) return;
  const script = ['on run a', 'display alert (item 1 of a) message (item 2 of a) giving up after 43200', 'end run'];
  execFileSync('osascript', [...script.flatMap((line) => ['-e', line]), `Jama'ah Beacon: ${title}`, message]);
}

/** Every day at noon, on waking if it was asleep then, and at login. Most days there's nothing to do. */
function scheduled(project) {
  if (daysSince() < EVERY_DAYS - 0.5) return;
  try {
    backUp(project);
  } catch (err) {
    console.error(`${new Date().toISOString()} ${err.message}`);
    const days = daysSince();
    if (days < LATE_DAYS) return;
    const last = days === Infinity ? 'There are no backups yet' : `The last one was ${Math.floor(days)} days ago`;
    tell("The backup isn't working", `${last}. ${err.message}`);
  }
}

/** Where it's found on the PATH, which stays the same when Homebrew updates it. */
const find = (program) => {
  const folder = process.env.PATH.split(':').find((dir) => !dir.includes('node_modules') && fs.existsSync(path.join(dir, program)));
  if (!folder) throw new Error(`${program} isn't installed`);
  return path.join(folder, program);
};
const xml = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

export function plist(project, node, supabase) {
  const run = [node, path.join(HOME, 'backup.mjs'), 'scheduled', `--project=${project}`, '--scheduled'];
  const log = path.join(HOME, 'backup.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>${run.map((arg) => `<string>${xml(arg)}</string>`).join('')}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(`${path.dirname(supabase)}:/usr/bin:/bin`)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}

const launchctl = (...args) => execFileSync('launchctl', args, { stdio: 'pipe' });
function uninstall() {
  try {
    launchctl('bootout', `gui/${process.getuid()}/${LABEL}`);
  } catch {
    // It wasn't running.
  }
  fs.rmSync(PLIST, { force: true });
}

function install(project) {
  if (process.platform !== 'darwin') throw new Error('The weekly schedule is only for a Mac. Elsewhere, run "now" from cron');
  const file = plist(project, find('node'), find('supabase'));
  backUp(project);
  uninstall();
  fs.copyFileSync(import.meta.filename, path.join(HOME, 'backup.mjs'));
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.writeFileSync(PLIST, file);
  launchctl('bootstrap', `gui/${process.getuid()}`, PLIST);
  try {
    // Time Machine would keep them for longer than the privacy policy says.
    execFileSync('tmutil', ['addexclusion', FOLDER], { stdio: 'pipe' });
  } catch {
    console.warn(`Couldn't leave them out of Time Machine. If you use it, exclude ${FOLDER} yourself.`);
  }
  console.log('It will now back up every week.');
}

/** From the schedule, or the project's own settings. */
function findProject() {
  const given = process.argv.find((arg) => arg.startsWith('--project='))?.slice(10);
  if (given) return given;
  const settings = new URL('../.env.local', import.meta.url);
  const found = fs.existsSync(settings) && /^VITE_SUPABASE_URL=["']?https:\/\/([a-z0-9]+)\.supabase\.co/m.exec(fs.readFileSync(settings, 'utf8'));
  if (!found) throw new Error('Say which project: --project=<ref>');
  return found[1];
}

function restore(file, ...only) {
  if (!file) throw new Error(`Say which backup. There are: ${copies().join(', ') || 'none'}`);
  const from = fs.existsSync(file) ? file : path.join(FOLDER, file);
  const to = path.join(FOLDER, `restore-${Date.now()}.sql`);
  fs.writeFileSync(to, restoreSql(readBackup(from), only.length ? only : undefined), { mode: 0o600 });
  console.log(
    `Nothing has changed yet. To put back what's missing:\n  supabase db query --remote=${findProject()} --yes -f "${to}"\nThen delete that file.`,
  );
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const commands = {
    now: () => backUp(findProject()),
    scheduled: () => scheduled(findProject()),
    install: () => install(findProject()),
    uninstall,
    restore: () => restore(...rest),
  };
  if (!commands[command]) throw new Error(`Say what to do: ${Object.keys(commands).join(', ')}`);
  try {
    commands[command]();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
