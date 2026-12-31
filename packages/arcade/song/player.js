// Playback for songs and for keys held down: the only file in this layer that
// touches an AudioContext.
//
// Everything audible is the stream's and the tone's. This file pulls samples
// from them a short block at a time, a fraction of a second ahead of the
// audio clock, and queues each block to start exactly where the last one
// ends. That is what lets one synth serve three jobs an offline render alone
// could not: a song that is still being edited while it plays, a metronome,
// and a note whose length nobody knows until the key comes back up.
//
// It runs on the main thread on purpose. An AudioWorklet would be the usual
// home for this, and it would need its own module emitted beside the
// consumer's bundle — the one deployment problem `sfx`'s render worker
// already has, on a path where failing quietly means no sound at all. A
// block of a few voices renders in well under a millisecond, the queue is a
// fifth of a second deep, and a tab that stalls longer than that resumes
// where the clock now is rather than playing catch-up.
//
// A GAME does not need this player for its background music. `renderSong`
// with `loop: true` is a buffer that repeats without a seam, and
// `platform/music` plays one as a track; that costs nothing per frame and
// keeps playing in a background tab, where timers are throttled and a queue
// like this one runs dry. This is for a designer, a jukebox, or a game whose
// music follows what the player does.
//
// Follows the family manners: lazy context, resume on every play, a
// swappable AudioContextClass and timer so a test can run without a device.

import { createSongStream, SONG_HEADROOM } from "./stream.js";
import { createToneVoice, normalizeTone, toneReleaseConstant } from "./tone.js";

/** Keys held at once. One past this drops the oldest. */
const SONG_MAX_LIVE_VOICES = 24;

/**
 * @param {object} [options]
 * @param {number} [options.masterGain]
 * @param {boolean} [options.enabled]
 * @param {number} [options.lookahead] Seconds of audio kept queued ahead of the clock.
 * @param {number} [options.blockSamples] Samples rendered per block.
 * @param {() => void} [options.onEnd] A song that was not looping has finished.
 * @param {typeof AudioContext} [options.AudioContextClass]
 * @param {(tick: () => void, ms: number) => unknown} [options.setTimer]
 * @param {(handle: any) => void} [options.clearTimer]
 */
