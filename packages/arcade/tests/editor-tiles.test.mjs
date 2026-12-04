// Headless tile painting: F1. No DOM anywhere near this file, and the
// copy-on-write contract — a new array when something changed, THE SAME
// array when nothing did — asserted throughout, because it is what an undo
// stack keys off.

import test from "node:test";
import assert from "node:assert/strict";

import {
  fillRegion,
  liftCells,
  paintCell,
  paintLine,
  paintRect,
  readCell,
  stampCells,
} from "../editor/tiles.js";

// The runnjump recorder rides along here: it is the other half of what this
// slice delivers and needs no fixture of its own.
import { createStageRecorder, replayStage, stagePadActions } from "../runnjump/replay.js";
import { PAD_ACTIONS, normalizeGame, neutralInput } from "../runnjump/contract.js";
import { createStage } from "../runnjump/world.js";

const grid = (cols, rows, value = 0) => new Array(cols * rows).fill(value);

test("paintCell writes one cell and honours copy-on-write", () => {
  const cells = grid(4, 3);
  const painted = paintCell(cells, 4, 3, 2, 1, 7);
  assert.notEqual(painted, cells, "a change makes a new array");
  assert.equal(readCell(painted, 4, 3, 2, 1), 7);
  assert.equal(readCell(cells, 4, 3, 2, 1), 0, "the original is untouched");
  assert.equal(paintCell(painted, 4, 3, 2, 1, 7), painted, "a no-op returns the same array");
  assert.equal(paintCell(cells, 4, 3, 99, 0, 7), cells, "out of range clips");
});

test("paintLine is Bresenham with both endpoints", () => {
  const painted = paintLine(grid(5, 5), 5, 5, 0, 0, 4, 4, 1);
  for (let i = 0; i < 5; i += 1) assert.equal(readCell(painted, 5, 5, i, i), 1, `diagonal ${i}`);
  assert.equal(painted.filter((value) => value === 1).length, 5, "and nothing else");

  const shallow = paintLine(grid(6, 3), 6, 3, 0, 0, 5, 1, 2);
  assert.equal(readCell(shallow, 6, 3, 0, 0), 2);
  assert.equal(readCell(shallow, 6, 3, 5, 1), 2);
});

test("paintRect fills between corners in either order, clipped", () => {
  const a = paintRect(grid(6, 6), 6, 6, 4, 4, 1, 1, 3);
  const b = paintRect(grid(6, 6), 6, 6, 1, 1, 4, 4, 3);
  assert.deepEqual(a, b, "corner order is irrelevant");
  assert.equal(a.filter((value) => value === 3).length, 16);
  const clipped = paintRect(grid(4, 4), 4, 4, 2, 2, 99, 99, 5);
  assert.equal(clipped.filter((value) => value === 5).length, 4, "clipped at the edge");
});

test("fillRegion floods 4-connected and stops at boundaries", () => {
  // A 5x5 with a wall down the middle.
  let cells = grid(5, 5);
  cells = paintLine(cells, 5, 5, 2, 0, 2, 4, 9);
  const filled = fillRegion(cells, 5, 5, 0, 0, 4);
  assert.equal(readCell(filled, 5, 5, 1, 4), 4, "left side filled");
  assert.equal(readCell(filled, 5, 5, 3, 0), 0, "right side untouched");
  assert.equal(readCell(filled, 5, 5, 2, 2), 9, "the wall stands");
  assert.equal(fillRegion(filled, 5, 5, 0, 0, 4), filled, "re-filling is a no-op, not a loop");
});

test("stamps lift, paste, clip, and respect transparency", () => {
  let cells = grid(6, 6);
  cells = paintRect(cells, 6, 6, 0, 0, 1, 1, 7);
  const stamp = liftCells(cells, 6, 6, 0, 0, 1, 1);
  assert.deepEqual(stamp, { cols: 2, rows: 2, cells: [7, 7, 7, 7] });

  const pasted = stampCells(cells, 6, 6, 4, 4, stamp);
  assert.equal(readCell(pasted, 6, 6, 4, 4), 7);
  assert.equal(readCell(pasted, 6, 6, 5, 5), 7);

  const clipped = stampCells(cells, 6, 6, 5, 5, stamp);
  assert.equal(readCell(clipped, 6, 6, 5, 5), 7, "the in-range corner landed");

  const holed = stampCells(grid(3, 3, 2), 3, 3, 0, 0, { cols: 2, rows: 1, cells: [-1, 5] });
  assert.equal(readCell(holed, 3, 3, 0, 0), 2, "transparent cell left the target");
  assert.equal(readCell(holed, 3, 3, 1, 0), 5);
});

// -- I2: record and replay --

test("a recorded two-player run re-simulates to the same snapshot", () => {
  const game = normalizeGame({
    levels: [{
      cols: 40, rows: 7,
      tiles: (() => { const c = new Array(40 * 7).fill(0); for (let i = 0; i < 40; i += 1) c[6 * 40 + i] = 1; return c; })(),
      camera: { viewCols: 20, viewRows: 7, mode: "followX" },
      spawns: [{ x: 24, y: 70 }],
      actors: [
        { id: "w", defId: "walker", x: 300, y: 82, dir: -1 },
        { id: "c", defId: "coin", x: 200, y: 80, dir: 1 },
      ],
    }],
  });

  // A scripted, seeded run -- the test's randomness, never the simulation's.
  let lcg = 99;
  const next = () => { lcg = (lcg * 1664525 + 1013904223) >>> 0; return lcg / 4294967296; };
  const script = () => ({
    ...neutralInput(),
    right: next() < 0.7,
    jump: next() < 0.2,
    run: next() < 0.5,
  });

  const live = createStage(game, { players: 2 });
  const recorder = createStageRecorder({ players: 2, meta: { level: "test" } });
  for (let i = 0; i < 600; i += 1) {
    const inputs = [script(), script()];
    recorder.capture(inputs);
    live.step(1 / 60, inputs);
  }
  const log = recorder.toJSON();
  assert.equal(log.actions.length, 2 * PAD_ACTIONS.length);
  assert.deepEqual(log.actions.slice(0, 3), ["p0:left", "p0:right", "p0:up"]);
  // Change-only storage: 600 steps of scripted mashing is well under 600 rows.
  assert.ok(log.frames.length < 600, `stored ${log.frames.length} frames for 600 steps`);

  const replayed = replayStage(game, log);
  assert.equal(
    JSON.stringify(replayed.snapshot()),
    JSON.stringify(live.snapshot()),
    "the replay is the run",
  );
});

test("the action order is the wire format", () => {
  // Appended, never reordered: the first eight are the wire order they have
  // always been, which is what lets a log recorded before the satellite
  // existed still replay -- its own action list is what gets looked up.
  assert.deepEqual(stagePadActions(1).slice(0, 8), [
    "p0:left", "p0:right", "p0:up", "p0:down", "p0:jump", "p0:run", "p0:fire", "p0:action",
  ]);
  assert.deepEqual(stagePadActions(1), PAD_ACTIONS.map((name) => `p0:${name}`));
});
