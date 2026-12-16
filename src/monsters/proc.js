import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchCloth, setClothTime, makeGlarekinShell, makeGlarekinCore } from './shaders.js';
import { radialTexture, clamp, smoothstep } from './util.js';

/**
 * Procedural placeholder rigs (used when public/assets/<id>/ has no model) + static-GLB procedural motion.
 * Strong silhouettes first (ART_BIBLE s1):
 *   noonwife = very tall thin column + crescent blade   hollow_saint = praying bell + broken halo + long fingers
 *   glarekin = low prism head + corona                  king_in_yellow = ragged banner on a pole, pale oval mask
 * Rig shape: { root, kind, height, setLod(0..2), setFade(a), tick(dt,t,ctl), materials, parts, reset(), dispose() }
 * Origin at feet, +Z forward.
 */
const _mtx = new THREE.Matrix4();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _e1 = new THREE.Euler();

const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
};
const shadowFlags = (root, cast = true) => root.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = true; } });
function finish(rig) {
  rig.setLod = (l) => { rig.lod = l; rig.lods.hi.visible = l === 0 || l === 1; rig.lods.lo.visible = l >= 2; if (rig.lods.details) rig.lods.details.visible = l === 0; };
  rig.setFade = rig.setFade || (() => {});
  rig.reset = rig.reset || (() => {});
  rig.dispose = () => { rig.root.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); } }); rig.materials.forEach((m) => m.dispose?.()); };
  rig.setLod(0); return rig;
}
const mergeAll = (gs) => { const r = mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g))); gs.forEach((g) => g.dispose()); return r; };
let _glowTex = null; export const glowTex = () => (_glowTex ||= radialTexture(32, [255, 240, 200], 2.2));

