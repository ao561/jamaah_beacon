// The home sheet's positions, and how much of the map they leave uncovered.

export type SheetPosition = 'peek' | 'half' | 'full';

/** From here the list gets its own panel beside the map (Tailwind's `md`). */
export const PANEL_QUERY = '(min-width: 48rem)';
/** From here there's also room for the details beside the map (Tailwind's `lg`). */
export const DETAILS_CARD_QUERY = '(min-width: 64rem)';

const HEADER_REM = 4.875;
const DETAILS_CARD_REM = 23;

export interface SheetHeights {
  peek: number;
  half: number;
  full: number;
}

/** Heights in pixels. Details get more room than the list, and a jama'ah's also need some for the button below them. */
export function sheetHeights(viewport: number, rem: number, details: boolean, button = false): SheetHeights {
  const full = Math.max(0, viewport - HEADER_REM * rem);
  const peek = Math.min(full, (button ? 14.5 : details ? 9.5 : 8.5) * rem);
  const wanted = details ? viewport * 0.62 : viewport * 0.535;
  return { peek, half: Math.min(full, Math.max(wanted, peek + (button ? 4 : 8) * rem)), full };
}

/** Where a sheet let go of at `height`, moving at `velocity` (px per ms, up is positive), comes to rest. */
export function settle(heights: SheetHeights, height: number, velocity: number): SheetPosition {
  const heading = height + velocity * 180;
  return (['peek', 'half', 'full'] as const).reduce((best, p) =>
    Math.abs(heights[p] - heading) < Math.abs(heights[best] - heading) ? p : best,
  );
}

export interface Covered {
  top: number;
  right: number;
  bottom: number;
}

/** The parts of the map hidden behind the header, sheet and details card, in pixels. */
export function coveredMap(o: { viewport: number; rem: number; panel: boolean; detailsCard: boolean; sheet: number }): Covered {
  if (o.panel) return { top: 0, right: o.detailsCard ? DETAILS_CARD_REM * o.rem : 0, bottom: 0 };
  return { top: HEADER_REM * o.rem, right: 0, bottom: o.sheet };
}

/** The centre of what's left, measured from the centre of a map of this size. */
export function visibleCentreOffset(width: number, height: number, covered: Covered): [x: number, y: number] {
  // A sheet that covers nearly everything still leaves a strip to aim for.
  const bottom = Math.max(height - covered.bottom, covered.top + 80);
  return [(width - covered.right) / 2 - width / 2, (covered.top + bottom) / 2 - height / 2];
}
