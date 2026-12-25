import { BadgeCheck, Bookmark, Check, ChevronLeft, Flag, LoaderCircle, Navigation, Pencil, Repeat, Share2, WifiOff, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNow, useNowAt } from '../hooks/useNow';
import { useKept } from '../hooks/useKept';
import { usePhoto } from '../hooks/usePhoto';
import { useUpdates } from '../hooks/useUpdates';
import { unmentioned } from '../lib/amenities';
import { ACTIONS_ID, SALAH_LABELS, startLabel } from '../lib/config';
import { formatCountdown, upcomingDays } from '../lib/countdown';
import { distanceMeters, formatDistance, formatWalk, isWalkable, walkingDirectionsUrl } from '../lib/geo';
import type { Membership } from '../lib/memberships';
import { findSaved, MAX_PLACES, places, savePlace } from '../lib/places';
import { REPORT_REASONS, type ReportReason } from '../lib/reports';
import { formatWait, getStage, minutesUntil } from '../lib/stage';
import { dayName, formatAgo, formatClock, formatDays, getStatus, msUntil, statusMoments } from '../lib/time';
import type { Beacon, Coords } from '../lib/types';
import { FollowButton } from './FollowButton';
import { SendUpdate, UpdatesList } from './HostUpdates';
import { QiblaCard } from './QiblaCard';

/** From here the wait is counted down in seconds. */
const COUNTDOWN_MS = 5 * 60_000;
const CONFIRM_TIMEOUT_MS = 4000;

export type BeaconAction = 'join' | 'leave' | 'cancel' | 'report' | 'delay' | 'stop';

const DELAY_OPTIONS = [5, 10] as const;
const UPCOMING_SHOWN = 3;

interface Props {
  beacon: Beacon;
  /** Joining and changing things have to wait for a connection. */
  offline: boolean;
  membership: Membership | undefined;
  /** This device hosts the regular prayer the beacon came from, so it can stop future days. */
  hostsRegular: boolean;
  busy: BeaconAction | null;
  userLocation: Coords | null;
  qiblaOnMap: boolean;
  onToggleQibla: (bearing: number) => void;
  onJoin: (id: string) => void;
  onLeave: (id: string) => void;
  onCancel: (id: string) => void;
  onDelay: (beacon: Beacon, minutes: number) => void;
  onEdit: (beacon: Beacon) => void;
  onStopRegular: (beacon: Beacon) => void;
  onShare: (beacon: Beacon) => void;
  onReport: (id: string, reason: ReportReason) => void;
  onNotifications: () => void;
  onClose: () => void;
  /** In a card of its own beside the map, rather than in place of the list. */
  card: boolean;
}

export function BeaconDetails({ beacon, ...rest }: Props) {
  // Keyed, so the photo, confirmations and scroll position start afresh for each one.
  return <Details key={beacon.id} beacon={beacon} {...rest} />;
}

