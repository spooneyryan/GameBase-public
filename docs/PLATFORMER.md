# A platformer construction set

The plan for a 2D platformer generator in `@ccllc/arcade`, and the product
that authors with it — the same relationship `shmup` has to Starline, and
Pinball Construction Set has to a table.

Nothing here was built when it was written; the status blocks below say what
is now. This is the design, the reasoning, and the order of work. It is not a
commitment to dates; it is a commitment to what "done" means, which is the
part that is normally missing.

> **Status, end of 2026-08-22.** Epics A–G complete, published to the dev
> channel (`2.0.2-dev.159`, 490 arcade + 44 studio tests): the promotions,
> the animation document, the whole `runnjump` module, `editor/tiles`, the
> F2 gestures decision (still no, recorded with three consumers of
> evidence), AnimationStudio, TilesetStudio, and the vector2/reference
> field rows. The app lives at
> `dev.azure.com/MorrisonHotel/Platformer Construction Set` with the
> editor, the three studio designers wired in and sprites rendering in
> play, G4's pause/step/scrub, G7's one-file export, and I1–I3 — co-op
> verified over a simulated bad link by `coop-testkit`, first run. H3's
> site demo page is live. **Open:** H1/H2 (the two proof levels authored
> by hand, in the product — the first authoring session already found and
> closed its first gap), ~~the two-browser co-op smoke test~~ (closed the
> same day: two tabs paired over the relay host), ~~G5's actor definition
> editor~~ (shipped 2026-08-23, drawn from field tables the engine keeps
> beside its behaviours and reactions), and epic J.

> **Status, 2026-12-12.** Still open: **H1/H2** — Girder Climb and
> Overworld 1-1 ship in the app as samples written in code, not authored in
> the product; G4's **play from the cursor** — play always starts at the
> first level, because the app runs `createCampaign`, which takes no start;
> and most of **epic J** (§7). Since the block above, the app ran a
> Starline-parity plan through nine phases (2026-09-06 to 2026-09-09, the
> `runnjump` document going to version 4: templates, effects, equipment,
> motion paths), deploys from its `main` to an App Service of its own, and
> wears the construction-set shell ([SHELL.md](SHELL.md)).

> **Decided, 2026-08-22 (Ryan).** The five open decisions in section 9 are
> answered: the genre module is **2DRunNJump**, at `@ccllc/arcade/runnjump`
> (the name is Ryan's; the lowercase path is this package's filesystem
> convention — every sibling is `shmup`-shaped, and mixed case on a
> case-insensitive checkout invites import-case drift that only breaks on a
> case-sensitive CI). The product is **Platformer Construction Set**, in its
> **own repository** under `source/` rather than the games repository. The
> two proof levels stand. **Co-op is version one** — which is why the world
> takes an array of per-player inputs from the first slice rather than
> growing a second player later. Where the text below says `platformer` as a
> module path, read `runnjump`.

> **Where this sits.** docs/future.md holds ideas nobody has
> checked. This has been checked against the code — every reuse claim below
> names the module it reuses, and most of them were read while writing it. It
> is not the JOURNAL.md record of what was decided either,
> because none of it has happened yet. It is a plan, and it belongs beside
> PACKAGING.md as a document about *this* repository.

---

## 1. What is being built, and what "done" means

Two things, and keeping them apart is most of the architecture:

| | |
|---|---|
| **`@ccllc/arcade/runnjump`** | the genre module: what a platform game is made of, and the step that turns it into a run. No DOM, no canvas, no clock. A sibling of `shmup`. |
| **the construction set** | the product: an app where somebody draws sprites, paints a level, places enemies, tunes the jump, plays it instantly, and exports something they can send to a friend. |

**Done is two levels, not a feature list.** A feature list is a thing you can
finish while the result is unplayable. So:

- **"Girder Climb"** — a fixed-screen game in four chained screens. Sloped
  girders, ladders, a spawner at the top rolling things down, a temporary
  pickup that destroys them, a rescue at the top, a life lost on contact.
  Donkey Kong's shape without being Donkey Kong.
- **"Overworld 1-1"** — a side-scroller. A follow camera with a dead zone,
  walkers that turn at a wall and walkers that turn at a ledge, blocks you hit
  from below that spit out a pickup, a shell that becomes a hazard when
  stomped, a pipe that warps, a time limit, a goal at the right-hand end.
  Super Mario Bros.' shape without being Super Mario Bros.

