# Jama'ah Beacon

[![CI](https://github.com/ao561/jamaah_beacon/actions/workflows/ci.yml/badge.svg)](https://github.com/ao561/jamaah_beacon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-1c6349)](LICENSE)

**Find or host a congregational prayer (jama'ah) within walking distance, right now.**

Muslims pray five times a day, ideally together, but away from a mosque it's hard to know who else nearby is about to pray. Drop a beacon where you're praying, and people around you can see it on the map, get directions and count themselves in. No account needed.

### [Open the app → jamaah-beacon.vercel.app](https://jamaah-beacon.vercel.app)

![The map of central London with five jama'ahs on it, beside a list of them sorted by time](docs/images/desktop.jpg)

| Nearby | Details | Prayer times | Dark mode |
| --- | --- | --- | --- |
| ![Phone screen with a map above a list of nearby jama'ahs](docs/images/home.jpg) | ![A jama'ah's time, place, directions and an update from its host](docs/images/details.jpg) | ![Today's prayer times with a countdown to the next](docs/images/times.jpg) | ![The home screen in dark mode](docs/images/dark.jpg) |

<sub>Shown with sample jama'ahs. Map © OpenStreetMap contributors, © CARTO.</sub>

## What it does

- **Host in seconds.** The right prayer is suggested from the time and place, with a warning if the time falls outside its window. Post up to 24 hours ahead, or set it to repeat every week.
- **Join with one tap.** New jama'ahs, changes and +1s reach every open phone within about a second.
- **Get notified.** Reminders, changes and cancellations arrive as push notifications, sent within seconds and with quiet hours. Follow a regular jama'ah, or get short updates from the host such as "Use the side entrance".
- **Useful when nothing's on.** It has about 1,400 UK mosques, daily prayer times using 12 calculation methods, place search, and a live qibla compass.
- **Works on weak signal.** It opens instantly on repeat visits, and offline it shows the last known jama'ahs.
- **Looked after.** Reported jama'ahs and updates disappear by themselves. Whoever runs the app gets a notification, and can take them down, put them back or keep them up. Contact details and links are refused in host updates.

## Engineering highlights

**Fast on a mid-range phone.** I set targets, wrote a [benchmark](bench/README.md) and held every release to it. Measured in Chrome with a 4× slower processor on a slow mobile connection:

| | Before | After |
| --- | --- | --- |
| First visit: something on screen | 1.9 s | **0.6 s** |
| First visit: jama'ahs on the map | 2.3 s | **1.3 s** |
| First download, before map images | 238 KB | **149 KB** |
| Moving a map with 300 pins | 43 fps | **60 fps** |
| Opening with no signal | Didn't open | **Opens** |

**The rules live in the database.** The app has no server of its own, so nothing in the browser is trusted. Visitors can only read one table, and every change goes through a Postgres function that checks ownership, limits and content. Hosts prove who they are with a random token, stored only as a hash, so accounts stay optional.

**Notifications without a push service.** Database triggers queue messages, and a scheduled job calls an Edge Function that encrypts and signs them itself (Web Push, RFC 8291 and VAPID). A fault there can never stop someone joining or cancelling.

**Private by default.** Which prayers someone attends can reveal their religion. Your location stays on your device, jama'ahs are deleted about a day after they start, and anything that shows a habit needs separate consent. See the [privacy policy](https://jamaah-beacon.vercel.app/privacy).

**Tested where it matters.** Unit tests, over 400 checks of the real migrations in an in-memory Postgres, and over 500 browser checks, including automated accessibility scans in light and dark. [How the tests work](tests/README.md).

**Free to run.** Everything fits within free tiers, with [the limits and what happens at each one](docs/ARCHITECTURE.md#free-tier-limits) written down.

## How it fits together

```mermaid
flowchart LR
  subgraph Phone
    App["React app"]
    SW["Service worker<br/>offline and notifications"]
  end
  subgraph Supabase
    API["Postgres functions<br/>all the rules"]
    RT["Realtime"]
    Cron["Scheduled jobs"]
    Push["send-push<br/>Edge Function"]
  end
  Vercel["Vercel<br/>static files and link previews"] --> App
  App -- "host, join, edit" --> API
  API -- "live changes" --> RT --> App
  Cron -- "regular jama'ahs, clean-up" --> API
  Cron -- "something's due" --> Push
  Push -- "Apple, Google, Mozilla" --> SW
```

| Part | Built with |
| --- | --- |
| App | React 18, TypeScript, Vite, Tailwind CSS 4, Leaflet |
| Back end | Supabase: Postgres, Realtime, Auth, Edge Functions |
| Hosting and monitoring | Vercel, GitHub Actions, Sentry |
| Tests | Vitest, PGlite, headless Chrome, axe-core |
| Data | [adhan](https://github.com/batoulapps/adhan-js) for prayer times, OpenStreetMap for mosques, CARTO and MapTiler for maps |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains each part and the decisions behind it.

## Run it yourself

You need Node 24 or newer.

```bash
git clone https://github.com/ao561/jamaah_beacon.git
cd jamaah_beacon
npm install
npm run dev
```

With no keys it runs in **demo mode**, with sample jama'ahs in central London held in memory. [docs/SETUP.md](docs/SETUP.md) covers connecting your own Supabase project, maps, sign-in, notifications and looking after reports.

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run test:db` | Database checks, about 30 seconds |
| `npm run test:browser` | Browser checks, about 3 minutes; needs Google Chrome |
| `npm run bench` | Speed benchmark |
| `npm run build` | Type check, unit tests and production build |

## License

[MIT](LICENSE) © Amaan Omar. Mosque data © OpenStreetMap contributors, under the [ODbL](https://www.openstreetmap.org/copyright).
