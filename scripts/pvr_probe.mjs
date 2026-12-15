#!/usr/bin/env node
/**
 * Probe: does PVR INOX's public web API answer a GitHub Actions runner?
 *
 * District (Akamai) and BookMyShow (Cloudflare) both refuse runner traffic.
 * PVR INOX serves its own site from api3.pvrcinemas.com with a deliberately
 * blank bearer token and no login, so the open question is not the API design
 * but whether the Akamai edge in front of it blocks datacentre IPs.
 *
 * Three checks, all honest about what came back:
 *   1. plain Node fetch to the cinemas endpoint for Chennai
 *   2. plain Node fetch to the nowshowing endpoint
 *   3. headless Chromium loading the real site, then calling the API from
 *      inside that page (a browser TLS fingerprint, no stealth, no spoofing)
 *   4. a sessions call for the first real cinema, so we see show-level fields
 *
 * Writes data/pvr_probe.json and prints a compact summary. Always exits 0:
 * a block is a result, not a crash.
 */
import fs from 'node:fs/promises';

const BASE = 'https://api3.pvrcinemas.com/api/v1/booking';
const SITE = 'https://www.pvrcinemas.com/';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CITY = 'Chennai';
const LAT = '13.0827';
const LNG = '80.2707';

function istToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function apiHeaders(extra = {}) {
  return {
    'content-type': 'application/json',
    accept: 'application/json, text/plain, */*',
    authorization: 'Bearer ',
    chain: 'PVR',
    country: 'INDIA',
    appVersion: '1.0',
    platform: 'WEBSITE',
    flow: 'PVRINOX',
    city: CITY,
    origin: SITE.slice(0, -1),
    referer: SITE,
    'user-agent': UA,
    'accept-language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
    ...extra,
  };
}

const BLOCK_RE = /Access Denied|Reference&#32;|errors\.edgesuite\.net|Just a moment|Attention Required|cf-mitigated/i;

function describe(text, status) {
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return {
    httpStatus: status,
    bytes: text.length,
    contentType: json ? 'json' : 'html/other',
    blocked: BLOCK_RE.test(text.slice(0, 1200)),
    payloadStatus: json?.status ?? null,
    topKeys: json ? Object.keys(json) : null,
    outputKeys:
      json && json.output && typeof json.output === 'object' && !Array.isArray(json.output)
        ? Object.keys(json.output).slice(0, 25)
        : null,
    bodyHead: text.slice(0, 220).replace(/\s+/g, ' '),
  };
}

