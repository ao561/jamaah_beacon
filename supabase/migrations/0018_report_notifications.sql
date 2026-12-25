-- Jama'ah Beacon: whoever looks after the app hears about reports, and can act on them. Run after 0017,
-- and before the app and the sending program that use it. Safe to re-run. Nobody is an admin until you add
-- them here, in the SQL editor (it can't be done from the app), using the email they sign in with:
--
--   insert into private.admins (user_id) select id from auth.users where email = 'you@example.com';
--
-- Everything still works by itself if nobody is: three reports take a jama'ah down, and two an update.
-- What's new is that an admin can take one down sooner, or say it's fine. Then reports don't take it down
-- again unless its host changes it, so nobody can remove a real one by making up devices.

create table if not exists private.admins (
    user_id uuid primary key references auth.users (id) on delete cascade,
    added_at timestamptz not null default now()
);
alter table private.admins enable row level security;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from private.admins a where a.user_id = auth.uid()) $$;

create or replace function private.only_admins()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not private.is_admin() then
        raise exception 'This account doesn''t look after reports.' using errcode = '42501';
    end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- Which phones hear about reports: ones that save their notification choices while an admin is signed in.
-- Signing out saves them again without the account, and removing an admin clears it straight away.
-- ---------------------------------------------------------------------------

alter table private.push_devices add column if not exists admin_id uuid references private.admins (user_id) on delete set null;

create or replace function private.push_link_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.admin_id := case when private.is_admin() then auth.uid() end;
    return new;
end;
$$;

-- save_push sets seen_at each time, and nothing else does.
drop trigger if exists push_link_admin on private.push_devices;
create trigger push_link_admin
    before insert or update of seen_at on private.push_devices
    for each row execute function private.push_link_admin();

alter table private.push_queue drop constraint if exists push_queue_kind_check;
alter table private.push_queue add constraint push_queue_kind_check
    check (kind in ('reminder', 'changed', 'cancelled', 'joined', 'on', 'series', 'ended', 'update', 'report', 'restored'));

