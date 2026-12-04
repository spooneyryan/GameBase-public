// The invariant a bundler-less consumer depends on, and nothing else states.
//
// Pinball Construction Set has no bundler. To build its standalone exported
// player it fetches this package's runtime modules, strips their imports, and
// concatenates them into ONE flat scope inside an IIFE -- the library's modules
// then link to each other by shared top-level names, which is the whole trick.
// Two modules declaring the same top-level name is therefore not a style
// question there: it is `SyntaxError: Identifier 'X' has already been declared`,
// and what ships is an exported player that does not run at all.
//
// That is not hypothetical. `core/history.js` and `core/perf.js` both declared
// `const DEFAULTS`, and the first attempt to have Pinball adopt `createHistory`
// produced exactly that error -- caught only because the adoption was tried.
// Both were renamed; this test is what stops the next one.

import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// tests/ is never shipped or bundled. desktop/ is .cjs wrappers a consumer
// requires as files, never concatenates.
const SKIP_DIRECTORIES = new Set(["tests", "node_modules", "desktop"]);

/**
 * Two names that still clash, neither of which can bite today: no consumer
 * bundles `shmup` together with `core/trig` or with `sfx`, and the games that
 * use `shmup` (Starline) have a bundler and never flatten anything.
 *
 * They are listed rather than fixed because both fixes reach further than a
 * private rename -- `clamp` is part of the published `shmup` surface, and
 * un-duplicating it means `shmup/patterns.js` importing from `shmup/contract.js`
 * and `core/trig.js`, which is a dependency edge worth adding deliberately
 * rather than as a side effect of a test. Recorded in docs/future.md.
 *
 * Adding to this list should feel expensive. Removing from it is free.
 */
const KNOWN_CLASHES = new Set(["TAU", "clamp"]);

const DECLARATION = /^(?:export\s+)?(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm;

async function runtimeModules(directory = ROOT) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      found.push(...await runtimeModules(join(directory, entry.name)));
    } else if (entry.name.endsWith(".js")) {
      found.push(join(directory, entry.name));
    }
  }
  return found;
}

test("no two runtime modules declare the same top-level name", async () => {
  const modules = await runtimeModules();
  assert.ok(modules.length > 10, "the scan should have found the runtime modules");

  const declaredIn = new Map();
  for (const file of modules) {
    const name = relative(ROOT, file).replaceAll("\\", "/");
    const source = await readFile(file, "utf8");
    for (const [, identifier] of source.matchAll(DECLARATION)) {
      if (!declaredIn.has(identifier)) declaredIn.set(identifier, new Set());
      declaredIn.get(identifier).add(name);
    }
  }

  const clashes = [...declaredIn]
    .filter(([identifier, files]) => files.size > 1 && !KNOWN_CLASHES.has(identifier))
    .map(([identifier, files]) => `${identifier} in ${[...files].sort().join(" and ")}`);

  assert.deepEqual(
    clashes,
    [],
    "a flat-scope consumer cannot concatenate these; rename the private one, " +
    "or add it to KNOWN_CLASHES with the reason it cannot bite",
  );
});

test("every name on the known-clash list is really still clashing", async () => {
  // Otherwise the list quietly becomes a lie, and the next person reads it as
  // a statement about the code rather than about the past.
  const modules = await runtimeModules();
  const declaredIn = new Map();
  for (const file of modules) {
    const source = await readFile(file, "utf8");
    for (const [, identifier] of source.matchAll(DECLARATION)) {
      declaredIn.set(identifier, (declaredIn.get(identifier) ?? 0) + 1);
    }
  }
  for (const identifier of KNOWN_CLASHES) {
    assert.ok(
      (declaredIn.get(identifier) ?? 0) > 1,
      `${identifier} no longer clashes -- take it off KNOWN_CLASHES`,
    );
  }
});
