/** The Fool's drawn look: hard shade steps with the picture's colours, painted shadow shapes and ink (data textures), a varying ink hull,
 *  cold rim light, and the glowing eyes. Colours are pre-compensated for the game's exposure + ACES + noon grade, so they land on screen as painted. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const C = (h) => new THREE.Color(h); // hex -> linear
const INK = '#0c0d15';
const PAL = { // deep, mid, light, lit
  mask: ['#1c1e28', '#3e4456', '#727888', '#c2c5ce'], horn: ['#191c27', '#282e3f', '#40465a', '#bfc2cb'],
  cowl: ['#13080d', '#31171c', '#572a30', '#86494b'], teeth: ['#121216', '#27272a', '#444341', '#66645f'],
  tan: ['#1d1c21', '#4f4b48', '#8b8378', '#c0b8a8'], dark: ['#07070b', '#07070b', '#0a0a10', '#0a0a10'],
  rim: ['#232736', '#4d5367', '#868b9c', '#c4c7d0'], melt: ['#343a4e', '#73798f', '#acb1c0', '#d0d3dc'], chain: ['#1a1c27', '#464c5d', '#848a9b', '#c6c9d3'], core: ['#171a26', '#424a60', '#6b7690', '#aab4c8'],
  red: ['#100509', '#18070b', '#35131a', '#a96368'], corset: ['#08090c', '#15181e', '#262a33', '#5c626e'], silver: ['#2a2f3d', '#4c5468', '#747d92', '#a9b1c2'], ruffin: ['#151826', '#262b3d', '#3b4155', '#555b70'], embroid: ['#000000', '#000000', '#000000', '#000000'],
  capred: ['#14080c', '#2c1218', '#622e37', '#92545a'],
  sash: ['#171011', '#261b1b', '#48372f', '#857066'], skin: ['#1f222f', '#404658', '#727889', '#b4b9c5'], ruff: ['#1c1f2e', '#373d51', '#5b6177', '#8b91a5'],
  shoe: ['#232120', '#5a554f', '#99938a', '#d2ccc2'],
};
/** metres per pixel of the picture, and the colours tools/fool/front.py measured in it (red, white: deep .. lit) */
const K = 3.0 / (890 - 68);
const PIC = [['#210f14', '#321921', '#43232a', '#9c585e'], ['#333743', '#53596d', '#8f9ab0', '#ccd7ea']];
/** ink is never plain black: warm on cloth, blue-grey on white */
const INKS = { red: '#220b0f', capred: '#160609', cowl: '#220b0f', sash: '#1f1311', corset: '#08090d', shoe: '#2a2422', skin: '#1b2031', mask: '#161a29', horn: '#1b2031', ruff: '#181c2c', ruffin: '#10121c', rim: '#1b2031' };
const FACE_PIC = ['#1d2231', '#4b5264', '#8b95aa', '#cbd7ee'];    // sampled off the two close-ups
const HULL = { mask: 0.0022, horn: 0.0022, cowl: 0.0016, teeth: 0.0011, rim: 0.0007, melt: 0.0006, tan: 0.0012, chain: 0.0007,
  red: 0.0036, capred: 0.0018, corset: 0.005, silver: 0.0012, sash: 0.0032, skin: 0.0034, ruff: 0.0018, ruffin: 0.001, shoe: 0.005 };

export const foolShared = {
  uExposure: { value: 0.527 }, uSunDir: { value: new THREE.Vector3(-0.5, 0.65, 0.55).normalize() }, uShade: { value: 0 },
  uFront: { value: null }, uHornProj: { value: new THREE.Vector4() },
  uEyeI: { value: 0 }, uGlow: { value: 1 }, uEyeL: { value: new THREE.Vector3() }, uEyeR: { value: new THREE.Vector3() }, uHeight: { value: 1080 }, uScale: { value: 1 },
};
/** display-linear colour -> the HDR value the game's post chain turns back into it */
export const GRADE_INV = /* glsl */`
uniform float uExposure;
vec3 invGrade(vec3 y){
  y = clamp(y, 0.0, 0.93); vec3 t = y;
  for (int i = 0; i < 4; i++) { vec3 f = 0.72 * t + 0.28 * t * t * (3.0 - 2.0 * t); vec3 d = 0.72 + 0.28 * (6.0 * t - 6.0 * t * t); t -= (f - y) / d; }
  float l = dot(t, vec3(0.2126, 0.7152, 0.0722)); t = clamp(l + (t - l) / 0.9, 0.0, 0.97);
  vec3 A = 2.43 * t - 2.51, B = 0.59 * t - 0.03, K = 0.14 * t;
  return max((-B - sqrt(max(B * B - 4.0 * A * K, 0.0))) / (2.0 * A), 0.0) / uExposure;
}`;
const VERT = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
varying vec2 vUv; varying vec3 vN, vW, vO, vRN;
#ifdef REST
  attribute vec3 _rest, _restn;    // heap.glb: where this vertex sat on the standing figure
