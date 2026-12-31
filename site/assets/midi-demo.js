/*
 * The MIDI player: a file in, music out, and nothing of the designer.
 *
 * This file is on the music designer's page to make the opposite point from
 * the rest of it. The designer above is React, bundled, and a megabyte of
 * editor; this is one plain module importing packages/arcade/song — the same
 * module a game installs, by the same path — and it is the whole of what a
 * game needs to play a `.mid`. No React, no build step, no song document.
 *
 * It owns the buttons and the readout. `createMidiPlayer` owns reading the
 * file, choosing the instruments and making the sound.
 *
 * The import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the player stays visible, the same stance as skins.js.
 */

const ARCADE_SONG = "../../packages/arcade/song/index.js";

const host = document.getElementById("midi-demo");

try {
  const { createMidiPlayer, midiProgramTone, sampleSong, songToMidi } = await import(ARCADE_SONG);

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const clock = (seconds) => {
    const whole = Math.max(0, Math.floor(seconds));
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
  };

  const card = make("div", "demo-card");
  const title = make("strong", "", "Nothing loaded");
  const detail = make("small", "", "Load the sample, or choose a .mid file of your own. It stays in this tab.");
  const copy = make("div", "demo-card-copy");
  copy.append(title, detail);

  const play = make("button", "btn", "▶ Play");
  const stop = make("button", "btn ghost", "■ Stop");
  const sample = make("button", "btn ghost", "Load the sample");
  const choose = make("button", "btn ghost", "Choose a .mid file…");
  const picker = make("input");
  picker.type = "file";
  picker.accept = ".mid,.midi,audio/midi,audio/x-midi";
  picker.hidden = true;
  for (const button of [play, stop, sample, choose]) button.type = "button";
  const actions = make("div", "demo-actions");
  actions.append(play, stop, sample, choose, picker);

  const seek = make("input", "midi-seek");
  seek.type = "range";
  seek.min = "0";
  seek.max = "1";
  seek.step = "0.01";
  seek.value = "0";
  seek.setAttribute("aria-label", "Position in the file");
  const readout = make("span", "midi-time", "0:00 / 0:00");
  const transport = make("div", "demo-actions midi-transport");
  transport.append(seek, readout);

  const loop = make("input");
  loop.type = "checkbox";
  const loopLabel = make("label");
  loopLabel.append(loop, " Loop");
  const volume = make("input");
  volume.type = "range";
  volume.min = "0";
  volume.max = "1";
  volume.step = "0.01";
  volume.value = "0.8";
  const volumeLabel = make("label");
  volumeLabel.append("Volume ", volume);
  const options = make("div", "demo-actions");
  options.append(loopLabel, volumeLabel);

  const parts = make("details");
  const partsSummary = make("summary", "", "What the file plays");
  const partsList = make("ul", "midi-parts");
  parts.append(partsSummary, partsList);

  card.append(copy, actions, transport, options, parts);
  host.append(card);

  // The one line a game writes. Everything below it is this page's buttons.
  const midi = createMidiPlayer({ volume: Number(volume.value), onEnd: () => refresh() });

  let dragging = false;
  let frame = 0;
  let loadedName = "";

  function refresh() {
    const loaded = midi.loaded;
    play.disabled = stop.disabled = seek.disabled = !loaded;
    play.textContent = midi.playing ? "❚❚ Pause" : "▶ Play";
    if (!dragging) seek.value = String(midi.time);
    readout.textContent = clock(dragging ? Number(seek.value) : midi.time) + " / " + clock(midi.duration);
  }

  function tick() {
    refresh();
    frame = midi.playing ? requestAnimationFrame(tick) : 0;
  }
  const follow = () => { if (!frame) frame = requestAnimationFrame(tick); };

  function describe(sequence, name) {
    loadedName = name;
    title.textContent = name;
    const tempos = sequence.tempos.length;
    detail.textContent = sequence.notes.length + " notes in " + sequence.parts.length + " parts · " + clock(sequence.duration)
      + " · " + Math.round(sequence.bpm) + " bpm" + (tempos > 1 ? ", then " + (tempos - 1) + " tempo change" + (tempos > 2 ? "s" : "") : "");
    seek.max = String(sequence.duration);
    partsList.replaceChildren(...sequence.parts.map((part) => {
      const sound = part.drums ? "the drum channel, played as Kick, Snare and Hi-Hat"
        : "programme " + (part.program + 1) + ", " + (part.program >= 120 ? "a sound effect, left out" : "played as " + midiProgramTone(part.program));
      return make("li", "", (part.name || "Channel " + (part.channel + 1)) + " — " + sound + " · " + part.notes + " notes");
    }));
  }

  async function load(source, name) {
    const result = await midi.load(source);
    if (result.ok) {
      describe(result.sequence, name || result.sequence.name || "Untitled");
    } else {
      // A file that fails leaves the one before it loaded, so say both.
      const why = result.error === "empty" ? "it is a MIDI file with no notes in it"
        : result.error === "invalid" ? "it is not a Standard MIDI File"
          : "it could not be read (" + result.error + ")";
      title.textContent = midi.loaded ? loadedName : "Nothing loaded";
      detail.textContent = (name || "That file") + " could not be played: " + why + "." + (midi.loaded ? " " + loadedName + " is still loaded." : "");
    }
    refresh();
    return result.ok;
  }

  play.addEventListener("click", () => {
    if (midi.playing) midi.pause();
    else if (midi.play({ loop: loop.checked })) follow();
    refresh();
  });
  stop.addEventListener("click", () => { midi.stop(); refresh(); });
  sample.addEventListener("click", async () => {
    // No file ships with the site, so the sample is written here: the song
    // above, as a MIDI file's bytes, exactly as Export MIDI would save it.
    if (await load(songToMidi(sampleSong()), "First Light (as a MIDI file)") && midi.play({ loop: loop.checked })) follow();
    refresh();
  });
  choose.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const chosen = picker.files && picker.files[0];
    picker.value = "";
    if (chosen && await load(chosen, chosen.name) && midi.play({ loop: loop.checked })) follow();
    refresh();
  });
  loop.addEventListener("change", () => { midi.loop = loop.checked; });
  volume.addEventListener("input", () => { midi.volume = Number(volume.value); });
  seek.addEventListener("pointerdown", () => { dragging = true; });
  seek.addEventListener("input", () => { dragging = true; refresh(); });
  seek.addEventListener("change", () => {
    midi.seek(Number(seek.value));
    dragging = false;
    refresh();
  });

  refresh();
} catch (error) {
  console.warn("The MIDI player demo could not load:", error);
  host.replaceChildren();
}
