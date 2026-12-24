import { useCallback, useEffect, useState } from 'react';
import type { Prayer } from '../lib/types';
import { getUpdates, type HostUpdate } from '../lib/updates';

export interface Updates {
  list: HostUpdate[];
  /** There are some, but they couldn't be loaded. */
  failed: boolean;
  retry: () => void;
  /** Shows a new list without waiting to be told it changed. */
  show: (list: HostUpdate[]) => void;
}

/** What the host has sent, fetched again whenever the beacon says it's changed. */
export function useUpdates({ id, updates_changed_at: changed }: Pick<Prayer, 'id' | 'updates_changed_at'>): Updates {
  const [list, setList] = useState<HostUpdate[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFailed(false);
    if (!changed) return setList([]);
    let live = true;
    getUpdates(id).then(
      (next) => live && setList(next),
      (err) => {
        console.warn('Updates not loaded', err);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [id, changed, attempt]);

  return { list, failed, retry: useCallback(() => setAttempt((n) => n + 1), []), show: setList };
}
