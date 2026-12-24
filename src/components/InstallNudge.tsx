import { X } from 'lucide-react';
import { InstallHelp } from './InstallHelp';
import { Logo } from './Logo';

/** One-time "add to home screen" card, shown after someone first joins or hosts. */
export function InstallNudge({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1150] flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div
        role="dialog"
        aria-labelledby="install-nudge-title"
        className="pointer-events-auto w-full max-w-md animate-sheet-up rounded-[1.75rem] border border-line bg-paper p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-start gap-3">
          <Logo className="size-11 shrink-0" />
          <div className="flex-1">
            <p id="install-nudge-title" className="font-semibold">
              Add Jama'ah Beacon to your home screen?
            </p>
            <p className="text-sm text-muted">Open it in one tap next time, like an app.</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Not now"
            className="-mt-1.5 -mr-1.5 grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand"
          >
            <X className="size-4" />
          </button>
        </div>
        <InstallHelp onInstalled={onDismiss} />
      </div>
    </div>
  );
}
