// The 2DRunNJump contract: the grid encoding, the hostile-input stance, and
// the document round trip.

import test from "node:test";
import assert from "node:assert/strict";

import { defineFields } from "../core/fields.js";

import { packGrid, unpackGrid, normalizeTileset, defaultTileset, tileSurfaceAt } from "../runnjump/tiles.js";
import {
  FEEL_PRESETS,
  AIM_FIELD_GROUP,
  PAD_ACTIONS,
  PAD_STICKS,
  actorPalette,
  blankLevel,
  defaultActors,
  emptyGame,
  neutralInput,
  normalizeFeel,
  normalizeGame,
} from "../runnjump/contract.js";
import { defineGameFormat, newGameDocument } from "../runnjump/document.js";

// -- run-length encoding --

test("a 200x15 map round-trips through the encoding", () => {
  const cells = new Array(200 * 15).fill(0);
  // A floor, a few columns, a scattering of coins-ish values.
  for (let col = 0; col < 200; col += 1) cells[14 * 200 + col] = 1;
  for (let row = 8; row < 14; row += 1) cells[row * 200 + 60] = 1;
  for (let col = 20; col < 200; col += 37) cells[5 * 200 + col] = 13;
  const packed = packGrid(cells);
  assert.ok(packed.length < cells.length / 4, `packed to ${packed.length} numbers`);
  assert.deepEqual(unpackGrid(packed, cells.length), cells);
});

test("unpacking hostile pairs cannot overrun or under-fill", () => {
  assert.deepEqual(unpackGrid([1, 1e9], 4), [1, 1, 1, 1]);   // count capped to fit
  assert.deepEqual(unpackGrid([7, 2], 4), [7, 7, 0, 0]);     // shortfall zero-filled
  assert.deepEqual(unpackGrid([9999, 2, -3, 2], 4), [1023, 1023, 0, 0]); // values clamped
  assert.deepEqual(unpackGrid([], 3), [0, 0, 0]);
});

// -- tiles --

test("the built-in tileset holds its indices and its zero is air", () => {
  const tileset = defaultTileset(16);
  assert.equal(tileset.tiles[0].shape, "empty");
  assert.equal(tileset.tiles[1].shape, "solid");
  assert.equal(tileset.tiles[2].shape, "oneWay");
  assert.equal(tileset.tiles[3].shape, "ladder");
  assert.equal(tileset.tiles[5].shape, "slope");
  // 45 up-right: floor at the bottom on the left edge, at the top on the right.
  assert.equal(tileSurfaceAt(tileset.tiles[5], 0, 16), 16);
  assert.equal(tileSurfaceAt(tileset.tiles[5], 15, 16), 0);
});

test("a tileset whose zero blocks is corrected to air", () => {
  const tileset = normalizeTileset({ tiles: [{ shape: "solid" }, { shape: "solid" }] });
  assert.equal(tileset.tiles[0].shape, "empty");
  assert.equal(tileset.tiles[1].shape, "solid");
});

// -- feel --

test("presets are complete and normalizeFeel lays explicit values over one", () => {
  for (const preset of Object.values(FEEL_PRESETS)) {
    for (const key of Object.keys(FEEL_PRESETS.classic)) {
      assert.ok(Number.isFinite(preset[key]), `${key} in every preset`);
    }
  }
  const feel = normalizeFeel({ preset: "floaty", jumpSpeed: 500 });
  assert.equal(feel.preset, "floaty");
  assert.equal(feel.jumpSpeed, 500);
  assert.equal(feel.gravity, FEEL_PRESETS.floaty.gravity);
  // Garbage numbers fall back to the preset; hostile ones are clamped.
  const hostile = normalizeFeel({ jumpSpeed: 1e9, coyoteTime: NaN });
  assert.equal(hostile.jumpSpeed, 900);
  assert.equal(hostile.coyoteTime, FEEL_PRESETS.classic.coyoteTime);
});

// -- the game --

