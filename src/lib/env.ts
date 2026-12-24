// The dashboard often shows the REST endpoint (…/rest/v1/); the app wants the bare project URL.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

/** False when env vars are missing; the app then runs against in-memory demo data. */
export const hasBackend = Boolean(SUPABASE_URL && SUPABASE_KEY);
