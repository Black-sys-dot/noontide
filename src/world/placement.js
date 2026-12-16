/**
 * Deterministic seeded placement (pure, node-testable). Nothing is stored: every instance is a function of its global lattice index,
 * so cells can be (re)built in any order / LOD / quality tier and always agree with exposure + collision queries.
 *
 * Instance record layout used by vegetation (8 floats): x, y, z, scale, yaw, variant, tint(0..1), extra
 */
import { hash2, clamp, smoothstep, fbm, vnoise } from './noise.js';
import { heightAt, woodAt, ridgeAt, laneAt, slopeAt, figureMask } from './heightfield.js';
import { SITES } from './sites.js';

export const STRIDE = 8;
const S_WHEAT = 101, S_GRASS = 202, S_FLOWER = 303, S_TREE = 404, S_ROCK = 505, S_SLAB = 606, S_LOG = 707;

/* ---------- site exclusion ---------- */
const CLEAR = SITES.filter((s) => s.flat || s.radius).map((s) => ({ x: s.x, z: s.z, r: s.flat ? s.flat[0] : Math.min(s.radius, 6), kind: s.kind }));
/** 0..1: 0 inside the cleared footprint of a site, 1 well outside. */
export function siteClear(x, z, scale = 1) {
  let c = 1;
  for (let i = 0; i < CLEAR.length; i++) {
    const s = CLEAR[i], dx = x - s.x, dz = z - s.z, rr = s.r * scale * 1.5; if (dx * dx + dz * dz > rr * rr) continue;
    c = Math.min(c, smoothstep(s.r * scale * 0.55, s.r * scale * 1.5, Math.sqrt(dx * dx + dz * dz)));
  }
  return c;
}

/* ---------- density fields (0..1) ---------- */
export function wheatDensity(x, z) {
  const wood = woodAt(x, z), ridge = clamp(ridgeAt(x, z) * 7);
  const steppe = (1 - wood) * (1 - ridge); if (steppe <= 0.01) return 0;
  const patch = 0.4 + 0.6 * smoothstep(0.22, 0.5, fbm(x / 75, z / 75, 2, 41));
  return steppe * patch * (1 - laneAt(x, z)) * siteClear(x, z, 1.15);
}
/** Continuous wheat coverage 0..1 for gameplay (Noonwife spawn / pathing). */
export const wheatCover = wheatDensity;
export function grassDensity(x, z) {
  const wood = woodAt(x, z), ridgeN = ridgeAt(x, z), ridge = clamp(ridgeN * 7);
  const lane = laneAt(x, z);
  const n = fbm(x / 40, z / 40, 2, 51);
  const d = wood * (0.55 + 0.45 * n) + ridge * (1 - clamp(ridgeN * 3.2)) * 0.8 * (0.4 + n * 0.6) + (1 - wood) * (1 - ridge) * (0.16 + 0.55 * lane);
  return clamp(d) * siteClear(x, z, 0.8);
}
export function flowerDensity(x, z) {
  const wood = woodAt(x, z), ridge = clamp(ridgeAt(x, z) * 7); const steppe = (1 - wood) * (1 - ridge * 0.6);
  const meadow = smoothstep(0.55, 0.72, fbm(x / 55, z / 55, 2, 77));
  const lane = laneAt(x, z);
  return clamp(steppe * (meadow * 0.9 + lane * 0.15)) * siteClear(x, z, 0.8);
}
export function treeDensity(x, z) {
  if (x > -45 || z > 280) return 0;
  const wood = woodAt(x, z); if (wood < 0.04) return 0;
  const clearing = smoothstep(0.28, 0.4, fbm(x / 85, z / 85, 2, 61));        // forest glades
  const dense = 0.55 + 0.45 * smoothstep(0.35, 0.65, fbm(x / 160 + 9, z / 160, 2, 62));
  return clamp(wood * wood * (0.25 + 0.75 * clearing) * dense) * siteClear(x, z, 1.35);
}

