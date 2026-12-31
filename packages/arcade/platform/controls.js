// The player's own controls: chosen on a screen, kept between visits.
//
// `createInput` can be rebound and can capture the next control pressed; that
// is the mechanism. This is everything a game then wrote for itself. Carnage
// and Burrow Brawl each did, for keys only: a table of actions, "press a
// key", a place to keep the answer. Neither could change what a pad button
// does, which is the one thing a handheld needs, because its buttons are not
// always where the standard layout says they are.
//
// Three parts, each usable without the next:
//
//   assignControl          the rule for giving a control to an action, as
//                          arithmetic on a bindings map
//   createBindings         that rule applied to an input, and the result kept
//   createControlsScreen   a table of buttons a player works by key, mouse
//                          or pad
//
// KEYS ARE KEPT ONCE, PAD CONTROLS PER PAD. A keyboard is a keyboard. A pad's
// button 2 is X on one controller and something else on a handheld's own, so
// what a player chose is kept under the pad's id and comes back when that pad
// does. Only the actions a player changed are kept: the rest follow the
// game's defaults, including defaults a later version of the game changes.
//
// GIVING A CONTROL TO ONE ACTION TAKES IT FROM ANY OTHER, and the other gets
// what was replaced, when there was something: choosing B for Jump while B is
// Fire and A is Jump leaves A on Fire. A swap, which is what a hand expects,
// and it means no choice can leave one button doing two things by accident.
// A game whose defaults share a control on purpose keeps that until the
// player gives the control to something else.

import { resolveStorage } from "../core/storage.js";

/** @typedef {import("./input.js").Control} Control */
/** @typedef {import("./input.js").ActionSpec} ActionSpec */
/** @typedef {"keys" | "pad"} ControlDevice */

const BINDINGS_VERSION = 1;

/** @param {Control} control @returns {ControlDevice} */
const controlDevice = (control) => ("key" in control ? "keys" : "pad");

/** @param {Control | undefined} a @param {Control | undefined} b */
function sameControl(a, b) {
  if (!a || !b) return false;
  if ("key" in a) return "key" in b && a.key === b.key;
  if ("button" in a) return "button" in b && a.button === b.button;
  return "axis" in b && a.axis.index === b.axis.index && a.axis.dir === b.axis.dir;
}

/**
 * One action's controls on one device, as a list a screen can show in slots:
 * its keys in order, or its pad buttons in order and then its stick.
 *
 * @param {ActionSpec | undefined} spec
 * @param {ControlDevice} device
 * @returns {Control[]}
 */
export function controlsOf(spec, device) {
  if (device === "keys") return (spec?.keys ?? []).map((key) => ({ key }));
  /** @type {Control[]} */
  const out = (spec?.pad?.buttons ?? []).map((button) => ({ button }));
  if (spec?.pad?.axis) out.push({ axis: { ...spec.pad.axis } });
  return out;
}

/** The list back as the half of an `ActionSpec` that `rebind` takes. */
function controlsToSpec(list, device) {
  if (device === "keys") return { keys: list.map((control) => control.key) };
  /** @type {NonNullable<ActionSpec["pad"]>} */
  const pad = { buttons: [] };
  for (const control of list) {
    if ("button" in control) pad.buttons.push(control.button);
    // An action reads one stick direction; the first listed is the one kept.
    else if (!pad.axis) pad.axis = { ...control.axis };
  }
  return { pad };
}

/**
 * Give `control` to `action`, in `slot` of that action's list for the
 * control's device, and work out what else has to change. Returns only the
 * actions that changed, each as what `input.rebind` takes; `bindings` is not
 * touched. An empty object means nothing changed.
 *
 * @param {Record<string, ActionSpec>} bindings As `input.bindings()` returns.
 * @param {string} action
 * @param {Control} control
 * @param {number} [slot] Which of the action's controls to replace. Past the
 *        end adds one.
 * @returns {Record<string, {keys?: string[], pad?: ActionSpec["pad"]}>}
 */
