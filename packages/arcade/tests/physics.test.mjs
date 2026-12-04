// The rigid-body world: the geometry cases by themselves, then the promises
// that make the module worth shipping — stacks stand, energy is not invented,
// the same steps produce the same bits, snapshots restore exactly, sleeping
// bodies wake when touched, and an explosion launches what it should.

import test from "node:test";
import assert from "node:assert/strict";
import {
  boxAabb,
  boxCorners,
  closestOnBox,
  collideBoxCircle,
  collideBoxes,
  collideCircles,
  createPhysicsWorld,
  pointInBox,
} from "../physics/index.js";

const STEP = 1 / 120;

/** Advance a world by whole simulated seconds. */
function run(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let index = 0; index < steps; index += 1) world.step(STEP);
}

/** A world with a wide static floor at y=300, top surface included. */
function floorWorld(options = {}) {
  const world = createPhysicsWorld(options);
  world.addBox({ x: 360, y: 320, width: 2000, height: 40, static: true, friction: 0.8 });
  return world;
}

// --- geometry ---------------------------------------------------------------

test("box corners, AABB, containment, and closest point agree with each other", () => {
  const corners = boxCorners(100, 100, 20, 10, 1, 0);
  assert.deepEqual(corners[0], { x: 80, y: 90 });
  assert.deepEqual(corners[2], { x: 120, y: 110 });
  const aabb = boxAabb(100, 100, 20, 10, 1, 0);
  assert.deepEqual(aabb, { minX: 80, minY: 90, maxX: 120, maxY: 110 });
  assert.equal(pointInBox(119, 109, 100, 100, 20, 10, 1, 0), true);
  assert.equal(pointInBox(121, 100, 100, 100, 20, 10, 1, 0), false);
  const nearest = closestOnBox(200, 100, 100, 100, 20, 10, 1, 0);
  assert.deepEqual(nearest, { x: 120, y: 100 });
});

test("circle-circle: one contact on the line of centres, none when apart", () => {
  assert.deepEqual(collideCircles(0, 0, 10, 30, 0, 10), []);
  const [contact] = collideCircles(0, 0, 10, 15, 0, 10);
  assert.ok(contact);
  assert.equal(contact.nx, 1);
  assert.equal(contact.ny, 0);
  assert.ok(Math.abs(contact.penetration - 5) < 1e-12);
  assert.equal(contact.x, 10);
});

test("box-circle: side hit, corner hit, and centre-inside all resolve outward", () => {
  const [side] = collideBoxCircle(100, 100, 20, 20, 1, 0, 128, 100, 10);
  assert.ok(side, "side overlap must produce a contact");
  assert.ok(side.nx > 0.99, "normal points from box to circle");
  assert.ok(Math.abs(side.penetration - 2) < 1e-12);

  assert.equal(collideBoxCircle(100, 100, 20, 20, 1, 0, 140, 140, 10).length, 0, "corner gap of ~28px beats a 10px radius");

  const [inside] = collideBoxCircle(100, 100, 20, 20, 1, 0, 102, 100, 5);
  assert.ok(inside, "a centre inside the box still resolves");
  assert.ok(inside.nx > 0.99, "pushed out through the nearest face");
  assert.ok(inside.penetration > 20, "penetration spans the way out plus the radius");
});

test("box-box: a resting overlap yields two contact points with an upward-facing normal", () => {
  // B sits on A, overlapping by 2px.
  const contacts = collideBoxes(
    100, 100, 40, 10, 1, 0,
    100, 82, 20, 10, 1, 0,
  );
  assert.equal(contacts.length, 2, "a face-on-face rest needs two points or it seesaws");
  for (const contact of contacts) {
    assert.ok(Math.abs(contact.nx) < 1e-9, "normal is vertical");
    assert.equal(contact.ny, -1, "normal points from A up toward B");
    assert.ok(Math.abs(contact.penetration - 2) < 1e-9);
  }
  assert.deepEqual(collideBoxes(0, 0, 10, 10, 1, 0, 40, 0, 10, 10, 1, 0), [], "separated boxes produce nothing");
});

