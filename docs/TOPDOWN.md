# A top-down action genre

The plan for `@ccllc/arcade/topdown` — the genre that plays from above:
sword-and-key dungeons, spell-and-loot crawls, and horde arenas. One
module, three proof games, in the same relationship `runnjump` has to the
Platformer Construction Set.

Checked against the code the way [PLATFORMER.md](PLATFORMER.md),
[CANNON.md](CANNON.md) and [MAZE.md](MAZE.md) were: every reuse claim
below names the module it reuses, and most were read while writing this.

> **Status, 2026-08-30.** A1–C2 and D1's data half are complete: the
> module (22 tests), the GameMaker feature and its dungeon demo, and
> **all three proof games as authored data** (`topdown/samples.js`, 9
> tests) — which is the architecture bet settled rather than asserted.
> Building them found two real bugs the module suite could not: a pattern
> weapon pulsed once per press fires *nothing* (its own rate is its
> cooldown, so it advances while held), and `patterns` were read from the
> raw world but dropped by normalization, so a saved crawl lost its
> spells. The crawl also needed the generator the Map document always
> promised — `generateTopdownFloor`, connected by construction.
> **Complete, 2026-08-30.** D1's GameMaker half ships all three games
> behind one picker rather than three catalog entries — nothing in the
> page switches on which is running, which is the architecture claim
> shown rather than said. D2 passed on its first run, deliberately
> against the horde: its waves roll the dice every ninety ticks, so a
> rollback that failed to rewind the seeded state would desync on the
> next spawn. D3 is `site/topdown.html`, playing all three over the real
> module. The names were kept. **Nothing on this plan is open**; the pack
> shipped in 2.0.6, and further ideas start life in `future.md`.

> **Decided, 2026-08-30 (Ryan).** All eight questions in the `future.md`
> entry are answered, before a line was written: **one module, three
> proof games**; **seeded RNG inside the snapshot**; **co-op in v1**;
> **melee as a new primitive**; **stick movement, pointer aim, no
> pathfinding**; **hearts-and-items plus in-run upgrades**, with the
> character sheet a later epic; **hordes capped at canvas2d's proven
> ceiling** until the sprite batcher earns its own slice; and **both
> world models** — free-roaming fields and Zelda screens-and-doors.
>
> **The names are decided, 2026-08-30 (Ryan): `topdown` and
> `createRun` stand.** They were written as placeholders, the way
> PLATFORMER.md planned under `platformer` until 2DRunNJump was chosen,
> and the answer this time was to keep them. So the `TOPDOWN_` constant
> prefix, the `Topdown` type prefix, `genre.topdown`, the
> `topdown.contract` caveat and this document's name are all permanent —
> which also settles the one deadline that existed: 2.0.6 published
> `topdown` as a public subpath, so a rename after this point would have
> been a breaking change rather than an edit.

---

## 1. What is being built, and what "done" means

| | |
|---|---|
| **`@ccllc/arcade/topdown`** | the genre module: what a top-down world is made of, and the step that turns it into a run. No DOM, no canvas, no clock. A sibling of `shmup`, `runnjump`, `cannon` and `maze`. |
| **three proof games** | the definition of done, not a feature list. |

**Done is three playable rooms-full, not a checklist:**

- **"Keep of Keys"** — the Zelda shape. Screens-and-doors under
  `roomFlip`, a locked door and the key that opens it, a room whose
  doors seal until its enemies are cleared, hearts, a sword, a
  three-heart player who can die and retry.
- **"The Deep"** — the Diablo shape. A continuous field under
  `followXY`, a seeded procedural floor, a wand throwing a
  `patterns` spell, enemies that drop pickups, a stairway down.
- **"Last Stand"** — the horde. One arena, waves from a seeded spawn
  table, twin-stick aim, in-run upgrades that stack, a wave counter
  that ends when the player does.

Anything none of the three needs is not in version one; it is a line in
`future.md`. That rule is what stops this becoming a two-year RPG.

---

## 2. The finding that shapes the format

**Rooms are a layer over the tile grid, not a different structure — and
that is what lets one format be both world models.**

The `future.md` entry crowned the dungeon document "the heart of the
design" the moment Ryan chose both. The resolution is smaller than it
sounds. A map is a tile grid, exactly as `maze` and `runnjump` have one.
A **room** is a *rectangle in tile space* with an id, plus optional gate
rules. Then:

- A **Zelda dungeon** is many rooms tiling the map, `camera: roomFlip`,
  doors between them, some locked.
- A **free field** is the degenerate case: one room covering the whole
  map (or none at all, which normalization treats as one), `camera:
  followXY`.

