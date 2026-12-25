export const BEACON_PARAM = 'b';
/** Opened from a notification about a report. */
export const REPORTS_PARAM = 'reports';

export const reportsInUrl = () => new URLSearchParams(window.location.search).has(REPORTS_PARAM);

/** The beacon id in the page URL, if the app was opened from a shared link. */
export function beaconIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get(BEACON_PARAM);
}
