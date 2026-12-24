import { expect, it } from 'vitest';
import { countFilters, matches, NO_FILTERS } from './filters';
import type { Prayer } from './types';

const beacon = (changes: Partial<Prayer> = {}) =>
  ({ salah_name: 'Asr', sisters_friendly: false, wudu_nearby: false, ...changes }) as Prayer;

it('lets everything through to start with', () => {
  expect(matches(beacon(), NO_FILTERS)).toBe(true);
  expect(countFilters(NO_FILTERS)).toBe(0);
});

it('needs every filter that is on', () => {
  const filters = { ...NO_FILTERS, salah: 'Asr', sisters: true, verified: true } as const;
  expect(matches(beacon({ sisters_friendly: true, host_verified: true }), filters)).toBe(true);
  expect(matches(beacon({ sisters_friendly: true }), filters)).toBe(false);
  expect(matches(beacon({ sisters_friendly: true, host_verified: true, salah_name: 'Isha' }), filters)).toBe(false);
  expect(matches(beacon(), { ...NO_FILTERS, wudu: true })).toBe(false);
  expect(countFilters({ ...filters, radiusKm: 5 })).toBe(4);
});
