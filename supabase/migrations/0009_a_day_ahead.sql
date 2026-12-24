-- Jama'ah Beacon: post up to 24 hours ahead, up from 2. Run after 0008. Safe to re-run.
--
-- Only functions change: no tables, columns or existing beacons are touched. Apps that are still
-- open on the previous version only ask for the next 2 hours, so they carry on as before.
--
-- With the longer window, tomorrow's beacon for a regular jama'ah already exists while today's is
-- on. So whatever ends a series (its host stopping it, reports, or the host deleting their
-- account) now also takes away the later days that were already posted.

-- The latest start time that can be posted now, with a few minutes' grace for slow connections and
-- clocks that are a little out.
create or replace function private.latest_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
    select now() + interval '24 hours 5 minutes';
$$;

-- Later days of a series that nobody should turn up to any more. Today's beacon stays.
create or replace function private.remove_later_days(series uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    delete from public.prayers p
     using public.regular_prayers r
     where r.id = series
       and p.regular_id = r.id
       and p.iqamah_time > now()
       and p.occurrence_date > (now() at time zone r.timezone)::date;
$$;

revoke all on function private.latest_start() from public;
revoke all on function private.remove_later_days(uuid) from public;


-- ---------------------------------------------------------------------------
-- Creating and editing: the same as 0007 and 0005, apart from the window.
-- ---------------------------------------------------------------------------

create or replace function public.create_prayer(beacon jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_row public.prayers;
    host_token text := gen_random_uuid()::text;
begin
    perform private.hit_rate_limit('create_10m', 10, interval '10 minutes');
    perform private.hit_rate_limit('create_1d', 30, interval '1 day');

    insert into public.prayers
        (salah_name, latitude, longitude, location_name, location_notes, iqamah_time, sisters_friendly, wudu_nearby,
         host_name, host_verified)
    select r.salah_name, r.latitude, r.longitude, btrim(r.location_name), nullif(btrim(r.location_notes), ''),
           r.iqamah_time, coalesce(r.sisters_friendly, false), coalesce(r.wudu_nearby, false),
           private.caller_host_name(), auth.uid() is not null
      from jsonb_populate_record(null::public.prayers, beacon) r
    returning * into new_row;

    if new_row.iqamah_time not between now() - interval '5 minutes' and private.latest_start() then
        raise exception 'Iqamah must be within the next 24 hours.' using errcode = '22023';
    end if;

    insert into public.prayer_tokens (token_hash, prayer_id, role)
    values (encode(sha256(convert_to(host_token, 'UTF8')), 'hex'), new_row.id, 'host');

    if auth.uid() is not null then
        insert into private.prayer_owners (prayer_id, user_id) values (new_row.id, auth.uid());
    end if;

    return json_build_object('prayer', to_json(new_row), 'host_token', host_token);
end;
$$;

create or replace function public.update_prayer(prayer_id uuid, token text, changes jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
    updated public.prayers;
begin
    perform private.hit_rate_limit('update', 30, interval '10 minutes');

    if not private.is_host(update_prayer.prayer_id, update_prayer.token) then
        raise exception 'Only the host can edit this jama''ah.';
    end if;

    update public.prayers p
       set salah_name       = coalesce(changes ->> 'salah_name', p.salah_name),
           latitude         = coalesce((changes ->> 'latitude')::double precision, p.latitude),
           longitude        = coalesce((changes ->> 'longitude')::double precision, p.longitude),
           location_name    = coalesce(btrim(changes ->> 'location_name'), p.location_name),
           location_notes   = case when changes ? 'location_notes'
                                   then nullif(btrim(changes ->> 'location_notes'), '')
                                   else p.location_notes end,
           iqamah_time      = coalesce((changes ->> 'iqamah_time')::timestamptz, p.iqamah_time),
           sisters_friendly = coalesce((changes ->> 'sisters_friendly')::boolean, p.sisters_friendly),
           wudu_nearby      = coalesce((changes ->> 'wudu_nearby')::boolean, p.wudu_nearby),
           updated_at       = now()
     where p.id = update_prayer.prayer_id
       and p.hidden_at is null
    returning * into updated;

    if updated.id is null then
        raise exception 'This jama''ah no longer exists.';
    end if;
    if changes ? 'iqamah_time'
       and updated.iqamah_time not between now() - interval '5 minutes' and private.latest_start() then
        raise exception 'The new time must be within the next 24 hours.';
    end if;

    return to_json(updated);
end;
$$;


-- ---------------------------------------------------------------------------
-- Regular jama'ahs: each day's beacon appears a day before, rather than 2 hours.
-- ---------------------------------------------------------------------------

create or replace function private.materialize_regular_prayers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    created_count integer;
begin
    with created as (
        insert into public.prayers
            (salah_name, latitude, longitude, location_name, location_notes, iqamah_time,
             sisters_friendly, wudu_nearby, regular_id, occurrence_date, repeat_days, photo_updated_at,
             host_name, host_verified)
        select r.salah_name, r.latitude, r.longitude, r.location_name, r.location_notes, occ.starts_at,
               r.sisters_friendly, r.wudu_nearby, r.id, occ.local_day, r.days,
               case when r.photo is not null then now() end,
               r.host_name, r.host_verified
          from public.regular_prayers r
         cross join lateral (
               select d.local_day, (d.local_day + r.time_of_day) at time zone r.timezone as starts_at
                 from (select (now() at time zone r.timezone)::date + i as local_day from generate_series(0, 1) i) d
         ) occ
         where r.active
           and r.expires_at > now()
           and extract(dow from occ.local_day)::smallint = any (r.days)
           and occ.starts_at between now() and now() + interval '24 hours'
           and not exists (
               select 1 from private.regular_skips s
                where s.regular_id = r.id and s.occurrence_date = occ.local_day)
        on conflict (regular_id, occurrence_date) do nothing
        returning id, regular_id
    ), photos as (
        insert into public.prayer_photos (prayer_id, image, content_type)
        select c.id, r.photo, r.photo_type
          from created c
          join public.regular_prayers r on r.id = c.regular_id
         where r.photo is not null
        returning 1
    ), owners as (
        insert into private.prayer_owners (prayer_id, user_id)
        select c.id, r.owner_id
          from created c
          join public.regular_prayers r on r.id = c.regular_id
         where r.owner_id is not null
        returning 1
    )
    select count(*) into created_count from created;

    return created_count;
end;
$$;

create or replace function public.stop_regular_prayer(regular_id uuid, token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.regular_prayers r
       set active = false
     where r.id = stop_regular_prayer.regular_id
       and (r.host_token_hash = encode(sha256(convert_to(stop_regular_prayer.token, 'UTF8')), 'hex')
            or (auth.uid() is not null and r.owner_id = auth.uid()));
    if not found then
        return false;
    end if;

    perform private.remove_later_days(stop_regular_prayer.regular_id);

    update public.prayers p
       set repeat_days = null
     where p.regular_id = stop_regular_prayer.regular_id
       and p.iqamah_time >= now() - interval '1 hour';
    return true;
end;
$$;

create or replace function public.report_prayer(prayer_id uuid, device_id text, reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    report_count integer;
    series uuid;
begin
    perform private.hit_rate_limit('report', 20, interval '1 hour');

    insert into public.prayer_reports (prayer_id, device_id, reason)
    select p.id, report_prayer.device_id, report_prayer.reason
      from public.prayers p
     where p.id = report_prayer.prayer_id and p.hidden_at is null
    on conflict do nothing;

    select count(*) into report_count from public.prayer_reports r where r.prayer_id = report_prayer.prayer_id;

    if report_count >= 3 then
        update public.prayers p
           set hidden_at = now()
         where p.id = report_prayer.prayer_id and p.hidden_at is null
        returning p.regular_id into series;
        if found then
            if series is not null then
                update public.regular_prayers r set active = false where r.id = series;
                -- Every other day still to come, including today's if it was tomorrow's that was reported.
                update public.prayers p
                   set hidden_at = now()
                 where p.regular_id = series and p.hidden_at is null and p.iqamah_time > now();
            end if;
            return true;
        end if;
    end if;
    return false;
end;
$$;

create or replace function public.delete_my_account()
returns boolean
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

    update public.prayers p
       set host_name = null
     where exists (select 1 from private.prayer_owners o where o.prayer_id = p.id and o.user_id = me)
        or exists (select 1 from public.regular_prayers r where r.id = p.regular_id and r.owner_id = me);
    perform private.remove_later_days(r.id) from public.regular_prayers r where r.owner_id = me;
    update public.regular_prayers r set active = false, host_name = null where r.owner_id = me;

    -- Cascades to profiles and prayer_owners; prayer_tokens and regular_prayers lose the link.
    delete from auth.users u where u.id = me;
    return true;
end;
$$;
