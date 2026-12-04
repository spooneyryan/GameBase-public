import assert from "node:assert/strict";
import test from "node:test";

import { createKeymap } from "../editor/keymap.js";
import {
  SHELL_DISPLAY_FIELDS,
  SHELL_DOCUMENT_SHORTCUTS,
  SHELL_FILTER_CHOICES,
  SHELL_KEY_GROUPS,
  SHELL_RAIL_LIMITS,
  SHELL_SHARED_FIELDS,
  SHELL_SHARED_NAMESPACE,
  SHELL_HOME_COOKIE,
  chordLabel,
  defineShellSettings,
  describeShortcuts,
  keyName,
  keymapConflicts,
  readShellHome,
  shellBindings,
  shellPresenterOptions,
  shellSettingsFields,
} from "../editor/shell.js";
import { fakeStorage, keyEvent } from "./helpers.mjs";

// -- the key table --

/** Every action, each recording its calls; the mode is a variable. */
function allActions(mode = "edit") {
  const calls = [];
  const state = { mode };
  const note = (name) => (...args) => calls.push([name, ...args]);
  const actions = { mode: () => state.mode };
  for (const name of [
    "save", "duplicateDocument", "open", "undo", "redo", "deleteSelected", "duplicateSelected", "copy", "paste",
    "selectTool", "deselect", "resetView", "toggleGrid", "fullscreen", "test", "present", "leave", "togglePause",
    "stepOnce", "stepBack", "restart", "toggleRates", "toggleSound", "toggleHelp",
  ]) actions[name] = note(name);
  actions.rotate = note("rotate");
  actions.nudge = note("nudge");
  actions.zoom = note("zoom");
  return { actions, calls, state };
}

const press = (keymap, code, extra = {}) => keymap.handle(keyEvent(code, extra));

test("the standard chords run the standard actions, and only while they apply", () => {
  const { actions, calls, state } = allActions("edit");
  const keymap = createKeymap(shellBindings(actions));

  assert.ok(press(keymap, "KeyS", { ctrlKey: true }));
  assert.ok(press(keymap, "KeyS", { ctrlKey: true, shiftKey: true }));
  assert.ok(press(keymap, "KeyO", { metaKey: true }), "Ctrl means Cmd too");
  assert.ok(press(keymap, "KeyZ", { ctrlKey: true }));
  assert.ok(press(keymap, "KeyZ", { ctrlKey: true, shiftKey: true }));
  assert.ok(press(keymap, "KeyY", { ctrlKey: true }));
  assert.ok(press(keymap, "Delete"));
  assert.ok(press(keymap, "Backspace"));
  assert.ok(press(keymap, "KeyD"));
  assert.ok(press(keymap, "KeyC", { ctrlKey: true }));
  assert.ok(press(keymap, "KeyV", { ctrlKey: true }));
  assert.ok(press(keymap, "KeyV"));
  assert.ok(press(keymap, "Escape"));
  assert.ok(press(keymap, "Equal"));
  assert.ok(press(keymap, "Minus"));
  assert.ok(press(keymap, "Digit0"));
  assert.ok(press(keymap, "KeyG"));
  assert.ok(press(keymap, "KeyF"));
  assert.ok(press(keymap, "KeyT"));
  assert.ok(press(keymap, "KeyT", { shiftKey: true }));
  assert.ok(press(keymap, "F8"));
  assert.ok(press(keymap, "KeyM"));
  assert.ok(press(keymap, "Slash", { shiftKey: true }), "? is Shift and slash");
  assert.ok(press(keymap, "F1"));
  assert.deepEqual(calls.map(([name]) => name), [
    "save", "duplicateDocument", "open", "undo", "redo", "redo", "deleteSelected", "deleteSelected", "duplicateSelected",
    "copy", "paste", "selectTool", "deselect", "zoom", "zoom", "resetView", "toggleGrid", "fullscreen", "test", "present",
    "toggleRates", "toggleSound", "toggleHelp", "toggleHelp",
  ]);

  // The playing half stays quiet while editing, and the editing half while playing.
  calls.length = 0;
  assert.equal(press(keymap, "KeyP"), false);
  assert.equal(press(keymap, "Period"), false);
  assert.equal(press(keymap, "Enter"), false);
  state.mode = "play";
  assert.equal(press(keymap, "KeyT"), false, "no test while testing");
  assert.equal(press(keymap, "KeyD"), false);
  assert.equal(press(keymap, "KeyZ", { ctrlKey: true }), false, "no undo under a race");
  assert.ok(press(keymap, "Escape"));
  assert.ok(press(keymap, "KeyP"));
  assert.ok(press(keymap, "Period"));
  assert.ok(press(keymap, "Comma"));
  assert.ok(press(keymap, "Enter"));
  assert.ok(press(keymap, "KeyF"), "full screen works in every mode");
  assert.ok(press(keymap, "F8"));
  assert.ok(press(keymap, "KeyM"));
  assert.deepEqual(calls.map(([name]) => name), ["leave", "togglePause", "stepOnce", "stepBack", "restart", "fullscreen", "toggleRates", "toggleSound"]);
});

