/** The long chain of the whip: fixed length, every link a fixed step from the one before, its direction taken from the whip's own swing a
 *  moment earlier the farther down the chain it is. A pure function of the clip time and the hand, so it is the same at every frame rate.
 *  Drawn like the short chain (dark links, a thin light core, the cross with its long pin at the end). points[i] are in world space. */
import * as THREE from 'three';
import { dress } from './foolToon.js';
import { whipDir, CHAIN_LEN } from './jesterClips.js';
const N = 32, LAG = 0.15, KEEP = 0.55;      // KEEP: how close to his middle the chain may come

const RING_END = [0, 1, 1, 0, 1, 0], RING_SIDE = [0, 0, 1, 0, 1, 1];
export function createWhip(root) {
  const group = new THREE.Group(); group.name = 'whip'; group.visible = false; root.add(group);
  const link = new THREE.TorusGeometry(0.062, 0.027, 5, 8).scale(1.5, 1, 1).toNonIndexed();
  const box = (w, h, d, y) => new THREE.BoxGeometry(w, h, d).translate(0, y, 0).toNonIndexed();
  const parts = [box(0.085, 0.78, 0.06, -0.39), box(0.48, 0.085, 0.06, -0.24)];   // the cross, pin downwards along the chain
  const mk = (name, count) => {
    const g = new THREE.BufferGeometry();
    for (const [a, s] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(a, new THREE.BufferAttribute(new Float32Array(count * s), s));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name })); m.name = 'whip_' + name; group.add(m); return m;
  };
  const nl = link.attributes.position.count, nc = parts.reduce((s, p) => s + p.attributes.position.count, 0);
  const links = mk('chain', nl * N + nc), core = mk('core', (N - 1) * 24);
  dress(group, {}, [0, 3]);
  for (const o of group.children) { o.frustumCulled = false; for (const c of o.children) c.frustumCulled = false; if (!o.geometry.attributes.hullN) o.geometry.setAttribute('hullN', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3), 3)); }
  const points = Array.from({ length: N + 1 }, () => new THREE.Vector3()), local = Array.from({ length: N + 1 }, () => new THREE.Vector3());
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const put = (mesh, at, src, quat, off) => {
    const P = mesh.geometry.attributes.position, Nn = mesh.geometry.attributes.normal, p = src.attributes.position, n = src.attributes.normal;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyQuaternion(quat).add(off); P.setXYZ(at + i, v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyQuaternion(quat); Nn.setXYZ(at + i, v.x, v.y, v.z); }
    return at + p.count;
  };
  const ring = [0, 1, 2, 3].map(() => new THREE.Vector3());
  return {
    group, points, length: CHAIN_LEN,
    tip: points[N],
    hide() { group.visible = false; },
    /** hand: world position of the fist; t: clip time; out: 0..1 how much of the chain is drawn out */
    update(hand, t, out) {
      group.visible = true; root.updateWorldMatrix(true, false);
      const seg = (CHAIN_LEN * Math.max(0.12, out)) / N, floor = 0.04;
      local[0].copy(hand); root.worldToLocal(local[0]);
      for (let i = 0; i < N; i++) {
        const k = (i + 0.5) / N, { az, el } = whipDir(t - LAG * k * out);
        const droop = el - 0.22 * k * k;                                   // its own weight bends the far end down
        d.set(Math.cos(droop) * Math.sin(az), Math.sin(droop), Math.cos(droop) * Math.cos(az));
        const p = local[i], y = p.y + d.y * seg, soft = y - floor > 0.24 ? y : floor + 0.03 * Math.log1p(Math.exp((y - floor) / 0.03));
        const dy = Math.max(-seg, Math.min(seg, soft - p.y)), h = Math.hypot(d.x, d.z), flat = Math.sqrt(Math.max(0, seg * seg - dy * dy));
        const q1 = local[i + 1].set(p.x + (h > 1e-6 ? d.x / h : Math.sin(az)) * flat, p.y + dy, p.z + (h > 1e-6 ? d.z / h : Math.cos(az)) * flat);
        // his body and head are in the way: a link that would enter them is carried round the outside, keeping its length
        const rad = Math.hypot(q1.x, q1.z), tall = 1 - Math.max(0, Math.min(1, (q1.y - 3.2) / 0.25));
        if (tall > 0 && rad < KEEP + 0.25) {
          const want = rad + tall * 0.05 * Math.log1p(Math.exp((KEEP - rad) / 0.05)), k2 = want / Math.max(rad, 0.05);
          q1.x *= k2; q1.z *= k2;
          a.subVectors(q1, p).setLength(seg); q1.copy(p).add(a);
        }
      }
      for (let i = 0; i <= N; i++) root.localToWorld(points[i].copy(local[i]));
      let at = 0;
      for (let i = 0; i < N; i++) {
        d.subVectors(local[i + 1], local[i]).normalize(); q.setFromUnitVectors(X, d).multiply(r.setFromAxisAngle(X, i % 2 ? Math.PI / 2 : 0));
        at = put(links, at, link, q, a.addVectors(local[i], local[i + 1]).multiplyScalar(0.5));
      }
      d.subVectors(local[N], local[N - 1]).normalize(); q.setFromUnitVectors(Y, d.negate());      // the cross hangs on the end, long pin outwards
      for (const p of parts) at = put(links, at, p, q, local[N]);
      // the core: a thin square tube along the joints
      const P = core.geometry.attributes.position, Nn = core.geometry.attributes.normal; let j = 0;
      for (let i = 0; i < N - 1; i++) {
        d.subVectors(local[i + 1], local[i]).normalize(); a.crossVectors(d, Math.abs(d.y) > 0.9 ? X : Y).normalize(); b.crossVectors(d, a);
        ring[0].copy(a); ring[1].copy(b); ring[2].copy(a).negate(); ring[3].copy(b).negate();
        for (let s = 0; s < 4; s++) {
          const n0 = ring[s], n1 = ring[(s + 1) % 4];
          for (let k = 0; k < 6; k++) { const pt = i + RING_END[k], n = RING_SIDE[k] ? n1 : n0; v.copy(local[pt]).addScaledVector(n, 0.024); P.setXYZ(j, v.x, v.y, v.z); Nn.setXYZ(j, n.x, n.y, n.z); j++; }
        }
      }
      for (const m of [links, core]) { m.geometry.attributes.position.needsUpdate = true; m.geometry.attributes.normal.needsUpdate = true; const h = m.geometry.attributes.hullN; if (h) { h.array.set(m.geometry.attributes.normal.array); h.needsUpdate = true; } }
    },
  };
}