Both are authored **entirely in the product, by hand, with no code**, and both
ship as built-in samples and as the site's live demo. Anything the two of them
do not need is not in version one; it is a line in `future.md`.

That rule is doing real work. It is what stops this becoming a two-year engine.

---

## 2. The finding that changes the plan

**This genre can be bit-deterministic across machines. `shmup` cannot.**

`docs/future.md` has carried, since 2026-08-15, the reason Starline's
simulation cannot pair over co-op: `Math.sin`, `Math.asin`, `Math.cos` and
`Math.hypot` are on its hot path, and the specification declines to pin those
down, so engines are free to differ in the last bits and do.

A platformer's simulation is gravity, acceleration, axis-aligned box overlap
and comparisons. That is `+ - * /` and `Math.sqrt`, all of which the
specification *does* pin down exactly. There is no trigonometry on the hot
path at all — and the two places one is tempting (a sine-wave flyer, a
circling platform) can use `core/trig`, which was written for exactly this and
is already bit-identical.

Three consequences, and they are the spine of the design:

1. **Co-op is reachable**, over `@ccllc/coop`, without a research project
   first. Two players in one platform level is the obvious thing to want, and
   the thing this repository is otherwise built entirely to serve.
2. **Input is digital.** Left, right, up, down, jump, fire, run, action —
   booleans, ~~no analogue stick, no pointer~~. That makes `net/input-log`
   (which records actions as bits) the right recorder, where `shmup` had to
   grow its own because rounding a thumbstick to held/not-held would make a
   replay diverge from the run it claims to be. It also means an input packs
   into a byte for the wire.

   **Amended 2026-08-25.** Ryan asked for twin-stick, and the analogue half
   arrived: a `PadInput` now carries `move` and `aim` beside the booleans, and
   `net/input-log` grew analogue channels rather than this genre growing a
   second recorder. The reasoning above was right about the *danger* and wrong
   about the *remedy* — the problem was never that sticks exist, it was that
   an unquantized one cannot be recorded honestly. Quantizing at the edge
   fixes that for both genres, and the fix went into the shared recorder, so
   `shmup`'s bespoke one was retired the same day rather than matched. The booleans
   did not move, a centred `move` still hands the decision back to them, and a
   game that ignores both is byte-for-byte the game it was.
3. **The world gets `snapshot()` and `restore()` from the first slice, not
   retrofitted.** `shmup`'s world has neither, and rollback requires both.
   Designing state as plain, copyable data from the start costs nothing now
   and cannot be added cheaply later.

The guard is a test, in the shape this repository already uses: `shmup`'s
suite swaps `Math.random` and `Date.now` for throwing stubs and steps the
world. The platformer's version bans more — `Math.random`, `Date.now`,
`Math.sin/cos/tan/asin/acos/atan/atan2`, `Math.hypot`, `Math.pow`,
`Math.cbrt`, `Math.exp`, `Math.log`, and `**` — and it lands in the same slice
as the first line of simulation, not after.

---

## 3. Where the pieces live

```
GameBase (this repository)
  packages/arcade/
    sprite/            PROMOTED out of shmup — assets, plus animation (new)
    patterns/          PROMOTED out of shmup — emitters are not shmup-specific
    runnjump/          NEW — the genre module (2DRunNJump)
    editor/tiles.js    NEW — headless tile painting
    editor/gestures.js NEW — the pointer gesture machine, deferred since 2026-08-20
  packages/studio/
    AnimationStudio    NEW — a timeline over the animation document
    TilesetStudio      NEW — collision shapes and flags painted onto a tileset

source/PlatformerConstructionSet   (its own repository — decided)
  <the app>                NEW — React + Vite, consuming the feed
```

**2026-12-12:** `editor/gestures.js` was never written. F2 came out still
no, so the gesture machine stays in each editor; everything else in the
tree exists.

### Three promotions, and why they are not gold-plating

