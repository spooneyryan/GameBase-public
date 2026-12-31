// The music designer's editing, held still. Everything here is the pure half
// (src/music.ts) run from dist, so a pass is also a statement that the
// published file works; the designer itself is pointers over these.

import test from "node:test";
import assert from "node:assert/strict";
import { SONG_LIMITS, TONE_PRESETS, pitchName, createDefaultSong, createTonePreset, normalizeSong, renderSong, sampleSong, songLength } from "@ccllc/arcade/song";
import {
  DRUM_INSTRUMENTS,
  MUSIC_GRIDS,
  MUSIC_INSTRUMENTS,
  MUSIC_KEY_NAMES,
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
  addClip,
  addTrack,
  appendClip,
  clipAtTick,
  clipBars,
  countInBeats,
  MUSIC_PANELS,
  panelForKey,
  clipFits,
  clipSpan,
  copyNotes,
  duplicateClip,
  duplicateTrack,
  dragPatternBeats,
  firstFreeBar,
  formatBeats,
  maxPatternBeats,
  followScroll,
  isDrumTone,
  notesInRect,
  notesSpan,
  pasteNotes,
  rollNotePart,
  setStep,
  setTrackInstrument,
  soloSong,
  songSection,
  stepPitch,
  stepRow,
  trackName,
  floorToGrid,
  formatPosition,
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
} from "../dist/music.js";

const pattern = (beats = 4, notes = []) => ({ id: "p", name: "P", beats, notes: notes.map((note) => ({ velocity: 0.8, ...note })) });
const keys = (...notes) => new Set(notes.map(noteKey));

test("the grid divides a 96-tick beat evenly, triplets included", () => {
  for (const grid of MUSIC_GRIDS) {
    assert.equal(Number.isInteger(grid.ticks), true, grid.label);
    assert.equal(96 % grid.ticks === 0 || 192 % grid.ticks === 0, true, grid.label);
  }
  assert.equal(floorToGrid(47, 24), 24, "a click lands in the step it is inside");
  assert.equal(roundToGrid(37, 24), 48, "a played note goes to the nearest");
  assert.equal(roundToGrid(35, 24), 24);
});

test("a position reads as bar, beat and sixteenth, each from one", () => {
  assert.equal(formatPosition(0, 4), "1.1.1");
  assert.equal(formatPosition(96 * 5 + 24, 4), "2.2.2");
  assert.equal(formatPosition(96 * 3, 3), "2.1.1", "three beats to the bar");
  assert.equal(formatPosition(-5, 4), "1.1.1");
});

test("the roll's geometry is its own inverse", () => {
  const view = { tickWidth: 2, rowHeight: 14, keysWidth: 58, scrollX: 100, scrollY: 280 };
  const note = { at: 96, pitch: 60, length: 48, velocity: 1 };
  const box = rollNoteRect(note, view);
  assert.deepEqual(box, { x: 58 + 192 - 100, y: 67 * 14 - 280, width: 96, height: 14 });
  assert.equal(rollPitchAt(box.y + 1, view), 60);
  assert.equal(rollPitchAt(box.y - 1, view), 61, "the row above is the higher note");
  assert.equal(rollTickAt(box.x, view), 96);
  assert.equal(rollTickAt(box.x + box.width, view), 144);
  assert.equal(rollTickAt(10, { ...view, scrollX: 0 }) < 0, true, "inside the keys is before the pattern");
  assert.equal(rollPitchAt(-5000, view), 127);
  assert.equal(rollPitchAt(50000, view), 0);
});

test("the roll opens on the notes it holds", () => {
  assert.equal(patternCentrePitch(undefined), 60);
  assert.equal(patternCentrePitch(pattern(4, [{ at: 0, pitch: 40, length: 24 }, { at: 0, pitch: 50, length: 24 }])), 45);
  const scroll = rollScrollFor(60, 280, 14);
  assert.equal(scroll, (127 - 60 + 0.5) * 14 - 140);
  assert.equal(rollScrollFor(127, 280, 14), 0, "never above the top");
  assert.equal(rollScrollFor(0, 280, 14), 128 * 14 - 280, "never below the bottom");
});

test("the typing keys are a piano from C", () => {
  assert.equal(keyPitch("KeyA", 4), 60, "A at octave 4 is middle C");
  assert.equal(keyPitch("KeyW", 4), 61);
  assert.equal(keyPitch("KeyK", 4), 72);
  assert.equal(keyPitch("KeyA", 3), 48);
  assert.equal(keyPitch("KeyQ", 4), null, "not every key is a note");
  assert.equal(keyPitch("Semicolon", 9), null, "nor is a note off the top of the keyboard");
});

test("a note is clipped to its pattern, and one key holds one note at a time", () => {
  const p = pattern(1);
  assert.equal(putNote(p, { at: 96, pitch: 60, length: 24, velocity: 1 }), null, "past the end");
  assert.equal(putNote(p, { at: 0, pitch: 128, length: 24, velocity: 1 }), null, "off the keyboard");
  const stored = putNote(p, { at: 72, pitch: 60, length: 96, velocity: 2 });
  assert.deepEqual(stored, { at: 72, pitch: 60, length: 24, velocity: 1 });
  putNote(p, { at: 72, pitch: 60, length: 12, velocity: 0.5 });
  assert.equal(p.notes.length, 1, "the second replaced the first");
  assert.equal(p.notes[0].length, 12);
  putNote(p, { at: 0, pitch: 64, length: 24, velocity: 0.5 });
  assert.deepEqual(p.notes.map((note) => note.at), [0, 72], "kept in order");
});

test("noteAt finds what is under the pointer", () => {
  const p = pattern(4, [{ at: 0, pitch: 60, length: 96 }, { at: 48, pitch: 60, length: 24 }, { at: 0, pitch: 62, length: 24 }]);
  assert.equal(noteAt(p, 10, 60).at, 0);
  assert.equal(noteAt(p, 50, 60).at, 48, "the later of two that overlap, the one drawn on top");
  assert.equal(noteAt(p, 96, 60), undefined, "the end is exclusive");
  assert.equal(noteAt(p, 10, 61), undefined);
});

test("moving notes keeps a chord's shape against the edges", () => {
  const p = pattern(1, [{ at: 0, pitch: 60, length: 24 }, { at: 24, pitch: 64, length: 24 }, { at: 48, pitch: 10, length: 24 }]);
  const chord = keys(p.notes[0], p.notes[1]);
  const landed = moveNotes(p, chord, -48, 100);
  // The first note is already at the start, the higher one 63 below the top.
  assert.deepEqual([...landed].sort(), ["0:123", "24:127"]);
  assert.equal(p.notes.length, 3);
  const right = moveNotes(p, landed, 500, 0);
  assert.deepEqual([...right].sort(), ["48:123", "72:127"], "stopped where the last one meets the end");
});

