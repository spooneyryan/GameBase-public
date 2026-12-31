// The React-free half of the music designer: the grid, the piano roll's
// geometry, which computer key is which note, and every edit to a song as a
// function over a draft. Pure so the tests can hold each one still, and so
// MusicStudio.tsx is left with nothing but pointers and pixels.
//
// The edits MUTATE the draft they are given. The designer hands each one a
// structuredClone of the document and normalizes what comes back, which is
// the same contract every mutator in this package's designers has.

import {
  SONG_LIMITS,
  SONG_TICKS_PER_BEAT,
  TONE_PRESETS,
  createTonePreset,
  nextSongId,
  songBarTicks,
  type SongClip,
  type SongDefinition,
  type SongNote,
  type SongPattern,
  type SongTone,
  type SongTrack,
} from "@ccllc/arcade/song";

// -- the grid ---------------------------------------------------------------

export interface MusicGrid {
  label: string;
  /** Ticks in one step. */
  ticks: number;
}

/** The steps a note can snap to: straight divisions of the beat, then triplets. */
export const MUSIC_GRIDS: readonly MusicGrid[] = [
  { label: "1/4", ticks: SONG_TICKS_PER_BEAT },
  { label: "1/8", ticks: SONG_TICKS_PER_BEAT / 2 },
  { label: "1/16", ticks: SONG_TICKS_PER_BEAT / 4 },
  { label: "1/32", ticks: SONG_TICKS_PER_BEAT / 8 },
  { label: "1/8T", ticks: SONG_TICKS_PER_BEAT / 3 },
  { label: "1/16T", ticks: SONG_TICKS_PER_BEAT / 6 },
];

/** The step a position falls IN: where a click on the grid puts a note. */
export const floorToGrid = (tick: number, grid: number): number => Math.floor(tick / grid) * grid;

/** The nearest step: where a played or dragged note lands. */
export const roundToGrid = (tick: number, grid: number): number => Math.round(tick / grid) * grid;

/** "3.2.1" — bar, beat and sixteenth, each from one, the way a transport reads. */
export function formatPosition(tick: number, beatsPerBar: number): string {
  const whole = Math.max(0, Math.floor(tick));
  const beat = Math.floor(whole / SONG_TICKS_PER_BEAT);
  const sixteenth = Math.floor((whole % SONG_TICKS_PER_BEAT) / (SONG_TICKS_PER_BEAT / 4));
  return `${Math.floor(beat / beatsPerBar) + 1}.${(beat % beatsPerBar) + 1}.${sixteenth + 1}`;
}

/**
 * The beats still to be clicked in a count-in with this many ticks to go: 4,
 * 3, 2, 1 through a bar of four, and 0 once the song has started.
 */
export function countInBeats(ticksToGo: number): number {
  return ticksToGo > 0 ? Math.ceil(ticksToGo / SONG_TICKS_PER_BEAT) : 0;
}

/** The tabs of the designer's left panel: the song, the selected track with its clip, and the track's instrument. */
export type MusicPanel = "song" | "track" | "instrument";

export const MUSIC_PANELS: readonly MusicPanel[] = ["song", "track", "instrument"];

/**
 * The tab a key moves to from this one, as a row of tabs is walked from the
 * keyboard: the arrows go to the next and the one before, round the ends,
 * and Home and End go to the first and the last. Null for any other key.
 */
export function panelForKey(current: MusicPanel, key: string): MusicPanel | null {
  const index = MUSIC_PANELS.indexOf(current);
  const count = MUSIC_PANELS.length;
  if (index < 0) return null;
  if (key === "ArrowRight") return MUSIC_PANELS[(index + 1) % count]!;
  if (key === "ArrowLeft") return MUSIC_PANELS[(index + count - 1) % count]!;
  if (key === "Home") return MUSIC_PANELS[0]!;
  if (key === "End") return MUSIC_PANELS[count - 1]!;
  return null;
}

// -- the piano roll ---------------------------------------------------------

/** Rows in the roll: every MIDI note, the highest at the top. */
export const ROLL_ROWS = 128;

export interface RollView {
  /** Pixels a tick is wide. */
  tickWidth: number;
  /** Pixels a row is tall. */
  rowHeight: number;
  /** Width of the keys drawn down the left edge. */
  keysWidth: number;
  scrollX: number;
  scrollY: number;
}

/** The pitch under a y coordinate of the roll's viewport. */
export function rollPitchAt(y: number, view: RollView): number {
  return Math.max(0, Math.min(127, 127 - Math.floor((y + view.scrollY) / view.rowHeight)));
}

/** The tick under an x coordinate of the roll's viewport. Negative inside the keys. */
export function rollTickAt(x: number, view: RollView): number {
  return (x - view.keysWidth + view.scrollX) / view.tickWidth;
}

/** Where a note is drawn, in viewport pixels. */
export function rollNoteRect(note: SongNote, view: RollView): { x: number; y: number; width: number; height: number } {
  return {
    x: view.keysWidth + note.at * view.tickWidth - view.scrollX,
    y: (127 - note.pitch) * view.rowHeight - view.scrollY,
    width: Math.max(2, note.length * view.tickWidth),
    height: view.rowHeight,
  };
}

/** The scroll offset that puts a pitch in the middle of a viewport `height` tall. */
export function rollScrollFor(pitch: number, height: number, rowHeight: number): number {
  const centre = (127 - pitch + 0.5) * rowHeight;
  return Math.max(0, Math.min(ROLL_ROWS * rowHeight - height, centre - height / 2));
}

/**
 * Which part of a note an x coordinate of the viewport is on: its right edge,
 * which stretches it, or its body, which moves it. The edge is at most seven
 * pixels and never more than half the note, so a short note can still be moved.
 */
export function rollNotePart(note: SongNote, x: number, view: RollView): "body" | "edge" {
  const box = rollNoteRect(note, view);
  return x >= box.x + box.width - Math.min(7, box.width / 2) ? "edge" : "body";
}

/**
 * Where a scroller should sit to keep a moving playhead in view, or null to
 * leave it alone. `head` and `last` are the playhead now and a frame ago, in
 * the same content pixels `scroll` counts; `last` is null on the first frame.
 *
 * It turns the page only when the playhead walked out of view by itself —
 * it was visible a frame ago under the scroll there is now. Someone who
 * scrolled away to look at something else is left where they are until the
 * playhead comes back to them.
 */
