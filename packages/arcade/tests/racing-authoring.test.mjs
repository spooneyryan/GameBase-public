// racing/authoring — the editor's half of a track, pinned headless.
//
// Every edit here promises one thing above the rest: what is placed on a
// track stays where it is on the ground. The tests measure that in pixels
// rather than trusting it, the way the contract's own drift test does. The
// numbers an editor shows are held to the engine they describe: a jump's
// flight against the rig's own flight, a lap estimate against the reference
// driver's lap, and every check against a track built to fail it.

import test from "node:test";
import assert from "node:assert/strict";
import {
  RACING_HOLE,
  RACING_ICE,
  RACING_MIN_NODES,
  RACING_OIL,
  RACING_RAMP,
  addRacingNode,
  anchorRacingTrack,
  buildRacingTrack,
  checkRacingTrack,
  createRace,
  createRacingCar,
  insertRacingNode,
  moveRacingNode,
  neutralRacingInput,
  normalizeRacingTrack,
  racingAnchorAt,
  racingDriverInput,
  racingJumpDistance,
  racingJumpSpeed,
  racingJumps,
  racingNearest,
  racingPlacementPoint,
  racingPointAt,
  racingTrackChecks,
  racingTrackNumbers,
  racingTune,
  removeRacingNode,
  reverseRacingRoute,
  sampleBreakfastTable,
  sampleStadiumCircuit,
  setRacingStart,
  stepRacingCar,
} from "../racing/index.js";

const built = (track) => buildRacingTrack(normalizeRacingTrack(track));

/** How far each member of a built list moved between two builds, px. */
const moved = (before, after, list) => before[list].map((spot, index) =>
  Math.hypot(after[list][index].x - spot.x, after[list][index].y - spot.y));

const worst = (values) => values.reduce((most, value) => Math.max(most, value), 0);

/** Everything placed on a track, as built: where each thing is on the ground. */
const everything = (route) => [...route.patches, ...route.pickups, ...route.props, ...route.decor];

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
    offroad: 0,
    rules: { countdown: 0, laps: 2 },
    ...extra,
  };
}

const codes = (problems) => problems.map((problem) => problem.code);

// -- placement ----------------------------------------------------------------

test("anchoring a track moves nothing, and leaves no fraction of a lap behind", () => {
  for (const make of [sampleStadiumCircuit, sampleBreakfastTable]) {
    const before = built(make());
    const anchored = anchorRacingTrack(make());
    for (const list of ["patches", "pickups", "props", "decor"]) {
      assert.ok(anchored[list].every((item) => item.at === undefined), `every one of the ${list} is anchored`);
    }
    assert.ok(anchored.checkpoints.every((checkpoint) => typeof checkpoint === "object"));
    const after = built(anchored);
    assert.ok(worst(everything(before).map((spot, index) => Math.hypot(everything(after)[index].x - spot.x, everything(after)[index].y - spot.y))) < 0.02,
      "everything is where it was, to a fiftieth of a pixel");
    after.checkpoints.forEach((at, index) => assert.ok(Math.abs(at - before.checkpoints[index]) < 0.02));
    assert.deepEqual(anchorRacingTrack(anchored), anchored, "anchoring twice changes nothing");
  }
});

test("a point dropped near the road and its anchor are the same place", () => {
  // The inside of the stadium's tightest bends is the hard case: there the
  // nearest-sample answer and the placed answer differ by pixels.
  for (const make of [sampleStadiumCircuit, sampleBreakfastTable]) {
    const route = built(make());
    let tried = 0;
    for (let sample = 0; sample < route.count; sample += 5) {
      for (const offset of [-100, -60, -20, 0, 30, 70, 110]) {
        const point = racingPointAt(route, sample * route.ds + 3.3, offset);
        const anchor = racingAnchorAt(route, point.x, point.y);
        if (!anchor) continue;
        tried += 1;
        const back = racingPlacementPoint(route, anchor);
        assert.ok(Math.hypot(back.x - point.x, back.y - point.y) < 0.02, `round trip at sample ${sample}, offset ${offset}`);
        assert.ok(route.nodeIds.includes(anchor.node));
      }
    }
    assert.ok(tried > 200);
  }
  const far = built(oval());
  assert.equal(racingAnchorAt(far, 400, 400), null, "the middle of the oval is nowhere near the road");
});

