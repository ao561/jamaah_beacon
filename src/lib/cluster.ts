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

// Pins are wide, worded labels, so they collide sideways long before they do up and down.
const REACH_X = 96;
const REACH_Y = 36;
/** From here in, individual pins are always shown, so every beacon can be reached. */
export const NO_CLUSTER_ZOOM = 17;

/** How far past the screen's edges to draw pins, as a share of its size, so they're there while dragging. */
export const DRAW_AHEAD = 0.5;

/** Splits points into groups to draw as one marker, and the rest to draw as pins. */
export function cluster<T extends Point>(points: T[], zoom: number): { groups: Cluster<T>[]; singles: T[] } {
  if (zoom >= NO_CLUSTER_ZOOM) return { groups: [], singles: points };

  // Each point joins the first group within reach, looking only at neighbouring grid cells.
  const cells = new Map<string, Cluster<T>[]>();
  const all: Cluster<T>[] = [];
  // A fixed order, so the same beacons always group the same way.
  for (const point of [...points].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const cx = Math.floor(point.x / REACH_X);
    const cy = Math.floor(point.y / REACH_Y);
    let found: Cluster<T> | undefined;
    for (let dx = -1; dx <= 1 && !found; dx++) {
      for (let dy = -1; dy <= 1 && !found; dy++) {
        found = cells
          .get(`${cx + dx},${cy + dy}`)
          ?.find(({ items: [first] }) => Math.abs(first.x - point.x) <= REACH_X && Math.abs(first.y - point.y) <= REACH_Y);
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
    groups: all.filter((g) => g.items.length > 1),
    singles: all.filter((g) => g.items.length === 1).flatMap((g) => g.items),
  };
}