export function followScroll(head: number, last: number | null, scroll: number, width: number): number | null {
  const seen = (x: number) => x >= scroll && x <= scroll + width;
  if (width <= 0 || seen(head)) return null;
  if (last !== null && !seen(last)) return null;
  return Math.max(0, head - Math.min(24, width / 4));
}

/** A note's identity inside its pattern. The contract allows one note per key per moment, so this is unique. */
export const noteKey = (note: { at: number; pitch: number }): string => `${note.at}:${note.pitch}`;

/** The note covering a tick on a pitch, or undefined. The latest-starting one wins where two overlap. */
export function noteAt(pattern: SongPattern, tick: number, pitch: number): SongNote | undefined {
  let found: SongNote | undefined;
  for (const note of pattern.notes) {
    if (note.pitch === pitch && tick >= note.at && tick < note.at + note.length) found = note;
  }
  return found;
}

/**
 * The notes a rectangle dragged over the roll touches: every note that sounds
 * between the two ticks on a pitch between the two pitches, corners in any
 * order. A rectangle with no width still takes the notes under its line.
 */
export function notesInRect(pattern: SongPattern, tickA: number, tickB: number, pitchA: number, pitchB: number): Set<string> {
  const from = Math.min(tickA, tickB);
  const to = Math.max(tickA, tickB);
  const low = Math.min(pitchA, pitchB);
  const high = Math.max(pitchA, pitchB);
  const found = new Set<string>();
  for (const note of pattern.notes) {
    if (note.pitch < low || note.pitch > high) continue;
    if (note.at <= to && note.at + note.length > from) found.add(noteKey(note));
  }
  return found;
}

/** The middle of the notes in a pattern, for opening the roll on them; middle C when there are none. */
export function patternCentrePitch(pattern: SongPattern | undefined): number {
  if (!pattern || pattern.notes.length === 0) return 60;
  let low = 127;
  let high = 0;
  for (const note of pattern.notes) {
    low = Math.min(low, note.pitch);
    high = Math.max(high, note.pitch);
  }
  return Math.round((low + high) / 2);
}

// -- computer keys ----------------------------------------------------------

/**
 * The typing keyboard as a piano: the home row is the white keys from C, the
 * row above it the black keys between them — the layout trackers have used
 * since the Amiga. Keyed by KeyboardEvent.code, so it is the same shape on
 * every keyboard layout.
 */
export const MUSIC_KEY_SEMITONES: Readonly<Record<string, number>> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
  KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};

/** The pitch a typing key plays at an octave (4 puts A on middle C), or null for a key that is not a note. */
export function keyPitch(code: string, octave: number): number | null {
  const semitone = MUSIC_KEY_SEMITONES[code];
  if (semitone === undefined) return null;
  const pitch = (octave + 1) * 12 + semitone;
  return pitch >= 0 && pitch <= 127 ? pitch : null;
}

// -- finding things ---------------------------------------------------------

export const findTrack = (song: SongDefinition, id: string | null): SongTrack | undefined =>
  song.tracks.find((track) => track.id === id);
export const findClip = (song: SongDefinition, id: string | null): SongClip | undefined =>
  song.clips.find((clip) => clip.id === id);
export const findPattern = (song: SongDefinition, id: string | null | undefined): SongPattern | undefined =>
  song.patterns.find((pattern) => pattern.id === id);
export const findTone = (song: SongDefinition, id: string | null | undefined): SongTone | undefined =>
  song.tones.find((tone) => tone.id === id);

/** How many clips play a pattern. More than one means an edit to it is heard in each. */
export const patternUses = (song: SongDefinition, patternId: string): number =>
  song.clips.filter((clip) => clip.pattern === patternId).length;

/** How many tracks play a tone. */
export const toneUses = (song: SongDefinition, toneId: string): number =>
  song.tracks.filter((track) => track.tone === toneId).length;

/** A clip's extent on the timeline, in ticks. */
export function clipSpan(song: SongDefinition, clip: SongClip): { start: number; end: number } {
  const beats = findPattern(song, clip.pattern)?.beats ?? 0;
  return { start: clip.at, end: clip.at + beats * SONG_TICKS_PER_BEAT };
}

/**
 * Whether a clip of `length` ticks fits on a track at `at` without lying over
 * another. `ignore` is the clip being moved, which does not block itself.
 */
export function clipFits(song: SongDefinition, trackId: string, at: number, length: number, ignore?: string): boolean {
  if (at < 0) return false;
  return song.clips.every((clip) => {
    if (clip.track !== trackId || clip.id === ignore) return true;
    const span = clipSpan(song, clip);
    return at >= span.end || at + length <= span.start;
  });
}

/**
 * The longest a pattern can be, in beats, with every clip that plays it still
 * clear of the clip after it on its track. Clips of one pattern are one
 * length, so the tightest of them decides.
 */
export function maxPatternBeats(song: SongDefinition, patternId: string): number {
  let room: number = SONG_LIMITS.beats;
  for (const clip of song.clips) {
    if (clip.pattern !== patternId) continue;
    for (const other of song.clips) {
      if (other === clip || other.track !== clip.track || other.at <= clip.at) continue;
      room = Math.min(room, Math.floor((other.at - clip.at) / SONG_TICKS_PER_BEAT));
    }
  }
  return Math.max(0, room);
}

/**
 * A pattern's length in beats as a clip's right edge is dragged `ticks` from
 * where it was: pulled to `snap` beats (a bar, or one beat), never shorter
 * than one of those, and never longer than `max`.
 */
export function dragPatternBeats(beats: number, ticks: number, snap: number, max: number): number {
  const step = Math.max(1, Math.round(snap));
  const wanted = Math.round((beats + ticks / SONG_TICKS_PER_BEAT) / step) * step;
  return Math.max(1, Math.min(Math.floor(max), Math.max(step, wanted)));
}

/** "2 bars", "1 bar and 2 beats", "3 beats": a length in beats, said in words. */
export function formatBeats(beats: number, beatsPerBar: number): string {
  const whole = Math.max(0, Math.round(beats));
  const perBar = Math.max(1, Math.round(beatsPerBar));
  const bars = Math.floor(whole / perBar);
  const rest = whole % perBar;
  const said = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  if (bars === 0) return said(rest, "beat");
  return rest === 0 ? said(bars, "bar") : `${said(bars, "bar")} and ${said(rest, "beat")}`;
}