/* ---------- trees ---------- */
export const TREE_CELL = 6.5, TREE_H = 12;
const HOLLOW = SITES.find((s) => s.id === 'hollow_birch');
/** Tree in lattice cell (ci,cj). Fills out {x,z,scale,yaw,eyes,eyeYaw,variant,lean} and returns true, or returns false. */
export function treeInCell(ci, cj, out) {
  const p = hash2(ci, cj, S_TREE);
  const x = (ci + 0.12 + 0.76 * hash2(ci, cj, S_TREE + 1)) * TREE_CELL, z = (cj + 0.12 + 0.76 * hash2(ci, cj, S_TREE + 2)) * TREE_CELL;
  if (x > -45 || z > 280) return false;
  const d = treeDensity(x, z); if (p >= d * 0.9) return false;
  if (HOLLOW && Math.hypot(x - HOLLOW.x, z - HOLLOW.z) < 6) return false;
  out.x = x; out.z = z; out.scale = 0.78 + 0.5 * hash2(ci, cj, S_TREE + 3); out.yaw = hash2(ci, cj, S_TREE + 4) * 6.2832;
  const e = hash2(ci, cj, S_TREE + 5); out.eyes = e < 0.3 ? 1 + Math.floor(hash2(ci, cj, S_TREE + 6) * 4) : 0; out.eyeYaw = hash2(ci, cj, S_TREE + 7) * 6.2832;
  out.variant = Math.floor(hash2(ci, cj, S_TREE + 8) * 4); out.lean = (hash2(ci, cj, S_TREE + 9) - 0.5) * 0.12; return true;
}
const _t = { x: 0, z: 0, scale: 1, yaw: 0, eyes: 0, eyeYaw: 0, variant: 0, lean: 0 };
/** Visit trees whose trunk centre is within r of (x,z). cb(tree) receives a shared scratch object. */
export function forEachTree(x, z, r, cb) {
  if (x - r > -45 || z - r > 280) return;
  const i0 = Math.floor((x - r) / TREE_CELL), i1 = Math.floor((x + r) / TREE_CELL), j0 = Math.floor((z - r) / TREE_CELL), j1 = Math.floor((z + r) / TREE_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (treeInCell(i, j, _t) && (_t.x - x) ** 2 + (_t.z - z) ** 2 <= r * r) cb(_t);
}
/** Write birch instances for a world rect [x0,x0+size)x[z0,z0+size) into `out`; returns count. */
export function fillTrees(x0, z0, size, out, cap, stride = STRIDE) {
  const i0 = Math.floor(x0 / TREE_CELL), i1 = Math.floor((x0 + size) / TREE_CELL), j0 = Math.floor(z0 / TREE_CELL), j1 = Math.floor((z0 + size) / TREE_CELL);
  let n = 0;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    if (n >= cap) return n;
    if (!treeInCell(i, j, _t)) continue;
    if (_t.x < x0 || _t.x >= x0 + size || _t.z < z0 || _t.z >= z0 + size) continue;
    const o = n * stride; out[o] = _t.x; out[o + 1] = heightAt(_t.x, _t.z) - 0.1; out[o + 2] = _t.z; out[o + 3] = _t.scale; out[o + 4] = _t.yaw;
    out[o + 5] = _t.variant; out[o + 6] = _t.eyes + (_t.eyeYaw / 6.2832) * 0.9; /* int part = eye count, frac = eye direction */ out[o + 7] = _t.lean; n++;
  }
  return n;
}
/** Canopy cover 0..1 along a ray from (x,y,z) toward the sun (unit dir sx,sy,sz). Crowns are ellipsoids; see TECH s8. */
export function canopyCover(x, y, z, sx, sy, sz) {
  if (sy < 0.05) return 1; if (x - 60 > -45 && sx >= 0) return 0;
  let keep = 1; // product of (1 - c_i)
  for (let k = 0; k < 3; k++) {
    const hy = 4.8 + k * 3.1; if (hy <= y) continue;
    const t = (hy - y) / sy, px = x + sx * t, pz = z + sz * t;
    if (px > -40) continue;
    forEachTree(px, pz, 4.6, (tr) => {
      const H = TREE_H * tr.scale, hc = H * 0.66, hh = H * 0.42, R = 3.3 * tr.scale;
      const q = (hy - hc) / hh; if (q * q >= 1) return;
      const r = R * Math.sqrt(1 - q * q), d = Math.hypot(tr.x - px, tr.z - pz); if (d >= r) return;
      keep *= 1 - 0.62 * (1 - smoothstep(r * 0.45, r, d));
    });
  }
  return 1 - keep;
}