// ---------------------------------------------------------------- Noonwife
export function buildNoonwife() {
  const root = new THREE.Group(); root.name = 'noonwife_proc';
  const hi = new THREE.Group(), lo = new THREE.Group(), details = new THREE.Group(); hi.add(details); root.add(hi, lo);
  const dress = patchCloth(new THREE.MeshStandardMaterial({ color: 0xe9e4d4, roughness: 0.92, side: THREE.DoubleSide, transparent: false }), { hem: 2.4, height: 3.2, sway: 0.11 });
  const veilMat = new THREE.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffd58a, emissiveIntensity: 0.9, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9d3c3, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xd8dde0, metalness: 0.85, roughness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a36, roughness: 0.7 });
  const pts = [[0.66, 0], [0.6, 0.35], [0.44, 0.95], [0.27, 1.55], [0.17, 1.95], [0.2, 2.2], [0.25, 2.45], [0.15, 2.65], [0.08, 2.8]].map((p) => new THREE.Vector2(p[0], p[1]));
  add(hi, new THREE.LatheGeometry(pts, 22), dress);
  for (const [y, r, h] of [[0.12, 0.86, 0.7], [0.45, 0.72, 0.8], [0.85, 0.55, 0.8]]) add(details, new THREE.ConeGeometry(r, h, 18, 1, true), dress, 0, y + h / 2 - 0.05, 0).rotation.x = Math.PI;
  const head = new THREE.Group(); head.position.set(0, 2.92, 0); hi.add(head);
  add(head, new THREE.SphereGeometry(0.11, 12, 10), skin, 0, 0, 0.01);
  const veilPts = [[0.19, -0.5], [0.2, -0.25], [0.15, 0.0], [0.13, 0.12], [0.07, 0.2], [0.0, 0.24]].map((p) => new THREE.Vector2(p[0], p[1]));
  const veil = add(head, new THREE.LatheGeometry(veilPts, 14), veilMat, 0, 0, 0); veil.scale.set(1, 1, 1.05);
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(0.26 * s, 2.5, 0); arm.rotation.z = 0.08 * s; hi.add(arm);
    add(arm, new THREE.CylinderGeometry(0.04, 0.035, 1.15, 6), skin, 0, -0.58, 0); add(details, new THREE.BoxGeometry(0.05, 0.22, 0.08), skin, 0.3 * s, 1.26, 0.04);
  }
  const sickle = new THREE.Group(); sickle.position.set(0.52, 1.28, 0.15); sickle.rotation.z = -0.08; hi.add(sickle);
  add(sickle, new THREE.CylinderGeometry(0.022, 0.028, 2.9, 6), wood, 0, 0.35, 0);
  const blade = add(sickle, new THREE.TorusGeometry(0.72, 0.03, 5, 28, Math.PI * 1.15), steel, -0.08, 1.8, 0, 0, 0, Math.PI * 0.42); blade.scale.set(1, 1, 0.35);
  add(lo, new THREE.CylinderGeometry(0.12, 0.55, 2.9, 7), dress, 0, 1.45, 0); add(lo, new THREE.SphereGeometry(0.12, 6, 5), skin, 0, 3.0, 0);
  add(lo, new THREE.TorusGeometry(0.7, 0.04, 4, 10, Math.PI * 1.15), steel, 0.45, 3.0, 0, 0, 0, Math.PI * 0.42);
  shadowFlags(root, true); veil.castShadow = false;
  const rig = { root, kind: 'noonwife', height: 3.2, lods: { hi, lo, details }, materials: [dress, veilMat, skin, steel, wood], parts: { head, veil, sickle, hi }, glowBase: 0.9, _ph: 0 };
  rig.setFade = (a) => { dress.userData.cloth.uDissolve.value = 1 - a; };
  rig.reset = () => {
    dress.userData.cloth.uDissolve.value = 0; veilMat.emissiveIntensity = 0.9;
    head.rotation.set(0, 0, 0); hi.rotation.set(0, 0, 0); hi.position.set(0, 0, 0); sickle.rotation.set(0, 0, -0.08);
  };
  rig.tick = (dt, t, c) => {
    const sw = c.sway ?? 1;
    setClothTime(dress, t, sw);
    dress.userData.cloth.uDissolve.value = c.dissolve || 0;
    head.rotation.y = c.headYaw || 0;
    head.rotation.x = c.headTilt || 0;
    veilMat.emissiveIntensity = rig.glowBase * (c.glow ?? 1) * (c.goggles ? 0.15 : 1);
    veilMat.opacity = 0.6 * (c.goggles ? 0.55 : 1) * (1 - (c.dissolve || 0));

    // Glides without walking: smooth levitation, zero stride bob; still when stared at
    const hover = c.still ? 0 : 0.08 + Math.sin(t * 1.15 + rig._ph) * 0.045 * (0.25 + 0.75 * clamp(sw, 0, 1.5));
    hi.position.y = hover;
    const ap = c.attackPhase;
    const prog = c.attackProgress || 0;
    if (ap === 'windup') {
      hi.rotation.x = -0.22 * prog;
      hi.rotation.z = -0.1 * prog;
      sickle.rotation.x = -1.25 * prog;
      sickle.rotation.y = -0.35 * prog;
      sickle.rotation.z = -0.08 - 0.35 * prog;
    } else if (ap === 'lunge') {
      hi.rotation.x = 0.32;
      hi.rotation.z = 0.18 * (prog - 0.5);
      sickle.rotation.x = -1.25 + 2.35 * prog;
      sickle.rotation.y = -0.9 + 2.2 * prog;
      sickle.rotation.z = -0.4 + 0.9 * prog;
    } else if (ap === 'recover') {
      const k = 1 - prog;
      hi.rotation.x = 0.24 * k + (c.bow || 0) * 0.32;
      hi.rotation.z = 0;
      sickle.rotation.x = 1.1 * k;
      sickle.rotation.y = 1.3 * k;
      sickle.rotation.z = -0.08 + 0.5 * k;
    } else {
      hi.rotation.x = (c.bow || 0) * 0.32 + (c.lurch ? 0.16 : 0);
      hi.rotation.z = c.still ? 0 : Math.sin(t * 0.7) * 0.025 * sw;
      sickle.rotation.x = -(c.sickleRaise || 0) * 1.1;
      sickle.rotation.y = 0;
      sickle.rotation.z = -0.08;
    }
  };
  return finish(rig);
}

