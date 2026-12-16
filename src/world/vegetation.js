import * as THREE from 'three';
import { patchStandard, GL_COMMON, SRGB, U } from './shaderlib.js';
import { tuftGeometry, birchGeometry, billboardGeometry, rockGeometry, slabGeometry, logGeometry, mergeSimple } from './geom.js';
import { STRIDE } from './placement.js';


/**
 * GPU-instanced vegetation + rocks. Instance record = placement.STRIDE (8 floats) fed as two vec4 attributes (aI0 = x,y,z,scale ; aI1 = yaw,variant,tint,extra).
 *  - Ground cover (wheat/grass/flowers share ONE draw per 48 m cell): crossed alpha cards with procedural stalks, vertex wind waves, bow field.
 *  - Birch: near 64 m sub-cells with LOD0 (<70 m) + LOD1 (<158 m) and stippled cross-fades; 256 m cells carry billboard impostors out to the far radius.
 *  - Rocks / cliff slabs / fallen logs: one draw per 256 m cell each, shape generated in the vertex shader from the per-instance seed.
 * Everything casts into the cascade rig through shadow-proxy meshes sharing geometry (see shadows.js).
 */
const GCELL = 48, SCELL = 256, TCELL = 96;
const BAND_SP = [0.55, 1.0, 1.7], BAND_SZ = [1.0, 1.3, 1.75];

/* ---------------------------------------------------------------------------------------------------------- GLSL */
const LEAF_GLSL = /* glsl */`
float leafAlpha(vec2 uv){
  float a = 0.0;
  for (int k = 0; k < 5; k++) {
    float fk = float(k); float ang = (fk - 2.0) * 0.55; float L = 0.8 + 0.2 * fract(fk * 0.37 + 0.2);
    vec2 p = rot2(ang) * (uv - vec2(0.5, 0.04)); vec2 q = (p - vec2(0.0, 0.3 * L)) / vec2(0.15, 0.3 * L);
    a = max(a, 1.0 - smoothstep(0.82, 1.0, length(q)));
  }
  return a;
}
`;
const BARK_GLSL = /* glsl */`
vec3 barkColor(float ang, float y, float seed){
  vec3 b = SRGB(232.,228.,214.);
  float lent = smoothstep(0.68, 0.78, vn(vec2(ang * 7.0, y * 11.0) + seed));
  float peel = smoothstep(0.55, 0.8, vn(vec2(ang * 2.0 + seed, y * 2.6)));
  b = mix(b, SRGB(206.,196.,172.), peel * 0.5);
  b = mix(b, SRGB(44.,40.,36.), lent * 0.75 * smoothstep(0.3, 1.4, y));
  b = mix(SRGB(74.,66.,58.), b, smoothstep(0.0, 1.5, y));
  return b;
}
`;

