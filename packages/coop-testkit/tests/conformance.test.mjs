// The fake relay, held to the conformance suite.
//
// The same list runs against the real C# relay over a real socket in the
// repository's tests/relay.test.mjs. That is the entire defence against a test
// double drifting from the thing it doubles, and it is the reason this package
// can exist at all without repeating the mistake it was written to end.

import test from "node:test";
import assert from "node:assert/strict";
import { SCENARIOS, TESTKIT_PROTOCOL_VERSION, createFakeRelay, Link } from "../dist/index.js";

/**
 * How long the fake holds a dropped seat here: the real relay's default. A
 * scenario that waits the window out costs nothing, because the clock it
 * waits on is the link's.
 */
const RESUME_WINDOW_MS = 30_000;

/**
 * Adapter for the fake: a simulated link, and "settle" means flush it.
 *
 * Note the link has a small latency rather than none. A zero-latency link
 * delivers synchronously, which would let a scenario pass by accident on
 * ordering that a real socket can never provide.
 */
function harnessFor() {
  const link = new Link({ latencyMs: 5 });
  const relay = createFakeRelay(link, RESUME_WINDOW_MS);
  const clients = [];
  return {
    version: TESTKIT_PROTOCOL_VERSION,
    resumeWindowMs: RESUME_WINDOW_MS,
    relay,
    link,
    connect() {
      const inbox = [];
      const socket = relay.connect({
        deliver: (message) => inbox.push(message),
        closed: () => {},
      });
      const client = {
        inbox,
        send: (message) => socket.send(message),
        close: () => socket.close(),
      };
      clients.push(client);
      return client;
    },
    settle() {
      link.settle();
    },
    advanceMs(ms) {
      // The relay's own advance rather than the link's: it moves the same
      // clock and then retires the seats whose window shut, which is the wake
      // a relay with a timer gives itself.
      relay.advance(ms);
    },
    disposeAll() {
      for (const client of clients) client.close();
    },
  };
}

for (const scenario of SCENARIOS) {
  test(`fake relay: ${scenario.name}`, async () => {
    const harness = harnessFor();
    try {
      await scenario.run(harness, assert);
    } catch (error) {
      // The reason travels with the failure. A conformance list whose entries
      // are only names becomes a list nobody dares delete from and nobody
      // understands; each of these is a bug that shipped once.
      error.message = `${error.message}\n\n  why this scenario exists: ${scenario.because}`;
      throw error;
    } finally {
      harness.disposeAll();
    }
  });
}

test("the suite is not empty and every scenario states its reason", () => {
  // Guards the guard: an empty or partly-commented-out list would make every
  // conformance run above vacuously green, which is this repository's most
  // practised failure mode.
  assert.ok(SCENARIOS.length >= 10, `expected a real suite; got ${SCENARIOS.length}`);
  for (const scenario of SCENARIOS) {
    assert.ok(scenario.because?.length > 40, `${scenario.name} should say why it exists`);
    assert.equal(typeof scenario.run, "function");
  }
});
