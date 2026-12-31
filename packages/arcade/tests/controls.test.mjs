// The player's own controls, without a browser: the input has a fake key
// target and a pad the test holds, the store is a Map, and the screen is
// built from elements just big enough for what it asks of a DOM node.
import assert from "node:assert/strict";
import test from "node:test";

import { createInput } from "../platform/input.js";
import { createPadNav } from "../platform/pad-nav.js";
import { assignControl, controlLabel, controlsOf, createBindings, createControlsScreen } from "../platform/controls.js";
import { fakeEventTarget, fakeStorage, keyEvent } from "./helpers.mjs";

const ACTIONS = {
  left: { keys: ["ArrowLeft", "KeyA"], pad: { buttons: [14], axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { buttons: [15], axis: { index: 0, dir: 1 } } },
  jump: { keys: ["Space"], pad: { buttons: [0] } },
  fire: { keys: ["KeyX"], pad: { buttons: [1] } },
};

/** A pad whose buttons and sticks the test holds. */
function fakePad(id = "Handheld (Vendor: 1234)") {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return {
    index: 0, id, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons,
    hold(button, down = true) { buttons[button] = { pressed: down, value: down ? 1 : 0 }; },
  };
}

function rig({ storage = fakeStorage(), pad = fakePad(), reserved } = {}) {
  const target = fakeEventTarget();
  const state = { pads: pad ? [pad] : [] };
  const input = createInput({ actions: ACTIONS, target, getGamepads: () => state.pads });
  const bindings = createBindings({ input, namespace: "test", storage, reserved });
  return { input, bindings, target, state, pad, storage };
}

// -- input: rebind and capture -------------------------------------------------

test("rebind moves an action to other keys and leaves the game's own map alone", () => {
  const { input, target } = rig();
  assert.equal(input.rebind("jump", { keys: ["KeyK"] }), true);
  target.emit("keydown", keyEvent("Space"));
  assert.equal(input.isDown("jump"), false);
  target.emit("keydown", keyEvent("KeyK"));
  assert.equal(input.isDown("jump"), true);
  assert.deepEqual(ACTIONS.jump.keys, ["Space"]);
  assert.deepEqual(input.bindings().jump.pad, { buttons: [0] }, "the half not passed is kept");
  assert.equal(input.rebind("nothing", { keys: ["KeyK"] }), false);
});

test("rebind lets go of an action held under the old binding", () => {
  const { input, target } = rig();
  target.emit("keydown", keyEvent("Space"));
  input.rebind("jump", { keys: ["KeyK"] });
  assert.equal(input.isDown("jump"), false, "nothing would ever release it");
});

test("rebind moves an action to another pad button", () => {
  const { input, pad } = rig();
  input.rebind("jump", { pad: { buttons: [3] } });
  pad.hold(0);
  input.poll();
  assert.equal(input.isDown("jump"), false);
  pad.hold(0, false);
  pad.hold(3);
  input.poll();
  assert.equal(input.isDown("jump"), true);
});

test("capture takes the next key and no action hears it", () => {
  const { input, target } = rig();
  const got = [];
  input.capture((control) => got.push(control));
  assert.equal(input.capturing, true);
  const event = keyEvent("Space");
  target.emit("keydown", event);
  assert.deepEqual(got, [{ key: "Space" }]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(input.isDown("jump"), false);
  assert.equal(input.capturing, false, "one control, and it is over");
  assert.equal(target.listenerCount("keydown"), 1, "the capture's listener is gone");
});

test("capture takes a pad button pressed after it began, not one already held", () => {
  const { input, pad } = rig();
  pad.hold(0);
  const got = [];
  const capture = input.capture((control) => got.push(control), { keys: false });
  capture.poll();
  capture.poll();
  assert.deepEqual(got, [], "A was down when the question was asked");
  pad.hold(3);
  capture.poll();
  assert.deepEqual(got, [{ button: 3 }]);
});

test("a button let go and pressed again during a capture is the answer", () => {
  const { input, pad } = rig();
  pad.hold(0);
  const got = [];
  const capture = input.capture((control) => got.push(control));
  capture.poll();
  pad.hold(0, false);
  capture.poll();
  pad.hold(0);
  capture.poll();
  assert.deepEqual(got, [{ button: 0 }]);
});

test("capture takes a stick pushed one way", () => {
  const { input, pad } = rig();
  const got = [];
  const capture = input.capture((control) => got.push(control));
  capture.poll();
  pad.axes[3] = -0.9;
  capture.poll();
  assert.deepEqual(got, [{ axis: { index: 3, dir: -1 } }]);
});

test("poll does not read the pad during a capture, and waits for release after", () => {
  const { input, pad } = rig();
  const capture = input.capture(() => {});
  capture.poll();
  pad.hold(0);
  input.poll();
  assert.equal(input.isDown("jump"), false, "captured, not played");
  capture.poll();
  input.poll();
  assert.equal(input.isDown("jump"), false, "the thumb is still on the button it chose");
  pad.hold(0, false);
  input.poll();
  pad.hold(0);
  input.poll();
  assert.equal(input.isDown("jump"), true);
});

test("a cancelled capture hears nothing more", () => {
  const { input, target } = rig();
  const got = [];
  input.capture((control) => got.push(control)).cancel();
  target.emit("keydown", keyEvent("KeyQ"));
  assert.deepEqual(got, []);
  assert.equal(input.capturing, false);
});

test("onPadChange says when a different pad, or none, is being read", () => {
  const { input, state } = rig();
  const seen = [];
  input.onPadChange((id) => seen.push(id));
  input.poll();
  state.pads = [];
  input.poll();
  state.pads = [fakePad("")];
  input.poll();
  assert.deepEqual(seen, [null, ""], "an unnamed pad is a pad");
  assert.equal(input.padId, "");
});

// -- assignControl -------------------------------------------------------------

test("a control given to one action is swapped with what it replaced", () => {
  const changed = assignControl(ACTIONS, "jump", { button: 1 });
  assert.deepEqual(changed, { jump: { pad: { buttons: [1] } }, fire: { pad: { buttons: [0] } } });
});

test("a control put in a new slot is taken from its old owner, who keeps the rest", () => {
  const changed = assignControl(ACTIONS, "jump", { key: "KeyA" }, 1);
  assert.deepEqual(changed, { jump: { keys: ["Space", "KeyA"] }, left: { keys: ["ArrowLeft"] } });
});

test("a control an action already has changes slot within it", () => {
  assert.deepEqual(assignControl(ACTIONS, "left", { key: "KeyA" }, 0), { left: { keys: ["KeyA", "ArrowLeft"] } });
  assert.deepEqual(assignControl(ACTIONS, "left", { key: "KeyA" }, 1), {}, "it is already there");
});

test("a stick direction replaces the one an action had, and bindings are not touched", () => {
  const before = JSON.stringify(ACTIONS);
  const changed = assignControl(ACTIONS, "left", { axis: { index: 2, dir: -1 } }, 0);
  assert.deepEqual(changed, { left: { pad: { buttons: [], axis: { index: 2, dir: -1 } } } });
  assert.equal(JSON.stringify(ACTIONS), before);
});

test("controls are named for people", () => {
  assert.equal(controlLabel({ key: "KeyW" }), "W");
  assert.equal(controlLabel({ key: "Digit4" }), "4");
  assert.equal(controlLabel({ key: "Numpad7" }), "Num 7");
  assert.equal(controlLabel({ key: "ArrowUp" }), "↑");
  assert.equal(controlLabel({ key: "F3" }), "F3");
  assert.equal(controlLabel({ button: 0 }), "A");
  assert.equal(controlLabel({ button: 0 }, { standard: false }), "Button 0");
  assert.equal(controlLabel({ button: 40 }), "Button 40");
  assert.equal(controlLabel({ axis: { index: 1, dir: -1 } }), "Left stick ↑");
  assert.equal(controlLabel({ axis: { index: 5, dir: 1 } }), "Axis 5 +");
  assert.deepEqual(controlsOf(ACTIONS.left, "pad"), [{ button: 14 }, { axis: { index: 0, dir: -1 } }]);
});

// -- createBindings ------------------------------------------------------------

test("a choice is in force at once and again on the next visit", () => {
  const first = rig();
  assert.deepEqual(first.bindings.assign("jump", { button: 1 }), { ok: true });
  assert.deepEqual(first.input.bindings().fire.pad, { buttons: [0] });
  assert.equal(first.bindings.customized, true);

  const second = rig({ storage: first.storage });
  assert.deepEqual(second.input.bindings().jump.pad, { buttons: [1] });
  assert.deepEqual(second.input.bindings().fire.pad, { buttons: [0] });
  assert.deepEqual(second.input.bindings().left, first.input.bindings().left, "what was not changed is the game's");
});

test("pad choices belong to the pad they were made on; keys to every pad", () => {
  const { input, bindings, state } = rig();
  bindings.assign("jump", { button: 1 });
  bindings.assign("jump", { key: "KeyK" });
  let changes = 0;
  bindings.onChange(() => { changes += 1; });

  state.pads = [fakePad("Another pad")];
  input.poll();
  assert.deepEqual(input.bindings().jump.pad, { buttons: [0] }, "this pad was never changed");
  assert.deepEqual(input.bindings().jump.keys, ["KeyK"]);
  assert.equal(changes, 1);

  state.pads = [fakePad()];
  input.poll();
  assert.deepEqual(input.bindings().jump.pad, { buttons: [1] }, "and the first one's choice comes back with it");
});

test("a pad control needs a pad, and a reserved control is refused with its reason", () => {
  const { bindings, input } = rig({ pad: null, reserved: (control) => ("key" in control && control.key === "F11" ? "F11 is full screen." : null) });
  assert.deepEqual(bindings.assign("jump", { button: 3 }), { ok: false, reason: "No controller is connected." });
  assert.deepEqual(bindings.assign("jump", { key: "F11" }), { ok: false, reason: "F11 is full screen." });
  assert.deepEqual(input.bindings().jump.keys, ["Space"]);
  assert.equal(bindings.customized, false);
});

test("reset returns the game's own controls and forgets the choices", () => {
  const { bindings, input, storage } = rig();
  bindings.assign("jump", { button: 1 });
  bindings.assign("fire", { key: "KeyZ" });
  bindings.reset();
  assert.deepEqual(input.bindings().jump, { keys: ["Space"], pad: { buttons: [0] } });
  assert.deepEqual(input.bindings().fire, { keys: ["KeyX"], pad: { buttons: [1] } });
  assert.equal(bindings.customized, false);
  assert.deepEqual(rig({ storage }).input.bindings().fire.keys, ["KeyX"]);
});

test("what was saved is not trusted", () => {
  const storage = fakeStorage();
  storage.setItem("test.bindings", JSON.stringify({
    version: 1,
    keys: { jump: ["KeyK"], fire: "KeyZ", left: [42], unknown: ["KeyQ"] },
    pads: { "__proto__": { jump: { buttons: [9] } }, "Handheld (Vendor: 1234)": { jump: { buttons: [3] }, fire: { buttons: ["x"] } } },
  }));
  const { input } = rig({ storage });
  assert.deepEqual(input.bindings().jump, { keys: ["KeyK"], pad: { buttons: [3] } });
  assert.deepEqual(input.bindings().fire, { keys: ["KeyX"], pad: { buttons: [1] } });
  assert.deepEqual(input.bindings().left.keys, ["ArrowLeft", "KeyA"]);
  assert.equal(/** @type {any} */ ({}).jump, undefined);

  storage.setItem("test.bindings", "not json");
  assert.deepEqual(rig({ storage }).input.bindings().jump.keys, ["Space"]);
});

test("a store that cannot be written keeps the choice for this visit", () => {
  const { bindings, input } = rig({ storage: fakeStorage({ failOnWrite: true }) });
  assert.deepEqual(bindings.assign("jump", { key: "KeyK" }), { ok: true });
  assert.deepEqual(input.bindings().jump.keys, ["KeyK"]);
});

// -- the screen ----------------------------------------------------------------

function fakeDocument() {
  const byId = new Map();
  function createElement(tag) {
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(), className: "", textContent: "", attrs: {}, children: [], parent: null,
      disabled: false,
      append(...kids) { for (const kid of kids) { kid.parent = node; node.children.push(kid); if (kid.id) byId.set(kid.id, kid); } },
      setAttribute(name, value) { node.attrs[name] = String(value); },
      addEventListener(type, handler) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(handler); },
      click() { if (!node.disabled) for (const handler of listeners.get("click") ?? []) handler({}); },
      remove() { node.removed = true; },
    };
    return node;
  }
  const doc = { createElement, head: createElement("head"), getElementById: (id) => byId.get(id) ?? null };
  return doc;
}

