import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchDistrictCity,
  fetchBookMyShowCity,
  evaluateAlert,
  normalizeCity,
} from './scrapers.mjs';
import { sendTicketNotification } from './notifier.mjs';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'config.json');
const ALERTS_PATH = path.join(ROOT, 'alerts.json');
const CITIES_PATH = path.join(ROOT, 'data', 'cities.json');
const STATE_PATH = path.join(ROOT, 'data', 'ticket_state.json');

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function runMonitorCycle(options = {}) {
  const startedAt = new Date().toISOString();
  const [config, alerts, cities, state] = await Promise.all([
    readJsonSafe(CONFIG_PATH, {
      watchAllNewOpenings: true,
      watchedCities: ['Chennai', 'Hyderabad', 'Bengaluru'],
      platforms: { district: true, bookmyshow: true },
    }),
    readJsonSafe(ALERTS_PATH, []),
    readJsonSafe(CITIES_PATH, []),
    readJsonSafe(STATE_PATH, {
      lastRunAt: null,
      seenMovies: {},
      alertNotified: {},
      recentEvents: [],
    }),
  ]);

  const usePlaywright =
    options.usePlaywright ?? process.env.USE_PLAYWRIGHT_BMS === 'true';
  const dryRun = Boolean(options.dryRun);
  const overrideCity = options.city || process.env.MONITOR_CITY || '';

  // Determine unique set of cities to scan
  const cityNamesSet = new Set();
  if (overrideCity) {
    cityNamesSet.add(overrideCity);
  } else {
    for (const c of config.watchedCities || []) cityNamesSet.add(c);
    for (const a of alerts) {
      if (a.city) cityNamesSet.add(a.city);
    }
  }
  if (cityNamesSet.size === 0 && cities[0]) {
    cityNamesSet.add(cities[0].name);
  }

  const cityScansByKey = new Map();
  const scanSummary = [];
  const newlyOpenedEvents = [];
  const alertMatchEvents = [];

  for (const cityName of cityNamesSet) {
    const cityObj = normalizeCity(cityName, cities);

    // 1. District scan (fast SSR HTTP)
    if (config.platforms?.district !== false) {
      const dScan = await fetchDistrictCity(cityObj);
      cityScansByKey.set(`${cityObj.name}::district`, dScan);
      scanSummary.push({
        city: cityObj.name,
        platform: 'district',
        ok: dScan.ok,
        liveStatus: dScan.liveStatus,
        openCount: dScan.openCount || 0,
        upcomingCount: dScan.upcomingCount || 0,
      });
    }

    // 2. BookMyShow scan (Playwright in GitHub Actions / HTTP+cache fallback locally)
    if (config.platforms?.bookmyshow !== false) {
      const bScan = await fetchBookMyShowCity(cityObj, { usePlaywright });
      cityScansByKey.set(`${cityObj.name}::bookmyshow`, bScan);
      scanSummary.push({
        city: cityObj.name,
        platform: 'bookmyshow',
        ok: bScan.ok,
        liveStatus: bScan.liveStatus,
        openCount: bScan.openCount || 0,
        upcomingCount: bScan.upcomingCount || 0,
      });
    }
  }

  // 3. Detect newly opened tickets across watched cities (city-wide radar)
  const watchedSet = new Set(config.watchedCities || []);
  for (const [key, scan] of cityScansByKey.entries()) {
    if (!scan.ok) continue;
    // Only diff against live scrapes so cached snapshots don't trigger stale alerts
    const isLive = scan.liveStatus === 'live' || scan.liveStatus.startsWith('live_');
    if (!isLive) continue;

    const bucketKey = key; // e.g. "Chennai::district"
    const previouslySeen = state.seenMovies[bucketKey] || {};
    const isFirstBootstrap = Object.keys(previouslySeen).length === 0;
    const nextSeen = { ...previouslySeen };

    for (const movie of scan.movies) {
      const prevStatus = previouslySeen[movie.id]?.status;
      const isNowOpen = movie.status === 'TICKETS_OPEN';

      nextSeen[movie.id] = {
        title: movie.title,
        status: movie.status,
        url: movie.url,
        lastSeenAt: startedAt,
      };

      const transitionedToOpen =
        isNowOpen &&
        !isFirstBootstrap &&
        (!prevStatus || prevStatus === 'COMING_SOON');

      if (
        transitionedToOpen &&
        config.watchAllNewOpenings !== false &&
        (watchedSet.has(scan.city) || Boolean(overrideCity))
      ) {
        const event = {
          id: `${bucketKey}::${movie.id}::${Date.now()}`,
          type: 'NEW_OPENING',
          platform: scan.platform,
          city: scan.city,
          title: movie.title,
          url: movie.url,
          formats: movie.formats || [],
          languages: movie.languages || [],
          detectedAt: startedAt,
          delivery: [],
        };

        if (!dryRun) {
          const notifyRes = await sendTicketNotification(
            {
              title: `Tickets Open: ${movie.title} (${scan.city})`,
              body: `New booking opened on ${scan.platform === 'bookmyshow' ? 'BookMyShow' : 'District'}${movie.formats?.length ? ` · ${movie.formats.join(', ')}` : ''}${movie.languages?.length ? ` · ${movie.languages.join(', ')}` : ''}`,
              url: movie.url,
              platform: scan.platform,
              city: scan.city,
            },
            config
          );
          event.delivery = [notifyRes];
        }
        newlyOpenedEvents.push(event);
      }
    }

    state.seenMovies[bucketKey] = nextSeen;
  }

  // 4. Evaluate specific watchlist alerts from alerts.json
  for (const alert of alerts) {
    if (alert.paused) continue;
    const matches = await evaluateAlert(alert, cityScansByKey, { usePlaywright });

    for (const match of matches) {
      const fingerprint = `${alert.id || alert.name}::${match.platform}::${match.city}::${match.showDates.join(',')}`;
      const alreadyNotified = Boolean(state.alertNotified[fingerprint]);

      if (!alreadyNotified || options.forceNotify) {
        const lines = [
          `Watchlist match on ${match.platform === 'bookmyshow' ? 'BookMyShow' : 'District'} in ${match.city}.`,
        ];
        if (match.showDates?.length) {
          lines.push(`Dates open: ${match.showDates.slice(0, 4).join(', ')}`);
        }
        if (match.sampleCinemas?.length) {
          lines.push(`Theatres: ${match.sampleCinemas.join(', ')}`);
        }
        if (match.sampleTimes?.length) {
          lines.push(`Showtimes: ${match.sampleTimes.join(', ')}`);
        }
        if (match.minPrice) {
          lines.push(`Starting from ₹${match.minPrice}`);
        }

        const event = {
          id: `${fingerprint}::${Date.now()}`,
          type: 'ALERT_MATCH',
          alertName: alert.name,
          platform: match.platform,
          city: match.city,
          title: match.title,
          url: match.url,
          showDates: match.showDates,
          sampleCinemas: match.sampleCinemas,
          sampleTimes: match.sampleTimes,
          detectedAt: startedAt,
          delivery: [],
        };

        if (!dryRun) {
          const notifyRes = await sendTicketNotification(
            {
              title: `Alert Matched: ${match.title} (${match.city})`,
              body: lines.join('\n'),
              url: match.url,
              platform: match.platform,
              city: match.city,
            },
            config
          );
          event.delivery = [notifyRes];
          state.alertNotified[fingerprint] = startedAt;
        }
        alertMatchEvents.push(event);
      }
    }
  }

  // 5. Persist updated deduplication state
  state.lastRunAt = startedAt;
  const newEvents = [...alertMatchEvents, ...newlyOpenedEvents];
  state.recentEvents = [...newEvents, ...(state.recentEvents || [])].slice(0, 50);

  if (!dryRun) {
    await fs.mkdir(path.dirname(STATE_PATH), { recursive: true });
    await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf-8');
  }

  const report = {
    startedAt,
    completedAt: new Date().toISOString(),
    scanSummary,
    newlyOpenedCount: newlyOpenedEvents.length,
    alertMatchCount: alertMatchEvents.length,
    newlyOpenedEvents,
    alertMatchEvents,
  };

  return report;
}

