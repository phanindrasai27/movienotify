import { sleep, warn } from './util.mjs';

/**
 * Notification channel: a GitHub issue that @mentions the owner.
 * GitHub emails a mention, so this needs no SMTP, no WhatsApp provider and no
 * extra secret beyond the workflow's built-in GITHUB_TOKEN.
 */
export async function createIssue({ title, body, mention }, { attempts = 3 } = {}) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) {
    return {
      ok: false,
      error: 'GITHUB_TOKEN or GITHUB_REPOSITORY missing (issue notifications only work inside GitHub Actions)',
    };
  }

  const fullBody = [mention ? `cc @${String(mention).replace(/^@/, '')}` : '', '', body]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim();

  let lastError = '';
  for (let i = 1; i <= attempts; i += 1) {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'content-type': 'application/json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'showtime-radar',
        },
        body: JSON.stringify({ title, body: fullBody }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const issue = await res.json();
        return { ok: true, number: issue.number, url: issue.html_url };
      }
      lastError = `HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`;
    } catch (err) {
      lastError = String(err?.message || err);
    }
    warn(`[notify] attempt ${i} failed: ${lastError}`);
    if (i < attempts) await sleep(2000 * i);
  }
  return { ok: false, error: lastError };
}
