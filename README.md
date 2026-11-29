# Holding Patterns

A small offline web app that works out wind-corrected headings and outbound
times for holding patterns you enter (e.g. *WTN NDB, 255° inbound, right
turns, 1 minute legs*).

Open `index.html` in any browser. There is no build step and nothing to install.

## What it does

- **Patterns.** You save each hold with its reference point, inbound course,
  turn direction and inbound leg time. Patterns are kept in the browser's
  local storage, and Export/Import moves them as JSON between devices.
- **Conditions.** You enter TAS and wind, and the wind can be magnetic or true
  (if true, also enter the variation). There is an optional IAS-to-TAS helper
  (+2% per 1000 ft) and a 25° bank limit on rate-1 turns.
- **Results for the selected hold.**
  - Inbound heading, outbound heading and outbound time, each next to its no-wind value.
  - Where to start the outbound timing: abeam the fix, or wings level, whichever is later.
  - A diagram of the wind-drifted ground track over the no-wind pattern.
  - A comparison with the rules of thumb (2× or 3× drift outbound, 1 s per kt of wind for timing).
  - The entry procedure (direct, parallel or offset) for a given arrival heading.

## How the exact solution works

`hold-math.js` flies the pattern in the moving air mass with constant-rate
turns, which drift with the wind. It then solves, by Newton iteration, for the
outbound heading and time that roll the aircraft out of the inbound turn
established on the inbound course, exactly one inbound leg time from the fix.

## Tests

```
node test/hold-math.test.js
```

A training and planning aid, not a substitute for published procedures.

## Deploying to GitHub Pages

The workflow in `.github/workflows/pages.yml` runs the tests, builds the site
with `scripts/build-site.sh` and publishes it to GitHub Pages. It runs on every
push to `main`, and you can also start it by hand from the Actions tab.

One-time setup: in the repository on GitHub, go to **Settings → Pages** and set
**Source** to **GitHub Actions**. The site will then be at
`https://<owner>.github.io/<repo>/`.

To check the build locally, run `./scripts/build-site.sh` and open `_site/index.html`.
