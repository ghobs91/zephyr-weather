import {fetchWeather, fetchAirQuality} from './openMeteoService';
import {fetchNWSWeather, isUSLocation} from './nwsService';
import {fetchMetNoWeather} from './metnoService';
import {fetchBrightSkyWeather} from './brightSkyService';
import {fetchEcccWeather} from './ecccService';
import {fetchFmiWeather} from './fmiService';
import {fetchJmaWeather} from './jmaService';
import {fetchMeteoFranceWeather} from './meteoFranceService';
import {fetchKnmiWeather} from './knmiService';
import {fetchAemetWeather} from './aemetService';
import {fetchKmaWeather} from './kmaService';
import {fetchCwaWeather} from './cwaService';
import {fetchSgWeather} from './sgService';
import {fetchHkoWeather} from './hkoService';
import {fetchMyWeather} from './myService';
import {fetchMeteoAlarmAlerts} from './meteoAlarmService';
import {fetchSpaceWeather} from './swpcService';
import {fetchTides} from './noaaCoopsService';
import {combineEnsemble, EnsembleSource} from './ensembleService';
import {
  AUGMENTING_SOURCES,
  NATIONAL_SOURCES,
  selectNationalSource,
  WeatherSourceDef,
} from './weatherSources';
import {Weather} from '../types/weather';

type Fetcher = (
  lat: number,
  lon: number,
  tz: string,
  locationName?: string,
) => Promise<Weather | null>;

/**
 * National primary fetchers. Keyed providers are registered here as their
 * services are wired — an absent entry means the source is skipped and the
 * next usable source (ultimately Open-Meteo) takes over.
 */
const NATIONAL_FETCHERS: Partial<Record<string, Fetcher>> = {
  nws: async (lat, lon, tz) => {
    // NWS doesn't provide air quality; enrich the authoritative current
    // conditions with Open-Meteo's AQI so the heaviest source still has it.
    const weather = await fetchNWSWeather(lat, lon);
    const airQuality = await fetchAirQuality(lat, lon, tz).catch(() => null);
    if (weather.current && airQuality) {
      weather.current.airQuality = airQuality;
    }
    return weather;
  },
  eccc: fetchEcccWeather,
  fmi: fetchFmiWeather,
  jma: fetchJmaWeather,
  metno: fetchMetNoWeather,
  brightsky: fetchBrightSkyWeather,
  meteoFrance: fetchMeteoFranceWeather,
  knmi: fetchKnmiWeather,
  aemet: fetchAemetWeather,
  kma: fetchKmaWeather,
  cwa: fetchCwaWeather,
  sg: fetchSgWeather,
  hko: fetchHkoWeather,
  my: fetchMyWeather,
};

/** Global models used only to augment the primary (or replace it on failure). */
const AUGMENT_FETCHERS: Record<string, Fetcher> = {
  'open-meteo': fetchWeather,
  'metno-global': fetchMetNoWeather,
  'brightsky-global': fetchBrightSkyWeather,
};

/** Maps an augmenting registry id to the underlying service id, so the
 *  primary's own model is not fetched twice (e.g. Norway: met.no). */
const AUGMENT_SERVICE_ID: Record<string, string> = {
  'open-meteo': 'open-meteo',
  'metno-global': 'metno',
  'brightsky-global': 'brightsky',
};

const PRIMARY_WEIGHT = 3;
const AUGMENT_WEIGHT = 1;

const OPEN_METEO_ATTRIBUTION =
  AUGMENTING_SOURCES.find((source) => source.id === 'open-meteo')
    ?.attribution ?? 'Open-Meteo.com (CC-BY 4.0)';

/**
 * Feature feeds (space weather, tides, warnings) are decorative next to the
 * forecast: a sync throw, a rejection or a null must settle to a safe default
 * instead of taking the whole refresh down with it.
 */