// --- the world --------------------------------------------------------------

test("a dropped box lands on the floor and comes to rest on its surface", () => {
  const world = floorWorld();
  const crate = world.addBox({ x: 360, y: 100, width: 40, height: 40 });
  run(world, 3);
  // Floor top is 300; a 40-tall crate rests with its centre near 280.
  assert.ok(Math.abs(crate.y - 280) < 1.5, `crate rests on the floor (y=${crate.y.toFixed(2)})`);
  assert.ok(Math.abs(crate.vx) < 1 && Math.abs(crate.vy) < 1, "and is still");
});

test("an eight-crate stack stands still for five simulated seconds", () => {
  const world = floorWorld();
  const crates = [];
  for (let level = 0; level < 8; level += 1) {
    crates.push(world.addBox({ x: 360, y: 280 - level * 40, width: 40, height: 40, friction: 0.5 }));
  }
  const before = crates.map((crate) => ({ x: crate.x, y: crate.y }));
  run(world, 5);
  crates.forEach((crate, level) => {
    assert.ok(Math.abs(crate.x - before[level].x) < 3, `level ${level} did not slide (moved ${Math.abs(crate.x - before[level].x).toFixed(2)}px)`);
    assert.ok(Math.abs(crate.y - before[level].y) < 3, `level ${level} did not sink or bounce`);
    assert.ok(Math.abs(crate.angle) < 0.05, `level ${level} did not tip`);
  });
});

test("restitution bounces and friction stops a slide, in proportion", () => {
  // A bouncy ball returns most of its height; a dead one does not.
  const bouncy = floorWorld();
  const ball = bouncy.addCircle({ x: 200, y: 100, radius: 10, restitution: 0.8 });
  let apexAfterBounce = 300;
  let falling = true;
  for (let index = 0; index < 600; index += 1) {
    bouncy.step(STEP);
    if (falling && ball.vy < 0) falling = false;
    if (!falling && ball.vy < 0 && ball.y < apexAfterBounce) apexAfterBounce = ball.y;
  }
  const dropHeight = 290 - 100;
  const reboundHeight = 290 - apexAfterBounce;
  assert.ok(reboundHeight > dropHeight * 0.4, `a 0.8-restitution ball rebounds well (got ${reboundHeight.toFixed(0)}px of ${dropHeight}px)`);
  assert.ok(reboundHeight < dropHeight, "but never above where it started");

  // Sliding: high friction stops sooner than low friction.
  const slideDistance = (friction) => {
    const world = floorWorld();
    const puck = world.addBox({ x: 100, y: 280, width: 40, height: 40, friction, velocity: { x: 300, y: 0 } });
    run(world, 2);
    return puck.x - 100;
  };
  const rough = slideDistance(0.6);
  const slick = slideDistance(0.05);
  assert.ok(rough < slick - 40, `friction shortens the slide (rough ${rough.toFixed(0)}px vs slick ${slick.toFixed(0)}px)`);
});

test("a fired ball knocks a stack over", () => {
  const world = floorWorld();
  const crates = [];
  for (let level = 0; level < 4; level += 1) {
    crates.push(world.addBox({ x: 600, y: 280 - level * 40, width: 40, height: 40 }));
  }
  const before = crates.map((crate) => ({ x: crate.x, y: crate.y }));
  // Fast and flat enough to reach x=600 before gravity brings it down.
  world.addCircle({ x: 140, y: 270, radius: 12, density: 4, velocity: { x: 900, y: -300 } });
  run(world, 3);
  // Punching a block out drops everything above it straight down, so both
  // axes count as "moved".
  const moved = crates.filter((crate, level) =>
    Math.abs(crate.x - before[level].x) > 30 ||
    Math.abs(crate.y - before[level].y) > 30 ||
    Math.abs(crate.angle) > 0.3);
  assert.ok(moved.length >= 2, `the impact rearranges the stack (${moved.length} crates moved)`);
});

