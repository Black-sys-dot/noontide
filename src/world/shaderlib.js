import * as THREE from 'three';

/**
 * World shader library: shared GLSL (noise, wind-wave field, bow field, cascaded sun shadows, heightfield shadow, cloud shadow, aerial fog)
 * and `patchStandard()`, which grafts it onto a MeshStandardMaterial through onBeforeCompile. Every world material (terrain, wheat, trees,
 * rocks, landmarks) is a patched standard material so it gets the render module's sun + hemisphere lights, fog and tone-mapping for free.
 *
 * Slots (all optional, GLSL strings): vHead vNormal vBegin | fHead fColor fRough fNormal fEnd (fEnd runs after lighting, before fog).
 */
export const SRGB = '#define SRGB(r,g,b) pow(vec3(r,g,b)/255.0, vec3(2.2))\n';

const V4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
export const BOW_N = 16;
/** Shared uniform objects: every patched material references THESE objects, so one write updates the whole world. */
export const U = {
  uTime: { value: 0 },
  uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Vector3(1, 0.95, 0.8) },
  uFogGlow: { value: new THREE.Vector3(0.5, 0.4, 0.25) },
  uWind: { value: V4(1, 0, 0.3, 0) },                       // xy: unit direction, z: strength 0..1, w: accumulated wave time
  uBow: { value: Array.from({ length: BOW_N }, () => V4()) },  // x,z,radius,strength
  uBowDir: { value: Array.from({ length: BOW_N }, () => V4()) },
  uLine: { value: [V4(), V4()] },                           // x1,z1,x2,z2 (omen parting line)
  uLineP: { value: [V4(), V4()] },                          // progress, strength, halfwidth
  uVeg: { value: V4(150, 0, 1, 0) },                        // x: vegetation radius, y: eye tracking 0..1
  // shadows
  uSM0: { value: null }, uSM1: { value: null }, uSM2: { value: null }, uSM3: { value: null },
  uSMat: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
  uSInfo: { value: V4(0, 1 / 2048, 300, 1) },               // cascades, 1/mapsize, max dist, sunUp
  uSplit: { value: V4(30, 90, 250, 400) },
  uTexel: { value: V4(0.05, 0.1, 0.3, 0.6) },
  uRange: { value: V4(300, 300, 300, 300) },
  uShadowTint: { value: new THREE.Vector3(0.03, 0.2, 0.27) },
  // render's cloud-shadow map (R = shadow OPACITY, 0 clear..1 shadowed); values are mirrored from render.cloudShadowUniforms each frame by world.js
  uCloudShadowMap: { value: null }, uCloudShadowMatrix: { value: new THREE.Matrix3().set(1 / 2048, 0, 0.5, 0, 1 / 2048, 0.5, 0, 0, 1) }, uCloudShadowParams: { value: V4(0.9, 0, 0, 0) },
  uHMax: { value: 1e4 },   // highest point of the heightfield: a ray that has climbed above it can meet nothing
  uHsTex: { value: null }, uHsOn: { value: 0 },   // hill shadow of the ground, baked when the sun moves (shadows.js)
  uHeightTex: { value: null }, uHRect: { value: V4(-1024, -1024, 1 / 2048, 1 / 2048) },
  uCave: { value: V4(0, -1e5, 0, 0) }, uCaveR: { value: new THREE.Vector3(1, 1, 1) },   // ellipsoid interior with reduced ambient (skull cave)
};

