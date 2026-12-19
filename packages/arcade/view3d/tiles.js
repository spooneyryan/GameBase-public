// @ccllc/arcade/view3d/tiles — a grid of tiles, stood up into ground.
//
// A top-down game's map is a grid of tiles. Seen from a car rather than from
// above, the solid ones have to stand up, and this says how, one way for
// each kind of tile:
//
//   floor   open ground, drawn by the game's own floor (not here)
//   mound   rock: rises away from its edges, a level a tile in, tapering
//           as it climbs, and keeps climbing past the edge of the map into
//           a rim round it
//   block   a flat-topped block on its tile, with a hazard stripe across
//           every other one if `colours.stripe` says so
//   pit     a hole: walls facing into it and a floor below the ground
//
// All of it as one list of triangles (./mesh.js) and a height per tile, for a
// camera to clear (./rig.js). A wall stands exactly on the edge of its tile,
// so what a car bumps into is what the driver sees. Coordinates: the grid's
// column is x, its row is z, and y is up.
//
// From Carnage's arena (2026-12-19); its numbers and colours are the defaults.

import { createMeshBuilder, hash, rgb } from './mesh.js';

export const TILE_STANDS = Object.freeze(['floor', 'mound', 'block', 'pit']);

const FLOOR = 0;
const MOUND = 1;
const BLOCK = 2;
const PIT = 3;
const CODE = { floor: FLOOR, mound: MOUND, block: BLOCK, pit: PIT };

export const TILE_TERRAIN_DEFAULTS = Object.freeze({
  tile: 40,
  moundRim: 58,
  moundRise: 30,
  moundLevels: 3,
  rimTiles: 5,
  blockTop: 46,
  pitDepth: 70,
  uvScale: 160,
  colours: Object.freeze({
    moundLow: '#6a635c',
    moundHigh: '#9a9288',
    moundFoot: '#4a443f',
    block: '#aaa69d',
    blockFoot: '#6f6b64',
    stripe: '#d9b52c',
    pitLip: '#3a2c1e',
    pitFloor: '#050506',
  }),
});

function resolve(options) {
  const o = { ...TILE_TERRAIN_DEFAULTS, ...options, colours: { ...TILE_TERRAIN_DEFAULTS.colours, ...options.colours } };
  const stand = options.stand;
  const standOf = typeof stand === 'function' ? stand : (code) => (stand ? stand[code] : 'floor') ?? 'floor';
  return { ...o, standOf };
}

/** The map with a margin of mound round it, so the walls can ask about any tile without caring where the edge is. */
function pad(grid, o) {
  const margin = o.rimTiles;
  const cols = grid.cols + margin * 2;
  const rows = grid.rows + margin * 2;
  const kind = new Uint8Array(cols * rows).fill(MOUND);
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      kind[(row + margin) * cols + col + margin] = CODE[o.standOf(grid.cells[row * grid.cols + col])] ?? FLOOR;
    }
  }
  // Depth by peeling: a mound tile beside anything else is 1, beside a 1 is 2, and so on.
  const depth = new Uint8Array(cols * rows);
  const most = o.moundLevels + 2;
  for (let i = 0; i < kind.length; i += 1) depth[i] = kind[i] === MOUND ? most : 0;
  for (let level = 1; level < most; level += 1) {
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const i = row * cols + col;
        if (depth[i] < most) continue;
        let least = most;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const r = row + dr;
            const c = col + dc;
            // Past the margin it is mound for ever: as deep as it gets.
            const d = r < 0 || c < 0 || r >= rows || c >= cols ? most : depth[r * cols + c];
            if (d < least) least = d;
          }
        }
        if (least === level - 1) depth[i] = level;
      }
    }
  }
  return { cols, rows, margin, kind, depth };
}

