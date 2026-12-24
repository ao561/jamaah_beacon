import { describe, expect, it } from 'vitest';
import { formatDistance, formatWalk } from './geo';
import { formatWait, getStage, minutesUntil, pinLabel } from './stage';

const now = Date.parse('2026-12-24T13:20:00Z');
const at = (minutes: number, salah_name: 'Dhuhr' | 'Jumuah' = 'Dhuhr') => ({
  salah_name,
  iqamah_time: new Date(now + minutes * 60_000).toISOString(),
});

describe('stages', () => {
  it('moves from later to soon to now to ended', () => {
    expect([40, 16, 15, 1, 0, -9, -10].map((m) => getStage(at(m), now))).toEqual(['later', 'later', 'soon', 'soon', 'now', 'now', 'ended']);
  });

  it("keeps Jumu'ah on for longer", () => {
    expect(getStage(at(-30, 'Jumuah'), now)).toBe('now');
  });

  it('never says 0 minutes before the start', () => {
    expect(minutesUntil(at(0.2).iqamah_time, now)).toBe(1);
  });
});

describe('labels', () => {
  it('puts the prayer and the useful time on the pin', () => {
    expect(pinLabel(at(10), now)).toBe('Dhuhr 10 min');
    expect(pinLabel(at(-2, 'Jumuah'), now)).toBe("Jumu'ah now");
    expect(pinLabel(at(40), now)).toMatch(/^Dhuhr .*2:00|^Dhuhr 14:00/);
  });

  it('formats waits', () => {
    expect([5, 59, 60, 65, 120].map(formatWait)).toEqual(['5 min', '59 min', '1 h', '1 h 5 min', '2 h']);
  });

  it('gives a walking time only for distances people walk', () => {
    expect(formatWalk(400)).toBe('5 min walk');
    expect(formatWalk(20)).toBe('1 min walk');
    expect(formatWalk(12_000)).toBe('12.0 km');
    expect(formatDistance(455)).toBe('460 m');
  });
});
