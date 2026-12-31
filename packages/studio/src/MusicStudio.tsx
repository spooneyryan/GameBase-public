"use client";

// The music designer: tracks of clips on a timeline, a piano roll over the
// clip that is selected, a tone designer for the track's instrument, and a
// keyboard — on screen, on the typing keys and over MIDI — that plays it.
//
// A drum track opens as a grid of steps instead of a piano roll (MusicSteps):
// a row per drum track, a box per grid step, over the bars of the selected
// clip. It is a second view of the same patterns, not another document.
//
// A key and a scale can be chosen for the roll: its rows are then shaded by
// the scale, a note written or dragged lands on one of its notes (Alt for
// one that does not), and the home row of the typing keys plays it. Like
// Solo it is how someone works and not what the song is, so it is not saved.
//
// Rec is one press: a bar of clicks (the engine's count-in, a start before
// zero), then the bars of the clip play and what the keys play is written
// into it. Step entry, which Rec used to be while the song was stopped, is
// its own button.
//
// The left panel is three tabs — the song, the selected track with its clip,
// and the track's instrument — where it was one scroll of nine sections, so
// each fits in view. Only the tab on show is mounted.
//
// A clip's right edge is a handle for its length: dragged, every clip that
// plays the same pattern is drawn at the new length, and the song changes
// once, when the button comes up. Those clips are "linked", and the ones
// linked to the selected clip are drawn with a dashed edge.
//
// The Song tab lists the built-in beats (beats.ts). Each can be heard by
// itself first, at the song's tempo, through a second player that knows
// nothing of the song: starting either player stops the other. Adding one
// lays it on the song's drum tracks, making them if they are not there.
//
// What is HEARD is not always the document: a soloed track mutes the others,
// and "play the clip" loops the bars one clip covers. Both are made here, as
// a second document handed to the player (`heard`), and neither is saved.
//
// Every sample comes from @ccllc/arcade/song: this file never makes a sound
// of its own. It hands the player a document and the player renders it with
// the same stream `renderSong` runs in a game, so what is heard here is what
// ships. The editing itself — every change to a pattern, a clip or a track —
// is music.ts, pure and tested; what is left here is pointers and pixels.
//
// It wears the pattern designer's chrome like the sound-effect designer does.

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  SONG_LIMITS,
  SONG_RANGES,
  SONG_TICKS_PER_BEAT,
  TONE_FIELDS,
  TONE_RANGES,
  createSongPlayer,
  defineSongFormat,
  midiToSong,
  normalizeSong,
  pitchIsSharp,
  pitchName,
  renderTone,
  songBarTicks,
  songLength,
  songToMidi,
  songToWav,
  toneFieldApplies,
  type SongDefinition,
  type SongNote,
  type SongPattern,
  type SongPlayer,
  type ToneDefinition,
  type ToneField,
} from "@ccllc/arcade/song";
import { createMidiInput, type MidiInput } from "@ccllc/arcade/platform";
import { isTextEntry } from "@ccllc/arcade/editor";
import { safeFilename } from "@ccllc/arcade/core";
import { Field, FontScaleControl, MenuButton, RangeControl, Toggle, type MenuItem } from "./controls.js";
import { editorBindings, useHistory, useKeymap, useStudioFontScale } from "./hooks.js";
import { CommitFooter, NameField, useDirty, useDirtyGuard, useUnloadGuard } from "./Chrome.js";
import { summarizeWaveform } from "./waveform.js";
import {
  MUSIC_GRIDS,
  MUSIC_INSTRUMENTS,
  MUSIC_KEY_SEMITONES,
  ROLL_ROWS,
  addClip,
  addTrack,
  appendClip,
  clipBars,
  clipFits,
  clipSpan,
  copyNotes,
  dragPatternBeats,
  duplicateClip,
  duplicateTrack,
  followScroll,
  notesInRect,
  notesSpan,
  pasteNotes,
  rollNotePart,
  setTrackInstrument,
  soloSong,
  songSection,
  type NoteCopy,
  findClip,
  findPattern,
  findTone,
  findTrack,
  floorToGrid,
  formatBeats,
  formatPosition,
  maxPatternBeats,
  keyPitch,
  moveClip,
  moveNotes,
  noteAt,
  noteKey,
  patternCentrePitch,
  patternUses,
  putNote,
  quantizePattern,
  recordedNote,
  removeClip,
  removeNotes,
  removeTrack,
  resizeNotes,
  rollNoteRect,
  rollPitchAt,
  rollScrollFor,
  rollTickAt,
  roundToGrid,
  setNoteVelocity,
  setPatternBeats,
  toneUses,
  unlinkClip,
  unlinkTone,
  DRUM_INSTRUMENTS,
  countInBeats,
  MUSIC_KEY_NAMES,
  MUSIC_PANELS,
  panelForKey,
  type MusicPanel,
  MUSIC_SCALES,
  MUSIC_SCALE_KEYS,
  fitToScale,
  guessKey,
  inScale,
  moveNotesInScale,
  musicScale,
  scaleDegrees,
  scaleKeyPitch,
  scaleName,
  scaleStep,
  snapToScale,
  clipAtTick,
  isDrumTone,
  setStep,
  stepPitch,
  stepRow,
  type RollView,
} from "./music.js";
import { MusicSteps } from "./MusicSteps.js";
import { DRUM_KINDS, addBeat, beatGroups, beatSong, beatSteps, findBeat, type MusicBeat } from "./beats.js";

export interface MusicStudioProps {
  song: SongDefinition;
  onApply: (song: SongDefinition) => void;
  onCancel: () => void;
}

type ToneNumberKey = { [K in keyof ToneDefinition]: ToneDefinition[K] extends number ? K : never }[keyof ToneDefinition];

/** A key that is down, whoever pressed it. */
type Held = {
  id: number;
  pitch: number;
  velocity: number;
  /** Where the song was when it went down; null when the song was stopped. */
  tick: number | null;
  /** Written by step entry, so its release moves the cursor on. */
  step: boolean;
};

type RollDrag = {
  pointer: number;
  /** "marquee" is a press on empty grid: a rectangle once it moves, a new note if it never does. */
  mode: "move" | "resize" | "audition" | "marquee";
  /** Where the pointer went down. */
  tick: number;
  pitch: number;
  x: number;
  y: number;
  /** The pattern as it was; every frame of the drag is applied to a copy of this. */
  origin: SongPattern;
  /** The notes being dragged; for a marquee, the selection it adds to. */
  keys: Set<string>;
  /** The start of the note being stretched. */
  noteAt: number;
  changed: boolean;
};

const SAMPLE_RATE = 44100;
const ROW_HEIGHT = 14;
const KEYS_WIDTH = 58;
const RULER_HEIGHT = 18;
/** Width of the column of track names down the left of the timeline. */
const TRACK_HEAD = 150;
/** Pixels a beat is wide on the timeline. */
const TIMELINE_BEAT = 24;
const TIMELINE_TICK = TIMELINE_BEAT / SONG_TICKS_PER_BEAT;
/** The line in the two "add" pickers that opens the list of built-in beats instead of adding a track. */
const BEATS_OPTION = "beats:";
/** How much of a clip's right end, in pixels, is the handle for its length. */
const CLIP_EDGE = 7;
const KEYBOARD_LOW = 36;
const KEYBOARD_HIGH = 84;
const ZOOMS = [0.5, 1, 2, 4];
/** Bars the drum grid shows at once; a longer clip is paged. */
const STEP_BARS = 8;
/** The narrowest a step is drawn, whatever the zoom. */
const STEP_MIN_WIDTH = 12;

/** A colour per track, so a clip, its notes and its row read as one thing. */
const TRACK_COLOURS = ["#64e3ff", "#eaff62", "#ff8e79", "#b59bff", "#6dffa8", "#ffb36d", "#ff7fd1", "#8fb8ff"];
const trackColour = (index: number): string => TRACK_COLOURS[((index % TRACK_COLOURS.length) + TRACK_COLOURS.length) % TRACK_COLOURS.length]!;

const MIDI_ERRORS: Record<string, string> = {
  unsupported: "This browser has no MIDI",
  "permission-denied": "MIDI permission was refused",
  "no-device": "No MIDI keyboard found — plug one in",
  failed: "MIDI could not be opened",
};

const KEY_LABELS = new Map(
  Object.entries(MUSIC_KEY_SEMITONES).map(([code, semitone]) => [semitone, code === "Semicolon" ? ";" : code.slice(3)] as const),
);

// Copied notes outlive the designer that copied them: close it, open another
// song, and Ctrl+V still has them. One page, one clipboard.
let noteClipboard: NoteCopy | null = null;

/** One format instance: the tag is the identity, and download validates on the way out. */
const songFormat = defineSongFormat();

const download = (body: BlobPart, type: string, filename: string) => {
  const blob = new Blob([body], { type });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
};

