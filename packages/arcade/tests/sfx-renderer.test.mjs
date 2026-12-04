// The off-thread renderer: the key, the cache, the coalescing, the fallback,
// and the worker protocol.
//
// Node's `worker_threads` is not the browser's `Worker`, so the real thread is
// exercised through a small adapter at the foot of this file rather than left
// untested — the protocol is the part most likely to be wrong, and a fake that
// agrees with the client by construction would prove nothing about it.

import test from "node:test";
import assert from "node:assert/strict";
import { Worker as NodeWorker } from "node:worker_threads";

import {
  createDefaultSfx,
  createSfxPreset,
  createSfxRenderer,
  normalizeSfx,
  renderSfx,
  sfxRenderKey,
  SFX_PRESETS,
} from "../sfx/index.js";
import { handleRenderRequest } from "../sfx/worker.js";

// -- the cache key --

test("the render key ignores the name and nothing else", () => {
  const base = normalizeSfx(createDefaultSfx());
  const renamed = normalizeSfx({ ...base, name: "Something Else Entirely" });
  assert.equal(sfxRenderKey(base, 44100), sfxRenderKey(renamed, 44100), "name is not audible");

  // Explicit targets rather than `+ 1`: several fields default to the top of
  // their range, where a nudge upward clamps straight back and the assertion
  // passes for the wrong reason. The first check is that the field really moved.
  for (const [field, value] of [
    ["frequency", 880], ["sustain", 0.5], ["bitDepth", 8],
    ["lowPassSweep", 3], ["seed", 12345], ["volume", 0.25],
  ]) {
    const moved = normalizeSfx({ ...base, [field]: value });
    assert.notEqual(moved[field], base[field], `${field} did not actually move`);
    assert.notEqual(sfxRenderKey(base, 44100), sfxRenderKey(moved, 44100), field);
  }
  assert.notEqual(sfxRenderKey(base, 44100), sfxRenderKey(base, 22050), "sample rate counts");
  assert.notEqual(
    sfxRenderKey(base, 44100),
    sfxRenderKey(normalizeSfx({ ...base, wave: "noise" }), 44100),
    "waveform counts",
  );
});

test("neighbouring seeds do not collide", () => {
  const base = normalizeSfx(createDefaultSfx());
  const keys = new Set();
  for (let seed = 1; seed <= 2000; seed += 1) {
    keys.add(sfxRenderKey(normalizeSfx({ ...base, seed }), 44100));
  }
  assert.equal(keys.size, 2000, "every seed got its own key");
});

// -- without a worker --

test("with no worker available it still renders, on this thread", async () => {
  const renderer = createSfxRenderer({ useWorker: false });
  const definition = createSfxPreset("Blip", 1);
  const samples = await renderer.render(definition);
  assert.ok(samples, "resolved with samples");
  assert.deepEqual(samples, renderSfx(definition, { sampleRate: 44100 }), "and the right ones");
  assert.equal(renderer.offThread, false);
  assert.equal(renderer.stats.onThread, 1);
  renderer.destroy();
});

test("a second request for the same document is served from cache", async () => {
  const renderer = createSfxRenderer({ useWorker: false });
  const definition = createSfxPreset("Coin", 1);
  const first = await renderer.render(definition);
  const second = await renderer.render(definition);
  assert.equal(second, first, "the very same buffer");
  assert.equal(renderer.stats.onThread, 1, "rendered once");
  // A different name is the same sound.
  const renamed = await renderer.render({ ...normalizeSfx(definition), name: "Renamed" });
  assert.equal(renamed, first);
  assert.equal(renderer.stats.onThread, 1, "still once");
  renderer.destroy();
});

test("the cache evicts oldest first and keeps the newest", async () => {
  const renderer = createSfxRenderer({ useWorker: false, cacheSize: 2 });
  const base = createDefaultSfx();
  await renderer.render({ ...base, frequency: 100 });
  await renderer.render({ ...base, frequency: 200 });
  await renderer.render({ ...base, frequency: 300 });
  assert.equal(renderer.stats.cached, 2, "held to its size");
  await renderer.render({ ...base, frequency: 100 });
  assert.equal(renderer.stats.onThread, 4, "the evicted one had to be rendered again");
  renderer.destroy();
});

test("renderSync fills the cache the async path then hits", async () => {
  const renderer = createSfxRenderer({ useWorker: false });
  const definition = createSfxPreset("Laser", 1);
  const warmed = renderer.renderSync(definition);
  assert.deepEqual(warmed, renderSfx(definition, { sampleRate: 44100 }));
  const later = await renderer.render(definition);
  assert.equal(later, warmed, "pre-warming worked");
  assert.equal(renderer.stats.onThread, 1);
  renderer.destroy();
});

// -- coalescing --