test("an empty game is playable on paper: level, spawn, built-ins", () => {
  const game = emptyGame("Proof");
  assert.equal(game.levels.length, 1);
  assert.ok(game.levels[0].spawns.length >= 1);
  assert.ok(game.actors.some((def) => def.id === "walker"));
  assert.ok(game.tilesets.some((tileset) => tileset.id === "tileset-basic"));
  for (const entry of actorPalette()) {
    assert.ok(game.actors.some((def) => def.id === entry.defId), `${entry.defId} exists`);
  }
});

test("a hostile document is clamped, not trusted", () => {
  const game = normalizeGame({
    name: "x".repeat(500),
    tileSize: 9999,
    rules: { lives: -5 },
    player: { abilities: { jumpCount: 99 }, feel: { gravity: 1e12 }, health: { model: "nonsense" } },
    levels: [{
      cols: 1e9, rows: -3,
      tiles: { rle: [1, 1e12] },
      actors: [{ defId: "walker", x: 1e9, y: -1e9 }, { nope: true }, null],
      spawns: [{ x: -50, y: 1e9 }],
      camera: { mode: "sideways", viewCols: 1e6 },
      timeLimit: 1e9,
    }],
    actors: [{ id: "walker", hp: 1e9, behaviors: [{ type: "patrol", speed: 1e9 }, { bad: 1 }] }],
  });
  assert.equal(game.name.length, 80);
  assert.equal(game.tileSize, 32);
  assert.equal(game.rules.lives, 1);
  assert.equal(game.player.abilities.jumpCount, 4);
  assert.equal(game.player.health.model, "power");
  const level = game.levels[0];
  assert.equal(level.cols, 1000);
  assert.equal(level.rows, 6);
  assert.equal(level.camera.mode, "followX");
  assert.equal(level.actors.length, 1);
  assert.ok(level.actors[0].x <= level.cols * 32 + 32 * 4);
  // The tweaked walker REPLACED the built-in rather than sitting beside it.
  assert.equal(game.actors.filter((def) => def.id === "walker").length, 1);
  assert.equal(game.actors.find((def) => def.id === "walker").hp, 999);
  assert.equal(game.actors.find((def) => def.id === "walker").behaviors.length, 1);
});

test("a game round-trips through its format", () => {
  const format = defineGameFormat();
  const document = newGameDocument(format, "Round Trip");
  const level = blankLevel("Painted", { cols: 24, rows: 12 });
  const game = normalizeGame({ ...document, levels: [level] });
  const reopened = format.parse(JSON.parse(format.serialize(format.parse(game))));
  const strip = ({ format: tag, savedAt, version, ...body }) => body;
  assert.deepEqual(strip(reopened), strip(format.parse(game)));
  assert.throws(() => format.parse({ format: "arcade-shmup-level", version: 1 }));
});

// -- input --

test("the input is the named booleans in wire order, then the sticks", () => {
  // The title said "eight" for as long as there were eleven. What the test
  // actually pins is the ORDER, which is the part that is format rather than
  // taste: `net/input-log` stores both lists positionally.
  const input = neutralInput();
  assert.deepEqual(Object.keys(input), [...PAD_ACTIONS, ...PAD_STICKS]);
  for (const name of PAD_ACTIONS) assert.equal(input[name], false, name);
});

test("a neutral input has both sticks centred, and they are its own objects", () => {
  const input = neutralInput();
  for (const name of PAD_STICKS) assert.deepEqual(input[name], { x: 0, y: 0 }, name);
  // Two calls must not hand out the same vector: a game mutating one player's
  // move would otherwise move everybody, and the bug would look like a desync.
  const other = neutralInput();
  assert.notEqual(input.move, other.move);
});

test("the boolean list did not move when the sticks arrived", () => {
  // The append-only rule, as a ratchet. Reordering or removing any of these
  // silently invalidates every recording ever made, because a log stores the
  // POSITION of an action and looks it up by name on the way out.
  assert.deepEqual([...PAD_ACTIONS].slice(0, 11), [
    "left", "right", "up", "down", "jump", "run", "fire", "action",
    "satCCW", "satCW", "satLock",
  ]);
  assert.deepEqual([...PAD_STICKS].slice(0, 2), ["move", "aim"]);
});

