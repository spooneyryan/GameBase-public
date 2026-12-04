// The three proof games, which are what docs/TOPDOWN.md calls done.
//
// The claim under test is the architecture bet: **one module, three
// flavours, differing in data rather than in kind**. So these tests do not
// re-check movement or combat — the module suite does that — they check
// that each flavour PLAYS: that its world builds, its rules reach their
// own ending, and the parts unique to it (a seeded floor, a spell that
// survives a save, waves that grow, upgrades that stack) actually work.
//
// Where a sample needs the hero somewhere specific, the test puts them
// there rather than driving them across the map. Proving the dungeon is
// winnable is the point; proving a script can walk it is not, and a
// pathfinding test would only be testing the test.

import test from "node:test";
import assert from "node:assert/strict";
import {
  TOPDOWN_WALL,
  createRun,
  defineTopdownFormat,
  generateTopdownFloor,
  neutralTopdownInput,
  normalizeTopdownWorld,
  sampleKeepOfKeys,
  sampleLastStand,
  sampleTheDeep,
  topdownSamples,
} from "../topdown/index.js";

const STEP = 1 / 60;

function run(runner, ticks, inputsAt) {
  for (let index = 0; index < ticks; index += 1) {
    runner.step(STEP, inputsAt ? inputsAt(runner.state.tick) : []);
  }
}

const frame = (extra = {}) => [{ ...neutralTopdownInput(), ...extra }];

/** Walkable cells reachable from a start, by flood fill. */
function reachableFrom(map, startCol, startRow) {
  const seen = new Set();
  const queue = [[startCol, startRow]];
  while (queue.length > 0) {
    const [col, row] = queue.pop();
    const key = row * map.cols + col;
    if (seen.has(key)) continue;
    if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) continue;
    if (map.tiles[key] === TOPDOWN_WALL) continue;
    seen.add(key);
    queue.push([col + 1, row], [col - 1, row], [col, row + 1], [col, row - 1]);
  }
  return seen;
}

// --- the three build and normalize ---------------------------------------

test("all three samples are legal documents and name their flavours", () => {
  const listed = topdownSamples();
  assert.deepEqual(listed.map((entry) => entry.flavour), ["quest", "crawl", "horde"]);
  for (const entry of listed) {
    const world = normalizeTopdownWorld(entry.build());
    assert.equal(world.flavour, entry.flavour);
    assert.ok(world.maps.length >= 1, `${entry.id} has a map`);
    assert.ok(world.actors.length > 0, `${entry.id} has a bestiary`);
    // Idempotence: a sample that changes when normalized twice is a sample
    // that would drift the first time it was saved.
    assert.deepEqual(normalizeTopdownWorld(world), world, `${entry.id} normalizes idempotently`);
  }
});

// --- Keep of Keys: the quest ---------------------------------------------

test("Keep of Keys pages between screens and gates its vault", () => {
  const runner = createRun(sampleKeepOfKeys());
  runner.step(STEP, frame());
  assert.equal(runner.state.roomId, "hall");
  assert.equal(runner.state.camera.x, 0, "the west screen");

  // The vault gate seals only once a hero is inside it with enemies alive.
  const [hero] = runner.state.heroes;
  hero.x = 470;
  hero.y = 112;
  runner.step(STEP, frame());
  assert.equal(runner.state.roomId, "vault");
  assert.equal(runner.state.camera.x, 320, "and the camera snapped a screen");
  const vault = runner.state.rooms.find((room) => room.id === "vault");
  assert.equal(vault.sealed, true, "the guards seal the vault behind you");

  // Clear it and the way opens — the classic contract.
  for (const actor of runner.state.actors) if (actor.kind === "enemy") actor.alive = false;
  runner.step(STEP, frame());
  assert.equal(vault.cleared, true);
  assert.equal(runner.state.outcome, "won", "clearAll ends the quest");
});