function screenRig(options = {}) {
  const base = rig(options.rig);
  const doc = fakeDocument();
  let time = 0;
  const screen = createControlsScreen({
    bindings: base.bindings,
    labels: { jump: "Jump", fire: "Fire" },
    document: doc,
    now: () => time,
    requestFrame: () => 1,
    cancelFrame: () => {},
    ...options.screen,
  });
  const buttons = [];
  const walk = (node) => { for (const kid of node.children) { if (kid.className === "controls-screen__bind") buttons.push(kid); walk(kid); } };
  walk(screen.element);
  /** The button for an action, a device and a slot, in the order the screen lays them out. */
  const cell = (action, device, slot = 0) => buttons[Object.keys(ACTIONS).indexOf(action) * 4 + (device === "pad" ? 2 : 0) + slot];
  const status = () => screen.element.children[1].textContent;
  const reset = screen.element.children[2].children[0];
  return { ...base, doc, screen, cell, status, reset, advance(ms) { time += ms; screen.update(); } };
}

test("the screen shows each action's controls and offers the next empty slot", () => {
  const r = screenRig();
  r.input.poll();
  assert.equal(r.cell("left", "keys", 0).textContent, "←");
  assert.equal(r.cell("left", "keys", 1).textContent, "A");
  assert.equal(r.cell("left", "pad", 1).textContent, "Left stick ←");
  assert.equal(r.cell("jump", "pad", 0).textContent, "A");
  assert.equal(r.cell("jump", "pad", 1).textContent, "—");
  assert.equal(r.cell("jump", "pad", 1).disabled, false);
  assert.equal(r.reset.disabled, true, "nothing to reset yet");
  assert.equal(r.doc.head.children.length, 1, "its stylesheet, once");
  screenRig({ rig: {}, screen: { document: r.doc } });
  assert.equal(r.doc.head.children.length, 1);
});

