/**
 * Showcase set dressing: deliberate compositions instead of scattered props.
 *   1. The Gnomon  - the monolith on a low rise, a trail of cairns (alternating sides) leading to it from the start
 *   2. Surveyors' camp - nestled in a hollow east of the monolith; tent, fire ring, one flat seat, the field book on a stone by the door
 *   3. The Giant's remains - the skull half-buried on a slope, ribs trailing diagonally behind it along the ground like a fallen colossus, boulders/rubble rings
 *   4. The King in Yellow - on a western rocky ridge crest with a cairn and broken monolith/stones, backlit by the setting sun
 * Pure data + a rubble helper (instanced pebble/stone rings around every landmark base). Heights always come from ground.height (smoothed heightfield + sculpt + micro-relief).
 */
import * as THREE from 'three';
import { patchStandard } from '../world/shaderlib.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rockGeo, STONE_DAWN } from './grass.js';
import { makeStoneScatter, rubbleShapes, rubbleMaterial } from './stones.js'; // STONES

const TAU = Math.PI * 2;
export const faceYaw = (x, z, tx, tz) => Math.atan2(tx - x, tz - z); // yaw that turns a +Z-front object toward (tx,tz)

export const MONO = { x: 410, z: -460 };
export const START = { x: 396, z: -396 };
export const CAMP = { x: 444, z: -448 };
export const SKULL = { x: 443, z: -632 };
export const RIBS = { x: 467, z: -644 };
export const RIBS2 = { x: 487, z: -655 };
export const KING = { x: 394, z: -590 };

/** Catmull-Rom through points, resampled to ~step metres, returns a polyline [[x,z]...] */
export function smoothPath(pts, step = 6) {
  const out = [], P = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2], n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(pts[pts.length - 1].slice()); return out;
}

