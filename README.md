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

You start with **1000 credits**. The local-time rate slider controls how
fast simulated time passes relative to real time, and costs credits per
real second to sustain:

| rate | cost |
|---|---|
| real time | 1 credit/s |
| 2x | 2 credits/s |
| 3x | 3 credits/s |
| 10x | 10 credits/s |
| 100x | 100 credits/s |
| 1000x | 1000 credits/s |
| priority | 5000 credits/s (immune to demand slowdowns) |

Every tier except *priority* is also subject to a slowly drifting "demand"
factor, so the same rate can feel a little faster or slower minute to
minute. Once credits hit zero you're bumped to the free tier: no further
cost, but local time crawls along at a tiny, uneven fraction of real time —
exactly the trap the character in the book is in. Reload the page to start
over with a fresh 1000 credits (nothing is saved).

The timer you set with **T** counts down in *local* time, so if you're
stuck on the free tier, a "wake me in 2 hours" timer could take weeks of
real time to go off.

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
