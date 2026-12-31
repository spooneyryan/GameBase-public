// The machine-readable catalog for the GameBase Project Builder.
//
// Package identity comes from the package manifests. The curated data here is
// what a manifest cannot express: user-facing capabilities, architectural
// prerequisites, caveats, evidence, and ownership of future generator recipes
// and demos. The wizard, CLI, report, and tests must all load this same object.

import { access, readFile } from "node:fs/promises";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export class CatalogError extends Error {
  constructor(errors) {
    super("Invalid project-builder catalog:\n- " + errors.join("\n- "));
    this.name = "CatalogError";
    this.errors = errors;
  }
}

export const GROUPS = [
  {
    id: "foundation",
    label: "Browser foundation",
    description: "Reusable runtime capabilities for browser games of any genre.",
  },
  {
    id: "genres",
    label: "Genre foundations",
    description: "Headless simulations that define how a kind of game behaves.",
  },
  {
    id: "multiplayer",
    label: "Multiplayer",
    description: "Determinism, co-op sessions, rollback, replay, and spectating.",
  },
  {
    id: "authoring",
    label: "Authoring",
    description: "React surfaces for creating the documents the runtime consumes.",
  },
];

export const REQUIREMENTS = [
  {
    id: "runtime:browser",
    kind: "runtime",
    label: "Browser runtime",
    description: "The generated project runs in a browser.",
  },
  {
    id: "shell:bundler",
    kind: "shell",
    label: "JavaScript bundler",
    description: "Bare package imports are resolved by a build tool such as Vite.",
  },
  {
    id: "shell:plain-esm",
    kind: "shell",
    label: "Plain browser modules",
    description: "The project uses import maps and stages package files without bundling.",
  },
  {
    id: "language:typescript",
    kind: "language",
    label: "TypeScript",
    description: "Source is typechecked and compiled before it runs.",
  },
  {
    id: "ui:react>=19",
    kind: "dependency",
    label: "React 19 or newer",
    description: "The generated host owns one React 19+ installation.",
    npm: [
      { name: "react", range: ">=19" },
      { name: "react-dom", range: ">=19" },
    ],
  },
  {
    id: "tool:node>=22.13",
    kind: "tool",
    label: "Node.js 22.13 or newer",
    description: "Matches the engine floor declared by every npm package in this repository.",
  },
  {
    id: "tool:dotnet>=10",
    kind: "tool",
    label: ".NET 10 SDK",
    description: "Required to build and run the current CCLLC.Coop.Relay host.",
  },
];

export const SHELLS = [
  {
    id: "vite-ts",
    label: "TypeScript + Vite",
    status: "first",
    automaticPriority: 10,
    provides: [
      "runtime:browser",
      "shell:bundler",
      "language:typescript",
      "tool:node>=22.13",
    ],
    description: "The first supported shell and the shape already exercised by templates/game.",
  },
  {
    id: "plain-esm",
    label: "Plain browser modules",
    status: "available",
    automaticPriority: 0,
    provides: [
      "runtime:browser",
      "shell:plain-esm",
      "tool:node>=22.13",
    ],
    description: "No bundler: an import map points at a staged copy of the arcade runtime.",
  },
];

// Where a generated project gets GameBase from. The feed is the published
// route and stays the default for automation. The clone is for anyone holding
// this repository and nothing else: the project LINKS the checkout by path --
// `file:` dependencies and a `<Compile Include>` of the relay -- so there is
// still exactly one copy of the source. A generated project never receives a
// copy of a package; the README's "neither game vendors it" is why.
export const PACKAGE_ORIGINS = [
  {
    id: "feed",
    label: "The package feed",
    summary: "Install the published versions from the private Azure Artifacts feed. This machine needs access to it.",
  },
  {
    id: "clone",
    label: "This clone",
    summary: "Link the packages straight from this checkout. No feed and no sign-in; the project needs this folder to stay where it is.",
  },
];

