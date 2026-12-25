// For whoever looks after the app: what's been reported, and acting on it. The server checks who's asking
// each time, and only ever tells an admin's phones about reports (supabase/migrations/0018_report_notifications.sql).

import { rpc } from './api';
import type { ReportReason } from './reports';
import type { Prayer } from './types';

export interface ReportedUpdate {
  id: string;
  /** What the host wrote. */
  body: string;
  at: string;
  hidden: boolean;
  /** An admin has said it's fine, so more reports don't hide it. */
  kept: boolean;
  count: number;
}

/** A jama'ah that's been reported, or one of its host's updates has. */
export interface Reported extends Prayer {
  kept: boolean;
  /** The latest first. */
  reports: { reason: ReportReason; at: string }[];
  updates: ReportedUpdate[];
}

export const isAdmin = () => rpc<boolean>('is_admin');

export const getReports = () => rpc<Reported[]>('get_reports');

/** Takes one down, or puts it back. For one that's still up, false keeps it up. Returns the list as it is now. */
export const reviewReport = (id: string, takeDown: boolean) => rpc<Reported[]>('review_report', { prayer_id: id, take_down: takeDown });

export const reviewUpdate = (id: string, takeDown: boolean) => rpc<Reported[]>('review_update', { update_id: id, take_down: takeDown });

/** "2 × Not a real jama'ah": each reason once, the most common first. */
export function countReasons(reports: Reported['reports'], labels: Record<ReportReason, string>): string[] {
  const counts = new Map<ReportReason, number>();
  for (const { reason } of reports) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([reason, n]) => (n > 1 ? `${n} × ${labels[reason]}` : labels[reason]));
}
