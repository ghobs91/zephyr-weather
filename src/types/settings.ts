export type ThemeMode = 'light' | 'dark' | 'system';
export type TemperatureUnit = 'celsius' | 'fahrenheit';
export type SpeedUnit = 'kmh' | 'mph' | 'ms' | 'kn';
export type PressureUnit = 'hpa' | 'mb' | 'inhg' | 'mmhg';
export type PrecipitationUnit = 'mm' | 'inch';
export type DistanceUnit = 'km' | 'mi';
export type TimeFormat = 'auto' | '12h' | '24h';

/** Reorderable home-screen cards (Alerts and attribution are fixed). */
export type HomeCardId =
  | 'current'
  | 'hourly'
  | 'daily'
  | 'details'
  | 'sunmoon'
  | 'pollen'
  | 'tides'
  | 'aurora';

export const defaultHomeCardOrder: HomeCardId[] = [
  'current',
  'hourly',
  'daily',
  'details',
  'sunmoon',
  'pollen',
  'tides',
  'aurora',
];

/**
 * Returns a complete, de-duplicated card order. Persisted settings from
 * before card ordering existed (or after a card is added) are padded with
 * any missing cards in their default position, so the UI never drops one.
 */
export function normalizeHomeCardOrder(
  order?: readonly string[],
): HomeCardId[] {
  const valid = new Set<string>(defaultHomeCardOrder);
  const seen = new Set<string>();
  const result: HomeCardId[] = [];
  for (const id of order ?? []) {
    if (valid.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id as HomeCardId);
    }
  }
  for (const id of defaultHomeCardOrder) {
    if (!seen.has(id)) result.push(id);
  }
  return result;
}

/**
 * Selectable auto-refresh cadences, in minutes. 15 is the floor: the
 * providers behind the app (NWS, Open-Meteo, MET Norway) publish on a
 * 10–60 minute cadence, and refreshing faster only burns their quota.
 */
export const REFRESH_INTERVAL_OPTIONS = [15, 30, 60] as const;
export type RefreshIntervalMinutes = (typeof REFRESH_INTERVAL_OPTIONS)[number];
export const MIN_REFRESH_INTERVAL_MINUTES = REFRESH_INTERVAL_OPTIONS[0];
export const DEFAULT_REFRESH_INTERVAL_MINUTES: RefreshIntervalMinutes = 60;

/**
 * Clamps any persisted/legacy value onto a supported cadence. Values below
 * the floor become the floor; unknown values fall back to the default.
 */
export function normalizeRefreshInterval(
  minutes: unknown,
): RefreshIntervalMinutes {
  const value = typeof minutes === 'number' ? minutes : Number(minutes);
  if (!Number.isFinite(value)) return DEFAULT_REFRESH_INTERVAL_MINUTES;
  if (value <= MIN_REFRESH_INTERVAL_MINUTES) {
    return MIN_REFRESH_INTERVAL_MINUTES;
  }
  let best: RefreshIntervalMinutes = REFRESH_INTERVAL_OPTIONS[0];
  for (const option of REFRESH_INTERVAL_OPTIONS) {
    if (Math.abs(option - value) < Math.abs(best - value)) best = option;
  }
  return best;
}

export interface AppSettings {
  theme: ThemeMode;
  temperatureUnit: TemperatureUnit;
  speedUnit: SpeedUnit;
  pressureUnit: PressureUnit;
  precipitationUnit: PrecipitationUnit;
  distanceUnit: DistanceUnit;
  timeFormat: TimeFormat;
  /** Auto-refresh cadence in minutes — drives both the app and the widget. */
  refreshInterval: RefreshIntervalMinutes;
  liveActivityEnabled: boolean;
  cardOrder: HomeCardId[];
}

export const defaultSettings: AppSettings = {
  theme: 'system',
  temperatureUnit: 'fahrenheit',
  speedUnit: 'mph',
  pressureUnit: 'inhg',
  precipitationUnit: 'inch',
  distanceUnit: 'mi',
  timeFormat: 'auto',
  refreshInterval: DEFAULT_REFRESH_INTERVAL_MINUTES,
  liveActivityEnabled: true,
  cardOrder: defaultHomeCardOrder,
};
