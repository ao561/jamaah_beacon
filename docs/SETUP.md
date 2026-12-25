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

## Crash reports

Set `VITE_SENTRY_DSN` to a [Sentry](https://sentry.io) project's DSN. Without it nothing is reported.

## Testing on a phone

Browsers only allow location access over `https://` or on `localhost`. Use a tunnel, such as `cloudflared tunnel --url http://localhost:5173`, or deploy the build: `npm run build` creates `dist/`. Any static host works, though link previews need Vercel.
