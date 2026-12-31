# Everything in GameBase

Every piece GameBase ships, on one page: what it is, the name you import, the
page of the site where it runs, and the document that explains it. The other
guides each go deep on one thing. This one is the list, for the question the
others cannot answer — *is there already something for this?*

**It is kept complete by a test.** `tests/feature-map.test.mjs` reads the
package manifests, the modules they export, the GameMaker catalog and the
site's pages, and fails when one of them has something this page does not
name. A new entry point, factory, editor, catalog feature or site page
therefore arrives here in the change that adds it, or the gate goes red.

How to read a row: the **name** is what you import, **runs at** is a page of
this site where you can use it, and **read** is the reference. "No page" means
nothing on the site exercises it yet — the reference and the tests are what
there is.

## The five packages

| Package | What it is | Reference |
|---|---|---|
| `@ccllc/arcade` | The browser-game foundation and the genre packs. Plain ES modules, no framework, no build step required. | [packages/arcade/README.md](../packages/arcade/README.md) |
| `@ccllc/studio` | React editors over the documents arcade defines: sprites, animations, tilesets, hit shapes, bullet patterns, sounds, explosions — and the construction-set shell they sit in. | [packages/studio/README.md](../packages/studio/README.md) |
| `@ccllc/coop` | Two-player co-op in the browser: lockstep with rollback, plus the determinism kit, match replay and spectating. | [packages/coop/README.md](../packages/coop/README.md) |
| `@ccllc/coop-testkit` | The bad-link test harness every co-op game is required to pass: a fake relay, simulated links, and one health assertion. | [packages/coop-testkit/README.md](../packages/coop-testkit/README.md) |
| `CCLLC.Coop.Relay` | The .NET relay the co-op session pairs through. One static class dropped into an ASP.NET host. | [packages/relay/README.md](../packages/relay/README.md) |

