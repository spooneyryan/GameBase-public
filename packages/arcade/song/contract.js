// A song: tones, tracks, patterns, and where each pattern sits on a timeline.
//
// The shape is a sequencer's rather than a tracker's. A PATTERN is a few bars
// of notes with no instrument of its own; a TRACK is an instrument and a
// fader; a CLIP places a pattern on a track at a beat. A verse written once
// and placed four times is one pattern and four clips, so fixing a wrong note
// fixes every verse — and the same bass line under two different tones is
// two clips of one pattern on two tracks.
//
// Time is counted in ticks, ninety-six to the beat: divisible by everything a
// grid needs (sixteenths are 24, thirty-seconds 12, triplet eighths 32) and
// coarse enough that every position is a small integer. Tempo is the song's,
// one value; a song that changes tempo is two songs until somebody needs
// otherwise.
//
// This file is the contract — what a song may be, clamped — and the few
// questions everything else asks of one: how long it is, and which notes
// sound when. It imports no audio and no DOM.

import { boundedInteger, boundedNumber } from "../core/validate.js";
import { createTonePreset, normalizeTone } from "./tone.js";

export const SONG_VERSION = 1;

/** Ticks in a beat. Fixed: it is the unit every position in a song is written in. */
export const SONG_TICKS_PER_BEAT = 96;

/** [min, max, default] for the song's own numbers. */
export const SONG_RANGES = {
  bpm: [40, 300, 120],
  beatsPerBar: [1, 12, 4],
  volume: [0, 1, 0.8],
};

/** How much of each thing a song may hold. A document past these is trimmed, not refused. */
export const SONG_LIMITS = Object.freeze({
  tones: 32,
  tracks: 16,
  patterns: 256,
  clips: 1024,
  /** Notes in one pattern. */
  notes: 4096,
  /** Beats in one pattern. */
  beats: 1024,
});

/**
 * @typedef {import("./tone.js").ToneDefinition & { id: string }} SongTone
 *
 * @typedef {object} SongTrack
 * @property {string} id
 * @property {string} name
 * @property {string} tone Id of one of the song's tones.
 * @property {number} volume 0..1.
 * @property {boolean} muted
 *
 * @typedef {object} SongNote
 * @property {number} at Ticks from the start of the pattern.
 * @property {number} pitch MIDI note number, 0..127.
 * @property {number} length Ticks.
 * @property {number} velocity 0..1.
 *
 * @typedef {object} SongPattern
 * @property {string} id
 * @property {string} name
 * @property {number} beats Length, in beats.
 * @property {SongNote[]} notes Sorted by `at`, then pitch.
 *
 * @typedef {object} SongClip
 * @property {string} id
 * @property {string} track Id of a track.
 * @property {string} pattern Id of a pattern.
 * @property {number} at Ticks from the start of the song; a whole beat.
 *
 * @typedef {object} SongDefinition
 * @property {number} version
 * @property {string} name
 * @property {number} bpm Beats per minute.
 * @property {number} beatsPerBar
 * @property {number} volume 0..1, the master fader.
 * @property {SongTone[]} tones
 * @property {SongTrack[]} tracks
 * @property {SongPattern[]} patterns
 * @property {SongClip[]} clips
 */

const songList = (value) => (Array.isArray(value) ? value : []);

// Not trimmed, and allowed to be empty: a name field hands every keystroke to
// the normalizer, and one that trimmed could never be typed a space into.
const songName = (value, fallback) => (typeof value === "string" ? value.slice(0, 64) : fallback);

/** A fresh id for a list of things that have ids: the lowest unused `prefix` + number. */
export function nextSongId(items, prefix) {
  const taken = new Set(songList(items).map((item) => item?.id));
  let number = 1;
  while (taken.has(`${prefix}${number}`)) number += 1;
  return `${prefix}${number}`;
}