test("a moved note replaces the one it lands on", () => {
  const p = pattern(1, [{ at: 0, pitch: 60, length: 24 }, { at: 24, pitch: 60, length: 24, velocity: 0.3 }]);
  moveNotes(p, keys(p.notes[0]), 24, 0);
  assert.equal(p.notes.length, 1);
  assert.equal(p.notes[0].velocity, 0.8, "the mover is the one that stays");
  assert.equal(moveNotes(p, new Set(["9:9"]), 24, 0).size, 0, "nothing selected, nothing moved");
});

test("resize, velocity and remove act on the selection only", () => {
  const p = pattern(1, [{ at: 0, pitch: 60, length: 24 }, { at: 72, pitch: 62, length: 12 }, { at: 0, pitch: 65, length: 24 }]);
  const picked = keys(p.notes[0], p.notes[2]);
  resizeNotes(p, new Set(["0:60", "72:62"]), 48, 12);
  assert.deepEqual(p.notes.map((note) => note.length), [48, 24, 24], "the one near the end stops at the end");
  resizeNotes(p, new Set(["0:60"]), 3, 12);
  assert.equal(p.notes[0].length, 12, "never shorter than the minimum");
  setNoteVelocity(p, new Set(["0:65"]), 5);
  assert.deepEqual(p.notes.map((note) => note.velocity), [0.8, 0.8, 1]);
  assert.equal(removeNotes(p, picked), 2);
  assert.equal(p.notes.length, 1);
});

test("quantize pulls starts to the grid and keeps a note inside the pattern", () => {
  const p = pattern(1, [{ at: 5, pitch: 60, length: 24 }, { at: 20, pitch: 60, length: 24 }, { at: 94, pitch: 62, length: 2 }]);
  quantizePattern(p, 24);
  assert.deepEqual(p.notes.map((note) => `${note.at}:${note.pitch}`), ["0:60", "24:60", "72:62"]);
  const q = pattern(1, [{ at: 2, pitch: 60, length: 24 }, { at: 10, pitch: 60, length: 24 }]);
  quantizePattern(q, 24);
  assert.equal(q.notes.length, 1, "two that land on one step become one");
});

test("shortening a pattern cuts what crosses the new end", () => {
  const p = pattern(4, [{ at: 0, pitch: 60, length: 24 }, { at: 80, pitch: 60, length: 96 }, { at: 200, pitch: 60, length: 24 }]);
  setPatternBeats(p, 1);
  assert.equal(p.beats, 1);
  assert.deepEqual(p.notes.map((note) => [note.at, note.length]), [[0, 24], [80, 16]]);
  setPatternBeats(p, 0);
  assert.equal(p.beats, 1, "a pattern is never shorter than a beat");
});

test("a played note is written on the grid", () => {
  const p = pattern(2);
  assert.deepEqual(recordedNote(22, 70, 60, 0.9, 24, p), { at: 24, pitch: 60, length: 48, velocity: 0.9 });
  assert.equal(recordedNote(30, 32, 60, 1, 24, p).length, 24, "a tap is still one step long");
  assert.equal(recordedNote(-8, 30, 60, 1, 24, p).at, 0, "a touch early is the downbeat");
  assert.equal(recordedNote(-40, 30, 60, 1, 24, p), null, "played before the clip");
  assert.equal(recordedNote(192, 200, 60, 1, 24, p), null, "played after it");
  const wrapped = recordedNote(180, 10, 60, 1, 24, p);
  assert.deepEqual([wrapped.at, wrapped.length], [168, 24], "held across the loop: it runs to the end");
  assert.equal(recordedNote(190, 191, 60, 1, 48, p).at, 144, "the last step, not the one past it");
});

test("clips do not overlap on a track", () => {
  const song = createDefaultSong();
  const [track] = song.tracks;
  const [clip] = song.clips;
  const span = clipSpan(song, clip);
  assert.deepEqual(span, { start: 0, end: song.patterns[0].beats * 96 });
  assert.equal(clipFits(song, track.id, span.end, 96), true, "butted against the end");
  assert.equal(clipFits(song, track.id, span.end - 1, 96), false);
  assert.equal(clipFits(song, track.id, 0, 96, clip.id), true, "a clip does not block itself");
  assert.equal(clipFits(song, track.id, -96, 96), false);
  assert.equal(firstFreeBar(song, track.id, 96), span.end);
  assert.equal(addClip(song, track.id, 0, 4), null, "the place is taken");
  assert.equal(addClip(song, "nobody", 0, 4), null);
  const made = addClip(song, track.id, span.end, 4);
  assert.equal(typeof made, "string");
  assert.equal(song.patterns.length, 2, "a new clip has a pattern of its own");
  assert.equal(normalizeSong(song).clips.length, 2, "and the contract accepts the result");
});

test("a repeated clip shares its pattern until it is made unique", () => {
  const song = createDefaultSong();
  const [clip] = song.clips;
  putNote(song.patterns[0], { at: 0, pitch: 60, length: 24, velocity: 1 });
  const copy = duplicateClip(song, clip.id);
  const copied = song.clips.find((entry) => entry.id === copy);
  assert.equal(copied.pattern, clip.pattern);
  assert.equal(copied.at, clipSpan(song, clip).end, "in the first free bar after it");
  assert.equal(patternUses(song, clip.pattern), 2);
  assert.equal(unlinkClip(song, copy), true);
  assert.notEqual(copied.pattern, clip.pattern);
  assert.deepEqual(song.patterns[1].notes, song.patterns[0].notes, "the notes came with it");
  song.patterns[1].notes[0].pitch = 72;
  assert.equal(song.patterns[0].notes[0].pitch, 60, "and are its own now");
  assert.equal(unlinkClip(song, copy), false, "already unique");
});

test("moving and removing clips", () => {
  const song = createDefaultSong();
  const [clip] = song.clips;
  const length = clipSpan(song, clip).end;
  const second = duplicateClip(song, clip.id);
  assert.equal(moveClip(song, second, 0), false, "onto the first");
  assert.equal(moveClip(song, second, length * 3), true);
  assert.equal(songLength(normalizeSong(song)), length * 4);
  const other = addTrack(song, "Triangle Bass");
  assert.equal(moveClip(song, second, 0, other), true, "another track has room");
  assert.equal(song.clips.find((entry) => entry.id === second).track, other);
  assert.equal(removeClip(song, second), true);
  assert.equal(song.patterns.length, 1, "the pattern stays while the first clip plays it");
  assert.equal(removeClip(song, clip.id), true);
  assert.equal(song.patterns.length, 0, "and goes with the last");
  assert.equal(removeClip(song, "nobody"), false);
});

