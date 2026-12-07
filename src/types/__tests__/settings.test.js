const {
  REFRESH_INTERVAL_OPTIONS,
  MIN_REFRESH_INTERVAL_MINUTES,
  DEFAULT_REFRESH_INTERVAL_MINUTES,
  defaultSettings,
  normalizeRefreshInterval,
  normalizeHomeCardOrder,
} = require('../settings');

describe('refresh interval settings', () => {
  it('exposes 15/30/60 as the only cadences', () => {
    expect([...REFRESH_INTERVAL_OPTIONS]).toEqual([15, 30, 60]);
    expect(MIN_REFRESH_INTERVAL_MINUTES).toBe(15);
    expect(defaultSettings.refreshInterval).toBe(
      DEFAULT_REFRESH_INTERVAL_MINUTES,
    );
  });

  it('passes supported values through', () => {
    for (const minutes of REFRESH_INTERVAL_OPTIONS) {
      expect(normalizeRefreshInterval(minutes)).toBe(minutes);
    }
    expect(normalizeRefreshInterval('30')).toBe(30);
  });

  it('clamps values below the floor to 15', () => {
    expect(normalizeRefreshInterval(1)).toBe(15);
    expect(normalizeRefreshInterval(0)).toBe(15);
    expect(normalizeRefreshInterval(-5)).toBe(15);
  });

  it('snaps odd values onto the nearest supported cadence', () => {
    expect(normalizeRefreshInterval(45)).toBe(30);
    expect(normalizeRefreshInterval(50)).toBe(60);
    expect(normalizeRefreshInterval(1000)).toBe(60);
  });

  it('falls back to the default for missing values', () => {
    expect(normalizeRefreshInterval(undefined)).toBe(
      DEFAULT_REFRESH_INTERVAL_MINUTES,
    );
    expect(normalizeRefreshInterval('nope')).toBe(
      DEFAULT_REFRESH_INTERVAL_MINUTES,
    );
  });
});

describe('app settings contract', () => {
  it('no longer carries the dead defaultForecastSource field', () => {
    expect('defaultForecastSource' in defaultSettings).toBe(false);
  });

  it('keeps every home card exactly once', () => {
    const order = normalizeHomeCardOrder(['daily', 'daily', 'bogus']);
    expect(order[0]).toBe('daily');
    expect(new Set(order).size).toBe(order.length);
  });
});
