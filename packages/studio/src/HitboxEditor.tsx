// The hitbox maker: draw the shape a sprite is struck within, over the sprite.
//
// A hitbox is circles and polygons in the sprite's own frame, and the engine
// can read one off the picture by itself (AUTO OUTLINE, AUTO CIRCLES). This
// dialog exists for the cases where that is not what the author wants -- a
// ship whose exhaust should not count, a rock whose hitbox should be a little
// forgiving -- and for looking at what the automatic one made. The shapes it
// hands back go through the engine's own normalizer, so what is saved is what
// the world will test against and nothing else.
//
// Everything is in sprite units on the way in and out; pixels exist only
// between the pointer and the canvas.

import { useCallback, useEffect, useRef, useState } from "react";
import { hitboxFromMask, normalizeHitbox } from "@ccllc/arcade/shmup";
import type { HitShape, Hitbox } from "@ccllc/arcade/shmup";
import { drawChecker } from "./render.js";
import { CommitFooter } from "./Chrome.js";
import { drawHitbox, rasterizeHitMask } from "./hitbox.js";
import type { PaintSprite } from "./hitbox.js";

export interface HitboxEditorProps {
  /** Draws the sprite centred on (0, 0) at rotation 0 with the given half-extent, in the frame the hitbox is authored in. */
  paint: PaintSprite;
  /** The hitbox being edited, or none for the circle the sprite has now. */
  value?: Hitbox;
  /** Shown in the header. */
  name?: string;
  /** The circle the sprite is struck within today, in sprite units, drawn dashed for reference. */
  reference?: number;
  /** The result: a hitbox, or undefined when there are no shapes -- which means the circle, as before. */
  onSave: (hitbox: Hitbox | undefined) => void;
  onCancel: () => void;
}

type Tool = "select" | "polygon" | "circle";
type Point = { x: number; y: number };
type Drag =
  | { kind: "move"; index: number; from: Point; origin: HitShape }
  | { kind: "vertex"; index: number; vertex: number }
  | { kind: "radius"; index: number }
  | { kind: "circle"; centre: Point; radius: number };

/** Canvas side in CSS pixels, and pixels to one sprite unit: a sprite fills the middle 2/3. */
const SIDE = 540;
const EXTENT = 180;
/** How close, in pixels, a click has to be to a vertex or the first point of a draft. */
const GRAB = 9;
/** How much of the sprite the mask is drawn at: finer than the dialog, coarse enough to be quick. */
const MASK_EXTENT = 96;
const INK = "201,124,255";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const insidePolygon = (points: Point[], p: Point) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (!a || !b) continue;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