export function buildLayout() {
  const tentYaw = faceYaw(CAMP.x, CAMP.z, START.x, START.z) + 0.25;
  const campAt = (a, b) => ({ x: CAMP.x + Math.sin(tentYaw) * b + Math.cos(tentYaw) * a, z: CAMP.z + Math.cos(tentYaw) * b - Math.sin(tentYaw) * a });
  const fire = campAt(0.35, 5.55); // the spot the quest always lit the fire on

  const sculpt = [
    { x: MONO.x, z: MONO.z, r: 34, h: 2.3 },                  // the Gnomon's rise
    { x: MONO.x - 9, z: MONO.z + 10, r: 16, h: 0.7 },
    { x: CAMP.x, z: CAMP.z, r: 14, h: -1.15 },                // camp hollow
    { x: CAMP.x + 17, z: CAMP.z - 6, r: 13, h: 1.5 },         // its east rim (wind shelter)
    { x: CAMP.x + 3, z: CAMP.z - 15, r: 11, h: 0.9 },         // and north rim
    { x: SKULL.x - 5, z: SKULL.z + 18, r: 15, h: -0.7 },      // scoured basin in front of the skull
    { x: SKULL.x + 8, z: SKULL.z - 6, r: 16, h: 1.4 },        // earth shoulder burying the back of the skull
    { x: RIBS.x + 4, z: RIBS.z - 4, r: 18, h: -0.6 },         // gentle bench so the ribcage lies along the slope behind the skull
    { x: KING.x, z: KING.z, r: 20, h: 4.8 },                  // ridge crest for the King in Yellow (View 5)
    { x: KING.x - 2, z: KING.z - 16, r: 16, h: 1.8 },         // north ridge shoulder
    { x: KING.x - 1, z: KING.z + 14, r: 18, h: 3.4 },         // south ridge shoulder
  ];

  const paths = [
    smoothPath([[392, -352], [394, -376], [393, -396], [399, -414], [404, -430], [407, -446], [409, -456]], 5),   // start -> monolith
    smoothPath([[413, -458], [424, -455], [433, -453], [440, -451]], 4),                                             // monolith -> camp
    smoothPath([[412, -466], [408, -490], [415, -520], [424, -552], [432, -584], [436, -610], [439, -626]], 6),     // the long trail north to the skull
  ];

  // cairns lead to the monolith: alternate sides of the trail, spacing narrows toward it
  const trail = paths[0], cairns = [];
  [[0.18, 1, 2.6], [0.36, -1, 3.0], [0.55, 1, 2.8], [0.73, -1, 3.2], [0.9, 1, 3.0]].forEach(([u, side, off], i) => {
    const k = Math.min(trail.length - 2, Math.floor(u * (trail.length - 1))), a = trail[k], b = trail[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    cairns.push({ x: a[0] + (-dz / l) * side * off, z: a[1] + (dx / l) * side * off, h: 1.0 + 0.12 * (i % 3), name: 'cairn' + i });
  });

  const props = [];
  const add = (id, o) => props.push({ id, o });
  add('sundial_monolith', { x: MONO.x, z: MONO.z, h: 14, yaw: faceYaw(MONO.x, MONO.z, START.x, START.z) - 0.12, kind: 'stone', collide: 0.62, name: 'monolith', sink: 0.35, rubble: 1.0, rubbleR: 1.05 });
  add('sundial_monolith_fallen', { x: 385, z: -478, h: 4, yaw: 0.55, kind: 'stone', collide: 0.5, name: 'fallen', sink: 0.45, pitch: 0.12, rubble: 0.9, rubbleR: 1.25 });
  add('yellow_sign_stone', { x: 424, z: -512, h: 1.3, yaw: faceYaw(424, -512, START.x, START.z) + 0.2, kind: 'stone', collide: 0.6, name: 'sign', sink: 0.12, rubble: 0.7, rubbleR: 1.15 });
  // the fallen colossus: skull half-buried on the slope facing down-valley, ribcage trailing diagonally behind it along the ground
  add('chalk_giant_skull', { x: SKULL.x, z: SKULL.z, h: 13.5, yaw: faceYaw(SKULL.x, SKULL.z, 412, -578), kind: 'bone', collide: 0.55, name: 'skull', sink: 5.8, bury: 0.9, pitch: -0.14, roll: 0.16, rubble: 2.2, rubbleR: 0.7 });
  add('giant_ribcage_arches', { x: RIBS.x, z: RIBS.z, h: 15.5, yaw: faceYaw(SKULL.x, SKULL.z, RIBS.x, RIBS.z) + 0.08, kind: 'bone', name: 'ribs', sink: 8.2, bury: 0.6, pitch: -0.14, roll: -0.06, rubble: 2.0, rubbleR: 0.7 });
  add('giant_ribcage_arches', { x: RIBS2.x, z: RIBS2.z, h: 11, yaw: faceYaw(RIBS.x, RIBS.z, RIBS2.x, RIBS2.z) + 0.15, kind: 'bone', name: 'ribs2', sink: 7.2, bury: 0.6, pitch: -0.16, roll: 0.08, rubble: 1.5, rubbleR: 0.7 });
  // View 5 crest framing around the King in Yellow: cairn, low broken fallen stone, and fractured boulders
  add('stone_cairn_marker', { x: KING.x + 1, z: KING.z + 5.5, h: 1.55, yaw: 0.9, kind: 'stone', collide: 0.5, name: 'kingCairn', sink: 0.18, rubble: 0.9, rubbleR: 1.15 });
  add('sundial_monolith_fallen', { x: KING.x + 1.5, z: KING.z - 6.5, h: 1.5, yaw: 0.35, kind: 'stone', collide: 0.5, name: 'kingFallen', sink: 0.55, pitch: 0.05, rubble: 1.0, rubbleR: 1.2 });
  add('chalk_boulder', { x: KING.x - 1, z: KING.z - 3.8, h: 1.05, yaw: 0.4, kind: 'stone', collide: 0.4, name: 'kingBo0', sink: 0.42, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 2, z: KING.z + 3.2, h: 0.85, yaw: 2.1, kind: 'stone', collide: 0.4, name: 'kingBo1', sink: 0.38, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 7.5, z: KING.z - 3.5, h: 0.75, yaw: 1.3, kind: 'stone', collide: 0.4, name: 'kingBo2', sink: 0.35, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 8, z: KING.z + 4.5, h: 0.65, yaw: 2.7, kind: 'stone', collide: 0.4, name: 'kingBo3', sink: 0.32, ao: 0.7, rubbleR: 1.1 });
  add('birch_tree_eyed', { x: KING.x - 3, z: KING.z + 12.5, h: 6.5, yaw: 0.7, kind: 'foliage', collide: 0.12, name: 'kingBirch0', sink: 0.1, ao: 0.5, rubbleR: 0.35 });
  add('birch_tree_eyed', { x: KING.x - 6, z: KING.z - 13, h: 8, yaw: 3.9, kind: 'foliage', collide: 0.12, name: 'kingBirch1', sink: 0.1, ao: 0.5, rubbleR: 0.35 });
  // camp, arranged by function
  add('expedition_tent', { ...CAMP, h: 2.3, yaw: tentYaw, kind: 'cloth', collide: 0.55, name: 'tent', sink: 0.05, ao: 0.85, rubbleR: 1.1 });
  // CAMP (2027-01): tent, fire and field book only; one flat seat stone. Theodolite, field camera, mask, second seat and camp cairn are gone.
  { const p = campAt(-2.4, 5.2); add('chalk_boulder', { ...p, h: 0.5, yaw: 0.6, kind: 'stone', name: 'seat0', sink: 0.14, ao: 0.65, rubbleR: 1.15 }); }
  { const p = campAt(1.35, 3.25); add('chalk_boulder', { ...p, h: 0.3, yaw: tentYaw + 0.35, kind: 'stone', name: 'bookStone', sink: 0.06, noBlob: false }); } // in front of the tent door
  { const p = campAt(1.35, 3.25); add('play_script_book', { ...p, h: 0.34, yaw: faceYaw(p.x, p.z, START.x, START.z) + 0.35, kind: 'organic', name: 'book', sink: 0.0, noBlob: true, onto: 'bookStone' }); }
  cairns.forEach((c) => add('stone_cairn_marker', { x: c.x, z: c.z, h: c.h, yaw: (c.x * 7.3) % TAU, kind: 'stone', collide: 0.5, name: c.name, sink: 0.08, rubble: 0.6, rubbleR: 1.15 }));
  // loose boulders to ground the big bases (chalk fall-out)
  add('chalk_boulder', { x: MONO.x + 6, z: MONO.z + 7, h: 1.3, yaw: 0.9, kind: 'stone', collide: 0.4, name: 'bo0', sink: 0.3, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: MONO.x - 8, z: MONO.z + 3, h: 0.9, yaw: 2.2, kind: 'stone', collide: 0.4, name: 'bo1', sink: 0.25, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: SKULL.x - 9, z: SKULL.z + 8, h: 1.8, yaw: 0.4, kind: 'stone', collide: 0.4, name: 'bo2', sink: 0.68, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: SKULL.x + 8, z: SKULL.z + 5, h: 1.25, yaw: 1.7, kind: 'stone', collide: 0.4, name: 'bo3', sink: 0.55, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: RIBS.x - 6, z: RIBS.z + 7, h: 1.4, yaw: 2.9, kind: 'stone', collide: 0.4, name: 'bo4', sink: 0.55, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: RIBS.x + 7, z: RIBS.z + 4, h: 1.15, yaw: 0.8, kind: 'stone', collide: 0.4, name: 'bo5', sink: 0.52, ao: 0.75, rubbleR: 1.1 });
  // birches: a loose grove west of the trail (frames view 1) and two on the rim of the camp hollow (tight trunk footprint ao)
  [[352, -440, 12], [362, -462, 10.5], [346, -470, 13], [356, -412, 11], [472, -420, 11.5], [486, -474, 10.5], [466, -462, 11]].forEach(([x, z, h], i) => add('birch_tree_eyed', { x, z, h, yaw: i * 2.1, kind: 'foliage', collide: 0.12, name: 'birch' + i, sink: 0.08, ao: 0.5, rubbleR: 0.35 }));
  // worn ground: grass thinned where people walk and sit (x, z, radius, strength)
  const clearings = [[CAMP.x, CAMP.z + 1, 10, 0.78], [fire.x, fire.z, 3.2, 0.95], [MONO.x, MONO.z + 2, 11, 0.55], [SKULL.x, SKULL.z, 9, 0.45], [KING.x, KING.z, 8, 0.4]];
  return { tentYaw, campAt, fire, sculpt, paths, props, clearings };
}

/** instanced pebble / stone ring around a footprint (base of a landmark): returns the number of stones */
export function makeRubble({ scene, ground, ph, discs, stones = null }) { // STONES: `stones` = the baked family
  const mat = patchStandard(new THREE.MeshStandardMaterial({ map: ph.rock, color: 0xffffff, roughness: 0.92, vertexColors: true }), 'demo-rubble', {
    fColor: `#include <map_fragment>
{ float rl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = mix(vec3(rl), diffuseColor.rgb, 0.55) * vec3(1.05, 0.98, 0.84) * 1.25; }`,
    fEnd: STONE_DAWN,
  });
  const geos = stones ? rubbleShapes(stones, false) : [rockGeo(5, 1, 0.6, 0.28), rockGeo(6, 2, 0.7, 0.3), rockGeo(7, 1, 0.5, 0.35)];
  const bigGeos = stones ? rubbleShapes(stones, true) : geos; // STONES: more triangles for the larger pieces
  const rnd = (() => { let a = 4242; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const lists = geos.map(() => []);
  for (const d of discs) {
    const n = Math.round(Math.min(160, (6 + d.r * 5) * (d.k ?? 1)));
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, ring = rnd(), rr = d.r * (1.02 + 0.42 * ring + 0.85 * rnd() * rnd() * (d.k > 1.4 ? 1.5 : 1));
      const big = rnd() < 0.18 ? 1 : 0, s = (big ? 0.18 + 0.5 * rnd() : 0.04 + 0.12 * rnd() * rnd() * 2) * (0.6 + 0.4 * Math.min(2, d.r / 3));
      const x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr, y = ground.groundMin(x, z, s * 0.45);
      lists[Math.floor(rnd() * 3)].push({ x, y: y + s * 0.04, z, s, yaw: rnd() * TAU, tx: (rnd() - 0.5) * 0.5, tz: (rnd() - 0.5) * 0.5, sx: 0.8 + 0.5 * rnd(), c: 0.78 + 0.4 * rnd() });
    }
  }
  // baked into one world-space mesh per shape (patchStandard derives vWPos from the vertex position, so no instanceMatrix)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); let total = 0;
  geos.forEach((g, gi) => {
    const L = lists[gi]; if (!L.length) return; const parts = [];
    for (const r of L) {
      const c = (r.s > 0.16 ? bigGeos[gi] : g).clone(); e.set(r.tx, r.yaw, r.tz); q.setFromEuler(e); m4.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(r.s * r.sx, r.s, r.s)); c.applyMatrix4(m4);
      if (stones) { const p = c.attributes.position, ag = new Float32Array(p.count), gy = ground.height(r.x, r.z); for (let i = 0; i < p.count; i++) ag[i] = p.getY(i) - gy; c.setAttribute('aAg', new THREE.BufferAttribute(ag, 1)); } // STONES: baked uv stays
      else { const p = c.attributes.position, uv = c.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getY(i) * 0.7) * 0.7, (p.getZ(i) + p.getY(i) * 0.4) * 0.7); } // planar world uv: the spherical seam printed swirls
      const n = c.attributes.position.count, col = new Float32Array(n * 3).fill(r.c); c.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(c);
    }
    const merged = mergeGeometries(parts); parts.forEach((c) => c.dispose());
    const mesh = new THREE.Mesh(merged, stones ? rubbleMaterial(stones) : mat); mesh.frustumCulled = false; mesh.name = 'rubble' + gi; scene.add(mesh); total += L.length;
  });
  return total;
}

