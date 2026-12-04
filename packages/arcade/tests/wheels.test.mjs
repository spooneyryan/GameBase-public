// The wheels genre pack: the ground as a line, the rig that rolls over it,
// and the rules that turn the two into Moon Patrol and a trials course.
//
// The physics tests are written as claims about behaviour a player would
// notice — it settles, it accelerates, ice does not grip, throttle in the
// air lifts the nose — because that is the only level at which a solver's
// numbers can be checked without restating them. Three of them are
// regressions for bugs that shipped nothing but cost an afternoon: a
// vehicle launched off flat ground by its own springs, a pit that killed
// every rider on the approach ramp, and an engine whose torque was a
// twentieth of what its tyre pushed back with.
//
// Then the promises every world here makes: two runs from the same inputs
// agree bit for bit, a snapshot restores exactly, a recording replays to
// the run it claims to be, and no banned Math function is reachable from a
// step.

import test from "node:test";
import assert from "node:assert/strict";
import { dequantizeStickAxis, quantizeStickAxis } from "../core/stick.js";
import {
  WHEELS_BOOST,
  WHEELS_FATAL,
  WHEELS_ICE,
  WHEELS_VERSION,
  buildWheelsTerrain,
  createRide,
  createWheelsRecorder,
  defineWheelsFormat,
  emptyWheelsCourse,
  neutralWheelsInput,
  newWheelsDocument,
  normalizeWheelsCourse,
  replayWheelsRide,
  sampleLunarPatrol,
  sampleRidgeRun,
  terrainContact,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceAt,
  wheelsSamples,
  wheelsSurfaceIsFatal,
  wheelsWheelPoint,
} from "../wheels/index.js";

const STEP = 1 / 60;

/** A course of nothing but floor, for isolating one behaviour at a time. */
function flatCourse(extra = {}) {
  return {
    name: "Flat",
    flavour: "trials",
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 6000 }] },
    ...extra,
  };
}

/** One seat's frame. */
function pad(drive = 0, lean = 0, extra = {}) {
  const input = neutralWheelsInput();
  input.drive.x = drive;
  input.lean.x = lean;
  return [{ ...input, ...extra }];
}

/** Advance, feeding `inputsAt(tick)` when given — a pure f(tick). */
function run(ride, ticks, inputsAt) {
  for (let tick = 0; tick < ticks; tick += 1) {
    ride.step(STEP, inputsAt ? inputsAt(tick) : pad());
  }
  return ride;
}

/**
 * The reference rider: a proportional-derivative controller on pitch, plus
 * whatever else the flavour needs. It is deliberately dim — it cannot see
 * the course, only its own attitude — so a course it can finish is a
 * course a person can finish with room to spare.
 */
function pilot(ride, ticks, { throttle = 1, shoot = false } = {}) {
  for (let tick = 0; tick < ticks; tick += 1) {
    const rider = ride.state.riders[0];
    const correction = -(rider.angle * 4 + rider.w * 0.5);
    const input = neutralWheelsInput();
    input.drive.x = throttle;
    input.lean.x = correction < -1 ? -1 : correction > 1 ? 1 : correction;
    input.fireForward = shoot && tick % 8 < 4;
    input.fireUp = shoot && tick % 8 >= 4;
    ride.step(STEP, [input]);
    if (ride.state.outcome !== "playing") break;
  }
  return ride;
}

const drained = (ride) => ride.drainEvents().map((event) => event.type);

// -- the ground ---------------------------------------------------------

test("a segment list becomes a strictly increasing line", () => {
  const course = normalizeWheelsCourse({
    ground: {
      x: 0, y: 300, resolution: 8,
      segments: [
        { kind: "flat", length: 100 },
        { kind: "ramp", length: 120, rise: -60 },
        { kind: "pit", length: 90, rise: 200 },
        // Nonsense a half-finished editor would emit.
        { kind: "nonsense", length: 0 },
      ],
    },
  });
  const terrain = buildWheelsTerrain(course.ground);
  for (let index = 1; index < terrain.xs.length; index += 1) {
    assert.ok(terrain.xs[index] > terrain.xs[index - 1], `x must increase at ${index}`);
  }
  assert.equal(terrain.surfaces.length, terrain.xs.length - 1, "one surface per span");
  assert.equal(terrain.minX, 0);
  // The unknown kind became a `flat` of its own rather than losing the course.
  assert.ok(terrain.maxX >= 310);
});

