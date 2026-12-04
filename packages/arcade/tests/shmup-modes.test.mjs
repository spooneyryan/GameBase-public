// The three level modes, and the promises that keep them honest.
//
// The design bet is that an item's x is always "distance along the level" and
// its y "position across it", whatever the mode. These tests hold the world to
// that: horizontal must be bit-identical to what it was before modes existed,
// vertical must be the same simulation over swapped spans, and the arena must
// treat the camera as a clock that shifts nothing.

import assert from "node:assert/strict";
import test from "node:test";

import {
  LEVEL_MODES,
  LEVEL_VERSION,
  VIEW_H,
  VIEW_W,
  createWorld,
  defineLevelFormat,
  emptyLevel,
  idleInput,
  makeItem,
  normalizeLevel,
  normalizeWorldInput,
  viewSpans,
} from "../shmup/index.js";

const STEP = 1 / 120;

function level(mode, items = [], extra = {}) {
  return normalizeLevel({ ...emptyLevel("Mode test"), mode, length: 3200, items, ...extra });
}

function run(world, steps, makeInput = () => idleInput()) {
  for (let index = 0; index < steps; index += 1) world.step(STEP, makeInput());
}

// -- contract --

test("mode defaults to horizontal and refuses junk", () => {
  assert.equal(normalizeLevel({}).mode, "horizontal");
  assert.equal(normalizeLevel({ mode: "vertical" }).mode, "vertical");
  assert.equal(normalizeLevel({ mode: "arena" }).mode, "arena");
  assert.equal(normalizeLevel({ mode: "diagonal" }).mode, "horizontal");
  assert.deepEqual([...LEVEL_MODES], ["horizontal", "vertical", "arena"]);
});

test("a v3 document parses as horizontal; the envelope refuses what is newer", () => {
  const format = defineLevelFormat({ format: "mode-test" });
  const parsed = format.parse({ version: 3, name: "Old", length: 3200, items: [] });
  assert.equal(parsed.mode, "horizontal", "pre-mode saves keep playing exactly as they did");
  assert.equal(parsed.version, LEVEL_VERSION);
  assert.throws(() => format.parse({ version: LEVEL_VERSION + 1, name: "New", items: [] }), /newer version/);
});

test("viewSpans swaps for vertical and only vertical", () => {
  assert.deepEqual(viewSpans("horizontal"), { along: VIEW_W, cross: VIEW_H });
  assert.deepEqual(viewSpans("arena"), { along: VIEW_W, cross: VIEW_H });
  assert.deepEqual(viewSpans("vertical"), { along: VIEW_H, cross: VIEW_H }, "the 640 square, sized to what the editor strip can author");
});

// -- horizontal is unchanged --

test("a horizontal world still fires +along and spawns at the old centre", () => {
  const world = createWorld(level("horizontal", [makeItem("scout", 2000, 300)]));
  assert.equal(world.state.player.y, VIEW_H / 2);
  run(world, 3, () => ({ ...idleInput(), fire: true }));
  assert.ok(world.state.bullets.length > 0);
  for (const bullet of world.state.bullets) {
    assert.ok(bullet.vx > 0, "player bullets travel +along");
    assert.ok(Math.abs(bullet.vy) < 1e-9, "single-shot spread stays on axis");
  }
});

// -- vertical --

test("a vertical world runs the same simulation over the 640 square", () => {
  const world = createWorld(level("vertical", [makeItem("scout", 1500, 400)]));
  const spans = viewSpans("vertical");
  assert.equal(world.state.player.y, spans.cross / 2, "the ship starts mid-square");

  // The cross clamp is the square's: the default bottom limit is 7% of the
  // cross span, so the ship reaches 595.2 of the 640 and no further.
  const wide = { ...idleInput(), dy: 1 };
  run(world, 120 * 8, () => wide);
  assert.equal(world.state.player.y, spans.cross * 93 / 100, "cross movement fills the square");

  // Activation reads the 640 window: a scout at x=1500 is beyond clock+900
  // at t=0 and inside it before the clock reaches 700.
  const fresh = createWorld(level("vertical", [makeItem("scout", 1500, 400)]));
  const scout = fresh.state.enemies[0];
  fresh.step(STEP, idleInput());
  assert.equal(scout.active, false, "not yet: 1500 > 0 + 640 + 260");
  while (fresh.state.camera < 700 && !fresh.state.outcome) fresh.step(STEP, idleInput());
  assert.equal(scout.active, true, "in the window once the clock passes 600");
});

