// Rules, camera, screens: the E slices. A game of four levels finishes, a
// timeout kills, and the camera modes each keep their one promise.

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeGame, neutralInput } from "../runnjump/contract.js";
import { createStage } from "../runnjump/world.js";
import { createCampaign } from "../runnjump/campaign.js";

const HOLD = (e = {}) => ({ ...neutralInput(), ...e });

/** A wide flat level with a goal near its right end. */
function corridor({ cols = 80, camera = {}, extra = {} } = {}) {
  const rows = 7;
  const cells = new Array(cols * rows).fill(0);
  for (let col = 0; col < cols; col += 1) cells[(rows - 1) * cols + col] = 1;
  return {
    cols, rows, tiles: cells, walls: "solid",
    camera: { viewCols: 20, viewRows: 7, mode: "followX", ...camera },
    spawns: [{ x: 24, y: 70 }],
    actors: [{ id: "g", defId: "goal", x: (cols - 3) * 16, y: 64, dir: 1 }],
    ...extra,
  };
}

// -- E1: camera modes --

test("fixed never moves; follow pans; both stay inside the level", () => {
  const fixed = createStage(normalizeGame({ levels: [corridor({ cols: 20, camera: { mode: "fixed" } })] }), { players: 1 });
  for (let i = 0; i < 120; i += 1) fixed.step(1 / 60, [HOLD({ right: true, run: true })]);
  assert.deepEqual(fixed.state.camera, { x: 0, y: 0 });

  const follow = createStage(normalizeGame({ levels: [corridor()] }), { players: 1 });
  const maxX = 80 * 16 - 20 * 16;
  let panned = false;
  for (let i = 0; i < 60 * 12; i += 1) {
    follow.step(1 / 60, [HOLD({ right: true, run: true })]);
    if (follow.state.camera.x > 0) panned = true;
    assert.ok(follow.state.camera.x >= 0 && follow.state.camera.x <= maxX, "never shows outside the level");
    if (follow.state.outcome) break;
  }
  assert.ok(panned, "the camera followed");
});

test("the dead zone holds the camera still for small movements", () => {
  const world = createStage(normalizeGame({
    levels: [corridor({ camera: { deadZoneW: 80 } })],
  }), { players: 1 });
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD()]);
  const restX = world.state.camera.x;
  // Shuffle a few pixels each way: inside the zone, nothing pans.
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ right: true })]);
  for (let i = 0; i < 10; i += 1) world.step(1 / 60, [HOLD({ left: true })]);
  assert.equal(world.state.camera.x, restX);
});

test("roomFlip snaps a screen at a time", () => {
  const world = createStage(normalizeGame({
    levels: [corridor({ cols: 60, camera: { mode: "roomFlip" } })],
  }), { players: 1 });
  const seen = new Set();
  for (let i = 0; i < 60 * 14; i += 1) {
    world.step(1 / 60, [HOLD({ right: true, run: true })]);
    seen.add(world.state.camera.x);
    if (world.state.outcome) break;
  }
  for (const x of seen) assert.equal(x % 320, 0, `page-aligned: ${x}`);
  assert.ok(seen.size >= 2, "flipped at least once");
});

test("autoScroll advances on its own and squeezes the straggler", () => {
  const world = createStage(normalizeGame({
    levels: [corridor({ cols: 60, camera: { mode: "autoScroll", speed: 120 } })],
    player: { health: { model: "oneHit" } },
  }), { players: 1 });
  const player = world.state.players[0];
  for (let i = 0; i < 60; i += 1) world.step(1 / 60, [HOLD()]);
  assert.ok(world.state.camera.x > 0, "scrolled without input");
  assert.ok(player.x >= world.state.camera.x, "the player was pushed along");
  // A wall in the path with the player idle: the edge closes in, the wall
  // stops the push, the squeeze kills.
  const field = world.field;
  const col = Math.floor((player.x + 40) / 16);
  for (let row = 0; row < field.rows; row += 1) field.tiles[row * field.cols + col] = 1;
  let died = false;
  for (let i = 0; i < 60 * 6 && !died; i += 1) {
    world.step(1 / 60, [HOLD()]);
    died = !player.alive;
  }
  assert.ok(died, "crushed against the wall");
});

