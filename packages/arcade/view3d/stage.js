// @ccllc/arcade/view3d/stage — a three.js stage for a top-down game seen in 3D.
//
// The game hands three.js in (`await import('three')`), so this package
// depends on nothing and a game that never asks for a 3D view never loads
// it. What a stage is: one WebGL canvas, a sky dome, a hemisphere light and a
// sun with one shadow map over the whole map, a few lamps kept ready for
// blasts (adding a light mid-match would recompile every shader), particles
// as squares that face the camera, marks laid on the ground, and a camera per
// view. Each view is drawn into its own rectangle of the one canvas, so split
// screen is a list of rectangles, and `render` hands back a projector per
// view, so a 2D canvas laid over the top can put names and arrows where the
// 3D picture has things.
//
// Coordinates are the game's: its x is x, its y is z, and y is up.
//
// From Carnage's 3D views (2026-12-19).

import { projectToView } from './rig.js';
import { rgb } from './mesh.js';

const rgbCache = new Map();
/** '#rrggbb' as three numbers, cached: the hot path asks for the same few colours every frame. */
function rgbOf(text) {
  let found = rgbCache.get(text);
  if (!found) {
    found = rgb(text);
    if (rgbCache.size > 500) rgbCache.clear();
    rgbCache.set(text, found);
  }
  return found;
}

/**
 * Things that come and go by the frame: as many as are asked for are shown,
 * the rest hidden. `begin`, `next` for each, `end`.
 * @template T
 * @param {{ add(o: any): void }} parent
 * @param {() => T} make
 */
export function createPool(parent, make) {
  const items = [];
  let used = 0;
  return {
    get items() { return items; },
    begin() { used = 0; },
    next() {
      let item = items[used];
      if (!item) {
        item = make();
        items.push(item);
        parent.add(item);
      }
      item.visible = true;
      used += 1;
      return item;
    },
    end() {
      for (let i = used; i < items.length; i += 1) items[i].visible = false;
    },
  };
}

/**
 * Every puff, spark and blast as a square that faces the camera, in one draw.
 * Style 0 is soft smoke, 1 a glow, 2 a ring, 3 a shard.
 * @param {typeof import('three')} THREE
 * @param {{ max?: number }} [options]
 */
