// The racing genre pack: the track as a route, the rig that drives it, and
// the rules that turn the two into RC Pro-Am and Micro Machines.
//
// The physics tests are written as claims about behaviour a player would
// notice — it gets up to speed, grass slows it, ice will not turn it, the
// handbrake swings the tail, a wall turns a car that clips it — because
// that is the only level at which a solver's numbers can be checked without
// restating them. Two of them are regressions for bugs found by racing the
// first sample track: every car put back at the lip of the pit it had just
// failed to jump, and a driver who never brakes lapping faster than one who
// does.
//
// Then the promises every world here makes: two races from the same inputs
// agree bit for bit, a snapshot restores exactly, a recording replays to the
// race it claims to be, and no banned Math function is reachable from a
// step — which, here, includes the computer's drivers.

import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { dequantizeStickAxis, quantizeStickAxis } from "../core/stick.js";
import {
  RACING_BOOST,
  RACING_DIRT,
  RACING_GRASS,
  RACING_HOLE,
  RACING_ICE,
  RACING_MAX_CARS,
  RACING_OIL,
  RACING_RAMP,
  RACING_SOUND_EVENTS,
  RACING_TARMAC,
  RACING_VERSION,
  RACING_WATER,
  buildRacingTrack,
  createRace,
  createRacingCar,
  createRacingRecorder,
  defineRacingFormat,
  emptyRacingTrack,
  neutralRacingInput,
  newRacingDocument,
  normalizeRacingCar,
  normalizeRacingTrack,
  racingDriverInput,
  racingNearest,
  racingPointAt,
  racingProgress,
  racingSamples,
  racingSurfaceAt,
  racingTune,
  racingWallContact,
  replayRacingRace,
  sampleBreakfastTable,
  sampleStadiumCircuit,
  stepRacingCar,
} from "../racing/index.js";
import { createDefaultSfx } from "../sfx/synth.js";

const STEP = 1 / 60;

/** Snapped through `core/stick`, as a real input edge does. */
const snap = (value) => dequantizeStickAxis(quantizeStickAxis(value));

/** One seat's frame. */
function pad({ drive = 0, steer = 0, steerY = 0, ...buttons } = {}) {
  const input = neutralRacingInput();
  input.drive.x = snap(drive);
  input.steer.x = snap(steer);
  input.steer.y = snap(steerY);
  return Object.assign(input, buttons);
}

/** Advance, feeding `inputsAt(tick, race)` when given. */
function run(race, ticks, inputsAt) {
  for (let tick = 0; tick < ticks; tick += 1) race.step(STEP, inputsAt ? inputsAt(tick, race) : []);
  return race;
}

/** Every seat on the computer's driver: the reference driver. */
const autopilot = (race) => race.state.cars.filter((car) => car.seat >= 0).map((car) => racingDriverInput(race, car.index));

/** Race to the end, or `limit` ticks, collecting every event. */
function raceOut(race, inputsAt = (_, r) => autopilot(r), limit = 60 * 240) {
  const events = [];
  for (let tick = 0; tick < limit && race.state.outcome === "playing"; tick += 1) {
    race.step(STEP, inputsAt(tick, race));
    events.push(...race.drainEvents());
  }
  return events;
}

const types = (events) => events.map((event) => event.type);

/**
 * A wide oval with open edges: somewhere to drive about.
 *
 * Its start line sits in the middle of a genuinely straight 1,200 px from
 * x = 200 to x = 1400 along y = 0, heading east: a spline span is straight
 * only when its neighbouring nodes are in line too, which is why the
 * straight has five of them. The first draft of these tests used four
 * corners, whose "straights" bow, and a car driven straight ahead missed
 * everything placed on the road.
 */
function oval(extra = {}) {
  return {
    name: "Oval",
    flavour: "circuit",
    route: {
      width: 160, verge: 20, edge: "open", resolution: 12,
      nodes: [
        { x: 600, y: 0 }, { x: 1000, y: 0 }, { x: 1400, y: 0 }, { x: 1800, y: 0 },
        { x: 2200, y: 400 }, { x: 1800, y: 800 }, { x: 1400, y: 800 }, { x: 1000, y: 800 },
        { x: 600, y: 800 }, { x: 200, y: 800 }, { x: -200, y: 800 }, { x: -600, y: 400 },
        { x: -200, y: 0 }, { x: 200, y: 0 },
      ],
    },
    offroad: RACING_TARMAC,
    rules: { countdown: 0, laps: 2 },
    ...extra,
  };
}

/** How far round the oval a thing sits, as a fraction, from pixels past the line. */
const OVAL_LENGTH = buildRacingTrack(normalizeRacingTrack(oval())).length;
const along = (px) => px / OVAL_LENGTH;

/** Put the first car on the centreline, pointing down the straight. */
function centre(race) {
  const car = race.state.cars[0];
  car.y = 0;
  car.heading = 0;
  return car;
}

/**
 * Open ground of one surface, as far as a test can drive: a route so wide
 * and so far away that the car never leaves it, for measuring the rig alone.
 */
function ground(surface = RACING_TARMAC, carPreset = "truck") {
  const spec = normalizeRacingTrack({
    flavour: carPreset === "truck" ? "circuit" : "tabletop",
    car: carPreset,
    route: {
      width: 8000, verge: 0, edge: "open", surface, resolution: 100,
      nodes: [{ x: -20000, y: 0 }, { x: 0, y: -20000 }, { x: 20000, y: 0 }, { x: 0, y: 20000 }],
    },
    offroad: surface,
    bounds: { x: -30000, y: -30000, w: 60000, h: 60000, beyond: "wall" },
  });
  return { route: buildRacingTrack(spec), tune: racingTune(spec.car), feel: spec.feel };
}

/** Drive the rig alone for `ticks`, with a control that may depend on the car. */
function drive(world, car, ticks, control) {
  const h = STEP / world.feel.substeps;
  for (let tick = 0; tick < ticks; tick += 1) {
    const c = typeof control === "function" ? control(car, tick) : control;
    for (let sub = 0; sub < world.feel.substeps; sub += 1) {
      stepRacingCar(car, world.tune, world.route, world.feel, { throttle: 0, brake: 0, steer: 0, handbrake: false, pace: 1, ...c }, h);
    }
  }
  return car;
}

const speedOf = (car) => Math.sqrt(car.vx * car.vx + car.vy * car.vy);

// -- the route ----------------------------------------------------------

test("a node list becomes an evenly spaced loop through every node", () => {
  const spec = normalizeRacingTrack(oval());
  const route = buildRacingTrack(spec);
  assert.equal(route.xs[0], spec.route.nodes[0].x, "the start line is node 0");
  assert.equal(route.ys[0], spec.route.nodes[0].y);
  for (let index = 0; index < route.count; index += 1) {
    const next = (index + 1) % route.count;
    const run = Math.hypot(route.xs[next] - route.xs[index], route.ys[next] - route.ys[index]);
    assert.ok(Math.abs(run - route.ds) < route.ds * 0.05, `spacing at ${index} is ${run}, not ${route.ds}`);
  }
  for (const node of spec.route.nodes) {
    let nearest = Infinity;
    for (let index = 0; index < route.count; index += 1) {
      nearest = Math.min(nearest, Math.hypot(route.xs[index] - node.x, route.ys[index] - node.y));
    }
    assert.ok(nearest < route.ds, `the curve passes through (${node.x}, ${node.y})`);
  }
  assert.ok(Math.abs(route.count * route.ds - route.length) < 1e-6, "distance is an index");
});

