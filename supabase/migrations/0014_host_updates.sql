-- Jama'ah Beacon: short updates from hosts. Run after 0013, and before the app that offers them.
-- Safe to re-run. Existing beacons, and phones with notifications on, aren't touched. Apps that are still
-- open on the previous version carry on as before, and don't show updates.
--
-- These put someone's own words on other people's phones. So only people who joined are notified, contact
-- details and links are refused here as well as in the app, and two reports take an update away.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists private.host_updates (
    id uuid primary key default gen_random_uuid(),
    prayer_id uuid not null references public.prayers (id) on delete cascade,
    body text check (char_length(body) between 1 and 140),   -- null once deleted
    created_at timestamptz not null default now(),
    hidden_at timestamptz,                                    -- reported
    deleted_at timestamptz,                                   -- by the host; the row still counts towards the limit
    check ((body is null) = (deleted_at is not null))
);
create index if not exists idx_host_updates_prayer on private.host_updates (prayer_id);

create table if not exists private.host_update_reports (
    update_id uuid not null references private.host_updates (id) on delete cascade,
    device_id text not null check (char_length(device_id) between 8 and 64),
    created_at timestamptz not null default now(),
    primary key (update_id, device_id)
);

alter table private.host_updates enable row level security;
alter table private.host_update_reports enable row level security;

-- When the list last changed, so that open apps know to fetch it. Null when there's nothing to show.
alter table public.prayers add column if not exists updates_changed_at timestamptz;

alter table private.push_devices add column if not exists updates boolean not null default true;

alter table private.push_queue drop constraint if exists push_queue_kind_check;
alter table private.push_queue add constraint push_queue_kind_check
    check (kind in ('reminder', 'changed', 'cancelled', 'joined', 'on', 'series', 'ended', 'update'));


-- ---------------------------------------------------------------------------
-- What may be sent
-- ---------------------------------------------------------------------------

-- Links, email addresses and phone numbers. It can't catch every way of writing one, which is what
-- reports are for.
create or replace function private.has_contact_details(words text)
returns boolean
language sql
immutable
set search_path = ''
as $$
    -- Look-alike characters and digits become plain ones, and invisible ones go.
    with plain as (
        select lower(translate(
                   regexp_replace(normalize(words, NFKC), '[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'),
                   '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹。', '01234567890123456789.')) as t
    )
    select t ~ '@'
        or t ~ '://|\mwww\M'
        -- "example.com", and "example dot com". Times like 13.15 are fine.
        or t ~ '[[:alnum:]-]\.[[:alpha:]]{2,}'
        or t ~ '\mdot\s+(com|org|net|info|me|io|co|uk|app|link)\M'
        -- Seven or more digits, however they're spaced.
        or t ~ '([0-9][[:space:]().+/_-]*){7,}'
      from plain;
$$;


-- ---------------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------------

