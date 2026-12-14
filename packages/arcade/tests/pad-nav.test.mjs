// Menus by gamepad, without a browser: the document, the pads, the clock and
// the frame scheduler are all injected, and the elements are a fake just big
// enough for what `createPadNav` asks of a DOM node.
import assert from "node:assert/strict";
import test from "node:test";

import { createPadNav } from "../platform/pad-nav.js";
import { fakeEventTarget } from "./helpers.mjs";

const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

/** A document of fake elements. `el` makes one; `x, y, w, h` place it. */
function fakeDocument() {
  const doc = { activeElement: null, body: null, keys: [] };
  function el(tag, { x = 0, y = 0, w = 0, h = 0, focusable = true, ...props } = {}) {
    const node = {
      tagName: tag.toUpperCase(),
      tabIndex: 0,
      disabled: false,
      attrs: {},
      parent: null,
      children: [],
      clicks: 0,
      events: [],
      focusable,
      rect: { x, y, w, h },
      onKey: null,
      ...props,
      append(...kids) {
        for (const kid of kids) { kid.parent = node; node.children.push(kid); }
        return node;
      },
      getBoundingClientRect() {
        const { x: left, y: top, w: width, h: height } = node.rect;
        return { left, top, width, height, right: left + width, bottom: top + height };
      },
      getClientRects() { return node.rect.w > 0 && node.rect.h > 0 ? [node.getBoundingClientRect()] : []; },
      closest(selector) {
        const attr = selector.slice(1, -1);
        for (let at = node; at; at = at.parent) if (at.attrs[attr] !== undefined) return at;
        return null;
      },
      contains(other) {
        for (let at = other; at; at = at.parent) if (at === node) return true;
        return false;
      },
      querySelectorAll() {
        const out = [];
        const walk = (at) => { for (const kid of at.children) { if (kid.focusable) out.push(kid); walk(kid); } };
        walk(node);
        return out;
      },
      focus(options) { doc.activeElement = node; node.focusOptions = options; },
      scrollIntoView() { node.scrolled = true; },
      click() { node.clicks += 1; },
      dispatchEvent(event) {
        if (event.type === "keydown") doc.keys.push({ key: event.key, target: node });
        else node.events.push(event.type);
        for (let at = node; at; at = at.parent) at.onKey?.(event);
        return !event.defaultPrevented;
      },
    };
    return node;
  }
  doc.body = el("body", { focusable: false, w: 1000, h: 1000 });
  return { doc, el };
}

/** One standard pad whose buttons and stick the test holds. */
function fakePad(index = 0) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return {
    index, id: `pad ${index}`, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons,
    hold(button, down = true) { buttons[button] = { pressed: down, value: down ? 1 : 0 }; },
  };
}

/**
 * A rig: a document with one screen, one pad, a clock, and the nav. `tap`
 * presses and releases a button across two polls, the way a thumb does.
 */
function rig({ ownKeys = () => false, connected = true } = {}) {
  const { doc, el } = fakeDocument();
  const pad = fakePad();
  pad.connected = connected;
  let time = 0;
  let screen = null;
  const nav = createPadNav({
    screen: () => screen,
    ownKeys,
    getGamepads: () => [pad],
    now: () => time,
    document: doc,
    target: fakeEventTarget(),
    requestFrame: () => 1,
    cancelFrame: () => {},
  });
  const r = {
    doc, el, pad, nav,
    show(next) { screen = next; if (next && !next.parent) doc.body.append(next); nav.poll(); },
    advance(ms) { time += ms; nav.poll(); },
    settle() { r.advance(400); },
    tap(button) { pad.hold(button, true); nav.poll(); pad.hold(button, false); nav.poll(); },
    get focused() { return doc.activeElement; },
  };
  return r;
}

/** A column of buttons, 100 wide and 30 tall, 10 apart. */
function column(r, names, { x = 0, y = 0 } = {}) {
  const screen = r.el("div", { focusable: false, w: 1000, h: 1000 });
  const buttons = names.map((name, i) => r.el("button", { name, x, y: y + i * 40, w: 100, h: 30 }));
  screen.append(...buttons);
  return { screen, buttons };
}

test("a screen that opens with a pad connected starts on its first control", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["play", "options"]);
  r.show(screen);
  assert.equal(r.focused, buttons[0]);
  assert.equal(r.focused.focusOptions.preventScroll, true, "opening a screen does not scroll it");
});

test("with no pad connected, opening a screen moves no focus", () => {
  const r = rig({ connected: false });
  const { screen } = column(r, ["play", "options"]);
  r.show(screen);
  assert.equal(r.focused, null);
});

test("presses in the first moment of a new screen are dropped", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["again", "quit"]);
  r.show(screen);
  r.advance(100);
  r.tap(A);
  assert.equal(buttons[0].clicks, 0, "A within 350 ms of the screen opening");
  r.settle();
  r.tap(A);
  assert.equal(buttons[0].clicks, 1, "and once it has settled, A presses");
});