test("progress along the route is distance from the start line", () => {
  const route = buildRacingTrack(normalizeRacingTrack(oval()));
  for (const s of [0, 250, 1000, route.length * 0.75]) {
    const spot = racingPointAt(route, s, 30);
    const here = racingProgress(route, spot.x, spot.y, Math.floor(s / route.ds));
    // Round a loop, the start line is both 0 and the whole lap.
    const miss = Math.abs(((here.s - s) % route.length + route.length * 1.5) % route.length - route.length / 2);
    assert.ok(miss < 2, `at ${s} progress read ${here.s}`);
    assert.ok(Math.abs(here.lateral - 30) < 2, "and the offset is to the right");
  }
  const wrapped = racingPointAt(route, route.length + 100, 0);
  const plain = racingPointAt(route, 100, 0);
  assert.ok(Math.abs(wrapped.x - plain.x) < 1e-9 && Math.abs(wrapped.y - plain.y) < 1e-9, "distance wraps round the lap");
});

test("the ground is road, verge, or whatever the edge says, by distance from the centreline", () => {
  const route = buildRacingTrack(normalizeRacingTrack({
    name: "Edges",
    route: {
      width: 100, verge: 20, band: 40, surface: RACING_DIRT,
      edge: { left: "wall", right: "drop" },
      nodes: [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }],
    },
    offroad: RACING_GRASS,
  }));
  // Along the top straight the car heads east, so +y (south) is its right.
  const at = racingPointAt(route, 1000, 0);
  const side = (offset) => racingSurfaceAt(route, at.x - at.ty * offset, at.y + at.tx * offset);
  assert.equal(side(0), RACING_DIRT, "the road is the route's own surface");
  assert.equal(side(45), RACING_DIRT, "to the kerb");
  assert.equal(side(60), RACING_GRASS, "then the verge");
  assert.equal(side(-60), RACING_GRASS, "on both sides");
  assert.equal(side(90), RACING_HOLE, "past the verge on a drop side is a hole");
  assert.equal(side(-90), RACING_GRASS, "and a wall side is no hole");
  assert.equal(side(-400), RACING_GRASS, "far from every road is offroad");
  assert.equal(racingNearest(route, at.x, at.y + 5000), null, "and near to none of it");
});

test("patches are laid over the route, the later on top", () => {
  const route = buildRacingTrack(normalizeRacingTrack(oval({
    patches: [
      { at: 0.1, radius: 60, surface: RACING_WATER },
      { at: 0.1, radius: 20, surface: RACING_OIL },
      { x: 5000, y: 5000, radius: 10, surface: RACING_ICE },
    ],
  })));
  const spot = racingPointAt(route, route.length * 0.1, 0);
  assert.equal(racingSurfaceAt(route, spot.x, spot.y), RACING_OIL, "the later patch wins");
  assert.equal(racingSurfaceAt(route, spot.x + 40, spot.y), RACING_WATER, "the earlier one shows round it");
  assert.equal(racingSurfaceAt(route, spot.x + 90, spot.y), RACING_TARMAC, "and then the road");
});

test("a wall band pushes a disc out of the face it is nearer", () => {
  const walled = oval();
  walled.route = { ...walled.route, width: 100, verge: 10, band: 40, edge: "wall" };
  const route = buildRacingTrack(normalizeRacingTrack(walled));
  const at = racingPointAt(route, 300, 0);
  const probe = (offset) => racingWallContact(route, at.x - at.ty * offset, at.y + at.tx * offset, 8);
  assert.equal(probe(40), null, "a disc on the road touches nothing");
  const inside = probe(55);
  assert.ok(inside, "a disc reaching the wall's inner face touches it");
  assert.ok(Math.abs(inside.depth - 3) < 1e-6, "by exactly its overlap");
  assert.ok(inside.nx * -at.ty + inside.ny * at.tx < -0.99, "and is pushed back towards the road");
  const outside = probe(105);
  assert.ok(outside, "a disc against the far face touches it too");
  assert.ok(outside.nx * -at.ty + outside.ny * at.tx > 0.99, "and is pushed away, not dragged through");
  assert.equal(probe(160), null, "past the band is open ground again");
});

test("two stretches of road that cross are one junction", () => {
  const route = buildRacingTrack(normalizeRacingTrack(sampleBreakfastTable()));
  const crossing = { x: 750, y: 500 };
  assert.equal(racingSurfaceAt(route, crossing.x, crossing.y), RACING_TARMAC, "the crossing is road");
  assert.equal(racingWallContact(route, crossing.x, crossing.y, 10), null, "with no wall in it");
  // Progress follows the road a car is on, not whichever is nearest: from
  // either pass, the same point reads as that pass's own distance.
  const first = racingProgress(route, crossing.x, crossing.y, Math.floor(route.count * 0.12));
  const second = racingProgress(route, crossing.x, crossing.y, Math.floor(route.count * 0.62));
  assert.ok(Math.abs(first.s - second.s) > route.length * 0.3, "two passes, two distances");
});

test("an oversized route is coarsened, never truncated", () => {
  // The normalizer's own caps allow 512 nodes ten kilometres apart at a
  // resolution of two pixels: millions of samples from a few kilobytes of
  // JSON, which is inside the share-link cap.
  const nodes = [];
  for (let index = 0; index < 512; index += 1) {
    const angle = (index / 512) * Math.PI * 2;
    nodes.push({ x: Math.cos(angle) * 90000, y: Math.sin(angle) * 90000 });
  }
  const route = buildRacingTrack(normalizeRacingTrack({ route: { resolution: 2, nodes } }));
  assert.ok(route.count <= 40000, `bounded, got ${route.count} samples`);
  let worst = 0;
  for (const node of nodes) {
    let nearest = Infinity;
    for (let index = 0; index < route.count; index += 1) {
      const dx = route.xs[index] - node.x;
      const dy = route.ys[index] - node.y;
      nearest = Math.min(nearest, dx * dx + dy * dy);
    }
    worst = Math.max(worst, Math.sqrt(nearest));
  }
  assert.ok(worst <= route.ds, "every node is still on it");
});

