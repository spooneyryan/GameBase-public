# GameBase, for agents

You are an agent and someone has pointed you at this repository. Find your
job below, and read [section 2](#2-which-piece-when) whatever it
is: its rules decide most questions here, and every one of them was learned the
expensive way.

| You are here to… | Read |
|---|---|
| **start a new game** on GameBase | [Starting a new game](#starting-a-new-game), next: the whole procedure, seven steps. Then the guide it leaves in the new project |
| **build or extend a game** on these packages | [1. What is here](#1-what-gamebase-is-and-what-is-in-it), [2. Which piece, when](#2-which-piece-when), [3. Consuming the packages](#3-consuming-the-packages) |
| **add two-player co-op** to a game | [4. Adding co-op to a game](#4-adding-co-op-to-a-game) — the one procedure you must read start to finish |

Human instructions win over this file. Where this file and an installed
package's `.d.ts` disagree, the declaration is right and this file is stale;
say so and fix it.

## Starting a new game

Someone has said "use GameBase for a new game". GameMaker, this repository's
generator, writes the project; the job is to run it with the right choices
and then work in what it wrote. Run each command on its own.

1. **Have a checkout of this repository**, and Node 22.13 or newer. If there
   is no checkout on this machine, clone the public copy, which asks for no
   account: <https://github.com/spooneyryan/GameBase-public>. Steps 2 to 5
   run inside it.

2. **Get the checkout ready**, after cloning and again after every pull:

   ```bash
   npm run setup:clone
   ```

   It installs and builds what a project needs from the checkout, and says so
   in one line when there is nothing to do.

3. **Choose the features.** This prints every one GameMaker offers, with the
   id to pass and what each requires:

   ```bash
   npm run builder:catalog
   ```

   Take the choice from what the human asked for, with
   [section 2](#2-which-piece-when) for what each piece is and when not to
   reach for it. Ask when the genre, or whether the game is two-player, is
   not clear: those two decide the shape of the project, and co-op is far
   cheaper to choose now than to add later.

   A genre pack is one particular game's rules, not a theme. `genre.maze` is
   a maze *bomber*: bombs, bricks, and a round that ends when the enemies
   are cleared or one seat is left. It has no exit to reach, so a game about
   finding the way out of a maze is not that pack. Read a pack's label and
   summary in the catalog, and its section in
   [packages/arcade/README.md](packages/arcade/README.md), before choosing
   it. When what was asked for is a different game, leave the genre out,
   build on the foundation ([section 2.3](#23-when-not-to)), and say that is
   what you did. The documents in `docs/` named for a genre (`MAZE.md` and
   the others) are the plans the packs were built from. They are not the
   reference for a pack as it is now.

4. **Decide where the packages come from.** `--local` links the project to
   this checkout by path. It needs no sign-in, and it is the only choice
   without access to the package feed; the project then builds only where
   the checkout sits at the same relative path. Without `--local` the project
   installs released packages from the feed, which is the form for a project
   a pipeline or another machine will build, and which needs this machine
   signed in first ([section 3](#3-consuming-the-packages)).

5. **Plan, then write.** Given `--out`, the command runs here and opens no
   wizard. With `--plan` it prints what it would do and writes nothing:

   ```bash
   npm run create:game -- --name "My Game" --out ../MyGame --features arcade.input,genre.maze --local --plan
   ```

   `--out` is the folder the game is written to, and it belongs outside this
   checkout and outside any other repository, where the human keeps their
   projects. Ask when you do not know where that is. A relative `--out` is
   taken from the root of this checkout, whichever folder the command is run
   in, so `../MyGame` is a folder beside the checkout; an absolute path
   leaves no doubt. With `--local` the game and the checkout must afterwards
   stay where they are relative to each other, which is one more reason to
   choose the place once.

   Read `targetDir` (the folder it will write, in full), `shell` (the build
   it inferred, and why), `automaticFeatures` (what your choices pulled in)
   and `caveats` (what stays true after generation). Then run the same
   command without `--plan`. It never writes into a folder that is not
   empty, never installs, never signs in, and never runs git: what it writes
   has a `.gitignore` and is not yet a repository.

6. **Prove the project, from inside its folder:**

   ```bash
   npm install
   ```

   ```bash
   npm test
   ```

   ```bash
   npm run build
   ```

   Then `npm run dev`, and look at it in a browser: each feature chosen has
   a demo that runs.

   Version control is the human's to decide, and nothing here has started
   it. Once the three commands pass, offer `git init` and a first commit, so
   the starter is on record before it is changed. Create no remote, push
   nothing and set up no hosting unless asked: where a game lives, and
   whether it is public, is not a choice to make for someone.

7. **Read the project's own `AGENTS.md`.** It is the guide from here on: what
   was chosen, the API of each feature, and the rules for turning the starter
   into a game. Come back to this file for which piece to reach for when
   ([section 2](#2-which-piece-when)) and before adding co-op
   ([section 4](#4-adding-co-op-to-a-game)).

`npm start` opens the same generator as a wizard in a browser, which is the
form for a person. [docs/GAMEMAKER.md](docs/GAMEMAKER.md) is the full guide
to both.

## 1. What GameBase is, and what is in it

The shared runtime for Chris and Ryan's browser games — Starline, Pinball
Construction Set, Platformer Construction Set, Centipede and SpeegeBall among
them — and the generator that starts the next one. Five packages ship from one
repository on **one version number** to **one Azure Artifacts feed**
(`GameBase`, answering npm and NuGet). The `@ccllc` scope is private, and a
game's `.npmrc` routes only that scope to the feed. What belongs here is
mechanism that two games actually need, never one game's content.

This section is the map. [docs/FEATURES.md](docs/FEATURES.md) is the list:
every entry point, factory, editor, catalog feature and site page, with where
each runs and where it is documented, held complete by
`tests/feature-map.test.mjs`. Look there before building something that may
already exist.

### The packages

| Package | Kind | What it is | Needs | Take it when |
|---|---|---|---|---|
| **`@ccllc/arcade`** | npm | the browser game runtime: settings, documents and shelves, the loop, input, display, render caches and the pixel presenter, skins, the HUD, sprites, bullet patterns, sound, music, explosions, physics, seven genre simulations, 3D views, telemetry | a browser. **No build step and no dependencies**: plain ES modules with hand-written `.d.ts`, loadable through an import map | any browser game. It has no opinion about multiplayer |
| **`@ccllc/studio`** | npm | React authoring surfaces over arcade's document formats: the sprite editors (pixel, image, vector) and the hit-shape editor, the animation, tileset, bullet-pattern, sound-effect, music and explosion designers, schema-driven property fields, the shared editor chrome, and the construction-set shell (the frame, the rails, the help and settings sheets, the launcher) | React 19+ and a bundler; peer-depends on `@ccllc/arcade`; its stylesheet imported once. The one package here that ships compiled output | a construction set or an in-game editor. Its `./render` subpath draws saved sprites at play time with no React in it |
| **`@ccllc/coop`** | npm | deterministic lockstep with rollback, the client half. `./determinism` (seeded PRNG, fingerprints, packing, `coopUrl`), `./replay`, `./spectate`, `./direct` (frames over a WebRTC channel too, opt-in) | a deterministic fixed-timestep simulation first, which is most of the work | two players in one match |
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
| `platform` | `display` `presentation` `input` `pad-seats` `pad-nav` `controls` `touch` `audio` `music` `midi` `lifecycle` `frame-cap` `camera-gestures` | canvas sizing with DPR, letterboxing and pointer mapping; full screen and a remembered window size; keyboard, gamepad and virtual controls behind one action map; which pad is whose, and menus by pad; controls a player sets, kept per pad; the shared audio context; per-level music with crossfades; a MIDI keyboard as an input; pause on hide and blur; a player's frame-rate ceiling; wheel, drag and pinch for a camera |
| `render` | `layers` `sprites` `presenter` `motion` `view-camera` | canvases cached on a key so unchanged pixels are never repainted, scrolling tilemaps on the same idea and big worlds in chunks for a camera that zooms, a sprite cache that bakes procedural and raster art alike, the final nearest-neighbour pass with scanline, LCD and CRT filters, poses interpolated between fixed steps, and the view camera: follow, zoom, pan, shake |
| `skin` | `contract` `skin` `skins` | validated visual tokens that reach both DOM variables and canvas colours, derived from a hue or loaded from a file |
| `hud` | `contract` `format` `css` `view` `presets` `document` | the heads-up display as a document: score, lives, time, bars and text in seven slots, style tokens as `--hud-*` variables, the author's own CSS over published hooks, mounted in a shadow root and fed values outside the step |
| `editor` | `selection` `commands` `keymap` `tiles` `shell` | the headless half of a construction set: selection, undoable commands, key bindings, tile-grid painting, and the one key table and preferences schema every set shares |
| `sprite` | `assets` `document` `animation` `gif` `quantize` | the three sprite kinds and their document, animation clips, GIF decoding, palette quantization |
| `patterns` | `patterns` `document` | designed projectile fire: authored patterns advanced deterministically |
| `sfx` | `synth` `player` `renderer` `worker` `document` | an 8-bit synth whose sounds are data, not assets, with cached playback, off-thread rendering and WAV export |
| `song` | `tone` `contract` `stream` `player` `midi` `midi-player` `document` `samples` | music as data: gated synth tones, a song document of tracks, patterns and clips, one stream that renders it (to a seamless loop, a WAV, or live against the audio clock), Standard MIDI Files in and out, and a MIDI file player that needs no song |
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
catalogs **38 features in four groups** — browser foundation, genre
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
have been. `npm run setup:clone` runs the two when they are needed, and
`GameMaker.bat` runs that before it opens the wizard.
[The guide](docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed) has the rest.

### Also in the repository

| | |
|---|---|
| [examples/air-hockey](examples/air-hockey/game.ts) | a complete two-player game in one file; `npm run sample` plays it in two windows over the real relay |
| [examples/host](examples/host/Program.cs) | the smallest ASP.NET host: static files and the relay, eight lines |
| [examples/raylib-pacing](examples/raylib-pacing/README.md) | the pacing probe in native C# over Raylib, for comparing a browser and a native window on the same scene |
| [templates/game](templates/game) | what the co-op preset scaffolds |
| [site/](site/) | the documentation site with live demos; `npm run site`. [site/README.md](site/README.md) has its pages, how it is built and where it is hosted |
| [docs/](docs/README.md) | the map of every document: the feature map (`FEATURES`), the genre plans (`PLATFORMER`, `CANNON`, `MAZE`, `TOPDOWN`, `WHEELS`, `RACING`, and the racer construction set's `RACER-CONSTRUCTION-SET`), the editor standard (`EDITOR-UX`) the construction-set shell standard (`SHELL`) and the plan for one GameBase app over the sets (`GAMEBASE-APP`), the Node relay plan (`COOP-RELAY`) and the direct-link design (`COOP-DIRECT`), the co-op guides (`INTEGRATION`, `DETERMINISM`, `TROUBLESHOOTING`), and the operating guides (`CONSUMING`, and for whoever maintains GameBase the release, packaging, upkeep and hosting guides) |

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
| a pad for each player | `createPadSeats`, `forSeat(seat)` as each player's `createInput` `getGamepads` | `getGamepads()[seat]`, which is indexed by connection slot and hands a lone pad to player two |
| menus a pad can work | `createPadNav` over the game's DOM screens; `ownKeys` for a screen that answers arrows itself | a pad branch in every screen's key handler |
| controls a player can change | `createBindings` beside the input, and `createControlsScreen` for the page; `input.rebind` and `input.capture` under them | a second `createInput` built from saved keys; pad buttons fixed in code |
| settings that persist and validate | `defineSettings` | ad hoc `localStorage` reads |
| a save or level file | `defineFormat`, then `defineLibrary` for the shelf and `createDocumentSession` for the editor | `JSON.parse` scattered through the UI |
| a shelf that has outgrown localStorage | `createIndexedDbStorage` as the library's `storage` | a bigger localStorage; there is none |
| a high-score table | `defineScoreboard`: `rankFor` and `qualifies` before the initials prompt, `submit` at the end of a run | |
| undo | `createHistory`; `editor/commands` inside a construction set | |
| property panels driven by a schema | `defineFields` (`core/fields`) with `FieldsPanel` from studio | |
| pixel art enlarged cleanly, with scanlines, an LCD grid or a CRT tube | `createPixelPresenter` (`render/presenter`); present every frame when `crt` is on | CSS scaling |
| a map that scrolls without repainting every frame | `createTileLayer`; `createChunkedLayer` when the camera zooms or the world is large; `createLayerCache` for any picture with a key | repainting paths per frame, measured at 3.35 ms against 0.011 ms |
| a camera that follows, zooms and pans | `createViewCamera` (`render/view-camera`), `attachCameraGestures` for wheel, drag and pinch | a camera inside `step`, unless it decides what happens (an auto-scroller's edge); a second hand-rolled zoom-about-the-pointer |
| a 3D view of a top-down game: a chase or cockpit camera, the map stood up, cars as models | `@ccllc/arcade/view3d`, with three.js handed in (`createStage3d`, `createFollowCamera`, `buildTileTerrain`, `createCarKit`); a race from `racing` is `createRacingView3d` in `view3d/racing`. See docs/VIEW3D.md | importing three from a package, or into the first bundle: `await import('three')` the first time a 3D view is asked for; anything in the 3D view the simulation reads |
| a frame-rate ceiling the player sets | `createFrameCap` as `createLoop`'s `requestFrame` and `cancelFrame` | skipping frames by elapsed time, which turns 90 on a 120 Hz screen into 60 |
| sounds and effects in a co-op game | `createSettledEvents` (`@ccllc/coop`): file in `step`, undo in `restore`, drain to `settled` each frame | playing them from `step`, which a rollback replays |
| sprites, procedural or raster | `createSpriteCache`; the document and editors under `sprite` and studio | |
| a character with a walk cycle | an `AnimationSet` (`sprite/animation`): clips of frames, and `states` binding one to each state the game reports. `AnimationStudio` composes them; `drawAnimationState` (`@ccllc/studio/render`) draws one, `animationFrameAt` answers without drawing | a frame counter in the render loop, and a second copy of it in the editor |
| a theme that reaches the canvas | `deriveSkinFromHue`, `useSkin`, `skinCanvasColors` (`skin`) | a second palette in the drawing code |
| a score, lives, a timer or a health bar on screen | `createHudPreset` or a designed document, `mountHud` over the canvas, `update` from the render pass (`hud`) | `fillText` inside the render loop, or a hand-positioned div per readout |
| sound effects with no asset pipeline | `createSfxPlayer` over an `SfxDefinition`; `createSfxRenderer` off-thread; `sfxToWav` to export | |
| background music | `createMusic`, `playFor` at every level start, `null` for silence | |
| music written as a song, with no audio file | a `SongDefinition` (`@ccllc/arcade/song`) and a `createMusic` track `{ render: (rate) => renderSong(song, { sampleRate: rate, loop: true }) }`; `MusicStudio` (`@ccllc/studio`) to write it | a second music player beside `createMusic` for a fixed theme |
| music that changes while it plays, or live keys | `createSongPlayer`: `play`, `update(song)`, `noteOn`/`noteOff` | rendering the whole song again on every edit |
| a `.mid` file played, with no designer | `createMidiPlayer` (`@ccllc/arcade/song`): `await load(url)`, check `ok`, then `play`/`pause`/`seek`; `renderMidi` for a `createMusic` track | `midiToSong` then `createSongPlayer`: a song keeps one tempo and drops what does not fit |
| a MIDI keyboard | `createMidiInput` (`@ccllc/arcade/platform`): `connect()` from a click, and show its `error` | calling `navigator.requestMIDIAccess` and assuming it exists |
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

**Starting a new game** is [the procedure at the top of this
file](#starting-a-new-game). In short: `npm start` (the same as
`npm run create:game`), from this repository. It chooses the packages, explains the consequences, and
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

