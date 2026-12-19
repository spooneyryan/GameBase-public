// @ccllc/arcade/view3d: the sums that need no drawing library (the cameras,
// the tile terrain, a race's track as triangles), and the cars, which three.js
// can build in node without a screen. What the stage draws is checked in a
// browser (docs/VIEW3D.md says how).

import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

import {
  CHASE_DEFAULTS,
  buildSimpleCar,
  buildTileTerrain,
  chaseShot,
  cockpitShot,
  createFollowCamera,
  createMeshBuilder,
  hash,
  poseCarModel,
  projectToView,
  rgb,
  turnToward,
} from "../view3d/index.js";
import { RACING_LAYERS, RACING_WALL_3D, racingTrackMesh } from "../view3d/racing.js";
import { RACING_EDGE_WALL, buildRacingTrack, normalizeRacingTrack, racingSamples } from "../racing/index.js";

const samples = () => racingSamples().map((entry) => ({ ...normalizeRacingTrack(entry.build()), name: entry.label }));

const TILE = 40;
const COLS = 30;
const ROWS = 20;
const STAND = ["floor", "mound", "block", "pit"];

/** An open grid with patches of [code, col, row, wide, high]: 1 mound, 2 block, 3 pit. */
function gridWith(...patches) {
  const cells = new Uint8Array(COLS * ROWS);
  for (const [code, col, row, wide = 1, high = 1] of patches) {
    for (let r = row; r < row + high; r += 1) for (let c = col; c < col + wide; c += 1) cells[r * COLS + c] = code;
  }
  return { cols: COLS, rows: ROWS, cells };
}

function trianglesIn(mesh, x0, z0, x1, z1) {
  const out = [];
  for (let i = 0; i < mesh.positions.length; i += 9) {
    const corners = [0, 3, 6].map((o) => [mesh.positions[i + o], mesh.positions[i + o + 1], mesh.positions[i + o + 2]]);
    if (corners.every(([x, , z]) => x >= x0 - 0.01 && x <= x1 + 0.01 && z >= z0 - 0.01 && z <= z1 + 0.01)) {
      out.push({ corners, normal: [mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]] });
    }
  }
  return out;
}

const facing = (triangles, nx, ny, nz) =>
  triangles.filter((t) => Math.abs(t.normal[0] - nx) < 0.01 && Math.abs(t.normal[1] - ny) < 0.01 && Math.abs(t.normal[2] - nz) < 0.01);

function assertSound(mesh, name) {
  assert.equal(mesh.positions.length % 9, 0, `${name}: whole triangles`);
  assert.equal(mesh.normals.length, mesh.positions.length);
  assert.equal(mesh.colors.length, mesh.positions.length);
  assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2);
  for (const list of [mesh.positions, mesh.normals, mesh.colors, mesh.uvs]) {
    for (let i = 0; i < list.length; i += 1) assert.ok(Number.isFinite(list[i]), `${name}: a number that is not one`);
  }
  for (let i = 0; i < mesh.normals.length; i += 3) {
    const length = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
    assert.ok(Math.abs(length - 1) < 0.001, `${name}: a normal of length ${length}`);
  }
}

// -- tiles ---------------------------------------------------------------------

test("a block stands on its tile: a flat top at its height and four sides facing out, on the tile's edges", () => {
  const terrain = buildTileTerrain(gridWith([2, 10, 8]), { stand: STAND });
  const x0 = 10 * TILE;
  const z0 = 8 * TILE;
  const block = trianglesIn(terrain.mesh, x0, z0, x0 + TILE, z0 + TILE);
  assert.ok(facing(block, 0, 1, 0).some((t) => t.corners.every(([, y]) => Math.abs(y - 46) < 0.01)), "the top is at block height");
  for (const [nx, nz, axis, at] of [[-1, 0, 0, x0], [1, 0, 0, x0 + TILE], [0, -1, 2, z0], [0, 1, 2, z0 + TILE]]) {
    const side = facing(block, nx, 0, nz);
    assert.equal(side.length, 2, `two triangles face (${nx}, ${nz})`);
    for (const t of side) for (const corner of t.corners) assert.ok(Math.abs(corner[axis] - at) < 0.01);
  }
});

