// The player, ability by ability. The standard throughout: every feature
// test has a twin with the feature switched off, because "the code path
// exists" and "the flag is wired" are different claims and only the pair
// proves the second.

import test from "node:test";
import assert from "node:assert/strict";

import { FEEL_PRESETS, normalizeGame, neutralInput } from "../runnjump/contract.js";
import { wrapDegrees } from "../runnjump/player.js";
import { createStage } from "../runnjump/world.js";
import { createStageRecorder, replayStage } from "../runnjump/replay.js";
import { resolveStick } from "../core/stick.js";

const GLYPHS = { ".": 0, "#": 1, "-": 2, "H": 3, "^": 4, "/": 5, "~": 11, "B": 12, "X": 13 };

function levelFromMap(rows, extra = {}) {
  const cols = rows[0].length;
  const cells = [];
  for (const row of rows) for (const glyph of row) cells.push(GLYPHS[glyph] ?? 0);
  return {
    cols, rows: rows.length, tiles: cells,
    camera: { viewCols: Math.min(cols, 20), viewRows: rows.length, mode: "fixed" },
    walls: "solid",
    ...extra,
  };
}

/** One flat floor, spawn on it. Feel/abilities laid over the defaults. */
function flatGame({ feel = {}, abilities = {}, health = {}, weapon = {}, satellite = {}, actors, placed } = {}) {
  return normalizeGame({
    levels: [levelFromMap([
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
      "####################",
    ], { spawns: [{ x: 32, y: 76 }], actors: placed ?? [] })],
    player: { feel, abilities, health, weapon, satellite },
    actors,
  });
}

const HOLD = (extra = {}) => ({ ...neutralInput(), ...extra });

/** Radians in a degree, for tests that think in degrees like the satellite does. */
const DEG = 180 / Math.PI;

function settle(world, frames = 30) {
  for (let i = 0; i < frames; i += 1) world.step(1 / 60, [HOLD()]);
}

// -- C1: locomotion, jump arithmetic, presets --

test("jump apex matches the numbers in the fields", () => {
  const world = createStage(flatGame(), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const feel = world.game.player.feel;
  const startY = player.y;
  let apex = startY;
  world.step(1 / 60, [HOLD({ jump: true })]);
  for (let i = 0; i < 80; i += 1) {
    world.step(1 / 60, [HOLD({ jump: true })]);
    apex = Math.min(apex, player.y);
    if (player.grounded) break;
  }
  const risen = startY - apex;
  // v^2 / 2g, holding jump the whole way up. Discrete integration overshoots
  // the continuous formula by up to one frame's velocity.
  const ideal = (feel.jumpSpeed * feel.jumpSpeed) / (2 * feel.gravityWhileHolding);
  assert.ok(Math.abs(risen - ideal) <= feel.jumpSpeed / 60 + 2,
    `rose ${risen}px against an ideal ${ideal.toFixed(1)}px`);
});

test("the presets differ measurably under the same input", () => {
  const apexOf = (preset) => {
    const world = createStage(flatGame({ feel: { preset } }), { players: 1 });
    const player = world.state.players[0];
    settle(world);
    let apex = player.y;
    for (let i = 0; i < 100; i += 1) {
      world.step(1 / 60, [HOLD({ jump: true, right: true, run: true })]);
      apex = Math.min(apex, player.y);
    }
    return player.y - apex;
  };
  const classic = apexOf("classic");
  const floaty = apexOf("floaty");
  const heavy = apexOf("heavy");
  assert.ok(floaty > classic, `floaty (${floaty}) jumps higher than classic (${classic})`);
  assert.ok(heavy !== classic, "heavy is not classic");
  for (const name of Object.keys(FEEL_PRESETS)) assert.ok(apexOf(name) > 8, `${name} can jump at all`);
});

test("run is faster than walk, and off means walk speed", () => {
  const speedAfter = (abilities) => {
    const world = createStage(flatGame({ abilities }), { players: 1 });
    settle(world);
    for (let i = 0; i < 60; i += 1) world.step(1 / 60, [HOLD({ right: true, run: true })]);
    return world.state.players[0].vx;
  };
  const withRun = speedAfter({ run: true });
  const without = speedAfter({ run: false });
  assert.equal(withRun, FEEL_PRESETS.classic.runSpeed);
  assert.equal(without, FEEL_PRESETS.classic.walkSpeed);
});

// -- C2: the four that make it feel right, each provably wired --

const LEDGE = [
  "....................",
  "....................",
  "....................",
  "#####...............",
  "#####...............",
  "#####...........####",
  "####################",
];

test("coyote time: a jump just after the ledge still takes", () => {
  const run = (coyoteTime) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap(LEDGE, { spawns: [{ x: 8, y: 28 }] })],
      player: { feel: { coyoteTime } },
    }), { players: 1 });
    const player = world.state.players[0];
    settle(world, 20);
    assert.equal(player.grounded, true);
    // Walk off the edge, then press jump three frames after leaving it.
    while (player.grounded) world.step(1 / 60, [HOLD({ right: true, run: true })]);
    world.step(1 / 60, [HOLD()]);
    world.step(1 / 60, [HOLD()]);
    world.step(1 / 60, [HOLD({ jump: true })]);
    return player.vy < 0;
  };
  assert.equal(run(0.08), true, "with coyote time the late jump takes");
  assert.equal(run(0), false, "without it the same jump is lost");
});

