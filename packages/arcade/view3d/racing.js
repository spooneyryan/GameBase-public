// @ccllc/arcade/view3d/racing — a race from @ccllc/arcade/racing, seen from a car.
//
// The racing pack keeps drawing out of the simulation; this is one way to
// draw it, in 3D. The road is read straight off the built route — the same
// samples the solver asks what a wheel is standing on — so the road you see
// and the road you drive cannot disagree: road and verges by surface, kerbs,
// the chequered line, patches, walls standing on the edge of their band and
// drops as holes. Props and decorations stand up as plain shapes in their
// colours, pickups turn in the air, and the cars are `buildSimpleCar`s in
// their liveries, rolled and steered by the state. Each view's camera rides
// with a seat's car: chase or cockpit (./rig.js).
//
// `racingTrackMesh` is plain numbers and tested in node; `createRacingView3d`
// takes three.js, as everything in view3d does.

import { RACING_EDGE_DROP, RACING_EDGE_WALL, RACING_HOLE, racingPointAt } from '../racing/index.js';
import { buildSimpleCar, poseCarModel } from './cars.js';
import { createMeshBuilder, rgb } from './mesh.js';
import { createFollowCamera } from './rig.js';
import { createPool, createStage3d, gritTexture, meshFromData } from './stage.js';

/** How far above the ground each layer lies, so no two fight over a pixel. */
export const RACING_LAYERS = Object.freeze({ verge: 0.3, road: 0.6, kerb: 0.9, patch: 1.2, line: 1.5 });
/** How tall a wall stands, and how wide its rail is at most. */
export const RACING_WALL_3D = Object.freeze({ tall: 14, rail: 9 });

const darker = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/**
 * The static track as triangles: `ground` (verges, road, kerbs, patches, the
 * line) and `walls` (walls and drops). Colours come from the track's look.
 *
 * @param {import('../racing/index.js').RacingBuiltRoute} route
 * @param {import('../racing/index.js').RacingLook} look
 */
