// Two things worth proving without a browser. First, the preference
// round-trips through storage with the clamp applied, against a shimmed
// localStorage — node has none, which is also what makes the "storage
// missing" path the natural first assertion. Second, the drift guard: every
// font-size styles.css declares is multiplied by --studio-font-scale, so a
// rule added later cannot quietly opt one control out of the TEXT picker —
// a class of miss nobody would notice until the one person who needs the
// picker meets the one control that ignores it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("the preference round-trips storage, clamped to the offered range", async () => {
  const { readStudioFontScale, writeStudioFontScale, clampStudioFontScale } =
    await import("../dist/fontscale.js");

  // No storage shimmed yet: node's bare global is the "storage missing" case.
  assert.equal(readStudioFontScale(), 1, "no storage at all reads as the original size");

  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
  try {
    assert.equal(readStudioFontScale(), 1, "an untouched browser reads the original size");
    writeStudioFontScale(1.75);
    assert.equal(readStudioFontScale(), 1.75);
    writeStudioFontScale(97);
    assert.equal(readStudioFontScale(), 2, "absurd values clamp to the largest verified size");
    assert.equal(clampStudioFontScale(0.5), 1, "nothing may shrink below the original");
    writeStudioFontScale(1);
    assert.equal(store.size, 0, "choosing the original size erases the entry rather than pinning it");

    // The literal key is pinned on purpose: it is persisted user data, and
    // renaming it silently resets every browser's choice.
    store.set("ccllc-studio.font-scale", "garbage");
    assert.equal(readStudioFontScale(), 1, "junk in storage reads as the default, not NaN");
    store.set("ccllc-studio.font-scale", "1.5");
    assert.equal(readStudioFontScale(), 1.5, "the pinned key is the one the module reads");
  } finally {
    delete globalThis.localStorage;
  }
});

test("every font-size in styles.css scales with --studio-font-scale", async () => {
  const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  const declarations = css.match(/font-size:[^;}]*/g) ?? [];
  assert.ok(declarations.length > 20, "the sheet has font sizes to guard");
  for (const declaration of declarations) {
    assert.match(
      declaration,
      /var\(--studio-font-scale, 1\)/,
      `"${declaration}" ignores the TEXT picker`,
    );
  }
});
