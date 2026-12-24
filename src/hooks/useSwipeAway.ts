import { useEffect, type RefObject } from 'react';
import { PANEL_QUERY } from '../lib/sheet';
import { useEvent } from './useEvent';

/** Finger movement before it counts as a swipe rather than a tap. */
const SLOP_PX = 4;
/** Pulled this far (or this share of a short sheet), it closes; a flick needs less. */
const CLOSE_PX = 110;
const CLOSE_SHARE = 0.35;
const LEAVE_MS = 200;

/**
 * Lets a sheet be swiped down to close it, from anywhere on it. If what's inside has been scrolled,
 * swiping scrolls that back up first. Does nothing where the sheet is a panel beside the map.
 */
export function useSwipeAway(ref: RefObject<HTMLElement | null>, open: boolean, onAway: () => void) {
  const away = useEvent(onAway);

  useEffect(() => {
    const sheet = ref.current;
    if (!open || !sheet) return;
    let drag: { x: number; y: number; target: Element; moving: boolean; lastY: number; lastT: number; speed: number } | null = null;
    let leaving: ReturnType<typeof setTimeout> | undefined;

    const start = (e: TouchEvent) => {
      drag = null;
      if (e.touches.length !== 1 || leaving || window.matchMedia(PANEL_QUERY).matches) return;
      const { clientX: x, clientY: y } = e.touches[0];
      drag = { x, y, target: e.target as Element, moving: false, lastY: y, lastT: e.timeStamp, speed: 0 };
    };

    const move = (e: TouchEvent) => {
      if (!drag) return;
      const { clientX, clientY } = e.touches[0];
      const [dx, dy] = [clientX - drag.x, clientY - drag.y];
      if (!drag.moving) {
        if (Math.hypot(dx, dy) < SLOP_PX) return;
        if (dy <= 0 || Math.abs(dx) > dy || !e.cancelable || scrolledWithin(drag.target, sheet)) {
          drag = null;
          return;
        }
        drag.moving = true;
        drag.y = clientY;
        sheet.style.transition = 'none';
      }
      e.preventDefault();
      sheet.style.translate = `0 ${Math.max(0, clientY - drag.y)}px`;
      const elapsed = e.timeStamp - drag.lastT;
      if (elapsed > 0) drag.speed = 0.6 * ((clientY - drag.lastY) / elapsed) + 0.4 * drag.speed;
      drag.lastY = clientY;
      drag.lastT = e.timeStamp;
    };

    const end = (e: TouchEvent) => {
      if (!drag?.moving) return;
      const speed = e.timeStamp - drag.lastT > 80 ? 0 : drag.speed;
      const heading = drag.lastY - drag.y + speed * 180;
      drag = null;
      // Read, so the browser animates from where the finger left it.
      void sheet.offsetHeight;
      sheet.style.transition = `translate ${LEAVE_MS}ms ease-out`;
      if (e.type === 'touchend' && heading > Math.min(CLOSE_PX, sheet.offsetHeight * CLOSE_SHARE)) {
        sheet.style.translate = '0 100%';
        leaving = setTimeout(away, LEAVE_MS);
      } else {
        sheet.style.translate = '0 0';
      }
    };

    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(leaving);
      sheet.style.translate = '';
      sheet.style.transition = '';
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
    };
  }, [ref, open, away]);
}

/** Whether anything between what's touched and the sheet has been scrolled down, so it should scroll back first. */
function scrolledWithin(target: Element, sheet: Element): boolean {
  for (let el: Element | null = target; el && el !== sheet; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
}
