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
import { ASSET_LIGHT } from './lighting.js';
import { CAMP } from './dressing.js'; // read at build time of the shaders only (the two modules import each other)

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

/** STONES: a broken chip for the pebbles and loose stones: lumpy block cut by a few planes, flat faces and hard edges. Same size as rockGeo. */
function chipGeo(seed, detail, flat) {
  const g = rockGeo(seed, detail, flat, 0.3).toNonIndexed(), p = g.attributes.position, r = rngf(seed * 31 + 7), v = new THREE.Vector3();
  for (let c = 0; c < 6; c++) {
    const n = new THREE.Vector3(r() * 2 - 1, 0.35 + 1.1 * r(), r() * 2 - 1).normalize(), k = 0.46 + 0.3 * r(); // cuts face up and out: a cut wall that faces sideways shades as a black slab
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const e = v.dot(n) - k; if (e > 0) { v.addScaledVector(n, -e * 0.95); p.setXYZ(i, v.x, v.y, v.z); } }
  }
  p.array.forEach((x, i) => { p.array[i] = x * (i % 3 === 1 ? 1.15 : 1.2); }); g.computeVertexNormals();
  const nm = g.attributes.normal, m = new THREE.Vector3(); // half facet, half rounded: the edges stay, no face turns wholly away from the sky
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.y = (v.y - 0.1) / flat; v.normalize(); m.fromBufferAttribute(nm, i).lerp(v, 0.55).normalize(); nm.setXYZ(i, m.x, m.y, m.z); }
  g.setIndex([...Array(p.count).keys()]); return g;
}

