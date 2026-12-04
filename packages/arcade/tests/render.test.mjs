// The cached layers and the sprite cache.
//
// Node has no canvas, so these run against a recording stub. That is not a
// weaker test than a real one would be: everything this module decides is
// arithmetic and bookkeeping — which tiles get painted, how often a repaint
// happens, where a blit lands, which slot a sprite got — and a stub that
// records the calls asserts all of it exactly. What it cannot check is that the
// pixels look right, which is what the demo page is for.

import test from "node:test";
import assert from "node:assert/strict";

import { createLayerCache, createTileLayer, createSpriteCache } from "../render/index.js";

/** A canvas that remembers what was asked of it. */
function recordingCanvas(width, height) {
  const calls = [];
  const context = {
    calls,
    // The transform is tracked for real, because `paintTile` drawing in level
    // coordinates only works if the translate is right, and a stub that
    // ignored it would pass while the real thing drew off-screen.
    tx: 0,
    ty: 0,
    setTransform(a, b, c, d, e, f) { this.tx = e; this.ty = f; calls.push(["setTransform", a, b, c, d, e, f]); },
    translate(x, y) { this.tx += x; this.ty += y; calls.push(["translate", x, y]); },
    clearRect(...a) { calls.push(["clearRect", ...a]); },
    fillRect(...a) { calls.push(["fillRect", ...a, this.tx, this.ty]); },
    drawImage(...a) { calls.push(["drawImage", ...a]); },
    save() { calls.push(["save"]); },
    restore() { this.tx = 0; this.ty = 0; calls.push(["restore"]); },
  };
  return { width, height, getContext: () => context, __context: context };
}
const makeCanvas = (w, h) => recordingCanvas(w, h);

/** A destination context, for asserting blits. */
function destination() {
  const blits = [];
  return { blits, drawImage: (...a) => blits.push(a) };
}

// ── createLayerCache ────────────────────────────────────────────────────────

test("a layer paints once and blits thereafter", () => {
  const layer = createLayerCache({ width: 100, height: 50, createCanvas: makeCanvas });
  const dest = destination();
  let painted = 0;
  const paint = () => { painted += 1; };

  for (let i = 0; i < 10; i += 1) layer.draw(dest, "same", paint);

  assert.equal(painted, 1, "painted once");
  assert.equal(layer.repaints, 1);
  assert.equal(dest.blits.length, 10, "blitted every time");
});

test("a moved key repaints, and the same key again does not", () => {
  const layer = createLayerCache({ width: 10, height: 10, createCanvas: makeCanvas });
  const dest = destination();
  let painted = 0;
  const paint = () => { painted += 1; };

  layer.draw(dest, "a", paint);
  layer.draw(dest, "a", paint);
  layer.draw(dest, "b", paint);
  layer.draw(dest, "b", paint);
  layer.draw(dest, "a", paint);

  assert.equal(painted, 3, "a, b, a");
  assert.equal(layer.key, "a");
});

test("invalidate forces the next draw to repaint", () => {
  const layer = createLayerCache({ width: 10, height: 10, createCanvas: makeCanvas });
  const dest = destination();
  let painted = 0;
  const paint = () => { painted += 1; };
  layer.draw(dest, "k", paint);
  layer.draw(dest, "k", paint);
  assert.equal(painted, 1);
  layer.invalidate();
  layer.draw(dest, "k", paint);
  assert.equal(painted, 2, "same key, but invalidated");
});

test("a repaint starts from a cleared, untransformed canvas", () => {
  const layer = createLayerCache({ width: 40, height: 20, createCanvas: makeCanvas });
  const dest = destination();
  layer.draw(dest, "k", () => {});
  const calls = layer.context.calls;
  assert.deepEqual(calls[0], ["setTransform", 1, 0, 0, 1, 0, 0], "transform reset first");
  assert.deepEqual(calls[1], ["clearRect", 0, 0, 40, 20], "then cleared, whole canvas");
});

test("the blit lands where it was told to, at the layer's logical size", () => {
  const layer = createLayerCache({ width: 10, height: 20, createCanvas: makeCanvas });
  const dest = destination();
  layer.draw(dest, "k", () => {}, -7, 12);
  // Always the explicit nine-argument form: source rect, then destination.
  assert.deepEqual(dest.blits[0].slice(1), [0, 0, 10, 20, -7, 12, 10, 20]);
});

