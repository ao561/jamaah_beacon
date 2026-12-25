import { useRef } from 'react';
import { installWorthOffering } from '../lib/install';
import { BottomSheet } from './BottomSheet';
import { InstallHelp } from './InstallHelp';
import { CARD, SheetHeader } from './ui';

const STEPS = [
  {
    title: 'Find one nearby',
    body: "You see what's on in the next 2 hours. Tap \"Later\" for the next 24, search for another place, or filter for what you need, like a sisters' space.",
  },
  {
    title: 'Count yourself in',
    body: 'You get the time, the exact spot and walking directions. Tapping "Count me in" lets the host know to expect you. "Verified" means the host signed in; anyone can host without. If it repeats and you come often, follow it.',
  },
  {
    title: 'Or host your own',
    body: "Pick the prayer and a time up to 24 hours ahead, mark the spot, and share the link with your group. It can repeat every week. If you'll host there again, save the place and pick it next time. You can also send short updates, like \"Use the side entrance\".",
  },
];

const TAPS_FOR_TRIAL = 5;

interface Props {
  onClose: () => void;
  /** Notifications can be tried, but aren't out yet. Tapping the first step's number 5 times turns them on here. */
  onTrial?: () => void;
  /** Notifications are on offer. */
  notifications: boolean;
}

/** "How it works", from the menu. */
export function HelpSheet({ onClose, onTrial, notifications }: Props) {
  const taps = useRef(0);
  return (
    <BottomSheet open onClose={onClose} labelledBy="help-title">
      <div className="space-y-5">
        <SheetHeader id="help-title" title="How it works" onClose={onClose} />
        <ol className={`${CARD} divide-y divide-line px-4`}>
          {STEPS.map(({ title, body }, i) => (
            <li key={title} className="flex gap-3.5 py-3.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-soon font-semibold text-on-soon" aria-hidden onClick={() => i === 0 && ++taps.current === TAPS_FOR_TRIAL && onTrial?.()}>
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-0.5 text-sm text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ol>
        {notifications && (
          <section aria-labelledby="push-help-title">
            <h3 id="push-help-title" className="font-semibold">
              Notifications
            </h3>
            <p className="mt-0.5 text-sm text-muted">
              Choose "Notifications" in the menu for a reminder before a jama'ah you've joined or host, and to hear if it changes or the host sends an update. You can turn them off there
              at any time. On an iPhone, add the app to your home screen first.
            </p>
          </section>
        )}
        <section aria-labelledby="mosques-help-title">
          <h3 id="mosques-help-title" className="font-semibold">
            Mosques and prayer times
          </h3>
          <p className="mt-0.5 text-sm text-muted">
            Square markers on the map are mosques. Tap one for directions, and its website if we have it. "Prayer times" in the menu are calculated for
            your area, so follow your mosque's own timetable where it differs.
          </p>
        </section>
        {installWorthOffering() && (
          <section aria-labelledby="install-title">
            <h3 id="install-title" className="mb-2 font-semibold">
              Keep it on your home screen
            </h3>
            <InstallHelp onInstalled={onClose} />
          </section>
        )}
        <p className="text-sm text-muted">
          No sign-up needed. Your exact location stays on your phone unless you host.{' '}
          <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-link underline underline-offset-4">
            Privacy policy
          </a>
        </p>
      </div>
    </BottomSheet>
  );
}
