import assert from "node:assert/strict";
import test from "node:test";

import { defineFormat } from "../core/document.js";
import { defineLibrary } from "../core/library.js";
import { fakeStorage } from "./helpers.mjs";

/** A document with one field that clamps, which is all these tests need. */
function testFormat() {
  return defineFormat({
    format: "test-doc",
    version: 2,
    sanitize: (raw) => ({
      name: typeof raw.name === "string" ? raw.name : "Untitled",
      size: Number.isFinite(Number(raw.size)) ? Math.min(100, Math.max(0, Number(raw.size))) : 0,
    }),
  });
}

function makeLibrary(options = {}) {
  const storage = options.storage ?? fakeStorage();
  return {
    storage,
    library: defineLibrary({
      format: options.format ?? testFormat(),
      key: "game.docs.v1",
      draftKey: "game.draft.v1",
      storage,
      ...options.library,
    }),
  };
}

test("a saved document comes back out", () => {
  const { library } = makeLibrary();
  const entry = library.save({ name: "First", size: 5 });
  assert.ok(entry.id);
  assert.equal(entry.name, "First");
  assert.equal(library.list().length, 1);
  assert.equal(library.read(entry.id).name, "First");
  assert.equal(library.read(entry.id).size, 5);
});

test("saving the same name twice overwrites rather than growing a second copy", () => {
  const { library } = makeLibrary();
  const first = library.save({ name: "Sector", size: 1 });
  const second = library.save({ name: "Sector", size: 9 });
  assert.equal(first.id, second.id, "the same name is the same slot");
  assert.equal(library.list().length, 1);
  assert.equal(library.read(first.id).size, 9);
});

test("an explicit id overwrites even when the name changed", () => {
  const { library } = makeLibrary();
  const first = library.save({ name: "Draft name", size: 1 });
  const renamed = library.save({ name: "Final name", size: 2 }, { id: first.id });
  assert.equal(renamed.id, first.id);
  assert.equal(library.list().length, 1);
  assert.equal(library.read(first.id).name, "Final name");
});

test("the document is parsed on the way in and on the way out", () => {
  const { library } = makeLibrary();
  // 5000 is over the clamp; the shelf must not be able to hold an invalid one.
  const entry = library.save({ name: "Huge", size: 5000 });
  assert.equal(library.read(entry.id).size, 100);
});

test("an entry that will not parse is dropped, not fatal", () => {
  const { storage, library } = makeLibrary();
  library.save({ name: "Good", size: 1 });
  const shelf = JSON.parse(storage.getItem("game.docs.v1"));
  shelf.entries.push({ id: "broken", name: "Bad", document: { format: "somebody-elses-game" } });
  storage.setItem("game.docs.v1", JSON.stringify(shelf));

  const events = [];
  const { library: reopened } = makeLibrary({ storage, library: { report: (name) => events.push(name) } });
  const names = reopened.list().map((entry) => entry.name);
  assert.deepEqual(names, ["Good"], "the readable entry survives its neighbour");
  assert.ok(events.includes("library.entry-rejected"));
});

test("removing and renaming", () => {
  const { library } = makeLibrary();
  const a = library.save({ name: "A", size: 1 });
  const b = library.save({ name: "B", size: 2 });
  assert.equal(library.rename(a.id, "A renamed").name, "A renamed");
  assert.equal(library.read(a.id).name, "A", "rename is the shelf label, not the document");
  assert.ok(library.remove(b.id));
  assert.equal(library.remove(b.id), false, "removing twice is not an error, just false");
  assert.deepEqual(library.list().map((entry) => entry.name), ["A renamed"]);
});

test("readByName finds a document without knowing its id", () => {
  const { library } = makeLibrary();
  library.save({ name: "Orbit 82", size: 3 });
  assert.equal(library.readByName("orbit 82").size, 3, "matching ignores case");
  assert.equal(library.readByName("nothing here"), null);
});

test("the cap drops the oldest, never the one just saved", () => {
  const { library } = makeLibrary({ library: { limit: 3 } });
  // savedAt travels through the document, so 'oldest' is well defined here
  // without leaning on a real clock.
  library.save({ name: 'A', size: 1, savedAt: '2026-01-01T00:00:00.000Z' });
  library.save({ name: 'B', size: 2, savedAt: '2026-02-01T00:00:00.000Z' });
  library.save({ name: 'C', size: 3, savedAt: '2026-03-01T00:00:00.000Z' });
  assert.equal(library.list().length, 3);

  library.save({ name: 'D', size: 4, savedAt: '2026-04-01T00:00:00.000Z' });
  assert.deepEqual(
    library.list().map((entry) => entry.name),
    ['D', 'C', 'B'],
    'the newest save must survive its own cap',
  );
  assert.equal(library.readByName('A'), null);
});

test("uniqueName avoids overwriting somebody else's work", () => {
  const { library } = makeLibrary();
  library.save({ name: "Orbit 82", size: 1 });
  library.save({ name: "Orbit 82 (shared)", size: 1 });
  assert.equal(library.uniqueName("New Design"), "New Design");
  assert.equal(library.uniqueName("Orbit 82", { suffix: "shared" }), "Orbit 82 (shared 2)");
});