async function postJson(path, body, timeout = 25000) {
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}/${path}`, {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    return { path, ms: Date.now() - started, ...describe(text, res.status), raw: text };
  } catch (err) {
    return { path, ms: Date.now() - started, error: String(err?.message || err), raw: '' };
  }
}

/** Walk a payload and collect objects that look like cinemas (theatreId + name). */
function collectCinemas(node, out = new Map()) {
  if (Array.isArray(node)) {
    for (const item of node) collectCinemas(item, out);
    return out;
  }
  if (node && typeof node === 'object') {
    if (node.theatreId && node.name) {
      out.set(String(node.theatreId), {
        theatreId: String(node.theatreId),
        name: String(node.name),
        showCount: node.showCount ?? 0,
        id: node.id ?? null,
        cinemaId: node.cinemaId ?? null,
      });
    }
    for (const value of Object.values(node)) collectCinemas(value, out);
  }
  return out;
}

function collectFilms(output) {
  const mv = Array.isArray(output?.mv) ? output.mv : [];
  return mv.map((m) => ({
    name: m.n || m.filmName || '',
    showCount: m.showCount ?? 0,
    languages: m.mfs || [],
    experiences: (m.experiences || []).map((e) => e?.expName).filter(Boolean),
  }));
}

/** Walk a sessions payload for show objects (sessionId + encrypted). */
function collectShows(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectShows(item, out);
    return out;
  }
  if (node && typeof node === 'object') {
    if (node.sessionId !== undefined && 'encrypted' in node) {
      out.push({
        movieId: node.movieId ?? null,
        sessionId: node.sessionId,
        theatreId: node.theatreId ?? null,
        showDate: node.showDate ?? null,
        showTime: node.showTime ?? null,
        screenName: node.screenName ?? null,
        screenType: node.screenType ?? null,
        movieFormat: node.movieFormat ?? null,
        soundFormat: node.soundFormat ?? null,
        language: node.language ?? null,
        statusTxt: node.statusTxt ?? null,
        filmName: node.movieRe?.filmName ?? null,
      });
      return out;
    }
    for (const value of Object.values(node)) collectShows(value, out);
  }
  return out;
}

async function browserAttempt() {
  const result = { name: 'chromium-in-page', siteStatus: null, siteTitle: null, api: null };
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
    const page = await context.newPage();
    try {
      const resp = await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30000 });
      result.siteStatus = resp?.status() ?? null;
      result.siteTitle = await page.title().catch(() => null);
    } catch (err) {
      result.siteError = String(err?.message || err).slice(0, 200);
    }
    if (result.siteStatus && result.siteStatus < 400) {
      result.api = await page
        .evaluate(async ({ base, city, lat, lng }) => {
          const res = await fetch(`${base}/content/cinemas`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              accept: 'application/json, text/plain, */*',
              authorization: 'Bearer ',
              chain: 'PVR',
              country: 'INDIA',
              appVersion: '1.0',
              platform: 'WEBSITE',
              flow: 'PVRINOX',
              city,
            },
            body: JSON.stringify({ city, lat, lng, text: '' }),
          });
          const text = await res.text();
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not JSON */
          }
          return {
            httpStatus: res.status,
            bytes: text.length,
            payloadStatus: json?.status ?? null,
            topKeys: json ? Object.keys(json) : null,
            bodyHead: text.slice(0, 200).replace(/\s+/g, ' '),
          };
        }, { base: BASE, city: CITY, lat: LAT, lng: LNG })
        .catch((err) => ({ error: String(err?.message || err).slice(0, 200) }));
    }
  } catch (err) {
    result.error = String(err?.message || err).slice(0, 300);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  return result;
}

async function egress() {
  try {
    const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(8000) });
    return await res.json();
  } catch {
    return { error: 'egress ip lookup failed' };
  }
}

async function main() {
  const report = {
    ranAt: new Date().toISOString(),
    istDate: istToday(),
    runner: {
      runner_name: process.env.RUNNER_NAME || null,
      runner_os: process.env.RUNNER_OS || null,
      run_id: process.env.GITHUB_RUN_ID || null,
      workflow: process.env.GITHUB_WORKFLOW || null,
    },
    egress: await egress(),
    checks: {},
  };

  // 1. cinemas
  const cinemas = await postJson('content/cinemas', { city: CITY, lat: LAT, lng: LNG, text: '' });
  let cinemaList = [];
  if (cinemas.contentType === 'json') {
    try {
      cinemaList = [...collectCinemas(JSON.parse(cinemas.raw).output || {}).values()];
    } catch {
      cinemaList = [];
    }
  }
  report.checks.cinemas = {
    ...cinemas,
    raw: undefined,
    cinemasFound: cinemaList.length,
    sampleCinemas: cinemaList.slice(0, 5),
  };
  console.log(`[cinemas] http=${cinemas.httpStatus} bytes=${cinemas.bytes} json=${cinemas.contentType === 'json'} venues=${cinemaList.length} blocked=${cinemas.blocked}`);

  await new Promise((r) => setTimeout(r, 1200));

  // 2. now showing
  const now = await postJson('content/nowshowing', { city: CITY, lat: LAT, lng: LNG });
  let films = [];
  if (now.contentType === 'json') {
    try {
      films = collectFilms(JSON.parse(now.raw).output || {});
    } catch {
      films = [];
    }
  }
  report.checks.nowshowing = {
    ...now,
    raw: undefined,
    filmsFound: films.length,
    sampleFilms: films.slice(0, 6),
  };
  console.log(`[nowshowing] http=${now.httpStatus} bytes=${now.bytes} films=${films.length}`);

  await new Promise((r) => setTimeout(r, 1200));

  // 3. sessions for the first cinema with shows, today in IST
  const venue = cinemaList.find((c) => Number(c.showCount) > 0) || cinemaList[0];
  if (venue) {
    const sessions = await postJson('content/csessions', {
      city: CITY,
      cid: String(venue.theatreId),
      lat: LAT,
      lng: LNG,
      dated: istToday(),
      qr: 'NO',
      cineType: '',
      cineTypeQR: '',
    });
    let shows = [];
    if (sessions.contentType === 'json') {
      try {
        shows = collectShows(JSON.parse(sessions.raw).output || {});
      } catch {
        shows = [];
      }
    }
    const filmsShown = [...new Set(shows.map((s) => s.filmName).filter(Boolean))];
    report.checks.csessions = {
      ...sessions,
      raw: undefined,
      venue,
      showsFound: shows.length,
      distinctFilms: filmsShown.slice(0, 10),
      screenTypes: [...new Set(shows.map((s) => s.screenType).filter(Boolean))].slice(0, 10),
      sampleShows: shows.slice(0, 5),
    };
    console.log(
      `[csessions] http=${sessions.httpStatus} venue="${venue.name}" shows=${shows.length} films=${filmsShown.length}`
    );
  } else {
    report.checks.csessions = { skipped: 'no cinema came back to ask for sessions' };
    console.log('[csessions] skipped: no cinema came back');
  }

  // 4. browser attempt (site + in-page API call)
  report.checks.browser = await browserAttempt();
  console.log(
    `[browser] site=${report.checks.browser.siteStatus} title=${JSON.stringify(report.checks.browser.siteTitle)} api=${JSON.stringify(
      report.checks.browser.api
    )}`
  );

  report.verdict = {
    apiAnswers: Boolean(report.checks.cinemas.contentType === 'json' && report.checks.cinemas.httpStatus < 400),
    blockedByEdge: Boolean(report.checks.cinemas.blocked || report.checks.browser.siteStatus >= 400),
  };
  console.log(`[verdict] apiAnswers=${report.verdict.apiAnswers} blockedByEdge=${report.verdict.blockedByEdge}`);

  await fs.mkdir('data', { recursive: true });
  await fs.writeFile('data/pvr_probe.json', JSON.stringify(report, null, 2) + '\n', 'utf8');

  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      '### PVR INOX API probe',
      '',
      `- egress IP: \`${report.egress.ip || report.egress.error || 'unknown'}\``,
      `- cinemas: http ${report.checks.cinemas.httpStatus}, ${report.checks.cinemas.cinemasFound} venues`,
      `- nowshowing: http ${report.checks.nowshowing.httpStatus}, ${report.checks.nowshowing.filmsFound} films`,
      `- csessions: http ${report.checks.csessions.httpStatus ?? '-'}, ${report.checks.csessions.showsFound ?? 0} shows`,
      `- browser site: ${report.checks.browser.siteStatus} ${report.checks.browser.siteTitle || ''}`,
      `- apiAnswers: ${report.verdict.apiAnswers}`,
    ];
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
}

main().catch((err) => {
  console.error('probe crashed', err);
});
