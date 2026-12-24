import { useSyncExternalStore } from 'react';
import type { Kept } from '../lib/kept';

/** A list from lib/kept.ts, kept up to date. */
export const useKept = <T,>(list: { get: () => Kept<T>; onChange: (fn: () => void) => () => void }) => useSyncExternalStore(list.onChange, list.get);
