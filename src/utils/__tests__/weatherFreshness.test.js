const {
  refreshIntervalMs,
  weatherAgeMs,
  isWeatherStale,
  shouldPrefetchWeather,
  NEIGHBOUR_PREFETCH_MAX_AGE_MS,
  formatRelativeTime,
  formatAge,
} = require('../weatherFreshness');
const {
  DEFAULT_REFRESH_INTERVAL_MINUTES,
} = require('../../types/settings');

const NOW = new Date('2026-12-07T12:00:00.000Z').getTime();
const MINUTE = 60 * 1000;

describe('refreshIntervalMs', () => {
  it('converts supported cadences to milliseconds', () => {
    expect(refreshIntervalMs(15)).toBe(15 * MINUTE);
    expect(refreshIntervalMs(30)).toBe(30 * MINUTE);
    expect(refreshIntervalMs(60)).toBe(60 * MINUTE);
  });

  it('falls back to the default cadence for junk values', () => {
    expect(refreshIntervalMs(undefined)).toBe(
      DEFAULT_REFRESH_INTERVAL_MINUTES * MINUTE,
    );
    expect(refreshIntervalMs(0)).toBe(DEFAULT_REFRESH_INTERVAL_MINUTES * MINUTE);
    expect(refreshIntervalMs(NaN)).toBe(
      DEFAULT_REFRESH_INTERVAL_MINUTES * MINUTE,
    );
  });
});

describe('weatherAgeMs', () => {
  it('returns null when there is no timestamp', () => {
    expect(weatherAgeMs(undefined, NOW)).toBeNull();
    expect(weatherAgeMs(null, NOW)).toBeNull();
  });

  it('accepts Date instances and ISO strings', () => {
    expect(weatherAgeMs(new Date(NOW - 3 * MINUTE), NOW)).toBe(3 * MINUTE);
    expect(
      weatherAgeMs(new Date(NOW - 3 * MINUTE).toISOString(), NOW),
    ).toBe(3 * MINUTE);
  });

  it('never returns a negative age (clock skew)', () => {
    expect(weatherAgeMs(new Date(NOW + 5 * MINUTE), NOW)).toBe(0);
  });
});

describe('isWeatherStale', () => {
  const at = (mins) => new Date(NOW - mins * MINUTE);

  it('treats data inside the cadence window as fresh', () => {
    expect(isWeatherStale(at(29), 30, NOW)).toBe(false);
  });

  it('treats data past the cadence window as stale', () => {
    expect(isWeatherStale(at(31), 30, NOW)).toBe(true);
  });

  it('scales the window with the user cadence', () => {
    expect(isWeatherStale(at(45), 15, NOW)).toBe(true);
    expect(isWeatherStale(at(45), 60, NOW)).toBe(false);
  });

  it('is false when no timestamp is available', () => {
    expect(isWeatherStale(undefined, 30, NOW)).toBe(false);
  });
});

describe('relative age formatting', () => {
  it('formats ages the way the footer shows them', () => {
    expect(formatAge(30 * 1000, NOW)).toBe('just now');
    expect(formatAge(12 * MINUTE, NOW)).toBe('12m ago');
    expect(formatAge(3 * 60 * MINUTE, NOW)).toBe('3h ago');
    expect(formatAge(2 * 24 * 60 * MINUTE, NOW)).toBe('2d ago');
  });

  it('accepts dates directly', () => {
    expect(formatRelativeTime(new Date(NOW - 90 * MINUTE), NOW)).toBe('1h ago');
  });
});

describe('shouldPrefetchWeather', () => {
  const payload = (ageMs) => ({base: {refreshTime: new Date(NOW - ageMs)}});

  it('prefetches a neighbour with no data at all', () => {
    expect(shouldPrefetchWeather(undefined, NOW)).toBe(true);
    expect(shouldPrefetchWeather({base: {}}, NOW)).toBe(true);
  });

  it('prefetches a neighbour older than five minutes', () => {
    expect(shouldPrefetchWeather(payload(6 * MINUTE), NOW)).toBe(true);
    expect(shouldPrefetchWeather(payload(60 * MINUTE), NOW)).toBe(true);
  });

  it('leaves a fresh neighbour alone', () => {
    expect(shouldPrefetchWeather(payload(0), NOW)).toBe(false);
    expect(
      shouldPrefetchWeather(payload(NEIGHBOUR_PREFETCH_MAX_AGE_MS), NOW),
    ).toBe(false);
    expect(shouldPrefetchWeather(payload(4 * MINUTE), NOW)).toBe(false);
  });
});
