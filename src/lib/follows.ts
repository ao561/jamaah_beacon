// Regular jama'ahs someone follows. See lib/kept.ts for where they're stored. Following isn't joining:
// nobody is told, and it doesn't add to the count.

import { rpc } from './api';
import { hasBackend } from './env';
import { keptList } from './kept';
import { PUSH_STORE, pushStored } from './pushState';
import type { Prayer, SalahName } from './types';

/** One as this phone last saw it, so that it can say what's changed. */
export interface Followed {
  /** The series: a beacon's regular_id. */
  id: string;
  salah_name?: SalahName;
  location_name?: string;
  time_of_day?: string;
  days?: number[];
  /** It's over, and stays on the list until they remove it. */
  ended?: boolean;
}

/** One as it is now, from the server. */
export interface Series {
  id: string;
  salah_name: SalahName;
  location_name: string;
  /** "13:15", where it's held. */
  time_of_day: string;
  timezone: string;
  days: number[];
  active: boolean;
  /** Null when there are no more. */
  next_at: string | null;
  /** The next day's, once it's posted (a day before). */
  beacon: Prayer | null;
}

export const MAX_FOLLOWS = 20;

/** What each of these regular jama'ahs is doing now. */
export const seriesNow = (ids: string[]) => rpc<Series[]>('followed_series', { ids });

/** The account's list has only ids. Also tells ones removed on another device from ones that are over. */
async function merge(list: Followed[], here: Followed[]): Promise<Followed[]> {
  const missing = here.filter((f) => !list.some((l) => l.id === f.id));
  const unknown = missing.filter((f) => !f.ended).map((f) => f.id);
  const exist = new Set(unknown.length > 0 ? (await seriesNow(unknown)).map((s) => s.id) : []);
  return [
    ...list.map((l) => here.find((f) => f.id === l.id) ?? l),
    ...missing.filter((f) => !exist.has(f.id)).map((f) => ({ ...f, ended: true })),
  ];
}

const ids = (list: Followed[]) => list.map((f) => f.id);

export const follows = keptList<Followed>({
  storageKey: 'follows',
  field: 'follows',
  valid: (f): f is Followed => typeof (f as Followed | null)?.id === 'string',
  sync: (saved, removed) => rpc('sync_follows', { saved: ids(saved), removed }),
  keep: (saved) => rpc('keep_follows', { saved: ids(saved) }),
  forget: () => rpc('forget_follows'),
  merge,
});

export const followedIds = () => ids(follows.get().items.filter((f) => !f.ended));

/** Whether they've agreed to be told about ones they follow. */
export function followsAnnounced(): boolean {
  try {
    return Boolean((JSON.parse(localStorage.getItem(PUSH_STORE) ?? 'null') as { settings?: { follow?: unknown } } | null)?.settings?.follow);
  } catch {
    return false;
  }
}

/** Best effort: lib/push.ts tries again the next time the app opens. */
function tellPush(): void {
  if (pushStored() && followsAnnounced()) {
    void import('./push').then((push) => push.syncPush(true)).catch((err) => console.warn('Notifications not updated', err));
  }
}

/** False if there's no room for another. */
export function follow(beacon: Pick<Prayer, 'regular_id' | 'salah_name' | 'location_name'>): boolean {
  const { items } = follows.get();
  if (items.some((f) => f.id === beacon.regular_id)) return true;
  if (items.length >= MAX_FOLLOWS) return false;
  follows.add({ id: beacon.regular_id!, salah_name: beacon.salah_name, location_name: beacon.location_name });
  tellPush();
  return true;
}

export function unfollow(id: string): void {
  follows.remove(id);
  tellPush();
}

export interface FollowedNow {
  /** As this phone last saw it. */
  seen: Followed;
  /** Null if it's over and gone. */
  now: Series | null;
}

/** The list with what each is doing now. Remembers it, so that a change is only pointed out once. */
export async function checkFollows(): Promise<FollowedNow[] | null> {
  if (!hasBackend) return null;
  const before = followedIds();
  await follows.sync();
  if (followedIds().join() !== before.join()) tellPush();

  const { items } = follows.get();
  const series = items.length > 0 ? await seriesNow(ids(items)) : [];
  const find = (id: string) => series.find((s) => s.id === id) ?? null;
  follows.note(
    follows.get().items.map((f) => {
      if (!items.includes(f)) return f;
      const now = find(f.id);
      if (!now) return { ...f, ended: true };
      const { id, salah_name, location_name, time_of_day, days } = now;
      return { id, salah_name, location_name, time_of_day, days, ...(now.active ? {} : { ended: true }) };
    }),
  );
  return items.map((seen) => ({ seen, now: find(seen.id) }));
}

const clockIn = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });
const dayIn = (at: number, timeZone: string) => new Date(at).toLocaleDateString('en-CA', { timeZone });
const DAY_MS = 86_400_000;

/** "today at 13:30, not 13:15", "Friday at 13:15", "Fri 8 Jan at 13:15": where it's held. */
export function describeNext({ next_at, time_of_day, timezone, beacon }: Series, now: number): string {
  const at = Date.parse(next_at!);
  const time = clockIn(next_at!, timezone);
  const away = Math.round((Date.parse(dayIn(at, timezone)) - Date.parse(dayIn(now, timezone))) / DAY_MS);
  const day =
    away === 0
      ? 'today'
      : away === 1
        ? 'tomorrow'
        : new Date(at).toLocaleDateString('en-GB', away < 7 ? { timeZone: timezone, weekday: 'long' } : { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short' });
  return `${day} at ${time}${beacon && time !== time_of_day ? `, not ${time_of_day}` : ''}`;
}

/** What's different for every day since they last looked. */
export function whatChanged(seen: Followed, now: Series): string | null {
  const retimed = seen.time_of_day !== undefined && seen.time_of_day !== now.time_of_day;
  const moved = seen.location_name !== undefined && seen.location_name !== now.location_name;
  if (retimed) return moved ? 'New time and place' : `New time. It was ${seen.time_of_day}`;
  return moved ? 'New place' : null;
}