test("height queries interpolate, and clamp outside the course", () => {
  const terrain = buildWheelsTerrain(normalizeWheelsCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "slope", length: 100, rise: -50 }] },
  }).ground);
  assert.equal(terrainHeightAt(terrain, 0), 300);
  assert.equal(terrainHeightAt(terrain, 50), 275);
  assert.equal(terrainHeightAt(terrain, 100), 250);
  assert.equal(terrainHeightAt(terrain, -900), 300, "before the start, the first point");
  assert.equal(terrainHeightAt(terrain, 9000), 250, "past the end, the last one");
});

test("a flat span's normal points up, and a rising one leans back", () => {
  const terrain = buildWheelsTerrain(normalizeWheelsCourse({
    ground: {
      x: 0, y: 300, resolution: 8,
      segments: [{ kind: "flat", length: 100 }, { kind: "slope", length: 100, rise: -100 }],
    },
  }).ground);
  const flat = terrainNormalAt(terrain, 50);
  assert.equal(flat.x, 0);
  assert.equal(flat.y, -1);
  const rising = terrainNormalAt(terrain, 150);
  assert.ok(rising.y < 0, "still upward");
  // Backwards over the climb, not along it: the tangent `vehicle.js` takes
  // from this is (-ny, nx), and that has to come out pointing UP the hill.
  assert.ok(rising.x < 0, "and tilted back over it");
});

test("only a pit's floor is fatal, never its walls", () => {
  // The regression: a contact test sweeps every span a wheel's diameter
  // can reach, so a rider on the take-off ramp is within twelve pixels of
  // the near wall well before the lip. Marking that wall fatal killed
  // every approach to every gap.
  const course = normalizeWheelsCourse({
    ground: {
      x: 0, y: 300, resolution: 8,
      segments: [{ kind: "flat", length: 100 }, { kind: "pit", length: 200, rise: 300 }],
    },
  });
  const terrain = buildWheelsTerrain(course.ground);
  assert.equal(terrainSurfaceAt(terrain, 50), 0, "the approach is plain ground");
  assert.equal(terrainSurfaceAt(terrain, 101), 0, "and so is the near wall");
  assert.equal(terrainSurfaceAt(terrain, 200), WHEELS_FATAL, "the floor is not");
  assert.ok(wheelsSurfaceIsFatal(WHEELS_FATAL));
  assert.ok(!wheelsSurfaceIsFatal(WHEELS_BOOST));
});

test("a circle below the line is pushed back out of the top", () => {
  // The other regression, and the reason the vehicle used to launch itself
  // off flat ground: the side test is a cross product, and writing its two
  // terms the other way round reports every resting wheel as buried.
  const terrain = buildWheelsTerrain(normalizeWheelsCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 400 }] },
  }).ground);

  const resting = terrainContact(terrain, 200, 294, 10);
  assert.ok(resting, "a wheel overlapping the ground has a contact");
  assert.equal(resting.ny, -1, "whose normal points up");
  assert.ok(Math.abs(resting.depth - 4) < 1e-9, "by exactly its overlap");

  const clear = terrainContact(terrain, 200, 280, 10);
  assert.equal(clear, null, "and a wheel above it has none");

  const buried = terrainContact(terrain, 200, 306, 10);
  assert.ok(buried, "a wheel under the ground has one too");
  assert.equal(buried.ny, -1, "still pointing up");
  assert.ok(buried.depth > 10, "and asking to be lifted clear, not pushed deeper");
});

test("the ground continues past both ends, for every query", () => {
  // Property (2) of the module, and for a while only `terrainHeightAt`
  // honoured it: `terrainContact` clamped the closest point to the
  // segment's ends, which turns the extension into a single vertex the
  // distance runs away from. The two then contradicted each other, and the
  // crash-point test — which reads heights — wrecked a rider for a body
  // contact the wheels were never given the chance to prevent.
  const terrain = buildWheelsTerrain(normalizeWheelsCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 400 }] },
  }).ground);

  for (const x of [-200, -20, 200, 420, 600]) {
    assert.equal(terrainHeightAt(terrain, x), 300, `height at ${x}`);
    const contact = terrainContact(terrain, x, 292, 10);
    assert.ok(contact, `a wheel resting at ${x} must find ground`);
    assert.equal(contact.ny, -1, "with the normal pointing up");
    assert.ok(Math.abs(contact.depth - 2) < 1e-9, "and the same overlap it would have inside");
  }
  assert.equal(terrainContact(terrain, -200, 250, 10), null, "a wheel in the air out there finds none");
});