export const CAVEATS = [
  {
    id: "feed.private",
    level: "required",
    kind: "setup",
    text: "GameBase packages come from the private Azure Artifacts feed. Generated config contains routes, never credentials.",
    when: { packagesFrom: "feed" },
    evidence: ["docs/CONSUMING.md"],
  },
  {
    id: "packages.clone",
    level: "required",
    kind: "setup",
    text: "GameBase is linked from the local clone by path: not copied, and not installed from a feed. The project works only while that folder stays where it is, and pulling there updates it.",
    when: { packagesFrom: "clone" },
    evidence: ["docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed"],
  },
  {
    id: "packages.clone-build",
    level: "required",
    kind: "setup",
    text: "@ccllc/coop, @ccllc/coop-testkit and @ccllc/studio are compiled, and a link sees only what the clone has built. Run npm install and npm run build:npm in the clone once, and again after every pull.",
    when: { packagesFrom: "clone" },
    evidence: ["docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed"],
  },
  {
    id: "arcade.no-bundler",
    level: "important",
    kind: "tooling",
    text: "Without a bundler, the browser needs an import map and a step that copies installed arcade files into the served tree.",
    when: { shell: "plain-esm" },
    evidence: ["docs/CONSUMING.md#step-4--if-your-game-has-no-bundler"],
  },
  {
    id: "genres.headless",
    level: "important",
    kind: "architecture",
    text: "Genre modules simulate but draw nothing. Rendering stays outside the deterministic step and belongs to the game.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "audio.user-gesture",
    level: "important",
    kind: "browser",
    text: "Browsers may not start audio until a user gesture; the demo must make that boundary visible.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "sfx.worker",
    level: "important",
    kind: "deployment",
    text: "The SFX render worker must be emitted beside the consumer bundle and verified instead of silently relying on the main-thread fallback.",
    // Not the journal, where this was learned: evidence is read from disk when
    // the catalog loads, and the public copy does not hold the journal.
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "music.assets",
    level: "important",
    kind: "assets",
    text: "The music demo composes its two loops in the page so no audio files ship with the project. A real game supplies its own files (MP3, OGG, WAV, M4A/AAC, FLAC) and passes their URLs as tracks.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "physics.headless",
    level: "important",
    kind: "architecture",
    text: "The physics world simulates but draws nothing. Read world.bodies after each fixed step and render them yourself; drive sounds and effects from drained events, never from inside the step.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "physics.contract",
    level: "important",
    kind: "versioning",
    text: "Rigid-body physics needs the @ccllc/arcade version that carries the physics module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "burst.contract",
    level: "important",
    kind: "versioning",
    text: "The explosion designer needs the @ccllc/arcade version that carries the burst module, so this selection raises the generated dependency floor and accepts that version dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "burst.presentation",
    level: "important",
    kind: "architecture",
    text: "Bursts are presentation: fire them from drained events outside the deterministic step, never from inside it. They may differ between two players and that is intended.",
    evidence: ["packages/arcade/README.md", "AGENTS.md"],
  },
  {
    id: "hud.contract",
    level: "important",
    kind: "versioning",
    text: "The HUD designer needs the @ccllc/arcade version that carries the hud module, so this selection raises the generated dependency floor and accepts that version dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "hud.presentation",
    level: "important",
    kind: "architecture",
    text: "A HUD is presentation: mount it over the canvas and feed it from the render pass after each step, never from inside the deterministic step. It reads state and writes nothing back, and its author CSS is scoped to a shadow root.",
    evidence: ["packages/arcade/README.md", "AGENTS.md"],
  },
  {
    id: "cannon.contract",
    level: "important",
    kind: "versioning",
    text: "The cannon genre needs the @ccllc/arcade version that carries the cannon module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md", "docs/CANNON.md"],
  },
  {
    id: "maze.contract",
    level: "important",
    kind: "versioning",
    text: "The maze genre needs the @ccllc/arcade version that carries the maze module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md", "docs/MAZE.md"],
  },
  {
    id: "topdown.contract",
    level: "important",
    kind: "versioning",
    text: "The top-down genre needs the @ccllc/arcade version that carries the topdown module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md", "docs/TOPDOWN.md"],
  },
  {
    id: "wheels.contract",
    level: "important",
    kind: "versioning",
    text: "The rover and stunt-bike genres need the @ccllc/arcade version that carries the wheels module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md", "docs/WHEELS.md"],
  },
  {
    id: "wheels.heightfield",
    level: "note",
    kind: "capability",
    text: "The ground is a heightfield: a line whose x always increases. Ramps, craters, gaps and jumps of any size are expressible; overhangs and loops are not.",
    evidence: ["docs/WHEELS.md", "packages/arcade/wheels/terrain.js"],
  },
  {
    id: "racing.contract",
    level: "important",
    kind: "versioning",
    text: "The RC circuit and tabletop racing genres need the @ccllc/arcade version that carries the racing module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md", "docs/RACING.md"],
  },
  {
    id: "racing.route",
    level: "note",
    kind: "capability",
    text: "A track is a route: one closed centreline with a width at each node, and everything else laid over it. Crossings are junctions on one level; there are no bridges. The computer's cars are part of the deterministic simulation, so they cost nothing to keep in sync.",
    evidence: ["docs/RACING.md", "packages/arcade/racing/track.js"],
  },
  {
    id: "studio.shell-keys",
    level: "important",
    kind: "integration",
    text: "The shell's keys listen on the window. A set alone on its page needs nothing more; a page with anything else on it passes useShellKeymap an `enabled` flag. Keep a test that keymapConflicts over the whole table is empty, so a key of the set's own never shadows a shared one.",
    evidence: ["docs/SHELL.md", "packages/studio/README.md#the-shell"],
  },
  {
    id: "sprites.image-bytes",
    level: "note",
    kind: "capability",
    text: "A full-resolution image asset carries its pixels as a base64 data URL inside the document. That saves and opens as a FILE at any size, but a document over the share cap cannot become a share link \u2014 the cap governs links only. Pixel-grid and vector sprites are unaffected.",
    evidence: ["packages/arcade/sprite/assets.js", "packages/arcade/sprite/document.js"],
  },
  {
    id: "scores.contract",
    level: "important",
    kind: "versioning",
    text: "The high-score board needs the @ccllc/arcade version that carries the scores module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "music.contract",
    level: "important",
    kind: "versioning",
    text: "Background music needs the @ccllc/arcade version that carries the music module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "song.contract",
    level: "important",
    kind: "versioning",
    text: "Designed music and MIDI files need the @ccllc/arcade version that carries the song module, so this selection raises the generated dependency floor and accepts that version's dev-channel prereleases until its stable release exists.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "midi.tones",
    level: "important",
    kind: "capability",
    text: "A MIDI file says which key and how hard, and nothing about the sound. It is played on eighteen built-in synth tones chosen by General MIDI family, so it sounds like a chip tune of itself, not like a sound module; pass tones to choose instruments. Pitch bend and pan are ignored, and General MIDI's sound-effect programmes are left out.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "midi.browser",
    level: "important",
    kind: "browser",
    text: "A MIDI keyboard reaches the page through Web MIDI, which needs a secure origin (https or localhost), the user's permission, and a browser that has it; Safari does not. The on-screen and typing keyboards need none of that.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "telemetry.opt-in",
    level: "important",
    kind: "operations",
    text: "Telemetry is off until an endpoint is configured and requires an explicit privacy and retention decision.",
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "studio.react-bundler",
    level: "required",
    kind: "tooling",
    text: "Studio requires React 19 or newer and a bundler; it is not supported by the plain-ESM shell.",
    evidence: ["packages/studio/README.md#what-a-host-needs"],
  },
  {
    id: "studio.styles",
    level: "required",
    kind: "integration",
    text: "Import @ccllc/studio/styles.css exactly once in the host.",
    evidence: ["packages/studio/README.md#use"],
  },
  {
    id: "studio.persistence",
    level: "important",
    kind: "ownership",
    text: "Studio edits a copy and returns it through callbacks. The generated host remains responsible for persistence.",
    evidence: ["packages/studio/README.md#use"],
  },
  {
    id: "coop.deterministic",
    level: "required",
    kind: "architecture",
    text: "Co-op requires a deterministic fixed-timestep simulation over quantized inputs before networking is added.",
    evidence: ["docs/DETERMINISM.md", "packages/coop/README.md"],
  },
  {
    id: "coop.version-family",
    level: "required",
    kind: "versioning",
    text: "The co-op client and relay must use the same GameBase version family or they intentionally refuse to pair.",
    evidence: ["packages/coop/README.md", "packages/relay/README.md"],
  },
  {
    id: "coop.dotnet10",
    level: "required",
    kind: "tooling",
    text: "The current relay host targets .NET 10.",
    evidence: ["Directory.Build.props", "templates/game/host/Host.csproj"],
  },
  {
    id: "coop.two-player",
    level: "informational",
    kind: "scope",
    text: "The current session and relay product deliberately support two players per match.",
    evidence: ["packages/coop/README.md"],
  },
  {
    id: "testkit.development-only",
    level: "required",
    kind: "dependency",
    text: "@ccllc/coop-testkit is a devDependency and must never enter the production bundle.",
    evidence: ["packages/coop-testkit/README.md"],
  },
  {
    id: "spectate.join-early",
    level: "important",
    kind: "behavior",
    text: "A spectator must join early because the relay does not retain the input history needed to reconstruct an old match.",
    evidence: ["packages/coop/README.md#ccllccoopspectate"],
  },
  {
    id: "replay.unbounded",
    level: "important",
    kind: "storage",
    text: "Whole-match recording is opt-in because its input streams grow for the duration of the match.",
    evidence: ["packages/coop/README.md#ccllccoopreplay"],
  },
  {
    id: "virtual-path.relative",
    level: "important",
    kind: "deployment",
    text: "Generated asset and WebSocket URLs stay relative so the project works below a virtual directory.",
    evidence: ["templates/game/src/main.ts", "templates/game/vite.config.ts"],
  },
];

