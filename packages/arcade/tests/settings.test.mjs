import assert from "node:assert/strict";
import test from "node:test";

import { defineSettings } from "../core/settings.js";
import { fakeStorage } from "./helpers.mjs";

const schema = {
  ballSpeed: { type: "number", min: 70, max: 250, step: 5, default: 130 },
  lives: { type: "integer", min: 1, max: 12, default: 3 },
  soundOn: { type: "boolean", default: true },
  size: { type: "enum", values: ["small", "medium", "large"], default: "medium", requiresRestart: true },
  accent: { type: "color", default: "#d9ff55" },
  label: { type: "string", default: "Player", maxLength: 8 },
};

const make = (storage = fakeStorage()) => defineSettings({ namespace: "test", fields: schema, storage });

test("defaults apply when storage is empty", () => {
  const settings = make();
  assert.equal(settings.get("ballSpeed"), 130);
  assert.equal(settings.get("soundOn"), true);
  assert.deepEqual(settings.all(), {
    ballSpeed: 130, lives: 3, soundOn: true, size: "medium", accent: "#d9ff55", label: "Player",
  });
});

test("values are clamped, snapped and coerced on the way in", () => {
  const settings = make();
  settings.set("ballSpeed", 9999);
  assert.equal(settings.get("ballSpeed"), 250, "clamps to max");
  settings.set("ballSpeed", 132);
  assert.equal(settings.get("ballSpeed"), 130, "snaps to the 5 step");
  settings.set("lives", 4.7);
  assert.equal(settings.get("lives"), 5, "integers round");
  settings.set("size", "enormous");
  assert.equal(settings.get("size"), "medium", "unknown enum falls back");
  settings.set("accent", "javascript:alert(1)");
  assert.equal(settings.get("accent"), "#d9ff55", "non-hex colour falls back");
  settings.set("label", "a-very-long-name");
  assert.equal(settings.get("label"), "a-very-l", "strings truncate");
});

test("numeric strings from a form are accepted", () => {
  const settings = make();
  settings.set("ballSpeed", "200");
  assert.equal(settings.get("ballSpeed"), 200);
  settings.set("soundOn", "off");
  assert.equal(settings.get("soundOn"), false);
});

test("values round-trip through storage", () => {
  const storage = fakeStorage();
  const first = make(storage);
  first.set("ballSpeed", 200);
  first.set("size", "large");

  const second = make(storage);
  assert.equal(second.get("ballSpeed"), 200);
  assert.equal(second.get("size"), "large");
});

test("a corrupt blob falls back to defaults instead of throwing", () => {
  const storage = fakeStorage();
  storage.setItem("test.settings", "{not json");
  const reported = [];
  const settings = defineSettings({
    namespace: "test", fields: schema, storage,
    report: (name) => reported.push(name),
  });
  assert.equal(settings.get("ballSpeed"), 130);
  assert.equal(settings.available, true,
    "storage works; the stored value was merely corrupt, and saying otherwise sends the operator looking in the wrong place");
  assert.deepEqual(reported, ["settings.corrupt"]);
  // And the next write repairs it rather than being blocked.
  settings.set("ballSpeed", 200);
  assert.equal(make(storage).get("ballSpeed"), 200);
});

test("a storage that throws on read is reported as blocked", () => {
  const reported = [];
  const settings = defineSettings({
    namespace: "test",
    fields: schema,
    storage: { getItem() { throw new Error("SecurityError"); }, setItem() {}, removeItem() {} },
    report: (name) => reported.push(name),
  });
  assert.equal(settings.available, false);
  assert.deepEqual(reported, ["settings.storage-blocked"]);
});

test("a pre-library blob with no envelope is read as version 0", () => {
  const storage = fakeStorage();
  storage.setItem("test.settings", JSON.stringify({ ballSpeed: 200, soundOn: false }));
  const settings = make(storage);
  assert.equal(settings.get("ballSpeed"), 200);
  assert.equal(settings.get("soundOn"), false);
});

test("migrate runs when the stored version is older", () => {
  const storage = fakeStorage();
  storage.setItem("test.settings", JSON.stringify({ v: 1, values: { ballSpeed: 100 } }));
  const settings = defineSettings({
    namespace: "test",
    version: 2,
    fields: schema,
    storage,
    migrate: (values, from) => {
      assert.equal(from, 1);
      return { ...values, ballSpeed: values.ballSpeed + 50 };
    },
  });
  assert.equal(settings.get("ballSpeed"), 150);
});

