export function normalizeCity(
  cityInput: string | Record<string, string>,
  citiesList: Array<Record<string, string>>
): { name: string; code: string; slug: string; districtSlug: string };

export function fetchDistrictCity(city: {
  name: string;
  code: string;
  slug: string;
  districtSlug?: string;
}): Promise<{
  platform: 'district';
  city: string;
  ok: boolean;
  liveStatus: string;
  sourceUrl?: string;
  fetchedAt: string;
  openCount?: number;
  upcomingCount?: number;
  error?: string;
  movies: Array<Record<string, unknown>>;
}>;

export function fetchBookMyShowCity(
  city: { name: string; code: string; slug: string; districtSlug?: string },
  options?: { usePlaywright?: boolean }
): Promise<{
  platform: 'bookmyshow';
  city: string;
  ok: boolean;
  liveStatus: string;
  sourceUrl?: string;
  note?: string;
  fetchedAt: string;
  openCount?: number;
  upcomingCount?: number;
  movies: Array<Record<string, unknown>>;
}>;

export function fetchDistrictMovieShowtimes(
  movieUrl: string
): Promise<Record<string, unknown>>;
