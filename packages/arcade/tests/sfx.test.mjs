// The sound-effect synthesizer: the sanitizer, the renderer's determinism
// and envelope arithmetic, the era hardware details (LFSR, bit crush,
// sample hold), the WAV container, and the player over a fake AudioContext.
// The renderer's whole design is that it touches nothing but its arguments,
// so no fakes are needed until playback.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SFX_FIELD_LIST,
  SFX_PRESETS,
  SFX_RANGES,
  SFX_WAVES,
  createDefaultSfx,
  createSfxPlayer,
  createSfxPreset,
  exp2,
  mutateSfx,
  normalizeSfx,
  randomSfx,
  renderSfx,
  samplesToWav,
  sfxDuration,
  sfxFieldApplies,
  sfxToWav,
} from "../sfx/index.js";

test("exp2 lands on exact powers and stays within an ulp between them", () => {
  assert.equal(exp2(0), 1);
  assert.equal(exp2(1), 2);
  assert.equal(exp2(10), 1024);
  assert.equal(exp2(-3), 0.125);
  for (const x of [0.5, 1 / 3, 2.718, -4.25, 7.99, -0.001]) {
    const reference = 2 ** x;
    assert.ok(Math.abs(exp2(x) - reference) <= Math.abs(reference) * 1e-14, `exp2(${x})`);
  }
});

test("normalizeSfx turns garbage into the default and clamps the rest", () => {
  assert.deepEqual(normalizeSfx(null), createDefaultSfx());
  assert.deepEqual(normalizeSfx("nonsense"), createDefaultSfx());
  const clamped = normalizeSfx({ frequency: 1e9, decay: -5, wave: "theremin", volume: "loud", name: 42 });
  assert.equal(clamped.frequency, SFX_RANGES.frequency[1]);
  assert.equal(clamped.decay, SFX_RANGES.decay[0]);
  assert.equal(clamped.wave, "square");
  assert.equal(clamped.volume, SFX_RANGES.volume[2]);
  assert.equal(clamped.name, "Untitled");
});

test("the same document renders the same buffer, bit for bit", () => {
  for (const name of SFX_PRESETS) {
    const definition = createSfxPreset(name, 7);
    const first = renderSfx(definition);
    const second = renderSfx(definition);
    assert.equal(first.length, second.length, name);
    assert.deepEqual(first, second, name);
  }
});

// The renderer is allowed to get faster. It is not allowed to get different.
//
// `renderSfx` is a document format as much as a function: a .sfx.json saved
// today has to sound the same next year, and a game that ships one expects the
// buffer it heard in the editor. Same-run repeatability (the test above) does
// not catch a change of that kind -- both renders move together. So the bits
// are pinned here against literals, and any edit that shifts a sample fails
// even when it looks like a pure speed-up.
//
// These landed with the loop-invariant hoist in `renderSfx`, which was verified
// bit-identical across 1,506 renders (502 documents x three sample rates)
// before and after. If a deliberate change to the sound is ever made, these
// numbers are re-generated in the same commit and the reason goes in the body.
const RENDERED_BITS = [
  ["a plain beep", 15434, 0xa00c36ca],
  ["low-pass standing still", 28665, 0x3fde4d62],
  ["low-pass sweeping up", 28665, 0xe90410bf],
  ["high-pass standing still", 28665, 0x055abe61],
  ["high-pass sweeping down", 28665, 0xca0e2ca4],
  ["both filters sweeping", 28665, 0x91ffc8fc],
  ["a four-bit DAC", 24255, 0x053d0745],
  ["a flanger", 28665, 0xe541b9fb],
  ["pitched noise", 28665, 0xe6c85807],
  ["the Coin preset", 17640, 0x11445805],
  ["the Laser preset", 8820, 0xf3979402],
  ["the Explosion preset", 42777, 0x2014a062],
  ["the Powerup preset", 26460, 0x3f4449b9],
  ["the Hit preset", 9702, 0xb18cb468],
  ["the Jump preset", 14112, 0x1e54993d],
  ["the Blip preset", 4410, 0x08c47ed0],
  ["the Buzzer preset", 13230, 0x38114b12],
];

/** FNV-1a over the raw sample bytes -- the bits, not the rounded numbers. */
function renderFingerprint(samples) {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) hash = Math.imul(hash ^ bytes[i], 0x01000193) >>> 0;
  return hash >>> 0;
}