/** The first bar line at or after `from` where a clip of `length` ticks fits on a track. */
export function firstFreeBar(song: SongDefinition, trackId: string, length: number, from = 0): number {
  const bar = songBarTicks(song);
  let at = Math.ceil(Math.max(0, from) / bar) * bar;
  while (!clipFits(song, trackId, at, length)) at += bar;
  return at;
}

// -- edits to a pattern -----------------------------------------------------

const patternTicks = (pattern: SongPattern): number => pattern.beats * SONG_TICKS_PER_BEAT;

const sortNotes = (pattern: SongPattern): void => {
  pattern.notes.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
};

/**
 * Put a note in a pattern, replacing one already on that key at that moment.
 * Returns the note as stored — clipped to the pattern — or null when it
 * falls outside the pattern or the pattern is full.
 */
export function putNote(pattern: SongPattern, note: SongNote): SongNote | null {
  const length = patternTicks(pattern);
  const at = Math.round(note.at);
  const pitch = Math.round(note.pitch);
  if (at < 0 || at >= length || pitch < 0 || pitch > 127) return null;
  const stored: SongNote = {
    at,
    pitch,
    length: Math.max(1, Math.min(Math.round(note.length), length - at)),
    velocity: Math.max(0.05, Math.min(1, note.velocity)),
  };
  const existing = pattern.notes.findIndex((candidate) => candidate.at === at && candidate.pitch === pitch);
  if (existing >= 0) pattern.notes[existing] = stored;
  else if (pattern.notes.length >= SONG_LIMITS.notes) return null;
  else pattern.notes.push(stored);
  sortNotes(pattern);
  return stored;
}

/** Remove the notes with these keys. Returns how many went. */
export function removeNotes(pattern: SongPattern, keys: ReadonlySet<string>): number {
  const before = pattern.notes.length;
  pattern.notes = pattern.notes.filter((note) => !keys.has(noteKey(note)));
  return before - pattern.notes.length;
}

/**
 * Move the notes with these keys by ticks and semitones, together: the move
 * is shortened until every one of them stays inside the pattern and on the
 * keyboard, so a chord dragged against an edge keeps its shape. A moved note
 * that lands on another replaces it. Returns the new keys.
 */
export function moveNotes(pattern: SongPattern, keys: ReadonlySet<string>, ticks: number, semitones: number): Set<string> {
  const moving = pattern.notes.filter((note) => keys.has(noteKey(note)));
  if (moving.length === 0) return new Set();
  const length = patternTicks(pattern);
  let dt = Math.round(ticks);
  let dp = Math.round(semitones);
  for (const note of moving) {
    dt = Math.max(dt, -note.at);
    dt = Math.min(dt, length - note.length - note.at);
    dp = Math.max(dp, -note.pitch);
    dp = Math.min(dp, 127 - note.pitch);
  }
  const moved = moving.map((note) => ({ ...note, at: note.at + dt, pitch: note.pitch + dp }));
  const landing = new Set(moved.map(noteKey));
  pattern.notes = pattern.notes.filter((note) => !keys.has(noteKey(note)) && !landing.has(noteKey(note)));
  pattern.notes.push(...moved);
  sortNotes(pattern);
  return landing;
}

/** Set the length of the notes with these keys, each clipped to at least `minimum` and to the pattern's end. */
export function resizeNotes(pattern: SongPattern, keys: ReadonlySet<string>, length: number, minimum = 1): void {
  const end = patternTicks(pattern);
  for (const note of pattern.notes) {
    if (keys.has(noteKey(note))) note.length = Math.max(minimum, Math.min(Math.round(length), end - note.at));
  }
}

/** Set the velocity of the notes with these keys. */
export function setNoteVelocity(pattern: SongPattern, keys: ReadonlySet<string>, velocity: number): void {
  for (const note of pattern.notes) {
    if (keys.has(noteKey(note))) note.velocity = Math.max(0.05, Math.min(1, velocity));
  }
}

/** Notes lifted out of a pattern: starts counted from the first of them. */
export interface NoteCopy {
  notes: SongNote[];
  /** Ticks from the first note's start to the last note's end. */
  span: number;
}

/** The extent of the notes with these keys, or null when there are none. */
export function notesSpan(pattern: SongPattern, keys: ReadonlySet<string>): { start: number; end: number } | null {
  let start = Infinity;
  let end = -Infinity;
  for (const note of pattern.notes) {
    if (!keys.has(noteKey(note))) continue;
    start = Math.min(start, note.at);
    end = Math.max(end, note.at + note.length);
  }
  return start === Infinity ? null : { start, end };
}

/** Copy the notes with these keys, or null when there are none. The pattern is not changed. */
export function copyNotes(pattern: SongPattern, keys: ReadonlySet<string>): NoteCopy | null {
  const span = notesSpan(pattern, keys);
  if (!span) return null;
  return {
    notes: pattern.notes.filter((note) => keys.has(noteKey(note))).map((note) => ({ ...note, at: note.at - span.start })),
    span: span.end - span.start,
  };
}

/**
 * Write copied notes into a pattern with the first of them at `at`. A note
 * that would start past the end is left out and counted in `dropped`; one
 * that crosses the end is cut there; one that lands on another replaces it.
 * Returns the keys of what was written.
 */
export function pasteNotes(pattern: SongPattern, copy: NoteCopy, at: number): { keys: Set<string>; dropped: number } {
  const keys = new Set<string>();
  let dropped = 0;
  for (const note of copy.notes) {
    const stored = putNote(pattern, { ...note, at: Math.round(at) + note.at });
    if (stored) keys.add(noteKey(stored));
    else dropped += 1;
  }
  return { keys, dropped };
}

/**
 * Pull every note's start to the nearest grid step. Lengths are kept. Two
 * notes on one key that land on one step become the first of them.
 */
