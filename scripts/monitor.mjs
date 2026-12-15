#!/usr/bin/env node
/**
 * Showtime Radar monitor.
 *
 *   node scripts/monitor.mjs --once [--movie "Dune"] [--format IMAX] [--no-notify]
 *   node scripts/monitor.mjs --loop --max-minutes 335
 *
 * One cycle = scan both sites, check every active watch, open a GitHub issue for
 * each new match, and persist state. The loop repeats that every pollSeconds
 * inside a single GitHub Actions job, so polling really is every five minutes.
 */
import fs from 'node:fs/promises';
import { readJson, writeJson, log, warn, sleep, istLabel, uniq, titleMatches } from './lib/util.mjs';
import { fetchDistrictListing, fetchDistrictMovie } from './lib/district.mjs';
import { fetchBmsListing, fetchBmsMovieSignals } from './lib/bookmyshow.mjs';
import { evaluateWatch } from './lib/match.mjs';
import { createIssue } from './lib/notify.mjs';
import { closeBrowser } from './lib/browser.mjs';
import {
  acquireLease,
  commitState,
  loadState,
  releaseLease,
  saveState,
  touchLease,
} from './lib/state.mjs';

function parseArgs(argv) {
  const out = {
    loop: false,
    once: false,
    maxMinutes: 335,
    movie: null,
    formats: [],
    notify: true,
    list: false,
    testAlert: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--loop') out.loop = true;
    else if (a === '--once') out.once = true;
    else if (a === '--max-minutes') out.maxMinutes = Number(argv[i + 1]);
    else if (a === '--movie') out.movie = argv[i + 1];
    else if (a === '--format') out.formats.push(argv[i + 1]);
    else if (a === '--no-notify') out.notify = false;
    else if (a === '--list') out.list = true;
    else if (a === '--test-alert') out.testAlert = true;
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

async function loadConfig() {
  const cfg = await readJson('config.json', null);
  if (!cfg || typeof cfg !== 'object') throw new Error('config.json missing or not valid JSON');
  if (!cfg.city) throw new Error('config.json: "city" is required');
  cfg.citySlug = cfg.citySlug || String(cfg.city).toLowerCase();
  cfg.districtSlug = cfg.districtSlug || cfg.citySlug;
  cfg.pollSeconds = Number(cfg.pollSeconds) > 0 ? Number(cfg.pollSeconds) : 300;
  cfg.minMoviesPerScan = Number(cfg.minMoviesPerScan) > 0 ? Number(cfg.minMoviesPerScan) : 5;
  cfg.consecutiveFailureLimit =
    Number(cfg.consecutiveFailureLimit) > 0 ? Number(cfg.consecutiveFailureLimit) : 3;
  cfg.watches = Array.isArray(cfg.watches) ? cfg.watches : [];
  cfg.platforms = { district: true, bookmyshow: true, ...(cfg.platforms || {}) };
  return cfg;
}

function activeWatches(cfg, args) {
  if (args.movie) {
    return [
      {
        id: `cli-${String(args.movie).toLowerCase().replace(/\s+/g, '-')}`,
        movie: args.movie,
        formats: args.formats,
        active: true,
        source: 'cli',
      },
    ];
  }
  return cfg.watches.filter((w) => w && w.movie && w.active !== false);
}

export function validateScan(scan, minMovies) {
  const count = (scan.movies || []).length;
  if (!scan.ok) return { valid: false, reason: scan.error || 'scan failed' };
  if (count < minMovies) {
    return {
      valid: false,
      reason: `only ${count} movies parsed, expected at least ${minMovies} (page blocked or layout changed)`,
    };
  }
  return { valid: true };
}

function alertBody(cfg, watch, movie, result) {
  const lines = [];
  lines.push(`**Watch:** ${watch.label || watch.movie}${watch.formats?.length ? ` · ${watch.formats.join(', ')}` : ''}`);
  lines.push(`**Movie:** ${result.title}`);
  lines.push(`**Where:** ${cfg.city} · ${movie.platform === 'bookmyshow' ? 'BookMyShow' : 'District'}`);
  if (result.showDates.length) lines.push(`**Dates open:** ${result.showDates.slice(0, 6).join(', ')}`);
  if (result.sessions.length) {
    const cinemas = uniq(result.sessions.map((s) => s.cinema)).slice(0, 6);
    const times = uniq(result.sessions.map((s) => `${s.date} ${s.time}`.trim())).slice(0, 8);
    const formats = uniq(result.sessions.flatMap((s) => s.formats || []));
    if (formats.length) lines.push(`**Formats:** ${formats.join(', ')}`);
    if (cinemas.length) lines.push(`**Cinemas:** ${cinemas.join(' · ')}`);
    if (times.length) lines.push(`**Showtimes:** ${times.join(' · ')}`);
  }
  if (typeof result.minPrice === 'number') lines.push(`**From:** ₹${result.minPrice}`);
  for (const c of result.caveats || []) lines.push(`> ${c}`);
  lines.push('');
  lines.push(`[Book on ${movie.platform === 'bookmyshow' ? 'BookMyShow' : 'District'}](${movie.url})`);
  lines.push('');
  lines.push(`_Checked ${istLabel()} by Showtime Radar._`);
  return lines.join('\n');
}

async function notifyOnce(state, cfg, key, { title, body, cooldownHours = 0, args }) {
  const prev = state.notified[key];
  if (prev) {
    const ageH = (Date.now() - Date.parse(prev.at)) / 3600000;
    if (cooldownHours === 0 || ageH < cooldownHours) return { skipped: true };
  }
  if (!args.notify) {
    log(`[dry-run] would open issue: ${title}`);
    return { dryRun: true };
  }
  const issue = await createIssue({ title, body, mention: cfg.notify?.mention });
  if (issue.ok) {
    state.notified[key] = { at: new Date().toISOString(), issue: issue.number, url: issue.url };
    log(`[notify] opened issue #${issue.number}: ${title}`);
  } else {
    warn(`[notify] failed: ${issue.error}`);
  }
  return issue;
}

/** Diagnostic: what do the sites actually return right now? No notifications, no state. */
export async function runList(cfg) {
  const jobs = [];
  if (cfg.platforms.district) jobs.push(['district', fetchDistrictListing({ city: cfg.city, citySlug: cfg.districtSlug })]);
  if (cfg.platforms.bookmyshow) jobs.push(['bookmyshow', fetchBmsListing({ city: cfg.city, citySlug: cfg.citySlug })]);
  const settled = await Promise.allSettled(jobs.map(([, p]) => p));
  let anyValid = false;
  settled.forEach((r, idx) => {
    const name = jobs[idx][0];
    const scan = r.status === 'fulfilled' ? r.value : { ok: false, error: String(r.reason), movies: [] };
    const verdict = validateScan(scan, cfg.minMoviesPerScan);
    if (verdict.valid) anyValid = true;
    console.log(`\n=== ${name}: ${verdict.valid ? 'LIVE' : 'FAILED'} (${scan.method || '-'}) ${verdict.valid ? '' : scan.error || verdict.reason}`);
    for (const m of (scan.movies || []).slice(0, 40)) {
      console.log(`  ${m.status.padEnd(12)} ${m.id.padEnd(12)} ${m.title}${m.formats?.length ? ` [${m.formats.join(', ')}]` : ''}`);
    }
    if (scan.attempts) console.log(`  attempts: ${JSON.stringify(scan.attempts)}`);
  });
  await closeBrowser();
  return { ok: anyValid };
}

export async function runCycle(cfg, watches, state, args) {
  const startedAt = new Date().toISOString();
  const scans = {};

  const jobs = [];
  if (cfg.platforms.district) jobs.push(['district', fetchDistrictListing({ city: cfg.city, citySlug: cfg.districtSlug })]);
  if (cfg.platforms.bookmyshow) jobs.push(['bookmyshow', fetchBmsListing({ city: cfg.city, citySlug: cfg.citySlug })]);

  const settled = await Promise.allSettled(jobs.map(([, p]) => p));
  settled.forEach((r, idx) => {
    const name = jobs[idx][0];
    scans[name] =
      r.status === 'fulfilled' ? r.value : { ok: false, error: String(r.reason), movies: [], platform: name };
  });

  const scanReport = [];
  for (const [name, scan] of Object.entries(scans)) {
    const verdict = validateScan(scan, cfg.minMoviesPerScan);
    scan.valid = verdict.valid;
    if (!verdict.valid) scan.error = scan.error || verdict.reason;
    scanReport.push({
      platform: name,
      ok: Boolean(scan.ok),
      valid: verdict.valid,
      movies: (scan.movies || []).length,
      method: scan.method || '-',
      error: verdict.valid ? null : scan.error,
    });
    if (verdict.valid) {
      const bucket = `${cfg.city}::${name}`;
      const prev = state.movies[bucket] || {};
      const next = {};
      for (const m of scan.movies) {
        next[m.id] = {
          title: m.title,
          status: m.status,
          url: m.url,
          firstSeenAt: prev[m.id]?.firstSeenAt || startedAt,
          lastSeenAt: startedAt,
        };
      }
      state.movies[bucket] = next;
    }
  }

  // City-wide "something just opened" mode, off unless explicitly enabled.
  const cityAlerts = [];
  if (cfg.alertOnAnyNewOpening) {
    for (const [name, scan] of Object.entries(scans)) {
      if (!scan.valid) continue;
      const bucket = `${cfg.city}::${name}`;
      const prev = state.movies[bucket] || {};
      for (const m of scan.movies) {
        if (m.status !== 'TICKETS_OPEN') continue;
        if (prev[m.id] && prev[m.id].status === 'COMING_SOON') cityAlerts.push({ platform: name, movie: m });
      }
    }
  }

  const detailCache = new Map();
  const getDetail = (movie) => {
    const key = `${movie.platform}::${movie.id}`;
    if (!detailCache.has(key)) {
      detailCache.set(
        key,
        movie.platform === 'district' ? fetchDistrictMovie(movie.url) : fetchBmsMovieSignals(movie.url)
      );
    }
    return detailCache.get(key);
  };

  const matches = [];
  const detailFailures = [];

  for (const watch of watches) {
    const candidates = [];
    for (const [name, scan] of Object.entries(scans)) {
      if (!scan.valid) continue;
      if (watch.platforms && !watch.platforms.includes(name)) continue;
      for (const m of scan.movies) {
        if (m.status !== 'TICKETS_OPEN') continue;
        if (!titleMatches(watch.movie, m.title)) continue;
        candidates.push(m);
      }
    }
    if (!candidates.length) {
      log(`[watch ${watch.id}] no open listing matches "${watch.movie}" right now`);
      continue;
    }

    for (const movie of candidates) {
      const detail = await getDetail(movie);
      if (!detail.ok) {
        detailFailures.push({ watch: watch.id, movie: movie.title, platform: movie.platform, error: detail.error });
        warn(`[watch ${watch.id}] could not read ${movie.platform} detail for ${movie.title}: ${detail.error}`);
        continue;
      }
      const evidence = {
        platform: movie.platform,
        city: cfg.city,
        title: detail.title || movie.title,
        url: movie.url,
        ticketsOpen: Boolean(detail.ticketsOpen),
        sessions: detail.sessions || [],
        movieFormats: uniq([...(detail.movieFormats || []), ...(movie.formats || [])]),
        pageSignals: detail.pageSignals,
        showDates: detail.showDates || [],
      };
      const result = evaluateWatch(watch, evidence);
      log(
        `[watch ${watch.id}] ${movie.title} @ ${movie.platform}: ${result.matched ? 'MATCH' : 'no match'} (${result.reasons.join('; ')})`
      );
      if (!result.matched) continue;
      const dateSig = result.showDates.length ? result.showDates.join(',') : 'nodates';
      matches.push({
        watch,
        movie,
        result,
        key: `${result.watchId}::${movie.platform}::${movie.id}::${dateSig}`,
      });
    }
  }

  const sent = [];
  for (const match of matches) {
    const title = `[Tickets] ${match.result.title} — ${match.watch.label || match.watch.movie} in ${cfg.city}`;
    const res = await notifyOnce(state, cfg, match.key, {
      title,
      body: alertBody(cfg, match.watch, match.movie, match.result),
      args,
    });
    if (res?.ok) sent.push({ title, issue: res.number, url: res.url });
  }

  for (const cityAlert of cityAlerts) {
    const key = `anyopening::${cityAlert.platform}::${cityAlert.movie.id}::${startedAt.slice(0, 10)}`;
    const title = `[Tickets] ${cityAlert.movie.title} just opened in ${cfg.city}`;
    const res = await notifyOnce(state, cfg, key, {
      title,
      body: `New booking opened on ${cityAlert.platform === 'bookmyshow' ? 'BookMyShow' : 'District'}.\n\n[Open listing](${cityAlert.movie.url})`,
      args,
    });
    if (res?.ok) sent.push({ title, issue: res.number, url: res.url });
  }

  for (const failure of detailFailures) {
    const key = `detailfail::${failure.watch}::${failure.platform}::${failure.movie}`;
    await notifyOnce(state, cfg, key, {
      title: `[Monitor degraded] cannot read ${failure.platform} showtimes for ${failure.movie}`,
      body: `The watch "${failure.watch}" matched a listing for **${failure.movie}** on ${failure.platform}, but the showtime page could not be read, so the format/time filters could not be checked.\n\nError: \`${failure.error}\``,
      cooldownHours: 12,
      args,
    });
  }

  const anyValid = scanReport.some((s) => s.valid);
  if (anyValid) {
    state.health.lastGoodScanAt = startedAt;
    state.health.consecutiveFailures = 0;
    state.health.lastError = null;
    state.health.brokenAlertAt = null;
  } else {
    state.health.consecutiveFailures = (state.health.consecutiveFailures || 0) + 1;
    state.health.lastError = scanReport.map((s) => `${s.platform}: ${s.error || 'failed'}`).join(' | ');
  }

  let brokenNow = false;
  if (state.health.consecutiveFailures >= cfg.consecutiveFailureLimit) {
    const res = await notifyOnce(state, cfg, 'monitor-broken', {
      title: '[Monitor broken] no movie site could be scanned',
      body: [
        `Both District and BookMyShow failed for ${state.health.consecutiveFailures} cycles in a row.`,
        '',
        '```',
        state.health.lastError || 'unknown error',
        '```',
        '',
        'The run is being marked failed on purpose so this does not look like a quiet success.',
      ].join('\n'),
      cooldownHours: 6,
      args,
    });
    brokenNow = true;
    state.health.brokenAlertAt = new Date().toISOString();
    if (res && !res.ok && !res.skipped) warn('[health] could not open the broken-monitor issue');
  }

  state.lastCycle = {
    startedAt,
    completedAt: new Date().toISOString(),
    scans: scanReport,
    watches: watches.length,
    matches: matches.length,
    alertsSent: sent.length,
    detailFailures: detailFailures.length,
  };

  const exitCode = brokenNow ? 1 : 0;
  return { scanReport, matches, sent, detailFailures, exitCode, anyValid, startedAt };
}

function writeSummary(cfg, report, watches) {
  const lines = [];
  lines.push(`### Showtime Radar cycle ${istLabel(new Date(report.startedAt))}`);
  lines.push('');
  lines.push('| Platform | Live? | Movies parsed | Method | Note |');
  lines.push('| --- | --- | ---: | --- | --- |');
  for (const s of report.scanReport) {
    lines.push(
      `| ${s.platform} | ${s.valid ? 'yes' : 'NO'} | ${s.movies} | ${s.method} | ${(s.error || '').replace(/\|/g, '/')} |`
    );
  }
  lines.push('');
  lines.push(`- Active watches: ${watches.length}`);
  lines.push(`- Matches this cycle: ${report.matches.length}`);
  lines.push(`- Alerts sent: ${report.sent.length}`);
  if (report.detailFailures.length) lines.push(`- Detail read failures: ${report.detailFailures.length}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n').catch(() => {});
  }
  log(lines.join('\n'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'usage: monitor.mjs (--once | --loop) [--max-minutes N] [--movie NAME] [--format FMT] [--no-notify] [--list]'
    );
    return 0;
  }

  const cfg = await loadConfig();

  if (args.testAlert) {
    const issue = await createIssue({
      title: '[TEST] Showtime Radar alert path',
      body: [
        'This is a deliberate test of the alert path, not a ticket alert.',
        '',
        'If this issue reached your inbox, the notification channel works: the monitor opens an issue that mentions you.',
        '',
        `_Sent ${istLabel()}._`,
      ].join('\n'),
      mention: cfg.notify?.mention,
    });
    console.log(issue.ok ? `test alert opened issue #${issue.number}: ${issue.url}` : `test alert FAILED: ${issue.error}`);
    return issue.ok ? 0 : 1;
  }

  if (args.list) {
    console.log(`[env] DISPLAY=${process.env.DISPLAY || 'none'} BROWSER_MODE=${process.env.BROWSER_MODE || 'auto'}`);
    const report = await runList(cfg);
    return report.ok ? 0 : 1;
  }

  const watches = activeWatches(cfg, args);

  if (!watches.length) {
    log('No active watches in config.json. Nothing to scan, nothing to send.');
    return 0;
  }

  const runId = `${process.env.GITHUB_RUN_ID || 'local'}-${process.env.GITHUB_RUN_ATTEMPT || '1'}-${Date.now()}`;
  const { state, previous, takeover } = await acquireLease(runId, { waitMs: args.loop ? 12 * 60000 : 0 });
  if (previous && previous !== runId) log(`[lease] took over from ${previous}${takeover ? ' (stale)' : ''}`);

  const shutdown = async (code) => {
    try {
      releaseLease(state, runId);
      await saveState(state);
      await commitState('chore: state [skip ci]');
      await closeBrowser();
    } catch (err) {
      warn('shutdown error', String(err?.message || err));
    }
    return code;
  };
  process.on('SIGTERM', () => {
    warn('SIGTERM received, flushing state');
    shutdown(0).then((c) => process.exit(c));
  });
  process.on('SIGINT', () => {
    shutdown(0).then((c) => process.exit(c));
  });

  if (!args.loop) {
    log(`Single cycle for ${watches.length} watch(es) in ${cfg.city}`);
    const report = await runCycle(cfg, watches, state, args);
    writeSummary(cfg, report, watches);
    await saveState(state);
    await commitState('chore: state [skip ci]');
    await closeBrowser();
    if (!report.anyValid) {
      // A single scan that could not read either site is a failed run, not a quiet success.
      warn('No platform produced a usable scan: marking this run failed.');
      return 1;
    }
    return report.exitCode;
  }

  const deadline = Date.now() + Math.max(1, args.maxMinutes) * 60000;
  let lastCommit = Date.now();
  let lastExit = 0;
  log(`Loop start: ${watches.length} watch(es) in ${cfg.city}, poll every ${cfg.pollSeconds}s, until ${istLabel(new Date(deadline))}`);

  while (Date.now() < deadline) {
    const cycleStart = Date.now();
    try {
      const report = await runCycle(cfg, watches, state, args);
      writeSummary(cfg, report, watches);
      lastExit = report.exitCode;
      touchLease(state, runId);
      await saveState(state);
      if (report.sent.length > 0) await commitState('chore: state [skip ci]');
    } catch (err) {
      warn('cycle failed', String(err?.stack || err).slice(0, 800));
      lastExit = 1;
    }

    if (Date.now() - lastCommit > 30 * 60000) {
      await commitState('chore: state [skip ci]');
      lastCommit = Date.now();
    }

    const wait = cfg.pollSeconds * 1000 - (Date.now() - cycleStart);
    if (Date.now() + wait >= deadline) break;
    if (wait > 0) await sleep(wait);
  }

  log('Loop finished for this run');
  return shutdown(lastExit);
}

const isDirectRun = Boolean(process.argv[1] && process.argv[1].endsWith('monitor.mjs'));
if (isDirectRun) {
  main()
    .then((code) => process.exit(code))
    .catch(async (err) => {
      console.error('FATAL', err);
      await closeBrowser();
      process.exit(1);
    });
}
