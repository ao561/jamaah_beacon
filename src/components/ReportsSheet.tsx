import { Bell, ExternalLink, LoaderCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useEvent } from '../hooks/useEvent';
import { usePhoto } from '../hooks/usePhoto';
import { countReasons, getReports, reviewReport, reviewUpdate, type Reported, type ReportedUpdate } from '../lib/admin';
import { SALAH_LABELS } from '../lib/config';
import { pushStatus, syncPush } from '../lib/push';
import { REPORT_REASONS } from '../lib/reports';
import { formatDays } from '../lib/time';
import { BottomSheet } from './BottomSheet';
import { TwoTapButton } from './TwoTapButton';
import { Callout, CARD, SECONDARY, SheetHeader } from './ui';

interface Props {
  /** Null when signed out. */
  userId: string | null;
  onSignIn: () => void;
  onNotifications: () => void;
  onClose: () => void;
  notify: (tone: 'success' | 'error', text: string) => void;
}

const message = (err: unknown) => (err as { message?: string } | null)?.message ?? 'Something went wrong. Please try again.';

/** "Fri 13:15": they can be from yesterday. */
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '');

const mapUrl = (b: Reported) => `https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}`;

/** For whoever looks after the app. Anyone else who finds their way here is turned away by the server. */
export function ReportsSheet({ userId, onSignIn, onNotifications, onClose, notify }: Props) {
  const [list, setList] = useState<Reported[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notified = pushStatus() === 'on';

  const attempt = useEvent(async (work: () => Promise<Reported[]>, done?: string) => {
    setBusy(true);
    setError(null);
    try {
      setList(await work());
      if (done) notify('success', done);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  });

  useEffect(() => {
    if (!userId) return;
    void attempt(async () => {
      const reports = await getReports();
      // Saving this phone's choices while signed in is what links it to the reports.
      if (notified) {
        await syncPush(true).catch((err) => {
          console.warn('This phone was not linked', err);
          setError("This phone may not be told about new reports yet. Close this and open it again.");
        });
      }
      return reports;
    });
  }, [userId, attempt]);

  return (
    <BottomSheet open onClose={onClose} labelledBy="reports-title">
      <div className="space-y-4">
        <SheetHeader id="reports-title" title="Reports" onClose={onClose} />
        {error && <Callout tone="error">{error}</Callout>}
        {!userId && (
          <>
            <p>Sign in with the account that looks after reports.</p>
            <button type="button" onClick={onSignIn} className={SECONDARY}>
              Sign in
            </button>
          </>
        )}
        {userId && !list && busy && (
          <div className="grid h-24 place-items-center">
            <LoaderCircle className="size-5 animate-spin text-muted" />
          </div>
        )}
        {list && (
          <>
            {list.length === 0 && <p className="text-muted">Nothing has been reported in the last day or so.</p>}
            <ul className="space-y-3">
              {list.map((b) => (
                <ReportCard
                  key={b.id}
                  beacon={b}
                  busy={busy}
                  onReview={(down) => attempt(() => reviewReport(b.id, down), down ? 'Taken down.' : b.hidden_at ? "It's back up." : 'It stays up.')}
                  onReviewUpdate={(u, down) => attempt(() => reviewUpdate(u.id, down), down ? 'Update removed.' : u.hidden ? "The update's back." : 'The update stays.')}
                />
              ))}
            </ul>
            {notified ? (
              !error && (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Bell className="size-4 shrink-0" aria-hidden /> This phone is told when something is reported.
                </p>
              )
            ) : (
              <button type="button" onClick={onNotifications} className={SECONDARY}>
                <Bell className="size-4" aria-hidden /> Turn on notifications to hear about reports
              </button>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}

function ReportCard({
  beacon: b,
  busy,
  onReview,
  onReviewUpdate,
}: {
  beacon: Reported;
  busy: boolean;
  onReview: (takeDown: boolean) => void;
  onReviewUpdate: (update: ReportedUpdate, takeDown: boolean) => void;
}) {
  const photo = usePhoto(b);
  const name = `${SALAH_LABELS[b.salah_name]} at ${b.location_name}`;
  return (
    <li className={`${CARD} space-y-3 p-3.5`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="font-semibold">
            {SALAH_LABELS[b.salah_name]}, {when(b.iqamah_time)}
          </h3>
          <State hidden={Boolean(b.hidden_at)} kept={b.kept} />
        </div>
        <p className="mt-1 break-words">{b.location_name}</p>
        {b.location_notes && <p className="text-sm break-words text-muted">{b.location_notes}</p>}
        <p className="mt-1 text-sm text-muted">
          {b.host_name ? `Hosted by ${b.host_name}` : b.host_verified ? 'Verified host' : 'Host not verified'} · {b.attendee_count} going
          {b.repeat_days && ` · Repeats ${formatDays(b.repeat_days)}`}
        </p>
        <a
          href={mapUrl(b)}
          target="_blank"
          rel="noopener"
          className="-ml-1 flex min-h-11 w-fit items-center gap-1.5 px-1 text-sm font-semibold text-link underline underline-offset-4"
        >
          See where it is <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
      {b.reports.length > 0 && (
        <div className="rounded-[0.875rem] bg-sand px-3 py-2.5 text-sm">
          <ul>
            {countReasons(b.reports, REPORT_REASONS).map((reason) => (
              <li key={reason} className="font-medium">
                {reason}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-muted">Last reported {when(b.reports[0].at)}</p>
        </div>
      )}
      {photo && <img src={photo} alt={`The host's photo for ${name}`} className="max-h-60 w-full rounded-[0.875rem] object-cover" />}
      <Actions of={name} hidden={Boolean(b.hidden_at)} kept={b.kept} busy={busy} onReview={onReview} />

      {b.updates.map((u) => (
        <div key={u.id} className="space-y-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h4 className="text-sm font-semibold">Update from the host, {when(u.at)}</h4>
            <State hidden={u.hidden} kept={u.kept} />
          </div>
          <p className="break-words">“{u.body}”</p>
          <p className="text-sm text-muted">{u.count === 1 ? 'Reported once' : `${u.count} reports`}</p>
          <Actions of={`the update “${u.body}”`} hidden={u.hidden} kept={u.kept} busy={busy} onReview={(down) => onReviewUpdate(u, down)} />
        </div>
      ))}
    </li>
  );
}

function State({ hidden, kept }: { hidden: boolean; kept: boolean }) {
  return (
    <span className={`rounded-full px-3 py-1 text-[0.8125rem] font-medium ${hidden ? 'bg-error-soft text-on-error-soft' : 'bg-sand'}`}>
      {hidden ? 'Taken down' : kept ? 'You kept it up' : 'Still up'}
    </span>
  );
}

function Actions({ of, hidden, kept, busy, onReview }: { of: string; hidden: boolean; kept: boolean; busy: boolean; onReview: (takeDown: boolean) => void }) {
  const button = (label: string): ReactNode => (
    <button
      type="button"
      disabled={busy}
      onClick={() => onReview(false)}
      aria-label={`${label}: ${of}`}
      className="h-11 rounded-full bg-sand px-4 text-sm font-semibold text-link disabled:opacity-50"
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {hidden ? button('Put back') : !kept ? button('Keep it up') : <span />}
      {!hidden && <TwoTapButton label="Take down" of={of} onConfirm={() => onReview(true)} />}
    </div>
  );
}
