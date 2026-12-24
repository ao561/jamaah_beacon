import type L from 'leaflet';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BeaconAction } from './components/BeaconDetailDrawer';
import type { BeaconFormValues, PinSource } from './components/CreateBeaconModal';
import { FloatingActionBar, type View } from './components/FloatingActionBar';
import { lazyPart } from './components/lazyPart';
import { MapView } from './components/MapView';
import { NavigationBar, type SalahFilter } from './components/NavigationBar';
import { Banner, BannerButton, StatusPill, Toast, type Status, type ToastMessage } from './components/Overlays';
import { lastView, startArea, startView } from './early';
import { useAuth } from './hooks/useAuth';
import { isPendingId, useBeacons } from './hooks/useBeacons';
import { useEvent } from './hooks/useEvent';
import { useGeolocation } from './hooks/useGeolocation';
import { useNowAt } from './hooks/useNow';
import { useOnline } from './hooks/useOnline';
import { useTheme } from './hooks/useTheme';
import { accountsAvailable } from './lib/account';
import { nextArea } from './lib/area';
import { beaconApi, isDemoMode } from './lib/beacons';
import { FALLBACK_CENTER, SALAH_LABELS } from './lib/config';
import { whenIdle } from './lib/idle';
import { dismissInstallNudge, hasBeenWelcomed, installNudgeDismissed, installWorthOffering, markWelcomed } from './lib/install';
import { getRegularHosts, membershipFor } from './lib/memberships';
import { saveLastView } from './lib/lastSeen';
import { nearby, nearbyOrigin } from './lib/nearby';
import { qiblaBearing } from './lib/qibla';
import type { ReportReason } from './lib/reports';
import { shareBeacon, syncBeaconUrl } from './lib/share';
import { hideShell } from './lib/shell';
import { formatClock, getStatus, isFriday, statusMoments } from './lib/time';
import type { Beacon, Coords, Prayer, PrayerChanges } from './lib/types';
import { beaconIdFromUrl } from './lib/url';

// Everything the first screen doesn't show is downloaded when it's opened.
const AccountSheet = lazyPart(() => import('./components/AccountSheet').then((m) => m.AccountSheet));
const BeaconDetailDrawer = lazyPart(() => import('./components/BeaconDetailDrawer').then((m) => m.BeaconDetailDrawer));
const CreateBeaconModal = lazyPart(() => import('./components/CreateBeaconModal').then((m) => m.CreateBeaconModal));
const InstallNudge = lazyPart(() => import('./components/InstallNudge').then((m) => m.InstallNudge));
const ListView = lazyPart(() => import('./components/ListView').then((m) => m.ListView));
const MyJamaahsSheet = lazyPart(() => import('./components/MyJamaahsSheet').then((m) => m.MyJamaahsSheet));
const WelcomeSheet = lazyPart(() => import('./components/WelcomeSheet').then((m) => m.WelcomeSheet));

/** Fetches a part ahead of time. If that fails, opening it tries again and says so. */
const preload = (part: { preload: () => Promise<void> }) => part.preload().catch(() => {});

/**
 * browse:       default map
 * create:       host form open
 * adjust-pin:   form tucked away while the host drags / taps the draft pin
 * set-location: geolocation unavailable; next map tap sets "my location"
 */
type Mode = 'browse' | 'create' | 'adjust-pin' | 'set-location';

interface Draft {
  coords: Coords;
  source: PinSource;
}

const FOCUS_ZOOM = 17;
// BottomSheet becomes a left side panel from Tailwind's `sm` breakpoint.
const WIDE_SCREEN_PX = 640;
const QIBLA_LINE_MID_PX = 75;
// Pins are drawn above their point; centre the pin's body (about 20px up), not its tip.
const PIN_BODY_NUDGE: [number, number] = [0, -20];

