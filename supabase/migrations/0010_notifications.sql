-- Jama'ah Beacon: notifications. Run after 0009. Safe to re-run.
--
-- Only adds things: no existing table, column, function or beacon changes, and nothing is sent until
-- the sending program (supabase/functions/send-push) is set up. See docs/ARCHITECTURE.md.
--
-- A phone that turns notifications on is stored with the address its browser gave it, its choices, and
-- which beacons it joined or hosts. No account is involved. Everything is in the private schema, which
-- the API can't read; a phone changes its own row with a secret only it knows.

create extension if not exists pg_net;


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists private.push_devices (
    id uuid primary key default gen_random_uuid(),
    secret_hash text not null unique,
    -- Only the browsers' own delivery services, so nobody can point the sender at another site.
    endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint ~
        '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
    p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
    auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
    reminder_minutes smallint check (reminder_minutes in (10, 15, 30, 60)),   -- null: no reminders
    changes boolean not null,                  -- changed or cancelled
    joins boolean not null,                    -- people joining a beacon it hosts
    quiet_from time,                           -- local time in `timezone`; both null: no quiet hours
    quiet_to time,
    hide_details boolean not null,
    timezone text not null,
    consented_at timestamptz not null default now(),
    seen_at timestamptz not null default now(),
    check ((quiet_from is null) = (quiet_to is null))
);

-- Beacons a phone wants to hear about. Leaving deletes the token, and cancelling or pruning deletes the
-- beacon; either takes the row with it.
create table if not exists private.push_follows (
    device_id uuid not null references private.push_devices (id) on delete cascade,
    prayer_id uuid not null references public.prayers (id) on delete cascade,
    token_hash text references public.prayer_tokens (token_hash) on delete cascade,   -- null for later days of a series
    role text not null check (role in ('host', 'attendee')),
    reminded boolean not null default false,
    joins_told_at timestamptz,
    created_at timestamptz not null default now(),
    primary key (device_id, prayer_id)
);
create index if not exists idx_push_follows_prayer on private.push_follows (prayer_id);
create index if not exists idx_push_follows_token on private.push_follows (token_hash);

-- Regular jama'ahs a phone hosts: it follows each day's beacon as it's created.
create table if not exists private.push_series (
    device_id uuid not null references private.push_devices (id) on delete cascade,
    regular_id uuid not null references public.regular_prayers (id) on delete cascade,
    primary key (device_id, regular_id)
);
create index if not exists idx_push_series_regular on private.push_series (regular_id);

-- Messages waiting to go. The words are written from the latest details when they're sent.
create table if not exists private.push_queue (
    id bigint generated always as identity primary key,
    device_id uuid not null references private.push_devices (id) on delete cascade,
    prayer_id uuid not null,                   -- no reference: a cancelled beacon is already gone
    kind text not null check (kind in ('reminder', 'changed', 'cancelled', 'joined')),
    details jsonb not null default '{}',
    send_after timestamptz not null default now(),
    expires_at timestamptz not null,
    claimed_at timestamptz,                    -- being sent
    attempts smallint not null default 0
);
-- One of each kind waiting per beacon, so a burst of edits or joins becomes one message.
create unique index if not exists idx_push_queue_waiting on private.push_queue (device_id, prayer_id, kind) where claimed_at is null;
create index if not exists idx_push_queue_due on private.push_queue (send_after);

alter table private.push_devices enable row level security;
alter table private.push_follows enable row level security;
alter table private.push_series enable row level security;
alter table private.push_queue enable row level security;


-- ---------------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------------

