"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RasterSpriteAsset } from "@ccllc/arcade/shmup";
import { floodFill, flipPixels } from "./raster.js";
import { decodePicture, pictureToPixels } from "./image.js";
import { drawChecker } from "./render.js";
import { editorBindings, useHistory, useKeymap } from "./hooks.js";
import { CommitFooter, NameField, titleCase, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
import { openSprite, saveSprite } from "./sprite-io.js";
import type { StudioProps } from "./types.js";

type RasterTool = "pencil" | "eraser" | "fill" | "eyedropper";

export function RasterEditor({ asset, onSave, onCancel }: StudioProps & { asset: RasterSpriteAsset }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const pictureRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<RasterSpriteAsset>(() => structuredClone(asset));
  const [tool, setTool] = useState<RasterTool>("pencil");
  const [color, setColor] = useState("#ff6a4d");
  const [showGrid, setShowGrid] = useState(true);
  const [colors, setColors] = useState(16);
  const [painting, setPainting] = useState(false);
  const [notice, setNotice] = useState("");
  const dirty = useDirty(draft);
  const save = () => onSave({ ...draft, name: draft.name.trim() || "Untitled Pixel Art" });
  const cancel = useDirtyGuard({ dirty, name: draft.name, onCancel });
  useUnloadGuard(dirty);
  const history = useHistory<RasterSpriteAsset>(
    useCallback(() => structuredClone(asset), [asset]),
  );

  const commit = (pixels: string[]) => {
    setDraft((current) => {
      const next = { ...current, pixels };
      history.commit(next);
      return next;
    });
  };

  const applyPixels = (pixels: string[]) => setDraft((current) => ({ ...current, pixels }));
  const undo = useCallback(() => {
    const entry = history.undo();
    if (entry) setDraft(entry);
  }, [history]);
  const redo = useCallback(() => {
    const entry = history.redo();
    if (entry) setDraft(entry);
  }, [history]);

  useKeymap(editorBindings({ onCancel: cancel, undo, redo, save }));

  const importSprite = async (file: File) => {
    const result = await openSprite(file);
    if (result.asset?.kind !== "raster") {
      setNotice(result.asset ? "THAT IS A VECTOR SPRITE" : (result.error ?? "IMPORT FAILED").toUpperCase());
      return;
    }
    setDraft(result.asset);
    history.reset(result.asset);
    setNotice("SPRITE IMPORTED");
  };

  /**
   * A png, jpg, gif or webp, averaged down to this grid and quantized.
   *
   * Not a resize of the sprite: the grid keeps the size the author chose,
   * because the point of importing into the pixel editor is to get pixel
   * art out of a picture. Somebody who wants the picture itself wants the
   * image editor, which is a different asset kind.
   */
  const importPicture = async (file: File) => {
    try {
      const picture = await decodePicture(file);
      commit(pictureToPixels(picture, draft.width, draft.height, { colors }));
      setNotice(
        picture.frames.length > 1
          ? `IMPORTED FRAME 1 OF ${picture.frames.length}`
          : `IMPORTED AT ${colors} COLORS`,
      );
    } catch (error) {
      setNotice((error as Error)?.message?.toUpperCase() ?? "THAT FILE DID NOT DECODE");
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const context = canvas.getContext("2d"); if (!context) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChecker(context, rect.width, rect.height);
    const cell = Math.min(rect.width / draft.width, rect.height / draft.height);
    const ox = (rect.width - cell * draft.width) / 2;
    const oy = (rect.height - cell * draft.height) / 2;
    draft.pixels.forEach((pixel, index) => {
      if (!pixel) return;
      context.fillStyle = pixel;
      context.fillRect(ox + (index % draft.width) * cell, oy + Math.floor(index / draft.width) * cell, Math.ceil(cell), Math.ceil(cell));
    });
    if (showGrid && cell >= 5) {
      context.strokeStyle = "rgba(150,205,225,.15)"; context.lineWidth = 1;
      for (let x = 0; x <= draft.width; x += 1) { context.beginPath(); context.moveTo(ox + x * cell, oy); context.lineTo(ox + x * cell, oy + draft.height * cell); context.stroke(); }
      for (let y = 0; y <= draft.height; y += 1) { context.beginPath(); context.moveTo(ox, oy + y * cell); context.lineTo(ox + draft.width * cell, oy + y * cell); context.stroke(); }
    }
  }, [draft, showGrid]);

  const cellAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const cell = Math.min(rect.width / draft.width, rect.height / draft.height);
    const ox = (rect.width - cell * draft.width) / 2;
    const oy = (rect.height - cell * draft.height) / 2;
    const x = Math.floor((event.clientX - rect.left - ox) / cell);
    const y = Math.floor((event.clientY - rect.top - oy) / cell);
    return x >= 0 && y >= 0 && x < draft.width && y < draft.height ? { x, y, index: y * draft.width + x } : null;
  };

  const paint = (event: React.PointerEvent<HTMLCanvasElement>, final = false) => {
    const cell = cellAt(event); if (!cell) return;
    if (tool === "eyedropper") {
      const picked = draft.pixels[cell.index];
      if (picked) setColor(picked);
      setTool("pencil");
      return;
    }
    const replacement = tool === "eraser" ? "" : color;
    const next = tool === "fill"
      ? floodFill(draft.pixels, draft.width, draft.height, cell.index, replacement)
      : draft.pixels.map((pixel, index) => (index === cell.index ? replacement : pixel));
    if (final || tool === "fill") commit(next); else applyPixels(next);
  };

  const resize = (size: number) => {
    if (size === draft.width || !window.confirm("Changing resolution clears this sprite. Continue?")) return;
    const pixels = Array(size * size).fill("");
    setDraft((current) => {
      const next = { ...current, width: size, height: size, pixels };
      // A commit, not a reset. Discarding the stack was the old behaviour and
      // it made a mis-clicked resize unrecoverable: the confirm dialog is the
      // only thing standing between a full sprite and an empty one, and once
      // past it there was nothing left to undo.
      history.commit(next, "");
      return next;
    });
  };

  const flip = (horizontal: boolean) => commit(flipPixels(draft.pixels, draft.width, draft.height, horizontal));

  return <div className="sprite-studio" role="dialog" aria-modal="true" aria-label="Raster sprite editor">
    <header><div><span>PIXEL ART EDITOR</span><strong>{draft.width} × {draft.height} PIXELS</strong></div></header>
    <div className="studio-toolbar">
      <NameField value={draft.name} dirty={dirty} onChange={(value) => setDraft((current) => ({ ...current, name: value }))} />
      <label>Pixel size<select value={draft.width} onChange={(event) => resize(Number(event.target.value))}>{[8, 16, 32, 64, 128].map((size) => <option key={size} value={size}>{size} × {size}</option>)}</select></label>
      <label>Color<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
      <label>Palette<select value={colors} onChange={(event) => setColors(Number(event.target.value))}>{[2, 4, 8, 16, 32, 64].map((count) => <option key={count} value={count}>{count} colors</option>)}</select></label>
      <div className="studio-tools">{(["pencil", "eraser", "fill", "eyedropper"] as const).map((value) => <button className={tool === value ? "active" : ""} type="button" onClick={() => setTool(value)} key={value}>{titleCase(value)}</button>)}</div>
    </div>
    <div className="studio-canvas-wrap"><canvas ref={canvasRef} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setPainting(true); paint(event); }} onPointerMove={(event) => { if (painting && (tool === "pencil" || tool === "eraser")) paint(event); }} onPointerUp={(event) => { if (painting) paint(event, true); setPainting(false); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} /></div>
    <CommitFooter onCancel={cancel} onSave={save} left={<><button type="button" onClick={undo} disabled={!history.canUndo}>Undo</button><button type="button" onClick={redo} disabled={!history.canRedo}>Redo</button><button type="button" onClick={() => flip(true)}>Flip horizontal</button><button type="button" onClick={() => flip(false)}>Flip vertical</button><button type="button" onClick={() => setShowGrid((value) => !value)}>{showGrid ? "Hide grid" : "Show grid"}</button><button type="button" onClick={() => commit(Array(draft.width * draft.height).fill(""))}>Clear</button><button type="button" onClick={() => { saveSprite(draft); setNotice("Exported"); }}>Export</button><button type="button" onClick={() => importRef.current?.click()}>Import…</button><button type="button" onClick={() => pictureRef.current?.click()}>Import picture…</button><input ref={pictureRef} className="hidden-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importPicture(file); event.target.value = ""; }} /><input ref={importRef} className="hidden-input" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importSprite(file); event.target.value = ""; }} />{notice ? <span className="studio-notice">{notice}</span> : null}</>} />
  </div>;
}