test("Enter is passive, the document chords fire inside text fields, and the rest do not", () => {
  const { actions, calls, state } = allActions("play");
  const keymap = createKeymap(shellBindings(actions));
  const enter = keyEvent("Enter");
  keymap.handle(enter);
  assert.equal(enter.defaultPrevented, false, "whatever else listens for Enter keeps hearing it");
  const escape = keyEvent("Escape");
  keymap.handle(escape);
  assert.equal(escape.defaultPrevented, true);

  state.mode = "edit";
  calls.length = 0;
  const field = { tagName: "INPUT" };
  assert.ok(press(keymap, "KeyS", { ctrlKey: true, target: field }));
  assert.equal(press(keymap, "KeyD", { target: field }), false, "typing a D is typing");
  assert.equal(press(keymap, "Delete", { target: field }), false);
  assert.deepEqual(calls.map(([name]) => name), ["save"]);
});

test("Q and E turn, the arrows nudge, Shift chooses the other step, and the steps are the set's", () => {
  const { actions, calls } = allActions("edit");
  const keymap = createKeymap(shellBindings(actions, { nudge: [2, 10], rotate: [45, 5] }));
  press(keymap, "KeyQ");
  press(keymap, "KeyE");
  press(keymap, "KeyE", { shiftKey: true });
  press(keymap, "ArrowLeft");
  press(keymap, "ArrowDown", { shiftKey: true });
  press(keymap, "ArrowUp");
  press(keymap, "ArrowRight", { shiftKey: true });
  assert.deepEqual(calls, [
    ["rotate", -45], ["rotate", 45], ["rotate", 5],
    ["nudge", -2, 0], ["nudge", 0, 10], ["nudge", 0, -2], ["nudge", 10, 0],
  ]);
  // Holding an arrow keeps nudging; holding D duplicates once.
  calls.length = 0;
  assert.ok(press(keymap, "ArrowLeft", { repeat: true }));
  assert.equal(press(keymap, "KeyD", { repeat: true }), false);
  assert.ok(press(keymap, "KeyZ", { ctrlKey: true, repeat: true }), "holding Ctrl+Z walks back");
});

test("a set binds only what it has, and the table is empty for a set with nothing but a mode", () => {
  assert.deepEqual(shellBindings({ mode: () => "edit" }), []);
  const some = shellBindings({ mode: () => "edit", test: () => {}, toggleHelp: () => {} });
  assert.deepEqual(some.map((binding) => binding.description).filter(Boolean), ["Test: play what you are making", "This sheet"]);
  assert.throws(() => shellBindings({}), /mode/);
});

