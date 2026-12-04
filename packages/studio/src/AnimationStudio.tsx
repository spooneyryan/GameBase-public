"use client";

// The animation designer: a timeline over an AnimationSet — named clips,
// frames with durations and flips, three loop modes, and a live preview
// playing through the exact `clipFrameAt` arithmetic the game runs. The
// document is @ccllc/arcade/sprite's; this file owns nothing but the
// editing surface, the same division as every designer beside it.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  clipDuration,
  clipForState,
  clipFrameAt,
  normalizeAnimationSet,
  type AnimationClip,
  type AnimationMode,
  type AnimationSet,
  type SpriteAsset,
} from "@ccllc/arcade/sprite";
import { drawChecker, drawSpriteAsset } from "./render.js";
import { Field } from "./controls.js";
import { decodePicture, pictureToAnimation } from "./image.js";
import { makeId } from "./types.js";
import { editorBindings, useKeymap } from "./hooks.js";
import { CommitFooter, NameField, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";

export interface AnimationStudioProps {
  set: AnimationSet;
  /** The assets frames may reference — the game's library, handed in. */
  assets: SpriteAsset[];
  onSave: (set: AnimationSet) => void;
  onCancel: () => void;
  /**
   * Accept assets this editor produced, if the host is willing to hold
   * them. Optional, and importing a GIF is offered only when it is given:
   * this designer owns nothing but the editing surface, and an animated
   * GIF arrives as frames that have to become assets somewhere. A host
   * that cannot take new assets simply does not pass this and does not
   * get the button, rather than getting a button that half works.
   */
  onImportAssets?: (assets: SpriteAsset[]) => void;
  /**
   * The states this host's characters can be in, offered when binding one.
   * A game knows its own vocabulary -- `runnjump` hands out idle, walk,
   * jump, fall, duck, climb, swim, dash, wall and dead -- and an editor
   * that hard-coded one game's list would be teaching every other game the
   * wrong words. Suggestions only: any name can be typed.
   */
  states?: string[];
}

const MODES: AnimationMode[] = ["loop", "once", "pingpong"];

/** Two frames traded, without mutating the list the draft still holds. */
function swap<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const moved = next[from];
  const displaced = next[to];
  if (!moved || !displaced) return list;
  next[from] = displaced;
  next[to] = moved;
  return next;
}

/** What a host gets when it names no states of its own. */
const SUGGESTED_STATES = [
  "idle", "walk", "run", "jump", "fall", "duck", "climb", "swim",
  "dash", "wall", "hurt", "attack", "dead",
];

