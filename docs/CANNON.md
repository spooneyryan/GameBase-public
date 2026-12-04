# A cannon genre pack

The plan for `@ccllc/arcade/cannon` — the genre layer over the rigid-body
engine that shipped 2026-08-28. Artillery versus arrangement: a cannon, a
level that is a stack of blocks with materials, shots that are spent, targets
that must fall, a score, and a winner. Angry Birds' shape without being Angry
Birds, the way `runnjump` is Mario's shape without being Mario.

Like [PLATFORMER.md](PLATFORMER.md), this has been checked against the code —
every reuse claim names the module it reuses and was read while writing this.
Unlike PLATFORMER.md, the risky third is already built: `physics/world.js` is
the simulation, tested and released to the dev channel. This project is the
*game* around it, which is the part the 2026-08-28 demo wrote inline and every
consumer would otherwise write again.

> **Status, end of 2026-08-29.** C1–C5 complete, the same day the plan was
> written: the module (17 tests, 919 across the repository), the package
> wiring, and the `genre.cannon` GameMaker feature with its playable demo.
> Two design decisions arrived via the first test run — a blast is a damage
> event as well as a launch, and chains resolve within the step (§3.2 as
> amended). A generated vite-ts project passed strict `tsc` and a
> production build against the local module, and the demo was played in
> the Browser pane: fire, arc, TNT chain, scoring, restart all seen
> working. **C6 closed the same evening**: CI published `2.0.4-dev.200`,
> and fresh projects in both shells installed purely from the feed — the
> vite build passed strict `tsc`, its test, and a production build; the
> plain-ESM build staged the vendor tree and fired a shot in the browser.
> **C7 closed 2026-08-29**: the site gained `cannon.html` with a live
> round over the real module, fired in the browser. **Open:** nothing —
> the plan is delivered; ideas from here go to future.md.

---

## 1. What is being built, and what "done" means

One module and one GameMaker feature:

| | |
|---|---|
| **`@ccllc/arcade/cannon`** | what a cannon level *says* (blocks, materials, cannons, shots) and the step that turns firing at it into a finished run — damage, breakage, detonation, score, outcome. No DOM, no canvas, no clock. A sibling of `shmup` and `runnjump`. |
| **`genre.cannon`** | the GameMaker catalog feature whose generated demo is the packaged game — aim, fire, break, win — importing the genre module, not re-implementing it. |

**Done is a playable level with a win and a loss, not a feature list:**

- A generated `genre.cannon` project installs from the feed, and its demo
  plays a complete level: a tower with wood, stone, glass and TNT, targets
  inside it, a shot counter, a score, and both endings reachable — every
  target down before the ammo runs out, or the ammo gone first.
- The same level, driven by the same recorded inputs, finishes bit-identical
  on two worlds — the property everything else here stands on.

Anything the demo level does not need is not in version one; it is a line in
`future.md`.

## 2. What already exists, precisely

The engine's surface was read for this plan, and three of its decisions carry
most of the genre's weight:

1. **Begin-contact events are the damage model.** `drainEvents()` reports a
   contact only on the first step a pair touches, with the hit's accumulated
   impulse and approach speed; resting contact repeats every step and stays
   silent (`physics/world.js`, the events block). So "accumulate impulse per
   block, break at a threshold" reads exactly what the engine already emits —
   a stack sitting still adds no damage, which is the property that makes
   accumulation sane at all. The 2026-08-28 demo's TNT rule is nine lines on
   this same drain.
2. **`data` rides by reference and is never touched.** The engine's header
   says to treat it as immutable if you snapshot. So a body's `data` carries
   only the immutable block index into the level, and everything mutable —
   damage taken, alive flags, score — lives in the genre state, keyed by body
   id, and snapshots with it.
3. **`snapshot()`/`restore()` are plain data and include the warm-start
   impulses**, so the genre snapshot is `{physics: world.snapshot(), ...its
   own plain fields}` and rollback co-op needs nothing retrofitted.

Also on the shelf, all read: `world.explode` (radial blast, applied at the
nearest surface point so crates tip rather than slide), bounds culling with
`left` events carrying `data` (a target knocked off the field is a kill —
classic, and free), `core/trig`'s `atan2`/`cos`/`sin` for the aim clamp,
`core/stick`'s 12-bit quantization for recordable analogue aim,
`net/input-log`'s analogue channels (the recorder `runnjump/replay.js` uses,
one seat-prefixed name per channel), `core/document`'s `defineFormat`, and
`core/validate`'s `boundedNumber` for the hostile-document clamp.

