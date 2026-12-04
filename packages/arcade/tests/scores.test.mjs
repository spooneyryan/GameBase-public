// The high-score board: the classic rules pinned — earlier ties outrank
// equal newcomers, a full board is beaten rather than joined, the rank is
// known before the name prompt — plus the promises every shelf here makes:
// hostile blobs come back legal, storage blocks are reported once and
// honestly, and two boards on one key are one board.

import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage, defineScoreboard } from "../core/index.js";

/** A board on injected memory storage: persistent-true, fully inspectable. */
function board(options = {}) {
  const storage = options.storage ?? createMemoryStorage();
  return {
    storage,
    scores: defineScoreboard({
      key: "test.scores.v1",
      stamp: () => "2026-08-30T00:00:00.000Z",
      ...options,
      storage,
    }),
  };
}

test("an empty board qualifies anything and ranks it first", () => {
  const { scores } = board();
  assert.deepEqual(scores.top(), []);
  assert.equal(scores.rankFor(0), 1);
  assert.equal(scores.qualifies(-5), true, "even a terrible score makes an empty board");
  const placed = scores.submit("RQ", 100);
  assert.deepEqual(placed, { rank: 1, entry: { name: "RQ", score: 100, at: "2026-08-30T00:00:00.000Z" } });
});

test("entries order by score, and an equal score goes under the earlier one", () => {
  const { scores } = board();
  scores.submit("AAA", 300);
  scores.submit("BBB", 500);
  scores.submit("CCC", 300);
  scores.submit("DDD", 400);
  assert.deepEqual(scores.top().map((entry) => entry.name), ["BBB", "DDD", "AAA", "CCC"],
    "AAA holds the tie it set first; CCC files in underneath");
  assert.equal(scores.rankFor(300), 5, "a new 300 would sit under both of them");
  assert.equal(scores.rankFor(301), 3);
});

test("a full board is beaten, not joined", () => {
  const { scores } = board({ limit: 3 });
  scores.submit("ONE", 30);
  scores.submit("TWO", 20);
  scores.submit("SIX", 10);
  assert.equal(scores.qualifies(10), false, "equalling last place on a full board misses");
  assert.equal(scores.rankFor(10), null);
  assert.equal(scores.submit("NIL", 5), null);
  const placed = scores.submit("NEW", 25);
  assert.deepEqual(placed.rank, 2);
  assert.deepEqual(scores.top().map((entry) => [entry.name, entry.score]),
    [["ONE", 30], ["NEW", 25], ["TWO", 20]],
    "three places means three: last place walked the plank");
});

test("a board of times ranks lower first, with every rule the right way round", () => {
  // A best lap is a score where less is more. The two rules that make a
  // board feel right must survive being turned round: an equal time files
  // under the one set first, and a full board is beaten, never joined.
  const { scores } = board({ limit: 3, order: "lower" });
  assert.equal(scores.order, "lower");
  scores.submit("AAA", 43.1);
  scores.submit("BBB", 42.8);
  scores.submit("CCC", 43.1);
  assert.deepEqual(scores.top().map((entry) => entry.name), ["BBB", "AAA", "CCC"],
    "the faster lap leads, and the tie stays with the one who set it first");
  assert.equal(scores.rankFor(43.1), null, "equalling last place on a full board misses");
  assert.equal(scores.rankFor(40), 1);
  assert.equal(scores.submit("DDD", 43.0).rank, 2, "beating the equal pair puts it above both");
  assert.deepEqual(scores.top().map((entry) => entry.name), ["BBB", "DDD", "AAA"], "and the newest 43.1 walks the plank");
  assert.equal(board().scores.order, "higher", "and a score board is still the default");
});

test("names and scores are clamped, never trusted", () => {
  const { scores } = board({ nameLength: 3 });
  scores.submit("  RYQ-THE-DESTROYER  ", 50);
  scores.submit("", 40);
  scores.submit(12345, 30);
  scores.submit("OK", "not a number");
  const [first, second, third, last] = scores.top();
  assert.equal(first.name, "RYQ", "trimmed, then cut to the cap");
  assert.equal(second.name, "???", "an empty name becomes the cabinet fallback");
  assert.equal(third.name, "???", "so does a non-string one");
  assert.equal(last.score, 0, "a non-numeric score counts nothing");
  assert.equal(scores.submit("INF", Infinity).entry.score, 0, "an infinite score is garbage and counts nothing");
  assert.equal(scores.submit("BIG", 1e300).entry.score, 1e15, "a finite absurdity clamps to the range edge");
});

test("two boards on one storage and key are one board", () => {
  const storage = createMemoryStorage();
  const first = board({ storage });
  first.scores.submit("AAA", 111);
  const second = board({ storage });
  assert.deepEqual(second.scores.top().map((entry) => entry.name), ["AAA"]);
  second.scores.submit("BBB", 222);
  assert.deepEqual(first.scores.top().map((entry) => entry.name), ["BBB", "AAA"]);
});

test("a hostile stored blob comes back as a legal board or an empty one", () => {
  const storage = createMemoryStorage();
  const key = "test.scores.v1";

  storage.setItem(key, "}{ not json");
  assert.deepEqual(board({ storage }).scores.top(), [], "garbage reads as empty");

  storage.setItem(key, JSON.stringify({ version: 99, entries: [{ name: "X", score: 1 }] }));
  assert.deepEqual(board({ storage }).scores.top(), [], "a future version is refused, not guessed at");

  storage.setItem(key, JSON.stringify({
    version: 1,
    entries: [
      null,
      "loose string",
      { name: "LOW", score: 5 },
      { name: "HIGH", score: 500, at: 42 },
      { name: 77, score: "250", extra: "dropped" },
      ...Array.from({ length: 40 }, (_, index) => ({ name: "PAD", score: index })),
    ],
  }));
  const read = board({ storage }).scores.top();
  assert.equal(read.length, 10, "an oversized table is trimmed to its places");
  assert.deepEqual(read[0], { name: "HIGH", score: 500, at: "" }, "misordered entries come back sorted; a numeric `at` is dropped");
  assert.equal(read[1].name, "???", "the numeric name fell back");
  assert.equal(read[1].score, 250, "the numeric-string score was accepted");
  assert.equal("extra" in read[0], false, "unknown fields do not survive the read");
});

test("blocked storage still works for the session and says so exactly once", () => {
  const events = [];
  const scores = defineScoreboard({
    key: "test.scores.v1",
    storage: null,
    report: (name) => events.push(name),
  });
  assert.equal(scores.available, false);
  assert.equal(scores.submit("AAA", 10).rank, 1, "the in-memory board still plays");
  assert.deepEqual(scores.top().map((entry) => entry.name), ["AAA"]);
  scores.submit("BBB", 20);
  assert.deepEqual(events, ["scores.storage-blocked"], "one honest event, not one per write");
});

test("clear wipes the board and a scoreboard requires a key", () => {
  const { scores } = board();
  scores.submit("AAA", 10);
  assert.equal(scores.clear(), true);
  assert.deepEqual(scores.top(), []);
  assert.throws(() => defineScoreboard({}), /storage key/);
});
