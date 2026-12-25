# Architecture

Jama'ah Beacon is a single-page React app with no server of its own. Vite builds it into static files that Vercel serves, and the browser talks to Supabase directly. All the rules about who can create, edit or cancel what live in Postgres.

## Code map

| Concern | Where |
| --- | --- |
| Data access, plus the in-memory demo fallback | [`src/lib/beacons.ts`](../src/lib/beacons.ts), [`src/lib/api.ts`](../src/lib/api.ts), [`src/lib/demo.ts`](../src/lib/demo.ts) |
| Fetching, live updates, creating, joining, cancelling | [`src/hooks/useBeacons.ts`](../src/hooks/useBeacons.ts) |
| Which part of the world is loaded, and what counts as nearby | [`src/lib/area.ts`](../src/lib/area.ts), [`src/lib/nearby.ts`](../src/lib/nearby.ts) |
| Pins and grouping | [`src/components/MapView.tsx`](../src/components/MapView.tsx), [`src/lib/cluster.ts`](../src/lib/cluster.ts) |
| Opening fast and offline | [`service-worker.js`](../service-worker.js), [`src/early.ts`](../src/early.ts), [`src/lib/lastSeen.ts`](../src/lib/lastSeen.ts), [`vite.config.ts`](../vite.config.ts) |
| Host and attendee tokens in `localStorage` | [`src/lib/memberships.ts`](../src/lib/memberships.ts) |
| Sign-in and account helpers | [`src/lib/session.ts`](../src/lib/session.ts), [`src/lib/account.ts`](../src/lib/account.ts), [`src/lib/signIn.ts`](../src/lib/signIn.ts), [`src/hooks/useAuth.ts`](../src/hooks/useAuth.ts) |
| Share links (`?b=<id>`), share sheet, clipboard fallback | [`src/lib/share.ts`](../src/lib/share.ts) |
| Prayer-time suggestions and warnings | [`src/lib/prayerTimes.ts`](../src/lib/prayerTimes.ts), [`src/lib/prayerSettings.ts`](../src/lib/prayerSettings.ts) |
| Qibla bearing and live compass | [`src/lib/qibla.ts`](../src/lib/qibla.ts), [`src/hooks/useCompass.ts`](../src/hooks/useCompass.ts) |
| What admins see and do about reports | [`src/lib/admin.ts`](../src/lib/admin.ts) |
| Device id and locally hidden (reported) beacons | [`src/lib/reports.ts`](../src/lib/reports.ts) |
| Status rules and countdown formatting | [`src/lib/time.ts`](../src/lib/time.ts) |
| Tunable windows, fallback centre | [`src/lib/config.ts`](../src/lib/config.ts) |
| Screen state (browse / create / adjust pin / set location), map centring | [`src/App.tsx`](../src/App.tsx) |
| Hosting and editing, in three steps | [`src/components/HostForm.tsx`](../src/components/HostForm.tsx) |
| Colours, lettering and shared pieces of the design | [`src/index.css`](../src/index.css), [`src/components/ui.tsx`](../src/components/ui.tsx) |
| Crash reporting | [`src/lib/monitoring.ts`](../src/lib/monitoring.ts) |
| Database schema, functions and scheduled jobs | [`supabase/migrations/`](../supabase/migrations/) |

## Data and security

The anon role can only `select` from `prayers`. Every write goes through `security definer` functions: `create_prayer`, `create_regular_prayer`, `update_prayer`, `update_regular_prayer`, `join_prayer`, `leave_prayer`, `cancel_prayer`, `stop_regular_prayer`, `report_prayer`, `set_prayer_photo` and the account functions. Other safeguards:

- **Recent rows only.** Reads only return beacons from the last hour onwards, so old location history can't be scraped.
- **Write rules.** A new beacon's start time must fall within the next 24 hours, Jumu'ah must be on a Friday where it's held ([`0017`](../supabase/migrations/0017_jumuah_only_on_fridays.sql)), joins are refused 15 minutes after the start, and the count never drops below 1, since the host counts. Text lengths and lat/lng ranges are checked.
- **Hashed tokens.** Tokens are stored only as SHA-256 hashes, in `prayer_tokens`. RLS is on with no policies, so the API can't read it.
- **Private schema.** Tables in the `private` schema (rate limits, owners, skips, stats) aren't exposed through the API at all.
- **Per-IP rate limits** inside Postgres (`private.hit_rate_limit`). They cover creating, joining, reporting and event tracking. The IP comes from the headers that Supabase's edge sets. The limits are generous, because a whole office or campus network often shares one IP.