test("a document renders the bits it has always rendered", () => {
  const base = createDefaultSfx();
  const documents = [
    base,
    { ...base, lowPassCutoff: 4000, lowPassSweep: 0, sustain: 0.4 },
    { ...base, lowPassCutoff: 4000, lowPassSweep: 3, sustain: 0.4 },
    { ...base, highPassCutoff: 400, highPassSweep: 0, sustain: 0.4 },
    { ...base, highPassCutoff: 400, highPassSweep: -4, sustain: 0.4 },
    { ...base, lowPassCutoff: 3000, lowPassSweep: 2, highPassCutoff: 300, highPassSweep: -2, sustain: 0.4 },
    { ...base, bitDepth: 4, sustain: 0.3 },
    { ...base, flangerOffset: 5, flangerSweep: 20, sustain: 0.4 },
    { ...base, wave: "noise", noiseMode: "short", sustain: 0.4 },
    ...SFX_PRESETS.map((name) => createSfxPreset(name, 1)),
  ];
  assert.equal(documents.length, RENDERED_BITS.length, "a document lost its expectation");
  documents.forEach((definition, index) => {
    const [label, length, fingerprint] = RENDERED_BITS[index];
    const samples = renderSfx(definition, { sampleRate: 44100 });
    assert.equal(samples.length, length, `${label}: length`);
    assert.equal(renderFingerprint(samples), fingerprint, `${label}: the samples changed`);
  });
});

test("render length is the envelope, and sfxDuration agrees", () => {
  const definition = normalizeSfx({ attack: 0.1, sustain: 0.2, decay: 0.3 });
  assert.ok(Math.abs(sfxDuration(definition) - 0.6) < 1e-12);
  const samples = renderSfx(definition, { sampleRate: 10000 });
  assert.equal(samples.length, Math.floor(0.6 * 10000));
});

test("the envelope ramps in, punches, and dies to silence", () => {
  // Volume 0.5 leaves the punch headroom to be visible: a square wave's
  // |sample| IS the envelope × volume, and the output stage hard-clips at
  // ±1 by design (that clip is period-authentic, and the tests below rely
  // on it staying).
  const definition = normalizeSfx({ wave: "square", frequency: 100, attack: 0.1, sustain: 0.1, decay: 0.1, punch: 0.5, volume: 0.5 });
  const rate = 44100;
  const samples = renderSfx(definition, { sampleRate: rate });
  assert.ok(Math.abs(samples[100]) < 0.05, "attack starts near silence");
  const punchTop = Math.abs(samples[Math.floor(0.101 * rate)]);
  const sustainEnd = Math.abs(samples[Math.floor(0.198 * rate)]);
  assert.ok(punchTop > 0.7, `punch lifts the start of sustain (saw ${punchTop})`);
  assert.ok(sustainEnd < 0.55, `and has faded by its end (saw ${sustainEnd})`);
  // The final millisecond is effectively gone.
  const tail = samples.slice(-Math.floor(rate / 1000));
  assert.ok(tail.every((sample) => Math.abs(sample) < 0.02), "decay reaches silence");
});

test("a slide that reaches minFrequency ends the sound early", () => {
  const definition = normalizeSfx({ wave: "square", frequency: 1000, minFrequency: 500, slide: -8, sustain: 1, decay: 1, volume: 1 });
  const samples = renderSfx(definition);
  let lastAudible = -1;
  for (let i = 0; i < samples.length; i += 1) if (samples[i] !== 0) lastAudible = i;
  // -8 octaves per second crosses one octave down in an eighth of a second.
  assert.ok(lastAudible > 0, "it made sound at all");
  assert.ok(lastAudible < samples.length / 4, "and stopped well before the envelope would have");
});

test("noise is seeded: same seed same hiss, different seed different hiss", () => {
  const base = { wave: "noise", frequency: 400, sustain: 0.1, decay: 0.1 };
  assert.deepEqual(renderSfx({ ...base, seed: 41 }), renderSfx({ ...base, seed: 41 }));
  assert.notDeepEqual(renderSfx({ ...base, seed: 41 }), renderSfx({ ...base, seed: 42 }));
});

