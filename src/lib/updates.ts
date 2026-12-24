// Short updates from a jama'ah's host. The rules (length, links, limits, reports) are kept by the
// database: see supabase/migrations/0014_host_updates.sql.

import { rpc } from './api';
import { hasBackend } from './env';
import { addReported, getDeviceId, getReported } from './reports';

export interface HostUpdate {
  id: string;
  body: string;
  created_at: string;
}

export const UPDATE_MAX = 140;
export const READY_MADE = ['Use the side entrance', 'Look for us at the main doors', 'Bring your own prayer mat', "It's busy, please come early"];

/** Without the ones reported from this device. */
const shown = (list: HostUpdate[]) => {
  const reported = getReported();
  return list.filter((u) => !reported.has(u.id));
};

export const getUpdates = async (prayerId: string) => shown(await rpc<HostUpdate[]>('get_updates', { prayer_id: prayerId }));

/** Host only. Like the next one, returns the new list, newest first. */
export async function sendUpdate(prayerId: string, token: string | null, body: string): Promise<HostUpdate[]> {
  if (!hasBackend) return [{ id: String(Date.now()), body, created_at: new Date().toISOString() }];
  return shown(await rpc<HostUpdate[]>('send_update', { prayer_id: prayerId, token, body }));
}

export async function deleteUpdate(id: string, token: string | null): Promise<HostUpdate[]> {
  if (!hasBackend) return [];
  return shown(await rpc<HostUpdate[]>('delete_update', { update_id: id, token }));
}

/** It goes from this device straight away, and from everyone's after a second report. */
export function reportUpdate(id: string): void {
  addReported(id);
  rpc('report_update', { update_id: id, device_id: getDeviceId() }).catch((err) => console.warn('Report not sent', err));
}
