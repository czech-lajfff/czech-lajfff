---
titulek: Performance budgets
popis: How much a single frame may draw, what hardware this applies to and how to measure it.
druh: přehled
adresa: performance-budgets
overeno: 2026-12-23
---

# Performance budgets

> The source code is on [GitHub](https://github.com/czech-lajfff/czech-lajfff). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.

The simulation should run smoothly even on a laptop without a dedicated graphics card. Every frame therefore has limits that a change must not exceed.

The budgets apply to Intel UHD 630 integrated graphics, a resolution of 1280 × 720 and medium graphics quality.

## Smoothness

The target is 60 frames per second.

| What is measured | Limit on a 60 Hz display |
|---|---|
| frame time that 95% of frames stay within | 17.2 ms |
| share of frames longer than 25 ms | 1% |

On a faster display, the limit is worked out from the target time of one frame. Frame time depends on the computer, so it is only worth measuring on a real graphics card with nothing else running.

## Amount of drawing

| Where it is measured | Draw calls | Triangles |
|---|---|---|
| centre by day | 105 | 380,000 |
| centre at night | 108 | 380,000 |
| centre in the rain | 108 | 385,000 |
| New Year’s Eve in the centre | 115 | 380,000 |
| flying at 150 and 250 metres | 120 | 390,000 |
| flying at 600 metres and over the surroundings | 150 | 400,000 |

The figures cover the main pass without shadows. Everywhere except on the high flight, shadows have their own limit of 50 calls, and by day and on low flights also 100,000 triangles. New Year’s Eve on Old Town Square has a temporary exception of 400,000 triangles.

The limits are in `tests/e2e/sceneBudget.mjs`. Unlike frame time, they do not depend on the graphics card, so they can be checked on any computer.

## How to measure

First run `npm run dev`. Then use these commands in a second terminal, one at a time.

| I want to know | Command |
|---|---|
| whether my change stays within the limits | `node tests/e2e/budget.mjs` |
| the same for some places only | `node tests/e2e/budget.mjs --only=center,night` |
| which layer draws the most | `node tests/dev/draw-breakdown.mjs` |
| frame time on a route through the city | `node tests/dev/perf.mjs --runs=2` |

The scripts use your installed Chrome and your graphics card. Without one, run them like this on Linux. It is good enough for counts, but not for frame time:

```bash
PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/e2e/budget.mjs
```

For the setup, see [Checks and tests](testy.md#if-the-change-shows-on-screen).

Always compare before and after in the same place, at the same hour and in the same weather.

## If you go over

- **Too many draw calls:** merge things that share a material into one batch, or draw them as repeated instances.
- **Too many triangles:** add a simpler shape for longer distances.
- **Both, far away:** stop drawing what can no longer be seen.

Limits are not raised for the sake of one change. If a limit cannot be met, it needs to be discussed first.
