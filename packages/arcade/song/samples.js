// A sample song: four bars that use everything a song has.
//
// Three melodic tracks and three drums, one pattern placed once and one-bar
// drum patterns placed four times each, so a reader of the document sees
// what a clip is for. It is what a designer opens on when it has nothing
// else, what the demos play, and what the tests render.

import { SONG_TICKS_PER_BEAT, normalizeSong } from "./contract.js";
import { createTonePreset } from "./tone.js";

const sampleBeat = SONG_TICKS_PER_BEAT;

/** Notes from [beat, pitch, beats] rows. */
const sampleNotes = (rows, velocity = 0.8) => rows.map(([at, pitch, length]) => ({
  at: Math.round(at * sampleBeat),
  pitch,
  length: Math.round(length * sampleBeat),
  velocity,
}));

/**
 * "First Light": A minor, 120 beats a minute, four bars that loop.
 *
 * @returns {import("./contract.js").SongDefinition}
 */
export function sampleSong() {
  // Am, F, C, G — one chord a bar, as a root for the bass and three notes
  // for the arpeggio.
  const chords = [
    { root: 45, notes: [57, 60, 64, 69] },
    { root: 41, notes: [53, 57, 60, 65] },
    { root: 48, notes: [60, 64, 67, 72] },
    { root: 43, notes: [55, 59, 62, 67] },
  ];
  const arpeggio = chords.flatMap(({ notes: [a, b, c, d] }, bar) =>
    [a, b, c, d, c, b, c, d].map((pitch, step) => [bar * 4 + step / 2, pitch, 0.5]));
  const bass = chords.flatMap(({ root }, bar) => [
    [bar * 4, root, 1.5], [bar * 4 + 1.5, root, 0.5], [bar * 4 + 2, root + 12, 1], [bar * 4 + 3, root, 1],
  ]);
  const melody = [
    [0, 76, 2], [2, 74, 1], [3, 72, 1],
    [4, 69, 3], [7, 72, 1],
    [8, 76, 1], [9, 79, 1], [10, 76, 2],
    [12, 74, 3], [15, 71, 1],
  ];
  const drum = (id, name, tone) => ({ id, name, tone, volume: 0.7 });
  const everyBar = (track, pattern) => [0, 1, 2, 3].map((bar) => ({
    id: `${track}-${bar + 1}`, track, pattern, at: bar * 4 * sampleBeat,
  }));

  return normalizeSong({
    name: "First Light",
    bpm: 120,
    beatsPerBar: 4,
    volume: 0.6,
    tones: [
      { id: "lead", ...createTonePreset("Square Lead") },
      { id: "pluck", ...createTonePreset("Pluck") },
      { id: "bass", ...createTonePreset("Triangle Bass") },
      { id: "kick", ...createTonePreset("Kick") },
      { id: "snare", ...createTonePreset("Snare") },
      { id: "hat", ...createTonePreset("Hi-Hat") },
    ],
    tracks: [
      { id: "lead", name: "Lead", tone: "lead", volume: 0.7 },
      { id: "arp", name: "Arpeggio", tone: "pluck", volume: 0.8 },
      { id: "bass", name: "Bass", tone: "bass", volume: 0.8 },
      drum("kick", "Kick", "kick"),
      drum("snare", "Snare", "snare"),
      drum("hat", "Hi-hat", "hat"),
    ],
    patterns: [
      { id: "melody", name: "Melody", beats: 16, notes: sampleNotes(melody, 0.85) },
      { id: "arpeggio", name: "Arpeggio", beats: 16, notes: sampleNotes(arpeggio, 0.7) },
      { id: "bassline", name: "Bass line", beats: 16, notes: sampleNotes(bass, 0.9) },
      { id: "kick", name: "Kick", beats: 4, notes: sampleNotes([[0, 36, 0.25], [2, 36, 0.25], [2.5, 36, 0.25]], 1) },
      { id: "snare", name: "Snare", beats: 4, notes: sampleNotes([[1, 60, 0.25], [3, 60, 0.25]], 0.9) },
      { id: "hat", name: "Hi-hat", beats: 4, notes: sampleNotes([0, 1, 2, 3, 4, 5, 6, 7].map((step) => [step / 2, 84, 0.125]), 0.6) },
    ],
    clips: [
      { id: "lead-1", track: "lead", pattern: "melody", at: 0 },
      { id: "arp-1", track: "arp", pattern: "arpeggio", at: 0 },
      { id: "bass-1", track: "bass", pattern: "bassline", at: 0 },
      ...everyBar("kick", "kick"),
      ...everyBar("snare", "snare"),
      ...everyBar("hat", "hat"),
    ],
  });
}