/* ---------- rocks ---------- */
export const ROCK_CELL = 14, SLAB_CELL = 30;
const _r = { x: 0, z: 0, scale: 1, yaw: 0, variant: 0, tint: 0, type: 0, nx: 0, nz: 1 };
export function rockInCell(ci, cj, out = _r) {
  const p = hash2(ci, cj, S_ROCK);
  const x = (ci + 0.1 + 0.8 * hash2(ci, cj, S_ROCK + 1)) * ROCK_CELL, z = (cj + 0.1 + 0.8 * hash2(ci, cj, S_ROCK + 2)) * ROCK_CELL;
  const ridge = ridgeAt(x, z), wood = woodAt(x, z);
  let prob = 0.012 + wood * 0.05 + clamp(ridge * 6) * 0.2;
  if (ridge > 0.04) prob += clamp(slopeAt(x, z) * 2.4) * 0.5 * (1 - figureMask(x, z) * 0.9);
  prob *= siteClear(x, z, 1.4); if (p >= prob) return false;
  const u = hash2(ci, cj, S_ROCK + 3);
  out.x = x; out.z = z; out.scale = (0.55 + 1.9 * u * u) * (1 + clamp(ridge * 6) * 0.5); out.yaw = hash2(ci, cj, S_ROCK + 4) * 6.2832;
  out.variant = Math.floor(hash2(ci, cj, S_ROCK + 5) * 3); out.tint = clamp(ridge * 5) * 0.8 + 0.1 * hash2(ci, cj, S_ROCK + 6); out.type = 0; return true;
}
const _n3 = [0, 1, 0];
export function slabInCell(ci, cj, out = _r) {
  const p = hash2(ci, cj, S_SLAB);
  const x = (ci + 0.1 + 0.8 * hash2(ci, cj, S_SLAB + 1)) * SLAB_CELL, z = (cj + 0.1 + 0.8 * hash2(ci, cj, S_SLAB + 2)) * SLAB_CELL;
  const ridge = ridgeAt(x, z); if (ridge < 0.07) return false;
  if (siteClear(x, z, 1.6) < 0.99 || figureMask(x, z) > 0.2) return false;
  const sl = slopeAt(x, z); const prob = smoothstep(0.1, 0.26, sl) * 0.75 * smoothstep(0.07, 0.2, ridge);
  if (p >= prob) return false;
  const n = normalAtLocal(x, z); // slab faces downhill
  out.x = x; out.z = z; out.scale = 0.7 + 0.8 * hash2(ci, cj, S_SLAB + 3); out.yaw = Math.atan2(n[0], n[2]) + (hash2(ci, cj, S_SLAB + 4) - 0.5) * 0.5;
  out.variant = Math.floor(hash2(ci, cj, S_SLAB + 5) * 3); out.tint = 0.9; out.type = 1; out.nx = n[0]; out.nz = n[2]; return true;
}
function normalAtLocal(x, z) { const e = 1.5, hx = heightAt(x - e, z) - heightAt(x + e, z), hz = heightAt(x, z - e) - heightAt(x, z + e), l = Math.hypot(hx, 2 * e, hz); _n3[0] = hx / l; _n3[1] = 2 * e / l; _n3[2] = hz / l; return _n3; }
/** Write rocks (type 0) or slabs (type 1) of a rect into `out` (8 floats each: x,y,z,scale,yaw,variant,tint,type). */
export function fillRocks(slab, x0, z0, size, out, cap, stride = STRIDE) {
  const C = slab ? SLAB_CELL : ROCK_CELL, fn = slab ? slabInCell : rockInCell;
  const i0 = Math.floor(x0 / C), i1 = Math.floor((x0 + size) / C), j0 = Math.floor(z0 / C), j1 = Math.floor((z0 + size) / C); let n = 0;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    if (n >= cap) return n; if (!fn(i, j, _r)) continue;
    if (_r.x < x0 || _r.x >= x0 + size || _r.z < z0 || _r.z >= z0 + size) continue;
    const o = n * stride; out[o] = _r.x; out[o + 1] = heightAt(_r.x, _r.z) - _r.scale * (slab ? 0.8 : 0.18); out[o + 2] = _r.z; out[o + 3] = _r.scale; out[o + 4] = _r.yaw; out[o + 5] = _r.variant; out[o + 6] = _r.tint; out[o + 7] = _r.type; n++;
  }
  return n;
}
/** Large rocks/slabs near a point, for collisions: cb(x,z,radius,height,type). */
export function forEachBigRock(x, z, r, cb) {
  let i0 = Math.floor((x - r) / ROCK_CELL), i1 = Math.floor((x + r) / ROCK_CELL), j0 = Math.floor((z - r) / ROCK_CELL), j1 = Math.floor((z + r) / ROCK_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (rockInCell(i, j, _r) && _r.scale > 1.1) cb(_r.x, _r.z, _r.scale * 0.8, _r.scale * 0.9, 0, _r.yaw);
  i0 = Math.floor((x - r) / SLAB_CELL); i1 = Math.floor((x + r) / SLAB_CELL); j0 = Math.floor((z - r) / SLAB_CELL); j1 = Math.floor((z + r) / SLAB_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (slabInCell(i, j, _r)) cb(_r.x, _r.z, 2.6 * _r.scale, 8 * _r.scale, 1, _r.yaw);
}
/** Fallen logs (rect fill): x,y,z,scale,yaw,variant,tint,extra (extra = length m). */
export const LOG_CELL = 34;
export function fillLogs(x0, z0, size, out, cap, stride = STRIDE) {
  const i0 = Math.floor(x0 / LOG_CELL), i1 = Math.floor((x0 + size) / LOG_CELL), j0 = Math.floor(z0 / LOG_CELL), j1 = Math.floor((z0 + size) / LOG_CELL); let n = 0;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    if (n >= cap) return n;
    const x = (i + 0.1 + 0.8 * hash2(i, j, S_LOG + 1)) * LOG_CELL, z = (j + 0.1 + 0.8 * hash2(i, j, S_LOG + 2)) * LOG_CELL;
    if (x < x0 || x >= x0 + size || z < z0 || z >= z0 + size) continue;
    const w = woodAt(x, z); if (hash2(i, j, S_LOG) >= w * 0.55 * siteClear(x, z, 1.3)) continue;
    const o = n * stride; out[o] = x; out[o + 1] = heightAt(x, z) + 0.02; out[o + 2] = z; out[o + 3] = 0.8 + 0.5 * hash2(i, j, S_LOG + 3); out[o + 4] = hash2(i, j, S_LOG + 4) * 6.2832;
    out[o + 5] = 0; out[o + 6] = hash2(i, j, S_LOG + 5); out[o + 7] = 4.5 + 3 * hash2(i, j, S_LOG + 6); n++;
  }
  return n;
}

/* ---------- ground cover scatter (wheat / grass / flowers) ---------- */
const KIND = {
  wheat: { seed: S_WHEAT, density: wheatDensity }, grass: { seed: S_GRASS, density: grassDensity }, flower: { seed: S_FLOWER, density: flowerDensity },
};
/**
 * Jittered-grid scatter of a rect into `out`. `spacing` is the lattice pitch (m): global lattice => nested across quality (qScale thins by
 * a fixed per-point hash). Optional `ring`=[r0,r1] + (cx,cz) skips points outside the annulus (cell fill is the common case: no ring).
 * Returns the instance count. Resumable: call with row range [gj0,gj1) to time-slice.
 */
export function scatterRows(kind, x0, z0, spacing, gridN, rowFrom, rowTo, qScale, out, count, stride = STRIDE) {
  const K = KIND[kind], gi0 = Math.round(x0 / spacing), gj0 = Math.round(z0 / spacing); let n = count;
  for (let jj = rowFrom; jj < rowTo; jj++) for (let ii = 0; ii < gridN; ii++) {
    const gi = gi0 + ii, gj = gj0 + jj;
    const accept = hash2(gi, gj, K.seed); if (accept > qScale) continue;                       // cheap quality thinning first
    const x = (gi + 0.5 + (hash2(gi, gj, K.seed + 1) - 0.5) * 0.95) * spacing, z = (gj + 0.5 + (hash2(gi, gj, K.seed + 2) - 0.5) * 0.95) * spacing;
    const d = K.density(x, z); if (accept / qScale >= d) continue;                           // density threshold uses the normalised hash
    const o = n * stride; const h = heightAt(x, z);
    if (kind !== 'flower' && ridgeAt(x, z) > 0.03 && slopeAt(x, z) > 0.28) continue;
    out[o] = x; out[o + 1] = h - 0.04; out[o + 2] = z;
    let sc = 0.8 + 0.45 * hash2(gi, gj, K.seed + 3);
    if (kind === 'wheat') sc *= 0.86 + 0.34 * fbm(x / 33, z / 33, 2, 44);
    out[o + 3] = sc; out[o + 4] = hash2(gi, gj, K.seed + 4) * 6.2832; out[o + 5] = Math.floor(hash2(gi, gj, K.seed + 5) * 4);
    out[o + 6] = clamp(0.62 * fbm(x / 47, z / 47, 2, 45) + 0.38 * hash2(gi, gj, K.seed + 6)); out[o + 7] = d; n++;
  }
  return n;
}
