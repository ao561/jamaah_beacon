// The little about notifications that the first screen needs. Everything else is in lib/push.ts,
// which is only fetched for people who use them.

import { hasBackend } from './env';
import { getPlatform, isStandalone } from './install';

/** The public half of the keys messages are signed with (scripts/push-keys.mjs). */
export const PUSH_KEY = import.meta.env.VITE_PUSH_PUBLIC_KEY?.trim();

export const PUSH_STORE = 'push';
const NUDGE_KEY = 'push_nudge_dismissed';
const TRIAL_KEY = 'push_trial';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string) => {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // Not remembered; harmless.
  }
};

/** Until VITE_PUSH_OPEN is "true", only phones that joined the trial see any of this. */
export const pushInTrial = Boolean(PUSH_KEY && hasBackend) && import.meta.env.VITE_PUSH_OPEN !== 'true';
export const joinPushTrial = () => write(TRIAL_KEY);

export const pushOffered = () => Boolean(PUSH_KEY && hasBackend) && (!pushInTrial || read(TRIAL_KEY) === '1');

/** Turned on here, or turned off while offline and still to be removed from the server. */
export const pushStored = () => read(PUSH_STORE) !== null;

/** Whether to suggest them after joining: only once, and only where they can work. On iPhones they first need the app on the home screen. */
export const pushWorthSuggesting = () =>
  pushOffered() &&
  read(NUDGE_KEY) !== '1' &&
  ('PushManager' in window && 'Notification' in window ? Notification.permission !== 'denied' : getPlatform() === 'ios' && !isStandalone());
export const dismissPushNudge = () => write(NUDGE_KEY);
