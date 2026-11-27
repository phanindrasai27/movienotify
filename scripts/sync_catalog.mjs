import fs from 'node:fs/promises';
import path from 'node:path';
import { fetchDistrictCity, fetchBookMyShowCity } from './scrapers.mjs';

const ROOT = process.cwd();
const CITIES_PATH = path.join(ROOT, 'data', 'cities.json');
const DISTRICT_OUT = path.join(ROOT, 'data', 'district_metadata.json');
const BMS_OUT = path.join(ROOT, 'data', 'metadata.json');

async function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

export async function syncCatalog({ usePlaywright = process.env.USE_PLAYWRIGHT_BMS === 'true' } = {}) {
  const cities = await readJsonSafe(CITIES_PATH, []);
  const districtMeta = await readJsonSafe(DISTRICT_OUT, {});
  const bmsMeta = await readJsonSafe(BMS_OUT, {});

  for (const city of cities) {
    console.log(`[Catalog Sync] Scanning ${city.name}...`);
    const dRes = await fetchDistrictCity(city);
    if (dRes.ok && dRes.movies.length > 0) {
      const formats = Array.from(new Set(dRes.movies.flatMap((m) => m.formats || [])));
      const languages = Array.from(new Set(dRes.movies.flatMap((m) => m.languages || [])));
      districtMeta[city.name] = {
        updatedAt: dRes.fetchedAt,
        movies: dRes.movies.map((m) => ({
          id: m.id,
          title: m.title,
          url: m.url,
          status: m.status === 'TICKETS_OPEN' ? 'NOW_SHOWING' : 'COMING_SOON',
          city: m.city,
          languages: m.languages,
          formats: m.formats,
          censor: m.censor,
          genres: m.genres,
          posterUrl: m.posterUrl,
        })),
        theatres: [],
        filters: {
          formats: formats.length ? formats.sort() : ['2D'],
          languages: languages.sort(),
        },
      };
    }

    const bRes = await fetchBookMyShowCity(city, { usePlaywright });
    if (bRes.ok && bRes.liveStatus.startsWith('live_') && bRes.movies.length > 0) {
      bmsMeta[city.name] = {
        updatedAt: bRes.fetchedAt,
        movies: bRes.movies.map((m) => ({
          id: m.id,
          title: m.title,
          url: m.url,
          status: m.status === 'TICKETS_OPEN' ? 'NOW_SHOWING' : 'COMING_SOON',
          city: m.city,
        })),
        theatres: bmsMeta[city.name]?.theatres || [],
        filters: bmsMeta[city.name]?.filters || {
          formats: ['2D', '3D', 'IMAX', '4DX'],
          languages: ['English', 'Hindi', 'Tamil', 'Telugu'],
        },
      };
    }
  }

  await fs.writeFile(DISTRICT_OUT, JSON.stringify(districtMeta, null, 2) + '\n', 'utf-8');
  await fs.writeFile(BMS_OUT, JSON.stringify(bmsMeta, null, 2) + '\n', 'utf-8');
  console.log('[Catalog Sync] Complete.');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  syncCatalog().catch((err) => {
    console.error('[Catalog Sync] Failed:', err);
    process.exit(1);
  });
}
