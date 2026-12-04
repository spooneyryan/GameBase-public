// The sprite module: the promotion's compatibility claim, and the animation
// arithmetic that is new here.
//
// The promotion tests assert IDENTITY, not equivalence -- the function
// reachable through the old shmup path must be the same object as the one at
// the new home, because "a re-export" that is secretly a second copy is how a
// fix lands in one of them.

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeAssets as fromSprite, clampTo } from "../sprite/assets.js";
import { normalizeAssets as fromShmup } from "../shmup/index.js";
import { defineSpriteFormat as spriteFormatNew } from "../sprite/index.js";
import { defineSpriteFormat as spriteFormatOld } from "../shmup/sprite-document.js";
import { normalizeBulletPattern as patternNew } from "../patterns/index.js";
import { normalizeBulletPattern as patternOld } from "../shmup/patterns.js";
import {
  ANIMATION_VERSION,
  animationFrameAt,
  animationStates,
  clipDuration,
  clipForState,
  clipFrameAt,
  defineAnimationFormat,
  emptyAnimationSet,
  findClip,
  normalizeAnimationSet,
  normalizeClip,
} from "../sprite/animation.js";

// -- the promotions --

test("the shmup paths re-export the promoted functions, not copies", () => {
  assert.equal(fromShmup, fromSprite);
  assert.equal(spriteFormatOld, spriteFormatNew);
  assert.equal(patternOld, patternNew);
});

test("clampTo pins a value into range", () => {
  assert.equal(clampTo(5, 0, 10), 5);
  assert.equal(clampTo(-5, 0, 10), 0);
  assert.equal(clampTo(15, 0, 10), 10);
});

// -- animation: normalization --

const frame = (assetId, duration) => ({ assetId, duration });

test("normalizeClip drops unusable frames and refuses a frameless clip", () => {
  assert.equal(normalizeClip(null), null);
  assert.equal(normalizeClip({ name: "walk", frames: [] }), null);
  assert.equal(normalizeClip({ name: "walk", frames: [{ duration: 1 }] }), null);

  const clip = normalizeClip({
    name: "walk",
    mode: "sideways", // not a mode
    frames: [
      frame("a", 0.1),
      { assetId: "", duration: 1 },        // no asset: dropped
      { assetId: "b", duration: -3 },       // garbage duration: floored
      { assetId: "c", duration: Infinity }, // Number(Infinity) is not finite... but clampTo caps it
    ],
  });
  assert.ok(clip);
  assert.equal(clip.mode, "loop");
  assert.equal(clip.frames.length, 3);
  assert.equal(clip.frames[0].duration, 0.1);
  assert.ok(clip.frames[1].duration >= 1 / 240);
  assert.equal(clip.frames[2].duration, 10);
});

test("normalizeAnimationSet keeps the good clips and drops the rest", () => {
  const set = normalizeAnimationSet({
    name: "Hero",
    clips: [
      { name: "walk", frames: [frame("a", 0.1)] },
      { name: "broken", frames: [] },
      null,
    ],
  });
  assert.equal(set.name, "Hero");
  assert.equal(set.clips.length, 1);
  assert.equal(findClip(set, "walk")?.name, "walk");
  assert.equal(findClip(set, "broken"), undefined);
});

// -- animation: the frame arithmetic --

/**
 * a=0.125s, b=0.25s, c=0.5s — durations chosen to be EXACT in binary, so
 * every frame edge (0.125, 0.375, 0.875) and every modulo below is exact and
 * the table can state boundaries confidently. With decimal durations like
 * 0.1/0.2/0.3 the edges land one ulp off the authored numbers (0.1 + 0.2 is
 * 0.30000000000000004), which is deterministic — every machine drifts
 * identically, which is the property the simulation needs — but makes a
 * hand-written boundary table wrong at the exact edges. The last test below
 * pins the deterministic-but-inexact case separately.
 */
const abc = (mode) => /** @type {any} */ (normalizeClip({
  name: "abc",
  mode,
  frames: [frame("a", 0.125), frame("b", 0.25), frame("c", 0.5)],
}));