The npm packages come from the private Games feed —
[CONSUMING.md](CONSUMING.md) is how a game gets them — or straight from a
clone of this repository, linked by path, which needs no feed at all.
`npm start` picks among everything below for you and writes either form; see
[GameMaker](#gamemaker-the-38-features-you-can-select).

## The foundation: `@ccllc/arcade`

Each sub-path is its own import. `@ccllc/arcade` itself re-exports `core`,
`platform`, `skin`, `telemetry` and `net` for a game that wants one import
line; everything else is reached by its sub-path.

### Time, storage and documents — `@ccllc/arcade/core`

No DOM assumptions: all of it runs in Node, a worker, or a test.

| Piece | Names | What it does | Read |
|---|---|---|---|
| Game loop | `createLoop` | A fixed timestep by default, a clamp on long frames, and rendering that continues while paused. | [core/loop](../packages/arcade/README.md#coreloop) |
| Settings | `defineSettings` | One namespaced key, one schema, one sanitizer; versioned with migration; falls back to memory when the browser blocks storage. | [core/settings](../packages/arcade/README.md#coresettings) |
| High-score board | `defineScoreboard` | A persistent top-N table with the cabinet rules: a tie files under the earlier entry, and the rank is known before the initials prompt. | [core/scores](../packages/arcade/README.md#corescores) |
| Documents | `defineFormat`, `DocumentError` | The envelope, migration and transport of a save or level file: refuses another application's file or a newer version, and carries share links with a byte cap. | [core/document](../packages/arcade/README.md#coredocument) |
| Library shelf | `defineLibrary` | Named documents plus a working draft, with a cap and name-collision handling. | [core/library](../packages/arcade/README.md#corelibrary) |
| Document session | `createDocumentSession` | One meaning for New, Open, Save, Save as, Rename, Duplicate and Delete, for every editor to draw over. | [core/session](../packages/arcade/README.md#coresession) |
| Storage | `resolveStorage`, `probeStorage`, `createMemoryStorage` | `localStorage` that never throws at a call site, and tells you whether what you got survives a reload. | [core/storage](../packages/arcade/README.md#corestorage) |
| IndexedDB shelf | `createIndexedDbStorage`, `createIndexedDbBackend`, `createIndexedDbMemoryBackend` | The same shape over IndexedDB, for a shelf that has outgrown localStorage's five megabytes. | [core/idb-storage](../packages/arcade/README.md#coreidb-storage) |
| Undo history | `createHistory` | The undo stack, with coalescing, that the editors and `useHistory` are built on. | [core/history](../packages/arcade/README.md#corehistory) |
| Field schemas | `defineFields` | Describe a document's editable fields once; `FieldsPanel` in the studio draws them. | [core/fields](../packages/arcade/README.md#corefields) |
| Frame rate and quality | `createPerformanceMonitor` | A frame sampler that judges the rate against what the display has actually reached, and lowers or restores quality without flapping. | [core/perf](../packages/arcade/README.md#coreperf) |
| Frame pacing | `createPacingMonitor` | Every frame's delta, reported as a distribution — median, p95, p99, worst — for the one late frame an average cannot see. | [core/pacing](../packages/arcade/README.md#corepacing) |
| Deterministic trigonometry | `sin`, `cos`, `tan`, `atan2`, `hypot`, … | Sine and cosine that return the same bits on every engine, for lockstep, replays and seeded runs. | [core/trig](../packages/arcade/README.md#coretrig) |
| Sticks | `resolveStick`, `stickFromKeys`, `stickFromPointer`, `packStick`, `unpackStick`, `snapStick` | A control vector from a stick, keys or a pointer, at any angle, eight ways or four, quantized so it goes straight into a simulation. | [core/stick](../packages/arcade/README.md#corestick) |
| Self-reporting | `createReporter` | The optional sink a module reports its own events through: anything with an `event(name, data)` method, which `createTelemetry` satisfies. | [The library reports on itself](../packages/arcade/README.md#the-library-reports-on-itself) |
| Validators | `boundedNumber`, `boundedInteger`, `boundedString`, `oneOf`, `hexColor`, `isSafeCssValue`, `safeFilename`, `uniqueId` | The clamps and checks every format here is written with. | [core/validate](../packages/arcade/README.md#corevalidate) |

Runs at: every example on the site drives its simulation through the loop;
the settings, session and library are what [shell.html](../site/shell.html)
saves with. The scoreboard, the IndexedDB shelf and the two monitors have no
page of their own.

### Screen, controls and sound — `@ccllc/arcade/platform`

| Piece | Names | What it does | Read |
|---|---|---|---|
| Display | `createDisplay` | Sizes the canvas, letterboxes a design resolution, sets the transform, and maps a pointer back to world units with `toWorld`. | [platform/display](../packages/arcade/README.md#platformdisplay) |
| Full screen | `createPresentation` | Full screen with a windowed size that survives the round trip; prefers a desktop bridge over the DOM API. | [platform/presentation](../packages/arcade/README.md#platformpresentation) |
| Input | `createInput` | Keyboard, gamepad and pointer behind one action map; `axis` for one dimension and `stick` for a vector; releases everything on blur. | [platform/input](../packages/arcade/README.md#platforminput) |
| Pad seats | `createPadSeats` | Which controller is whose: a seat claims a pad by id and slot and keeps it through unplugs; `forSeat` is the `getGamepads` for that player's `createInput`. | [platform/input](../packages/arcade/README.md#pad-seats) |
| Player-set controls | `createBindings`, `createControlsScreen`, `assignControl`, `controlLabel` | Keys and pad controls a player chooses, kept between visits: keys once, pad controls per pad id. A table of "press a button" cells a pad can work; a control given to one action is swapped with what it replaced. Under it, `input.rebind`, `input.bindings` and `input.capture`. | [platform/input](../packages/arcade/README.md#controls-a-player-sets) |
| Menus by pad | `createPadNav` | Any pad moves round the game's DOM screens: spatial focus by d-pad or stick, `[data-pad-group]` as one stop, A clicks, B and Start are Escape, presses dropped as a screen opens. | [platform/input](../packages/arcade/README.md#menus-by-pad) |
| Touch controls | `createTouchControls`, `drawTouchControls`, `defaultTouchLayout`, `isTouchPrimary` | A virtual stick and buttons that feed the same action map, so the game needs no changes. `drawTouchControls` is a default picture a game may replace with its own. | [platform/touch](../packages/arcade/README.md#platformtouch) |
| Tones | `createAudio` | A small Web Audio synth: declared tone and noise sounds on one master bus, with a cooldown per effect so a burst of collisions does not stack into a click. | [platform/audio](../packages/arcade/README.md#platformaudio) |
| Background music | `createMusic` | Tracks assigned per level, one sounding at a time, with crossfades, looping and volume. A track is a recorded file, or a `render` function — which is how a song from `@ccllc/arcade/song` plays. | [platform/music](../packages/arcade/README.md#platformmusic) |
| MIDI keyboard | `createMidiInput`, `readMidiNote` | A MIDI keyboard as an input device: asked for once from a click, every input heard, one plugged in later picked up, and four named ways to fail. | [platform/midi](../packages/arcade/README.md#platformmidi) |
| Lifecycle | `createLifecycle` | Pause when the tab is hidden or the window loses focus, release held inputs on blur, and resume the audio context on the first gesture. | [platform/lifecycle](../packages/arcade/README.md#platformlifecycle) |
| Frame cap | `createFrameCap` | At most N frames a second on a steady beat, as `createLoop`'s scheduler; a function cap applies a setting live. | [platform/frame-cap](../packages/arcade/README.md#platformframe-cap) |
| Camera gestures | `attachCameraGestures` | Wheel zooms about the pointer, a drag pans past a few pixels, two fingers pinch and pan, for a view camera; eats the click that ends a drag and leaves the HUD's buttons alone. | [render](../packages/arcade/README.md#render) |

Runs at: [shell.html](../site/shell.html) uses the display, full screen and
input together. Touch controls, music and the tone player have no page.

### Drawing — `@ccllc/arcade/render`

| Piece | Names | What it does | Read |
|---|---|---|---|
| Pixel presenter | `createPixelPresenter` | Enlarges a fixed-size framebuffer with nearest-neighbour sampling, then optionally adds scanlines, an LCD grid or a CRT tube, with a modern overlay at its own resolution. | [render](../packages/arcade/README.md#render) |
| Layer cache | `createLayerCache` | Paints a layer once and blits it until its key changes. | [render](../packages/arcade/README.md#render) |
| Tile layer | `createTileLayer` | A tilemap painted once and blitted until something changes. | [render](../packages/arcade/README.md#render) |
| Chunked layer | `createChunkedLayer` | A big world as square chunks, painted when first seen within a per-frame budget and kept while there is room: the tile cache for a camera that zooms. | [render](../packages/arcade/README.md#render) |
| View camera | `createViewCamera` | What a view shows: follows a target with a dead zone, zooms in log space about a point, pans, pinches and shakes, kept inside the world and applied with pixel-snapped edges. Presentation only. | [render](../packages/arcade/README.md#render) |
| Sprite cache | `createSpriteCache` | Bakes a sprite — a picture, or a recipe of paths and fills — into pixels once, and draws the pixels from then on. | [render](../packages/arcade/README.md#render) |
| Motion interpolator | `createMotionInterpolator` | Remembers where everything was one step ago, so a renderer can draw between fixed steps and motion is as smooth as the display instead of as coarse as the simulation. | [render](../packages/arcade/README.md#render) |

Runs at: [shell.html](../site/shell.html) — Present, with the picture filter
chosen in its Settings sheet — and the tile layer under
[runnjump.html](../site/runnjump.html).

### Skins — `@ccllc/arcade/skin`

Validated visual tokens shared by the DOM chrome and the canvas. `useSkin`
writes the `--game-*` variables and returns the canvas colours;
`deriveSkinFromHue` makes a whole palette from one number; `builtInSkins`
ships seven (`workshop`, `sector`, `voidcut`, `starship`, `ember`, `paper`,
`high-contrast`); `defineSkinFormat`, `parseSkinFile`, `serializeSkin` and
`downloadSkin` are the skin file, and `parseSkinFile` treats what it reads as
hostile. `applySkin`, `skinToCss` and `skinCanvasColors` are the halves
`useSkin` is made of.

Runs at: [skins.html](../site/skins.html), and the picker in this site's top
bar. Read: [skin](../packages/arcade/README.md#skin).

### HUD — `@ccllc/arcade/hud`

The heads-up display as a document: readouts in five kinds (number, icons,
time, bar, text), seven slots around the play field, style tokens, and the
author's own CSS over published hooks. `defineHudFormat` is the file,
`createHudPreset` gives the five starting points (Arcade, Modern, LCD,
Backglass, Platformer), `mountHud` puts it in a shadow root and takes values
outside the simulation step, and `hudToHtml`, `hudToCss` and `sanitizeHudCss`
are the pieces for a host that renders its own.

Runs at: [hud.html](../site/hud.html). Read: [hud](../packages/arcade/README.md#hud).

### Sound effects — `@ccllc/arcade/sfx`

Synthesized effects as versioned documents, with no asset pipeline.
`defineSfxFormat` is the file; `createSfxPreset` and `createDefaultSfx` start
one (Coin, Laser, Explosion, Powerup, Hit, Jump, Blip, Buzzer);
`createSfxPlayer` plays and caches them in a game; `renderSfx` produces the
samples and `createSfxRenderer` does it off the main thread in a worker;
`sfxToWav` and `samplesToWav` make a WAV file; `mutateSfx` and `randomSfx`
are the designer's dice.

Runs at: [sfx.html](../site/sfx.html). Read: [sfx](../packages/arcade/README.md#sfx).

### Music — `@ccllc/arcade/song`

A tune as a versioned document, with no audio file. A song is tones, tracks
that play them, patterns of notes and clips that place patterns on a
timeline. `defineSongFormat` is the file; `createDefaultSong` is a blank one
and `sampleSong` a finished one; `normalizeSong` repairs anything it is
handed. A tone is a gated synth voice — `createToneVoice` is one sounding
note, `renderTone` a whole one as samples — and `createTonePreset` names
eighteen to start from (`TONE_PRESETS`), with `normalizeTone`,
`TONE_RANGES` and `TONE_FIELDS` as the schema a designer builds on.
`createSongStream` is the one place notes become samples; `renderSong` runs
it to the end, seamless when asked to loop, and `songToWav` writes that as a
file; `createSongPlayer` runs it against the audio clock, takes a new
document under a song that is playing, and plays live keys over it.
`songToMidi` and `midiToSong` are Standard MIDI Files out and in, for
editing. `songEvents`, `songLength` and `songDuration` read a song;
`pitchToFrequency` and `pitchName` read a note.

**A MIDI file, played**, with no song, no designer and no React.
`createMidiPlayer` loads a `.mid` from a URL, a file picker or bytes and
plays, pauses, seeks and loops it in seconds. `parseMidi` is the reader under
it: every track on one clock, so tempo changes, the sustain pedal and each
channel's programme and volume are heard as written. `createMidiStream` is
the file as samples a block at a time and `renderMidi` the whole piece, a
seamless loop for a `createMusic` track. The instruments are the built-in
tones by General MIDI family (`midiProgramTone`, `midiDrumTone`) unless
`tones` says otherwise. `createNoteStream` is the mixer under a song and a
MIDI file alike, and `renderStream` runs any stream to its end.

Runs at: [music.html](../site/music.html). Read: [song](../packages/arcade/README.md#song).

### Explosions — `@ccllc/arcade/burst`

Designed explosions: one document in five layer kinds (spark, smoke, shard,
ring, flash). `defineBurstFormat` is the file, `createBurstPreset` gives Blast,
Puff, Sparkle, Shockwave and Debris, `createBurstRuntime` plays them in a
game, `drawBurst` draws one frame smooth or pixel-snapped, `bakeBurstSheet`
bakes a sprite sheet and `burstToSvg` exports a frame as SVG.

Runs at: [burst.html](../site/burst.html). Read: [burst](../packages/arcade/README.md#burst).

### Bullet patterns — `@ccllc/arcade/patterns`

Versioned, reusable projectile patterns that advance deterministically.
`defineBulletPatternFormat` is the file, `createPatternPreset` and
`createDefaultBulletPattern` start one (nine presets, from Spiral to Aimed
Fan), `createBulletPatternRuntime` fires it in a game, and `createOscillator`,
`createAutomation` and `createDefaultSpawn` are the modulation it is built
from. The same names are still exported from `@ccllc/arcade/shmup`, where
they used to live.

Runs at: [patterns.html](../site/patterns.html), and in the shooter at
[playground.html](../site/playground.html). Read: [patterns](../packages/arcade/README.md#patterns).

### Sprites and animation — `@ccllc/arcade/sprite`

The three sprite kinds — a pixel grid, a full-resolution image, vector
shapes — and the animation set over them. `defineSpriteFormat`,
`defineSpriteLibraryFormat` and `defineAnimationFormat` are the files;
`decodeGif` reads an animated GIF frame by frame; `quantizeRgba`,
`resampleRgba` and `rgbaToPixels` turn a picture into a palette grid; and
`clipForState`, `clipFrameAt` and `animationFrameAt` answer which frame to
draw now.

Runs at: [studio.html](../site/studio.html). Read: [sprite](../packages/arcade/README.md#sprite).

### Rigid bodies — `@ccllc/arcade/physics`

`createPhysicsWorld`: boxes and circles under gravity that stack, topple,
slide, bounce and sleep, with explosions as a radial impulse applied where the
blast reaches each body. `collideBoxes`, `collideCircles` and
`collideBoxCircle` are the contact tests on their own.

Runs at: [cannon.html](../site/cannon.html), whose genre pack is built on it,
and the table in [shell.html](../site/shell.html). Read: [physics](../packages/arcade/README.md#physics).

### Editors without a screen — `@ccllc/arcade/editor`

The construction-set half of a game with no opinion about how it is drawn:
nothing here touches the DOM, React or a canvas.

| Piece | Names | What it does |
|---|---|---|
| Selection and commands | `createSelection`, `createEditorCommands` | Select, move, duplicate, delete, reorder and nudge, with undo coalescing. |
| Keymap | `createKeymap`, `keymapConflicts`, `describeShortcuts`, `chordLabel` | One key table per editor, checked for conflicts, and described for a help sheet that cannot drift from it. |
| Tile painting | `paintCell`, `paintLine`, `paintRect`, `fillRegion`, `stampCells`, `liftCells`, `readCell` | The grid operations of a level editor. |
| Shell contract | `defineShellSettings`, `shellBindings`, `shellPresenterOptions`, `readShellHome` | The key table and preferences every construction set shares, the presenter options those preferences mean, and the way back to the launcher. |

Runs at: [shell.html](../site/shell.html). Read: [editor](../packages/arcade/README.md#editor)
and [SHELL.md](SHELL.md).

### 3D views — `@ccllc/arcade/view3d`

A top-down game seen from a car, on the same simulation: Carnage's chase and
cockpit views. three.js is handed in, so the package still depends on nothing.

| Piece | Names | What it does |
|---|---|---|
| Cameras | `chaseShot`, `cockpitShot`, `createFollowCamera`, `turnToward`, `projectToView`, `CHASE_DEFAULTS` | Where a camera riding with a car goes, pulled in over walls; one that trails, swings back after a drag, and shakes. Plain numbers. |
| Meshes | `createMeshBuilder`, `hash`, `rgb` | Flat-shaded triangles as arrays a drawing library takes as they are. |
| Tile terrain | `buildTileTerrain`, `TILE_STANDS`, `TILE_TERRAIN_DEFAULTS` | A tile grid stood up into mounds, blocks and pits, with a height per tile. |
| Stage | `createStage3d`, `createBillboards`, `createDecals`, `createGroundPicture`, `createPool`, `gritTexture`, `meshFromData`, `seededStream`, `SUN_DIRECTION` | Sky, sun and one shadow map, blast lamps, particles, ground marks, and a view per rectangle with a projector for the 2D overlay. |
| Cars | `createCarKit`, `buildSimpleCar`, `carMaterials`, `carRig`, `poseCarModel`, `roundRect` | Cars from boxes, drums and slabs; one ready-made; posed where the simulation has the car. |
| Racing | `racingTrackMesh`, `createRacingView3d`, `RACING_LAYERS`, `RACING_WALL_3D` (from `@ccllc/arcade/view3d/racing`) | A race from `@ccllc/arcade/racing` in 3D. |

No page. Read: [view3d](../packages/arcade/README.md#view3d) and [VIEW3D.md](VIEW3D.md).

### Telemetry — `@ccllc/arcade/telemetry`

`createTelemetry`: off unless switched on, collects nothing identifying,
buffers events and flushes on a timer and when the tab is hidden. Attach a
performance monitor and quality changes are recorded automatically.
`npm run telemetry` starts a development receiver to point it at.

No page. Read: [telemetry](../packages/arcade/README.md#telemetry).

### Recordings, seeded random and transport — `@ccllc/arcade/net`

`createInputRecorder` and `createInputPlayer` are the input log: a replay is a
document plus the inputs pressed on each step, which buys ghost runs, attract
demos and reproducible bug reports with no server. `createSeededRandom` is
there because `Math.random` cannot appear in a recorded simulation.
`createWebSocketTransport` is a socket with backoff and a send queue, and
`createLoopbackPair` runs both ends in memory.

Runs at: no page of its own — every genre pack's recorder is built on the
input log. Read: [net](../packages/arcade/README.md#net).

### Desktop and deployment — `@ccllc/arcade/desktop/` and `@ccllc/arcade/deploy`

`@ccllc/arcade/desktop/electron-main.cjs` and `electron-preload.cjs` are the
Electron bridge `createPresentation` prefers: call `registerArcadeDesktop`
with the window and full screen becomes the real window's. `@ccllc/arcade/deploy`
exports `ARCADE_PUBLIC_PATH` and `runtimeOnly`: where a deployment puts this
package and which of its files a browser needs, so two build scripts cannot
disagree. Tests and type declarations stay behind.

No page. Read: [platform/presentation](../packages/arcade/README.md#platformpresentation)
for the bridge, and [Consuming it from a game](../packages/arcade/README.md#consuming-it-from-a-game)
for `deploy`.

## Genre foundations

Seven headless simulations. Each is deterministic, takes input as data, and
comes with a document format, a recorder and a replay check, so a level is a
file and a run is a recording. GameMaker offers nine genres because two of the
packs carry two games each.

| Import | Genre | Simulation | Document | Record and replay | Runs at | Read |
|---|---|---|---|---|---|---|
| `@ccllc/arcade/shmup` | Scrolling shooter — horizontal, vertical or arena | `createWorld` | `defineLevelFormat`, `defineShmupGameFormat` | `createRunRecorder`, `createRunPlayer`, `replayRun` | [playground.html](../site/playground.html) | [shmup](../packages/arcade/README.md#shmup) |
| `@ccllc/arcade/runnjump` | 2D platformer | `createStage`, `createCampaign` | `defineGameFormat` | `createStageRecorder`, `replayStage` | [runnjump.html](../site/runnjump.html) | [runnjump](../packages/arcade/README.md#runnjump) |
| `@ccllc/arcade/cannon` | Cannon siege | `createSiege` | `defineCannonFormat` | `createCannonRecorder`, `replaySiege` | [cannon.html](../site/cannon.html) | [cannon](../packages/arcade/README.md#cannon) |
| `@ccllc/arcade/maze` | Maze bomber, versus or co-op | `createMaze` | `defineMazeFormat` | `createMazeRecorder`, `replayMaze` | [maze.html](../site/maze.html) | [maze](../packages/arcade/README.md#maze) |
| `@ccllc/arcade/topdown` | Top-down action — quest, crawl or horde | `createRun` | `defineTopdownFormat` | `createTopdownRecorder`, `replayTopdownRun` | [topdown.html](../site/topdown.html) | [topdown](../packages/arcade/README.md#topdown) |
| `@ccllc/arcade/wheels` | Moon rover patrol and stunt bike trials | `createRide` | `defineWheelsFormat` | `createWheelsRecorder`, `replayWheelsRide` | [wheels.html](../site/wheels.html) | [wheels](../packages/arcade/README.md#wheels) |
| `@ccllc/arcade/racing` | RC circuit and tabletop micro racer | `createRace` | `defineRacingFormat` | `createRacingRecorder`, `replayRacingRace` | [racing.html](../site/racing.html) | [racing](../packages/arcade/README.md#racing) |

What else each pack carries:

- **Shooter.** Levels, formations, weapons, shields, satellites and damage;
  hit shapes as circles and polygons or read off the sprite's picture
  (`hitboxFromMask`, `hitboxHitsCircle`); a game document that owns its
  levels and what they share.
- **Platformer.** Tiles with collision shapes, a player with tunable feel
  presets, actors driven by named behaviours (`registerBehavior`), reactions,
  equipment and weapons, cameras, and `createPlayerState` for a host that
  steps the player itself.
- **Cannon.** Materials, damage, targets, shots, turns, score and outcome over
  the rigid-body world.
- **Maze.** Corridors, bombs, chain reactions, authored drops and rule-driven
  enemies — no dice at all, which is what makes it the co-op flagship.
- **Top-down.** Rooms and doors, melee arcs (`createStrike`), spells, three
  camera models, floors generated from a seed (`generateTopdownFloor`), dice
  that snapshot (`createRandomState`), behaviours a game can add
  (`registerTopdownBehavior`), and three sample worlds: `sampleKeepOfKeys`,
  `sampleTheDeep` and `sampleLastStand`.
- **Wheels.** Terrain as a line, a rig on sprung wheels (`createWheelsRider`),
  surfaces with their own grip, and two sample courses: `sampleLunarPatrol`
  and `sampleRidgeRun`.
- **Racing.** A track as a route with walls, drops, ramps and surfaces; a car
  on two friction-limited axles (`createRacingCar`); a computer field that is
  part of the simulation; race or elimination; and two sample tracks:
  `sampleStadiumCircuit` and `sampleBreakfastTable`.

Maze, top-down and racing are each proven over the real co-op session and the
testkit's bad links (`npm run test:maze-coop`, `test:topdown-coop`,
`test:racing-coop`).

## Authoring: `@ccllc/studio`

React editors over the documents above. React and `@ccllc/arcade` are peers,
so the host owns the one copy of each. Import `@ccllc/studio/styles.css` once;
a few custom properties ([Theming](../packages/studio/README.md#theming)) fit
the editors to a game's look.

### Editors and designers

| Component | Edits | Runs at | Read |
|---|---|---|---|
| `SpriteStudio` | Any sprite: picks the editor for its kind. | [studio.html](../site/studio.html) | [Three sprite kinds](../packages/studio/README.md#three-sprite-kinds) |
| `RasterEditor` | A pixel grid: pencil, eraser, fill and eyedropper, flips, and a picture import that is reduced to the palette. | [studio.html](../site/studio.html) | [Three sprite kinds](../packages/studio/README.md#three-sprite-kinds) |
| `ImageEditor` | A full-resolution picture, up to 2048 pixels square: the same tools with a sized brush, crop, scale, zoom, rotate and mirror, and png, jpg, gif and webp import. | [studio.html](../site/studio.html) | [Three sprite kinds](../packages/studio/README.md#three-sprite-kinds) |
| `VectorEditor` | Shapes: rectangle, ellipse, line and pen, with layers and groups. | [studio.html](../site/studio.html) | [Three sprite kinds](../packages/studio/README.md#three-sprite-kinds) |
| `AnimationStudio` | The animation set: clips and their frames over a sprite library, with GIF import. | [studio.html](../site/studio.html) | [The animation designer](../packages/studio/README.md#the-animation-designer) |
| `TilesetStudio` | A platformer tileset: each tile's collision shape, flags and look. | No page | [The tileset designer](../packages/studio/README.md#the-tileset-designer) |
| `HitboxEditor` | The shape a sprite is struck within: circles and polygons over its picture. | No page | [The hitbox editor](../packages/studio/README.md#the-hitbox-editor) |
| `BulletPatternStudio` | A bullet pattern, previewed by the engine the game fires it with. | [patterns.html](../site/patterns.html) | [The pattern designer](../packages/studio/README.md#the-pattern-designer) |
| `SfxStudio` | A sound effect: audition, mutate, import, export, render to WAV. | [sfx.html](../site/sfx.html) | [The sound-effect designer](../packages/studio/README.md#the-sound-effect-designer) |
| `MusicStudio` | A song: a timeline of clips, a piano roll with a key and scale helper, a drum grid, built-in beats, a tone designer, and a keyboard played from the screen, the typing keys or MIDI, with recording, and MIDI, WAV and document export. | [music.html](../site/music.html) | [The music designer](../packages/studio/README.md#the-music-designer) |
| `BurstStudio` | An explosion, layer by layer, drawn as vector and as pixel art at once. | No page — [burst.html](../site/burst.html) designs the same document with its own controls | [Explosion designer](../packages/studio/README.md#explosion-designer) |
| `FieldsPanel`, `FieldControl` | Any document, from a `defineFields` schema: every group and field in order, or one row at a time. | [studio.html](../site/studio.html), [hud.html](../site/hud.html) | [Undo, keys and property rows](../packages/studio/README.md#undo-keys-and-property-rows) |

### The construction-set shell

The frame every GameBase construction set wears, drawn once.
[SHELL.md](SHELL.md) is the standard; [shell.html](../site/shell.html) is a
small construction set built on it.

| Component | What it is |
|---|---|
| `Shell` | The frame: the bar, the main area, the status line, the Edit and Test modes, and Present. |
| `Workspace` | Palette, stage and inspector. Each rail drags to a remembered width, gives up its extra before the stage does, and stacks below the stage's minimum. |
| `RailSections`, `RailSection`, `RailControls` | The fold-up sections of a rail: one open at a time or several, with Expand all and Collapse all. |
| `HelpSheet` | The shortcut sheet, rendered from the keymap itself so it cannot drift from the keys that work. |
| `SettingsSheet` | The preferences every set shares — text size, the played picture, sound, rates, how the rails fold — then the set's own. |
| `Launcher` | One card per construction set: the front door of the GameBase app. |

### Document chrome

One meaning for every document verb, in every editor. [EDITOR-UX.md](EDITOR-UX.md)
is the review that produced it.

| Component | What it is |
|---|---|
| `DocumentBar` | The name, then Save, New, Open, Duplicate, Import, Export and Share over a document session, asking before unsaved work is replaced. |
| `OpenDialog` | The picker behind Open: the shelf newest first, with Open, Rename, Duplicate and Delete, an undo instead of a confirmation, and the samples in a group of their own. |
| `NameField` | The one name field. Editing it names the document and never forks one. |
| `CommitFooter` | Cancel and Save, bottom-right, for an editor that opens as a dialog. |

Runs at: [shell.html](../site/shell.html). Read: [The document bar and the picker](../packages/studio/README.md#the-document-bar-and-the-picker).

### Hooks

| Hook | What it gives |
|---|---|
| `useDocumentSession` | A document session's state as React state. |
| `useHistory` | Undo and redo over `createHistory`. |
| `useKeymap` | An editor's bindings on one listener that cannot go stale. |
| `useShellKeymap` | The app's keys on the window, except while a dialog owns them. |
| `useShellSettings` | A settings store's values as React state. |
| `useNotice` | One status line, said and then cleared. |
| `useDirty`, `useDirtyGuard`, `useUnloadGuard` | Has the document changed, the Cancel that asks, and the browser asking before the tab closes. |
| `useStudioFontScale` | The text-size preference as state. |

### Helpers and `@ccllc/studio/render`

Sprite files: `saveSprite`, `openSprite`, `spriteFormat`. Pictures:
`decodePicture`, `pictureToRaster`, `pictureToAnimation`, `imageAsset`,
`blankImageAsset`. Hit shapes: `drawHitbox`, `rasterizeHitMask`. Keys:
`editorBindings`.

`@ccllc/studio/render` is the part a *game* imports, with no React in it:
`drawSpriteAsset`, `drawAnimationState`, `drawClipFrame`, `drawVectorShape`,
`drawChecker`, `rasterAssetCanvas` and `imageAssetElement` draw what the
editors save, the way the editors preview it. Read: [`./render`](../packages/studio/README.md#render).

## Multiplayer

[coop.html](../site/coop.html) is the overview and
[rollback.html](../site/rollback.html) is the lab: two clients in one page
with latency, jitter and loss you set. [INTEGRATION.md](INTEGRATION.md) is
every hook, and [AGENTS.md § 4](../AGENTS.md#4-adding-co-op-to-a-game) is the
ordered procedure.

| Import | Names | What it does | Read |
|---|---|---|---|
| `@ccllc/coop` | `createCoop`, `createSettledEvents`, `PROTOCOL_VERSION`, `PEER_BOUND`, `SIGNAL`, `MATCH_RECORDING_FORMAT`, `RECORDING_VERSION`, `DESYNC_REPORT_FORMAT` | The two-player session: lockstep with rollback — immediate local input, snapshot, prediction, rewind and re-simulation — over the relay, with desync detection and match recording; the ledger that plays what `step` reported once its tick has settled; and the list of message types the relay passes between players. | [packages/coop/README.md](../packages/coop/README.md) |
| `@ccllc/coop/direct` | `createDirectConnect` | The session's frames over a WebRTC data channel between the two browsers as well as the relay, the first copy to arrive played. Consent before any address is shared; the relay is the fallback. Not yet proven across two real networks. | [direct](../packages/coop/README.md#ccllccoopdirect), [COOP-DIRECT.md](COOP-DIRECT.md) |
| `@ccllc/coop/determinism` | `seedRandom`, `mintSeed`, `nextRandom`, `nextInt`, `nextRange`, `nextPick`, `fingerprintOf`, `mixInt`, `mixFloat`, `FINGERPRINT_SEED`, `packBits`, `bitAt`, `quantize`, `dequantize`, `coopUrl` | The kit a deterministic simulation is written with: seeded randomness, state fingerprints, input packing, quantization, and a WebSocket URL that survives a sub-path deployment. | [determinism kit](../packages/coop/README.md#ccllccoopdeterminism), [DETERMINISM.md](DETERMINISM.md) |
| `@ccllc/coop/replay` | `replayMatch`, `firstDivergence`, `seatStreams` | Reproduce a recorded match from its input streams, and find the first tick where two runs differ. | [replay](../packages/coop/README.md#ccllccoopreplay) |
| `@ccllc/coop/spectate` | `createSpectator` | A read-only third client that runs the same simulation from both input streams. | [spectate](../packages/coop/README.md#ccllccoopspectate) |
| `@ccllc/coop-testkit` | `createMatch`, `createFakeRelay`, `createFakePeerNetwork`, `Link`, `expectHealthy`, `SCENARIOS`, `TESTKIT_PROTOCOL_VERSION` | Two real sessions over a fake relay and links with latency, jitter, loss and reordering, and a direct route with a fake peer connection beside it; one assertion that the match stayed in sync; and the protocol scenarios any relay must pass. | [packages/coop-testkit/README.md](../packages/coop-testkit/README.md) |
| `CCLLC.Coop.Relay` | `Relay.Run`, `Relay.Stats`, `Relay.LobbyLifetime`, `Relay.MaxMessagesPerSecond`, `Relay.ResumeWindow`, `Relay.Log`, `Relay.ProtocolVersion` | The lobby and relay: hosting, listing, private codes, pairing, forwarding, a rate limit, and a window in which a dropped player may resume. | [packages/relay/README.md](../packages/relay/README.md) |

Replay and spectating have no page. [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
is for a game that pairs and then desyncs.

## GameMaker: the 38 features you can select

`npm start`, or `npm run create:game`, opens the wizard: choose by outcome,
and it resolves what each choice requires, refuses combinations that cannot
work, and writes the smallest project that runs — with a documented demo for
every feature chosen. The project takes GameBase from the package feed, or
from the clone the command was run in, which needs no access to the feed:
[Use a clone instead of the feed](GAMEMAKER.md#use-a-clone-instead-of-the-feed). [gamemaker.html](../site/gamemaker.html) introduces it,
[GAMEMAKER.md](GAMEMAKER.md) is the guide, and
[PROJECT-BUILDER.md](PROJECT-BUILDER.md) is the full generation contract.
`npm run builder:catalog` prints this list from the catalog itself.

Two project shapes: a Vite and TypeScript project (`vite-ts`), or plain
browser modules with no build (`plain-esm`). Everything under Multiplayer and
Authoring needs the first.

| Id | Feature | Built on |
|---|---|---|
| `arcade.foundation` | Game loop and display | `@ccllc/arcade/core`, `/platform` |
| `arcade.input` | Keyboard, gamepad, touch and twin-stick input | `@ccllc/arcade/platform` |
| `arcade.settings` | Settings and resilient storage | `@ccllc/arcade/core` |
| `arcade.scores` | High-score board | `@ccllc/arcade/core` |
| `arcade.documents` | Documents and libraries | `@ccllc/arcade/core` |
| `arcade.skins` | Skins | `@ccllc/arcade/skin` |
| `arcade.sfx` | Runtime sound effects | `@ccllc/arcade/sfx` |
| `arcade.music` | Background music | `@ccllc/arcade/platform` |
| `arcade.song` | Designed music | `@ccllc/arcade/song` |
| `arcade.midi` | MIDI file player | `@ccllc/arcade/song` |
| `arcade.physics` | Rigid-body physics | `@ccllc/arcade/physics` |
| `arcade.burst` | Explosion designer | `@ccllc/arcade/burst` |
| `arcade.hud` | HUD designer | `@ccllc/arcade/hud` |
| `arcade.render` | Pixel presentation and caches | `@ccllc/arcade/render` |
| `arcade.patterns` | Bullet-pattern runtime | `@ccllc/arcade/patterns` |
| `arcade.telemetry` | Telemetry | `@ccllc/arcade/telemetry` |
| `genre.shmup` | Scrolling shooter | `@ccllc/arcade/shmup` |
| `genre.runnjump` | 2DRunNJump platformer | `@ccllc/arcade/runnjump` |
| `genre.cannon` | Cannon siege | `@ccllc/arcade/cannon` |
| `genre.maze` | Maze bomber | `@ccllc/arcade/maze` |
| `genre.topdown` | Top-down action | `@ccllc/arcade/topdown` |
| `genre.patrol` | Moon rover patrol | `@ccllc/arcade/wheels` |
| `genre.trials` | Stunt bike trials | `@ccllc/arcade/wheels` |
| `genre.circuit` | RC circuit racer | `@ccllc/arcade/racing` |
| `genre.tabletop` | Tabletop micro racer | `@ccllc/arcade/racing` |
| `coop.determinism` | Determinism kit | `@ccllc/coop/determinism` |
| `coop.session` | Two-player co-op and relay | `@ccllc/coop`, `CCLLC.Coop.Relay`, `@ccllc/coop-testkit` |
| `coop.rollback` | Rollback | `@ccllc/coop` |
| `coop.replay` | Match recording and replay | `@ccllc/coop/replay` |
| `coop.spectate` | Spectating | `@ccllc/coop/spectate` |
| `studio.sprites` | Pixel, image and vector sprite editors | `@ccllc/studio` |
| `studio.animations` | Animation editor | `@ccllc/studio` |
| `studio.tilesets` | Tileset editor | `@ccllc/studio` |
| `studio.patterns` | Bullet-pattern designer | `@ccllc/studio` |
| `studio.sfx` | Sound-effect designer | `@ccllc/studio` |
| `studio.music` | Music designer | `@ccllc/studio`, `@ccllc/arcade/song` |
| `studio.fields` | Schema-driven property fields | `@ccllc/studio` |
| `studio.shell` | Construction-set shell | `@ccllc/studio`, `@ccllc/arcade/editor` |

## Samples and the starter

| Where | What it is |
|---|---|
| [examples/air-hockey](../examples/README.md) | A complete two-player game in one file, over the real relay. `npm run sample`, then open it in two windows. |
| `examples/host` | The smallest ASP.NET host for the relay, and what the sample runs on. |
| `examples/raylib-pacing` | The native pacing probe: the same scene, loop and interpolator in Raylib, so a browser and a native window can be compared on identical content. |
| [templates/game](../templates/game/README.md) | The co-op starter GameMaker copies: a simulation, a session, a host, and the bad-link test already passing. |

## The site, page by page

| Page | What is on it |
|---|---|
| [site/index.html](../site/index.html) | The overview: what GameBase is, the features, and every example. |
| [site/gamemaker.html](../site/gamemaker.html) | Start a game: what GameMaker asks and what it writes. |
| [site/arcade.html](../site/arcade.html) | The features, in plain words. |
| [site/coop.html](../site/coop.html) | Two-player multiplayer: what it is, how it works, how to prove it. |
| [site/runnjump.html](../site/runnjump.html) | The platformer, playable: side-scrollers and fixed-screen games out of one engine. |
| [site/playground.html](../site/playground.html) | The scrolling shooter: pick an enemy, shape its movement and formation, give it a weapon, and the simulation plays the result while you adjust. |
| [site/cannon.html](../site/cannon.html) | Cannon siege over the rigid-body world. |
| [site/maze.html](../site/maze.html) | Maze bomber: corridors, bombs on a fuse, and the last one standing. |
| [site/topdown.html](../site/topdown.html) | Top-down action: a dungeon, a crawl and a horde. |
| [site/wheels.html](../site/wheels.html) | The rover and the stunt bike on one bumpy road. |
| [site/racing.html](../site/racing.html) | RC circuit and tabletop racing against a computer field. |
| [site/studio.html](../site/studio.html) | The sprite studio: pixel, image and vector editors, and the animation editor. |
| [site/shell.html](../site/shell.html) | The construction-set shell, wearing a small construction set. |
| [site/patterns.html](../site/patterns.html) | The bullet-pattern designer. |
| [site/sfx.html](../site/sfx.html) | The sound-effect designer. |
| [site/music.html](../site/music.html) | The music designer, and the MIDI file player. |
| [site/burst.html](../site/burst.html) | The explosion designer. |
| [site/hud.html](../site/hud.html) | The HUD designer. |
| [site/rollback.html](../site/rollback.html) | The multiplayer lab: two clients, one bad link. |
| [site/skins.html](../site/skins.html) | The skin gallery, and a skin file to import or export. |
| [site/games.html](../site/games.html) | Games built on GameBase, each with a page of its own. |
| [site/game-burrow-brawl.html](../site/game-burrow-brawl.html) | Burrow Brawl, a game built on GameBase. |
| [site/game-carnage.html](../site/game-carnage.html) | Carnage, a game built on GameBase. |
| [site/game-circle-panic.html](../site/game-circle-panic.html) | Circle Panic, a game built on GameBase. |
| [site/game-pinball.html](../site/game-pinball.html) | Pinball Construction Set, a game built on GameBase. |
| [site/game-platformer.html](../site/game-platformer.html) | Platformer Construction Set, a game built on GameBase. |
| [site/game-racer.html](../site/game-racer.html) | Racer Construction Set, a game built on GameBase. |
| [site/game-rustipede.html](../site/game-rustipede.html) | Rustipede, a game built on GameBase. |
| [site/game-starline.html](../site/game-starline.html) | STARLINE Foundry, a game built on GameBase. |
| [site/game-voidcut.html](../site/game-voidcut.html) | Voidcut, a game built on GameBase. |

The guides beside this one are listed in [the map](README.md).

## Commands

Run from the repository root. One per line: PowerShell 5.1 has no `&&`.

| Command | What it does |
|---|---|
| `npm start` | GameMaker: the wizard that writes a starter project. A clone of this repository is all it needs. |
| `GameMaker.bat` | The same, for a double-click on Windows. It is at the top of the repository, and gets the clone ready first. |
| `npm run setup:clone` | Gets a clone ready for a game to link it: `npm install` and `npm run build:npm`, each only when it is needed. |
| `npm run create:game` | The same command, and the name arguments go after: `-- --local` links the new project to this clone instead of the feed. |
| `npm run doctor` | Checks whether this machine can reach the feed, and tells a missing scope mapping from a missing token. |
| `npm run sample` | Builds and serves the air-hockey sample over the relay. |
| `npm run site` | Builds the demos and guides and serves this site locally. |
| `npm run build:site` | Writes `site-dist/`, the deployable copy of the site. |
| `npm run telemetry` | A development receiver for `createTelemetry`. |
| `npm run builder:catalog` | Prints the GameMaker catalog. |
| `npm test` | The gate: the protocol and version check, every package's tests, and the suites under `tests/` — all but the two that boot the relay, `npm run test:relay` and `npm run test:coop`, which are run by hand. |
