-- Jama'ah Beacon: change every day of a regular jama'ah, and keep saved places with an account.
-- Run after 0011. Safe to re-run. Existing beacons aren't touched, and apps that are still open on the
-- previous version carry on as before.

-- ---------------------------------------------------------------------------
-- Editing a regular jama'ah from one of its days onwards
-- ---------------------------------------------------------------------------

-- The same changes as update_prayer, applied to this day, any later ones already posted, and the ones to
-- come. Send only what the host changed: a day may have one-off differences that shouldn't spread.
-- A new time is a time of day. A day it has already passed on keeps the time it had.
-- Returns this day's beacon.
create or replace function public.update_regular_prayer(prayer_id uuid, token text, changes jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
    this_day public.prayers;
    series public.regular_prayers;
    new_time time;
begin
    perform private.hit_rate_limit('update', 30, interval '10 minutes');

    if not private.is_host(update_regular_prayer.prayer_id, update_regular_prayer.token) then
        raise exception 'Only the host can edit this jama''ah.';
    end if;

    select * into this_day from public.prayers p where p.id = update_regular_prayer.prayer_id and p.hidden_at is null;
    if this_day.id is null then
        raise exception 'This jama''ah no longer exists.';
    end if;
    select * into series from public.regular_prayers r where r.id = this_day.regular_id and r.active for update;
    if series.id is null then
        raise exception 'This jama''ah no longer repeats. Change only this day instead.';
    end if;
    if changes ->> 'salah_name' = 'Jumuah' and series.days <> array[5]::smallint[] then
        raise exception 'Jumu''ah can only repeat on Fridays.';
    end if;

    if changes ? 'iqamah_time' then
        new_time := date_trunc('minute', (changes ->> 'iqamah_time')::timestamptz at time zone series.timezone)::time;
    end if;

    update public.regular_prayers r
       set salah_name       = coalesce(changes ->> 'salah_name', r.salah_name),
           latitude         = coalesce((changes ->> 'latitude')::double precision, r.latitude),
           longitude        = coalesce((changes ->> 'longitude')::double precision, r.longitude),
           location_name    = coalesce(btrim(changes ->> 'location_name'), r.location_name),
           location_notes   = case when changes ? 'location_notes'
                                   then nullif(btrim(changes ->> 'location_notes'), '')
                                   else r.location_notes end,
           sisters_friendly = coalesce((changes ->> 'sisters_friendly')::boolean, r.sisters_friendly),
           wudu_nearby      = coalesce((changes ->> 'wudu_nearby')::boolean, r.wudu_nearby),
           time_of_day      = coalesce(new_time, r.time_of_day)
     where r.id = series.id;

    update public.prayers p
       set salah_name       = coalesce(changes ->> 'salah_name', p.salah_name),
           latitude         = coalesce((changes ->> 'latitude')::double precision, p.latitude),
           longitude        = coalesce((changes ->> 'longitude')::double precision, p.longitude),
           location_name    = coalesce(btrim(changes ->> 'location_name'), p.location_name),
           location_notes   = case when changes ? 'location_notes'
                                   then nullif(btrim(changes ->> 'location_notes'), '')
                                   else p.location_notes end,
           sisters_friendly = coalesce((changes ->> 'sisters_friendly')::boolean, p.sisters_friendly),
           wudu_nearby      = coalesce((changes ->> 'wudu_nearby')::boolean, p.wudu_nearby),
           iqamah_time      = case
                                when (p.occurrence_date + new_time) at time zone series.timezone >= now() - interval '5 minutes'
                                then (p.occurrence_date + new_time) at time zone series.timezone
                                else p.iqamah_time end,
           updated_at       = now()
     where p.regular_id = series.id
       and p.occurrence_date >= this_day.occurrence_date
       and p.hidden_at is null;

    return (select to_json(p) from public.prayers p where p.id = this_day.id);
end;
$$;

revoke all on function public.update_regular_prayer(uuid, text, jsonb) from public;
grant execute on function public.update_regular_prayer(uuid, text, jsonb) to anon, authenticated;


-- The same as 0006, except that a photo can now be for one day only. Until now it always changed the
-- later ones too, though not a later one that was already posted. Without `every_day` it's for every day,
-- which is what a new regular jama'ah needs and what the previous version of the app expects.
drop function if exists public.set_prayer_photo(uuid, text, text);

create or replace function public.set_prayer_photo(prayer_id uuid, token text, image_base64 text, every_day boolean default true)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    img bytea;
    img_type text;
    this_day public.prayers;
    targets uuid[];
begin
    perform private.hit_rate_limit('photo', 20, interval '1 hour');

    if not private.is_host(set_prayer_photo.prayer_id, set_prayer_photo.token) then
        raise exception 'Only the host can change the photo.';
    end if;
    select * into this_day from public.prayers p where p.id = set_prayer_photo.prayer_id;

    if image_base64 is not null then
        img := decode(image_base64, 'base64');
        if octet_length(img) > 400000 then
            raise exception 'That photo is too large.';
        end if;
        -- Trust the bytes, not a client-supplied type.
        if substring(img from 1 for 3) = '\xffd8ff'::bytea then
            img_type := 'image/jpeg';
        elsif substring(img from 1 for 4) = '\x52494646'::bytea and substring(img from 9 for 4) = '\x57454250'::bytea then
            img_type := 'image/webp';
        else
            raise exception 'Unsupported image format.';
        end if;
    end if;

    select array_agg(p.id) into targets
      from public.prayers p
     where p.id = this_day.id
        or (every_day and p.regular_id = this_day.regular_id and p.occurrence_date > this_day.occurrence_date);

    if img is null then
        delete from public.prayer_photos ph where ph.prayer_id = any (targets);
    else
        insert into public.prayer_photos (prayer_id, image, content_type)
        select t, img, img_type from unnest(targets) t
        on conflict on constraint prayer_photos_pkey
        do update set image = excluded.image, content_type = excluded.content_type, created_at = now();
    end if;
    update public.prayers p set photo_updated_at = case when img is not null then now() end where p.id = any (targets);

    if every_day then
        update public.regular_prayers r set photo = img, photo_type = img_type where r.id = this_day.regular_id;
    end if;
    return true;
end;
$$;

revoke all on function public.set_prayer_photo(uuid, text, text, boolean) from public;
grant execute on function public.set_prayer_photo(uuid, text, text, boolean) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Saved places. They live on the phone. Someone who's signed in can choose to keep them with their account
-- as well, and only then is anything stored here. One may be a home, so only its owner can ever read it.
-- ---------------------------------------------------------------------------

-- Who has agreed to it. Without a row here, nothing is stored.
create table if not exists private.place_keepers (
    user_id uuid primary key references auth.users (id) on delete cascade,
    consented_at timestamptz not null default now()
);

create table if not exists private.saved_places (
    user_id uuid not null references private.place_keepers (user_id) on delete cascade,
    id uuid not null,
    name text not null check (char_length(btrim(name)) between 1 and 80),
    notes text check (char_length(notes) <= 280),
    latitude double precision not null check (latitude between -90 and 90),
    longitude double precision not null check (longitude between -180 and 180),
    sisters boolean not null default false,
    wudu boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (user_id, id)
);

alter table private.place_keepers enable row level security;
alter table private.saved_places enable row level security;

-- Newest first.
create or replace function private.places_of(owner uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(json_agg(json_build_object(
               'id', s.id, 'name', s.name, 'notes', s.notes, 'latitude', s.latitude, 'longitude', s.longitude,
               'sisters', s.sisters, 'wudu', s.wudu) order by s.created_at desc, s.id), '[]'::json)
      from private.saved_places s
     where s.user_id = owner;
$$;

-- Sends what changed on this phone and returns the account's list, or null if they aren't kept with it.
-- The app stops at 20. The higher limit here leaves room for two phones' worth to be put together.
create or replace function public.sync_places(saved jsonb, removed uuid[])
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
    perform private.hit_rate_limit('places', 120, interval '10 minutes');
    if not exists (select 1 from private.place_keepers k where k.user_id = me) then
        return null;
    end if;

    delete from private.saved_places s where s.user_id = me and s.id = any (sync_places.removed);

    insert into private.saved_places (user_id, id, name, notes, latitude, longitude, sisters, wudu, created_at)
    select me, (e.p ->> 'id')::uuid, btrim(e.p ->> 'name'), nullif(btrim(e.p ->> 'notes'), ''),
           (e.p ->> 'latitude')::double precision, (e.p ->> 'longitude')::double precision,
           coalesce((e.p ->> 'sisters')::boolean, false), coalesce((e.p ->> 'wudu')::boolean, false),
           now() - e.n * interval '1 millisecond'
      from jsonb_array_elements(sync_places.saved) with ordinality e (p, n)
     where e.n <= 40
    on conflict (user_id, id) do update
        set name = excluded.name, notes = excluded.notes, latitude = excluded.latitude, longitude = excluded.longitude,
            sisters = excluded.sisters, wudu = excluded.wudu;

    delete from private.saved_places s
     where s.user_id = me
       and s.id not in (select k.id from private.saved_places k where k.user_id = me order by k.created_at, k.id limit 40);

    return private.places_of(me);
end;
$$;

-- They've agreed to keep them with the account: adds this phone's, and returns the whole list.
create or replace function public.keep_places(saved jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null then
        raise exception 'Sign in first.';
    end if;
    insert into private.place_keepers (user_id) values (auth.uid()) on conflict do nothing;
    return public.sync_places(keep_places.saved, '{}');
end;
$$;

-- They've changed their mind: nothing about their places stays here.
create or replace function public.forget_places()
returns void
language sql
security definer
set search_path = ''
as $$
    delete from private.place_keepers k where k.user_id = auth.uid();
$$;

revoke all on function private.places_of(uuid) from public;
revoke all on function public.sync_places(jsonb, uuid[]) from public, anon;
revoke all on function public.keep_places(jsonb) from public, anon;
revoke all on function public.forget_places() from public, anon;
grant execute on function public.sync_places(jsonb, uuid[]) to authenticated;
grant execute on function public.keep_places(jsonb) to authenticated;
grant execute on function public.forget_places() to authenticated;
