import { ChevronRight, Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNow } from '../hooks/useNow';
import { formatWalk } from '../lib/geo';
import { closestMosques, type Mosque } from '../lib/mosques';
import { getPrayerSettings } from '../lib/prayerSettings';
import { prayerLabel, prayerNow } from '../lib/prayerTimes';
import { formatWait, minutesUntil } from '../lib/stage';
import { formatClock } from '../lib/time';
import type { Coords } from '../lib/types';

const FEW = 3;
const MORE = 10;

interface Props {
  /** What the list is about. */
  from: Coords;
  /** `from` is somewhere people set out from, not just the middle of the map. */
  measured: boolean;
  /** No jama'ahs are on, so there's room to help with more. */
  quiet: boolean;
  onOpenMosque: (mosque: Mosque) => void;
  onOpenTimes: () => void;
}

/** Below the jama'ahs: the closest mosques and, when nothing is on, the next prayer. */
export function AroundHere({ from, measured, quiet, onOpenMosque, onOpenTimes }: Props) {
  const [all, setAll] = useState(false);
  const closest = useMemo(() => closestMosques(from, MORE), [from]);
  const shown = all ? closest : closest.slice(0, FEW);

  return (
    <div className="space-y-4 pt-3 pb-2">
      {quiet && <NextPrayer coords={from} onOpen={onOpenTimes} />}
      {closest.length > 0 && (
        <section aria-labelledby="mosques-title">
          <h3 id="mosques-title" className="px-1.5 pb-2 text-sm font-semibold text-muted">
            Closest mosques
          </h3>
          <ul className="divide-y divide-line rounded-[1.125rem] border border-line bg-card">
            {shown.map(({ mosque, metres }) => (
              <li key={mosque.id}>
                <button type="button" data-mosque={mosque.id} onClick={() => onOpenMosque(mosque)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9375rem] font-semibold">{mosque.name}</span>
                    {mosque.address && <span className="block truncate text-[0.8125rem] text-muted">{mosque.address}</span>}
                  </span>
                  {measured && <span className="shrink-0 text-[0.8125rem] text-muted">{formatWalk(metres)}</span>}
                  <ChevronRight className="size-4.5 shrink-0 text-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {!all && closest.length > FEW && (
            <button type="button" onClick={() => setAll(true)} className="mt-1 h-11 w-full rounded-2xl text-sm font-semibold text-link">
              Show more mosques
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function NextPrayer({ coords, onOpen }: { coords: Coords; onOpen: () => void }) {
  const now = useNow(10_000);
  const prayer = prayerNow(coords, new Date(now), getPrayerSettings(coords).settings);
  if (!prayer) return null;
  const { sunrise, next } = prayer;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-[1.125rem] bg-soon px-3.5 py-3 text-left text-on-soon">
      <Clock className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">
          {prayerLabel(next.name)} begins at {formatClock(next.at)}
        </span>
        <span className="block text-[0.8125rem]">
          In {formatWait(minutesUntil(next.at.toISOString(), now))}
          {sunrise && `. Fajr ends at sunrise, ${formatClock(sunrise)}`}
        </span>
      </span>
      <ChevronRight className="size-4.5 shrink-0" aria-hidden />
    </button>
  );
}