test("short-mode noise repeats the way the hardware did", () => {
  // The short sequence is periodic every 93 LFSR clocks (31 for some seeds,
  // which still divides 93); long mode's 32767 steps are not. The pitch is
  // chosen so the clock runs at exactly one step per sample — 44100/32 Hz,
  // exact in binary — otherwise the fractional clock accumulator shifts the
  // hold boundaries and sample-for-sample comparison is meaningless.
  const rate = 44100;
  const render = (noiseMode) => renderSfx(
    { wave: "noise", noiseMode, frequency: rate / 32, seed: 5, attack: 0, sustain: 1, decay: 0, punch: 0, volume: 1 },
    { sampleRate: rate },
  );
  const periodSamples = 93;
  const window = 2000;
  const offset = 4000;
  const matches = (samples) => {
    for (let i = 0; i < window; i += 1) {
      if (samples[offset + i] !== samples[offset + i + periodSamples]) return false;
    }
    return true;
  };
  assert.equal(matches(render("short")), true, "short mode repeats at 93 clocks");
  assert.equal(matches(render("long")), false, "long mode does not");
});

test("bit crush collapses the output onto a coarse grid", () => {
  const definition = normalizeSfx({ wave: "sine", frequency: 220, sustain: 0.2, decay: 0.1, bitDepth: 2, volume: 1 });
  const distinct = new Set(renderSfx(definition));
  // Two bits is round(s * 2) / 2: five representable levels.
  assert.ok(distinct.size <= 5, `expected at most 5 levels, saw ${distinct.size}`);
});

test("sample hold repeats each value for the configured run", () => {
  const hold = 8;
  const definition = normalizeSfx({ wave: "saw", frequency: 700, attack: 0, sustain: 0.3, decay: 0, punch: 0, sampleHold: hold, volume: 1 });
  const samples = renderSfx(definition);
  // Inside flat sustain the envelope is exactly 1, so held runs survive it.
  for (let i = 1000; i < 3000; i += 1) {
    if (i % hold !== 0) assert.equal(samples[i], samples[i - 1], `sample ${i}`);
  }
});

test("every preset renders something audible and bounded", () => {
  for (const name of SFX_PRESETS) {
    const samples = renderSfx(createSfxPreset(name));
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    assert.ok(peak > 0.05, `${name} is audible`);
    assert.ok(peak <= 1, `${name} stays in range`);
    assert.ok(samples.length <= 44100 * 4, `${name} is a sound effect, not a song`);
  }
});

test("a dull low-pass at the top of its range filters instead of diverging", () => {
  // The Chamberlin filter is only stable while f² + 2·f·damping < 4. With
  // the cutoff clamped to the renderer's ceiling and little or no resonance
  // it was over that line, and the "filtered" output was a full-scale square
  // wave at the Nyquist frequency — which the ±1 output clamp made look
  // perfectly in range. A dull low-pass adds no more than a whisker of gain
  // (the digital filter bumps about 1% near the top of its range), so a
  // peak well above the volume is the divergence, and two adjacent samples
  // of opposite full-scale sign is the whine itself.
  for (const lowPassCutoff of [6500, 7200, 12000, 22050]) {
    for (const resonance of [0, 0.1, 0.15]) {
      const definition = normalizeSfx({ wave: "triangle", frequency: 523, sustain: 0.1, decay: 0.1, lowPassCutoff, lowPassSweep: -0.5, resonance, volume: 0.5 });
      const samples = renderSfx(definition);
      let peak = 0;
      let flips = 0;
      for (let i = 0; i < samples.length; i += 1) {
        peak = Math.max(peak, Math.abs(samples[i]));
        if (i > 0 && samples[i] * samples[i - 1] <= -0.81) flips += 1;
      }
      const label = `cutoff ${lowPassCutoff} resonance ${resonance}`;
      assert.ok(peak > 0.05, `${label} is audible`);
      assert.ok(peak <= 0.55, `${label} stays near its volume (peak ${peak.toFixed(3)})`);
      assert.equal(flips, 0, `${label} has no full-scale Nyquist oscillation`);
    }
  }
});

