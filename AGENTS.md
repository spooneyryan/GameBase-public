# GameBase, for agents

You are an agent and someone has pointed you at this repository. It is one of
three jobs. Find yours, and read [section 2](#2-which-piece-when) whatever it
is: its rules decide most questions here, and every one of them was learned the
expensive way.

| You are here to… | Read |
|---|---|
| **build or extend a game** on these packages | [1. What is here](#1-what-gamebase-is-and-what-is-in-it), [2. Which piece, when](#2-which-piece-when), [3. Consuming the packages](#3-consuming-the-packages) |
| **add two-player co-op** to a game | [4. Adding co-op to a game](#4-adding-co-op-to-a-game) — the one procedure you must read start to finish |
| **work on GameBase itself** | [5. Working on this repository](#5-working-on-this-repository) — the working agreement, and what every change has to keep true |

Human instructions win over this file. Where this file and an installed
package's `.d.ts` disagree, the declaration is right and this file is stale;
say so and fix it.

## 1. What GameBase is, and what is in it

The shared runtime for Chris and Ryan's browser games — Starline, Pinball
Construction Set, Platformer Construction Set, Centipede and SpeegeBall among
them — and the generator that starts the next one. Five packages ship from one
repository on **one version number** to **one Azure Artifacts feed**
(`GameBase`, answering npm and NuGet). The `@ccllc` scope is private, and a
game's `.npmrc` routes only that scope to the feed. What belongs here is
decided by [docs/WORKING-TOGETHER.md](docs/WORKING-TOGETHER.md): mechanism that
two games actually need, never one game's content.

This section is the map. [docs/FEATURES.md](docs/FEATURES.md) is the list:
every entry point, factory, editor, catalog feature and site page, with where
each runs and where it is documented, held complete by
`tests/feature-map.test.mjs`. Look there before building something that may
already exist.

### The packages

| Package | Kind | What it is | Needs | Take it when |
|---|---|---|---|---|
| **`@ccllc/arcade`** | npm | the browser game runtime: settings, documents and shelves, the loop, input, display, render caches and the pixel presenter, skins, the HUD, sprites, bullet patterns, sound, explosions, physics, seven genre simulations, telemetry | a browser. **No build step and no dependencies**: plain ES modules with hand-written `.d.ts`, loadable through an import map | any browser game. It has no opinion about multiplayer |
| **`@ccllc/studio`** | npm | React authoring surfaces over arcade's document formats: the sprite editors (pixel, image, vector) and the hit-shape editor, the animation, tileset, bullet-pattern, sound-effect and explosion designers, schema-driven property fields, the shared editor chrome, and the construction-set shell (the frame, the rails, the help and settings sheets, the launcher) | React 19+ and a bundler; peer-depends on `@ccllc/arcade`; its stylesheet imported once. The one package here that ships compiled output | a construction set or an in-game editor. Its `./render` subpath draws saved sprites at play time with no React in it |
| **`@ccllc/coop`** | npm | deterministic lockstep with rollback, the client half. `./determinism` (seeded PRNG, fingerprints, packing, `coopUrl`), `./replay`, `./spectate` | a deterministic fixed-timestep simulation first, which is most of the work | two players in one match |
| **`CCLLC.Coop.Relay`** | NuGet | the server half: a lobby and relay that pairs two sockets and forwards opaque frames. Holds no game state, so one relay serves every game | .NET 10. `Relay.Run(socket)` in an ASP.NET host is the whole integration | with `@ccllc/coop`, on the same version, or they refuse to pair |
| **`@ccllc/coop-testkit`** | npm, **devDependency only** | two simulated clients over a link with latency, jitter and loss, against a fake relay held to the same conformance suite as the real one | never the production bundle | every co-op game, before its first real match |

### `@ccllc/arcade`, layer by layer

Layered by dependency: `core` makes no DOM assumptions, `platform` touches the
browser, and everything else builds on those. Import the subpath
(`@ccllc/arcade/core`) rather than the barrel when what a game pulls in
matters, and know that deep imports are extensionless by design
(`@ccllc/arcade/core/history`). The [package README](packages/arcade/README.md)
has a section per module, with the failure each design decision prevents.

| Layer | Modules | What it is for |
|---|---|---|
| `core` | `settings` `document` `library` `session` `storage` `idb-storage` `scores` `loop` `perf` `pacing` `history` `fields` `validate` `report` `trig` `stick` | schema-driven settings that apply live and degrade to memory; versioned save and level formats with migration, share links and downloads; the named-document shelf and the one editor session model over it; storage that never throws, and an IndexedDB store for a shelf that outgrows localStorage; a top-N score board; the fixed-timestep loop; a frame sampler that scales quality; a pacing monitor; an undo stack; a field schema for property panels; validators; deterministic trigonometry; the quantized stick model |
| `platform` | `display` `presentation` `input` `touch` `audio` `music` `lifecycle` | canvas sizing with DPR, letterboxing and pointer mapping; full screen and a remembered window size; keyboard, gamepad and virtual controls behind one action map; the shared audio context; per-level music with crossfades; pause on hide and blur |
| `render` | `layers` `sprites` `presenter` `motion` | canvases cached on a key so unchanged pixels are never repainted, scrolling tilemaps on the same idea, a sprite cache that bakes procedural and raster art alike, the final nearest-neighbour pass with scanline, LCD and CRT filters, and poses interpolated between fixed steps |
| `skin` | `contract` `skin` `skins` | validated visual tokens that reach both DOM variables and canvas colours, derived from a hue or loaded from a file |
| `hud` | `contract` `format` `css` `view` `presets` `document` | the heads-up display as a document: score, lives, time, bars and text in seven slots, style tokens as `--hud-*` variables, the author's own CSS over published hooks, mounted in a shadow root and fed values outside the step |
| `editor` | `selection` `commands` `keymap` `tiles` `shell` | the headless half of a construction set: selection, undoable commands, key bindings, tile-grid painting, and the one key table and preferences schema every set shares |
| `sprite` | `assets` `document` `animation` `gif` `quantize` | the three sprite kinds and their document, animation clips, GIF decoding, palette quantization |
| `patterns` | `patterns` `document` | designed projectile fire: authored patterns advanced deterministically |
| `sfx` | `synth` `player` `renderer` `worker` `document` | an 8-bit synth whose sounds are data, not assets, with cached playback, off-thread rendering and WAV export |
| `burst` | `contract` `frames` `draw` `document` | the explosion designer's document and runtime, drawn smooth or pixel-snapped, baked to a sheet or exported as SVG |
| `physics` | `shapes` `world` | rigid bodies: boxes and circles that stack, topple, sleep and get launched, with contact events |
| `shmup` | `contract` `formation` `movement` `damage` `world` `document` `replay` | the scrolling shooter: levels, formations, weapons, damage, replay. Starline's engine |
| `runnjump` | `tiles` `contract` `equipment` `motion` `move` `player` `behaviors` `reactions` `camera` `campaign` `world` `document` `replay` | the platformer: stages, campaigns, actors, tiles, feel. Platformer Construction Set's engine |
| `cannon` | `contract` `world` `document` `replay` | artillery over the physics world: materials, damage, chains, targets, turns, score |
| `maze` | `contract` `world` `document` `replay` | the grid round: corridors, bombs, flames, drops, rule-driven enemies, versus or co-op |
| `topdown` | `random` `contract` `move` `combat` `behaviors` `generate` `world` `document` `replay` `samples` | dungeons, crawls and hordes: rooms and doors, strike arcs, spells through patterns, seeded dice that snapshot, both cameras |
| `wheels` | `contract` `terrain` `vehicle` `world` `document` `replay` `samples` | a sprung rover and a trials bike over ground that is a line: real suspension and tyres, ramps, craters, checkpoints |
| `racing` | `contract` `track` `car` `driver` `world` `document` `replay` `samples` `authoring` `fields` | RC trucks and tabletop micro cars: a track that is a route, a car on two friction-limited axles, a computer field that is part of the simulation, laps, weapons, pickups, falls and the shared-screen head-to-head; and a track editor's headless half — edits that keep placements, jump sizing, a lap estimate, checks, drive-from-here and every panel as a field table |
| `telemetry` | `createTelemetry` | opt-in buffered reporting of the events every module offers through its `report` sink, plus performance summaries |
| `net` | `transport` `input-log` | a WebSocket transport and a loopback pair; an input recorder and player for replays |
| `desktop` | `electron-main.cjs` `electron-preload.cjs` | the native bridge `presentation` prefers for real full screen and a remembered window size |

The genre packs and `physics` **simulate and draw nothing**. Each owns a
deterministic `step`, exposes its state and drains events; the game renders.
That is what makes every one of them replayable and co-op capable.

### `@ccllc/coop`, and the relay

`createCoop` takes four required hooks — `localInput`, `start`, `step`,
`isFinished` — and three optional ones that buy rollback: `snapshot`,
`restore`, `fingerprint`. Nothing but inputs crosses the wire. The
`./determinism` entry point imports no netcode and holds what a game needs
long before the network: `seedRandom` and `nextRandom` over an `{ rngState }`
kept in the game's own snapshot, `fingerprintOf`, `packBits` and `quantize`,
and `coopUrl`. `./replay` turns a desync report or an opt-in recording into a
reproducible run and finds the first divergent tick; `./spectate` is a third
socket that runs the same simulation from both input streams. The relay pairs
by token, keeps private lobbies behind four-letter codes, holds a dropped seat
for thirty seconds, and refuses a client whose `PROTOCOL_VERSION` differs
(currently 2). [Section 4](#4-adding-co-op-to-a-game) is the procedure.

### GameMaker

The GameBase folder generator. `npm start`, or `npm run create:game`, opens a
loopback-only wizard, and so does double-clicking `GameMaker.bat` on Windows;
the automation form is

```bash
npm run create:game -- --name "My Game" --out ../MyGame --features arcade.input,arcade.skins,genre.runnjump --plan
```

(drop `--plan` to write), and the positional form
`npm run create:game -- ../MyGame "My Game"` is the complete co-op preset. It
catalogs **35 features in four groups** — browser foundation, genre
foundations, multiplayer, authoring — infers the least-complex build
(`plain-esm`, or `vite-ts` when a feature needs a bundler), writes one
runnable, documented demo per direct choice, and generates the project's own
`AGENTS.md` with the complete feature-to-API map. `npm run builder:catalog`
prints the catalog. It never installs, authenticates, or writes into a
non-empty folder. [docs/GAMEMAKER.md](docs/GAMEMAKER.md) is the guide and
[docs/PROJECT-BUILDER.md](docs/PROJECT-BUILDER.md) the design record.

A project takes GameBase from the package feed or from **this clone**. The
second is `--local` on any form of the command and step 02 of the wizard, and
it needs no feed access: the project links the checkout by path, with `file:`
dependencies and a `<Compile Include>` of `Relay.cs`. It is a link and never
a copy. A linked project that uses `@ccllc/coop`, `@ccllc/coop-testkit` or
`@ccllc/studio` needs `npm install` and `npm run build:npm` run in the clone
first, and again after a pull, and GameMaker refuses to write one until they
have been.
[The guide](docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed) has the rest.

### Also in the repository

| | |
|---|---|
| [examples/air-hockey](examples/air-hockey/game.ts) | a complete two-player game in one file; `npm run sample` plays it in two windows over the real relay |
| [examples/host](examples/host/Program.cs) | the smallest ASP.NET host: static files and the relay, eight lines |
| [examples/raylib-pacing](examples/raylib-pacing/README.md) | the pacing probe in native C# over Raylib, for comparing a browser and a native window on the same scene |
| [templates/game](templates/game) | what the co-op preset scaffolds |
| [site/](site/) | the documentation site with live demos; `npm run site`. Served from its own Static Web App (`gamebase`, deployed when somebody runs the GameBase-Site pipeline) and under `/GameBase/` on the arcade's. gamebase.max12charact.com still points at the older App Service until its DNS record is moved; [site/README.md](site/README.md#where-it-deploys) has the state of each |
| [docs/](docs/README.md) | the map of every document: the feature map (`FEATURES`), the genre plans (`PLATFORMER`, `CANNON`, `MAZE`, `TOPDOWN`, `WHEELS`, `RACING`, and the racer construction set's `RACER-CONSTRUCTION-SET`), the editor standard (`EDITOR-UX`) the construction-set shell standard (`SHELL`) and the plan for one GameBase app over the sets (`GAMEBASE-APP`), the Node relay plan (`COOP-RELAY`), the co-op guides (`INTEGRATION`, `DETERMINISM`, `TROUBLESHOOTING`), and the operating guides (`CONSUMING`, `SETUP`, `PACKAGING`, `MAINTENANCE`, the two hosting docs) |
| [JOURNAL.md](JOURNAL.md) | decisions and lessons, verified open items, and the session log. Read it before changing a script |
| [docs/future.md](docs/future.md) | ideas voiced and not yet built. Nothing in it is verified |

## 2. Which piece, when

### 2.1 The rules that decide most questions

1. **What happens is simulation; what it looks like is presentation.**
   Positions, health, spawns, scoring, cooldowns, RNG and win conditions live
   in fixed-timestep state and are identical everywhere. Particles, sound,
   camera, screen shake, interpolation and screen effects stay outside `step`,
   may use the wall clock and `Math.random`, and may differ between machines.
   Drive effects from events the simulation drains, never from inside it: a
   rollback replays a tick and must not replay a sound.
2. **Input is data.** Poll devices at the browser edge (`createInput`,
   `createTouchControls`), snap analogue values through the stick model
   (`stickFromKeys`, `quantizeStickAxis`) when two machines must agree, and
   hand the simulation a small input object. Rules never read live keys, the
   clock, the network or `Math.random()`.
3. **Deterministic means no `Date.now`, no `Math.random`, and no `Math.sin`.**
   Trigonometry is not specified to the last bit and engines differ;
   `core/trig` and `@ccllc/coop/determinism` exist for this. Seeded state
   lives inside the snapshot so it rewinds with everything else.
4. **Documents own their format.** `defineFormat` validates, migrates,
   serializes, downloads and shares; `defineLibrary` is the shelf;
   `createDocumentSession` is the one editor model — save, rename, duplicate,
   open, undoable remove — so no UI reinvents the semantics. Storage keys are
   the caller's and never derived: both games already had saves under keys
   that agree on nothing. Catch `DocumentError` at the user boundary.
5. **Storage never throws and never lies.** `resolveStorage` probes and
   degrades to memory, and every module reports a blocked store once rather
   than claiming a save worked. A shelf that carries images goes in
   `createIndexedDbStorage`; wait on the library's `ready` at mount.
6. **Nothing is a singleton, and settings apply live.** Every module takes its
   DOM targets as arguments, so two games can share a page. `requiresRestart`
   is declared per field, never assumed.
7. **Modules report through a `report` sink** — a telemetry instance or a
   plain function — and `core` never imports `telemetry`. The layering runs
   one way, which is what keeps `core` testable without a DOM.
8. **Editors are controlled hosts.** Studio edits a copy and hands it back
   through callbacks; the game owns React, document state, persistence, file
   I/O and the one stylesheet import.
9. **One version for every package**, released by one tag. A co-op client and
   relay on different versions refuse to pair, on purpose. The **pairing
   token** is the game's own and must change whenever its rules change.
10. **Do not vendor.** Depend on the package, or reference the repository by
    path while a change touches both sides of the wire at once. A second copy
    of the relay is how a concurrency bug once lived for a week in one copy
    while every test exercised the other.
11. **A check you have not seen fail proves nothing.** Verify before claiming;
    for anything visible, look at it in a browser; say what you did not do.
12. **One command per block.** This is a PowerShell 5.1 machine, and `&&` is a
    parse error that runs nothing.

### 2.2 I need… → reach for

| Need | Reach for | Not |
|---|---|---|
| a game loop | `createLoop` (`core/loop`): fixed step by default, clamps a long frame, keeps rendering while paused, hands `render` an `alpha` | `requestAnimationFrame` with a delta, which is a simulation nobody can replay |
| smooth motion on a display faster than the tick | `createMotionInterpolator` (`render/motion`) driven by the loop's `alpha` | moving the simulation to the display rate |
| a canvas that fits the window | `createDisplay` (`platform/display`): DPR, letterbox or stretch, integer scale, `toWorld` for pointers | hand-rolled resize handlers |
| full screen and a remembered window size | `createPresentation`, with the `desktop` bridge where there is one | the DOM Fullscreen API alone |
| keyboard, gamepad, touch | `createInput` and `createTouchControls`, one action map; `core/stick` for sticks | reading `event.key` inside game rules |
| settings that persist and validate | `defineSettings` | ad hoc `localStorage` reads |
| a save or level file | `defineFormat`, then `defineLibrary` for the shelf and `createDocumentSession` for the editor | `JSON.parse` scattered through the UI |
| a shelf that has outgrown localStorage | `createIndexedDbStorage` as the library's `storage` | a bigger localStorage; there is none |
| a high-score table | `defineScoreboard`: `rankFor` and `qualifies` before the initials prompt, `submit` at the end of a run | |
| undo | `createHistory`; `editor/commands` inside a construction set | |
| property panels driven by a schema | `defineFields` (`core/fields`) with `FieldsPanel` from studio | |
| pixel art enlarged cleanly, with scanlines, an LCD grid or a CRT tube | `createPixelPresenter` (`render/presenter`); present every frame when `crt` is on | CSS scaling |
| a map that scrolls without repainting every frame | `createTileLayer`; `createLayerCache` for any picture with a key | repainting paths per frame, measured at 3.35 ms against 0.011 ms |
| sprites, procedural or raster | `createSpriteCache`; the document and editors under `sprite` and studio | |
| a character with a walk cycle | an `AnimationSet` (`sprite/animation`): clips of frames, and `states` binding one to each state the game reports. `AnimationStudio` composes them; `drawAnimationState` (`@ccllc/studio/render`) draws one, `animationFrameAt` answers without drawing | a frame counter in the render loop, and a second copy of it in the editor |
| a theme that reaches the canvas | `deriveSkinFromHue`, `useSkin`, `skinCanvasColors` (`skin`) | a second palette in the drawing code |
| a score, lives, a timer or a health bar on screen | `createHudPreset` or a designed document, `mountHud` over the canvas, `update` from the render pass (`hud`) | `fillText` inside the render loop, or a hand-positioned div per readout |
| sound effects with no asset pipeline | `createSfxPlayer` over an `SfxDefinition`; `createSfxRenderer` off-thread; `sfxToWav` to export | |
| background music | `createMusic`, `playFor` at every level start, `null` for silence | |
| designed bullet fire | `createBulletPatternRuntime` and `advanceBulletPattern` inside the step | |
| explosions | `createBurstRuntime`, `advanceBurst`, `drawBurst`, fired from drained events | bursts inside the step |
| things that stack, fall and get launched | `createPhysicsWorld`; render `world.bodies` yourself | mutating physics from a render |
| a whole genre | the pack: `createWorld` (shmup), `createStage` and `createCampaign` (runnjump), `createSiege` (cannon), `createMaze`, `createRun` (topdown), `createRide` (wheels), `createRace` (racing), each with a recorder and a replay | writing the genre again |
| an editor for any of those documents | studio: `SpriteStudio`, `AnimationStudio`, `TilesetStudio`, `HitboxEditor`, `BulletPatternStudio`, `SfxStudio`, `BurstStudio`, with `NameField`, `CommitFooter` and `useDirty` for the chrome, and `DocumentBar` and `OpenDialog` over `createDocumentSession` for a full-page editor with a shelf | Studio without a bundler; it cannot be imported through an import map |
| a construction set's frame, keys and preferences | `shellBindings` and `defineShellSettings` (`editor/shell`), then studio's `Shell`, `Workspace`, `RailSection`, `HelpSheet` and `SettingsSheet` over them, and `Launcher` for choosing a set — [docs/SHELL.md](docs/SHELL.md) | a fifth shortcut table and a fifth settings dialog; `D`, `F` or `G` meaning something new |
| knowing what players' machines are doing | `createTelemetry`, only with an endpoint and a retention decision | |
| two players | `@ccllc/coop` and the relay, after [section 4](#4-adding-co-op-to-a-game) | co-op before determinism |
| replays and bug reports | `@ccllc/coop/replay`; `net/input-log` for a single-player recording | |
| a new game | GameMaker | copying a demo by hand |

### 2.3 When not to

- **Not every game is a genre.** The packs are opinionated simulations. A game
  that is not that genre wants the foundation layers and its own `step`.
- **Not Studio without React and a bundler.** The document formats, and
  `@ccllc/studio/render`, are what an import-map game gets.
- **Not co-op for a single-player game**, and not the relay for anything but
  pairing and forwarding. It holds no game state, and the moment it does there
  are two implementations of the game that must agree forever.
- **Not a shared component for one game's content.** Keep it in the game until
  the second game needs it. Moving in later is easy; extracting one game's
  assumptions after two depend on them is not.
- **Not telemetry by default.** It is off until an endpoint is configured and
  someone has decided what is kept and for how long.

## 3. Consuming the packages

**Starting a new game:** `npm start` (the same as `npm run create:game`), from
this repository. It chooses the packages, explains the consequences, and
leaves a folder with demos and its own `AGENTS.md`. With no access to the
feed, choose **This clone** there or pass `--local`: the project links this
checkout by path and nothing below about authentication applies to it.

**Adding GameBase to an existing game.** The full guide is
[docs/CONSUMING.md](docs/CONSUMING.md), and the two everyday jobs are on one
page in [docs/QUICKSTART.md](docs/QUICKSTART.md):

1. Once per machine, from this repository: `vsts-npm-auth -config .npmrc`,
   then `npm run doctor`, which should print two `ok` lines. A .NET relay host
   also needs `npm run doctor -- --login` once.
2. Once per project: `npm run setup:game -- ../MyGame` writes the game's
   `.npmrc` and, if needed, its `nuget.config`. Commit both; they hold URLs,
   never secrets. Then, from inside the game's directory and never
   `npm --prefix` from a parent, `npm install @ccllc/arcade`.
3. Then one fork. A **bundler** (Vite, Next — Starline's shape) reads
   `node_modules` and you are done. **No bundler** (a plain
   `<script type="module">` — Pinball's shape) needs an import map and a
   staging step, because a browser cannot see `node_modules`:
   `npm run setup:game -- ../MyGame --browser` generates both, and the
   package's `deploy.mjs` says which files a deployment stages.
4. `@ccllc/coop` and `CCLLC.Coop.Relay` only for a two-player game. Client and
   relay stay on the same version.

A game may instead reference this repository **by path**: a Vite alias to
`packages/coop/src/coop.ts` or a `file:` dependency on a package folder, and
a `<Compile Include>` of `Relay.cs`. That is one copy of the source, and it
is the right form while a change touches both sides of the wire at once.
GameMaker's clone option writes it for a new project. Never turn it into a
copy: a game holds no second copy of GameBase.

Versions: every push to `dev` publishes a prerelease on the `dev` dist-tag; a
tag `vX.Y.Z` publishes `latest`. `npm install @ccllc/arcade@dev` tries an
unreleased build, and `@latest` takes the release.

## 4. Adding co-op to a game

Someone has said "add co-op to my game". This section is the procedure; follow
it in order, and **read the whole section before writing any code.** The API
is four callbacks and takes ten minutes. It is not the work, and starting there
produces a game that pairs, plays for four seconds and then quietly shows the
two players different worlds.

### What this component actually requires

Two machines run **the same simulation over the same inputs and must agree bit
for bit, forever**. Nothing but inputs crosses the wire — no positions, no
corrections, no server authority. That is what makes it cheap and what makes it
strict.

So the real job, in order:

| # | Step | Where |
|---|---|---|
| 1 | Find the simulation inside the game, and separate it from rendering | [docs/INTEGRATION.md](docs/INTEGRATION.md#1-find-the-simulation) |
| 2 | Make it deterministic and fixed-timestep | [docs/DETERMINISM.md](docs/DETERMINISM.md) |
| 3 | **Prove it** with a test before going near the network | [docs/DETERMINISM.md](docs/DETERMINISM.md#prove-it) |
| 4 | Make the input small, quantized and serializable | [docs/INTEGRATION.md](docs/INTEGRATION.md#2-the-input) |
| 5 | Add a second player to the simulation | [docs/INTEGRATION.md](docs/INTEGRATION.md#3-two-players) |
| 6 | Wire the session — the four required hooks | [docs/INTEGRATION.md](docs/INTEGRATION.md#4-the-session) |
| 7 | Add snapshot/restore for rollback | [docs/INTEGRATION.md](docs/INTEGRATION.md#5-rollback) |
| 8 | Host the relay | [docs/INTEGRATION.md](docs/INTEGRATION.md#6-the-server) |
| 9 | Lobby UI | [docs/INTEGRATION.md](docs/INTEGRATION.md#7-the-lobby) |
| 10 | **Verify with two simulated clients over a laggy link** | [docs/INTEGRATION.md](docs/INTEGRATION.md#8-verify) |

Steps 1–3 are most of the work in an existing game and none of them mention
networking. If the game already has a clean fixed-timestep simulation with no
`Math.random`, skip to step 4.

### The rule that decides most questions

> Does this affect what happens, or only what it looks like?

Anything affecting what happens is **simulation**: positions, health, spawns,
scoring, cooldowns, RNG. It must be identical on both machines and it goes
inside `step()`.

Anything affecting only appearance is **presentation**: particles, screen
shake, sound, damage numbers, interpolation, camera. It must stay outside, and
it must never feed back into the simulation. Presentation may be sloppy, may
use the wall clock, may use `Math.random`, and may differ between the two
players. That is fine and expected.

A rollback re-runs `step()` for ticks already played. If you spawn particles or
play sounds inside `step()`, a corrected frame plays them again — so keep them
out, or drive them from state the simulation exposes.

### Stop and ask the human when

- The game's outcome depends on something you cannot make deterministic —
  a physics engine you do not control, a server call mid-round, wall-clock
  timers baked into gameplay. Say so plainly rather than shipping a game that
  desyncs; the fix is a design decision, not a code change.
- The game is real-time but has no natural "tick". Converting it is invasive
  and the human should know before you start.
- Two players need genuinely different views of the world (fog of war, split
  information). This component gives both machines the whole state; hiding it
  is a rendering decision, and worth confirming that is acceptable.

### Do not

- **Do not vendor these files.** Depend on the package (or reference the repo
  by path). A second copy of the relay is how a concurrency bug once lived for
  a week in one copy while every test exercised the other.
- **Do not send game state over the wire.** If you find yourself wanting to,
  the simulation is not deterministic yet. Go back to step 2.
- **Do not add "just a small" server-side check.** The relay holds no game
  state on purpose; the moment it does, it needs the simulation, and then there
  are two implementations of the game that must agree forever.
- **Do not skip step 10.** Two clients over a simulated laggy link, checked
  against a single machine holding both inputs, is the only test that catches
  the failure that matters. `@ccllc/coop-testkit` is that harness, written for
  you: `createMatch`, then `expectHealthy`.

### Read the sample first

[`examples/air-hockey/game.ts`](examples/air-hockey/game.ts) is a complete
two-player game in one file — simulation, snapshots, session, input, rendering,
in that order, about 450 lines. It is the fastest way to see the whole shape,
and `npm run sample` plays it in two browser windows.

### Reference implementations

Two games use this, deliberately unalike, and both are worth reading when a
decision is unclear:

- **Air Hockey** — the small one. A puck, two paddles, ~250 lines of
  simulation, a 1µs tick. The clearest example of every hook.
- **GateRunner** — the heavy one. Thousands of pooled entities, a ~110µs tick,
  a snapshot that has to be careful about buffers.

The maze pack is the co-op flagship among the genres: an integer grid with four
directions and one button, proven over the testkit's simulated link by
`tests/maze-coop.test.mjs`. The top-down pack does the same with seeded dice
in its snapshot, and the racing pack with a computer field that is driven
from state inside the step. If neither game is checked out beside this repo,
everything you need is in the docs above; they are self-contained.

---

## 5. Working on this repository

Everything above is for an agent building on GameBase. This part is for an
agent working on GameBase itself.

If the work touches **GameMaker**, the GameBase folder generator launched by
`npm run create:game`, read [docs/GAMEMAKER.md](docs/GAMEMAKER.md) before
changing its catalog, resolver, recipes, generated files, or browser host.

It is Ryan's standing preference rather than anything the code enforces — the
standards that *are* enforced are [docs/PACKAGING.md](docs/PACKAGING.md). This
is how a session runs.

### Before starting work: is `dev` ahead?

```bash
git fetch --prune
```

```bash
git log --oneline dev-claude..origin/dev
```

**If that prints anything, merge `origin/dev` into `dev-claude` before
building on it, and say so.** What it prints is work on `dev` that
`dev-claude` has never seen, and building on the older base is how a merge
that would have been trivial in the morning becomes a conflict in the
afternoon. (Until 2026-08-17 the rule here was to stop and ask; Ryan changed
it — merges and pushes are the agent's to do now. What has not changed: if
the merge itself conflicts in a way that needs a judgement call about whose
behaviour wins, that is still a question, not a coin flip.)

If `dev-claude` does not exist at all, cut it from `dev` and say so.

### Others are working in this checkout

Sessions run in parallel, and sometimes in this same working tree rather than
a worktree of their own. Another session has committed files this one had
edited, under its own message, and released them, thirteen seconds before this
one's commit; another's edits in flight have made the arcade suite and
typecheck red while HEAD was green. So:

- **Stage by path and look at the index before every commit**
  (`git diff --cached --name-only`). A file you edited may already be in
  someone else's commit, and `git add -A` would take theirs.
- **Commit small and early.** An uncommitted change is one that can be swept
  up, and a committed one has your message on it.
- **Judge a red test or typecheck against a clean worktree of HEAD**
  (`git worktree add <tmp> HEAD`, run there, `git worktree remove <tmp>`)
  before fixing or blaming it. The failure may be an edit in flight in a file
  you have not touched.
- **Push refs rather than switching branches**: `git push origin dev-claude:dev`
  and then `git fetch origin dev:dev`. A `git checkout` moves their files too.
- **Never stash, reset or revert a file you did not change.**

### Branches

- **Work from `dev-claude`.** Not `main`, and not `dev`.
- A working branch off `dev-claude` is welcome any time, for anything. No need
  to ask first and no need to justify it after.
- **Every slice, epic or session ends with the work back on `dev-claude` and
  pushed.** A branch that exists only on this machine is one disk away from not
  existing, and the whole point of the journal is that a session can end without
  warning.
- **Merging `dev-claude` into `dev` and pushing it is also the agent's to do**
  (Ryan, 2026-08-17), when the work is verified and journalled — that is what
  hands it to CI and the `dev` channel on the feed. Tagging a release is not:
  a version number said out loud in public is still Ryan's call.
- **`origin` is Azure DevOps, and stays the source**: its pipeline is what
  publishes the packages. `github` (`spooneyryan/GameBase`) is a backup from
  2026-11-15 that nothing refreshes by itself; the journal entry of that day
  has the command. It is public (Ryan, 2026-12-04: "Leave it public"), so a
  refresh publishes what it pushes, the journal included: it is done when
  Ryan asks for one. Do not point `origin` at it.
- **The public copy is a different repository, and never receives history.**
  <https://github.com/spooneyryan/GameBase-public> holds one commit per
  release: the release's files under a GitHub no-reply address, with
  `JOURNAL.md` replaced by a note. It was made that way to keep the real
  history out of view: two people's email addresses, and the journal. The
  backup is public now and that history can be read there, but this is still
  the copy the site links to, and it still takes one commit per release
  until Ryan says otherwise. It has no git remote here on purpose, so that
  no `git push` of a branch can reach it; the 2026-12-03 journal entry has
  the commands that add a release. Do not rename the backup to free the
  name. The site links to it — the footer's Repository link, and every
  guide's link to a file the site does not publish, go to its `main` — so a
  release is not finished for a reader until its commit is there: a link to
  a file added since the last one answers 404.

### Committing

Commit at the end of every slice, epic or work session, unless there is a reason
not to — and when there is, say what it is, rather than leaving a dirty tree
behind in silence.

Match the commit style already here: a subject line saying what changed, and a
body saying **why**, in prose. Several messages in this repository are the only
surviving record of a decision, which is the standard to write to.

### When you add or change a piece

A piece is done when these stay true together. Most of them have a check, and
[docs/SETUP.md](docs/SETUP.md#every-code-change) has the table of what each
kind of change needs.

- **The declaration agrees with the code.** Arcade's `.d.ts` files are
  hand-written and its JavaScript is checked under `checkJs`:
  `npm run typecheck`. A drifted declaration autocompletes a signature nobody
  implemented.
- **The tests live beside it**, in the package's `tests/`, and `npm test` runs
  them. The relay's are `npm run test:relay`, kept out of `npm test` because
  it binds a port. A change to the wire format bumps `PROTOCOL_VERSION` in
  both halves; `npm run check` refuses a pair that disagrees.
- **The README says it exists**: the layout table, a section for the module,
  and its events in the report table. A module that reports does so through a
  `report` sink.
- **Two modules never share a top-level name**, because Pinball concatenates
  this package into one scope; `tests/flat-scope.test.mjs` says so. A new
  subpath goes in `package.json`'s `exports` and `files`, in `tsconfig.json`'s
  `include`, and in `tests/exports.test.mjs`.
- **If a new game could choose it, GameMaker offers it**: the catalog entry,
  the recipe and demo, the agent-guide note, the contract tests, and a
  `minVersion` floor when the recipe needs a newer contract than the current
  release. [docs/GAMEMAKER.md](docs/GAMEMAKER.md) first.
- **The site shows it** where it has a page (`npm run site`); the docs pages
  render from Markdown with `node scripts/render-docs.mjs`, so nothing under
  `site/docs` is edited by hand.
- **This file's tables name it**, when a layer, a package or a feature is
  added.
- **Never the version.** `npm run release` moves it; the files hold the next
  version, not the last one shipped.

### The future list and the journal

- **[docs/future.md](docs/future.md)** — the moment Ryan says he has an idea, it
  goes here, before anything else happens to it. Nothing in it is a commitment
  and nothing in it has been verified.
- **[JOURNAL.md](JOURNAL.md)** — the one repository journal. Its **Session
  log** gains an entry every slice, epic or session, written **before the turn
  goes back to Ryan** rather than when he asks for it. Its **Decisions and
  lessons** track gains the durable explanation when a slice teaches something
  worth keeping, and **Open** holds verified loose ends. One file keeps the
  evidence and the explanation together without two journals drifting.

### Product standard

Build exemplary code:

- clean, readable, and lightweight
- highly reusable
- fairly highly configurable without becoming feature-heavy
- comparable in quality and polish to Telerik, but intentionally leaner
- browser-compatible by default
- CSS that is very well organized and thoughtfully implemented

If user says he has some ideas for later, flesh them out and add them to a file
called future.md. Create it if need be.

Favor simple, durable abstractions over large option surfaces. Every component
should be easy to understand, easy to consume, and safe to ship.

### Ending a work session

A **work session** ends whenever you finish what was asked and go idle waiting
for the next prompt — not only at the end of a large multi-slice request.
After every turn, whenever a notable chunk of work was done, add an entry to
the **Session log** in [JOURNAL.md](JOURNAL.md). If the work produced a durable
decision or lesson, update that track in the same file too.

Make this a habit rather than something to be asked for each time:

1. **Commit.** Never go idle on an uncommitted working tree. Unattended changes
   are easy for another session to trip over, and sessions here run in
   parallel worktrees.
2. **Merge the work to `dev-claude`**, the branch that collects finished session
   work. Create it if it does not exist yet (`git branch dev-claude` from the
   current tip, then push it).
3. `dev-claude` lives in the **primary checkout**, not in a session's own
   worktree under `.claude/worktrees/`. Merge outward into it; do not leave the
   work stranded on the session branch, and do not treat the copy inside a
   worktree as the real one.

Prefer a rebase onto `dev-claude`'s tip before pushing, so the branch keeps a
linear history when several sessions land on it. A plain fast-forward needs no
rebase. Never force-push it — another session's work is likely sitting there.

- **Commits here can reach `origin` without an explicit push.** Tooling outside
  the session has been observed pushing branches and rebasing `Main-RELEASE`
  onto a session's commit. Check the server with `git ls-remote --heads origin`
  rather than trusting local refs, and never tell the user something is
  unpushed without looking.
- **Pushing `Main-RELEASE` publishes.** It is the pipeline's trigger, so it
  packs every NuGet project and pushes with skip-duplicate, publishes
  `@electricblazor/react` to the npm registry (skipped when the feed already
  has that version), and redeploys both demo sites. Land session work on
  `dev-claude`, and treat a `Main-RELEASE` push as a deliberate release.

Close every work session with the block below, after any other comments. Bold
each heading, keep one blank line between sections, and leave the `[[SUMMARY]]`
marker unbolded on its own line. Length guidance is in the template; stay
within it.

`Things You Have To Do` is for work that only the user can carry out —
credentials, approvals, machine configuration, anything outside the repository.
`Git Status` reports the actual state of the working tree: branch, whether
anything was committed, and what is left uncommitted.

[[SUMMARY]]

**What Got Done:** 1-4 sentences.
--
**What Didn't Get Done:** 1-3 sentences.
--
**What I Suggest Doing Next:** 1-4 sentences.
--
**Things You Have To Do:** 1-4 sentences.
--
**Git Status:** 1-3 sentences.
--
