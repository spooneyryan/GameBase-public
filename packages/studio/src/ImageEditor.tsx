"use client";

// The full-resolution editor: the same tools as the pixel grid, on a picture
// that is far too big to be one.
//
// Two things separate it from `RasterEditor`, and both come from size.
//
// The draft is a `Uint8ClampedArray` in a ref rather than React state,
// because a picture is four megabytes at 1024 square and putting that
// through `useState` means cloning it on every stroke. React is told only
// that something changed; the pixels never travel through it. That is also
// why undo is `createPixelHistory`, bounded by bytes rather than entries —
// a small picture gets a deep stack and a huge one gets a shallow one.
//
// And a picture does not fit on screen, so the canvas is drawn at a zoom
// inside a scrolling box and the browser does the panning. Rolling our own
// pan would be a gesture model to maintain for something `overflow: auto`
// already does correctly, including with a trackpad and a keyboard.

import { useCallback, useEffect, useRef, useState } from "react";
import { resampleRgba } from "@ccllc/arcade/sprite";
import type { ImageSpriteAsset } from "@ccllc/arcade/shmup";
import {
  IMPORT_MAX_SIDE,
  cropRgba,
  createPixelHistory,
  decodePicture,
  fillRegion,
  fitWithin,
  imageAsset,
  imageAssetPixels,
  paintDisc,
  mirrorRgba,
  rotateRgba,
  strokeDisc,
} from "./image.js";
import { drawChecker } from "./render.js";
import { editorBindings, useKeymap } from "./hooks.js";
import { CommitFooter, NameField, titleCase, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
import { saveSprite } from "./sprite-io.js";
import type { StudioProps } from "./types.js";

type ImageTool = "brush" | "eraser" | "fill" | "eyedropper" | "crop";

const ZOOMS = [0, 0.25, 0.5, 1, 2, 4, 8];

/** `#rrggbb` to the triple the pixel helpers take. */
function toRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16) || 0;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function ImageEditor({ asset, onSave, onCancel }: StudioProps & { asset: ImageSpriteAsset }) {
  const viewRef = useRef<HTMLCanvasElement>(null);
  const backingRef = useRef<HTMLCanvasElement | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const pixelsRef = useRef<Uint8ClampedArray>(new Uint8ClampedArray(4));
  const historyRef = useRef(createPixelHistory());
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const [name, setName] = useState(asset.name);
  const [size, setSize] = useState({ width: asset.width, height: asset.height });
  const [tool, setTool] = useState<ImageTool>("brush");
  const [color, setColor] = useState("#ff6a4d");
  const [brush, setBrush] = useState(6);
  const [zoom, setZoom] = useState(0);
  const [notice, setNotice] = useState("LOADING…");
  const [ready, setReady] = useState(false);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // The size boxes are their own state, not a view of `size`: somebody
  // typing "1" on the way to "1024" must not have the picture resampled to
  // one pixel under them. They resync whenever the picture really changes.
  const [wanted, setWanted] = useState({ width: asset.width, height: asset.height });
  const [linked, setLinked] = useState(true);
  const [revision, setRevision] = useState(0);
  const [undoable, setUndoable] = useState({ undo: false, redo: false });

  const touched = useCallback(() => {
    setRevision((value) => value + 1);
    setUndoable({ undo: historyRef.current.canUndo, redo: historyRef.current.canRedo });
  }, []);

  /** Replace the whole picture: on load, on import, on crop, on scale. */
  const adopt = useCallback((rgba: Uint8ClampedArray, width: number, height: number, reset: boolean) => {
    pixelsRef.current = rgba;
    setSize({ width, height });
    setWanted({ width, height });
    setMarquee(null);
    if (reset) historyRef.current.reset({ rgba, width, height });
    else historyRef.current.commit({ rgba, width, height });
    touched();
  }, [touched]);

  // The asset arrives as a data URL, which nothing can be painted on. Decode
  // it once, into the buffer every tool below writes to.
  useEffect(() => {
    let cancelled = false;
    imageAssetPixels(asset).then((picture) => {
      if (cancelled) return;
      const first = picture.frames[0];
      if (!first) throw new Error("no frames");
      adopt(first.rgba, picture.width, picture.height, true);
      setReady(true);
      setNotice("");
    }).catch(() => {
      if (cancelled) return;
      // A blank canvas at the asset's declared size, so a broken data URL
      // leaves somebody something to draw on rather than a dead dialog.
      adopt(new Uint8ClampedArray(asset.width * asset.height * 4), asset.width, asset.height, true);
      setReady(true);
      setNotice("THAT IMAGE DID NOT DECODE — STARTED BLANK");
    });
    return () => { cancelled = true; };
  }, [asset, adopt]);

  const step = useCallback((entry: { rgba: Uint8ClampedArray; width: number; height: number } | null) => {
    if (!entry) return;
    pixelsRef.current = entry.rgba;
    setSize({ width: entry.width, height: entry.height });
    setWanted({ width: entry.width, height: entry.height });
    setMarquee(null);
    touched();
  }, [touched]);

  const undo = useCallback(() => step(historyRef.current.undo()), [step]);
  const redo = useCallback(() => step(historyRef.current.redo()), [step]);


  /** The zoom actually in force: 0 means "fit", resolved against the box. */
  const [fitZoom, setFitZoom] = useState(1);
  const scale = zoom === 0 ? fitZoom : zoom;

  // The backing canvas holds the picture at natural size; the view blits it
  // scaled. Keeping them apart is what makes a zoom change free.
  useEffect(() => {
    if (!ready) return;
    let backing = backingRef.current;
    if (!backing) {
      backing = document.createElement("canvas");
      backingRef.current = backing;
    }
    backing.width = size.width;
    backing.height = size.height;
    const context = backing.getContext("2d");
    if (!context) return;
    context.putImageData(new ImageData(pixelsRef.current.slice(), size.width, size.height), 0, 0);
  }, [ready, size, revision]);

  useEffect(() => {
    const canvas = viewRef.current;
    const backing = backingRef.current;
    if (!canvas || !backing || !ready) return;
    const box = canvas.parentElement;
    if (box) {
      const available = box.getBoundingClientRect();
      const next = Math.min(available.width / size.width, (available.height || 320) / size.height);
      if (Number.isFinite(next) && next > 0 && Math.abs(next - fitZoom) > 0.001) setFitZoom(next);
    }
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssWidth = Math.max(1, Math.round(size.width * scale));
    const cssHeight = Math.max(1, Math.round(size.height * scale));
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChecker(context, cssWidth, cssHeight);
    // Crisp above 1:1 so a person editing individual pixels sees squares,
    // smoothed below it so a photograph scaled down is not aliased noise.
    context.imageSmoothingEnabled = scale < 1;
    context.drawImage(backing, 0, 0, cssWidth, cssHeight);
    if (marquee) {
      context.strokeStyle = "#42f5ec";
      context.lineWidth = 1;
      context.setLineDash([4, 4]);
      context.strokeRect(marquee.x * scale, marquee.y * scale, marquee.w * scale, marquee.h * scale);
      context.setLineDash([]);
    }
  }, [ready, size, scale, fitZoom, revision, marquee]);

  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.floor((event.clientX - rect.left) / scale),
      y: Math.floor((event.clientY - rect.top) / scale),
    };
  };

  const apply = (event: React.PointerEvent<HTMLCanvasElement>, phase: "down" | "move" | "up") => {
    if (!ready) return;
    const point = pointAt(event);
    const pixels = pixelsRef.current;

    if (tool === "eyedropper") {
      if (phase !== "down") return;
      const at = (point.y * size.width + point.x) * 4;
      if (at >= 0 && at + 3 < pixels.length && pixels[at + 3]! > 0) {
        setColor(toHex(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!));
      }
      setTool("brush");
      return;
    }

    if (tool === "crop") {
      if (phase === "down") { lastPointRef.current = point; setMarquee({ x: point.x, y: point.y, w: 0, h: 0 }); return; }
      const from = lastPointRef.current;
      if (!from) return;
      setMarquee({
        x: Math.min(from.x, point.x), y: Math.min(from.y, point.y),
        w: Math.abs(point.x - from.x), h: Math.abs(point.y - from.y),
      });
      if (phase === "up") lastPointRef.current = null;
      return;
    }

    const paint = tool === "eraser" ? null : toRgb(color);
    if (tool === "fill") {
      if (phase !== "down") return;
      fillRegion(pixels, size.width, size.height, point.x, point.y, paint);
      historyRef.current.commit({ rgba: pixels, width: size.width, height: size.height });
      touched();
      return;
    }

    if (phase === "down") {
      paintDisc(pixels, size.width, size.height, point.x, point.y, brush, paint);
    } else {
      const from = lastPointRef.current ?? point;
      // Interpolated, because a pointer moving fast reports positions many
      // pixels apart and a brush that only painted where events landed
      // would draw a dotted line.
      strokeDisc(pixels, size.width, size.height, from.x, from.y, point.x, point.y, brush, paint);
    }
    lastPointRef.current = point;
    if (phase === "up") {
      lastPointRef.current = null;
      historyRef.current.commit({ rgba: pixels, width: size.width, height: size.height });
      setUndoable({ undo: historyRef.current.canUndo, redo: historyRef.current.canRedo });
    }
    setRevision((value) => value + 1);
  };

  const importPicture = async (file: File) => {
    try {
      const picture = await decodePicture(file);
      const first = picture.frames[0];
      if (!first) throw new Error("that picture has no frames");
      const fitted = fitWithin(picture.width, picture.height);
      const rgba = fitted.width === picture.width && fitted.height === picture.height
        ? first.rgba
        : resampleRgba(first.rgba, picture.width, picture.height, fitted.width, fitted.height);
      adopt(rgba, fitted.width, fitted.height, false);
      setNotice(
        picture.frames.length > 1
          ? `IMPORTED FRAME 1 OF ${picture.frames.length} — USE THE ANIMATION EDITOR FOR ALL OF THEM`
          : `IMPORTED ${fitted.width} × ${fitted.height}`,
      );
    } catch (error) {
      setNotice((error as Error)?.message?.toUpperCase() ?? "THAT FILE DID NOT DECODE");
    }
  };

  /**
   * Any width and height, not a list of presets.
   *
   * Nothing in the engine wants a power of two: `normalizeAssets` clamps an
   * image to 1..4096 on each side and takes every integer between. The old
   * dropdown of round numbers was a convenience that read as a constraint,
   * which is the worst thing a control can do.
   */
  const applySize = () => {
    const width = Math.max(1, Math.min(IMPORT_MAX_SIDE, Math.round(wanted.width) || 1));
    const height = Math.max(1, Math.min(IMPORT_MAX_SIDE, Math.round(wanted.height) || 1));
    if (width === size.width && height === size.height) return;
    adopt(resampleRgba(pixelsRef.current, size.width, size.height, width, height), width, height, false);
    setNotice(`SCALED TO ${width} × ${height}`);
  };

  /** Type into one box and the other follows, unless the link is off. */
  const editSize = (axis: "width" | "height", raw: number) => {
    const value = Number.isFinite(raw) ? Math.max(1, Math.min(IMPORT_MAX_SIDE, Math.round(raw))) : 1;
    if (!linked) { setWanted((current) => ({ ...current, [axis]: value })); return; }
    const ratio = size.width / size.height;
    setWanted(axis === "width"
      ? { width: value, height: Math.max(1, Math.round(value / ratio)) }
      : { width: Math.max(1, Math.round(value * ratio)), height: value });
  };

  const rotate = (turns: number) => {
    const turned = rotateRgba(pixelsRef.current, size.width, size.height, turns);
    adopt(turned.rgba, turned.width, turned.height, false);
    setNotice(turns > 0 ? "ROTATED RIGHT" : "ROTATED LEFT");
  };

  const mirror = (axis: "x" | "y") => {
    const flipped = mirrorRgba(pixelsRef.current, size.width, size.height, axis);
    adopt(flipped.rgba, flipped.width, flipped.height, false);
    setNotice(axis === "x" ? "MIRRORED X" : "MIRRORED Y");
  };

  const applyCrop = () => {
    if (!marquee || marquee.w < 1 || marquee.h < 1) { setNotice("DRAG A CROP RECTANGLE FIRST"); return; }
    const cut = cropRgba(pixelsRef.current, size.width, size.height, marquee.x, marquee.y, marquee.w, marquee.h);
    adopt(cut.rgba, cut.width, cut.height, false);
    setNotice(`CROPPED TO ${cut.width} × ${cut.height}`);
    setTool("brush");
  };

  /**
   * The crop tool's button does both jobs: it selects the tool, and once a
   * rectangle exists it becomes APPLY and performs the crop.
   *
   * One button rather than a tool up here and a verb down in the footer,
   * because the footer is where the document-wide actions live and a crop
   * belongs to the rectangle you just dragged. Ryan asked for it, and the
   * split was worse than it looked: the two were a screen apart.
   */
  const croppable = tool === "crop" && marquee !== null && marquee.w >= 1 && marquee.h >= 1;
  const cropButton = () => { if (croppable) applyCrop(); else setTool("crop"); };

  /** Whether either size field holds a number the picture has not taken yet. */
  const sizeDirty = wanted.width !== size.width || wanted.height !== size.height;

  const save = () => {
    onSave(imageAsset(asset.id, name.trim() || "Untitled Image", pixelsRef.current, size.width, size.height));
  };
  // Anything undoable is a change; so is a new name. The pixel history lives
  // in a ref, so this is the honest dirty test rather than a reference compare.
  const dirty = undoable.undo || name !== asset.name;
  const cancel = useDirtyGuard({ dirty, name, onCancel });
  useUnloadGuard(dirty);
  useKeymap(editorBindings({ onCancel: cancel, undo, redo, save }));

  return <div className="sprite-studio image-studio" role="dialog" aria-modal="true" aria-label="Full-resolution image editor">
    <header>
      <div><span>IMAGE EDITOR</span><strong>{size.width} × {size.height} PIXELS</strong></div>
    </header>
    <div className="studio-toolbar">
      <NameField value={name} dirty={dirty} onChange={setName} />
      <label>Color<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
      <label>Brush<input type="range" min={1} max={64} value={brush} onChange={(event) => setBrush(Number(event.target.value))} /><span className="studio-readout">{brush}</span></label>
      <label>Zoom<select value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>{ZOOMS.map((value) => <option key={value} value={value}>{value === 0 ? "Fit" : `${value}×`}</option>)}</select></label>
      <label className="studio-size">Size
        <span>
          <input
            type="number" min={1} max={IMPORT_MAX_SIDE} value={wanted.width}
            onChange={(event) => editSize("width", Number(event.target.value))}
            onKeyDown={(event) => { if (event.key === "Enter") applySize(); }}
            aria-label="Width in pixels"
          />
          <button
            type="button"
            className={linked ? "active studio-link" : "studio-link"}
            onClick={() => setLinked((value) => !value)}
            aria-pressed={linked}
            title={linked ? "Aspect ratio locked" : "Aspect ratio free"}
          >{linked ? "🔗" : "⛓"}</button>
          <input
            type="number" min={1} max={IMPORT_MAX_SIDE} value={wanted.height}
            onChange={(event) => editSize("height", Number(event.target.value))}
            onKeyDown={(event) => { if (event.key === "Enter") applySize(); }}
            aria-label="Height in pixels"
          />
          {/* APPLY while either field is dirty, the same trick the crop tool
              plays above: a typed number that has not taken effect yet needs
              the button to say there is something left to do. SCALE is what it
              is called when there is nothing pending. */}
          <button type="button" onClick={applySize} disabled={!sizeDirty}>{sizeDirty ? "Apply" : "Scale"}</button>
        </span>
      </label>
      <div className="studio-tools">{(["brush", "eraser", "fill", "eyedropper", "crop"] as const).map((value) =>
        <button
          className={tool === value ? "active" : ""}
          type="button"
          onClick={value === "crop" ? cropButton : () => setTool(value)}
          key={value}
        >{value === "crop" && croppable ? "Apply crop" : titleCase(value)}</button>)}
      </div>
    </div>
    <div className="studio-canvas-wrap image-canvas-scroll">
      <canvas
        ref={viewRef}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); apply(event, "down"); }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) apply(event, "move"); }}
        onPointerUp={(event) => { apply(event, "up"); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      />
    </div>
    {/* Grouped rather than run together: undo and redo are one thought, the
        two rotations another, the two mirrors a third, and Clear is on its own
        because it throws the picture away. The spacing is the only thing
        saying so -- eleven evenly spaced buttons make the reader find the
        pairs for themselves every time. */}
    <CommitFooter onCancel={cancel} onSave={save} saveDisabled={!ready} left={<>
        <span className="studio-button-group">
          <button type="button" onClick={undo} disabled={!undoable.undo}>Undo</button>
          <button type="button" onClick={redo} disabled={!undoable.redo}>Redo</button>
        </span>
        <span className="studio-button-group">
          <button type="button" onClick={() => rotate(-1)} title="Rotate 90° left">Rotate left</button>
          <button type="button" onClick={() => rotate(1)} title="Rotate 90° right">Rotate right</button>
        </span>
        <span className="studio-button-group">
          <button type="button" onClick={() => mirror("x")} title="Mirror left to right">Mirror horizontal</button>
          <button type="button" onClick={() => mirror("y")} title="Mirror top to bottom">Mirror vertical</button>
        </span>
        <span className="studio-button-group">
          <button type="button" onClick={() => { pixelsRef.current = new Uint8ClampedArray(size.width * size.height * 4); historyRef.current.commit({ rgba: pixelsRef.current, width: size.width, height: size.height }); touched(); }}>Clear</button>
        </span>
        <span className="studio-button-group">
          <button type="button" onClick={() => { saveSprite(imageAsset(asset.id, name, pixelsRef.current, size.width, size.height)); setNotice("Exported"); }}>Export</button>
          <button type="button" onClick={() => importRef.current?.click()}>Import picture…</button>
        </span>
        <input ref={importRef} className="hidden-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importPicture(file); event.target.value = ""; }} />
        {notice ? <span className="studio-notice">{notice}</span> : null}
      </>} />
  </div>;
}
