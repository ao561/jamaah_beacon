// Live updates. Loaded after the first screen is up; import it with import().

import { RealtimeClient } from '@supabase/realtime-js';
import { areaFilter, type Area } from './area';
import type { ChangeHandlers } from './beacons';
import { SUPABASE_KEY, SUPABASE_URL } from './env';
import type { Prayer } from './types';

// Beacons are public, so this never needs the signed-in session.
const client = new RealtimeClient(`${SUPABASE_URL!.replace(/^http/, 'ws')}/realtime/v1`, {
  params: { apikey: SUPABASE_KEY! },
  accessToken: async () => SUPABASE_KEY!,
});

export function subscribeTo(area: Area, { onUpsert, onDelete, onLive }: ChangeHandlers): () => void {
  const table = { schema: 'public', table: 'prayers' };
  const filter = areaFilter(area);
  // Unique topic: StrictMode remounts would otherwise reuse a channel that's still closing.
  const channel = client
    .channel(`prayers-${Math.random().toString(36).slice(2)}`)
    .on<Prayer>('postgres_changes', { event: 'INSERT', ...table, filter }, ({ new: row }) => onUpsert(row))
    .on<Prayer>('postgres_changes', { event: 'UPDATE', ...table, filter }, ({ new: row }) => onUpsert(row))
    // Deletes can't be filtered by area: all they carry is the id.
    .on<Prayer>('postgres_changes', { event: 'DELETE', ...table }, ({ old }) => old.id && onDelete(old.id))
    .subscribe((status) => onLive(status === 'SUBSCRIBED'));
  return () => void client.removeChannel(channel);
}
