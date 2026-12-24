import { useEffect, useMemo, useReducer, useState } from 'react';

/** Current epoch ms, re-rendering every `intervalMs` while `enabled`. */
export function useNow(intervalMs = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
  return now;
}

/**
 * Epoch ms that only moves on when one of `moments` passes (or `data` changes), for screens
 * that depend on what has started or ended rather than on every second.
 */
export function useNowAt(moments: number[], data?: unknown): number {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const current = Date.now();
  const next = moments.reduce((soonest, t) => (t > current && t < soonest ? t : soonest), Infinity);

  useEffect(() => {
    if (next === Infinity) return;
    // Just after, so the moment has definitely passed. Timers can't be longer than ~24 days.
    const id = setTimeout(rerender, Math.min(next - Date.now() + 20, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [next]);

  return useMemo(() => Date.now(), [next, data]);
}
