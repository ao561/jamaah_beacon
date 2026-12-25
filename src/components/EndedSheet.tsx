import { CalendarClock, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SALAH_LABELS } from '../lib/config';
import { describeNext } from '../lib/follows';
import { lookUpOldLink, type OldLink } from '../lib/oldLink';
import { formatClock } from '../lib/time';
import type { Prayer } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { FollowButton } from './FollowButton';
import { CARD, PRIMARY, SECONDARY, SheetHeader } from './ui';

/** From the link that was opened. */
export interface Gone {
  id: string;
  series: string | null;
}

interface Props {
  gone: Gone;
  onOpen: (beacon: Prayer) => void;
  onNotifications: () => void;
  /** To the list, around where it was if that's known. */
  onNearby: (was: OldLink | null) => void;
  onClose: () => void;
}

/** "13:15 today", "13:15 yesterday". */
const whenItWas = (iso: string, now = new Date()) =>
  `${formatClock(iso)} ${new Date(iso).toDateString() === now.toDateString() ? 'today' : 'yesterday'}`;

/** For a shared link or a notification to a jama'ah that's over or was cancelled. */
export function EndedSheet({ gone, onOpen, onNotifications, onNearby, onClose }: Props) {
  /** Undefined while looking. */
  const [link, setLink] = useState<OldLink | null>();

  useEffect(() => {
    lookUpOldLink(gone.id, gone.series).then(setLink, (err) => {
      // It's over either way.
      console.warn('Could not look up an old link', err);
      setLink(null);
    });
  }, [gone]);

  const series = link?.series;
  const next = series?.active && series.next_at ? series : null;
  const name = link && `${SALAH_LABELS[link.salah_name]} at ${link.location_name}`;

  return (
    <BottomSheet open onClose={onClose} labelledBy="ended-title">
      <div className="space-y-4">
        <SheetHeader id="ended-title" title={name ?? "That jama'ah isn't on any more"} onClose={onClose} />
        {link === undefined ? (
          <div className="grid h-24 place-items-center">
            <LoaderCircle className="size-5 animate-spin text-muted" aria-label="Loading" />
          </div>
        ) : (
          <>
            <p className="text-muted">
              {link?.was ? `This one has ended. It was at ${whenItWas(link.was)}.` : link ? "That day's jama'ah has ended or was cancelled." : 'It has ended or was cancelled.'}
              {series && !next && " It doesn't repeat any more."}
            </p>
            {next && (
              <div className={`${CARD} flex items-center gap-3 p-3.5`}>
                <CalendarClock className="size-5 shrink-0 text-link" aria-hidden />
                <p>
                  <span className="block text-sm text-muted">It's next on</span>
                  <strong className="font-semibold first-letter:uppercase inline-block">{describeNext(next, Date.now())}</strong>
                </p>
              </div>
            )}
            {next?.beacon && (
              <button type="button" onClick={() => onOpen(next.beacon!)} className={PRIMARY}>
                See the next one
              </button>
            )}
            {next && (
              <FollowButton
                beacon={{ regular_id: next.id, repeat_days: next.days, salah_name: next.salah_name, location_name: next.location_name }}
                onNotifications={onNotifications}
              />
            )}
            <button type="button" onClick={() => onNearby(link)} className={next?.beacon ? SECONDARY : PRIMARY}>
              See what's on nearby
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
