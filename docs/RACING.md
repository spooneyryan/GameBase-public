# The racing genre: an RC truck, a toy car, and one route

Ryan asked, on 2026-09-23:

> Please make a racing engine that could do games like RC Pro Am and Micro
> Machines.

**RC Pro-Am** — radio-controlled trucks on walled dirt circuits in a
three-quarter view, three computer trucks to beat, ramps, puddles, oil and
zippers on the road, missiles and bombs to pick up and use, and upgrades
that carry from one race to the next. **Micro Machines** — toy cars on a
breakfast table, a pool table, a desk, where the route is marked by the
clutter and the table's edge is the thing that punishes a bad line, and a
head-to-head in which the screen follows the leader and whoever falls out of
it loses the round.

This is what was built, why it is one module, and what it deliberately
cannot do. It is checked against the code the way [WHEELS.md](WHEELS.md) and
[TOPDOWN.md](TOPDOWN.md) are.

## The decisions

Ryan asked the question and was not asked any back, so the decisions below
were made in the building rather than before it. Each says what would have
to change if he disagrees; none of them is expensive to revisit yet.

| | Question | Answer | Revisit by |
|---|---|---|---|
| 1 | One module or two | **One module, two flavours**, exposed as two GameMaker features — the `wheels` answer, and for the same reason | splitting the samples, not the engine |
| 2 | What a track is | **A route**: one closed centreline with a width, everything else laid over it | a tile layer beside the route, never instead of it |
| 3 | The physics | **A purpose-built top-down rig**, not the general rigid-body solver | — |
| 4 | The computer's cars | **Part of the simulation**: a function of state, asked every step | — |
| 5 | Randomness | **None** | promoting `topdown/random` to `core` if a track ever wants item boxes |
| 6 | The head-to-head | **A rules mode**, not a flavour: any track can be raced either way | — |

The rest of this document is what those answers imply.

## Why not `topdown`, `physics` or `wheels`

`topdown` is the other genre seen from above, and it is the wrong engine for
a racing game for a reason worth saying once: **a racing game is a lap**. The
first thing anything in it asks about a car is how far round it is — for
laps, for positions, for where the computer's cars should aim, for where a
car goes back to after it falls off — and a grid of rooms has no idea.

`physics` is a real rigid-body world, and it is wrong here for the reasons it
was wrong for `wheels`: nothing in it models a tyre, and a small fast body is
the case a sequential-impulse solver handles worst. A car's behaviour is
almost entirely its tyres.

`wheels` has a real vehicle rig, but it is a side view: a chassis pitching on
springs over a heightfield. A racing car seen from above cares about none of
that and about everything `wheels` leaves out — yaw, slip angle, understeer.

So this is a sibling module, not an extension — the call every genre pack
here has made, and for the same reason each time.

## The format's centre: a track is a route, not a picture

An author draws **one closed centreline** — a few dozen nodes, each with a
width — and the builder draws a centripetal Catmull-Rom spline through them
(`+ - * /` and `Math.sqrt` end to end, so two machines build the same road),
then resamples it at an even spacing. Everything a racing game asks is
answered from that one line:

- **What a wheel is standing on.** Inside the width is road; beside it, a
  **verge** of the track's offroad surface; past the verge, per side, a
  **wall**, a **drop** or **open** ground.
- **How far round a car is.** Laps, positions, split times and the start
  grid are all distance along the route.
- **Where a car goes back to** after it falls: the nearest safe sample
  behind it.
- **Where the computer's cars drive, and how fast.** The route's own bends
  give the racing line and the speed each one allows.

A tile grid was the other candidate, and it is what both originals shipped.
It loses here on everything but nostalgia. It says nothing about progress,
so laps and the AI would need a second authored path laid over the tiles
that has to agree with them forever. A wall made of tiles has a normal that
points at a staircase, and a car glancing off a curved barrier is the one
collision a racing game is made of. And a painted map is tens of thousands of
cells where a route is forty nodes — the difference between a track that fits
in a share link and one that does not.

### Four properties the rest leans on

