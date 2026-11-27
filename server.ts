import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchDistrictCity,
  fetchBookMyShowCity,
  fetchDistrictMovieShowtimes,
  normalizeCity,
} from './scripts/scrapers.mjs';
import { runMonitorCycle } from './scripts/monitor.mjs';
import { getNotificationConfig, sendTicketNotification } from './scripts/notifier.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);

const CONFIG_PATH = path.join(ROOT, 'config.json');
const ALERTS_PATH = path.join(ROOT, 'alerts.json');
const CITIES_PATH = path.join(ROOT, 'data', 'cities.json');
const STATE_PATH = path.join(ROOT, 'data', 'ticket_state.json');

async function readJsonSafe<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function readTextSafe(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return '';
  }
}

// Short-lived in-memory cache (60s) to keep city switching responsive
const scanCache = new Map<string, { expiresAt: number; payload: unknown }>();

function isAllowedDistrictUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      (parsed.hostname === 'www.district.in' || parsed.hostname === 'district.in')
    );
  } catch {
    return false;
  }
}

function isAllowedTicketUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return (
      parsed.hostname === 'www.district.in' ||
      parsed.hostname === 'district.in' ||
      parsed.hostname === 'in.bookmyshow.com' ||
      parsed.hostname === 'bookmyshow.com'
    );
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // 1. Bootstrap endpoint: cities, config, alerts, state, channel status, workflow YAML files
  app.get('/api/bootstrap', async (_req: Request, res: Response) => {
    try {
      const [cities, config, alerts, state, checkTicketsYml, updateMetadataYml] =
        await Promise.all([
          readJsonSafe(CITIES_PATH, []),
          readJsonSafe(CONFIG_PATH, {
            watchAllNewOpenings: true,
            watchedCities: ['Chennai', 'Hyderabad', 'Bengaluru'],
            platforms: { district: true, bookmyshow: true },
            cronIntervalMinutes: 5,
            notifyOnNewDates: true,
            notifications: {
              mentionUsername: 'phanindrasai27',
              githubRepo: 'phanindrasai27/movienotify',
            },
          }),
          readJsonSafe(ALERTS_PATH, []),
          readJsonSafe(STATE_PATH, {
            lastRunAt: null,
            seenMovies: {},
            alertNotified: {},
            recentEvents: [],
          }),
          readTextSafe(path.join(ROOT, '.github', 'workflows', 'check_tickets.yml')),
          readTextSafe(path.join(ROOT, '.github', 'workflows', 'update_metadata.yml')),
        ]);

      const notificationConfig = getNotificationConfig(config);
      res.json({
        cities,
        config,
        alerts,
        state,
        notificationConfig,
        workflows: {
          checkTicketsYml,
          updateMetadataYml,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load workspace data',
      });
    }
  });

  // 2. Live scan for a city across District + BookMyShow
  app.get('/api/scan', async (req: Request, res: Response) => {
    try {
      const cities = await readJsonSafe<Array<Record<string, string>>>(CITIES_PATH, []);
      const requestedCity = String(req.query.city || cities[0]?.name || 'Chennai');
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const cityObj = normalizeCity(requestedCity, cities);
      const cacheKey = cityObj.name;

      const cached = scanCache.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }

      const [district, bookmyshow] = await Promise.all([
        fetchDistrictCity(cityObj),
        fetchBookMyShowCity(cityObj, { usePlaywright: false }),
      ]);

      const combinedMovies = [
        ...(district.movies || []),
        ...(bookmyshow.movies || []),
      ];

      const payload = {
        city: cityObj,
        fetchedAt: new Date().toISOString(),
        district: {
          ok: district.ok,
          liveStatus: district.liveStatus,
          openCount: district.openCount || 0,
          upcomingCount: district.upcomingCount || 0,
          sourceUrl: district.sourceUrl || '',
          error: district.error || null,
        },
        bookmyshow: {
          ok: bookmyshow.ok,
          liveStatus: bookmyshow.liveStatus,
          openCount: bookmyshow.openCount || 0,
          upcomingCount: bookmyshow.upcomingCount || 0,
          sourceUrl: bookmyshow.sourceUrl || '',
          note: bookmyshow.note || null,
        },
        movies: combinedMovies,
      };

      scanCache.set(cacheKey, {
        expiresAt: Date.now() + 60_000,
        payload,
      });

      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Live scan failed',
      });
    }
  });

  // 3. Live District movie showtimes & theatre seat inspector
  app.get('/api/showtimes', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isAllowedDistrictUrl(rawUrl)) {
      res.status(400).json({
        error: 'Provide a valid District movie URL (https://www.district.in/...)',
      });
      return;
    }

    const detail = await fetchDistrictMovieShowtimes(rawUrl);
    res.json(detail);
  });

  // 4. Execute full monitor cycle (same engine GitHub Actions runs every 5 min)
  app.post('/api/monitor/run', async (req: Request, res: Response) => {
    try {
      const city = typeof req.body?.city === 'string' ? req.body.city : '';
      const dryRun = Boolean(req.body?.dryRun);
      const report = await runMonitorCycle({ city, dryRun, usePlaywright: false });
      const state = await readJsonSafe(STATE_PATH, {
        lastRunAt: null,
        seenMovies: {},
        alertNotified: {},
        recentEvents: [],
      });
      res.json({ report, state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Monitor run failed',
      });
    }
  });

  // 5. Watchlist Alerts CRUD (persisted to alerts.json)
  app.get('/api/alerts', async (_req: Request, res: Response) => {
    const alerts = await readJsonSafe(ALERTS_PATH, []);
    res.json({ alerts });
  });

  app.post('/api/alerts', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const name = String(body.name || '').trim();
      const url = String(body.url || '').trim();
      const city = String(body.city || '').trim();
      const platform = ['both', 'district', 'bookmyshow'].includes(body.platform)
        ? body.platform
        : url.includes('district.in')
          ? 'district'
          : url.includes('bookmyshow.com')
            ? 'bookmyshow'
            : 'both';

      if (!name && !url) {
        res.status(400).json({ error: 'Provide either a movie name or a ticket URL.' });
        return;
      }

      if (url && !isAllowedTicketUrl(url)) {
        res.status(400).json({
          error: 'Custom URL must be a valid bookmyshow.com or district.in link.',
        });
        return;
      }

      const filters: string[] = Array.isArray(body.filters)
        ? body.filters.map((f: unknown) => String(f).trim()).filter(Boolean)
        : [];

      const alerts = await readJsonSafe<Array<Record<string, unknown>>>(ALERTS_PATH, []);
      const newAlert = {
        id: `alt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: name || 'Custom Link',
        url: url || undefined,
        city: city || undefined,
        platform,
        filters: filters.length > 0 ? filters : undefined,
        phone: body.phone ? String(body.phone).trim() : undefined,
        paused: false,
        createdAt: new Date().toISOString(),
      };

      const updated = [newAlert, ...alerts];
      await fs.writeFile(ALERTS_PATH, JSON.stringify(updated, null, 2) + '\n', 'utf-8');
      res.status(201).json({ alert: newAlert, alerts: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create alert',
      });
    }
  });

  app.patch('/api/alerts/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const alerts = await readJsonSafe<Array<Record<string, unknown>>>(ALERTS_PATH, []);
      const updated = alerts.map((a, idx) => {
        const key = String(a.id || idx);
        if (key !== id) return a;
        return {
          ...a,
          paused: typeof req.body?.paused === 'boolean' ? req.body.paused : a.paused,
        };
      });
      await fs.writeFile(ALERTS_PATH, JSON.stringify(updated, null, 2) + '\n', 'utf-8');
      res.json({ alerts: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update alert',
      });
    }
  });

  app.delete('/api/alerts/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const alerts = await readJsonSafe<Array<Record<string, unknown>>>(ALERTS_PATH, []);
      const updated = alerts.filter((a, idx) => String(a.id || idx) !== id);
      await fs.writeFile(ALERTS_PATH, JSON.stringify(updated, null, 2) + '\n', 'utf-8');
      res.json({ alerts: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete alert',
      });
    }
  });

  // 6. Save monitor config (watchedCities, platforms, ntfy topic, etc.)
  app.put('/api/config', async (req: Request, res: Response) => {
    try {
      const current = await readJsonSafe<Record<string, unknown>>(CONFIG_PATH, {});
      const incoming = req.body || {};
      const nextConfig = {
        ...current,
        watchAllNewOpenings:
          typeof incoming.watchAllNewOpenings === 'boolean'
            ? incoming.watchAllNewOpenings
            : current.watchAllNewOpenings ?? true,
        watchedCities: Array.isArray(incoming.watchedCities)
          ? incoming.watchedCities.map(String)
          : current.watchedCities ?? ['Chennai'],
        platforms: {
          district: incoming.platforms?.district !== false,
          bookmyshow: incoming.platforms?.bookmyshow !== false,
        },
        cronIntervalMinutes: 5,
        notifyOnNewDates:
          typeof incoming.notifyOnNewDates === 'boolean'
            ? incoming.notifyOnNewDates
            : true,
        notifications: {
          mentionUsername: String(incoming.notifications?.mentionUsername || '')
            .replace(/^@/, '')
            .trim(),
          githubRepo: String(incoming.notifications?.githubRepo || '').trim(),
        },
      };

      await fs.writeFile(CONFIG_PATH, JSON.stringify(nextConfig, null, 2) + '\n', 'utf-8');
      const notificationConfig = getNotificationConfig(nextConfig);
      res.json({ config: nextConfig, notificationConfig });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save config',
      });
    }
  });

  // 7. Send test GitHub Issue email alert (works immediately when GITHUB_TOKEN is set or in GitHub Actions)
  app.post('/api/notify/test', async (req: Request, res: Response) => {
    try {
      const config = await readJsonSafe<Record<string, unknown>>(CONFIG_PATH, {});
      const mentionUsername = String(req.body?.mentionUsername || '').trim();
      const result = await sendTicketNotification(
        {
          title: 'Showtime Radar — Test Ticket Alert',
          body: 'Your zero-secret BookMyShow & District ticket alert pipeline is active.',
          url: 'https://www.district.in/movies/chennai-movie-tickets',
          platform: 'district',
          city: 'Test',
          mentionOverride: mentionUsername,
        },
        config
      );
      res.json({ results: [result] });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to send test alert',
      });
    }
  });

  // Serve Vite in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Showtime Radar running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