test("a track arrives with a tone of its own and leaves with everything it owned", () => {
  const song = createDefaultSong();
  const id = addTrack(song, "Bell");
  const added = song.tracks.find((track) => track.id === id);
  assert.equal(added.name, "Bell");
  assert.equal(song.tones.find((tone) => tone.id === added.tone).name, "Bell");
  addClip(song, id, 0, 4);
  assert.equal(removeTrack(song, id), true);
  assert.equal(song.tracks.length, 1);
  assert.equal(song.tones.length, 1);
  assert.equal(song.clips.length, 1);
  assert.equal(song.patterns.length, 1);
  assert.equal(removeTrack(song, song.tracks[0].id), false, "a song keeps its last track");
});

test("a duplicated track plays the same part on a tone of its own, directly under the original", () => {
  const song = sampleSong();
  const before = structuredClone(song);
  const id = duplicateTrack(song, "lead");
  const copy = song.tracks.find((track) => track.id === id);
  assert.ok(copy);
  assert.deepEqual(song.tracks.map((track) => track.id), ["lead", id, ...before.tracks.slice(1).map((track) => track.id)]);
  const original = song.tracks[0];
  assert.deepEqual(original, before.tracks[0], "the original is as it was");
  assert.equal(copy.name, `${original.name} 2`);
  assert.equal(copy.volume, original.volume);
  // A tone of its own, the same sound until it is changed.
  assert.notEqual(copy.tone, original.tone);
  const { id: toneId, ...sound } = song.tones.find((tone) => tone.id === copy.tone);
  const { id: wasId, ...was } = song.tones.find((tone) => tone.id === original.tone);
  assert.deepEqual(sound, was);
  // A clip wherever the original has one, playing the same pattern.
  const mine = song.clips.filter((clip) => clip.track === id);
  const theirs = song.clips.filter((clip) => clip.track === "lead");
  assert.ok(theirs.length > 0);
  assert.deepEqual(mine.map((clip) => [clip.at, clip.pattern]), theirs.map((clip) => [clip.at, clip.pattern]));
  assert.equal(song.patterns.length, before.patterns.length, "no pattern is copied");
  assert.equal(new Set(song.clips.map((clip) => clip.id)).size, song.clips.length);
  // Everything else is untouched, and the song is still one the contract accepts.
  assert.deepEqual(song.clips.filter((clip) => clip.track !== id), before.clips);
  assert.equal(songLength(song), songLength(before));
  const again = normalizeSong(song);
  assert.deepEqual(again.tracks, song.tracks);
  assert.equal(again.clips.length, song.clips.length);

  // Changing the copy's instrument changes only the copy.
  assert.equal(setTrackInstrument(song, id, "Bell"), true);
  assert.equal(song.tones.find((tone) => tone.id === copy.tone).name, "Bell");
  assert.deepEqual(song.tones.find((tone) => tone.id === original.tone), before.tones.find((tone) => tone.id === original.tone));
  // A second copy takes the next name, and removing a copy leaves the part where it was.
  const third = duplicateTrack(song, "lead");
  assert.equal(song.tracks.find((track) => track.id === third).name, `${original.name} 3`);
  assert.equal(song.tracks[1].id, third, "directly under the original again");
  // A copy of a copy takes the next number, not a second one.
  const fourth = duplicateTrack(song, third);
  assert.equal(song.tracks.find((track) => track.id === fourth).name, `${original.name} 4`);
  song.tracks[0].name = "Verse 2";
  const verse = duplicateTrack(song, "lead");
  assert.equal(song.tracks.find((track) => track.id === verse).name, "Verse 2 2", "a number that is part of the name stays");
  assert.equal(removeTrack(song, id), true);
  assert.equal(song.patterns.length, before.patterns.length);
});

test("a duplicated track can have notes of its own, and one that does not fit changes nothing", () => {
  const song = sampleSong();
  const before = structuredClone(song);
  // The kick is one pattern played by four clips: its copy is one new pattern, played by four.
  const id = duplicateTrack(song, "kick", { linked: false });
  const mine = song.clips.filter((clip) => clip.track === id);
  assert.equal(mine.length, 4);
  assert.equal(new Set(mine.map((clip) => clip.pattern)).size, 1);
  assert.equal(song.patterns.length, before.patterns.length + 1);
  const made = song.patterns.find((pattern) => pattern.id === mine[0].pattern);
  const from = before.patterns.find((pattern) => pattern.id === before.clips.find((clip) => clip.track === "kick").pattern);
  assert.notEqual(made.id, from.id);
  assert.deepEqual(made.notes, from.notes);
  made.notes.length = 0;
  assert.ok(song.patterns.find((pattern) => pattern.id === from.id).notes.length > 0, "the original keeps its notes");

  assert.equal(duplicateTrack(song, "no such track"), null);
  const full = createDefaultSong();
  while (full.tracks.length < SONG_LIMITS.tracks) addTrack(full);
  const fullBefore = structuredClone(full);
  assert.equal(duplicateTrack(full, full.tracks[0].id), null, "a song holds sixteen tracks");
  assert.deepEqual(full, fullBefore);
});

test("a shared tone can be given to one track alone", () => {
  const song = createDefaultSong();
  const id = addTrack(song);
  const added = song.tracks.find((track) => track.id === id);
  added.tone = song.tracks[0].tone;
  assert.equal(toneUses(song, added.tone), 2);
  assert.equal(unlinkTone(song, id), true);
  assert.notEqual(added.tone, song.tracks[0].tone);
  assert.equal(unlinkTone(song, id), false);
});

test("every edit leaves the sample song a document the contract accepts unchanged", () => {
  const song = sampleSong();
  const lead = song.tracks[0];
  const clip = song.clips.find((entry) => entry.track === lead.id);
  const target = song.patterns.find((entry) => entry.id === clip.pattern);
  putNote(target, { at: 0, pitch: 81, length: 48, velocity: 0.7 });
  moveNotes(target, new Set([noteKey(target.notes[0])]), 24, 2);
  quantizePattern(target, 48);
  duplicateClip(song, clip.id);
  addTrack(song, "Pad");
  assert.deepEqual(normalizeSong(song), song);
});

