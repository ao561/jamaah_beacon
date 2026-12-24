// A small client for the Supabase REST API. The official library is a quarter of the app's
// download, so its sign-in and live-update parts are only loaded when needed (lib/session.ts,
// lib/realtime.ts), and everything else goes through here.

import { SUPABASE_KEY, SUPABASE_URL } from './env';
import { ConnectionError } from './errors';
import { accessToken } from './session';

// Weak signal can otherwise leave a request hanging for minutes.
const TIMEOUT_MS = 15_000;
/** For photos, which take a while to send on a slow connection. */
export const UPLOAD_TIMEOUT_MS = 60_000;

async function request<T>(path: string, token: string | null, init?: RequestInit, timeoutMs = TIMEOUT_MS): Promise<T> {
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: SUPABASE_KEY!,
        authorization: `Bearer ${token ?? SUPABASE_KEY}`,
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ConnectionError();
  }
  // Errors are { message, code, … }, with messages written for people by the database functions.
  if (!res.ok) throw body ?? new Error(`The server responded ${res.status}.`);
  return body as T;
}

/** A read as an anonymous visitor: beacons are public, so there's no need to wait for a session. */
export const publicSelect = <T>(table: string, params: URLSearchParams) => request<T>(`${table}?${params}`, null);

/** A read as the signed-in user, if there is one. */
export const select = async <T>(table: string, params: URLSearchParams) =>
  request<T>(`${table}?${params}`, await accessToken());

/** Calls a database function as the signed-in user, or anonymously. */
export const rpc = async <T>(fn: string, args: Record<string, unknown> = {}, timeoutMs?: number) =>
  request<T>(`rpc/${fn}`, await accessToken(), { method: 'POST', body: JSON.stringify(args) }, timeoutMs);
