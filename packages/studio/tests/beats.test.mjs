// The music designer's built-in beats: that every one is well formed, and
// that placing one adds to a song without touching what is there.

import test from "node:test";
import assert from "node:assert/strict";
import { SONG_LIMITS, createDefaultSong, normalizeSong, sampleSong, songLength } from "@ccllc/arcade/song";
import {
  DRUM_KINDS,
  MUSIC_BEATS,
  addBeat,
  beatFits,
  beatGroups,
  beatSong,
  beatSteps,
  drumKind,
  findBeat,
} from "../dist/beats.js";
import { addTrack, findPattern, findTone, findTrack, patternUses } from "../dist/music.js";

const notesOf = (song, clipId) => findPattern(song, song.clips.find((clip) => clip.id === clipId).pattern).notes;

test("every built-in beat is written out in full, in characters a line may hold", () => {
  assert.ok(MUSIC_BEATS.length >= 20);
  assert.equal(new Set(MUSIC_BEATS.map((beat) => beat.id)).size, MUSIC_BEATS.length, "ids are unique");
  assert.equal(new Set(MUSIC_BEATS.map((beat) => beat.name)).size, MUSIC_BEATS.length, "names are unique");
  for (const beat of MUSIC_BEATS) {
    const steps = beat.bars * beat.beatsPerBar * beat.stepsPerBeat;
    for (const kind of DRUM_KINDS) {
      const marks = beat[kind].replace(/\s+/g, "");
      assert.equal(marks.length, steps, `${beat.id} ${kind}: one character per step`);
      assert.match(marks, /^[xXo.]+$/, `${beat.id} ${kind}`);
      assert.equal(beatSteps(beat, kind).length, steps);
    }
    assert.ok(DRUM_KINDS.some((kind) => beatSteps(beat, kind).some((velocity) => velocity > 0)), `${beat.id} has a hit`);
    // A step is a whole number of ticks, so a hit lands exactly where the grid draws it.
    assert.ok(Number.isInteger(96 / beat.stepsPerBeat), `${beat.id}: ${beat.stepsPerBeat} steps to a beat`);
    assert.ok(beat.bpm >= 40 && beat.bpm <= 240, `${beat.id}: a tempo a song can have`);
    assert.equal(findBeat(beat.id), beat);
  }
  assert.equal(findBeat("no such beat"), undefined);
});

test("a line is read as loudness: an accent, a hit, a ghost note, a rest", () => {
  const funk = findBeat("funk");
  assert.deepEqual(beatSteps(funk, "snare"), [0, 0, 0, 0, 0.8, 0, 0, 0.4, 0, 0.4, 0, 0, 0.8, 0, 0, 0]);
  assert.equal(beatSteps(findBeat("driving-rock"), "hat")[0], 1, "an accent");
  // Triplets are three characters to a beat, and two bars are twice as long.
  assert.equal(beatSteps(findBeat("shuffle"), "kick").length, 12);
  assert.equal(beatSteps(findBeat("bossa-nova"), "kick").length, 32);
});

test("the three built-in drums are told apart, and nothing else is a drum", () => {
  const song = sampleSong();
  const kind = (trackId) => drumKind(findTone(song, findTrack(song, trackId).tone));
  assert.equal(kind("kick"), "kick");
  assert.equal(kind("snare"), "snare");
  assert.equal(kind("hat"), "hat");
  assert.equal(kind("lead"), null);
  assert.equal(drumKind(null), null);
});