/* ------------------------------------------------------------------ hill and horizon scatter: chalk outcrops, thorn scrub, gold birch-poplars (instanced, chunked, sun-shadowed) */
const SC_CHUNK = 160, SC_C = { x: 420, z: -560 }, SC_R = 520;
/* foliage = soft rounded core lobes + small cards, each cut into a ragged clump of round leaves in the shader; normals come from the crown centre (soft shading) */
function leafCards(rnd, parts, { n, cy, rx, ry, size, col, cx = 0, cz = 0 }) {
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - u * u), rr = 0.8 + 0.35 * rnd();
    const nx = Math.cos(a) * s, ny = u, nz = Math.sin(a) * s, p = [cx + nx * rx * rr, cy + ny * ry * rr, cz + nz * rx * rr];
    const t = (0.78 + 0.44 * rnd()) * (0.85 + 0.3 * Math.max(0, ny)), yaw = rnd() * TAU, tilt = (rnd() - 0.5) * 1.6, seed = Math.floor(rnd() * 40) * 4;
    const ax = [Math.cos(yaw) * size, 0, Math.sin(yaw) * size], ay = [-Math.sin(yaw) * Math.sin(tilt) * size, Math.cos(tilt) * size, Math.cos(yaw) * Math.sin(tilt) * size];
    for (const [i0, j0] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      parts.pos.push(p[0] + ax[0] * i0 + ay[0] * j0, p[1] + ax[1] * i0 + ay[1] * j0, p[2] + ax[2] * i0 + ay[2] * j0);
      parts.nrm.push(nx, ny + 0.45, nz); parts.col.push(col[0] * t, col[1] * t, col[2] * t); parts.leaf.push(i0 + seed, j0);
    }
  }
}
function toGeo(parts) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(parts.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(parts.nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(parts.col, 3));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(parts.leaf, 2)); return g;
}
function addSolid(parts, geo, col) { // append an indexed / non-indexed solid with one colour
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) > 0 ? 1 : 0.8; parts.pos.push(p.getX(i), p.getY(i), p.getZ(i)); parts.nrm.push(n.getX(i), n.getY(i), n.getZ(i)); parts.col.push(col[0] * t, col[1] * t, col[2] * t); parts.leaf.push(1000, 0); }
}
const lobe = (p, seed, detail, x, y, z, rx, ry, col) => { const g = rockGeo(seed, detail, 1, 0.3); g.scale(rx, ry, rx); g.translate(x, y, z); addSolid(p, g, col); };
function scatterShapes(rnd) {
  const make = (fn) => { const parts = { pos: [], nrm: [], col: [], leaf: [] }; fn(parts); return toGeo(parts); };
  const rock = make((p) => { const g = rockGeo(11, 1, 0.75, 0.42); g.translate(0, 0.18, 0); addSolid(p, g, [0.46, 0.42, 0.32]); });
  const crag = make((p) => { for (const [s, x, y, z, seed] of [[1, 0, 0.3, 0, 21], [0.65, 0.9, 0.15, 0.3, 22], [0.5, -0.8, 0.1, -0.4, 23]]) { const g = rockGeo(seed, 1, 0.95, 0.45); g.scale(s, s * 1.15, s); g.translate(x, y, z); addSolid(p, g, [0.5, 0.46, 0.35]); } });
  for (let i = 0; i < 812; i++) rnd(); // PLANTS: the old leaf-card shrubs drew 812 numbers; burn them so nothing else in the scatter moves (shrubs: bushes.js)
  const tree = make((p) => { // unit height 1
    const t = new THREE.CylinderGeometry(0.014, 0.034, 0.72, 5); t.translate(0, 0.34, 0); addSolid(p, t, [0.5, 0.45, 0.36]);
    for (const [x, y, z, rx, ry, c, n] of [[0, 0.66, 0, 0.19, 0.21, [0.56, 0.33, 0.045], 70], [0.01, 0.85, 0, 0.11, 0.14, [0.68, 0.43, 0.07], 34], [0.12, 0.5, 0.03, 0.13, 0.09, [0.44, 0.24, 0.04], 24], [-0.11, 0.56, -0.05, 0.11, 0.1, [0.5, 0.27, 0.04], 22]]) {
      lobe(p, 41, 0, x, y, z, rx * 0.55, ry * 0.55, [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55]); leafCards(rnd, p, { n, cx: x, cy: y, cz: z, rx, ry, size: 0.042, col: c });
    }
  });
  return { rock, crag, tree };
}
const SC_VHEAD = 'attribute vec4 aInst; attribute vec2 aInst2; attribute vec2 aLeaf;\n';
const SC_NORMAL = 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA)); vec3 objectNormal = normal; objectNormal.xz = sR * objectNormal.xz;\n';
const SC_BEGIN = 'vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz; vSc = vec3(aInst2.y, aLeaf);\n';
function scatterMat(kind) {
  const leaf = kind === 'leaf';
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true, side: leaf ? THREE.DoubleSide : THREE.FrontSide });
  return patchStandard(mat, 'demo-scatter-' + kind, {
    vHead: SC_VHEAD + 'varying vec3 vSc;\n', vNormal: SC_NORMAL, vBegin: SC_BEGIN, fHead: 'varying vec3 vSc;\n',
    fColor: leaf ? `if (vSc.y < 500.0) { float ls = floor((vSc.y + 2.0) / 4.0); vec2 lq = vec2(vSc.y - ls * 4.0, vSc.z);
  float lm = length(lq) + (vn(lq * 2.6 + ls * 7.1) - 0.5) * 1.1, lh = vn(lq * 5.5 + ls * 3.3);
  if (lm > 0.82 || lh < 0.27) discard; diffuseColor.rgb *= 0.74 + 0.6 * lh; }
diffuseColor.rgb *= vSc.x * (0.86 + 0.28 * vn(vWPos.xz * 7.0 + vWPos.y * 9.0));\n` : 'diffuseColor.rgb *= vSc.x * (0.82 + 0.36 * vn(vWPos.xz * 2.3 + vWPos.y * 3.1)) * (0.9 + 0.2 * vn(vWPos.xz * 9.0 + vWPos.y * 13.0));\n',
    fNormal: leaf ? 'normal = normalize(vNormal);\n' : '', // leaves keep the crown normal on both faces
    fEnd: leaf ? '{ vec3 sV = normalize(cameraPosition - vWPos); reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * (0.16 + 0.8 * pow(clamp(dot(-sV, uSunDirW), 0.0, 1.0), 3.0)) * sunVis; reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * 0.14 * uSInfo.w; }\n' : '',
  });
}
function casterMat() {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SC_VHEAD).replace('#include <begin_vertex>', 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA)); vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz;'); };
  m.customProgramCacheKey = () => 'demo-scatter-depth';
  return m;
}
/* what a walker, a bullet or a shade test can meet among the scatter: trees and big rocks inside the playable area (others are scenery) */
const PLAY = [MONO, CAMP, SKULL, KING], PLAY_R = 130, BIG_ROCK = 0.55;
const KEEP_OPEN = [[MONO, 8], [CAMP, 13], [SKULL, 10], [KING, 9], [{ x: 440, z: -591 }, 6]]; // quest spots + the ridge viewpoint: nothing solid grows there
/* PLANTS: the shrub spots the scatter offers, thinned into natural groups: folds and rock feet keep more, sizes differ, one kind leads each patch.
 * Own position hash, no draws from the scatter's random stream. Shrubs never block or shade anything (as before). */
