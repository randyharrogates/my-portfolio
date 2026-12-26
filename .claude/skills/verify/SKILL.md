---
name: verify
description: Prove the real site still works and has not become slower or larger. Use after any change to the site or the Worker, before handing work over, or when asked to verify, check or test the site.
---

# Verify

```bash
npm ci && (cd worker && npm ci)   # once per checkout
npm run verify                    # 2 to 3 minutes
```

Needs Node 24+ and Chrome or Chromium (`CHROME_PATH` if it is somewhere unusual).

It runs the site's tests and the Worker's typecheck and tests, makes a production build in `.verify/build`,
checks speed and size, then drives that build in headless Chrome at 1440 × 890 and 390 × 844. It serves on a
free port of its own and closes what it started. It never reaches the live Worker or a paid model: the build
is given a fake Worker address, and no other host resolves (Google Fonts excepted, for the pictures).

It ends in **PASSED** or **FAILED**. Then:

1. **Look at the pictures** in `.verify/shots/`. A pass does not mean a page looks right.
2. On FAILED, fix the cause. Never loosen a check, raise a limit or add a known fault to get a pass.
3. `KNOWN fault` lines are old faults on the live site. Report them; do not add to them. One is intermittent
   (the Hall opening blank), so it shows only on some runs.

## Limits on speed and size

`scripts/verify/budgets.json`; today's numbers are written to `.verify/measurements.json`. Set 2026-12-26,
three runs, on a shared 12-thread PC at load average 5 to 9:

| Key | Measured (3 runs) | Limit |
|---|---|---|
| `firstPageBytes` | 326,509 each | 343,000 |
| `loadMs` | 229, 229, 231 | 280 |
| `largestPaintMs` | 268, 276, 280 | 340 |
| `allJsGzipBytes` | 634,129 each | 666,000 |
| `largestJsGzipBytes` | 255,650 each | 269,000 |
| `largestImageBytes` | 7,512,106 each | 7,600,000 |
| `largestFileBytes` | 14,489,660 each | 14,700,000 |
| `buildBytes` | 121,166,180 each | 123,000,000 |

- First page: every byte the local server sends for a first visit to `/` on desktop, text gzipped, cache empty.
  Google Fonts are not counted.
- Times: load event and largest contentful paint in Chrome limited to 10 Mbit/s and 40 ms latency; each run's
  value is the median of three visits. They compare builds; they are not what a visitor will see.
- A limit goes up only when Randy agrees the growth is worth it.

## What it does not check

Links to other sites, real phones and non-Chrome browsers, GPU performance in the Hall (it renders in software),
audio, the live Worker and the real model (`cd worker && npm run eval` costs money).
