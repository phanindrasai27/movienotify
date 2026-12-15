/**
 * Format vocabulary: IMAX, 4DX, ICE, PXL, Dolby, ScreenX and friends.
 * A string like "IMAX 3D" yields two tags, so a watch for IMAX or for 3D both match it.
 */
const CANONICAL = [
  ['IMAX', /(^|[^A-Z])IMAX([^A-Z]|$)/],
  ['4DX', /(^|[^A-Z0-9])4DX([^A-Z0-9]|$)/],
  ['MX4D', /MX4D/],
  ['ICE', /(^|[^A-Z])ICE([^A-Z]|$)/],
  ['PXL', /P\s?\[?XL\]?/],
  ['EPIQ', /EPIQ/],
  ['SCREENX', /SCREEN\s?X/],
  ['DOLBY', /DOLBY/],
  ['ATMOS', /ATMOS/],
  ['ONYX', /ONYX/],
  ['LUXE', /LUXE/],
  ['70MM', /70\s?MM/],
  ['LASER', /LASER/],
  ['3D', /(^|[^A-Z0-9])3D([^A-Z0-9]|$)/],
  ['2D', /(^|[^A-Z0-9])2D([^A-Z0-9]|$)/],
];

/** Canonical tags found in any of the given strings. */
export function formatTags(...values) {
  const hay = values
    .flat(4)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .join(' ')
    .toUpperCase();
  if (!hay) return [];
  const tags = new Set();
  for (const [tag, re] of CANONICAL) if (re.test(hay)) tags.add(tag);
  return [...tags];
}

/** Turn a watch's format list into canonical tags. Unknown values are kept as-is. */
export function wantedFormats(list) {
  const out = new Set();
  for (const raw of list || []) {
    const tags = formatTags(raw);
    if (tags.length) tags.forEach((t) => out.add(t));
    else if (String(raw).trim()) out.add(String(raw).toUpperCase().trim());
  }
  return [...out];
}

export function formatMatches(availableTags, wanted) {
  if (!wanted || wanted.length === 0) return true;
  const have = availableTags || [];
  return wanted.some((w) => have.includes(w));
}
