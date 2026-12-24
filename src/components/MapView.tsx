import { divIcon, latLng, latLngBounds, point, type Map as LeafletMap, type Marker as LeafletMarker } from 'leaflet';
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AttributionControl, Circle, MapContainer, Marker, Polyline, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import { useNow } from '../hooks/useNow';
import { cluster, NO_CLUSTER_ZOOM, type Cluster } from '../lib/cluster';
import { SALAH_LABELS } from '../lib/config';
import type { MapView as View } from '../lib/lastSeen';
import { beaconIcon, draftIcon, groupIcon, userIcon } from '../lib/markerIcons';
import { destinationPoint, qiblaBearing } from '../lib/qibla';
import { getStage, pinLabel, type Stage } from '../lib/stage';
import { FAILURES_BEFORE_SWITCHING, tileSources } from '../lib/tiles';
import type { Beacon, Coords } from '../lib/types';

interface Props {
  /** Where to open the map. Later changes are ignored. */
  start: View;
  beacons: Beacon[];
  selectedId: string | null;
  confirmId: string | null;
  userLocation: Coords | null;
  userAccuracy: number | null;
  draftLocation: Coords | null;
  /** What the draft pin says, once there's something to say. */
  draftLabel: string | null;
  /** Draw the qibla direction from this point. */
  qiblaFrom: Coords | null;
  onReady: (map: LeafletMap | null) => void;
  onSelect: (beacon: Beacon) => void;
  onMapClick: (coords: Coords) => void;
  onMove: (map: LeafletMap) => void;
  onDraftMove: (coords: Coords) => void;
  dark: boolean;
  /** How much of the bottom is behind the sheet (a CSS length), to keep the map's buttons above it. */
  bottomInset: string;
  zoomButtons: boolean;
}

const QIBLA_LINE_PX = 150;

