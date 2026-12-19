// @ccllc/arcade/view3d/mesh — triangles as flat arrays, with no drawing library.
//
// A mesh here is four Float32Arrays a drawing library takes as they are:
// three numbers a corner for position, normal and colour, two for a texture
// coordinate. Every triangle carries its own flat normal, so ground built
// from it is faceted the way hand-made rock is. Coordinates are y-up: the
// game's (x, y) on the ground is (x, z) here.
//
// From Carnage's arena (2026-12-19).

/**
 * A repeatable 0..1 from a position and a salt. Presentation only: it makes
 * one rock differ from the next the same way every time.
 * @param {number} x
 * @param {number} y
 * @param {number} [salt]
 */
export function hash(x, y, salt = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * '#rgb' or '#rrggbb' as three numbers 0..1, as written.
 * @param {string} text
 * @returns {[number, number, number]}
 */
export function rgb(text) {
  const n = parseInt(text.length === 4 ? text.slice(1).replace(/./g, '$&$&') : text.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * A list of triangles being built. `top` and `side` are the two shapes ground
 * is made of: a four-cornered top facing up, and a side standing on an edge.
 * @param {{ uvScale?: number }} [options] world units a texture repeat spans (160)
 */
export function createMeshBuilder(options = {}) {
  const span = options.uvScale ?? 160;
  const positions = [];
  const normals = [];
  const colors = [];
  const uvs = [];

  const tri = (a, b, c, ca, cb, cc, ua, ub, uc) => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  const top = (p00, p10, p11, p01, c00, c10, c11, c01) => {
    const uv = (p) => [p[0] / span, p[2] / span];
    tri(p00, p01, p11, c00, c01, c11, uv(p00), uv(p01), uv(p11));
    tri(p00, p11, p10, c00, c11, c10, uv(p00), uv(p11), uv(p10));
  };

  const side = (ax, az, bx, bz, lowA, lowB, highA, highB, nx, nz, foot, head, leanA = [0, 0], leanB = [0, 0]) => {
    if (highA - lowA < 0.5 && highB - lowB < 0.5) return;
    const a0 = [ax, lowA, az];
    const b0 = [bx, lowB, bz];
    const a1 = [ax + leanA[0], Math.max(lowA, highA), az + leanA[1]];
    const b1 = [bx + leanB[0], Math.max(lowB, highB), bz + leanB[1]];
    const along = Math.abs(bx - ax) + Math.abs(bz - az);
    const base = (ax + az) / span;
    const u0 = [base, a0[1] / span];
    const u1 = [base + along / span, b0[1] / span];
    const u2 = [base, a1[1] / span];
    const u3 = [base + along / span, b1[1] / span];
    // Which way round faces outward depends on the side: the normal of
    // (a0, b0, a1) is (-ez, 0, ex), and where that points away from (nx, nz)
    // it goes round the other way.
    const ex = b0[0] - a0[0];
    const ez = b0[2] - a0[2];
    const outward = -ez * nx + ex * nz;
    if (outward < 0) {
      tri(a0, a1, b0, foot, head, foot, u0, u2, u1);
      tri(b0, a1, b1, foot, head, head, u1, u2, u3);
    } else {
      tri(a0, b0, a1, foot, foot, head, u0, u1, u2);
      tri(b0, b1, a1, foot, head, head, u1, u3, u2);
    }
  };

  return {
    tri,
    top,
    side,
    get triangles() {
      return positions.length / 9;
    },
    build() {
      return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors), uvs: new Float32Array(uvs) };
    },
  };
}