test("a car is never put back just short of a jump", () => {
  // The regression: the first race on the first sample track respawned all
  // four cars at the lip of the pit they had failed to clear. Each rolled
  // onto the ramp too slowly to be launched, fell, and was put back at the
  // same lip, for ever.
  const route = buildRacingTrack(normalizeRacingTrack(sampleStadiumCircuit()));
  let checked = 0;
  for (let index = 0; index < route.count; index += 1) {
    const code = racingSurfaceAt(route, route.xs[index], route.ys[index]);
    if (code !== RACING_RAMP && code !== RACING_HOLE) continue;
    checked += 1;
    const gap = (index - route.safe[index] + route.count) % route.count;
    assert.ok(gap * route.ds >= 250, `from sample ${index} the car goes back ${gap * route.ds}px, not enough to take a run at it`);
  }
  assert.ok(checked > 5, "the jump was found");
});

// -- the contract ---------------------------------------------------------

test("a track normalizes rather than refusing", () => {
  const track = normalizeRacingTrack({
    name: "x".repeat(400),
    flavour: "rally",
    car: "spaceship",
    route: { nodes: [{ x: 1, y: 1 }] },
    patches: [{ shape: "hexagon", surface: 99 }],
    pickups: [{ kind: "coin" }],
    field: new Array(20).fill({ name: "Clone" }),
    checkpoints: [0.8, 2, 0.2, 0.2, -1],
    rules: { mode: "demolition", laps: -3 },
  });
  assert.equal(track.version, RACING_VERSION);
  assert.equal(track.name.length, 80);
  assert.equal(track.flavour, "circuit", "an unknown flavour falls back");
  assert.equal(track.car.preset, "truck", "so does an unknown car");
  assert.ok(track.route.nodes.length >= 3, "a route of one node becomes a loop");
  assert.equal(track.patches[0].surface, RACING_WATER, "an unknown surface becomes a puddle");
  assert.equal(track.pickups[0].kind, "bonus", "an unknown pickup becomes a bonus");
  assert.equal(track.field.length, RACING_MAX_CARS - 1, "the field is capped");
  assert.deepEqual(track.checkpoints, [0.2, 0.8], "checkpoints sort, dedupe and stay inside the lap");
  assert.equal(track.rules.mode, "race");
  assert.equal(track.rules.laps, 0);
});

test("normalizing twice changes nothing", () => {
  for (const sample of racingSamples()) {
    const once = normalizeRacingTrack(sample.build());
    const twice = normalizeRacingTrack(JSON.parse(JSON.stringify(once)));
    assert.deepEqual(twice, once, sample.label);
  }
});

test("a car preset can be named, and overridden beside its name", () => {
  const car = normalizeRacingCar({ preset: "micro", power: 900, grip: 50000 });
  assert.equal(car.preset, "micro");
  assert.equal(car.power, 900);
  assert.equal(car.grip, 40000, "and clamped");
  assert.equal(car.length, 16, "the preset's other numbers survive");
});

test("the flavour picks defaults, never the solver", () => {
  const table = normalizeRacingTrack({ flavour: "tabletop" });
  assert.equal(table.car.preset, "micro");
  assert.equal(table.route.nodes[0].edgeLeft, "open", "a table's route is open");
  assert.equal(table.rules.weapons, false);
  assert.ok(table.rules.leash > 0);
  const circuit = normalizeRacingTrack({ flavour: "circuit" });
  assert.equal(circuit.car.preset, "truck");
  assert.equal(circuit.route.nodes[0].edgeLeft, "wall");
  assert.equal(circuit.rules.weapons, true);
});

test("an empty track is a legal one", () => {
  const race = createRace(emptyRacingTrack("Blank"));
  run(race, 300, () => [pad({ drive: 1 })]);
  assert.equal(race.state.outcome, "playing");
  assert.equal(race.state.cars.length, 1);
  assert.ok(race.state.cars[0].distance > 0, "and it can be driven");
});

// -- the rig ---------------------------------------------------------------

test("a car gets up to about its top speed, and the brake stops it", () => {
  const world = ground();
  const car = drive(world, createRacingCar(), 300, { throttle: 1 });
  const top = speedOf(car);
  assert.ok(top > world.tune.topSpeed * 0.85 && top <= world.tune.topSpeed, `top speed ${top}`);
  const forward = () => car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
  let ticks = 0;
  while (forward() > 1 && ticks < 300) {
    drive(world, car, 1, { brake: 1 });
    ticks += 1;
  }
  assert.ok(ticks < 60, `stopped in ${ticks} ticks`);
  drive(world, car, 90, { brake: 1 });
  assert.ok(forward() < -40, "held, the brake becomes reverse");
});

test("grass holds a car to a fraction of its pace", () => {
  const tarmac = speedOf(drive(ground(RACING_TARMAC), createRacingCar(), 300, { throttle: 1 }));
  const grass = speedOf(drive(ground(RACING_GRASS), createRacingCar(), 300, { throttle: 1 }));
  assert.ok(grass < tarmac * 0.65, `grass ${grass} against tarmac ${tarmac}`);
});

test("ice will not turn a car", () => {
  const turned = (surface) => {
    const world = ground(surface);
    const car = drive(world, createRacingCar(), 120, { throttle: 1 });
    const before = car.heading;
    drive(world, car, 30, { throttle: 0.5, steer: 1 });
    return Math.abs(car.heading - before);
  };
  assert.ok(turned(RACING_ICE) < turned(RACING_TARMAC) * 0.5, "the same lock turns far less on ice");
});

test("the handbrake lets the tail go", () => {
  const spin = (handbrake) => {
    const world = ground();
    const car = drive(world, createRacingCar(), 150, { throttle: 1 });
    drive(world, car, 12, { steer: 1, handbrake });
    return Math.abs(car.w);
  };
  assert.ok(spin(true) > spin(false) * 1.3, "the rear lets go and the car rotates faster");
});

test("a zipper pushes along its own direction with the throttle shut", () => {
  const race = createRace(oval({ patches: [{ at: 0, shape: "rect", length: 600, width: 200, surface: RACING_BOOST }] }), { cpu: 0 });
  const car = centre(race);
  const start = car.distance;
  run(race, 45);
  assert.ok(car.distance - start > 60, "the pad does the work");
});

test("a ramp launches a fast car over a hole, and a slow one falls in", () => {
  const jump = (speed, drive) => {
    const race = createRace(oval({
      patches: [
        { at: along(500), shape: "rect", length: 30, width: 400, surface: RACING_RAMP },
        { at: along(570), shape: "rect", length: 80, width: 400, surface: RACING_HOLE },
      ],
    }), { cpu: 0 });
    centre(race).vx = speed;
    return types(raceOut(race, () => [pad({ drive })], 300));
  };
  const fast = jump(420, 1);
  assert.ok(fast.includes("jump") && fast.includes("land"), "flat out, it flies");
  assert.ok(!fast.includes("fall"), "and clears the hole");
  const slow = jump(200, 0);
  assert.ok(slow.includes("jump"), "crawling, the ramp still lifts it");
  assert.ok(slow.includes("fall"), "but not far enough");
});

