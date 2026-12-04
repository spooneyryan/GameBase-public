import assert from "node:assert/strict";
import test from "node:test";

import { createDisplay } from "../platform/index.js";
import { createPixelPresenter } from "../render/index.js";

function recording2d() {
  const calls = [];
  return {
    calls,
    imageSmoothingEnabled: true,
    save() { calls.push(["save"]); },
    restore() { calls.push(["restore"]); },
    setTransform(...args) { calls.push(["setTransform", ...args]); },
    clearRect(...args) { calls.push(["clearRect", ...args]); },
    fillRect(...args) { calls.push(["fillRect", ...args]); },
    drawImage(...args) { calls.push(["drawImage", ...args]); },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData(...args) { calls.push(["putImageData", ...args]); },
    createRadialGradient(...args) { calls.push(["createRadialGradient", ...args]); return { addColorStop() {} }; },
  };
}

function recordingGl() {
  const calls = [];
  let nextId = 0;
  const object = (kind) => ({ kind, id: ++nextId });
  return {
    calls,
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    TEXTURE_2D: 5,
    TEXTURE_MIN_FILTER: 6,
    TEXTURE_MAG_FILTER: 7,
    TEXTURE_WRAP_S: 8,
    TEXTURE_WRAP_T: 9,
    NEAREST: 10,
    LINEAR: 21,
    CLAMP_TO_EDGE: 11,
    UNPACK_ALIGNMENT: 12,
    RGBA: 13,
    UNSIGNED_BYTE: 14,
    TEXTURE0: 15,
    COLOR_BUFFER_BIT: 16,
    BLEND: 17,
    SRC_ALPHA: 18,
    ONE_MINUS_SRC_ALPHA: 19,
    TRIANGLES: 20,
    createShader: () => object("shader"),
    shaderSource(shader, source) { calls.push(["shaderSource", shader, source]); },
    compileShader(shader) { calls.push(["compileShader", shader]); },
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader(shader) { calls.push(["deleteShader", shader]); },
    createProgram: () => object("program"),
    attachShader(...args) { calls.push(["attachShader", ...args]); },
    linkProgram(program) { calls.push(["linkProgram", program]); },
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram(program) { calls.push(["deleteProgram", program]); },
    createTexture: () => object("texture"),
    deleteTexture(texture) { calls.push(["deleteTexture", texture]); },
    createVertexArray: () => object("vertexArray"),
    deleteVertexArray(vertexArray) { calls.push(["deleteVertexArray", vertexArray]); },
    bindTexture(...args) { calls.push(["bindTexture", ...args]); },
    texParameteri(...args) { calls.push(["texParameteri", ...args]); },
    pixelStorei(...args) { calls.push(["pixelStorei", ...args]); },
    getUniformLocation(_program, name) { return { name }; },
    viewport(...args) { calls.push(["viewport", ...args]); },
    clearColor(...args) { calls.push(["clearColor", ...args]); },
    clear(...args) { calls.push(["clear", ...args]); },
    useProgram(...args) { calls.push(["useProgram", ...args]); },
    bindVertexArray(...args) { calls.push(["bindVertexArray", ...args]); },
    activeTexture(...args) { calls.push(["activeTexture", ...args]); },
    texImage2D(...args) { calls.push(["texImage2D", ...args]); },
    texSubImage2D(...args) { calls.push(["texSubImage2D", ...args]); },
    uniform1i(location, value) { calls.push(["uniform1i", location.name, value]); },
    uniform2f(location, x, y) { calls.push(["uniform2f", location.name, x, y]); },
    uniform1f(location, value) { calls.push(["uniform1f", location.name, value]); },
    enable(...args) { calls.push(["enable", ...args]); },
    blendFunc(...args) { calls.push(["blendFunc", ...args]); },
    drawArrays(...args) { calls.push(["drawArrays", ...args]); },
  };
}

function fakeCanvas({ width = 640, height = 480, gl = null, context = recording2d() } = {}) {
  const listeners = new Map();
  return {
    width: 0,
    height: 0,
    style: {},
    context,
    gl,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext(kind) { return kind === "webgl2" ? gl : kind === "2d" ? context : null; },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    emit(type, event = {}) { for (const listener of listeners.get(type) ?? []) listener(event); },
    listenerCount(type) { return listeners.get(type)?.size ?? 0; },
  };
}

function offscreenFactory(created) {
  return (width, height) => {
    const context = recording2d();
    const canvas = { width, height, context, getContext: () => context };
    created.push(canvas);
    return canvas;
  };
}

