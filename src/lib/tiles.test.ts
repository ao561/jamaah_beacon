import { afterEach, describe, expect, it, vi } from 'vitest';
import { canAffordSharp, CLOSEST_ZOOM, tileSources, widerUrl } from './tiles';

const hosts = (dark = false) => tileSources(dark).map((s) => new URL(s.url).hostname);
const keys = (carto: string, maptiler: string) => {
  vi.stubEnv('VITE_CARTO_KEY', carto);
  vi.stubEnv('VITE_MAPTILER_KEY', maptiler);
};
afterEach(() => vi.unstubAllEnvs());

describe('tileSources', () => {
  it('uses CARTO first and keeps MapTiler as the backup', () => {
    keys('abc', 'def');
    expect(hosts()).toEqual(['basemaps.cartocdn.com', 'api.maptiler.com']);
  });

  it("never sends production traffic to OpenStreetMap's servers", () => {
    keys('', 'def');
    expect(hosts()).toEqual(['api.maptiler.com']);
    keys(' ', '');
    expect(hosts()).toEqual(['tile.openstreetmap.org']);
  });

  it('only asks CARTO for zooms it has images for', () => {
    keys('abc', 'def');
    expect(tileSources(false).map((s) => s.maxNativeZoom)).toEqual([18, CLOSEST_ZOOM]);
  });

  it('credits every provider, in both themes', () => {
    keys('abc', 'def');
    for (const dark of [false, true]) {
      const [carto, maptiler] = tileSources(dark);
      expect(carto.attribution).toMatch(/OpenStreetMap.*CARTO/);
      expect(maptiler.attribution).toMatch(/MapTiler.*OpenStreetMap/);
    }
  });

  it("uses the same CARTO images in both themes, so switching doesn't download the map again", () => {
    keys('abc', '');
    expect(tileSources(true)).toEqual(tileSources(false));
  });
});

it('skips the bigger map images on slow connections and with data saver on', () => {
  vi.stubEnv('VITE_CARTO_KEY', 'abc');
  expect(tileSources(false, true)[0].url).toContain('{y}{r}.png');
  expect(tileSources(false, false)[0].url).toContain('{y}.png');

  expect(canAffordSharp(undefined)).toBe(true);
  expect(canAffordSharp({ effectiveType: '4g' })).toBe(true);
  expect(canAffordSharp({ effectiveType: '3g' })).toBe(false);
  expect(canAffordSharp({ effectiveType: '4g', saveData: true })).toBe(false);
});

describe('widerUrl', () => {
  it('asks CARTO for standard images without names', () => {
    keys('abc', 'def');
    expect(widerUrl()).toBe('https://basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}.png?key=abc');
  });

  it("isn't worth MapTiler's small allowance", () => {
    keys('', 'def');
    expect(widerUrl()).toBeUndefined();
  });
});