test("a note's right edge stretches it and the rest moves it", () => {
  const view = { tickWidth: 1, rowHeight: 14, keysWidth: 58, scrollX: 0, scrollY: 0 };
  const long = { at: 0, pitch: 60, length: 96, velocity: 1 };
  assert.equal(rollNotePart(long, 58 + 10, view), "body");
  assert.equal(rollNotePart(long, 58 + 88, view), "body");
  assert.equal(rollNotePart(long, 58 + 90, view), "edge", "the last seven pixels");
  const short = { at: 0, pitch: 60, length: 6, velocity: 1 };
  assert.equal(rollNotePart(short, 58 + 2, view), "body", "half of a short note still moves it");
  assert.equal(rollNotePart(short, 58 + 4, view), "edge");
});

test("a dragged rectangle takes every note it touches, corners in any order", () => {
  const target = pattern(4, [
    { at: 0, pitch: 60, length: 48 },
    { at: 48, pitch: 64, length: 48 },
    { at: 96, pitch: 67, length: 96 },
    { at: 200, pitch: 72, length: 24 },
  ]);
  assert.deepEqual(notesInRect(target, 0, 95, 60, 64), keys({ at: 0, pitch: 60 }, { at: 48, pitch: 64 }));
  assert.deepEqual(notesInRect(target, 95, 0, 64, 60), keys({ at: 0, pitch: 60 }, { at: 48, pitch: 64 }), "dragged up and to the left");
  assert.deepEqual(notesInRect(target, 150, 150, 67, 67), keys({ at: 96, pitch: 67 }), "a line through the middle of a note");
  assert.deepEqual(notesInRect(target, 48, 60, 60, 60), new Set(), "a note that ended where the rectangle begins is not in it");
  assert.equal(notesInRect(target, 0, 383, 0, 127).size, 4);
  assert.equal(notesInRect(target, 300, 383, 0, 127).size, 0);
});

test("copied notes paste where they are put and keep their shape", () => {
  const target = pattern(4, [
    { at: 48, pitch: 60, length: 24 },
    { at: 72, pitch: 64, length: 48, velocity: 0.5 },
    { at: 300, pitch: 40, length: 24 },
  ]);
  const picked = keys({ at: 48, pitch: 60 }, { at: 72, pitch: 64 });
  assert.deepEqual(notesSpan(target, picked), { start: 48, end: 120 });
  assert.equal(notesSpan(target, new Set()), null);
  assert.equal(copyNotes(target, new Set()), null);
  const copy = copyNotes(target, picked);
  assert.equal(copy.span, 72);
  assert.deepEqual(copy.notes.map((note) => [note.at, note.pitch, note.length, note.velocity]), [[0, 60, 24, 0.8], [24, 64, 48, 0.5]]);
  assert.equal(target.notes.length, 3, "copying changes nothing");

  const pasted = pasteNotes(target, copy, 192);
  assert.deepEqual(pasted, { keys: keys({ at: 192, pitch: 60 }, { at: 216, pitch: 64 }), dropped: 0 });
  assert.equal(target.notes.length, 5);
  assert.equal(noteAt(target, 216, 64).velocity, 0.5);

  // Against the end: one note is cut at the end and the other has nowhere to start.
  const other = pattern(1);
  const tight = pasteNotes(other, copy, 80);
  assert.equal(tight.dropped, 1);
  assert.deepEqual(other.notes.map((note) => [note.at, note.length]), [[80, 16]]);
  assert.equal(pasteNotes(pattern(1), copy, 96).keys.size, 0, "nothing fits past the end");
});

test("the playhead turns the page only when it walked out of view by itself", () => {
  assert.equal(followScroll(150, 140, 100, 200), null, "in view: nothing to do");
  assert.equal(followScroll(305, 298, 100, 200), 281, "it left on the right: the page turns and it sits near the left");
  assert.equal(followScroll(4, 296, 100, 200), 0, "the loop came round");
  assert.equal(followScroll(900, 890, 100, 200), null, "someone scrolled away from it: leave them there");
  assert.equal(followScroll(900, null, 100, 200), 876, "the first frame goes to it");
  assert.equal(followScroll(900, null, 100, 0), null, "a view with no width has nowhere to turn to");
});

test("the instrument picker lists every built-in tone once", () => {
  const listed = MUSIC_INSTRUMENTS.flatMap((group) => group.presets);
  assert.deepEqual([...listed].sort(), [...TONE_PRESETS].sort());
  assert.equal(new Set(listed).size, listed.length);
});

test("a new track arrives named for its instrument, with a clip to write in", () => {
  const song = createDefaultSong();
  const piano = addTrack(song, "Piano", 8);
  const second = addTrack(song, "Piano", 8);
  const tracks = Object.fromEntries(song.tracks.map((track) => [track.id, track]));
  assert.equal(tracks[piano].name, "Piano");
  assert.equal(tracks[second].name, "Piano 2", "two tracks never share a name they were given");
  assert.notEqual(tracks[piano].tone, tracks[second].tone);
  const clip = song.clips.find((entry) => entry.track === piano);
  assert.deepEqual([clip.at, song.patterns.find((entry) => entry.id === clip.pattern).beats], [0, 8]);
  assert.equal(song.clips.filter((entry) => entry.track === second).length, 1);
  assert.equal(trackName(song, "Piano"), "Piano 3");
  assert.equal(trackName(song, "Piano", piano), "Piano", "its own name does not block it");
  assert.deepEqual(normalizeSong(song), song);
});

test("changing a track's instrument changes that track alone", () => {
  const song = createDefaultSong();
  const lead = song.tracks[0];
  const padId = addTrack(song, "Pad");
  const other = song.tracks.find((track) => track.id === padId);
  const before = lead.tone;

  // A tone of its own is changed in place; a name the person chose is kept.
  assert.equal(setTrackInstrument(song, lead.id, "Bell"), true);
  assert.equal(lead.tone, before);
  assert.equal(song.tones.find((tone) => tone.id === before).name, "Bell");
  assert.equal(lead.name, "Lead");

  // A track still called after its instrument follows it.
  assert.equal(setTrackInstrument(song, other.id, "Organ"), true);
  assert.equal(other.name, "Organ");

  // A shared tone is left to the other track.
  other.tone = lead.tone;
  assert.equal(setTrackInstrument(song, other.id, "Kick"), true);
  assert.notEqual(other.tone, lead.tone);
  assert.equal(song.tones.find((tone) => tone.id === lead.tone).name, "Bell");
  assert.equal(song.tones.find((tone) => tone.id === other.tone).name, "Kick");

  assert.equal(setTrackInstrument(song, other.id, "Theremin"), false, "not a built-in");
  assert.equal(setTrackInstrument(song, "nobody", "Kick"), false);
});