/** Keep each item's id if it is a usable string nobody before it took; otherwise issue one. */
function claimSongId(raw, prefix, taken) {
  let id = typeof raw === "string" && /^[\w-]{1,32}$/.test(raw) && !taken.has(raw) ? raw : "";
  for (let number = 1; !id; number += 1) if (!taken.has(`${prefix}${number}`)) id = `${prefix}${number}`;
  taken.add(id);
  return id;
}

function normalizeSongNotes(input, lengthTicks) {
  const seen = new Set();
  const notes = [];
  for (const raw of songList(input)) {
    if (!raw || typeof raw !== "object") continue;
    const at = Math.round(Number(raw.at));
    if (!(at >= 0 && at < lengthTicks)) continue; // off the end of the pattern, or not a number
    const pitch = boundedInteger(raw.pitch, 60, 0, 127);
    const key = at * 128 + pitch;
    if (seen.has(key)) continue; // two notes on one key at one moment are one note
    seen.add(key);
    notes.push({
      at,
      pitch,
      length: boundedInteger(raw.length, SONG_TICKS_PER_BEAT / 4, 1, lengthTicks - at),
      velocity: boundedNumber(raw.velocity, 0.8, 0.05, 1),
    });
    if (notes.length >= SONG_LIMITS.notes) break;
  }
  return notes.sort((a, b) => a.at - b.at || a.pitch - b.pitch);
}

/**
 * Clamp, never throw. Numbers land in range, ids are made unique, a track
 * whose tone is gone takes the first tone, a clip whose track or pattern is
 * gone is dropped, and a song with nothing in it comes back with one tone and
 * one track so there is always something to play a key on.
 *
 * @param {unknown} [input]
 * @returns {SongDefinition}
 */
export function normalizeSong(input) {
  const source = input && typeof input === "object" ? /** @type {Record<string, any>} */ (input) : {};
  const range = (key) => boundedNumber(source[key], SONG_RANGES[key][2], SONG_RANGES[key][0], SONG_RANGES[key][1]);

  const toneIds = new Set();
  const tones = songList(source.tones).slice(0, SONG_LIMITS.tones)
    .filter((raw) => raw && typeof raw === "object")
    .map((raw) => ({ id: claimSongId(raw.id, "tone", toneIds), ...normalizeTone(raw) }));
  if (tones.length === 0) tones.push({ id: claimSongId("", "tone", toneIds), ...createTonePreset("Square Lead") });

  const trackIds = new Set();
  const tracks = songList(source.tracks).slice(0, SONG_LIMITS.tracks)
    .filter((raw) => raw && typeof raw === "object")
    .map((raw, index) => ({
      id: claimSongId(raw.id, "track", trackIds),
      name: songName(raw.name, `Track ${index + 1}`),
      tone: toneIds.has(raw.tone) ? raw.tone : tones[0].id,
      volume: boundedNumber(raw.volume, 0.8, 0, 1),
      muted: raw.muted === true,
    }));
  if (tracks.length === 0) {
    tracks.push({ id: claimSongId("", "track", trackIds), name: "Track 1", tone: tones[0].id, volume: 0.8, muted: false });
  }

  const patternIds = new Set();
  const patterns = songList(source.patterns).slice(0, SONG_LIMITS.patterns)
    .filter((raw) => raw && typeof raw === "object")
    .map((raw, index) => {
      const beats = boundedInteger(raw.beats, 8, 1, SONG_LIMITS.beats);
      return {
        id: claimSongId(raw.id, "pattern", patternIds),
        name: songName(raw.name, `Pattern ${index + 1}`),
        beats,
        notes: normalizeSongNotes(raw.notes, beats * SONG_TICKS_PER_BEAT),
      };
    });

  const clipIds = new Set();
  const trackOrder = new Map(tracks.map((track, index) => [track.id, index]));
  const clips = songList(source.clips)
    .filter((raw) => raw && typeof raw === "object" && trackIds.has(raw.track) && patternIds.has(raw.pattern))
    .slice(0, SONG_LIMITS.clips)
    .map((raw) => ({
      id: claimSongId(raw.id, "clip", clipIds),
      track: raw.track,
      pattern: raw.pattern,
      at: boundedInteger(Number(raw.at) / SONG_TICKS_PER_BEAT, 0, 0, 100000) * SONG_TICKS_PER_BEAT,
    }))
    .sort((a, b) => a.at - b.at || trackOrder.get(a.track) - trackOrder.get(b.track));

  return {
    version: SONG_VERSION,
    name: songName(source.name, "Untitled"),
    bpm: range("bpm"),
    beatsPerBar: Math.round(range("beatsPerBar")),
    volume: range("volume"),
    tones,
    tracks,
    patterns,
    clips,
  };
}

