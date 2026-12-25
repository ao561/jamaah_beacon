-- Jama'ah Beacon: what an old link was for. Run after 0018, and before the app that uses it. Safe to re-run.
-- Only adds a function to read with, so nothing already here changes.

-- Links get opened hours or weeks after they're shared. This says what one was for, while it's still known
-- (about a day), and for a regular jama'ah when it's next on. Everything here was public on the beacon.
-- Ones taken down after reports are left out, as if they'd never been there.
--   was: when it started, or null if that day's has been deleted.  series: as followed_series() in 0013.
create or replace function public.old_link(prayer_id uuid, series_id uuid default null)
returns json
language sql
stable
security definer
set search_path = ''
as $$
    select json_build_object(
               'salah_name', coalesce(p.salah_name, r.salah_name),
               'location_name', coalesce(p.location_name, r.location_name),
               'latitude', coalesce(p.latitude, r.latitude),
               'longitude', coalesce(p.longitude, r.longitude),
               'was', p.iqamah_time,
               'series', case when r.id is not null then public.followed_series(array[r.id]) -> 0 end)
      from (select 1) one
      left join public.prayers p on p.id = old_link.prayer_id
      left join public.regular_prayers r on r.id = coalesce(p.regular_id, old_link.series_id) and r.taken_down_at is null
     where p.hidden_at is null
       and (p.id is not null or r.id is not null);
$$;

revoke all on function public.old_link(uuid, uuid) from public;
grant execute on function public.old_link(uuid, uuid) to anon, authenticated;