test("a wall turns a car that clips it, and holds one that hits it square", () => {
  const walled = {
    name: "Box",
    route: { width: 120, verge: 0, band: 40, edge: "wall", nodes: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 3000 }, { x: 0, y: 3000 }] },
    rules: { countdown: 0 },
  };
  const race = createRace(walled, { cpu: 0 });
  const car = race.state.cars[0];
  // Aim square at the left-hand wall of the top straight, flat out.
  const at = racingPointAt(race.route, 1500, 0);
  car.x = at.x;
  car.y = at.y;
  car.heading = -Math.PI / 2;
  const events = [];
  for (let tick = 0; tick < 120; tick += 1) {
    race.step(STEP, [pad({ drive: 1 })]);
    events.push(...race.drainEvents());
    assert.ok(car.y > at.y - 60 - 1, `the car is inside the wall at tick ${tick}: y ${car.y}`);
  }
  assert.ok(types(events).includes("wall"), "the impact is an event");

  // A glancing blow on the rear quarter turns the car.
  const glance = createRace(walled, { cpu: 0 });
  const other = glance.state.cars[0];
  other.x = at.x;
  other.y = at.y - 30;
  other.heading = -0.35;
  other.vx = 400;
  other.vy = -140;
  run(glance, 20);
  assert.ok(Math.abs(other.w) > 0.3 || Math.abs(other.heading + 0.35) > 0.1, "a wall contact off the centre is a torque");
});

test("two cars that touch trade momentum", () => {
  const race = createRace(oval(), { players: 2, cpu: 0 });
  const [a, b] = race.state.cars;
  const at = racingPointAt(race.route, 600, 0);
  a.x = at.x - 60; a.y = at.y; a.heading = 0; a.vx = 0; a.vy = 0;
  b.x = at.x; b.y = at.y; b.heading = 0; b.vx = 0; b.vy = 0;
  a.vx = 400;
  const events = [];
  for (let tick = 0; tick < 30; tick += 1) {
    race.step(STEP, []);
    events.push(...race.drainEvents());
  }
  assert.ok(b.vx > 100, `the car that was hit moves: ${b.vx}`);
  assert.ok(a.vx < 300, "and the one that hit it slows");
  assert.ok(types(events).includes("bump"), "which is an event");
});

test("a pushable prop is pushed, and a fixed one is not", () => {
  const race = createRace(oval({
    props: [
      { kind: "cone", at: along(300), radius: 8, mass: 0.2 },
      { kind: "tyres", at: along(700), radius: 20, mass: 0 },
    ],
  }), { cpu: 0 });
  centre(race);
  const cone = { ...race.state.props[0] };
  const tyres = { ...race.state.props[1] };
  run(race, 150, () => [pad({ drive: 1 })]);
  const moved = Math.hypot(race.state.props[0].x - cone.x, race.state.props[0].y - cone.y);
  assert.ok(moved > 20, `the cone was knocked ${moved}px`);
  assert.equal(race.state.props[1].x, tyres.x, "the tyre stack stays put");
});

test("point steering turns the car to face the stick", () => {
  const race = createRace(oval(), { cpu: 0, steering: "point" });
  const car = race.state.cars[0];
  run(race, 90, () => [pad({ drive: 0.6, steer: 0, steerY: 1 })]);
  assert.ok(Math.abs(car.heading - Math.PI / 2) < 0.25, `facing south (pi/2), got ${car.heading}`);
});

// -- the rules ---------------------------------------------------------------

test("the countdown holds the grid, then says go", () => {
  const race = createRace(sampleStadiumCircuit(), { cpu: 0 });
  const start = { x: race.state.cars[0].x, y: race.state.cars[0].y };
  const events = [];
  for (let tick = 0; tick < 170; tick += 1) {
    race.step(STEP, [pad({ drive: 1 })]);
    events.push(...race.drainEvents());
  }
  assert.deepEqual(events.filter((event) => event.type === "countdown").map((event) => event.count), [3, 2, 1]);
  assert.ok(!types(events).includes("go"), "not yet");
  assert.equal(race.state.cars[0].x, start.x, "the car waited");
  run(race, 20, () => [pad({ drive: 1 })]);
  assert.equal(race.state.phase, "racing");
  assert.notEqual(race.state.cars[0].x, start.x, "and then went");
});

test("laps are distance, and the first crossing of the line is the start", () => {
  const race = createRace(oval(), { cpu: 0 });
  const events = raceOut(race);
  const laps = events.filter((event) => event.type === "lap");
  assert.equal(laps.length, 2, "two laps, not three");
  assert.equal(events.filter((event) => event.type === "checkpoint").length, 6, "three splits a lap");
  assert.ok(laps[0].time > 3, "a lap takes a lap's time");
  assert.equal(race.state.outcome, "won");
  assert.ok(race.state.cars[0].bestLap > 0);
});

test("reversing over the line is not a lap", () => {
  const race = createRace(oval(), { cpu: 0 });
  const events = [];
  for (let tick = 0; tick < 600; tick += 1) {
    race.step(STEP, [pad({ drive: -1 })]);
    events.push(...race.drainEvents());
  }
  assert.ok(race.state.cars[0].distance < -100, "it went backwards over the line");
  assert.ok(!types(events).includes("lap"), "and that is not a lap");
  assert.ok(types(events).includes("wrongWay"), "it is the wrong way");
});

test("a car that goes over the edge falls, and is put back behind where it fell", () => {
  const race = createRace({
    name: "Cliff",
    route: { width: 100, verge: 0, edge: "drop", nodes: [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 2000 }, { x: 0, y: 2000 }] },
    rules: { countdown: 0 },
  }, { cpu: 0 });
  const car = race.state.cars[0];
  const events = [];
  // Out along the straight, then hard left, off the edge.
  for (let tick = 0; tick < 240; tick += 1) {
    race.step(STEP, [pad({ drive: 1, steer: tick > 50 ? -1 : 0 })]);
    events.push(...race.drainEvents());
    if (types(events).includes("respawn")) break;
  }
  const fall = events.find((event) => event.type === "fall");
  assert.ok(fall, "it fell");
  assert.equal(fall.reason, "hole");
  const back = events.find((event) => event.type === "respawn");
  assert.ok(back, "and came back");
  assert.equal(racingSurfaceAt(race.route, car.x, car.y), RACING_TARMAC, "on the road");
  assert.ok(car.grace > 0, "briefly a ghost");
});

test("oil spins a car out, and a spinning car is not driven", () => {
  const race = createRace(oval({ patches: [{ at: along(400), radius: 50, surface: RACING_OIL }] }), { cpu: 0 });
  centre(race);
  const events = raceOut(race, () => [pad({ drive: 1 })], 150);
  const spin = events.find((event) => event.type === "spin");
  assert.ok(spin, "it spun");
  assert.equal(spin.reason, "oil");
});

