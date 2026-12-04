"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssetPoint, VectorShape, VectorSpriteAsset } from "@ccllc/arcade/shmup";
import { drawChecker, drawVectorShape } from "./render.js";
import { isEmptyShape, shapeBoundsHit } from "./vector.js";
import { editorBindings, useHistory, useKeymap } from "./hooks.js";
import { CommitFooter, NameField, titleCase, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
import { openSprite, saveSprite } from "./sprite-io.js";
import { makeId, type StudioProps } from "./types.js";

type VectorTool = "select" | "rect" | "ellipse" | "line" | "pen";

export function VectorEditor({ asset, onSave, onCancel }: StudioProps & { asset: VectorSpriteAsset }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<VectorSpriteAsset>(() => structuredClone(asset));
  const [tool, setTool] = useState<VectorTool>("select");
  const [fill, setFill] = useState("#6d2d48");
  const [stroke, setStroke] = useState("#ff8a75");
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [selected, setSelected] = useState<string | null>(null);
  const [start, setStart] = useState<AssetPoint | null>(null);
  const [preview, setPreview] = useState<VectorShape | null>(null);
  const [notice, setNotice] = useState("");
  const dirty = useDirty(draft);
  const save = () => onSave({ ...draft, name: draft.name.trim() || "Untitled Vector" });
  const cancel = useDirtyGuard({ dirty, name: draft.name, onCancel });
  useUnloadGuard(dirty);
  const history = useHistory<VectorSpriteAsset>(
    useCallback(() => structuredClone(asset), [asset]),
  );

  const commit = (shapes: VectorShape[]) => {
    setDraft((current) => {
      const next = { ...current, shapes };
      history.commit(next);
      return next;
    });
  };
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
    if (result.asset?.kind !== "vector") {
      setNotice(result.asset ? "THAT IS A RASTER SPRITE" : (result.error ?? "IMPORT FAILED").toUpperCase());
      return;
    }
    setDraft(result.asset);
    history.reset(result.asset);
    setSelected(null);
    setNotice("SPRITE IMPORTED");
  };
  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * draft.width, y: ((event.clientY - rect.top) / rect.height) * draft.height };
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
    const scaleX = rect.width / draft.width;
    const scaleY = rect.height / draft.height;
    draft.shapes.forEach((shape) => drawVectorShape(context, shape, { scaleX, scaleY }));
    if (preview) drawVectorShape(context, preview, { scaleX, scaleY });
    const active = draft.shapes.find((shape) => shape.id === selected);
    if (active) {
      context.strokeStyle = "#eaff62"; context.setLineDash([5, 4]);
      context.strokeRect(Math.min(active.x, active.x + active.w) * scaleX - 5, Math.min(active.y, active.y + active.h) * scaleY - 5, Math.abs(active.w) * scaleX + 10, Math.abs(active.h) * scaleY + 10);
    }
  }, [draft, preview, selected]);

  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = pointAt(event); event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "select") {
      const hit = [...draft.shapes].reverse().find((shape) => shapeBoundsHit(shape, point));
      setSelected(hit?.id ?? null); setStart(point); return;
    }
    setStart(point);
    const shape: VectorShape = { id: makeId(), type: tool === "pen" ? "path" : tool, x: point.x, y: point.y, w: 0, h: 0, fill, stroke, strokeWidth, rotation: 0, points: tool === "pen" ? [point] : undefined };
    setPreview(shape);
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!start) return; const point = pointAt(event);
    if (tool === "select" && selected) {
      const dx = point.x - start.x; const dy = point.y - start.y;
      const active = draft.shapes.find((shape) => shape.id === selected);
      setDraft((current) => ({ ...current, shapes: current.shapes.map((shape) => shape.id === selected || (active?.groupId && shape.groupId === active.groupId) ? { ...shape, x: shape.x + dx, y: shape.y + dy, points: shape.points?.map((entry) => ({ x: entry.x + dx, y: entry.y + dy })) } : shape) }));
      setStart(point); return;
    }
    if (!preview) return;
    setPreview((current) => current ? current.type === "path" ? { ...current, points: [...(current.points ?? []), point], w: point.x - current.x, h: point.y - current.y } : { ...current, w: point.x - start.x, h: point.y - start.y } : current);
  };
  const end = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === "select" && selected && start) commit(draft.shapes);
    // A press that never moved is not a shape. Committing it left a rectangle
    // of no size (or a path of one point) that draws nothing and still took a
    // layer and an undo step — one per stray click.
    else if (preview && !isEmptyShape(preview)) { commit([...draft.shapes, preview]); setSelected(preview.id); }
    setStart(null); setPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const updateSelected = (updater: (shape: VectorShape) => VectorShape) => { if (!selected) return; commit(draft.shapes.map((shape) => shape.id === selected ? updater(shape) : shape)); };
  const reorderSelected = (front: boolean) => {
    if (!selected) return;
    const active = draft.shapes.find((shape) => shape.id === selected); if (!active) return;
    commit(front ? [...draft.shapes.filter((shape) => shape.id !== selected), active] : [active, ...draft.shapes.filter((shape) => shape.id !== selected)]);
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const active = draft.shapes.find((shape) => shape.id === selected); if (!active) return;
    const copy = { ...structuredClone(active), id: makeId(), x: active.x + 8, y: active.y + 8, groupId: undefined };
    commit([...draft.shapes, copy]); setSelected(copy.id);
  };
  const groupWithPrevious = () => {
    if (!selected) return;
    const index = draft.shapes.findIndex((shape) => shape.id === selected); if (index <= 0) return;
    const groupId = draft.shapes[index]?.groupId ?? draft.shapes[index - 1]?.groupId ?? makeId();
    commit(draft.shapes.map((shape, shapeIndex) => shapeIndex === index || shapeIndex === index - 1 ? { ...shape, groupId } : shape));
  };

  return <div className="sprite-studio" role="dialog" aria-modal="true" aria-label="Vector sprite editor">
    <header><div><span>VECTOR SPRITE EDITOR</span><strong>SCALABLE ARTWORK</strong></div></header>
    <div className="studio-toolbar">
      <NameField value={draft.name} dirty={dirty} onChange={(value) => setDraft((current) => ({ ...current, name: value }))} /><label>Fill<input type="color" value={fill} onChange={(event) => setFill(event.target.value)} /></label><label>Stroke<input type="color" value={stroke} onChange={(event) => setStroke(event.target.value)} /></label><label>Width<input type="number" min="1" max="20" value={strokeWidth} onChange={(event) => setStrokeWidth(Number(event.target.value))} /></label>
      <div className="studio-tools">{(["select", "rect", "ellipse", "line", "pen"] as const).map((value) => <button className={tool === value ? "active" : ""} type="button" onClick={() => setTool(value)} key={value}>{titleCase(value)}</button>)}</div>
    </div>
    <div className="studio-layout"><div className="studio-canvas-wrap"><canvas ref={canvasRef} onPointerDown={begin} onPointerMove={move} onPointerUp={end} /></div><aside className="studio-layers"><strong>Layers</strong>{[...draft.shapes].reverse().map((shape, index) => <button className={selected === shape.id ? "active" : ""} type="button" onClick={() => setSelected(shape.id)} key={shape.id}>{draft.shapes.length - index}. {titleCase(shape.type)}</button>)}</aside></div>
    <CommitFooter onCancel={cancel} onSave={save} left={<><button type="button" onClick={undo} disabled={!history.canUndo}>Undo</button><button type="button" onClick={redo} disabled={!history.canRedo}>Redo</button><button type="button" disabled={!selected} onClick={() => { if (!selected) return; commit(draft.shapes.filter((shape) => shape.id !== selected)); setSelected(null); }}>Delete shape</button><button type="button" disabled={!selected} onClick={duplicateSelected}>Duplicate shape</button><button type="button" disabled={!selected} onClick={() => updateSelected((shape) => ({ ...shape, rotation: shape.rotation - 15 }))}>Rotate −</button><button type="button" disabled={!selected} onClick={() => updateSelected((shape) => ({ ...shape, rotation: shape.rotation + 15 }))}>Rotate +</button><button type="button" disabled={!selected} onClick={() => updateSelected((shape) => ({ ...shape, x: (draft.width - shape.w) / 2, y: (draft.height - shape.h) / 2 }))}>Center</button><button type="button" disabled={!selected} onClick={() => reorderSelected(false)}>Send back</button><button type="button" disabled={!selected} onClick={() => reorderSelected(true)}>Bring front</button><button type="button" disabled={!selected} onClick={groupWithPrevious}>Group with previous</button><button type="button" disabled={!selected} onClick={() => updateSelected((shape) => ({ ...shape, groupId: undefined }))}>Ungroup</button><button type="button" onClick={() => { saveSprite(draft); setNotice("Exported"); }}>Export</button><button type="button" onClick={() => importRef.current?.click()}>Import…</button><input ref={importRef} className="hidden-input" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importSprite(file); event.target.value = ""; }} />{notice ? <span className="studio-notice">{notice}</span> : null}</>} />
  </div>;
}
