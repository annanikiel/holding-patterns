# Holding Patterns

A small web app that works out the headings and times to fly in a holding
pattern, corrected for wind, plus which entry to use.

Live site (once GitHub Pages is enabled): https://annanikiel.github.io/holding-patterns/

## Using it

The app has two screens.

**Plan** (on the ground)
- Check the hold's details, IAS (default 100 kt), Magnetic/True and the method.
- Tap **Refresh forecast** while you have signal. The Met Office forecast at
  2000 ft (or the hold's `altitudeFt`) is saved on the device for the next
  two days, and the app always uses the hour nearest now.
- Compare the rule of thumb with the exact solution.

**Fly** (in the air; keeps the screen on)
- Pick the hold and type the **heading you're flying now**.
- The wind bar shows the wind in use. Switch to **Entered** to type in a wind
  from ATC or ATIS.
- Read the big figures: outbound heading, outbound time, inbound heading and
  entry (direct, teardrop or parallel), with the no-wind values underneath.
  The diagram (north up) shows the hold and the entry as a dashed line.
- **Timer:** tap **Start** abeam the fix or at wings level (whichever is
  later). It counts up and shows the time left to the outbound time, then
  flashes **TURN INBOUND** and vibrates (on phones that support it). Tap
  **Stop** to freeze it, **Reset** to clear. It keeps time even if the screen
  locks or the page reloads.

**Offline:** once the site has been opened once (ideally added to your home
screen), it works with no signal, using the last saved forecast. If the saved
forecast doesn't cover the current time, it tells you to enter the wind.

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
