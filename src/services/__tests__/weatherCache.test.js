const React = require('react');
const renderer = require('react-test-renderer');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const {
  cacheWeatherData,
  getCachedWeatherData,
  clearWeatherCache,
  CACHE_MAX_AGE_MS,
} = require('../weatherCache');
const {useTodayForecast} = require('../../hooks/useTodayForecast');

const LAT = 40.71;
const LON = -74.01;

function sampleWeather() {
  return {
    base: {refreshTime: new Date('2026-09-27T10:00:00.000Z')},
    current: {weatherCode: 'RAIN', isDaylight: true},
    dailyForecast: [
      {
        date: new Date('2030-01-01T00:00:00.000Z'),
        day: {temperature: {temperature: 20}},
      },
    ],
    hourlyForecast: [
      {
        date: new Date('2030-01-01T12:00:00.000Z'),
        temperature: {temperature: 20},
      },
    ],
    minutelyForecast: [
      {
        date: new Date('2030-01-01T12:15:00.000Z'),
        minuteInterval: 15,
        precipitationIntensity: 0.2,
      },
    ],
    alerts: [
      {
        id: 'alert-1',
        severity: 'MINOR',
        startDate: new Date('2030-01-01T09:00:00.000Z'),
        endDate: new Date('2030-01-01T15:00:00.000Z'),
      },
    ],
  };
}

function TodayProbe({dailyForecast}) {
  const today = useTodayForecast(dailyForecast);
  return React.createElement('TodayProbe', {resolvedDate: today?.date ?? null});
}

describe('weatherCache date revival', () => {
  afterEach(async () => {
    await clearWeatherCache();
  });

  it('returns Date instances after a cache round-trip', async () => {
    await cacheWeatherData(LAT, LON, sampleWeather());

    const cached = await getCachedWeatherData(LAT, LON);

    expect(cached).not.toBeNull();
    expect(cached.weather.dailyForecast[0].date).toBeInstanceOf(Date);
    expect(cached.weather.hourlyForecast[0].date).toBeInstanceOf(Date);
    expect(cached.weather.minutelyForecast[0].date).toBeInstanceOf(Date);
    expect(cached.weather.base.refreshTime).toBeInstanceOf(Date);
    expect(cached.weather.alerts[0].startDate).toBeInstanceOf(Date);
    expect(cached.weather.alerts[0].endDate).toBeInstanceOf(Date);
  });

  it('lets useTodayForecast consume cached data without throwing', async () => {
    await cacheWeatherData(LAT, LON, sampleWeather());
    const cached = await getCachedWeatherData(LAT, LON);

    let tree;
    expect(() => {
      renderer.act(() => {
        tree = renderer.create(
          React.createElement(TodayProbe, {
            dailyForecast: cached.weather.dailyForecast,
          }),
        );
      });
    }).not.toThrow();

    const probe = tree.root.findByType('TodayProbe');
    expect(probe.props.resolvedDate).toBeInstanceOf(Date);
  });
});

describe('weatherCache staleness', () => {
  const KEY = `@zephyr_weather_cache_${LAT},${LON}`;

  afterEach(async () => {
    await clearWeatherCache();
  });

  async function seed(timestamp) {
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify({weather: sampleWeather(), timestamp}),
    );
  }

  it('reports the age of a fresh payload', async () => {
    await cacheWeatherData(LAT, LON, sampleWeather());

    const cached = await getCachedWeatherData(LAT, LON);

    expect(cached.ageMs).toBeGreaterThanOrEqual(0);
    expect(cached.ageMs).toBeLessThan(60 * 1000);
  });

  it('serves a 6-hour-old payload instead of discarding it', async () => {
    await seed(Date.now() - 6 * 60 * 60 * 1000);

    const cached = await getCachedWeatherData(LAT, LON);

    expect(cached).not.toBeNull();
    expect(cached.weather.current.weatherCode).toBe('RAIN');
    expect(cached.ageMs).toBeGreaterThanOrEqual(6 * 60 * 60 * 1000);
  });

  it('keeps a payload right up to the 7-day retention window', async () => {
    await seed(Date.now() - (CACHE_MAX_AGE_MS - 60 * 1000));

    const cached = await getCachedWeatherData(LAT, LON);

    expect(cached).not.toBeNull();
    expect(CACHE_MAX_AGE_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('purges a payload older than the retention window', async () => {
    await seed(Date.now() - (CACHE_MAX_AGE_MS + 60 * 1000));

    const cached = await getCachedWeatherData(LAT, LON);

    expect(cached).toBeNull();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });
});