test("an explosion launches near crates hard, far crates gently, distant ones not at all", () => {
  const world = floorWorld({ sleep: false });
  const near = world.addBox({ x: 360, y: 280, width: 40, height: 40 });
  const far = world.addBox({ x: 560, y: 280, width: 40, height: 40 });
  const outside = world.addBox({ x: 900, y: 280, width: 40, height: 40 });
  // A 40×40 crate weighs 1.6 (area/1000), so an impulse in the hundreds is a
  // proper launch — Δv is impulse over mass.
  const reached = world.explode({ x: 360, y: 310, radius: 220, impulse: 800 });
  assert.equal(reached, 2);
  assert.ok(near.vy < -300, `the blast under the near crate launches it up (vy=${near.vy.toFixed(0)})`);
  const nearSpeed = Math.sqrt(near.vx ** 2 + near.vy ** 2);
  const farSpeed = Math.sqrt(far.vx ** 2 + far.vy ** 2);
  assert.ok(farSpeed > 0, "the far crate still feels it");
  assert.ok(farSpeed < nearSpeed / 2, "but far less");
  assert.equal(outside.vx, 0, "outside the radius nothing happens");
  assert.ok(Math.abs(far.w) > 0, "an off-centre blast spins what it hits");
});

test("still bodies sleep, and a touch or an explosion wakes them", () => {
  const world = floorWorld();
  const crate = world.addBox({ x: 360, y: 280, width: 40, height: 40 });
  run(world, 2);
  assert.equal(crate.sleeping, true, "a settled crate sleeps");
  assert.equal(crate.vx, 0);

  // A dropped ball lands on it and wakes it.
  world.addCircle({ x: 360, y: 120, radius: 10, density: 4 });
  run(world, 0.8);
  assert.equal(crate.sleeping, false, "contact from a falling body wakes the sleeper");

  run(world, 3);
  const settled = world.bodies.filter((body) => !body.static && body.sleeping).length;
  assert.ok(settled >= 1, "the pile sleeps again");
  world.explode({ x: 360, y: 280, radius: 300, impulse: 400 });
  assert.equal(world.bodies.filter((body) => !body.static && body.sleeping).length, 0, "an explosion wakes everything in range");
});

test("begin-contact events report hits with their impulse, and rest stays silent", () => {
  const world = floorWorld();
  const crate = world.addBox({ x: 360, y: 200, width: 40, height: 40 });
  run(world, 1.5);
  const events = world.drainEvents().filter((event) => event.type === "contact");
  // A hard landing may rock and touch down twice — each is a real hit — but
  // it must be a couple of events, not a stream.
  assert.ok(events.length >= 1 && events.length <= 3, `a landing is a few hits, not a stream (got ${events.length})`);
  assert.ok(events[0].impulse > 0, "the hit carries its impulse");
  assert.ok(events[0].speed > 100, "and the approach speed");
  assert.deepEqual([events[0].a, events[0].b].sort(), [1, crate.id].sort().map(Number));
  run(world, 1);
  assert.equal(world.drainEvents().length, 0, "resting produces nothing further — that is the promise games lean on");
});

test("bounds culling removes what leaves the field and says so", () => {
  const world = createPhysicsWorld({ bounds: { minX: 0, minY: 0, maxX: 720, maxY: 360 }, boundsMargin: 50 });
  const ball = world.addCircle({ x: 100, y: 100, radius: 10, velocity: { x: 4000, y: -4000 }, data: { kind: "shot" } });
  run(world, 1);
  assert.equal(world.body(ball.id), null, "the ball left and was removed");
  const left = world.drainEvents().filter((event) => event.type === "left");
  assert.equal(left.length, 1);
  assert.equal(left[0].id, ball.id);
  assert.deepEqual(left[0].data, { kind: "shot" });
});