test("a new clip goes after the last one on its track", () => {
  const song = createDefaultSong();
  const track = song.tracks[0].id;
  const made = appendClip(song, track, 4);
  assert.equal(song.clips.find((entry) => entry.id === made).at, 8 * 96, "the default clip is two bars");
  removeClip(song, song.clips[0].id);
  removeClip(song, made);
  const first = appendClip(song, track, 4);
  assert.equal(song.clips.find((entry) => entry.id === first).at, 0, "an empty track starts at bar one");
  assert.equal(appendClip(song, "nobody", 4), null);
});

test("solo mutes every other track and saves nothing", () => {
  const song = sampleSong();
  const [first, second] = song.tracks;
  second.muted = true;
  assert.equal(soloSong(song, new Set()), song, "no solo is the song itself");
  assert.equal(soloSong(song, new Set(["gone"])), song, "a solo on a track that was removed is no solo");
  const heard = soloSong(song, new Set([second.id]));
  assert.deepEqual(heard.tracks.map((track) => track.muted), song.tracks.map((track) => track.id !== second.id), "a soloed track is heard even when muted");
  assert.equal(first.muted, false, "the document is not touched");
  assert.equal(second.muted, true);
});

test("a clip loops as the whole bars it covers", () => {
  const song = createDefaultSong();
  const clip = song.clips[0];
  assert.deepEqual(clipBars(song, clip), { start: 0, end: 8 * 96 });
  clip.at = 96 * 5;
  song.patterns[0].beats = 2;
  assert.deepEqual(clipBars(song, clip), { start: 96 * 4, end: 96 * 8 }, "a clip on a beat inside one bar loops that bar");
  song.patterns[0].beats = 4;
  assert.deepEqual(clipBars(song, clip), { start: 96 * 4, end: 96 * 12 }, "across a bar line: both bars");
});

test("a section of a song sounds exactly like that stretch of it", () => {
  const song = sampleSong();
  const bar = 96 * song.beatsPerBar;
  const section = songSection(song, bar, bar * 3);
  assert.deepEqual(normalizeSong(section), section, "a document the contract accepts unchanged");
  assert.equal(songLength(section), bar * 2);
  assert.equal(section.tracks.length, song.tracks.length);
  assert.equal(section.clips.every((entry) => entry.at === 0), true);

  // The same notes at the same places, counted from the start of the stretch.
  const placed = (source, from, to) => source.clips.flatMap((entry) => {
    const notes = source.patterns.find((candidate) => candidate.id === entry.pattern).notes;
    return notes
      .map((note) => ({ track: entry.track, at: entry.at + note.at - from, pitch: note.pitch }))
      .filter((note) => note.at >= 0 && note.at < to - from);
  }).map((note) => `${note.track}:${note.at}:${note.pitch}`).sort();
  assert.deepEqual(placed(section, 0, bar * 2), placed(song, bar, bar * 3));
  assert.equal(placed(section, 0, bar * 2).length > 0, true);

  // A note that runs past the end of the stretch is cut there.
  const long = createDefaultSong();
  putNote(long.patterns[0], { at: 96 * 3, pitch: 60, length: 96 * 3, velocity: 1 });
  const cut = songSection(long, 0, 96 * 4);
  assert.deepEqual(cut.patterns[0].notes.map((note) => [note.at, note.length]), [[96 * 3, 96]]);
  assert.equal(songLength(cut), 96 * 4);

  // Nothing playing there is still a stretch that long.
  assert.equal(songLength(songSection(long, 96 * 8, 96 * 12)), 96 * 4);

  // And it renders: a looped bar of the sample is a bar's worth of samples with sound in it.
  const samples = renderSong(songSection(song, 0, bar), { sampleRate: 8000, loop: true });
  assert.equal(samples.length, Math.round((bar / 96) * (60 / song.bpm) * 8000));
  assert.equal(samples.some((sample) => Math.abs(sample) > 0.01), true);
});

test("a drum is told from its sound, and every built-in is told right", () => {
  const drums = TONE_PRESETS.filter((preset) => isDrumTone(createTonePreset(preset)));
  assert.deepEqual(drums, ["Kick", "Snare", "Hi-Hat"], "Piano, Pluck, Bell and Marimba die away too, and are not drums");
  assert.deepEqual(DRUM_INSTRUMENTS, drums);
  assert.equal(isDrumTone({ wave: "sine", sustain: 0.4, pitchEnv: 30, decay: 0.2 }), false, "a held tone with a pitch drop is a lead");
  assert.equal(isDrumTone({ wave: "noise", sustain: 0.8, pitchEnv: 0, decay: 2 }), true, "noise is taken for a drum; the designer lets that be overruled");
});

test("a step writes the pitch its track already uses, or where its drum sits", () => {
  const song = sampleSong();
  const named = (name) => song.tracks.find((track) => track.name === name).id;
  assert.equal(stepPitch(song, named("Kick")), 36);
  assert.equal(stepPitch(song, named("Snare")), 60);
  assert.equal(stepPitch(song, named("Hi-hat")), 84);

  const blank = createDefaultSong();
  assert.equal(stepPitch(blank, blank.tracks[0].id), 60, "not a drum: middle C");
  const kick = addTrack(blank, "Kick");
  const snare = addTrack(blank, "Snare");
  const hat = addTrack(blank, "Hi-Hat");
  assert.deepEqual([stepPitch(blank, kick), stepPitch(blank, snare), stepPitch(blank, hat)], [36, 60, 84]);

  // The most used wins, and the lower of a tie.
  const clipId = addClip(blank, kick, 0, 4);
  const clip = blank.clips.find((entry) => entry.id === clipId);
  const target = blank.patterns.find((entry) => entry.id === clip.pattern);
  putNote(target, { at: 0, pitch: 45, length: 24, velocity: 1 });
  putNote(target, { at: 96, pitch: 41, length: 24, velocity: 1 });
  assert.equal(stepPitch(blank, kick), 41);
  putNote(target, { at: 192, pitch: 45, length: 24, velocity: 1 });
  assert.equal(stepPitch(blank, kick), 45);
  assert.equal(stepPitch(blank, "nobody"), 60);
});

test("a row of steps is the notes that start in each", () => {
  const song = sampleSong();
  const kick = song.tracks.find((track) => track.name === "Kick");
  const bar = 96 * song.beatsPerBar;
  const row = stepRow(song, kick.id, bar, bar * 2, 24);
  assert.equal(row.length, 16);
  const source = song.patterns.find((entry) => entry.id === clipAtTick(song, kick.id, bar).pattern);
  assert.deepEqual(row.map((value, index) => (value > 0 ? index : -1)).filter((index) => index >= 0), source.notes.map((note) => note.at / 24));
  assert.equal(stepRow(song, kick.id, bar, bar * 2, 48).length, 8, "a coarser grid is fewer, wider steps");
  assert.equal(stepRow(song, kick.id, bar * 20, bar * 21, 24).every((value) => value === 0), true, "past the end of the song");
  assert.equal(clipAtTick(song, kick.id, bar * 20), undefined);

  // The loudest of two notes in one step, whatever their pitch.
  const blank = createDefaultSong();
  putNote(blank.patterns[0], { at: 2, pitch: 50, length: 10, velocity: 0.3 });
  putNote(blank.patterns[0], { at: 20, pitch: 70, length: 10, velocity: 0.9 });
  assert.deepEqual(stepRow(blank, blank.tracks[0].id, 0, 96, 24), [0.9, 0, 0, 0]);
});