test("a button held through the screen change is not a press when it settles", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["again", "quit"]);
  r.pad.hold(A);
  r.advance(16);
  r.show(screen);
  r.settle();
  r.advance(16);
  assert.equal(buttons[0].clicks, 0, "held for gas through the finish is not Again");
  r.pad.hold(A, false);
  r.advance(16);
  r.tap(A);
  assert.equal(buttons[0].clicks, 1);
});

test("down and up move focus through a column", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["one", "two", "three"]);
  r.show(screen);
  r.settle();
  r.tap(DOWN);
  assert.equal(r.focused, buttons[1]);
  r.tap(DOWN);
  assert.equal(r.focused, buttons[2]);
  r.tap(DOWN);
  assert.equal(r.focused, buttons[2], "nothing further down: focus stays");
  r.tap(UP);
  assert.equal(r.focused, buttons[1]);
  assert.equal(r.focused.focusOptions.focusVisible, true, "the ring shows for a pad");
  assert.equal(r.focused.scrolled, true, "and the control is scrolled into view");
});

test("the nearest control wholly that way wins: distance along plus twice the offset", () => {
  const r = rig();
  const screen = r.el("div", { focusable: false });
  const from = r.el("button", { x: 0, y: 0, w: 100, h: 30 });
  // Straight below but further (along 60, side 0: 60) beats nearer and well
  // off to the side (along 10, side 40: 90).
  const below = r.el("button", { x: 0, y: 90, w: 100, h: 30 });
  const aside = r.el("button", { x: 40, y: 40, w: 100, h: 30 });
  screen.append(from, below, aside);
  r.show(screen);
  r.settle();
  r.tap(DOWN);
  assert.equal(r.focused, below);

  // Nearer and a little aside (along 10, side 20: 50) beats straight below at 60.
  aside.rect.x = 20;
  from.focus();
  r.tap(DOWN);
  assert.equal(r.focused, aside);
});

test("a control nudged sideways in a stack is not to the right of its neighbour", () => {
  const r = rig();
  const screen = r.el("div", { focusable: false });
  const top = r.el("button", { x: 0, y: 0, w: 100, h: 30 });
  const nudged = r.el("button", { x: 20, y: 40, w: 100, h: 30 });
  const right = r.el("button", { x: 200, y: 0, w: 100, h: 30 });
  screen.append(top, nudged, right);
  r.show(screen);
  r.settle();
  r.tap(RIGHT);
  assert.equal(r.focused, right, "the nudged button's centre is further right, but it overlaps");
  r.tap(LEFT);
  assert.equal(r.focused, top);
});

test("a [data-pad-group] is one box, going from it and coming to it", () => {
  const r = rig();
  const screen = r.el("div", { focusable: false });
  const above = r.el("button", { x: 100, y: 0, w: 100, h: 30 });
  // A ◀ label ▶ bar 300 wide: its arrows are at the ends.
  const bar = r.el("div", { focusable: false, x: 0, y: 50, w: 300, h: 30 });
  bar.attrs["data-pad-group"] = "";
  const prev = r.el("button", { x: 0, y: 50, w: 40, h: 30 });
  const next = r.el("button", { x: 260, y: 50, w: 40, h: 30 });
  bar.append(prev, next);
  const rightBelow = r.el("button", { x: 200, y: 100, w: 100, h: 30 });
  const centreBelow = r.el("button", { x: 100, y: 100, w: 100, h: 30 });
  screen.append(above, bar, rightBelow, centreBelow);
  r.show(screen);
  r.settle();

  r.tap(DOWN);
  assert.ok(r.focused === prev || r.focused === next, "down from above lands in the bar");
  next.focus();
  r.tap(RIGHT);
  assert.equal(r.focused, next, "nothing to the right of the bar; its own ◀ is not a stop");
  r.tap(LEFT);
  assert.equal(r.focused, next, "and ◀ is not to the left of ▶ either: they are one box");
  r.tap(DOWN);
  assert.equal(r.focused, centreBelow, "down goes from the bar's centre, not from ▶ at its end");
});

test("disabled, hidden and untabbable controls are passed over", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["one", "disabled", "unseen", "untabbable", "five"]);
  buttons[1].disabled = true;
  buttons[2].rect.w = 0;
  buttons[3].tabIndex = -1;
  r.show(screen);
  r.settle();
  r.tap(DOWN);
  assert.equal(r.focused, buttons[4]);
});

test("left and right step a range input and a select, and announce it", () => {
  const r = rig();
  const screen = r.el("div", { focusable: false });
  const volume = r.el("input", {
    type: "range", value: 5, x: 0, y: 0, w: 100, h: 20,
    stepUp() { this.value += 1; }, stepDown() { this.value -= 1; },
  });
  const speed = r.el("select", { options: [{}, {}, {}], selectedIndex: 2, x: 0, y: 40, w: 100, h: 20 });
  screen.append(volume, speed);
  r.show(screen);
  r.settle();

  r.tap(RIGHT);
  r.tap(RIGHT);
  r.tap(LEFT);
  assert.equal(volume.value, 6);
  assert.deepEqual(volume.events, ["input", "change", "input", "change", "input", "change"]);
  r.tap(A);
  assert.equal(volume.clicks, 0, "A on a slider does nothing");

  r.tap(DOWN);
  assert.equal(r.focused, speed, "up and down still leave a slider");
  r.tap(RIGHT);
  assert.equal(speed.selectedIndex, 2, "clamped at the last option");
  r.tap(LEFT);
  assert.equal(speed.selectedIndex, 1);
});