// -- route edits ----------------------------------------------------------------

test("inserting a node splits a stretch on the curve, and what lay past it follows the new node", () => {
  const stadium = anchorRacingTrack(sampleStadiumCircuit());
  const before = built(stadium);
  const split = (before.nodeS[10] + before.nodeS[11]) / 2;
  const past = split - before.nodeS[10];
  stadium.pickups.push(
    { kind: "bonus", node: before.nodeIds[10], along: past + 20, offset: 0 },
    { kind: "bonus", node: before.nodeIds[10], along: past - 20, offset: 0 },
  );
  const { track, index } = insertRacingNode(stadium, split);
  const after = built(track);
  assert.equal(index, 11);
  assert.equal(track.route.nodes.length, stadium.route.nodes.length + 1);
  const spot = racingPointAt(before, split, 0);
  const node = track.route.nodes[index];
  assert.ok(Math.hypot(node.x - spot.x, node.y - spot.y) < 0.02, "the new node is on the road where it was asked for");
  assert.ok(Math.abs(after.length - before.length) < 1, "and the road barely moves");
  assert.ok(new Set(track.route.nodes.map((each) => each.id)).size === track.route.nodes.length, "with an id of its own");
  const [ahead, behind] = track.pickups.slice(-2);
  assert.equal(ahead.node, node.id, "what lay past the split is anchored to the new node");
  assert.ok(Math.abs(ahead.along - 20) < 0.02);
  assert.equal(behind.node, before.nodeIds[10], "what lay before it is not");
  assert.ok(worst(moved(before, after, "pickups").slice(0, -2)) < 1, "nothing already placed moves a pixel");
});

test("adding a node off the curve puts it there, after the node asked for", () => {
  const { track, index } = addRacingNode(sampleStadiumCircuit(), 3, 700, 700);
  assert.equal(index, 4);
  assert.deepEqual([track.route.nodes[4].x, track.route.nodes[4].y], [700, 700]);
  assert.equal(track.route.nodes[5].id, normalizeRacingTrack(sampleStadiumCircuit()).route.nodes[4].id, "and the old fifth node follows it");
});

test("moving a node moves only what is on the stretches it bends", () => {
  const stadium = anchorRacingTrack(sampleStadiumCircuit());
  const before = built(stadium);
  const node = stadium.route.nodes[1];
  const after = built(moveRacingNode(stadium, 1, node.x, node.y + 90));
  const bent = new Set([28, 0, 1, 2].map((k) => before.nodeIds[k]));
  stadium.pickups.forEach((pickup, index) => {
    if (bent.has(pickup.node)) return;
    const shift = Math.hypot(after.pickups[index].x - before.pickups[index].x, after.pickups[index].y - before.pickups[index].y);
    assert.ok(shift < 0.5, `pickup ${index} moved ${shift.toFixed(2)} px`);
  });
});

test("removing a node keeps what was anchored to it, and never leaves fewer than three", () => {
  const stadium = anchorRacingTrack(sampleStadiumCircuit());
  const before = built(stadium);
  stadium.pickups.push({ kind: "bonus", node: before.nodeIds[5], along: 30, offset: 0 });
  const track = removeRacingNode(stadium, 5);
  assert.equal(track.route.nodes.length, stadium.route.nodes.length - 1);
  assert.ok(!track.route.nodes.some((node) => node.id === before.nodeIds[5]));
  const last = track.pickups.at(-1);
  assert.equal(last.node, before.nodeIds[4], "re-anchored to the node before");
  assert.ok(Math.abs(last.along - (before.nodeS[5] - before.nodeS[4] + 30)) < 0.02, "the same distance round the lap");

  const first = removeRacingNode(stadium, 0);
  assert.equal(first.route.nodes[0].id, before.nodeIds[1], "removing the first node makes the next one the start");

  const triangle = { route: { nodes: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 450, y: 700 }] } };
  assert.equal(removeRacingNode(triangle, 1).route.nodes.length, RACING_MIN_NODES);
});

