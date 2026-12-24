import { SALAH_LABELS } from './config';
import { formatClock, getStatus, msUntil } from './time';
import type { Prayer } from './types';

/** How close a jama'ah is, in the steps the pins and the list show. */
export type Stage = 'later' | 'soon' | 'now' | 'ended';

const SOON_MINUTES = 15;

type Timed = Pick<Prayer, 'iqamah_time' | 'salah_name'>;

/** Whole minutes left, counting the one under way, so it never says 0 before the start. */
export const minutesUntil = (iqamahTime: string, now: number) => Math.max(1, Math.ceil(msUntil(iqamahTime, now) / 60_000));

export function getStage(beacon: Timed, now: number): Stage {
  const status = getStatus(beacon, now);
  if (status === 'in_progress') return 'now';
  if (status === 'ended') return 'ended';
  return minutesUntil(beacon.iqamah_time, now) <= SOON_MINUTES ? 'soon' : 'later';
}

/** "10 min", "1 h", "1 h 5 min". */
export function formatWait(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

/** What a pin says: "Asr 14:15", "Asr 10 min" when it's close, "Asr now". */
export function pinLabel(beacon: Timed, now: number): string {
  const stage = getStage(beacon, now);
  const when = stage === 'now' ? 'now' : stage === 'soon' ? formatWait(minutesUntil(beacon.iqamah_time, now)) : formatClock(beacon.iqamah_time);
  return `${SALAH_LABELS[beacon.salah_name]} ${when}`;
}
