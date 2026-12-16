/**
 * Collision + sun-occlusion primitives (pure, no THREE). One spatial-hash (16 m cells) of authored colliders
 * (landmarks, tents, ruins) plus procedural queries for trees (trunks) and big rocks (see placement.js).
 *
 * Collider kinds (all world space):
 *   obb  {cx,cy,cz,hx,hy,hz,yaw}      oriented box (yaw = three.js rotation.y)
 *   cyl  {x,z,r,y0,y1,r1?}            vertical (tapered) cylinder; r1 = radius at y1
 *   sdf  {fn(x,y,z)->dist, min:[..], max:[..]}  exact signed-distance solids (skull, barrow)
 *   sphere {x,y,z,r}
 * flags: solid (blocks movement, default true), shade (blocks the sun, default true), walkable (can stand on top, default true)
 */
import { forEachTree, forEachBigRock } from './placement.js';

const CELL = 16;
const key = (i, j) => (i + 600) * 2048 + (j + 600);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class ColliderSet {
  constructor() { this.grid = new Map(); this.all = new Set(); this.epoch = 1; this.stamp = 0; }
  add(c) {
    c.solid = c.solid !== false; c.shade = c.shade !== false; c.walkable = c.walkable !== false; c._e = 0;
    if (c.kind === 'obb') {
      c.cos = Math.cos(c.yaw || 0); c.sin = Math.sin(c.yaw || 0);
      const ex = Math.abs(c.hx * c.cos) + Math.abs(c.hz * c.sin), ez = Math.abs(c.hx * c.sin) + Math.abs(c.hz * c.cos);
      c.minx = c.cx - ex; c.maxx = c.cx + ex; c.minz = c.cz - ez; c.maxz = c.cz + ez; c.miny = c.cy - c.hy; c.maxy = c.cy + c.hy;
    } else if (c.kind === 'cyl') {
      const R = Math.max(c.r, c.r1 ?? c.r); c.minx = c.x - R; c.maxx = c.x + R; c.minz = c.z - R; c.maxz = c.z + R; c.miny = c.y0; c.maxy = c.y1;
    } else if (c.kind === 'sphere') {
      c.minx = c.x - c.r; c.maxx = c.x + c.r; c.minz = c.z - c.r; c.maxz = c.z + c.r; c.miny = c.y - c.r; c.maxy = c.y + c.r;
    } else if (c.kind === 'sdf') {
      [c.minx, c.miny, c.minz] = c.min; [c.maxx, c.maxy, c.maxz] = c.max; c.walkable = false;
    } else throw new Error('collider kind');
    const i0 = Math.floor(c.minx / CELL), i1 = Math.floor(c.maxx / CELL), j0 = Math.floor(c.minz / CELL), j1 = Math.floor(c.maxz / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(c); }
    this.all.add(c); return c;
  }
  remove(c) {
    const i0 = Math.floor(c.minx / CELL), i1 = Math.floor(c.maxx / CELL), j0 = Math.floor(c.minz / CELL), j1 = Math.floor(c.maxz / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = this.grid.get(key(i, j)); if (a) { const x = a.indexOf(c); if (x >= 0) a.splice(x, 1); } }
    this.all.delete(c);
  }
  /** Visit each collider whose AABB (xz) overlaps the circle once. */
  each(x, z, r, cb) {
    const e = ++this.epoch, i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.grid.get(key(i, j)); if (!a) continue;
      for (let n = 0; n < a.length; n++) { const c = a[n]; if (c._e === e) continue; c._e = e; if (x + r < c.minx || x - r > c.maxx || z + r < c.minz || z - r > c.maxz) continue; cb(c); }
    }
  }
}

/* ---------------- capsule resolve ---------------- */
const _g = [0, 0, 0];
function sdfGrad(fn, x, y, z, out) { const e = 0.12; out[0] = fn(x + e, y, z) - fn(x - e, y, z); out[1] = fn(x, y + e, z) - fn(x, y - e, z); out[2] = fn(x, y, z + e) - fn(x, y, z - e); const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return out; }
export const support = { y: -Infinity, pushed: false };