test("jump buffer: a press just before landing fires on the ground frame", () => {
  const run = (jumpBuffer) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap([
        "....................",
        "....................",
        "....................",
        "....................",
        "....................",
        "....................",
        "####################",
      ], { spawns: [{ x: 32, y: 8 }] })],
      player: { feel: { jumpBuffer } },
    }), { players: 1 });
    const player = world.state.players[0];
    // Fall from the top; press jump once, ~5 frames before touchdown.
    let pressed = false;
    for (let i = 0; i < 120 && !player.grounded; i += 1) {
      const press = !pressed && player.y > 46;
      if (press) pressed = true;
      world.step(1 / 60, [HOLD({ jump: press })]);
    }
    assert.equal(pressed, true, "the press happened mid-air");
    world.step(1 / 60, [HOLD()]);
    return player.vy < 0;
  };
  assert.equal(run(0.12), true, "buffered press fires on landing");
  assert.equal(run(0), false, "no buffer, no jump");
});

test("variable height: tapping jumps lower than holding", () => {
  const apexOf = (holdFrames) => {
    const world = createStage(flatGame(), { players: 1 });
    const player = world.state.players[0];
    settle(world);
    let apex = player.y;
    for (let i = 0; i < 90; i += 1) {
      world.step(1 / 60, [HOLD({ jump: i < holdFrames })]);
      apex = Math.min(apex, player.y);
      if (i > 5 && player.grounded) break;
    }
    return world.state.players[0].y - apex;
  };
  const tap = apexOf(3);
  const hold = apexOf(60);
  assert.ok(hold > tap * 1.5, `held ${hold}px vs tapped ${tap}px`);
});

test("the head-bump nudge slips a near-miss jump around a corner", () => {
  const rows = [
    "....................",
    "..##.###............",
    "....................",
    "....................",
    "####################",
  ];
  const run = (headBumpNudge) => {
    // The gap is col 4 (x 64..79). Spawn so the hitbox overlaps its edge by 3px.
    const world = createStage(normalizeGame({
      levels: [levelFromMap(rows, { spawns: [{ x: 61, y: 44 }] })],
      player: { feel: { headBumpNudge } },
    }), { players: 1 });
    const player = world.state.players[0];
    settle(world, 10);
    for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD({ jump: true })]);
    return player.y + player.h <= 16 * 2; // made it into or past the gap row
  };
  assert.equal(run(4), true, "nudged through");
  assert.equal(run(0), false, "square hit without it");
});

// -- C3: abilities, each inert when off --

test("ladders: climbable with the ability, scenery without", () => {
  const rows = [
    "....................",
    "....H...............",
    "....H...............",
    "....H...............",
    "####################",
  ];
  const run = (climb) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap(rows, { spawns: [{ x: 66, y: 44 }] })],
      player: { abilities: { climb } },
    }), { players: 1 });
    const player = world.state.players[0];
    settle(world, 15);
    const before = player.y;
    for (let i = 0; i < 40; i += 1) world.step(1 / 60, [HOLD({ up: true })]);
    return before - player.y;
  };
  assert.ok(run(true) > 20, "climbed");
  assert.equal(run(false), 0, "the ladder is scenery");
});

test("swimming: strokes hold you up; without the ability water is air", () => {
  const rows = [
    "....................",
    "....~~~~~~~~........",
    "....~~~~~~~~........",
    "....~~~~~~~~........",
    "....~~~~~~~~........",
    "####################",
  ];
  const run = (swim) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap(rows, { spawns: [{ x: 100, y: 20 }] })],
      player: { abilities: { swim } },
    }), { players: 1 });
    const player = world.state.players[0];
    let maxFallSpeed = 0;
    for (let i = 0; i < 40 && !player.grounded; i += 1) {
      world.step(1 / 60, [HOLD()]);
      maxFallSpeed = Math.max(maxFallSpeed, player.vy);
    }
    return { maxFallSpeed, world, player };
  };
  const swimmer = run(true);
  assert.ok(swimmer.maxFallSpeed <= FEEL_PRESETS.classic.swimMaxFall + 1, "sinks at swim speed");
  const stone = run(false);
  assert.ok(stone.maxFallSpeed > FEEL_PRESETS.classic.swimMaxFall * 1.8, "water is air without the ability");
  // And a stroke lifts: press jump mid-water.
  swimmer.player.grounded = false;
  swimmer.world.step(1 / 60, [HOLD({ jump: true })]);
  assert.ok(swimmer.player.vy < 0, "the stroke pushed upward");
});

test("wall slide caps the fall; wall jump pushes away; both off by default", () => {
  const rows = [
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "####################",
  ];
  const run = (abilities) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap(rows, { spawns: [{ x: 148, y: 8 }] })],
      player: { abilities },
    }), { players: 1 });
    const player = world.state.players[0];
    // Hold right, into the wall, while falling beside it.
    let maxFallSpeed = 0;
    for (let i = 0; i < 30; i += 1) {
      world.step(1 / 60, [HOLD({ right: true })]);
      maxFallSpeed = Math.max(maxFallSpeed, player.vy);
      if (player.grounded) break;
    }
    return { maxFallSpeed, player, world };
  };
  const sliding = run({ wallSlide: true, wallJump: true });
  assert.ok(sliding.maxFallSpeed <= FEEL_PRESETS.classic.wallSlideSpeed + 1, "capped at slide speed");
  const plain = run({});
  assert.ok(plain.maxFallSpeed > FEEL_PRESETS.classic.wallSlideSpeed * 2, "uncapped without the ability");

  // The wall jump, mid-slide: velocity flips away from the wall.
  const world = createStage(normalizeGame({
    levels: [levelFromMap(rows, { spawns: [{ x: 148, y: 8 }] })],
    player: { abilities: { wallSlide: true, wallJump: true } },
  }), { players: 1 });
  const player = world.state.players[0];
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ right: true })]);
  world.step(1 / 60, [HOLD({ right: true, jump: true })]);
  assert.ok(player.vx < 0, "kicked away from the wall");
  assert.ok(player.vy < 0, "and upward");
});

