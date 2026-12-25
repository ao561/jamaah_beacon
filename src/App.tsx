import type L from 'leaflet';
import { LoaderCircle, LocateFixed, LocateOff, Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { BeaconAction } from './components/BeaconDetails';
import type { Gone } from './components/EndedSheet';
import type { BeaconFormValues } from './components/HostForm';
import { HomeSheet, sheetHeightCss } from './components/HomeSheet';
import { lazyPart } from './components/lazyPart';
import { MapView } from './components/MapView';
import { NearbyList, type ListStatus, type When } from './components/NearbyList';
import { Banner, BannerButton, Toast, type ToastMessage } from './components/Overlays';
import { TopBar } from './components/TopBar';
import { lastView, startArea, startView } from './early';
import { useAuth } from './hooks/useAuth';
import { isPendingId, useBeacons } from './hooks/useBeacons';
import { useEvent } from './hooks/useEvent';
import { useExtras } from './hooks/useExtras';
import { useGeolocation } from './hooks/useGeolocation';
import { useMedia } from './hooks/useMedia';
import { useNowAt } from './hooks/useNow';
import { useOnline } from './hooks/useOnline';
import { useTheme } from './hooks/useTheme';
import { useViewport } from './hooks/useViewport';
import { accountsAvailable } from './lib/account';
import { nextArea } from './lib/area';
import { beaconApi, isDemoMode } from './lib/beacons';
import { ACTIONS_ID, SALAH_LABELS } from './lib/config';
import { countFilters, matches, NO_FILTERS } from './lib/filters';
import type { Place } from './lib/geocode';
import { MAPTILER_KEY } from './lib/env';
import { whenIdle } from './lib/idle';
import {
  allowLocation,
  askForLocationLater,
  dismissInstallNudge,
  hasBeenWelcomed,
  installNudgeDismissed,
  installWorthOffering,
  locationLater,
  markWelcomed,
} from './lib/install';
import { getRegularHosts, membershipFor } from './lib/memberships';
import { saveLastView } from './lib/lastSeen';
import type { Mosque } from './lib/mosques';
import { nearby, nearbyOrigin } from './lib/nearby';
import type { PinSource } from './lib/pin';
import { dismissPushNudge, joinPushTrial, pushInTrial, pushOffered, pushStored, pushWorthSuggesting } from './lib/pushState';
import type { ReportReason } from './lib/reports';
import { shareBeacon, syncBeaconUrl } from './lib/share';
import { coveredMap, DETAILS_CARD_QUERY, PANEL_QUERY, sheetHeights, visibleCentreOffset, type SheetPosition } from './lib/sheet';
import { hideShell } from './lib/shell';
import { comesUpAt, dayName, formatWhen, getStatus, isLater, statusMoments } from './lib/time';
import type { Beacon, Coords, Prayer, PrayerChanges } from './lib/types';
import { beaconIdFromUrl, reportsInUrl, seriesIdFromUrl } from './lib/url';

// Everything the first screen doesn't show is downloaded when it's opened.
const AccountSheet = lazyPart(() => import('./components/AccountSheet').then((m) => m.AccountSheet));
const BeaconDetails = lazyPart(() => import('./components/BeaconDetails').then((m) => m.BeaconDetails));
const FilterSheet = lazyPart(() => import('./components/FilterSheet').then((m) => m.FilterSheet));
const HostForm = lazyPart(() => import('./components/HostForm').then((m) => m.HostForm));
const InstallNudge = lazyPart(() => import('./components/InstallNudge').then((m) => m.InstallNudge));
const MyJamaahsSheet = lazyPart(() => import('./components/MyJamaahsSheet').then((m) => m.MyJamaahsSheet));
const HelpSheet = lazyPart(() => import('./components/HelpSheet').then((m) => m.HelpSheet));
const NotificationsSheet = lazyPart(() => import('./components/NotificationsSheet').then((m) => m.NotificationsSheet));
const PushNudge = lazyPart(() => import('./components/PushNudge').then((m) => m.PushNudge));
const PlacesSheet = lazyPart(() => import('./components/PlacesSheet').then((m) => m.PlacesSheet));
const PrayerTimesSheet = lazyPart(() => import('./components/PrayerTimesSheet').then((m) => m.PrayerTimesSheet));
const EndedSheet = lazyPart(() => import('./components/EndedSheet').then((m) => m.EndedSheet));
const ReportsSheet = lazyPart(() => import('./components/ReportsSheet').then((m) => m.ReportsSheet));
const SearchSheet = lazyPart(() => import('./components/SearchSheet').then((m) => m.SearchSheet));
const Welcome = lazyPart(() => import('./components/Welcome').then((m) => m.Welcome));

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
  /** How far out it could be in metres, when it came from GPS. */
  accuracy?: number | null;
}

const FOCUS_ZOOM = 17;
const QIBLA_LINE_MID_PX = 75;
// Pins are drawn above their point; centre the label (about 24px up), not its tip.
const PIN_BODY_NUDGE: [number, number] = [0, -24];