So screens-and-doors and free-roaming are the same document with a
different room list and a different camera mode — and both camera modes
already exist, in `runnjump/camera.js`, doing precisely this
(`roomFlip` pages by view size; `followXY` runs a dead zone). Nothing in
the format has to fork, and a game may mix: an open overworld whose
dungeons are room-paged is one map with two regions.

**The second finding: this genre is bit-deterministic, dice included.**
The hot path is `+ - * /` and comparisons, like `runnjump`; where it
wants an angle it goes through `core/trig`. The dice are the new part,
and they are deterministic by construction — a plain-data seeded state
advanced by pure integer arithmetic, snapshotted with everything else.
Procgen therefore reduces to a seed, which makes "share the floor I
found" a share link rather than a payload.

---

## 3. What already exists, precisely

| Wanted | Comes from | Notes |
|---|---|---|
| pixel-stepped collision | the *model* from `runnjump/move.js` | not the code: that file is gravity, slopes, ledges, glue and moving solids. Top-down needs a box against blocking tiles on both axes — about a hundred lines, and its own file |
| camera modes | `runnjump/camera.js`'s shape | `roomFlip` and `followXY` are exactly the two this genre needs |
| every spell and distance attack | `@ccllc/arcade/patterns` | modulated emitters, deterministic, already promoted out of `shmup` for exactly this reuse |
| movement and aim | `core/stick` | 8-way and free, quantized at the edge; the horde's twin-stick falls out |
| trigonometry | `core/trig` | for arcs and aim, bit-identical across machines |
| documents | `core/document` | the map/campaign format, share links, refusals |
| replays | `net/input-log` | one recorder, the shmup's lesson |
| sprites and animation | `@ccllc/arcade/sprite` | already promoted; drawing stays the game's |
| the score board | `core/scores` | shipped 2026-08-30; the horde is its first natural consumer |

**What does not exist anywhere:** the room/dungeon document, top-down
movement, the melee primitive, damage with i-frames and knockback,
top-down enemy behaviours, pickups and progression, wave spawning, and a
plain-data RNG in this package (`net/input-log`'s `createSeededRandom`
is a closure and cannot snapshot; `coop/determinism`'s `RandomState` is
the right shape but lives in a sibling package the arcade must not
depend on). That list is this module.

---

## 4. Architecture

### 4.1 The documents

Two `core/document` formats, the same envelope every format here gets:

| Document | Holds |
|---|---|
| **World** | the whole game: actor and item definitions, the ordered list of maps, the player definition, rules, and the flavour |
| **Map** | one place: tile grid, rooms, doors, placements, spawn, camera mode, and either authored contents or a generator seed |

Definitions and instances, as `shmup` and `runnjump` already do it: the
World owns definitions with stable ids; a Map holds placements that
reference them and carry per-instance overrides. Editing "Skeleton" once
changes every skeleton.

**The room shape**, which is the format's centre:

```
room:  { id, col, row, cols, rows, gate }
gate:  "none" | "clear"   (doors seal until the room's enemies are down)
door:  { col, row, to, lock }
lock:  "none" | "key" | "boss" | "switch:<id>"
```

A door is a tile position plus the room it leads to; a lock is what the
player must be carrying or have done. Free fields simply have one room
and no doors.

**2026-12-12:** as built there is one format, not two:
`defineTopdownFormat` saves the World with its maps inside it, because a
map travelling alone is a bag of dangling ids (`topdown/document.js`). A
door also has an `id` and an `open` flag, and a switch lock is
`lock: "switch"` with the switch in `switchId` rather than `"switch:<id>"`
(`topdown/contract.js`).

### 4.2 The simulation

**Movement** is the Celeste model with the gravity taken out: an actor is
a box with an integer position and sub-pixel remainders, moving one pixel
at a time on each axis, checking as it goes — so tunnelling is
structurally impossible and there are no epsilons. X then Y, always, and
a stable entity order: both are determinism requirements. The
`maze` pack's cornering assist is deliberately *not* copied; a top-down
actor moves freely rather than in lanes.

**Combat** is two primitives and one rule set:

- **`strikeArc`** — the new one. A swing is an arc hitbox: origin,
  facing, radius, half-angle, active ticks, damage, knockback. It is
  in the genre module rather than in `patterns` because a sword is not
  an emitter — nothing travels.
- **projectiles** — `patterns` runtimes, unchanged. A wand, a bow, a
  boss's radial spray and a turret are all pattern documents.
- **damage** — hit points, an invulnerability window after a hit,
  knockback applied through the same movement core (so a shove into a
  wall stops rather than tunnels), and death as an event.

**The dice** live in `topdown/random.js`: `{seed}` advanced by mulberry32
in pure integer arithmetic, the same shape as `coop/determinism`'s
`RandomState` and deliberately so — one mental model for a game that
pairs. It is genre-local because one consumer is not two; when a second
genre wants dice, that is the promotion to `core/random`.

