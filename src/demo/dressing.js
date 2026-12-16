/**
 * Showcase set dressing: deliberate compositions instead of scattered props.
 *   1. The Gnomon  - the monolith on a low rise, a trail of cairns (alternating sides) leading to it from the start
 *   2. Surveyors' camp - nestled in a hollow east of the monolith; tent, fire ring + log seats, theodolite aimed at the monolith, field camera aimed at the horizon, book + mask by function
 *   3. The Giant's remains - the skull half-buried on a slope, ribs trailing diagonally behind it along the ground like a fallen colossus, boulders/rubble rings
 *   4. The King in Yellow - on a western rocky ridge crest with a cairn and broken monolith/stones, backlit by the setting sun
 * Pure data + a rubble helper (instanced pebble/stone rings around every landmark base). Heights always come from ground.height (smoothed heightfield + sculpt + micro-relief).
 */
import * as THREE from 'three';
import { patchStandard } from '../world/shaderlib.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rockGeo } from './grass.js';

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
  const fire = campAt(0.4, 4.6);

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
  add('chalk_giant_skull', { x: SKULL.x, z: SKULL.z, h: 13.5, yaw: faceYaw(SKULL.x, SKULL.z, 412, -578), kind: 'bone', collide: 0.55, name: 'skull', sink: 5.8, pitch: -0.14, roll: 0.16, rubble: 2.2, rubbleR: 0.95 });
  add('giant_ribcage_arches', { x: RIBS.x, z: RIBS.z, h: 15.5, yaw: faceYaw(SKULL.x, SKULL.z, RIBS.x, RIBS.z) + 0.08, kind: 'bone', name: 'ribs', sink: 8.2, pitch: -0.14, roll: -0.06, rubble: 2.0, rubbleR: 0.95 });
  add('giant_ribcage_arches', { x: RIBS2.x, z: RIBS2.z, h: 11, yaw: faceYaw(RIBS.x, RIBS.z, RIBS2.x, RIBS2.z) + 0.15, kind: 'bone', name: 'ribs2', sink: 7.2, pitch: -0.16, roll: 0.08, rubble: 1.5, rubbleR: 0.95 });
  // View 5 crest framing around the King in Yellow: cairn, low broken fallen stone, and fractured boulders
  add('stone_cairn_marker', { x: KING.x + 1, z: KING.z + 5.5, h: 1.55, yaw: 0.9, kind: 'stone', collide: 0.5, name: 'kingCairn', sink: 0.18, rubble: 0.9, rubbleR: 1.15 });
  add('sundial_monolith_fallen', { x: KING.x + 1.5, z: KING.z - 6.5, h: 1.5, yaw: 0.35, kind: 'stone', collide: 0.5, name: 'kingFallen', sink: 0.55, pitch: 0.05, rubble: 1.0, rubbleR: 1.2 });
  add('chalk_boulder', { x: KING.x - 1, z: KING.z - 3.8, h: 1.05, yaw: 0.4, kind: 'stone', collide: 0.4, name: 'kingBo0', sink: 0.42, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 2, z: KING.z + 3.2, h: 0.85, yaw: 2.1, kind: 'stone', collide: 0.4, name: 'kingBo1', sink: 0.38, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 7.5, z: KING.z - 3.5, h: 0.75, yaw: 1.3, kind: 'stone', collide: 0.4, name: 'kingBo2', sink: 0.35, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: KING.x + 8, z: KING.z + 4.5, h: 0.65, yaw: 2.7, kind: 'stone', collide: 0.4, name: 'kingBo3', sink: 0.32, ao: 0.7, rubbleR: 1.1 });
  // camp, arranged by function
  add('expedition_tent', { ...CAMP, h: 2.3, yaw: tentYaw, kind: 'cloth', collide: 0.55, name: 'tent', sink: 0.05, ao: 0.85, rubbleR: 1.1 });
  { const p = campAt(-6.6, 3.0); add('survey_tripod_theodolite', { ...p, h: 1.5, yaw: faceYaw(p.x, p.z, MONO.x, MONO.z), kind: 'metal', collide: 0.4, name: 'theodolite', sink: 0.02, ao: 0.5, rubbleR: 1.1 }); }   // aimed at the Gnomon
  { const p = campAt(-3.3, 7.4); add('field_camera', { ...p, h: 1.3, yaw: faceYaw(p.x, p.z, SKULL.x, SKULL.z), kind: 'metal', collide: 0.4, name: 'field_camera', sink: 0.02, ao: 0.5, rubbleR: 1.1 }); } // aimed at the colossus
  // (the fallen_birch_log GLB has a reference human baked into it: unusable) -> two chalk boulders as seats around the fire
  { const p = campAt(-2.4, 5.2); add('chalk_boulder', { ...p, h: 0.5, yaw: 0.6, kind: 'stone', name: 'seat0', sink: 0.14, ao: 0.65, rubbleR: 1.15 }); }
  { const p = campAt(3.1, 5.9); add('chalk_boulder', { ...p, h: 0.42, yaw: 2.4, kind: 'stone', name: 'seat1', sink: 0.12, ao: 0.65, rubbleR: 1.15 }); }
  { const p = campAt(1.7, 2.6); add('play_script_book', { ...p, h: 0.16, yaw: tentYaw + 0.5, kind: 'organic', name: 'book', sink: 0.0 }); }
  { const p = campAt(0.9, 1.6); add('pallid_mask', { ...p, h: 0.26, yaw: tentYaw + 2.6, kind: 'organic', lie: 0.9, sink: 0.02, name: 'mask' }); }
  cairns.forEach((c) => add('stone_cairn_marker', { x: c.x, z: c.z, h: c.h, yaw: (c.x * 7.3) % TAU, kind: 'stone', collide: 0.5, name: c.name, sink: 0.08, rubble: 0.6, rubbleR: 1.15 }));
  { const p = campAt(7.5, 0.5); add('stone_cairn_marker', { ...p, h: 1.1, yaw: 1.3, kind: 'stone', collide: 0.5, name: 'cairnCamp', sink: 0.08, rubble: 0.6, rubbleR: 1.15 }); }
  // loose boulders to ground the big bases (chalk fall-out)
  add('chalk_boulder', { x: MONO.x + 6, z: MONO.z + 7, h: 1.3, yaw: 0.9, kind: 'stone', collide: 0.4, name: 'bo0', sink: 0.3, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: MONO.x - 8, z: MONO.z + 3, h: 0.9, yaw: 2.2, kind: 'stone', collide: 0.4, name: 'bo1', sink: 0.25, ao: 0.7, rubbleR: 1.1 });
  add('chalk_boulder', { x: SKULL.x - 9, z: SKULL.z + 8, h: 1.8, yaw: 0.4, kind: 'stone', collide: 0.4, name: 'bo2', sink: 0.68, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: SKULL.x + 8, z: SKULL.z + 5, h: 1.25, yaw: 1.7, kind: 'stone', collide: 0.4, name: 'bo3', sink: 0.55, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: RIBS.x - 6, z: RIBS.z + 7, h: 1.4, yaw: 2.9, kind: 'stone', collide: 0.4, name: 'bo4', sink: 0.55, ao: 0.75, rubbleR: 1.1 });
  add('chalk_boulder', { x: RIBS.x + 7, z: RIBS.z + 4, h: 1.15, yaw: 0.8, kind: 'stone', collide: 0.4, name: 'bo5', sink: 0.52, ao: 0.75, rubbleR: 1.1 });
  // birches: a loose grove west of the trail (frames view 1) and two on the rim of the camp hollow (tight trunk footprint ao)
  [[352, -440, 12], [362, -462, 10.5], [346, -470, 13], [356, -412, 11], [472, -420, 11.5], [486, -474, 10.5], [466, -462, 11]].forEach(([x, z, h], i) => add('birch_tree_eyed', { x, z, h, yaw: i * 2.1, kind: 'organic', collide: 0.12, name: 'birch' + i, sink: 0.08, ao: 0.5, rubbleR: 0.35 }));
  // worn ground: grass thinned where people walk and sit (x, z, radius, strength)
  const clearings = [[CAMP.x, CAMP.z + 1, 10, 0.78], [fire.x, fire.z, 3.2, 0.95], [MONO.x, MONO.z + 2, 11, 0.55], [SKULL.x, SKULL.z, 9, 0.45], [KING.x, KING.z, 8, 0.4]];
  return { tentYaw, campAt, fire, sculpt, paths, props, clearings };
}

