// The shape renderer against a recording stub. Minimal fakes, deliberately
// not a DOM implementation -- the same stance as arcade's test helpers: the
// module takes its canvas and context as arguments precisely so a test can
// hand it these.
import test from "node:test";
import assert from "node:assert/strict";
import { drawChecker, drawVectorShape, rasterAssetCanvas, drawSpriteAsset, drawClipFrame, drawAnimationState, imageAssetElement } from "../dist/render.js";
import { normalizeAnimationSet } from "@ccllc/arcade/sprite";

function stubContext() {
  const calls = [];
  const record = (name) => (...args) => { calls.push([name, ...args]); };
  return {
    calls,
    named(name) { return calls.filter((entry) => entry[0] === name); },
    save: record("save"), restore: record("restore"),
    scale: record("scale"), translate: record("translate"), rotate: record("rotate"),
    beginPath: record("beginPath"), rect: record("rect"), ellipse: record("ellipse"),
    moveTo: record("moveTo"), lineTo: record("lineTo"),
    fill: record("fill"), stroke: record("stroke"),
    fillRect: record("fillRect"), drawImage: record("drawImage"),
    set fillStyle(value) { calls.push(["fillStyle", value]); },
    set strokeStyle(value) { calls.push(["strokeStyle", value]); },
    set lineWidth(value) { calls.push(["lineWidth", value]); },
    set imageSmoothingEnabled(value) { calls.push(["imageSmoothingEnabled", value]); },
  };
}

function stubCanvas() {
  const context = stubContext();
  return { width: 0, height: 0, context, getContext: () => context };
}

const rectShape = { id: "r", type: "rect", x: 10, y: 20, w: 30, h: 40, fill: "#123", stroke: "#456", strokeWidth: 4, rotation: 0 };

test("drawChecker alternates the two colours across the grid", () => {
  const context = stubContext();
  drawChecker(context, 32, 16, 16, "dark", "light");
  const fills = context.calls.filter((entry) => entry[0] === "fillStyle").map((entry) => entry[1]);
  assert.deepEqual(fills, ["dark", "light"]);
  assert.equal(context.named("fillRect").length, 2);
});

test("drawVectorShape fills and strokes a rect", () => {
  const context = stubContext();
  drawVectorShape(context, rectShape);
  assert.deepEqual(context.named("rect"), [["rect", 10, 20, 30, 40]]);
  assert.equal(context.named("fill").length, 1);
  assert.equal(context.named("stroke").length, 1);
});

test("drawVectorShape strokes but never fills lines and paths", () => {
  for (const type of ["line", "path"]) {
    const context = stubContext();
    drawVectorShape(context, { ...rectShape, type, points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] });
    assert.equal(context.named("fill").length, 0, type);
    assert.equal(context.named("stroke").length, 1, type);
  }
});

test("drawVectorShape rotates about the shape's own centre", () => {
  const context = stubContext();
  drawVectorShape(context, { ...rectShape, rotation: 90 });
  const translates = context.named("translate");
  // In, rotate, back out -- both translates against the same centre point.
  assert.deepEqual(translates, [["translate", 25, 40], ["translate", -25, -40]]);
  assert.equal(context.named("rotate")[0][1], Math.PI / 2);
});

test("drawVectorShape keeps stroke width constant on screen when scaled", () => {
  const context = stubContext();
  drawVectorShape(context, rectShape, { scaleX: 2, scaleY: 4 });
  assert.deepEqual(context.named("scale"), [["scale", 2, 4]]);
  const widths = context.calls.filter((entry) => entry[0] === "lineWidth");
  assert.equal(widths[0][1], 1); // 4 / max(2, 4)
});

test("rasterAssetCanvas paints each non-empty pixel at its cell and caches per asset", () => {
  const asset = { id: "a", name: "a", kind: "raster", width: 2, height: 2, pixels: ["r", "", "", "b"] };
  const canvases = [];
  const factory = () => { const canvas = stubCanvas(); canvases.push(canvas); return canvas; };
  const first = rasterAssetCanvas(asset, factory);
  assert.equal(first.width, 2);
  assert.deepEqual(first.context.named("fillRect"), [["fillRect", 0, 0, 1, 1], ["fillRect", 1, 1, 1, 1]]);
  assert.equal(rasterAssetCanvas(asset, factory), first);
  assert.equal(canvases.length, 1);
  // A replacement asset object -- what every edit produces -- misses the cache.
  assert.notEqual(rasterAssetCanvas({ ...asset }, factory), first);
});

test("drawSpriteAsset centres a vector asset and fits it to the extent", () => {
  const context = stubContext();
  const asset = { id: "v", name: "v", kind: "vector", width: 100, height: 100, shapes: [rectShape] };
  drawSpriteAsset(context, asset, 50);
  assert.deepEqual(context.named("translate")[0], ["translate", -25, -25]);
  assert.deepEqual(context.named("scale")[0], ["scale", 0.5, 0.5]);
  assert.equal(context.named("rect").length, 1);
});

test("drawSpriteAsset fits a long vector asset by its longest side, as it does pixels and pictures", () => {
  const context = stubContext();
  const car = { id: "car", name: "car", kind: "vector", width: 64, height: 32, shapes: [rectShape] };
  drawSpriteAsset(context, car, 32);
  // Half size both ways: 32 × 16, centred — not stretched to 32 × 32.
  assert.deepEqual(context.named("scale")[0], ["scale", 0.5, 0.5]);
  assert.deepEqual(context.named("translate")[0], ["translate", -16, -8]);
});

// -- animated sprites -------------------------------------------------------
//
// Vector assets throughout: a raster one would want a canvas factory and an
// image one a decoder, and what is under test here is which frame was chosen
// and which way it was mirrored -- not how a pixel grid reaches a bitmap,
// which the tests above already cover.