// ---------------------------------------------------------------- Hollow Saint
const _saintGeo = new Map();
function saintGeometry(pose) {
  if (_saintGeo.has(pose)) return _saintGeo.get(pose);
  const stone = [], glow = [];
  const put = (arr, g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    _mtx.compose(_v1.set(x, y, z), _q1.setFromEuler(_e1.set(rx, ry, rz)), _v2.set(sx, sy, sz));
    g.applyMatrix4(_mtx); arr.push(g);
  };
  const robe = [[0.72, 0], [0.68, 0.4], [0.52, 1.0], [0.36, 1.55], [0.32, 1.9], [0.24, 2.08], [0.0, 2.1]].map((p) => new THREE.Vector2(p[0], p[1]));
  put(stone, new THREE.LatheGeometry(robe, 14), 0, 0, 0);
  put(stone, new THREE.SphereGeometry(0.36, 10, 7), 0, 1.95, 0, 0, 0, 0, 1.1, 0.5, 0.8);
  const tilt = [0.0, 0.3, -0.25][pose % 3], turn = [0, 0.5, -0.4][pose % 3];
  put(stone, new THREE.SphereGeometry(0.2, 10, 8), 0, 2.28, 0.04, tilt * 0.4, turn, 0, 0.85, 1.12, 0.95);
  put(stone, new THREE.ConeGeometry(0.27, 0.42, 10), 0, 2.46, -0.03, tilt, turn, 0);
  const hx = [0, 0.18, 0.05][pose % 3], hy = [1.62, 1.42, 2.1][pose % 3], hz = [0.5, 0.78, 0.3][pose % 3];
  for (const s of [-1, 1]) {
    const sx = 0.34 * s; const dx = hx * s * 0.6 - sx, dy = hy - 1.9, dz = hz; const len = Math.hypot(dx, dy, dz);
    const g = new THREE.CylinderGeometry(0.075, 0.06, len, 6);
    _q1.setFromUnitVectors(_v1.set(0, 1, 0), _v2.set(dx, dy, dz).normalize());
    _mtx.compose(_v3.set(sx + dx / 2, 1.9 + dy / 2, dz / 2), _q1, _v1.set(1, 1, 1)); g.applyMatrix4(_mtx); stone.push(g);
    for (let i = 0; i < 4; i++) put(stone, new THREE.BoxGeometry(0.022, 0.42, 0.022), hx * s * 0.6 + (i - 1.5) * 0.026, hy + 0.2, hz, -0.1, 0, (i - 1.5) * 0.06 * -s);
  }
  put(stone, new THREE.TorusGeometry(0.5, 0.036, 6, 24, 4.9), 0, 2.32, -0.32, 0, 0, 0.9 + pose);
  put(glow, new THREE.BoxGeometry(0.13, 0.016, 0.02), 0, 2.28, 0.19, 0, turn, 0.2);
  for (let i = 0; i < 5; i++) put(glow, new THREE.BoxGeometry(0.012, 0.3 + (i % 3) * 0.1, 0.012), (i - 2) * 0.13, 0.9 + (i % 2) * 0.35, 0.5 - Math.abs(i - 2) * 0.05, 0.2, 0, (i - 2) * 0.12);
  const geos = { stone: mergeAll(stone), glow: mergeAll(glow) };
  _saintGeo.set(pose, geos); return geos;
}
let _stoneMat = null;
export function buildSaint(pose = 0) {
  const root = new THREE.Group(); root.name = 'hollow_saint_proc'; const hi = new THREE.Group(), lo = new THREE.Group(); root.add(hi, lo);
  const g = saintGeometry(pose); _stoneMat ||= new THREE.MeshStandardMaterial({ color: 0xe0dccb, roughness: 0.92, metalness: 0 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc064 });
  const body = new THREE.Mesh(g.stone, _stoneMat), cracks = new THREE.Mesh(g.glow, glowMat); hi.add(body, cracks);
  add(lo, new THREE.CylinderGeometry(0.28, 0.7, 2.3, 7), _stoneMat, 0, 1.15, 0); add(lo, new THREE.ConeGeometry(0.26, 0.5, 6), _stoneMat, 0, 2.5, 0);
  shadowFlags(root, true); cracks.castShadow = false;
  const rig = { root, kind: 'hollow_saint', height: 2.6, lods: { hi, lo }, materials: [glowMat], parts: { body, cracks }, eyeLocal: new THREE.Vector3(0, 2.28, 0.19) };
  rig.reset = () => { body.rotation.set(0, 0, 0); body.position.set(0, 0, 0); cracks.rotation.set(0, 0, 0); cracks.position.set(0, 0, 0); };
  rig.tick = (dt, t, c) => {
    glowMat.color.setRGB(1.0, 0.72, 0.36).multiplyScalar(0.35 + 0.65 * (c.glow ?? 0));
    if (c.frozen) return; // locked mid-pose when seen or shaded
    const rx = (c.pitch || 0) + (c.microPitch || 0);
    const ry = c.microYaw || 0;
    const rz = (c.lean || 0) + (c.microRoll || 0);
    const by = c.bob || 0;
    body.rotation.set(rx, ry, rz); body.position.y = by;
    cracks.rotation.set(rx, ry, rz); cracks.position.y = by;
  };
  rig.dispose = () => { glowMat.dispose(); };
  return finish(rig);
}

