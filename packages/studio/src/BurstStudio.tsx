"use client";

import { FontScaleControl } from "./controls.js";

// Shared layer editor derived from Starline's BurstDesigner. The arcade emitter
// drives both previews, so authors see the same frames their games will render.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BURST_LAYER_KINDS, burstPresetNames, createBurstPreset, normalizeBurst, normalizeBurstLayer,
  burstDuration, burstFrameAt, drawBurst, type BurstDefinition, type BurstLayer, type BurstLayerKind } from "@ccllc/arcade/burst";
import { useHistory, useKeymap, useStudioFontScale, editorBindings } from "./hooks.js";
import { makeId } from "./types.js";

type FieldRow = {
  key: keyof BurstLayer;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  kinds?: readonly BurstLayerKind[];
};

const MOVERS = ["spark", "smoke", "shard"] as const;

const FIELDS: readonly FieldRow[] = [
  { key: "count", label: "COUNT", min: 1, max: 80, step: 1, kinds: MOVERS },
  { key: "speed", label: "SPEED", min: 0, max: 600, step: 10, unit: "u/s", kinds: MOVERS },
  { key: "speedVary", label: "SPEED VARY", min: 0, max: 1, step: 0.05, kinds: MOVERS },
  { key: "spread", label: "SPREAD", min: 0, max: 6.2832, step: 0.1, unit: "rad", kinds: MOVERS },
  { key: "angle", label: "AIM", min: 0, max: 6.2832, step: 0.1, unit: "rad", kinds: MOVERS },
  { key: "gravity", label: "GRAVITY", min: -300, max: 600, step: 10, kinds: MOVERS },
  { key: "drag", label: "DRAG", min: 0, max: 6, step: 0.1, kinds: MOVERS },
  { key: "spin", label: "SPIN", min: 0, max: 12, step: 0.5, kinds: ["shard"] },
  { key: "size", label: "SIZE", min: 0.5, max: 60, step: 0.5 },
  { key: "sizeEnd", label: "SIZE END", min: 0, max: 90, step: 0.5 },
  { key: "life", label: "LIFE", min: 0.05, max: 2, step: 0.05, unit: "s" },
  { key: "lifeVary", label: "LIFE VARY", min: 0, max: 1, step: 0.05, kinds: MOVERS },
  { key: "delay", label: "DELAY", min: 0, max: 1, step: 0.05, unit: "s" },
  { key: "hold", label: "HOLD", min: 0, max: 1, step: 0.05 },
];

const applies = (row: FieldRow, kind: BurstLayerKind) => !row.kinds || row.kinds.includes(kind);


export interface BurstStudioProps { burst: BurstDefinition; onApply(burst: BurstDefinition): void; onCancel(): void }

