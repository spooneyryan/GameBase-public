import assert from "node:assert/strict";
import test from "node:test";

import { defineFormat } from "../core/document.js";
import { defineLibrary } from "../core/library.js";
import { createDocumentSession } from "../core/session.js";
import { fakeStorage } from "./helpers.mjs";

// Each test is one sentence from docs/EDITOR-UX.md's contract. If a sentence
// changes, its test changes with it; nothing here is incidental.

function testFormat() {
  return defineFormat({
    format: "test-level",
    version: 1,
    sanitize: (raw) => ({
      name: typeof raw.name === "string" ? raw.name : "Untitled",
      cells: Number.isFinite(Number(raw.cells)) ? Number(raw.cells) : 0,
    }),
  });
}

/** A clock the test turns by hand, so debounces and undo windows are exact. */
function fakeTimers() {
  const queue = [];
  return {
    setTimer: (fn, ms) => {
      const handle = { fn, ms };
      queue.push(handle);
      return handle;
    },
    clearTimer: (handle) => {
      const index = queue.indexOf(handle);
      if (index >= 0) queue.splice(index, 1);
    },
    /** Fire everything scheduled so far. */
    run: () => {
      const due = queue.splice(0);
      for (const handle of due) handle.fn();
    },
    get pending() {
      return queue.length;
    },
  };
}