const FIGHT = { x: 406, z: -544, r: 31 }; // the fight field: nothing tall
const hsh = (x, z, k) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
/* PLANTS: a few composed groups where the thinned scatter leaves a view bald: by the south and east look-outs and on the mid slopes */
const GROUPS = [[414, -673], [428, -678], [408, -686], [425, -687], [406, -729], [506, -517], [509, -537], [534, -519], [553, -543], [512, -535], [527, -532]];
const ARENA = { x: 406, z: -544, r: 31 };
function placeBushes(bushes, ground, cand, cells, discs) {
  const rocks = []; for (const { kind, list } of cells.values()) if (kind === 'rock' || kind === 'crag') for (const r of list) if (r[3] > 0.45) rocks.push({ x: r[0], z: r[2], s: r[3] });
  const kept = [];
  const tryAdd = (x, z, h, yaw, tone, force) => {
    if (h > 0.5 && Math.hypot(x - FIGHT.x, z - FIGHT.z) < FIGHT.r) return;
    if (KEEP_OPEN.some(([p, clear]) => Math.hypot(x - p.x, z - p.z) < clear)) return;
    for (const k of kept) if (Math.abs(k.x - x) < 3 && Math.abs(k.z - z) < 3 && Math.hypot(k.x - x, k.z - z) < 0.42 * (k.h + h)) return;
    const gx = Math.floor(x / 16), gz = Math.floor(z / 16), lead = hsh(gx, gz, 1), own = hsh(x, z, 2);
    const kind = own < 0.22 ? own / 0.22 : lead; // 0..1: sage, then broom, then dry
    const v = force ?? (kind < 0.5 ? (hsh(x, z, 3) < 0.55 ? 0 : 1) : kind < 0.82 ? (hsh(x, z, 3) < 0.5 ? 2 : 3) : 4);
    kept.push({ x, z, h }); bushes.add(x, z, h, yaw, tone, v);
  };
  for (const [x, z, s, yaw, tone] of cand) {
    const fold = (ground.height(x - 7, z) + ground.height(x + 7, z) + ground.height(x, z - 7) + ground.height(x, z + 7)) / 4 - ground.height(x, z);
    const byRock = rocks.some((r) => Math.abs(r.x - x) < 4 && Math.abs(r.z - z) < 4 && Math.hypot(r.x - x, r.z - z) < 1 + r.s * 1.6);
    if (hsh(x, z, 4) > 0.5 + (fold > 0.25 ? 0.4 : fold > 0.08 ? 0.15 : 0) + (byRock ? 0.35 : 0)) continue;
    const g = hsh(x, z, 5), h = Math.min(2.2, Math.max(0.4, s * 0.9 * (g < 0.2 ? 1.5 : g < 0.6 ? 0.75 : 1.1)));
    tryAdd(x, z, h, yaw, tone);
  }
  for (const r of rocks) { // a small companion at the foot of some rocks
    if (hsh(r.x, r.z, 6) > 0.24 || r.s > 3) continue;
    const a = hsh(r.x, r.z, 7) * TAU, x = r.x + Math.cos(a) * (r.s * 0.95 + 0.25), z = r.z + Math.sin(a) * (r.s * 0.95 + 0.25);
    if (ground.pathDist(x, z) < 4) continue;
    tryAdd(x, z, Math.min(1.2, 0.4 + r.s * 0.4), a * 3, 0.85 + 0.3 * hsh(x, z, 8));
  }
  // composed groups: each settles in the hollowest spot or at a rock foot near its anchor; one tall leader, smaller ones around it
  const anchors = GROUPS.map((a) => [...a, 1]);
  for (let gx = 0; gx < 11; gx++) for (let gz = 0; gz < 11; gz++) { // sparse extra groups on the slopes 40 to 150 m out
    const x = 240 + (gx + hsh(gx, gz, 11)) * 34, z = -730 + (gz + hsh(gx, gz, 12)) * 34, d = Math.hypot(x - 420, z + 540), sl = ground.slopeAt(x, z);
    if (d > 60 && d < 190 && sl > 0.035 && sl < 0.3 && hsh(gx, gz, 13) < 0.75) anchors.push([x, z, 0]);
  }
  const clear = (x, z, h) => ground.pathDist(x, z) > 3 + h && !discs.some((d) => Math.hypot(x - d.x, z - d.z) < d.r + 1.5 + h)
    && !(h > 0.5 && Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + h);
  anchors.forEach(([ax, az, key], n) => {
    let best = null;
    for (let i = 0; i < 24; i++) {
      const a = i * 2.39996 + n, rr = Math.sqrt(i / 24) * (key ? 4 : 9), x = ax + Math.cos(a) * rr, z = az + Math.sin(a) * rr;
      if (!clear(x, z, 1.4)) continue;
      const fold = (ground.height(x - 5, z) + ground.height(x + 5, z) + ground.height(x, z - 5) + ground.height(x, z + 5)) / 4 - ground.height(x, z);
      const score = fold * 2 + (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 1.6 + r.s * 1.5) ? 0.6 : 0);
      if (!best || score > best.score) best = { x, z, score };
    }
    if (!best) return;
    const lead = hsh(ax, az, 14) < 0.55 ? 0 : 2, count = 3 + Math.floor(hsh(ax, az, 15) * 4), turn = hsh(ax, az, 16) * TAU;
    for (let i = 0; i < count; i++) {
      const a = turn + i * 2.39996 + hsh(ax + i, az, 17), rr = i ? 0.9 + 2.4 * hsh(ax + i, az, 18) * (0.5 + i / count) : 0;
      const x = best.x + Math.cos(a) * rr, z = best.z + Math.sin(a) * rr * 0.75;
      const h = (i === 0 ? 1.15 + 0.35 * hsh(ax, az, 19) : 0.45 + 0.6 * hsh(ax + i, az, 20) ** 1.5) * (key ? 1 : 1.3); // slope groups are seen from far: a size up
      if (!clear(x, z, h)) continue;
      const kind = i && hsh(ax + i, az, 21) < 0.35 ? 2 - lead : lead;
      tryAdd(x, z, h, a * 2.7, 0.88 + 0.24 * hsh(x, z, 22), kind + (hsh(ax + i, az, 23) < 0.5 ? 0 : 1));
    }
  });
  return kept.length;
}
/** deterministic scatter; returns { total, occluders, update(cameraPosition) } */
export function makeScatter({ scene, ground, rig, discs, rng = 991, birches = null, camera = null, bushes = null, stones = null }) { // PLANTS: bushes = bushes.js; STONES: stones draws rocks and crags
  const cand = []; // PLANTS: shrub spots, thinned and dressed after the scatter is drawn // birches: ?flora=2 (flora.js) draws the trees instead
  let a = rng; const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const shapes = scatterShapes(rnd), mats = { rock: scatterMat('rock'), leaf: scatterMat('leaf') }, depth = casterMat();
  const cells = new Map(), occluders = []; let total = 0;
  const rocks = []; // STONES
  const ext = {}; for (const k of ['rock', 'crag']) { shapes[k].computeBoundingBox(); const b = shapes[k].boundingBox; ext[k] = { cx: (b.min.x + b.max.x) / 2, cz: (b.min.z + b.max.z) / 2, r: (b.max.x - b.min.x + b.max.z - b.min.z) / 4, top: b.max.y }; }
  const solid = (kind, x, z, s, yaw, sink) => { // false = would block a quest spot, drop the instance
    if (kind === 'shrub' || !PLAY.some((p) => Math.hypot(x - p.x, z - p.z) < PLAY_R)) return true;
    let o;
    if (kind === 'tree') { const y = ground.height(x, z); o = { x, z, y, r: 0.032 * s, h: (0.99 - sink) * s, kind: 'tree', crownR: 0.19 * s, crownY: y + (0.68 - sink) * s }; }
    else {
      const e = ext[kind], c = Math.cos(yaw), n = Math.sin(yaw), ox = x + (c * e.cx - n * e.cz) * s, oz = z + (n * e.cx + c * e.cz) * s, r = e.r * s * 0.9;
      if (r < BIG_ROCK) return true;
      o = { x: ox, z: oz, y: ground.height(ox, oz), r, h: (e.top - sink) * s, kind: 'rock' };
    }
    if (KEEP_OPEN.some(([p, clear]) => Math.hypot(o.x - p.x, o.z - p.z) < clear + o.r)) return false;
    occluders.push(o); return true;
  };
  const clearOfQuests = (o) => !KEEP_OPEN.some(([p, clear]) => Math.hypot(o.x - p.x, o.z - p.z) < clear + o.r);
  const putBirch = (x, z, s, yaw, tone, sink) => { // same positions as the old trees; occluders follow the new trunks and crowns
    const playable = PLAY.some((p) => Math.hypot(x - p.x, z - p.z) < PLAY_R);
    const o = birches.add(x, ground.height(x, z) - sink * s, z, s, yaw, tone, undefined, playable ? clearOfQuests : null);
    if (o) { total++; if (playable) occluders.push(o); }
  };
  const put = (kind, x, z, s, tone, sink) => {
    if (kind === 'shrub') s *= 0.92;
    if (ground.pathDist(x, z) < 4 + s) return;
    for (const d of discs) if (Math.hypot(x - d.x, z - d.z) < d.r + 3 + s) return;
    const yaw = rnd() * TAU; // drawn before the test so a dropped instance does not reshuffle the rest of the scatter
    if (kind === 'tree' && birches) return putBirch(x, z, s, yaw, tone, sink);
    if (kind === 'shrub') return void cand.push([x, z, s, yaw, tone]); // PLANTS
    const key = kind + ':' + Math.floor(x / SC_CHUNK) + ':' + Math.floor(z / SC_CHUNK);
    if (!cells.has(key)) cells.set(key, { kind, list: [] });
    if (!solid(kind, x, z, s, yaw, sink)) return;
    if (stones && (kind === 'rock' || kind === 'crag')) { rocks.push({ kind, x, y: ground.height(x, z) - sink * s, z, s, yaw, tone }); total++; return; } // STONES
    cells.get(key).list.push([x, ground.height(x, z) - sink * s, z, s, yaw, tone]); total++;
  };
  const near = (x, z) => Math.hypot(x - 420, z + 490) < 110; // the walkable stage: only low things there
  const cluster = (count, fn) => {
    for (let i = 0; i < count; i++) {
      const ang = rnd() * TAU, rr = Math.sqrt(rnd()) * SC_R, x = SC_C.x + Math.cos(ang) * rr, z = SC_C.z + Math.sin(ang) * rr;
      fn(x, z, ground.slopeAt(x, z));
    }
  };
  const around = (x, z, r) => [x + (rnd() - 0.5) * r * 2, z + (rnd() - 0.5) * r * 2];
  // chalk outcrops: cling to the steeper flanks
  cluster(900, (x, z, sl) => {
    if (sl < 0.05 && rnd() < 0.85) return;
    const big = !near(x, z) && sl > 0.06, n = 2 + Math.floor(rnd() * 6);
    for (let k = 0; k < n; k++) { const [px, pz] = around(x, z, 7); if (k === 0 && big) put('crag', px, pz, 1.1 + rnd() * rnd() * 3.2, 0.85 + 0.35 * rnd(), 0.22); else put('rock', px, pz, near(px, pz) ? 0.12 + 0.3 * rnd() : 0.3 + rnd() * rnd() * 1.4, 0.8 + 0.4 * rnd(), 0.16); }
  });
  // thorn scrub: thickets in the folds
  cluster(640, (x, z) => {
    const n = 3 + Math.floor(rnd() * 8);
    for (let k = 0; k < n; k++) { const [px, pz] = around(x, z, 9); if (near(px, pz) && rnd() < 0.82) continue; put('shrub', px, pz, near(px, pz) ? 0.35 + 0.3 * rnd() : 0.8 + rnd() * 1.7, 0.85 + 0.35 * rnd(), 0.0); }
  });
  // poplar-birches: ridge lines (higher than their surroundings) and a few groves
  cluster(2600, (x, z) => {
    if (Math.hypot(x - 420, z + 500) < 140) return;
    const h = ground.height(x, z), crest = h - (ground.height(x - 18, z) + ground.height(x + 18, z) + ground.height(x, z - 18) + ground.height(x, z + 18)) / 4;
    if (crest < 0.9 || rnd() < 0.7) return;
    const n = 1 + Math.floor(rnd() * rnd() * 6);
    for (let k = 0; k < n; k++) { const [px, pz] = around(x, z, 6); put('tree', px, pz, 5.5 + rnd() * rnd() * 9, 0.75 + 0.45 * rnd(), 0.02); }
  });
  if (bushes) total += placeBushes(bushes, ground, cand, cells, discs); // PLANTS
  let stoneScatter = null;
  if (stones) { // STONES: same spots, sizes and turns; the new shapes are fitted into the old shapes' boxes, which the colliders were made from
    const box = (g, s = 1, x = 0, y = 0, z = 0) => { g.scale(s, s * (s === 1 && !x && !y ? 1 : 1.15), s); g.translate(x, y, z); g.computeBoundingBox(); return g.boundingBox.clone(); };
    const oldRock = (() => { const g = rockGeo(11, 1, 0.75, 0.42); g.translate(0, 0.18, 0); g.computeBoundingBox(); return g.boundingBox.clone(); })();
    const oldCrag = [[1, 0, 0.3, 0, 21], [0.65, 0.9, 0.15, 0.3, 22], [0.5, -0.8, 0.1, -0.4, 23]].map(([s, x, y, z, seed]) => { const g = rockGeo(seed, 1, 0.95, 0.45); g.scale(s, s * 1.15, s); g.translate(x, y, z); g.computeBoundingBox(); return g.boundingBox.clone(); });
    stoneScatter = makeStoneScatter({ lib: stones, scene, rig, ground, items: rocks, oldBoxes: { rock: oldRock, crag: oldCrag } });
  }
  for (const { kind, list } of cells.values()) {
    const n = list.length; if (!n) continue;
    const inst = new Float32Array(n * 4), inst2 = new Float32Array(n * 2), box = new THREE.Box3(), p = new THREE.Vector3();
    list.forEach(([x, y, z, s, yaw, tone], i) => { inst.set([x, y, z, s], i * 4); inst2.set([yaw, tone], i * 2); box.expandByPoint(p.set(x, y, z)); });
    box.expandByScalar(12); const sphere = box.getBoundingSphere(new THREE.Sphere()), aInst = new THREE.InstancedBufferAttribute(inst, 4), aInst2 = new THREE.InstancedBufferAttribute(inst2, 2);
    const geom = (base) => { const g = new THREE.InstancedBufferGeometry(); for (const k in base.attributes) g.setAttribute(k, base.attributes[k]); g.setAttribute('aInst', aInst); g.setAttribute('aInst2', aInst2); g.instanceCount = n; g.boundingBox = box; g.boundingSphere = sphere; return g; };
    const g = geom(shapes[kind]), mat = kind === 'tree' ? mats.leaf : mats.rock; // PLANTS
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'scatter_' + kind; mesh.matrixAutoUpdate = false; scene.add(mesh);
    const c = new THREE.Mesh(g, depth); c.matrixAutoUpdate = false; if (kind === 'rock') c.userData.shadowMaxCascade = 1; rig.addCaster(c); // PLANTS: shrubs left this loop
  }
  const update = () => { birches?.update(camera); bushes?.update(camera); if (camera) stoneScatter?.update(camera); }; // PLANTS, STONES
  return { total, occluders, update };
}

