import { TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';

// Pieces the sheets share, so they look and behave alike.

export const PRIMARY =
  'flex h-14 w-full items-center justify-center gap-2 rounded-[1.125rem] bg-brand text-[1.0625rem] font-semibold text-on-brand transition hover:bg-brand-strong active:scale-[0.98] disabled:bg-sand disabled:text-muted';
export const SECONDARY =
  'flex h-12 w-full items-center justify-center gap-2 rounded-[1.125rem] border border-line bg-card font-semibold transition hover:bg-sand disabled:opacity-50';
export const INPUT = 'w-full rounded-[0.875rem] border border-handle bg-card px-3.5 py-3 text-base placeholder:text-muted';
export const CARD = 'rounded-[1.125rem] border border-line bg-card';

export function SheetHeader({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} tabIndex={-1} className="text-[1.375rem] leading-tight font-semibold outline-none">
        {title}
      </h2>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand">
        <X className="size-5" />
      </button>
    </div>
  );
}

export function Callout({ tone, children }: { tone: 'warning' | 'error'; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : undefined}
      className={`flex items-start gap-2.5 rounded-[1.125rem] px-3.5 py-3 text-sm ${
        tone === 'error' ? 'bg-error-soft text-on-error-soft' : 'bg-warning text-on-warning'
      }`}
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function Switch({ checked, onChange, icon, label }: { checked: boolean; onChange: (value: boolean) => void; icon?: ReactNode; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left"
    >
      {icon && <span className="text-link">{icon}</span>}
      <span className="flex-1 font-medium">{label}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-brand' : 'bg-muted'}`} aria-hidden>
        <span className={`absolute top-0.5 size-6 rounded-full bg-card shadow transition-all ${checked ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}
