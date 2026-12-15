import { fetchHtml, looksBlocked } from './http.mjs';
import { browserMode, fetchRenderedHtml } from './browser.mjs';
import { formatTags } from './formats.mjs';
import { log, slugify, uniq } from './util.mjs';

export function extractNextData(html) {
  const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/** Walk a plain object and collect its string values (bounded depth). */
function collectStrings(value, depth = 3, out = []) {
  if (depth < 0 || value === null || value === undefined) return out;
  if (typeof value === 'string') {
    out.push(value);
    return out;
  }
  if (typeof value === 'number') return out;
  if (Array.isArray(value)) {
    for (const v of value.slice(0, 60)) collectStrings(v, depth - 1, out);
    return out;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value).slice(0, 60)) {
      if (/url|image|poster|href|slug|id$/i.test(k)) continue;
      collectStrings(v, depth - 1, out);
    }
  }
  return out;
}

export function listingUrl(citySlug) {
  return `https://www.district.in/movies/${citySlug}-movie-tickets`;
}

export function movieUrlFor(title, citySlug, movieId) {
  return `https://www.district.in/movies/${slugify(title)}-movie-tickets-in-${citySlug}-${movieId}`;
}

/**
 * Parse a District city listing page (server-rendered __NEXT_DATA__).
 * Returns movies with status TICKETS_OPEN (in the now-showing rails) or COMING_SOON.
 */
export function parseDistrictListing(html, { city, citySlug }) {
  const next = extractNextData(html);
  if (!next) return { ok: false, error: 'no __NEXT_DATA__ payload on page' };
  const data = next?.props?.pageProps?.data;
  if (!data) return { ok: false, error: 'pageProps.data missing in __NEXT_DATA__' };

  const movies = new Map();
  const rails = data?.serverState?.EDSResponse?.rails || [];

  for (const rail of rails) {
    for (const item of rail?.items || []) {
      const md = item?.ItemDetails?.MovieData;
      if (!md?.movie_id || !md?.name) continue;
      const id = `MV${md.movie_id}`;
      const variants = Array.isArray(md.movie_variants) ? md.movie_variants : [];
      movies.set(id, {
        id,
        platform: 'district',
        city,
        title: String(md.name).trim(),
        status: 'TICKETS_OPEN',
        url: movieUrlFor(md.name, citySlug, id),
        languages: uniq([
          ...(Array.isArray(md.languages) ? md.languages : []),
          ...variants.map((v) => v?.language),
        ]),
        formats: uniq(variants.map((v) => v?.format)),
        releaseDate: md.release_date
          ? new Date(Number(md.release_date) * 1000).toISOString().slice(0, 10)
          : null,
        genres: Array.isArray(md.genres) ? md.genres : [],
      });
    }
  }

  const upcoming =
    data?.footerSeoData?.items?.flatMap(
      (fi) => fi?.configs?.upcoming_movies_list?.place_holder_data || []
    ) || [];
  for (const u of upcoming) {
    if (!u?.id || !u?.title) continue;
    const id = `MV${u.id}`;
    if (movies.has(id)) continue;
    movies.set(id, {
      id,
      platform: 'district',
      city,
      title: String(u.title).trim(),
      status: 'COMING_SOON',
      url: movieUrlFor(u.title, citySlug, id),
      languages: [],
      formats: [],
      releaseDate: null,
      genres: [],
    });
  }

  const list = [...movies.values()];
  return {
    ok: true,
    movies: list,
    openCount: list.filter((m) => m.status === 'TICKETS_OPEN').length,
    upcomingCount: list.filter((m) => m.status === 'COMING_SOON').length,
    railCount: rails.length,
  };
}

/**
 * Parse a District movie page: show dates, cinemas, sessions, prices and per-session formats.
 */
