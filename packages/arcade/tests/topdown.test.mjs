// The top-down genre pack: the dice, the format's room rule, movement and
// sliding, the strike arc and the mercy window, doors and gates, waves,
// both camera models — then the promises every world here makes: two runs
// from the same inputs agree bit for bit, a snapshot restores exactly, a
// recording replays to the run it claims to be, and no banned Math
// function is reachable from a step.

import test from "node:test";
import assert from "node:assert/strict";
import {
  TOPDOWN_FLOOR,
  TOPDOWN_HAZARD,
  TOPDOWN_VERSION,
  TOPDOWN_WALL,
  createRandomState,
  createRun,
  createTopdownRecorder,
  defineTopdownFormat,
  emptyTopdownMap,
  emptyTopdownWorld,
  neutralTopdownInput,
  newTopdownDocument,
  normalizeTopdownWorld,
  randomInt,
  randomNext,
  randomWeighted,
  replayTopdownRun,
  topdownBehaviorNames,
} from "../topdown/index.js";

const STEP = 1 / 60;
const RIGHT = { x: 1, y: 0 };
const LEFT = { x: -1, y: 0 };
const DOWN = { x: 0, y: 1 };
const UP = { x: 0, y: -1 };
const HOLD = { x: 0, y: 0 };

/** One seat's frame. */
function pad(move = HOLD, extra = {}) {
  return [{ ...neutralTopdownInput(), move, ...extra }];
}

/** Advance, feeding `inputsAt(tick)` when given — a pure f(tick). */
function run(runner, ticks, inputsAt) {
  for (let index = 0; index < ticks; index += 1) {
    runner.step(STEP, inputsAt ? inputsAt(runner.state.tick) : []);
  }
}

/** A one-room world with whatever actors and items the test needs. */
function testWorld(overrides = {}) {
  const map = emptyTopdownMap("Test Chamber");
  const world = {
    ...emptyTopdownWorld("Test World"),
    actors: [
      { id: "slime", name: "Slime", kind: "enemy", w: 12, h: 12, health: 2, speed: 30, touchDamage: 1, behavior: "chase", drop: "", points: 10 },
      { id: "statue", name: "Statue", kind: "prop", w: 16, h: 16, solid: true, behavior: "still", touchDamage: 0 },
      { id: "turret", name: "Turret", kind: "enemy", w: 12, h: 12, health: 3, speed: 0, touchDamage: 1, behavior: "turret", points: 20 },
    ],
    maps: [map],
    ...overrides,
  };
  return world;
}

// --- the dice ------------------------------------------------------------

test("the dice are plain data: same seed, same stream, and it survives JSON", () => {
  const first = createRandomState(1234);
  const second = createRandomState(1234);
  const rolls = [];
  for (let index = 0; index < 20; index += 1) {
    rolls.push(randomNext(first));
    assert.equal(randomNext(second), rolls[index], `roll ${index} must match`);
  }
  assert.ok(rolls.every((value) => value >= 0 && value < 1), "every roll is in [0, 1)");
  assert.ok(new Set(rolls).size > 15, "and they are not all the same number");

  // The property the whole design rests on: a mid-stream state round-trips.
  const midway = JSON.parse(JSON.stringify(first));
  const expected = [randomNext(first), randomNext(first)];
  assert.deepEqual([randomNext(midway), randomNext(midway)], expected, "a serialized state continues the same stream");
});

test("randomInt stays in bounds and an empty table answers null", () => {
  const state = createRandomState(7);
  for (let index = 0; index < 200; index += 1) {
    const value = randomInt(state, 6);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 6);
  }
  assert.equal(randomInt(state, 0), 0, "a zero bound is a boring answer, not NaN");
  assert.equal(randomInt(state, -3), 0);
  assert.equal(randomWeighted(state, []), null);
  assert.equal(randomWeighted(state, [{ weight: 0, value: "never" }]), null, "an all-zero table picks nothing");
  assert.equal(randomWeighted(state, [{ weight: 1, value: "only" }]), "only");
});

// --- the contract --------------------------------------------------------

test("an empty world survives normalization unchanged", () => {
  const world = emptyTopdownWorld("Keep");
  assert.deepEqual(normalizeTopdownWorld(world), world);
  assert.equal(world.version, TOPDOWN_VERSION);
});