-- Turns notifications on for a phone, or updates its choices and what it follows. Called again whenever
-- the app is opened or something is joined.
--   subscription: { endpoint, keys: { p256dh, auth } }, from the browser
--   settings:     { reminder_minutes, changes, joins, quiet_from, quiet_to, hide_details, timezone }
--   beacons:      [{ id, token }], regulars: [{ id, token }], proving what it joined or hosts
create or replace function public.save_push(device_secret text, subscription jsonb, settings jsonb, beacons jsonb, regulars jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := auth.uid();
    secret text := encode(sha256(convert_to(device_secret, 'UTF8')), 'hex');
    device uuid;
begin
    perform private.hit_rate_limit('push', 120, interval '10 minutes');

    if device_secret is null or char_length(device_secret) not between 32 and 100 then
        raise exception 'Notifications could not be saved on this device.' using errcode = '22023';
    end if;
    if jsonb_array_length(beacons) > 100 or jsonb_array_length(regulars) > 100 then
        raise exception 'Too many at once.' using errcode = '22023';
    end if;
    if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = settings ->> 'timezone') then
        raise exception 'Unknown time zone.' using errcode = '22023';
    end if;

    -- The same browser after its storage was cleared: the address moves to its new secret.
    delete from private.push_devices d where d.endpoint = subscription ->> 'endpoint' and d.secret_hash <> secret;

    insert into private.push_devices as d
        (secret_hash, endpoint, p256dh, auth, reminder_minutes, changes, joins, quiet_from, quiet_to, hide_details, timezone)
    values (secret, subscription ->> 'endpoint', subscription #>> '{keys,p256dh}', subscription #>> '{keys,auth}',
            (settings ->> 'reminder_minutes')::smallint, (settings ->> 'changes')::boolean, (settings ->> 'joins')::boolean,
            (settings ->> 'quiet_from')::time, (settings ->> 'quiet_to')::time,
            (settings ->> 'hide_details')::boolean, settings ->> 'timezone')
    on conflict (secret_hash) do update
        set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
            reminder_minutes = excluded.reminder_minutes, changes = excluded.changes, joins = excluded.joins,
            quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to,
            hide_details = excluded.hide_details, timezone = excluded.timezone, seen_at = now()
    returning d.id into device;

    -- Joined or hosted, by this phone's tokens or by the signed-in account. Host first, so it wins.
    insert into private.push_follows (device_id, prayer_id, token_hash, role)
    select distinct on (f.prayer_id) device, f.prayer_id, f.token_hash, f.role
      from (select t.prayer_id, t.token_hash, t.role
              from jsonb_to_recordset(beacons) b (id uuid, token text)
              join public.prayer_tokens t
                on t.prayer_id = b.id and t.token_hash = encode(sha256(convert_to(b.token, 'UTF8')), 'hex')
            union all
            select t.prayer_id, t.token_hash, t.role from public.prayer_tokens t where t.user_id = me
            union all
            select o.prayer_id, null, 'host' from private.prayer_owners o where o.user_id = me
            union all
            select p.id, null, 'host'
              from jsonb_to_recordset(regulars) g (id uuid, token text)
              join public.regular_prayers r
                on r.id = g.id and r.host_token_hash = encode(sha256(convert_to(g.token, 'UTF8')), 'hex')
              join public.prayers p on p.regular_id = r.id) f
      join public.prayers p on p.id = f.prayer_id and p.hidden_at is null and p.iqamah_time > now() - interval '1 hour'
     order by f.prayer_id, (f.role = 'host') desc, f.token_hash nulls last
    on conflict (device_id, prayer_id) do nothing;

    insert into private.push_series (device_id, regular_id)
    select device, r.id
      from public.regular_prayers r
     where r.active
       and (r.owner_id = me
            or exists (select 1 from jsonb_to_recordset(regulars) g (id uuid, token text)
                        where g.id = r.id and r.host_token_hash = encode(sha256(convert_to(g.token, 'UTF8')), 'hex')))
    on conflict do nothing;

    return true;
end;
$$;

