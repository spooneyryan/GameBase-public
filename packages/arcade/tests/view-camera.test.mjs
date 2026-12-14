// The view camera, its pointer gestures, and the chunked layer drawn through it.
//
// All arithmetic and bookkeeping, so all of it is checkable in Node with a
// recording context and a fake element. What these cannot see is whether it
// feels right in a hand, which is what the two games it came out of are for.

import test from "node:test";
import assert from "node:assert/strict";

import { createViewCamera, createChunkedLayer } from "../render/index.js";
import { attachCameraGestures } from "../platform/index.js";
import { fakeEventTarget } from "./helpers.mjs";

const near = (actual, expected, epsilon = 1e-6, message = "") =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} expected ${expected}, got ${actual}`);

/** Run the camera for `seconds` of 60 Hz frames. */
function run(camera, seconds, target) {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) camera.update(1 / 60, target);
}

// ── where the view is ───────────────────────────────────────────────────────

test("at zoom 1 over a world the size of the view, the view is the world", () => {
  const camera = createViewCamera({ viewWidth: 1600, viewHeight: 900, worldWidth: 1600, worldHeight: 900 });
  assert.equal(camera.zoom, 1);
  assert.deepEqual([camera.left, camera.top, camera.right, camera.bottom], [0, 0, 1600, 900]);
  camera.panBy(300, 200);
  run(camera, 1, { x: 1500, y: 800 });
  assert.deepEqual([camera.left, camera.top], [0, 0], "nowhere to go: pinned to the world");
});

test("a world smaller than the view is centred in it", () => {
  const camera = createViewCamera({ viewWidth: 800, viewHeight: 600, worldWidth: 400, worldHeight: 2000 });
  camera.snapTo(0, 0);
  assert.equal(camera.centreX, 200, "narrower than the view: centred across");
  assert.equal(camera.centreY, 300, "taller than the view: kept inside down");
});

test("toWorld and toView are inverses, and agree with apply", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 4000, worldHeight: 3000, zoom: 2.5 });
  camera.snapTo(1234, 987);
  const world = camera.toWorld(100, 50);
  const back = camera.toView(world.x, world.y);
  near(back.x, 100);
  near(back.y, 50);
  // apply: scale then translate, as a canvas composes them.
  const ops = [];
  camera.apply({ scale: (x, y) => ops.push(["scale", x, y]), translate: (x, y) => ops.push(["translate", x, y]) });
  const [[, sx], [, tx, ty]] = ops;
  near((world.x + tx) * sx, 100);
  near((world.y + ty) * sx, 50);
});

test("apply puts the view's edges on whole device pixels", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 4000, worldHeight: 3000, zoom: 1.5 });
  camera.snapTo(1000.37, 800.81);
  const ops = [];
  camera.apply({ scale: () => {}, translate: (x, y) => ops.push([x, y]) }, 2);
  const [tx, ty] = ops[0];
  const px = 2 * 1.5;
  near(Math.round(-tx * px), -tx * px, 1e-9, "left on a device pixel");
  near(Math.round(-ty * px), -ty * px, 1e-9, "top on a device pixel");
});

// ── following ───────────────────────────────────────────────────────────────

test("follow eases toward the target and ignores it inside the dead zone", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 10_000, worldHeight: 10_000 });
  camera.snapTo(5000, 5000);
  // A dead zone of 0.5 is 100 units each side across: a target 60 away is ignored.
  run(camera, 2, { x: 5060, y: 5000, deadZone: 0.5 });
  assert.equal(camera.centreX, 5000);
  // 300 away: the view moves only far enough to bring it to the zone's edge.
  run(camera, 5, { x: 5300, y: 5000, deadZone: 0.5 });
  near(camera.centreX, 5200, 0.5);
  // Without a dead zone it centres, easing rather than jumping.
  camera.update(1 / 60, { x: 6000, y: 5000, rate: 5 });
  assert.ok(camera.centreX > 5200 && camera.centreX < 5300, `eased: ${camera.centreX}`);
  run(camera, 5, { x: 6000, y: 5000, rate: 5 });
  near(camera.centreX, 6000, 0.5);
});

test("a hand on the view pauses following, and following resumes after the pause", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 10_000, worldHeight: 10_000, followPause: 3 });
  camera.snapTo(5000, 5000);
  const target = { x: 5000, y: 5000, rate: Infinity };
  camera.hold(true);
  camera.panBy(-200, 0);   // the world moves right with the pointer: the view looks right of it
  run(camera, 1, target);
  assert.equal(camera.centreX, 5200, "held: not following");
  camera.hold(false);
  run(camera, 2.9, target);
  assert.equal(camera.centreX, 5200, "inside the pause: not yet");
  assert.equal(camera.following, false);
  run(camera, 0.2, target);
  assert.equal(camera.centreX, 5000, "after it: back on the target");
  // reset() follows again at once.
  camera.panBy(100, 0);
  camera.reset();
  camera.update(1 / 60, target);
  assert.equal(camera.centreX, 5000);
});

// ── zoom ────────────────────────────────────────────────────────────────────

test("zoom about a point eases in log space and holds the world under the point", () => {
  const camera = createViewCamera({ viewWidth: 1600, viewHeight: 900, worldWidth: 1600, worldHeight: 900, maxZoom: 4 });
  const under = camera.toWorld(1200, 300);
  camera.zoomBy(2, 1200, 300);
  camera.update(1 / 60);
  assert.ok(camera.zoom > 1 && camera.zoom < 2, `easing: ${camera.zoom}`);
  for (let i = 0; i < 30; i += 1) {
    const now = camera.toWorld(1200, 300);
    near(now.x, under.x, 1e-6, "held x");
    near(now.y, under.y, 1e-6, "held y");
    camera.update(1 / 60);
  }
  assert.equal(camera.zoom, 2, "arrives exactly");
  // Doubling then halving takes the same time each way: log space.
  const steps = (from, to) => {
    const c = createViewCamera({ viewWidth: 100, viewHeight: 100, minZoom: 0.25, maxZoom: 8, zoom: from });
    c.zoomTo(to);
    let n = 0;
    while (c.zoom !== to && n < 1000) { c.update(1 / 60); n += 1; }
    return n;
  };
  assert.equal(steps(1, 2), steps(2, 1));
});

test("zoom is held between minZoom and maxZoom, and a pointer zoom pauses following", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, minZoom: 0.5, maxZoom: 3, zoomRate: Infinity });
  camera.zoomBy(100);
  assert.equal(camera.zoom, 3);
  camera.zoomTo(0.01);
  assert.equal(camera.zoom, 0.5);
  camera.zoomTo(Number.NaN);
  assert.equal(camera.zoom, 0.5);
  assert.equal(camera.following, true, "a zoom about the centre is not a pan");
  camera.zoomBy(2, 10, 10);
  assert.equal(camera.following, false, "a zoom about the pointer is");
});

test("a pinch zooms at once and carries the world from one point to another", () => {
  const camera = createViewCamera({ viewWidth: 800, viewHeight: 600, worldWidth: 8000, worldHeight: 6000 });
  camera.snapTo(4000, 3000);
  const grabbed = camera.toWorld(300, 200);
  camera.pinch(300, 200, 350, 260, 1.5);
  assert.equal(camera.zoom, 1.5);
  const now = camera.toWorld(350, 260);
  near(now.x, grabbed.x);
  near(now.y, grabbed.y);
});

test("a pan during a zoom ease drags the held point with the pointer", () => {
  const camera = createViewCamera({ viewWidth: 800, viewHeight: 600, worldWidth: 8000, worldHeight: 6000 });
  camera.snapTo(4000, 3000);
  const grabbed = camera.toWorld(200, 200);
  camera.zoomBy(2, 200, 200);
  camera.update(1 / 60);
  camera.panBy(40, 30);
  for (let i = 0; i < 60; i += 1) camera.update(1 / 60);
  const now = camera.toWorld(240, 230);
  near(now.x, grabbed.x, 1e-6);
  near(now.y, grabbed.y, 1e-6);
});

test("shake jolts the visible rectangle and dies away; toView leaves it out", () => {
  let flip = 1;
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 4000, worldHeight: 3000, shakeDecay: 40, random: () => (flip = 1 - flip) });
  camera.snapTo(2000, 1500);
  camera.kick(20);
  camera.kick(5);
  assert.equal(camera.shake, 20, "the bigger shake wins");
  camera.update(0.1);
  assert.equal(camera.shake, 16);
  assert.notEqual(camera.left, 1800);
  const point = camera.toView(2000, 1500);
  assert.deepEqual([point.x, point.y], [200, 150]);
  camera.update(1);
  assert.equal(camera.shake, 0);
  assert.equal(camera.left, 1800);
});

test("setView and setWorld keep the view inside the new edges", () => {
  const camera = createViewCamera({ viewWidth: 400, viewHeight: 300, worldWidth: 4000, worldHeight: 3000 });
  camera.snapTo(3900, 2900);
  assert.equal(camera.right, 4000);
  camera.setWorld(1000, 1000);
  assert.equal(camera.right, 1000);
  assert.equal(camera.bottom, 1000);
  camera.setView(200, 300);
  assert.equal(camera.viewWidth, 200);
  assert.deepEqual([camera.left, camera.right], [700, 900], "the centre stays");
  camera.setView(2000, 300);
  assert.equal(camera.centreX, 500, "a view wider than the world centres it");
});

test("bad sizes are refused up front", () => {
  assert.throws(() => createViewCamera({ viewWidth: 0, viewHeight: 10 }), /positive viewWidth/);
  assert.throws(() => createViewCamera({ viewWidth: 10, viewHeight: 10, minZoom: 2, maxZoom: 1 }), /minZoom/);
});

// ── gestures ────────────────────────────────────────────────────────────────

/** An element 400 x 300 CSS pixels at (100, 50), with events to fire at it. */
function fakeElement() {
  const element = fakeEventTarget();
  element.captured = [];
  element.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 300 });
  element.setPointerCapture = (id) => element.captured.push(id);
  return element;
}
const pointer = (type, extra) => ({ pointerType: type, pointerId: 1, button: 0, clientX: 0, clientY: 0, target: null, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra });

test("the wheel zooms about the pointer, in view units", () => {
  const element = fakeElement();
  const calls = [];
  const camera = { viewWidth: 800, viewHeight: 600, zoomBy: (...a) => calls.push(a), pinch() {}, panBy() {}, hold() {} };
  attachCameraGestures(element, camera);
  const wheel = { deltaY: -100, deltaMode: 0, clientX: 300, clientY: 200, ctrlKey: false, target: null, preventDefault() { this.prevented = true; } };
  element.emit("wheel", wheel);
  assert.ok(wheel.prevented);
  const [[factor, x, y]] = calls;
  near(factor, Math.exp(0.25));
  assert.deepEqual([x, y], [400, 300], "client (300, 200) is the middle of an 800 x 600 view drawn 400 x 300");
});

test("a drag pans past the slop and eats the click after it; a short press stays a click", () => {
  const element = fakeElement();
  const pans = [];
  const holds = [];
  const camera = { viewWidth: 800, viewHeight: 600, zoomBy() {}, pinch() {}, panBy: (dx, dy) => pans.push([dx, dy]), hold: (h) => holds.push(h) };
  let clock = 0;
  const detach = attachCameraGestures(element, camera, { now: () => clock });

  element.emit("pointerdown", pointer("mouse", { clientX: 200, clientY: 200 }));
  element.emit("pointermove", pointer("mouse", { clientX: 202, clientY: 201 }));
  element.emit("pointerup", pointer("mouse", { clientX: 202, clientY: 201 }));
  assert.deepEqual(pans, [], "inside the slop: not a drag");
  const click = pointer("mouse");
  element.emit("click", click);
  assert.equal(click.prevented, undefined, "and the click is the player's");

  element.emit("pointerdown", pointer("mouse", { clientX: 200, clientY: 200 }));
  element.emit("pointermove", pointer("mouse", { clientX: 210, clientY: 200 }));
  element.emit("pointermove", pointer("mouse", { clientX: 220, clientY: 205 }));
  element.emit("pointerup", pointer("mouse", { clientX: 220, clientY: 205 }));
  assert.deepEqual(pans, [[20, 0], [20, 10]], "two view units per CSS pixel");
  assert.deepEqual(holds, [true, false]);
  assert.deepEqual(element.captured, [1]);
  const after = pointer("mouse");
  element.emit("click", after);
  assert.equal(after.prevented, true, "the click that ends a drag belongs to it");

  detach();
  assert.equal(element.listenerCount("pointerdown"), 0);
  assert.equal(element.listenerCount("wheel"), 0);
});

test("two fingers pinch about their middle; buttons and fields are left alone", () => {
  const element = fakeElement();
  const pinches = [];
  const camera = { viewWidth: 400, viewHeight: 300, zoomBy() { assert.fail("no wheel"); }, pinch: (...a) => pinches.push(a), panBy() {}, hold() {} };
  attachCameraGestures(element, camera);
  element.emit("pointerdown", pointer("touch", { pointerId: 1, clientX: 200, clientY: 150 }));
  element.emit("pointerdown", pointer("touch", { pointerId: 2, clientX: 300, clientY: 150 }));
  element.emit("pointermove", pointer("touch", { pointerId: 2, clientX: 400, clientY: 150 }));
  const [[fx, fy, tx, ty, factor]] = pinches;
  assert.deepEqual([fx, fy, tx, ty], [150, 100, 200, 100]);
  assert.equal(factor, 2);

  const button = { closest: (selector) => (selector.includes("button") ? {} : null) };
  element.emit("wheel", { deltaY: 100, deltaMode: 0, clientX: 0, clientY: 0, target: button, preventDefault() { assert.fail("left alone"); } });
});

// ── the chunked layer ───────────────────────────────────────────────────────

function chunkCanvas(width, height) {
  const context = {
    transform: null,
    setTransform(...a) { this.transform = a; },
    clearRect() {},
  };
  return { width, height, getContext: () => context };
}

test("chunks are painted once, in world coordinates, as the view reaches them", () => {
  const painted = [];
  const layer = createChunkedLayer({
    width: 1000,
    height: 600,
    chunkSize: 256,
    paintChunk: (ctx, x, y, size) => painted.push([x, y, size, ...ctx.transform.slice(4)]),
    createCanvas: chunkCanvas,
  });
  assert.deepEqual([layer.cols, layer.rows], [4, 3]);
  const blits = [];
  const ctx = { drawImage: (...a) => blits.push(a) };
  assert.equal(layer.draw(ctx, 300, 100, 600, 300), 4);
  assert.deepEqual(painted.map(([x, y]) => [x, y]), [[256, 0], [512, 0], [256, 256], [512, 256]]);
  assert.deepEqual(painted[0].slice(2), [256, -256, -0], "translated so world (256, 0) is the chunk's origin");
  assert.deepEqual(blits[0].slice(5), [256, 0, 256, 256]);
  assert.equal(layer.draw(ctx, 300, 100, 600, 300), 0, "kept: nothing to paint again");
  assert.equal(layer.repaints, 4);
  // Off the world's edge there is nothing to paint.
  assert.equal(layer.draw(ctx, -500, -500, -1, -1), 0);
});

test("under a scale-and-shift transform, chunk edges land on whole device pixels and neighbours meet", () => {
  const layer = createChunkedLayer({ width: 1000, height: 600, chunkSize: 256, paintChunk() {}, createCanvas: chunkCanvas });
  const blits = [];
  const transforms = [];
  // A zoom and an offset that put every chunk edge part-way through a pixel.
  const m = { a: 1.37, b: 0, c: 0, d: 1.37, e: 10.3, f: -4.6 };
  const ctx = {
    drawImage: (...a) => blits.push(a.slice(5)),
    getTransform: () => m,
    save() {},
    restore() {},
    setTransform: (...a) => transforms.push(a),
  };
  layer.draw(ctx, 0, 0, 1000, 600);
  assert.deepEqual(transforms[0], [1, 0, 0, 1, 0, 0], "blits go in device pixels");
  for (const [x, y, w, h] of blits) {
    assert.ok([x, y, w, h].every(Number.isInteger), `whole pixels: ${[x, y, w, h]}`);
  }
  // Row 0: each chunk starts where the one before it ends, no gap and no overlap.
  for (let i = 1; i < 4; i += 1) assert.equal(blits[i][0], blits[i - 1][0] + blits[i - 1][2]);
  // Column 0: the same down the rows.
  assert.equal(blits[4][1], blits[0][1] + blits[0][3]);
  assert.equal(blits[0][0], Math.round(10.3), "the first edge is the world's origin, rounded");
});

test("a rotated transform is drawn in world units, as before", () => {
  const layer = createChunkedLayer({ width: 512, height: 256, chunkSize: 256, paintChunk() {}, createCanvas: chunkCanvas });
  const blits = [];
  const ctx = { drawImage: (...a) => blits.push(a.slice(5)), getTransform: () => ({ a: 0.9, b: 0.4, c: -0.4, d: 0.9, e: 0, f: 0 }) };
  layer.draw(ctx, 0, 0, 512, 256);
  assert.deepEqual(blits, [[0, 0, 256, 256], [256, 0, 256, 256]]);
});

test("a zoomed-out view is painted over a few frames, within the budget, with a placeholder meanwhile", () => {
  const stand = [];
  const layer = createChunkedLayer({
    width: 2048,
    height: 2048,
    chunkSize: 256,
    paintChunk() {},
    placeholder: (ctx, x, y) => stand.push([x, y]),
    createCanvas: chunkCanvas,
  });
  const ctx = { drawImage() {} };
  const budget = { paints: 3 };
  assert.equal(layer.draw(ctx, 0, 0, 2047, 2047, budget), 3);
  assert.equal(budget.paints, 0, "the budget is spent, so a second view this frame paints nothing");
  assert.equal(stand.length, 64 - 3);
  assert.equal(layer.draw(ctx, 0, 0, 2047, 2047, budget), 0);
  let frames = 1;
  while (layer.size < 64 && frames < 100) { layer.draw(ctx, 0, 0, 2047, 2047, 8); frames += 1; }
  assert.equal(frames, 9, "64 chunks at 8 a frame, after the first frame's 3");
});

test("past maxChunks the least recently drawn go first, and their canvases are reused", () => {
  let made = 0;
  const layer = createChunkedLayer({
    width: 1024,
    height: 256,
    chunkSize: 256,
    maxChunks: 2,
    paintChunk() {},
    createCanvas: (w, h) => { made += 1; return chunkCanvas(w, h); },
  });
  const ctx = { drawImage() {} };
  layer.draw(ctx, 0, 0, 10, 10);       // chunk 0
  layer.draw(ctx, 256, 0, 260, 10);    // chunk 1
  layer.draw(ctx, 0, 0, 10, 10);       // chunk 0 again: now the most recent
  layer.draw(ctx, 512, 0, 520, 10);    // chunk 2: chunk 1 goes
  assert.equal(layer.size, 2);
  assert.equal(layer.draw(ctx, 0, 0, 10, 10), 0, "chunk 0 was kept");
  assert.equal(layer.draw(ctx, 256, 0, 260, 10), 1, "chunk 1 was let go");
  assert.equal(made, 3, "a canvas let go is the next one painted");
});

test("invalidate lets go of a region or everything; warm paints with no budget; resolution scales the backing", () => {
  const sizes = [];
  const layer = createChunkedLayer({
    width: 1024,
    height: 1024,
    chunkSize: 256,
    resolution: 2,
    paintChunk() {},
    createCanvas: (w, h) => { sizes.push([w, h]); return chunkCanvas(w, h); },
  });
  layer.warm(0, 0, 1023, 1023);
  assert.equal(layer.size, 16);
  assert.deepEqual(sizes[0], [512, 512]);
  layer.invalidate(300, 300, 300, 300);
  assert.equal(layer.size, 15);
  layer.invalidate();
  assert.equal(layer.size, 0);
  assert.equal(sizes.length, 16, "the warm canvases are reused, not remade");
  layer.warm(0, 0, 1023, 1023);
  assert.equal(sizes.length, 16);
});
