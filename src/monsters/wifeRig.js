/**
 * The Noonwife's runtime rig (public/assets/noonwife_v2, made by tools/wife/export.py). Same interface as the rigs of models.js.
 * Each tick: sample the clip(s) -> inertial blend on a change -> head follows the player -> feet held where they were put
 * (two-bone IK, any slope) -> spring chains (straw, veil, shawl, ribbon) -> break-up when she leaves. No allocations per frame.
 */
import * as THREE from 'three';
import { createChains } from './wifeChains.js';

const { Vector3: V3, Quaternion: Q } = THREE;
const UP = new V3(0, 1, 0);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const frac = (x) => x - Math.floor(x);

/** the sweep: seconds after the wind-up starts -> how far she has travelled (the clip's root curve) */
export const SWEEP = { pre: 0.4, windup: 0.8, lunge: 0.25, recover: 0.75, reach: 0.8 };
/** shot: seconds after the hit; each window is one step backwards, the foot lands as the body arrives */
const STUMBLE = [[0.04, 0.42], [0.46, 0.84]];
export const stumbleTravel = (T) => 0.5 * smooth((T - STUMBLE[0][0]) / 0.38) + 0.5 * smooth((T - STUMBLE[1][0]) / 0.38);
export const sweepTravel = (T) => SWEEP.reach * smooth((T - 0.82) / 0.26);

const BLEND = { loco: 0.3, pace: 0.35, sweep: 0.18, stagger: 0.15, bow: 0.35 };
const NOISE = `
float wHash(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float wNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(wHash(i),wHash(i+vec3(1,0,0)),f.x), mix(wHash(i+vec3(0,1,0)),wHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(wHash(i+vec3(0,0,1)),wHash(i+vec3(1,0,1)),f.x), mix(wHash(i+vec3(0,1,1)),wHash(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

/** break-up (top first) on every material; linen also gets its weave-thin / fold-thick opacity and the sun through it */
function hook(m, u) {
  if (m.userData.wifeHook && m.onBeforeCompile === m.userData.wifeHook) return;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), linen = /linen/.test(m.name), skin = /skin_cloth/.test(m.name);
  m.userData.wifeHook = (sh, r) => {
    prev?.call(m, sh, r);
    sh.uniforms.uDis = u.uDis; sh.uniforms.uBase = u.uBase; sh.uniforms.uMid = u.uMid; sh.uniforms.uHand = u.uHand;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWife; varying float vStaff; attribute float aStaff;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vWife = (modelMatrix * vec4(transformed, 1.0)).xyz; vStaff = aStaff;');
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWife; varying float vStaff; uniform float uDis, uBase, uHand; uniform vec2 uMid;' + NOISE)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (uDis > 0.0 && 0.4 + uDis * 1.05 > (vStaff > 0.5 ? 0.42 + 0.16 * wNoise(vWife * 9.0) : length(vWife.xz - uMid) > 0.45 ? 0.5 : wNoise(vWife * 9.0)) + 0.62 - 0.19 * ((vStaff < 0.5 ? vWife.y : uHand) - uBase)) discard;`);
    // the showcase lifts every albedo and adds a cool rim for its props: on straw and linen that reads as bleach
    f = f.replace('#include <color_fragment>', 'diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.16));\n#include <color_fragment>')
      .replace('vec3(0.62, 0.72, 1.0) * rf * ru * 0.32', 'vec3(0.80, 0.72, 0.62) * rf * ru * 0.06')
      .replace('uSunCol * aRim * 0.32', 'uSunCol * aRim * 0.10');
    let tail = '\n  if (uDis > 0.0) totalEmissiveRadiance += diffuseColor.rgb * 0.35;'; // no black insides while she is open
    if (linen) tail += `
  { vec3 wv = normalize(vViewPosition);
    float edge = 1.0 - abs(dot(normal, wv));
    diffuseColor.a = clamp(diffuseColor.a * mix(1.12, 1.42, smoothstep(0.1, 0.85, edge)), 0.0, 0.97);
    #if NUM_DIR_LIGHTS > 0
      float back = pow(max(dot(directionalLights[0].direction, -wv), 0.0), 3.0);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.74, 0.40) * back * 0.35;
    #endif
  }`;
    // linen wound round the head (the top of the bust's part of the atlas): crossing bands with a dark edge each
    if (skin) f = f.replace('#include <map_fragment>', `#include <map_fragment>
  #ifdef USE_MAP
  { vec2 q = vMapUv;
    float head = step(0.5, q.x) * (1.0 - smoothstep(0.112, 0.124, q.y));
    if (head > 0.0) {
      float a = q.y * 58.0 + (q.x - 0.75) * 6.0 + 0.45 * sin(q.x * 31.0), b = q.y * 31.0 - (q.x - 0.75) * 17.0 + 0.3 * sin(q.x * 23.0 + 2.0);
      float near = clamp(1.6 - 3.0 * fwidth(a), 0.0, 1.0);
      float edge = pow(abs(cos(a * 3.14159)), 14.0) * 0.20 + pow(abs(cos(b * 3.14159)), 30.0) * 0.09;
      // wound over, the painted eyes and mouth are only dents under the cloth
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.53, 0.39), 0.65);
      diffuseColor.rgb *= 1.0 + near * ((fract(a) - 0.5) * 0.13 - edge);
    } }
  #endif`);
    sh.fragmentShader = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + tail);
  };
  m.onBeforeCompile = m.userData.wifeHook;
  m.customProgramCacheKey = () => key + (linen ? '|wifeL' : skin ? '|wifeS' : '|wife');
  m.needsUpdate = true;
}