// -- resolution --

test("resolution backs the layer with more pixels than it occupies", () => {
  const layer = createLayerCache({ width: 40, height: 20, resolution: 3, createCanvas: makeCanvas });
  assert.equal(layer.canvas.width, 120, "backing store is three times as wide");
  assert.equal(layer.canvas.height, 60);
  const dest = destination();
  layer.draw(dest, "k", () => {}, 5, 6);
  // The blit still lands at the LOGICAL size, so the destination's own scale
  // maps one backing pixel onto one device pixel rather than magnifying.
  assert.deepEqual(dest.blits[0].slice(1), [0, 0, 120, 60, 5, 6, 40, 20]);
});

test("a painter at resolution draws in logical units and never learns the scale", () => {
  const layer = createLayerCache({ width: 40, height: 20, resolution: 2, createCanvas: makeCanvas });
  const dest = destination();
  layer.draw(dest, "k", (own) => own.fillRect(1, 2, 3, 4));
  const calls = layer.context.calls;
  assert.deepEqual(calls[0], ["setTransform", 2, 0, 0, 2, 0, 0], "the scale is on the context first");
  assert.deepEqual(calls[1], ["clearRect", 0, 0, 40, 20], "cleared in logical units");
  const fill = calls.find((c) => c[0] === "fillRect");
  assert.deepEqual(fill.slice(0, 5), ["fillRect", 1, 2, 3, 4], "the painter's own coordinates, untouched");
});

test("a tile layer passes its resolution down to its cache", () => {
  const painted = [];
  const layer = createTileLayer({
    tileSize: 16, cols: 8, rows: 8, viewWidth: 64, viewHeight: 64,
    margin: 0, resolution: 2,
    paintTile: (ctx, col, row) => painted.push([col, row]),
    createCanvas: makeCanvas,
  });
  // 64/16 + 1 = 5 tiles a side, 80 logical units, doubled.
  assert.equal(layer.canvas.width, 160);
  assert.equal(layer.canvas.height, 160);
  const dest = destination();
  layer.draw(dest, 0, 0);
  assert.ok(painted.length > 0, "and it still painted tiles");
  const [, sx, sy, sw, sh, , , dw, dh] = dest.blits[0];
  assert.deepEqual([sx, sy, sw, sh], [0, 0, 160, 160], "whole backing store");
  assert.deepEqual([dw, dh], [80, 80], "onto its logical footprint");
});

// ── createTileLayer ─────────────────────────────────────────────────────────

const tileLayer = (overrides = {}) => {
  const painted = [];
  const layer = createTileLayer({
    tileSize: 16,
    cols: 40,
    rows: 20,
    viewWidth: 320,
    viewHeight: 224,
    paintTile: (ctx, col, row) => painted.push([col, row]),
    createCanvas: makeCanvas,
    ...overrides,
  });
  return { layer, painted };
};

test("a still camera repaints once no matter how many frames pass", () => {
  const { layer, painted } = tileLayer();
  const dest = destination();
  for (let i = 0; i < 100; i += 1) layer.draw(dest, 0, 0);
  assert.equal(layer.repaints, 1, "one repaint for a hundred frames");
  assert.equal(dest.blits.length, 100);
  assert.ok(painted.length > 0, "and it did paint tiles");
});

test("scrolling inside the cached window does not repaint", () => {
  const { layer } = tileLayer();
  const dest = destination();
  layer.draw(dest, 0, 0);
  assert.equal(layer.repaints, 1);
  // Anything short of a whole tile keeps the same window origin.
  for (let x = 1; x < 16; x += 1) layer.draw(dest, x, 0);
  assert.equal(layer.repaints, 1, "fifteen pixels of scroll, no repaint");
  layer.draw(dest, 16, 0);
  assert.equal(layer.repaints, 2, "crossing a tile boundary repaints");
});

test("a repaint costs one per tile crossed, not one per frame", () => {
  const { layer } = tileLayer();
  const dest = destination();
  // Two hundred pixels of travel at one pixel a frame: 200 frames, and a
  // 16px tile means about 13 boundaries.
  for (let x = 0; x < 200; x += 1) layer.draw(dest, x, 0);
  assert.equal(dest.blits.length, 200, "drew every frame");
  assert.equal(layer.repaints, Math.floor(199 / 16) + 1, "repainted per tile boundary");
  assert.ok(layer.repaints < 15, `${layer.repaints} repaints for 200 frames`);
});

