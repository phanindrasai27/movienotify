# Showtime Radar

An experimental Node.js watchlist and alert prototype for people following Chennai cinema releases. Scheduled tracking is paused. The last documented GitHub Actions probes could not read the ticket sources, so this repository is not a working ticket alert service.

## Try the offline example

Use Node.js 22. From a clone:

```sh
npm ci
npm test
```

The tests use local examples to exercise the parsers, format filters and watch matching. A green test checks that logic, not whether a live provider currently serves tickets. You do not need a GitHub token or a browser to run these tests.

## Why live monitoring is paused

The [watch workflow](.github/workflows/watch.yml) is manual-only. GitHub Actions could not read District or BookMyShow in the December 15, 2026 probes. The historical probe outputs are [District and BookMyShow](data/probe.json), [PVR INOX](data/pvr_probe.json) and [other sources](data/sources_probe.json). This is evidence about those past runs, not a current availability claim. There is no automatic booking.

## Watchlist

Edit `config.json`:

```json
{
  "city": "Chennai",
  "pollSeconds": 300,
  "notify": { "mention": "phanindrasai27" },
  "watches": [
    {
      "id": "dune-imax",
      "label": "Dune in IMAX",
      "movie": "Dune",
      "formats": ["IMAX"],
      "timeWindow": ["evening"],
      "theatres": [],
      "maxPrice": 700,
      "platforms": ["district", "bookmyshow"],
      "active": true
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `movie` | Title or part of a title, case-insensitive |
| `formats` | Any of `IMAX`, `4DX`, `MX4D`, `ICE`, `PXL`, `EPIQ`, `SCREENX`, `DOLBY`, `ATMOS`, `ONYX`, `LUXE`, `70MM`, `3D`, `2D` |
| `timeWindow` | `morning` (5-12), `afternoon` (12-16), `evening` (16-20), `night` (20-5) |
| `theatres` | Part of a cinema name or address |
| `maxPrice` | Ceiling in rupees, per seat |
| `platforms` | Which sites to check this watch on |
| `active` | `false` parks a watch without deleting it |

This only changes what the scanner would look for. It does not start a schedule or make a ticket source available.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the test and review steps. See [CHANGELOG.md](CHANGELOG.md) for unreleased changes.