const pose = (id) => ({ id, name: id, kind: "vector", width: 100, height: 100, shapes: [rectShape] });
const sprites = new Map([["a", pose("a")], ["b", pose("b")]]);
const twoFrames = (extra = {}) => normalizeAnimationSet({
  clips: [{
    id: "c1", name: "Walk", mode: "loop",
    frames: [{ assetId: "a", duration: 0.125 }, { assetId: "b", duration: 0.125, ...extra }],
  }],
  ...extra.set,
});

test("drawClipFrame draws the frame the clip is showing at that time", () => {
  const clip = twoFrames().clips[0];
  const first = stubContext();
  assert.equal(drawClipFrame(first, clip, 0, sprites, { extent: 50 }), true);
  assert.equal(first.named("rect").length, 1, "the first frame's asset was drawn");
  // The first scale is the mirror when there is one, and the fit when there
  // is not; drawSpriteAsset's own fit and drawVectorShape's unit scale follow.
  assert.deepEqual(first.named("scale")[0], ["scale", 0.5, 0.5], "no mirror, so the fit comes first");

  const later = stubContext();
  drawClipFrame(later, clip, 0.2, sprites, { extent: 50 });
  assert.equal(later.named("rect").length, 1);
  assert.equal(drawClipFrame(later, clip, 0.26, sprites, { extent: 50 }), true, "and it loops");
});

test("drawClipFrame says false rather than drawing nothing quietly", () => {
  const clip = twoFrames().clips[0];
  assert.equal(drawClipFrame(stubContext(), null, 0, sprites, { extent: 50 }), false);
  assert.equal(drawClipFrame(stubContext(), { ...clip, frames: [] }, 0, sprites, { extent: 50 }), false);
  assert.equal(drawClipFrame(stubContext(), clip, 0, new Map(), { extent: 50 }), false, "the sprite was deleted");
  assert.equal(drawClipFrame(stubContext(), clip, 0, (id) => sprites.get(id), { extent: 50 }), true, "a lookup function works too");
});

test("the game's facing and the frame's own flip cancel rather than double", () => {
  const clip = twoFrames({ flipX: true }).clips[0];
  const mirrored = (time, flipX) => {
    const context = stubContext();
    drawClipFrame(context, clip, time, sprites, { extent: 50, flipX });
    // A mirror is scaled before the asset is fitted, so it is the first scale
    // if it happened at all.
    return context.named("scale")[0][1] === -1;
  };
  assert.equal(mirrored(0, false), false, "plain frame, facing right: no mirror");
  assert.equal(mirrored(0, true), true, "plain frame, facing left: mirrored");
  assert.equal(mirrored(0.2, false), true, "mirrored frame, facing right: mirrored");
  assert.equal(mirrored(0.2, true), false, "mirrored frame, facing left: back to itself");
});

test("drawAnimationState draws the clip the state is bound to", () => {
  const set = normalizeAnimationSet({
    clips: [
      { id: "c1", name: "Walk", frames: [{ assetId: "a", duration: 0.2 }] },
      { id: "c2", name: "Breathe", frames: [{ assetId: "b", duration: 0.2 }] },
    ],
    states: { walk: "c1", idle: "c2" },
    fallback: "c2",
  });
  const drew = (state) => {
    const context = stubContext();
    const answered = drawAnimationState(context, set, state, 0, sprites, { extent: 50 });
    return [answered, context.named("rect").length];
  };
  assert.deepEqual(drew("walk"), [true, 1]);
  assert.deepEqual(drew("idle"), [true, 1]);
  assert.deepEqual(drew("hurt"), [true, 1], "an unbound state takes the fallback");
  assert.deepEqual(
    drawAnimationState(stubContext(), normalizeAnimationSet({}), "walk", 0, sprites, { extent: 50 }),
    false,
    "a set with nothing to show reports it",
  );
});

test("a picture that has not decoded is answered false, and true once it has", () => {
  // The doc comment and the README promised this for as long as there has
  // been an `image` kind, and both calls answered true: drawSpriteAsset
  // skipped the picture without saying so and nothing above it asked. A game
  // that draws a placeholder on false never drew one, and the character was
  // simply absent until the decode landed.
  const picture = { id: "pic", name: "pic", kind: "image", width: 64, height: 32, data: "data:image/png;base64,AAAA" };
  const element = { complete: false, naturalWidth: 0 };
  // The element cache is per asset object, so this is the one the draw reads.
  assert.equal(imageAssetElement(picture, () => element), element);
  const lookup = new Map([["pic", picture]]);
  const set = normalizeAnimationSet({
    clips: [{ id: "c1", name: "Still", frames: [{ assetId: "pic", duration: 0.2 }] }],
    states: { idle: "c1" },
    fallback: "c1",
  });

  const early = stubContext();
  assert.equal(drawSpriteAsset(early, picture, 50), false);
  assert.equal(drawClipFrame(early, set.clips[0], 0, lookup, { extent: 50 }), false);
  assert.equal(drawAnimationState(early, set, "idle", 0, lookup, { extent: 50 }), false);
  assert.equal(early.named("drawImage").length, 0);
  assert.equal(early.named("save").length, early.named("restore").length, "the context is left as it was found");

  element.complete = true;
  element.naturalWidth = 64;
  const later = stubContext();
  assert.equal(drawSpriteAsset(later, picture, 50), true);
  assert.equal(drawClipFrame(later, set.clips[0], 0, lookup, { extent: 50 }), true);
  assert.equal(drawAnimationState(later, set, "idle", 0, lookup, { extent: 50 }), true);
  assert.equal(later.named("drawImage").length, 3);
});