test("pressing a pad cell and then a button gives that button to the action", () => {
  const r = screenRig();
  r.input.poll();
  r.pad.hold(0);                       // the A that clicked the cell
  r.cell("jump", "pad").click();
  assert.equal(r.screen.capturing, true);
  assert.equal(r.cell("jump", "pad").textContent, "Press a button…");
  r.screen.update();
  r.screen.update();
  assert.equal(r.screen.capturing, true, "A was already down");
  r.pad.hold(0, false);
  r.pad.hold(1);
  r.screen.update();
  assert.equal(r.screen.capturing, false);
  assert.equal(r.cell("jump", "pad").textContent, "B");
  assert.equal(r.cell("fire", "pad").textContent, "A", "swapped");
  assert.equal(r.status(), "Jump is B.");
  assert.equal(r.reset.disabled, false);
});

test("pressing a key cell and then a key gives that key; Esc leaves it", () => {
  const r = screenRig();
  r.cell("fire", "keys").click();
  r.target.emit("keydown", keyEvent("KeyZ"));
  assert.equal(r.cell("fire", "keys").textContent, "Z");
  r.cell("fire", "keys").click();
  r.target.emit("keydown", keyEvent("Escape"));
  assert.equal(r.cell("fire", "keys").textContent, "Z");
  assert.equal(r.status(), "Left as it was.");
});

