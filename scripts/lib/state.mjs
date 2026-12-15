import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ageMinutes, log, readJson, sleep, warn, writeJson } from './util.mjs';

const exec = promisify(execFile);

export const STATE_PATH = 'data/state.json';
const LEASE_TTL_MIN = 10;

export function emptyState() {
  return {
    version: 2,
    updatedAt: null,
    lease: null,
    movies: {},
    notified: {},
    health: {
      lastGoodScanAt: null,
      consecutiveFailures: 0,
      lastError: null,
      brokenAlertAt: null,
    },
    lastCycle: null,
  };
}

export async function loadState() {
  const base = emptyState();
  const raw = await readJson(STATE_PATH, null);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    movies: raw.movies && typeof raw.movies === 'object' ? raw.movies : {},
    notified: raw.notified && typeof raw.notified === 'object' ? raw.notified : {},
    health: { ...base.health, ...(raw.health || {}) },
  };
}

export async function saveState(state) {
  state.updatedAt = new Date().toISOString();
  await writeJson(STATE_PATH, state);
}

/** Persist state to git so the next run (and the repo) sees it. Only in Actions. */
export async function commitState(message = 'chore: state [skip ci]') {
  if (process.env.GITHUB_ACTIONS !== 'true') return { committed: false, reason: 'not running in Actions' };
  try {
    await exec('git', ['add', STATE_PATH]);
    const { stdout } = await exec('git', ['status', '--porcelain', STATE_PATH]);
    if (!stdout.trim()) return { committed: false, reason: 'no change' };
    await exec('git', [
      '-c',
      'user.name=radar-bot',
      '-c',
      'user.email=actions@users.noreply.github.com',
      'commit',
      '-m',
      message,
    ]);
    for (let i = 1; i <= 3; i += 1) {
      try {
        await exec('git', ['pull', '--rebase', '--autostash', 'origin', process.env.GITHUB_REF_NAME || 'main']);
        await exec('git', ['push']);
        return { committed: true };
      } catch (err) {
        warn(`[state] push attempt ${i} failed: ${String(err?.message || err).slice(0, 200)}`);
        await sleep(2000 * i);
      }
    }
    return { committed: false, reason: 'push failed' };
  } catch (err) {
    warn(`[state] commit failed: ${String(err?.message || err).slice(0, 200)}`);
    return { committed: false, reason: String(err?.message || err) };
  }
}

/**
 * Single-loop lease. The workflow concurrency group already prevents two runs,
 * this is the second belt: if a stale lease is younger than 10 minutes we wait.
 */
export async function acquireLease(runId, { waitMs = 12 * 60000 } = {}) {
  const started = Date.now();
  for (;;) {
    const state = await loadState();
    const lease = state.lease;
    const stale = !lease || lease.runId === runId || ageMinutes(lease.heartbeatAt) > LEASE_TTL_MIN;
    const waited = Date.now() - started;
    if (stale || waited > waitMs) {
      state.lease = {
        runId,
        startedAt: new Date().toISOString(),
        heartbeatAt: new Date().toISOString(),
      };
      await saveState(state);
      return { state, previous: lease?.runId ?? null, takeover: !stale };
    }
    log(`[lease] held by ${lease.runId}, waiting (${Math.round(waited / 1000)}s)`);
    await sleep(30000);
  }
}

export function touchLease(state, runId) {
  if (state.lease?.runId === runId) state.lease.heartbeatAt = new Date().toISOString();
}

export function releaseLease(state, runId) {
  if (state.lease?.runId === runId) state.lease = null;
}