test("a step switches on and off, and changes nothing when it is already as asked", () => {
  const song = createDefaultSong();
  const track = song.tracks[0].id;
  const target = song.patterns[0];
  assert.equal(setStep(song, track, 48, 24, true, { pitch: 36 }), true);
  assert.deepEqual(target.notes, [{ at: 48, pitch: 36, length: 24, velocity: 0.8 }]);
  assert.equal(setStep(song, track, 48, 24, true, { pitch: 99 }), false, "already on: the note there is kept as it is");
  assert.equal(target.notes[0].pitch, 36);
  assert.equal(setStep(song, track, 72, 24, true), true, "no pitch given: the one the track uses");
  assert.equal(target.notes[1].pitch, 36);

  // Off takes every note that starts in the step, on any pitch, and leaves its neighbours.
  putNote(target, { at: 60, pitch: 70, length: 6, velocity: 1 });
  assert.equal(setStep(song, track, 48, 24, false), true);
  assert.deepEqual(target.notes.map((note) => note.at), [72]);
  assert.equal(setStep(song, track, 48, 24, false), false, "already off");
  assert.equal(setStep(song, "nobody", 0, 24, true), false);
  assert.deepEqual(normalizeSong(song), song);
});

test("a step on a track with no clip there makes one to hold it", () => {
  const bar = 96 * 4;

  // The bars the grid is showing, when they are free.
  const song = createDefaultSong();
  const hat = addTrack(song, "Hi-Hat");
  assert.equal(setStep(song, hat, bar + 24, 24, true, { start: 0, end: bar * 2 }), true);
  const made = clipAtTick(song, hat, bar + 24);
  assert.deepEqual(clipSpan(song, made), { start: 0, end: bar * 2 });
  assert.deepEqual(song.patterns.find((entry) => entry.id === made.pattern).notes, [{ at: bar + 24, pitch: 84, length: 24, velocity: 0.8 }]);

  // Part of them is taken: the bar the step is in.
  const crowded = createDefaultSong();
  const kick = addTrack(crowded, "Kick");
  addClip(crowded, kick, 0, 4);
  assert.equal(setStep(crowded, kick, bar + 96, 24, true, { start: 0, end: bar * 2 }), true);
  assert.deepEqual(clipSpan(crowded, clipAtTick(crowded, kick, bar + 96)), { start: bar, end: bar * 2 });

  // The bar is partly taken too: the beat.
  const tight = createDefaultSong();
  const snare = addTrack(tight, "Snare");
  addClip(tight, snare, 96, 1);
  assert.equal(setStep(tight, snare, 0, 24, true), true);
  assert.deepEqual(clipSpan(tight, clipAtTick(tight, snare, 0)), { start: 0, end: 96 });
  // The contract keeps clips in time order, so the new one moves up the list; nothing else changes.
  const kept = normalizeSong(tight);
  assert.deepEqual(kept.patterns, tight.patterns);
  assert.deepEqual(kept.clips.map((entry) => entry.id), ["clip1", "clip3", "clip2"]);

  // Two clips of one pattern are one thing: a step in one is a step in both.
  const linked = sampleSong();
  const drum = linked.tracks.find((track) => track.name === "Kick").id;
  const free = stepRow(linked, drum, 0, bar, 24).indexOf(0);
  assert.equal(setStep(linked, drum, free * 24, 24, true), true);
  assert.equal(stepRow(linked, drum, bar, bar * 2, 24)[free] > 0, true);
});

test("a scale knows its notes in every octave and in every key", () => {
  const cMajor = musicScale(0, "major");
  const whites = [0, 2, 4, 5, 7, 9, 11];
  for (let pitch = 0; pitch <= 127; pitch += 1) assert.equal(inScale(pitch, cMajor), whites.includes(pitch % 12), `pitch ${pitch}`);
  // A minor is the same seven notes from another root; D major is not.
  const aMinor = musicScale(9, "minor");
  for (let pitch = 0; pitch <= 127; pitch += 1) assert.equal(inScale(pitch, aMinor), inScale(pitch, cMajor));
  assert.deepEqual([62, 64, 66, 67, 69, 71, 73, 74].map((pitch) => inScale(pitch, musicScale(2, "major"))), new Array(8).fill(true));
  assert.equal(inScale(60, musicScale(2, "major")), false);
  assert.equal(musicScale(0, "nonsense"), null);
  assert.deepEqual(musicScale(14, "major"), musicScale(2, "major"), "a root past B wraps");
  assert.equal(scaleName(1, "minor"), "C# minor");
  assert.equal(scaleName(9, "minor-pentatonic"), "A minor pentatonic");
  for (const kind of MUSIC_SCALES) {
    assert.equal(kind.steps[0], 0, `${kind.name} starts on its root`);
    assert.deepEqual([...kind.steps].sort((a, b) => a - b), kind.steps, `${kind.name} ascends`);
    assert.equal(kind.steps.every((step) => step >= 0 && step < 12), true);
  }
  assert.equal(MUSIC_KEY_NAMES.length, 12);
  assert.deepEqual(MUSIC_KEY_NAMES.map((name, root) => pitchName(60 + root).replace(/-?\d+$/, "")), MUSIC_KEY_NAMES, "spelled as the engine spells them");
});

test("a pitch snaps to the nearest note of the scale, the lower of two", () => {
  const cMajor = musicScale(0, "major");
  assert.deepEqual([59, 60, 61, 62, 63, 64, 65, 66].map((pitch) => snapToScale(pitch, cMajor)), [59, 60, 60, 62, 62, 64, 65, 65]);
  // A pentatonic has gaps of three: the nearer side wins, and only a tie goes down.
  const aMinorPentatonic = musicScale(9, "minor-pentatonic");
  assert.deepEqual([69, 70, 71, 72, 73, 74].map((pitch) => snapToScale(pitch, aMinorPentatonic)), [69, 69, 72, 72, 72, 74]);
  // The ends of the keyboard: never a pitch that is not there.
  const fSharp = musicScale(6, "major-pentatonic");
  assert.equal(snapToScale(0, fSharp), 1);
  assert.equal(snapToScale(127, fSharp), 126);
  for (const kind of MUSIC_SCALES) {
    for (let root = 0; root < 12; root += 1) {
      const scale = musicScale(root, kind.id);
      for (let pitch = 0; pitch <= 127; pitch += 1) {
        const to = snapToScale(pitch, scale);
        assert.equal(to >= 0 && to <= 127 && inScale(to, scale), true, `${scaleName(root, kind.id)} from ${pitch} gave ${to}`);
      }
    }
  }
});

