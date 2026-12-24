# Database and browser checks

Unit tests sit next to the code they cover (`*.test.ts`) and run with `npm test`. The checks here cover what those can't: the rules in Postgres, and the app as someone uses it.

```bash
npm run test:db         # about 15 seconds
npm run test:browser    # about 2 minutes; needs Google Chrome
npm run test:browser -- following    # only the ones with "following" in the name
```

Neither needs any keys or touches a real service. GitHub runs the database checks on every push.

## Database

Each file starts its own Postgres in memory ([PGlite](https://pglite.dev)), runs the real migrations and then plays out a story: people host, join, follow and report, and the checks look at what happened. [`database.mjs`](database/database.mjs) stands in for the parts of Supabase the migrations use, including its habit of giving visitors every permission on new tables.

- `delivery.mjs` joins the real database functions to the real sending code, with phones that decrypt what they receive.
- The clock starts at half past twelve. Many checks host something an hour ahead and expect it to be today, which isn't true late in the evening. `late-evening.mjs` covers that time on purpose.

## Browser

These build the app with made-up keys and open it in headless Chrome, with [`bench/server.mjs`](../bench/server.mjs) standing in for the database and the map. [`run.mjs`](run.mjs) lists every part and how it's shown: light, dark, wide or small. Pictures go to `tests/out/shots/` to look over.

To run one on its own, build first by running any of them through `run.mjs`, then `node tests/browser/host-updates.mjs guest small`.

Set `CHROME` to Chrome's path if you aren't on a Mac, and `DIST` to test a build you've already made.