1. **Distance is an index.** The samples are evenly spaced, so sample `i` is
   exactly `i * ds` round the lap, the start line is node 0 and sample 0, and
   a speed profile along the lap is an array walked backwards.
2. **The nearest centreline point decides the ground.** Where two stretches
   come close, whichever is nearer claims the point — so a crossing is the
   union of two roads, and a barrier only exists where no other road is
   nearer than it. That is what lets the breakfast table's figure of eight
   cross itself without a special case. A car's *progress*, by contrast,
   follows the road it is on: it is searched only near where the car last
   was, which is what stops a car that drives across open ground to a later
   stretch from being credited with the distance it skipped.
3. **Walls are bands, not half-planes.** A wall is a strip `band` wide past
   the verge, and a disc is pushed out of whichever face its centre is
   nearer. A car on the road is kept on it; a car that reached the far side
   is kept there rather than dragged through; and two stretches of road may
   sit close without their barriers claiming each other's tarmac. The band's
   thickness is also the tunnelling guarantee: nothing moves half a band in
   one substep at any speed the feel allows.
4. **Nothing about the route is state.** It is built once and never appears
   in a snapshot, so a rollback has nothing to rewind.

**The cost, said plainly: the route is one level.** Two stretches that cross
meet at a junction; there are no bridges and no tunnels. Everything both
games need is expressible without them.

### Patches, and where things sit

Anything that is not road, verge or edge is a **patch** laid over the route —
a circle or a rectangle with a surface code, later patches on top. That is
what makes a puddle, an oil slick, a zipper, a ramp and a hole in the table
one mechanism instead of five. A patch, a pickup or a prop is placed one of
three ways:

- **past a node** — `node` an id, `along` pixels past it, `offset` pixels to
  the right. This is what an editor writes, because it moves only when its
  own stretch of road does (version 2; see below).
- **along the lap** — `at` a fraction of it, `offset` to the right. Easy to
  hand-write, and it stays on the road when a node moves — but any edit that
  changes the lap's length slides it along, which is why an editor does not
  write it.
- **at `x, y`**, for things that belong to the scenery rather than the road.

The world's **bounds** are the last edge: a wall well clear of the route by
default, or `beyond: "drop"`, which is a table.

### Version 2: what an editor needs

Version 1 was written to be hand-written. Planning the construction set
([RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md)) measured what that
costs an editor: bowing the middle of the stadium's main straight added 21 px
to the lap and moved the pickups on the far side of the track 6–18 px, where
the road had not moved at all — a fraction of a longer lap is somewhere
else. An author would see a pickup creep every time they touched a bend. So
version 2 added, and changed nothing that was there:

- **Node ids.** Every node has an `id` — letters, digits, `_` and `-` — kept
  across edits. A missing or repeated one is filled from the node's index, so
  a version 1 track gets `n0`, `n1`, … and normalizes the same everywhere.
- **Node-anchored placement**, above, for patches, pickups, props,
  decorations and checkpoints. The built route carries `nodeIds` and `nodeS`,
  each node's exact distance round the lap, and an anchored thing is placed
  from there, so it does not move when another stretch is edited — the
  regression test measures it, under half a pixel. An anchor to a node that
  is not there is repaired to the first node, and an anchored checkpoint
  that names nothing is dropped.
