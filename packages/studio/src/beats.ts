// The music designer's built-in beats: ready-made drum parts for the three
// drums a song has without anyone designing one — Kick, Snare and Hi-Hat —
// and the function that puts one into a song. React-free, like music.ts.
//
// A beat is written the way a drum machine shows it: one line per drum, one
// character per step. `x` is a hit, `X` an accented one, `o` a soft one (a
// ghost note), `.` a rest, and spaces are only there to make the beats of the
// bar readable. `stepsPerBeat` says how fine the line is: 4 is sixteenths, 3
// is triplets, 2 is eighths.
//
// Placing a beat ADDS: it makes a pattern per drum and lays linked clips of
// it on the song's drum tracks (made if the song has none), in the first
// bars every one of them has free. Nothing that is already there is touched.

import {
  SONG_LIMITS,
  SONG_TICKS_PER_BEAT,
  nextSongId,
  normalizeSong,
  songBarTicks,
  songLength,
  type SongDefinition,
  type SongNote,
  type SongPattern,
  type SongTone,
} from "@ccllc/arcade/song";
import { addTrack, clipFits, findTone, isDrumTone, stepPitch } from "./music.js";

/** The three drums the built-in tones cover. */
export type DrumKind = "kick" | "snare" | "hat";

/** The drums in the order their tracks are made and listed. */
export const DRUM_KINDS: readonly DrumKind[] = ["kick", "snare", "hat"];

/** The built-in tone each drum is made from, and what a notice calls it. */
const DRUM_PRESETS: Record<DrumKind, string> = { kick: "Kick", snare: "Snare", hat: "Hi-Hat" };

/**
 * Which drum a tone is, by the same signs `isDrumTone` and `stepPitch` read:
 * a pitched thump is a kick, long noise a snare, short noise a hi-hat. Null
 * for a tone that is not a drum.
 */
export function drumKind(tone: Pick<SongTone, "wave" | "sustain" | "pitchEnv" | "decay"> | null | undefined): DrumKind | null {
  if (!tone || !isDrumTone(tone)) return null;
  if (tone.wave !== "noise") return "kick";
  return tone.decay < 0.1 ? "hat" : "snare";
}

export interface MusicBeat {
  id: string;
  name: string;
  /** The heading it is listed under. */
  group: string;
  /** The bar it is written in. */
  beatsPerBar: number;
  bars: number;
  /** Characters to a beat in each line: 4 sixteenths, 3 triplets, 2 eighths, 1 the beat itself. */
  stepsPerBeat: number;
  /** A tempo it is usually played near. Shown, never applied. */
  bpm: number;
  kick: string;
  snare: string;
  hat: string;
}

const EIGHTHS = "x.x. x.x. x.x. x.x.";
const BACKBEAT = ".... x... .... x...";
const FOUR = "x... x... x... x...";

const beat = (
  id: string, name: string, group: string, bpm: number,
  lines: { kick: string; snare: string; hat: string },
  shape: { beatsPerBar?: number; bars?: number; stepsPerBeat?: number } = {},
): MusicBeat => ({ id, name, group, bpm, beatsPerBar: shape.beatsPerBar ?? 4, bars: shape.bars ?? 1, stepsPerBeat: shape.stepsPerBeat ?? 4, ...lines });

