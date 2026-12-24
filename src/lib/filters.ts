import type { Prayer, SalahName } from './types';

export interface Filters {
  salah: SalahName | 'All';
  sisters: boolean;
  wudu: boolean;
  verified: boolean;
  /** How far the list looks, or null to widen only when little is on. */
  radiusKm: number | null;
}

export const NO_FILTERS: Filters = { salah: 'All', sisters: false, wudu: false, verified: false, radiusKm: null };

export const matches = (b: Prayer, f: Filters): boolean =>
  (f.salah === 'All' || b.salah_name === f.salah) &&
  (!f.sisters || b.sisters_friendly) &&
  (!f.wudu || b.wudu_nearby) &&
  (!f.verified || Boolean(b.host_verified));

/** How many are on, for the button. */
export const countFilters = (f: Filters): number =>
  [f.salah !== 'All', f.sisters, f.wudu, f.verified, f.radiusKm !== null].filter(Boolean).length;