test("dash: a burst with gravity suspended; nothing without the ability", () => {
  const run = (dash) => {
    const world = createStage(flatGame({ abilities: { dash } }), { players: 1 });
    const player = world.state.players[0];
    settle(world);
    world.step(1 / 60, [HOLD({ action: true })]);
    return player.vx;
  };
  assert.equal(run(true), FEEL_PRESETS.classic.dashSpeed);
  assert.equal(run(false), 0);
});

test("ducking shrinks the box and a low ceiling keeps it shrunk", () => {
  // The shelf leaves a 16px crawlspace over the floor: the 12px duck box
  // fits, the 20px standing box does not.
  const rows = [
    "....................",
    "....................",
    "....................",
    "....................",
    "......#######.......",
    "....................",
    "####################",
  ];
  const world = createStage(normalizeGame({
    levels: [levelFromMap(rows, { spawns: [{ x: 260, y: 60 }] })],
    player: { abilities: { duck: true } },
  }), { players: 1 });
  const player = world.state.players[0];
  settle(world, 30);
  assert.equal(player.grounded, true);
  const standH = player.h;
  world.step(1 / 60, [HOLD({ down: true })]);
  assert.ok(player.h < standH, "ducked");
  const duckH = player.h;
  // Crawl left into the crawlspace. Crawling is deliberately slow.
  for (let i = 0; i < 160; i += 1) world.step(1 / 60, [HOLD({ down: true, left: true })]);
  assert.ok(player.x < 200 && player.x > 100, "made it under the shelf, x " + player.x);
  // Release down under the ceiling: must stay small, and never overlap.
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(player.h, duckH, "held down by the ceiling");
  assert.equal(world.collides(player), false);
  // Crawl out to the left and stand.
  for (let i = 0; i < 220; i += 1) world.step(1 / 60, [HOLD({ down: true, left: true })]);
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(player.h, standH, "stood back up in the open");
});

// -- C4: health models --

