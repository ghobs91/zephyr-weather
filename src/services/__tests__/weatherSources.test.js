const mockHasApiKey = jest.fn(() => false);

jest.mock('../../config/apiKeys', () => ({
  hasApiKey: (...args) => mockHasApiKey(...args),
}));

const {
  ALL_SOURCES,
  selectNationalSource,
  sourceAvailability,
} = require('../weatherSources');

const byId = (id) => ALL_SOURCES.find((source) => source.id === id);

describe('sourceAvailability', () => {
  beforeEach(() => mockHasApiKey.mockReturnValue(false));

  it('marks a covering national service as active', () => {
    expect(sourceAvailability(byId('nws'), 'US')).toBe('active');
    expect(sourceAvailability(byId('eccc'), 'CA')).toBe('active');
  });

  it('marks a national service outside its countries as not-for-region', () => {
    expect(sourceAvailability(byId('nws'), 'GB')).toBe('not-for-region');
    expect(sourceAvailability(byId('jma'), 'DE')).toBe('not-for-region');
  });

  it('leaves national services active when the country is unknown', () => {
    expect(sourceAvailability(byId('nws'), undefined)).toBe('active');
  });

  it('reports a key-gated service as gated in any region', () => {
    const gated = ALL_SOURCES.filter((source) => source.requiresApiKey);
    expect(gated.length).toBeGreaterThan(0);

    for (const source of gated) {
      expect(sourceAvailability(source, 'FR')).toBe('gated');
      expect(sourceAvailability(source, 'US')).toBe('gated');
    }
  });

  it('activates a gated service once its key is present', () => {
    mockHasApiKey.mockReturnValue(true);
    const meteoFrance = byId('meteoFrance');

    expect(sourceAvailability(meteoFrance, 'FR')).toBe('active');
    expect(mockHasApiKey).toHaveBeenCalledWith('meteoFrance');
  });

  it('always reports augmenting global models as active', () => {
    for (const id of ['open-meteo', 'metno-global', 'brightsky-global']) {
      expect(sourceAvailability(byId(id), 'GB')).toBe('active');
      expect(sourceAvailability(byId(id), undefined)).toBe('active');
    }
  });
});

describe('selectNationalSource stays consistent with availability', () => {
  beforeEach(() => mockHasApiKey.mockReturnValue(false));

  it('never selects a source that availability would call gated', () => {
    const selected = selectNationalSource('FR', 48.85, 2.35);

    expect(selected).toBeUndefined();
    expect(sourceAvailability(byId('meteoFrance'), 'FR')).toBe('gated');
  });

  it('selects the covering source for a supported country', () => {
    expect(selectNationalSource('US', 40.71, -74.01)?.id).toBe('nws');
  });
});
