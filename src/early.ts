// Built as its own small file that runs before the rest of the app has downloaded (see
// vite.config.ts), so the first beacons are already on their way by the time there's a map.

import { fetchActive, type ActiveBeacons } from './lib/active';
import { areaFor } from './lib/area';
import { FALLBACK_CENTER } from './lib/config';
import { hasBackend } from './lib/env';
import { getLastView } from './lib/lastSeen';
import { beaconIdFromUrl } from './lib/url';

/** Where the map was last time, or null on a first visit. */
export const lastView = getLastView();
export const startView = lastView ?? { centre: FALLBACK_CENTER, zoom: 15 };
export const startArea = areaFor(startView.centre);

let first: Promise<ActiveBeacons> | null = hasBackend ? fetchActive(startArea, beaconIdFromUrl()) : null;
// Whoever takes it handles the error; this only stops an "unhandled rejection" before then.
first?.catch(() => {});

/** The request already under way for `startArea`. Only once: later refreshes need fresh data. */
export function takeFirstFetch(): Promise<ActiveBeacons> | null {
  const taken = first;
  first = null;
  return taken;
}
