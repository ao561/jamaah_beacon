// The host's choice of start time. Only the host form needs it, so it isn't in the first download.

import { addMinutes } from './time';

/** "HH:mm" in local time, as <input type="time"> wants it. */
export function toTimeInput(date: Date): string {
  return [date.getHours(), date.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}

export type IqamahChoice =
  | { kind: 'offset'; minutes: number }
  | { kind: 'manual'; value: string }
  /** Editing: keep the beacon's existing time. */
  | { kind: 'fixed'; iso: string };

/** `time`'s hours and minutes on the day of `day`: what a new time means for that day of a regular jama'ah. */
export function onDayOf(day: string, time: Date): Date {
  const at = new Date(day);
  at.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return at;
}

/**
 * Resolves the host's choice to a timestamp. A manual "HH:mm" earlier than now
 * is read as tomorrow, so it's always within the next 24 hours.
 */
export function resolveIqamah(choice: IqamahChoice, now = new Date()): Date | null {
  if (choice.kind === 'offset') return addMinutes(now, choice.minutes);
  if (choice.kind === 'fixed') return new Date(choice.iso);

  const match = /^(\d{1,2}):(\d{2})$/.exec(choice.value);
  if (!match) return null;
  const candidate = new Date(now);
  candidate.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (candidate < addMinutes(now, -1)) candidate.setDate(candidate.getDate() + 1);
  return candidate;
}
