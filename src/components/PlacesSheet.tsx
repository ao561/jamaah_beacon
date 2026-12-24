import { useEffect, useState, type FormEvent } from 'react';
import { usePlaces } from '../hooks/usePlaces';
import { keepWithAccount, removePlace, renamePlace, stopKeeping, syncPlaces, type SavedPlace } from '../lib/places';
import { BottomSheet } from './BottomSheet';
import { Callout, CARD, INPUT, SheetHeader, Switch } from './ui';

const NAME_MAX = 80;
const CONFIRM_TIMEOUT_MS = 4000;

interface Props {
  userId: string | null;
  offline: boolean;
  /** Omitted when there are no accounts. */
  onSignIn?: () => void;
  onClose: () => void;
}

/** Everything someone has saved, to rename, remove or keep with their account. */
export function PlacesSheet({ userId, offline, onSignIn, onClose }: Props) {
  const { places, account } = usePlaces();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => void syncPlaces(), []);

  const keep = async (on: boolean) => {
    if (!userId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await (on ? keepWithAccount(userId) : stopKeeping());
    } catch (err) {
      console.error('Saved places not changed', err);
      setError((err as { message?: string } | null)?.message ?? 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open onClose={onClose} labelledBy="places-title">
      <div className="space-y-4">
        <SheetHeader id="places-title" title="Saved places" onClose={onClose} />
        {places.length === 0 ? (
          <p className="text-muted">None yet. Open a jama'ah you're hosting and choose "Save this place", and next time you can pick it in one tap.</p>
        ) : (
          <ul className="space-y-2">
            {places.map((place) => (
              <PlaceRow key={place.id} place={place} />
            ))}
          </ul>
        )}

        {error && <Callout tone="error">{error}</Callout>}
        {userId ? (
          <div>
            <div className={`${CARD} ${busy || offline ? 'pointer-events-none opacity-60' : ''}`}>
              <Switch checked={account !== null} onChange={(on) => void keep(on)} label="Keep these with my account" />
            </div>
            <p className="mt-2 px-1 text-sm text-muted">
              {account
                ? "They're on your other devices too, once you switch this on there. Switching it off deletes them from your account and leaves them on this phone."
                : "We'd store the names, directions and exact spots with your account, so you don't lose them and can use them on your other devices. One could be your home, so nobody else can see them. You can switch this off at any time."}
              {offline && " You're offline, so this can't be changed yet."}
            </p>
          </div>
        ) : (
          <p className="px-1 text-sm text-muted">
            Only you can see these, and they're only on this phone. Some browsers clear them if you don't open the app for a while.
            {onSignIn && (
              <>
                {' '}
                <button type="button" onClick={onSignIn} className="min-h-6 font-semibold text-link underline underline-offset-4">
                  Sign in
                </button>{' '}
                if you'd like to keep them with an account.
              </>
            )}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}

function PlaceRow({ place }: { place: SavedPlace }) {
  /** What's been typed while renaming it. */
  const [draft, setDraft] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [armed]);

  const rename = (e: FormEvent) => {
    e.preventDefault();
    renamePlace(place.id, draft ?? '');
    setDraft(null);
  };

  if (draft !== null) {
    return (
      <li className={`${CARD} p-3.5`}>
        <form onSubmit={rename} className="flex flex-wrap gap-2">
          <input
            autoFocus
            aria-label={`New name for ${place.name}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={NAME_MAX}
            autoComplete="off"
            className={`${INPUT} min-w-0 flex-1 basis-40`}
          />
          <button type="submit" disabled={!draft.trim()} className="h-12.5 rounded-[0.875rem] bg-brand px-4 font-semibold text-on-brand disabled:bg-sand disabled:text-muted">
            Save
          </button>
        </form>
      </li>
    );
  }
  return (
    <li className={`${CARD} flex flex-wrap items-center gap-x-1 px-3.5 py-2`}>
      <span className="min-w-0 grow basis-36 py-1">
        <span className="block font-semibold break-words">{place.name}</span>
        {place.notes && <span className="line-clamp-2 text-sm break-words text-muted">{place.notes}</span>}
      </span>
      <button type="button" onClick={() => setDraft(place.name)} aria-label={`Rename ${place.name}`} className="h-11 rounded-full px-3 text-sm font-semibold text-link hover:bg-sand">
        Rename
      </button>
      <button
        type="button"
        onClick={() => (armed ? removePlace(place.id) : setArmed(true))}
        aria-label={armed ? `Tap again to remove ${place.name}` : `Remove ${place.name}`}
        className={`h-11 rounded-full px-3 text-sm font-semibold ${armed ? 'bg-danger text-card' : '-mr-2 text-danger hover:bg-sand'}`}
      >
        {armed ? 'Tap again' : 'Remove'}
      </button>
    </li>
  );
}