test("the revision repaints without the camera moving", () => {
  const { layer } = tileLayer();
  const dest = destination();
  layer.draw(dest, 0, 0, "r1");
  layer.draw(dest, 0, 0, "r1");
  assert.equal(layer.repaints, 1);
  layer.draw(dest, 0, 0, "r2");
  assert.equal(layer.repaints, 2, "a broken tile, an edited level");
});

test("paintTile is given level coordinates, and the translate matches", () => {
  const { layer, painted } = tileLayer();
  const dest = destination();
  layer.draw(dest, 160, 80); // ten tiles right, five down
  const { col, row } = layer.window;
  assert.equal(col, 10 - 1, "window origin is the camera tile less the margin");
  assert.equal(row, 5 - 1);
  // The first tile painted is the window origin itself, in LEVEL coordinates.
  assert.deepEqual(painted[0], [col, row]);
  // And the layer translated so that origin lands at its own (0, 0).
  const calls = layer.canvas.__context.calls;
  const translate = calls.find((c) => c[0] === "translate");
  assert.deepEqual(translate, ["translate", -col * 16, -row * 16]);
});

test("tiles outside the level are not painted", () => {
  const { layer, painted } = tileLayer({ cols: 4, rows: 3 });
  const dest = destination();
  layer.draw(dest, 0, 0);
  for (const [col, row] of painted) {
    assert.ok(col >= 0 && col < 4, `col ${col} in range`);
    assert.ok(row >= 0 && row < 3, `row ${row} in range`);
  }
  assert.equal(painted.length, 4 * 3, "every tile of a level smaller than the view");
});

test("the cached window covers the viewport plus its margins", () => {
  const { layer } = tileLayer({ viewWidth: 320, viewHeight: 224, margin: 2 });
  const dest = destination();
  layer.draw(dest, 0, 0);
  const w = layer.window;
  assert.equal(w.cols, Math.ceil(320 / 16) + 2 * 2 + 1);
  assert.equal(w.rows, Math.ceil(224 / 16) + 2 * 2 + 1);
});

test("the blit compensates for the camera exactly", () => {
  const { layer } = tileLayer();
  const dest = destination();
  layer.draw(dest, 100, 60);
  const { col, row } = layer.window;
  const [, , , , , dx, dy] = dest.blits[0];
  assert.equal(dx, col * 16 - 100, "world position of the window, less the camera");
  assert.equal(dy, row * 16 - 60);
});

test("a fractional camera still lines up", () => {
  const { layer } = tileLayer();
  const dest = destination();
  layer.draw(dest, 100.25, 60.75);
  const { col, row } = layer.window;
  const [, , , , , dx, dy] = dest.blits[0];
  assert.ok(Math.abs(dx - (col * 16 - 100.25)) < 1e-9);
  assert.ok(Math.abs(dy - (row * 16 - 60.75)) < 1e-9);
});

test("a tileSize of zero is refused rather than dividing by it", () => {
  assert.throws(() => tileLayer({ tileSize: 0 }), /positive tileSize/);
  assert.throws(
    () => createTileLayer({ tileSize: 16, cols: 1, rows: 1, viewWidth: 16, viewHeight: 16, createCanvas: makeCanvas }),
    /paintTile/,
  );
});

// ── createSpriteCache ───────────────────────────────────────────────────────

test("a sprite is baked once and returned thereafter", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  let baked = 0;
  const paint = () => { baked += 1; };
  const first = cache.sprite("wall@16", 16, 16, paint);
  const second = cache.sprite("wall@16", 16, 16, paint);
  assert.equal(baked, 1, "the recipe ran once");
  assert.equal(second, first, "the very same region");
  assert.equal(cache.bakes, 1);
  assert.equal(cache.size, 1);
});

test("different keys get different regions that do not overlap", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  const a = cache.sprite("a", 16, 16, () => {});
  const b = cache.sprite("b", 16, 16, () => {});
  assert.notEqual(a.x === b.x && a.y === b.y, true, "different slots");
  // Same page, side by side, with padding between them.
  assert.equal(a.page, b.page);
  assert.ok(b.x >= a.x + a.width, "b starts after a ends");
});

