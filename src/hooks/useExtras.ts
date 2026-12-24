import { useEffect, useState } from 'react';
import { whenIdle } from '../lib/idle';

type Extras = typeof import('../components/extras');

/** The parts in components/extras.ts, or null until they've arrived. Set `ready` once the first jama'ahs are in. */
export function useExtras(ready: boolean): Extras | null {
  const [extras, setExtras] = useState<Extras | null>(null);
  useEffect(() => {
    if (!ready) return;
    whenIdle(() => {
      import('../components/extras').then(setExtras, (err) => console.error('Extras not loaded', err));
    });
  }, [ready]);
  return extras;
}