test("display integer scaling snaps in backing pixels but still permits downscaling", () => {
  const previousDpr = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 2;
  try {
    const large = createDisplay(fakeCanvas({ width: 1000, height: 600 }), {
      designWidth: 320,
      designHeight: 240,
      scaleMode: "integer",
      autoResize: false,
    });
    assert.equal(large.viewport.scale, 2.5);
    assert.equal(large.viewport.offsetX, 100);

    const small = createDisplay(fakeCanvas({ width: 100, height: 50 }), {
      designWidth: 320,
      designHeight: 240,
      scaleMode: "integer",
      autoResize: false,
    });
    assert.equal(small.viewport.scale, 50 / 240);
  } finally {
    if (previousDpr === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = previousDpr;
  }
});

test("WebGL2 presenter uploads RGBA frames and configures source scanlines", () => {
  const gl = recordingGl();
  const canvas = fakeCanvas({ width: 640, height: 480, gl });
  const presenter = createPixelPresenter(canvas, {
    width: 320,
    height: 240,
    filter: "source-scanlines",
    autoResize: false,
  });

  assert.equal(presenter.backend, "webgl2");
  assert.equal(presenter.present(
    { width: 320, height: 240, data: new Uint8Array(320 * 240 * 4) },
    { overlay: { width: 640, height: 480 } },
  ), true);
  assert.ok(gl.calls.some((call) => call[0] === "texImage2D" && call[4] === 320 && call[5] === 240));
  assert.ok(gl.calls.some((call) => call[0] === "uniform1i" && call[1] === "pixelFilter" && call[2] === 1));
  assert.equal(gl.calls.filter((call) => call[0] === "drawArrays").length, 2);
  assert.deepEqual(gl.calls.findLast((call) => call[0] === "drawArrays").slice(1), [gl.TRIANGLES, 0, 3]);
  presenter.present({ width: 320, height: 240, data: new Uint8Array(320 * 240 * 4) });
  assert.ok(gl.calls.some((call) => call[0] === "texSubImage2D"), "stable frame sizes should update rather than reallocate the texture");
  presenter.destroy();
});

test("presenter validates fixed source dimensions and mutable settings", () => {
  const canvas = fakeCanvas({ gl: recordingGl() });
  const presenter = createPixelPresenter(canvas, { width: 16, height: 12, autoResize: false });
  assert.throws(() => presenter.present({ width: 15, height: 12, data: new Uint8Array(15 * 12 * 4) }), /must be 16x12/);
  assert.throws(() => presenter.present({ width: 16, height: 12, data: new Uint8Array(2) }), /exactly 768 bytes/);
  const settings = presenter.configure({ filter: "lcd-grid", lineBrightness: 3, bandRows: 2.9, gridThickness: -1 });
  assert.equal(settings.filter, "lcd-grid");
  assert.equal(settings.lineBrightness, 1);
  assert.equal(settings.bandRows, 2);
  assert.equal(settings.gridThickness, 0);
  assert.ok(Object.isFrozen(settings));
  assert.throws(() => presenter.configure({ filter: "vhs" }), /Unknown pixel filter/);
  presenter.destroy();
});

test("auto backend falls back to Canvas2D and reuses an effect mask", () => {
  const created = [];
  const context = recording2d();
  const canvas = fakeCanvas({ width: 320, height: 240, context });
  const presenter = createPixelPresenter(canvas, {
    width: 160,
    height: 120,
    filter: "display-scanlines",
    autoResize: false,
    createCanvas: offscreenFactory(created),
  });
  const source = { width: 160, height: 120 };

  assert.equal(presenter.backend, "canvas2d");
  const overlay = { width: 640, height: 480 };
  presenter.present(source, { overlay });
  const firstMaskFillCount = created[0].context.calls.filter((call) => call[0] === "fillRect").length;
  presenter.present(source, { overlay });
  assert.equal(context.imageSmoothingEnabled, true);
  assert.ok(firstMaskFillCount > 0);
  assert.equal(created[0].context.calls.filter((call) => call[0] === "fillRect").length, firstMaskFillCount);
  assert.equal(context.calls.filter((call) => call[0] === "drawImage").length, 6);
  presenter.destroy();
});

test("source and display scanlines stay in their named coordinate spaces", () => {
  const created = [];
  const presenter = createPixelPresenter(fakeCanvas({ width: 480, height: 360 }), {
    width: 160,
    height: 120,
    backend: "canvas2d",
    filter: "source-scanlines",
    autoResize: false,
    createCanvas: offscreenFactory(created),
  });
  const source = { width: 160, height: 120 };
  presenter.present(source);
  const mask = created[0].context;
  assert.deepEqual(mask.calls.find((call) => call[0] === "fillRect"), ["fillRect", 0, 3, 480, 3]);

  const previousCalls = mask.calls.length;
  presenter.configure({ filter: "display-scanlines", bandRows: 1 });
  presenter.present(source);
  assert.deepEqual(mask.calls.slice(previousCalls).find((call) => call[0] === "fillRect"), ["fillRect", 0, 1, 480, 1]);
  presenter.destroy();
});

test("pixel aspect is included in pointer mapping", () => {
  const presenter = createPixelPresenter(fakeCanvas({ width: 640, height: 480, gl: recordingGl() }), {
    width: 320,
    height: 200,
    pixelAspect: 1.2,
    autoResize: false,
  });
  assert.deepEqual(presenter.toSource(160, 120), { x: 80, y: 50, inside: true });
  assert.equal(presenter.toSource(641, 120).inside, false);
  presenter.destroy();
});

test("WebGL context loss pauses presentation, restores resources, and cleans up", () => {
  const gl = recordingGl();
  const canvas = fakeCanvas({ gl });
  const presenter = createPixelPresenter(canvas, { width: 16, height: 12, autoResize: false });
  let prevented = false;
  canvas.emit("webglcontextlost", { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(presenter.lost, true);
  assert.equal(presenter.present({ width: 16, height: 12, data: new Uint8Array(768) }), false);
  canvas.emit("webglcontextrestored");
  assert.equal(presenter.lost, false);
  assert.equal(presenter.present({ width: 16, height: 12, data: new Uint8Array(768) }), true);
  presenter.destroy();
  assert.equal(canvas.listenerCount("webglcontextlost"), 0);
  assert.ok(gl.calls.some((call) => call[0] === "deleteTexture"));
});

test("the crt filter runs Abuse's tube in the one shader and animates from the injected clock", () => {
  const gl = recordingGl();
  const canvas = fakeCanvas({ width: 640, height: 480, gl });
  let clock = 1000;
  const presenter = createPixelPresenter(canvas, {
    width: 320,
    height: 200,
    filter: "crt",
    crtAmount: 0.45,
    autoResize: false,
    now: () => clock,
  });
  const frame = { width: 320, height: 200, data: new Uint8Array(320 * 200 * 4) };
  const uniform = (name) => gl.calls.filter((call) => (call[0] === "uniform1f" || call[0] === "uniform1i") && call[1] === name).at(-1)?.[2];

  assert.equal(presenter.present(frame), true);
  assert.equal(uniform("pixelFilter"), 4);
  assert.equal(uniform("pixelCrtAmount"), 0.45);
  assert.equal(uniform("pixelCrtGlow"), 1, "Abuse's default: full halation");
  assert.equal(uniform("pixelCrtNoise"), 0.25, "Abuse's default: a quarter of the speckle");
  assert.equal(uniform("pixelTime"), 0);
  clock += 2500;
  presenter.present(frame);
  assert.equal(uniform("pixelTime"), 2.5, "seconds since the presenter was created, on the clock it was given");

  // One program carries every filter; the tube is a uniform branch, not a
  // second shader with its own loss and teardown story.
  const sources = gl.calls.filter((call) => call[0] === "shaderSource").map((call) => call[2]);
  assert.equal(sources.filter((source) => source.includes("pixelCrtAmount")).length, 1);
  assert.equal(gl.calls.filter((call) => call[0] === "linkProgram").length, 1);
  presenter.destroy();
});

test("crt settings clamp to the unit range and change live", () => {
  const presenter = createPixelPresenter(fakeCanvas({ gl: recordingGl() }), { width: 16, height: 12, autoResize: false });
  const settings = presenter.configure({ filter: "crt", crtAmount: 2, crtGlow: -1, crtNoise: 0.5 });
  assert.equal(settings.filter, "crt");
  assert.equal(settings.crtAmount, 1);
  assert.equal(settings.crtGlow, 0);
  assert.equal(settings.crtNoise, 0.5);
  assert.throws(() => presenter.configure({ crtAmount: "full" }), /crtAmount must be a finite number/);
  assert.throws(() => createPixelPresenter(fakeCanvas({ gl: recordingGl() }), { width: 16, height: 12, now: 5 }), /now must be a function/);
  presenter.destroy();
});

test("the Canvas2D fallback approximates the tube with source rows and a vignette", () => {
  const created = [];
  const presenter = createPixelPresenter(fakeCanvas({ width: 480, height: 360 }), {
    width: 160,
    height: 120,
    backend: "canvas2d",
    filter: "crt",
    autoResize: false,
    createCanvas: offscreenFactory(created),
  });
  presenter.present({ width: 160, height: 120 });
  const mask = created[0].context;
  // Source row 1 of 120, at three backing pixels a row: the beam structure
  // stays attached to the art, as the shader's does.
  assert.deepEqual(mask.calls.find((call) => call[0] === "fillRect"), ["fillRect", 0, 3, 480, 3]);
  assert.equal(mask.calls.filter((call) => call[0] === "fillRect").length, 60 + 1, "sixty dimmed rows and one vignette fill");
  const gradient = mask.calls.find((call) => call[0] === "createRadialGradient");
  assert.deepEqual(gradient.slice(1, 3), [240, 180], "centred on the presented frame");
  presenter.destroy();
});
