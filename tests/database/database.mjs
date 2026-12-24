// A throwaway Postgres, in memory, with stand-ins for the parts of Supabase the migrations use.
// Each file here is a story that runs from top to bottom, in its own process and its own database.
import './midday.mjs';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);

export const db = new PGlite();

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;

  -- Sign-in. 'set test.uid' stands in for being signed in.
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  -- pg_cron: remembers the schedules, and runs nothing.
  create schema cron;
  create table cron.job (name text primary key, s text, c text);
  create table cron.job_run_details (end_time timestamptz);
  create function cron.schedule(a text, b text, c text) returns bigint language sql as $$
    insert into cron.job values (a, b, c) on conflict (name) do update set s = excluded.s, c = excluded.c;
    select 1::bigint $$;

  -- pg_net: remembers the calls, and makes none.
  create schema net;
  create table net.calls (url text, body jsonb, headers jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$
    insert into net.calls values (url, body, headers);
    select 1::bigint $$;

  create schema vault;
  create table vault.secrets (name text unique, secret text);
  create view vault.decrypted_secrets as select name, secret decrypted_secret from vault.secrets;
  create function vault.create_secret(s text, n text) returns uuid language sql as $$
    insert into vault.secrets values (n, s);
    select gen_random_uuid() $$;

  create publication supabase_realtime;

  -- Supabase starts with every permission on, so the migrations have to take them away.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`);

export const migrations = fs.readdirSync(MIGRATIONS).sort();
export const migrate = (file) =>
  db.exec(fs.readFileSync(new URL(file, MIGRATIONS), 'utf8').replace(/create extension if not exists pg_\w+[^;]*;/g, ''));

export const query = async (sql, params = []) => (await db.query(sql, params)).rows;
/** The first column of the first row. */
export const value = async (sql, params) => Object.values((await query(sql, params))[0])[0];
/** The message it's refused with, or null if it works. */
export const refusal = async (sql, params) => {
  try {
    await query(sql, params);
    return null;
  } catch (err) {
    return err.message;
  }
};

let checks = 0;
let failed = 0;
export function check(name, passed, detail = '') {
  checks++;
  if (!passed) failed++;
  console.log(passed ? 'PASS' : 'FAIL', name, passed ? '' : JSON.stringify(detail));
}
process.on('exit', () => {
  if (failed || !checks) process.exitCode = 1;
});