export function quantizePattern(pattern: SongPattern, grid: number): void {
  const length = patternTicks(pattern);
  const seen = new Set<string>();
  const notes: SongNote[] = [];
  for (const note of pattern.notes) {
    const at = Math.min(roundToGrid(note.at, grid), floorToGrid(length - 1, grid));
    const moved = { ...note, at, length: Math.min(note.length, length - at) };
    if (seen.has(noteKey(moved))) continue;
    seen.add(noteKey(moved));
    notes.push(moved);
  }
  pattern.notes = notes;
  sortNotes(pattern);
}

/** Change a pattern's length. Notes past the new end go; one crossing it is cut there. */
export function setPatternBeats(pattern: SongPattern, beats: number): void {
  pattern.beats = Math.max(1, Math.min(SONG_LIMITS.beats, Math.round(beats)));
  const length = patternTicks(pattern);
  pattern.notes = pattern.notes
    .filter((note) => note.at < length)
    .map((note) => ({ ...note, length: Math.min(note.length, length - note.at) }));
}

/**
 * A note played against a running song, as it should be written down: its
 * start pulled to the grid, its length to at least one step. Positions are
 * in ticks from the start of the pattern. Null when it began outside.
 */
export function recordedNote(
  startTick: number,
  endTick: number,
  pitch: number,
  velocity: number,
  grid: number,
  pattern: SongPattern,
): SongNote | null {
  const length = patternTicks(pattern);
  if (startTick < -grid / 2 || startTick >= length) return null;
  const at = Math.min(Math.max(0, roundToGrid(startTick, grid)), floorToGrid(length - 1, grid));
  // A song that looped while the key was down ends before it began; the note
  // is taken to run to the end of the pattern.
  const played = endTick > startTick ? endTick - startTick : length - startTick;
  return {
    at,
    pitch,
    length: Math.min(length - at, Math.max(grid, roundToGrid(played, grid))),
    velocity: Math.max(0.05, Math.min(1, velocity)),
  };
}

// -- edits to a song --------------------------------------------------------

/** Drop every pattern no clip plays. */
export function prunePatterns(song: SongDefinition): void {
  const used = new Set(song.clips.map((clip) => clip.pattern));
  song.patterns = song.patterns.filter((pattern) => used.has(pattern.id));
}

/** A new, empty pattern and a clip of it on a track. Returns the clip's id, or null when the song is full or the place is taken. */
export function addClip(song: SongDefinition, trackId: string, at: number, beats: number): string | null {
  if (song.clips.length >= SONG_LIMITS.clips || song.patterns.length >= SONG_LIMITS.patterns) return null;
  if (!findTrack(song, trackId) || !clipFits(song, trackId, at, beats * SONG_TICKS_PER_BEAT)) return null;
  const pattern: SongPattern = {
    id: nextSongId(song.patterns, "pattern"),
    name: `Pattern ${song.patterns.length + 1}`,
    beats,
    notes: [],
  };
  const clip: SongClip = { id: nextSongId(song.clips, "clip"), track: trackId, pattern: pattern.id, at };
  song.patterns.push(pattern);
  song.clips.push(clip);
  return clip.id;
}

/**
 * Another clip of the same pattern, in the first free bar after this one.
 * The two stay linked: a note changed in either is changed in both.
 */
export function duplicateClip(song: SongDefinition, clipId: string): string | null {
  const clip = findClip(song, clipId);
  if (!clip || song.clips.length >= SONG_LIMITS.clips) return null;
  const span = clipSpan(song, clip);
  const copy: SongClip = {
    id: nextSongId(song.clips, "clip"),
    track: clip.track,
    pattern: clip.pattern,
    at: firstFreeBar(song, clip.track, span.end - span.start, span.end),
  };
  song.clips.push(copy);
  return copy.id;
}

/** Give a clip a pattern of its own, copied from the one it shared. */
export function unlinkClip(song: SongDefinition, clipId: string): boolean {
  const clip = findClip(song, clipId);
  const pattern = clip && findPattern(song, clip.pattern);
  if (!clip || !pattern || patternUses(song, pattern.id) < 2 || song.patterns.length >= SONG_LIMITS.patterns) return false;
  const copy: SongPattern = { ...structuredClone(pattern), id: nextSongId(song.patterns, "pattern"), name: `${pattern.name} copy`.slice(0, 64) };
  song.patterns.push(copy);
  clip.pattern = copy.id;
  return true;
}

/** Move a clip to a tick, and optionally another track, if it fits there. */
export function moveClip(song: SongDefinition, clipId: string, at: number, trackId?: string): boolean {
  const clip = findClip(song, clipId);
  if (!clip) return false;
  const span = clipSpan(song, clip);
  const track = trackId ?? clip.track;
  if (!findTrack(song, track) || !clipFits(song, track, at, span.end - span.start, clip.id)) return false;
  clip.at = at;
  clip.track = track;
  return true;
}

/** Remove a clip, and its pattern with it when nothing else plays that. */
export function removeClip(song: SongDefinition, clipId: string): boolean {
  const before = song.clips.length;
  song.clips = song.clips.filter((clip) => clip.id !== clipId);
  prunePatterns(song);
  return song.clips.length < before;
}

/**
 * A new, empty clip on a track, in the first free bar after its last clip.
 * Returns the clip's id, or null when the song is full.
 */
export function appendClip(song: SongDefinition, trackId: string, beats: number): string | null {
  if (!findTrack(song, trackId)) return null;
  let end = 0;
  for (const clip of song.clips) {
    if (clip.track === trackId) end = Math.max(end, clipSpan(song, clip).end);
  }
  return addClip(song, trackId, firstFreeBar(song, trackId, beats * SONG_TICKS_PER_BEAT, end), beats);
}

/**
 * The built-in tones as the instrument picker lists them. Every preset is in
 * exactly one group, which a test holds, so a new preset cannot be left out
 * of the picker.
 */
export const MUSIC_INSTRUMENTS: readonly { title: string; presets: readonly string[] }[] = [
  { title: "Leads", presets: ["Square Lead", "Pulse Lead", "Thin Pulse", "Saw Lead"] },
  { title: "Bass", presets: ["Triangle Bass", "Synth Bass"] },
  { title: "Keys", presets: ["Piano", "Electric Piano", "Organ"] },
  { title: "Sustained", presets: ["Strings", "Pad", "Flute"] },
  { title: "Plucked and struck", presets: ["Pluck", "Bell", "Marimba"] },
  { title: "Drums", presets: ["Kick", "Snare", "Hi-Hat"] },
];

