import { ChevronLeft, ExternalLink, Navigation, Phone, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { distanceMeters, formatDistance, formatWalk, isWalkable, walkingDirectionsUrl } from '../lib/geo';
import { MOSQUES_UPDATED, osmUrl, type Mosque } from '../lib/mosques';
import type { Coords } from '../lib/types';
import { CARD, PRIMARY } from './ui';

const SISTERS = { yes: "Sisters' space", limited: "Limited sisters' space", no: "No sisters' space" };

interface Props {
  mosque: Mosque;
  userLocation: Coords | null;
  onClose: () => void;
  /** In a card of its own beside the map, rather than in place of the list. */
  card: boolean;
}

export function MosqueDetails({ mosque, userLocation, onClose, card }: Props) {
  const { name, address, website, times, phone, women, coords } = mosque;
  const metres = userLocation ? distanceMeters(userLocation, coords) : null;
  const link = times ?? website;

  // Screen readers and keyboards continue from here.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), [mosque]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={card ? 'overflow-y-auto overscroll-contain p-5' : 'sheet-scroll min-h-0 flex-1 px-5'}>
      {card ? (
        <button type="button" onClick={onClose} aria-label="Close" className="float-right -mt-1.5 -mr-1.5 grid size-11 place-items-center rounded-full hover:bg-sand">
          <X className="size-5" />
        </button>
      ) : (
        <button type="button" onClick={onClose} className="-mt-1 -ml-1.5 flex h-11 items-center gap-1 rounded-full pr-3 text-[0.9375rem] font-semibold text-link">
          <ChevronLeft className="size-5.5" aria-hidden /> All jama'ahs
        </button>
      )}

      <div className="space-y-4">
        <h2 id="beacon-title" ref={title} tabIndex={-1} className="outline-none">
          <span className="block font-medium text-muted">Mosque</span>
          <span className="block text-[1.6875rem] leading-tight font-semibold break-words">{name === 'Mosque' ? 'Name not listed' : name}</span>
        </h2>

        <div className={`${CARD} flex flex-wrap items-center gap-3 p-3.5`}>
          <div className="min-w-0 grow basis-40">
            <p className="break-words">{address ?? 'No address listed, but directions go to the right spot.'}</p>
            {metres !== null && (
              <p className="mt-1 text-sm text-muted">
                <span className="font-semibold text-ink">{formatWalk(metres)}</span> {isWalkable(metres) ? formatDistance(metres) : 'away'}
              </p>
            )}
          </div>
          <a
            href={walkingDirectionsUrl(coords)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Walking directions"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-[0.875rem] border border-line bg-sand px-3.5 text-sm font-semibold text-link"
          >
            <Navigation className="size-4" aria-hidden /> Directions
          </a>
        </div>

        {link ? (
          <div>
            <a href={link} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
              {times ? "See its jama'ah times" : 'Visit its website'} <ExternalLink className="size-4.5" aria-hidden />
            </a>
            {!times && <p className="mt-2 text-center text-sm text-muted">Look there for its jama'ah times.</p>}
          </div>
        ) : (
          <p className="rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
            <strong className="font-semibold">No website is listed,</strong> so check its jama'ah times with the mosque{phone ? '.' : ' before you set out.'}
          </p>
        )}

        <ul className={`${CARD} divide-y divide-line px-3.5 text-[0.9375rem]`} aria-label="Good to know">
          <li className="flex min-h-12 items-center justify-between gap-3 py-2">
            <span className="text-muted">Sisters' space</span>
            <span className="text-right font-medium">{women ? SISTERS[women] : 'Not listed'}</span>
          </li>
          <li className="flex min-h-12 items-center justify-between gap-3 py-2">
            <span className="text-muted">Phone</span>
            {phone ? (
              <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="flex min-h-8 items-center gap-1.5 font-semibold text-link">
                <Phone className="size-4" aria-hidden /> {phone}
              </a>
            ) : (
              <span className="font-medium">Not listed</span>
            )}
          </li>
        </ul>

        <p className="text-[0.8125rem] text-muted">
          "Not listed" doesn't mean there isn't one. These details come from ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            OpenStreetMap contributors
          </a>
          , last updated here on {new Date(MOSQUES_UPDATED).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, and may be
          wrong.{' '}
          <a href={osmUrl(mosque.id)} target="_blank" rel="noopener noreferrer" className="font-semibold text-link underline underline-offset-4">
            Correct them on OpenStreetMap
          </a>
        </p>
      </div>
    </div>
  );
}
