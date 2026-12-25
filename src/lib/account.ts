import { rpc, select } from './api';
import { hasBackend } from './env';
import type { Prayer } from './types';

// Optional accounts. Everything here needs Supabase; in demo mode accounts are unavailable. Signing in and
// out is in lib/signIn.ts, which most people never need.

export const accountsAvailable = hasBackend;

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
}

export interface MyJamaahs {
  hosting: Prayer[];
  regulars: RegularSummary[];
  joined: Prayer[];
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const query = new URLSearchParams({ select: 'id,display_name,show_name', id: `eq.${userId}` });
  return (await select<Profile[]>('profiles', query))[0] ?? null;
}

/** Also records consent (the profile is created on first save) and updates the name on live beacons. */
export async function saveProfile(displayName: string | null, showName: boolean): Promise<Profile> {
  return rpc<Profile>('save_profile', { display_name: displayName, show_name: showName });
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