test("the vault's key is a real lock, not a decoration", () => {
  const runner = createRun(sampleKeepOfKeys());
  const [hero] = runner.state.heroes;
  hero.x = 316;
  hero.y = 112;
  runner.step(STEP, frame({ use: true }));
  assert.equal(runner.state.doors[0].open, false, "no key, no entry");

  hero.keys = 1;
  runner.step(STEP, frame({ use: false }));
  runner.step(STEP, frame({ use: true }));
  assert.equal(runner.state.doors[0].open, true);
  assert.equal(hero.keys, 0, "and it spent the key");
});

// --- The Deep: the crawl -------------------------------------------------

test("a generated floor is connected by construction and reproduces from its seed", () => {
  const floor = generateTopdownFloor({ seed: 1234, cols: 40, rows: 28, enemies: [{ defId: "slime" }], density: 1 });
  const spawnCol = Math.floor(floor.spawn.x / floor.tile);
  const spawnRow = Math.floor(floor.spawn.y / floor.tile);
  const reachable = reachableFrom(floor, spawnCol, spawnRow);
  assert.ok(reachable.size > 60, `the floor has room to walk (${reachable.size} cells)`);

  // The property that matters: the stairs are never walled off.
  const stairs = floor.doors[0];
  assert.ok(stairs, "the floor has a stairway");
  assert.ok(reachable.has(stairs.row * floor.cols + stairs.col), "and it is reachable from the spawn");

  // Every placed enemy stands somewhere a body could stand.
  for (const placement of floor.actors) {
    const col = Math.floor(placement.x / floor.tile);
    const row = Math.floor(placement.y / floor.tile);
    assert.notEqual(floor.tiles[row * floor.cols + col], TOPDOWN_WALL, "an enemy is not inside a wall");
  }

  const twin = generateTopdownFloor({ seed: 1234, cols: 40, rows: 28, enemies: [{ defId: "slime" }], density: 1 });
  assert.deepEqual(twin.tiles, floor.tiles, "one seed, one floor");
  assert.deepEqual(twin.actors, floor.actors, "down to where everything stands");

  const other = generateTopdownFloor({ seed: 9999, cols: 40, rows: 28, enemies: [{ defId: "slime" }], density: 1 });
  assert.notDeepEqual(other.tiles, floor.tiles, "a different seed is a different night");
});

test("The Deep descends two floors and its stairway ends the run", () => {
  const world = sampleTheDeep(2026);
  const runner = createRun(world);
  assert.equal(runner.state.mapIndex, 0);
  assert.ok(runner.state.actors.length > 0, "the floor is populated");

  // Stand on the first floor's stairs and take them.
  const first = runner.map;
  const stairs = first.doors[0];
  const [hero] = runner.state.heroes;
  hero.x = stairs.col * first.tile;
  hero.y = stairs.row * first.tile;
  runner.step(STEP, frame({ use: true }));
  assert.equal(runner.state.mapIndex, 1, "the stairs led down rather than ending it");
  assert.equal(runner.map.name, "The Deep, second floor");

  // And the second floor's stairs finish the crawl.
  const second = runner.map;
  const exit = second.doors[0];
  const [below] = runner.state.heroes;
  below.x = exit.col * second.tile;
  below.y = exit.row * second.tile;
  runner.step(STEP, frame({ use: false }));
  runner.step(STEP, frame({ use: true }));
  assert.equal(runner.state.outcome, "won", "the last stairway wins the crawl");
});

