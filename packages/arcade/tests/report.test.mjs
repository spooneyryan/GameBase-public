import assert from "node:assert/strict";
import test from "node:test";

import { createReporter } from "../core/report.js";
import { createLoop } from "../core/loop.js";
import { defineSettings } from "../core/settings.js";
import { defineFormat, DocumentError } from "../core/document.js";
import { createTelemetry } from "../telemetry/index.js";
import { fakeClock, fakeEventTarget, fakeStorage } from "./helpers.mjs";

const noFrames = { requestFrame: () => 0, cancelFrame: () => {} };

// -- the sink contract --

test("a plain function is a valid sink", () => {
  const seen = [];
  const report = createReporter((name, data) => seen.push([name, data]));
  report("thing.happened", { n: 1 });
  assert.deepEqual(seen, [["thing.happened", { n: 1 }]]);
});

test("anything with an event method is a valid sink, which telemetry satisfies", () => {
  const seen = [];
  const report = createReporter({ event: (name, data) => seen.push([name, data]) });
  report("thing.happened", { n: 1 });
  assert.deepEqual(seen, [["thing.happened", { n: 1 }]]);
});

test("no sink is free and silent", () => {
  for (const sink of [undefined, null, false, {}, 42]) {
    const report = createReporter(sink);
    assert.doesNotThrow(() => report("thing.happened", { n: 1 }));
  }
});

test("throttling reports the first, counts the rest, and folds the count into the next", () => {
  const clock = fakeClock();
  const seen = [];
  const report = createReporter((name, data) => seen.push([name, data]), {
    throttleMs: 1000,
    now: clock.now,
  });

  report("loop.overrun", { steps: 8 });          // reported
  for (let i = 0; i < 20; i += 1) report("loop.overrun", { steps: 8 });   // suppressed
  assert.equal(seen.length, 1);

  clock.advance(1500);
  report("loop.overrun", { steps: 8 });
  assert.equal(seen.length, 2);
  assert.equal(seen[1][1].suppressed, 20, "the caller learns how many were swallowed");
});

test("throttling is per event name", () => {
  const clock = fakeClock();
  const seen = [];
  const report = createReporter((name) => seen.push(name), { throttleMs: 1000, now: clock.now });
  report("a");
  report("b");
  report("a");
  assert.deepEqual(seen, ["a", "b"], "b is not suppressed by a");
});

// -- what the modules actually report --

test("the loop reports falling behind real time", () => {
  const seen = [];
  const loop = createLoop({
    fixedStep: 0.01,
    maxStepsPerFrame: 4,
    update: () => {},
    report: (name, data) => seen.push([name, data]),
    ...noFrames,
  });
  loop.step(0);
  loop.step(5000);      // far more than 4 steps' worth

  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], "loop.overrun");
  assert.equal(seen[0][1].steps, 4);
  assert.ok(seen[0][1].droppedMs > 0, "says how much simulation time was discarded");
});

test("a loop that keeps up reports nothing", () => {
  const seen = [];
  const loop = createLoop({
    fixedStep: 0.01,
    update: () => {},
    report: (name) => seen.push(name),
    ...noFrames,
  });
  loop.step(0);
  loop.step(16);
  loop.step(32);
  assert.deepEqual(seen, []);
});

test("settings report blocked storage once, not on every write", () => {
  const seen = [];
  const settings = defineSettings({
    namespace: "test",
    fields: { volume: { type: "integer", min: 0, max: 10, default: 5 } },
    storage: fakeStorage({ failOnWrite: true }),
    report: (name, data) => seen.push([name, data]),
  });
  settings.set("volume", 1);
  settings.set("volume", 2);
  settings.set("volume", 3);

  assert.equal(seen.length, 1, "one report, however many writes fail");
  assert.equal(seen[0][0], "settings.storage-blocked");
  assert.equal(seen[0][1].namespace, "test");
});

test("settings with working storage report nothing", () => {
  const seen = [];
  const settings = defineSettings({
    namespace: "test",
    fields: { volume: { type: "integer", min: 0, max: 10, default: 5 } },
    storage: fakeStorage(),
    report: (name) => seen.push(name),
  });
  settings.set("volume", 9);
  assert.deepEqual(seen, []);
});

