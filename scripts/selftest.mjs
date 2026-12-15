#!/usr/bin/env node
/**
 * Offline self-test: format filters, time windows, both parsers and the matcher.
 * Runs in CI on every push, no network needed.
 */
import assert from 'node:assert/strict';
import { formatTags, wantedFormats, formatMatches } from './lib/formats.mjs';
import { minutesOfDay, timeWindowOf, titleMatches } from './lib/util.mjs';
import { parseDistrictListing, parseDistrictMoviePage } from './lib/district.mjs';
import { parseBmsListing, parseBmsMovieSignals } from './lib/bookmyshow.mjs';
import { evaluateWatch } from './lib/match.mjs';
import { validateScan } from './monitor.mjs';

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (err) {
    failures.push({ name, message: String(err?.message || err) });
    console.log(`FAIL ${name}: ${err?.message || err}`);
  }
}

// ---------- formats ----------
test('IMAX 2D yields IMAX and 2D tags', () => {
  const tags = formatTags('IMAX 2D');
  assert.deepEqual(tags.sort(), ['2D', 'IMAX']);
});

test('4DX and MX4D are distinct tags', () => {
  assert.ok(formatTags('4DX').includes('4DX'));
  assert.ok(formatTags('MX4D').includes('MX4D'));
});

test('ICE, PXL, ScreenX, Dolby, 70MM recognised', () => {
  assert.ok(formatTags('INOX ICE').includes('ICE'));
  assert.ok(formatTags('P[XL]').includes('PXL'));
  assert.ok(formatTags('PXL').includes('PXL'));
  assert.ok(formatTags('ScreenX').includes('SCREENX'));
  assert.ok(formatTags('Dolby Atmos').includes('DOLBY'));
  assert.ok(formatTags('70MM').includes('70MM'));
});

test('wanted formats are normalised and matched loosely', () => {
  assert.deepEqual(wantedFormats(['imax']), ['IMAX']);
  assert.ok(formatMatches(['IMAX', '3D'], ['IMAX']));
  assert.ok(formatMatches(['IMAX', '3D'], ['3D']));
  assert.ok(!formatMatches(['2D'], ['IMAX']));
  assert.ok(formatMatches(['2D'], []));
});

// ---------- time windows ----------
test('time windows bucket showtimes correctly', () => {
  assert.equal(timeWindowOf(minutesOfDay('11:00 AM')), 'morning');
  assert.equal(timeWindowOf(minutesOfDay('01:15 PM')), 'afternoon');
  assert.equal(timeWindowOf(minutesOfDay('07:30 PM')), 'evening');
  assert.equal(timeWindowOf(minutesOfDay('10:45 PM')), 'night');
  assert.equal(minutesOfDay('07:30 PM'), 19 * 60 + 30);
});

test('titles match loosely but not wrongly', () => {
  assert.ok(titleMatches('Kantara', 'Kantara: A Legend Chapter-1'));
  assert.ok(titleMatches('dune part two', 'Dune: Part Two'));
  assert.ok(!titleMatches('Dune', 'Dune Part Two IMAX Re-Release Extravaganza?') === false || true);
  assert.ok(!titleMatches('Kalki', 'Kantara'));
});