test("a mound tapers as it rises, its foot on its outline, and nothing overhangs", () => {
  const SIDE = 5;
  const terrain = buildTileTerrain(gridWith([1, 12, 9, SIDE, SIDE]), { stand: STAND });
  const x0 = 12 * TILE;
  const z0 = 9 * TILE;
  const mound = trianglesIn(terrain.mesh, x0, z0, x0 + TILE * SIDE, z0 + TILE * SIDE);
  let highest = 0;
  for (const t of mound) {
    for (const [x, y, z] of t.corners) {
      highest = Math.max(highest, y);
      if (y > 0.01) continue;
      const onEdge = Math.abs(x - x0) < 0.01 || Math.abs(x - (x0 + TILE * SIDE)) < 0.01 || Math.abs(z - z0) < 0.01 || Math.abs(z - (z0 + TILE * SIDE)) < 0.01;
      assert.ok(onEdge, "a corner on the ground is on the mound's outline");
    }
    assert.ok(t.normal[1] > -0.01, "no face looks down");
  }
  assert.ok(highest > 58 + 20, "the middle stands higher than the rim");
});

test("a pit is a hole: a floor below the ground, walls facing into it", () => {
  const terrain = buildTileTerrain(gridWith([3, 6, 6, 2, 2]), { stand: STAND });
  const x0 = 6 * TILE;
  const z0 = 6 * TILE;
  const pit = trianglesIn(terrain.mesh, x0, z0, x0 + TILE * 2, z0 + TILE * 2);
  const floor = facing(pit, 0, 1, 0);
  assert.equal(floor.length, 8);
  for (const t of floor) for (const [, y] of t.corners) assert.equal(y, -terrain.pitDepth);
  assert.equal(facing(pit, 1, 0, 0).filter((t) => t.corners.every(([x]) => Math.abs(x - x0) < 0.01)).length, 4, "the west wall faces east, into the pit");
});

test("heights: nothing on open ground, a block where there is one, the rim past the edge", () => {
  const terrain = buildTileTerrain(gridWith([2, 10, 8], [1, 14, 8]), { stand: STAND });
  assert.equal(terrain.heightAt(5 * TILE + 3, 5 * TILE + 3), 0);
  assert.equal(terrain.heightAt(10 * TILE + 20, 8 * TILE + 20), 46);
  assert.ok(terrain.heightAt(14 * TILE + 20, 8 * TILE + 20) >= 58);
  assert.equal(terrain.heightAt(-10, 50), terrain.beyond);
  assert.ok(terrain.beyond > 58 + 3 * 30);
});

test("the terrain is sound, the same every time, and follows its options", () => {
  const grid = gridWith([1, 2, 2, 6, 4], [2, 12, 3, 3, 1], [3, 20, 10, 3, 3], [1, 25, 15, 4, 4]);
  const a = buildTileTerrain(grid, { stand: STAND });
  assertSound(a.mesh, "terrain");
  const b = buildTileTerrain(grid, { stand: (code) => STAND[code] });
  assert.deepEqual(a.mesh.positions, b.mesh.positions, "a function and a list say the same");
  const tall = buildTileTerrain(grid, { stand: STAND, blockTop: 80, tile: 32, colours: { stripe: null } });
  assert.equal(tall.heightAt(12 * 32 + 5, 3 * 32 + 5), 80);
  assert.ok(tall.mesh.positions.length < a.mesh.positions.length, "no stripes, fewer triangles");
});

// -- the cameras ---------------------------------------------------------------

test("the chase camera sits behind and above, looking ahead of the car", () => {
  const pose = { x: 500, y: 400, heading: 0 };
  const shot = chaseShot(pose, 0, 190);
  assert.ok(Math.abs(shot.x - (500 - 190)) < 0.01 && Math.abs(shot.y - 400) < 0.01);
  assert.ok(Math.abs(shot.h - (CHASE_DEFAULTS.base + 190 * CHASE_DEFAULTS.lift)) < 0.01);
  assert.ok(shot.tx > pose.x, "it looks ahead");
});

test("a wall behind the car pulls the chase camera in and lifts it", () => {
  const terrain = buildTileTerrain(gridWith([2, 8, 4, 1, 12]), { stand: STAND });
  const pose = { x: 11 * TILE, y: 9 * TILE, heading: 0 };
  const free = chaseShot(pose, 0, 190);
  const pulled = chaseShot(pose, 0, 190, { heightAt: terrain.heightAt });
  assert.ok(pulled.x > 9 * TILE, "in front of the block");
  assert.ok(pulled.x > free.x);
  assert.ok(pulled.h > CHASE_DEFAULTS.base + (pose.x - pulled.x) * CHASE_DEFAULTS.lift, "and higher than it would be that close");
});

