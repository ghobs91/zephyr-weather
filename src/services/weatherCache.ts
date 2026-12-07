import AsyncStorage from '@react-native-async-storage/async-storage';
import {Weather} from '../types/weather';

const CACHE_PREFIX = '@zephyr_weather_cache_';
/**
 * How long a payload stays on disk. Stale data is deliberately served (with
 * its age) instead of being thrown away: a 6-hour-old forecast beats an empty
 * screen on a plane or in a tunnel. Anything older than this is purged.
 */
export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface CacheEntry {
  weather: Weather;
  timestamp: number;
}

/** A cached payload plus how long ago it was written. */
export interface CachedWeather {
  weather: Weather;
  /** Age of the payload in milliseconds (`Date.now() - timestamp`). */
  ageMs: number;
}

/**
 * Weather fields that are `Date` objects in memory but ISO strings once
 * JSON-serialized. Consumers (date-fns, `useTodayForecast`, `.toISOString()`
 * keys) assume real `Date`s, so these must be revived on read.
 */
const DATE_FIELDS = new Set([
  'date',
  'refreshTime',
  'mainUpdateTime',
  'airQualityUpdateTime',
  'pollenUpdateTime',
  'minutelyUpdateTime',
  'alertsUpdateTime',
  'normalsUpdateTime',
  'riseTime',
  'setTime',
  'startDate',
  'endDate',
  'time',
  'updatedAt',
]);

/** JSON.parse reviver that restores known date fields to `Date` objects. */
function reviveDateFields(key: string, value: unknown): unknown {
  if (typeof value === 'string' && DATE_FIELDS.has(key)) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return value;
}

/**
 * Generates a cache key from coordinates (rounded to 2 decimal places
 * to allow minor GPS variance without cache misses).
 */
function cacheKey(latitude: number, longitude: number): string {
  const lat = Math.round(latitude * 100) / 100;
  const lon = Math.round(longitude * 100) / 100;
  return `${CACHE_PREFIX}${lat},${lon}`;
}

/**
 * Store weather data in the local cache.
 */
export async function cacheWeatherData(
  latitude: number,
  longitude: number,
  weather: Weather,
): Promise<void> {
  try {
    const entry: CacheEntry = {
      weather,
      timestamp: Date.now(),
    };
    await AsyncStorage.setItem(
      cacheKey(latitude, longitude),
      JSON.stringify(entry),
    );
  } catch (err) {
    console.error('Failed to cache weather data:', err);
  }
}

/**
 * Retrieve the last good payload for a coordinate, however old it is (up to
 * `CACHE_MAX_AGE_MS`). The caller decides what to do with staleness — callers
 * that need "fresh only" compare `ageMs` to their refresh interval.
 *
 * Returns null when no entry exists or it is older than the retention window.
 */
export async function getCachedWeatherData(
  latitude: number,
  longitude: number,
): Promise<CachedWeather | null> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(latitude, longitude));
    if (!raw) return null;

    const entry: CacheEntry = JSON.parse(raw, reviveDateFields);
    const age = Date.now() - entry.timestamp;

    if (age > CACHE_MAX_AGE_MS) {
      // Expired — clean up
      await AsyncStorage.removeItem(cacheKey(latitude, longitude)).catch(
        () => {},
      );
      return null;
    }

    return {weather: entry.weather, ageMs: Math.max(0, age)};
  } catch (err) {
    console.error('Failed to read cached weather data:', err);
    return null;
  }
}

/**
 * Clear all cached weather data.
 */
export async function clearWeatherCache(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const cacheKeys = keys.filter((k) => k.startsWith(CACHE_PREFIX));
    if (cacheKeys.length > 0) {
      await AsyncStorage.multiRemove(cacheKeys);
    }
  } catch (err) {
    console.error('Failed to clear weather cache:', err);
  }
}
