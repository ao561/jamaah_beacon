import { HIDE_AFTER_MINUTES, JUMUAH_HIDE_AFTER_MINUTES, SOON_MINUTES } from './config';
import type { Prayer } from './types';

export type BeaconStatus = 'upcoming' | 'in_progress' | 'ended';

const MINUTE_MS = 60_000;

type Timed = Pick<Prayer, 'iqamah_time' | 'salah_name'>;

/** When the beacon's status changes: it starts, then it ends. */
export function statusMoments(beacon: Timed): [starts: number, ends: number] {
  const starts = Date.parse(beacon.iqamah_time);
  const hideAfter = beacon.salah_name === 'Jumuah' ? JUMUAH_HIDE_AFTER_MINUTES : HIDE_AFTER_MINUTES;
  return [starts, starts + hideAfter * MINUTE_MS];
}

/** T > 0: upcoming; 0 >= T > -10m (-40m for Jumu'ah): in progress; otherwise ended (hidden). */
export function getStatus(beacon: Timed, now: number): BeaconStatus {
  const [starts, ends] = statusMoments(beacon);
  return now < starts ? 'upcoming' : now < ends ? 'in_progress' : 'ended';
}

/** When it moves from "Later" to the main list. */
export const comesUpAt = (beacon: Pick<Prayer, 'iqamah_time'>): number => Date.parse(beacon.iqamah_time) - SOON_MINUTES * MINUTE_MS;

export const isLater = (beacon: Pick<Prayer, 'iqamah_time'>, now: number): boolean => now < comesUpAt(beacon);

export function msUntil(iqamahTime: string, now: number): number {
  return Date.parse(iqamahTime) - now;
}

export const isFriday = (date: Date) => date.getDay() === 5;

export const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE_MS);

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export function formatClock(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "today" or "tomorrow", for anything within the next 24 hours. */
export const dayName = (at: string | Date, now: number | Date = Date.now()): 'today' | 'tomorrow' =>
  isSameDay(new Date(at), new Date(now)) ? 'today' : 'tomorrow';

/** "14:05", or "06:10 tomorrow". */
export const formatWhen = (at: string | Date, now: number | Date = Date.now()): string =>
  `${formatClock(at)}${dayName(at, now) === 'today' ? '' : ' tomorrow'}`;

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** [1,2,3,4,5] -> "Mon–Fri", [5] -> "Fridays", [0,6] -> "Weekends", all -> "Every day". */
export function formatDays(days: readonly number[]): string {
  const set = [...new Set(days)].sort((a, b) => a - b);
  const key = set.join(',');
  if (key === '0,1,2,3,4,5,6') return 'Every day';
  if (key === '1,2,3,4,5') return 'Mon–Fri';
  if (key === '0,6') return 'Weekends';
  if (set.length === 1) return `${DAY_LONG[set[0]]}s`;
  return set.map((d) => DAY_SHORT[d]).join(', ');
}
