// Permanent mosques, from OpenStreetMap. The list ships with the app (scripts/mosques.mjs makes
// it), so it works offline and nobody learns which ones are looked at.

import data from '../data/mosques.json';
import { distanceMeters } from './geo';
import type { Coords } from './types';

export interface Mosque {
  /** OpenStreetMap's: n, w or r (node, way or relation), then a number. */
  id: string;
  coords: Coords;
  /** "Mosque" when OpenStreetMap has no name for it. */
  name: string;
  address: string | null;
  website: string | null;
  /** The page with its own jama'ah times. */
  times: string | null;
  phone: string | null;
  women: 'yes' | 'no' | 'limited' | null;
}

type Row = [id: string, lat: number, lng: number, ...rest: (string | null)[]];

export const MOSQUES: Mosque[] = (data.mosques as Row[]).map(([id, lat, lng, name, address, website, times, phone, women]) => ({
  id,
  coords: [lat, lng],
  name: name ?? 'Mosque',
  address: address ?? null,
  website: website ?? null,
  times: times ?? null,
  phone: phone ?? null,
  women: (women as Mosque['women']) ?? null,
}));

/** When the list was last refreshed: "2026-12-24". */
export const MOSQUES_UPDATED = data.updated;

/** Further than this isn't "closest" in any useful sense. */
const FURTHEST_M = 25_000;

export function closestMosques(from: Coords, count: number, mosques = MOSQUES): { mosque: Mosque; metres: number }[] {
  return mosques
    .map((mosque) => ({ mosque, metres: distanceMeters(from, mosque.coords) }))
    .filter(({ metres }) => metres <= FURTHEST_M)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, count);
}

const TYPES: Record<string, string> = { n: 'node', w: 'way', r: 'relation' };

/** Its page on OpenStreetMap, where anyone can correct it. */
export const osmUrl = (id: string) => `https://www.openstreetmap.org/${TYPES[id[0]]}/${id.slice(1)}`;

/** Leaves out any that would sit on one that's already drawn. Positions are in pixels. */
export function thin<T extends { x: number; y: number }>(points: T[], reach: number): T[] {
  const cells = new Map<string, T[]>();
  return points.filter((p) => {
    const [cx, cy] = [Math.floor(p.x / reach), Math.floor(p.y / reach)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (cells.get(`${cx + dx},${cy + dy}`)?.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < reach)) return false;
      }
    }
    const key = `${cx},${cy}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
    return true;
  });
}
