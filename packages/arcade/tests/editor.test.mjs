import assert from "node:assert/strict";
import test from "node:test";

import { createSelection } from "../editor/selection.js";
import { createEditorCommands } from "../editor/commands.js";
import { createKeymap, isTextEntry } from "../editor/keymap.js";
import { keyEvent } from "./helpers.mjs";

// -- selection --

test("selecting, and the primary defaulting to the last id", () => {
  const selection = createSelection();
  selection.set(["a", "b", "c"]);
  assert.deepEqual([...selection.ids], ["a", "b", "c"]);
  assert.equal(selection.primary, "c");
  assert.equal(selection.size, 3);
  assert.ok(selection.has("b"));
});

test("an explicit primary is honoured when it is a member", () => {
  const selection = createSelection();
  selection.set(["a", "b", "c"], "a");
  assert.equal(selection.primary, "a");
});

test("a primary that is not selected falls back rather than going stale", () => {
  const selection = createSelection();
  // The bug this prevents: an Inspector bound to an item that is not selected.
  selection.set(["a", "b"], "zzz");
  assert.equal(selection.primary, "b");
});

test("duplicate ids collapse", () => {
  const selection = createSelection();
  selection.set(["a", "a", "b", "a"]);
  assert.deepEqual([...selection.ids], ["a", "b"]);
});

test("add extends, toggle flips, remove subtracts", () => {
  const selection = createSelection();
  selection.set(["a"]);
  selection.add(["b", "c"]);
  assert.deepEqual([...selection.ids], ["a", "b", "c"]);
  selection.toggle("b");
  assert.deepEqual([...selection.ids], ["a", "c"]);
  selection.toggle("b");
  assert.deepEqual([...selection.ids], ["a", "c", "b"]);
  selection.remove("a");
  assert.deepEqual([...selection.ids], ["c", "b"]);
});

test("removing the primary hands it to another member", () => {
  const selection = createSelection();
  selection.set(["a", "b"], "a");
  selection.remove("a");
  assert.equal(selection.primary, "b");
});

test("retain drops what no longer exists", () => {
  const selection = createSelection();
  selection.set(["a", "b", "c"], "b");
  const alive = new Set(["a", "b"]);
  assert.ok(selection.retain((id) => alive.has(id)));
  assert.deepEqual([...selection.ids], ["a", "b"]);
  assert.equal(selection.primary, "b", "a surviving primary keeps its job");

  assert.equal(selection.retain(() => true), false, "no change reports false");
});

test("subscribers hear changes, and only real ones", () => {
  const seen = [];
  const selection = createSelection({ onChange: (state) => seen.push([...state.ids]) });
  selection.set(["a"]);
  selection.set(["a"]);
  selection.set(["a", "b"]);
  assert.deepEqual(seen, [["a"], ["a", "b"]], "an identical set is not a change");

  const off = selection.subscribe(() => seen.push("second"));
  selection.clear();
  off();
  selection.set(["z"]);
  assert.ok(seen.includes("second"));
  assert.equal(seen.filter((entry) => entry === "second").length, 1, "unsubscribe works");
});

// -- commands --

/** A tiny editable document: items with an id and a position. */
function makeEditor(initial = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 10, y: 10 }]) {
  let items = initial;
  const writes = [];
  const selection = createSelection();
  let nextId = 0;
  const commands = createEditorCommands({
    items: () => items,
    replace: (next, context) => { items = next; writes.push(context); },
    selection,
    identify: (item) => item.id,
    clone: (item) => ({ ...item, id: `copy-${nextId += 1}` }),
  });
  return { commands, selection, writes, current: () => items };
}

test("update applies a transform to the selected items only", () => {
  const { commands, selection, current } = makeEditor();
  selection.set(["a"]);
  assert.ok(commands.update((item) => ({ ...item, x: item.x + 5 })));
  assert.deepEqual(current(), [{ id: "a", x: 5, y: 0 }, { id: "b", x: 10, y: 10 }]);
});

test("update on an empty selection is a no-op that writes nothing", () => {
  const { commands, writes } = makeEditor();
  assert.equal(commands.update((item) => item), false);
  assert.equal(writes.length, 0);
});