test("capping the low-pass coefficient leaves an already-stable document untouched", () => {
  // Resonance 0.5 is damping 1, where the cap sits far above the rate/6.5
  // ceiling and must be a no-op. The fingerprint was taken from the render
  // BEFORE the cap existed, so this is a bit-for-bit comparison with the
  // old arithmetic rather than with itself.
  const definition = normalizeSfx({ wave: "saw", frequency: 440, sustain: 0.02, decay: 0.02, lowPassCutoff: 7000, resonance: 0.5, volume: 0.5 });
  const samples = renderSfx(definition, { sampleRate: 22050 });
  let hash = 0;
  for (const sample of samples) hash = (hash * 31 + Math.round(sample * 1e6)) % 1000000007;
  assert.equal(samples.length, 882);
  assert.equal(hash, -803913982);
  assert.equal(samples[100], 0.49395009875297546);
  assert.equal(samples[777], 0.0007731334771960974);
});

test("randomSfx and mutateSfx are pure functions of their seed", () => {
  assert.deepEqual(randomSfx(9), randomSfx(9));
  assert.notDeepEqual(randomSfx(9), randomSfx(10));
  const coin = createSfxPreset("Coin");
  assert.deepEqual(mutateSfx(coin, 3), mutateSfx(coin, 3));
  assert.notDeepEqual(mutateSfx(coin, 3), mutateSfx(coin, 4));
  // Mutation returns a valid document and leaves the original alone.
  assert.deepEqual(coin, createSfxPreset("Coin"));
  assert.deepEqual(mutateSfx(coin, 3), normalizeSfx(mutateSfx(coin, 3)));
});

test("the WAV container says what it holds", () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = samplesToWav(samples, 22050);
  const view = new DataView(wav);
  const tag = (offset) => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
  assert.equal(wav.byteLength, 44 + samples.length * 2);
  assert.equal(tag(0), "RIFF");
  assert.equal(tag(8), "WAVE");
  assert.equal(view.getUint32(4, true), 36 + samples.length * 2);
  assert.equal(view.getUint16(22, true), 1, "mono");
  assert.equal(view.getUint32(24, true), 22050, "sample rate");
  assert.equal(view.getUint16(34, true), 16, "bit depth");
  assert.equal(view.getUint32(40, true), samples.length * 2, "data size");
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(50, true), 32767, "full scale");
  assert.equal(view.getInt16(52, true), -32767);
  const viaDefinition = sfxToWav(createSfxPreset("Blip"));
  assert.equal(String.fromCharCode(new DataView(viaDefinition).getUint8(0)), "R");
});

// --- the player, over a fake context ---------------------------------------

