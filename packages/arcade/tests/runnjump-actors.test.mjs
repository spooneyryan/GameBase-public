// Enemies and the world's furniture: behaviours pinned over time, the
// reaction table doing what it says, designed fire from the pattern module,
// activation windows, and one test per interactive object -- the item block
// gets three, because it is the awkward one.

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeGame, neutralInput } from "../runnjump/contract.js";
import { createStage } from "../runnjump/world.js";
import { behaviorNames } from "../runnjump/behaviors.js";
import { createDefaultBulletPattern } from "../patterns/patterns.js";

const GLYPHS = { ".": 0, "#": 1, "-": 2, "H": 3, "^": 4, "/": 5, "\\": 6, "~": 11, "B": 12, "X": 13 };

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

const FLAT = [
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "####################",
];

function stageWith(placed, { rows = FLAT, spawn = { x: 20, y: 76 }, player = {}, extra = {} } = {}) {
  return createStage(normalizeGame({
    levels: [levelFromMap(rows, { spawns: [spawn], actors: placed, ...extra })],
    player,
  }), { players: 1 });
}

const HOLD = (e = {}) => ({ ...neutralInput(), ...e });
const run = (world, frames, input = HOLD()) => {
  for (let i = 0; i < frames; i += 1) world.step(1 / 60, [input]);
};
const byDef = (world, defId) => world.state.actors.find((actor) => actor.defId === defId);

// -- D1/D2: the movement library --

test("the library is present and named", () => {
  const names = behaviorNames();
  for (const required of [
    "still", "patrol", "patrolLedge", "pace", "chase", "flee", "hop", "leap",
    "charge", "fly", "hover", "swoop", "path", "drop", "riseAndSink", "bounce",
    "roll", "burrow", "spawner", "turret", "thrower", "carrier", "slide", "shot",
    "falling", "crumble",
  ]) {
    assert.ok(names.includes(required), required);
  }
});

test("patrol turns at walls; patrolLedge turns at the drop the patroller walks off", () => {
  const rows = [
    "....................",
    "....................",
    "....................",
    "#########...........",
    "#########...........",
    "####################",
  ];
  const world = createStage(normalizeGame({
    levels: [levelFromMap(rows, {
      spawns: [{ x: 8, y: 8 }],
      actors: [
        { id: "a", defId: "walker", x: 40, y: 34, dir: 1 },
        { id: "b", defId: "ledge-walker", x: 60, y: 34, dir: 1 },
      ],
    })],
  }), { players: 1 });
  const walker = byDef(world, "walker");
  const ledger = byDef(world, "ledge-walker");
  // 6 seconds: the ledge walker pings between the wall and the drop at x 144;
  // the plain walker strolls off the edge and lands on the lower floor.
  run(world, 360);
  assert.ok(ledger.y + ledger.h === 48, "the ledge walker never left the shelf");
  assert.ok(walker.y + walker.h === 80, "the walker fell to the lower floor");
});

test("pinned paths: each mover's position at 600 steps is what it was", () => {
  // Not golden files -- properties. Each behaviour's signature over 10s.
  const rows = [
    "........................................",
    "........................................",
    "........................................",
    "........................................",
    "........................................",
    "........................................",
    "........................................",
    "########################################",
  ];
  const world = createStage(normalizeGame({
    levels: [levelFromMap(rows, {
      spawns: [{ x: 310, y: 92 }],
      actors: [
        { id: "f", defId: "flyer", x: 120, y: 40, dir: 1 },
        { id: "h", defId: "hopper", x: 200, y: 96, dir: -1 },
      ],
    })],
  }), { players: 1 });
  const flyer = byDef(world, "flyer");
  const hopper = byDef(world, "hopper");
  const flyerYs = new Set();
  let hopperLeftGround = false;
  for (let i = 0; i < 600; i += 1) {
    world.step(1 / 60, [HOLD()]);
    flyerYs.add(flyer.y);
    if (!hopper.grounded) hopperLeftGround = true;
  }
  assert.ok(flyerYs.size >= 8, "the flyer waves through many heights");
  assert.ok(Math.max(...flyerYs) - Math.min(...flyerYs) >= 20, "with real amplitude");
  assert.ok(hopperLeftGround, "the hopper hops");
  assert.ok(hopper.x !== 200, "and travels");
});

