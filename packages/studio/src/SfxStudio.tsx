"use client";

// The sound-effect designer: sliders over a SfxDefinition, a waveform
// preview drawn from the exact samples @ccllc/arcade/sfx renders in a game,
// and a play button. The synth is entirely the arcade package's; this file
// owns nothing but the editing surface, the same division as the pattern
// designer beside it — whose chrome (and stylesheet classes) it deliberately
// wears.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  SFX_FIELD_LIST,
  SFX_NOISE_MODES,
  SFX_PRESETS,
  SFX_RANGES,
  SFX_WAVES,
  createSfxPlayer,
  createSfxPreset,
  defineSfxFormat,
  createSfxRenderer,
  mutateSfx,
  normalizeSfx,
  randomSfx,
  sfxFieldApplies,
  sfxToWav,
  type SfxDefinition,
  type SfxNoiseMode,
  type SfxPlayer,
  type SfxRenderer,
  type SfxWave,
} from "@ccllc/arcade/sfx";
import { Field, FontScaleControl, MenuButton, RangeControl, Toggle } from "./controls.js";
import { safeFilename } from "@ccllc/arcade/core";
import { editorBindings, useHistory, useKeymap, useStudioFontScale } from "./hooks.js";
import { CommitFooter, NameField, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
import { summarizeWaveform } from "./waveform.js";

type SfxStudioProps = {
  sound: SfxDefinition;
  onApply: (sound: SfxDefinition) => void;
  onCancel: () => void;
};

type SfxNumberKey = { [K in keyof SfxDefinition]: SfxDefinition[K] extends number ? K : never }[keyof SfxDefinition];

const SAMPLE_RATE = 44100;
const NES_DUTIES = [0.125, 0.25, 0.5, 0.75];

// The closest the timeline zooms: 32 samples across the canvas, where the
// staircase of the individual samples is already the whole picture and
// further magnification adds nothing.
const MIN_VIEW_SPAN = 32 / SAMPLE_RATE;

// Gridline steps the timeline chooses from, densest that stays readable.
const GRID_STEPS = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5];

// The instrument's own field table, by key. Label, step, precision, unit and
// the waveforms a control applies to all live beside the ranges in
// @ccllc/arcade/sfx, so this designer and Pinball's read one description of
// the same knob instead of each keeping their own.
const SFX_FIELD_BY_KEY = new Map(SFX_FIELD_LIST.map((field) => [field.key, field] as const));
const fieldFor = (key: string) => {
  const field = SFX_FIELD_BY_KEY.get(key);
  if (!field) throw new Error(`No sfx field named "${key}".`);
  return field;
};

/** One format instance: the tag is the identity, and download validates on the way out. */
const sfxFormat = defineSfxFormat();

const download = (body: BlobPart, type: string, filename: string) => {
  const blob = new Blob([body], { type });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
};

// Authoring-time entropy for the RANDOM and MUTATE buttons. The engine's own
// functions take the seed explicitly and stay pure; the chaos lives here.
const rollSeed = () => Math.floor(Math.random() * 2147483646) + 1;

