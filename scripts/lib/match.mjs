import { formatMatches, formatTags, wantedFormats } from './formats.mjs';
import { minutesOfDay, timeWindowOf, titleMatches, uniq } from './util.mjs';

/**
 * Decide whether one watch matches one movie's evidence.
 *
 * evidence = {
 *   platform, city, title, url, ticketsOpen,
 *   sessions: [{cinema, cinemaAddress, date, time, minPrice, formats[]}],
 *   movieFormats: [],
 *   pageSignals: {formats[], times[], cinemas[]} | undefined
 * }
 */
export function evaluateWatch(watch, evidence) {
  const result = {
    matched: false,
    watchId: watch.id || watch.movie,
    platform: evidence.platform,
    title: evidence.title,
    url: evidence.url,
    city: evidence.city,
    reasons: [],
    caveats: [],
    sessions: [],
    showDates: evidence.showDates || [],
    minPrice: null,
  };

  if (!evidence.ticketsOpen) {
    result.reasons.push('tickets are not open yet');
    return result;
  }
  if (!titleMatches(watch.movie, evidence.title)) {
    result.reasons.push(`title "${evidence.title}" does not match "${watch.movie}"`);
    return result;
  }

  const wanted = wantedFormats(watch.formats);
  const windows = (watch.timeWindow ? [].concat(watch.timeWindow) : []).map((w) => String(w).toLowerCase());
  const theatres = (watch.theatres || []).map((t) => String(t).toLowerCase());
  const movieTags = uniq([...(evidence.movieFormats || []), ...((evidence.pageSignals?.formats) || [])]);

  const passes = (session) => {
    // A session's own format wins; movie-level formats are only a fallback when the
    // session carries no format of its own.
    const ownTags = session.formats || [];
    const tags = ownTags.length ? ownTags : movieTags;
    if (wanted.length && !formatMatches(tags, wanted)) return 'format';
    if (windows.length) {
      const mins = minutesOfDay(session.time);
      const win = timeWindowOf(mins);
      if (!win || !windows.includes(win)) return 'time';
    }
    if (theatres.length) {
      const hay = `${session.cinema || ''} ${session.cinemaAddress || ''}`.toLowerCase();
      if (!theatres.some((t) => hay.includes(t))) return 'theatre';
    }
    if (typeof watch.maxPrice === 'number' && watch.maxPrice > 0) {
      if (typeof session.minPrice !== 'number' || session.minPrice > watch.maxPrice) return 'price';
    }
    return null;
  };

  const sessions = Array.isArray(evidence.sessions) ? evidence.sessions : [];

  if (sessions.length > 0) {
    const failing = new Map();
    for (const s of sessions) {
      const failed = passes(s);
      if (!failed) result.sessions.push(s);
      else failing.set(failed, (failing.get(failed) || 0) + 1);
    }
    if (result.sessions.length > 0) {
      result.matched = true;
      result.reasons.push(`${result.sessions.length} showtime(s) match every filter`);
    } else {
      result.reasons.push(
        `showtimes exist but none pass: ${[...failing.entries()].map(([k, v]) => `${k} (${v})`).join(', ')}`
      );
    }
  } else if (evidence.pageSignals) {
    // BookMyShow: page-level evidence only, so verify what the page can prove.
    const signals = evidence.pageSignals;
    const unverifiable = [];
    if (wanted.length && !formatMatches(uniq([...(signals.formats || []), ...movieTags]), wanted)) {
      result.reasons.push(`page does not show the wanted format (${wanted.join('/')})`);
      return result;
    }
    if (windows.length) {
      const okTimes = (signals.times || []).filter((t) => windows.includes(timeWindowOf(minutesOfDay(t))));
      if (okTimes.length === 0) {
        result.reasons.push(`no showtime on page inside ${windows.join('/')}`);
        return result;
      }
    }
    if (theatres.length) {
      const hay = (signals.cinemas || []).join(' ').toLowerCase();
      if (!theatres.some((t) => hay.includes(t))) {
        result.reasons.push(`no listed cinema matches ${theatres.join('/')}`);
        return result;
      }
    }
    if (typeof watch.maxPrice === 'number' && watch.maxPrice > 0) unverifiable.push('price');
    result.matched = true;
    result.reasons.push('page-level evidence satisfies the filters');
    result.caveats.push(
      'BookMyShow check is page-level: the format/time/theatre appear on the page, exact seat map and price were not verified.'
    );
    if (unverifiable.length) result.caveats.push(`could not verify: ${unverifiable.join(', ')}`);
  } else if (wanted.length || windows.length || theatres.length || watch.maxPrice) {
    result.reasons.push('tickets are listed as open but no showtime data was available to check the filters');
  } else {
    result.matched = true;
    result.reasons.push('tickets are listed as open');
  }

  if (result.sessions.length) {
    const prices = result.sessions.map((s) => s.minPrice).filter((p) => typeof p === 'number');
    result.minPrice = prices.length ? Math.min(...prices) : null;
    result.showDates = uniq(result.sessions.map((s) => s.date)).sort();
  }
  return result;
}

export { formatTags };
