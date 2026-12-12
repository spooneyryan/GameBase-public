# A maze genre pack

The plan for `@ccllc/arcade/maze` — the grid genre: corridors, soft walls,
bombs on a fuse, blasts that stop at masonry, pickups under the rubble, and
the last one standing. Bomberman's shape without being Bomberman, with the
chase-maze variant reachable from the same vocabulary.

> **This is the plan, kept as the record of how the pack was built.** It is
> not the reference. For what the pack does now, read the `maze` section of
> [packages/arcade/README.md](../packages/arcade/README.md) and the types in
> `packages/arcade/maze/index.d.ts`. A round ends `won`, `lost` or `draw`;
> there is no exit tile, so a game about finding the way out of a maze is
> not this pack ([section 6](#6-deliberately-not-in-version-one)). The
> "chase-maze variant" above is not a mode of the pack either: the rules are
> versus or clear-the-enemies, and `chaser` is one kind of enemy.

Checked against the code like [CANNON.md](CANNON.md) and
[PLATFORMER.md](PLATFORMER.md) before it; every reuse claim below names its
module. This is the second of the two packs Ryan endorsed on 2026-08-29, and
the one that exists to be **the co-op flagship**: an integer grid with four
directions and one button is the most deterministic genre there is, which
makes it the cheapest honest demonstration of `@ccllc/coop` carrying a real
game rather than a lab.

> **Status, end of 2026-08-29.** M1–M7 complete, the same day the plan was
> written: the module (21 tests, 738 across the arcade suite), the package
> wiring, and the `genre.maze` GameMaker feature with its playable arena
> demo. One test failure taught a lesson the fixture now records: the
> corridor spawn put the *player* in the walker's path, the touch ended
> the round, and enemies freeze when a round is over — the mirrored-walkers
> test was passing only because both halves froze symmetrically. A
> generated vite-ts project passed strict `tsc` and a production build
> against the local module, and the demo was played in the Browser pane
> through bombs, bricks, pickups, and a loss. **M8 closed the same
> evening**: CI published `2.0.4-dev.200`, fresh projects in both shells
> installed purely from the feed, and the plain-ESM demo loaded, rendered,
> and placed a bomb in the browser — after the verification itself caught
> and fixed a real builder bug (the demo pages' import map was a second
> hand-kept copy missing the new entries, and the generated static server
> died on the resulting bare-directory request; both fixed, with a
> manifest-derived test so neither can recur). **M9 and M10 closed
> 2026-08-29, same day**: `tests/maze-coop.test.mjs` plays a scripted
> two-seat round over three link shapes plus a mid-round degradation,
> `expectHealthy` throughout, every settled tick bit-identical between the
> clients *and* a single-machine referee — and the long match flushed out
> a real engine stall (a chaser's non-binary-exact speed left a one-ulp
> gap that starved `stepEnemy`'s loop; arrivals are assignments now). The
> site gained `maze.html` with a live arena over the real module, played
> in the browser to a broken brick and an outcome overlay. **Open:**
> nothing — the plan is delivered; ideas from here go to future.md.

---

## 1. What is being built, and what "done" means

| | |
|---|---|
| **`@ccllc/arcade/maze`** | what a maze level says (grid, bricks, spawns, drops, rules) and the step that plays it — lane movement, bombs, blasts, chains, pickups, deterministic enemies, outcome. No DOM, no canvas, no clock. |
| **`genre.maze`** | the GameMaker feature whose generated demo is the playable game, importing the module. |

**Done is a playable round with both endings**, in a generated project
installed from the feed: move through a classic cross-hatched maze, bomb
bricks, collect a pickup, chain two bombs, clear the enemies for the win, die
for the loss — and the same round, replayed from its recording, finishes
bit-identical.

## 2. What already exists, precisely

- **`core/stick`'s `"four"` resolution** (`snapStick`, with `previous`) is
  the input rule this genre plays by — a diagonal resolves to the axis that
  most recently changed, the roll-the-gate behaviour arcade hardware
  settled. Shipped 2026-08-25 with tests; consumed by no game until this
  one. The quantizer (`quantizeStickAxis`, 12-bit) is what makes the move
  vector recordable.
- **`net/input-log`** records one seat-prefixed bit (`p0:bomb`) and one
  analogue channel (`p0:move`) per player, writing an entry only on change —
  a held direction is one entry. `runnjump/replay.js` is the wiring to copy.
- **`core/document`** gives the level format its envelope, refusals, share
  links and download; **`core/validate`**'s `boundedNumber`/`boundedInteger`
  clamp the hostile document.
- **No trigonometry is needed at all** — lane movement is comparisons and
  `+ - * /`, all pinned exactly by the specification. The banned-Math guard
  still lands with the first line of `world.js`, because determinism erodes
  silently or not at all.

**What does not exist anywhere:** the grid vocabulary, lane movement with
cornering, bombs and blast propagation, the enemy behaviours, pickups, and
the outcome rules. That list is this module.

## 3. Architecture

### 3.1 The contract

`contract.js`, immutable during a run:

- **Tiles.** Three codes and no more in v1: `0` floor, `1` wall
  (indestructible), `2` brick (destructible). A level is `{cols, rows,
  tiles}` with the array plain — a classic field is ~200 small integers and
  needs no encoding yet.
- **Placements.** `playerSpawns: [{col, row}]` (up to four),
  `enemies: [{kind, col, row}]`, `drops: [{col, row, kind}]` — a drop is
  authored under a brick (`bombs`, `range`, `speed`), never rolled at
  runtime. Authored beats random for a construction set, and it keeps v1
  free of RNG entirely.
- **Rules.** `{tile, speed, bombs, range, fuseTicks, chain, versus}` —
  pixel size of a cell, base walk speed, starting bomb count and blast
  range, fuse length in ticks, and whether the round is co-op (clear the
  enemies) or versus (last seat standing).
- **The input.** Per seat per tick: `{move: {x, y}, bomb: boolean}`,
  quantized at the edge. `neutralMazeInput()`, `MAZE_ACTIONS = ["bomb"]`,
  `MAZE_STICKS = ["move"]`.
- `emptyMazeLevel(name)` (a bordered, cross-hatched classic field),
  `normalizeMazeLevel(raw)` clamping everything — tile codes included, so a
  hostile 7 becomes floor rather than a behaviour.

### 3.2 The world

`world.js` exports `createMaze(level, {players})`:

- **Lane movement.** Entities hold pixel positions; the move vector resolves
  through `snapStick(…, "four", {previous})`; motion is axis-locked to
  corridors with a cornering assist — within a few pixels of a lane centre,
  a blocked walker slides toward the centre and turns, which is the
  difference between the classic feel and fighting the walls. Comparisons
  and arithmetic only; O(1) tile lookups.
- **Bombs.** The bomb action (rising edge) places at the current cell if the
  seat has stock and the cell is empty. A fuse counts down in ticks; at
  zero, the blast walks each axis up to `range`, stops at walls, converts
  bricks to floor (revealing an authored drop), kills what it reaches, and
  detonates other bombs it touches **in the same tick** — the chain is a
  queue drained before the step ends, so a chain's shape never depends on
  bomb order across ticks.
- **Enemies, RNG-free.** Three kinds in v1, each a deterministic rule:
  `walker` (straight until blocked, then turns by a fixed clockwise
  preference), `lefty` (the mirror preference — two of them diverge at the
  first junction, which reads as variety without a die roll), `chaser`
  (axis-greedy toward the nearest living player, deciding only at cell
  centres, x before y on ties). All decisions happen at cell centres so
  replays cannot hinge on sub-pixel phase.
- **Outcome.** Co-op: enemies cleared → `won`; all players dead → `lost`.
  Versus: one seat left → `won` with `winner`; nobody left → `draw` (a
  double knockout is real and must not hang the round).
- **Presentation events**, drained, never acted on in the step: `placed`,
  `exploded` (with the blast's cells, so a renderer draws the cross without
  recomputing it), `brickBroke`, `pickedUp`, `died`, `won`, `lost`, `draw`.
- `snapshot()`/`restore()` are plain data — positions, fuses, stock, the
  mutable tile array copied on write. `state` exposes tick, players,
  enemies, bombs, outcome, winner.

### 3.3 The document and the recorder

`document.js`: `defineMazeFormat` over `core/document` with
`normalizeMazeLevel` as sanitizer; `newMazeLevelDocument`. `replay.js`:
`mazePadActions` / `mazePadSticks` / `createMazeRecorder` / `replayMaze`,
the `runnjump/replay.js` shape on this vocabulary.

### 3.4 Names

Flat-scope concatenation again: avoid `clamp`, `emptyLevel`, `neutralInput`,
`clampNumber`, `behaviorNames`, and everything else the suite guards.
Exports wear `maze`/`MAZE_`; enemy kinds are strings in data, not top-level
identifiers. Path is `maze`; renaming is Ryan's.

## 4. Work plan

| # | Slice | Proves it |
|---|---|---|
| M1 | `contract.js`: tiles, placements, rules, input, `normalizeMazeLevel`, the classic default field | hostile documents clamp; the default field is bordered and connected |
| M2 | `world.js`: lane movement and cornering — **banned-Math guard in the same slice** | a table of movement cases: corridor walk, blocked at a wall, corner assist, the four-way previous-axis rule |
| M3 | `world.js`: bombs, blasts, chains, drops, pickups, deaths, outcomes | a blast stops at a wall and not at a brick; a chain detonates in one tick; a pickup raises stock; both endings and the draw reachable; two worlds agree bit for bit; snapshot → step → restore → step equals step |
| M4 | Enemies: the three kinds | each kind's path over 600 ticks, pinned; two `walker`s from mirrored spawns stay mirrored |
| M5 | `document.js` + `replay.js` | envelope round-trip; a recorded round re-simulates to the identical snapshot |
| M6 | Package wiring: exports, `files`, module `index.d.ts`, README, flat-scope clean | `exports.test.mjs`, `flat-scope.test.mjs`, `npm run typecheck` |
| M7 | GameMaker: `genre.maze` catalog entry (requires `arcade.input`; both shells; floor 2.0.4), playable demo recipe, agent-guide facts, builder tests | `npm run test:builder`; the demo compiles under the Vite shell's strict `tsc` |
| M8 | Verify outside the tree against the feed once CI publishes | install, play, win, lose — the 2026-08-22 lesson |
| M9 | Co-op proof: the round over `@ccllc/coop-testkit`'s bad link | two clients, latency and jitter, checked against one machine holding both inputs — AGENTS.md step 10; this is the slice the pack exists for |
| M10 | A site demo page | docs-site build green; the page plays |

## 5. Risks

- **Cornering feel.** The assist threshold is the whole feel of the genre;
  too tight fights the player, too loose cuts corners visibly. It is a
  `rules` number, the demo is played early, and the movement table pins
  whatever is chosen.
- **Chain semantics.** Same-tick chaining is a decision with a test, not an
  emergent property — the queue drains within the tick or replays diverge
  the day the order changes.
- **Versus stalls.** Two survivors who refuse to engage stall a round
  forever; v1 accepts it (couch rules apply), and a shrinking-field timer is
  a `future.md` line, not scope.

## 6. Deliberately not in version one

RNG anywhere (including drop rolls), exit tiles and level chaining, kickable
and punchable bombs, curses, more than four seats, wall-pass pickups, a
shrinking-arena timer, autotiled rendering hints, the construction set, and
any renderer.
