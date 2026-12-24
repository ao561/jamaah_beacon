import { Download, EllipsisVertical, Share, SquarePlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { canPromptInstall, getPlatform, isInAppBrowser, onInstallAvailabilityChange, promptInstall } from '../lib/install';
import { PRIMARY } from './ui';

/** Platform-appropriate way to add the app to the home screen: a real button where possible, else steps. */
export function InstallHelp({ onInstalled }: { onInstalled?: () => void }) {
  const [canPrompt, setCanPrompt] = useState(canPromptInstall);
  useEffect(() => onInstallAvailabilityChange(() => setCanPrompt(canPromptInstall())), []);

  const platform = getPlatform();

  if (canPrompt) {
    return (
      <button
        type="button"
        onClick={async () => {
          if (await promptInstall()) onInstalled?.();
        }}
        className={PRIMARY}
      >
        <Download className="size-5" /> Install the app
      </button>
    );
  }

  if (isInAppBrowser()) {
    return (
      <p className="rounded-[1.125rem] bg-warning px-3.5 py-3 text-sm text-on-warning">
        You've opened this inside another app. Open it in {platform === 'ios' ? 'Safari' : 'Chrome'} first (look for "Open in
        browser" in the menu), then add it to your home screen from there.
      </p>
    );
  }

  const steps =
    platform === 'ios'
      ? [
          { icon: <Share className="size-4" />, text: "Tap the Share button in Safari's toolbar" },
          { icon: <SquarePlus className="size-4" />, text: 'Scroll down and tap "Add to Home Screen"' },
          { icon: null, text: 'Tap "Add", and it opens like an app from now on' },
        ]
      : [
          { icon: <EllipsisVertical className="size-4" />, text: "Tap your browser's menu" },
          { icon: <SquarePlus className="size-4" />, text: 'Tap "Add to Home screen" or "Install app"' },
          { icon: null, text: 'Confirm, and it opens like an app from now on' },
        ];

  return (
    <ol className="space-y-2">
      {steps.map(({ icon, text }, i) => (
        <li key={i} className="flex items-center gap-3 text-[0.9375rem]">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sand font-semibold">
            {i + 1}
          </span>
          <span className="flex items-center gap-1.5">
            {text}
            {icon && <span className="shrink-0 text-muted">{icon}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
