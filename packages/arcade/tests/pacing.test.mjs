import assert from "node:assert/strict";
import test from "node:test";

import { createPacingMonitor } from "../core/pacing.js";

/** Drive the monitor with evenly spaced frames, starting past the warm-up. */
function warm(monitor, { intervalMs = 8.333, frames = 200, from = 0 } = {}) {
  let at = from;
  // The first call only establishes a baseline; warm-up excludes the rest
  // until warmUpMs has passed, so run enough frames to be well clear of it.
  for (let i = 0; i < frames; i++) {
    monitor.frame(at);
    at += intervalMs;
  }
  return at;
}

test("steady frames produce a median at the display interval and no hiccups", () => {
  const monitor = createPacingMonitor();
  warm(monitor, { intervalMs: 8.333, frames: 400 });
  const stats = monitor.stats;
  assert.ok(Math.abs(stats.medianMs - 8.333) < 0.01);
  assert.ok(Math.abs(stats.hz - 120) < 1, `hz was ${stats.hz}`);
  assert.equal(stats.hiccupCount, 0);
});

test("warm-up frames are excluded from the statistics", () => {
  const monitor = createPacingMonitor({ warmUpMs: 1000 });
  // Sixty ugly 33 ms frames land entirely inside the first second...
  let at = 0;
  for (let i = 0; i < 30; i++) {
    monitor.frame(at);
    at += 33;
  }
  // ...and clean 120 Hz frames follow.
  for (let i = 0; i < 300; i++) {
    monitor.frame(at);
    at += 8.333;
  }
  const stats = monitor.stats;
  assert.ok(stats.medianMs < 9, "the startup stutter must not shape the median");
  assert.equal(stats.hiccupCount, 0, "startup stutter is not a hiccup");
});

test("one late frame is logged with its cost in frames", () => {
  const monitor = createPacingMonitor();
  const at = warm(monitor, { intervalMs: 8.333, frames: 400 });
  monitor.frame(at + 25); // ~3x the cadence: a real hitch
  warm(monitor, { intervalMs: 8.333, frames: 10, from: at + 25 + 8.333 });

  const stats = monitor.stats;
  assert.equal(stats.hiccupCount, 1);
  const [hiccup] = monitor.hiccups();
  assert.ok(hiccup.ms > 30, `delta was ${hiccup.ms}`);
  assert.ok(hiccup.frames > 3 && hiccup.frames < 5);
  assert.equal(hiccup.cause, "unknown", "no work time was supplied");
});

test("a hiccup names its cause when the caller supplies its work time", () => {
  const monitor = createPacingMonitor();
  let at = warm(monitor, { intervalMs: 8.333, frames: 400 });

  // The game itself burned 28 of the 30 ms: its own fault.
  monitor.frame(at += 30, 28);
  // The game did almost nothing and the frame still took 30 ms: imposed.
  at = warm(monitor, { intervalMs: 8.333, frames: 60, from: at + 8.333 });
  monitor.frame(at += 30, 1);

  const causes = monitor.hiccups().map((h) => h.cause);
  assert.deepEqual(causes, ["work", "external"]);
});

test("a stall or a hidden tab resets rather than recording a monster frame", () => {
  const monitor = createPacingMonitor();
  const at = warm(monitor, { intervalMs: 8.333, frames: 400 });
  const before = monitor.stats.totalFrames;
  monitor.frame(at + 5000); // restored tab: a gap, not a frame
  assert.equal(monitor.stats.totalFrames, before);
  assert.equal(monitor.stats.hiccupCount, 0);

  // The frames right after a restore are a fresh warm-up, not evidence.
  monitor.frame(at + 5000 + 8.333);
  assert.equal(monitor.stats.totalFrames, before);
});

test("a clock that runs backwards is dropped, not recorded", () => {
  const monitor = createPacingMonitor();
  const at = warm(monitor, { intervalMs: 8.333, frames: 400 });
  const before = monitor.stats.totalFrames;
  monitor.frame(at - 100);
  assert.equal(monitor.stats.totalFrames, before);
});

test("the tail percentiles see what the median hides", () => {
  const monitor = createPacingMonitor({ hiccupRatio: 10 }); // mute the log; this is about the distribution
  let at = 0;
  for (let i = 0; i < 700; i++) {
    monitor.frame(at);
    // One frame in fifty runs long — the "99% smooth" profile exactly.
    at += i % 50 === 0 ? 25 : 8.333;
  }
  const stats = monitor.stats;
  assert.ok(stats.medianMs < 9, "median says everything is fine");
  assert.ok(stats.p99Ms > 20, `p99 says otherwise: ${stats.p99Ms}`);
});

test("clear forgets samples, hiccups, and the warm-up baseline", () => {
  const monitor = createPacingMonitor();
  const at = warm(monitor, { intervalMs: 8.333, frames: 400 });
  monitor.frame(at + 40);
  monitor.clear();
  assert.equal(monitor.stats.sampleCount, 0);
  assert.equal(monitor.stats.hiccupCount, 0);
  assert.deepEqual(monitor.hiccups(), []);
});
