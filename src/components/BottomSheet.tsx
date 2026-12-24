import { useEffect, useRef, type ReactNode } from 'react';
import { useSwipeAway } from '../hooks/useSwipeAway';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Swiped down on a phone, if that should do something gentler than `onClose`. */
  onSwipeAway?: () => void;
  labelledBy: string;
  children: ReactNode;
  /** Stays in view below what scrolls. */
  footer?: ReactNode;
}

/**
 * Slide-up panel over the map on phones, swiped down to close; over the list's panel from the `md` breakpoint, so
 * the map stays visible beside it (App measures it via `data-sheet` to keep pins in view).
 *
 * Stays mounted while closed (just hidden) so form state survives being tucked away, e.g.
 * while the host adjusts the pin.
 */
export function BottomSheet({ open, onClose, onSwipeAway, labelledBy, children, footer }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  useSwipeAway(sheet, open, onSwipeAway ?? onClose);

  // Keyboards and screen readers start from its title, and go back to where they were afterwards.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    document.getElementById(labelledBy)?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open, labelledBy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div
      role="dialog"
      data-sheet
      aria-labelledby={labelledBy}
      hidden={!open}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[1100] md:top-0 md:right-auto md:flex md:w-panel"
    >
      {/* The host form (with a footer) leaves room for its pin above it, where the screen's tall enough. */}
      <div
        ref={sheet}
        className={`pointer-events-auto mx-auto flex ${footer ? 'max-h-[min(85dvh,max(30rem,calc(100dvh-10.5rem)))]' : 'max-h-[85dvh]'} w-full animate-sheet-up flex-col overflow-hidden rounded-t-[1.75rem] bg-paper shadow-[0_-6px_30px_rgb(40_30_10/0.2)] md:h-full md:max-h-full md:rounded-none md:shadow-[4px_0_24px_rgb(40_30_10/0.12)]`}
      >
        <div className="grid h-7 shrink-0 touch-none place-items-center md:h-5" aria-hidden>
          <div className="h-[5px] w-10 rounded-full bg-handle md:hidden" />
        </div>
        <div className={`overflow-y-auto overscroll-contain px-5 ${footer ? 'pb-4 md:flex-1' : 'pb-[max(1.25rem,env(safe-area-inset-bottom))]'}`}>
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line px-3.5 pt-3 pb-[max(1.125rem,env(safe-area-inset-bottom))] md:px-5">{footer}</div>}
      </div>
    </div>
  );
}
