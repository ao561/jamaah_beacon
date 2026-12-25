// What a link was for, once the jama'ah it points to is over (supabase/migrations/0019_old_links.sql).

import { rpc } from './api';
import { hasBackend } from './env';
import type { Series } from './follows';
import type { SalahName } from './types';

export interface OldLink {
  salah_name: SalahName;
  location_name: string;
  latitude: number;
  longitude: number;
  /** When it started. Null if it was cancelled, or was more than about a day ago. */
  was: string | null;
  /** For a regular one: what it's doing now. */
  series: Series | null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Null when nothing's known about it any more. `series` is only in links to regular ones. */
export async function lookUpOldLink(id: string, series: string | null): Promise<OldLink | null> {
  // They come straight from the address bar.
  if (!hasBackend || !UUID.test(id)) return null;
  return rpc<OldLink | null>('old_link', { prayer_id: id, series_id: series && UUID.test(series) ? series : null });
}
