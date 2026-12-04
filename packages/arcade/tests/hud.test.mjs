// The HUD designer's runtime: the document's clamping, what every readout
// shows for a value, the stylesheet and the rules for author CSS, the DOM
// the view builds, and the file format.
//
// The view runs against a recording fake of the six DOM calls it makes —
// createElement, append, remove, setAttribute, classList, textContent — the
// way `render`'s tests do, because everything the view decides is
// bookkeeping: which node got which text, which class was toggled, and
// that nothing was touched when nothing changed. Whether it looks right is
// what the site page is for.

import assert from "node:assert/strict";
import test from "node:test";

import {
  HUD_BASE_CSS,
  HUD_CSS_MAX_BYTES,
  HUD_FIELD_FIELDS,
  HUD_HOOKS,
  HUD_PRESETS,
  HUD_SLOTS,
  HUD_STYLE_FIELDS,
  HUD_STYLE_TOKENS,
  HUD_VERSION,
  createHudPreset,
  defineHudFormat,
  emptyHud,
  hudCssVariable,
  hudFormatBar,
  hudFormatIcons,
  hudFormatNumber,
  hudFormatTime,
  hudPresent,
  hudPresetNames,
  hudSlug,
  hudTitle,
  hudToCss,
  hudToHtml,
  hudTree,
  mountHud,
  newHudDocument,
  newHudField,
  normalizeHud,
  normalizeHudField,
  sanitizeHudCss,
} from "../hud/index.js";

// -- a fake document ---------------------------------------------------

function fakeElement(doc, tag) {
  const attrs = new Map();
  const classes = new Set();
  const element = {
    tag,
    children: [],
    parent: null,
    text: "",
    style: { props: new Map(), setProperty(name, value) { this.props.set(name, value); } },
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle(name, force) {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    },
    get className() { return [...classes].join(" "); },
    setAttribute(name, value) {
      if (name === "class") {
        classes.clear();
        for (const part of String(value).split(/\s+/).filter(Boolean)) classes.add(part);
        return;
      }
      attrs.set(name, String(value));
      doc.writes += 1;
    },
    getAttribute: (name) => (name === "class" ? element.className : attrs.get(name) ?? null),
    hasAttribute: (name) => (name === "class" ? classes.size > 0 : attrs.has(name)),
    removeAttribute(name) { attrs.delete(name); doc.writes += 1; },
    append(...nodes) {
      for (const node of nodes) { node.parent = element; element.children.push(node); }
    },
    remove() {
      if (!element.parent) return;
      element.parent.children = element.parent.children.filter((child) => child !== element);
      element.parent = null;
    },
    get textContent() { return element.text; },
    set textContent(value) { element.text = String(value); doc.writes += 1; },
    /** Depth-first search, for the tests only; the view never queries. */
    find(predicate) {
      if (predicate(element)) return element;
      for (const child of element.children) {
        const found = child.find(predicate);
        if (found) return found;
      }
      return null;
    },
    all(predicate, out = []) {
      if (predicate(element)) out.push(element);
      for (const child of element.children) child.all(predicate, out);
      return out;
    },
  };
  return element;
}

function fakeDocument() {
  const doc = {
    writes: 0,
    created: 0,
    createElement(tag) { doc.created += 1; return fakeElement(doc, tag); },
  };
  return doc;
}

function fakeTarget(doc, { shadow = true } = {}) {
  const target = fakeElement(doc, "div");
  target.ownerDocument = doc;
  if (shadow) {
    target.shadowRoot = null;
    target.attachShadow = () => {
      target.shadowRoot = fakeElement(doc, "#shadow-root");
      return target.shadowRoot;
    };
  }
  return target;
}

function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    schedule: (callback, ms) => { const id = next++; pending.set(id, { callback, ms }); return id; },
    cancel: (id) => pending.delete(id),
    fire() {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, entry] of due) entry.callback();
    },
  };
}

const byField = (root, id) => root.find((el) => el.getAttribute("data-field") === id);
const byPart = (root, part) => root.find((el) => el.getAttribute("data-part") === part);

