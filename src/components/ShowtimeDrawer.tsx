import { useEffect, useState } from 'react';
import { X, ExternalLink, MapPin, Calendar, BellPlus, Loader2 } from 'lucide-react';
import type { MovieItem, MovieShowtimesResponse } from '../types';

interface ShowtimeDrawerProps {
  movie: MovieItem | null;
  onClose: () => void;
  onTrackMovie: (movie: MovieItem) => void;
}

export function ShowtimeDrawer({ movie, onClose, onTrackMovie }: ShowtimeDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<MovieShowtimesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('ALL');

  useEffect(() => {
    if (!movie) return;
    setSelectedDate('ALL');
    setError(null);

    if (movie.platform !== 'district') {
      setData(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetch(`/api/showtimes?url=${encodeURIComponent(movie.url)}`)
      .then((r) => r.json())
      .then((json: MovieShowtimesResponse) => {
        if (cancelled) return;
        if (!json.ok) {
          setError(json.error || 'Could not load showtimes.');
          setData(null);
        } else {
          setData(json);
          if (json.showDates && json.showDates.length > 0) {
            setSelectedDate(json.showDates[0]);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Network error loading showtimes.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [movie]);

  if (!movie) return null;

  const visibleCinemas = (data?.cinemas || [])
    .map((cinema) => ({
      ...cinema,
      sessions:
        selectedDate === 'ALL'
          ? cinema.sessions
          : cinema.sessions.filter((s) => !s.date || s.date === selectedDate),
    }))
    .filter((c) => c.sessions.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col bg-white border-l border-slate-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{movie.platform === 'district' ? 'District' : 'BookMyShow'}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.city}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  movie.status === 'TICKETS_OPEN'
                    ? 'font-medium text-emerald-700'
                    : 'font-medium text-amber-700'
                }
              >
                {movie.status === 'TICKETS_OPEN' ? 'Tickets Open' : 'Coming Soon'}
              </span>
            </div>
            <h2 className="mt-1 truncate text-xl font-semibold text-slate-900">
              {movie.title}
            </h2>
            {(movie.languages.length > 0 || movie.formats.length > 0) && (
              <p className="mt-1 text-xs text-slate-500">
                {[movie.languages.join(', '), movie.formats.join(', '), movie.censor]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close showtimes drawer"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3">
          <div className="flex items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
            {data?.minTicketPrice ? (
              <span>From ₹{data.minTicketPrice}</span>
            ) : null}
            {data?.showDates?.length ? (
              <span>{data.showDates.length} booking dates open</span>
            ) : null}
            {data?.cinemas?.length ? (
              <span>{data.cinemas.length} theatres</span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onTrackMovie(movie)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <BellPlus className="h-3.5 w-3.5" />
              Add Alert Rule
            </button>
            <a
              href={movie.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0"
            >
              Open Booking Page
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {movie.platform === 'bookmyshow' ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 leading-relaxed">
                <p className="font-medium text-slate-900">
                  BookMyShow live showtime scraping runs inside GitHub Actions
                </p>
                <p className="mt-1.5 text-xs text-slate-600">
                  BookMyShow enforces Cloudflare JS challenges on datacenter HTTP requests,
                  so live showtimes are checked continuously by Playwright Chromium inside{' '}
                  <code className="font-mono text-slate-800">
                    .github/workflows/check_tickets.yml
                  </code>
                  . You can add this movie to your watchlist to receive instant notifications
                  as soon as shows open, or open the direct BookMyShow page above.
                </p>
              </div>
              <div className="border-t border-slate-200 pt-4 text-xs text-slate-500">
                Direct BookMyShow link:{' '}
                <a
                  href={movie.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-rose-700 underline underline-offset-2 break-all"
                >
                  {movie.url}
                </a>
              </div>
            </div>
          ) : loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-rose-600" />
              <p className="mt-3 text-sm">Fetching live cinemas and showtimes from District…</p>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-800">
              {error}
            </div>
          ) : data && !data.ticketsOpen ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center">
              <p className="text-sm font-medium text-slate-900">
                No active showtimes published on District yet
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Add this title to your watchlist so the 5-minute GitHub Actions cron alerts you
                immediately when bookings drop.
              </p>
            </div>
          ) : data ? (
            <div className="space-y-5">
              {/* Open Dates selector */}
              {data.showDates.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-2">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Open Booking Dates</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDate('ALL')}
                      className={`rounded-md px-3 py-1.5 text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                        selectedDate === 'ALL'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      All ({data.showDates.length})
                    </button>
                    {data.showDates.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedDate(d)}
                        className={`rounded-md px-3 py-1.5 text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                          selectedDate === d
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Cinemas list */}
              {visibleCinemas.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
                  Booking dates are listed for this movie, but detailed show slots are loaded on
                  the selected date on District. Open the booking page above to pick seats.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                  {visibleCinemas.map((cinema) => (
                    <div key={cinema.name} className="py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            {cinema.name}
                          </h3>
                          {cinema.address && (
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span className="line-clamp-1">{cinema.address}</span>
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                          {cinema.sessions.length} shows
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {cinema.sessions.map((s, idx) => (
                          <a
                            key={`${s.date}-${s.time}-${idx}`}
                            href={movie.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex flex-col rounded-md border border-slate-200 bg-white px-3 py-1.5 hover:border-rose-400 hover:bg-rose-50/40 transition-colors"
                          >
                            <span className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                              {s.time}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              {s.minPrice ? `${s.currency}${s.minPrice}` : 'Live'}
                              {s.seatsTotal > 0 ? ` · ${s.seatsAvailable}/${s.seatsTotal}` : ''}
                            </span>
                          </a>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
