// The pure half of the editors: pixels, history, hit-testing. Imports dist/
// on purpose -- see the //pretest note in package.json.
import test from "node:test";
import assert from "node:assert/strict";
import { appendHistory } from "../dist/history.js";
import { floodFill, flipPixels } from "../dist/raster.js";
import { isEmptyShape, shapeBoundsHit } from "../dist/vector.js";
import { summarizeWaveform } from "../dist/waveform.js";
import { menuKeyIndex } from "../dist/controls.js";

const shape = (overrides = {}) => ({
  id: "s1", type: "rect", x: 10, y: 10, w: 20, h: 20,
  fill: "#000", stroke: "#fff", strokeWidth: 2, rotation: 0,
  ...overrides,
});

test("floodFill fills the contiguous region and nothing across a barrier", () => {
  // 3x3: a vertical wall of "w" down the middle column.
  const pixels = ["", "w", "", "", "w", "", "", "w", ""];
  const next = floodFill(pixels, 3, 3, 0, "r");
  assert.deepEqual(next, ["r", "w", "", "r", "w", "", "r", "w", ""]);
});

test("floodFill does not leak diagonally", () => {
  // 2x2 checkerboard: filling one empty corner must not reach the other.
  const pixels = ["", "w", "w", ""];
  const next = floodFill(pixels, 2, 2, 0, "r");
  assert.deepEqual(next, ["r", "w", "w", ""]);
});

test("floodFill replacing a colour with itself changes nothing and returns a copy", () => {
  const pixels = ["r", "r", "", ""];
  const next = floodFill(pixels, 2, 2, 0, "r");
  assert.deepEqual(next, pixels);
  assert.notEqual(next, pixels);
});

test("floodFill never writes outside the grid edges", () => {
  const pixels = Array(9).fill("");
  const next = floodFill(pixels, 3, 3, 4, "r");
  assert.equal(next.length, 9);
  assert.ok(next.every((pixel) => pixel === "r"));
});

test("flipPixels mirrors horizontally", () => {
  const pixels = ["a", "b", "c", "d", "e", "f"]; // 3 wide, 2 tall
  assert.deepEqual(flipPixels(pixels, 3, 2, true), ["c", "b", "a", "f", "e", "d"]);
});

test("flipPixels mirrors vertically", () => {
  const pixels = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(flipPixels(pixels, 3, 2, false), ["d", "e", "f", "a", "b", "c"]);
});

test("flipPixels twice is the identity", () => {
  const pixels = ["a", "", "c", "", "e", ""];
  assert.deepEqual(flipPixels(flipPixels(pixels, 3, 2, true), 3, 2, true), pixels);
});

test("appendHistory appends and advances the index", () => {
  const { entries, index } = appendHistory(["a"], 0, "b");
  assert.deepEqual(entries, ["a", "b"]);
  assert.equal(index, 1);
});

test("appendHistory truncates the redo tail when editing after an undo", () => {
  // At index 0 of [a,b,c] -- b and c are the redo tail and must not survive.
  const { entries, index } = appendHistory(["a", "b", "c"], 0, "d");
  assert.deepEqual(entries, ["a", "d"]);
  assert.equal(index, 1);
});

test("appendHistory drops the oldest entry at the cap and stays on the newest", () => {
  const full = Array.from({ length: 80 }, (_, i) => `e${i}`);
  const { entries, index } = appendHistory(full, 79, "new");
  assert.equal(entries.length, 80);
  assert.equal(entries[0], "e1");
  assert.equal(entries[79], "new");
  assert.equal(index, 79);
});

test("shapeBoundsHit hits inside, within slack, and not beyond it", () => {
  assert.ok(shapeBoundsHit(shape(), { x: 20, y: 20 }));
  assert.ok(shapeBoundsHit(shape(), { x: 4, y: 10 }));       // 6 outside the left edge
  assert.ok(!shapeBoundsHit(shape(), { x: 3, y: 10 }));      // 7 outside
});

test("shapeBoundsHit copes with negative width and height", () => {
  // Dragged up-left: x,y is the anchor corner, w/h negative.
  const dragged = shape({ x: 30, y: 30, w: -20, h: -20 });
  assert.ok(shapeBoundsHit(dragged, { x: 15, y: 15 }));
  assert.ok(!shapeBoundsHit(dragged, { x: 45, y: 15 }));
});

