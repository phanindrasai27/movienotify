export const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BASE_HEADERS = {
  'user-agent': CHROME_UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
  'cache-control': 'no-cache',
};

/**
 * Plain HTTP fetch. Returns a uniform result instead of throwing, so callers can
 * decide whether a block means "fall back to a browser" or "report a failure".
 */
export async function fetchHtml(url, { timeout = 25000, headers = {} } = {}) {
  try {
    const res = await fetch(url, {
      headers: { ...BASE_HEADERS, ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, text, method: 'http' };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      text: '',
      method: 'http',
      error: String(err?.message || err),
    };
  }
}

/** True when a response is a bot block or an error page rather than real content. */
export function looksBlocked(res) {
  if (!res) return true;
  if (!res.ok) return true;
  const head = String(res.text || '').slice(0, 6000);
  return /Access Denied|Just a moment|Attention Required|cf-browser-verification|challenge-platform|Verify you are human|Enable JavaScript and cookies/i.test(
    head
  );
}