/** How high the ground stands at a corner where four tiles meet (padded tile coordinates). */
function cornerHeight(grid, o, col, row) {
  let least = 99;
  for (let dr = -1; dr <= 0; dr += 1) {
    for (let dc = -1; dc <= 0; dc += 1) {
      const r = row + dr;
      const c = col + dc;
      const d = r < 0 || c < 0 || r >= grid.rows || c >= grid.cols ? o.moundLevels + 2 : grid.depth[r * grid.cols + c];
      if (d < least) least = d;
    }
  }
  if (least === 0) least = 1;
  // Outside the map the mound keeps climbing one level more than inside it.
  const inside = col > grid.margin && row > grid.margin && col < grid.cols - grid.margin && row < grid.rows - grid.margin;
  const levels = Math.min(inside ? o.moundLevels : o.moundLevels + 1, least - 1);
  const rough = hash(col, row, 71);
  return o.moundRim + levels * o.moundRise + rough * (levels > 0 ? 22 : 12);
}

/**
 * How far in from the corner of its tile the top of a mound stands, so it
 * tapers as it rises instead of standing as a box. Its foot stays on the
 * tile's edge, where a car meets it.
 */
function cornerLean(grid, col, row) {
  let x = 0;
  let z = 0;
  for (let dr = -1; dr <= 0; dr += 1) {
    for (let dc = -1; dc <= 0; dc += 1) {
      const r = row + dr;
      const c = col + dc;
      const mound = r < 0 || c < 0 || r >= grid.rows || c >= grid.cols || grid.kind[r * grid.cols + c] === MOUND;
      if (!mound) continue;
      x += dc === 0 ? 1 : -1;
      z += dr === 0 ? 1 : -1;
    }
  }
  const length = Math.hypot(x, z);
  if (length === 0) return [0, 0];
  const lean = 8 + hash(col, row, 83) * 7;
  return [(x / length) * lean, (z / length) * lean];
}

const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * A tile grid stood up: the triangles of every mound, block and pit, the
 * height of each tile's top, and the height under any point.
 *
 * @param {{ cols: number, rows: number, cells: ArrayLike<number> }} grid
 * @param {object} [options]
 */