**What does not exist anywhere:** materials, damage, targets, ammo, turns,
score, outcome, a level document, a recorder wiring — the game. That list is
this module.

## 3. Architecture

### 3.1 The contract — what a level says

`contract.js`, nothing in it mutated by a run (the same split `shmup` states
at its top):

- **Materials.** A small named table — `wood`, `stone`, `glass`, `metal`,
  `tnt` — each `{density, friction, restitution, strength, points}`.
  `strength` is the impulse a block absorbs before breaking; `null` means
  unbreakable (`metal`, and JSON-safe where `Infinity` is not). `tnt`
  carries `{threshold, radius, impulse}` instead of `strength` — hit harder
  than the threshold, it detonates. A level may override any field per
  material; `normalizeCannonLevel` clamps the overrides like everything
  else.
- **Blocks.** `{material, shape: "box"|"circle", x, y, width, height,
  radius, angle, static, target}`. A `target` is what must fall for the win
  — destroyed by damage, by detonation, or by leaving the field. Static
  blocks are terrain and unbreakable in v1.
- **Cannons.** One or two: `{x, y, minAngle, maxAngle, minPower, maxPower,
  ballRadius, ballDensity, shots}`. Seats map onto cannons in order; two
  players with one cannon share it.
- **The level.** `{version, name, width, height, gravity, floor, cannons,
  blocks, materials, rules}` — `rules` holds the settle window and anything
  later slices earn. `emptyCannonLevel(name)` and `makeCannonBlock(...)`
  are the authoring helpers; `normalizeCannonLevel(raw)` trusts nothing.
