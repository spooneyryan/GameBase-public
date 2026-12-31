// @ccllc/arcade/song — designed music: tones, a song document, and the
// arithmetic that turns one into samples.
//
// The fourth audio module, and the one that writes the music rather than
// plays a recording of it. `tone` is an instrument — a gated synth voice in
// the family of `sfx`'s, sharing its waves and its determinism — `contract`
// is the song, `stream` renders it a block at a time or all at once,
// `player` is the WebAudio shim for a song being edited and a key being
// held, `midi` reads and writes Standard MIDI Files at the edge, and
// `midi-player` plays one as it was written, with no song in between.
//
// This is not `platform/music`, which plays recorded files and crossfades
// between them, and a finished song is handed to it: `renderSong` with
// `loop: true` is a buffer that repeats without a seam, and `createMusic`
// takes one as a track's `render`. Neither module imports the other.

export * from "./tone.js";
export * from "./contract.js";
export * from "./stream.js";
export * from "./player.js";
export * from "./midi.js";
export * from "./midi-player.js";
export * from "./document.js";
export * from "./samples.js";
