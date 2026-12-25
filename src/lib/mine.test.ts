import { describe, expect, it, vi } from 'vitest';
import type { MyJamaahs } from './account';
import { combine, toLookUp } from './mine';
import type { Prayer } from './types';

vi.mock('./follows', () => ({ seriesNow: vi.fn() }));

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-25T12:00:00Z');
const beacon = (id: string, hours = 1, more: Partial<Prayer> = {}): Prayer => ({
  id,
  salah_name: 'Dhuhr',
  latitude: 51.5,
  longitude: -0.1,
  location_name: id,
  location_notes: null,
  iqamah_time: new Date(NOW + hours * HOUR).toISOString(),
  sisters_friendly: false,
  wudu_nearby: false,
  attendee_count: 1,
  created_at: new Date(NOW).toISOString(),
  ...more,
});
const joined = { role: 'attendee', token: 't' } as const;
const host = { role: 'host', token: 'h' } as const;
const ids = (list: { id: string }[]) => list.map((b) => b.id).join();

describe('toLookUp', () => {
  it("asks only about recent ones that aren't loaded", () => {
    const memberships = {
      loaded: { ...joined, at: NOW - HOUR },
      elsewhere: { ...joined, at: NOW - 20 * HOUR },
      over: { ...joined, at: NOW - 100 * HOUR },
      beforeTimesWereKept: joined,
    };
    expect(toLookUp(memberships, [beacon('loaded')], NOW)).toEqual(['elsewhere']);
  });
});

describe('combine', () => {
  const none = new Set<string>();

  it('lists what this phone hosts and joined, without an account', () => {
    const loaded = [beacon('later', 5), beacon('mine', 2), beacon('someone'), beacon('weekly', 1, { regular_id: 'r' })];
    const here = { beacons: [beacon('elsewhere', 3)], regulars: [] };
    const mine = combine(null, here, loaded, { later: joined, mine: host, elsewhere: joined }, { r: 'h' }, none, NOW);
    expect(ids(mine.hosting)).toBe('weekly,mine');
    expect(ids(mine.joined)).toBe('elsewhere,later');
  });

  it('adds them to the account without repeats, with the latest details', () => {
    const account: MyJamaahs = { hosting: [beacon('mine')], joined: [beacon('over', -3), beacon('on another phone', 4)], regulars: [] };
    const loaded = [beacon('mine', 1, { attendee_count: 7 }), beacon('here')];
    const mine = combine(account, null, loaded, { mine: host, here: joined }, {}, none, NOW);
    expect(mine.hosting.map((b) => [b.id, b.attendee_count])).toEqual([['mine', 7]]);
    expect(ids(mine.joined)).toBe('here,on another phone,over');
  });

  it("leaves out ones they've left or reported", () => {
    const here = { beacons: [beacon('left'), beacon('reported')], regulars: [] };
    expect(combine(null, here, [], { reported: joined }, {}, new Set(['reported'])).joined).toEqual([]);
  });
});
