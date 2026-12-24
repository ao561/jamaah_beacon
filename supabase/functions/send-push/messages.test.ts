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
