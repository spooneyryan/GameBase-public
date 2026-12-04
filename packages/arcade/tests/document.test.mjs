import assert from "node:assert/strict";
import test from "node:test";

import { DocumentError, defineFormat } from "../core/document.js";
import { boundedNumber, boundedString } from "../core/validate.js";

const Level = defineFormat({
  format: "test-level",
  version: 3,
  maxBytes: 1024,
  sanitize(raw) {
    if (!Array.isArray(raw.items)) throw new DocumentError("The level is missing its items.", "invalid");
    return {
      name: boundedString(raw.name, "Untitled", 24),
      items: raw.items.map((item, index) => {
        if (!item || typeof item !== "object") throw new DocumentError(`Item ${index + 1} is not an object.`);
        return { x: boundedNumber(item.x, 0, 0, 500), y: boundedNumber(item.y, 0, 0, 500) };
      }),
    };
  },
  migrate(raw, from) {
    // v2 stored a single `item`; v3 stores a list.
    if (from < 3 && raw.item) return { ...raw, items: [raw.item] };
    return raw;
  },
});

const sample = { format: "test-level", version: 3, name: "Alpha", items: [{ x: 10, y: 20 }] };

test("parse stamps the envelope and clamps the body", () => {
  const parsed = Level.parse({ ...sample, items: [{ x: 9999, y: -5 }] });
  assert.equal(parsed.format, "test-level");
  assert.equal(parsed.version, 3);
  assert.deepEqual(parsed.items, [{ x: 500, y: 0 }]);
  assert.ok(parsed.savedAt, "a savedAt is always present");
});

test("a document from another application is refused", () => {
  assert.throws(
    () => Level.parse({ ...sample, format: "pinball-construction-lab" }),
    (error) => error instanceof DocumentError && error.reason === "foreign",
  );
});

test("a document from the future is refused", () => {
  assert.throws(
    () => Level.parse({ ...sample, version: 99 }),
    (error) => error.reason === "future",
  );
});

test("an older document is migrated", () => {
  const parsed = Level.parse({ format: "test-level", version: 2, name: "Old", item: { x: 4, y: 5 } });
  assert.deepEqual(parsed.items, [{ x: 4, y: 5 }]);
  assert.equal(parsed.version, 3, "re-stamped at the current version");
});

test("malformed JSON reports itself as corrupt", () => {
  assert.throws(() => Level.parse("{nope"), (error) => error.reason === "corrupt");
});

test("a missing body reports itself as invalid", () => {
  assert.throws(() => Level.parse({ format: "test-level", version: 3 }), DocumentError);
});

test("a body that is the JSON literal null is a DocumentError, not a TypeError", () => {
  // typeof null === "object", so this slips past a naive guard and then
  // dereferences. A truncated save whose whole body is `null` hits it.
  assert.throws(() => Level.parse("null"), DocumentError);
  assert.throws(() => Level.parse(null), DocumentError);
  for (const body of ["null", null, undefined, 42, "42", true]) {
    assert.throws(
      () => Level.parse(body),
      (error) => error instanceof DocumentError,
      `${JSON.stringify(body)} should fail as a DocumentError`,
    );
  }
});

test("share links round-trip", () => {
  const encoded = Level.encodeShare(sample);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/, "base64url has no padding or slashes");
  assert.deepEqual(Level.decodeShare(encoded).items, sample.items);
});

test("share encoding refuses a document over the byte cap", () => {
  const huge = { ...sample, items: Array.from({ length: 400 }, () => ({ x: 1, y: 2 })) };
  assert.throws(() => Level.encodeShare(huge), (error) => error.reason === "too-large");
});

test("non-ASCII names survive the base64url round trip", () => {
  const encoded = Level.encodeShare({ ...sample, name: "Ünïcøde ✦" });
  assert.equal(Level.decodeShare(encoded).name, "Ünïcøde ✦");
});

test("a corrupt share string is reported, not thrown past the caller", () => {
  const result = Level.readShareFromLocation({
    location: { hash: "#doc=!!!not-base64!!!", pathname: "/", search: "" },
    history: { replaceState() {} },
  });
  assert.equal(result.document, null);
  assert.ok(result.error);
});

test("reading a share clears the fragment so a reload does not reopen it", () => {
  let replaced = null;
  const result = Level.readShareFromLocation({
    location: { hash: `#doc=${Level.encodeShare(sample)}`, pathname: "/game", search: "?x=1" },
    history: { replaceState: (_state, _title, url) => { replaced = url; } },
  });
  assert.equal(result.document.name, "Alpha");
  assert.equal(replaced, "/game?x=1");
});

test("reading a share clears only its own parameter and keeps the rest of the fragment", () => {
  const replaced = [];
  const history = { replaceState: (_state, _title, url) => { replaced.push(url); } };
  const encoded = Level.encodeShare(sample);
  Level.readShareFromLocation({ location: { hash: `#room=racer&doc=${encoded}&view=2`, pathname: "/", search: "" }, history });
  Level.readShareFromLocation({ location: { hash: `#doc=${encoded}&top`, pathname: "/a", search: "" }, history });
  Level.readShareFromLocation({ location: { hash: `#cup=x&doc=${encoded}`, pathname: "/a", search: "" }, history, param: "cup" });
  assert.deepEqual(replaced, ["/#room=racer&view=2", "/a#top", `/a#doc=${encoded}`]);
});

test("a fragment without the parameter is left alone", () => {
  let replaced = null;
  const result = Level.readShareFromLocation({
    location: { hash: "#top", pathname: "/", search: "" },
    history: { replaceState: (_state, _title, url) => { replaced = url; } },
  });
  assert.deepEqual(result, { document: null, error: null });
  assert.equal(replaced, null);
});

test("no fragment yields no document and no error", () => {
  const result = Level.readShareFromLocation({
    location: { hash: "", pathname: "/", search: "" },
    history: { replaceState() {} },
  });
  assert.deepEqual(result, { document: null, error: null });
});

test("shareLink builds a same-origin URL on the web", () => {
  const link = Level.shareLink(sample, {
    location: { protocol: "https:", origin: "https://example.test", pathname: "/games/x" },
  });
  assert.ok(link.startsWith("https://example.test/games/x#doc="));
});

test("shareLink falls back to a supplied base URL off the web", () => {
  const link = Level.shareLink(sample, {
    baseUrl: "https://arcade.test/play",
    location: { protocol: "file:", origin: "null", pathname: "/x.html" },
  });
  assert.ok(link.startsWith("https://arcade.test/play#doc="));
});

test("serialize round-trips through parse so output is always valid", () => {
  const text = Level.serialize({ ...sample, items: [{ x: -1, y: 1 }] });
  assert.deepEqual(JSON.parse(text).items, [{ x: 0, y: 1 }]);
});

test("filename is slugified and extension-stamped", () => {
  assert.equal(Level.filename("My Level!! 2"), "my-level-2.json");
  assert.equal(Level.filename("  "), "test-level.json");
});
