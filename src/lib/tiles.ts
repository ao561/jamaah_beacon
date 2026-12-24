// Map images. CARTO is the main provider, for its much larger free allowance, and MapTiler takes
// over if CARTO stops answering. With neither key set: OpenStreetMap's public servers, which are
// fine for development but whose usage policy rules out production traffic.

export interface TileSource {
  url: string;
  attribution: string;
  tileSize: number;
  zoomOffset: number;
  /** OSM has no dark tiles, so they're recoloured with a CSS filter in dark mode. */
  recolourInDark: boolean;
}

/** This many images failing in a row means the provider is down or refusing us, not one lost request. */
export const FAILURES_BEFORE_SWITCHING = 4;

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors';

/** Where to get map images, best first. The others are for when it fails. */
export function tileSources(dark: boolean): TileSource[] {
  const cartoKey = import.meta.env.VITE_CARTO_KEY?.trim();
  const maptilerKey = import.meta.env.VITE_MAPTILER_KEY?.trim();
  const sources: TileSource[] = [];
  if (cartoKey) {
    sources.push({
      // {r} asks for double-resolution images on sharp screens. They count as one request either way.
      url: `https://basemaps.cartocdn.com/rastertiles/${dark ? 'dark_all' : 'voyager'}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
      attribution: `${OSM_ATTRIBUTION}, &copy; <a href="https://carto.com/attribution/" target="_blank">CARTO</a>`,
      tileSize: 256,
      zoomOffset: 0,
      recolourInDark: false,
    });
  }
  if (maptilerKey) {
    sources.push({
      // MapTiler counts each 512 px image as 4 requests, the same as the four 256 px ones it replaces.
      url: `https://api.maptiler.com/maps/${dark ? 'streets-v2-dark' : 'streets-v2'}/{z}/{x}/{y}.png?key=${encodeURIComponent(maptilerKey)}`,
      attribution: `<a href="https://www.maptiler.com/copyright/" target="_blank">&copy; MapTiler</a> ${OSM_ATTRIBUTION}`,
      tileSize: 512,
      zoomOffset: -1,
      recolourInDark: false,
    });
  }
  if (!sources.length) {
    sources.push({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: OSM_ATTRIBUTION,
      tileSize: 256,
      zoomOffset: 0,
      recolourInDark: true,
    });
  }
  return sources;
}