// The typing keys play notes, so "is the user typing?" is asked more narrowly
// here than the shared guard asks it: a slider or a checkbox that happens to
// hold focus is not a text field, and tuning a tone is exactly when a key
// gets pressed to hear it.
const typingInto = (target: EventTarget | null): boolean => {
  if (typeof HTMLInputElement !== "undefined" && target instanceof HTMLInputElement) {
    return !["range", "checkbox", "radio", "button", "file", "color"].includes(target.type);
  }
  return isTextEntry(target);
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * A clip's length in beats, typed.
 *
 * It is taken when the typing is done — Enter, or leaving the box — and not
 * at every digit. "32" typed over "16" passes through 3, and a pattern cut to
 * three beats has lost every note past them by the time the 2 arrives. The
 * box's arrows, and the arrow keys, are whole answers and apply at once.
 */
function BeatsInput({ id, value, max, onCommit }: { id?: string; value: number; max: number; onCommit: (beats: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    setDraft(null);
    const beats = Math.round(Number(text));
    if (text.trim() !== "" && Number.isFinite(beats) && beats >= 1 && beats !== value) onCommit(beats);
  };
  return <input
    id={id} type="number" min={1} max={max} value={draft ?? value}
    onChange={(event) => {
      const typed = /^(insert|delete)/.test((event.nativeEvent as InputEvent).inputType ?? "");
      if (typed) setDraft(event.target.value);
      else commit(event.target.value);
    }}
    onBlur={() => { if (draft !== null) commit(draft); }}
    onKeyDown={(event) => {
      if (event.key === "Enter" && draft !== null) commit(draft);
      else if (event.key === "Escape") setDraft(null);
    }}
  />;
}

export function MusicStudio({ song: initialSong, onApply, onCancel }: MusicStudioProps) {
  const [song, setSong] = useState(() => normalizeSong(initialSong));
  const [trackId, setTrackId] = useState<string | null>(() => song.tracks[0]?.id ?? null);
  const [clipId, setClipId] = useState<string | null>(
    () => song.clips.find((candidate) => candidate.track === song.tracks[0]?.id)?.id ?? null,
  );
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  // The pattern mid-drag: shown and heard nowhere but the roll until the
  // pointer comes up, so a drag is one undo step and not one per pixel.
  const [draft, setDraft] = useState<SongPattern | null>(null);
  const [clipGhost, setClipGhost] = useState<{ id: string; at: number; track: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [click, setClick] = useState(false);
  // Recording: what the keys play while the song runs is written into the clip.
  const [record, setRecord] = useState(false);
  // Which tab of the left panel is on show, and how far down each was scrolled.
  const [panel, setPanel] = useState<MusicPanel>("track");
  const panelRef = useRef<HTMLElement>(null);
  const panelScroll = useRef<Record<MusicPanel, number>>({ song: 0, track: 0, instrument: 0 });
  const panelId = useId();
  // The built-in beat being heard by itself, and the player that plays it.
  const [hearing, setHearing] = useState<string | null>(null);
  const beatPlayerRef = useRef<SongPlayer | null>(null);
  // Step entry: with the song stopped, each key writes a note at the marker.
  const [stepEntry, setStepEntry] = useState(false);
  // The bar of clicks before a take, while it lasts.
  const [counting, setCounting] = useState(false);
  const countingRef = useRef(false);
  // Whether Rec started what is playing, so Rec stops it; and whether the bars that are playing loop.
  const takeRef = useRef(false);
  const clipLoopRef = useRef(true);
  const [gridIndex, setGridIndex] = useState(2);
  const [octave, setOctave] = useState(4);
  const [zoom, setZoom] = useState(1);
  const [startTick, setStartTick] = useState(0);
  const [stepTick, setStepTick] = useState(0);
  const [heldPitches, setHeldPitches] = useState<number[]>([]);
  const [midiStatus, setMidiStatus] = useState("");
  // Something that just happened, shown for a few seconds in place of the
  // standing hint about what can be done next.
  const [notice, setNoticeState] = useState<{ text: string; id: number } | null>(null);
  const noticeId = useRef(0);
  const setNotice = useCallback((text: string) => {
    noticeId.current += 1;
    setNoticeState({ text, id: noticeId.current });
  }, []);
  // Tracks heard alone. The designer's, not the song's: nothing here is saved.
  const [solo, setSolo] = useState<ReadonlySet<string>>(() => new Set());
  // The bars that are looping while "play the clip" runs; null when the song plays.
  const [section, setSection] = useState<{ start: number; end: number } | null>(null);
  const [marquee, setMarquee] = useState<{ tick0: number; pitch0: number; tick1: number; pitch1: number } | null>(null);
  // Steps or piano roll, where someone chose for a track; otherwise it goes by the track's sound.
  const [stepsChoice, setStepsChoice] = useState<Record<string, boolean>>({});
  // The key the roll helps with, 0 for C to 11 for B, and the scale in it. Null is no help.
  const [keyRoot, setKeyRoot] = useState<number | null>(null);
  const [scaleKind, setScaleKind] = useState("major");
  // The bars the grid keeps showing when a track with no clip there is selected.
  const [stickyWindow, setStickyWindow] = useState<{ start: number; end: number } | null>(null);
  const [stepPage, setStepPage] = useState<{ clip: string | null; page: number }>({ clip: null, page: 0 });
  const [fontScale, setFontScale] = useStudioFontScale();

  const history = useHistory<SongDefinition>(useCallback(() => normalizeSong(initialSong), [initialSong]));
  const { commit: historyCommit, undo: historyUndo, redo: historyRedo } = history;

  const playerRef = useRef<SongPlayer | null>(null);
  const midiRef = useRef<MidiInput | null>(null);
  const songRef = useRef(song);
  const heldRef = useRef(new Map<string, Held>());
  const draftRef = useRef<SongPattern | null>(null);
  const rollDragRef = useRef<RollDrag | null>(null);
  const clipGhostRef = useRef<{ id: string; at: number; track: string } | null>(null);
  // A clip's right edge being dragged: the length its pattern would have.
  const [lengthGhost, setLengthGhost] = useState<{ pattern: string; beats: number } | null>(null);
  const lengthGhostRef = useRef<{ pattern: string; beats: number } | null>(null);
  const keyPointersRef = useRef(new Map<number, number>());
  const lengthRef = useRef<number | null>(null);
  const stepRef = useRef(0);
  const positionRef = useRef(0);
  const drawRollRef = useRef<() => void>(() => {});
  const importRef = useRef<HTMLInputElement>(null);
  const rollScrollRef = useRef<HTMLDivElement>(null);
  const rollCanvasRef = useRef<HTMLCanvasElement>(null);
  const toneCanvasRef = useRef<HTMLCanvasElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const timelineHeadRef = useRef<HTMLDivElement>(null);
  const soloRef = useRef(solo);
  const sectionRef = useRef<{ start: number; end: number } | null>(null);
  const loopClipRef = useRef<string | null>(null);
  // Where the playhead was a frame ago in each scroller, for followScroll.
  const followRef = useRef<{ roll: number | null; timeline: number | null; steps: number | null }>({ roll: null, timeline: null, steps: null });
  const stepsScrollRef = useRef<HTMLDivElement>(null);
  const stepsHeadRef = useRef<HTMLDivElement>(null);
  // What the grid is showing, for the playhead, which is painted outside React.
  const stepsViewRef = useRef({ shown: false, start: 0, end: 0, tickWidth: 1 });
  const lastWriteRef = useRef<{ key: string; time: number } | null>(null);
  const writeTimerRef = useRef(0);
  const readoutRef = useRef<HTMLElement>(null);

  // -- what is selected ------------------------------------------------------

  const track = findTrack(song, trackId) ?? song.tracks[0]!;
  const trackIndex = song.tracks.indexOf(track);
  const tone = findTone(song, track.tone) ?? song.tones[0]!;
  const clip = findClip(song, clipId);
  const pattern = clip ? findPattern(song, clip.pattern) : undefined;
  const shown = draft && pattern && draft.id === pattern.id ? draft : pattern;
  const grid = MUSIC_GRIDS[gridIndex]!.ticks;
  const tickWidth = ZOOMS[zoom]!;
  const barTicks = songBarTicks(song);
  const lengthTicks = songLength(song);
  const patternTicks = shown ? shown.beats * SONG_TICKS_PER_BEAT : 0;
  const colour = trackColour(trackIndex);

  // The handlers that live outside React's event system — window keys, MIDI,
  // the animation frame — read what is current through this, written after
  // every render.
  // A drum's pitch says which drum, not which note of a key, so a drum track's roll is left as it is.
  const drumTrack = isDrumTone(tone);
  const rollScale = useMemo(() => (keyRoot === null || drumTrack ? null : musicScale(keyRoot, scaleKind)), [keyRoot, scaleKind, drumTrack]);
  const scaleLabel = keyRoot === null ? "" : scaleName(keyRoot, scaleKind);

  const latest = useRef({ tone, clip, pattern, grid, record, stepEntry, octave, click, tickWidth, scale: rollScale, beatsPerBar: song.beatsPerBar });
  useEffect(() => {
    latest.current = { tone, clip, pattern, grid, record, stepEntry, octave, click, tickWidth, scale: rollScale, beatsPerBar: song.beatsPerBar };
  });

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNoticeState(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // -- what is heard ---------------------------------------------------------

  const showSection = (next: { start: number; end: number } | null) => {
    sectionRef.current = next;
    setSection(next);
  };

  /** The document as the player should sound it: solos applied, and only the looping bars while a clip loops. */
  const heard = useCallback((next: SongDefinition): SongDefinition => {
    const soloed = soloSong(next, soloRef.current);
    const bars = sectionRef.current;
    return bars ? songSection(soloed, bars.start, bars.end) : soloed;
  }, []);

  /** Where the song is, in the document's ticks, whatever stretch of it is looping. */
  const songTick = useCallback(
    () => (playerRef.current?.position ?? 0) + (sectionRef.current?.start ?? 0),
    [],
  );

  // -- the document ----------------------------------------------------------

  const applySong = useCallback((next: SongDefinition) => {
    songRef.current = next;
    setSong(next);
    const player = playerRef.current;
    if (!player?.playing) return;
    const bars = sectionRef.current;
    if (bars) {
      // The clip that is looping may have moved, changed length or gone.
      const looping = findClip(next, loopClipRef.current);
      const now = looping ? clipBars(next, looping) : null;
      if (!now) {
        player.stop();
        setPlaying(false);
        showSection(null);
        loopClipRef.current = null;
        return;
      }
      if (now.start !== bars.start || now.end !== bars.end) {
        showSection(now);
        player.play(heard(next), { from: 0, loop: clipLoopRef.current, click: latest.current.click });
        return;
      }
    }
    player.update(heard(next));
  }, [heard]);

  // A solo changes what is heard without changing the document.
  useEffect(() => {
    soloRef.current = solo;
    const player = playerRef.current;
    if (player?.playing) player.update(heard(songRef.current));
  }, [solo, heard]);

  // No coalesce key by default: useHistory derives one from what changed, so
  // a slider drag is one undo step and a new note is its own.
  const commitSong = useCallback((next: SongDefinition, key?: string) => {
    const normalized = normalizeSong(next);
    historyCommit(normalized, key);
    applySong(normalized);
  }, [historyCommit, applySong]);

  const mutateSong = useCallback((mutator: (draft: SongDefinition) => void, key?: string) => {
    const next = structuredClone(songRef.current);
    mutator(next);
    commitSong(next, key);
  }, [commitSong]);

  const undo = useCallback(() => {
    const entry = historyUndo();
    if (entry) applySong(entry);
  }, [historyUndo, applySong]);
  const redo = useCallback(() => {
    const entry = historyRedo();
    if (entry) applySong(entry);
  }, [historyRedo, applySong]);

  const showDraft = (next: SongPattern | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const editPattern = (edit: (draft: SongPattern) => void, key?: string) => {
    if (!pattern) return;
    const id = pattern.id;
    mutateSong((next) => {
      const target = findPattern(next, id);
      if (target) edit(target);
    }, key);
  };

  const editTone = (edit: (draft: ToneDefinition) => void) => {
    const id = tone.id;
    mutateSong((next) => {
      const target = findTone(next, id);
      if (target) edit(target);
    });
  };

  const editTrack = (edit: (draft: SongDefinition["tracks"][number]) => void) => {
    const id = track.id;
    mutateSong((next) => {
      const target = findTrack(next, id);
      if (target) edit(target);
    });
  };

  const selectClip = (id: string) => {
    const target = findClip(song, id);
    if (!target) return;
    setClipId(id);
    setTrackId(target.track);
    if (id !== clipId) {
      setSelection(new Set());
      stepRef.current = 0;
      setStepTick(0);
    }
  };

  // A track and the clip in the roll are kept together: the keys play the
  // selected track's tone, and what they record lands in the roll.
  const selectTrack = (id: string) => {
    setTrackId(id);
    if (clip?.track === id) return;
    const first = song.clips.filter((candidate) => candidate.track === id).sort((a, b) => a.at - b.at)[0];
    setClipId(first?.id ?? null);
    setSelection(new Set());
    stepRef.current = 0;
    setStepTick(0);
  };

  // -- sound -----------------------------------------------------------------

  /**
   * Write down the keys that are still held as the song stops, each to where
   * the song got to: the last note of a take is the one most often held past
   * its end, and a key that comes up after the stop is otherwise not written.
   */
  const finishHeld = useCallback(() => {
    const now = latest.current;
    if (!now.record || !now.clip || !now.pattern) return;
    const end = songTick() - now.clip.at;
    const notes: SongNote[] = [];
    for (const [source, held] of heldRef.current) {
      if (held.tick === null || source.startsWith("roll")) continue;
      const note = recordedNote(held.tick - now.clip.at, end, held.pitch, held.velocity, now.grid, now.pattern);
      held.tick = null;
      if (note) notes.push(note);
    }
    if (notes.length === 0) return;
    const patternId = now.pattern.id;
    mutateSong((next) => {
      const target = findPattern(next, patternId);
      if (target) for (const note of notes) putNote(target, note);
    }, "");
  }, [mutateSong, songTick]);

  /** The song has stopped, by itself or by hand: nothing loops and nothing records. */
  const afterStop = useCallback(() => {
    setPlaying(false);
    setRecord(false);
    sectionRef.current = null;
    setSection(null);
    loopClipRef.current = null;
    takeRef.current = false;
  }, []);

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      // A take with Loop off ends by itself, at the end of the clip's bars.
      playerRef.current = createSongPlayer({ onEnd: () => { finishHeld(); afterStop(); } });
    }
    return playerRef.current;
  }, [finishHeld, afterStop]);

  /** Stop the beat that is being heard by itself, if one is. */
  const stopBeat = useCallback(() => {
    beatPlayerRef.current?.stop();
    setHearing(null);
  }, []);

  useEffect(() => () => {
    beatPlayerRef.current?.destroy();
    beatPlayerRef.current = null;
    playerRef.current?.destroy();
    playerRef.current = null;
    midiRef.current?.destroy();
    midiRef.current = null;
  }, []);

  const syncHeld = () => setHeldPitches([...heldRef.current.values()].map((held) => held.pitch));

  /** A key goes down — a pointer's, a typing key's or a MIDI keyboard's. */
  const pressNote = useCallback((source: string, pitch: number, velocity = 0.8) => {
    if (heldRef.current.has(source)) return;
    const now = latest.current;
    const player = getPlayer();
    const id = player.noteOn(now.tone, pitch, velocity);
    if (!id) setNotice("Audio is not available here");
    const running = player.playing;
    // Step entry: with the song stopped, a key writes its note at the cursor
    // as it goes down, so a chord lands on one step.
    let step = false;
    if (now.stepEntry && !running && now.pattern && !source.startsWith("roll")) {
      const patternId = now.pattern.id;
      const at = stepRef.current;
      const length = now.grid;
      mutateSong((next) => {
        const target = findPattern(next, patternId);
        if (target) putNote(target, { at, pitch, length, velocity });
      }, "");
      step = true;
    }
    heldRef.current.set(source, { id, pitch, velocity, tick: running ? songTick() : null, step });
    syncHeld();
  }, [getPlayer, mutateSong, songTick, setNotice]);

  /** The key comes up; while recording against a running song, the note is written. */
  const releaseNote = useCallback((source: string) => {
    const held = heldRef.current.get(source);
    if (!held) return;
    heldRef.current.delete(source);
    const player = playerRef.current;
    player?.noteOff(held.id);
    syncHeld();
    const now = latest.current;
    if (held.step) {
      // The cursor moves on once the last key of the chord is up.
      const chord = [...heldRef.current.values()].some((other) => other.step);
      if (!chord && now.pattern) {
        const length = now.pattern.beats * SONG_TICKS_PER_BEAT;
        const next = stepRef.current + now.grid;
        stepRef.current = next >= length ? 0 : next;
        setStepTick(stepRef.current);
      }
      return;
    }
    if (!now.record || source.startsWith("roll") || held.tick === null || !player?.playing || !now.clip || !now.pattern) return;
    const note = recordedNote(held.tick - now.clip.at, songTick() - now.clip.at, held.pitch, held.velocity, now.grid, now.pattern);
    if (!note) return;
    const patternId = now.pattern.id;
    mutateSong((next) => {
      const target = findPattern(next, patternId);
      if (target) putNote(target, note);
    }, "");
  }, [mutateSong, songTick]);

  /** Let everything go without writing anything: focus left, or the tab did. */
  const releaseAll = useCallback(() => {
    heldRef.current.clear();
    keyPointersRef.current.clear();
    playerRef.current?.allNotesOff();
    setHeldPitches([]);
  }, []);

  /** Play the whole song from a tick. */
  const play = (from = startTick, options: { loop?: boolean; click?: boolean } = {}) => {
    stopBeat();
    const player = getPlayer();
    void player.resume();
    showSection(null);
    loopClipRef.current = null;
    followRef.current = { roll: null, timeline: null, steps: null };
    const begin = from >= songLength(songRef.current) ? 0 : from;
    const started = player.play(heard(songRef.current), { from: begin, loop: options.loop ?? loop, click: options.click ?? click });
    setPlaying(started);
    if (!started) setNotice("Audio is not available here");
  };

  /**
   * Loop the bars a clip covers, with every track that plays there: the clip
   * in its place in the song. Solo is how to hear it alone. A `from` below
   * zero counts in first, and `loop` off plays the bars once.
   */
  const playClip = (target = clip, options: { from?: number; click?: boolean; loop?: boolean } = {}) => {
    if (!target) {
      setNotice("Select a clip to loop it");
      return;
    }
    const player = getPlayer();
    void player.resume();
    showSection(clipBars(songRef.current, target));
    stopBeat();
    loopClipRef.current = target.id;
    clipLoopRef.current = options.loop ?? true;
    followRef.current = { roll: null, timeline: null, steps: null };
    const started = player.play(heard(songRef.current), { from: options.from ?? 0, loop: clipLoopRef.current, click: options.click ?? click });
    setPlaying(started);
    if (!started) {
      showSection(null);
      loopClipRef.current = null;
      setNotice("Audio is not available here");
    }
  };

  const stop = () => {
    finishHeld();
    playerRef.current?.stop();
    afterStop();
  };

  /**
   * Rec, in one press. Stopped, it is a take: a bar of clicks, then the bars
   * of the clip — round and round with Loop on, once through with it off —
   * and what the keys play is written into the clip. A track with no clip
   * gets one. While something is already playing it only starts or stops the
   * writing, so a take can begin part-way through the song.
   */
  const toggleRecord = () => {
    if (record) {
      if (takeRef.current) stop();
      else { finishHeld(); setRecord(false); }
      return;
    }
    if (playing) {
      setRecord(true);
      return;
    }
    let target = clip ?? null;
    if (!target) {
      const id = track.id;
      const made: { id: string | null } = { id: null };
      mutateSong((next) => {
        made.id = appendClip(next, id, next.beatsPerBar * 2) ?? appendClip(next, id, next.beatsPerBar);
      }, "");
      target = findClip(songRef.current, made.id) ?? null;
      if (!target) {
        setNotice("The song has no room for a clip to record into");
        return;
      }
      setClipId(target.id);
      setSelection(new Set());
    }
    setStepEntry(false);
    playClip(target, { from: -songBarTicks(songRef.current), loop });
    if (!playerRef.current?.playing) return;
    takeRef.current = true;
    setRecord(true);
  };

  const togglePlay = () => (playing ? stop() : play());
  const toggleSong = () => (playing && !section ? stop() : play());
  const toggleClip = () => (playing && section ? stop() : playClip());

  // Loop and click are the stream's, decided when it starts; changing one
  // under a running song restarts the stream where the song is.
  const changeLoop = (next: boolean) => {
    setLoop(next);
    if (playing && !sectionRef.current && playerRef.current) play(playerRef.current.position, { loop: next });
  };
  const changeClick = (next: boolean) => {
    setClick(next);
    const player = playerRef.current;
    if (!playing || !player) return;
    if (sectionRef.current) playClip(findClip(songRef.current, loopClipRef.current), { from: player.position, click: next, loop: clipLoopRef.current });
    else play(player.position, { click: next });
  };

  // While a clip loops, the loop follows the selection: pick another clip and
  // that one loops instead.
  useEffect(() => {
    if (!sectionRef.current || !playerRef.current?.playing || clipId === loopClipRef.current) return;
    const next = findClip(songRef.current, clipId);
    if (next) playClip(next, { loop: clipLoopRef.current });
    else stop();
    // Only a change of selection moves the loop; the rest is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipId]);

  const connectMidi = async () => {
    if (!midiRef.current) {
      midiRef.current = createMidiInput({
        onNote: (note) => {
          if (note.type === "on") pressNote(`midi:${note.pitch}`, note.pitch, note.velocity);
          else releaseNote(`midi:${note.pitch}`);
        },
        onDevices: (devices) => setMidiStatus(devices.length > 0 ? devices.join(", ") : MIDI_ERRORS["no-device"]!),
      });
    }
    setMidiStatus("Asking for MIDI…");
    const result = await midiRef.current.connect();
    setMidiStatus(result.ok ? result.devices.join(", ") : MIDI_ERRORS[result.error ?? "failed"] ?? MIDI_ERRORS.failed!);
  };

  // The typing keys as a piano. keyup has to be heard too, which the keymap
  // does not do, so these are their own listeners.
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || typingInto(event.target)) return;
      // In a key the home row is its scale; with none the keys are a piano.
      const now = latest.current;
      const pitch = now.scale ? scaleKeyPitch(event.code, now.octave, now.scale) : keyPitch(event.code, now.octave);
      if (pitch === null) return;
      event.preventDefault();
      pressNote(`key:${event.code}`, pitch);
    };
    const up = (event: KeyboardEvent) => releaseNote(`key:${event.code}`);
    const hidden = () => { if (document.hidden) releaseAll(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [pressNote, releaseNote, releaseAll]);

  // -- the playhead ----------------------------------------------------------

  // Written straight to the DOM: sixty state updates a second would re-render
  // the whole designer to move one line.
  // `at` is where the song is, and during a count-in that is before the bars
  // that are about to play: the playheads wait at their first bar, and the
  // readout counts the beats down.
  const paintPosition = useCallback((at: number) => {
    const tick = Math.max(at, sectionRef.current?.start ?? 0);
    positionRef.current = tick;
    const head = timelineHeadRef.current;
    if (head) head.style.transform = `translateX(${tick * TIMELINE_TICK}px)`;
    const readout = readoutRef.current;
    if (readout) {
      const beats = countInBeats(tick - at);
      readout.textContent = beats > 0 ? `in ${beats}` : formatPosition(tick, latest.current.beatsPerBar);
      readout.classList.toggle("music-counting", beats > 0);
    }
    const stepsHead = stepsHeadRef.current;
    if (stepsHead) {
      const view = stepsViewRef.current;
      stepsHead.style.display = tick >= view.start && tick < view.end ? "" : "none";
      stepsHead.style.transform = `translateX(${(tick - view.start) * view.tickWidth}px)`;
    }
    drawRollRef.current();
  }, []);

  // Keep the playhead in view in both scrollers, turning the page as it
  // leaves — unless someone scrolled away from it or is mid-drag in the roll.
  const follow = useCallback((tick: number) => {
    const marks = followRef.current;
    const timeline = timelineRef.current;
    if (timeline) {
      const x = tick * TIMELINE_TICK;
      const to = followScroll(x, marks.timeline, timeline.scrollLeft, timeline.clientWidth - TRACK_HEAD);
      if (to !== null) timeline.scrollLeft = to;
      marks.timeline = x;
    }
    const stepper = stepsScrollRef.current;
    const view = stepsViewRef.current;
    if (stepper && tick >= view.start && tick < view.end) {
      const x = (tick - view.start) * view.tickWidth;
      const to = followScroll(x, marks.steps, stepper.scrollLeft, stepper.clientWidth - TRACK_HEAD);
      if (to !== null) stepper.scrollLeft = to;
      marks.steps = x;
    }
    const roller = rollScrollRef.current;
    const now = latest.current;
    if (!roller || !now.clip || !now.pattern || rollDragRef.current) return;
    const local = tick - now.clip.at;
    // Outside this clip the roll's mark is left where it was, so the playhead
    // coming back into the clip turns the page only for someone who was
    // watching it leave.
    if (local < 0 || local >= now.pattern.beats * SONG_TICKS_PER_BEAT) return;
    const x = local * now.tickWidth;
    const to = followScroll(x, marks.roll, roller.scrollLeft, roller.clientWidth - KEYS_WIDTH);
    if (to !== null) roller.scrollLeft = to;
    marks.roll = x;
  }, []);

  useEffect(() => {
    if (!playing) {
      paintPosition(startTick);
      countingRef.current = false;
      setCounting(false);
      return undefined;
    }
    let frame = 0;
    const step = () => {
      if (playerRef.current) {
        const tick = songTick();
        paintPosition(tick);
        follow(positionRef.current);
        const lead = tick < (sectionRef.current?.start ?? 0);
        if (lead !== countingRef.current) {
          countingRef.current = lead;
          setCounting(lead);
        }
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, startTick, paintPosition, follow, songTick, song.beatsPerBar]);

  // -- the piano roll --------------------------------------------------------

  const rollView = (): RollView => {
    const scroller = rollScrollRef.current;
    return {
      tickWidth,
      rowHeight: ROW_HEIGHT,
      keysWidth: KEYS_WIDTH,
      scrollX: scroller?.scrollLeft ?? 0,
      scrollY: scroller?.scrollTop ?? 0,
    };
  };

  const drawRoll = () => {
    const canvas = rollCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const pixelW = Math.round(rect.width * dpr);
    const pixelH = Math.round(rect.height * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) { canvas.width = pixelW; canvas.height = pixelH; }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const width = rect.width;
    const height = rect.height;
    const view = rollView();
    context.fillStyle = "#030911";
    context.fillRect(0, 0, width, height);
    if (!shown) return;

    const top = RULER_HEIGHT;
    const xOf = (tick: number) => KEYS_WIDTH + tick * tickWidth - view.scrollX;
    const firstRow = Math.max(0, Math.floor(view.scrollY / ROW_HEIGHT));
    const lastRow = Math.min(ROLL_ROWS - 1, Math.ceil((view.scrollY + height) / ROW_HEIGHT));
    const end = xOf(patternTicks);

    // Rows: the black keys' rows a shade darker, a line under every C. In a
    // key the shading is the scale's and not the piano's — its notes lit, the
    // root most, the rest dark — and the line is under every root.
    const isRoot = (pitch: number) => (rollScale ? (pitch - rollScale.root) % 12 === 0 : pitch % 12 === 0);
    for (let row = firstRow; row <= lastRow; row += 1) {
      const pitch = 127 - row;
      const y = top + row * ROW_HEIGHT - view.scrollY;
      if (rollScale) context.fillStyle = !inScale(pitch, rollScale) ? "#02060a" : isRoot(pitch) ? "#123044" : "#0b1c29";
      else context.fillStyle = pitchIsSharp(pitch) ? "#050d15" : "#08141d";
      context.fillRect(KEYS_WIDTH, y, width - KEYS_WIDTH, ROW_HEIGHT);
      context.fillStyle = isRoot(pitch) ? "rgba(100,227,255,.16)" : "rgba(100,227,255,.04)";
      context.fillRect(KEYS_WIDTH, y + ROW_HEIGHT - 1, width - KEYS_WIDTH, 1);
    }

    // Columns: the grid step, then the beat, then the bar, each brighter.
    const firstTick = Math.max(0, Math.floor(view.scrollX / tickWidth));
    const lastTick = Math.min(patternTicks, Math.ceil((view.scrollX + width - KEYS_WIDTH) / tickWidth));
    const column = (step: number, style: string) => {
      if (step * tickWidth < 5) return;
      context.fillStyle = style;
      for (let tick = Math.ceil(firstTick / step) * step; tick <= lastTick; tick += step) {
        context.fillRect(Math.round(xOf(tick)), top, 1, height - top);
      }
    };
    column(grid, "rgba(100,227,255,.05)");
    column(SONG_TICKS_PER_BEAT, "rgba(100,227,255,.13)");
    column(barTicks, "rgba(100,227,255,.34)");

    // Past the end of the pattern there is nothing to write on.
    if (end < width) {
      context.fillStyle = "rgba(1,5,9,.72)";
      context.fillRect(Math.max(KEYS_WIDTH, end), top, width - Math.max(KEYS_WIDTH, end), height - top);
    }

    // Notes, brighter the harder they were struck.
    for (const note of shown.notes) {
      const box = rollNoteRect(note, view);
      const y = box.y + top;
      if (box.x > width || box.x + box.width < KEYS_WIDTH || y > height || y + box.height < top) continue;
      const picked = selection.has(noteKey(note));
      context.globalAlpha = 0.45 + 0.55 * note.velocity;
      context.fillStyle = picked ? "#ffffff" : colour;
      context.fillRect(box.x + 0.5, y + 1, Math.max(2, box.width - 1), box.height - 2);
      context.globalAlpha = 1;
      context.strokeStyle = picked ? colour : "rgba(0,0,0,.6)";
      context.lineWidth = picked ? 2 : 1;
      context.strokeRect(box.x + 0.5, y + 1.5, Math.max(2, box.width - 1), box.height - 3);
      // A note outside the key is allowed, and marked so it can be found.
      if (rollScale && !inScale(note.pitch, rollScale)) {
        context.strokeStyle = "#ffcf5a";
        context.lineWidth = 1;
        context.setLineDash([3, 2]);
        context.strokeRect(box.x + 0.5, y + 1.5, Math.max(2, box.width - 1), box.height - 3);
        context.setLineDash([]);
      }
    }

    // The rectangle being dragged over the notes: whole rows, any width.
    if (marquee) {
      const left = xOf(Math.min(marquee.tick0, marquee.tick1));
      const right = xOf(Math.max(marquee.tick0, marquee.tick1));
      const above = top + (127 - Math.max(marquee.pitch0, marquee.pitch1)) * ROW_HEIGHT - view.scrollY;
      const below = top + (128 - Math.min(marquee.pitch0, marquee.pitch1)) * ROW_HEIGHT - view.scrollY;
      context.fillStyle = "rgba(255,255,255,.07)";
      context.fillRect(left, above, right - left, below - above);
      context.strokeStyle = "rgba(255,255,255,.75)";
      context.lineWidth = 1;
      context.setLineDash([4, 3]);
      context.strokeRect(Math.round(left) + 0.5, Math.round(above) + 0.5, Math.round(right - left), Math.round(below - above));
      context.setLineDash([]);
    }

    // The marker: where a paste lands and where step entry writes, red while
    // step entry is on. Then the song's own position while it is in this clip.
    if (!playing) {
      context.fillStyle = stepEntry ? "#ff5f5f" : "rgba(159,193,206,.38)";
      context.fillRect(Math.round(xOf(stepTick)), top, stepEntry ? 2 : 1, height - top);
    }
    const local = clip ? positionRef.current - clip.at : -1;
    if (playing && local >= 0 && local < patternTicks) {
      context.fillStyle = "#eaff62";
      context.fillRect(Math.round(xOf(local)), 0, 1.5, height);
    }

    // The ruler across the top: bar.beat.
    context.fillStyle = "#07121a";
    context.fillRect(0, 0, width, top);
    context.fillStyle = "#263d48";
    context.fillRect(0, top - 1, width, 1);
    context.font = `${9 * fontScale}px ui-monospace, monospace`;
    context.textBaseline = "middle";
    const labelEvery = SONG_TICKS_PER_BEAT * tickWidth >= 44 ? SONG_TICKS_PER_BEAT : barTicks;
    for (let tick = Math.ceil(firstTick / labelEvery) * labelEvery; tick < lastTick; tick += labelEvery) {
      const beat = tick / SONG_TICKS_PER_BEAT;
      const bar = Math.floor(beat / song.beatsPerBar) + 1;
      const inBar = (beat % song.beatsPerBar) + 1;
      context.fillStyle = inBar === 1 ? "#9fc1ce" : "#54727e";
      context.fillText(inBar === 1 ? String(bar) : `${bar}.${inBar}`, xOf(tick) + 4, top / 2);
    }
    // The marker's handle in the ruler, which is where a click moves it.
    if (!playing) {
      const x = Math.round(xOf(stepTick));
      context.fillStyle = stepEntry ? "#ff5f5f" : "#9fc1ce";
      context.beginPath();
      context.moveTo(x - 4, top - 7);
      context.lineTo(x + 5, top - 7);
      context.lineTo(x + 0.5, top - 1);
      context.closePath();
      context.fill();
    }

    // The keys down the left, drawn last so notes scroll under them.
    context.fillStyle = "#07121a";
    context.fillRect(0, 0, KEYS_WIDTH, height);
    for (let row = firstRow; row <= lastRow; row += 1) {
      const pitch = 127 - row;
      const y = top + row * ROW_HEIGHT - view.scrollY;
      if (y + ROW_HEIGHT <= top) continue;
      const down = heldPitches.includes(pitch);
      const outside = rollScale !== null && !inScale(pitch, rollScale);
      if (down) context.fillStyle = colour;
      else if (pitchIsSharp(pitch)) context.fillStyle = rollScale && !outside ? "#2b5568" : "#0b1821";
      else context.fillStyle = outside ? "#5f737c" : "#c9d8de";
      context.fillRect(0, y, pitchIsSharp(pitch) ? KEYS_WIDTH * 0.62 : KEYS_WIDTH - 1, ROW_HEIGHT - 1);
      if (isRoot(pitch)) {
        context.fillStyle = pitchIsSharp(pitch) ? "#9fc1ce" : "#31515e";
        context.fillText(pitchName(pitch), KEYS_WIDTH - 26, y + ROW_HEIGHT / 2);
      }
    }
    context.fillStyle = "#07121a";
    context.fillRect(0, 0, KEYS_WIDTH, top);
    context.fillStyle = "#263d48";
    context.fillRect(KEYS_WIDTH - 1, 0, 1, height);
  };

  // Redrawn after every render, and whenever the roll scrolls or is resized.
  useEffect(() => {
    drawRollRef.current = drawRoll;
    drawRoll();
  });
  useEffect(() => {
    const canvas = rollCanvasRef.current;
    if (!canvas) return undefined;
    const observer = new ResizeObserver(() => drawRollRef.current());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // Opening a clip opens the roll on its notes.
  useLayoutEffect(() => {
    const scroller = rollScrollRef.current;
    if (!scroller) return;
    const target = findPattern(songRef.current, findClip(songRef.current, clipId)?.pattern);
    scroller.scrollLeft = 0;
    scroller.scrollTop = rollScrollFor(patternCentrePitch(target), scroller.clientHeight - RULER_HEIGHT, ROW_HEIGHT);
    drawRollRef.current();
  }, [clipId]);

  const rollPoint = (event: { currentTarget: HTMLDivElement; clientX: number; clientY: number }) => {
    const scroller = event.currentTarget;
    const rect = scroller.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const view = rollView();
    return {
      x,
      y,
      view,
      // The scrollbars belong to the scroller, and a press on one is not a note.
      inside: x < scroller.clientWidth && y < scroller.clientHeight,
      tick: rollTickAt(x, view),
      pitch: rollPitchAt(y - RULER_HEIGHT, view),
    };
  };

  /** The cursor says what a press here would do, before it is pressed. */
  const rollCursor = (point: ReturnType<typeof rollPoint>): string => {
    if (!pattern || !point.inside) return "default";
    if (point.x < KEYS_WIDTH) return point.y >= RULER_HEIGHT ? "pointer" : "default";
    if (point.y < RULER_HEIGHT) return "pointer";
    if (point.tick < 0 || point.tick >= patternTicks) return "default";
    const hit = noteAt(pattern, point.tick, point.pitch);
    if (!hit) return "crosshair";
    return rollNotePart(hit, point.x, point.view) === "edge" ? "ew-resize" : "move";
  };

  const moveMarker = (tick: number) => {
    const at = clamp(tick, 0, Math.max(0, floorToGrid(patternTicks - 1, grid)));
    stepRef.current = at;
    setStepTick(at);
  };

  /** Sound a note that was just written, for about as long as it is. */
  const audition = (pitch: number, ticks: number) => {
    window.clearTimeout(writeTimerRef.current);
    releaseNote("roll:write");
    pressNote("roll:write", pitch);
    const seconds = (ticks * 60) / (song.bpm * SONG_TICKS_PER_BEAT);
    writeTimerRef.current = window.setTimeout(() => releaseNote("roll:write"), clamp(seconds, 0.12, 0.5) * 1000);
  };

  /** A click on empty grid: a note in the step it landed in, as long as the last one written. */
  const writeNote = (tick: number, pitch: number) => {
    if (!pattern) return;
    const next = structuredClone(pattern);
    const stored = putNote(next, { at: floorToGrid(tick, grid), pitch, length: lengthRef.current ?? grid, velocity: 0.8 });
    if (!stored) {
      setNotice(`A pattern holds ${SONG_LIMITS.notes} notes`);
      return;
    }
    mutateSong((draftSong) => {
      const index = draftSong.patterns.findIndex((candidate) => candidate.id === next.id);
      if (index >= 0) draftSong.patterns[index] = next;
    }, "");
    setSelection(new Set([noteKey(stored)]));
    lastWriteRef.current = { key: noteKey(stored), time: performance.now() };
    audition(pitch, stored.length);
  };

  const onRollDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pattern || !shown) return;
    const point = rollPoint(event);
    if (!point.inside) return;
    const { x, y, tick, pitch, view } = point;

    if (event.button === 2) {
      const hit = x >= KEYS_WIDTH && y >= RULER_HEIGHT ? noteAt(pattern, tick, pitch) : undefined;
      if (hit) {
        const key = noteKey(hit);
        const keys = selection.has(key) ? selection : new Set([key]);
        editPattern((target) => { removeNotes(target, keys); });
        setSelection(new Set());
      }
      return;
    }
    if (event.button !== 0) return;

    if (y < RULER_HEIGHT) {
      if (x >= KEYS_WIDTH) {
        const at = clamp(floorToGrid(tick, grid), 0, Math.max(0, floorToGrid(patternTicks - 1, grid)));
        stepRef.current = at;
        setStepTick(at);
      }
      return;
    }

    const begin = (drag: Omit<RollDrag, "pointer" | "x" | "y">) => {
      rollDragRef.current = { ...drag, x, y, pointer: event.pointerId };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* a drag works uncaptured */ }
    };

    if (x < KEYS_WIDTH) {
      pressNote("roll", pitch);
      begin({ mode: "audition", tick: 0, pitch, origin: pattern, keys: new Set(), noteAt: 0, changed: false });
      return;
    }
    if (tick < 0 || tick >= patternTicks) { setSelection(new Set()); return; }

    const hit = noteAt(pattern, tick, pitch);
    if (hit) {
      const key = noteKey(hit);
      let keys = selection;
      if (event.shiftKey) {
        keys = new Set(selection);
        if (keys.has(key)) keys.delete(key); else keys.add(key);
        setSelection(keys);
        if (!keys.has(key)) return;
      } else if (!selection.has(key)) {
        keys = new Set([key]);
        setSelection(keys);
      }
      const edge = rollNotePart(hit, x, view) === "edge";
      pressNote("roll", hit.pitch, hit.velocity);
      event.currentTarget.style.cursor = edge ? "ew-resize" : "grabbing";
      begin({ mode: edge ? "resize" : "move", tick, pitch, origin: structuredClone(pattern), keys, noteAt: hit.at, changed: false });
      return;
    }

    // Empty grid. Nothing is written yet: if the pointer moves, this is a
    // rectangle that selects what it touches; if it comes up where it went
    // down, it is a new note. Shift keeps the selection and adds to it.
    const keep = event.shiftKey ? new Set(selection) : new Set<string>();
    if (!event.shiftKey && selection.size > 0) setSelection(keep);
    begin({ mode: "marquee", tick, pitch, origin: pattern, keys: keep, noteAt: 0, changed: false });
  };

  const onRollMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = rollDragRef.current;
    const point = rollPoint(event);
    if (!drag) {
      event.currentTarget.style.cursor = rollCursor(point);
      return;
    }
    if (drag.pointer !== event.pointerId) return;
    const { tick, pitch } = point;
    if (drag.mode === "marquee") {
      if (!drag.changed && Math.hypot(point.x - drag.x, point.y - drag.y) < 5) return;
      drag.changed = true;
      setMarquee({ tick0: drag.tick, pitch0: drag.pitch, tick1: tick, pitch1: pitch });
      const touched = notesInRect(drag.origin, drag.tick, tick, drag.pitch, pitch);
      setSelection(new Set([...drag.keys, ...touched]));
      return;
    }
    if (drag.mode === "audition") {
      if (pitch !== drag.pitch) {
        releaseNote("roll");
        pressNote("roll", pitch);
        drag.pitch = pitch;
      }
      return;
    }
    const copy = structuredClone(drag.origin);
    if (drag.mode === "move") {
      const ticks = roundToGrid(tick - drag.tick, grid);
      const semitones = pitch - drag.pitch;
      if (ticks === 0 && semitones === 0 && !drag.changed) return;
      drag.changed = true;
      const before = heldRef.current.get("roll")?.pitch;
      const grabbed = noteAt(drag.origin, drag.tick, drag.pitch);
      // In a key the notes move by its notes: the one that was grabbed goes
      // to the scale's note nearest the row the pointer is on, and the others
      // as many steps. Alt moves by semitones, as with no key.
      const degrees = rollScale && grabbed && !event.altKey
        ? scaleDegrees(grabbed.pitch, semitones === 0 ? grabbed.pitch : snapToScale(clamp(grabbed.pitch + semitones, 0, 127), rollScale), rollScale)
        : null;
      const landed = rollScale && degrees !== null
        ? moveNotesInScale(copy, drag.keys, ticks, degrees, rollScale)
        : moveNotes(copy, drag.keys, ticks, semitones);
      setSelection(landed);
      // Hear the note it now is.
      const sounding = !grabbed ? before
        : rollScale && degrees !== null ? scaleStep(grabbed.pitch, rollScale, degrees)
        : clamp(grabbed.pitch + semitones, 0, 127);
      if (sounding !== undefined && sounding !== before) {
        releaseNote("roll");
        pressNote("roll", sounding, grabbed?.velocity);
      }
    } else {
      const length = Math.max(grid, roundToGrid(tick - drag.noteAt, grid));
      if (Math.abs(tick - drag.tick) * tickWidth < 4 && !drag.changed) return;
      drag.changed = true;
      resizeNotes(copy, drag.keys, length, Math.min(grid, length));
      lengthRef.current = length;
    }
    showDraft(copy);
  };

  const onRollUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = rollDragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    rollDragRef.current = null;
    releaseNote("roll");
    event.currentTarget.style.cursor = rollCursor(rollPoint(event));
    if (drag.mode === "marquee") {
      setMarquee(null);
      // It never moved: a click, and a click on empty grid writes a note.
      // In a key it lands on the scale's nearest note, unless Alt says the row that was clicked.
      if (!drag.changed && !event.shiftKey && event.type !== "pointercancel") {
        writeNote(drag.tick, rollScale && !event.altKey ? snapToScale(drag.pitch, rollScale) : drag.pitch);
      }
      return;
    }
    const final = draftRef.current;
    showDraft(null);
    if (drag.mode === "audition" || !drag.changed || !final) return;
    mutateSong((next) => {
      const index = next.patterns.findIndex((candidate) => candidate.id === final.id);
      if (index >= 0) next.patterns[index] = final;
    }, "");
  };

  const nudge = (ticks: number, semitones: number) => {
    if (!pattern || selection.size === 0) return;
    let landed = selection;
    editPattern((target) => {
      // In a key, up and down are its notes. An octave is an octave either way.
      landed = rollScale && semitones !== 0 && Math.abs(semitones) !== 12
        ? moveNotesInScale(target, selection, ticks, semitones, rollScale)
        : moveNotes(target, selection, ticks, semitones);
    });
    setSelection(landed);
  };

  /** The KEY picker: a root, no key at all, or a guess from the song's notes. */
  const chooseKey = (value: string) => {
    if (value === "off") { setKeyRoot(null); return; }
    if (value !== "guess") { setKeyRoot(Number(value)); return; }
    const found = guessKey(songRef.current);
    if (!found) {
      setNotice("No notes to go by yet — write a few, or choose the key yourself");
      return;
    }
    setKeyRoot(found.root);
    setScaleKind(found.kind);
    setNotice(`This sounds like ${scaleName(found.root, found.kind)} — change it if your ears say otherwise`);
  };

  /** Quantize, for pitch: every note outside the key goes to the nearest note in it. */
  const fitToKey = () => {
    if (!rollScale) return;
    let moved = 0;
    editPattern((target) => { moved = fitToScale(target, rollScale); }, "");
    setSelection(new Set());
    setNotice(`${moved} ${moved === 1 ? "note" : "notes"} moved into ${scaleLabel}`);
  };

  const deleteSelection = () => {
    if (!pattern || selection.size === 0) return;
    editPattern((target) => { removeNotes(target, selection); });
    setSelection(new Set());
  };

  // Double-click removes the note under it — but not the one the first click
  // of the pair just wrote, or a double-click on empty grid would do nothing.
  const onRollDouble = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!pattern) return;
    const point = rollPoint(event);
    if (!point.inside || point.x < KEYS_WIDTH || point.y < RULER_HEIGHT) return;
    const hit = noteAt(pattern, point.tick, point.pitch);
    if (!hit) return;
    const key = noteKey(hit);
    const wrote = lastWriteRef.current;
    if (wrote && wrote.key === key && performance.now() - wrote.time < 700) return;
    editPattern((target) => { removeNotes(target, new Set([key])); }, "");
    setSelection(new Set());
  };

  const plural = (count: number) => `${count} note${count === 1 ? "" : "s"}`;

  /** Write copied notes at a tick, select them, and move the marker past them. */
  const pasteAt = (copy: NoteCopy, at: number, did: string): boolean => {
    if (!pattern) return false;
    const next = structuredClone(pattern);
    const result = pasteNotes(next, copy, at);
    if (result.keys.size === 0) {
      setNotice("No room there — make the clip longer, or click the ruler earlier in it");
      return false;
    }
    mutateSong((draftSong) => {
      const index = draftSong.patterns.findIndex((candidate) => candidate.id === next.id);
      if (index >= 0) draftSong.patterns[index] = next;
    }, "");
    setSelection(result.keys);
    const after = Math.ceil((at + copy.span) / grid) * grid;
    if (after < patternTicks) moveMarker(after);
    setNotice(`${did} ${plural(result.keys.size)}${result.dropped > 0 ? ` — ${result.dropped} did not fit before the end of the clip` : ""}`);
    return true;
  };

  /** Ctrl+C and Ctrl+X. The marker moves to just after what was copied, so Ctrl+V straight away repeats it. */
  const copySelection = (cut: boolean) => {
    if (!pattern) return;
    const copy = copyNotes(pattern, selection);
    const span = notesSpan(pattern, selection);
    if (!copy || !span) {
      setNotice("Select some notes first — click one, or drag a rectangle over several");
      return;
    }
    noteClipboard = copy;
    if (cut) {
      editPattern((target) => { removeNotes(target, selection); }, "");
      setSelection(new Set());
      moveMarker(floorToGrid(span.start, grid));
    } else {
      const after = Math.ceil(span.end / grid) * grid;
      if (after < patternTicks) moveMarker(after);
    }
    setNotice(`${cut ? "Cut" : "Copied"} ${plural(copy.notes.length)} — Ctrl+V pastes at the marker on the ruler`);
  };

  const pasteClipboard = () => {
    if (!pattern) return;
    if (!noteClipboard) {
      setNotice("Nothing copied yet — select notes and press Ctrl+C");
      return;
    }
    pasteAt(noteClipboard, stepRef.current, "Pasted");
  };

  /** Ctrl+D: the selection again, straight after itself. */
  const duplicateSelection = () => {
    if (!pattern) return;
    const copy = copyNotes(pattern, selection);
    const span = notesSpan(pattern, selection);
    if (!copy || !span) {
      setNotice("Select some notes first — click one, or drag a rectangle over several");
      return;
    }
    pasteAt(copy, Math.ceil(span.end / grid) * grid, "Repeated");
  };

  const selectedNotes = shown ? shown.notes.filter((note) => selection.has(noteKey(note))) : [];

  // -- the timeline ----------------------------------------------------------

  const timelineTicks = Math.max(lengthTicks + barTicks * 4, barTicks * 16);
  const timelineBars = Math.ceil(timelineTicks / barTicks);

  const seek = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const tick = clamp(roundToGrid((event.clientX - rect.left) / TIMELINE_TICK, SONG_TICKS_PER_BEAT), 0, timelineTicks);
    setStartTick(tick);
    if (playing) play(tick);
  };

  const addClipAt = (id: string, clientX: number, lane: HTMLElement) => {
    const rect = lane.getBoundingClientRect();
    const at = Math.max(0, floorToGrid((clientX - rect.left) / TIMELINE_TICK, barTicks));
    let made: string | null = null;
    mutateSong((next) => {
      made = addClip(next, id, at, song.beatsPerBar * 2) ?? addClip(next, id, at, song.beatsPerBar);
    }, "");
    if (made) {
      setTrackId(id);
      setClipId(made);
      setSelection(new Set());
      stepRef.current = 0;
      setStepTick(0);
      setNotice("New clip — click the grid below, or press Rec and play");
    } else {
      setNotice("No room for a clip there");
    }
  };

  const showGhost = (next: { id: string; at: number; track: string } | null) => {
    clipGhostRef.current = next;
    setClipGhost(next);
  };

  // A clip dragged to another track is drawn in that track's row, which makes
  // it a new element: the drag cannot belong to the button it started on. It
  // listens on the window instead, for exactly as long as the button is down.
  const showLength = (next: { pattern: string; beats: number } | null) => {
    lengthGhostRef.current = next;
    setLengthGhost(next);
  };

  /**
   * A clip's right edge, dragged, is its pattern's length: whole bars, or
   * single beats with Alt, and never over the next clip. Nothing changes
   * until the button comes up, so the drag is one step to undo.
   */
  const onClipEdgeDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const target = findClip(song, id);
    const source = target ? findPattern(song, target.pattern) : null;
    if (!target || !source) return;
    event.preventDefault();
    selectClip(id);
    const pointer = event.pointerId;
    const startX = event.clientX;
    const startBeats = source.beats;
    const patternId = source.id;
    const max = maxPatternBeats(song, patternId);
    let moved = false;
    let blocked = false;
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== pointer) return;
      const dx = moving.clientX - startX;
      if (!moved && Math.abs(dx) < 4) return;
      // The footer says the length as it changes, so whatever it was saying goes.
      if (!moved) setNoticeState(null);
      moved = true;
      const snap = moving.altKey ? 1 : songRef.current.beatsPerBar;
      const beats = dragPatternBeats(startBeats, dx / TIMELINE_TICK, snap, max);
      blocked = beats === max && dragPatternBeats(startBeats, dx / TIMELINE_TICK, snap, SONG_LIMITS.beats) > max;
      showLength({ pattern: patternId, beats });
    };
    const end = (ending: PointerEvent) => {
      if (ending.pointerId !== pointer) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const ghost = lengthGhostRef.current;
      showLength(null);
      const now = songRef.current;
      const patternNow = findPattern(now, patternId);
      if (!moved || !ghost || !patternNow || ending.type === "pointercancel") return;
      const beats = Math.min(ghost.beats, maxPatternBeats(now, patternId));
      if (beats === patternNow.beats) {
        if (blocked) setNotice("No room to make it longer — the next clip is in the way");
        return;
      }
      const cut = patternNow.notes.filter((note) => note.at >= beats * SONG_TICKS_PER_BEAT).length;
      const uses = patternUses(now, patternId);
      mutateSong((next) => {
        const changing = findPattern(next, patternId);
        if (changing) setPatternBeats(changing, beats);
      }, "");
      setNotice(`${patternNow.name || "The clip"} is now ${formatBeats(beats, now.beatsPerBar)}`
        + (uses > 2 ? `, on all ${uses} linked clips` : uses === 2 ? ", on both linked clips" : "")
        + (cut > 0 ? ` — ${cut} note${cut === 1 ? "" : "s"} past the end ${cut === 1 ? "was" : "were"} removed · Ctrl+Z brings ${cut === 1 ? "it" : "them"} back` : ""));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const onClipDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0) return;
    // The last few pixels are the handle for the clip's length. Told by
    // where the pointer is, not by which element it hit, because not every
    // browser gives a button's children their own pointer events.
    if (event.currentTarget.getBoundingClientRect().right - event.clientX <= CLIP_EDGE) {
      onClipEdgeDown(event, id);
      return;
    }
    const target = findClip(song, id);
    if (!target) return;
    selectClip(id);
    const pointer = event.pointerId;
    const startX = event.clientX;
    const startAt = target.at;
    const home = target.track;
    let moved = false;
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== pointer) return;
      const dx = moving.clientX - startX;
      const under = document.elementFromPoint(moving.clientX, moving.clientY)?.closest<HTMLElement>("[data-track]")?.dataset.track
        ?? clipGhostRef.current?.track ?? home;
      if (!moved && Math.abs(dx) < 4 && under === home) return;
      moved = true;
      // Clips sit on bar lines; hold Alt to place one on a beat.
      const snap = moving.altKey ? SONG_TICKS_PER_BEAT : songBarTicks(songRef.current);
      showGhost({ id, at: Math.max(0, startAt + roundToGrid(dx / TIMELINE_TICK, snap)), track: under });
    };
    const end = (ending: PointerEvent) => {
      if (ending.pointerId !== pointer) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const ghost = clipGhostRef.current;
      showGhost(null);
      const now = songRef.current;
      const clipNow = findClip(now, id);
      if (!moved || !ghost || !clipNow || ending.type === "pointercancel") return;
      if (ghost.at === clipNow.at && ghost.track === clipNow.track) return;
      const span = clipSpan(now, clipNow);
      if (!clipFits(now, ghost.track, ghost.at, span.end - span.start, id)) {
        setNotice("No room for the clip there");
        return;
      }
      mutateSong((next) => { moveClip(next, id, ghost.at, ghost.track); }, "");
      setTrackId(ghost.track);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  // -- the keyboard ----------------------------------------------------------

  const keyboard = useMemo(() => {
    const whites: number[] = [];
    const blacks: { pitch: number; after: number }[] = [];
    for (let pitch = KEYBOARD_LOW; pitch <= KEYBOARD_HIGH; pitch += 1) {
      if (pitchIsSharp(pitch)) blacks.push({ pitch, after: whites.length });
      else whites.push(pitch);
    }
    return { whites, blacks };
  }, []);

  const keyUnder = (event: ReactPointerEvent<HTMLDivElement>): { pitch: number; velocity: number } | null => {
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-pitch]");
    if (!element || !event.currentTarget.contains(element)) return null;
    const rect = element.getBoundingClientRect();
    // Lower on the key is harder, as on the real thing.
    const velocity = clamp(0.35 + 0.65 * ((event.clientY - rect.top) / Math.max(1, rect.height)), 0.2, 1);
    return { pitch: Number(element.dataset.pitch), velocity };
  };

  const onKeysDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const key = keyUnder(event);
    if (!key) return;
    event.preventDefault();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* a slide works uncaptured */ }
    keyPointersRef.current.set(event.pointerId, key.pitch);
    pressNote(`pointer:${event.pointerId}`, key.pitch, key.velocity);
  };

  // Sliding across the keys plays each one it reaches.
  const onKeysMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = keyPointersRef.current.get(event.pointerId);
    if (current === undefined) return;
    const key = keyUnder(event);
    if (!key || key.pitch === current) return;
    releaseNote(`pointer:${event.pointerId}`);
    keyPointersRef.current.set(event.pointerId, key.pitch);
    pressNote(`pointer:${event.pointerId}`, key.pitch, key.velocity);
  };

  const onKeysUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!keyPointersRef.current.delete(event.pointerId)) return;
    releaseNote(`pointer:${event.pointerId}`);
  };

  // In a key the home row is the scale, so the letters sit on its notes.
  const scaleLabels = useMemo(() => new Map(
    (rollScale ? MUSIC_SCALE_KEYS : []).map((code) => [scaleKeyPitch(code, octave, rollScale!), code === "Semicolon" ? ";" : code.slice(3)] as const),
  ), [rollScale, octave]);
  const keyLabel = (pitch: number): string => (rollScale ? scaleLabels.get(pitch) : KEY_LABELS.get(pitch - (octave + 1) * 12)) ?? "";
  // On the keys under the roll: " in" or " out" in a key, nothing with none.
  const keyScaleClass = (pitch: number): string => (rollScale ? (inScale(pitch, rollScale) ? " in" : " out") : "");

  // -- the tone's picture ----------------------------------------------------

  useEffect(() => {
    const canvas = toneCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = "#000";
    context.fillRect(0, 0, rect.width, rect.height);
    // Half a second of middle C, held for a third of it: the attack, the
    // sustain and the start of the release all in one picture.
    const samples = renderTone(tone, { pitch: 60, seconds: 0.35, sampleRate: 22050 });
    const columns = summarizeWaveform(samples, canvas.width);
    const middle = rect.height / 2;
    const scale = rect.height * 0.46;
    const stepX = rect.width / columns.length;
    const path = new Path2D();
    columns.forEach((entry, index) => {
      const x = (index + 0.5) * stepX;
      if (index === 0) path.moveTo(x, middle - entry.max * scale);
      else path.lineTo(x, middle - entry.max * scale);
    });
    for (let index = columns.length - 1; index >= 0; index -= 1) path.lineTo((index + 0.5) * stepX, middle - columns[index]!.min * scale);
    path.closePath();
    context.fillStyle = colour;
    context.strokeStyle = colour;
    context.lineWidth = 1;
    context.fill(path);
    context.stroke(path);
    // The picture is only there while the Instrument tab is.
  }, [tone, colour, panel]);

  // -- the left panel's tabs -------------------------------------------------

  const showPanel = (next: MusicPanel) => {
    if (next === panel) return;
    if (panelRef.current) panelScroll.current[panel] = panelRef.current.scrollTop;
    setPanel(next);
  };

  // Each tab comes back where it was left.
  useLayoutEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = panelScroll.current[panel];
  }, [panel]);

  // -- keys, files, chrome ---------------------------------------------------

  const dirty = useDirty(song);
  const save = () => onApply(song);
  const cancel = useDirtyGuard({ dirty, name: song.name, onCancel });
  useUnloadGuard(dirty);

  useKeymap([
    ...editorBindings({ onCancel: cancel, undo, redo, save }),
    { code: "Space", label: "Play / stop", run: togglePlay },
    { code: "Space", shift: true, label: "Loop the clip", run: toggleClip },
    { code: "KeyC", ctrl: true, label: "Copy notes", run: () => copySelection(false) },
    { code: "KeyX", ctrl: true, label: "Cut notes", run: () => copySelection(true) },
    { code: "KeyV", ctrl: true, label: "Paste notes", run: pasteClipboard },
    { code: "KeyD", ctrl: true, label: "Repeat notes", run: duplicateSelection },
    { code: "Home", label: "Back to the start", run: () => { setStartTick(0); if (playing) play(0); } },
    { code: "KeyR", label: "Record", run: toggleRecord },
    { code: "KeyR", shift: true, label: "Step entry", run: () => setStepEntry((value) => !value) },
    { code: "KeyZ", label: "Octave down", run: () => setOctave((value) => Math.max(0, value - 1)) },
    { code: "KeyX", label: "Octave up", run: () => setOctave((value) => Math.min(8, value + 1)) },
    { code: ["Delete", "Backspace"], label: "Delete notes", run: deleteSelection },
    { code: "KeyA", ctrl: true, label: "Select all", run: () => setSelection(new Set((pattern?.notes ?? []).map(noteKey))) },
    { code: "ArrowLeft", allowRepeat: true, label: "Earlier", run: () => nudge(-grid, 0) },
    { code: "ArrowRight", allowRepeat: true, label: "Later", run: () => nudge(grid, 0) },
    { code: "ArrowUp", allowRepeat: true, label: "Up a semitone", run: () => nudge(0, 1) },
    { code: "ArrowDown", allowRepeat: true, label: "Down a semitone", run: () => nudge(0, -1) },
    { code: "ArrowUp", shift: true, allowRepeat: true, label: "Up an octave", run: () => nudge(0, 12) },
    { code: "ArrowDown", shift: true, allowRepeat: true, label: "Down an octave", run: () => nudge(0, -12) },
  ]);

  const loadSong = (next: SongDefinition, message: string) => {
    stop();
    commitSong(next, "");
    setTrackId(next.tracks[0]?.id ?? null);
    setClipId(next.clips.find((candidate) => candidate.track === next.tracks[0]?.id)?.id ?? null);
    setSelection(new Set());
    setStartTick(0);
    setNotice(message);
  };

  const importFile = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // A MIDI file says so in its first four bytes; anything else is read as a song document.
      const midi = bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
      const next = midi
        ? midiToSong(bytes, { name: file.name.replace(/\.[^.]+$/, "") })
        : normalizeSong(JSON.parse(new TextDecoder().decode(bytes)));
      loadSong(normalizeSong(next), midi ? "MIDI file imported" : "Song imported");
    } catch (error) {
      setNotice(`Import failed — ${error instanceof Error ? error.message : "not a song or a MIDI file"}`);
    }
  };

  const toneControl = (field: ToneField) => {
    if (!toneFieldApplies(field, tone.wave)) return null;
    if (field.type === "enum") {
      const key = field.key as "wave" | "noiseMode";
      return <Field label={field.label.toUpperCase()} key={field.key}>
        <select value={tone[key]} onChange={(event) => editTone((target) => { (target[key] as string) = event.target.value; })}>
          {(field.options ?? []).map((option) => <option value={option} key={option}>{option.toUpperCase()}</option>)}
        </select>
      </Field>;
    }
    const key = field.key as ToneNumberKey;
    const [min, max] = TONE_RANGES[field.key] ?? [0, 1, 0];
    return <RangeControl
      key={field.key}
      label={field.label.toUpperCase()}
      value={tone[key]} min={min} max={max}
      step={field.step ?? 0.01} unit={field.unit ?? ""} decimals={field.decimals}
      onChange={(value) => editTone((target) => { target[key] = value; })} />;
  };

  // -- tracks, clips and instruments ------------------------------------------

  /** A new track playing a built-in instrument, with two empty bars to write in, selected and ready. */
  const newTrack = (preset: string) => {
    const made: { id: string | null } = { id: null };
    mutateSong((next) => { made.id = addTrack(next, preset, next.beatsPerBar * 2); }, "");
    const added = findTrack(songRef.current, made.id);
    if (!added) {
      setNotice(`A song holds ${SONG_LIMITS.tracks} tracks`);
      return;
    }
    setTrackId(added.id);
    setClipId(songRef.current.clips.find((candidate) => candidate.track === added.id)?.id ?? null);
    setSelection(new Set());
    stepRef.current = 0;
    setStepTick(0);
    setNotice(`${added.name} added — click the grid to write its first note`);
  };

  /** A second track playing the selected one's part, ready to be given another instrument. */
  const copyTrack = () => {
    const from = track;
    const at = clip?.at;
    const made: { id: string | null } = { id: null };
    mutateSong((next) => { made.id = duplicateTrack(next, from.id); }, "");
    const added = findTrack(songRef.current, made.id);
    if (!added) {
      setNotice(song.tracks.length >= SONG_LIMITS.tracks
        ? `A song holds ${SONG_LIMITS.tracks} tracks`
        : `No room to copy ${from.name || "this track"} — a song holds ${SONG_LIMITS.clips} clips`);
      return;
    }
    const clips = songRef.current.clips.filter((candidate) => candidate.track === added.id);
    setTrackId(added.id);
    setClipId((clips.find((candidate) => candidate.at === at) ?? clips[0])?.id ?? null);
    setSelection(new Set());
    setNotice(`${added.name} plays what ${from.name || "the track above"} plays — pick its instrument`
      + (clips.length > 0 ? " · their clips are linked: a note changed in one changes in both" : ""));
  };

  /** A new, empty clip after the last one on the selected track. */
  const newClip = () => {
    const id = track.id;
    const made: { id: string | null } = { id: null };
    mutateSong((next) => {
      made.id = appendClip(next, id, next.beatsPerBar * 2) ?? appendClip(next, id, next.beatsPerBar);
    }, "");
    if (!made.id) {
      setNotice("The song has no room for another clip");
      return;
    }
    setClipId(made.id);
    setSelection(new Set());
    stepRef.current = 0;
    setStepTick(0);
    setNotice("New clip — click the grid to write a note, or press Rec and play");
  };

  /** The instrument picker: a built-in for this track alone, or a sound another track already plays. */
  const chooseInstrument = (value: string) => {
    const id = track.id;
    if (value.startsWith("preset:")) {
      const preset = value.slice("preset:".length);
      const result = { ok: false };
      mutateSong((next) => { result.ok = setTrackInstrument(next, id, preset); }, "");
      // A track that took the instrument's name would read "Bell now plays Bell".
      const name = findTrack(songRef.current, id)?.name;
      setNotice(result.ok
        ? `${name && name !== preset ? name : "This track"} now plays ${preset}`
        : `A song holds ${SONG_LIMITS.tones} instruments`);
    } else if (value.startsWith("tone:")) {
      const toneId = value.slice("tone:".length);
      mutateSong((next) => {
        const target = findTrack(next, id);
        if (target) target.tone = toneId;
      }, "");
    }
  };

  const toggleSolo = (id: string) => setSolo((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const anySolo = song.tracks.some((row) => solo.has(row.id));

  // -- the drum grid -----------------------------------------------------------

  // A drum track opens as steps and anything else as a piano roll, until
  // someone says otherwise for that track with the Steps button.
  const showSteps = stepsChoice[track.id] ?? isDrumTone(tone);
  // The grid covers the bars of the selected clip, the same bars "Clip" loops,
  // a page of them at a time when there are many.
  const clipWindow = clip ? clipBars(song, clip) : stickyWindow ?? { start: 0, end: barTicks * 2 };
  const pageTicks = STEP_BARS * barTicks;
  const stepPages = Math.max(1, Math.ceil((clipWindow.end - clipWindow.start) / pageTicks));
  const stepPageNow = Math.min(stepPages - 1, stepPage.clip === (clip?.id ?? null) ? stepPage.page : 0);
  const stepWindow = {
    start: clipWindow.start + stepPageNow * pageTicks,
    end: Math.min(clipWindow.end, clipWindow.start + (stepPageNow + 1) * pageTicks),
  };
  const stepBars = [stepWindow.start / barTicks + 1, stepWindow.end / barTicks];
  const stepLabel = stepBars[0] === stepBars[1] ? `BAR ${stepBars[0]}` : `BARS ${stepBars[0]}–${stepBars[1]}`;
  const stepTickWidth = Math.max(tickWidth, STEP_MIN_WIDTH / grid);
  // Every drum in the song is a row, and so is the selected track, drum or not.
  const stepRows = !showSteps ? [] : song.tracks.flatMap((row, index) => {
    const rowTone = findTone(song, row.tone);
    if (row.id !== track.id && !(rowTone && isDrumTone(rowTone))) return [];
    return [{
      id: row.id,
      name: row.name || "Untitled",
      colour: trackColour(index),
      steps: stepRow(song, row.id, stepWindow.start, stepWindow.end, grid),
      selected: row.id === track.id,
      silent: anySolo ? !solo.has(row.id) : row.muted,
    }];
  });

  useEffect(() => {
    stepsViewRef.current = { shown: showSteps, start: stepWindow.start, end: stepWindow.end, tickWidth: stepTickWidth };
    // The playhead is painted outside React, so a grid that just appeared or moved has to be told where it is.
    if (showSteps) paintPosition(positionRef.current);
  }, [showSteps, stepWindow.start, stepWindow.end, stepTickWidth, paintPosition]);

  /** Sound a track's instrument once, at the pitch its steps write. */
  const auditionTrack = (id: string) => {
    const rowTone = findTone(songRef.current, findTrack(songRef.current, id)?.tone);
    if (!rowTone) return;
    const player = getPlayer();
    void player.resume();
    const voice = player.noteOn(rowTone, stepPitch(songRef.current, id), 0.8);
    if (voice) window.setTimeout(() => playerRef.current?.noteOff(voice), 160);
  };

  // A box in the grid was pressed, or painted over. The song changes as the
  // drag goes and is heard at once, and the whole drag is one undo step,
  // written when it ends (onStepsEnd).
  const onStep = (trackId: string, index: number, on: boolean, first: boolean) => {
    const tick = stepWindow.start + index * grid;
    const next = structuredClone(songRef.current);
    if (!setStep(next, trackId, tick, grid, on, { start: stepWindow.start, end: stepWindow.end })) {
      if (on && !clipAtTick(next, trackId, tick)) setNotice("A hit there needs a new clip, and the song has no room for another");
      return;
    }
    applySong(normalizeSong(next));
    if (on && first) auditionTrack(trackId);
    // The first hit on a track with no clip made one; it is the clip to show.
    if (!clip && trackId === track.id) setClipId(clipAtTick(songRef.current, trackId, tick)?.id ?? null);
  };

  const onStepsEnd = () => historyCommit(songRef.current, "");

  /** A drum's name was pressed: hear it, and select its track without moving the grid. */
  const onStepRow = (id: string) => {
    auditionTrack(id);
    if (id === track.id) return;
    const there = clipAtTick(song, id, stepWindow.start);
    setStickyWindow(stepWindow);
    setTrackId(id);
    setClipId(there?.id ?? null);
    // A long clip is paged from its own first bar; stay on the bars that were showing.
    if (there) setStepPage({ clip: there.id, page: Math.max(0, Math.floor((stepWindow.start - clipBars(song, there).start) / pageTicks)) });
    setSelection(new Set());
    stepRef.current = 0;
    setStepTick(0);
  };

  /** Another drum: a track with no clip yet, which its first hit makes. */
  const addDrum = (preset: string) => {
    const made: { id: string | null } = { id: null };
    mutateSong((next) => { made.id = addTrack(next, preset); }, "");
    const added = findTrack(songRef.current, made.id);
    setNotice(added ? `${added.name} added — click its boxes to write a beat` : `A song holds ${SONG_LIMITS.tracks} tracks`);
  };

  // -- the built-in beats ------------------------------------------------------

  /** Play a built-in beat by itself, round and round at the song's tempo; again to stop it. */
  const hearBeat = (entry: MusicBeat) => {
    if (hearing === entry.id) {
      stopBeat();
      return;
    }
    if (playerRef.current?.playing) stop();
    if (!beatPlayerRef.current) beatPlayerRef.current = createSongPlayer();
    const player = beatPlayerRef.current;
    void player.resume();
    const started = player.play(beatSong(entry, songRef.current.bpm), { from: 0, loop: true });
    setHearing(started ? entry.id : null);
    if (!started) setNotice("Audio is not available here");
  };

  // The tempo slider is just above the list: a beat being heard follows it.
  useEffect(() => {
    const entry = findBeat(hearing);
    if (entry && beatPlayerRef.current?.playing) beatPlayerRef.current.update(beatSong(entry, song.bpm));
  }, [song.bpm, hearing]);

  /** Add a built-in beat to the song, on its drum tracks, and show it in the grid. */
  const placeBeat = (entry: MusicBeat) => {
    stopBeat();
    const next = structuredClone(songRef.current);
    const placed = addBeat(next, entry);
    if (!placed) {
      setNotice(`No room for ${entry.name} — a song holds ${SONG_LIMITS.tracks} tracks and ${SONG_LIMITS.clips} clips`);
      return;
    }
    commitSong(next, "");
    const now = songRef.current;
    setTrackId(placed.tracks[0] ?? null);
    setClipId(placed.clips[0] ?? null);
    setSelection(new Set());
    const names = placed.tracks.map((id) => findTrack(now, id)?.name || "a drum");
    const on = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    const bar = Math.floor(placed.at / songBarTicks(now)) + 1;
    // A beat in triplets on a grid of sixteenths would be drawn in the wrong
    // boxes, so the grid goes to the step the beat is written in.
    const step = SONG_TICKS_PER_BEAT / entry.stepsPerBeat;
    const fitting = step % grid === 0 ? -1 : MUSIC_GRIDS.findIndex((candidate) => candidate.ticks === step);
    if (fitting >= 0) setGridIndex(fitting);
    setNotice(`${entry.name} added on ${on} from bar ${bar}`
      + (placed.repeats > 1 ? `, ${placed.repeats} times as linked clips` : "")
      + (fitting >= 0 ? ` · the grid is now ${MUSIC_GRIDS[fitting]!.label}` : "")
      + ` · it is usually played near ${entry.bpm} bpm`);
  };

  const beatList = beatGroups(song.beatsPerBar);

  // What can be done next, said in words, for whatever is on screen now.
  const hint = (() => {
    if (lengthGhost) {
      const sizing = findPattern(song, lengthGhost.pattern);
      const cut = sizing ? sizing.notes.filter((note) => note.at >= lengthGhost.beats * SONG_TICKS_PER_BEAT).length : 0;
      return `${sizing?.name || "The clip"}: ${formatBeats(lengthGhost.beats, song.beatsPerBar)}`
        + (cut > 0 ? ` — ${cut} note${cut === 1 ? "" : "s"} past the end would go` : "")
        + " · hold Alt for single beats";
    }
    if (counting) return "Counting in — a bar of clicks, then play the keys";
    if (showSteps && record && playing) return "Recording — play the keys, or keep clicking boxes · Rec or Space stops";
    if (showSteps) return "Click a box to switch a hit on or off · drag along a row to paint several · click a drum's name to hear it";
    if (!clip || !pattern) return `No clip is selected on ${track.name || "this track"} — add one, or click a clip on the timeline`;
    if (record && playing) return `Recording into ${pattern.name || "the clip"} — play the keys · Rec or Space stops`;
    if (stepEntry) return "Step entry: each key writes a note at the red marker and moves it on · press Rec to record in time instead";
    if (selection.size > 1) return `${selection.size} notes selected — drag to move them · arrows nudge · Ctrl+C copies · Ctrl+D repeats · Delete removes`;
    if (selection.size === 1) return "Drag the note to move it, or its right edge to change its length · double-click or Delete removes it";
    if (pattern.notes.length === 0) {
      return rollScale
        ? `Click the grid to write a note — it lands in ${scaleLabel} · or press Rec and play A to ;`
        : "Click the grid to write a note · or press Rec and play the keys";
    }
    return rollScale
      ? `Notes land in ${scaleLabel}: click to write one, drag to move one · hold Alt for a note outside it · double-click a note to delete it`
      : "Click the grid to write a note · drag over notes to select them · double-click a note to delete it";
  })();

  const { canUndo, canRedo } = history;
  const shared = toneUses(song, tone.id);
  const otherTones = song.tones.filter((candidate) => candidate.id !== tone.id);
  const toneUsers = (id: string) => song.tracks.filter((row) => row.tone === id).map((row) => row.name || "Untitled").join(", ");
  const linked = pattern ? patternUses(song, pattern.id) : 0;

  // The instrument picker is on two tabs: Track, where it is what the track
  // plays, and Instrument, where it is the sound to start shaping from.
  const instrumentPicker = (
    <select value={tone.id} title="The instrument this track plays" onChange={(event) => chooseInstrument(event.target.value)}>
      <option value={tone.id}>{tone.name || "Untitled"}</option>
      {MUSIC_INSTRUMENTS.map((group) => <optgroup label={group.title} key={group.title}>
        {group.presets.map((preset) => <option value={`preset:${preset}`} key={preset}>{preset}</option>)}
      </optgroup>)}
      {otherTones.length > 0 && <optgroup label="Already in this song">
        {otherTones.map((candidate) => <option value={`tone:${candidate.id}`} key={candidate.id}>{candidate.name || "Untitled"} ({toneUsers(candidate.id) || "not in use"})</option>)}
      </optgroup>}
    </select>
  );
  // The ways out, in one menu: the song's own file first, then the two for other programs.
  const exportItems: MenuItem[] = [
    {
      label: "Song file",
      hint: ".song.json",
      detail: "Everything, to open here again or to play in a game",
      run: () => { songFormat.download(songFormat.parse(song), song.name); setNotice("Exported the song file"); },
    },
    {
      label: "Audio",
      hint: ".wav",
      detail: loop
        ? "The song as audio, made to repeat without a seam because Loop is on"
        : "The song as audio, played once to its end — turn Loop on for one that repeats",
      run: () => {
        download(songToWav(song, { sampleRate: SAMPLE_RATE, loop }), "audio/wav", safeFilename(song.name, "song", "wav"));
        setNotice(loop ? "Exported a looping WAV" : "Exported WAV");
      },
    },
    {
      label: "MIDI file",
      hint: ".mid",
      detail: "The notes without the sounds, for another music program",
      run: () => { download(songToMidi(song) as BlobPart, "audio/midi", safeFilename(song.name, "song", "mid")); setNotice("Exported MIDI"); },
    },
  ];
  const songBars = Math.round(lengthTicks / songBarTicks(song));
  const songSeconds = Math.round((lengthTicks / SONG_TICKS_PER_BEAT) * (60 / song.bpm));
  const panelTitles: Record<MusicPanel, string> = {
    song: "The whole song: its tempo, its bar and its volume",
    track: `${track.name || "The selected track"}: its name, what it plays, its volume, and the selected clip`,
    instrument: `The sound ${track.name || "the selected track"} plays, and the sliders that shape it`,
  };
  const rollWidth = KEYS_WIDTH + patternTicks * tickWidth + 160;
  const rollHeight = RULER_HEIGHT + ROLL_ROWS * ROW_HEIGHT;

  return <div
    className="pattern-studio-backdrop"
    role="dialog" aria-modal="true" aria-label="Music Designer"
    style={{ "--studio-font-scale": fontScale } as CSSProperties}
    // A select keeps focus after a choice, and a focused select eats the
    // typing keys — which here are the piano. Hand focus back.
    onChange={(event) => { if (event.target instanceof HTMLSelectElement) event.target.blur(); }}
  >
    <div className="pattern-studio music-studio">
      <header className="pattern-studio-header">
        <div><span className="brand-mark">M</span><p><strong>MUSIC DESIGNER</strong><small>TONES · PIANO ROLL · TIMELINE</small></p></div>
        <NameField className="pattern-name" value={song.name} dirty={dirty} onChange={(value) => mutateSong((next) => { next.name = value; })} />
        <div className="pattern-header-actions">
          <button type="button" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}>Undo</button>
          <button type="button" title="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo}>Redo</button>
          <MenuButton label="Export" title="Save the song as a file: the song itself, its sound, or its notes as MIDI" items={exportItems} />
          <button type="button" title="Open a song file, or a MIDI file" onClick={() => importRef.current?.click()}>Import…</button>
          <input ref={importRef} className="hidden-input" type="file" accept="application/json,.json,.mid,.midi,audio/midi" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ""; }} />
          <FontScaleControl value={fontScale} onChange={setFontScale} />
        </div>
      </header>

      <div className="pattern-studio-body">
        <aside className="pattern-control-panel" ref={panelRef}>
          <div className="music-panel-tabs" role="tablist" aria-label="What to edit">
            {MUSIC_PANELS.map((id) => <button
              type="button" role="tab" key={id} id={`${panelId}-${id}`} data-panel={id}
              className={panel === id ? "active" : ""} aria-selected={panel === id} aria-controls={`${panelId}-panel`}
              tabIndex={panel === id ? 0 : -1} title={panelTitles[id]}
              onClick={() => showPanel(id)}
              onKeyDown={(event) => {
                // Arrows walk the tabs here, and do not also nudge the selected notes.
                const next = panelForKey(id, event.key);
                if (!next) return;
                event.preventDefault();
                event.stopPropagation();
                showPanel(next);
                event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-panel="${next}"]`)?.focus();
              }}>{id}</button>)}
          </div>
          <div role="tabpanel" id={`${panelId}-panel`} aria-labelledby={`${panelId}-${panel}`}>
          {panel === "song" && <section className="pattern-section">
            <div className="pattern-section-title"><h2>SONG</h2></div>
            <RangeControl label="TEMPO" value={song.bpm} min={SONG_RANGES.bpm[0]} max={SONG_RANGES.bpm[1]} step={1} unit=" bpm" onChange={(value) => mutateSong((next) => { next.bpm = value; })} />
            <div className="pattern-grid">
              <Field label="BEATS IN A BAR"><select value={song.beatsPerBar} onChange={(event) => mutateSong((next) => { next.beatsPerBar = Number(event.target.value); })}>{Array.from({ length: SONG_RANGES.beatsPerBar[1] }, (_, index) => index + 1).map((beats) => <option value={beats} key={beats}>{beats}</option>)}</select></Field>
              <RangeControl label="VOLUME" value={song.volume} min={0} max={1} step={0.01} onChange={(value) => mutateSong((next) => { next.volume = value; })} />
            </div>
            <p className="pattern-help">{songBars} bar{songBars === 1 ? "" : "s"}, about {songSeconds} second{songSeconds === 1 ? "" : "s"}, on {song.tracks.length} track{song.tracks.length === 1 ? "" : "s"}.</p>
          </section>}

          {panel === "song" && <section className="pattern-section music-beats">
            <div className="pattern-section-title"><h2>BEATS</h2></div>
            <p className="pattern-help">{beatList.length > 0
              ? "Ready-made drum parts. ▶ plays one by itself at the song's tempo. Add puts it on Kick, Snare and Hi-Hat tracks, in the first bars they have free, and then it is yours to change."
              : `No built-in beat fits ${song.beatsPerBar} beats in a bar: they are written for four, three and six.`}</p>
            {beatList.map((group) => <div className="music-beat-group" key={group.title}>
              <h3>{group.title}</h3>
              {group.beats.map((entry) => {
                const steps = entry.bars * entry.beatsPerBar * entry.stepsPerBeat;
                const heard = hearing === entry.id;
                return <div className={`music-beat${heard ? " hearing" : ""}`} key={entry.id}>
                  <button
                    type="button" className="music-beat-hear" aria-pressed={heard}
                    aria-label={heard ? `Stop ${entry.name}` : `Hear ${entry.name}`}
                    title={heard ? "Stop it" : `Hear ${entry.name} by itself, at the song's tempo (${song.bpm} bpm; it is usually played near ${entry.bpm})`}
                    onClick={() => hearBeat(entry)}
                  >{heard ? "■" : "▶"}</button>
                  <span className="music-beat-name">
                    <b>{entry.name}</b>
                    <svg viewBox={`0 0 ${steps} 3`} preserveAspectRatio="none" aria-hidden="true">
                      {DRUM_KINDS.map((kind, row) => beatSteps(entry, kind).map((velocity, index) => velocity > 0
                        ? <rect key={`${kind}${index}`} x={index + 0.1} y={row + 0.12} width={0.8} height={0.76} opacity={0.35 + velocity * 0.65} />
                        : null))}
                    </svg>
                  </span>
                  <button
                    type="button" className="music-beat-add"
                    title={`Add ${entry.name} to the song: ${entry.bars === 1 ? "one bar" : `${entry.bars} bars`}${entry.stepsPerBeat === 3 ? " of triplets" : ""}, repeated to the end of the song where the drum tracks are free`}
                    onClick={() => placeBeat(entry)}
                  >Add</button>
                </div>;
              })}
            </div>)}
          </section>}

          {panel === "track" && <section className="pattern-section">
            <div className="pattern-section-title">
              <h2>TRACK<small>{trackIndex + 1} OF {song.tracks.length}</small></h2>
              <div className="music-title-actions">
                <button
                  type="button" disabled={song.tracks.length >= SONG_LIMITS.tracks} onClick={copyTrack}
                  title="A second track that plays this one's part, to give another instrument. Its clips are linked to this track's: a note changed in one changes in both."
                >Duplicate</button>
                <button type="button" title="Remove this track and its clips" disabled={song.tracks.length < 2} onClick={() => { const id = track.id; mutateSong((next) => { removeTrack(next, id); }, ""); setTrackId(null); setClipId(null); }}>Remove</button>
              </div>
            </div>
            <Field label="NAME"><input value={track.name} onChange={(event) => editTrack((target) => { target.name = event.target.value; })} /></Field>
            <div className="pattern-grid">
              <RangeControl label="VOLUME" value={track.volume} min={0} max={1} step={0.01} onChange={(value) => editTrack((target) => { target.volume = value; })} />
              <Toggle label="Muted" checked={track.muted} onChange={(muted) => editTrack((target) => { target.muted = muted; })} />
            </div>
            <div className="music-plays">
              <Field label="PLAYS">{instrumentPicker}</Field>
              <button type="button" title="Open the Instrument tab, where the sliders shape this sound" onClick={() => showPanel("instrument")}>Shape it…</button>
            </div>
          </section>}

          {panel === "track" && !(pattern && clip) && <section className="pattern-section">
            <div className="pattern-section-title">
              <h2>CLIP</h2>
              <button type="button" title="A new, empty clip after the last one on this track" onClick={newClip}>+ New</button>
            </div>
            <p className="pattern-help">No clip is selected on {track.name || "this track"}. Click one on the timeline, or add one.</p>
          </section>}

          {panel === "track" && pattern && clip && <section className="pattern-section">
            <div className="pattern-section-title">
              <h2>CLIP<small>{pattern.notes.length} NOTES</small></h2>
              <div className="music-title-actions">
                <button type="button" title="A new, empty clip after the last one on this track" onClick={newClip}>+ New</button>
                <button type="button" title="Delete this clip" onClick={() => { const id = clip.id; mutateSong((next) => { removeClip(next, id); }, ""); setClipId(null); }}>Delete</button>
              </div>
            </div>
            <div className="pattern-grid">
              <Field label="PATTERN"><input value={pattern.name} onChange={(event) => editPattern((target) => { target.name = event.target.value; })} /></Field>
              <Field label="LENGTH (BEATS)"><BeatsInput key={pattern.id} value={pattern.beats} max={SONG_LIMITS.beats} onCommit={(beats) => {
                const longer = beats * SONG_TICKS_PER_BEAT;
                const blocked = song.clips.some((other) => other.pattern === pattern.id && !clipFits(song, other.track, other.at, longer, other.id));
                if (blocked) { setNotice("No room to make it longer — move the next clip first"); return; }
                editPattern((target) => { setPatternBeats(target, beats); });
              }} /></Field>
            </div>
            <div className="pattern-inline-actions">
              <button type="button" title="Play this clip again straight after itself. The two stay linked: a note changed in one changes in both." onClick={() => { const id = clip.id; let made: string | null = null; mutateSong((next) => { made = duplicateClip(next, id); }, ""); if (made) { setClipId(made); setNotice("A linked copy — a note changed in one changes in both · Unlink gives it its own notes"); } }}>Linked copy</button>
              <button type="button" title="Give this clip its own copy of the notes, so changing it changes nothing else" disabled={linked < 2} onClick={() => { const id = clip.id; mutateSong((next) => { unlinkClip(next, id); }, ""); setNotice("Unlinked — this clip has its own notes now"); }}>Unlink</button>
              <button type="button" title="Pull the start of every note to the nearest grid step" disabled={pattern.notes.length === 0} onClick={() => { editPattern((target) => { quantizePattern(target, grid); }, ""); setSelection(new Set()); }}>Quantize</button>
              {rollScale && <button type="button" title={`Move every note outside ${scaleLabel} onto the nearest note in it`} disabled={!pattern.notes.some((note) => !inScale(note.pitch, rollScale))} onClick={fitToKey}>Fit to key</button>}
            </div>
            {linked > 1 && <p className="pattern-help">Linked to {linked - 1} other clip{linked === 2 ? "" : "s"}, dashed on the timeline: a note or a length changed here changes in each. Unlink gives this one its own.</p>}
            {selectedNotes.length > 0 && <RangeControl
              label={`VELOCITY · ${selectedNotes.length} NOTE${selectedNotes.length === 1 ? "" : "S"}`}
              value={selectedNotes[0]!.velocity} min={0.05} max={1} step={0.01}
              onChange={(value) => editPattern((target) => { setNoteVelocity(target, selection, value); }, "velocity")} />}
          </section>}

          {panel === "instrument" && <section className="pattern-section">
            <div className="pattern-section-title">
              <h2>INSTRUMENT<small>ON {(track.name || "this track").toUpperCase()}</small></h2>
              {shared > 1 && <button type="button" title="Give this track its own copy of the sound, so changing it changes no other track" onClick={() => { const id = track.id; mutateSong((next) => { unlinkTone(next, id); }, ""); }}>Make own copy</button>}
            </div>
            <div className="music-tone-preview"><canvas ref={toneCanvasRef} aria-label="The instrument's waveform" /></div>
            <div className="pattern-grid">
              <Field label="PLAYS">{instrumentPicker}</Field>
              <Field label="ITS NAME"><input value={tone.name} onChange={(event) => editTone((target) => { target.name = event.target.value; })} /></Field>
            </div>
            <p className="pattern-help">{shared > 1
              ? `${shared} tracks play this instrument: a change below is heard on each.`
              : "Play a key to hear it. The sliders below shape the sound."}</p>
          </section>}

          {panel === "instrument" && TONE_FIELDS.map((group) => {
            const controls = group.fields.map(toneControl).filter(Boolean);
            if (controls.length === 0) return null;
            return <section className="pattern-section" key={group.title}>
              <div className="pattern-section-title"><h2>{group.title.toUpperCase()}</h2></div>
              {/* Two to a row, so a whole instrument is about a screen. */}
              <div className="music-tone-grid">{controls}</div>
            </section>;
          })}
          </div>
        </aside>

        <section className="music-main" onDragStart={(event) => event.preventDefault()}>
          <div className="pattern-preview-toolbar music-toolbar">
            <button type="button" className="primary" onClick={toggleSong} aria-pressed={playing && !section} title="Play the whole song, from the marker on the timeline (Space)">{playing && !section ? "■ Stop" : "▶ Song"}</button>
            <button type="button" className={playing && section ? "music-looping" : ""} onClick={toggleClip} disabled={!clip} aria-pressed={playing && section !== null} title="Loop the bars of the selected clip, with every track that plays there (Shift+Space). Solo a track to hear it alone.">{playing && section ? "■ Stop" : "▶ Clip"}</button>
            <button type="button" title="Back to the start (Home)" onClick={() => { setStartTick(0); if (playing) play(0); }}>⏮</button>
            <button type="button" className={record ? "music-armed" : ""} aria-pressed={record} title="Record (R): a bar of clicks, then the clip's bars play and what the keys play is written into the clip — round and round with Loop on, once with it off. While the song is playing, it starts and stops the writing." onClick={toggleRecord}>● Rec</button>
            <button type="button" className={stepEntry ? "music-armed" : ""} aria-pressed={stepEntry} title="Step entry (Shift+R): with the song stopped, each key you press writes a note at the red marker and moves it on. A chord lands on one step." onClick={() => setStepEntry(!stepEntry)}>Step</button>
            <strong className="music-readout" ref={readoutRef} aria-label="Position" title="Bar, beat and sixteenth">1.1.1</strong>
            <Toggle label="Loop" title="Start the song again when it reaches the end" checked={loop} onChange={changeLoop} />
            <Toggle label="Click" title="The metronome: a click on every beat while it plays. Rec counts a bar in with it whether this is on or not." checked={click} onChange={changeClick} />
            <Field label="GRID"><select value={gridIndex} title="The step notes snap to" onChange={(event) => setGridIndex(Number(event.target.value))}>{MUSIC_GRIDS.map((entry, index) => <option value={index} key={entry.label}>{entry.label}</option>)}</select></Field>
            <Field label="ZOOM"><select value={zoom} title="How wide the piano roll and the drum grid are drawn" onChange={(event) => setZoom(Number(event.target.value))}>{ZOOMS.map((entry, index) => <option value={index} key={entry}>{entry * 100}%</option>)}</select></Field>
            <button type="button" className={showSteps ? "music-view-on" : ""} aria-pressed={showSteps} title="Show this track as a drum grid: a box for every step, clicked on and off. Off is the piano roll. Drum tracks open this way." onClick={() => { const id = track.id; setStepsChoice((current) => ({ ...current, [id]: !showSteps })); }}>▦ Steps</button>
            <Field label="KEY"><select value={keyRoot ?? "off"} title="The key the tune is in. The piano roll lights its notes, a note you write or drag lands on one, and A to ; play them." onChange={(event) => chooseKey(event.target.value)}>
              <option value="off">Off</option>
              {MUSIC_KEY_NAMES.map((name, root) => <option value={root} key={name}>{name}</option>)}
              <option value="guess">Find it from the notes</option>
            </select></Field>
            {keyRoot !== null && <select className="music-scale" aria-label="Scale" title="The scale in that key. Major and minor are the two to try first." value={scaleKind} onChange={(event) => setScaleKind(event.target.value)}>
              {MUSIC_SCALES.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
            </select>}
            <div className="music-octave" role="group" aria-label="Keyboard octave">
              <button type="button" title="Octave down (Z)" onClick={() => setOctave(Math.max(0, octave - 1))}>−</button>
              <span>OCT {octave}</span>
              <button type="button" title="Octave up (X)" onClick={() => setOctave(Math.min(8, octave + 1))}>+</button>
            </div>
            <button type="button" onClick={() => void connectMidi()} title="Play this track from a MIDI keyboard (Chrome or Edge)">MIDI</button>
            {midiStatus && <span className="music-midi-status">{midiStatus}</span>}
          </div>

          <div className="music-timeline" ref={timelineRef} style={{ "--music-bar": `${barTicks * TIMELINE_TICK}px`, "--music-beat": `${TIMELINE_BEAT}px` } as CSSProperties}>
            <div className="music-timeline-inner" style={{ width: TRACK_HEAD + timelineTicks * TIMELINE_TICK }}>
              <div className="music-row music-ruler-row">
                <div className="music-track-head">
                  <select
                    className="music-add-track" value="" aria-label="Add a track"
                    title="Add a track: pick the instrument it plays"
                    disabled={song.tracks.length >= SONG_LIMITS.tracks}
                    onChange={(event) => {
                      if (event.target.value === BEATS_OPTION) showPanel("song");
                      else if (event.target.value) newTrack(event.target.value);
                    }}
                  >
                    <option value="">+ Track…</option>
                    {MUSIC_INSTRUMENTS.map((group) => <optgroup label={group.title} key={group.title}>
                      {group.presets.map((preset) => <option value={preset} key={preset}>{preset}</option>)}
                    </optgroup>)}
                    <optgroup label="Ready-made">
                      <option value={BEATS_OPTION}>A drum beat…</option>
                    </optgroup>
                  </select>
                </div>
                <div className="music-ruler" onPointerDown={seek} title="Click to set where the song plays from">
                  {Array.from({ length: timelineBars }, (_, bar) => <span key={bar} style={{ left: bar * barTicks * TIMELINE_TICK }}>{bar + 1}</span>)}
                  {playing && section && <i className="music-loop-range" style={{ left: section.start * TIMELINE_TICK, width: (section.end - section.start) * TIMELINE_TICK }} title="The bars that are looping" />}
                  <i className="music-song-end" style={{ left: lengthTicks * TIMELINE_TICK }} title="The end of the song" />
                </div>
              </div>
              {song.tracks.map((row, index) => <div
                className={`music-row${row.id === track.id ? " selected" : ""}${(anySolo ? !solo.has(row.id) : row.muted) ? " muted" : ""}`}
                key={row.id} data-track={row.id}
                style={{ "--music-track": trackColour(index) } as CSSProperties}
              >
                <div className="music-track-head" onPointerDown={() => selectTrack(row.id)} title="Click to select this track: the keys play its instrument">
                  <b>{row.name || "Untitled"}</b>
                  <span className="music-track-buttons">
                    <button type="button" className={row.muted ? "music-armed" : ""} aria-pressed={row.muted} title="Mute this track" onClick={() => { const id = row.id; mutateSong((next) => { const target = findTrack(next, id); if (target) target.muted = !target.muted; }, ""); }}>M</button>
                    <button type="button" className={solo.has(row.id) ? "music-solo" : ""} aria-pressed={solo.has(row.id)} title="Solo: hear only this track, and any others that are soloed" onClick={() => toggleSolo(row.id)}>S</button>
                  </span>
                </div>
                <div className="music-lane" onDoubleClick={(event) => { if (event.target === event.currentTarget) addClipAt(row.id, event.clientX, event.currentTarget); }} title="Double-click to add a clip">
                  {song.clips.map((entry) => {
                    const ghost = clipGhost?.id === entry.id ? clipGhost : null;
                    if ((ghost?.track ?? entry.track) !== row.id) return null;
                    const source = findPattern(song, entry.pattern);
                    if (!source) return null;
                    const sizing = lengthGhost?.pattern === source.id;
                    const ticks = (sizing ? lengthGhost.beats : source.beats) * SONG_TICKS_PER_BEAT;
                    const sibling = !!clip && entry.id !== clip.id && entry.pattern === clip.pattern;
                    let low = 127;
                    let high = 0;
                    for (const note of source.notes) { low = Math.min(low, note.pitch); high = Math.max(high, note.pitch); }
                    if (high - low < 11) { const middle = source.notes.length > 0 ? Math.round((low + high) / 2) : 60; low = middle - 6; high = middle + 6; }
                    return <button
                      type="button" key={entry.id}
                      className={`music-clip${entry.id === clip?.id ? " selected" : ""}${sibling ? " linked" : ""}${ghost ? " dragging" : ""}${sizing ? " sizing" : ""}`}
                      style={{ left: (ghost?.at ?? entry.at) * TIMELINE_TICK, width: ticks * TIMELINE_TICK }}
                      title={`${source.name} — drag to move, or drag its right edge for its length · Alt for beats${sibling ? " · linked to the selected clip" : ""}`}
                      onPointerDown={(event) => onClipDown(event, entry.id)}
                    >
                      <span>{source.name}</span>
                      <svg viewBox={`0 0 ${ticks} ${high - low + 1}`} preserveAspectRatio="none" aria-hidden="true">
                        {source.notes.map((note) => <rect key={noteKey(note)} x={note.at} y={high - note.pitch} width={note.length} height={1} />)}
                      </svg>
                      <i className="music-clip-edge" aria-hidden="true" />
                    </button>;
                  })}
                </div>
              </div>)}
              <div className="music-playhead" ref={timelineHeadRef} />
            </div>
          </div>

          <div className="music-roll">
            <canvas ref={rollCanvasRef} className="music-roll-canvas" aria-label="Piano roll" />
            {shown
              ? <>
                  <div
                    ref={rollScrollRef} className="music-roll-scroll"
                    onScroll={() => drawRollRef.current()}
                    onPointerDown={onRollDown} onPointerMove={onRollMove} onPointerUp={onRollUp} onPointerCancel={onRollUp}
                    onDoubleClick={onRollDouble}
                    onContextMenu={(event) => event.preventDefault()}
                  ><div style={{ width: rollWidth, height: rollHeight }} /></div>
                  {shown.notes.length === 0 && !marquee && <p className="music-roll-hint"><span>Click the grid to write a note.<br />Or press <b>● Rec</b> and play the keys.</span></p>}
                </>
              : <div className="music-roll-empty">
                  <p>No clip is selected on {track.name || "this track"}.</p>
                  <button type="button" onClick={newClip}>+ Add a clip</button>
                  <small>or double-click an empty part of the track's row above</small>
                </div>}
            {showSteps && <MusicSteps
              rows={stepRows}
              stepsPerBeat={SONG_TICKS_PER_BEAT / grid} beatsPerBar={song.beatsPerBar}
              firstBeat={stepWindow.start / SONG_TICKS_PER_BEAT}
              stepWidth={grid * stepTickWidth} nameWidth={TRACK_HEAD}
              scrollRef={stepsScrollRef} headRef={stepsHeadRef}
              onStep={onStep} onStepsEnd={onStepsEnd} onRow={onStepRow}
              corner={stepPages > 1
                ? <span className="music-steps-pages">
                    <button type="button" title="The bars before these" disabled={stepPageNow === 0} onClick={() => setStepPage({ clip: clip?.id ?? null, page: stepPageNow - 1 })}>◀</button>
                    <b>{stepLabel}</b>
                    <button type="button" title="The bars after these" disabled={stepPageNow >= stepPages - 1} onClick={() => setStepPage({ clip: clip?.id ?? null, page: stepPageNow + 1 })}>▶</button>
                  </span>
                : <b className="music-steps-label">{stepLabel}</b>}
              footer={<select
                className="music-add-track" value="" aria-label="Add a drum"
                title="Add a drum to the grid: a new track that plays it"
                disabled={song.tracks.length >= SONG_LIMITS.tracks}
                onChange={(event) => {
                  if (event.target.value === BEATS_OPTION) showPanel("song");
                  else if (event.target.value) addDrum(event.target.value);
                }}
              >
                <option value="">+ Drum…</option>
                {DRUM_INSTRUMENTS.map((preset) => <option value={preset} key={preset}>{preset}</option>)}
                <optgroup label="Ready-made">
                  <option value={BEATS_OPTION}>A whole beat…</option>
                </optgroup>
              </select>}
            />}
          </div>

          <div className="music-keys" onPointerDown={onKeysDown} onPointerMove={onKeysMove} onPointerUp={onKeysUp} onPointerCancel={onKeysUp} style={{ "--music-track": colour } as CSSProperties}>
            {keyboard.whites.map((pitch) => <div key={pitch} data-pitch={pitch} className={`music-key${keyScaleClass(pitch)}${heldPitches.includes(pitch) ? " held" : ""}`}>
              <em>{keyLabel(pitch)}</em>{(rollScale ? (pitch - rollScale.root) % 12 === 0 : pitch % 12 === 0) && <span>{pitchName(pitch)}</span>}
            </div>)}
            {keyboard.blacks.map(({ pitch, after }) => <div key={pitch} data-pitch={pitch} className={`music-key black${keyScaleClass(pitch)}${heldPitches.includes(pitch) ? " held" : ""}`} style={{ left: `${(after / keyboard.whites.length) * 100}%`, width: `${(0.62 / keyboard.whites.length) * 100}%` }}>
              <em>{keyLabel(pitch)}</em>
            </div>)}
          </div>
        </section>
      </div>

      <CommitFooter className="pattern-studio-footer" onCancel={cancel} onSave={save} left={<p className="music-status"><strong className={notice ? "music-notice" : ""} aria-live="polite">{notice?.text ?? hint}</strong><span>Space plays the song · Shift+Space loops the clip · {rollScale ? `A to ; play ${scaleLabel}` : "A to ; are piano keys"} · Z and X shift the octave · R records</span></p>} />
    </div>
  </div>;
}