test("every listed chord has a label, a description and a standard group, in the sheet's order", () => {
  const { actions } = allActions();
  const bindings = shellBindings(actions);
  const listed = bindings.filter((binding) => binding.label);
  assert.ok(listed.length >= 24, `${listed.length} chords are listed`);
  for (const binding of listed) {
    assert.ok(binding.description, `${binding.label} says what it does`);
    assert.ok(SHELL_KEY_GROUPS.includes(binding.group), `${binding.label} sits under a standard heading, not "${binding.group}"`);
  }
  // Groups come in order, with no returning to one already left.
  const order = bindings.map((binding) => SHELL_KEY_GROUPS.indexOf(binding.group));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // Chords the survey found the sets disagreeing on, fixed here.
  const chord = (label) => listed.find((binding) => binding.label === label);
  assert.equal(chord("D").description, "Duplicate what is selected", "D duplicates, in every set");
  assert.equal(chord("F").description, "Full screen");
  assert.equal(chord("0").description, "Fit the whole thing on screen");
  assert.equal(chord("M").description, "Sound on or off");
});

test("describe() carries the group, and describeShortcuts turns it into the sheet", () => {
  const { actions } = allActions();
  const keymap = createKeymap([
    ...shellBindings(actions),
    { code: "KeyB", label: "B", description: "Brush", group: "Tools", run() {} },
    { code: "KeyN", label: "N", description: "Add nodes", run() {} },
  ]);
  const rows = keymap.describe();
  assert.equal(rows[0].group, "Document");
  const sheet = describeShortcuts(rows, { prepend: SHELL_DOCUMENT_SHORTCUTS });
  assert.deepEqual(sheet.map((group) => group.title), ["Document", "Editing", "View", "Playing", "App", "Tools", "More"]);
  const document = sheet[0].rows;
  assert.equal(document.length, 3, "the bar's chords are listed once, though the set bound them too");
  assert.deepEqual(document[0], { label: "Ctrl+S", description: "Save" });
  const app = sheet.find((group) => group.title === "App").rows;
  assert.equal(app.filter((row) => row.label === "? or F1").length, 1, "the ? binding is listed once though bound twice");
  assert.ok(!sheet.flatMap((group) => group.rows).some((row) => !row.label), "unlabelled halves are not rows");
  assert.deepEqual(sheet.at(-1).rows, [{ label: "N", description: "Add nodes" }], "a set's ungrouped key lands under More");
});