**Sprites move out of `shmup`.** `SpriteAsset`, `normalizeAssets`,
`defineSpriteFormat` and `defineSpriteLibraryFormat` live in
`shmup/contract.js` and `shmup/sprite-document.js` today. A platformer needs
sprites and is not a shoot-'em-up; `@ccllc/studio` already imports the sprite
types from `@ccllc/arcade/shmup`, which is already the wrong place for them
and reads as such. `shmup` keeps re-exporting, so nothing breaks and Starline
needs no change.

**Bullet patterns move out of `shmup`.** `patterns.js` is 738 lines of
modulated emitters that know nothing about a scrolling shooter. A platformer
turret firing a three-way spread wants it, and `arcade/runnjump` importing
from `arcade/shmup` would be an edge nobody could explain a year from now.

**Both promotions are one slice each, with nothing else in them.** That is
deliberate: they touch a published surface, and the one version rule means
they move Starline and the studio with them.

**Tiles stay inside `runnjump` for now.** A tile grid is arguably
genre-neutral, but this repository's rule is that a module is promoted when a
second real consumer exists, not when one is imagined — that is how `core` got
everything in it. One consumer, one home.

### The naming clash, and how it was settled

`@ccllc/arcade/platform` already exists and is the browser layer — display,
input, audio, lifecycle. `@ccllc/arcade/runnjump` would sit beside it, two
characters different, in every import block and in the exports map.

There is no technical clash. The exports patterns do not overlap (`./platform/*`
requires the slash), and the flat-scope concatenation Pinball depends on
collides on top-level *identifiers*, not paths — `tests/flat-scope.test.mjs`
already guards that and would keep guarding it. The cost is human: a typo
resolves to a real module and produces "X is not exported from" rather than
"module not found", which is the more confusing of the two errors.

**Decided: 2DRunNJump, at `runnjump`.** Ryan named the module, which also
dissolves the adjacency problem — `runnjump` and `platform` cannot be typo'd
into each other. The path is lowercase for the reasons in the decision block
at the top of this file.

### Where the app lives

**Decided: its own repository**, under `source/`, consuming `@ccllc/arcade`
and `@ccllc/studio` from the feed like any other game. The recommendation
here was the games repository; Ryan chose otherwise, which also makes H4 —
consuming the published package from a clean directory — the app's everyday
reality rather than a gate to remember.

**Name: Platformer Construction Set**, decided with the collision concern
on the table. In writing, "PCS" is Pinball and this app spells itself out.

---

## 4. Architecture

### 4.1 The document model

Five documents, each a `core/document` format — versioned envelope, refusal of
foreign and future files, base64url share links with a byte cap, a download
that names itself. That is three lines per format, and it is the same three
lines the level, the pattern and the sprite already get.

| Document | Holds | Unit a person shares |
|---|---|---|
| **Game** | the player definition, global rules, the ordered list of levels, and the libraries below | a whole game |
| **Level** | one map: tile layers, placed actors, camera mode, bounds, spawn, goals | one screen, or one scroller |
| **Tileset** | tile size, the sprite for each tile, and each tile's **collision shape and flags** | a look plus its physics |
| **Actor** | a sprite set, a hitbox, a physics profile, behaviours, reactions, health | one enemy |
| **Sprite / Animation** | what `SpriteAsset` already is, plus named clips over a list of frames | one character's art |

**2026-12-12:** as built, the Game is the one `runnjump` format
(`defineGameFormat`, `runnjump/document.js`), carrying its levels, tilesets
and actor definitions, because a level that travels without them is a bag
of dangling ids; sprites and animations keep formats of their own in
`arcade/sprite`.

**Definitions and instances, the way `shmup` already does it.** A Game holds
`components`-style *definitions* (actors, tilesets, weapons, sprites) with
stable ids; a Level holds *placements* that reference a definition by id and
carry per-instance overrides. Editing "Walker" once changes every walker in
the game — which is the behaviour a construction set has to have — and it is
also what keeps a level small enough to fit in a share link.

**Tilemaps are run-length encoded in the document and expanded on parse.** A
200×15 map is 3,000 numbers, and the interesting property of a platform level
is that it is mostly the same number over and over. The `maxBytes` cap and the
`document.too-large-to-share` telemetry event already exist for the moment
somebody's masterpiece exceeds it.

**Sprites can travel inside the Game or beside it.**
`defineSpriteLibraryFormat` already exists for the second case. A game that
has outgrown its share link keeps its art in a library document and references
it.

