// The collision core, case by case. Every test builds its little level from
// ASCII -- the map IS the fixture -- and drives moveActorX/moveActorY
// directly, because this is the layer everything else stands on and "the
// player felt right" is not a test.

import test from "node:test";
import assert from "node:assert/strict";

import { defaultTileset } from "../runnjump/tiles.js";
import {
  boxTouchesShape,
  collidesAt,
  exactX,
  exactY,
  floorProps,
  hazardDamageIn,
  moveActorX,
  moveActorY,
  moveSolidBy,
  restingOnGround,
  surfaceAtPoint,
  tileDefAt,
} from "../runnjump/move.js";

const GLYPHS = {
  ".": 0, "#": 1, "-": 2, "H": 3, "^": 4, "/": 5, "\\": 6,
  "1": 7, "2": 8, "3": 9, "4": 10, "~": 11, "B": 12, "X": 13,
  "<": 14, ">": 15, "I": 16, "M": 17,
};

/** Build a field from ASCII rows. 16px tiles. */
function field(rows, { walls = "solid", solids = [] } = {}) {
  const cols = rows[0].length;
  const tiles = [];
  for (const row of rows) {
    assert.equal(row.length, cols, "ragged map");
    for (const glyph of row) tiles.push(GLYPHS[glyph] ?? 0);
  }
  return { tileSize: 16, cols, rows: rows.length, tiles, tileset: defaultTileset(16), walls, solids };
}

/** An actor. Positions in px; 12x14 box unless told otherwise. */
function actor(x, y, extra = {}) {
  return {
    x, y, w: 12, h: 14, rx: 0, ry: 0, alive: true,
    grounded: false, dropThrough: 0, solid: false, platform: false, open: false, crushed: false,
    ...extra,
  };
}

// A 10x6 room: floor along the bottom, a wall up the right side.
const ROOM = [
  "..........",
  ".........#",
  ".........#",
  ".........#",
  ".........#",
  "##########",
];

test("walking into a wall stops at its face and reports it", () => {
  const f = field(ROOM);
  const a = actor(100, 66, { grounded: true }); // feet at 80, floor top is 80
  const result = moveActorX(f, a, 60);
  assert.equal(a.x, 132); // wall column starts at 144; 144 - 12 = 132
  assert.equal(result.hitWall, true);
  assert.equal(result.wallDir, 1);
  assert.equal(a.rx, 0); // remainder cleared: no banked push against a wall
});

test("open floor is crossed in full, remainder preserved", () => {
  const f = field(ROOM);
  const a = actor(16, 66, { grounded: true });
  const result = moveActorX(f, a, 20.7);
  assert.equal(a.x, 37); // 20.7 rounds to 21
  assert.ok(Math.abs(a.rx - -0.3) < 1e-12);
  assert.equal(result.hitWall, false);
});