// ground cover
const G_VHEAD = 'attribute vec4 aI0; attribute vec4 aI1; varying vec2 vCard; varying float vWave; varying vec4 vInst;\n';
const G_VNORMAL = /* glsl */`
float g_c = cos(aI1.x), g_s = sin(aI1.x);
vec3 objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(normal.x * g_c + normal.z * g_s, normal.y, -normal.x * g_s + normal.z * g_c), 0.3));
`;
const G_VBEGIN = /* glsl */`
vec3 g_base = aI0.xyz; float g_kind = floor(aI1.y / 4.0);
float g_H = g_kind < 0.5 ? 1.32 : (g_kind < 1.5 ? 0.42 : 0.58);
float g_W = g_kind < 0.5 ? 0.95 : (g_kind < 1.5 ? 0.6 : 0.5);
float g_d = distance(g_base, cameraPosition);
float g_k = aI0.w * (1.0 - smoothstep(uVeg.x * 0.86, uVeg.x, g_d)) * smoothstep(0.35, 1.4, g_d);
float g_h = position.y;
vec2 g_loc = position.xz * g_W * g_k;
vec2 g_off = vec2(g_loc.x * g_c + g_loc.y * g_s, -g_loc.x * g_s + g_loc.y * g_c);
float g_sw = swell(g_base.xz); vWave = g_sw;
float g_amp = uWind.z * (0.2 + 0.8 * g_sw);
vec2 g_bend = uWind.xy * (g_amp * 0.55 * g_h * g_h) * g_H * g_k;
g_bend += vec2(cos(uWind.w * 6.5 + aI1.z * 40.0 + g_h * 3.0), sin(uWind.w * 5.3 + aI1.z * 31.0)) * 0.03 * uWind.z * g_h * g_H * g_k;
float g_flt; vec2 g_bow = bowAt(g_base.xz, g_flt);
g_bend += g_bow * (0.2 + 0.8 * g_h * g_h) * g_H * g_k * 0.9;
vec3 transformed = vec3(g_base.x + g_off.x + g_bend.x, g_base.y + g_h * g_H * g_k * (1.0 - 0.55 * g_flt * g_h), g_base.z + g_off.y + g_bend.y);
vCard = uv; vInst = aI1;
`;
const G_FHEAD = /* glsl */`
varying vec2 vCard; varying float vWave; varying vec4 vInst;
float wheatCard(vec2 uv, float seed, out float head){
  float a = 0.0; head = 0.0; float u = uv.x * 6.0; float cell = floor(u);
  for (int k = -1; k <= 1; k++) {
    float c = cell + float(k); float r = h12(vec2(c, seed * 13.1)); float r2 = h12(vec2(c + 7.0, seed));
    float cx = (c + 0.2 + 0.6 * r) / 6.0; float x = cx + (r2 - 0.5) * 0.3 * uv.y * uv.y;
    float top = 0.58 + 0.38 * r2; float w = 0.012 * (1.0 - 0.35 * uv.y);
    float st = (1.0 - smoothstep(w * 0.55, w, abs(uv.x - x))) * step(uv.y, top);
    vec2 e = vec2((uv.x - x) / 0.036, (uv.y - (top - 0.085)) / 0.1);
    float ear = 1.0 - smoothstep(0.72, 1.0, length(e));
    float awn = (1.0 - smoothstep(0.004, 0.012, abs(uv.x - x - (uv.y - top) * 0.25))) * step(top, uv.y) * step(uv.y, top + 0.09);
    a = max(a, max(max(st, ear), awn * 0.9)); head = max(head, ear);
  }
  return a;
}
float grassCard(vec2 uv, float seed){
  float a = 0.0; float u = uv.x * 5.0; float cell = floor(u);
  for (int k = -1; k <= 1; k++) {
    float c = cell + float(k); float r = h12(vec2(c, seed * 7.7)); float r2 = h12(vec2(c + 3.0, seed));
    float cx = (c + 0.2 + 0.6 * r) / 5.0; float x = cx + (r2 - 0.5) * 0.55 * uv.y * uv.y; float hh = 0.55 + 0.45 * r2;
    float w = 0.05 * (1.0 - uv.y / hh);
    a = max(a, step(uv.y, hh) * (1.0 - smoothstep(w * 0.4, max(w, 0.001), abs(uv.x - x))));
  }
  return a;
}
float flowerCard(vec2 uv, float seed, out float petal, out float core){
  float a = 0.0; petal = 0.0; core = 0.0;
  for (int k = 0; k < 2; k++) {
    float fk = float(k); float cx = 0.3 + fk * 0.4 + (h12(vec2(fk, seed)) - 0.5) * 0.1; float top = 0.62 + 0.18 * h12(vec2(fk + 5.0, seed));
    float x = cx + (h12(vec2(fk + 9.0, seed)) - 0.5) * 0.12 * uv.y;
    float st = (1.0 - smoothstep(0.006, 0.014, abs(uv.x - x))) * step(uv.y, top);
    vec2 q = vec2(uv.x - x, (uv.y - top) * 0.55); float rr = length(q); float th = atan(q.y, q.x);
    float pr = 0.1 * (1.0 + 0.32 * cos(th * 5.0 + fk)); float pt = 1.0 - smoothstep(pr * 0.85, pr, rr);
    petal = max(petal, pt); core = max(core, 1.0 - smoothstep(0.02, 0.035, rr));
    a = max(a, max(st, pt));
  }
  return a;
}
`;
const G_FCOLOR = /* glsl */`
float gKind = floor(vInst.y / 4.0); float gVar = vInst.y - gKind * 4.0; float gSeed = vInst.z * 17.0 + gVar * 3.1;
float gA = 0.0; vec3 gCol = vec3(0.5);
float gHd = 0.0;
if (gKind < 0.5) {
  gA = wheatCard(vCard, gSeed, gHd);
  vec3 stem = mix(SRGB(110.,108.,52.), SRGB(196.,172.,84.), smoothstep(0.0, 0.75, vCard.y));
  gCol = mix(stem, mix(SRGB(236.,214.,142.), SRGB(246.,230.,168.), vInst.z), gHd);
  gCol *= 0.8 + 0.4 * vWave;
  gCol *= 0.5 + 0.5 * smoothstep(0.0, 0.4, vCard.y);
} else if (gKind < 1.5) {
  gA = grassCard(vCard, gSeed);
  gCol = mix(SRGB(104.,112.,52.), SRGB(204.,188.,96.), smoothstep(0.0, 1.0, vCard.y) * (0.5 + 0.5 * vInst.z));
  gCol *= 0.75 + 0.35 * vWave; gCol *= 0.55 + 0.45 * smoothstep(0.0, 0.35, vCard.y);
} else {
  float pe, co; gA = flowerCard(vCard, gSeed, pe, co);
  vec3 pc = gVar < 0.5 ? SRGB(150.,176.,210.) : gVar < 1.5 ? SRGB(238.,230.,206.) : gVar < 2.5 ? SRGB(214.,150.,150.) : SRGB(176.,150.,202.);
  vec3 sc = mix(SRGB(92.,108.,52.), SRGB(150.,150.,76.), vCard.y);
  gCol = mix(sc, pc, pe); gCol = mix(gCol, SRGB(182.,142.,64.), co);
}
diffuseColor.rgb = gCol; diffuseColor.a = gA;
`;
const G_FEND = /* glsl */`
{ float gTr = pow(max(dot(normalize(vWPos - cameraPosition), uSunDirW), 0.0), 4.0);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * (0.07 + 0.35 * gTr) * sunVis * smoothstep(0.0, 0.8, vCard.y); }
`;