test("a map with no rooms gains one covering everything — the free field", () => {
  // The format's centre: both world models are one document, and the
  // free-roaming case is the degenerate room rather than a special case.
  const world = normalizeTopdownWorld({ maps: [{ cols: 30, rows: 20, rooms: [] }] });
  const [map] = world.maps;
  assert.equal(map.rooms.length, 1);
  assert.deepEqual(
    { col: map.rooms[0].col, row: map.rooms[0].row, cols: map.rooms[0].cols, rows: map.rooms[0].rows },
    { col: 0, row: 0, cols: 30, rows: 20 },
    "one room, the whole map",
  );
});

test("a hostile document is clamped and repaired", () => {
  const world = normalizeTopdownWorld({
    name: 42,
    flavour: "roguelike-deckbuilder",
    hero: { maxHearts: 0, hearts: 99, lives: -4 },
    feel: { speed: 1e9, invulnTicks: -20, swingHalfAngle: 99 },
    actors: [{ id: "x", kind: "boss", health: -1, dropChance: 5 }],
    maps: [{
      cols: 2, rows: 2, tile: 999,
      tiles: [7, "wall", -1, 3],
      rooms: [{ col: 99, row: 99, cols: 99, rows: 99 }],
      doors: [{ col: 500, row: 500, lock: "vault" }],
      camera: { mode: "isometric", viewCols: 999 },
    }],
    rules: { victory: "vibes", seed: "nope" },
  });
  assert.equal(world.name, "Untitled World");
  assert.equal(world.flavour, "quest", "an unknown flavour becomes the default");
  assert.equal(world.hero.maxHearts, 1);
  assert.equal(world.hero.hearts, 1, "hearts cannot exceed the max they were clamped to");
  assert.equal(world.hero.lives, 1);
  assert.equal(world.feel.speed, 600);
  assert.equal(world.feel.invulnTicks, 0);
  assert.ok(world.feel.swingHalfAngle <= 3.15);
  assert.equal(world.actors[0].kind, "enemy");
  assert.equal(world.actors[0].health, 1);
  assert.equal(world.actors[0].dropChance, 1);

  const [map] = world.maps;
  assert.equal(map.cols, 4, "a two-column map clamps up to the floor of the range");
  assert.equal(map.tile, 64);
  assert.ok(map.tiles.every((code) => code >= 0 && code <= 4), "unknown tile codes become floor");
  assert.equal(map.tiles[0], TOPDOWN_WALL, "the border is forced to wall");
  assert.ok(map.rooms[0].col < map.cols, "a room outside the map is pulled inside");
  assert.equal(map.doors[0].lock, "none", "an unknown lock becomes none");
  assert.equal(map.camera.mode, "followXY");
  assert.equal(world.rules.victory, "clearAll");
  assert.equal(world.rules.seed, 1, "a non-numeric seed falls back rather than poisoning the dice");
});

// --- movement ------------------------------------------------------------

test("a hero walks, a wall stops them, and a diagonal slides along it", () => {
  const runner = createRun(testWorld());
  const [hero] = runner.state.heroes;
  assert.deepEqual([hero.x, hero.y], [32, 32], "spawned where the map says");

  run(runner, 60, () => pad(RIGHT));
  assert.ok(hero.x > 110 && hero.x < 130, `a second of walking covers about 90px (got ${hero.x})`);
  assert.equal(hero.y, 32, "and holds its line");

  // Into the left border: floor starts at x=16, so that is where it stops.
  run(runner, 300, () => pad(LEFT));
  assert.equal(hero.x, 16, "the wall stops the body exactly at the floor's edge");

  // Pushed up-and-left in the corner: the blocked axis is spent, the free
  // one is not. That slide is most of how a top-down game feels.
  run(runner, 60, () => pad(UP));
  assert.equal(hero.y, 16);
  const cornered = { x: -0.7071, y: -0.7071 };
  run(runner, 30, () => pad(cornered));
  assert.deepEqual([hero.x, hero.y], [16, 16], "a corner holds both axes");

  run(runner, 30, () => pad({ x: -0.7071, y: 0.7071 }));
  assert.equal(hero.x, 16, "still against the wall");
  assert.ok(hero.y > 16, "but it slid down it");
});

// --- combat --------------------------------------------------------------

/** A world with one slime standing `dx` to the hero's right. */
function slimeWorld(dx = 20, dy = 0, extra = {}) {
  const map = emptyTopdownMap("Arena");
  map.actors = [{ defId: "slime", x: 32 + dx, y: 32 + dy }];
  return testWorld({ maps: [map], ...extra });
}