test("the level edge is a wall when walls are solid, air when open", () => {
  const closed = field(ROOM);
  const a = actor(4, 66, { grounded: true });
  moveActorX(closed, a, -20);
  assert.equal(a.x, 0);

  const open = field(ROOM.map((row) => row.replace(/#/g, ".")), { walls: "open" });
  const b = actor(4, 66);
  const result = moveActorX(open, b, -20, { glue: false });
  assert.equal(b.x, -16);
  assert.equal(result.hitWall, false);
});

test("falling lands exactly on a solid top", () => {
  const f = field(ROOM);
  const a = actor(32, 40);
  const result = moveActorY(f, a, 100);
  assert.equal(a.y, 66); // 80 - 14
  assert.equal(result.hitFloor, true);
  assert.equal(a.ry, 0);
});

test("rising into a ceiling reports the cells it hit", () => {
  const f = field([
    "..X#......",
    "..........",
    "##########",
  ]);
  const a = actor(34, 18);
  const result = moveActorY(f, a, -30);
  assert.equal(result.hitCeiling, true);
  assert.equal(a.y, 16);
  // The box spans col 2 only (x 34..45), and col 2 is the breakable.
  assert.deepEqual(result.ceilingCells, [{ col: 2, row: 0 }]);
});

test("corner correction nudges a near-miss head bump around the tile", () => {
  const f = field([
    ".#........",
    "..........",
    "##########",
  ]);
  // The box (x 7..18) overlaps the solid at col 1 (px 16..31) by 3px.
  const a = actor(7, 18);
  const result = moveActorY(f, a, -10, { nudge: 4 });
  assert.equal(result.hitCeiling, false);
  assert.equal(a.x, 4); // shifted left, clear of the tile
  assert.equal(a.y, 8);
});

test("without the nudge the same bump is a ceiling hit", () => {
  const f = field([
    ".#........",
    "..........",
    "##########",
  ]);
  const a = actor(7, 18);
  const result = moveActorY(f, a, -10, { nudge: 0 });
  assert.equal(result.hitCeiling, true);
  assert.equal(a.x, 7);
  assert.equal(a.y, 16); // rose until the tile, no further
});

// -- one-ways and ladder tops --

const SHELF = [
  "..........",
  "..........",
  "...---....",
  "..........",
  "##########",
];

test("a one-way blocks a descent that crosses its top", () => {
  const f = field(SHELF);
  const a = actor(52, 10);
  const result = moveActorY(f, a, 60);
  assert.equal(a.y, 18); // platform top at 32; 32 - 14
  assert.equal(result.hitFloor, true);
});

test("a one-way does not block ascent, and does not catch a body inside it", () => {
  const f = field(SHELF);
  const rising = actor(52, 40);
  const up = moveActorY(f, rising, -30);
  assert.equal(up.hitCeiling, false);
  assert.equal(rising.y, 10);

  // Spawned overlapping the platform row: its top is never crossed, so the
  // descent passes it entirely and lands on the real floor below.
  const inside = actor(52, 26);
  const down = moveActorY(f, inside, 30);
  assert.equal(down.hitFloor, true);
  assert.equal(inside.y, 50); // the floor at 64, not the one-way at 32
});

test("drop-through lets a descent pass a one-way and a ladder top", () => {
  const f = field(SHELF);
  const a = actor(52, 10, { dropThrough: 0.1 });
  const result = moveActorY(f, a, 40);
  assert.equal(a.y, 50);            // through the one-way at 32...
  assert.equal(result.hitFloor, true); // ...to rest exactly on the floor at 64

  const ladder = field([
    "..........",
    "...HHH....",
    "...HHH....",
    "##########",
  ]);
  const b = actor(52, 0);
  const landed = moveActorY(ladder, b, 40);
  assert.equal(b.y, 2); // ladder top at 16
  assert.equal(landed.hitFloor, true);
  const c = actor(52, 0, { dropThrough: 0.1 });
  moveActorY(ladder, c, 30);
  assert.equal(c.y, 30); // straight through the rungs
});

// -- slopes --

test("walking up a 45-degree ramp climbs one pixel per pixel, glued", () => {
  const f = field([
    "..........",
    "......./#.",
    "....../##.",
    "...../###.",
    "##########",
  ]);
  const a = actor(30, 50, { grounded: true }); // feet at 64, on the floor top
  const heights = [];
  for (let step = 0; step < 40; step += 1) {
    moveActorX(f, a, 1);
    heights.push(a.y + a.h);
  }
  // The right sensor leads: the foot line falls (rises on screen) monotonically…
  for (let i = 1; i < heights.length; i += 1) {
    assert.ok(heights[i] <= heights[i - 1], `no sagging at step ${i}`);
    assert.ok(heights[i - 1] - heights[i] <= 1, `no leaps at step ${i}`);
  }
  // …and lands on top of the ramp's backing column.
  assert.equal(a.x, 70);
  const foot = a.y + a.h;
  const expected = surfaceAtPoint(f, a.x + a.w - 2, foot - 2, foot + 2);
  assert.equal(foot, expected);
});

test("walking down the same ramp stays glued -- no launch, no jitter", () => {
  const f = field([
    "..........",
    "......./#.",
    "....../##.",
    "...../###.",
    "##########",
  ]);
  const a = actor(70, 16, { grounded: true });
  // Settle onto the surface first.
  moveActorY(f, a, 60);
  let lastFoot = a.y + a.h;
  for (let step = 0; step < 40; step += 1) {
    moveActorX(f, a, -1);
    const foot = a.y + a.h;
    assert.ok(foot >= lastFoot, `never leaves the ground at step ${step}`);
    assert.ok(foot - lastFoot <= 2, `never drops more than the glue at step ${step}`);
    lastFoot = foot;
  }
  assert.equal(a.y + a.h, 64); // back on the floor
});

test("a half-slope girder rises a pixel every two, the Donkey Kong case", () => {
  // Girder tiles 7 ('1', 16->8) then 8 ('2', 8->0) make a 16px rise over 32px.
  const f = field([
    "..........",
    "..........",
    "....12####",
    "####......",
    "..........",
  ]);
  const a = actor(34, 34, { grounded: true }); // feet at 48 on the '####' floor top
  let lastFoot = a.y + a.h;
  for (let step = 0; step < 52; step += 1) {
    moveActorX(f, a, 1);
    const foot = a.y + a.h;
    assert.ok(lastFoot - foot <= 1, `never climbs more than a pixel at step ${step}`);
    assert.ok(foot <= lastFoot, `never sags at step ${step}`);
    lastFoot = foot;
  }
  // 52px of walking carries the leading sensor onto the solid run: 16px risen.
  assert.equal(a.y + a.h, 32);
});

test("falling onto a slope lands on its surface, mid-tile", () => {
  const f = field([
    "..........",
    "..........",
    "...../#...",
    "##########",
  ]);
  const a = actor(76, 0);
  const result = moveActorY(f, a, 60);
  assert.equal(result.hitFloor, true);
  // The right sensor (x 86) leads on this up-right slope: t = 6/15 of the way
  // in, surface = 32 + round(16 - 6.4) = 42. The highest sensor wins.
  assert.equal(a.y + a.h, 42);
  assert.ok(a.y + a.h > 32 && a.y + a.h < 48, "rested inside the slope tile, not on its row edge");
});

// -- floor properties and shape queries --

test("floorProps reads surface, conveyor and bounce from underfoot", () => {
  const f = field([
    "..........",
    "II>>BB....",
  ]);
  assert.equal(floorProps(f, actor(2, 2, { grounded: true })).surface, "ice");
  assert.equal(floorProps(f, actor(34, 2, { grounded: true })).conveyor, 60);
  assert.equal(floorProps(f, actor(66, 2, { grounded: true })).bounce, 520);
  const nothing = floorProps(f, actor(120, 2));
  assert.equal(nothing.onTiles, false);
});

test("shape and hazard queries see what the box overlaps", () => {
  const f = field([
    "..~~......",
    "..~~..^...",
    "##########",
  ]);
  assert.equal(boxTouchesShape(f, { x: 34, y: 4, w: 12, h: 14 }, "liquid"), true);
  assert.equal(boxTouchesShape(f, { x: 80, y: 4, w: 12, h: 14 }, "liquid"), false);
  assert.equal(hazardDamageIn(f, { x: 98, y: 20, w: 12, h: 12 }), 1);
  assert.equal(hazardDamageIn(f, { x: 2, y: 20, w: 12, h: 12 }), 0);
});

// -- moving solids --

test("a lift carries its rider up and down", () => {
  const f = field([
    "..........",
    "..........",
    "..........",
    "##########",
  ]);
  const lift = actor(32, 32, { w: 32, h: 8, solid: true });
  f.solids = [lift];
  const rider = actor(40, 18, { grounded: true }); // feet at 32, on the lift
  moveSolidBy(f, lift, 0, -10, [rider]);
  assert.equal(lift.y, 22);
  assert.equal(rider.y, 8);
  moveSolidBy(f, lift, 0, 10, [rider]);
  assert.equal(rider.y, 18);
});

test("a moving solid pushes an actor in its way, and walls crush", () => {
  const f = field([
    "..........",
    ".........#",
    ".........#",
    "##########",
  ]);
  const block = actor(80, 16, { w: 32, h: 32, solid: true });
  f.solids = [block];
  const bystander = actor(116, 34);
  moveSolidBy(f, block, 8, 0, [bystander]);
  assert.equal(block.x, 88);
  // Contact begins 4px into the move (the block's face starts 4px away).
  assert.equal(bystander.x, 120);
  assert.equal(bystander.crushed, false);

  moveSolidBy(f, block, 24, 0, [bystander]);
  assert.equal(bystander.crushed, true);
  // The wall held: the bystander stopped at its face rather than tunnelling.
  assert.equal(bystander.x, 132);
});

test("a platform actor is one-way: lands from above, passes from below, carries", () => {
  const f = field([
    "..........",
    "..........",
    "..........",
    "##########",
  ]);
  const platform = actor(32, 24, { w: 32, h: 6, platform: true });
  f.solids = [platform];

  const lander = actor(40, 0);
  const down = moveActorY(f, lander, 40);
  assert.equal(down.hitFloor, true);
  assert.equal(lander.y, 10); // 24 - 14

  const riser = actor(40, 34);
  const up = moveActorY(f, riser, -30);
  assert.equal(up.hitCeiling, false);
  assert.equal(riser.y, 4);

  moveSolidBy(f, platform, 6, 4, [lander]);
  assert.equal(lander.x, 46);
  assert.equal(lander.y, 14);
});

test("an actor a crusher has swallowed can still leave -- the unstick rule", () => {
  const f = field([
    "..........",
    "..........",
    "##########",
  ]);
  const crusher = actor(30, 10, { w: 32, h: 20, solid: true });
  f.solids = [crusher];
  const trapped = actor(40, 12); // embedded inside the crusher
  assert.equal(collidesAt(f, trapped, trapped.x + 1, trapped.y), false, "the overlapped solid is ignored");
  const result = moveActorX(f, trapped, 40, { glue: false });
  assert.equal(result.hitWall, false);
  assert.equal(trapped.x, 80);
  // And once separated, the solid blocks again.
  assert.equal(collidesAt(f, trapped, 50, trapped.y), true);
});

test("tileDefAt answers air above, edge at the sides, air below", () => {
  const f = field(ROOM);
  assert.equal(tileDefAt(f, 2, -1).shape, "empty");
  assert.equal(tileDefAt(f, -1, 2).shape, "solid");
  assert.equal(tileDefAt(f, 2, 99).shape, "empty");
});

// -- the position convention: what is true of x, and what is only true of x+rx --

test("x is a whole pixel, and stalls when a body moves slower than one a step", () => {
  // The exact case that made every walker in the sample games visibly stutter.
  // 40px/s over a 60Hz step is 0.667px, so two steps in three advance x by one
  // pixel and the third advances it by none.
  // Eight tiles of run: at 4 the walker reaches the level's right wall part
  // way through, which zeroes its remainder and hides the very thing under
  // test behind a perfectly correct wall stop.
  const world = field(["........", "########"]);
  const walker = actor(48, 2);
  const seen = [];
  for (let step = 0; step < 9; step += 1) {
    moveActorX(world, walker, 40 / 60, { glue: false });
    seen.push(walker.x);
  }
  assert.deepEqual(seen, [49, 49, 50, 51, 51, 52, 53, 53, 54]);

  // Held pixels are not a bug to fix here -- integer boxes are what makes the
  // collision deterministic and tunnel-proof. They are a reason not to draw
  // from `x`.
  const heldSteps = seen.filter((x, index) => index > 0 && x === seen[index - 1]).length;
  assert.equal(heldSteps, 3, "three of nine steps show no movement at all");
});

test("exactX advances evenly across those same steps", () => {
  const world = field(["........", "########"]);
  const walker = actor(48, 2);
  const seen = [];
  for (let step = 0; step < 9; step += 1) {
    moveActorX(world, walker, 40 / 60, { glue: false });
    seen.push(exactX(world, walker));
  }
  // Every step moves, and every step moves the same distance -- which is what
  // a renderer needs and what `x` alone cannot give it.
  for (let index = 1; index < seen.length; index += 1) {
    const delta = seen[index] - seen[index - 1];
    assert.ok(Math.abs(delta - 40 / 60) < 1e-9, `step ${index} moved ${delta}`);
  }
  // And it never wanders from the collision box by as much as a pixel.
  assert.ok(Math.abs(exactX(world, walker) - walker.x) < 1, "the drawn body still is the box");
});

test("exactY reads the vertical remainder, and both tolerate a body without one", () => {
  const world = field(["....", "....", "####"]);
  const faller = actor(20, 0);
  moveActorY(world, faller, 0.4, {});
  assert.equal(faller.y, 0, "less than half a pixel: the box has not moved");
  assert.ok(Math.abs(exactY(world, faller) - 0.4) < 1e-9, "but it is four tenths lower");

  // Things with no remainder are returned untouched, and never probed.
  assert.equal(exactX(world, { x: 12.5, y: 0, w: 4, h: 4 }), 12.5);
  assert.equal(exactY(world, { y: -3.25, x: 0, w: 4, h: 4 }), -3.25);
});

// -- and the other half: a remainder that is never going to be spent --
//
// Ryan, on the first version of exactX/exactY: "all the moving characters look
// like they're vibrating, even when not moving". They were. A grounded body
// has gravity added every step and taken away by the floor every step, so its
// ry cycles 0.389, 0, 0.389, 0 while it stands perfectly still. That is not a
// position, it is arithmetic in flight, and drawing it is a buzz.

test("a resting body's vertical remainder cycles, and exactY refuses to draw it", () => {
  const world = field(["........", "........", "########"]);
  const stander = actor(20, 18, { grounded: true });
  const gravity = 900;
  let vy = 0;
  const remainders = [];
  const drawn = [];
  for (let step = 0; step < 8; step += 1) {
    vy += gravity / 60;
    const hit = moveActorY(world, stander, (vy / 60), {});
    if (hit.hitGround) vy = 0;
    stander.grounded = restingOnGround(world, stander);
    remainders.push(+stander.ry.toFixed(3));
    drawn.push(exactY(world, stander));
  }
  // The remainder really does move, every step, forever.
  assert.ok(new Set(remainders).size > 1, `ry cycles: ${remainders.join(" ")}`);
  // And the body really is standing still.
  assert.equal(new Set(drawn).size, 1, `drawn at one place: ${drawn.join(" ")}`);
  assert.equal(drawn[0], stander.y, "which is its whole-pixel position");
});

test("a body walking into a wall does not shimmer against it", () => {
  const world = field(["........", "########"]);
  const walker = actor(0, 2);
  const drawn = new Set();
  for (let step = 0; step < 8; step += 1) {
    moveActorX(world, walker, -1.5, { glue: false });   // hard into the left wall
    drawn.add(exactX(world, walker));
  }
  assert.equal(walker.x, 0, "pinned to the wall");
  assert.deepEqual([...drawn], [0], "and drawn there every step, not oscillating");
});

test("but a remainder with somewhere to go is still drawn", () => {
  // The guard must not swallow the case the whole thing exists for.
  const world = field(["........", "########"]);
  const walker = actor(48, 2);
  moveActorX(world, walker, 40 / 60, { glue: false });
  assert.notEqual(exactX(world, walker), walker.x, "open ground: the fraction counts");

  // Falling, with the floor further away than the probe reaches.
  const faller = actor(20, 0);
  moveActorY(world, faller, 0.4, {});
  assert.notEqual(exactY(world, faller), faller.y, "mid-air: the fraction counts");
});
