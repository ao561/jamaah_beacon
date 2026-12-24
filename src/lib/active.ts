import { publicSelect } from './api';
import { areaCondition, type Area } from './area';
import { LOOKAHEAD_MINUTES, LOOKBACK_MINUTES } from './config';
import type { Prayer } from './types';

const MINUTE_MS = 60_000;
const MAX_ROWS = 500;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface ActiveBeacons {
  rows: Prayer[];
  /** There were too many to load them all; these are the soonest. */
  truncated: boolean;
}

export function isInActiveWindow(iqamahTime: string, now = Date.now()): boolean {
  const t = Date.parse(iqamahTime);
  return t >= now - LOOKBACK_MINUTES * MINUTE_MS && t <= now + LOOKAHEAD_MINUTES * MINUTE_MS;
}

/** The query for current beacons in `area`, plus the one with id `also` wherever it is. */
export function activeQuery(area: Area, also: string | null, now = Date.now()): URLSearchParams {
  const conditions = [areaCondition(area)];
  // It can come straight from the address bar, so only let a real id into the query.
  if (also && UUID.test(also)) conditions.push(`id.eq.${also}`);
  return new URLSearchParams([
    ['select', '*'],
    ['iqamah_time', `gte.${new Date(now - LOOKBACK_MINUTES * MINUTE_MS).toISOString()}`],
    ['iqamah_time', `lte.${new Date(now + LOOKAHEAD_MINUTES * MINUTE_MS).toISOString()}`],
    ['hidden_at', 'is.null'],
    ['or', `(${conditions.join(',')})`],
    ['order', 'iqamah_time.asc'],
    ['limit', String(MAX_ROWS)],
  ]);
}

export async function fetchActive(area: Area, also: string | null): Promise<ActiveBeacons> {
  const rows = await publicSelect<Prayer[]>('prayers', activeQuery(area, also));
  return { rows, truncated: rows.length >= MAX_ROWS };
}
