// Runs the database and browser checks, a few at a time: node tests/run.mjs database|browser [part of a name]
// See README.md.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const [kind, only = ''] = process.argv.slice(2);

/** What each browser file covers: a part of the app, then optionally how it's shown. */
const BROWSER = {
  joining: [''],
  basics: ['map', 'closest-zoom', 'welcome', 'account', 'new-version'],
  sheets: [''],
  hosting: ['nowhere', 'rough', 'asked', 'search', 'invite light', 'invite small', 'axe light', 'axe dark'],
  'in-reach': [''],
  mine: ['guest light', 'guest small', 'elsewhere', 'offline'],
  menu: ['light', 'dark', 'wide', 'small'],
  finding: ['list light', 'list wide', 'search light', 'host light', 'link light'],
  mosques: ['map light', 'map dark', 'zoom light', 'quiet light', 'times light', 'night light'],
  notifications: ['join light', 'nojoin', 'iphonejoin', 'blockedjoin', 'open', 'refuse', 'blocked', 'iphone', 'offline', 'worker', 'push'],
  'saved-places': ['save', 'host light', 'host small', 'many', 'edit light', 'account', 'axe light', 'axe dark'],
  following: ['follow light', 'follow small', 'pushon', 'mine light', 'account', 'axe light', 'axe dark'],
  'old-links': ['once light', 'once small', 'weekly light', 'weekly small', 'posted', 'over', 'unknown', 'located', 'live', 'axe light', 'axe dark'],
  'zooming-out': ['light', 'dark', 'saver'],
  reports: ['review light', 'review small', 'off', 'others', 'visitor', 'axe light', 'axe dark'],
  'host-updates': ['host light', 'host small', 'host wide', 'guest light', 'guest small', 'settings', 'axe light', 'axe dark'],
};

let jobs;
if (kind === 'database') {
  const setup = ['clock.mjs', 'database.mjs', 'beacons.mjs'];
  jobs = fs
    .readdirSync(path.join(here, kind))
    .filter((f) => f.endsWith('.mjs') && !setup.includes(f))
    .map((f) => [f.slice(0, -4)]);
} else if (kind === 'browser') {
  jobs = Object.entries(BROWSER).flatMap(([file, parts]) => parts.map((part) => [file, ...part.split(' ').filter(Boolean)]));
} else {
  throw new Error('Usage: node tests/run.mjs database|browser [part of a name]');
}
jobs = jobs.filter((job) => job.join(' ').includes(only));
if (!jobs.length) throw new Error(`Nothing is called "${only}"`);

if (kind === 'browser' && !process.env.DIST) {
  // Made-up addresses and keys: nothing here reaches a real service. The page swaps them for local ones.
  const { build } = await import('vite');
  Object.assign(process.env, {
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'test',
    VITE_CARTO_KEY: 'test',
    VITE_MAPTILER_KEY: 'test',
    VITE_SENTRY_DSN: 'https://00000000000000000000000000000000@example.ingest.sentry.io/1',
    VITE_PUSH_PUBLIC_KEY: Buffer.from(
      await crypto.subtle.exportKey(
        'raw',
        (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])).publicKey,
      ),
    ).toString('base64url'),
    VITE_PUSH_OPEN: 'true',
    VITE_EMAIL_SIGNIN: 'false',
  });
  await build({ root: path.join(here, '..'), logLevel: 'error', build: { outDir: path.join(here, 'out/site'), emptyOutDir: true } });
}

const LIMIT_MS = 75_000;
function run([file, ...args]) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(here, kind, `${file}.mjs`), ...args], { cwd: path.join(here, '..') });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    const limit = setTimeout(() => {
      output += '\nTook too long';
      child.kill('SIGKILL');
    }, LIMIT_MS);
    child.on('close', (code) => {
      clearTimeout(limit);
      resolve({ passed: (output.match(/^PASS /gm) ?? []).length, ok: code === 0, output });
    });
  });
}

const started = Date.now();
const failures = [];
let checks = 0;
const waiting = [...jobs];
// Chrome with too little processor time makes slow pages look like broken ones.
const atOnce = Math.max(1, Math.min(kind === 'browser' ? 4 : 6, os.availableParallelism() - 1));
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      const result = await run(job);
      checks += result.passed;
      console.log(result.ok ? '✓' : '✗', job.join(' '), `(${result.passed})`);
      if (!result.ok) failures.push([job.join(' '), result.output]);
    }
  }),
);
for (const [name, output] of failures) {
  const lines = output.split('\n').filter((l) => l && !l.startsWith('PASS '));
  console.log(`\n--- ${name}\n${lines.slice(0, 25).join('\n').slice(0, 3000)}`);
}
console.log(
  `\n${checks} checks passed in ${Math.round((Date.now() - started) / 1000)} s${failures.length ? `; ${failures.length} of ${jobs.length} files failed` : ''}`,
);
process.exitCode = failures.length ? 1 : 0;