test("a beat is offered for the bars it fits", () => {
  const rock = findBeat("rock");
  const waltz = findBeat("waltz");
  assert.ok(beatFits(rock, 4));
  assert.ok(beatFits(rock, 8), "twice in a bar of eight");
  assert.ok(beatFits(rock, 2), "across two bars of two");
  assert.ok(!beatFits(rock, 3));
  assert.ok(!beatFits(rock, 5));
  assert.ok(beatFits(waltz, 3) && beatFits(waltz, 6) && !beatFits(waltz, 4));
  assert.ok(beatFits(findBeat("six-eight"), 6) && beatFits(findBeat("six-eight"), 3));
  assert.ok(!beatFits(rock, 0) && !beatFits(rock, 2.5));

  const four = beatGroups(4);
  assert.deepEqual(four.map((group) => group.title), ["Rock and pop", "Dance", "Hip hop and funk", "Swung", "From elsewhere"]);
  assert.equal(four[0].beats[0].id, "rock");
  assert.deepEqual(beatGroups(3).flatMap((group) => group.beats.map((beat) => beat.id)), ["waltz", "six-eight"]);
  assert.deepEqual(beatGroups(5), []);
});

test("a beat added to a song with no drums makes the three tracks and fills the song", () => {
  const song = createDefaultSong();
  const before = structuredClone(song);
  const bars = songLength(song) / (song.beatsPerBar * 96);
  const placed = addBeat(song, findBeat("rock"));
  assert.ok(placed);
  assert.equal(placed.at, 0);
  assert.equal(placed.repeats, bars, "once for every bar the song has");
  assert.deepEqual(placed.tracks.map((id) => findTrack(song, id).name), ["Kick", "Snare", "Hi-Hat"]);
  assert.deepEqual(song.tracks.slice(0, before.tracks.length), before.tracks, "what was there is as it was");
  assert.deepEqual(song.clips.slice(0, before.clips.length), before.clips);

  // The kick is on one and three, the snare on two and four, the hi-hat on every eighth.
  assert.deepEqual(notesOf(song, placed.clips[0]).map((note) => note.at), [0, 192]);
  assert.deepEqual(notesOf(song, placed.clips[1]).map((note) => note.at), [96, 288]);
  assert.deepEqual(notesOf(song, placed.clips[2]).map((note) => note.at), [0, 48, 96, 144, 192, 240, 288, 336]);
  // Each drum plays where its kind sits, and each note is one step long.
  assert.deepEqual(placed.clips.map((id) => notesOf(song, id)[0].pitch), [36, 60, 84]);
  assert.ok(notesOf(song, placed.clips[2]).every((note) => note.length === 24 && note.velocity === 0.8));

  // One pattern a drum, played by linked clips end to end, named for the beat.
  for (const [index, id] of placed.clips.entries()) {
    const first = song.clips.find((clip) => clip.id === id);
    assert.equal(findPattern(song, first.pattern).name, "Rock");
    assert.equal(patternUses(song, first.pattern), bars);
    const starts = song.clips.filter((clip) => clip.pattern === first.pattern).map((clip) => clip.at);
    assert.deepEqual(starts, Array.from({ length: bars }, (_, bar) => bar * 384));
    assert.equal(first.track, placed.tracks[index]);
  }
  // The song is still one the contract accepts as it stands.
  const again = normalizeSong(song);
  assert.deepEqual(again.patterns, song.patterns);
  assert.equal(again.clips.length, song.clips.length);
  assert.equal(songLength(song), songLength(before), "and no longer than it was");
});

test("a beat added to a song whose drums are full goes after them, on the same tracks", () => {
  const song = sampleSong();
  const before = structuredClone(song);
  const placed = addBeat(song, findBeat("shuffle"));
  assert.ok(placed);
  assert.deepEqual(placed.tracks, ["kick", "snare", "hat"]);
  assert.equal(song.tracks.length, before.tracks.length, "no new tracks");
  assert.equal(placed.at, songLength(before), "the first bar all three have free");
  assert.equal(placed.repeats, 1);
  assert.deepEqual(song.clips.slice(0, before.clips.length), before.clips);
  assert.deepEqual(song.patterns.slice(0, before.patterns.length), before.patterns);
  // Triplets: a third of a beat is 32 ticks, and a hi-hat on the first and third of each.
  assert.deepEqual(notesOf(song, placed.clips[2]).map((note) => note.at), [0, 64, 96, 160, 192, 256, 288, 352]);
  // A hit sounds like the hits already on the track.
  assert.equal(notesOf(song, placed.clips[0])[0].pitch, notesOf(before, before.clips.find((clip) => clip.track === "kick").id)[0].pitch);

  // A second beat goes after the first, and `from` asks for a later bar still.
  const second = addBeat(song, findBeat("rock"));
  assert.equal(second.at, placed.at + 384);
  const later = addBeat(song, findBeat("funk"), { from: placed.at + 384 * 4 + 1 });
  assert.equal(later.at, placed.at + 384 * 5, "carried up to a bar line");
});