-- As in 0010, a fault with notifications must never get in the way.
create or replace function private.tell_admins(beacon public.prayers, more jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into private.push_queue as q (device_id, prayer_id, kind, details, expires_at)
    select d.id, beacon.id, 'report',
           jsonb_build_object('salah_name', beacon.salah_name, 'location_name', beacon.location_name, 'iqamah_time', beacon.iqamah_time) || more,
           now() + interval '1 day'
      from private.push_devices d
     where d.admin_id is not null
    on conflict (device_id, prayer_id, kind) where claimed_at is null do update set details = excluded.details;
exception when others then
    raise warning 'tell_admins: %', sqlerrm;
end;
$$;

-- It's on again: for people who had been told it was taken down, not those whose message hadn't gone yet.
create or replace function private.tell_restored(day public.prayers)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    with unsent as (
        delete from private.push_queue q
         where q.prayer_id = day.id and q.kind = 'cancelled' and q.claimed_at is null
        returning q.device_id
    )
    insert into private.push_queue (device_id, prayer_id, kind, details, expires_at)
    select l.device_id, day.id, 'restored', jsonb_build_object('role', l.role), day.iqamah_time
      from (select f.device_id, f.role from private.push_follows f where f.prayer_id = day.id
            union all
            select p.device_id, 'follower' from private.push_listeners p where p.prayer_id = day.id) l
      join private.push_devices d on d.id = l.device_id and d.changes
     where not exists (select 1 from unsent u where u.device_id = l.device_id)
       and not exists (select 1 from private.push_queue w
                        where w.device_id = l.device_id and w.prayer_id = day.regular_id and w.kind = 'ended' and w.claimed_at is null)
    on conflict (device_id, prayer_id, kind) where claimed_at is null do nothing;
exception when others then
    raise warning 'tell_restored: %', sqlerrm;
end;
$$;


-- ---------------------------------------------------------------------------
-- Taking down, and putting back
-- ---------------------------------------------------------------------------

-- Ones an admin has looked at and kept.
create table if not exists private.kept_prayers (
    prayer_id uuid primary key references public.prayers (id) on delete cascade,
    kept_at timestamptz not null default now()
);
alter table private.kept_prayers enable row level security;
alter table private.host_updates add column if not exists kept_at timestamptz;

-- So that its host can't simply restart it, and putting it back knows to.
alter table public.regular_prayers add column if not exists taken_down_at timestamptz;

-- Returns whether it was up until now. The order matters: push_on_series (0013) looks for a hidden day.
create or replace function private.take_down(target uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    series uuid;
begin
    delete from private.kept_prayers k where k.prayer_id = target;
    update public.prayers p set hidden_at = now() where p.id = target and p.hidden_at is null returning p.regular_id into series;
    if not found then
        return false;
    end if;
    if series is not null then
        update public.regular_prayers r set active = false, taken_down_at = now() where r.id = series and r.active;
        -- Every other day still to come, including today's if it was tomorrow's that was reported.
        update public.prayers p set hidden_at = now() where p.regular_id = series and p.hidden_at is null and p.iqamah_time > now();
    end if;
    return true;
end;
$$;

-- Also for one that's still up, which only marks it as fine.
create or replace function private.put_back(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    beacon public.prayers;
    days uuid[];
begin
    select * into beacon from public.prayers p where p.id = target for update;
    if beacon.id is null then
        raise exception 'This jama''ah is already over, or its host cancelled it.';
    end if;
    -- With the other days that went at the same moment.
    select array_agg(p.id) into days
      from public.prayers p
     where p.id = target or (p.regular_id = beacon.regular_id and p.hidden_at = beacon.hidden_at);
    insert into private.kept_prayers as k (prayer_id) select unnest(days)
    on conflict (prayer_id) do update set kept_at = now();

    if beacon.hidden_at is not null then
        perform private.tell_restored(p) from public.prayers p where p.id = any (days) and p.iqamah_time > now();
        update public.prayers p set hidden_at = null where p.id = any (days);
        update public.regular_prayers r set active = true, taken_down_at = null
         where r.id = beacon.regular_id and r.taken_down_at is not null;
    end if;
end;
$$;

create or replace function public.report_prayer(prayer_id uuid, device_id text, reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    beacon public.prayers;
    kept timestamptz;
    still_kept boolean;
    reports integer;
    hidden boolean := false;
begin
    perform private.hit_rate_limit('report', 20, interval '1 hour');

    insert into public.prayer_reports (prayer_id, device_id, reason)
    select p.id, report_prayer.device_id, report_prayer.reason
      from public.prayers p
     where p.id = report_prayer.prayer_id and p.hidden_at is null
    on conflict do nothing;
    if not found then
        return false;
    end if;

    select * into beacon from public.prayers p where p.id = report_prayer.prayer_id;
    select k.kept_at into kept from private.kept_prayers k where k.prayer_id = beacon.id;
    -- Only what an admin saw. If the host has changed it since, reports count again.
    still_kept := coalesce(kept > coalesce(greatest(beacon.updated_at, beacon.photo_updated_at), '-infinity'), false);
    select count(*) into reports
      from public.prayer_reports r
     where r.prayer_id = beacon.id and r.created_at > coalesce(kept, '-infinity');

    if reports >= 3 and not still_kept then
        hidden := private.take_down(beacon.id);
    end if;
    -- After the first few, more of the same wouldn't tell them anything new.
    if hidden or reports <= 3 then
        perform private.tell_admins(beacon, jsonb_build_object('reason', report_prayer.reason, 'count', reports, 'hidden', hidden, 'kept', still_kept));
    end if;
    return hidden;
end;
$$;

-- The same as in 0014, except for ones an admin has kept, and that admins are told.
create or replace function public.report_update(update_id uuid, device_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    said private.host_updates;
    beacon public.prayers;
    hidden boolean := false;
begin
    perform private.hit_rate_limit('report', 20, interval '1 hour');
    insert into private.host_update_reports (update_id, device_id)
    select u.id, report_update.device_id
      from private.host_updates u
     where u.id = report_update.update_id and u.hidden_at is null and u.deleted_at is null
    on conflict do nothing;
    if not found then
        return false;
    end if;

    select * into said from private.host_updates u where u.id = report_update.update_id;
    -- An update can't be edited, so once kept it stays, and there's nothing new to hear.
    if said.kept_at is not null then
        return false;
    end if;
    if (select count(*) from private.host_update_reports r where r.update_id = said.id) >= 2 then
        update private.host_updates u set hidden_at = now() where u.id = said.id and u.hidden_at is null;
        hidden := found;
        perform private.updates_changed(said.prayer_id);
    end if;
    select * into beacon from public.prayers p where p.id = said.prayer_id;
    perform private.tell_admins(beacon, jsonb_build_object('about', 'update', 'hidden', hidden));
    return hidden;
end;
$$;

-- The same as in 0007, except for one that was taken down.
create or replace function public.restart_regular_prayer(regular_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    if exists (select 1 from public.regular_prayers r
                where r.id = restart_regular_prayer.regular_id and r.owner_id = auth.uid() and r.taken_down_at is not null) then
        raise exception 'This was taken down after it was reported, so it can''t be restarted.';
    end if;
    update public.regular_prayers r
       set active = true,
           expires_at = greatest(r.expires_at, now() + interval '30 days')
     where r.id = restart_regular_prayer.regular_id
       and auth.uid() is not null
       and r.owner_id = auth.uid();
    return found;
end;
$$;


-- ---------------------------------------------------------------------------
-- What the app calls. Each one checks who's asking.
-- ---------------------------------------------------------------------------

-- Whether to show the way to the reports.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.is_admin() $$;

-- Every jama'ah that's been reported and isn't deleted yet, about a day after it starts. The last reported is
-- first. Never who reported it, not even their device's random id.
create or replace function public.get_reports()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    perform private.only_admins();
    return (
        select coalesce(jsonb_agg(
                   to_jsonb(p) || jsonb_build_object(
                       'kept', k.kept_at is not null,
                       'reports', r.list,
                       'updates', u.list)
                   order by greatest(r.latest, u.latest) desc), '[]')
          from public.prayers p
          left join private.kept_prayers k on k.prayer_id = p.id
         cross join lateral (
               select max(x.created_at) as latest,
                      coalesce(jsonb_agg(jsonb_build_object('reason', x.reason, 'at', x.created_at) order by x.created_at desc), '[]') as list
                 from public.prayer_reports x
                where x.prayer_id = p.id) r
         cross join lateral (
               select max(w.reported_at) as latest,
                      coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'body', w.body, 'at', w.created_at, 'hidden', w.hidden_at is not null,
                                                            'kept', w.kept_at is not null, 'count', w.count) order by w.created_at desc), '[]') as list
                 from (select h.*, (select count(*) from private.host_update_reports y where y.update_id = h.id) as count,
                              (select max(y.created_at) from private.host_update_reports y where y.update_id = h.id) as reported_at
                         from private.host_updates h
                        where h.prayer_id = p.id and h.deleted_at is null) w
                where w.count > 0) u
         where coalesce(r.latest, u.latest) is not null);
end;
$$;

-- Take one down, or put it back (or keep it up). Returns the list as it is now.
create or replace function public.review_report(prayer_id uuid, take_down boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform private.only_admins();
    if review_report.take_down then
        perform private.take_down(review_report.prayer_id);
    else
        perform private.put_back(review_report.prayer_id);
    end if;
    return public.get_reports();
end;
$$;

create or replace function public.review_update(update_id uuid, take_down boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    target uuid;
begin
    perform private.only_admins();
    update private.host_updates u
       set hidden_at = case when review_update.take_down then coalesce(u.hidden_at, now()) end,
           kept_at = case when not review_update.take_down then now() end
     where u.id = review_update.update_id and u.deleted_at is null
    returning u.prayer_id into target;
    if target is not null then
        perform private.updates_changed(target);
    end if;
    return public.get_reports();
end;
$$;

-- The same as in 0006, except that an admin can still see the photo of one that's been taken down.
create or replace function public.get_prayer_photo(prayer_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image, 'base64'), E'\n', '')
      from public.prayer_photos ph
      join public.prayers p on p.id = ph.prayer_id
     where ph.prayer_id = get_prayer_photo.prayer_id
       and ((p.hidden_at is null and p.iqamah_time >= now() - interval '1 hour') or private.is_admin());
$$;

revoke all on function private.is_admin() from public;
revoke all on function private.only_admins() from public;
revoke all on function private.push_link_admin() from public;
revoke all on function private.tell_admins(public.prayers, jsonb) from public;
revoke all on function private.tell_restored(public.prayers) from public;
revoke all on function private.take_down(uuid) from public;
revoke all on function private.put_back(uuid) from public;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.get_reports() from public, anon;
revoke all on function public.review_report(uuid, boolean) from public, anon;
revoke all on function public.review_update(uuid, boolean) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.get_reports() to authenticated;
grant execute on function public.review_report(uuid, boolean) to authenticated;
grant execute on function public.review_update(uuid, boolean) to authenticated;
