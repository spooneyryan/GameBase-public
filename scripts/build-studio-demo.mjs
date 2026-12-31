// Bundles the live demos: the @ccllc/studio sprite editors for
// site/studio.html, the bullet-pattern designer for site/patterns.html, the
// sound-effect designer for site/sfx.html, the music designer for
// site/music.html, the construction-set shell for site/shell.html, and the
// rollback lab for site/rollback.html -- plus the
// sound synth's render worker, emitted beside them.
//
// These are the only built artifacts on an otherwise no-build site, and the
// departure is deliberate: @ccllc/studio is React, React needs a bundler, and
// Ryan asked for live demos rather than screenshots. The blast radius is
// contained to exactly those six pages -- every other page keeps opening straight
// off the disk, and this script failing must never take the rest of the site
// with it (which is why build:site runs it first and separately, rather than
// having build-site.mjs swallow it).
//
// Output goes to site/assets/<name>.{js,css}, gitignored. The demos bundle
// the WORKSPACE copy of the packages, not feed versions -- the site
// documents this repository's code, so a demo should break loudly here when
// a package does, not months later when someone bumps a pin.

import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const studioDist = resolve(root, "packages/studio/dist/index.js");

// The demo consumes dist/, same as every real consumer -- bundling straight
// from src/ would let the demo work while the published artifact is broken,
// which is the exact blind spot verifying-against-the-real-package exists to
// close. Build it if it is missing rather than telling the user to.
if (!existsSync(studioDist)) {
  console.log("packages/studio/dist is missing; building it first.");
  execSync("npm run build --workspace @ccllc/studio", { cwd: root, stdio: "inherit" });
}

await build({
  // Named outputs, not bare paths. esbuild derives its output directory from
  // the common base of every entry point, so adding the worker below -- which
  // lives in packages/ rather than site/demo/ -- silently moved all four
  // bundles to site/assets/site/demo/ and broke every page that loads one.
  // Naming each output pins it regardless of where its source sits.
  entryPoints: [
    { in: resolve(root, "site/demo/studio-demo.jsx"), out: "studio-demo" },
    { in: resolve(root, "site/demo/pattern-demo.jsx"), out: "pattern-demo" },
    { in: resolve(root, "site/demo/sfx-demo.jsx"), out: "sfx-demo" },
    // The music designer over a host that owns one song, for site/music.html.
    { in: resolve(root, "site/demo/music-demo.jsx"), out: "music-demo" },
    // The construction-set shell, with the launcher and the smallest
    // complete set wearing it, for site/shell.html.
    { in: resolve(root, "site/demo/shell-demo.jsx"), out: "shell-demo" },
    // The rollback lab is not React and would not need a bundler for that --
    // but it imports @ccllc/coop-testkit, which is a bare specifier a browser
    // cannot resolve, and that package imports @ccllc/coop in turn. Bundling
    // is the cheap answer; an import map would need three entries kept in
    // step with the staging script, for a page that already sits behind the
    // build the three demos require.
    { in: resolve(root, "site/demo/coop-demo.js"), out: "coop-demo" },
    // The sound-effect synth's render worker, emitted beside the bundles
    // rather than into them.
    //
    // `createSfxRenderer` starts it with `new URL("./worker.js",
    // import.meta.url)`, which esbuild leaves alone -- it rewrites neither the
    // specifier nor `import.meta.url`, so at runtime that resolves relative to
    // the BUNDLE, i.e. site/assets/worker.js. Emitting it under exactly that
    // name puts a real file there. Without this the demo still works and still
    // sounds identical, because the renderer falls back to this thread when
    // the worker will not start -- it just does the one thing the worker was
    // added to avoid, silently, which is the worst way for it to fail.
    { in: resolve(root, "packages/arcade/sfx/worker.js"), out: "worker" },
  ],
  outdir: resolve(root, "site/assets"),
  bundle: true,
  format: "esm",
  jsx: "automatic",
  // Production React: without this, the development build ships -- three times
  // the bytes and a console that scolds the visitor about dev mode.
  define: { "process.env.NODE_ENV": '"production"' },
  minify: true,
  sourcemap: false,
  logLevel: "info",
});
