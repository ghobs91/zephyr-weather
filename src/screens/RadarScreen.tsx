import React, {useState, useCallback, useEffect, useMemo, useRef} from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  type NativeSyntheticEvent,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  Map,
  Camera,
  ImageSource,
  Layer,
  type CameraRef,
  type MapRef,
  type LngLat,
  type LngLatBounds,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';

import {useWeatherStore} from '../store/weatherStore';
import {useThemeColors} from '../hooks/useThemeColors';
import {useResponsiveLayout} from '../utils/platformDetect';
import {
  FRAME_MOUNT_INTERVAL_MS,
  MAX_CONCURRENT_FRAME_REQUESTS,
  VIEWPORT_DEBOUNCE_MS,
  overlaySizeForZoom,
  planFrameLoad,
  shouldCommitViewport,
} from '../utils/radarFrames';
import {RootStackParamList} from '../navigation/RootNavigator';
import {FloatingGlassButton} from '../components/FloatingGlassButton';
import {RadarLegend} from '../components/RadarLegend';
import {
  findNearestStation,
  getAvailableScans,
  pickAnimationFrames,
  buildRadarImageUrl,
  NexradScan,
} from '../services/nexradService';
import {
  selectRadarProvider,
  wmsTimeSteps,
  buildEcccRadarUrl,
  buildDwdRadarUrl,
  selectSatelliteLayer,
  buildGibsSatUrl,
} from '../services/radarProviders';
import {WeatherCode} from '../types/weather';
import {t} from '../i18n';

const TIMELINE_HOURS = 2;
const PLAYBACK_INTERVAL_MS = 750; // ms per frame
const MAX_ANIMATION_FRAMES = 20;
/** Zoom the map opens at, and the value assumed before the first map event. */
const INITIAL_ZOOM = 7;

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

// OpenFreeMap basemap styles (keyless, open source). Vector tiles are rendered
// natively by MapLibre.
const OPENFREEMAP_DARK = 'https://tiles.openfreemap.org/styles/dark';
const OPENFREEMAP_LIGHT = 'https://tiles.openfreemap.org/styles/positron';

// Frame budgeting lives in src/utils/radarFrames.ts: how many pixels to ask
// for at the current zoom, how big a pan has to be before the frames are
// refetched, and the order frames are downloaded in.

// Attribution for the basemap itself; radar/satellite sources carry their own.
const BASE_MAP_ATTRIBUTION = '© OpenFreeMap · © OpenStreetMap';

// ---------------------------------------------------------------------------
// Map helpers
// ---------------------------------------------------------------------------

