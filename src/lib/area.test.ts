import { describe, expect, it } from 'vitest';
import { areaCondition, areaFilter, areaFor, inArea, nextArea, type Bounds } from './area';
import type { Coords } from './types';

const LONDON: Coords = [51.5074, -0.1278];
const screen = ([lat, lng]: Coords, size = 0.01): Bounds => ({ south: lat - size, north: lat + size, west: lng - size, east: lng + size });

describe('areaFor', () => {
  it('reaches at least 50 km in every direction, on a coarse grid that hides the exact position', () => {
    const area = areaFor(LONDON);
    expect(area).toEqual({ south: 51, north: 52, west: -1, width: 2 });
    // Anywhere else nearby asks for exactly the same area.
    expect(areaFor([51.53, -0.11])).toEqual(area);
  });

  it('covers everything on screen when zoomed out', () => {
    const area = areaFor(LONDON, { south: 48, north: 56, west: -8, east: 4 });
    expect(area).toEqual({ south: 48, north: 56, west: -8, width: 12 });
  });

  it('copes with the poles and with the whole world on screen', () => {
    expect(areaFor([89.9, 0])).toMatchObject({ north: 90, width: 360 });
    expect(areaFor([0, 0], { south: -95, north: 95, west: -300, east: 300 })).toEqual({ south: -90, north: 90, west: -180, width: 360 });
  });
});

describe('nextArea', () => {
  const area = areaFor(LONDON);

  it('stays the same while moving around a city', () => {
    const moved: Coords = [51.55, -0.05];
    expect(nextArea(area, moved, screen(moved))).toBe(area);
  });

  it('changes before the edge is reached', () => {
    const moved: Coords = [51.9, -0.1278];
    expect(nextArea(area, moved, screen(moved)).north).toBeGreaterThan(52);
  });

  it('shrinks after looking at a whole country and zooming back in', () => {
    const country = areaFor(LONDON, { south: 40, north: 60, west: -15, east: 15 });
    expect(nextArea(country, LONDON, screen(LONDON))).toEqual(area);
  });

  it('works on copies of the world past the date line', () => {
    const wrapped: Coords = [LONDON[0], LONDON[1] + 360];
    expect(nextArea(area, LONDON, screen(wrapped))).not.toBeUndefined();
    expect(inArea(area, wrapped)).toBe(true);
  });
});

describe('across the date line', () => {
  const fiji = areaFor([-17.7, 179.9]);

  it('includes both sides', () => {
    expect(inArea(fiji, [-17.7, 179.7])).toBe(true);
    expect(inArea(fiji, [-17.7, -179.8])).toBe(true);
    expect(inArea(fiji, [-17.7, 0])).toBe(false);
  });

  it('asks for either side, and follows by latitude alone', () => {
    expect(areaCondition(fiji)).toBe('and(latitude.gte.-18.5,latitude.lte.-17,or(longitude.gte.179,longitude.lte.-179.5))');
    expect(areaFilter(fiji)).toBe('latitude=gte.-18.5,latitude=lte.-17');
  });
});

it('writes conditions for the API and for live updates', () => {
  const area = areaFor(LONDON);
  expect(areaCondition(area)).toBe('and(latitude.gte.51,latitude.lte.52,longitude.gte.-1,longitude.lte.1)');
  expect(areaFilter(area)).toBe('latitude=gte.51,latitude=lte.52,longitude=gte.-1,longitude=lte.1');
});