test("making a node the start moves the line and the grid, and nothing on the ground", () => {
  const stadium = sampleStadiumCircuit();
  const before = built(stadium);
  const track = setRacingStart(stadium, 7);
  const after = built(track);
  assert.equal(track.route.nodes[0].id, before.nodeIds[7]);
  assert.ok(Math.abs(after.length - before.length) < 1e-6, "the same loop");
  assert.ok(worst(everything(before).map((spot, index) => Math.hypot(everything(after)[index].x - spot.x, everything(after)[index].y - spot.y))) < 0.05,
    "everything is where it was");
  const race = createRace(track, { players: 1 });
  const line = track.route.nodes[0];
  const nearest = Math.min(...race.state.cars.map((car) => Math.hypot(car.x - line.x, car.y - line.y)));
  assert.ok(nearest < 120, "the grid is at the new line");
});

test("reversing the lap keeps everything on the ground and turns the walls round", () => {
  // A stretch walled on the left and dropping away on the right must, driven
  // the other way, drop on the left and be walled on the right.
  const track = oval({ pickups: [{ kind: "bonus", at: 0.1, offset: 30 }, { kind: "turbo", at: 0.6, offset: -40 }] });
  track.route.nodes[6] = { ...track.route.nodes[6], edgeLeft: "wall", edgeRight: "drop", surface: 2 };
  const before = built(track);
  const reversed = reverseRacingRoute(track);
  const after = built(reversed);
  assert.ok(Math.abs(after.length - before.length) < 1e-6);
  assert.ok(worst(moved(before, after, "pickups")) < 0.05, "the pickups are where they were");
  const middle = racingPointAt(before, (before.nodeS[6] + before.nodeS[7]) / 2, 0);
  const was = racingNearest(before, middle.x, middle.y).segment;
  const now = racingNearest(after, middle.x, middle.y).segment;
  assert.equal(after.edgeLeft[now], before.edgeRight[was], "the left is what the right was");
  assert.equal(after.edgeRight[now], before.edgeLeft[was]);
  assert.equal(after.surface[now], before.surface[was], "and the stretch keeps its surface");
  assert.deepEqual(reverseRacingRoute(reversed).route.nodes, anchorRacingTrack(track).route.nodes, "reversing twice is the lap as it was");

  // The stadium's jump, reversed, is a pit before its ramp — which the
  // checks say, rather than the edit pretending otherwise.
  assert.ok(codes(racingTrackChecks(reverseRacingRoute(sampleStadiumCircuit()))).includes("no-ramp"));
});

// -- how it drives ----------------------------------------------------------------

