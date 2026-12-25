import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEPT, checkBackup, copies, daysSince, plist, readBackup, restoreSql, save } from './backup.mjs';

const DAY = 864e5;
const START = Date.parse('2026-12-27T12:00:00Z');
const backup = (more = {}) => ({
  made_at: '2026-12-27T12:00:00+00:00',
  sees_all: true,
  unknown: [],
  tables: Object.fromEntries(Object.keys(KEPT).map((table) => [table, []])),
  ...more,
});

let home;
let folder;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-test-'));
  folder = path.join(home, 'Library/Application Support/Jamaah Beacon/backups');
});
afterEach(() => fs.rmSync(home, { recursive: true }));

describe('saving', () => {
  it('keeps it where only this user can read it', () => {
    const file = save(backup(), folder, new Date(START));
    expect(path.basename(file)).toBe('2026-12-27T12-00-00Z.json.gz');
    expect(readBackup(file)).toEqual(backup());
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.statSync(folder).mode & 0o777).toBe(0o700);
  });

  it('keeps four weekly copies, and more made in between', () => {
    for (let week = 0; week < 8; week++) save(backup(), folder, new Date(START + week * 7 * DAY));
    expect(copies(folder)).toHaveLength(4);
    save(backup(), folder, new Date(START + 50 * DAY));
    expect(copies(folder)).toHaveLength(5);
  });

  it('never deletes the old ones for one that is no good', () => {
    save(backup(), folder, new Date(START));
    for (const bad of [null, {}, backup({ sees_all: false }), backup({ tables: {} })]) {
      expect(() => save(bad, folder, new Date(START + 90 * DAY))).toThrow();
    }
    expect(copies(folder)).toHaveLength(1);
  });

  it('clears up after a restore, and leaves other files alone', () => {
    fs.mkdirSync(folder, { recursive: true });
    for (const name of ['restore-1.sql', '2026-12-20T12-00-00Z.json.gz.part', 'notes.txt']) fs.writeFileSync(path.join(folder, name), '');
    save(backup(), folder, new Date(START));
    expect(fs.readdirSync(folder).sort()).toEqual(['2026-12-27T12-00-00Z.json.gz', 'notes.txt']);
  });

  it('knows how long it has been', () => {
    expect(daysSince(folder)).toBe(Infinity);
    save(backup(), folder, new Date(START));
    expect(daysSince(folder, START)).toBe(0);
    expect(daysSince(folder, START + 3 * DAY)).toBe(3);
  });
});

it('refuses tables that are not in backups', () => {
  expect(() => restoreSql(checkBackup(backup()), ['public.prayers'])).toThrow('Not in backups: public.prayers');
});

it('escapes the schedule', () => {
  expect(plist('abc', '/a&b/node', '/bin/supabase')).toContain('<string>/a&amp;b/node</string>');
});

describe('running it', () => {
  /** With a stand-in for the Supabase CLI. */
  const run = async (command, { prints = JSON.stringify([{ backup: backup() }]), fails = false } = {}) => {
    const bin = path.join(home, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(home, 'prints'), prints);
    fs.writeFileSync(
      path.join(bin, 'supabase'),
      `#!/bin/sh\necho "$@" >> "${home}/asked"\n${fails ? 'echo "no network" >&2; exit 1' : `cat "${home}/prints"`}\n`,
      { mode: 0o755 },
    );
    const args = [path.join(import.meta.dirname, 'backup.mjs'), command, '--project=abc'];
    return promisify(execFile)(process.execPath, args, { env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` } }).catch((err) => err);
  };

  it('downloads without being able to change anything, and only when one is due', async () => {
    expect((await run('scheduled')).stdout).toContain('Saved 0 rows');
    expect(copies(folder)).toHaveLength(1);
    await run('scheduled');
    const asked = fs.readFileSync(path.join(home, 'asked'), 'utf8').trim().split('\n');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^db query --remote=abc --read-only /);
  });

  it('says why it failed, and saves nothing', async () => {
    expect(await run('now', { fails: true })).toMatchObject({ code: 1, stderr: expect.stringContaining('no network') });
    expect((await run('now', { prints: '[{"backup":' })).code).toBe(1);
    expect((await run('scheduled', { fails: true })).stderr).toContain("The backup isn't working. There are no backups yet");
    expect(copies(folder)).toHaveLength(0);
  });
});
