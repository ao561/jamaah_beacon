import { describe, expect, it } from 'vitest';
import { coveredMap, settle, sheetHeights, visibleCentreOffset } from './sheet';

describe('sheetHeights', () => {
  it('puts the three positions in order, on tall and short phones and with large text', () => {
    for (const viewport of [500, 667, 844, 932]) {
      for (const rem of [16, 24]) {
        for (const [details, button] of [[false], [true], [true, true]]) {
          const { peek, half, full } = sheetHeights(viewport, rem, details, button);
          expect(peek).toBeLessThanOrEqual(half);
          expect(half).toBeLessThanOrEqual(full);
          expect(full).toBeLessThan(viewport);
        }
      }
    }
  });
});

it("keeps the time in view above a jama'ah's button", () => {
  const [mosque, jamaah] = [false, true].map((button) => sheetHeights(667, 16, true, button).peek);
  expect(jamaah - mosque).toBeGreaterThanOrEqual(80);
});

describe('settle', () => {
  const heights = sheetHeights(844, 16, false);

  it('goes to the nearest position when let go of gently', () => {
    expect(settle(heights, heights.half + 30, 0)).toBe('half');
    expect(settle(heights, heights.full - 40, 0)).toBe('full');
    expect(settle(heights, heights.peek + 20, 0)).toBe('peek');
  });

  it('follows a flick', () => {
    expect(settle(heights, heights.half + 30, 1.5)).toBe('full');
    expect(settle(heights, heights.half - 30, -1.5)).toBe('peek');
  });
});

describe('visibleCentreOffset', () => {
  it('aims above the sheet on phones', () => {
    const covered = coveredMap({ viewport: 844, rem: 16, panel: false, detailsCard: false, sheet: 452 });
    const [x, y] = visibleCentreOffset(390, 844, covered);
    expect(x).toBe(0);
    expect(422 + y).toBe((78 + 392) / 2);
  });

  it('aims left of the details card on laptops', () => {
    const covered = coveredMap({ viewport: 800, rem: 16, panel: true, detailsCard: true, sheet: 0 });
    expect(visibleCentreOffset(864, 800, covered)).toEqual([-184, 0]);
  });
});
