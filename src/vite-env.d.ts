/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** "true" once a custom SMTP sender is set up in Supabase; until then only Google sign-in is offered. */
  readonly VITE_EMAIL_SIGNIN?: string;
  /** CARTO basemaps key, for the main map images. */
  readonly VITE_CARTO_KEY?: string;
  /** MapTiler key, for backup map images. With neither key the map uses OpenStreetMap's public tile servers. */
  readonly VITE_MAPTILER_KEY?: string;
  /** Sentry DSN for crash reports; without it nothing is reported. */
  readonly VITE_SENTRY_DSN?: string;
  /** Set by Vercel on its builds. */
  readonly VITE_VERCEL_ENV?: string;
  readonly VITE_VERCEL_GIT_COMMIT_SHA?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
