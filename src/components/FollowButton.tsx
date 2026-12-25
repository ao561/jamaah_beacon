import { Bell, BellRing } from 'lucide-react';
import { useState } from 'react';
import { useKept } from '../hooks/useKept';
import { follow, follows, followsAnnounced, MAX_FOLLOWS, unfollow } from '../lib/follows';
import { pushOffered } from '../lib/pushState';
import type { Prayer } from '../lib/types';

interface Props {
  beacon: Pick<Prayer, 'regular_id' | 'repeat_days' | 'salah_name' | 'location_name'>;
  onNotifications: () => void;
}

/** For a regular jama'ah. It isn't a +1, so it's quieter than "Count me in". */
export function FollowButton({ beacon, onNotifications }: Props) {
  const { items } = useKept(follows);
  const [full, setFull] = useState(false);
  const following = items.some((f) => f.id === beacon.regular_id);
  // Over, and never followed.
  if (!following && !beacon.repeat_days?.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[1.125rem] border border-line bg-card p-3.5">
      <p className="min-w-0 grow basis-40 text-sm">
        {!following ? (
          <>
            <span className="block font-semibold">Come here often?</span>
            <span className="text-muted">Follow it to see when it's next on, and if it changes.</span>
          </>
        ) : followsAnnounced() ? (
          "We'll tell you if it changes. It's also in My jama'ahs, in the menu."
        ) : (
          <>
            It's in My jama'ahs, in the menu.
            {pushOffered() && (
              <button type="button" onClick={onNotifications} className="block min-h-6 font-semibold text-link underline underline-offset-4">
                Get notified about it
              </button>
            )}
          </>
        )}
      </p>
      <button
        type="button"
        aria-pressed={following}
        onClick={() => (following ? unfollow(beacon.regular_id!) : setFull(!follow(beacon)))}
        className={`flex h-11 shrink-0 items-center gap-1.5 rounded-[0.875rem] px-3.5 text-sm font-semibold ${following ? 'bg-ink text-paper' : 'border border-line bg-sand text-link'}`}
      >
        {following ? <BellRing className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
        {following ? 'Following' : 'Follow'}
      </button>
      {full && (
        <p role="alert" className="basis-full text-sm">
          You're following {MAX_FOLLOWS}, which is the most there's room for. Remove one in My jama'ahs first.
        </p>
      )}
    </div>
  );
}
