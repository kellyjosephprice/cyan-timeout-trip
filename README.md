# cyan timeout trip

A small browser toy inspired by a scene in Greg Egan's *Permutation City*:
an endless mirrored-glass skyscraper, climbed forever, with nothing in the
sky to tell you how far you've gone.

No build step — plain HTML/CSS/JS, Three.js loaded from a CDN via an
import map. Open `index.html` through any local web server (can't be
opened as a bare `file://` due to ES module imports), or just visit the
GitHub Pages URL once deployed.

```
npx serve .
```

## Controls

- **Mouse** — look around (click once to lock the pointer)
- **WASD** — walk, relative to where you're looking (switches to manual mode)
- **Space** — let go and drift back into autopilot, climbing steadily "toward the sky"
- **T** — open a timer, set in local time, to wake yourself
- **Gear icon** (bottom right) — the only persistent UI; expand it for mode,
  credits, the local-time rate slider, the local clock, and the real clock

## The credit system

Local time — how you walk, what you experience — never speeds up, slows
down, or crawls. It just mirrors the actual time you spend here, always.
That part is free and constant.

What costs credits is the **outside world's clock**: the rate slider
controls how much faster it races ahead of you per real second. You start
with **1000 credits**:

| rate | outside clock speed | cost |
|---|---|---|
| real time | 1x (no dilation) | free |
| 2x | 2x | 2 credits/s |
| 3x | 3x | 3 credits/s |
| 10x | 10x | 10 credits/s |
| 100x | 100x | 100 credits/s |
| 1000x | 1000x | 1000 credits/s |
| priority | 5000x | 5000 credits/s |

So at "1000x", every real second you spend on the glass, the outside
world's clock jumps forward 1000 seconds — your friend waits, and the
world moves on, while you barely notice any time pass at all. Once
credits hit zero you're simply held at real time (free, no dilation) —
never a crawl, you just stop buying extra distance from the outside
world. Reload the page to start over with a fresh 1000 credits (nothing
is saved).

The timer you set with **T** counts down in real, local time — "wake me
in 2 hours" means 2 real hours of the tab being open, regardless of the
slider.

## Deploying

A GitHub Actions workflow (`.github/workflows/pages.yml`) is already set
up to publish this repo to GitHub Pages on every push to `main`, using the
standard `actions/deploy-pages` flow. All it needs once this repo is
pushed to GitHub:

1. On github.com, go to the repo's **Settings → Pages**
2. Under "Build and deployment", set **Source** to **GitHub Actions**
3. Push to `main` (or re-run the workflow) and the site will publish

This repo has **not** been pushed anywhere yet — that's a separate step,
done with your go-ahead.
