import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

interface CronWorkflowViewProps {
  workflows: {
    checkTicketsYml: string;
    updateMetadataYml: string;
  };
}

export function CronWorkflowView({ workflows }: CronWorkflowViewProps) {
  const [activeFile, setActiveFile] = useState<'check' | 'sync'>('check');
  const [copied, setCopied] = useState(false);

  const yamlContent =
    activeFile === 'check' ? workflows.checkTicketsYml : workflows.updateMetadataYml;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(yamlContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          GitHub Actions Continuous Cron Setup
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Both workflows are already written inside{' '}
          <code className="font-mono text-slate-800">.github/workflows/</code> with zero secrets
          required.
        </p>
      </div>

      {/* Architecture Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white">
        <div className="p-5">
          <p className="text-xs font-mono text-slate-500">01. District Engine</p>
          <h3 className="mt-1 text-sm font-semibold text-slate-900">
            Direct SSR JSON Extraction
          </h3>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            Fetches <code className="font-mono">__NEXT_DATA__</code> directly from District city
            and movie pages over HTTP 200 — getting live open movies, show dates, cinemas,
            showtimes, and INR prices in under 1 second.
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-mono text-slate-500">02. BookMyShow Engine</p>
          <h3 className="mt-1 text-sm font-semibold text-slate-900">
            Playwright Chromium Stealth
          </h3>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            Because BookMyShow enforces Cloudflare challenges on bare HTTP requests, the GitHub
            Actions runner caches Playwright Chromium and renders BookMyShow listings every 5
            minutes.
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-mono text-slate-500">03. Zero-Secret Email</p>
          <h3 className="mt-1 text-sm font-semibold text-slate-900">
            GitHub Issue + @Mention Alert
          </h3>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            Uses GitHub&apos;s automatic <code className="font-mono">GITHUB_TOKEN</code> to open an
            Issue when new tickets drop and commits <code className="font-mono">ticket_state.json</code>{' '}
            so you are emailed once with zero spam.
          </p>
        </div>
      </div>

      {/* 2-Click Checklist */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Zero-Secret Activation Checklist (2 Clicks on GitHub)
        </h2>
        <ul className="mt-2.5 space-y-2 text-xs text-slate-600 list-disc pl-5 leading-relaxed">
          <li>
            <span className="font-medium text-slate-900">Watch the repo:</span> Click{' '}
            <span className="font-medium text-slate-900">Watch → All Activity</span> at the
            top-right of your GitHub repository page so GitHub emails your inbox immediately
            whenever a ticket alert issue is created.
          </li>
          <li>
            <span className="font-medium text-slate-900">Workflow permissions:</span> In GitHub{' '}
            <span className="font-medium text-slate-900">
              Settings → Actions → General → Workflow permissions
            </span>
            , enable <span className="font-medium text-slate-900">Read and write permissions</span>{' '}
            so the bot can open alert Issues and persist{' '}
            <code className="font-mono">data/ticket_state.json</code>.
          </li>
          <li>
            <span className="font-medium text-slate-900">Public vs Private repo:</span> Public
            repos get unlimited free GitHub Actions minutes for{' '}
            <code className="font-mono">*/5 * * * *</code>. On a private repo (2,000 free
            mins/month), change the schedule to <code className="font-mono">*/15 * * * *</code>.
          </li>
        </ul>
      </div>

      {/* Live Workflow YAML Viewer */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
            <button
              type="button"
              onClick={() => setActiveFile('check')}
              className={`rounded-md px-3 py-1.5 text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                activeFile === 'check' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              .github/workflows/check_tickets.yml
            </button>
            <button
              type="button"
              onClick={() => setActiveFile('sync')}
              className={`rounded-md px-3 py-1.5 text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                activeFile === 'sync' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              .github/workflows/update_metadata.yml
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy YAML'}
          </button>
        </div>

        <pre className="max-h-[460px] overflow-auto bg-slate-950 p-5 text-xs leading-relaxed text-slate-100 font-mono">
          {yamlContent || '# Workflow file not found'}
        </pre>
      </div>
    </div>
  );
}
