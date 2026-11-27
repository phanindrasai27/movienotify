import { useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import type {
  MonitorConfig,
  NotificationConfigStatus,
  TicketEvent,
} from '../types';

interface NotificationsViewProps {
  config: MonitorConfig;
  notificationConfig: NotificationConfigStatus;
  recentEvents: TicketEvent[];
  onSaveConfig: (next: MonitorConfig) => Promise<void>;
}

export function NotificationsView({
  config,
  notificationConfig,
  recentEvents,
  onSaveConfig,
}: NotificationsViewProps) {
  const [mentionUsername, setMentionUsername] = useState(
    config.notifications?.mentionUsername || notificationConfig.mentionUser || ''
  );
  const [githubRepo, setGithubRepo] = useState(
    config.notifications?.githubRepo || notificationConfig.repo || ''
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({
        ...config,
        notifications: {
          mentionUsername: mentionUsername.replace(/^@/, '').trim(),
          githubRepo: githubRepo.trim(),
        },
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Zero-Secret Email Alerts (via GitHub Issues)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          No passwords, no SMTP keys, and no third-party accounts. When tickets open, the
          5-minute GitHub cron opens an Issue and{' '}
          <code className="font-mono text-slate-800">@mentions</code> you so GitHub emails your
          inbox directly.
        </p>
      </div>

      {/* Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white">
        <div className="p-4">
          <p className="text-xs text-slate-500">Delivery Method</p>
          <p className="mt-1 text-sm font-semibold text-emerald-700">
            GitHub Issue → Inbox Email
          </p>
          <p className="mt-1 text-xs text-slate-500">Built-in GITHUB_TOKEN · 0 secrets</p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500">@Mention Handle</p>
          <p className="mt-1 text-sm font-medium font-mono text-slate-900 truncate">
            {mentionUsername ? `@${mentionUsername.replace(/^@/, '')}` : 'Auto (repo owner)'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Triggers instant mention email</p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500">Repository</p>
          <p className="mt-1 text-sm font-medium font-mono text-slate-900 truncate">
            {githubRepo || 'Auto-detected in Actions'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Saved in config.json</p>
        </div>
      </div>

      {/* 2-Step GitHub Setup + Handle Config */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            How to Enable Instant Emails (2 Clicks, Zero Keys)
          </h2>
          <ol className="mt-2.5 space-y-2 text-xs text-slate-600 list-decimal pl-5 leading-relaxed">
            <li>
              Open your GitHub repository page and click the{' '}
              <span className="font-semibold text-slate-900">Watch</span> button in the top-right
              corner → select <span className="font-semibold text-slate-900">All Activity</span>.
              (This tells GitHub to email you every time a new ticket Issue is opened.)
            </li>
            <li>
              In your GitHub repo go to{' '}
              <span className="font-semibold text-slate-900">
                Settings → Actions → General → Workflow permissions
              </span>{' '}
              and select{' '}
              <span className="font-semibold text-slate-900">Read and write permissions</span>.
            </li>
          </ol>
        </div>

        <form
          onSubmit={handleSave}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-slate-200 pt-5"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              GitHub Username to @mention in Ticket Alerts
            </label>
            <input
              type="text"
              value={mentionUsername}
              onChange={(e) => setMentionUsername(e.target.value)}
              placeholder="phanindrasai27"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              GitHub Repository (owner/repo)
            </label>
            <input
              type="text"
              value={githubRepo}
              onChange={(e) => setGithubRepo(e.target.value)}
              placeholder="phanindrasai27/movienotify"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving…' : 'Save to config.json'}
            </button>
          </div>
        </form>
      </section>

      {/* Recent Detection & Email Log */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Ticket Opening Alerts ({recentEvents.length})
          </h2>
          <span className="text-xs font-mono text-slate-500">data/ticket_state.json</span>
        </div>

        {recentEvents.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">No ticket opening alerts logged yet</p>
            <p className="mt-1 text-xs text-slate-500">
              When the 5-minute GitHub cron detects newly opened tickets, it opens an Issue in your
              repo and GitHub emails you right away.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {recentEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-emerald-700">
                      {ev.type === 'ALERT_MATCH' ? 'Watchlist Match' : 'Newly Opened'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ev.platform === 'bookmyshow' ? 'BookMyShow' : 'District'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ev.city}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(ev.detectedAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{ev.title}</p>
                  {ev.sampleCinemas && ev.sampleCinemas.length > 0 && (
                    <p className="mt-0.5 text-xs text-slate-600 truncate">
                      {ev.sampleCinemas.join(', ')}
                    </p>
                  )}
                </div>

                <a
                  href={ev.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Open Tickets
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
