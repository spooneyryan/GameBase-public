# 3D views

`@ccllc/arcade/view3d` draws a top-down game a second way: from a camera
behind a car or in its driver's seat, with the map stood up into ground and
everything that moves as a model. It is Carnage's chase and cockpit views
(2026-12-19), moved into GameBase so the next game, and the Racer
Construction Set, get them without writing them again.

## What it is and is not

It is **presentation**. The 3D view reads the same state the top-down view
draws and writes nothing back. So:

- changing view changes nothing the simulation, a replay or the pairing token
  depends on;
- two players online can each be in a different view;
- a camera, a shake or a model may use the wall clock and `Math.random`.

It is not a 3D simulation. The world is still flat with a height channel
where the game has one (the racing pack's jumps): a 3D view shows the game
you already have from another place.

## three.js is handed in

Every part that draws takes the three namespace as its first argument. The
package imports nothing, keeps its rule of no dependencies, and a game that
never opens a 3D view never loads three. Load it the first time a player asks:

```ts
let view: RacingView3d | null = null;

async function open3d(canvas: HTMLCanvasElement) {
  const [THREE, { createRacingView3d }] = await Promise.all([
    import("three"),
    import("@ccllc/arcade/view3d/racing"),
  ]);
  view = createRacingView3d(THREE, canvas);
}
```

A bundler puts both in a chunk of their own. The game adds `three` to its own
dependencies, and `@types/three` to its devDependencies for TypeScript; pick
the same minor version GameBase tests against (the root `package.json`).

## Two canvases

The 3D picture goes on a WebGL canvas under the game's own 2D canvas, which
stays on top for everything flat: the HUD, the minimap, names, arrows. Clear
the 2D canvas to transparent while a 3D view is up. `render` returns a
**projector** per view, and `projector.toScreen(x, y, h)` says where a point
of the world lands on the screen, and whether it is in front of the camera,
so a name can sit over a car's roof.

Split screen is a list of rectangles: each view is drawn into its own part
of the one canvas, with its own camera.

## The pieces

| Piece | Module | Needs three | For |
|---|---|---|---|
| `chaseShot`, `cockpitShot`, `createFollowCamera`, `projectToView` | `rig` | no | where a camera riding with a car goes |
| `createMeshBuilder`, `hash`, `rgb` | `mesh` | no | flat-shaded triangles as arrays |
| `buildTileTerrain` | `tiles` | no | a tile map stood up, and its heights |
| `createStage3d` and the rest of `stage` | `stage` | yes | sky, sun, shadow, lamps, particles, marks, views |
| `createCarKit`, `buildSimpleCar`, `poseCarModel` | `cars` | yes | cars from parts |
| `racingTrackMesh`, `createRacingView3d` | `racing` | the second | a race from `@ccllc/arcade/racing` |

The plain-number parts are tested in node (`packages/arcade/tests/view3d.test.mjs`).
What three.js makes of them can only be judged in a browser.

### Cameras

`createFollowCamera()` is one view's camera. Each frame, `follow(pose, dt)`
with the car's pose, then `shot('chase' | 'cockpit', options)` for where the
camera goes. Its heading trails the car's; `pan(dx, dy)` turns and tilts it
while `hold(true)`, and let go of it swings back; `kick(amount)` shakes it; a
jump of more than 200 starts it again behind the car.

The chase camera takes a `heightAt(x, y)`. Where something stands between
the car and the camera, the camera pulls in and lifts, so the player never
looks at the inside of a wall. `buildTileTerrain` gives one.

The numbers are Carnage's, for a car about 64 long. A smaller car scales
them: `createRacingView3d` passes `distance`, `chase` and `cockpit` options
in proportion to the car's length.

### Tile terrain

`buildTileTerrain({ cols, rows, cells }, { stand })` says how each tile code
stands: `floor` (the game draws its own floor), `mound` (rock that rises a
level a tile in from its edge, tapers as it climbs, and keeps climbing into a
rim past the map's edge), `block` (flat-topped, with a stripe across every
other one) or `pit` (walls facing in, a floor below). Every number and colour
is an option; the defaults are Carnage's, and with them it gives Carnage's
arenas triangle for triangle.

### The stage

`createStage3d(THREE, canvas)` makes the renderer, the scene, the sky and the
lights. A game adds its own meshes to `stage.scene`, sets
`stage.weather({...})` and `stage.fitShadow(...)` when the map changes, and
each frame calls `stage.render(views, aim, { dt, shadows })`, where
`aim(view, camera)` points that view's camera (usually
`stage.aimAt(camera, follow.shot(...), fov)`). `before` and `after` run round
each view's draw: Carnage hides the driver's own cabin there.

`stage.billboards` draws every particle as a camera-facing square in one
call, and `billboards.burst(burstFrame(runtime), x, lift, z, scale)` stands a
designed explosion up. `stage.decals` lays skids, scorches and shadows on
the ground in one call. Both are cleared and filled every frame:
`begin`, add, `end`.

The shadow map is redrawn only on frames that ask for shadows, and is one map
over the whole ground. A phone may want `shadows: false`; draw a
`decals.blob` under each car instead.

### Cars

`createCarKit(THREE, { livery, dark })` puts a car together from boxes,
drums, slabs cut from a top-down outline (`roundRect` makes one), wheels
that steer and roll, and lights; parts marked `cabin` are hidden from the
car's own cockpit view. Carnage's seven models are built with it.
`buildSimpleCar` is a buggy fitted to any length and width, for a game
without models. `poseCarModel(rig, car, dt)` puts a model where the
simulation has the car, its wheels steered and rolled.

## A race

`createRacingView3d(THREE, canvas, options)` is the whole thing for the
racing pack. Each frame:

```ts
const projectors = view.render(race, [{ x: 0, y: 0, w, h, seat: 0 }], { mode: "chase", dt });
```

It builds the track the first time it sees a route: road and verges by
surface, kerbs, the chequered line, patches, walls standing on the edge of
their band and drops as holes, read off the same samples the solver uses.
Props and decorations stand up as plain shapes in their colours. Pickups
turn in the air. Cars are `buildSimpleCar`s in their liveries.

What it does not do yet: sprites. A track's art for cars, props and
decorations draws in the top-down views only; in 3D they are plain shapes.

## Checking it

1. `node --test packages/arcade/tests/view3d.test.mjs`: the cameras, the
   terrain, the race's track as triangles, the simple car.
2. In a browser: open the game, switch to a 3D view, drive into a wall and
   along it, turn the camera with a drag and let go, split the screen. In
   the console, `renderer.info.render.calls` says how many draws a frame
   costs.
3. A hidden browser tab gets no animation frames, so a check from a test
   driver either shows the tab or pumps frames by hand.
