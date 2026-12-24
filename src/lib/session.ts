// The signed-in session. Most people never sign in, so Supabase's auth library is only loaded
// for those who have, are returning from a sign-in, or open the account sheet and start one.

import type { AuthClient as AuthClientClass, Session } from '@supabase/auth-js';
import { hasBackend, SUPABASE_KEY, SUPABASE_URL } from './env';
import { ConnectionError } from './errors';

// The key supabase-js uses, so people who signed in before this file existed stay signed in.
const STORAGE_KEY = hasBackend ? `sb-${new URL(SUPABASE_URL!).hostname.split('.')[0]}-auth-token` : '';

type AuthClient = InstanceType<typeof AuthClientClass>;

const listeners = new Set<(session: Session | null) => void>();
let client: Promise<AuthClient> | null = null;

/** Signed in already, or coming back from Google or an email link (tokens or an error in the fragment). */
function mayHaveSession(): boolean {
  if (!hasBackend) return false;
  if (/[#&](access_token|error|error_code|error_description)=/.test(window.location.hash)) return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function authClient(): Promise<AuthClient> {
  if (!hasBackend) return Promise.reject(new Error('Accounts need the app to be connected to Supabase.'));
  client ??= import('@supabase/auth-js').then(
    ({ AuthClient }) => {
      // Accounts are optional; a session only exists once someone signs in. Implicit flow so a
      // magic link works even when opened in a different browser from the one that asked for it.
      const auth = new AuthClient({
        url: `${SUPABASE_URL}/auth/v1`,
        headers: { apikey: SUPABASE_KEY!, Authorization: `Bearer ${SUPABASE_KEY}` },
        storageKey: STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
      });
      auth.onAuthStateChange((_event, session) => listeners.forEach((fn) => fn(session)));
      return auth;
    },
    () => {
      client = null; // Didn't download; try again next time.
      throw new ConnectionError();
    },
  );
  return client;
}

export async function getSession(): Promise<Session | null> {
  if (!client && !mayHaveSession()) return null;
  const { data } = await (await authClient()).getSession();
  return data.session;
}

/** Null when nobody is signed in; requests then go out anonymously. */
export const accessToken = async () => (await getSession())?.access_token ?? null;

export function onSessionChange(fn: (session: Session | null) => void): () => void {
  listeners.add(fn);
  // Signing in on another tab: this tab may not have the auth library to notice by itself.
  const onStorage = (e: StorageEvent) => {
    if (hasBackend && e.key === STORAGE_KEY && e.newValue && !client) void authClient().catch(() => {});
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}
