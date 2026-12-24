import { describe, expect, it } from 'vitest';
import { onDayOf, resolveIqamah, toTimeInput } from './iqamah';

describe('resolveIqamah', () => {
  // Local time, so these hold in any time zone.
  const noon = new Date(2026, 10, 20, 12, 0, 30);

  it('adds an offset to now', () => {
    expect(resolveIqamah({ kind: 'offset', minutes: 15 }, noon)).toEqual(new Date(2026, 10, 20, 12, 15, 30));
  });

  it('reads a manual time as later today', () => {
    expect(resolveIqamah({ kind: 'manual', value: '13:15' }, noon)).toEqual(new Date(2026, 10, 20, 13, 15));
    // Within the last minute still counts as now, not tomorrow.
    expect(resolveIqamah({ kind: 'manual', value: '12:00' }, noon)).toEqual(new Date(2026, 10, 20, 12, 0));
  });

  it('reads a manual time that has passed as tomorrow', () => {
    expect(resolveIqamah({ kind: 'manual', value: '11:00' }, noon)).toEqual(new Date(2026, 10, 21, 11, 0));
  });

  it('rejects malformed times', () => {
    expect(resolveIqamah({ kind: 'manual', value: 'noon' }, noon)).toBeNull();
  });

  it('keeps a fixed time as-is', () => {
    expect(resolveIqamah({ kind: 'fixed', iso: '2026-11-20T13:15:00.000Z' }, noon)).toEqual(
      new Date('2026-11-20T13:15:00.000Z'),
    );
  });
});

it('formats a time for a time input', () => {
  expect(toTimeInput(new Date(2026, 0, 1, 7, 5))).toBe('07:05');
});

describe('onDayOf', () => {
  it('keeps to the day, whether or not the time has gone', () => {
    const friday = new Date(2026, 11, 25, 13, 0).toISOString();
    const saturday = new Date(2026, 11, 26, 12, 30);
    expect(onDayOf(friday, saturday)).toEqual(new Date(2026, 11, 25, 12, 30));
  });

  it('means the same clock time after the clocks change', () => {
    const summer = new Date(2027, 2, 28, 13, 0).toISOString();
    expect(onDayOf(summer, new Date(2027, 2, 27, 13, 30))).toEqual(new Date(2027, 2, 28, 13, 30));
  });
});
