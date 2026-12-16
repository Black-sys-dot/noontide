import * as THREE from 'three';
import { rng } from './noise.js';

/** Procedural geometry builders (pure THREE, node-testable). Units are metres. */
export class MB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.part = []; this.idx = []; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, u, v, part) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v); this.part.push(part); return this.count - 1; }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  /** Tapered tube along a polyline. radii[i] per point. */
  tube(pts, radii, radial, part, capTop = false) {
    const rings = [], up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i + 1)]; t.subVectors(p1, p0).normalize();
      a.crossVectors(Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up, t).normalize(); b.crossVectors(t, a).normalize();
      const ring = [];
      for (let k = 0; k <= radial; k++) {
        const th = (k / radial) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        const nx = a.x * c + b.x * s, ny = a.y * c + b.y * s, nz = a.z * c + b.z * s;
        ring.push(this.vert(pts[i].x + nx * radii[i], pts[i].y + ny * radii[i], pts[i].z + nz * radii[i], nx, ny, nz, k / radial, i / (pts.length - 1), part));
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < radial; k++) this.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]);
    if (capTop) { const c = this.vert(pts[pts.length - 1].x, pts[pts.length - 1].y, pts[pts.length - 1].z, 0, 1, 0, 0.5, 1, part), r = rings[rings.length - 1]; for (let k = 0; k < radial; k++) this.tri(r[k], c, r[k + 1]); }
  }
  /** Quad card: base centre `o`, horizontal axis `r` (unit), up axis `u` (unit), size w x h. uv.y 0 at base. */
  card(o, r, u, w, h, nrm, part) {
    const p = (sx, sy) => new THREE.Vector3().copy(o).addScaledVector(r, sx * w * 0.5).addScaledVector(u, sy * h);
    const v = [[-1, 0, 0, 0], [1, 0, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].map(([sx, sy, tu, tv]) => { const q = p(sx, sy); return this.vert(q.x, q.y, q.z, nrm.x, nrm.y, nrm.z, tu, tv, part); });
    this.quad(v[0], v[1], v[2], v[3]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
}

/** Crossed-card tuft for wheat / grass / flowers: 2 cards x 2x3 vertices = 8 triangles. Card width 1, height 1. */
export function tuftGeometry() {
  const m = new MB();
  for (let c = 0; c < 2; c++) {
    const ids = [];
    for (let row = 0; row < 3; row++) for (let col = 0; col < 2; col++) {
      const x = col - 0.5, y = row / 2;
      ids.push(c === 0 ? m.vert(x, y, 0, 0, 0, 1, col, y, 0) : m.vert(0, y, x, 1, 0, 0, col, y, 0));
    }
    for (let row = 0; row < 2; row++) { const a = row * 2; m.quad(ids[a], ids[a + 1], ids[a + 3], ids[a + 2]); }
  }
  const g = m.build(); g.deleteAttribute('aPart'); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.2); return g;
}

/**
 * Whitebirch. part: 0 trunk, 1 twig, 2 leaf card. lod 0 = ~400 tris, lod 1 = ~90 tris. Height ~12 m, origin at the foot.
 */
export function birchGeometry(lod = 0, seed = 7) {
  const r = rng(seed * 977 + 13), m = new MB(), H = 12;
  const rows = lod === 0 ? 14 : 5, radial = lod === 0 ? 8 : 5, pts = [], radii = [];
  const off = (y) => new THREE.Vector3(Math.sin(y * 0.62 + seed) * 0.16 * Math.min(1, y / 3) + Math.sin(y * 0.23) * 0.08 * y * 0.1, y, Math.cos(y * 0.5 + seed * 1.7) * 0.14 * Math.min(1, y / 3));
  for (let i = 0; i <= rows; i++) { const y = (i / rows) * H; pts.push(off(y)); radii.push(0.17 * (1 - 0.7 * (y / H)) + 0.12 * Math.exp(-y * 1.6)); }
  m.tube(pts, radii, radial, 0, true);
  const cluster = (o, dir, n, size) => {
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, tilt = 0.35 + r() * 0.9;
      const up = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)).addScaledVector(dir, 0.55).normalize();
      const rt = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize(); if (!isFinite(rt.x) || rt.lengthSq() < 0.5) rt.set(1, 0, 0);
      const nrm = new THREE.Vector3().crossVectors(rt, up).normalize(); nrm.y = Math.abs(nrm.y) * 0.5 + 0.5; nrm.normalize();
      m.card(o, rt, up, size * (0.8 + 0.4 * r()), size * (0.9 + 0.5 * r()), nrm, 2);
    }
  };
  const nb = lod === 0 ? 9 : 6;
  for (let b = 0; b < nb; b++) {
    const yb = 3.6 + (b / nb) * 6.8 + r() * 0.5, az = b * 2.399 + r() * 0.5, len = (2.8 - (yb / H) * 1.4) * (0.8 + 0.4 * r());
    const o = off(yb), dir = new THREE.Vector3(Math.cos(az) * 0.82, 0.58, Math.sin(az) * 0.82).normalize();
    const mid = o.clone().addScaledVector(dir, len * 0.5), tip = mid.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, -0.25 * len * 0.3, 0));
    if (lod === 0) m.tube([o, mid, tip], [0.045, 0.03, 0.012], 3, 1);
    cluster(tip, dir, lod === 0 ? 3 : 2, lod === 0 ? 1.15 : 1.9);
    if (lod === 0) cluster(mid, dir, 2, 1.0);
  }
  cluster(pts[pts.length - 1].clone().add(new THREE.Vector3(0, -0.3, 0)), new THREE.Vector3(0, 1, 0), lod === 0 ? 5 : 3, lod === 0 ? 1.3 : 2.1);
  const g = m.build(); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6.5, 0), 8); return g;
}

/** Unit quad billboard, base centred at origin: x in [-0.5,0.5], y in [0,1]. */
export function billboardGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1); return g;
}

/** Boulder base: icosphere (shape comes from the vertex shader). */
export function rockGeometry() { const g = new THREE.IcosahedronGeometry(1, 2); g.deleteAttribute('uv'); return g; }
/** Cliff slab base: subdivided unit box with y in [0,1] (shaped + scaled in the shader). */
export function slabGeometry() { const g = new THREE.BoxGeometry(1, 1, 1, 3, 10, 2); g.translate(0, 0.5, 0); g.deleteAttribute('uv'); return g; }
/** Fallen log base: cylinder along X, x in [-0.5,0.5], radius 0.5, capped. */
export function logGeometry() {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 6, false); g.rotateZ(Math.PI / 2); g.deleteAttribute('uv'); return g;
}

/** Small helper: merge indexed/non-indexed geometries sharing position+normal(+uv) into one non-indexed geometry. */
export function mergeSimple(geos) {
  let n = 0; const list = geos.map((g) => (g.index ? g.toNonIndexed() : g)); for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3); let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3); else col.fill(1, o * 3, (o + c) * 3);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.computeBoundingSphere(); return out;
}