export function SfxStudio({ sound: initialSound, onApply, onCancel }: SfxStudioProps) {
  const [sound, setSound] = useState(() => normalizeSfx(initialSound));
  const [autoPlay, setAutoPlay] = useState(true);
  const [fontScale, setFontScale] = useStudioFontScale();
  // The timeline's visible window, in seconds; null is the whole sound. In
  // seconds rather than samples so the window survives the document being
  // re-rendered longer or shorter mid-zoom — the draw clamps it to whatever
  // exists by then. Deliberately NOT reset when the sound changes: zooming
  // into the attack and then dragging a slider is how the attack gets tuned.
  const [view, setView] = useState<{ start: number; span: number } | null>(null);
  const [notice, setNotice] = useState("Sliders in, sound out");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const playerRef = useRef<SfxPlayer | null>(null);
  const history = useHistory<SfxDefinition>(
    useCallback(() => normalizeSfx(initialSound), [initialSound]),
  );
  const soundRef = useRef(sound);
  const autoPlayRef = useRef(autoPlay);
  const mountedRef = useRef(false);

  // The synth runs on a worker, not here.
  //
  // Rendering used to be a `useMemo` over `sound`, which put the whole synth
  // inside React's render pass: every slider movement paid for it before a
  // frame could be drawn, and the Explosion preset alone is ~3.7 ms against a
  // 16.6 ms frame. Dragging a slider on a long sound was visibly stepped.
  //
  // `createSfxRenderer` keeps only the newest request — the intermediate
  // positions of a drag resolve `null` and are discarded — so the cost of a
  // drag is one render, not one per pixel. The first render is synchronous on
  // purpose: a mount is not a drag, and it means the waveform is never blank.
  const rendererRef = useRef<SfxRenderer | null>(null);
  if (!rendererRef.current) rendererRef.current = createSfxRenderer({ sampleRate: SAMPLE_RATE });
  const [samples, setSamples] = useState<Float32Array>(
    () => rendererRef.current!.renderSync(normalizeSfx(initialSound)),
  );
  useEffect(() => () => { rendererRef.current?.destroy(); rendererRef.current = null; }, []);

  useEffect(() => {
    let live = true;
    void rendererRef.current?.render(sound).then((rendered) => {
      // `null` means a newer document overtook this one; its render is already
      // on its way and will arrive with the answer that matters.
      if (live && rendered) setSamples(rendered);
    });
    return () => { live = false; };
  }, [sound]);

  const peak = useMemo(() => {
    let value = 0;
    for (const sample of samples) value = Math.max(value, Math.abs(sample));
    return value;
  }, [samples]);

  useEffect(() => { soundRef.current = sound; }, [sound]);
  useEffect(() => { autoPlayRef.current = autoPlay; }, [autoPlay]);
  useEffect(() => () => { playerRef.current?.destroy(); playerRef.current = null; }, []);

  // Read by the once-registered timeline listeners, the same reason the
  // sound and auto-play flags are mirrored above. The view's ref is written
  // in the handler rather than mirrored from state by an effect: a trackpad
  // flick lands several wheel events inside one frame, and each must build
  // on the one before it — a mirror only catches up after the render, which
  // would collapse the whole burst into a single step.
  const viewRef = useRef(view);
  const samplesRef = useRef(samples);
  const dragRef = useRef<{ pointer: number; startX: number; viewStart: number; span: number } | null>(null);
  useEffect(() => { samplesRef.current = samples; }, [samples]);
  const applyView = useCallback((next: { start: number; span: number } | null) => {
    viewRef.current = next;
    setView(next);
  }, []);

  const play = useCallback(() => {
    if (!playerRef.current) playerRef.current = createSfxPlayer();
    const started = playerRef.current.play(soundRef.current);
    setNotice(started ? "PLAYED" : "AUDIO UNAVAILABLE HERE");
  }, []);

  // No coalesce key: useHistory derives one from what actually changed, so a
  // slider drag collapses to one undo step and a preset load does not.
  const commitSound = useCallback((next: SfxDefinition) => {
    const normalized = normalizeSfx(next);
    setSound(normalized);
    history.commit(normalized);
  }, [history]);

  const mutateSound = useCallback((mutator: (draft: SfxDefinition) => void) => {
    const next = structuredClone(soundRef.current);
    mutator(next);
    commitSound(next);
  }, [commitSound]);

  const undo = useCallback(() => {
    const entry = history.undo();
    if (entry) setSound(entry);
  }, [history]);
  const redo = useCallback(() => {
    const entry = history.redo();
    if (entry) setSound(entry);
  }, [history]);

  // Auto-audition: a moment after the document settles, play it. The delay is
  // what keeps a slider drag from machine-gunning forty variants.
  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    if (!autoPlayRef.current) return;
    const timer = window.setTimeout(play, 160);
    return () => window.clearTimeout(timer);
  }, [samples, play]);

  // The timeline's controls: wheel zooms about the cursor, drag pans,
  // double-click returns to the whole sound. Native listeners rather than
  // React's, because the wheel one must not be passive — React registers
  // wheel passively at the root, and a passive listener cannot stop the
  // page behind the modal from scrolling along with the zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const durationOf = () => samplesRef.current.length / SAMPLE_RATE;
    // The view, clamped to the sound that exists right now — the document
    // may have been re-rendered shorter since the window was chosen.
    const windowOf = () => {
      const duration = durationOf();
      const current = viewRef.current;
      if (!current || current.span >= duration) return { start: 0, span: duration, zoomed: false };
      return { start: Math.max(0, Math.min(current.start, duration - current.span)), span: current.span, zoomed: true };
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const duration = durationOf();
      if (rect.width < 2 || duration <= 0) return;
      const { start, span } = windowOf();
      // 2^(deltaY/300): a mouse notch (±100) is a crisp ×1.26 step, a
      // trackpad's small deltas glide. Line-mode deltas (Firefox) arrive
      // ~33x smaller, so they are scaled back up to pixel terms first.
      const delta = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? rect.height : 1);
      const nextSpan = Math.min(duration, Math.max(MIN_VIEW_SPAN, span * 2 ** (delta / 300)));
      if (nextSpan >= duration) { applyView(null); return; }
      // The moment under the cursor stays under the cursor.
      const frac = (event.clientX - rect.left) / rect.width;
      const anchor = start + frac * span;
      applyView({ start: Math.max(0, Math.min(anchor - frac * nextSpan, duration - nextSpan)), span: nextSpan });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const { start, span, zoomed } = windowOf();
      if (!zoomed) return;
      dragRef.current = { pointer: event.pointerId, startX: event.clientX, viewStart: start, span };
      // Capture is a nicety — it keeps a fast drag that leaves the canvas
      // delivering moves — and a pan should not die where it is refused.
      try { canvas.setPointerCapture(event.pointerId); } catch { /* panning works uncaptured */ }
      canvas.style.cursor = "grabbing";
    };
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointer) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2) return;
      const moved = ((event.clientX - drag.startX) / rect.width) * drag.span;
      const limit = Math.max(0, durationOf() - drag.span);
      applyView({ start: Math.max(0, Math.min(drag.viewStart - moved, limit)), span: drag.span });
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (dragRef.current?.pointer !== event.pointerId) return;
      dragRef.current = null;
      canvas.style.cursor = viewRef.current ? "grab" : "";
    };
    const onDoubleClick = () => applyView(null);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerEnd);
    canvas.addEventListener("pointercancel", onPointerEnd);
    canvas.addEventListener("dblclick", onDoubleClick);
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerEnd);
      canvas.removeEventListener("pointercancel", onPointerEnd);
      canvas.removeEventListener("dblclick", onDoubleClick);
    };
  }, [applyView]);

  // The waveform. Not an animation — one still picture per document and
  // view — so it draws on change and on resize and otherwise leaves the
  // main thread alone.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const context = canvas.getContext("2d");
      if (!context) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const pixelW = Math.max(1, Math.round(rect.width * dpr));
      const pixelH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== pixelW || canvas.height !== pixelH) { canvas.width = pixelW; canvas.height = pixelH; }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const width = rect.width;
      const height = rect.height;
      context.fillStyle = "#000";
      context.fillRect(0, 0, width, height);

      const durationSeconds = samples.length / SAMPLE_RATE;
      // Clamp the window to the sound that exists now, and fall open to the
      // whole of it when the window no longer means anything.
      const zoomed = view !== null && view.span < durationSeconds;
      const spanSeconds = zoomed ? view.span : durationSeconds;
      const startSeconds = zoomed ? Math.max(0, Math.min(view.start, durationSeconds - view.span)) : 0;
      canvas.style.cursor = zoomed ? (dragRef.current ? "grabbing" : "grab") : "";

      // Gridlines at whichever step keeps a readable number of them on
      // screen at this zoom; the caption names the step so the lines can be
      // read as a ruler and not just texture.
      const step = GRID_STEPS.find((candidate) => spanSeconds / candidate <= 15) ?? GRID_STEPS[GRID_STEPS.length - 1]!;
      context.fillStyle = "rgba(100,227,255,.07)";
      for (let index = Math.max(1, Math.ceil(startSeconds / step)); index * step < startSeconds + spanSeconds; index += 1) {
        context.fillRect((index * step - startSeconds) / spanSeconds * width, 0, 1, height);
      }
      context.fillStyle = "rgba(100,227,255,.18)";
      context.fillRect(0, height / 2, width, 1);

      // One filled envelope through every column's peak and trough instead
      // of a bar per column: the diagonals between columns are what the
      // rasteriser can antialias, where abutting 1px bars gave it nothing
      // but staircases. Columns at device-pixel density for the same
      // reason. The stroke rounds the outline off and is also what keeps
      // near-silence visible — a flat envelope fills nothing, but its
      // stroked centre line still reads.
      const middle = height / 2;
      const scale = height * 0.46;
      const columns = summarizeWaveform(samples, pixelW, {
        start: startSeconds * SAMPLE_RATE,
        end: (startSeconds + spanSeconds) * SAMPLE_RATE,
      });
      const stepX = width / columns.length;
      const path = new Path2D();
      for (let index = 0; index < columns.length; index += 1) {
        const x = (index + 0.5) * stepX;
        const y = middle - columns[index]!.max * scale;
        if (index === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      for (let index = columns.length - 1; index >= 0; index -= 1) {
        path.lineTo((index + 0.5) * stepX, middle - columns[index]!.min * scale);
      }
      path.closePath();
      context.fillStyle = "#64e3ff";
      context.strokeStyle = "#64e3ff";
      context.lineWidth = 1;
      context.lineJoin = "round";
      context.fill(path);
      context.stroke(path);

      context.fillStyle = "#95afbf";
      // The caption follows the TEXT picker like the DOM text around it; a
      // canvas never inherits a CSS variable, so the scale arrives as state.
      context.font = `${10 * fontScale}px ui-monospace`;
      const stepLabel = step >= 0.1 ? `${+step.toFixed(1)}s` : `${Math.round(step * 1000)}ms`;
      const caption = zoomed
        ? `${startSeconds.toFixed(3)}–${(startSeconds + spanSeconds).toFixed(3)}s of ${durationSeconds.toFixed(2)}s · gridlines every ${stepLabel} · double-click for all`
        : `${durationSeconds.toFixed(2)}s · gridlines every ${stepLabel}`;
      context.fillText(caption, 9, height - 9);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [samples, fontScale, view]);

  // One listener for the lifetime of the component, and the text-entry guard
  // comes from editor/keymap rather than being written out here. The old
  // version registered with no dependency array, so it tore the listener down
  // and re-added it on every render -- every frame of a slider drag.
  const dirty = useDirty(sound);
  const save = () => onApply(sound);
  const cancel = useDirtyGuard({ dirty, name: sound.name, onCancel });
  useUnloadGuard(dirty);
  useKeymap([
    ...editorBindings({ onCancel: cancel, undo, redo, save }),
    { code: "Space", label: "Play", run: play },
  ]);

  const importSound = async (file: File) => {
    try {
      commitSound(normalizeSfx(JSON.parse(await file.text())));
      setNotice("SOUND IMPORTED");
    } catch {
      setNotice("IMPORT FAILED — INVALID JSON");
    }
  };

  // Everything but the layout comes from the table. What used to be here was a
  // second copy of that metadata written out per call, which had already
  // drifted from Pinball's copy in three places before anyone compared them.
  // Which sliders sit side by side stays this designer's business.
  const slider = (key: SfxNumberKey) => {
    const field = fieldFor(key);
    const [min, max] = SFX_RANGES[key] ?? [0, 1, 0];
    return <RangeControl
      label={field.label.toUpperCase()}
      value={sound[key]} min={min} max={max}
      step={field.step} unit={field.unit ?? ""} decimals={field.decimals}
      onChange={(value) => mutateSound((draft) => { draft[key] = value; })} />;
  };

  const { canUndo, canRedo } = history;

  return <div className="pattern-studio-backdrop" role="dialog" aria-modal="true" aria-label="Sound Effect Designer" style={{ "--studio-font-scale": fontScale } as CSSProperties}>
    <div className="pattern-studio">
      <header className="pattern-studio-header">
        <div><span className="brand-mark">S</span><p><strong>SOUND EFFECT DESIGNER</strong><small>ATARI-2600-TO-NES SYNTH LAB</small></p></div>
        <NameField className="pattern-name" value={sound.name} dirty={dirty} onChange={(value) => mutateSound((draft) => { draft.name = value; })} />
        <div className="pattern-header-actions">
          <button type="button" onClick={undo} disabled={!canUndo}>Undo</button>
          <button type="button" onClick={redo} disabled={!canRedo}>Redo</button>
          {/* The ways out, in one menu: the sound's own file first, then the one for other programs. */}
          <MenuButton label="Export" title="Save the sound as a file: the sound itself, or its audio" items={[
            {
              label: "Sound file",
              hint: ".sfx.json",
              detail: "Every slider, to open here again or to play in a game",
              run: () => { sfxFormat.download(sfxFormat.parse(sound), sound.name); setNotice("Exported the sound file"); },
            },
            {
              label: "Audio",
              hint: ".wav",
              detail: "The sound as it plays now, for any other program",
              run: () => { download(sfxToWav(sound, { sampleRate: SAMPLE_RATE }), "audio/wav", safeFilename(sound.name, "sound", "wav")); setNotice("Exported WAV"); },
            },
          ]} />
          <button type="button" onClick={() => importRef.current?.click()}>Import…</button>
          <input ref={importRef} className="hidden-input" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importSound(file); event.target.value = ""; }} />
          <FontScaleControl value={fontScale} onChange={setFontScale} />
        </div>
      </header>

      <div className="pattern-studio-body">
        <aside className="pattern-control-panel">
          <section className="pattern-section">
            <div className="pattern-section-title"><h2>STARTING POINT</h2></div>
            <Field label="Preset"><select value="" onChange={(event) => { if (!event.target.value) return; commitSound(createSfxPreset(event.target.value, rollSeed())); setNotice(`Loaded ${event.target.value}`); }}><option value="">Custom / choose a preset…</option>{SFX_PRESETS.map((preset) => <option value={preset} key={preset}>{preset}</option>)}</select></Field>
            <div className="pattern-inline-actions">
              <button type="button" onClick={() => { commitSound(randomSfx(rollSeed())); setNotice("Rolled a new sound"); }}>Random</button>
              <button type="button" onClick={() => { commitSound(mutateSfx(sound, rollSeed())); setNotice("Mutated"); }}>Mutate</button>
            </div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>TONE</h2></div>
            <Field label="WAVE"><select value={sound.wave} onChange={(event) => mutateSound((draft) => { draft.wave = event.target.value as SfxWave; })}>{SFX_WAVES.map((wave) => <option value={wave} key={wave}>{wave.toUpperCase()}</option>)}</select></Field>
            {sfxFieldApplies(fieldFor("duty"), sound.wave) && <>
              {slider("duty")}
              {slider("dutySweep")}
              <div className="pattern-inline-actions">{NES_DUTIES.map((duty) => <button type="button" key={duty} onClick={() => mutateSound((draft) => { draft.duty = duty; })}>{duty * 100}%</button>)}</div>
              <p className="pattern-help">The four duty buttons are the NES's own square voices.</p>
            </>}
            {sfxFieldApplies(fieldFor("noiseMode"), sound.wave) && <>
              <Field label="LFSR MODE"><select value={sound.noiseMode} onChange={(event) => mutateSound((draft) => { draft.noiseMode = event.target.value as SfxNoiseMode; })}>{SFX_NOISE_MODES.map((mode) => <option value={mode} key={mode}>{mode.toUpperCase()}</option>)}</select></Field>
              <p className="pattern-help">Long is hiss; short is the 93-step metallic buzz. Pitch sets the shift-register clock.</p>
            </>}
            {sound.wave === "triangle" && <p className="pattern-help">The NES triangle: a 32-step staircase. The steps are the sound.</p>}
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>PITCH</h2></div>
            {slider("frequency")}
            <div className="pattern-grid">{slider("slide")}{slider("deltaSlide")}</div>
            {slider("minFrequency")}
            <div className="pattern-grid">{slider("vibratoDepth")}{slider("vibratoRate")}</div>
            <div className="pattern-grid">{slider("arpAmount")}{slider("arpTime")}</div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>ENVELOPE</h2></div>
            <div className="pattern-grid">{slider("attack")}{slider("sustain")}</div>
            <div className="pattern-grid">{slider("decay")}{slider("punch")}</div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>MOTION</h2></div>
            {slider("repeatRate")}
            <div className="pattern-grid">{slider("flangerOffset")}{slider("flangerSweep")}</div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>FILTERS</h2></div>
            {slider("lowPassCutoff")}
            <div className="pattern-grid">{slider("lowPassSweep")}{slider("resonance")}</div>
            <div className="pattern-grid">{slider("highPassCutoff")}{slider("highPassSweep")}</div>
          </section>

          <section className="pattern-section">
            <div className="pattern-section-title"><h2>GRIT &amp; OUTPUT</h2></div>
            <div className="pattern-grid">{slider("bitDepth")}{slider("sampleHold")}</div>
            {slider("volume")}
            <div className="pattern-grid">
              <Field label="Noise seed"><input type="number" min={1} value={sound.seed} onChange={(event) => mutateSound((draft) => { draft.seed = Number(event.target.value); })} /></Field>
              <div className="pattern-inline-actions"><button type="button" onClick={() => mutateSound((draft) => { draft.seed = rollSeed(); })}>Reroll seed</button></div>
            </div>
            <p className="pattern-help">Same document, same seed, same samples — on any machine. The seed only matters to noise.</p>
          </section>
        </aside>

        <section className="pattern-preview-panel">
          <div className="pattern-preview-toolbar">
            <button type="button" className="primary" onClick={play}>▶ Play</button>
            <Toggle label="Auto-play on change" checked={autoPlay} onChange={setAutoPlay} />
            <span className="pattern-preview-notice">{notice}</span>
          </div>
          <div className="pattern-canvas-wrap"><canvas ref={canvasRef} aria-label="Rendered waveform" title="Wheel zooms the timeline at the cursor · drag pans · double-click shows the whole sound" /></div>
          <div className="pattern-stats">
            <div><span>DURATION</span><strong>{(samples.length / SAMPLE_RATE).toFixed(2)}s</strong></div>
            <div><span>SAMPLES</span><strong>{samples.length.toLocaleString()}</strong></div>
            <div><span>PEAK</span><strong>{peak.toFixed(2)}</strong></div>
            <div><span>WAVE</span><strong>{sound.wave.toUpperCase()}</strong></div>
          </div>
        </section>
      </div>

      <CommitFooter className="pattern-studio-footer" onCancel={cancel} onSave={save} left={<p><strong>SHARED INSTRUMENT</strong><span>This preview draws the exact samples @ccllc/arcade/sfx renders in a game — space bar replays.</span></p>} />
    </div>
  </div>;
}