test("reversing off the start does not fall through the world", () => {
  // The bug the aprons fix, end to end: hold reverse from tick zero and
  // the rear wheel overhangs x < minX, where the wheels used to find
  // nothing while the crash points still read solid ground.
  const ride = createRide(sampleRidgeRun());
  const reasons = [];
  for (let tick = 0; tick < 600; tick += 1) {
    ride.step(STEP, pad(-1));
    for (const event of ride.drainEvents()) if (event.type === "wreck") reasons.push(event.reason);
  }
  const rider = ride.state.riders[0];
  assert.deepEqual(reasons, [], "backing off the course is not a crash");
  assert.ok(rider.x < ride.terrain.minX, "and it really did leave the course");
  assert.ok(rider.wheels.every((wheel) => wheel.grounded), "still standing on the extended ground");
});

test("an oversized course is coarsened, never truncated", () => {
  // The normalizer's own caps — 4,000 segments, 20,000 px each, a
  // resolution floor of one — allow a document to demand eighty million
  // points across three arrays, from 168 KB of JSON: inside the share-link
  // cap, which is the untrusted path this format exists for.
  const segment = { kind: "hill", length: 20000, rise: -10 };
  const course = normalizeWheelsCourse({
    ground: { x: 0, y: 300, resolution: 1, segments: Array.from({ length: 4000 }, () => segment) },
  });
  const terrain = buildWheelsTerrain(course.ground);
  assert.ok(terrain.xs.length < 300000, `bounded, got ${terrain.xs.length} points`);
  assert.equal(terrain.surfaces.length, terrain.xs.length - 1, "still one surface per span");
  // Coarsened, so the whole course still exists: truncating would end the
  // ground early and ride a player off into nothing.
  assert.equal(terrain.maxX, 4000 * 20000, "every segment is still there");
  for (let index = 1; index < terrain.xs.length; index += 1) {
    assert.ok(terrain.xs[index] > terrain.xs[index - 1], "and x still increases");
  }
});

// -- the contract -------------------------------------------------------

test("a course normalizes rather than refusing", () => {
  const course = normalizeWheelsCourse({
    name: "x".repeat(400),
    flavour: "racing",
    vehicle: "spaceship",
    ground: { segments: [] },
    checkpoints: [900, 100, 500],
    props: [{ kind: "meteor", x: 10 }],
  });
  assert.equal(course.version, WHEELS_VERSION);
  assert.equal(course.name.length, 80);
  assert.equal(course.flavour, "trials", "an unknown flavour falls back");
  assert.equal(course.vehicle.preset, "bike", "so does an unknown vehicle");
  assert.equal(course.ground.segments.length, 1, "and empty ground gets a floor");
  assert.deepEqual(course.checkpoints, [100, 500, 900], "checkpoints sort");
  assert.equal(course.props[0].kind, "rock", "an unknown prop becomes the plain one");
});

test("a vehicle preset can be named, and overridden beside its name", () => {
  const course = normalizeWheelsCourse({ vehicle: { preset: "rover", mass: 800, power: 250 } });
  assert.equal(course.vehicle.preset, "rover");
  assert.equal(course.vehicle.mass, 800);
  assert.equal(course.vehicle.power, 250);
  assert.equal(course.vehicle.wheels.length, 2, "the preset's wheels survive");
  const patrol = normalizeWheelsCourse({ flavour: "patrol" });
  assert.equal(patrol.vehicle.preset, "rover", "and a flavour picks its own default");
});

test("an empty course is a legal one", () => {
  const ride = createRide(emptyWheelsCourse("Blank"));
  run(ride, 60);
  assert.equal(ride.state.outcome, "playing");
  assert.equal(ride.state.riders.length, 1);
});

// -- the rig ------------------------------------------------------------

test("a seated vehicle is already at rest and stays there", () => {
  const ride = createRide(flatCourse());
  const start = { ...ride.state.riders[0] };
  run(ride, 300);
  const rider = ride.state.riders[0];
  assert.ok(Math.abs(rider.y - start.y) < 1e-6, "it does not settle, because it was settled");
  assert.ok(Math.abs(rider.vy) < 1e-6, "and never acquires a vertical speed");
  assert.ok(Math.abs(rider.angle) < 1e-6, "or a pitch");
  assert.ok(rider.wheels.every((wheel) => wheel.load > 0), "both springs carry their share");
});