test("a pitch steps by the scale's notes, and the steps can be counted back", () => {
  const cMajor = musicScale(0, "major");
  assert.equal(scaleStep(60, cMajor, 1), 62);
  assert.equal(scaleStep(60, cMajor, 7), 72, "seven notes of a seven-note scale is an octave");
  assert.equal(scaleStep(60, cMajor, -1), 59);
  assert.equal(scaleStep(64, cMajor, 1), 65, "E to F is one step and one semitone");
  // From between two notes, the first step is onto the neighbour that way.
  assert.equal(scaleStep(61, cMajor, 1), 62);
  assert.equal(scaleStep(61, cMajor, -1), 60);
  assert.equal(scaleStep(61, cMajor, 2), 64);
  assert.equal(scaleStep(61, cMajor, -2), 59);
  assert.equal(scaleStep(61, cMajor, 0), 61, "no step leaves it where it is, in the scale or not");
  // It stops at the ends of the keyboard.
  assert.equal(scaleStep(127, cMajor, 3), 127);
  assert.equal(scaleStep(125, cMajor, 5), 127);
  assert.equal(scaleStep(0, cMajor, -2), 0);

  for (const from of [48, 61, 66, 70]) {
    for (let degrees = -9; degrees <= 9; degrees += 1) {
      const to = scaleStep(from, cMajor, degrees);
      assert.equal(scaleDegrees(from, to, cMajor), degrees, `${from} by ${degrees} is ${to}`);
    }
  }
});

test("notes move by the scale's notes together, and stop together at an edge", () => {
  const cMajor = musicScale(0, "major");
  // C major's triad, up one, is D minor's: the shape changes and the key holds.
  const target = pattern(4, [
    { at: 0, pitch: 60, length: 96, velocity: 0.8 },
    { at: 0, pitch: 64, length: 96, velocity: 0.8 },
    { at: 0, pitch: 67, length: 96, velocity: 0.8 },
    { at: 192, pitch: 72, length: 96, velocity: 0.8 },
  ]);
  const chord = keys(target.notes[0], target.notes[1], target.notes[2]);
  const landed = moveNotesInScale(target, chord, 96, 1, cMajor);
  assert.deepEqual(target.notes.map((note) => [note.at, note.pitch]), [[96, 62], [96, 65], [96, 69], [192, 72]]);
  assert.deepEqual([...landed].sort(), ["96:62", "96:65", "96:69"]);

  // Against the top of the keyboard the whole chord stops, shape kept.
  const high = pattern(4, [
    { at: 0, pitch: 120, length: 96, velocity: 0.8 },
    { at: 0, pitch: 127, length: 96, velocity: 0.8 },
  ]);
  moveNotesInScale(high, keys(...high.notes), 0, 5, cMajor);
  assert.deepEqual(high.notes.map((note) => note.pitch), [120, 127]);
  // And against the end of the pattern in time.
  moveNotesInScale(high, keys(...high.notes), 9999, 0, cMajor);
  assert.deepEqual(high.notes.map((note) => note.at), [288, 288]);

  // A note outside the scale moves into it; two that land on one are one note.
  const loose = pattern(4, [
    { at: 0, pitch: 60, length: 48, velocity: 0.8 },
    { at: 0, pitch: 61, length: 48, velocity: 0.8 },
    { at: 96, pitch: 62, length: 48, velocity: 0.5 },
  ]);
  const both = moveNotesInScale(loose, keys(loose.notes[0], loose.notes[1]), 96, 1, cMajor);
  assert.deepEqual(loose.notes.map((note) => [note.at, note.pitch, note.velocity]), [[96, 62, 0.8]], "the note already there is replaced");
  assert.deepEqual([...both], ["96:62"]);
  assert.deepEqual([...moveNotesInScale(loose, new Set(["0:1"]), 0, 1, cMajor)], [], "nothing with that key");
});

test("fitting a pattern to a scale moves only the notes outside it", () => {
  const cMajor = musicScale(0, "major");
  const target = pattern(4, [
    { at: 0, pitch: 60, length: 48, velocity: 0.8 },
    { at: 48, pitch: 61, length: 48, velocity: 0.8 },
    { at: 96, pitch: 63, length: 48, velocity: 0.8 },
    { at: 96, pitch: 62, length: 24, velocity: 0.4 },
    { at: 144, pitch: 66, length: 48, velocity: 0.8 },
  ]);
  assert.equal(fitToScale(target, cMajor), 3);
  // 63 fell onto the 62 already at that tick, which stays as it was.
  assert.deepEqual(target.notes.map((note) => [note.at, note.pitch, note.length]), [[0, 60, 48], [48, 60, 48], [96, 62, 24], [144, 65, 48]]);
  assert.equal(fitToScale(target, cMajor), 0, "a second time there is nothing to do");
});

test("the typing keys play a scale from its root, and none is a wrong note", () => {
  const cMajor = musicScale(0, "major");
  assert.deepEqual(MUSIC_SCALE_KEYS.map((code) => scaleKeyPitch(code, 4, cMajor)), [60, 62, 64, 65, 67, 69, 71, 72, 74, 76]);
  // The root is the lowest key, wherever it falls in the octave.
  const aMinorPentatonic = musicScale(9, "minor-pentatonic");
  assert.deepEqual(MUSIC_SCALE_KEYS.map((code) => scaleKeyPitch(code, 4, aMinorPentatonic)), [69, 72, 74, 76, 79, 81, 84, 86, 88, 91]);
  assert.equal(scaleKeyPitch("KeyW", 4, cMajor), null, "the row above is black keys on a piano, and nothing here");
  assert.equal(scaleKeyPitch("Semicolon", 9, cMajor), null, "off the top of the keyboard");
  assert.equal(scaleKeyPitch("KeyA", -1, cMajor), 0);
});

