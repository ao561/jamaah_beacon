import type { Prayer } from './types';

/**
 * What the host left unticked, like "a sisters' space or wudu nearby", or null if they ticked it all.
 * They may just not have thought of it, so this is never put as there being none.
 */
export function unmentioned({ sisters_friendly, wudu_nearby }: Pick<Prayer, 'sisters_friendly' | 'wudu_nearby'>): string | null {
  return [!sisters_friendly && "a sisters' space", !wudu_nearby && 'wudu nearby'].filter(Boolean).join(' or ') || null;
}