test("a swing hits what is in the arc and misses what is behind", () => {
  const front = createRun(slimeWorld(20, 0));
  run(front, 4, (tick) => pad(RIGHT, { attack: tick < 2 }));
  assert.equal(front.state.actors[0].health, 1, "the slime in front took the blow");

  const behind = createRun(slimeWorld(-24, 0));
  // Face right, swing right: the slime behind is outside the arc.
  behind.step(STEP, pad(RIGHT));
  run(behind, 6, (tick) => pad(HOLD, { aim: RIGHT, attack: tick < 2 }));
  assert.equal(behind.state.actors[0].health, 2, "the one behind is untouched");
});

test("one swing hits a target once, however long it lives", () => {
  const runner = createRun(slimeWorld(20, 0));
  const slime = runner.state.actors[0];
  slime.health = 99;
  run(runner, 20, (tick) => pad(HOLD, { aim: RIGHT, attack: tick < 2 }));
  assert.equal(slime.health, 98, "the arc lives for ticks but strikes once");
});

test("the mercy window swallows the second hit, and a shove into a wall stops", () => {
  const map = emptyTopdownMap("Squeeze");
  // A slime pressed against the hero, so touch damage lands immediately.
  map.actors = [{ defId: "slime", x: 34, y: 32 }];
  const runner = createRun(testWorld({ maps: [map] }));
  const [hero] = runner.state.heroes;
  runner.step(STEP, pad(HOLD));
  assert.equal(hero.health, 2, "the touch cost a heart");
  assert.ok(hero.invuln > 0, "and started the mercy window");
  const during = hero.health;
  run(runner, 20, () => pad(HOLD));
  assert.equal(hero.health, during, "no chip damage inside the window — none at all");
  assert.equal(hero.x >= 16, true, "knockback into the wall stopped rather than tunnelling");
});

test("a hazard tile drips damage on its own timer", () => {
  const map = emptyTopdownMap("Spikes");
  for (let col = 1; col < 6; col += 1) map.tiles[2 * map.cols + col] = TOPDOWN_HAZARD;
  const runner = createRun(testWorld({ maps: [map] }));
  const [hero] = runner.state.heroes;
  assert.equal(runner.tileAt(2, 2), TOPDOWN_HAZARD);
  run(runner, 40, () => pad(HOLD));
  assert.equal(hero.health, 2, "one drip, not forty");
});

// --- rooms, doors and gates ----------------------------------------------

test("a locked door refuses without the key and opens with it", () => {
  const map = emptyTopdownMap("Vault");
  map.doors = [{ id: "d1", col: 2, row: 2, to: "", lock: "key" }];
  map.items = [{ defId: "", pickup: "key", x: 60, y: 32 }];
  const runner = createRun(testWorld({ maps: [map] }));
  const [hero] = runner.state.heroes;

  runner.step(STEP, pad(HOLD, { use: true }));
  assert.equal(runner.state.doors[0].open, false);
  assert.ok(runner.drainEvents().some((event) => event.type === "locked" && event.needs === "key"));

  run(runner, 40, () => pad(RIGHT));
  assert.equal(hero.keys, 1, "walked over the key");
  run(runner, 40, () => pad(LEFT));
  runner.step(STEP, pad(HOLD, { use: true }));
  assert.equal(runner.state.doors[0].open, true, "and the key opened the door");
  assert.equal(hero.keys, 0, "which spent it");
});

test("a clear-gate room seals while enemies live and opens when they die", () => {
  const map = emptyTopdownMap("Gauntlet");
  map.rooms = [{ id: "hall", col: 0, row: 0, cols: 20, rows: 15, gate: "clear" }];
  map.actors = [{ defId: "slime", x: 60, y: 32 }];
  map.doors = [{ id: "out", col: 18, row: 2, to: "hall", lock: "none" }];
  const runner = createRun(testWorld({ maps: [map] }));

  runner.step(STEP, pad(HOLD));
  assert.equal(runner.state.rooms[0].sealed, true, "standing in a gated room with enemies seals it");

  runner.state.actors[0].alive = false;
  runner.step(STEP, pad(HOLD));
  assert.equal(runner.state.rooms[0].sealed, false);
  assert.equal(runner.state.rooms[0].cleared, true);
  assert.equal(runner.state.doors[0].open, true, "clearing it opened the way on");
});

