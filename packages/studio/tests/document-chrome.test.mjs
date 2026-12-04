// The document bar and the picker, held to docs/EDITOR-UX.md §4.
//
// The wording and the questions are pure functions, so most of this needs no
// React. The rest renders the two components to markup with react-dom/server
// against a real document session and an in-memory shelf: no DOM, but every
// render path runs, and the order rule 7 fixes is read off what came out.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDocumentSession, defineFormat, defineLibrary } from "@ccllc/arcade/core";
import {
  DocumentBar,
  OpenDialog,
  barVerbs,
  leaveIntent,
  pickerRows,
  relativeTime,
  saveButton,
  saveIntent,
} from "../dist/index.js";

const state = (overrides = {}) => ({ id: null, name: "Untitled", dirty: false, savedName: null, renamed: false, hasShelf: true, ...overrides });

function makeSession({ shelf = true } = {}) {
  const format = defineFormat({
    format: "test-track",
    version: 1,
    sanitize: (raw) => ({ name: typeof raw.name === "string" ? raw.name : "Untitled", laps: Number(raw.laps) || 0 }),
  });
  const library = shelf ? defineLibrary({ format, key: "test.tracks.v1", draftKey: "test.draft.v1", storage: null }) : null;
  const session = createDocumentSession({
    format,
    library,
    blank: () => format.create({ name: "Untitled", laps: 3 }),
    setTimer: () => 0,
    clearTimer: () => {},
  });
  return { session, library, format };
}

/** The visible text of every button, in document order. */
const buttons = (html) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);

test("Save says Saved and rests when there is nothing to save, and not before the first save", () => {
  assert.deepEqual(saveButton(state()), { label: "Save", disabled: false }, "a fresh document can be saved");
  assert.deepEqual(saveButton(state({ id: "a", dirty: true })), { label: "Save", disabled: false });
  assert.deepEqual(saveButton(state({ id: "a" })), { label: "Saved", disabled: true });
});

test("Save on a renamed saved document asks, and nothing else does", () => {
  assert.deepEqual(saveIntent(state({ id: "a", name: "B", savedName: "A", renamed: true })), { kind: "ask-rename", from: "A", to: "B" });
  assert.deepEqual(saveIntent(state({ id: "a", name: "A", savedName: "A", dirty: true })), { kind: "save" });
  assert.equal(leaveIntent(state({ dirty: true })), "ask-unsaved");
  assert.equal(leaveIntent(state()), "go");
});

test("the bar's verbs come in rule 7's order, and the shelf's only with a shelf", () => {
  const all = { canOpen: true, importable: true, exportable: true, share: true };
  assert.deepEqual(barVerbs(state(), all), ["save", "new", "open", "duplicate", "import", "export", "share"]);
  assert.deepEqual(barVerbs(state({ hasShelf: false }), { ...all, canOpen: false, share: false }), ["new", "import", "export"]);
});

test("saved when reads the way a person says it", () => {
  const now = Date.parse("2026-09-25T12:00:00Z");
  const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
  assert.equal(relativeTime(ago(10), now), "just now");
  assert.equal(relativeTime(ago(4 * 60), now), "4 min ago");
  assert.equal(relativeTime(ago(3 * 3600), now), "3 h ago");
  assert.equal(relativeTime(ago(30 * 3600), now), "yesterday");
  assert.equal(relativeTime(ago(5 * 86400), now), "5 days ago");
  assert.equal(relativeTime("2026-03-12T09:00:00Z", now), "12 Mar 2026");
  assert.equal(relativeTime(undefined, now), "");
  assert.equal(relativeTime("not a date", now), "");
});