test("the default coalesce key follows the selection, so two items are two steps", () => {
  const { commands, selection, writes } = makeEditor();
  selection.set(["a"]);
  commands.update((item) => item, { reason: "nudge" });
  selection.set(["b"]);
  commands.update((item) => item, { reason: "nudge" });
  assert.notEqual(writes[0].coalesceKey, writes[1].coalesceKey);

  selection.set(["a"]);
  commands.update((item) => item, { reason: "nudge" });
  assert.equal(writes[2].coalesceKey, writes[0].coalesceKey, "the same gesture keeps its key");
});

test("remove deletes and clears the selection", () => {
  const { commands, selection, current } = makeEditor();
  selection.set(["a"]);
  assert.equal(commands.remove(), 1);
  assert.deepEqual(current().map((item) => item.id), ["b"]);
  assert.ok(selection.isEmpty, "ids pointing at deleted items are how an Inspector edits a ghost");
});

test("remove with nothing selected removes nothing", () => {
  const { commands, writes } = makeEditor();
  assert.equal(commands.remove(), 0);
  assert.equal(writes.length, 0);
});

test("duplicate appends the copies and selects them", () => {
  const { commands, selection, current } = makeEditor();
  selection.set(["a"]);
  const copies = commands.duplicate({ offset: (copy) => ({ ...copy, x: copy.x + 24 }) });
  assert.equal(copies.length, 1);
  assert.equal(copies[0].x, 24);
  assert.equal(current().length, 3);
  assert.deepEqual([...selection.ids], [copies[0].id], "the next drag moves the new one");
});

test("duplicate without a clone function says so rather than making a bad copy", () => {
  const selection = createSelection();
  const commands = createEditorCommands({
    items: () => [{ id: "a" }],
    replace: () => {},
    selection,
    identify: (item) => item.id,
  });
  selection.set(["a"]);
  assert.throws(() => commands.duplicate(), /needs a clone function/);
});

test("add appends and selects, for placing from a palette", () => {
  const { commands, selection, current } = makeEditor();
  commands.add({ id: "new", x: 5, y: 5 });
  assert.equal(current().length, 3);
  assert.deepEqual([...selection.ids], ["new"]);

  commands.add([{ id: "quiet", x: 0, y: 0 }], { select: false });
  assert.deepEqual([...selection.ids], ["new"], "select:false leaves the selection alone");
});

test("selectedItems and primaryItem read through to the collection", () => {
  const { commands, selection } = makeEditor();
  selection.set(["b", "a"], "a");
  assert.deepEqual(commands.selectedItems().map((item) => item.id), ["a", "b"], "collection order");
  assert.equal(commands.primaryItem().id, "a");
  selection.clear();
  assert.equal(commands.primaryItem(), null);
});

test("pruneSelection is what an undo needs", () => {
  let items = [{ id: "a" }, { id: "b" }];
  const selection = createSelection();
  const commands = createEditorCommands({
    items: () => items,
    replace: (next) => { items = next; },
    selection,
    identify: (item) => item.id,
  });
  selection.set(["a", "b"]);
  items = [{ id: "a" }];            // as if history restored an earlier state
  assert.ok(commands.pruneSelection());
  assert.deepEqual([...selection.ids], ["a"]);
});

test("commands refuse to be built without their collaborators", () => {
  assert.throws(() => createEditorCommands({ replace: () => {}, selection: {}, identify: () => "" }), /needs items/);
  assert.throws(() => createEditorCommands({ items: () => [], selection: {}, identify: () => "" }), /needs replace/);
});

// -- keymap --

test("a bare letter fires, and does not fire while Ctrl is held", () => {
  const fired = [];
  const keymap = createKeymap([{ code: "KeyD", run: () => fired.push("duplicate") }]);
  assert.ok(keymap.handle(keyEvent("KeyD")));
  assert.deepEqual(fired, ["duplicate"]);

  // The bug this prevents: Ctrl+D duplicating on its way to Bookmark This Page.
  assert.equal(keymap.handle(keyEvent("KeyD", { ctrlKey: true })), false);
  assert.deepEqual(fired, ["duplicate"]);
});

test("ctrl means Ctrl or Cmd", () => {
  const fired = [];
  const keymap = createKeymap([{ code: "KeyS", ctrl: true, run: () => fired.push("save") }]);
  assert.ok(keymap.handle(keyEvent("KeyS", { ctrlKey: true })));
  assert.ok(keymap.handle(keyEvent("KeyS", { metaKey: true })));
  assert.equal(keymap.handle(keyEvent("KeyS")), false, "the bare key is a different binding");
  assert.equal(fired.length, 2);
});

