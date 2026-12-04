// The construction-set shell, held to docs/SHELL.md.
//
// The arithmetic is pure and tested as such. The components render to markup
// with react-dom/server over a real settings store and a real keymap: no
// DOM, but every render path runs, and what the frame shows, hides, lists
// and orders is read off what came out. Imports dist/ on purpose -- see the
// //pretest note in package.json.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryStorage } from "@ccllc/arcade/core";
import { SHELL_DOCUMENT_SHORTCUTS, SHELL_RAIL_LIMITS, createKeymap, defineShellSettings, shellBindings } from "@ccllc/arcade/editor";
import {
  HelpSheet,
  Launcher,
  RailControls,
  RailSection,
  SettingsSheet,
  Shell,
  Workspace,
  fitRails,
  railWidth,
  useShellSettings,
} from "../dist/index.js";

const render = (element) => renderToStaticMarkup(element);
/** The visible text of every button, in document order. */
const buttons = (html) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
const settings = () => defineShellSettings({ storage: createMemoryStorage() });

// -- the arithmetic --

test("a rail is held inside its limits and never eats the stage's minimum", () => {
  const limit = SHELL_RAIL_LIMITS.palette;
  assert.equal(railWidth(limit, 300), 300);
  assert.equal(railWidth(limit, 5), limit.min);
  assert.equal(railWidth(limit, 9000), limit.max);
  assert.equal(railWidth(limit, 300, 900, 200), 900 - 460 - 200, "the stage keeps 460 beside the other rail");
  assert.equal(railWidth(limit, 300, 800, 200), limit.min, "but a rail never goes under its floor; stacking is for that");
});

test("fitRails gives up the rails' extra width before the stage's, then stacks", () => {
  const wide = fitRails(1600, { palette: 300, inspector: 400 }, SHELL_RAIL_LIMITS);
  assert.deepEqual(wide, { palette: 300, inspector: 400, stacked: false });
  // 1000 wide: the rails' floors (160 + 200) and the stage's 460 leave 180 to
  // share between 140 and 200 of wanted extra, in proportion.
  const snug = fitRails(1000, { palette: 300, inspector: 400 }, SHELL_RAIL_LIMITS);
  assert.equal(snug.stacked, false);
  assert.ok(snug.palette < 300 && snug.palette >= 160, `the palette gave some back: ${snug.palette}`);
  assert.ok(snug.inspector < 400 && snug.inspector >= 200, `the inspector gave more: ${snug.inspector}`);
  assert.ok(snug.inspector - 200 > snug.palette - 160, "the rail that wanted more keeps more");
  const narrow = fitRails(700, { palette: 300, inspector: 400 }, SHELL_RAIL_LIMITS);
  assert.deepEqual(narrow, { palette: 160, inspector: 200, stacked: true });
  // One rail only: the other takes no room and is not counted toward stacking.
  assert.deepEqual(fitRails(700, { inspector: 260 }, SHELL_RAIL_LIMITS), { palette: 0, inspector: 240, stacked: false });
});

// -- the frame --

