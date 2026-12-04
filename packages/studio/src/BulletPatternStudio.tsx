"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  PATTERN_PRESETS,
  advanceBulletPattern,
  advancePatternProjectiles,
  createAutomation,
  createBulletPatternRuntime,
  createDefaultSpawn,
  createOscillator,
  createPatternPreset,
  estimateBulletPattern,
  normalizeBulletPattern,
  waveformValue,
  type AutomatablePatternTarget,
  type BulletPatternDefinition,
  type BulletPatternRuntime,
  type BulletPatternSpawn,
  type PatternOscillator,
  type PatternPresetName,
  type PatternProjectile,
  type PatternTarget,
  type PatternWaveform,
} from "@ccllc/arcade/shmup";
import { Field, FontScaleControl, RangeControl, Toggle } from "./controls.js";
import { editorBindings, useHistory, useKeymap, useStudioFontScale } from "./hooks.js";
import { CommitFooter, NameField, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";

type BulletPatternStudioProps = {
  pattern: BulletPatternDefinition;
  onApply: (pattern: BulletPatternDefinition) => void;
  onSaveComponent: (pattern: BulletPatternDefinition) => void;
  onCancel: () => void;
};

type SimulationState = {
  runtime: BulletPatternRuntime;
  projectiles: PatternProjectile[];
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const targetLabels: Record<PatternTarget, string> = {
  angle: "Firing angle",
  fireRate: "Fire rate",
  individualSpread: "Fan spread",
  totalSpread: "Array spread",
  bulletSpeed: "Bullet speed",
  bulletSize: "Bullet size",
  arrayDistance: "Array distance",
  x: "Emitter X",
  y: "Emitter Y",
};

const automationLabels: Record<AutomatablePatternTarget, string> = {
  x: "Emitter X",
  y: "Emitter Y",
  bulletsPerArray: "Bullets per array",
  totalArrays: "Total arrays",
  individualSpread: "Fan spread",
  totalSpread: "Array spread",
  arrayDistance: "Array distance",
  fireRate: "Fire rate",
  bulletSpeed: "Bullet speed",
  bulletSize: "Bullet size",
};

const automationDefaults: Record<AutomatablePatternTarget, [number, number]> = {
  x: [0, 960], y: [0, 540], bulletsPerArray: [1, 20], totalArrays: [1, 10],
  individualSpread: [0, 360], totalSpread: [-360, 360], arrayDistance: [0, 200],
  fireRate: [.1, 30], bulletSpeed: [40, 700], bulletSize: [1, 24],
};

function drawMarker(context: CanvasRenderingContext2D, spawn: BulletPatternSpawn, index: number) {
  if (spawn.marker.style === "none" || !spawn.enabled) return;
  context.save();
  context.globalAlpha = spawn.marker.alpha;
  context.fillStyle = spawn.marker.color;
  context.translate(spawn.x, spawn.y);
  const size = spawn.marker.size;
  context.beginPath();
  if (spawn.marker.style === "heart") {
    context.moveTo(0, size * .45); context.bezierCurveTo(-size, -size * .15, -size * .45, -size, 0, -size * .42); context.bezierCurveTo(size * .45, -size, size, -size * .15, 0, size * .45);
  } else if (spawn.marker.style === "triangle") {
    context.moveTo(-size * .75, -size * .65); context.lineTo(size * .8, 0); context.lineTo(-size * .75, size * .65); context.closePath();
  } else context.rect(-size / 2, -size / 2, size, size);
  context.fill();
  if (spawn.marker.showIdentifier) { context.globalAlpha = 1; context.fillStyle = "#06101b"; context.font = `700 ${Math.max(10, size * .55)}px ui-monospace`; context.textAlign = "center"; context.textBaseline = "middle"; context.fillText(String(index + 1), 0, 1); }
  context.restore();
}

function drawOscillatorGraph(context: CanvasRenderingContext2D, oscillator: PatternOscillator | undefined, width: number, height: number) {
  if (!oscillator) return;
  const graphW = Math.min(280, width * .32); const graphH = 68; const x = width - graphW - 18; const y = height - graphH - 18;
  context.fillStyle = "rgba(2,9,19,.86)"; context.fillRect(x, y, graphW, graphH);
  context.strokeStyle = "rgba(100,227,255,.18)"; context.strokeRect(x + .5, y + .5, graphW - 1, graphH - 1);
  context.strokeStyle = "rgba(234,255,98,.9)"; context.lineWidth = 1.5; context.beginPath();
  for (let pixel = 0; pixel < graphW; pixel += 2) {
    const phase = pixel / graphW * Math.PI * 4 * oscillator.direction + oscillator.phase * Math.PI / 180;
    const pointY = y + graphH / 2 - waveformValue(oscillator.waveform, phase) * graphH * .34;
    if (pixel === 0) context.moveTo(x + pixel, pointY); else context.lineTo(x + pixel, pointY);
  }
  context.stroke();
  context.fillStyle = "#95afbf"; context.font = "10px ui-monospace"; context.fillText(`${oscillator.name} · ${targetLabels[oscillator.target]}`, x + 9, y + 13);
}

/**
 * Which way the previewed emitter points. This used to be hard-coded to 180 --
 * facing left, aiming at a target parked on the left edge -- because patterns
 * arrived as an enemy feature and an enemy in a side-scroller faces the player
 * behind it. That made the preview quietly wrong for the other half of its
 * users: the engine default is baseAngle 0, a player weapon fires right, and a
 * pattern authored here pointed the opposite way the moment it was equipped.
 *
 * Right is the default because it is the engine convention (angle 0 is +x) and
 * the one an author is most often looking at. Left stays a click away, since
 * enemy patterns are still a real case and should be tuned facing the way they
 * will fire.
 */
export type PatternFacing = "right" | "left";

function previewContext(pattern: BulletPatternDefinition, facing: PatternFacing) {
  const rightward = facing === "right";
  return {
    origin: { x: pattern.playfield.width / 2, y: pattern.playfield.height / 2 },
    // The aim target sits downrange, so an "aimed" pattern points the same way
    // a fixed one does instead of doubling back across the field.
    target: { x: pattern.playfield.width * (rightward ? .84 : .16), y: pattern.playfield.height / 2 },
    rotation: rightward ? 0 : 180,
  };
}

function simulateTo(pattern: BulletPatternDefinition, seconds: number, facing: PatternFacing) {
  const simulation: SimulationState = { runtime: createBulletPatternRuntime(pattern), projectiles: [] };
  const dt = 1 / 90;
  let elapsed = 0;
  while (elapsed < seconds) {
    const step = Math.min(dt, seconds - elapsed);
    simulation.projectiles.push(...advanceBulletPattern(simulation.runtime, pattern, step, {
      ...previewContext(pattern, facing),
      maxProjectiles: pattern.projectileCap,
      currentProjectiles: simulation.projectiles.length,
    }));
    simulation.projectiles = advancePatternProjectiles(simulation.projectiles, step, { width: pattern.playfield.width, height: pattern.playfield.height });
    elapsed += step;
  }
  return simulation;
}

export function BulletPatternStudio({ pattern: initialPattern, onApply, onSaveComponent, onCancel }: BulletPatternStudioProps) {
  const [pattern, setPattern] = useState(() => normalizeBulletPattern(initialPattern));
  const [fontScale, setFontScale] = useStudioFontScale();
  const [activeSpawnId, setActiveSpawnId] = useState(() => initialPattern.spawns[0]?.id ?? "");
  const [advanced, setAdvanced] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [simulationSpeed, setSimulationSpeed] = useState(1);
  const [previewTime, setPreviewTime] = useState(0);
  const [trails, setTrails] = useState(false);
  const [isolatedOscillator, setIsolatedOscillator] = useState<string | null>(null);
  const [notice, setNotice] = useState("LIVE PREVIEW");
  const [facing, setFacing] = useState<PatternFacing>("right");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const history = useHistory<BulletPatternDefinition>(
    useCallback(() => normalizeBulletPattern(initialPattern), [initialPattern]),
  );
  const simulationRef = useRef<SimulationState>({ runtime: createBulletPatternRuntime(pattern), projectiles: [] });
  const patternRef = useRef(pattern);
  const playingRef = useRef(playing);
  const speedRef = useRef(simulationSpeed);
  const trailsRef = useRef(trails);
  const facingRef = useRef(facing);
  const isolatedRef = useRef(isolatedOscillator);

  const previewPattern = useMemo(() => {
    if (!isolatedOscillator) return pattern;
    const copy = structuredClone(pattern);
    copy.spawns = copy.spawns.map((spawn) => ({ ...spawn, oscillators: spawn.oscillators.map((oscillator) => ({ ...oscillator, enabled: oscillator.id === isolatedOscillator })) }));
    return copy;
  }, [isolatedOscillator, pattern]);
  const activeSpawn = pattern.spawns.find((spawn) => spawn.id === activeSpawnId) ?? pattern.spawns[0];
  const stats = useMemo(() => estimateBulletPattern(pattern), [pattern]);

  useEffect(() => { patternRef.current = previewPattern; simulationRef.current = { runtime: createBulletPatternRuntime(previewPattern), projectiles: [] }; const timer = window.setTimeout(() => setPreviewTime(0), 0); return () => window.clearTimeout(timer); }, [previewPattern]);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { speedRef.current = simulationSpeed; }, [simulationSpeed]);
  useEffect(() => { trailsRef.current = trails; }, [trails]);
  useEffect(() => { facingRef.current = facing; }, [facing]);
  useEffect(() => { isolatedRef.current = isolatedOscillator; }, [isolatedOscillator]);

  // No coalesce key at any call site: useHistory derives one from what
  // actually changed. This designer needed that most -- every mutation clones a
  // document holding up to six emitters of twelve oscillators each, and a drag
  // produced one clone per frame, all of them on the undo stack.
  const commitPattern = useCallback((next: BulletPatternDefinition) => {
    const normalized = normalizeBulletPattern(next);
    setPattern(normalized);
    history.commit(normalized);
  }, [history]);

  const mutatePattern = useCallback((mutator: (draft: BulletPatternDefinition) => void) => {
    const next = structuredClone(pattern);
    mutator(next);
    commitPattern(next);
  }, [commitPattern, pattern]);

  const mutateSpawn = useCallback((mutator: (spawn: BulletPatternSpawn) => void) => {
    mutatePattern((draft) => { const spawn = draft.spawns.find((entry) => entry.id === activeSpawn?.id); if (spawn) mutator(spawn); });
  }, [activeSpawn?.id, mutatePattern]);

  const mutateOscillator = useCallback((index: number, mutator: (oscillator: PatternOscillator) => void) => {
    mutateSpawn((spawn) => { const oscillator = spawn.oscillators[index]; if (oscillator) mutator(oscillator); });
  }, [mutateSpawn]);
  const swapOscillators = (index: number, other: number) => mutateSpawn((spawn) => {
    const one = spawn.oscillators[index]; const two = spawn.oscillators[other];
    if (one && two) { spawn.oscillators[index] = two; spawn.oscillators[other] = one; }
  });

  const undo = useCallback(() => {
    const entry = history.undo();
    if (entry) setPattern(entry);
  }, [history]);
  const redo = useCallback(() => {
    const entry = history.redo();
    if (entry) setPattern(entry);
  }, [history]);

  const restart = useCallback(() => {
    simulationRef.current = { runtime: createBulletPatternRuntime(patternRef.current), projectiles: [] };
    setPreviewTime(0); setNotice("SIMULATION RESTARTED");
  }, []);

  const seek = useCallback((seconds: number) => {
    const next = simulateTo(patternRef.current, seconds, facingRef.current);
    simulationRef.current = next; setPreviewTime(next.runtime.time); setPlaying(false); setNotice(`SCRUBBED TO ${seconds.toFixed(1)}s`);
  }, []);

  useEffect(() => {
    let frame = 0; let last = performance.now(); let stateUpdateAt = 0;
    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) { frame = requestAnimationFrame(render); return; }
      const context = canvas.getContext("2d"); if (!context) return;
      const rect = canvas.getBoundingClientRect(); const dpr = Math.max(1, window.devicePixelRatio || 1);
      const pixelW = Math.max(1, Math.round(rect.width * dpr)); const pixelH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== pixelW || canvas.height !== pixelH) { canvas.width = pixelW; canvas.height = pixelH; }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const width = rect.width; const height = rect.height; const current = patternRef.current;
      const dt = Math.min(.05, (now - last) / 1000) * speedRef.current; last = now;
      if (playingRef.current) {
        const emitted = advanceBulletPattern(simulationRef.current.runtime, current, dt, {
          ...previewContext(current, facingRef.current),
          maxProjectiles: current.projectileCap,
          currentProjectiles: simulationRef.current.projectiles.length,
        });
        simulationRef.current.projectiles.push(...emitted);
        simulationRef.current.projectiles = advancePatternProjectiles(simulationRef.current.projectiles, dt, { width: current.playfield.width, height: current.playfield.height });
        if (now - stateUpdateAt > 100) { setPreviewTime(simulationRef.current.runtime.time); stateUpdateAt = now; }
      }
      context.clearRect(0, 0, width, height); context.fillStyle = current.playfield.margin; context.fillRect(0, 0, width, height);
      const scale = Math.min(width / current.playfield.width, height / current.playfield.height); const playW = current.playfield.width * scale; const playH = current.playfield.height * scale; const ox = (width - playW) / 2; const oy = (height - playH) / 2;
      context.save(); context.translate(ox, oy); context.scale(scale, scale); context.fillStyle = current.playfield.background; context.fillRect(0, 0, current.playfield.width, current.playfield.height); context.beginPath(); context.rect(0, 0, current.playfield.width, current.playfield.height); context.clip();
      if (current.playfield.stars) {
        for (let index = 0; index < 90; index += 1) { const sx = (index * 149 + (current.playfield.scroll === "horizontal" ? -simulationRef.current.runtime.time * (8 + index % 12) : 0)) % current.playfield.width; const sy = (index * 83 + (current.playfield.scroll === "vertical" ? simulationRef.current.runtime.time * (7 + index % 9) : 0)) % current.playfield.height; context.globalAlpha = .18 + index % 5 * .1; context.fillStyle = index % 7 ? "#87b8d5" : "#eaff62"; context.fillRect((sx + current.playfield.width) % current.playfield.width, (sy + current.playfield.height) % current.playfield.height, index % 9 === 0 ? 2 : 1, 1); }
      }
      context.globalAlpha = 1;
      if (trailsRef.current) { context.lineWidth = 1; for (const bullet of simulationRef.current.projectiles) { context.strokeStyle = `${bullet.color}66`; context.beginPath(); context.moveTo(bullet.x, bullet.y); context.lineTo(bullet.x - bullet.vx * .13, bullet.y - bullet.vy * .13); context.stroke(); } }
      for (const bullet of simulationRef.current.projectiles) { context.fillStyle = bullet.color; context.shadowColor = bullet.color; context.shadowBlur = bullet.radius * 1.8; context.beginPath(); context.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2); context.fill(); }
      context.shadowBlur = 0; current.spawns.forEach((spawn, index) => drawMarker(context, spawn, index));
      context.fillStyle = "rgba(100,227,255,.8)"; context.beginPath(); context.arc(current.playfield.width * .16, current.playfield.height / 2, 7, 0, Math.PI * 2); context.strokeStyle = "#64e3ff"; context.lineWidth = 2; context.stroke();
      context.restore();
      drawOscillatorGraph(context, current.spawns.flatMap((spawn) => spawn.oscillators).find((oscillator) => oscillator.id === isolatedRef.current) ?? activeSpawn?.oscillators[0], width, height);
      context.fillStyle = "rgba(2,9,19,.82)"; context.fillRect(12, 12, 244, 48); context.fillStyle = "#eaff62"; context.font = "700 12px ui-monospace"; context.fillText(`${simulationRef.current.projectiles.length} LIVE · ${simulationRef.current.runtime.dropped} CAPPED`, 23, 31); context.fillStyle = "#7e9caf"; context.font = "11px ui-monospace"; context.fillText(`${stats.bulletsPerSecond.toFixed(0)} BULLETS/SEC · ${simulationRef.current.runtime.time.toFixed(1)}s`, 23, 49);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [activeSpawn?.oscillators, stats.bulletsPerSecond]);

  // One listener for the component's lifetime, with the Ctrl-means-Cmd rule
  // and the text-entry guard coming from editor/keymap instead of being
  // written out here for the second time. The old version had no dependency
  // array, so it re-registered on every render -- during a drag, every frame.
  const dirty = useDirty(pattern);
  const save = () => onApply(pattern);
  const cancel = useDirtyGuard({ dirty, name: pattern.name, onCancel });
  useUnloadGuard(dirty);
  useKeymap([
    ...editorBindings({ onCancel: cancel, undo, redo, save }),
    { code: "Space", label: "Play/pause", run: () => setPlaying((value) => !value) },
  ]);

  const exportPattern = () => {
    const blob = new Blob([JSON.stringify(pattern, null, 2)], { type: "application/json" }); const anchor = document.createElement("a"); anchor.href = URL.createObjectURL(blob); anchor.download = `${pattern.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "bullet-pattern"}.json`; anchor.click(); URL.revokeObjectURL(anchor.href); setNotice("PATTERN EXPORTED");
  };
  const importPattern = async (file: File) => {
    try { const next = normalizeBulletPattern(JSON.parse(await file.text())); commitPattern(next); setActiveSpawnId(next.spawns[0]?.id ?? ""); setNotice("PATTERN IMPORTED"); } catch { setNotice("IMPORT FAILED — INVALID PATTERN"); }
  };

  if (!activeSpawn) return null;
  const { canUndo, canRedo } = history;
  const arrayCount = clamp(Math.round(activeSpawn.totalArrays), 1, 10);

  return <div className="pattern-studio-backdrop" role="dialog" aria-modal="true" aria-label="Bullet Hell Pattern Designer" style={{ "--studio-font-scale": fontScale } as CSSProperties}>
    <div className="pattern-studio">
      <header className="pattern-studio-header">
        <div><span className="brand-mark">B</span><p><strong>BULLET HELL DESIGNER</strong><small>DETERMINISTIC MODULATED EMITTER LAB</small></p></div>
        <NameField className="pattern-name" value={pattern.name} dirty={dirty} onChange={(value) => mutatePattern((draft) => { draft.name = value; })} />
        <div className="pattern-header-actions"><button type="button" onClick={undo} disabled={!canUndo}>Undo</button><button type="button" onClick={redo} disabled={!canRedo}>Redo</button><button type="button" onClick={exportPattern}>Export</button><button type="button" onClick={() => importRef.current?.click()}>Import…</button><input ref={importRef} className="hidden-input" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importPattern(file); event.target.value = ""; }} /><FontScaleControl value={fontScale} onChange={setFontScale} /></div>
      </header>

      <div className="pattern-studio-body">
        <aside className="pattern-control-panel">
          <div className="pattern-mode-tabs"><button type="button" className={!advanced ? "active" : ""} onClick={() => setAdvanced(false)}>Basic</button><button type="button" className={advanced ? "active" : ""} onClick={() => setAdvanced(true)}>Advanced</button></div>
          <section className="pattern-section">
            <div className="pattern-section-title"><h2>STARTING PATTERN</h2></div>
            <Field label="Preset"><select value="" onChange={(event) => { if (!event.target.value) return; const next = createPatternPreset(event.target.value as PatternPresetName); commitPattern(next); setActiveSpawnId(next.spawns[0]?.id ?? ""); setNotice(`${event.target.value.toUpperCase()} LOADED`); }}><option value="">CUSTOM / CHOOSE PRESET…</option>{PATTERN_PRESETS.map((preset) => <option value={preset} key={preset}>{preset.toUpperCase()}</option>)}</select></Field>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>EMITTERS <small>{pattern.spawns.length}/6</small></h2><button type="button" disabled={pattern.spawns.length >= 6} onClick={() => mutatePattern((draft) => { const spawn = createDefaultSpawn(draft.spawns.length, draft.playfield.width, draft.playfield.height); spawn.enabled = true; draft.spawns.push(spawn); setActiveSpawnId(spawn.id); })}>+ ADD</button></div>
            <div className="emitter-tabs">{pattern.spawns.map((spawn, index) => <button type="button" className={spawn.id === activeSpawn.id ? "active" : ""} onClick={() => setActiveSpawnId(spawn.id)} key={spawn.id}><i className={spawn.enabled ? "enabled" : ""} />{index + 1}</button>)}</div>
            <Field label="NAME"><input value={activeSpawn.name} onChange={(event) => mutateSpawn((spawn) => { spawn.name = event.target.value; })} /></Field>
            <div className="pattern-inline-actions"><Toggle label="ENABLED" checked={activeSpawn.enabled} onChange={(value) => mutateSpawn((spawn) => { spawn.enabled = value; })} /><button type="button" onClick={() => mutatePattern((draft) => { if (draft.spawns.length >= 6) return; const source = draft.spawns.find((spawn) => spawn.id === activeSpawn.id)!; const copy = structuredClone(source); copy.id = `spawn-${Math.random().toString(36).slice(2, 8)}`; copy.name += " Copy"; copy.oscillators = copy.oscillators.map((oscillator) => ({ ...oscillator, id: `osc-${Math.random().toString(36).slice(2, 8)}` })); draft.spawns.push(copy); setActiveSpawnId(copy.id); })}>DUPLICATE</button><button type="button" disabled={pattern.spawns.length === 1} onClick={() => mutatePattern((draft) => { draft.spawns = draft.spawns.filter((spawn) => spawn.id !== activeSpawn.id); setActiveSpawnId(draft.spawns[0]?.id ?? ""); })}>DELETE</button></div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>PRIMARY FIRE</h2></div>
            <div className="pattern-grid"><Field label="AIM MODE"><select value={activeSpawn.aimMode} onChange={(event) => mutateSpawn((spawn) => { spawn.aimMode = event.target.value as BulletPatternSpawn["aimMode"]; })}><option value="fixed">FIXED</option><option value="aimed">AIM AT TARGET</option><option value="radial">RADIAL</option></select></Field><Field label="PROJECTILE"><select value={activeSpawn.bulletSprite} onChange={(event) => mutateSpawn((spawn) => { spawn.bulletSprite = event.target.value as BulletPatternSpawn["bulletSprite"]; })}><option value="bolt">BOLT</option><option value="plasma">PLASMA</option></select></Field></div>
            <RangeControl label="BASE ANGLE" value={activeSpawn.baseAngle} min={-360} max={360} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.baseAngle = value; })} />
            <div className="pattern-grid"><RangeControl label="POSITION X" value={activeSpawn.x} min={0} max={pattern.playfield.width} unit="u" onChange={(value) => mutateSpawn((spawn) => { spawn.x = value; })} /><RangeControl label="POSITION Y" value={activeSpawn.y} min={0} max={pattern.playfield.height} unit="u" onChange={(value) => mutateSpawn((spawn) => { spawn.y = value; })} /></div>
            <div className="pattern-grid"><RangeControl label="BULLETS / ARRAY" value={activeSpawn.bulletsPerArray} min={1} max={20} onChange={(value) => mutateSpawn((spawn) => { spawn.bulletsPerArray = value; })} /><RangeControl label="TOTAL ARRAYS" value={activeSpawn.totalArrays} min={1} max={10} onChange={(value) => mutateSpawn((spawn) => { spawn.totalArrays = value; })} /></div>
            <RangeControl label="INDIVIDUAL ARRAY SPREAD" value={activeSpawn.individualSpread} min={0} max={360} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.individualSpread = value; })} />
            <RangeControl label="TOTAL ARRAY SPREAD" value={activeSpawn.totalArraySpread} min={-360} max={360} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.totalArraySpread = value; })} />
            <RangeControl label="ARRAY DISTANCE" value={activeSpawn.arrayDistance} min={0} max={200} unit="u" onChange={(value) => mutateSpawn((spawn) => { spawn.arrayDistance = value; })} />
            <div className="pattern-grid"><RangeControl label="FIRE RATE" value={activeSpawn.fireRate} min={.1} max={30} step={.1} unit="/s" onChange={(value) => mutateSpawn((spawn) => { spawn.fireRate = value; })} /><RangeControl label="BULLET SPEED" value={activeSpawn.bulletSpeed} min={20} max={900} unit="u/s" onChange={(value) => mutateSpawn((spawn) => { spawn.bulletSpeed = value; })} /></div>
            <div className="pattern-grid"><RangeControl label="BULLET SIZE" value={activeSpawn.bulletSize} min={1} max={24} step={.5} unit="px" onChange={(value) => mutateSpawn((spawn) => { spawn.bulletSize = value; })} /><RangeControl label="POWER" value={activeSpawn.bulletPower} min={1} max={500} step={10} onChange={(value) => mutateSpawn((spawn) => { spawn.bulletPower = value; })} /></div>
          </section>

          <section className="pattern-section oscillator-section">
            <div className="pattern-section-title"><h2>OSCILLATOR STACK <small>{activeSpawn.oscillators.length}</small></h2><button type="button" disabled={activeSpawn.oscillators.length >= 12} onClick={() => mutateSpawn((spawn) => { spawn.oscillators.push(createOscillator(spawn.oscillators.length)); })}>+ LAYER</button></div>
            <p className="pattern-help">Oscillators add together. Different periods create evolving interference patterns.</p>
            {activeSpawn.oscillators.map((oscillator, index) => <div className={`oscillator-card ${!oscillator.enabled ? "muted" : ""} ${isolatedOscillator === oscillator.id ? "isolated" : ""}`} key={oscillator.id}>
              <div className="oscillator-head"><button type="button" className="oscillator-grip" title="Layer order">{String(index + 1).padStart(2, "0")}</button><input value={oscillator.name} onChange={(event) => mutateOscillator(index, (entry) => { entry.name = event.target.value; })} /><button type="button" className={oscillator.enabled ? "active" : ""} onClick={() => mutateOscillator(index, (entry) => { entry.enabled = !entry.enabled; })}>{oscillator.enabled ? "ON" : "OFF"}</button><button type="button" className={isolatedOscillator === oscillator.id ? "solo active" : "solo"} onClick={() => setIsolatedOscillator((value) => value === oscillator.id ? null : oscillator.id)}>S</button></div>
              <div className="pattern-grid"><Field label="MODULATES"><select value={oscillator.target} onChange={(event) => mutateOscillator(index, (entry) => { entry.target = event.target.value as PatternTarget; })}>{Object.entries(targetLabels).map(([value, label]) => <option value={value} key={value}>{label.toUpperCase()}</option>)}</select></Field><Field label="WAVEFORM"><select value={oscillator.waveform} onChange={(event) => mutateOscillator(index, (entry) => { entry.waveform = event.target.value as PatternWaveform; })}><option value="sine">SINE</option><option value="triangle">TRIANGLE</option><option value="saw">SAWTOOTH</option><option value="square">SQUARE</option></select></Field></div>
              <RangeControl label="AMPLITUDE" value={oscillator.amplitude} min={-360} max={360} step={.5} onChange={(value) => mutateOscillator(index, (entry) => { entry.amplitude = value; })} />
              <div className="pattern-grid"><RangeControl label="PERIOD" value={oscillator.period} min={.05} max={12} step={.05} unit="s" onChange={(value) => mutateOscillator(index, (entry) => { entry.period = value; })} /><RangeControl label="PHASE" value={oscillator.phase} min={0} max={360} unit="°" onChange={(value) => mutateOscillator(index, (entry) => { entry.phase = value; })} /></div>
              <div className="oscillator-actions"><button type="button" onClick={() => mutateOscillator(index, (entry) => { entry.direction = entry.direction === 1 ? -1 : 1; })}>DIRECTION {oscillator.direction === 1 ? "↻" : "↺"}</button><button type="button" disabled={index === 0} onClick={() => swapOscillators(index, index - 1)}>↑</button><button type="button" disabled={index === activeSpawn.oscillators.length - 1} onClick={() => swapOscillators(index, index + 1)}>↓</button><button type="button" onClick={() => mutateSpawn((spawn) => { const source = spawn.oscillators[index]; if (!source) return; const copy = { ...source, id: `osc-${Math.random().toString(36).slice(2, 8)}`, name: `${source.name} Copy` }; spawn.oscillators.splice(index + 1, 0, copy); })}>DUP</button><button type="button" onClick={() => mutateSpawn((spawn) => { spawn.oscillators.splice(index, 1); })}>×</button></div>
            </div>)}
          </section>

          {advanced && <>
            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>SPIN DYNAMICS</h2><span>ADVANCED</span></div>
              <RangeControl label="CURRENT SPIN SPEED / SPAWN" value={activeSpawn.spinSpeed} min={-120} max={120} step={.1} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.spinSpeed = value; })} />
              <div className="pattern-grid"><RangeControl label="FORWARD ACCEL / SPAWN" value={activeSpawn.spinAccelerationForward} min={0} max={5} step={.1} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.spinAccelerationForward = value; })} /><RangeControl label="REVERSE ACCEL / SPAWN" value={activeSpawn.spinAccelerationReverse} min={-5} max={0} step={.1} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.spinAccelerationReverse = value; })} /></div>
              <RangeControl label="MAX SPIN SPEED" value={activeSpawn.maxSpinSpeed} min={0} max={120} step={.5} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.maxSpinSpeed = value; })} /><Toggle label="REVERSE AT SPIN LIMIT" checked={activeSpawn.reverseAtLimit} onChange={(value) => mutateSpawn((spawn) => { spawn.reverseAtLimit = value; })} />
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>PROJECTILE PHYSICS</h2><span>ADVANCED</span></div>
              <div className="pattern-grid"><RangeControl label="ACCELERATION" value={activeSpawn.bulletAcceleration} min={-300} max={600} step={5} unit="u/s²" onChange={(value) => mutateSpawn((spawn) => { spawn.bulletAcceleration = value; })} /><RangeControl label="LIFETIME" value={activeSpawn.bulletLifetime} min={.5} max={30} step={.5} unit="s" onChange={(value) => mutateSpawn((spawn) => { spawn.bulletLifetime = value; })} /></div>
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>PARAMETER AUTOMATION</h2><span>ADVANCED</span></div><p className="pattern-help">Smoothly automate any reference-style parameter between a minimum and maximum.</p>
              {(Object.keys(automationLabels) as AutomatablePatternTarget[]).map((target) => { const automation = activeSpawn.automations[target] ?? createAutomation(...automationDefaults[target]); return <div className={`automation-row ${automation.enabled ? "active" : ""}`} key={target}><Toggle label={automationLabels[target].toUpperCase()} checked={automation.enabled} onChange={(value) => mutateSpawn((spawn) => { spawn.automations[target] = { ...(spawn.automations[target] ?? createAutomation(...automationDefaults[target])), enabled: value }; })} />{automation.enabled && <div className="automation-controls"><div className="pattern-grid"><label>MIN<input type="number" value={automation.min} onChange={(event) => mutateSpawn((spawn) => { spawn.automations[target] = { ...automation, min: Number(event.target.value) }; })} /></label><label>MAX<input type="number" value={automation.max} onChange={(event) => mutateSpawn((spawn) => { spawn.automations[target] = { ...automation, max: Number(event.target.value) }; })} /></label></div><RangeControl label="SPEED" value={automation.speed} min={.01} max={10} step={.01} unit="Hz" onChange={(value) => mutateSpawn((spawn) => { spawn.automations[target] = { ...automation, speed: value }; })} /><div className="pattern-grid"><Field label="WAVE"><select value={automation.waveform} onChange={(event) => mutateSpawn((spawn) => { spawn.automations[target] = { ...automation, waveform: event.target.value as PatternWaveform }; })}><option value="sine">SINE</option><option value="triangle">TRIANGLE</option><option value="saw">SAW</option><option value="square">SQUARE</option></select></Field><label>PHASE<input type="number" min="0" max="360" value={automation.phase} onChange={(event) => mutateSpawn((spawn) => { spawn.automations[target] = { ...automation, phase: Number(event.target.value) }; })} /></label></div></div>}</div>; })}
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>PER-ARRAY OVERRIDES</h2><span>ADVANCED</span></div>
              <Toggle label="PER-ARRAY BULLET SIZES" checked={activeSpawn.perArraySizesEnabled} onChange={(value) => mutateSpawn((spawn) => { spawn.perArraySizesEnabled = value; })} /><Toggle label="PER-ARRAY BULLET SPEEDS" checked={activeSpawn.perArraySpeedsEnabled} onChange={(value) => mutateSpawn((spawn) => { spawn.perArraySpeedsEnabled = value; })} />
              <div className="array-override-grid">{Array.from({ length: arrayCount }, (_, index) => <div className="array-override" key={index}><strong>ARRAY {index + 1}</strong><label>COLOR<input type="color" value={activeSpawn.arrayColors[index] ?? activeSpawn.arrayColors[0] ?? "#ffffff"} onChange={(event) => mutateSpawn((spawn) => { while (spawn.arrayColors.length <= index) spawn.arrayColors.push(spawn.arrayColors[0] ?? "#ffffff"); spawn.arrayColors[index] = event.target.value; })} /></label>{activeSpawn.perArraySizesEnabled && <label>SIZE<input type="number" min="1" max="30" step=".5" value={activeSpawn.arraySizes[index] ?? activeSpawn.bulletSize} onChange={(event) => mutateSpawn((spawn) => { while (spawn.arraySizes.length <= index) spawn.arraySizes.push(spawn.bulletSize); spawn.arraySizes[index] = Number(event.target.value); })} /></label>}{activeSpawn.perArraySpeedsEnabled && <label>SPEED<input type="number" min="1" max="1200" value={activeSpawn.arraySpeeds[index] ?? activeSpawn.bulletSpeed} onChange={(event) => mutateSpawn((spawn) => { while (spawn.arraySpeeds.length <= index) spawn.arraySpeeds.push(spawn.bulletSpeed); spawn.arraySpeeds[index] = Number(event.target.value); })} /></label>}</div>)}</div>
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>SECONDARY PATTERN FIRE</h2><span>ADVANCED</span></div>
              <Toggle label="ENABLE SECONDARY FIRE" checked={activeSpawn.secondary.enabled} onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.enabled = value; })} />
              {activeSpawn.secondary.enabled && <><div className="pattern-grid"><Field label="MODE"><select value={activeSpawn.secondary.mode} onChange={(event) => mutateSpawn((spawn) => { spawn.secondary.mode = event.target.value as BulletPatternSpawn["secondary"]["mode"]; })}><option value="overlay">OVERLAY PRIMARY + SECONDARY</option><option value="replace">SECONDARY ONLY</option></select></Field><Field label="SHAPE"><select value={activeSpawn.secondary.shape} onChange={(event) => mutateSpawn((spawn) => { spawn.secondary.shape = event.target.value as BulletPatternSpawn["secondary"]["shape"]; })}><option value="none">NONE</option><option value="circle">CIRCLE BURST</option><option value="star">STAR BURST</option><option value="heart">HEART BURST</option></select></Field></div>
                <div className="pattern-grid"><RangeControl label="BURST RATE" value={activeSpawn.secondary.fireRate} min={.1} max={10} step={.1} unit="/s" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.fireRate = value; })} /><RangeControl label="PATTERN DENSITY" value={activeSpawn.secondary.density} min={8} max={256} onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.density = value; })} /></div>
                <div className="pattern-grid"><RangeControl label="INITIAL ANGLE" value={activeSpawn.secondary.baseAngle} min={0} max={360} unit="°" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.baseAngle = value; })} /><RangeControl label="SHAPE SPIN" value={activeSpawn.secondary.spin} min={-360} max={360} unit="°/s" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.spin = value; })} /></div>
                <Toggle label="TWIRL BULLETS WHILE EXPANDING" checked={activeSpawn.secondary.twirl} onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.twirl = value; })} />
                <div className="pattern-grid"><RangeControl label="BULLET SPEED" value={activeSpawn.secondary.speed} min={10} max={600} step={5} unit="u/s" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.speed = value; })} /><RangeControl label="BULLET SIZE" value={activeSpawn.secondary.size} min={1} max={30} step={.5} unit="px" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.size = value; })} /></div>
                <div className="pattern-grid"><Field label="BULLET COLOR"><input type="color" value={activeSpawn.secondary.color} onChange={(event) => mutateSpawn((spawn) => { spawn.secondary.color = event.target.value; })} /></Field><RangeControl label="LIFETIME" value={activeSpawn.secondary.lifetime} min={.5} max={30} step={.5} unit="s" onChange={(value) => mutateSpawn((spawn) => { spawn.secondary.lifetime = value; })} /></div></>}
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>ENEMY MARKER</h2><span>ADVANCED</span></div>
              <div className="pattern-grid"><Field label="STYLE"><select value={activeSpawn.marker.style} onChange={(event) => mutateSpawn((spawn) => { spawn.marker.style = event.target.value as BulletPatternSpawn["marker"]["style"]; })}><option value="none">NONE</option><option value="square">SQUARE</option><option value="heart">HEART</option><option value="triangle">TRIANGLE</option></select></Field><Field label="COLOR"><input type="color" value={activeSpawn.marker.color} onChange={(event) => mutateSpawn((spawn) => { spawn.marker.color = event.target.value; })} /></Field></div>
              <div className="pattern-grid"><RangeControl label="SIZE" value={activeSpawn.marker.size} min={5} max={200} unit="px" onChange={(value) => mutateSpawn((spawn) => { spawn.marker.size = value; })} /><RangeControl label="ALPHA" value={activeSpawn.marker.alpha * 100} min={1} max={100} unit="%" onChange={(value) => mutateSpawn((spawn) => { spawn.marker.alpha = value / 100; })} /></div><Toggle label="SHOW IDENTIFIER" checked={activeSpawn.marker.showIdentifier} onChange={(value) => mutateSpawn((spawn) => { spawn.marker.showIdentifier = value; })} />
            </section>

            <section className="pattern-section advanced-section"><div className="pattern-section-title"><h2>PLAYFIELD & SAFETY</h2><span>ADVANCED</span></div>
              <div className="pattern-grid"><RangeControl label="WIDTH" value={pattern.playfield.width} min={320} max={1920} unit="px" onChange={(value) => mutatePattern((draft) => { draft.playfield.width = value; })} /><RangeControl label="HEIGHT" value={pattern.playfield.height} min={240} max={1080} unit="px" onChange={(value) => mutatePattern((draft) => { draft.playfield.height = value; })} /></div>
              <div className="pattern-grid"><Field label="BACKGROUND"><input type="color" value={pattern.playfield.background} onChange={(event) => mutatePattern((draft) => { draft.playfield.background = event.target.value; })} /></Field><Field label="MARGINS"><input type="color" value={pattern.playfield.margin} onChange={(event) => mutatePattern((draft) => { draft.playfield.margin = event.target.value; })} /></Field></div>
              <div className="pattern-grid"><Field label="STAR SCROLL"><select value={pattern.playfield.scroll} onChange={(event) => mutatePattern((draft) => { draft.playfield.scroll = event.target.value as BulletPatternDefinition["playfield"]["scroll"]; })}><option value="none">NONE</option><option value="horizontal">HORIZONTAL</option><option value="vertical">VERTICAL</option></select></Field><Field label="RANDOM SEED"><input type="number" value={pattern.seed} onChange={(event) => mutatePattern((draft) => { draft.seed = Number(event.target.value); })} /></Field></div>
              <Toggle label="SCROLLING STARS" checked={pattern.playfield.stars} onChange={(value) => mutatePattern((draft) => { draft.playfield.stars = value; })} />
              <RangeControl label="PROJECTILE CAP" value={pattern.projectileCap} min={100} max={10000} step={100} onChange={(value) => mutatePattern((draft) => { draft.projectileCap = value; })} />
            </section>
          </>}
        </aside>

        <section className="pattern-preview-panel">
          <div className="pattern-preview-toolbar"><button type="button" className="primary" onClick={() => setPlaying((value) => !value)}>{playing ? "Ⅱ PAUSE" : "▶ PLAY"}</button><button type="button" onClick={restart}>↺ RESTART</button><button type="button" onClick={() => { setPlaying(false); const next = simulationRef.current; const dt = 1 / 30; next.projectiles.push(...advanceBulletPattern(next.runtime, patternRef.current, dt, { ...previewContext(patternRef.current, facingRef.current), currentProjectiles: next.projectiles.length })); next.projectiles = advancePatternProjectiles(next.projectiles, dt, { width: patternRef.current.playfield.width, height: patternRef.current.playfield.height }); setPreviewTime(next.runtime.time); }}>STEP</button><Field label="FACING"><select value={facing} onChange={(event) => setFacing(event.target.value as PatternFacing)}><option value="right">RIGHT (PLAYER)</option><option value="left">LEFT (ENEMY)</option></select></Field><Field label="SPEED"><select value={simulationSpeed} onChange={(event) => setSimulationSpeed(Number(event.target.value))}><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></Field><Toggle label="TRAILS" checked={trails} onChange={setTrails} /><span className="pattern-preview-notice">{notice}</span></div>
          <div className="pattern-canvas-wrap"><canvas ref={canvasRef} aria-label="Live bullet pattern preview" /></div>
          <div className="pattern-timeline"><span>0s</span><input type="range" min="0" max="20" step=".1" value={Math.min(20, previewTime)} onChange={(event) => seek(Number(event.target.value))} aria-label="Preview time" /><strong>{previewTime.toFixed(1)}s</strong><span>20s</span></div>
          <div className="pattern-stats"><div><span>BULLETS / SECOND</span><strong>{stats.bulletsPerSecond.toFixed(0)}</strong></div><div><span>EST. MAX LIVE</span><strong>{stats.maximumConcurrent}</strong></div><div><span>PROJECTILE CAP</span><strong>{pattern.projectileCap}</strong></div><div><span>ACTIVE EMITTERS</span><strong>{pattern.spawns.filter((spawn) => spawn.enabled).length}</strong></div>{stats.warning && <p>⚠ {stats.warning}</p>}</div>
        </section>
      </div>

      <CommitFooter className="pattern-studio-footer" onCancel={cancel} onSave={save} left={<><p><strong>SHARED SIMULATION</strong><span>This preview and Starline gameplay run the same deterministic emitter engine.</span></p><button type="button" onClick={() => onSaveComponent(pattern)}>Add to components</button></>} />
    </div>
  </div>;
}
