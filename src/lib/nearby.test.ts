import { describe, expect, it } from 'vitest';
import { nearby, nearbyOrigin } from './nearby';
import type { Coords } from './types';

const HERE: Coords = [51.5, -0.12];
/** A beacon this many km due north. */
const at = (km: number) => ({ latitude: HERE[0] + km / 111.19, longitude: HERE[1] });

describe('nearby', () => {
  it('sticks to a walkable distance when there is enough on', () => {
    expect(nearby([at(0.5), at(1), at(1.9), at(4), at(20)], HERE)).toMatchObject({ radiusKm: 2, beacons: { length: 3 } });
  });

  it('widens when little is on', () => {
    expect(nearby([at(0.5), at(4), at(4.5), at(9)], HERE)).toMatchObject({ radiusKm: 5, beacons: { length: 3 } });
  });

  it('goes no wider than it has to when there are only a few', () => {
    expect(nearby([at(1), at(8)], HERE)).toMatchObject({ radiusKm: 10, beacons: { length: 2 } });
  });

  it('keeps to a distance that was chosen', () => {
    expect(nearby([at(0.5), at(4), at(9)], HERE, 5)).toMatchObject({ radiusKm: 5, beacons: { length: 2 } });
    expect(nearby([at(9)], HERE, 5)).toEqual({ radiusKm: 5, beacons: [] });
  });

  it('never includes another city', () => {
    expect(nearby([at(60), at(300)], HERE)).toEqual({ radiusKm: 25, beacons: [] });
  });
});

describe('nearbyOrigin', () => {
  it('measures from the person, unless they are looking somewhere else', () => {
    expect(nearbyOrigin(HERE, [51.55, -0.1])).toEqual({ from: HERE, elsewhere: false });
    expect(nearbyOrigin(HERE, [48.85, 2.35])).toEqual({ from: [48.85, 2.35], elsewhere: true });
    expect(nearbyOrigin(null, HERE)).toEqual({ from: HERE, elsewhere: false });
  });
});