test("power states: three hits to die, the middle one shrinks", () => {
  const world = createStage(flatGame({ health: { model: "power", max: 3 } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  player.power = 2; // armed, via a pickup in real play
  const tallH = player.h;

  const hit = () => {
    player.invuln = 0;
    world.state.actors.length = 0;
    const walker = world.spawnActor("walker", player.x, player.y, 1);
    walker.active = true; walker.started = true;
    world.step(1 / 60, [HOLD()]);
  };
  hit();
  assert.equal(player.power, 1);
  assert.equal(player.h, tallH, "armed to big keeps the box");
  hit();
  assert.equal(player.power, 0);
  assert.ok(player.h < tallH, "big to small shrinks");
  hit();
  assert.equal(player.alive, false, "the third is the end");
});

test("hit points: damage subtracts; invulnerability actually protects", () => {
  const world = createStage(flatGame({ health: { model: "hits", max: 3, invulnTime: 1 } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const walker = world.spawnActor("walker", player.x, player.y, 1);
  walker.active = true; walker.started = true;
  world.step(1 / 60, [HOLD()]);
  assert.equal(player.hp, 2);
  // Still overlapping, still invulnerable: no further damage this second.
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(player.hp, 2);
});

test("one hit is one hit", () => {
  const world = createStage(flatGame({ health: { model: "oneHit" } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const walker = world.spawnActor("walker", player.x, player.y, 1);
  walker.active = true; walker.started = true;
  world.step(1 / 60, [HOLD()]);
  assert.equal(player.alive, false);
});

test("a death spends a life and respawns at the spawn with mercy frames", () => {
  const world = createStage(flatGame({ health: { model: "oneHit" } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const livesBefore = world.state.lives;
  const walker = world.spawnActor("walker", player.x, player.y, 1);
  walker.active = true; walker.started = true;
  world.step(1 / 60, [HOLD()]);
  assert.equal(player.alive, false);
  for (let i = 0; i < 120; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(player.alive, true, "respawned");
  assert.equal(world.state.lives, livesBefore - 1);
  assert.ok(player.invuln > 0, "mercy frames");
});

// -- C5: stomp, shoot, carry, throw --

test("a stomp kills the walker, bounces the player, scores", () => {
  const game = flatGame({ placed: [{ id: "w", defId: "walker", x: 96, y: 82, dir: -1 }] });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  // Drop the player right above the walker.
  player.x = 96; player.y = 40;
  let stomped = false;
  for (let i = 0; i < 60; i += 1) {
    world.step(1 / 60, [HOLD()]);
    if (world.state.actors.every((actor) => actor.defId !== "walker")) { stomped = true; break; }
  }
  assert.equal(stomped, true, "the walker died");
  assert.ok(player.vy < 0, "the player bounced");
  assert.equal(world.state.score, 100);
});

test("shooting spawns a projectile that kills and breaks on walls", () => {
  const game = flatGame({
    abilities: { shoot: true },
    placed: [{ id: "w", defId: "walker", x: 160, y: 82, dir: -1 }],
  });
  const world = createStage(game, { players: 1 });
  settle(world);
  world.step(1 / 60, [HOLD({ fire: true })]);
  assert.ok(world.state.actors.some((actor) => actor.kind === "projectile"), "shot exists");
  let survived = true;
  for (let i = 0; i < 90; i += 1) {
    world.step(1 / 60, [HOLD()]);
    if (!world.state.actors.some((actor) => actor.defId === "walker")) { survived = false; break; }
  }
  assert.equal(survived, false, "the walker fell to the shot");
  // And without the ability, fire is inert.
  const unarmed = createStage(flatGame({ abilities: { shoot: false } }), { players: 1 });
  settle(unarmed);
  unarmed.step(1 / 60, [HOLD({ fire: true })]);
  assert.equal(unarmed.state.actors.some((actor) => actor.kind === "projectile"), false);
});

test("a projectile with gravity arcs and grounds", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { projectileGravity: 900, ttl: 4 } });
  const world = createStage(game, { players: 1 });
  settle(world);
  world.step(1 / 60, [HOLD({ fire: true })]);
  const shot = world.state.actors.find((actor) => actor.kind === "projectile");
  assert.ok(shot);
  const startY = shot.y;
  let sawRise = false;
  for (let i = 0; i < 30 && shot.alive; i += 1) {
    world.step(1 / 60, [HOLD()]);
    if (shot.y < startY) sawRise = true;
  }
  assert.ok(sawRise, "arced upward first");
  for (let i = 0; i < 120 && shot.alive; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(shot.alive, false, "came down and broke");
});

test("carry and throw: grab with action, release throws, the missile kills", () => {
  const game = flatGame({
    abilities: { carry: true },
    actors: [{
      id: "crate", name: "Crate", kind: "enemy", hitbox: { w: 12, h: 12 },
      touchDamage: 0, stompable: false, carryable: true, projectileWhenMoving: true,
      behaviors: [{ type: "still" }],
    }],
    placed: [
      { id: "c", defId: "crate", x: 52, y: 84, dir: 1 },
      { id: "w", defId: "walker", x: 200, y: 82, dir: -1 },
    ],
  });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);
  // Walk to the crate and grab it.
  for (let i = 0; i < 30 && player.carrying === 0; i += 1) {
    world.step(1 / 60, [HOLD({ right: true, action: true })]);
  }
  assert.ok(player.carrying !== 0, "grabbed");
  const crate = world.state.actors.find((actor) => actor.defId === "crate");
  assert.equal(crate.carriedBy, player.id);
  world.step(1 / 60, [HOLD({ right: true, action: true })]);
  assert.equal(crate.y, player.y - crate.h, "rides overhead");
  // Release: the throw sails right and takes the walker with it.
  world.step(1 / 60, [HOLD({ right: true })]);
  assert.equal(player.carrying, 0);
  assert.ok(crate.vx > 0 && crate.vy < 0, "thrown on an arc");
  let walkerAlive = true;
  for (let i = 0; i < 90; i += 1) {
    world.step(1 / 60, [HOLD()]);
    walkerAlive = world.state.actors.some((actor) => actor.defId === "walker");
    if (!walkerAlive) break;
  }
  assert.equal(walkerAlive, false, "the thrown crate is a weapon");
});

// -- the satellite: where it IS and where it SHOOTS are two things --

const satGame = (satellite, extra = {}) => flatGame({
  abilities: { shoot: false },
  ...extra,
  satellite: { enabled: true, ...satellite },
});

test("the satellite orbits where the author put it, and swings on the keys", () => {
  const world = createStage(satGame({ distance: 30, restAngle: 270, orbitSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  assert.equal(player.satAngle, 270, "starts at rest, straight up");
  // A second of clockwise at 180 deg/s is half a turn.
  for (let i = 0; i < 60; i += 1) world.step(1 / 60, [HOLD({ satCW: true })]);
  assert.ok(Math.abs(player.satAngle - 90) < 4, `swung to ${player.satAngle}`);
  for (let i = 0; i < 60; i += 1) world.step(1 / 60, [HOLD({ satCCW: true })]);
  assert.ok(Math.abs(player.satAngle - 270) < 8, `swung back to ${player.satAngle}`);
});

test("locked, the satellite holds station while the aim turns alone", () => {
  const world = createStage(satGame({ restAngle: 0, orbitSpeed: 180, aimSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const parked = player.satAngle;
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD({ satLock: true, satCW: true })]);
  assert.equal(player.satAngle, parked, "it did not move");
  assert.ok(Math.abs(player.satAim - 90) < 4, `but the aim turned to ${player.satAim}`);
  // Unlocked again, the offset SURVIVES and the rig turns as one: the aim
  // keeps its 90 degrees of lead rather than snapping back to the body,
  // which would have made aiming and then shooting impossible.
  const lead = wrapDegrees(player.satAim - player.satAngle);
  for (let i = 0; i < 20; i += 1) world.step(1 / 60, [HOLD({ satCW: true })]);
  assert.ok(player.satAngle !== parked, "the satellite swung again");
  assert.ok(Math.abs(wrapDegrees(player.satAim - player.satAngle) - lead) < 1e-9,
    "and the aim carried its offset around with it");
});

test("aimFollowsOrbit off leaves the aim where it was pointed", () => {
  const world = createStage(satGame({ restAngle: 0, aimFollowsOrbit: false, orbitSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD({ satCW: true })]);
  assert.ok(Math.abs(player.satAngle - 90) < 4, "the satellite moved");
  assert.equal(player.satAim, 0, "the aim stayed put");
});

test("it fires along the aim, not along the orbit", () => {
  // Parked to the right, aimed straight up: the shot must travel UP.
  const world = createStage(satGame({ restAngle: 0, fireRate: 4, projectileSpeed: 300, aimSpeed: 360 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 15; i += 1) world.step(1 / 60, [HOLD({ satLock: true, satCCW: true })]);
  assert.ok(Math.abs(player.satAim - 270) < 12, `aimed up (${player.satAim})`);
  world.step(1 / 60, [HOLD({ fire: true })]);
  const shot = world.state.actors.find((actor) => actor.kind === "projectile");
  assert.ok(shot, "it fired");
  assert.ok(shot.vy < -200, `travelling up, vy ${shot.vy}`);
  assert.ok(Math.abs(shot.vx) < 80, `and not sideways, vx ${shot.vx}`);
  assert.ok(shot.x > player.x + player.w, "and it left from the satellite, out to the right");
});

test("a satellite that is off costs nothing and fires nothing", () => {
  const world = createStage(flatGame({ abilities: { shoot: false } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const before = player.satAngle;
  for (let i = 0; i < 60; i += 1) world.step(1 / 60, [HOLD({ satCW: true, satLock: true, fire: true })]);
  assert.equal(player.satAngle, before, "nothing swung");
  assert.equal(world.state.actors.some((actor) => actor.kind === "projectile"), false);
});

test("a blocking satellite eats designed bullets aimed through it", async () => {
  const { createDefaultBulletPattern } = await import("../patterns/patterns.js");
  let counter = 0;
  const aimed = createDefaultBulletPattern("Aimed", () => `sat-${counter += 1}`);
  aimed.spawns[0].aimMode = "aimed";
  aimed.spawns[0].bulletsPerArray = 1;
  aimed.spawns[0].totalArrays = 1;
  aimed.spawns[0].fireRate = 6;
  aimed.spawns[0].bulletSpeed = 150;

  const run = (blocks) => {
    const world = createStage(normalizeGame({
      levels: [levelFromMap([
        "....................",
        "....................",
        "....................",
        "....................",
        "....................",
        "....................",
        "####################",
      ], {
        spawns: [{ x: 40, y: 76 }],
        actors: [{ id: "t", defId: "sniper", x: 200, y: 80, dir: -1 }],
      })],
      patterns: [{ ...aimed, id: "sat-aim" }],
      actors: [{
        id: "sniper", name: "Sniper", kind: "enemy", hitbox: { w: 16, h: 16 },
        weapon: { patternId: "sat-aim" }, behaviors: [{ type: "still" }],
      }],
      player: {
        health: { model: "hits", max: 9 },
        // Parked to the RIGHT, between the player and the turret.
        satellite: { enabled: true, distance: 22, restAngle: 0, blocks, autoFireRate: 0, fireRate: 1 },
      },
    }), { players: 1 });
    const player = world.state.players[0];
    let blocked = 0;
    for (let i = 0; i < 600; i += 1) {
      world.step(1 / 60, [HOLD()]);
      blocked += world.drainEvents().filter((event) => event.type === "satellite-block").length;
    }
    return { blocked, hp: player.hp };
  };

  const shielded = run(true);
  assert.ok(shielded.blocked > 0, "the shield ate bullets");
  const naked = run(false);
  assert.equal(naked.blocked, 0, "and does not when the author said not to");
  assert.ok(naked.hp < 9, "which is how we know they were reaching the player");
});

test("a satellite hovering over the floor still gets its shot out", () => {
  // The shot used to be born at the satellite's centre, so a satellite
  // resting low left the bullet's own box clipping the ground -- it died on
  // the first pixel of travel and the gun fired nothing. It leaves from the
  // muzzle now, which is both where it visibly comes from and clear of the
  // graze.
  const world = createStage(satGame({
    distance: 26, restAngle: 20, aimFollowsOrbit: false, fireRate: 5, projectileSpeed: 300,
  }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  assert.equal(player.grounded, true, "standing on the floor, satellite dipped low");
  player.satAim = 290; // up and back, across the satellite's own body
  world.step(1 / 60, [HOLD({ fire: true })]);
  const events = world.drainEvents().map((event) => event.type);
  assert.ok(events.includes("satellite-fire"), "it fired");
  assert.equal(events.includes("shot-break"), false, "and the shot did not die being born");
  assert.ok(world.state.actors.some((actor) => actor.kind === "projectile"), "the bullet is in flight");
});

// -- aiming: the move vector and where the gun points --
//
// The twin-off rule applies here as everywhere: each aim source has a
// counterpart proving the default source is untouched by it.

const STICK = (x, y) => resolveStick(x, y);

test("an analogue move walks slower than a key does", () => {
  const world = createStage(flatGame(), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 40; i += 1) world.step(1 / 60, [HOLD({ move: STICK(0.4, 0) })]);
  const leaned = Math.abs(player.vx);

  const full = createStage(flatGame(), { players: 1 });
  settle(full);
  for (let i = 0; i < 40; i += 1) full.step(1 / 60, [HOLD({ right: true })]);
  const pressed = Math.abs(full.state.players[0].vx);

  assert.ok(leaned > 0, "it does move");
  assert.ok(leaned < pressed * 0.6, `leaned ${leaned} against pressed ${pressed}`);
});

test("a centred move leaves the buttons in charge, exactly as before", () => {
  // The compatibility claim, as arithmetic: same run, same numbers, whether
  // the input carries a centred stick or no stick at all.
  const withStick = createStage(flatGame(), { players: 1 });
  const without = createStage(flatGame(), { players: 1 });
  const bare = { ...neutralInput(), right: true };
  delete bare.move;
  delete bare.aim;
  for (let i = 0; i < 60; i += 1) {
    withStick.step(1 / 60, [HOLD({ right: true })]);
    without.step(1 / 60, [bare]);
  }
  const a = withStick.state.players[0];
  const b = without.state.players[0];
  assert.equal(a.x, b.x);
  assert.equal(a.vx, b.vx);
});

test("a stick pushed down ducks, and a stick barely leaning does not", () => {
  const world = createStage(flatGame({ abilities: { duck: true } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ move: STICK(0, 0.9) })]);
  assert.equal(player.ducking, true, "a real push is a decision");
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ move: STICK(0, 0.3) })]);
  assert.equal(player.ducking, false, "a lean is not");
});

test("facing aim points the gun the way the body faces", () => {
  const world = createStage(flatGame({ abilities: { shoot: true } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 20; i += 1) world.step(1 / 60, [HOLD({ left: true })]);
  assert.equal(player.facing, -1);
  assert.equal(player.aimX, -1);
  assert.equal(player.aimY, 0, "and never anywhere but level");
  for (let i = 0; i < 20; i += 1) world.step(1 / 60, [HOLD({ up: true })]);
  assert.equal(player.aimY, 0, "holding up does nothing, because this is not Contra");
});

test("the muzzle arithmetic reduces to exactly what it replaced", () => {
  // Pixel-identical, not approximately. The spawn point was rewritten as an
  // offset along the aim vector, and for a facing aim -- aimX of +/-1 and
  // aimY of 0 -- it has to land on the same two integers the old expression
  // computed, which were "the leading edge of the shot box, level with the
  // middle of the player". Tested as arithmetic rather than by firing,
  // because a fired shot has already moved by the time it can be read.
  const wasX = (p, size, facing) => Math.round(facing > 0 ? p.x + p.w : p.x - size);
  const wasY = (p, size) => Math.round(p.y + p.h / 2 - size / 2);
  const nowX = (p, size, aimX) => Math.round(p.x + p.w / 2 + aimX * (p.w + size) / 2 - size / 2);
  const nowY = (p, size, aimY) => Math.round(p.y + p.h / 2 + aimY * (p.h + size) / 2 - size / 2);

  for (const p of [{ x: 32, y: 76, w: 12, h: 16 }, { x: 0, y: 0, w: 13, h: 21 }, { x: 7, y: 3, w: 8, h: 8 }]) {
    for (const size of [2, 6, 7, 24]) {
      for (const facing of [1, -1]) {
        assert.equal(nowX(p, size, facing), wasX(p, size, facing), `x, ${p.w}x${p.h}, size ${size}, facing ${facing}`);
      }
      assert.equal(nowY(p, size, 0), wasY(p, size), `y, ${p.w}x${p.h}, size ${size}`);
    }
  }
});

test("a facing shot still flies flat and level out of the front", () => {
  const world = createStage(flatGame({ abilities: { shoot: true } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const weapon = world.game.player.weapon;
  const expectedY = Math.round(player.y + player.h / 2 - weapon.size / 2);
  world.step(1 / 60, [HOLD({ fire: true })]);
  const shot = world.state.actors.find((actor) => actor.kind === "projectile");
  assert.ok(shot, "it fired");
  assert.equal(shot.vx, weapon.projectileSpeed);
  assert.equal(shot.vy, 0);
  assert.equal(shot.y, expectedY, "no gravity on it, so it has not left its lane");
  assert.ok(shot.x > player.x + player.w, "and it left from the front");
});

test("Contra: the d-pad aims the gun, and letting go levels it", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "move", aimResolution: "eight" } });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);

  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD({ up: true })]);
  assert.equal(player.aimX, 0, "straight up");
  assert.equal(player.aimY, -1);

  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD({ up: true, right: true })]);
  assert.ok(player.aimX > 0 && player.aimY < 0, "up and to the right, on the diagonal");

  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(player.aimY, 0, "released, the barrel comes back to level");
  assert.equal(player.aimX, player.facing);
});

test("a shot aimed up leaves the muzzle going up", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "move", aimResolution: "eight" } });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 3; i += 1) world.step(1 / 60, [HOLD({ up: true })]);
  world.step(1 / 60, [HOLD({ up: true, fire: true })]);
  const shot = world.state.actors.find((actor) => actor.kind === "projectile");
  assert.ok(shot, "it fired");
  assert.equal(shot.vx, 0);
  assert.ok(shot.vy < 0, `going up, got ${shot.vy}`);
  assert.ok(shot.y < player.y, "and out of the top of the player, not the side");
});

test("Abuse: the aim stick is independent of the feet, and it stays put", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "stick", aimResolution: "free" } });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);

  // Running right while aiming up-left, which no single-stick scheme can say.
  for (let i = 0; i < 20; i += 1) {
    world.step(1 / 60, [HOLD({ right: true, aim: STICK(-0.7, -0.7) })]);
  }
  assert.equal(player.facing, 1, "the feet went right");
  assert.ok(player.aimX < 0 && player.aimY < 0, "the gun did not");

  const heldX = player.aimX;
  const heldY = player.aimY;
  for (let i = 0; i < 20; i += 1) world.step(1 / 60, [HOLD({ right: true })]);
  assert.equal(player.aimX, heldX, "and releasing the aim stick leaves it where it was");
  assert.equal(player.aimY, heldY);
});

test("the aim stick does nothing at all under the default source", () => {
  // The twin: same input, default hero, and the aim must be ignored entirely.
  const world = createStage(flatGame({ abilities: { shoot: true } }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 20; i += 1) {
    world.step(1 / 60, [HOLD({ right: true, aim: STICK(-0.7, -0.7) })]);
  }
  assert.equal(player.aimX, 1, "still the way the body faces");
  assert.equal(player.aimY, 0);
});

test("a four-way aim cannot be talked into a diagonal", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "stick", aimResolution: "four" } });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD({ aim: STICK(0.7, 0.7) })]);
  assert.ok(player.aimX === 0 || player.aimY === 0, `one axis only, got ${player.aimX},${player.aimY}`);
});

