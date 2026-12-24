import { useState } from 'react';
import { useKept } from '../hooks/useKept';
import type { keptList } from '../lib/kept';
import { Callout, CARD, Switch } from './ui';

interface Props {
  list: Pick<ReturnType<typeof keptList>, 'get' | 'onChange' | 'keepWith' | 'stopKeeping'>;
  userId: string | null;
  offline: boolean;
  /** What would be stored, and what that could give away. */
  ask: string;
  /** Omitted when there are no accounts. */
  onSignIn?: () => void;
}

/** Where a list from lib/kept.ts is stored, and the choice to keep it with an account. */
export function KeepWithAccount({ list, userId, offline, ask, onSignIn }: Props) {
  const { account } = useKept(list);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keep = async (on: boolean) => {
    if (!userId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await (on ? list.keepWith(userId) : list.stopKeeping());
    } catch (err) {
      console.error('Not changed', err);
      setError((err as { message?: string } | null)?.message ?? 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!userId) {
    return (
      <p className="px-1 text-sm text-muted">
        Only you can see these, and they're only on this phone. Some browsers clear them if you don't open the app for a while.
        {onSignIn && (
          <>
            {' '}
            <button type="button" onClick={onSignIn} className="min-h-6 font-semibold text-link underline underline-offset-4">
              Sign in
            </button>{' '}
            if you'd like to keep them with an account.
          </>
        )}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {error && <Callout tone="error">{error}</Callout>}
      <div className={`${CARD} ${busy || offline ? 'pointer-events-none opacity-60' : ''}`}>
        <Switch checked={account !== null} onChange={(on) => void keep(on)} label="Keep these with my account" />
      </div>
      <p className="px-1 text-sm text-muted">
        {account
          ? "They're on your other devices too, once you switch this on there. Switching it off deletes them from your account and leaves them on this phone."
          : `${ask} You can switch this off at any time.`}
        {offline && " You're offline, so this can't be changed yet."}
      </p>
    </div>
  );
}
