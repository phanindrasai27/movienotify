export function getNotificationConfig(config?: Record<string, unknown>): {
  mode: 'github_issues';
  repo: string;
  mentionUser: string;
  hasGitHubToken: boolean;
  autoEnabledInGitHubActions: boolean;
};

export function sendTicketNotification(
  payload: {
    title?: string;
    body?: string;
    url?: string;
    platform?: string;
    city?: string;
    mentionOverride?: string;
  },
  config?: Record<string, unknown>
): Promise<{ channel: string; status: 'sent' | 'skipped' | 'error'; detail: string }>;
