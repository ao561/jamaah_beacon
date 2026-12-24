/** Runs once the browser has nothing better to do. (Safari has no requestIdleCallback.) */
export function whenIdle(fn: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 3000 });
  else setTimeout(fn, 1000);
}