test("pickups arm a car, and come back for the next lap", () => {
  const race = createRace(oval({
    pickups: [
      { kind: "missile", at: along(200), amount: 2, respawn: 1 },
      { kind: "bonus", at: along(350), amount: 300, respawn: 0 },
      { kind: "upgrade", at: along(500), stat: "grip", amount: 0.2 },
    ],
  }), { cpu: 0 });
  centre(race);
  const events = [];
  for (let tick = 0; tick < 150; tick += 1) {
    race.step(STEP, [pad({ drive: 1 })]);
    events.push(...race.drainEvents());
  }
  const car = race.state.cars[0];
  assert.deepEqual(events.filter((event) => event.type === "pickup").map((event) => event.kind), ["missile", "bonus", "upgrade"]);
  assert.equal(car.ammo.missile, 2);
  assert.equal(car.score, 300);
  assert.ok(Math.abs(car.upgrade.grip - 0.2) < 1e-12);
  assert.equal(race.state.pickups[0].active, true, "the missiles are back after a second");
  assert.equal(race.state.pickups[1].active, false, "and the bonus is gone for good");
});

test("a missile spins the car it hits, and never the one that fired it", () => {
  const race = createRace(oval({ rules: { countdown: 0, weapons: true, ammo: { missile: 1 } } }), { players: 2, cpu: 0 });
  const [shooter, target] = race.state.cars;
  const at = racingPointAt(race.route, 500, 0);
  shooter.x = at.x - 200; shooter.y = at.y; shooter.heading = 0;
  target.x = at.x; target.y = at.y; target.heading = 0;
  const events = [];
  for (let tick = 0; tick < 60; tick += 1) {
    race.step(STEP, [pad({ fire: tick === 2 }), pad()]);
    events.push(...race.drainEvents());
  }
  const hit = events.find((event) => event.type === "hit");
  assert.ok(hit, "the missile hit");
  assert.equal(hit.index, 1);
  assert.equal(hit.by, 0);
  assert.equal(hit.weapon, "missile");
  assert.equal(shooter.ammo.missile, 0);
  assert.ok(!events.some((event) => event.type === "hit" && event.index === 0), "the shooter is never hit by its own shot");
});

test("a bomb waits on the road for the car behind", () => {
  const race = createRace(oval({ rules: { countdown: 0, weapons: true, ammo: { bomb: 1 } } }), { players: 2, cpu: 0 });
  const [leader, chaser] = race.state.cars;
  const at = racingPointAt(race.route, 500, 0);
  leader.x = at.x; leader.y = at.y; leader.heading = 0;
  chaser.x = at.x - 160; chaser.y = at.y; chaser.heading = 0;
  const events = [];
  for (let tick = 0; tick < 150; tick += 1) {
    race.step(STEP, [pad({ drop: tick === 1 }), pad({ drive: tick > 40 ? 0.6 : 0 })]);
    events.push(...race.drainEvents());
  }
  const hit = events.find((event) => event.type === "hit");
  assert.ok(hit, "the bomb went off");
  assert.equal(hit.index, 1, "under the car behind");
  assert.equal(hit.weapon, "bomb");
});

test("positions follow distance, and the top places qualify", () => {
  const race = createRace(oval({ rules: { countdown: 0, laps: 1, qualify: 1 }, field: [{ name: "Quick", skill: 1 }] }), { players: 1 });
  const events = raceOut(race, (_, r) => {
    const input = racingDriverInput(r, 0);
    input.drive.x = Math.min(input.drive.x, snap(0.5));
    return [input];
  });
  const seat = race.state.cars[0];
  assert.equal(seat.position, 2, "the computer, flat out, beats a half-throttle seat");
  assert.equal(race.state.outcome, "lost", "and second does not qualify for one place");
  assert.equal(events.at(-1).type, "lost");
  assert.equal(race.results()[0].name, "Quick");
});

test("the field is driven from state, and closes on the leader", () => {
  const race = createRace(sampleStadiumCircuit(), { players: 1 });
  run(race, 400, () => [pad()]);
  const field = race.state.cars.filter((car) => car.cpu >= 0);
  assert.ok(field.every((car) => car.distance > 100), "the field left without the player");
  const seat = race.state.cars[0];
  seat.distance = field[0].distance + 2000;
  assert.ok(race.catchupOf(field[0].index) > 1, "behind the player, the field digs in");
  seat.distance = field[0].distance - 2000;
  assert.ok(race.catchupOf(field[0].index) < 1, "ahead, it eases off");
});

test("a car wedged against something is put back by its driver", () => {
  // A field of one, on a walled road that a fixed block fills from wall to
  // wall: there is no way round, so the only way on is to give up.
  const stuck = createRace({
    name: "Blocked",
    route: { width: 120, verge: 0, edge: "wall", nodes: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 3000 }, { x: 0, y: 3000 }] },
    props: [{ kind: "block", at: 0.05, radius: 90, mass: 0 }],
    field: [{ name: "Stuck" }],
    rules: { countdown: 0 },
  }, { players: 0 });
  const events = raceOut(stuck, () => [], 600);
  assert.ok(events.some((event) => event.type === "fall" && event.reason === "reset"), "it gave up and reset");
});

test("a car that wanders too far from the route is put back on it", () => {
  const race = createRace(oval({ rules: { countdown: 0, leash: 150 } }), { cpu: 0 });
  const events = raceOut(race, (tick) => [pad({ drive: 1, steer: tick > 40 ? -1 : 0 })], 400);
  assert.ok(events.some((event) => event.type === "fall" && event.reason === "leash"));
});

// -- elimination ---------------------------------------------------------------

test("elimination knocks out the car that leaves the view, and the survivor scores", () => {
  const race = createRace(sampleBreakfastTable(), { players: 2, cpu: 0, rules: { mode: "elimination", target: 2 } });
  const events = [];
  for (let tick = 0; tick < 60 * 90 && race.state.outcome === "playing"; tick += 1) {
    // Seat 0 races; seat 1 dawdles and is left behind.
    race.step(STEP, [racingDriverInput(race, 0), pad({ drive: 0.3 })]);
    events.push(...race.drainEvents());
  }
  const knocked = events.filter((event) => event.type === "eliminated");
  assert.ok(knocked.length >= 2 && knocked.every((event) => event.index === 1), "the slow car is the one knocked out");
  const points = events.filter((event) => event.type === "point");
  assert.deepEqual(points.map((event) => event.points), [1, 2], "the survivor scores each round");
  assert.ok(types(events).includes("round"), "and everyone restarts together");
  assert.equal(race.state.outcome, "won", "first to the target wins");
  assert.equal(race.state.winner, 0);
});

test("a new round starts everyone at the leader's place", () => {
  const race = createRace(sampleBreakfastTable(), { players: 2, cpu: 0, rules: { mode: "elimination", target: 5, roundDelay: 0.5 } });
  let restarted = false;
  for (let tick = 0; tick < 60 * 60 && !restarted; tick += 1) {
    race.step(STEP, [racingDriverInput(race, 0), pad()]);
    restarted = race.drainEvents().some((event) => event.type === "round");
  }
  assert.ok(restarted);
  const [a, b] = race.state.cars;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 120, "side by side again");
  assert.ok(!a.out && !b.out, "and both back in");
  assert.equal(race.state.phase, "countdown");
});

// -- the two proof games ---------------------------------------------------------

