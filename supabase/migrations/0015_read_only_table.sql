-- Jama'ah Beacon: visitors can only read the beacons table. Run after 0014. Safe to re-run.
--
-- Supabase gives its API roles every permission on a new table. Row level security already stops them
-- changing anything here, because the only policy is for reading. This takes away the permissions too, so
-- that a policy added by mistake one day couldn't open it up. The app isn't affected: every change it
-- makes goes through a function.

revoke insert, update, delete, truncate, references, trigger on public.prayers from anon, authenticated;
