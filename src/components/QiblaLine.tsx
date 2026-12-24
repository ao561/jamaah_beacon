import { divIcon } from 'leaflet';
import { useState } from 'react';
import { Marker, Polyline, useMap, useMapEvents } from 'react-leaflet';
import { destinationPoint, qiblaBearing } from '../lib/qibla';
import type { Coords } from '../lib/types';

const QIBLA_LINE_PX = 150;

/** A short line towards Makkah. Only the start of the great circle is straight on the map, so keep it short. */
export function QiblaLine({ from }: { from: Coords }) {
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
