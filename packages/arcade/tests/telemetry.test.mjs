import assert from "node:assert/strict";
import test from "node:test";

import { createTelemetry } from "../telemetry/index.js";
import { createPerformanceMonitor } from "../core/perf.js";
import { fakeEventTarget } from "./helpers.mjs";

function harness(options = {}) {
  const sent = [];
  const documentRef = Object.assign(fakeEventTarget(), { visibilityState: "visible" });
  const windowRef = fakeEventTarget();
  const telemetry = createTelemetry({
    app: "test-game",
    endpoint: "https://collector.test/x",
    enabled: true,
    flushIntervalMs: 0,
    document: documentRef,
    window: windowRef,
    send: (_endpoint, payload) => { sent.push(payload); return true; },
    ...options,
  });
  return { telemetry, sent, documentRef, windowRef };
}

test("nothing is collected unless it is switched on", () => {
  const { telemetry, sent } = harness({ enabled: false });
  telemetry.event("started");
  telemetry.flush();
  assert.equal(telemetry.enabled, false);
  assert.equal(sent.length, 0);
});

test("nothing is collected without an endpoint, even when enabled", () => {
  const { telemetry } = harness({ endpoint: undefined });
  assert.equal(telemetry.enabled, false);
});

test("events buffer and flush as one payload", async () => {
  const { telemetry, sent } = harness();
  telemetry.event("level-start", { level: 1 });
  telemetry.timing("load", 1234.7);
  assert.equal(telemetry.pending, 2);
  await telemetry.flush();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].app, "test-game");
  assert.equal(sent[0].events.length, 2);
  assert.equal(sent[0].events[0].name, "level-start");
  assert.equal(sent[0].events[1].data.ms, 1235, "timings are rounded");
  assert.equal(telemetry.pending, 0, "the buffer is drained");
});

test("a hidden tab triggers a final flush", () => {
  const { telemetry, sent, documentRef } = harness();
  telemetry.event("played");
  documentRef.visibilityState = "hidden";
  documentRef.emit("visibilitychange");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].final, true, "sendBeacon at hide is the only reliable moment");
});

test("pagehide also flushes, for bfcache and iOS", () => {
  const { telemetry, sent, windowRef } = harness();
  telemetry.event("played");
  windowRef.emit("pagehide");
  assert.equal(sent.length, 1);
});

test("an empty buffer does not send", () => {
  const { telemetry, sent } = harness();
  telemetry.flush();
  assert.equal(sent.length, 0);
});

test("the buffer is capped, dropping the oldest", async () => {
  const { telemetry, sent } = harness({ maxBuffer: 3 });
  for (let index = 0; index < 10; index += 1) telemetry.event(`e${index}`);
  await telemetry.flush();
  assert.deepEqual(sent[0].events.map((event) => event.name), ["e7", "e8", "e9"],
    "what happened just before a crash matters more than the first frame");
});

test("uncaught errors are captured with a location but no source", () => {
  const { telemetry, sent, windowRef } = harness();
  windowRef.emit("error", { message: "boom", filename: "game.js", lineno: 42, colno: 7 });
  telemetry.flush();
  const event = sent[0].events[0];
  assert.equal(event.type, "error");
  assert.equal(event.name, "boom");
  assert.deepEqual(event.data, { source: "game.js", line: 42, column: 7 });
});

test("rejected promises are captured", () => {
  const { telemetry, sent, windowRef } = harness();
  windowRef.emit("unhandledrejection", { reason: new Error("nope") });
  telemetry.flush();
  assert.equal(sent[0].events[0].data.message, "nope");
});

test("a quality change from the perf monitor is recorded automatically", async () => {
  const perf = createPerformanceMonitor({ warmUpMs: 0, isHidden: () => false, degradeSamples: 2 });
  const { telemetry, sent } = harness({ perf });

  let now = 0;
  const feed = (fps, seconds) => {
    const frameMs = 1000 / fps;
    for (let index = 0; index <= fps * seconds; index += 1) { perf.frame(now); now += frameMs; }
  };
  feed(144, 4);
  feed(70, 4);

  await telemetry.flush();
  const quality = sent[0].events.find((event) => event.type === "quality");
  assert.ok(quality, "the degrade should have been recorded");
  assert.equal(quality.name, "degraded");
  assert.ok(quality.data.fpsMedian > 0);
  assert.ok(sent[0].perf, "the payload carries a perf summary");
});

