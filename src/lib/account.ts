import { rpc, select } from './api';
import { hasBackend } from './env';
import { pushStored } from './pushState';
import { authClient } from './session';
import type { Prayer } from './types';

// Optional accounts. Everything here needs Supabase; in demo mode accounts are unavailable.

export const accountsAvailable = hasBackend;

/**
 * Supabase's built-in mailer only delivers to the project's own team, so email sign-in stays
 * hidden until a custom SMTP sender is configured and VITE_EMAIL_SIGNIN=true is set.
 */
export const emailSignInEnabled = import.meta.env.VITE_EMAIL_SIGNIN === 'true';

export interface Profile {
  id: string;
  display_name: string | null;
  show_name: boolean;
}

export interface RegularSummary {
  id: string;
  salah_name: Prayer['salah_name'];
  location_name: string;
  time_of_day: string;
  timezone: string;
  days: number[];
  active: boolean;
  expires_at: string;
}

export interface MyJamaahs {
  hosting: Prayer[];
  regulars: RegularSummary[];
  joined: Prayer[];
}

/** Lists kept with the account. Looks at what lib/kept.ts stores before loading it: most people have none. */
const loadKept = async () => {
  const inUse = (key: string) => localStorage.getItem(key)?.includes('"account":"');
  return Promise.all([
    ...(inUse('saved_places') ? [import('./places').then((m) => m.places)] : []),
    ...(inUse('follows') ? [import('./follows').then((m) => m.follows)] : []),
  ]);
};

const redirectTo = () => window.location.origin + window.location.pathname;

/** Emails a sign-in link (and a 6-digit code, if the email template includes it). */
export async function sendSignInEmail(email: string): Promise<void> {
  const { error } = await (await authClient()).signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
  if (error) throw error;
}

export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const { error } = await (await authClient()).verifyOtp({ email, token: code, type: 'email' });
  if (error) throw error;
}

export async function signInWithGoogle(): Promise<void> {
  const { error } = await (await authClient()).signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  const kept = await loadKept();
  await Promise.all(kept.map((list) => list.sync()));
  const { error } = await (await authClient()).signOut();
  if (error) throw error;
  kept.forEach((list) => list.drop());
  if (pushStored()) {
    await import('./push').then((push) => push.forgetAccountPush()).catch((err) => console.warn('Notifications not updated', err));
  }
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const query = new URLSearchParams({ select: 'id,display_name,show_name', id: `eq.${userId}` });
  return (await select<Profile[]>('profiles', query))[0] ?? null;
}

/** Also records consent (the profile is created on first save) and updates the name on live beacons. */
export async function saveProfile(displayName: string | null, showName: boolean): Promise<Profile> {
  return rpc<Profile>('save_profile', { display_name: displayName, show_name: showName });
}

export async function deleteAccount(): Promise<void> {
  await rpc('delete_my_account');
  await (await authClient()).signOut({ scope: 'local' });
  (await loadKept()).forEach((list) => list.drop());
  if (pushStored()) {
    await import('./push').then((push) => push.turnOffPush()).catch((err) => console.warn('Notifications to be removed later', err));
  }
}

/** Beacon id -> role, for beacons still visible. */
export async function getMyMemberships(): Promise<Record<string, 'host' | 'attendee'>> {
  const rows = (await rpc<{ prayer_id: string; role: 'host' | 'attendee' }[] | null>('my_memberships')) ?? [];
  // A host who also has an attendee row is still the host.
  return rows.reduce<Record<string, 'host' | 'attendee'>>((acc, r) => {
    if (acc[r.prayer_id] !== 'host') acc[r.prayer_id] = r.role;
    return acc;
  }, {});
}

export async function getMyJamaahs(): Promise<MyJamaahs> {
  return (await rpc<MyJamaahs | null>('my_jamaahs')) ?? { hosting: [], regulars: [], joined: [] };
}

export async function restartRegular(regularId: string): Promise<void> {
  if (!(await rpc<boolean>('restart_regular_prayer', { regular_id: regularId }))) throw new Error("Couldn't restart it.");
}
