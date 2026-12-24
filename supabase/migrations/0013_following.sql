-- Jama'ah Beacon: following a regular jama'ah. Run after 0012, and before the app that offers it.
-- Safe to re-run. Existing beacons, and phones with notifications on, aren't touched. Apps that are still
-- open on the previous version carry on as before.
--
-- Follows live on the phone. They're stored here only for people who agree to it: with a phone's
-- notification address, so it can be told, or with an account, so they're not lost. Both are in the
-- private schema. Nobody, hosts included, can look up who follows what.

-- ---------------------------------------------------------------------------
-- What a followed series is doing now, for the app's list
-- ---------------------------------------------------------------------------

-- Everything here is shown on each day's beacon anyway. Which ones were asked for isn't stored.
--   next_at: when it's next on, leaving out days the host cancelled.  beacon: that day's, once it's posted.
create or replace function public.followed_series(ids uuid[])
returns json
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(json_agg(json_build_object(
               'id', r.id, 'salah_name', r.salah_name, 'location_name', r.location_name,
               'time_of_day', to_char(r.time_of_day, 'HH24:MI'), 'timezone', r.timezone, 'days', r.days,
               'active', r.active and r.expires_at > now(),
               'next_at', least(posted.iqamah_time, planned.starts_at),
               'beacon', case when posted.iqamah_time <= coalesce(planned.starts_at, 'infinity') then to_json(posted) end)), '[]'::json)
      from (select * from public.regular_prayers s where s.id = any (ids) limit 40) r
      left join lateral (
           select p.* from public.prayers p
            where p.regular_id = r.id and p.hidden_at is null and p.iqamah_time > now() - interval '45 minutes'
            order by p.iqamah_time
            limit 1) posted on true
      left join lateral (
           select (d.local_day + r.time_of_day) at time zone r.timezone as starts_at
             from (select (now() at time zone r.timezone)::date + i as local_day from generate_series(0, 14) i) d
            where r.active and r.expires_at > now()
              and extract(dow from d.local_day)::smallint = any (r.days)
              and (d.local_day + r.time_of_day) at time zone r.timezone > now()
              and not exists (select 1 from private.regular_skips k where k.regular_id = r.id and k.occurrence_date = d.local_day)
              and not exists (select 1 from public.prayers p where p.regular_id = r.id and p.occurrence_date = d.local_day)
            order by d.local_day
            limit 1) planned on true;
$$;

revoke all on function public.followed_series(uuid[]) from public;
grant execute on function public.followed_series(uuid[]) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Keeping follows with an account, for people who choose to. The same arrangement as saved places in 0012,
-- agreed to separately.
-- ---------------------------------------------------------------------------

create table if not exists private.follow_keepers (
    user_id uuid primary key references auth.users (id) on delete cascade,
    consented_at timestamptz not null default now()
);

create table if not exists private.kept_follows (
    user_id uuid not null references private.follow_keepers (user_id) on delete cascade,
    regular_id uuid not null references public.regular_prayers (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, regular_id)
);
create index if not exists idx_kept_follows_regular on private.kept_follows (regular_id);

alter table private.follow_keepers enable row level security;
alter table private.kept_follows enable row level security;

-- Sends what changed on this phone and returns the account's list, newest first, or null if they aren't
-- kept with it.
create or replace function public.sync_follows(saved uuid[], removed uuid[])
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := auth.uid();
begin
    if me is null then
        raise exception 'Sign in first.';
    end if;
    perform private.hit_rate_limit('follows', 120, interval '10 minutes');
    if not exists (select 1 from private.follow_keepers k where k.user_id = me) then
        return null;
    end if;

    delete from private.kept_follows f where f.user_id = me and f.regular_id = any (sync_follows.removed);
    insert into private.kept_follows (user_id, regular_id, created_at)
    select me, r.id, now() - e.n * interval '1 millisecond'
      from unnest(sync_follows.saved) with ordinality e (id, n)
      join public.regular_prayers r on r.id = e.id
     where e.n <= 40
    on conflict do nothing;
    delete from private.kept_follows f
     where f.user_id = me
       and f.regular_id not in (select k.regular_id from private.kept_follows k where k.user_id = me order by k.created_at, k.regular_id limit 40);

    return (select coalesce(json_agg(json_build_object('id', f.regular_id) order by f.created_at desc, f.regular_id), '[]'::json)
              from private.kept_follows f where f.user_id = me);
end;
$$;

