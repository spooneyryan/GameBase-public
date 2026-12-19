// @ccllc/arcade/view3d/cars — cars built from boxes, drums and slabs.
//
// A kit is a car being put together: every call adds one part. A car is a
// group at the origin with its nose along +x, its wheels on the ground and y
// up. Parts a driver would sit inside (the glass, the cage) are listed as
// `cabin`, so that car's own cockpit view can hide them. A game with its own
// models builds them with the kit (Carnage's seven are); one without uses
// `buildSimpleCar`, a buggy cut to any length and width.
//
// From Carnage's cars (2026-12-19). three.js is handed in.

const carMaterialCache = new WeakMap();
/** The materials every car shares: tyres, hubs, glass, steel, head lamps. */
export function carMaterials(THREE) {
  let found = carMaterialCache.get(THREE);
  if (!found) {
    found = {
      tyre: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9, metalness: 0 }),
      hub: new THREE.MeshStandardMaterial({ color: 0x70767c, roughness: 0.5, metalness: 0.5 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1b2633, roughness: 0.15, metalness: 0.6 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.4, metalness: 0.7 }),
      gun: new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6, metalness: 0.5 }),
      grey: new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.7, metalness: 0.3 }),
      head: new THREE.MeshStandardMaterial({ color: 0xfff6c2, emissive: 0xfff0a0, emissiveIntensity: 1.6 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.5 }),
    };
    carMaterialCache.set(THREE, found);
  }
  return found;
}

/**
 * A rounded rectangle as an outline of points, for `slab`: x forward, y across.
 * @returns {[number, number][]}
 */
export function roundRect(x, y, w, h, r) {
  const out = /** @type {[number, number][]} */ ([]);
  const corners = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ];
  for (const [cx, cy, from] of corners) {
    for (let i = 0; i <= 3; i += 1) {
      const a = from + (i / 3) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return out;
}

/**
 * A car being put together in `colours.livery` and `colours.dark`.
 * @param {typeof import('three')} THREE
 * @param {{ livery: string, dark: string }} colours
 */
export function createCarKit(THREE, colours) {
  const m = carMaterials(THREE);
  const group = new THREE.Group();
  const steered = [];
  const wheels = [];
  const cabin = [];
  const owned = [];
  const livery = new THREE.MeshStandardMaterial({ color: colours.livery, roughness: 0.42, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: colours.dark, roughness: 0.5, metalness: 0.2 });
  const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(colours.livery).multiplyScalar(0.7), roughness: 0.6, metalness: 0.3 });
  const brake = new THREE.MeshStandardMaterial({ color: 0x7a1010, emissive: 0xff2a2a, emissiveIntensity: 0.25 });
  owned.push(livery, dark, plate, brake);

  const add = (part, inCabin = false) => {
    part.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    group.add(part);
    if (inCabin) cabin.push(part);
    return part;
  };
  const meshOf = (geometry, material, x, y, z) => {
    owned.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    return mesh;
  };

  const kit = {
    THREE,
    group,
    steered,
    wheels,
    cabin,
    owned,
    livery,
    dark,
    plate,
    brake,
    materials: m,
    add,
    /** A box `long` by `high` by `wide`, its middle at (x, y, z). */
    box(long, high, wide, x, y, z, material, inCabin = false) {
      return add(meshOf(new THREE.BoxGeometry(long, high, wide), material, x, y, z), inCabin);
    },
    /** A flat outline (x forward, y across, as the top-down art draws it) stood up from `y0` to `y0 + high`. */
    slab(points, y0, high, material, bevel = 1.5) {
      const shape = new THREE.Shape();
      points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: high - bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
      // The outline is in x and y; lay it down so its thickness runs up.
      geometry.rotateX(-Math.PI / 2);
      return add(meshOf(geometry, material, 0, y0, 0));
    },
    /** A drum along x: `long`, of `radius`, its middle at (x, y, z). */
    drum(radius, long, x, y, z, material, inCabin = false) {
      const geometry = new THREE.CylinderGeometry(radius, radius, long, 18);
      geometry.rotateZ(Math.PI / 2);
      return add(meshOf(geometry, material, x, y, z), inCabin);
    },
    /** A drum standing up. */
    post(radius, high, x, y, z, material, inCabin = false) {
      return add(meshOf(new THREE.CylinderGeometry(radius, radius, high, 18), material, x, y, z), inCabin);
    },
    ball(radius, x, y, z, material, scale = [1, 1, 1], inCabin = false) {
      const mesh = meshOf(new THREE.SphereGeometry(radius, 16, 10), material, x, y, z);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      return add(mesh, inCabin);
    },
    /** One wheel at (x, z), `radius` tall and `wide`; the front ones turn with the steering. */
    wheel(x, z, radius, wide, steers) {
      const pivot = new THREE.Group();
      pivot.position.set(x, radius, z);
      const tyre = new THREE.CylinderGeometry(radius, radius, wide, 16);
      tyre.rotateX(Math.PI / 2);
      const hub = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, wide + 0.8, 6);
      hub.rotateX(Math.PI / 2);
      owned.push(tyre, hub);
      const roller = new THREE.Group();
      roller.add(new THREE.Mesh(tyre, m.tyre), new THREE.Mesh(hub, m.hub));
      pivot.add(roller);
      add(pivot);
      if (steers) steered.push(pivot);
      wheels.push({ mesh: roller, radius });
    },
    /** Four wheels: a rear pair and a front pair, `z` either side of the middle. */
    axles(rearX, frontX, z, radius, wide) {
      for (const side of [-z, z]) {
        kit.wheel(rearX, side, radius, wide, false);
        kit.wheel(frontX, side, radius, wide, true);
      }
    },
    /** Head lights at the nose and tail lights behind, `z` either side of the middle. */
    lights(nose, tail, z, y) {
      for (const side of [-z, z]) {
        kit.box(1.6, 3.5, 6, nose, y, side, m.head);
        kit.box(1.6, 3.5, 6, tail, y, side, brake);
      }
    },
    dispose() {
      for (const thing of owned) thing.dispose();
    },
  };
  return kit;
}