/** instanced pebble / stone ring around a footprint (base of a landmark): returns the number of stones */
export function makeRubble({ scene, ground, ph, discs }) {
  const mat = patchStandard(new THREE.MeshStandardMaterial({ map: ph.rock, color: 0xffffff, roughness: 0.92, vertexColors: true }), 'demo-rubble', {
    fColor: `#include <map_fragment>
{ float rl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = mix(vec3(rl), diffuseColor.rgb, 0.55) * vec3(1.05, 0.98, 0.84) * 1.25; }`,
  });
  const geos = [rockGeo(5, 1, 0.6, 0.28), rockGeo(6, 2, 0.7, 0.3), rockGeo(7, 1, 0.5, 0.35)];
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
      const c = g.clone(); e.set(r.tx, r.yaw, r.tz); q.setFromEuler(e); m4.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(r.s * r.sx, r.s, r.s)); c.applyMatrix4(m4);
      const n = c.attributes.position.count, col = new Float32Array(n * 3).fill(r.c); c.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(c);
    }
    const merged = mergeGeometries(parts); parts.forEach((c) => c.dispose());
    const mesh = new THREE.Mesh(merged, mat); mesh.frustumCulled = false; mesh.name = 'rubble' + gi; scene.add(mesh); total += L.length;
  });
  return total;
}
