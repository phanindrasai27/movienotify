/**
 * Anti-bot probe: what do District and BookMyShow actually return from a GitHub runner?
 * Runs plain HTTP and plain Playwright Chromium (no stealth patches, no UA spoofing tricks)
 * and records the honest result so we know whether scraping from Actions is viable.
 */
import fs from 'node:fs/promises';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TARGETS = [
  { id: 'district-city', url: 'https://www.district.in/movies/chennai-movie-tickets', kind: 'district' },
  { id: 'bms-explore', url: 'https://in.bookmyshow.com/explore/movies-chennai', kind: 'bms' },
];

function markers(html) {
  const h = String(html || '');
  return {
    accessDenied: /Access Denied/i.test(h),
    cloudflareChallenge: /Just a moment|Attention Required|cf-browser-verification|challenge-platform/i.test(h),
    nextData: h.includes('__NEXT_DATA__'),
    captcha: /captcha|recaptcha|hcaptcha/i.test(h),
    bytes: h.length,
  };
}

function countDistrictMovies(html) {
  const m = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    const rails = data?.props?.pageProps?.data?.serverState?.EDSResponse?.rails || [];
    const ids = new Set();
    for (const rail of rails) {
      for (const item of rail?.items || []) {
        const md = item?.ItemDetails?.MovieData;
        if (md?.movie_id && md?.name) ids.add(String(md.movie_id));
      }
    }
    return { railCount: rails.length, movieCount: ids.size, sample: [...ids].slice(0, 5) };
  } catch (e) {
    return { parseError: String(e.message) };
  }
}

function countBmsMovies(html) {
  const codes = new Set();
  const re = /\/movies\/[^"'\s]*?(ET\d+)/gi;
  let m;
  while ((m = re.exec(String(html))) !== null) codes.add(m[1].toUpperCase());
  return { movieCount: codes.size, sample: [...codes].slice(0, 5) };
}

async function httpProbe(t) {
  const started = Date.now();
  try {
    const res = await fetch(t.url, {
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    const html = await res.text();
    return {
      target: t.id,
      method: 'http-fetch',
      status: res.status,
      ok: res.ok,
      finalUrl: res.url,
      server: res.headers.get('server'),
      cfRay: res.headers.get('cf-ray'),
      ms: Date.now() - started,
      ...markers(html),
      parsed: t.kind === 'district' ? countDistrictMovies(html) : countBmsMovies(html),
      bodyStart: html.replace(/\s+/g, ' ').slice(0, 200),
    };
  } catch (e) {
    return { target: t.id, method: 'http-fetch', ok: false, error: String(e.message), ms: Date.now() - started };
  }
}

async function browserProbe(t, { headless }) {
  const started = Date.now();
  let browser;
  try {
    const pw = await import('playwright');
    browser = await pw.chromium.launch({ headless, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({
      userAgent: UA,
      locale: 'en-IN',
      timezoneId: 'Asia/Kolkata',
      viewport: { width: 1366, height: 900 },
    });
    const page = await ctx.newPage();
    let navStatus = null;
    page.on('response', (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) navStatus = r.status();
    });
    let gotoError = null;
    try {
      await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (e) {
      gotoError = String(e.message).slice(0, 200);
    }
    await page.waitForTimeout(8000);
    const title = await page.title().catch(() => '');
    const html = await page.content().catch(() => '');
    const text = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 300)).catch(() => '');
    const count = await page
      .evaluate(() => {
        const codes = new Set();
        document.querySelectorAll('a[href*="/movies/"]').forEach((a) => {
          const m = (a.getAttribute('href') || '').match(/(ET\d+)/i);
          if (m) codes.add(m[1].toUpperCase());
        });
        return codes.size;
      })
      .catch(() => null);
    await browser.close();
    browser = null;
    return {
      target: t.id,
      method: headless ? 'playwright-headless' : 'playwright-headed-xvfb',
      navStatus,
      gotoError,
      ok: Boolean(navStatus && navStatus < 400 && !gotoError),
      title,
      ms: Date.now() - started,
      ...markers(html),
      parsed: t.kind === 'district' ? countDistrictMovies(html) : { movieCount: count },
      textStart: text,
    };
  } catch (e) {
    if (browser) await browser.close().catch(() => {});
    return {
      target: t.id,
      method: headless ? 'playwright-headless' : 'playwright-headed-xvfb',
      ok: false,
      error: String(e.message).slice(0, 300),
      ms: Date.now() - started,
    };
  }
}

async function main() {
  const headed = process.argv.includes('--headed');
  const results = [];
  for (const t of TARGETS) {
    results.push(await httpProbe(t));
    results.push(await browserProbe(t, { headless: !headed }));
  }
  const out = {
    ranAt: new Date().toISOString(),
    runner: process.env.RUNNER_NAME || process.env.HOSTNAME || 'local',
    mode: headed ? 'headed-xvfb' : 'headless',
    results,
  };
  await fs.mkdir('data', { recursive: true });
  const path = headed ? 'data/probe-headed.json' : 'data/probe.json';
  await fs.writeFile(path, JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      '```json\n' + JSON.stringify(out, null, 2).slice(0, 60000) + '\n```\n'
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