function Details({
  beacon,
  offline,
  membership,
  hostsRegular,
  busy,
  userLocation,
  qiblaOnMap,
  onToggleQibla,
  onJoin,
  onLeave,
  onCancel,
  onDelay,
  onEdit,
  onStopRegular,
  onShare,
  onReport,
  onNotifications,
  onClose,
  card,
}: Props) {
  // Only the countdown ticks; the rest changes when the jama'ah starts or ends.
  const now = useNowAt(statusMoments(beacon), beacon);
  const ended = getStatus(beacon, now) === 'ended';
  const coords: Coords = [beacon.latitude, beacon.longitude];
  const metres = userLocation ? distanceMeters(userLocation, coords) : null;
  const isHost = membership?.role === 'host';
  // A device token or the signed-in account; either way the server re-checks.
  const canManage = Boolean(membership?.token || membership?.viaAccount);
  const pending = Boolean(beacon.pending);
  const updates = useUpdates(beacon);
  const repeating = beacon.repeat_days && beacon.repeat_days.length > 0 ? beacon.repeat_days : null;

  const tomorrow = dayName(beacon.iqamah_time, now) === 'tomorrow';

  // Screen readers and keyboards continue from here.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // On phones the main button goes at the bottom of the screen, not of the sheet, which can be partly below it.
  const [actionsAt, setActionsAt] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setActionsAt(document.getElementById(ACTIONS_ID)));
  const notSaid = unmentioned(beacon);

  const actions = (
    <div className="flex gap-2">
      {isHost ? (
        <PrimaryButton onClick={() => onShare(beacon)}>
          <Share2 className="size-5" aria-hidden /> Invite people
        </PrimaryButton>
      ) : (
        <>
          <JoinButton
            pending={pending}
            joined={membership !== undefined}
            joining={busy === 'join'}
            ended={ended}
            offline={offline}
            onClick={() => onJoin(beacon.id)}
          />
          <button
            type="button"
            onClick={() => onShare(beacon)}
            disabled={pending}
            aria-label="Share"
            className="grid size-14 shrink-0 place-items-center rounded-[1.125rem] border border-line bg-card hover:bg-sand disabled:opacity-50"
          >
            <Share2 className="size-5" />
          </button>
        </>
      )}
    </div>
  );

  const scroller = (
    <div className={card ? 'min-h-0 overflow-y-auto overscroll-contain p-5' : 'sheet-scroll min-h-0 flex-1 px-5 [--sheet-foot:6.5rem]'}>
      {card ? (
        <button type="button" onClick={onClose} aria-label="Close" className="float-right -mt-1.5 -mr-1.5 grid size-11 place-items-center rounded-full hover:bg-sand">
          <X className="size-5" />
        </button>
      ) : (
        <button type="button" onClick={onClose} className="-mt-1 -ml-1.5 flex h-11 items-center gap-1 rounded-full pr-3 text-[0.9375rem] font-semibold text-link">
          <ChevronLeft className="size-5.5" aria-hidden /> All jama'ahs
        </button>
      )}

      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <h2 id="beacon-title" ref={title} tabIndex={-1} className="outline-none">
            <span className="block font-medium text-muted">
              {SALAH_LABELS[beacon.salah_name]} {startLabel(beacon.salah_name).toLowerCase()}
            </span>
            <span className="block text-5xl leading-none font-semibold">
              {formatClock(beacon.iqamah_time)}
              {tomorrow && <span className="ml-2 text-xl">tomorrow</span>}
            </span>
          </h2>
          <Timing beacon={beacon} />
        </div>
        {beacon.updated_at && <p className="-mt-2 text-sm text-muted">Updated by the host at {formatClock(beacon.updated_at)}</p>}

        {offline && (
          <p className="flex items-start gap-2.5 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            {isHost
              ? "You're offline. You can change or cancel this once you're back online."
              : "You're offline, so this may have changed. You can join once you're back online."}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-[1.125rem] border border-line bg-card p-3.5">
          <div className="min-w-0 grow basis-40">
            <p className="text-[1.0625rem] font-semibold break-words">{beacon.location_name}</p>
            {beacon.location_notes && <p className="mt-0.5 text-sm break-words whitespace-pre-line text-muted">{beacon.location_notes}</p>}
            {metres !== null && (
              <p className="mt-1.5 text-sm text-muted">
                <span className="font-semibold text-ink">{formatWalk(metres)}</span> {isWalkable(metres) ? formatDistance(metres) : 'away'}
              </p>
            )}
          </div>
          <a
            href={walkingDirectionsUrl(coords)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Walking directions"
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-[0.875rem] border border-line bg-sand px-3.5 text-sm font-semibold text-link"
          >
            <Navigation className="size-4" aria-hidden /> Directions
          </a>
        </div>

        <UpdatesList updates={updates} host={isHost && canManage ? { token: membership?.token ?? null } : null} offline={offline} />

        <ul className="flex flex-wrap gap-2 text-sm font-medium" aria-label="Good to know">
          {isHost && <Fact strong>You're hosting</Fact>}
          <Fact>
            {beacon.attendee_count} {beacon.attendee_count === 1 ? 'person' : 'people'} attending
          </Fact>
          {beacon.sisters_friendly && <Fact>Sisters' space</Fact>}
          {beacon.wudu_nearby && <Fact>Wudu nearby</Fact>}
          {repeating && (
            <Fact>
              <Repeat className="size-3.5" aria-hidden /> Regular, {formatDays(repeating)}
            </Fact>
          )}
        </ul>
        {notSaid && (
          <p className="-mt-1.5 text-sm text-muted">
            {isHost ? "You haven't" : "The host hasn't"} mentioned {notSaid}.
          </p>
        )}

        {repeating && !ended && (
          <p className="-mt-1.5 text-sm text-muted">
            <span className="font-semibold text-ink">Next after this:</span> {upcomingDays(repeating, beacon.iqamah_time, UPCOMING_SHOWN).join(', ')}
          </p>
        )}

        {membership?.role === 'attendee' && canManage && (
          <ConfirmTextButton
            label="Can't make it? Remove me"
            confirmLabel="Tap again to remove your +1"
            busy={busy === 'leave'}
            disabled={offline}
            onConfirm={() => onLeave(beacon.id)}
          />
        )}

        {isHost && canManage && !pending && (
          <div className="space-y-2 rounded-[1.125rem] border border-line bg-card p-3.5">
            {!ended && (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-sm font-medium">Running late?</span>
                {DELAY_OPTIONS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    disabled={offline || busy === 'delay'}
                    onClick={() => onDelay(beacon, minutes)}
                    className="h-11 rounded-full bg-sand px-4 text-sm font-semibold text-link disabled:opacity-50"
                  >
                    +{minutes} min
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={offline}
              onClick={() => onEdit(beacon)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-[0.875rem] bg-sand text-sm font-semibold text-link disabled:opacity-50"
            >
              <Pencil className="size-4" aria-hidden /> Edit details
            </button>
            {!ended && <SendUpdate prayerId={beacon.id} token={membership?.token ?? null} offline={offline} updates={updates} />}
            <SavePlaceButton beacon={beacon} />
            <ConfirmTextButton
              label={repeating ? `Cancel ${tomorrow ? 'tomorrow' : 'today'} only` : "Cancel this jama'ah"}
              confirmLabel="Tap again to cancel it for everyone"
              busy={busy === 'cancel'}
              disabled={offline}
              danger
              onConfirm={() => onCancel(beacon.id)}
            />
            {repeating && hostsRegular && beacon.regular_id && (
              <ConfirmTextButton
                label="Stop repeating"
                confirmLabel="Tap again to stop future days"
                busy={busy === 'stop'}
                disabled={offline}
                danger
                onConfirm={() => onStopRegular(beacon)}
              />
            )}
          </div>
        )}

        {beacon.regular_id && !isHost && !pending && <FollowButton beacon={beacon} onNotifications={onNotifications} />}

        {beacon.photo_updated_at && <SpotPhoto beacon={beacon} />}

        <QiblaCard coords={coords} showingOnMap={qiblaOnMap} onToggleMap={onToggleQibla} />

        {(beacon.host_name || beacon.host_verified !== undefined) && !(isHost && !beacon.host_verified) && (
          <p className="flex items-center justify-center gap-1.5 text-sm text-muted">
            {beacon.host_name && <span>Hosted by {beacon.host_name}</span>}
            {!beacon.host_verified && !beacon.host_name && <span>Host not verified: posted without an account</span>}
            {beacon.host_verified && (
              <span className="flex items-center gap-1 font-semibold text-link" title="The host is signed in with a confirmed email or Google account">
                <BadgeCheck className="size-4" aria-hidden /> {beacon.host_name ? 'Verified' : 'Verified host'}
              </span>
            )}
          </p>
        )}
        {!isHost && !pending && !offline && <ReportControl busy={busy === 'report'} onReport={(reason) => onReport(beacon.id, reason)} />}
      </div>
    </div>
  );

  return (
    <>
      {scroller}
      {card ? <div className="shrink-0 border-t border-line px-5 pt-3 pb-4">{actions}</div> : actionsAt && createPortal(actions, actionsAt)}
    </>
  );
}

/** "Starts in 10 min", counting seconds near the end, then "Praying now". */
function Timing({ beacon }: { beacon: Beacon }) {
  const [starts] = statusMoments(beacon);
  const [near, setNear] = useState(false);
  const now = useNow(near ? 1000 : 10_000);
  const left = msUntil(beacon.iqamah_time, now);
  useEffect(() => setNear(left > 0 && left <= COUNTDOWN_MS + 10_000), [left]);

  const stage = getStage(beacon, now);
  const pill = (classes: string, children: ReactNode) => (
    <span className={`rounded-full px-3.5 py-1.5 text-[0.9375rem] font-semibold ${classes}`}>{children}</span>
  );
  if (beacon.pending) return pill('bg-sand', 'Not live yet');
  if (stage === 'ended') return pill('bg-sand text-muted', 'Ended');
  if (stage === 'now') return pill('bg-now text-on-now', `Praying now, started ${formatAgo(now - starts)}`);
  return pill(
    stage === 'soon' ? 'bg-soon text-on-soon' : 'bg-sand',
    <span role="timer">Starts in {left <= COUNTDOWN_MS ? formatCountdown(left) : formatWait(minutesUntil(beacon.iqamah_time, now))}</span>,
  );
}

/** For hosting here again without typing it all in. It's only ever for the host: see lib/places.ts. */
function SavePlaceButton({ beacon }: { beacon: Beacon }) {
  const { items } = useKept(places);
  const [full, setFull] = useState(false);
  const place = {
    name: beacon.location_name,
    notes: beacon.location_notes,
    latitude: beacon.latitude,
    longitude: beacon.longitude,
    sisters: beacon.sisters_friendly,
    wudu: beacon.wudu_nearby,
  };
  if (findSaved(place, items)) {
    return (
      <p role="status" className="flex min-h-11 items-center justify-center gap-2 text-sm font-semibold text-muted">
        <Check className="size-4" aria-hidden /> Saved. Pick it next time you host
      </p>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setFull(!savePlace(place))}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-[0.875rem] bg-sand text-sm font-semibold text-link"
      >
        <Bookmark className="size-4" aria-hidden /> Save this place
      </button>
      {full && (
        <p role="alert" className="text-center text-sm">
          You've saved {MAX_PLACES} places, which is the most there's room for. Remove one when you next host.
        </p>
      )}
    </>
  );
}

function Fact({ strong, children }: { strong?: boolean; children: ReactNode }) {
  const look = strong ? 'border-ink bg-ink text-paper' : 'border-sand bg-sand';
  return <li className={`flex items-center gap-1.5 rounded-full border px-3 py-1 ${look}`}>{children}</li>;
}

function SpotPhoto({ beacon }: { beacon: Beacon }) {
  const src = usePhoto(beacon);
  const [expanded, setExpanded] = useState(false);

  return (
    <button
      type="button"
      onClick={() => setExpanded((e) => !e)}
      aria-label={expanded ? 'Shrink photo' : 'Enlarge photo'}
      className={`block w-full overflow-hidden rounded-[1.125rem] bg-sand ${expanded ? '' : 'h-44'}`}
    >
      {src ? (
        <img
          src={src}
          alt={`Photo of ${beacon.location_name}`}
          className={expanded ? 'max-h-[70dvh] w-full object-contain' : 'h-full w-full object-cover'}
        />
      ) : src === null ? (
        <span className="grid h-44 place-items-center text-sm text-muted">The photo couldn't be loaded.</span>
      ) : (
        <span className="grid h-44 place-items-center">
          <LoaderCircle className="size-5 animate-spin text-muted" />
        </span>
      )}
    </button>
  );
}

function ReportControl({ busy, onReport }: { busy: boolean; onReport: (reason: ReportReason) => void }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-1.5 h-11 rounded-full px-4 text-sm font-medium text-muted hover:bg-sand"
        >
          <Flag className="size-3.5" /> Report this jama'ah
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-1.5 rounded-[1.125rem] border border-line bg-card p-3.5" role="group" aria-label="Report reason">
      <p className="text-sm font-semibold">What's wrong with it?</p>
      {(Object.keys(REPORT_REASONS) as ReportReason[]).map((reason) => (
        <button
          key={reason}
          type="button"
          disabled={busy}
          onClick={() => onReport(reason)}
          className="min-h-11 w-full rounded-[0.875rem] bg-sand px-3.5 py-2.5 text-left text-sm disabled:opacity-50"
        >
          {REPORT_REASONS[reason]}
        </button>
      ))}
      <button type="button" onClick={() => setOpen(false)} className="h-11 w-full text-sm font-medium text-muted">
        Never mind
      </button>
    </div>
  );
}

const PRIMARY_CLASSES = 'flex h-14 flex-1 items-center justify-center gap-2 rounded-[1.125rem] text-[1.0625rem] font-semibold transition';

function PrimaryButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${PRIMARY_CLASSES} bg-brand text-on-brand hover:bg-brand-strong active:scale-[0.98] disabled:bg-sand disabled:text-muted`}
    >
      {children}
    </button>
  );
}

interface JoinButtonProps {
  pending: boolean;
  joined: boolean;
  joining: boolean;
  ended: boolean;
  offline: boolean;
  onClick: () => void;
}

function JoinButton({ pending, joined, joining, ended, offline, onClick }: JoinButtonProps) {
  if (joined && !joining) {
    return (
      <button type="button" disabled className={`${PRIMARY_CLASSES} bg-soon text-on-soon`}>
        <Check className="size-5" strokeWidth={2.5} /> You're counted in!
      </button>
    );
  }
  return (
    <PrimaryButton onClick={onClick} disabled={pending || joining || ended || offline}>
      {(pending || joining) && <LoaderCircle className="size-5 animate-spin" />}
      {pending ? 'Publishing…' : ended ? 'This jama’ah has ended' : joining ? 'Adding you…' : 'Count me in (+1)'}
    </PrimaryButton>
  );
}

/** A quiet text button that needs a second tap within a few seconds to fire. */
function ConfirmTextButton({
  label,
  confirmLabel,
  busy,
  disabled,
  danger = false,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  busy: boolean;
  disabled: boolean;
  danger?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [armed]);

  const color = armed
    ? danger
      ? 'bg-danger text-card'
      : 'bg-ink text-paper'
    : `${danger ? 'text-danger' : 'text-muted'} hover:bg-sand`;

  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
      className={`flex w-full items-center justify-center gap-2 h-11 rounded-[0.875rem] text-sm font-semibold transition disabled:opacity-50 ${color}`}
    >
      {busy && <LoaderCircle className="size-4 animate-spin" />}
      {armed ? confirmLabel : label}
    </button>
  );
}
