// `singleChangedPath`, which is what decides whether an edit joins the gesture
// before it or starts a new undo step.
//
// Tested apart from React because it is pure, and tested at all because it is
// the one piece of real logic in the history adoption: everything else is
// plumbing to a module @ccllc/arcade already tests. Get this wrong in one
// direction and a slider drag floods the undo stack again; wrong in the other
// and loading a preset gets swallowed into the drag before it and cannot be
// undone separately.

import test from "node:test";
import assert from "node:assert/strict";
import { singleChangedPath } from "../dist/hooks.js";

test("one changed leaf names its path", () => {
  assert.equal(
    singleChangedPath({ name: "a", volume: 1 }, { name: "a", volume: 2 }),
    "volume",
  );
});

test("the path is deep, so two emitters' sliders do not share a gesture", () => {
  const before = { spawns: [{ id: "s1", fireRate: 4 }, { id: "s2", fireRate: 4 }] };
  const afterFirst = { spawns: [{ id: "s1", fireRate: 5 }, { id: "s2", fireRate: 4 }] };
  const afterSecond = { spawns: [{ id: "s1", fireRate: 4 }, { id: "s2", fireRate: 5 }] };
  assert.equal(singleChangedPath(before, afterFirst), "spawns.0.fireRate");
  assert.equal(singleChangedPath(before, afterSecond), "spawns.1.fireRate");
  assert.notEqual(
    singleChangedPath(before, afterFirst),
    singleChangedPath(before, afterSecond),
  );
});

test("no change at all is not a gesture", () => {
  assert.equal(singleChangedPath({ a: 1 }, { a: 1 }), null);
  const shared = { a: 1 };
  assert.equal(singleChangedPath(shared, shared), null);
});

test("several changes start a new entry rather than joining the last", () => {
  // The important direction. Loading a preset, adding an emitter or importing
  // a file changes many fields at once, and must NOT be swallowed into the
  // slider drag that happened to precede it.
  assert.equal(singleChangedPath({ a: 1, b: 1 }, { a: 2, b: 2 }), null);
  assert.equal(
    singleChangedPath({ spawns: [{ x: 1 }] }, { spawns: [{ x: 2 }, { x: 3 }] }),
    null,
  );
});

test("an added or removed field counts as a change", () => {
  assert.equal(singleChangedPath({ a: 1 }, { a: 1, b: 2 }), "b");
  assert.equal(singleChangedPath({ a: 1, b: 2 }, { a: 1 }), "b");
});

test("an array becoming an object is not one leaf", () => {
  assert.equal(singleChangedPath({ v: [1] }, { v: { 0: 1 } }), null);
});

test("NaN does not read as a change on every commit", () => {
  // NaN !== NaN, so an untouched NaN field would otherwise count as a
  // difference on every single commit -- which would push the count past one
  // every time and silently defeat coalescing everywhere in the document.
  assert.equal(singleChangedPath({ a: NaN, b: 1 }, { a: NaN, b: 2 }), "b");
  assert.equal(singleChangedPath({ a: NaN }, { a: NaN }), null);
});

test("null is a leaf, not an object to walk into", () => {
  assert.equal(singleChangedPath({ a: null }, { a: 1 }), "a");
  assert.equal(singleChangedPath({ a: null }, { a: null }), null);
});

test("a long drag on one slider always names the same path", () => {
  // What the coalescing actually depends on: forty frames of one drag produce
  // forty commits, and every one must report the same key or the sweep breaks
  // into forty undo steps again.
  let previous = { spawns: [{ fireRate: 0 }] };
  const keys = new Set();
  for (let i = 1; i <= 40; i++) {
    const next = { spawns: [{ fireRate: i }] };
    keys.add(singleChangedPath(previous, next));
    previous = next;
  }
  assert.deepEqual([...keys], ["spawns.0.fireRate"]);
});