/** One track, one tone, and two empty bars to write in. */
export function createDefaultSong(name = "Untitled") {
  return normalizeSong({
    name,
    tones: [{ id: "tone1", ...createTonePreset("Square Lead") }],
    tracks: [{ id: "track1", name: "Lead", tone: "tone1" }],
    patterns: [{ id: "pattern1", name: "Pattern 1", beats: 8 }],
    clips: [{ id: "clip1", track: "track1", pattern: "pattern1", at: 0 }],
  });
}

// ---------------------------------------------------------------------------
// The questions asked of a song.

/** Seconds in one tick at the song's tempo. */
export function songTickSeconds(song) {
  return 60 / (boundedNumber(song?.bpm, 120, SONG_RANGES.bpm[0], SONG_RANGES.bpm[1]) * SONG_TICKS_PER_BEAT);
}

/** Ticks in one bar. */
export function songBarTicks(song) {
  return boundedInteger(song?.beatsPerBar, 4, 1, 12) * SONG_TICKS_PER_BEAT;
}

/**
 * The song's length in ticks: the end of its last clip, carried up to the
 * end of that bar, and never less than one bar. A song loops on a bar line.
 *
 * @param {SongDefinition} song
 */
export function songLength(song) {
  const patterns = new Map(songList(song?.patterns).map((pattern) => [pattern.id, pattern]));
  let end = 0;
  for (const clip of songList(song?.clips)) {
    const pattern = patterns.get(clip.pattern);
    if (pattern) end = Math.max(end, clip.at + pattern.beats * SONG_TICKS_PER_BEAT);
  }
  const bar = songBarTicks(song);
  return Math.max(bar, Math.ceil(end / bar) * bar);
}

/** The song's length in seconds, not counting the last notes ringing out. */
export function songDuration(song) {
  return songLength(song) * songTickSeconds(song);
}

/**
 * @typedef {object} SongEvent
 * @property {number} at Ticks from the start of the song.
 * @property {number} length Ticks.
 * @property {number} pitch
 * @property {number} velocity
 * @property {number} track Index into `song.tracks`.
 * @property {SongTone} tone
 * @property {number} gain The track's fader.
 */

/**
 * Every note the song sounds, at its place on the timeline, in order.
 * Muted tracks are left out. This is the one flattening of clips and patterns
 * into time; the renderer and the MIDI writer both read it.
 *
 * @param {SongDefinition} song
 * @returns {SongEvent[]}
 */
export function songEvents(song) {
  const patterns = new Map(songList(song?.patterns).map((pattern) => [pattern.id, pattern]));
  const tones = new Map(songList(song?.tones).map((tone) => [tone.id, tone]));
  const tracks = new Map(songList(song?.tracks).map((track, index) => [track.id, { track, index }]));
  const events = [];
  for (const clip of songList(song?.clips)) {
    const pattern = patterns.get(clip.pattern);
    const entry = tracks.get(clip.track);
    const tone = entry && tones.get(entry.track.tone);
    if (!pattern || !entry || !tone || entry.track.muted) continue;
    for (const note of pattern.notes) {
      events.push({
        at: clip.at + note.at,
        length: note.length,
        pitch: note.pitch,
        velocity: note.velocity,
        track: entry.index,
        tone,
        gain: entry.track.volume,
      });
    }
  }
  return events.sort((a, b) => a.at - b.at || a.track - b.track || a.pitch - b.pitch);
}
