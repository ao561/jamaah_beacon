import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useEvent } from '../hooks/useEvent';
import { settle, type SheetHeights, type SheetPosition } from '../lib/sheet';

interface Props {
  position: SheetPosition;
  onPosition: (position: SheetPosition) => void;
  heights: SheetHeights;
  /** Wide screens: a fixed panel beside the map instead of a sheet that moves. */
  panel: boolean;
  /** Out of the way, e.g. while hosting. */
  tucked: boolean;
  children: ReactNode;
}

const NEXT: Record<SheetPosition, SheetPosition> = { peek: 'half', half: 'full', full: 'half' };
/** Finger movement before it counts as a swipe rather than a tap. */
const SLOP_PX = 4;

/**
 * The sheet over the map that holds the nearby list, or one jama'ah's details. It rests in three
 * positions, by swiping anywhere on it or with the button at the top. It's always full height and
 * slides down out of view, so moving it never lays out what's inside again.
 */
export function HomeSheet({ position, onPosition, heights, panel, tucked, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  const current = useEvent(() => ({ position, heights, still: panel || tucked }));
  const moveTo = useEvent(onPosition);

  useEffect(() => {
    const sheet = ref.current!;
    let drag: { x: number; y: number; from: number; scroller: Element | null; moving: boolean; lastY: number; lastT: number; speed: number } | null = null;

    const start = (e: TouchEvent) => {
      drag = null;
      if (e.touches.length !== 1 || current().still) return;
      const { clientX: x, clientY: y } = e.touches[0];
      const scroller = (e.target as Element).closest('.sheet-scroll');
      const from = window.innerHeight - sheet.getBoundingClientRect().top;
      drag = { x, y, from, scroller, moving: false, lastY: y, lastT: e.timeStamp, speed: 0 };
    };

    const move = (e: TouchEvent) => {
      if (!drag) return;
      const { clientX, clientY } = e.touches[0];
      const [dx, dy] = [clientX - drag.x, clientY - drag.y];
      if (!drag.moving) {
        if (Math.hypot(dx, dy) < SLOP_PX) return;
        const scrolls = current().position === 'full' && drag.scroller && (dy < 0 || drag.scroller.scrollTop > 0);
        // Sideways is for the row of prayers; otherwise the finger is scrolling the list.
        if (Math.abs(dx) > Math.abs(dy) || scrolls || !e.cancelable) {
          drag = null;
          return;
        }
        drag.moving = true;
        drag.y = clientY;
        sheet.style.transition = 'none';
      }
      e.preventDefault();
      const height = Math.min(current().heights.full, Math.max(60, drag.from - (clientY - drag.y)));
      sheet.style.translate = `0 calc(100% - ${height}px)`;
      const elapsed = e.timeStamp - drag.lastT;
      if (elapsed > 0) drag.speed = 0.6 * ((drag.lastY - clientY) / elapsed) + 0.4 * drag.speed;
      drag.lastY = clientY;
      drag.lastT = e.timeStamp;
    };

    const end = (e: TouchEvent) => {
      if (!drag?.moving) return;
      const paused = e.timeStamp - drag.lastT > 80;
      const height = drag.from - (drag.lastY - drag.y);
      const speed = paused ? 0 : drag.speed;
      drag = null;
      sheet.style.transition = '';
      // Read, so the browser animates from where the finger left it.
      void sheet.offsetHeight;
      sheet.style.translate = '';
      moveTo(settle(current().heights, height, speed));
    };

    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    return () => {
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
    };
  }, [current, moveTo]);

  return (
    <section
      ref={ref}
      data-position={position}
      data-tucked={tucked || undefined}
      aria-label="Jama'ahs"
      style={{ '--sheet-height': sheetHeightCss(position, heights) } as CSSProperties}
      className="home-sheet fixed inset-x-0 bottom-0 z-[1050] flex flex-col overflow-hidden rounded-t-[1.75rem] bg-paper text-ink shadow-[0_-6px_30px_rgb(40_30_10/0.2)] md:right-auto md:w-panel md:rounded-none md:pt-18 md:shadow-[4px_0_24px_rgb(40_30_10/0.12)]"
    >
      <button
        type="button"
        onClick={() => onPosition(NEXT[position])}
        aria-label={position === 'full' ? 'Show more of the map' : 'Show more of the list'}
        className="grid h-7 w-full shrink-0 touch-none place-items-center md:hidden"
      >
        <span className="h-[5px] w-10 rounded-full bg-handle" />
      </button>
      {children}
    </section>
  );
}

/** The peek keeps its row of text clear of the phone's home bar. */
export const sheetHeightCss = (position: SheetPosition, heights: SheetHeights) =>
  position === 'peek' ? `calc(${heights.peek}px + env(safe-area-inset-bottom))` : `${heights[position]}px`;