test("a beat fills only the bars its tracks have free, and can be asked for a number of times", () => {
  const song = createDefaultSong();
  const kick = addTrack(song, "Kick");
  // The song is two bars; make it eight, and put a kick clip in bar three.
  song.clips.push({ id: "far", track: "track1", pattern: song.patterns[0].id, at: 384 * 6 });
  song.patterns.push({ id: "own", name: "Own", beats: 4, notes: [] });
  song.clips.push({ id: "mine", track: kick, pattern: "own", at: 384 * 2 });
  const placed = addBeat(song, findBeat("four-on-the-floor"));
  assert.equal(placed.at, 0);
  assert.equal(placed.repeats, 2, "bars one and two; the third is taken");
  assert.equal(placed.tracks[0], kick, "the kick the song already had");

  const asked = addBeat(song, findBeat("disco"), { from: 384 * 3, repeats: 3 });
  assert.equal(asked.at, 384 * 3);
  assert.equal(asked.repeats, 3);
  assert.equal(addBeat(structuredClone(song), findBeat("disco"), { from: 0, repeats: 99 })?.repeats, 99, "from the first bar free for one, as many as asked while they are free");

  // A two-bar beat is one pattern of eight beats.
  const bossa = addBeat(song, findBeat("bossa-nova"), { repeats: 1 });
  assert.equal(findPattern(song, song.clips.find((clip) => clip.id === bossa.clips[0]).pattern).beats, 8);
});

test("a beat that cannot go in leaves the song untouched", () => {
  const three = normalizeSong({ ...createDefaultSong(), beatsPerBar: 3 });
  const before = structuredClone(three);
  assert.equal(addBeat(three, findBeat("rock")), null, "four beats in a bar of three");
  assert.deepEqual(three, before);
  assert.ok(addBeat(three, findBeat("waltz")));

  // No room for three more tracks.
  const full = createDefaultSong();
  while (full.tracks.length < SONG_LIMITS.tracks - 2) addTrack(full, "Square Lead");
  const fullBefore = structuredClone(full);
  assert.equal(addBeat(full, findBeat("rock")), null);
  assert.deepEqual(full, fullBefore);
  // A beat with only two drums in it needs only two.
  const twoDrums = { ...findBeat("rock"), hat: "................" };
  assert.equal(addBeat(full, twoDrums)?.tracks.length, 2);
  // And one with no hits at all is nothing to add.
  assert.equal(addBeat(createDefaultSong(), { ...twoDrums, kick: "................", snare: "................" }), null);
});

test("a beat by itself is a song of its own length at the tempo asked for", () => {
  for (const beat of MUSIC_BEATS) {
    const song = beatSong(beat, 100);
    assert.equal(song.bpm, 100);
    assert.equal(song.beatsPerBar, beat.beatsPerBar);
    assert.equal(songLength(song), beat.bars * beat.beatsPerBar * 96, beat.id);
    assert.deepEqual(song, normalizeSong(song), `${beat.id} is a valid song`);
    const hits = DRUM_KINDS.reduce((sum, kind) => sum + beatSteps(beat, kind).filter((velocity) => velocity > 0).length, 0);
    assert.equal(song.patterns.reduce((sum, pattern) => sum + pattern.notes.length, 0), hits, `${beat.id}: every hit is a note`);
  }
});