const LOOPS = new Set(['rest', 'stalk', 'hunt', 'pacing']);
/** the keys are 30 a second; straight lines between them turn every corner in one frame, so go through them on a curve */
function spline(tr, n, clip) {
  const T = tr.times, V = tr.values.slice(), N = T.length, out = new Array(n).fill(0), loop = LOOPS.has(clip);
  if (n === 4) for (let k = 1; k < N; k++) { // one hemisphere all the way
    let d = 0; for (let a = 0; a < 4; a++) d += V[k * 4 + a] * V[(k - 1) * 4 + a];
    if (d < 0) for (let a = 0; a < 4; a++) V[k * 4 + a] *= -1;
  }
  let sign = 1;
  if (n === 4 && loop) { let d = 0; for (let a = 0; a < 4; a++) d += V[a] * V[(N - 1) * 4 + a]; sign = d < 0 ? -1 : 1; }
  // slope at each key; a loop's last key is its first, so the slope there looks across the seam
  const M = new Float32Array(N * n);
  for (let k = 0; k < N; k++) for (let a = 0; a < n; a++) {
    let lo = k - 1, hi = k + 1, vlo, vhi, tlo, thi;
    if (lo < 0) { if (loop && N > 2) { vlo = V[(N - 2) * n + a] * sign; tlo = T[0] - (T[N - 1] - T[N - 2]); } else { vlo = V[a]; tlo = T[0]; } } else { vlo = V[lo * n + a]; tlo = T[lo]; }
    if (hi >= N) { if (loop && N > 2) { vhi = V[n + a] * sign; thi = T[N - 1] + (T[1] - T[0]); } else { vhi = V[k * n + a]; thi = T[k]; } } else { vhi = V[hi * n + a]; thi = T[hi]; }
    // never swing past a key: where the motion turns or stops, the curve turns or stops with it
    const at = V[k * n + a], d0 = (at - vlo) / (T[k] - tlo || 1), d1 = (vhi - at) / (thi - T[k] || 1), m = (vhi - vlo) / (thi - tlo || 1);
    M[k * n + a] = d0 * d1 <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(d0), 3 * Math.abs(d1));
  }
  let k = 0;
  return (t) => {
    if (N < 2 || t <= T[0]) { for (let a = 0; a < n; a++) out[a] = V[a]; return out; }
    if (t >= T[N - 1]) { for (let a = 0; a < n; a++) out[a] = V[(N - 1) * n + a]; return out; }
    if (t < T[k] || k > N - 2) k = 0;
    while (t > T[k + 1]) k++;
    const h = T[k + 1] - T[k], u = (t - T[k]) / h, u2 = u * u, u3 = u2 * u;
    for (let a = 0; a < n; a++) out[a] = (2 * u3 - 3 * u2 + 1) * V[k * n + a] + (u3 - 2 * u2 + u) * h * M[k * n + a] + (3 * u2 - 2 * u3) * V[(k + 1) * n + a] + (u3 - u2) * h * M[(k + 1) * n + a];
    return out;
  };
}

/**
 * A stalk's two edges were weighted each on its own: where neighbouring skirt chains part (over a knee) one edge went with
 * each, and a 2 cm straw opened into a 20 cm flat sheet. Both sides of every joint now move as one (once per geometry).
 */
function bindAcross(g) {
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, ix = g.index;
  if (!ix || !si || g.userData.wifeBound) return;
  g.userData.wifeBound = true;
  const up = Int32Array.from({ length: pos.count }, (_, i) => i), a = new V3(), b = new V3();
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  g.computeBoundingBox();
  const box = g.boundingBox, unit = 2.5 / (box.max.y - box.min.y); // positions are packed; the straw stands about 2.5 m
  for (let t = 0; t < ix.count; t += 3) for (let e = 0; e < 3; e++) {
    const i = ix.getX(t + e), j = ix.getX(t + ((e + 1) % 3));
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, j);
    if (Math.abs(a.y - b.y) * unit < 0.007 && a.distanceTo(b) * unit < 0.045) up[find(j)] = find(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const k = find(i);
    if (k === i) continue;
    si.setXYZW(i, si.getX(k), si.getY(k), si.getZ(k), si.getW(k));
    sw.setXYZW(i, sw.getX(k), sw.getY(k), sw.getZ(k), sw.getW(k));
  }
  si.needsUpdate = sw.needsUpdate = true;
}

