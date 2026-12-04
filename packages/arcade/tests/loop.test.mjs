import assert from "node:assert/strict";
import test from "node:test";

import { createLoop } from "../core/loop.js";

const noFrames = { requestFrame: () => 0, cancelFrame: () => {} };

test("a fixed-step loop runs whole steps and keeps the remainder", () => {
  const steps = [];
  const loop = createLoop({
    fixedStep: 0.01,
    update: (step) => steps.push(step),
    ...noFrames,
  });
  loop.step(0);      // establishes the baseline timestamp
  loop.step(25);     // 0.025s -> two steps, 0.005 left over
  assert.deepEqual(steps, [0.01, 0.01]);
  loop.step(30);     // +0.005 -> 0.010 accumulated -> one more step
  assert.equal(steps.length, 3);
});

test("every fixed step is identical regardless of frame timing", () => {
  const steps = [];
  const loop = createLoop({ fixedStep: 1 / 60, update: (step) => steps.push(step), ...noFrames });
  loop.step(0);
  loop.step(7);
  loop.step(53);
  loop.step(54);
  assert.ok(steps.length > 0);
  assert.ok(steps.every((step) => step === 1 / 60), "determinism depends on this");
});

test("a long stall is clamped instead of spiralling", () => {
  let count = 0;
  const loop = createLoop({
    fixedStep: 0.01,
    maxFrameTime: 0.25,
    maxStepsPerFrame: 8,
    update: () => { count += 1; },
    ...noFrames,
  });
  loop.step(0);
  loop.step(60_000);     // a minute in one frame: a restored background tab
  assert.equal(count, 8, "capped at maxStepsPerFrame");
});

test("leftover time is discarded once the step budget is exhausted", () => {
  const seen = [];
  const loop = createLoop({
    fixedStep: 0.01,
    maxStepsPerFrame: 2,
    update: () => seen.push("step"),
    render: (_dt, alpha) => seen.push(`alpha:${alpha}`),
    ...noFrames,
  });
  loop.step(0);
  loop.step(100);
  assert.deepEqual(
    seen,
    ["alpha:0", "step", "step", "alpha:0"],
    "the baseline frame renders, and no time carries into the next frame",
  );
});

test("render receives an interpolation alpha", () => {
  let alpha = null;
  const loop = createLoop({
    fixedStep: 0.01,
    render: (_dt, value) => { alpha = value; },
    ...noFrames,
  });
  loop.step(0);
  loop.step(15);   // one step consumed, half a step left
  assert.ok(Math.abs(alpha - 0.5) < 1e-9);
});

test("a backwards clock is treated as a dropped frame", () => {
  let count = 0;
  const loop = createLoop({ fixedStep: 0.01, update: () => { count += 1; }, ...noFrames });
  loop.step(1000);
  loop.step(900);
  assert.equal(count, 0, "never simulates in reverse");
});

test("a variable loop passes the clamped delta straight through", () => {
  const deltas = [];
  const loop = createLoop({
    fixedStep: null,
    maxFrameTime: 0.025,
    update: (dt) => deltas.push(dt),
    ...noFrames,
  });
  loop.step(0);
  loop.step(10);
  loop.step(1000);
  assert.deepEqual(deltas, [0.01, 0.025]);
});

test("pausing stops updates but keeps rendering every frame", () => {
  let updates = 0;
  let renders = 0;
  const loop = createLoop({
    fixedStep: 0.01,
    update: () => { updates += 1; },
    render: () => { renders += 1; },
    ...noFrames,
  });
  loop.step(0);
  assert.deepEqual([updates, renders], [0, 1], "the baseline frame draws");
  loop.setPaused(true);
  loop.step(100);
  loop.step(200);
  assert.equal(updates, 0, "nothing simulates while paused");
  assert.equal(renders, 3, "but a pause overlay still gets frames");
});

test("the paused interval never lands in a delta on resume", () => {
  let total = 0;
  const loop = createLoop({
    fixedStep: null,
    update: (dt) => { total += dt; },
    ...noFrames,
  });
  loop.step(0);
  loop.setPaused(true);
  loop.step(10_000);
  loop.setPaused(false);
  loop.step(10_010);
  loop.step(10_020);
  assert.ok(total < 0.05, `expected the pause to be excluded, saw ${total}s`);
});

test("start and stop drive the frame scheduler", () => {
  const requested = [];
  let cancelled = null;
  const loop = createLoop({
    requestFrame: (callback) => { requested.push(callback); return requested.length; },
    cancelFrame: (handle) => { cancelled = handle; },
  });
  loop.start();
  assert.equal(loop.running, true);
  assert.equal(requested.length, 1);
  loop.start();
  assert.equal(requested.length, 1, "starting twice is a no-op");
  loop.stop();
  assert.equal(loop.running, false);
  assert.equal(cancelled, 1);
});
