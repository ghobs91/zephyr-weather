import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';

const mockRefreshLocationWeather = jest.fn(() => Promise.resolve(true));

jest.mock('../../store/weatherStore', () => ({
  useWeatherStore: (selector) =>
    selector({
      refreshLocationWeather: mockRefreshLocationWeather,
      settings: {refreshInterval: 15},
    }),
}));

jest.mock('../../utils/liveActivityManager', () => ({
  syncLiveActivity: jest.fn(() => Promise.resolve()),
}));

const removeListener = jest.fn();
const appStateListeners = [];
const mockRemoveListener = removeListener;
const mockAppStateListeners = appStateListeners;

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: jest.fn((event, handler) => {
      mockAppStateListeners.push(handler);
      return {remove: mockRemoveListener};
    }),
  },
}));

const {useWeatherRefresh} = require('../useWeatherRefresh');
const {syncLiveActivity} = require('../../utils/liveActivityManager');

const location = {
  id: 'loc-1',
  latitude: 40.7128,
  longitude: -74.006,
  city: 'New York',
  timezone: 'America/New_York',
  weather: null,
};

let latest;

function Probe({loc, options}) {
  latest = useWeatherRefresh(loc, options);
  return null;
}

function render(props) {
  let tree;
  act(() => {
    tree = TestRenderer.create(<Probe {...props} />);
  });
  return tree;
}

describe('useWeatherRefresh', () => {
  beforeEach(() => {
    jest.useRealTimers();
    mockRefreshLocationWeather.mockClear();
    syncLiveActivity.mockClear();
    appStateListeners.length = 0;
  });

  it('runs one refresh cascade on mount for the selected location', async () => {
    const tree = render({loc: location});
    await act(async () => {});

    expect(mockRefreshLocationWeather).toHaveBeenCalledTimes(1);
    expect(mockRefreshLocationWeather).toHaveBeenCalledWith('loc-1');
    expect(syncLiveActivity).toHaveBeenCalledTimes(1);

    act(() => tree.unmount());
  });

  it('registers an AppState listener and a cadence interval for the owner', () => {
    jest.useFakeTimers();
    const tree = render({loc: location});

    expect(appStateListeners).toHaveLength(1);
    expect(jest.getTimerCount()).toBeGreaterThan(0);

    act(() => tree.unmount());
    expect(removeListener).toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('does nothing automatically for a page that is not selected', async () => {
    const tree = render({loc: location, options: {autoRefresh: false}});
    await act(async () => {});

    // No mount fetch, no foreground listener: the off-screen page is inert
    // until the user pulls it.
    expect(mockRefreshLocationWeather).not.toHaveBeenCalled();
    expect(appStateListeners).toHaveLength(0);
    expect(syncLiveActivity).not.toHaveBeenCalled();

    act(() => tree.unmount());
  });

  it('still refreshes an inert page on an explicit pull-to-refresh', async () => {
    const tree = render({loc: location, options: {autoRefresh: false}});

    await act(async () => {
      await latest.onRefresh();
    });

    expect(mockRefreshLocationWeather).toHaveBeenCalledTimes(1);
    expect(latest.refreshing).toBe(false);

    act(() => tree.unmount());
  });
});
