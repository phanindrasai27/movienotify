let browserPromise = null;

/**
 * Browser mode. BookMyShow refuses headless Chromium outright but serves the
 * normal page to a normal (headed) browser window; in CI that window lives on a
 * virtual display via xvfb-run. Nothing here hides the automation: no stealth
 * patches, no navigator.webdriver overrides, no user-agent spoofing.
 */
export function browserMode() {
  const forced = (process.env.BROWSER_MODE || '').toLowerCase();
  if (forced === 'headless' || forced === 'headed') return forced;
  return process.env.DISPLAY ? 'headed' : 'headless';
}

/**
 * One Chromium instance for the whole process.
 * Plain Playwright Chromium: no stealth patches, no webdriver overrides, no UA tricks.
 * If a site blocks it, that is reported as a block, not worked around.
 */
export async function getBrowser() {
  if (!browserPromise) {
    browserPromise = (async () => {
      const pw = await import('playwright');
      const mode = browserMode();
      console.log(`[browser] launching ${mode} (DISPLAY=${process.env.DISPLAY || 'none'})`);
      return pw.chromium.launch({
        headless: mode === 'headless',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
    })();
  }
  return browserPromise;
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const p = browserPromise;
  browserPromise = null;
  try {
    const b = await p;
    await b.close();
  } catch {
    /* already gone */
  }
}

export async function fetchRenderedHtml(url, { waitMs = 5000, timeout = 45000 } = {}) {
  let ctx = null;
  try {
    const browser = await getBrowser();
    ctx = await browser.newContext({
      locale: 'en-IN',
      timezoneId: 'Asia/Kolkata',
      viewport: { width: 1366, height: 900 },
    });
    const page = await ctx.newPage();
    let status = null;
    page.on('response', (r) => {
      try {
        if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
      } catch {
        /* ignore */
      }
    });
    let navError = null;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    } catch (err) {
      navError = String(err?.message || err).slice(0, 300);
    }
    await page.waitForTimeout(waitMs);
    try {
      await page.evaluate(() => window.scrollBy(0, 1500));
      await page.waitForTimeout(1200);
    } catch {
      /* page may be closed */
    }
    const html = await page.content().catch(() => '');
    const title = await page.title().catch(() => '');
    const text = await page
      .evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 4000))
      .catch(() => '');
    return {
      ok: Boolean(status && status < 400 && html),
      status: status ?? 0,
      url: page.url(),
      text: html,
      pageText: text,
      title,
      method: `browser-${browserMode()}`,
      navError,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      text: '',
      pageText: '',
      method: 'browser',
      error: String(err?.message || err).slice(0, 300),
    };
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
}