- **The look**: `look` (the default view, a colour per surface code, walls,
  kerbs, the background, and a `music` name the game resolves), `decor`
  (scenery that is seen and never hit, `under` or `over` the cars), `assets`
  (sprites, in `arcade/sprite`'s own shape) with a `sprite` name on the car,
  the field's cars, props and decorations, a `livery` colour on every car,
  and `sounds` (an `arcade/sfx` definition for any event the race reports,
  plus `engine`). It lives in the track so that a shared track arrives
  looking and sounding the way its author left it. The simulation never
  reads any of it; a test races a dressed and a plain track to the same
  snapshot.

A sprite name is resolved by the renderer — the track's assets first, then
the game's own art, then the plain shape — so a name the track does not
carry is kept rather than cleared: it may be one of the game's own.

A version 1 track is a legal version 2 track as it stands, so it needs no
migration and moves nothing; a test reads one through the format and builds
the same route.

### Surfaces

| Code | Surface | Does |
|---|---|---|
| 0 | `tarmac` | grips |
| 1 | `grass` | holds you, slows you hard: the circuit's verge |
| 2 | `dirt` | less grip, some drag: the tablecloth |
| 3 | `ice` | almost no grip — spilled milk |
| 4 | `oil` | less than ice, and entering it at speed spins the car out |
| 5 | `water` | a puddle: grips, drags harder than anything |
| 6 | `sand` | grips, drags — the stadium's sand is the table's jam |
| 7 | `boost` | a zipper: acceleration along the patch's direction |
| 8 | `ramp` | crossing it fast enough along its direction launches the car |
| 9 | `hole` | a grounded car whose centre is over it falls |

`drag` is speed damping per second, so on a surface whose drag is `k` a car
can reach roughly `power / (power / topSpeed + k)` — which is how grass
halves a lap's pace without anything in the code called "offroad".

## The rig

The **bicycle model**: a rigid body with a mass and a yaw inertia, a front
axle that steers, and two tyres whose sideways force grows with slip until it
meets a friction limit, after which the tyre slides. Surfaces are read under
all four wheels. A friction circle per axle shares the grip between driving
and cornering. Load moves forward under braking. Nothing in it is called
drift, and everything the two games are remembered for falls out of those
lines:

- **Understeer and oversteer** are which axle reaches its limit first.
- **Power oversteer** is the friction circle: a rear tyre asked to drive hard
  has less left to hold the car sideways, so flooring a rear-drive truck out
  of a bend steps its tail out.
- **The handbrake turn** is the rear's grip multiplied down while it is held.
- **Trail braking** is weight transfer: a car that brakes into a bend turns
  in harder than one that coasts in.
- **Two wheels in the grass** drag that side back and pull the car towards
  it, because drag acts at each wheel.

### Every driver number is an acceleration or a speed

`power` is px/s² from a standstill, fading to nothing at `topSpeed` — an
electric motor, which is what an RC truck has, and why the pace comes in a
curve. `braking` is px/s². `grip` is the most sideways acceleration one axle
holds on tarmac: the cornering limit, in the units a designer can check
against a bend, since a car at `v` round a radius `r` needs `v²/r`.
`cornering` is how steeply the tyre's force builds with slip. This is the
lesson `wheels` paid for with torques, carried across rather than relearned.

### Two things the solver does that are easy to miss

- **The tyre's force is capped at whatever would cancel the axle's sideways
  speed in one substep.** A stiff tyre in an explicit solver otherwise
  overshoots and rings at low speed; the cap is the implicit bound that
  keeps it stable at any step size.
- **The body is a capsule** — two discs of the car's width along its length —
  for walls, props and other cars. Impulses act at the contact point, so a
  car clipped on the rear quarter spins. It is also cheap enough that eight
  cars and a table of cereal collide every substep.

### Height

The track is flat, with a height channel. A ramp sets a vertical speed from
the speed along it; `feel.gravity` brings the car back; nothing grips in the
air, so a car flies where it was going. A car in the air passes over props
shorter than it is high and over holes, and is not hit by bombs. Walls are as
tall as they need to be: a ramp that could clear a barrier would put a car
outside a walled circuit with no way back.

## The field

The computer's cars are **part of the simulation**. At the top of every step
the world asks `racingDriverInput` what each of them would press — from state
alone, before any car moves — and steps the car it gets back exactly as it
steps a player's. That buys three things:

- **Two machines race the same field**, and a rollback re-drives it through
  the corrected past. In a co-op race the field costs nothing to keep in
  sync, because nothing about it crosses the wire.
- **It is an autopilot.** A game can hand any seat to it — an attract mode,
  a player who dropped out of a co-op race, a finished player's cool-down
  lap, which the world does itself.
- **It is the reference driver.** The suite drives the sample tracks with it.

How it drives is two problems. **Where**: a point on the racing line a
speed-dependent distance ahead, and the wheel turned towards it. The line is
the route's own, built once — towards the inside of each bend in proportion
to how tight it is and the road there is to use, smoothed so it drifts
across on the way in — shifted by each driver's `line` so a field does not
queue in single file. **How fast**: a speed profile built once per car, the
most each bend allows (`v = sqrt(grip / curvature)`) walked backwards so every
braking zone starts early enough; `skill` scales both budgets.

A driver's character is `skill`, `line` and `aggression`, which are numbers
in the track document. Its weapons fire on a **cadence** rather than a dice
roll: the trigger can only be pulled on some ticks, fewer the calmer the
driver. A car that has stopped making progress resets, which costs what a
fall does. And `rules.catchup` is RC Pro-Am's rubber band: a computer car
behind the best player gets a slightly stronger engine and one ahead a
slightly weaker one, applied through the same `pace` multiplier a turbo uses.

## The rules

- **Laps are distance.** Cars start on the grid a little behind the line, so
  the first crossing is the start and not a lap; a lap counts when the car's
  distance passes a whole lap beyond its last one. Checkpoints are split
  times. Driving backwards over the line takes distance away, and moving
  backwards along the route for long enough is a `wrongWay` event.
- **Positions follow distance** — finished cars first, in finishing order.
- **A fall** is a grounded car whose centre is over a hole, a drop band or
  the table's edge. It is put back at the nearest *safe* sample at or behind
  where it was, on the centreline, briefly a ghost; the distance it had not
  legitimately kept is taken off it, so a fall costs places as well as time.
  Safe means no hole, ramp, zipper, oil or fixed prop — **and not within a
  run-up of a ramp or a hole.** The first race run on the first sample put
  all four cars back at the lip of the pit they had failed to jump; each
  rolled onto the ramp too slowly to launch, fell, and was put back at the
  same lip for ever. On an open track, `rules.leash` puts back a car that
  wandered too far from the route, which is also what makes cutting across
  the table pointless.
- **Pickups** are collected by driving over them and come back after
  `respawn` seconds: missiles and bombs as rounds, a turbo that fires at
  once, points, and **upgrades** — a fraction on power, top speed or grip for
  the rest of the race. A championship carries upgrades from race to race by
  building the next race's car from them (`options.cars`), which keeps the
  race itself ignorant of championships.
- **Weapons**, when the rules allow them: a missile flies from the nose and
  spins the car it hits, never the one that fired it; a bomb waits on the
  road, armed after a moment, for whoever comes next. A hit keeps a third of
  the car's speed and spins it; so does oil.

### Elimination

`rules.mode: "elimination"` is Micro Machines' head-to-head, on any track.
One shared view follows the leader; a car whose centre leaves `rules.view`
is out of the round; the last car in view takes a point; after a pause,
everyone restarts together, standing, at the survivor's place. First to
`rules.target` wins, or the most points when the leader completes
`rules.laps`.

**The camera is simulation, not presentation**, for exactly this reason —
the one `wheels` gave for its camera waking props. What it can see decides
who is out, so two machines whose cameras drifted would knock out different
cars. Outside elimination a game may ignore `state.camera` and frame each
player itself.

### Practice: drive from here

`createRace(track, { start: { along, offset, speed } })` starts a practice
run anywhere on the route — the button an editor puts beside a bend. The
Platformer's biggest gap was that play always began at stage 1, because its
engine never took a start position; here it is one option, and cheap,
because a car's place on the route is already its state.

The first seat's car sits `along` px past the line and `offset` px right,
kept on the road or its verge, facing the way the lap goes, moving at
`speed`; anyone else lines up behind it in single file, whatever the pole
rule says, since the car that is *here* is the one being tested. There are
no lights unless the options' rules give a countdown. Each car's distance
starts at the ground left to the line, negative, which is the whole trick:
**the lap clock starts when a car first crosses the line**, so the first lap
a practice run reports is a flying lap — the suite checks it against the
flying lap of a race from the grid, same car, same line, within 3%. The
start is one of the race's options, so the recorder keeps it and a practice
run replays.

## Done is two raceable tracks

The rule PLATFORMER.md set, because a feature list is a thing you can finish
while the result is unplayable. Both ship as data in `racing/samples.js`:

- **Stadium Circuit** — the RC Pro-Am shape. A walled circuit of about
  4,600 px: the start-finish straight with a ramp over a pit halfway down it,
  a square corner, the long side with a zipper before the top hairpin, a dive
  into the infield and out of a tight U with a puddle on its inside line, a
  chicane with oil on it. Missiles, bombs, letters and a motor upgrade on the
  road; three computer trucks, one of them keen on its missiles.
- **Breakfast Table** — the Micro Machines shape. A figure of eight crossing
  itself round a cereal bowl and a juice glass, on a table whose edge is a
  drop; the table is two leaves with a gap across the whole of it, jumped off
  a ruler twice a lap; spilled milk on the outside of a corner beside the
  edge; cereal lining a bend, pushable; no weapons.

The suite asserts that the computer's own driver finishes both from a seat
without a fall, and that the whole field finishes both on its own. It
asserts the complement too: **a driver who never brakes is slower round
both, and meets the stadium's walls doing it.** That half is the one that
failed first. The draft stadium could be driven flat out — a driver who
never lifted lapped it faster than one who did — because the truck's grip
let it take every corner at top speed. Its grip came down until the track
had to be driven, and the test was confirmed to fail with the old number.

What the table does not yet do is claim a careless driver off its edge: the
reckless driver loses time there, sliding wide, but the corners sit far
enough in that it recovers. A tighter table is an authoring change, not an
engine one.

## The editor's half

`racing/authoring.js` is what a track editor needs that a race does not,
kept headless so node pins it before any editor draws it — the Platformer's
lesson that the engine owns what describes its own document.

**Route edits keep things on the ground.** Every edit takes a track and
returns a new, normalized one, and anchors anything placed by fraction of the
lap first, so nothing slides when the lap's length changes. Inserting a node
splits a stretch on the curve and hands what lay past the split to the new
node; removing one hands its things to the node before, the same distance
round; making a node the start rotates the node list, which leaves a closed
spline exactly where it was; reversing turns the node list round, moves each
stretch's surface and walls to the node that now begins it — left for right —
and re-anchors everything from the other end. The tests measure each in
pixels: nothing moves more than a fiftieth of one, except what lies on a
stretch the edit reshapes.

**The numbers are held to the engine.** A jump's flight is the rig's own
flight, substep for substep, and matches it to half a pixel; the speed a jump
needs is found from it by halving, and cars raced at that speed clear the
hole while cars a few percent short fall in. The ramp's start and the hole's
far edge are found on the racing line to a sixteenth of a pixel, so the
number does not step as a ramp is dragged. The lap estimate runs the field's
pace profile forward with the motor's fade and the drags — the pass the
profile leaves out — **along the racing line**, which cuts every bend: the
first version measured the centreline and was 9% slow round the stadium. It
is within 3% of the reference driver's flying lap round both samples.

**The checks say where.** Without driving: bends that fold, crowded nodes, a
road off the table, a hole on the racing line with no ramp before it, a jump
the car cannot carry the speed for, pickups and patches nobody can reach, and
hazards on the grid — found where the cars really line up, by building a
race. Driving: `checkRacingTrack` races the whole field headless, weapons off
and no catch-up, and marks every fall, wedge and hard wall hit, merged by
place and counted. Both samples come back clean; a test builds a track to fail
each check and asserts the problem is found, and where.

**The panels are data** (`racing/fields.js`): a `core/fields` table for the
track, a node, a patch, a pickup, a prop, a decoration, the feel, a car, a
driver, the rules and the look. They promise the two things the Platformer's
parity plan found broken twice: every value a track keeps has a row, and every
value a row can produce survives a save. The second is tested by behaviour,
not by comparing numbers: each row's minimum, maximum and every option is
written through `normalizeRacingTrack` and read back — over five hundred
values. The easy one to get wrong is a lap fraction: its slider must stop
short of 1, which saves as 0, and the test fails when it does not (seen, by
setting it to 1). The feel, car and rules tables read the
contract's own frozen range tables, so those cannot drift at all; the two
rules a panel cannot express — a car's length at least its width, its
wheelbase at most its length — are said in the rows' help and held by the
test.

## Co-op

Per-seat inputs from the first slice, up to four seats and the field
together, capped at eight cars. The race is the same world for every seat:
versus, and the head-to-head. Nothing but the seats' inputs crosses a wire;
the field is driven from state, so it needs none.

`tests/racing-coop.test.mjs` is AGENTS.md step 10 for this pack: two
simulated clients race the stadium **with its whole field** over three links
and one that degrades mid-race, checked against a referee holding both
inputs. The field is the reason to run it that way — it fires, drops and
collects on its own from state, so a rollback that restored anything short of
the whole race would change its next decision. It was seen to fail when
`restore()` skipped the bombs on the road.

## Determinism

The hot path is `+ - * /`, comparisons and `Math.sqrt`; the two angles —
heading and steering lock — go through `core/trig`; the substep count is
fixed. Ties are broken by index everywhere a sort or a nearest-point search
could otherwise differ. The computer's driver is inside that boundary, and
snaps its own output through `core/stick`, so the autopilot's input is
exactly what a recorder would write down. There is no randomness anywhere in
the module.

The suite asserts what that buys: two races from the same inputs agree bit
for bit — with the whole field, weapons, pickups and the jump in them — a
snapshot restores exactly, a recording replays to the race it claims to be
(the field needs no tape), and no banned `Math` function or clock is
reachable from a step, the drivers included.

## What version one does not do

- **No bridges.** The route is one level; decision 2.
- **The field does not see hazards.** It drives the racing line at the
  speed the bends allow, so it goes through the stadium's puddle and does
  not steer round oil. A hazard offset per sample, built with the line, is
  the natural addition.
- **No track editor.** A track is a node list and a few patch lists — small
  enough to hand-write and to share in a link. The editor is a product of
  its own, the Racer Construction Set, built in its own repository on
  2026-09-25 from [RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md);
  version 2 of the format and `racing/authoring.js` are the pack's half of
  it.
- **No split screen.** A game that wants one frames each seat itself;
  outside elimination the simulation's camera is only a suggestion.
- **Micro Machines' vehicles.** Speedboats, tanks and helicopters are cars
  with different numbers — a boat is a car on water with water's drag turned
  down, a tank a car that fires — and none of them ships.
- **Nothing is drawn.** Read `race.route` once and `race.state` after a
  step; drive sounds and effects from `drainEvents()`.

## Where it lives

| File | Responsibility |
|---|---|
| [`racing/contract.js`](../packages/arcade/racing/contract.js) | what a track says: the route, surfaces, cars, patches, pickups, props, the field, the rules, input |
| [`racing/track.js`](../packages/arcade/racing/track.js) | the route, built: the spline, the samples, the racing line, safe points, and the queries |
| [`racing/car.js`](../packages/arcade/racing/car.js) | the rig — a rigid body on two friction-limited axles |
| [`racing/driver.js`](../packages/arcade/racing/driver.js) | the computer's driver and its speed profile |
| [`racing/world.js`](../packages/arcade/racing/world.js) | the race — `createRace`, laps, weapons, elimination, snapshot, restore, events |
| [`racing/document.js`](../packages/arcade/racing/document.js) | a track as a save file and a share link |
| [`racing/authoring.js`](../packages/arcade/racing/authoring.js) | the editor's half: route edits that keep placements, jump sizing, the lap estimate, the checks |
| [`racing/fields.js`](../packages/arcade/racing/fields.js) | every panel as a `core/fields` table |
| [`racing/replay.js`](../packages/arcade/racing/replay.js) | a race as the inputs that produced it |
| [`racing/samples.js`](../packages/arcade/racing/samples.js) | the two proof games, as data |