test("uniqueName keeps the result inside the length limit", () => {
  const { library } = makeLibrary();
  const long = "x".repeat(48);
  library.save({ name: long, size: 1 });
  const next = library.uniqueName(long, { maxLength: 48 });
  assert.ok(next.length <= 48, `${next.length} should not exceed 48`);
  assert.notEqual(next.toLowerCase(), long.toLowerCase());
});

test("a legacy shelf is migrated once and rewritten in this module's shape", () => {
  const storage = fakeStorage();
  // Starline's shape: an object map of name to document.
  storage.setItem("game.docs.v1", JSON.stringify({
    "Old One": { name: "Old One", size: 4 },
    "Old Two": { name: "Old Two", size: 6 },
  }));
  const { library } = makeLibrary({
    storage,
    library: {
      migrate: (raw) => Object.entries(raw).map(([name, document]) => ({ name, document })),
    },
  });
  assert.deepEqual(library.list().map((entry) => entry.name).sort(), ["Old One", "Old Two"]);
  assert.equal(library.readByName("Old Two").size, 6);

  // The first write puts it in the current shape, so migrate stops running.
  library.save({ name: "Old One", size: 7 });
  const stored = JSON.parse(storage.getItem("game.docs.v1"));
  assert.equal(stored.version, 1);
  assert.ok(Array.isArray(stored.entries));
});

test("a migrate that throws leaves an empty shelf rather than a crash", () => {
  const storage = fakeStorage();
  storage.setItem("game.docs.v1", JSON.stringify({ nonsense: true }));
  const { library } = makeLibrary({
    storage,
    library: { migrate: () => { throw new Error("unreadable"); } },
  });
  assert.deepEqual(library.list(), []);
});

test("unparseable JSON on the key is an empty shelf, not a throw", () => {
  const storage = fakeStorage();
  storage.setItem("game.docs.v1", "{ truncated");
  const { library } = makeLibrary({ storage });
  assert.deepEqual(library.list(), []);
  assert.ok(library.save({ name: "Fresh", size: 1 }), "and it is still writable");
});

test("the draft is separate from the shelf", () => {
  const { library } = makeLibrary();
  assert.equal(library.readDraft(), null);
  assert.ok(library.saveDraft({ name: "Working", size: 2 }));
  assert.equal(library.readDraft().name, "Working");
  assert.equal(library.list().length, 0, "a draft is not a named save");
  assert.ok(library.clearDraft());
  assert.equal(library.readDraft(), null);
});

test("a corrupt draft reads as no draft", () => {
  const { storage, library } = makeLibrary();
  storage.setItem("game.draft.v1", "not json at all");
  assert.equal(library.readDraft(), null);
});

test("without a draftKey the draft methods are honest no-ops", () => {
  const storage = fakeStorage();
  const library = defineLibrary({ format: testFormat(), key: "k", storage });
  assert.equal(library.saveDraft({ name: "x" }), false);
  assert.equal(library.readDraft(), null);
  assert.equal(library.clearDraft(), false);
});

test("a browser that refuses to persist degrades instead of throwing", () => {
  const events = [];
  const library = defineLibrary({
    format: testFormat(),
    key: "game.docs.v1",
    draftKey: "game.draft.v1",
    storage: fakeStorage({ failOnWrite: true }),
    report: (name, data) => events.push([name, data]),
  });
  assert.doesNotThrow(() => library.save({ name: "Lost", size: 1 }));
  assert.equal(library.save({ name: "Lost", size: 1 }), null, "a refused write reports null");
  assert.equal(library.saveDraft({ name: "Lost" }), false);
  assert.equal(library.available, false);
  const blocked = events.filter(([name]) => name === "library.storage-blocked");
  assert.equal(blocked.length, 1, "reported once, not once per write");
});

test("passing null storage keeps everything in memory", () => {
  const library = defineLibrary({ format: testFormat(), key: "k", storage: null });
  assert.equal(library.available, false, "memory does not survive a reload and says so");
  const entry = library.save({ name: "Ephemeral", size: 1 });
  assert.equal(library.read(entry.id).name, "Ephemeral");
});

test("a library needs a format and a key", () => {
  assert.throws(() => defineLibrary({ key: "k" }), /needs a document format/);
  assert.throws(() => defineLibrary({ format: testFormat() }), /needs a storage key/);
});

test("entries() returns documents too, in one read", () => {
  const { library } = makeLibrary();
  library.save({ name: "A", size: 1, savedAt: "2026-01-01T00:00:00.000Z" });
  library.save({ name: "B", size: 2, savedAt: "2026-02-01T00:00:00.000Z" });
  const entries = library.entries();
  assert.deepEqual(entries.map((entry) => entry.name), ["B", "A"], "newest first, like list()");
  assert.equal(entries[0].document.size, 2, "and the document is right there");
  assert.ok(entries[0].id && entries[0].savedAt);
});

test("duplicate makes a second entry under a free name with a fresh id", () => {
  const { library } = makeLibrary();
  const original = library.save({ name: "Orbit", size: 3 });
  const copy = library.duplicate(original.id);
  assert.ok(copy);
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.name, "Orbit (copy)");
  assert.equal(library.read(copy.id).size, 3, "the same document inside");
  assert.equal(library.list().length, 2);
  assert.equal(library.duplicate(original.id).name, "Orbit (copy 2)", "the next one counts up");
  assert.equal(library.duplicate("no-such-id"), null);
});