test("The Deep's wand is a real pattern, and it survives being saved", () => {
  const world = sampleTheDeep(11);
  const normalized = normalizeTopdownWorld(world);
  assert.equal(normalized.patterns.length, 1, "the spell is part of the document");
  assert.equal(normalized.patterns[0].id, "wand");
  assert.equal(normalized.hero.patternId, "wand", "and the hero is holding it");

  // Through the document format and back — the round trip that would have
  // silently dropped the spell before `patterns` joined the contract.
  const format = defineTopdownFormat();
  const reloaded = format.parse(world);
  assert.equal(reloaded.patterns.length, 1, "a saved world keeps its spells");

  // Cast it: the wand emits pattern projectiles, not the plain fallback bolt.
  // Held, not tapped: a pattern is a continuous emitter and its own fire
  // rate is its cooldown.
  const runner = createRun(reloaded);
  run(runner, 30, () => frame({ cast: true, aim: { x: 1, y: 0 } }));
  assert.ok(runner.state.shots.some((shot) => !shot.hostile), "the wand threw the hero's own shots");
});

// --- Last Stand: the horde -----------------------------------------------

test("Last Stand's waves arrive, grow, and stay under the cap", () => {
  const runner = createRun(sampleLastStand(31337));
  assert.equal(runner.state.actors.length, 0, "an empty arena, before the first wave");
  // The scheduler is what is under test, not survival — and a horde
  // standing on a motionless hero ends the run in under a minute, which
  // is the first draft of this test finding out that the horde works.
  runner.state.heroes[0].invuln = 1e9;

  run(runner, 400, () => frame());
  const firstWave = runner.state.actors.filter((actor) => actor.alive).length;
  assert.equal(runner.state.wave.index, 1);
  assert.ok(firstWave >= 3, `the first wave arrived (${firstWave})`);

  run(runner, 1800, () => frame());
  assert.equal(runner.state.outcome, "", "still playing, so the count below means what it says");
  assert.ok(runner.state.wave.index >= 5, `the waves kept coming (${runner.state.wave.index})`);
  assert.ok(
    runner.state.actors.filter((actor) => actor.alive).length <= 40,
    "and the alive cap held, which is the entity-scale decision made real",
  );
});

test("Last Stand ends when its wave count is met, and upgrades stack", () => {
  const world = sampleLastStand(555);
  // Ten waves at six seconds apart is a minute of play; the test wants the
  // ending, not the wait, so it shortens the timer rather than the rules.
  world.rules.waves = { ...world.rules.waves, everyTicks: 30, waves: 4, count: 1, growth: 0 };
  const runner = createRun(world);
  const [hero] = runner.state.heroes;
  hero.invuln = 100000; // the wave counter is what is under test, not survival
  run(runner, 200, () => frame());
  assert.equal(runner.state.outcome, "won", "meeting the wave count wins");

  // The horde's whole progression: pickups that stack rather than replace.
  const upgrades = createRun(sampleLastStand(2));
  const [fighter] = upgrades.state.heroes;
  fighter.x = 130;
  fighter.y = 120;
  run(upgrades, 2, () => frame());
  assert.equal(fighter.upgrades.damage, 1, "walked over the damage upgrade");
  fighter.x = 370;
  fighter.y = 260;
  run(upgrades, 2, () => frame());
  assert.deepEqual(
    { damage: fighter.upgrades.damage, speed: fighter.upgrades.speed },
    { damage: 1, speed: 1 },
    "a second upgrade adds rather than replaces",
  );
});

// --- the bet -------------------------------------------------------------

test("all three flavours run on one engine, and each ends its own way", () => {
  // The architecture claim, stated as a test: three worlds, one createRun,
  // three different endings reached through three different rules.
  const quest = createRun(sampleKeepOfKeys());
  for (const actor of quest.state.actors) if (actor.kind === "enemy") actor.alive = false;
  quest.step(STEP, frame());
  assert.equal(quest.state.outcome, "won", "clearAll");

  const crawl = createRun(sampleTheDeep(5));
  crawl.state.heroes[0].alive = false;
  crawl.state.heroes[0].lives = 0;
  crawl.step(STEP, frame());
  assert.equal(crawl.state.outcome, "lost", "and the same engine can lose");

  const horde = createRun(sampleLastStand(6));
  assert.equal(horde.state.outcome, "");
  assert.equal(horde.world.rules.victory, "waves", "three rules, one step function");
});
