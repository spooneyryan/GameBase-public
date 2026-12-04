import assert from "node:assert/strict";
import test from "node:test";

import { SKIN_CONTRACT_VERSION, canvasTokenNames, skinTokenNames, tokenToCssVariable } from "../skin/contract.js";
import {
  deriveSkinFromHue,
  isValidTokenValue,
  parseSkinFile,
  skinCanvasColors,
  skinToCss,
} from "../skin/skin.js";
import { builtInSkins, defaultSkin, findSkin } from "../skin/skins.js";

test("every built-in skin defines every token", () => {
  for (const skin of builtInSkins) {
    const missing = skinTokenNames.filter((name) => skin.tokens[name] === undefined);
    assert.deepEqual(missing, [], `${skin.id} is missing ${missing.join(", ")}`);
    assert.equal(skin.contractVersion, SKIN_CONTRACT_VERSION, `${skin.id} contract version`);
  }
});

test("the three game palettes are present so migration is a rename", () => {
  for (const id of ["workshop", "sector", "voidcut"]) {
    assert.ok(findSkin(id, null), `${id} should be a built-in`);
  }
  assert.equal(findSkin("workshop").tokens["text.primary"], "#f5f7ff", "Pinball's --ink");
  assert.equal(findSkin("sector").tokens["action.primary"], "#eaff62", "Starline's --lime");
  assert.equal(findSkin("voidcut").tokens["action.primary"], "#d9ff55", "SpeegeBall's --acid");
});

test("token names map to the lab's CSS variable convention", () => {
  assert.equal(tokenToCssVariable("surface.panel"), "--game-surface-panel");
  assert.equal(tokenToCssVariable("canvas.accentBright"), "--game-canvas-accentBright");
});

test("canvas colours come back as a plain object games can draw with", () => {
  const colors = skinCanvasColors(defaultSkin);
  assert.deepEqual(Object.keys(colors).sort(), canvasTokenNames.map((name) => name.slice(7)).sort());
  assert.equal(colors.accent, defaultSkin.tokens["canvas.accent"]);
});

test("skinToCss emits declarations for a stylesheet", () => {
  const css = skinToCss(defaultSkin, ".game");
  assert.ok(css.startsWith(".game {"));
  assert.ok(css.includes("--game-text-primary: #f5f7ff;"));
});

test("a value that could escape its declaration is refused", () => {
  for (const attack of [
    "red; background: url(http://evil.test/x)",
    "url(http://evil.test/x)",
    "var(--something)",
    "}#app{display:none",
    "expression(alert(1))",
    // Valid CSS, and a browser accepts it: the comment is closed for you at the
    // end of the sheet. In skinToCss output that is every later declaration,
    // the closing brace and the next rule, commented out.
    "#f0f/*",
  ]) {
    assert.equal(isValidTokenValue("surface.panel", attack), false, `should reject ${attack}`);
  }
});

test("dimensions and durations are bounded", () => {
  assert.equal(isValidTokenValue("radius.control", "8px"), true);
  assert.equal(isValidTokenValue("radius.control", "999px"), false);
  assert.equal(isValidTokenValue("radius.control", "8rem"), false);
  assert.equal(isValidTokenValue("motion.fast", "150ms"), true);
  assert.equal(isValidTokenValue("motion.fast", "99999ms"), false);
  assert.equal(isValidTokenValue("motion.fast", "1s"), false);
});

test("an imported skin keeps only safe, known tokens and layers over a fallback", () => {
  const parsed = parseSkinFile({
    contractVersion: SKIN_CONTRACT_VERSION,
    id: "mine",
    name: "Mine",
    tokens: {
      "surface.panel": "#123456",
      "canvas.accent": "#abcdef",
      "surface.canvas": "red; script: bad",
      "not.a.token": "#000000",
    },
  }, defaultSkin);

  assert.equal(parsed.tokens["surface.panel"], "#123456", "accepted");
  assert.equal(parsed.tokens["canvas.accent"], "#abcdef", "canvas tokens import too");
  assert.equal(parsed.tokens["surface.canvas"], defaultSkin.tokens["surface.canvas"], "unsafe value dropped");
  assert.equal(parsed.tokens["not.a.token"], undefined, "unknown token dropped");
  assert.equal(skinTokenNames.every((name) => parsed.tokens[name] !== undefined), true, "result is complete");
});

test("a skin file from another contract version is refused", () => {
  assert.throws(
    () => parseSkinFile({ contractVersion: 1, tokens: { "surface.panel": "#000" } }, defaultSkin),
    /contract v2/,
  );
});

test("a skin file with nothing usable is refused rather than silently empty", () => {
  assert.throws(
    () => parseSkinFile({ contractVersion: SKIN_CONTRACT_VERSION, tokens: { nonsense: "x" } }, defaultSkin),
    /No recognized tokens/,
  );
});

test("non-object input is refused", () => {
  assert.throws(() => parseSkinFile("nope", defaultSkin), /JSON object/);
  assert.throws(() => parseSkinFile({ contractVersion: SKIN_CONTRACT_VERSION }, defaultSkin), /tokens object/);
});

test("a hue derives a complete skin", () => {
  const skin = deriveSkinFromHue(84);
  const missing = skinTokenNames.filter((name) => skin.tokens[name] === undefined);
  assert.deepEqual(missing, []);
  assert.ok(skin.tokens["canvas.accent"].startsWith("hsl(84 "));
});

test("the derived danger and alt colours are rotated away from the base hue", () => {
  const skin = deriveSkinFromHue(0);
  assert.ok(skin.tokens["canvas.danger"].startsWith("hsl(285 "), skin.tokens["canvas.danger"]);
  assert.ok(skin.tokens["canvas.alt"].startsWith("hsl(175 "), skin.tokens["canvas.alt"]);
});

test("hues wrap rather than producing out-of-range values", () => {
  assert.ok(deriveSkinFromHue(-30).tokens["canvas.accent"].startsWith("hsl(330 "));
  assert.ok(deriveSkinFromHue(400).tokens["canvas.accent"].startsWith("hsl(40 "));
});

test("every derived token passes the validator it will be written through", () => {
  const skin = deriveSkinFromHue(210);
  for (const name of skinTokenNames) {
    assert.equal(isValidTokenValue(name, skin.tokens[name]), true, `${name}: ${skin.tokens[name]}`);
  }
});

test("a light derivation inverts lightness but keeps the hue relationships", () => {
  const dark = deriveSkinFromHue(84, { dark: true });
  const light = deriveSkinFromHue(84, { dark: false });
  assert.notEqual(dark.tokens["surface.canvas"], light.tokens["surface.canvas"]);
  assert.ok(light.tokens["canvas.danger"].startsWith("hsl(9 "), light.tokens["canvas.danger"]);
});
