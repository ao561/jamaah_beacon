import { expect, it, vi } from 'vitest';
import { countReasons } from './admin';
import { REPORT_REASONS } from './reports';

vi.mock('./api', () => ({ rpc: vi.fn() }));

it('counts each reason once, the most common first', () => {
  const reports = (['wrong_location', 'not_real', 'not_real'] as const).map((reason) => ({ reason, at: '' }));
  expect(countReasons(reports, REPORT_REASONS)).toEqual(["2 × Not a real jama'ah", 'Wrong or misleading location']);
  expect(countReasons([], REPORT_REASONS)).toEqual([]);
});
