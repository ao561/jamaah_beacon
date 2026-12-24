import { useEffect, useState, type FormEvent } from 'react';
import { useKept } from '../hooks/useKept';
import { places, renamePlace, type SavedPlace } from '../lib/places';
import { BottomSheet } from './BottomSheet';
import { KeepWithAccount } from './KeepWithAccount';
import { TwoTapButton } from './TwoTapButton';
import { CARD, INPUT, SheetHeader } from './ui';

const NAME_MAX = 80;

interface Props {
  userId: string | null;
  offline: boolean;
  /** Omitted when there are no accounts. */
  onSignIn?: () => void;
  onClose: () => void;
}

/** Everything someone has saved, to rename, remove or keep with their account. */
export function PlacesSheet({ userId, offline, onSignIn, onClose }: Props) {
  const { items } = useKept(places);

  useEffect(() => void places.sync(), []);

  return (
    <BottomSheet open onClose={onClose} labelledBy="places-title">
      <div className="space-y-4">
        <SheetHeader id="places-title" title="Saved places" onClose={onClose} />
        {items.length === 0 ? (
          <p className="text-muted">None yet. Open a jama'ah you're hosting and choose "Save this place", and next time you can pick it in one tap.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((place) => (
              <PlaceRow key={place.id} place={place} />
            ))}
          </ul>
        )}

        <KeepWithAccount
          list={places}
          userId={userId}
          offline={offline}
          onSignIn={onSignIn}
          ask="We'd store the names, directions and exact spots with your account, so you don't lose them and can use them on your other devices. One could be your home, so nobody else can see them."
        />
      </div>
    </BottomSheet>
  );
}

function PlaceRow({ place }: { place: SavedPlace }) {
  /** What's been typed while renaming it. */
  const [draft, setDraft] = useState<string | null>(null);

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
      <TwoTapButton label="Remove" of={place.name} onConfirm={() => places.remove(place.id)} />
    </li>
  );
}