class FakeGainNode {
  constructor() { this.gain = { value: 0 }; this.connections = []; }
  connect(node) { this.connections.push(node); }
}
class FakeSourceNode {
  constructor() { this.buffer = null; this.started = false; this.connections = []; }
  connect(node) { this.connections.push(node); }
  start() { this.started = true; }
}
class FakeAudioContext {
  static created = [];
  constructor() {
    this.sampleRate = 44100;
    this.state = "running";
    this.destination = { name: "speakers" };
    this.sources = [];
    FakeAudioContext.created.push(this);
  }
  createGain() { return new FakeGainNode(); }
  createBuffer(channels, length) {
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
  createBufferSource() { const source = new FakeSourceNode(); this.sources.push(source); return source; }
  resume() { this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
}

test("the player renders, plays, and caches", () => {
  FakeAudioContext.created = [];
  const player = createSfxPlayer({ AudioContextClass: FakeAudioContext });
  assert.equal(player.supported, true);
  const coin = createSfxPreset("Coin");
  assert.equal(player.play(coin), true);
  const context = FakeAudioContext.created[0];
  assert.equal(context.sources.length, 1);
  assert.equal(context.sources[0].started, true);
  assert.ok(context.sources[0].buffer.length > 0);
  // Same document, same cached render — the exact same array instance.
  assert.equal(player.render(coin, 44100), player.render(coin, 44100));
  player.destroy();
});

test("a disabled player plays nothing and creates no context", () => {
  FakeAudioContext.created = [];
  const player = createSfxPlayer({ AudioContextClass: FakeAudioContext, enabled: false });
  assert.equal(player.play(createSfxPreset("Blip")), false);
  assert.equal(FakeAudioContext.created.length, 0);
  const unsupported = createSfxPlayer({ AudioContextClass: undefined });
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.play(createSfxPreset("Blip")), false);
});

// --- the field table -------------------------------------------------------
//
// These are the checks that would have caught the drift. Both sound designers
// wrote out their own copy of the presentation half of this schema, and by the
// time anyone compared them three of twenty-five had diverged. Nothing could
// notice, because nothing compared them. Now there is one table, and these
// assert it stays whole.

test("every numeric parameter has a field, and every field a parameter", () => {
  const fieldKeys = new Set(SFX_FIELD_LIST.filter((field) => field.type === "range").map((field) => field.key));
  const rangeKeys = new Set(Object.keys(SFX_RANGES));

  // `seed` is real but deliberately not a slider: randomize sets it, nobody
  // drags it. Every other range must be reachable.
  rangeKeys.delete("seed");

  const missingField = [...rangeKeys].filter((key) => !fieldKeys.has(key));
  assert.deepEqual(missingField, [], "a parameter with no control is unreachable in every designer");

  const missingRange = [...fieldKeys].filter((key) => !rangeKeys.has(key));
  assert.deepEqual(missingRange, [], "a control with no range has no min or max to render");
});

test("no key appears twice across the groups", () => {
  const seen = new Set();
  const duplicates = [];
  for (const field of SFX_FIELD_LIST) {
    if (seen.has(field.key)) duplicates.push(field.key);
    seen.add(field.key);
  }
  assert.deepEqual(duplicates, []);
});

test("every field is renderable without consulting anything else", () => {
  for (const field of SFX_FIELD_LIST) {
    assert.ok(field.label, `${field.key} needs a label`);
    assert.ok(field.type === "range" || field.type === "enum", `${field.key} has an unknown type`);
    if (field.type === "enum") {
      assert.ok(Array.isArray(field.options) && field.options.length, `${field.key} needs options`);
      continue;
    }
    assert.ok(Number.isFinite(field.step) && field.step > 0, `${field.key} needs a positive step`);
    assert.ok(Number.isInteger(field.decimals) && field.decimals >= 0, `${field.key} needs decimals`);
  }
});

test("a step divides its range into a sane number of positions", () => {
  // Deliberately loose at the top. The first draft of this asserted a
  // thousand positions and immediately failed on `frequency`, which is 20-4000
  // Hz by single hertz -- and that is what BOTH designers chose, because the
  // primary pitch control is the one place you dial an exact number. So the
  // ceiling only catches a missing decimal point, not a fine step; what the
  // floor catches is a control too coarse to shape at all.
  for (const field of SFX_FIELD_LIST) {
    if (field.type !== "range") continue;
    const [min, max] = SFX_RANGES[field.key];
    const positions = (max - min) / field.step;
    assert.ok(positions >= 4, `${field.key}: ${positions} positions is too coarse to shape`);
    assert.ok(positions <= 5000, `${field.key}: ${positions} positions looks like a lost decimal point`);
  }
});

test("decimals show the step rather than hiding it", () => {
  // Rendering a .005 step to 0 decimals makes a slider look broken: it moves
  // and the readout does not change.
  for (const field of SFX_FIELD_LIST) {
    if (field.type !== "range") continue;
    const needed = field.step < 0.01 ? 3 : field.step < 1 ? 2 : 0;
    assert.equal(field.decimals, needed, `${field.key}: ${field.step} needs ${needed} decimals`);
  }
});

test("a wave condition names waveforms that exist", () => {
  for (const field of SFX_FIELD_LIST) {
    if (!field.waves) continue;
    for (const wave of field.waves) {
      assert.ok(SFX_WAVES.includes(wave), `${field.key} is gated on unknown wave "${wave}"`);
    }
  }
});

test("sfxFieldApplies gates duty on square and the LFSR mode on noise", () => {
  const duty = SFX_FIELD_LIST.find((field) => field.key === "duty");
  const noiseMode = SFX_FIELD_LIST.find((field) => field.key === "noiseMode");
  const volume = SFX_FIELD_LIST.find((field) => field.key === "volume");

  assert.equal(sfxFieldApplies(duty, "square"), true);
  assert.equal(sfxFieldApplies(duty, "noise"), false);
  assert.equal(sfxFieldApplies(noiseMode, "noise"), true);
  assert.equal(sfxFieldApplies(noiseMode, "triangle"), false);
  // No condition means always, for every wave the instrument has.
  for (const wave of SFX_WAVES) assert.equal(sfxFieldApplies(volume, wave), true);
});

test("a default sound carries a value for every field", () => {
  const sound = createDefaultSfx();
  for (const field of SFX_FIELD_LIST) {
    assert.notEqual(sound[field.key], undefined, `${field.key} is unset on a default sound`);
  }
});