test("the shell shows the title, the screens, the bar, the modes and the status, and hides them all when presenting", () => {
  const screens = { value: "tracks", options: [{ id: "tracks", label: "Tracks" }, { id: "cups", label: "Cups" }], onChange() {} };
  const html = render(h(Shell, { title: "Racer Construction Set", screens, bar: h("div", { className: "document-bar" }, "bar"), modes: h("button", null, "Test"), status: "Saved", textScale: 1.5 }, h("p", null, "stage")));
  assert.match(html, /class="shell"/);
  assert.match(html, /class="shell-title">Racer Construction Set</);
  assert.match(html, /role="tab" aria-selected="true" class="is-active">Tracks</);
  assert.match(html, /role="tab" aria-selected="false">Cups</);
  assert.match(html, /class="document-bar">bar</);
  assert.match(html, /class="shell-modes"><button>Test</);
  assert.match(html, /<main class="shell-main"><p>stage<\/p><\/main>/);
  assert.match(html, /class="shell-status" role="status" aria-live="polite">Saved</);
  assert.match(html, /--studio-font-scale:1.5/, "the text-size preference reaches the stylesheet");

  assert.doesNotMatch(html, /shell-home/, "no home unless a host gives one");
  const housed = render(h(Shell, { title: "Racer Construction Set", home: { href: "/" } }, h("p", null, "stage")));
  assert.match(housed, /<header class="shell-bar"><a class="shell-home" href="\/">GameBase<\/a><span class="shell-title">Racer Construction Set</, "home sits left of the title");
  assert.match(render(h(Shell, { title: "Set", home: { href: "../", label: "All sets" } }, null)), /href="\.\.\/">All sets</);

  const presenting = render(h(Shell, { title: "Set", home: { href: "/" }, bar: h("div", null, "bar"), presenting: true, playing: true }, h("p", null, "stage")));
  assert.match(presenting, /class="shell is-presenting is-playing"/);
  assert.doesNotMatch(presenting, /shell-bar|shell-status|shell-home|>bar</, "presenting is the stage and nothing else");
  assert.match(presenting, /shell-presenting-exit">Esc · Back to the editor</);
});

test("the workspace lays the rails and the stage out at the remembered widths, and stacks when narrow", () => {
  const store = settings();
  store.patch({ paletteWidth: 240, inspectorWidth: 300 });
  const html = render(h(Workspace, { settings: store, palette: h("p", null, "tools"), inspector: h("p", null, "fields"), initialWidth: 1400 }, h("canvas", null)));
  assert.match(html, /class="shell-workspace"/);
  assert.match(html, /--shell-palette:240px;--shell-inspector:300px;grid-template-columns:var\(--shell-palette\) minmax\(460px, 1fr\) var\(--shell-inspector\)/);
  assert.match(html, /<aside class="shell-rail shell-palette" aria-label="Palette"><p>tools<\/p><\/aside><section class="shell-stage"><canvas><\/canvas><\/section><aside class="shell-rail shell-inspector" aria-label="Inspector"><p>fields<\/p><\/aside>/);
  assert.equal((html.match(/role="separator"/g) ?? []).length, 2, "a resizer per rail");
  assert.match(html, /aria-label="Palette width" aria-valuenow="240" aria-valuemin="160"/);

  const stacked = render(h(Workspace, { settings: store, palette: h("p", null, "tools"), inspector: h("p", null, "fields"), initialWidth: 600 }, h("canvas", null)));
  assert.match(stacked, /class="shell-workspace is-stacked"/);
  assert.doesNotMatch(stacked, /role="separator"/, "nothing to drag once stacked");

  const stageOnly = render(h(Workspace, { settings: store, initialWidth: 500 }, h("canvas", null)));
  assert.doesNotMatch(stageOnly, /shell-rail|separator/);
  assert.match(stageOnly, /grid-template-columns:minmax\(460px, 1fr\)/);
});

test("a prerendered page lays out at the defaults, as its server did; the stored widths follow in the browser", () => {
  const store = settings();
  store.patch({ paletteWidth: 240, inspectorWidth: 300 });
  const html = render(h(Workspace, { settings: store, palette: h("p", null, "tools"), inspector: h("p", null, "fields"), initialWidth: 1400, prerendered: true }, h("canvas", null)));
  assert.match(html, /--shell-palette:200px;--shell-inspector:260px/, "the server cannot see this browser's widths, so it uses the defaults");
  const read = [];
  function Probe({ prerendered }) { read.push(useShellSettings(store, { prerendered }).paletteWidth); return null; }
  render(h(Probe, { prerendered: true }));
  render(h(Probe, { prerendered: false }));
  assert.deepEqual(read, [200, 240], "the hook's server snapshot is the defaults only when asked");
});

test("a rail's sections fold, and the controls open and close them all", () => {
  const store = settings();
  const inspector = h("div", null,
    h(RailControls, { label: "Inspector" }),
    h(RailSection, { title: "Level" }, h("input", null)),
    h(RailSection, { title: "Player", defaultOpen: false }, h("input", null)),
  );
  const html = render(h(Workspace, { settings: store, inspector }, h("canvas", null)));
  assert.deepEqual(buttons(html).slice(0, 2), ["Expand all", "Collapse all"]);
  assert.match(html, /class="shell-section-toggle" aria-expanded="true" aria-controls="[^"]+"><span>Level<\/span><span aria-hidden="true">−</);
  assert.match(html, /aria-expanded="false" aria-controls="[^"]+"><span>Player<\/span><span aria-hidden="true">\+</);
  assert.match(html, /class="shell-section-body" hidden=""><input\/>/, "a folded section keeps its body, hidden");

  store.set("sectionMode", "single");
  const single = render(h(Workspace, { settings: store, inspector }, h("canvas", null)));
  assert.match(single, /<button type="button" disabled="" (?:[^>]*)>Expand all</, "one at a time: nothing to expand all of");
  assert.equal((single.match(/aria-expanded="true"/g) ?? []).length, 0, "one at a time starts with none open");
});

// -- the sheets --

test("the help sheet lists the keymap's groups in order, the bar's chords first, the set's own after, and extra groups last", () => {
  const keymap = createKeymap([
    ...shellBindings({ mode: () => "edit", undo() {}, redo() {}, deleteSelected() {}, test() {}, present() {}, leave() {}, toggleHelp() {} }),
    { code: "KeyN", label: "N", description: "Add nodes", group: "Tools", run() {} },
  ]);
  const html = render(h(HelpSheet, {
    keymap,
    prepend: SHELL_DOCUMENT_SHORTCUTS,
    groups: [{ title: "Driving", rows: [{ label: "Arrows", description: "Steer and go" }] }],
    onClose() {},
  }));
  const headings = [...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((match) => match[1]);
  assert.deepEqual(headings, ["Document", "Editing", "Playing", "App", "Tools", "Driving"]);
  const keys = [...html.matchAll(/<kbd>([^<]*)<\/kbd>/g)].map((match) => match[1]);
  assert.deepEqual(keys, ["Ctrl+S", "Ctrl+Shift+S", "Ctrl+O", "Ctrl+Z", "Ctrl+Shift+Z or Ctrl+Y", "Del", "T", "Shift+T", "Esc", "? or F1", "N", "Arrows"]);
  assert.match(html, /<dialog class="shell-sheet shell-help" aria-label="Shortcuts">/);
  assert.deepEqual(buttons(html), ["Done"]);
});

test("the settings sheet draws the standard preferences, only the chosen filter's numbers, and the set's own after", () => {
  const store = settings();
  const html = render(h(SettingsSheet, { settings: store, onClose() {} }, h("section", null, h("h3", null, "Racing"))));
  const headings = [...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((match) => match[1]);
  assert.deepEqual(headings, ["Text", "Played picture", "While playing", "Rails", "Racing"]);
  assert.match(html, /<option value="1" selected="">100%<\/option><option value="1.25">125%/);
  assert.match(html, /<option value="none" selected="">None<\/option><option value="display-scanlines">Scanlines/);
  assert.doesNotMatch(html, /Line brightness|Tube/, "no filter, no numbers");
  assert.match(html, /Sound and music/);
  assert.match(html, /Frame and step rates/);
  assert.match(html, /<option value="multiple" selected="">Several open at once/);
  assert.deepEqual(buttons(html), ["Reset rail widths", "Done"]);

  store.set("pixelFilter", "crt");
  const crt = render(h(SettingsSheet, { settings: store, onClose() {} }));
  assert.match(crt, /Tube/);
  assert.match(crt, /Glow/);
  assert.match(crt, /Noise/);
  assert.doesNotMatch(crt, /Line brightness/);

  const trimmed = render(h(SettingsSheet, { settings: store, onClose() {}, display: false, rails: false }));
  assert.deepEqual([...trimmed.matchAll(/<h3>([^<]*)<\/h3>/g)].map((match) => match[1]), ["Text", "While playing"]);
});

// -- the launcher --

test("the launcher is a card per set: a link where the set lives elsewhere, a button where the host mounts it", () => {
  const html = render(h(Launcher, {
    sets: [
      { id: "pinball", name: "Pinball Construction Set", tagline: "Build a table, then play it", href: "https://example.test/pinball/", makes: "tables", external: true },
      { id: "doodle", name: "Doodle", tagline: "Right here", icon: "✎" },
    ],
    lede: "Four so far.",
  }));
  assert.match(html, /<section class="shell-launcher" aria-label="Choose a construction set"><h2>Choose a construction set<\/h2><p class="shell-launcher-lede">Four so far.<\/p>/);
  assert.match(html, /<a class="shell-launcher-card" href="https:\/\/example.test\/pinball\/" target="_blank" rel="noopener"><strong>Pinball Construction Set<\/strong><span class="shell-launcher-tagline">Build a table, then play it<\/span><span class="shell-launcher-verb">Make tables →<\/span><\/a>/);
  assert.match(html, /<button type="button" class="shell-launcher-card"><span class="shell-launcher-icon" aria-hidden="true">✎<\/span><strong>Doodle<\/strong>.*Open →/);
});
