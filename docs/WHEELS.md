# The wheels genre: a rover, a trials bike, and one bumpy road

Ryan asked for two genres, "close to each other and pretty closely related
to the 2d scroller engine we already have":

> **Moon Patrol** — bumpy terrain, either raster or vector, wheels bounce
> somewhat independently of tank body.
>
> **A cross between ExciteBike and Trials HD** — vector ramps, motorcycle,
> can go very fast, big crazy jumps, have to control speed to pass a level.
> Needs to be side scrolling and use real physics.

This is what was built, why it is one module, and what it deliberately
cannot do. It is checked against the code the way
[PLATFORMER.md](PLATFORMER.md) and [TOPDOWN.md](TOPDOWN.md) are.

## The decisions, and who made them

Three questions genuinely changed the shape of the work, and Ryan answered
all three on 2026-08-30 before any of it was written:

| | Question | Answer |
|---|---|---|
| 1 | One module or two | **One module, two flavours**, exposed as two GameMaker features |
| 2 | The physics | **A purpose-built vehicle rig**, not the general rigid-body solver |
| 3 | The ground | **A heightfield polyline** — no overhangs, no loops |

The rest of this document is what those answers imply.

## Why not `runnjump`

`runnjump` is the 2D scroller Ryan was pointing at, and it is the right
engine for a platformer and the wrong one for either of these. Its floor is
a **tile**, whose slope is expressed as two edge heights — `{left: 32,
right: 20}` is already an arbitrary angle, and an actor is pixel-stepped
against that grid one pixel at a time.

That model breaks on both of these games for the same reason:

- **A wheel does not step.** It rolls along a continuous surface, and the
  thing a player actually watches — a chassis pitching while its wheels
  follow the ground independently — is a property of the *suspension*
  between them. There is nothing in a tile grid to hang a spring on.
- **Speed.** `tryStepUp` climbs one pixel per pixel of travel. A trials
  bike crosses twenty-five pixels a frame; stepping that is either
  twenty-five grid queries or a tunnel through the level.

So this is a sibling module, not an extension — the same call `cannon` and
`maze` made, and for the same reason each time.

## Why not `arcade/physics`

`physics` is a real rigid-body world: boxes and circles, sequential-impulse
contacts, friction, restitution, stacking, sleeping. It is right for the
cannon-and-crates genre it was built for. It is the wrong tool here, and
"real physics" is not the argument for using it:

- It has no joints, so it cannot hold a wheel onto a chassis at all today.
- The case a sequential-impulse solver handles *worst* is a small, fast,
  round body — which is the only body either of these games has. A
  12-pixel wheel moving 25 pixels a frame is the tunnelling and jitter
  case, and buying stability back means iterations, substeps and tuning
  that the whole engine then pays for.

The model used instead is the one every driving game uses, and it is not
less real: a rigid chassis with mass, a moment of inertia and force and
torque accumulators, carrying spring-damper wheels that resolve against the
ground. It integrates with semi-implicit Euler at a fixed substep. What it
gives up is generality — it cannot simulate a crate — and what it buys is
that it is exact and stable at trials speeds, and that every number in it
means something a designer can picture.

Adding joints to `physics` remains worth doing. It is not a prerequisite
for this, and making it one would have delayed both games behind a solver
rewrite.

## The format's centre: the ground is a line

A course's ground is a **heightfield polyline** — `xs`, `ys`, and one
surface code per span — built once from the document and then only read.
Three properties follow, and everything downstream leans on them:

1. **`xs` strictly increases.** The ground is a function of `x`, a wheel
   can never be under two pieces of it, and a contact test is a binary
   search and a lerp.
2. **The ground continues past both ends** as a horizontal ray at each end
   vertex's height, rather than stopping. A rider who overshoots the finish,
   or reverses off the start, is standing on solid ground. Both
   `terrainHeightAt` and `terrainContact` honour this, and it is worth
   naming as one property because for a while only the first of them did —
   the wheels found nothing where the crash-point test, which reads
   heights, still saw floor, and wrecked the rider for it.
3. **Terrain never appears in a snapshot.** It cannot change, so a rollback
   has nothing to rewind.
4. **The sampling has a budget.** A course over it is *coarsened*, never
   truncated. The normalizer's caps still let a document ask for eighty
   million points from 168 KB of JSON — inside the share-link cap, which is
   the untrusted path this format exists for — so `buildWheelsTerrain`
   scales the effective resolution until the whole course fits in 250,000
   points. Truncating would lose the far end and ride a player off into
   nothing; coarsening keeps every segment and every surface and spends
   fewer points on the curves. Real content is nowhere near it: Ridge Run
   is 294 points.

