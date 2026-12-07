import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Location, Weather} from '../types/weather';
import {
  AppSettings,
  defaultSettings,
  normalizeHomeCardOrder,
  normalizeRefreshInterval,
} from '../types/settings';
import {updateLocationsList, updateAllLocationsWeatherData, updateWidgetSettings, restoreCachedWidgetData} from '../utils/widgetManager';
import {fetchAndCacheWeather} from '../services/locationWeather';

interface WeatherState {
  locations: Location[];
  currentLocationIndex: number;
  settings: AppSettings;
  isLoading: boolean;
  error: string | null;
  lastRefresh: Date | null;
  hasCompletedOnboarding: boolean;
  
  // Actions
  setLocations: (locations: Location[]) => void;
  addLocation: (location: Location) => void;
  removeLocation: (id: string) => void;
  updateLocation: (id: string, updates: Partial<Location>) => void;
  reorderLocations: (fromIndex: number, toIndex: number) => void;
  setCurrentLocationIndex: (index: number) => void;
  
  updateLocationWeather: (locationId: string, weather: Weather) => void;

  /**
   * The single refresh path for one location: serves the cached payload (even
   * if stale), fetches fresh data, and updates state. Resolves true when fresh
   * data was applied, false when the fetch failed (stale data is kept).
   */
  refreshLocationWeather: (locationId: string) => Promise<boolean>;
  
  updateSettings: (settings: Partial<AppSettings>) => void;
  resetSettings: () => void;
  
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setLastRefresh: (date: Date) => void;
  setHasCompletedOnboarding: (done: boolean) => void;
  
  getCurrentLocation: () => Location | undefined;
}

