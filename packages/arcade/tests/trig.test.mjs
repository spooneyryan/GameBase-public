import assert from "node:assert/strict";
import test from "node:test";

import {
  PI, TAU, HALF_PI,
  sin, cos, tan, asin, acos, atan, atan2, hypot, normalizeAngle,
} from "../core/trig.js";

const linear = (lo, hi, count) =>
  Array.from({ length: count }, (_, i) => lo + (hi - lo) * (i / (count - 1)));

/** Worst absolute disagreement with the platform over a sample set. */
const worstAgainst = (ours, theirs, samples) => {
  let worst = 0;
  for (const x of samples) {
    const reference = theirs(x);
    if (!Number.isFinite(reference)) continue;
    const error = Math.abs(ours(x) - reference);
    if (error > worst) worst = error;
  }
  return worst;
};

// -- the property the module exists for --------------------------------------

// This is the test that matters. Everything else here checks that the answers
// are good; this checks that they are OURS -- that no future tidy-up quietly
// swaps a hand-rolled kernel back for the native call that started all this.
//
// Done by sabotage rather than by grepping the source, because the source is
// full of prose about `Math.sin` and a textual check would either trip over the
// comments or be written loosely enough to miss the real thing.
test("never calls a Math function the spec leaves implementation-defined", () => {
  const forbidden = [
    "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "hypot",
    "pow", "exp", "expm1", "log", "log2", "log10", "log1p", "cbrt",
    "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "random",
  ];
  const saved = {};
  for (const name of forbidden) {
    saved[name] = Math[name];
    Math[name] = () => {
      throw new Error(`trig.js reached for Math.${name}, which is not reproducible`);
    };
  }
  try {
    for (const x of linear(-30, 30, 401)) {
      sin(x); cos(x); tan(x); atan(x); normalizeAngle(x);
      atan2(x, 1 - x); hypot(x, x + 1);
    }
    for (const x of linear(-1, 1, 201)) { asin(x); acos(x); }
  } finally {
    for (const name of forbidden) Math[name] = saved[name];
  }
});

// -- accuracy ----------------------------------------------------------------

test("sin and cos track the platform across a few turns", () => {
  const samples = linear(-TAU, TAU, 20001);
  assert.ok(worstAgainst(sin, Math.sin, samples) < 2e-15);
  assert.ok(worstAgainst(cos, Math.cos, samples) < 2e-15);
});

test("range reduction still holds at a hundred million radians", () => {
  // The naive x - k*(pi/2) loses a digit of precision per digit of angle, so
  // this is the assertion that the Cody-Waite split is doing its job. Written
  // against a real number a game can reach: `Math.sin(performance.now() / 45)`
  // is past 1e5 within a minute of loading.
  const samples = linear(-1e8, 1e8, 20001);
  assert.ok(worstAgainst(sin, Math.sin, samples) < 2e-15);
  assert.ok(worstAgainst(cos, Math.cos, samples) < 2e-15);
});

test("tan tracks the platform away from its poles", () => {
  assert.ok(worstAgainst(tan, Math.tan, linear(-1.3, 1.3, 20001)) < 2e-15);
});

test("the inverse functions track the platform", () => {
  assert.ok(worstAgainst(atan, Math.atan, linear(-50, 50, 20001)) < 1e-14);
  assert.ok(worstAgainst(asin, Math.asin, linear(-1, 1, 20001)) < 1e-14);
  assert.ok(worstAgainst(acos, Math.acos, linear(-1, 1, 20001)) < 1e-14);
});

test("atan2 and hypot track the platform over a grid", () => {
  let worstAngle = 0;
  let worstLength = 0;
  for (const y of linear(-10, 10, 141)) {
    for (const x of linear(-10, 10, 141)) {
      if (x === 0 && y === 0) continue;
      worstAngle = Math.max(worstAngle, Math.abs(atan2(y, x) - Math.atan2(y, x)));
      worstLength = Math.max(worstLength, Math.abs(hypot(x, y) - Math.hypot(x, y)));
    }
  }
  assert.ok(worstAngle < 1e-14);
  assert.equal(worstLength, 0, "hypot is built from sqrt alone and should agree exactly");
});

// -- identities --------------------------------------------------------------

test("the Pythagorean identity holds", () => {
  let worst = 0;
  for (const x of linear(-20, 20, 20001)) {
    worst = Math.max(worst, Math.abs(sin(x) * sin(x) + cos(x) * cos(x) - 1));
  }
  assert.ok(worst < 2e-15);
});

test("parity holds exactly", () => {
  for (const x of linear(0.01, 12, 501)) {
    assert.equal(sin(-x), -sin(x));
    assert.equal(cos(-x), cos(x));
    assert.equal(atan(-x), -atan(x));
  }
});