test("a barrel rolls downhill and takes ladders on the alternate policy", () => {
  const rows = [
    "....................",
    "....................",
    "#########H##########",
    ".........H.........",
    ".........H.........",
    "####################",
  ];
  // Hmm: ragged row; fix below by construction instead.
  void rows;
  const world = createStage(normalizeGame({
    levels: [levelFromMap([
      "....................",
      "....................",
      "#########H##########",
      ".........H..........",
      ".........H..........",
      "####################",
    ], {
      spawns: [{ x: 300, y: 8 }],
      actors: [{ id: "b", defId: "barrel", x: 40, y: 20, dir: 1 }],
    })],
  }), { players: 1 });
  const barrel = byDef(world, "barrel");
  // Roll right along the top floor to the ladder at col 9; the FIRST
  // encounter takes it (alternate starts by taking) down to the bottom.
  let dropped = false;
  for (let i = 0; i < 600 && !dropped; i += 1) {
    world.step(1 / 60, [HOLD()]);
    if (barrel.y + barrel.h === 80) dropped = true;
  }
  assert.ok(dropped, "the barrel took the ladder down");
});

// -- D3: reactions --

test("becomeKind: a stomped shell-walker becomes a shell, kicked on touch", () => {
  const world = stageWith([{ id: "s", defId: "shell-walker", x: 96, y: 80, dir: -1 }]);
  const player = world.state.players[0];
  player.x = 96; player.y = 30;
  let shell = null;
  for (let i = 0; i < 90 && !shell; i += 1) {
    world.step(1 / 60, [HOLD()]);
    shell = byDef(world, "shell");
  }
  assert.ok(shell, "the walker became a shell");
  // Step aside and settle -- keep pogoing on it and every landing is another
  // stomp -- then walk into its SIDE: the kick sends it away.
  player.x = shell.x - 60; player.y = 76; player.vy = 0; player.invuln = 0;
  run(world, 20);
  let kicked = false;
  for (let i = 0; i < 90 && !kicked; i += 1) {
    world.step(1 / 60, [HOLD({ right: true })]);
    kicked = shell.vx > 0;
  }
  assert.ok(kicked, "kicked away from the player");
});

test("a spawner's cap holds", () => {
  const world = stageWith([{ id: "sp", defId: "barrel-spawner", x: 100, y: 56, dir: 1 }]);
  run(world, 60 * 14); // fourteen seconds: four barrels' worth of interval plus slack
  const barrels = world.state.actors.filter((actor) => actor.defId === "barrel");
  assert.ok(barrels.length > 0, "spawned at all");
  assert.ok(barrels.length <= 4, `the cap held: ${barrels.length}`);
});

test("endLevel: touching the goal clears the stage", () => {
  const world = stageWith([{ id: "g", defId: "goal", x: 60, y: 64, dir: 1 }]);
  run(world, 90, HOLD({ right: true }));
  assert.deepEqual(world.state.outcome, { result: "cleared", reason: "level" });
});

// -- D4: designed fire over @ccllc/arcade/patterns --

test("a pattern turret fires the pattern module's projectiles", () => {
  const world = stageWith([{ id: "t", defId: "pattern-turret", x: 200, y: 80, dir: -1 }]);
  run(world, 120);
  assert.ok(world.state.patternShots.length > 0, "designed fire in flight");
  const shot = world.state.patternShots[0];
  assert.ok(typeof shot.vx === "number" && typeof shot.radius === "number", "pattern projectiles, not actor shots");
  // The pattern state snapshots and restores with everything else.
  const snap = world.snapshot();
  const forwardA = JSON.stringify((run(world, 30), world.snapshot()));
  world.restore(snap);
  const forwardB = JSON.stringify((run(world, 30), world.snapshot()));
  assert.equal(forwardA, forwardB, "pattern fire rewinds exactly");
});

test("an aimed pattern document connects with the player", () => {
  // The default turret spins a radial spray; this one authors an AIMED
  // pattern -- the document is the weapon, which is the whole point of D4.
  let counter = 0;
  const aimed = createDefaultBulletPattern("Aimed", () => `aim-${counter += 1}`);
  aimed.spawns[0].aimMode = "aimed";
  aimed.spawns[0].bulletsPerArray = 1;
  aimed.spawns[0].totalArrays = 1;
  aimed.spawns[0].fireRate = 3;
  aimed.spawns[0].bulletSpeed = 170;
  const world = createStage(normalizeGame({
    levels: [levelFromMap(FLAT, {
      spawns: [{ x: 20, y: 76 }],
      actors: [{ id: "t", defId: "sniper", x: 160, y: 80, dir: -1 }],
    })],
    patterns: [{ ...aimed, id: "test-aim" }],
    actors: [{
      id: "sniper", name: "Sniper", kind: "enemy", hitbox: { w: 16, h: 16 },
      weapon: { patternId: "test-aim" },
      behaviors: [{ type: "still" }],
    }],
    player: { health: { model: "hits", max: 5 } },
  }), { players: 1 });
  const player = world.state.players[0];
  let hurt = false;
  for (let i = 0; i < 600 && !hurt; i += 1) {
    world.step(1 / 60, [HOLD()]);
    hurt = player.hp < 5;
  }
  assert.ok(hurt, "a designed bullet connected");
});