/** Runs after the next paint, so what's just been opened is in place. */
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

/** Best effort: it's tried again the next time the app opens. */
const syncPush = (now = false) =>
  import('./lib/push').then((push) => push.syncPush(now)).catch((err) => console.warn('Notifications not updated', err));

export default function App() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The mosque that's open. Never at the same time as a jama'ah. */
  const [mosque, setMosque] = useState<Mosque | null>(null);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => setToast({ id: Date.now(), tone, text }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  // First visit: a short welcome, with the location prompt held until it's done.
  // Visitors arriving on a shared link skip it and see it next time.
  const [welcomeOpen, setWelcomeOpen] = useState(() => !hasBeenWelcomed() && beaconIdFromUrl() === null);
  const [locationAllowed, setLocationAllowed] = useState(() => !welcomeOpen && !locationLater());
  const [installNudgeOpen, setInstallNudgeOpen] = useState(false);
  /** A host is only asked once they've had the chance to invite people. */
  const [pushNudge, setPushNudge] = useState<'host-waiting' | 'host' | 'attendee' | null>(null);

  const shareLocation = () => {
    allowLocation();
    setLocationAllowed(true);
  };
  const finishWelcome = useEvent((withLocation: boolean) => {
    markWelcomed();
    setWelcomeOpen(false);
    if (withLocation) shareLocation();
    else askForLocationLater();
  });

  /** After joining or hosting: keep notifications in step, or offer them, or else the home screen. */
  const afterCommitting = (role: 'host' | 'attendee') => {
    if (pushOffered() && pushStored()) void syncPush(true);
    else if (pushWorthSuggesting()) setPushNudge(role === 'host' ? 'host-waiting' : role);
    else maybeNudgeInstall();
  };
  const maybeNudgeInstall = () => {
    if (!installNudgeDismissed() && installWorthOffering()) setInstallNudgeOpen(true);
  };
  const closeInstallNudge = () => {
    dismissInstallNudge();
    setInstallNudgeOpen(false);
  };

  const geo = useGeolocation(locationAllowed);
  const auth = useAuth();
  const [panel, setPanel] = useState<'account' | 'mine' | 'help' | 'filters' | 'search' | 'times' | 'notifications' | 'places' | 'reports' | 'ended' | null>(() =>
    reportsInUrl() ? 'reports' : null,
  );
  const theme = useTheme();
  const online = useOnline();
  const panelLayout = useMedia(PANEL_QUERY);
  const detailsCardLayout = useMedia(DETAILS_CARD_QUERY);
  const viewport = useViewport();
  const [position, setPosition] = useState<SheetPosition>('half');
  /** Where the sheet goes back to when the details close. */
  const positionBefore = useRef<SheetPosition>('half');
  const positionRef = useRef(position);
  positionRef.current = position;
  const detailsOpen = useRef(false);
  detailsOpen.current = selectedId !== null || mosque !== null;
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
          ? `${label} now starts at ${formatWhen(after.iqamah_time)}.`
          : `${label} has moved. Check the map.`,
      );
    },
  });
  // Moves on when a beacon comes up, starts or ends; the pins, list and details run their own countdowns.
  const now = useNowAt(beacons.flatMap((b) => [comesUpAt(b), ...statusMoments(b)]), beacons);

  const [map, setMap] = useState<L.Map | null>(null);
  const [mode, setMode] = useState<Mode>('browse');
  const [when, setWhen] = useState<When>('soon');
  const [filters, setFilters] = useState(NO_FILTERS);
  /** Somewhere they searched for, to look around instead of where they are. */
  const [place, setPlace] = useState<Place | null>(null);
  const placesFromForm = useRef(false);
  const [manualLocation, setManualLocation] = useState<Coords | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** What the host's pin says while they check the preview. */
  const [draftLabel, setDraftLabel] = useState<string | null>(null);
  /** The form's code has arrived and it's on the page. */
  const [formReady, setFormReady] = useState(false);
  const markFormReady = useCallback(() => setFormReady(true), []);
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
  const matching = useMemo(() => live.filter((b) => matches(b, filters)), [live, filters]);
  const later = useMemo(() => matching.filter((b) => isLater(b, now)), [matching, now]);
  const visible = useMemo(() => (when === 'later' ? later : matching.filter((b) => !isLater(b, now))), [when, later, matching, now]);
  // Looked up in `live` (not `visible`) so changing the filters doesn't close an open drawer.
  const selected = live.find((b) => b.id === selectedId) ?? null;
  const showingDetails = selected !== null || mosque !== null;
  const selectedCoords = selected && qiblaFor === selected.id ? selected : null;
  const qiblaFrom = useMemo<Coords | null>(
    () => (selectedCoords ? [selectedCoords.latitude, selectedCoords.longitude] : null),
    [selectedCoords],
  );
  const { from: origin, elsewhere } = useMemo(() => nearbyOrigin(place?.coords ?? userLocation, centre), [place, userLocation, centre]);
  const near = useMemo(() => nearby(visible, origin, filters.radiusKm), [visible, origin, filters.radiusKm]);
  const laterCount = useMemo(() => nearby(later, origin, filters.radiusKm).beacons.length, [later, origin, filters.radiusKm]);
  const hasButton = selected !== null;
  const heights = useMemo(
    () => sheetHeights(viewport.height, viewport.rem, showingDetails && !panelLayout, hasButton),
    [viewport, showingDetails, panelLayout, hasButton],
  );

  const extras = useExtras(loadState !== 'loading');

  /** From the middle of the map to the middle of the part that isn't behind anything, in pixels. */
  const visibleOffset = useEvent((size: { x: number; y: number }) => {
    // The host form and account sheets are as tall as what's in them, so they're measured.
    const other = panelLayout ? null : document.querySelector('[data-sheet]:not([hidden]) > div');
    const sheet = other ? viewport.height - other.getBoundingClientRect().top : mode === 'browse' ? heights[position] : 0;
    const covered = coveredMap({
      viewport: viewport.height,
      rem: viewport.rem,
      panel: panelLayout,
      detailsCard: detailsCardLayout && showingDetails && mode === 'browse',
      sheet,
    });
    return visibleCentreOffset(size.x, size.y, covered);
  });

  const editing = editingId ? beacons.find((b) => b.id === editingId) : undefined;

  /**
   * The map centre that puts `coords` (shifted by `nudgePx` on screen) in the middle of the part
   * of the map that isn't covered: above the sheet on phones, beside the details on wide screens.
   */
  const centreBeside = useCallback(
    (on: L.Map, coords: Coords, zoom: number, [nudgeX, nudgeY]: [number, number] = [0, 0]) => {
      const [x, y] = visibleOffset(on.getSize());
      return on.unproject(on.project(coords, zoom).add([nudgeX - x, nudgeY - y]), zoom);
    },
    [visibleOffset],
  );

  // Centre on the first GPS fix only; later fixes just move the blue dot. A deep link wins.
  const centredOnUser = useRef(deepLinkId.current !== null);

  useEffect(() => {
    if (map && geo.coords && !centredOnUser.current) {
      centredOnUser.current = true;
      map.setView(centreBeside(map, geo.coords, 16), 16);
    }
  }, [map, geo.coords, centreBeside]);

  const handleMove = useCallback(
    (moved: L.Map) => {
      // "Here" is the middle of what can be seen, not of the map behind the sheet.
      const [x, y] = visibleOffset(moved.getSize());
      const { lat, lng } = moved.unproject(moved.project(moved.getCenter()).add([x, y])).wrap();
      const b = moved.getBounds();
      const here: Coords = [lat, lng];
      const bounds = { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() };
      setCentre(here);
      setArea((current) => nextArea(current, here, bounds));
      saveLastView({ centre: here, zoom: moved.getZoom() });
    },
    [visibleOffset],
  );

  const handleReady = useCallback(
    (ready: L.Map | null) => {
      setMap(ready);
      if (!ready) return;
      ready.setView(centreBeside(ready, startView.centre, startView.zoom), startView.zoom, { animate: false });
      handleMove(ready);
    },
    [handleMove, centreBeside],
  );

  useLayoutEffect(hideShell, []);
  useEffect(
    () =>
      whenIdle(() => {
        beaconApi.track('app_open');
        // The most likely next tap.
        void preload(BeaconDetails);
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

  const focusBeacon = useCallback(
    (beacon: Beacon) => {
      setPanel(null);
      // So it's still there, on the map and in the list, once its details are closed.
      setWhen(isLater(beacon, Date.now()) ? 'later' : 'soon');
      if (!detailsOpen.current) positionBefore.current = positionRef.current;
      setMosque(null);
      setSelectedId(beacon.id);
      setPosition('half');
      if (!map) return;
      const zoom = Math.max(map.getZoom(), 16);
      // Move once the details are showing, so the two don't compete.
      void preload(BeaconDetails).then(() =>
        afterPaint(() =>
          map.flyTo(centreBeside(map, [beacon.latitude, beacon.longitude], zoom, PIN_BODY_NUDGE), zoom, { duration: 0.5 }),
        ),
      );
    },
    [map, centreBeside],
  );

  const focusMosque = useCallback(
    (picked: Mosque) => {
      setPanel(null);
      if (!detailsOpen.current) positionBefore.current = positionRef.current;
      setSelectedId(null);
      setMosque(picked);
      setPosition('half');
      if (!map) return;
      const zoom = Math.max(map.getZoom(), 16);
      afterPaint(() => map.flyTo(centreBeside(map, picked.coords, zoom), zoom, { duration: 0.5 }));
    },
    [map, centreBeside],
  );
  /** Whatever's open closes to make way for something else. */
  const closeOpen = () => {
    setSelectedId(null);
    setMosque(null);
  };

  const toggleQibla = (beacon: Beacon, degrees: number) => {
    const showing = qiblaFor === beacon.id;
    setQiblaFor(showing ? null : beacon.id);
    if (showing || !map) return;
    // Centre the line rather than the pin, so its whole length is in view.
    const bearing = (degrees * Math.PI) / 180;
    const nudge: [number, number] = [Math.sin(bearing) * QIBLA_LINE_MID_PX, -Math.cos(bearing) * QIBLA_LINE_MID_PX];
    const zoom = map.getZoom();
    map.flyTo(centreBeside(map, [beacon.latitude, beacon.longitude], zoom, nudge), zoom, { duration: 0.4 });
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
      openEnded(id, seriesIdFromUrl());
      syncBeaconUrl(null);
      if (geo.coords) map.setView(centreBeside(map, geo.coords, 16), 16);
      else centredOnUser.current = false;
    }
  }, [map, loadState, live, focusBeacon, centreBeside, notify, geo.coords]);

  const openReports = useEvent(() => openPanel('reports'));
  /** A link or notification to one that's over. */
  const [gone, setGone] = useState<Gone | null>(null);
  const openEnded = useEvent((id: string, series: string | null = null) => {
    setGone({ id, series });
    openPanel('ended');
  });
  // A notification was tapped while the app was open.
  const openFromNotification = useEvent(async (id: string) => {
    try {
      const row = live.find((b) => b.id === id) ?? (await beaconApi.fetchActive(area, id)).rows.find((b) => b.id === id);
      if (!row) return openEnded(id);
      if (mode !== 'browse') {
        if (editingId) cancelCreate();
        else setMode('browse');
      }
      addBeacon(row);
      focusBeacon(row);
    } catch (err) {
      notify('error', errorMessage(err));
    }
  });
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = ({ data }: MessageEvent<{ type?: string; id?: string | null }>) => {
      if (data?.type === 'open-beacon' && data.id) void openFromNotification(data.id);
      if (data?.type === 'open-reports') openReports();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [openFromNotification, openReports]);

  useEffect(() => {
    if (pushStored()) whenIdle(() => void syncPush());
  }, []);

  // Keep the address bar shareable; skipped until any deep link has been handled.
  useEffect(() => {
    if (deepLinkId.current) return;
    syncBeaconUrl(selected && !isPendingId(selected.id) ? selected : null);
  }, [selected?.id]);

  const closeDetails = useEvent(() => {
    const row = selectedId ? `[data-beacon="${selectedId}"]` : mosque && `[data-mosque="${mosque.id}"]`;
    if (!row) return;
    closeOpen();
    setPosition(positionBefore.current);
    // Back to its row, for keyboards and screen readers.
    afterPaint(() => document.querySelector<HTMLElement>(row)?.focus({ preventScroll: true }));
  });

  const changePosition = (next: SheetPosition) => {
    if (next === 'full' && !showingDetails) beaconApi.track('list_open');
    setPosition(next);
  };

  const handleDraftMove = useCallback((coords: Coords) => setDraft({ coords, source: 'adjusted' }), []);
  const handleMapClick = useEvent((coords: Coords) => {
    if (mode === 'set-location') {
      setManualLocation(coords);
      setMode('browse');
      notify('success', 'Location set. Nearby distances now use this spot.');
    } else if (mode === 'adjust-pin') {
      setDraft({ coords, source: 'adjusted' });
    } else if (mode === 'browse') {
      closeDetails();
    }
  });

  /** Searching while hosting is for finding where to put the pin. */
  const searchForPin = useRef(false);
  const openSearch = () => {
    searchForPin.current = mode === 'create' || mode === 'adjust-pin';
    openPanel('search');
  };
  const closeSearch = useEvent(() => {
    setPanel(null);
    if (searchForPin.current) setMode('create');
  });
  const pickPlace = (picked: Place) => {
    setPanel(null);
    if (searchForPin.current) {
      setDraft({ coords: picked.coords, source: 'area' });
      setMode('adjust-pin');
      afterPaint(() => map?.setView(picked.coords, picked.zoom));
      return;
    }
    closeOpen();
    setPlace(picked);
    // It may still be about to jump to the first GPS fix.
    centredOnUser.current = true;
    setPosition('half');
    // Once the search has gone, so the place ends up in the middle of what can be seen.
    afterPaint(() => map?.setView(centreBeside(map, picked.coords, picked.zoom), picked.zoom));
  };
  const clearPlace = () => {
    setPlace(null);
    if (map && userLocation) map.setView(centreBeside(map, userLocation, 16), 16);
  };

  const handleLocate = () => {
    setPlace(null);
    if (!locationAllowed && !manualLocation) {
      shareLocation();
    } else if (userLocation) {
      map?.flyTo(centreBeside(map, userLocation, 16), 16, { duration: 0.6 });
    } else {
      closeOpen();
      setMode('set-location');
    }
  };

  /** Photos upload after the beacon itself is saved; a failure here doesn't undo the beacon. */
  const applyPhoto = async (id: string, change: BeaconFormValues['photo'], thisDayOnly = false) => {
    if (change.kind === 'keep') return;
    try {
      await setBeaconPhoto(id, change.kind === 'set' ? change.base64 : null, thisDayOnly);
    } catch (err) {
      console.error('Failed to save photo', err);
      notify('error', `Saved, but the photo didn't upload: ${errorMessage(err)}`);
    }
  };

  /** Where the pin starts: someone who's searched for a place is most likely hosting there. */
  const usualDraft = (): Draft => ({
    coords: place?.coords ?? userLocation ?? centre,
    source: place ? (place.zoom < 16 ? 'area' : 'place') : geo.coords ? 'gps' : manualLocation ? 'manual' : 'map',
    accuracy: geo.accuracy,
  });
  const pickSavedPlace = (coords: Coords | null) => {
    const next: Draft = coords ? { coords, source: 'saved' } : usualDraft();
    setDraft(next);
    if (map) map.setView(centreBeside(map, next.coords, Math.max(map.getZoom(), 16), PIN_BODY_NUDGE), Math.max(map.getZoom(), 16));
  };

  const openCreate = () => {
    setPanel(null);
    closeOpen();
    setSubmitError(null);
    if (editingId) {
      // Leaving an edit: start the create form from scratch.
      setEditingId(null);
      setFormKey((k) => k + 1);
    }
    // A form that was put aside keeps its pin, unless that was only ever where they were standing.
    if (!draft || editingId || ((userLocation || place) && draft.source !== 'adjusted' && draft.source !== 'saved')) {
      const next = usualDraft();
      setDraft(next);
      if (map) {
        const zoom = Math.max(map.getZoom(), 16);
        void preload(HostForm).then(() => afterPaint(() => map.setView(centreBeside(map, next.coords, zoom), zoom)));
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

  // The form changes height as it's filled in, so keep the pin in the middle of what's left.
  const recentreDraft = useEvent(() => {
    if (map && draft) map.setView(centreBeside(map, draft.coords, map.getZoom(), PIN_BODY_NUDGE), map.getZoom());
  });
  const drafting = mode === 'create' && draft !== null;
  // The first GPS fix, or a much better one, can arrive after the pin was put down. Ones they've placed are left alone.
  useEffect(() => {
    if (!geo.coords || !draft || mode === 'adjust-pin') return;
    if (draft.source !== 'map' && !(draft.source === 'gps' && geo.accuracy! < draft.accuracy! / 2)) return;
    setDraft({ coords: geo.coords, source: 'gps', accuracy: geo.accuracy });
    if (mode === 'create') afterPaint(recentreDraft);
  }, [geo, draft, mode, recentreDraft]);
  useEffect(() => {
    const form = drafting && document.getElementById('host-form')?.closest('[data-sheet]')?.firstElementChild;
    if (!form) return;
    const observer = new ResizeObserver(() => recentreDraft());
    observer.observe(form);
    return () => observer.disconnect();
  }, [drafting, formKey, formReady, recentreDraft]);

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
  /** Even if they didn't move it: they've had a good look at where it is. */
  const finishAdjustPin = () => {
    if (draft?.source !== 'existing') setDraft(draft && { ...draft, source: 'adjusted' });
    setMode('create');
  };

  const handleSubmit = async (values: BeaconFormValues) => {
    if (!draft) return;
    const [latitude, longitude] = draft.coords;
    const { repeatDays, everyDay, photo, ...fields } = values;

    if (editingId) return saveEdit(editingId, { ...fields, latitude, longitude }, photo, everyDay);

    // Close the form straight away; the optimistic pin appears while the write is in flight.
    setMode('browse');
    setPublishing(true);
    setSubmitError(null);
    setFilters(NO_FILTERS);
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
      notify('success', `Your ${SALAH_LABELS[row.salah_name]} jama'ah is live${repeat ? ' and will repeat' : ''}.`);
      afterCommitting('host');
    } catch (err) {
      console.error('Failed to create beacon', err);
      // Reopen the form with everything the host typed still in place.
      setSubmitError(`Couldn't publish: ${errorMessage(err)}`);
      setMode('create');
    } finally {
      setPublishing(false);
    }
  };

  const saveEdit = async (id: string, changes: PrayerChanges, photo: BeaconFormValues['photo'], everyDay: boolean) => {
    const original = beacons.find((b) => b.id === id);
    // An unchanged time is left out: the server would reject a start time that's already passed.
    if (original && changes.iqamah_time && new Date(changes.iqamah_time).getTime() === new Date(original.iqamah_time).getTime()) {
      delete changes.iqamah_time;
    }
    if (original && everyDay) {
      // Only what they changed just now: this day may have one-off differences that shouldn't spread.
      for (const key of Object.keys(changes) as (keyof PrayerChanges)[]) if (changes[key] === original[key]) delete changes[key];
    }
    setMode('browse');
    setPublishing(true);
    setSubmitError(null);
    try {
      const row = original && everyDay && Object.keys(changes).length === 0 ? original : await updateBeacon(id, changes, everyDay);
      void applyPhoto(id, photo, Boolean(row.regular_id) && !everyDay);
      setEditingId(null);
      setDraft(null);
      setFormKey((k) => k + 1);
      focusBeacon(row);
      notify('success', everyDay ? 'Saved for this one and every one after.' : 'Saved. Everyone sees the changes now.');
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
      afterCommitting('attendee');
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
      `Moved to ${formatWhen(next)}. Everyone sees the new time.`,
    );
  };
  const handleStopRegular = (beacon: Beacon) =>
    runAction(
      beacon.id,
      'stop',
      () => stopRegular(beacon.regular_id!),
      // Later days that were already up go too.
      dayName(beacon.iqamah_time) === 'today' ? "Stopped repeating. Today's jama'ah is still on." : 'Stopped. It won\'t come up again.',
    );
  const handleReport = (id: string, reason: ReportReason) =>
    runAction(id, 'report', () => reportBeacon(id, reason), "Thanks for reporting. We've hidden it for you.");

  const handleShare = async (beacon: Beacon) => {
    try {
      const result = await shareBeacon(beacon);
      if (result === 'dismissed') return;
      beaconApi.track('share');
      if (pushNudge === 'host-waiting') setPushNudge('host');
      if (result === 'copied') notify('success', 'Link copied. Paste it into your group chat.');
    } catch (err) {
      console.error('Failed to share beacon', err);
      notify('error', "Couldn't share. Copy the link from the address bar instead.");
    }
  };

  const closePanel = useCallback(() => setPanel(null), []);
  /** Back to where they came from: the form they're part-way through, or their own list. */
  const closePlaces = () => {
    if (!placesFromForm.current) return setPanel('mine');
    setPanel(null);
    setMode('create');
  };
  const openPlaces = (fromForm: boolean) => {
    placesFromForm.current = fromForm;
    if (fromForm) openPanel('places');
    else setPanel('places');
  };
  const closePushNudge = () => {
    dismissPushNudge();
    setPushNudge(null);
  };
  const startTrial = () => {
    joinPushTrial();
    notify('success', 'You can now try notifications, from the menu.');
  };

  // Panels replace whatever sheet is open (the host form keeps its state, just hidden).
  const openPanel = (next: NonNullable<typeof panel>) => {
    closeOpen();
    if (mode !== 'browse') setMode('browse');
    setPanel(next);
  };
  const openAccount = () => openPanel('account');
  const openHelp = () => openPanel('help');

  const openFromMine = (beacon: Prayer) => {
    setPanel(null);
    // It may be somewhere that hasn't been loaded.
    addBeacon(beacon);
    focusBeacon(beacon);
  };

  const showLocationBanner = mode === 'browse' && !showingDetails && !welcomeOpen && (locationOff || !locationAllowed) && !manualLocation && !place && !locationBannerDismissed;
  const status = ((): ListStatus | null => {
    if (!online) return 'offline';
    if (loadState === 'error') return 'error';
    if (loadState === 'loading') return visible.length === 0 ? 'loading' : null;
    if (truncated) return 'truncated';
    return near.beacons.length === 0 ? 'empty' : null;
  })();
  const locateLabel = userLocation ? 'Centre on my location' : 'Set my location';
  // Before the list on phones and narrow tablets, beside the map where there's room.
  const detailsInSheet = showingDetails && !detailsCardLayout;
  // Fully open, the sheet simply covers the map's buttons.
  const bottomInset = mode === 'browse' && position !== 'full' ? sheetHeightCss(position, heights) : '0px';

  const beaconDetails = selected && mode === 'browse' && (
    <BeaconDetails
      card={detailsCardLayout}
      beacon={selected}
      offline={!online}
      membership={roleFor(selected)}
      hostsRegular={Boolean(
        selected.regular_id && (getRegularHosts()[selected.regular_id] || (auth.userId && roleFor(selected)?.role === 'host')),
      )}
      busy={busy?.id === selected.id ? busy.action : null}
      userLocation={userLocation}
      qiblaOnMap={qiblaFor === selected.id}
      onToggleQibla={(bearing) => toggleQibla(selected, bearing)}
      onJoin={handleJoin}
      onLeave={handleLeave}
      onCancel={handleCancel}
      onDelay={handleDelay}
      onEdit={openEdit}
      onStopRegular={handleStopRegular}
      onShare={handleShare}
      onReport={handleReport}
      onNotifications={() => openPanel('notifications')}
      onClose={closeDetails}
    />
  );
  const details =
    mosque && extras && mode === 'browse' ? (
      <extras.MosqueDetails mosque={mosque} card={detailsCardLayout} userLocation={userLocation} onClose={closeDetails} />
    ) : (
      beaconDetails
    );
  const tapMosque = useEvent((tapped: Mosque) => {
    if (mode === 'browse') focusMosque(tapped);
    // Placing a pin: they mean the spot, not the mosque's details.
    else handleMapClick(tapped.coords);
  });
  const layers = useMemo(
    () =>
      extras && (
        <>
          <extras.WiderMap />
          <extras.MosqueMarkers selected={mosque} onSelect={tapMosque} />
          {qiblaFrom && <extras.QiblaLine from={qiblaFrom} />}
        </>
      ),
    [extras, mosque, tapMosque, qiblaFrom],
  );

  // While a jama'ah is being edited, its draft pin stands in for it.
  const onMap = useMemo(() => {
    // The one that's open stays on the map whatever's being filtered.
    const shown = selected && !visible.includes(selected) ? [...visible, selected] : visible;
    return editingId && mode !== 'browse' ? shown.filter((b) => b.id !== editingId) : shown;
  }, [visible, selected, editingId, mode]);
  const accountOpened = useEver(panel === 'account');
  const mineOpened = useEver(panel === 'mine');

  return (
    <div className="fixed inset-0">
      <main aria-label="Map" className="absolute inset-0 md:left-panel">
        <MapView
          start={startView}
          beacons={onMap}
          selectedId={selectedId}
          confirmId={confirmId}
          userLocation={userLocation}
          userAccuracy={geo.coords ? geo.accuracy : null}
          draftLocation={mode === 'create' || mode === 'adjust-pin' ? (draft?.coords ?? null) : null}
          draftLabel={draftLabel}
          onReady={handleReady}
          onSelect={focusBeacon}
          onMapClick={handleMapClick}
          onMove={handleMove}
          onDraftMove={handleDraftMove}
          dark={theme.pref === 'dark'}
          bottomInset={bottomInset}
          zoomButtons={panelLayout || (!showingDetails && panel === null)}
        >
          {layers}
        </MapView>
      </main>

      <TopBar
        demo={isDemoMode}
        theme={theme.pref}
        onToggleTheme={theme.toggle}
        onHelp={openHelp}
        onTimes={() => openPanel('times')}
        onMine={() => openPanel('mine')}
        onNotifications={pushOffered() ? () => openPanel('notifications') : undefined}
        onSearch={MAPTILER_KEY ? openSearch : undefined}
        account={accountsAvailable ? { signedIn: auth.userId !== null, onOpen: openAccount } : undefined}
      />

      {showLocationBanner && (
        <Banner
          onDismiss={() => setLocationBannerDismissed(true)}
          action={
            locationAllowed ? (
              <BannerButton onClick={() => setMode('set-location')}>Set location</BannerButton>
            ) : (
              <BannerButton onClick={shareLocation}>Use my location</BannerButton>
            )
          }
        >
          {locationAllowed && 'Location is off. '}
          {lastView ? 'This is where you last looked.' : 'This is central London.'}
        </Banner>
      )}
      {mode === 'set-location' && (
        <Banner action={<BannerButton onClick={() => setMode('browse')}>Cancel</BannerButton>}>
          Tap the map where you are.
        </Banner>
      )}
      {mode === 'adjust-pin' && (
        <Banner action={<BannerButton onClick={finishAdjustPin}>Done</BannerButton>}>
          Drag the pin, or tap the map, to mark the exact spot.{draft?.source === 'map' && MAPTILER_KEY && ' Far from here? Search for it first.'}
        </Banner>
      )}

      {mode === 'browse' && (panelLayout || panel === null) && (
        <button
          type="button"
          onClick={handleLocate}
          aria-label={locateLabel}
          title={locateLabel}
          style={{ '--sheet-height': bottomInset } as CSSProperties}
          className="fixed right-3.5 bottom-[calc(var(--sheet-height)+0.875rem)] [header:has([aria-expanded=true])~&]:invisible z-[1000] grid size-12 place-items-center rounded-full bg-card text-link shadow-float hover:bg-sand md:right-5 md:bottom-5"
        >
          {userLocation ? <LocateFixed className="size-5.5" /> : <LocateOff className="size-5.5" />}
        </button>
      )}

      <HomeSheet position={position} onPosition={changePosition} heights={heights} panel={panelLayout} tucked={mode !== 'browse' || panel !== null}>
        {/* Stays while the details are open, so it's where they left it. */}
        <div hidden={detailsInSheet} className="flex min-h-0 flex-1 flex-col">
          <NearbyList
            beacons={near.beacons}
            radiusKm={near.radiusKm}
            elsewhere={elsewhere}
            place={place && !elsewhere ? place.name : null}
            onClearPlace={clearPlace}
            when={when}
            onWhenChange={setWhen}
            laterCount={laterCount}
            status={status}
            updatedAt={updatedAt}
            onRetry={refresh}
            filterCount={countFilters(filters)}
            onOpenFilters={() => setPanel('filters')}
            onClearFilters={() => setFilters(NO_FILTERS)}
            measureFrom={place?.coords ?? userLocation}
            selectedId={selectedId}
            roleFor={roleFor}
            onSelect={focusBeacon}
            after={
              extras && (
                <extras.AroundHere
                  from={origin}
                  measured={!elsewhere && (place !== null || userLocation !== null)}
                  quiet={near.beacons.length === 0}
                  onOpenMosque={focusMosque}
                  onOpenTimes={() => openPanel('times')}
                />
              )
            }
          />
        </div>
        {!detailsCardLayout && details}
      </HomeSheet>
      {detailsCardLayout && details && (
        <section
          aria-labelledby="beacon-title"
          className="fixed top-5 right-5 z-[1050] flex max-h-[calc(100dvh-13rem)] w-[21.5rem] flex-col overflow-hidden rounded-[1.75rem] bg-paper shadow-2xl"
        >
          {details}
        </section>
      )}

      {/* Always at the bottom of the screen, however far the sheet is open. The details put their own button here. */}
      {mode === 'browse' && panel === null && (
        <div
          key={String(detailsInSheet)}
          id={detailsInSheet ? ACTIONS_ID : undefined}
          className="fixed inset-x-0 bottom-0 z-[1060] empty:hidden bg-paper px-3.5 pt-2 pb-[max(1.125rem,env(safe-area-inset-bottom))] md:right-auto md:w-panel md:px-5"
        >
          {!detailsInSheet && (
            <button
              type="button"
              onClick={openCreate}
              disabled={publishing}
              className="flex h-13.5 w-full items-center justify-center gap-2 rounded-[1.125rem] bg-brand text-[1.0625rem] font-semibold text-on-brand transition hover:bg-brand-strong active:scale-[0.98] disabled:opacity-70"
            >
              {publishing ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Plus className="size-5" strokeWidth={2.6} aria-hidden />}
              {publishing ? 'Publishing…' : draft && !editingId ? 'Carry on hosting' : "Host a Jama'ah"}
            </button>
          )}
        </div>
      )}

      {/* There's a draft from opening the form until it's published or cancelled, so what's typed survives being tucked away. */}
      {draft && (
        <HostForm
          key={formKey}
          open={mode === 'create'}
          offline={!online}
          initial={editing}
          hostingAs={auth.userId ? { name: auth.profile?.show_name ? (auth.profile.display_name ?? null) : null } : undefined}
          onSignIn={accountsAvailable ? openAccount : undefined}
          coords={draft.coords}
          pinSource={draft.source}
          gpsAccuracy={draft.accuracy ?? null}
          error={submitError}
          onAdjustPin={startAdjustPin}
          onUseLocation={locationAllowed ? undefined : shareLocation}
          onPlace={pickSavedPlace}
          onManagePlaces={() => openPlaces(true)}
          onPreview={setDraftLabel}
          onReady={markFormReady}
          onCancel={cancelCreate}
          onPutAside={() => setMode('browse')}
          onSubmit={handleSubmit}
        />
      )}

      {pushNudge && !(pushNudge === 'host-waiting' && showingDetails) && mode === 'browse' && panel === null && (
        <PushNudge
          hosting={pushNudge !== 'attendee'}
          onOpen={() => {
            closePushNudge();
            openPanel('notifications');
          }}
          onDismiss={closePushNudge}
        />
      )}
      {installNudgeOpen && mode === 'browse' && !showingDetails && <InstallNudge onDismiss={closeInstallNudge} />}

      {accountOpened && (
        <AccountSheet
          open={panel === 'account'}
          auth={auth}
          onClose={closePanel}
          onOpenMine={() => setPanel('mine')}
          onOpenReports={openReports}
          notify={notify}
        />
      )}
      {mineOpened && (
        <MyJamaahsSheet
          open={panel === 'mine'}
          userId={auth.userId}
          loaded={live}
          offline={!online}
          onSignIn={accountsAvailable ? openAccount : undefined}
          onClose={closePanel}
          onSelect={openFromMine}
          onStopRegular={stopRegular}
          onOpenPlaces={() => openPlaces(false)}
          notify={notify}
        />
      )}

      {panel === 'filters' && <FilterSheet filters={filters} onChange={setFilters} count={near.beacons.length} onClose={closePanel} />}
      {panel === 'search' && <SearchSheet near={centre} offline={!online} onPick={pickPlace} onClose={closeSearch} />}
      {panel === 'times' && (
        <PrayerTimesSheet
          coords={origin}
          where={place && !elsewhere ? place.name : userLocation && !elsewhere ? 'where you are' : 'the middle of the map'}
          onClose={closePanel}
        />
      )}
      {panel === 'places' && (
        <PlacesSheet userId={auth.userId} offline={!online} onSignIn={accountsAvailable ? openAccount : undefined} onClose={closePlaces} />
      )}
      {panel === 'notifications' && <NotificationsSheet offline={!online} onClose={closePanel} notify={notify} />}
      {panel === 'ended' && gone && (
        <EndedSheet
          gone={gone}
          onOpen={openFromMine}
          onNotifications={() => setPanel('notifications')}
          onNearby={(was) =>
            was && !userLocation
              ? pickPlace({ id: '', name: was.location_name, detail: '', coords: [was.latitude, was.longitude], zoom: 15 })
              : closePanel()
          }
          onClose={closePanel}
        />
      )}
      {panel === 'reports' && (
        <ReportsSheet userId={auth.userId} onSignIn={openAccount} onNotifications={() => setPanel('notifications')} onClose={closePanel} notify={notify} />
      )}
      {panel === 'help' && <HelpSheet onClose={closePanel} notifications={pushOffered()} onTrial={pushInTrial ? startTrial : undefined} />}
      {welcomeOpen && <Welcome onDone={finishWelcome} />}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