create or replace function public.keep_follows(saved uuid[])
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null then
        raise exception 'Sign in first.';
    end if;
    insert into private.follow_keepers (user_id) values (auth.uid()) on conflict do nothing;
    return public.sync_follows(keep_follows.saved, '{}');
end;
$$;

create or replace function public.forget_follows()
returns void
language sql
security definer
set search_path = ''
as $$
    delete from private.follow_keepers k where k.user_id = auth.uid();
$$;

revoke all on function public.sync_follows(uuid[], uuid[]) from public, anon;
revoke all on function public.keep_follows(uuid[]) from public, anon;
revoke all on function public.forget_follows() from public, anon;
grant execute on function public.sync_follows(uuid[], uuid[]) to authenticated;
grant execute on function public.keep_follows(uuid[]) to authenticated;
grant execute on function public.forget_follows() to authenticated;


-- ---------------------------------------------------------------------------
-- Notifications: tables
-- ---------------------------------------------------------------------------

-- Null until they agree to it, separately from the rest.
alter table private.push_devices add column if not exists follows_consented_at timestamptz;
-- How long before to say it's on. Null: don't.
alter table private.push_devices add column if not exists follow_minutes smallint check (follow_minutes in (60, 180));

alter table private.push_series add column if not exists role text not null default 'host' check (role in ('host', 'follower'));
alter table private.push_series add column if not exists created_at timestamptz not null default now();

-- Days a phone has been told about, or has joined.
create table if not exists private.push_announced (
    device_id uuid not null references private.push_devices (id) on delete cascade,
    prayer_id uuid not null references public.prayers (id) on delete cascade,
    primary key (device_id, prayer_id)
);
create index if not exists idx_push_announced_prayer on private.push_announced (prayer_id);
alter table private.push_announced enable row level security;

-- on: a followed jama'ah is on later. series, ended: about all of its days, with its id as prayer_id.
alter table private.push_queue drop constraint if exists push_queue_kind_check;
alter table private.push_queue add constraint push_queue_kind_check
    check (kind in ('reminder', 'changed', 'cancelled', 'joined', 'on', 'series', 'ended'));

-- Who follows a day's series and hasn't joined that day. Someone who joins and then leaves is back here.
create or replace view private.push_listeners as
select s.device_id, p.id as prayer_id, s.created_at
  from public.prayers p
  join private.push_series s on s.regular_id = p.regular_id and s.role = 'follower'
 where not exists (select 1 from private.push_follows f where f.device_id = s.device_id and f.prayer_id = p.id);

-- Days to announce now. Not to anyone who followed later than that: they've just seen it.
create or replace view private.push_days_due as
select l.device_id, l.prayer_id
  from public.prayers p
  join private.push_listeners l on l.prayer_id = p.id
  join private.push_devices d on d.id = l.device_id
 where p.hidden_at is null
   and p.iqamah_time > now()
   and p.iqamah_time <= now() + interval '180 minutes'
   and p.iqamah_time <= now() + make_interval(mins => d.follow_minutes)
   and l.created_at < p.iqamah_time - make_interval(mins => d.follow_minutes)
   and not exists (select 1 from private.push_announced a where a.device_id = l.device_id and a.prayer_id = l.prayer_id);

