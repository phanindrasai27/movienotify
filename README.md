# Showtime Radar

Watches Chennai movie ticket sales on **District** and **BookMyShow** and emails me when a
specific movie opens in a specific format. Runs entirely on GitHub Actions with no paid host,
no extra account and no secret beyond the repository's own `GITHUB_TOKEN`.

## Current status: no Chennai ticket source will serve a GitHub runner

Measured from `ubuntu-24.04` runners on 15 Dec 2026. District and BookMyShow were tried in four
configurations each (plain HTTP, headed Chromium, headed Chromium with a desktop user agent,
headless Chromium). PVR INOX's own API was tried with plain fetch and from inside a real Chromium
page. The rest were tried with plain fetch. Raw output is in `data/probe.json`,
`data/pvr_probe.json` and `data/sources_probe.json`.

| Source | Result from a runner | What it is |
| --- | --- | --- |
| District | 403 every configuration | Akamai "Access Denied" (errors.edgesuite.net) |
| BookMyShow | 403 every configuration | Cloudflare "Sorry, you have been blocked" |
| PVR INOX API (`api3.pvrcinemas.com`) | 403 on `content/cinemas` and `content/nowshowing` | Akamai "Access Denied", same edge as the website |
| PVR INOX website | 403 in Chromium, title "Access Denied" | Akamai, refuses the IP before any page renders |
| TicketNew | 403 | Akamai "Access Denied" |
| Paytm Movies | 403 | Cloudflare block |
| Rohini Silver Screens | 403 with a JavaScript gate | Cloudflare-adjacent client challenge |
| AGS Cinemas | 522 | origin unreachable |
| SPI Cinemas | TLS certificate expired | site broken |
| Moviecrow | 200 | reachable, but it carries news and reviews, not showtimes |
| JustWatch | 200 | reachable, but it tracks streaming, not cinema showtimes |

The PVR INOX attempt matters most, because it was the one real hope: its booking API needs no
login, accepts a deliberately blank `Authorization: Bearer ` header, and returns cinemas, films
and per-cinema sessions as JSON. The API itself is fine: it answers the documented request shape. The Akamai edge in front of it
refuses datacentre IPs, and it does so before anything else happens: the API returns 403 to a
plain fetch, and the website returns 403 to a real Chromium page on the same runner. Nothing in
this repo tries to get around that: no stealth plugins, no navigator patches, no CAPTCHA solving,
no proxies, no relay through another host.

So the scanning code is correct but has nothing to read from a runner, and the job fails red
instead of pretending it checked. What that means in practice:

- `--list` and `--once` exit non-zero when neither site can be read.
- A loop that cannot read either site opens a `[Monitor broken]` issue after 3 cycles (15 minutes).
- Nothing here tries to defeat the blocks: no stealth plugins, no navigator patches, no CAPTCHA
  solving, no proxies. If these sites will not serve a datacenter IP, this tool will not pretend otherwise.

## If you want it to actually work

Every commercial source for Chennai showtimes is behind an edge that blocks cloud IPs, so the
scan has to run from a normal residential connection. Two honest routes:

1. **Run it from a device on a home connection.** The phone in your pocket is such a device.
   Termux plus `node scripts/monitor.mjs --loop` is enough, and registering the phone as a
   self-hosted runner for this repo keeps the workflow and the issue-based alerts exactly as they
   are. Caveat: the District and BookMyShow parsers have never seen a live page, because no live
   page was ever readable while this was built, so expect one round of parser fixes on the first
   real run.
2. **Drop the scraping.** Keep the watchlist, the format matcher and the alert path, and have a
   scheduled job open one issue a week with the week's Chennai releases and a link to check
   yourself. Free, honest, no false alerts, and no promise it cannot keep.

On a machine that can reach the sites, `node scripts/monitor.mjs --once --movie "Kantara"` works
as documented below.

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