export function assignControl(bindings, action, control, slot = 0) {
  if (!bindings[action]) return {};
  const device = controlDevice(control);
  /** @type {Record<string, Control[]>} */
  const lists = {};
  for (const name of Object.keys(bindings)) lists[name] = controlsOf(bindings[name], device);
  const before = JSON.stringify(lists);

  let mine = lists[action];
  const index = Math.max(0, Math.min(Math.floor(slot) || 0, mine.length));
  const replaced = mine[index];
  const already = mine.findIndex((held) => sameControl(held, control));
  if (already === index) return {};
  if (already >= 0) {
    // Its own other slot had it: the two change places.
    if (replaced) mine[already] = replaced; else mine.splice(already, 1);
    mine[Math.min(index, mine.length)] = control;
  } else {
    mine[index] = control;
    for (const name of Object.keys(lists)) {
      if (name === action) continue;
      const theirs = lists[name];
      const at = theirs.findIndex((held) => sameControl(held, control));
      if (at < 0) continue;
      if (replaced && !theirs.some((held) => sameControl(held, replaced))) theirs[at] = replaced;
      else theirs.splice(at, 1);
    }
  }
  // One stick direction an action: a new one replaces the old.
  if ("axis" in control) mine = lists[action] = mine.filter((held) => !("axis" in held) || held === control);

  /** @type {Record<string, {keys?: string[], pad?: ActionSpec["pad"]}>} */
  const changed = {};
  const was = JSON.parse(before);
  for (const name of Object.keys(lists)) {
    if (JSON.stringify(lists[name]) !== JSON.stringify(was[name])) changed[name] = controlsToSpec(lists[name], device);
  }
  return changed;
}

// -- names for people ---------------------------------------------------------

const CONTROL_KEY_NAMES = {
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
  Escape: "Esc", NumpadEnter: "Num Enter",
  ShiftLeft: "Left Shift", ShiftRight: "Right Shift", ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl",
  AltLeft: "Left Alt", AltRight: "Right Alt", MetaLeft: "Left Meta", MetaRight: "Right Meta",
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", IntlBackslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num .",
  Insert: "Ins", Delete: "Del", PageUp: "PgUp", PageDown: "PgDn",
};

/** The standard layout's buttons, by index. */
const CONTROL_PAD_BUTTONS = [
  "A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Select", "Start", "L3", "R3",
  "D-pad ↑", "D-pad ↓", "D-pad ←", "D-pad →", "Home",
];
/** And its sticks: axis index to a name and the two ends. */
const CONTROL_PAD_AXES = [
  ["Left stick", "←", "→"], ["Left stick", "↑", "↓"], ["Right stick", "←", "→"], ["Right stick", "↑", "↓"],
];

/**
 * A control as people name it: `KeyW` is W, `ArrowUp` is ↑, button 0 is A.
 *
 * Pad names are the standard layout's, and are only true of a pad the
 * browser recognises. Pass `standard: false` for one it does not (see
 * `input.padStandard`) and a button is named by its number, which is at
 * least not wrong.
 *
 * @param {Control} control
 * @param {{standard?: boolean}} [options]
 */
export function controlLabel(control, { standard = true } = {}) {
  if ("key" in control) {
    const code = control.key;
    if (CONTROL_KEY_NAMES[code]) return CONTROL_KEY_NAMES[code];
    const match = /^(?:Key|Digit)(\w)$/.exec(code) ?? /^Numpad(\d)$/.exec(code);
    if (match) return code.startsWith("Numpad") ? `Num ${match[1]}` : match[1];
    return code;
  }
  if ("button" in control) {
    return (standard && CONTROL_PAD_BUTTONS[control.button]) || `Button ${control.button}`;
  }
  const { index, dir } = control.axis;
  const named = standard ? CONTROL_PAD_AXES[index] : undefined;
  if (named) return dir ? `${named[0]} ${dir < 0 ? named[1] : named[2]}` : named[0];
  return dir ? `Axis ${index} ${dir < 0 ? "-" : "+"}` : `Axis ${index}`;
}

// -- kept bindings ------------------------------------------------------------

const isList = (value, test) => Array.isArray(value) && value.length <= 16 && value.every(test);
const isKeyList = (value) => isList(value, (code) => typeof code === "string" && /^[A-Za-z][A-Za-z0-9]{0,24}$/.test(code));
const isPadIndex = (value) => Number.isInteger(value) && value >= 0 && value < 64;

/** A saved pad half made safe, or undefined when it is not one. */
function readSavedPad(value) {
  if (value === null || typeof value !== "object" || !isList(value.buttons ?? [], isPadIndex)) return undefined;
  /** @type {NonNullable<ActionSpec["pad"]>} */
  const pad = { buttons: [...(value.buttons ?? [])] };
  const axis = value.axis;
  if (axis && isPadIndex(axis.index)) {
    pad.axis = { index: axis.index };
    if (axis.dir === 1 || axis.dir === -1) pad.axis.dir = axis.dir;
  }
  return pad;
}