test("an unknown aim source normalizes back to facing rather than breaking", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "telepathy" } });
  assert.equal(game.player.weapon.aimSource, "facing");
  assert.equal(game.player.weapon.aimResolution, "eight");
});

test("the aim survives a snapshot without being shared with it", () => {
  // Two numbers rather than a nested vector, precisely so this holds: a
  // spread-copied object would hand the snapshot a live reference.
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "stick", aimResolution: "free" } });
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD({ aim: STICK(0, -1) })]);
  const snap = JSON.parse(JSON.stringify(world.snapshot()));
  for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD({ aim: STICK(1, 0) })]);
  assert.equal(player.aimX, 1, "the live aim moved on");
  assert.equal(snap.players[0].aimY, -1, "the snapshot did not");
  world.restore(snap);
  assert.equal(world.state.players[0].aimY, -1, "and restoring brings it back");
});

test("a run aimed with a stick replays to the same run", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "stick", aimResolution: "free" } });
  const world = createStage(game, { players: 1 });
  const recorder = createStageRecorder({ players: 1 });
  const script = (step) => HOLD({
    right: step % 40 < 20,
    fire: step % 7 === 0,
    aim: STICK(Math.cos(step / 9), Math.sin(step / 9)),
  });
  for (let step = 0; step < 300; step += 1) {
    const inputs = [script(step)];
    recorder.capture(inputs);
    world.step(1 / 60, inputs);
  }
  const replayed = replayStage(game, recorder.toJSON(), { dt: 1 / 60 });
  assert.deepEqual(
    JSON.parse(JSON.stringify(replayed.snapshot())),
    JSON.parse(JSON.stringify(world.snapshot())),
    "the aim is on the tape, so the run reproduces",
  );
});