/** The built-in beats, in the order they are listed. */
export const MUSIC_BEATS: readonly MusicBeat[] = [
  beat("rock", "Rock", "Rock and pop", 120, { kick: "x... .... x... ....", snare: BACKBEAT, hat: EIGHTHS }),
  beat("driving-rock", "Driving rock", "Rock and pop", 132, { kick: "x... ..x. x.x. ....", snare: BACKBEAT, hat: "X.x. X.x. X.x. X.x." }),
  beat("motown", "Motown", "Rock and pop", 124, { kick: "x... .... x.x. ....", snare: "x... x... x... x...", hat: EIGHTHS }),
  beat("ballad", "Slow ballad", "Rock and pop", 70, { kick: "x... ...x x... ....", snare: BACKBEAT, hat: "xoxo xoxo xoxo xoxo" }),
  beat("half-time", "Half-time", "Rock and pop", 140, { kick: "x... .... ..x. ....", snare: ".... .... x... ....", hat: EIGHTHS }),
  beat("punk", "Punk", "Rock and pop", 180, { kick: "x.x. .... x.x. ....", snare: BACKBEAT, hat: EIGHTHS }),

  beat("four-on-the-floor", "Four on the floor", "Dance", 124, { kick: FOUR, snare: BACKBEAT, hat: "..x. ..x. ..x. ..x." }),
  beat("disco", "Disco", "Dance", 118, { kick: FOUR, snare: BACKBEAT, hat: "xoXo xoXo xoXo xoXo" }),
  beat("electro", "Electro", "Dance", 126, { kick: "x..x ..x. ..x. ....", snare: BACKBEAT, hat: "Xoxo Xoxo Xoxo Xoxo" }),
  beat("reggaeton", "Reggaeton", "Dance", 95, { kick: FOUR, snare: "...x ..x. ...x ..x.", hat: EIGHTHS }),
  beat("drum-and-bass", "Drum and bass", "Dance", 174, { kick: "x... .... ..x. ....", snare: BACKBEAT, hat: EIGHTHS }),

  beat("boom-bap", "Boom bap", "Hip hop and funk", 90, { kick: "x... ...x ..x. ....", snare: BACKBEAT, hat: EIGHTHS }),
  beat("trap", "Trap", "Hip hop and funk", 140, { kick: "x... ...x .... ..x.", snare: ".... .... x... ....", hat: "x.x. x.xx x.x. xxxx" }),
  beat("funk", "Funk", "Hip hop and funk", 100, { kick: "x..x .... ..x. .x..", snare: ".... x..o .o.. x...", hat: "xoxo xoxo xoxo xoxo" }),
  beat("breakbeat", "Breakbeat", "Hip hop and funk", 135, { kick: "x.x. .... ..xx ....", snare: ".... x..o .o.. x..o", hat: EIGHTHS }),

  // Triplets: three characters to a beat.
  beat("shuffle", "Shuffle", "Swung", 110, { kick: "x.. ... x.. ...", snare: "... x.. ... x..", hat: "x.x x.x x.x x.x" }, { stepsPerBeat: 3 }),
  beat("swing", "Swing", "Swung", 140, { kick: "x.. ... x.. ...", snare: "... o.. ... o..", hat: "x.. x.x x.. x.x" }, { stepsPerBeat: 3 }),
  beat("slow-blues", "Slow blues", "Swung", 65, { kick: "x.. ... x.. ..x", snare: "... x.. ... x..", hat: "Xoo Xoo Xoo Xoo" }, { stepsPerBeat: 3 }),

  beat("one-drop", "Reggae one drop", "From elsewhere", 75, { kick: ".... .... x... ....", snare: ".... .... x... ....", hat: "o.X. o.X. o.X. o.X." }),
  beat("bossa-nova", "Bossa nova", "From elsewhere", 130, {
    kick: "x... ..x. x... ..x. x... ..x. x... ..x.",
    snare: "x... ..x. .... x... .... x... ..x. ....",
    hat: `${EIGHTHS} ${EIGHTHS}`,
  }, { bars: 2 }),

  // Other bars: three beats, and six.
  beat("waltz", "Waltz", "In three and six", 150, { kick: "x. .. ..", snare: ".. x. x.", hat: "x. x. x." }, { beatsPerBar: 3, stepsPerBeat: 2 }),
  beat("six-eight", "Six-eight", "In three and six", 180, { kick: "x.. ...", snare: "... x..", hat: "Xxx Xxx" }, { beatsPerBar: 6, stepsPerBeat: 1 }),
];

/** The built-in beat with this id, or undefined. */
export const findBeat = (id: string | null | undefined): MusicBeat | undefined => MUSIC_BEATS.find((entry) => entry.id === id);

/** How loud each character of a line is. */
const BEAT_VELOCITY: Record<string, number> = { X: 1, x: 0.8, o: 0.4, ".": 0 };

/**
 * One drum's line as loudness per step: 0 for a rest, up to 1 for an accent.
 * Always as long as the beat, whatever the line says.
 */
export function beatSteps(entry: MusicBeat, kind: DrumKind): number[] {
  const marks = entry[kind].replace(/\s+/g, "");
  return Array.from({ length: entry.bars * entry.beatsPerBar * entry.stepsPerBeat }, (_, index) => BEAT_VELOCITY[marks[index] ?? "."] ?? 0);
}

/**
 * Whether a beat goes into a song with this many beats in a bar: when the
 * bars are the same, when the song's bar holds a whole number of the beat's
 * (a four-beat pattern twice in a bar of eight), or when the beat's bar is
 * two or four of the song's (a four-beat pattern across two bars of two).
 */
export function beatFits(entry: MusicBeat, beatsPerBar: number): boolean {
  if (!Number.isInteger(beatsPerBar) || beatsPerBar < 1) return false;
  if (beatsPerBar % entry.beatsPerBar === 0) return true;
  return entry.beatsPerBar === beatsPerBar * 2 || entry.beatsPerBar === beatsPerBar * 4;
}