/* ------------------------------------------------------------------------------------------------ shaders */
// an instance that is not drawn: all its vertices leave the clip volume and the rest of the shader is not run
const COV_HEAD = /* glsl */`
#define COV_SKIP { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
${GROUND_GLSL}
${FIELD_GLSL}
uniform vec4 uCov;       // x cell, y grid, z fade radius, w density scale
uniform vec4 uCovS;      // x scale min, y scale max, z pool kind (0 blade, 1 rock, 2 twig), w channel (1 grass, 3 pebble)
uniform vec4 uPlayer;    // xz = player, w = push strength
uniform sampler2D uPhGrass; uniform sampler2D uPhSoil;
attribute vec2 aCell; attribute vec4 aRnd;
varying vec3 vCol; varying vec4 vInfo; varying vec3 vPN; varying vec2 vUvR; varying vec3 vUp;
`;
const FRAG_HEAD = 'varying vec3 vCol; varying vec4 vInfo; varying vec3 vPN; varying vec2 vUvR; varying vec3 vUp;\n';
const BLADE_HEAD = 'attribute vec3 aSide; attribute vec4 aBlade;\n';
const PLACE = /* glsl */`
vec2 cCell = floor(cameraPosition.xz / uCov.x), cBase = cCell - uCov.y * 0.5;
vec2 gWc = cBase + mod(aCell - cBase, uCov.y);
vec2 gP = (gWc + aRnd.xy) * uCov.x;
vec4 gF = fieldAt(gP);
float gDist = length(gP - cameraPosition.xz);
// most of the camera-centred grid is beside or behind the view: drop those instances before any further work (3 m bound, more than any plant reaches)
{ vec4 gClip = projectionMatrix * viewMatrix * vec4(gP.x, gF.r + 0.6, gP.y, 1.0);
  if (gClip.w < -3.0 || abs(gClip.x) > gClip.w + 3.0 * projectionMatrix[0][0] || abs(gClip.y) > gClip.w + 3.0 * projectionMatrix[1][1]) COV_SKIP }
float gObjEx = 1.0;
for (int i = 0; i < ${OBJ_MAX}; i++) {
  vec4 o = uObj[i]; if (o.z <= 0.0) continue;
  float od = length(gP - o.xy);
  float pad = uCovS.w < 2.0 ? (o.z * 0.72 + 0.05) : (o.z * 0.8 + 0.05);
  float fw = uCovS.w < 2.0 ? 0.45 : 0.18;
  gObjEx *= smoothstep(pad, pad + fw, od);
}
float gDens = (uCovS.w < 2.0 ? gF.g : gF.a) * gObjEx;
float gVis = step(aRnd.z, gDens * uCov.w) * step(0.01, gObjEx);
float gFade = 1.0 - smoothstep(uCov.z * 0.74, uCov.z, gDist + (aRnd.w - 0.5) * uCov.z * 0.1);
float gR5 = h12(aRnd.xy * 91.7 + aRnd.zw), gR6 = h12(aRnd.wz * 57.3 + aRnd.xy);
float gSc = mix(uCovS.x, uCovS.y, gR6) * gVis * gFade * smoothstep(0.5, uCov.z < 10.0 ? 1.0 : 2.6, length(gP - cameraPosition.xz));  // nothing tall grows into the lens
vUp = vec3(0.0, 1.0, 0.0);
if (gSc > 1e-3 && uCovS.w < 2.0) vUp = normalize(vec3(gF.r - fieldAt(gP + vec2(1.5, 0.0)).r, 1.5, gF.r - fieldAt(gP + vec2(0.0, 1.5)).r));
float gAng = gR5 * 6.2831853; mat2 gRot = mat2(cos(gAng), sin(gAng), -sin(gAng), cos(gAng));
`;
function bladeVS() {
  return {
    vHead: COV_HEAD + BLADE_HEAD,
    vNormal: /* glsl */`
${PLACE}
if (gSc < 1e-3) COV_SKIP
float gT = aBlade.x;
float gHv = mix(0.75, 1.25, gR5) * mix(0.55, 1.3, smoothstep(0.15, 1.0, gDens));      // drift cores stand tall, open ground stays short
vec3 gL = position + aSide * (1.0 + gDist * 0.06);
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
vec3 gBase = mix(vec3(0.46, 0.30, 0.085), vec3(0.76, 0.55, 0.19), clamp(gLum * 3.0, 0.0, 1.0)) * mix(vec3(0.94, 0.9, 0.8), vec3(1.1, 1.06, 0.94), gMv);
gBase = mix(gBase, gSo * vec3(1.0, 0.82, 0.5), 0.1) * mix(0.72, 1.1, smoothstep(0.32, 0.66, gMv));
gBase = mix(gBase, gBase * vec3(0.78, 0.9, 0.56), smoothstep(0.52, 0.74, gMv2) * 0.8);   // olive patches
float gTn = aBlade.z;
vec3 gBleach = vec3(0.90, 0.76, 0.42), gBrown = vec3(0.34, 0.17, 0.045), gOlive = vec3(0.34, 0.36, 0.10);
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
if (gSc < 1e-3) COV_SKIP
float gSz = gSc;
vec3 gq = position * vec3(1.0, 1.0, 1.0) * gSz;
float gTilt = (gR5 - 0.5) * 0.5, gTilt2 = (gR6 - 0.5) * 0.5;
mat3 gTm = mat3(1.0, 0.0, 0.0, 0.0, cos(gTilt), sin(gTilt), 0.0, -sin(gTilt), cos(gTilt)) * mat3(cos(gTilt2), sin(gTilt2), 0.0, -sin(gTilt2), cos(gTilt2), 0.0, 0.0, 0.0, 1.0);
vec3 gW = gTm * gq; gW.xz = gRot * gW.xz;
float gSink = 0.26 * gSz;
vec2 gSl = vec2(fieldAt(gP + vec2(0.6, 0.0)).r - fieldAt(gP - vec2(0.6, 0.0)).r, fieldAt(gP + vec2(0.0, 0.6)).r - fieldAt(gP - vec2(0.0, 0.6)).r) / 1.2;
// STONES: lie on the slope (the downhill side hung in the air and showed a black underside) and sit a little deeper
vec3 gLocal = vec3(gP.x + gW.x, gF.r + dot(clamp(gSl, -1.0, 1.0), gW.xz) + gW.y * mix(0.7, 1.0, gR6) + gSz * 0.04 - gSink, gP.y + gW.z);
if (gSz < 1e-3) gLocal = vec3(0.0, -1e4, 0.0);
vec3 gNn = gTm * normal; gNn.xz = gRot * gNn.xz; vec3 objectNormal = normalize(gNn);
vPN = objectNormal;
vUvR = aRnd.xy * 7.0;
vInfo = vec4(aRnd.w, gF.b, gR5, 0.0);
vCol = vec3(1.0);
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
const BLADE_F = /* glsl */`
float tt = vInfo.x;
vec3 bc = mix(vCol * vec3(0.34, 0.27, 0.2), vCol, smoothstep(0.0, 0.6, tt)) * mix(1.0, 0.72, 1.0 - vInfo.y);   // dark warm root -> straw body
bc = mix(bc, bc * vec3(1.35, 1.3, 1.12), smoothstep(0.55, 1.0, tt));                                            // bleached tip
if (vInfo.z > 1.5) bc = vec3(0.36, 0.26, 0.14) * mix(0.8, 1.3, vCol.r);                 // twig: dry wood, not black scratches (PLANTS)
else if (vInfo.z > 0.5) bc = mix(bc, vec3(0.78, 0.55, 0.2), 0.6);                       // seed head
diffuseColor.rgb = max(bc * 0.82, vec3(0.0));
`;
const BLADE_N = 'vec3 cvN = normalize(mix(vUp, vPN * faceDirection, 0.34)); normal = normalize((viewMatrix * vec4(cvN, 0.0)).xyz);\n';
const BLADE_END = /* glsl */`
{
  vec3 cvV = normalize(cameraPosition - vWPos);
  float cvB = (pow(clamp(dot(-cvV, uSunDirW), 0.0, 1.0), 2.5) + 0.1) * (0.25 + 0.75 * vInfo.x);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.86, 0.55) * uSunCol * cvB * 0.65 * sunVis * (vInfo.z > 1.5 ? 0.0 : 1.0);
  reflectedLight.indirectDiffuse *= mix(0.55, 1.0, smoothstep(0.0, 0.45, vInfo.x));
}`;
const ROCK_F = /* glsl */`
// world-space projections: the icosphere's spherical uv wraps inside one triangle ring and printed swirling stripes
vec3 rw = pow(abs(vPN), vec3(4.0)); rw /= rw.x + rw.y + rw.z;
vec3 rc = texture2D(uPhRock, vWPos.xz * 0.9 + vUvR).rgb * rw.y + texture2D(uPhRock, vWPos.zy * 0.9 + vUvR).rgb * rw.x + texture2D(uPhRock, vWPos.xy * 0.9 + vUvR).rgb * rw.z;
float rl = dot(rc, vec3(0.299, 0.587, 0.114));
rc = mix(vec3(rl), rc, 0.4);
vec3 rtint = mix(vec3(1.3, 1.12, 0.82), vec3(1.72, 1.52, 1.14), fract(vInfo.z * 17.0));   // STONES: warm chalk like the big stones, not grey
rc = mix(rc, vec3(0.36, 0.23, 0.065), 0.55 * smoothstep(0.58, 0.75, vn(vWPos.xz * 11.0 + vWPos.y * 13.0)) * smoothstep(0.3, 0.8, vPN.y));   // ochre lichen
rc *= rtint * mix(0.8, 1.45, vInfo.x);
rc = mix(rc, vec3(0.30, 0.24, 0.15), 0.18 * smoothstep(0.7, 1.0, vInfo.x));
rc *= mix(0.55, 1.0, smoothstep(0.1, 0.55, vWPos.y - fieldAt(vWPos.xz).r));            // dirt/AO at the base
diffuseColor.rgb = rc * mix(0.7, 1.0, vInfo.y);
`;
const ROCK_N = /* glsl */`
{ vec2 na = vnd(vWPos.xz * 34.0).yz, nc = vnd(vWPos.xy * 29.0 + vWPos.z * 3.0).yz; normal = normalize(normal + (viewMatrix * vec4(vec3(na.x + nc.x, nc.y, na.y) * 0.07, 0.0)).xyz); }
`;
// under a low sun the violet sky fill turned pale stone lilac: take most of the hue out of the sky light on stone (nothing changes above ~15 degrees)
export const STONE_DAWN = '{ float sdk = 0.85 * (1.0 - smoothstep(0.03, 0.27, uSunDirW.y)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.6, 0.1))), sdk); reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, vec3(dot(reflectedLight.directDiffuse, vec3(0.3, 0.6, 0.1))), sdk); }\n';
const ROCK_END = ASSET_LIGHT + 'reflectedLight.indirectDiffuse *= mix(0.6, 1.0, vInfo.y);\n' + STONE_DAWN; // STONES: same ground bounce and sky fill as every other stone

/* ------------------------------------------------------------------ painted clump cards (wheat / wildflower atlases, 2x2 cells) */
function cardGeo() {
  const pos = [], uv = [], nrm = [], idx = []; let v0 = 0;
  for (let q = 0; q < 3; q++) {
    const a = q / 3 * Math.PI + 0.3, cx = Math.cos(a), cz = Math.sin(a);
    for (const y of [0, 0.55, 1]) for (const x of [-0.5, 0.5]) { pos.push(cx * x, y, cz * x); uv.push(x + 0.5, y); nrm.push(-cz, 0, cx); }
    for (let s = 0; s < 2; s++) { const i = v0 + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    v0 += 6;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return g;
}
function cardVS(flowers) {
  return {
    vHead: COV_HEAD,
    vNormal: /* glsl */`
${PLACE}
float gDrift = ${flowers ? 'smoothstep(0.62, 0.76, vn(gP * 0.085 + 11.0)) * smoothstep(0.06, 0.4, gDens)' : 'smoothstep(0.35, 0.85, gDens) * smoothstep(0.16, 0.5, vn(gP * 0.11 + 4.0))'};
float gH = mix(uCovS.x, uCovS.y, gR6) * (0.6 + 0.75 * fract(aRnd.w * 17.0) * fract(aRnd.w * 17.0) + 0.25 * vn(gP * 0.16)) * step(aRnd.z, gDrift * uCov.w * smoothstep(12.5, 15.5, length(gP - vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})))) * step(0.01, gObjEx) * gFade * smoothstep(1.4, 3.6, length(gP - cameraPosition.xz));
if (gH < 1e-3) COV_SKIP
float gFar = smoothstep(18.0, 60.0, gDist);
float gWid = gH * (0.85 + 1.5 * gFar) * mix(0.6, 1.3, fract(aRnd.w * 41.0));                                     // far cards spread wider: continuous coverage with few instances
vec2 gXZ = gRot * position.xz * gWid; float gY = position.y * gH;
float gBend = position.y * position.y;
float gGust = 0.5 + 0.5 * sin(dot(gP, uWind.xy) * 0.23 - uWind.w * 1.35 + sin(gP.y * 0.07) * 2.0);
vec2 gSway = uWind.xy * (0.04 + 0.2 * gGust * (0.4 + uWind.z)) * gH * gBend + gRot * vec2(0.0, (aRnd.w - 0.5) * 0.2) * gH * position.y;
vec2 gDp = gP - uPlayer.xz; float gPd = length(gDp); float gPush = (1.0 - smoothstep(0.1, 1.3, gPd)) * uPlayer.w;
gSway += gDp / max(gPd, 0.05) * gPush * 0.6 * gH * gBend + (vec2(fract(aRnd.z * 57.0), fract(aRnd.z * 131.0)) - 0.5) * 0.55 * gH * position.y;   // every clump leans its own way
vec3 gLocal = vec3(gP.x + gXZ.x + gSway.x, gF.r + gY - 0.05, gP.y + gXZ.y + gSway.y);
if (gH < 1e-3) gLocal = vec3(0.0, -1e4, 0.0);
vec3 objectNormal = vec3(0.0, 1.0, 0.0); vPN = objectNormal;
float gCell = floor(gR5 * 3.999);
float gU = fract(gR6 * 7.0) > 0.5 ? 1.0 - uv.x : uv.x;
vUvR = vec2((gU + mod(gCell, 2.0)) * 0.5, (uv.y * 0.996 + 0.002 + 1.0 - floor(gCell * 0.5)) * 0.5);
vInfo = vec4(uv.y, gF.b, gFar, 0.0);
vCol = mix(vec3(0.86, 0.76, 0.62), vec3(1.08, 1.02, 0.88), fract(gR5 * 13.0)) * mix(0.82, 1.08, vn(gP * 0.05));
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
/* PLANTS: small steppe plants and tiny pale flowers (tiles 7 and 8 of the shrub atlas), ankle high, in soft patches */
function herbVS() {
  return {
    vHead: COV_HEAD,
    vNormal: /* glsl */`
${PLACE}
float hPatch = vn(gP * 0.11 + 31.0), hFl = step(0.56, vn(gP * 0.16 + 7.0)) * step(0.45, fract(aRnd.w * 23.0));
float hOn = step(aRnd.z, smoothstep(0.02, 0.1, gF.g) * (0.12 + 0.88 * smoothstep(0.42, 0.72, hPatch)) * uCov.w) * step(0.01, gObjEx);
float gH = mix(uCovS.x, uCovS.y, gR6 * gR6) * mix(1.0, 1.25, hFl) * hOn * gFade * smoothstep(0.35, 1.2, gDist);
if (gH < 1e-3) COV_SKIP
vec2 gXZ = gRot * position.xz * gH * 1.5; float gY = position.y * gH;
vec2 gSway = uWind.xy * (0.02 + 0.07 * (0.5 + 0.5 * sin(dot(gP, uWind.xy) * 0.23 - uWind.w * 1.35))) * gH * position.y;
vec3 gLocal = vec3(gP.x + gXZ.x + gSway.x, gF.r + gY - 0.012, gP.y + gXZ.y + gSway.y);
vec3 objectNormal = vec3(0.0, 1.0, 0.0); vPN = objectNormal;
float hU = fract(gR5 * 7.0) > 0.5 ? 1.0 - uv.x : uv.x;
vUvR = vec2((2.0 + hFl + clamp(hU, 0.004, 0.996)) * 0.25, 0.5 + clamp(1.0 - uv.y, 0.004, 0.996) * 0.5);
vInfo = vec4(uv.y, gF.b, hFl, 0.0);
vCol = mix(vec3(0.86, 0.80, 0.66), vec3(1.12, 1.04, 0.86), fract(gR5 * 13.0));
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
const HERB_F = /* glsl */`
vec4 ct = texture(uCard, vUvR, -0.4);
{ vec2 ts = vec2(textureSize(uCard, 0)); vec2 dx = dFdx(vUvR) * ts, dy = dFdy(vUvR) * ts; float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  if (ct.a * (1.0 + mip * 0.25) < 0.4) discard; }
diffuseColor.rgb = ct.rgb * vCol * mix(vec3(0.62, 0.55, 0.38), vec3(0.72, 0.68, 0.62), vInfo.z) * mix(0.62, 1.0, smoothstep(0.0, 0.5, vInfo.x)) * mix(0.75, 1.0, vInfo.y);
`;
const CARD_F = /* glsl */`
vec4 ct = texture(uCard, vUvR, -0.6);
if (ct.a < mix(0.5, 0.28, vInfo.z)) discard;
vec3 bc = ct.rgb * vCol; bc = mix(vec3(dot(bc, vec3(0.3, 0.6, 0.1))), bc, 0.78) * vec3(0.98, 0.84, 0.40);
bc *= mix(vec3(0.3, 0.25, 0.2), vec3(1.0), smoothstep(0.0, 0.62, vInfo.x)) * mix(0.75, 1.0, vInfo.y);
diffuseColor.rgb = bc * 0.78;
`;
const CARD_N = 'normal = normalize((viewMatrix * vec4(normalize(vUp), 0.0)).xyz);\n';
const CARD_END = /* glsl */`
{
  vec3 cvV = normalize(cameraPosition - vWPos);
  float cvB = (pow(clamp(dot(-cvV, uSunDirW), 0.0, 1.0), 4.0) + 0.1) * vInfo.x;
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.86, 0.55) * uSunCol * cvB * 0.28 * sunVis;
}`;

// quest spots the wheat leaves open: the Sign, the monolith foot, the ridge viewpoint, the skull
const WHEAT_CLEAR = [[424, -512, 5], [410, -460, 7], [440, -591, 4], [443, -632, 9]];
/* ------------------------------------------------------------------ ?flora=2 wheat: modelled stalk groups near, sparse billboard groups far (tools/flora) */
const WHEAT_FIELD = /* glsl */`
// one field function for every ring: uneven drifts with thin, short edges and open gaps
float wF = vn(gP * 0.055) * 0.62 + vn(gP * 0.17 + 7.0) * 0.28 + vn(gP * 0.61 + 3.0) * 0.10;
float wDrift = smoothstep(0.43, 0.57, wF) * smoothstep(0.10, 0.55, gDens);        // thick patches, clear ground between them
float wClear = smoothstep(12.5, 15.5, length(gP - vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})));
${WHEAT_CLEAR.map(([x, z, r]) => `wClear *= smoothstep(${r.toFixed(1)}, ${(r + 3).toFixed(1)}, length(gP - vec2(${x.toFixed(1)}, ${z.toFixed(1)})));`).join('\n')}
float wOn = step(aRnd.z, wDrift * 2.4) * wClear * step(0.01, gObjEx);
// heights roll in swells across a patch and fall off at its edges
float wTall = min(mix(0.42, 0.95, smoothstep(0.0, 0.8, wDrift)) * (0.68 + 0.52 * smoothstep(0.22, 0.78, vn(gP * 0.16 + 2.0))) * mix(0.88, 1.12, gR6), 1.02);
float wD = gDist + (aRnd.w - 0.5) * 2.5;
float wH = wTall * wOn * gFade * smoothstep(uWL.x, uWL.y, wD) * (1.0 - smoothstep(uWL.z, uWL.w, wD));
if (wH < 0.03) COV_SKIP
// the wind as a large moving swell: the field leans and brightens in rolling bands
float wSw = swell(gP);
vec2 wSway = uWind.xy * (0.05 + (wSw - 0.4) * (0.22 + 0.5 * uWind.z));
vec2 gDp = gP - uPlayer.xz; float gPd = length(gDp); float gPush = (1.0 - smoothstep(0.15, 1.3, gPd)) * uPlayer.w;
wSway += gDp / max(gPd, 0.05) * gPush * 0.55;
vec3 wTint = mix(vec3(0.93, 0.92, 0.86), vec3(1.07, 1.03, 0.93), fract(gR5 * 13.0)) * (0.86 + 0.28 * wSw);
wTint = mix(wTint, wTint * vec3(0.80, 0.93, 0.84), smoothstep(0.60, 0.80, vn(gP * 0.045 + 21.0)));   // grey-green patches
`;
function wheatVS() {
  return {
    vHead: COV_HEAD + 'uniform vec4 uWL; attribute vec4 aCol;\n',
    vNormal: /* glsl */`
