import { useState, type ReactNode } from 'react';
import { useKept } from '../hooks/useKept';
import { follows } from '../lib/follows';
import { getPlatform } from '../lib/install';
import {
  changePush,
  DEFAULT_PUSH_SETTINGS,
  pushSettings,
  pushStatus,
  REMINDER_MINUTES,
  turnOffPush,
  turnOnPush,
  type PushSettings,
} from '../lib/push';
import { BottomSheet } from './BottomSheet';
import { InstallHelp } from './InstallHelp';
import { Callout, CARD, INPUT, PRIMARY, SECONDARY, SheetHeader, Switch } from './ui';

const FOLLOW_DEFAULT = { before: 60 } as const;

const message = (err: unknown) => (err as { message?: string } | null)?.message ?? 'Something went wrong. Please try again.';

interface Props {
  offline: boolean;
  onClose: () => void;
  notify: (tone: 'success' | 'error', text: string) => void;
}

export function NotificationsSheet({ offline, onClose, notify }: Props) {
  const [status, setStatus] = useState(pushStatus);
  const [settings, setSettings] = useState<PushSettings>(() => pushSettings() ?? DEFAULT_PUSH_SETTINGS);
  const [busy, setBusy] = useState(false);
  const following = useKept(follows).items.some((f) => !f.ended);
  const [error, setError] = useState<string | null>(null);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      console.error('Notifications not saved', err);
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    attempt(async () => {
      // What they've just read covers ones they follow, if there are any.
      const next = { ...settings, follow: following ? FOLLOW_DEFAULT : null };
      const on = await turnOnPush(next);
      setSettings(next);
      setStatus(pushStatus());
      if (on) notify('success', 'Notifications are on.');
    });

  const change = (changes: Partial<PushSettings>) => {
    const next = { ...settings, ...changes };
    setSettings(next);
    if (status !== 'on') return;
    void attempt(async () => {
      try {
        await changePush(next);
      } catch (err) {
        // Show what's really in force.
        setSettings(settings);
        throw err;
      }
    });
  };

  const turnOff = () =>
    attempt(async () => {
      await turnOffPush().catch((err) => console.warn('To be removed from the server later', err));
      setStatus(pushStatus());
      notify('success', 'Notifications are off.');
    });

  const hideDetails = (
    <Switch checked={settings.hideDetails} onChange={(value) => change({ hideDetails: value })} label="Hide details on the lock screen" />
  );

  return (
    <BottomSheet open onClose={onClose} labelledBy="push-title">
      <div className="space-y-4">
        <SheetHeader id="push-title" title="Notifications" onClose={onClose} />
        {error && <Callout tone="error">{error}</Callout>}
        {offline && (status === 'on' || status === 'off') && <Callout tone="warning">You're offline. Changes can be saved once you're back online.</Callout>}

        {status === 'unsupported' && <p>This browser can't show notifications from this app. Changes still show here whenever you open it.</p>}
        {status === 'install' && (
          <>
            <p>iPhones only allow notifications for apps on the home screen. Add this one, then open it from there.</p>
            <InstallHelp />
            <p className="text-sm text-muted">
              Then find "Notifications" in the menu there. A jama'ah you joined in Safari may not carry over: you're still counted, but reminders only work
              for ones you join in the new app.
            </p>
          </>
        )}
        {status === 'blocked' && (
          <p>
            Notifications are blocked for this app. To use them, allow them in{' '}
            {getPlatform() === 'ios' ? "your iPhone's Settings, under Notifications" : "your browser's settings for this site"}, then come back here.
          </p>
        )}

        {status === 'off' && (
          <>
            <p>Get a reminder before a jama'ah you've joined or host, and hear if it changes, is cancelled or the host sends an update.</p>
            <div className={CARD}>{hideDetails}</div>
            <div className="space-y-2 rounded-[1.125rem] bg-sand p-3.5 text-sm">
              <p className="font-semibold">What we'd store</p>
              <p>
                This phone's notification address, your choices, and which jama'ahs this phone joins or hosts
                {following && ', and which regular ones it follows. Following shows a habit, such as where you pray every Friday'}. That could suggest your
                religion, so we only do it if you agree. We don't store your name or email with it.
              </p>
              <p>
                Each jama'ah is forgotten about a day after it starts. The rest is deleted when you turn this off, or after 90 days without opening the app. Weekly backups are deleted after
                about 4 weeks.{' '}
                <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-link underline underline-offset-4">
                  Privacy policy
                </a>
              </p>
            </div>
            <button type="button" onClick={turnOn} disabled={busy || offline} className={PRIMARY}>
              {busy ? 'Turning on…' : 'Agree and turn on'}
            </button>
          </>
        )}

        {status === 'on' && (
          <>
            {following && !settings.follow && (
              <div className="space-y-3 rounded-[1.125rem] bg-sand p-3.5 text-sm">
                <p className="font-semibold">Hear about jama'ahs you follow?</p>
                <p>
                  We'd tell you an hour before one is on, and if it changes, is cancelled or ends. For that we'd also store which regular jama'ahs this phone
                  follows. That shows a habit, such as where you pray every Friday, so we only do it if you agree. It's deleted when you unfollow them or
                  turn this off, and from weekly backups after about 4 weeks.
                </p>
                <button type="button" onClick={() => change({ follow: FOLLOW_DEFAULT })} disabled={busy || offline} className={PRIMARY}>
                  Agree and turn on
                </button>
              </div>
            )}
            <div className={`${CARD} divide-y divide-line`}>
              <Row label="Remind me">
                <select
                  aria-label="Remind me"
                  value={settings.reminder ?? ''}
                  disabled={offline}
                  onChange={(e) => change({ reminder: e.target.value ? (Number(e.target.value) as PushSettings['reminder']) : null })}
                  className={`${INPUT} w-auto! py-2!`}
                >
                  <option value="">Never</option>
                  {REMINDER_MINUTES.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes === 60 ? '1 hour before' : `${minutes} min before`}
                    </option>
                  ))}
                </select>
              </Row>
              <Switch checked={settings.changes} onChange={(changes) => change({ changes })} label="Changes and cancellations" />
              <Switch checked={settings.updates !== false} onChange={(updates) => change({ updates })} label="Updates from hosts" />
              <Switch checked={settings.joins} onChange={(joins) => change({ joins })} label="People joining yours" />
            </div>

            {settings.follow && (
              <div className={`${CARD} divide-y divide-line`}>
                <Switch checked onChange={() => change({ follow: null })} label="Regular ones you follow" />
                <Row label="Say it's on">
                  <select
                    aria-label="Say it's on"
                    value={settings.follow.before ?? ''}
                    disabled={offline}
                    onChange={(e) => change({ follow: { before: e.target.value ? (Number(e.target.value) as 60 | 180) : null } })}
                    className={`${INPUT} w-auto! py-2!`}
                  >
                    <option value="">Never</option>
                    <option value={60}>1 hour before</option>
                    <option value={180}>3 hours before</option>
                  </select>
                </Row>
              </div>
            )}

            <div>
              <div className={`${CARD} divide-y divide-line`}>
                <Switch checked={settings.quiet !== null} onChange={(on) => change({ quiet: on ? DEFAULT_PUSH_SETTINGS.quiet : null })} label="Quiet hours" />
                {settings.quiet && (
                  <Row label="Between">
                    <span className="flex items-center gap-2">
                      <TimeInput label="Quiet from" value={settings.quiet.from} onChange={(from) => change({ quiet: { ...settings.quiet!, from } })} />
                      and
                      <TimeInput label="Quiet until" value={settings.quiet.to} onChange={(to) => change({ quiet: { ...settings.quiet!, to } })} />
                    </span>
                  </Row>
                )}
              </div>
              <p className="mt-2 px-1 text-sm text-muted">
                These only hold back "people joining". Everything else always comes, so you don't miss Fajr.
              </p>
            </div>

            <div className={CARD}>{hideDetails}</div>
            <button type="button" onClick={turnOff} disabled={busy} className={SECONDARY}>
              Turn everything off
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

/** Saved when they've finished with it: a time is typed a digit at a time. */
function TimeInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      type="time"
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => (draft && draft !== value ? onChange(draft) : setDraft(value))}
      className={`${INPUT} w-auto! min-w-0 px-2! py-2!`}
    />
  );
}