export function buildTileTerrain(grid, options = {}) {
  const o = resolve(options);
  const padded = pad(grid, o);
  const tile = o.tile;

  // -- heights ---------------------------------------------------------------
  const heights = new Float32Array(grid.cols * grid.rows);
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      const c = col + padded.margin;
      const r = row + padded.margin;
      const kind = padded.kind[r * padded.cols + c];
      if (kind === BLOCK) heights[row * grid.cols + col] = o.blockTop;
      else if (kind === MOUND) {
        heights[row * grid.cols + col] = Math.max(cornerHeight(padded, o, c, r), cornerHeight(padded, o, c + 1, r), cornerHeight(padded, o, c, r + 1), cornerHeight(padded, o, c + 1, r + 1));
      }
    }
  }
  const beyond = o.moundRim + (o.moundLevels + 1) * o.moundRise + 22;
  const heightAt = (x, y) => {
    const col = Math.floor(x / tile);
    const row = Math.floor(y / tile);
    if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return beyond;
    return heights[row * grid.cols + col];
  };

  // -- walls -------------------------------------------------------------------
  const colour = {};
  for (const [name, text] of Object.entries(o.colours)) colour[name] = text ? rgb(text) : null;
  const builder = createMeshBuilder({ uvScale: o.uvScale });
  const { top, side } = builder;
  const kindAt = (col, row) => (col < 0 || row < 0 || col >= padded.cols || row >= padded.rows ? MOUND : padded.kind[row * padded.cols + col]);
  const solid = (kind) => kind === MOUND || kind === BLOCK;
  const floorOf = (kind) => (kind === PIT ? -o.pitDepth : 0);
  const topAt = (kind, col, row) => (kind === BLOCK ? o.blockTop : kind === MOUND ? cornerHeight(padded, o, col, row) : floorOf(kind));

  const off = padded.margin * tile;
  for (let row = 0; row < padded.rows; row += 1) {
    for (let col = 0; col < padded.cols; col += 1) {
      const kind = kindAt(col, row);
      const isPit = kind === PIT;
      if (!solid(kind) && !isPit) continue;
      const x0 = col * tile - off;
      const x1 = x0 + tile;
      const z0 = row * tile - off;
      const z1 = z0 + tile;
      const h00 = topAt(kind, col, row);
      const h10 = topAt(kind, col + 1, row);
      const h11 = topAt(kind, col + 1, row + 1);
      const h01 = topAt(kind, col, row + 1);
      const still = [0, 0];
      const l00 = kind === MOUND ? cornerLean(padded, col, row) : still;
      const l10 = kind === MOUND ? cornerLean(padded, col + 1, row) : still;
      const l11 = kind === MOUND ? cornerLean(padded, col + 1, row + 1) : still;
      const l01 = kind === MOUND ? cornerLean(padded, col, row + 1) : still;

      // Mound lightens as it climbs and varies tile to tile; a block is even.
      const grain = 0.9 + hash(col, row, 13) * 0.2;
      const tint = (h) => {
        if (isPit) return colour.pitFloor;
        if (kind === BLOCK) return shade(colour.block, grain);
        return shade(mix(colour.moundLow, colour.moundHigh, Math.min(1, (h - o.moundRim) / (o.moundLevels * o.moundRise + 20))), grain);
      };
      const foot = isPit ? colour.pitFloor : kind === BLOCK ? colour.blockFoot : colour.moundFoot;

      top([x0 + l00[0], h00, z0 + l00[1]], [x1 + l10[0], h10, z0 + l10[1]], [x1 + l11[0], h11, z1 + l11[1]], [x0 + l01[0], h01, z1 + l01[1]], tint(h00), tint(h10), tint(h11), tint(h01));
      if (kind === BLOCK && colour.stripe && (col + row) % 2 === 0) {
        const y = o.blockTop + 0.4;
        const s = colour.stripe;
        const a = (tile * 17) / 40;
        const b = (tile * 23) / 40;
        top([x0 + 6, y, z0 + a], [x1 - 6, y, z0 + a], [x1 - 6, y, z0 + b], [x0 + 6, y, z0 + b], s, s, s, s);
      }

      // The four sides: west, east, north, south. Each shows only where its neighbour stands lower.
      const edges = [
        [col - 1, row, x0, z0, x0, z1, h00, h01, col, row, col, row + 1, l00, l01],
        [col + 1, row, x1, z0, x1, z1, h10, h11, col + 1, row, col + 1, row + 1, l10, l11],
        [col, row - 1, x0, z0, x1, z0, h00, h10, col, row, col + 1, row, l00, l10],
        [col, row + 1, x0, z1, x1, z1, h01, h11, col, row + 1, col + 1, row + 1, l01, l11],
      ];
      for (const [nc, nr, ax, az, bx, bz, ha, hb, cac, car, cbc, cbr, leanA, leanB] of edges) {
        // Past the margin there is only more mound at the same height: nothing to show.
        if (nc < 0 || nr < 0 || nc >= padded.cols || nr >= padded.rows) continue;
        const other = kindAt(nc, nr);
        const nx = nc - col;
        const nz = nr - row;
        if (isPit) {
          // A pit's wall is the ground beside it, seen from inside the hole: it faces back into the pit.
          if (other === PIT || solid(other)) continue;
          side(ax, az, bx, bz, -o.pitDepth, -o.pitDepth, 0, 0, -nx, -nz, colour.pitFloor, colour.pitLip);
          continue;
        }
        const lowA = solid(other) ? topAt(other, cac, car) : floorOf(other);
        const lowB = solid(other) ? topAt(other, cbc, cbr) : floorOf(other);
        // Mound against mound shares its corners: nothing between them to show.
        if (kind === MOUND && other === MOUND) continue;
        side(ax, az, bx, bz, lowA, lowB, ha, hb, nx, nz, lowA <= 0 ? foot : tint(lowA), tint(Math.max(ha, hb)), leanA, leanB);
      }
    }
  }

  return { mesh: builder.build(), heights, heightAt, beyond, pitDepth: o.pitDepth };
}