test("a burst of requests renders only the last one", async () => {
  // A worker that never answers on its own schedule: the client must still
  // collapse the queue behind whatever is in flight.
  const sent = [];
  let respond = null;
  class HeldWorker {
    constructor() { this.onmessage = null; this.onerror = null; }
    postMessage(message) {
      sent.push(message);
      respond = () => this.onmessage({
        data: { id: message.id, samples: renderSfx(message.definition, { sampleRate: message.sampleRate }) },
      });
    }
    terminate() {}
  }

  const renderer = createSfxRenderer({ WorkerImpl: HeldWorker, workerUrl: "ignored" });
  const base = createDefaultSfx();

  const first = renderer.render({ ...base, frequency: 100 });
  // These three all queue behind the first, and each supersedes the last.
  const second = renderer.render({ ...base, frequency: 200 });
  const third = renderer.render({ ...base, frequency: 300 });
  const fourth = renderer.render({ ...base, frequency: 400 });

  assert.equal(sent.length, 1, "only the first went out");
  respond();
  assert.ok(await first, "the in-flight one completed");
  assert.equal(await second, null, "superseded");
  assert.equal(await third, null, "superseded");

  assert.equal(sent.length, 2, "then exactly one more went out");
  assert.equal(sent[1].definition.frequency, 400, "and it was the newest");
  respond();
  assert.ok(await fourth, "the survivor completed");

  renderer.destroy();
});

test("a worker that dies falls back to this thread and strands nothing", async () => {
  class DyingWorker {
    constructor() { this.onmessage = null; this.onerror = null; }
    postMessage() { queueMicrotask(() => this.onerror(new Error("worker died"))); }
    terminate() {}
  }
  const renderer = createSfxRenderer({ WorkerImpl: DyingWorker, workerUrl: "ignored" });
  const definition = createSfxPreset("Hit", 1);
  const samples = await renderer.render(definition);
  assert.ok(samples, "the promise settled rather than hanging");
  assert.deepEqual(samples, renderSfx(definition, { sampleRate: 44100 }));
  assert.equal(renderer.offThread, false, "and it stopped trying");
  renderer.destroy();
});

test("destroy settles what is outstanding", async () => {
  class SilentWorker {
    constructor() { this.onmessage = null; this.onerror = null; }
    postMessage() {}
    terminate() {}
  }
  const renderer = createSfxRenderer({ WorkerImpl: SilentWorker, workerUrl: "ignored" });
  const pending = renderer.render(createSfxPreset("Jump", 1));
  renderer.destroy();
  assert.equal(await pending, null, "no promise left hanging");
  assert.equal(await renderer.render(createSfxPreset("Jump", 1)), null, "and it stays shut");
});

// -- the worker protocol itself --

test("the worker handler echoes the id and renders what was asked for", () => {
  const definition = createSfxPreset("Powerup", 1);
  const good = handleRenderRequest({ id: 7, definition, sampleRate: 44100 });
  assert.equal(good.id, 7, "the id comes back, so a reply can be matched");
  assert.equal(good.error, undefined);
  assert.deepEqual(good.samples, renderSfx(definition, { sampleRate: 44100 }));
});

test("the worker handler answers garbage rather than dying on it", () => {
  // Every path through the message port has been structured-cloned, so the
  // realistic bad input is a stale or hand-written document, not an exotic
  // object. `normalizeSfx` clamps all of it -- what matters here is that the
  // handler always produces a reply, because a request with no reply strands
  // the promise waiting on it.
  for (const definition of [null, undefined, "nonsense", 42, {}, { wave: "gargle", sustain: -5 }]) {
    const reply = handleRenderRequest({ id: 1, definition, sampleRate: 44100 });
    assert.equal(reply.id, 1);
    assert.ok(reply.samples instanceof Float32Array, `${String(definition)} still rendered`);
    assert.ok(reply.samples.length > 0);
  }
  // And an impossible sample rate is clamped, not thrown on.
  const clamped = handleRenderRequest({ id: 2, definition: createSfxPreset("Blip", 1), sampleRate: -1 });
  assert.ok(clamped.samples instanceof Float32Array);
});

test("a real thread renders the same bits this one would", async () => {
  // Node's Worker is not the browser's, so adapt it to the two members the
  // renderer uses. The worker file under test is the same one a browser loads.
  const shim = `
    import { parentPort } from "node:worker_threads";
    import { handleRenderRequest } from ${JSON.stringify(new URL("../sfx/worker.js", import.meta.url).href)};
    parentPort.on("message", (request) => parentPort.postMessage(handleRenderRequest(request)));
  `;

  class NodeWorkerAdapter {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
      this.inner = new NodeWorker(shim, { eval: true });
      this.inner.on("message", (data) => this.onmessage?.({ data }));
      this.inner.on("error", (error) => this.onerror?.(error));
    }
    postMessage(message) { this.inner.postMessage(message); }
    terminate() { void this.inner.terminate(); }
  }

  const renderer = createSfxRenderer({ WorkerImpl: NodeWorkerAdapter, workerUrl: "ignored" });
  try {
    for (const name of SFX_PRESETS) {
      const definition = createSfxPreset(name, 1);
      const offThread = await renderer.render(definition);
      const here = renderSfx(definition, { sampleRate: 44100 });
      assert.equal(offThread.length, here.length, `${name}: length`);
      assert.deepEqual(offThread, here, `${name}: the thread did not change the sound`);
    }
    assert.equal(renderer.stats.offThread, SFX_PRESETS.length, "every one came from the worker");
    assert.equal(renderer.stats.onThread, 0, "and none from this thread");
  } finally {
    renderer.destroy();
  }
});