export function parseDistrictMoviePage(html, url) {
  const next = extractNextData(html);
  if (!next) return { ok: false, error: 'no __NEXT_DATA__ payload on movie page' };
  const data = next?.props?.pageProps?.data || {};
  const ss = data?.serverState || {};
  const contents = ss.movieContents || {};
  const firstContent = Object.values(contents)[0] || {};

  let title = firstContent.name || data?.name || '';
  const showDates = new Set();
  const sessions = [];
  let minTicketPrice = null;
  let isReleased = Boolean(firstContent.isReleased);

  for (const bucket of Object.values(ss.movieSessions || {})) {
    if (!bucket || typeof bucket !== 'object') continue;
    const meta = bucket.meta || {};
    if (meta?.movie?.name) title = meta.movie.name;
    if (typeof meta?.isReleased === 'boolean') isReleased = meta.isReleased;
    if (typeof meta?.minTicketPrice === 'number' && meta.minTicketPrice > 0) {
      minTicketPrice =
        minTicketPrice === null ? meta.minTicketPrice : Math.min(minTicketPrice, meta.minTicketPrice);
    }
    for (const d of meta.showDates || []) showDates.add(d);

    const cinemas = [
      ...(bucket?.pageData?.nearbyCinemas || []),
      ...(bucket?.pageData?.farCinemas || []),
    ];
    for (const cinema of cinemas) {
      const info = cinema?.cinemaInfo || {};
      const cinemaName = info.name || info.label || '';
      if (!cinemaName) continue;
      for (const s of cinema.sessions || []) {
        const areas = Array.isArray(s.areas) ? s.areas : [];
        const prices = areas.map((a) => Number(a.price)).filter((p) => p > 0);
        const timeText =
          s.showTimeText || (s.showTimeLocal ? String(s.showTimeLocal).slice(11, 16) : '');
        const formats = formatTags(
          collectStrings(s, 3),
          cinemaName,
          areas.map((a) => `${a?.areaName || ''} ${a?.name || ''} ${a?.category || ''}`)
        );
        sessions.push({
          cinema: cinemaName,
          cinemaAddress: info.address || '',
          date: s.showDate || meta.selectedShowDate || '',
          time: timeText,
          iso: s.showTimeISO || '',
          minPrice: prices.length ? Math.round(Math.min(...prices)) : null,
          maxPrice: prices.length ? Math.round(Math.max(...prices)) : null,
          seatsAvailable: areas.reduce((a, x) => a + (Number(x.sAvail) || 0), 0),
          seatsTotal: areas.reduce((a, x) => a + (Number(x.sTotal) || 0), 0),
          formats,
        });
      }
    }
  }

  const sessionPrices = sessions.map((s) => s.minPrice).filter((p) => typeof p === 'number' && p > 0);
  if (sessionPrices.length) {
    const fromSessions = Math.min(...sessionPrices);
    minTicketPrice = minTicketPrice === null ? fromSessions : Math.min(minTicketPrice, fromSessions);
  }

  const movieFormats = uniq([
    ...formatTags(
      (firstContent.languageFormatGroups || []).map(
        (g) => `${g?.language || ''} ${g?.format || ''} ${g?.lang || ''}`
      ),
      firstContent.format,
      firstContent.formats
    ),
    ...sessions.flatMap((s) => s.formats),
  ]);

  return {
    ok: true,
    platform: 'district',
    url,
    title,
    isReleased,
    ticketsOpen: sessions.length > 0 || showDates.size > 0,
    showDates: [...showDates].sort(),
    minTicketPrice: minTicketPrice ? Math.round(minTicketPrice) : null,
    movieFormats,
    sessionCount: sessions.length,
    sessions,
  };
}

/**
 * Fetch the city listing. Plain HTTP first (cheap), Chromium only if the plain
 * request is blocked. Every attempt is recorded so failures are explainable.
 */
export async function fetchDistrictListing({ city, citySlug }, { useBrowser = true } = {}) {
  const url = listingUrl(citySlug);
  const attempts = [];
  const httpRes = await fetchHtml(url);
  attempts.push({ method: 'http', status: httpRes.status, blocked: looksBlocked(httpRes) });
  if (!looksBlocked(httpRes)) {
    const parsed = parseDistrictListing(httpRes.text, { city, citySlug });
    return { ...parsed, platform: 'district', city, url, attempts, method: 'http' };
  }

  if (useBrowser) {
    log(`[district] http ${httpRes.status} blocked, trying Chromium`);
    const brRes = await fetchRenderedHtml(url, { waitMs: 6000 });
    attempts.push({
      method: `browser-${browserMode()}`,
      status: brRes.status,
      blocked: !brRes.ok,
      error: brRes.error || brRes.navError || null,
    });
    if (brRes.ok) {
      const parsed = parseDistrictListing(brRes.text, { city, citySlug });
      return { ...parsed, platform: 'district', city, url, attempts, method: 'browser', title: brRes.title };
    }
  }

  return {
    ok: false,
    platform: 'district',
    city,
    url,
    attempts,
    error: attempts.map((a) => `${a.method}:${a.status}${a.error ? ` ${a.error}` : ''}`).join(' | '),
    movies: [],
  };
}

export async function fetchDistrictMovie(url, { useBrowser = true } = {}) {
  const attempts = [];
  const httpRes = await fetchHtml(url);
  attempts.push({ method: 'http', status: httpRes.status, blocked: looksBlocked(httpRes) });
  if (!looksBlocked(httpRes)) {
    const parsed = parseDistrictMoviePage(httpRes.text, url);
    return { ...parsed, attempts, method: 'http' };
  }

  if (useBrowser) {
    const brRes = await fetchRenderedHtml(url, { waitMs: 6000 });
    attempts.push({
      method: 'browser',
      status: brRes.status,
      blocked: !brRes.ok,
      error: brRes.error || brRes.navError || null,
    });
    if (brRes.ok) {
      const parsed = parseDistrictMoviePage(brRes.text, url);
      return { ...parsed, attempts, method: 'browser' };
    }
  }

  return {
    ok: false,
    platform: 'district',
    url,
    attempts,
    error: attempts.map((a) => `${a.method}:${a.status}${a.error ? ` ${a.error}` : ''}`).join(' | '),
    sessions: [],
    showDates: [],
  };
}