// birch trunk/leaves (LOD 0/1) -------------------------------------------------------------------------------------
const T_VHEAD = 'attribute vec4 aI0; attribute vec4 aI1; attribute float aPart; varying float vPart; varying vec3 vObj; varying vec2 vUv2; varying float vFade; varying vec4 vInst;\n';
const T_VBODY = /* glsl */`
vec3 t_base = aI0.xyz; float t_sc = aI0.w; float t_yaw = aI1.x;
float t_cy = cos(t_yaw), t_sy = sin(t_yaw);
float t_fade = 1.0;
#ifndef SHADOW_PASS
float t_d = distance(t_base, cameraPosition);
#if LOD == 0
t_fade = 1.0 - smoothstep(58.0, 68.0, t_d);
#else
t_fade = smoothstep(58.0, 68.0, t_d) * (1.0 - smoothstep(135.0, 150.0, t_d));
#endif
#endif
vFade = t_fade;
float t_k = t_sc * (t_fade > 0.003 ? 1.0 : 0.0);
float t_hN = clamp(position.y / 12.0, 0.0, 1.2);
vec3 t_lp = position; t_lp.x += aI1.w * position.y * position.y * 0.05;
vec3 t_r = vec3(t_lp.x * t_cy + t_lp.z * t_sy, t_lp.y, -t_lp.x * t_sy + t_lp.z * t_cy);
float t_sw = swell(t_base.xz); float t_amp = uWind.z * (0.3 + 0.7 * t_sw);
vec3 transformed = t_base + t_r * t_k;
transformed.xz += uWind.xy * t_amp * t_hN * t_hN * 0.9 * t_k;
transformed += (aPart > 1.5 ? 1.0 : 0.0) * vec3(sin(uWind.w * 4.1 + position.x * 5.0 + t_base.x), 0.0, cos(uWind.w * 3.7 + position.z * 5.0 + t_base.z)) * 0.07 * uWind.z * t_k;
vPart = aPart; vObj = position; vUv2 = uv; vInst = aI1;
`;
const T_VNORMAL = 'float t_ny = cos(aI1.x), t_nx = sin(aI1.x); vec3 objectNormal = vec3(normal.x * t_ny + normal.z * t_nx, normal.y, -normal.x * t_nx + normal.z * t_ny);\n';
const T_FHEAD = `varying float vPart; varying vec3 vObj; varying vec2 vUv2; varying float vFade; varying vec4 vInst;\n${LEAF_GLSL}${BARK_GLSL}`;
const T_FCOLOR = /* glsl */`
if (h12(gl_FragCoord.xy) > vFade) discard;
vec3 tCol; float tA = 1.0;
if (vPart < 1.5) {
  float ang = atan(vObj.z, vObj.x); float y = vObj.y;
  tCol = barkColor(ang, y, vInst.y * 3.7);
  int ne = int(floor(vInst.z)); float eyeYaw = fract(vInst.z) / 0.9 * 6.2831853 + vInst.x;
  eyeYaw += uVeg.y * 0.035 * sign(sin(atan(cameraPosition.z - vWPos.z, cameraPosition.x - vWPos.x) + vInst.x - eyeYaw));
  if (vPart < 0.5) for (int k = 0; k < 4; k++) {
    if (k >= ne) break; float fk = float(k);
    float ak = eyeYaw + fk * (1.9 + 0.3 * h11(fk + vInst.y)); float yk = 1.7 + fk * 1.35 + 0.5 * h11(fk * 3.1 + vInst.y * 7.0);
    float da = mod(ang - ak + 3.14159265, 6.2831853) - 3.14159265; float dx = da * 0.15, dy = y - yk;
    float e = (dx * dx) / (0.17 * 0.17) + (dy * dy) / (0.105 * 0.105);
    float lid = smoothstep(1.0, 1.35, e) * (1.0 - smoothstep(1.35, 1.9, e));
    tCol = mix(tCol, SRGB(70.,64.,56.), lid * 0.55);
    tCol = mix(tCol, SRGB(6.,6.,8.), 1.0 - smoothstep(0.55, 0.85, e));
    tCol = mix(tCol, SRGB(230.,226.,210.), (1.0 - smoothstep(0.0, 0.12, length(vec2(dx + 0.025, dy - 0.02)))) * 0.85 * step(e, 0.9));
  }
  if (vPart > 0.5) tCol = SRGB(98.,84.,70.);
} else {
  tA = leafAlpha(vUv2);
  tCol = mix(SRGB(134.,148.,50.), SRGB(224.,202.,86.), vn(vUv2 * 3.0 + vInst.y * 5.3 + vWPos.xz * 0.05));
  tCol *= 0.72 + 0.4 * vUv2.y;
}
diffuseColor.rgb = tCol; diffuseColor.a = tA;
`;
const T_FEND = /* glsl */`
if (vPart > 1.5) { float tTr = pow(max(dot(normalize(vWPos - cameraPosition), uSunDirW), 0.0), 3.0);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * (0.16 + 0.5 * tTr) * sunVis; }
`;
const T_SHADOW_F = `varying float vPart; varying vec2 vUv2;\n${LEAF_GLSL}\nvoid main(){ if (vPart > 1.5 && leafAlpha(vUv2) < 0.5) discard; gl_FragColor = vec4(1.0); }`;

// birch impostor ---------------------------------------------------------------------------------------------------
const I_VBODY = /* glsl */`
vec3 i_base = aI0.xyz; float i_sc = aI0.w;
float i_d = distance(i_base, cameraPosition);
float i_fade = smoothstep(135.0, 150.0, i_d) * (1.0 - smoothstep(uVeg.w * 0.85, uVeg.w, i_d));
vFade = i_fade;
vec2 i_hd = normalize(cameraPosition.xz - i_base.xz + vec2(1e-4, 0.0)); vec2 i_rt = vec2(i_hd.y, -i_hd.x);
float i_k = i_sc * (i_fade > 0.003 ? 1.0 : 0.0);
vec3 transformed = i_base + vec3(i_rt.x * position.x * 8.5, position.y * 13.0, i_rt.y * position.x * 8.5) * i_k;
float i_t = uWind.z * (0.3 + 0.7 * swell(i_base.xz)); transformed.xz += uWind.xy * i_t * position.y * position.y * 0.9 * i_k;
vUv2 = uv; vInst = aI1; vPart = 3.0; vObj = vec3(0.0);
`;
const I_VNORMAL = 'vec3 objectNormal = normalize(vec3(0.0, 0.8, 0.0) + vec3(uSunDirW.x, 0.0, uSunDirW.z) * 0.5);\n';
const I_FCOLOR = /* glsl */`
if (h12(gl_FragCoord.xy) > vFade) discard;
vec2 iuv = vUv2; float iN = vn(iuv * vec2(10.0, 13.0) + vInst.y * 9.0);
vec2 iq = (iuv - vec2(0.5, 0.66)) / vec2(0.42, 0.30);
float iCr = length(iq) + (iN - 0.5) * 0.7;
float iCrown = (1.0 - step(1.0, iCr)) * step(0.34, iuv.y) * step(0.3, vn(iuv * vec2(18.0, 23.0) + 3.0 + vInst.y));
float iTrunk = step(abs(iuv.x - 0.5), 0.02 + 0.012 * (1.0 - iuv.y)) * step(iuv.y, 0.8);
vec3 iC = mix(SRGB(132.,148.,54.), SRGB(222.,202.,92.), iN); iC *= 0.7 + 0.4 * iuv.y;
iC = mix(iC, SRGB(226.,222.,208.), iTrunk * (1.0 - iCrown));
diffuseColor.rgb = iC; diffuseColor.a = max(iCrown, iTrunk);
`;

