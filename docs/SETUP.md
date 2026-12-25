# Setting up your own copy

`npm run dev` works with no keys at all, in demo mode. Everything below is optional.

## Database

1. Create a [Supabase](https://supabase.com) project.
2. Run the files in [`supabase/migrations/`](../supabase/migrations/), in filename order. They're safe to run twice.
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key (**Project settings → API**).
4. Restart `npm run dev`.

## Maps and place search

For production, add a free [CARTO basemaps](https://carto.com/basemaps/apikey) key as `VITE_CARTO_KEY`, and a [MapTiler](https://cloud.maptiler.com) key as `VITE_MAPTILER_KEY` for place search and as a backup. Without either, the map uses OpenStreetMap's public tiles, which are only meant for light use.

## Sign-in

1. In Supabase, go to **Authentication → URL Configuration**. Set the Site URL to your deployed URL, and add `<your-url>/**` and `http://localhost:5173/**` as redirect URLs.
2. For Google, create an OAuth client ("Web application") in Google Cloud Console. Use `https://<project-ref>.supabase.co/auth/v1/callback` as its redirect URI, and paste the client ID and secret into **Authentication → Providers → Google**.
3. Email sign-in is hidden by default, because Supabase's built-in sender only delivers to your own team. Once a custom SMTP sender is connected (**Authentication → Emails → SMTP Settings**), set `VITE_EMAIL_SIGNIN=true`.

## Notifications

Follow "To set them up" under [Notifications](ARCHITECTURE.md#features-in-detail) in the architecture notes.

## Looking after reports

Reports work by themselves, but you'll want to hear about them. Sign in to the app once, then add your account in the SQL editor:

```sql
insert into private.admins (user_id) select id from auth.users where email = 'you@example.com';
```

Open **Reports** from the account page on each phone that should be told, with notifications turned on. To stop, `delete from private.admins` for that account.

## Backups

Supabase's free plan doesn't include any. On a Mac with the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) signed in (`supabase login`):

```sh
npm run backup install
```

This makes the first copy, then one every week, in `~/Library/Application Support/Jamaah Beacon/backups`. Only your Mac user can open them, and they aren't encrypted, so turn on FileVault. Each is deleted after four weeks, once there's a newer one. If the Mac is asleep or off when one is due, it's made the next time it's on, and you're told if none has worked for 10 days.

**What's in them:** accounts, regular jama'ahs, saved places, follows, phones with notifications and the daily totals. Each day's jama'ahs aren't, as they're deleted within about a day anyway. Nor are your keys and settings: `PUSH_PRIVATE_KEY` can't be read back from Supabase, and without it every phone has to turn notifications on again.

**To put something back**, name a copy, and the tables too if you don't need them all:

```sh
npm run backup restore 2026-12-27T12-00-00Z.json.gz public.regular_prayers private.push_series
```

It writes the SQL and says how to run it. That only adds rows that are missing, so nothing newer is overwritten and nobody is notified. For a new project, run the migrations first. Anything people deleted since the copy was made comes back too, so choose the newest copy and the fewest tables that will do.

**After adding a table**, list it in [`scripts/backup.mjs`](../scripts/backup.mjs) (a database check fails until you do) and run `npm run backup install` again. `npm run backup uninstall` stops the backups and keeps the copies.

## Crash reports

Set `VITE_SENTRY_DSN` to a [Sentry](https://sentry.io) project's DSN. Without it nothing is reported.

## Testing on a phone

Browsers only allow location access over `https://` or on `localhost`. Use a tunnel, such as `cloudflared tunnel --url http://localhost:5173`, or deploy the build: `npm run build` creates `dist/`. Any static host works, though link previews need Vercel.
