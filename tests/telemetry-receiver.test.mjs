// The telemetry receiver's two decisions, tested over a real socket.
//
// A development tool, so the bar is lower than for a package — but the two
// things it does that are not plumbing are worth holding: it refuses payloads
// that are not this module's shape (an open port collects whatever finds it,
// and a summary built over scanner traffic reports on scanners as though they
// were a game), and it folds a log into numbers somebody would act on.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

import { summarize, looksLikeTelemetry } from "../scripts/telemetry-receiver.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = process.env.TELEMETRY_TEST_PORT ?? "8179";
const base = `http://localhost:${PORT}`;

let server;
let logFile;
let workDir;

const payload = (over = {}) => ({
  app: "test-game",
  version: "2.0.0",
  session: "session-1",
  startedAt: 1,
  sentAt: 2,
  final: false,
  device: { dpr: 2, viewport: { width: 800, height: 600 } },
  perf: { fpsMedian: 58, degraded: false },
  events: [
    { t: 1, type: "event", name: "run-started" },
    { t: 2, type: "timing", name: "level-load", data: { ms: 120 } },
    { t: 3, type: "timing", name: "level-load", data: { ms: 240 } },
  ],
  ...over,
});

before(async () => {
  workDir = await mkdtemp(join(tmpdir(), "gamebase-telemetry-"));
  logFile = join(workDir, "telemetry.jsonl");
  server = spawn(process.execPath, [resolve(root, "scripts/telemetry-receiver.mjs")], {
    cwd: root,
    stdio: "ignore",
    env: { ...process.env, PORT, TELEMETRY_FILE: logFile },
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/summary.json`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`the receiver never came up on ${PORT}`);
});

after(async () => {
  server?.kill();
  await rm(workDir, { recursive: true, force: true });
});

const post = (body) =>
  fetch(`${base}/collect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("a payload is accepted and written as one line", async () => {
  const response = await post(payload());
  assert.equal(response.status, 204, "204 is what keeps sendBeacon happy");
  const log = await readFile(logFile, "utf8");
  assert.equal(log.trim().split("\n").length, 1);
  assert.equal(JSON.parse(log.trim()).app, "test-game");
});

test("anything that is not this module's payload is refused", async () => {
  // An open port collects whatever finds it. A summary built over arbitrary
  // JSON reports on scanner traffic as though it were a game.
  for (const junk of [{ hello: "world" }, { app: "x" }, { app: "x", session: "y" }, "not json at all"]) {
    const response = await post(junk);
    assert.equal(response.status, 400, `should refuse ${JSON.stringify(junk).slice(0, 40)}`);
  }
  const log = await readFile(logFile, "utf8");
  assert.equal(log.trim().split("\n").length, 1, "and nothing should have been written");
});

test("the beacon's preflight is answered", async () => {
  // The beacon is cross-origin whenever the game is served from anywhere but
  // this port, which during development it always is.
  const response = await fetch(`${base}/collect`, { method: "OPTIONS" });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("the summary counts sessions, events and timings", async () => {
  await post(payload({ session: "session-2" }));
  const summary = await (await fetch(`${base}/summary.json`)).json();
  const app = summary.apps.find((entry) => entry.app === "test-game");
  assert.ok(app);
  assert.equal(app.sessions, 2, "two distinct sessions");
  assert.deepEqual(app.versions, ["2.0.0"]);
  const load = app.timings.find((t) => t.name === "level-load");
  assert.equal(load.count, 4, "two payloads of two timings each");
  assert.equal(load.median, 240);
});

test("the summary page renders and says what it is", async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /Telemetry/);
  assert.match(html, /development receiver/i, "it must not be mistaken for a service");
  assert.match(html, /test-game/);
});

// -- the fold, unit-tested, because it is the part with judgement in it -----

test("summarize ignores lines that are not payloads", () => {
  const summary = summarize([
    JSON.stringify(payload()),
    "{ not json",
    JSON.stringify({ app: "x" }),
  ]);
  assert.equal(summary.apps.length, 1);
  assert.equal(summary.events, 3);
});

test("p95 is used rather than a maximum, and that matters", () => {
  // One four-second frame from a laptop waking up says nothing about the game,
  // and it is exactly the number a maximum reports.
  const events = [
    ...Array.from({ length: 99 }, (_, i) => ({ t: i, type: "timing", name: "frame", data: { ms: 16 } })),
    { t: 100, type: "timing", name: "frame", data: { ms: 4000 } },
  ];
  const summary = summarize([JSON.stringify(payload({ events }))]);
  const frame = summary.apps[0].timings.find((t) => t.name === "frame");
  assert.equal(frame.median, 16);
  assert.equal(frame.p95, 16, "the outlier must not become the headline");
});

test("errors are surfaced newest first", () => {
  const summary = summarize([
    JSON.stringify(payload({ events: [{ t: 1, type: "error", name: "first" }] })),
    JSON.stringify(payload({ events: [{ t: 2, type: "error", name: "second" }] })),
  ]);
  assert.deepEqual(summary.errors.map((e) => e.name), ["second", "first"]);
});

test("looksLikeTelemetry is the whole gate, and is strict", () => {
  assert.equal(looksLikeTelemetry(payload()), true);
  assert.equal(looksLikeTelemetry(null), false);
  assert.equal(looksLikeTelemetry({ app: "a", session: "s" }), false, "events are required");
  assert.equal(looksLikeTelemetry({ app: "a", session: "s", events: {} }), false, "and must be an array");
});
