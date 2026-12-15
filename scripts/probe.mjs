/**
 * Anti-bot diagnostic. Answers one question honestly: which browser configuration,
 * if any, gets a real page out of District and BookMyShow from this machine?
 *
 * Configurations tested are all ordinary browser configurations. No stealth
 * plugins, no navigator patches, no CAPTCHA solving, no proxies.
 *   http            plain fetch
 *   headed-default  real browser window (needs DISPLAY, e.g. xvfb-run), own UA
 *   headed-desktop  real browser window with a desktop Chrome UA string
 *   headless        headless Chromium
 */
import fs from 'node:fs/promises';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TARGETS = [
  { id: 'bookmyshow', url: 'https://in.bookmyshow.com/explore/movies-chennai', kind: 'bms' },
  { id: 'district', url: 'https://www.district.in/movies/chennai-movie-tickets', kind: 'district' },
  // Alternative Chennai sources, in case either site ever becomes reachable.
  { id: 'pvrinox', url: 'https://www.pvrcinemas.com/', kind: 'generic' },
  { id: 'ticketnew', url: 'https://www.ticketnew.com/Movie-Ticket-Online-booking/Chennai', kind: 'generic' },
];

function markers(html) {
  const h = String(html || '');
  return {
    accessDenied: /Access Denied/i.test(h),
    cloudflareBlock: /you have been blocked|Attention Required|Sorry, you have been blocked/i.test(h),
    cloudflareChallenge: /Just a moment|challenge-platform|cf-browser-verification/i.test(h),
    nextData: h.includes('__NEXT_DATA__'),
    bytes: h.length,
  };
}

function countMovies(html, kind) {
  if (kind === 'district') {
    const m = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return 0;
    try {
      const data = JSON.parse(m[1]);
      const rails = data?.props?.pageProps?.data?.serverState?.EDSResponse?.rails || [];
      const ids = new Set();
      for (const rail of rails) {
        for (const item of rail?.items || []) {
          const md = item?.ItemDetails?.MovieData;
          if (md?.movie_id) ids.add(String(md.movie_id));
        }
      }
      return ids.size;
    } catch {
      return 0;
    }
  }
  const codes = new Set();
  const re = /\/movies\/[^"'\s]*?(ET\d+)/gi;
  let m;
  while ((m = re.exec(String(html))) !== null) codes.add(m[1].toUpperCase());
  return codes.size;
}

async function httpProbe(t) {
  try {
    const res = await fetch(t.url, {
      headers: {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-IN,en-GB;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    const html = await res.text();
    return { config: 'http', status: res.status, ok: res.ok, movies: countMovies(html, t.kind), ...markers(html) };
  } catch (e) {
    return { config: 'http', ok: false, error: String(e.message).slice(0, 200) };
  }
}

async function browserProbe(t, { config, headless, ua }) {
  let browser = null;
  try {
    const pw = await import('playwright');
    browser = await pw.chromium.launch({ headless, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const opts = { locale: 'en-IN', timezoneId: 'Asia/Kolkata', viewport: { width: 1366, height: 900 } };
    if (ua) opts.userAgent = ua;
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    let status = null;
    page.on('response', (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
    });
    let navError = null;
    try {
      await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (e) {
      navError = String(e.message).slice(0, 200);
    }
    await page.waitForTimeout(8000);
    const html = await page.content().catch(() => '');
    const title = await page.title().catch(() => '');
    const sentUa = await page.evaluate(() => navigator.userAgent).catch(() => '');
    await browser.close();
    browser = null;
    return {
      config,
      status,
      ok: Boolean(status && status < 400 && !navError),
      title,
      sentUa,
      movies: countMovies(html, t.kind),
      navError,
      ...markers(html),
    };
  } catch (e) {
    if (browser) await browser.close().catch(() => {});
    return { config, ok: false, error: String(e.message).slice(0, 200) };
  }
}

async function main() {
  const out = { ranAt: new Date().toISOString(), display: process.env.DISPLAY || 'none', results: [] };
  for (const t of TARGETS) {
    const row = { target: t.id, attempts: [] };
    row.attempts.push(await httpProbe(t));
    if (process.env.DISPLAY) {
      row.attempts.push(await browserProbe(t, { config: 'headed-default', headless: false }));
      row.attempts.push(await browserProbe(t, { config: 'headed-desktop-ua', headless: false, ua: DESKTOP_UA }));
    }
    row.attempts.push(await browserProbe(t, { config: 'headless', headless: true }));
    out.results.push(row);
  }
  await fs.mkdir('data', { recursive: true });
  await fs.writeFile('data/probe.json', JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
