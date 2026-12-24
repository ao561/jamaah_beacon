-- Notifications that arrive within seconds rather than a minute or two.
--
-- The database now looks for messages every 10 seconds instead of every minute. It still only calls the
-- sending program when something is due. Safe to run again.

-- The same as in 0010, with shorter waits: 15 seconds after an edit (was 45), so that a quick correction
-- is still one message, and 5 seconds after someone joins (was 20). Hosts still hear at most every 10 minutes.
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
               now() + interval '15 seconds', new.iqamah_time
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

revoke all on function private.push_on_change() from public;

create or replace function private.prune_push()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from private.push_devices d where d.seen_at < now() - interval '90 days';
    delete from private.push_queue q where q.expires_at <= now();
    -- The scheduler logs every run, and never tidies up after itself. At one every 10 seconds, a day is plenty.
    delete from cron.job_run_details j where j.end_time < now() - interval '1 day';
end;
$$;

revoke all on function private.prune_push() from public;

-- Replaces the schedule of the same name.
select cron.schedule('send-push', '10 seconds', $$select private.send_push()$$);
