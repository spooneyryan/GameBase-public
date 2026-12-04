// The stage: snapshot/restore (B4) and the determinism guard (B5).
//
// B5 lands beside the first simulation code on purpose: a determinism test
// written afterwards says you have a problem; written first, it says which
// commit caused it.

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeGame, neutralInput } from "../runnjump/contract.js";
import { createStage } from "../runnjump/world.js";

const GLYPHS = { ".": 0, "#": 1, "-": 2, "H": 3, "^": 4, "/": 5, "\\": 6, "~": 11, "B": 12, "X": 13 };

/** A level input from ASCII rows, for normalizeGame. */
function levelFromMap(rows, extra = {}) {
  const cols = rows[0].length;
  const cells = [];
  for (const row of rows) for (const glyph of row) cells.push(GLYPHS[glyph] ?? 0);
  return { cols, rows: rows.length, tiles: cells, camera: { viewCols: 10, viewRows: rows.length, mode: "followX" }, ...extra };
}

/** The proving ground: a floor, a pit, a shelf, a ramp, some hostiles. */
function provingGround(extra = {}) {
  return normalizeGame({
    name: "Proving Ground",
    levels: [levelFromMap([
      "....................",
      "....................",
      "......---...........",
      "....................",
      "............/#......",
      "#####..####/##..####",
    ], {
      spawns: [{ x: 24, y: 40 }],
      actors: [
        { id: "w1", defId: "walker", x: 150, y: 60, dir: -1 },
        { id: "w2", defId: "ledge-walker", x: 220, y: 60, dir: 1 },
        { id: "c1", defId: "coin", x: 100, y: 24 },
        { id: "g1", defId: "goal", x: 290, y: 48 },
      ],
      ...extra,
    })],
  });
}

/** A tiny seeded generator FOR THE TEST -- the simulation itself has none. */
function scriptedInputs(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return () => {
    const input = neutralInput();
    input.right = next() < 0.6;
    input.left = !input.right && next() < 0.3;
    input.jump = next() < 0.25;
    input.run = next() < 0.4;
    input.down = next() < 0.1;
    input.fire = next() < 0.15;
    input.action = next() < 0.1;
    return input;
  };
}

function fingerprint(world) {
  return JSON.stringify(world.snapshot());
}

// -- smoke --

test("a stage runs: the player falls, lands, walks and jumps", () => {
  const world = createStage(provingGround(), { players: 1 });
  const player = world.state.players[0];
  for (let i = 0; i < 60; i += 1) world.step(1 / 60, [neutralInput()]);
  assert.equal(player.grounded, true, "landed");
  const landedY = player.y;
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [{ ...neutralInput(), right: true }]);
  assert.ok(player.x > 30, "walked right");
  world.step(1 / 60, [{ ...neutralInput(), jump: true }]);
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [{ ...neutralInput(), jump: true }]);
  assert.ok(player.y < landedY - 8, "airborne");
});

test("two players spawn apart and both simulate", () => {
  const world = createStage(provingGround(), { players: 2 });
  assert.equal(world.state.players.length, 2);
  assert.notEqual(world.state.players[0].x, world.state.players[1].x);
  for (let i = 0; i < 40; i += 1) {
    world.step(1 / 60, [{ ...neutralInput(), right: true }, { ...neutralInput() }]);
  }
  assert.ok(world.state.players[0].x > world.state.players[1].x, "player one walked, player two stood");
});

// -- B4: snapshot / restore --

test("snapshot -> step -> restore -> step matches step, over 100 seeded runs", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const world = createStage(provingGround(), { players: 2 });
    const script = scriptedInputs(seed);
    // Advance into an interesting middle state first.
    for (let i = 0; i < 30; i += 1) world.step(1 / 60, [script(), script()]);

    const saved = world.snapshot();
    const forward = [];
    for (let i = 0; i < 20; i += 1) {
      forward.push([script(), script()]);
      world.step(1 / 60, forward[forward.length - 1]);
    }
    const straight = fingerprint(world);

    world.restore(saved);
    for (const inputs of forward) world.step(1 / 60, inputs);
    const rewound = fingerprint(world);

    assert.equal(rewound, straight, `seed ${seed}`);
  }
});

test("a snapshot is plain data: it survives JSON", () => {
  const world = createStage(provingGround(), { players: 1 });
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [{ ...neutralInput(), right: true }]);
  const snap = JSON.parse(JSON.stringify(world.snapshot()));
  world.restore(snap);
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [neutralInput()]);
  assert.ok(world.state.tick > 0);
});

// -- B5: the determinism guard --

const BANNED = [
  "random", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
  "hypot", "pow", "cbrt", "exp", "expm1", "log", "log2", "log10", "log1p",
  "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
];

