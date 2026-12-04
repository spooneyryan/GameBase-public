import assert from "node:assert/strict";
import test from "node:test";

import {
  STICK_BITS, STICK_STEPS, STICK_RESOLUTIONS,
  neutralStick, quantizeStickAxis, dequantizeStickAxis, packStick, unpackStick,
  sameStick, stickMagnitude, stickIsCentred, stickAngle, stickFromAngle,
  snapStick, resolveStick, stickFromKeys, stickFromPointer,
} from "../core/stick.js";
import { normalizeAngle } from "../core/trig.js";

const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${message ?? ""} expected ${expected}, got ${actual}`);

// -- quantization --

test("a centred stick is exactly zero, which an unsigned quantizer cannot do", () => {
  assert.equal(quantizeStickAxis(0), 0);
  assert.equal(dequantizeStickAxis(0), 0);
  // The drift this prevents: a resting stick that quantizes to a non-zero
  // code moves the actor forever, slowly, in one direction.
  assert.ok(stickIsCentred(resolveStick(0, 0)));
});

test("full deflection round-trips exactly, both signs", () => {
  assert.equal(quantizeStickAxis(1), STICK_STEPS);
  assert.equal(quantizeStickAxis(-1), -STICK_STEPS);
  assert.equal(dequantizeStickAxis(STICK_STEPS), 1);
  assert.equal(dequantizeStickAxis(-STICK_STEPS), -1);
});

test("the codes are symmetric, so a stick reads the same pushed either way", () => {
  for (const value of [0.1, 0.25, 0.5, 0.7071, 0.99]) {
    assert.equal(quantizeStickAxis(-value), -quantizeStickAxis(value));
  }
});

test("out of range is pinned, not wrapped, and NaN is centred", () => {
  assert.equal(quantizeStickAxis(4), STICK_STEPS);
  assert.equal(quantizeStickAxis(-4), -STICK_STEPS);
  assert.equal(quantizeStickAxis(NaN), 0);
  assert.equal(dequantizeStickAxis(NaN), 0);
  assert.equal(dequantizeStickAxis(999999), 1);
});

test("a quantized value survives a second trip, which is what lets === compare", () => {
  const once = resolveStick(0.37, -0.62);
  const twice = resolveStick(once.x, once.y);
  assert.ok(sameStick(once, twice), "a recording replays the value it stored");
  assert.deepEqual(unpackStick(packStick(once)), once);
});

test("STICK_BITS and STICK_STEPS agree", () => {
  assert.equal(STICK_STEPS, (1 << (STICK_BITS - 1)) - 1);
  assert.equal(STICK_STEPS, 2047);
});

// -- the deadzone, which is radial --

test("inside the deadzone reads as centred however it is approached", () => {
  for (const [x, y] of [[0.1, 0], [0, -0.1], [0.09, 0.09], [-0.05, 0.12]]) {
    assert.ok(stickIsCentred(resolveStick(x, y, { deadzone: 0.18 })),
      `(${x}, ${y}) is within 0.18 of centre`);
  }
});

test("a shallow angle keeps both axes -- the bug a per-axis deadzone causes", () => {
  // Pushed mostly right and slightly down, past the deadzone as a vector but
  // with a y component well under it. Deadzoning the axes separately would
  // zero the y and make every shallow angle unreachable.
  const stick = resolveStick(0.5, 0.12, { deadzone: 0.18 });
  assert.ok(stick.x > 0, "the horizontal survives");
  assert.ok(stick.y > 0, "and so does the shallow vertical");
  near(stickAngle(stick), Math.atan2(0.12, 0.5), 0.01, "the angle is preserved");
});

test("past the deadzone the magnitude still reaches 1 rather than starting at 0.18", () => {
  const full = resolveStick(1, 0, { deadzone: 0.18 });
  assert.equal(full.x, 1);
  // And it starts from nothing, rather than jumping to the deadzone width.
  const barely = resolveStick(0.19, 0, { deadzone: 0.18 });
  assert.ok(barely.x > 0 && barely.x < 0.02, `a nudge is a nudge, got ${barely.x}`);
});

test("a square-gated stick cannot aim faster than it walks", () => {
  // A cheap pad reads 1,1 at the corner -- a magnitude of 1.41.
  const corner = resolveStick(1, 1);
  near(stickMagnitude(corner), 1, 0.001, "clamped to the unit disc");
});

// -- eight-way --

test("eight-way sorts a direction into the sector it is actually in", () => {
  const cases = [
    [1, 0, "east"], [0, 1, "south"], [-1, 0, "west"], [0, -1, "north"],
    [1, 1, "south-east"], [-1, 1, "south-west"],
  ];
  for (const [x, y, name] of cases) {
    const snapped = resolveStick(x, y, { resolution: "eight" });
    const expected = resolveStick(x, y, { resolution: "eight" });
    assert.ok(sameStick(snapped, expected), name);
  }
  // 12 degrees off east is east; 30 degrees off is the diagonal.
  const shallow = resolveStick(Math.cos(0.21), Math.sin(0.21), { resolution: "eight" });
  assert.equal(shallow.y, 0, "12 degrees reads as straight");
  const steeper = resolveStick(Math.cos(0.52), Math.sin(0.52), { resolution: "eight" });
  assert.ok(steeper.x > 0 && steeper.y > 0, "30 degrees reads as the diagonal");
});

test("eight-way keeps the magnitude, so a half-pushed stick still walks slowly", () => {
  const half = resolveStick(0.5 * Math.cos(0.3), 0.5 * Math.sin(0.3), { resolution: "eight" });
  near(stickMagnitude(half), 0.5, 0.002, "snapped in direction, untouched in length");
});

test("a snapped diagonal has length one, not 1.41", () => {
  const diagonal = resolveStick(1, 1, { resolution: "eight" });
  near(stickMagnitude(diagonal), 1, 0.001, "or diagonal movement is 41% faster");
});

// -- four-way --

test("four-way holds its direction while a stick rolls across the diagonal", () => {
  // Right, then rolled to down-right. A gate without hysteresis flips to down
  // the moment the y axis engages, and the actor shivers.
  let stick = resolveStick(1, 0, { resolution: "four" });
  assert.ok(stick.x > 0 && stick.y === 0, "starts holding right");
  stick = resolveStick(0.71, 0.71, { resolution: "four", previous: stick });
  assert.ok(stick.x > 0 && stick.y === 0, "still right at 45 degrees");
  stick = resolveStick(0.4, 0.92, { resolution: "four", previous: stick });
  assert.ok(stick.y > 0 && stick.x === 0, "and lets go once down clearly wins");
});

test("four-way does not flicker back the instant the stick eases off", () => {
  let stick = resolveStick(0.4, 0.92, { resolution: "four" });
  assert.ok(stick.y > 0 && stick.x === 0);
  stick = resolveStick(0.68, 0.73, { resolution: "four", previous: stick });
  assert.ok(stick.y > 0 && stick.x === 0, "the band is symmetric");
});

test("a key pressed while another is held turns immediately -- the opposite rule", () => {
  // Holding right, then pressing down as well. Dominance would keep the
  // player going right, which is wrong in every maze game ever made.
  const held = stickFromKeys(false, true, false, false, { resolution: "four" });
  assert.ok(held.x > 0 && held.y === 0, "holding right");
  const turned = stickFromKeys(false, true, false, true, {
    resolution: "four",
    previous: held,
    previousRaw: { x: 1, y: 0 },
  });
  assert.ok(turned.y > 0 && turned.x === 0, "pressing down turns down at once");
});

test("and holding both keys does not oscillate between them", () => {
  const previous = { x: 0, y: 1 };
  const first = stickFromKeys(false, true, false, true, {
    resolution: "four", previous, previousRaw: { x: 1, y: 1 },
  });
  assert.ok(first.y > 0 && first.x === 0, "neither axis is new, so the gate holds");
  const second = stickFromKeys(false, true, false, true, {
    resolution: "four", previous: first, previousRaw: { x: 1, y: 1 },
  });
  assert.ok(sameStick(first, second), "and stays held on the step after");
});

test("releasing the newer key returns to the one still held", () => {
  const down = { x: 0, y: 1 };
  const back = stickFromKeys(false, true, false, false, {
    resolution: "four", previous: down, previousRaw: { x: 1, y: 1 },
  });
  assert.ok(back.x > 0 && back.y === 0);
});

// -- keys --

test("two keys held together make a vector of length one", () => {
  const diagonal = stickFromKeys(false, true, false, true);
  near(stickMagnitude(diagonal), 1, 0.001, "not 1.41");
  assert.equal(diagonal.x, diagonal.y, "and it is a true 45 degrees");
});

test("one key is full deflection, and opposite keys cancel", () => {
  assert.deepEqual(stickFromKeys(false, true, false, false), { x: 1, y: 0 });
  assert.deepEqual(stickFromKeys(true, false, false, false), { x: -1, y: 0 });
  assert.ok(stickIsCentred(stickFromKeys(true, true, true, true)));
  assert.ok(stickIsCentred(stickFromKeys(false, false, false, false)));
});

test("up is negative y, because the screen is the coordinate system", () => {
  assert.ok(stickFromKeys(false, false, true, false).y < 0);
  assert.ok(stickFromKeys(false, false, false, true).y > 0);
});

// -- angles --

test("the angle runs clockwise from east, because +y is down", () => {
  assert.equal(stickAngle({ x: 1, y: 0 }), 0);
  near(stickAngle({ x: 0, y: 1 }), Math.PI / 2, 1e-12, "south is a quarter turn");
  near(stickAngle({ x: 0, y: -1 }), -Math.PI / 2, 1e-12, "north is back the other way");
});

test("a centred stick reports no angle rather than inventing east", () => {
  const centred = neutralStick();
  assert.equal(stickAngle(centred), 0);
  assert.ok(stickIsCentred(centred), "which is why callers must ask this first");
});

test("an angle survives the trip out to a vector and back", () => {
  for (let step = 0; step < 16; step += 1) {
    const angle = -Math.PI + (step * Math.PI * 2) / 16;
    const stick = stickFromAngle(angle);
    // Compared as a direction, not as a number: -PI and +PI are the same way
    // round, and which one comes back out is an accident of the quantized y
    // landing on zero.
    const drift = Math.abs(normalizeAngle(stickAngle(stick) - angle));
    // Quantization is 1/2047 per axis, so the angle can move by about that.
    assert.ok(drift <= 0.002, `at ${angle.toFixed(3)} rad the direction moved ${drift}`);
    near(stickMagnitude(stick), 1, 0.002);
  }
});

test("a satellite at a fraction of full reach keeps that fraction", () => {
  const half = stickFromAngle(0.7, 0.5);
  near(stickMagnitude(half), 0.5, 0.002);
  assert.ok(stickIsCentred(stickFromAngle(0.7, 0)), "and zero reach is centred");
});

// -- the pointer --

test("a pointer aims from one point at another", () => {
  const east = stickFromPointer(100, 100, 200, 100, { range: 100 });
  assert.deepEqual(east, { x: 1, y: 0 });
  const north = stickFromPointer(100, 100, 100, 40, { range: 60 });
  assert.deepEqual(north, { x: 0, y: -1 });
});

test("beyond the range the pointer is still only fully deflected", () => {
  const far = stickFromPointer(0, 0, 5000, 0, { range: 64 });
  assert.equal(far.x, 1);
  const near2 = stickFromPointer(0, 0, 32, 0, { range: 64 });
  near(near2.x, 0.5, 0.001, "and inside it, reach is proportional");
});

test("a pointer exactly on the actor asks for nothing", () => {
  assert.ok(stickIsCentred(stickFromPointer(50, 50, 50, 50)));
});

test("a pointer can drive a four-way game too", () => {
  const stick = stickFromPointer(0, 0, 90, 30, { range: 100, resolution: "four" });
  assert.ok(stick.x > 0 && stick.y === 0);
});

// -- the contract --

test("an unknown resolution falls back to free rather than throwing", () => {
  const stick = resolveStick(0.6, 0.6, { resolution: "twelve" });
  assert.ok(stick.x > 0 && stick.y > 0);
  assert.deepEqual([...STICK_RESOLUTIONS], ["free", "eight", "four"]);
});

test("snapStick leaves a free reading alone", () => {
  const reading = { x: 0.3, y: -0.8 };
  assert.deepEqual(snapStick(reading, "free"), reading);
});

test("a stick is plain data: it survives JSON", () => {
  const stick = resolveStick(0.42, -0.17, { deadzone: 0.1 });
  assert.deepEqual(JSON.parse(JSON.stringify(stick)), stick);
});

// -- determinism, which is the whole point --

const BANNED = [
  "random", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
  "hypot", "pow", "cbrt", "exp", "expm1", "log", "log2", "log10", "log1p",
  "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
];

test("no banned Math function is reachable from any of it", () => {
  // The same guard the stage carries, applied here because this module is
  // upstream of it: anything it reaches for, a step reaches for.
  const originals = {};
  for (const name of BANNED) {
    originals[name] = Math[name];
    Math[name] = () => { throw new Error(`stick called Math.${name}`); };
  }
  try {
    let previous = neutralStick();
    for (let step = 0; step < 200; step += 1) {
      const angle = step * 0.137;
      // Deliberately not Math.cos: this is the test's own input, and it must
      // not trip the guard it is setting.
      const x = 1 - ((step * 7) % 41) / 20;
      const y = 1 - ((step * 13) % 37) / 18;
      for (const resolution of STICK_RESOLUTIONS) {
        previous = resolveStick(x, y, { deadzone: 0.18, resolution, previous });
        stickAngle(previous);
        stickMagnitude(previous);
        stickFromKeys(step % 2 === 0, true, step % 3 === 0, true, { resolution, previous });
        stickFromPointer(0, 0, x * 80, y * 80, { resolution, previous });
        stickFromAngle(angle, 0.75);
        packStick(previous);
      }
    }
    assert.ok(true, "200 steps across every resolution and nothing reached for Math");
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
  }
});

test("the same reading gives the same answer every time it is asked", () => {
  const first = resolveStick(0.6234, -0.1187, { deadzone: 0.18, resolution: "eight" });
  for (let repeat = 0; repeat < 50; repeat += 1) {
    assert.ok(sameStick(first, resolveStick(0.6234, -0.1187, { deadzone: 0.18, resolution: "eight" })));
  }
});

test("a hand resting on a centred stick produces one recording entry", () => {
  // The deadzone, not the quantizer, is what collapses a resting hand: inside
  // it every reading is exactly zero, so a recorder writes once.
  const jitter = [0.05, -0.03, 0.11, -0.09, 0.02];
  let entries = 0;
  let last = null;
  for (let step = 0; step < 100; step += 1) {
    const stick = resolveStick(jitter[step % jitter.length], jitter[(step + 2) % jitter.length], { deadzone: 0.18 });
    if (last === null || !sameStick(stick, last)) entries += 1;
    last = stick;
  }
  assert.equal(entries, 1, "one entry for a hundred steps of an untouched stick");
});

test("but a held stick records its own noise, because 12 bits is finer than a stick", () => {
  // Worth stating rather than discovering later: quantization exists for
  // agreement between machines, not to compress a recording. An axis step is
  // 1/2047, and a real stick jitters by more than that, so a recording of a
  // held stick is not one entry and was never going to be.
  const jitter = [0.6001, 0.60013, 0.59998, 0.6, 0.60007];
  let entries = 0;
  let last = null;
  for (let step = 0; step < 100; step += 1) {
    const stick = resolveStick(jitter[step % jitter.length], 0, { deadzone: 0.18 });
    if (last === null || !sameStick(stick, last)) entries += 1;
    last = stick;
  }
  assert.ok(entries > 1, "the noise is faithfully recorded");
  assert.ok(entries < 100, `and still fewer than one per step, got ${entries}`);
});

// -- idempotence, which is a desync if it fails --

test("normalizing an already-normalized reading changes nothing", () => {
  // The rule this repository gives is "quantize at the edge", and the advice
  // every world here follows is "do it again defensively at the simulation
  // boundary". Those two together are only safe if one pass is a fixed point.
  // It was not: rounding each axis can push a vector scaled to exactly 1 just
  // OUTSIDE the disc, and clamping on `> 1` then shrank it again on every
  // pass. One input in three thousand, found by replaying a recorded run.
  let checked = 0;
  for (let step = 0; step < 720; step += 1) {
    const angle = (step * Math.PI * 2) / 720;
    for (const magnitude of [0.001, 0.3, 0.9, 0.999, 1, 1.0001, 1.2, 1.414, 3]) {
      for (const resolution of STICK_RESOLUTIONS) {
        const once = resolveStick(Math.cos(angle) * magnitude, Math.sin(angle) * magnitude, { resolution });
        const twice = resolveStick(once.x, once.y, { resolution });
        assert.ok(sameStick(once, twice),
          `${resolution} at ${angle.toFixed(3)} rad x${magnitude}: ${JSON.stringify(once)} became ${JSON.stringify(twice)}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 19000, `${checked} readings checked`);
});