// ---------------------------------------------------------------- Glarekin
let _coronaMat = null;
export function buildGlarekin() {
  const root = new THREE.Group(); root.name = 'glarekin_proc'; const hi = new THREE.Group(), lo = new THREE.Group(); root.add(hi, lo);
  const shell = makeGlarekinShell(), core = makeGlarekinCore();
  const bodyGeo = (() => {
    const gs = [];
    const put = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      _mtx.compose(_v1.set(x, y, z), _q1.setFromEuler(_e1.set(rx, ry, rz)), _v2.set(sx, sy, sz));
      g.applyMatrix4(_mtx); gs.push(g);
    };
    put(new THREE.IcosahedronGeometry(0.34, 0), 0, 0.42, 0, 0, 0, 0, 1, 0.7, 1.45);
    put(new THREE.OctahedronGeometry(0.26, 0), 0, 0.62, 0.55, 0, Math.PI / 4, 0, 0.9, 1.6, 0.9);
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) put(new THREE.CylinderGeometry(0.025, 0.012, 0.5, 4), x * 0.22, 0.22, z * 0.36, 0, 0, x * 0.5);
    return mergeAll(gs);
  })();
  const shellMesh = new THREE.Mesh(bodyGeo, shell); shellMesh.scale.setScalar(1.12); shellMesh.renderOrder = 5;
  const coreMesh = new THREE.Mesh(bodyGeo, core); coreMesh.renderOrder = 4;
  _coronaMat ||= new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff1c0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
  const corona = new THREE.Sprite(_coronaMat.clone()); corona.scale.setScalar(1.4); corona.position.set(0, 0.62, 0.6); corona.renderOrder = 6;
  hi.add(shellMesh, coreMesh, corona);
  add(lo, new THREE.OctahedronGeometry(0.4, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, color: 0 }), 0, 0.5, 0);
  const rig = { root, kind: 'glarekin', height: 1.1, lods: { hi, lo }, materials: [shell, core, corona.material], parts: { shell, core, corona, coreMesh, shellMesh } };
  rig.reset = () => { hi.position.set(0, 0, 0); hi.rotation.set(0, 0, 0); hi.scale.set(1, 1, 1); };
  rig.tick = (dt, t, c) => {
    const u = shell.uniforms; const pulse = c.pulse ?? 1; const jit = c.jitter ?? 0;
    u.uTime.value = t; u.uVis.value = c.vis; u.uGoggle.value = c.goggle; u.uFade.value = c.fade ?? 1;
    u.uPulse.value = pulse; u.uJitter.value = jit;
    core.opacity = clamp(Math.max(c.goggle * 0.9, c.vis * 0.28), 0, 0.9) * (c.fade ?? 1);
    corona.material.opacity = c.vis * (1 - c.goggle * 0.8) * 0.75 * (c.fade ?? 1) * clamp(0.6 + 0.4 * pulse, 0.3, 1.5);
    corona.scale.setScalar(1.25 + 0.45 * pulse);
    const run = c.run || 0;
    const ap = c.attackPhase;
    if (ap === 'windup') {
      hi.position.set((Math.sin(t * 47) * 0.04) * jit, -0.14, 0);
      hi.rotation.set(-0.22, 0, Math.sin(t * 53) * 0.14 * jit);
      hi.scale.set(1.12, 0.78, 1.12);
    } else if (ap === 'pounce') {
      hi.position.set(0, 0.04, 0);
      hi.rotation.set(0.35, 0, 0);
      hi.scale.set(0.92, 1.05, 1.18);
    } else {
      hi.scale.set(1, 1, 1);
      hi.position.y = Math.abs(Math.sin(t * 14)) * 0.08 * run;
      hi.position.x = Math.sin(t * 37 + u.uSeed.value) * 0.05 * jit;
      hi.rotation.z = Math.sin(t * 29 + u.uSeed.value) * 0.16 * (0.3 + jit);
      hi.rotation.y = Math.cos(t * 23) * 0.12 * jit;
      hi.rotation.x = run * 0.18;
    }
  };
  rig.dispose = () => { bodyGeo.dispose(); shell.dispose(); core.dispose(); corona.material.dispose(); };
  rig.setFade = () => {};
  return finish(rig);
}

