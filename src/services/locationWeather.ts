import {Location, Weather} from '../types/weather';
import {fetchPreferredWeather} from './preferredWeatherService';
import {
  CachedWeather,
  cacheWeatherData,
  getCachedWeatherData,
} from './weatherCache';

export interface FetchAndCacheOptions {
  /**
   * Invoked with the last good payload (up to `CACHE_MAX_AGE_MS` old) before
   * the network request starts, so the UI can paint immediately instead of
   * waiting on the slowest provider.
   */
  onCached?: (cached: CachedWeather) => void;
}

/**
 * Reads the cache, then fetches fresh weather for one location and writes the
 * result back to the cache.
 *
 * Deliberately store-free: the store action (`refreshLocationWeather`) owns
 * state and error policy, which keeps this module importable from anywhere
 * (including tests) without pulling in Zustand.
 */
export async function fetchAndCacheWeather(
  location: Location,
  options: FetchAndCacheOptions = {},
): Promise<Weather> {
  const {latitude, longitude, timezone, countryCode, city, district, province} =
    location;

  // Serve whatever we already have first — even if it is hours old.
  const cached = await getCachedWeatherData(latitude, longitude);
  if (cached && options.onCached) options.onCached(cached);

  const weather = await fetchPreferredWeather(
    latitude,
    longitude,
    timezone,
    countryCode,
    city ?? district ?? province,
  );

  // Cache for offline use — never fail the refresh because the write failed.
  cacheWeatherData(latitude, longitude, weather).catch((err) =>
    console.error('Failed to cache weather:', err),
  );

  return weather;
}
