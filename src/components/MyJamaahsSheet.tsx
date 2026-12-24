import { Bookmark, ChevronRight, LoaderCircle, Repeat, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getMyJamaahs, restartRegular, type MyJamaahs, type RegularSummary } from '../lib/account';
import { SALAH_LABELS } from '../lib/config';
import { dayName, formatClock, formatDays, getStatus } from '../lib/time';
import type { Prayer, SalahName } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { FollowedList } from './FollowedList';
import { CARD, SheetHeader } from './ui';

interface Props {
  open: boolean;
  /** Null when signed out: then there's only what's on this phone. */
  userId: string | null;
  offline: boolean;
  /** Omitted when there are no accounts. */
  onSignIn?: () => void;
  onClose: () => void;
  /** Open a beacon on the map. */
  onSelect: (beacon: Prayer) => void;
  onStopRegular: (regularId: string) => Promise<void>;
  onOpenPlaces: () => void;
  notify: (tone: 'success' | 'error', text: string) => void;
}

export function MyJamaahsSheet({ open, userId, offline, onSignIn, onClose, onSelect, onStopRegular, onOpenPlaces, notify }: Props) {
  const [data, setData] = useState<MyJamaahs | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getMyJamaahs());
    } catch (err) {
      console.error('Failed to load my jamaahs', err);
      notify('error', "Couldn't load your jama'ahs.");
    }
  }, [notify]);

  useEffect(() => {
    if (open && userId) void load();
  }, [open, userId, load]);

  const toggleRegular = async (regular: RegularSummary) => {
    setBusyId(regular.id);
    try {
      if (regular.active) await onStopRegular(regular.id);
      else await restartRegular(regular.id);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : "Couldn't update it.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} labelledBy="mine-title">
      <div className="space-y-6">
        <SheetHeader id="mine-title" title="My jama'ahs" onClose={onClose} />

        {open && <FollowedList userId={userId} offline={offline} onSignIn={onSignIn} onSelect={onSelect} />}

        {!userId ? (
          onSignIn && (
            <p className="text-sm text-muted">
              <button type="button" onClick={onSignIn} className="min-h-6 font-semibold text-link underline underline-offset-4">
                Sign in
              </button>{' '}
              to see the ones you host and join here too.
            </p>
          )
        ) : !data ? (
          <div className="grid h-32 place-items-center">
            <LoaderCircle className="size-5 animate-spin text-muted" />
          </div>
        ) : (
          <>
            <Section title="Hosting" empty="You're not hosting anything in the next 24 hours.">
              {data.hosting.map((b) => (
                <BeaconRow key={b.id} beacon={b} onClick={() => onSelect(b)} />
              ))}
            </Section>

            <Section title="Regular spots" empty={'No regular spots yet. Turn on "Repeat every week" when hosting.'}>
              {data.regulars.map((r) => (
                <li key={r.id} className={`${CARD} flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 py-3`}>
                  <When time={r.time_of_day} salah={r.salah_name} />
                  <span className="min-w-0 grow basis-24">
                    <span className="line-clamp-2 text-[0.9375rem] font-semibold break-words">{r.location_name}</span>
                    <span className="mt-0.5 block text-[0.8125rem] text-muted">
                      {formatDays(r.days)}
                      {!r.active && ' · Stopped'}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void toggleRegular(r)}
                    className={`ml-auto flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-sand px-3.5 text-sm font-semibold disabled:opacity-50 ${r.active ? 'text-danger' : 'text-link'}`}
                  >
                    {busyId === r.id ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : r.active ? (
                      <Repeat className="size-3.5" />
                    ) : (
                      <RotateCcw className="size-3.5" />
                    )}
                    {r.active ? 'Stop' : 'Restart'}
                  </button>
                </li>
              ))}
            </Section>

            <Section title="Joined recently" empty="Jama'ahs you join while signed in show up here for about a day.">
              {data.joined.map((b) => (
                <BeaconRow key={b.id} beacon={b} onClick={() => onSelect(b)} />
              ))}
            </Section>
          </>
        )}

        <button type="button" onClick={onOpenPlaces} className={`${CARD} flex min-h-14 w-full items-center gap-3 px-3.5 text-left font-semibold hover:border-handle`}>
          <Bookmark className="size-5 text-link" aria-hidden />
          <span className="flex-1">Saved places</span>
          <ChevronRight className="size-5 text-muted" aria-hidden />
        </button>
      </div>
    </BottomSheet>
  );
}

function Section({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section>
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children.length === 0 ? <p className="text-sm text-muted">{empty}</p> : <ul className="space-y-2">{children}</ul>}
    </section>
  );
}

/** The time and prayer at the start of a row, as in the nearby list. */
function When({ time, salah }: { time: string; salah: SalahName }) {
  return (
    <span className="w-16.5 shrink-0">
      <span className="block text-[1.3125rem] leading-tight font-semibold">{time}</span>
      <span className="mt-0.5 block text-[0.8125rem] text-muted">{SALAH_LABELS[salah]}</span>
    </span>
  );
}

function BeaconRow({ beacon, onClick }: { beacon: Prayer; onClick: () => void }) {
  const ended = getStatus(beacon, Date.now()) === 'ended';
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={ended}
        className={`${CARD} flex w-full items-center gap-3.5 px-3.5 py-3 text-left enabled:hover:border-handle`}
      >
        <When time={formatClock(beacon.iqamah_time)} salah={beacon.salah_name} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[0.9375rem] font-semibold break-words">{beacon.location_name}</span>
          <span className="mt-0.5 block text-[0.8125rem] text-muted">
            {beacon.attendee_count} {ended ? 'went · Ended' : dayName(beacon.iqamah_time) === 'tomorrow' ? 'going · Tomorrow' : 'going'}
          </span>
        </span>
        {!ended && <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />}
      </button>
    </li>
  );
}