test("isEmptyShape: a press that never moved is not a shape, a flat line is", () => {
  // What the editor's pointerup holds after a click with no drag.
  assert.ok(isEmptyShape(shape({ w: 0, h: 0 })));
  assert.ok(isEmptyShape(shape({ type: "ellipse", w: 0.2, h: -0.3 })));
  assert.ok(isEmptyShape(shape({ type: "line", w: 0, h: 0 })));
  // One extent is enough: a horizontal line has no height and is still a line.
  assert.ok(!isEmptyShape(shape({ type: "line", w: 40, h: 0 })));
  assert.ok(!isEmptyShape(shape({ w: -12, h: -8 })));
});

test("isEmptyShape: a pen path needs two points that are not the same point", () => {
  const path = (points) => shape({ type: "path", w: 0, h: 0, points });
  assert.ok(isEmptyShape(path(undefined)));
  assert.ok(isEmptyShape(path([{ x: 5, y: 5 }])));
  assert.ok(isEmptyShape(path([{ x: 5, y: 5 }, { x: 5.1, y: 5 }])));
  assert.ok(!isEmptyShape(path([{ x: 5, y: 5 }, { x: 9, y: 5 }])));
});

test("summarizeWaveform folds samples into per-column min/max", () => {
  const columns = summarizeWaveform([0, 1, -1, 0.5, 0.25, -0.25], 3);
  assert.deepEqual(columns, [
    { min: 0, max: 1 },
    { min: -1, max: 0.5 },
    { min: -0.25, max: 0.25 },
  ]);
});

test("summarizeWaveform is time-proportional when columns outnumber samples", () => {
  // Two samples across four columns: each sample is a span, so it paints
  // both columns its half of the strip covers.
  assert.deepEqual(summarizeWaveform([1, -1], 4), [
    { min: 1, max: 1 },
    { min: 1, max: 1 },
    { min: -1, max: -1 },
    { min: -1, max: -1 },
  ]);
});

test("summarizeWaveform survives empty input and a degenerate column count", () => {
  assert.deepEqual(summarizeWaveform([], 2), [{ min: 0, max: 0 }, { min: 0, max: 0 }]);
  assert.deepEqual(summarizeWaveform([0.5], 0), [{ min: 0.5, max: 0.5 }]);
});

test("summarizeWaveform windows to a range, fractional edges included", () => {
  assert.deepEqual(summarizeWaveform([0, 1, 2, 3], 2, { start: 1, end: 3 }), [
    { min: 1, max: 1 },
    { min: 2, max: 2 },
  ]);
  // A window narrower than one sample reads that sample everywhere: at that
  // zoom the picture is the flat top of a single sample's span.
  assert.deepEqual(summarizeWaveform([0, 1, 2, 3], 2, { start: 1.25, end: 1.75 }), [
    { min: 1, max: 1 },
    { min: 1, max: 1 },
  ]);
  // The window is clamped to the buffer rather than trusted; the sound may
  // have been re-rendered shorter since the window was chosen.
  assert.deepEqual(summarizeWaveform([0, 1], 1, { start: -5, end: 99 }), [{ min: 0, max: 1 }]);
});

test("a menu's highlight is moved by the arrows, Home and End, round the ends", () => {
  assert.equal(menuKeyIndex(0, 3, "ArrowDown"), 1);
  assert.equal(menuKeyIndex(2, 3, "ArrowDown"), 0, "round the end");
  assert.equal(menuKeyIndex(0, 3, "ArrowUp"), 2, "and round the start");
  assert.equal(menuKeyIndex(1, 3, "Home"), 0);
  assert.equal(menuKeyIndex(1, 3, "End"), 2);
  // Nothing highlighted yet: down starts at the top, up at the bottom.
  assert.equal(menuKeyIndex(-1, 3, "ArrowDown"), 0);
  assert.equal(menuKeyIndex(-1, 3, "ArrowUp"), 2);
  assert.equal(menuKeyIndex(0, 1, "ArrowDown"), 0, "a menu of one stays put");
  // Keys that are not the menu's to move by, and a menu with nothing in it.
  for (const key of ["Enter", "Escape", "Tab", " ", "a", "ArrowLeft"]) assert.equal(menuKeyIndex(0, 3, key), null);
  assert.equal(menuKeyIndex(0, 0, "ArrowDown"), null);
});