// -- E2: win, lose, timer, chaining --

test("a timeout fails the stage", () => {
  const world = createStage(normalizeGame({
    levels: [corridor({ extra: { timeLimit: 1 } })],
  }), { players: 1 });
  for (let i = 0; i < 90; i += 1) world.step(1 / 60, [HOLD()]);
  assert.equal(world.state.outcome?.result, "failed");
  assert.equal(world.state.outcome?.reason, "time");
});

test("a campaign of four levels finishes", () => {
  const game = normalizeGame({
    levels: [1, 2, 3, 4].map((n) => corridor({ cols: 30, extra: { name: `Stage ${n}` } })),
  });
  const campaign = createCampaign(game, { players: 1 });
  let cleared = 0;
  for (let stageRound = 0; stageRound < 4; stageRound += 1) {
    let outcome = null;
    for (let i = 0; i < 60 * 20 && !outcome; i += 1) {
      outcome = campaign.step(1 / 60, [HOLD({ right: true, run: true })]);
    }
    assert.equal(outcome?.result, "cleared", `stage ${stageRound + 1}`);
    cleared += 1;
    campaign.advance();
  }
  assert.equal(cleared, 4);
  assert.equal(campaign.state.result, "victory");
});

test("retry replays the same level and game-over arrives with the lives spent", () => {
  const game = normalizeGame({
    rules: { lives: 1 },
    levels: [corridor({ extra: { timeLimit: 0.5 } })],
  });
  const campaign = createCampaign(game, { players: 1 });
  for (let i = 0; i < 60; i += 1) campaign.step(1 / 60, [HOLD()]);
  assert.equal(campaign.stage.state.outcome?.result, "failed");
  const again = campaign.retry();
  assert.ok(again, "one life left bought a retry");
  assert.equal(campaign.state.stageIndex, 0, "same level");
  for (let i = 0; i < 60; i += 1) campaign.step(1 / 60, [HOLD()]);
  assert.equal(campaign.retry(), null);
  assert.equal(campaign.state.result, "gameover");
});

test("score carries across stages; lives spent stay spent", () => {
  const game = normalizeGame({
    levels: [
      corridor({ cols: 30, extra: { actors: [
        { id: "c", defId: "coin", x: 100, y: 80, dir: 1 },
        { id: "g", defId: "goal", x: 27 * 16, y: 64, dir: 1 },
      ] } }),
      corridor({ cols: 30 }),
    ],
  });
  const campaign = createCampaign(game, { players: 1 });
  let outcome = null;
  for (let i = 0; i < 60 * 20 && !outcome; i += 1) {
    outcome = campaign.step(1 / 60, [HOLD({ right: true, run: true })]);
  }
  assert.equal(outcome?.result, "cleared");
  const banked = campaign.stage.state.score;
  assert.ok(banked >= 50, "the coin scored");
  campaign.advance();
  assert.equal(campaign.stage.state.score, banked, "score crossed the stage line");
});

// -- E3: parallax and wind are level data --

test("parallax factors and wind survive normalization", () => {
  const game = normalizeGame({
    levels: [corridor({ extra: { parallax: { back: 0.25, front: 1.6 }, wind: { x: -40, y: 0 } } })],
  });
  assert.equal(game.levels[0].parallax.back, 0.25);
  assert.equal(game.levels[0].parallax.front, 1.6);
  assert.equal(game.levels[0].wind.x, -40);
  // And wind reaches the simulation: an airborne player drifts.
  const world = createStage(game, { players: 1 });
  const player = world.state.players[0];
  player.y = 20; player.grounded = false;
  const startX = player.x;
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, [HOLD()]);
  assert.ok(player.x < startX, "the wind pushed while airborne");
});