test("vertical victory arrives at length minus the 640 window", () => {
  const world = createWorld(level("vertical", [], { length: 1600 }));
  run(world, Math.ceil((1600 - VIEW_H) / 165 / STEP) + 5);
  assert.equal(world.state.outcome, "victory");
});

// -- arena --

test("the arena camera is a clock: positions do not shift with it", () => {
  const world = createWorld(level("arena", [makeItem("scout", 400, 100)]));
  run(world, 120 * 2, () => ({ ...idleInput(), fire: true }));
  assert.ok(world.state.camera > 300, "the clock advances");
  // Player bullets were fired from the ship's true position, unshifted.
  const bullet = world.state.bullets.at(-1);
  assert.ok(bullet && bullet.x < VIEW_W + 80, "bullet coordinates stay in arena space");
});

test("arena enemies spawn on the perimeter and home toward the player", () => {
  const world = createWorld(level("arena", [makeItem("scout", 200, 100)]));
  const scout = world.state.enemies[0];
  while (!scout.active && !world.state.outcome) world.step(STEP, idleInput());
  const outside = scout.x < 0 || scout.x > VIEW_W || scout.y < 0 || scout.y > VIEW_H;
  assert.ok(outside, `spawns beyond the bounds (got ${Math.round(scout.x)},${Math.round(scout.y)})`);

  const player = world.state.player;
  const before = Math.hypot(player.x - scout.x, player.y - scout.y);
  run(world, 120 * 2);
  const after = Math.hypot(player.x - scout.x, player.y - scout.y);
  assert.ok(after < before - 50, `homes in (${Math.round(before)} -> ${Math.round(after)})`);
});

test("arena pickups land inside the bounds where the ship can reach them", () => {
  const world = createWorld(level("arena", [makeItem("overdrive", 100, 500)]));
  const pickup = world.state.enemies[0];
  while (!pickup.active && !world.state.outcome) world.step(STEP, idleInput());
  assert.ok(pickup.x > 52 && pickup.x < VIEW_W - 52, `x ${Math.round(pickup.x)} is reachable`);
  assert.ok(pickup.y > 45 && pickup.y < VIEW_H - 45, `y ${Math.round(pickup.y)} is reachable`);
});

test("arena guns fire along the held aim, and keep it when released", () => {
  const world = createWorld(level("arena", []));
  const aimedUp = { ...idleInput(), fire: true, aim: { x: 0, y: -1 } };
  run(world, 3, () => aimedUp);
  const up = world.state.bullets.at(-1);
  assert.ok(up.vy < 0 && Math.abs(up.vx) < 1e-9, "fires along -cross when aimed there");

  // Release the stick: the guns keep pointing where they were.
  run(world, 3, () => ({ ...idleInput(), fire: true }));
  const held = world.state.bullets.at(-1);
  assert.ok(held.vy < 0 && Math.abs(held.vx) < 1e-9, "released aim holds its direction");
});

test("scroll modes ignore aim entirely", () => {
  const world = createWorld(level("horizontal", []));
  run(world, 3, () => ({ ...idleInput(), fire: true, aim: { x: 0, y: 1 } }));
  const bullet = world.state.bullets.at(-1);
  assert.ok(bullet.vx > 0 && Math.abs(bullet.vy) < 1e-9, "aim has no say outside the arena");
});

test("the arena run ends when the clock runs the length down", () => {
  const world = createWorld(level("arena", [], { length: 1600 }));
  run(world, Math.ceil((1600 - VIEW_W) / 165 / STEP) + 5);
  assert.equal(world.state.outcome, "victory");
});

test("normalizeWorldInput clamps the pointer to the spans it is given", () => {
  const wild = { ...idleInput(), satellitePointer: { x: 5000, y: 5000, active: true } };
  const horizontal = normalizeWorldInput(wild);
  assert.deepEqual({ x: horizontal.satellitePointer.x, y: horizontal.satellitePointer.y }, { x: VIEW_W, y: VIEW_H });
  const vertical = normalizeWorldInput(wild, viewSpans("vertical"));
  assert.deepEqual({ x: vertical.satellitePointer.x, y: vertical.satellitePointer.y }, { x: VIEW_H, y: VIEW_H });
});
