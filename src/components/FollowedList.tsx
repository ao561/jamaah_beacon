import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useKept } from '../hooks/useKept';
import { SALAH_LABELS } from '../lib/config';
import { checkFollows, describeNext, follows, unfollow, whatChanged, type Followed, type FollowedNow } from '../lib/follows';
import { formatDays } from '../lib/time';
import type { Prayer } from '../lib/types';
import { KeepWithAccount } from './KeepWithAccount';
import { TwoTapButton } from './TwoTapButton';
import { CARD } from './ui';

interface Props {
  userId: string | null;
  offline: boolean;
  onSignIn?: () => void;
  onSelect: (beacon: Prayer) => void;
}

/** The regular jama'ahs someone follows, when each is next on, and what's changed since they last looked. */
export function FollowedList({ userId, offline, onSignIn, onSelect }: Props) {
  const { items, account } = useKept(follows);
  const [checked, setChecked] = useState<FollowedNow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let shown = true;
    checkFollows().then(
      (result) => shown && setChecked(result),
      (err) => {
        console.warn('Followed jamaahs not checked', err);
        if (shown) setFailed(true);
      },
    );
    return () => {
      shown = false;
    };
  }, []);

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Following</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet. Open a jama'ah that repeats and tap "Follow" to keep an eye on it here.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((f) => (
            <Row key={f.id} followed={f} checked={checked?.find((c) => c.seen.id === f.id)} onSelect={onSelect} />
          ))}
        </ul>
      )}
      {failed && items.length > 0 && <p className="text-sm text-muted">Couldn't check for changes. This is how they were when you last looked.</p>}
      {(items.length > 0 || account) && (
        <KeepWithAccount
          list={follows}
          userId={userId}
          offline={offline}
          onSignIn={onSignIn}
          ask="We'd store which ones you follow with your account, so you don't lose them and can see them on your other devices. That shows a habit, such as where you pray every Friday, so nobody else can see it."
        />
      )}
    </section>
  );
}

function Row({ followed, checked, onSelect }: { followed: Followed; checked: FollowedNow | undefined; onSelect: (beacon: Prayer) => void }) {
  const now = checked?.now;
  const { salah_name, location_name = 'A regular jama\'ah', time_of_day, days } = now ?? followed;
  const ended = now ? !now.active : followed.ended;
  const next = now?.next_at ? describeNext(now, Date.now()) : null;
  const changed = checked && now?.active ? whatChanged(checked.seen, now) : null;
  const beacon = now?.beacon;

  const facts = (
    <>
      <span className="w-16.5 shrink-0">
        <span className="block text-[1.3125rem] leading-tight font-semibold">{time_of_day ?? '–'}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted">{salah_name && SALAH_LABELS[salah_name]}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[0.9375rem] font-semibold break-words">{location_name}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted">
          {days && formatDays(days)}
          {ended ? ' · Ended' : ''}
        </span>
        {next && (
          <span className="mt-0.5 block text-[0.8125rem]">
            {ended ? 'Last one' : 'Next'}: {next}
          </span>
        )}
        {changed && <span className="mt-1.5 inline-block rounded-full bg-soon px-2.5 py-0.5 text-[0.8125rem] font-semibold text-on-soon">{changed}</span>}
      </span>
    </>
  );
  return (
    <li className={`${CARD} px-3.5 py-3`}>
      {beacon ? (
        <button type="button" onClick={() => onSelect(beacon)} className="flex w-full items-center gap-3.5 text-left">
          {facts}
          <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
        </button>
      ) : (
        <div className="flex items-center gap-3.5">{facts}</div>
      )}
      <div className="-mb-1.5 flex justify-end">
        <TwoTapButton label={ended ? 'Remove' : 'Unfollow'} of={location_name} onConfirm={() => unfollow(followed.id)} />
      </div>
    </li>
  );
}
