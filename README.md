# Showtime Radar — BookMyShow & District Ticket Monitor

Automated movie ticket opening detector for **BookMyShow** and **District** powered by **GitHub Actions continuous cron jobs** (every 5 minutes) with **zero-secret email alerts** via GitHub Issues.

## How It Works (Zero Secrets Needed)

1. **District (Live SSR)**: Parses District's server-rendered `__NEXT_DATA__` payload directly over HTTP for all 8 cities — extracting live open movies, upcoming titles, show dates, cinemas, showtimes, seat availability, and INR ticket prices.
2. **BookMyShow (Playwright Chromium in GitHub Actions)**: Uses cached headless Chromium in `.github/workflows/check_tickets.yml` and `.github/workflows/update_metadata.yml` to bypass Cloudflare bot challenges cleanly on GitHub runners.
3. **Instant Email Alerts with Zero Keys**: When tickets open, the cron job uses GitHub's built-in `GITHUB_TOKEN` to open an Issue in your repo and `@mention` your GitHub username. GitHub automatically sends an email straight to your inbox with the direct booking link.
4. **Zero-Spam Deduplication**: Persists seen ticket states in `data/ticket_state.json` and auto-commits changes with `[skip ci]` so you are only alerted once when bookings open.

## Setup on GitHub (2 Clicks)

1. On your GitHub repository page, click **Watch** (top-right) → **All Activity** so GitHub emails you immediately for every new ticket issue.
2. Go to **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.
