import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { takeFirstFetch } from '../early';
import { isInActiveWindow } from '../lib/active';
import { inArea, type Area } from '../lib/area';
import { beaconApi } from '../lib/beacons';
import { LIVE_REFRESH_INTERVAL_MS, REFRESH_INTERVAL_MS } from '../lib/config';
import { whenIdle } from '../lib/idle';
import { getSnapshot, saveSnapshot } from '../lib/lastSeen';
import {
  getMemberships,
  getRegularHosts,
  membershipFor,
  updateMemberships,
  updateRegularHosts,
  type Membership,
  type Memberships,
  type RegularHosts,
} from '../lib/memberships';
import { getMyMemberships } from '../lib/account';
import { addReported, getDeviceId, getReported, type ReportReason } from '../lib/reports';
import { dayName, getStatus } from '../lib/time';
import type { Beacon, NewPrayer, Prayer, PrayerChanges } from '../lib/types';

/** Whether what's shown is up to date: still being fetched, fresh, or the last attempt failed. */
export type LoadState = 'loading' | 'ready' | 'error';

const RETRY_MS = 15_000;
/** Stop listening for live updates this long after the app is put in the background. */
const BACKGROUND_MS = 60_000;
const SAVE_DELAY_MS = 1000;

const PENDING_PREFIX = 'pending-';

export const isPendingId = (id: string) => id.startsWith(PENDING_PREFIX);

/** 'gone': it disappeared while we weren't listening, so we can't tell why. */
export type RemovalReason = 'cancelled' | 'hidden' | 'gone';

export interface Repeat {
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  timeZone: string;
}

type ServerRoles = Record<string, 'host' | 'attendee'>;

interface Options {
  /** The part of the world to load and follow. */
  area: Area;
  /** Loaded and kept wherever it is, e.g. the beacon that's open or came from a shared link. */
  keepId?: string | null;
  /** The signed-in user, if any: their hosted/joined beacons are then recognised on any device. */
  userId?: string | null;
  /** A beacon disappeared because it was cancelled (possibly by this device) or hidden after reports. */
  onRemoteRemoval?: (beacon: Beacon, reason: RemovalReason) => void;
  /** A beacon's time or place changed (possibly by this device). */
  onRemoteChange?: (before: Beacon, after: Prayer) => void;
}

const hasMoved = (before: Prayer, after: Prayer) =>
  before.iqamah_time !== after.iqamah_time || before.latitude !== after.latitude || before.longitude !== after.longitude;

/** Whether to hold a live connection: once the first screen is up, and not while in the background. */
function useListening(): boolean {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onVisibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') setListening(true);
      else timer = setTimeout(() => setListening(false), BACKGROUND_MS);
    };
    whenIdle(onVisibility);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return listening;
}

