// Errors only: no session replay or performance tracing, and no personal data, since which
// prayers someone attends is special-category data. Loaded by lib/monitoring.ts.

import * as Sentry from '@sentry/react';
import { withoutFragment, withoutQuery, type CrashReport } from './monitoring';

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN?.trim(),
  // Set by Vercel ("production" / "preview"), so preview-only errors are easy to tell apart.
  environment: import.meta.env.VITE_VERCEL_ENV ?? import.meta.env.MODE,
  release: import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA,
  // Only what's needed to debug: the error, stack trace, browser and page.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
  },
  // Session counts would only cover visits that crashed, so they'd be misleading.
  integrations: (defaults) => defaults.filter((i) => i.name !== 'BrowserSession'),
  beforeSend(event) {
    if (event.request?.url) event.request.url = withoutFragment(event.request.url);
    return event;
  },
  beforeBreadcrumb(crumb) {
    if (crumb.category === 'navigation' && crumb.data) {
      for (const key of ['from', 'to'] as const) {
        if (typeof crumb.data[key] === 'string') crumb.data[key] = withoutFragment(crumb.data[key]);
      }
    }
    if (typeof crumb.data?.url === 'string') crumb.data.url = withoutQuery(crumb.data.url);
    return crumb;
  },
});

export function capture({ error, source }: CrashReport): void {
  if (typeof source === 'string') Sentry.captureException(error, { mechanism: { handled: false, type: source } });
  else Sentry.captureReactException(error, source, { mechanism: { handled: true, type: 'react.error_boundary' } });
}