test("no banned Math function and no clock is reachable from a step", () => {
  const originals = {};
  for (const name of BANNED) {
    originals[name] = Math[name];
    Math[name] = () => { throw new Error(`the simulation called Math.${name}`); };
  }
  const dateNow = Date.now;
  Date.now = () => { throw new Error("the simulation called Date.now"); };
  try {
    const world = createStage(provingGround(), { players: 2 });
    const script = scriptedInputs(7);
    for (let i = 0; i < 600; i += 1) world.step(1 / 60, [script(), script()]);
    world.restore(world.snapshot());
    // The scripted chaos may clear or fail the stage early -- a frozen stage
    // stops ticking, and that is fine; what matters is that 600 attempted
    // steps never reached a banned function.
    assert.ok(world.state.tick > 0);
    assert.ok(world.state.tick === 600 || world.state.outcome !== null);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});

test("two worlds fed the same inputs agree field for field after 10,000 steps", () => {
  const gameA = provingGround();
  const gameB = provingGround();
  const a = createStage(gameA, { players: 2 });
  const b = createStage(gameB, { players: 2 });
  const scriptA = scriptedInputs(42);
  const scriptB = scriptedInputs(42);
  for (let i = 0; i < 10000; i += 1) {
    a.step(1 / 60, [scriptA(), scriptA()]);
    b.step(1 / 60, [scriptB(), scriptB()]);
  }
  assert.equal(fingerprint(a), fingerprint(b));
  // And not because nothing happened: the run went somewhere.
  assert.ok(a.state.tick === 10000 || a.state.outcome !== null);
});

// -- the camera follows a position, and positions are not whole numbers --
//
// Ryan, after the drawing fixes: "Player still vibrates but only when moving."
// The body had been fixed and the camera had not, so the two were quantised
// differently and the gap between them -- which is exactly where the player
// sits on screen -- oscillated by half a pixel every step.

test("a walking player holds still on screen, because the camera tracks its exact position", () => {
  const game = provingGround();
  const stage = createStage(game, { players: 1 });
  const RIGHT = { ...neutralInput(), right: true };

  // Run until the camera is off its left clamp and genuinely tracking.
  for (let i = 0; i < 120 && stage.state.camera.x <= 0; i += 1) stage.step(1 / 60, [RIGHT]);
  assert.ok(stage.state.camera.x > 0, "the camera is following, not clamped");

  const player = stage.state.players[0];
  const onScreen = new Set();
  for (let i = 0; i < 8; i += 1) {
    stage.step(1 / 60, [RIGHT]);
    if (stage.state.camera.x <= 0) break;
    // Where the body is drawn, relative to where the camera is drawn.
    onScreen.add(+((player.x + player.rx) - stage.state.camera.x).toFixed(6));
  }
  assert.ok(onScreen.size > 0);
  // Before this, these alternated 153.569 / 154.069 -- half a pixel of buzz,
  // 1.5 device pixels at 3x, on the one thing the player is looking at.
  assert.equal(onScreen.size, 1,
    `one screen position while walking, not ${onScreen.size}: ${[...onScreen].join(" ")}`);
});

test("a seeking actor moves in fractions, not whole pixels", () => {
  // seekAxis used to round its target and measure from the actor's whole-pixel
  // position, so every delta was an integer and the mover was never handed a
  // fraction to carry. A sine flyer covering 1.25px a step therefore advanced
  // 1, 1, 2 and stood still for eight steps at each end of its arc.
  const game = normalizeGame({
    name: "Flight",
    levels: [levelFromMap([
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
      "####################",
    ], {
      spawns: [{ x: 24, y: 56 }],
      actors: [{ id: "f1", defId: "flyer", x: 60, y: 40, dir: 1 }],
    })],
  });
  const stage = createStage(game, { players: 1 });
  for (let i = 0; i < 20; i += 1) stage.step(1 / 60, [neutralInput()]);
  const flyer = stage.state.actors.find((a) => a.alive && a.started && a.defId === "flyer");
  assert.ok(flyer, "the flyer is airborne");

  const remainders = new Set();
  const heights = [];
  for (let i = 0; i < 60; i += 1) {
    stage.step(1 / 60, [neutralInput()]);
    remainders.add(+flyer.ry.toFixed(6));
    heights.push(flyer.y + flyer.ry);
  }
  // The mover is carrying a fraction now, which is what makes the arc smooth.
  assert.ok(remainders.size > 2, `the flyer has real sub-pixel motion: ${remainders.size} distinct remainders`);
  // And no step of the arc is a dead stop while the wave is genuinely moving.
  const still = heights.filter((h, i) => i > 0 && h === heights[i - 1]).length;
  assert.ok(still <= 2, `at most a turnaround stands still, not ${still} steps`);
});
