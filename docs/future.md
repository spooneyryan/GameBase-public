# Future ideas

Where an idea goes the moment it is said out loud, so that saying it is enough
to keep it. Nothing in the **Ideas** section is committed to, scheduled or
promised. An idea sitting there untouched for a year is the file working
correctly. Completed or deliberately resolved items move to **DONE** at the
bottom so the open queue stays honest without losing the reasoning.

## Which list an item belongs on

Three places here hold things that are not done, and they are not
interchangeable:

| | Holds | Written when |
|---|---|---|
| **this file** | an idea somebody voiced | the moment it is said |
| [../JOURNAL.md](../JOURNAL.md), `Open` | a verified loose end on work already underway | when the work that exposed it lands |
| [../JOURNAL.md](../JOURNAL.md#session-log), *Session log* | the unfinished part of the slice just worked | at the end of a session |

The distinction worth holding onto: `Open` in the root journal is a statement of
fact about the repository, and every item on it has been looked at. **The Ideas
section here is a wish list and nothing in it has been checked** — an idea may
already be done, may be impossible, or may conflict with something decided two
months ago. Moving an item from Ideas to `Open` means somebody went and found a
verified loose end; moving it to DONE means the requested outcome was built or
the decision was deliberately resolved.

So an idea is never deleted from this file for being wrong. When it has been
acted on, or Ryan says it is dead, it moves to DONE with its reasoning intact.

## Adding one

Newest last, dated, one heading each. Write down enough that it can be acted on
without the conversation it came from — the whole point is that the
conversation will be gone. If it was raised for a reason, record the reason;
the reason usually outlives the idea, and often the reason is the real item.

```markdown
### YYYY-MM-DD — One line saying what the idea is

What was said, in enough detail to act on later. Why it came up. What it would
touch, if that is known.
```

---

## Ideas

### 2026-08-20 — Converge core/settings and core/storage, next time a module list moves

`core/storage` was added for `core/library`: the localStorage probe that has to
touch the API because Safari's private mode exposes the object and then throws.
`core/settings` has carried a private copy of exactly that for as long as it
has existed, and it was deliberately left alone.

The reason is not squeamishness, it is Pinball. It has no bundler and builds
its standalone exported player by concatenating this package's modules into one
flat scope, from a list it maintains itself (`ARCADE_MODULE_ORDER` in
`standalone.js`). Making `settings.js` import `storage.js` means that list has
to gain `core/storage.js` **before** the release that changes settings, or the
exported player stops linking. Landing the two in the wrong order ships a dead
export.

So: fold settings onto `core/storage` the next time Pinball's module list is
being edited anyway, and land the list change first. The names in the two
copies are already distinct so nothing collides in the meantime.

### 2026-08-20 — Two names still clash under flat-scope concatenation

`tests/flat-scope.test.mjs` now asserts that no two runtime modules declare the
same top-level name, because Pinball links this package by concatenation and a
collision there is `SyntaxError`, not a style problem. It shipped with two names
on a known-clash allowlist:

- `TAU` — `core/trig.js` exports it, `shmup/patterns.js` redeclares it privately.
- `clamp` — `shmup/contract.js` exports it, `sfx/synth.js` and
  `shmup/patterns.js` each redeclare it privately.

Neither can bite today: no consumer bundles `shmup` together with `core/trig`
or `sfx`, and the game that uses `shmup` has a bundler. They are on a list
rather than fixed because `clamp` is part of the published `shmup` surface, so
un-duplicating means `shmup/patterns.js` importing from `shmup/contract.js` and
`core/trig.js` — a dependency edge worth adding deliberately, not as a side
effect of making a test green.

The one that did bite is the reason the test exists: `core/history.js` and
`core/perf.js` both declared `const DEFAULTS`, and the first attempt to have
Pinball adopt `createHistory` produced exactly that SyntaxError. It was found
only because the adoption was tried — which is the general lesson, and the
argument for adopting rather than accumulating.

### 2026-08-20 — Pinball's undo covers parts but not rules or sounds

Found while swapping Pinball's hand-rolled undo stack for `core/history`.
`commitHistory` snapshots `serializeParts()` and `applyHistory` restores
`state.parts`, and nothing else. So changing the table's rules — gravity, table
dimensions, shape — or editing a sound recipe is simply outside undo: Ctrl+Z
after a rules change silently reverts the last *parts* edit instead, which is
worse than doing nothing.

Widening the snapshot to the whole table document is the fix, and it is not a
one-liner: restoring rules means `setTableDimensions`, `syncLevelButtons`, a
canvas resize and a rules-form sync all have to follow, and getting that half
right is worse than the current honest gap. Worth doing with the game in front
of you rather than from a diff.

### 2026-08-21 — Pinball still has core/library to adopt, and now can

`core/library` shipped in 1.3.5 and Starline took it the same day. Pinball did
not, for one reason: its `renderLibrary` puts a part count on every card, so it
needs the documents and not just the names, and `list()` is metadata only.
Reaching them with a `read` per id is n+1 parses of the whole shelf -- for a
capped shelf of two-hundred-part tables, hundreds of thousands of field clamps
to open one dialog.

`entries()` was added for exactly that and rides in 1.3.6. The adoption itself
is then small and well bounded: `readLibrary`/`writeLibrary` become `entries`
and `remove`, `saveNamedTable` becomes `save`, `uniqueSharedTableName` becomes
`uniqueName` with the suffix shared, and `saveDraft`/`restoreDraft` become the
draft pair -- keeping the `state.playOnly` guard, which is Pinball own and must
not move into the library. `migrate` takes the bare array of documents that key
holds today. `state.storageAvailable` becomes `library.available`.

Worth noting how the gap was found, because it is the second time: not by
design review but by trying to adopt the thing. The first was `DEFAULTS`.

### 2026-08-21 — The sound designer's field table is written twice, and has drifted

The cheap fix the entry above points at, and the evidence that it is needed.

Both sound designers describe the same sliders, separately. Pinball has
`SOUND_FIELD_GROUPS` in `config.js` — grouped, with `{ key, label, type, step,
decimals, unit, waves }` per field. `SfxStudio.tsx` has twenty-five inline
`slider(key, label, step, unit)` calls. Both then read `SFX_RANGES[key]` out of
`@ccllc/arcade/sfx` for the min and max, so the *range* is shared already and
the *presentation* is not.

**They have already drifted.** Comparing all twenty-five range fields, three
disagree:

| field | Pinball | SfxStudio | |
|---|---|---|---|
| `minFrequency` | step `5` | step `1` | the slider moves five times finer in Starline |
| `vibratoRate` | step `.25` | step `0.5` | and twice as coarse |
| `flangerSweep` | unit `" ms/s"` | unit `"ms/s"` | renders as `0.5 ms/s` against `0.5ms/s` |

The other twenty-two match exactly, superscripts and leading spaces included
(`" oct/s²"`), which is how you can tell one was copied from the other and then
edited on one side only. The same control has a different feel in the two apps,
nobody chose that, and nothing in either repository can notice.

The conditional visibility has split the same way without disagreeing yet.
Hiding the duty-cycle controls for non-square waves is `waves: ["square"]` on
the field in Pinball, and `{sound.wave === "square" && …}` inline in the JSX in
`SfxStudio`. Same rule, once as data and once as control flow — which is the
clearest possible argument for where it should actually live.

**Mostly done — see the [session log](../JOURNAL.md#session-log), 2026-08-21.**
`SFX_FIELDS` now lives beside
`SFX_RANGES` in `@ccllc/arcade/sfx`, with the three disagreements resolved
deliberately, and `SfxStudio` renders from it. Eight tests hold the table whole,
including the coverage check that every parameter has a control.

**What is left is Pinball's half**, and it waits on a release the same way its
`core/library` adoption does. `SOUND_FIELD_GROUPS` in `config.js` is replaced by
`SFX_FIELDS`, which is nearly a no-op — `buildDesignerGroups` already walks
groups of fields with exactly this shape. Two things do change: the field
`type` is now `"enum"` with an `options` array rather than the bespoke
`"wave"`/`"noiseMode"` types, and the wave condition is read through
`sfxFieldApplies` instead of being compared by hand. Pinball also picks up the
one value that went the other way — `flangerSweep`'s unit loses its leading
space, to match `flangerOffset` directly above it.

**And `core/fields` is still an open question, now better informed.**
`SFX_FIELDS` and `TUNING_FIELDS` are two real samples of the shape rather than
one and a guess. Worth deciding once Pinball is reading the first — a general
renderer that neither game has asked for is the thing this file keeps warning
about.

### 2026-08-22 — A sudden latency jump beyond about four times is not absorbed — FIXED 2026-09-25

Found by `@ccllc/coop-testkit`, on its first run, which is the argument for the
package in one sentence.

The prediction window widens **one tick per stall** — `maxPredict++` in
`pump`, only on the branch where the session had to stop because it was
already `maxPredict` ahead of `confirmed`. That is the right shape for a link
that drifts. It is too slow for a link that changes suddenly, and a phone
leaving wifi changes suddenly.

Measured, with a link degraded mid-match and held there for twelve seconds of
game time, seed 7:

| from | to | desyncs | window before → after |
|---|---|---|---|
| 30ms | 60ms | 0 | 8 → 10 |
| 30ms | 90ms | 0 | 8 → 12 |
| 30ms | 120ms | 0 | 8 → 14 |
| 30ms | 150ms | **38** | 8 → 17 |
| 30ms | 180ms | **40** | 8 → 19 |
| 60ms | 180ms | **40** | 10 → 20 |
| 80ms | 200ms | **46** | 11 → 21 |

So roughly a four-fold jump is absorbed and more is not. **Steady state at any
of these latencies is clean** — 30, 80, 120, 150 and 200ms all run twenty
seconds with zero desyncs and bit-identical state at every settled tick. It is
specifically the *transition* that is not survived.

Two things this is NOT, both worth stating because the first hour was spent on
them:

- **Not the harness lying about the clock.** It was, at first: the session read
  `performance.now()` while the link ran on a simulated clock, so it measured a
  round trip of half a millisecond and sized its window for a LAN. That is
  fixed — `CoopOptions.now` is injectable now, and the testkit passes the link's
  clock — and every steady-state latency went green when it landed. The table
  above is from *after* that fix.
- **Not silent.** The alarm fires. Two people do not quietly play different
  games; they are told. What is missing is absorbing the change, and after that,
  recovering from it.

**What it probably wants**, in rough order of cheapness. None of this has been
tried, and the first is enough on its own to move the table:

1. **Widen faster than one tick per stall.** The RTT is already measured every
   ping and `wantPredict` is already derived from it — the growth path just
   does not use it. Jumping straight to what the measurement asks for, and only
   *shrinking* gradually, is the usual shape for this kind of controller and is
   a few lines.
2. **Sample the link faster while it is changing.** `PING_FAST` already exists
   and already triggers on `maxPredict > wantPredict + 2` — the converging
   case. The diverging case is the one that hurts and has no equivalent.
3. **Then decide about recovery**, which is the separate open question about
   what a session should do after a desync at all.

Reproduction is `packages/coop-testkit/tests/match.test.mjs`, and the boundary
is pinned there in both directions: "a link that degrades by up to four times is
survivable" passes, and "a degradation beyond that is caught rather than silent"
asserts the desync fires. **If the second one ever goes red, that is good news**
— the window sizing improved and this entry should be rewritten rather than the
test.

**Fixed, 2026-09-25 — and it was never the window's growth.** Found from the
other side: the racer construction set's first online race, two browser tabs
on one machine, desynced within seconds whenever one tab was in the background.
A hidden tab's timers run about once a second, so its session wakes to a
second of ticks at a time — and a trace of every settled tick on both sides
showed one side keeping a GUESS for the peer's input at a tick it had already
counted as confirmed. The truth had arrived and been thrown away.

The path: prediction was pruned by the window, `t - maxPredict - 2`, one key a
tick, and `in` dropped any arriving input older than the same edge. That is
safe only while the window never narrows. It does narrow — `sizePredict` gives
width back as round trips improve — and a session that had predicted out to
the wide edge then held guesses past the narrow one. Their truths arrived below
the new edge and were dropped; `reconcile` skips a guess with no truth to
compare, so the wrong guess stood, `confirmed` moved past it, and the next
fingerprint called it a desync. A latency jump does exactly this — stalls widen
the window, then fresh round trips narrow it — which is why the transition
failed and the steady state never did. The hidden tab widens and narrows it
every second.

Now history is kept until it is confirmed: the floor is `min(t - maxPredict -
2, confirmed)`, everything below it is retired (not one key a tick — when the
floor jumped, the keys it passed were never visited again), and `in` keeps any
input at or above it. The table above, rerun, is clean end to end, and so are
harsher jumps:

| from | to | desyncs before | desyncs after |
|---|---|---|---|
| 30ms | 150ms | 39 | 0 |
| 30ms | 180ms | 14 | 0 |
| 60ms | 180ms | 11 | 0 |
| 80ms | 200ms | 33 | 0 |
| 30ms | 300ms | 35 | 0 |
| 20ms | 400ms | 35 | 0 |

(Before is today's code without the fix, on the testkit's miniature walker, so
the counts differ a little from the first table's.) Pinned in three places: the
test that asserted the desync now asserts six-, ten- and twenty-fold jumps are
absorbed; `tests/racing-coop.test.mjs` races the stadium with one player's tab
hidden, which failed before; and the testkit's `advance` takes a `pumpEveryMs`
pace so any game's test can hide a tab.

Recovery after a real desync is still the open question in the next entry but
one; this removed the commonest way to need it.

### 2026-08-22 — A spectator cannot join a match already in progress

Found by the spectator tests on the day spectating landed, which is the good
kind of finding: the limit is known, bounded, and reported rather than
discovered by somebody staring at a frozen screen.

A watcher builds the game by stepping it from tick zero, so it needs every
input from tick zero. The relay FORWARDS frames and keeps none — that is the
property the whole architecture is built on — so the early inputs of a match
already ten minutes old do not exist anywhere. The watcher therefore sits at
tick zero receiving frames for ticks it can never reach.

It now detects that (`newest - tick > 600`, ten seconds at 60Hz) and ends with
`'too-late'`. So the behaviour is honest. What is missing is being able to
join at all.

**Three ways out, and none of them is obviously right:**

1. **The players re-serve, as they do for a resume.** Free for the first ten
   seconds — the resync buffer already holds exactly this — and nothing after
   that. Enough for "watch my friend’s match, which just started", useless for
   a long game. Cheapest by a distance.
2. **The relay buffers inputs per match.** An input is not game state, so this
   does not cross the line the relay guards — but it does turn a stateless
   forwarder into something with a memory budget, and a busy relay would hold
   thousands of ticks per match. It also makes the relay something that can
   lose data, which today it cannot.
3. **A state transfer from a player.** A watcher joining takes a snapshot from
   one of the players and starts from there. This is the only one that scales
   to a long match, and it is also the one that crosses the "nothing but
   inputs on the wire" line — even though the relay would still not look at
   it. The machinery already exists: `snapshot`/`restore` are hooks every
   rollback game already implements.

Option 3 is the same decision as desync recovery, and they should probably be
taken together or not at all: both are "may a game move opaque state through
the relay?", and answering it once is better than twice.

Not scheduled. Recorded because the limit is real, the workaround — join
early — is fine for the games we have, and the day it is not, this is the
analysis.

### 2026-08-22 — Desync recovery: forensics first, and here is what was built

The open question was what a session should DO after a desync, given that it
currently fires the alarm and carries on with nothing to offer. Three options
were on the table: forensics, auto-rematch, or a state transfer to
resynchronise.

**Forensics was chosen and is done** — see the flight recorder in
`@ccllc/coop/replay`. The reasoning, recorded because the other two will come
back: a desync is supposed to be impossible, so the first thing to want is not
to survive one but to be able to find out what caused it. Papering over a
divergence with an auto-resync would make the alarm quieter without making the
bug rarer, and this codebase has spent most of its short life learning that a
green light over a broken thing is worse than a red one.

**Auto-rematch is deliberately not built.** It is a game decision wearing a
netcode costume: whether a desynced run should restart, and whether the score
carries, is the sort of thing GateRunner and Air Hockey would answer
differently. `on.desync` plus `rematch()` is enough for either to build it in
four lines, and a default here would be one of them being wrong.

**State transfer is the one still open**, and it is the same decision as
letting a spectator join a match in progress — both are "may a game move
opaque state through the relay?". Answering it once is better than twice. The
argument against remains that "nothing but inputs on the wire" is the property
the whole architecture is built on, and the argument for is that `snapshot` /
`restore` already exist in every rollback game, so the machinery is sitting
there. Take it with the spectator question or not at all.

### 2026-08-22 — A platformer construction set, and a genre module for it

Ryan wants the Pinball Construction Set / Shmup Construction Set idea applied
to 2D platform games — both side-scrollers and fixed-screen ones, enough to
rebuild the shape of Donkey Kong or Super Mario Bros. without literally
rebuilding either. A player whose abilities (walk, jump, shoot, climb) are
settings rather than code; enemies that are a sprite, a behaviour from a good
library of them, and optionally a weapon.

Planned properly rather than left as a paragraph, because it is the largest
thing anyone has proposed here: **[PLATFORMER.md](PLATFORMER.md)** has the
architecture, the reuse, the epics and the slices. Unlike the rest of this
file, that document HAS been checked against the code.

The three findings worth carrying even if the project never starts:

- **This genre is bit-deterministic and `shmup` is not.** A platformer is
  `+ - * /` and `Math.sqrt`, all of which the specification pins down exactly.
  So co-op over `@ccllc/coop` is reachable here without first solving the
  trigonometry problem at the top of this file.
- **It is the third sample the pointer gesture machine was waiting for.** The
  2026-08-20 entry deferred that decision until three real consumers existed;
  a tile editor would be the third.
- **Sprites and bullet patterns are in the wrong module.** Both live under
  `shmup/` and neither is about shoot-'em-ups; `@ccllc/studio` already imports
  the sprite types from `@ccllc/arcade/shmup`, which reads wrong today. A
  second genre makes it a real problem rather than a tidiness one.

### 2026-08-24 — A shared renderer for the games, and what measuring first changed about it

Ryan asked for a sprite batcher, after a benchmark run established that the
simulation is nowhere near the frame budget — 0.04 µs per actor per tick, and a
worst-case 24-tick rollback with 256 actors costs 1.6% of a frame — while the
library itself contains exactly one `drawImage` call. Drawing is where the time
goes, and drawing is the one thing every game here still writes from scratch.

He also asked whether `spritejs` should be used instead of rolling our own.
Short answer, recorded so the question does not have to be asked twice: no. It
was last published 2022-12-13, `spritejs.org` is now a parked domain for sale,
and the browser build is 403 KB minified. The disqualifying part is not the age
or the size, though — it is that spritejs is a **retained scene graph**, whose
own pitch is manipulating sprites "as you do with the DOM elements". That is a
second mutable copy of the world, which under rollback would have to be
reconciled with a simulation that just rewound eight ticks. This repository's
whole stance is that presentation is derived from simulation state and is
disposable; a scene graph inverts it.

**What the measurements actually said**, taken in a real browser against a
realistic 20×14×3-layer viewport (840 tiles) and against sprite counts:

| | cost | share of a 16.6 ms frame |
|---|---|---|
| tiles: `fillStyle` + `fillRect` each (what PCS does now) | 0.24 ms | 1.4% |
| tiles: `fillRect` with one `fillStyle` | 0.20 ms | 1.2% |
| tiles: a 4-segment path each (slopes, girders) | **3.35 ms** | **20%** |
| tiles: `drawImage` from an atlas each | 1.09 ms | 6.5% |
| tiles: blit 3 pre-rendered layers | **0.011 ms** | 0.07% |

And for actors, canvas2d `drawImage` against a one-draw-call WebGL2 batch:

| sprites | canvas2d | WebGL | canvas share of frame |
|---|---|---|---|
| 200 | 0.16 ms | 0.015 ms | 1% |
| 1,000 | 0.79 ms | 0.062 ms | 4.8% |
| 4,000 | 5.26 ms | 0.18 ms | 32% |
| 16,000 | 20.1 ms | 2.2 ms | 121% |

Three conclusions, and the first two invert the original request:

1. **Do not sprite-batch the tiles.** `drawImage` per tile is 4.6× *slower* than
   the `fillRect` the platformer already does. Atlasing tiles would be a
   regression.
2. **The tile hotspot is paths, and the fix is a cached layer, not a batcher.**
   Path tiles cost 3.35 ms; blitting three pre-rendered layer canvases costs
   0.011 ms. That is ~300× for something closer to fifty lines than to a
   renderer. It is also the only item here that helps the platformer today.
   The constraint to design around: `drawTile` already receives `state.elapsed`,
   so some tiles animate and cannot go in the static cache — the cache holds the
   still ones and the animated few draw over it.
3. **A sprite batcher is a shmup feature, not a platformer one.** It buys under
   1 ms below ~1,000 sprites and becomes decisive between 2,000 and 4,000, which
   is bullet-hell territory and nowhere near a run-and-jump level. Worth
   building for Starline; not worth blocking anything else on.

If it is built: immediate-mode, never retained. `begin()` / `draw()` × N into a
preallocated `Float32Array` / `flush()`, one `bufferData` and one `drawArrays`
per texture. No scene graph, no per-sprite objects, no diffing — the frame is
rebuilt from simulation state every time, which is exactly what makes it safe
under rollback. WebGL is plain JS API calls and shaders are template strings,
so this needs no bundler and can live in `@ccllc/arcade` without touching the
no-build-step constraint. It wants a canvas2d fallback path for the same reason
`createSfxRenderer` has one.

**Both kinds of sprite, and how they stop being two problems** (Ryan, same day:
"I want to be able to handle both procedural sprites and raster"). This is the
requirement that decides the architecture, and it is not a compromise — the two
games need different halves of it. The platformer draws no raster at all today:
`drawTile` is `fillRect` and paths, and its own comment says "the shape is the
identity; sprites come later". Starline already has both a `RasterSpriteAsset`
and a `VectorSpriteAsset`.

The unification is to **bake, not to branch**: a procedural sprite is a recipe,
so run it once into a scratch canvas, upload that into the atlas, and from then
on it is an ordinary textured quad. Raster assets upload directly. One shader,
one vertex format, one draw path, and the batcher never learns what a path is.

Measured, because the whole design rests on the bake being cheap: drawing a
representative shape (a filled triangle plus a stroked arc, 32×32) costs
0.0017 ms, `texSubImage2D` of it costs 0.0011 ms, and a full cache miss —
bake *and* upload — costs **0.0159 ms**. That is about **1,000 cache misses in
a single frame budget**, so even a level transition that bakes every shape it
has never seen is one frame's work, and steady state is zero. The cache key is
(recipe, size, params); it includes the rasterization scale, which is what makes
Pinball's zoom re-bake rather than blur. Baking at discrete scales is the
refinement if a continuous zoom ever makes that hitch visible.

The alternative — true vector in WebGL, tessellating paths into triangles — buys
resolution independence, costs a tessellator, and is worth *less* here than it
sounds: these are Atari-to-NES-era games where snapping to the pixel grid is the
intended look, not a limitation to engineer around.

Nothing here is scheduled. Raised 2026-08-24; the measurements are in the
session journal and in the audit artifact.

### 2026-08-25 — Slopes at arbitrary angles, which is no longer a non-goal

Ryan asked for them and asked that the non-goal be removed rather than
annotated, which it has been: `PLATFORMER.md` §10 listed "slopes at arbitrary
angles" among the things deliberately out of version one, and that clause is
gone.

Unusually for this file, some of this **was** checked when it was written,
because the answer turned out to change the size of the job:

**The data model already holds arbitrary angles.** A slope tile is
`{left, right}` — the surface height at each edge in pixels — and
`tileSurfaceAt` interpolates linearly between them. `{left: 32, right: 20}` is
already a legal tile and already a 20.6° slope. The six presets in the default
tileset are 45° and half-slopes because those are the ones a palette shipped,
not because the engine cannot express the rest.

**So the job is in three other places:**

1. **The palette and the editor.** Nothing offers an author anything but the
   six. This is where most of the work is, and it is authoring UI, not physics.
2. **Steeper than 45°.** `tryStepUp` climbs exactly one pixel per pixel of
   horizontal travel, with the comment "which is exactly what a 45° slope is,
   one pixel at a time". Anything shallower already works. Anything *steeper*
   rises more than a pixel per pixel and reads as a wall — a multi-pixel
   step-up bounded by the feel's `climb` is the change, and it needs a
   deliberate answer to what a 60° slope should do to a running actor.
3. **Drawing them.** The renderer measurement of 2026-08-24 put path tiles —
   "tiles: a 4-segment path each (slopes, girders)" — at 3.35 ms a frame, 20%
   of the budget and the worst line in that table. The cached layer built the
   same day is what makes an arbitrary-angle tileset affordable at all, and it
   is already in.

The half-slope girder tiles are the existing proof that non-45° surfaces walk
correctly, which is the part that would otherwise have been the risk.

### 2026-08-27 — A production co-op relay for the npm world

Ryan wants a non-.NET server option for co-op: something a JavaScript or
TypeScript game can install from npm and host without bringing an ASP.NET
application along. The useful promise is not merely "there is a Node server";
it is that a game choosing its server stack does not choose a different co-op
protocol or a second set of behaviours.

The likely shape is a production package such as `@ccllc/coop-relay`, exposing
the same small ownership boundary as the C# package: give it an accepted
WebSocket and it owns the lobby handshake, pairing, resume, spectating and
opaque-frame forwarding until that socket closes. The WebSocket adapter should
be narrow enough to sit behind an ordinary npm server stack rather than making
Express, Fastify or any particular host part of the package's public contract.

The conformance suite in `@ccllc/coop-testkit` is what makes a second
implementation responsible rather than hopeful. Both relays must pass the same
scenarios, carry the same protocol number, ship on the repository's one version
and remain deliberately ignorant of game state. `check-protocol.mjs` would need
to include the npm relay, and a real-socket test should exercise its built
artifact the way `tests/relay.test.mjs` exercises the NuGet one. The fake relay
stays a test tool; a production Node relay should not quietly turn that fake
into something applications deploy.

Nothing here chooses the WebSocket library or the hosting adapters yet. Those
are implementation decisions to make after trying the smallest integration in
one real npm-hosted game.

**Planned 2026-09-10 in [COOP-RELAY.md](COOP-RELAY.md), and the two deferred
questions are answered there.** The WebSocket library is none: a hand-rolled
RFC 6455 subset over the http upgrade event, priced by a running spike at 122
non-blank lines rather than by argument. The hosting adapter is one command
serving the game's files and the socket on one origin, because `coopUrl`
resolves the socket from the page's own directory and cannot be pointed
anywhere else. The plan also goes further than this entry asked: rather than a
second implementation held to the same suite, there is **one core and two
shells**, so the testkit's fake stops being a third copy of the protocol — and
the seven places the existing two implementations already disagree, which the
conformance suite walks past, are listed and closed. Four questions in its §7
are Ryan's, and the first decides whether the npx promise is deliverable at
all while the `@ccllc` scope routes wholesale to a feed that needs a token.

### 2026-08-27 — Playable demos for twin-stick and the other control and attack modes

The control matrix that produced `move` and `aim` should be something a person
can play, not only a table in `future.md` and a set of unit tests. The existing
root `twin-stick-demo.html` is a useful development proof; the product idea is
a polished site demo that makes the supported combinations discoverable.

A control lab could offer named presets rather than raw switches: Geometry
Wars (independent free sticks), Contra (aim follows eight-way movement), Abuse
(keyboard movement plus pointer aim), Time Soldiers (independent eight-way
aim), Forgotten Worlds (aim places the satellite), and four-way cabinet
controls. Each preset should show the live `move` and `aim` vectors, the chosen
source and resolution, and the attack direction, so a surprising result can be
understood rather than merely felt.

It should drive the real `createInput`, `core/stick` and genre simulation paths,
as the current development demo does, rather than a look-alike control widget.
Keyboard, pointer and gamepad instructions need to change with the preset, and
the page should still be useful when no gamepad is connected. If the same
control contract behaves differently in `runnjump` and `shmup`, expose both as
scenes over one input panel rather than maintaining two unrelated demos.

The goal is partly documentation and partly integration coverage: a unit test
can prove that an aim vector has unit length, but a playable demo is what finds
that releasing Contra's d-pad leaves the gun feeling wrong.

### 2026-08-27 — Favorites in level-editor part and component palettes

Ryan wants authors to be able to favorite parts and components and have them
collected in a dedicated **Favorites** tab for quick access. The item should
remain in its ordinary category as well; Favorites is another view over the
same definition, not a copy that can drift or a move that makes the original
palette incomplete.

The interaction is a small star on every palette entry, available both in its
normal tab and in Favorites. Favoriting or unfavoriting should update the tab
immediately, preserve the palette's existing ordering unless authors later ask
to arrange it, and leave an empty tab with a useful invitation rather than an
empty grid. The same entry renderer and placement command must serve both
locations so selecting a favorite behaves exactly like selecting the original.

Favorites are an author's personal workspace preference, not part of a level
document. Store stable `{kind, id}` references separately from the level so a
shared level does not carry one person's shortcuts, and ignore or prune a
favorite whose definition no longer exists. Components from different
libraries need the kind as well as the id so identical ids cannot collide.

Whether the persistence helper belongs in `@ccllc/arcade/editor` should be
decided from the first two consumers. The headless package may own the small
ordered set if several construction sets need it; tab chrome, stars and storage
keys remain the host editor's responsibility. That keeps the shared layer at
the behaviour both editors actually share instead of turning it into a palette
UI framework.

### 2026-08-29 — A cannon genre pack: the genre layer the physics module is missing

Ryan asked which genre packs should come next and endorsed this as the first
of two. `@ccllc/arcade/physics` shipped in 2.0.4 as a *foundation* capability
whose own header calls it the cannon-and-crates genre — but it has `shapes`
and `world` where `shmup` and `runnjump` each have a contract, a document, a
world, and a replay. The delta is exactly a genre pack: level documents
(block arrangements, materials with break thresholds — begin-contact events
already report the hit's impulse, so "wood breaks above X" is reading a
number the engine already emits), shots and scoring and win conditions, and
a `genre.cannon` GameMaker feature whose demo is the packaged game rather
than the raw engine. The existing `arcade.physics` demo already sprouted a
proto level editor ("the whole 'level editor' in one array"), and Ryan's
generated test project was named "Upset Fowl", which is the appetite in one
word. Determinism is already proven (2,000-step bit-identical replay test),
and turn-taking artillery is about the cheapest real co-op/versus story the
relay could carry. Points at a third construction set later.

Planned properly rather than left as this paragraph: **[CANNON.md](CANNON.md)**
has the architecture, the reuse, and the slices, checked against the code the
way PLATFORMER.md was.

### 2026-08-29 — A maze genre pack: the co-op flagship, and the first consumer of four-way

The second of the two, same conversation. A grid genre — the Bomberman shape,
with the chase-maze variant nearby — is the most deterministic genre that
exists: integer grid, no trigonometry, four directions and one button. That
makes it the best showcase of `@ccllc/coop` as a *game* rather than a lab,
and two-player maze-bombing is the canonical couch arcade game of the era
this repository builds for. It is also the first real consumer of
`core/stick`'s `"four"` resolution — shipped 2026-08-25 with tests and the
roll-the-gate rule, and consumed by nothing — and this repository's own
lesson, learned at least twice, is that a module proves itself by adoption.
New machinery is small and bounded: lane movement with cornering assist,
bombs with chain blasts, deterministic chaser behaviours (no RNG in v1 at
all). A maze editor is a natural, small construction set later.

Planned in **[MAZE.md](MAZE.md)**, checked against the code the same way.

### 2026-08-30 — Verifiable high scores: a replay attached to the claim

The half of the scoreboard deliberately not built (the board itself is in
DONE below). `net/input-log`'s header has said since it was written that
deterministic replays make "leaderboards … that reproduce": attach a
recording to a submitted score and the claim can be re-simulated rather
than believed — a thing almost no hobby game can offer, and this
repository gets nearly for free. What it wants before building: size caps
(a recording of a long run beside a 10-row table), which game and level
identity travels with the proof, who re-simulates and when, and a
consumer that actually asks. The scoreboard's `submit` deliberately
carries no extra payload today so this can be designed once, properly.

### 2026-08-30 — A music creator: a chip sequencer whose instruments are sfx documents

Ryan: a sequencer that can save and edit MIDI files and has built-in
tones. This is the "music tracker" PLATFORMER.md §10 deliberately parked,
now voiced — and one design decision would make it far more than a
bolt-on: **the built-in tones should BE `SfxDefinition`s played at
pitch**. The sfx synth already renders square (four duty cycles), stepped
triangle, and LFSR noise deterministically to a buffer — the NES voice
set — so an instrument is a sound-designer document, editable in the
designer both games already ship, and a song renders bit-identically in
node the way a sound does. One synth, two products, no drift.

The native format should be a JSON song through `core/document` —
patterns, channels, notes referencing instrument documents — because
that is what gets versioning, refusals, share links, and migration.
**MIDI lives at the edge as import/export converters**, the way
`sfxToWav` treats WAV: interchange, not identity. Playback: render to a
buffer and hand it to `platform/music` as a track, so games consume a
song exactly the way they consume a recorded file today. The UI is a
tracker/piano-roll in `@ccllc/studio` beside the other designers.

### 2026-08-30 — A sound editor for imported samples

Ryan: import wav/aiff/etc. Today `sfx` designs sounds from parameters and
only *exports* audio; samples are the other direction — assets, not
recipes. The browser's `decodeAudioData` imports anything it can play
(wav, aiff, mp3, ogg, flac), which beats writing per-format parsers; the
editor is then trim, gain, fades, loop points, resample, and the era
grit the synth already knows (bit depth, sample-rate crush) applied to a
`Float32Array`, with WAV export through the writer `sfxToWav` already
contains. The design crux to settle first: **samples outgrow
localStorage**, and `core/library`'s storage contract is synchronous
Storage while IndexedDB — the right home for buffers — is async. Either
the library grows an async adapter seam or samples live as files the
user imports and exports, with only metadata on the shelf. Decide that
once, because the music creator's instruments-from-samples wish will hit
the same wall. **Settled for the shelf on 2026-09-05:** `createIndexedDbStorage`
keeps `core/library`'s contract synchronous over a Map and carries the writes
to IndexedDB in order, so a shelf that outgrows localStorage moves without any
consumer changing. Samples as files stay the answer below.

**The options, surveyed 2026-08-30, and Ryan's lean recorded:** larger
files stay on the user's side for now. Concretely that means the repo's
existing idiom scales up — assets are files the user imports (picker or
drag-drop, `decodeAudioData`/canvas doing the parsing) and exports (the
self-naming download `core/document` already does), while shelves keep
only metadata and session object-URLs in localStorage. No quota fights,
no eviction surprises, works in every browser. The upgrade paths when
in-browser durability is wanted later: IndexedDB behind an async
`defineAssetStore` seam (hundreds of MB, stores buffers natively, plus
`navigator.storage.persist()` asked for honestly), OPFS when partial
reads of big audio start to matter, and File System Access persistent
handles on Chromium so a project can reconnect to a real asset folder
without re-importing. The warning that goes with any in-browser tier:
Safari evicts script-writable storage after seven days of non-use, so a
board or a shelf that must not vanish needs `persist()` granted or the
user-side-file tier anyway.

### 2026-08-31 — The raster editor grows up: full-resolution images, and import

Ryan, expanding the entry below: he likes the pixel-art grid and wants to
keep it, **and** wants to make full-resolution images, **and** wants png,
jpg and gif import. The import half is the older entry; this is the part
that reaches further, because it is the first thing asked of this
repository that the sprite format cannot hold.

**Why it is not just a bigger number.** A `RasterSpriteAsset` is
`pixels: string[]` — one CSS colour string per cell, `""` for transparent —
capped at 128x128 by `normalizeAssets`. That cap is not timidity: 128x128
is already 16,384 strings, a hundred-asset library is 1.6 million of them,
and 1024x1024 would be a million strings per sprite and a seven-megabyte
document. A grid of named colours is the right structure for pixel art and
the wrong one for a photograph, and the difference is a data structure
rather than a size.

So the decisions that shape it:

1. **Where a full-resolution image lives in the asset model.** A third
   `kind: "image"` beside `raster` and `vector`, leaving the pixel grid
   exactly as it is; or a second storage mode inside `raster`; or replacing
   `pixels` with a bitmap everywhere and putting the grid UI on top.
2. **Where the bytes live.** Base64 inside the document is one transport
   and share links keep working, but a 1024-square photo is megabytes and
   the 512 KB cap in `defineSpriteFormat` was sized for colour strings. The
   alternative is a reference plus a blob store — which is **the same
   big-binary question the asset-registry entry says to answer once for
   sprites and samples together**.
3. **How much of a paint program.** Brush, eraser, fill, eyedropper, crop
   and scale is a complete tool; layers, selection and transforms are their
   own epic.
4. **What a GIF becomes.** An animated GIF decoding into an `AnimationSet`
   is the payoff the entry below already called the best per unit of
   effort. The decoder is the question: hand-written LZW, or the browser's
   `ImageDecoder`. Only one of those can be tested under `node --test`,
   which is how everything else here is proved.

One implementation note that is not a decision but will bite: the editor
holds its draft in `structuredClone` and snapshots the whole thing into
undo history on every stroke. That is free for a grid of strings and ruinous
for a megabyte of base64, so full-resolution editing needs its in-editor
state to be a typed array with a bounded history, and base64 only at the
moment of save.

**Decided and built, 2026-08-31 (Ryan), all four:** a third `image` kind
beside `raster` and `vector`; the bytes as base64 inside the document, with
the blob store deferred to the asset registry; the same tool set at full
resolution plus crop, scale and zoom, with layers left as their own epic;
and a hand-written LZW decoder, because it is the only one of the two that
can be tested. The finding worth keeping is that **`maxBytes` was already
the right cap**: it gates share links and not files, so a full-resolution
image saves and opens at any size and merely cannot become a URL. The
animated-GIF-to-`AnimationSet` payoff shipped in the same slice as
`pictureToAnimation`.

### 2026-08-30 — Raster sprite import: png, jpg, and animated gif

Ryan: a raster sprite generator that imports png/gif/jpg. The pieces are
close: `RasterSpriteAsset` exists, `RasterEditor` edits small grids, and
Pinball's own backlog ("Little Paint") has wanted image import all along
— which makes this the second consumer the de-reacting entry said to
wait for. Import is a canvas draw, downsample to the sprite grid, and
palette quantization so a photograph becomes something that belongs
beside the era's art rather than a smeared thumbnail. The idea with the
best payoff-to-effort ratio: **an animated GIF decodes into an
`AnimationSet`** — frames to clips — since the animation document
already exists and every game that has ever drawn a walk cycle wants
exactly that.

### 2026-08-30 — An asset registry, so every editor sees the project's assets

Ryan: some sort of registry of sounds, music, and sprites/artwork so the
sprite editor, sound editor, and friends automatically present the right
assets for editing. The shaping that keeps it from becoming a framework:
**not a new storage system — a per-project shelf of typed libraries**
over what exists (`core/library` per asset kind, `defineSpriteLibraryFormat`
already being one), entries addressed as `{kind, id}` exactly the way the
favorites entry (2026-08-27) already references palette items, plus one
shared picker component in `@ccllc/studio` that any editor embeds to
list, choose, and open assets of a kind. The runnjump Game document
already proves the pattern at document scale — definitions with stable
ids, references instead of copies.

Two rules from the house book apply. Build it when two editors actually
consume it — the music creator and the sample editor above would be
exactly those two — and decide the big-binary storage question (the
sample entry's crux) once for both. Cross-app sharing stays what it is
today, share links and files; the registry is within a project, where
"automatically has access" is a promise that can actually be kept.

### 2026-08-30 — A game flow editor: levels, order, beginning, end

Ryan: an editor for the shape of a whole game — which levels exist, what
order they run in, how the game begins and how it ends. The pieces
already speak this language in data: the runnjump Game document holds
"the ordered list of levels" with win/lose conditions and chaining
through `createCampaign`, `normalizeAttract` describes an attract mode,
and `platform/music` assigns a track per level — but every bit of it is
edited as raw structure, not as a flow. The editor is the surface where
that structure becomes visible: a list (or graph, if branching ever
earns its way in) of levels with drag-to-reorder, a title/attract slot at
the front, an ending slot at the back, per-level music from the registry
above, and transition rules (cleared goes here, out of lives goes there).

Two shaping notes. First, this is an authoring surface over documents
that already exist — for runnjump it should edit the Game document
as-is, not invent a parallel flow format; the cannon and maze packs,
whose documents are single levels today, would gain the small
campaign/chain wrapper their plans both deferred ("a campaign wrapper —
`runnjump/campaign.js` is the model when a consumer asks"; this is the
consumer asking). Second, the two-consumer rule: build the shared flow
vocabulary only as far as two genres actually agree — begin, ordered
middle, end, and what advances — and leave everything else per-genre.

### 2026-08-30 — A top-down action genre: Zelda-shaped, Diablo-shaped, and horde

Ryan: a new genre — Zelda-style action RPG, along with a Diablo-style
dungeon crawler (spells and distance attacks), and horde "?". Read
against the shelf, the three are one skeleton wearing three outfits:
top-down free movement (8-way through `core/stick`, which also gives the
horde its twin-stick for free), melee and ranged attacks, health and
damage, behaviour-driven enemies, pickups, rooms and cameras — all of
which `runnjump` already proves in side view (pixel-stepped actors and
solids minus gravity, `roomFlip` and `followXY` cameras, the reaction
table, health models) and `patterns` already covers for every spell and
distance attack. What is genuinely new: melee arcs with knockback and
invulnerability windows, top-down room/dungeon structure, progression
systems (hearts-and-items, or stats-XP-loot, or in-run upgrades), and —
for the first time in this repository — a genre that WANTS dice.

**The decisions that shape it, recorded so they get made deliberately
rather than inherited** (recommendations in parentheses):

1. **One pack or three.** (One module, three proof games — the
   PLATFORMER "done is two levels" rule, widened: a Zelda-shaped
   dungeon, a Diablo-shaped crawl, a horde arena define done; flavour
   lives in data and per-flavour subsystems, not three engines.)
2. **The dice.** Loot, crits, waves and procgen make this the first
   genre that cannot go RNG-free the way the maze did. (Commit to
   seeded RNG living inside the snapshot — the `coop/determinism`
   pattern — so co-op and replays survive; a procgen dungeon then
   becomes a shareable seed, which is a feature, not a cost.)
3. **Co-op in v1.** (Yes, the platformer's answer: per-seat input
   arrays from the first slice; fog-of-war stays a rendering decision,
   exactly as AGENTS.md's stop-and-ask already frames it.)
4. **The melee primitive.** Patterns answer every projectile; a sword
   is an arc hitbox with knockback and i-frames. (A small new combat
   primitive in the genre module, not a patterns extension.)
5. **Movement input.** Stick-relative 8-way is the house answer;
   Diablo's click-to-walk implies pathfinding. (No pathfinding in v1 —
   pointer sets aim, stick walks; the Abuse row, not the Diablo row.)
6. **Progression depth.** Hearts-and-items (Zelda), in-run upgrades
   (horde), or full stats-XP-gear-inventory (Diablo). (Ship the first
   two in v1; a character sheet and loot affixes are their own epic and
   the thing most likely to swallow the project.)
7. **Entity scale.** A horde at thousands of sprites is the consumer
   the deferred sprite batcher (2026-08-24) was measured for. (Cap the
   horde in v1 at what canvas2d proved it can draw, ~1,000; let the
   batcher be its own slice with the horde as its proof.)
8. **World structure.** Screens-and-doors (roomFlip, keys, switches —
   the Zelda shape) versus continuous fields (followXY — the crawl and
   the horde). (Both camera modes exist; the dungeon document — rooms,
   connections, locks — is the real new format to design.)

**Decided, 2026-08-30 (Ryan), all eight, same day:** one module with
three proof games; seeded RNG inside the snapshot, so procgen is a
shareable seed; co-op in v1 with per-seat inputs from the first slice;
melee as a new combat primitive in the genre module; stick-relative
movement with pointer-as-aim and **no pathfinding**; progression ships
as hearts-and-items plus in-run upgrades, with the Diablo character
sheet and loot affixes as a deliberate later epic; v1 hordes capped at
what canvas2d proved (~1,000) with the sprite batcher as its own slice
later; and the world does **both** — free-roaming fields under
`followXY` and the Zelda screens-and-doors model under `roomFlip`, which
makes the dungeon document (rooms, connections, locks, and open fields
in one format) the heart of the design.

Names are Ryan's, as always. Planned the same day in
**[TOPDOWN.md](TOPDOWN.md)** — checked against the code, starting from
those answers — where the finding that resolves the two world models is
recorded: **a room is a rectangle over the tile grid, not a different
structure**, so screens-and-doors and free-roaming are one format with a
different room list and a different camera mode, and both camera modes
already exist.

### 2026-08-30 — An explosion designer, generating both pixel art and vector

Ryan wants explosions designed rather than hand-drawn, "hopefully both
generated pixel-art and also vector/css". Two things make this the
best-positioned idea in the file.

**It is the sfx designer's exact shape, one medium over.** That module is
a document plus pure arithmetic — params in, `Float32Array` out — with a
React designer over it, a demo page, and a `core/document` format. Swap
samples for frames and the whole architecture transfers: an explosion
document (shells, sparks, smoke, shockwave, debris; counts, speeds,
gravity, drag, lifetimes, easing, a palette ramp) rendered by a pure
function into either frames or draw calls. Seeded, so a preview matches
what the game shows and a cache key means something — this is
presentation, where `Math.random` is *permitted* by the house rule, but a
designer wants reproducibility even where the simulation would not care.

**Both outputs fall out of one decision the repository already made.**
The 2026-08-24 renderer entry settled it: *bake, not branch* — a
procedural sprite is a recipe, run once into a scratch canvas and blitted
thereafter, measured at 0.0159 ms for a full cache miss. So the same
document draws live as vector (canvas paths, the "vector" half) or bakes
into a pixel-art sheet through `render`'s sprite cache (the "pixel"
half), and CSS/SVG export is a third emitter over the same frame data
rather than a third design. Pixel-art fidelity wants two extra knobs the
vector path ignores: a palette ramp with a fixed count, and snapping to a
chosen pixel grid.

**Its consumers already exist**, which is unusual here — the rule is
normally to wait for the second. `cannon` queues `detonated`, `maze`
queues `exploded` with the blast's cells, `topdown` queues deaths and
shot impacts, and `shmup` has wanted burst art since it shipped. Four
games currently draw a circle and hope.

**Done, 2026-08-30**, the same day it was raised. `@ccllc/arcade/burst`:
a layered document (spark, smoke, shard, ring, flash), five presets, and
`burstFrameAt` reducing one to a frame of plain shapes. Three emitters
over that one frame — `drawBurst` smooth, `drawBurst` with a `pixelGrid`
and palette, and `burstToSvg` — plus `bakeBurstSheet`, which takes a
canvas factory rather than the DOM so the bake is testable in node.

Two things the design settled that the entry above had not. Particles
hash from `(seed, layer, index)` rather than stepping a generator in
order, so raising a count from 8 to 40 leaves the first eight exactly
where they were; the obvious implementation reshuffles the whole burst
under an author's hand every time they touch a slider, which is the
difference between a designer and a slot machine. And the spacing within
a layer walks by the golden ratio rather than `index / count`, because
dividing by the count makes every angle a function of how many there are —
same bug, one layer up.

The pixel path is genuinely a different look and not a claim: reading the
demo's two canvases back, the same frame is **1,193 distinct colours over
4,016 lit pixels** smooth against **61 over 4,824** pixelled. Still open:
the `@ccllc/studio` React panel beside `SfxStudio`, and wiring the four
consumers above — the module ships before its first caller, which is the
exception this entry argued for.

### 2026-08-30 — Many more NPC movements and behaviours

Ryan wants a lot more choice in how NPCs move and behave. The shelf now
holds **four** behaviour vocabularies — `runnjump`'s twenty-six,
`topdown`'s nine, `maze`'s three fixed rules, `shmup`'s movement
patterns — which is enough to see what is and is not shared, so this
entry records both the catalogue to build and the promotion question the
repository keeps asking.

**What is genuinely shared is the mechanism, not the behaviours.**
Register, resolve by string, fall back to a stand-still, run as a pure
function of `(actor, context, dt)` — that skeleton is now written twice,
about twenty lines each. The behaviours themselves resist promotion for
the same reason the gesture machine did (2026-08-22, revisited and still
no): `patrolLedge` means nothing top-down, a shmup's sine path is
authored in level space, a maze walker turns on a grid. So the candidate
for `core/behaviors` is the registry plus the five that genuinely recur —
`still`, `patrol`, `chase`, `flee`, `wander` — and nothing else. Worth
doing when a third genre wants a registry, not before.

**The catalogue Ryan is actually asking for**, in the three groups they
fall into:

- **Steering** — `seek` · `arrive` (decelerating, which is what stops the
  jitter at the target) · `pursue` and `evade` (lead the target's
  velocity rather than its position) · `wander` · `orbit` · `strafe` ·
  `kite` (hold a range while shooting) · `followPath` (waypoints, loop or
  ping-pong) · `followLeader` · `avoid` (steer around a solid) ·
  `flock` (separation, alignment, cohesion — the one with the best
  variety-per-line ratio, pure arithmetic, and exactly what a horde of a
  thousand wants).
- **Posture and schedule** — `guardPost` (return when the player leaves)
  · `sleep` until disturbed · `ambush` from cover · `patrolRoute` on a
  timetable · `fleeWhenHurt` at a health threshold · `callForHelp`
  (waking neighbours, the thing that makes a room feel alive) ·
  `retreatAndHeal` · `formation` (hold a slot relative to a leader) ·
  `phases` for a boss.
- **Interaction** — the reaction table both existing genres already have
  (`when` hurt/died/spotted/lostSight, `do` damage/spawn/becomeKind/…),
  widened rather than replaced.

**Two rules the catalogue must keep.** Anything that rolls dice takes
them from the run's seeded state, never `Math.random` — `topdown`
established that and its guard test enforces it. And every behaviour sets
an *intent* while the world does the moving, so a new behaviour cannot
invent a second way to collide.

### 2026-08-29 — Modern presentation over an original engine

Ryan, after the Abuse TypeScript port proved both halves: bring the reusable
scanline/shader work into GameBase, and make the larger “new graphics over the
original engine” technique available to other emulators and remakes. The
important boundary is the same one co-op already enforces: the original engine
continues to own simulation, collision, placement, and timing; a disposable
presentation layer may replace every pixel without feeding anything back.

The Abuse audit found two related modules, not one large renderer.

**First, a final pixel-art presenter in `arcade/render`.** It accepts an
ordinary canvas/image source or an RGBA buffer and presents it through WebGL2,
with a Canvas2D nearest-neighbour fallback. Its small supported effect set is
the one that survived use in Abuse: raw pixels, source-row scanlines,
device-row bands, an LCD pixel grid, integer/fit zoom, letterboxing, and pixel
aspect ratio. Effects are measured in either logical source pixels or device
pixels explicitly; mixing those spaces is the bug the API should make hard.
It consumes `createDisplay`'s resize, viewport, and pointer-mapping contract
rather than growing a second one; if integer-only scale needs a new display
policy, add it there once and keep the presenter about pixels.
The elaborate gamma/halation/curvature CRT shader that Abuse later removed per
visual feedback may remain an optional preset or example, but it is not the
default and should not decide the base contract. The presenter's source is
true-colour, so it works for every current GameBase canvas game; Abuse's R8
palette lookup and light-table shader become an indexed-source adapter rather
than infecting the generic pass.

**Second, a renderer-neutral replacement-art contract.** A replacement is
looked up by stable source identity — namespace/archive + entry + frame/variant
+ render slot — never by Abuse's current bare tile number. It declares logical
size separately from physical bitmap size, anchor/pivot, filtering, optional
flip/rotation derived from a master, coverage/alpha semantics, and the named
render pass it occupies. The resolver validates a versioned manifest, returns
either a ready replacement or the caller's original draw unchanged, and owns
resource lifetime. It does not know WebGL, collision, maps, or actors.

The engine adapter emits an immediate draw stream each frame from authoritative
engine state: original background, replacement-capable slots, actors, above-
actor slots, and overlay are named passes rather than a retained scene graph.
A compositor resolves replacements and batches quads by atlas/page; the
existing `createSpriteCache` is already the right upstream shape because both
procedural and raster art have become pixels by that point. An old indexed
engine may also attach its original pixels as a lighting or coverage reference,
as Abuse does, but that is optional adapter data, not a requirement every game
inherits. Missing packs, invalid assets, WebGL loss, or a failed decode always
leave the complete original rendering visible.

Slices, in order:

**Slice 1 implemented 2026-08-30.** `createPixelPresenter` now ships from
`arcade/render` with the four filters below, integer/fit display scaling,
pixel-aspect-aware pointer mapping, WebGL loss/restoration, resource teardown,
and the complete Canvas2D fallback. It also accepts an arbitrary-resolution
overlay drawn smoothly after the base filter: enough for a modern HUD or a
whole replacement layer without forcing high-resolution art through the retro
effect. That deliberately does **not** close the broader replacement-art item;
stable asset identity, named passes, fallback resolution and batching remain
slices 3–5 rather than being hidden inside the presenter.

**The optional CRT preset followed on 2026-09-04** as the `crt` filter: the
tube shader from Abuse's first presenter commit, on the true-colour source,
scaled by one `crtAmount` knob with `crtGlow` and `crtNoise` inside it. Opt-in,
never the default, one uniform branch in the existing program rather than a
second one, and a still rows-and-vignette approximation on Canvas2D.

1. Extract the true-colour pixel presenter and the four modest filters, with
   source/device-coordinate tests, resize/aspect tests, a resource `destroy`,
   context-loss behavior, and a browser visual demo. This is useful without an
   emulator and is small enough to ship independently.
2. Add an optional indexed-frame adapter: R8 indices + palette LUT, cheap
   palette swaps/fades, and dirty indexed overlay uploads. Keep Abuse's
   `white_light` table and 8x4 light-grid rules in Abuse; expose only generic
   extra textures/uniform data if a second indexed engine asks for them.
3. Define and test the replacement manifest/resolver with logical-versus-
   physical dimensions, stable identity, transforms, fallback, duplicate-key
   rejection, and explicit pass ordering. No GPU code in this slice.
4. Add the immediate compositor and atlas batching, then make Abuse consume
   the presenter and resolver as the first real adapter. Its current one
   buffer upload and draw call per visible HD tile is proof code, not the
   scalable implementation.
5. Freeze the broader emulator/remake contract only after a second adapter — a
   tiny reference engine is enough — proves that the identities and render
   slots are not merely SPE archives and Abuse's background/foreground flags
   with generic names.

Do not promote the rest of Abuse by association. GameBase already has stronger
general versions of its fixed-step loop, settings, lifecycle, audio/music, and
sprite/layer caches. The SPE filesystem, Lisp interpreter, 1995 fixed-point
tables, eight-channel WAV eviction, HMI/SF2 path, light-table semantics, and
archive extraction pipeline are either format- or game-specific. The durable
things they contribute here are adapters, test cases, and lessons about
identity, fallback, ordering, and keeping presentation outside simulation.

### 2026-08-30 — Two vehicle genres over one bumpy road: Moon Patrol, and a trials bike

Ryan: two new genres, close to each other and close to the 2D scroller
already here. The first is **Moon Patrol** — bumpy terrain, raster or
vector, "wheels bounce somewhat independently of tank body". The second is
a cross between **ExciteBike and Trials HD** — vector ramps, a
motorcycle, very fast, big crazy jumps, speed control as the thing that
decides whether a level is passed; side-scrolling, real physics.

Read against the shelf they are one skeleton in two outfits, and the
skeleton is one this repository does not have yet. `runnjump` is the 2D
scroller Ryan is pointing at, but it is *tile-based*: an actor is
pixel-stepped against a grid whose slope tiles are `{left, right}` surface
heights. That model is right for a platformer and wrong for both of these,
because neither game's ground is a grid — it is a continuous line the
wheels roll along, and the whole feel is a chassis that pitches while its
wheels follow the ground independently. `physics` has rigid bodies with
contacts, friction and restitution, but no joints, so it cannot hold a
wheel onto a chassis today. So what is new is genuinely new: **terrain as
a line rather than a grid, and a wheeled vehicle with suspension.**

What is *not* new is most of the rest: `core/trig` for every angle (the
determinism rule), `core/stick` for input, `patterns` for Moon Patrol's
shots and the UFO's bombs, `burst` for the explosion, `render` for the
cached ground layer, `net` for replay, and the contract/document/world/
replay shape every genre pack here already wears.

**The decisions that shape it** (recommendations in parentheses):

1. **One module or two.** They share terrain, suspension, the camera, the
   course and the crash; they differ in guns-and-waves versus
   lean-and-faults. (One module, two flavours — the `topdown` answer,
   which shipped three games on one skeleton — exposed as **two**
   GameMaker genre features, because a buyer picks a game, not an engine.)
2. **The physics.** "Real physics" can mean the general solver or a
   purpose-built vehicle. (Purpose-built: a rigid chassis carrying
   spring-damper wheels resolved against the ground line — the raycast-
   vehicle model every driving game uses. It is real dynamics, it stays
   stable at trials speeds where a 60 Hz impulse solver would tunnel and
   jitter, and it is deterministic by construction. `physics` keeps the
   crates; adding joints to it is a separate idea and not a prerequisite.)
3. **The ground.** A heightfield polyline is a function of x: no
   overhangs, no loops. Full polygon terrain buys Trials HD's loops and
   costs a much harder solver. (Polyline in v1, and say so out loud —
   ExciteBike's ramps, Moon Patrol's craters and "big crazy jumps" are all
   expressible; a loop is not.)
4. **Raster or vector.** Ryan offered either for Moon Patrol. (Neither, at
   the simulation layer: the ground is a line the wheels query, and
   whether it draws as chunky pixels or a smooth stroke is presentation —
   the same rule that keeps every genre here headless. Both looks, one
   document.)
5. **Co-op in v1.** (Yes, per-seat inputs from the first slice, as
   `topdown` did. Two bikes racing one course is the cheapest good co-op
   story in the repository, and Moon Patrol's second buggy is free once
   the seats exist.)
6. **What a crash is.** Trials' whole game is the fault: land on your
   head, restart at the checkpoint. Moon Patrol's is a crater or a shell.
   (One rule, two settings: a chassis whose angle or contact violates the
   vehicle's tolerance is a wreck, and the course decides whether that
   costs a life or a checkpoint reset.)
7. **The course document.** Ramps, craters, rocks, mines, checkpoints,
   the finish, waves. (One format both flavours share, sample-driven the
   way `topdownSamples` is, so the site page and the generated demo cannot
   drift from what the package ships.)

**Decided, 2026-08-30 (Ryan), the three that mattered:** one module with
two flavours exposed as two GameMaker features; a purpose-built vehicle
rig rather than the general rigid-body solver; and a heightfield polyline
for the ground, with no overhangs and no loops, said out loud rather than
discovered. The rest followed from those and was decided in the build.

Names are Ryan's, as always. Planned the same day in
**[WHEELS.md](WHEELS.md)** and shipped as `@ccllc/arcade/wheels` — where
the finding worth keeping is that **air control is Newton's third law**:
model the wheel's own inertia and hand its reaction back to the chassis,
and throttle-rotates-you-backwards falls out rather than being written.

### 2026-09-01 — Export a GameBase game as a Unity project, with little or no AI

Ryan: "What if games made with GameBase could be (somewhat) easily exported
as a Unity project, without the use of AI (maybe??) or at least minimal use
of AI?" Thinking out loud, he added the two halves of his own answer:
sprites and sounds are no problem, and TypeScript could ALMOST be converted
to C# with an algorithm. Both instincts were checked against the code the
day the idea was raised, and both hold — with one reframing that changes
what should actually be built.

**Why this repository is unusually well positioned.** Four properties, all
already paid for, that a typical HTML5 codebase never has:

1. **The seam is already cut.** The house rule — does it affect what
   happens, or only what it looks like? — forces every game into a pure,
   fixed-timestep, no-DOM, no-`Math.random`, no-wall-clock simulation with
   presentation quarantined outside. That is exactly the line a port cuts
   along, and here it is enforced by tests rather than hoped for.
2. **Games are mostly documents.** All six genre packs read versioned JSON
   (`arcade-runnjump-game`, `arcade-topdown-world`, `arcade-maze-level`,
   `arcade-cannon-level`, `arcade-wheels-course`, `arcade-shmup-level`),
   and so do sprites, animations, patterns, sfx, bursts, skins, input maps
   (`ActionSpec` tables), touch layouts, and the music level→track map.
   Data crosses engines by parsing, not by intelligence.
3. **A port has a bit-for-bit oracle.** `arcade-input-log` recordings plus
   per-tick fingerprints mean an exported simulation can be *proved*
   equivalent: record a run in the browser, replay it in the C# twin,
   compare fingerprints every tick. Almost no porting pipeline anywhere
   gets a mechanical correctness proof; this one gets it nearly free, and
   the repository already runs this exact discipline cross-language — the
   C# relay and the TS client are held to one conformance suite.
4. **The C# beachhead exists.** The relay is already net10.0. A Unity
   client that reimplements the protocol-2 session against a bit-identical
   C# simulation could join a match against a browser player through the
   relay that exists today — cross-play as a headline feature.

**The reframing: not a per-game converter — a runtime package plus a
writer.** Translating each game is the AI-shaped version of the idea. The
mechanical version is GameMaker's own architecture pointed at a second
target:

- **A Unity runtime package, ported once and maintained** — the portable
  arithmetic layer in C#: the six genre worlds, the behaviour registries,
  `patterns`, `sfx/synth`, `burst`, `core/trig`, `core/stick`,
  `core/document` minus its DOM transport, and a coop client. Each held to
  the replay-fingerprint conformance suite against the JS implementation,
  which is what makes a second implementation responsible rather than
  hopeful (the 2026-08-27 npm-relay argument, verbatim).
- **An exporter that is a GameMaker sibling** — catalog → resolver →
  writer, where the writer emits a Unity project: `Packages/manifest.json`
  referencing the runtime, `ProjectSettings/`, `Assets/` with stable
  generated GUIDs. A Unity project is only files; this tier is pure
  templating and needs no AI at all. Documents travel as JSON the runtime
  loads, and where a mapping is natural they lift into idiomatic assets
  mechanically: RLE tile layers → Tilemaps, raster/image sprites → PNGs
  with importers, `SfxDefinition` → baked `.wav` via the `sfxToWav` that
  already runs under node, bursts → sheets via `bakeBurstSheet`,
  `ActionSpec` → Input System action maps (itself a JSON format).
- **The escape hatch, where minimal AI honestly earns its keep** — a
  hand-written custom simulation (the air-hockey shape). The deterministic
  subset the tests already enforce is precisely the algorithmically
  translatable subset: JS numbers are IEEE-754 doubles and so are C#'s;
  `+ - * /` and `sqrt` are bit-exact in both; `Math.imul`, `>>> `, `| 0`
  map to unchecked integer arithmetic one-for-one. A restricted transpiler
  is feasible with no AI — but for the long tail of hand-written sims and
  all custom presentation code, the cheaper honest answer is the house
  pattern: the exporter writes a PORTING.md procedure and an agent does the
  last mile, **verified by the replay oracle rather than trusted**. AI
  proposes; determinism disposes.

**The rule that keeps it honest: Unity is the platform, never the
simulator.** No PhysX, no `Mathf`, no `float` — the C# twin keeps
GameBase's own doubles, `core/trig`, and op order, or replays, rollback,
and cross-play all die. `physics` ports as the same arithmetic in the same
order, not as a swap to Unity's engine. The known straggler is `shmup`:
not bit-deterministic today (the trig problem) and the one world without
`snapshot()`, so it exports without the bit-for-bit proof until it adopts
`core/trig`.

**The honest price.** Dual maintenance: every simulation-affecting change
to a genre world needs its C# twin updated, forever — the conformance
suite makes drift detectable, which is what makes it survivable, but it
roughly doubles the cost of every world change. That is the real bill,
larger than the exporter itself, and the reason to port worlds only as
games actually need exporting.

**The question that decides the design center, still open:** what is Unity
*for*? If the goal is shipping on desktop, `desktop/*` already wraps games
in Electron for a fraction of this cost. Unity earns its keep for
consoles, native mobile, or handing a game to a Unity developer to
continue — and those pull in different directions: shipping favours
runtime-plus-JSON (simple, provable), handoff favours lifting documents
into idiomatic Unity assets (Tilemaps, prefabs, clips) so the project
reads native. Decide before building.

**The first slice, when wanted, is small:** `maze` — zero randomness, the
most deterministic module here. Port its world to C#, replay one
`arcade-input-log` under both node and `dotnet test`, compare fingerprints
per tick (no Unity needed for the proof), then wrap it in a generated
minimal Unity project with a dumb tile renderer. One slice answers both
live questions — does bit-identity hold across the language line, and how
much Unity scaffolding is actually required.

**The reason arrived the same day, and it redirects the target** (Ryan,
2026-09-01): performance, and size — file and RAM. Neither goal is served
by Unity itself. Its floor for an empty 2D build is tens of megabytes on
disk and a few hundred of RAM before the first sprite draws — an engine
larger than every document this repository has ever produced, hosting a
game whose whole data set is kilobytes. The half of the idea the reason
keeps is exactly the engine-agnostic half: the C# runtime with replay
conformance. The consumer it points at is a **thin native shell** —
MonoGame/FNA, or .NET NativeAOT over SDL/Raylib-class bindings — where a
NES-era 2D game lands around single-to-low-tens of MB on disk and tens of
MB of RAM, numbers Unity cannot reach and Electron cannot approach. The
exporter tier gets *simpler* under this target (a csproj template instead
of Unity's GUID/meta scaffolding), and Unity remains an optional later
target of the same runtime if consoles ever ask.

Two cautions recorded with it. First, the repository's own 2026-08-24
measurements say the simulation is nowhere near the frame budget
(0.04 µs per actor per tick) and drawing was the whole cost — with the
cached tile layer and the planned WebGL sprite batcher as the in-browser
fixes — so if a specific game underperforms in the browser today, profile
before porting; a native port is not the cheap performance fix, finishing
the batcher is. Second, the size pain is specifically the *desktop wrap*:
the browser games themselves are no-build ES modules and weigh nothing,
and it is Electron that costs hundreds of megabytes. Tauri/WebView2 fixes
the disk number without fixing RAM (the webview is still Chromium); the
native C# path is the only one that fixes both.

### 2026-09-01 — Rock-solid framerate: the smoothness gap is interpolation, not horsepower

Ryan, in the same conversation, sharpening the entry above's reason:
"I just feel like I never get the rock-solid framerate I see with Unity
games." Checked against the code the same day, and the finding is better
than the feeling suggests: the largest cause is one missing presentation
feature, not the browser.

**The gap, named.** `createLoop` already computes the interpolation
factor — `render` receives `(dt, alpha, context)` with
`alpha = accumulator / fixedStep` (`core/loop.js:111`) — and **no consumer
in this repository uses it**: every demo recipe and the air-hockey sample
draw the current simulation state directly. A 60 Hz-stepped game drawn
that way updates motion sixty times a second regardless of the display.
On the 120/144/165 Hz monitors that are normal now, a Unity game renders
true per-frame motion at display rate while ours holds each pose for two
frames, then three, then two — and that 2-3-2-3 cadence reads as judder,
not slowness. Even on a 60 Hz panel the accumulator beats against
requestAnimationFrame, so occasional frames simulate zero steps or two —
micro-judder that interpolation also removes.

**The fix is house-rule-shaped.** Interpolated presentation: keep last
tick's poses for the moving things, lerp toward the current pose by
`alpha` at draw time. Pure presentation — the simulation is untouched,
determinism is untouched, and it is rollback-safe by construction (a
correction snaps the pose buffer, which is disposable by definition;
AGENTS.md already lists interpolation as presentation). The shape is a
small helper — a pose buffer keyed by entity id, captured each update,
queried at render — plus per-game adoption. The known trade to decide
once, in the helper: interpolation renders up to one tick behind
(16.7 ms at 1/60, 8.3 ms at the loop's default 1/120), while
extrapolation has no added latency and overshoots at collisions.

**What else feeds the feeling, in likely order after that:** GC pauses —
the snapshot-buffer-reuse discipline applied to draw paths, zero per-frame
allocation; the canvas2d spikes the 2026-08-24 measurements already
caught (path tiles at 3.35 ms → the cached layer, landed) and the WebGL
presenter for the rest; devicePixelRatio overdraw (the sample already
clamps to 2). The browser compositor's own scheduling is the residue that
native genuinely beats — but it is the smallest term, and the native path
(entry above) remains the guarantee if a game still is not solid after
the fixes that are nearly free.

**The order to spend effort:** (1) a frame-pacing histogram riding
`core/perf`, so the feeling becomes a measurement — which game, which
display, spikes or cadence; (2) the lerp helper proven in one game;
(3) an allocation audit of that game's draw path; (4) only then conclude
anything about leaving the browser for smoothness.

**Steps 1 and 2 were built the same day** (Ryan named the display — a
120 Hz G9 — and the game: Centipede, "99% smooth but hiccup here and
there"). `core/pacing`'s `createPacingMonitor` records every frame's
delta, reports median/p95/p99/worst and a display-rate estimate, and logs
each broken-cadence frame with a cause — `"work"` when the caller's own
supplied work time explains the delay, `"external"` when the time went to
the compositor, another tab, or a GC the game did not provoke. It ended up
beside `core/perf` rather than inside it: perf averages to *decide*
quality, pacing itemizes to *diagnose*, and an instrument that also reacts
would corrupt its own measurement. `render`'s `createMotionInterpolator`
is the lerp helper — `begin()`/`put()` per tick, `at(id, alpha, out)` at
draw, snap-on-missed-tick (pooled ids), `snapDistance` (teleports), and
`snap()` (level loads), zero-allocation via the `out` parameter, and
rollback-safe because a correction's re-stepping simply re-runs `put`.
`pacing-demo.html` at the repository root draws one simulation raw and
interpolated side by side with the live readout and two trouble buttons
(a 30 ms work spike, a garbage toggle) that prove the cause labels. The
flat-scope test earned its keep a third time on the way in: `DEFAULTS` in
`pacing.js` collided with `perf.js` exactly the way `history.js` once did.

Still open from this entry: ~~Centipede's adoption~~ — **done, 2026-09-01**
(Centipede `a455ced`): solo captures poses after each accumulator step and
uses its remainder as alpha, replays gained an `alpha` getter and a
per-tick capture seam so recordings play back smoothly too, the renderer
grew one policy-free `smooth(key, x, y)` hook at its six moving draw
sites, and the F readout now shows p99 plus each hiccup's cause. The one
deliberate exception: the local blaster draws raw — a tick of latency on
the hand is a worse trade than cursor-rate motion. What remains is the
co-op question: `coop.pump` owns time during a session and exposes no
fractional-tick progress, so co-op play cannot interpolate until the coop
package offers its own alpha. That is a small, real `@ccllc/coop` feature,
and Centipede's coop branch is already shaped to consume it the day it
exists.

**Closed while it was still 2026-09-01: `coop.alpha` shipped and Centipede
consumes it.** The session's pump always had the number — its accumulator's
remainder over `dt`, the same arithmetic `core/loop` hands a fixed-step
renderer — so the feature is a documented getter: in [0, 1], saturating at
1 while the session stalls waiting on input (hold the newest pose; past 1
an interpolating renderer extrapolates) and 0 with no run live. Pinned by
a testkit case asserting range, quarter-tick growth, wrap at a boundary,
exact saturation under a suddenly slow link, and zero after dispose.
Centipede captures poses in its coop `step` hook — the deliberate
exception to "nothing but simulation in here", because rollback re-running
the hook is precisely what leaves the buffer holding corrected poses — and
exempts only the local seat's blaster from smoothing; the peer's blaster
is a prediction, not a hand, and smooths. INTEGRATION.md's pump section
teaches the pattern.

**The verdict, same day (Ryan, playing Centipede on the G9): "Feels
good."** The thread that opened as "export to Unity for performance"
closed as a 140-line interpolator consuming an alpha the loop had
computed all along — recorded so the next performance complaint starts
from the diagnosis, not the export.

### 2026-09-02 — One document model for every editor: the Save button audit

Ryan: "take a look at all the editors from the POV of a UI and usability
expert. I feel like the arrangement of the buttons is strange, and that the
CRUD is very confusing and inconsistent. It's hard to know if typing a new
name and then clicking Save will do a save-as and make a new file, or just
rename the current one. There must be some standard best practices on
this."

There are, and the audit found he is right in a precise way: across seven
surfaces in four repositories the button labelled Save **renames in place**
(Centipede, shelf-loaded level), **forks a new entry** (Platformer,
Starline), **overwrites a same-named stranger** (Centipede, new or imported
level), or **overwrites a fixed slot** (the site demos, Centipede's sprite
slots) — decided by nothing but whether the host passed an `id` to
`library.save`. Twelve spellings of the commit verb. Save bottom-right in
five studio editors and top-right in two. `Export` meaning JSON in Pinball
and standalone HTML in Platformer. No dirty state shown anywhere in the
packages, no `beforeunload` anywhere, delete never undoable, and four
confirmation mechanisms including none.

And the root: **`core/library` already has the correct model** — a stable
`id` separate from the name, `rename`, `uniqueName`, drafts — and nothing
on top of it uses it; `library.rename` is called by no code in any of the
four repositories. The bright spots that already get it right are Pinball's
sound designer (id-tracked, Save vs Save as new, dirty badge) and Starline's
SAVE AS / UPDATE COMPONENT pair.

**Planned properly rather than left as a paragraph: [EDITOR-UX.md](EDITOR-UX.md)**
— checked against the code like the genre plans — has the verdict table,
the four causes, the standard (commit fully to the named-document model:
the name field renames, `Duplicate` is the only fork, one `Save`, delete
with Undo in the picker, one bar in one place), a fixed vocabulary table,
and the mechanism: `core/library.duplicate`, a headless
`createDocumentSession` whose tests pin the contract's sentences, and two
renderers over it (a studio `DocumentBar`/`ModalFooter`, a plain-DOM twin
for the import-map games). Six slices, studio first, Centipede second. The
same review is published as a page for reading away from the terminal.

**Ryan agreed with all of it and said proceed. Slices 2 and 3 landed the
same day** — the headless session with its eighteen tests, and the seven
studio editors on one chrome (`NameField`, `CommitFooter`, the dirty
guards, Ctrl+S, the fixed transport words). Slice 4 followed the same day: Centipede's level editor and replays on
the session — the name field renames, Duplicate replaces Save as, delete
undoes, and the dirty dot is real. **2026-09-03, Ryan, after using it:**
renaming a saved field and pressing Save renamed it — correct, and he
wants to be asked. So the one question the contract asks: at Save, a
saved document under a changed name gets *Rename it / Save as new /
Cancel*; the session holds the rename pending until then. **Slices 5 and
6 followed the same day**: Platformer, Starline and Pinball on the
dev-channel arcade and the session, each driven end to end in the Browser
pane. What the plan called "on release" turned out to need only the dev
tag the games already use for coop — and the one true cost was the games
themselves, not the packaging: Platformer's pad had grown stick fields it
was still assigning booleans to, Starline's dev server refused an 8.3
short path, and Pinball keeps CRLF line endings and its own concatenated
module order for the exported player. The construction sets are slices 5–6,
on release, and `EDITOR-UX.md`'s status block tracks them.

**Ryan ran the demo on the G9 the same day, and the verdict came back in
numbers**: ~120 Hz confirmed, median 8.3 ms with p95/p99 at 8.4 — a clean
machine — his Spike presses correctly labelled `work (30.0 ms)`, and the
only genuine noise two `external` blips (12.7 and 15.4 ms with ~0 work) in
minutes of play: the browser-compositor residue, small but real. "It's
performing great." He then asked for the Raylib-cs + NativeAOT prototype
anyway, and it lives in `examples/raylib-pacing/` — the browser demo's
twin (same scene, same accumulator and clamps, C# ports of the motion
interpolator and pacing monitor), deliberately outside `GameBase.sln`.
First measurements, same display, windowed vsync: **median 8.33 ms, p99
8.51, worst 10.8, zero hiccups over the probe runs; one 11.3 MB
self-contained single file; ~80 MB working set** (mostly GPU driver
allocations — the managed half is small). True NativeAOT was blocked at
first by a missing Windows SDK; Ryan installed it the same day, and after
working around a machine quirk (a partial VS 2022 install poisoning the
ilcompiler's linker discovery — the bypass is `IlcUseEnvironmentalTools`
with PATH/LIB set by hand, recorded in the example's README) the AOT
numbers landed: **1.1 MB exe + 1.7 MB raylib.dll — 2.8 MB shipped — 65 MB
working set, p99 8.44 ms, zero-to-one hiccups per probe run**. For scale:
the Electron wrap this path would replace is two orders of magnitude
larger on disk, and the p99 matches the display's own cadence to within a
tenth of a millisecond.

**And the verdict from Ryan's eyes, same day: "the exe runs about the
same as the TS version."** Which is the finding, stated once so it is
never re-litigated: on a healthy desktop, the browser and native pace
identically for this class of game — the instruments said so (p99 within
0.1 ms of each other) and now the eyes agree. The smoothness gap that
started this thread was the missing interpolation, not the platform. The
native path's honest case is therefore exactly what the Unity-export
entry's redirect said it was — **distribution size (2.8 MB against
Electron's hundreds) and RAM (a quarter of a browser tab) — plus
headroom, not visible smoothness.** Anything that pitches a native port
as a smoothness fix for a desktop game should be sent back to this
paragraph.

---

### 2026-09-07 — The HUD designer's second half: a studio panel, image icons, and a HUD per player

Ryan, 2026-09-07: *"HUD Designer! Design scoreboard, icons for number of
lives, etc. User can totally customize it using CSS."* The first half is
built and in DONE below (`@ccllc/arcade/hud`, the site page, the GameMaker
feature). What it deliberately left for a consumer to ask for:

1. **`HudStudio` in `@ccllc/studio`.** The site designer renders
   `HUD_STYLE_FIELDS` and `HUD_FIELD_FIELDS` with an imperative twin of
   `FieldsPanel`, so the React version is `FieldsPanel` over the same
   schemas plus the readout list, `NameField` and `CommitFooter` from
   `Chrome.tsx`. Small, and it waits for a construction set that wants a
   HUD tab — Platformer Construction Set is the likely first.
2. **Image icons.** An `icons` readout draws a glyph. A sprite from the
   studio — the ship itself as the lives icon, the classic — wants either a
   `data:image/` background on `.hud-icon` through the author's CSS, which
   works today and is why `url(data:image/…)` is the one `url()` the
   sanitizer allows, or a first-class `image` option on the field that the
   view renders as an `<img>`. The second is cleaner and needs the asset
   model question in the sprite entry above answered first.
3. **A HUD per player.** Co-op wants P1's readouts on the left and P2's on
   the right, from one document. Two mounts of the same document with a
   field-id prefix (`p1.score`, `p2.score`) or a `player` attribute on the
   root is a small addition; which one depends on how Starline lays its
   two-player HUD out, and nobody has asked yet.
4. **Number rolling.** The pop-and-shake pulse is CSS over `is-changed`.
   An odometer roll (digits scrolling) is a presentation the view could do
   itself by keeping the previous text; it is the kind of thing the author
   CSS cannot express and a game would want on a score. Wait for the ask.
5. **A HUD document inside the level or campaign document**, so a
   construction set ships one per game rather than per level. The format
   is the same envelope as every other document here, so nesting it is a
   `sanitize` call; the question is only which document owns it.

### 2026-09-07 — Animated sprites: what the first pass deliberately left

Built the same day (see the DONE entry below): state bindings on the
animation set, `clipForState` / `animationFrameAt`, `drawAnimationState`
in `@ccllc/studio/render`, the composing controls in `AnimationStudio`,
and a character on the site playing what it authors. What that pass did
not do, in the order it would matter:

1. **The 2DRunNJump demo still draws no animated hero.** It is plain ESM
   and imports `packages/arcade` directly; the drawing half lives in
   `@ccllc/studio/render`, which is compiled and not staged onto the
   site. Doing it properly means either staging the studio render bundle
   beside the arcade copy in `build-site.mjs`, or a second copy of the
   sprite drawing on that page — and the second is exactly what the
   render subpath exists to prevent. The studio page carries the live
   character instead. Worth revisiting when a no-bundler game actually
   wants animated sprites.
2. **The sprite cache does not bake clips.** `createSpriteCache` keys on
   a value; an animated actor asks for a different frame every few ticks
   and gets a fresh bake each time. Fine for a handful of characters,
   wrong for a horde. The fix is a key that includes the frame, and it
   wants a game with the problem first.
3. **A state machine is still the game's.** The document says which clip
   a state plays; it says nothing about what follows a `once` clip —
   "hurt then idle" is transition logic, and a data language for
   transitions is a language. `runnjump` already decides the state each
   tick, which is the shape that works.
4. **Bindings are per set, not per character.** Two characters sharing
   one set map states identically. The alternative is bindings on the
   actor definition, which is a runnjump question rather than a sprite
   one; nobody has asked.
5. **A runnjump level embeds an animation set, and embedded sets carry
   no version.** State bindings therefore appear in a level document
   without `runnjump`'s own version moving. Both directions degrade to
   the clip-name match, so nothing breaks today — but whoever owns the
   platformer contract should decide whether that warrants a bump.

### 2026-09-23 — The racing pack's second half: what version one deliberately left

`@ccllc/arcade/racing` shipped the same day it was asked for (DONE below),
and [RACING.md](RACING.md) lists what it does not do. These are the ones
worth building next, roughly in the order they would pay back. (The co-op
proof over the testkit, which headed this list when it was written, shipped
in the same session: `tests/racing-coop.test.mjs`.)

1. **A field that sees hazards.** The computer drives the racing line at the
   speed the bends allow and goes straight through the stadium's puddle. A
   per-sample hazard offset, built once with the line — steer away from oil,
   water and holes when the road is wide enough — is small and makes the
   field look like it is driving rather than following.
2. **A track editor.** A track is a node list and a few patch lists, which is
   exactly what a construction set edits well: drag nodes, paint widths,
   drop patches and props by clicking, race it immediately. `editor/` and
   studio's chrome are the pieces; the share link already works. **Ryan asked
   for it as a whole construction set the next day — see the 2026-09-24
   entry below and [RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md).**
3. **Micro Machines' other vehicles.** Speedboats in a bath, tanks that
   fire, helicopters that ignore the ground: each is a car preset plus at
   most one rule — a boat is a car whose water drag is turned down and whose
   grip is low everywhere, a tank a car with the missile rule and heavy
   mass, a helicopter a car that is always airborne and never falls.
4. **Layers.** The route is one level; a bridge or a tunnel needs two
   heights at one point. The cheapest honest version is a per-node `level`
   and a car that only sees stretches of road on its own level, with the
   transition at nodes flagged as ramps. Not before somebody wants a
   figure of eight with a bridge.
5. **A championship.** RC Pro-Am's upgrades carry from race to race; the
   race already exposes them per car and takes per-seat cars, so the
   championship is a small layer over `createRace` — a document of races
   and a car that improves — not a change to it.
6. **The table's edge.** The reckless-driver test loses time on the
   breakfast table but never falls off it: the corners sit far enough in
   that a wide slide recovers. A table whose fast corner sits a car's
   width from the edge would make the edge the threat it is in the
   original. Authoring, not engine.

### 2026-09-24 — A racer construction set

Ryan: "Now can we make a racer construction set? Come up with a feature list
and a dev plan please." The fourth construction set, after Pinball, Platformer
and Starline, over `@ccllc/arcade/racing` the day after it shipped in 2.0.40.

Planned properly rather than left as a paragraph, the way the platformer was:
**[RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md)** has the feature
list, seven decisions for Ryan with recommendations, what GameBase gains first
(G1–G7), and seven phases with the test that closes each. It was written
against a survey of the three existing construction sets, and the parts of it
that are measurements were measured.

The three findings worth carrying even if the project never starts:

- **Lap-fraction placement is wrong for an editor.** A thing placed `at` a
  fraction of the lap moves whenever any stretch of the lap changes length:
  bowing the middle of the stadium's main straight added 21 px and moved
  pickups on the far side of the circuit 6–18 px, where the road had not moved
  at all. An editor needs placement anchored to a node. That is G1, and it is a
  racing contract change, version 2.
- **The route can tell an author how a track drives**, which no other
  construction set here can: the racing line, the computer's speed through
  every bend, where a fallen car is put back, and — by racing the field
  headless, which the test suite already does — where cars fall, stick or hit
  walls. "Check track" is the test suite's reference driver as a button.
- **"Play from here" belongs in the engine from the start.** The Platformer's
  biggest gap is that play always starts at stage 1, because its engine never
  took a start position; the racer's plan puts `createRace(track, { start })`
  in phase 0, before any editor exists.

**2026-09-25: approved, and phase 0 built.** Ryan: "All your recommendations
are approved", hosting deferred. G1–G7 are on `dev-claude` — contract version
2, drive from here, `racing/authoring.js`, the field tables, best times, and
the studio's `DocumentBar` and `OpenDialog`; the plan's phase 0 section
lists each with its commit and where it differs from the plan. Released in
2.0.41 the same day and checked installed from the feed, so phase 0 is done
and phase 1 — the new repository — is next. Two follow-ups it surfaced,
neither urgent:

- **Platformer and Starline can take `OpenDialog`.** Their `<select>` loaders
  are pickers in function only (EDITOR-UX's open item); the studio now has the
  picker, so adopting it there deletes code. Their consumer repositories own
  the change.
- **A `racingTrackChecks` warning for a sprite nothing resolves.** Contract
  version 2 keeps a sprite name the track does not carry, because it may be
  the game's own; the construction set knows its own sprites and can pass
  them in, and the check is a few lines when it does.

### 2026-10-08 — GameBase as one app that opens on a choice of construction set

Ryan: "I want to work toward GameBase actually being an app that will allow
the user to choose from a construction set, etc." The shell
([SHELL.md](SHELL.md)) is the first mile — one frame, one key table, one
preferences store, and a `Launcher` that is already the right screen — and
the sets are four repositories at four addresses, so the app itself is a
plan to write when the sets wear the shell (SHELL.md §5 and §6). What it
would decide, in the order it would have to:

- **How a set is packaged.** Each set exports its shell as a component — a
  React component taking a `ConstructionSetEntry`, or a `mount(container)`
  for Pinball — from its own repository to the feed, the way the packages
  here ship. The player halves stay React-free so the one-file exports keep
  working.
- **The host.** A Vite + React app generated by GameMaker like the sets are,
  importing the four from the feed, opening on the launcher, mounting the
  chosen set inside the same `Shell`, with one `defineShellSettings` store
  and one relay host for the sets that race online. Hosting is the App
  Service pattern the Platformer uses.
- **One origin, several shelves.** Each set keeps its own shelf keys, so a
  table and a track never share an entry; the preferences namespace is
  shared on purpose.
- **What the launcher knows.** The catalog of sets is content and belongs
  to the host, not to the studio; what a set makes, its address while it
  has one, and a mark.

**2026-10-17: planned** in [GAMEBASE-APP.md](GAMEBASE-APP.md) — rooms at one
address first, one frame per set later, eight decisions for Ryan. The
bullets above are what that plan answers. **The same day: approved and
built** up to what only Ryan can grant — the `GameBaseApp` repository, the
three GameBase pieces, the four sets as rooms, and Starline in the shell's
frame; GAMEBASE-APP.md says where it stands.

Not before step 2 of SHELL.md §5: a host that mounts four sets that each
still draw their own frame is four apps in a trench coat.

### 2026-10-08 — Follow-ups the shell left

- ~~**The four adoption slices**, SHELL.md §6.~~ **Done 2026-10-09**, all
  four on 2.0.43 the day after the release — the Racer and the Platformer
  on the whole frame, Starline and Pinball on the keys, the help and the
  preferences under their own chrome. Three landed and went live on
  2026-10-13; the Racer's hosting is set up and waits on its service
  connections. SHELL.md §6 has what each did.
- ~~**A plain-DOM twin of `Shell`** for Pinball.~~ **Done 2026-10-09**, as
  far as it needs to go: Pinball's help dialog renders its key rows from
  `describeShortcuts` in fifteen lines of DOM, under its own frame. The
  frame itself stays Pinball's; a twin of the whole `Shell` under the same
  class names is still possible if Pinball ever stages the studio
  stylesheet, and is not asked for by anything today.
- ~~**A `studio.shell` GameMaker feature.**~~ **Done 2026-10-17**: the
  *Construction-set shell* feature, its Sky Construction Set recipe, the
  agent-guide note and a caveat about window-wide keys; generated, installed
  from the feed at 2.0.43, built and driven in a browser. AGENTS.md's rule is that what a
  new game could choose, GameMaker offers; a construction set generated from
  the catalog should start on the shell. The catalog entry, a recipe
  (the Stack Construction Set cut down is most of it), the agent-guide note
  and the contract tests — the catalog test pins the feature count, so it
  moves with it.
- **The site demo's edit stage at a stale scale.** `createDisplay` relies on
  a ResizeObserver, and a hidden tab never gets a layout pass, so in the
  Browser pane the stage's scale is whatever the first measurement found.
  Harmless in a real browser; worth a `display.resize()` on pointer entry
  if it ever shows up there.

## DONE

### 2026-09-07 — Compose an animation, bind it to a character's states — DONE

Ryan: *"I'd like to be able to compose animations within GameBase and not
only rely on importing GIFs. I want to be able to add multiple frames,
order them, set timing and all that. Of course then also be able to apply
these saved animations to a character/object's different modes or
states."* Both halves shipped the same day. The composing was mostly
there and got the missing moves (reorder both ways, duplicate, both
mirrors, every-frame timing, a clip from the whole library); the applying
was the new idea — `states` on the set, `clipForState`,
`drawAnimationState` — and is what turns a pile of clips into a
character. The live proof is the walker on `site/studio.html`. The
journal entry for the same date carries the detail, and the entry above
holds what was deliberately left.


Completed or deliberately resolved items, moved out of the open queue without
discarding the reasoning that produced them. Each heading is marked DONE; the
body remains the historical record, including predictions later proved wrong.

### 2026-08-15 — Starline's simulation cannot pair over co-op until the trigonometry goes — DONE

Starline's simulation reaches for `Math.sin`, `Math.asin`, `Math.cos` and
`Math.hypot` on the hot path, and every one of them is a place two machines can
disagree. This repository has said in three documents from the beginning that
trigonometry is not specified to the last bit and that engines genuinely differ;
Starline was written before any of that applied to it, so nothing was wrong at
the time and everything is wrong now that the code is moving in here.

Where they are, at the point this was written — line numbers are Starline's
`app/StarlineGame.tsx` before the extraction, and the same five call sites
survive the move into `packages/arcade/shmup`:

| Call site | What it computes |
|---|---|
| `sine` movement (`:1180`) | `Math.sin(cycle) * amplitude` — the vertical offset of anything on a sine path |
| `zigzag` movement (`:1181`) | `Math.asin(Math.sin(cycle))` — a triangle wave built out of two of them |
| projectile paths (`:1192`) | `Math.sin(age * 8) * 24` — the wobble on a sine-movement enemy bullet |
| satellite orbit (`:1164`) | `Math.cos`/`Math.sin` of elapsed time, when nothing is steering it |
| `ring` formations (`:373`) | `Math.cos`/`Math.sin` per member, at author time and again on expansion |

**What it costs, precisely.** A replay recorded and played back on the same
engine is fine — the error is deterministic per engine, not random, so a
`net/input-log` recording still reproduces on the machine that made it. What
breaks is two *different* machines agreeing, which is the entire premise of
`@ccllc/coop`. So this blocks co-op for Starline and blocks nothing else. It is
worth being exact about that, because "non-deterministic" said loosely would
condemn the replay work too, and the replay work is fine.

`Math.hypot` is on the list for a different reason: it is specified, but it is
also permitted to be more accurate than the naive `sqrt(x*x + y*y)`, and
implementations differ in whether they take that permission. Cheaper to replace
than to reason about.

**Roughly what the fix looks like**, so this can be picked up cold: a fixed-point
sine table indexed by an integer phase, shared by everything above, with the
phase advanced by integer addition per step rather than derived from a float
`age`. `createSeededRandom` in `net/input-log` is the precedent — it exists
because `Math.random` cannot appear in a recorded simulation, and this is the
same argument about a different function. The ring formation is the easy one and
could go first: it runs at authoring time, so a table with enough entries is
simply correct there.

Not scheduled, not promised. Raised on 2026-08-15 while extracting the
generator, and deliberately left out of that work — it is a real piece of
engineering with a test surface of its own, and folding it into an extraction
would have hidden it inside a diff that was supposed to be a move.

**Done, 2026-08-15.** Both halves. `core/trig.js` supplies the replacements —
`sin` `cos` `tan` `asin` `acos` `atan` `atan2` `hypot` `normalizeAngle` — and
`packages/arcade/shmup` now calls them: thirteen sites across `formation.js`
and `world.js`, covering all five in the table above.

**It moved nothing.** Forty seconds of scripted play — 4,800 fixed steps,
satellite enabled, eight objects, measured field by field before and after —
came out bit-identical: same score, same hull, same camera, same positions to
the last digit. So this changes what two machines agree about and changes
nothing a player can see, which is what the series was chosen for.

A test now fails the build if `Math.sin`, `cos`, `tan`, `asin`, `acos`, `atan`,
`atan2` or `hypot` is called from inside a step, alongside the one that already
guards `Math.random` and `Date.now`. Verified by putting each of three calls
back and watching it go red — a guard nobody has seen fail is a guard nobody
should trust.

**This entry stays until Ryan says otherwise**, against the rule at the top of
the file, because the reasoning below it is the useful part and deleting it
would take that with it. The item itself is closed.

*Still open, and the reason this does not yet mean co-op works:* nothing has
tested two machines actually pairing. This removes the known obstacle; it does
not demonstrate the absence of others.

Built differently from the sketch above, and worth saying why before anyone
implements the sketch a second time:

- **Float radians, not an integer phase.** Every call site becomes a one-word
  change (`Math.sin` → `sin`) instead of a restructuring that has to thread an
  integer phase through movement, projectiles, orbits and formations. On a
  simulation that has just been moved, the smaller diff is worth a lot.
- **A truncated Maclaurin series, not a table.** A table's error is its spacing
  — 1e-4 or so at any sane size — which would visibly move every existing
  trajectory. The series is within 2e-15 of `Math`, so Starline plays exactly as
  it does today and the change is invisible except on the wire.
- **It covers `asin`, `atan2` and `hypot` too.** A sine table gives you sine. The
  list above needs four functions and the zigzag needs `asin` specifically.

One correction to the reasoning, offered tentatively in case it was load-bearing
elsewhere: advancing a phase by integer addition is a good idea for *drift*, but
it was not needed for *reproducibility*. Float `+` and `*` are exactly specified
by IEEE-754 and agree across engines; it is only the transcendental functions
that do not. So accumulating `age` as a float was never the problem.

### 2026-08-17 — Starline's two sprite editors become a shared package — DONE

Ryan asked for the raster and vector sprite editors in Starline's
`app/SpriteEditors.tsx` to move into this repository so other apps can use
them. The data half of that move already happened — `RasterSpriteAsset`,
`VectorSpriteAsset` and friends live in `packages/arcade/shmup` and the editor
imports them from there — so this is the UI half: two React components and a
`SpriteStudio` dispatcher, about 190 lines of TSX plus 40 lines of CSS, whose
whole API is `{ asset, onSave, onCancel }`.

Why it cannot simply join `arcade`: the editors are React and need JSX
compilation, and `arcade` ships uncompiled ES modules as a hard constraint of
its import-map consumers. So this is the repository's first React package —
`tsc`-built to `dist/` like `coop`, `react` as a peer dependency, the asset
types still imported from `@ccllc/arcade/shmup`. Starline's own `future.md`
has been describing this as "Phase 3 — shared sprite asset pipeline" since
before the shmup extraction; the two documents now point at each other.

Also in scope, because the call sites are open anyway: Starline's
`drawVectorAssetShape` is a hand-kept copy of the editor's private `drawShape`,
and the pair should collapse into one React-free rendering module both the
editor and the game import.

Work began the same day this was written; see the
[session log](../JOURNAL.md#session-log) for what actually happened to it.

### 2026-08-17 — Play with the generator the way the sprite editors can be played with — DONE

Ryan: "what I want is someone to be able to play with the bullet hell
designer — to adjust the settings and see the result — just like the sprite
editors." Not the Foundry (Starline's full level designer stays Starline's);
a settings-in, simulation-out lab over `@ccllc/arcade/shmup` on the site,
beside the studio demo. Because shmup is plain ES modules, this needs no
bundler — it can import the package the way `assets/skins.js` already does,
so the site's no-build rule holds everywhere the studio demo did not already
except it. Work began the same day; see the
[session log](../JOURNAL.md#session-log).

### 2026-08-17 — The bullet-hell pattern designer comes home from the Concepts repo — DONE

Ryan surfaced an older Starline checkout (`Concepts/starline`) holding work
the current one never received: a modulated-emitter bullet-pattern engine
(`bullet-pattern-engine.ts`, written deliberately dependency-free "in prep
for moving it to the Arcade library"), a React designer over it
(`BulletPatternStudio.tsx`), and their Level-document integration. Everything
else in that checkout is older than the current repo or dead scaffolding —
verified file by file. The ask: move what matters, then give the designer a
live demo page like the sprite editors have. Work began the same day; see
the [session log](../JOURNAL.md#session-log).

### 2026-08-18 — Design-your-own sound effects, Atari-to-NES era — DONE

Ryan: "Would it be possible to make sort of a 'design your own sound effect'
module? You'd have sliders for whatever values it takes, and the computer
would synthesize a sound effect. I'm thinking like atari 2600-NES era
sounds." The sfxr shape, in other words — presets like coin / laser /
explosion / hit, a couple dozen sliders, randomize and mutate — but grown
here rather than copied, with the era's actual hardware character: square
waves with the NES's four duty cycles, the stepped triangle, LFSR noise with
the short "buzzy" mode, bit depth and sample-rate grit.

Split the way the pattern designer split. The synth is a document plus pure
arithmetic — params in, `Float32Array` of samples out, noise from a seeded
LFSR so the same document renders the same buffer bit for bit — which makes
it a plain `@ccllc/arcade` module (`sfx`, beside `shmup`) testable in node
with no audio device. The sliders are React and live in `@ccllc/studio`
beside the other designers, and a demo page joins the site the way
patterns.html did. `platform/audio.js` stays what it is (declared layered
tones with cooldowns); the new module is for *designed* sounds, rendered to
a buffer, and a game can feed one to either player.

Work began the same day this was written; see the
[session log](../JOURNAL.md#session-log).

### 2026-08-20 — Schema-driven property fields, so an Inspector stops being hand-written — DONE

The last phase of the construction-set generalisation, and the one deliberately
not attempted with the other three. Phases 0 to 2 landed: both games' documents
went through `core/document`, and `core/library` and `editor/` were built for
the shelf, the selection, the commands and the keymap. What is left is the part
that would shrink the most code and fight the most: the Inspector.

Pinball already has the schema. `TUNING_FIELDS` in `config.js` is a list of
sections of fields with a label, help text, a path, and min/max/step, and
`tuning.js` renders inputs from it. Starline has no schema at all — its
Inspector is hand-written JSX, one control at a time, and every new field on a
weapon or an armour type is another hand-written block. So the shape exists,
proven, in one of the two, and the other is where the pain is.

The move: promote Pinball's field-descriptor shape into `core/fields` — schema
plus clamping, reusing the primitives already in `core/validate` — and then two
thin renderers over the one schema. An imperative one for Pinball, which has no
bundler; a React one in `@ccllc/studio`, beside the sprite and pattern
designers, for Starline.

Why it was held back rather than done: it is the phase most likely to lose a
fight with both apps' bespoke UI. Pinball's inspector is not only fields — it
carries group synchronisation, per-part conditional sections, and a live
preview that writes as you drag. Starline's carries nested weapon, armour and
satellite editors and the ElectricBlazor accordion chrome. A schema that
expresses all of that is not a schema any more. Worth scoping as "the plain
numeric and enum fields, and nothing else" first, and measuring what fraction
of each Inspector that actually is before committing.

### 2026-08-20 — Decide whether the pointer gesture machine is really shared — DONE

`editor/` ships `selection`, `commands` and `keymap`. The fourth candidate — a
`createGesture` covering the pointerdown/move/up state machine — was left out
on purpose, and this records the reason so the decision gets made on evidence
rather than re-litigated from memory.

Both games run the same *shape*: begin a gesture of some kind on pointerdown,
update it on move, commit it to history on up, with pointer capture throughout.
Pinball's `beginCanvasTransform` / `beginSelectionMarquee` /
`finishCanvasTransform` and Starline's `dragRef` in `onCanvasDown` are
recognisably the same object. But the payloads are not: Pinball's gestures
carry curve control points, triangle vertices, a fixture layer and a
build-level filter; Starline's carry a camera offset, a level-end handle and
group offsets. The suspicion is that after injecting hit-testing, geometry and
per-kind payloads, what is left is a switch statement and a boolean, and the
wiring costs more than the duplication.

Revisit with `selection` and `commands` actually in service in both games —
that is when it will be obvious whether the gesture code that remains is still
two of the same thing. Do not build it speculatively.

### 2026-08-21 — De-reacting the studio designers, and why the answer is no — DONE

Ryan asked whether the sprite, pattern and sound designers could be taken off
React so the import-map games could use them too. Worth recording the answer
with its evidence, because the question is a reasonable one and will come back.

**Technically yes, and there is exactly one architecture that works.** Custom
elements are plain ES modules, so Pinball's import map loads them with no build
step, and React 19 consumes them cleanly. Nothing else bridges both worlds — a
second React runtime is out, and a compile step is what disqualifies
`@ccllc/studio` from the import-map games in the first place.

**But two of the three have no consumer.** Pinball has no sprite concept at all
— grep finds none, parts are drawn procedurally from `part.color` and their
channel colour — and bullet patterns are a shmup idea with no meaning on a
playfield. De-reacting those two produces tools nothing uses, which is the
failure mode this repository has now hit four separate times.

**And the third has already been de-reacted, by writing a second one.**
Pinball's `sound-maker.js` is 665 lines of imperative DOM doing what
`SfxStudio.tsx` does in 308 React lines, and both import the *same* surface from
`@ccllc/arcade/sfx`: `SFX_PRESETS`, `SFX_RANGES`, `createDefaultSfx`,
`createSfxPreset`, `mutateSfx`, `normalizeSfx`, `randomSfx`, `renderSfx`,
`sfxDuration`, `sfxToWav`. So the synth, the document format and the maths are
already shared and already framework-free. **What is duplicated is the widgets,
and only the widgets.**

That reframes the question. The problem is not that the designers are React. It
is that a wall of labelled sliders is written out by hand twice, and moving it
to custom elements would be an expensive way to fix a cheap problem — roughly
950 lines rewritten plus Starline re-integrated, to delete 665 lines in Pinball
and gain two tools it does not want. See the next entry for the cheap fix.

**The one exception worth remembering.** Pinball's own backlog asks for a
*Little Paint* — pencil, eraser, fill, palette, brush size, undo, image import
and export, for decorating tables. That is a raster editor, and `RasterEditor`
is 107 lines over a 49-line `raster.ts`. It is not the *same* raster editor:
Little Paint wants table-relative painting and photo upload, Starline's wants a
small sprite grid. But it is the one place where a shared, framework-free
drawing surface would have two real consumers. Revisit as a custom element **if
Little Paint is ever scheduled**, and not before — at that point there is a
second consumer to design against instead of a guess.

### 2026-08-22 — Two players is a decision now, not an accident — DONE

Nothing ever said this component was two-player. It simply is, in about six
places, and somebody reading `CoopStart.players` would reasonably conclude
otherwise. Written down so the next person meets a decision rather than a
wall.

**Where the two lives**, so a future attempt knows its own size:

| | |
|---|---|
| `let players = 2` and reassigned to the literal on `start` | coop.ts |
| seat clamped to 0 or 1 | `(Number(msg.you) \| 0) === 1 ? 1 : 0` |
| the step call builds a fixed two-element array | `step(seat === 0 ? [localIn, peerIn] : [peerIn, localIn])` |
| every prediction structure is singular | `theirs`, `lastRealPeer`, `peerRecent`, `peerLead`, `confirmed` — one peer, not a map |
| the relay pairs sockets 1:1 | `Peers` is socket → socket |

The first three are an afternoon. **The fourth is the actual work**: rollback
against N peers means confirmed-per-seat, a prediction window that is the
minimum across seats, and a rewind that goes back to the earliest correction
from ANY of them — which is a different and considerably worse cost curve,
because one bad connection now drags every seat.

**The decision: two, for now, deliberately.** Neither game has asked for more,
the bar in WORKING-TOGETHER is "two games actually need it", and the cost is
concentrated in the one part of this codebase that is genuinely subtle.

**What is kept open, and it costs nothing:** `CoopStart.players` stays in the
contract and is passed to `start`, so a game that reads it rather than
assuming two needs no change on the day this moves. The spectator interface
takes it too. That is the whole cost of not slamming the door.

**The tell that it is time:** a game wanting three seats, or wanting one
player against two. Not "it would be nice" — an actual game that cannot ship
without it.

### 2026-08-22 — The pointer gesture machine: revisited with three in service, still no — DONE

The 2026-08-20 entry deferred extracting the shared pointer gesture machine
until three real consumers existed. The third exists now — the Platformer
Construction Set's level canvas — and the decision was revisited on evidence,
as promised, rather than re-guessed.

The answer is still no, and the evidence is better this time. All three run
the same skeleton: begin on pointerdown with capture, update on move, commit
on up, with a modifier/button routing step in front. That skeleton is about
thirty lines in each. But the payloads remain fully disjoint — Pinball's
gestures carry curve control points and triangle vertices, Starline's a
camera offset and group offsets, and the construction set's carry a grid
cell, a stroke-coalescing base document and a pan anchor. A module covering
all three is an options-bag framework whose configuration would be longer
than the thirty lines it replaces, in every consumer.

What the third sample DID reveal as genuinely shared is smaller and already
mostly extracted: the one-undo-entry-per-gesture pattern. Pinball and
Starline get it from `editor/commands`' coalesce keys; the construction set
hand-rolls it in fifteen lines because its strokes replace a whole document
rather than updating selected items. If a fourth consumer hand-rolls that
same fifteen lines, THAT is the extraction worth doing — a
`coalesceGesture(history)` helper, not a gesture machine.

### 2026-08-25 — Twin-stick, which is not a mode but the general case of aiming — DONE

Ryan: "twin stick meaning two analog sticks, or alternatively mouse and
keyboard. I'd like it to be available as player movement as well as weapon
movement, and it should be available in both." Both means both genres —
`runnjump` and `shmup` — and he cleared the break it implies in advance: "I'm
okay with you changing PAD_ACTIONS. I realize it'll break things, but they're
all my games and I can fix it."

The reference games came with the request, and they are the specification:

| Game | Move | Aim |
|---|---|---|
| Geometry Wars | analogue stick, any angle | analogue stick, any angle |
| Contra | 8-way digital | the same d-pad — the gun points where you hold |
| Abuse (1989) | keyboard or pad, digital | mouse, or a second stick |
| Time Soldiers | 8-way digital, on foot | independent of the feet |
| Forgotten Worlds | pad | a satellite, in orbit *and* rotating, driven apart from the ship |
| — | 4-way and 8-way digital | — |

**Read down the columns and there is no list of modes there.** There are two
vectors, `move` and `aim`, and each one is a **source** crossed with a
**resolution**:

| | any angle | 8-way | 4-way |
|---|---|---|---|
| **analogue stick** | Geometry Wars | a stick played as a d-pad | the 4-way cabinet |
| **digital keys** | — | Contra, Time Soldiers | Pac-Man |
| **pointer** | Abuse | — | — |
| **the other vector** | — | Contra's gun | — |

Every game named above is one cell of that table. Twin-stick is the case where
both vectors have their own source; Contra is the case where `aim` is derived
from `move`; Abuse is the case where the two sources are different *devices*.
A feature called "twin-stick mode" would be a switch covering one cell of a
table the engine should be holding whole — so the thing to build is `aim`, and
twin-stick falls out of it.

**What it touches.**

- **`PAD_ACTIONS`.** Eleven booleans today, and booleans cannot carry an angle.
  The list is append-only because `net/input-log` records it positionally, so
  the analogue vectors go beside it rather than into it.
- **`net/input-log`.** Bits, one per action. `shmup/replay.js` says in its own
  header why it could not use it — "this world takes analogue sticks and a
  pointer position, and rounding those to held/not-held would make a replay of
  a pad or mouse session diverge from the run it claims to be" — so shmup wrote
  its own recorder with the same change-detection trick. Give `input-log`
  analogue channels and the two recorders become one.
- **`platform/input.js`.** Already has `axis(negative, positive)` with a
  deadzone, already prefers a real stick and falls back to the keys, already
  has `setAxis` for a virtual one. What it has no notion of is a **pointer**,
  which is the Abuse row, and no notion of a pair of axes as one vector.
- **`core/trig.js`.** Exists precisely for this. An aim vector becomes an
  angle through `atan2`, and `Math.atan2` is one of the functions ECMAScript
  declines to pin down.
- **`shmup`** has half of Forgotten Worlds already: `satelliteAxis`,
  `satellitePointer`, and a `SatelliteMode` of `orbit | tether | aim`. The
  journal entry of 2026-08-23 records the lesson that cost a debugging session
  — `aimFollowsOrbit` must be a **delta, not an assignment**, or releasing the
  lock snaps a carefully-placed aim back to the body.
- **`runnjump`** has none of it. Its `moveX`/`moveY` care about the ground, not
  about where anything points, so aim is additive there: a facing that the
  weapon reads and the animation follows.

**The determinism constraint, which decides the shape.** An analogue axis is a
float off the hardware and two machines will not agree about it. INTEGRATION.md
already gives the rule — quantize at the edge, before the value enters the
simulation, never downstream — so the simulation's input type holds a
**quantized** vector and never a raw one. It also gives a recorder an exact
`===` to detect changes with, which is what lets it store an entry per change
rather than one per step. What it does *not* do is silence a jittering hand:
at twelve bits an axis is finer than any real stick, so a held stick still
records its own noise, and the thing that collapses a resting hand to a single
entry is the deadzone, not the quantizer.

**The 4-way case is not a rounding of the 8-way one.** A 4-way stick has to
resolve a diagonal to a single direction, and which one it picks is a feel
decision with a right answer that arcade hardware settled decades ago: the
axis that most recently *changed* wins, so a player rolling the stick around
the gate never gets a direction they did not ask for.

**Done, 2026-08-25**, the same day it was raised. `core/stick` is the
mechanism, `platform/input.stick()` reads the hardware, `net/input-log` carries
the analogue channels, `runnjump` gained `move`, `aim` and `weapon.aimSource`,
and `shmup` took the vocabulary and then retired its own recorder onto the
shared one. Every game in the table above is expressible and each has a test.
The two entries in the session journal for that date carry what was found on
the way, which is the part worth reading.

**This entry stays**, against the rule at the top of the file and for the same
reason the 2026-08-15 one does: the table is the specification, and it is the
useful part. The item itself is closed. `PAD_ACTIONS` never had to move, which
is the one prediction above that turned out wrong — a stick is not another bit,
so the analogue channels sit in a second list beside the booleans.

### 2026-08-27 — A guided project builder that explains every package it adds — DONE

Create an application that presents the GameBase packages and selectable
features as a catalog instead of asking a new project author to discover them
across package manifests and documentation. Selecting a feature should reveal
its consequences immediately: whether it requires a bundler or React, needs a
relay or other host process, adds a peer dependency, changes the project shape,
or introduces a setup step that cannot be generated safely.

Once the author confirms the choices, the application creates the project
folder from repository-owned templates. It also creates a `demos/` folder with
one runnable page for each selected feature. Those pages serve two purposes at
once: an executable smoke test for the generated project and exceptionally
well-commented example code an author can copy into the real game. Each page
should include a short, visible guide explaining how to use the feature, what
the important extension points are, and which generated files to read next.

The repository already appears to contain much of the source material in its
package metadata, `templates/game`, the Air Hockey example, site demos, and the
integration documentation. The builder should derive or reference that
material through a maintained feature manifest rather than copy facts into a
second hand-written catalog. The first planning slice should inventory what is
actually reusable, define the manifest and compatibility rules, and choose the
smallest interface that can both explain choices interactively and write a
folder on the author's machine.

**Done, 2026-08-27.** `npm run create:game` now opens a polished local browser
wizard backed by the repository's single catalog, resolver, planner and atomic
writer. It explains automatic prerequisites, package roles, peer dependencies,
host processes, requirements, caveats and conflicts while the author chooses,
then shows the exact destination and file list before accepting a one-use
reviewed plan. The original positional co-op scaffold and a flag-based CLI use
the same core, including a write-free `--plan` mode.

All 22 selectable Vite + TypeScript capabilities have behavioral demo recipes;
11 runtime capabilities also work as plain browser modules without a bundler.
Every directly selected feature receives a runnable page, heavily commented
consumer source, and visible sections covering what it does, how to run and use
it, caveats, and what to read next. Co-op projects additionally receive the
documented deterministic simulation, snapshot/input code, .NET relay host,
simulation tests, and a two-client simulated bad-link test. The writer refuses
non-empty targets, stages and verifies in a sibling folder, stores no
credentials, and never installs on the author's behalf.

The follow-up on the same day completed the agent handoff: every composable
project and the historical co-op preset now receive an `AGENTS.md`. It puts the
actual selection, commands, caveats and runnable examples first, preserves the
simulation/presentation and deterministic-co-op rules, then lists all 22
builder features with their IDs, prerequisites, build compatibility, demo
location, and the public imports/APIs exercised by the maintained recipe.

### 2026-08-29 — arcade/physics cannot serve Pinball, and that is fine

Asked directly, because the library carrying a rigid-body engine that the
physics-heaviest game here does not use looks like an oversight. It is not.

`physics/world` is a rigid-body simulation: many dynamic bodies, boxes and
circles, sequential-impulse contacts, stacking, sleeping. Its own header calls
it the cannon-and-crates genre.

Pinball is not that shape at all. It is ONE ball against many static and
kinematic parts, and sixteen of those parts have a bespoke response written
for them -- collideBallWithBumper, WithKicker, WithEndKicker, WithTriangle,
WithSpinnerBlade, WithAxisSpinner, plus magnet forces, ramp transfers, hole
capture, and tunnel and transfer pairs that teleport the ball. A bumper does
not bounce, it kicks; a hole captures; a tunnel moves the ball elsewhere. That
is game rules expressed as collision response, not dynamics.

The primitives do not line up either. Pinball collides a circle against a
THICK SEGMENT -- a capsule -- and `physics/shapes` has circle-circle,
box-circle and box-box, with no segment form. And Pinball's primitive is not
a pure query: it takes restitution, a kick, a part id and a feedback flag, and
applies the response inline.

Adopting it would mean losing every tuned response -- flipper power and
travel, bumper strength, kicker cooldown are all exposed in the UI and saved
in table documents -- reimplementing capture, tunnels, magnets and ramps on
top anyway, and changing the feel of every table anyone has built. The answer
is no, and the module is not idle: it is for a genre this repository has and
these two construction sets are not.

### 2026-08-29 — core/fields is correctly unused by both inspectors

The other half of the same question. `core/fields` was built from Pinball's
TUNING_FIELDS and the sfx table, and neither construction set's inspector
renders from it. Checked, and that is the right outcome in both.

**Pinball's tuning dialog does not have a document.** `core/fields` reads and
writes through `readPath`/`writePath` over a document object; the tuning
dialog reads a frozen CONFIG through an overrides layer, and clamps against
CONFIG bounds on the way. The shapes look alike and the storage models are
not, so adopting it would replace fitted code with a worse fit for no gain.

**Starline's Inspector is six numeric rows.** Six, in the whole panel, and
they are EbNumericInput -- ElectricBlazor chrome that AGENTS.md records as a
deliberate choice. Swapping six rows onto studio's FieldsPanel would trade a
schema for six fields against visual inconsistency with every other control in
the panel. The rest of that Inspector is nested weapon, armour and satellite
editors, which `core/fields` says in its own header it does not cover.

So the module is doing its job where it was aimed -- studio's designers and
runnjump -- and the two inspectors are outside its declared scope by its own
description. Worth revisiting only if Starline's Inspector grows a wall of
plain rows, which is the shape that made the sfx table worth sharing.

### 2026-08-30 — A high-score system with a top-ten board — DONE

Ryan asked whether one existed, learned it never had, and said build it.
The only prior mention in the repository was `net/input-log`'s aside
about what deterministic replays enable — an argument, not a feature —
while every genre world already tracked a score that evaporated at the
end of the run, and the persistence toolkit (the storage probe, the
library's never-throw shelf reading, the reporter) sat ready.

**Done the same day**: `core/scores.defineScoreboard`, the
`defineLibrary` mould applied to the arcade classic — caller-owned key,
top-N with the cabinet rules written down rather than re-guessed (an
equal score files in under the earlier one, a full board is beaten
rather than joined, `rankFor` answers the "NEW HIGH SCORE #3" question
before the initials prompt), hostile blobs clamped-resorted-trimmed on
read, memory fallback with one honest blocked event, an injectable
clock. Eight tests; an `arcade.scores` GameMaker feature (floor 2.0.6 —
2.0.5 released mid-write in a parallel session) with a button-masher
demo played end to end in the browser, reload-persistence included. The
landing itself became a journal entry: the commits were stranded on a
hijacked HEAD and merged home by DAG rather than cherry-pick. The
verifiable-replays half stays open as its own Ideas entry above.

This entry is itself a reconstruction: the original Ideas entry was
written, reported saved, and then eaten by the same external tooling
that moved HEAD — it never reached any commit. Written twice, kept once.

### 2026-09-23 — A racing engine for games like RC Pro-Am and Micro Machines — DONE

Ryan: "Please make a racing engine that could do games like RC Pro Am and
Micro Machines." Nothing on the shelf was one: `topdown` is rooms on a grid
and has no idea how far round a lap anything is, `physics` has no tyres, and
`wheels` is a side view.

**Done the same day** as `@ccllc/arcade/racing`, planned and recorded in
**[RACING.md](RACING.md)**. One module and two flavours — `circuit` for the
RC Pro-Am shape, `tabletop` for Micro Machines — exposed as two GameMaker
features, the answer `wheels` gave. Its centre is that **a track is a route,
not a picture**: one closed centreline with a width answers what a wheel is
on, how far round a car is, where it goes back to and where the computer
drives. The rig is the bicycle model; the computer field is part of the
simulation; the head-to-head is a rules mode on any track. Ryan asked no
questions of the design, so the six decisions are written in RACING.md with
what would change if he disagrees. The co-op proof over the testkit —
`tests/racing-coop.test.mjs`, the stadium with its whole field — shipped with
it.

What it deliberately left is the Ideas entry of the same date above.
