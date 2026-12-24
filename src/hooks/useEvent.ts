import { useCallback, useLayoutEffect, useRef } from 'react';

/** A handler that never changes identity but always runs the latest version, so memoised children don't re-render. */
export function useEvent<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
