// Notifications on this phone. What they say and when is decided by the server: see
// supabase/migrations/0010_notifications.sql and supabase/functions/send-push.

import { rpc } from './api';
import { followedIds, follows } from './follows';
import { getPlatform, isStandalone } from './install';
import { getMemberships, getRegularHosts } from './memberships';
import { PUSH_KEY, PUSH_STORE } from './pushState';

export const REMINDER_MINUTES = [10, 15, 30, 60] as const;

export interface PushSettings {
  /** Minutes before, or null for no reminders. */
  reminder: (typeof REMINDER_MINUTES)[number] | null;
  changes: boolean;
  joins: boolean;
  /** Words from the hosts of ones they've joined. Missing, in settings from before these, means yes. */
  updates?: boolean;
  /** Local times, like "22:00", or null. */
  quiet: { from: string; to: string } | null;
  hideDetails: boolean;
  /** About regular jama'ahs they follow, agreed to separately. `before`: minutes before to say it's on, or null. */
  follow?: { before: 60 | 180 | null } | null;
}

export const DEFAULT_PUSH_SETTINGS: PushSettings = {
  reminder: 15,
  changes: true,
  joins: true,
  quiet: { from: '22:00', to: '07:00' },
  hideDetails: false,
};

interface Stored {
  /** Proves to the server that a change comes from this phone. */
  secret: string;
  /** Null once turned off, until the server has been told. */
  settings: PushSettings | null;
  savedAt: number;
}

export type PushStatus =
  | 'on'
  | 'off'
  /** iPhones only allow notifications for apps on the home screen. */
  | 'install'
  /** Refused in the phone's settings, where only its owner can change it. */
  | 'blocked'
  | 'unsupported';

const REFRESH_MS = 12 * 3600_000;
const READY_TIMEOUT_MS = 10_000;

function load(): Stored | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(PUSH_STORE) ?? 'null') as Stored | null;
    return typeof parsed?.secret === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function store(value: Stored | null): void {
  if (value) localStorage.setItem(PUSH_STORE, JSON.stringify(value));
  else localStorage.removeItem(PUSH_STORE);
}

export const pushSettings = () => load()?.settings ?? null;

export function pushStatus(): PushStatus {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return getPlatform() === 'ios' && !isStandalone() ? 'install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && pushSettings() ? 'on' : 'off';
}

const newSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

const keyBytes = () => Uint8Array.from(atob(PUSH_KEY!.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function registration(): Promise<ServiceWorkerRegistration> {
  const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The app hasn't finished setting up. Close it, open it again and retry.")), READY_TIMEOUT_MS));
  return Promise.race([navigator.serviceWorker.ready, late]);
}

async function subscription(): Promise<PushSubscription> {
  const { pushManager } = await registration();
  const existing = await pushManager.getSubscription();
  const key = keyBytes();
  if (existing) {
    const used = existing.options.applicationServerKey;
    if (!used || new Uint8Array(used).every((byte, i) => byte === key[i])) return existing;
    // Made with keys we no longer have.
    await existing.unsubscribe();
  }
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** Sends this phone's address, its choices, proof of what it joined or hosts, and what it follows if that's been agreed to. */
async function save(secret: string, settings: PushSettings): Promise<void> {
  const { follow } = settings;
  if (follow) await follows.sync();
  const { endpoint, keys } = (await subscription()).toJSON();
  const proof = (entries: [string, string | null][]) => entries.flatMap(([id, token]) => (token ? [{ id, token }] : [])).slice(-100);
  await rpc('save_push', {
    device_secret: secret,
    subscription: { endpoint, keys },
    settings: {
      reminder_minutes: settings.reminder,
      changes: settings.changes,
      joins: settings.joins,
      updates: settings.updates !== false,
      quiet_from: settings.quiet?.from ?? null,
      quiet_to: settings.quiet?.to ?? null,
      hide_details: settings.hideDetails,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      follows: follow ? { minutes: follow.before, series: followedIds() } : null,
    },
    beacons: proof(Object.entries(getMemberships()).map(([id, m]) => [id, m.token])),
    regulars: proof(Object.entries(getRegularHosts())),
  });
  store({ secret, settings, savedAt: Date.now() });
}

/** Call straight from a tap: phones ignore the question otherwise. Returns whether it's now on. */
export async function turnOnPush(settings: PushSettings): Promise<boolean> {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  await save(load()?.secret ?? newSecret(), settings);
  return true;
}

export async function changePush(settings: PushSettings): Promise<void> {
  const stored = load();
  if (stored) await save(stored.secret, settings);
}

/** Off on this phone at once. If the server can't be reached, it's told the next time the app opens. */
export async function turnOffPush(): Promise<void> {
  const stored = load();
  if (!stored) return;
  store({ ...stored, settings: null });
  await registration()
    .then((r) => r.pushManager.getSubscription())
    .then((s) => s?.unsubscribe())
    .catch((err) => console.warn('Still subscribed', err));
  await rpc('remove_push', { device_secret: stored.secret });
  store(null);
}

/** Keeps the server up to date. `now` when something was just joined or hosted; otherwise twice a day at most. */
export async function syncPush(now = false): Promise<void> {
  const stored = load();
  if (!stored) return;
  // Turned off here while offline, or in the phone's own settings.
  if (!stored.settings || Notification.permission !== 'granted') return turnOffPush();
  if (now || Date.now() - stored.savedAt > REFRESH_MS) await save(stored.secret, stored.settings);
}

/** After signing out: stop following what only the account had joined or hosted. */
export async function forgetAccountPush(): Promise<void> {
  const stored = load();
  if (!stored?.settings) return;
  await rpc('remove_push', { device_secret: stored.secret });
  await save(stored.secret, stored.settings);
}
