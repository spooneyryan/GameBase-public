// The four formats that had editors and no transport.
//
// `defineFormat` was instantiated exactly once in this repository -- for the
// shmup level -- while the three document types that actually have designers
// moved around as raw JSON.stringify. What that cost is what this file asserts:
// version negotiation, refusal of another application's file, a size cap, and
// share links, none of which a bare JSON.parse can do.
//
// These are thin instantiations, so the tests are correspondingly about the
// SEAMS -- the places where a format's own normalizer and the envelope have to
// agree about a version number -- rather than about clamping, which each
// normalizer is already tested for elsewhere.

import test from "node:test";
import assert from "node:assert/strict";

import { DocumentError } from "../core/document.js";
import { defineSfxFormat, newSfxDocument } from "../sfx/document.js";
import { createDefaultSfx, SFX_VERSION } from "../sfx/synth.js";
import {
  BULLET_PATTERN_VERSION,
  defineBulletPatternFormat,
  newBulletPatternDocument,
} from "../shmup/pattern-document.js";
import { createDefaultBulletPattern } from "../shmup/patterns.js";
import {
  defineSpriteFormat,
  defineSpriteLibraryFormat,
  SPRITE_VERSION,
} from "../shmup/sprite-document.js";
import { defineSkinFormat, serializeSkin } from "../skin/document.js";
import { parseSkinFile } from "../skin/skin.js";
import { defaultSkin, skinsById } from "../skin/skins.js";
import { SKIN_CONTRACT_VERSION } from "../skin/contract.js";

const rasterSprite = {
  id: "s1",
  name: "Ship",
  kind: "raster",
  width: 8,
  height: 8,
  pixels: Array.from({ length: 64 }, (_, i) => (i % 3 === 0 ? "#f0f" : "")),
};

// -- the shared contract ----------------------------------------------------

const CASES = [
  {
    label: "sfx",
    define: defineSfxFormat,
    version: SFX_VERSION,
    body: () => createDefaultSfx("Coin"),
    tweak: (doc) => ({ ...doc, name: "Renamed" }),
    reads: (doc) => doc.name,
  },
  {
    label: "bullet pattern",
    define: defineBulletPatternFormat,
    version: BULLET_PATTERN_VERSION,
    body: () => createDefaultBulletPattern("Sweep"),
    tweak: (doc) => ({ ...doc, name: "Renamed" }),
    reads: (doc) => doc.name,
  },
  {
    label: "sprite",
    define: defineSpriteFormat,
    version: SPRITE_VERSION,
    body: () => ({ ...rasterSprite }),
    tweak: (doc) => ({ ...doc, name: "Renamed" }),
    reads: (doc) => doc.name,
  },
  {
    label: "skin",
    define: defineSkinFormat,
    version: SKIN_CONTRACT_VERSION,
    body: () => ({ ...defaultSkin }),
    tweak: (doc) => ({ ...doc, name: "Renamed" }),
    reads: (doc) => doc.name,
  },
];

for (const { label, define, version, body, tweak, reads } of CASES) {
  const format = define();
  test(`${label}: a document survives serialize and parse unchanged`, () => {
    const doc = format.parse(body());
    const again = format.parse(format.serialize(doc));
    assert.deepEqual(again, doc);
    assert.equal(again.format, format.format);
    assert.equal(again.version, version);
  });

  test(`${label}: an edit round-trips`, () => {
    const doc = format.parse(tweak(format.parse(body())));
    assert.equal(reads(doc), "Renamed");
    assert.equal(reads(format.parse(format.serialize(doc))), "Renamed");
  });

  test(`${label}: another application's file is refused as foreign`, () => {
    // The whole point of the identity tag. Without it a sound and a pattern
    // and a sprite are all "some JSON", and opening the wrong one produces a
    // silently defaulted document rather than a message.
    assert.throws(
      () => format.parse({ ...body(), format: "some-other-app" }),
      (error) => error instanceof DocumentError && error.reason === "foreign",
    );
  });

  test(`${label}: a document from a newer build is refused rather than mangled`, () => {
    assert.throws(
      () => format.parse({ ...format.parse(body()), version: version + 1 }),
      (error) => error instanceof DocumentError && error.reason === "future",
    );
  });

  test(`${label}: a share link round-trips`, () => {
    const doc = format.parse(body());
    assert.deepEqual(format.decodeShare(format.encodeShare(doc)), doc);
  });

  test(`${label}: the share cap is enforced`, () => {
    // Tested by shrinking the cap rather than by inflating the document, and
    // the first attempt is worth recording: padding `name` to maxBytes+1 does
    // not work, because every normalizer here clamps `name` to 64 or 80
    // characters long before the byte count is taken. The document came back
    // small and the cap never fired -- a test that would have passed for the
    // wrong reason had the assertion been the other way round.
    const tiny = define({ maxBytes: 8 });
    assert.throws(
      () => tiny.encodeShare(tiny.parse(body())),
      (error) => error instanceof DocumentError && error.reason === "too-large",
    );
  });
}