test("bodyAt finds the topmost body under a point; remove and clear do what they say", () => {
  const world = floorWorld();
  const under = world.addBox({ x: 360, y: 280, width: 40, height: 40 });
  const over = world.addBox({ x: 360, y: 280, width: 40, height: 40 });
  assert.equal(world.bodyAt(360, 280), over, "latest added wins, matching painter's order");
  assert.equal(world.remove(over.id), true);
  assert.equal(world.bodyAt(360, 280), under);
  assert.equal(world.remove(over.id), false, "a second removal reports nothing to do");
  world.clear();
  assert.equal(world.count, 0);
  assert.equal(world.bodyAt(360, 280), null);
});

test("applyImpulse moves a body and an off-centre point also spins it", () => {
  const world = createPhysicsWorld({ gravity: { x: 0, y: 0 } });
  const crate = world.addBox({ x: 100, y: 100, width: 40, height: 40 });
  world.applyImpulse(crate.id, crate.mass * 50, 0);
  assert.ok(Math.abs(crate.vx - 50) < 1e-9, "a centre impulse of mass×v changes velocity by v");
  assert.equal(crate.w, 0);
  world.applyImpulse(crate.id, 0, crate.mass * 10, 120, 100);
  assert.ok(crate.w > 0, "applied off-centre, it spins");
});

// --- the promises -----------------------------------------------------------

test("two worlds fed the same scene agree bit for bit after 2,000 steps", () => {
  const build = () => {
    const world = floorWorld();
    for (let level = 0; level < 6; level += 1) {
      world.addBox({ x: 500, y: 280 - level * 40, width: 40, height: 40, friction: 0.5 });
    }
    world.addCircle({ x: 80, y: 200, radius: 12, density: 4, velocity: { x: 640, y: -120 } });
    return world;
  };
  const first = build();
  const second = build();
  for (let index = 0; index < 2000; index += 1) {
    first.step(STEP);
    second.step(STEP);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(first.snapshot())), JSON.parse(JSON.stringify(second.snapshot())));
});

test("a snapshot restores exactly: the continuation is the same bits", () => {
  const world = floorWorld();
  for (let level = 0; level < 5; level += 1) world.addBox({ x: 500, y: 280 - level * 40, width: 40, height: 40 });
  world.addCircle({ x: 80, y: 200, radius: 12, density: 4, velocity: { x: 600, y: -100 } });
  run(world, 0.5);
  const saved = JSON.parse(JSON.stringify(world.snapshot()));
  run(world, 1);
  const after = JSON.stringify(world.snapshot());
  world.restore(JSON.parse(JSON.stringify(saved)));
  run(world, 1);
  assert.equal(JSON.stringify(world.snapshot()), after, "replaying from the snapshot lands on identical state");
});

test("no banned Math function and no clock is reachable from a step", () => {
  const BANNED = [
    "random", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
    "hypot", "pow", "cbrt", "exp", "expm1", "log", "log2", "log10", "log1p",
    "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
  ];
  const originals = {};
  for (const name of BANNED) {
    originals[name] = Math[name];
    Math[name] = () => { throw new Error(`the simulation called Math.${name}`); };
  }
  const dateNow = Date.now;
  Date.now = () => { throw new Error("the simulation called Date.now"); };
  try {
    const world = floorWorld({ bounds: { minX: 0, minY: 0, maxX: 720, maxY: 360 } });
    for (let level = 0; level < 5; level += 1) world.addBox({ x: 500, y: 280 - level * 40, width: 40, height: 40, angle: 0.1 * level });
    world.addCircle({ x: 80, y: 200, radius: 12, density: 4, velocity: { x: 640, y: -120 }, restitution: 0.6 });
    for (let index = 0; index < 600; index += 1) world.step(STEP);
    world.explode({ x: 500, y: 280, radius: 200, impulse: 8 });
    for (let index = 0; index < 120; index += 1) world.step(STEP);
    world.restore(world.snapshot());
    assert.ok(world.count > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
