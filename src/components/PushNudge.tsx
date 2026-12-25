import { Bell, X } from 'lucide-react';
import { PRIMARY } from './ui';

/** Offered once, after someone first joins or hosts, above the button at the bottom. The phone's own question only comes after the next page. */
export function PushNudge({ hosting, onOpen, onDismiss }: { hosting: boolean; onOpen: () => void; onDismiss: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1150] flex justify-center p-3 pb-[calc(4.5rem+max(1.125rem,env(safe-area-inset-bottom)))] md:left-panel md:pb-3">
      <div
        role="dialog"
        aria-labelledby="push-nudge-title"
        className="pointer-events-auto w-full max-w-md animate-sheet-up rounded-[1.75rem] border border-line bg-paper p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-soon text-on-soon">
            <Bell className="size-5.5" aria-hidden />
          </span>
          <div className="flex-1">
            <p id="push-nudge-title" className="font-semibold">
              {hosting ? 'Want to know when people join?' : 'Want a reminder?'}
            </p>
            <p className="text-sm text-muted">
              {hosting ? "We can tell you who's coming in numbers, and remind you 15 minutes before." : 'We can remind you 15 minutes before, and tell you if it changes.'}
            </p>
          </div>
          <button type="button" onClick={onDismiss} aria-label="Not now" className="-mt-1.5 -mr-1.5 grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand">
            <X className="size-4" />
          </button>
        </div>
        <button type="button" onClick={onOpen} className={PRIMARY}>
          Set up notifications
        </button>
      </div>
    </div>
  );
}