function pushCyl(pos, cx, cz, rr) { const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz; if (d2 >= rr * rr) return false; const d = Math.sqrt(d2); if (d < 1e-5) { pos.x += rr; return true; } const p = (rr - d) / d; pos.x += dx * p; pos.z += dz * p; return true; }

/** Push the capsule (feet at pos) out of authored colliders, trees and big rocks. Mutates pos.x/z. Returns the shared `support` ({y, pushed}). */
export function resolveCapsule(set, pos, r = 0.35, h = 1.75, stepH = 0.45) {
  support.y = -Infinity; support.pushed = false;
  set.each(pos.x, pos.z, r + 1, (c) => {
    if (!c.solid) return;
    if (c.kind === 'obb') {
      const dx = pos.x - c.cx, dz = pos.z - c.cz, lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
      const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz), ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
      if (d2 >= r * r) return;
      if (pos.y >= c.maxy - 0.06) { if (c.walkable && c.maxy > support.y) support.y = c.maxy; return; }
      if (pos.y + h <= c.miny) return;
      if (c.walkable && c.maxy - pos.y <= stepH) { if (c.maxy > support.y) support.y = c.maxy; return; }
      let px, pz;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), p = r - d; px = ex / d * p; pz = ez / d * p; }
      else { const a = c.hx - Math.abs(lx), b = c.hz - Math.abs(lz); if (a < b) { px = (lx >= 0 ? 1 : -1) * (a + r); pz = 0; } else { px = 0; pz = (lz >= 0 ? 1 : -1) * (b + r); } }
      pos.x += px * c.cos + pz * c.sin; pos.z += -px * c.sin + pz * c.cos; support.pushed = true;
    } else if (c.kind === 'cyl') {
      const t = clamp((pos.y + h * 0.5 - c.y0) / Math.max(0.01, c.y1 - c.y0), 0, 1), cr = c.r + ((c.r1 ?? c.r) - c.r) * t;
      const dx = pos.x - c.x, dz = pos.z - c.z; if (dx * dx + dz * dz >= (cr + r) * (cr + r)) return;
      if (pos.y >= c.y1 - 0.06) { if (c.walkable && c.y1 > support.y) support.y = c.y1; return; }
      if (pos.y + h <= c.y0) return;
      if (c.walkable && c.y1 - pos.y <= stepH) { if (c.y1 > support.y) support.y = c.y1; return; }
      if (pushCyl(pos, c.x, c.z, cr + r)) support.pushed = true;
    } else if (c.kind === 'sphere') {
      const dx = pos.x - c.x, dz = pos.z - c.z, dy = clamp(pos.y + h * 0.5, c.y - c.r, c.y + c.r) - c.y; const rr = Math.sqrt(Math.max(0, c.r * c.r - dy * dy)) + r;
      if (pos.y + h <= c.y - c.r || pos.y >= c.y + c.r) return; if (pushCyl(pos, c.x, c.z, rr)) support.pushed = true;
    } else if (c.kind === 'sdf') {
      for (let k = 0; k < 3; k++) {
        const y = pos.y + (k === 0 ? 0.55 : k === 1 ? h * 0.5 : h - 0.35), d = c.fn(pos.x, y, pos.z) - r;
        if (d < 0) { sdfGrad(c.fn, pos.x, y, pos.z, _g); const hz = Math.hypot(_g[0], _g[2]); if (hz > 0.2) { pos.x += _g[0] / hz * -d * Math.min(1, 1 / hz); pos.z += _g[2] / hz * -d * Math.min(1, 1 / hz); support.pushed = true; } }
      }
    }
  });
  forEachTree(pos.x, pos.z, r + 1.2, (t) => { if (pushCyl(pos, t.x, t.z, 0.2 * t.scale + r)) support.pushed = true; });
  forEachBigRock(pos.x, pos.z, r + 7, (x, z, rad, hgt, type) => {
    if (type === 1) return; // slabs sit on steep chalk: block via a cylinder of their footprint
    if (pushCyl(pos, x, z, rad * 0.8 + r)) support.pushed = true;
  });
  return support;
}