test("a document format reports why it turned something away", () => {
  const seen = [];
  const Level = defineFormat({
    format: "test-level",
    version: 2,
    sanitize: (raw) => ({ items: raw.items ?? [] }),
    report: (name, data) => seen.push([name, data]),
  });

  assert.throws(() => Level.parse({ format: "something-else", version: 1 }), DocumentError);
  assert.throws(() => Level.parse({ format: "test-level", version: 99 }), DocumentError);
  assert.throws(() => Level.parse("{broken"), DocumentError);

  assert.deepEqual(seen.map(([, data]) => data.reason), ["foreign", "future", "corrupt"]);
  assert.equal(seen[0][0], "document.rejected");
});

test("a document over the share cap is reported separately from a bad import", () => {
  const seen = [];
  const Level = defineFormat({
    format: "test-level",
    version: 1,
    maxBytes: 128,
    sanitize: (raw) => ({ items: raw.items ?? [] }),
    report: (name, data) => seen.push([name, data]),
  });
  const big = { format: "test-level", version: 1, items: Array.from({ length: 50 }, (_, i) => i) };
  assert.throws(() => Level.encodeShare(big), (error) => error.reason === "too-large");

  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], "document.too-large-to-share");
  assert.ok(seen[0][1].kilobytes >= seen[0][1].capKilobytes);
});

test("a successful parse reports nothing", () => {
  const seen = [];
  const Level = defineFormat({
    format: "test-level",
    version: 1,
    sanitize: (raw) => ({ items: raw.items ?? [] }),
    report: (name) => seen.push(name),
  });
  Level.parse({ format: "test-level", version: 1, items: [1, 2] });
  assert.deepEqual(seen, []);
});

// -- the whole path, end to end --

test("a telemetry instance can be handed straight to core modules", async () => {
  const sent = [];
  const telemetry = createTelemetry({
    app: "test-game",
    endpoint: "https://collector.test/x",
    enabled: true,
    flushIntervalMs: 0,
    document: Object.assign(fakeEventTarget(), { visibilityState: "visible" }),
    window: fakeEventTarget(),
    send: (_endpoint, payload) => { sent.push(payload); return true; },
  });

  // No adapter: telemetry has an `event` method, which is the whole contract.
  const settings = defineSettings({
    namespace: "test",
    fields: { volume: { type: "integer", min: 0, max: 10, default: 5 } },
    storage: fakeStorage({ failOnWrite: true }),
    report: telemetry,
  });
  settings.set("volume", 1);

  const loop = createLoop({
    fixedStep: 0.01,
    maxStepsPerFrame: 2,
    update: () => {},
    report: telemetry,
    ...noFrames,
  });
  loop.step(0);
  loop.step(1000);

  await telemetry.flush();
  const names = sent[0].events.map((event) => event.name);
  assert.ok(names.includes("settings.storage-blocked"));
  assert.ok(names.includes("loop.overrun"));
});

test("core never imports telemetry, so the layering cannot invert", async () => {
  // The rule this whole file exists to protect: telemetry may import core,
  // never the reverse. A static check is the only thing that keeps it true —
  // one careless import would cost core its zero-dependency property and its
  // ability to be tested without a DOM.
  const { readFile, readdir } = await import("node:fs/promises");
  const { join, resolve } = await import("node:path");
  const root = resolve(import.meta.dirname, "..");

  for (const layer of ["core", "platform"]) {
    const directory = join(root, layer);
    for (const file of await readdir(directory)) {
      if (!file.endsWith(".js")) continue;
      const source = await readFile(join(directory, file), "utf8");
      const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
      const upward = imports.filter((specifier) =>
        specifier.includes("telemetry") || specifier.includes("/net/") || specifier.includes("/skin/"));
      assert.deepEqual(upward, [], `${layer}/${file} imports upward: ${upward.join(", ")}`);
    }
  }
});

test("platform may import core, and skin may import core", async () => {
  // The check above is only meaningful if the allowed direction is exercised.
  const { readFile } = await import("node:fs/promises");
  const { join, resolve } = await import("node:path");
  const root = resolve(import.meta.dirname, "..");
  const skin = await readFile(join(root, "skin", "skin.js"), "utf8");
  assert.match(skin, /from "\.\.\/core\/validate\.js"/, "skin reuses core's guards");
});
