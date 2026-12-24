// Crash reports via Sentry, when VITE_SENTRY_DSN is set. Without a DSN this is a no-op.
//
// Sentry is a sizeable download, so it's only fetched (lib/sentry.ts) once something has gone
// wrong. Until then this just listens, and passes on what it heard.

import type { ErrorInfo } from 'react';

export interface CrashReport {
  error: unknown;
  /** Where it was caught. React's component stack comes with render crashes. */
  source: 'onerror' | 'onunhandledrejection' | ErrorInfo;
}

const enabled = Boolean(import.meta.env.VITE_SENTRY_DSN?.trim());
const waiting: CrashReport[] = [];

const onError = (e: ErrorEvent) => reportCrash({ error: e.error ?? e.message, source: 'onerror' });
const onRejection = (e: PromiseRejectionEvent) => reportCrash({ error: e.reason, source: 'onunhandledrejection' });

export function initMonitoring(): void {
  if (!enabled) return;
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
}

export function reportCrash(crash: CrashReport): void {
  if (!enabled) return;
  waiting.push(crash);
  void send();
}

async function send(): Promise<void> {
  try {
    const { capture } = await import('./sentry');
    // Sentry listens for itself from here on.
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    waiting.splice(0).forEach(capture);
  } catch {
    // No connection to fetch it with: try again when there is one.
    window.addEventListener('online', () => void send(), { once: true });
  }
}

/** Requests for beacons say which area is being viewed, and reports promise not to include locations. */
export const withoutQuery = (url: string): string => withoutFragment(url).split('?')[0];

/** Google sign-in returns the session tokens in the URL fragment; never send those. */
export function withoutFragment(url: string): string {
  const hash = url.indexOf('#');
  return hash === -1 ? url : url.slice(0, hash);
}
