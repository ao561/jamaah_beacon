import { fetchActive, type ActiveBeacons } from './active';
import { rpc, UPLOAD_TIMEOUT_MS } from './api';
import type { Area } from './area';
import { createDemoApi } from './demo';
import type { ReportReason } from './reports';
import type { NewPrayer, Prayer, PrayerChanges } from './types';

export interface ChangeHandlers {
  onUpsert: (row: Prayer) => void;
  onDelete: (id: string) => void;
  /** True on every (re)connect, when events may have been missed; false when updates stop arriving. */
  onLive: (live: boolean) => void;
}

export interface BeaconApi {
  /** Current beacons in the area, plus the one with id `also` wherever it is. */
  fetchActive(area: Area, also: string | null): Promise<ActiveBeacons>;
  create(input: NewPrayer): Promise<{ prayer: Prayer; hostToken: string }>;
  /** Creates today's beacon and a weekly template that repeats it on `days` (0 = Sunday). */
  createRegular(
    input: NewPrayer,
    days: number[],
    timeZone: string,
  ): Promise<{ prayer: Prayer; hostToken: string; regularId: string }>;
  // Host/attendee tokens are null when acting through a signed-in account instead of this device.
  /** Host-only; returns the updated beacon. */
  update(id: string, token: string | null, changes: PrayerChanges): Promise<Prayer>;
  /** Host-only; the same for this day of a regular prayer and every one after. Returns this day's. */
  updateRegular(id: string, token: string | null, changes: PrayerChanges): Promise<Prayer>;
  /** Host-only; stops future days of a regular prayer. */
  stopRegular(regularId: string, token: string | null): Promise<boolean>;
  /** Returns null if the beacon has ended. Token is null if this account had already joined. */
  join(id: string): Promise<{ count: number; token: string | null } | null>;
  /** Returns the new count, or null if the token was not accepted. */
  leave(id: string, token: string | null): Promise<number | null>;
  /** Returns whether the beacon was deleted. */
  cancel(id: string, token: string | null): Promise<boolean>;
  /** Returns whether this report pushed the beacon over the hide threshold. */
  report(id: string, deviceId: string, reason: ReportReason): Promise<boolean>;
  /** Host-only; a base64 JPEG/WebP, or null to remove it. For later days of a regular prayer too, unless `thisDayOnly`. */
  setPhoto(id: string, token: string | null, imageBase64: string | null, thisDayOnly: boolean): Promise<void>;
  /** A data: URL, or null if there's no (visible) photo. */
  getPhoto(id: string): Promise<string | null>;
  /** Anonymous usage counter. Never throws. */
  track(event: TrackedEvent): void;
  /** Live changes in the area; returns an unsubscribe function. */
  subscribe(area: Area, handlers: ChangeHandlers): () => void;
}

export type TrackedEvent = 'app_open' | 'beacon_view' | 'share' | 'list_open';

const supabaseApi: BeaconApi = {
  fetchActive,

  async create(input) {
    const { prayer, host_token } = await rpc<{ prayer: Prayer; host_token: string }>('create_prayer', { beacon: input });
    return { prayer, hostToken: host_token };
  },

  async createRegular(input, days, timeZone) {
    const { prayer, host_token, regular_id } = await rpc<{ prayer: Prayer; host_token: string; regular_id: string }>(
      'create_regular_prayer',
      { beacon: input, days, tz: timeZone },
    );
    return { prayer, hostToken: host_token, regularId: regular_id };
  },

  update: (id, token, changes) => rpc<Prayer>('update_prayer', { prayer_id: id, token, changes }),

  updateRegular: (id, token, changes) => rpc<Prayer>('update_regular_prayer', { prayer_id: id, token, changes }),

  stopRegular: async (regularId, token) =>
    (await rpc<boolean | null>('stop_regular_prayer', { regular_id: regularId, token })) === true,

  async join(id) {
    const joined = await rpc<{ attendee_count: number; token: string | null } | null>('join_prayer', { prayer_id: id });
    return joined && { count: joined.attendee_count, token: joined.token };
  },

  leave: (id, token) => rpc<number | null>('leave_prayer', { prayer_id: id, token }),

  cancel: async (id, token) => (await rpc<boolean | null>('cancel_prayer', { prayer_id: id, token })) === true,

  report: async (id, deviceId, reason) =>
    (await rpc<boolean | null>('report_prayer', { prayer_id: id, device_id: deviceId, reason })) === true,

  setPhoto: (id, token, imageBase64, thisDayOnly) =>
    rpc<void>(
      'set_prayer_photo',
      { prayer_id: id, token, image_base64: imageBase64, ...(thisDayOnly ? { every_day: false } : {}) },
      UPLOAD_TIMEOUT_MS,
    ),

  getPhoto: (id) => rpc<string | null>('get_prayer_photo', { prayer_id: id }),

  track(event) {
    rpc('track_event', { event }).catch((err) => console.warn('track failed', err?.message));
  },

  subscribe(area, handlers) {
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    import('./realtime').then(
      ({ subscribeTo }) => {
        if (!cancelled) unsubscribe = subscribeTo(area, handlers);
      },
      // The regular refresh still keeps things up to date without it.
      () => handlers.onLive(false),
    );
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  },
};

// Written out rather than using `hasBackend` so that builds with a back end drop the demo data.
export const isDemoMode = !import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY;
export const beaconApi: BeaconApi = isDemoMode ? createDemoApi() : supabaseApi;
