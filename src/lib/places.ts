// Places someone has saved to host at again. They live on this phone. People who are signed in can also
// keep them with their account; then this is a copy, and changes made offline are sent the next time.

import { rpc } from './api';
import { distanceMeters } from './geo';
import { getSession } from './session';

export interface SavedPlace {
  id: string;
  name: string;
  notes: string | null;
  latitude: number;
  longitude: number;
  sisters: boolean;
  wudu: boolean;
}

export interface SavedPlaces {
  /** Newest first. */
  places: SavedPlace[];
  /** The account they're also kept with, if any. */
  account: string | null;
  /** Ids the account hasn't been told about yet. */
  unsent: { saved: string[]; removed: string[] };
}

/** lib/account.ts looks for this before loading this file. */
const STORAGE_KEY = 'saved_places';
export const MAX_PLACES = 20;
const SAME_PLACE_M = 50;

const EMPTY: SavedPlaces = { places: [], account: null, unsent: { saved: [], removed: [] } };

const isPlace = (p: unknown): p is SavedPlace => {
  const place = p as SavedPlace | null;
  return typeof place?.id === 'string' && typeof place.name === 'string' && Number.isFinite(place.latitude) && Number.isFinite(place.longitude);
};

function load(): SavedPlaces {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SavedPlaces> | null;
    if (!Array.isArray(parsed?.places)) return EMPTY;
    return { places: parsed.places.filter(isPlace), account: parsed.account ?? null, unsent: { ...EMPTY.unsent, ...parsed.unsent } };
  } catch {
    return EMPTY;
  }
}

let current = load();
const listeners = new Set<() => void>();
const announce = () => listeners.forEach((fn) => fn());

export const getSaved = () => current;

export function onSavedChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

// Changed in another tab.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY) return;
  current = load();
  announce();
});

function set(next: SavedPlaces): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or full: kept until the app closes.
  }
  announce();
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

const without = (ids: string[], id: string) => ids.filter((x) => x !== id);

/** Applies a change here straight away, and tells the account about it if there is one. */
function change(places: SavedPlace[], id: string, how: 'saved' | 'removed'): void {
  const { account, unsent } = current;
  const other = how === 'saved' ? 'removed' : 'saved';
  set({
    places,
    account,
    unsent: account ? { ...unsent, [how]: [...without(unsent[how], id), id], [other]: without(unsent[other], id) } : EMPTY.unsent,
  });
  void syncPlaces();
}

/** One that's already saved for the same spot and name. */
export const findSaved = (place: Pick<SavedPlace, 'name' | 'latitude' | 'longitude'>, places = current.places) =>
  places.find(
    (p) =>
      p.name.toLowerCase() === place.name.trim().toLowerCase() &&
      distanceMeters([p.latitude, p.longitude], [place.latitude, place.longitude]) <= SAME_PLACE_M,
  );

/** False if there's no room for another. */
export function savePlace(place: Omit<SavedPlace, 'id'>): boolean {
  if (findSaved(place)) return true;
  if (current.places.length >= MAX_PLACES) return false;
  const saved = { ...place, id: newId(), name: place.name.trim() };
  change([saved, ...current.places], saved.id, 'saved');
  return true;
}

export function renamePlace(id: string, name: string): void {
  if (name.trim()) change(current.places.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)), id, 'saved');
}

export const removePlace = (id: string) => change(current.places.filter((p) => p.id !== id), id, 'removed');

let syncing: Promise<void> | null = null;

/** Sends what's changed here and picks up what's changed elsewhere. Failures wait for the next time. */
export function syncPlaces(): Promise<void> {
  syncing ??= sync()
    .catch((err: unknown) => console.warn('Saved places not synced', err))
    .finally(() => (syncing = null));
  return syncing;
}

async function sync(): Promise<void> {
  // Again if something changed while it was being sent.
  for (let again = current.account !== null; again; ) {
    const { account } = current;
    const session = await getSession();
    if (!session || !account) return;
    // Someone else has signed in on this phone since.
    if (session.user.id !== account) return dropAccountPlaces();

    const before = current;
    const sent = before.places.filter((p) => before.unsent.saved.includes(p.id));
    const list = await rpc<SavedPlace[] | null>('sync_places', { saved: sent, removed: before.unsent.removed });
    if (current.account !== account) return;
    // Switched off on another device. What's here stays, on this phone only.
    if (!list) return set({ ...current, account: null, unsent: EMPTY.unsent });

    const { places, unsent } = current;
    const saved = unsent.saved.filter((id) => !sent.includes(places.find((p) => p.id === id)!));
    const removed = unsent.removed.filter((id) => !before.unsent.removed.includes(id));
    set({
      account,
      unsent: { saved, removed },
      places: [
        ...places.filter((p) => saved.includes(p.id)),
        ...list.filter((p) => !saved.includes(p.id) && !removed.includes(p.id)),
      ],
    });
    again = saved.length + removed.length > 0;
  }
}

/** They've agreed to keep them with their account. Adds this phone's to any that are there already. */
export async function keepWithAccount(account: string): Promise<void> {
  const places = await rpc<SavedPlace[]>('keep_places', { saved: current.places });
  set({ places, account, unsent: EMPTY.unsent });
}

/** Deletes the account's copy. This phone's stays. */
export async function stopKeeping(): Promise<void> {
  await rpc('forget_places');
  set({ ...current, account: null, unsent: EMPTY.unsent });
}

/** After signing out or deleting the account: its places leave this phone. Ones that were only ever here stay. */
export function dropAccountPlaces(): void {
  if (current.account) set(EMPTY);
}