// -- contract -----------------------------------------------------------

test("garbage normalizes to a complete HUD with every field option present", () => {
  const hud = normalizeHud({ fields: [null, 7, { kind: "jazz", slot: "moon", id: "  Hi Score! " }], style: "no", css: 42 });
  assert.equal(hud.version, HUD_VERSION);
  assert.equal(hud.fields.length, 3);
  assert.deepEqual(hud.fields.map((field) => field.id), ["field-1", "field-2", "hi-score"]);
  assert.equal(hud.fields[2].kind, "number", "an unknown kind is a number");
  assert.equal(hud.fields[2].slot, "top-left", "an unknown slot is the first");
  assert.equal(hud.fields[2].label, "Hi Score", "the label is titled from the id");
  for (const field of hud.fields) {
    for (const key of ["pad", "group", "icon", "max", "format", "full", "low", "readout", "maxLength", "placeholder"]) {
      assert.ok(key in field, `${key} is carried whatever the kind`);
    }
  }
  assert.equal(typeof hud.style.size, "number");
  assert.equal(hud.css, "");
});

test("duplicate ids are kept apart in order rather than merged", () => {
  const hud = normalizeHud({ fields: [{ id: "score" }, { id: "score" }, { id: "score-2" }] });
  assert.deepEqual(hud.fields.map((field) => field.id), ["score", "score-2", "score-2-2"]);
});

test("ids are slugs, because they become data attributes and CSS selectors", () => {
  assert.equal(hudSlug("Hi Score!", "x"), "hi-score");
  assert.equal(hudSlug("<b>", "fallback"), "b");
  assert.equal(hudSlug("", "fallback"), "fallback");
  assert.equal(hudSlug("a".repeat(80), "x").length, 40);
  assert.equal(hudTitle("hi-score_2"), "Hi Score 2");
});

test("every style token is clamped by its own row of the table", () => {
  const hud = normalizeHud({
    style: {
      size: 9999, panelAlpha: -1, letterSpacing: "0.2", uppercase: "off",
      color: "red; background: url(x)", accent: "hsl(120 50% 50%)", panel: "#abc",
      font: "Impact; }", labelFont: "Georgia, serif",
    },
  });
  assert.equal(hud.style.size, HUD_STYLE_TOKENS.size.max);
  assert.equal(hud.style.panelAlpha, 0);
  assert.equal(hud.style.letterSpacing, 0.2);
  assert.equal(hud.style.uppercase, false);
  assert.equal(hud.style.color, HUD_STYLE_TOKENS.color.fallback, "an escaping colour is dropped");
  assert.equal(hud.style.accent, "hsl(120 50% 50%)", "a functional colour survives");
  assert.equal(hud.style.panel, "#abc");
  assert.equal(hud.style.font, HUD_STYLE_TOKENS.font.fallback, "a font with a brace is dropped");
  assert.equal(hud.style.labelFont, "Georgia, serif");
});

test("a field's options are clamped per kind and a new field takes a free id", () => {
  const field = normalizeHudField({ kind: "icons", icon: "♥♥♥♥♥♥", max: 900, overflow: "explode", low: 3, pad: -4 });
  assert.equal(field.icon, "♥♥♥♥");
  assert.equal(field.max, 24);
  assert.equal(field.overflow, "count");
  assert.equal(field.low, 1);
  assert.equal(field.pad, 0);

  const hud = normalizeHud({ fields: [{ id: "bar" }, { id: "bar-2" }] });
  const added = newHudField(hud, "bar");
  assert.equal(added.id, "bar-3");
  assert.equal(added.kind, "bar");
  assert.equal(newHudField(emptyHud(), "time", "Clock A").id, "clock-a");
});