test("Ctrl+Z and Ctrl+Shift+Z are different bindings", () => {
  const fired = [];
  const keymap = createKeymap([
    { code: "KeyZ", ctrl: true, shift: true, run: () => fired.push("redo") },
    { code: "KeyZ", ctrl: true, run: () => fired.push("undo") },
  ]);
  keymap.handle(keyEvent("KeyZ", { ctrlKey: true }));
  keymap.handle(keyEvent("KeyZ", { ctrlKey: true, shiftKey: true }));
  assert.deepEqual(fired, ["undo", "redo"]);
});

test("nothing fires while the user is typing, except what opts in", () => {
  const fired = [];
  const keymap = createKeymap([
    { code: "KeyD", run: () => fired.push("duplicate") },
    { code: "KeyS", ctrl: true, allowInTextEntry: true, run: () => fired.push("save") },
  ]);
  const inField = { tagName: "INPUT" };
  assert.equal(keymap.handle(keyEvent("KeyD", { target: inField })), false);
  assert.ok(keymap.handle(keyEvent("KeyS", { ctrlKey: true, target: inField })));
  assert.deepEqual(fired, ["save"], "losing an edit to a focused name field is worse");
});

test("auto-repeat is off unless a binding asks for it", () => {
  const fired = [];
  const keymap = createKeymap([
    { code: "KeyD", run: () => fired.push("duplicate") },
    { code: "ArrowLeft", allowRepeat: true, run: () => fired.push("nudge") },
  ]);
  assert.equal(keymap.handle(keyEvent("KeyD", { repeat: true })), false, "holding D duplicates once");
  assert.ok(keymap.handle(keyEvent("ArrowLeft", { repeat: true })), "holding an arrow keeps nudging");
  assert.deepEqual(fired, ["nudge"]);
});

test("a false gate does not consume the event", () => {
  const fired = [];
  let building = false;
  const keymap = createKeymap([
    { code: "KeyT", when: () => building, run: () => fired.push("playtest") },
    { code: "KeyT", run: () => fired.push("fallback") },
  ]);
  keymap.handle(keyEvent("KeyT"));
  assert.deepEqual(fired, ["fallback"], "the gated binding declined, the next one got it");
  building = true;
  keymap.handle(keyEvent("KeyT"));
  assert.deepEqual(fired, ["fallback", "playtest"]);
});

test("a match preventDefaults, and passive bindings do not", () => {
  const keymap = createKeymap([
    { code: "KeyA", run: () => {} },
    { code: "KeyB", passive: true, run: () => {} },
  ]);
  const a = keyEvent("KeyA");
  keymap.handle(a);
  assert.ok(a.defaultPrevented);

  const b = keyEvent("KeyB");
  keymap.handle(b);
  assert.equal(b.defaultPrevented, false);
});

test("an unmatched key reports false so the input layer can have it", () => {
  const keymap = createKeymap([{ code: "KeyD", run: () => {} }]);
  assert.equal(keymap.handle(keyEvent("Space")), false);
});

test("one code list can carry several keys", () => {
  const fired = [];
  const keymap = createKeymap([{ code: ["Delete", "Backspace"], run: () => fired.push("delete") }]);
  keymap.handle(keyEvent("Delete"));
  keymap.handle(keyEvent("Backspace"));
  assert.equal(fired.length, 2);
});

test("describe renders help from the same table the handler reads", () => {
  const keymap = createKeymap([
    { code: "KeyS", ctrl: true, label: "Save", description: "Save to this device", run: () => {} },
  ]);
  assert.deepEqual(keymap.describe(), [{
    code: ["KeyS"], ctrl: true, shift: false, alt: false,
    label: "Save", description: "Save to this device", group: null,
  }]);
});

test("isTextEntry recognises the places a user types", () => {
  assert.ok(isTextEntry({ tagName: "INPUT" }));
  assert.ok(isTextEntry({ tagName: "textarea" }));
  assert.ok(isTextEntry({ tagName: "DIV", isContentEditable: true }));
  assert.equal(isTextEntry({ tagName: "CANVAS" }), false);
  assert.equal(isTextEntry(null), false);
});