test("a key while a pad cell is listening cancels, and so does waiting", () => {
  const r = screenRig();
  r.input.poll();
  r.cell("jump", "pad").click();
  r.target.emit("keydown", keyEvent("KeyQ"));
  assert.equal(r.screen.capturing, false);
  assert.equal(r.cell("jump", "pad").textContent, "A");

  r.cell("jump", "pad").click();
  r.advance(5000);
  assert.equal(r.screen.capturing, true);
  r.advance(1500);
  assert.equal(r.screen.capturing, false);
  assert.equal(r.input.capturing, false);
});

test("pad cells wait for a pad, and wake when one is pressed", () => {
  const pad = fakePad();
  const r = screenRig({ rig: { pad: null } });
  r.screen.open();
  assert.equal(r.cell("jump", "pad").disabled, true);
  assert.match(r.status(), /Press any button on a controller/);
  r.state.pads = [pad];
  r.screen.update();
  assert.equal(r.cell("jump", "pad").disabled, false);
  assert.equal(r.status(), "");
});

test("reset on the screen puts every cell back", () => {
  const r = screenRig();
  r.bindings.assign("jump", { key: "KeyK" });
  assert.equal(r.cell("jump", "keys").textContent, "K");
  r.reset.click();
  assert.equal(r.cell("jump", "keys").textContent, "Space");
  assert.equal(r.reset.disabled, true);
});

test("closing the screen gives up a capture", () => {
  const r = screenRig();
  r.screen.open();
  r.cell("jump", "keys").click();
  r.screen.close();
  assert.equal(r.input.capturing, false);
});

// -- with pad-nav ----------------------------------------------------------------

test("a suspended pad nav reads the pad and acts on nothing, then settles", () => {
  const pad = fakePad();
  let time = 0;
  let suspended = true;
  const keys = [];
  const body = { dispatchEvent(event) { keys.push(event.key); return true; } };
  const nav = createPadNav({
    screen: () => null,
    suspended: () => suspended,
    getGamepads: () => [pad],
    now: () => time,
    document: /** @type {any} */ ({ body, activeElement: null }),
    target: fakeEventTarget(),
    requestFrame: () => 1,
    cancelFrame: () => {},
  });
  nav.poll();
  time = 1000;
  pad.hold(9);                         // Start, being chosen for an action
  nav.poll();
  assert.deepEqual(keys, [], "not Escape");
  suspended = false;
  pad.hold(9, false);
  nav.poll();
  pad.hold(9);
  nav.poll();
  assert.deepEqual(keys, [], "nor in the moment after");
  pad.hold(9, false);
  time = 2000;
  nav.poll();
  pad.hold(9);
  nav.poll();
  assert.deepEqual(keys, ["Escape"]);
});
