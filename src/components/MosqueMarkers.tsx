import { divIcon } from 'leaflet';
import { memo, useMemo, useState } from 'react';
import { Marker, useMap, useMapEvents } from 'react-leaflet';
import { DRAW_AHEAD } from '../lib/cluster';
import { MOSQUES, thin, type Mosque } from '../lib/mosques';

/** Further out there are too many, and they'd hide the streets. */
const FROM_ZOOM = 13;
const APART_PX = 40;

const icon = (selected: boolean) =>
  divIcon({
    className: 'mosque-icon',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<div class="mosque-dot${selected ? ' selected' : ''}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5c.5 1.6 1.4 2.5 2.8 3.6C16.7 7.5 18 9 18 11.2V12H6v-.8C6 9 7.3 7.5 9.2 6.1 10.6 5 11.5 4.1 12 2.5ZM5 13.5h14V21h-5v-2.5a2 2 0 0 0-4 0V21H5v-7.5Z"/></svg></div>`,
  });
const ICON = icon(false);
const SELECTED_ICON = icon(true);

interface MarkerProps {
  mosque: Mosque;
  selected: boolean;
  onSelect: (mosque: Mosque) => void;
}

const MosqueMarker = memo(function MosqueMarker({ mosque, selected, onSelect }: MarkerProps) {
  return (
    <Marker
      position={mosque.coords}
      title={mosque.name}
      icon={selected ? SELECTED_ICON : ICON}
      // Under the jama'ahs. Not a stop for keyboards: there can be dozens, and the list has them.
      zIndexOffset={selected ? 400 : -1000}
      keyboard={false}
      eventHandlers={{ click: () => onSelect(mosque) }}
    />
  );
});

/** The mosques on or near the screen, leaving out any too close together to tell apart until zoomed in. */
export function MosqueMarkers({ selected, onSelect }: { selected: Mosque | null; onSelect: (mosque: Mosque) => void }) {
  const map = useMap();
  const look = () => ({ zoom: map.getZoom(), bounds: map.getBounds().pad(DRAW_AHEAD) });
  const [view, setView] = useState(look);
  useMapEvents({ moveend: () => setView(look()) });

  // Which ones make way depends on the zoom but not the position, so they don't come and go while panning.
  const spaced = useMemo(() => {
    if (view.zoom < FROM_ZOOM) return [];
    const placed = MOSQUES.map((mosque) => {
      const { x, y } = map.project(mosque.coords, view.zoom);
      return { mosque, x, y };
    });
    return thin(placed, APART_PX).map((p) => p.mosque);
  }, [map, view.zoom]);

  const shown = spaced.filter((m) => m.id !== selected?.id && view.bounds.contains(m.coords));
  return (
    <>
      {(selected ? [...shown, selected] : shown).map((mosque) => (
        <MosqueMarker key={mosque.id} mosque={mosque} selected={mosque === selected} onSelect={onSelect} />
      ))}
    </>
  );
}