/** Whether a name is one of the built-in tones. */
export const isInstrument = (name: string): boolean => TONE_PRESETS.includes(name);

/** `base`, or `base 2`, `base 3`… — the first that no track is called. */
export function trackName(song: SongDefinition, base: string, ignore?: string): string {
  const taken = new Set(song.tracks.filter((track) => track.id !== ignore).map((track) => track.name));
  if (!taken.has(base)) return base;
  let count = 2;
  while (taken.has(`${base} ${count}`)) count += 1;
  return `${base} ${count}`;
}

/**
 * A new track with a tone of its own, from a built-in, named after it. With
 * `clipBeats` it arrives with an empty clip that long in bar one, ready to
 * write in. Returns its id, or null when the song is full.
 */
export function addTrack(song: SongDefinition, preset = "Square Lead", clipBeats = 0): string | null {
  if (song.tracks.length >= SONG_LIMITS.tracks || song.tones.length >= SONG_LIMITS.tones) return null;
  const tone: SongTone = { id: nextSongId(song.tones, "tone"), ...createTonePreset(preset) };
  const track: SongTrack = {
    id: nextSongId(song.tracks, "track"),
    name: trackName(song, tone.name),
    tone: tone.id,
    volume: 0.8,
    muted: false,
  };
  song.tones.push(tone);
  song.tracks.push(track);
  if (clipBeats > 0) addClip(song, track.id, 0, clipBeats);
  return track.id;
}

/**
 * Change the instrument a track plays to a built-in. Only this track changes:
 * a tone it shared with another track is left to the other, and this one gets
 * its own. A track still wearing its old instrument's name takes the new one.
 */
export function setTrackInstrument(song: SongDefinition, trackId: string, preset: string): boolean {
  const track = findTrack(song, trackId);
  const tone = track && findTone(song, track.tone);
  if (!track || !tone || !isInstrument(preset)) return false;
  const was = tone.name;
  if (toneUses(song, tone.id) > 1) {
    if (song.tones.length >= SONG_LIMITS.tones) return false;
    const own: SongTone = { id: nextSongId(song.tones, "tone"), ...createTonePreset(preset) };
    song.tones.push(own);
    track.tone = own.id;
  } else {
    Object.assign(tone, createTonePreset(preset));
  }
  const worn = track.name === was || (track.name.startsWith(`${was} `) && /^\d+$/.test(track.name.slice(was.length + 1)));
  if (worn) track.name = trackName(song, createTonePreset(preset).name, track.id);
  return true;
}

/** Remove a track, its clips, and whatever patterns and tones that leaves unused. A song keeps its last track. */
export function removeTrack(song: SongDefinition, trackId: string): boolean {
  if (song.tracks.length < 2 || !findTrack(song, trackId)) return false;
  song.tracks = song.tracks.filter((track) => track.id !== trackId);
  song.clips = song.clips.filter((clip) => clip.track !== trackId);
  prunePatterns(song);
  const used = new Set(song.tracks.map((track) => track.tone));
  song.tones = song.tones.filter((tone) => used.has(tone.id));
  return true;
}

/**
 * A second track that plays what a track plays: the way to double a part on
 * another instrument. The copy sits directly under the original, with the same
 * volume and a tone of its own (a copy, so changing its instrument leaves the
 * original's alone), and a clip wherever the original has one.
 *
 * Its clips are LINKED to the original's — they play the same patterns — so
 * the part stays one part: a note changed in either track changes in both.
 * `{ linked: false }` gives the copy patterns of its own instead, keeping
 * the links the original's clips had among themselves.
 *
 * Returns the new track's id, or null with the song untouched when it has no
 * room for the track, the tone, the clips or the patterns.
 */
export function duplicateTrack(song: SongDefinition, trackId: string, options: { linked?: boolean } = {}): string | null {
  const index = song.tracks.findIndex((track) => track.id === trackId);
  const track = song.tracks[index];
  const tone = track && findTone(song, track.tone);
  if (!track || !tone) return null;
  const linked = options.linked ?? true;
  const clips = song.clips.filter((clip) => clip.track === trackId);
  const patterns = linked ? [] : [...new Set(clips.map((clip) => clip.pattern))];
  if (song.tracks.length >= SONG_LIMITS.tracks || song.tones.length >= SONG_LIMITS.tones) return null;
  if (song.clips.length + clips.length > SONG_LIMITS.clips) return null;
  if (song.patterns.length + patterns.length > SONG_LIMITS.patterns) return null;

  const ownTone: SongTone = { ...structuredClone(tone), id: nextSongId(song.tones, "tone") };
  // A copy of "Kick 2", itself a copy of "Kick", is "Kick 3" and not "Kick 2 2".
  const numbered = /^(.+) \d+$/.exec(track.name);
  const base = numbered && song.tracks.some((other) => other.name === numbered[1]) ? numbered[1]! : track.name;
  const copy: SongTrack = { ...structuredClone(track), id: nextSongId(song.tracks, "track"), name: trackName(song, base).slice(0, 64), tone: ownTone.id };
  song.tones.push(ownTone);
  song.tracks.splice(index + 1, 0, copy);

  const own = new Map<string, string>();
  for (const id of patterns) {
    const pattern = findPattern(song, id);
    if (!pattern) continue;
    const made: SongPattern = { ...structuredClone(pattern), id: nextSongId(song.patterns, "pattern") };
    song.patterns.push(made);
    own.set(id, made.id);
  }
  for (const clip of clips) {
    song.clips.push({ id: nextSongId(song.clips, "clip"), track: copy.id, pattern: own.get(clip.pattern) ?? clip.pattern, at: clip.at });
  }
  return copy.id;
}

/** Give a track a tone of its own, copied from the one it shared with another track. */
export function unlinkTone(song: SongDefinition, trackId: string): boolean {
  const track = findTrack(song, trackId);
  const tone = track && findTone(song, track.tone);
  if (!track || !tone || toneUses(song, tone.id) < 2 || song.tones.length >= SONG_LIMITS.tones) return false;
  const copy: SongTone = { ...structuredClone(tone), id: nextSongId(song.tones, "tone") };
  song.tones.push(copy);
  track.tone = copy.id;
  return true;
}