test("the schemas cover the tokens and hide a kind's options until it applies", () => {
  const tokenKeys = HUD_STYLE_FIELDS.all.map((field) => field.key).sort();
  assert.deepEqual(tokenKeys, Object.keys(HUD_STYLE_TOKENS).sort(), "every token has a row");
  assert.equal(HUD_STYLE_FIELDS.field("size").path, "style.size");
  assert.equal(HUD_STYLE_FIELDS.field("size").unit, "px");

  const bar = normalizeHudField({ kind: "bar" });
  const titles = HUD_FIELD_FIELDS.visible(bar).map((group) => group.title);
  assert.deepEqual(titles, ["Readout", "Bar"]);
  const draft = { ...bar };
  HUD_FIELD_FIELDS.apply(draft, "low", "0.5");
  assert.equal(draft.low, 0.5, "the schema coerces a form string");
});

// -- format -------------------------------------------------------------

test("numbers pad, group, keep decimals and a sign", () => {
  const field = normalizeHudField({ kind: "number", pad: 6 });
  assert.deepEqual(hudFormatNumber(1234, field), { zeros: "00", text: "1234", numeric: 1234 });
  assert.deepEqual(hudFormatNumber("oops", field), { zeros: "00000", text: "0", numeric: 0 });
  const grouped = normalizeHudField({ kind: "number", group: true, decimals: 2 });
  assert.equal(hudFormatNumber(1234567.891, grouped).text, "1,234,567.89");
  assert.equal(hudFormatNumber(-42, grouped).text, "-42.00");
  const padded = normalizeHudField({ kind: "number", pad: 4, decimals: 1 });
  assert.deepEqual(hudFormatNumber(7.25, padded), { zeros: "000", text: "7.3", numeric: 7.25 });
});

test("time reads as a clock in every format and never goes negative", () => {
  assert.equal(hudFormatTime(65, "m:ss"), "1:05");
  assert.equal(hudFormatTime(65, "mm:ss"), "01:05");
  assert.equal(hudFormatTime(65.37, "m:ss.t"), "1:05.3");
  assert.equal(hudFormatTime(3725, "h:mm:ss"), "1:02:05");
  assert.equal(hudFormatTime(65.9, "s"), "65");
  assert.equal(hudFormatTime(-4, "m:ss"), "0:00");
  assert.equal(hudFormatTime(NaN, "mm:ss"), "00:00");
});

test("icons light up to the maximum and count or hide past it", () => {
  const counted = normalizeHudField({ kind: "icons", max: 3 });
  assert.deepEqual(hudFormatIcons(2, counted), { on: 2, overflow: "", numeric: 2 });
  assert.deepEqual(hudFormatIcons(7, counted), { on: 3, overflow: "×7", numeric: 7 });
  assert.deepEqual(hudFormatIcons(-1, counted), { on: 0, overflow: "", numeric: 0 });
  const hidden = normalizeHudField({ kind: "icons", max: 3, overflow: "hide" });
  assert.equal(hudFormatIcons(7, hidden).overflow, "");
});

test("a bar takes a bare number, a pair, or its own maximum, and knows when it is low", () => {
  const field = normalizeHudField({ kind: "bar", full: 200, low: 0.25, readout: "fraction" });
  assert.equal(hudFormatBar(150, field).fill, "75.0%");
  assert.equal(hudFormatBar(150, field).text, "150/200");
  assert.equal(hudFormatBar([1, 4], field).fill, "25.0%");
  assert.equal(hudFormatBar([1, 4], field).low, false, "at the threshold is not below it");
  assert.equal(hudFormatBar({ value: 10, max: 100 }, field).low, true);
  assert.equal(hudFormatBar(999, field).fill, "100.0%", "clamped");
  assert.equal(hudFormatBar({ value: 3, max: 0 }, field).text, "3/200", "a zero maximum falls back to the field's");
  assert.equal(hudFormatBar(50, normalizeHudField({ kind: "bar", readout: "percent" })).text, "50%");
});

test("hudPresent is uniform across kinds and text has no direction", () => {
  const text = normalizeHudField({ kind: "text", maxLength: 5, placeholder: "—" });
  assert.equal(hudPresent(text, "READY PLAYER").text, "READY");
  assert.equal(hudPresent(text, "").text, "—");
  assert.equal(hudPresent(text, "x").numeric, null);
  const shown = hudPresent(normalizeHudField({ kind: "time" }), 61);
  assert.deepEqual(Object.keys(shown).sort(), ["fill", "low", "numeric", "on", "overflow", "text", "zeros"]);
});