/* ---------------- sun occlusion ---------------- */
function segPointDist2D(ax, az, bx, bz, px, pz) { const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz; const t = l2 > 1e-9 ? clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1) : 0; const dx = px - (ax + vx * t), dz = pz - (az + vz * t); return Math.sqrt(dx * dx + dz * dz); }

function occObb(c, ox, oy, oz, dx, dy, dz, maxT, soft) {
  const lx = (ox - c.cx) * c.cos - (oz - c.cz) * c.sin, lz = (ox - c.cx) * c.sin + (oz - c.cz) * c.cos, ly = oy - c.cy;
  const ldx = dx * c.cos - dz * c.sin, ldz = dx * c.sin + dz * c.cos;
  const test = (g) => {
    let t0 = 0, t1 = maxT; const o = [lx, ly, lz], d = [ldx, dy, ldz], hh = [c.hx + g, c.hy + g, c.hz + g];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i]) > hh[i]) return false; continue; }
      let a = (-hh[i] - o[i]) / d[i], b = (hh[i] - o[i]) / d[i]; if (a > b) { const q = a; a = b; b = q; }
      if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return false;
    }
    return true;
  };
  if (test(-soft)) return 1; return test(soft) ? 0.5 : 0;
}
function occCyl(c, ox, oy, oz, dx, dy, dz, maxT, soft) {
  if (dy < 1e-4) return 0;
  const tA = Math.max(0, (c.y0 - oy) / dy), tB = Math.min(maxT, (c.y1 - oy) / dy); if (tB <= tA) return 0;
  const ax = ox + dx * tA, az = oz + dz * tA, bx = ox + dx * tB, bz = oz + dz * tB;
  const d = segPointDist2D(ax, az, bx, bz, c.x, c.z), rm = (c.r + (c.r1 ?? c.r)) * 0.5; // mid-radius: taper is mild on monoliths
  return 1 - sm(rm - soft, rm + soft, d);
}
function occSdf(c, ox, oy, oz, dx, dy, dz, maxT) {
  // sphere-trace the exact solid; IQ soft-shadow term for the penumbra
  let t = 0.15, res = 1; const lim = Math.min(maxT, 140);
  while (t < lim) {
    const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
    if (x < c.minx - 2 && dx <= 0 || x > c.maxx + 2 && dx >= 0 || z < c.minz - 2 && dz <= 0 || z > c.maxz + 2 && dz >= 0 || y > c.maxy + 2) break;
    const d = c.fn(x, y, z); if (d < 0.03) return 1; res = Math.min(res, 5 * d / t); t += Math.max(0.12, d * 0.9);
  }
  return 1 - clamp(res, 0, 1);
}
/**
 * Fraction (0..1) of the sun blocked by authored colliders along a ray from the point toward the sun (unit dir).
 * maxT limits the search (m). Soft penumbrae.
 */
export function sunOcclusion(set, ox, oy, oz, dx, dy, dz, maxT = 220) {
  if (dy <= 0.02) return 1;
  let occ = 0; const e = ++set.epoch; const step = CELL * 0.75;
  const tEnd = Math.min(maxT, (40 - oy) / dy + 4); // nothing above 40 m except ridge terrain (handled by heightfield march)
  for (let t = 0; t <= tEnd + step; t += step) {
    const px = ox + dx * Math.min(t, tEnd), pz = oz + dz * Math.min(t, tEnd);
    const i0 = Math.floor((px - 2) / CELL), i1 = Math.floor((px + 2) / CELL), j0 = Math.floor((pz - 2) / CELL), j1 = Math.floor((pz + 2) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = set.grid.get(key(i, j)); if (!a) continue;
      for (let n = 0; n < a.length; n++) {
        const c = a[n]; if (c._e === e || !c.shade) continue; c._e = e;
        if (c.maxy < oy - 0.5) continue; const soft = 0.3 + 0.012 * t;
        const v = c.kind === 'obb' ? occObb(c, ox, oy, oz, dx, dy, dz, tEnd, soft) : c.kind === 'cyl' ? occCyl(c, ox, oy, oz, dx, dy, dz, tEnd, soft)
          : c.kind === 'sdf' ? occSdf(c, ox, oy, oz, dx, dy, dz, tEnd) : 0;
        if (v > occ) { occ = v; if (occ >= 1) return 1; }
      }
    }
  }
  return occ;
}

