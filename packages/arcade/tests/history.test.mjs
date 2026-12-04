import assert from "node:assert/strict";
import test from "node:test";

import { createHistory } from "../core/history.js";
import { fakeClock } from "./helpers.mjs";

test("undo and redo walk the stack", () => {
  const history = createHistory();
  history.reset({ n: 0 });
  history.commit({ n: 1 });
  history.commit({ n: 2 });
  assert.deepEqual(history.undo(), { n: 1 });
  assert.deepEqual(history.undo(), { n: 0 });
  assert.equal(history.undo(), undefined, "cannot pass the beginning");
  assert.deepEqual(history.redo(), { n: 1 });
});

test("committing after an undo discards the redo branch", () => {
  const history = createHistory();
  history.reset({ n: 0 });
  history.commit({ n: 1 });
  history.undo();
  history.commit({ n: 9 });
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.undo(), { n: 0 });
});

test("an unchanged commit is ignored and keeps the redo branch intact", () => {
  const history = createHistory();
  history.reset({ n: 0 });
  history.commit({ n: 1 });
  history.undo();
  assert.equal(history.canRedo, true);
  assert.equal(history.commit({ n: 0 }), false, "same state, no push");
  assert.equal(history.canRedo, true, "clicking around must not eat the redo");
});

test("the same coalesce key inside the window overwrites rather than pushes", () => {
  const clock = fakeClock();
  const history = createHistory({ coalesceMs: 700, now: clock.now });
  history.reset({ x: 0 });
  history.commit({ x: 1 }, "drag-a");
  clock.advance(100);
  history.commit({ x: 2 }, "drag-a");
  clock.advance(100);
  history.commit({ x: 3 }, "drag-a");
  assert.equal(history.depth, 2, "one entry for the whole drag");
  assert.deepEqual(history.undo(), { x: 0 });
});

test("a different key, or an expired window, starts a new entry", () => {
  const clock = fakeClock();
  const history = createHistory({ coalesceMs: 700, now: clock.now });
  history.reset({ x: 0 });
  history.commit({ x: 1 }, "drag-a");
  history.commit({ x: 2 }, "drag-b");
  assert.equal(history.depth, 3, "a different key pushes");
  clock.advance(5000);
  history.commit({ x: 3 }, "drag-b");
  assert.equal(history.depth, 4, "the window expired");
});

test("breakCoalescing ends a gesture", () => {
  const clock = fakeClock();
  const history = createHistory({ coalesceMs: 700, now: clock.now });
  history.reset({ x: 0 });
  history.commit({ x: 1 }, "drag");
  history.breakCoalescing();
  history.commit({ x: 2 }, "drag");
  assert.equal(history.depth, 3);
});

test("the stack is capped and drops from the far end", () => {
  const history = createHistory({ limit: 3 });
  history.reset({ n: 0 });
  for (let n = 1; n <= 5; n += 1) history.commit({ n });
  assert.equal(history.depth, 3);
  assert.deepEqual(history.current(), { n: 5 });
  history.undo();
  history.undo();
  assert.equal(history.canUndo, false, "the oldest entries are gone");
});

test("reset clears the previous document's history", () => {
  const history = createHistory();
  history.reset({ doc: "a" });
  history.commit({ doc: "a", edit: 1 });
  history.reset({ doc: "b" });
  assert.equal(history.canUndo, false);
  assert.equal(history.depth, 1);
});

test("subscribers see the undo and redo availability", () => {
  const history = createHistory();
  const seen = [];
  history.subscribe((state) => seen.push([state.canUndo, state.canRedo]));
  history.reset({ n: 0 });
  history.commit({ n: 1 });
  history.undo();
  assert.deepEqual(seen, [[false, false], [true, false], [false, true]]);
});

test("snapshots are decoupled from the live object", () => {
  const history = createHistory();
  const state = { items: [1, 2] };
  history.reset(state);
  history.commit({ items: [1, 2, 3] });
  state.items.push(99);
  assert.deepEqual(history.undo(), { items: [1, 2] }, "mutating afterwards must not corrupt history");
});
