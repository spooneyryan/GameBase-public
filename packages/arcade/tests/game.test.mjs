// A Game and the Levels that belong to it. The whole point of the shape is
// that the engine never learns about it, so most of what is checked here is
// that a Level comes back out exactly as self-contained as it went in.
import assert from "node:assert/strict";
import test from "node:test";
import {
  createWorld,
  emptyShmupGame,
  emptyLevel,
  gameLevel,
  gameLevels,
  gameWithLevel,
  idleInput,
  makeItem,
  normalizeShmupGame,
  normalizeLevel,
  GAME_MAX_LEVELS,
} from "../shmup/index.js";

test("a new game is one blank level, and the ship and the shelves belong to the game", () => {
  const game = emptyShmupGame("Skirmish");
  assert.equal(game.name, "Skirmish");
  assert.equal(game.levels.length, 1);
  assert.equal(game.rules.lives, 3);
  assert.ok(game.player.xSpeed > 0, "the ship is the game's");
  assert.ok(game.components.length >= 5, "the built-in components are the game's");
  assert.deepEqual(game.assets, []);
  // The level inside carries none of the shared parts.
  assert.equal(game.levels[0].player, undefined);
  assert.equal(game.levels[0].assets, undefined);
});

test("a plain level opens as a one-level game, carrying its ship and sprites up", () => {
  const asset = { id: "a1", name: "Ship", kind: "raster", width: 2, height: 2, pixels: ["#fff", "", "", "#fff"] };
  const level = normalizeLevel({
    ...emptyLevel("First Contact"),
    assets: [asset],
    player: { ...emptyLevel().player, xSpeed: 512 },
    items: [makeItem("scout", 900, 300, () => "s1")],
  });
  const game = normalizeShmupGame(level);
  assert.equal(game.name, "First Contact", "the level's name becomes the game's");
  assert.equal(game.levels.length, 1);
  assert.equal(game.player.xSpeed, 512, "its ship rose to the game");
  assert.equal(game.assets.length, 1, "and so did its sprites");
  assert.equal(game.levels[0].items.length, 1, "the items stayed with the level");
});

test("a level comes back out of a game whole, and the engine never knows the difference", () => {
  const asset = { id: "a1", name: "Ship", kind: "raster", width: 2, height: 2, pixels: ["#fff", "", "", "#fff"] };
  const game = normalizeShmupGame({
    name: "Two Sectors",
    player: { ...emptyLevel().player, ySpeed: 404 },
    assets: [asset],
    levels: [
      { ...emptyLevel("One"), length: 4000, items: [makeItem("scout", 900, 300, () => "s1")] },
      { ...emptyLevel("Two"), length: 7000, mode: "vertical", music: "track-2" },
    ],
  });
  const first = gameLevel(game, 0);
  assert.equal(first.name, "One");
  assert.equal(first.length, 4000, "its own length");
  assert.equal(first.player.ySpeed, 404, "the game's ship");
  assert.equal(first.assets.length, 1, "the game's sprites");
  assert.ok(first.components.length >= 5, "the game's components");
  const second = gameLevel(game, 1);
  assert.equal(second.mode, "vertical", "its own mode");
  assert.equal(second.music, "track-2", "its own music");
  assert.equal(second.assets.length, 1, "the same shared sprites");
  assert.equal(gameLevel(game, 9), null, "no such level");
  // The join is real: a spliced level runs.
  const world = createWorld(first);
  world.step(1 / 60, idleInput());
  assert.equal(world.state.enemies.length, 1);
  // And every level at once is what an export writes.
  assert.equal(gameLevels(game).length, 2);
  assert.ok(gameLevels(game).every((level) => level.assets.length === 1 && level.player.ySpeed === 404));
});

test("saving a level back strips what the game owns, so the ship has one home", () => {
  const game = emptyShmupGame("Skirmish");
  const edited = { ...gameLevel(game, 0), length: 5000, player: { ...game.player, xSpeed: 999 }, items: [makeItem("scout", 100, 100, () => "s")] };
  const next = gameWithLevel(game, 0, edited);
  assert.equal(next.levels[0].length, 5000, "the level's own change stuck");
  assert.equal(next.levels[0].items.length, 1);
  assert.equal(next.levels[0].player, undefined, "the ship did not fork into the level");
  assert.equal(next.player.xSpeed, game.player.xSpeed, "and the game's ship is unchanged by a level save");
  // Out of range appends, which is how a level is added.
  const added = gameWithLevel(next, 9, { ...emptyLevel("Sector 2"), length: 1600 });
  assert.equal(added.levels.length, 2);
  assert.equal(added.levels[1].name, "Sector 2");
});

test("nonsense normalizes rather than throwing, and a game is capped", () => {
  const blank = normalizeShmupGame(null);
  assert.equal(blank.name, "Untitled Game");
  assert.equal(blank.levels.length, 1, "a game with no levels opens on a blank one");
  assert.equal(normalizeShmupGame({ levels: [], rules: { lives: -4 } }).rules.lives, 1, "at least one life");
  assert.equal(normalizeShmupGame({ name: 42, levels: [] }).name, "Untitled Game");
  const many = normalizeShmupGame({ levels: Array.from({ length: GAME_MAX_LEVELS + 20 }, (_, i) => emptyLevel(`S${i}`)) });
  assert.equal(many.levels.length, GAME_MAX_LEVELS);
});