/* ---------------- generic ray cast (colliders only) ---------------- */
export const rayHit = { t: 0, nx: 0, ny: 1, nz: 0, collider: null };
export function rayCast(set, ox, oy, oz, dx, dy, dz, maxT = 100) {
  let best = Infinity; const e = ++set.epoch;
  const n = Math.ceil(maxT / (CELL * 0.75));
  for (let s = 0; s <= n; s++) {
    const t = Math.min(maxT, s * CELL * 0.75), px = ox + dx * t, pz = oz + dz * t;
    const i0 = Math.floor((px - 2) / CELL), i1 = Math.floor((px + 2) / CELL), j0 = Math.floor((pz - 2) / CELL), j1 = Math.floor((pz + 2) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = set.grid.get(key(i, j)); if (!a) continue;
      for (let k = 0; k < a.length; k++) {
        const c = a[k]; if (c._e === e || c.noRay) continue; c._e = e;
        const th = hitOne(c, ox, oy, oz, dx, dy, dz, Math.min(maxT, best)); if (th >= 0 && th < best) { best = th; rayHit.collider = c; }
      }
    }
  }
  if (best === Infinity) return -1; rayHit.t = best; return best;
}
function hitOne(c, ox, oy, oz, dx, dy, dz, maxT) {
  if (c.kind === 'obb') {
    const lx = (ox - c.cx) * c.cos - (oz - c.cz) * c.sin, lz = (ox - c.cx) * c.sin + (oz - c.cz) * c.cos, ly = oy - c.cy, ldx = dx * c.cos - dz * c.sin, ldz = dx * c.sin + dz * c.cos;
    let t0 = 0, t1 = maxT, ax = -1, sgn = 1; const o = [lx, ly, lz], d = [ldx, dy, ldz], hh = [c.hx, c.hy, c.hz];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i]) > hh[i]) return -1; continue; }
      let a = (-hh[i] - o[i]) / d[i], b = (hh[i] - o[i]) / d[i]; if (a > b) { const q = a; a = b; b = q; }
      if (a > t0) { t0 = a; ax = i; sgn = d[i] > 0 ? -1 : 1; } if (b < t1) t1 = b; if (t0 > t1) return -1;
    }
    if (ax >= 0) { const l = [0, 0, 0]; l[ax] = sgn; rayHit.nx = l[0] * c.cos + l[2] * c.sin; rayHit.ny = l[1]; rayHit.nz = -l[0] * c.sin + l[2] * c.cos; }
    return t0;
  }
  if (c.kind === 'cyl') {
    const r = (c.r + (c.r1 ?? c.r)) * 0.5, a = dx * dx + dz * dz; if (a < 1e-9) return -1;
    const lx = ox - c.x, lz = oz - c.z, b = lx * dx + lz * dz, cc = lx * lx + lz * lz - r * r, disc = b * b - a * cc; if (disc < 0) return -1;
    const t = (-b - Math.sqrt(disc)) / a; if (t < 0 || t > maxT) return -1; const y = oy + dy * t; if (y < c.y0 || y > c.y1) return -1;
    const px = lx + dx * t, pz = lz + dz * t, l = Math.hypot(px, pz) || 1; rayHit.nx = px / l; rayHit.ny = 0; rayHit.nz = pz / l; return t;
  }
  if (c.kind === 'sdf') {
    let t = 0.1; while (t < maxT) { const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t; if (x < c.minx - 3 && dx <= 0 || x > c.maxx + 3 && dx >= 0 || z < c.minz - 3 && dz <= 0 || z > c.maxz + 3 && dz >= 0) return -1; const d = c.fn(x, y, z); if (d < 0.04) { sdfGrad(c.fn, x, y, z, _g); rayHit.nx = _g[0]; rayHit.ny = _g[1]; rayHit.nz = _g[2]; return t; } t += Math.max(0.1, d * 0.9); }
    return -1;
  }
  return -1;
}