test("both camera models come out of one room list", () => {
  const flip = emptyTopdownMap("Screens");
  flip.cols = 40;
  flip.rows = 15;
  flip.tiles = Array.from({ length: 40 * 15 }, (unused, index) => {
    const col = index % 40;
    const row = Math.floor(index / 40);
    return col === 0 || row === 0 || col === 39 || row === 14 ? TOPDOWN_WALL : TOPDOWN_FLOOR;
  });
  flip.rooms = [
    { id: "west", col: 0, row: 0, cols: 20, rows: 15 },
    { id: "east", col: 20, row: 0, cols: 20, rows: 15 },
  ];
  flip.camera = { mode: "roomFlip", viewCols: 20, viewRows: 15, deadZoneW: 48, deadZoneH: 40 };
  const paged = createRun(testWorld({ maps: [flip] }));
  paged.step(STEP, pad(HOLD));
  assert.equal(paged.state.camera.x, 0, "the west screen");
  assert.equal(paged.state.roomId, "west");
  run(paged, 200, () => pad(RIGHT));
  assert.equal(paged.state.roomId, "east", "walking east changed rooms");
  assert.equal(paged.state.camera.x, 320, "and the camera snapped a whole screen");

  const open = emptyTopdownMap("Field");
  open.camera = { mode: "followXY", viewCols: 10, viewRows: 8, deadZoneW: 16, deadZoneH: 16 };
  const field = createRun(testWorld({ maps: [open] }));
  assert.equal(field.state.rooms.length, 1, "no rooms authored means one room");
  const before = field.state.camera.x;
  run(field, 120, () => pad(RIGHT));
  assert.ok(field.state.camera.x > before, "the follow camera tracked rather than snapped");
});

// --- enemies and waves ---------------------------------------------------

test("the behaviour registry ships the rules a document can name", () => {
  const names = topdownBehaviorNames();
  for (const wanted of ["still", "patrol", "chase", "flee", "wander", "charge", "orbit", "turret", "swarm"]) {
    assert.ok(names.includes(wanted), `${wanted} must be registered`);
  }
});

test("a chaser closes, and a solid prop blocks the way", () => {
  const chase = createRun(slimeWorld(120, 0));
  const slime = chase.state.actors[0];
  const startX = slime.x;
  run(chase, 90, () => pad(HOLD));
  assert.ok(slime.x < startX - 20, `the chaser closed (${startX} -> ${slime.x})`);

  const walled = emptyTopdownMap("Pillars");
  walled.actors = [{ defId: "statue", x: 48, y: 28 }];
  const runner = createRun(testWorld({ maps: [walled] }));
  const [hero] = runner.state.heroes;
  run(runner, 120, () => pad(RIGHT));
  assert.ok(hero.x + hero.w <= 48, `the statue blocked the hero (x=${hero.x})`);
});

test("waves spawn from a seeded table, capped, and the same seed repeats", () => {
  const arena = emptyTopdownMap("Last Stand");
  const build = (seed) => createRun(testWorld({
    maps: [arena],
    flavour: "horde",
    rules: { victory: "waves", seed, waves: { everyTicks: 30, count: 4, growth: 2, alive: 9, waves: 3, table: [{ defId: "slime", weight: 3 }, { defId: "turret", weight: 1 }] } },
  }));

  const first = build(99);
  run(first, 200);
  const kinds = first.state.actors.map((actor) => actor.defId).join(",");
  assert.ok(first.state.wave.index >= 3, "waves arrived on their timer");
  assert.ok(first.state.actors.length > 0 && first.state.actors.length <= 9, "the alive cap held");
  assert.ok(kinds.includes("slime"), "the weighted table favoured the common enemy");

  const same = build(99);
  run(same, 200);
  assert.equal(same.state.actors.map((actor) => actor.defId).join(","), kinds, "one seed, one night");

  const other = build(4242);
  run(other, 200);
  assert.notEqual(other.state.actors.map((actor) => actor.defId).join(","), kinds, "a different seed rolls differently");
});

