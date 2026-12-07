import {useState, useEffect, useCallback, useRef} from 'react';
import {AppState} from 'react-native';
import {useWeatherStore} from '../store/weatherStore';
import {syncLiveActivity} from '../utils/liveActivityManager';
import {refreshIntervalMs} from '../utils/weatherFreshness';
import {Location} from '../types/weather';

export interface UseWeatherRefreshOptions {
  /** Set false for pages that are mounted but not selected. Default true. */
  autoRefresh?: boolean;
}

/**
 * Weather refresh lifecycle for one location.
 *
 * All the work (cache → network → store) lives in the store's
 * `refreshLocationWeather` action; this hook only owns the *schedule*:
 *
 * - initial fetch when the location has no weather yet
 * - re-fetch when the app returns to the foreground
 * - periodic refresh at the user's configured cadence (15/30/60 min)
 * - pull-to-refresh state
 *
 * Pass `{autoRefresh: false}` for pages that are rendered but not selected
 * (the other locations in the horizontal pager): they keep a working
 * pull-to-refresh but stop running mount/foreground/interval refreshes, so a
 * foreground with N saved locations costs one cascade instead of N.
 *
 * The cache is served by the store action, so a slow or failed network never
 * blanks the screen: stale data stays visible and is labelled by the UI.
 */
export function useWeatherRefresh(
  location: Location | undefined,
  options: UseWeatherRefreshOptions = {},
) {
  const {autoRefresh = true} = options;
  const refreshLocationWeather = useWeatherStore(
    (state) => state.refreshLocationWeather,
  );
  const refreshInterval = useWeatherStore(
    (state) => state.settings.refreshInterval,
  );
  const [refreshing, setRefreshing] = useState(false);
  const locationRef = useRef(location);
  locationRef.current = location;

  const refreshWeather = useCallback(async () => {
    const loc = locationRef.current;
    if (!loc) return;
    const fresh = await refreshLocationWeather(loc.id);
    if (fresh) {
      // Reconcile the Lock Screen / Dynamic Island Live Activity.
      syncLiveActivity().catch((err) =>
        console.error('Failed to sync Live Activity:', err),
      );
    }
  }, [refreshLocationWeather]);

  // Initial fetch when the location has no cached weather
  useEffect(() => {
    if (!autoRefresh) return;
    if (location && !location.weather) {
      refreshWeather();
    }
  }, [autoRefresh, location, refreshWeather]);

  // Re-fetch when app returns to foreground
  useEffect(() => {
    if (!autoRefresh) return;
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && locationRef.current) {
        refreshWeather();
      }
    });
    return () => subscription.remove();
  }, [autoRefresh, refreshWeather]);

  // Periodic refresh at the user's cadence
  useEffect(() => {
    if (!autoRefresh || !location) return;
    const interval = setInterval(
      refreshWeather,
      refreshIntervalMs(refreshInterval),
    );
    return () => clearInterval(interval);
  }, [autoRefresh, location, refreshInterval, refreshWeather]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshWeather();
    } finally {
      setRefreshing(false);
    }
  }, [refreshWeather]);

  return {refreshing, onRefresh, refreshWeather};
}
