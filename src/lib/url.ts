export const BEACON_PARAM = 'b';

/** The beacon id in the page URL, if the app was opened from a shared link. */
export function beaconIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get(BEACON_PARAM);
}