-- The ones to show, newest first.
create or replace function public.get_updates(prayer_id uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(json_agg(json_build_object('id', u.id, 'body', u.body, 'created_at', u.created_at) order by u.created_at desc), '[]'::json)
      from private.host_updates u
      join public.prayers p on p.id = u.prayer_id and p.hidden_at is null
     where u.prayer_id = get_updates.prayer_id and u.hidden_at is null and u.deleted_at is null;
$$;

create or replace function private.updates_changed(target uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.prayers p
       set updates_changed_at = case when exists (
               select 1 from private.host_updates u where u.prayer_id = target and u.hidden_at is null and u.deleted_at is null) then now() end
     where p.id = target;
$$;

-- Host only. Returns the list, with the new one first.
create or replace function public.send_update(prayer_id uuid, token text, body text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
    words text := btrim(regexp_replace(send_update.body, '[[:space:][:cntrl:]]+', ' ', 'g'));
    beacon public.prayers;
    sent integer;
    latest timestamptz;
    new_id uuid;
begin
    perform private.hit_rate_limit('host_update', 20, interval '1 hour');

    if not private.is_host(send_update.prayer_id, send_update.token) then
        raise exception 'Only the host can send updates.';
    end if;
    -- One at a time, so that the limits hold.
    select * into beacon from public.prayers p where p.id = send_update.prayer_id and p.hidden_at is null for update;
    if beacon.id is null or beacon.iqamah_time < now() - interval '45 minutes' then
        raise exception 'This jama''ah has ended.';
    end if;

    if words is null or words = '' then
        raise exception 'Write something first.';
    end if;
    if char_length(words) > 140 then
        raise exception 'Keep it to 140 characters.';
    end if;
    if private.has_contact_details(words) then
        raise exception 'Updates can''t include links, email addresses or phone numbers.';
    end if;

    if exists (select 1 from private.host_updates u where u.prayer_id = beacon.id and u.hidden_at is not null) then
        raise exception 'People reported one of your updates, so you can''t send more for this jama''ah.';
    end if;
    select count(*), max(u.created_at) into sent, latest from private.host_updates u where u.prayer_id = beacon.id;
    if sent >= 5 then
        raise exception 'You''ve sent 5 updates, which is the most for one jama''ah.';
    end if;
    if latest > now() - interval '2 minutes' then
        raise exception 'Please wait 2 minutes between updates.';
    end if;

    insert into private.host_updates (prayer_id, body) values (beacon.id, words) returning id into new_id;
    perform private.updates_changed(beacon.id);

    -- As in 0010, a fault with notifications must never stop the host.
    begin
        insert into private.push_queue as q (device_id, prayer_id, kind, details, send_after, expires_at)
        select f.device_id, beacon.id, 'update', jsonb_build_object('update_id', new_id), now() + interval '5 seconds',
               beacon.iqamah_time + interval '45 minutes'
          from private.push_follows f
          join private.push_devices d on d.id = f.device_id and d.updates
         where f.prayer_id = beacon.id and f.role = 'attendee'
        on conflict (device_id, prayer_id, kind) where claimed_at is null do update
            set details = excluded.details, send_after = excluded.send_after, attempts = 0;
    exception when others then
        raise warning 'send_update: %', sqlerrm;
    end;

    return public.get_updates(beacon.id);
end;
$$;

-- Host only. What it said goes straight away. One that's reached a phone can't be taken back.
create or replace function public.delete_update(update_id uuid, token text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
    target uuid;
begin
    perform private.hit_rate_limit('host_update', 20, interval '1 hour');
    select u.prayer_id into target from private.host_updates u where u.id = delete_update.update_id;
    if target is null or not private.is_host(target, delete_update.token) then
        raise exception 'Only the host can delete this.';
    end if;
    update private.host_updates u set body = null, deleted_at = now() where u.id = delete_update.update_id and u.deleted_at is null;
    perform private.updates_changed(target);
    return public.get_updates(target);
end;
$$;

-- Two devices' reports take it away. Returns whether this one did.
create or replace function public.report_update(update_id uuid, device_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    target uuid;
begin
    perform private.hit_rate_limit('report', 20, interval '1 hour');
    insert into private.host_update_reports (update_id, device_id)
    select u.id, report_update.device_id
      from private.host_updates u
     where u.id = report_update.update_id and u.hidden_at is null and u.deleted_at is null
    on conflict do nothing;

    if (select count(*) from private.host_update_reports r where r.update_id = report_update.update_id) >= 2 then
        update private.host_updates u set hidden_at = now()
         where u.id = report_update.update_id and u.hidden_at is null and u.deleted_at is null
        returning u.prayer_id into target;
        if target is not null then
            perform private.updates_changed(target);
            return true;
        end if;
    end if;
    return false;
end;
$$;

revoke all on function private.has_contact_details(text) from public;
revoke all on function private.updates_changed(uuid) from public;
revoke all on function public.get_updates(uuid) from public;
revoke all on function public.send_update(uuid, text, text) from public;
revoke all on function public.delete_update(uuid, text) from public;
revoke all on function public.report_update(uuid, text) from public;
grant execute on function public.get_updates(uuid) to anon, authenticated;
grant execute on function public.send_update(uuid, text, text) to anon, authenticated;
grant execute on function public.delete_update(uuid, text) to anon, authenticated;
grant execute on function public.report_update(uuid, text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Notifications: the same as in 0013, plus settings.updates and the words of an update.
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

    -- Apps from before hosts could send updates don't send this. Then they stay on, like other news about ones they've joined.
    if settings ? 'updates' then
        update private.push_devices d set updates = (settings ->> 'updates')::boolean where d.id = device;
    end if;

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
               -- What the host wrote. Null if it's been deleted or reported since, and then nothing is sent.
               'update', (select u.body from private.host_updates u
                           where c.kind = 'update' and u.id = (c.details ->> 'update_id')::uuid and u.hidden_at is null and u.deleted_at is null),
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