/* ------------------------------------------------------------------------------------------------------------------ GLSL: common */
export const GL_COMMON = /* glsl */`
#define BOW_N ${BOW_N}
uniform float uTime;
uniform vec3 uSunDirW;
uniform vec3 uSunCol;
uniform vec3 uFogGlow;
uniform vec4 uWind;
uniform vec4 uBow[BOW_N];
uniform vec4 uBowDir[BOW_N];
uniform vec4 uLine[2];
uniform vec4 uLineP[2];
uniform vec4 uVeg;
varying vec3 vWPos;

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = h12(i), b = h12(i + vec2(1.0, 0.0)), c = h12(i + vec2(0.0, 1.0)), d = h12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 vnd(vec2 p){ // value + analytic derivative
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = h12(i), b = h12(i + vec2(1.0, 0.0)), c = h12(i + vec2(0.0, 1.0)), d = h12(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du.x * (k1 + k4 * u.y), du.y * (k2 + k4 * u.x));
}
float fbm2(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s * 1.07; }

/* Wheat wave field 0..1: slow ~60 m swells + ~20 m cross ripples + drifting gust patches. Shared by wheat cards, trees and the far-field terrain. */
float swell(vec2 p){
  float t = uWind.w; vec2 d = uWind.xy; vec2 pd = vec2(-d.y, d.x);
  float a = dot(p, d);
  float w1 = sin(a * 0.105 - t * 1.15 + vn(p * 0.011 + d * t * 0.04) * 4.2);
  float w2 = sin(a * 0.29 - t * 1.95 + vn(p * 0.03 + 3.0) * 5.0 + dot(p, pd) * 0.045);
  float g = vn(p * 0.007 - d * t * 0.05);
  return clamp(0.5 + 0.34 * w1 + 0.17 * w2 * (0.45 + g), 0.0, 1.0);
}
/* Bow field: the Noonwife (and anything in monsters.wheatDisturbers) parts the wheat. Returns xz push (metres per unit height). */
vec2 bowAt(vec2 p, out float flatten){
  vec2 off = vec2(0.0); flatten = 0.0;
  for (int i = 0; i < BOW_N; i++) {
    vec4 b = uBow[i]; if (b.w <= 0.001) continue;
    vec2 d = p - b.xy; float r2 = dot(d, d), R = b.z; if (r2 > R * R) continue;
    float k = 1.0 - sqrt(r2) / R; k = k * k * (3.0 - 2.0 * k) * b.w;
    off += (d * inversesqrt(r2 + 0.02) * 0.85 + uBowDir[i].xy * 0.55) * k; flatten = max(flatten, k);
  }
  for (int i = 0; i < 2; i++) {
    vec4 L = uLine[i]; vec3 P = uLineP[i].xyz; if (P.y <= 0.001) continue;
    vec2 a = L.xy, ab = L.zw - L.xy; float len = length(ab) + 1e-3; ab /= len;
    float t = clamp(dot(p - a, ab), 0.0, len * P.x); vec2 q = a + ab * t; vec2 d = p - q; float dd = length(d);
    float k = (1.0 - smoothstep(0.0, P.z, dd)) * P.y; vec2 side = dd > 0.01 ? d / dd : vec2(-ab.y, ab.x);
    off += side * k * 0.9; flatten = max(flatten, k * 0.5);
  }
  return off;
}
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;

/* ------------------------------------------------------------------------------------------------------------------ GLSL: shadows (fragment) */
export const GL_SHADOW = /* glsl */`
#ifndef HS_STEPS
#define HS_STEPS 0
#endif
#ifndef TAPS
#define TAPS 4
#endif
uniform sampler2DShadow uSM0; uniform sampler2DShadow uSM1; uniform sampler2DShadow uSM2; uniform sampler2DShadow uSM3;
uniform mat4 uSMat[4];
uniform vec4 uSInfo; uniform vec4 uSplit; uniform vec4 uTexel; uniform vec4 uRange;
uniform vec3 uShadowTint; uniform vec4 uCave; uniform vec3 uCaveR;
uniform sampler2D uCloudShadowMap; uniform mat3 uCloudShadowMatrix; uniform vec4 uCloudShadowParams;
uniform sampler2D uHeightTex; uniform vec4 uHRect; uniform float uHMax; uniform sampler2D uHsTex; uniform float uHsOn;
const vec2 PD[8] = vec2[8](vec2(-0.613, 0.617), vec2(0.170, -0.040), vec2(-0.299, -0.895), vec2(0.645, 0.493), vec2(-0.651, -0.160), vec2(0.421, -0.790), vec2(0.045, 0.931), vec2(0.903, -0.306));

