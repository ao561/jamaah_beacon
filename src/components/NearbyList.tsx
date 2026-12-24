import { BadgeCheck, RefreshCw, WifiOff } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNow } from '../hooks/useNow';
import { SALAH_LABELS } from '../lib/config';
import { distanceMeters, formatWalk } from '../lib/geo';
import type { Membership } from '../lib/memberships';
import { WIDEST_KM } from '../lib/nearby';
import { formatWait, getStage, minutesUntil, type Stage } from '../lib/stage';
import { formatAgo, formatClock, formatDays } from '../lib/time';
import { SALAH_NAMES, type Beacon, type Coords, type SalahName } from '../lib/types';
import { Logo } from './Logo';

export type SalahFilter = SalahName | 'All';
/** Something to say above (or instead of) the list. */
export type ListStatus = 'loading' | 'empty' | 'truncated' | 'error' | 'offline';

type Sort = 'soonest' | 'nearest';

/** Rows are added this many at a time as they're scrolled to. */
const PAGE = 15;
/** With fewer than this, sorting isn't worth the space. */
const WORTH_SORTING = 4;

interface Props {
  /** Those within `radiusKm`, after the filter. */
  beacons: Beacon[];
  radiusKm: number;
  /** The map is somewhere else than the person. */
  elsewhere: boolean;
  status: ListStatus | null;
  /** When the beacons on show were last known to be right, or null if there are none. */
  updatedAt: number | null;
  onRetry: () => void;
  filter: SalahFilter;
  onFilterChange: (filter: SalahFilter) => void;
  /** Jumu'ah only matters on Fridays or when there's one on. */
  showJumuah: boolean;
  userLocation: Coords | null;
  selectedId: string | null;
  roleFor: (beacon: Beacon) => Membership | undefined;
  onSelect: (beacon: Beacon) => void;
}

