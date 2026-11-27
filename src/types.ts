export interface CityInfo {
  name: string;
  code: string;
  slug: string;
  districtSlug: string;
}

export interface MovieItem {
  id: string;
  title: string;
  city: string;
  platform: 'district' | 'bookmyshow';
  status: 'TICKETS_OPEN' | 'COMING_SOON';
  url: string;
  languages: string[];
  formats: string[];
  genres: string[];
  censor: string;
  durationMins: number | null;
  releaseDate: string | null;
  posterUrl: string | null;
}

export interface PlatformScanMeta {
  ok: boolean;
  liveStatus: string;
  openCount: number;
  upcomingCount: number;
  sourceUrl: string;
  error?: string | null;
  note?: string | null;
}

export interface CityScanResponse {
  city: CityInfo;
  fetchedAt: string;
  district: PlatformScanMeta;
  bookmyshow: PlatformScanMeta;
  movies: MovieItem[];
}

export interface ShowSession {
  time: string;
  date: string;
  iso: string;
  minPrice: number | null;
  maxPrice: number | null;
  seatsAvailable: number;
  seatsTotal: number;
  currency: string;
}

export interface CinemaShowtimes {
  id: number | string;
  name: string;
  address: string;
  sessions: ShowSession[];
}

export interface MovieShowtimesResponse {
  ok: boolean;
  platform: string;
  url: string;
  title?: string;
  city?: string;
  isReleased?: boolean;
  ticketsOpen: boolean;
  minTicketPrice?: number | null;
  showDates: string[];
  totalSessions?: number;
  cinemas: CinemaShowtimes[];
  languages?: string[];
  fetchedAt?: string;
  error?: string;
}

export interface MovieAlert {
  id?: string;
  name: string;
  url?: string;
  city?: string;
  platform?: 'both' | 'district' | 'bookmyshow';
  filters?: string[];
  phone?: string;
  paused?: boolean;
  createdAt?: string;
}

export interface MonitorConfig {
  watchAllNewOpenings: boolean;
  watchedCities: string[];
  platforms: {
    district: boolean;
    bookmyshow: boolean;
  };
  cronIntervalMinutes: number;
  notifyOnNewDates: boolean;
  notifications: {
    mentionUsername: string;
    githubRepo: string;
  };
}

export interface DeliveryResult {
  channel: string;
  status: 'sent' | 'skipped' | 'error';
  detail: string;
}

export interface TicketEvent {
  id: string;
  type: 'NEW_OPENING' | 'ALERT_MATCH';
  platform: 'district' | 'bookmyshow';
  city: string;
  title: string;
  url: string;
  alertName?: string;
  formats?: string[];
  languages?: string[];
  showDates?: string[];
  sampleCinemas?: string[];
  sampleTimes?: string[];
  detectedAt: string;
  delivery: DeliveryResult[];
}

export interface TicketState {
  lastRunAt: string | null;
  seenMovies: Record<string, Record<string, { title: string; status: string; url: string; lastSeenAt: string }>>;
  alertNotified: Record<string, string>;
  recentEvents: TicketEvent[];
}

export interface NotificationConfigStatus {
  mode: 'github_issues';
  repo: string;
  mentionUser: string;
  hasGitHubToken: boolean;
  autoEnabledInGitHubActions: boolean;
}

export interface BootstrapResponse {
  cities: CityInfo[];
  config: MonitorConfig;
  alerts: MovieAlert[];
  state: TicketState;
  notificationConfig: NotificationConfigStatus;
  workflows: {
    checkTicketsYml: string;
    updateMetadataYml: string;
  };
}

export interface MonitorRunReport {
  startedAt: string;
  completedAt: string;
  scanSummary: Array<{
    city: string;
    platform: string;
    ok: boolean;
    liveStatus: string;
    openCount: number;
    upcomingCount: number;
  }>;
  newlyOpenedCount: number;
  alertMatchCount: number;
  newlyOpenedEvents: TicketEvent[];
  alertMatchEvents: TicketEvent[];
}