test("chordLabel and keyName spell a chord the way the sheet does", () => {
  assert.equal(chordLabel({ code: "KeyS", ctrl: true, shift: true }), "Ctrl+Shift+S");
  assert.equal(chordLabel({ code: ["KeyQ", "KeyE"] }), "Q / E");
  assert.equal(chordLabel({ code: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"], shift: true }), "Shift+Arrows");
  assert.equal(chordLabel({ code: "Digit0" }), "0");
  assert.equal(chordLabel({ code: "Escape" }), "Esc");
  assert.equal(chordLabel({ code: "F8", alt: true }), "Alt+F8");
  assert.equal(keyName("Period"), ".");
  assert.equal(keyName("Numpad7"), "Num 7");
  assert.equal(keyName("Unknown"), "Unknown");
});

test("keymapConflicts finds a set's letter shadowing a standard one, and lets gated pairs be", () => {
  const { actions } = allActions();
  const standard = shellBindings(actions);
  assert.deepEqual(keymapConflicts(standard), [], "the standard table agrees with itself");
  const editing = () => true;
  const withOwn = [
    ...standard,
    { code: "KeyF", label: "F", description: "Frame the track", when: editing, run() {} },
    { code: "KeyN", label: "N", description: "Add nodes", when: editing, run() {} },
  ];
  const conflicts = keymapConflicts(withOwn);
  assert.deepEqual(conflicts, [{ chord: "KeyF", labels: ["F", "F"] }]);
  // Esc is bound twice in the standard, gated both ways: not a conflict.
  assert.ok(!conflicts.some((conflict) => conflict.chord === "Escape"));
  // Two unguarded bindings on one chord are the plainest conflict of all.
  assert.deepEqual(keymapConflicts([
    { code: "KeyM", label: "M", run() {} },
    { code: "KeyM", description: "Mute", run() {} },
  ]), [{ chord: "KeyM", labels: ["M", "Mute"] }]);
});

// -- the preferences --

test("the shell settings carry the standard fields with the presenter's defaults, and clamp", () => {
  const settings = defineShellSettings({ storage: fakeStorage() });
  assert.deepEqual(settings.all(), {
    textScale: 1, pixelFilter: "none", lineBrightness: 0.72, bandRows: 1, gridThickness: 1, crtAmount: 1, crtGlow: 1, crtNoise: 0.25,
    soundOn: true, showRates: false, sectionMode: "multiple", paletteWidth: 200, inspectorWidth: 260,
  });
  assert.equal(settings.storageKey, "gamebase.shell.settings", "one namespace every set may share");
  settings.set("textScale", 9);
  assert.equal(settings.get("textScale"), 2, "text never grows past double");
  settings.set("textScale", 1.3);
  assert.equal(settings.get("textScale"), 1.25, "and sits on the offered steps");
  settings.set("pixelFilter", "vhs");
  assert.equal(settings.get("pixelFilter"), "none");
  settings.set("paletteWidth", 5);
  assert.equal(settings.get("paletteWidth"), SHELL_RAIL_LIMITS.palette.min, "a rail cannot vanish");
  assert.equal(SHELL_FILTER_CHOICES.map((choice) => choice.value).join(), "none,display-scanlines,lcd-grid,crt");
  for (const field of SHELL_DISPLAY_FIELDS) assert.ok(field.key in shellSettingsFields(), `${field.key} is a setting`);
});

test("a set's own fields sit beside the standard ones, under a namespace of its own, within its own rail limits", () => {
  const settings = defineShellSettings({
    namespace: "racer",
    storage: fakeStorage(),
    fields: { players: { type: "integer", default: 1, min: 1, max: 4 } },
    rails: { palette: { min: 120, max: 300, default: 176 }, inspector: { min: 260, max: 340, default: 300 } },
  });
  assert.equal(settings.storageKey, "racer.settings");
  assert.equal(settings.get("players"), 1);
  assert.equal(settings.get("paletteWidth"), 176);
  settings.set("inspectorWidth", 999);
  assert.equal(settings.get("inspectorWidth"), 340);
  assert.throws(() => defineShellSettings({ storage: fakeStorage(), fields: { soundOn: { type: "boolean", default: false } } }), /already define "soundOn"/);
});

test("shared: two sets on one origin agree on the person's half and keep their own rails", () => {
  const storage = fakeStorage();
  const racer = defineShellSettings({ namespace: "racer", shared: true, storage, fields: { players: { type: "integer", default: 1, min: 1, max: 4 } }, rails: { palette: { min: 150, max: 320, default: 176 }, inspector: { min: 260, max: 460, default: 320 } } });
  racer.patch({ textScale: 1.5, pixelFilter: "crt", paletteWidth: 300, players: 3 });
  const platformer = defineShellSettings({ namespace: "platformer", shared: true, storage });
  assert.equal(platformer.get("textScale"), 1.5, "the text size followed");
  assert.equal(platformer.get("pixelFilter"), "crt", "and the played picture's filter");
  assert.equal(platformer.get("paletteWidth"), SHELL_RAIL_LIMITS.palette.default, "the rails did not");
  assert.equal(racer.get("paletteWidth"), 300);
  assert.equal(racer.get("players"), 3);
  assert.deepEqual(Object.keys(racer.all()), [...Object.keys(shellSettingsFields()), "players"], "one store, in schema order");
  assert.equal(racer.storageKey, "racer.settings");
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem(`${SHELL_SHARED_NAMESPACE}.settings`)).values), [...SHELL_SHARED_FIELDS]);
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem("racer.settings")).values), ["paletteWidth", "inspectorWidth", "players"]);
});