// -- css ----------------------------------------------------------------

test("author CSS is refused whole for anything that could leave the sheet", () => {
  const refused = (css) => sanitizeHudCss(css).rejected;
  assert.deepEqual(refused("@import url(evil.css);"), ["@import", "url(evil.css) — only data:image/ is allowed"]);
  assert.deepEqual(refused(".hud { color: red } </style><script>"), ["an angle bracket"]);
  assert.deepEqual(refused(".hud-text { content: '\\3c' }"), ["a backslash escape"]);
  assert.deepEqual(refused(".x { width: expression(1) }"), ["expression()"]);
  assert.deepEqual(refused(".x { background: url(javascript:alert(1)) }").length, 2);
  assert.deepEqual(refused(".x { behavior: url(a.htc) }").length, 2);
  assert.deepEqual(refused(".x { color: red } /* open"), ["an unterminated comment"]);
  assert.deepEqual(refused("/* @import */ .x { color: red }"), [], "a comment is stripped, not scanned");
  assert.equal(sanitizeHudCss("/* @import */ .x { color: red }").css, ".x { color: red }");
  assert.deepEqual(refused(`.x { a: b }${" ".repeat(HUD_CSS_MAX_BYTES)}`), [], "trailing space is trimmed first");
  assert.equal(refused(`.x { content: "${"a".repeat(HUD_CSS_MAX_BYTES)}" }`)[0], `longer than ${HUD_CSS_MAX_BYTES} bytes`);
  assert.equal(sanitizeHudCss(null).css, "");
});

test("author CSS keeps var() and inline images, which a HUD legitimately needs", () => {
  const css = `.hud { --hud-accent: var(--game-action-primary); }
.hud-icon.is-on { background: url("data:image/png;base64,AAAA") no-repeat; }`;
  assert.deepEqual(sanitizeHudCss(css), { css, rejected: [] });
});

test("a refused stylesheet is dropped from the document and reported with its reasons", () => {
  const events = [];
  const hud = normalizeHud({ css: "@import 'x';" }, { report: (name, data) => events.push([name, data]) });
  assert.equal(hud.css, "");
  assert.deepEqual(events, [["hud.css-rejected", { reasons: ["@import"] }]]);
  assert.deepEqual(normalizeHud({ css: ".hud { color: red }" }, { report: (name) => events.push(name) }).css, ".hud { color: red }");
  assert.equal(events.length, 1, "clean CSS reports nothing");
});

