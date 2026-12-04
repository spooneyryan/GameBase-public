import assert from "node:assert/strict";
import test from "node:test";

import { createInput } from "../platform/input.js";
import { fakeEventTarget, fakeGamepad, keyEvent } from "./helpers.mjs";

const actions = {
  left: { keys: ["ArrowLeft", "KeyA"], pad: { buttons: [14], axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { buttons: [15], axis: { index: 0, dir: 1 } } },
  fire: { keys: ["Space"], pad: { buttons: [0] } },
};

function harness({ pads = [] } = {}) {
  const target = fakeEventTarget();
  const state = { pads };
  const input = createInput({ actions, target, getGamepads: () => state.pads });
  return { input, target, state };
}

test("a key press and release drives its action", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("ArrowLeft"));
  assert.equal(input.isDown("left"), true);
  target.emit("keyup", keyEvent("ArrowLeft"));
  assert.equal(input.isDown("left"), false);
});

test("several keys can share an action", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("KeyA"));
  assert.equal(input.isDown("left"), true);
});

test("auto-repeat does not re-fire the press edge", () => {
  const { input, target } = harness();
  let presses = 0;
  input.onPress("fire", () => { presses += 1; });
  target.emit("keydown", keyEvent("Space"));
  target.emit("keydown", keyEvent("Space", { repeat: true }));
  target.emit("keydown", keyEvent("Space", { repeat: true }));
  assert.equal(presses, 1);
});

test("keys are ignored while a text field has focus", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("Space", { target: { tagName: "INPUT" } }));
  assert.equal(input.isDown("fire"), false);
});

test("a key released after focus moved to a field still releases", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("Space"));
  target.emit("keyup", keyEvent("Space", { target: { tagName: "INPUT" } }));
  assert.equal(input.isDown("fire"), false, "otherwise the action sticks on forever");
});

test("blur releases everything", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("ArrowLeft"));
  target.emit("keydown", keyEvent("Space"));
  target.emit("blur");
  assert.equal(input.isDown("left"), false);
  assert.equal(input.isDown("fire"), false);
});

test("preventDefault is called for bound keys", () => {
  const { target } = harness();
  const event = keyEvent("Space");
  target.emit("keydown", event);
  assert.equal(event.defaultPrevented, true);
});

test("unbound keys are left alone", () => {
  const { target } = harness();
  const event = keyEvent("KeyQ");
  target.emit("keydown", event);
  assert.equal(event.defaultPrevented, false);
});

test("pressed and released are single-frame edges", () => {
  const { input, target } = harness();
  input.poll();
  target.emit("keydown", keyEvent("Space"));
  input.poll();
  assert.equal(input.pressed("fire"), true);
  input.poll();
  assert.equal(input.pressed("fire"), false, "still down, no longer a new press");
  assert.equal(input.isDown("fire"), true);
  target.emit("keyup", keyEvent("Space"));
  input.poll();
  assert.equal(input.released("fire"), true);
});

test("a gamepad button drives the same action as the key", () => {
  const { input, state } = harness();
  state.pads = [fakeGamepad({ buttons: [true] })];
  input.poll();
  assert.equal(input.isDown("fire"), true);
  assert.equal(input.gamepadName, "Test Pad");
  state.pads = [fakeGamepad({ buttons: [false] })];
  input.poll();
  assert.equal(input.isDown("fire"), false);
});

test("the stick deadzone rejects drift and rescales past it", () => {
  const { input, state } = harness();
  state.pads = [fakeGamepad({ axes: [0.1, 0] })];
  input.poll();
  assert.equal(input.axis("left", "right"), 0, "drift inside the deadzone is nothing");

  state.pads = [fakeGamepad({ axes: [1, 0] })];
  input.poll();
  assert.ok(Math.abs(input.axis("left", "right") - 1) < 1e-9, "full deflection still reaches 1");
});

test("axis falls back to the keyboard when no stick is deflected", () => {
  const { input, target } = harness();
  target.emit("keydown", keyEvent("ArrowRight"));
  input.poll();
  assert.equal(input.axis("left", "right"), 1);
});

test("releasing the stick does not cancel a key that is still held", () => {
  const { input, target, state } = harness();
  target.emit("keydown", keyEvent("ArrowLeft"));
  state.pads = [fakeGamepad({ axes: [-1, 0] })];
  input.poll();
  assert.equal(input.isDown("left"), true);

  state.pads = [fakeGamepad({ axes: [0, 0] })];
  input.poll();
  assert.equal(input.isDown("left"), true, "the keyboard is still holding it");

  target.emit("keyup", keyEvent("ArrowLeft"));
  assert.equal(input.isDown("left"), false);
});

/** Standard mapping: 12 up, 13 down, 14 left, 15 right. */
const dpad = (index) => Array.from({ length: 16 }, (_, position) => position === index);

