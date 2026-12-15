import { fetchHtml, looksBlocked } from './http.mjs';
import { browserMode, fetchRenderedHtml } from './browser.mjs';
import { formatTags } from './formats.mjs';
import { log, uniq } from './util.mjs';

const CHAINS = [
  'PVR', 'INOX', 'Sathyam', 'Rohini', 'AGS', 'SPI', 'Devi', 'Ganga', 'Albert', 'Casino',
  'Kamala', 'Udhayam', 'Vettri', 'Rakki', 'Ega', 'Kasi', 'Cinepolis', 'MovieMax',
];

function cleanTitle(raw) {
  const t = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^Book\s+/i, '')
    .trim();
  if (!t || t.length < 2) return '';
  if (/^[:(]/.test(t)) return '';
  return t;
}

/** Parse a BookMyShow listing page (works on both raw HTML and rendered DOM HTML). */
export function parseBmsListing(html, { city }) {
  const movies = new Map();
  const anchorRe = /<a[^>]+href=["']([^"']*\/movies\/[^"']*?(ET\d+)[^"']*)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi;
  let m;
  while ((m = anchorRe.exec(String(html || ''))) !== null) {
    const href = m[1];
    const code = m[2].toUpperCase();
    const inner = m[3];
    if (movies.has(code)) continue;
    const altMatch = inner.match(/alt=["']([^"']{2,120})["']/i);
    const headingMatch = inner.match(/<(?:h[1-4]|span|div)[^>]*>([^<]{2,120})</i);
    const title = cleanTitle(altMatch?.[1] || headingMatch?.[1] || inner.replace(/<[^>]+>/g, ' '));
    if (!title) continue;
    movies.set(code, {
      id: code,
      platform: 'bookmyshow',
      city,
      title,
      status: /upcoming/i.test(href) ? 'COMING_SOON' : 'TICKETS_OPEN',
      url: href.startsWith('http') ? href : `https://in.bookmyshow.com${href}`,
      languages: [],
      formats: [],
    });
  }
  const list = [...movies.values()];
  return {
    ok: true,
    movies: list,
    openCount: list.filter((x) => x.status === 'TICKETS_OPEN').length,
    upcomingCount: list.filter((x) => x.status === 'COMING_SOON').length,
  };
}

export async function fetchBmsListing({ city, citySlug }, { useBrowser = true } = {}) {
  const url = `https://in.bookmyshow.com/explore/movies-${citySlug}`;
  const attempts = [];
  const httpRes = await fetchHtml(url);
  attempts.push({ method: 'http', status: httpRes.status, blocked: looksBlocked(httpRes) });
  if (!looksBlocked(httpRes)) {
    const parsed = parseBmsListing(httpRes.text, { city });
    if (parsed.movies.length > 0) {
      return { ...parsed, platform: 'bookmyshow', city, url, attempts, method: 'http' };
    }
    attempts[attempts.length - 1].note = 'page loaded but no movies parsed';
  }

  if (useBrowser) {
    log(`[bms] http ${httpRes.status} unusable, trying Chromium`);
    const brRes = await fetchRenderedHtml(url, { waitMs: 7000 });
    attempts.push({
      method: `browser-${browserMode()}`,
      status: brRes.status,
      blocked: !brRes.ok,
      error: brRes.error || brRes.navError || null,
    });
    if (brRes.ok) {
      const parsed = parseBmsListing(brRes.text, { city });
      return { ...parsed, platform: 'bookmyshow', city, url, attempts, method: 'browser', title: brRes.title };
    }
  }

  return {
    ok: false,
    platform: 'bookmyshow',
    city,
    url,
    attempts,
    error: attempts.map((a) => `${a.method}:${a.status}${a.error ? ` ${a.error}` : ''}`).join(' | '),
    movies: [],
  };
}

/**
 * BookMyShow movie page signals.
 * BMS renders showtimes client side and its markup changes often, so this reads
 * page-level evidence (formats present, showtimes present, cinema names) rather
 * than pretending to reconstruct exact sessions.
 */
export function parseBmsMovieSignals(html, pageText, url) {
  const text = `${pageText || ''} ${String(html || '').replace(/<[^>]+>/g, ' ')}`
    .replace(/\s+/g, ' ')
    .slice(0, 200000);
  const times = uniq((text.match(/\b\d{1,2}:\d{2}\s?(?:AM|PM)\b/gi) || []).map((t) => t.toUpperCase()));
  const cinemaRe = /\/cinemas\/([a-z0-9-]+)/gi;
  const cinemaSlugs = new Set();
  let cm;
  while ((cm = cinemaRe.exec(String(html || ''))) !== null) cinemaSlugs.add(cm[1]);
  const chainNames = CHAINS.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(text));
  const formats = formatTags(text);
  const ticketsOpen = times.length > 0 || /book\s*tickets|buy tickets/i.test(text);
  return {
    ok: true,
    platform: 'bookmyshow',
    url,
    ticketsOpen,
    showDates: [],
    sessions: [],
    movieFormats: formats,
    pageSignals: {
      formats,
      times: times.slice(0, 40),
      cinemas: [...cinemaSlugs, ...chainNames].slice(0, 40),
    },
  };
}

export async function fetchBmsMovieSignals(url, { useBrowser = true } = {}) {
  const attempts = [];
  const httpRes = await fetchHtml(url);
  attempts.push({ method: 'http', status: httpRes.status, blocked: looksBlocked(httpRes) });
  if (!looksBlocked(httpRes) && /showtime|Book tickets/i.test(httpRes.text)) {
    return { ...parseBmsMovieSignals(httpRes.text, '', url), attempts, method: 'http' };
  }
  if (useBrowser) {
    const brRes = await fetchRenderedHtml(url, { waitMs: 7000 });
    attempts.push({
      method: 'browser',
      status: brRes.status,
      blocked: !brRes.ok,
      error: brRes.error || brRes.navError || null,
    });
    if (brRes.ok) {
      return { ...parseBmsMovieSignals(brRes.text, brRes.pageText, url), attempts, method: 'browser' };
    }
  }
  return {
    ok: false,
    platform: 'bookmyshow',
    url,
    attempts,
    error: attempts.map((a) => `${a.method}:${a.status}${a.error ? ` ${a.error}` : ''}`).join(' | '),
    sessions: [],
    showDates: [],
  };
}
