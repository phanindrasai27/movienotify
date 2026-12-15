#!/usr/bin/env node
/**
 * Probe: is there any legitimate Chennai showtimes source a GitHub runner can read?
 *
 * District, BookMyShow and PVR INOX are all behind edge bot walls that refuse
 * datacentre IPs. This checks the remaining candidates that could realistically
 * carry Chennai showtimes, so the answer is measured rather than assumed.
 *
 * Plain fetch only, one request per host, a short pause between calls. No
 * stealth, no spoofing, no proxy: if a host refuses a datacentre, that is the
 * result and it gets recorded as such.
 */
import fs from 'node:fs/promises';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HEADERS = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-IN,en-GB;q=0.9,en;q=0.8',
};

const BLOCK_RE =
  /Access Denied|Reference&#32;|errors\.edgesuite\.net|Just a moment|Attention Required|cf-mitigated|Enable JavaScript and cookies|Checking your browser|Verify you are human|not available in your (country|region)|geo.?block/i;

const TARGETS = [
  { id: 'pvr-api', method: 'POST', url: 'https://api3.pvrcinemas.com/api/v1/booking/content/cinemas', body: { city: 'Chennai', lat: '13.0827', lng: '80.2707', text: '' }, headers: { 'content-type': 'application/json', accept: 'application/json, text/plain, */*', authorization: 'Bearer ', chain: 'PVR', country: 'INDIA', appVersion: '1.0', platform: 'WEBSITE', flow: 'PVRINOX', city: 'Chennai' } },
  { id: 'pvr-site', url: 'https://www.pvrcinemas.com/' },
  { id: 'district', url: 'https://www.district.in/movies/chennai-movie-tickets' },
  { id: 'bookmyshow', url: 'https://in.bookmyshow.com/explore/movies-chennai' },
  { id: 'ticketnew', url: 'https://www.ticketnew.com/movie-tickets-online/chennai' },
  { id: 'paytm', url: 'https://paytm.com/movies/chennai' },
  { id: 'rohini', url: 'https://www.rohinisilverscreens.com/' },
  { id: 'ags', url: 'https://www.agscinemas.com/' },
  { id: 'spi', url: 'https://www.spicinemas.in/' },
  { id: 'moviecrow', url: 'https://www.moviecrow.com/' },
  { id: 'justwatch', url: 'https://www.justwatch.com/in/' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probe(target) {
  const started = Date.now();
  try {
    const res = await fetch(target.url, {
      method: target.method || 'GET',
      headers: { ...HEADERS, ...(target.headers || {}) },
      body: target.body ? JSON.stringify(target.body) : undefined,
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    const title = (text.match(/<title[^>]*>([\s\S]{0,120}?)<\/title>/i) || [])[1] || null;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return {
      id: target.id,
      url: target.url,
      httpStatus: res.status,
      ms: Date.now() - started,
      bytes: text.length,
      contentType: json ? 'json' : 'html/other',
      title: title ? title.trim().replace(/\s+/g, ' ') : null,
      blocked: BLOCK_RE.test(text.slice(0, 3000)),
      payloadStatus: json?.status ?? null,
      head: text.slice(0, 160).replace(/\s+/g, ' '),
    };
  } catch (err) {
    return {
      id: target.id,
      url: target.url,
      httpStatus: null,
      ms: Date.now() - started,
      error: String(err?.cause?.code || err?.message || err).slice(0, 120),
    };
  }
}

async function main() {
  const report = { ranAt: new Date().toISOString(), runner: process.env.RUNNER_NAME || null, results: [] };
  for (const target of TARGETS) {
    const result = await probe(target);
    report.results.push(result);
    console.log(
      `[${result.id}] ${result.httpStatus ?? 'ERR'} ${result.contentType || ''} bytes=${result.bytes ?? 0} blocked=${result.blocked ?? 'n/a'} ${result.title || result.error || ''}`
    );
    await sleep(1200);
  }
  await fs.mkdir('data', { recursive: true });
  await fs.writeFile('data/sources_probe.json', JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = report.results.map(
      (r) => `| ${r.id} | ${r.httpStatus ?? 'ERR'} | ${r.contentType || '-'} | ${r.blocked ? 'blocked' : 'no block marker'} | ${r.title || r.error || ''} |`
    );
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      ['### Chennai showtime sources from a runner', '', '| source | http | type | verdict | note |', '| --- | --- | --- | --- | --- |', ...rows].join('\n') + '\n'
    );
  }
}

main().catch((err) => console.error('sources probe crashed', err));
