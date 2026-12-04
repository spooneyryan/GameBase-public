import assert from "node:assert/strict";
import test from "node:test";

import { createPerformanceMonitor } from "../core/perf.js";

/** Feed `seconds` of frames at a steady `fps`, starting at `from` ms. */
function feed(monitor, { fps, seconds, from = 0 }) {
  const frameMs = 1000 / fps;
  const total = Math.round(seconds * fps);
  let now = from;
  for (let index = 0; index <= total; index += 1) {
    monitor.frame(now);
    now += frameMs;
  }
  return now;
}

const make = (options = {}) => createPerformanceMonitor({ isHidden: () => false, ...options });

test("nothing is reported before a full window closes", () => {
  const monitor = make();
  monitor.frame(0);
  monitor.frame(500);
  assert.equal(monitor.stats.current, null);
  assert.equal(monitor.stats.sampleCount, 0);
});

test("a steady rate is measured accurately", () => {
  const monitor = make({ warmUpMs: 0 });
  feed(monitor, { fps: 60, seconds: 3 });
  assert.ok(Math.abs(monitor.stats.current - 60) < 2, `saw ${monitor.stats.current}`);
  assert.ok(Math.abs(monitor.stats.median - 60) < 2);
});

test("warm-up windows are shown live but excluded from the statistics", () => {
  const monitor = make({ warmUpMs: 2000 });
  // Two seconds at a terrible rate, then steady 60.
  const after = feed(monitor, { fps: 10, seconds: 2 });
  assert.equal(monitor.stats.sampleCount, 0, "warm-up contributes no samples");
  assert.ok(monitor.stats.current !== null, "but is still reported live");
  feed(monitor, { fps: 60, seconds: 3, from: after });
  assert.ok(monitor.stats.min > 30, `the 10 FPS start must not poison the minimum, saw ${monitor.stats.min}`);
});

test("a stall longer than the stale threshold discards the window", () => {
  const monitor = make({ warmUpMs: 0 });
  feed(monitor, { fps: 60, seconds: 3 });
  const before = monitor.stats.sampleCount;
  monitor.frame(100_000);        // a huge gap: a backgrounded tab
  monitor.frame(100_016);
  assert.equal(monitor.stats.sampleCount, before, "the stall itself is not a sample");
});

test("a hidden document parks the sampler", () => {
  let hidden = false;
  const monitor = createPerformanceMonitor({ warmUpMs: 0, isHidden: () => hidden });
  feed(monitor, { fps: 60, seconds: 2 });
  hidden = true;
  feed(monitor, { fps: 1, seconds: 5, from: 5000 });
  assert.ok(monitor.stats.min > 30, "throttled background frames never become samples");
});

test("quality degrades below the ratio of the observed baseline, not a fixed number", () => {
  const events = [];
  const monitor = make({ warmUpMs: 0, degradeSamples: 2 });
  monitor.onQualityChange((event) => events.push(event.degraded));

  // Establish a 144 Hz baseline, then drop to 90 — still far above 60, but
  // only 62% of what this display has been shown to do.
  const after = feed(monitor, { fps: 144, seconds: 4 });
  assert.equal(monitor.degraded, false);
  feed(monitor, { fps: 90, seconds: 4, from: after });
  assert.deepEqual(events, [true], `degraded once; stats ${JSON.stringify(monitor.summary())}`);
});

test("60 FPS on a 60 Hz display is never treated as degraded", () => {
  const monitor = make({ warmUpMs: 0 });
  feed(monitor, { fps: 60, seconds: 10 });
  assert.equal(monitor.degraded, false, "a fixed threshold would have tripped here");
});

test("recovery needs a higher ratio than the drop, so it cannot flap", () => {
  const events = [];
  const monitor = make({ warmUpMs: 0, degradeSamples: 2, restoreSamples: 3 });
  monitor.onQualityChange((event) => events.push(event.degraded));

  let now = feed(monitor, { fps: 120, seconds: 4 });
  now = feed(monitor, { fps: 60, seconds: 4, from: now });
  assert.equal(monitor.degraded, true);

  // 96 FPS is 80% of baseline: past the 72% degrade line but below the 85%
  // restore line, so it must stay degraded.
  now = feed(monitor, { fps: 96, seconds: 5, from: now });
  assert.equal(monitor.degraded, true, "the dead band between the two ratios");

  feed(monitor, { fps: 118, seconds: 5, from: now });
  assert.equal(monitor.degraded, false);
  assert.deepEqual(events, [true, false], "exactly one flip each way");
});

test("no quality verdict is issued without a trustworthy baseline", () => {
  const events = [];
  const monitor = make({ warmUpMs: 0, minBaseline: 24 });
  monitor.onQualityChange((event) => events.push(event.degraded));
  feed(monitor, { fps: 12, seconds: 10 });
  assert.deepEqual(events, [], "a machine that never ran well has nothing to compare against");
});

test("clear starts a genuinely fresh measurement", () => {
  const monitor = make({ warmUpMs: 0 });
  feed(monitor, { fps: 20, seconds: 3 });
  const low = monitor.stats.min;
  monitor.clear();
  assert.equal(monitor.stats.sampleCount, 0);
  assert.equal(monitor.stats.current, null);
  feed(monitor, { fps: 60, seconds: 3, from: 10_000 });
  assert.ok(monitor.stats.min > low, "the old outlier is gone for good");
});

test("the rolling window forgets old samples", () => {
  const monitor = make({ warmUpMs: 0, maxSamples: 3 });
  let now = feed(monitor, { fps: 15, seconds: 2 });
  now = feed(monitor, { fps: 60, seconds: 6, from: now });
  assert.equal(monitor.stats.sampleCount, 3);
  assert.ok(monitor.stats.min > 30, "the 15 FPS samples aged out");
});

test("summary is a flat, roundable payload", () => {
  const monitor = make({ warmUpMs: 0 });
  feed(monitor, { fps: 60, seconds: 3 });
  const summary = monitor.summary();
  assert.deepEqual(Object.keys(summary).sort(), [
    "degraded", "fpsBaseline", "fpsCurrent", "fpsMedian", "fpsMin", "samples",
  ]);
  assert.equal(Number.isInteger(summary.fpsMedian), true);
});
