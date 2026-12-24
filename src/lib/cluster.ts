// Groups pins that would sit on top of each other into one numbered marker.

export interface Point {
  id: string;
  /** Position in pixels at the current zoom, measured from a fixed origin so panning doesn't regroup. */
  x: number;
  y: number;
}

export interface Cluster<T extends Point> {
  key: string;
  items: T[];
}

const RADIUS_PX = 48;
/** From here in, individual pins are always shown, so every beacon can be reached. */
export const NO_CLUSTER_ZOOM = 17;
/** Zoomed in to street level, a few overlapping pins say more than a number does. */
const STREET_ZOOM = 14;
const CROWD_AT_STREET_ZOOM = 6;

/** Splits points into groups to draw as one marker, and the rest to draw as pins. */
export function cluster<T extends Point>(points: T[], zoom: number): { groups: Cluster<T>[]; singles: T[] } {
  if (zoom >= NO_CLUSTER_ZOOM) return { groups: [], singles: points };
  const minSize = zoom >= STREET_ZOOM ? CROWD_AT_STREET_ZOOM : 2;

  // Each point joins the first group within reach, looking only at neighbouring grid cells.
  const cells = new Map<string, Cluster<T>[]>();
  const all: Cluster<T>[] = [];
  // A fixed order, so the same beacons always group the same way.
  for (const point of [...points].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const cx = Math.floor(point.x / RADIUS_PX);
    const cy = Math.floor(point.y / RADIUS_PX);
    let found: Cluster<T> | undefined;
    for (let dx = -1; dx <= 1 && !found; dx++) {
      for (let dy = -1; dy <= 1 && !found; dy++) {
        found = cells
          .get(`${cx + dx},${cy + dy}`)
          ?.find(({ items: [first] }) => Math.hypot(first.x - point.x, first.y - point.y) <= RADIUS_PX);
      }
    }
    if (found) {
      found.items.push(point);
    } else {
      const group = { key: point.id, items: [point] };
      all.push(group);
      cells.set(`${cx},${cy}`, [...(cells.get(`${cx},${cy}`) ?? []), group]);
    }
  }
  return {
    groups: all.filter((g) => g.items.length >= minSize),
    singles: all.filter((g) => g.items.length < minSize).flatMap((g) => g.items),
  };
}