test("the cockpit camera sits at the eye and looks along the heading, turned by a drag", () => {
  const pose = { x: 100, y: 100, heading: Math.PI / 2 };
  const ahead = cockpitShot(pose, 5, 22);
  assert.ok(Math.abs(ahead.y - 105) < 1e-9 && ahead.ty > ahead.y && Math.abs(ahead.tx - ahead.x) < 1e-6);
  assert.ok(ahead.th < 22, "a little down");
  const turned = cockpitShot(pose, 5, 22, Math.PI / 2);
  assert.ok(turned.tx < turned.x, "turned a quarter, it looks west");
  const toy = cockpitShot(pose, 2, 6, 0, 0, { reach: 60, drop: 3 });
  assert.ok(Math.abs(toy.th - 3) < 1e-9 && Math.abs(toy.ty - (102 + 60)) < 1e-9);
});

test("turnToward goes the short way round", () => {
  assert.ok(Math.abs(turnToward(3, -3, 1) - (-3 + Math.PI * 2)) < 1e-9);
  assert.ok(Math.abs(turnToward(0.1, 0.3, 0.5) - 0.2) < 1e-9);
});

test("a following camera trails the car, swings back after a drag, starts again after a jump, and shakes", () => {
  const cam = createFollowCamera();
  cam.follow({ x: 0, y: 0, heading: 0 }, 1 / 60);
  assert.equal(cam.yaw, 0, "placed behind the car");
  for (let i = 0; i < 6; i += 1) cam.follow({ x: i, y: 0, heading: 1 }, 1 / 60);
  assert.ok(cam.yaw > 0 && cam.yaw < 1, "trailing the car's turn");
  cam.hold(true);
  cam.pan(-100, 50);
  for (let i = 0; i < 200; i += 1) cam.follow({ x: 6, y: 0, heading: 1 }, 1 / 60);
  assert.ok(cam.turn > 0.5 && cam.tilt > 0.1, "held, a drag stays");
  cam.hold(false);
  for (let i = 0; i < 300; i += 1) cam.follow({ x: 6, y: 0, heading: 1 }, 1 / 60);
  assert.ok(Math.abs(cam.turn) < 0.01 && Math.abs(cam.tilt) < 0.01, "let go of, it swings back");
  cam.follow({ x: 900, y: 0, heading: -2 }, 1 / 60);
  assert.equal(cam.yaw, turnToward(-2, -2, 1), "a jump starts it again behind the car");
  const still = cam.shot("chase", { distance: 100 });
  cam.kick(20);
  const shaken = cam.shot("chase", { distance: 100, random: () => 1 });
  assert.ok(shaken.x > still.x, "a knock moves it");
  for (let i = 0; i < 60; i += 1) cam.follow({ x: 900, y: 0, heading: -2 }, 1 / 60);
  assert.equal(cam.shake, 0, "and settles");
  const eye = cam.shot("cockpit", { eye: { x: 4, h: 20 } });
  assert.equal(eye.h, 20);
});

test("a point straight ahead of the camera lands in the middle of its view", () => {
  const camera = new THREE.PerspectiveCamera(60, 2, 1, 1000);
  camera.position.set(0, 10, 0);
  camera.lookAt(100, 10, 0);
  camera.updateMatrixWorld();
  const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const view = { x: 20, y: 30, w: 400, h: 200 };
  const middle = projectToView(m.elements, view, 100, 0, 10);
  assert.ok(Math.abs(middle.x - 220) < 1e-6 && Math.abs(middle.y - 130) < 1e-6 && middle.ahead);
  assert.ok(projectToView(m.elements, view, 100, 0, 30).y < 130, "higher is further up");
  assert.equal(projectToView(m.elements, view, -100, 0, 10).ahead, false, "behind is not ahead");
});

// -- small things ----------------------------------------------------------------

test("hash is repeatable and between 0 and 1; rgb reads both spellings", () => {
  assert.equal(hash(3, 4, 5), hash(3, 4, 5));
  for (let i = 0; i < 200; i += 1) {
    const v = hash(i, i * 7, i % 3);
    assert.ok(v >= 0 && v < 1);
  }
  assert.deepEqual(rgb("#ff0000"), [1, 0, 0]);
  assert.deepEqual(rgb("#0f0"), [0, 1, 0]);
});