test("A clicks the focused control, or focuses the first when nothing is", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["one", "two"]);
  r.show(screen);
  r.settle();
  r.doc.activeElement = r.doc.body;
  r.tap(A);
  assert.equal(r.focused, buttons[0]);
  assert.equal(buttons[0].clicks, 0);
  r.tap(A);
  assert.equal(buttons[0].clicks, 1);
});

test("B is Escape, and so is Start, on a screen and in play", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["resume"]);
  r.show(screen);
  r.settle();
  r.tap(B);
  r.tap(START);
  assert.deepEqual(r.doc.keys.map((k) => k.key), ["Escape", "Escape"]);
  assert.equal(buttons[0].clicks, 0);

  r.show(null);
  r.settle();
  r.tap(START);
  r.tap(A);
  r.tap(B);
  r.tap(DOWN);
  assert.deepEqual(r.doc.keys.map((k) => k.key), ["Escape", "Escape", "Escape"], "in play only Start speaks: pause");
});

test("a screen with keys of its own gets arrows and Enter as keys", () => {
  const r = rig({ ownKeys: () => true });
  const screen = r.el("div", { focusable: false, w: 1000, h: 1000 });
  let choice = 0;
  // The title screen moves its own highlight and takes it, listening where
  // games listen: above the element the key is sent to.
  r.doc.body.onKey = (event) => {
    if (event.key === "ArrowDown") { choice += 1; event.preventDefault(); }
  };
  r.show(screen);
  r.settle();
  r.tap(DOWN);
  r.tap(START);
  r.tap(A);
  assert.equal(choice, 1);
  assert.deepEqual(r.doc.keys.map((k) => k.key), ["ArrowDown", "Enter", "Enter"]);
});

test("an arrow the screen does not take falls back to moving focus", () => {
  const r = rig({ ownKeys: () => true });
  const { screen, buttons } = column(r, ["one", "two"]);
  r.show(screen);
  r.settle();
  r.tap(DOWN);
  assert.deepEqual(r.doc.keys.map((k) => k.key), ["ArrowDown"]);
  assert.equal(r.focused, buttons[1]);
  r.tap(START);
  assert.equal(buttons[1].clicks, 1, "Start on a keyed screen presses what is focused");
});

test("the left stick is a direction past its threshold, and a held one repeats", () => {
  const r = rig();
  const { screen, buttons } = column(r, ["0", "1", "2", "3", "4", "5"]);
  r.show(screen);
  r.settle();
  r.pad.axes[1] = 0.5;
  r.advance(16);
  assert.equal(r.focused, buttons[0], "0.5 is under the threshold");
  r.pad.axes[1] = 0.9;
  r.advance(16);
  assert.equal(r.focused, buttons[1], "a push is one step");
  r.advance(300);
  assert.equal(r.focused, buttons[1], "no repeat before 380 ms");
  r.advance(100);
  assert.equal(r.focused, buttons[2], "then a repeat");
  r.advance(130);
  assert.equal(r.focused, buttons[3], "and every 130 ms after");
  r.pad.axes[1] = 0;
  r.advance(500);
  assert.equal(r.focused, buttons[3], "let go: still");
});

test("start polls while a pad is connected and sleeps while none is", () => {
  const { doc } = fakeDocument();
  const target = fakeEventTarget();
  const pad = fakePad();
  pad.connected = false;
  const frames = [];
  const cancelled = [];
  const nav = createPadNav({
    screen: () => null,
    getGamepads: () => [pad],
    now: () => 0,
    document: doc,
    target,
    requestFrame: (callback) => { frames.push(callback); return frames.length; },
    cancelFrame: (handle) => cancelled.push(handle),
  });
  nav.start();
  assert.equal(nav.running, false, "no pad: asleep");
  assert.equal(target.listenerCount("gamepadconnected"), 1);

  pad.connected = true;
  target.emit("gamepadconnected", {});
  assert.equal(nav.running, true);
  frames.shift()(0);
  assert.equal(frames.length, 1, "a connected pad asks for the next frame");

  pad.connected = false;
  frames.shift()(16);
  assert.equal(frames.length, 0, "the last pad gone: no next frame");
  assert.equal(nav.running, false);

  pad.connected = true;
  nav.start();
  assert.equal(nav.running, true, "start with a pad already there runs at once");
  nav.stop();
  assert.equal(nav.running, false);
  assert.deepEqual(cancelled, [frames.length]);
  assert.equal(target.listenerCount("gamepadconnected"), 0);
});