test("the picker lists the shelf newest first, marks the open one, and keeps the samples apart", () => {
  const now = Date.parse("2026-09-25T12:00:00Z");
  const rows = pickerRows([
    { id: "a", name: "Old", savedAt: "2026-09-20T12:00:00Z", document: { laps: 2 } },
    { id: "b", name: "New", savedAt: "2026-09-25T11:58:00Z", document: { laps: 5 } },
    { id: "c", name: "Odd", savedAt: "2026-09-24T12:00:00Z", document: null },
  ], {
    describe: (document) => `${document.laps} laps`,
    samples: [{ id: "s", name: "Stadium", document: { laps: 4 } }],
    openId: "a",
    now,
  });
  assert.deepEqual(rows.saved.map((row) => [row.name, row.summary, row.when, row.open]), [
    ["New", "5 laps", "2 min ago", false],
    ["Odd", "", "yesterday", false],
    ["Old", "2 laps", "5 days ago", true],
  ], "a summary that throws costs that row its summary, not the picker");
  assert.deepEqual(rows.samples.map((row) => [row.kind, row.name, row.summary]), [["sample", "Stadium", "4 laps"]]);
});

test("the bar renders the name, the dirty dot and every verb, in order", () => {
  const { session } = makeSession();
  let html = renderToStaticMarkup(createElement(DocumentBar, { session }));
  assert.deepEqual(buttons(html), ["Save", "New", "Open…", "Duplicate", "Import…", "Export", "Share link"]);
  assert.match(html, /value="Untitled"/);
  assert.doesNotMatch(html, /studio-dirty/, "a fresh document is clean");

  session.rename("Hairpin Hill");
  html = renderToStaticMarkup(createElement(DocumentBar, { session }));
  assert.match(html, /studio-dirty/, "renaming makes it dirty, and the dot says so");
  assert.match(html, /value="Hairpin Hill"/);

  session.save();
  html = renderToStaticMarkup(createElement(DocumentBar, { session }));
  assert.match(html, /<button[^>]*disabled=""[^>]*>Saved<\/button>/, "saved and clean: Saved, and resting");
});

test("a host adds its own transport verbs after Share link", () => {
  const { session } = makeSession();
  const html = renderToStaticMarkup(createElement(DocumentBar, { session, transport: createElement("button", { type: "button" }, "Export player") }));
  assert.deepEqual(buttons(html).slice(-2), ["Share link", "Export player"]);
  const alone = renderToStaticMarkup(createElement(DocumentBar, { session, accept: false, exportable: false, share: false, transport: createElement("button", { type: "button" }, "Export player") }));
  assert.match(alone, /document-transport[^>]*><button[^>]*>Export player/, "and the transport group shows for it alone");
});

test("without a shelf the bar offers what still works, and the host can trim transport", () => {
  const { session } = makeSession({ shelf: false });
  const html = renderToStaticMarkup(createElement(DocumentBar, { session, share: false }));
  assert.deepEqual(buttons(html), ["New", "Import…", "Export"]);
  const bare = renderToStaticMarkup(createElement(DocumentBar, { session, accept: false, exportable: false, share: false }));
  assert.deepEqual(buttons(bare), ["New"]);
  assert.doesNotMatch(bare, /type="file"/);
});

test("the picker shows each entry with its actions, the samples apart, and says when the shelf is empty", () => {
  const { session, library } = makeSession();
  const noop = () => {};
  let html = renderToStaticMarkup(createElement(OpenDialog, { session, onClose: noop }));
  assert.match(html, /Nothing saved yet\./);
  assert.deepEqual(buttons(html), ["Cancel"]);

  session.rename("Kitchen Table");
  session.save();
  library.save({ name: "Pool Table", laps: 2 }, { id: "pool" });
  html = renderToStaticMarkup(createElement(OpenDialog, {
    session,
    onClose: noop,
    describe: (document) => `${document.laps} laps`,
    samples: [{ id: "stadium", name: "Stadium", document: { name: "Stadium", laps: 4 } }],
  }));
  assert.deepEqual(buttons(html), [
    "Open", "Rename", "Duplicate", "Delete",
    "Open", "Rename", "Duplicate", "Delete",
    "Open a copy",
    "Cancel",
  ]);
  assert.match(html, /Kitchen Table<\/strong><em> \(open\)<\/em>/, "the open document is marked");
  assert.match(html, /3 laps/);
  assert.match(html, /<h3>Samples<\/h3>/);
  assert.ok(html.indexOf("Pool Table") < html.indexOf("Stadium"), "the shelf before the samples");
});
