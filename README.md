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

## Visuals

The sky (gradient, procedural clouds, sun) is drawn once into a cube map
and used as the glass's reflection, instead of the usual blurred/
pre-filtered environment map — since the surface is meant to read as a
near-perfect mirror, a sharp, one-time "real" reflection looks better
than a softened approximation, and costs nothing extra per frame since
the sky never changes. The window mullions carry a normal map so they
catch specular light as a beveled frame, not just a flat dark line.
Bloom post-processing gives the sun and the hottest specular glints an
actual glow.

Behind you (the "down toward the street" direction) is a soft, textured
cloud bank, always just out of reach — rather than the endless glass
corridor just fading to a flat fog color, it visibly runs into cloud
cover a few hundred meters back, where the ground theoretically is.

## Controls

- **Mouse** — look around (click once to lock the pointer)
- **WASD** — walk, relative to where you're looking (switches to manual mode)
- **Space** — let go and drift back into autopilot, climbing steadily "toward the sky"
- **T** — open a timer (wake yourself after some real/local duration)
- **Gear icon** (bottom right) — the only persistent UI; expand it for mode,
  credits, the local-time rate slider, the local clock, and the real clock

## The credit system

Local time — how you walk, what you experience — never speeds up, slows
down, or crawls. It just mirrors the actual time you spend here, always.
That part is free and constant.

What costs credits is **staying close to the outside world's clock**.
Each rate option is the fraction of real, outside time you actually keep
pace with — and keeping that fraction close to 1 (real time, nobody out
there waiting on you) is the expensive one. Letting it slip — the outside
world racing away from you — is cheap, even free, because you're the one
losing touch with it. You start with **1000 credits**:

| rate | outside clock speed | cost |
|---|---|---|
| real time | 1x (no dilation) | 1 credit/s |
| 1/2 | 2x | 0.5 credits/s |
| 1/3 | 3x | 0.33 credits/s |
| 1/10 | 10x | 0.1 credits/s |
| 1/100 | 100x | 0.01 credits/s |
| 1/1000 | 1000x | 0.001 credits/s |
| priority | somewhere between 5000x and 1,000,000x, re-rolled every second | free |

So at "1/1000", every real second you spend on the glass, the outside
world's clock jumps forward 1000 seconds — your friend waits, and the
world moves on, while you barely notice any time pass at all. The bottom
tier doesn't show you a rate — it's labeled "priority" (it is not), and
its real dilation is an unannounced, unpredictable number between 5000x
and 1,000,000x, picked fresh every second. You start there, same as the
character in the book defaulting to whatever's cheapest, and running out
of credits drops you right back to it — not throttled or slowed down,
just set adrift from the outside world for nothing. Reload the page to
start over with a fresh 1000 credits (nothing is saved).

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
