// Signing in and out, and deleting the account. Only fetched with the account sheet.

import { rpc } from './api';
import { pushStored } from './pushState';
import { authClient } from './session';

/**
 * Supabase's built-in mailer only delivers to the project's own team, so email sign-in stays
 * hidden until a custom SMTP sender is configured and VITE_EMAIL_SIGNIN=true is set.
 */
export const emailSignInEnabled = import.meta.env.VITE_EMAIL_SIGNIN === 'true';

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

export async function deleteAccount(): Promise<void> {
  await rpc('delete_my_account');
  await (await authClient()).signOut({ scope: 'local' });
  (await loadKept()).forEach((list) => list.drop());
  if (pushStored()) {
    await import('./push').then((push) => push.turnOffPush()).catch((err) => console.warn('Notifications to be removed later', err));
  }
}
