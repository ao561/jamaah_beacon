import { LoaderCircle, MapPin, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MIN_QUERY, searchPlaces, type Place } from '../lib/geocode';
import type { Coords } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { CARD, INPUT, SheetHeader } from './ui';

/** Long enough that a word typed at a normal pace is one search, not five. */
const TYPING_PAUSE_MS = 350;

interface Props {
  /** The middle of the map, so places around it come first. */
  near: Coords;
  offline: boolean;
  onPick: (place: Place) => void;
  onClose: () => void;
}

export function SearchSheet({ near, offline, onPick, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; places: Place[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Where the map was when this opened: it can't move meanwhile.
  const [from] = useState(near);
  const wanted = query.trim();
  const longEnough = wanted.length >= MIN_QUERY;

  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    setFailed(false);
    if (!longEnough || offline) return;
    const request = new AbortController();
    const id = setTimeout(() => {
      searchPlaces(wanted, from, request.signal).then(
        (places) => !request.signal.aborted && setFound({ query: wanted, places }),
        (err) => {
          if (request.signal.aborted) return;
          console.error('Place search failed', err);
          setFailed(true);
        },
      );
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(id);
      request.abort();
    };
  }, [wanted, longEnough, offline, from]);

  const places = longEnough ? (found?.places ?? []) : [];
  const upToDate = found?.query === wanted;
  const searching = longEnough && !offline && !failed && !upToDate;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Only what was found for exactly this.
    if (upToDate && places[0]) onPick(places[0]);
  };

  return (
    <BottomSheet open onClose={onClose} labelledBy="search-title">
      {/* Tall from the start, so results have room above a phone's keyboard. */}
      <div className="flex min-h-[76dvh] flex-col md:min-h-0">
        <SheetHeader id="search-title" title="Find a place" onClose={onClose} />
        <form role="search" onSubmit={submit} className="relative mt-3">
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Area, address or postcode"
            placeholder="Area, address or postcode"
            value={query}
            maxLength={100}
            onChange={(e) => setQuery(e.target.value)}
            className={`${INPUT} pr-11 [&::-webkit-search-cancel-button]:appearance-none`}
          />
          {searching && <LoaderCircle className="absolute top-3.5 right-3.5 size-5 animate-spin text-link" aria-hidden />}
        </form>

        <p role="status" className="sr-only">
          {searching ? 'Searching' : upToDate ? `${places.length} place${places.length === 1 ? '' : 's'} found` : ''}
        </p>

        {offline ? (
          <p className="mt-3 flex items-start gap-2.5 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden /> You're offline. You can search once you're back online.
          </p>
        ) : failed ? (
          <p className="mt-3 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
            Search isn't working right now. You can still move the map to the place yourself.
          </p>
        ) : upToDate && longEnough && places.length === 0 ? (
          <p className="mt-3 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">Nothing found for "{wanted}". Try a postcode or the name of the area.</p>
        ) : null}

        {places.length > 0 && !failed && !offline && (
          <ul className={`${CARD} mt-3 divide-y divide-line ${upToDate ? '' : 'opacity-60'}`}>
            {places.map((place) => (
              <li key={place.id}>
                <button type="button" onClick={() => onPick(place)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
                  <MapPin className="size-5 shrink-0 text-link" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">{place.name}</span>
                    {place.detail && <span className="line-clamp-2 text-sm text-muted">{place.detail}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-auto pt-4 text-[0.8125rem] text-muted">
          What you type is sent to MapTiler to find the place. Results ©{' '}
          <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            MapTiler
          </a>{' '}
          ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            OpenStreetMap contributors
          </a>
        </p>
      </div>
    </BottomSheet>
  );
}
