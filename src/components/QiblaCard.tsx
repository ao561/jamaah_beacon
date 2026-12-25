import { Compass, MapIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCompass } from '../hooks/useCompass';
import { getPlatform } from '../lib/install';
import { angleDiff, compassPoint, distanceToKaabaKm, qiblaBearing } from '../lib/qibla';
import type { Coords } from '../lib/types';

const ALIGNED_DEG = 5;

interface Props {
  coords: Coords;
  showingOnMap: boolean;
  onToggleMap: (bearing: number) => void;
}

export function QiblaCard({ coords, showingOnMap, onToggleMap }: Props) {
  const bearing = qiblaBearing(coords);
  const compass = useCompass();
  const live = compass.status === 'on' && compass.heading !== null;
  // Phones only: laptops don't have a compass.
  const canUseCompass = getPlatform() !== 'desktop';

  const offBy = live ? angleDiff(bearing, compass.heading!) : null;
  const aligned = offBy !== null && Math.abs(offBy) <= ALIGNED_DEG;

  // A short buzz on lining up, once per alignment.
  const wasAligned = useRef(false);
  useEffect(() => {
    if (aligned && !wasAligned.current) navigator.vibrate?.(40);
    wasAligned.current = aligned;
  }, [aligned]);

  // Turn the sensor off when this card goes away.
  const { stop } = compass;
  useEffect(() => stop, [stop]);

  return (
    <div
      className={`rounded-[1.125rem] border p-3.5 ${aligned ? 'border-link bg-soon ring-1 ring-link' : 'border-line bg-card'}`}
    >
      <div className="flex items-center gap-3">
        <Dial bearing={bearing} heading={live ? compass.heading : null} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">Qibla</p>
          {live ? (
            <p className={`font-semibold ${aligned ? 'text-on-soon' : ''}`}>
              {aligned
                ? "You're facing the qibla"
                : `Turn ${offBy! > 0 ? 'right' : 'left'} ${Math.round(Math.abs(offBy!))}°`}
            </p>
          ) : (
            <p className="font-semibold">
              {Math.round(bearing)}° from north
            </p>
          )}
          <p className="text-sm text-muted first-letter:uppercase">
            {compassPoint(bearing)}, {Math.round(distanceToKaabaKm(coords)).toLocaleString()} km to Makkah
          </p>
        </div>
      </div>

      {live && compass.poorAccuracy && (
        <p className="mt-2 text-sm">
          Compass accuracy is low. Move your phone in a figure-8 to calibrate, away from metal and electronics.
        </p>
      )}
      {compass.status === 'denied' && (
        <p className="mt-2 text-sm text-muted">
          Compass access was blocked. Allow motion &amp; orientation access for this site in your browser settings.
        </p>
      )}
      {compass.status === 'unsupported' && (
        <p className="mt-2 text-sm text-muted">
          This device doesn't report a compass heading. Use the line on the map instead.
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onToggleMap(bearing)}
          aria-pressed={showingOnMap}
          className={`flex flex-1 items-center justify-center gap-1.5 h-11 rounded-[0.875rem] text-sm font-semibold ${
            showingOnMap
              ? 'bg-brand text-on-brand'
              : 'bg-sand text-link'
          }`}
        >
          <MapIcon className="size-4" /> {showingOnMap ? 'Showing on map' : 'Show on map'}
        </button>
        {canUseCompass && (
          <button
            type="button"
            disabled={compass.status === 'asking'}
            onClick={() => (compass.status === 'on' || compass.status === 'starting' ? compass.stop() : void compass.start())}
            aria-pressed={live}
            className={`flex flex-1 items-center justify-center gap-1.5 h-11 rounded-[0.875rem] text-sm font-semibold ${
              live
                ? 'bg-brand text-on-brand'
                : 'bg-sand text-link'
            }`}
          >
            <Compass className="size-4" />
            {compass.status === 'asking'
              ? 'Allow compass…'
              : compass.status === 'starting'
                ? 'Starting…'
                : live
                  ? 'Stop compass'
                  : 'Use compass'}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A compass dial. Static: north up, needle at the qibla bearing. Live: the dial turns so its
 * N tracks real north, so the needle always points at the qibla in the real world.
 */
function Dial({ bearing, heading }: { bearing: number; heading: number | null }) {
  const rotation = heading === null ? 0 : -heading;
  return (
    <svg
      viewBox="0 0 64 64"
      className="size-16 shrink-0"
      role="img"
      aria-label={`Qibla is ${Math.round(bearing)} degrees from north`}
    >
      <g style={{ transform: `rotate(${rotation}deg)`, transformOrigin: '32px 32px', transition: 'transform 120ms linear' }}>
        <circle cx="32" cy="32" r="30" className="fill-sand stroke-handle" strokeWidth="2" />
        {[0, 90, 180, 270].map((a) => (
          <line
            key={a}
            x1="32"
            y1="4"
            x2="32"
            y2="9"
            className="stroke-muted"
            strokeWidth="2"
            transform={`rotate(${a} 32 32)`}
          />
        ))}
        <text x="32" y="17" textAnchor="middle" className="fill-muted text-[9px] font-bold">
          N
        </text>
        <g transform={`rotate(${bearing} 32 32)`}>
          <path
            d="M32 9 L37 33 L32 30 L27 33 Z"
            className="fill-link"
          />
          <circle cx="32" cy="32" r="3" className="fill-ink" />
        </g>
      </g>
    </svg>
  );
}
