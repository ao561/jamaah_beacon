// Places someone has saved to host at again. See lib/kept.ts for where they're stored.

import { rpc } from './api';
import { distanceMeters } from './geo';
import { keptList } from './kept';

export interface SavedPlace {
  id: string;
  name: string;
  notes: string | null;
  latitude: number;
  longitude: number;
  sisters: boolean;
  wudu: boolean;
}

export const MAX_PLACES = 20;
const SAME_PLACE_M = 50;

export const places = keptList<SavedPlace>({
  storageKey: 'saved_places',
  field: 'places',
  valid: (p): p is SavedPlace => {
    const place = p as SavedPlace | null;
    return typeof place?.id === 'string' && typeof place.name === 'string' && Number.isFinite(place.latitude) && Number.isFinite(place.longitude);
  },
  sync: (saved, removed) => rpc('sync_places', { saved, removed }),
  keep: (saved) => rpc('keep_places', { saved }),
  forget: () => rpc('forget_places'),
});

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** One that's already saved for the same spot and name. */
export const findSaved = (place: Pick<SavedPlace, 'name' | 'latitude' | 'longitude'>, saved = places.get().items) =>
  saved.find(
    (p) =>
      p.name.toLowerCase() === place.name.trim().toLowerCase() &&
      distanceMeters([p.latitude, p.longitude], [place.latitude, place.longitude]) <= SAME_PLACE_M,
  );

/** False if there's no room for another. */
export function savePlace(place: Omit<SavedPlace, 'id'>): boolean {
  if (findSaved(place)) return true;
  if (places.get().items.length >= MAX_PLACES) return false;
  places.add({ ...place, id: newId(), name: place.name.trim() });
  return true;
}

export function renamePlace(id: string, name: string): void {
  if (name.trim()) places.edit(id, (p) => ({ ...p, name: name.trim() }));
}
