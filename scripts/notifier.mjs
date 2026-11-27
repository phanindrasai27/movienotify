/**
 * Zero-Secret GitHub Issue Email Notifier
 *
 * Uses GitHub Actions' built-in GITHUB_TOKEN (no passwords, no API keys, no SMTP).
 * Opening an Issue and @mentioning the repository owner triggers an instant email
 * from GitHub straight to your GitHub account inbox.
 */

export function getNotificationConfig(config = {}) {
  const repo = process.env.GITHUB_REPOSITORY || config?.notifications?.githubRepo || '';
  const mentionUser =
    config?.notifications?.mentionUsername ||
    process.env.GITHUB_REPOSITORY_OWNER ||
    (repo.includes('/') ? repo.split('/')[0] : '');
  const hasGitHubToken = Boolean(process.env.GITHUB_TOKEN);

  return {
    mode: 'github_issues',
    repo,
    mentionUser,
    hasGitHubToken,
    autoEnabledInGitHubActions: true,
  };
}

export async function sendTicketNotification(payload, config = {}) {
  const {
    title = 'Movie Tickets Opened',
    body = '',
    url = '',
    platform = 'district',
    city = '',
    mentionOverride = '',
  } = payload;

  const cfg = getNotificationConfig(config);
  const token = process.env.GITHUB_TOKEN;
  const repo = cfg.repo;
  const mention = (mentionOverride || cfg.mentionUser || '').replace(/^@/, '').trim();

  if (!token || !repo) {
    return {
      channel: 'github_issue_email',
      status: 'skipped',
      detail:
        'Automatically active inside GitHub Actions (uses built-in GITHUB_TOKEN — zero secrets required).',
    };
  }

  try {
    const platformLabel = platform === 'bookmyshow' ? 'BookMyShow' : 'District';
    const issueBody = [
      mention ? `cc @${mention}` : '',
      '',
      `### ${title}`,
      '',
      `**Platform:** ${platformLabel}${city ? ` · **City:** ${city}` : ''}`,
      '',
      body,
      url ? `\n**[Book Tickets Now →](${url})**` : '',
      '',
      '---',
      '_Sent automatically by Showtime Radar GitHub Actions cron._',
    ]
      .filter((line) => line !== undefined)
      .join('\n')
      .trim();

    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'showtime-radar-monitor',
      },
      body: JSON.stringify({
        title: `[${platformLabel}] ${title}`,
        body: issueBody,
        labels: ['ticket-alert'],
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        channel: 'github_issue_email',
        status: 'error',
        detail: `GitHub API HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`,
      };
    }

    const issue = await res.json();
    return {
      channel: 'github_issue_email',
      status: 'sent',
      detail: `Opened Issue #${issue.number} (${issue.html_url}) — GitHub email triggered`,
    };
  } catch (err) {
    return {
      channel: 'github_issue_email',
      status: 'error',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