test("a jump's flight is the rig's own flight", () => {
  for (const preset of ["truck", "micro"]) {
    const spec = normalizeRacingTrack({
      flavour: preset === "truck" ? "circuit" : "tabletop",
      car: preset,
      route: { width: 8000, verge: 0, edge: "open", resolution: 100, nodes: [{ x: -20000, y: 0 }, { x: 0, y: -20000 }, { x: 20000, y: 0 }, { x: 0, y: 20000 }] },
      offroad: 0,
      bounds: { x: -30000, y: -30000, w: 60000, h: 60000, beyond: "wall" },
      patches: [{ shape: "rect", x: 20, y: 0, length: 40, width: 400, angle: 0, surface: RACING_RAMP }],
    });
    const route = buildRacingTrack(spec);
    const tune = racingTune(spec.car);
    const h = 1 / 60 / spec.feel.substeps;
    for (const speed of [180, 300, 420]) {
      const car = createRacingCar(-120, 0, 0);
      car.vx = speed;
      let from = null;
      let launch = 0;
      let to = null;
      for (let sub = 0; sub < 20000 && to === null; sub += 1) {
        const report = stepRacingCar(car, tune, route, spec.feel, { throttle: 0, brake: 0, steer: 0, handbrake: false, pace: 1 }, h);
        if (from === null && report.launched > 0) {
          from = car.x;
          launch = report.launched / 0.5;
        } else if (from !== null && report.landed > 0) to = car.x;
      }
      const predicted = racingJumpDistance(spec.feel, tune, launch);
      assert.ok(Math.abs(predicted - (to - from)) < 0.5, `${preset} at ${speed}: flew ${(to - from).toFixed(2)}, predicted ${predicted.toFixed(2)}`);
    }
    const distance = racingJumpDistance(spec.feel, tune, 350);
    assert.ok(Math.abs(racingJumpSpeed(spec.feel, tune, distance) - 350) < 0.5, "the speed for a flight is the inverse");
    assert.equal(racingJumpSpeed(spec.feel, tune, 1e6), null, "and a gap nothing can clear says so");
  }
});

test("a car that meets a ramp at the speed its jump needs clears the hole, and one short of it falls", () => {
  for (const gap of [60, 110, 170]) {
    const track = oval({ patches: [
      { shape: "rect", x: 920, y: 0, length: 40, width: 200, angle: 0, surface: RACING_RAMP },
      { shape: "rect", x: 945 + gap / 2, y: 0, length: gap, width: 200, angle: 0, surface: RACING_HOLE },
    ] });
    const [jump] = racingJumps(track);
    assert.ok(jump.hole && jump.needs > 0);
    for (const share of [0.9, 0.95, 1.01, 1.05]) {
      const race = createRace(track, { cpu: 0, start: { along: 200, speed: jump.needs * share } });
      let launch = 0;
      let fell = false;
      for (let tick = 0; tick < 120; tick += 1) {
        race.step(1 / 60, [neutralRacingInput()]);
        for (const event of race.drainEvents()) {
          if (event.type === "jump" && launch === 0) launch = event.speed / 0.5;
          if (event.type === "fall") fell = true;
        }
      }
      // Coasting to the ramp costs a little speed, so judge by the launch.
      const ratio = launch / jump.needs;
      if (ratio >= 1) assert.equal(fell, false, `gap ${gap}: launched at ${(ratio * 100).toFixed(1)}% of the speed it needs, and fell`);
      if (ratio <= 0.96) assert.equal(fell, true, `gap ${gap}: launched at ${(ratio * 100).toFixed(1)}%, and cleared it`);
    }
  }
});

test("the lap estimate is within 3% of the reference driver's flying lap", () => {
  for (const make of [sampleStadiumCircuit, sampleBreakfastTable]) {
    const race = createRace(make(), { cpu: 0, rules: { countdown: 0, laps: 2 } });
    const laps = [];
    for (let tick = 0; tick < 60 * 90 && laps.length < 2; tick += 1) {
      race.step(1 / 60, [racingDriverInput(race, 0)]);
      for (const event of race.drainEvents()) if (event.type === "lap") laps.push(event.time);
    }
    const numbers = racingTrackNumbers(make());
    assert.ok(Math.abs(numbers.lapTime - laps[1]) / laps[1] < 0.03,
      `estimated ${numbers.lapTime.toFixed(2)} s, drove ${laps[1].toFixed(2)} s`);
    assert.ok(numbers.tightest.radius > 0 && numbers.tightest.speed > 0);
    assert.ok(numbers.jumps.length > 0 && numbers.jumps.every((jump) => jump.clears), "and its jumps can all be made");
  }
});

// -- checks ------------------------------------------------------------------

test("both samples pass every check, driven and not", () => {
  for (const make of [sampleStadiumCircuit, sampleBreakfastTable]) {
    assert.deepEqual(racingTrackChecks(make()), []);
    const run = checkRacingTrack(make());
    assert.equal(run.finished, true);
    assert.equal(run.laps.length, 2);
    assert.deepEqual(run.problems, []);
  }
});

