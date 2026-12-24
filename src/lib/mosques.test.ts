import { describe, expect, it } from 'vitest';
import { closestMosques, MOSQUES, osmUrl, thin } from './mosques';
import type { Coords } from './types';

const EAST_LONDON: Coords = [51.517, -0.065];

describe('the list', () => {
  it('covers the UK, and every one is a real place', () => {
    expect(MOSQUES.length).toBeGreaterThan(1200);
    for (const { id, coords: [lat, lng], name } of MOSQUES) {
      expect(id).toMatch(/^[nwr]\d+$/);
      expect(lat > 49 && lat < 61 && lng > -9 && lng < 2).toBe(true);
      expect(name).not.toBe('');
    }
    expect(new Set(MOSQUES.map((m) => m.id)).size).toBe(MOSQUES.length);
  });

  it('only has ordinary web links', () => {
    for (const link of MOSQUES.flatMap((m) => [m.website, m.times])) if (link) expect(link).toMatch(/^https?:\/\//);
  });
});

describe('closestMosques', () => {
  it('puts the closest first', () => {
    const found = closestMosques(EAST_LONDON, 3);
    expect(found[0].mosque.name).toMatch(/East London Mosque/);
    expect(found.map((f) => f.metres)).toEqual(found.map((f) => f.metres).sort((a, b) => a - b));
  });

  it("finds none where the list doesn't reach", () => {
    expect(closestMosques([40.7, -74], 3)).toEqual([]);
  });
});

it('links to the right kind of page', () => {
  expect(osmUrl('w12')).toBe('https://www.openstreetmap.org/way/12');
});

it('leaves room between the ones it keeps', () => {
  const at = (x: number, y = 0) => ({ x, y });
  expect(thin([at(0), at(10), at(39), at(41), at(100)], 40)).toEqual([at(0), at(41), at(100)]);
});
