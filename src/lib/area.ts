import type { Coords } from './types';

// The part of the world whose beacons are loaded. It's always much bigger than the screen and
// snapped to a coarse grid, for two reasons: panning around a city doesn't refetch, and the
// server only learns roughly where someone is looking, never their position.

export interface Area {
  south: number;
  north: number;
  /** -180 to 180. */
  west: number;
  /** Degrees of longitude covered, eastwards from `west`. 360 is the whole way round. */
  width: number;
}

/** The map's edges. Longitudes can run past ±180, because the map wraps. */
export interface Bounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

const GRID_DEG = 0.5;
const KM_PER_DEG = 111;
/** Loaded around the centre of the map, however far it's zoomed in. */
const LOAD_RADIUS_KM = 50;
/** Must be loaded around the centre, or it's time to fetch again: covers the widest "nearby". */
const NEED_RADIUS_KM = 25;

const mod = (n: number, m: number) => ((n % m) + m) % m;
const wrapLng = (lng: number) => mod(lng + 180, 360) - 180;

function around([lat, lng]: Coords, bounds: Bounds | null, radiusKm: number): Bounds {
  const dLat = radiusKm / KM_PER_DEG;
  // Degrees of longitude shrink towards the poles.
  const dLng = Math.min(180, dLat / Math.max(0.001, Math.cos((lat * Math.PI) / 180)));
  return {
    south: Math.min(lat - dLat, bounds?.south ?? lat),
    north: Math.max(lat + dLat, bounds?.north ?? lat),
    west: Math.min(lng - dLng, bounds?.west ?? lng),
    east: Math.max(lng + dLng, bounds?.east ?? lng),
  };
}

/** The area to load for a map centred on `centre` and showing `bounds`. */
export function areaFor(centre: Coords, bounds: Bounds | null = null): Area {
  const b = around(centre, bounds, LOAD_RADIUS_KM);
  const down = (n: number) => Math.floor(n / GRID_DEG) * GRID_DEG;
  const up = (n: number) => Math.ceil(n / GRID_DEG) * GRID_DEG;
  const west = down(b.west);
  const width = Math.min(360, up(b.east) - west);
  return {
    south: Math.max(-90, down(b.south)),
    north: Math.min(90, up(b.north)),
    west: width === 360 ? -180 : wrapLng(west),
    width,
  };
}

function covers(area: Area, b: Bounds): boolean {
  if (area.south > Math.max(-90, b.south) || area.north < Math.min(90, b.north)) return false;
  return area.width === 360 || mod(b.west - area.west, 360) + (b.east - b.west) <= area.width;
}

export const inArea = (area: Area, [lat, lng]: Coords) => covers(area, { south: lat, north: lat, west: lng, east: lng });

/** `current` for as long as it covers the view, so its identity only changes when there's a reason to refetch. */
export function nextArea(current: Area, centre: Coords, bounds: Bounds): Area {
  const next = areaFor(centre, bounds);
  // Zoomed back in after looking at a whole country: stop following all of it.
  const oversized = current.width > next.width * 3 && current.north - current.south > (next.north - next.south) * 3;
  return covers(current, around(centre, bounds, NEED_RADIUS_KM)) && !oversized ? current : next;
}

/** As a condition for the REST API, e.g. "and(latitude.gte.51,…)". */
export function areaCondition({ south, north, west, width }: Area): string {
  const parts = [`latitude.gte.${south}`, `latitude.lte.${north}`];
  const east = west + width;
  if (width < 360) {
    if (east <= 180) parts.push(`longitude.gte.${west}`, `longitude.lte.${east}`);
    else parts.push(`or(longitude.gte.${west},longitude.lte.${east - 360})`);
  }
  return `and(${parts.join(',')})`;
}

/** As a filter for live updates, which can't express "or": areas across the date line only match on latitude. */
export function areaFilter({ south, north, west, width }: Area): string {
  const parts = [`latitude=gte.${south}`, `latitude=lte.${north}`];
  const east = west + width;
  if (width < 360 && east <= 180) parts.push(`longitude=gte.${west}`, `longitude=lte.${east}`);
  return parts.join(',');
}