### 4.2 The simulation

**Actors and solids** — the model Celeste made standard because it is the one
that does not fall apart:

- An **actor** is a box with a position, a velocity and sub-pixel remainders.
  It moves by `moveX`/`moveY`, one pixel at a time, checking as it goes. That
  is O(distance), which at platformer speeds is nothing — and it is what makes
  tunnelling structurally impossible rather than a bug you fix twice a year.
- A **solid** is a box that moves, and *carries* what rides it and *pushes*
  what is in its way. Actors never push solids. Moving platforms, elevators,
  crushers and doors are all one thing.
- The **tilemap is a static solid** — the level's geometry, queried per
  pixel-step by tile lookup rather than by iterating anything.

Axes resolve separately, X then Y, always in that order. Entity update order
is a stable array, never a `Set` and never an object's key order. Both are
determinism requirements, not style.

**Tile collision shapes**, which is the whole vocabulary:

`empty` · `solid` · `oneWay` (only from above, only while descending, only if
you were above it last step) · `slope` in four 45° orientations plus two
half-slopes · `ladder` · `hazard` · `liquid` · `bounce` · `breakable` ·
`conveyor` (direction and speed) · `ice` and `mud` (friction overrides) ·
`tagged` (a hook the level's rules read).

Slopes are what make the girder game possible, and they are handled in
`moveX` — a step up of no more than the slope's rise is free, and a grounded
actor snaps down to a slope beneath it rather than launching off every ridge.

**The feel**, which decides whether any of this was worth doing, and which is
entirely data:

```
walkSpeed runSpeed accelGround accelAir frictionGround frictionAir turnBoost
gravity gravityWhileHolding maxFall fastFallScale
jumpSpeed jumpsAllowed jumpCutScale coyoteTime jumpBuffer headBumpNudge
wallSlideSpeed wallJumpX wallJumpY wallJumpLockout
climbSpeed climbJump   swimStroke buoyancy   dashSpeed dashTime dashCooldown
stompBounce stompRequiresDescent   carryOffset throwX throwY
```

Coyote time, jump buffering, variable jump height and head-bump corner
correction are in there because their absence is exactly what makes a
home-made platformer feel wrong, and because no author would think to ask for
them by name. They ship on by default with the numbers already tuned.

Every one of those is a `core/fields` row — which is what `core/fields` was
built for, and this is the third real sample `docs/future.md` said it was
waiting for.

**Feel presets** — `classic`, `floaty`, `heavy`, `precise`, `icy` — ship as
named sets of the above. Being able to flip the whole feel in one click and
feel the difference is worth more than any individual slider, because nobody
gets feel right by reading numbers.

### 4.3 The player, as settings

Abilities are flags and parameters on the player definition, not code paths:

**walk · run · jump (with a count) · wall jump · wall slide · duck · crawl ·
climb ladders · swim · dash · stomp · shoot · melee · carry and throw**

Health is one of three models, chosen per game: **hit points**, **power
states** (small → big → armed, losing one step per hit — what Mario does, and
not the same thing as hit points), or **one hit**. Plus invulnerability
window, knockback, lives, checkpoints, and what respawning restores.

Shooting reuses `shmup`'s weapon shape and, once patterns are promoted, its
emitters — a turret that fires a three-way spread is a solved problem here and
there is no reason to solve it twice. Projectiles gain one thing the shooter
never needed: **gravity**, so a thrown hammer arcs.

### 4.4 Enemies: a behaviour library

The requirement was "a good library of basic behaviours", and the design
question is whether that library is scripts or data. It is data — an ordered
list of named descriptors with parameters, resolved through a registry, each a
pure function of `(actor, world, dt)`. A game may register its own; a level
references them by string; nothing in a document is code.

**Movement.** `still` · `patrol` · `patrolLedge` (turns at a drop — this one
distinction is the difference between two of the most recognisable enemies in
the genre) · `pace` · `chase` · `flee` · `hop` · `leap` · `charge` · `fly`
(sine, zigzag, circle, figure-eight — via `core/trig`) · `hover` · `swoop` ·
`path` (authored waypoints, loop or ping-pong) · `drop` (falls when the player
passes beneath) · `riseAndSink` · `bounce` · `roll` (gravity, rolls downhill,
bounces off walls — this is the barrel) · `climb` · `burrow` · `spawner` ·
`turret` · `thrower` · `carrier`.

**Reactions**, which is where the character actually comes from. A small,
deliberately narrow rule table — triggers on one side, effects on the other:

- **when** `stomped` `hurt` `touchedPlayer` `died` `spottedPlayer` `lostSight`
  `landed` `hitWall` `leftScreen` `timer` `healthBelow`
- **do** `damage` `die` `becomeKind` `setBehaviour` `spawn` `dropPickup`
  `score` `sfx` `burst` `shakeCamera` `setVelocity` `makeInvulnerable`
  `toggleSwitchGroup` `endLevel`

`becomeKind` earns its place twice over: a shell-on-stomp enemy, a block that
breaks into fragments, a boss changing phase and a pickup that upgrades the
player are all the same effect.

**This is not a scripting language and must not become one.** `core/fields` is
documented as "deliberately narrow" for the same reason — a schema that
expresses everything is not a schema. A boss is `phases: [{ whenHealthBelow,
behaviours, weapon }]`, a thin layer over the same table; anything past that is
a game writing its own behaviour and registering it.

**Activation ranges** matter more than they sound like they do: an enemy
outside a window around the camera does not step, and one that has never been
on screen has not started. Getting this wrong is why a home-made scroller has
every enemy piled against the left wall by the time you arrive.

### 4.5 The world beyond the tiles

**Interactive objects**, all built from the vocabulary above: coin · key and
door · switch and gate · spring · breakable block · item block (spits a pickup
upward when hit from beneath) · falling platform · crumbling platform ·
elevator · conveyor · cannon · spikes · liquid volume · wind volume ·
checkpoint · goal · warp pair.

**Camera modes**, which is what makes one engine serve both target games:

- `fixed` — the whole level is one screen. No scrolling at all.
- `roomFlip` — the camera snaps a screen at a time. Fixed-screen games that
  are several screens; also how Girder Climb chains.
- `followX` / `followXY` — a dead zone, look-ahead in the direction of travel,
  clamped to level bounds. The scroller.
- `autoScroll` — forced, at a speed, with a crush edge.

The design resolution is authored in tiles (`viewCols × viewRows`), not pixels,
so a fixed-screen game is described the way its author thinks about it.
`platform/display` already letterboxes whatever comes out.

### 4.6 The presentation boundary

Unchanged from `shmup`, because it is right: **the world draws nothing**. An
explosion, a sound, a camera shake and a score popup are *requests* on a queue
the renderer drains and answers however it likes. That is what keeps
`Math.random` out of the simulation, and it is a hard requirement for
rollback — a corrected frame re-runs `step()`, and anything that plays a sound
inside `step()` plays it again.

Sprite drawing already has a home: `@ccllc/studio/render` imports no React and
exists precisely so the game and the editor cannot draw a shape differently.
The construction set's player uses it.

### 4.7 Snapshot, restore, replay

`world.snapshot()` returns a plain copyable object; `world.restore(snap)` puts
it back. Written by hand, field by field, rather than `structuredClone` — it is
faster, and more importantly it stops making sense the moment somebody adds
state that cannot be snapshotted, which is the failure mode worth catching.

It buys four things at once: rollback co-op, scrubbing backwards through a
playtest in the editor, a determinism test that is a one-liner
(`snapshot → step → restore → step` must equal `step`), and attract-mode
demos.

Recording is `net/input-log`, which stores actions as bits and only writes an
entry when something changes — so a minute of holding right is one entry.

---

## 5. What GameBase gains

Everything here is a module in this repository, consumed by the app. Nothing
in the list is invented for one game; each line says who else wants it.

| | What | Also wanted by |
|---|---|---|
| `arcade/sprite` | the sprite documents, promoted out of `shmup` | studio, which imports them from the wrong place today; any future game |
| `arcade/sprite` (animation) | named clips over frames, with durations and loop modes | every game here that has ever drawn a walk cycle by hand |
| `arcade/patterns` | emitters, promoted out of `shmup` | Starline (unchanged); any game with a turret |
| `arcade/runnjump` | the genre module | the construction set; a second platform game later |
| `editor/tiles` | headless paint, fill, rect, line, stamp, pick, plus RLE | anything with a grid |
| `editor/gestures` | the pointer gesture machine `future.md` deferred on 2026-08-20 | **this is the third sample it was waiting for** — Pinball's gestures carry curve points, Starline's carry a camera offset, a tile editor's carries a grid cell. Three is when the shared residue is visible instead of guessed at |
| `studio/AnimationStudio` | a timeline over the animation document | any game with animated sprites |
| `studio/TilesetStudio` | painting collision shape and flags onto a tileset | any tile game |
| `core/fields` (extended) | a vector2 row and a "one of these definitions" reference row | Starline's inspector, which is still hand-written JSX |

The gesture machine is worth calling out. `docs/future.md` says the decision
was deferred "to revisit with these three in service" — this plan puts the
third in service. It should be revisited then, on evidence, and it is entirely
allowed to come out as "still no".

---

## 6. What the product is

React and Vite, like Starline — because it consumes `@ccllc/studio`, which is
React, and re-implementing three working editors to avoid a bundler would be a
strange way to spend a month. The no-build-step rule binds `@ccllc/arcade` for
Pinball's sake; it does not bind an app.

```
<the construction set>/
  src/
    shell/     projects, the library shelf, import/export, settings
    editor/    canvas, tile palette, layers, actor placement, inspector, playtest
    player/    the runtime and its renderer — NO REACT
    export/    standalone HTML, share links, capture
```

**The player/editor split is the load-bearing decision.** The player is a
canvas, a loop, a renderer and `arcade/runnjump` — no React, no editor code.
That is what makes "export this game as one HTML file you can mail to
somebody" a bundling exercise rather than an architecture project, and it is
what lets the site embed a playable demo without shipping the editor.

**What the editor is made of, and what is already written:**

| Editor concern | Comes from |
|---|---|
| undo, coalesced per gesture | `core/history` |
| the saved-games shelf | `core/library` |
| selection with a primary | `editor/selection` |
| apply-to-selection plumbing | `editor/commands` |
| shortcuts as a table, with a help panel generated from it | `editor/keymap` |
| the inspector | `core/fields` + `@ccllc/studio`'s `FieldsPanel` |
| sprite drawing | `@ccllc/studio` `SpriteStudio` |
| sound design | `@ccllc/studio` `SfxStudio` |
| enemy fire | `@ccllc/studio` `BulletPatternStudio` |
| the look | `@ccllc/arcade/skin` |
| tile painting | `editor/tiles` — **new** |
| pointer gestures | `editor/gestures` — **new, and see above** |
| animation | `studio/AnimationStudio` — **new** |
| tileset physics | `studio/TilesetStudio` — **new** |

Roughly two thirds of the editor is assembly.

**Playtest is not a separate mode.** Play from the cursor, pause, step one
frame, scrub backwards through the last few seconds (snapshots make this
free), toggle hitbox and behaviour overlays, and edit an actor's definition
while it is running. This is the feature that makes a construction set feel
alive, and it is downstream of a decision made in section 4.7 rather than
something to be bolted on later.

**Getting a game out**: save to the shelf · download the document · a
base64url share link · **export a standalone HTML file** · and later, a folder
a static host serves. Pinball's standalone export is the model, and its
constraint does not apply here because there is a bundler.

---

## 7. Work plan

Epics are ordered by dependency. A slice is a session's work that lands on
`dev-claude` with something that can fail if it is wrong. **The "proves it"
column is the point of the table** — this repository's journal is largely a
record of things that reported success while not working.

### Epic A — Decisions and the promotions (clears the ground)

| # | Slice | Proves it |
|---|---|---|
| A1 | Name the module, name the product, choose the app's home | nothing to prove; these block everything and must be said out loud |
| A2 | Promote sprites: `arcade/sprite`, `shmup` re-exports | `exports.test.mjs` resolves both paths; studio builds unchanged; Starline's import untouched |
| A3 | Promote patterns: `arcade/patterns`, `shmup` re-exports | as above, plus `patterns.test.mjs` passing unmoved |
| A4 | Animation document: clips, frames, durations, loop modes, `normalizeAnimation`, a format | round-trips through the format; a clip evaluates to the right frame at 37 arbitrary times |

### Epic B — The simulation core

| # | Slice | Proves it |
|---|---|---|
| B1 | Contract: tile shapes, the level and game shapes, `normalizeGame`, RLE | a 200×15 map round-trips; a hostile document is clamped, not trusted |
| B2 | Actor/solid movement against a static tilemap: pixel stepping, X-then-Y, one-ways, corner correction | a table of ~40 hand-written cases — walk into a wall, fall onto a ledge, jump through a one-way, land on its top |
| B3 | Slopes | walking up and down a 45° run without launching or sticking; the girder case specifically |
| B4 | `snapshot`/`restore` | `snapshot → step → restore → step` is identical to `step`, over a hundred seeded input sequences |
| B5 | **The determinism guard** | every banned `Math` function throws during a step; two worlds fed the same inputs agree field-for-field after 10,000 steps |
| B6 | Moving solids: carry, push, crush | a rider keeps its footing on a lift; an actor crushed between a solid and a wall resolves rather than tunnels |

*B5 lands here rather than at the end deliberately. A determinism test written
afterwards tells you that you have a problem; written first, it tells you which
commit caused it.*

### Epic C — The player

| # | Slice | Proves it |
|---|---|---|
| C1 | Locomotion and jump, the full tunable set, the feel presets | the presets differ measurably at the same input; jump apex matches the number in the field |
| C2 | Coyote time, jump buffer, variable height, head-bump nudge | four tests that each fail with the feature switched off — the only way to know it is wired |
| C3 | Ladders, crouch, swim, wall slide and wall jump, dash | per-ability cases; each ability off by default and provably inert when off |
| C4 | Health models, invulnerability, knockback, lives, checkpoints, respawn | a power-state player takes three hits to die and one to shrink |
| C5 | Shooting, melee, stomp, carry and throw; projectiles with gravity | a thrown projectile lands where the arithmetic says |

### Epic D — Enemies and the world

| # | Slice | Proves it |
|---|---|---|
| D1 | The behaviour registry and the first six movers | each behaviour's path over 600 steps, pinned |
| D2 | The rest of the movement library | as above |
| D3 | The reaction table: triggers and effects | `becomeKind` on stomp; a spawner's cap holds; `endLevel` ends it |
| D4 | Enemy weapons over `arcade/patterns`; turrets and throwers | a turret fires the same pattern Starline would draw |
| D5 | Activation ranges and the on-screen window | an enemy 3,000px away has not moved when you arrive |
| D6 | Interactive objects and hazards | one case each; the item block is the awkward one and gets three |

### Epic E — Rules, camera, screens

| # | Slice | Proves it |
|---|---|---|
| E1 | Camera modes, dead zone, look-ahead, bounds clamping | the camera never shows outside the level; `fixed` never moves |
| E2 | Win and lose conditions, timer, score, level chaining | a game of four levels finishes; a timeout kills |
| E3 | Parallax layers, liquid and wind volumes | drawn from state, not simulated — a presentation test |

### Epic F — Authoring, in this repository

| # | Slice | Proves it |
|---|---|---|
| F1 | `editor/tiles` — paint, rect, fill, line, stamp, pick, RLE | headless tests; no DOM anywhere in the module |
| F2 | Revisit `editor/gestures` with the third sample in hand | either a module with three consumers, **or a `future.md` entry saying it is still no, and why**. Both are successes |
| F3 | `studio/AnimationStudio` | a clip authored in it plays identically in the player |
| F4 | `studio/TilesetStudio` | a shape painted in it collides the way it looks |
| F5 | `core/fields` gains vector2 and definition-reference rows | the inspector for a full actor is generated, not written |

### Epic G — The product

| # | Slice | Proves it |
|---|---|---|
| G1 | Shell: projects, the shelf, import and export, skinning | a project survives a reload; a corrupt entry loses one project, not thirty |
| G2 | The level canvas: pan, zoom, grid, tile painting, layers | — |
| G3 | Actor placement, the palette, the inspector | placing every built-in actor and playing it |
| G4 | Playtest: play from cursor, pause, step, scrub, overlays | scrubbing back 120 frames and forward again lands on the same state |
| G5 | Definition editors: actors, tilesets, the player, rules | — |
| G6 | The player, standalone: no React, its own entry point | it runs with the editor bundle deleted |
| G7 | Standalone HTML export, share links | **a file opened on a different machine, with no network** |

### Epic H — The proof

| # | Slice | Proves it |
|---|---|---|
| H1 | Author **Girder Climb** in the product, by hand | it plays; every gap found while authoring becomes a slice or a `future.md` line |
| H2 | Author **Overworld 1-1** in the product, by hand | as above |
| H3 | Both ship as built-ins and as the site's live demo | `platformer.html` (built as `site/runnjump.html`), beside `patterns.html` and `sfx.html` |
| H4 | **Consume the published dev-channel package from a clean directory** | the lesson of 2026-08-22: a scaffold that works only where nobody uses it works nowhere. Not a path alias, not a workspace link — `npm install` from the feed, in a directory outside this tree |

### Epic I — Co-op and replay

| # | Slice | Proves it |
|---|---|---|
| I1 | Two players in the world; input as packed bits | one machine holding both inputs matches itself |
| I2 | Record and replay over `net/input-log` | a recorded run re-simulates to the same final fingerprint |
| I3 | Wire `@ccllc/coop` — the four hooks; snapshots already exist | `coop-testkit`: two clients over a link with latency, jitter and loss, checked against the single machine. **AGENTS.md step 10, which is not optional** |

### Epic J — Polish

Touch controls (`platform/touch` exists), telemetry, an attract mode from a
recorded run, tile animation, autotiling, a scaffolder
(`npm run create:platformer`), and the API reference pages.

**2026-12-12:** touch controls and the attract mode shipped in the app on
2026-08-23; the scaffolder is GameMaker's `genre.runnjump` feature rather
than a script of its own; the reference is the `runnjump` section of
[packages/arcade/README.md](../packages/arcade/README.md). Telemetry in the
app, tile animation and autotiling are not built.

**Rough shape.** A–B is the risky third and cannot be rushed. C–F is the bulk
and is mostly steady. G is a real application and will take longer than it
looks. H is where the truth arrives. Epics A through H are version one; I and
J come after, and I is *reachable at all* only because of section 2.

---

## 8. Risks

**Scope, and it is the only one that can actually kill this.** This is larger
than anything in the repository. The mitigation is section 1: the two levels
define done, and a feature neither of them needs is a line in `future.md`
rather than an argument.

**Feel is not a checklist.** Nobody has ever got a jump right by reading
numbers. Mitigation: the tunables are a schema from slice C1, the presets exist
so the difference can be *felt* in one click, and playtest-with-live-editing
(G4) is treated as a core feature rather than a nicety.

**Determinism erodes silently.** One `Math.hypot` on a hot path, months later,
and co-op is gone with no symptom until two people play. Mitigation: B5 lands
with the first simulation code, not after it.

**The promotions touch published surfaces.** One version covers everything
here, so moving sprites moves Starline. Mitigation: A2 and A3 are their own
slices with nothing else in them, and re-export shims mean no consumer changes
on the same day.

**Documents outgrow share links.** Mitigation: RLE, sprite libraries as
separate documents, and `document.too-large-to-share`, which already reports
it.

**It works here and nowhere else.** The most recent lesson in the journal —
the scaffold that could not install, because a scaffold generated into this
tree inherits this tree's `.npmrc` and works. Mitigation: H4, and it is an
epic-level gate rather than a check at the end.

---

## 9. Open decisions — all answered, 2026-08-22

1. **The module name.** ~~Blocks the first file.~~ **2DRunNJump**, at
   `@ccllc/arcade/runnjump`.
2. **Where the app lives.** **Its own repository** under `source/`.
3. **What it is called.** **Platformer Construction Set**, collision noted
   and accepted.
4. **The two proof levels.** Confirmed as chosen.
5. **Co-op.** **In version one** — Epic I is in scope, and the world takes an
   array of per-player inputs from slice B1 onward.

## 10. Deliberately not in version one

Written down so they stop being asked: a music tracker (the `sfx` synth is a
one-shot instrument; a sequencer over it is its own project and belongs in
`future.md` — recorded background music is a different thing and exists,
per-level, at `@ccllc/arcade/platform/music`), autotiling, sprite-sheet
import, a scripting language,
pixel-perfect non-box collision, physics beyond the platformer model, a mobile
authoring UI, and an asset marketplace.
