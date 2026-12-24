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
| First visit: first piece of map | 4.5 s | – | 3.6 s | `cold.tile` |
| Repeat visit: something on screen | 0.6–0.8 s | 0.4 s | 0.1–0.15 s | `warm.fcp` |
| Repeat visit with no signal | Doesn't open | Opens | Opens | `offlineRepeatVisit` |
| Moving the map, 100 pins | 57 fps | No slower | 60 fps | `pan.fps` |
| Moving the map, 300 pins | 43 fps | At least 55 fps | 60 fps | `pan.fps` |

## Phase 2 results (24 December 2026)

The redesign has to stay within the Phase 1 targets.

| Measure | Target | After Phase 1 | After Phase 2 |
| --- | --- | --- | --- |
| First visit: something on screen | 1.2 s | 0.6 s | 0.6 s |
| First visit: jama'ahs on the map | 1.6 s | 1.2 s | 1.3 s |
| Download, before map images | 150 KB | 125–149 KB | 148 KB |
| Whole first visit, before map images | – | 168 KB | 187 KB |
| Repeat visit: something on screen | 0.4 s | 0.1–0.15 s | 0.14 s |
| Moving the map, 300 pins | At least 55 fps | 60 fps | 60 fps |

## Phase 3b results (24 December 2026)

With mosques and prayer times. The mosque list (about 50 KB) loads after the first jama'ahs, so it only shows in the whole visit.

| Measure | Target | After Phase 3b |
| --- | --- | --- |
| First visit: something on screen | 1.2 s | 0.6 s |
| First visit: jama'ahs on the map | 1.6 s | 1.1 s |
| Download, before map images | 150 KB | 149 KB |
| Whole first visit, before map images | – | 250 KB |
| Repeat visit: something on screen | 0.4 s | 0.08 s |
| Moving the map, 300 pins | At least 55 fps | 60 fps |

Full results are in [`results/`](results/).

## Reading them

- Since the redesign, `smooth` uses the new home sheet, so it can't drive builds from before it. `load` still can.
- `appKB` stops counting 0.7 s after the page is ready, so it varies with how much background downloading has started by then. `totalKB` is everything for the visit apart from map images: 168 KB after Phase 1. It wasn't recorded for the "before" build.
- Part of the 300-pin improvement comes from grouping crowded pins, so fewer are drawn (`pinsOnMap`).
- Map images are the size of real ones of central London, about the largest anywhere. Quieter places load faster.
- `DARK=1` measures dark mode, where the map is recoloured. It was as smooth as light mode.
- These are for comparing builds. Real phones will differ.