-- Turns notifications off: everything stored for the phone goes, including anything waiting to be sent.
create or replace function public.remove_push(device_secret text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.hit_rate_limit('push', 120, interval '10 minutes');
    delete from private.push_devices d where d.secret_hash = encode(sha256(convert_to(device_secret, 'UTF8')), 'hex');
    return found;
end;
$$;

revoke all on function public.save_push(text, jsonb, jsonb, jsonb, jsonb) from public;
revoke all on function public.remove_push(text) from public;
grant execute on function public.save_push(text, jsonb, jsonb, jsonb, jsonb) to anon, authenticated;
grant execute on function public.remove_push(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- What happens to a beacon becomes messages. Triggers, so that every way of changing or cancelling one
-- is covered: the host's buttons, stopping a series, reports, and deleting an account.
--
-- A fault here must never stop someone joining or cancelling, so errors are only logged.
-- ---------------------------------------------------------------------------

create or replace function private.push_on_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    retimed boolean := new.iqamah_time is distinct from old.iqamah_time;
    moved boolean := (new.latitude, new.longitude, new.location_name) is distinct from (old.latitude, old.longitude, old.location_name);
begin
    if new.hidden_at is not null then
        if old.hidden_at is null and new.iqamah_time > now() - interval '10 minutes' then
            delete from private.push_queue q where q.prayer_id = new.id and q.claimed_at is null;
            insert into private.push_queue (device_id, prayer_id, kind, details, expires_at)
            select f.device_id, new.id, 'cancelled',
                   jsonb_build_object('salah_name', new.salah_name, 'location_name', new.location_name,
                                      'iqamah_time', new.iqamah_time, 'reported', true, 'role', f.role),
                   new.iqamah_time + interval '15 minutes'
              from private.push_follows f
              join private.push_devices d on d.id = f.device_id and d.changes
             where f.prayer_id = new.id;
        end if;
        return null;
    end if;

    if (retimed or moved) and new.iqamah_time > now() then
        -- Late enough for another reminder.
        if new.iqamah_time > old.iqamah_time then
            update private.push_follows f
               set reminded = false
              from private.push_devices d
             where f.prayer_id = new.id and f.reminded and d.id = f.device_id
               and new.iqamah_time - make_interval(mins => d.reminder_minutes) > now();
        end if;
        insert into private.push_queue as q (device_id, prayer_id, kind, details, send_after, expires_at)
        select f.device_id, new.id, 'changed',
               jsonb_build_object('from_time', old.iqamah_time, 'moved', moved),
               now() + interval '45 seconds', new.iqamah_time
          from private.push_follows f
          join private.push_devices d on d.id = f.device_id and d.changes
         where f.prayer_id = new.id and f.role = 'attendee'
        -- Another edit before it's sent: wait again, and still compare with what they last knew.
        on conflict (device_id, prayer_id, kind) where claimed_at is null do update
            set details = q.details || jsonb_build_object('moved', (q.details ->> 'moved')::boolean or moved),
                send_after = excluded.send_after,
                expires_at = excluded.expires_at;
    end if;

    if new.attendee_count > old.attendee_count and new.iqamah_time > now() then
        insert into private.push_queue (device_id, prayer_id, kind, details, send_after, expires_at)
        select f.device_id, new.id, 'joined', jsonb_build_object('from_count', old.attendee_count),
               greatest(now() + interval '20 seconds', f.joins_told_at + interval '10 minutes'), new.iqamah_time
          from private.push_follows f
          join private.push_devices d on d.id = f.device_id and d.joins
         where f.prayer_id = new.id and f.role = 'host'
        on conflict (device_id, prayer_id, kind) where claimed_at is null do nothing;
    end if;
    return null;
exception when others then
    raise warning 'push_on_change: %', sqlerrm;
    return null;
end;
$$;

create or replace function private.push_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    -- Not when it's only being tidied away afterwards.
    if old.hidden_at is null and old.iqamah_time > now() - interval '10 minutes' then
        delete from private.push_queue q where q.prayer_id = old.id and q.claimed_at is null;
        insert into private.push_queue (device_id, prayer_id, kind, details, expires_at)
        select f.device_id, old.id, 'cancelled',
               jsonb_build_object('salah_name', old.salah_name, 'location_name', old.location_name,
                                  'iqamah_time', old.iqamah_time, 'reported', false, 'role', f.role),
               old.iqamah_time + interval '15 minutes'
          from private.push_follows f
          join private.push_devices d on d.id = f.device_id and d.changes
         -- The host did it.
         where f.prayer_id = old.id and f.role = 'attendee';
    end if;
    return old;
exception when others then
    raise warning 'push_on_delete: %', sqlerrm;
    return old;
end;
$$;

create or replace function private.push_on_new_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into private.push_follows (device_id, prayer_id, role)
    select s.device_id, new.id, 'host' from private.push_series s where s.regular_id = new.regular_id
    on conflict do nothing;
    return null;
exception when others then
    raise warning 'push_on_new_day: %', sqlerrm;
    return null;
end;
$$;

drop trigger if exists push_on_change on public.prayers;
create trigger push_on_change
    after update of iqamah_time, latitude, longitude, location_name, attendee_count, hidden_at on public.prayers
    for each row execute function private.push_on_change();

-- Before, because deleting a beacon also deletes who follows it.
drop trigger if exists push_on_delete on public.prayers;
create trigger push_on_delete
    before delete on public.prayers
    for each row execute function private.push_on_delete();

drop trigger if exists push_on_new_day on public.prayers;
create trigger push_on_new_day
    after insert on public.prayers
    for each row when (new.regular_id is not null) execute function private.push_on_new_day();


-- ---------------------------------------------------------------------------
-- Sending. Every minute the database looks for anything due, and only then calls the sending program,
-- which collects the messages with claim_push and reports back with finish_push.
-- ---------------------------------------------------------------------------

-- When these quiet hours end, or null outside them. Works in local time, so it's right past midnight and
-- when the clocks change.
create or replace function private.quiet_until(at timestamptz, quiet_from time, quiet_to time, tz text)
returns timestamptz
language sql
stable
set search_path = ''
as $$
    with l as (select at at time zone tz as t)
    select case
             when quiet_from is null or quiet_from = quiet_to then null
             when quiet_from < quiet_to then
               case when l.t::time >= quiet_from and l.t::time < quiet_to then (l.t::date + quiet_to) at time zone tz end
             when l.t::time >= quiet_from then (l.t::date + 1 + quiet_to) at time zone tz
             when l.t::time < quiet_to then (l.t::date + quiet_to) at time zone tz
           end
      from l;
$$;

-- Follows that should be reminded now. Not for anyone who joined (or turned this on) later than that.
create or replace view private.push_reminders_due as
select f.device_id, f.prayer_id, p.iqamah_time
  from public.prayers p
  join private.push_follows f on f.prayer_id = p.id
  join private.push_devices d on d.id = f.device_id
 where p.hidden_at is null
   and p.iqamah_time > now()
   and p.iqamah_time <= now() + interval '60 minutes'
   and p.iqamah_time <= now() + make_interval(mins => d.reminder_minutes)
   and not f.reminded
   and f.created_at < p.iqamah_time - make_interval(mins => d.reminder_minutes);
revoke all on private.push_reminders_due from public, anon, authenticated;

-- A message whose sending was cut off is tried again after this.
create or replace function private.push_stale()
returns timestamptz language sql stable set search_path = '' as $$ select now() - interval '3 minutes' $$;

-- The program shows it was called by this database by passing the key on.
create or replace function private.check_push_key(key text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if key is null or not exists (select 1 from vault.decrypted_secrets s where s.name = 'push_key' and s.decrypted_secret = key) then
        raise exception 'Not allowed.' using errcode = '42501';
    end if;
end;
$$;

-- Takes up to `most` messages that are due, with everything needed to write and send them.
create or replace function public.claim_push(key text, most integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    result jsonb;
begin
    perform private.check_push_key(claim_push.key);

    delete from private.push_queue q where q.expires_at <= now() or q.attempts >= 3;

    with due as (
        update private.push_follows f
           set reminded = true
          from private.push_reminders_due r
         where f.device_id = r.device_id and f.prayer_id = r.prayer_id
        returning f.device_id, f.prayer_id, r.iqamah_time
    )
    insert into private.push_queue (device_id, prayer_id, kind, expires_at)
    select device_id, prayer_id, 'reminder', iqamah_time from due
    on conflict (device_id, prayer_id, kind) where claimed_at is null do nothing;

    -- Quiet hours only hold back "people are coming".
    update private.push_queue q
       set send_after = private.quiet_until(now(), d.quiet_from, d.quiet_to, d.timezone)
      from private.push_devices d
     where d.id = q.device_id and q.kind = 'joined' and q.claimed_at is null and q.send_after <= now()
       and private.quiet_until(now(), d.quiet_from, d.quiet_to, d.timezone) is not null;

    with picked as (
        select q.id
          from private.push_queue q
         where (q.claimed_at is null and q.send_after <= now()) or q.claimed_at < private.push_stale()
         order by (q.kind = 'joined'), q.expires_at
         limit least(most, 500)
           for update skip locked
    ), claimed as (
        update private.push_queue q
           set claimed_at = now(), attempts = q.attempts + 1
          from picked
         where q.id = picked.id
        returning q.*
    ), told as (
        update private.push_follows f
           set joins_told_at = now()
          from claimed c
         where c.kind = 'joined' and f.device_id = c.device_id and f.prayer_id = c.prayer_id
        returning 1
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'kind', c.kind, 'prayer_id', c.prayer_id, 'details', c.details, 'expires_at', c.expires_at,
               'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth, 'timezone', d.timezone, 'hide_details', d.hide_details,
               -- Null once it's been cancelled; the details have what's needed then.
               'beacon', case when p.id is not null then jsonb_build_object(
                   'salah_name', p.salah_name, 'location_name', p.location_name,
                   'iqamah_time', p.iqamah_time, 'attendee_count', p.attendee_count) end)), '[]')
      into result
      from claimed c
      join private.push_devices d on d.id = c.device_id
      left join public.prayers p on p.id = c.prayer_id and p.hidden_at is null;
    return result;
end;
$$;

--   done: sent, or no longer worth sending.  retry: the delivery service was busy.
--   gone: the phone's address no longer works, so the phone is forgotten.
create or replace function public.finish_push(key text, done bigint[], retry bigint[], gone bigint[], sent integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.check_push_key(finish_push.key);

    delete from private.push_devices d using private.push_queue q where q.id = any (gone) and d.id = q.device_id;
    delete from private.push_queue q where q.id = any (done);

    -- Unless a newer one is already waiting.
    delete from private.push_queue q
     where q.id = any (retry)
       and exists (select 1 from private.push_queue w
                    where w.device_id = q.device_id and w.prayer_id = q.prayer_id and w.kind = q.kind and w.claimed_at is null);
    update private.push_queue q set claimed_at = null, send_after = now() + interval '30 seconds' where q.id = any (retry);

    if sent > 0 then
        perform private.bump('push_sent', sent);
    end if;
end;
$$;

-- Only the sending program, which uses the project's secret key.
revoke all on function public.claim_push(text, integer) from public, anon, authenticated;
revoke all on function public.finish_push(text, bigint[], bigint[], bigint[], integer) from public, anon, authenticated;
grant execute on function public.claim_push(text, integer) to service_role;
grant execute on function public.finish_push(text, bigint[], bigint[], bigint[], integer) to service_role;

create or replace function private.send_push()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    base_url text;
    push_key text;
begin
    if not exists (select 1 from private.push_queue q
                    where (q.claimed_at is null and q.send_after <= now()) or q.claimed_at < private.push_stale())
       and not exists (select 1 from private.push_reminders_due) then
        return false;
    end if;

    select s.decrypted_secret into base_url from vault.decrypted_secrets s where s.name = 'project_url';
    select s.decrypted_secret into push_key from vault.decrypted_secrets s where s.name = 'push_key';
    if base_url is null or push_key is null then
        return false;   -- not set up yet
    end if;

    perform net.http_post(
        url := base_url || '/functions/v1/send-push',
        body := '{}'::jsonb,
        headers := jsonb_build_object('content-type', 'application/json', 'x-push-key', push_key),
        timeout_milliseconds := 60000);
    return true;
end;
$$;

-- Phones that haven't opened the app for 90 days are forgotten, and nothing waits more than a day.
create or replace function private.prune_push()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from private.push_devices d where d.seen_at < now() - interval '90 days';
    delete from private.push_queue q where q.expires_at <= now();
    -- The scheduler logs every run, and never tidies up after itself.
    delete from cron.job_run_details j where j.end_time < now() - interval '7 days';
end;
$$;

revoke all on function private.push_on_change() from public;
revoke all on function private.push_on_delete() from public;
revoke all on function private.push_on_new_day() from public;
revoke all on function private.quiet_until(timestamptz, time, time, text) from public;
revoke all on function private.push_stale() from public;
revoke all on function private.check_push_key(text) from public;
revoke all on function private.send_push() from public;
revoke all on function private.prune_push() from public;

-- A key of its own, so the database never has to handle the project's secret key.
do $$
begin
    if not exists (select 1 from vault.secrets s where s.name = 'push_key') then
        perform vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'push_key');
    end if;
end;
$$;

select cron.schedule('send-push', '* * * * *', $$select private.send_push()$$);
select cron.schedule('prune-push', '41 * * * *', $$select private.prune_push()$$);