export function BurstStudio({ burst: initial, onApply, onCancel }: BurstStudioProps) {
  const [burst, setBurst] = useState(() => normalizeBurst(initial));
  const [fontScale, setFontScale] = useStudioFontScale();
  const [selected, setSelected] = useState(0);
  const [discarding, setDiscarding] = useState(false);
  const history = useHistory(() => normalizeBurst(initial));
  const dialog = useRef<HTMLDialogElement>(null);
  const smooth = useRef<HTMLCanvasElement>(null), pixel = useRef<HTMLCanvasElement>(null);
  const [grid, setGrid] = useState(3);
  const layer = burst.layers[Math.min(selected, burst.layers.length - 1)];
  const change = (next: BurstDefinition) => { const normalized = normalizeBurst(next); history.commit(normalized); setBurst(normalized); };
  const patch = (value: Partial<BurstLayer>) => change({ ...burst, layers: burst.layers.map((entry) => entry.id === layer?.id ? { ...entry, ...value } : entry) });
  const cancel = () => { if (JSON.stringify(burst) !== JSON.stringify(normalizeBurst(initial))) setDiscarding(true); else onCancel(); };
  const undo = () => { const next = history.undo(); if (next) setBurst(next); };
  const redo = () => { const next = history.redo(); if (next) setBurst(next); };
  useKeymap(editorBindings({ onCancel: cancel, undo, redo, save: () => onApply(burst) }));
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let frame = 0; const started = performance.now();
    const draw = (now: number) => {
      const time = ((now - started) / 1000) % (burstDuration(burst) + 0.6);
      for (const [canvas, pixelGrid] of [[smooth.current, 0], [pixel.current, grid]] as const) {
        if (!canvas) continue;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(260 * dpr)) { canvas.width = Math.round(260 * dpr); canvas.height = Math.round(200 * dpr); }
        const ctx = canvas.getContext("2d")!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#0b161d"; ctx.fillRect(0, 0, 260, 200); ctx.save(); ctx.translate(130, 100);
        const scale = Math.min(1, 90 / Math.max(1, burst.reach));
        drawBurst(ctx, burstFrameAt(burst, time), { scale, pixelGrid, palette: burst.palette }); ctx.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw); return () => cancelAnimationFrame(frame);
  }, [burst, grid]);
  return <dialog ref={dialog} className="burst-studio" style={{ "--studio-font-scale": fontScale } as CSSProperties} aria-label="Explosion designer" onCancel={(event) => { event.preventDefault(); cancel(); }}>
    <header><h2>Explosion designer</h2><FontScaleControl value={fontScale} onChange={setFontScale} /><label>Name<input value={burst.name} maxLength={80} onChange={(event) => change({ ...burst, name: event.target.value })} /></label>
      <label>Preset<select defaultValue="" onChange={(event) => { const preset = createBurstPreset(event.target.value); change({ ...preset, id: burst.id, name: burst.name }); setSelected(0); }}><option value="" disabled>Choose preset</option>{burstPresetNames().map((name) => <option key={name}>{name}</option>)}</select></label></header>
    <div className="burst-studio-body"><section><div className="burst-previews"><figure><canvas ref={smooth} /><figcaption>Smooth</figcaption></figure><figure><canvas ref={pixel} /><figcaption>Pixel grid</figcaption></figure></div>
      <label>Preview grid<input type="range" min={1} max={8} value={grid} onChange={(event) => setGrid(Number(event.target.value))} />{grid}px</label>
      <p>Both previews use the game's emitter. Choose the saved rendering style in the explosion library.</p>
      <div className="burst-layer-list">{burst.layers.map((entry, index) => <button key={entry.id} aria-pressed={entry.id === layer?.id} onClick={() => setSelected(index)}>{index + 1}. {entry.kind}</button>)}</div>
      <button disabled={burst.layers.length >= 16} onClick={() => { change({ ...burst, layers: [...burst.layers, { ...normalizeBurstLayer({ kind: "spark" }), id: makeId() }] }); setSelected(burst.layers.length); }}>Add layer</button>
      <button disabled={!layer} onClick={() => { change({ ...burst, layers: burst.layers.filter((entry) => entry.id !== layer?.id) }); setSelected(0); }}>Delete layer</button>
      <label>Camera shake<input type="number" min={0} max={30} step={0.5} value={burst.shake} onChange={(event) => change({ ...burst, shake: Number(event.target.value) })} /></label>
      <label>Preview reach<input type="number" min={16} max={512} value={burst.reach} onChange={(event) => change({ ...burst, reach: Number(event.target.value) })} /></label>
    </section><section className="burst-layer-fields">{layer && <><label>Layer kind<select value={layer.kind} onChange={(event) => patch({ kind: event.target.value as BurstLayerKind })}>{BURST_LAYER_KINDS.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
      {FIELDS.filter((row) => applies(row, layer.kind)).map((row) => <label key={row.key}>{row.label}<input type="range" min={row.min} max={row.max} step={row.step} value={Number(layer[row.key])} onChange={(event) => patch({ [row.key]: Number(event.target.value) })} /><output>{Number(layer[row.key]).toFixed(row.step < 1 ? 2 : 0)} {row.unit}</output></label>)}
      <label>Start color<input type="color" value={layer.colorFrom} onChange={(event) => patch({ colorFrom: event.target.value })} /></label><label>End color<input type="color" value={layer.colorTo} onChange={(event) => patch({ colorTo: event.target.value })} /></label>
    </>}</section></div>
    <footer><button onClick={undo} disabled={!history.canUndo}>Undo</button><button onClick={redo} disabled={!history.canRedo}>Redo</button><button onClick={cancel}>Cancel</button><button onClick={() => onApply(burst)}>Save explosion</button></footer>
    {discarding && <div className="burst-discard" role="alert"><p>Discard changes to {burst.name}?</p><button onClick={onCancel}>Discard changes</button><button onClick={() => setDiscarding(false)}>Keep editing</button></div>}
  </dialog>;
}