revoke all on private.push_listeners from public, anon, authenticated;
revoke all on private.push_days_due from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- What the app calls: the same as in 0010, plus settings.follows: { minutes, series: [id] } from people
-- who've agreed to it, or null from those who haven't.
-- ---------------------------------------------------------------------------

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
    followed uuid[];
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

    -- Apps from before following don't send this, and then nothing about it changes.
    if settings ? 'follows' then
        if jsonb_typeof(settings -> 'follows') = 'object' then
            select coalesce(array_agg(e.id::uuid), '{}') into followed
              from (select x.id from jsonb_array_elements_text(settings #> '{follows,series}') x (id) limit 40) e;
            update private.push_devices d
               set follow_minutes = (settings #>> '{follows,minutes}')::smallint,
                   follows_consented_at = coalesce(d.follows_consented_at, now())
             where d.id = device;
        else
            followed := '{}';   -- not agreed to, or no longer
            update private.push_devices d set follow_minutes = null, follows_consented_at = null where d.id = device;
        end if;
        delete from private.push_series s where s.device_id = device and s.role = 'follower' and s.regular_id <> all (followed);
        insert into private.push_series (device_id, regular_id, role)
        select device, r.id, 'follower' from public.regular_prayers r where r.id = any (followed) and r.active and r.expires_at > now()
        on conflict do nothing;
    end if;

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

    -- They know it's on. If they change their mind about coming, they needn't be asked again.
    insert into private.push_announced (device_id, prayer_id)
    select device, f.prayer_id
      from private.push_follows f
      join public.prayers p on p.id = f.prayer_id
     where f.device_id = device and p.regular_id is not null
    on conflict do nothing;

    insert into private.push_series (device_id, regular_id, role)
    select device, r.id, 'host'
      from public.regular_prayers r
     where r.active
       and (r.owner_id = me
            or exists (select 1 from jsonb_to_recordset(regulars) g (id uuid, token text)
                        where g.id = r.id and r.host_token_hash = encode(sha256(convert_to(g.token, 'UTF8')), 'hex')))
    on conflict (device_id, regular_id) do update set role = 'host';

    return true;
end;
$$;


-- ---------------------------------------------------------------------------
-- What happens to a series, and to its days, becomes messages. As in 0010, a fault here must never stop
-- a host's change.
-- ---------------------------------------------------------------------------

-- One day is off. Not when the whole series is ending: push_on_series says that, once.
create or replace function private.tell_followers_cancelled(day public.prayers, reported boolean)
returns void
language sql
security definer
set search_path = ''
as $$
    insert into private.push_queue (device_id, prayer_id, kind, details, expires_at)
    select l.device_id, day.id, 'cancelled',
           jsonb_build_object('salah_name', day.salah_name, 'location_name', day.location_name, 'iqamah_time', day.iqamah_time,
                              'reported', reported, 'role', 'follower', 'series', day.regular_id),
           day.iqamah_time + interval '15 minutes'
      from private.push_listeners l
      join private.push_devices d on d.id = l.device_id and d.changes
     where l.prayer_id = day.id
       and coalesce(current_setting('beacon.series_changing', true) <> day.regular_id::text, true);
$$;

-- Changing or ending a series updates its row before its days, so this runs first and the days can tell.
create or replace function private.push_on_series()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    retimed boolean;
    moved boolean;
begin
    if tg_op = 'DELETE' then
        -- Nobody had joined for 30 days. (One that was stopped was announced at the time.)
        if old.active then
            perform private.tell_series_ended(old, false);
        end if;
        return old;
    end if;

    perform set_config('beacon.series_changing', new.id::text, true);
    if old.active and not new.active then
        perform private.tell_series_ended(new,
            -- Reports hide one of its days in the same transaction.
            exists (select 1 from public.prayers p where p.regular_id = new.id and p.hidden_at = now()));
    elsif new.active and not old.active then
        delete from private.push_queue q where q.prayer_id = new.id and q.kind = 'ended' and q.claimed_at is null;
    end if;

    retimed := new.time_of_day is distinct from old.time_of_day;
    moved := (new.latitude, new.longitude, new.location_name) is distinct from (old.latitude, old.longitude, old.location_name);
    if new.active and (retimed or moved) then
        insert into private.push_queue as q (device_id, prayer_id, kind, details, send_after, expires_at)
        select s.device_id, new.id, 'series', jsonb_build_object('from_time', to_char(old.time_of_day, 'HH24:MI'), 'moved', moved),
               now() + interval '15 seconds', now() + interval '1 day'
          from private.push_series s
          join private.push_devices d on d.id = s.device_id and d.changes
         where s.regular_id = new.id and s.role = 'follower'
        on conflict (device_id, prayer_id, kind) where claimed_at is null do update
            set details = q.details || jsonb_build_object('moved', (q.details ->> 'moved')::boolean or moved),
                send_after = excluded.send_after,
                expires_at = excluded.expires_at;
    end if;
    return null;
exception when others then
    raise warning 'push_on_series: %', sqlerrm;
    return old;
end;
$$;

create or replace function private.tell_series_ended(series public.regular_prayers, reported boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    -- Anything still waiting about it or its days is out of date.
    delete from private.push_queue q
     where q.claimed_at is null
       and ((q.prayer_id = series.id and q.kind in ('series', 'ended'))
            or (q.kind = 'cancelled' and q.details ->> 'series' = series.id::text));
    insert into private.push_queue (device_id, prayer_id, kind, details, send_after, expires_at)
    select s.device_id, series.id, 'ended',
           jsonb_build_object('salah_name', series.salah_name, 'location_name', series.location_name,
                              'time_of_day', to_char(series.time_of_day, 'HH24:MI'), 'days', series.days, 'reported', reported),
           now() + interval '5 seconds', now() + interval '1 day'
      from private.push_series s
      join private.push_devices d on d.id = s.device_id and d.changes
     where s.regular_id = series.id and s.role = 'follower';
end;
$$;

-- The same as in 0011, plus followers.
create or replace function private.push_on_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    retimed boolean := new.iqamah_time is distinct from old.iqamah_time;
    moved boolean := (new.latitude, new.longitude, new.location_name) is distinct from (old.latitude, old.longitude, old.location_name);
    series_edit boolean := coalesce(current_setting('beacon.series_changing', true) = new.regular_id::text, false);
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
            perform private.tell_followers_cancelled(new, true);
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
               now() + interval '15 seconds', new.iqamah_time
          from (select f.device_id from private.push_follows f
                 where f.prayer_id = new.id and f.role = 'attendee'
                   -- When every day changes, those following hear that instead.
                   and not (series_edit and exists (select 1 from private.push_series s
                                                     where s.device_id = f.device_id and s.regular_id = new.regular_id and s.role = 'follower'))
                union all
                select l.device_id from private.push_listeners l where l.prayer_id = new.id and not series_edit) f
          join private.push_devices d on d.id = f.device_id and d.changes
         where true
        -- Another edit before it's sent: wait again, and still compare with what they last knew.
        on conflict (device_id, prayer_id, kind) where claimed_at is null do update
            set details = q.details || jsonb_build_object('moved', (q.details ->> 'moved')::boolean or moved),
                send_after = excluded.send_after,
                expires_at = excluded.expires_at;
    end if;

    if new.attendee_count > old.attendee_count and new.iqamah_time > now() then
        insert into private.push_queue (device_id, prayer_id, kind, details, send_after, expires_at)
        select f.device_id, new.id, 'joined', jsonb_build_object('from_count', old.attendee_count),
               greatest(now() + interval '5 seconds', f.joins_told_at + interval '10 minutes'), new.iqamah_time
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

-- These two are the same as in 0010, plus followers.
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
        perform private.tell_followers_cancelled(old, false);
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
    select s.device_id, new.id, 'host' from private.push_series s where s.regular_id = new.regular_id and s.role = 'host'
    on conflict do nothing;
    return null;
exception when others then
    raise warning 'push_on_new_day: %', sqlerrm;
    return null;
end;
$$;

drop trigger if exists push_on_series on public.regular_prayers;
create trigger push_on_series
    after update of active, time_of_day, latitude, longitude, location_name on public.regular_prayers
    for each row execute function private.push_on_series();

-- Before, because deleting a series also deletes who follows it.
drop trigger if exists push_on_series_delete on public.regular_prayers;
create trigger push_on_series_delete
    before delete on public.regular_prayers
    for each row execute function private.push_on_series();


-- ---------------------------------------------------------------------------
-- Sending: the same as in 0010, plus the new messages.
-- ---------------------------------------------------------------------------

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

    with due as (
        insert into private.push_announced (device_id, prayer_id)
        select w.device_id, w.prayer_id from private.push_days_due w
        on conflict do nothing
        returning device_id, prayer_id
    )
    insert into private.push_queue (device_id, prayer_id, kind, expires_at)
    select due.device_id, due.prayer_id, 'on', p.iqamah_time from due join public.prayers p on p.id = due.prayer_id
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
                   'id', p.id, 'salah_name', p.salah_name, 'location_name', p.location_name,
                   'iqamah_time', p.iqamah_time, 'attendee_count', p.attendee_count) end,
               -- For messages about a whole series: what it is now.
               'series', case when r.id is not null then jsonb_build_object(
                   'salah_name', r.salah_name, 'location_name', r.location_name,
                   'time_of_day', to_char(r.time_of_day, 'HH24:MI'), 'days', r.days, 'timezone', r.timezone) end)), '[]')
      into result
      from claimed c
      join private.push_devices d on d.id = c.device_id
      left join public.regular_prayers r on c.kind in ('series', 'ended') and r.id = c.prayer_id
      -- A series' beacon is its next day that's already posted.
      left join lateral (
           select b.* from public.prayers b
            where b.hidden_at is null
              and (b.id = c.prayer_id or (c.kind in ('series', 'ended') and b.regular_id = c.prayer_id and b.iqamah_time > now()))
            order by b.iqamah_time
            limit 1) p on true;
    return result;
end;
$$;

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
       and not exists (select 1 from private.push_reminders_due)
       and not exists (select 1 from private.push_days_due) then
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

revoke all on function private.tell_followers_cancelled(public.prayers, boolean) from public;
revoke all on function private.tell_series_ended(public.regular_prayers, boolean) from public;
revoke all on function private.push_on_series() from public;