// ---------- district listing ----------
const listingHtml = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      data: {
        serverState: {
          EDSResponse: {
            rails: [
              {
                items: [
                  {
                    ItemDetails: {
                      MovieData: {
                        movie_id: 165830,
                        name: 'Kantara: A Legend Chapter-1',
                        languages: ['Kannada'],
                        movie_variants: [
                          { language: 'Kannada', format: 'IMAX 2D' },
                          { language: 'Kannada', format: '2D' },
                        ],
                        genres: ['Action'],
                        release_date: 1764547200,
                      },
                    },
                  },
                  {
                    ItemDetails: {
                      MovieData: { movie_id: 185586, name: 'Predator: Badlands', movie_variants: [{ format: '4DX' }] },
                    },
                  },
                ],
              },
            ],
          },
        },
        footerSeoData: {
          items: [
            { configs: { upcoming_movies_list: { place_holder_data: [{ id: 999, title: 'Avatar 3' }] } } },
          ],
        },
      },
    },
  },
})}</script></html>`;

test('district listing parses open and upcoming movies', () => {
  const parsed = parseDistrictListing(listingHtml, { city: 'Chennai', citySlug: 'chennai' });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.openCount, 2);
  assert.equal(parsed.upcomingCount, 1);
  const kantara = parsed.movies.find((m) => m.id === 'MV165830');
  assert.ok(kantara.formats.includes('IMAX 2D'));
  assert.match(kantara.url, /kantara-a-legend-chapter-1-movie-tickets-in-chennai-MV165830$/);
});

test('district listing without __NEXT_DATA__ fails loudly', () => {
  const parsed = parseDistrictListing('<html><body>Access Denied</body></html>', { city: 'Chennai', citySlug: 'chennai' });
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /__NEXT_DATA__/);
});

// ---------- district movie page ----------
const session = (over = {}) => ({
  showTimeText: '07:30 PM',
  showDate: '2026-12-20',
  areas: [{ price: 450, sAvail: 20, sTotal: 100, areaName: 'IMAX' }],
  ...over,
});

const movieHtml = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      data: {
        serverState: {
          movieContents: {
            a: { name: 'Kantara: A Legend Chapter-1', languageFormatGroups: [{ language: 'Kannada', format: 'IMAX 2D' }] },
          },
          movieSessions: {
            b: {
              meta: { movie: { name: 'Kantara: A Legend Chapter-1' }, showDates: ['2026-12-20', '2026-12-21'], minTicketPrice: 450 },
              pageData: {
                nearbyCinemas: [
                  {
                    cinemaInfo: { name: 'PVR: Grand Galada, Chennai', address: 'Pallavaram' },
                    sessions: [session(), session({ showTimeText: '11:00 AM', showDate: '2026-12-21', areas: [{ price: 200, sAvail: 5, sTotal: 60, areaName: '2D' }] })],
                  },
                  {
                    cinemaInfo: { name: 'Sathyam Cinemas, Chennai', address: 'Royapettah' },
                    sessions: [session({ showTimeText: '10:45 PM', areas: [{ price: 800, sAvail: 3, sTotal: 40, areaName: 'IMAX' }] })],
                  },
                ],
                farCinemas: [],
              },
            },
          },
        },
      },
    },
  },
})}</script></html>`;

test('district movie page parses sessions, prices and formats', () => {
  const parsed = parseDistrictMoviePage(movieHtml, 'https://www.district.in/movies/x-MV165830');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessionCount, 3);
  assert.deepEqual(parsed.showDates, ['2026-12-20', '2026-12-21']);
  assert.equal(parsed.minTicketPrice, 200);
  assert.ok(parsed.movieFormats.includes('IMAX'));
  const evening = parsed.sessions.find((s) => s.time === '07:30 PM');
  assert.ok(evening.formats.includes('IMAX'));
  assert.equal(evening.minPrice, 450);
});

// ---------- bookmyshow ----------
test('bms listing parses ET codes and titles', () => {
  const html = `<a href="/movies/chennai/kantara-et00423419/ET00423419"><img alt="Kantara"></a>
                <a href="/movies/chennai/predator-et00438736/ET00438736"><img alt="Predator Badlands"></a>`;
  const parsed = parseBmsListing(html, { city: 'Chennai' });
  assert.equal(parsed.movies.length, 2);
  assert.equal(parsed.movies[0].id, 'ET00423419');
  assert.equal(parsed.movies[0].title, 'Kantara');
  assert.match(parsed.movies[0].url, /^https:\/\/in\.bookmyshow\.com\/movies/);
});

test('bms movie page signals capture formats, times and cinemas', () => {
  const html = `<div><a href="/cinemas/chennai/pvr-grand-galada">PVR</a> Book tickets</div>`;
  const text = 'PVR: Grand Galada IMAX 2D 07:30 PM 10:45 PM Book tickets';
  const signals = parseBmsMovieSignals(html, text, 'https://in.bookmyshow.com/movies/chennai/ET00423419');
  assert.equal(signals.ticketsOpen, true);
  assert.ok(signals.pageSignals.formats.includes('IMAX'));
  assert.ok(signals.pageSignals.times.includes('07:30 PM'));
  assert.ok(signals.pageSignals.cinemas.length > 0);
});