test("the built-in actor list never loses an id", () => {
  // The ratchet: ids may be added, never removed or renamed. This list is the
  // contract a placed level references; extend it deliberately when the
  // library grows, and never shrink it.
  const ids = defaultActors().map((def) => def.id);
  for (const required of ["walker", "ledge-walker", "coin", "goal", "checkpoint"]) {
    assert.ok(ids.includes(required), required);
  }
});

test("an attract demo rides the document; garbage does not", async () => {
  const { createStageRecorder, replayStage } = await import("../runnjump/replay.js");
  const { createStage } = await import("../runnjump/world.js");
  const game = normalizeGame({});
  const recorder = createStageRecorder({ players: 1, meta: {} });
  const live = createStage(game, { players: 1 });
  for (let i = 0; i < 120; i += 1) {
    const inputs = [{ ...neutralInput(), right: i % 3 !== 0, jump: i % 30 < 6 }];
    recorder.capture(inputs);
    live.step(1 / 60, inputs);
  }
  const carried = normalizeGame({ ...game, attract: { levelIndex: 0, log: recorder.toJSON() } });
  assert.ok(carried.attract, "the recording survived normalization");
  assert.equal(carried.attract.log.steps, 120);
  // And it still replays to the same run after the round trip.
  const replayed = replayStage(carried, carried.attract.log);
  assert.equal(JSON.stringify(replayed.snapshot()), JSON.stringify(live.snapshot()));

  for (const junk of [undefined, null, 42, { log: null }, { log: { format: "nope" } },
    { log: { format: "arcade-input-log", actions: [], frames: [], steps: 5 } },
    { log: { format: "arcade-input-log", actions: ["a"], frames: [], steps: 0 } }]) {
    assert.equal(normalizeGame({ attract: junk }).attract, null, JSON.stringify(junk));
  }
});

test("a rewound recording replays the run that actually happened", async () => {
  const { createStageRecorder, replayStage } = await import("../runnjump/replay.js");
  const { createStage } = await import("../runnjump/world.js");
  const game = normalizeGame({});
  const stage = createStage(game, { players: 1 });
  const recorder = createStageRecorder({ players: 1 });
  const padAt = (tick) => [{ ...neutralInput(), right: tick % 7 !== 0, jump: tick % 20 < 5 }];

  // Play 90, then rewind 30 the way a scrubbing playtest does -- restore the
  // stage AND the tape, or the two are recording different games.
  const snaps = new Map();
  for (let i = 0; i < 90; i += 1) {
    if (i % 10 === 0) snaps.set(stage.state.tick, stage.snapshot());
    recorder.capture(padAt(i));
    stage.step(1 / 60, padAt(i));
  }
  stage.restore(snaps.get(60));
  recorder.rewindTo(stage.state.tick);
  assert.equal(recorder.steps, 60, "the tape rewound with the world");

  // Carry on with DIFFERENT inputs, so a stale tail would be visible.
  for (let i = 0; i < 40; i += 1) {
    const pads = [{ ...neutralInput(), left: true }];
    recorder.capture(pads);
    stage.step(1 / 60, pads);
  }

  const log = recorder.toJSON();
  assert.equal(log.steps, 100, "no phantom steps from the discarded 30");
  const replayed = replayStage(game, log);
  assert.equal(
    JSON.stringify(replayed.snapshot()),
    JSON.stringify(stage.snapshot()),
    "the recording is the run",
  );
});

