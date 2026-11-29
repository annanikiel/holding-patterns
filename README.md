# Holding Patterns

A small web app that works out the headings and times to fly in a holding
pattern, corrected for wind, plus which entry to use.

Live site (once GitHub Pages is enabled): https://annanikiel.github.io/holding-patterns/

## Using it

1. Pick a hold from the dropdown (the list comes from `patterns.json`).
2. Enter the **heading you're flying** towards the fix. The app picks the entry
   (direct, teardrop or parallel) and draws it as a dashed line.
3. Enter your **IAS** (default 100 kt). TAS is worked out at the hold altitude
   with +2% per 1000 ft.
4. Choose where the wind comes from:
   - **Forecast** (default): the UK Met Office model via Open-Meteo for the
     selected hold's position, interpolated to 2000 ft (or the hold's
     `altitudeFt`), for the hour nearest now.
   - **Entered**: wind direction and speed typed in by hand.
5. Use the **Magnetic / True** switch to choose how wind directions are shown
   and how an entered wind is read. Forecasts are true; the hold's
   `variation` is used to convert them.

The top row shows the inbound heading, outbound heading, outbound time and entry,
with the no-wind values in smaller type underneath.

**Method**
- **Rule of thumb** (default): inbound heading corrected for drift; outbound
  heading with 3× the inbound drift; outbound time = leg time + 1 s per kt of
  headwind on the outbound leg (− 1 s per kt of tailwind).
- **Exact**: flies the turns in the moving air mass and solves for the outbound
  heading and time that roll you out on the inbound course exactly one leg time
  from the fix.

The table under the diagram compares the two methods and shows where the rule of
thumb actually leaves you.

## Adding holding patterns

Edit `patterns.json`:

```json
{
  "patterns": [
    {
      "name": "WTN NDB",
      "lat": 53.745,
      "lon": -2.883,
      "inboundCourse": 255,
      "turn": "R",
      "legMinutes": 1,
      "altitudeFt": 2000,
      "variation": -1,
      "note": "Free text shown under the hold"
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Reference point, shown in the dropdown |
| `inboundCourse` | yes | Inbound course, °M |
| `turn` | yes | `"R"` or `"L"` |
| `legMinutes` | no | Inbound leg time, default 1 |
| `lat`, `lon` | for forecast | Position of the fix, decimal degrees (west is negative) |
| `altitudeFt` | no | Hold altitude for the forecast wind and TAS, default 2000 |
| `variation` | no | Magnetic variation, east positive, west negative (e.g. `-1` for 1°W). Assumed 0 if missing |
| `note` | no | Any text |

The entry in the repo is an example only. Replace it with your own holds.

## Running locally

Browsers won't load `patterns.json` from a file opened directly, so serve the folder:

```
scripts/serve.sh
```

Then open http://localhost:8000/.

## Tests

```
node test/hold-math.test.js
```

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests, builds the site with
`scripts/build-site.sh` and publishes it on every push to `main`. One-time setup:
in **Settings → Pages**, set **Source** to **GitHub Actions**.

Forecast data: UK Met Office via [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
A training and planning aid, not a substitute for published procedures or an
official forecast.