export const PACKAGE_SOURCES = [
  {
    id: "npm:@ccllc/arcade",
    ecosystem: "npm",
    manifest: "packages/arcade/package.json",
    defaultInstallRole: "runtime",
    allowedInstallRoles: ["runtime"],
    caveats: ["feed.private", "packages.clone", "arcade.no-bundler"],
  },
  {
    id: "npm:@ccllc/coop",
    ecosystem: "npm",
    manifest: "packages/coop/package.json",
    defaultInstallRole: "runtime",
    allowedInstallRoles: ["runtime"],
    caveats: ["feed.private", "packages.clone", "packages.clone-build"],
  },
  {
    id: "npm:@ccllc/coop-testkit",
    ecosystem: "npm",
    manifest: "packages/coop-testkit/package.json",
    defaultInstallRole: "development",
    allowedInstallRoles: ["development"],
    caveats: ["feed.private", "packages.clone", "packages.clone-build", "testkit.development-only"],
  },
  {
    id: "npm:@ccllc/studio",
    ecosystem: "npm",
    manifest: "packages/studio/package.json",
    defaultInstallRole: "runtime",
    allowedInstallRoles: ["runtime"],
    caveats: [
      "feed.private",
      "packages.clone",
      "packages.clone-build",
      "studio.react-bundler",
      "studio.styles",
      "studio.persistence",
    ],
  },
  {
    id: "nuget:CCLLC.Coop.Relay",
    ecosystem: "nuget",
    manifest: "packages/relay/CCLLC.Coop.Relay.csproj",
    versionSource: "Directory.Build.props",
    defaultInstallRole: "server",
    allowedInstallRoles: ["server"],
    // What a project linked to the clone compiles in place of the package.
    // Named rather than globbed: a built clone holds generated .cs files
    // under obj/, and a glob would compile those into the game's host.
    sourceFiles: ["Relay.cs"],
    caveats: ["feed.private", "packages.clone", "coop.version-family", "coop.dotnet10"],
  },
];

// `minVersion` raises the generated dependency floor when a feature needs a
// newer package contract than the current stable release carries. Most
// features omit it and ride the major-version range.
const assignment = (id, role, minVersion) => (minVersion ? { id, role, minVersion } : { id, role });
const recipe = (id) => ({ id, status: "available" });
const demo = (id, sources = []) => ({
  id,
  status: "generated",
  sources,
});