function makeSession(options = {}) {
  const storage = fakeStorage();
  const format = testFormat();
  const library = options.library === null ? null : defineLibrary({
    format,
    key: "game.levels.v1",
    draftKey: "game.draft.v1",
    storage,
  });
  const timers = fakeTimers();
  const events = [];
  const session = createDocumentSession({
    format,
    library,
    blank: () => format.create({ name: "Untitled", cells: 0 }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    report: (name, data) => events.push({ name, data }),
    ...options.session,
  });
  return { session, library, timers, events, storage, format };
}

test("a fresh session opens a blank, clean document with no identity", () => {
  const { session } = makeSession();
  const { id, name, dirty, savedAt } = session.state;
  assert.equal(id, null);
  assert.equal(name, "Untitled");
  assert.equal(dirty, false);
  assert.equal(savedAt, null);
});

test("editing the name renames the open document and never forks", () => {
  const { session, library } = makeSession();
  session.update({ ...session.state.doc, cells: 4 });
  session.save();
  const original = session.state.id;

  session.rename("Sector 7");
  session.save();

  assert.equal(library.list().length, 1, "still one entry");
  assert.equal(session.state.id, original, "the same document");
  assert.equal(library.list()[0].name, "Sector 7");
  assert.equal(library.read(original).name, "Sector 7", "the body carries the name too");
});

test("a rename is pending until save: the shelf keeps the old label and the state says so", () => {
  const { session, library } = makeSession();
  session.rename("Level A");
  session.save();
  assert.equal(session.state.renamed, false);
  session.rename("Level B");
  assert.equal(library.list()[0].name, "Level A", "nothing on the shelf moved yet");
  assert.equal(session.state.renamed, true, "the host can ask: rename, or save a copy?");
  assert.equal(session.state.savedName, "Level A");
  session.save();
  assert.equal(library.list()[0].name, "Level B", "save is the rename");
  assert.equal(session.state.renamed, false);
});

test("saving a copy after a rename leaves the original under its old name", () => {
  const { session, library } = makeSession();
  session.rename("Level A");
  session.update({ ...session.state.doc, cells: 3 });
  session.save();
  const original = session.state.id;
  session.rename("Level B");
  session.update({ ...session.state.doc, cells: 9 });
  const copy = session.duplicate(); // the "save a copy" answer
  assert.equal(copy.name, "Level B", "the typed name, not (copy), because it was free");
  assert.equal(library.read(original).name, "Level A");
  assert.equal(library.read(original).cells, 3, "the original keeps its last saved state");
  assert.equal(library.read(copy.id).cells, 9, "the copy holds what was on screen");
  assert.equal(session.state.id, copy.id, "and is what is open now");
  assert.equal(session.state.renamed, false);
});

test("the first save mints an id, so two documents may share a name", () => {
  const { session, library } = makeSession();
  session.rename("Level");
  session.save();
  session.new({ force: true });
  session.rename("Level");
  session.save();
  assert.equal(library.list().length, 2, "a same-named stranger is never overwritten");
  assert.notEqual(library.list()[0].id, library.list()[1].id);
});

test("save writes by id: saving twice is one entry", () => {
  const { session, library } = makeSession();
  session.update({ ...session.state.doc, cells: 1 });
  session.save();
  session.update({ ...session.state.doc, cells: 2 });
  session.save();
  assert.equal(library.list().length, 1);
  assert.equal(library.read(session.state.id).cells, 2);
  assert.equal(session.state.dirty, false);
});

test("duplicate copies what you are looking at, edits included, and switches into the copy", () => {
  const { session, library } = makeSession();
  session.rename("Boss arena");
  session.update({ ...session.state.doc, cells: 10 });
  session.save();
  const originalId = session.state.id;

  session.update({ ...session.state.doc, cells: 99 }); // an unsaved edit
  const copy = session.duplicate();

  assert.ok(copy);
  assert.equal(session.state.id, copy.id, "now editing the copy");
  assert.equal(session.state.name, "Boss arena (copy)");
  assert.equal(session.state.dirty, false, "the copy is saved");
  assert.equal(library.read(copy.id).cells, 99, "the copy holds the edit that was on screen");
  assert.equal(library.read(originalId).cells, 10, "the original keeps its last saved state");
  assert.equal(library.list().length, 2);
});

test("a second duplicate counts up rather than colliding", () => {
  const { session } = makeSession();
  session.rename("Wave");
  session.save();
  session.duplicate();
  session.open(session.entries().find((e) => e.name === "Wave").id, { force: true });
  session.duplicate();
  const names = session.entries().map((e) => e.name);
  assert.deepEqual(new Set(names), new Set(["Wave", "Wave (copy)", "Wave (copy 2)"]));
  assert.equal(names.length, 3);
});

test("new is refused while dirty until the caller decides, then clears", () => {
  const { session } = makeSession();
  session.update({ ...session.state.doc, cells: 3 });
  assert.equal(session.new(), false, "dirty: the UI must ask");
  assert.equal(session.state.doc.cells, 3, "nothing was lost");
  assert.equal(session.new({ force: true }), true);
  assert.equal(session.state.doc.cells, 0);
  assert.equal(session.state.dirty, false);
});

test("open loads an entry clean, and is refused while dirty like new", () => {
  const { session } = makeSession();
  session.rename("Saved one");
  session.update({ ...session.state.doc, cells: 5 });
  session.save();
  const savedId = session.state.id;
  session.new({ force: true });
  session.update({ ...session.state.doc, cells: 1 });

  assert.equal(session.open(savedId), false, "dirty scratch work is not thrown away");
  assert.equal(session.open(savedId, { force: true }), true);
  assert.equal(session.state.id, savedId);
  assert.equal(session.state.name, "Saved one");
  assert.equal(session.state.doc.cells, 5);
  assert.equal(session.state.dirty, false);
});

test("import opens as a new unsaved document and leaves the shelf alone", () => {
  const { session, library, format } = makeSession();
  const file = format.serialize(format.create({ name: "From a friend", cells: 42 }));
  assert.equal(session.openDocument(file), true);
  assert.equal(session.state.id, null);
  assert.equal(session.state.name, "From a friend");
  assert.equal(session.state.dirty, true, "unsaved until the user says so");
  assert.equal(library.list().length, 0, "nothing was written");
});

test("a sample opens as a clean starting point when the caller says so", () => {
  const { session, format } = makeSession();
  const sample = format.create({ name: "Starter", cells: 12 });
  assert.equal(session.openDocument(sample, { dirty: false }), true);
  assert.equal(session.state.name, "Starter");
  assert.equal(session.state.dirty, false, "nothing to nag about");
  assert.equal(session.state.id, null, "still not on the shelf");
  assert.equal(session.new(), true, "and new needs no permission");
});

test("state is the same object until something changes", () => {
  const { session } = makeSession();
  const a = session.state;
  assert.equal(session.state, a, "a read is not a change");
  session.update({ ...a.doc, cells: 1 });
  assert.notEqual(session.state, a);
});

test("remove is undoable inside the window and gone after it", () => {
  const { session, library, timers } = makeSession();
  session.rename("Keep me");
  session.save();
  const savedId = session.state.id;
  session.new({ force: true });

  assert.equal(session.remove(savedId), true);
  assert.equal(library.list().length, 0);
  assert.equal(session.state.canUndoRemove, true);

  assert.equal(session.undoRemove(), true);
  assert.equal(library.list().length, 1);
  assert.equal(library.list()[0].id, savedId, "restored under the same id");
  assert.equal(library.list()[0].name, "Keep me");

  session.remove(savedId);
  timers.run(); // the window closes
  assert.equal(session.state.canUndoRemove, false);
  assert.equal(session.undoRemove(), false);
});

test("removing the open document leaves it open, unsaved again", () => {
  const { session, library } = makeSession();
  session.rename("Open one");
  session.update({ ...session.state.doc, cells: 8 });
  session.save();
  session.remove();
  assert.equal(library.list().length, 0);
  assert.equal(session.state.id, null);
  assert.equal(session.state.dirty, true);
  assert.equal(session.state.doc.cells, 8, "the work is still on screen");
  session.undoRemove();
  assert.notEqual(session.state.id, null, "undo gives the identity back");
  assert.equal(session.state.dirty, false, "it was clean when removed");
});

test("a dirty session guards unload; a clean one does not", () => {
  const { session } = makeSession();
  const handlers = new Set();
  const target = {
    addEventListener: (_type, fn) => handlers.add(fn),
    removeEventListener: (_type, fn) => handlers.delete(fn),
  };
  const fire = () => {
    const event = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
    for (const handler of handlers) handler(event);
    return event;
  };

  const remove = session.guardUnload(target);
  assert.equal(fire().prevented, false, "clean: leave freely");
  session.update({ ...session.state.doc, cells: 1 });
  assert.equal(fire().prevented, true, "dirty: the browser asks");
  session.save();
  assert.equal(fire().prevented, false);
  remove();
  assert.equal(handlers.size, 0);
});

test("unsaved work becomes a draft, debounced, and the draft clears on save", () => {
  const { session, library, timers } = makeSession();
  session.update({ ...session.state.doc, cells: 2 });
  session.update({ ...session.state.doc, cells: 3 });
  assert.equal(library.readDraft(), null, "not yet: debounced");
  assert.equal(timers.pending, 1, "one timer, not one per keystroke");
  timers.run();
  assert.equal(library.readDraft().cells, 3);
  assert.equal(session.hasDraft(), true);

  session.save();
  assert.equal(library.readDraft(), null, "saved work is not a draft");
});

test("a draft from a previous visit can be restored as a dirty document", () => {
  const { session, library } = makeSession();
  library.saveDraft(library ? session.state.doc && { ...session.state.doc, name: "Crashed", cells: 7 } : null);
  assert.equal(session.hasDraft(), true);
  assert.equal(session.restoreDraft(), true);
  assert.equal(session.state.name, "Crashed");
  assert.equal(session.state.doc.cells, 7);
  assert.equal(session.state.dirty, true);
  assert.equal(session.state.id, null);
});

test("subscribers hear every change and get a frozen state", () => {
  const { session } = makeSession();
  const seen = [];
  const stop = session.subscribe((state) => seen.push(state));
  session.update({ ...session.state.doc, cells: 1 });
  session.rename("Two");
  session.save();
  assert.equal(seen.length, 3);
  assert.ok(Object.isFrozen(seen[0]));
  assert.deepEqual(seen.map((s) => s.dirty), [true, true, false]);
  stop();
  session.update({ ...session.state.doc, cells: 2 });
  assert.equal(seen.length, 3, "unsubscribed");
});

test("the verbs report what they did, in words a host can toast", () => {
  const { session, events } = makeSession();
  session.rename("Named");
  session.save();
  session.duplicate();
  session.remove();
  session.undoRemove();
  assert.deepEqual(
    events.map((e) => e.name),
    ["document.renamed", "document.saved", "document.duplicated", "document.removed", "document.restored"],
  );
});

test("the picker renames any entry, its document too, and the open one keeps its state", () => {
  const { session, library } = makeSession();
  session.rename("Level A");
  session.save();
  const open = session.state.id;
  const other = library.save({ name: "Level B", cells: 2 }, { id: "other" });
  session.update({ ...session.state.doc, cells: 5 });

  const renamed = session.renameEntry(other.id, "  Level Two  ");
  assert.equal(renamed.name, "Level Two");
  assert.equal(library.read(other.id).name, "Level Two", "the document agrees with its label");
  assert.equal(session.state.id, open, "renaming another entry opens nothing");

  session.renameEntry(open, "Level One");
  assert.equal(session.state.name, "Level One");
  assert.equal(session.state.savedName, "Level One");
  assert.equal(session.state.renamed, false, "the shelf already has the name, so there is nothing to ask");
  assert.equal(session.state.dirty, true, "and the unsaved edit is still unsaved");
  assert.equal(library.read(open).cells, 0, "the rename did not save it");
  assert.equal(session.renameEntry("nope", "X"), null);
});

test("the picker duplicates an entry without leaving the document that is open", () => {
  const { session, library } = makeSession();
  session.rename("Level A");
  session.save();
  const open = session.state.id;
  const heard = [];
  session.subscribe(() => heard.push(library.list().length));
  const copy = session.duplicateEntry(open);
  assert.equal(copy.name, "Level A (copy)");
  assert.equal(session.state.id, open, "still in the original");
  assert.equal(library.list().length, 2);
  assert.deepEqual(heard, [2], "and a picker listening hears the shelf change");
  assert.equal(session.duplicateEntry("nope"), null);
});

test("a save is stamped with when it happened, every time; a restore keeps its own", async () => {
  const { session, library } = makeSession();
  const first = session.save();
  await new Promise((resolve) => setTimeout(resolve, 20));
  session.update({ ...session.state.doc, cells: 2 });
  const second = session.save();
  assert.ok(second.savedAt > first.savedAt, "saving again says so — it had kept the first time");
  assert.equal(session.state.savedAt, second.savedAt);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const copy = session.duplicate();
  assert.ok(copy.savedAt > second.savedAt, "a copy made now was saved now");
  await new Promise((resolve) => setTimeout(resolve, 20));
  const shelfCopy = session.duplicateEntry(copy.id);
  assert.ok(shelfCopy.savedAt > copy.savedAt);
  session.remove(shelfCopy.id);
  session.undoRemove();
  assert.equal(library.list().find((entry) => entry.id === shelfCopy.id).savedAt, shelfCopy.savedAt, "undoing a delete keeps the entry's own time");
});

test("without a shelf the session still edits, and the shelf verbs say so", () => {
  const { session } = makeSession({ library: null });
  session.update({ ...session.state.doc, cells: 1 });
  assert.equal(session.state.hasShelf, false);
  assert.equal(session.save(), null);
  assert.equal(session.duplicate(), null);
  assert.equal(session.duplicateEntry("nope"), null);
  assert.equal(session.renameEntry("nope", "X"), null);
  assert.equal(session.open("nope"), false);
  assert.equal(session.remove(), false);
  assert.deepEqual(session.entries(), []);
  assert.equal(session.state.dirty, true, "editing itself is unaffected");
});