test("clearing the room wins, and running out of lives loses", () => {
  const won = createRun(slimeWorld(20, 0));
  won.state.actors[0].health = 1;
  run(won, 10, (tick) => pad(HOLD, { aim: RIGHT, attack: tick < 2 }));
  assert.equal(won.state.outcome, "won");
  assert.ok(won.state.heroes[0].score >= 10, "the kill scored");

  const lost = createRun(testWorld({ hero: { maxHearts: 1, hearts: 1, lives: 1 } }));
  lost.state.heroes[0].alive = false;
  lost.state.heroes[0].lives = 0;
  lost.step(STEP, pad(HOLD));
  assert.equal(lost.state.outcome, "lost");
});

// --- the promises --------------------------------------------------------

const fingerprint = (runner) => JSON.stringify(runner.snapshot());

/** A world with something happening: enemies, a turret, items, dice. */
function promisesWorld() {
  const map = emptyTopdownMap("Everything");
  map.actors = [
    { defId: "slime", x: 120, y: 40 },
    { defId: "slime", x: 140, y: 120 },
    { defId: "turret", x: 200, y: 60 },
    { defId: "statue", x: 96, y: 96 },
  ];
  map.items = [{ pickup: "heart", x: 64, y: 64 }, { pickup: "damage", x: 96, y: 40 }];
  const world = testWorld({ maps: [map] });
  world.actors = world.actors.map((actor) =>
    actor.id === "slime" ? { ...actor, drop: "coin", dropChance: 0.5, behavior: "wander" } : actor);
  return world;
}

function promisesScript(tick) {
  return [{
    ...neutralTopdownInput(),
    move: tick < 60 ? RIGHT : tick < 120 ? DOWN : tick < 180 ? LEFT : UP,
    aim: tick % 40 < 20 ? RIGHT : DOWN,
    attack: tick % 25 === 0,
    cast: tick % 70 === 0,
    use: tick % 90 === 0,
  }];
}

test("two runs fed the same inputs agree bit for bit", () => {
  const first = createRun(promisesWorld());
  const second = createRun(promisesWorld());
  for (let tick = 0; tick < 400; tick += 1) {
    first.step(STEP, promisesScript(first.state.tick));
    second.step(STEP, promisesScript(second.state.tick));
  }
  assert.equal(fingerprint(first), fingerprint(second));
});

test("a snapshot restores exactly: the continuation is the same bits", () => {
  const runner = createRun(promisesWorld());
  run(runner, 120, promisesScript);
  const saved = JSON.parse(JSON.stringify(runner.snapshot()));
  run(runner, 150, promisesScript);
  const after = fingerprint(runner);
  runner.restore(saved);
  run(runner, 150, promisesScript);
  assert.equal(fingerprint(runner), after, "replaying from the snapshot lands on identical state");
});

test("a recorded run replays to the identical snapshot", () => {
  const world = promisesWorld();
  const recorder = createTopdownRecorder({ players: 1, meta: { world: world.name } });
  const runner = createRun(world, { players: 1 });
  for (let tick = 0; tick < 300; tick += 1) {
    const inputs = promisesScript(runner.state.tick);
    recorder.capture(inputs);
    runner.step(STEP, inputs);
  }
  const replayed = replayTopdownRun(world, JSON.parse(JSON.stringify(recorder.toJSON())), { dt: STEP });
  assert.equal(replayed.state.tick, runner.state.tick);
  assert.equal(fingerprint(replayed), fingerprint(runner));
});

test("documents round-trip through the format and hostile ones come out clamped", () => {
  const format = defineTopdownFormat();
  const document = newTopdownDocument(format, "Keep of Keys");
  assert.equal(document.name, "Keep of Keys");
  assert.equal(document.format, "arcade-topdown-world");
  const reparsed = format.decodeShare(format.encodeShare(document));
  assert.deepEqual(reparsed.maps[0].tiles, document.maps[0].tiles);
  const hostile = format.parse({ name: "Sly", flavour: "nonsense", maps: [{ rooms: [] }] });
  assert.equal(hostile.flavour, "quest");
  assert.equal(hostile.maps[0].rooms.length, 1, "the free-field repair survives the envelope");
});

test("no banned Math function and no clock is reachable from a step", () => {
  // The run is BUILT before the stubs go in, deliberately: normalization
  // mints ids through core/validate's uniqueId, which is allowed to reach
  // for crypto or the clock because it runs once, at construction, and
  // never inside a step. What must be clean is the step — that is the
  // claim co-op and replays actually rest on.
  const runner = createRun(promisesWorld());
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
    run(runner, 400, promisesScript);
    runner.restore(runner.snapshot());
    run(runner, 60, promisesScript);
    assert.ok(runner.state.tick > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