test("the checks find what is wrong with a track, and where", () => {
  const stadium = () => sampleStadiumCircuit();
  const near = (problem, x, y, within = 60) => Math.hypot(problem.x - x, problem.y - y) < within;
  const pit = built(stadium()).patches[1];

  const noRamp = stadium();
  noRamp.patches = noRamp.patches.filter((patch) => patch.surface !== RACING_RAMP);
  const [missing] = racingTrackChecks(noRamp);
  assert.equal(missing.code, "no-ramp");
  assert.equal(missing.severity, "error");
  assert.ok(near(missing, pit.x, pit.y, 80), "at the pit");
  const driven = checkRacingTrack(noRamp, { seconds: 40 });
  assert.equal(driven.finished, false);
  assert.ok(driven.problems.some((problem) => problem.code === "fall" && near(problem, pit.x, pit.y, 80) && problem.count > 1),
    "and driven, cars fall in there, again and again");

  const longPit = stadium();
  longPit.patches = longPit.patches.map((patch) => (patch.surface === RACING_HOLE ? { ...patch, length: 270, at: patch.at + 90 / 4600 } : patch));
  assert.ok(codes(racingTrackChecks(longPit)).includes("short-jump"));

  const walled = stadium();
  walled.pickups[0] = { ...walled.pickups[0], offset: 150 };
  const [unreachable] = racingTrackChecks(walled);
  assert.deepEqual([unreachable.code, unreachable.list, unreachable.index], ["pickup-unreachable", "pickups", 0]);

  const beyond = stadium();
  beyond.patches.push({ shape: "circle", at: 0.5, offset: 400, radius: 30, surface: RACING_ICE });
  const [lost] = racingTrackChecks(beyond);
  assert.deepEqual([lost.code, lost.index], ["patch-unreachable", beyond.patches.length - 1]);

  const oiled = stadium();
  oiled.patches.push({ shape: "circle", at: 0.995, offset: 0, radius: 60, surface: RACING_OIL });
  const grid = racingTrackChecks(oiled);
  assert.deepEqual(grid.map((problem) => [problem.code, problem.list, problem.index]), [["grid", "patches", oiled.patches.length - 1]],
    "oil on the grid, reported once as the oil's fault");
  const [pole] = createRace(stadium(), { players: 1 }).state.cars;
  const coned = stadium();
  coned.props.push({ kind: "cone", x: pole.x, y: pole.y, radius: 8, mass: 0.2 });
  assert.deepEqual(racingTrackChecks(coned).map((problem) => [problem.code, problem.list]), [["grid", "props"]]);

  const offTable = sampleBreakfastTable();
  offTable.route.nodes[5] = { ...offTable.route.nodes[5], y: 1000 };
  const edge = racingTrackChecks(offTable).find((problem) => problem.code === "off-table");
  assert.equal(edge?.severity, "error", "a table's edge is a drop");

  const wide = oval();
  wide.route.width = 1000;
  assert.ok(racingTrackChecks(wide).filter((problem) => problem.code === "fold").length >= 2, "a road wider than its bends folds at both ends");

  const crowded = oval();
  crowded.route.nodes.splice(2, 0, { x: 1003, y: 1 });
  const [close] = racingTrackChecks(crowded);
  assert.deepEqual([close.code, close.list, close.index], ["crowded", "nodes", 2]);

  const blocked = stadium();
  blocked.props.push({ kind: "block", at: 0.15, offset: 0, radius: 70, mass: 0, tall: 100 });
  const wedged = checkRacingTrack(blocked, { seconds: 40 });
  assert.ok(codes(wedged.problems).includes("stuck"), "a block on the line wedges cars");
  assert.equal(wedged.problems[0].code, "unfinished", "and the first thing said is that the track cannot be driven");
});
