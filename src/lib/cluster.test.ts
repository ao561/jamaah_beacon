import { describe, expect, it } from 'vitest';
import { cluster, NO_CLUSTER_ZOOM } from './cluster';

const spot = (n: number, x: number, y = 0) => Array.from({ length: n }, (_, i) => ({ id: `${x}-${i}`, x: x + i, y }));
const ids = (points: { id: string }[]) => points.map((p) => p.id).sort();

describe('cluster', () => {
  it('groups overlapping pins when zoomed out', () => {
    const points = [...spot(2, 0), ...spot(3, 200), ...spot(1, 400)];
    const { groups, singles } = cluster(points, 10);
    expect(groups.map((g) => g.items.length).sort()).toEqual([2, 3]);
    expect(ids(singles)).toEqual(['400-0']);
  });

  it('groups labels that would overlap sideways, but not ones stacked clear of each other', () => {
    const at = (id: string, x: number, y: number) => ({ id, x, y });
    expect(cluster([at('a', 0, 0), at('b', 80, 10)], 15).groups).toHaveLength(1);
    expect(cluster([at('a', 0, 0), at('b', 10, 60)], 15).singles).toHaveLength(2);
  });

  it('shows every pin once zoomed right in, so none are out of reach', () => {
    expect(cluster(spot(50, 0), NO_CLUSTER_ZOOM)).toMatchObject({ groups: [], singles: { length: 50 } });
  });

  it('never loses or repeats a pin, and groups the same way in any order', () => {
    const points = Array.from({ length: 300 }, (_, i) => ({ id: String(i), x: (i * 37) % 900, y: (i * 91) % 700 }));
    const once = cluster(points, 12);
    expect(ids([...once.groups.flatMap((g) => g.items), ...once.singles])).toEqual(ids(points));
    expect(cluster([...points].reverse(), 12).groups.map((g) => g.key)).toEqual(once.groups.map((g) => g.key));
  });
});
