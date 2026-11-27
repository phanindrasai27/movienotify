import fs from 'node:fs/promises';
import path from 'node:path';

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BASE_HEADERS = {
  'user-agent': CHROME_UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
  'cache-control': 'no-cache',
};

function slugifyTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractNextData(html) {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

export function normalizeCity(cityInput, citiesList) {
  if (typeof cityInput === 'object' && cityInput?.name) return cityInput;
  const target = String(cityInput || '').trim().toLowerCase();
  return (
    citiesList.find(
      (c) =>
        c.name.toLowerCase() === target ||
        c.slug.toLowerCase() === target ||
        (c.districtSlug && c.districtSlug.toLowerCase() === target) ||
        c.code.toLowerCase() === target
    ) || {
      name: String(cityInput || 'Chennai'),
      code: 'CHEN',
      slug: slugifyTitle(cityInput || 'chennai'),
      districtSlug: slugifyTitle(cityInput || 'chennai'),
    }
  );
}

/**
 * Fetch live movies for a city directly from District.in SSR (__NEXT_DATA__).
 * Works over plain HTTP with zero browser overhead.
 */
export async function fetchDistrictCity(city) {
  const districtSlug = city.districtSlug || slugifyTitle(city.name);
  const pageUrl = `https://www.district.in/movies/${districtSlug}-movie-tickets`;

  try {
    const res = await fetch(pageUrl, {
      headers: BASE_HEADERS,
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return {
        platform: 'district',
        city: city.name,
        ok: false,
        statusCode: res.status,
        liveStatus: `http_${res.status}`,
        error: `District returned HTTP ${res.status}`,
        fetchedAt: new Date().toISOString(),
        movies: [],
      };
    }

    const html = await res.text();
    const nextData = extractNextData(html);
    if (!nextData) {
      return {
        platform: 'district',
        city: city.name,
        ok: false,
        liveStatus: 'parse_error',
        error: 'Could not locate __NEXT_DATA__ payload on District page',
        fetchedAt: new Date().toISOString(),
        movies: [],
      };
    }

    const pagePropsData = nextData?.props?.pageProps?.data || {};
    const rails = pagePropsData?.serverState?.EDSResponse?.rails || [];
    const seenIds = new Map();

    // 1. Extract live Now Showing (Tickets Open) movies from EDSResponse rails
    for (const rail of rails) {
      const items = Array.isArray(rail?.items) ? rail.items : [];
      for (const item of items) {
        const md = item?.ItemDetails?.MovieData;
        if (!md || !md.movie_id || !md.name) continue;
        const id = String(md.movie_id);
        if (seenIds.has(id)) continue;

        const variants = Array.isArray(md.movie_variants) ? md.movie_variants : [];
        const languages = Array.from(
          new Set([
            ...(Array.isArray(md.languages) ? md.languages : []),
            ...variants.map((v) => v?.language).filter(Boolean),
          ])
        );
        const formats = Array.from(
          new Set(variants.map((v) => v?.format).filter(Boolean))
        );

        const titleSlug = slugifyTitle(md.name);
        const cityMovieUrl = `https://www.district.in/movies/${titleSlug}-movie-tickets-in-${districtSlug}-MV${id}`;

        seenIds.set(id, {
          id: `MV${id}`,
          title: md.name.trim(),
          city: city.name,
          platform: 'district',
          status: 'TICKETS_OPEN',
          url: cityMovieUrl,
          languages: languages.length > 0 ? languages : ['Regional'],
          formats: formats.length > 0 ? formats : ['2D'],
          genres: Array.isArray(md.genres) ? md.genres : [],
          censor: md.censor || '',
          durationMins: Number(md.Duration) || null,
          releaseDate: md.release_date
            ? new Date(Number(md.release_date) * 1000).toISOString().slice(0, 10)
            : null,
          posterUrl: md.image || null,
        });
      }
    }

    // 2. Extract Upcoming / Coming Soon movies from footerSeoData
    const footerItems = pagePropsData?.footerSeoData?.items || [];
    for (const fi of footerItems) {
      const upcoming = fi?.configs?.upcoming_movies_list?.place_holder_data || [];
      for (const u of upcoming) {
        if (!u?.id || !u?.title) continue;
        const id = String(u.id);
        if (seenIds.has(id)) continue;
        const titleSlug = slugifyTitle(u.title);
        seenIds.set(id, {
          id: `MV${id}`,
          title: u.title.trim(),
          city: city.name,
          platform: 'district',
          status: 'COMING_SOON',
          url: `https://www.district.in/movies/${titleSlug}-movie-tickets-in-${districtSlug}-MV${id}`,
          languages: [],
          formats: [],
          genres: [],
          censor: '',
          durationMins: null,
          releaseDate: null,
          posterUrl: null,
        });
      }
    }

    const movies = Array.from(seenIds.values());
    return {
      platform: 'district',
      city: city.name,
      ok: true,
      liveStatus: 'live',
      sourceUrl: pageUrl,
      fetchedAt: new Date().toISOString(),
      openCount: movies.filter((m) => m.status === 'TICKETS_OPEN').length,
      upcomingCount: movies.filter((m) => m.status === 'COMING_SOON').length,
      movies,
    };
  } catch (err) {
    return {
      platform: 'district',
      city: city.name,
      ok: false,
      liveStatus: 'network_error',
      error: err instanceof Error ? err.message : String(err),
      fetchedAt: new Date().toISOString(),
      movies: [],
    };
  }
}

/**
 * Fetch live showtimes, cinemas, show dates, and ticket prices for a specific District movie URL.
 */
export async function fetchDistrictMovieShowtimes(movieUrl) {
  try {
    const res = await fetch(movieUrl, {
      headers: BASE_HEADERS,
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return {
        ok: false,
        platform: 'district',
        url: movieUrl,
        ticketsOpen: false,
        error: `HTTP ${res.status}`,
        showDates: [],
        cinemas: [],
      };
    }

    const html = await res.text();
    const nextData = extractNextData(html);
    const data = nextData?.props?.pageProps?.data || {};
    const serverState = data?.serverState || {};

    const movieContents = serverState.movieContents || {};
    const firstContent = Object.values(movieContents)[0] || {};
    const movieSessionsMap = serverState.movieSessions || {};

    const allShowDates = new Set();
    const cinemasMap = new Map();
    let minTicketPrice = null;
    let movieTitle = firstContent.name || data.slug || 'Unknown Movie';
    let isReleased = Boolean(firstContent.isReleased);

    for (const sessionBucket of Object.values(movieSessionsMap)) {
      if (!sessionBucket || typeof sessionBucket !== 'object') continue;
      const meta = sessionBucket.meta || {};
      if (meta?.movie?.name) movieTitle = meta.movie.name;
      if (typeof meta?.isReleased === 'boolean') isReleased = meta.isReleased;
      if (typeof meta?.minTicketPrice === 'number' && meta.minTicketPrice > 0) {
        minTicketPrice =
          minTicketPrice === null
            ? meta.minTicketPrice
            : Math.min(minTicketPrice, meta.minTicketPrice);
      }

      if (Array.isArray(meta.showDates)) {
        for (const d of meta.showDates) allShowDates.add(d);
      }

      const nearby = sessionBucket?.pageData?.nearbyCinemas || [];
      const far = sessionBucket?.pageData?.farCinemas || [];
      for (const cinema of [...nearby, ...far]) {
        const cName = cinema?.cinemaInfo?.name || cinema?.cinemaInfo?.label;
        if (!cName) continue;
        const sessions = (cinema.sessions || []).map((s) => {
          const areas = Array.isArray(s.areas) ? s.areas : [];
          const prices = areas.map((a) => Number(a.price)).filter((p) => p > 0);
          const avail = areas.reduce((acc, a) => acc + (Number(a.sAvail) || 0), 0);
          const total = areas.reduce((acc, a) => acc + (Number(a.sTotal) || 0), 0);
          return {
            time: s.showTimeText || s.showTimeLocal?.slice(11, 16) || '',
            date: s.showDate || meta.selectedShowDate || '',
            iso: s.showTimeISO || '',
            minPrice: prices.length ? Math.round(Math.min(...prices)) : null,
            maxPrice: prices.length ? Math.round(Math.max(...prices)) : null,
            seatsAvailable: avail,
            seatsTotal: total,
            currency: s.currencySymbol || '₹',
          };
        });

        if (!cinemasMap.has(cName)) {
          cinemasMap.set(cName, {
            id: cinema.id,
            name: cName,
            address: cinema?.cinemaInfo?.address || '',
            sessions,
          });
        } else {
          const existing = cinemasMap.get(cName);
          const seenKeys = new Set(existing.sessions.map((s) => `${s.date}-${s.time}`));
          for (const s of sessions) {
            const key = `${s.date}-${s.time}`;
            if (!seenKeys.has(key)) {
              existing.sessions.push(s);
              seenKeys.add(key);
            }
          }
        }
      }
    }

    const cinemas = Array.from(cinemasMap.values());
    const showDates = Array.from(allShowDates).sort();
    const totalSessions = cinemas.reduce((sum, c) => sum + c.sessions.length, 0);
    const ticketsOpen = showDates.length > 0 || totalSessions > 0;

    return {
      ok: true,
      platform: 'district',
      url: movieUrl,
      title: movieTitle,
      city: data.cityLabel || data.cityName || '',
      isReleased,
      ticketsOpen,
      minTicketPrice: minTicketPrice ? Math.round(minTicketPrice) : null,
      showDates,
      totalSessions,
      cinemas,
      languages: Array.from(
        new Set(
          (firstContent.languageFormatGroups || [])
            .map((g) => g.language || g.lang)
            .filter(Boolean)
        )
      ),
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      platform: 'district',
      url: movieUrl,
      ticketsOpen: false,
      error: err instanceof Error ? err.message : String(err),
      showDates: [],
      cinemas: [],
    };
  }
}

function cleanLegacyBmsTitle(rawTitle, url) {
  let t = String(rawTitle || '').trim();
  // Legacy regex in old repo accidentally stripped leading words leaving ": Fire and Ash" or "(2025)"
  if (!t || /^[:(\-]/.test(t) || t.length < 3) {
    const parts = String(url || '').split('/').filter(Boolean);
    const slugPart = parts.find((p) => !/^ET\d+$/i.test(p) && p !== 'movies' && p.includes('-'));
    if (slugPart) {
      t = slugPart
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  return t.replace(/^Book\s+/i, '').trim();
}

/**
 * Parse BookMyShow explore HTML into structured movies.
 */
function parseBookMyShowHtml(html, cityName, status) {
  const movies = [];
  const seen = new Set();

  // Match anchor tags pointing to /movies/<city>/<slug>/ET<digits>
  const anchorRegex =
    /<a[^>]+href=["'](https?:\/\/in\.bookmyshow\.com\/movies\/[^"']*ET\d+|\/movies\/[^"']*ET\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  let m;
  while ((m = anchorRegex.exec(html)) !== null) {
    const rawHref = m[1];
    const inner = m[2];
    const codeMatch = rawHref.match(/(ET\d+)/i);
    if (!codeMatch) continue;
    const code = codeMatch[1].toUpperCase();
    if (seen.has(code)) continue;

    const altMatch = inner.match(/alt=["']([^"']{2,120})["']/i);
    let title = altMatch ? altMatch[1].trim() : '';
    if (!title) {
      title = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    title = cleanLegacyBmsTitle(title, rawHref);
    if (!title || title.length < 2) continue;

    const fullUrl = rawHref.startsWith('http')
      ? rawHref
      : `https://in.bookmyshow.com${rawHref}`;

    seen.add(code);
    movies.push({
      id: code,
      title,
      city: cityName,
      platform: 'bookmyshow',
      status,
      url: fullUrl,
      languages: [],
      formats: ['2D'],
      genres: [],
      censor: '',
      durationMins: null,
      releaseDate: null,
      posterUrl: null,
    });
  }

  return movies;
}

/**
 * Fetch BookMyShow movies for a city.
 * - When options.usePlaywright is true (GitHub Actions runner), launches headless Chromium
 *   with stealth flags to pass Cloudflare JS challenges reliably.
 * - Otherwise attempts direct HTTP and cleanly falls back to cached data/metadata.json
 *   when Cloudflare blocks datacenter TLS fingerprints.
 */
export async function fetchBookMyShowCity(city, options = {}) {
  const usePlaywright =
    options.usePlaywright ?? process.env.USE_PLAYWRIGHT_BMS === 'true';
  const nowUrl = `https://in.bookmyshow.com/explore/movies-${city.slug}`;
  const upcomingUrl = `https://in.bookmyshow.com/explore/upcoming-movies-${city.slug}`;

  // Strategy 1: Playwright Chromium (used in GitHub Actions cron jobs)
  if (usePlaywright) {
    let browser;
    try {
      const pw = await import('playwright');
      browser = await pw.chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-blink-features=AutomationControlled',
        ],
      });
      const context = await browser.newContext({
        userAgent: CHROME_UA,
        locale: 'en-IN',
        timezoneId: 'Asia/Kolkata',
        viewport: { width: 1366, height: 900 },
      });
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      });

      const page = await context.newPage();
      const moviesMap = new Map();

      for (const [targetUrl, status] of [
        [nowUrl, 'TICKETS_OPEN'],
        [upcomingUrl, 'COMING_SOON'],
      ]) {
        try {
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
          await page.waitForTimeout(3500);
          await page.evaluate(() => window.scrollBy(0, 1400));
          await page.waitForTimeout(1500);

          const extracted = await page.evaluate(
            ({ cityName, st }) => {
              const out = [];
              const anchors = Array.from(document.querySelectorAll('a[href*="/movies/"]'));
              for (const a of anchors) {
                const href = a.getAttribute('href') || '';
                const codeMatch = href.match(/(ET\d+)/i);
                if (!codeMatch || href.includes('buytickets')) continue;
                const img = a.querySelector('img');
                const heading = a.querySelector('h3, h4, [class*="title"], [class*="Title"]');
                const title =
                  (img && img.getAttribute('alt')) ||
                  (heading && heading.textContent) ||
                  a.textContent ||
                  '';
                const cleanTitle = title.replace(/\s+/g, ' ').trim();
                if (!cleanTitle || cleanTitle.length < 2) continue;
                out.push({
                  id: codeMatch[1].toUpperCase(),
                  title: cleanTitle,
                  city: cityName,
                  platform: 'bookmyshow',
                  status: st,
                  url: href.startsWith('http')
                    ? href
                    : `https://in.bookmyshow.com${href}`,
                  posterUrl: img?.getAttribute('src') || null,
                });
              }
              return out;
            },
            { cityName: city.name, st: status }
          );

          for (const item of extracted) {
            if (!moviesMap.has(item.id)) {
              moviesMap.set(item.id, {
                ...item,
                languages: [],
                formats: ['2D'],
                genres: [],
                censor: '',
                durationMins: null,
                releaseDate: null,
              });
            }
          }
        } catch (pageErr) {
          console.warn(`[BMS Playwright] Warning for ${targetUrl}:`, pageErr.message);
        }
      }

      await browser.close();
      const movies = Array.from(moviesMap.values());
      if (movies.length > 0) {
        return {
          platform: 'bookmyshow',
          city: city.name,
          ok: true,
          liveStatus: 'live_playwright',
          sourceUrl: nowUrl,
          fetchedAt: new Date().toISOString(),
          openCount: movies.filter((m) => m.status === 'TICKETS_OPEN').length,
          upcomingCount: movies.filter((m) => m.status === 'COMING_SOON').length,
          movies,
        };
      }
    } catch (pwErr) {
      if (browser) await browser.close().catch(() => {});
      console.warn(`[BMS Playwright] Unavailable or failed: ${pwErr.message}`);
    }
  }

  // Strategy 2: Direct HTTP attempt
  try {
    const res = await fetch(nowUrl, {
      headers: {
        ...BASE_HEADERS,
        referer: 'https://in.bookmyshow.com/',
        'sec-fetch-dest': 'document',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'same-origin',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const html = await res.text();
      if (!html.includes('Attention Required! | Cloudflare')) {
        const openMovies = parseBookMyShowHtml(html, city.name, 'TICKETS_OPEN');
        if (openMovies.length > 0) {
          return {
            platform: 'bookmyshow',
            city: city.name,
            ok: true,
            liveStatus: 'live_http',
            sourceUrl: nowUrl,
            fetchedAt: new Date().toISOString(),
            openCount: openMovies.length,
            upcomingCount: 0,
            movies: openMovies,
          };
        }
      }
    }
  } catch {
    // Fall through to cached snapshot
  }

  // Strategy 3: Graceful fallback to cached BookMyShow snapshot synced by GitHub Actions
  const cached = await loadCachedBmsCity(city.name);
  return {
    platform: 'bookmyshow',
    city: city.name,
    ok: cached.length > 0,
    liveStatus: 'cloudflare_cached',
    note: 'BookMyShow enforces Cloudflare JS challenge on datacenter HTTP requests. GitHub Actions cron uses Playwright Chromium to refresh live BMS listings.',
    sourceUrl: nowUrl,
    fetchedAt: new Date().toISOString(),
    openCount: cached.filter((m) => m.status === 'TICKETS_OPEN').length,
    upcomingCount: cached.filter((m) => m.status === 'COMING_SOON').length,
    movies: cached,
  };
}

async function loadCachedBmsCity(cityName) {
  try {
    const filePath = path.resolve(process.cwd(), 'data', 'metadata.json');
    const raw = await fs.readFile(filePath, 'utf-8');
    const json = JSON.parse(raw);
    const cityEntry = json[cityName];
    if (!cityEntry || !Array.isArray(cityEntry.movies)) return [];

    const seen = new Set();
    const cleaned = [];
    for (const m of cityEntry.movies) {
      if (!m?.url || !m.url.includes('bookmyshow.com')) continue;
      const codeMatch = m.url.match(/(ET\d+)/i);
      const id = codeMatch ? codeMatch[1].toUpperCase() : m.url;
      if (seen.has(id)) continue;
      const title = cleanLegacyBmsTitle(m.title, m.url);
      if (!title || title.length < 2) continue;
      seen.add(id);
      cleaned.push({
        id,
        title,
        city: cityName,
        platform: 'bookmyshow',
        status: m.status === 'COMING_SOON' ? 'COMING_SOON' : 'TICKETS_OPEN',
        url: m.url,
        languages: cityEntry.filters?.languages || [],
        formats: cityEntry.filters?.formats || ['2D'],
        genres: [],
        censor: '',
        durationMins: null,
        releaseDate: null,
        posterUrl: null,
      });
    }
    return cleaned;
  } catch {
    return [];
  }
}

/**
 * Categorize a time string like "07:30 PM" or "10:15 AM" into time windows.
 */
export function categorizeTimeWindow(timeStr) {
  const m = String(timeStr || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const period = m[3].toUpperCase();
  if (period === 'PM' && hour !== 12) hour += 12;
  if (period === 'AM' && hour === 12) hour = 0;

  if (hour >= 5 && hour < 12) return 'MORNING';
  if (hour >= 12 && hour < 16) return 'AFTERNOON';
  if (hour >= 16 && hour < 20) return 'EVENING';
  return 'NIGHT';
}

/**
 * Evaluate a single user alert against live District + BookMyShow data.
 */
export async function evaluateAlert(alert, cityScansByKey, options = {}) {
  const filters = Array.isArray(alert.filters) ? alert.filters : [];
  const timeFilters = filters
    .filter((f) => f.startsWith('TIME:'))
    .map((f) => f.replace('TIME:', '').toUpperCase());
  const formatFilters = filters
    .filter((f) => f.startsWith('FORMAT:'))
    .map((f) => f.replace('FORMAT:', '').toUpperCase());
  const theatreFilters = filters
    .filter((f) => f.startsWith('THEATRE:'))
    .map((f) => f.replace('THEATRE:', '').toLowerCase());
  const genericFilters = filters
    .filter((f) => !f.includes(':'))
    .map((f) => f.toLowerCase());

  const targetPlatforms =
    alert.platform && alert.platform !== 'both'
      ? [alert.platform]
      : ['district', 'bookmyshow'];

  const matches = [];

  // Case A: Direct District URL
  if (alert.url && alert.url.includes('district.in')) {
    const detail = await fetchDistrictMovieShowtimes(alert.url);
    if (detail.ok && detail.ticketsOpen) {
      const filtered = filterDistrictShowtimes(detail, {
        timeFilters,
        theatreFilters: [...theatreFilters, ...genericFilters],
      });
      if (filtered.matched) {
        matches.push({
          platform: 'district',
          title: detail.title,
          city: alert.city || detail.city,
          url: alert.url,
          showDates: detail.showDates,
          cinemasCount: filtered.cinemas.length,
          sampleCinemas: filtered.cinemas.slice(0, 4).map((c) => c.name),
          sampleTimes: filtered.times.slice(0, 6),
          minPrice: detail.minTicketPrice,
        });
      }
    }
    return matches;
  }

  // Case B: Direct BookMyShow URL (when Playwright is available)
  if (alert.url && alert.url.includes('bookmyshow.com') && options.usePlaywright) {
    const bmsCheck = await probeBookMyShowUrlWithPlaywright(alert.url);
    if (bmsCheck.ticketsOpen) {
      matches.push({
        platform: 'bookmyshow',
        title: alert.name || bmsCheck.title,
        city: alert.city || 'Custom',
        url: alert.url,
        showDates: [],
        cinemasCount: bmsCheck.cinemasFound,
        sampleCinemas: [],
        sampleTimes: bmsCheck.sampleTimes,
        minPrice: null,
      });
    }
  }

  // Case C: Name + City search across both District and BookMyShow live scans
  const queryName = String(alert.name || '').trim().toLowerCase();
  if (!queryName || queryName === 'custom link') return matches;

  const cityName = alert.city || '';
  for (const plat of targetPlatforms) {
    const scan = cityScansByKey.get(`${cityName}::${plat}`);
    if (!scan || !Array.isArray(scan.movies)) continue;

    for (const movie of scan.movies) {
      if (movie.status !== 'TICKETS_OPEN') continue;
      if (!movie.title.toLowerCase().includes(queryName)) continue;

      // Format filter check
      if (formatFilters.length > 0) {
        const movieFormats = (movie.formats || []).map((f) => f.toUpperCase());
        const hasFormat = formatFilters.some((ff) =>
          movieFormats.some((mf) => mf.includes(ff))
        );
        if (!hasFormat && movieFormats.length > 0) continue;
      }

      // If District movie and user specified theatre or time filters, inspect live showtimes!
      if (plat === 'district') {
        const detail = await fetchDistrictMovieShowtimes(movie.url);
        if (!detail.ok || !detail.ticketsOpen) continue;
        const filtered = filterDistrictShowtimes(detail, {
          timeFilters,
          theatreFilters: [...theatreFilters, ...genericFilters],
        });
        if (!filtered.matched) continue;

        matches.push({
          platform: 'district',
          title: movie.title,
          city: movie.city,
          url: movie.url,
          showDates: detail.showDates,
          cinemasCount: filtered.cinemas.length,
          sampleCinemas: filtered.cinemas.slice(0, 4).map((c) => c.name),
          sampleTimes: filtered.times.slice(0, 6),
          minPrice: detail.minTicketPrice,
        });
      } else {
        matches.push({
          platform: 'bookmyshow',
          title: movie.title,
          city: movie.city,
          url: movie.url,
          showDates: [],
          cinemasCount: 0,
          sampleCinemas: [],
          sampleTimes: [],
          minPrice: null,
        });
      }
    }
  }

  return matches;
}

function filterDistrictShowtimes(detail, { timeFilters, theatreFilters }) {
  let matchingCinemas = detail.cinemas || [];

  if (theatreFilters.length > 0) {
    matchingCinemas = matchingCinemas.filter((c) => {
      const hay = `${c.name} ${c.address}`.toLowerCase();
      return theatreFilters.some((tf) => hay.includes(tf));
    });
  }

  const matchingTimes = [];
  if (timeFilters.length > 0) {
    const filteredByTime = [];
    for (const c of matchingCinemas) {
      const okSessions = (c.sessions || []).filter((s) => {
        const win = categorizeTimeWindow(s.time);
        return win && timeFilters.includes(win);
      });
      if (okSessions.length > 0) {
        filteredByTime.push({ ...c, sessions: okSessions });
        for (const s of okSessions) matchingTimes.push(s.time);
      }
    }
    matchingCinemas = filteredByTime;
  } else {
    for (const c of matchingCinemas) {
      for (const s of c.sessions || []) matchingTimes.push(s.time);
    }
  }

  const hasFilters = timeFilters.length > 0 || theatreFilters.length > 0;
  const matched = hasFilters ? matchingCinemas.length > 0 : detail.ticketsOpen;

  return {
    matched,
    cinemas: matchingCinemas,
    times: Array.from(new Set(matchingTimes)),
  };
}

async function probeBookMyShowUrlWithPlaywright(url) {
  let browser;
  try {
    const pw = await import('playwright');
    browser = await pw.chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
    });
    const ctx = await browser.newContext({
      userAgent: CHROME_UA,
      locale: 'en-IN',
      timezoneId: 'Asia/Kolkata',
    });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(3000);

    const text = await page.evaluate(() => document.body?.innerText || '');
    const title = await page.title();
    const ticketsOpen = /book\s*tickets/i.test(text);
    const times = Array.from(
      new Set(text.match(/\b\d{1,2}:\d{2}\s?(?:AM|PM)\b/gi) || [])
    );
    await browser.close();
    return {
      ticketsOpen,
      title: title.split('|')[0]?.trim() || 'BookMyShow Movie',
      cinemasFound: 0,
      sampleTimes: times.slice(0, 6),
    };
  } catch {
    if (browser) await browser.close().catch(() => {});
    return { ticketsOpen: false, title: '', cinemasFound: 0, sampleTimes: [] };
  }
}
