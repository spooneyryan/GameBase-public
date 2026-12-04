import assert from "node:assert/strict";
import test from "node:test";

import { createPresentation } from "../platform/presentation.js";
import { createLifecycle } from "../platform/lifecycle.js";
import { fakeEventTarget } from "./helpers.mjs";

function fakeDocument() {
  const target = fakeEventTarget();
  return Object.assign(target, {
    fullscreenElement: null,
    fullscreenEnabled: true,
    visibilityState: "visible",
    async exitFullscreen() {
      this.fullscreenElement = null;
      this.emit("fullscreenchange");
    },
  });
}

function fakeElement(documentRef) {
  return {
    async requestFullscreen() {
      documentRef.fullscreenElement = this;
      documentRef.emit("fullscreenchange");
    },
  };
}

function fakeBridge() {
  const listeners = new Set();
  return {
    value: false,
    bounds: { width: 1600, height: 1000 },
    isFullscreen() { return this.value; },
    setFullscreen(next) {
      this.value = next;
      for (const listener of listeners) listener(next);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getBounds() { return { ...this.bounds }; },
    setBounds(next) { this.bounds = { ...next }; },
  };
}

test("the DOM path toggles and reports state", async () => {
  const documentRef = fakeDocument();
  const element = fakeElement(documentRef);
  const presentation = createPresentation({ element, document: documentRef });

  assert.equal(presentation.kind, "dom");
  assert.equal(presentation.isFullscreen, false);
  await presentation.toggle();
  assert.equal(presentation.isFullscreen, true);
  await presentation.toggle();
  assert.equal(presentation.isFullscreen, false);
});

test("a native bridge wins over the DOM API", async () => {
  const documentRef = fakeDocument();
  const bridge = fakeBridge();
  const presentation = createPresentation({ element: fakeElement(documentRef), document: documentRef, bridge });

  assert.equal(presentation.kind, "native", "a desktop wrapper drives the real window");
  await presentation.enter();
  assert.equal(bridge.value, true);
  assert.equal(documentRef.fullscreenElement, null, "the DOM API was not used");
  assert.equal(presentation.isFullscreen, true);
});

test("an external full-screen change is observed", () => {
  const documentRef = fakeDocument();
  const presentation = createPresentation({ element: fakeElement(documentRef), document: documentRef });
  const seen = [];
  presentation.subscribe((value) => seen.push(value));

  documentRef.fullscreenElement = {};      // the player pressed F11
  documentRef.emit("fullscreenchange");
  assert.deepEqual(seen, [false, true]);
});

test("a refused request resolves false rather than throwing", async () => {
  const documentRef = fakeDocument();
  const element = { requestFullscreen: () => Promise.reject(new Error("denied")) };
  const presentation = createPresentation({ element, document: documentRef });
  assert.equal(await presentation.enter(), false);
  assert.equal(presentation.isFullscreen, false);
});

test("with no support at all, toggling is a safe no-op", async () => {
  const documentRef = fakeDocument();
  documentRef.fullscreenEnabled = false;
  const presentation = createPresentation({ element: {}, document: documentRef });
  assert.equal(presentation.supported, false);
  assert.equal(await presentation.toggle(), false);
});

test("windowed bounds are remembered and restored around full screen", async () => {
  const bridge = fakeBridge();
  const stored = new Map();
  const settings = {
    field: () => ({ type: "string" }),
    get: (name) => stored.get(name),
    set: (name, value) => stored.set(name, value),
  };
  const presentation = createPresentation({ document: fakeDocument(), bridge, settings });

  bridge.bounds = { width: 1280, height: 720 };
  await presentation.enter();
  assert.equal(stored.get("windowBounds"), "1280x720", "the windowed size was captured");

  bridge.bounds = { width: 3840, height: 2160 };   // now full screen
  await presentation.exit();
  assert.deepEqual(bridge.bounds, { width: 1280, height: 720 }, "restored on the way out");
});

test("bindButton keeps a button's label and aria-pressed in step", async () => {
  const documentRef = fakeDocument();
  const presentation = createPresentation({ element: fakeElement(documentRef), document: documentRef });
  const attributes = {};
  const button = {
    textContent: "",
    setAttribute: (name, value) => { attributes[name] = value; },
    addEventListener() {},
    removeEventListener() {},
  };
  presentation.bindButton(button, { enterLabel: "Full screen", exitLabel: "Windowed" });
  assert.equal(button.textContent, "Full screen");
  assert.equal(attributes["aria-pressed"], "false");

  await presentation.enter();
  assert.equal(button.textContent, "Windowed");
  assert.equal(attributes["aria-pressed"], "true");
});

test("lifecycle pauses on hide and resumes on show", () => {
  const documentRef = fakeDocument();
  const windowRef = fakeEventTarget();
  const events = [];
  createLifecycle({
    document: documentRef,
    window: windowRef,
    onPause: () => events.push("pause"),
    onResume: () => events.push("resume"),
  });

  documentRef.visibilityState = "hidden";
  documentRef.emit("visibilitychange");
  documentRef.visibilityState = "visible";
  documentRef.emit("visibilitychange");
  assert.deepEqual(events, ["pause", "resume"]);
});

test("a pause the player asked for survives a tab switch", () => {
  const documentRef = fakeDocument();
  const windowRef = fakeEventTarget();
  const lifecycle = createLifecycle({ document: documentRef, window: windowRef });

  lifecycle.pause();
  documentRef.visibilityState = "hidden";
  documentRef.emit("visibilitychange");
  documentRef.visibilityState = "visible";
  documentRef.emit("visibilitychange");
  assert.equal(lifecycle.paused, true, "coming back must not un-pause a deliberate pause");
});

test("losing focus releases held inputs even when it does not pause", () => {
  const windowRef = fakeEventTarget();
  let released = 0;
  createLifecycle({
    document: fakeDocument(),
    window: windowRef,
    input: { releaseAll: () => { released += 1; } },
  });
  windowRef.emit("blur");
  assert.equal(released, 1);
});

test("lifecycle drives the loop's paused state", () => {
  const documentRef = fakeDocument();
  const loop = { paused: false, setPaused(value) { this.paused = value; } };
  const lifecycle = createLifecycle({ document: documentRef, window: fakeEventTarget(), loop });
  lifecycle.pause();
  assert.equal(loop.paused, true);
  lifecycle.resume();
  assert.equal(loop.paused, false);
});