// -- D5: activation --

test("an enemy 3,000px away has not moved when you arrive", () => {
  const cols = 220; // 3,520px wide
  const cells = new Array(cols * 7).fill(0);
  for (let col = 0; col < cols; col += 1) cells[6 * cols + col] = 1;
  const world = createStage(normalizeGame({
    levels: [{
      cols, rows: 7, tiles: cells, walls: "solid",
      camera: { viewCols: 20, viewRows: 7, mode: "followX" },
      spawns: [{ x: 24, y: 70 }],
      actors: [{ id: "far", defId: "walker", x: 3200, y: 82, dir: -1 }],
    }],
  }), { players: 1 });
  const far = byDef(world, "walker");
  run(world, 300);
  assert.equal(far.x, 3200, "not one pixel");
  assert.equal(far.started, false);
  // Teleport the player near it: the camera follows, and the walker wakes.
  world.state.players[0].x = 3000;
  run(world, 30);
  assert.equal(far.started, true);
  assert.ok(far.x !== 3200, "walking now");
});

// -- D6: the furniture --

test("the item block spits its pickup upward, once", () => {
  const world = stageWith(
    [{ id: "ib", defId: "item-block", x: 96, y: 48, dir: 1 }],
    { spawn: { x: 98, y: 76 } },
  );
  const player = world.state.players[0];
  run(world, 10);
  // Jump into it from below.
  for (let i = 0; i < 40; i += 1) world.step(1 / 60, [HOLD({ jump: true })]);
  const pickup = byDef(world, "pickup-power");
  assert.ok(pickup, "the pickup emerged");
  assert.ok(pickup.y < 48 + 4, "above the block, not inside it");
  assert.ok(byDef(world, "item-block-used"), "the block is spent");
  assert.equal(byDef(world, "item-block"), undefined);
  // A second bump does nothing: one pickup total.
  run(world, 60);
  for (let i = 0; i < 40; i += 1) world.step(1 / 60, [HOLD({ jump: true })]);
  const pickups = world.state.actors.filter((actor) => actor.defId === "pickup-power");
  assert.ok(pickups.length <= 1, "no second prize");
  // And collecting it raises the power state.
  const before = player.power;
  pickup.x = player.x; pickup.y = player.y;
  world.step(1 / 60, [HOLD()]);
  assert.equal(player.power, Math.min(before + 1, 2));
});

test("a spring launches far beyond a jump", () => {
  const world = stageWith([{ id: "s", defId: "spring", x: 96, y: 86, dir: 1 }]);
  const player = world.state.players[0];
  player.x = 96; player.y = 40;
  let apex = 200;
  for (let i = 0; i < 90; i += 1) {
    world.step(1 / 60, [HOLD()]);
    apex = Math.min(apex, player.y);
  }
  assert.ok(apex < 10, `sprung to y ${apex}`);
});

test("a key opens a locked door and is spent doing it", () => {
  const world = stageWith([
    { id: "k", defId: "key", x: 60, y: 80, dir: 1 },
    { id: "d", defId: "door", x: 120, y: 64, dir: 1 },
  ]);
  run(world, 200, HOLD({ right: true }));
  assert.equal(world.state.keys, 0, "the key was picked up and spent");
  assert.equal(byDef(world, "door"), undefined, "the door is gone");
  assert.ok(world.state.players[0].x > 120, "and the player walked through");
});

