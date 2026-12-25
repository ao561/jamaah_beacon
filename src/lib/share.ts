import { SALAH_LABELS, startLabel } from './config';
import { formatWhen } from './time';
import type { Prayer } from './types';
import { BEACON_PARAM, REPORTS_PARAM, SERIES_PARAM } from './url';

type Linked = Pick<Prayer, 'id' | 'regular_id' | 'repeat_days'>;

/** The app's address, with whatever else is in it, pointing at this beacon or at none. */
export function beaconUrl(beacon: Linked | null): string {
  const url = new URL(window.location.href);
  for (const name of [BEACON_PARAM, SERIES_PARAM, REPORTS_PARAM]) url.searchParams.delete(name);
  if (beacon) url.searchParams.set(BEACON_PARAM, beacon.id);
  if (beacon?.regular_id && beacon.repeat_days?.length) url.searchParams.set(SERIES_PARAM, beacon.regular_id);
  return url.toString();
}

/** Keeps the address bar pointing at the open beacon, so it can be copied as-is. */
export const syncBeaconUrl = (beacon: Linked | null) => window.history.replaceState(null, '', beaconUrl(beacon));

/** Opens the native share sheet, falling back to copying the link. */
export async function shareBeacon(beacon: Prayer): Promise<'shared' | 'copied' | 'dismissed'> {
  const url = beaconUrl(beacon);
  const text = `${SALAH_LABELS[beacon.salah_name]} jama'ah at ${beacon.location_name}, ${startLabel(beacon.salah_name).toLowerCase()} ${formatWhen(beacon.iqamah_time)}.`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "Jama'ah Beacon", text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'dismissed';
      // Otherwise (e.g. not allowed in this context) fall through to copying.
    }
  }
  await navigator.clipboard.writeText(`${text} ${url}`);
  return 'copied';
}