test("throttle accelerates, and the brake stops it", () => {
  const ride = createRide(flatCourse());
  run(ride, 180, () => pad(1));
  const moving = ride.state.riders[0].vx;
  assert.ok(moving > 600, `full throttle should be moving, got ${moving.toFixed(0)}`);
  run(ride, 120, () => pad(-1));
  assert.ok(ride.state.riders[0].vx < moving * 0.5, "the brake takes it back");
});

test("ice grips less than tarmac", () => {
  const slippery = createRide(flatCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 6000, surface: WHEELS_ICE }] },
  }));
  const grippy = createRide(flatCourse());
  run(slippery, 90, () => pad(1));
  run(grippy, 90, () => pad(1));
  assert.ok(
    slippery.state.riders[0].vx < grippy.state.riders[0].vx * 0.5,
    "the same throttle should not go as far on ice",
  );
  assert.ok(
    slippery.state.riders[0].wheels[0].spin > grippy.state.riders[0].wheels[0].spin,
    "and the tyre should be spinning faster than the vehicle",
  );
});

test("a boost pad pushes even with the throttle shut", () => {
  const ride = createRide(flatCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 6000, surface: WHEELS_BOOST }] },
  }));
  run(ride, 60);
  assert.ok(ride.state.riders[0].vx > 100, "the pad does the work");
});

test("in the air the throttle lifts the nose and the brake drops it", () => {
  // Newton's third law is the whole of a trials rider's air control: what
  // spins the wheel has to push back on the body. Nothing here is scripted.
  const launch = () => {
    const ride = createRide(flatCourse({ vehicle: { preset: "bike" } }));
    const rider = ride.state.riders[0];
    rider.vy = -900;
    rider.y -= 200;
    return ride;
  };
  const up = launch();
  run(up, 20, () => pad(1));
  const down = launch();
  run(down, 20, () => pad(-1, 0));
  assert.ok(up.state.riders[0].angle < -0.05, `throttle should rotate the nose up, got ${up.state.riders[0].angle}`);
  assert.ok(down.state.riders[0].angle > up.state.riders[0].angle, "and the brake the other way");
});

test("leaning back lifts the front wheel's load off the ground", () => {
  const ride = createRide(flatCourse());
  run(ride, 40, () => pad(0.6, -1));
  const front = ride.state.riders[0].wheels[1];
  const rear = ride.state.riders[0].wheels[0];
  assert.ok(rear.load > front.load * 1.5, "weight moves onto the back wheel");
  assert.ok(ride.state.riders[0].angle < 0, "and the nose comes up");
});

test("the wheels move independently of the body", () => {
  // Ryan's first sentence about Moon Patrol, as a test: a step under one
  // wheel must compress that spring and not the other one.
  const ride = createRide({
    name: "Step",
    flavour: "patrol",
    feel: "moon",
    vehicle: "rover",
    ground: {
      x: 0, y: 300, resolution: 4,
      segments: [
        { kind: "flat", length: 200 },
        { kind: "step", length: 6, rise: -14 },
        { kind: "flat", length: 400 },
      ],
    },
  });
  let seen = 0;
  for (let tick = 0; tick < 240; tick += 1) {
    ride.step(STEP, pad(0.5));
    const [rear, front] = ride.state.riders[0].wheels;
    if (Math.abs(rear.compression - front.compression) > 2) seen += 1;
  }
  assert.ok(seen > 0, "crossing a step should leave the two springs at different lengths");
});

test("a wheel's drawn position is derived, not stored", () => {
  const ride = createRide(flatCourse());
  run(ride, 30, () => pad(1));
  const rider = ride.state.riders[0];
  const point = wheelsWheelPoint(rider, ride.vehicle, 0);
  const ground = terrainHeightAt(ride.terrain, point.x);
  assert.ok(Math.abs(point.y + point.radius - ground) < 1.5, "the tyre sits on the road");
  assert.equal(point.grounded, true);
});

// -- the rules ----------------------------------------------------------

