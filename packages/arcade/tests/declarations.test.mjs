import assert from "node:assert/strict";
import test from "node:test";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

// This package is hand-written JavaScript with hand-written declarations, so
// nothing but this test keeps the two saying the same thing. They had drifted
// twice by 2026-12-12: `runnjump` declared `stepBehaviors` and never exported
// it, so an import of it type-checked and was `undefined` when it ran; and
// `shmup` exported `crossWobble` with no declaration, so a typed consumer
// could not see it. For every entry point in the exports map this compares
// the values the declaration file names with the names the module exports
// when it runs, in both directions. Types and interfaces have nothing at
// runtime and are left out; wildcard subpaths have no declaration of their
// own and are covered by the entry point that re-exports them.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

const entries = [];
for (const [subpath, target] of Object.entries(manifest.exports)) {
  if (subpath.includes("*")) continue;
  const js = typeof target === "string" ? target : (target.import ?? target.default);
  if (typeof js !== "string" || !js.endsWith(".js")) continue;
  const types = typeof target === "object" && target.types ? target.types : js.replace(/\.js$/, ".d.ts");
  entries.push({ subpath, js: resolve(root, js), dts: resolve(root, types) });
}

const program = ts.createProgram(
  entries.filter((e) => existsSync(e.dts)).map((e) => e.dts),
  { noEmit: true, skipLibCheck: true },
);
const checker = program.getTypeChecker();

/** The names a declaration file exports as values, following re-exports. */
function declaredValues(dts) {
  const module = checker.getSymbolAtLocation(program.getSourceFile(dts));
  const names = new Set();
  for (const symbol of checker.getExportsOfModule(module)) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (target.flags & ts.SymbolFlags.Value) names.add(symbol.escapedName.toString());
  }
  return names;
}

test("the exports map has entry points to check", () => {
  assert.ok(entries.length >= 20, `found only ${entries.length}; has the exports map changed shape?`);
});

for (const entry of entries) {
  test(`${entry.subpath}: its declarations and its runtime exports agree`, async () => {
    assert.ok(existsSync(entry.dts), `${entry.subpath} has no declaration file at ${entry.dts}`);
    const runtime = new Set(Object.keys(await import(pathToFileURL(entry.js).href)));
    const declared = declaredValues(entry.dts);
    const missing = [...declared].filter((name) => !runtime.has(name)).sort();
    const undeclared = [...runtime].filter((name) => !declared.has(name)).sort();
    assert.deepEqual(missing, [], `declared but not exported, so importing them gives undefined: ${missing.join(", ")}`);
    assert.deepEqual(undeclared, [], `exported but not declared, so a typed consumer cannot see them: ${undeclared.join(", ")}`);
  });
}
