import { divIcon, type DivIcon } from 'leaflet';
import type { Stage } from './stage';

// Pins are worded labels. They're as wide as their words, so CSS (not Leaflet) puts the tip on
// the spot: see .beacon-icon in index.css.

interface BeaconIconOptions {
  /** "Asr 14:15" */
  label: string;
  stage: Stage;
  count: number;
  regular: boolean;
  selected: boolean;
  pending: boolean;
  confirm: boolean;
}

// Icons are cached by what they show, so react-leaflet doesn't rebuild DOM on every tick.
const cache = new Map<string, DivIcon>();
/** Labels that count down leave old ones behind. */
const CACHE_LIMIT = 1000;

function cached(key: string, html: () => string): DivIcon {
  let icon = cache.get(key);
  if (!icon) {
    if (cache.size >= CACHE_LIMIT) cache.clear();
    // No size, so Leaflet leaves width and margins to the stylesheet.
    icon = divIcon({ className: 'beacon-icon', iconSize: undefined, html: html() });
    cache.set(key, icon);
  }
  return icon;
}

const REPEAT_SIGN =
  '<svg class="beacon-repeat" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';

export function beaconIcon(o: BeaconIconOptions): DivIcon {
  const classes = ['beacon-pin', o.stage, o.selected && 'selected', o.pending && 'pending', o.confirm && 'confirm'].filter(Boolean).join(' ');
  return cached(
    `${classes}|${o.label}|${o.count}|${o.regular}`,
    () => `<div class="${classes}">${o.regular ? REPEAT_SIGN : ''}${o.label}<span class="beacon-count">${o.count}</span></div>`,
  );
}

/** Several beacons too close together to show separately. */
export function groupIcon(count: number, live: boolean): DivIcon {
  return cached(
    `group|${count}|${live}`,
    () => `<div class="beacon-pin group">${count} jama'ahs${live ? '<span class="beacon-count now">now</span>' : ''}</div>`,
  );
}

/** The host's pin: "Your spot" while they place it, then what others will see. */
export const draftIcon = (label: string | null): DivIcon =>
  cached(
    `draft|${label}`,
    () => `<div class="beacon-pin selected draft">${label === null ? 'Your spot' : `${label}<span class="beacon-count">1</span>`}</div>`,
  );

export const userIcon = divIcon({
  className: 'beacon-dot',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
  html: '<div class="user-dot"></div>',
});