test("a fatal surface ends the ride, and a checkpoint takes it back", () => {
  const ride = createRide({
    name: "Hole",
    flavour: "trials",
    ground: {
      x: 0, y: 300, resolution: 8,
      segments: [
        { kind: "flat", length: 400 },
        { kind: "pit", length: 300, rise: 260 },
        { kind: "flat", length: 600 },
      ],
    },
    checkpoints: [200],
  });
  run(ride, 300, () => pad(0.35));
  const events = [];
  for (let tick = 0; tick < 300; tick += 1) {
    ride.step(STEP, pad(0.35));
    events.push(...drained(ride));
  }
  assert.ok(events.includes("wreck"), "driving into the hole is a wreck");
  assert.ok(events.includes("respawn"), "and a trials rider gets another go");
});

test("rough ground does not count as a landing", () => {
  // Every wheel skips over a bump, so every bump is technically a
  // touchdown. Judging those the way a jump is judged wrecks a rider for
  // crossing rough ground upright.
  const ride = createRide({
    name: "Washboard",
    flavour: "patrol",
    feel: "moon",
    vehicle: "rover",
    ground: {
      x: 0, y: 300, resolution: 4,
      segments: [{ kind: "flat", length: 200 }, { kind: "bumps", length: 900, rise: 9, count: 10 }],
    },
  });
  const events = [];
  for (let tick = 0; tick < 420; tick += 1) {
    ride.step(STEP, pad(1));
    events.push(...drained(ride));
  }
  assert.ok(!events.includes("wreck"), "a rover crossing bumps upright is not a wreck");
});

test("crossing the finish wins, and running the clock out loses", () => {
  const won = createRide(flatCourse({ ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 1200 }] } }));
  pilot(won, 600);
  assert.equal(won.state.outcome, "won");
  assert.ok(won.state.riders[0].finishTime > 0);

  const lost = createRide({
    name: "Clock",
    flavour: "patrol",
    feel: "moon",
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 6000 }] },
    rules: { timeLimit: 2, lives: 3 },
  });
  run(lost, 200);
  assert.equal(lost.state.outcome, "lost");
});

test("a shot clears a rock, scores it, and a mine takes a life", () => {
  const ride = createRide({
    name: "Range",
    flavour: "patrol",
    feel: "moon",
    vehicle: "rover",
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 3000 }] },
    props: [{ kind: "rock", x: 400, points: 70 }, { kind: "mine", x: 1200, shootable: false }],
    rules: { lives: 3, timeLimit: 0, startSpeed: 0 },
  });
  const events = [];
  for (let tick = 0; tick < 600; tick += 1) {
    const input = neutralWheelsInput();
    input.drive.x = 1;
    input.fireForward = true;
    ride.step(STEP, [input]);
    events.push(...ride.drainEvents());
  }
  const destroyed = events.filter((event) => event.type === "destroyed");
  assert.ok(destroyed.some((event) => event.kind === "rock"), "the forward gun clears a rock");
  assert.ok(ride.state.riders[0].score >= 70, "and scores it");
  assert.ok(events.some((event) => event.type === "wreck" && event.reason === "mine"), "an unshootable mine has to be avoided");
  assert.ok(ride.state.riders[0].lives < 3, "and it costs a life");
});

test("a ufo wakes when the camera reaches it and drops bombs", () => {
  const ride = createRide({
    name: "Sky",
    flavour: "patrol",
    feel: "moon",
    vehicle: "rover",
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 3000 }] },
    props: [{ kind: "ufo", x: 900, height: 160 }],
  });
  const events = [];
  for (let tick = 0; tick < 400; tick += 1) {
    ride.step(STEP, pad(1));
    events.push(...drained(ride));
  }
  assert.ok(events.includes("wake"), "it wakes");
  assert.ok(events.includes("enemyShot"), "and it shoots back");
});

test("the guns are off in a trials course, but the props are not", () => {
  const ride = createRide(flatCourse());
  const events = [];
  for (let tick = 0; tick < 120; tick += 1) {
    const input = neutralWheelsInput();
    input.fireForward = true;
    input.fireUp = true;
    ride.step(STEP, [input]);
    events.push(...drained(ride));
  }
  assert.ok(!events.includes("shot"), "a bike has no gun, whatever the pad says");

  // The other half, which the flavour gate used to get wrong. A prop list
  // is legal on either flavour and both demos draw whatever is in it, so a
  // rock has to be solid on both — and the hostile-shot path never had a
  // flavour guard, so gating only the touch test produced a trials course
  // where a tank's bullets killed you and the tank itself did not exist.
  const withRock = (flavour) => createRide({
    name: "Obstacle",
    flavour,
    feel: flavour === "patrol" ? "moon" : "earth",
    vehicle: flavour === "patrol" ? "rover" : "bike",
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 3000 }] },
    props: [{ kind: "rock", x: 700 }],
  });
  for (const flavour of ["patrol", "trials"]) {
    const course = withRock(flavour);
    const reasons = [];
    for (let tick = 0; tick < 900; tick += 1) {
      course.step(STEP, pad(1));
      for (const event of course.drainEvents()) if (event.type === "wreck") reasons.push(event.reason);
    }
    assert.ok(reasons.includes("rock"), `a rock is solid on a ${flavour} course`);
  }
});

