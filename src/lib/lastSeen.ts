// What was on screen last time, kept on this device so the app can open instantly and offline:
// where the map was, and the beacons that were loaded.

import type { Coords, Prayer } from './types';

export interface MapView {
  centre: Coords;
  zoom: number;
}

export interface Snapshot {
  /** When the beacons were last known to be right (epoch ms). */
  at: number;
  beacons: Prayer[];
}

const VIEW_KEY = 'last_view';
const BEACONS_KEY = 'last_beacons';
const MAX_BEACONS = 200;

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode / storage full: the next visit just starts from scratch.
  }
}

export function getLastView(): MapView | null {
  const v = read(VIEW_KEY);
  if (!Array.isArray(v) || !v.every(isNumber) || v.length !== 3 || Math.abs(v[0]) > 90) return null;
  return { centre: [v[0], v[1]], zoom: v[2] };
}

export function saveLastView({ centre: [lat, lng], zoom }: MapView): void {
  // About 100 m, which is plenty to reopen the same neighbourhood.
  const round = (n: number) => Math.round(n * 1000) / 1000;
  write(VIEW_KEY, [round(lat), round(lng), zoom]);
}

export function getSnapshot(): Snapshot | null {
  const s = read(BEACONS_KEY) as Partial<Snapshot> | null;
  if (!s || !isNumber(s.at) || !Array.isArray(s.beacons)) return null;
  const usable = (b: Prayer) => typeof b?.id === 'string' && isNumber(b.latitude) && isNumber(b.longitude) && typeof b.iqamah_time === 'string';
  return { at: s.at, beacons: s.beacons.filter(usable) };
}

export function saveSnapshot({ at, beacons }: Snapshot): void {
  write(BEACONS_KEY, { at, beacons: beacons.slice(0, MAX_BEACONS) });
}