test("both sample tracks can be finished", () => {
  // "Done" for this module is two raceable tracks, so this is the claim
  // rather than a smoke test. The reference driver is the computer's own —
  // it sees the route and its own car, nothing of the hazards.
  for (const sample of racingSamples()) {
    const race = createRace(sample.build(), { players: 1 });
    const events = raceOut(race);
    const seat = race.state.cars[0];
    assert.ok(seat.finished, `${sample.label}: the reference driver gets home`);
    assert.ok(!events.some((event) => event.type === "fall" && event.index === 0), `${sample.label}: without falling`);
    assert.ok(events.some((event) => event.type === "jump" && event.index === 0), `${sample.label}: and it had to jump`);
  }
});

test("the whole field finishes both tracks on its own", () => {
  for (const sample of racingSamples()) {
    const race = createRace(sample.build(), { players: 0 });
    raceOut(race);
    assert.equal(race.state.outcome, "won", sample.label);
    assert.ok(race.state.cars.every((car) => car.finished), `${sample.label}: every car home`);
  }
});

test("a driver who never brakes is slower, and the stadium's walls say so", () => {
  // The other half of the claim. A track that could be driven flat out
  // would not be the game: the first draft of the stadium was, and a driver
  // who never lifted lapped it faster than one who did.
  for (const sample of racingSamples()) {
    const careful = createRace(sample.build(), { players: 1, cpu: 0 });
    raceOut(careful);
    const reckless = createRace(sample.build(), { players: 1, cpu: 0 });
    const events = raceOut(reckless, (_, race) => {
      const input = racingDriverInput(race, 0);
      input.drive.x = 1;
      return [input];
    });
    assert.ok(reckless.state.cars[0].finishTime > careful.state.cars[0].finishTime + 0.5,
      `${sample.label}: never braking costs time (${reckless.state.cars[0].finishTime} against ${careful.state.cars[0].finishTime})`);
    if (sample.flavour === "circuit") {
      assert.ok(events.filter((event) => event.type === "wall").length >= 2, "and meets the walls");
    }
  }
});

test("the sample list matches what the module exports", () => {
  const samples = racingSamples();
  assert.equal(samples.length, 2);
  assert.deepEqual(samples.map((sample) => sample.flavour).sort(), ["circuit", "tabletop"]);
  for (const sample of samples) assert.equal(createRace(sample.build()).flavour, sample.flavour);
});

// -- seats -------------------------------------------------------------------

test("four seats and the field share one track, up to eight cars", () => {
  const race = createRace(sampleStadiumCircuit(), { players: 4 });
  assert.equal(race.state.cars.length, 7);
  const crowded = createRace({ ...sampleStadiumCircuit(), field: new Array(7).fill({ name: "Extra" }) }, { players: 4 });
  assert.equal(crowded.state.cars.length, RACING_MAX_CARS);
  assert.deepEqual(race.entrants.map((entrant) => entrant.seat), [0, 1, 2, 3, -1, -1, -1]);
  run(race, 400, () => [pad({ drive: 1 }), pad({ drive: 1 }), pad(), pad()]);
  assert.ok(race.state.cars[0].distance > race.state.cars[2].distance, "only the seats with a throttle move");
});

// -- version 2: what an editor needs ---------------------------------------

/**
 * The stadium with every pickup re-anchored to the node before it, at the
 * same place on the ground — what an editor would write.
 */
function anchoredStadium() {
  const track = sampleStadiumCircuit();
  const route = buildRacingTrack(normalizeRacingTrack(track));
  track.route.nodes = track.route.nodes.map((node, index) => ({ ...node, id: route.nodeIds[index] }));
  track.pickups = track.pickups.map((pickup) => {
    const s = pickup.at * route.length;
    let node = 0;
    for (let index = 0; index < route.nodeS.length; index += 1) if (route.nodeS[index] <= s) node = index;
    const { at, ...rest } = pickup;
    void at;
    return { ...rest, node: route.nodeIds[node], along: s - route.nodeS[node] };
  });
  return track;
}

test("a thing anchored to a node stays put when another stretch is edited", () => {
  // The measurement that made this contract version 2: bowing the middle of
  // the stadium's main straight added 21 px to the lap and moved pickups on
  // the far side 6-18 px, where the road had not moved at all, because a
  // fraction of a longer lap is somewhere else. Anchored to a node, a thing
  // moves only when its own stretch does.
  const bow = (track) => {
    const edited = JSON.parse(JSON.stringify(track));
    edited.route.nodes[1].y += 90;
    return edited;
  };
  const anchored = anchoredStadium();
  const before = buildRacingTrack(normalizeRacingTrack(anchored));
  const after = buildRacingTrack(normalizeRacingTrack(bow(anchored)));
  assert.ok(after.length - before.length > 10, "the edit really did lengthen the lap");
  // Node 1 bends the four spans that touch it; everything anchored to any
  // other node is on ground the edit did not move.
  const moved = new Set([before.nodeIds[29 % before.nodeIds.length], before.nodeIds[0], before.nodeIds[1], before.nodeIds[2]]);
  const spec = normalizeRacingTrack(anchored);
  let far = 0;
  spec.pickups.forEach((pickup, index) => {
    if (moved.has(pickup.node)) return;
    far += 1;
    const shift = Math.hypot(after.pickups[index].x - before.pickups[index].x, after.pickups[index].y - before.pickups[index].y);
    assert.ok(shift < 0.5, `the pickup anchored to ${pickup.node} moved ${shift.toFixed(2)} px`);
  });
  assert.ok(far >= 5, "most of the pickups are far from the edit");

  // And the same pickups by fraction of the lap: the drift this fixes.
  const byFraction = sampleStadiumCircuit();
  const fractionBefore = buildRacingTrack(normalizeRacingTrack(byFraction));
  const fractionAfter = buildRacingTrack(normalizeRacingTrack(bow(byFraction)));
  const drift = Math.max(...fractionBefore.pickups.map((spot, index) =>
    Math.hypot(fractionAfter.pickups[index].x - spot.x, fractionAfter.pickups[index].y - spot.y)));
  assert.ok(drift > 5, `lap-fraction placement drifts under the same edit (${drift.toFixed(1)} px)`);
});

test("node ids are kept, repaired and stable, and anchors to a missing node are repaired", () => {
  const track = normalizeRacingTrack({
    route: { nodes: [{ x: 0, y: 0, id: "a" }, { x: 600, y: 0, id: "a" }, { x: 600, y: 600 }, { x: 0, y: 600, id: "no spaces!" }] },
    pickups: [{ node: "n2", along: 30, offset: 5 }, { node: "gone", along: 7 }, { at: 0.5 }],
    checkpoints: [0.5, { node: "n2", along: 10 }, { node: "gone" }],
  });
  assert.deepEqual(track.route.nodes.map((node) => node.id), ["a", "n1", "n2", "n3"],
    "the first claim keeps its id; a repeat, a blank and an illegal one are filled from the index");
  assert.deepEqual(track.pickups.map((pickup) => pickup.node ?? pickup.at), ["n2", "a", 0.5],
    "an anchor to a node that is not there is repaired to the first node");
  assert.equal(track.pickups[1].along, 7, "keeping its distance");
  assert.deepEqual(track.checkpoints, [0.5, { node: "n2", along: 10 }], "and a checkpoint that names nothing is dropped");
  assert.deepEqual(normalizeRacingTrack(JSON.parse(JSON.stringify(track))), track, "normalizing twice changes nothing");
});