export function racingTrackMesh(route, look) {
  const surfaceOf = (code) => rgb(look.surfaces[code] ?? look.surfaces[0] ?? '#4b4f5c');
  const ground = createMeshBuilder();
  const walls = createMeshBuilder();

  /** A flat triangle at height h, wound to face up whichever way its corners go; nothing where it has no area. */
  const flatTri = (builder, p0, p1, p2, h, colour) => {
    // The up component of (p1 - p0) x (p2 - p0), in the ground's (x, z).
    const up = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);
    if (Math.abs(up) < 1e-6) return;
    const [a, b, c] = (up > 0 ? [p0, p1, p2] : [p0, p2, p1]).map(([x, z]) => [x, h, z]);
    const uv = (q) => [q[0] / 160, q[2] / 160];
    builder.tri(a, b, c, colour, colour, colour, uv(a), uv(b), uv(c));
  };
  /** A flat four-cornered piece at height h, corners going round. */
  const flat = (builder, pts, h, colour) => {
    flatTri(builder, pts[0], pts[1], pts[2], h, colour);
    flatTri(builder, pts[0], pts[2], pts[3], h, colour);
  };

  const { roadLeft, roadRight, outerLeft, outerRight } = route.edges;
  const at = (edge, i) => [edge[i * 2], edge[i * 2 + 1]];
  const offroad = surfaceOf(route.offroad);
  const kerb = rgb(look.kerb);
  const kerbWide = 2.5;
  for (let i = 0; i < route.count; i += 1) {
    const j = (i + 1) % route.count;
    flat(ground, [at(outerLeft, i), at(outerLeft, j), at(outerRight, j), at(outerRight, i)], RACING_LAYERS.verge, offroad);
    flat(ground, [at(roadLeft, i), at(roadLeft, j), at(roadRight, j), at(roadRight, i)], RACING_LAYERS.road, surfaceOf(route.surface[i] ?? 0));
    // Kerbs: a stripe just inside each edge of the road, red and white by turns where the look's kerb is white.
    for (const { edge, sign } of [{ edge: roadLeft, sign: 1 }, { edge: roadRight, sign: -1 }]) {
      const tx = route.txs[i];
      const ty = route.tys[i];
      // Inward from the left edge is to the right: (-ty, tx).
      const ix = -ty * sign * kerbWide;
      const iy = tx * sign * kerbWide;
      const tj = [route.txs[j], route.tys[j]];
      const jx = -tj[1] * sign * kerbWide;
      const jy = tj[0] * sign * kerbWide;
      const [ax, ay] = at(edge, i);
      const [bx, by] = at(edge, j);
      const colour = Math.floor(i / 2) % 2 === 0 ? kerb : darker(kerb, 0.55);
      flat(ground, [[ax, ay], [bx, by], [bx + jx, by + jy], [ax + ix, ay + iy]], RACING_LAYERS.kerb, colour);
    }
  }

  // Patches, later on top.
  route.patches.forEach((patch, n) => {
    const colour = patch.surface === RACING_HOLE ? [0.02, 0.02, 0.03] : surfaceOf(patch.surface);
    const h = RACING_LAYERS.patch + n * 0.01;
    if (patch.circle) {
      const steps = 28;
      for (let k = 0; k < steps; k += 1) {
        const a0 = (k / steps) * Math.PI * 2;
        const a1 = ((k + 1) / steps) * Math.PI * 2;
        const p0 = [patch.x + Math.cos(a0) * patch.radius, patch.y + Math.sin(a0) * patch.radius];
        const p1 = [patch.x + Math.cos(a1) * patch.radius, patch.y + Math.sin(a1) * patch.radius];
        flatTri(ground, [patch.x, patch.y], p1, p0, h, colour);
      }
      return;
    }
    const corner = (along, across) => [patch.x + patch.dirX * along - patch.dirY * across, patch.y + patch.dirY * along + patch.dirX * across];
    flat(ground, [corner(-patch.halfLength, -patch.halfWidth), corner(patch.halfLength, -patch.halfWidth), corner(patch.halfLength, patch.halfWidth), corner(-patch.halfLength, patch.halfWidth)], h, colour);
  });

  // The start line: chequered, two rows across the road at distance zero.
  const start = racingPointAt(route, 0, 0);
  const cells = 8;
  for (let k = 0; k < cells; k += 1) {
    const a = -start.half + (k * 2 * start.half) / cells;
    const b = a + (2 * start.half) / cells;
    for (let row = 0; row < 2; row += 1) {
      const f0 = row * 5;
      const f1 = f0 + 5;
      const p = (f, s) => [start.x + start.tx * f - start.ty * s, start.y + start.ty * f + start.tx * s];
      const colour = (k + row) % 2 === 0 ? [0.95, 0.95, 0.95] : [0.08, 0.08, 0.09];
      flat(ground, [p(f0, a), p(f1, a), p(f1, b), p(f0, b)], RACING_LAYERS.line, colour);
    }
  }

  // Walls stand at the outer edge of each verge, a rail as wide as the band allows; drops lie there as holes.
  const wall = rgb(look.wall);
  const wallTop = darker(wall, 1.2).map((v) => Math.min(1, v));
  const wallFoot = darker(wall, 0.6);
  const hole = [0.02, 0.02, 0.03];
  const rail = Math.min(route.band, RACING_WALL_3D.rail);
  const tall = RACING_WALL_3D.tall;
  for (let i = 0; i < route.count; i += 1) {
    const j = (i + 1) % route.count;
    for (const side of [-1, 1]) {
      const code = side < 0 ? route.edgeLeft[i] : route.edgeRight[i];
      if (code !== RACING_EDGE_WALL && code !== RACING_EDGE_DROP) continue;
      const reach = (k) => route.half[k] + route.verge[k];
      const point = (k, extra) => [route.xs[k] - route.tys[k] * side * (reach(k) + extra), route.ys[k] + route.txs[k] * side * (reach(k) + extra)];
      const [ax, ay] = point(i, 0);
      const [bx, by] = point(j, 0);
      if (code === RACING_EDGE_DROP) {
        flat(walls, [[ax, ay], [bx, by], point(j, route.band), point(i, route.band)], RACING_LAYERS.road, hole);
        continue;
      }
      const [cx, cy] = point(j, rail);
      const [dx, dy] = point(i, rail);
      // Outward from the road is (-ty, tx) * side.
      const nx = -route.tys[i] * side;
      const nz = route.txs[i] * side;
      walls.side(ax, ay, bx, by, 0, 0, tall, tall, -nx, -nz, wallFoot, wall);
      walls.side(dx, dy, cx, cy, 0, 0, tall, tall, nx, nz, wallFoot, wall);
      flat(walls, [[ax, ay], [bx, by], [cx, cy], [dx, dy]], tall, wallTop);
    }
  }
  const built = walls.build();
  return { ground: ground.build(), walls: built };
}