// ---------------------------------------------------------------- King in Yellow
export function buildKing() {
  const root = new THREE.Group(); root.name = 'king_proc'; const hi = new THREE.Group(), lo = new THREE.Group(), details = new THREE.Group(); hi.add(details); root.add(hi, lo);
  const robe = patchCloth(new THREE.MeshStandardMaterial({ color: 0xe8b923, roughness: 0.95, side: THREE.DoubleSide, transparent: true, emissive: 0x4a3600, emissiveIntensity: 0.35 }), { hem: 3.6, height: 4.0, sway: 0.18, tattered: true });
  const faded = patchCloth(new THREE.MeshStandardMaterial({ color: 0xc9a63a, roughness: 1, side: THREE.DoubleSide, transparent: true }), { hem: 3.6, height: 4.0, sway: 0.28, tattered: true });
  const mask = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.22, transparent: true });
  const slit = new THREE.MeshBasicMaterial({ color: 0x14100a, transparent: true });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a63a, metalness: 0.9, roughness: 0.35, transparent: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8a6f1c, roughness: 0.8, transparent: true });
  const pts = [[0.95, 0], [0.8, 0.5], [0.55, 1.3], [0.38, 2.2], [0.3, 3.0], [0.34, 3.3], [0.22, 3.5], [0.0, 3.55]].map((p) => new THREE.Vector2(p[0], p[1]));
  add(hi, new THREE.LatheGeometry(pts, 20), robe);
  const strip = new THREE.PlaneGeometry(0.22, 0.5, 1, 3); strip.translate(0, -0.25, 0);
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; const L = 0.8 + (i % 3) * 0.2; const s = add(details, strip, i % 2 ? robe : faded, Math.sin(a) * (0.93 + (i % 4) * 0.02), 0.28 + (i % 5) * 0.05, Math.cos(a) * 0.93, 0, a, 0); s.scale.set(1, L, 1); }
  for (const s of [-1, 1]) add(hi, new THREE.CylinderGeometry(0.05, 0.04, 1.5, 6), glove, 0.4 * s, 2.55, 0.12, 0.12, 0, 0.1 * s);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(details, new THREE.BoxGeometry(0.02, 0.38, 0.02), glove, 0.43 * s + (i - 1) * 0.03 * s, 1.72, 0.2);
  const head = new THREE.Group(); head.position.set(0, 3.55, 0.02); hi.add(head);
  add(head, new THREE.ConeGeometry(0.3, 0.5, 10), robe, 0, 0.12, -0.04).scale.set(1, 1, 1.1);
  const m = add(head, new THREE.SphereGeometry(0.16, 14, 10), mask, 0, 0, 0.1); m.scale.set(0.8, 1.35, 0.5);
  for (const s of [-1, 1]) add(head, new THREE.BoxGeometry(0.05, 0.012, 0.01), slit, 0.06 * s, 0.05, 0.19);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; add(head, new THREE.ConeGeometry(0.012, 0.2, 4), gold, Math.sin(a) * 0.19, 0.3, Math.cos(a) * 0.19 - 0.03, Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3); }
  add(lo, new THREE.ConeGeometry(0.8, 3.5, 7), robe, 0, 1.75, 0); add(lo, new THREE.SphereGeometry(0.16, 6, 5), mask, 0, 3.6, 0.05).scale.set(0.8, 1.35, 0.5);
  shadowFlags(root, false);
  const mats = [robe, faded, mask, slit, gold, glove];
  const rig = { root, kind: 'king_in_yellow', height: 4, lods: { hi, lo, details }, materials: mats, parts: { head } };
  rig.setFade = (a) => { for (const mt of mats) { mt.opacity = a; } };
  rig.reset = () => { rig.setFade(1); head.rotation.set(0, 0, 0); };
  rig.tick = (dt, t, c) => { setClothTime(robe, t, c.sway ?? 1); setClothTime(faded, t + 1.7, c.sway ?? 1); head.rotation.y = c.headYaw || 0; robe.emissiveIntensity = 0.35 + 0.5 * (c.glare || 0); };
  return finish(rig);
}

