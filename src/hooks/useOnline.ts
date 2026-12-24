import { useSyncExternalStore } from 'react';

function subscribe(fn: () => void) {
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
}

/** False when the device knows it has no connection. True doesn't promise that requests will get through. */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);