test("the quadrant landmarks are where they should be", () => {
  assert.equal(sin(0), 0);
  assert.equal(cos(0), 1);
  assert.ok(Math.abs(sin(HALF_PI) - 1) < 1e-15);
  assert.ok(Math.abs(cos(PI) + 1) < 1e-15);
  assert.ok(Math.abs(sin(TAU)) < 1e-15);
  // Not zero, and correctly so: PI is the nearest double to pi, not pi, and
  // sine of the difference is that difference. Matching the platform here is
  // evidence the reduction carries the low-order correction it claims to.
  assert.equal(sin(PI), Math.sin(PI));
});

test("normalizeAngle folds onto [-pi, pi] without losing precision", () => {
  for (const x of linear(-500, 500, 2001)) {
    const folded = normalizeAngle(x);
    assert.ok(folded >= -PI - 1e-12 && folded <= PI + 1e-12, `${x} folded to ${folded}`);
    // Folding must not move the angle: same sine, same cosine.
    assert.ok(Math.abs(sin(folded) - sin(x)) < 2e-15);
    assert.ok(Math.abs(cos(folded) - cos(x)) < 2e-15);
  }
  assert.equal(normalizeAngle(0), 0);
});

// -- edges -------------------------------------------------------------------

test("non-finite input gives NaN rather than a number", () => {
  for (const fn of [sin, cos, tan, normalizeAngle]) {
    assert.ok(Number.isNaN(fn(NaN)));
    assert.ok(Number.isNaN(fn(Infinity)));
    assert.ok(Number.isNaN(fn(-Infinity)));
  }
  assert.ok(Number.isNaN(atan(NaN)));
  assert.ok(Number.isNaN(atan2(NaN, 1)));
  assert.ok(Number.isNaN(atan2(1, NaN)));
});

test("asin and acos refuse arguments outside their domain", () => {
  assert.ok(Number.isNaN(asin(1.0000001)));
  assert.ok(Number.isNaN(asin(-1.0000001)));
  assert.ok(Number.isNaN(acos(2)));
  assert.ok(Number.isNaN(asin(NaN)));
  assert.equal(asin(1), HALF_PI);
  assert.equal(asin(-1), -HALF_PI);
  assert.equal(acos(1), 0);
  assert.ok(Math.abs(acos(-1) - PI) < 1e-15);
});

test("atan saturates at the infinities", () => {
  assert.equal(atan(Infinity), HALF_PI);
  assert.equal(atan(-Infinity), -HALF_PI);
});

test("atan2 handles the axes and the origin", () => {
  assert.equal(atan2(0, 1), 0);
  assert.equal(atan2(0, -1), PI);
  assert.equal(atan2(0, 0), 0);
  assert.equal(atan2(1, 0), HALF_PI);
  assert.equal(atan2(-1, 0), -HALF_PI);
  assert.equal(atan2(Infinity, 1), HALF_PI);
  assert.equal(atan2(1, Infinity), 0);
});

test("hypot handles zero, order and very large components", () => {
  assert.equal(hypot(3, 4), 5);
  assert.equal(hypot(0, 0), 0);
  assert.equal(hypot(0, 7), 7);
  assert.equal(hypot(-7, 0), 7);
  assert.equal(hypot(3, 4), hypot(4, 3));
  assert.equal(hypot(-3, -4), 5);
  // Scaling by the larger component is what keeps this finite; squaring first
  // would overflow to Infinity here.
  assert.ok(Number.isFinite(hypot(1e200, 1e200)));
  assert.equal(hypot(Infinity, 1), Infinity);
  assert.ok(Number.isNaN(hypot(NaN, 1)));
});

// -- regression --------------------------------------------------------------

// Exact expected outputs, so any change to a coefficient, the reduction or the
// order of operations shows up as a failure rather than as two players
// gradually disagreeing. These are what this implementation returns, not what
// is mathematically true -- the tests above are what check the second. Their
// job is to make a change to the first deliberate.
test("known values do not drift", () => {
  const golden = [
    [sin(1), 0.8414709848078965],
    [cos(1), 0.5403023058681398],
    [sin(0.5), 0.479425538604203],
    [cos(2.5), -0.8011436155469337],
    [sin(-3.25), 0.10819513453010837],
    [cos(1000.5), 0.09710690144438527],
    [tan(0.75), 0.9315964599440731],
    [atan(0.3), 0.2914567944778671],
    [atan(7), 1.4288992721907325],
    [atan2(3, -4), 2.498091544796509],
    [atan2(-2, 5), -0.38050637711236296],
    [asin(0.6), 0.6435011087932843],
    [acos(-0.25), 1.8234765819369751],
    [hypot(3, 4), 5],
    [hypot(0.1, 0.2), 0.223606797749979],
    [normalizeAngle(10), -2.566370614359173],
  ];
  for (const [actual, expected] of golden) assert.equal(actual, expected);
});

test("the constants are the ones the platform agrees on", () => {
  assert.equal(PI, Math.PI);
  assert.equal(TAU, Math.PI * 2);
  assert.equal(HALF_PI, Math.PI / 2);
});