export function createBillboards(THREE, options = {}) {
  const max = options.max ?? 5000;
  const centre = new Float32Array(max * 3);
  const shape = new Float32Array(max * 4);
  const colour = new Float32Array(max * 4);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  for (const { name, array, size } of [{ name: 'aCentre', array: centre, size: 3 }, { name: 'aShape', array: shape, size: 4 }, { name: 'aColour', array: colour, size: 4 }]) {
    const attribute = new THREE.InstancedBufferAttribute(array, size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // One batch for smoke and for fire: colours go out multiplied by their alpha, and a glow keeps what is behind it.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec3 aCentre;
      attribute vec4 aShape;
      attribute vec4 aColour;
      varying vec2 vCorner;
      varying vec4 vColour;
      varying float vStyle;
      void main() {
        vec4 at = modelViewMatrix * vec4(aCentre, 1.0);
        at.xy += aShape.xy + position.xy * aShape.z;
        vCorner = position.xy;
        vColour = aColour;
        vStyle = aShape.w;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying vec2 vCorner;
      varying vec4 vColour;
      varying float vStyle;
      void main() {
        float d = length(vCorner);
        float a;
        float glow = 0.0;
        if (vStyle < 0.5) a = smoothstep(1.0, 0.3, d);
        else if (vStyle < 1.5) { a = smoothstep(1.0, 0.15, d); glow = 1.0; }
        else if (vStyle < 2.5) { a = smoothstep(0.12, 0.0, abs(d - 0.86)); glow = 1.0; }
        else a = step(max(abs(vCorner.x), abs(vCorner.y)), 0.7);
        a *= vColour.a;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColour.rgb * a, a * (1.0 - glow));
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  let count = 0;

  return {
    mesh,
    get count() { return count; },
    begin() { count = 0; },
    add(x, h, z, size, style, colourText, alpha, lx = 0, ly = 0) {
      if (count >= max || alpha <= 0.01 || size <= 0) return;
      const i = count;
      centre[i * 3] = x;
      centre[i * 3 + 1] = h;
      centre[i * 3 + 2] = z;
      shape[i * 4] = lx;
      shape[i * 4 + 1] = ly;
      shape[i * 4 + 2] = size;
      shape[i * 4 + 3] = style;
      const [r, g, b] = rgbOf(colourText);
      colour[i * 4] = r;
      colour[i * 4 + 1] = g;
      colour[i * 4 + 2] = b;
      colour[i * 4 + 3] = Math.min(1, alpha);
      count += 1;
    },
    /** A designed burst's frame (`burstFrame` from @ccllc/arcade/burst) stood up to face the camera at (x, lift, z). */
    burst(frame, x, lift, z, scale = 1) {
      for (const s of frame.shapes) {
        const style = s.kind === 'smoke' ? 0 : s.kind === 'ring' ? 2 : s.kind === 'shard' ? 3 : 1;
        this.add(x, lift, z, Math.max(0.5, s.size) * scale * (style === 3 ? 0.8 : 1), style, s.color, s.alpha, s.x * scale, -s.y * scale);
      }
    },
    end() {
      geometry.instanceCount = count;
      for (const name of ['aCentre', 'aShape', 'aColour']) geometry.getAttribute(name).needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Flat marks on the ground — skids, scorches, slicks, shadows — in one draw.
 * @param {typeof import('three')} THREE
 * @param {{ max?: number, lift?: number }} [options]
 */
export function createDecals(THREE, options = {}) {
  const max = options.max ?? 3200;
  const lift = options.lift ?? 0.35;
  const positions = new Float32Array(max * 12);
  const uvs = new Float32Array(max * 8);
  const colours = new Float32Array(max * 16);
  const geometry = new THREE.BufferGeometry();
  // Two pictures side by side: a disc with a soft rim, and a glow that fades from its middle.
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const disc = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  disc.addColorStop(0, 'rgba(255,255,255,1)');
  disc.addColorStop(0.72, 'rgba(255,255,255,1)');
  disc.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = disc;
  ctx.fillRect(0, 0, 64, 64);
  const fade = ctx.createRadialGradient(96, 32, 0, 96, 32, 31);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(64, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  const index = [];
  for (let i = 0; i < max; i += 1) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  geometry.setIndex(index);
  for (const { name, array, size } of [{ name: 'position', array: positions, size: 3 }, { name: 'uv', array: uvs, size: 2 }, { name: 'color', array: colours, size: 4 }]) {
    const attribute = new THREE.BufferAttribute(array, size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  let count = 0;

  const put = (corners, u0, u1, colourText, alpha, h) => {
    if (count >= max || alpha <= 0.004) return;
    const i = count;
    for (let c = 0; c < 4; c += 1) {
      positions[i * 12 + c * 3] = corners[c * 2];
      positions[i * 12 + c * 3 + 1] = h;
      positions[i * 12 + c * 3 + 2] = corners[c * 2 + 1];
    }
    uvs.set([u0, 0, u1, 0, u1, 1, u0, 1], i * 8);
    const [r, g, b] = rgbOf(colourText);
    for (let c = 0; c < 4; c += 1) colours.set([r, g, b, alpha], i * 16 + c * 4);
    count += 1;
  };

  return {
    mesh,
    get count() { return count; },
    begin() { count = 0; },
    /** An ellipse on the ground: a soft-rimmed disc, or (`fade`) a glow thinning from the middle. */
    blob(x, z, rx, rz, turn, colourText, alpha, fadeOut = false, h = lift) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const at = (px, pz) => [x + px * c - pz * s, z + px * s + pz * c];
      put([...at(-rx, rz), ...at(rx, rz), ...at(rx, -rz), ...at(-rx, -rz)], fadeOut ? 0.5 : 0, fadeOut ? 1 : 0.5, colourText, alpha, h);
    },
    /** A stripe from one point to another, `wide` across: a skid mark. */
    stripe(x0, z0, x1, z1, wide, colourText, alpha, h = lift) {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const length = Math.hypot(dx, dz) || 1;
      const nx = (-dz / length) * wide * 0.5;
      const nz = (dx / length) * wide * 0.5;
      // The middle of the disc is solid all the way across.
      put([x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz], 0.25, 0.25, colourText, alpha, h);
    },
    end() {
      geometry.setDrawRange(0, count * 6);
      for (const name of ['position', 'uv', 'color']) geometry.getAttribute(name).needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}

/**
 * A picture laid flat on the ground and redrawn as it changes: a base, a pad,
 * a sign. `paint` draws with the origin at its middle, in world units.
 * @param {typeof import('three')} THREE
 * @param {number} span
 * @param {{ resolution?: number }} [options]
 */
export function createGroundPicture(THREE, span, options = {}) {
  const size = options.resolution ?? 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  return {
    mesh,
    canvas,
    ctx,
    span,
    paint(draw) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.setTransform(size / span, 0, 0, size / span, size / 2, size / 2);
      draw(ctx);
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * A stream of repeatable 0..1 numbers from a seed, for pictures that look the
 * same on every visit. Presentation only.
 * @param {number} seed
 */
export function seededStream(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grits = new WeakMap();
/**
 * A pale, speckled, cracked picture that rock and concrete are multiplied by,
 * so a wall is not one flat colour. One per three.js, made once.
 * @param {typeof import('three')} THREE
 */
export function gritTexture(THREE) {
  const found = grits.get(THREE);
  if (found) return found;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e6e6e6';
  ctx.fillRect(0, 0, 256, 256);
  const next = seededStream(4241);
  for (let n = 0; n < 2600; n += 1) {
    const v = next();
    ctx.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.05 + v * 0.3})` : `rgba(255,255,255,${(v - 0.5) * 0.5})`;
    const size = 1 + next() * 5;
    ctx.fillRect(next() * 256, next() * 256, size, size * (0.4 + next()));
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.2;
  for (let n = 0; n < 14; n += 1) {
    let x = next() * 256;
    let y = next() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 0; step < 6; step += 1) {
      x += (next() - 0.5) * 50;
      y += (next() - 0.3) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  grits.set(THREE, texture);
  return texture;
}

/**
 * A mesh from `buildTileTerrain` or any other MeshData: positions, normals,
 * colours and texture coordinates, as they are.
 * @param {typeof import('three')} THREE
 * @param {{ positions: Float32Array, normals: Float32Array, colors: Float32Array, uvs: Float32Array }} data
 * @param {import('three').Material} material
 */
export function meshFromData(THREE, data, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geometry.computeBoundingSphere();
  return new THREE.Mesh(geometry, material);
}

/** Where the sun comes from: high in the north-west. */
export const SUN_DIRECTION = Object.freeze([-0.5, 0.82, -0.42]);

/**
 * The stage. `options.shadowSize` is the shadow map's side (4096), `lamps`
 * how many blast lights are kept ready (3), `sky` the dome's radius (8000),
 * `far` the cameras' far plane (9000).
 *
 * @param {typeof import('three')} THREE
 * @param {HTMLCanvasElement} canvas
 * @param {{ shadowSize?: number, lamps?: number, sky?: number, far?: number, antialias?: boolean, billboards?: number, decals?: number }} [options]
 */
export function createStage3d(THREE, canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: options.antialias ?? true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sunDirection = new THREE.Vector3(...SUN_DIRECTION).normalize();

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6b5a48, 1.4);
  const sun = new THREE.DirectionalLight(0xffffff, 2.8);
  sun.castShadow = true;
  const shadowSize = options.shadowSize ?? 4096;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 1.5;
  scene.add(hemi, sun, sun.target);
  const lamps = [];
  for (let i = 0; i < (options.lamps ?? 3); i += 1) {
    const light = new THREE.PointLight(0xffb060, 0, 620, 0);
    scene.add(light);
    lamps.push({ light, power: 0 });
  }

  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { zenith: { value: new THREE.Vector3(0.29, 0.51, 0.72) }, horizon: { value: new THREE.Vector3(0.9, 0.81, 0.65) }, sun: { value: sunDirection } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sun; varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = mix(horizon, zenith, pow(clamp(dir.y, 0.0, 1.0), 0.55));
        float glare = max(0.0, dot(dir, sun));
        col += vec3(1.0, 0.9, 0.7) * (pow(glare, 400.0) * 1.2 + pow(glare, 12.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const skyGeometry = new THREE.SphereGeometry(options.sky ?? 8000, 24, 12);
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const billboards = createBillboards(THREE, { max: options.billboards });
  const decals = createDecals(THREE, { max: options.decals });
  scene.add(billboards.mesh, decals.mesh);

  const far = options.far ?? 9000;
  const cameras = new Map();
  const cameraFor = (key) => {
    let found = cameras.get(key);
    if (!found) {
      found = new THREE.PerspectiveCamera(62, 1, 2, far);
      cameras.set(key, found);
    }
    return found;
  };
  const size = new THREE.Vector2();
  const facing = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  return {
    THREE,
    renderer,
    scene,
    hemi,
    sun,
    sky,
    billboards,
    decals,
    anisotropy,
    sunDirection,

    /** The sky, the light and the haze. Colours are '#rrggbb'; `fog` is [near, far] or null. */
    weather(air) {
      if (air.zenith) skyMaterial.uniforms.zenith.value.set(...rgb(air.zenith));
      if (air.horizon) skyMaterial.uniforms.horizon.value.set(...rgb(air.horizon));
      if (air.zenith) hemi.color.set(air.zenith).lerp(new THREE.Color(0xffffff), 0.6);
      if (air.ground) hemi.groundColor.set(air.ground);
      if (air.skyPower !== undefined) hemi.intensity = air.skyPower;
      if (air.sun) sun.color.set(air.sun);
      if (air.sunPower !== undefined) sun.intensity = air.sunPower;
      if (air.fog === null) scene.fog = null;
      else if (air.fog || air.horizon) {
        const [near, farFog] = air.fog ?? [1400, 6200];
        scene.fog = new THREE.Fog(new THREE.Color(air.horizon ?? '#e6cfa6'), near, farFog);
      }
    },

    /** One shadow map over a rectangle of the ground: the whole map, usually. Redrawn on the next frame with shadows. */
    fitShadow(x0, y0, x1, y1, margin = 300) {
      const reach = Math.hypot(x1 - x0, y1 - y0) / 2 + margin;
      sun.target.position.set((x0 + x1) / 2, 0, (y0 + y1) / 2);
      sun.position.copy(sun.target.position).addScaledVector(sunDirection, reach + 600);
      const lens = sun.shadow.camera;
      lens.left = -reach;
      lens.right = reach;
      lens.top = reach;
      lens.bottom = -reach;
      lens.near = 100;
      lens.far = reach * 2 + 1400;
      lens.updateProjectionMatrix();
      sun.shadow.needsUpdate = true;
    },

    /** A blast lights what is round it for a moment: the dimmest lamp is the one to reuse. */
    flash(x, y, power, h = 60) {
      let pick = lamps[0];
      if (!pick) return;
      for (const lamp of lamps) if (lamp.power < pick.power) pick = lamp;
      pick.power = power;
      pick.light.position.set(x, h, y);
    },

    /** Put out every lamp: a new match. */
    darken() {
      for (const lamp of lamps) {
        lamp.power = 0;
        lamp.light.intensity = 0;
      }
    },

    cameraFor,

    forget(key) {
      cameras.delete(key);
    },

    resize(width, height, dpr) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    },

    /**
     * Draw every view. `aim(view, camera)` points the view's camera (by
     * `view.key`); `before` and `after` run round each view's draw, to hide
     * what is in its own way (a driver's own cabin). Rectangles are in CSS
     * pixels from the canvas's top left. Returns a projector per view.
     */
    render(views, aim, frame = {}) {
      const dt = frame.dt ?? 0;
      for (const lamp of lamps) {
        lamp.power = Math.max(0, lamp.power - dt * 9);
        lamp.light.intensity = lamp.power;
      }
      const shadows = frame.shadows ?? true;
      sun.castShadow = shadows;
      renderer.shadowMap.needsUpdate = shadows;
      renderer.getSize(size);
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.setScissorTest(true);
      const projectors = [];
      for (const view of views) {
        const camera = cameraFor(view.key ?? 0);
        camera.aspect = view.w / Math.max(1, view.h);
        aim(view, camera);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        frame.before?.(view, camera);
        sky.position.copy(camera.position);
        const bottom = size.y - view.y - view.h;
        renderer.setViewport(view.x, bottom, view.w, view.h);
        renderer.setScissor(view.x, bottom, view.w, view.h);
        renderer.render(scene, camera);
        frame.after?.(view, camera);
        camera.getWorldDirection(facing);
        const elements = Float32Array.from(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements);
        projectors.push({
          view,
          x: camera.position.x,
          y: camera.position.z,
          yaw: Math.atan2(facing.z, facing.x),
          toScreen: (x, y, h) => projectToView(elements, view, x, y, h),
        });
      }
      return projectors;
    },

    /** Point a camera at a shot from ./rig.js. */
    aimAt(camera, shot, fov) {
      if (fov !== undefined) camera.fov = fov;
      camera.position.set(shot.x, shot.h, shot.y);
      camera.up.set(0, 1, 0);
      camera.lookAt(shot.tx, shot.th, shot.ty);
    },

    dispose() {
      billboards.dispose();
      decals.dispose();
      skyGeometry.dispose();
      skyMaterial.dispose();
      renderer.dispose();
    },
  };
}
