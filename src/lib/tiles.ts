// Map images. CARTO is the main provider, for its much larger free allowance, and MapTiler takes
// over if CARTO stops answering. With neither key set: OpenStreetMap's public servers, which are
// fine for development but whose usage policy rules out production traffic.

export interface TileSource {
  url: string;
  attribution: string;
  tileSize: number;
  zoomOffset: number;
  /** The closest zoom it has images for. Beyond that they're enlarged, rather than asked for and refused. */
  maxNativeZoom: number;
  /** In dark mode, recolour the light images with a CSS filter. */
  recolourInDark: boolean;
}

/** As close as the map goes. */
export const CLOSEST_ZOOM = 19;
/** Any further out and the whole world is smaller than the screen, with nothing around it. */
export const FURTHEST_ZOOM = 3;

/** This many images failing in a row means the provider is down or refusing us, not one lost request. */
export const FAILURES_BEFORE_SWITCHING = 4;

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors';

/**
 * Double-resolution images look sharper on phones but are nearly three times the size, so they're
 * skipped on slow connections and with data saver on. Safari doesn't say, so iPhones always get them.
 */
export function canAffordSharp(connection?: { saveData?: boolean; effectiveType?: string }): boolean {
  return !connection?.saveData && !/^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '');
}

// Decided once per visit: changing it would download the whole map again.
const SHARP = canAffordSharp((globalThis.navigator as Navigator & { connection?: object })?.connection);

/** Where to get map images, best first. The others are for when it fails. */
export function tileSources(dark: boolean, sharp = SHARP): TileSource[] {
  const cartoKey = import.meta.env.VITE_CARTO_KEY?.trim();
  const maptilerKey = import.meta.env.VITE_MAPTILER_KEY?.trim();
  const sources: TileSource[] = [];
  if (cartoKey) {
    sources.push({
      // {r} asks for double-resolution images on screens that can show them. One request either way.
      url: `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}${sharp ? '{r}' : ''}.png?key=${encodeURIComponent(cartoKey)}`,
      attribution: `${OSM_ATTRIBUTION}, &copy; <a href="https://carto.com/attribution/" target="_blank">CARTO</a>`,
      tileSize: 256,
      zoomOffset: 0,
      // It answers 403 to anything closer.
      maxNativeZoom: 18,
      // CARTO's own dark style has nearly black street names.
      recolourInDark: true,
    });
  }
  if (maptilerKey) {
    sources.push({
      // MapTiler counts each 512 px image as 4 requests, the same as the four 256 px ones it replaces.
      url: `https://api.maptiler.com/maps/${dark ? 'streets-v2-dark' : 'streets-v2'}/{z}/{x}/{y}.png?key=${encodeURIComponent(maptilerKey)}`,
      attribution: `<a href="https://www.maptiler.com/copyright/" target="_blank">&copy; MapTiler</a> ${OSM_ATTRIBUTION}`,
      tileSize: 512,
      zoomOffset: -1,
      maxNativeZoom: CLOSEST_ZOOM,
      recolourInDark: false,
    });
  }
  if (!sources.length) {
    sources.push({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: OSM_ATTRIBUTION,
      tileSize: 256,
      zoomOffset: 0,
      maxNativeZoom: CLOSEST_ZOOM,
      recolourInDark: true,
    });
  }
  return sources;
}

/**
 * Images for the wider maps underneath (components/WiderMap.tsx), which are only seen for a moment. Standard
 * ones are enough, without names, which would be huge and cut off. Only CARTO's allowance is large enough.
 */
export const widerUrl = (): string | undefined =>
  import.meta.env.VITE_CARTO_KEY?.trim() ? tileSources(false, false)[0].url.replace('/voyager/', '/voyager_nolabels/') : undefined;

/** Not when someone has asked to save data. */
export const canPrefetch = (): boolean => !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
