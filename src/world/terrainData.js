/**
 * Pure (no THREE) bake jobs shared by the web worker and the main-thread fallback:
 *   buildTile  -> terrain tile vertex arrays (heights, normals, biome masks, geomorph deltas, skirts)
 *   buildVeg   -> ground-cover instances (wheat/grass/flowers) for one cell
 *   buildStatic-> rocks, slabs, fallen logs and birch trees for a large cell
 * Instance layout is placement.STRIDE (8 floats). For ground cover `variant` is kind*4 + v (kind 0 wheat, 1 grass, 2 flower).
 */
import { heightAt, woodAt, ridgeAt, laneAt } from './heightfield.js';
import { wheatDensity, scatterRows, fillTrees, fillRocks, fillLogs, STRIDE } from './placement.js';

export const TILE_N = 32;

/** Terrain tile: size m square at (x0,z0), N quads per side, plus a one-quad skirt ring. Vertex grid is (N+3)^2, local coords relative to (x0,z0). */
export function buildTile(x0, z0, size, N = TILE_N, morphEnd = size * 3.4) {
  const G = N + 3, cell = size / N;
  const H = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) H[j * G + i] = heightAt(x0 + (i - 1) * cell, z0 + (j - 1) * cell);
  const pos = new Float32Array(G * G * 3), nrm = new Float32Array(G * G * 3), bio = new Float32Array(G * G * 4), mor = new Float32Array(G * G * 2);
  const skirt = Math.max(1.6, cell * 1.3);
  let minY = 1e9, maxY = -1e9;
  const at = (i, j) => H[Math.min(G - 1, Math.max(0, j)) * G + Math.min(G - 1, Math.max(0, i))];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const gi = Math.min(N, Math.max(0, i - 1)), gj = Math.min(N, Math.max(0, j - 1)); // clamped interior index (skirt copies the edge)
    const isSkirt = i === 0 || j === 0 || i === G - 1 || j === G - 1;
    const hi = gj + 1, hj = gi + 1; // H index of the interior vertex
    const h = at(hj, hi), o = (j * G + i);
    pos[o * 3] = gi * cell; pos[o * 3 + 1] = h - (isSkirt ? skirt : 0); pos[o * 3 + 2] = gj * cell;
    const dx = at(hj - 1, hi) - at(hj + 1, hi), dz = at(hj, hi - 1) - at(hj, hi + 1), l = Math.hypot(dx, 2 * cell, dz);
    nrm[o * 3] = dx / l; nrm[o * 3 + 1] = 2 * cell / l; nrm[o * 3 + 2] = dz / l;
    // geomorph target: height of the 2x coarser grid at this vertex
    let coarse = h; const oi = gi & 1, oj = gj & 1;
    if (oi && !oj) coarse = (at(hj - 1, hi) + at(hj + 1, hi)) * 0.5; else if (!oi && oj) coarse = (at(hj, hi - 1) + at(hj, hi + 1)) * 0.5;
    else if (oi && oj) coarse = (at(hj - 1, hi - 1) + at(hj + 1, hi + 1) + at(hj - 1, hi + 1) + at(hj + 1, hi - 1)) * 0.25;
    mor[o * 2] = coarse - h; mor[o * 2 + 1] = morphEnd;
    const wx = x0 + gi * cell, wz = z0 + gj * cell;
    const wood = woodAt(wx, wz), ridge = Math.min(1, ridgeAt(wx, wz) * 6), lane = laneAt(wx, wz), wheat = wheatDensity(wx, wz);
    bio[o * 4] = wood; bio[o * 4 + 1] = ridge; bio[o * 4 + 2] = lane; bio[o * 4 + 3] = wheat;
    if (h - (isSkirt ? skirt : 0) < minY) minY = h - (isSkirt ? skirt : 0); if (h > maxY) maxY = h;
  }
  return { pos, nrm, bio, mor, minY, maxY, G };
}

/** Shared index buffer for a tile with (N+3)^2 vertices. */
export function tileIndices(N = TILE_N) {
  const G = N + 3, idx = new Uint16Array((G - 1) * (G - 1) * 6); let k = 0;
  for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) {
    const a = j * G + i, b = a + 1, c = a + G, d = c + 1;
    if (((i + j) & 1) === 0) { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
    else { idx[k++] = a; idx[k++] = c; idx[k++] = d; idx[k++] = a; idx[k++] = d; idx[k++] = b; }
  }
  return idx;
}

/** Ground-cover cell. spacing = wheat lattice pitch (m); grass/flowers use multiples. sizeMul scales tufts so coarse bands still fill the ground. */
export function buildVeg(x0, z0, size, spacing, sizeMul = 1) {
  const cap = 24000, tmp = new Float32Array(cap * STRIDE); let n = 0;
  const parts = [['wheat', spacing, 0], ['grass', spacing * 1.35, 4], ['flower', spacing * 2.6, 8]];
  for (const [kind, sp, vb] of parts) {
    const gridN = Math.ceil(size / sp), start = n;
    const rows = scatterRows(kind, x0, z0, sp, gridN, 0, gridN, 1, tmp, n);
    n = rows;
    for (let k = start; k < n; k++) {
      const o = k * STRIDE;
      if (tmp[o] < x0 || tmp[o] >= x0 + size || tmp[o + 2] < z0 || tmp[o + 2] >= z0 + size) { // lattice rows overhang slightly: compact them away
        tmp.copyWithin(o, (n - 1) * STRIDE, n * STRIDE); n--; k--; continue;
      }
      tmp[o + 3] *= sizeMul * (kind === 'wheat' ? 1 : 1 + (sizeMul - 1) * 0.5); tmp[o + 5] = vb + (tmp[o + 5] & 3);
    }
  }
  return tmp.slice(0, n * STRIDE);
}

/** Large static cell (rocks, slabs, logs, trees). Each array has STRIDE floats per instance. */
export function buildStatic(x0, z0, size) {
  const trees = new Float32Array(9000 * STRIDE), nt = fillTrees(x0, z0, size, trees, 9000);
  const rocks = new Float32Array(400 * STRIDE), nr = fillRocks(false, x0, z0, size, rocks, 400);
  const slabs = new Float32Array(200 * STRIDE), ns = fillRocks(true, x0, z0, size, slabs, 200);
  const logs = new Float32Array(120 * STRIDE), nl = fillLogs(x0, z0, size, logs, 120);
  return { trees: trees.slice(0, nt * STRIDE), rocks: rocks.slice(0, nr * STRIDE), slabs: slabs.slice(0, ns * STRIDE), logs: logs.slice(0, nl * STRIDE) };
}

/** Coarse heightmap (row-major) for the heightfield-shadow texture: res x res samples over [x0, x0+size). */
export function buildHeightmap(x0, z0, size, res, rowFrom, rowTo) {
  const out = new Float32Array(res * (rowTo - rowFrom)), step = size / res;
  for (let j = rowFrom; j < rowTo; j++) for (let i = 0; i < res; i++) out[(j - rowFrom) * res + i] = heightAt(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
  return out;
}