// rocks / slabs / logs ----------------------------------------------------------------------------------------------
const R_VHEAD = 'attribute vec4 aI0; attribute vec4 aI1; varying vec3 vObj; varying vec4 vInst; varying float vUp;\n';
const R_VBODY = /* glsl */`
vec3 r_base = aI0.xyz; float r_sc = aI0.w; float r_yaw = aI1.x; float r_seed = aI1.y * 7.3 + fract(aI0.x * 0.013) * 11.0;
float r_cy = cos(r_yaw), r_sy = sin(r_yaw);
float r_d = 0.0;
#ifndef SHADOW_PASS
r_d = distance(r_base, cameraPosition);
#endif
float r_vis = 1.0 - smoothstep(uVeg.z * 0.9, uVeg.z, r_d);
vec3 r_lp; vec3 r_oN;
#if defined(RAW)
  r_lp = position; r_oN = normal;
#elif defined(SLAB)
  vec3 r_p = position; vec3 r_sz = vec3(5.2, 8.0, 1.9);
  r_lp = vec3(r_p.x * r_sz.x * (1.0 - 0.3 * r_p.y), r_p.y * r_sz.y, r_p.z * r_sz.z - r_p.y * r_p.y * 1.3);
  r_lp.x += (vn(vec2(r_p.y * 4.0, r_seed)) - 0.5) * 0.9; r_lp.z += (vn(vec2(r_p.x * 3.0 + r_p.y * 2.0, r_seed + 3.0)) - 0.5) * 0.5;
  r_lp.y -= smoothstep(0.3, 0.5, abs(r_p.x)) * r_p.y * r_p.y * 0.9;
  r_oN = normal;
#elif defined(LOG)
  r_lp = position; r_lp.x *= aI1.w; r_lp.yz *= r_sc * 0.55; r_lp.y += r_sc * 0.22 + sin(r_lp.x * 0.9 + r_seed) * 0.05; r_oN = normal;
#else
  vec3 r_dd = normalize(position);
  float r_n = vn(r_dd.xz * 1.5 + r_seed) * 0.5 + vn(r_dd.xy * 1.9 + r_seed * 1.7 + 4.0) * 0.3 + vn(r_dd.zy * 2.4 + r_seed * 2.3 + 9.0) * 0.2;
  r_lp = r_dd * (0.55 + r_n * 0.75); r_lp.y = r_lp.y < 0.0 ? r_lp.y * 0.45 : r_lp.y * 0.8; r_lp.xz *= 1.12;
  vec3 r_tt = normalize(cross(r_dd, abs(r_dd.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 r_bb = cross(r_dd, r_tt);
  vec3 r_d1 = normalize(r_dd + r_tt * 0.05), r_d2 = normalize(r_dd + r_bb * 0.05);
  vec3 r_p1 = r_d1 * (0.55 + (vn(r_d1.xz * 1.5 + r_seed) * 0.5 + vn(r_d1.xy * 1.9 + r_seed * 1.7 + 4.0) * 0.3 + vn(r_d1.zy * 2.4 + r_seed * 2.3 + 9.0) * 0.2) * 0.75);
  vec3 r_p2 = r_d2 * (0.55 + (vn(r_d2.xz * 1.5 + r_seed) * 0.5 + vn(r_d2.xy * 1.9 + r_seed * 1.7 + 4.0) * 0.3 + vn(r_d2.zy * 2.4 + r_seed * 2.3 + 9.0) * 0.2) * 0.75);
  r_p1.y = r_p1.y < 0.0 ? r_p1.y * 0.45 : r_p1.y * 0.8; r_p2.y = r_p2.y < 0.0 ? r_p2.y * 0.45 : r_p2.y * 0.8; r_p1.xz *= 1.12; r_p2.xz *= 1.12;
  r_oN = normalize(cross(r_p1 - r_lp, r_p2 - r_lp));
#endif
vec3 objectNormal = vec3(r_oN.x * r_cy + r_oN.z * r_sy, r_oN.y, -r_oN.x * r_sy + r_oN.z * r_cy);
`;
const R_VBEGIN = /* glsl */`
#if defined(LOG)
float r_scale = 1.0;
#else
float r_scale = r_sc;
#endif
vec3 transformed = r_base + vec3(r_lp.x * r_cy + r_lp.z * r_sy, r_lp.y, -r_lp.x * r_sy + r_lp.z * r_cy) * r_scale * r_vis;
vObj = r_lp * r_scale; vInst = aI1; vUp = objectNormal.y;
`;
const R_FHEAD = `varying vec3 vObj; varying vec4 vInst; varying float vUp;\n${BARK_GLSL}`;
const R_FCOLOR = /* glsl */`
vec3 rP = vObj; float rT = vInst.z;
#if defined(LOG)
float rAng = atan(rP.z, rP.y);
vec3 rC = barkColor(rAng, rP.x * 0.5 + 3.0, vInst.y);
rC = mix(rC, SRGB(104.,112.,52.), smoothstep(0.55, 0.9, vUp) * smoothstep(0.45, 0.7, vn(rP.xz * 2.5)) * 0.7);
rC = mix(rC, SRGB(170.,140.,96.), smoothstep(0.9, 0.99, abs(normalize(rP).x)) * 0.0);
#else
vec3 rSand = mix(SRGB(176.,154.,118.), SRGB(150.,138.,112.), vn(rP.xz * 2.1 + vInst.y * 3.0));
vec3 rChalk = mix(SRGB(214.,209.,194.), SRGB(238.,234.,224.), vn(rP.xz * 1.7 + rP.y));
vec3 rC = mix(rSand, rChalk, smoothstep(0.2, 0.8, rT));
rC *= 0.9 + 0.1 * (sin(rP.y * 7.0 + vn(rP.xz * 2.0) * 3.0) * 0.5 + 0.5);
rC = mix(rC, SRGB(88.,86.,80.), smoothstep(0.92, 0.98, sin(rP.y * 3.1 + vn(rP.xz * 1.4) * 2.0)) * 0.45);
rC = mix(rC, SRGB(150.,150.,70.), smoothstep(0.55, 0.9, vUp) * smoothstep(0.5, 0.75, vn(rP.xz * 3.5)) * (1.0 - rT) * 0.6);
rC *= mix(vec3(0.82, 0.9, 0.93), vec3(1.0), smoothstep(0.0, 0.5, vUp + 0.4));
#endif
diffuseColor.rgb = min(rC, vec3(0.78));
`;