test("the stylesheet is base, then tokens with units, then the author, in that order", () => {
  const hud = normalizeHud({ style: { size: 30, letterSpacing: 0.1, uppercase: false, glow: 8, shadow: 2, panelAlpha: 0.5 }, css: ".hud { color: red }" });
  const css = hudToCss(hud);
  assert.ok(css.startsWith(HUD_BASE_CSS));
  assert.ok(css.indexOf("--hud-size: 30px;") > css.indexOf(".hud-bar-fill"), "tokens after the base");
  assert.ok(css.indexOf(".hud { color: red }") > css.indexOf("--hud-size"), "the author last");
  assert.match(css, /--hud-letter-spacing: 0\.1em;/);
  assert.match(css, /--hud-label-color: #9aa3b2;/);
  assert.match(css, /--hud-text-shadow: 2px 2px 0 rgba\(0, 0, 0, 0\.65\), 0 0 8px var\(--hud-accent\);/);
  assert.match(css, /--hud-panel-fill: color-mix\(in srgb, var\(--hud-panel\) 50%, transparent\);/);
  assert.doesNotMatch(css, /--hud-uppercase/, "the boolean is an attribute, not a variable");
  assert.equal(hudCssVariable("labelColor"), "--hud-label-color");
  assert.equal(hudToCss(emptyHud(), { base: false, selector: ":host" }).startsWith(":host {"), true);
  assert.match(hudToCss(emptyHud()), /--hud-text-shadow: none;/);
});

test("every class the base sheet uses is a published hook", () => {
  const published = HUD_HOOKS.map((hook) => hook.hook).join(" ");
  for (const className of new Set(HUD_BASE_CSS.match(/\.hud[a-z-]*/g))) {
    assert.ok(published.includes(className), `${className} is in HUD_HOOKS`);
  }
  // Four tokens are folded into the two composites rather than read raw.
  const composited = new Set(["glow", "shadow", "panel", "panelAlpha"]);
  for (const name of Object.keys(HUD_STYLE_TOKENS)) {
    if (HUD_STYLE_TOKENS[name].type === "boolean" || composited.has(name)) continue;
    assert.ok(HUD_BASE_CSS.includes(`var(${hudCssVariable(name)})`), `${name} is read by the base sheet`);
  }
  assert.ok(HUD_BASE_CSS.includes("var(--hud-text-shadow)") && HUD_BASE_CSS.includes("var(--hud-panel-fill)"));
});

// -- view ---------------------------------------------------------------

test("the tree has every slot in order and each readout's hooks", () => {
  const hud = normalizeHud({
    id: "test",
    fields: [
      { id: "score", kind: "number", slot: "top-left", pad: 4, prefix: "$", suffix: "pts" },
      { id: "lives", kind: "icons", slot: "bottom-left", max: 3, showEmpty: false },
      { id: "hp", kind: "bar", slot: "top-right", readout: "value" },
      { id: "name", kind: "text", slot: "center", showLabel: false },
    ],
  });
  const tree = hudTree(hud, { score: 12, lives: 5, hp: 40 });
  assert.equal(tree.attrs["data-hud"], "test");
  assert.deepEqual(tree.children.map((slot) => slot.attrs["data-slot"]), [...HUD_SLOTS]);
  const [topLeft, , topRight, center, bottomLeft] = tree.children;
  const score = topLeft.children[0];
  assert.equal(score.attrs["data-field"], "score");
  assert.equal(score.attrs["data-kind"], "number");
  assert.deepEqual(score.children[1].children.map((part) => part.attrs.class), ["hud-prefix", "hud-zeros", "hud-text", "hud-suffix"]);
  assert.equal(score.children[1].children[1].text, "00");
  const lives = bottomLeft.children[0];
  const icons = lives.children[1].children;
  assert.equal(icons.length, 3);
  assert.ok(icons.every((icon) => icon.attrs.class === "hud-icon is-on"));
  assert.equal(lives.children[2].text, "×5");
  assert.equal("hidden" in lives.children[2].attrs, false);
  const hp = topRight.children[0];
  assert.equal(hp.children[1].attrs.style, "--hud-fill: 40.0%");
  assert.equal(hp.children[2].text, "40");
  assert.equal(center.children[0].children.length, 1, "no label when showLabel is off");
});

test("markup escapes what the document says and can carry its stylesheet", () => {
  const hud = normalizeHud({ fields: [{ id: "msg", kind: "text", label: "<b>&\"" }] });
  const html = hudToHtml(hud, { msg: "<i>hi</i>" });
  assert.match(html, /class="hud-label">&lt;b&gt;&amp;&quot;<\/span>/);
  assert.match(html, /&lt;i&gt;hi&lt;\/i&gt;/);
  assert.doesNotMatch(html, /<i>hi/);
  assert.ok(hudToHtml(hud, {}, { style: true }).startsWith("<style>\n.hud, .hud * "));
});

test("mountHud builds into a shadow root, patches only what changed, and pulses", () => {
  const doc = fakeDocument();
  const target = fakeTarget(doc);
  const timers = fakeTimers();
  const hud = normalizeHud({
    id: "h",
    fields: [
      { id: "score", kind: "number", pad: 3 },
      { id: "lives", kind: "icons", max: 3 },
      { id: "hp", kind: "bar", low: 0.3 },
      { id: "clock", kind: "time" },
    ],
  });
  const view = mountHud(target, hud, { schedule: timers.schedule, cancel: timers.cancel });
  assert.ok(target.shadowRoot, "a shadow root was attached");
  assert.equal(view.host, target.shadowRoot);
  assert.equal(target.shadowRoot.children[0].tag, "style");
  assert.equal(target.shadowRoot.children[0].text, hudToCss(hud));
  assert.equal(view.element, target.shadowRoot.children[1]);
  assert.equal(view.element.getAttribute("data-hud"), "h");

  const score = byField(view.element, "score");
  assert.equal(byPart(score, "zeros").textContent, "00");
  assert.equal(byPart(score, "text").textContent, "0");

  const before = doc.writes;
  view.update({ score: 0, lives: 0, hp: 0, clock: 0 });
  assert.equal(doc.writes, before, "the same values touch nothing");

  view.update({ score: 42, lives: 2, hp: 20, clock: 61 });
  assert.equal(byPart(score, "zeros").textContent, "0");
  assert.equal(byPart(score, "text").textContent, "42");
  assert.equal(score.getAttribute("data-delta"), "up");
  assert.ok(score.classList.contains("is-changed"));
  const lives = byField(view.element, "lives");
  assert.deepEqual(lives.all((el) => el.tag === "i").map((el) => el.className), ["hud-icon is-on", "hud-icon is-on", "hud-icon is-off"]);
  const hp = byField(view.element, "hp");
  assert.equal(byPart(hp, "bar").style.props.get("--hud-fill"), "20.0%");
  assert.ok(hp.classList.contains("is-low"));
  assert.equal(byPart(byField(view.element, "clock"), "text").textContent, "1:01");

  assert.equal(timers.pending.size, 4, "one pulse timer per changed readout");
  timers.fire();
  assert.equal(score.classList.contains("is-changed"), false);

  view.update({ score: 40 });
  assert.equal(score.getAttribute("data-delta"), "down");
  view.update({ hp: 90 });
  assert.equal(hp.classList.contains("is-low"), false);
  assert.deepEqual(view.values(), { score: 40, lives: 2, hp: 90, clock: 61 });
});

test("an unknown field id is reported once, and never touches the DOM", () => {
  const doc = fakeDocument();
  const events = [];
  const timers = fakeTimers();
  const view = mountHud(fakeTarget(doc), normalizeHud({ id: "h", fields: [{ id: "lives", kind: "icons" }] }), {
    report: (name, data) => events.push([name, data]),
    schedule: timers.schedule,
    cancel: timers.cancel,
  });
  const before = doc.writes;
  view.update({ lifes: 3 });
  view.update({ lifes: 2 });
  assert.equal(doc.writes, before);
  assert.deepEqual(events, [["hud.unknown-field", { id: "lifes", hud: "h" }]]);
  assert.deepEqual(view.values(), {});
});

test("hidden icons and the overflow follow the value, and text has no pulse direction", () => {
  const doc = fakeDocument();
  const timers = fakeTimers();
  const view = mountHud(fakeTarget(doc), normalizeHud({
    fields: [{ id: "bombs", kind: "icons", max: 2, showEmpty: false }, { id: "msg", kind: "text" }],
  }), { schedule: timers.schedule, cancel: timers.cancel });
  const bombs = byField(view.element, "bombs");
  const icons = bombs.all((el) => el.tag === "i");
  assert.deepEqual(icons.map((el) => el.hasAttribute("hidden")), [true, true]);
  view.update({ bombs: 5 });
  assert.deepEqual(icons.map((el) => el.hasAttribute("hidden")), [false, false]);
  assert.equal(byPart(bombs, "overflow").textContent, "×5");
  assert.equal(byPart(bombs, "overflow").hasAttribute("hidden"), false);
  view.update({ bombs: 1 });
  assert.deepEqual(icons.map((el) => el.hasAttribute("hidden")), [false, true]);
  assert.equal(byPart(bombs, "overflow").hasAttribute("hidden"), true);
  view.update({ msg: "GO" });
  assert.equal(byField(view.element, "msg").getAttribute("data-delta"), "same");
});

test("apply rebuilds the DOM for a new document and keeps the values; dispose removes everything", () => {
  const doc = fakeDocument();
  const target = fakeTarget(doc, { shadow: false });
  const timers = fakeTimers();
  const view = mountHud(target, normalizeHud({ id: "a", fields: [{ id: "score", kind: "number" }] }), {
    schedule: timers.schedule,
    cancel: timers.cancel,
  });
  assert.equal(view.host, target, "no shadow root when asked for none");
  view.update({ score: 9 });
  const first = view.element;
  view.apply(normalizeHud({ id: "b", fields: [{ id: "score", kind: "number", pad: 3 }, { id: "time", kind: "time" }] }));
  assert.notEqual(view.element, first);
  assert.equal(first.parent, null, "the old root left the host");
  assert.equal(view.element.getAttribute("data-hud"), "b");
  assert.equal(byPart(byField(view.element, "score"), "zeros").textContent, "00", "the value survived the swap");
  assert.equal(byPart(byField(view.element, "score"), "text").textContent, "9");
  assert.equal(timers.pending.size, 0, "a pending pulse was cancelled with the old DOM");
  assert.equal(target.children.length, 2);
  view.dispose();
  assert.equal(target.children.length, 0);
});

test("mountHud refuses to run without a target", () => {
  assert.throws(() => mountHud(null, emptyHud()), /needs an element/);
});

// -- presets and the format -----------------------------------------------

test("every preset is a fixed point of normalization with a unique id and name", () => {
  const names = hudPresetNames();
  assert.equal(new Set(names).size, HUD_PRESETS.length);
  assert.equal(new Set(HUD_PRESETS.map((preset) => preset.id)).size, HUD_PRESETS.length);
  for (const name of names) {
    const once = createHudPreset(name);
    assert.deepEqual(normalizeHud(once), once, `${name} normalizes to itself`);
    assert.ok(once.fields.length >= 4, `${name} has readouts`);
    assert.equal(new Set(once.fields.map((field) => field.id)).size, once.fields.length);
    const shown = hudToHtml(once, {});
    assert.ok(shown.includes(`data-hud="${once.id}"`));
  }
  assert.equal(createHudPreset("no such thing").id, HUD_PRESETS[0].id);
  assert.equal(createHudPreset("lcd").name, "LCD");
  assert.notEqual(createHudPreset("Arcade"), createHudPreset("Arcade"), "a fresh copy each time");
  assert.ok(createHudPreset("Backglass").css.includes("linear-gradient"), "the backglass keeps its author CSS");
});

test("the format round-trips a HUD, refuses the future, and shares as a URL", () => {
  const rejected = [];
  const format = defineHudFormat({ report: (name, data) => rejected.push([name, data]) });
  assert.equal(format.format, "arcade-hud");
  const fresh = newHudDocument(format, "Mine");
  assert.equal(fresh.name, "Mine");
  assert.equal(fresh.version, HUD_VERSION);
  assert.equal(fresh.format, "arcade-hud");

  const saved = format.serialize(createHudPreset("Modern"));
  const back = format.parse(saved);
  assert.equal(back.fields.length, 6);
  assert.equal(back.style.accent, "#4ade80");

  const link = format.encodeShare(back);
  // Six readouts carrying every option, base64url: well inside what a
  // browser accepts in a URL, and the number to watch if options grow.
  assert.ok(link.length < 6000, `a share link stays a URL (${link.length})`);
  assert.deepEqual(format.decodeShare(link).fields, back.fields);

  assert.throws(() => format.parse({ version: HUD_VERSION + 1, fields: [] }), (error) => error.reason === "future");
  assert.equal(rejected[0][0], "document.rejected");

  const cleaned = format.parse({ fields: [], css: "@import 'x'" });
  assert.equal(cleaned.css, "");
  assert.ok(rejected.some(([name]) => name === "hud.css-rejected"), "a refused stylesheet reaches the format's sink");
});