// ---------------------------------------------------------------- Your Own Shadow
export function buildShadow(height = 1.75) {
  const root = new THREE.Group(); root.name = 'your_shadow'; const hi = new THREE.Group(), lo = new THREE.Group(); root.add(hi, lo);
  const mat = new THREE.MeshBasicMaterial({ color: 0x050a0d, transparent: true, opacity: 0.94, fog: false });
  const h = height;
  add(hi, new THREE.CylinderGeometry(0.2, 0.3, h * 0.5, 8), mat, 0, h * 0.4, 0);
  add(hi, new THREE.CylinderGeometry(0.13, 0.18, h * 0.3, 8), mat, 0, h * 0.72, 0);
  add(hi, new THREE.SphereGeometry(0.1, 8, 6), mat, 0, h * 0.9, 0); add(hi, new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12), mat, 0, h * 0.95, 0); add(hi, new THREE.CylinderGeometry(0.12, 0.14, 0.14, 10), mat, 0, h * 0.99, 0);
  add(hi, new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), mat, 0, h * 0.72, -0.2, 0.15, 0, 0);
  for (const s of [-1, 1]) { add(hi, new THREE.CylinderGeometry(0.05, 0.045, h * 0.4, 6), mat, 0.2 * s, h * 0.7, 0); add(hi, new THREE.CylinderGeometry(0.07, 0.06, h * 0.45, 6), mat, 0.09 * s, h * 0.22, 0); }
  add(lo, new THREE.CylinderGeometry(0.15, 0.25, h, 6), mat, 0, h / 2, 0);
  const rig = { root, kind: 'your_shadow', height: h, lods: { hi, lo }, materials: [mat], parts: {} };
  rig.setFade = (a) => { mat.opacity = 0.94 * a; };
  rig.tick = () => {};
  return finish(rig);
}

// ---------------------------------------------------------------- Echo Stag (M2 stub)
export function buildStag() {
  const root = new THREE.Group(); root.name = 'echo_stag_proc'; const hi = new THREE.Group(), lo = new THREE.Group(); root.add(hi, lo);
  const mat = new THREE.MeshStandardMaterial({ color: 0xe8e4d6, roughness: 0.85, transparent: true });
  add(hi, new THREE.CapsuleGeometry(0.3, 1.0, 4, 8), mat, 0, 1.15, 0, Math.PI / 2, 0, 0); add(hi, new THREE.CylinderGeometry(0.08, 0.14, 0.9, 6), mat, 0, 1.7, 0.7, 0.5, 0, 0); add(hi, new THREE.SphereGeometry(0.16, 8, 6), mat, 0, 2.15, 0.95);
  for (const s of [-1, 1]) { add(hi, new THREE.CylinderGeometry(0.02, 0.03, 0.9, 4), mat, 0.12 * s, 2.5, 0.9, 0, 0, 0.5 * s); add(hi, new THREE.CylinderGeometry(0.02, 0.03, 0.5, 4), mat, 0.4 * s, 2.85, 0.9, 0, 0, -0.5 * s); }
  for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) add(hi, new THREE.CylinderGeometry(0.035, 0.03, 1.0, 4), mat, x * 0.18, 0.5, z * 0.5);
  add(lo, new THREE.CylinderGeometry(0.2, 0.3, 1.6, 5), mat, 0, 0.9, 0);
  const rig = { root, kind: 'echo_stag', height: 2.9, lods: { hi, lo }, materials: [mat], parts: {} };
  rig.setFade = (a) => { mat.opacity = a; }; rig.tick = () => {};
  return finish(rig);
}
export { smoothstep };