/**
 * A game's bindings, as its players left them.
 *
 * Make one beside the input and the saved choices are in force from that
 * moment; the screen below is how a player makes them, and a game with a
 * settings screen of its own calls `assign` and `reset` from it instead.
 *
 * @param {object} options
 * @param {ReturnType<typeof import("./input.js").createInput>} options.input
 * @param {string} [options.namespace] The storage key, `<namespace>.bindings`.
 *        Give each player's input its own: `"my-game.p1"`.
 * @param {import("../core/storage.js").StorageLike | null} [options.storage]
 *        Defaults to localStorage, memory when it is blocked or `null`.
 * @param {(control: Control, action: string) => string | null} [options.reserved]
 *        A sentence saying why this control cannot be chosen, or null when it
 *        can: F11 is full screen, Ctrl makes browser shortcuts.
 */
export function createBindings({ input, namespace = "game", storage, reserved = () => null }) {
  const { store } = resolveStorage(storage);
  const storageKey = `${namespace}.bindings`;
  const defaults = input.bindings();
  const names = Object.keys(defaults);
  const listeners = new Set();

  // What the player chose, and nothing else: keys by action, and pad controls
  // by pad id and then action.
  /** @type {{keys: Record<string, string[]>, pads: Record<string, Record<string, NonNullable<ActionSpec["pad"]>>>}} */
  const saved = { keys: {}, pads: Object.create(null) };

  function load() {
    let raw = null;
    try { raw = JSON.parse(store.getItem(storageKey) ?? "null"); } catch { raw = null; }
    if (raw === null || typeof raw !== "object" || raw.version !== BINDINGS_VERSION) return;
    for (const name of names) {
      if (isKeyList(raw.keys?.[name])) saved.keys[name] = [...raw.keys[name]];
    }
    for (const [id, pad] of Object.entries(raw.pads ?? {})) {
      if (pad === null || typeof pad !== "object") continue;
      for (const name of names) {
        const spec = readSavedPad(pad[name]);
        if (spec) (saved.pads[id] ??= {})[name] = spec;
      }
    }
  }

  function save() {
    try { store.setItem(storageKey, JSON.stringify({ version: BINDINGS_VERSION, ...saved })); } catch { /* a full or blocked store keeps the choice for this visit only */ }
  }

  /** Put the saved choices over the defaults, for the pad there is now. */
  function apply() {
    const pad = input.padId === null ? undefined : saved.pads[input.padId];
    for (const name of names) {
      input.rebind(name, {
        keys: saved.keys[name] ?? defaults[name].keys ?? [],
        pad: pad?.[name] ?? defaults[name].pad ?? null,
      });
    }
  }

  function changed() {
    for (const listener of [...listeners]) listener();
  }

  load();
  input.detectPad();
  apply();
  // A different pad has its own choices, or none and the defaults.
  const stopPadWatch = input.onPadChange(() => { apply(); changed(); });

  return {
    input,
    /** The action names, in the order the game listed them. */
    get actions() { return [...names]; },

    /** One action's controls on one device now, in slot order. */
    controls(action, device) { return controlsOf(input.bindings()[action], device); },

    /** The player has changed something: keys, or this pad's controls. */
    get customized() {
      return Object.keys(saved.keys).length > 0
        || (input.padId !== null && Object.keys(saved.pads[input.padId] ?? {}).length > 0);
    },

    /**
     * Give a control to an action, by the swap rule at the top of this file,
     * and keep it. A pad control needs a pad to belong to.
     *
     * @param {string} action
     * @param {Control} control
     * @param {number} [slot]
     * @returns {{ok: true} | {ok: false, reason: string}}
     */
    assign(action, control, slot = 0) {
      const device = controlDevice(control);
      if (!defaults[action]) return { ok: false, reason: "No such action." };
      if (device === "pad" && input.padId === null) return { ok: false, reason: "No controller is connected." };
      const refusal = reserved(control, action);
      if (refusal) return { ok: false, reason: refusal };
      const changes = assignControl(input.bindings(), action, control, slot);
      for (const [name, next] of Object.entries(changes)) {
        input.rebind(name, next);
        if (next.keys) saved.keys[name] = next.keys;
        else if (next.pad) (saved.pads[/** @type {string} */ (input.padId)] ??= {})[name] = next.pad;
      }
      if (Object.keys(changes).length > 0) {
        save();
        changed();
      }
      return { ok: true };
    },

    /** Back to the game's own keys, and its own controls for the pad there is now. */
    reset() {
      saved.keys = {};
      if (input.padId !== null) delete saved.pads[input.padId];
      apply();
      save();
      changed();
    },

    /** Hear when any binding changes, by a choice, a reset or a different pad. */
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    destroy() {
      stopPadWatch();
      listeners.clear();
    },
  };
}

// -- the screen ---------------------------------------------------------------