float pcf(sampler2DShadow sm, vec3 sc, mat2 R, float rad){
  float s = 0.0;
  for (int k = 0; k < TAPS; k++) { vec2 o = R * PD[k] * rad; s += texture(sm, vec3(sc.xy + o, sc.z)); }
  return s / float(TAPS);
}
float shadowCascade(int ci, vec3 wp, vec3 nW, float ndl, mat2 R){
  float texel = uTexel[ci];
  vec3 pos = wp + nW * texel * 1.6;
  vec3 sc = (uSMat[ci] * vec4(pos, 1.0)).xyz;
  float tanT = clamp(sqrt(max(1.0 - ndl * ndl, 0.0)) / max(ndl, 0.15), 0.0, 4.0);
  sc.z -= texel * (0.4 + 0.5 * tanT) / uRange[ci];
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float rad = uSInfo.y * 1.25;
  if (ci == 0) return pcf(uSM0, sc, R, rad);
  if (ci == 1) return pcf(uSM1, sc, R, rad);
  if (ci == 2) return pcf(uSM2, sc, R, rad);
  return pcf(uSM3, sc, R, rad);
}
float hfShadow(vec3 wp){
  float vis = 1.0;
#if HS_STEPS > 0
  vec3 L = uSunDirW; if (L.y > 0.97) return 1.0;
  if (uHsOn > 0.5) { // on or near the ground: one read of the baked map instead of the march (r: 0.6 m slack, g: 3.5 m, what the terrain uses)
    vec2 guv = (wp.xz - uHRect.xy) * uHRect.zw;
    if (guv.x > 0.0 && guv.y > 0.0 && guv.x < 1.0 && guv.y < 1.0 && wp.y - texture(uHeightTex, guv).r < 2.5) return texture(uHsTex, guv).r;
  }
  float t = 2.5;
  for (int i = 0; i < HS_STEPS; i++) {
    vec3 p = wp + L * t; vec2 uv = (p.xz - uHRect.xy) * uHRect.zw;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || p.y > min(uHMax + 0.03 * t, 300.0)) break;
    float h = texture(uHeightTex, uv).r;
    vis = min(vis, smoothstep(-0.2, 0.5 + t * 0.03, p.y + 0.6 - h));
    if (vis <= 0.0) break;
    t += max(2.0, t * 0.3);
  }
#endif
  return vis;
}
float cloudTrans(vec2 xz){
  vec2 uv = (uCloudShadowMatrix * vec3(xz, 1.0)).xy;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  return 1.0 - uCloudShadowParams.x * texture(uCloudShadowMap, uv).r; // map R = opacity
}
/* 0..1 sun visibility: cascaded caster shadows * heightfield march * cloud shadow. */
float worldSunVis(vec3 wp, vec3 nW, float vdepth){
  float ndl = dot(nW, uSunDirW);
  float v = 1.0;
  int n = int(uSInfo.x + 0.5);
  if (n > 0) {
    float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    mat2 R = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
    int ci = 0; if (vdepth > uSplit.x) ci = 1; if (vdepth > uSplit.y) ci = 2; if (vdepth > uSplit.z) ci = 3; ci = min(ci, n - 1);
    float endD = ci == 0 ? uSplit.x : ci == 1 ? uSplit.y : ci == 2 ? uSplit.z : uSplit.w;
    float s0 = shadowCascade(ci, wp, nW, ndl, R);
    float f = smoothstep(0.84, 1.0, vdepth / endD);
    if (f > 0.0) { if (ci < n - 1) s0 = mix(s0, shadowCascade(ci + 1, wp, nW, ndl, R), f); else s0 = mix(s0, 1.0, f); }
    v = s0;
  }
  v = min(v, hfShadow(wp));
  // a sun on or under the horizon casts nothing: without this the heightfield march runs downhill and prints hard wedges and texel steps on the ground and canvas.
  // fully on from 5 degrees of elevation (about 6:20 to 17:40), so daytime shade is untouched
  return mix(1.0, v * cloudTrans(wp.xz), smoothstep(0.02, 0.09, uSunDirW.y));
}
`;

/* ------------------------------------------------------------------------------------------------------------------ patching */
const ALL = new Set();
const FOG_REPLACE = /* glsl */`
#ifdef USE_FOG
  float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  vec3 fRd = normalize(vWPos - cameraPosition);
  float fSun = pow(max(dot(fRd, uSunDirW), 0.0), 5.0);
  float fHt = exp(-max(vWPos.y - 4.0, 0.0) * 0.006);
  fogFactor = clamp(fogFactor * (0.8 + 0.4 * fHt), 0.0, 1.0);
  vec3 fCol = fogColor + uFogGlow * fSun * fogFactor;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, fogFactor);