${PLACE}
${WHEAT_FIELD}
vec3 wq = position; wq.xz = gRot * wq.xz * 1.18;
float wBend = aCol.a;
float wFl = sin(uTime * 2.6 + aRnd.w * 40.0 + position.x * 9.0) * 0.012 * wBend;
vec3 gLocal = vec3(gP.x + wq.x + (wSway.x + wFl) * wBend * wH, gF.r + wq.y * wH * (1.0 - 0.45 * gPush) * smoothstep(0.2, 0.9, gDist) - length(wSway) * 0.3 * wBend * wH - 0.02, gP.y + wq.z + (wSway.y + wFl) * wBend * wH);
vec2 wN = gRot * normal.xz; vec3 objectNormal = normalize(vec3(wN.x, normal.y, wN.y)); vPN = objectNormal;
vUp = normalize(vec3(gF.r - fieldAt(gP + vec2(1.5, 0.0)).r, 1.5, gF.r - fieldAt(gP + vec2(0.0, 1.5)).r));
vCol = aCol.rgb * wTint; vUvR = uv;
vInfo = vec4(clamp(position.y / 1.1, 0.0, 1.0), gF.b, 0.0, 0.0);
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
function wheatCardVS() {
  return {
    vHead: COV_HEAD + 'uniform vec4 uWL;\n',
    vNormal: /* glsl */`
${PLACE}
${WHEAT_FIELD}
float gFar = smoothstep(18.0, 60.0, gDist);
vec2 wToC = (cameraPosition.xz - gP) / max(gDist, 1e-3), wR = vec2(wToC.y, -wToC.x);
float wW = 1.4 * mix(0.85, 1.2, fract(aRnd.w * 41.0)) * (1.0 + 0.55 * gFar);
float wB = position.y * position.y;
vec2 wXZ = gP + wR * position.x * wW + wSway * wB * wH + wToC * (fract(gR6 * 9.0) - 0.5) * position.y * 0.3;
vec3 gLocal = vec3(wXZ.x, gF.r + position.y * 1.4 * wH - length(wSway) * 0.3 * wB * wH - 0.04, wXZ.y);
vec3 objectNormal = vec3(0.0, 1.0, 0.0); vPN = objectNormal;
vUp = normalize(vec3(gF.r - fieldAt(gP + vec2(1.5, 0.0)).r, 1.5, gF.r - fieldAt(gP + vec2(0.0, 1.5)).r));
float wK = floor(gR5 * 7.999), wU = fract(gR6 * 7.0) > 0.5 ? 1.0 - uv.x : uv.x;
vUvR = vec2((mod(wK, 4.0) + clamp(wU, 0.004, 0.996)) / 4.0, (floor(wK / 4.0) + clamp(1.0 - uv.y, 0.004, 0.996)) / 2.0);
vCol = wTint;
vInfo = vec4(uv.y, gF.b, gFar, 0.0);
`,
    vBegin: 'vec3 transformed = gLocal;\n',
  };
}
const WHEAT_F = (card) => /* glsl */`
vec4 ct = texture(uCard, vUvR, ${card ? '-0.5' : '-0.3'});
{ vec2 dx = dFdx(vUvR) * vec2(textureSize(uCard, 0)), dy = dFdy(vUvR) * vec2(textureSize(uCard, 0)); float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  if (ct.a * (1.0 + mip * ${card ? '0.22' : '0.3'}) < ${card ? 'mix(0.45, 0.3, vInfo.z)' : '0.4'}) discard; }
vec3 bc = min(ct.rgb * vCol, vec3(0.86));
bc *= mix(0.6, 1.0, smoothstep(0.02, 0.6, vInfo.x)) * mix(0.75, 1.0, vInfo.y);   // the stand shades itself toward the ground
diffuseColor.rgb = bc * mix(vec3(0.76, 0.60, 0.42), vec3(0.88, 0.68, 0.47), smoothstep(0.4, 0.9, vInfo.x));   // straw gold: neither bleached white nor the King's saffron
`;
const WHEAT_N = 'vec3 cvN = mix(vUp, vPN * faceDirection, 0.5); cvN.y += 0.35; normal = normalize((viewMatrix * vec4(cvN, 0.0)).xyz);\n';
const WHEAT_END = /* glsl */`
{ // the ears pass the light only when the sun really is behind them
  vec3 cvV = normalize(cameraPosition - vWPos);
  float cvB = pow(clamp(dot(-cvV, uSunDirW), 0.0, 1.0), 6.0) * smoothstep(0.35, 0.9, vInfo.x);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.84, 0.5) * uSunCol * cvB * 0.55 * sunVis;
}`;
function wheatCardGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0.55, 0, 0.5, 0.55, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0.55, 1, 0.55, 0, 1, 1, 1], 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 0, 1]).flat(), 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]); return g;
}
const WHEAT_TIER = { low: 0.35, medium: 0.6, high: 1, ultra: 1 };