test("the rev limiter and the chassis limiter are two numbers", () => {
  // `maxSpin` caps a wheel in rad/s of tread, so it has to be large; using
  // it for the chassis as well left the body free to rotate at fifty
  // revolutions a second, and lowering it to mean anything geared the
  // vehicle down instead.
  // Dropped far enough to still be in the air at the end, so what is
  // measured is the lean torque against the angular drag and the clamp,
  // and nothing a landing did.
  const flung = (feel) => {
    const ride = createRide(flatCourse({ feel }));
    const rider = ride.state.riders[0];
    rider.y -= 1500;
    rider.airborne = true;
    run(ride, 70, () => pad(0, -1));
    assert.ok(ride.state.riders[0].airborne, "the measurement must end in the air");
    return Math.abs(ride.state.riders[0].w);
  };
  assert.ok(flung({ maxSpin: 10, maxTurn: 40 }) > 10, "a low rev limiter no longer pins the body");
  assert.ok(Math.abs(flung({ maxSpin: 320, maxTurn: 3 }) - 3) < 1e-9, "and the chassis cap is its own");
});

test("wrecking on the finish line costs the last stretch", () => {
  // Both checks ran in one pass, so a rider who landed badly ON the line
  // collected a wreck and a finish on the same tick: the wreck was never
  // paid and `finished` froze a timer that could never tick down.
  const ride = createRide(flatCourse({
    ground: { x: 0, y: 300, resolution: 8, segments: [{ kind: "flat", length: 700 }] },
    checkpoints: [100],
  }));
  const rider = ride.state.riders[0];
  rider.x = ride.finishX - 1;
  rider.angle = 3;
  rider.vy = 400;
  rider.airborne = true;
  rider.airTicks = 40;

  const events = [];
  for (let tick = 0; tick < 200; tick += 1) {
    ride.step(STEP, [neutralWheelsInput()]);
    events.push(...drained(ride));
  }
  assert.ok(events.includes("wreck"), "the wreck happens");
  assert.ok(!events.includes("finish"), "and it is not also a finish");
  assert.ok(events.includes("respawn"), "the rider restarts instead");
  assert.equal(ride.state.riders[0].wreckTicks, 0, "with no timer left frozen");
});

// -- the two proof games ------------------------------------------------

test("both sample courses can be finished", () => {
  // "Done" for this module is two playable courses, so this is the claim
  // rather than a smoke test. The pilot is a PD controller on pitch that
  // cannot see the course — if it gets home, a person has room to spare.
  const patrol = createRide(sampleLunarPatrol());
  pilot(patrol, 3000, { shoot: true });
  assert.equal(patrol.state.outcome, "won", "Lunar Patrol");
  assert.ok(patrol.state.riders[0].score > 0, "shooting things is worth something");

  const trials = createRide(sampleRidgeRun());
  pilot(trials, 3000);
  assert.equal(trials.state.outcome, "won", "Ridge Run");
  assert.equal(trials.state.riders[0].faults, 0, "and cleanly");
});

test("pinned throttle alone is not enough on the trials course", () => {
  // The other half of the claim: if the course could be beaten without
  // controlling the bike, it would not be the game Ryan asked for.
  const ride = createRide(sampleRidgeRun());
  run(ride, 1200, () => pad(1));
  assert.notEqual(ride.state.outcome, "won");
  assert.ok(ride.state.riders[0].faults > 0, "it goes wrong without a rider");
});

test("the sample list matches what the module exports", () => {
  const samples = wheelsSamples();
  assert.equal(samples.length, 2);
  assert.deepEqual(samples.map((sample) => sample.flavour).sort(), ["patrol", "trials"]);
  for (const sample of samples) {
    assert.equal(typeof sample.build, "function");
    assert.equal(createRide(sample.build()).flavour, sample.flavour);
  }
});

// -- co-op ---------------------------------------------------------------