function safeFeature<T>(
  call: () => Promise<T | null | undefined> | null | undefined,
  fallback: T,
): Promise<T> {
  try {
    return Promise.resolve(call()).then(
      (value) => (value ?? fallback) as T,
      () => fallback,
    );
  } catch {
    return Promise.resolve(fallback);
  }
}

/** A fetched source plus the attribution string to credit if it is used. */
interface SourcedWeather {
  source: EnsembleSource;
  attribution: string;
}

/** EUMETNET members covered by the MeteoAlarm warnings feed. */
const EUMETNET_COUNTRIES = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IS',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'CH',
  'GB',
  'RS',
  'BA',
  'MK',
  'AL',
  'ME',
  'MD',
  'UA',
  'TR',
]);

async function runFetcher(
  def: WeatherSourceDef,
  fetcher: Fetcher,
  lat: number,
  lon: number,
  tz: string,
  weight: number,
  locationName?: string,
): Promise<SourcedWeather | null> {
  try {
    const weather = await fetcher(lat, lon, tz, locationName);
    if (!weather) return null;
    return {
      source: {name: def.name, weather, weight},
      attribution: def.attribution,
    };
  } catch (err) {
    console.warn(`${def.name} fetch failed:`, err);
    return null;
  }
}

/**
 * Rounding used for the single-flight key. Two refreshes for the same place
 * (pager settle, foreground, pull-to-refresh) must share one fan-out; the same
 * coordinate is the same forecast.
 */
function flightKey(
  latitude: number,
  longitude: number,
  timezone: string,
  countryCode?: string,
): string {
  return `${latitude.toFixed(2)},${longitude.toFixed(2)}|${timezone}|${(
    countryCode ?? ''
  ).toUpperCase()}`;
}

/**
 * In-flight fan-outs, keyed by `flightKey`. Entries are removed as soon as the
 * request settles, so this is request coalescing, not caching.
 */
const inFlight = new Map<string, Promise<Weather>>();

/** Test hook — the map is module state and would leak between cases. */
export const __preferredWeatherTestUtils = {
  resetInFlight(): void {
    inFlight.clear();
  },
  inFlightCount(): number {
    return inFlight.size;
  },
};

/**
 * Fetches weather with national-official-first priority.
 *
 * The authoritative national service for `countryCode` (if integrated and
 * usable) is the primary source and carries dominant ensemble weight; a single
 * global model augments it for consensus and confidence. When the primary is
 * unavailable, the remaining global models are fetched so the screen still has
 * a cross-model consensus. Open-Meteo remains the global last resort.
 *
 * Concurrent calls for the same rounded coordinate share one fan-out.
 */
export async function fetchPreferredWeather(
  latitude: number,
  longitude: number,
  timezone: string,
  countryCode?: string,
  locationName?: string,
): Promise<Weather> {
  const key = flightKey(latitude, longitude, timezone, countryCode);
  const existing = inFlight.get(key);
  if (existing) return existing;

  let run: Promise<Weather>;
  run = fetchPreferredWeatherUncached(
    latitude,
    longitude,
    timezone,
    countryCode,
    locationName,
  ).finally(() => {
    if (inFlight.get(key) === run) inFlight.delete(key);
  });
  inFlight.set(key, run);
  return run;
}