test("clipDuration: forward for loop and once, there-and-back for pingpong", () => {
  assert.equal(clipDuration(abc("loop")), 0.875);
  assert.equal(clipDuration(abc("once")), 0.875);
  // Back skips both endpoints: 0.875 + (0.875 - 0.125 - 0.5) = 1.125.
  assert.equal(clipDuration(abc("pingpong")), 1.125);
});

test("clipFrameAt agrees with the hand-computed table", () => {
  // Hand-computed, not derived from the implementation. Each row: time -> index.
  const table = {
    loop: [
      [0, 0], [0.06, 0], [0.124, 0],
      [0.125, 1], [0.2, 1], [0.374, 1],
      [0.375, 2], [0.45, 2], [0.55, 2], [0.6, 2], [0.874, 2],
      [0.875, 0], [1.0, 1], [1.25, 2], [1.5, 2],
      [-0.125, 2], [-0.5, 2],      // negative time folds backwards into the cycle
      [7, 0], [7.06, 0],           // 0.875 * 8 is exactly 7
    ],
    once: [
      [-1, 0], [0, 0], [0.1, 0],
      [0.2, 1], [0.5, 2], [0.875, 2], [5, 2],
    ],
    pingpong: [
      [0.05, 0], [0.2, 1], [0.5, 2], [0.874, 2],
      [0.875, 1], [1.0, 1], [1.124, 1], // the way back holds only b
      [1.125, 0], [1.25, 1],            // and the next cycle begins
      [2.25, 0],
      [-0.25, 1],                       // folds onto the way back
    ],
  };
  let checked = 0;
  for (const [mode, rows] of Object.entries(table)) {
    const clip = abc(mode);
    for (const [time, expected] of rows) {
      assert.equal(clipFrameAt(clip, time), expected, `${mode} @ ${time}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 37, `the table covers ${checked} times`);
});

test("decimal durations stay deterministic even where they are inexact", () => {
  // 0.1 + 0.2 is 0.30000000000000004, so the b->c edge sits one ulp above the
  // authored 0.3 and a query at exactly 0.3 lands on b. That is fine -- both
  // machines in a co-op pair land on b together -- and this pins it so a
  // future "fix" that makes the boundary prettier on one engine cannot slip
  // in as a silent behaviour change.
  const clip = /** @type {any} */ (normalizeClip({
    name: "decimal", mode: "loop",
    frames: [frame("a", 0.1), frame("b", 0.2), frame("c", 0.3)],
  }));
  assert.equal(clipFrameAt(clip, 0.3), 1);
  assert.equal(clipFrameAt(clip, 0.30000000000000004), 2);
  for (const time of [0, 0.05, 0.15, 0.31, 0.45, 0.61, 3.7, -0.2]) {
    const first = clipFrameAt(clip, time);
    assert.equal(clipFrameAt(clip, time), first);
    assert.ok(first >= 0 && first < 3);
  }
});

// -- animation: the document --

test("an animation set round-trips through its format", () => {
  const format = defineAnimationFormat();
  const set = normalizeAnimationSet({
    name: "Hero",
    clips: [
      { id: "c1", name: "walk", mode: "loop", frames: [frame("a", 0.1), frame("b", 0.2)] },
      { id: "c2", name: "jump", mode: "once", frames: [frame("c", 0.15)] },
    ],
  });
  const document = format.parse(set);
  const serialized = JSON.parse(format.serialize(document));
  const reopened = format.parse(serialized);
  assert.deepEqual(
    { name: reopened.name, clips: reopened.clips },
    { name: set.name, clips: set.clips },
  );
});

test("the format refuses a foreign document", () => {
  const format = defineAnimationFormat();
  assert.throws(() => format.parse({ format: "arcade-sprite", version: 1, name: "x", clips: [] }));
});

// -- animation: states, and what a character in one shows -----------------

/** A set with two clips whose names are deliberately NOT state names. */
const hero = () => normalizeAnimationSet({
  name: "Hero",
  clips: [
    { id: "c-stroll", name: "Stroll", frames: [frame("a", 0.125), frame("b", 0.125)] },
    { id: "c-stand", name: "Stand", frames: [frame("i", 1)] },
    { id: "c-idle", name: "idle", frames: [frame("z", 1)] },
  ],
  states: { walk: "c-stroll", hurt: "Stand", ghost: "c-gone" },
  fallback: "c-stand",
});

test("state bindings are clamped, and a dangling one is kept rather than dropped", () => {
  const set = normalizeAnimationSet({
    clips: [{ id: "c1", name: "walk", frames: [frame("a", 0.1)] }],
    states: { walk: "c1", "  spaced  ": "  c1  ", empty: "", nope: 7, gone: "c-deleted" },
    fallback: "  c1  ",
  });
  assert.deepEqual(set.states, { walk: "c1", spaced: "c1", gone: "c-deleted" });
  assert.equal(set.fallback, "c1");
  assert.deepEqual(normalizeAnimationSet({ states: ["walk"] }).states, {}, "an array is not a binding table");
  assert.deepEqual(normalizeAnimationSet({}).states, {});
  assert.equal(normalizeAnimationSet({}).fallback, "");
  assert.deepEqual(emptyAnimationSet("Hero"), { name: "Hero", clips: [], states: {}, fallback: "" });
});

test("clipForState resolves binding, then clip name, then fallback, then nothing", () => {
  const set = hero();
  assert.equal(clipForState(set, "walk").name, "Stroll", "the binding, by clip id");
  assert.equal(clipForState(set, "hurt").name, "Stand", "a binding may name a clip too");
  assert.equal(clipForState(set, "idle").name, "idle", "no binding, but a clip named for the state");
  assert.equal(clipForState(set, "jump").name, "Stand", "unbound and unnamed falls back");
  assert.equal(clipForState(set, "ghost").name, "Stand", "a dangling binding falls back rather than throwing");

  const bare = normalizeAnimationSet({ clips: [{ id: "c1", name: "walk", frames: [frame("a", 0.1)] }] });
  assert.equal(clipForState(bare, "walk").name, "walk", "a v1 set keeps behaving as it did");
  assert.equal(clipForState(bare, "jump"), undefined, "no fallback declared means nothing, not clip zero");
  assert.equal(clipForState({ clips: [] }, "walk"), undefined);
  assert.equal(clipForState(null, "walk"), undefined);
});

test("animationFrameAt is clipForState and clipFrameAt in one call", () => {
  const set = hero();
  assert.equal(animationFrameAt(set, "walk", 0).frame.assetId, "a");
  assert.equal(animationFrameAt(set, "walk", 0.2).frame.assetId, "b");
  assert.equal(animationFrameAt(set, "walk", 0.26).frame.assetId, "a", "it loops");
  assert.equal(animationFrameAt(set, "walk", 0.2).index, 1);
  assert.equal(animationFrameAt(set, "walk", 0.2).clip.id, "c-stroll");
  assert.equal(animationFrameAt(normalizeAnimationSet({}), "walk", 0), null, "nothing to show is null, not a throw");
});

test("animationStates lists what the set answers for", () => {
  assert.deepEqual(animationStates(hero()), ["Stand", "Stroll", "ghost", "hurt", "idle", "walk"]);
  assert.deepEqual(animationStates(emptyAnimationSet()), []);
});

test("the format carries the bindings, and reads a v1 file as one with none", () => {
  const format = defineAnimationFormat();
  assert.equal(ANIMATION_VERSION, 2);
  assert.equal(format.version, 2);

  const saved = format.parse(hero());
  const reopened = format.parse(JSON.parse(format.serialize(saved)));
  assert.deepEqual(reopened.states, hero().states);
  assert.equal(reopened.fallback, "c-stand");

  // A file written before bindings existed. The envelope says 1, which is
  // below the current version, so it opens -- and comes back complete.
  const v1 = { format: "arcade-animation-set", version: 1, name: "Old", clips: [{ id: "c1", name: "walk", frames: [frame("a", 0.1)] }] };
  const upgraded = format.parse(v1);
  assert.deepEqual(upgraded.states, {});
  assert.equal(upgraded.fallback, "");
  assert.equal(upgraded.version, 2);
  assert.equal(clipForState(upgraded, "walk").name, "walk");
});