test("unplugging the pad drops only pad-held actions", () => {
  const { input, target, state } = harness();
  target.emit("keydown", keyEvent("Space"));
  state.pads = [fakeGamepad({ buttons: dpad(15) })];
  input.poll();
  assert.equal(input.isDown("right"), true, "d-pad right");
  assert.equal(input.isDown("fire"), true, "keyboard");

  state.pads = [];
  input.poll();
  assert.equal(input.isDown("right"), false);
  assert.equal(input.isDown("fire"), true, "the key is unaffected");
  assert.equal(input.connected, false);
});

test("destroy detaches every listener", () => {
  const { input, target } = harness();
  input.destroy();
  assert.equal(target.listenerCount("keydown"), 0);
  assert.equal(target.listenerCount("keyup"), 0);
  assert.equal(target.listenerCount("blur"), 0);
});

// -- the vector reader --

// A twin-stick pad: the left stick on axes 0/1, the right on 2/3, and the
// same four movement actions still bound to the d-pad and the keyboard.
const twinActions = {
  left: { keys: ["ArrowLeft"], pad: { buttons: [14], axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight"], pad: { buttons: [15], axis: { index: 0, dir: 1 } } },
  up: { keys: ["ArrowUp"], pad: { buttons: [12], axis: { index: 1, dir: -1 } } },
  down: { keys: ["ArrowDown"], pad: { buttons: [13], axis: { index: 1, dir: 1 } } },
  aimLeft: { keys: ["KeyJ"], pad: { axis: { index: 2, dir: -1 } } },
  aimRight: { keys: ["KeyL"], pad: { axis: { index: 2, dir: 1 } } },
  aimUp: { keys: ["KeyI"], pad: { axis: { index: 3, dir: -1 } } },
  aimDown: { keys: ["KeyK"], pad: { axis: { index: 3, dir: 1 } } },
};

const MOVE = { left: "left", right: "right", up: "up", down: "down" };
const AIM = { left: "aimLeft", right: "aimRight", up: "aimUp", down: "aimDown" };

function twinHarness({ pads = [] } = {}) {
  const target = fakeEventTarget();
  const state = { pads };
  const input = createInput({ actions: twinActions, target, getGamepads: () => state.pads });
  return { input, target, state };
}

test("two sticks read independently, which is the whole feature", () => {
  const { input, state } = twinHarness();
  // Left stick pushed right, right stick pushed up.
  state.pads = [fakeGamepad({ axes: [1, 0, 0, -1] })];
  input.poll();
  const move = input.stick(MOVE);
  const aim = input.stick(AIM);
  assert.deepEqual(move, { x: 1, y: 0 }, "moving right");
  assert.deepEqual(aim, { x: 0, y: -1 }, "aiming up");
});

test("a shallow push keeps both axes, which axis() cannot", () => {
  const { input, state } = twinHarness();
  state.pads = [fakeGamepad({ axes: [0.5, 0.12, 0, 0] })];
  input.poll();
  // The one-dimensional reader deadzones each axis alone, so the shallow
  // vertical is gone -- correct for a paddle, useless for aiming.
  assert.equal(input.axis("up", "down"), 0, "axis() sees nothing vertical");
  const stick = input.stick(MOVE);
  assert.ok(stick.y > 0, "stick() keeps it");
  assert.ok(stick.x > 0);
});

test("the keys drive the same reader when no stick is deflected", () => {
  const { input, target } = twinHarness();
  target.emit("keydown", keyEvent("ArrowRight"));
  target.emit("keydown", keyEvent("ArrowDown"));
  const stick = input.stick(MOVE);
  assert.ok(stick.x > 0 && stick.y > 0, "a keyboard diagonal");
  assert.ok(Math.abs(Math.hypot(stick.x, stick.y) - 1) < 0.001, "at length one");
});

test("a deflected stick wins over a held key, as axis() has always done", () => {
  const { input, target, state } = twinHarness();
  target.emit("keydown", keyEvent("ArrowLeft"));
  state.pads = [fakeGamepad({ axes: [1, 0, 0, 0] })];
  input.poll();
  assert.ok(input.stick(MOVE).x > 0, "the stick, not the key");
});

test("an idle stick reads as centred rather than as noise", () => {
  const { input, state } = twinHarness();
  state.pads = [fakeGamepad({ axes: [0.06, -0.04, 0, 0] })];
  input.poll();
  assert.deepEqual(input.stick(MOVE), { x: 0, y: 0 });
});

test("the reader can be asked for four ways or eight", () => {
  const { input, state } = twinHarness();
  state.pads = [fakeGamepad({ axes: [0.9, 0.2, 0, 0] })];
  input.poll();
  assert.equal(input.stick(MOVE, { resolution: "eight" }).y, 0, "snapped straight");
  assert.equal(input.stick(MOVE, { resolution: "four" }).y, 0);
  assert.ok(input.stick(MOVE).y > 0, "and free by default");
});

test("unplugging the pad hands the vector back to the keys", () => {
  const { input, target, state } = twinHarness();
  state.pads = [fakeGamepad({ axes: [1, 0, 0, 0] })];
  input.poll();
  assert.equal(input.stick(MOVE).x, 1);
  target.emit("keydown", keyEvent("ArrowLeft"));
  state.pads = [];
  input.poll();
  assert.equal(input.stick(MOVE).x, -1, "the key that was held all along");
});

test("a virtual stick reaches the vector reader too", () => {
  const { input } = twinHarness();
  input.setAxis("right", 0.8);
  input.setAxis("down", 0.6);
  const stick = input.stick(MOVE);
  assert.ok(stick.x > 0 && stick.y > 0, "an on-screen stick is twin-stick capable");
  input.setAxis("right", 0);
  input.setAxis("down", 0);
  assert.deepEqual(input.stick(MOVE), { x: 0, y: 0 }, "and hands back cleanly");
});

test("asking for a stick with no bindings is centred, not a crash", () => {
  const { input } = twinHarness();
  assert.deepEqual(input.stick(null), { x: 0, y: 0 });
});

// -- the pointer --

test("the pointer follows the mouse, mapped into game space", () => {
  const target = fakeEventTarget();
  const input = createInput({
    actions: twinActions,
    target,
    // A game that letterboxes: half scale, offset by 40.
    mapPointer: (x, y) => ({ x: (x - 40) / 2, y: (y - 40) / 2 }),
  });
  assert.equal(input.pointer.active, false, "nothing until the mouse moves");
  target.emit("pointermove", { clientX: 240, clientY: 140 });
  assert.deepEqual(input.pointer, { x: 100, y: 50, active: true });
});

test("the pointer keeps its position when it leaves, and only drops active", () => {
  const target = fakeEventTarget();
  const input = createInput({ actions: twinActions, target });
  target.emit("pointermove", { clientX: 10, clientY: 20 });
  target.emit("pointerleave", {});
  assert.equal(input.pointer.active, false, "so a game knows to use the pad");
  assert.equal(input.pointer.x, 10, "but the crosshair does not jump to a corner");
});

test("blur releases the keys without teleporting the crosshair", () => {
  const target = fakeEventTarget();
  const input = createInput({ actions: twinActions, target });
  target.emit("pointermove", { clientX: 300, clientY: 300 });
  target.emit("keydown", keyEvent("ArrowLeft"));
  target.emit("blur", {});
  assert.equal(input.isDown("left"), false);
  assert.equal(input.pointer.x, 300);
});

test("destroy detaches the pointer listeners as well", () => {
  const target = fakeEventTarget();
  const input = createInput({ actions: twinActions, target });
  input.destroy();
  assert.equal(target.listenerCount("pointermove"), 0);
  assert.equal(target.listenerCount("pointerdown"), 0);
  assert.equal(target.listenerCount("pointerleave"), 0);
});

test("a stick bound on one side only still reads the right way round", () => {
  // The degenerate map: an axis named on `left` and nothing on `right`.
  // axis() reports this backwards and always has; stick() orients by `dir`.
  const target = fakeEventTarget();
  const state = { pads: [fakeGamepad({ axes: [0.9, 0] })] };
  const input = createInput({
    actions: { left: { pad: { axis: { index: 0, dir: -1 } } }, right: {}, up: {}, down: {} },
    target,
    getGamepads: () => state.pads,
  });
  input.poll();
  assert.ok(input.axis("left", "right") < 0, "axis() is unchanged, quirk and all");
  assert.ok(input.stick(MOVE).x > 0, "stick() says right, because right is what it is");
});

test("an inverted binding is honoured rather than assumed away", () => {
  const target = fakeEventTarget();
  const state = { pads: [fakeGamepad({ axes: [0, 0, 0, -0.8] })] };
  const input = createInput({
    actions: {
      aimLeft: { pad: { axis: { index: 2, dir: -1 } } },
      aimRight: { pad: { axis: { index: 2, dir: 1 } } },
      aimUp: { pad: { axis: { index: 3, dir: -1 } } },
      aimDown: { pad: { axis: { index: 3, dir: 1 } } },
    },
    target,
    getGamepads: () => state.pads,
  });
  input.poll();
  assert.ok(input.stick(AIM).y < 0, "axis 3 negative is up, and up is -y");
});

test("a pad that reports no name is still a pad", () => {
  // Some controllers and some browsers report an empty id. Every button and
  // axis on one works, so `connected` must mean a pad is THERE -- deriving it
  // from the name told a game the controller in its hands was absent.
  const { input, state } = harness();
  state.pads = [fakeGamepad({ id: "", buttons: [], axes: [-1, 0] })];
  input.poll();
  assert.equal(input.connected, true, "present, however it names itself");
  assert.equal(input.gamepadName, "", "and honestly nameless");
  assert.equal(input.isDown("left"), true, "the stick works either way");

  state.pads = [];
  input.poll();
  assert.equal(input.connected, false, "and gone is gone");
});