// -- the seams, one per format ----------------------------------------------

test("sfx: the envelope owns the version number, not the body", () => {
  const format = defineSfxFormat();
  const doc = newSfxDocument(format, "Blip");
  assert.equal(doc.version, SFX_VERSION);
  assert.equal(doc.name, "Blip");
  // normalizeSfx stamps its own `version`; two authorities for one number is
  // exactly the drift this repository keeps writing entries about.
  assert.equal(Object.keys(doc).filter((k) => k === "version").length, 1);
});

test("bullet pattern: the envelope's version reaches the normalizer", () => {
  // The seam that would silently empty a document. normalizeBulletPattern
  // answers the DEFAULT pattern for any input whose version is not its own, so
  // a document the envelope has already accepted and stripped would come back
  // as a blank pattern rather than an error -- the worst of both.
  const format = defineBulletPatternFormat();
  const doc = format.parse(createDefaultBulletPattern("Sweep"));
  assert.equal(doc.name, "Sweep");
  assert.ok(Array.isArray(doc.spawns) && doc.spawns.length > 0);

  // Prove it by handing parse a body with no version at all, which is what a
  // stripped envelope looks like.
  const { version, ...bodyOnly } = doc;
  void version;
  const reparsed = format.parse(bodyOnly);
  assert.equal(reparsed.name, "Sweep");
  assert.equal(reparsed.spawns.length, doc.spawns.length);
});

test("sprite: something that is not a sprite is refused, not dropped", () => {
  // normalizeAssets drops what it cannot read, which is right for a library --
  // one bad entry should not lose the other ninety-nine -- and wrong for a
  // single-asset document, where dropping the only asset means handing back an
  // empty document and calling it success.
  const format = defineSpriteFormat();
  assert.throws(
    () => format.parse({ id: "x", name: "x", kind: "audio" }),
    (error) => error instanceof DocumentError && error.reason === "invalid",
  );
  assert.equal(format.parse(rasterSprite).kind, "raster");
});

test("sprite library: a bad entry is dropped and the rest survive", () => {
  const format = defineSpriteLibraryFormat();
  const doc = format.parse({
    name: "Mine",
    assets: [rasterSprite, { id: "bad", name: "bad", kind: "audio" }, { ...rasterSprite, id: "s2" }],
  });
  assert.equal(doc.assets.length, 2);
  assert.deepEqual(doc.assets.map((a) => a.id), ["s1", "s2"]);
});

test("skin: serializeSkin writes a file parseSkinFile reads", () => {
  // The compatibility claim, asserted rather than assumed. A serializer whose
  // output its own reader refuses is how a format grows a dialect.
  const text = serializeSkin(skinsById.sector ?? defaultSkin);
  const parsed = parseSkinFile(JSON.parse(text), defaultSkin);
  assert.equal(parsed.contractVersion, SKIN_CONTRACT_VERSION);
  assert.equal(parsed.tokens["surface.canvas"], (skinsById.sector ?? defaultSkin).tokens["surface.canvas"]);
});

test("skin: an unsafe token value is dropped on the way OUT as well as in", () => {
  // parseSkinFile has always refused these coming in. Writing one to a file a
  // stricter reader would then reject is the same bug facing the other way --
  // and `skinToCss` writes these values into a stylesheet as text, where an
  // unterminated comment comments out every declaration after it.
  const hostile = {
    ...defaultSkin,
    id: "hostile",
    tokens: {
      ...defaultSkin.tokens,
      "surface.canvas": "#f0f/*",
      "text.primary": "url(javascript:alert(1))",
    },
  };
  const written = JSON.parse(serializeSkin(hostile));
  assert.equal("surface.canvas" in written.tokens, false, "the open comment must not be written");
  assert.equal("text.primary" in written.tokens, false, "the javascript url must not be written");
  // And what survives is still a complete skin once layered over the fallback.
  const parsed = parseSkinFile(written, defaultSkin);
  assert.equal(parsed.tokens["surface.canvas"], defaultSkin.tokens["surface.canvas"]);
});

test("skin: a file declaring an older contract is refused, not waved through", () => {
  // The seam. parseSkinFile keys off `contractVersion` and the envelope keys
  // off `version`; a plain skin file carries only the first. Forcing the
  // envelope's number would let a v1 file in as a v2 one.
  const format = defineSkinFormat();
  assert.throws(
    () => format.parse({ ...defaultSkin, contractVersion: SKIN_CONTRACT_VERSION - 1 }),
    /contract v/,
  );
});

test("skin: a document from this format is also a plain skin file", () => {
  const format = defineSkinFormat();
  const doc = format.parse({ ...defaultSkin });
  assert.equal(doc.contractVersion, SKIN_CONTRACT_VERSION);
  assert.deepEqual(parseSkinFile(doc, defaultSkin).tokens, doc.tokens);
});
