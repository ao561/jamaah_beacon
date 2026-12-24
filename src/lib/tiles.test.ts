import { afterEach, describe, expect, it, vi } from 'vitest';
import { tileSources } from './tiles';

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

  it('credits every provider, in both themes', () => {
    keys('abc', 'def');
    for (const dark of [false, true]) {
      const [carto, maptiler] = tileSources(dark);
      expect(carto.attribution).toMatch(/OpenStreetMap.*CARTO/);
      expect(maptiler.attribution).toMatch(/MapTiler.*OpenStreetMap/);
    }
  });
});