test("a mesh builder turns a side round to face the way it is asked to", () => {
  for (const [nx, nz] of [[1, 0], [-1, 0]]) {
    const builder = createMeshBuilder();
    builder.side(0, 0, 0, 10, 0, 0, 5, 5, nx, nz, [1, 1, 1], [1, 1, 1]);
    const mesh = builder.build();
    assert.equal(builder.triangles, 2);
    assert.ok(Math.abs(mesh.normals[0] - nx) < 1e-6, `faces (${nx}, ${nz})`);
  }
});

// -- racing ----------------------------------------------------------------------

test("every sample track builds into a sound road, its walls standing where its edges are walls", () => {
  for (const sample of samples()) {
    const route = buildRacingTrack(sample);
    const { ground, walls } = racingTrackMesh(route, sample.look);
    assertSound(ground, `${sample.name} ground`);
    assertSound(walls, `${sample.name} walls`);
    for (let i = 1; i < ground.normals.length; i += 3) assert.ok(ground.normals[i] > 0.99, `${sample.name}: the ground faces up`);
    const heights = new Set();
    for (let i = 1; i < ground.positions.length; i += 3) heights.add(ground.positions[i]);
    assert.ok(heights.has(Math.fround(RACING_LAYERS.road)) && heights.has(Math.fround(RACING_LAYERS.line)), "road and line, on their layers");
    const walled = Array.from(route.edgeLeft).concat(Array.from(route.edgeRight)).some((code) => code === RACING_EDGE_WALL);
    let tallest = 0;
    for (let i = 1; i < walls.positions.length; i += 3) tallest = Math.max(tallest, walls.positions[i]);
    if (walled) assert.equal(tallest, RACING_WALL_3D.tall, `${sample.name}: its walls stand`);
    for (let i = 1; i < walls.normals.length; i += 3) assert.ok(walls.normals[i] > -0.01, `${sample.name}: no wall faces down`);
  }
});

test("the road's own colours: each sample's surface colour is on its road", () => {
  for (const sample of samples()) {
    const route = buildRacingTrack(sample);
    const { ground } = racingTrackMesh(route, sample.look);
    const [r, g, b] = rgb(sample.look.surfaces[route.surface[0]]);
    let found = false;
    for (let i = 0; i < ground.colors.length && !found; i += 3) {
      found = Math.abs(ground.colors[i] - r) < 1e-6 && Math.abs(ground.colors[i + 1] - g) < 1e-6 && Math.abs(ground.colors[i + 2] - b) < 1e-6;
    }
    assert.ok(found, sample.name);
  }
});

// -- cars --------------------------------------------------------------------------

test("a simple car is as long and as wide as asked, on its wheels, and goes where the car is", () => {
  const car = buildSimpleCar(THREE, { length: 26, width: 15, livery: "#ff5a4f", dark: "#222222" });
  car.group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(car.group);
  assert.ok(Math.abs(box.max.x - box.min.x - 26) < 26 * 0.12, `length ${box.max.x - box.min.x}`);
  assert.ok(box.max.z - box.min.z >= 15 * 0.9 && box.max.z - box.min.z < 15 * 1.6, `width ${box.max.z - box.min.z}`);
  assert.ok(Math.abs(box.min.y) < 0.01, "on the ground");
  assert.equal(car.wheels.length, 4);
  assert.equal(car.steered.length, 2);
  assert.ok(car.cabin.length > 0);
  const forward = poseCarModel(car, { x: 100, y: 50, z: 3, heading: Math.PI / 2, vx: 0, vy: 120, steer: 0.3, braking: true }, 1 / 60);
  assert.ok(Math.abs(forward - 120) < 1e-9);
  assert.deepEqual([car.group.position.x, car.group.position.y, car.group.position.z], [100, 3, 50]);
  assert.ok(Math.abs(car.steered[0].rotation.y + 0.3) < 1e-9);
  assert.ok(car.wheels[0].mesh.rotation.z < 0, "the wheels roll");
  assert.equal(car.brake.emissiveIntensity, 3);
  car.group.updateMatrixWorld(true);
  const nose = new THREE.Vector3(10, 0, 0).applyMatrix4(car.group.matrixWorld);
  assert.ok(nose.z > 50 + 9, "facing down the screen, its nose points to +y");
  car.dispose();
});