test("shared: the first set brings the person's old choices, read through its migration, and later sets do not overwrite them", () => {
  const storage = fakeStorage();
  storage.setItem("pinball.settings", JSON.stringify({ v: 1, values: { textSize: 1.75, soundOn: false, paletteWidth: 240 } }));
  storage.setItem("starline.settings", JSON.stringify({ v: 1, values: { textScale: 1.25, soundOn: true } }));
  const migrate = (values) => ({ ...values, textScale: values.textSize });
  const pinball = defineShellSettings({ namespace: "pinball", version: 2, shared: true, storage, migrate });
  assert.equal(pinball.get("textScale"), 1.75, "the renamed field arrived through the migration");
  assert.equal(pinball.get("soundOn"), false);
  assert.equal(pinball.get("paletteWidth"), 240, "its own half migrated as before");
  const starline = defineShellSettings({ namespace: "starline", shared: true, storage });
  assert.equal(starline.get("textScale"), 1.75, "the shared half already existed, so Starline's leftover did not win");
});

test("shared: a change in either half reaches a whole-store listener once, and per-name listeners still work", () => {
  const settings = defineShellSettings({ namespace: "set", shared: true, storage: fakeStorage() });
  const heard = [];
  settings.subscribe((values, changed) => heard.push([changed.join(), values.textScale, values.inspectorWidth]));
  let scale = null;
  settings.subscribe("textScale", (value) => { scale = value; });
  settings.set("textScale", 2);
  settings.set("inspectorWidth", 400);
  settings.patch({ showRates: true, paletteWidth: 300 });
  assert.deepEqual(heard, [["textScale", 2, SHELL_RAIL_LIMITS.inspector.default], ["inspectorWidth", 2, 400], ["showRates", 2, 400], ["paletteWidth", 2, 400]]);
  assert.equal(scale, 2);
  assert.deepEqual(settings.reset().sort(), ["inspectorWidth", "paletteWidth", "showRates", "textScale"]);
  assert.throws(() => settings.subscribe("nope", () => {}), /Unknown setting/);
});

test("shared: needs a namespace of the set's own, and still refuses a standard name", () => {
  assert.throws(() => defineShellSettings({ shared: true, storage: fakeStorage() }), /namespace of its own/);
  assert.throws(() => defineShellSettings({ namespace: "x", shared: true, storage: fakeStorage(), fields: { textScale: { type: "number", default: 1, min: 1, max: 2 } } }), /already define "textScale"/);
});

test("readShellHome finds the launcher in the GameBase app's cookie, and nothing anywhere else", () => {
  assert.equal(SHELL_HOME_COOKIE, "gamebase-home");
  assert.deepEqual(readShellHome("theme=dark; gamebase-home=%2F; x=1"), { href: "/", label: "GameBase" });
  assert.deepEqual(readShellHome("gamebase-home=/apps/"), { href: "/apps/", label: "GameBase" });
  assert.equal(readShellHome(""), null, "a set at its own address has no cookie");
  assert.equal(readShellHome("gamebase-home=https%3A%2F%2Felsewhere.test%2F"), null, "never another origin");
  assert.equal(readShellHome("gamebase-home=%2F%2Felsewhere.test"), null, "not even protocol-relative");
  assert.equal(readShellHome("gamebase-home=%E0%A4%A"), null, "a mangled cookie is no home");
  assert.equal(readShellHome(), null, "no document, no home");
});

test("shellPresenterOptions is what createPixelPresenter takes", () => {
  const settings = defineShellSettings({ storage: fakeStorage() });
  settings.patch({ pixelFilter: "crt", crtGlow: 0.5 });
  assert.deepEqual(shellPresenterOptions(settings.all()), {
    filter: "crt", lineBrightness: 0.72, bandRows: 1, gridThickness: 1, crtAmount: 1, crtGlow: 0.5, crtNoise: 0.25,
  });
});
