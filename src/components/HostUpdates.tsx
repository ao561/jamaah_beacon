import { LoaderCircle, Megaphone } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import type { Updates } from '../hooks/useUpdates';
import { formatClock } from '../lib/time';
import { deleteUpdate, READY_MADE, reportUpdate, sendUpdate, UPDATE_MAX } from '../lib/updates';
import { TwoTapButton } from './TwoTapButton';
import { Callout, INPUT } from './ui';

/** So that "Count me in" stays in reach. */
const SHOWN_FIRST = 2;

const errorText = (err: unknown) => (err as { message?: string } | null)?.message ?? 'Something went wrong. Please try again.';

function sentAt(iso: string): string {
  const today = new Date(iso).toDateString() === new Date().toDateString();
  return `${today ? '' : 'Yesterday, '}${formatClock(iso)}`;
}

/** What the host has sent. Everyone who opens the jama'ah can read these. */
export function UpdatesList({ updates, host, offline }: { updates: Updates; /** Given to the host, who can delete them. */ host: { token: string | null } | null; offline: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { list, failed } = updates;
  if (list.length === 0 && !failed) return null;

  const remove = (id: string) => {
    setError(null);
    deleteUpdate(id, host!.token).then(updates.show, (err) => setError(errorText(err)));
  };
  const report = (id: string) => {
    reportUpdate(id);
    updates.show(list.filter((u) => u.id !== id));
  };

  return (
    <section aria-labelledby="updates-title" className="rounded-[1.125rem] bg-soon p-3.5 text-on-soon">
      <h3 id="updates-title" className="flex items-center gap-2 text-sm font-semibold">
        <Megaphone className="size-4" aria-hidden /> {host ? "What you've sent" : 'From the host'}
      </h3>
      {failed && (
        <p className="mt-1.5 text-sm">
          The host sent an update, but it couldn't be loaded.{' '}
          <button type="button" onClick={updates.retry} className="min-h-6 font-semibold underline underline-offset-4">
            Try again
          </button>
        </p>
      )}
      <ul className="mt-1.5 space-y-2" aria-live="polite">
        {(all ? list : list.slice(0, SHOWN_FIRST)).map((u) => (
          <li key={u.id} className="rounded-[0.875rem] bg-card px-3.5 py-2 text-ink">
            <p className="break-words" dir="auto">
              {u.body}
            </p>
            <div className="flex items-center justify-between gap-2 text-[0.8125rem] text-muted">
              {sentAt(u.created_at)}
              {!offline && <TwoTapButton label={host ? 'Delete' : 'Report'} quiet={!host} of={`"${u.body}"`} onConfirm={() => (host ? remove(u.id) : report(u.id))} />}
            </div>
          </li>
        ))}
      </ul>
      {!all && list.length > SHOWN_FIRST && (
        <button type="button" onClick={() => setAll(true)} className="mt-1 min-h-11 text-sm font-semibold underline underline-offset-4">
          Show {list.length - SHOWN_FIRST} earlier
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
    </section>
  );
}

/** For the host: a ready-made update, or their own words. */
export function SendUpdate({ prayerId, token, offline, updates }: { prayerId: string; token: string | null; offline: boolean; updates: Updates }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const field = useId();

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !draft?.trim()) return;
    setBusy(true);
    setError(null);
    try {
      updates.show(await sendUpdate(prayerId, token, draft));
      setDraft(null);
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (draft === null) {
    return (
      <>
        <button
          type="button"
          disabled={offline}
          onClick={() => {
            setSent(false);
            setDraft('');
          }}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-[0.875rem] bg-sand text-sm font-semibold text-link disabled:opacity-50"
        >
          <Megaphone className="size-4" aria-hidden /> Send an update
        </button>
        <p role="status" className={sent ? 'text-center text-sm text-muted' : 'sr-only'}>
          {sent && "Sent. It's shown at the top of your jama'ah."}
        </p>
      </>
    );
  }
  return (
    <form onSubmit={send} className="space-y-3 rounded-[0.875rem] bg-sand p-3.5">
      <div>
        <label htmlFor={field} className="font-semibold">
          Send an update
        </label>
        <p className="mt-0.5 text-sm text-muted">
          People who've joined can get it as a notification, and anyone who opens this jama'ah can read it. Nobody can reply. For a new time or place, use
          "Edit details" instead.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {READY_MADE.map((words) => (
          <button
            key={words}
            type="button"
            aria-pressed={draft === words}
            onClick={() => setDraft(words)}
            className={`min-h-11 rounded-3xl border px-3.5 py-2 text-left text-sm font-medium ${draft === words ? 'border-ink bg-ink text-paper' : 'border-line bg-card'}`}
          >
            {words}
          </button>
        ))}
      </div>
      <textarea
        id={field}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={UPDATE_MAX}
        rows={3}
        placeholder="Or write your own"
        aria-describedby={`${field}-left`}
        className={INPUT}
      />
      <p id={`${field}-left`} className="-mt-2 text-right text-[0.8125rem] text-muted">
        {UPDATE_MAX - draft.length} characters left
      </p>
      {error && <Callout tone="error">{error}</Callout>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setDraft(null)} className="h-12 flex-1 rounded-[0.875rem] border border-line bg-card text-sm font-semibold">
          Never mind
        </button>
        <button
          type="submit"
          disabled={busy || offline || !draft.trim()}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-[0.875rem] bg-brand text-sm font-semibold text-on-brand disabled:bg-card disabled:text-muted"
        >
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />} Send
        </button>
      </div>
    </form>
  );
}