// CLI entry point for GitHub Actions cron job
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  runMonitorCycle()
    .then(async (report) => {
      console.log('=== Showtime Radar Monitor Run ===');
      console.log(JSON.stringify(report.scanSummary, null, 2));
      console.log(
        `Newly opened movies detected: ${report.newlyOpenedCount} | Watchlist alerts triggered: ${report.alertMatchCount}`
      );

      // Write GitHub Actions Step Summary if running in CI
      if (process.env.GITHUB_STEP_SUMMARY) {
        const lines = [
          `## Showtime Radar — Cron Check Summary`,
          `**Run time (UTC):** ${report.completedAt}`,
          '',
          '| City | Platform | Status | Tickets Open | Coming Soon |',
          '| --- | --- | --- | ---: | ---: |',
          ...report.scanSummary.map(
            (s) =>
              `| ${s.city} | ${s.platform === 'bookmyshow' ? 'BookMyShow' : 'District'} | ${s.liveStatus} | ${s.openCount} | ${s.upcomingCount} |`
          ),
          '',
          `- **Newly Opened Tickets Detected:** ${report.newlyOpenedCount}`,
          `- **Watchlist Alerts Triggered:** ${report.alertMatchCount}`,
        ];
        await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
      }
    })
    .catch((err) => {
      console.error('Monitor run failed:', err);
      process.exit(1);
    });
}