// -- key and scale ----------------------------------------------------------
//
// A scale is a view over pitch: which of the twelve notes belong, counted
// from a root. Nothing here is in a song. The designer uses it to dim the
// rows that are outside, to land a written or dragged note inside, and to
// put the scale under the typing keys.

export interface MusicScaleKind {
  id: string;
  name: string;
  /** Semitones above the root, ascending from 0. */
  steps: readonly number[];
}

/** The scales the designer offers, the two everyone knows first. */
export const MUSIC_SCALES: readonly MusicScaleKind[] = [
  { id: "major", name: "Major", steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: "minor", name: "Minor", steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: "major-pentatonic", name: "Major pentatonic", steps: [0, 2, 4, 7, 9] },
  { id: "minor-pentatonic", name: "Minor pentatonic", steps: [0, 3, 5, 7, 10] },
  { id: "blues", name: "Blues", steps: [0, 3, 5, 6, 7, 10] },
  { id: "harmonic-minor", name: "Harmonic minor", steps: [0, 2, 3, 5, 7, 8, 11] },
  { id: "dorian", name: "Dorian", steps: [0, 2, 3, 5, 7, 9, 10] },
  { id: "phrygian", name: "Phrygian", steps: [0, 1, 3, 5, 7, 8, 10] },
  { id: "lydian", name: "Lydian", steps: [0, 2, 4, 6, 7, 9, 11] },
  { id: "mixolydian", name: "Mixolydian", steps: [0, 2, 4, 5, 7, 9, 10] },
];

/** The twelve roots, spelled as `pitchName` spells them. */
export const MUSIC_KEY_NAMES: readonly string[] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** A scale in a key: `root` is 0 for C to 11 for B. */
export interface MusicScale {
  root: number;
  steps: readonly number[];
}

/** The scale of a kind in a key, or null for a kind that is not in `MUSIC_SCALES`. */
export function musicScale(root: number, kind: string): MusicScale | null {
  const found = MUSIC_SCALES.find((entry) => entry.id === kind);
  return found ? { root: (((Math.round(root) % 12) + 12) % 12), steps: found.steps } : null;
}

/** "C# minor", "A blues": a key and a scale as someone would say them. */
export function scaleName(root: number, kind: string): string {
  const found = MUSIC_SCALES.find((entry) => entry.id === kind);
  const key = MUSIC_KEY_NAMES[(((Math.round(root) % 12) + 12) % 12)]!;
  return found ? `${key} ${found.name.toLowerCase()}` : key;
}

// A scale's notes numbered up the keyboard: index 0 is the root in MIDI's
// lowest octave, one index a scale note. Stepping by scale notes is adding
// to the index, which is why everything below goes through these two.
const scaleIndexBelow = (pitch: number, scale: MusicScale): number => {
  const from = pitch - scale.root;
  const octave = Math.floor(from / 12);
  const within = from - octave * 12;
  let step = 0;
  for (let index = 0; index < scale.steps.length; index += 1) if (scale.steps[index]! <= within) step = index;
  return octave * scale.steps.length + step;
};
const scaleIndexPitch = (index: number, scale: MusicScale): number => {
  const octave = Math.floor(index / scale.steps.length);
  return scale.root + octave * 12 + scale.steps[index - octave * scale.steps.length]!;
};
// Unclamped: a step off the end of the keyboard is for the caller to refuse.
const scaleStepRaw = (pitch: number, scale: MusicScale, degrees: number): number => {
  if (degrees === 0) return pitch;
  const below = scaleIndexBelow(pitch, scale);
  const inside = scaleIndexPitch(below, scale) === pitch;
  // From between two scale notes, the first step down is onto the one below.
  return scaleIndexPitch(below + degrees + (degrees < 0 && !inside ? 1 : 0), scale);
};

/** Whether a pitch is one of the scale's notes. */
export function inScale(pitch: number, scale: MusicScale): boolean {
  return scaleIndexPitch(scaleIndexBelow(pitch, scale), scale) === pitch;
}

/** The scale's note nearest a pitch, the lower of two as near; the pitch itself when it is one. */
export function snapToScale(pitch: number, scale: MusicScale): number {
  const below = scaleIndexBelow(pitch, scale);
  const low = scaleIndexPitch(below, scale);
  const high = scaleIndexPitch(below + 1, scale);
  if (low === pitch) return pitch;
  if (low < 0) return high;
  if (high > 127) return low;
  return high - pitch < pitch - low ? high : low;
}

/**
 * A pitch moved by a number of the scale's notes, up or down. A pitch
 * between two of them takes its first step onto the neighbour that way.
 * It stops at the end of the keyboard.
 */
export function scaleStep(pitch: number, scale: MusicScale, degrees: number): number {
  let by = Math.round(degrees);
  for (;;) {
    const to = scaleStepRaw(pitch, scale, by);
    if ((to >= 0 && to <= 127) || by === 0) return to;
    by -= Math.sign(by);
  }
}

/** How many of the scale's notes `scaleStep` takes to get from one pitch to another that is in the scale. */
export function scaleDegrees(from: number, to: number, scale: MusicScale): number {
  if (from === to) return 0;
  const across = scaleIndexBelow(to, scale) - scaleIndexBelow(from, scale);
  return to < from && !inScale(from, scale) ? across - 1 : across;
}

/**
 * `moveNotes`, up and down by the scale's notes instead of by semitones: a
 * chord moved up one becomes the next chord of the key, not the same shape a
 * semitone higher. The move is shortened until every note stays inside the
 * pattern and on the keyboard. Two notes that land on one replace each other
 * as in `moveNotes`. Returns the new keys.
 */
