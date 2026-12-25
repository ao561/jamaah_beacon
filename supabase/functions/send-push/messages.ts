// The words in each notification, written from the latest details when it's sent.

export interface BeaconFacts {
  salah_name: string;
  location_name: string;
  iqamah_time: string;
}

/** A regular jama'ah as a whole. */
export interface SeriesFacts {
  salah_name: string;
  location_name: string;
  /** "13:15", where it's held. */
  time_of_day: string;
  /** 0 is Sunday. */
  days: number[];
}

/** A row from the database's claim_push. */
export interface Claimed {
  id: number;
  /**
   * on: one they follow is on later. series, ended: about all of its days. update: words from the host.
   * restored: taken down after reports, then put back. report: only for whoever looks after the app.
   */
  kind: 'reminder' | 'changed' | 'cancelled' | 'joined' | 'on' | 'series' | 'ended' | 'update' | 'restored' | 'report';
  /** For series and ended, the series. */
  prayer_id: string;
  details: Partial<BeaconFacts & SeriesFacts> & {
    /** changed, series: the time they last knew, and whether the place changed. */
    from_time?: string;
    moved?: boolean;
    /** joined: how many there were when they were last told. */
    from_count?: number;
    update_id?: string;
    /** cancelled, ended: taken down after reports. */
    reported?: boolean;
    /** cancelled, restored: who this is for. */
    role?: 'host' | 'attendee' | 'follower';
    /** report: why, how many so far, whether that took it down, and whether it had been looked at and kept. */
    about?: 'update';
    reason?: string;
    count?: number;
    hidden?: boolean;
    kept?: boolean;
  };
  expires_at: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timezone: string;
  hide_details: boolean;
  /** Null once it's gone. For series and ended, the next day that's been posted, if any. */
  beacon: (BeaconFacts & { id?: string; attendee_count: number }) | null;
  /** What the host wrote. Null once it's been deleted or reported. */
  update?: string | null;
  series?: (SeriesFacts & { timezone: string }) | null;
}

export interface Message {
  title: string;
  body: string;
  /** A newer notification with the same tag takes the older one's place on the phone. */
  tag: string;
}

const names: Record<string, string> = { Jumuah: "Jumu'ah" };

/** The app's choices, in lib/reports.ts. */
const REASONS: Record<string, string> = {
  not_real: "Not a real jama'ah",
  wrong_location: 'Wrong or misleading location',
  inappropriate: 'Inappropriate content',
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "every Friday", "every Monday and Wednesday". */
function every(days: number[]): string {
  if (days.length === 7) return 'every day';
  // The week starts on Monday.
  const names = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]);
  if (names.join() === 'Monday,Tuesday,Wednesday,Thursday,Friday') return 'every weekday';
  return `every ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)}`;
}

/** "16:15", or "06:45 tomorrow", where the phone is. */
function clock(iso: string, timeZone: string, now: number): string {
  const day = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone });
  const at = Date.parse(iso);
  const time = new Date(at).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });
  return day(at) <= day(now) ? time : `${time} tomorrow`;
}

