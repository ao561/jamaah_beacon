// What this phone hosts and has joined, for "My jama'ahs". None of it needs an account.

import type { MyJamaahs, RegularSummary } from './account';
import { publicSelect, rpc } from './api';
import { LOOKBACK_MINUTES } from './config';
import { hasBackend } from './env';
import { seriesNow } from './follows';
import { getMemberships, getRegularHosts, membershipFor, type Memberships, type RegularHosts } from './memberships';
import { getReported } from './reports';
import { getStatus } from './time';
import type { Prayer } from './types';

const MINUTE_MS = 60_000;
/** They can be posted a day ahead and moved once they're up; after this they're over. */
const RECENT_MS = 48 * 60 * MINUTE_MS;
/** The most the server looks up at once. */
const MAX_REGULARS = 40;

/** Joined or hosted lately, but not among the jama'ahs that are already loaded. */
export function toLookUp(memberships: Memberships, loaded: Pick<Prayer, 'id'>[], now: number): string[] {
  return Object.entries(memberships)
    .filter(([id, { at }]) => at !== undefined && now - at < RECENT_MS && !loaded.some((b) => b.id === id))
    .map(([id]) => id);
}

export interface MineHere {
  /** Beacons that aren't loaded because they're somewhere else. */
  beacons: Prayer[];
  /** Regular jama'ahs hosted from this phone that are still going. */
  regulars: RegularSummary[];
}

/** Asks only about what isn't loaded already, so usually nothing. */
export async function lookUpMine(loaded: Prayer[]): Promise<MineHere> {
  if (!hasBackend) return { beacons: [], regulars: [] };
  const ids = toLookUp(getMemberships(), loaded, Date.now());
  const regularIds = Object.keys(getRegularHosts()).slice(-MAX_REGULARS);
  const [rows, series] = await Promise.all([
    ids.length === 0
      ? []
      : publicSelect<Prayer[]>(
          'prayers',
          new URLSearchParams([
            ['select', '*'],
            ['id', `in.(${ids.join(',')})`],
            ['iqamah_time', `gte.${new Date(Date.now() - LOOKBACK_MINUTES * MINUTE_MS).toISOString()}`],
            ['hidden_at', 'is.null'],
          ]),
        ),
    regularIds.length === 0 ? [] : seriesNow(regularIds),
  ]);
  return {
    beacons: [...rows, ...series.flatMap((s) => s.beacon ?? [])],
    regulars: series.filter((s) => s.active),
  };
}

const byId = <T extends { id: string }>(first: T[], second: T[]): T[] => [...first, ...second.filter((b) => !first.some((a) => a.id === b.id))];
const starts = (b: Prayer) => Date.parse(b.iqamah_time);

/** The account's list, if there is one, with what this phone knows added. What's loaded is the most up to date. */
export function combine(
  account: MyJamaahs | null,
  here: MineHere | null,
  loaded: Prayer[],
  memberships: Memberships = getMemberships(),
  regularHosts: RegularHosts = getRegularHosts(),
  reported: Set<string> = getReported(),
  now = Date.now(),
): MyJamaahs {
  const fresh = (list: Prayer[]) => list.map((b) => loaded.find((l) => l.id === b.id) ?? b);
  const own = (role: 'host' | 'attendee') =>
    byId(loaded, here?.beacons ?? []).filter((b) => membershipFor(b, memberships, regularHosts)?.role === role);
  // The next one first, and any the account still has that are over at the end.
  const over = (b: Prayer) => Number(getStatus(b, now) === 'ended');
  const list = (theirs: Prayer[] = [], role: 'host' | 'attendee') =>
    byId(fresh(theirs), own(role))
      .filter((b) => !reported.has(b.id))
      .sort((a, b) => over(a) - over(b) || starts(a) - starts(b));
  return {
    hosting: list(account?.hosting, 'host'),
    joined: list(account?.joined, 'attendee'),
    regulars: byId(account?.regulars ?? [], here?.regulars ?? []),
  };
}

export async function getMyJamaahs(): Promise<MyJamaahs> {
  return (await rpc<MyJamaahs | null>('my_jamaahs')) ?? { hosting: [], regulars: [], joined: [] };
}

export async function restartRegular(regularId: string): Promise<void> {
  if (!(await rpc<boolean>('restart_regular_prayer', { regular_id: regularId }))) throw new Error("Couldn't restart it.");
}