export function moveNotesInScale(
  pattern: SongPattern,
  keys: ReadonlySet<string>,
  ticks: number,
  degrees: number,
  scale: MusicScale,
): Set<string> {
  const moving = pattern.notes.filter((note) => keys.has(noteKey(note)));
  if (moving.length === 0) return new Set();
  const length = patternTicks(pattern);
  let dt = Math.round(ticks);
  for (const note of moving) {
    dt = Math.max(dt, -note.at);
    dt = Math.min(dt, length - note.length - note.at);
  }
  let by = Math.round(degrees);
  const fits = (note: SongNote) => {
    const to = scaleStepRaw(note.pitch, scale, by);
    return to >= 0 && to <= 127;
  };
  while (by !== 0 && !moving.every(fits)) by -= Math.sign(by);
  const landing = new Set<string>();
  const moved: SongNote[] = [];
  for (const note of moving) {
    const next = { ...note, at: note.at + dt, pitch: scaleStepRaw(note.pitch, scale, by) };
    if (landing.has(noteKey(next))) continue;
    landing.add(noteKey(next));
    moved.push(next);
  }
  pattern.notes = pattern.notes.filter((note) => !keys.has(noteKey(note)) && !landing.has(noteKey(note)));
  pattern.notes.push(...moved);
  sortNotes(pattern);
  return landing;
}

/**
 * Pull every note that is outside the scale onto the nearest note in it —
 * quantize, for pitch. A note that lands on one already there is dropped.
 * Returns how many notes were outside.
 */
export function fitToScale(pattern: SongPattern, scale: MusicScale): number {
  const kept = pattern.notes.filter((note) => inScale(note.pitch, scale));
  const taken = new Set(kept.map(noteKey));
  let outside = 0;
  for (const note of pattern.notes) {
    if (inScale(note.pitch, scale)) continue;
    outside += 1;
    const next = { ...note, pitch: snapToScale(note.pitch, scale) };
    if (taken.has(noteKey(next))) continue;
    taken.add(noteKey(next));
    kept.push(next);
  }
  pattern.notes = kept;
  sortNotes(pattern);
  return outside;
}

/** The typing keys that play a scale: the home row, left to right, the root on A. */
export const MUSIC_SCALE_KEYS: readonly string[] = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon"];

/**
 * The pitch a typing key plays when the keys are a scale and not a piano:
 * A is the root in the octave, and each key to its right the next note of
 * the scale, so no key is a wrong note. Null for any other key.
 */
export function scaleKeyPitch(code: string, octave: number, scale: MusicScale): number | null {
  const key = MUSIC_SCALE_KEYS.indexOf(code);
  if (key < 0) return null;
  const pitch = scaleIndexPitch(scaleIndexBelow((octave + 1) * 12 + scale.root, scale) + key, scale);
  return pitch >= 0 && pitch <= 127 ? pitch : null;
}

// How strongly each of the twelve notes is felt to belong in a major and in
// a minor key, the tonic first (Krumhansl and Kessler's probe-tone ratings).
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * The key a song seems to be in, from its notes: how long each of the twelve
 * is sounded, across every clip of every track that is not a drum, set
 * against what a major and a minor key sound like from each root. A guess —
 * a tune of three notes fits several keys — and null for a song with no
 * notes to go by.
 */
export function guessKey(song: SongDefinition): { root: number; kind: "major" | "minor" } | null {
  const heard = new Array<number>(12).fill(0);
  for (const clip of song.clips) {
    const tone = findTone(song, findTrack(song, clip.track)?.tone);
    if (tone && isDrumTone(tone)) continue;
    for (const note of findPattern(song, clip.pattern)?.notes ?? []) heard[((note.pitch % 12) + 12) % 12]! += note.length;
  }
  if (heard.every((value) => value === 0)) return null;
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const heardMean = mean(heard);
  let best: { root: number; kind: "major" | "minor"; score: number } | null = null;
  for (const [kind, profile] of [["major", MAJOR_PROFILE], ["minor", MINOR_PROFILE]] as const) {
    const profileMean = mean(profile);
    for (let root = 0; root < 12; root += 1) {
      let both = 0;
      let a = 0;
      let b = 0;
      for (let note = 0; note < 12; note += 1) {
        const x = heard[(root + note) % 12]! - heardMean;
        const y = profile[note]! - profileMean;
        both += x * y;
        a += x * x;
        b += y * y;
      }
      const score = a === 0 ? 0 : both / Math.sqrt(a * b);
      if (!best || score > best.score) best = { root, kind, score };
    }
  }
  return best && { root: best.root, kind: best.kind };
}

// -- steps: a drum grid over the same patterns ------------------------------
//
// A drum machine's grid is a view, not a second kind of document: a row is a
// track, a column is a grid step on the song's timeline, and a lit box is a
// note that starts in that step. Everything here reads and writes the same
// patterns the piano roll does.

/**
 * Whether a tone is a drum: struck and not held, and either noise (a snare,
 * a hat) or a pitch that drops as it sounds (a kick, a tom). A guess from the
 * sound, since a song does not say — the designer lets the person overrule it.
 */
export function isDrumTone(tone: Pick<SongTone, "wave" | "sustain" | "pitchEnv" | "decay">): boolean {
  return tone.wave === "noise" || (tone.sustain === 0 && tone.pitchEnv > 0 && tone.decay <= 0.5);
}

/** The built-in tones that are drums, in the order the picker lists them. */
export const DRUM_INSTRUMENTS: readonly string[] = TONE_PRESETS.filter((preset) => isDrumTone(createTonePreset(preset)));

/** The clip on a track that covers a tick of the song, or undefined. */
export function clipAtTick(song: SongDefinition, trackId: string, tick: number): SongClip | undefined {
  return song.clips.find((clip) => {
    if (clip.track !== trackId) return false;
    const span = clipSpan(song, clip);
    return tick >= span.start && tick < span.end;
  });
}

/**
 * The pitch a step on a track writes: the one its notes already use most
 * (the lowest of a tie), so a new hit sounds like the others. A track with no
 * notes gets where its kind of drum sits — the pitches the sample song and
 * the MIDI reader use — or middle C for anything that is not a drum.
 */