The cost, stated rather than discovered: **no overhangs and no loops.**
Trials HD has loops; this does not. Everything else Ryan asked for is
expressible — ExciteBike's ramps, Moon Patrol's craters, and jumps as big
as the author likes.

### Raster or vector is not a question the simulation answers

Ryan offered either for Moon Patrol's terrain. The answer is neither, at
this layer: the ground is a line the wheels query, and whether it draws as
chunky pixels, a smooth stroke or a filled polygon is presentation — the
same rule that keeps every genre in this package headless. One document,
both looks. The site page draws the rover's course as flat-shaded rock and
the bike's as a stroked ridge, from identical data.

### Segments

An author writes segments; the builder samples them.

| Kind | Shape | For |
|---|---|---|
| `flat` | level | everything |
| `slope` | a straight line | climbs and descents |
| `hill` | eased at both ends | a road over a rise, which does not launch you |
| `ramp` | eased in, steepest at the lip | a take-off |
| `bumps` | *n* smooth humps | Moon Patrol's rough ground |
| `crater` | a bowl with a fatal floor | Moon Patrol's holes |
| `pit` | square-edged, fatal floor | a trials gap |
| `step` | a near-vertical rise | a ledge |

Curves are smoothstep polynomials — `t * t * (3 - 2 * t)` — rather than
cosines, because that is `+ - *` on doubles, which the language
specification pins down exactly, and a cosine is the one thing it declines
to. `core/trig` exists for the places that genuinely need an angle; the
ground is not one of them.

`rise` is signed screen-space: **negative goes up**, because `+y` is down
everywhere in this package. `crater` and `pit` are the exception that
proves it — their `rise` is a depth, so it reads positive.

### Surfaces

A surface code belongs to a **span**, not a point, because grip is a
property of the ground you are on and a point is on two of them. This is
the heightfield's answer to `runnjump`'s tile codes, and it is what makes
ice, sand, a boost pad and a fatal crater floor one mechanism instead of
four: `tarmac`, `dirt`, `ice`, `sand`, `boost`, `fatal`, each carrying a
grip multiplier, a rolling-resistance number, a forward acceleration, and
whether touching it ends the ride.

## The rig

Per wheel, per substep:

1. Find the wheel centre at full droop, along the **chassis's own down
   axis** — the suspension leans when the body leans, which is what a fork
   does and why a nose-down landing loads the front wheel.
2. Take the deepest contact between that circle and the ground.
3. Convert the penetration into a compression along the suspension axis;
   spring and damper give a **normal load**.
4. The tyre: slip is the difference between tread speed and contact-patch
   speed, force is proportional to it until Coulomb's limit (`mu` × load ×
   the surface's grip), and after that the tyre is sliding.
5. Spin the wheel by the engine, the brake, rolling resistance and the
   ground's reaction — then hand the chassis **the reaction of whatever
   the wheel's angular velocity actually did**.

Everything a player thinks of as a feature is a consequence of those five
steps:

- **The wheels bounce independently of the body** because they are attached
  to it by springs. Ryan's first sentence about Moon Patrol is step 3.
- **A wheelie** is the front tyre's normal load reaching zero. Nothing in
  the code is called "wheelie".
- **Air control** is step 5. Spinning a wheel up has to push back on the
  body somewhere, and the only place left is the chassis — so opening the
  throttle in the air rotates the nose up and touching the brake drops it,
  which is the Trials control scheme, arrived at rather than written.
- **A bad landing** is a corner of the body reaching the ground before a
  wheel does, plus a landing-angle tolerance for the case where it does
  not.

### Every driver number is an acceleration

`power` and `braking` are px/s² at the contact patch; `leanRate` and
`airRate` are rad/s² about the centre. The solver multiplies by mass and
radius, or by the moment of inertia, on the way in.

Torques were the first attempt and they are unauthorable, because the
engine's number has to be compared against the tyre's reaction — `mu` times
the normal load times the radius — so "is 190,000 a lot?" has no answer
without doing that arithmetic. The honest answer the first time was "no, it
is a twentieth of what the tyre pushes back with", which read on screen as
a bike that would not accelerate.

Written as accelerations the numbers say what they do, and two ceilings
become legible:

- above `mu * gravity`, the throttle spins the tyre;
- above `gravity * halfWheelbase / rideHeight`, the drive torque lifts the
  front wheel on its own — and a vehicle that wheelies whenever the
  throttle is held is not drivable.

The feel's two limiters are separate for the same reason. `maxSpin` caps a
**wheel**, in rad/s of tread, so it has to be large — a 12 px tyre needs 125
of it just to reach 1,500 px/s. `maxTurn` caps the **chassis**. Using the
wheel's number for both, which is what this did first, leaves the body free
to rotate at fifty revolutions a second: the guard reads as present and does
nothing, and lowering it to mean anything silently gears the vehicle down
instead.

