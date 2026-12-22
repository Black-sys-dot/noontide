/** Static cover: one small BVH per prop (world-space triangles). Used to stop bullets and to cast gameplay shade that matches the visible shadows. */
import * as THREE from 'three';
import { sunDirection } from '../core/sun.js';

const LEAF = 8;
/** tris: Float32Array, 9 per triangle. */
export function buildBVH(tris) {
  const n = tris.length / 9, idx = new Uint32Array(n), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { idx[i] = i; for (let a = 0; a < 3; a++) cen[i * 3 + a] = (tris[i * 9 + a] + tris[i * 9 + 3 + a] + tris[i * 9 + 6 + a]) / 3; }
  function node(s, e) {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) { const o = idx[i] * 9; for (let v = 0; v < 9; v++) { const a = v % 3, p = tris[o + v]; if (p < b[a]) b[a] = p; if (p > b[a + 3]) b[a + 3] = p; } }
    if (e - s <= LEAF) return { b, s, e };
    const ex = b[3] - b[0], ey = b[4] - b[1], ez = b[5] - b[2], ax = ex > ey && ex > ez ? 0 : ey > ez ? 1 : 2, mid = (b[ax] + b[ax + 3]) / 2;
    let m = s; for (let i = s; i < e; i++) if (cen[idx[i] * 3 + ax] < mid) { const t = idx[i]; idx[i] = idx[m]; idx[m] = t; m++; }
    if (m === s || m === e) m = (s + e) >> 1;
    return { b, l: node(s, m), r: node(m, e) };
  }
  return { root: node(0, n), idx, tris, n };
}
function boxT(b, o, inv, far) {
  let t0 = 0, t1 = far;
  for (let a = 0; a < 3; a++) { let x = (b[a] - o[a]) * inv[a], y = (b[a + 3] - o[a]) * inv[a]; if (x > y) { const t = x; x = y; y = t; } if (x > t0) t0 = x; if (y < t1) t1 = y; if (t0 > t1) return false; }
  return true;
}
/** Nearest hit of ray (o, d: arrays of 3) closer than `far`; accept(x,y,z) may reject a point. Returns {t, tri} or null. */
export function rayBVH(bvh, o, d, far, accept) {
  const inv = [1 / (d[0] || 1e-12), 1 / (d[1] || 1e-12), 1 / (d[2] || 1e-12)], T = bvh.tris, stack = [bvh.root]; let best = far, tri = -1;
  while (stack.length) {
    const nd = stack.pop(); if (!boxT(nd.b, o, inv, best)) continue;
    if (nd.l) { stack.push(nd.l, nd.r); continue; }
    for (let i = nd.s; i < nd.e; i++) {
      const k = bvh.idx[i] * 9, ax = T[k], ay = T[k + 1], az = T[k + 2], e1x = T[k + 3] - ax, e1y = T[k + 4] - ay, e1z = T[k + 5] - az, e2x = T[k + 6] - ax, e2y = T[k + 7] - ay, e2z = T[k + 8] - az;
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-10) continue;
      const f = 1 / det, sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = f * (sx * px + sy * py + sz * pz); if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (d[0] * qx + d[1] * qy + d[2] * qz); if (v < 0 || u + v > 1) continue;
      const t = f * (e2x * qx + e2y * qy + e2z * qz); if (t > 0.02 && t < best && (!accept || accept(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t))) { best = t; tri = bvh.idx[i]; }
    }
  }
  return tri < 0 ? null : { t: best, tri };
}

const SKIP = new Set(['book', 'mask']);
const matOf = (id) => (/skull|ribcage/.test(id) ? 'bone' : /birch|log/.test(id) ? 'wood' : /tent/.test(id) ? 'cloth' : /camera|theodolite/.test(id) ? 'metal' : 'stone');
/** Ray (origin o, unit d) against an upright capped cylinder. Returns {t, nx, ny, nz} or null. */
export function rayCylinder(o, d, x, z, y0, y1, r, far) {
  const ox = o[0] - x, oz = o[2] - z, a = d[0] * d[0] + d[2] * d[2]; let best = null;
  if (a > 1e-9) { const b = ox * d[0] + oz * d[2], disc = b * b - a * (ox * ox + oz * oz - r * r); if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / a, y = o[1] + d[1] * t; if (t > 0.02 && t < far && y >= y0 && y <= y1) best = { t, nx: (ox + d[0] * t) / r, ny: 0, nz: (oz + d[2] * t) / r }; }
  if (d[1] < 0) { const t = (y1 - o[1]) / d[1]; if (t > 0.02 && t < (best ? best.t : far) && Math.hypot(ox + d[0] * t, oz + d[2] * t) <= r) best = { t, nx: 0, ny: 1, nz: 0 }; }
  return best;
}
/** Ray (origin o, unit d) against a sphere, hit distance or null. */
export function raySphere(o, d, x, y, z, r, far) {
  const ox = o[0] - x, oy = o[1] - y, oz = o[2] - z, b = ox * d[0] + oy * d[1] + oz * d[2], c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return 0.02; const disc = b * b - c; if (disc < 0) return null; const t = -b - Math.sqrt(disc); return t > 0.02 && t < far ? t : null;
}
/**
 * placed: demo.js Map name -> {id, root, x, z}. occluders (optional): [{x, z, y, r, h, kind: 'tree'|'rock', crownR?, crownY?}] for scattered
 * scenery without a mesh BVH; y is the base and crownY the crown centre, both in world space. Trunks and rocks stop bullets and shade; crowns only shade.
 */
