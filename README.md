# Showtime Radar

Watches Chennai movie ticket sales on **District** and **BookMyShow** and emails me when a
specific movie opens in a specific format. Runs entirely on GitHub Actions with no paid host,
no extra account and no secret beyond the repository's own `GITHUB_TOKEN`.

## Current status: both sites block GitHub Actions

Measured from `ubuntu-24.04` runners on 15 Dec 2026, four configurations each
(plain HTTP, headed Chromium, headed Chromium with a desktop user agent, headless Chromium):

| Site | Result from Actions | Block |
| --- | --- | --- |
| District | 403 for every configuration | Akamai "Access Denied" (errors.edgesuite.net) |
| BookMyShow | 403 for every configuration | Cloudflare "Sorry, you have been blocked" |

So the scanning code is correct but has nothing to read from a runner, and the job now
fails red instead of pretending it checked. What that means in practice:

- `--list` and `--once` exit non-zero when neither site can be read.
- A loop that cannot read either site opens a `[Monitor broken]` issue after 3 cycles (15 minutes).
- Nothing here tries to defeat the blocks: no stealth plugins, no navigator patches, no CAPTCHA
  solving, no proxies. If these sites will not serve a datacenter IP, this tool will not pretend otherwise.

To actually get data, the scan has to run from a normal residential connection. On a machine
that can reach the sites, `node scripts/monitor.mjs --once --movie "Kantara"` works as documented below.

## How it runs

- `.github/workflows/watch.yml` starts a job on a `0 */5 * * *` cron.
- That job runs `scripts/monitor.mjs --loop`, which scans every 5 minutes for up to 5h35m.
- The next cron run is already queued when the loop ends, so polling continues without a gap.
- A concurrency group plus a lease in `data/state.json` mean two loops never run at once.
- **No active watches means no work**: the job exits in a few seconds and sends nothing.

## Alerts

A match opens a GitHub issue that `@mentions` the owner, which GitHub emails. The issue holds the
movie, the format, the cinemas, the showtimes, the price and the booking link. Each distinct match
(watch + site + movie + open dates) alerts once; a newly added show date alerts again.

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

Add or remove a watch, commit, done. Nothing else to configure.

## Manual checks

Actions -> **Watch movie tickets** -> *Run workflow*:

- `mode: once` scans once and exits.
- `movie: Kantara` checks one title immediately, ignoring the watchlist.
- `notify: false` is a dry run: it logs what it would alert and opens no issue.

## Failure is loud

- A scan that returns fewer than `minMoviesPerScan` movies counts as a failure, never as "nothing found".
- Cached data is never treated as a live scan.
- If every site fails for `consecutiveFailureLimit` cycles, the job opens a `[Monitor broken]` issue and exits red.
- `data/state.json` is committed back after each cycle that matters, so deduplication survives runs.

## Local use

```
npm ci
npx playwright install chromium
node scripts/monitor.mjs --once --movie "Kantara" --no-notify
node scripts/selftest.mjs
```