/** A short line towards Makkah. Only the start of the great circle is straight on the map, so keep it short. */
function QiblaLine({ from }: { from: Coords }) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const bearing = qiblaBearing(from);
  // Web Mercator: metres per pixel at this latitude and zoom.
  const metresPerPx = (156543.03392 * Math.cos((from[0] * Math.PI) / 180)) / 2 ** zoom;
  const to = destinationPoint(from, bearing, QIBLA_LINE_PX * metresPerPx);
  const arrow = divIcon({
    className: 'beacon-icon',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div class="qibla-arrow" style="transform: rotate(${bearing}deg)"></div>`,
  });

  return (
    <>
      <Polyline positions={[from, to]} interactive={false} pathOptions={{ className: 'qibla-line', weight: 4, dashArray: '8 8', opacity: 0.9 }} />
      <Marker position={to} icon={arrow} interactive={false} keyboard={false} />
    </>
  );
}

/** Set on the buttons themselves: on anything bigger, every pin would be restyled as the sheet moves. */
function BottomInset({ css }: { css: string }) {
  const map = useMap();
  useLayoutEffect(() => {
    map.getContainer().querySelector<HTMLElement>('.leaflet-control-container')?.style.setProperty('--sheet-height', css);
  }, [map, css]);
  return null;
}

function MapEvents({ onClick, onMove }: { onClick: (coords: Coords) => void; onMove: (map: LeafletMap) => void }) {
  const map = useMapEvents({
    click: (e) => onClick([e.latlng.lat, e.latlng.lng]),
    moveend: () => onMove(map),
  });
  return null;
}

interface BeaconMarkerProps {
  beacon: Beacon;
  stage: Stage;
  label: string;
  selected: boolean;
  confirm: boolean;
  onSelect: (beacon: Beacon) => void;
}

const BeaconMarker = memo(function BeaconMarker({ beacon, stage, label, selected, confirm, onSelect }: BeaconMarkerProps) {
  const title = `${SALAH_LABELS[beacon.salah_name]} at ${beacon.location_name}`;
  return (
    <Marker
      // react-leaflet can't update a marker's title in place, so an edited title remounts it.
      key={title}
      position={[beacon.latitude, beacon.longitude]}
      title={title}
      zIndexOffset={selected ? 500 : 0}
      icon={beaconIcon({
        label,
        stage,
        count: beacon.attendee_count,
        regular: Boolean(beacon.repeat_days?.length),
        selected,
        pending: Boolean(beacon.pending),
        confirm,
      })}
      eventHandlers={{ click: () => onSelect(beacon) }}
    />
  );
});

interface Placed {
  id: string;
  x: number;
  y: number;
  beacon: Beacon;
  stage: Stage;
}

function GroupMarker({ group }: { group: Cluster<Placed> }) {
  const map = useMap();
  const points = group.items.map(({ beacon }) => latLng(beacon.latitude, beacon.longitude));
  const bounds = latLngBounds(points);
  const title = `${points.length} jama'ahs here. Zoom in to see them.`;
  return (
    <Marker
      key={title}
      position={bounds.getCenter()}
      title={title}
      icon={groupIcon(points.length, group.items.some((i) => i.stage === 'now'))}
      eventHandlers={{
        // Always at least one step in, and no further than it takes to show every pin.
        click: () => {
          const fits = map.getBoundsZoom(bounds, false, point(80, 200));
          map.flyTo(bounds.getCenter(), Math.min(NO_CLUSTER_ZOOM, Math.max(fits, map.getZoom() + 1)), { duration: 0.5 });
        },
      }}
    />
  );
}

/** How far past the screen's edges to draw pins, as a share of its size, so they're there while dragging. */
const DRAW_AHEAD = 0.5;

type BeaconMarkersProps = Pick<Props, 'beacons' | 'selectedId' | 'confirmId' | 'onSelect'>;

/** Draws only the pins on or near the screen, grouping those that would overlap. */
function BeaconMarkers({ beacons, selectedId, confirmId, onSelect }: BeaconMarkersProps) {
  const map = useMap();
  // The pins count down in minutes.
  const now = useNow(10_000);
  const [view, setView] = useState(() => ({ zoom: map.getZoom(), bounds: map.getBounds().pad(DRAW_AHEAD) }));
  useMapEvents({ moveend: () => setView({ zoom: map.getZoom(), bounds: map.getBounds().pad(DRAW_AHEAD) }) });

  const { groups, singles } = useMemo(() => {
    const placed = beacons.map((beacon): Placed => {
      const { x, y } = map.project([beacon.latitude, beacon.longitude], view.zoom);
      return { id: beacon.id, x, y, beacon, stage: getStage(beacon, now) };
    });
    // The ones someone is dealing with are always shown by themselves.
    const alone = (p: Placed) => p.id === selectedId || p.id === confirmId || Boolean(p.beacon.pending);
    const { groups, singles } = cluster(placed.filter((p) => !alone(p)), view.zoom);
    return { groups, singles: [...singles, ...placed.filter(alone)] };
  }, [map, beacons, now, selectedId, confirmId, view.zoom]);

  const drawn = ({ beacon }: Placed) => view.bounds.contains([beacon.latitude, beacon.longitude]);
  return (
    <>
      {groups.filter((g) => g.items.some(drawn)).map((g) => (
        <GroupMarker key={g.key} group={g} />
      ))}
      {singles.filter(drawn).map(({ id, beacon, stage }) => (
        <BeaconMarker
          key={id}
          beacon={beacon}
          stage={stage}
          label={pinLabel(beacon, now)}
          selected={id === selectedId}
          confirm={id === confirmId}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

/** Memoised: pass stable handlers, so the map only re-renders when something on it changes. */
export const MapView = memo(function MapView({
  start,
  beacons,
  selectedId,
  confirmId,
  userLocation,
  userAccuracy,
  draftLocation,
  draftLabel,
  qiblaFrom,
  onReady,
  onSelect,
  onMapClick,
  onMove,
  onDraftMove,
  dark,
  bottomInset,
  zoomButtons,
}: Props) {
  const [failedSources, setFailedSources] = useState(0);
  const failures = useRef(0);
  const sources = tileSources(dark);
  const tiles = sources[failedSources % sources.length];
  const tileEvents = useMemo(
    () => ({
      tileload: () => {
        failures.current = 0;
      },
      tileerror: () => {
        // Offline, every provider fails.
        if (!navigator.onLine || ++failures.current < FAILURES_BEFORE_SWITCHING) return;
        failures.current = 0;
        setFailedSources((n) => n + 1);
      },
    }),
    [],
  );
  return (
    <MapContainer
      ref={onReady}
      center={start.centre}
      zoom={start.zoom}
      zoomControl={false}
      attributionControl={false}
      className="h-full w-full"
    >
      {/* Before the images: it only takes back the credit of layers it saw arrive. */}
      <AttributionControl position="bottomleft" prefix={false} />
      <TileLayer
        // Keyed on the URL: react-leaflet doesn't swap a tile layer's source in place.
        key={tiles.url}
        url={tiles.url}
        attribution={tiles.attribution}
        tileSize={tiles.tileSize}
        zoomOffset={tiles.zoomOffset}
        className={tiles.recolourInDark ? 'recolour-in-dark' : undefined}
        maxZoom={19}
        eventHandlers={tileEvents}
      />
      {zoomButtons && <ZoomControl position="bottomright" />}
      <BottomInset css={bottomInset} />
      <MapEvents onClick={onMapClick} onMove={onMove} />

      {userLocation && (
        <>
          {userAccuracy !== null && userAccuracy < 500 && (
            <Circle
              center={userLocation}
              radius={userAccuracy}
              interactive={false}
              pathOptions={{ color: '#2563eb', weight: 1, fillOpacity: 0.08 }}
            />
          )}
          <Marker position={userLocation} icon={userIcon} interactive={false} keyboard={false} zIndexOffset={-500} />
        </>
      )}

      <BeaconMarkers beacons={beacons} selectedId={selectedId} confirmId={confirmId} onSelect={onSelect} />

      {qiblaFrom && <QiblaLine from={qiblaFrom} />}

      {draftLocation && (
        <Marker
          position={draftLocation}
          icon={draftIcon(draftLabel)}
          draggable
          autoPan
          zIndexOffset={1000}
          title="Drag to the exact spot"
          eventHandlers={{
            dragend: (e) => {
              const { lat, lng } = (e.target as LeafletMarker).getLatLng();
              onDraftMove([lat, lng]);
            },
          }}
        />
      )}
    </MapContainer>
  );
});