export function HitboxEditor({ paint, value, name, reference, onSave, onCancel }: HitboxEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [shapes, setShapes] = useState<HitShape[]>(() => (value?.shapes ?? []).map((shape) => structuredClone(shape)));
  const [tool, setTool] = useState<Tool>(value ? "select" : "polygon");
  const [draft, setDraft] = useState<Point[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [threshold, setThreshold] = useState(128);
  const [circles, setCircles] = useState(12);
  const dragRef = useRef<Drag | null>(null);
  const dirty = useRef(false);

  const commit = useCallback((next: HitShape[]) => { dirty.current = true; setShapes(next); }, []);

  useEffect(() => { rootRef.current?.focus(); }, []);

  // --- drawing ------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    if (canvas.width !== SIDE * dpr) { canvas.width = SIDE * dpr; canvas.height = SIDE * dpr; }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChecker(context, SIDE, SIDE, 18, "#0d1921", "#132530");
    context.save();
    context.translate(SIDE / 2, SIDE / 2);
    // The sprite's own square, and its centre: what 1 means.
    context.strokeStyle = "rgba(100,227,255,.16)"; context.lineWidth = 1;
    context.strokeRect(-EXTENT, -EXTENT, EXTENT * 2, EXTENT * 2);
    context.beginPath(); context.moveTo(-EXTENT, 0); context.lineTo(EXTENT, 0); context.moveTo(0, -EXTENT); context.lineTo(0, EXTENT); context.stroke();
    context.save();
    paint(context, EXTENT);
    context.restore();
    // The circle this hitbox replaces.
    if (reference && reference > 0) {
      context.setLineDash([5, 5]); context.strokeStyle = "rgba(255,168,107,.45)"; context.lineWidth = 1;
      context.beginPath(); context.arc(0, 0, reference * EXTENT, 0, Math.PI * 2); context.stroke();
      context.setLineDash([]);
    }
    if (shapes.length) drawHitbox(context, { shapes, reach: 0 }, 0, 0, EXTENT, 0, { ink: INK, fill: 0.14, stroke: 0.75, lineWidth: 1.5, selected: tool === "select" ? selected : null });
    // Handles on the selection.
    if (tool === "select" && selected !== null && shapes[selected]) {
      const shape = shapes[selected];
      context.fillStyle = "#fff"; context.strokeStyle = `rgb(${INK})`; context.lineWidth = 1.5;
      const handle = (p: Point) => { context.beginPath(); context.rect(p.x * EXTENT - 4, p.y * EXTENT - 4, 8, 8); context.fill(); context.stroke(); };
      if (shape.kind === "circle") handle({ x: shape.x + shape.r, y: shape.y });
      else shape.points.forEach(handle);
    }
    // The polygon in progress: its edges so far, a rubber band to the pointer,
    // and a ring on the first point that closes it.
    if (draft.length) {
      context.strokeStyle = `rgba(${INK},.9)`; context.lineWidth = 1.5; context.setLineDash([]);
      context.beginPath();
      draft.forEach((p, i) => { if (i === 0) context.moveTo(p.x * EXTENT, p.y * EXTENT); else context.lineTo(p.x * EXTENT, p.y * EXTENT); });
      if (hover) { context.setLineDash([4, 4]); context.lineTo(hover.x * EXTENT, hover.y * EXTENT); }
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = "#fff";
      draft.forEach((p) => { context.beginPath(); context.arc(p.x * EXTENT, p.y * EXTENT, 3, 0, Math.PI * 2); context.fill(); });
      const first = draft[0];
      if (draft.length >= 3 && first) {
        const closing = hover ? distance(hover, first) * EXTENT <= GRAB : false;
        context.strokeStyle = closing ? "#eaff62" : `rgba(${INK},.9)`; context.lineWidth = closing ? 2.5 : 1.5;
        context.beginPath(); context.arc(first.x * EXTENT, first.y * EXTENT, GRAB, 0, Math.PI * 2); context.stroke();
      }
    }
    const drag = dragRef.current;
    if (drag?.kind === "circle" && drag.radius > 0) {
      context.fillStyle = `rgba(${INK},.14)`; context.strokeStyle = `rgba(${INK},.9)`; context.lineWidth = 1.5;
      context.beginPath(); context.arc(drag.centre.x * EXTENT, drag.centre.y * EXTENT, drag.radius * EXTENT, 0, Math.PI * 2); context.fill(); context.stroke();
    }
    context.restore();
  }, [paint, shapes, draft, selected, hover, tool, reference]);

  // --- pointer ------------------------------------------------------------------------
  const toUnits = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * (SIDE / rect.width) - SIDE / 2) / EXTENT, y: ((event.clientY - rect.top) * (SIDE / rect.height) - SIDE / 2) / EXTENT };
  };

  const hitShape = (p: Point): number | null => {
    for (let i = shapes.length - 1; i >= 0; i -= 1) {
      const shape = shapes[i];
      if (!shape) continue;
      if (shape.kind === "circle" ? distance(p, shape) <= shape.r : insidePolygon(shape.points, p)) return i;
    }
    return null;
  };

  const closeDraft = useCallback(() => {
    if (draft.length < 3) return;
    commit([...shapes, { kind: "polygon", points: draft }]);
    setSelected(shapes.length);
    setDraft([]);
  }, [draft, shapes, commit]);

  const onDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toUnits(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "polygon") {
      const first = draft[0];
      if (draft.length >= 3 && first && distance(p, first) * EXTENT <= GRAB) closeDraft();
      else setDraft([...draft, p]);
      return;
    }
    if (tool === "circle") { dragRef.current = { kind: "circle", centre: p, radius: 0 }; return; }
    // Select: a handle of the selection first, then whichever shape is under the pointer, topmost first.
    const current = selected !== null ? shapes[selected] : undefined;
    if (current && selected !== null) {
      if (current.kind === "circle") {
        if (distance(p, { x: current.x + current.r, y: current.y }) * EXTENT <= GRAB) { dragRef.current = { kind: "radius", index: selected }; return; }
      } else {
        const vertex = current.points.findIndex((point) => distance(p, point) * EXTENT <= GRAB);
        if (vertex >= 0) { dragRef.current = { kind: "vertex", index: selected, vertex }; return; }
      }
    }
    const hit = hitShape(p);
    setSelected(hit);
    const origin = hit !== null ? shapes[hit] : undefined;
    if (hit !== null && origin) dragRef.current = { kind: "move", index: hit, from: p, origin: structuredClone(origin) };
  };

  const onMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toUnits(event);
    setHover(p);
    const drag = dragRef.current;
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    if (drag.kind === "circle") { drag.radius = distance(p, drag.centre); setHover({ ...p }); return; }
    const next = shapes.slice();
    const shape = next[drag.index];
    if (!shape) return;
    if (drag.kind === "move") {
      const dx = p.x - drag.from.x;
      const dy = p.y - drag.from.y;
      next[drag.index] = drag.origin.kind === "circle"
        ? { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy }
        : { kind: "polygon", points: drag.origin.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
    } else if (drag.kind === "vertex" && shape.kind === "polygon") {
      next[drag.index] = { kind: "polygon", points: shape.points.map((point, i) => (i === drag.vertex ? p : point)) };
    } else if (drag.kind === "radius" && shape.kind === "circle") {
      next[drag.index] = { ...shape, r: Math.max(0.02, distance(p, shape)) };
    }
    commit(next);
  };

  const onUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag?.kind === "circle" && drag.radius >= 0.02) {
      commit([...shapes, { kind: "circle", x: drag.centre.x, y: drag.centre.y, r: drag.radius }]);
      setSelected(shapes.length);
    }
  };

  // --- actions ------------------------------------------------------------------------
  const derive = (mode: "outline" | "circles") => {
    const mask = rasterizeHitMask(paint, MASK_EXTENT);
    if (!mask) return;
    const box = hitboxFromMask({ ...mask, threshold }, { mode, circles });
    commit(box?.shapes ?? []);
    setSelected(null);
    setDraft([]);
    setTool("select");
  };
  const deleteSelected = () => {
    if (selected === null) return;
    commit(shapes.filter((_, i) => i !== selected));
    setSelected(null);
  };
  const clear = () => { commit([]); setSelected(null); setDraft([]); };
  const save = () => onSave(normalizeHitbox({ shapes }));

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const typing = (event.target as HTMLElement).tagName === "INPUT";
    if (event.key === "Escape") { event.preventDefault(); if (draft.length) setDraft([]); else onCancel(); }
    else if (event.key === "Enter" && !typing) { event.preventDefault(); closeDraft(); }
    else if ((event.key === "Delete" || event.key === "Backspace") && !typing) { event.preventDefault(); if (draft.length) setDraft(draft.slice(0, -1)); else deleteSelected(); }
  };

  const counts = shapes.reduce((sum, shape) => ({ ...sum, [shape.kind]: (sum[shape.kind] ?? 0) + 1 }), {} as Record<string, number>);
  const summary = shapes.length
    ? [counts.polygon ? `${counts.polygon} POLYGON${counts.polygon === 1 ? "" : "S"}` : "", counts.circle ? `${counts.circle} CIRCLE${counts.circle === 1 ? "" : "S"}` : ""].filter(Boolean).join(" · ")
    : "NO SHAPES — APPLY TO USE THE CIRCLE";

  return <div className="studio-backdrop"><div className="sprite-studio hitbox-studio" role="dialog" aria-modal="true" aria-label="Hitbox editor" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}>
    <header>
      <div><span>HITBOX EDITOR{name ? ` — ${name.toUpperCase()}` : ""}</span><strong>{summary}</strong></div>
    </header>
    <div className="studio-toolbar">
      <div className="studio-tools">{(["select", "polygon", "circle"] as const).map((value) =>
        <button className={tool === value ? "active" : ""} type="button" onClick={() => { setTool(value); if (value !== "polygon") setDraft([]); }} key={value} aria-pressed={tool === value}>
          {value === "select" ? "Select" : value === "polygon" ? "Polygon" : "Circle"}
        </button>)}
      </div>
      {tool === "polygon" && <div className="studio-tools">
        <button type="button" onClick={closeDraft} disabled={draft.length < 3} title="Enter">Close polygon</button>
        <button type="button" onClick={() => setDraft(draft.slice(0, -1))} disabled={!draft.length} title="Backspace">Undo point</button>
      </div>}
      <label>Alpha threshold<input type="range" min={1} max={255} value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} /><span className="studio-readout">{threshold}</span></label>
      <label>Max circles<input type="number" min={1} max={48} value={circles} onChange={(event) => setCircles(Math.max(1, Math.min(48, Number(event.target.value) || 1)))} aria-label="Most circles to place" /></label>
      <div className="studio-tools">
        <button type="button" onClick={() => derive("outline")} title="Trace the art's outline as polygons">Auto outline</button>
        <button type="button" onClick={() => derive("circles")} title="Cover the art with circles that stay inside it">Auto circles</button>
      </div>
    </div>
    <div className="studio-canvas-wrap hitbox-canvas-wrap">
      <canvas
        ref={canvasRef}
        style={{ width: SIDE, height: SIDE }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => { if (!dragRef.current) setHover(null); }}
        aria-label="Hitbox over the sprite"
      />
      <p className="hitbox-help">
        {tool === "polygon" ? "Click to place corners. Click the first corner, or press Enter, to close the shape."
          : tool === "circle" ? "Drag from the centre outward."
          : "Click a shape to select it, drag to move it. Drag a corner, or a circle's edge handle, to reshape. Delete removes it."}
        {" "}The dashed ring is the circle this hitbox replaces.
      </p>
    </div>
    <CommitFooter onCancel={onCancel} onSave={save} saveLabel="Apply" left={<>
      <span className="studio-button-group">
        <button type="button" onClick={deleteSelected} disabled={selected === null}>Delete shape</button>
        <button type="button" onClick={clear} disabled={!shapes.length}>Clear all</button>
      </span>
    </>} />
  </div></div>;
}
