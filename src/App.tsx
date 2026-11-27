import { useCallback, useEffect, useState } from 'react';
import {
  Radar,
  Bell,
  GitBranch,
  Send,
  Menu,
  X,
} from 'lucide-react';
import type {
  BootstrapResponse,
  CityScanResponse,
  MonitorConfig,
  MonitorRunReport,
  MovieAlert,
  MovieItem,
} from './types';
import { RadarView } from './components/RadarView';
import { WatchlistView } from './components/WatchlistView';
import { CronWorkflowView } from './components/CronWorkflowView';
import { NotificationsView } from './components/NotificationsView';
import { ShowtimeDrawer } from './components/ShowtimeDrawer';

type NavTab = 'radar' | 'watchlist' | 'cron' | 'notifications';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('radar');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [selectedCity, setSelectedCity] = useState('Chennai');
  const [scan, setScan] = useState<CityScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [runningMonitor, setRunningMonitor] = useState(false);
  const [lastRunReport, setLastRunReport] = useState<MonitorRunReport | null>(null);
  const [inspectedMovie, setInspectedMovie] = useState<MovieItem | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'neutral' | 'error' } | null>(null);

  const showToast = useCallback((text: string, tone: 'neutral' | 'error' = 'neutral') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as BootstrapResponse;
      setBootstrap(data);
      if (data.config?.watchedCities?.[0]) {
        setSelectedCity((prev) => prev || data.config.watchedCities[0]);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to load initial workspace data',
        'error'
      );
    }
  }, [showToast]);

  const runCityScan = useCallback(
    async (cityName: string, forceRefresh = false) => {
      setScanning(true);
      try {
        const res = await fetch(
          `/api/scan?city=${encodeURIComponent(cityName)}${forceRefresh ? '&refresh=1' : ''}`
        );
        if (!res.ok) throw new Error(`Scan failed (HTTP ${res.status})`);
        const data = (await res.json()) as CityScanResponse;
        setScan(data);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Live scan failed', 'error');
      } finally {
        setScanning(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (selectedCity) {
      runCityScan(selectedCity, false);
    }
  }, [selectedCity, runCityScan]);

  const handleSaveConfig = async (nextConfig: MonitorConfig) => {
    const res = await fetch('/api/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(nextConfig),
    });
    if (!res.ok) {
      showToast('Failed to save configuration', 'error');
      return;
    }
    const json = await res.json();
    setBootstrap((prev) =>
      prev ? { ...prev, config: json.config, notificationConfig: json.notificationConfig } : prev
    );
    showToast('Saved monitor configuration to config.json');
  };

  const handleCreateAlert = async (payload: Partial<MovieAlert>) => {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || 'Failed to add alert', 'error');
      return;
    }
    setBootstrap((prev) => (prev ? { ...prev, alerts: json.alerts } : prev));
    showToast(`Added tracker for ${json.alert.name}`);
  };

  const handleQuickTrack = async (movie: MovieItem) => {
    await handleCreateAlert({
      name: movie.title,
      city: movie.city,
      platform: 'both',
      url: movie.platform === 'district' ? movie.url : undefined,
    });
    setInspectedMovie(null);
  };

  const handleTogglePauseAlert = async (id: string, paused: boolean) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paused }),
    });
    if (!res.ok) {
      showToast('Could not update alert status', 'error');
      return;
    }
    const json = await res.json();
    setBootstrap((prev) => (prev ? { ...prev, alerts: json.alerts } : prev));
  };

  const handleDeleteAlert = async (id: string) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      showToast('Could not delete alert', 'error');
      return;
    }
    const json = await res.json();
    setBootstrap((prev) => (prev ? { ...prev, alerts: json.alerts } : prev));
    showToast('Removed alert from alerts.json');
  };

  const handleRunMonitorNow = async () => {
    setRunningMonitor(true);
    try {
      const res = await fetch('/api/monitor/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ city: selectedCity }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Monitor run failed');
      setLastRunReport(json.report);
      setBootstrap((prev) => (prev ? { ...prev, state: json.state } : prev));
      showToast(
        `Monitor cycle complete (${json.report.newlyOpenedCount} new openings, ${json.report.alertMatchCount} alert matches)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Monitor cycle failed', 'error');
    } finally {
      setRunningMonitor(false);
    }
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Radar; count?: number }> = [
    { id: 'radar', label: 'Live Radar', icon: Radar },
    {
      id: 'watchlist',
      label: 'Watchlist',
      icon: Bell,
      count: bootstrap?.alerts.length || 0,
    },
    { id: 'cron', label: 'GitHub Cron', icon: GitBranch },
    {
      id: 'notifications',
      label: 'Email Alerts',
      icon: Send,
      count: bootstrap?.state.recentEvents?.length || 0,
    },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Live Radar';

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-slate-900 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center px-6 border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Showtime Radar
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Monitored Apps</div>
          <div>District · BookMyShow</div>
          <div className="font-mono text-[11px] text-slate-400 pt-1">cron: */5 * * * *</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden bg-slate-950/35"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="flex w-64 flex-col bg-white border-r border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                Showtime Radar
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex flex-1 flex-col lg:pl-60 min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur-xs px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="hidden sm:inline text-slate-400">Showtime Radar</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-medium text-slate-900 truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 font-mono tabular-nums">
              {bootstrap?.config.watchedCities.length || 0} cities watched ·{' '}
              {bootstrap?.alerts.length || 0} alerts
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('watchlist')}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              New Alert
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
          {!bootstrap ? (
            <div className="space-y-4">
              <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
              <div className="h-32 w-full animate-pulse rounded-xl bg-slate-100" />
              <div className="h-64 w-full animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : activeTab === 'radar' ? (
            <RadarView
              cities={bootstrap.cities}
              selectedCity={selectedCity}
              onSelectCity={setSelectedCity}
              scan={scan}
              scanning={scanning}
              onRefreshScan={() => runCityScan(selectedCity, true)}
              onInspectMovie={setInspectedMovie}
              onQuickTrack={handleQuickTrack}
              onRunMonitorNow={handleRunMonitorNow}
              runningMonitor={runningMonitor}
              lastRunReport={lastRunReport}
            />
          ) : activeTab === 'watchlist' ? (
            <WatchlistView
              cities={bootstrap.cities}
              config={bootstrap.config}
              alerts={bootstrap.alerts}
              availableMovies={scan?.movies || []}
              onSaveConfig={handleSaveConfig}
              onCreateAlert={handleCreateAlert}
              onTogglePauseAlert={handleTogglePauseAlert}
              onDeleteAlert={handleDeleteAlert}
            />
          ) : activeTab === 'cron' ? (
            <CronWorkflowView workflows={bootstrap.workflows} />
          ) : (
            <NotificationsView
              config={bootstrap.config}
              notificationConfig={bootstrap.notificationConfig}
              recentEvents={bootstrap.state.recentEvents || []}
              onSaveConfig={handleSaveConfig}
            />
          )}
        </main>
      </div>

      {/* Live Showtime Inspector Drawer */}
      <ShowtimeDrawer
        movie={inspectedMovie}
        onClose={() => setInspectedMovie(null)}
        onTrackMovie={handleQuickTrack}
      />

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-slate-800 bg-slate-900 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
