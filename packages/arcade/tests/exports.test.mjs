import assert from "node:assert/strict";
import test from "node:test";

import { createRequire } from "node:module";

// Resolution goes through THIS package's own exports map, via Node's
// self-reference rule: inside a package, its own name resolves against its
// own manifest. That is exactly the path every consumer takes, which makes
// this the test that would have caught the desktop module being unreachable —
// the `./desktop/*.js` pattern appended .js to requests that already end in
// .cjs, so the require.resolve the preload's own comment recommends resolved
// to a file that does not exist. Found by Co-op Breakout's desktop wrapper,
// the module's first packaged consumer.
const require = createRequire(import.meta.url);

test("every documented subpath resolves through the exports map", () => {
  const specifiers = [
    "@ccllc/arcade",
    "@ccllc/arcade/core",
    // Deep imports of .js modules are extensionless BY DESIGN — the `./core/*`
    // pattern appends the .js itself. These two pin that design down.
    "@ccllc/arcade/core/history",
    "@ccllc/arcade/core/library",
    "@ccllc/arcade/core/storage",
    "@ccllc/arcade/core/stick",
    "@ccllc/arcade/editor",
    "@ccllc/arcade/editor/selection",
    "@ccllc/arcade/platform",
    "@ccllc/arcade/platform/display",
    "@ccllc/arcade/platform/music",
    "@ccllc/arcade/skin",
    "@ccllc/arcade/hud",
    "@ccllc/arcade/hud/view",
    "@ccllc/arcade/telemetry",
    "@ccllc/arcade/net",
    "@ccllc/arcade/sfx",
    "@ccllc/arcade/song",
    "@ccllc/arcade/song/tone",
    "@ccllc/arcade/platform/midi",
    "@ccllc/arcade/sprite",
    "@ccllc/arcade/patterns",
    "@ccllc/arcade/patterns/document",
    "@ccllc/arcade/physics",
    "@ccllc/arcade/physics/world",
    "@ccllc/arcade/burst",
    "@ccllc/arcade/burst/frames",
    "@ccllc/arcade/cannon",
    "@ccllc/arcade/cannon/world",
    "@ccllc/arcade/maze",
    "@ccllc/arcade/maze/world",
    "@ccllc/arcade/topdown",
    "@ccllc/arcade/topdown/world",
    "@ccllc/arcade/sprite/assets",
    "@ccllc/arcade/shmup",
    "@ccllc/arcade/runnjump",
    "@ccllc/arcade/runnjump/move",
    "@ccllc/arcade/wheels",
    "@ccllc/arcade/wheels/world",
    "@ccllc/arcade/wheels/terrain",
    "@ccllc/arcade/racing",
    "@ccllc/arcade/racing/world",
    "@ccllc/arcade/racing/track",
    "@ccllc/arcade/render",
    "@ccllc/arcade/render/presenter",
    "@ccllc/arcade/shmup/sprite-document",
    "@ccllc/arcade/shmup/patterns",
    "@ccllc/arcade/deploy",
    "@ccllc/arcade/package.json",
    "@ccllc/arcade/desktop/electron-main.cjs",
    "@ccllc/arcade/desktop/electron-preload.cjs",
  ];
  for (const specifier of specifiers) {
    assert.doesNotThrow(() => require.resolve(specifier), `${specifier} must resolve`);
  }
});