// ---------------------------------------------------------------- procedural motion for STATIC single-mesh GLBs (pivot = feet, +Z forward)
/** body: Group wrapping the GLB. c = the same ctl object the procedural rigs get. Zero allocations per frame. */
export function animateStatic(kind, body, rig, dt, t, c) {
  const k = 1 - Math.exp(-8 * dt);
  const ph = rig._ph;
  if (kind === 'noonwife') {
    const sw = c.sway ?? 1;
    if (c.still) {
      // Unnatural stillness when looked at: freeze body hover/sway
      body.position.y += (0.04 - body.position.y) * k;
      body.rotation.z += (0 - body.rotation.z) * k;
      body.rotation.x += (0 - body.rotation.x) * k;
      body.rotation.y += (0 - body.rotation.y) * k;
      body.scale.y = 1;
      return;
    }
    const ap = c.attackPhase;
    const prog = c.attackProgress || 0;
    if (ap === 'windup') {
      body.position.y += (0.16 * prog - body.position.y) * k;
      body.rotation.x += (-0.24 * prog - body.rotation.x) * k;
      body.rotation.y += (-0.42 * prog - body.rotation.y) * k;
      body.rotation.z += (-0.12 * prog - body.rotation.z) * k;
    } else if (ap === 'lunge') {
      body.position.y = 0.08;
      body.rotation.x = 0.34;
      body.rotation.y = -0.45 + 1.05 * prog;
      body.rotation.z = 0.18 * (prog - 0.5);
    } else if (ap === 'recover') {
      const r = 1 - prog;
      body.position.y += (0.06 - body.position.y) * k;
      body.rotation.x += (0.22 * r + (c.bow || 0) * 0.32 - body.rotation.x) * k;
      body.rotation.y += (0.3 * r - body.rotation.y) * k;
      body.rotation.z += (0 - body.rotation.z) * k;
    } else {
      // Smooth glide levitation without walking bob
      const targetY = 0.1 + Math.sin(t * 0.9 + ph) * 0.05 * (0.25 + 0.75 * clamp(sw, 0, 1.5));
      body.position.y += (targetY - body.position.y) * k;
      body.rotation.z += (Math.sin(t * 0.6 + ph) * 0.03 * sw - body.rotation.z) * k;
      body.rotation.x += ((c.bow || 0) * 0.32 + (c.lurch ? 0.16 : 0) + Math.sin(t * 0.45) * 0.012 * sw - body.rotation.x) * k;
      body.rotation.y += ((c.headYaw || 0) * 0.2 - body.rotation.y) * k;
      body.scale.y = 1 + Math.sin(t * 1.3) * 0.005 * sw;
    }
  } else if (kind === 'hollow_saint') {
    if (c.frozen) return; // locked dead still when seen or shaded
    body.rotation.x = (c.lean || 0) + (c.pitch || 0) + (c.microPitch || 0);
    body.rotation.y = c.microYaw || 0;
    body.rotation.z = (c.microRoll || 0) + Math.sin(Math.floor(t * 10) * 2.2 + ph) * 0.015;
    body.position.y = c.bob || 0;
  } else if (kind === 'glarekin') {
    const run = c.run || 0;
    const jit = c.jitter ?? 0;
    const rate = run > 0.3 ? 16 : 6;
    rig._tw -= dt;
    if (rig._tw <= 0) {
      rig._tw = (0.35 + 0.65 * rig._nextRand()) / rate;
      rig._ty = (rig._nextRand() - 0.5) * (0.45 + 0.45 * jit);
      rig._tz = (rig._nextRand() - 0.5) * (0.25 + 0.25 * jit);
    }
    const ap = c.attackPhase;
    if (ap === 'windup') {
      body.scale.set(1.1, 0.78, 1.1);
      body.position.y += (-0.12 - body.position.y) * k;
      body.rotation.x += (-0.22 - body.rotation.x) * k;
      body.rotation.z += (rig._tz * 0.8 - body.rotation.z) * k;
    } else if (ap === 'pounce') {
      body.scale.set(0.94, 1.04, 1.15);
      body.position.y = 0.05;
      body.rotation.x = 0.36;
      body.rotation.y += (0 - body.rotation.y) * k;
      body.rotation.z = 0;
    } else {
      body.scale.set(1, 1, 1);
      body.rotation.y += (rig._ty * 0.55 - body.rotation.y) * k;
      body.rotation.z += (rig._tz - body.rotation.z) * k;
      body.rotation.x += ((run > 0.2 ? 0.28 : 0.04) - body.rotation.x) * k;
      body.position.y = Math.abs(Math.sin(t * (run > 0.2 ? 15 : 4) + ph)) * (run > 0.2 ? 0.1 : 0.03);
      body.position.x = Math.sin(t * 37 + ph) * 0.04 * jit;
    }
  } else if (kind === 'king_in_yellow') {
    const sw = c.sway ?? 1;
    body.rotation.z = Math.sin(t * 0.32 + ph) * 0.02 * sw;
    body.rotation.x = Math.sin(t * 0.24 + ph) * 0.015 * sw;
    body.position.y = 0.04 + Math.sin(t * 0.45 + ph) * 0.03 * sw;
    body.rotation.y += ((c.headYaw || 0) - body.rotation.y) * k;
  }
}
