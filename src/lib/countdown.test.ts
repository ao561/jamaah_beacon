import { describe, expect, it } from 'vitest';
import { formatCountdown, upcomingDays } from './countdown';

describe('formatCountdown', () => {
  it('shows mm:ss under an hour and h:mm:ss over', () => {
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
  });

  it('rounds up part-seconds and ignores the sign', () => {
    expect(formatCountdown(500)).toBe('00:01');
    expect(formatCountdown(-65_000)).toBe('01:05');
    expect(formatCountdown(0)).toBe('00:00');
  });
});

describe('upcomingDays', () => {
  const friday = new Date(2026, 11, 25, 13, 0);
  it("lists the days after this one, across the new year", () => {
    expect(upcomingDays([5], friday, 2)).toEqual(['Fri 1 Jan', 'Fri 8 Jan']);
    expect(upcomingDays([1, 5], friday, 3)).toEqual(['Mon 28 Dec', 'Fri 1 Jan', 'Mon 4 Jan']);
    expect(upcomingDays([], friday, 3)).toEqual([]);
  });
});
