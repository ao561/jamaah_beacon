-- Jama'ah Beacon: Jumu'ah only on Fridays, whoever asks. Run after 0016. Safe to re-run.
--
-- The app already refuses other days, but the database only did for ones that repeat. A trigger covers every
-- way a beacon is made or changed. Existing beacons aren't touched, and other edits to them still work.

-- Whether it's Friday where the beacon is. Regular ones have a time zone. One-offs don't, so theirs is worked
-- out from the longitude. Clocks can be up to 3 hours from that (western China), so anything that could be a
-- Friday passes: near midnight this is looser than the app, but never stricter.
create or replace function private.could_be_friday(moment timestamptz, longitude double precision, timezone text)
returns boolean
language sql
stable
set search_path = ''
as $$
    select case
        when timezone is not null then extract(dow from moment at time zone timezone) = 5
        else exists (
            select 1
              from unnest(array[-3, 0, 3]) as adrift
              -- Samoa, Tonga and others just east of the date line keep the date of the west side.
              cross join unnest(case when longitude < -150 then array[0, 24] else array[0] end) as ahead
             where extract(dow from (moment at time zone 'UTC') + make_interval(secs => (longitude / 15 + adrift + ahead) * 3600)) = 5)
    end;
$$;

create or replace function private.jumuah_on_fridays()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.salah_name <> 'Jumuah' then
        return new;
    end if;
    -- Leave earlier ones alone unless this is what's changing.
    if tg_op = 'UPDATE' and new.salah_name = old.salah_name and new.iqamah_time = old.iqamah_time then
        return new;
    end if;
    if not private.could_be_friday(new.iqamah_time, new.longitude,
                                   (select r.timezone from public.regular_prayers r where r.id = new.regular_id)) then
        raise exception 'Jumu''ah is only on Fridays. Choose Dhuhr instead.';
    end if;
    return new;
end;
$$;

revoke all on function private.could_be_friday(timestamptz, double precision, text) from public;
revoke all on function private.jumuah_on_fridays() from public;

drop trigger if exists jumuah_on_fridays on public.prayers;
create trigger jumuah_on_fridays
    before insert or update of salah_name, iqamah_time on public.prayers
    for each row execute function private.jumuah_on_fridays();
