import { distanceMeters } from './geo';
import type { Coords, Prayer } from './types';

// What counts as "nearby": a walk away, widening only when little is on.

export const RADII_KM = [2, 5, 10, 25] as const;
/** Enough to choose from without looking further. */
const ENOUGH = 3;

export const WIDEST_KM = RADII_KM[RADII_KM.length - 1];

export interface Nearby<T> {
  beacons: T[];
  radiusKm: number;
}

export function nearby<T extends Pick<Prayer, 'latitude' | 'longitude'>>(beacons: T[], from: Coords, fixedKm: number | null = null): Nearby<T> {
  const measured = beacons.map((beacon) => ({ beacon, km: distanceMeters(from, [beacon.latitude, beacon.longitude]) / 1000 }));
  const count = (radius: number) => measured.filter((m) => m.km <= radius).length;
  const total = count(WIDEST_KM);
  // The smallest circle with enough in it, or with everything there is.
  const radiusKm = fixedKm ?? RADII_KM.find((radius) => count(radius) >= Math.min(ENOUGH, total)) ?? WIDEST_KM;
  return {
    beacons: measured.filter((m) => m.km <= radiusKm).map((m) => m.beacon),
    radiusKm: fixedKm === null && total === 0 ? WIDEST_KM : radiusKm,
  };
}

/** Where "nearby" is measured from: the person (or the place they searched for), unless they've moved the map to somewhere else. */
export function nearbyOrigin(anchor: Coords | null, mapCentre: Coords): { from: Coords; elsewhere: boolean } {
  if (anchor && distanceMeters(anchor, mapCentre) <= WIDEST_KM * 1000) return { from: anchor, elsewhere: false };
  return { from: mapCentre, elsewhere: anchor !== null };
}