/** Null when there's nothing left worth saying, such as a time that was changed and changed back. */
export function write(m: Claimed, now = Date.now()): Message | null {
  if (m.kind === 'series' || m.kind === 'ended') return writeSeries(m, now);
  const facts = m.kind === 'cancelled' || m.kind === 'report' ? (m.details as BeaconFacts) : m.beacon;
  if (!facts) return null;
  const salah = names[facts.salah_name] ?? facts.salah_name;
  const at = clock(facts.iqamah_time, m.timezone, now);
  const place = facts.location_name;
  const hidden = m.hide_details;
  const say = (title: string, body: string, discreet: string): Message => ({
    ...(hidden ? { title: discreet, body: 'Open to see the details.' } : { title, body }),
    // Each update is its own, so that it doesn't take a reminder's place.
    tag:
      m.kind === 'joined'
        ? `${m.prayer_id}-joins`
        : m.kind === 'update'
          ? `${m.details.update_id}-update`
          : m.kind === 'report'
            ? `${m.prayer_id}-report`
            : m.prayer_id,
  });

  switch (m.kind) {
    case 'reminder': {
      const minutes = Math.max(1, Math.round((Date.parse(facts.iqamah_time) - now) / 60_000));
      return say(`${salah} in ${minutes} min`, `${at} at ${place}`, `Starting in ${minutes} min`);
    }
    case 'changed': {
      const { from_time: from, moved } = m.details;
      const retimed = from !== undefined && Date.parse(from) !== Date.parse(facts.iqamah_time);
      if (!retimed && !moved) return null;
      const was = retimed ? clock(from, m.timezone, now) : '';
      if (retimed && moved) return say(`${salah} has a new time and place`, `Now ${at} at ${place}. It was ${was}.`, 'The time and place have changed');
      if (retimed) return say(`${salah} is now at ${at}`, `It was ${was}. ${place}`, 'The time has changed');
      return say(`${salah} at ${at} has moved`, `It's now at ${place}`, 'The place has changed');
    }
    case 'update':
      // The title is always ours, so that nobody can pass their words off as the app's.
      return m.update ? say(`The host of ${salah} at ${at} says`, `“${m.update}”`, 'An update from a host') : null;
    case 'on':
      return say(`${salah} at ${at}${at.includes(' ') ? '' : ' today'}`, `${place}. Are you coming?`, 'One you follow is on soon');
    case 'cancelled':
      if (m.details.role === 'follower' && !m.details.reported) {
        return say(`No ${salah} ${at.includes(' ') ? 'tomorrow' : 'today'}`, `The one at ${at.split(' ')[0]} is cancelled. ${place}`, 'One you follow is cancelled');
      }
      if (!m.details.reported) return say(`Cancelled: ${salah} at ${at}`, place, "One you joined is cancelled");
      return m.details.role === 'host'
        ? say(`Your ${salah} jama'ah was taken down`, `The one at ${place}, ${at}, was reported.`, 'One you host was taken down')
        : say(
            `Taken down: ${salah} at ${at}`,
            `A problem was reported with ${place}. Don't rely on it.`,
            `One you ${m.details.role === 'follower' ? 'follow' : 'joined'} was taken down`,
          );
    case 'restored':
      return m.details.role === 'host'
        ? say(`Your ${salah} jama'ah is back up`, `The one at ${place}, ${at}, has been checked.`, 'One you host is back up')
        : say(
            `Back on: ${salah} at ${at}`,
            `${place} was taken down after reports. It's been checked, and it's going ahead.`,
            `One you ${m.details.role === 'follower' ? 'follow' : 'joined'} is back on`,
          );
    case 'report': {
      const { about, reason = '', count, hidden: down, kept } = m.details;
      const discreet = down ? 'Something was taken down' : 'Something was reported';
      if (about === 'update') {
        return say(`${down ? 'Update taken down' : 'Update reported'}: ${salah} at ${at}`, `${place}. Open to read what its host wrote.`, discreet);
      }
      if (down) return say(`Taken down: ${salah} at ${at}`, `${place}. ${count} reports, the last: ${REASONS[reason]}. Open to check it.`, discreet);
      return say(`Reported: ${salah} at ${at}`, `${place}. ${REASONS[reason]}.${kept ? " You've kept it up, so it stays." : ''}`, discreet);
    }
    case 'joined': {
      const total = m.beacon!.attendee_count;
      const more = total - (m.details.from_count ?? total);
      if (more <= 0) return null;
      const people = `${more} more ${more === 1 ? 'person is' : 'people are'} coming`;
      return say(people, `${total} in total for ${salah} at ${at}, ${place}`, people);
    }
  }
}

/** About every day of a regular jama'ah, for people who follow it. */
function writeSeries(m: Claimed, now: number): Message | null {
  const facts = m.kind === 'ended' ? (m.details as SeriesFacts) : m.series;
  if (!facts) return null;
  const salah = names[facts.salah_name] ?? facts.salah_name;
  const { location_name: place, time_of_day: time } = facts;
  const often = every(facts.days);
  const say = (title: string, body: string, discreet: string): Message => ({
    ...(m.hide_details ? { title: discreet, body: 'Open to see the details.' } : { title, body }),
    tag: m.prayer_id,
  });
  /** Today's or tomorrow's, when it's already posted. */
  const next = m.beacon && clock(m.beacon.iqamah_time, m.timezone, now);

  if (m.kind === 'ended') {
    if (m.details.reported) return say(`${salah} was taken down`, `A problem was reported with ${place}. Don't rely on it.`, 'One you follow was taken down');
    if (next) return say(`${salah} is ending`, `The last one is at ${next}, ${place}.`, 'One you follow is ending');
    return say(`${salah} has ended`, `It was ${often} at ${time}, ${place}.`, 'One you follow has ended');
  }

  const { from_time: from, moved } = m.details;
  const retimed = from !== undefined && from !== time;
  if (!retimed && !moved) return null;
  // The day that's posted can differ: the new time may already have passed on it.
  const at = m.beacon && clock(m.beacon.iqamah_time, m.series!.timezone, now);
  const except = retimed && at && at.split(' ')[0] !== time ? ` ${at.includes(' ') ? "Tomorrow's" : "Today's"} is at ${at.split(' ')[0]}.` : '';
  const From = often[0].toUpperCase() + often.slice(1);
  if (retimed && moved) return say(`${salah} has a new time and place`, `${From} at ${time}, ${place}.${except}`, 'The time and place have changed');
  if (retimed) return say(`${salah} is now at ${time}`, `${From}, ${place}. It was ${from}.${except}`, 'The time has changed');
  return say(`${salah} has moved`, `It's now at ${place}, ${often} at ${time}.`, 'The place has changed');
}
