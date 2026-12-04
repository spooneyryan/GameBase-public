// On-screen controls, against a fake surface.
//
// Everything here runs with no DOM: `createTouchControls` takes its target and
// its size measurement as arguments, which is the same stance every other
// module in this package takes, and the reason this is testable at all.

import test from "node:test";
import assert from "node:assert/strict";
import {
  createTouchControls,
  defaultTouchLayout,
  drawTouchControls,
  isTouchPrimary,
} from "../platform/touch.js";
import { createInput } from "../platform/input.js";

/** A pointer-event target with no browser behind it. */
function stubSurface(width = 800, height = 400) {
  const listeners = new Map();
  const captured = new Set();
  return {
    width,
    height,
    listeners,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    setPointerCapture: (id) => captured.add(id),
    releasePointerCapture: (id) => captured.delete(id),
    hasPointerCapture: (id) => captured.has(id),
    emit(type, event) {
      for (const handler of listeners.get(type) ?? []) {
        handler({ preventDefault() {}, pointerId: 1, ...event });
      }
    },
  };
}

const ACTIONS = {
  left: { keys: ["ArrowLeft"] },
  right: { keys: ["ArrowRight"] },
  up: { keys: ["ArrowUp"] },
  down: { keys: ["ArrowDown"] },
  fire: { keys: ["Space"] },
  jump: { keys: ["KeyZ"] },
};

/** An input with no window, plus touch controls wired to it. */
function harness({ enabled = true, layout = defaultTouchLayout() } = {}) {
  const surface = stubSurface();
  const input = createInput({ actions: ACTIONS, target: { addEventListener() {}, removeEventListener() {} } });
  const touch = createTouchControls({ input, target: surface, layout, enabled });
  return { surface, input, touch };
}

test("a virtual button holds the same action a key would", () => {
  // The whole design goal: a game needs no changes. `isDown` does not know or
  // care which source is holding.
  const { surface, input, touch } = harness();
  const button = touch.state().buttons[0];

  assert.equal(input.isDown("fire"), false);
  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), true);
  surface.emit("pointerup", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), false);
});

test("edges fire for a finger exactly as for a key", () => {
  const { surface, input, touch } = harness();
  const presses = [];
  input.onPress("fire", (name) => presses.push(name));
  const button = touch.state().buttons[0];

  input.poll();
  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  input.poll();
  assert.equal(input.pressed("fire"), true, "the frame it goes down");
  input.poll();
  assert.equal(input.pressed("fire"), false, "and not the frame after");
  assert.deepEqual(presses, ["fire"]);
});

test("a finger and a keyboard do not cancel each other", () => {
  // The bug the keyboard/pad split already exists to avoid, met a third time:
  // letting go of one source must not release an action the other is holding.
  const { surface, input, touch } = harness();
  const button = touch.state().buttons[0];

  input.hold("fire", true);            // stand in for the keyboard
  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), true);
  surface.emit("pointerup", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), false, "the virtual source released it");
});

test("the stick drives the axis and the digital actions together", () => {
  // A game may read either. Both must agree, and both come from the same
  // displacement, so they cannot disagree.
  const { surface, input, touch } = harness();
  const stick = touch.state().sticks[0];

  surface.emit("pointerdown", { clientX: stick.x, clientY: stick.y });
  // Push right by most of the radius.
  surface.emit("pointermove", { clientX: stick.x + stick.radius * 0.9, clientY: stick.y });

  assert.ok(input.axis("left", "right") > 0.5, `expected a right lean; got ${input.axis("left", "right")}`);
  assert.equal(input.isDown("right"), true);
  assert.equal(input.isDown("left"), false);
});

test("a released stick releases the axis and the actions", () => {
  // The stuck-flipper bug, in its touch form. A stick let go while a game reads
  // `isDown` would otherwise stay held forever.
  const { surface, input, touch } = harness();
  const stick = touch.state().sticks[0];

  surface.emit("pointerdown", { clientX: stick.x, clientY: stick.y });
  surface.emit("pointermove", { clientX: stick.x + stick.radius, clientY: stick.y });
  assert.equal(input.isDown("right"), true);

  surface.emit("pointerup", { clientX: stick.x + stick.radius, clientY: stick.y });
  assert.equal(input.isDown("right"), false);
  assert.equal(input.axis("left", "right"), 0);
});

test("pointercancel releases as thoroughly as pointerup", () => {
  // On a phone this is the COMMON case, not the exception: an incoming call, a
  // notification pulled down, or the browser deciding the gesture was a scroll
  // all cancel rather than release.
  const { surface, input, touch } = harness();
  const button = touch.state().buttons[0];

  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), true);
  surface.emit("pointercancel", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), false);
});

