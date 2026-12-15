import fs from 'node:fs/promises';
import path from 'node:path';

export const IST = 'Asia/Kolkata';

export function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

export function warn(...args) {
  console.error(new Date().toISOString(), 'WARN', ...args);
}

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function istLabel(date = new Date()) {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: IST,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date) + ' IST'
  );
}

/** "07:30 PM" / "19:30" / "7:30 PM" -> minutes since midnight, or null. */
export function minutesOfDay(text) {
  const m = String(text || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[3] ? m[3].toUpperCase() : null;
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Named time windows used by watch filters. */
export function timeWindowOf(minutes) {
  if (minutes === null || minutes === undefined) return null;
  const h = minutes / 60;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 16) return 'afternoon';
  if (h >= 16 && h < 20) return 'evening';
  return 'night';
}

export function slugify(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function uniq(list) {
  return [...new Set((list || []).filter(Boolean))];
}

export function ageMinutes(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return Infinity;
  return (now - t) / 60000;
}

/** Normalised title for fuzzy matching: lowercase, letters/digits/spaces only. */
export function normaliseTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function titleMatches(query, title) {
  const q = normaliseTitle(query);
  const t = normaliseTitle(title);
  if (!q) return false;
  if (!t) return false;
  if (t.includes(q)) return true;
  // tolerate word-order differences such as "Kantara Chapter 1" vs "Kantara: A Legend Chapter-1"
  const qWords = q.split(' ').filter((w) => w.length > 2);
  if (!qWords.length) return false;
  return qWords.every((w) => t.includes(w));
}
