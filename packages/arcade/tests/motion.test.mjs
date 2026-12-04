import assert from "node:assert/strict";
import test from "node:test";

import { createMotionInterpolator } from "../render/motion.js";

test("a pose is drawn a fraction of the way from last tick to this one", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("puck", 0, 0);
  motion.begin();
  motion.put("puck", 10, 20);

  assert.deepEqual(motion.at("puck", 0), { x: 0, y: 0, angle: 0 });
  assert.deepEqual(motion.at("puck", 0.5), { x: 5, y: 10, angle: 0 });
  assert.deepEqual(motion.at("puck", 1), { x: 10, y: 20, angle: 0 });
});

test("the first capture snaps — there is no previous pose to streak from", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("new", 100, 50);
  assert.deepEqual(motion.at("new", 0), { x: 100, y: 50, angle: 0 });
});

test("an id that missed a tick snaps instead of streaking across the gap", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("e1", 0, 0);
  motion.begin();
  motion.put("e1", 1, 0);
  motion.begin(); // e1 despawned this tick — no put
  motion.begin();
  motion.put("e1", 500, 0); // the pool reissued the id across the screen
  assert.equal(motion.at("e1", 0).x, 500, "must not glide from 1 to 500");
});

test("angles take the short way around", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("turret", 0, 0, 0.1);
  motion.begin();
  motion.put("turret", 0, 0, Math.PI * 2 - 0.1); // 0.2 radians the short way

  const pose = motion.at("turret", 0.5);
  // Halfway along the SHORT arc from 0.1 lands at exactly 0 (i.e. -0.0...),
  // not at Math.PI, which is where the naive average goes.
  assert.ok(Math.abs(Math.sin(pose.angle)) < 1e-9, `went the long way: ${pose.angle}`);
});

test("a jump past snapDistance is a teleport, not a motion", () => {
  const motion = createMotionInterpolator({ snapDistance: 50 });
  motion.begin();
  motion.put("hero", 0, 0);
  motion.begin();
  motion.put("hero", 3, 0); // ordinary walking still lerps
  assert.equal(motion.at("hero", 0.5).x, 1.5);
  motion.begin();
  motion.put("hero", 400, 0); // through the door
  assert.equal(motion.at("hero", 0.5).x, 400);
});

test("snap collapses the past — one id, or the whole world", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("a", 0, 0);
  motion.put("b", 0, 0);
  motion.begin();
  motion.put("a", 10, 0);
  motion.put("b", 10, 0);

  motion.snap("a");
  assert.equal(motion.at("a", 0).x, 10);
  assert.equal(motion.at("b", 0).x, 0, "b still lerps");

  motion.snap();
  assert.equal(motion.at("b", 0).x, 10);
});

test("an out object is filled instead of allocating", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("p", 0, 0);
  motion.begin();
  motion.put("p", 8, 6);
  const out = { x: -1, y: -1, angle: -1 };
  const result = motion.at("p", 0.5, out);
  assert.equal(result, out, "must return the same object");
  assert.deepEqual(out, { x: 4, y: 3, angle: 0 });
});

test("an unknown id is null, so callers can fall back to the raw pose", () => {
  const motion = createMotionInterpolator();
  assert.equal(motion.at("never", 0.5), null);
});

test("stale ids are eventually swept so a long session cannot hoard poses", () => {
  const motion = createMotionInterpolator();
  motion.begin();
  for (let i = 0; i < 100; i++) motion.put(`bullet:${i}`, i, 0);
  assert.equal(motion.size, 100);
  // The bullets are gone; only the hero keeps being captured.
  for (let i = 0; i < 300; i++) {
    motion.begin();
    motion.put("hero", i, 0);
  }
  assert.equal(motion.size, 1);
});

test("rollback re-stepping leaves exactly the corrected poses", () => {
  // A correction rewinds and re-steps: put runs again for each replayed tick.
  // The buffer must end as if the corrected ticks were the only ones played.
  const motion = createMotionInterpolator();
  motion.begin();
  motion.put("p", 0, 0);
  motion.begin();
  motion.put("p", 10, 0); // predicted — wrong
  // Correction arrives: re-step the same span with the real inputs.
  motion.begin();
  motion.put("p", 4, 0);
  motion.begin();
  motion.put("p", 6, 0);
  assert.deepEqual(motion.at("p", 0.5), { x: 5, y: 0, angle: 0 });
});