**The step**, whose phase order is part of the simulation: input → player
movement and actions → projectiles → enemies → combat resolution →
pickups → room and gate state → spawns and waves → camera → outcome.

**Snapshot and restore** from the first slice, plain data throughout,
RNG state included — rollback co-op is version one.

### 4.3 Enemies

A registry of named behaviours resolved from data, as `runnjump` does:
`still` · `patrol` (waypoints) · `chase` · `flee` · `wander` (seeded) ·
`charge` (windup, dash, recover) · `orbit` · `turret` (a pattern) ·
`swarm` (the horde's cheap one) · `spawner`. Each is a pure function of
`(actor, world, dt)`; a game may register its own; nothing in a document
is code. Reactions reuse the platformer's narrow table shape — `when`
hurt/died/spotted, `do` damage/drop/spawn/becomeKind — rather than
inventing a second one.

**2026-12-12:** as built, the registry has the first nine of those and no
`spawner` — the horde's waves do the spawning, from the world's rules — and
there is no reaction table: what a death drops is `drop` and `dropChance` on
the actor's definition, rolled with the run's dice (`topdown/behaviors.js`,
`topdown/contract.js`).

### 4.4 Progression

Two of the three models Ryan chose, and the third deliberately absent:

- **hearts-and-items**: max hearts, current hearts, a small inventory of
  keys and quest items, doors that read it.
- **in-run upgrades**: a stacking modifier list — damage, rate, speed,
  radius — picked up during a run and dropped at its end. The horde's
  whole progression, and cheap.
- **stats, XP, gear and affixes**: *not in v1*, by decision.

### 4.5 Presentation boundary

Unchanged from every world here: nothing draws, nothing reads a clock,
and everything noteworthy is a queued event the renderer drains. Entity
counts stay inside what canvas2d proved (~1,000 sprites); the sprite
batcher is its own slice, with the horde as its proof.

---

## 5. Work plan

| # | Slice | Proves it |
|---|---|---|
| A1 | `random.js` — plain-data seeded RNG | a sequence is identical across two states from one seed; it survives JSON; distribution is sane |
| A2 | `contract.js` — tiles, rooms, doors, actors, items, rules, input, feel | a hostile document is clamped field by field; rooms and doors normalize; a map with no rooms becomes one room |
| B1 | `move.js` — top-down pixel stepping | a table of cases: walk into a wall, slide along it, diagonal into a corner, knockback into a wall |
| B2 | `world.js` — the run: movement, rooms, camera, outcome — **with the banned-Math guard in the same slice** | two runs from the same inputs agree bit for bit; snapshot → step → restore → step equals step |
| B3 | Combat: `strikeArc`, projectiles, damage, i-frames, knockback | a swing hits what is in the arc and misses what is behind; i-frames swallow the second hit; a shove into a wall stops |
| B4 | Enemies and reactions | each behaviour's path pinned over 600 ticks; a seeded wanderer is identical twice |
| B5 | Rooms, doors, locks, gates | a locked door refuses without the key and opens with it; a `clear` gate seals until the room is empty |
| B6 | Pickups, hearts, in-run upgrades | a heart heals to the cap and no further; two upgrades stack |
| B7 | Waves and seeded spawning | the same seed produces the same wave; the cap holds |
| C1 | `document.js` + `replay.js` | a world round-trips; a recorded run re-simulates to the identical snapshot |
| C2 | Package wiring: exports, files, `index.d.ts`, README, flat-scope | `exports.test.mjs`, `flat-scope.test.mjs`, typecheck |
| D1 | The three proof games as authored data + a GameMaker feature and demo | all three playable in a generated project; the demo compiles under strict `tsc` |
| D2 | Co-op over `coop-testkit` | two clients and a referee agree, the maze pack's shape — **AGENTS.md step 10** |
| D3 | A site demo page | the docs-site build stays green and the page plays |

---

## 6. Risks

- **Scope. It is the only one that can kill this.** Mitigation: the three
  proof games define done, and the character sheet is already excluded.
- **The dice erode determinism silently.** One `Math.random` and co-op is
  gone with no symptom until two people play. Mitigation: the banned-Math
  guard lands with the first line of `world.js`, and it bans
  `Math.random` first.
- **Feel.** Top-down combat lives or dies on i-frames, knockback and
  swing timing. Mitigation: they are data from the first slice, with
  presets, so they can be felt rather than read.
- **Three flavours pulling the module three ways.** Mitigation: one
  module, and a flavour that needs its own subsystem gets a *subsystem*,
  not a fork.

---

## 7. Deliberately not in version one

Pathfinding, character sheets with XP and gear affixes, an inventory UI,
NPCs and dialogue, shops, quest state machines, save-anywhere, day/night,
lighting and fog of war, isometric projection, and the sprite batcher
(its own slice, later, with the horde as its proof).