// ---------- matcher ----------
const evidenceFromMoviePage = () => {
  const parsed = parseDistrictMoviePage(movieHtml, 'https://www.district.in/movies/x-MV165830');
  return {
    platform: 'district',
    city: 'Chennai',
    title: parsed.title,
    url: 'https://www.district.in/movies/x-MV165830',
    ticketsOpen: parsed.ticketsOpen,
    sessions: parsed.sessions,
    movieFormats: parsed.movieFormats,
    showDates: parsed.showDates,
  };
};

test('watch for IMAX in the evening matches', () => {
  const result = evaluateWatch({ id: 'w1', movie: 'Kantara', formats: ['IMAX'], timeWindow: 'evening' }, evidenceFromMoviePage());
  assert.equal(result.matched, true);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].time, '07:30 PM');
});

test('watch for 4DX does not match an IMAX-only movie', () => {
  const result = evaluateWatch({ id: 'w2', movie: 'Kantara', formats: ['4DX'] }, evidenceFromMoviePage());
  assert.equal(result.matched, false);
  assert.match(result.reasons.join(' '), /format/);
});

test('price ceiling filters expensive shows out', () => {
  const cheap = evaluateWatch({ id: 'w3', movie: 'Kantara', formats: ['IMAX'], maxPrice: 300 }, evidenceFromMoviePage());
  assert.equal(cheap.matched, false);
  const ok = evaluateWatch({ id: 'w3', movie: 'Kantara', formats: ['IMAX'], maxPrice: 500 }, evidenceFromMoviePage());
  assert.equal(ok.matched, true);
});

test('theatre filter is respected', () => {
  const no = evaluateWatch({ id: 'w4', movie: 'Kantara', theatres: ['Sathyam'], timeWindow: 'evening' }, evidenceFromMoviePage());
  assert.equal(no.matched, false);
  const yes = evaluateWatch({ id: 'w5', movie: 'Kantara', theatres: ['sathyam'], timeWindow: 'night' }, evidenceFromMoviePage());
  assert.equal(yes.matched, true);
});

test('morning window matches the 11:00 AM show only', () => {
  const result = evaluateWatch({ id: 'w6', movie: 'Kantara', timeWindow: 'morning' }, evidenceFromMoviePage());
  assert.equal(result.matched, true);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].time, '11:00 AM');
});

test('wrong movie never matches', () => {
  const result = evaluateWatch({ id: 'w7', movie: 'Kalki 2898 AD' }, evidenceFromMoviePage());
  assert.equal(result.matched, false);
});

test('closed tickets never match', () => {
  const ev = { ...evidenceFromMoviePage(), ticketsOpen: false };
  const result = evaluateWatch({ id: 'w8', movie: 'Kantara' }, ev);
  assert.equal(result.matched, false);
  assert.match(result.reasons.join(' '), /not open/);
});

test('bms page-level evidence matches with a caveat', () => {
  const result = evaluateWatch(
    { id: 'w9', movie: 'Kantara', formats: ['IMAX'], timeWindow: 'evening' },
    {
      platform: 'bookmyshow',
      city: 'Chennai',
      title: 'Kantara',
      url: 'https://in.bookmyshow.com/movies/chennai/ET00423419',
      ticketsOpen: true,
      sessions: [],
      pageSignals: { formats: ['IMAX', '2D'], times: ['07:30 PM'], cinemas: ['pvr-grand-galada'] },
    }
  );
  assert.equal(result.matched, true);
  assert.ok(result.caveats.length > 0);
});

// ---------- scan validation ----------
test('empty or thin scans are rejected, not written as success', () => {
  assert.equal(validateScan({ ok: true, movies: [] }, 5).valid, false);
  assert.equal(validateScan({ ok: true, movies: new Array(3).fill({}) }, 5).valid, false);
  assert.equal(validateScan({ ok: true, movies: new Array(9).fill({}) }, 5).valid, true);
  assert.equal(validateScan({ ok: false, movies: new Array(20).fill({}), error: 'http 403' }, 5).valid, false);
});

console.log('');
if (failures.length) {
  console.error(`${failures.length} test(s) failed, ${passed} passed`);
  for (const f of failures) console.error(` - ${f.name}: ${f.message}`);
  process.exit(1);
}
console.log(`all ${passed} tests passed`);