/* ------------------------------------------------------------------------------------------------ the cover */
export function createCover({ renderer, ground, ph, scene, cards, flora = null, herbs = null }) {
  const group = new THREE.Group(); group.name = 'ground_cover'; scene.add(group);
  const Gu = ground.uniforms, pools = [], R = rngf(1234);
  const uPlayer = { value: new THREE.Vector4(0, 0, 0, 0) };
  const sharedU = { ...Gu, uPhGrass: { value: ph.grass }, uPhSoil: { value: ph.soil }, uPhRock: { value: ph.rock }, uPlayer };

  function makePool(name, geo, { cell, grid, K, fade, scale, kind, dens = 1, bladesPer = 1, tex = null, flowers = false }) {
    const cells = grid * grid, M = cells * K, aCell = new Float32Array(M * 2), aRnd = new Float32Array(M * 4), rr = rngf(Math.floor(R() * 1e9));
    for (let i = 0; i < M; i++) { const c = i % cells; aCell[i * 2] = c % grid; aCell[i * 2 + 1] = Math.floor(c / grid); aRnd[i * 4] = rr(); aRnd[i * 4 + 1] = rr(); aRnd[i * 4 + 2] = rr(); aRnd[i * 4 + 3] = rr(); }
    const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    for (const at of ['aCell', 'aRnd']) g.deleteAttribute(at); g.setAttribute('aCell', new THREE.InstancedBufferAttribute(aCell, 2)); g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(aRnd, 4)); g.instanceCount = M;
    const uCov = { value: new THREE.Vector4(cell, grid, fade, dens) }, uCovS = { value: new THREE.Vector4(scale[0], scale[1], kind === 'rock' ? 1 : kind === 'twig' ? 2 : 0, kind === 'rock' ? 3 : 1) };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: kind === 'rock' ? 0.9 : 0.78, metalness: 0, side: kind === 'rock' ? THREE.FrontSide : THREE.DoubleSide });
    const sh = kind === 'rock' ? rockVS() : kind === 'herb' ? herbVS() : kind === 'card' ? cardVS(flowers) : bladeVS(); // PLANTS
    const slots = kind === 'herb' ? { ...sh, fHead: FRAG_HEAD + 'uniform sampler2D uCard;\n', fColor: HERB_F, fNormal: CARD_N, fEnd: CARD_END } // PLANTS
      : kind === 'card'
      ? { ...sh, fHead: FRAG_HEAD + 'uniform sampler2D uCard;\n', fColor: CARD_F, fNormal: CARD_N, fEnd: CARD_END }
      : kind === 'rock'
      ? { ...sh, fHead: FRAG_HEAD + 'uniform sampler2D uPhRock;\n' + FIELD_GLSL, fColor: ROCK_F, fNormal: ROCK_N, fEnd: ROCK_END }
      : { ...sh, fHead: FRAG_HEAD, fColor: BLADE_F, fNormal: BLADE_N, fEnd: BLADE_END };
    patchStandard(mat, 'demo-cover-' + kind + (flowers ? '-f' : ''), { ...slots, extraUniforms: { ...sharedU, uCov, uCovS, ...(tex ? { uCard: { value: tex } } : {}) } });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'cover_' + name; mesh.castShadow = false; mesh.receiveShadow = false; mesh.renderOrder = 0;
    group.add(mesh);
    const pool = { name, mesh, g, M, cells, K, cell, grid, fade, uCov, kind, blades: bladesPer, tris: geo.index.count / 3, aCell, aRnd, dens, frac: 1, count: 0 };
    pools.push(pool); return pool;
  }

  /* one ring of wheat: the grid is split between the variants (each cell holds one of them), so more shapes cost no extra instances */
  function makeWheat(name, geo, { cell, grid, fade, wl, variant = 0, variants = 1, card = false }) {
    const list = []; for (let j = 0; j < grid; j++) for (let i = 0; i < grid; i++) if ((i + 2 * j) % variants === variant) list.push([i, j]);
    const rr = rngf(5150 + Math.floor(cell * 100)), M = list.length, aCell = new Float32Array(M * 2), aRnd = new Float32Array(M * 4), rs = rngf(Math.floor(R() * 1e9));
    for (let i = M - 1; i > 0; i--) { const k = Math.floor(rr() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; } // quality thinning stays even
    list.forEach(([i, j], n) => { aCell[n * 2] = i; aCell[n * 2 + 1] = j; for (let k = 0; k < 4; k++) aRnd[n * 4 + k] = rs(); });
    const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(aCell, 2)); g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(aRnd, 4)); g.instanceCount = M;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    const sh = card ? wheatCardVS() : wheatVS(), uCov = { value: new THREE.Vector4(cell, grid, fade, 1) };
    patchStandard(mat, 'demo-wheat-' + (card ? 'card' : 'mesh'), { ...sh, fHead: FRAG_HEAD + 'uniform sampler2D uCard;\n', fColor: WHEAT_F(card), fNormal: WHEAT_N, fEnd: WHEAT_END,
      extraUniforms: { ...sharedU, uCov, uCovS: { value: new THREE.Vector4(1, 1, 0, 1) }, uWL: { value: new THREE.Vector4(...wl) }, uCard: { value: card ? flora.cards : flora.partsA } } });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'cover_' + name; group.add(mesh);
    if (!card) mesh.renderOrder = -1;   // near stalks first: the grass and ground under a patch then fail the depth test
    pools.push({ name, mesh, g, M, cells: M, K: 1, cell, grid, fade, uCov, kind: 'wheat', blades: 1, tris: geo.index.count / 3, aCell, aRnd, dens: 1, frac: 1, count: 0 });
  }

  /* near tufts / clumps (three shapes), mid-distance big clumps, dry stalks, pebbles, stones, twigs */
  const rg = rngf(77);
  const tuftA = bladeGeo(rg, { n: 15, R: 0.12, h0: 0.09, h1: 0.32, w: 0.0044, lean: 0.75, segs: 3 });
  const tuftB = bladeGeo(rg, { n: 14, R: 0.17, h0: 0.2, h1: 0.56, w: 0.0048, lean: 0.9, segs: 4 });
  const tuftC = bladeGeo(rg, { n: 6, R: 0.09, h0: 0.05, h1: 0.14, w: 0.004, lean: 0.55, segs: 2 });
  const bigT = bladeGeo(rg, { n: 11, R: 0.28, h0: 0.22, h1: 0.5, w: 0.0095, lean: 0.85, segs: 2 });
  const stalk = bladeGeo(rg, { n: 6, R: 0.14, h0: 0.55, h1: 0.95, w: 0.0034, lean: 0.42, segs: 5, ear: true });
  const P = {};
  P.tA = makePool('tuftA', tuftA, { cell: 1, grid: 40, K: 5, fade: 18, scale: [0.8, 1.3], kind: 'blade', bladesPer: 15 });
  P.tB = makePool('tuftB', tuftB, { cell: 1, grid: 40, K: flora ? 1 : 3, fade: 18, scale: [0.75, 1.25], kind: 'blade', bladesPer: 14 });
  P.tC = makePool('tuftC', tuftC, { cell: 1, grid: 40, K: 4, fade: 16, scale: [0.9, 1.4], kind: 'blade', bladesPer: 6 });
  P.mid = makePool('midClump', bigT, { cell: 2, grid: 44, K: 4, fade: 42, scale: [0.9, 1.5], kind: 'blade', bladesPer: 11 });
  if (!flora) P.stalk = makePool('stalks', stalk, { cell: 2, grid: 30, K: 3, fade: 28, scale: [0.8, 1.25], kind: 'blade', bladesPer: 6, dens: 0.45 });
  P.peb = [0, 1, 2].map((i) => makePool('pebble' + i, chipGeo(40 + i, 1, 0.55 + 0.1 * i), { cell: 2, grid: 26, K: 3, fade: 24, scale: [0.03, 0.11], kind: 'rock', dens: 1 }));
  P.stone = [0, 1].map((i) => makePool('stone' + i, chipGeo(60 + i, 2, 0.6 + 0.12 * i), { cell: 5, grid: 24, K: 2, fade: 55, scale: [0.14, 0.42], kind: 'rock', dens: 0.5 }));
  P.twig = [0, 1].map((i) => makePool('twig' + i, twigGeo(rngf(90 + i), 0.35 + 0.25 * i), { cell: 2, grid: 24, K: 2, fade: 20, scale: [0.8, 1.4], kind: 'twig', dens: 0.65 }));
  P.carpet = makePool('carpet', bladeGeo(rg, { n: 9, R: 0.2, h0: 0.035, h1: 0.11, w: 0.0035, lean: 0.9, segs: 2 }), { cell: 0.55, grid: 34, K: 1, fade: 9, scale: [0.7, 1.4], kind: 'blade', bladesPer: 9, dens: 5.5 });
  P.grit = makePool('grit', rockGeo(71, 0, 0.6, 0.35), { cell: 0.8, grid: 22, K: 3, fade: 8.5, scale: [0.012, 0.042], kind: 'rock', dens: 2.2 });
  // PLANTS: short dry grass of its own height and tone over the open ground out to 30 m, and small plants / flowers
  P.short = makePool('shortGrass', bladeGeo(rg, { n: 8, R: 0.15, h0: 0.07, h1: 0.25, w: 0.0052, lean: 0.8, segs: 1 }), { cell: 1.25, grid: 48, K: 2, fade: 30, scale: [0.55, 1.5], kind: 'blade', bladesPer: 8, dens: 3.8 });
  if (herbs) P.herb = makePool('herbs', cardGeo(), { cell: 1.1, grid: 48, K: 1, fade: 26, scale: [0.09, 0.24], kind: 'herb', tex: herbs, dens: 0.8 });
  // painted wheat drifts and wildflower patches: the mid distance (to ~115 m) of the steppe
  if (flora) {
    for (let v = 0; v < 4; v++) {
      makeWheat('wheatNear' + v, flora.wheat.nodes[`w${v}_lod0`].wheat, { cell: 0.75, grid: 28, fade: 400, wl: [-9, -8, 6, 6.01], variant: v, variants: 4 });
      makeWheat('wheatMid' + v, flora.wheat.nodes[`w${v}_lod1`].wheat, { cell: 0.75, grid: 56, fade: 400, wl: [6, 6.01, 16.5, 19.5], variant: v, variants: 4 });
    }
    makeWheat('wheatFar', wheatCardGeo(), { cell: 1.35, grid: 166, fade: 112, wl: [15, 18.5, 1e5, 1e5 + 1], card: true });
  }
  else if (cards?.wheat) makePool('wheatCards', cardGeo(), { cell: 1.35, grid: 166, K: 1, fade: 112, scale: [0.55, 1.05], kind: 'card', tex: cards.wheat, dens: 1.0 });
  if (cards?.flowers) makePool('flowerCards', cardGeo(), { cell: 2.2, grid: 60, K: 1, fade: 64, scale: [0.4, 0.7], kind: 'card', tex: cards.flowers, dens: 0.8, flowers: true });

  const TIER = { low: 0.2, medium: 0.5, high: 0.78, ultra: 1.0 };
  let tier = 'high', frac = TIER.high, enabled = true;
  function setQuality(q) { tier = q; frac = TIER[q] ?? 0.78; for (const p of pools) { p.frac = p.kind === 'wheat' ? WHEAT_TIER[q] ?? 1 : frac; p.g.instanceCount = Math.max(1, Math.round(p.M * p.frac)); } group.visible = enabled; }
  setQuality('high');

  const info = { tufts: 0, blades: 0, rocks: 0, twigs: 0, instances: 0, tris: 0, tier };
  const fo = [0, 0, 0, 0], lastCam = new THREE.Vector3();
  function computeInfo(cam) {
    let tufts = 0, blades = 0, rocks = 0, twigs = 0, inst = 0, tris = 0;
    for (const p of pools) {
      if (p.kind === 'wheat') continue;
      const n = p.g.instanceCount, cx = Math.floor(cam.x / p.cell), cz = Math.floor(cam.z / p.cell), bx = cx - p.grid / 2, bz = cz - p.grid / 2, ds = p.uCov.value.w;
      let vis = 0;
      for (let i = 0; i < n; i++) {
        const ax = p.aCell[i * 2], az = p.aCell[i * 2 + 1], wx = bx + (((ax - bx) % p.grid) + p.grid) % p.grid, wz = bz + (((az - bz) % p.grid) + p.grid) % p.grid;
        const x = (wx + p.aRnd[i * 4]) * p.cell, z = (wz + p.aRnd[i * 4 + 1]) * p.cell, d = Math.hypot(x - cam.x, z - cam.z);
        const fade = 1 - ground.smooth(p.fade * 0.74, p.fade, d + (p.aRnd[i * 4 + 3] - 0.5) * p.fade * 0.1); if (fade <= 0.02) continue;
        ground.fieldAt(x, z, fo); const dens = (p.kind === 'rock' ? fo[3] : fo[1]) * ds; if (p.aRnd[i * 4 + 2] < dens) vis++;
      }
      p.count = vis; inst += vis; tris += vis * p.tris;
      if (p.kind === 'card' || p.kind === 'herb') { /* cards: counted as instances only */ } else if (p.kind === 'blade') { tufts += vis; blades += vis * p.blades; } else if (p.kind === 'rock') rocks += vis; else twigs += vis;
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
      lastCam.copy(cam);
    },
    summary() { computeInfo(lastCam); return `grass ${info.tufts} tufts (${(info.blades / 1000).toFixed(0)}k blades) | pebbles+stones ${info.rocks} | twigs ${info.twigs} | ${(info.tris / 1000).toFixed(0)}k tris | ${info.tier}`; },
  };
}
