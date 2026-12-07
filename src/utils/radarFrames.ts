/**
 * Radar playback frame budgeting.
 *
 * The radar screen animates up to 20 government radar frames. Every frame is a
 * separate raster request, so the naive "mount all of them" approach issues 20
 * downloads the moment the map finishes loading, on cellular, for frames the
 * user may never scrub to. These helpers decide, in a pure and testable way:
 *
 *  - how big the requested raster should be for the current zoom,
 *  - when a viewport change is large enough to be worth refetching,
 *  - which frame is fetched first, which are prefetched around it, and which
 *    wait until the user actually presses play.
 */

/** Bounds order matches MapLibre's `LngLatBounds`: west, south, east, north. */
export type RadarBounds = [number, number, number, number];

/** Raster size requested while zoomed out — a global view gains nothing from 1024 px. */
export const OVERLAY_PX_COMPACT = 512;

/** Raster size requested while zoomed in, where the overlay fills the screen. */
export const OVERLAY_PX_FULL = 1024;

/** Below this zoom the overlay is requested at `OVERLAY_PX_COMPACT`. */
export const OVERLAY_COMPACT_MAX_ZOOM = 8;

/** Pan/zoom events settle for this long before the overlay bounds advance. */
export const VIEWPORT_DEBOUNCE_MS = 350;

/**
 * Minimum viewport change worth a refetch. A pan or pinch that moves the
 * viewport by less than this keeps the frames that are already loaded.
 */
export const VIEWPORT_MIN_CHANGE_RATIO = 0.15;

/** Frames fetched eagerly on either side of the visible one. */
export const PREFETCH_RADIUS = 2;

/** Upper bound on frame requests in flight at once (the rest queue up). */
export const MAX_CONCURRENT_FRAME_REQUESTS = 3;
/**
 * Spacing between two raster mounts once the initial burst is on screen.
 * Mounting a frame *is* the request (MapLibre fetches whatever ImageSource is
 * mounted), so the interval is the request budget: an `Image.prefetch` gate was
 * tried first and abandoned — the platform image loader never settled, so no
 * frame was ever mounted and the radar overlay stayed empty.
 */
export const FRAME_MOUNT_INTERVAL_MS = 150;

/** Raster pixel size for a given map zoom. */
export function overlaySizeForZoom(zoom: number | null | undefined): number {
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) {
    return OVERLAY_PX_FULL;
  }
  return zoom < OVERLAY_COMPACT_MAX_ZOOM ? OVERLAY_PX_COMPACT : OVERLAY_PX_FULL;
}

function span(from: number, to: number): number {
  return Math.abs(to - from);
}

/**
 * How different two viewports are, as a 0..1 ratio.
 *
 * Takes the largest of the width, height and centre-shift ratios, so a long
 * thin pan (moving fast across longitude in a short viewport) counts the same
 * as an equivalent area change.
 */
export function viewportChangeRatio(
  committed: RadarBounds,
  next: RadarBounds,
): number {
  const [cw, cs, ce, cn] = committed;
  const [nw, ns, ne, nn] = next;

  const width = Math.max(span(cw, ce), span(nw, ne), 1e-9);
  const height = Math.max(span(cs, cn), span(ns, nn), 1e-9);
  const widthRatio = Math.max(span(cw, nw), span(ce, ne)) / width;
  const heightRatio = Math.max(span(cs, ns), span(cn, nn)) / height;

  return Math.min(1, Math.max(widthRatio, heightRatio));
}

/** Whether a settled viewport is different enough to refetch overlay frames. */
export function shouldCommitViewport(
  next: RadarBounds | null | undefined,
  committed: RadarBounds | null | undefined,
  minRatio: number = VIEWPORT_MIN_CHANGE_RATIO,
): boolean {
  if (!next) return false;
  if (!committed) return true;
  return viewportChangeRatio(committed, next) >= minRatio;
}

export interface FrameLoadPlan {
  /** Fetched the moment the frame list exists — the frame the user sees. */
  immediate: number[];
  /** Fetched right after, nearest neighbours first, then further out. */
  prefetch: number[];
  /** Fetched only once playback starts. */
  deferred: number[];
}

/**
 * Order the frames by how much the user needs them.
 *
 * `currentIndex` is normally the newest frame (playback starts at "Now"), and
 * neighbours are ordered by distance so ±1 lands before ±2.
 */
export function planFrameLoad(
  frameCount: number,
  currentIndex: number,
  prefetchRadius: number = PREFETCH_RADIUS,
): FrameLoadPlan {
  if (frameCount <= 0) {
    return {immediate: [], prefetch: [], deferred: []};
  }

  const centre = Math.max(0, Math.min(currentIndex, frameCount - 1));
  const immediate = [centre];
  const taken = new Set(immediate);
  const prefetch: number[] = [];

  for (let distance = 1; distance <= prefetchRadius; distance++) {
    for (const candidate of [centre + distance, centre - distance]) {
      if (candidate < 0 || candidate >= frameCount || taken.has(candidate)) {
        continue;
      }
      taken.add(candidate);
      prefetch.push(candidate);
    }
  }

  // Whatever is left, newest first: scrubbing backwards from "Now" is the
  // common direction, and the oldest frames are the least interesting.
  const deferred: number[] = [];
  for (let index = frameCount - 1; index >= 0; index--) {
    if (!taken.has(index)) {
      deferred.push(index);
    }
  }

  return {immediate, prefetch, deferred};
}

/**
 * Pop the next chunk of indices to mount, never more than
 * `MAX_CONCURRENT_FRAME_REQUESTS` at a time.
 */
export function takeFrameBatch(
  pending: readonly number[],
  inFlight: number = 0,
  maxConcurrent: number = MAX_CONCURRENT_FRAME_REQUESTS,
): number[] {
  const capacity = Math.max(0, maxConcurrent - inFlight);
  if (capacity === 0 || pending.length === 0) {
    return [];
  }
  return pending.slice(0, capacity);
}
