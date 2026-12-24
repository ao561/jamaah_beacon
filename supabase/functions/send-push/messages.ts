// The words in each notification, written from the latest details when it's sent.

export interface BeaconFacts {
  salah_name: string;
  location_name: string;
  iqamah_time: string;
}

/** A row from the database's claim_push. */
export interface Claimed {
  id: number;
  kind: 'reminder' | 'changed' | 'cancelled' | 'joined';
  prayer_id: string;
  details: Partial<BeaconFacts> & {
    /** changed: the time they last knew, and whether the place changed. */
    from_time?: string;
    moved?: boolean;
    /** joined: how many there were when they were last told. */
    from_count?: number;
    /** cancelled: taken down after reports, and who this is for. */
    reported?: boolean;
    role?: 'host' | 'attendee';
  };
  expires_at: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timezone: string;
  hide_details: boolean;
  /** Null once it's gone. */
  beacon: (BeaconFacts & { attendee_count: number }) | null;
}

export interface Message {
  title: string;
  body: string;
  /** A newer notification with the same tag takes the older one's place on the phone. */
  tag: string;
  urgency: 'high' | 'normal';
}

const names: Record<string, string> = { Jumuah: "Jumu'ah" };

/** "16:15", or "06:45 tomorrow", where the phone is. */
function clock(iso: string, timeZone: string, now: number): string {
  const day = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone });
  const at = Date.parse(iso);
  const time = new Date(at).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });
  return day(at) === day(now) ? time : `${time} tomorrow`;
}

/** Null when there's nothing left worth saying, such as a time that was changed and changed back. */
export function write(m: Claimed, now = Date.now()): Message | null {
  const facts = m.kind === 'cancelled' ? (m.details as BeaconFacts) : m.beacon;
  if (!facts) return null;
  const salah = names[facts.salah_name] ?? facts.salah_name;
  const at = clock(facts.iqamah_time, m.timezone, now);
  const place = facts.location_name;
  const hidden = m.hide_details;
  const say = (title: string, body: string, discreet: string, urgency: Message['urgency'] = 'high'): Message => ({
    ...(hidden ? { title: discreet, body: 'Open to see the details.' } : { title, body }),
    tag: m.kind === 'joined' ? `${m.prayer_id}-joins` : m.prayer_id,
    urgency,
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
    case 'cancelled':
      if (!m.details.reported) return say(`Cancelled: ${salah} at ${at}`, place, "One you joined is cancelled");
      return m.details.role === 'host'
        ? say(`Your ${salah} jama'ah was taken down`, `Several people reported ${place}, ${at}.`, 'One you host was taken down')
        : say(`Taken down: ${salah} at ${at}`, `People reported a problem with ${place}. Don't rely on it.`, 'One you joined was taken down');
    case 'joined': {
      const total = m.beacon!.attendee_count;
      const more = total - (m.details.from_count ?? total);
      if (more <= 0) return null;
      const people = `${more} more ${more === 1 ? 'person is' : 'people are'} coming`;
      return say(people, `${total} in total for ${salah} at ${at}, ${place}`, people, 'normal');
    }
  }
}