test("checkpoints anchored to nodes split the lap where they say", () => {
  const track = oval({ checkpoints: [{ node: "n6", along: 0 }, 0.25, { node: "n2", along: -40 }] });
  const route = buildRacingTrack(normalizeRacingTrack(track));
  const expected = [route.nodeS[2] - 40, 0.25 * route.length, route.nodeS[6]].sort((a, b) => a - b);
  assert.equal(route.checkpoints.length, 3);
  route.checkpoints.forEach((at, index) => assert.ok(Math.abs(at - expected[index]) < 1e-9, `split ${index}`));
});

test("a track's look, decorations, art and sounds never touch the race", () => {
  const plain = sampleStadiumCircuit();
  const dressed = {
    ...sampleStadiumCircuit(),
    look: { view: "overhead", background: "#102030", surfaces: ["#101010"], music: "stadium.ogg" },
    decor: [
      { kind: "grandstand", node: "n3", along: 0, offset: -120, shape: "rect", length: 200, width: 40, sprite: "stand", layer: "over" },
      { kind: "tree", x: 200, y: 200, radius: 30, color: "#2f6b2f", sprite: "nothing-by-this-name" },
    ],
    assets: [{ id: "stand", name: "Stand", kind: "raster", width: 8, height: 8, pixels: [] }, { junk: true }],
    sounds: { lap: createDefaultSfx("Lap"), engine: { wave: "saw" }, nonsense: { wave: "square" } },
    car: { preset: "truck", livery: "#00ff00", sprite: "stand" },
    props: [{ kind: "cone", at: 0.05, radius: 8, mass: 0.2, sprite: "stand" }],
  };
  const spec = normalizeRacingTrack(dressed);
  assert.equal(spec.look.view, "overhead");
  assert.equal(spec.look.surfaces[0], "#101010");
  assert.equal(spec.look.surfaces[9], normalizeRacingTrack(plain).look.surfaces[9], "a missing surface colour falls back to the flavour's");
  assert.equal(spec.assets.length, 1, "one unreadable asset costs that asset");
  assert.equal(spec.decor[0].sprite, "stand");
  assert.equal(spec.decor[1].sprite, "nothing-by-this-name",
    "a sprite the track does not carry is kept: it may be one of the game's own");
  assert.equal(spec.car.sprite, "stand");
  assert.equal(spec.car.livery, "#00ff00");
  assert.deepEqual(Object.keys(spec.sounds).sort(), ["engine", "lap"], "only the events a race has");
  const liveries = spec.field.map((driver) => driver.car.livery);
  assert.equal(new Set([spec.car.livery, ...liveries]).size, liveries.length + 1, "every car in the field wears its own colour");
  // The race, dressed and plain, from the same inputs: the same race. The
  // cone is in both so the only difference is presentation.
  plain.props = [{ kind: "cone", at: 0.05, radius: 8, mass: 0.2 }];
  const a = run(createRace(plain, { players: 1 }), 700, script);
  const b = run(createRace(dressed, { players: 1 }), 700, script);
  assert.equal(JSON.stringify(a.snapshot()), JSON.stringify(b.snapshot()));
  assert.equal(b.route.decor.length, 2, "and the route places the decorations for a renderer");
});