function formatTimeLabel(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${m.toString().padStart(2, '0')} ${ampm}`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RadarScreen() {
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const navigation = useNavigation<NavigationProp>();

  const {getCurrentLocation} = useWeatherStore();
  const {useDark, themeColors} = useThemeColors();

  const location = getCurrentLocation();
  const lat = location?.latitude ?? 39.8283;
  const lon = location?.longitude ?? -98.5795;

  const [sliderWidth, setSliderWidth] = useState(0);
  const [selectedTimeLabel, setSelectedTimeLabel] = useState('Now');
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [isPlaying, setIsPlaying] = useState(false);
  const [overlayMode, setOverlayMode] = useState<'radar' | 'satellite'>(
    'radar',
  );
  const playbackStepRef = useRef(0);

  // NEXRAD scan data from AWS S3
  const [frames, setFrames] = useState<NexradScan[]>([]);
  const [scanStatus, setScanStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );

  const now = useMemo(() => Date.now(), []);

  // Government radar provider for this location (NEXRAD / ECCC / DWD).
  // Null where no gov tile source is wired yet — the UI shows an honest
  // empty state rather than a third-party fallback (see radarProviders.ts).
  const provider = useMemo(
    () => selectRadarProvider(lat, lon, location?.countryCode),
    [lat, lon, location?.countryCode],
  );

  // ECCC serves separate rain/snow composites — pick by current conditions.
  const currentCode = location?.weather?.current?.weatherCode;
  const precipType: 'rain' | 'snow' =
    currentCode === WeatherCode.SNOW ||
    currentCode === WeatherCode.SNOW_LIGHT ||
    currentCode === WeatherCode.SNOW_HEAVY ||
    currentCode === WeatherCode.SLEET
      ? 'snow'
      : 'rain';

  // NASA GIBS satellite layer for this longitude (gov source).
  // Available everywhere — it is the fallback overlay where no
  // gov radar is wired yet.
  const satLayer = useMemo(() => selectSatelliteLayer(lon), [lon]);

  // Nearest NEXRAD station (NEXRAD provider only)
  const nearestStation = useMemo(
    () => findNearestStation(lat, lon),
    [lat, lon],
  );

  // Fetch animation frames: S3 scan listing for NEXRAD, TIME-stepped
  // WMS frames for ECCC/DWD (no listing API — the server snaps TIME
  // to the nearest available run).
  useEffect(() => {
    let cancelled = false;
    setScanStatus('loading');
    setIsPlaying(false);

    if (!provider) {
      // No gov radar for this region — still build a time-stepped frame
      // list so the global satellite overlay works, and default to it.
      const steps = wmsTimeSteps(TIMELINE_HOURS, 10);
      if (!cancelled) {
        const picked: NexradScan[] = steps.map((epochMs) => ({
          key: `sat-${epochMs}`,
          epochMs,
        }));
        setFrames(picked);
        setScanStatus(picked.length > 0 ? 'ready' : 'error');
        if (picked.length > 0) {
          playbackStepRef.current = picked.length - 1;
          setCurrentFrameIndex(picked.length - 1);
        }
        setOverlayMode('satellite');
      }
      return () => {
        cancelled = true;
      };
    }

    if (provider.kind === 'wms') {
      const steps = wmsTimeSteps(TIMELINE_HOURS, 10);
      if (!cancelled) {
        const picked: NexradScan[] = steps.map((epochMs) => ({
          key: `${provider.id}-${epochMs}`,
          epochMs,
        }));
        setFrames(picked);
        setScanStatus(picked.length > 0 ? 'ready' : 'error');
        if (picked.length > 0) {
          // Start at most recent frame
          playbackStepRef.current = picked.length - 1;
          setCurrentFrameIndex(picked.length - 1);
        }
      }
      return () => {
        cancelled = true;
      };
    }

    getAvailableScans(nearestStation.code, TIMELINE_HOURS)
      .then((scans) => {
        if (cancelled) return;
        const picked = pickAnimationFrames(scans, MAX_ANIMATION_FRAMES);
        setFrames(picked);
        setScanStatus(picked.length > 0 ? 'ready' : 'error');
        if (picked.length > 0) {
          // Start at most recent frame
          playbackStepRef.current = picked.length - 1;
          setCurrentFrameIndex(picked.length - 1);
        }
      })
      .catch(() => {
        if (!cancelled) setScanStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [provider, nearestStation.code]);

  // MapLibre map/camera refs. The OpenFreeMap vector basemap is rendered
  // natively; radar/satellite frames are georeferenced raster ImageSources
  // layered on top.
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);

  // Geographic bounds the current overlay frames were requested for. Kept
  // separate from the live viewport so frames stay anchored to their real
  // coordinates while panning; it advances only when frames are refetched.
  const [overlayBounds, setOverlayBounds] = useState<LngLatBounds>(() => [
    lon - 5,
    lat - 3,
    lon + 5,
    lat + 3,
  ]);

  // Recenter the camera when the selected location changes.
  useEffect(() => {
    cameraRef.current?.jumpTo({center: [lon, lat]});
  }, [lat, lon]);

  // Viewport commits are debounced. A pinch-zoom emits dozens of region
  // events, and refetching every frame on each one saturates the network for
  // frames the user never looks at. A settled viewport only advances the
  // overlay bounds when it moved by at least VIEWPORT_MIN_CHANGE_RATIO
  // (see src/utils/radarFrames.ts).
  const overlayBoundsRef = useRef(overlayBounds);
  const pendingBoundsRef = useRef<LngLatBounds | null>(null);
  const viewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    overlayBoundsRef.current = overlayBounds;
  }, [overlayBounds]);

  useEffect(
    () => () => {
      if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
      }
    },
    [],
  );

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      setMapReady(true);
      const {bounds, zoom: nextZoom} = event.nativeEvent;
      if (typeof nextZoom === 'number' && Number.isFinite(nextZoom)) {
        setZoom((previous) => (previous === nextZoom ? previous : nextZoom));
      }
      if (!bounds) return;
      pendingBoundsRef.current = bounds;
        if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
      }
      viewportTimerRef.current = setTimeout(() => {
        viewportTimerRef.current = null;
        const pending = pendingBoundsRef.current;
        const committed = shouldCommitViewport(
          pending,
          overlayBoundsRef.current,
        );
            if (!committed) return;
        overlayBoundsRef.current = pending as LngLatBounds;
        setOverlayBounds(pending as LngLatBounds);
      }, VIEWPORT_DEBOUNCE_MS);
    },
    [],
  );

  const handleMapLoaded = useCallback(() => {
    setMapReady(true);
    mapRef.current
      ?.getBounds()
      .then(setOverlayBounds)
      .catch(() => {});
  }, []);

  const [west, south, east, north] = overlayBounds;

  // A zoomed-out view gains nothing from a 1024 px raster: it is downscaled
  // onto a handful of screen pixels but costs four times the bytes.
  const overlayPx = useMemo(() => overlaySizeForZoom(zoom), [zoom]);

  // ImageSource corners: top-left, top-right, bottom-right, bottom-left.
  const overlayCoordinates = useMemo<[LngLat, LngLat, LngLat, LngLat]>(
    () => [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
    [west, south, east, north],
  );

  // Pre-compute overlay URLs for every frame — rendered all at once.
  // Radar comes from the gov radar provider; satellite always comes
  // from NASA GIBS (global, so it also covers regions without radar).
  const overlayUrls = useMemo(() => {
    if (frames.length === 0) return [];
    if (overlayMode === 'satellite') {
      return frames.map((f) =>
        buildGibsSatUrl(
          satLayer,
          west,
          south,
          east,
          north,
          overlayPx,
          overlayPx,
          f.epochMs,
        ),
      );
    }
    if (!provider) return [];
    if (provider.id === 'eccc') {
      return frames.map((f) =>
        buildEcccRadarUrl(
          west,
          south,
          east,
          north,
          overlayPx,
          overlayPx,
          f.epochMs,
          precipType,
        ),
      );
    }
    if (provider.id === 'dwd') {
      return frames.map((f) =>
        buildDwdRadarUrl(
          west,
          south,
          east,
          north,
          overlayPx,
          overlayPx,
          f.epochMs,
        ),
      );
    }
    return frames.map((f) =>
      buildRadarImageUrl(
        west,
        south,
        east,
        north,
        overlayPx,
        overlayPx,
        f.epochMs,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    overlayMode,
    satLayer.id,
    provider?.id,
    precipType,
    frames,
    west,
    south,
    east,
    north,
    overlayPx,
  ]);

  // Stop playback whenever the frame URL set changes (new station / bounds / layer).
  useEffect(() => {
    setIsPlaying(false);
  }, [overlayUrls]);

  // -- Frame mount budget ------------------------------------------------
  // Mounting a raster *is* the request: MapLibre fetches every ImageSource it
  // is given. So the visible frame plus its two nearest neighbours are mounted
  // as soon as the frame list exists, and the rest of the timeline is mounted
  // only when the user presses play, one frame per FRAME_MOUNT_INTERVAL_MS.
  // (This started as an Image.prefetch gate; the platform loader never settled,
  // so nothing was ever mounted — see src/utils/radarFrames.ts.)
  const [mountedFrameIndices, setMountedFrameIndices] = useState<number[]>([]);
  const mountedFrameSetRef = useRef<Set<number>>(new Set());
  const overlayUrlsRef = useRef<string[]>([]);
  const mountQueueRef = useRef<number[]>([]);
  const deferredFramesRef = useRef<number[]>([]);
  const mountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mountNextFrame = useCallback(() => {
    mountTimerRef.current = null;
    const index = mountQueueRef.current.shift();
    if (index === undefined) return;
    mountedFrameSetRef.current.add(index);
    setMountedFrameIndices(
      Array.from(mountedFrameSetRef.current).sort((a, b) => a - b),
    );
    if (mountQueueRef.current.length > 0) {
      mountTimerRef.current = setTimeout(mountNextFrame, FRAME_MOUNT_INTERVAL_MS);
    }
  }, []);

  // New frame set (station, bounds, layer or raster size changed): start over
  // from the newest frame. The first batch mounts at once — those are the
  // frames the user is looking at — and the remainder waits for playback.
  useEffect(() => {
    overlayUrlsRef.current = overlayUrls;
    if (mountTimerRef.current) clearTimeout(mountTimerRef.current);
    mountTimerRef.current = null;

    if (overlayUrls.length === 0) {
      mountedFrameSetRef.current = new Set();
      setMountedFrameIndices([]);
      mountQueueRef.current = [];
      deferredFramesRef.current = [];
      return;
    }

    const plan = planFrameLoad(overlayUrls.length, overlayUrls.length - 1);
    const burst = [...plan.immediate, ...plan.prefetch].slice(
      0,
      MAX_CONCURRENT_FRAME_REQUESTS,
    );
    mountedFrameSetRef.current = new Set(burst);
    setMountedFrameIndices([...burst].sort((a, b) => a - b));
    mountQueueRef.current = plan.prefetch.filter(
      (index) => !burst.includes(index),
    );
    deferredFramesRef.current = plan.deferred;
  }, [overlayUrls]);

  useEffect(
    () => () => {
      if (mountTimerRef.current) clearTimeout(mountTimerRef.current);
    },
    [],
  );

  // Playback is the only feature that needs the rest of the timeline.
  useEffect(() => {
    if (!isPlaying || deferredFramesRef.current.length === 0) return;
    mountQueueRef.current.push(...deferredFramesRef.current);
    deferredFramesRef.current = [];
    if (!mountTimerRef.current) {
      mountTimerRef.current = setTimeout(mountNextFrame, FRAME_MOUNT_INTERVAL_MS);
    }
  }, [isPlaying, mountNextFrame]);

  // Index of the frame currently painted, so a pending frame cannot blank the
  // map: the previous frame stays visible until the next one has downloaded.
  const [paintedFrameIndex, setPaintedFrameIndex] = useState(-1);
  useEffect(() => {
    if (mountedFrameSetRef.current.has(currentFrameIndex)) {
      setPaintedFrameIndex(currentFrameIndex);
    }
  }, [currentFrameIndex, mountedFrameIndices]);

  const visibleFrameIndex = mountedFrameSetRef.current.has(currentFrameIndex)
    ? currentFrameIndex
    : paintedFrameIndex;

  const framesPreloaded = mapReady && mountedFrameIndices.length > 0;

  // -- Frame-based timeline helpers --

  const setFrameByIndex = useCallback(
    (idx: number) => {
      if (frames.length === 0) return;
      const clamped = Math.max(0, Math.min(idx, frames.length - 1));
      playbackStepRef.current = clamped;
      setCurrentFrameIndex(clamped);

      const scan = frames[clamped];
      const isLast = clamped === frames.length - 1;
      setSelectedTimeLabel(
        isLast ? 'Now' : formatTimeLabel(new Date(scan.epochMs)),
      );
    },
    [frames],
  );

  const setFrameFromSliderPosition = useCallback(
    (x: number) => {
      if (sliderWidth <= 0 || frames.length === 0) return;
      const fraction = Math.max(0, Math.min(x, sliderWidth)) / sliderWidth;
      const idx = Math.round(fraction * (frames.length - 1));
      setFrameByIndex(idx);
    },
    [sliderWidth, frames, setFrameByIndex],
  );

  // Slider thumb
  const thumbX = useSharedValue(0);

  // Sync slider position when frame index changes
  useEffect(() => {
    if (sliderWidth <= 0 || frames.length === 0) return;
    const fraction = playbackStepRef.current / Math.max(1, frames.length - 1);
    thumbX.value = fraction * sliderWidth;
  }, [currentFrameIndex, sliderWidth, frames.length, thumbX]);

  const pausePlayback = useCallback(() => setIsPlaying(false), []);

  const sliderPanGesture = Gesture.Pan()
    .onStart((e) => {
      runOnJS(pausePlayback)();
      thumbX.value = Math.max(0, Math.min(e.x, sliderWidth));
    })
    .onUpdate((e) => {
      const clamped = Math.max(0, Math.min(e.x, sliderWidth));
      thumbX.value = clamped;
      runOnJS(setFrameFromSliderPosition)(clamped);
    })
    .onEnd(() => {});

  const sliderTapGesture = Gesture.Tap().onEnd((e) => {
    runOnJS(pausePlayback)();
    const clamped = Math.max(0, Math.min(e.x, sliderWidth));
    thumbX.value = withTiming(clamped, {duration: 100});
    runOnJS(setFrameFromSliderPosition)(clamped);
  });

  const composed = Gesture.Race(sliderPanGesture, sliderTapGesture);

  // Initialize slider to end
  useEffect(() => {
    if (sliderWidth > 0 && frames.length > 0) {
      thumbX.value = sliderWidth;
      setSelectedTimeLabel('Now');
    }
  }, [sliderWidth, frames.length, thumbX]);

  // Playback loop — steps through real NEXRAD scan frames
  useEffect(() => {
    if (!isPlaying || frames.length === 0) return;
    const interval = setInterval(() => {
      const next = (playbackStepRef.current + 1) % frames.length;
      playbackStepRef.current = next;
      setCurrentFrameIndex(next);
      const scan = frames[next];
      const isLast = next === frames.length - 1;
      setSelectedTimeLabel(
        isLast ? 'Now' : formatTimeLabel(new Date(scan.epochMs)),
      );
      // Update slider position
      const fraction = next / Math.max(1, frames.length - 1);
      thumbX.value = fraction * sliderWidth;
    }, PLAYBACK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isPlaying, frames, sliderWidth, thumbX]);

  const handleTogglePlayback = useCallback(() => {
    if (frames.length === 0 || !framesPreloaded) return;
    setIsPlaying((prev) => {
      if (!prev && playbackStepRef.current >= frames.length - 1) {
        playbackStepRef.current = 0;
      }
      return !prev;
    });
  }, [frames.length, framesPreloaded]);
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{translateX: thumbX.value - 12}],
  }));

  const fillStyle = useAnimatedStyle(() => ({
    width: thumbX.value,
  }));

  const timeLabels = useMemo(() => {
    const labels: {text: string; fraction: number}[] = [];
    for (let h = TIMELINE_HOURS; h >= 0; h--) {
      const d = new Date(now - h * 60 * 60 * 1000);
      labels.push({
        text: h === 0 ? 'Now' : formatTimeLabel(d),
        fraction: 1 - h / TIMELINE_HOURS,
      });
    }
    return labels;
  }, [now]);

  return (
    <View style={[styles.container, {backgroundColor: themeColors.background}]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 16,
            backgroundColor: themeColors.background,
          },
        ]}>
        <Text style={[styles.title, {color: themeColors.text}]}>Radar</Text>
        <Text style={[styles.subtitle, {color: themeColors.textSecondary}]}>
          {location?.city || 'Weather Radar'}
          {provider?.id === 'nexrad'
            ? ` · ${nearestStation.code}`
            : provider
              ? ` · ${provider.label} gov radar`
              : ` · ${satLayer.label} satellite`}
        </Text>

        {/* Overlay toggle: gov radar vs NASA satellite */}
        <View style={styles.layerToggle}>
          {(['radar', 'satellite'] as const).map((mode) => {
            const active = overlayMode === mode;
            const label =
              mode === 'radar'
                ? t('radar.layerRadar')
                : t('radar.layerSatellite');
            return (
              <TouchableOpacity
                key={mode}
                onPress={() => setOverlayMode(mode)}
                disabled={mode === 'radar' && !provider}
                accessibilityRole="button"
                accessibilityLabel={`${label} layer`}
                accessibilityState={{
                  selected: active,
                  disabled: mode === 'radar' && !provider,
                }}
                style={[
                  styles.layerButton,
                  {
                    backgroundColor: active
                      ? themeColors.primary
                      : themeColors.surface,
                    opacity: mode === 'radar' && !provider ? 0.4 : 1,
                  },
                ]}
                activeOpacity={0.75}>
                <Icon
                  name={mode === 'radar' ? 'radar' : 'satellite-variant'}
                  size={16}
                  color={active ? '#fff' : themeColors.textSecondary}
                />
                <Text
                  style={[
                    styles.layerButtonText,
                    {color: active ? '#fff' : themeColors.textSecondary},
                  ]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Map */}
      <View style={styles.mapContainer}>
        <Map
          ref={mapRef}
          style={styles.mapView}
          mapStyle={useDark ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT}
          logo={false}
          attribution={false}
          compass={false}
          touchRotate={false}
          touchPitch={false}
          onDidFinishLoadingMap={handleMapLoaded}
          onRegionDidChange={handleRegionDidChange}>
          <Camera
            ref={cameraRef}
            initialViewState={{center: [lon, lat], zoom: 7}}
            minZoom={3}
            maxZoom={12}
          />
          {/* Overlay — only frames whose raster has downloaded are mounted
              (see the frame budget above); the painted one is the only visible
              layer. */}
          {mountedFrameIndices.map((i) => (
            <ImageSource
              key={frames[i]?.key ?? `frame-${i}`}
              id={`overlay-${i}`}
              url={overlayUrls[i]}
              coordinates={overlayCoordinates}>
              <Layer
                id={`overlay-layer-${i}`}
                type="raster"
                paint={{
                  'raster-opacity':
                    i === visibleFrameIndex
                      ? overlayMode === 'satellite'
                        ? 1
                        : 0.7
                      : 0,
                }}
                layout={{
                  visibility: i === visibleFrameIndex ? 'visible' : 'none',
                }}
              />
            </ImageSource>
          ))}
        </Map>

        {/* Loading indicator */}
        {overlayUrls.length > 0 &&
          (!framesPreloaded || scanStatus === 'loading') && (
            <View style={styles.mapLoadingIndicator}>
              <ActivityIndicator size="small" color={themeColors.primary} />
            </View>
          )}

        {/* Scan loading banner */}
        {scanStatus === 'loading' && (
          <View
            style={[
              styles.scanBanner,
              {backgroundColor: themeColors.glassHighlight},
            ]}>
            <ActivityIndicator size="small" color={themeColors.primary} />
            <Text style={[styles.scanBannerText, {color: themeColors.text}]}>
              {overlayMode === 'satellite'
                ? `Loading ${satLayer.label} satellite…`
                : provider?.id === 'nexrad'
                  ? `Loading NEXRAD scans from ${nearestStation.code}…`
                  : provider
                    ? `Loading ${provider.label} government radar…`
                    : 'Loading radar…'}
            </Text>
          </View>
        )}

        {(overlayMode === 'radar'
          ? !provider || scanStatus === 'error'
          : scanStatus === 'error') && (
          <View
            style={[
              styles.scanBanner,
              {backgroundColor: themeColors.glassHighlight},
            ]}>
            <Icon
              name="alert-circle-outline"
              size={18}
              color={themeColors.textSecondary}
            />
            <Text
              style={[
                styles.scanBannerText,
                {color: themeColors.textSecondary},
              ]}>
              {!provider && overlayMode === 'radar'
                ? 'Government radar isn\u2019t available for this region yet'
                : overlayMode === 'satellite'
                  ? `No satellite data available from ${satLayer.label}`
                  : `No radar data available from ${provider?.label ?? 'government source'}`}
            </Text>
          </View>
        )}

        {/* Provider badge */}
        {scanStatus === 'ready' &&
          (overlayMode === 'satellite' || provider) && (
            <View
              style={[
                styles.stationBadge,
                {backgroundColor: themeColors.glassBase},
              ]}>
              <Icon name="radar" size={12} color={themeColors.primary} />
              <Text
                style={[
                  styles.stationBadgeText,
                  {color: themeColors.textSecondary},
                ]}>
                {overlayMode === 'satellite'
                  ? `${satLayer.label} · ${frames.length} frames`
                  : provider?.id === 'nexrad'
                    ? `${nearestStation.code} · ${nearestStation.distanceKm} km · ${frames.length} scans`
                    : `${provider?.label} · ${frames.length} frames`}
              </Text>
            </View>
          )}

        {/* Legend — provider-specific, collapsed to one chip. */}
        {scanStatus === 'ready' && (
          <View style={styles.legendContainer}>
            <RadarLegend
              themeColors={themeColors}
              overlayMode={overlayMode}
              providerId={provider?.id ?? null}
              precipType={precipType}
              frameLabel={selectedTimeLabel}
            />
          </View>
        )}

        {/* Attribution */}
        <View
          style={[
            styles.attribution,
            {backgroundColor: themeColors.glassBase},
          ]}>
          <Text
            style={[styles.attributionText, {color: themeColors.textTertiary}]}>
            {overlayMode === 'satellite'
              ? satLayer.attribution
              : provider
                ? provider.attribution
                : BASE_MAP_ATTRIBUTION}
          </Text>
        </View>
      </View>
      {/* mapContainer */}

      {/* Timeline */}
      <View
        style={[
          styles.timelineContainer,
          {
            backgroundColor: themeColors.surface,
            borderTopColor: themeColors.border,
            paddingBottom: insets.bottom + 16,
          },
        ]}>
        <View style={styles.timeDisplay}>
          <TouchableOpacity
            onPress={handleTogglePlayback}
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? t('radar.pause') : t('radar.play')}
            style={[
              styles.playButton,
              {
                backgroundColor:
                  frames.length > 0 && framesPreloaded
                    ? themeColors.primary
                    : themeColors.border,
              },
            ]}
            activeOpacity={0.75}
            disabled={frames.length === 0 || !framesPreloaded}>
            {frames.length > 0 && !framesPreloaded ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Icon
                name={isPlaying ? 'pause' : 'play'}
                size={18}
                color="#fff"
              />
            )}
          </TouchableOpacity>
          <Icon name="clock-outline" size={16} color={themeColors.primary} />
          <Text style={[styles.timeDisplayText, {color: themeColors.text}]}>
            {selectedTimeLabel}
          </Text>
        </View>

        <View
          style={[
            styles.sliderContainer,
            {
              maxWidth: layout.maxContentWidth
                ? layout.maxContentWidth - layout.contentPadding * 2
                : undefined,
              alignSelf: 'center',
              width: '100%',
              paddingHorizontal: layout.contentPadding,
            },
          ]}>
          <GestureDetector gesture={composed}>
            <Animated.View
              style={styles.sliderTrackWrapper}
              onLayout={(e) => setSliderWidth(e.nativeEvent.layout.width)}>
              <View
                style={[
                  styles.sliderTrack,
                  {backgroundColor: themeColors.border},
                ]}
              />
              {/* Scan tick marks on the slider track */}
              {frames.length > 0 &&
                sliderWidth > 0 &&
                frames.map((scan, i) => {
                  const fraction = i / Math.max(1, frames.length - 1);
                  return (
                    <View
                      key={scan.key}
                      style={[
                        styles.scanTick,
                        {
                          left: fraction * sliderWidth,
                          backgroundColor: themeColors.textTertiary,
                        },
                      ]}
                    />
                  );
                })}
              <Animated.View
                style={[
                  styles.sliderFill,
                  {backgroundColor: themeColors.primary},
                  fillStyle,
                ]}
              />
              <Animated.View
                style={[
                  styles.sliderThumb,
                  {
                    backgroundColor: themeColors.primary,
                    borderColor: themeColors.surface,
                  },
                  thumbStyle,
                ]}
              />
            </Animated.View>
          </GestureDetector>

          <View style={styles.timeLabels}>
            {timeLabels.map((label, i) => (
              <Text
                key={i}
                style={[
                  styles.timeLabelText,
                  {
                    color: themeColors.textTertiary,
                    left: `${label.fraction * 100}%`,
                    transform: [
                      {
                        translateX:
                          i === timeLabels.length - 1 ? -20 : i === 0 ? 0 : -15,
                      },
                    ],
                  },
                ]}>
                {label.text}
              </Text>
            ))}
          </View>
        </View>
      </View>

      {/* Floating close control */}
      <FloatingGlassButton
        icon="close"
        accessibilityLabel="Close radar"
        onPress={() => navigation.goBack()}
        themeColors={themeColors}
        isDark={useDark}
        style={[styles.closeButton, {top: insets.top + 8}]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  closeButton: {
    position: 'absolute',
    right: 16,
    zIndex: 30,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    marginTop: 2,
  },
  layerToggle: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  layerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  layerButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  mapContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  mapView: {
    flex: 1,
  },
  mapLoadingIndicator: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
  scanBanner: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  scanBannerText: {
    fontSize: 13,
    fontWeight: '500',
  },
  stationBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  stationBadgeText: {
    fontSize: 10,
    fontWeight: '500',
  },
  legendContainer: {
    position: 'absolute',
    bottom: 22,
    left: 8,
  },
  attribution: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  attributionText: {
    fontSize: 9,
  },
  timelineContainer: {
    borderTopWidth: 1,
    paddingTop: 12,
  },
  timeDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 12,
  },
  playButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  timeDisplayText: {
    fontSize: 16,
    fontWeight: '600',
  },
  sliderContainer: {
    height: 50,
  },
  sliderTrackWrapper: {
    height: 24,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 4,
    borderRadius: 2,
  },
  scanTick: {
    position: 'absolute',
    width: 2,
    height: 8,
    borderRadius: 1,
    top: 8,
    marginLeft: -1,
    opacity: 0.4,
  },
  sliderFill: {
    position: 'absolute',
    left: 0,
    height: 4,
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 3,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  timeLabels: {
    flexDirection: 'row',
    position: 'relative',
    height: 20,
    marginTop: 4,
  },
  timeLabelText: {
    position: 'absolute',
    fontSize: 10,
  },
});
