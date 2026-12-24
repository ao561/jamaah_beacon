import { CircleCheck, TriangleAlert, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

export interface ToastMessage {
  id: number;
  tone: 'success' | 'error';
  text: string;
}

export function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(onDismiss, 4000);
    return () => clearTimeout(id);
  }, [toast, onDismiss]);

  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(4.875rem+env(safe-area-inset-top))] z-[1200] flex justify-center px-4 md:top-5 md:left-panel" aria-live="polite">
      <div
        className={`flex max-w-sm animate-sheet-up items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium shadow-xl ${
          toast.tone === 'success' ? 'bg-ink text-paper' : 'bg-danger text-card'
        }`}
      >
        {toast.tone === 'success' ? <CircleCheck className="size-5 shrink-0" /> : <TriangleAlert className="size-5 shrink-0" />}
        {toast.text}
      </div>
    </div>
  );
}

/** A floating instruction/status card just below the nav. */
export function Banner({ children, action, onDismiss }: { children: ReactNode; action?: ReactNode; onDismiss?: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(4.875rem+env(safe-area-inset-top))] z-[1000] flex justify-center px-3.5 md:top-5 md:left-panel">
      <div className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-2 rounded-[1.125rem] bg-ink py-2.5 pr-2.5 pl-4 text-sm text-paper shadow-xl">
        <div role="status" className="min-w-0 grow basis-28">{children}</div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {onDismiss && (
            <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-my-1 -mr-2 grid size-11 place-items-center rounded-full">
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function BannerButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-10 shrink-0 rounded-full bg-card px-4 text-sm font-semibold text-ink hover:bg-sand"
    >
      {children}
    </button>
  );
}
