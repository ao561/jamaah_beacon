# Speed benchmark

Measures a build in headless Chrome as a mid-range phone (processor slowed 4×) on a slow mobile connection (1.6 Mbps, 150 ms delay). The database and map images come from a local stand-in, so results don't depend on real services and use none of their allowances.

```bash
npm run build     # needs .env.local filled in, so the build isn't the demo version
npm run bench     # about 2 minutes; leave the computer alone meanwhile
```

Results go to `bench/out/`. To measure another build: `node bench/measure.mjs load|smooth <build folder> <results file>`. It needs Google Chrome; set `CHROME` to its path if you aren't on a Mac. Don't run `load` and `smooth` at the same time, as they slow each other down.

## Phase 1 results (24 December 2026)

| Measure | Before | Target | After | In the results |
| --- | --- | --- | --- | --- |
| First visit: something on screen | 1.9 s | 1.2 s | 0.6 s | `cold.fcp` |
| First visit: jama'ahs on the map | 2.3 s | 1.6 s | 1.2 s | `cold.pins` |
| Download, before map images | 238 KB | 150 KB | 125–149 KB | `cold.appKB` |
| Repeat visit: something on screen | 0.8 s | 0.4 s | 0.15 s | `warm.fcp` |
| Repeat visit with no signal | Doesn't open | Opens | Opens | `offlineRepeatVisit` |
| Moving the map, 100 pins | 57 fps | No slower | 60 fps | `pan.fps` |
| Moving the map, 300 pins | 43 fps | At least 55 fps | 60 fps | `pan.fps` |

Full results are in [`results/`](results/).

## Reading them

- `appKB` stops counting 0.7 s after the page is ready, so it varies with how much background downloading has started by then. `totalKB` is everything for the visit apart from map images: 168 KB after Phase 1. It wasn't recorded for the "before" build.
- Part of the 300-pin improvement comes from grouping crowded pins, so fewer are drawn (`pinsOnMap`).
- These are for comparing builds. Real phones will differ.