- **The input.** Per seat per tick: `{aim: {x, y}, fire: boolean}` — the
  stick shape, quantized at the edge (INTEGRATION.md's rule), so a recording
  has an exact `===` to detect changes with. `neutralCannonInput()`,
  `CANNON_ACTIONS = ["fire"]`, `CANNON_STICKS = ["aim"]`.

Aim is **direction and power in one vector**: the angle is clamped to the
cannon's arc through `core/trig`, and the magnitude (0..1) spans
`minPower..maxPower`. A centred stick leaves the last aim standing rather
than snapping it away — the lesson `shmup` paid for on 2026-08-23
(delta, not assignment).

### 3.2 The world — what a run does

`world.js` exports `createSiege(level, {players})`:

- Builds a `createPhysicsWorld` with the level's bounds and gravity, adds
  the floor and every block (`data: {block: index}`), and keeps a registry:
  body id → `{block, damage, alive}`.
- `step(dt, inputs)`; inside it, in order: honor the active seat's fire
  (rising edge, one live ball per shot, ammo permitting), step the physics,
  drain its events, and turn them into consequences — damage above a small
  bruise floor accumulates, a block past its strength breaks (removed,
  scored, an event queued), TNT past its threshold detonates, a culled
  target counts as destroyed. A blast is a damage event as well as a
  launch: every breakable block inside the radius takes the same
  linearly-falling impulse the engine pushes it with, and a charge inside
  it chains **in the same step**, so a chain's shape is the level's,
  never the debris's. Then the outcome check: all targets down is a win,
  ammo spent with the field settled and targets standing is a loss.
- **Turns.** `state.turn` is whose fire is honored. It advances when the
  fired ball is resolved — asleep, culled, or a settle timeout — so
  versus is alternation and single-player is just seat zero forever. Score
  attributes to the seat that fired the shot that caused it, which is what
  makes a versus layer possible without the module choosing one.
- **Presentation events**, drained by the renderer, never acted on inside
  the step: `fired`, `hit` (loud ones only), `broke`, `detonated`, `won`,
  `lost`. Same stance as every world here: the step requests, the page
  answers.
- `snapshot()`/`restore()`: the physics snapshot plus the genre's own plain
  fields. `state` exposes tick, ammo per seat, turn, score per seat,
  targets left, outcome.

**Determinism.** The engine under this is already guarded; the genre adds no
`Math.random`, no clock, and nothing trigonometric outside `core/trig`. The
banned-Math test lands in the same slice as the first line of `world.js` —
PLATFORMER.md's argument, unchanged: written first, it names the commit that
broke it.

### 3.3 The document and the recorder

`document.js` is `defineCannonFormat` over `core/document` — versioned
envelope, refusal of foreign and future files, share links, a self-naming
download — with `normalizeCannonLevel` as the sanitizer, exactly the
`runnjump/document.js` pairing. `newCannonLevelDocument` beside it.

`replay.js` is the `runnjump/replay.js` shape on the new vocabulary:
`cannonPadActions(players)` / `cannonPadSticks(players)` name the channels
(`p0:fire`, `p0:aim`, …), `createCannonRecorder` captures per step before the
step, `replaySiege(level, log)` re-simulates and returns the finished world.
One recorder for the repository, as decided when `shmup`'s was retired.

### 3.4 Names, because concatenation is a consumer

Pinball links this package by flat-scope concatenation, and
`tests/flat-scope.test.mjs` fails on any duplicated top-level name. Already
taken and avoided here: `clamp` and `emptyLevel` (`shmup`), `neutralInput`
(`runnjump`), `clampNumber` (`physics`), `TAU` (`core/trig`). Everything this
module exports wears `cannon`/`siege` (`createSiege`, `normalizeCannonLevel`,
`CANNON_MATERIALS`, …) and its private helpers get distinct names. The module
path is `cannon` — the repository's own phrase for the genre since the
engine's first header. Renaming is Ryan's if he wants it; the precedent is
2DRunNJump.

## 4. Work plan

A slice lands on `dev-claude` with something that can fail if it is wrong.

| # | Slice | Proves it |
|---|---|---|
| C1 | `contract.js`: materials, blocks, cannons, level, input, `normalizeCannonLevel` | a hostile document is clamped field by field; overrides merge; helpers round-trip |
| C2 | `world.js`: build, fire, damage, break, detonate, cull-kill, turns, score, outcome — **with the banned-Math guard in the same slice** | a shot breaks glass and not stone; TNT chains; a culled target counts; ammo-out loses; all-targets-down wins; two worlds agree bit for bit over a scripted match; snapshot → step → restore → step equals step |
| C3 | `document.js` + `replay.js` | a level survives the envelope; a recorded match re-simulates to the identical snapshot |
| C4 | Package wiring: exports map, `files`, `index.d.ts` for the module, README section, flat-scope clean | `exports.test.mjs`, `flat-scope.test.mjs`, `npm run typecheck` |
| C5 | GameMaker: `genre.cannon` catalog entry (requires `arcade.physics` + `arcade.input`, both shells, floor 2.0.4 by the `minVersion` mechanism), demo recipe evolved from the `arcade.physics` page but importing the genre, agent-guide facts, builder tests | `npm run test:builder`; a `--plan` run lists the feature; the generated demo compiles under the Vite shell's strict `tsc` |
| C6 | Verify outside the tree against the feed, once CI has published the dev version carrying the module | the generated project installs, plays, wins and loses — the 2026-08-22 lesson, standing |
| C7 | A site demo page, beside `runnjump.html` | the docs-site build stays green, the page plays the packaged demo level |

C6 cannot complete before a push to `dev` publishes; that ordering is the
same self-healing floor `music` and `physics` accepted, retired when Ryan
tags the next stable.

## 5. Risks

- **Feel: breakage thresholds are tuning, not arithmetic.** A strength that
  reads sensibly can play as invincible. Mitigation: the demo level is
  authored early and the thresholds are level-overridable data, so tuning is
  editing a document, not the module.
- **Damage double-counting.** One crash produces several fresh contacts
  across steps as bodies rearrange; each is real, but a bruise floor keeps
  settle-noise out of the tally. The threshold is a contract constant a test
  pins from both sides.
- **Turn resolution stalls.** A ball that neither sleeps nor leaves (rolling
  forever on a long floor) would hold the turn open; the settle timeout in
  `rules` bounds it, and a test holds the bound.

## 6. Deliberately not in version one

Breakable static terrain, joints and ropes, wind, projectile types beyond
the round shot (split shots, drag bombs), per-seat separate fields for
versus, a campaign/level-chain wrapper (`runnjump/campaign.js` is the model
when a consumer asks), the construction set (a real product; it gets its own
plan the way the platformer got this one), and any renderer.
