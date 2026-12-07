const {
  FRAME_MOUNT_INTERVAL_MS,
  MAX_CONCURRENT_FRAME_REQUESTS,
  OVERLAY_COMPACT_MAX_ZOOM,
  OVERLAY_PX_COMPACT,
  OVERLAY_PX_FULL,
  PREFETCH_RADIUS,
  VIEWPORT_MIN_CHANGE_RATIO,
  overlaySizeForZoom,
  planFrameLoad,
  shouldCommitViewport,
  takeFrameBatch,
  viewportChangeRatio,
} = require('../radarFrames');

describe('overlaySizeForZoom', () => {
  it('requests the compact raster below zoom 8 and the full one above', () => {
    expect(overlaySizeForZoom(3)).toBe(OVERLAY_PX_COMPACT);
    expect(overlaySizeForZoom(7.9)).toBe(OVERLAY_PX_COMPACT);
    expect(overlaySizeForZoom(OVERLAY_COMPACT_MAX_ZOOM)).toBe(OVERLAY_PX_FULL);
    expect(overlaySizeForZoom(11)).toBe(OVERLAY_PX_FULL);
  });

  it('falls back to the full raster when the zoom is unknown', () => {
    expect(overlaySizeForZoom(undefined)).toBe(OVERLAY_PX_FULL);
    expect(overlaySizeForZoom(null)).toBe(OVERLAY_PX_FULL);
    expect(overlaySizeForZoom(Number.NaN)).toBe(OVERLAY_PX_FULL);
  });
});

describe('viewportChangeRatio', () => {
  it('is zero for an unchanged viewport', () => {
    const bounds = [-5, -3, 5, 3];
    expect(viewportChangeRatio(bounds, bounds)).toBe(0);
  });

  it('measures a pan relative to the viewport width', () => {
    // Moving one full viewport-width east is a 100% change.
    expect(viewportChangeRatio([-5, -3, 5, 3], [5, -3, 15, 3])).toBeCloseTo(
      1,
      5,
    );
    // Half a viewport is 50%.
    expect(viewportChangeRatio([-5, -3, 5, 3], [0, -3, 10, 3])).toBeCloseTo(
      0.5,
      5,
    );
  });

  it('treats a zoom as a change because the edges move', () => {
    // 10° wide → 5° wide keeps the centre but halves the span.
    expect(
      viewportChangeRatio([-5, -3, 5, 3], [-2.5, -1.5, 2.5, 1.5]),
    ).toBeCloseTo(0.25, 5);
  });

  it('counts a latitude-only pan', () => {
    // Half a viewport-height south: 3° of a 6° span.
    expect(viewportChangeRatio([-5, -3, 5, 3], [-5, -6, 5, 0])).toBeCloseTo(
      0.5,
      5,
    );
  });
});

describe('shouldCommitViewport', () => {
  it('commits when nothing has been committed yet', () => {
    expect(shouldCommitViewport([-5, -3, 5, 3], null)).toBe(true);
    expect(shouldCommitViewport([-5, -3, 5, 3], undefined)).toBe(true);
  });

  it('ignores missing bounds', () => {
    expect(shouldCommitViewport(null, [-5, -3, 5, 3])).toBe(false);
  });

  it('ignores a jitter below the 15% threshold', () => {
    // 1° east in a 10°-wide viewport = 10%.
    expect(shouldCommitViewport([-4, -3, 6, 3], [-5, -3, 5, 3])).toBe(false);
  });

  it('commits at and above the threshold', () => {
    // 15% of 10° = 1.5°.
    expect(VIEWPORT_MIN_CHANGE_RATIO).toBe(0.15);
    expect(shouldCommitViewport([-3.5, -3, 6.5, 3], [-5, -3, 5, 3])).toBe(true);
    expect(shouldCommitViewport([-3, -3, 7, 3], [-5, -3, 5, 3])).toBe(true);
  });

  it('accepts a custom threshold', () => {
    expect(shouldCommitViewport([-4, -3, 6, 3], [-5, -3, 5, 3], 0.05)).toBe(
      true,
    );
  });
});

describe('frame mount pacing', () => {
  it('spaces the frames after the initial burst', () => {
    // A 750 ms playback step against a 150 ms mount interval keeps ahead of
    // the animation without firing the whole timeline at once.
    expect(FRAME_MOUNT_INTERVAL_MS).toBe(150);
    expect(FRAME_MOUNT_INTERVAL_MS).toBeLessThan(750);
  });
});

describe('planFrameLoad', () => {
  it('returns nothing for an empty frame list', () => {
    expect(planFrameLoad(0, 0)).toEqual({
      immediate: [],
      prefetch: [],
      deferred: [],
    });
  });

  it('fetches the newest frame first, then its neighbours, then the rest', () => {
    const plan = planFrameLoad(8, 7);

    expect(plan.immediate).toEqual([7]);
    expect(plan.prefetch).toEqual([6, 5]);
    // Deferred frames are also newest-first: scrubbing back from "Now".
    expect(plan.deferred).toEqual([4, 3, 2, 1, 0]);
    expect(PREFETCH_RADIUS).toBe(2);
  });

  it('clamps an out-of-range current index to the newest frame', () => {
    expect(planFrameLoad(5, 99)).toEqual(planFrameLoad(5, 4));
  });

  it('prefetches both directions when the frame is mid-timeline', () => {
    const plan = planFrameLoad(10, 5);

    expect(plan.immediate).toEqual([5]);
    expect(plan.prefetch).toEqual([6, 4, 7, 3]);
    expect(plan.deferred).toEqual([9, 8, 2, 1, 0]);
  });

  it('never lists a frame twice', () => {
    const plan = planFrameLoad(3, 0);
    const all = [...plan.immediate, ...plan.prefetch, ...plan.deferred];

    expect(new Set(all).size).toBe(all.length);
    // Frames 1 and 2 are both inside the prefetch radius of frame 0.
    expect(plan.prefetch).toEqual([1, 2]);
    expect(plan.deferred).toEqual([]);
  });
});

describe('takeFrameBatch', () => {
  it('never returns more than the concurrency cap', () => {
    expect(takeFrameBatch([1, 2, 3, 4, 5])).toEqual([1, 2, 3]);
    expect(MAX_CONCURRENT_FRAME_REQUESTS).toBe(3);
  });

  it('leaves room for the requests already in flight', () => {
    expect(takeFrameBatch([1, 2, 3, 4, 5], 2)).toEqual([1]);
    expect(takeFrameBatch([1, 2, 3, 4, 5], 3)).toEqual([]);
  });

  it('returns nothing when the queue is empty', () => {
    expect(takeFrameBatch([], 0)).toEqual([]);
  });
});