test("a stored version from the future is discarded", () => {
  const storage = fakeStorage();
  storage.setItem("test.settings", JSON.stringify({ v: 99, values: { ballSpeed: 250 } }));
  assert.equal(make(storage).get("ballSpeed"), 130);
});

test("blocked storage degrades to memory rather than throwing", () => {
  const settings = make(fakeStorage({ failOnWrite: true }));
  assert.doesNotThrow(() => settings.set("ballSpeed", 200));
  assert.equal(settings.get("ballSpeed"), 200, "still applies in memory");
  assert.equal(settings.available, false);
});

test("subscribers fire only for real changes", () => {
  const settings = make();
  const seen = [];
  settings.subscribe((_all, changed) => seen.push(changed));
  settings.set("ballSpeed", 200);
  settings.set("ballSpeed", 200);
  assert.deepEqual(seen, [["ballSpeed"]]);
});

test("field subscribers receive the new value", () => {
  const settings = make();
  const seen = [];
  const off = settings.subscribe("lives", (value) => seen.push(value));
  settings.set("lives", 5);
  off();
  settings.set("lives", 7);
  assert.deepEqual(seen, [5]);
});

test("restartRequired names only fields that both changed and need it", () => {
  const settings = make();
  assert.deepEqual(settings.restartRequired({ size: "large" }), ["size"]);
  assert.deepEqual(settings.restartRequired({ size: "medium" }), [], "unchanged needs no restart");
  assert.deepEqual(settings.restartRequired({ ballSpeed: 200 }), [], "live-apply is the default");
});

test("fromFormData sanitizes and returns only the fields it was given", () => {
  const settings = make();
  const values = settings.fromFormData({ ballSpeed: "1000", size: "large" });
  assert.equal(values.ballSpeed, 250);
  assert.equal(values.size, "large");
  assert.equal("soundOn" in values, false,
    "a field the form does not carry must not be reported as false");
});

test("fromFormData given a form element distinguishes unchecked from absent", () => {
  // Enough of the DOM to exercise the branch that matters: a form that owns
  // some fields and not others.
  class FakeFormData {
    constructor(form) { this.form = form; }
    entries() { return Object.entries(this.form.values); }
  }
  class FakeForm {
    constructor(owned, values) {
      const controls = Object.fromEntries(owned.map((name) => [name, {}]));
      this.elements = {
        ...controls,
        // The real collection carries these regardless of the form's contents.
        length: owned.length,
        namedItem: (name) => controls[name] ?? null,
      };
      this.values = values;
    }
  }
  const previousForm = globalThis.HTMLFormElement;
  const previousData = globalThis.FormData;
  globalThis.HTMLFormElement = FakeForm;
  globalThis.FormData = FakeFormData;
  try {
    const settings = make();
    // The form owns soundOn (unchecked) and ballSpeed, but not `size`.
    const form = new FakeForm(["soundOn", "ballSpeed"], { ballSpeed: "200" });
    const values = settings.fromFormData(form);
    assert.equal(values.soundOn, false, "in the form but absent from the data means unchecked");
    assert.equal(values.ballSpeed, 200);
    assert.equal("size" in values, false, "not in the form, so left alone");

    // A field whose name collides with a collection property is still only
    // owned if the form really has that control.
    const collide = defineSettings({
      namespace: "test",
      fields: { length: { type: "integer", min: 1, max: 99, default: 9 } },
      storage: fakeStorage(),
    });
    const noLengthControl = new FakeForm(["ballSpeed"], { ballSpeed: "100" });
    assert.equal("length" in collide.fromFormData(noLengthControl), false,
      "elements.length is a number, not a control");
  } finally {
    globalThis.HTMLFormElement = previousForm;
    globalThis.FormData = previousData;
  }
});

test("reset returns to defaults and notifies", () => {
  const settings = make();
  settings.set("ballSpeed", 250);
  const seen = [];
  settings.subscribe((_all, changed) => seen.push(changed));
  settings.reset();
  assert.equal(settings.get("ballSpeed"), 130);
  assert.deepEqual(seen, [["ballSpeed"]]);
});

test("reload picks up another tab's write", () => {
  const storage = fakeStorage();
  const a = make(storage);
  const b = make(storage);
  b.set("lives", 9);
  assert.equal(a.get("lives"), 3, "not seen until reloaded");
  assert.deepEqual(a.reload(), ["lives"]);
  assert.equal(a.get("lives"), 9);
});
