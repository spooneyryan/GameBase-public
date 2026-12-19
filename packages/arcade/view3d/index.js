// @ccllc/arcade/view3d — a top-down game seen in 3D, from a car.
//
// The same simulation, drawn a second way: a camera behind a car or in its
// driver's seat, the map stood up into ground, and everything that moves as a
// model. Presentation only: it reads the game's state and writes nothing
// back, so two players online can each be in a different view, and changing
// view changes nothing the game agrees on.
//
// three.js is handed in, never imported: this package depends on nothing,
// and a game loads three the first time a player asks for a 3D view
// (`const THREE = await import('three')`), in a chunk of its own.
//
//   rig     where the chase and cockpit cameras go; a camera that follows
//   mesh    triangles as flat arrays; a repeatable hash
//   tiles   a tile grid stood up: mounds, blocks and pits, and their heights
//   stage   the three.js stage: sky, sun and one shadow map, blast lamps,
//           particles, ground marks, a camera and a projector per view
//   cars    cars from boxes, drums and slabs, and one ready-made
//
// `@ccllc/arcade/view3d/racing` draws a race from @ccllc/arcade/racing with
// all of it. Coordinates are the game's: x and y on the ground, and a height
// above it, which a y-up world calls (x, h, y).
//
// From Carnage's 3D views (2026-12-19). See docs/VIEW3D.md.

export { CHASE_DEFAULTS, chaseShot, cockpitShot, createFollowCamera, projectToView, turnToward } from './rig.js';
export { createMeshBuilder, hash, rgb } from './mesh.js';
export { TILE_STANDS, TILE_TERRAIN_DEFAULTS, buildTileTerrain } from './tiles.js';
export { SUN_DIRECTION, createBillboards, createDecals, createGroundPicture, createPool, createStage3d, gritTexture, meshFromData, seededStream } from './stage.js';
export { buildSimpleCar, carMaterials, carRig, createCarKit, poseCarModel, roundRect } from './cars.js';
