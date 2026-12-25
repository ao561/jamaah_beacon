export const BEACON_PARAM = 'b';
/** The series, in links to a regular jama'ah: they still work once that day's is over. */
export const SERIES_PARAM = 's';
/** Opened from a notification about a report. */
export const REPORTS_PARAM = 'reports';

export const reportsInUrl = () => new URLSearchParams(window.location.search).has(REPORTS_PARAM);

/** The beacon id in the page URL, if the app was opened from a shared link. */
const param = (name: string) => new URLSearchParams(window.location.search).get(name);

export const beaconIdFromUrl = () => param(BEACON_PARAM);
export const seriesIdFromUrl = () => param(SERIES_PARAM);
