import {DEFAULT_REFRESH_INTERVAL_MINUTES} from '../types/settings';
import type {Weather} from '../types/weather';

/**
 * Freshness policy shared by the app UI and the widget hand-off.
 *
 * A payload is considered stale once it is older than the user's refresh
 * cadence: at that point the app was supposed to have replaced it. Stale data
 * is still shown (see `src/services/weatherCache.ts`) — it is only labelled.
 */
export function refreshIntervalMs(minutes?: number | null): number {
  const value =
    typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
      ? minutes
      : DEFAULT_REFRESH_INTERVAL_MINUTES;
  return value * 60 * 1000;
}

/** Age of a payload in ms, or null when the timestamp is missing/invalid. */
export function weatherAgeMs(
  refreshTime?: Date | string | null,
  now: number = Date.now(),
): number | null {
  if (!refreshTime) return null;
  const time =
    refreshTime instanceof Date
      ? refreshTime.getTime()
      : new Date(refreshTime).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, now - time);
}

/** True when the payload is older than the user's refresh cadence. */
export function isWeatherStale(
  refreshTime?: Date | string | null,
  refreshIntervalMinutes?: number | null,
  now: number = Date.now(),
): boolean {
  const age = weatherAgeMs(refreshTime, now);
  if (age === null) return false;
  return age > refreshIntervalMs(refreshIntervalMinutes);
}

/**
 * A neighbouring pager page is worth prefetching when its payload is older
 * than this. Long enough that bouncing between two pages does not re-fetch,
 * short enough that a swipe lands on current weather.
 */
export const NEIGHBOUR_PREFETCH_MAX_AGE_MS = 5 * 60 * 1000;

/** Whether a background (non-visible) page should be refreshed ahead of time. */
export function shouldPrefetchWeather(
  weather: Weather | null | undefined,
  now: number = Date.now(),
): boolean {
  const age = weatherAgeMs(weather?.base?.refreshTime, now);
  if (age === null) return true;
  return age > NEIGHBOUR_PREFETCH_MAX_AGE_MS;
}

/** Compact relative age: "just now", "12m ago", "3h ago", "2d ago". */
export function formatRelativeTime(
  refreshTime: Date | string | number,
  now: number = Date.now(),
): string {
  const time =
    refreshTime instanceof Date
      ? refreshTime.getTime()
      : typeof refreshTime === 'number'
        ? refreshTime
        : new Date(refreshTime).getTime();
  if (Number.isNaN(time)) return 'unknown';
  const mins = Math.max(0, Math.floor((now - time) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** "3h ago" style label for an age already measured in milliseconds. */
export function formatAge(ageMs: number, now: number = Date.now()): string {
  return formatRelativeTime(now - ageMs, now);
}
