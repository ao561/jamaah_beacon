import { expect, it } from 'vitest';
import { unmentioned } from './amenities';

it("names what the host didn't tick, without saying there isn't any", () => {
  expect(unmentioned({ sisters_friendly: false, wudu_nearby: false })).toBe("a sisters' space or wudu nearby");
  expect(unmentioned({ sisters_friendly: true, wudu_nearby: false })).toBe('wudu nearby');
  expect(unmentioned({ sisters_friendly: false, wudu_nearby: true })).toBe("a sisters' space");
  expect(unmentioned({ sisters_friendly: true, wudu_nearby: true })).toBeNull();
});