/** The built-in beats that fit a bar, under their headings, in order. */
export function beatGroups(beatsPerBar: number): { title: string; beats: MusicBeat[] }[] {
  const groups: { title: string; beats: MusicBeat[] }[] = [];
  for (const entry of MUSIC_BEATS) {
    if (!beatFits(entry, beatsPerBar)) continue;
    const last = groups[groups.length - 1];
    if (last && last.title === entry.group) last.beats.push(entry);
    else groups.push({ title: entry.group, beats: [entry] });
  }
  return groups;
}

/** Where a beat went. */
export interface BeatPlaced {
  /** The tracks it is on, in the order kick, snare, hi-hat. */
  tracks: string[];
  /** The first clip on each of those tracks. */
  clips: string[];
  /** The tick of its first bar. */
  at: number;
  /** How many times it plays, end to end. */
  repeats: number;
}

/**
 * Put a beat into a song.
 *
 * Each drum that plays in it goes on the song's first track of that drum, or
 * on a new one. It starts at the first bar line, at or after `from`, where
 * every one of those tracks is free for its length, and repeats — as linked
 * clips of one pattern, so a hit changed in one bar changes in all — for as
 * long as the tracks stay free, up to the end of the song. A song that ends
 * before it starts gets it once. `repeats` asks for a number instead.
 *
 * Returns where it went, or null with the song untouched: when the beat does
 * not fit the song's bar, or the song has no room for the tracks or clips.
 */
export function addBeat(
  song: SongDefinition,
  entry: MusicBeat,
  options: { from?: number; repeats?: number } = {},
): BeatPlaced | null {
  if (!beatFits(entry, song.beatsPerBar)) return null;
  const kinds = DRUM_KINDS.filter((kind) => beatSteps(entry, kind).some((velocity) => velocity > 0));
  if (kinds.length === 0) return null;

  const existing = new Map<DrumKind, string>();
  for (const track of song.tracks) {
    const kind = drumKind(findTone(song, track.tone));
    if (kind && !existing.has(kind)) existing.set(kind, track.id);
  }
  const missing = kinds.filter((kind) => !existing.has(kind)).length;
  if (song.tracks.length + missing > SONG_LIMITS.tracks || song.tones.length + missing > SONG_LIMITS.tones) return null;
  if (song.patterns.length + kinds.length > SONG_LIMITS.patterns) return null;

  const beats = entry.bars * entry.beatsPerBar;
  const length = beats * SONG_TICKS_PER_BEAT;
  const bar = songBarTicks(song);
  const free = (at: number) => kinds.every((kind) => {
    const track = existing.get(kind);
    return !track || clipFits(song, track, at, length);
  });
  let at = Math.ceil(Math.max(0, options.from ?? 0) / bar) * bar;
  // Past the last clip every track is free, so this ends.
  while (!free(at)) at += bar;

  const room = Math.floor((SONG_LIMITS.clips - song.clips.length) / kinds.length);
  let repeats = 1;
  if (options.repeats !== undefined) {
    repeats = Math.max(1, Math.round(options.repeats));
    for (let index = 1; index < repeats; index += 1) if (!free(at + index * length)) return null;
  } else {
    const end = songLength(song);
    while (at + (repeats + 1) * length <= end && free(at + repeats * length)) repeats += 1;
  }
  repeats = Math.min(repeats, room);
  if (repeats < 1) return null;

  const step = SONG_TICKS_PER_BEAT / entry.stepsPerBeat;
  const placed: BeatPlaced = { tracks: [], clips: [], at, repeats };
  for (const kind of kinds) {
    const track = existing.get(kind) ?? addTrack(song, DRUM_PRESETS[kind]);
    if (!track) return null; // Not reached: the room was counted above.
    const pitch = stepPitch(song, track);
    const notes: SongNote[] = [];
    beatSteps(entry, kind).forEach((velocity, index) => {
      if (velocity > 0) notes.push({ at: Math.round(index * step), pitch, length: Math.max(1, Math.round(step)), velocity });
    });
    const pattern: SongPattern = { id: nextSongId(song.patterns, "pattern"), name: entry.name, beats, notes };
    song.patterns.push(pattern);
    for (let index = 0; index < repeats; index += 1) {
      const clip = { id: nextSongId(song.clips, "clip"), track, pattern: pattern.id, at: at + index * length };
      song.clips.push(clip);
      if (index === 0) placed.clips.push(clip.id);
    }
    placed.tracks.push(track);
  }
  return placed;
}

/** A beat by itself, once through, as a song at a tempo: what the designer plays to let one be heard before it is added. */
export function beatSong(entry: MusicBeat, bpm: number): SongDefinition {
  const song = normalizeSong({ name: entry.name, bpm, beatsPerBar: entry.beatsPerBar });
  addBeat(song, entry, { repeats: 1 });
  return normalizeSong(song);
}
