// The IndexedDB facade, exercised through its injectable backend.
import assert from "node:assert/strict";
import test from "node:test";
import {
  createIndexedDbMemoryBackend,
  createIndexedDbStorage,
  defineFormat,
  defineLibrary,
  resolveStorage,
} from "../core/index.js";

test("reads and writes are synchronous, and the backend hears them in order once flushed", async () => {
  const backend = createIndexedDbMemoryBackend();
  const store = createIndexedDbStorage({ backend });
  store.setItem("a", "1");
  store.setItem("b", "2");
  store.removeItem("a");
  assert.equal(store.getItem("a"), null, "gone at once, without waiting on anything");
  assert.equal(store.getItem("b"), "2", "there at once");
  assert.equal(backend.held.size, 0, "the backend has not been written yet -- that is the point of the queue");
  await store.flush();
  assert.deepEqual(backend.operations, [["put", "a"], ["put", "b"], ["remove", "a"]], "committed in the order they were made");
  assert.deepEqual([...backend.held], [["b", "2"]]);
  assert.equal(store.persistent, true);
});

test("ready loads what the backend held, and does not clobber a write that came first", async () => {
  const backend = createIndexedDbMemoryBackend([["shelf", "old"], ["other", "kept"]]);
  const store = createIndexedDbStorage({ backend });
  assert.equal(store.getItem("shelf"), null, "before ready the store knows nothing");
  store.setItem("shelf", "newer");
  await store.ready;
  assert.equal(store.getItem("shelf"), "newer", "the write made before the load survived it");
  assert.equal(store.getItem("other"), "kept", "and what the backend held arrived");
  await store.flush();
  assert.equal(backend.held.get("shelf"), "newer");
});

test("a first run carries the old localStorage shelf across, commits it, then lets go of the originals", async () => {
  const fake = new Map([["shelf", "from-local"], ["draft", "draft-from-local"], ["unrelated", "stays"]]);
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => (fake.has(key) ? fake.get(key) : null),
    setItem: (key, value) => { fake.set(key, value); },
    removeItem: (key) => { fake.delete(key); },
  };
  try {
    const backend = createIndexedDbMemoryBackend([["draft", "already-in-idb"]]);
    const events = [];
    const store = createIndexedDbStorage({ backend, migrateFrom: ["shelf", "draft", "missing"], report: (name, data) => events.push([name, data]) });
    await store.ready;
    assert.equal(store.getItem("shelf"), "from-local", "the shelf came across");
    assert.equal(store.getItem("draft"), "already-in-idb", "a key the backend already held is not overwritten by the old copy");
    assert.equal(backend.held.get("shelf"), "from-local", "and was committed");
    assert.equal(fake.has("shelf"), false, "the original is let go once the copy is safe");
    assert.equal(fake.has("draft"), true, "an original that was NOT migrated is left alone");
    assert.equal(fake.get("unrelated"), "stays", "keys not asked about are untouched");
    assert.deepEqual(events, [["storage.migrated", { keys: ["shelf"], removed: true }]]);
  } finally {
    if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous;
  }
});

test("with no backend the store still works, and says it will not survive a reload", async () => {
  const store = createIndexedDbStorage({ backend: null });
  store.setItem("k", "v");
  assert.equal(store.getItem("k"), "v");
  await store.ready;
  await store.flush();
  assert.equal(store.persistent, false);
  // resolveStorage takes the store's own word for it, where a plain Storage has none to give.
  assert.equal(resolveStorage(store).persistent, false);
  assert.equal(resolveStorage({ getItem: () => null, setItem() {}, removeItem() {} }).persistent, true);
});

test("a library over the facade sees a shelf once ready, and a save reaches the backend after a flush", async () => {
  const format = defineFormat({ format: "idb-test", version: 1, sanitize: (raw) => ({ name: String(raw?.name ?? "Untitled") }) });
  const backend = createIndexedDbMemoryBackend();
  // First visit: save through one library, then flush, as a host would before closing.
  const first = defineLibrary({ format, key: "shelf", storage: createIndexedDbStorage({ backend }) });
  await first.ready;
  const saved = first.save({ name: "Sector One" });
  assert.ok(saved, "the synchronous save succeeded against the Map");
  await first.flush();
  assert.ok(backend.held.has("shelf"), "and the shelf is in the backend");
  // Second visit: a fresh facade over the same backend. Nothing is on the shelf
  // until ready, and everything is after it -- which is why a host waits.
  const second = defineLibrary({ format, key: "shelf", storage: createIndexedDbStorage({ backend }) });
  assert.deepEqual(second.list(), [], "before ready the shelf reads empty");
  await second.ready;
  assert.deepEqual(second.list().map((entry) => entry.name), ["Sector One"], "after ready it is back");
});

test("a telemetry instance is a report sink too, as everywhere else in core", async () => {
  const events = [];
  const backend = createIndexedDbMemoryBackend();
  backend.put = async () => { throw new Error("quota exceeded"); };
  const store = createIndexedDbStorage({ backend, report: { event: (name, data) => events.push([name, data.key]) } });
  await store.ready;
  store.setItem("shelf", "[]");
  await store.flush();
  assert.deepEqual(events, [["storage.write-failed", "shelf"]]);
  assert.equal(store.persistent, false);
  assert.equal(store.getItem("shelf"), "[]", "the Map still serves what the backend refused");
});
