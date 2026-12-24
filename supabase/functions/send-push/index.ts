// Sends notifications. The database calls this when any are due (see migration 0010), with a key that it
// also checks, so deploy it without Supabase's own sign-in check:
//   supabase functions deploy send-push --no-verify-jwt --use-api
// Needs PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY (scripts/push-keys.mjs) and APP_URL as secrets. Supabase
// provides the rest.

import { createHandler } from './handler.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const newKeys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}');

Deno.serve(
  createHandler({
    supabaseUrl: env('SUPABASE_URL'),
    secretKey: newKeys.default ?? env('SUPABASE_SERVICE_ROLE_KEY'),
    publicKey: env('PUSH_PUBLIC_KEY'),
    privateKey: env('PUSH_PRIVATE_KEY'),
    appUrl: env('APP_URL'),
  }),
);