test("two seats ride the same course from the same start", () => {
  const ride = createRide(sampleRidgeRun(), { players: 2 });
  assert.equal(ride.state.riders.length, 2);
  const inputs = [neutralWheelsInput(), neutralWheelsInput()];
  inputs[0].drive.x = 1;
  for (let tick = 0; tick < 120; tick += 1) ride.step(STEP, inputs);
  assert.ok(ride.state.riders[0].x > ride.state.riders[1].x, "only the seat with the throttle moves");
  assert.ok(ride.state.camera.x > ride.startX, "and the camera follows the leader");
});

// -- the promises --------------------------------------------------------

const fingerprint = (ride) => JSON.stringify(ride.snapshot());

/**
 * A script with every subsystem in it, as a pure f(tick).
 *
 * The analogue values are snapped through `core/stick` because that is
 * what a real game's input edge does, and because `net/input-log`
 * quantizes what it records: a script feeding raw 0.7s to the simulation
 * and quantized ones to the tape would diverge on replay, and the bug
 * would look like the physics rather than the arithmetic it is.
 */
const snap = (value) => dequantizeStickAxis(quantizeStickAxis(value));

const promisesScript = (tick) => {
  const input = neutralWheelsInput();
  input.drive.x = tick % 180 < 140 ? 1 : snap(-0.7);
  input.lean.x = tick % 47 < 23 ? snap(-0.6) : snap(0.8);
  input.jump = tick % 91 === 0;
  input.fireForward = tick % 13 < 6;
  input.fireUp = tick % 17 < 5;
  input.reset = tick === 900;
  return [input];
};

test("two rides from the same inputs agree bit for bit", () => {
  const first = run(createRide(sampleLunarPatrol()), 1200, promisesScript);
  const second = run(createRide(sampleLunarPatrol()), 1200, promisesScript);
  assert.equal(fingerprint(first), fingerprint(second));
});

test("a snapshot restores a ride exactly", () => {
  const ride = createRide(sampleRidgeRun());
  run(ride, 400, promisesScript);
  const saved = JSON.parse(JSON.stringify(ride.snapshot()));
  const expected = run(createRide(sampleRidgeRun()), 700, promisesScript);

  run(ride, 120, promisesScript);
  ride.restore(saved);
  for (let tick = 400; tick < 700; tick += 1) ride.step(STEP, promisesScript(tick));
  assert.equal(fingerprint(ride), fingerprint(expected), "a rewind must land on the same state");
});

test("a recording replays to the ride it claims to be", () => {
  const course = sampleRidgeRun();
  const ride = createRide(course);
  const recorder = createWheelsRecorder({ players: 1, meta: { course: "Ridge Run" } });
  for (let tick = 0; tick < 900; tick += 1) {
    const inputs = promisesScript(tick);
    recorder.capture(inputs);
    ride.step(STEP, inputs);
  }
  const replayed = replayWheelsRide(course, JSON.parse(JSON.stringify(recorder.toJSON())), { dt: STEP });
  assert.equal(fingerprint(replayed), fingerprint(ride));
});

test("a course survives the document envelope", () => {
  const format = defineWheelsFormat();
  const document = newWheelsDocument(format, "Ridge Run");
  assert.equal(document.name, "Ridge Run");
  assert.equal(document.format, "arcade-wheels-course");
  const shared = format.decodeShare(format.encodeShare(format.parse(sampleRidgeRun())));
  assert.equal(shared.ground.segments.length, sampleRidgeRun().ground.segments.length);
  const hostile = format.parse({ name: "Sly", flavour: "nonsense", ground: { segments: "not a list" } });
  assert.equal(hostile.flavour, "trials");
  assert.equal(hostile.ground.segments.length, 1, "the empty-ground repair survives the envelope");
});

test("no banned Math function and no clock is reachable from a step", () => {
  // The ride is BUILT before the stubs go in, deliberately: normalization
  // mints ids through core/validate's uniqueId, which is allowed to reach
  // for crypto or the clock because it runs once, at construction, and
  // never inside a step. What must be clean is the step — that is the
  // claim co-op and replays actually rest on. `Math.sqrt` is absent from
  // this list on purpose: the specification requires it to be correctly
  // rounded, so it is one of the few that cannot disagree.
  const ride = createRide(sampleLunarPatrol());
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
    run(ride, 600, promisesScript);
    ride.restore(ride.snapshot());
    run(ride, 60, promisesScript);
    assert.ok(ride.state.tick > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