/** every stalk its own shade, so a bunched sheaf still reads as straws and not as one folded surface (once per geometry) */
function shadeStalks(g) {
  const col = g.attributes.color, ix = g.index;
  if (!col || !ix || g.userData.wifeShaded) return;
  g.userData.wifeShaded = true;
  const up = Int32Array.from({ length: col.count }, (_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < ix.count; t += 3) { const a = find(ix.getX(t)); up[find(ix.getX(t + 1))] = a; up[find(ix.getX(t + 2))] = a; }
  for (let i = 0; i < col.count; i++) {
    const h = Math.sin(find(i) * 12.9898) * 43758.5453, r = h - Math.floor(h), k = 0.42 + 0.58 * Math.sqrt(r);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k * (0.93 + 0.07 * r), col.getZ(i) * k * (0.85 + 0.15 * r));
  }
  col.needsUpdate = true;
}

/** 1 on whatever the scythe bone carries: it breaks up with the hand, not by its own height (once per geometry) */
function markStaff(o) {
  const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  if (!si || g.attributes.aStaff) return;
  const staff = o.skeleton.bones.findIndex((b) => b.name === 'scythe'), a = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === staff && sw.getComponent(i, k) > 0.5) a[i] = 1;
  g.setAttribute('aStaff', new THREE.BufferAttribute(a, 1));
}

/** one draw call of straw and threads that leave from all over her, the top first */
function makeBurst(meshes, u) {
  const N = 700, from = new Float32Array(N * 3), rnd = new Float32Array(N * 4), v = new V3();
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const src = meshes.filter((o) => /straw_lod2|solid_lod2|cloth_lod2/.test(o.name));
  for (let i = 0; i < N; i++) {
    const o = src[i % (src.length || 1)];
    if (o) { v.fromBufferAttribute(o.geometry.attributes.position, (r() * o.geometry.attributes.position.count) | 0); o.localToWorld(v); }
    else v.set((r() - 0.5) * 0.5, r() * 3.1, (r() - 0.5) * 0.5);
    if (Math.abs(v.x) > 0.6 || v.y > 3.4 || v.y < 0) v.set((r() - 0.5) * 0.4, r() * 3.0, (r() - 0.5) * 0.4); // the scythe stays where her body is
    v.toArray(from, i * 3); rnd.set([r(), r(), r(), r()], i * 4);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.09, 0, -0.006, -0.09, 0, 0.006, 0.09, 0, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 3)); g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
  g.instanceCount = N;
  const m = new THREE.MeshLambertMaterial({ color: 0xe8bd5e, emissive: 0x6e5320, side: THREE.DoubleSide });
  m.name = 'wife_burst';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDis = u.uDis;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aFrom; attribute vec4 aRnd; uniform float uDis;')
      .replace('#include <begin_vertex>', `
  float born = max(0.0, (1.12 - 0.19 * aFrom.y + (aRnd.x - 0.45) * 0.25 - 0.4) / 1.05);
  float a = (uDis - born) * 2.4;
  float live = step(0.0, a); a = max(a, 0.0);
  float spin = aRnd.w * 6.28 + a * (aRnd.y - 0.5) * 8.0;
  vec3 q = position * live * (0.6 + aRnd.z);
  q.xy = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * q.xy;
  q.xz = mat2(cos(spin * 0.7), sin(spin * 0.7), -sin(spin * 0.7), cos(spin * 0.7)) * q.xz;
  vec3 transformed = aFrom + q;
  transformed.x += (aRnd.y - 0.5) * 0.8 * a + 0.22 * a * a + 0.06 * sin(a * 5.0 + aRnd.x * 6.0);
  transformed.z += (aRnd.z - 0.5) * 0.8 * a;
  transformed.y = max(0.015, transformed.y + 0.35 * aRnd.w * a - (0.35 + 0.6 * aRnd.x) * a * a);`);
  };
  const mesh = new THREE.Mesh(g, m); mesh.name = 'wife_burst'; mesh.frustumCulled = false; mesh.visible = false;
  Object.defineProperty(mesh, 'castShadow', { get: () => false, set() {} }); // its shape only exists in the colour pass
  return mesh;
}

