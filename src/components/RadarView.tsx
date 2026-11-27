import { useMemo, useState } from 'react';
import {
  RefreshCw,
  Search,
  ExternalLink,
  BellPlus,
  Clock,
  Info,
  Play,
} from 'lucide-react';
import type { CityInfo, CityScanResponse, MovieItem, MonitorRunReport } from '../types';

interface RadarViewProps {
  cities: CityInfo[];
  selectedCity: string;
  onSelectCity: (city: string) => void;
  scan: CityScanResponse | null;
  scanning: boolean;
  onRefreshScan: () => void;
  onInspectMovie: (movie: MovieItem) => void;
  onQuickTrack: (movie: MovieItem) => void;
  onRunMonitorNow: () => void;
  runningMonitor: boolean;
  lastRunReport: MonitorRunReport | null;
}

export function RadarView({
  cities,
  selectedCity,
  onSelectCity,
  scan,
  scanning,
  onRefreshScan,
  onInspectMovie,
  onQuickTrack,
  onRunMonitorNow,
  runningMonitor,
  lastRunReport,
}: RadarViewProps) {
  const [platformFilter, setPlatformFilter] = useState<'all' | 'district' | 'bookmyshow'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'TICKETS_OPEN' | 'COMING_SOON'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredMovies = useMemo(() => {
    const list = scan?.movies || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((m) => {
      if (platformFilter !== 'all' && m.platform !== platformFilter) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (q) {
        const hay = `${m.title} ${m.languages.join(' ')} ${m.formats.join(' ')} ${m.genres.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scan, platformFilter, statusFilter, searchQuery]);

  const openTotal = (scan?.movies || []).filter((m) => m.status === 'TICKETS_OPEN').length;
  const upcomingTotal = (scan?.movies || []).filter((m) => m.status === 'COMING_SOON').length;

  return (
    <div className="space-y-6">
      {/* Page heading & live scan controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Live Ticket Availability Radar
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect which movies have open bookings right now across District and BookMyShow,
            then track any title or city automatically.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRunMonitorNow}
            disabled={runningMonitor}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className={`h-3.5 w-3.5 ${runningMonitor ? 'animate-pulse' : ''}`} />
            {runningMonitor ? 'Running Cron Check…' : 'Test Cron Cycle'}
          </button>
          <button
            type="button"
            onClick={onRefreshScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning…' : 'Scan Live Now'}
          </button>
        </div>
      </div>

      {/* City Selector Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {cities.map((c) => {
          const active = c.name === selectedCity;
          return (
            <button
              key={c.name}
              type="button"
              onClick={() => onSelectCity(c.name)}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      {/* Structured Metrics Row (single-elevation hairline divider strip) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white">
        <div className="p-4">
          <p className="text-xs text-slate-500">District · Tickets Open</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {scanning && !scan ? '—' : scan?.district.openCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-emerald-700">
            {scan?.district.liveStatus === 'live'
              ? 'Live SSR verified'
              : scan?.district.error || 'Waiting for scan'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500">BookMyShow · Tracked Open</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {scanning && !scan ? '—' : scan?.bookmyshow.openCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {scan?.bookmyshow.liveStatus?.startsWith('live')
              ? 'Live scrape active'
              : 'Synced via GitHub Actions Playwright'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500">Combined Open / Upcoming</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {scanning && !scan ? '—' : `${openTotal} / ${upcomingTotal}`}
          </p>
          <p className="mt-1 text-xs text-slate-500">{selectedCity} market</p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500">Last Scan Timestamp</p>
          <p className="mt-1.5 text-base font-medium font-mono tabular-nums text-slate-900">
            {scan?.fetchedAt
              ? new Date(scan.fetchedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })
              : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Cron cadence: every 5 min</p>
        </div>
      </div>

      {/* Monitor run feedback banner if triggered */}
      {lastRunReport && (
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">
              Monitor Cycle Finished
            </p>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {new Date(lastRunReport.completedAt).toLocaleTimeString()}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Scanned {lastRunReport.scanSummary.length} city/platform feeds ·{' '}
            <span className="font-medium text-slate-900">
              {lastRunReport.newlyOpenedCount} newly opened movies
            </span>{' '}
            ·{' '}
            <span className="font-medium text-slate-900">
              {lastRunReport.alertMatchCount} watchlist alert matches
            </span>
            . State saved to <code className="font-mono">data/ticket_state.json</code> for
            deduplication.
          </p>
        </div>
      )}

      {/* BookMyShow Cloudflare transparency note */}
      {scan?.bookmyshow.liveStatus === 'cloudflare_cached' && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p className="leading-relaxed">
            <span className="font-medium text-slate-900">District is streaming 100% live</span>{' '}
            directly over HTTP SSR. BookMyShow enforces Cloudflare JS verification on direct cloud
            HTTP requests, so this preview shows your latest synced BookMyShow snapshot while your{' '}
            <code className="font-mono text-slate-800">.github/workflows/check_tickets.yml</code>{' '}
            cron runs Playwright Chromium every 5 minutes to scrape BookMyShow live.
          </p>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Platform Segmented Filter */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
            {(
              [
                ['all', 'All Platforms'],
                ['district', 'District'],
                ['bookmyshow', 'BookMyShow'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPlatformFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  platformFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Status Segmented Filter */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
            {(
              [
                ['all', 'All Status'],
                ['TICKETS_OPEN', 'Tickets Open'],
                ['COMING_SOON', 'Coming Soon'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Search Box */}
        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, language, IMAX…"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
          />
        </div>
      </div>

      {/* High-Density Movies Data Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Movie</th>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Booking Status</th>
                <th className="px-4 py-3">Languages &amp; Formats</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {scanning && !scan ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="h-14">
                    <td className="px-4 py-3" colSpan={5}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : filteredMovies.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-500">
                    No movies match your current filters in {selectedCity}. Try clearing search or
                    running a fresh live scan.
                  </td>
                </tr>
              ) : (
                filteredMovies.map((movie) => (
                  <tr
                    key={`${movie.platform}-${movie.id}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{movie.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {[
                          movie.genres.slice(0, 2).join(', '),
                          movie.censor,
                          movie.durationMins ? `${movie.durationMins}m` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || movie.city}
                      </div>
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-xs font-medium text-slate-700">
                      {movie.platform === 'district' ? 'District' : 'BookMyShow'}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-xs">
                      <span
                        className={
                          movie.status === 'TICKETS_OPEN'
                            ? 'font-medium text-emerald-700'
                            : 'font-medium text-amber-700'
                        }
                      >
                        {movie.status === 'TICKETS_OPEN' ? 'Tickets Open' : 'Coming Soon'}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                      <div className="truncate">
                        {movie.languages.length > 0 ? movie.languages.join(', ') : 'All languages'}
                      </div>
                      {movie.formats.length > 0 && (
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                          {movie.formats.join(' / ')}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectMovie(movie)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          {movie.platform === 'district' ? 'Showtimes' : 'Details'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickTrack(movie)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-rose-300 hover:text-rose-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <BellPlus className="h-3.5 w-3.5" />
                          Alert
                        </button>
                        <a
                          href={movie.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${movie.title} booking page`}
                          className="inline-flex items-center rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
