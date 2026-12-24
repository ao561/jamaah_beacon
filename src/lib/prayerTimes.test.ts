import { describe, expect, it } from 'vitest';
import { describeWindow, jumuahComing, nextTimeFor, prayerNow, prayersOn, suggestSalah, timingWarning } from './prayerTimes';
import { DEFAULT_PRAYER_SETTINGS, type PrayerSettings } from './prayerSettings';
import type { Coords } from './types';

// London on Thursday 19 November 2026 (GMT, so local time is UTC), Moonsighting Committee:
// Fajr 05:46, sunrise 07:25, Dhuhr 11:51, Asr 13:44 (Hanafi 14:18), Maghrib 16:09, Isha 17:37.
const LONDON: Coords = [51.5074, -0.1278];
const thursday = (hhmm: string) => new Date(`2026-11-19T${hhmm}:00Z`);
const friday = (hhmm: string) => new Date(`2026-11-20T${hhmm}:00Z`);
const settings = DEFAULT_PRAYER_SETTINGS;

describe('suggestSalah', () => {
  it.each([
    ['03:00', 'Isha'],
    ['06:30', 'Fajr'],
    ['09:00', 'Dhuhr'], // between sunrise and Dhuhr: the next prayer
    ['12:30', 'Dhuhr'],
    ['15:00', 'Asr'],
    ['16:45', 'Maghrib'],
    ['21:00', 'Isha'],
  ])('%s on a Thursday is %s', (time, expected) => {
    expect(suggestSalah(LONDON, thursday(time), settings)).toBe(expected);
  });

  it("suggests Jumu'ah at midday on a Friday", () => {
    expect(suggestSalah(LONDON, friday('12:30'), settings)).toBe('Jumuah');
  });
});

describe('nextTimeFor', () => {
  const at = (salah: Parameters<typeof nextTimeFor>[1], now: Date) => nextTimeFor(LONDON, salah, now, settings)?.toISOString() ?? null;

  it('is shortly after the time comes in, to the next 5 minutes', () => {
    expect(at('Maghrib', thursday('12:30'))).toBe('2026-11-19T16:20:00.000Z');
  });

  it("is tomorrow's once today's has gone", () => {
    expect(at('Fajr', thursday('21:00'))).toMatch(/^2026-11-20T06:00/);
  });

  it("is nothing while it's already in", () => {
    expect(at('Asr', thursday('15:00'))).toBeNull();
    expect(at('Isha', thursday('23:00'))).toBeNull();
  });

  it("offers Jumu'ah from the day before until its time ends", () => {
    expect(at('Jumuah', thursday('15:00'))).toMatch(/^2026-11-20T12:05/);
    expect(jumuahComing(LONDON, thursday('15:00'), settings)).toBe(true);
    expect(jumuahComing(LONDON, thursday('09:00'), settings)).toBe(false); // over 24 hours away
    expect(jumuahComing(LONDON, friday('12:30'), settings)).toBe(true);
    expect(jumuahComing(LONDON, friday('18:00'), settings)).toBe(false);
  });
});

describe('prayerNow', () => {
  const names = (now: Date) => {
    const p = prayerNow(LONDON, now, settings)!;
    return [p.current?.name ?? null, p.next.name];
  };

  it.each([
    ['03:00', 'Isha', 'Fajr'], // still last night's
    ['06:30', 'Fajr', 'Dhuhr'],
    ['09:00', null, 'Dhuhr'],
    ['12:30', 'Dhuhr', 'Asr'],
    ['15:00', 'Asr', 'Maghrib'],
    ['23:00', 'Isha', 'Fajr'],
  ])('at %s on a Thursday it is %s, then %s', (time, current, next) => {
    expect(names(thursday(time))).toEqual([current, next]);
  });

  it("calls Friday's Dhuhr Jumu'ah", () => {
    expect(names(friday('09:00'))).toEqual([null, 'Jumuah']);
  });

  it('says when Fajr ends, and leaves the others open', () => {
    expect(prayerNow(LONDON, thursday('06:30'), settings)!.sunrise!.toISOString()).toMatch(/T07:2/);
    expect(prayerNow(LONDON, thursday('12:30'), settings)!.sunrise).toBeNull();
    expect(prayerNow(LONDON, thursday('23:00'), settings)!.next.at.toISOString()).toMatch(/^2026-11-20T05:/);
  });

  it("says so where there's no sunset to go by", () => {
    expect(prayersOn([78.2, 15.6], new Date('2026-06-21T12:00:00Z'), settings)).toBeNull();
    expect(prayerNow([78.2, 15.6], new Date('2026-06-21T12:00:00Z'), settings)).toBeNull();
  });
});

it('says which day the prayer times are for', () => {
  expect(describeWindow(LONDON, 'Fajr', friday('06:30'), settings, thursday('21:00'))).toMatch(/^Fajr tomorrow: /);
  expect(describeWindow(LONDON, 'Asr', thursday('15:00'), settings, thursday('12:00'))).toMatch(/^Asr today: /);
});

describe('timingWarning', () => {
  it('is quiet for a time inside the window', () => {
    expect(timingWarning(LONDON, 'Asr', thursday('15:00'), settings)).toBeNull();
  });

  it('warns before the window opens', () => {
    expect(timingWarning(LONDON, 'Asr', thursday('12:30'), settings)).toMatch(/Asr begins at/);
  });

  it('warns after the window closes', () => {
    expect(timingWarning(LONDON, 'Fajr', thursday('08:00'), settings)).toMatch(/Fajr time ends at/);
  });

  it("only allows Jumu'ah on Fridays", () => {
    expect(timingWarning(LONDON, 'Jumuah', thursday('12:30'), settings)).toBe("Jumu'ah is only on Fridays.");
    expect(timingWarning(LONDON, 'Jumuah', friday('12:30'), settings)).toBeNull();
  });

  it('treats Isha after midnight as the previous evening', () => {
    expect(timingWarning(LONDON, 'Isha', thursday('01:00'), settings)).toBeNull();
  });

  it('ends Dhuhr at the Asr convention the user picked', () => {
    // 14:00 is after Shafi'i Asr (13:44) but before Hanafi Asr (14:18).
    const at = thursday('14:00');
    expect(timingWarning(LONDON, 'Dhuhr', at, settings)).toBeNull(); // "either": the lenient bound
    const standard: PrayerSettings = { ...settings, asr: 'standard' };
    expect(timingWarning(LONDON, 'Dhuhr', at, standard)).toMatch(/Dhuhr time ends at/);
  });
});