async function fetchPreferredWeatherUncached(
  latitude: number,
  longitude: number,
  timezone: string,
  countryCode?: string,
  locationName?: string,
): Promise<Weather> {
  let primary: WeatherSourceDef | undefined = selectNationalSource(
    countryCode,
    latitude,
    longitude,
  );

  // US coverage is authoritative via api.weather.gov's own check when the
  // caller has no country code (e.g. a raw GPS fix before reverse geocoding).
  if (!primary && !countryCode) {
    const isUS = await isUSLocation(latitude, longitude).catch(() => false);
    if (isUS) primary = NATIONAL_SOURCES.find((s) => s.id === 'nws');
  }

  // Feature data is independent of the forecast ensemble — start it now so it
  // overlaps the network instead of queueing behind it.
  const spaceWeatherJob = safeFeature(() => fetchSpaceWeather(), null);
  const tidesJob =
    countryCode === 'US'
      ? safeFeature(() => fetchTides(latitude, longitude), null)
      : Promise.resolve(null);
  const meteoAlarmJob =
    countryCode && EUMETNET_COUNTRIES.has(countryCode.toUpperCase())
      ? safeFeature(() => fetchMeteoAlarmAlerts(latitude, longitude), [])
      : Promise.resolve([]);

  const primaryJob: Promise<SourcedWeather | null> = (() => {
    if (!primary) return Promise.resolve(null);
    const fetcher = NATIONAL_FETCHERS[primary.id];
    if (!fetcher) return Promise.resolve(null);
    return runFetcher(
      primary,
      fetcher,
      latitude,
      longitude,
      timezone,
      PRIMARY_WEIGHT,
      locationName,
    );
  })();

  // Global models, minus the primary's own model (never fetch the same upstream
  // twice, e.g. Norway: met.no).
  const usableAugments = AUGMENTING_SOURCES.filter(
    (source) => !(primary && AUGMENT_SERVICE_ID[source.id] === primary.id),
  );
  const [firstAugment, ...otherAugments] = usableAugments;

  const firstAugmentJob: Promise<SourcedWeather | null> =
    firstAugment && AUGMENT_FETCHERS[firstAugment.id]
      ? runFetcher(
          firstAugment,
          AUGMENT_FETCHERS[firstAugment.id],
          latitude,
          longitude,
          timezone,
          AUGMENT_WEIGHT,
          locationName,
        )
      : Promise.resolve(null);

  const [primaryResult, firstAugmentResult] = await Promise.all([
    primaryJob,
    firstAugmentJob,
  ]);

  const results = [primaryResult, firstAugmentResult].filter(
    (result): result is SourcedWeather => result !== null,
  );

  // Primary failed or does not exist for this country: widen the fan-out to the
  // remaining global models so confidence still reflects a cross-model check.
  if (!primaryResult) {
    const extraResults = await Promise.all(
      otherAugments
        .filter((source) => AUGMENT_FETCHERS[source.id])
        .map((source) =>
          runFetcher(
            source,
            AUGMENT_FETCHERS[source.id],
            latitude,
            longitude,
            timezone,
            AUGMENT_WEIGHT,
            locationName,
          ),
        ),
    );
    for (const result of extraResults) {
      if (result) results.push(result);
    }
  }

  let combined: Weather;
  const usedAttributions: string[] = [];
  if (!results.length) {
    console.warn('All weather sources failed, attempting final fallback');
    combined = await fetchWeather(latitude, longitude, timezone);
    usedAttributions.push(OPEN_METEO_ATTRIBUTION);
  } else {
    combined = combineEnsemble(results.map((result) => result.source));
    for (const result of results) {
      if (!usedAttributions.includes(result.attribution)) {
        usedAttributions.push(result.attribution);
      }
    }
  }
  combined.base = {
    ...(combined.base ?? {refreshTime: new Date()}),
    attribution: usedAttributions.join(' · '),
  };

  // Feature data — not ensemble inputs.
  const [spaceWeather, tides, meteoAlarmAlerts] = await Promise.all([
    spaceWeatherJob,
    tidesJob,
    meteoAlarmJob,
  ]);
  if (spaceWeather) combined.spaceWeather = spaceWeather;
  if (tides) combined.tides = tides;
  if (meteoAlarmAlerts.length) {
    const existing = combined.alerts ?? [];
    const seen = new Set(existing.map((alert) => alert.headline));
    combined.alerts = [
      ...existing,
      ...meteoAlarmAlerts.filter((alert) => !seen.has(alert.headline)),
    ];
  }

  return combined;
}