export function useBeacons({ area, keepId = null, userId = null, onRemoteRemoval, onRemoteChange }: Options) {
  // Start from what was on screen last time, so there's something to see before (or without) a connection.
  const [snapshot] = useState(getSnapshot);
  const [allBeacons, setBeacons] = useState<Beacon[]>(snapshot?.beacons ?? []);
  /** When the beacons were last known to be right, or null if they never have been. */
  const [updatedAt, setUpdatedAt] = useState<number | null>(snapshot?.at ?? null);
  const [truncated, setTruncated] = useState(false);
  const [live, setLive] = useState(false);
  const [reported, setReported] = useState<Set<string>>(getReported);
  // Reporting hides a beacon for this device immediately.
  const beacons = useMemo(() => allBeacons.filter((b) => !reported.has(b.id)), [allBeacons, reported]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [memberships, setMembershipsState] = useState<Memberships>(getMemberships);
  const [regularHosts, setRegularHostsState] = useState<RegularHosts>(getRegularHosts);
  const [serverRoles, setServerRoles] = useState<ServerRoles>({});
  // Read through a ref so the stable callbacks below see sign-ins and sign-outs.
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const serverRolesRef = useRef(serverRoles);
  serverRolesRef.current = serverRoles;

  const refreshServerRoles = useCallback(async () => {
    if (!userId) return setServerRoles({});
    try {
      setServerRoles(await getMyMemberships());
    } catch (err) {
      console.error('Failed to load account memberships', err);
    }
  }, [userId]);

  useEffect(() => {
    void refreshServerRoles();
  }, [refreshServerRoles]);

  const refreshServerRolesRef = useRef(refreshServerRoles);
  refreshServerRolesRef.current = refreshServerRoles;

  /** Device membership first (it has the token), then the account's role on the server. */
  const resolveRole = (beacon: Beacon | undefined, id: string): Membership | undefined => {
    const local = beacon ? membershipFor(beacon) : getMemberships()[id];
    if (local) return local;
    const role = serverRolesRef.current[id];
    return role ? { role, token: null, viaAccount: true } : undefined;
  };

  const beaconsRef = useRef(beacons);
  beaconsRef.current = beacons;
  const onRemoteRemovalRef = useRef(onRemoteRemoval);
  onRemoteRemovalRef.current = onRemoteRemoval;
  const onRemoteChangeRef = useRef(onRemoteChange);
  onRemoteChangeRef.current = onRemoteChange;

  const editMemberships = useCallback(
    (update: (m: Memberships) => void) => setMembershipsState(updateMemberships(update)),
    [],
  );

  const setCount = useCallback(
    (id: string, count: number) => setBeacons((prev) => prev.map((b) => (b.id === id ? { ...b, attendee_count: count } : b))),
    [],
  );

  const areaRef = useRef(area);
  areaRef.current = area;
  const keepIdRef = useRef(keepId);
  keepIdRef.current = keepId;
  const requests = useRef({ started: 0, answered: 0, pending: 0 });

  const refresh = useCallback(async () => {
    const count = requests.current;
    const request = ++count.started;
    const wanted = areaRef.current;
    // Out of date: the map has moved on, or a later request was answered first.
    const outdated = () => wanted !== areaRef.current || request < count.answered;
    const known = beaconsRef.current;
    count.pending++;
    try {
      const { rows, truncated: more } = await (takeFirstFetch() ?? beaconApi.fetchActive(wanted, keepIdRef.current));
      if (outdated()) return;
      count.answered = request;

      // Tell people about anything that changed while the app was offline or in the background.
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const before of known) {
        const after = byId.get(before.id);
        if (after) {
          if (hasMoved(before, after)) onRemoteChangeRef.current?.(before, after);
        } else if (
          !more &&
          !before.pending &&
          getStatus(before, Date.now()) !== 'ended' &&
          inArea(wanted, [before.latitude, before.longitude]) &&
          beaconsRef.current.some((b) => b.id === before.id)
        ) {
          onRemoteRemovalRef.current?.(before, 'gone');
        }
      }

      const knownIds = new Set(known.map((b) => b.id));
      setBeacons((prev) => {
        const shown = new Set(prev.map((b) => b.id));
        return [
          // Not ones that were removed while this was on its way,
          ...rows.filter((row) => shown.has(row.id) || !knownIds.has(row.id)),
          // and keep ones added meanwhile, including those the server hasn't confirmed yet.
          ...prev.filter((b) => b.pending || (!knownIds.has(b.id) && !byId.has(b.id))),
        ];
      });
      setTruncated(more);
      setUpdatedAt(Date.now());
      setLoadState('ready');
      // The account may have hosted or joined something on another device meanwhile.
      void refreshServerRolesRef.current();
    } catch (err) {
      if (outdated()) return;
      console.error('Failed to fetch beacons', err);
      // What's already shown stays, marked with when it was last right.
      setLoadState('error');
    } finally {
      count.pending--;
    }
  }, []);

  // A new area, including the first one.
  useEffect(() => {
    setLoadState('loading');
    void refresh();
  }, [area, refresh]);

  // Backup for missed live updates: rarely while they're arriving, more often while they aren't,
  // and soon after a failure. Never while the app is in the background.
  useEffect(() => {
    const every = loadState === 'error' ? RETRY_MS : live ? LIVE_REFRESH_INTERVAL_MS : REFRESH_INTERVAL_MS;
    const id = setInterval(() => {
      const due = document.visibilityState === 'visible' && navigator.onLine;
      if (due && requests.current.pending === 0) void refresh();
    }, every);
    return () => clearInterval(id);
  }, [loadState, live, refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setMembershipsState(getMemberships());
      setRegularHostsState(getRegularHosts());
      void refreshServerRolesRef.current();
      void refresh();
    };
    const onOnline = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh]);

  const listening = useListening();
  useEffect(() => {
    if (!listening) return;
    const remove = (id: string, reason: RemovalReason) => {
      const gone = beaconsRef.current.find((b) => b.id === id);
      if (!gone) return;
      setBeacons((prev) => prev.filter((b) => b.id !== id));
      onRemoteRemovalRef.current?.(gone, reason);
    };

    const unsubscribe = beaconApi.subscribe(area, {
      onUpsert: (row) => {
        if (row.hidden_at) return remove(row.id, 'hidden');
        const before = beaconsRef.current.find((b) => b.id === row.id);
        // A new beacon might be this account's, hosted from another device.
        if (!before) void refreshServerRolesRef.current();
        if (before && hasMoved(before, row)) onRemoteChangeRef.current?.(before, row);
        setBeacons((prev) => {
          const index = prev.findIndex((b) => b.id === row.id);
          if (index === -1) return isInActiveWindow(row.iqamah_time) ? [...prev, row] : prev;
          const next = prev.slice();
          next[index] = row;
          return next;
        });
      },
      onDelete: (id) => remove(id, 'cancelled'),
      onLive: (now) => {
        setLive(now);
        if (now) void refresh();
      },
    });
    return () => {
      setLive(false);
      unsubscribe();
    };
  }, [area, listening, refresh]);

  // Remember what's on screen for next time.
  useEffect(() => {
    if (updatedAt === null || loadState !== 'ready') return;
    const id = setTimeout(() => saveSnapshot({ at: updatedAt, beacons: allBeacons.filter((b) => !b.pending) }), SAVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [allBeacons, updatedAt, loadState]);

  /** Shows a beacon that was found some other way, e.g. in the account's list, before its area has loaded. */
  const addBeacon = useCallback(
    (row: Prayer) => setBeacons((prev) => (prev.some((b) => b.id === row.id) ? prev : [...prev, row])),
    [],
  );

  /** Optimistically shows the pin, then swaps in the server row (or removes it on failure). */
  const createBeacon = useCallback(
    async (input: NewPrayer, repeat?: Repeat): Promise<Prayer> => {
      const tempId = `${PENDING_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const temp: Beacon = { ...input, id: tempId, attendee_count: 1, created_at: new Date().toISOString(), pending: true };
      setBeacons((prev) => [...prev, temp]);
      try {
        const { prayer, hostToken, regularId } = repeat
          ? await beaconApi.createRegular(input, repeat.days, repeat.timeZone)
          : { ...(await beaconApi.create(input)), regularId: null };
        // The realtime insert may already have added the real row.
        setBeacons((prev) => [...prev.filter((b) => b.id !== tempId && b.id !== prayer.id), prayer]);
        editMemberships((m) => {
          m[prayer.id] = { role: 'host', token: hostToken, at: Date.now() };
        });
        if (userIdRef.current) setServerRoles((r) => ({ ...r, [prayer.id]: 'host' }));
        if (regularId) {
          setRegularHostsState(
            updateRegularHosts((h) => {
              h[regularId] = hostToken;
            }),
          );
        }
        return prayer;
      } catch (err) {
        setBeacons((prev) => prev.filter((b) => b.id !== tempId));
        throw err;
      }
    },
    [editMemberships],
  );

  /** Not optimistic: nobody should set off believing they're counted when the request never arrived. */
  const joining = useRef(new Set<string>());
  const joinBeacon = useCallback(
    async (id: string): Promise<void> => {
      // localStorage is the source of truth, so a second tab can't double-count either.
      const beacon = beaconsRef.current.find((b) => b.id === id);
      if (isPendingId(id) || joining.current.has(id) || resolveRole(beacon, id)) return;

      joining.current.add(id);
      try {
        const result = await beaconApi.join(id);
        if (!result) throw new Error("This jama'ah has already ended.");
        setCount(id, result.count);
        if (userIdRef.current) setServerRoles((r) => ({ ...r, [id]: 'attendee' }));
        editMemberships((m) => {
          m[id] = { role: 'attendee', token: result.token, at: Date.now() };
        });
      } finally {
        joining.current.delete(id);
      }
    },
    [editMemberships, setCount],
  );

  const leaveBeacon = useCallback(
    async (id: string): Promise<void> => {
      const membership = resolveRole(beaconsRef.current.find((b) => b.id === id), id);
      // Without a device token, only a signed-in account can undo its own +1.
      if (membership?.role !== 'attendee' || (!membership.token && !userIdRef.current)) return;

      const count = await beaconApi.leave(id, membership.token);
      if (count === null) throw new Error("Couldn't remove you. This jama'ah may have ended.");
      setCount(id, count);
      editMemberships((m) => {
        delete m[id];
      });
      setServerRoles(({ [id]: _removed, ...rest }) => rest);
    },
    [editMemberships, setCount],
  );

  /** The device's host token, or null when the signed-in account is the host. */
  const hostTokenFor = (id: string): string | null => {
    const membership = resolveRole(beaconsRef.current.find((b) => b.id === id), id);
    if (membership?.role !== 'host' || (!membership.token && !userIdRef.current)) throw new Error("Only the host can change this jama'ah.");
    return membership.token;
  };

  /** Not optimistic: the host is waiting on the result anyway, and realtime tells everyone else. */
  /** `everyDay` is for a regular jama'ah: this day and every one after. */
  const updateBeacon = useCallback(
    async (id: string, changes: PrayerChanges, everyDay = false): Promise<Prayer> => {
      const updated = await beaconApi[everyDay ? 'updateRegular' : 'update'](id, hostTokenFor(id), changes);
      setBeacons((prev) => prev.map((b) => (b.id === id ? updated : b)));
      // Tomorrow's may be on the map already.
      if (everyDay) void refresh();
      return updated;
    },
    [refresh],
  );

  /** Host-only; pass null to remove. */
  const setBeaconPhoto = useCallback(async (id: string, imageBase64: string | null, thisDayOnly: boolean): Promise<void> => {
    await beaconApi.setPhoto(id, hostTokenFor(id), imageBase64, thisDayOnly);
    const stamp = imageBase64 ? new Date().toISOString() : null;
    setBeacons((prev) => prev.map((b) => (b.id === id ? { ...b, photo_updated_at: stamp } : b)));
  }, []);

  /** Stops future days; today's beacon stays until cancelled or over. */
  const stopRegular = useCallback(async (regularId: string): Promise<void> => {
    const token = getRegularHosts()[regularId] ?? null;
    if (!token && !userIdRef.current) throw new Error("Only the host can stop this regular jama'ah.");
    const stopped = await beaconApi.stopRegular(regularId, token);
    if (!stopped) throw new Error("Couldn't stop it. Please try again.");
    setBeacons((prev) =>
      prev
        // The server takes away later days that were already up.
        .filter((b) => b.regular_id !== regularId || dayName(b.iqamah_time) === 'today')
        .map((b) => (b.regular_id === regularId ? { ...b, repeat_days: null } : b)),
    );
  }, []);

  /** Not optimistic: cancelling is destructive, so wait for the server. */
  const cancelBeacon = useCallback(
    async (id: string): Promise<void> => {
      const deleted = await beaconApi.cancel(id, hostTokenFor(id));
      if (!deleted) throw new Error("Couldn't cancel. It may have already ended.");
      setBeacons((prev) => prev.filter((b) => b.id !== id));
      editMemberships((m) => {
        delete m[id];
      });
    },
    [editMemberships],
  );

  /** Hides the beacon on this device straight away, whatever the server decides. */
  const reportBeacon = useCallback(async (id: string, reason: ReportReason): Promise<void> => {
    await beaconApi.report(id, getDeviceId(), reason);
    setReported(addReported(id));
  }, []);

  const roleFor = useCallback(
    (beacon: Beacon): Membership | undefined => {
      const local = membershipFor(beacon, memberships, regularHosts);
      if (local) return local;
      const role = serverRoles[beacon.id];
      return role ? { role, token: null, viaAccount: true } : undefined;
    },
    [memberships, regularHosts, serverRoles],
  );

  return {
    beacons,
    loadState,
    updatedAt,
    truncated,
    roleFor,
    refresh,
    addBeacon,
    createBeacon,
    updateBeacon,
    setBeaconPhoto,
    stopRegular,
    joinBeacon,
    leaveBeacon,
    cancelBeacon,
    reportBeacon,
  };
}
