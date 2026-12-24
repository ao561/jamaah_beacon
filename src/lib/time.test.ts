import { describe, expect, it } from 'vitest';
import { dayName, formatAgo, formatDays, formatWhen, getStatus, isLater } from './time';
import type { SalahName } from './types';

const NOW = Date.parse('2026-11-20T12:00:00Z');
const MINUTE = 60_000;
const startingIn = (minutes: number, salah_name: SalahName = 'Asr') => ({
  salah_name,
  iqamah_time: new Date(NOW + minutes * MINUTE).toISOString(),
});

describe('getStatus', () => {
  it('is upcoming before the start', () => {
    expect(getStatus(startingIn(5), NOW)).toBe('upcoming');
    expect(getStatus(startingIn(0.01), NOW)).toBe('upcoming');
  });

  it('is in progress from the start until 10 minutes after', () => {
    expect(getStatus(startingIn(0), NOW)).toBe('in_progress');
    expect(getStatus(startingIn(-9.9), NOW)).toBe('in_progress');
    expect(getStatus(startingIn(-10), NOW)).toBe('ended');
  });

  it("keeps Jumu'ah for 40 minutes, to cover the khutbah", () => {
    expect(getStatus(startingIn(-39.9, 'Jumuah'), NOW)).toBe('in_progress');
    expect(getStatus(startingIn(-40, 'Jumuah'), NOW)).toBe('ended');
  });
});

it('counts anything over 2 hours away as later', () => {
  expect(isLater(startingIn(119), NOW)).toBe(false);
  expect(isLater(startingIn(120), NOW)).toBe(false);
  expect(isLater(startingIn(121), NOW)).toBe(true);
});

describe('tomorrow', () => {
  // Local time, so these hold in any time zone.
  const evening = new Date(2026, 10, 20, 21, 0);
  it('is said out loud, and today is left out', () => {
    expect(dayName(new Date(2026, 10, 20, 23, 59), evening)).toBe('today');
    expect(dayName(new Date(2026, 10, 21, 0, 1), evening)).toBe('tomorrow');
    expect(formatWhen(new Date(2026, 10, 20, 22, 0), evening)).not.toMatch(/tomorrow/);
    expect(formatWhen(new Date(2026, 10, 21, 6, 10), evening)).toMatch(/ tomorrow$/);
  });
});

describe('formatDays', () => {
  it('names common patterns', () => {
    expect(formatDays([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(formatDays([6, 0])).toBe('Weekends');
    expect(formatDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(formatDays([5])).toBe('Fridays');
  });

  it('lists other days in order, without duplicates', () => {
    expect(formatDays([3, 1, 1])).toBe('Mon, Wed');
  });
});

it('says how long ago something was', () => {
  const ago = (minutes: number) => formatAgo(minutes * MINUTE);
  expect([0, 0.9, 1, 59, 60, 23 * 60, 24 * 60, 49 * 60].map(ago)).toEqual([
    'just now',
    'just now',
    '1 min ago',
    '59 min ago',
    '1 h ago',
    '23 h ago',
    '1 day ago',
    '2 days ago',
  ]);
});