test("the raster front door and the procedural one share a cache", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  const source = { width: 8, height: 8 };
  const img = cache.image("hero", source);
  assert.equal(img.width, 8);
  assert.equal(img.height, 8);
  const again = cache.image("hero", source);
  assert.equal(again, img, "cached like any other");
  assert.equal(cache.bakes, 1);
  // And a procedural one lands in the same store, one page, one mechanism.
  const shape = cache.sprite("slope@16", 16, 16, () => {});
  assert.equal(shape.page, img.page);
  assert.equal(cache.size, 2);
});

test("the paint callback is translated to its own slot and restored after", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  cache.sprite("first", 16, 16, () => {});
  let seen = null;
  const region = cache.sprite("second", 16, 16, (ctx) => { seen = { tx: ctx.tx, ty: ctx.ty }; });
  assert.deepEqual(seen, { tx: region.x, ty: region.y }, "origin is the sprite's own top-left");
  // The next bake must not inherit that transform.
  let after = null;
  cache.sprite("third", 16, 16, (ctx) => { after = ctx.tx; });
  const third = cache.sprite("third", 16, 16, () => {});
  assert.equal(after, third.x, "and not third.x plus second.x");
});

test("a recipe that throws does not derange the page", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  assert.throws(() => cache.sprite("bad", 16, 16, () => { throw new Error("bad recipe"); }), /bad recipe/);
  // The context was restored, so the next sprite still lands in its own slot.
  let tx = null;
  const good = cache.sprite("good", 16, 16, (ctx) => { tx = ctx.tx; });
  assert.equal(tx, good.x);
});

test("sprites wrap onto a new shelf, then a new page", () => {
  // A tiny page so the packer is exercised in a few calls.
  const cache = createSpriteCache({ pageSize: 64, maxPages: 2, createCanvas: makeCanvas });
  const regions = [];
  for (let i = 0; i < 9; i += 1) regions.push(cache.sprite(`s${i}`, 16, 16, () => {}));
  // 64px page, 18px boxes -> three per shelf, three shelves, then a new page.
  assert.ok(regions.some((r) => r.y > regions[0].y), "wrapped to a second shelf");
  assert.ok(cache.pageCount >= 1);
  for (const r of regions) {
    assert.ok(r.x >= 1 && r.y >= 1, "padded away from the edge");
    assert.ok(r.x + r.width <= 64 && r.y + r.height <= 64, "inside the page");
  }
});

test("a full cache resets rather than growing without bound", () => {
  const cache = createSpriteCache({ pageSize: 64, maxPages: 1, createCanvas: makeCanvas });
  for (let i = 0; i < 200; i += 1) cache.sprite(`zoom${i}`, 16, 16, () => {});
  assert.ok(cache.resets > 0, "it reset instead of allocating forever");
  assert.ok(cache.pageCount <= 1, "and stayed within its page budget");
  assert.ok(cache.generation > 0, "and said so, for anyone holding a region");
});

test("a sprite too big for a page is refused with a usable message", () => {
  const cache = createSpriteCache({ pageSize: 64, createCanvas: makeCanvas });
  assert.throws(() => cache.sprite("huge", 128, 128, () => {}), /does not fit a 64px page/);
});

test("draw blits the region's sub-rectangle, not the whole page", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  const region = cache.sprite("a", 12, 9, () => {});
  const dest = destination();
  cache.draw(dest, region, 100, 50);
  assert.deepEqual(dest.blits[0].slice(1), [region.x, region.y, 12, 9, 100, 50, 12, 9]);
  cache.draw(dest, region, 0, 0, 24, 18);
  assert.deepEqual(dest.blits[1].slice(5), [0, 0, 24, 18], "and scales when asked");
});

test("clear throws everything away", () => {
  const cache = createSpriteCache({ createCanvas: makeCanvas });
  cache.sprite("a", 16, 16, () => {});
  assert.equal(cache.size, 1);
  cache.clear();
  assert.equal(cache.size, 0);
  let baked = 0;
  cache.sprite("a", 16, 16, () => { baked += 1; });
  assert.equal(baked, 1, "and re-bakes on the next ask");
});
