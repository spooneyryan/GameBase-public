// MIDI input over a fake MIDIAccess: the note parser, the reasons a connect
// can fail, and inputs that arrive and leave after the first look.

import test from "node:test";
import assert from "node:assert/strict";
import { createMidiInput, readMidiNote } from "../platform/midi.js";

test("readMidiNote: note-on, note-off, and note-on at velocity zero", () => {
  assert.deepEqual(readMidiNote([0x90, 60, 127]), { type: "on", pitch: 60, velocity: 1, channel: 0 });
  assert.deepEqual(readMidiNote([0x83, 61, 40]), { type: "off", pitch: 61, velocity: 0, channel: 3 });
  assert.deepEqual(readMidiNote([0x99, 36, 0]), { type: "off", pitch: 36, velocity: 0, channel: 9 });
  assert.equal(readMidiNote([0xb0, 64, 127]), null, "a pedal is not a note");
  assert.equal(readMidiNote([0xf8]), null, "nor is the clock");
  assert.equal(readMidiNote(null), null);
});

function fakeAccess(...names) {
  const inputs = new Map(names.map((name, index) => [String(index), { name, type: "input", state: "connected", onmidimessage: null }]));
  return { inputs, onstatechange: null };
}

test("connect listens on every input and reports their names", async () => {
  const access = fakeAccess("Keystation", "Launchkey");
  const notes = [];
  const midi = createMidiInput({ onNote: (note) => notes.push(note), requestAccess: () => Promise.resolve(access) });
  assert.equal(midi.supported, true);
  assert.deepEqual(midi.devices, []);
  const result = await midi.connect();
  assert.deepEqual(result, { ok: true, devices: ["Keystation", "Launchkey"], error: null });
  assert.equal(midi.connected, true);

  access.inputs.get("1").onmidimessage({ data: [0x90, 64, 64] });
  access.inputs.get("0").onmidimessage({ data: [0xb0, 1, 2] });
  assert.equal(notes.length, 1);
  assert.equal(notes[0].device, "Launchkey");
  assert.equal(notes[0].pitch, 64);
});

test("each way of having no keyboard has its own reason", async () => {
  assert.deepEqual(await createMidiInput({ requestAccess: undefined }).connect(), { ok: false, devices: [], error: "unsupported" });
  const denied = Object.assign(new Error("no"), { name: "NotAllowedError" });
  assert.equal((await createMidiInput({ requestAccess: () => Promise.reject(denied) }).connect()).error, "permission-denied");
  assert.equal((await createMidiInput({ requestAccess: () => Promise.reject(new Error("boom")) }).connect()).error, "failed");
  assert.equal((await createMidiInput({ requestAccess: () => Promise.resolve(fakeAccess()) }).connect()).error, "no-device");
});

test("a keyboard plugged in after 'no device' is heard, and one pulled out is reported", async () => {
  const access = fakeAccess();
  const notes = [];
  const seen = [];
  const midi = createMidiInput({
    onNote: (note) => notes.push(note),
    onDevices: (devices) => seen.push(devices),
    requestAccess: () => Promise.resolve(access),
  });
  assert.equal((await midi.connect()).error, "no-device");

  const late = { name: "Late Keys", type: "input", state: "connected", onmidimessage: null };
  access.inputs.set("9", late);
  access.onstatechange({ port: late });
  assert.deepEqual(seen.at(-1), ["Late Keys"]);
  late.onmidimessage({ data: [0x90, 72, 90] });
  assert.equal(notes.length, 1);

  late.state = "disconnected";
  access.onstatechange({ port: late });
  assert.deepEqual(seen.at(-1), []);
  access.onstatechange({ port: { type: "output", state: "connected" } });
  assert.equal(seen.length, 2, "outputs are none of its business");
});

test("destroy stops listening", async () => {
  const access = fakeAccess("Keys");
  const notes = [];
  const midi = createMidiInput({ onNote: (note) => notes.push(note), requestAccess: () => Promise.resolve(access) });
  await midi.connect();
  const handler = access.inputs.get("0").onmidimessage;
  midi.destroy();
  assert.equal(access.inputs.get("0").onmidimessage, null);
  handler({ data: [0x90, 60, 100] });
  assert.equal(notes.length, 0);
});