test("an attract demo from a newer build is refused, not thrown at", async () => {
  const { INPUT_LOG_VERSION } = await import("../net/input-log.js");
  const { createStageRecorder } = await import("../runnjump/replay.js");
  const { createInputPlayer } = await import("../net/input-log.js");
  const recorder = createStageRecorder({ players: 1 });
  for (let i = 0; i < 90; i += 1) recorder.capture([neutralInput()]);
  const log = recorder.toJSON();

  // The version this build plays survives.
  assert.ok(normalizeGame({ attract: { levelIndex: 0, log } }).attract);

  // One from the future is dropped by the document, BEFORE anything tries to
  // play it -- createInputPlayer throws on that log, and the one consumer
  // that matters boots straight into attract mode with no handler.
  const future = { ...log, version: INPUT_LOG_VERSION + 1 };
  assert.throws(() => createInputPlayer(future), /newer version/,
    "the throw this guard exists to prevent");
  assert.equal(normalizeGame({ attract: { levelIndex: 0, log: future } }).attract, null);
});

test("the tileset's indices are a ratchet: appended, never moved", async () => {
  // Grids reference tiles by POSITION, so every level ever painted depends
  // on these staying put. This is the guard that makes appending safe and
  // reordering loud.
  const { defaultTileset } = await import("../runnjump/tiles.js");
  const tiles = defaultTileset(16).tiles;
  const expected = [
    "empty", "solid", "oneWay", "ladder", "hazard", "slope", "slope",
    "slope", "slope", "slope", "slope", "liquid", "bounce", "breakable",
    "conveyor", "conveyor", "solid", "solid", "solid", "solid", "solid",
  ];
  expected.forEach((shape, index) => {
    assert.equal(tiles[index]?.shape, shape, `index ${index} is ${shape}`);
  });
  assert.ok(tiles.length >= expected.length, "tiles may be added past the end");
  // The scenery tiles are told apart by tint, which is presentation only --
  // nothing in the simulation may read it.
  assert.equal(tiles[18].tint, 210, "hill");
  assert.equal(tiles[19].tint, 120, "foliage");
  assert.equal(tiles[20].tint, 260, "far tower");
});

test("the aim is authorable: its rows define through core/fields", () => {
  // Without this the feature is a word an author has to already know and type
  // into a JSON file, which for a construction set is not a feature.
  const fields = defineFields([AIM_FIELD_GROUP]);
  assert.deepEqual(fields.all.map((field) => field.key), ["aimSource", "aimResolution"]);
  for (const field of fields.all) {
    assert.equal(field.type, "enum", field.key);
    assert.ok(field.options.length > 0, `${field.key} offers something to pick`);
  }
});

test("the aim rows bind to the weapon, the way the feel rows bind to the feel", () => {
  const game = normalizeGame({ player: { weapon: { aimSource: "stick", aimResolution: "four" } } });
  const fields = defineFields([AIM_FIELD_GROUP]);
  assert.equal(fields.read(game.player.weapon, "aimSource"), "stick");
  assert.equal(fields.read(game.player.weapon, "aimResolution"), "four");
  // And a default game reads as the default, which is the compatibility claim
  // stated where an author would see it.
  assert.equal(fields.read(normalizeGame({}).player.weapon, "aimSource"), "facing");
});

test("a garbage aim source coerces to facing rather than through", () => {
  const fields = defineFields([AIM_FIELD_GROUP]);
  assert.equal(fields.coerce("aimSource", "telepathy"), "facing");
  assert.equal(fields.coerce("aimResolution", "twelve"), "eight");
  // The same answer the normalizer gives, which is the point of writing the
  // options once: a picker that offers something the document would reject is
  // how an editor and its format drift apart.
  assert.equal(normalizeGame({ player: { weapon: { aimSource: "telepathy" } } }).player.weapon.aimSource, "facing");
});

test("the resolution row hides itself when there is nothing to gate", () => {
  const row = AIM_FIELD_GROUP.fields.find((field) => field.key === "aimResolution");
  assert.equal(row.when({ aimSource: "facing" }), false, "facing has one direction a side");
  assert.equal(row.when({ aimSource: "stick" }), true);
  assert.equal(row.when({ aimSource: "move" }), true);
});