test("a monitor can be attached after construction", async () => {
  const perf = createPerformanceMonitor({ warmUpMs: 0, isHidden: () => false, degradeSamples: 2 });
  // The realistic order: telemetry is wired first so it can be passed as a
  // report sink, and the monitor is created later alongside the game loop.
  const { telemetry, sent } = harness();
  telemetry.attachPerformance(perf);

  let now = 0;
  const feed = (fps, seconds) => {
    const frameMs = 1000 / fps;
    for (let index = 0; index <= fps * seconds; index += 1) { perf.frame(now); now += frameMs; }
  };
  feed(144, 4);
  feed(70, 4);

  await telemetry.flush();
  assert.ok(sent[0].events.some((event) => event.type === "quality"), "quality changes are recorded");
  assert.ok(sent[0].perf, "and the summary rides along on the payload");
});

test("detaching the monitor stops the quality events", async () => {
  const perf = createPerformanceMonitor({ warmUpMs: 0, isHidden: () => false, degradeSamples: 2 });
  const { telemetry, sent } = harness({ perf });
  telemetry.attachPerformance(null);

  let now = 0;
  const feed = (fps, seconds) => {
    const frameMs = 1000 / fps;
    for (let index = 0; index <= fps * seconds; index += 1) { perf.frame(now); now += frameMs; }
  };
  feed(144, 4);
  feed(70, 4);

  telemetry.event("keep-the-payload-non-empty");
  await telemetry.flush();
  assert.equal(sent[0].events.some((event) => event.type === "quality"), false);
  assert.equal(sent[0].perf, undefined);
});

test("the payload carries no identifying information", async () => {
  const { telemetry, sent } = harness();
  telemetry.event("x");
  await telemetry.flush();
  const json = JSON.stringify(sent[0]);
  for (const key of ["userAgent", "href", "referrer", "cookie", "email"]) {
    assert.equal(json.includes(key), false, `payload must not contain ${key}`);
  }
  assert.deepEqual(Object.keys(sent[0].device).sort(), ["cores", "dpr", "platform", "viewport"]);
});

test("a session id is stable across flushes", async () => {
  const { telemetry, sent } = harness();
  telemetry.event("a");
  await telemetry.flush();
  telemetry.event("b");
  await telemetry.flush();
  assert.equal(sent[0].session, sent[1].session);
  assert.equal(sent[0].session, telemetry.session);
});

test("setEnabled(false) stops collection and drops what was buffered", () => {
  const { telemetry, sent } = harness();
  telemetry.event("before");
  telemetry.setEnabled(false);
  telemetry.event("after");
  telemetry.flush();
  assert.equal(sent.length, 0);
  assert.equal(telemetry.enabled, false);
});

test("toggling collection off and on does not double-register listeners", async () => {
  const { telemetry, sent, windowRef } = harness({ enabled: false });
  telemetry.setEnabled(true);
  telemetry.setEnabled(false);
  telemetry.setEnabled(true);

  assert.equal(windowRef.listenerCount("error"), 1, "one set of listeners, however many toggles");
  windowRef.emit("error", { message: "boom" });
  await telemetry.flush();
  assert.equal(
    sent[0].events.filter((event) => event.name === "boom").length,
    1,
    "one error, recorded once",
  );
});

test("disabling detaches the quality subscription", async () => {
  const perf = createPerformanceMonitor({ warmUpMs: 0, isHidden: () => false, degradeSamples: 2 });
  const { telemetry, sent } = harness({ perf });
  telemetry.setEnabled(false);
  telemetry.setEnabled(true);

  let now = 0;
  const feed = (fps, seconds) => {
    const frameMs = 1000 / fps;
    for (let index = 0; index <= fps * seconds; index += 1) { perf.frame(now); now += frameMs; }
  };
  feed(144, 4);
  feed(70, 4);

  await telemetry.flush();
  assert.equal(
    sent[0].events.filter((event) => event.type === "quality").length,
    1,
    "the degrade is recorded once, not once per enable",
  );
});

test("a sampled-out session collects nothing at all", () => {
  const { telemetry, sent } = harness({ sampleRate: 0 });
  telemetry.event("x");
  telemetry.flush();
  assert.equal(sent.length, 0);
  assert.equal(telemetry.enabled, false, "sampling is decided per session, not per event");
});