/**
 * The screen's own look, and all of it: layout, and colours a game overrides
 * by setting the custom properties on `.controls-screen` or any parent.
 */
export const CONTROLS_SCREEN_CSS = `
.controls-screen {
  --controls-ink: inherit;
  --controls-line: color-mix(in srgb, currentColor 22%, transparent);
  --controls-fill: color-mix(in srgb, currentColor 8%, transparent);
  --controls-accent: #f5b942;
  color: var(--controls-ink);
  display: grid;
  gap: 0.75rem;
}
.controls-screen__table { border-collapse: collapse; width: 100%; }
.controls-screen__table th { font-weight: 600; text-align: left; padding: 0.3rem 0.4rem; }
.controls-screen__table td { padding: 0.2rem 0.4rem; }
.controls-screen__table tbody tr { border-top: 1px solid var(--controls-line); }
.controls-screen__bind,
.controls-screen__reset {
  font: inherit;
  color: inherit;
  background: var(--controls-fill);
  border: 1px solid var(--controls-line);
  border-radius: 0.4rem;
  padding: 0.35rem 0.6rem;
  cursor: pointer;
}
.controls-screen__bind { min-width: 5.5rem; min-height: 2.25rem; }
.controls-screen__bind:disabled { cursor: default; opacity: 0.45; }
.controls-screen__bind:focus-visible,
.controls-screen__reset:focus-visible { outline: 2px solid var(--controls-accent); outline-offset: 2px; }
.controls-screen__bind[aria-pressed="true"] { border-color: var(--controls-accent); color: var(--controls-accent); }
.controls-screen__status { margin: 0; min-height: 1.4em; }
.controls-screen__foot { display: flex; justify-content: flex-end; }
`;

const CONTROLS_SCREEN_STYLE_ID = "arcade-controls-screen";
const CONTROLS_SCREEN_EMPTY = "—";

/**
 * A table of a game's actions, each with buttons for its keys and its pad
 * controls. Pressing one asks for the new control and takes the next thing
 * pressed; Esc, or waiting, leaves it as it was. Put `element` in whatever
 * the game's own screens are made of, call `open` when it is shown and
 * `close` when it is not.
 *
 * It is ordinary buttons, so `createPadNav` works it as it works any screen.
 * Give that `suspended: () => screen.capturing`, or the button being chosen
 * would also be a click.
 *
 * @param {object} options
 * @param {ReturnType<typeof createBindings>} options.bindings
 * @param {string[]} [options.actions] Which actions to list, in order. All by default.
 * @param {Record<string, string>} [options.labels] An action's name for people. Its own name by default.
 * @param {ControlDevice[]} [options.devices] Which columns. Both by default.
 * @param {number} [options.slots] Controls shown per action and device. 2.
 * @param {number} [options.timeoutMs] An unanswered "press a button" gives up after this. 6000.
 * @param {boolean} [options.styles] Add `CONTROLS_SCREEN_CSS` to the document once. True.
 * @param {Document} [options.document]
 * @param {() => number} [options.now] Milliseconds; `performance.now` by default.
 * @param {(callback: (timestamp: number) => void) => number} [options.requestFrame]
 * @param {(handle: number) => void} [options.cancelFrame]
 */
