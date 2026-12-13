import assert from "node:assert/strict";
import test from "node:test";

import { createLoop } from "../core/loop.js";
import { createFrameCap } from "../platform/frame-cap.js";

/** A fake screen: `refresh(ms)` offers one frame to whatever asked for one. */
function fakeScreen() {
  let waiting = null;
  let next = 1;
  const cancelled = [];
  return {
    cancelled,
    requestFrame(callback) {
      waiting = { callback, handle: next++ };
      return waiting.handle;
    },
    cancelFrame(handle) {
      cancelled.push(handle);
      if (waiting && waiting.handle === handle) waiting = null;
    },
    refresh(ms) {
      const frame = waiting;
      waiting = null;
      frame?.callback(ms);
    },
  };
}

/** Run a screen at `hz` for `seconds` under a cap, counting the frames that got through. */
function framesDrawn(hz, cap, seconds = 1) {
  const screen = fakeScreen();
  const frames = createFrameCap({ cap, requestFrame: screen.requestFrame, cancelFrame: screen.cancelFrame });
  let drawn = 0;
  const loop = () => { drawn += 1; frames.request(loop); };
  frames.request(loop);
  const every = 1000 / hz;
  for (let i = 1; i <= hz * seconds; i += 1) screen.refresh(i * every);
  return drawn;
}

test("a cap below the refresh rate draws on a steady beat, not every other refresh", () => {
  // A minimum gap of 1000/90 ms would take every other 120 Hz refresh and give 60.
  const drawn = framesDrawn(120, 90);
  assert.ok(drawn >= 89 && drawn <= 91, `drew ${drawn}`);
  assert.equal(framesDrawn(144, 60), 60);
});

test("no cap, or a cap above the refresh rate, passes every frame", () => {
  assert.equal(framesDrawn(60, 0), 60);
  assert.equal(framesDrawn(60, Infinity), 60);
  assert.equal(framesDrawn(60, Number.NaN), 60);
  assert.equal(framesDrawn(60, 240), 60);
});

test("a function cap is read every frame, so a setting applies live", () => {
  const screen = fakeScreen();
  let cap = 30;
  const frames = createFrameCap({ cap: () => cap, requestFrame: screen.requestFrame, cancelFrame: screen.cancelFrame });
  let drawn = 0;
  const loop = () => { drawn += 1; frames.request(loop); };
  frames.request(loop);
  for (let i = 1; i <= 120; i += 1) screen.refresh(i * (1000 / 120));
  assert.equal(drawn, 30);
  assert.equal(frames.cap, 30);
  cap = 0;
  drawn = 0;
  for (let i = 121; i <= 240; i += 1) screen.refresh(i * (1000 / 120));
  assert.equal(drawn, 120);
  assert.equal(frames.cap, 0);
});

test("a beat fallen far behind starts again from now rather than catching up", () => {
  const screen = fakeScreen();
  const frames = createFrameCap({ cap: 30, requestFrame: screen.requestFrame, cancelFrame: screen.cancelFrame });
  const at = [];
  const loop = (ms) => { at.push(ms); frames.request(loop); };
  frames.request(loop);
  screen.refresh(0);
  screen.refresh(5000);         // a background tab, five seconds later
  for (let ms = 5001; ms <= 5100; ms += 1) screen.refresh(ms);
  // After the gap the beat restarts at 5000: one frame every 33 ms from
  // there, not a burst of the hundred-and-fifty frames that fell due unseen.
  assert.deepEqual(at.slice(0, 2), [0, 5000]);
  assert.equal(at.length, 5);
  assert.ok(at[2] >= 5000 + 1000 / 30 - 1, `then ${at[2]}`);
});

test("cancel stops the frame asked for most recently, after passed-over refreshes", () => {
  const screen = fakeScreen();
  const frames = createFrameCap({ cap: 10, requestFrame: screen.requestFrame, cancelFrame: screen.cancelFrame });
  let drawn = 0;
  frames.request(() => { drawn += 1; });
  screen.refresh(0);            // drawn, and the beat set 100 ms on
  frames.request(() => { drawn += 1; });
  screen.refresh(16);           // passed over: it asks again with a new handle
  frames.cancel();
  screen.refresh(200);
  assert.equal(drawn, 1);
  assert.equal(screen.cancelled.length, 1);
});

test("it drops into createLoop as its scheduler", () => {
  const screen = fakeScreen();
  const frames = createFrameCap({ cap: 30, requestFrame: screen.requestFrame, cancelFrame: screen.cancelFrame });
  let renders = 0;
  const loop = createLoop({ fixedStep: 1 / 60, render: () => { renders += 1; }, requestFrame: frames.request, cancelFrame: frames.cancel });
  loop.start();
  for (let i = 1; i <= 120; i += 1) screen.refresh(i * (1000 / 120));
  loop.stop();
  assert.equal(renders, 30);
  screen.refresh(2000);
  assert.equal(renders, 30, "stopped means stopped");
});