/* ---------------------------------------------------------------------------------------------------------- helpers */
function instGeometry(base, data, n, bounds) {
  const g = new THREE.InstancedBufferGeometry();
  if (base.index) g.setIndex(base.index);
  for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
  const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1); buf.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aI0', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('aI1', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  g.instanceCount = n; g.boundingSphere = bounds || new THREE.Sphere(new THREE.Vector3(), 1e5); g._buf = buf; return g;
}
function bounds(data, n, cx, cz, half, pad = 4) {
  let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) { const y = data[i * STRIDE + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
  if (n === 0) { lo = 0; hi = 0; } return new THREE.Sphere(new THREE.Vector3(cx, (lo + hi) / 2 + 4, cz), Math.hypot(half, half, (hi - lo) / 2 + pad + 4));
}
function shadowMat(vertex, head, fragment, defines, side = THREE.DoubleSide) {
  return new THREE.ShaderMaterial({
    defines: Object.assign({ SHADOW_PASS: 1 }, defines), side, colorWrite: false, uniforms: U,
    vertexShader: GL_COMMON + head + '\nvoid main(){\n' + vertex + '\n gl_Position = projectionMatrix * viewMatrix * vec4(transformed, 1.0);\n}',
    fragmentShader: SRGB + GL_COMMON + fragment,
  });
}
const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }, o));

export class Vegetation {
  constructor(ctx, jobs, shadowRoot) {
    this.ctx = ctx; this.jobs = jobs; this.group = new THREE.Group(); this.group.name = 'vegetation'; this.shadowRoot = shadowRoot || new THREE.Group();
    this.ground = new Map(); this.groundBatches = new Map(); this.dirtyBatches = new Set(); this.statics = new Map(); this.lastScan = new THREE.Vector3(1e9, 0, 1e9); this.lastPart = new THREE.Vector3(1e9, 0, 1e9);
    this._frustum = new THREE.Frustum(); this._projMat = new THREE.Matrix4();
    this.vegR = 110; this.treeR = 600; this.rockR = 480; this.spacingMul = 1; this.enabled = true;
    this.tuft = tuftGeometry(); this.birch0 = birchGeometry(0, 7); this.birch1 = birchGeometry(1, 7); this.bill = billboardGeometry();
    this.rockGeo = rockGeometry(); this.slabGeo = slabGeometry(); this.logGeo = logGeometry();
    this.stats = { groundCells: 0, groundInst: 0, treeInst: 0, impostors: 0, draws: 0 };

    this.mGround = patchStandard(std({ alphaTest: 0.45, alphaToCoverage: true, roughness: 0.75 }), 'veg-ground', { vHead: G_VHEAD, vNormal: G_VNORMAL, vBegin: G_VBEGIN, fHead: G_FHEAD, fColor: G_FCOLOR, fEnd: G_FEND });
    const mkTree = (lod) => { const m = std({ alphaTest: 0.5, roughness: 0.8 }); m.defines = { LOD: lod }; return patchStandard(m, 'veg-tree' + lod, { vHead: T_VHEAD, vNormal: T_VNORMAL, vBegin: T_VBODY, fHead: T_FHEAD, fColor: T_FCOLOR, fEnd: T_FEND }); };
    this.mTree0 = mkTree(0); this.mTree1 = mkTree(1);
    this.mImp = patchStandard(std({ alphaTest: 0.5, roughness: 0.9 }), 'veg-imp', { vHead: T_VHEAD, vNormal: I_VNORMAL, vBegin: I_VBODY, fHead: T_FHEAD, fColor: I_FCOLOR });
    const rockMat = (key, def) => { const m = std({ roughness: 0.9, side: THREE.FrontSide }); m.defines = def; return patchStandard(m, key, { vHead: R_VHEAD, vNormal: R_VBODY, vBegin: R_VBEGIN, fHead: R_FHEAD, fColor: R_FCOLOR }); };
    this.mRock = rockMat('veg-rock', {}); this.mSlab = rockMat('veg-slab', { SLAB: 1 }); this.mLog = rockMat('veg-log', { LOG: 1 });
    this.mTree0.userData.isTree = this.mTree1.userData.isTree = true;
    const SH = (extra) => ({ def: extra });
    this.sTree = shadowMat(T_VNORMAL + T_VBODY, T_VHEAD, T_SHADOW_F, { LOD: 1 });
    const rockShadow = (def) => shadowMat(R_VBODY + R_VBEGIN, R_VHEAD, 'varying vec3 vObj; varying vec4 vInst; varying float vUp;\nvoid main(){ gl_FragColor = vec4(1.0); }', def, THREE.DoubleSide);
    this.sRock = rockShadow({}); this.sSlab = rockShadow({ SLAB: 1 });
    void SH;
  }

  materials() { return [this.mGround, this.mTree0, this.mTree1, this.mImp, this.mRock, this.mSlab, this.mLog]; }

  setQuality(s, preset) {
    const grass = s.grass, vd = s.viewDist;
    this.vegR = { low: 70, medium: 110, high: 150, ultra: 200 }[preset] ?? 110; this.treeR = Math.min(vd, 640); this.rockR = Math.min(vd * 0.8, 520);
    this.spacingMul = 1 / Math.sqrt(Math.max(0.2, grass)); this.preset = preset;
    U.uVeg.value.x = this.vegR; U.uVeg.value.z = this.rockR; U.uVeg.value.w = this.treeR;
    for (const e of this.ground.values()) this._dropGround(e); this.ground.clear(); this._flushBatches(); this.lastScan.set(1e9, 0, 1e9);
    for (const e of this.statics.values()) this._dropStatic(e); this.statics.clear();
  }