export const FEATURES = [
  {
    id: "arcade.foundation",
    group: "foundation",
    label: "Game loop and display",
    summary: "A fixed-timestep loop, canvas sizing, presentation, lifecycle, and performance monitoring.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["runtime:browser", "tool:node>=22.13"],
    incompatibleWith: [],
    caveats: ["virtual-path.relative"],
    recipe: recipe("arcade-foundation"),
    demo: demo("game-loop"),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.input",
    group: "foundation",
    label: "Keyboard, gamepad, touch, and twin-stick input",
    summary: "One action and stick model spanning physical and virtual controls.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-input"),
    demo: demo("input-controls"),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.settings",
    group: "foundation",
    label: "Settings and resilient storage",
    summary: "Schema-driven settings, migration, live application, and memory fallback.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-settings"),
    demo: demo("settings"),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.scores",
    group: "foundation",
    label: "High-score board",
    summary: "A persistent top-N table with the cabinet rules: ties under the earlier entry, rank known before the initials prompt.",
    supportedShells: ["vite-ts", "plain-esm"],
    // defineScoreboard first ships in 2.0.6: it was written while 2.0.5 was
    // releasing in a parallel session, so the floor chases the line it
    // actually lands in rather than the one it was written against.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.6")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["scores.contract"],
    recipe: recipe("arcade-scores"),
    demo: demo("high-scores", ["packages/arcade/core/scores.js", "packages/arcade/tests/scores.test.mjs"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.documents",
    group: "foundation",
    label: "Documents and libraries",
    summary: "Versioned files, migration, share links, download, and named reusable components.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-documents"),
    demo: demo("documents"),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.skins",
    group: "foundation",
    label: "Skins",
    summary: "Validated visual tokens shared by DOM chrome and canvas drawing.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-skins"),
    demo: demo("skins", ["site/assets/skin-demo.js", "site/skins.html"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.sfx",
    group: "foundation",
    label: "Runtime sound effects",
    summary: "Versioned synthesized effects, cached playback, WAV rendering, and no asset pipeline.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["audio.user-gesture", "sfx.worker"],
    recipe: recipe("arcade-sfx"),
    demo: demo("sound-effects", ["site/demo/sfx-demo.jsx", "site/sfx.html"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.music",
    group: "foundation",
    label: "Background music",
    summary: "Recorded tracks assigned per level, with crossfades, looping, volume, and next-piece hand-off.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createMusic first shipped in 2.0.3, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.3")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["audio.user-gesture", "music.assets", "music.contract"],
    recipe: recipe("arcade-music"),
    demo: demo("background-music", ["packages/arcade/platform/music.js", "packages/arcade/tests/music.test.mjs"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.song",
    group: "foundation",
    label: "Designed music",
    summary: "Songs as documents: synth tones, tracks, patterns and clips, rendered to a seamless loop or streamed live, with MIDI file import and export.",
    supportedShells: ["vite-ts", "plain-esm"],
    // The song module first ships in 2.0.58, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.58")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["audio.user-gesture", "song.contract"],
    recipe: recipe("arcade-song"),
    demo: demo("designed-music", ["site/demo/music-demo.jsx", "site/music.html"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.midi",
    group: "foundation",
    label: "MIDI file player",
    summary: "Play a Standard MIDI File through the built-in synth: load, play, pause, seek and loop, with no audio assets, no designer and no React.",
    supportedShells: ["vite-ts", "plain-esm"],
    // parseMidi and createMidiPlayer first ship in 2.0.58, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.58")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["audio.user-gesture", "midi.tones", "song.contract"],
    recipe: recipe("arcade-midi"),
    demo: demo("midi-player", ["site/assets/midi-demo.js", "site/music.html"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.physics",
    group: "foundation",
    label: "Rigid-body physics",
    summary: "Boxes and circles that stack, topple, bounce, sleep, and get launched by explosions.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createPhysicsWorld first shipped in 2.0.4, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.4")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["physics.headless", "physics.contract"],
    recipe: recipe("arcade-physics"),
    demo: demo("cannon-crates", ["packages/arcade/physics/world.js", "packages/arcade/tests/physics.test.mjs"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.burst",
    group: "foundation",
    label: "Explosion designer",
    summary: "Designed explosions: a document, presets, and one frame drawn smooth, pixel-snapped, baked to a sheet, or exported as SVG.",
    supportedShells: ["vite-ts", "plain-esm"],
    // The burst module first ships in 2.0.8, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.8")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["burst.contract", "burst.presentation"],
    recipe: recipe("arcade-burst"),
    demo: demo("explosion-designer", ["packages/arcade/burst/frames.js", "packages/arcade/tests/burst.test.mjs"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.hud",
    group: "foundation",
    label: "HUD designer",
    summary: "Score, lives, time, bars and text as a document: readouts in seven slots, style tokens, and the author's own CSS over published hooks.",
    supportedShells: ["vite-ts", "plain-esm"],
    // The hud module first ships in 2.0.25, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.25")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["hud.contract", "hud.presentation"],
    recipe: recipe("arcade-hud"),
    demo: demo("hud-designer", ["packages/arcade/hud/view.js", "packages/arcade/tests/hud.test.mjs"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "arcade.render",
    group: "foundation",
    label: "Pixel presentation and caches",
    summary: "Present an original-engine framebuffer through reusable scanline, LCD or CRT-tube effects, plus cached layers, tilemaps, and sprite baking.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createPixelPresenter first ships in 2.0.6; the demo's crt filter first
    // ships in 2.0.18, so the floor follows the newest contract the recipe uses.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.18")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-render"),
    demo: demo("pixel-presentation", ["packages/arcade/render/presenter.js", "packages/arcade/tests/presenter.test.mjs"]),
    evidence: ["packages/arcade/render/index.js", "packages/arcade/README.md"],
  },
  {
    id: "arcade.patterns",
    group: "foundation",
    label: "Bullet-pattern runtime",
    summary: "Versioned, reusable projectile patterns with deterministic advancement.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: [],
    recipe: recipe("arcade-patterns"),
    demo: demo("bullet-pattern-runtime", ["site/assets/playground.js", "site/playground.html"]),
    evidence: ["packages/arcade/patterns/index.js"],
  },
  {
    id: "arcade.telemetry",
    group: "foundation",
    label: "Telemetry",
    summary: "Opt-in buffered reporting for runtime events and performance changes.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.foundation"],
    incompatibleWith: [],
    caveats: ["telemetry.opt-in"],
    recipe: recipe("arcade-telemetry"),
    demo: demo("telemetry"),
    evidence: ["packages/arcade/README.md", "scripts/telemetry-receiver.mjs"],
  },
  {
    id: "genre.shmup",
    group: "genres",
    label: "Scrolling shooter",
    summary: "A deterministic headless world for levels, formations, weapons, damage, and replay.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: [
      "feature:arcade.input",
      "feature:arcade.patterns",
      "feature:arcade.render",
    ],
    incompatibleWith: [],
    caveats: ["genres.headless"],
    recipe: recipe("genre-shmup"),
    demo: demo("scrolling-shooter", ["site/assets/playground.js", "site/playground.html"]),
    evidence: ["packages/arcade/README.md"],
  },
  {
    id: "genre.runnjump",
    group: "genres",
    label: "2DRunNJump platformer",
    summary: "A deterministic headless platformer stage, campaign, actors, tiles, and replay.",
    supportedShells: ["vite-ts", "plain-esm"],
    packages: [assignment("npm:@ccllc/arcade", "runtime")],
    requires: ["feature:arcade.input", "feature:arcade.render"],
    incompatibleWith: [],
    caveats: ["genres.headless"],
    recipe: recipe("genre-runnjump"),
    demo: demo("runnjump", ["site/assets/runnjump-demo.js", "site/runnjump.html"]),
    evidence: ["packages/arcade/README.md", "docs/PLATFORMER.md"],
  },
  {
    id: "genre.cannon",
    group: "genres",
    label: "Cannon siege",
    summary: "A deterministic artillery round over the rigid-body world: materials, damage, targets, shots, turns, and score.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createSiege first ships in 2.0.4, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.4")],
    requires: ["feature:arcade.physics", "feature:arcade.input"],
    incompatibleWith: [],
    caveats: ["genres.headless", "cannon.contract"],
    recipe: recipe("genre-cannon"),
    demo: demo("cannon-siege", ["packages/arcade/cannon/world.js", "packages/arcade/tests/cannon.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/CANNON.md"],
  },
  {
    id: "genre.maze",
    group: "genres",
    label: "Maze bomber",
    summary: "A deterministic grid round: corridors, bombs, chains, authored drops, rule-driven enemies, versus or co-op.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createMaze first ships in 2.0.4, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.4")],
    requires: ["feature:arcade.input"],
    incompatibleWith: [],
    caveats: ["genres.headless", "maze.contract"],
    recipe: recipe("genre-maze"),
    demo: demo("maze-arena", ["packages/arcade/maze/world.js", "packages/arcade/tests/maze.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/MAZE.md"],
  },
  {
    id: "genre.topdown",
    group: "genres",
    label: "Top-down action",
    summary: "A deterministic dungeon, crawl or horde: rooms and doors, melee arcs, spells, seeded dice, and both camera models.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createRun first ships in 2.0.6, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.6")],
    requires: ["feature:arcade.input", "feature:arcade.patterns"],
    incompatibleWith: [],
    caveats: ["genres.headless", "topdown.contract"],
    recipe: recipe("genre-topdown"),
    demo: demo("topdown-dungeon", ["packages/arcade/topdown/world.js", "packages/arcade/tests/topdown.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/TOPDOWN.md"],
  },
  {
    id: "genre.patrol",
    group: "genres",
    label: "Moon rover patrol",
    summary: "A deterministic bumpy course: a sprung rover whose wheels move independently of its body, craters to jump, two guns, waves, lives and a clock.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createRide first ships in 2.0.9, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.9")],
    requires: ["feature:arcade.input", "feature:arcade.render"],
    incompatibleWith: [],
    caveats: ["genres.headless", "wheels.contract", "wheels.heightfield"],
    recipe: recipe("genre-patrol"),
    demo: demo("moon-rover", ["packages/arcade/wheels/world.js", "packages/arcade/tests/wheels.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/WHEELS.md"],
  },
  {
    id: "genre.trials",
    group: "genres",
    label: "Stunt bike trials",
    summary: "The same rig at speed: vector ramps, real suspension and tyres, throttle-and-brake air control, big jumps, checkpoints and a landing angle that decides the run.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createRide first ships in 2.0.9, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.9")],
    requires: ["feature:arcade.input", "feature:arcade.render"],
    incompatibleWith: [],
    caveats: ["genres.headless", "wheels.contract", "wheels.heightfield"],
    recipe: recipe("genre-trials"),
    demo: demo("trials-bike", ["packages/arcade/wheels/vehicle.js", "packages/arcade/tests/wheels.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/WHEELS.md"],
  },
  {
    id: "genre.circuit",
    group: "genres",
    label: "RC circuit racer",
    summary: "A deterministic top-down lap race: walled circuit, ramps over pits, zippers, oil and puddles, missiles and bombs, pickups and upgrades, and a computer field that drives itself.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createRace first ships in 2.0.40, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.40")],
    requires: ["feature:arcade.input"],
    incompatibleWith: [],
    caveats: ["genres.headless", "racing.contract", "racing.route"],
    recipe: recipe("genre-circuit"),
    demo: demo("rc-circuit", ["packages/arcade/racing/world.js", "packages/arcade/tests/racing.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/RACING.md"],
  },
  {
    id: "genre.tabletop",
    group: "genres",
    label: "Tabletop micro racer",
    summary: "The same race engine on a household table: tiny cars, an open route whose edge is a drop, jumps between table leaves, pushable clutter, and a shared-screen head-to-head where falling out of view loses the round.",
    supportedShells: ["vite-ts", "plain-esm"],
    // createRace first ships in 2.0.40, so this feature raises the floor.
    packages: [assignment("npm:@ccllc/arcade", "runtime", "2.0.40")],
    requires: ["feature:arcade.input"],
    incompatibleWith: [],
    caveats: ["genres.headless", "racing.contract", "racing.route"],
    recipe: recipe("genre-tabletop"),
    demo: demo("tabletop-racer", ["packages/arcade/racing/driver.js", "packages/arcade/tests/racing.test.mjs"]),
    evidence: ["packages/arcade/README.md", "docs/RACING.md"],
  },
  {
    id: "coop.determinism",
    group: "multiplayer",
    label: "Determinism kit",
    summary: "Seeded randomness, fingerprints, input packing, quantization, and portable WebSocket URLs.",
    supportedShells: ["vite-ts"],
    packages: [assignment("npm:@ccllc/coop", "runtime")],
    requires: ["runtime:browser", "tool:node>=22.13"],
    incompatibleWith: [],
    caveats: ["coop.deterministic"],
    recipe: recipe("coop-determinism"),
    demo: demo("deterministic-simulation", ["templates/game/src/sim.ts", "templates/game/tests/sim.test.mjs"]),
    evidence: ["packages/coop/README.md#ccllccoopdeterminism"],
  },
  {
    id: "coop.session",
    group: "multiplayer",
    label: "Two-player co-op and relay",
    summary: "A browser lockstep session, .NET relay host, and the required bad-link test harness.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/coop", "runtime"),
      assignment("nuget:CCLLC.Coop.Relay", "server"),
      assignment("npm:@ccllc/coop-testkit", "development"),
    ],
    requires: [
      "feature:coop.determinism",
      "tool:dotnet>=10",
      "shell:bundler",
    ],
    incompatibleWith: ["shell:plain-esm"],
    caveats: [
      "coop.deterministic",
      "coop.version-family",
      "coop.dotnet10",
      "coop.two-player",
      "testkit.development-only",
      "virtual-path.relative",
    ],
    recipe: recipe("coop-session"),
    demo: demo("coop", [
      "templates/game",
      "examples/air-hockey/game.ts",
      "site/demo/coop-pong.js",
      "site/demo/coop-demo.js",
    ]),
    evidence: ["packages/coop/README.md", "packages/relay/README.md", "packages/coop-testkit/README.md"],
  },
  {
    id: "coop.rollback",
    group: "multiplayer",
    label: "Rollback",
    summary: "Immediate local input with snapshot, prediction, rewind, and re-simulation.",
    supportedShells: ["vite-ts"],
    packages: [assignment("npm:@ccllc/coop", "runtime")],
    requires: ["feature:coop.session"],
    incompatibleWith: [],
    caveats: ["coop.deterministic"],
    recipe: recipe("coop-rollback"),
    demo: demo("rollback", ["site/demo/coop-pong.js", "site/demo/coop-demo.js", "site/rollback.html"]),
    evidence: ["packages/coop/README.md"],
  },
  {
    id: "coop.replay",
    group: "multiplayer",
    label: "Match recording and replay",
    summary: "Record input streams, reproduce a match, and locate the first divergent tick.",
    supportedShells: ["vite-ts"],
    packages: [assignment("npm:@ccllc/coop", "runtime")],
    requires: ["feature:coop.session"],
    incompatibleWith: [],
    caveats: ["replay.unbounded"],
    recipe: recipe("coop-replay"),
    demo: demo("match-replay"),
    evidence: ["packages/coop/README.md#ccllccoopreplay"],
  },
  {
    id: "coop.spectate",
    group: "multiplayer",
    label: "Spectating",
    summary: "A read-only third client that runs the same simulation from both input streams.",
    supportedShells: ["vite-ts"],
    packages: [assignment("npm:@ccllc/coop", "runtime")],
    requires: ["feature:coop.session"],
    incompatibleWith: [],
    caveats: ["spectate.join-early"],
    recipe: recipe("coop-spectate"),
    demo: demo("spectating"),
    evidence: ["packages/coop/README.md#ccllccoopspectate"],
  },
  {
    id: "studio.sprites",
    group: "authoring",
    label: "Pixel, image and vector sprite editors",
    summary: "React editors for all three sprite kinds \u2014 a pixel grid, a full-resolution picture, and shapes \u2014 with png/jpg/gif/webp import, palette quantization, file I/O and a shared runtime renderer.",
    supportedShells: ["vite-ts"],
    // The image asset kind, the GIF decoder and the quantizer first ship in
    // 2.0.9, so this feature raises the floor.
    packages: [
      assignment("npm:@ccllc/studio", "runtime", "2.0.9"),
      assignment("npm:@ccllc/arcade", "runtime", "2.0.9"),
    ],
    requires: ["feature:arcade.documents", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence", "sprites.image-bytes"],
    recipe: recipe("studio-sprites"),
    demo: demo("sprite-editors", ["site/demo/studio-demo.jsx", "site/studio.html"]),
    evidence: ["packages/studio/README.md"],
  },
  {
    id: "studio.animations",
    group: "authoring",
    label: "Animation editor",
    summary: "A React timeline over the shared animation document.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/studio", "runtime"),
      assignment("npm:@ccllc/arcade", "runtime"),
    ],
    requires: ["feature:studio.sprites"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence"],
    recipe: recipe("studio-animations"),
    demo: demo("animation-editor", ["site/demo/studio-demo.jsx"]),
    evidence: ["packages/studio/src/AnimationStudio.tsx", "packages/studio/README.md"],
  },
  {
    id: "studio.tilesets",
    group: "authoring",
    label: "Tileset editor",
    summary: "A React editor for tile collision shapes and flags used by 2DRunNJump.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/studio", "runtime"),
      assignment("npm:@ccllc/arcade", "runtime"),
    ],
    requires: ["feature:genre.runnjump", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence"],
    recipe: recipe("studio-tilesets"),
    demo: demo("tileset-editor", ["site/demo/studio-demo.jsx"]),
    evidence: ["packages/studio/src/TilesetStudio.tsx", "docs/PLATFORMER.md"],
  },
  {
    id: "studio.patterns",
    group: "authoring",
    label: "Bullet-pattern designer",
    summary: "A React designer whose preview runs the same pattern engine as the game.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/studio", "runtime"),
      assignment("npm:@ccllc/arcade", "runtime"),
    ],
    requires: ["feature:arcade.patterns", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence"],
    recipe: recipe("studio-patterns"),
    demo: demo("pattern-designer", ["site/demo/pattern-demo.jsx", "site/patterns.html"]),
    evidence: ["packages/studio/README.md#the-pattern-designer"],
  },
  {
    id: "studio.sfx",
    group: "authoring",
    label: "Sound-effect designer",
    summary: "A React designer for authoring, auditioning, importing, exporting, and rendering SFX documents.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/studio", "runtime"),
      assignment("npm:@ccllc/arcade", "runtime"),
    ],
    requires: ["feature:arcade.sfx", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: [
      "studio.react-bundler",
      "studio.styles",
      "studio.persistence",
      "audio.user-gesture",
      "sfx.worker",
    ],
    recipe: recipe("studio-sfx"),
    demo: demo("sfx-designer", ["site/demo/sfx-demo.jsx", "site/sfx.html"]),
    evidence: ["packages/studio/README.md#the-sound-effect-designer"],
  },
  {
    id: "studio.music",
    group: "authoring",
    label: "Music designer",
    summary: "A React sequencer: a timeline of clips, a piano roll, a tone designer, and a keyboard played from the screen, the typing keys or a MIDI keyboard.",
    supportedShells: ["vite-ts"],
    // MusicStudio and the song module it edits both first ship in 2.0.58.
    packages: [
      assignment("npm:@ccllc/studio", "runtime", "2.0.58"),
      assignment("npm:@ccllc/arcade", "runtime", "2.0.58"),
    ],
    requires: ["feature:arcade.song", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: [
      "studio.react-bundler",
      "studio.styles",
      "studio.persistence",
      "audio.user-gesture",
      "song.contract",
      "midi.browser",
    ],
    recipe: recipe("studio-music"),
    demo: demo("music-designer", ["site/demo/music-demo.jsx", "site/music.html"]),
    evidence: ["packages/studio/README.md#the-music-designer"],
  },
  {
    id: "studio.fields",
    group: "authoring",
    label: "Schema-driven property fields",
    summary: "React field rows and panels over the arcade field-schema contract.",
    supportedShells: ["vite-ts"],
    packages: [
      assignment("npm:@ccllc/studio", "runtime"),
      assignment("npm:@ccllc/arcade", "runtime"),
    ],
    requires: ["feature:arcade.foundation", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence"],
    recipe: recipe("studio-fields"),
    demo: demo("property-fields", ["site/studio.html"]),
    evidence: ["packages/studio/src/Fields.tsx", "site/studio.html"],
  },
  {
    id: "studio.shell",
    group: "authoring",
    label: "Construction-set shell",
    summary: "The frame every GameBase construction set wears: a document bar over a shelf, palette | stage | inspector rails, the shared key table with its own help sheet, the shared preferences, and Test and Present.",
    supportedShells: ["vite-ts"],
    // Shell, Workspace, HelpSheet, SettingsSheet, shellBindings and
    // defineShellSettings first ship in 2.0.43, so this feature raises the floor.
    packages: [
      assignment("npm:@ccllc/studio", "runtime", "2.0.43"),
      assignment("npm:@ccllc/arcade", "runtime", "2.0.43"),
    ],
    requires: ["feature:arcade.documents", "shell:bundler", "ui:react>=19"],
    incompatibleWith: ["shell:plain-esm"],
    caveats: ["studio.react-bundler", "studio.styles", "studio.persistence", "studio.shell-keys"],
    recipe: recipe("studio-shell"),
    demo: demo("construction-set-shell", ["site/demo/shell-demo.jsx", "site/shell.html"]),
    evidence: ["docs/SHELL.md", "packages/studio/README.md#the-shell", "site/demo/shell-demo.jsx"],
  },
];

export const catalogDefinition = {
  schemaVersion: 1,
  groups: GROUPS,
  requirements: REQUIREMENTS,
  shells: SHELLS,
  packageOrigins: PACKAGE_ORIGINS,
  packageSources: PACKAGE_SOURCES,
  caveats: CAVEATS,
  features: FEATURES,
};

function requiredMatch(text, expression, description, path) {
  const match = expression.exec(text);
  if (!match) throw new Error("Could not read " + description + " from " + path);
  return match[1].trim();
}

/** Every concrete file a manifest's `exports` points at; patterns name no one file. */
function exportTargets(exports) {
  const targets = new Set();
  const visit = (value) => {
    if (typeof value === "string") {
      if (!value.includes("*")) targets.add(value.replace(/^\.\//, ""));
    } else if (value && typeof value === "object") {
      for (const inner of Object.values(value)) visit(inner);
    }
  };
  visit(exports ?? {});
  return [...targets].sort();
}

async function loadPackage(source, rootDir) {
  const manifestPath = resolve(rootDir, source.manifest);
  const body = await readFile(manifestPath, "utf8");

  if (source.ecosystem === "npm") {
    const manifest = JSON.parse(body);
    const id = "npm:" + manifest.name;
    if (id !== source.id) {
      throw new Error(source.manifest + " declares " + id + ", expected " + source.id);
    }
    return {
      ...source,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      engines: manifest.engines ?? {},
      peerDependencies: manifest.peerDependencies ?? {},
      // The three below are for a project linked to the clone: where the
      // package lives, the files its exports promise, and whether those come
      // out of a compiler. A package that lists dist/ and has a build script
      // is compiled from src/ -- arcade is neither, and is ready as cloned.
      directory: posix.dirname(source.manifest),
      entryFiles: exportTargets(manifest.exports),
      build: manifest.files?.includes("dist") && manifest.scripts?.build ? { source: "src", output: "dist" } : null,
    };
  }

  if (source.ecosystem === "nuget") {
    const versionPath = resolve(rootDir, source.versionSource);
    const versionFile = await readFile(versionPath, "utf8");
    const name = requiredMatch(body, /<PackageId>([^<]+)<\/PackageId>/, "PackageId", source.manifest);
    const version = requiredMatch(versionFile, /<Version>([^<]+)<\/Version>/, "Version", source.versionSource);
    const targetFramework = requiredMatch(
      versionFile,
      /<TargetFramework>([^<]+)<\/TargetFramework>/,
      "TargetFramework",
      source.versionSource,
    );
    const id = "nuget:" + name;
    if (id !== source.id) {
      throw new Error(source.manifest + " declares " + id + ", expected " + source.id);
    }
    return {
      ...source,
      name,
      version,
      targetFramework,
      directory: posix.dirname(source.manifest),
      description: requiredMatch(body, /<Description>([^<]+)<\/Description>/, "Description", source.manifest),
    };
  }

  throw new Error("Unknown package ecosystem " + source.ecosystem);
}

const idPatterns = {
  group: /^[a-z0-9][a-z0-9.:-]*$/,
  requirement: /^[a-z0-9][a-z0-9.:>=-]*$/,
  shell: /^[a-z0-9][a-z0-9.:-]*$/,
  package: /^(npm|nuget):[@A-Za-z0-9./-]+$/,
  caveat: /^[a-z0-9][a-z0-9.:-]*$/,
  feature: /^[a-z0-9][a-z0-9.:-]*$/,
};
const featureRef = (value) => value.startsWith("feature:") ? value.slice("feature:".length) : null;

/** Compare two x.y.z triples. Positive when left is newer. */
export function compareVersions(left, right) {
  const parse = (value) => String(value).split(".").map((part) => Number.parseInt(part, 10) || 0);
  const [leftParts, rightParts] = [parse(left), parse(right)];
  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function duplicates(items, pick) {
  const seen = new Set();
  const found = new Set();
  for (const item of items) {
    const value = pick(item);
    if (seen.has(value)) found.add(value);
    seen.add(value);
  }
  return [...found];
}

function headingSlug(text) {
  return text
    .replaceAll(String.fromCharCode(96), "")
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/ /g, "-");
}

async function validateEvidence(reference, rootDir) {
  const [relative, fragment] = reference.split("#", 2);
  const path = resolve(rootDir, relative);
  await access(path);
  if (!fragment) return;

  const body = await readFile(path, "utf8");
  const headings = [...body.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) => headingSlug(match[1]));
  if (!headings.includes(fragment)) {
    throw new Error(reference + " does not match a heading in " + relative);
  }
}

function dependencyCycles(features) {
  const graph = new Map(
    features.map((feature) => [
      feature.id,
      feature.requires.map(featureRef).filter(Boolean),
    ]),
  );
  const visiting = new Set();
  const visited = new Set();
  const cycles = [];

  function visit(id, path) {
    if (visiting.has(id)) {
      const start = path.indexOf(id);
      cycles.push([...path.slice(start), id].join(" -> "));
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of graph.get(id) ?? []) visit(dependency, [...path, id]);
    visiting.delete(id);
    visited.add(id);
  }

  for (const id of graph.keys()) visit(id, []);
  return cycles;
}

export async function validateCatalog(catalog, { rootDir = PROJECT_ROOT, checkEvidence = true } = {}) {
  const errors = [];
  const groupIds = new Set(catalog.groups.map((group) => group.id));
  const requirementIds = new Set(catalog.requirements.map((requirement) => requirement.id));
  const shellIds = new Set(catalog.shells.map((shell) => shell.id));
  const packageIds = new Set(catalog.packages.map((pkg) => pkg.id));
  const caveatIds = new Set(catalog.caveats.map((caveat) => caveat.id));
  const featureIds = new Set(catalog.features.map((feature) => feature.id));

  for (const [label, items] of [
    ["group", catalog.groups],
    ["requirement", catalog.requirements],
    ["shell", catalog.shells],
    ["package", catalog.packages],
    ["caveat", catalog.caveats],
    ["feature", catalog.features],
  ]) {
    for (const id of duplicates(items, (item) => item.id)) errors.push("Duplicate " + label + " id " + id);
    for (const item of items) {
      if (!idPatterns[label].test(item.id)) errors.push("Invalid " + label + " id " + item.id);
    }
  }

  for (const shell of catalog.shells) {
    for (const provided of shell.provides) {
      if (!requirementIds.has(provided)) {
        errors.push("Shell " + shell.id + " provides unknown requirement " + provided);
      }
    }
  }

  for (const pkg of catalog.packages) {
    for (const caveat of pkg.caveats) {
      if (!caveatIds.has(caveat)) errors.push("Package " + pkg.id + " references unknown caveat " + caveat);
    }
    if (!pkg.allowedInstallRoles.includes(pkg.defaultInstallRole)) {
      errors.push("Package " + pkg.id + " default role is not allowed");
    }
  }

  const originIds = new Set(catalog.packageOrigins.map((origin) => origin.id));
  for (const id of duplicates(catalog.packageOrigins, (origin) => origin.id)) errors.push("Duplicate package origin " + id);
  for (const caveat of catalog.caveats) {
    if (caveat.when?.shell && !shellIds.has(caveat.when.shell)) {
      errors.push("Caveat " + caveat.id + " is conditional on unknown shell " + caveat.when.shell);
    }
    if (caveat.when?.packagesFrom && !originIds.has(caveat.when.packagesFrom)) {
      errors.push("Caveat " + caveat.id + " is conditional on unknown package origin " + caveat.when.packagesFrom);
    }
  }

  const versions = new Set(catalog.packages.map((pkg) => pkg.version));
  if (versions.size !== 1) {
    errors.push("GameBase package versions disagree: " + [...versions].join(", "));
  }

  const recipeOwners = new Map();
  const demoOwners = new Map();
  for (const feature of catalog.features) {
    if (!groupIds.has(feature.group)) {
      errors.push("Feature " + feature.id + " references unknown group " + feature.group);
    }
    if (!feature.supportedShells?.length) errors.push("Feature " + feature.id + " has no supported shell");
    for (const shellId of feature.supportedShells ?? []) {
      const shell = catalog.shells.find((candidate) => candidate.id === shellId);
      if (!shellIds.has(shellId)) {
        errors.push("Feature " + feature.id + " references unknown shell " + shellId);
      } else {
        const conflict = shell.provides.find((provided) => feature.incompatibleWith.includes(provided));
        if (conflict) errors.push("Feature " + feature.id + " supports " + shellId + " but rejects " + conflict);
      }
    }
    if (!feature.packages.length) errors.push("Feature " + feature.id + " has no package assignment");
    for (const selected of feature.packages) {
      const pkg = catalog.packages.find((candidate) => candidate.id === selected.id);
      if (!packageIds.has(selected.id)) {
        errors.push("Feature " + feature.id + " references unknown package " + selected.id);
      } else if (!pkg.allowedInstallRoles.includes(selected.role)) {
        errors.push("Feature " + feature.id + " uses disallowed role " + selected.role + " for " + selected.id);
      }
      if (selected.minVersion !== undefined) {
        if (!/^\d+\.\d+\.\d+$/.test(selected.minVersion)) {
          errors.push("Feature " + feature.id + " has malformed minVersion " + selected.minVersion);
        } else if (pkg?.version && compareVersions(selected.minVersion, pkg.version) > 0) {
          // A floor above the repository's own manifest promises a contract
          // that does not exist anywhere yet, not even as a prerelease.
          errors.push("Feature " + feature.id + " needs " + selected.id + " " + selected.minVersion + ", newer than the repository's " + pkg.version);
        }
      }
    }
    for (const required of feature.requires) {
      const dependency = featureRef(required);
      if (dependency ? !featureIds.has(dependency) : !requirementIds.has(required)) {
        errors.push("Feature " + feature.id + " has unknown requirement " + required);
      }
    }
    for (const incompatible of feature.incompatibleWith) {
      if (!requirementIds.has(incompatible)) {
        errors.push("Feature " + feature.id + " has unknown incompatibility " + incompatible);
      }
    }
    for (const caveat of feature.caveats) {
      if (!caveatIds.has(caveat)) errors.push("Feature " + feature.id + " references unknown caveat " + caveat);
    }

    if (!feature.recipe?.id) {
      errors.push("Feature " + feature.id + " has no recipe owner");
    } else if (recipeOwners.has(feature.recipe.id)) {
      errors.push("Recipe " + feature.recipe.id + " is owned by both " + recipeOwners.get(feature.recipe.id) + " and " + feature.id);
    } else {
      recipeOwners.set(feature.recipe.id, feature.id);
    }

    if (!feature.demo?.id) {
      errors.push("Feature " + feature.id + " has no demo owner");
    } else if (demoOwners.has(feature.demo.id)) {
      errors.push("Demo " + feature.demo.id + " is owned by both " + demoOwners.get(feature.demo.id) + " and " + feature.id);
    } else {
      demoOwners.set(feature.demo.id, feature.id);
    }
  }

  for (const cycle of dependencyCycles(catalog.features)) errors.push("Feature dependency cycle: " + cycle);

  if (checkEvidence) {
    for (const pkg of catalog.packages) {
      for (const file of pkg.sourceFiles ?? []) {
        try {
          await access(resolve(rootDir, pkg.directory, file));
        } catch {
          errors.push("Package " + pkg.id + " names a source file that does not exist: " + file);
        }
      }
    }
    const references = new Set();
    for (const caveat of catalog.caveats) for (const item of caveat.evidence ?? []) references.add(item);
    for (const feature of catalog.features) {
      for (const item of feature.evidence ?? []) references.add(item);
      for (const item of feature.demo?.sources ?? []) references.add(item);
    }
    for (const reference of references) {
      try {
        await validateEvidence(reference, rootDir);
      } catch (error) {
        errors.push("Missing evidence " + reference + ": " + error.message);
      }
    }
  }

  return errors;
}

export async function loadCatalog({ rootDir = PROJECT_ROOT } = {}) {
  const packages = [];
  for (const source of PACKAGE_SOURCES) packages.push(await loadPackage(source, rootDir));

  const catalog = {
    schemaVersion: catalogDefinition.schemaVersion,
    groups: structuredClone(GROUPS),
    requirements: structuredClone(REQUIREMENTS),
    shells: structuredClone(SHELLS),
    packageOrigins: structuredClone(PACKAGE_ORIGINS),
    packages,
    caveats: structuredClone(CAVEATS),
    features: structuredClone(FEATURES),
  };
  const errors = await validateCatalog(catalog, { rootDir });
  if (errors.length > 0) throw new CatalogError(errors);
  return catalog;
}

export function renderCatalogReport(catalog) {
  const lines = [
    "GameBase Project Builder catalog v" + catalog.schemaVersion,
    catalog.packages.length + " packages · " + catalog.features.length + " selectable features",
    "",
    "Packages",
  ];

  for (const pkg of catalog.packages) {
    const detail = pkg.ecosystem === "nuget"
      ? pkg.ecosystem + ", " + pkg.targetFramework
      : pkg.ecosystem + ", Node " + (pkg.engines.node ?? "unspecified");
    lines.push("- " + pkg.name + " " + pkg.version + " (" + detail + "; " + pkg.defaultInstallRole + ")");
    if (Object.keys(pkg.peerDependencies ?? {}).length > 0) {
      const peers = Object.entries(pkg.peerDependencies).map(([name, range]) => name + " " + range).join(", ");
      lines.push("  peers: " + peers);
    }
  }

  for (const group of catalog.groups) {
    const features = catalog.features.filter((feature) => feature.group === group.id);
    lines.push("", group.label + " (" + features.length + ")");
    for (const feature of features) {
      lines.push("- " + feature.id + " — " + feature.label);
      lines.push("  " + feature.summary);
      lines.push("  shells: " + feature.supportedShells.join(", "));
      lines.push("  packages: " + feature.packages.map((pkg) => pkg.id + " [" + pkg.role + "]").join(", "));
      if (feature.requires.length > 0) lines.push("  requires: " + feature.requires.join(", "));
      if (feature.incompatibleWith.length > 0) lines.push("  incompatible: " + feature.incompatibleWith.join(", "));

      const inherited = feature.packages.flatMap((selected) =>
        catalog.packages.find((pkg) => pkg.id === selected.id)?.caveats ?? [],
      );
      const caveatIds = [...new Set([...inherited, ...feature.caveats])];
      if (caveatIds.length > 0) {
        lines.push("  caveats:");
        for (const id of caveatIds) {
          const caveat = catalog.caveats.find((item) => item.id === id);
          const condition = caveat.when?.shell
            ? " when using " + caveat.when.shell
            : caveat.when?.packagesFrom
              ? " when packages come from the " + caveat.when.packagesFrom
              : "";
          lines.push("    [" + caveat.level + "/" + caveat.kind + "]" + condition + " — " + caveat.text);
        }
      }
      lines.push("  recipe: " + feature.recipe.id + " (" + feature.recipe.status + ")");
      lines.push("  demo: " + feature.demo.id + " (" + feature.demo.status + ")");
    }
  }

  return lines.join("\n");
}