export function createWifeRig(scene) {
  const root = new THREE.Group(); root.name = 'noonwife_model'; root.add(scene);
  const anims = scene.userData.animations || [];
  let data = null; const meshes = [], mats = [], bones = [], copies = new Map();
  scene.traverse((o) => {
    if (o.userData.wife) data = JSON.parse(o.userData.wife);
    if (o.isBone) bones.push(o); // traverse order: parents first
    if (o.isMesh) {
      o.frustumCulled = false; meshes.push(o);
      let m = copies.get(o.material);
      if (!m) { m = o.material.clone(); copies.set(o.material, m); if (/linen/.test(m.name)) { m.transparent = true; m.depthWrite = true; }
        // the inner sheaf is straw in the shade of the straw
        if (/straw_inner/.test(m.name)) { m.color.setRGB(m.color.r * 0.5, m.color.g * 0.52, m.color.b * 0.5); m.roughness = 1; }
        if (/wife_straw$/.test(m.name)) m.color.setRGB(m.color.r * 1.34, m.color.g * 1.41, m.color.b * 1.37); // gives back what the shading takes; golden
        mats.push(m); }
      o.material = m;
      if (/straw_lod/.test(o.name)) { bindAcross(o.geometry); shadeStalks(o.geometry); }
    }
  });
  if (!data) throw new Error('wifeRig: no rig data in the model');
  root.updateMatrixWorld(true);
  const lodOf = (o) => +((/_lod(\d)/.exec(o.name) || /_lod(\d)/.exec(o.parent.name) || [0, 0])[1]);
  const lodSets = [0, 1, 2].map((l) => meshes.filter((o) => lodOf(o) === l));
  const uni = { uDis: { value: 0 }, uBase: { value: 0 }, uHand: { value: 0 }, uMid: { value: new THREE.Vector2() } };

  // ---- skeleton
  const n = bones.length, index = new Map(bones.map((b, i) => [b.name, i]));
  const at = (name) => { const i = index.get(name); if (i === undefined) throw new Error('wifeRig: no bone ' + name); return i; };
  const parent = bones.map((b) => (b.parent?.isBone ? index.get(b.parent.name) : -1));
  const isChain = bones.map((b) => /^(skirt|veil|shawl|ribbon)\d/.test(b.name));
  const body = []; for (let i = 0; i < n; i++) if (!isChain[i]) body.push(i);
  const restQ = bones.map((b) => b.quaternion.clone()), restP = bones.map((b) => b.position.clone());
  const restMQ = [];
  for (let i = 0; i < n; i++) restMQ.push(parent[i] < 0 ? restQ[i].clone() : restMQ[parent[i]].clone().multiply(restQ[i]));
  const qL = restQ.map((q) => q.clone()), pL = restP.map((p) => p.clone()); // the pose being built
  const qM = restQ.map(() => new Q()), pM = restP.map(() => new V3());
  const outQ = restQ.map((q) => q.clone()), outP = restP.map((p) => p.clone()); // last blended clip pose
  const offQ = restQ.map(() => new Q()), offP = restP.map(() => new V3());
  const HIPS = at('hips'), HEAD = at('head'), NECK = at('neck2'), HAND = at('handR');
  for (const o of meshes) markStaff(o);
  const posed = [HIPS, at('scythe'), at('root')];
  const headRestInv = restMQ[HEAD].clone().invert();

  // ---- clips: an interpolant per track
  const clips = {};
  for (const c of anims) {
    const q = [], p = [];
    for (const tr of c.tracks) {
      const k = tr.name.lastIndexOf('.'), i = index.get(tr.name.slice(0, k)), prop = tr.name.slice(k + 1);
      if (i === undefined || isChain[i]) continue;
      if (prop === 'quaternion') q.push([i, spline(tr, 4, c.name)]);
      else if (prop === 'position' && posed.includes(i)) p.push([i, spline(tr, 3, c.name)]);
    }
    clips[c.name] = { q, p, dur: c.duration };
  }
  for (const k of ['rest', 'stalk', 'hunt', 'pacing', 'sweep', 'stagger', 'bow']) if (!clips[k]) throw new Error('wifeRig: no clip ' + k);
  const tq = new Q(), tq2 = new Q(), tq3 = new Q(), v1 = new V3(), v2 = new V3(), v3 = new V3(), v4 = new V3(), axis = new V3();
  /** blend the clip at time t into qL/pL with weight w (w = 1 replaces) */
  function sample(name, t, w) {
    const c = clips[name];
    for (let k = 0; k < c.q.length; k++) { const i = c.q[k][0]; tq.fromArray(c.q[k][1](t)).normalize(); if (w >= 1) qL[i].copy(tq); else mix(i, tq, w, name); }
    for (let k = 0; k < c.p.length; k++) { const i = c.p[k][0]; v1.fromArray(c.p[k][1](t)); if (w >= 1) pL[i].copy(v1); else pL[i].lerp(v1, w); }
  }
  // Her right hand on the staff stands half a turn apart in the walk and the hunt: the shortest way between them changes
  // sides from step to step. So the way once taken is kept while the two are near opposite.
  const ways = {};
  function mix(i, to, w, name) {
    const way = (ways[name] ||= new Int8Array(n)), a = qL[i];
    let d = a.dot(to);
    if (!way[i] || Math.abs(d) > 0.5 || S.fresh) way[i] = d < 0 ? -1 : 1;
    const s = way[i];
    d = clamp(d * s, -0.9999, 1);
    const th = Math.acos(d), st = Math.sin(th);
    const u = st > 1e-4 ? Math.sin((1 - w) * th) / st : 1 - w, v = (st > 1e-4 ? Math.sin(w * th) / st : w) * s;
    a.set(a.x * u + to.x * v, a.y * u + to.y * v, a.z * u + to.z * v, a.w * u + to.w * v).normalize();
  }
  function fk() {
    for (let k = 0; k < body.length; k++) {
      const i = body[k], a = parent[i];
      if (a < 0) { qM[i].copy(qL[i]); pM[i].copy(pL[i]); } else { qM[i].multiplyQuaternions(qM[a], qL[i]); pM[i].copy(pL[i]).applyQuaternion(qM[a]).add(pM[a]); }
    }
  }
  /** turn bone i by the model-space rotation r */
  function turnBone(i, r) {
    const a = parent[i];
    tq2.copy(qM[a]).invert().multiply(tq3.copy(r).multiply(qM[a]));
    qL[i].premultiply(tq2);
  }

  // ---- feet
  const feet = ['L', 'R'].map((s, k) => ({
    hip: at('thigh' + s), knee: at('shin' + s), foot: at('foot' + s), par: k * 0.5,
    lock: new V3(), off: new V3(), vel: new V3(), was: new V3(), out: new V3(), from: new V3(), goal: new V3(), world: new V3(), footQ: new Q(),
    locked: false, step: -1, u: 0, lifted: false, gy: 0, stance: true, swung: false,
  }));
  const leg = (f) => ({ a: v1.copy(restP[f.knee]).length(), b: v2.copy(restP[f.foot]).length() });
  const LEG = leg(feet[0]);
  const restHipInv = feet.map((f) => restMQ[f.hip].clone().invert());
  feet.forEach((f, k) => { f.side = k; });
  let drop = 0;

  // ---- chains
  // where each skirt joint sits at rest, upright: x and z from the hips, y over the ground
  const skirtDefs = data.chains.map((c) => {
    if (!c.radial) return c;
    const M = bones[at(c.anchor)].matrixWorld, H = bones[HIPS].matrixWorld.elements, q = new V3();
    return { ...c, rest: c.pts.map((p) => { q.fromArray(p).applyMatrix4(M); return [q.x - H[12], q.y, q.z - H[14]]; }) };
  });
  const sim = createChains(skirtDefs, { rings: data.rings, up: 1, ground: 0 });
  const chainBones = data.chains.map((c) => c.bones.map(at));
  const anchors = {}; for (const c of data.chains) anchors[c.anchor] = bones[at(c.anchor)].matrixWorld.elements;
  const CAPS = [['thighL', 'shinL', 0.095, 1], ['shinL', 'footL', 0.075, 1], ['footL', 'toeL', 0.06, 1], ['thighR', 'shinR', 0.095, 1], ['shinR', 'footR', 0.075, 1], ['footR', 'toeR', 0.06, 1],
    ['upper_armL', 'forearmL', 0.07, 0], ['forearmL', 'handL', 0.05, 0], ['upper_armR', 'forearmR', 0.07, 0], ['forearmR', 'handR', 0.05, 0],
    ['hips', 'spine2', 0.13, 0], ['spine2', 'neck1', 0.15, 0], ['neck1', 'head', 0.09, 0], ['upper_armL', 'upper_armR', 0.09, 0]].map(([a, b, r, l]) => [bones[at(a)], bones[at(b)], r, l]);
  const hang = { x: 0, z: 0, sin: 0, cos: 1 };
  const frame = { hang, anchors, caps: CAPS.map(([, , r, l]) => [0, 0, 0, 0, 0, 0, r, l]), center: new Float64Array(3), wave: 0, phase: 0, ground: 0 };
  const cq = new Q(), pq = new Q(), cp = new V3(), cs = new V3();

  const burst = makeBurst(meshes, uni); root.add(burst);

  // ---- state
  const S = { mode: '', offT: 1, offDur: 0.3, phase: 0, speed: 0, dir: 1, walk: 0, hunt: 0, restT: 0, lookY: 0, lookP: 0, fresh: true, breakT: 0 };
  const last = new V3();

  function choosePose(dt, c) {
    const mode = c.mode || 'loco';
    const change = mode !== S.mode;
    if (mode === 'loco' || mode === 'pace') {
      S.restT = (S.restT + dt) % clips.rest.dur;
      S.walk = damp(S.walk, smooth((S.speed - 0.06) / 0.45), 8, dt);
      S.hunt = damp(S.hunt, mode === 'pace' ? 0 : smooth((S.speed - 1.35) / 2.3), 6, dt);
      if (mode === 'pace') sample('pacing', frac(S.phase) * clips.pacing.dur, 1);
      else {
        sample('rest', S.restT, 1);
        if (S.walk > 0.001) {
          sample('stalk', frac(S.phase) * clips.stalk.dur, S.walk);
          if (S.hunt > 0.001) sample('hunt', frac(S.phase) * clips.hunt.dur, S.walk * S.hunt);
        }
      }
    } else sample(mode, clamp(c.clipT || 0, 0, clips[mode].dur - 1e-3), 1);
    // a change of clip: carry the difference and let it die away (no pop, no crossfade of two moving things)
    if (change) {
      if (S.mode) for (let k = 0; k < body.length; k++) { const i = body[k]; offQ[i].copy(qL[i]).invert().premultiply(outQ[i]); offP[i].subVectors(outP[i], pL[i]); }
      S.offT = S.mode ? 0 : 1; S.offDur = BLEND[mode] || 0.25; S.mode = mode;
    }
    S.offT = Math.min(1, S.offT + dt / S.offDur);
    const w = 1 - smooth(S.offT);
    for (let k = 0; k < body.length; k++) {
      const i = body[k];
      if (w > 0) { tq.identity().slerp(offQ[i], w); qL[i].premultiply(tq); pL[i].addScaledVector(offP[i], w); }
      outQ[i].copy(qL[i]); outP[i].copy(pL[i]);
    }
  }

  function look(dt, c) {
    const weight = S.mode === 'loco' || S.mode === 'pace' ? 1 : S.mode === 'bow' ? 0 : 0.35;
    v1.set(0, 0, 1).applyQuaternion(tq.multiplyQuaternions(qM[HEAD], headRestInv));
    const yaw = Math.atan2(v1.x, v1.z), pitch = Math.asin(clamp(v1.y, -1, 1));
    const wantY = (clamp(c.headYaw || 0, -1.15, 1.15) - yaw) * weight, wantP = (clamp(c.headTilt || 0, -0.35, 0.35) - pitch) * weight;
    S.lookY = S.fresh ? wantY : damp(S.lookY, wantY, 5, dt); S.lookP = S.fresh ? wantP : damp(S.lookP, wantP, 5, dt);
    const a = yaw + S.lookY;
    axis.set(-Math.cos(a), 0, Math.sin(a)); // the head's right: a positive turn about it lifts the face
    for (const i of [NECK, HEAD]) {
      tq.setFromAxisAngle(UP, S.lookY * 0.5);
      turnBone(i, tq);
      tq.setFromAxisAngle(axis, S.lookP * 0.5);
      turnBone(i, tq);
      fk();
    }
  }

  function planFeet(dt, c) {
    const yaw = root.rotation.y, sy = Math.sin(yaw), cy = Math.cos(yaw), moving = S.speed > 0.12;
    const T = (c.clipT || 0) - SWEEP.pre, duty = S.mode === 'pace' ? 0.6 : 0.6 - 0.26 * S.hunt;
    let need = 0, stepping = feet[0].step >= 0 || feet[1].step >= 0;
    for (let k = 0; k < 2; k++) {
      const f = feet[k], p = pM[f.foot];
      // the clip's foot, in the world
      const x = root.position.x + cy * p.x + sy * p.z, z = root.position.z - sy * p.x + cy * p.z;
      f.goal.set(x, 0, z);
      if (S.fresh) f.was.copy(f.goal);
      let lift = 0;
      let stance = true;
      if (S.mode === 'stagger') { // the right foot reaches back first, then the left passes it
        const w = STUMBLE[k === 1 ? 0 : 1];
        stance = !(T + SWEEP.pre - 0.3 > w[0] && T + SWEEP.pre - 0.3 < w[1]);
        const u = clamp((T + SWEEP.pre - 0.3 - w[0]) / (w[1] - w[0]), 0, 1);
        if (!stance) {
          if (f.locked) { f.locked = false; f.from.copy(f.lock); }
          // behind the body it lands: a little further back than the clip's own stance for the first step
          f.goal.x -= sy * (k === 1 ? 0.3 : 0.05); f.goal.z -= cy * (k === 1 ? 0.3 : 0.05);
          f.out.lerpVectors(f.from, f.goal, smooth(u)); lift = Math.sin(Math.PI * u) * 0.12;
          f.step = -1; f.off.set(0, 0, 0); f.swung = true;
        } else if (f.swung) { f.swung = false; f.lock.copy(f.out); f.locked = true; }
      }
      if (S.mode === 'loco' || S.mode === 'pace') {
        // a foot that has left the ground stays up until its next landing, however the duty shifts as she speeds up or slows
        const u = frac(S.phase * S.dir - f.par * S.dir);
        if (!moving || u < f.u - 0.5 || S.fresh) f.lifted = false;
        if (moving && u >= duty) f.lifted = true;
        f.u = u; stance = !moving || !f.lifted;
      }
      else if (S.mode === 'sweep') stance = k === 0 ? !(T > 0.78 && T < 1.01) : !(T > 0.15 && T < 0.55) && !(T > 0.92 && T < 1.23);
      if (S.fresh) { f.lock.copy(f.goal); f.locked = stance; f.step = -1; f.off.set(0, 0, 0); f.vel.set(0, 0, 0); f.out.copy(f.goal); }
      if (S.mode === 'stagger' && !stance) { /* placed above */ } else if (f.step >= 0) { // a step on the spot: after a turn, or when the clip has left the foot behind
        f.step = Math.min(1, f.step + dt / 0.32);
        const s = smooth(f.step);
        f.out.lerpVectors(f.from, f.goal, s); lift = Math.sin(Math.PI * f.step) * 0.11;
        if (f.step >= 1) { f.step = -1; f.lock.copy(f.out); f.locked = true; f.off.set(0, 0, 0); }
      } else if (stance) {
        if (!f.locked) { f.lock.copy(f.out); f.locked = true; }
        f.out.copy(f.lock);
        const limit = moving || S.mode === 'sweep' ? 0.55 : 0.2;
        if (S.mode !== 'stagger' && f.lock.distanceTo(f.goal) > limit && !stepping) { f.step = 0; f.from.copy(f.lock); stepping = true; }
      } else {
        if (f.locked) { f.locked = false; f.off.subVectors(f.lock, f.was); f.vel.subVectors(f.was, f.goal).divideScalar(dt); }
        else { // a critically damped spring, exact for this frame's length
          const w = 34, e = Math.exp(-w * dt);
          v3.copy(f.vel).addScaledVector(f.off, w);
          f.vel.addScaledVector(v3, -w * dt).multiplyScalar(e);
          f.off.addScaledVector(v3, dt).multiplyScalar(e);
        }
        f.out.addVectors(f.goal, f.off);
      }
      f.was.copy(f.goal);
      f.stance = stance && f.step < 0;
      // ground under it, relative to where she stands
      const g = c.ground ? c.ground(f.out.x, f.out.z) - root.position.y : 0;
      f.gy = S.fresh ? g : damp(f.gy, g, f.stance ? 40 : 15, dt);
      // back into model space
      const dx = f.out.x - root.position.x, dz = f.out.z - root.position.z;
      f.world.set(cy * dx - sy * dz, p.y + f.gy + lift, sy * dx + cy * dz);
      // how far the hips must come down for this leg to reach
      const H = pM[f.hip], h = Math.hypot(f.world.x - H.x, f.world.z - H.z), R = (LEG.a + LEG.b) * 0.982;
      need = Math.min(need, f.world.y + Math.sqrt(Math.max(0, R * R - h * h)) - H.y);
      if (f.gy < need) need = f.gy;
    }
    need = Math.max(need, -0.5);
    drop = S.fresh ? need : damp(drop, need, need < drop ? 30 : 6, dt);
    if (Math.abs(drop) > 1e-4) { v1.set(0, drop, 0).applyQuaternion(tq.copy(qM[parent[HIPS]]).invert()); pL[HIPS].add(v1); }
  }

  function solveLeg(f) {
    f.footQ.copy(qM[f.foot]);
    const H = pM[f.hip], K = pM[f.knee], E = pM[f.foot], T = f.world;
    const a = v1.subVectors(K, H).length(), b = v2.subVectors(E, K).length();
    // the knee never locks straight: close to full reach the leg yields softly, so it cannot snap
    let d = Math.max(v3.subVectors(T, H).length(), Math.abs(a - b) + 1e-3);
    const soft = (a + b) * 0.99, give = (a + b) * 0.007;
    if (d > soft) d = soft + give * Math.tanh((d - soft) / give);
    // knee bend for this distance, then swing the whole leg on to the target
    // bend in the plane the clip gives, steadied by the leg's own sideways axis when the leg is nearly straight
    axis.crossVectors(v1, v2).divideScalar(a * b);
    axis.addScaledVector(v4.set(1, 0, 0).applyQuaternion(tq.multiplyQuaternions(qM[f.hip], restHipInv[f.side])), 0.04);
    axis.normalize();
    const now = Math.acos(clamp(v1.dot(v2) / (a * b), -1, 1));
    const want = Math.acos(clamp((d * d - a * a - b * b) / (2 * a * b), -1, 1));
    tq.setFromAxisAngle(axis, want - now);
    turnBone(f.knee, tq);
    v2.applyQuaternion(tq);
    v4.addVectors(v1, v2).normalize();
    tq.setFromUnitVectors(v4, v3.normalize());
    turnBone(f.hip, tq);
    fk();
    qL[f.foot].copy(tq2.copy(qM[f.knee]).invert()).multiply(f.footQ);
  }

  function writeBones() {
    for (let k = 0; k < body.length; k++) { const i = body[k]; bones[i].quaternion.copy(qL[i]); bones[i].position.copy(pL[i]); }
  }

  function chains(dt, c) {
    root.updateMatrixWorld(true);
    for (let k = 0; k < CAPS.length; k++) {
      const [a, b] = CAPS[k], o = frame.caps[k], A = a.matrixWorld.elements, B = b.matrixWorld.elements;
      o[0] = A[12]; o[1] = A[13]; o[2] = A[14]; o[3] = B[12]; o[4] = B[13]; o[5] = B[14];
    }
    const h = bones[HIPS].matrixWorld.elements;
    frame.center[0] = h[12]; frame.center[1] = h[13]; frame.center[2] = h[14];
    frame.ground = root.position.y; frame.phase = frac(S.phase); frame.wave = S.walk * 0.9;
    hang.x = h[12]; hang.z = h[14]; hang.sin = Math.sin(root.rotation.y); hang.cos = Math.cos(root.rotation.y);
    sim.step(dt, frame);
    for (let ci = 0; ci < chainBones.length; ci++) {
      const list = chainBones[ci], p = sim.chains[ci].p;
      bones[parent[list[0]]].matrixWorld.decompose(cp, pq, cs);
      for (let j = 0; j < list.length; j++) {
        const i = list[j], bone = bones[i];
        v1.set(p[j * 3 + 3] - p[j * 3], p[j * 3 + 4] - p[j * 3 + 1], p[j * 3 + 5] - p[j * 3 + 2]).normalize();
        cq.multiplyQuaternions(pq, restQ[i]);
        v2.copy(UP).applyQuaternion(cq);
        cq.premultiply(tq.setFromUnitVectors(v2, v1));
        bone.quaternion.copy(tq2.copy(pq).invert()).multiply(cq);
        pq.copy(cq);
      }
    }
  }

  const rig = {
    root, kind: 'noonwife', height: 3.2, lods: { hi: lodSets[0], mid: lodSets[1], lo: lodSets[2] }, materials: mats, clothMats: [],
    parts: { body: scene, head: bones[HEAD], shell: null, core: null, corona: null }, real: true, hasSkeleton: true, mixer: null, actions: {}, lod: 0,
    eyeLocal: new V3(0, 3.02, 0.08), bones, feet, state: S, sim,
    setLod(l) {
      rig.lod = l;
      const k = lodSets[l]?.length ? l : 0;
      for (let i = 0; i < 3; i++) for (const o of lodSets[i]) o.visible = i === k;
    },
    setFade(a) { uni.uDis.value = 1 - a; },
    play() {},
    tick(dt, t, c) {
      if (!(dt > 0)) return;
      for (let i = 0; i < mats.length; i++) hook(mats[i], uni);
      // how fast she really moves over the ground, along the way she faces
      const x = root.position.x, z = root.position.z, step = Math.hypot(x - last.x, z - last.z);
      if (S.fresh || step > 1.2) { S.fresh = true; S.speed = 0; S.walk = 0; S.hunt = 0; sim.reset(); }
      else {
        const along = (x - last.x) * Math.sin(root.rotation.y) + (z - last.z) * Math.cos(root.rotation.y);
        const stride = S.mode === 'pace' ? data.stride.pacing : data.stride.stalk + (data.stride.hunt - data.stride.stalk) * S.hunt;
        if (Math.abs(along) > 1e-5) S.dir = along < 0 ? -1 : 1;
        S.phase = frac(S.phase + (Math.sign(along) || 0) * step / stride);
        S.speed = damp(S.speed, step / dt, 12, dt);
      }
      last.set(x, 0, z);
      uni.uHand.value = bones[HAND].matrixWorld.elements[13]; // last frame's: she is nearly still as she goes
      uni.uDis.value = c.dissolve || 0; uni.uBase.value = root.position.y; uni.uMid.value.set(x, z);

      for (let i = 0; i < n; i++) if (!isChain[i]) { qL[i].copy(restQ[i]); pL[i].copy(restP[i]); }
      choosePose(dt, c);
      fk();
      look(dt, c);
      planFeet(dt, c);
      fk();
      solveLeg(feet[0]); solveLeg(feet[1]);
      writeBones();
      if (rig.lod < 2) chains(dt, c);

      const d = uni.uDis.value;
      burst.visible = d > 0;
      if (d > 0.999) for (let i = 0; i < meshes.length; i++) meshes[i].visible = false;
      else if (S.gone) rig.setLod(rig.lod);
      S.gone = d > 0.999;
      // the world's shadow pass draws whatever is on layer 3 and knows nothing of the discard: take her off it early
      for (let i = 0; i < meshes.length; i++) { meshes[i].castShadow = d < 0.25; if (d >= 0.25) meshes[i].layers.disable(3); }
      S.fresh = false;
    },
    reset() {
      S.fresh = true; S.mode = ''; S.phase = 0; S.speed = 0; S.walk = 0; S.hunt = 0; S.gone = false; drop = 0;
      uni.uDis.value = 0; burst.visible = false; sim.reset();
      for (let i = 0; i < n; i++) { bones[i].quaternion.copy(restQ[i]); bones[i].position.copy(restP[i]); }
      rig.setLod(rig.lod);
    },
    dispose() { mats.forEach((m) => m.dispose()); burst.geometry.dispose(); burst.material.dispose(); },
  };
  rig.setLod(0);
  return rig;
}