export function createCover(placed, heightAt, occluders) {
  const items = [], v = new THREE.Vector3();
  for (const [name, info] of placed || []) {
    if (SKIP.has(name) || !info?.root) continue;
    info.root.updateMatrixWorld(true); const out = [];
    info.root.traverse((m) => {
      if (!m.isMesh || !m.geometry?.attributes?.position) return;
      const p = m.geometry.attributes.position, ix = m.geometry.index, c = ix ? ix.count : p.count;
      for (let i = 0; i < c; i++) { v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); out.push(v.x, v.y, v.z); }
    });
    if (out.length < 9) continue;
    const bvh = buildBVH(new Float32Array(out)), mat = matOf(info.id);
    items.push({ name, mat, bvh, x: info.x, z: info.z });
  }
  const solids = (occluders || []).filter((s) => s && s.r > 0 && s.h > 0).map((s) => { const y = Number.isFinite(s.y) ? s.y : heightAt(s.x, s.z), tree = s.kind === 'tree';
    return { x: s.x, z: s.z, y, top: y + s.h, r: s.r, tree, crownR: tree ? s.crownR || 0 : 0, crownY: Number.isFinite(s.crownY) ? s.crownY : y + s.h - (s.crownR || 0) }; });
  const O = [0, 0, 0], D = [0, 0, 0], _s = new THREE.Vector3();
  function raycast(origin, dir, far, shade = false) {
    O[0] = origin.x; O[1] = origin.y; O[2] = origin.z; D[0] = dir.x; D[1] = dir.y; D[2] = dir.z; let best = null, bt = far;
    for (const it of items) {
      // birches: bullets only stop at the trunk (the canopy is mostly air); shade uses the whole tree, as the drawn shadow does
      const accept = !shade && it.mat === 'wood' ? (x, y, z) => Math.hypot(x - it.x, z - it.z) < 0.55 : null;
      const h = rayBVH(it.bvh, O, D, bt, accept); if (h) { bt = h.t; best = { it, tri: h.tri }; }
    }
    let solid = null;
    if (solids.length) { const l = Math.hypot(D[0], D[1], D[2]) || 1, U = [D[0] / l, D[1] / l, D[2] / l];
      for (const s of solids) {
        const reach = bt * l + s.r + s.crownR; if (Math.abs(s.x - O[0]) > reach || Math.abs(s.z - O[2]) > reach) continue;
        const h = rayCylinder(O, U, s.x, s.z, s.y - 0.5, s.top, s.r, bt * l); if (h) { bt = h.t / l; solid = { s, n: h }; best = null; }
        if (shade && s.crownR) { const t = raySphere(O, U, s.x, s.crownY, s.z, s.crownR, bt * l); if (t != null) { bt = t / l; solid = { s, n: { nx: -U[0], ny: -U[1], nz: -U[2] } }; best = null; } }
      } }
    if (solid) return { t: bt, point: new THREE.Vector3().copy(origin).addScaledVector(dir, bt), normal: new THREE.Vector3(solid.n.nx, solid.n.ny, solid.n.nz), name: solid.s.tree ? 'hillTree' : 'hillRock', mat: solid.s.tree ? 'wood' : 'stone' };
    if (!best) return null;
    const T = best.it.bvh.tris, k = best.tri * 9, a = new THREE.Vector3(T[k], T[k + 1], T[k + 2]), n = new THREE.Vector3(T[k + 3], T[k + 4], T[k + 5]).sub(a).cross(new THREE.Vector3(T[k + 6], T[k + 7], T[k + 8]).sub(a)).normalize();
    if (n.dot(dir) > 0) n.negate();
    return { t: bt, point: new THREE.Vector3().copy(origin).addScaledVector(dir, bt), normal: n, name: best.it.name, mat: best.it.mat };
  }
  /** True if a standing player at (x,z) has a prop between chest and sun at `hour`. */
  function shaded(x, z, hour, h = 1.3) {
    sunDirection(hour, _s); if (_s.y <= 0.05) return true;
    return !!raycast({ x, y: heightAt(x, z) + h, z }, _s, 60, true);
  }
  return { items, solids, raycast, shaded, get tris() { return items.reduce((a, b) => a + b.bvh.n, 0); } };
}