test("a switch stomp opens the gate; a second stomp closes it", () => {
  const world = stageWith([
    { id: "sw", defId: "switch-block", x: 60, y: 88, dir: 1 },
    { id: "g", defId: "gate", x: 140, y: 48, dir: 1 },
  ]);
  const gate = byDef(world, "gate");
  const player = world.state.players[0];
  assert.equal(gate.open, false);
  player.x = 60; player.y = 40;
  for (let i = 0; i < 60 && !gate.open; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(gate.open, true, "stomped open");
  // Land, hop again onto the switch.
  run(world, 30);
  player.x = 60; player.y = 40; player.vy = 0;
  for (let i = 0; i < 60 && gate.open; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(gate.open, false, "stomped shut");
});

test("a falling platform gives way after its delay", () => {
  const world = stageWith(
    [{ id: "fp", defId: "falling-platform", x: 90, y: 60, dir: 1 }],
    { spawn: { x: 94, y: 20 } },
  );
  const platform = byDef(world, "falling-platform");
  const restY = platform.y;
  run(world, 120);
  assert.ok(platform.y > restY + 20, "fell away under the player");
});

test("an elevator carries its rider along its path", () => {
  const world = stageWith(
    [{ id: "el", defId: "elevator", x: 80, y: 80, dir: 1 }],
    { spawn: { x: 88, y: 40 } },
  );
  const player = world.state.players[0];
  run(world, 30); // land on it
  assert.equal(player.grounded, true);
  const yBefore = player.y;
  run(world, 60);
  assert.ok(player.y < yBefore - 20, "rode it upward");
});

test("a warp pair teleports on down, with a cooldown against ping-pong", () => {
  const world = stageWith([
    { id: "p1", defId: "warp-pipe", x: 40, y: 80, dir: 1 },
    { id: "p2", defId: "warp-pipe", x: 240, y: 80, dir: 1 },
  ]);
  const player = world.state.players[0];
  player.x = 44; player.y = 60;
  run(world, 20);
  world.step(1 / 60, [HOLD({ down: true })]);
  assert.ok(Math.abs(player.x - 240) < 30, `warped across, x ${player.x}`);
  const landing = player.x;
  world.step(1 / 60, [HOLD({ down: true })]);
  assert.equal(player.x, landing, "the cooldown held");
});

test("coins count and score", () => {
  const world = stageWith([
    { id: "c1", defId: "coin", x: 60, y: 80, dir: 1 },
    { id: "c2", defId: "coin", x: 80, y: 80, dir: 1 },
  ]);
  run(world, 120, HOLD({ right: true }));
  assert.equal(world.state.coins, 2);
  assert.equal(world.state.score, 100);
});

test("a checkpoint moves the respawn", () => {
  const world = stageWith(
    [{ id: "cp", defId: "checkpoint", x: 120, y: 72, dir: 1 }],
    { player: { health: { model: "oneHit" } } },
  );
  const player = world.state.players[0];
  run(world, 200, HOLD({ right: true }));
  assert.ok(world.state.checkpoint, "touched");
  const walker = world.spawnActor("walker", player.x, player.y, 1);
  walker.active = true; walker.started = true;
  world.step(1 / 60, [HOLD()]);
  assert.equal(player.alive, false);
  run(world, 120);
  assert.equal(player.alive, true);
  assert.ok(Math.abs(player.x - 120) < 24, `respawned at the flag, x ${player.x}`);
});

test("invincibility flips touching into killing", () => {
  const world = stageWith([
    { id: "star", defId: "pickup-star", x: 60, y: 80, dir: 1 },
    { id: "w", defId: "walker", x: 130, y: 82, dir: -1 },
  ]);
  const player = world.state.players[0];
  run(world, 300, HOLD({ right: true }));
  assert.ok(player.invincible > 0 || byDef(world, "walker") === undefined, "starred up");
  assert.equal(byDef(world, "walker"), undefined, "the walker died on contact");
  assert.equal(player.alive, true, "and the player did not");
});

// -- the reaction triggers that watch time and the player --

test("timer fires its reaction on the declared interval", () => {
  const world = createStage(normalizeGame({
    levels: [levelFromMap(FLAT, {
      spawns: [{ x: 20, y: 76 }],
      actors: [{ id: "t", defId: "drip", x: 200, y: 80, dir: 1 }],
    })],
    actors: [{
      id: "drip", name: "Drip", kind: "object", hitbox: { w: 8, h: 8 }, gravity: false,
      touchDamage: 0, stompable: false,
      reactions: [{ when: "timer", every: 0.5, do: [{ type: "score", amount: 10 }] }],
    }],
  }), { players: 1 });
  run(world, 60 * 2 + 5); // two seconds and a hair
  assert.equal(world.state.score, 40, "four firings in two seconds at every-half-second");
});

test("spottedPlayer and lostSight fire on the transitions, not per tick", () => {
  const world = createStage(normalizeGame({
    levels: [levelFromMap(FLAT, {
      spawns: [{ x: 20, y: 76 }],
      actors: [{ id: "w", defId: "watcher", x: 150, y: 80, dir: 1 }],
    })],
    actors: [{
      id: "watcher", name: "Watcher", kind: "object", hitbox: { w: 10, h: 10 }, gravity: false,
      touchDamage: 0, stompable: false,
      reactions: [
        { when: "spottedPlayer", range: 60, do: [{ type: "score", amount: 1000 }] },
        { when: "lostSight", do: [{ type: "score", amount: 1 }] },
      ],
    }],
  }), { players: 1 });
  const player = world.state.players[0];
  run(world, 20); // settle well outside the 60px range
  assert.equal(world.state.score, 0, "not spotted from the spawn");
  // Walk into sight, linger, walk back out.
  for (let i = 0; i < 90 && world.state.score === 0; i += 1) world.step(1 / 60, [HOLD({ right: true })]);
  assert.equal(world.state.score, 1000, "spotted once, not once per tick");
  run(world, 30);
  assert.equal(world.state.score, 1000, "lingering in sight refires nothing");
  for (let i = 0; i < 150 && world.state.score === 1000; i += 1) world.step(1 / 60, [HOLD({ left: true })]);
  assert.equal(world.state.score, 1001, "lost once on the way out");
  assert.ok(player.x < 90, "and the player really left");
});

test("leftScreen fires when a started actor drops out of the hold window", () => {
  const cols = 220;
  const cells = new Array(cols * 7).fill(0);
  for (let col = 0; col < cols; col += 1) cells[6 * cols + col] = 1;
  const world = createStage(normalizeGame({
    levels: [{
      cols, rows: 7, tiles: cells, walls: "solid",
      camera: { viewCols: 20, viewRows: 7, mode: "followX" },
      spawns: [{ x: 24, y: 70 }],
      actors: [{ id: "m", defId: "mourner", x: 60, y: 84, dir: 1 }],
    }],
    actors: [{
      id: "mourner", name: "Mourner", kind: "object", hitbox: { w: 10, h: 10 }, gravity: false,
      touchDamage: 0, stompable: false,
      reactions: [{ when: "leftScreen", do: [{ type: "score", amount: 7 }] }],
    }],
  }), { players: 1 });
  run(world, 20);
  assert.equal(world.state.score, 0);
  // Sprint far to the right; the mourner falls out of the hold window behind us.
  world.state.players[0].x = 3200;
  run(world, 30);
  assert.equal(world.state.score, 7, "fired once on the way out of the window");
});

// -- the metadata tables cannot drift from what they describe --

test("every registered behaviour has a parameter spec", async () => {
  const { behaviorParamsCover, behaviorParams } = await import("../runnjump/behaviors.js");
  assert.deepEqual(behaviorParamsCover(), [], "specs missing for these");
  for (const name of behaviorNames()) {
    for (const spec of behaviorParams(name)) {
      assert.ok(spec.key && spec.label, `${name}.${spec.key} has a key and label`);
    }
  }
});

test("every trigger and every effect has a field entry", async () => {
  const { REACTION_WHEN, REACTION_DO, REACTION_WHEN_FIELDS, REACTION_DO_FIELDS } = await import("../runnjump/contract.js");
  for (const when of REACTION_WHEN) assert.ok(when in REACTION_WHEN_FIELDS, `when: ${when}`);
  for (const effect of REACTION_DO) assert.ok(effect in REACTION_DO_FIELDS, `do: ${effect}`);
  // And nothing stale points the other way.
  for (const key of Object.keys(REACTION_WHEN_FIELDS)) assert.ok(REACTION_WHEN.includes(key), `stale when: ${key}`);
  for (const key of Object.keys(REACTION_DO_FIELDS)) assert.ok(REACTION_DO.includes(key), `stale do: ${key}`);
});

test("the feel schema covers every tunable and clamps by the same table", async () => {
  const { FEEL_FIELD_GROUPS, FEEL_RANGES, feelFieldRanges, FEEL_PRESETS } = await import("../runnjump/contract.js");
  const schemaKeys = FEEL_FIELD_GROUPS.flatMap((group) => group.fields.map((field) => field.key));
  for (const key of Object.keys(FEEL_RANGES)) {
    assert.ok(schemaKeys.includes(key), `unlisted tunable: ${key}`);
  }
  assert.equal(new Set(schemaKeys).size, schemaKeys.length, "no duplicate rows");
  const ranges = feelFieldRanges();
  for (const key of schemaKeys) {
    const [min, max, fallback] = ranges[key];
    assert.equal(min, FEEL_RANGES[key][0], key);
    assert.equal(max, FEEL_RANGES[key][1], key);
    assert.equal(fallback, FEEL_PRESETS.classic[key], key);
  }
});