**Ownership without accounts.** `create_prayer` and `join_prayer` each return a random token, which the device keeps in `localStorage`. Cancelling or editing a beacon needs the host token. Undoing a +1 needs that attendee's token. Clearing browser storage loses those abilities, unless the user is signed in.

**Accounts.** Signing in with Google, or with an email link or 6-digit code, is optional and needs explicit consent, because prayer attendance is special-category data under UK GDPR. With an account:
- beacons and regular spots are owned by the account (`private.prayer_owners`, `regular_prayers.owner_id`), so they can be managed from any device
- joins are linked to the account, so the same person can't be counted twice across devices
- beacons show "Hosted by <name>" plus a **Verified** badge, meaning a confirmed email or Google account, not identity vetting

Only the display name is ever public. Emails stay in `auth.users`. `delete_my_account()` removes the user, their profile and all links; their +1s remain as anonymous counts.

**Backups.** [`scripts/backup.mjs`](../scripts/backup.mjs) copies the longer-lived tables to a Mac every week; see [Backups](SETUP.md#backups).

## Lifecycle

**Visibility windows.** Clients fetch beacons whose start time is between 45 minutes ago and 24 hours ahead. The app opens on the next 2 hours, so what's on now and soon isn't crowded out; the rest is under *Later*, grouped into today and tomorrow. The switch changes the map as well as the list. A beacon shows as *Upcoming* before its start and *Praying now* afterwards. Its marker hides 10 minutes after the start, or 40 minutes for Jumu'ah, to cover the khutbah.

**Area.** Only beacons around the part of the map being viewed are loaded: at least 50 km in every direction, snapped to a half-degree grid. Moving around a city doesn't refetch, and the server never learns more than a rough area. A beacon that's open or came from a shared link is loaded wherever it is. At most 500 are loaded, soonest first.

**Live updates.** Clients subscribe to Supabase Realtime changes on `prayers`, filtered to the same area. Deletes can't be filtered, but they only carry an id. On every connect and reconnect the app refetches to catch anything it missed. As a backup it also refetches every 5 minutes, or every minute while live updates aren't arriving. A minute after the app goes into the background it disconnects, and it stops refetching until it's opened again.

**Nearby.** The count, list and empty message cover 2 km around the person, widening to 5, 10 or 25 km until there are at least 3 beacons. If the map has been moved somewhere else, they cover that place instead. Choosing a distance in the filters fixes it. The other filters (prayer, sisters' space, wudu, verified hosts) also apply to the map. They all run on the device and are forgotten when the app closes.

**Shared links.** `/?b=<id>` opens one jama'ah, wherever it is. Links to a regular one also carry its series (`&s=<id>`), because each day's is deleted about a day after it starts. When the jama'ah is over, [`EndedSheet`](../src/components/EndedSheet.tsx) asks `old_link` ([`0019`](../supabase/migrations/0019_old_links.sql)) what it was, and shows when the series is next on or what's on around there. Ones taken down after reports are treated as if they never existed.

**Place search.** [`src/lib/geocode.ts`](../src/lib/geocode.ts) looks places up with MapTiler, straight from the device. Each search is two requests: one for towns and cities anywhere, and one for places, addresses and postcodes around the map, whose centre is only sent to the nearest 10 km or so. It waits for 3 letters and a pause in typing. The place then stands in for the person's location in "nearby", and is where a new beacon's pin starts.

**Location.** Nobody is asked for their location until they tap "Use my location", on the welcome screen or later. Choosing "Look around first" is remembered on the device.

**Confirmation.** Joining and leaving only show as done once the server has answered. A new beacon's pin is faded until it's live. While the phone is offline, those buttons are disabled and say why.

**Cleanup.** A `pg_cron` job (`prune-expired-beacons`) runs hourly. It deletes:
- beacons more than a day past their start
- beacons that were hidden by reports more than a day ago
- regular spots that were stopped or expired and have no recent beacons
- old skip and rate-limit records

Cancelling deletes the row immediately. Deleting a beacon cascades to its tokens, reports and photo.

**Regular jama'ahs.** "Repeat every week" saves a template in `regular_prayers` (days, local time, time zone). Every 5 minutes a second `pg_cron` job (`materialize-regular-prayers`) creates an ordinary beacon for any template starting within the next 24 hours, at most one per template per local day. That means joining, sharing, reporting and realtime all work unchanged. Cancelling one day records a skip. Tomorrow's beacon can already be up while today's is on, so stopping a series, three reports, or deleting the host's account also takes away the later days. One starting within 3 hours stays when the host stops it or deletes their account, even if it's after midnight ([`0016`](../supabase/migrations/0016_stop_after_midnight.sql)). A template expires 30 days after its last +1, and is deactivated if one of its beacons is hidden by reports.

The host can change one day (`update_prayer`) or that day and every one after (`update_regular_prayer`, in [`0012`](../supabase/migrations/0012_favourites_and_series_edits.sql)), which also changes the template and any later day already posted. For the second, the app sends only what was changed just now, so one-off differences don't spread. A new time is treated as a time of day in the template's time zone, and a day it has already passed on keeps its old time. `set_prayer_photo` takes `every_day` for the same choice.

**The host's pin.** A pin in the wrong place sends people to the wrong place, so the app won't publish one that's only a guess ([`pin.ts`](../src/lib/pin.ts)): the middle of the map, the middle of a town that was searched for, or a GPS fix that's out by more than 500 m. The host has to move or confirm it first. Searching while hosting puts the pin at the result. A first or much better fix moves the pin, unless the host has placed it.

**My jama'ahs.** Works without an account: [`mine.ts`](../src/lib/mine.ts) uses the tokens on the device and the beacons already loaded, and only asks the server about recent ones that are somewhere else and regular ones it hosts. Someone signed in also gets the account's, from `my_jamaahs`.

**Sisters' space and wudu** are stored as yes or no, but no only means the host didn't tick it. So the app says it hasn't been mentioned, never that there isn't any.

**Saved places.** For hosting somewhere again. They're kept in the browser's local storage by [`kept.ts`](../src/lib/kept.ts). Someone who's signed in can also keep them with their account: `keep_places` records that they agreed and adds this phone's, `sync_places` sends what changed and returns the list, and `forget_places` deletes the account's copy. Changes apply on the phone straight away and are sent when possible, so they work offline. The tables are in the private schema, and deleting the account deletes them.

**Following.** For regular jama'ahs, kept in the same way as saved places ([`follows.ts`](../src/lib/follows.ts), [`0013`](../supabase/migrations/0013_following.sql)), with its own consent. `followed_series` says what each one is doing now, and the phone compares that with what it last saw. If someone also agrees to be told, `save_push` stores which ones their phone follows (`private.push_series`, role `follower`). Followers aren't linked to each day: whoever follows the series and hasn't joined that day is its audience (`private.push_listeners`), so leaving a day puts them back. A change to the whole series is one message. The trigger on `regular_prayers` runs before its days are changed and marks the transaction (`beacon.series_changing`), so the days' own triggers stay quiet for followers.

**Updates from hosts.** Up to 5 short messages per beacon, 2 minutes apart ([`0014`](../supabase/migrations/0014_host_updates.sql)). `send_update` refuses links, email addresses and phone numbers, and queues a notification for people who joined, not for followers. The words are read when a notification is sent, so one that's deleted or reported first never goes. Two devices' reports hide an update and stop that host sending more for that beacon. `prayers.updates_changed_at` tells open apps when to call `get_updates`, in the same way as `photo_updated_at`.

**Reports.** The reporter stops seeing the beacon immediately. Once 3 different devices report it, `hidden_at` is set and it disappears for everyone, along with the rest of its series. That works with nobody watching. [`0018`](../supabase/migrations/0018_report_notifications.sql) adds people who are:

- **Admins** are accounts listed in `private.admins`, which can only be changed in the SQL editor. Every function they use checks `auth.uid()` against it, so the app showing or hiding a button isn't what protects anything.
- **Who's told.** A phone is linked (`push_devices.admin_id`) when it saves its notification choices while an admin is signed in, and unlinked when it saves them without. `report_prayer` and `report_update` queue a `report` message for linked phones only. It says what and why, never who.
- **The Reports page** (`/?reports`, or from the account page) lists what's been reported, and can take it down or put it back. Putting it back also restarts its series and tells people who'd heard it was off. Until then its host can't restart it.
- **Kept ones.** Device ids can be made up, so one person could send three reports. Once an admin has kept or put back a beacon, reports only notify, unless its host has changed it since.

## Features in detail

**Prayer times.** These are calculated on the device with [`adhan`](https://github.com/batoulapps/adhan-js), for the pin's location. Users choose the method, the Asr convention and the high-latitude rule. Settings are saved per area, and apply to any pin within 50 km of where they were set. Methods differ, so out-of-window times only get a warning, never an error. With Asr on "Either" (the default), the lenient bound is used.

The "Prayer times" sheet and the "next prayer" card use the same settings, for the person's location, the place they searched for, or the middle of the map. They're always labelled as calculated. In the far north, where the sun doesn't rise or set for part of the year, the sheet says so instead of guessing.

**Mosques.** [`src/data/mosques.json`](../src/data/mosques.json) is every UK mosque in OpenStreetMap (about 1,400), with whatever name, address, website, phone and women's facilities are recorded there. It ships with the app, so it works offline and needs no server, but it only changes with a release. To refresh it, run `npm run mosques`, look over the summary and the diff, and commit the file. The script merges mosques mapped twice, leaves out closed and private ones, only keeps `http` and `https` links, and refuses to save if a tenth of the list has vanished. Anything missing is shown as "Not listed", because OpenStreetMap rarely records it: only about 3% say anything about women's facilities. The data is under the [Open Database License](https://www.openstreetmap.org/copyright), so keep the credit and the licence link on each mosque's page, and keep the file separate from other mosque data. OpenStreetMap's Overpass servers are shared, so the app itself must never call them.

**Notifications.** Optional, per device, and without an account. [`0010_notifications.sql`](../supabase/migrations/0010_notifications.sql) (with shorter waits in [`0011`](../supabase/migrations/0011_faster_notifications.sql)) keeps, in the private schema, each device's push address and choices (`push_devices`), the beacons it follows (`push_follows`), the regular jama'ahs it hosts (`push_series`) and messages waiting to go (`push_queue`).

- **What triggers them.** Triggers on `prayers` queue changes, cancellations and joins, so every route is covered, including stopping a series and reports. A fault there is only logged: it can never block a join or a cancel. Edits wait 15 seconds and become one message. Hosts hear about joins at most every 10 minutes. Reminders aren't queued ahead; they're worked out at each check from the current start time.
- **Sending.** Every 10 seconds `pg_cron` runs `private.send_push()`. If anything is due, it calls the [`send-push`](../supabase/functions/send-push/) Edge Function with a key from Supabase Vault. The function passes the key back to `claim_push`, which checks it and hands over the messages. It writes the words from the latest details ([`messages.ts`](../supabase/functions/send-push/messages.ts)), encrypts them ([`webpush.ts`](../supabase/functions/send-push/webpush.ts), checked against the example in RFC 8291) and reports back with `finish_push`. Busy services are retried up to 3 times. Addresses that no longer work are deleted, and only the browsers' own push services are ever contacted.
- **On the device.** [`push.ts`](../src/lib/push.ts) is only downloaded by people who use it. The device proves what it joined with its tokens, and sends everything again when it joins something and at most twice a day on opening. The service worker always shows something, because Safari withdraws permission from apps that don't. iPhones only allow notifications for apps on the home screen, from iOS 16.4.
- **Quiet hours** only hold back "people are coming". Reminders, changes and cancellations always go.
- **Trial.** Without `VITE_PUSH_PUBLIC_KEY` notifications aren't offered at all. With it, only devices in the trial see them (tap the number 1 in "How it works" five times) until `VITE_PUSH_OPEN` is `true`.

To set them up:
1. Run `0010_notifications.sql` and `0011_faster_notifications.sql`, then `select vault.create_secret('https://<project>.supabase.co', 'project_url');`.
2. Run `node scripts/push-keys.mjs <file>`, add `APP_URL=https://<your site>` to that file, then `supabase secrets set --env-file <file>` and delete it. A new pair of keys later would turn notifications off on every device.
3. Run `supabase functions deploy send-push --no-verify-jwt --use-api`.
4. Set `VITE_PUSH_PUBLIC_KEY` in Vercel and deploy.

To stop all sending at once, run `select cron.unschedule('send-push');`. `push_sent` in `private.daily_stats` counts what was sent.

**Photos.** The phone shrinks a photo to at most 1280 px and 350 KB and re-encodes it as JPEG, which strips EXIF metadata such as GPS position. Photos are stored in Postgres (`prayer_photos`) rather than Storage, so they're deleted by the same cascade as their beacon. The server checks the file type from the bytes and caps size at 400 KB.

**Qibla.** The great-circle bearing to the Kaaba is calculated from the beacon's pin. The map line stays about 150 px long at any zoom, because only the start of a great circle is straight on a flat map. The live compass reads the phone's heading: `webkitCompassHeading` on iOS (after the motion-permission prompt) and `deviceorientationabsolute` on Android. It's smoothed along the shortest arc.

**Link previews.** Chat apps read a shared link's Open Graph tags without running JavaScript. [`middleware.ts`](../middleware.ts), a Vercel Routing Middleware, catches `/?b=<id>`, looks the beacon up with the anon key and serves `index.html` with that beacon's title and description filled in, e.g. "Asr jama'ah at Library, 2nd floor" / "Iqamah 16:15 · 4 going · Wudu nearby". The time is shown in the beacon's own time zone, found from its coordinates. Ended, cancelled or hidden beacons get an "ended" preview; any error falls through to the normal page.

**Map tiles.** [`src/lib/tiles.ts`](../src/lib/tiles.ts) uses CARTO's `voyager` style when `VITE_CARTO_KEY` is set. Dark mode recolours the same images with a CSS filter, because the street names in CARTO's own dark style are nearly black. Phones that report a slow connection or data saver get standard images instead of double-resolution ones, about 330 KB instead of 870 KB for a first screen of central London. Safari doesn't report either, so iPhones always get the sharp ones. After 4 failed images in a row while online, the map switches to MapTiler (`VITE_MAPTILER_KEY`) until the app is reopened. A missing, mistyped or withdrawn CARTO key isn't caught by this, because CARTO then sends images that say "API key required" instead of failing. With neither key it uses OpenStreetMap's public tiles, recoloured the same way. Keys are public by nature, so restrict them to your domains in each dashboard, including the preview ones for CARTO (`*.your-project.vercel.app`). CARTO's terms forbid copying its images onto a server, keeping them on a device for more than 30 days, and hiding the credit line.

**Zooming out.** Zooming out shows places whose images haven't been asked for, which would be blank until they arrive. [`src/components/WiderMap.tsx`](../src/components/WiderMap.tsx) keeps five wider maps underneath (zooms 14, 11, 8, 5 and 2), so those places are blurry for a moment instead. They're about 26 small images without names, or 420 KB in central London, fetched at low priority after the first jama'ahs and kept by the browser for 30 days. They're skipped with data saver on, or without a CARTO key.

**Usage stats.** Anonymous daily counters in `private.daily_stats`, filled by database triggers and by a `track_event` function that only accepts a fixed set of event names.

**Layout.** Panels are bottom sheets on phones and a left side panel from 640 px wide. When a beacon or the qibla line is focused, the map is centred in whatever area the header and open panel leave uncovered (measured via `data-sheet`). On phones, a jama'ah's main button is drawn into a bar at the bottom of the screen (`ACTIONS_ID`), because the sheet itself can be partly below it. The notifications card sits above that bar, and a host only sees it once they've invited people or closed the details.

**Dark mode.** An inline script in `index.html` applies a saved dark theme before first paint.

## Speed and offline

**First visit.** `index.html` contains a placeholder that shows before any code arrives. `early.ts` is built as its own small file, so the first beacons are requested while the main code is still downloading. Sheets, the list and the welcome are separate files, fetched when first opened ([`lazyPart.tsx`](../src/components/lazyPart.tsx)). Supabase's client library is too big for the first screen, so `api.ts` makes plain requests, mosques, the next prayer and the qibla line load together after the first beacons ([`extras.ts`](../src/components/extras.ts)), live updates load once the page is idle, and the sign-in library loads only for people who sign in.

**Repeat visits.** The service worker keeps the app's files on the device and always opens the saved copy. After a deploy, the first visit fetches the new version in the background and the *next* one uses it, so keep database changes compatible with the previous version of the app. The last map position and beacons are kept in `localStorage`, so there are pins before the network answers. Map images are left to the browser's normal cache.

**To switch the service worker off**, deploy a `sw.js` that calls `self.registration.unregister()`. Just removing the file leaves it running on people's phones.

**Smoothness.** Only pins on or near the screen are drawn. Overlapping ones are grouped, except when zoomed in to street level, where only crowds of six or more are. The map re-renders when a beacon changes, starts or ends, not on a timer.

## Testing and monitoring

**Tests.** [Vitest](https://vitest.dev) tests sit next to the code they cover (`*.test.ts`): beacon status rules, countdowns and time parsing, prayer-time suggestions and warnings, qibla bearings against published values, and the link-preview middleware. `npm run build` runs the type check and tests before building, and Vercel deploys with `npm run build`, so a failing test stops a deploy and the live site stays on the last good version. The [CI workflow](../.github/workflows/ci.yml) runs the same build on every push, along with the database checks.

**Database and browser checks.** `npm run test:db` runs the real migrations in an in-memory Postgres and checks who can do what, what each phone is told, and the limits. `npm run test:browser` uses a build in headless Chrome, with accessibility scans. Run both before a release. [tests/README.md](../tests/README.md) explains how they work.

**Middleware must stay self-contained.** Vercel runs [`middleware.ts`](../middleware.ts) on its own in Node, not bundled with the app, so it can only import npm packages (and types). A relative import from `src/` once took the whole site down. `middleware.test.ts` transpiles the file and loads it in a separate Node process the same way, so that mistake fails the build instead.

**Crash reports.** With `VITE_SENTRY_DSN` set, [`src/lib/monitoring.ts`](../src/lib/monitoring.ts) sends uncaught errors and React render crashes to Sentry. Sentry itself is only downloaded when the first error happens, so reports don't show what led up to that error, and Sentry can't work out a crash-free rate. Compare its error count with `app_open` in `private.daily_stats` instead. Errors only: no session replay or performance tracing, and no user info, cookies, headers, request bodies, query parameters or local variables. URL fragments are stripped, because Google sign-in returns session tokens there. Vercel builds upload source maps to Sentry (via `@sentry/vite-plugin`, when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are set) and then delete them, so reports show real file names and lines without the maps being published. If rendering crashes, a "Something went wrong" screen with a Reload button replaces the blank page.

**Speed.** `npm run bench` measures loading and smoothness in Chrome against a local stand-in for the services. [bench/README.md](../bench/README.md) has the Phase 1 numbers to compare with.

**Uptime.** An external monitor fetches the home page and an unknown beacon link every few minutes. The second only says "has ended or was cancelled" when the middleware and Supabase both work, so it checks all three.

## Free-tier limits

Limits as published in December 2026. Check usage monthly, and weekly once anything passes half.

| Service | Free limit | What uses it | At the limit |
| --- | --- | --- | --- |
| CARTO (main map) | 5 million requests a month for non-commercial use, 1 million for commercial | One per map image: about 40 for a first visit, and more as the map moves | They may slow or block requests, and MapTiler takes over. For non-commercial use, [ask them](mailto:support-basemaps@carto.com) for a higher limit first |
| MapTiler (place search and backup map) | 100,000 requests a month | A place search is 2 for each pause in typing, so about 4 to 8. Each backup map image counts as 4 | Search and backup maps stop until next month. The main map isn't affected |
| Supabase live updates | 200 people connected at once, 2 million messages a month | One connection per open app; one message per change per person in that area | New connections are refused; the app falls back to refetching every minute |
| Supabase data | 5 GB sent a month, 500 MB stored | Loading beacons and photos | See Supabase's billing page |
| Supabase activity | Paused after a week without use | | The app can't load anything until it's resumed |
| Supabase Edge Functions | 500,000 calls a month | Sending notifications: only when something is due, and at most one every 10 seconds, about 268,000 a month | Notifications stop until next month; the app isn't affected |
| Vercel | 100 GB and 1 million requests a month | About 270 KB for a first visit, almost nothing after | See Vercel's usage page |
| Sentry | 5,000 errors a month | Crashes | Later reports are dropped |

**Maps.** Assuming 40 to 100 map images a visit, CARTO's non-commercial allowance covers at least 50,000 visits a month. MapTiler alone would cover 2,000 to 6,000, without the wider maps. CARTO's [terms](https://carto.com/legal/basemap-terms/) count an app as commercial if it charges, earns money (ads included) or is run by a business. If that changes, tell them. They can also withdraw free access at any time without notice, which is why MapTiler stays set up. If both fall through, [OpenFreeMap](https://openfreemap.org) has no limits, but needs a much larger map library.

## Scaling notes

- **Photos.** At larger scale, move photos to Supabase Storage with a cleanup function.
- **Deletes.** Every connected client hears about every deleted beacon. If that starts to use up live-update messages, send changes with Realtime Broadcast, one topic per area.