test("the stick is clamped to its radius", () => {
  const { surface, input, touch } = harness();
  const stick = touch.state().sticks[0];
  surface.emit("pointerdown", { clientX: stick.x, clientY: stick.y });
  surface.emit("pointermove", { clientX: stick.x + stick.radius * 50, clientY: stick.y });
  assert.ok(input.axis("left", "right") <= 1.0001, "an axis may not exceed 1");
  assert.ok(input.axis("left", "right") > 0.99, "and full deflection should reach it");
});

test("a floating stick comes to the thumb", () => {
  // A fixed stick makes the player look at their thumb. This one claims its
  // half of the surface and re-centres wherever the finger lands.
  const { surface, touch } = harness();
  const before = touch.state().sticks[0];
  surface.emit("pointerdown", { clientX: 40, clientY: 380 });
  const after = touch.state().sticks[0];
  assert.notEqual(after.x, before.x, "the stick should have moved to the touch");
  assert.equal(Math.round(after.x), 40);
  assert.equal(Math.round(after.y), 380);
});

test("a button inside the stick's half is still a button", () => {
  // The ordering that matters: buttons are hit-tested first, because on a small
  // screen they sit inside the floating stick's territory and a thumb on a
  // button must not also steer.
  const layout = {
    sticks: [{ xNegative: "left", xPositive: "right", x: 0.2, y: 0.7, radius: 0.2, floating: true }],
    // Deliberately on the LEFT, where the floating stick would claim it.
    buttons: [{ action: "fire", label: "A", x: 0.3, y: 0.7, radius: 0.08 }],
  };
  const { surface, input, touch } = harness({ layout });
  const button = touch.state().buttons[0];

  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), true, "the button wins");
  assert.equal(input.axis("left", "right"), 0, "and the stick was not claimed");
});

test("switching them off releases everything held", () => {
  const { surface, input, touch } = harness();
  const button = touch.state().buttons[0];
  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), true);

  touch.setEnabled(false);
  assert.equal(input.isDown("fire"), false, "nothing may stay held after they vanish");
  surface.emit("pointerdown", { clientX: button.x, clientY: button.y });
  assert.equal(input.isDown("fire"), false, "and a press on a hidden control does nothing");
});

test("a zero-sized surface is ignored rather than dividing by it", () => {
  const surface = stubSurface(0, 0);
  const input = createInput({ actions: ACTIONS, target: { addEventListener() {}, removeEventListener() {} } });
  const touch = createTouchControls({ input, target: surface, enabled: true });
  surface.emit("pointerdown", { clientX: 0, clientY: 0 });
  assert.equal(input.isDown("fire"), false);
  assert.equal(Number.isFinite(touch.state().width), true);
});

test("destroy detaches every listener", () => {
  const { surface, input, touch } = harness();
  touch.destroy();
  const before = input.isDown("fire");
  surface.emit("pointerdown", { clientX: 400, clientY: 200 });
  assert.equal(input.isDown("fire"), before);
});

test("the default renderer draws each control and nothing when disabled", () => {
  const calls = [];
  const context = {
    save: () => calls.push("save"), restore: () => calls.push("restore"),
    beginPath: () => calls.push("beginPath"), arc: () => calls.push("arc"),
    fill: () => calls.push("fill"), stroke: () => calls.push("stroke"),
    fillText: () => calls.push("fillText"),
    set fillStyle(v) { void v; }, set strokeStyle(v) { void v; },
    set lineWidth(v) { void v; }, set font(v) { void v; },
    set textAlign(v) { void v; }, set textBaseline(v) { void v; },
  };
  const { touch } = harness();
  drawTouchControls(context, touch.state());
  // One stick is two circles; two buttons are one each.
  assert.equal(calls.filter((c) => c === "arc").length, 4);
  assert.equal(calls.filter((c) => c === "fillText").length, 2);

  calls.length = 0;
  drawTouchControls(context, { ...touch.state(), enabled: false });
  assert.deepEqual(calls, [], "disabled controls draw nothing at all");
});

test("isTouchPrimary asks about pointer coarseness, not the user agent", () => {
  // A laptop with a touchscreen keeps its keyboard; a tablet with a keyboard
  // gets both. The question that decides whether a 44-pixel target is big
  // enough is "is the pointer imprecise", and that is the one being asked.
  assert.equal(isTouchPrimary({ matchMedia: () => ({ matches: true }) }), true);
  assert.equal(isTouchPrimary({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(isTouchPrimary({}), false, "and no matchMedia is not a crash");
});