export function AnimationStudio({
  set, assets, onSave, onCancel, onImportAssets, states = SUGGESTED_STATES,
}: AnimationStudioProps) {
  // A set authored before bindings existed has no `states` at all, and this
  // editor is where one gets them -- so fill the fields rather than running
  // the whole document through `normalizeAnimationSet`, which would drop the
  // frameless clip somebody is halfway through building.
  const [draft, setDraft] = useState<AnimationSet>(() => {
    const copy = structuredClone(set);
    return { ...copy, states: copy.states ?? {}, fallback: copy.fallback ?? "" };
  });
  const [clipIndex, setClipIndex] = useState(0);
  const [notice, setNotice] = useState("");
  const [newState, setNewState] = useState("");
  const stateListId = useId();
  const dirty = useDirty(draft);
  const save = () => onSave(normalizeAnimationSet(draft));
  const cancel = useDirtyGuard({ dirty, name: draft.name, onCancel });
  useUnloadGuard(dirty);
  useKeymap(editorBindings({ onCancel: cancel, save }));
  const gifRef = useRef<HTMLInputElement>(null);
  const clip = draft.clips[Math.min(clipIndex, draft.clips.length - 1)] ?? null;
  const assetById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  /** Which states send a character to the clip currently on screen. */
  const playsFor = clip
    ? Object.entries(draft.states).filter(([, bound]) => bound === clip.id || bound === clip.name).map(([state]) => state)
    : [];

  /** Bind the state being typed to the clip on screen. */
  const addState = () => {
    const name = newState.trim().slice(0, 40);
    if (!name || !clip) return;
    bindState(name, clip.id);
    setNewState("");
  };

  const patchClip = (patch: Partial<AnimationClip>) => {
    if (!clip) return;
    const clips = draft.clips.slice();
    clips[clipIndex] = { ...clip, ...patch };
    setDraft({ ...draft, clips });
  };

  /** A GIF's frames, as image assets and a clip that plays them. */
  const importGif = async (file: File) => {
    if (!onImportAssets) return;
    try {
      const picture = await decodePicture(file);
      const stem = file.name.replace(/\.[a-z0-9]+$/i, "") || "imported";
      const { assets: frames, clip: imported } = pictureToAnimation(picture, stem, makeId);
      onImportAssets(frames);
      setDraft((current) => ({ ...current, clips: [...current.clips, imported] }));
      setClipIndex(draft.clips.length);
      setNotice(`IMPORTED ${frames.length} FRAME${frames.length === 1 ? "" : "S"}`);
    } catch (error) {
      setNotice((error as Error)?.message?.toUpperCase() ?? "THAT FILE DID NOT DECODE");
    }
  };

  /** Bind a state to a clip, or unbind it when the clip is "". */
  const bindState = (state: string, clipId: string) => {
    const next = { ...draft.states };
    if (clipId) next[state] = clipId;
    else delete next[state];
    setDraft({ ...draft, states: next });
  };

  const renameState = (from: string, to: string) => {
    const trimmed = to.trim().slice(0, 40);
    if (!trimmed || trimmed === from || trimmed in draft.states) return;
    const next: Record<string, string> = {};
    // Rebuilt in order rather than deleted and re-added, so renaming the
    // third row does not send it to the bottom of the table.
    for (const [state, clip] of Object.entries(draft.states)) next[state === from ? trimmed : state] = clip;
    setDraft({ ...draft, states: next });
  };

  /** Every frame the same length: what a walk cycle wants, in one move. */
  const setEveryDuration = (duration: number) => {
    if (!clip || !Number.isFinite(duration)) return;
    patchClip({ frames: clip.frames.map((entry) => ({ ...entry, duration })) });
  };

  /** One frame per sprite, in the order the host lists them. */
  const framesFromAllSprites = () => {
    if (!clip || assets.length === 0) return;
    patchClip({
      frames: assets.map((asset) => ({ assetId: asset.id, duration: 0.12, flipX: false, flipY: false })),
    });
  };

  const duplicateClip = () => {
    if (!clip) return;
    const copy: AnimationClip = { ...structuredClone(clip), id: makeId(), name: `${clip.name} copy` };
    const clips = [...draft.clips, copy];
    setDraft({ ...draft, clips });
    setClipIndex(clips.length - 1);
  };

  const addClip = () => {
    const fallback = assets[0]?.id ?? "";
    const clips = [...draft.clips, {
      id: makeId(),
      name: `clip ${draft.clips.length + 1}`,
      mode: "loop" as AnimationMode,
      frames: fallback ? [{ assetId: fallback, duration: 0.15, flipX: false, flipY: false }] : [],
    }];
    setDraft({ ...draft, clips });
    setClipIndex(clips.length - 1);
  };

  // -- the preview: the same arithmetic the game runs, on the wall clock --
  const previewRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !clip || clip.frames.length === 0) return;
    const context = canvas.getContext("2d")!;
    let raf = 0;
    const startedAt = performance.now();
    const draw = (now: number) => {
      const time = (now - startedAt) / 1000;
      const frame = clip.frames[clipFrameAt(clip, time)];
      const asset = frame ? assetById.get(frame.assetId) : undefined;
      context.setTransform(1, 0, 0, 1, 0, 0);
      drawChecker(context, canvas.width, canvas.height);
      if (asset && frame) {
        // `drawSpriteAsset` centres on the current origin, so translating to
        // the middle of the canvas is the whole of the positioning. There used
        // to be a second translate of -extent/2 here, which is what a caller
        // does when the origin is a corner -- it put every preview half a
        // sprite up and to the left, hard against the top edge.
        context.save();
        context.translate(canvas.width / 2, canvas.height / 2);
        context.scale(frame.flipX ? -1 : 1, frame.flipY ? -1 : 1);
        drawSpriteAsset(context, asset, Math.min(canvas.width, canvas.height) * 0.9);
        context.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [clip, assetById]);

  return (
    <div className="studio-backdrop">
      <div className="sprite-studio anim-studio">
        <header>
          <div>
            <span>ANIMATION</span>
            <strong>{draft.clips.length} clips · {Object.keys(draft.states).length} states · {assets.length} sprites on hand</strong>
          </div>
          <div style={{ flexDirection: "row", gap: 6 }}>
            <NameField value={draft.name} dirty={dirty} onChange={(value) => setDraft({ ...draft, name: value })} />
          </div>
        </header>

        <div className="studio-toolbar">
          <div className="studio-tools" role="tablist" aria-label="Clips">
            {draft.clips.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                className={index === clipIndex ? "active" : ""}
                onClick={() => setClipIndex(index)}
              >{entry.name}</button>
            ))}
            <button type="button" onClick={addClip}>+ Clip</button>
            {onImportAssets ? <button type="button" onClick={() => gifRef.current?.click()}>Import GIF…</button> : null}
            <input
              ref={gifRef}
              className="hidden-input"
              type="file"
              accept="image/gif,.gif"
              onChange={(event) => { const file = event.target.files?.[0]; if (file) void importGif(file); event.target.value = ""; }}
            />
          </div>
          {notice ? <p className="studio-notice">{notice}</p> : null}
          {clip && (
            <>
              <Field label="Name">
                <input value={clip.name} onChange={(event) => patchClip({ name: event.target.value })} />
              </Field>
              <Field label="Mode">
                <select value={clip.mode} onChange={(event) => patchClip({ mode: event.target.value as AnimationMode })}>
                  {MODES.map((mode) => <option key={mode}>{mode}</option>)}
                </select>
              </Field>
              <label>cycle<span className="anim-cycle">{clipDuration(clip).toFixed(2)}s</span></label>
              <button type="button" onClick={duplicateClip}>Duplicate clip</button>
              <button
                type="button"
                onClick={() => {
                  const clips = draft.clips.filter((_, index) => index !== clipIndex);
                  const states = Object.fromEntries(
                    // A binding to the clip being deleted is dropped here
                    // rather than left dangling: the document keeps unknown
                    // references on purpose, but a deletion the author just
                    // made is not "unknown", it is done.
                    Object.entries(draft.states).filter(([, bound]) => bound !== clip.id && bound !== clip.name),
                  );
                  setDraft({ ...draft, clips, states, fallback: draft.fallback === clip.id ? "" : draft.fallback });
                  setClipIndex(Math.max(0, clipIndex - 1));
                }}
              >Delete clip</button>
            </>
          )}
        </div>

        <div className="studio-layout anim-layout">
          <div className="anim-frames">
            {!clip && <p className="anim-empty">No clips yet — add one.</p>}
            {clip && clip.frames.map((frame, index) => (
              <div key={index} className="anim-frame">
                <FramePreview asset={assetById.get(frame.assetId)} flipX={frame.flipX} flipY={frame.flipY} />
                <select
                  aria-label={`Frame ${index + 1} sprite`}
                  value={frame.assetId}
                  onChange={(event) => patchClip({
                    frames: clip.frames.map((entry, at) => at === index ? { ...entry, assetId: event.target.value } : entry),
                  })}
                >
                  {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
                </select>
                <input
                  aria-label={`Frame ${index + 1} seconds`}
                  type="number" min={1 / 240} max={10} step={0.05} value={frame.duration}
                  onChange={(event) => patchClip({
                    frames: clip.frames.map((entry, at) => at === index ? { ...entry, duration: Number(event.target.value) || entry.duration } : entry),
                  })}
                />
                <div className="anim-actions">
                <button
                  type="button" title="Mirror this frame left to right"
                  aria-label={`Frame ${index + 1} mirror horizontally`}
                  aria-pressed={frame.flipX === true}
                  onClick={() => patchClip({
                    frames: clip.frames.map((entry, at) => at === index ? { ...entry, flipX: !entry.flipX } : entry),
                  })}
                >⇄</button>
                <button
                  type="button" title="Mirror this frame top to bottom"
                  aria-label={`Frame ${index + 1} mirror vertically`}
                  aria-pressed={frame.flipY === true}
                  onClick={() => patchClip({
                    frames: clip.frames.map((entry, at) => at === index ? { ...entry, flipY: !entry.flipY } : entry),
                  })}
                >⇅</button>
                <button
                  type="button" title="Move this frame earlier"
                  aria-label={`Move frame ${index + 1} earlier`}
                  disabled={index === 0}
                  onClick={() => patchClip({ frames: swap(clip.frames, index, index - 1) })}
                >↑</button>
                <button
                  type="button" title="Move this frame later"
                  aria-label={`Move frame ${index + 1} later`}
                  disabled={index === clip.frames.length - 1}
                  onClick={() => patchClip({ frames: swap(clip.frames, index, index + 1) })}
                >↓</button>
                <button
                  type="button" title="Duplicate this frame"
                  aria-label={`Duplicate frame ${index + 1}`}
                  onClick={() => patchClip({
                    frames: [...clip.frames.slice(0, index + 1), { ...frame }, ...clip.frames.slice(index + 1)],
                  })}
                >⧉</button>
                <button type="button" title="Remove this frame" aria-label={`Remove frame ${index + 1}`} onClick={() => patchClip({ frames: clip.frames.filter((_, at) => at !== index) })}>×</button>
                </div>
              </div>
            ))}
            {clip && (
              <div className="anim-add">
                <button
                  type="button"
                  onClick={() => patchClip({
                    frames: [...clip.frames, {
                      assetId: clip.frames[clip.frames.length - 1]?.assetId ?? assets[0]?.id ?? "",
                      duration: 0.15, flipX: false, flipY: false,
                    }],
                  })}
                >+ Frame</button>
                <button
                  type="button" disabled={assets.length === 0}
                  title="Replace the frames with one per sprite, in order"
                  onClick={framesFromAllSprites}
                >One per sprite</button>
                <label className="anim-every">
                  EVERY FRAME
                  <input
                    aria-label="Seconds for every frame"
                    type="number" min={1 / 240} max={10} step={0.01}
                    value={clip.frames[0]?.duration ?? 0.12}
                    onChange={(event) => setEveryDuration(Number(event.target.value))}
                  />
                  s
                </label>
              </div>
            )}
          </div>
          <aside className="anim-side">
            <span className="anim-title">PREVIEW — the game's own arithmetic</span>
            <canvas className="anim-preview" ref={previewRef} width={200} height={200} />

            <span className="anim-title">STATES — what the character plays when</span>
            {Object.keys(draft.states).length === 0 && (
              <p className="anim-empty">
                No bindings. A state with none still finds a clip of its own name, so a clip called
                <em> walk </em> already answers for <em>walk</em>; bind one when the clip is called
                something else.
              </p>
            )}
            <div className="anim-states">
            {Object.entries(draft.states).map(([state, bound]) => {
              const target = draft.clips.find((entry) => entry.id === bound || entry.name === bound);
              return (
                <div key={state} className="anim-state">
                  <input
                    aria-label={`State ${state} name`}
                    defaultValue={state}
                    onBlur={(event) => renameState(state, event.target.value)}
                  />
                  <select
                    aria-label={`Clip for ${state}`}
                    value={target?.id ?? ""}
                    onChange={(event) => bindState(state, event.target.value)}
                  >
                    {!target && <option value="">— missing: {bound} —</option>}
                    {draft.clips.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                  </select>
                  <button
                    type="button" title="Show this one in the preview"
                    aria-label={`Preview the clip for ${state}`}
                    disabled={!target}
                    onClick={() => setClipIndex(draft.clips.findIndex((entry) => entry.id === target?.id))}
                  >▶</button>
                  <button type="button" title="Unbind" aria-label={`Unbind ${state}`} onClick={() => bindState(state, "")}>×</button>
                </div>
              );
            })}
            </div>

            <div className="anim-bind">
              <input
                aria-label="New state name"
                list={stateListId}
                placeholder="state, e.g. walk"
                value={newState}
                onChange={(event) => setNewState(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addState(); } }}
              />
              <datalist id={stateListId}>
                {states.filter((name) => !(name in draft.states)).map((name) => <option key={name} value={name} />)}
              </datalist>
              <button type="button" disabled={!newState.trim() || !clip} onClick={addState}>Bind</button>
            </div>

            <label className="anim-fallback">
              FALLBACK
              <select
                aria-label="Clip for any state with no binding"
                value={draft.clips.find((entry) => entry.id === draft.fallback || entry.name === draft.fallback)?.id ?? ""}
                onChange={(event) => setDraft({ ...draft, fallback: event.target.value })}
              >
                <option value="">— none, draw nothing —</option>
                {draft.clips.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </label>
            {clip && (newState.trim()
              // Typing a state answers before the binding is made, which is
              // the question an author has at that moment.
              ? <p className="anim-note">
                  A character in <em>{newState.trim()}</em> plays{" "}
                  <strong>{clipForState(draft, newState.trim())?.name ?? "nothing"}</strong>.
                </p>
              // Otherwise the useful direction is the other one: this clip is
              // on screen, so say when it plays.
              : <p className="anim-note">
                  <strong>{clip.name}</strong>{" "}
                  {playsFor.length
                    ? <>plays in <em>{playsFor.join(", ")}</em>.</>
                    : <>is bound to no state — a state called <em>{clip.name}</em> would still find it.</>}
                </p>
            )}
          </aside>
        </div>

        <CommitFooter onCancel={cancel} onSave={save} left={<span className="anim-note">Frames reference sprites by id; deleting a sprite from the game later leaves a hole the renderer skips.</span>} />
      </div>
    </div>
  );
}

function FramePreview({ asset, flipX, flipY }: { asset: SpriteAsset | undefined; flipX?: boolean; flipY?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d")!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    drawChecker(context, canvas.width, canvas.height, 8);
    if (!asset) return;
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    // Centred on the origin, which is now the middle of the thumbnail. The
    // translate back out that used to sit here left the sprite centred on a
    // corner, so three quarters of every frame was off the canvas.
    drawSpriteAsset(context, asset, canvas.width * 0.92);
    context.restore();
  }, [asset, flipX, flipY]);
  return <canvas className="anim-thumb" ref={ref} width={34} height={34} />;
}
