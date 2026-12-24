-- Jama'ah Beacon: stopping a regular jama'ah keeps one that's about to start. Run after 0015. Safe to re-run.
--
-- Stopping a series, or its host deleting their account, takes away the later days already posted. "Later"
-- went by the date alone, so at 23:45 it included one starting at 00:10, with people perhaps on their way.
-- Now anything starting within 3 hours stays as well. Only this function changes.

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
       and p.iqamah_time > now() + interval '3 hours'
       and p.occurrence_date > (now() at time zone r.timezone)::date;
$$;

revoke all on function private.remove_later_days(uuid) from public;