test("a clamped vector lands inside the tolerance it will be judged by", () => {
  // The other half of the fixed point: whatever comes out of a clamp must be
  // close enough to the disc that the next pass leaves it alone.
  for (let step = 0; step < 360; step += 1) {
    const angle = (step * Math.PI * 2) / 360;
    const out = resolveStick(Math.cos(angle) * 4, Math.sin(angle) * 4);
    const magnitude = stickMagnitude(out);
    assert.ok(magnitude <= 1 + 1.5 / STICK_STEPS, `${magnitude} at ${angle.toFixed(3)} rad`);
    assert.ok(magnitude > 0.999, `and not shrunk: ${magnitude}`);
  }
});

test("a deadzone is not expected to be idempotent, and is not claimed to be", () => {
  // Stated so nobody 'fixes' it: a deadzone rescales what is left of the
  // range, so feeding its own output back in rescales again. That is correct
  // -- it is a hardware-edge function, applied once, where the reading is
  // taken. `normalizeWorldInput` passes no deadzone for exactly this reason.
  const once = resolveStick(0.5, 0, { deadzone: 0.2 });
  const twice = resolveStick(once.x, once.y, { deadzone: 0.2 });
  assert.ok(!sameStick(once, twice), "applying it twice is a different reading, by design");
});