#endif
void main(){
  vUv = uv; vO = position; vRN = normal;
  #ifdef REST
    vO = _rest; vRN = _restn;
  #endif
  vec3 objectNormal = normal; vec3 transformed = position;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vN = normalize(mat3(modelMatrix) * objectNormal);
  vec4 w = modelMatrix * vec4(transformed, 1.0); vW = w.xyz;
  vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
#include <fog_pars_fragment>
uniform vec3 uPal[4]; uniform vec3 uInk; uniform vec2 uGrad; uniform sampler2D uMap; uniform float uShade, uEyeI, uScale; uniform vec3 uSunDir, uEyeL, uEyeR;
uniform mat4 modelMatrix;
varying vec2 vUv; varying vec3 vN, vW, vO, vRN;
#ifdef PROJ
  uniform sampler2D uFront; uniform vec4 uProj; uniform vec3 uChan;
#endif
#if defined(PROJ) || defined(FACE) || defined(MELT)
  uniform vec3 uPic[4];
  vec3 pic(float l){    // the picture's own colours, mixed as on screen, then made linear
    l = clamp(l, 0.0, 3.0);
    vec3 c = mix(uPic[0], uPic[1], clamp(l, 0.0, 1.0)); c = mix(c, uPic[2], clamp(l - 1.0, 0.0, 1.0)); return pow(mix(c, uPic[3], clamp(l - 2.0, 0.0, 1.0)), vec3(2.2)); }
#endif
${GRADE_INV}
vec3 ramp(float l){ l = clamp(l, 0.0, 3.0); float w = clamp(fwidth(l) * 0.75, 0.04, 0.5);
  #ifdef SOFT
    w = 0.46;    // painted: crisp where the drawing is crisp, melting where it is soft
  #endif
  vec3 c = mix(uPal[0], uPal[1], smoothstep(0.5 - w, 0.5 + w, l)); c = mix(c, uPal[2], smoothstep(1.5 - w, 1.5 + w, l)); return mix(c, uPal[3], smoothstep(2.5 - w, 2.5 + w, l)); }
void main(){
  vec3 V = normalize(isOrthographic ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : cameraPosition - vW);
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  float ink = 0.0, lv = 2.0, nick = 0.0;
  vec3 ln = n;
  #ifdef MASK
    // face-friendly normals: a smooth egg, so light makes big clean shapes
    vec3 egg = normalize((vO - vec3(0.0, -0.005, -0.055)) / vec3(0.0064, 0.0150, 0.0060));
    ln = normalize(mix(n, normalize(mat3(modelMatrix) * egg), 0.8));
  #endif
  float ndl = dot(ln, uSunDir);
  #if defined(MASK) || defined(TEETH)
    ndl = max(ndl, dot(ln, V) * 0.95 - 0.15);
  #endif
  #ifdef PAINTED
    vec4 d = texture2D(uMap, vUv, -0.8);
    float iw = clamp(fwidth(d.r) * 0.7, 0.2, 0.45); ink = 1.0 - smoothstep(0.52 - iw, 0.52 + iw, d.r); lv = d.g * 3.0; nick = d.b;
    #ifdef PROJ
    {
      vec3 rn = normalize(vRN);
      #ifdef CAPE
        if (!gl_FrontFacing && rn.z < 0.0) rn = -rn;    // a folded triangle shows its back: paint it like the front
      #endif
      #ifdef REDMAP    // drawn levels of the sides and back, on the picture's scale
        lv = lv < 1.0 ? lv : (lv < 2.0 ? mix(1.0, 2.1, lv - 1.0) : mix(2.1, 2.75, lv - 2.0));
      #endif
      vec2 pp = vec2(uProj.y + uProj.x * vO.x, uProj.w + uProj.z * vO.y);
      float front = dot(texture2D(uFront, vec2(pp.x / 300.0, 1.0 - pp.y / 900.0)).rgb, uChan) * 3.0;
      float fw = smoothstep(0.22, 0.68, rn.z);
      #ifdef HORN
        fw = 1.0;
      #endif
      #ifdef HORN
        float near = smoothstep(0.12, 0.34, fwidth(pp.x));    // blown up in a close view the picture is mush: the drawn horn then
        lv = mix(lv, front, near); ink *= 1.0 - near;
        lv = mix(lv, max(lv, 1.8), 1.0 - smoothstep(0.1, 0.7, abs(rn.z)));    // the flanks of the horn stay pale
      #else
        #ifdef REDMAP      // the painted back
          float bk = smoothstep(0.15, -0.35, rn.z);
          float drawn = texture2D(uFront, vec2(pp.x / 300.0, 1.0 - pp.y / 900.0)).b * 3.0;
          #ifdef CAPE
            lv = mix(lv, 1.8, smoothstep(0.6, 0.82, abs(rn.x)));      // plain flanks: no rows of scratches
          #endif
          lv = mix(lv, drawn, bk); ink *= 1.0 - bk;
        #endif
        lv = mix(lv, front, fw); ink *= 1.0 - fw;
        #ifdef CAPE
          ink = 0.0;      // its lines are part of the painted tones
        #endif
      #endif
    }
    #elif defined(CLOTH)
      lv -= (1.0 - smoothstep(-0.30, -0.16, ndl)) * 0.75;    // the drawing carries the shadows; the sun only darkens what turns right away
    #else
      lv -= (1.0 - smoothstep(-0.22, -0.14, ndl)) * 1.0;
      lv += smoothstep(0.86, 0.9, ndl) * step(1.5, lv) * 0.5;
      #ifdef BODY
        lv -= (1.0 - smoothstep(0.0, 0.14, ndl)) * 0.55;
      #endif
    #endif
    #ifdef FACE
    lv = d.g * 3.0;    // the picture's own tones; the light below only tints them
  #endif
  #if defined(HORN) && !defined(PROJ)
      lv -= 1.0 - smoothstep(0.34, 0.42, ndl);
    #endif
  #else
    lv = 0.9 + smoothstep(-0.05, 0.02, ndl) * 1.05 + smoothstep(0.6, 0.66, ndl) * 0.9;
  #endif
  #ifdef TEETH
    lv = 1.9 + smoothstep(-0.05, 0.02, ndl) * 0.45 + smoothstep(0.45, 0.6, ndl) * 0.45;
    lv -= (1.0 - smoothstep(0.1, 0.42, vUv.y)) * 1.1;    // grey-beige at the root
    ink = max(ink, smoothstep(0.66, 0.84, 1.0 - abs(dot(n, V))));    // every tooth outlined
    float ed = abs(fract(vUv.x * 2.0) - 0.5); ink = max(ink, (1.0 - smoothstep(0.02, 0.06, ed)) * step(0.3, vUv.y) * step(vUv.y, 0.55) * 0.0);
  #endif
  #ifdef TAN
    lv = 2.0 + step(0.5, vUv.x) * 0.9 - step(0.7, vUv.x) * 1.0 - (1.0 - smoothstep(0.12, 0.2, vUv.y)) - step(0.0, -ndl) * 0.6;
    float e = min(vUv.x, 1.0 - vUv.x); ink = 1.0 - smoothstep(0.02, 0.06, e);
    float hat = abs(fract(vUv.y * 34.0 + vUv.x * 5.0) - 0.5);
    ink = max(ink, (1.0 - smoothstep(0.07, 0.16, hat)) * step(0.68, vUv.x) * step(vUv.x, 0.93) * step(0.08, vUv.y) * step(vUv.y, 0.72));
    ink = max(ink, (1.0 - smoothstep(0.02, 0.05, abs(vUv.x - 0.45 - 0.08 * sin(vUv.y * 9.0)))) * step(0.15, vUv.y) * step(vUv.y, 0.8));
    // worn: soft stains, and dense hatching in the shaded side and inside the curls
    float wn = sin(vUv.y * 47.0 + 3.0 * sin(vUv.x * 11.0)) * sin(vUv.y * 19.0 - vUv.x * 17.0);
    lv -= smoothstep(0.25, 0.6, wn) * 0.55;
    float h2 = abs(fract(vUv.y * 90.0 - vUv.x * 9.0) - 0.5);
    ink = max(ink, (1.0 - smoothstep(0.1, 0.22, h2)) * max(smoothstep(0.72, 0.82, vUv.y), step(vUv.x, 0.2) * step(0.4, sin(vUv.y * 23.0))) * 0.85);
  #endif
  #ifdef COWL
    float cx = vUv.x * 190.0 + 2.6 * sin(vUv.y * 23.0 + vUv.x * 31.0);
    float fo = sin(cx) * 0.7 + sin(cx * 0.43 + 9.0 * vUv.y) * 0.5;
    float am = 0.22 + 0.78 * smoothstep(0.68, 0.86, vUv.y);    // folds and tongues beside the face, quiet on the neck
    lv = 1.45 + (smoothstep(0.15, 0.65, fo) * 1.0 - smoothstep(0.25, 0.8, -fo) * 0.9) * am + smoothstep(-0.1, 0.5, ndl) * 0.3;
    ink = max(ink, (1.0 - smoothstep(0.03, 0.12, abs(fo + 0.55))) * step(0.1, sin(vUv.y * 41.0 + vUv.x * 57.0)) * 0.7 * am);
  #endif
  #ifdef MELT
    lv = 2.25 + smoothstep(-0.3, 0.55, ndl) * 0.75;
  #endif
  #if defined(MASK) || defined(TEETH)
    float far = isOrthographic ? 0.0 : smoothstep(1.4, 2.8, length(cameraPosition - vW));
    #ifdef TEETH
      lv += far * 1.1;
    #else
    #endif      // from a distance the white face lifts while eye holes and mouth stay black
  #endif
  #if !defined(PROJ) && !defined(FACE) && !defined(MELT)
    lv -= uShade * 0.35;
  #endif
  vec3 col = ramp(lv);
  // soft gradients inside the hard shapes: lighter toward the light, darker downward
  #ifdef PROJ
    col = pic(lv) * mix(PROJ_LO, 1.05, smoothstep(-0.45, 1.0, dot(ln, uSunDir))) * (1.0 - 0.18 * uShade);    // the light only tints and dims the drawing
  #elif defined(FACE) || defined(MELT)
    col = pic(lv) * mix(0.90, 1.07, smoothstep(-0.45, 1.0, dot(ln, uSunDir))) * (1.0 - 0.12 * uShade);    // drawn tones stay, also at noon
  #else
  col *= mix(0.80, 1.13, smoothstep(-0.45, 1.0, dot(ln, uSunDir))) * mix(0.78, 1.08, smoothstep(uGrad.x, uGrad.y * 0.92, vO.y));
  #endif
  #if defined(CLOTH) && defined(BODY) && !defined(PROJ)
    col *= 0.45 + 1.1 * texture2D(uMap, vUv).b;    // painted soft gradients
  #endif
  #ifdef FACE
    col *= 1.0 + far * 0.18;    // a little lift so the face carries over distance
  #endif
  #if defined(CLOTH) && !defined(PROJ)
    if (!gl_FrontFacing) col = ramp(min(lv, 0.8));    // the inside of the cloth stays in shadow
  #endif
  // cold rim of its own, a crisp sliver on the turned-away edge
  float fr = 1.0 - abs(dot(n, V));
  #ifdef TEETH
    col *= 1.0 + far * 0.9 + smoothstep(6.0, 14.0, length(cameraPosition - vW)) * 0.9;    // light teeth in a dark mouth: the grin reads from afar
  #endif
  #if !defined(DARK) && !defined(CLOTH) && !defined(PROJ) && !defined(FACE) && !defined(MELT)
    float rim = smoothstep(0.70, 0.76, fr) * smoothstep(-0.25, 0.3, n.y);
    #ifdef CLOTH
      col = mix(col, vec3(0.45, 0.25, 0.40), rim * 0.22);
    #else
      col = mix(col, vec3(0.44, 0.49, 0.62), rim * 0.40);
    #endif
  #endif
  #if !defined(TAN) && !defined(CAPE)
  if (!gl_FrontFacing) col = vec3(0.0022, 0.0022, 0.004);
  #endif
  #ifdef CLOTH
    col *= 1.0 - 0.24 * smoothstep(0.3, 0.9, fr);    // the light falls off toward the edges
  #endif
  col = mix(col, uInk, ink * 0.88);
  #ifdef BODY
    #ifdef CAPE
    if (false) {
    #else
    if (gl_FrontFacing == false) {
    #endif
      #ifdef SHOE
        col = uPal[2] * 0.7;
      #else
        col = mix(uPal[0], uInk, 0.25);
      #endif
    }
  #endif
  // cold light of the lit eyes
  if (uEyeI > 0.0 && gl_FrontFacing) {
    vec3 a = uEyeL - vW, b = uEyeR - vW; float da = length(a), db = length(b);
    float near = min(da, db) / uScale; vec3 to = normalize(da < db ? a : b);
    float face = smoothstep(-0.35, 0.1, dot(n, to) + 0.15);
    float g = (1.0 - smoothstep(0.0165, 0.018, near)) * 0.26 + (1.0 - smoothstep(0.012, 0.055, near)) * 0.06;
    col += vec3(0.28, 0.55, 0.85) * g * face * uEyeI * (1.0 - ink * 0.85);
  }
  gl_FragColor = vec4(invGrade(col), 1.0);
  #include <fog_fragment>
}`;
function toon(kind, map, grad) {
  const U = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  Object.assign(U, foolShared, { uPal: { value: PAL[kind].map(C) }, uInk: { value: C(INKS[kind] || INK) }, uMap: { value: map || null }, uGrad: { value: new THREE.Vector2(...grad) } });
  const defines = {};
  const chan = kind === 'red' || kind === 'capred' ? 0 : kind === 'horn' ? 1 : -1;
  if (chan >= 0 && map) {
    defines.PROJ = 1; defines.PROJ_LO = chan === 1 ? '0.93' : '0.80'; if (chan === 0) defines.REDMAP = 1; if (kind === 'capred') defines.CAPE = 1;
    U.uProj = kind === 'horn' ? foolShared.uHornProj : { value: new THREE.Vector4(1 / K, 150, -1 / K, 890) };
    U.uChan = { value: new THREE.Vector3().setComponent(chan, 1) };
    U.uPic = { value: PIC[chan].map((h) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255))) };
  }
  if (kind === 'mask' || (kind === 'rim' && map)) { defines.MASK = 1; defines.FACE = 1; }
  if (kind === 'melt') defines.MELT = 1;
  if (defines.FACE || defines.MELT) U.uPic = { value: FACE_PIC.map((h) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255))) };
  if (map) defines.PAINTED = 1;
  if (kind === 'horn') defines.HORN = 1;
  if (grad[1] > 1) defines.BODY = 1;
  if (kind === 'shoe') defines.SHOE = 1;
  if (kind === 'red' || kind === 'capred' || kind === 'sash' || kind === 'cowl') defines.CLOTH = 1;
  if (kind === 'red' || kind === 'cowl') defines.SOFT = 1;
  if (kind === 'cowl') defines.COWL = 1;
  if (kind === 'teeth') defines.TEETH = 1; if (kind === 'tan') defines.TAN = 1; if (kind === 'dark') defines.DARK = 1;
  return new THREE.ShaderMaterial({ name: 'fool-' + kind, uniforms: U, defines, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, fog: true });
}
/* ink hull: width varies along the line and is held between 0.5 and 3.4 px (at 1080p) */
function hullMaterial(width, kind) {
  const U = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  Object.assign(U, foolShared, { uInk: { value: C(INKS[kind] || INK) }, uMid: { value: C(PAL[kind][1]) }, uW: { value: width } });
  return new THREE.ShaderMaterial({
    name: 'fool-ink', uniforms: U, side: THREE.BackSide, fog: true, defines: kind === 'capred' ? { CHEST: 1 } : {},
    vertexShader: /* glsl */`
      #include <common>
      #include <skinning_pars_vertex>
      #include <fog_pars_vertex>
      uniform float uW, uHeight, uScale; attribute vec3 hullN; varying float vFar;
      void main(){
        vec3 objectNormal = hullN; vec3 transformed = position;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vec3 n = normalize(normalMatrix * objectNormal);
        float ppm = projectionMatrix[1][1] * uHeight * 0.5 / (isOrthographic ? 1.0 : max(-mvPosition.z, 0.05));
        vec3 p = position * 140.0;
        float v = 0.95 + 0.25 * sin(p.x * 0.3 + p.y * 0.22) * sin(p.y * 0.35 - p.z * 0.27) + 0.3 * clamp(-n.y, 0.0, 1.0);    // slow swell: no beads
        float k = uHeight / 1080.0;
        float raw = uW * uScale * ppm * v; float px = clamp(raw, 0.6 * k, 3.4 * k * max(v, 0.6));
        #ifdef CHEST
          float inner = (1.0 - smoothstep(0.23, 0.27, abs(position.x))) * step(2.14, position.y) * (1.0 - step(2.7, position.y)) * step(-0.1, position.z);
          px = mix(px, 0.0, inner); mvPosition.z -= 0.03 * inner;    // sunk under the cloth: no stray marks
        #endif
        vFar = smoothstep(1.6 * k, 0.4 * k, raw);
        mvPosition.xyz += n * (px / ppm);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <fog_pars_fragment>
      uniform vec3 uInk, uMid; varying float vFar; ${GRADE_INV}
      void main(){ gl_FragColor = vec4(invGrade(mix(uInk, uMid, vFar * 0.75)), 1.0);
        #include <fog_fragment>
      }`,
  });
}
/** Soft cold halo: one quad per limb segment, pushed behind the body, fading to nothing over ~5 % of the figure's height. Overlaps keep
 *  the brightest value (no seams, no build-up). list: {a, b: bone, pa, pb: rest world points, ra, rb, col, on?: () => boolean} */
export function makeGlow(list, margin = 0.15, floor = true) {
  const n = list.length, pos = [], ids = [], idx = [];
  list.forEach((c, i) => {
    c.la = c.a.worldToLocal(new THREE.Vector3(...c.pa)); c.lb = c.b.worldToLocal(new THREE.Vector3(...c.pb));
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, 0); ids.push(i); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('cid', new THREE.Float32BufferAttribute(ids, 1));
  const uA = list.map(() => new THREE.Vector4()), uB = list.map(() => new THREE.Vector4()), uC = list.map((c) => new THREE.Vector3(...c.col));
  const m = new THREE.ShaderMaterial({
    name: 'fool-halo', uniforms: { ...foolShared, uA: { value: uA }, uB: { value: uB }, uC: { value: uC }, uM: { value: margin }, uFloor: { value: floor ? 1 : 0 } },
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform vec4 uA[${n}], uB[${n}]; uniform vec3 uC[${n}]; uniform float uM, uScale; attribute float cid;
      varying vec2 vP, vA, vB; varying vec3 vC; varying vec4 vR;
      void main(){
        int i = int(cid + 0.5); vec3 a = (viewMatrix * vec4(uA[i].xyz, 1.0)).xyz, b = (viewMatrix * vec4(uB[i].xyz, 1.0)).xyz;
        vec2 ab = b.xy - a.xy; float l = length(ab); vec2 u = l > 1e-4 ? ab / l : vec2(1.0, 0.0), v = vec2(-u.y, u.x);
        float M = uM * uScale, R = max(uA[i].w, uB[i].w) + M;
        vec2 p = (position.x < 0.0 ? a.xy - u * R : b.xy + u * R) + v * position.y * R;
        float z = (a.z + b.z) * 0.5, zz = z - 0.32 * uScale;
        vP = p; vA = a.xy; vB = b.xy; vC = uC[i]; vR = vec4(uA[i].w, uB[i].w, uA[i].y, uB[i].y);
        gl_Position = projectionMatrix * vec4(isOrthographic ? p : p * (zz / min(z, -0.05)), zz, 1.0);
        if (R <= M) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uGlow, uExposure, uM, uScale, uFloor; varying vec2 vP, vA, vB; varying vec3 vC; varying vec4 vR;
      void main(){
        vec2 ab = vB - vA; float h = clamp(dot(vP - vA, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
        float d = length(vP - vA - ab * h) - mix(vR.x, vR.y, h);
        float g = 1.0 - smoothstep(-0.01, uM * uScale, d); g = g * g * sqrt(g);
        g *= mix(1.0, smoothstep(0.08, 0.5, mix(vR.z, vR.w, h) / uScale), uFloor);    // nothing round the feet on the ground
        gl_FragColor = vec4(vC * g * uGlow / uExposure, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.name = 'halo';
  const p = new THREE.Vector3(), sc = new THREE.Vector3();
  mesh.onBeforeRender = () => {
    list.forEach((c, i) => {
      const k = c.a.getWorldScale(sc).x, on = c.on ? c.on() : true;
      c.a.localToWorld(p.copy(c.la)); uA[i].set(p.x, p.y, p.z, on ? c.ra * k : 0);
      c.b.localToWorld(p.copy(c.lb)); uB[i].set(p.x, p.y, p.z, on ? c.rb * k : 0);
    });
  };
  return mesh;
}
export const HALO_WHITE = [0.052, 0.060, 0.082];
/* the chain's core line: never thinner than a pixel, so the chain does not break into dots far away */
function coreMaterial() {
  return new THREE.ShaderMaterial({
    name: 'fool-core', uniforms: { ...foolShared, uMid: { value: C('#59647c') } },
    vertexShader: /* glsl */`
      #include <common>
      #include <skinning_pars_vertex>
      uniform float uHeight; attribute vec3 hullN;
      void main(){
        vec3 objectNormal = hullN; vec3 transformed = position;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0); vec3 n = normalize(normalMatrix * objectNormal);
        float ppm = projectionMatrix[1][1] * uHeight * 0.5 / (isOrthographic ? 1.0 : max(-mv.z, 0.05));
        mv.xyz += n * max(0.0, 0.6 / ppm - 0.0005); gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`uniform vec3 uMid; ${GRADE_INV} void main(){ gl_FragColor = vec4(invGrade(uMid), 1.0); }`,
  });
}
function smoothNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, map = new Map(), key = (i) => `${Math.round(p.getX(i) * 4000)},${Math.round(p.getY(i) * 4000)},${Math.round(p.getZ(i) * 4000)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), v = map.get(k) || [0, 0, 0]; v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i); map.set(k, v); }
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = map.get(key(i)), l = Math.hypot(...v) || 1; a.set([v[0] / l, v[1] / l, v[2] / l], i * 3); }
  g.setAttribute('hullN', new THREE.BufferAttribute(a, 3));
}
/* eyes: white-blue disc with a scratchy swirl (HDR, so the game's bloom may add to it), and a halo that does not need it */
const eyeDisc = () => new THREE.ShaderMaterial({
  uniforms: { ...foolShared, uTime: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */`
    uniform float uTime, uEyeI; varying vec2 vUv; ${GRADE_INV}
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
      vec3 col = mix(vec3(0.93, 0.93, 0.93), vec3(0.45, 0.72, 0.93), smoothstep(0.55, 0.98, r));
      float sw = sin(a + r * 17.0 - uTime * 1.7 + 0.8 * sin(a * 3.0 + r * 5.0));
      float sc = smoothstep(0.45, 0.75, sw) * smoothstep(0.12, 0.35, r) * (1.0 - smoothstep(0.82, 0.95, r)) * step(-0.3, sin(a * 3.0 - r * 9.0 + 2.0));
      col = mix(col, vec3(0.22, 0.45, 0.72), sc);
      vec3 hdr = invGrade(col) * (1.0 + 1.3 * (1.0 - smoothstep(0.0, 0.4, r)));
      gl_FragColor = vec4(mix(vec3(0.002), hdr, clamp(uEyeI, 0.0, 1.0)), 1.0);
    }`,
});
const eyeHalo = (side) => new THREE.ShaderMaterial({
  uniforms: { ...foolShared, uSide: { value: side } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    uniform float uScale, uHeight, uSide; varying vec2 vUv; varying float vFar;
    void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float ppm = projectionMatrix[1][1] * uHeight * 0.5 / (isOrthographic ? 1.0 : max(-mv.z, 0.05));
      float grow = max(1.0, 9.0 * uHeight / 1080.0 / (0.066 * uScale * ppm));   // never under 11 px: the lit eyes must read at 25 m
      vFar = grow;
      mv.xyz += vec3(position.xy * uScale * grow, 0.0); mv.z += 0.09 * uScale;
      mv.x += uSide * min((grow - 1.0) * 1.2, 2.2) / ppm;    /* far away the two eyes are drawn a hair apart, never one blob */ gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`
    uniform float uEyeI, uExposure; varying vec2 vUv; varying float vFar;
    void main(){ float r = length(vUv * 2.0 - 1.0); float far = clamp(vFar - 1.0, 0.0, 1.0);
      float g = pow(max(1.0 - r, 0.0), 3.0) * mix(0.34, 0.12, far) + pow(max(1.0 - r * mix(2.2, 1.8, far), 0.0), 2.0) * mix(0.4, 2.2, far);
      gl_FragColor = vec4(mix(vec3(0.22, 0.48, 0.85), vec3(0.6, 0.9, 1.0), far) * g * uEyeI / uExposure, 1.0); }`,
});

/** swaps a GLB's materials for the drawn ones and adds ink hull and glow; used for head and body */
export function dress(root, mats, grad) {
  const meshes = [], discs = [], halos = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const shell = (o, mat, name) => {
    let h;
    if (o.isSkinnedMesh) { h = new THREE.SkinnedMesh(o.geometry, mat); h.bind(o.skeleton, o.bindMatrix); } else h = new THREE.Mesh(o.geometry, mat);
    h.name = o.name + name; h.frustumCulled = false; o.add(h); return h;
  };
  for (const o of meshes) {
    const kind = o.material.name, map = o.material.map, sk = o.isSkinnedMesh ? '-s' : '';
    o.frustumCulled = !o.isSkinnedMesh;
    if (map) { map.colorSpace = THREE.NoColorSpace; map.anisotropy = 8; map.needsUpdate = true; }
    if (kind === 'eye') {
      o.material = mats.eye || (mats.eye = eyeDisc()); discs.push(o);
      o.geometry.computeBoundingBox(); const c = o.geometry.boundingBox.getCenter(new THREE.Vector3());
      const h = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.066), eyeHalo(Math.sign(c.x))); h.position.copy(c); h.renderOrder = 3; o.add(h); halos.push(h);
      continue;
    }
    if (kind === 'core') { smoothNormals(o.geometry); o.material = mats['core' + sk] || (mats['core' + sk] = coreMaterial()); continue; }
    const key = kind + (map ? '-map' : '') + sk;
    o.material = mats[key] || (mats[key] = toon(kind, map, grad));
    if (HULL[kind]) {
      smoothNormals(o.geometry);
      shell(o, mats['ink' + kind + sk] || (mats['ink' + kind + sk] = hullMaterial(HULL[kind], kind)), '_ink');
    }
  }
  return { discs, halos };
}

export async function loadFool(base = '/assets/fool/') {
  const gltf = await new GLTFLoader().loadAsync(base + 'head.glb?' + Date.now());
  const meta = await (await fetch(base + 'head.json?' + Date.now())).json();
  const root = gltf.scene, mats = {};
  const front = await new THREE.TextureLoader().loadAsync(base + 'front.png?' + Date.now());
  front.colorSpace = THREE.NoColorSpace; front.anisotropy = 8; foolShared.uFront.value = front;
  const eyeY = (meta.eyes.eyedisc_L[1] + meta.eyes.eyedisc_R[1]) / 2;    // head.glb sits on the body at 1.22 x (jester.js)
  foolShared.uHornProj.value.set(1.22 / K, 150 + 0.008 / K, -1.22 / K, 113.5 + 1.22 * eyeY / K);
  root.traverse((o) => {      // flatter back of skull and hood together (same squeeze for both, so nothing pokes through); the face is untouched
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position; let moved = false;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < -0.068) { p.setZ(i, -0.068 + (z + 0.068) * 0.72); moved = true; } }
    if (moved) p.needsUpdate = true;
  });
  const { discs, halos } = dress(root, mats, [-0.2, 0.14]);
  const byName = (n) => root.getObjectByName(n);
  // halo of the head: the horns (white, strong) and the mask
  root.updateMatrixWorld(true);
  const bone = (n) => byName(n), at = (n) => bone(n).getWorldPosition(new THREE.Vector3()).toArray();
  const halo = [];
  for (const side of ['L', 'R']) {
    const R = [0.040, 0.034, 0.028, 0.016, 0.006];
    for (let i = 0; i < 4; i++) {
      const b = bone(`horn${side}${i}`), next = bone(`horn${side}${i + 1}`) || bone(`chain${side}0`);
      halo.push({ a: b, b: next || b, pa: at(`horn${side}${i}`), pb: next ? next.getWorldPosition(new THREE.Vector3()).toArray() : at(`horn${side}${i}`), ra: R[i], rb: R[i + 1], col: HALO_WHITE, on: () => byName('hornL').visible || side === 'R' });
    }
  }
  halo.push({ a: bone('still0'), b: bone('still0'), pa: [0, -0.075, -0.05], pb: [0, 0.04, -0.05], ra: 0.052, rb: 0.075, col: HALO_WHITE.map((c) => c * 0.6) });
  const glow = makeGlow(halo, 0.075, false); root.add(glow);
  let state = 'intact', want = 0, since = 9;
  const api = {
    object: root, meta, mats, hornL: byName('hornL'), boneL: byName('hornL0'), // the left horn is its own piece: it can be thrown off in the fight
    get state() { return state; },
    setState(s) {
      state = s; const broken = s === 'broken';
      byName('head_intact').visible = !broken; byName('head_broken').visible = broken;
      byName('hornL').visible = !broken; byName('chainL').visible = !broken; byName('chainL_core').visible = !broken; byName('broken_edge').visible = broken; byName('broken_strips').visible = broken;
    },
    setEyes(on, instant = false) { if (!!on === !!want && !instant) return; want = on ? 1 : 0; since = instant ? 9 : 0; },
    /** dt seconds, t clock. Switching on takes 0.25 s: two flickers, then both discs snap on and settle. */
    update(dt, t) {
      since += dt;
      let i = 0;
      if (want) i = since < 0.04 ? 0.35 : since < 0.09 ? 0 : since < 0.13 ? 0.6 : since < 0.19 ? 0.05 : since < 0.25 ? 1.35 : 1 + 0.35 * Math.exp(-(since - 0.25) * 9) + 0.025 * Math.sin(t * 23) * Math.sin(t * 7);
      else i = Math.max(0, 1 - since * 12);
      foolShared.uEyeI.value = i;
      root.updateWorldMatrix(true, true);
      foolShared.uScale.value = root.getWorldScale(new THREE.Vector3()).x;
      foolShared.uEyeL.value.fromArray(meta.eyes.eyedisc_L).applyMatrix4(root.matrixWorld);
      foolShared.uEyeR.value.fromArray(meta.eyes.eyedisc_R).applyMatrix4(root.matrixWorld);
      if (mats.eye) mats.eye.uniforms.uTime.value = t;
      for (const d of discs) { d.material.visible = i > 0.001; }
      for (const h of halos) h.visible = i > 0.001;
    },
  };
  api.setState('intact'); api.update(0, 0);
  return api;
}
