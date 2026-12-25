import { describe, expect, it } from 'vitest';
import { write, type Claimed } from './messages.ts';

const NOW = Date.parse('2026-12-24T16:00:00Z');
const asr = { salah_name: 'Asr', location_name: 'Library, 2nd floor', iqamah_time: '2026-12-24T16:15:00Z', attendee_count: 7 };
const row = (kind: Claimed['kind'], more: Partial<Claimed> = {}): Claimed => ({
  id: 1,
  kind,
  prayer_id: 'p1',
  details: {},
  expires_at: asr.iqamah_time,
  endpoint: '',
  p256dh: '',
  auth: '',
  timezone: 'Europe/London',
  hide_details: false,
  beacon: asr,
  ...more,
});
const say = (m: Claimed) => {
  const message = write(m, NOW);
  return message && `${message.title} | ${message.body}`;
};

describe('write', () => {
  it('reminds', () => {
    expect(say(row('reminder'))).toBe('Asr in 15 min | 16:15 at Library, 2nd floor');
  });

  it('says what changed', () => {
    const from_time = '2026-12-24T16:05:00Z';
    expect(say(row('changed', { details: { from_time, moved: false } }))).toBe('Asr is now at 16:15 | It was 16:05. Library, 2nd floor');
    expect(say(row('changed', { details: { from_time, moved: true } }))).toBe('Asr has a new time and place | Now 16:15 at Library, 2nd floor. It was 16:05.');
    expect(say(row('changed', { details: { from_time: asr.iqamah_time, moved: true } }))).toBe("Asr at 16:15 has moved | It's now at Library, 2nd floor");
  });

  it('says nothing about a change that was undone, or a beacon that has gone', () => {
    // The database writes the same moment differently.
    expect(write(row('changed', { details: { from_time: '2026-12-24T16:15:00+00:00', moved: false } }), NOW)).toBeNull();
    expect(write(row('reminder', { beacon: null }), NOW)).toBeNull();
    expect(write(row('joined', { details: { from_count: 7 } }), NOW)).toBeNull();
  });

  it('says it was cancelled, or taken down', () => {
    const gone = { ...asr, reported: false, role: 'attendee' as const };
    expect(say(row('cancelled', { beacon: null, details: gone }))).toBe('Cancelled: Asr at 16:15 | Library, 2nd floor');
    expect(say(row('cancelled', { beacon: null, details: { ...gone, reported: true } }))).toMatch(/^Taken down: Asr at 16:15/);
    expect(say(row('cancelled', { beacon: null, details: { ...gone, reported: true, role: 'host' } }))).toMatch(/^Your Asr jama'ah was taken down/);
  });

  it('counts who is coming', () => {
    expect(say(row('joined', { details: { from_count: 4 } }))).toBe('3 more people are coming | 7 in total for Asr at 16:15, Library, 2nd floor');
    expect(say(row('joined', { details: { from_count: 6 } }))).toMatch(/^1 more person is coming/);
  });

  it("uses the phone's own time, and says when it's tomorrow", () => {
    expect(say(row('reminder', { timezone: 'Europe/Paris' }))).toMatch(/17:15 at/);
    const fajr = { ...asr, salah_name: 'Fajr', iqamah_time: '2026-12-25T06:45:00Z' };
    expect(say(row('changed', { beacon: fajr, details: { from_time: '2026-12-25T06:30:00Z' } }))).toMatch(/^Fajr is now at 06:45 tomorrow \| It was 06:30 tomorrow/);
  });

  it('gives nothing away when details are hidden', () => {
    const kinds: Claimed[] = [
      row('reminder'),
      row('changed', { details: { from_time: '2026-12-24T16:05:00Z', moved: true } }),
      row('cancelled', { details: { ...asr, reported: true, role: 'host' } }),
      row('joined', { details: { from_count: 1 } }),
    ];
    for (const m of kinds) expect(say({ ...m, hide_details: true })).not.toMatch(/Asr|Library|16:|jama/i);
  });
});

describe('write, for people who follow', () => {
  const friday = { salah_name: 'Jumuah', location_name: 'Library', time_of_day: '13:15', days: [5], timezone: 'Europe/London' };
  const next = { ...asr, id: 'day', salah_name: 'Jumuah', location_name: 'Library', iqamah_time: '2026-12-25T13:15:00Z' };
  const series = (details: Claimed['details'], more: Partial<Claimed> = {}) => row('series', { details, series: friday, beacon: null, ...more });

  it("says it's on", () => {
    expect(say(row('on'))).toBe('Asr at 16:15 today | Library, 2nd floor. Are you coming?');
    expect(say(row('on', { beacon: next }))).toBe("Jumu'ah at 13:15 tomorrow | Library. Are you coming?");
  });

  it('says when a day is off', () => {
    expect(say(row('cancelled', { beacon: null, details: { ...asr, role: 'follower' } }))).toBe('No Asr today | The one at 16:15 is cancelled. Library, 2nd floor');
    expect(say(row('cancelled', { beacon: null, details: { ...next, role: 'follower' } }))).toBe("No Jumu'ah tomorrow | The one at 13:15 is cancelled. Library");
  });

  it('says when every day changes', () => {
    expect(say(series({ from_time: '13:00', moved: false }))).toBe("Jumu'ah is now at 13:15 | Every Friday, Library. It was 13:00.");
    expect(say(series({ from_time: '13:15', moved: true }))).toBe("Jumu'ah has moved | It's now at Library, every Friday at 13:15.");
    expect(say(series({ from_time: '13:00', moved: true }))).toBe("Jumu'ah has a new time and place | Every Friday at 13:15, Library.");
    expect(say(series({ from_time: '13:15', moved: false }))).toBeNull();
    expect(say(series({ from_time: '13:00' }, { series: null }))).toBeNull();
  });

  it("says when the posted day isn't like the rest", () => {
    const dhuhr = { ...friday, salah_name: 'Dhuhr', days: [1, 2, 3, 4, 5], time_of_day: '15:30' };
    const today = { ...asr, salah_name: 'Dhuhr', iqamah_time: '2026-12-24T16:30:00Z' };
    expect(say(series({ from_time: '16:30', moved: false }, { series: dhuhr, beacon: today }))).toBe(
      "Dhuhr is now at 15:30 | Every weekday, Library. It was 16:30. Today's is at 16:30.",
    );
  });

  it('says when it ends', () => {
    const ended = (more: Partial<Claimed> = {}, details = {}) => row('ended', { details: { ...friday, days: [3, 1], ...details }, beacon: null, ...more });
    expect(say(ended())).toBe("Jumu'ah has ended | It was every Monday and Wednesday at 13:15, Library.");
    expect(say(ended({ beacon: next }))).toBe("Jumu'ah is ending | The last one is at 13:15 tomorrow, Library.");
    expect(say(ended({}, { reported: true }))).toBe("Jumu'ah was taken down | A problem was reported with Library. Don't rely on it.");
  });

  it('hides details', () => {
    expect(say(row('on', { hide_details: true }))).toBe('One you follow is on soon | Open to see the details.');
    expect(say(series({ from_time: '13:00' }, { hide_details: true }))).toBe('The time has changed | Open to see the details.');
  });
});

describe('write, for updates from hosts', () => {
  const update = (more: Partial<Claimed> = {}) => row('update', { details: { update_id: 'u1' }, update: 'Use the side entrance', ...more });

  it('quotes the host, under a title of ours', () => {
    expect(say(update())).toBe('The host of Asr at 16:15 says | “Use the side entrance”');
    expect(write(update(), NOW)?.tag).toBe('u1-update');
  });

  it("sends nothing once it's been deleted or reported, or the jama'ah is off", () => {
    expect(say(update({ update: null }))).toBeNull();
    expect(say(update({ beacon: null }))).toBeNull();
  });

  it('hides details', () => {
    expect(say(update({ hide_details: true }))).toBe('An update from a host | Open to see the details.');
  });
});

describe('write, for whoever looks after the app', () => {
  const report = (details: Claimed['details'] = {}, more: Partial<Claimed> = {}) =>
    row('report', { beacon: null, details: { ...asr, reason: 'wrong_location', count: 1, hidden: false, kept: false, ...details }, ...more });

  it('says what was reported, and why', () => {
    expect(say(report())).toBe('Reported: Asr at 16:15 | Library, 2nd floor. Wrong or misleading location.');
    expect(say(report({ kept: true }))).toMatch(/You've kept it up, so it stays\.$/);
    expect(say(report({ hidden: true, count: 3, reason: 'not_real' }))).toBe(
      "Taken down: Asr at 16:15 | Library, 2nd floor. 3 reports, the last: Not a real jama'ah. Open to check it.",
    );
    expect(say(report({ about: 'update', hidden: true }))).toBe('Update taken down: Asr at 16:15 | Library, 2nd floor. Open to read what its host wrote.');
  });

  it("doesn't take the place of a message about the jama'ah itself", () => {
    expect(write(report(), NOW)?.tag).toBe('p1-report');
  });

  it("doesn't call yesterday's tomorrow's", () => {
    expect(write(report(), Date.parse('2026-12-25T00:05:00Z'))?.title).toBe('Reported: Asr at 16:15');
  });

  it('hides details', () => {
    for (const m of [report(), report({ hidden: true }), report({ about: 'update' })]) {
      expect(say({ ...m, hide_details: true })).not.toMatch(/Asr|Library|16:|jama/i);
    }
  });
});

describe('write, when one is put back', () => {
  it('tells its host and everyone else', () => {
    expect(say(row('restored', { details: { role: 'host' } }))).toBe("Your Asr jama'ah is back up | The one at Library, 2nd floor, 16:15, has been checked.");
    expect(say(row('restored', { details: { role: 'attendee' } }))).toMatch(/^Back on: Asr at 16:15 \| Library, 2nd floor was taken down after reports/);
  });

  it("says nothing if it's gone again", () => {
    expect(say(row('restored', { beacon: null, details: { role: 'attendee' } }))).toBeNull();
  });
});