  /** Swap procedural rock/slab shapes for GLB geometry (chalk_boulder / chalk_cliff_slab). Groups are merged + normalised (boulder ~1.6 m wide, slab 8 m tall, base at y=0). */
  useGLB(rockGroup, slabGroup) {
    const bake = (g, fit) => {
      g.updateMatrixWorld(true); const geos = []; g.traverse((o) => { if (o.isMesh && o.geometry.attributes.position && o.geometry.attributes.normal) { const c = o.geometry.clone(); c.applyMatrix4(o.matrixWorld); for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k); geos.push(c); } });
      if (!geos.length) return null; const m = mergeSimple(geos); m.deleteAttribute('color'); m.deleteAttribute('uv'); m.computeBoundingBox(); const b = m.boundingBox, sz = new THREE.Vector3(); b.getSize(sz); fit(m, b, sz); return m;
    };
    const r = rockGroup && bake(rockGroup, (m, b, sz) => { const s = 1.6 / Math.max(sz.x, sz.z, 1e-3); m.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -(b.min.z + b.max.z) / 2); m.scale(s, s, s); });
    const sl = slabGroup && bake(slabGroup, (m, b, sz) => { const s = 8 / Math.max(sz.y, 1e-3); m.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); m.scale(s, s, s); });
    if (r) { this.rockGeo = r; this.mRock.defines.RAW = 1; this.mRock.needsUpdate = true; this.sRock.defines.RAW = 1; this.sRock.needsUpdate = true; }
    if (sl) { this.slabGeo = sl; this.mSlab.defines.RAW = 1; this.mSlab.needsUpdate = true; this.sSlab.defines.RAW = 1; this.sSlab.needsUpdate = true; }
    for (const e of this.statics.values()) this._dropStatic(e); this.statics.clear(); this.lastScan.set(1e9, 0, 0);
    return { rock: !!r, slab: !!sl };
  }

  /* ---------------- ground cover ---------------- */
  _boxDist(cam, x0, z0, s) { const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + s)), dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + s)); return Math.hypot(dx, dz); }
  _bandFor(d, prev) {
    if (prev === 0) return d > 26 ? (d > 74 ? 2 : 1) : 0;
    if (prev === 1) return d < 20 ? 0 : d > 74 ? 2 : 1;
    if (prev === 2) return d < 20 ? 0 : d < 64 ? 1 : 2;
    return d < 22 ? 0 : d < 68 ? 1 : 2;
  }
  _dropGround(e) {
    e.job?.cancel();
    if (e.mesh) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh = null; }
    if (e.batchKey) this.dirtyBatches.add(e.batchKey);
    e.data = null;
  }
  _scanGround(cam) {
    const R = this.vegR + 8, ci = Math.floor(cam.x / GCELL), cj = Math.floor(cam.z / GCELL), r = Math.ceil((R + 12) / GCELL) + 1; const want = new Set();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const x0 = i * GCELL, z0 = j * GCELL, d = this._boxDist(cam, x0, z0, GCELL);
      const k = i + ',' + j, have = this.ground.has(k);
      if (d > (have ? R + 12 : R)) continue;
      want.add(k); let e = this.ground.get(k);
      const band = this._bandFor(d, e ? e.band : -1);
      if (!e) { e = { i, j, band: -1, mesh: null, data: null, n: 0, job: null, batchKey: (i >> 1) + ',' + (j >> 1) }; this.ground.set(k, e); }
      if (e.band !== band && !(e.job && e.reqBand === band)) {
        e.job?.cancel(); e.reqBand = band; const sp = BAND_SP[band] * this.spacingMul, sz = BAND_SZ[band] * Math.pow(this.spacingMul, 0.6);
        e.job = this.jobs.run('veg', [x0, z0, GCELL, sp, sz], d + band * 40);
        e.job.promise.then((data) => { if (!data || !this.ground.has(k) || e.reqBand !== band) return; e.job = null; this._setGround(e, band, data); }, () => { e.job = null; });
      }
    }
    for (const [k, e] of this.ground) if (!want.has(k)) { this._dropGround(e); this.ground.delete(k); }
    this._flushBatches();
  }
  _setGround(e, band, data) {
    const n = data.length / STRIDE, x0 = e.i * GCELL, z0 = e.j * GCELL;
    const prevBand = e.band;
    e.band = band; e.n = n; e.data = data;
    if (band < 2) {
      const g = instGeometry(this.tuft, data, n, bounds(data, n, x0 + GCELL / 2, z0 + GCELL / 2, GCELL / 2 + 2, 3));
      const m = new THREE.Mesh(g, this.mGround); m.frustumCulled = true; m.matrixAutoUpdate = false; m.castShadow = false; m.receiveShadow = false;
      if (e.mesh) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); }
      e.mesh = m; this.group.add(m);
      if (prevBand === 2) this.dirtyBatches.add(e.batchKey);
    } else {
      if (e.mesh) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh = null; }
      this.dirtyBatches.add(e.batchKey);
    }
  }
  _flushBatches() {
    if (!this.dirtyBatches.size) return;
    for (const bk of this.dirtyBatches) {
      const old = this.groundBatches.get(bk);
      if (old) { this.group.remove(old.mesh); old.mesh.geometry.dispose(); this.groundBatches.delete(bk); }
      const [miStr, mjStr] = bk.split(','), mi = +miStr, mj = +mjStr, i0 = mi * 2, j0 = mj * 2;
      let tot = 0; const parts = [];
      for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) {
        const e = this.ground.get((i0 + di) + ',' + (j0 + dj));
        if (e && e.band === 2 && e.data && e.n > 0) { tot += e.n; parts.push(e.data); }
      }
      if (!tot) continue;
      const merged = new Float32Array(tot * STRIDE); let off = 0;
      for (const p of parts) { merged.set(p, off); off += p.length; }
      const cx = (mi + 0.5) * GCELL * 2, cz = (mj + 0.5) * GCELL * 2;
      const g = instGeometry(this.tuft, merged, tot, bounds(merged, tot, cx, cz, GCELL + 2, 3));
      const m = new THREE.Mesh(g, this.mGround); m.frustumCulled = true; m.matrixAutoUpdate = false; m.castShadow = false; m.receiveShadow = false;
      this.group.add(m); this.groundBatches.set(bk, { mesh: m, n: tot });
    }
    this.dirtyBatches.clear();
  }

  /* ---------------- static cells (rocks, slabs, logs, trees) ---------------- */
  _dropStatic(e) {
    e.job?.cancel(); for (const m of e.meshes || []) { this.group.remove(m); m.geometry.dispose(); }
    for (const m of e.shadowMeshes || []) this.shadowRoot.remove(m);
    for (const sc of e.sub.values()) this._dropSub(sc);
  }
  _dropSub(sc) { for (const m of sc.meshes) { this.group.remove(m); m.geometry.dispose(); } for (const m of sc.shadow) { this.shadowRoot.remove(m); m.geometry.dispose(); } }
  _scanStatic(cam) {
    const R = Math.max(this.treeR, this.rockR) + 40, ci = Math.floor(cam.x / SCELL), cj = Math.floor(cam.z / SCELL), r = Math.ceil(R / SCELL) + 1; const want = new Set();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const d = this._boxDist(cam, i * SCELL, j * SCELL, SCELL); if (d > R) continue; const k = i + ',' + j; want.add(k);
      if (!this.statics.has(k)) {
        const e = { i, j, meshes: [], shadowMeshes: [], sub: new Map(), trees: null, job: null }; this.statics.set(k, e);
        e.job = this.jobs.run('static', [i * SCELL, j * SCELL, SCELL], d + 100);
        e.job.promise.then((res) => { e.job = null; if (res && this.statics.get(k) === e) this._buildStatic(e, res); }, () => { e.job = null; });
      }
    }
    for (const [k, e] of this.statics) if (!want.has(k)) { this._dropStatic(e); this.statics.delete(k); }
  }
  _buildStatic(e, res) {
    const x0 = e.i * SCELL, z0 = e.j * SCELL, cx = x0 + SCELL / 2, cz = z0 + SCELL / 2, half = SCELL / 2 + 6;
    e.trees = res.trees; this._pendingSub = true;
    const add = (kind, geo, mat, data, shadowM, extra, maxCas, maxDist) => {
      const n = data.length / STRIDE; if (!n) return; const g = instGeometry(geo, data, n, bounds(data, n, cx, cz, half, extra));
      const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.frustumCulled = true; m.userData.vegKind = kind; this.group.add(m); e.meshes.push(m);
      if (shadowM) {
        const s = new THREE.Mesh(g, shadowM); s.matrixAutoUpdate = false; s.frustumCulled = true;
        s.userData.shadowMaxCascade = maxCas; s.userData.shadowMaxDist = maxDist;
        this.shadowRoot.add(s); e.shadowMeshes.push(s);
      }
    };
    add('imp', this.bill, this.mImp, res.trees, null, 14, 0, 0);
    add('rock', this.rockGeo, this.mRock, res.rocks, this.sRock, 3, 1, 145);
    add('slab', this.slabGeo, this.mSlab, res.slabs, this.sSlab, 9, 2, 280);
    add('log', this.logGeo, this.mLog, res.logs, null, 3, 0, 0);
  }
  _scanSub(cam) {
    const R = 175, DROP = 215;
    for (const e of this.statics.values()) {
      if (!e.trees || !e.trees.length) continue;
      const x0 = e.i * SCELL, z0 = e.j * SCELL;
      if (this._boxDist(cam, x0, z0, SCELL) > DROP) { for (const [k, sc] of e.sub) { this._dropSub(sc); e.sub.delete(k); } continue; }
      if (!e.subBuckets) { // bucket the cell's trees into TCELL sub-cells once
        e.subBuckets = new Map(); const t = e.trees, n = t.length / STRIDE;
        for (let q = 0; q < n; q++) { const bi = Math.floor((t[q * STRIDE] - x0) / TCELL), bj = Math.floor((t[q * STRIDE + 2] - z0) / TCELL), k = bi + ',' + bj; let a = e.subBuckets.get(k); if (!a) e.subBuckets.set(k, a = { bi, bj, list: [] }); a.list.push(q); }
      }
      for (const [k, b] of e.subBuckets) {
        const sx = x0 + b.bi * TCELL, sz = z0 + b.bj * TCELL, d = this._boxDist(cam, sx, sz, TCELL); const have = e.sub.get(k);
        if (d < R && !have) e.sub.set(k, this._makeSub(e, b, sx, sz));
        else if (d > DROP && have) { this._dropSub(have); e.sub.delete(k); }
      }
    }
    this.lastPart.set(1e9, 0, 1e9);
  }
  _makeSub(e, b, sx, sz) {
    const n = b.list.length, full = new Float32Array(n * STRIDE); for (let q = 0; q < n; q++) full.set(e.trees.subarray(b.list[q] * STRIDE, b.list[q] * STRIDE + STRIDE), q * STRIDE);
    const bs = bounds(full, n, sx + TCELL / 2, sz + TCELL / 2, TCELL / 2 + 3, 16);
    const mk = (geo, mat) => { const g = instGeometry(geo, new Float32Array(n * STRIDE), 0, bs); const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.frustumCulled = true; this.group.add(m); return m; };
    const m0 = mk(this.birch0, this.mTree0), m1 = mk(this.birch1, this.mTree1);
    const sGeo = instGeometry(this.birch1, full, n, bs); sGeo._buf.setUsage(THREE.StaticDrawUsage);
    const s = new THREE.Mesh(sGeo, this.sTree); s.matrixAutoUpdate = false; s.frustumCulled = true;
    s.userData.shadowMaxCascade = 1; s.userData.shadowMaxDist = 160;
    this.shadowRoot.add(s);
    return { full, n, lodMask: new Uint8Array(n), meshes: [m0, m1], shadow: [s], sx, sz, n0: 0, n1: 0 };
  }
  _partition(cam) {
    let t0 = 0, t1 = 0;
    for (const e of this.statics.values()) for (const sc of e.sub.values()) {
      const [m0, m1] = sc.meshes, a0 = m0.geometry._buf.array, a1 = m1.geometry._buf.array, f = sc.full, mask = sc.lodMask; let n0 = 0, n1 = 0;
      for (let q = 0; q < sc.n; q++) {
        const o = q * STRIDE, dx = f[o] - cam.x, dz = f[o + 2] - cam.z, d2 = dx * dx + dz * dz;
        const prev = mask[q];
        const in0 = (prev & 1) ? d2 < 73 * 73 : d2 < 69 * 69;
        const in1 = (prev & 2) ? (d2 >= 51 * 51 && d2 < 158 * 158) : (d2 >= 55 * 55 && d2 < 152 * 152);
        mask[q] = (in0 ? 1 : 0) | (in1 ? 2 : 0);
        if (in0) { a0.set(f.subarray(o, o + STRIDE), n0 * STRIDE); n0++; }
        if (in1) { a1.set(f.subarray(o, o + STRIDE), n1 * STRIDE); n1++; }
      }
      sc.n0 = n0; sc.n1 = n1;
      m0.geometry.instanceCount = n0; m1.geometry.instanceCount = n1;
      m0.geometry._buf.needsUpdate = n0 > 0; m1.geometry._buf.needsUpdate = n1 > 0;
      m0.visible = n0 > 0; m1.visible = n1 > 0; t0 += n0; t1 += n1;
    }
    this.stats.treeInst = t0 + t1;
  }
  _updateFrustum() {
    const cam = this.ctx?.camera;
    if (!cam || !cam.projectionMatrix || !cam.matrixWorldInverse) return false;
    cam.updateMatrixWorld();
    this._projMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._projMat);
    return true;
  }
  _cullVisible(cam) {
    const hasCam = this._updateFrustum();
    let draws = 0;
    for (const e of this.ground.values()) {
      if (!e.mesh) continue;
      const vis = !hasCam || this._frustum.intersectsSphere(e.mesh.geometry.boundingSphere);
      e.mesh.visible = vis;
      if (vis) draws++;
    }
    for (const b of this.groundBatches.values()) {
      const vis = !hasCam || this._frustum.intersectsSphere(b.mesh.geometry.boundingSphere);
      b.mesh.visible = vis;
      if (vis) draws++;
    }
    for (const e of this.statics.values()) {
      const x0 = e.i * SCELL, z0 = e.j * SCELL, d = this._boxDist(cam, x0, z0, SCELL);
      for (const m of e.meshes) {
        const maxD = m.userData.vegKind === 'imp' ? this.treeR : this.rockR;
        const vis = d <= maxD && (!hasCam || this._frustum.intersectsSphere(m.geometry.boundingSphere));
        m.visible = vis;
        if (vis) draws++;
      }
      for (const s of e.shadowMeshes) {
        const maxD = s.userData.shadowMaxDist ?? this.rockR;
        s.visible = d <= maxD;
      }
      for (const sc of e.sub.values()) {
        const [m0, m1] = sc.meshes;
        m0.visible = sc.n0 > 0 && (!hasCam || this._frustum.intersectsSphere(m0.geometry.boundingSphere));
        m1.visible = sc.n1 > 0 && (!hasCam || this._frustum.intersectsSphere(m1.geometry.boundingSphere));
        if (m0.visible) draws++;
        if (m1.visible) draws++;
        const sd = this._boxDist(cam, sc.sx, sc.sz, TCELL);
        for (const s of sc.shadow) s.visible = sd <= 165;
      }
    }
    this.stats.draws = draws;
  }

  update(cam, dt) {
    if (!this.enabled) return;
    if (this.ground.size === 0 && this.groundBatches.size > 0) {
      for (const b of this.groundBatches.values()) { this.group.remove(b.mesh); b.mesh.geometry.dispose(); }
      this.groundBatches.clear(); this.dirtyBatches.clear();
    }
    if (cam.distanceToSquared(this.lastScan) > 36) { this._scanGround(cam); this._scanStatic(cam); this._scanSub(cam); this.lastScan.copy(cam); }
    else if (this._pendingSub) { this._scanSub(cam); this._pendingSub = false; }
    if (cam.distanceToSquared(this.lastPart) > 4) { this._partition(cam); this.lastPart.copy(cam); }
    this._flushBatches();
    this._cullVisible(cam);
    let gi = 0, n = 0; for (const e of this.ground.values()) if (e.data) { gi += e.n; n++; } this.stats.groundInst = gi; this.stats.groundCells = n;
    let im = 0; for (const e of this.statics.values()) if (e.trees) im += e.trees.length / STRIDE; this.stats.impostors = im;
  }
  /** A single hand-placed birch (LOD0 + LOD1 + impostor + shadow proxy), e.g. the Hollow Birch. */
  addFeatureTree(x, y, z, scale = 1, yaw = 0, eyes = 2, eyeYaw = 0.4) {
    const mk = () => new Float32Array([x, y, z, scale, yaw, 1, eyes + (eyeYaw / 6.2832) * 0.9, 0]);
    const bs = new THREE.Sphere(new THREE.Vector3(x, y + 6 * scale, z), 11 * scale + 4); const out = [];
    for (const [geo, mat] of [[this.birch0, this.mTree0], [this.birch1, this.mTree1], [this.bill, this.mImp]]) {
      const m = new THREE.Mesh(instGeometry(geo, mk(), 1, bs), mat); m.matrixAutoUpdate = false; this.group.add(m); out.push(m);
      if (geo === this.birch1) { const s = new THREE.Mesh(m.geometry, this.sTree); s.matrixAutoUpdate = false; s.userData.shadowMaxCascade = 1; s.userData.shadowMaxDist = 165; this.shadowRoot.add(s); out.push(s); }
    }
    return out;
  }
  /** Called when static cells finish baking so near sub-cells appear promptly. */
  kick() { this._pendingSub = true; }
  dispose() {
    for (const e of this.ground.values()) this._dropGround(e);
    for (const b of this.groundBatches.values()) { this.group.remove(b.mesh); b.mesh.geometry.dispose(); }
    for (const e of this.statics.values()) this._dropStatic(e);
    this.ground.clear(); this.groundBatches.clear(); this.dirtyBatches.clear(); this.statics.clear();
  }
}