const PICKUP = { missile: '#ff7a61', bomb: '#222222', turbo: '#58d27a', bonus: '#ffd23f', upgrade: '#9ad1ff' };
const SEATS = ['#ff5a4f', '#4fa3ff', '#ffd23f', '#b388ff'];

/**
 * A 3D view of a race. `options.liveryOf(race, index)` colours a car (by
 * default its entrant's livery); `propColour(kind)` and `pickupColour(kind)`
 * colour the things without sprites.
 *
 * @param {typeof import('three')} THREE
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 */
export function createRacingView3d(THREE, canvas, options = {}) {
  const stage = createStage3d(THREE, canvas, { shadowSize: options.shadowSize ?? 4096 });
  const { scene } = stage;
  const track = new THREE.Group();
  const things = new THREE.Group();
  scene.add(track, things);
  const owned = [];
  let builtFor = null;
  const cars = new Map();
  const follow = new Map();
  const followOf = (seat) => {
    let found = follow.get(seat);
    if (!found) {
      found = createFollowCamera();
      follow.set(seat, found);
    }
    return found;
  };

  const liveryOf = options.liveryOf ?? ((race, index) => race.entrants[index]?.car.livery ?? SEATS[index % SEATS.length]);
  const propColour = options.propColour ?? (() => '#99aaaa');
  const pickupColour = options.pickupColour ?? ((kind) => PICKUP[kind] ?? '#ffffff');

  const unit = {
    drum: new THREE.CylinderGeometry(1, 1, 1, 18),
    box: new THREE.BoxGeometry(1, 1, 1),
    ball: new THREE.SphereGeometry(1, 14, 10),
    cube: new THREE.BoxGeometry(1, 1, 1),
  };
  const paintCache = new Map();
  const paint = (colour) => {
    let found = paintCache.get(colour);
    if (!found) {
      found = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0.1 });
      paintCache.set(colour, found);
    }
    return found;
  };
  const shaped = (geometry) => () => {
    const mesh = new THREE.Mesh(geometry, paint('#ffffff'));
    mesh.castShadow = true;
    return mesh;
  };
  const props = createPool(things, shaped(unit.drum));
  const decorDrums = createPool(things, shaped(unit.drum));
  const decorBoxes = createPool(things, shaped(unit.box));
  const pickups = createPool(things, shaped(unit.cube));
  const missiles = createPool(things, shaped(unit.ball));
  const bombs = createPool(things, shaped(unit.ball));

  function build(race) {
    for (const thing of owned.splice(0)) thing.dispose();
    track.clear();
    builtFor = race.route;
    const route = race.route;
    const look = race.track.look;
    const { ground, walls } = racingTrackMesh(route, look);
    const groundMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    const groundMesh = meshFromData(THREE, ground, groundMaterial);
    groundMesh.receiveShadow = true;
    const wallMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, map: gritTexture(THREE) });
    const wallMesh = meshFromData(THREE, walls, wallMaterial);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    track.add(groundMesh, wallMesh);
    owned.push(groundMesh.geometry, groundMaterial, wallMesh.geometry, wallMaterial);

    // The ground beyond the route: open country to the horizon, or a table with a floor far below.
    const b = route.bounds;
    const offroad = look.surfaces[route.offroad] ?? '#3d6e37';
    const floorMaterial = new THREE.MeshLambertMaterial({ color: offroad });
    owned.push(floorMaterial);
    if (b.beyond === 'drop') {
      const w = b.x1 - b.x0;
      const d = b.y1 - b.y0;
      const tableGeometry = new THREE.BoxGeometry(w, 60, d);
      const table = new THREE.Mesh(tableGeometry, floorMaterial);
      table.position.set((b.x0 + b.x1) / 2, -30, (b.y0 + b.y1) / 2);
      table.receiveShadow = true;
      const roomMaterial = new THREE.MeshLambertMaterial({ color: look.background });
      const roomGeometry = new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2);
      const room = new THREE.Mesh(roomGeometry, roomMaterial);
      room.position.y = -900;
      room.receiveShadow = true;
      track.add(table, room);
      owned.push(tableGeometry, roomMaterial, roomGeometry);
    } else {
      const planeGeometry = new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2);
      const plane = new THREE.Mesh(planeGeometry, floorMaterial);
      plane.position.set((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
      plane.receiveShadow = true;
      track.add(plane);
      owned.push(planeGeometry);
    }

    const table = race.flavour === 'tabletop';
    stage.weather({
      zenith: table ? '#6d7f94' : '#3f86d0',
      horizon: table ? look.background : '#d7e6ec',
      sun: '#fff4e0',
      sunPower: 2.6,
      skyPower: 1.5,
      fog: [Math.max(1200, (b.x1 - b.x0) * 0.8), Math.max(5200, (b.x1 - b.x0) * 3)],
    });
    stage.fitShadow(b.x0, b.y0, b.x1, b.y1, 200);
  }

  function syncThings(race, time) {
    const { state, route } = race;
    props.begin();
    state.props.forEach((prop, index) => {
      const def = race.track.props[index];
      if (!prop.alive || !def) return;
      const mesh = props.next();
      mesh.material = paint(propColour(def.kind));
      const tall = Math.max(4, def.tall);
      mesh.scale.set(def.radius, tall, def.radius);
      mesh.position.set(prop.x, tall / 2, prop.y);
    });
    props.end();

    decorDrums.begin();
    decorBoxes.begin();
    race.track.decor.forEach((item, index) => {
      const spot = route.decor[index];
      if (!spot) return;
      const tall = Math.max(0.8, item.tall);
      if (item.shape === 'circle') {
        const mesh = decorDrums.next();
        mesh.material = paint(item.color);
        const r = item.radius ?? 20;
        mesh.scale.set(r, tall, r);
        mesh.position.set(spot.x, tall / 2 + (item.tall > 0 ? 0 : RACING_LAYERS.line), spot.y);
        return;
      }
      const mesh = decorBoxes.next();
      mesh.material = paint(item.color);
      mesh.scale.set(item.length ?? 40, tall, item.width ?? 40);
      mesh.rotation.set(0, -Math.atan2(spot.dirY, spot.dirX), 0);
      mesh.position.set(spot.x, tall / 2 + (item.tall > 0 ? 0 : RACING_LAYERS.line), spot.y);
    });
    decorDrums.end();
    decorBoxes.end();

    pickups.begin();
    state.pickups.forEach((pickup, index) => {
      const def = race.track.pickups[index];
      const spot = route.pickups[index];
      if (!pickup.active || !def || !spot) return;
      const mesh = pickups.next();
      mesh.material = paint(pickupColour(def.kind));
      mesh.scale.setScalar(9);
      mesh.position.set(spot.x, 12 + Math.sin(time * 3 + index) * 2, spot.y);
      mesh.rotation.set(0.5, time * 2 + index, 0.3);
    });
    pickups.end();

    missiles.begin();
    for (const shot of state.shots) {
      const mesh = missiles.next();
      mesh.material = paint('#ffd2a0');
      mesh.scale.set(5, 3, 3);
      mesh.position.set(shot.x, 6, shot.y);
      mesh.rotation.set(0, -Math.atan2(shot.vy, shot.vx), 0);
    }
    missiles.end();
    bombs.begin();
    for (const bomb of state.mines) {
      const mesh = bombs.next();
      mesh.material = paint(bomb.arm > 0 ? '#3a1512' : '#ff3a2a');
      mesh.scale.setScalar(5);
      mesh.position.set(bomb.x, 5, bomb.y);
    }
    bombs.end();
  }

  function syncCars(race, dt, shadows) {
    const { state } = race;
    const decals = stage.decals;
    decals.begin();
    for (const car of state.cars) {
      const tune = race.entrants[car.index]?.car ?? race.track.car;
      const livery = liveryOf(race, car.index);
      const key = `${livery}|${tune.length}|${tune.width}`;
      let entry = cars.get(car.index);
      if (!entry || entry.key !== key) {
        if (entry) {
          things.remove(entry.rig.group);
          entry.rig.dispose();
        }
        const rig = buildSimpleCar(THREE, { length: tune.length, width: tune.width, livery, dark: '#1d1f24' });
        things.add(rig.group);
        entry = { rig, key };
        cars.set(car.index, entry);
      }
      entry.rig.group.visible = !car.out;
      if (car.out) continue;
      poseCarModel(entry.rig, { x: car.x, y: car.y, z: car.z + RACING_LAYERS.road, heading: car.heading, vx: car.vx, vy: car.vy, steer: car.steer }, dt);
      if (!shadows) decals.blob(car.x, car.y, tune.length / 2 + 3, tune.width / 2 + 3, car.heading, '#000000', 0.4, false, RACING_LAYERS.line + 0.3);
    }
    for (const [index, entry] of cars) {
      if (index < state.cars.length) continue;
      things.remove(entry.rig.group);
      entry.rig.dispose();
      cars.delete(index);
    }
    decals.end();
  }

  return {
    stage,

    resize: (width, height, dpr) => stage.resize(width, height, dpr),

    /** A new race: every camera starts again on its car. */
    reset() {
      follow.clear();
      stage.darken();
    },

    /**
     * Draw `views` ({ x, y, w, h, seat }) of `race`. `frame.mode` is 'chase'
     * or 'cockpit'; `frame.dt` the seconds since the last frame; `frame.time`
     * a clock for things that turn. Returns a projector per view.
     */
    render(race, views, frame = {}) {
      const dt = frame.dt ?? 1 / 60;
      const mode = frame.mode ?? 'chase';
      const shadows = frame.shadows ?? true;
      if (builtFor !== race.route) build(race);
      syncThings(race, frame.time ?? race.state.time);
      syncCars(race, dt, shadows);
      stage.billboards.begin();
      stage.billboards.end();
      const keyed = views.map((view) => ({ ...view, key: view.seat }));
      const hidden = [];
      return stage.render(
        keyed,
        (view, camera) => {
          const racer = race.state.cars.find((car) => car.seat === view.seat) ?? race.state.cars[0];
          if (!racer) return;
          const tune = race.entrants[racer.index]?.car ?? race.track.car;
          const k = tune.length / 64;
          const rig = cars.get(racer.index)?.rig;
          const cam = followOf(view.seat);
          cam.follow({ x: racer.x, y: racer.y, heading: racer.heading }, dt);
          const widen = view.w / Math.max(1, view.h) < 1.1 ? 10 : 0;
          if (mode === 'cockpit') {
            const shot = cam.shot('cockpit', { eye: rig?.eye ?? { x: 0, h: 12 * k }, cockpit: { drop: 12 * k, reach: 200 * k } });
            shot.h += racer.z;
            shot.th += racer.z;
            stage.aimAt(camera, shot, 76 + widen);
          } else {
            const shot = cam.shot('chase', { distance: 190 * k * (frame.zoom ?? 1), chase: { base: 14 * k, ahead: 60 * k, aim: 18 * k, nearest: 36 * k, step: 8 * k, clear: 8 * k } });
            shot.h += racer.z * 0.5;
            shot.th += racer.z;
            stage.aimAt(camera, shot, 60 + widen);
          }
          camera.near = Math.max(0.5, 2 * k);
          camera.far = 9000;
        },
        {
          dt,
          shadows,
          before(view) {
            if (mode !== 'cockpit') return;
            const racer = race.state.cars.find((car) => car.seat === view.seat);
            const rig = racer ? cars.get(racer.index)?.rig : undefined;
            if (!rig) return;
            for (const part of rig.cabin) {
              part.visible = false;
              hidden.push(part);
            }
          },
          after() {
            for (const part of hidden.splice(0)) part.visible = true;
          },
        },
      );
    },

    pan: (seat, dx, dy) => followOf(seat).pan(dx, dy),
    hold: (seat, holding) => followOf(seat).hold(holding),
    resetView: (seat) => followOf(seat).reset(),
    kick: (seat, amount) => followOf(seat).kick(amount),
    flash: (x, y, power) => stage.flash(x, y, power),

    dispose() {
      for (const thing of owned.splice(0)) thing.dispose();
      for (const entry of cars.values()) entry.rig.dispose();
      for (const material of paintCache.values()) material.dispose();
      for (const geometry of Object.values(unit)) geometry.dispose();
      stage.dispose();
    },
  };
}