export function createControlsScreen({
  bindings,
  actions = bindings.actions,
  labels = {},
  devices = ["keys", "pad"],
  slots = 2,
  timeoutMs = 6000,
  styles = true,
  document: doc = globalThis.document,
  now = () => performance.now(),
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (handle) => cancelAnimationFrame(handle),
}) {
  const { input } = bindings;
  const make = (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  if (styles && doc.head && !doc.getElementById?.(CONTROLS_SCREEN_STYLE_ID)) {
    const style = make("style", "", CONTROLS_SCREEN_CSS);
    style.id = CONTROLS_SCREEN_STYLE_ID;
    doc.head.append(style);
  }

  const label = (action) => labels[action] ?? action;
  const deviceTitle = { keys: "Keyboard", pad: "Controller" };

  const element = make("div", "controls-screen");
  const table = make("table", "controls-screen__table");
  const headRow = make("tr");
  headRow.append(make("th", "", "Action"));
  for (const device of devices) {
    const th = make("th", "", deviceTitle[device]);
    th.colSpan = slots;
    headRow.append(th);
  }
  const head = make("thead");
  head.append(headRow);
  const body = make("tbody");
  table.append(head, body);

  /** @type {{action: string, device: ControlDevice, slot: number, button: any}[]} */
  const cells = [];
  for (const action of actions) {
    const row = make("tr");
    const name = make("th", "", label(action));
    name.scope = "row";
    row.append(name);
    for (const device of devices) {
      for (let slot = 0; slot < slots; slot += 1) {
        const button = make("button", "controls-screen__bind");
        button.type = "button";
        const cell = { action, device, slot, button };
        button.addEventListener("click", () => listenFor(cell));
        cells.push(cell);
        const td = make("td");
        td.append(button);
        row.append(td);
      }
    }
    body.append(row);
  }

  const status = make("p", "controls-screen__status");
  status.setAttribute("aria-live", "polite");
  const resetButton = make("button", "controls-screen__reset", "Reset to defaults");
  resetButton.type = "button";
  resetButton.addEventListener("click", () => {
    stopListening();
    bindings.reset();
    say("Controls are back to the defaults.");
  });
  const foot = make("div", "controls-screen__foot");
  foot.append(resetButton);
  element.append(table, status, foot);

  /** @type {{cell: (typeof cells)[number], capture: {poll(): void, cancel(): void}, until: number} | null} */
  let listening = null;
  let frame = 0;
  let opened = false;

  function say(text) {
    status.textContent = text;
  }

  /** Every button's text and state, from the bindings as they stand. */
  function render() {
    const padThere = input.padId !== null;
    // With no pad to ask, the game's defaults are shown as the standard layout they were written for.
    const standard = !padThere || input.padStandard;
    for (const cell of cells) {
      const held = bindings.controls(cell.action, cell.device);
      const control = held[cell.slot];
      const isListening = listening?.cell === cell;
      const what = cell.device === "keys" ? "key" : "button";
      cell.button.textContent = isListening ? `Press a ${what}…` : control ? controlLabel(control, { standard }) : CONTROLS_SCREEN_EMPTY;
      cell.button.setAttribute("aria-pressed", String(isListening));
      cell.button.setAttribute("aria-label", `${label(cell.action)}, ${deviceTitle[cell.device].toLowerCase()} ${cell.slot + 1}: ${control ? controlLabel(control, { standard }) : "not set"}`);
      // A slot is offered once the one before it is filled, and a pad's only with a pad.
      cell.button.disabled = !isListening && (cell.slot > held.length || (cell.device === "pad" && !padThere));
    }
    resetButton.disabled = !bindings.customized;
  }

  function stopListening() {
    if (!listening) return;
    listening.capture.cancel();
    listening = null;
    render();
  }

  function listenFor(cell) {
    stopListening();
    const pad = cell.device === "pad";
    // Keys are always heard: on the keyboard's column a key is the answer,
    // and on the pad's any key is "never mind".
    const capture = input.capture((control) => {
      listening = null;
      if (controlDevice(control) !== cell.device || ("key" in control && control.key === "Escape")) {
        say("Left as it was.");
      } else {
        const result = bindings.assign(cell.action, control, cell.slot);
        say("reason" in result ? result.reason : `${label(cell.action)} is ${controlLabel(control, { standard: input.padStandard })}.`);
      }
      render();
    }, { keys: true, pad });
    listening = { cell, capture, until: now() + timeoutMs };
    say(pad
      ? `Press the button, or push the stick, for ${label(cell.action)}. Wait to cancel.`
      : `Press the key for ${label(cell.action)}. Esc cancels.`);
    render();
  }

  /** One frame's work: answer a capture, or look for a pad. */
  function step() {
    if (listening) {
      listening.capture.poll();
      if (listening && now() >= listening.until) {
        stopListening();
        say("Left as it was.");
      }
    } else {
      // The game may not be polling while a menu is up, and a pad is often
      // reported only at its first press: look, so its column wakes up.
      const had = input.padId !== null;
      input.detectPad();
      if (!had && input.padId !== null) say("");
    }
  }

  function tick() {
    frame = 0;
    if (!opened) return;
    step();
    frame = requestFrame(tick);
  }

  const stopWatching = bindings.onChange(render);
  render();

  return {
    element,
    /** Waiting for a control. Pass to `createPadNav` as `suspended`. */
    get capturing() { return listening !== null; },

    /** The screen is showing: watch for a pad and answer its buttons. */
    open() {
      if (opened) return;
      opened = true;
      say(input.padId === null && devices.includes("pad") ? "Press any button on a controller to set its controls." : "");
      render();
      frame = requestFrame(tick);
    },

    /** The screen is hidden: give up any capture and stop watching. */
    close() {
      opened = false;
      stopListening();
      if (frame) cancelFrame(frame);
      frame = 0;
    },

    /** One frame's work by hand, for a test or a game not using `open`'s own loop. */
    update: step,

    destroy() {
      this.close();
      stopWatching();
      element.remove?.();
    },
  };
}
