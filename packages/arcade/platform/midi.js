// MIDI input: a hardware keyboard, as note events.
//
// The Web MIDI API hands over raw bytes from ports that come and go, behind
// a permission prompt, in the browsers that have it at all. This is the part
// every consumer would otherwise write: ask once, listen on every input,
// keep listening to the ones plugged in later, and say WHY when there is
// nothing to listen to — "this browser has no MIDI", "you said no", and
// "nothing is plugged in" are three different sentences to show a person,
// and Music Trainer, where this came from, found out by shipping the
// version that showed none of them.
//
// Input only. Notes arrive as { type, pitch, velocity, channel }; a game
// maps them to its own actions out at the edge, the way it maps keys.

import { createReporter } from "../core/report.js";

/**
 * One MIDI message as a note event, or null for anything that is not one.
 * Note-on with velocity 0 is a note-off: it is how most keyboards send one.
 *
 * @param {ArrayLike<number> | null | undefined} data
 * @returns {{type: "on" | "off", pitch: number, velocity: number, channel: number} | null}
 */
export function readMidiNote(data) {
  if (!data || data.length < 3) return null;
  const kind = data[0] & 0xf0;
  if (kind !== 0x90 && kind !== 0x80) return null;
  const velocity = data[2] & 0x7f;
  const on = kind === 0x90 && velocity > 0;
  return { type: on ? "on" : "off", pitch: data[1] & 0x7f, velocity: on ? velocity / 127 : 0, channel: data[0] & 0x0f };
}

/**
 * @typedef {"unsupported" | "permission-denied" | "no-device" | "failed"} MidiInputError
 * @typedef {{ok: boolean, devices: string[], error: MidiInputError | null}} MidiInputResult
 */

/**
 * @param {object} [options]
 * @param {(note: {type: "on" | "off", pitch: number, velocity: number, channel: number, device: string}) => void} [options.onNote]
 * @param {(devices: string[]) => void} [options.onDevices] The set of
 *        connected inputs changed: one was plugged in, or pulled out.
 * @param {() => Promise<any>} [options.requestAccess] Swappable so a test
 *        can run without a browser. Defaults to `navigator.requestMIDIAccess`.
 * @param {{event?: Function} | ((name: string, data?: unknown) => unknown)} [options.report]
 */
export function createMidiInput({
  onNote,
  onDevices,
  requestAccess = globalThis.navigator?.requestMIDIAccess
    ? () => globalThis.navigator.requestMIDIAccess()
    : undefined,
  report,
} = {}) {
  const reportEvent = createReporter(report);
  let access = null;
  let destroyed = false;

  const names = () => (access
    ? Array.from(access.inputs.values()).filter((input) => input.state !== "disconnected").map((input) => input.name || "MIDI device")
    : []);

  function listen(input) {
    input.onmidimessage = (message) => {
      if (destroyed) return;
      const note = readMidiNote(message.data);
      if (note) onNote?.({ ...note, device: input.name || "MIDI device" });
    };
  }

  return {
    /** Whether this browser has MIDI at all. */
    get supported() { return typeof requestAccess === "function"; },
    /** Names of the inputs connected now. Empty before `connect`. */
    get devices() { return names(); },
    get connected() { return names().length > 0; },

    /**
     * Ask for access and start listening. Call from a user gesture: the
     * browser shows a permission prompt the first time. Never rejects.
     * `no-device` still leaves the listener armed, so a keyboard plugged in
     * afterwards works and `onDevices` says so.
     *
     * @returns {Promise<MidiInputResult>}
     */
    async connect() {
      if (typeof requestAccess !== "function") return { ok: false, devices: [], error: "unsupported" };
      if (!access) {
        try {
          access = await requestAccess();
        } catch (error) {
          const denied = error?.name === "NotAllowedError" || error?.name === "SecurityError";
          reportEvent("midi.connect-failed", { reason: denied ? "permission-denied" : "failed" });
          return { ok: false, devices: [], error: denied ? "permission-denied" : "failed" };
        }
        if (destroyed) return { ok: false, devices: [], error: "failed" };
        access.onstatechange = (event) => {
          if (destroyed || event.port?.type !== "input") return;
          if (event.port.state === "connected") listen(event.port);
          onDevices?.(names());
        };
      }
      for (const input of access.inputs.values()) listen(input);
      const devices = names();
      return devices.length > 0 ? { ok: true, devices, error: null } : { ok: false, devices, error: "no-device" };
    },

    /** Stop listening, for good. The browser keeps the permission; make a new input to listen again. */
    destroy() {
      destroyed = true;
      if (!access) return;
      for (const input of access.inputs.values()) input.onmidimessage = null;
      access.onstatechange = null;
      access = null;
    },
  };
}
