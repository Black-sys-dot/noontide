/**
 * Near-camera 3D ground cover for the showcase: GPU-instanced grass tufts (several clump shapes), tall dry stalks with seed heads, pebbles, stones and twigs.
 * Everything is placed in the vertex shader on a camera-centred toroidal grid (cells wrap, so nothing is regenerated on the CPU): per instance a cell index and
 * random numbers; the world position, ground height (ground.js field texture), density test, distance fade (shrinks into the ground), wind sway, player bend and
 * colour (macro tone from the same noise as the terrain + the Poly Haven grass photo at the root) are computed on the GPU. Materials are the world's patched
 * standard materials, so cover receives the cascaded sun shadows (landmarks / Surveyor), cloud shadows, fog and tone mapping like everything else.
 * Quality scales the number of instances per cell (instances are interleaved by k, so truncating the instance count thins every cell evenly).
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchStandard } from '../world/shaderlib.js';
import { GROUND_GLSL, FIELD_GLSL, OBJ_MAX } from './ground.js';

const TAU = Math.PI * 2;
function rngf(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ------------------------------------------------------------------------------------------------ geometry builders */
/** Ribbon blades: position = centre line (local metres), aSide = half-width vector (signed per vertex), aBlade = (t along blade, phase, tone, ear) */
function bladeGeo(r, o) {
  const pos = [], side = [], bl = [], nrm = [], idx = []; let v0 = 0;
  for (let b = 0; b < o.n; b++) {
    const rr = Math.sqrt(r()) * o.R, a = r() * TAU, bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    const h = (o.h0 + (o.h1 - o.h0) * r()) * (1 - 0.35 * (rr / Math.max(o.R, 1e-3))), w = o.w * (0.8 + 0.5 * r());
    const yaw = r() * TAU, out = Math.atan2(bz, bx), lean = o.lean * (0.35 + 0.65 * r()), ph = r(), tone = r();
    const lx = Math.cos(out) * 0.8 + Math.cos(yaw) * 0.2, lz = Math.sin(out) * 0.8 + Math.sin(yaw) * 0.2, ll = Math.hypot(lx, lz) || 1;
    const fx = lx / ll, fz = lz / ll, sx = -fz, sz = fx;                                // forward (lean) and side directions
    const ear = o.ear ? 1 : 0, S = o.segs;
    for (let s = 0; s <= S; s++) {
      const t = s / S, off = lean * h * t * t, y = h * (t - 0.18 * lean * t * t);
      let wd = w * (1 - Math.pow(t, 1.5) * 0.92); if (ear && t > 0.74) wd = w * (2.2 + 3.2 * Math.sin((t - 0.74) / 0.26 * Math.PI * 0.95)) * (t > 0.99 ? 0.2 : 1);
      for (const sg of [-1, 1]) {
        pos.push(bx + fx * off, y, bz + fz * off); side.push(sx * wd * sg, 0, sz * wd * sg); bl.push(t, ph, tone, ear && t > 0.74 ? 1 : 0);
        const slope = lean * h * 2 * t, nl = Math.hypot(1, slope); nrm.push(fx / nl * 0.9 + 0.0, 0.45, fz / nl * 0.9);
      }
    }
    for (let s = 0; s < S; s++) { const i = v0 + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    v0 += (S + 1) * 2;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(bl, 4)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return g;
}
/** Dry twig: two crossed thin ribbons lying flat, wobbling path. */
function twigGeo(r, len) {
  const pos = [], side = [], bl = [], nrm = [], idx = []; let v0 = 0; const S = 6;
  for (let k = 0; k < 2; k++) {
    let x = 0, z = 0, ang = 0; const ph = r(), tone = r();
    for (let s = 0; s <= S; s++) {
      const t = s / S, y = 0.006 + 0.012 * Math.sin(t * 3.1) + (k ? 0.006 : 0), wd = 0.007 * (1 - t * 0.7);
      const sxv = k ? 0 : -Math.sin(ang), szv = k ? 0 : Math.cos(ang), syv = k ? 1 : 0;
      for (const sg of [-1, 1]) { pos.push(x, y, z); side.push(sxv * wd * sg, syv * wd * sg, szv * wd * sg); bl.push(t, ph, tone, 2); nrm.push(0, 1, 0); }
      ang += (r() - 0.5) * 0.5; x += Math.cos(ang) * len / S; z += Math.sin(ang) * len / S;
    }
    for (let s = 0; s < S; s++) { const i = v0 + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    v0 += (S + 1) * 2; if (k === 0) { /* second twig branches off at an angle */ }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(bl, 4)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return g;
}
/** Lumpy rock: displaced, flattened icosphere with smooth normals and spherical uvs. Unit-ish size (radius ~1), flat bottom cut. */
export function rockGeo(seed, detail, flat = 0.62, rough = 0.22) {
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const r = rngf(seed), ph = Array.from({ length: 9 }, () => r() * TAU), p = g.attributes.position, uv = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
    const n = Math.sin(x * 2.3 + ph[0]) * Math.sin(y * 2.9 + ph[1]) * 0.5 + Math.sin(z * 3.7 + ph[2] + x * 1.7) * 0.3 + Math.sin((x + y + z) * 6.1 + ph[3]) * 0.12 + Math.sin(x * 11 + z * 9 + ph[4]) * 0.05;
    const rad = 1 + rough * n; x *= rad; y *= rad * flat; z *= rad * (0.85 + 0.2 * Math.sin(ph[5]));
    if (y < -0.32 * flat) y = -0.32 * flat - (y + 0.32 * flat) * 0.08; // squashed flat bottom
    p.setXYZ(i, x, y, z); uv.push(Math.atan2(z, x) / TAU + 0.5, y * 0.5 + 0.5);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

/* ------------------------------------------------------------------------------------------------ shaders */
const COV_HEAD = /* glsl */`
${GROUND_GLSL}
${FIELD_GLSL}
uniform vec4 uCov;       // x cell, y grid, z fade radius, w density scale
uniform vec4 uCovS;      // x scale min, y scale max, z pool kind (0 blade, 1 rock, 2 twig), w channel (1 grass, 3 pebble)
uniform vec4 uPlayer;    // xz = player, w = push strength
uniform sampler2D uPhGrass; uniform sampler2D uPhSoil;
attribute vec2 aCell; attribute vec4 aRnd;
varying vec3 vCol; varying vec4 vInfo; varying vec3 vPN; varying vec2 vUvR;
`;
const FRAG_HEAD = 'varying vec3 vCol; varying vec4 vInfo; varying vec3 vPN; varying vec2 vUvR;\n';
const BLADE_HEAD = 'attribute vec3 aSide; attribute vec4 aBlade;\n';
const PLACE = /* glsl */`
vec2 cCell = floor(cameraPosition.xz / uCov.x), cBase = cCell - uCov.y * 0.5;
vec2 gWc = cBase + mod(aCell - cBase, uCov.y);
vec2 gP = (gWc + aRnd.xy) * uCov.x;
vec4 gF = fieldAt(gP);
float gDist = length(gP - cameraPosition.xz);
float gObjEx = 1.0;
for (int i = 0; i < ${OBJ_MAX}; i++) {
  vec4 o = uObj[i]; if (o.z <= 0.0) continue;
  float od = length(gP - o.xy);
  float pad = uCovS.w < 2.0 ? (o.z * 1.15 + 0.24) : (o.z * 1.04 + 0.14);
  float fw = uCovS.w < 2.0 ? 0.45 : 0.18;
  gObjEx *= smoothstep(pad, pad + fw, od);
}
float gDens = (uCovS.w < 2.0 ? gF.g : gF.a) * gObjEx;
float gVis = step(aRnd.z, gDens * uCov.w) * step(0.01, gObjEx);
float gFade = 1.0 - smoothstep(uCov.z * 0.74, uCov.z, gDist + (aRnd.w - 0.5) * uCov.z * 0.1);
float gR5 = h12(aRnd.xy * 91.7 + aRnd.zw), gR6 = h12(aRnd.wz * 57.3 + aRnd.xy);
float gSc = mix(uCovS.x, uCovS.y, gR6) * gVis * gFade * smoothstep(0.5, 2.6, length(gP - cameraPosition.xz));  // nothing grows into the lens
float gAng = gR5 * 6.2831853; mat2 gRot = mat2(cos(gAng), sin(gAng), -sin(gAng), cos(gAng));
`;
function bladeVS() {
  return {
    vHead: COV_HEAD + BLADE_HEAD,
    vNormal: /* glsl */`
${PLACE}
float gT = aBlade.x;
float gHv = mix(0.78, 1.25, gR5);
vec3 gL = position + aSide * (1.0 + gDist * 0.035);
vec2 gXZ = gRot * gL.xz * gSc; float gY = gL.y * gSc * gHv;
float gBend = gT * gT * (aBlade.w > 1.5 ? 0.0 : 1.0);
float gGust = 0.5 + 0.5 * sin(dot(gP, uWind.xy) * 0.23 - uWind.w * 1.35 + sin(gP.y * 0.07) * 2.0);
vec2 gSway = uWind.xy * (0.05 + 0.2 * gGust * (0.4 + uWind.z)) * gY * gBend + vec2(sin(uTime * 3.1 + aBlade.y * 6.28 + gP.x * 1.3), cos(uTime * 2.7 + aBlade.y * 6.28 + gP.y * 1.1)) * 0.012 * gBend * gSc;
vec2 gDp = gP - uPlayer.xz; float gPd = length(gDp); float gPush = (1.0 - smoothstep(0.1, 1.1, gPd)) * uPlayer.w;
gSway += gDp / max(gPd, 0.05) * gPush * 0.55 * gY * gBend; gY *= 1.0 - 0.45 * gPush * gBend;
vec3 gLocal = vec3(gP.x + gXZ.x + gSway.x, gF.r + gY, gP.y + gXZ.y + gSway.y);
if (gSc < 1e-3) gLocal = vec3(0.0, -1e4, 0.0);
vec2 gN2 = gRot * normal.xz; vec3 objectNormal = normalize(vec3(gN2.x, normal.y, gN2.y)); vPN = objectNormal;
// colour: ground macro tone (same noise as the terrain) x photo grass luminance at the root; base dark, tip bleached
float gMv = fbm2(gP * 0.0065 + 31.0), gMv2 = fbm2(gP * 0.0021 + 5.0);
vec3 gGr = textureLod(uPhGrass, gP * 0.62, 2.0).rgb, gSo = textureLod(uPhSoil, gP * 0.27, 3.0).rgb;
float gLum = dot(gGr, vec3(0.299, 0.587, 0.114));
vec3 gBase = mix(vec3(0.40, 0.31, 0.16), vec3(0.60, 0.49, 0.27), clamp(gLum * 3.0, 0.0, 1.0)) * mix(vec3(0.94, 0.9, 0.8), vec3(1.1, 1.06, 0.94), gMv);
gBase = mix(gBase, gSo * vec3(1.0, 0.82, 0.5), 0.1) * mix(0.72, 1.1, smoothstep(0.32, 0.66, gMv));
gBase = mix(gBase, gBase * vec3(0.78, 0.9, 0.56), smoothstep(0.52, 0.74, gMv2) * 0.8);   // olive patches
float gTn = aBlade.z;
vec3 gBleach = vec3(0.70, 0.58, 0.32), gBrown = vec3(0.30, 0.21, 0.10), gOlive = vec3(0.36, 0.38, 0.17);
vec3 gBlade = gBase * mix(0.78, 1.18, gTn);
gBlade = mix(gBlade, gBleach, smoothstep(0.7, 0.98, fract(gTn * 7.31)) * 0.32);
gBlade = mix(gBlade, gBrown, smoothstep(0.7, 0.98, fract(gTn * 3.77)) * 0.55);
gBlade = mix(gBlade, gOlive, smoothstep(0.82, 1.0, fract(gTn * 11.1)) * 0.5 * smoothstep(0.62, 0.3, gMv));
vCol = gBlade;
vInfo = vec4(gT, gF.b, aBlade.w, gPush);
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
function rockVS() {
  return {
    vHead: COV_HEAD,
    vNormal: /* glsl */`
${PLACE}
float gSz = gSc;
vec3 gq = position * vec3(1.0, 1.0, 1.0) * gSz;
float gTilt = (gR5 - 0.5) * 0.5, gTilt2 = (gR6 - 0.5) * 0.5;
mat3 gTm = mat3(1.0, 0.0, 0.0, 0.0, cos(gTilt), sin(gTilt), 0.0, -sin(gTilt), cos(gTilt)) * mat3(cos(gTilt2), sin(gTilt2), 0.0, -sin(gTilt2), cos(gTilt2), 0.0, 0.0, 0.0, 1.0);
vec3 gW = gTm * gq; gW.xz = gRot * gW.xz;
float gSink = 0.26 * gSz;
vec3 gLocal = vec3(gP.x + gW.x, gF.r + gW.y * mix(0.7, 1.0, gR6) + gSz * 0.12 - gSink, gP.y + gW.z);
if (gSz < 1e-3) gLocal = vec3(0.0, -1e4, 0.0);
vec3 gNn = gTm * normal; gNn.xz = gRot * gNn.xz; vec3 objectNormal = normalize(gNn);
vPN = objectNormal;
vUvR = uv * 0.33 + aRnd.xy * 7.0;
vInfo = vec4(aRnd.w, gF.b, gR5, 0.0);
vCol = vec3(1.0);
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
const BLADE_F = /* glsl */`
vec3 bc = vCol;
float tt = vInfo.x;
float shade = mix(0.3, 1.0, smoothstep(0.0, 0.62, tt)) * mix(1.0, 0.7, 1.0 - vInfo.y);
bc *= shade;
bc = mix(bc, bc * vec3(1.14, 1.08, 0.9), smoothstep(0.6, 1.0, tt) * 0.7);
if (vInfo.z > 1.5) bc = vec3(0.17, 0.125, 0.075) * mix(0.7, 1.4, vCol.r);              // twig: dark dry wood
else if (vInfo.z > 0.5) bc = mix(bc, vec3(0.62, 0.5, 0.26) * 1.05, 0.55);                // seed head
bc *= vec3(1.1, 0.98, 0.74);
diffuseColor.rgb = max(bc * 0.8, vec3(0.0));
`;
const BLADE_N = 'vec3 cvN = normalize(mix(vec3(0.0, 1.0, 0.0), vPN * faceDirection, 0.34)); normal = normalize((viewMatrix * vec4(cvN, 0.0)).xyz);\n';
const BLADE_END = /* glsl */`
{
  vec3 cvV = normalize(cameraPosition - vWPos);
  float cvB = pow(clamp(dot(-cvV, uSunDirW), 0.0, 1.0), 2.5) * (0.25 + 0.75 * vInfo.x);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * cvB * 0.8 * sunVis * (vInfo.z > 1.5 ? 0.0 : 1.0);
  reflectedLight.indirectDiffuse *= mix(0.55, 1.0, smoothstep(0.0, 0.45, vInfo.x));
}`;
const ROCK_F = /* glsl */`
vec3 rc = texture2D(uPhRock, vUvR).rgb;
float rl = dot(rc, vec3(0.299, 0.587, 0.114));
rc = mix(vec3(rl), rc, 0.55);
vec3 rtint = mix(vec3(0.86, 0.80, 0.68), vec3(1.02, 0.98, 0.9), fract(vInfo.z * 17.0));
rc *= rtint * mix(0.8, 1.45, vInfo.x);
rc = mix(rc, vec3(0.30, 0.24, 0.15), 0.18 * smoothstep(0.7, 1.0, vInfo.x));
rc *= mix(0.55, 1.0, smoothstep(0.1, 0.55, vWPos.y - fieldAt(vWPos.xz).r));            // dirt/AO at the base
diffuseColor.rgb = rc * mix(0.7, 1.0, vInfo.y);
`;
const ROCK_N = /* glsl */`
{ vec3 nb = vnd(vWPos.xz * 34.0 + vWPos.y * 21.0) * 2.0 - 1.0; normal = normalize(normal + (viewMatrix * vec4(nb.yzx * 0.18, 0.0)).xyz); }
`;
const ROCK_END = 'reflectedLight.indirectDiffuse *= mix(0.6, 1.0, vInfo.y);\n';

/* ------------------------------------------------------------------------------------------------ the cover */
export function createCover({ renderer, ground, ph, scene }) {
  const group = new THREE.Group(); group.name = 'ground_cover'; scene.add(group);
  const Gu = ground.uniforms, pools = [], R = rngf(1234);
  const uPlayer = { value: new THREE.Vector4(0, 0, 0, 0) };
  const sharedU = { ...Gu, uPhGrass: { value: ph.grass }, uPhSoil: { value: ph.soil }, uPhRock: { value: ph.rock }, uPlayer };

  function makePool(name, geo, { cell, grid, K, fade, scale, kind, dens = 1, bladesPer = 1, fragTris = 0 }) {
    const cells = grid * grid, M = cells * K, aCell = new Float32Array(M * 2), aRnd = new Float32Array(M * 4), rr = rngf(Math.floor(R() * 1e9));
    for (let i = 0; i < M; i++) { const c = i % cells; aCell[i * 2] = c % grid; aCell[i * 2 + 1] = Math.floor(c / grid); aRnd[i * 4] = rr(); aRnd[i * 4 + 1] = rr(); aRnd[i * 4 + 2] = rr(); aRnd[i * 4 + 3] = rr(); }
    const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(aCell, 2)); g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(aRnd, 4)); g.instanceCount = M;
    const uCov = { value: new THREE.Vector4(cell, grid, fade, dens) }, uCovS = { value: new THREE.Vector4(scale[0], scale[1], kind === 'rock' ? 1 : kind === 'twig' ? 2 : 0, kind === 'rock' ? 3 : 1) };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: kind === 'rock' ? 0.9 : 0.78, metalness: 0, side: kind === 'rock' ? THREE.FrontSide : THREE.DoubleSide });
    const sh = kind === 'rock' ? rockVS() : bladeVS();
    const slots = kind === 'rock'
      ? { ...sh, fHead: FRAG_HEAD + 'uniform sampler2D uPhRock;\n' + FIELD_GLSL, fColor: ROCK_F, fNormal: ROCK_N, fEnd: ROCK_END }
      : { ...sh, fHead: FRAG_HEAD, fColor: BLADE_F, fNormal: BLADE_N, fEnd: BLADE_END };
    patchStandard(mat, 'demo-cover-' + kind, { ...slots, extraUniforms: { ...sharedU, uCov, uCovS } });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'cover_' + name; mesh.castShadow = false; mesh.receiveShadow = false; mesh.renderOrder = 0;
    group.add(mesh);
    const pool = { name, mesh, g, M, cells, K, cell, grid, fade, uCov, kind, blades: bladesPer, tris: geo.index.count / 3, aCell, aRnd, dens, frac: 1, count: 0 };
    pools.push(pool); return pool;
  }

  /* near tufts / clumps (three shapes), mid-distance big clumps, dry stalks, pebbles, stones, twigs */
  const rg = rngf(77);
  const tuftA = bladeGeo(rg, { n: 10, R: 0.1, h0: 0.09, h1: 0.27, w: 0.0072, lean: 0.6, segs: 3 });
  const tuftB = bladeGeo(rg, { n: 12, R: 0.15, h0: 0.18, h1: 0.46, w: 0.0078, lean: 0.75, segs: 4 });
  const tuftC = bladeGeo(rg, { n: 4, R: 0.09, h0: 0.06, h1: 0.15, w: 0.0065, lean: 0.4, segs: 2 });
  const bigT = bladeGeo(rg, { n: 9, R: 0.24, h0: 0.26, h1: 0.52, w: 0.017, lean: 0.8, segs: 2 });
  const stalk = bladeGeo(rg, { n: 5, R: 0.12, h0: 0.42, h1: 0.78, w: 0.0048, lean: 0.5, segs: 5, ear: true });
  const P = {};
  P.tA = makePool('tuftA', tuftA, { cell: 1, grid: 44, K: 8, fade: 19, scale: [0.8, 1.35], kind: 'blade', bladesPer: 9 });
  P.tB = makePool('tuftB', tuftB, { cell: 1, grid: 44, K: 4, fade: 19, scale: [0.75, 1.3], kind: 'blade', bladesPer: 13 });
  P.tC = makePool('tuftC', tuftC, { cell: 1, grid: 44, K: 6, fade: 17, scale: [0.9, 1.4], kind: 'blade', bladesPer: 4 });
  P.mid = makePool('midClump', bigT, { cell: 3, grid: 40, K: 10, fade: 60, scale: [1.0, 1.8], kind: 'blade', bladesPer: 9 });
  P.stalk = makePool('stalks', stalk, { cell: 2, grid: 32, K: 6, fade: 30, scale: [0.8, 1.3], kind: 'blade', bladesPer: 5, dens: 0.4 });
  P.peb = [0, 1, 2].map((i) => makePool('pebble' + i, rockGeo(40 + i, 1, 0.55 + 0.1 * i, 0.25), { cell: 2, grid: 28, K: 4, fade: 26, scale: [0.03, 0.11], kind: 'rock', dens: 1 }));
  P.stone = [0, 1].map((i) => makePool('stone' + i, rockGeo(60 + i, 2, 0.6 + 0.12 * i, 0.3), { cell: 5, grid: 24, K: 2, fade: 55, scale: [0.14, 0.42], kind: 'rock', dens: 0.5 }));
  P.twig = [0, 1].map((i) => makePool('twig' + i, twigGeo(rngf(90 + i), 0.35 + 0.25 * i), { cell: 2, grid: 26, K: 3, fade: 22, scale: [0.8, 1.4], kind: 'twig', dens: 0.65 }));
  // twigs sample the grass-density channel inverted (they lie where grass is thin): handled by pool.dens only; kind 'twig' uses channel 1 (grass)

  const TIER = { low: 0.2, medium: 0.5, high: 0.78, ultra: 1.0 };
  let tier = 'high', frac = TIER.high, enabled = true;
  function setQuality(q) { tier = q; frac = TIER[q] ?? 0.78; for (const p of pools) { p.frac = frac; p.g.instanceCount = Math.max(1, Math.round(p.M * frac)); } group.visible = enabled; }
  setQuality('high');

  const info = { tufts: 0, blades: 0, rocks: 0, twigs: 0, instances: 0, tris: 0, tier };
  const fo = [0, 0, 0, 0];
  let infoT = 0;
  function computeInfo(cam) {
    let tufts = 0, blades = 0, rocks = 0, twigs = 0, inst = 0, tris = 0;
    for (const p of pools) {
      const n = p.g.instanceCount, cx = Math.floor(cam.x / p.cell), cz = Math.floor(cam.z / p.cell), bx = cx - p.grid / 2, bz = cz - p.grid / 2, ds = p.uCov.value.w;
      let vis = 0;
      for (let i = 0; i < n; i++) {
        const ax = p.aCell[i * 2], az = p.aCell[i * 2 + 1], wx = bx + (((ax - bx) % p.grid) + p.grid) % p.grid, wz = bz + (((az - bz) % p.grid) + p.grid) % p.grid;
        const x = (wx + p.aRnd[i * 4]) * p.cell, z = (wz + p.aRnd[i * 4 + 1]) * p.cell, d = Math.hypot(x - cam.x, z - cam.z);
        const fade = 1 - ground.smooth(p.fade * 0.74, p.fade, d + (p.aRnd[i * 4 + 3] - 0.5) * p.fade * 0.1); if (fade <= 0.02) continue;
        ground.fieldAt(x, z, fo); const dens = (p.kind === 'rock' ? fo[3] : fo[1]) * ds; if (p.aRnd[i * 4 + 2] < dens) vis++;
      }
      p.count = vis; inst += vis; tris += vis * p.tris;
      if (p.kind === 'blade') { tufts += vis; blades += vis * p.blades; } else if (p.kind === 'rock') rocks += vis; else twigs += vis;
    }
    Object.assign(info, { tufts, blades, rocks, twigs, instances: inst, tris, tier });
  }

  /** GPU readback of the field texture through the same fetch code the cover uses (debug): returns [h, grass, ao, pebble] at world (x,z) */
  function probe(x, z) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false });
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...Gu, uP: { value: new THREE.Vector2(x, z) } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FIELD_GLSL + 'uniform vec2 uP; out highp vec4 o; void main(){ o = fieldAt(uP); }' });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), sc = new THREE.Scene(); sc.add(q); const cam = new THREE.Camera();
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(sc, cam); const out = new Float32Array(4); renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, out); renderer.setRenderTarget(prev); rt.dispose(); m.dispose(); return Array.from(out);
  }
  return {
    group, pools, info, uPlayer, setQuality, probe,
    setEnabled(v) { enabled = v; group.visible = v; },
    setDensity(k) { for (const p of pools) p.uCov.value.w = p.dens * k; },
    update(cam, player, push, dt) {
      uPlayer.value.set(player.x, player.y, player.z, push);
      infoT -= dt; if (infoT <= 0) { infoT = 0.5; computeInfo(cam); }
    },
    summary() { return `grass ${info.tufts} tufts (${(info.blades / 1000).toFixed(0)}k blades) | pebbles+stones ${info.rocks} | twigs ${info.twigs} | ${(info.tris / 1000).toFixed(0)}k tris | ${info.tier}`; },
  };
}