test("a song's key is guessed from how long each note sounds", () => {
  const tune = (notes) => {
    const song = createDefaultSong();
    notes.forEach(([pitch, length], index) => putNote(song.patterns[0], { at: index * 96, pitch, length, velocity: 0.8 }));
    return song;
  };
  // The same seven notes, resting on C and then on A.
  assert.deepEqual(guessKey(tune([[60, 96], [64, 48], [67, 96], [65, 24], [62, 24], [71, 24], [69, 24], [60, 96]])), { root: 0, kind: "major" });
  assert.deepEqual(guessKey(tune([[69, 96], [72, 48], [76, 96], [74, 24], [71, 24], [77, 24], [79, 24], [69, 96]])), { root: 9, kind: "minor" });
  // Moved up a tone, so is the answer.
  assert.deepEqual(guessKey(tune([[62, 96], [66, 48], [69, 96], [67, 24], [64, 24], [73, 24], [71, 24], [62, 96]])), { root: 2, kind: "major" });
  assert.equal(guessKey(createDefaultSong()), null, "no notes, no guess");

  // Drums are not notes in a key: a kick on C sharp does not pull the song there.
  const song = sampleSong();
  assert.deepEqual(guessKey(song), { root: 0, kind: "major" });
  const kick = song.tracks.find((track) => track.name === "Kick").id;
  for (const clip of song.clips.filter((entry) => entry.track === kick)) {
    for (const note of song.patterns.find((entry) => entry.id === clip.pattern).notes) { note.pitch = 37; note.length = 9000; }
  }
  assert.deepEqual(guessKey(song), { root: 0, kind: "major" });
});

test("a count-in counts its beats down, and a take keeps only what was played in it", () => {
  // A bar of four before the song: 4 on its first tick, 1 on its last, 0 from the downbeat on.
  assert.deepEqual([384, 383, 289, 288, 192, 97, 96, 1].map(countInBeats), [4, 4, 4, 3, 2, 2, 1, 1]);
  assert.equal(countInBeats(0), 0);
  assert.equal(countInBeats(-50), 0, "the song is already going");
  assert.equal(countInBeats(576), 6, "a bar of six");

  // Positions in a take are ticks from the clip's start, so the count-in is
  // below zero: a key in the middle of it is not part of the take, and one a
  // hair before the downbeat is the downbeat.
  const target = pattern(4, []);
  assert.equal(recordedNote(-200, -150, 60, 0.8, 24, target), null);
  assert.equal(recordedNote(-13, 40, 60, 0.8, 24, target), null, "more than half a step early");
  assert.deepEqual(recordedNote(-11, 40, 60, 0.8, 24, target), { at: 0, pitch: 60, length: 48, velocity: 0.8 });
  // Held from the count-in into the bar, it is as long as it was held.
  assert.deepEqual(recordedNote(-10, 96, 60, 0.8, 24, target), { at: 0, pitch: 60, length: 96, velocity: 0.8 });
});

test("the left panel's tabs are walked with the arrows, Home and End", () => {
  assert.deepEqual([...MUSIC_PANELS], ["song", "track", "instrument"]);
  assert.equal(panelForKey("song", "ArrowRight"), "track");
  assert.equal(panelForKey("track", "ArrowRight"), "instrument");
  assert.equal(panelForKey("instrument", "ArrowRight"), "song", "round the end");
  assert.equal(panelForKey("song", "ArrowLeft"), "instrument", "and round the start");
  assert.equal(panelForKey("instrument", "ArrowLeft"), "track");
  assert.equal(panelForKey("track", "Home"), "song");
  assert.equal(panelForKey("track", "End"), "instrument");
  // Any other key is not the tabs' to answer: the arrows up and down still nudge notes.
  for (const key of ["ArrowUp", "ArrowDown", "Enter", " ", "a"]) assert.equal(panelForKey("track", key), null);
  assert.equal(panelForKey("nowhere", "ArrowRight"), null);
});

test("a clip's edge is dragged to a length in bars or beats, and never over the next clip", () => {
  // A bar of four from where it was, pulled to whole bars: 96 ticks is a beat.
  assert.equal(dragPatternBeats(16, 96 * 4, 4, 1024), 20, "a bar longer");
  assert.equal(dragPatternBeats(16, 96 * 5, 4, 1024), 20, "a bar and a beat is still a bar");
  assert.equal(dragPatternBeats(16, 96 * 6, 4, 1024), 24, "a bar and a half is two");
  assert.equal(dragPatternBeats(16, -96 * 8, 4, 1024), 8);
  assert.equal(dragPatternBeats(16, -96 * 100, 4, 1024), 4, "never shorter than one bar");
  // With Alt the step is a beat.
  assert.equal(dragPatternBeats(16, 96, 1, 1024), 17);
  assert.equal(dragPatternBeats(16, -96 * 100, 1, 1024), 1, "never shorter than one beat");
  assert.equal(dragPatternBeats(6, 0, 4, 1024), 8, "a length that is not whole bars goes to the nearest one");
  // The next clip is the limit, and a pattern has one of its own.
  assert.equal(dragPatternBeats(4, 96 * 40, 4, 4), 4);
  assert.equal(dragPatternBeats(4, 96 * 40, 4, 10), 10, "up to the next clip, bar line or not");
  assert.equal(dragPatternBeats(2, 0, 4, 2), 2, "a clip with no room for a bar keeps its length");

  // The sample's kick is one bar played by four clips back to back: none can grow.
  const song = sampleSong();
  const kick = song.clips.find((clip) => clip.track === "kick");
  assert.equal(patternUses(song, kick.pattern), 4);
  assert.equal(maxPatternBeats(song, kick.pattern), 4);
  // Its melody is alone on its track, so only the pattern's own limit holds.
  const lead = song.clips.find((clip) => clip.track === "lead");
  assert.equal(maxPatternBeats(song, lead.pattern), 1024);
  // A clip two bars after it on the same track leaves it six bars from its start.
  const blocker = addClip(song, "lead", lead.at + 24 * 96, 4);
  assert.ok(blocker);
  assert.equal(maxPatternBeats(song, lead.pattern), 24);
  // A clip before it, or on another track, is not in the way.
  assert.equal(maxPatternBeats(song, song.clips.find((clip) => clip.id === blocker).pattern), 1024);
  assert.equal(maxPatternBeats(song, "no such pattern"), 1024);
});

test("a length in beats is said in bars and beats", () => {
  assert.equal(formatBeats(8, 4), "2 bars");
  assert.equal(formatBeats(4, 4), "1 bar");
  assert.equal(formatBeats(6, 4), "1 bar and 2 beats");
  assert.equal(formatBeats(5, 4), "1 bar and 1 beat");
  assert.equal(formatBeats(3, 4), "3 beats");
  assert.equal(formatBeats(1, 4), "1 beat");
  assert.equal(formatBeats(9, 3), "3 bars", "in three");
});