export function stepPitch(song: SongDefinition, trackId: string): number {
  const counts = new Map<number, number>();
  const seen = new Set<string>();
  for (const clip of song.clips) {
    if (clip.track !== trackId || seen.has(clip.pattern)) continue;
    seen.add(clip.pattern);
    for (const note of findPattern(song, clip.pattern)?.notes ?? []) counts.set(note.pitch, (counts.get(note.pitch) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [pitch, count] of counts) {
    const most = best === null ? 0 : counts.get(best)!;
    if (best === null || count > most || (count === most && pitch < best)) best = pitch;
  }
  if (best !== null) return best;
  const tone = findTone(song, findTrack(song, trackId)?.tone);
  if (!tone || !isDrumTone(tone)) return 60;
  if (tone.wave !== "noise") return 36;
  return tone.decay < 0.1 ? 84 : 60;
}

/**
 * A track's steps between two ticks of the song: for each grid step, the
 * velocity of the loudest note that starts in it, or 0 for an empty one.
 */
export function stepRow(song: SongDefinition, trackId: string, start: number, end: number, grid: number): number[] {
  const row = new Array<number>(Math.max(0, Math.ceil((end - start) / grid))).fill(0);
  for (const clip of song.clips) {
    if (clip.track !== trackId) continue;
    for (const note of findPattern(song, clip.pattern)?.notes ?? []) {
      const at = clip.at + note.at;
      if (at < start || at >= end) continue;
      const index = Math.floor((at - start) / grid);
      row[index] = Math.max(row[index]!, note.velocity);
    }
  }
  return row;
}

/**
 * Switch one step of a track on or off. `tick` is the start of the step on
 * the song's timeline.
 *
 * On writes a note one step long at the start of the step, at `pitch` (or
 * `stepPitch`); a step that already has a note is left alone. Where no clip
 * covers the step, one is made: the whole of `start`..`end` if that is free
 * (the bars the grid is showing), else the bar the step is in, else its beat.
 * Off removes every note that starts in the step, whatever its pitch.
 *
 * Returns whether the song changed: false for a step already as asked, and
 * for one with nowhere to put a clip.
 */
export function setStep(
  song: SongDefinition,
  trackId: string,
  tick: number,
  grid: number,
  on: boolean,
  options: { pitch?: number; velocity?: number; start?: number; end?: number } = {},
): boolean {
  if (!findTrack(song, trackId)) return false;
  if (!on) {
    let removed = 0;
    for (const clip of song.clips) {
      if (clip.track !== trackId) continue;
      const pattern = findPattern(song, clip.pattern);
      if (!pattern) continue;
      const from = tick - clip.at;
      const before = pattern.notes.length;
      pattern.notes = pattern.notes.filter((note) => note.at < from || note.at >= from + grid);
      removed += before - pattern.notes.length;
    }
    return removed > 0;
  }

  let clip = clipAtTick(song, trackId, tick);
  if (clip) {
    const from = tick - clip.at;
    const pattern = findPattern(song, clip.pattern);
    if (pattern?.notes.some((note) => note.at >= from && note.at < from + grid)) return false;
  } else {
    const bar = songBarTicks(song);
    const barStart = Math.floor(tick / bar) * bar;
    const beatStart = Math.floor(tick / SONG_TICKS_PER_BEAT) * SONG_TICKS_PER_BEAT;
    const places: [number, number][] = [[barStart, bar], [beatStart, SONG_TICKS_PER_BEAT]];
    if (options.start !== undefined && options.end !== undefined && tick >= options.start && tick < options.end) {
      places.unshift([options.start, options.end - options.start]);
    }
    for (const [at, length] of places) {
      if (length < SONG_TICKS_PER_BEAT || length % SONG_TICKS_PER_BEAT !== 0) continue;
      const made = addClip(song, trackId, at, length / SONG_TICKS_PER_BEAT);
      if (made) {
        clip = findClip(song, made);
        break;
      }
    }
  }
  const pattern = clip && findPattern(song, clip.pattern);
  if (!clip || !pattern) return false;
  const stored = putNote(pattern, {
    at: tick - clip.at,
    pitch: options.pitch ?? stepPitch(song, trackId),
    length: grid,
    velocity: options.velocity ?? 0.8,
  });
  return stored !== null;
}

// -- what is heard ----------------------------------------------------------

/**
 * The song as it sounds with some tracks soloed: every other track muted. A
 * soloed track is heard even if it is muted itself. No solo, or none that
 * names a track of this song, is the song as it is. Solo is the designer's,
 * not the document's — nothing here is saved.
 */
export function soloSong(song: SongDefinition, solo: ReadonlySet<string>): SongDefinition {
  if (!song.tracks.some((track) => solo.has(track.id))) return song;
  return { ...song, tracks: song.tracks.map((track) => ({ ...track, muted: !solo.has(track.id) })) };
}

/** The whole bars a clip covers: what "play this clip" loops. */
export function clipBars(song: SongDefinition, clip: SongClip): { start: number; end: number } {
  const bar = songBarTicks(song);
  const span = clipSpan(song, clip);
  const start = Math.floor(span.start / bar) * bar;
  return { start, end: Math.max(start + bar, Math.ceil(span.end / bar) * bar) };
}

/**
 * A stretch of a song as a song of its own, starting at tick zero: what every
 * track plays between two bar lines, and nothing else. Played looped, it is
 * that stretch looped, through the same stream that plays the whole song.
 *
 * Each track that has anything there gets one pattern the length of the
 * stretch. A note that began before the stretch is not in it; one that runs
 * past its end is cut there.
 */
export function songSection(song: SongDefinition, start: number, end: number): SongDefinition {
  const beats = Math.max(1, Math.min(SONG_LIMITS.beats, Math.round((end - start) / SONG_TICKS_PER_BEAT)));
  const length = beats * SONG_TICKS_PER_BEAT;
  const patterns: SongPattern[] = [];
  const clips: SongClip[] = [];
  for (const track of song.tracks) {
    const notes: SongNote[] = [];
    for (const clip of song.clips) {
      if (clip.track !== track.id) continue;
      const source = findPattern(song, clip.pattern);
      if (!source) continue;
      for (const note of source.notes) {
        const at = clip.at + note.at - start;
        if (at < 0 || at >= length || notes.length >= SONG_LIMITS.notes) continue;
        notes.push({ ...note, at, length: Math.min(note.length, length - at) });
      }
    }
    // The first track always has a pattern, so the section is as long as the
    // stretch even where nothing plays in it.
    if (notes.length === 0 && patterns.length > 0) continue;
    notes.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
    const pattern: SongPattern = { id: nextSongId(patterns, "pattern"), name: track.name, beats, notes };
    patterns.push(pattern);
    clips.push({ id: nextSongId(clips, "clip"), track: track.id, pattern: pattern.id, at: 0 });
  }
  return { ...song, patterns, clips };
}