The bike's 1,400 sits just under its 1,720, so a hard launch squats and the
rider's weight is what finishes the wheelie. That is the control the game
is about.

## The two flavours

`patrol` turns the guns on, gives the vehicle lives and a course clock, and
wakes flying and rolling props as the camera reaches them. `trials` turns
the guns off, makes a wreck a checkpoint restart with a time penalty, and
lets the clock run.

The **guns** are what the flavour gates, and only the guns. Props are solid
on both: a prop list is legal on either flavour, both demos draw whatever is
in it, and the enemy-shot path has never had a flavour guard — so gating the
touch test as well produced a trials course where a tank's bullets killed
you and the tank itself did not exist. The world loop branches on the flavour in a handful of
places; the solver never does. That is the evidence for decision 1.

The two vehicles are the two games and neither is a mode — a heavy body on
soft long-travel springs that hops, against a light body on stiff ones with
enough air control to turn a backflip and a crash tolerance that means it.

## Done is two playable courses

The same rule PLATFORMER.md set, because a feature list is a thing you can
finish while the result is unplayable. Both ship as data in
`wheels/samples.js` and both are asserted in the test suite:

- **Lunar Patrol** — a bumpy course, five craters to jump, rocks and mines,
  UFOs overhead, two guns, three lives and a clock.
- **Ridge Run** — three gaps, each wider than the last, each behind a ramp;
  ice before the second landing and sand before the third, which punish the
  two obvious ways to cheat a speed exam.

The test drives them with a *reference rider*: a proportional-derivative
controller on pitch that cannot see the course, only its own attitude. It
finishes both. The complementary test is the one that matters as much —
**a pinned throttle with no rider does not finish Ridge Run**, because a
course that could be beaten without controlling the bike would not be the
game Ryan asked for.

## Co-op

Per-seat inputs from the first slice, up to four, all on one course from
one start — the answer `topdown` gave, and here it is nearly free: two
bikes racing a course is the cheapest good co-op story in the repository.
The camera follows the leader and lives in the simulation rather than
beside it, because it decides when a prop wakes, and two machines whose
cameras drifted would wake the same UFO on different ticks.

## Determinism

The hot path is `+ - * /`, comparisons and `Math.sqrt` — all of which the
specification pins down exactly — and the two angles go through
`core/trig`. The substep count is **fixed rather than adaptive**, so a
slower machine runs the same simulation and not a coarser one. There is no
randomness anywhere in the module: Moon Patrol's waves are authored at
positions along the course, the way `maze`'s enemies are.

The suite asserts what that buys: two rides from the same inputs agree bit
for bit, a snapshot restores exactly, a recording replays to the ride it
claims to be, and no banned `Math` function or clock is reachable from a
step.

One consumer note the test pays for: `net/input-log` **quantizes analogue
channels**. A game must snap `drive` and `lean` through `core/stick` at the
input edge, as the contract says — feeding raw values to the simulation and
quantized ones to the tape diverges on replay, and the bug looks like
physics rather than the arithmetic it is.

## What version one does not do

- **No overhangs or loops.** Decision 3.
- **No randomness.** Authored waves only.
- **No track editor.** A course is a segment list and a prop list, which is
  small enough to hand-write and small enough to share in a link — a
  construction set is the natural next slice, not a gap in this one.
- **Props do not use `patterns`.** A Moon Patrol shot is a straight line
  and a UFO's bomb is a straight line under gravity; a pattern document
  would be ceremony. Pattern-firing enemies are a clean later addition.
- **Nothing is drawn.** Read `ride.terrain` once and `ride.state` after a
  step, and drive sounds and effects from `drainEvents()`.

## Where it lives

| File | Responsibility |
|---|---|
| [`wheels/contract.js`](../packages/arcade/wheels/contract.js) | what a course says: ground, surfaces, vehicle, feel, props, rules, input |
| [`wheels/terrain.js`](../packages/arcade/wheels/terrain.js) | the ground as a line: built once, then queried |
| [`wheels/vehicle.js`](../packages/arcade/wheels/vehicle.js) | the rig — a rigid chassis on spring-damper wheels |
| [`wheels/world.js`](../packages/arcade/wheels/world.js) | the ride — `createRide`, snapshot, restore, events |
| [`wheels/document.js`](../packages/arcade/wheels/document.js) | a course as a save file and a share link |
| [`wheels/replay.js`](../packages/arcade/wheels/replay.js) | a ride as the inputs that produced it |
| [`wheels/samples.js`](../packages/arcade/wheels/samples.js) | the two proof games, as data |