/** Centre of the map area not covered by the header or an open sheet, in screen pixels. */
function visibleCentre(width: number, height: number) {
  const header = document.querySelector('header')?.getBoundingClientRect();
  const sheet = document.querySelector('[data-sheet]:not([hidden]) > div')?.getBoundingClientRect();
  let [left, right, top, bottom] = [0, width, header?.bottom ?? 0, height];
  if (sheet) {
    if (width >= WIDE_SCREEN_PX) left = sheet.right;
    else bottom = sheet.top;
  }
  return { x: (left + right) / 2, y: (top + Math.max(bottom, top + 80)) / 2 };
}

/** Runs after the next paint, so a sheet that's just been opened can be measured. */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** Whether `flag` has ever been true: keeps a sheet (and what was typed in it) once it's been opened. */
function useEver(flag: boolean): boolean {
  const ever = useRef(false);
  if (flag) ever.current = true;
  return ever.current;
}

const CONFIRM_PULSE_MS = 5000;

// Supabase errors are plain objects with a message, not Error instances.
const errorMessage = (err: unknown) =>
  typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string' && err.message
    ? err.message
    : 'Something went wrong. Please try again.';

export default function App() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => setToast({ id: Date.now(), tone, text }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  // First visit: a short welcome, with the location prompt held until it's done.
  // Visitors arriving on a shared link skip it and see it next time.
  const [welcomeOpen, setWelcomeOpen] = useState(() => !hasBeenWelcomed() && beaconIdFromUrl() === null);
  const [locationAllowed, setLocationAllowed] = useState(!welcomeOpen);
  const [installNudgeOpen, setInstallNudgeOpen] = useState(false);

  const finishWelcome = useCallback(() => {
    markWelcomed();
    setWelcomeOpen(false);
    setLocationAllowed(true);
  }, []);

  /** After a first join or host: the moment people are most likely to want the app. */
  const maybeNudgeInstall = () => {
    if (!installNudgeDismissed() && installWorthOffering()) setInstallNudgeOpen(true);
  };
  const closeInstallNudge = () => {
    dismissInstallNudge();
    setInstallNudgeOpen(false);
  };

  const geo = useGeolocation(locationAllowed);
  const auth = useAuth();
  const [panel, setPanel] = useState<'account' | 'mine' | null>(null);
  const theme = useTheme();
  const online = useOnline();
  const [centre, setCentre] = useState<Coords>(startView.centre);
  const [area, setArea] = useState(startArea);
  /** Set while the form is editing an existing beacon rather than creating one. */
  const [editingId, setEditingId] = useState<string | null>(null);
  // A shared link (?b=<id>) opens that beacon once the first fetch lands.
  const deepLinkId = useRef(beaconIdFromUrl());
  const {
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
  } = useBeacons({
    area,
    keepId: selectedId ?? editingId ?? deepLinkId.current,
    userId: auth.userId,
    // Only tell people who were looking at it or planning to go; hosts know what they did.
    onRemoteRemoval: (beacon, reason) => {
      const membership = membershipFor(beacon);
      const label = `${SALAH_LABELS[beacon.salah_name]} at ${beacon.location_name}`;
      if (!membership && beacon.id !== selectedId) return;
      if (reason === 'hidden') notify('error', `${label} was removed after reports.`);
      else if (reason === 'gone') notify('error', `${label} is no longer on.`);
      else if (membership?.role !== 'host') notify('error', `The host cancelled ${label}.`);
    },
    onRemoteChange: (before, after) => {
      const membership = membershipFor(after);
      if (membership?.role === 'host' || !(membership || after.id === selectedId)) return;
      const label = `${SALAH_LABELS[after.salah_name]} at ${after.location_name}`;
      notify(
        'success',
        before.iqamah_time !== after.iqamah_time
          ? `${label} now starts at ${formatClock(after.iqamah_time)}.`
          : `${label} has moved. Check the map.`,
      );
    },
  });
  // Moves on when a beacon starts or ends; the drawer runs its own countdown.
  const now = useNowAt(beacons.flatMap(statusMoments), beacons);

  const [map, setMap] = useState<L.Map | null>(null);
  const [mode, setMode] = useState<Mode>('browse');
  const [view, setView] = useState<View>('map');
  const [filter, setFilter] = useState<SalahFilter>('All');
  const [manualLocation, setManualLocation] = useState<Coords | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState<{ id: string; action: BeaconAction } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /** The beacon whose qibla line is drawn on the map, if any. */
  const [qiblaFor, setQiblaFor] = useState<string | null>(null);
  const [locationBannerDismissed, setLocationBannerDismissed] = useState(false);

  const userLocation = geo.coords ?? manualLocation;
  const locationOff = geo.status === 'denied' || geo.status === 'unavailable';

  const live = useMemo(() => beacons.filter((b) => getStatus(b, now) !== 'ended'), [beacons, now]);
  const visible = useMemo(() => (filter === 'All' ? live : live.filter((b) => b.salah_name === filter)), [live, filter]);
  // Looked up in `live` (not `visible`) so changing the filter doesn't close an open drawer.
  const selected = live.find((b) => b.id === selectedId) ?? null;
  const selectedCoords = selected && qiblaFor === selected.id ? selected : null;
  const qiblaFrom = useMemo<Coords | null>(
    () => (selectedCoords ? [selectedCoords.latitude, selectedCoords.longitude] : null),
    [selectedCoords],
  );
  const { from: origin, elsewhere } = useMemo(() => nearbyOrigin(userLocation, centre), [userLocation, centre]);
  const near = useMemo(() => nearby(visible, origin), [visible, origin]);
  const nearCount = useMemo(() => (filter === 'All' ? near : nearby(live, origin)).beacons.length, [filter, near, live, origin]);
  const editing = editingId ? beacons.find((b) => b.id === editingId) : undefined;

  // Centre on the first GPS fix only; later fixes just move the blue dot. A deep link wins.
  const centredOnUser = useRef(deepLinkId.current !== null);

  useEffect(() => {
    if (map && geo.coords && !centredOnUser.current) {
      centredOnUser.current = true;
      map.setView(geo.coords, 16);
    }
  }, [map, geo.coords]);

  const handleMove = useCallback((moved: L.Map) => {
    const { lat, lng } = moved.getCenter().wrap();
    const b = moved.getBounds();
    const here: Coords = [lat, lng];
    const bounds = { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() };
    setCentre(here);
    setArea((current) => nextArea(current, here, bounds));
    saveLastView({ centre: here, zoom: moved.getZoom() });
  }, []);

  const handleReady = useCallback(
    (ready: L.Map | null) => {
      setMap(ready);
      if (ready) handleMove(ready);
    },
    [handleMove],
  );

  useLayoutEffect(hideShell, []);
  useEffect(
    () =>
      whenIdle(() => {
        beaconApi.track('app_open');
        // The most likely next tap.
        void preload(BeaconDetailDrawer);
      }),
    [],
  );

  useEffect(() => {
    if (selectedId && !isPendingId(selectedId)) beaconApi.track('beacon_view');
  }, [selectedId]);

  // Instruction banners share the toast's slot; don't let a stale toast cover them.
  useEffect(() => {
    if (mode !== 'browse') setToast(null);
  }, [mode]);

  useEffect(() => {
    if (!confirmId) return;
    const id = setTimeout(() => setConfirmId(null), CONFIRM_PULSE_MS);
    return () => clearTimeout(id);
  }, [confirmId]);

  /**
   * The map centre that puts `coords` (shifted by `nudgePx` on screen) in the middle of the
   * uncovered area: above the sheet on phones, beside it on wide screens.
   */
  const centreBeside = useCallback(
    (coords: Coords, zoom: number, nudgePx: [number, number] = [0, 0]) => {
      if (!map) return coords;
      const size = map.getSize();
      const target = visibleCentre(size.x, size.y);
      const point = map.project(coords, zoom).add(nudgePx);
      return map.unproject(point.subtract([target.x - size.x / 2, target.y - size.y / 2]), zoom);
    },
    [map],
  );

  const focusBeacon = useCallback(
    (beacon: Beacon) => {
      setPanel(null);
      setSelectedId(beacon.id);
      if (!map) return;
      const zoom = Math.max(map.getZoom(), 16);
      // Wait for the drawer to render so its size is known.
      void preload(BeaconDetailDrawer).then(() =>
        afterPaint(() =>
          map.flyTo(centreBeside([beacon.latitude, beacon.longitude], zoom, PIN_BODY_NUDGE), zoom, { duration: 0.5 }),
        ),
      );
    },
    [map, centreBeside],
  );

  const toggleQibla = (beacon: Beacon) => {
    const showing = qiblaFor === beacon.id;
    setQiblaFor(showing ? null : beacon.id);
    if (showing || !map) return;
    // Centre the line rather than the pin, so its whole length is in view.
    const bearing = (qiblaBearing([beacon.latitude, beacon.longitude]) * Math.PI) / 180;
    const nudge: [number, number] = [Math.sin(bearing) * QIBLA_LINE_MID_PX, -Math.cos(bearing) * QIBLA_LINE_MID_PX];
    const zoom = map.getZoom();
    map.flyTo(centreBeside([beacon.latitude, beacon.longitude], zoom, nudge), zoom, { duration: 0.4 });
  };

  useEffect(() => {
    const id = deepLinkId.current;
    if (!id || !map) return;
    const target = live.find((b) => b.id === id);
    if (!target && loadState !== 'ready') return;
    deepLinkId.current = null;
    if (target) {
      focusBeacon(target);
    } else {
      notify('error', "That jama'ah has ended or was cancelled.");
      syncBeaconUrl(null);
      if (geo.coords) map.setView(geo.coords, 16);
      else centredOnUser.current = false;
    }
  }, [map, loadState, live, focusBeacon, notify, geo.coords]);

  // Keep the address bar shareable; skipped until any deep link has been handled.
  useEffect(() => {
    if (deepLinkId.current) return;
    syncBeaconUrl(selectedId && !isPendingId(selectedId) ? selectedId : null);
  }, [selectedId]);

  const handleDraftMove = useCallback((coords: Coords) => setDraft({ coords, source: 'adjusted' }), []);
  const handleMapClick = useEvent((coords: Coords) => {
    if (mode === 'set-location') {
      setManualLocation(coords);
      setMode('browse');
      notify('success', 'Location set. Nearby distances now use this spot.');
    } else if (mode === 'adjust-pin') {
      setDraft({ coords, source: 'adjusted' });
    } else if (mode === 'browse') {
      setSelectedId(null);
    }
  });

  const handleLocate = () => {
    if (userLocation) {
      map?.flyTo(userLocation, 16, { duration: 0.6 });
    } else {
      setSelectedId(null);
      setMode('set-location');
    }
  };

  const toggleView = () => {
    setSelectedId(null);
    setView((v) => {
      if (v === 'map') beaconApi.track('list_open');
      return v === 'map' ? 'list' : 'map';
    });
  };

  const selectFromList = (beacon: Beacon) => {
    setView('map');
    focusBeacon(beacon);
  };

  /** Photos upload after the beacon itself is saved; a failure here doesn't undo the beacon. */
  const applyPhoto = async (id: string, change: BeaconFormValues['photo']) => {
    if (change.kind === 'keep') return;
    try {
      await setBeaconPhoto(id, change.kind === 'set' ? change.base64 : null);
    } catch (err) {
      console.error('Failed to save photo', err);
      notify('error', `Saved, but the photo didn't upload: ${errorMessage(err)}`);
    }
  };

  const openCreate = () => {
    setPanel(null);
    setView('map');
    setSelectedId(null);
    setSubmitError(null);
    if (editingId) {
      // Leaving an edit: start the create form from scratch.
      setEditingId(null);
      setFormKey((k) => k + 1);
    }
    if (!draft || editingId) {
      const centre = map?.getCenter();
      const coords: Coords = userLocation ?? (centre ? [centre.lat, centre.lng] : FALLBACK_CENTER);
      setDraft({ coords, source: geo.coords ? 'gps' : manualLocation ? 'manual' : 'map' });
      if (map) {
        const zoom = Math.max(map.getZoom(), 16);
        void preload(CreateBeaconModal).then(() => afterPaint(() => map.setView(centreBeside(coords, zoom), zoom)));
      }
    }
    setMode('create');
  };

  const openEdit = (beacon: Beacon) => {
    setSelectedId(null);
    setSubmitError(null);
    setEditingId(beacon.id);
    setDraft({ coords: [beacon.latitude, beacon.longitude], source: 'existing' });
    setFormKey((k) => k + 1);
    setMode('create');
  };

  const cancelCreate = useCallback(() => {
    setMode('browse');
    setEditingId(null);
    setDraft(null);
    setSubmitError(null);
    setFormKey((k) => k + 1);
  }, []);

  const startAdjustPin = () => {
    if (draft) map?.flyTo(draft.coords, Math.max(map.getZoom(), FOCUS_ZOOM), { duration: 0.5 });
    setMode('adjust-pin');
  };

  const handleSubmit = async (values: BeaconFormValues) => {
    if (!draft) return;
    const [latitude, longitude] = draft.coords;
    const { repeatDays, photo, ...fields } = values;

    if (editingId) return saveEdit(editingId, { ...fields, latitude, longitude }, photo);

    // Close the form straight away; the optimistic pin appears while the write is in flight.
    setMode('browse');
    setPublishing(true);
    setSubmitError(null);
    setFilter('All');
    map?.flyTo(draft.coords, FOCUS_ZOOM, { duration: 0.8 });

    try {
      const repeat = repeatDays ? { days: repeatDays, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : undefined;
      const row = await createBeacon({ ...fields, latitude, longitude }, repeat);
      void applyPhoto(row.id, photo);
      setDraft(null);
      setFormKey((k) => k + 1);
      setConfirmId(row.id);
      // Open it so the host can invite people straight away.
      focusBeacon(row);
      notify('success', `Your ${SALAH_LABELS[row.salah_name]} beacon is live${repeat ? ' and will repeat' : ''}.`);
      maybeNudgeInstall();
    } catch (err) {
      console.error('Failed to create beacon', err);
      // Reopen the form with everything the host typed still in place.
      setSubmitError(`Couldn't broadcast: ${errorMessage(err)}`);
      setMode('create');
    } finally {
      setPublishing(false);
    }
  };

  const saveEdit = async (id: string, changes: PrayerChanges, photo: BeaconFormValues['photo']) => {
    const original = beacons.find((b) => b.id === id);
    // An unchanged time is left out: the server would reject a start time that's already passed.
    if (original && changes.iqamah_time && new Date(changes.iqamah_time).getTime() === new Date(original.iqamah_time).getTime()) {
      delete changes.iqamah_time;
    }
    setMode('browse');
    setPublishing(true);
    setSubmitError(null);
    try {
      const row = await updateBeacon(id, changes);
      void applyPhoto(id, photo);
      setEditingId(null);
      setDraft(null);
      setFormKey((k) => k + 1);
      focusBeacon(row);
      notify('success', 'Saved. Everyone sees the changes now.');
    } catch (err) {
      console.error('Failed to update beacon', err);
      setSubmitError(`Couldn't save: ${errorMessage(err)}`);
      setMode('create');
    } finally {
      setPublishing(false);
    }
  };

  const runAction = async (id: string, action: BeaconAction, run: () => Promise<void>, success?: string) => {
    setBusy({ id, action });
    try {
      await run();
      if (success) notify('success', success);
    } catch (err) {
      console.error(`Failed to ${action} beacon`, err);
      notify('error', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const handleJoin = (id: string) =>
    runAction(id, 'join', async () => {
      await joinBeacon(id);
      maybeNudgeInstall();
    });
  const handleLeave = (id: string) => runAction(id, 'leave', () => leaveBeacon(id), "You've been removed. Maybe next time.");
  const handleCancel = (id: string) => runAction(id, 'cancel', () => cancelBeacon(id), "Jama'ah cancelled.");
  const handleDelay = (beacon: Beacon, minutes: number) => {
    // Late relative to the plan, or to now if the planned time has already passed.
    const base = Math.max(new Date(beacon.iqamah_time).getTime(), Date.now());
    const next = new Date(base + minutes * 60_000);
    return runAction(
      beacon.id,
      'delay',
      async () => void (await updateBeacon(beacon.id, { iqamah_time: next.toISOString() })),
      `Moved to ${formatClock(next)}. Everyone sees the new time.`,
    );
  };
  const handleStopRegular = (beaconId: string, regularId: string) =>
    runAction(beaconId, 'stop', () => stopRegular(regularId), "Stopped repeating. Today's jama'ah is still on.");
  const handleReport = (id: string, reason: ReportReason) =>
    runAction(id, 'report', () => reportBeacon(id, reason), "Thanks for reporting. We've hidden it for you.");

  const handleShare = async (beacon: Beacon) => {
    try {
      const result = await shareBeacon(beacon);
      if (result !== 'dismissed') beaconApi.track('share');
      if (result === 'copied') notify('success', 'Link copied. Paste it into your group chat.');
    } catch (err) {
      console.error('Failed to share beacon', err);
      notify('error', "Couldn't share. Copy the link from the address bar instead.");
    }
  };

  const closeDrawer = useCallback(() => setSelectedId(null), []);
  const closePanel = useCallback(() => setPanel(null), []);

  // Account panels replace whatever sheet is open (the host form keeps its state, just hidden).
  const openAccount = () => {
    setSelectedId(null);
    if (mode !== 'browse') setMode('browse');
    setPanel('account');
  };

  const openFromMine = (beacon: Prayer) => {
    setPanel(null);
    setView('map');
    // It may be somewhere that hasn't been loaded.
    addBeacon(beacon);
    focusBeacon(beacon);
  };

  const showLocationBanner = mode === 'browse' && view === 'map' && locationOff && !manualLocation && !locationBannerDismissed;
  const status = ((): Status | null => {
    if (mode !== 'browse' || selected) return null;
    if (!online) return 'offline';
    if (loadState === 'error') return 'error';
    if (view === 'list') return null;
    if (loadState === 'loading') return visible.length === 0 ? 'loading' : null;
    if (truncated) return 'truncated';
    return near.beacons.length === 0 ? 'empty' : null;
  })();
  const headline = !online
    ? 'Offline'
    : loadState === 'loading' && updatedAt === null
      ? 'Loading…'
      : `${nearCount || 'None'} ${elsewhere ? 'in this area' : 'nearby'}${nearCount ? '' : ' right now'}`;

  const accountOpened = useEver(panel === 'account');
  const mineOpened = useEver(panel === 'mine');

  return (
    <div className={`fixed inset-0 bg-slate-100 dark:bg-slate-950 ${view === 'list' ? 'map-covered' : ''}`}>
      <MapView
        start={startView}
        beacons={visible}
        now={now}
        selectedId={selectedId}
        confirmId={confirmId}
        userLocation={userLocation}
        userAccuracy={geo.coords ? geo.accuracy : null}
        draftLocation={mode === 'create' || mode === 'adjust-pin' ? (draft?.coords ?? null) : null}
        qiblaFrom={qiblaFrom}
        onReady={handleReady}
        onSelect={focusBeacon}
        onMapClick={handleMapClick}
        onMove={handleMove}
        onDraftMove={handleDraftMove}
        dark={theme.pref === 'dark'}
      />

      <NavigationBar
        headline={headline}
        filter={filter}
        onFilterChange={setFilter}
        demo={isDemoMode}
        showJumuah={isFriday(new Date(now)) || live.some((b) => b.salah_name === 'Jumuah')}
        theme={theme.pref}
        onToggleTheme={theme.toggle}
        onHelp={() => setWelcomeOpen(true)}
        account={
          accountsAvailable
            ? {
                signedIn: auth.userId !== null,
                initial: (auth.profile?.display_name ?? auth.email ?? '').trim().charAt(0).toUpperCase() || null,
                onOpen: openAccount,
              }
            : undefined
        }
      />

      {showLocationBanner && (
        <Banner
          onDismiss={() => setLocationBannerDismissed(true)}
          action={<BannerButton onClick={() => setMode('set-location')}>Set location</BannerButton>}
        >
          {lastView
            ? "Location is off. This is where you last looked."
            : "Location is off, so we're showing central London."}
        </Banner>
      )}
      {mode === 'set-location' && (
        <Banner action={<BannerButton onClick={() => setMode('browse')}>Cancel</BannerButton>}>
          Tap the map where you are.
        </Banner>
      )}
      {mode === 'adjust-pin' && (
        <Banner action={<BannerButton onClick={() => setMode('create')}>Done</BannerButton>}>
          Drag the pin, or tap the map, to mark the exact spot.
        </Banner>
      )}

      {view === 'list' && mode === 'browse' && (
        <ListView
          beacons={near.beacons}
          radiusKm={near.radiusKm}
          userLocation={userLocation}
          roleFor={roleFor}
          onSelect={selectFromList}
        />
      )}

      {status && <StatusPill status={status} updatedAt={updatedAt} onRetry={refresh} />}

      {mode === 'browse' && !selected && (
        <FloatingActionBar
          view={view}
          onToggleView={toggleView}
          hasLocation={userLocation !== null}
          publishing={publishing}
          onLocate={handleLocate}
          onHost={openCreate}
        />
      )}

      {selected && mode === 'browse' && (
        <BeaconDetailDrawer
          beacon={selected}
          offline={!online}
          membership={roleFor(selected)}
          hostsRegular={Boolean(
            selected.regular_id &&
              (getRegularHosts()[selected.regular_id] || (auth.userId && roleFor(selected)?.role === 'host')),
          )}
          busy={busy?.id === selected.id ? busy.action : null}
          userLocation={userLocation}
          qiblaOnMap={qiblaFor === selected.id}
          onToggleQibla={() => toggleQibla(selected)}
          onJoin={handleJoin}
          onLeave={handleLeave}
          onCancel={handleCancel}
          onDelay={handleDelay}
          onEdit={openEdit}
          onStopRegular={(regularId) => handleStopRegular(selected.id, regularId)}
          onShare={handleShare}
          onReport={handleReport}
          onClose={closeDrawer}
        />
      )}

      {/* There's a draft from opening the form until it's published or cancelled, so what's typed survives being tucked away. */}
      {draft && (
        <CreateBeaconModal
          key={formKey}
          open={mode === 'create'}
          offline={!online}
          initial={editing}
          hostingAs={auth.userId ? { name: auth.profile?.show_name ? (auth.profile.display_name ?? null) : null } : undefined}
          onSignIn={accountsAvailable ? openAccount : undefined}
          coords={draft.coords}
          pinSource={draft.source}
          gpsAccuracy={geo.accuracy}
          error={submitError}
          onAdjustPin={startAdjustPin}
          onCancel={cancelCreate}
          onSubmit={handleSubmit}
        />
      )}

      {installNudgeOpen && mode === 'browse' && !selected && <InstallNudge onDismiss={closeInstallNudge} />}

      {accountOpened && (
        <AccountSheet
          open={panel === 'account'}
          auth={auth}
          onClose={closePanel}
          onOpenMine={() => setPanel('mine')}
          notify={notify}
        />
      )}
      {mineOpened && (
        <MyJamaahsSheet
          open={panel === 'mine'}
          onClose={closePanel}
          onSelect={openFromMine}
          onStopRegular={stopRegular}
          notify={notify}
        />
      )}

      {welcomeOpen && <WelcomeSheet open onDone={finishWelcome} />}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
