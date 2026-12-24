import { useEffect, type ReactNode } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
}

/**
 * Slide-up panel over the map on phones; over the list's panel from the `md` breakpoint, so
 * the map stays visible beside it (App measures it via `data-sheet` to keep pins in view).
 *
 * Stays mounted while closed (just hidden) so form state survives being tucked away, e.g.
 * while the host adjusts the pin.
 */
export function BottomSheet({ open, onClose, labelledBy, children }: Props) {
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
      <div className="pointer-events-auto mx-auto flex max-h-[85dvh] w-full animate-sheet-up flex-col overflow-hidden rounded-t-[1.75rem] bg-paper shadow-[0_-6px_30px_rgb(40_30_10/0.2)] md:h-full md:max-h-full md:rounded-none md:shadow-[4px_0_24px_rgb(40_30_10/0.12)]">
        <div className="flex justify-center pt-2.5 pb-1 md:pb-3" aria-hidden>
          <div className="h-1.5 w-10 rounded-full bg-handle md:hidden" />
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>
  );
}