test("and a stickless run still replays, which is the older promise", () => {
  const game = flatGame({ abilities: { shoot: true } });
  const world = createStage(game, { players: 1 });
  const recorder = createStageRecorder({ players: 1 });
  for (let step = 0; step < 200; step += 1) {
    const inputs = [HOLD({ right: step % 30 < 15, jump: step % 50 === 0 })];
    recorder.capture(inputs);
    world.step(1 / 60, inputs);
  }
  const log = recorder.toJSON();
  assert.equal(log.version, 2, "the channels are declared even when unused");
  const replayed = replayStage(game, log, { dt: 1 / 60 });
  assert.deepEqual(
    JSON.parse(JSON.stringify(replayed.snapshot())),
    JSON.parse(JSON.stringify(world.snapshot())),
  );
});

// -- Forgotten Worlds: the satellite is placed, not cranked --

test("a pushed stick puts the satellite where it points, in one step", () => {
  const world = createStage(satGame({ distance: 30, restAngle: 270, orbitSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  assert.equal(player.satAngle, 270);
  // Straight down is +y, which is 90 degrees clockwise from east.
  world.step(1 / 60, [HOLD({ aim: resolveStick(0, 1) })]);
  assert.ok(Math.abs(player.satAngle - 90) < 0.2, `went to ${player.satAngle}, not cranked toward it`);
  world.step(1 / 60, [HOLD({ aim: resolveStick(-1, 0) })]);
  assert.ok(Math.abs(player.satAngle - 180) < 0.2, `and straight to ${player.satAngle}`);
});

test("the keys still crank it for anyone without a second stick", () => {
  // The twin: same game, no aim channel, and the rate-based path is intact.
  const world = createStage(satGame({ distance: 30, restAngle: 0, orbitSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  world.step(1 / 60, [HOLD({ satCW: true })]);
  assert.ok(Math.abs(player.satAngle - 3) < 0.1, `three degrees in one step, got ${player.satAngle}`);
});

test("a centred aim hands the satellite back to the keys mid-run", () => {
  const world = createStage(satGame({ distance: 30, restAngle: 0, orbitSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  world.step(1 / 60, [HOLD({ aim: resolveStick(0, -1) })]);
  assert.ok(Math.abs(player.satAngle - 270) < 0.2, "placed straight up");
  // Ten steps of 180 deg/s at 1/60 is exactly thirty degrees on from where
  // the stick left it, which is worth asserting to the number: the handover
  // must continue from the placed angle, not from where the keys last were.
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ satCW: true })]);
  assert.ok(Math.abs(player.satAngle - 300) < 1e-9, `cranked on from there, at ${player.satAngle}`);
});

test("placing the satellite carries the aim's offset round with it", () => {
  // The delta rule the keys already follow, met by the stick: the rig rotates
  // rigidly, so an aim dialled in at an angle to the body keeps that angle.
  const world = createStage(satGame({ restAngle: 0, aimSpeed: 180, aimFollowsOrbit: true }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD({ satLock: true, satCW: true })]);
  const lead = wrapDegrees(player.satAim - player.satAngle);
  assert.ok(lead > 80 && lead < 100, `the aim leads by ${lead}`);
  world.step(1 / 60, [HOLD({ aim: resolveStick(0, 1) })]);
  assert.ok(Math.abs(wrapDegrees(player.satAim - player.satAngle) - lead) < 1e-9,
    "and the lead survived being placed somewhere else entirely");
});

test("placing it the short way round does not fling the aim across the dial", () => {
  // 350 degrees to 10 is twenty degrees clockwise. A raw subtraction calls it
  // 340 anticlockwise and drags the aim the wrong way round with it.
  const world = createStage(satGame({ restAngle: 350, aimFollowsOrbit: true }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  player.satAim = 350;
  // 10 degrees: mostly east, slightly south.
  world.step(1 / 60, [HOLD({ aim: resolveStick(Math.cos(10 / DEG), Math.sin(10 / DEG)) })]);
  assert.ok(Math.abs(player.satAngle - 10) < 0.3, `body at ${player.satAngle}`);
  assert.ok(Math.abs(wrapDegrees(player.satAim) - 10) < 0.5,
    `the aim followed by twenty degrees, not by 340 -- it is at ${player.satAim}`);
});

test("locked, the stick places the aim and leaves the body parked", () => {
  const world = createStage(satGame({ restAngle: 0, aimSpeed: 180 }), { players: 1 });
  const player = world.state.players[0];
  settle(world);
  const parked = player.satAngle;
  world.step(1 / 60, [HOLD({ satLock: true, aim: resolveStick(0, -1) })]);
  assert.equal(player.satAngle, parked, "the satellite held station");
  assert.ok(Math.abs(player.satAim - 270) < 0.2, `and the aim went to ${player.satAim}`);
});

test("a satellite run driven by a stick replays exactly", () => {
  const game = satGame({ distance: 30, restAngle: 0, autoFireRate: 4 });
  const world = createStage(game, { players: 1 });
  const recorder = createStageRecorder({ players: 1 });
  for (let step = 0; step < 240; step += 1) {
    const inputs = [HOLD({
      right: step % 30 < 15,
      satLock: step % 90 > 60,
      aim: resolveStick(Math.cos(step / 11), Math.sin(step / 11)),
    })];
    recorder.capture(inputs);
    world.step(1 / 60, inputs);
  }
  const replayed = replayStage(game, recorder.toJSON(), { dt: 1 / 60 });
  assert.deepEqual(
    JSON.parse(JSON.stringify(replayed.snapshot())),
    JSON.parse(JSON.stringify(world.snapshot())),
  );
});

test("an aim is a direction, so every aim is the same length", () => {
  // Found by a demo, not by a test: Contra's diagonal came out at hypot(1,1)
  // and a diagonal shot flew 41% faster than a straight one. `snapStick`
  // preserves magnitude on purpose -- a half-pushed stick walks at half
  // speed -- so the normalizing has to happen where the vector stops being
  // movement and becomes an aim.
  const cases = [
    ["move", "eight", { move: { x: 1, y: -1 } }],
    ["move", "eight", { up: true, right: true }],
    ["move", "four", { down: true, left: true }],
    ["stick", "free", { aim: resolveStick(0.7, 0.7) }],
    ["stick", "free", { aim: resolveStick(0.2, -0.06) }],
    ["stick", "eight", { aim: resolveStick(-0.9, -0.9) }],
    ["stick", "four", { aim: resolveStick(0.5, 0.5) }],
  ];
  for (const [aimSource, aimResolution, held] of cases) {
    const world = createStage(flatGame({ abilities: { shoot: true }, weapon: { aimSource, aimResolution } }), { players: 1 });
    const player = world.state.players[0];
    settle(world);
    for (let i = 0; i < 5; i += 1) world.step(1 / 60, [HOLD(held)]);
    const length = Math.hypot(player.aimX, player.aimY);
    assert.ok(Math.abs(length - 1) < 1e-9,
      `${aimSource}/${aimResolution} ${JSON.stringify(held)} aimed ${length} long`);
  }
});

test("a half-pushed aim stick does not fire at half speed", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "stick", aimResolution: "free" } });
  const world = createStage(game, { players: 1 });
  settle(world);
  for (let i = 0; i < 3; i += 1) world.step(1 / 60, [HOLD({ aim: resolveStick(0.3, 0) })]);
  world.step(1 / 60, [HOLD({ aim: resolveStick(0.3, 0), fire: true })]);
  const shot = world.state.actors.find((actor) => actor.kind === "projectile");
  assert.ok(shot, "it fired");
  assert.equal(shot.vx, world.game.player.weapon.projectileSpeed, "full speed, gently aimed");
});

test("a diagonal shot is no faster than a straight one", () => {
  const game = flatGame({ abilities: { shoot: true }, weapon: { aimSource: "move", aimResolution: "eight" } });
  const speedOf = (held) => {
    const world = createStage(game, { players: 1 });
    settle(world);
    for (let i = 0; i < 3; i += 1) world.step(1 / 60, [HOLD(held)]);
    world.step(1 / 60, [HOLD({ ...held, fire: true })]);
    const shot = world.state.actors.find((actor) => actor.kind === "projectile");
    return Math.hypot(shot.vx, shot.vy);
  };
  const straight = speedOf({ right: true });
  const diagonal = speedOf({ right: true, up: true });
  assert.ok(Math.abs(diagonal - straight) < 1e-9, `straight ${straight}, diagonal ${diagonal}`);
});