test("every event a race reports has a sound a track can set, and nothing else does", () => {
  // Read from the source rather than from a race, because no one race
  // reports everything: every event the world emits by name, and the two
  // outcomes it emits by value.
  const source = readFileSync(new URL("../racing/world.js", import.meta.url), "utf8");
  const emitted = new Set([...source.matchAll(/emit\(\{ type: "(\w+)"/g)].map((match) => match[1]));
  assert.match(source, /emit\(\{ type: state\.outcome,/, "the outcome is still emitted as won or lost");
  emitted.add("won");
  emitted.add("lost");
  assert.ok(emitted.size >= 20, `found ${[...emitted].join(", ")}`);
  for (const type of emitted) assert.ok(RACING_SOUND_EVENTS.includes(type), `"${type}" has no sound slot`);
  for (const name of RACING_SOUND_EVENTS) {
    if (name !== "engine") assert.ok(emitted.has(name), `the sound slot "${name}" names no event`);
  }
});

test("a version 1 track reads as the same track in version 2", () => {
  const format = defineRacingFormat();
  const v1 = { format: "arcade-racing-track", version: 1, ...sampleStadiumCircuit() };
  const upgraded = format.parse(v1);
  assert.equal(upgraded.version, 2);
  const original = buildRacingTrack(normalizeRacingTrack(sampleStadiumCircuit()));
  const read = buildRacingTrack(normalizeRacingTrack(upgraded));
  assert.deepEqual(read.pickups, original.pickups, "every placement is where it was");
  assert.deepEqual(read.checkpoints, original.checkpoints);
  assert.equal(read.length, original.length);
});

// -- drive from here ---------------------------------------------------------

test("a practice run starts where it is told, facing the lap, with no lights", () => {
  const route = buildRacingTrack(normalizeRacingTrack(sampleStadiumCircuit()));
  const at = route.length * 0.4;
  const race = createRace(sampleStadiumCircuit(), { cpu: 0, start: { along: at, offset: 12 } });
  const car = race.state.cars[0];
  const spot = racingPointAt(route, at, 12);
  assert.ok(Math.hypot(car.x - spot.x, car.y - spot.y) < 1e-6, "exactly at the point asked for");
  assert.ok(Math.abs(Math.cos(car.heading) - spot.tx) < 1e-9 && Math.abs(Math.sin(car.heading) - spot.ty) < 1e-9, "facing the way the lap goes");
  assert.equal(race.rules.countdown, 0);
  race.step(STEP, [pad({ drive: 1 })]);
  const events = types(race.drainEvents());
  assert.deepEqual(events, ["go"], "no count, straight to go");
  assert.equal(race.state.phase, "racing");
  assert.ok(speedOf(race.state.cars[0]) > 0, "and it moves on the first step");

  const counted = createRace(sampleStadiumCircuit(), { cpu: 0, start: { along: at }, rules: { countdown: 2 } });
  run(counted, 3);
  assert.ok(types(counted.drainEvents()).includes("countdown"), "unless the rules ask for lights");
});

test("a practice run's laps are whole laps: the clock starts at the line", () => {
  // The same car on the same line, twice: a race from the grid, whose second
  // lap is a flying one, and a practice run from 40% of the way round, whose
  // first reported lap must be the same flying lap — not the run-up plus a
  // lap, and not the part of a lap it was started in.
  const lapsOf = (race) => raceOut(race, (_, r) => autopilot(r), 60 * 200)
    .filter((event) => event.type === "lap" && event.seat === 0);
  const grid = lapsOf(createRace(sampleStadiumCircuit(), { cpu: 0, rules: { countdown: 0 } }));
  const route = buildRacingTrack(normalizeRacingTrack(sampleStadiumCircuit()));
  const practice = createRace(sampleStadiumCircuit(), { cpu: 0, start: { along: route.length * 0.4 } });
  const laps = lapsOf(practice);
  assert.ok(grid.length >= 2 && laps.length >= 2);
  const flying = grid[1].time;
  assert.ok(Math.abs(laps[0].time - flying) / flying < 0.03,
    `the first practice lap (${laps[0].time.toFixed(2)} s) is a flying lap (${flying.toFixed(2)} s)`);
  assert.ok(practice.state.cars[0].lap === laps.length, "and the run-up was not counted as one");
});

test("a practice run keeps the car on the ground, and the rest line up behind it", () => {
  const route = buildRacingTrack(normalizeRacingTrack(sampleStadiumCircuit()));
  const wide = createRace(sampleStadiumCircuit(), { cpu: 0, start: { along: route.length * 0.6, offset: 1e6 } });
  const car = wide.state.cars[0];
  assert.equal(wide.route.edgeRight[car.cursor], 1, "the stadium is walled here");
  const contact = racingWallContact(wide.route, car.x, car.y, wide.tuneOf(0).width / 2);
  assert.equal(contact, null, "an offset into the wall is brought back onto the verge");

  // Pole to the field, which a practice run ignores: the car that is here is yours.
  const field = createRace(sampleStadiumCircuit(), { players: 2, rules: { pole: "field" }, start: { along: route.length * 0.25, offset: -8 } });
  const cars = field.state.cars;
  assert.equal(cars.length, 2 + sampleStadiumCircuit().field.length);
  assert.equal(cars[0].seat, 0, "the first seat is the one that is here");
  for (let index = 1; index < cars.length; index += 1) {
    assert.ok(cars[index].distance < cars[index - 1].distance, "single file, each behind the last");
    const gap = Math.hypot(cars[index].x - cars[index - 1].x, cars[index].y - cars[index - 1].y);
    assert.ok(gap > field.tuneOf(index).length, "and clear of it");
  }
});

test("a rolling start, and a practice run replays like any race", () => {
  const route = buildRacingTrack(normalizeRacingTrack(sampleBreakfastTable()));
  const options = { cpu: 1, start: { along: route.length * 0.7, speed: 150 } };
  const rolling = createRace(sampleBreakfastTable(), options);
  assert.ok(Math.abs(speedOf(rolling.state.cars[0]) - 150) < 1e-9, "moving at the speed asked for");

  const recorder = createRacingRecorder({ players: 1, race: options });
  const live = createRace(sampleBreakfastTable(), options);
  for (let tick = 0; tick < 600; tick += 1) {
    const inputs = [pad({ drive: 1, steer: tick % 120 < 30 ? 0.5 : 0 })];
    recorder.capture(inputs);
    live.step(STEP, inputs);
  }
  const replayed = replayRacingRace(sampleBreakfastTable(), JSON.parse(JSON.stringify(recorder.toJSON())));
  assert.equal(JSON.stringify(replayed.snapshot()), JSON.stringify(live.snapshot()));
});

// -- the promises ------------------------------------------------------------

const fingerprint = (race) => JSON.stringify(race.snapshot());

/**
 * A script with every subsystem in it, as a pure f(tick): throttle and
 * brake, both steering directions, the handbrake, both weapons and a reset,
 * over the stadium with its whole field — weapons, pickups, the jump.
 */
const script = (tick) => {
  const input = neutralRacingInput();
  input.drive.x = tick % 240 < 200 ? 1 : snap(-0.6);
  input.steer.x = snap(tick % 90 < 30 ? 0.4 : tick % 90 < 60 ? -0.7 : 0);
  input.handbrake = tick % 150 > 140;
  input.fire = tick % 97 === 0;
  input.drop = tick % 131 === 0;
  input.reset = tick === 1300;
  return [input];
};

test("two races from the same inputs agree bit for bit", () => {
  const first = run(createRace(sampleStadiumCircuit()), 1500, script);
  const second = run(createRace(sampleStadiumCircuit()), 1500, script);
  assert.equal(fingerprint(first), fingerprint(second));
});

test("a snapshot restores a race exactly", () => {
  const race = createRace(sampleStadiumCircuit());
  run(race, 600, script);
  const saved = JSON.parse(JSON.stringify(race.snapshot()));
  const expected = run(createRace(sampleStadiumCircuit()), 900, script);
  run(race, 150, script);
  race.restore(saved);
  for (let tick = 600; tick < 900; tick += 1) race.step(STEP, script(tick));
  assert.equal(fingerprint(race), fingerprint(expected), "a rewind must land on the same state");
});

test("a recording replays to the race it claims to be", () => {
  const track = sampleBreakfastTable();
  const options = { cpu: 2, rules: { laps: 1 } };
  const race = createRace(track, { players: 1, ...options });
  const recorder = createRacingRecorder({ players: 1, race: options, meta: { track: "Breakfast Table" } });
  for (let tick = 0; tick < 1200; tick += 1) {
    const inputs = script(tick);
    recorder.capture(inputs);
    race.step(STEP, inputs);
  }
  const replayed = replayRacingRace(track, JSON.parse(JSON.stringify(recorder.toJSON())), { dt: STEP });
  assert.equal(fingerprint(replayed), fingerprint(race));
});

test("a track survives the document envelope", () => {
  const format = defineRacingFormat();
  const document = newRacingDocument(format, "Blank");
  assert.equal(document.name, "Blank");
  assert.equal(document.format, "arcade-racing-track");
  const shared = format.decodeShare(format.encodeShare(format.parse(sampleStadiumCircuit())));
  assert.equal(shared.route.nodes.length, sampleStadiumCircuit().route.nodes.length);
  assert.equal(shared.field.length, 3);
  const hostile = format.parse({ name: "Sly", flavour: "nonsense", route: { nodes: "not a list" } });
  assert.equal(hostile.flavour, "circuit");
  assert.ok(hostile.route.nodes.length >= 3, "the empty-route repair survives the envelope");
});

test("no banned Math function and no clock is reachable from a step", () => {
  // The race is BUILT before the stubs go in — building the route is not a
  // step — and then everything that runs per tick runs under them: the rig,
  // the field's drivers, the weapons, a rewind. `Math.sqrt` is absent on
  // purpose: the specification requires it to be correctly rounded.
  const race = createRace(sampleStadiumCircuit(), { players: 2 });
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
    run(race, 900, (tick) => [...script(tick), racingDriverInput(race, 1)]);
    race.restore(race.snapshot());
    run(race, 60, (tick) => [...script(tick), racingDriverInput(race, 1)]);
    assert.ok(race.state.tick > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