export function createSongPlayer({
  masterGain = 0.8,
  enabled = true,
  lookahead = 0.2,
  blockSamples = 2048,
  onEnd,
  AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
  setTimer = (tick, ms) => setInterval(tick, ms),
  clearTimer = (handle) => clearInterval(handle),
} = {}) {
  let context = null;
  let master = null;
  let active = Boolean(enabled);
  let timer = null;
  let nextVoiceId = 1;
  /** Where the piece last stopped, in its own unit — what `position` answers when nothing is playing. */
  let restingPosition = 0;
  /** The same moment in seconds, for `time`. */
  let restingTime = 0;

  /**
   * A line is one sequence of blocks queued end to end: the song, or one
   * held key.
   * @typedef {object} SongLine
   * @property {any} output The node its blocks play into.
   * @property {number} origin Audio time of the line's first sample.
   * @property {number} frames Samples queued so far.
   * @property {Set<any>} sources Queued blocks that have not finished.
   * @property {boolean} finished Nothing more will be queued.
   * @property {(block: Float32Array) => number} fill
   */

  /** @type {(SongLine & {stream: any, song: boolean, click: boolean, ended: (() => void) | undefined, marks: {time: number, cursor: number, samplesPerUnit: number, lengthSamples: number}[]}) | null} */
  let transport = null;
  /** @type {Map<number, SongLine & {voice: ReturnType<typeof createToneVoice>, stopAt: number, releaseConstant: number, release: number}>} */
  const live = new Map();

  function ensure() {
    if (!active || !AudioContextClass) return null;
    if (!context) {
      context = new AudioContextClass();
      master = context.createGain();
      master.gain.value = masterGain;
      master.connect(context.destination);
    }
    if (context.state === "suspended") context.resume().catch(() => {});
    return context;
  }

  // A block that starts on a sample frame, so every block after it does too
  // and two neighbours can never be rounded a frame apart.
  const onFrame = (time) => Math.ceil(time * context.sampleRate) / context.sampleRate;

  function openLine(output, fill, delay) {
    return { output, origin: onFrame(context.currentTime + delay), frames: 0, sources: new Set(), finished: false, fill };
  }

  /** Queue blocks until the line reaches `until`, or has nothing more to say. */
  function feed(line, until) {
    const rate = context.sampleRate;
    while (!line.finished) {
      let at = line.origin + line.frames / rate;
      if (at >= until) break;
      if (at < context.currentTime) {
        // Fell behind — a stalled tab, a long task. Resume from now; a gap is
        // better than a burst of blocks all starting late and on top of each other.
        const resumed = onFrame(context.currentTime + 0.01);
        line.origin += resumed - at;
        at = resumed;
      }
      const block = new Float32Array(blockSamples);
      const count = line.fill(block);
      if (count <= 0) { line.finished = true; break; }
      const buffer = context.createBuffer(1, count, rate);
      buffer.getChannelData(0).set(count === blockSamples ? block : block.subarray(0, count));
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(line.output);
      source.onended = () => { line.sources.delete(source); };
      source.start(at);
      line.sources.add(source);
      line.frames += count;
    }
  }

  function closeLine(line) {
    line.finished = true;
    for (const source of line.sources) {
      source.onended = null;
      try { source.stop(); } catch { /* never started, or already over */ }
    }
    line.sources.clear();
    try { line.output.disconnect(); } catch { /* already disconnected */ }
  }

  function pump() {
    if (!context) return;
    const now = context.currentTime;
    const horizon = now + lookahead;

    if (transport) {
      feed(transport, horizon);
      const end = transport.origin + transport.frames / context.sampleRate;
      if (transport.finished && now >= end) {
        const ended = transport.ended;
        restingPosition = 0;
        restingTime = 0;
        closeLine(transport);
        transport = null;
        ended?.();
      }
    }
    for (const [id, line] of live) {
      feed(line, Math.min(horizon, line.stopAt));
      const end = line.origin + line.frames / context.sampleRate;
      if (now >= line.stopAt || (line.finished && now >= end)) {
        closeLine(line);
        live.delete(id);
      }
    }
    if (!transport && live.size === 0 && timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function run() {
    if (timer === null) timer = setTimer(pump, 25);
    pump();
  }

  function stopTransport() {
    if (!transport) return;
    restingPosition = readPosition();
    restingTime = readTime();
    closeLine(transport);
    transport = null;
  }

  /** Samples into the piece that is being heard now, and the mark that says so. */
  function readHeard() {
    const now = context.currentTime;
    // The mark in force now: the last one whose audio has started. A document
    // swapped mid-play adds a mark a fifth of a second in the future, and
    // until the clock reaches it the old tempo is still what is being heard.
    let mark = transport.marks[0];
    for (const candidate of transport.marks) if (candidate.time <= now) mark = candidate;
    let sample = mark.cursor + Math.max(0, now - mark.time) * context.sampleRate;
    sample = transport.stream.loop ? sample % mark.lengthSamples : Math.min(sample, mark.lengthSamples);
    return { sample, mark };
  }

  function readPosition() {
    if (!transport || !context) return restingPosition;
    const { sample, mark } = readHeard();
    return sample / mark.samplesPerUnit;
  }

  function readTime() {
    if (!transport || !context) return restingTime;
    return readHeard().sample / context.sampleRate;
  }

  // A song's stream counts in ticks and says how many samples one is. Any
  // other stream is counted in seconds.
  function markFor(stream, time) {
    return { time, cursor: stream.cursor, samplesPerUnit: stream.samplesPerTick ?? stream.sampleRate, lengthSamples: stream.lengthSamples };
  }

  function start(stream, { song, click, ended }) {
    const output = context.createGain();
    output.gain.value = 1;
    output.connect(master);
    const line = openLine(output, (block) => transport.stream.render(block), 0.03);
    transport = { ...line, stream, song, click, ended, marks: [markFor(stream, line.origin)] };
    run();
  }

  function endLiveVoice(id, immediately) {
    const line = live.get(id);
    if (!line || !context) return;
    const now = context.currentTime;
    if (line.stopAt !== Infinity && !immediately) return; // already letting go
    const constant = immediately ? 0.005 : line.releaseConstant;
    const param = line.output.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.setTargetAtTime(0, now, constant);
    line.stopAt = now + (immediately ? 0.05 : line.release + 0.05);
  }

  return {
    get enabled() { return active; },
    set enabled(value) {
      active = Boolean(value);
      if (!active) {
        stopTransport();
        for (const id of [...live.keys()]) endLiveVoice(id, true);
      }
    },
    get supported() { return Boolean(AudioContextClass); },

    /** Whether a song, or a stream, is playing. */
    get playing() { return transport !== null; },

    /**
     * Where the piece is: what is being heard now, not what has been queued.
     * In ticks for a song; in seconds for a stream that has no ticks.
     */
    get position() { return readPosition(); },

    /** The same, in seconds, whatever is playing. */
    get time() { return readTime(); },

    /** The stream being played, or null: how a caller that handed one to `playStream` knows it is still theirs. */
    get stream() { return transport ? transport.stream : null; },

    /**
     * Play a song from a tick. Replaces whatever song was playing.
     *
     * @param {import("./contract.js").SongDefinition | unknown} song
     * @param {object} [options]
     * @param {number} [options.from] Ticks.
     * @param {boolean} [options.loop]
     * @param {boolean} [options.click] Sound a metronome with it.
     * @returns {boolean} Whether playback started.
     */
    play(song, { from = 0, loop = false, click = false } = {}) {
      const audio = ensure();
      if (!audio || !master) return false;
      stopTransport();
      start(createSongStream(song, { sampleRate: audio.sampleRate, from, loop, click }), { song: true, click, ended: onEnd });
      return true;
    },

    /**
     * Play any stream of this module's shape — `render`, `cursor`,
     * `lengthSamples`, `sampleRate`, `loop` — through the same queue a
     * song plays through. Replaces whatever was playing. This is how the MIDI
     * player sounds, and how anything else that renders blocks could.
     *
     * The stream has to be rendered at the context's sample rate, which is
     * not known until there is a context, so it is asked for: the function
     * is handed the rate and returns the stream.
     *
     * @param {(sampleRate: number) => any} create
     * @param {object} [options]
     * @param {() => void} [options.onEnd] This stream, not looping, has
     *        played out. Not called when it is stopped or replaced.
     * @returns {boolean} Whether playback started.
     */
    playStream(create, { onEnd: ended } = {}) {
      const audio = ensure();
      if (!audio || !master) return false;
      const stream = create(audio.sampleRate);
      if (!stream || typeof stream.render !== "function") return false;
      stopTransport();
      start(stream, { song: false, click: false, ended });
      return true;
    },

    /**
     * Swap the document under a song that is playing. What is queued plays
     * out; the next block comes from the new document, from the same place.
     * Notes already sounding finish as they were. Does nothing when stopped,
     * or when what is playing is not a song.
     *
     * @param {import("./contract.js").SongDefinition | unknown} song
     */
    update(song) {
      if (!transport || !context || !transport.song) return;
      const stream = createSongStream(song, {
        sampleRate: context.sampleRate,
        from: transport.stream.position,
        loop: transport.stream.loop,
        click: transport.click,
        carry: transport.stream,
      });
      transport.stream = stream;
      transport.finished = false;
      transport.marks.push(markFor(stream, transport.origin + transport.frames / context.sampleRate));
      if (transport.marks.length > 8) transport.marks.shift();
    },

    /** Stop the song. Held keys are left alone. */
    stop() { stopTransport(); },

    /** Stop, and forget where the song was: `position` reads 0 again. */
    rewind() {
      stopTransport();
      restingPosition = 0;
      restingTime = 0;
    },

    /**
     * Press a key. The note sounds until `noteOff` is given the id this
     * returns, or by itself if the tone is a struck one.
     *
     * @param {import("./tone.js").ToneDefinition | unknown} tone
     * @param {number} pitch MIDI note number.
     * @param {number} [velocity] 0..1.
     * @returns {number} An id for `noteOff`; 0 when no sound could start.
     */
    noteOn(tone, pitch, velocity = 1) {
      const audio = ensure();
      if (!audio || !master) return 0;
      if (live.size >= SONG_MAX_LIVE_VOICES) endLiveVoice(live.keys().next().value, true);
      const definition = normalizeTone(tone);
      const voice = createToneVoice(definition, { pitch, velocity, sampleRate: audio.sampleRate });
      const output = audio.createGain();
      output.gain.value = SONG_HEADROOM;
      output.connect(master);
      const id = nextVoiceId;
      nextVoiceId += 1;
      // The voice is never told the key came up: the fade is the output
      // node's, so it starts the instant `noteOff` is called and not one
      // queued block later. A struck tone that rings out ends its own line.
      const fill = (block) => {
        if (voice.done) return 0;
        voice.render(block);
        return block.length;
      };
      live.set(id, {
        ...openLine(output, fill, 0.005),
        voice,
        stopAt: Infinity,
        releaseConstant: toneReleaseConstant(definition),
        release: definition.release,
      });
      run();
      return id;
    },

    /** Let a key go. Unknown and already-released ids are ignored. */
    noteOff(id) { endLiveVoice(id, false); },

    /** Let every held key go. */
    allNotesOff() { for (const id of [...live.keys()]) endLiveVoice(id, false); },

    /** Keys currently sounding, released ones included until they have faded. */
    get liveVoices() { return live.size; },

    /** Call from a real user gesture if you want the context warm early. */
    resume() {
      const audio = ensure();
      return audio ? audio.resume().catch(() => {}) : Promise.resolve();
    },

    setMasterGain(value) {
      masterGain = Math.min(1, Math.max(0, value));
      if (master) master.gain.value = masterGain;
    },

    destroy() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (transport) closeLine(transport);
      transport = null;
      for (const line of live.values()) closeLine(line);
      live.clear();
      context?.close?.().catch(() => {});
      context = null;
      master = null;
    },
  };
}