/**
 * A buggy cut to `length` by `width`: Carnage's first car, for any game
 * without models of its own. Returns the rig `poseCarModel` drives.
 * @param {typeof import('three')} THREE
 * @param {{ length: number, width: number, livery: string, dark: string }} spec
 */
export function buildSimpleCar(THREE, spec) {
  const kit = createCarKit(THREE, spec);
  // Drawn at Carnage's buggy size, 64 by 28 with its wheels tucked in to 32
  // across, then fitted: a racing car's width is all of it, wheels and all.
  kit.axles(-17, 17, 13, 8, 6);
  kit.slab(roundRect(-32, -14, 64, 28, 7), 5, 9, kit.livery);
  kit.box(20, 5, 24, 21, 16, 0, kit.livery);
  kit.box(16, 6, 25, -23, 16.5, 0, kit.livery);
  kit.box(20.4, 5.4, 6, 21, 16, 0, kit.dark);
  kit.box(10, 7, 14, -7, 18.5, 0, kit.materials.glass, true);
  kit.lights(32, -32, 11, 10.5);
  const sx = spec.length / 64;
  const sz = spec.width / 32;
  // Height follows the smaller of the two, so a toy car is a toy all over.
  const sy = Math.min(1.4, Math.max(0.4, Math.min(sx, sz)));
  kit.group.scale.set(sx, sy, sz);
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  group.add(kit.group);
  // The eye sits just over the bonnet, so the cockpit view shows a strip of it.
  return carRig(kit, group, { eye: { x: 12 * sx, h: 26 * sy }, roof: 22 * sy, length: spec.length, width: spec.width });
}

/** A kit's parts as the rig `poseCarModel` drives, in `group`. */
export function carRig(kit, group, shape) {
  return {
    group,
    steered: kit.steered,
    wheels: kit.wheels,
    cabin: kit.cabin,
    brake: kit.brake,
    eye: shape.eye,
    roof: shape.roof,
    length: shape.length,
    width: shape.width,
    dispose: () => kit.dispose(),
  };
}

/**
 * A car model where the simulation has the car: on the ground at (x, y), `z`
 * above it, facing `heading`, its front wheels at `steer`, its wheels rolled
 * by how far it went forward, leaning a little out of a corner, and its tail
 * lights bright under braking.
 *
 * @param {{ group: any, steered: any[], wheels: { mesh: any, radius: number }[], brake?: any }} rig
 * @param {{ x: number, y: number, z?: number, heading: number, vx: number, vy: number, steer: number, braking?: boolean }} car
 * @param {number} dt
 */
export function poseCarModel(rig, car, dt) {
  const c = Math.cos(car.heading);
  const s = Math.sin(car.heading);
  const forward = car.vx * c + car.vy * s;
  rig.group.position.set(car.x, car.z ?? 0, car.y);
  const lean = Math.max(-1, Math.min(1, (car.steer * forward) / 500)) * 0.07;
  rig.group.rotation.set(-lean, -car.heading, 0);
  for (const pivot of rig.steered) pivot.rotation.y = -car.steer;
  for (const wheel of rig.wheels) wheel.mesh.rotation.z -= (forward * dt) / wheel.radius;
  if (rig.brake && car.braking !== undefined) rig.brake.emissiveIntensity = car.braking ? 3 : 0.25;
  return forward;
}
