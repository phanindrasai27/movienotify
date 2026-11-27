import { useState, type FormEvent } from 'react';
import { Trash2, Pause, Play, Plus, ExternalLink, Check } from 'lucide-react';
import type { CityInfo, MonitorConfig, MovieAlert, MovieItem } from '../types';

interface WatchlistViewProps {
  cities: CityInfo[];
  config: MonitorConfig;
  alerts: MovieAlert[];
  availableMovies: MovieItem[];
  onSaveConfig: (next: MonitorConfig) => Promise<void>;
  onCreateAlert: (payload: Partial<MovieAlert>) => Promise<void>;
  onTogglePauseAlert: (id: string, paused: boolean) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
}

const FORMAT_OPTIONS = ['', 'IMAX', 'IMAX 3D', '4DX', '3D', '2D', 'Dolby Atmos', 'ICE'];
const TIME_OPTIONS = [
  { value: '', label: 'Any Time' },
  { value: 'MORNING', label: 'Morning (5 AM – 12 PM)' },
  { value: 'AFTERNOON', label: 'Afternoon (12 PM – 4 PM)' },
  { value: 'EVENING', label: 'Evening (4 PM – 8 PM)' },
  { value: 'NIGHT', label: 'Night (After 8 PM)' },
];

export function WatchlistView({
  cities,
  config,
  alerts,
  availableMovies,
  onSaveConfig,
  onCreateAlert,
  onTogglePauseAlert,
  onDeleteAlert,
}: WatchlistViewProps) {
  const [mode, setMode] = useState<'movie' | 'url'>('movie');
  const [movieName, setMovieName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [city, setCity] = useState(cities[0]?.name || 'Chennai');
  const [platform, setPlatform] = useState<'both' | 'district' | 'bookmyshow'>('both');
  const [theatreKeyword, setTheatreKeyword] = useState('');
  const [format, setFormat] = useState('');
  const [timeSlot, setTimeSlot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savingCities, setSavingCities] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const toggleWatchedCity = async (cityName: string) => {
    setSavingCities(true);
    try {
      const exists = config.watchedCities.includes(cityName);
      const nextCities = exists
        ? config.watchedCities.filter((c) => c !== cityName)
        : [...config.watchedCities, cityName];
      await onSaveConfig({ ...config, watchedCities: nextCities });
    } finally {
      setSavingCities(false);
    }
  };

  const toggleWatchAll = async () => {
    setSavingCities(true);
    try {
      await onSaveConfig({
        ...config,
        watchAllNewOpenings: !config.watchAllNewOpenings,
      });
    } finally {
      setSavingCities(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'movie' && !movieName.trim()) return;
    if (mode === 'url' && !customUrl.trim()) return;

    const filters: string[] = [];
    if (format) filters.push(`FORMAT:${format}`);
    if (theatreKeyword.trim()) filters.push(`THEATRE:${theatreKeyword.trim()}`);
    if (timeSlot) filters.push(`TIME:${timeSlot}`);

    setSubmitting(true);
    try {
      await onCreateAlert({
        name: mode === 'movie' ? movieName.trim() : movieName.trim() || 'Custom Ticket Link',
        url: mode === 'url' ? customUrl.trim() : undefined,
        city,
        platform: mode === 'url' ? undefined : platform,
        filters,
      });
      setMovieName('');
      setCustomUrl('');
      setTheatreKeyword('');
      setFormat('');
      setTimeSlot('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Watchlist &amp; Auto-Opening Rules
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Get alerted automatically whenever any new movie opens in your cities, or define
          targeted alerts for specific movies, theatres, IMAX/3D formats, and time slots.
        </p>
      </div>

      {/* Section 1: City-wide Auto-Opening Monitor */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              City-Wide Newly Opened Ticket Detection
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Every 5 minutes, GitHub Actions compares live BookMyShow &amp; District listings
              against <code className="font-mono">data/ticket_state.json</code> and notifies you
              the moment a new movie opens bookings.
            </p>
          </div>
          <button
            type="button"
            disabled={savingCities}
            onClick={toggleWatchAll}
            className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              config.watchAllNewOpenings
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {config.watchAllNewOpenings ? 'Auto-Notify Enabled' : 'Auto-Notify Paused'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {cities.map((c) => {
            const active = config.watchedCities.includes(c.name);
            return (
              <button
                key={c.name}
                type="button"
                disabled={savingCities}
                onClick={() => toggleWatchedCity(c.name)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5" />}
                {c.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Create Specific Movie Alert */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Add Specific Movie or Direct URL Tracker
          </h2>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 self-start">
            <button
              type="button"
              onClick={() => setMode('movie')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'movie' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Movie Name (Both Apps)
            </button>
            <button
              type="button"
              onClick={() => setMode('url')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'url' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Direct BMS / District URL
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {mode === 'movie' ? (
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Movie Title (matches upcoming or now-showing)
                </label>
                <input
                  type="text"
                  list="radar-movie-suggestions"
                  required
                  value={movieName}
                  onChange={(e) => setMovieName(e.target.value)}
                  placeholder="e.g. Avengers: Doomsday, Ramayana, Toxic…"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                />
                <datalist id="radar-movie-suggestions">
                  {Array.from(new Set(availableMovies.map((m) => m.title))).map((title) => (
                    <option key={title} value={title} />
                  ))}
                </datalist>
              </div>
            ) : (
              <>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    BookMyShow or District Movie URL
                  </label>
                  <input
                    type="url"
                    required
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://www.district.in/movies/... or https://in.bookmyshow.com/movies/..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Label (Optional)
                  </label>
                  <input
                    type="text"
                    value={movieName}
                    onChange={(e) => setMovieName(e.target.value)}
                    placeholder="e.g. FDFS IMAX"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
                  />
                </div>
              </>
            )}

            {mode === 'movie' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Platform Scope
                </label>
                <select
                  value={platform}
                  onChange={(e) =>
                    setPlatform(e.target.value as 'both' | 'district' | 'bookmyshow')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                >
                  <option value="both">Both BookMyShow &amp; District</option>
                  <option value="district">District Only</option>
                  <option value="bookmyshow">BookMyShow Only</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              >
                {cities.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Theatre Keyword (Optional)
              </label>
              <input
                type="text"
                value={theatreKeyword}
                onChange={(e) => setTheatreKeyword(e.target.value)}
                placeholder="e.g. AMB, PVR, Sathyam, Luxe"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Format (Optional)
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              >
                {FORMAT_OPTIONS.map((f) => (
                  <option key={f || 'any'} value={f}>
                    {f || 'Any Format'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Showtime Window (Optional)
              </label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              >
                {TIME_OPTIONS.map((t) => (
                  <option key={t.value || 'any'} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Saving to alerts.json…' : 'Save Watchlist Alert'}
            </button>
          </div>
        </form>
      </section>

      {/* Section 3: Active Watchlist Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Saved Watchlist Rules ({alerts.length})
          </h2>
          <span className="text-xs font-mono text-slate-500">alerts.json</span>
        </div>

        {alerts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">No specific movie alerts yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add a movie above or click “Alert” on any movie in the Live Radar tab.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {alerts.map((alert, idx) => {
              const id = String(alert.id || idx);
              const isConfirming = confirmDeleteId === id;
              return (
                <div
                  key={id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          alert.paused ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {alert.name}
                      </span>
                      {alert.paused && (
                        <span className="text-xs text-amber-700 font-medium">Paused</span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>{alert.city || 'Any City'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {alert.platform === 'district'
                          ? 'District'
                          : alert.platform === 'bookmyshow'
                            ? 'BookMyShow'
                            : 'BookMyShow & District'}
                      </span>
                      {alert.filters && alert.filters.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">
                            {alert.filters.join(', ')}
                          </span>
                        </>
                      )}
                    </div>

                    {alert.url && (
                      <a
                        href={alert.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-xs font-mono text-rose-700 hover:underline break-all"
                      >
                        {alert.url}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePauseAlert(id, !alert.paused)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      {alert.paused ? (
                        <>
                          <Play className="h-3.5 w-3.5" /> Resume
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </>
                      )}
                    </button>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteAlert(id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(id)}
                        aria-label={`Delete alert ${alert.name}`}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