export function NearbyList(props: Props) {
  const { beacons, radiusKm, elsewhere, status, updatedAt, onRetry, filter, onFilterChange, showJumuah, userLocation, selectedId, roleFor, onSelect } = props;
  const now = useNow(15_000);
  const [sort, setSort] = useState<Sort>('soonest');
  const [shown, setShown] = useState(PAGE);
  const byDistance = sort === 'nearest' && userLocation !== null;

  const rows = useMemo(
    () =>
      beacons
        .map((beacon) => ({
          beacon,
          metres: userLocation ? distanceMeters(userLocation, [beacon.latitude, beacon.longitude]) : null,
          starts: Date.parse(beacon.iqamah_time),
        }))
        .sort((a, b) => (byDistance ? a.metres! - b.metres! : a.starts - b.starts)),
    [beacons, userLocation, byDistance],
  );

  const name = filter === 'All' ? '' : `${SALAH_LABELS[filter]} `;
  const title =
    status === 'loading'
      ? "Finding jama'ahs…"
      : `${rows.length || 'No'} ${name}jama'ah${rows.length === 1 ? '' : 's'} ${elsewhere ? 'in this area' : 'nearby'}`;

  return (
    <>
      <div className="flex shrink-0 items-baseline justify-between gap-3 px-5 pb-3">
        <h2 className="text-[1.375rem] leading-tight font-semibold" aria-live="polite">
          {title}
        </h2>
        <span className="shrink-0 text-sm text-muted">{status === 'offline' ? 'Offline' : `within ${radiusKm} km`}</span>
      </div>

      {/* Runs past the edges when the names don't fit. */}
      <div role="group" aria-label="Filter by prayer" className="flex shrink-0 touch-pan-x gap-1.5 overflow-x-auto px-5 pt-0.5 pb-3 [scrollbar-width:none]">
        {(['All', ...SALAH_NAMES.filter((n) => n !== 'Jumuah' || showJumuah)] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => onFilterChange(option)}
            className={`h-10 shrink-0 rounded-full border px-2.5 text-sm md:px-3 font-medium ${
              filter === option ? 'border-ink bg-ink text-paper' : 'border-handle hover:bg-sand'
            }`}
          >
            {option === 'All' ? option : SALAH_LABELS[option]}
          </button>
        ))}
      </div>

      <div className="sheet-scroll min-h-0 flex-1 px-3.5 [--sheet-foot:6rem]">
        {(status === 'offline' || status === 'error' || status === 'truncated') && (
          <Notice status={status} updatedAt={updatedAt} onRetry={onRetry} />
        )}
        {status === 'loading' && <Placeholders />}
        {rows.length === 0 && status !== 'loading' && status !== 'offline' && status !== 'error' && (
          <Empty filtered={filter !== 'All'} name={name} onShowAll={() => onFilterChange('All')} />
        )}

        {userLocation && rows.length >= WORTH_SORTING && (
          <div role="group" aria-label="Sort" className="-mt-1 mb-1 flex items-center justify-end text-sm">
            {(['soonest', 'nearest'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={sort === option}
                onClick={() => setSort(option)}
                className={`h-9 rounded-full px-2.5 ${sort === option ? 'font-semibold text-link underline decoration-2 underline-offset-4' : 'text-muted'}`}
              >
                {option === 'soonest' ? 'Soonest' : 'Nearest'}
              </button>
            ))}
          </div>
        )}

        <ul className="space-y-2">
          {rows.slice(0, shown).map(({ beacon, metres }) => (
            <Row
              key={beacon.id}
              beacon={beacon}
              stage={getStage(beacon, now)}
              wait={beacon.pending ? 'Publishing…' : formatWait(minutesUntil(beacon.iqamah_time, now))}
              walk={metres === null ? null : formatWalk(metres)}
              role={roleFor(beacon)?.role}
              selected={beacon.id === selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
        {rows.length > shown && <More key={shown} onMore={() => setShown((n) => n + PAGE * 2)} />}
      </div>
    </>
  );
}

const STAGE_CLASSES: Record<Stage, string> = {
  later: 'bg-sand text-ink',
  soon: 'bg-soon text-on-soon',
  now: 'bg-now text-on-now',
  ended: 'bg-sand text-muted',
};

interface RowProps {
  beacon: Beacon;
  stage: Stage;
  wait: string;
  walk: string | null;
  role: Membership['role'] | undefined;
  selected: boolean;
  onSelect: (beacon: Beacon) => void;
}

const Row = memo(function Row({ beacon, stage, wait, walk, role, selected, onSelect }: RowProps) {
  const days = beacon.repeat_days?.length ? formatDays(beacon.repeat_days) : null;
  const details = [role === 'attendee' ? "You're going" : role ? "You're hosting" : null, walk, `${beacon.attendee_count} going`, days];
  return (
    <li>
      <button
        type="button"
        data-beacon={beacon.id}
        aria-current={selected || undefined}
        onClick={() => onSelect(beacon)}
        className={`flex w-full flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-[1.125rem] border bg-card px-3.5 py-3 text-left ${
          selected ? 'border-link ring-1 ring-link' : 'border-line hover:border-handle'
        }`}
      >
        <span className="w-16.5 shrink-0">
          <span className="block text-[1.3125rem] leading-tight font-semibold">{formatClock(beacon.iqamah_time)}</span>
          <span className="mt-0.5 block text-[0.8125rem] text-muted">{SALAH_LABELS[beacon.salah_name]}</span>
        </span>
        {/* When there's no room for all three, the status drops below. */}
        <span className="min-w-0 grow basis-24">
          <span className="flex items-center gap-1">
            <span className="truncate text-[0.9375rem] font-semibold">{beacon.location_name}</span>
            {beacon.host_verified && <BadgeCheck className="size-4 shrink-0 text-link" aria-label="Verified host" />}
          </span>
          <span className="mt-0.5 block text-[0.8125rem] text-muted">{details.filter(Boolean).join(' · ')}</span>
        </span>
        <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-[0.8125rem] font-semibold ${STAGE_CLASSES[stage]}`}>
          {stage === 'now' ? 'Praying now' : wait}
        </span>
      </button>
    </li>
  );
});

/** Asks for more rows when it comes into view; also a button, for keyboards and screen readers. */
function More({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && onMore(), { rootMargin: '300px' });
    seen.observe(ref.current!);
    return () => seen.disconnect();
    // A new one is made for each page (see its key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <button ref={ref} type="button" onClick={onMore} className="mt-2 h-12 w-full rounded-2xl font-semibold text-link">
      Show more
    </button>
  );
}

function Notice({ status, updatedAt, onRetry }: { status: 'offline' | 'error' | 'truncated'; updatedAt: number | null; onRetry: () => void }) {
  const now = useNow(30_000);
  const age = updatedAt === null ? null : formatAgo(now - updatedAt);
  const box = (children: ReactNode) => (
    <div role="status" className="mb-2 flex items-center gap-3 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
      {children}
    </div>
  );
  if (status === 'truncated') return box("There are more than fit here. Zoom in to see them all.");
  if (status === 'offline') {
    return box(
      <>
        <WifiOff className="size-5 shrink-0 text-muted" aria-hidden />
        <span>
          <strong className="font-semibold">You're offline.</strong>{' '}
          {age ? `Last updated ${age}. ` : "We'll load jama'ahs once you're back. "}
          Joining and hosting have to wait.
        </span>
      </>,
    );
  }
  return box(
    <>
      <span className="flex-1">{age ? `Couldn't update. Last updated ${age}.` : "Couldn't load jama'ahs. Check your signal."}</span>
      <button type="button" onClick={onRetry} className="flex h-10 items-center gap-1.5 rounded-full bg-card px-3.5 font-semibold text-link">
        <RefreshCw className="size-4" aria-hidden /> Retry
      </button>
    </>,
  );
}

function Empty({ filtered, name, onShowAll }: { filtered: boolean; name: string; onShowAll: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 pt-3 text-center">
      <Logo className="size-12 opacity-90" />
      <p className="mt-3 font-semibold">
        No {name}jama'ahs within {WIDEST_KM} km right now
      </p>
      {filtered ? (
        <button type="button" onClick={onShowAll} className="mt-2 h-11 rounded-full bg-sand px-5 text-sm font-semibold text-link">
          Show all prayers
        </button>
      ) : (
        <p className="mt-1 text-sm text-muted">Host the first one and people nearby will see it here.</p>
      )}
    </div>
  );
}

/** Keep in step with the ones in index.html. */
function Placeholders() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-17.5 rounded-[1.125rem] border border-line bg-card" />
      ))}
    </div>
  );
}
