import type { Coords, SalahName } from './types';

/** Used when geolocation is denied or unavailable (central London). */
export const FALLBACK_CENTER: Coords = [51.5074, -0.1278];

/** Where the details put their main button on phones, so it's always in reach (see App.tsx). */
export const ACTIONS_ID = 'actions';

/** Fetch window, relative to now. Must stay inside the RLS insert/select windows in the migration. */
export const LOOKBACK_MINUTES = 45;
export const LOOKAHEAD_MINUTES = 24 * 60;
/** The app opens on what starts within this long; the rest is under "Later". */
export const SOON_MINUTES = 2 * 60;

/** Markers disappear locally this long after the start time. Jumu'ah runs longer (khutbah + salah). */
export const HIDE_AFTER_MINUTES = 10;
export const JUMUAH_HIDE_AFTER_MINUTES = 40;

/** How often to refetch while live updates aren't arriving, and (as a backup) while they are. */
export const REFRESH_INTERVAL_MS = 60_000;
export const LIVE_REFRESH_INTERVAL_MS = 5 * 60_000;

export const IQAMAH_OFFSETS = [5, 10, 15, 20] as const;

export const SALAH_LABELS: Record<SalahName, string> = {
  Fajr: 'Fajr',
  Dhuhr: 'Dhuhr',
  Jumuah: "Jumu'ah",
  Asr: 'Asr',
  Maghrib: 'Maghrib',
  Isha: 'Isha',
};

/** What the start time means: the khutbah for Jumu'ah, the iqamah otherwise. */
export const startLabel = (salah: SalahName) => (salah === 'Jumuah' ? 'Khutbah' : 'Iqamah');