export const useWeatherStore = create<WeatherState>()(
  persist(
    (set, get) => ({
      locations: [],
      currentLocationIndex: 0,
      settings: defaultSettings,
      isLoading: false,
      error: null,
      lastRefresh: null,
      hasCompletedOnboarding: false,
      
      setLocations: (locations) => {
        // Update all locations weather data for widgets
        const state = get();
        updateAllLocationsWeatherData(locations, state.settings).catch(err =>
          console.error('Failed to update all locations:', err)
        );
        set({locations});
      },
      
      addLocation: (location) => set((state) => {
        const newLocations = [...state.locations, location];
        const newLocationIndex = newLocations.length - 1;
        // Update all locations list for widgets
        updateAllLocationsWeatherData(newLocations, state.settings).catch(err =>
          console.error('Failed to update all locations:', err)
        );
        return {
          locations: newLocations,
          currentLocationIndex: newLocationIndex,
        };
      }),
      
      removeLocation: (id) => set((state) => {
        const newLocations = state.locations.filter((l) => l.id !== id);
        // Update all locations list for widgets
        updateAllLocationsWeatherData(newLocations, state.settings).catch(err =>
          console.error('Failed to update all locations:', err)
        );
        return {
          locations: newLocations,
          currentLocationIndex: Math.min(
            state.currentLocationIndex,
            Math.max(0, newLocations.length - 1)
          ),
        };
      }),
      
      updateLocation: (id, updates) => set((state) => {
        const newLocations = state.locations.map((l) =>
          l.id === id ? {...l, ...updates} : l
        );
        // Update all locations weather data for widgets
        updateAllLocationsWeatherData(newLocations, state.settings).catch(err =>
          console.error('Failed to update all locations:', err)
        );
        return {locations: newLocations};
      }),
      
      reorderLocations: (fromIndex, toIndex) => set((state) => {
        const newLocations = [...state.locations];
        const [removed] = newLocations.splice(fromIndex, 1);
        newLocations.splice(toIndex, 0, removed);
        // Update all locations list for widgets
        updateAllLocationsWeatherData(newLocations, state.settings).catch(err =>
          console.error('Failed to update all locations:', err)
        );
        return {locations: newLocations};
      }),
      
      setCurrentLocationIndex: (index) => set(() => {
        return {currentLocationIndex: index};
      }),
      
      updateLocationWeather: (locationId, weather) => set((state) => {
        const updatedLocations = state.locations.map((l) =>
          l.id === locationId ? {...l, weather} : l
        );
        
        // Update all locations weather data for widgets
        updateAllLocationsWeatherData(updatedLocations, state.settings).catch(err => 
          console.error('Failed to update all locations:', err)
        );
        
        return {
          locations: updatedLocations,
          lastRefresh: new Date(),
        };
      }),
      
      refreshLocationWeather: async (locationId) => {
        const location = get().locations.find((l) => l.id === locationId);
        if (!location) return false;

        set({isLoading: true});
        try {
          const weather = await fetchAndCacheWeather(location, {
            onCached: ({weather: cachedWeather}) => {
              const current = get().locations.find((l) => l.id === locationId);
              // Never trade fresher in-memory data for an older cached payload.
              if (current && !current.weather) {
                get().updateLocationWeather(locationId, cachedWeather);
              }
            },
          });
          get().updateLocationWeather(locationId, weather);
          set({error: null});
          return true;
        } catch (err) {
          // Stale data already on screen beats an error banner.
          const current = get().locations.find((l) => l.id === locationId);
          if (!current?.weather) set({error: 'Failed to fetch weather data'});
          console.error('Error fetching weather:', err);
          return false;
        } finally {
          set({isLoading: false});
        }
      },

      updateSettings: (updates) => set((state) => {
        const newSettings = {...state.settings, ...updates};
        
        // Update all locations weather data with new settings
        updateAllLocationsWeatherData(state.locations, newSettings).catch(err => 
          console.error('Failed to update all locations:', err)
        );
        
        return {settings: newSettings};
      }),
      
      resetSettings: () => set((state) => {
        // Update all locations weather data with default settings
        updateAllLocationsWeatherData(state.locations, defaultSettings).catch(err => 
          console.error('Failed to update all locations:', err)
        );
        return {settings: defaultSettings};
      }),
      
      setLoading: (loading) => set({isLoading: loading}),
      
      setError: (error) => set({error}),
      
      setLastRefresh: (date) => set({lastRefresh: date}),

      setHasCompletedOnboarding: (done) => set({hasCompletedOnboarding: done}),
      
      getCurrentLocation: () => {
        const state = get();
        return state.locations[state.currentLocationIndex];
      },
    }),
    {
      name: 'zephyr-weather-storage',
      storage: createJSONStorage(() => AsyncStorage),
      // v2: dropped the never-read `defaultForecastSource` and clamped
      // `refreshInterval` onto a supported cadence.
      version: 2,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<WeatherState> & {
          settings?: Record<string, unknown>;
        };
        if (version >= 2 || !state.settings) return state as WeatherState;
        const legacy = {...state.settings};
        delete legacy.defaultForecastSource;
        return {
          ...state,
          settings: {
            ...defaultSettings,
            ...legacy,
            refreshInterval: normalizeRefreshInterval(legacy.refreshInterval),
            cardOrder: normalizeHomeCardOrder(legacy.cardOrder as string[]),
          } as AppSettings,
        } as WeatherState;
      },
      partialize: (state) => ({
        locations: state.locations.map((l) => ({...l, weather: undefined})),
        settings: state.settings,
        currentLocationIndex: state.currentLocationIndex,
        hasCompletedOnboarding: state.hasCompletedOnboarding,
      }),
      onRehydrateStorage: () => (state, error) => {
        if (state && !error && state.locations.length > 0) {
          updateLocationsList(state.locations).catch(err =>
            console.error('Failed to update locations list on rehydration:', err)
          );
          // Share the display unit so the widget extension can fetch its own
          // data in the right unit before the first app fetch completes.
          updateWidgetSettings(state.settings).catch(err =>
            console.error('Failed to update widget settings on rehydration:', err)
          );
          // Restore cached weather data immediately so widgets don't go blank
          // while the network fetch is in progress.
          restoreCachedWidgetData().catch(err =>
            console.error('Failed to restore cached widget data on rehydration:', err)
          );
        }
      },
    }
  )
);