#endif
`;
const SHADE_INJECT = /* glsl */`
vec3 sNw = inverseTransformDirection(normal, viewMatrix);
float sunVis = worldSunVis(vWPos, sNw, vViewPosition.z);
reflectedLight.directDiffuse *= sunVis; reflectedLight.directSpecular *= sunVis;
reflectedLight.indirectDiffuse += diffuseColor.rgb * uShadowTint * (1.0 - sunVis) * uSInfo.w * 0.5;
reflectedLight.indirectDiffuse *= mix(0.22, 1.0, smoothstep(0.8, 1.1, length((vWPos - uCave.xyz) / uCaveR)));
`;
function rep(src, a, b, label) { if (!src.includes(a)) throw new Error('shaderlib patch: missing ' + (label || a)); return src.replace(a, b); }

/**
 * Patch a MeshStandardMaterial. `key` must be unique per distinct patch (program cache key). Returns the material.
 * slots: vHead (after common, vertex), vNormal (replaces beginnormal_vertex), vBegin (replaces begin_vertex; must declare `vec3 transformed`),
 *        fHead (after common, fragment), fColor (replaces map_fragment), fRough (replaces roughnessmap_fragment), fNormal (after normal_fragment_maps),
 *        fEnd (after shadow injection, before aomap), extraUniforms {name:{value}}.
 */
export function patchStandard(mat, key, o = {}) {
  mat.customProgramCacheKey = () => key;
  mat.defines = Object.assign(mat.defines || {}, { HS_STEPS: 0, TAPS: 4 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, o.extraUniforms || {});
    let v = shader.vertexShader, f = shader.fragmentShader;
    v = rep(v, '#include <common>', '#include <common>\n' + GL_COMMON + (o.vHead || ''));
    if (o.vNormal) v = rep(v, '#include <beginnormal_vertex>', o.vNormal);
    if (o.vBegin) v = rep(v, '#include <begin_vertex>', o.vBegin);
    v = rep(v, '#include <project_vertex>', '#include <project_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    f = rep(f, '#include <common>', '#include <common>\n' + SRGB + GL_COMMON + GL_SHADOW + (o.fHead || ''));
    if (o.fColor) f = rep(f, '#include <map_fragment>', o.fColor);
    if (o.fRough) f = rep(f, '#include <roughnessmap_fragment>', o.fRough);
    if (o.fNormal) f = rep(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.fNormal);
    f = rep(f, '#include <aomap_fragment>', SHADE_INJECT + (o.fEnd || '') + '\n#include <aomap_fragment>');
    f = rep(f, '#include <fog_fragment>', FOG_REPLACE);
    shader.vertexShader = v; shader.fragmentShader = f;
    mat.userData.shader = shader;
  };
  ALL.add(mat);
  return mat;
}
/** Apply a quality tier to all patched materials (defines change => one-off recompile). */
export function setShaderQuality(q) {
  const hs = { low: 0, medium: 10, balanced: 16, high: 16, ultra: 20 }[q] ?? 10, taps = { low: 4, medium: 4, balanced: 6, high: 6, ultra: 8 }[q] ?? 4;
  for (const m of ALL) { if (m.defines.HS_STEPS !== hs || m.defines.TAPS !== taps) { m.defines.HS_STEPS = hs; m.defines.TAPS = taps; m.needsUpdate = true; } }
}
/** Build the exact GLSL a material would compile (for glslangValidator checks in node). */
export function resolveShaders(mat) {
  const lib = THREE.ShaderLib[mat.isMeshStandardMaterial ? 'standard' : 'physical'];
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  mat.onBeforeCompile(shader, null);
  const inc = (s) => { let n = 0; while (/#include <(\w+)>/.test(s) && n++ < 40) s = s.replace(/#include <(\w+)>/g, (_, k) => THREE.ShaderChunk[k]); return s; };
  return { vertex: inc(shader.vertexShader), fragment: inc(shader.fragmentShader), defines: mat.defines };
}
