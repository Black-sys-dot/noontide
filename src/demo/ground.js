/**
 * Demo ground model: everything the terrain shader, the ground-cover (grass/pebbles/twigs) and the set dressing have to agree on.
 *  - smoothDelta: de-terraced, softly blurred height correction over the north-east ridge/hills (removes heightfield.js terrace() steps
 *    and sharp ridge creases on both CPU height queries and GPU terrain vertices/normals).
 *  - micro-relief: a tileable half-float height texture (period 96 m + a rotated 61 m layer) displacing the terrain vertices near the play area.
 *  - sculpt: smooth round bumps/hollows (rises, camp hollow, slope ramps, crest ridges) added on top of smoothed terrain.
 *  - paths: polylines (bare trodden soil; no grass; pebbles along the edges); footprints: discs under landmarks (contact AO, dirt ring, rubble ring).
 *  - field: a toroidal 1 m grid around the camera (R = ground height, G = grass density, B = contact AO, A = pebble density).
 */
import * as THREE from 'three';
import { heightAt as baseHeight, upliftAt, woodAt, figureMask, RIDGE_H } from '../world/heightfield.js';
import { clamp as nClamp, smoothstep as nSmooth, vnoise as wVnoise, fbm as wFbm, ridged as wRidged, erodedFbm } from '../world/noise.js';
import { SITES } from '../world/sites.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, z, seed) => { let a = 0.5, s = 0; for (let i = 0; i < 3; i++) { s += a * vnoise(x, z, seed + i); x = x * 2.03 + 17.1; z = z * 2.03 + 9.2; a *= 0.5; } return s / 0.875; };

export const SCULPT_MAX = 12, OBJ_MAX = 48, PATH_MAX = 40;
const MICRO_N = 256, MICRO_P1 = 96, MICRO_P2 = 61, FIELD_W = 256;
const DELTA_N = 768, DELTA_X0 = 140, DELTA_Z0 = -1320, DELTA_SIZE = 1152; // 1.50 m / texel over [140..1292] x [-1320..-168]

/** Build smoothHeight - baseHeight correction over the NE hills so terrain has zero terrace steps or sharp creases. */
function buildSmoothDelta() {
  const N = DELTA_N, step = DELTA_SIZE / N;
  const hRawBase = new Float32Array(N * N);
  const hRawSmooth = new Float32Array(N * N);
  const active = new Uint8Array(N * N);
  const terrace = (h) => { const t = h / 10, f = t - Math.floor(t); return (Math.floor(t) + nSmooth(0.3, 0.7, f)) * 10; };

  // Mirror heightfield.js STAMPS for exact cancellation of terraced baseHeight; keep only monolith_c plateau in hSmooth
  const allStamps = [];
  let monoStamp = null;
  for (const s of SITES) {
    if (!s.flat) continue;
    const sz = s.id === 'giant_skull' ? s.z + 18 : s.z;
    const st = { id: s.id, x: s.x, z: sz, sx: s.x, sz: s.z, r0: s.flat[0], r1: s.flat[1], hBase: 0, hSmooth: 0 };
    // evaluate once at stamp centre
    const evalPair = (x, z) => {
      let h = 17 + (wFbm(x / 520, z / 520, 3, 1) - 0.5) * 28 + (wFbm(x / 150, z / 150, 3, 2) - 0.5) * 6.4 + (wVnoise(x / 38, z / 38, 3) - 0.5) * 0.9;
      const wm = woodAt(x, z);
      if (wm > 0.001) h += wm * ((wFbm(x / 240, z / 240, 3, 6) - 0.5) * 24 - 11 * wRidged(x / 110, z / 110, 3, 4) + 4);
      const up = upliftAt(x, z);
      if (up > 0.5) {
        const um = up / RIDGE_H, fig = figureMask(x, z), dm = nSmooth(0.02, 0.32, um) * (1 - 0.88 * fig);
        const h0 = h + up + dm * (erodedFbm(x / 210, z / 210, 5, 5) - 0.385) * 120;
        const tm = 0.5 * dm, ht = tm > 0.01 ? h0 + (terrace(h0) - h0) * tm : h0;
        return [ht + dm * (wRidged(x / 60, z / 60, 2, 8) - 0.35) * 5, h0 + dm * (wFbm(x / 95, z / 95, 2, 8) - 0.45) * 3.0];
      }
      return [h, h];
    };
    const [hb, hs] = evalPair(st.x, st.z);
    st.hBase = hb; st.hSmooth = hs;
    allStamps.push(st);
    if (s.id === 'monolith_c') monoStamp = st;
  }

  for (let j = 0; j < N; j++) {
    const z = DELTA_Z0 + (j + 0.5) * step;
    for (let i = 0; i < N; i++) {
      const x = DELTA_X0 + (i + 0.5) * step;
      const idx = j * N + i;
      const up = upliftAt(x, z);
      if (up <= 0.5) {
        // still check if inside an active stamp (like monolith_c or giant_skull)
        let inS = false;
        for (const st of allStamps) if ((x - st.sx) ** 2 + (z - st.sz) ** 2 < st.r1 * st.r1) { inS = true; break; }
        if (!inS) continue;
      }
      active[idx] = 1;
      let h = 17 + (wFbm(x / 520, z / 520, 3, 1) - 0.5) * 28 + (wFbm(x / 150, z / 150, 3, 2) - 0.5) * 6.4 + (wVnoise(x / 38, z / 38, 3) - 0.5) * 0.9;
      const wm = woodAt(x, z);
      if (wm > 0.001) h += wm * ((wFbm(x / 240, z / 240, 3, 6) - 0.5) * 24 - 11 * wRidged(x / 110, z / 110, 3, 4) + 4);
      let hb = h, hs = h;
      if (up > 0.5) {
        const um = up / RIDGE_H, fig = figureMask(x, z), dm = nSmooth(0.02, 0.32, um) * (1 - 0.88 * fig);
        const h0 = h + up + dm * (erodedFbm(x / 210, z / 210, 5, 5) - 0.385) * 120;
        const tm = 0.5 * dm, ht = tm > 0.01 ? h0 + (terrace(h0) - h0) * tm : h0;
        hb = ht + dm * (wRidged(x / 60, z / 60, 2, 8) - 0.35) * 5;
        hs = h0 + dm * (wFbm(x / 110, z / 110, 2, 8) - 0.45) * 3.0;
      }
      for (const st of allStamps) {
        const dx = x - st.sx, dz = z - st.sz, d2 = dx * dx + dz * dz;
        if (d2 >= st.r1 * st.r1) continue;
        const t = 1 - nSmooth(st.r0, st.r1, Math.sqrt(d2));
        hb += (st.hBase - hb) * t;
      }
      if (monoStamp) {
        const dx = x - monoStamp.sx, dz = z - monoStamp.sz, d2 = dx * dx + dz * dz;
        if (d2 < monoStamp.r1 * monoStamp.r1) {
          const t = 1 - nSmooth(monoStamp.r0, monoStamp.r1, Math.sqrt(d2));
          hs += (monoStamp.hSmooth - hs) * t;
        }
      }
      hRawBase[idx] = hb; hRawSmooth[idx] = hs;
    }
  }

  // Two gentle separable blur passes on hRawSmooth (only where active and away from monolith_c plateau) to ensure natural rolling hills
  const tmp = new Float32Array(hRawSmooth);
  const blurPass = (src, dst) => {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const idx = j * N + i;
        if (!active[idx]) continue;
        let acc = 0, wsum = 0;
        for (let k = -2; k <= 2; k++) {
          const ii = nClamp(i + k, 0, N - 1) | 0, kIdx = j * N + ii;
          if (!active[kIdx]) continue;
          const w = k === 0 ? 0.36 : Math.abs(k) === 1 ? 0.24 : 0.08;
          acc += src[kIdx] * w; wsum += w;
        }
        dst[idx] = wsum > 0 ? acc / wsum : src[idx];
      }
    }
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const idx = j * N + i;
        if (!active[idx]) continue;
        let acc = 0, wsum = 0;
        for (let k = -2; k <= 2; k++) {
          const jj = nClamp(j + k, 0, N - 1) | 0, kIdx = jj * N + i;
          if (!active[kIdx]) continue;
          const w = k === 0 ? 0.36 : Math.abs(k) === 1 ? 0.24 : 0.08;
          acc += dst[kIdx] * w; wsum += w;
        }
        src[idx] = wsum > 0 ? acc / wsum : dst[idx];
      }
    }
  };
  blurPass(hRawSmooth, tmp);
  blurPass(hRawSmooth, tmp);

  const delta = new Float32Array(N * N);
  const half = new Uint16Array(N * N * 4);
  const idxAt = (ii, jj) => nClamp(jj, 0, N - 1) * N + nClamp(ii, 0, N - 1);
  for (let j = 0; j < N; j++) {
    const z = DELTA_Z0 + (j + 0.5) * step;
    const fz = smooth(0, 65, z - DELTA_Z0) * smooth(0, 65, DELTA_Z0 + DELTA_SIZE - z);
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      if (!active[idx]) continue;
      const x = DELTA_X0 + (i + 0.5) * step;
      const fx = smooth(0, 65, x - DELTA_X0) * smooth(0, 65, DELTA_X0 + DELTA_SIZE - x);
      let mk = 1;
      if (monoStamp) mk = nSmooth(monoStamp.r0 * 0.7, monoStamp.r1, Math.hypot(x - monoStamp.sx, z - monoStamp.sz));
      const d = (hRawSmooth[idx] - hRawBase[idx]) * fx * fz * mk;
      const q = THREE.DataUtils.toHalfFloat(d);
      delta[idx] = THREE.DataUtils.fromHalfFloat(q);
      half[idx * 4] = q;
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      if (!active[idx]) continue;
      const x = DELTA_X0 + (i + 0.5) * step, z = DELTA_Z0 + (j + 0.5) * step;
      const fx = smooth(0, 65, x - DELTA_X0) * smooth(0, 65, DELTA_X0 + DELTA_SIZE - x);
      const fz = smooth(0, 65, z - DELTA_Z0) * smooth(0, 65, DELTA_Z0 + DELTA_SIZE - z);
      let mk = 1;
      if (monoStamp) mk = nSmooth(monoStamp.r0 * 0.7, monoStamp.r1, Math.hypot(x - monoStamp.sx, z - monoStamp.sz));
      const w = fx * fz * mk;
      const ip = idxAt(i + 1, j), im = idxAt(i - 1, j), jp = idxAt(i, j + 1), jm = idxAt(i, j - 1);
      const dbx = (hRawBase[ip] - hRawBase[im]) / (2 * step), dbz = (hRawBase[jp] - hRawBase[jm]) / (2 * step);
      const dsx = (hRawSmooth[ip] - hRawSmooth[im]) / (2 * step), dsz = (hRawSmooth[jp] - hRawSmooth[jm]) / (2 * step);
      const ny = 1 / Math.hypot(dbx, 1, dbz);
      half[idx * 4 + 1] = THREE.DataUtils.toHalfFloat(ny * (dsx - dbx) * w);
      half[idx * 4 + 2] = THREE.DataUtils.toHalfFloat(ny * (dsz - dbz) * w);
    }
  }
  return { delta, half };
}

/** GLSL shared by the terrain vertex/fragment shaders and the cover materials (needs shaderlib GL_COMMON for vn/fbm2). */
export const GROUND_GLSL = /* glsl */`
uniform sampler2D uMicro; uniform vec4 uMicroCfg;      // xy: fade centre, z,w: fade radii
uniform sampler2D uDelta; uniform vec4 uDeltaRect;     // xy: min corner (x0,z0), zw: 1/size
uniform vec4 uSculpt[${SCULPT_MAX}];                    // x,z,radius,height
uniform vec4 uObj[${OBJ_MAX}];                          // x,z,radius,strength (landmark footprints)
uniform vec4 uPath[${PATH_MAX}]; uniform vec4 uPathCfg; // segments (ax,az,bx,bz); x: count, y: half width
float deltaH(vec2 p){
  vec2 uv = (p - uDeltaRect.xy) * uDeltaRect.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 0.0;
  return texture(uDelta, uv).r;
}
float microRaw(vec2 p){
  float a = texture(uMicro, p / ${MICRO_P1}.0).r;
  float b = texture(uMicro, vec2(dot(p, vec2(0.8, 0.6)), dot(p, vec2(-0.6, 0.8))) / ${MICRO_P2}.0 + vec2(0.37, 0.11)).r;
  return 0.65 * a + 0.45 * b;
}
float microH(vec2 p){ return microRaw(p) * (1.0 - smoothstep(uMicroCfg.z, uMicroCfg.w, length(p - uMicroCfg.xy))); }
float sculptH(vec2 p){
  float h = 0.0;
  for (int i = 0; i < ${SCULPT_MAX}; i++) { vec4 s = uSculpt[i]; if (s.w == 0.0) continue; float d = length(p - s.xy) / s.z; if (d >= 1.0) continue; float t = 1.0 - d; h += s.w * t * t * (3.0 - 2.0 * t); }
  return h;
}
vec2 sculptG(vec2 p){
  vec2 g = vec2(0.0);
  for (int i = 0; i < ${SCULPT_MAX}; i++) { vec4 s = uSculpt[i]; if (s.w == 0.0) continue; vec2 dv = p - s.xy; float l = length(dv); float d = l / s.z; if (d >= 1.0 || l < 1e-4) continue; float t = 1.0 - d; g += s.w * 6.0 * t * (1.0 - t) * (-1.0 / s.z) * dv / l; }
  return g;
}
vec2 deltaG(vec2 p){
  vec2 uv = (p - uDeltaRect.xy) * uDeltaRect.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec2(0.0);
  return texture(uDelta, uv).gb;
}
float groundOffset(vec2 p){ return deltaH(p) + microH(p) + sculptH(p); }
vec2 groundGrad(vec2 p){
  const float e = 0.4;
  vec2 mg = vec2(microH(p + vec2(e, 0.0)) - microH(p - vec2(e, 0.0)), microH(p + vec2(0.0, e)) - microH(p - vec2(0.0, e))) / (2.0 * e);
  return deltaG(p) + mg + sculptG(p);
}
float pathDist(vec2 p){
  float best = 1e4; int n = int(uPathCfg.x);
  for (int i = 0; i < ${PATH_MAX}; i++) { if (i >= n) break; vec4 s = uPath[i]; vec2 pa = p - s.xy, ba = s.zw - s.xy; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0); best = min(best, length(pa - ba * h)); }
  return best;
}
/* x: contact AO multiplier (1 = none), y: dirt/rubble ring strength 0..1 */
vec2 objectContact(vec2 p){
  float ao = 1.0, ring = 0.0;
  for (int i = 0; i < ${OBJ_MAX}; i++) {
    vec4 o = uObj[i]; if (o.z <= 0.0) continue; float d = length(p - o.xy); if (d > o.z + 4.0) continue;
    ao *= 1.0 - o.w * 0.2 * (1.0 - smoothstep(o.z * 0.45, o.z * 1.05, d));                    // tight contact darkening only (no stain halo)
    ring = max(ring, o.w * smoothstep(o.z * 0.6, o.z * 0.95, d) * (1.0 - smoothstep(o.z + 0.4, o.z + 2.2, d)));
  }
  return vec2(ao, ring);
}
`;

export function createGround() {
  /* ---- de-terrace delta texture (CPU + GPU copies) */
  const { delta, half: deltaHalf } = buildSmoothDelta();
  const deltaTex = new THREE.DataTexture(deltaHalf, DELTA_N, DELTA_N, THREE.RGBAFormat, THREE.HalfFloatType);
  deltaTex.wrapS = deltaTex.wrapT = THREE.ClampToEdgeWrapping;
  deltaTex.minFilter = deltaTex.magFilter = THREE.LinearFilter;
  deltaTex.generateMipmaps = false; deltaTex.needsUpdate = true;
  const deltaAt = (x, z) => {
    const u = (x - DELTA_X0) / DELTA_SIZE, v = (z - DELTA_Z0) / DELTA_SIZE;
    if (u <= 0 || v <= 0 || u >= 1 || v >= 1) return 0;
    const fx0 = u * DELTA_N - 0.5, fz0 = v * DELTA_N - 0.5;
    const i0 = clamp(Math.floor(fx0), 0, DELTA_N - 1) | 0, j0 = clamp(Math.floor(fz0), 0, DELTA_N - 1) | 0;
    const i1 = Math.min(DELTA_N - 1, i0 + 1), j1 = Math.min(DELTA_N - 1, j0 + 1);
    const tx = clamp(fx0 - i0), tz = clamp(fz0 - j0);
    const a = delta[j0 * DELTA_N + i0], b = delta[j0 * DELTA_N + i1], c = delta[j1 * DELTA_N + i0], d = delta[j1 * DELTA_N + i1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };

  /* ---- micro-relief texture (tileable value-noise fbm), CPU + GPU copies (smooth low-frequency rolling octaves) */
  const N = MICRO_N, micro = new Float32Array(N * N), half = new Uint16Array(N * N);
  const oct = [[6, 0.072, 11], [12, 0.036, 12], [24, 0.015, 13]];
  const lat = (g, ix, iz, seed) => hash2(((ix % g) + g) % g, ((iz % g) + g) % g, seed);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v = 0;
    for (const [g, amp, seed] of oct) {
      const x = (i / N) * g, z = (j / N) * g, ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
      const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
      const a = lat(g, ix, iz, seed), b = lat(g, ix + 1, iz, seed), c = lat(g, ix, iz + 1, seed), d = lat(g, ix + 1, iz + 1, seed);
      v += amp * ((a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w) - 0.5) * 2;
    }
    const q = THREE.DataUtils.toHalfFloat(v); half[j * N + i] = q; micro[j * N + i] = THREE.DataUtils.fromHalfFloat(q);
  }
  const microTex = new THREE.DataTexture(half, N, N, THREE.RedFormat, THREE.HalfFloatType);
  microTex.wrapS = microTex.wrapT = THREE.RepeatWrapping; microTex.minFilter = microTex.magFilter = THREE.LinearFilter; microTex.generateMipmaps = false; microTex.needsUpdate = true;
  const wrap = (i) => ((i % N) + N) % N;
  const bil = (u, v) => { const x = u * N - 0.5, y = v * N - 0.5, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const a = micro[wrap(iy) * N + wrap(ix)], b = micro[wrap(iy) * N + wrap(ix + 1)], c = micro[wrap(iy + 1) * N + wrap(ix)], d = micro[wrap(iy + 1) * N + wrap(ix + 1)]; return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };

  const uniforms = {
    uMicro: { value: microTex }, uMicroCfg: { value: new THREE.Vector4(410, -520, 190, 310) },
    uDelta: { value: deltaTex }, uDeltaRect: { value: new THREE.Vector4(DELTA_X0, DELTA_Z0, 1 / DELTA_SIZE, 1 / DELTA_SIZE) },
    uSculpt: { value: Array.from({ length: SCULPT_MAX }, () => new THREE.Vector4()) },
    uObj: { value: Array.from({ length: OBJ_MAX }, () => new THREE.Vector4()) },
    uPath: { value: Array.from({ length: PATH_MAX }, () => new THREE.Vector4()) }, uPathCfg: { value: new THREE.Vector4(0, 1.15, 0, 0) },
  };
  const G = { uniforms, sculpts: [], discs: [], segs: [], pathHalf: 1.15 };

  G.deltaAt = deltaAt;
  G.baseSmooth = (x, z) => baseHeight(x, z) + deltaAt(x, z);
  G.microAt = (x, z) => { const c = uniforms.uMicroCfg.value, r = Math.hypot(x - c.x, z - c.y); const f = 1 - smooth(c.z, c.w, r); if (f <= 0) return 0; return f * (0.65 * bil(x / MICRO_P1, z / MICRO_P1) + 0.45 * bil((x * 0.8 + z * 0.6) / MICRO_P2 + 0.37, (-x * 0.6 + z * 0.8) / MICRO_P2 + 0.11)); };
  G.sculptAt = (x, z) => { let h = 0; for (const s of G.sculpts) { const d = Math.hypot(x - s.x, z - s.z) / s.r; if (d >= 1) continue; const t = 1 - d; h += s.h * t * t * (3 - 2 * t); } return h; };
  /** the displaced surface the terrain shader draws (and the Surveyor / props stand on) */
  G.height = (x, z) => G.baseSmooth(x, z) + G.sculptAt(x, z) + G.microAt(x, z);
  G.groundMin = (x, z, r) => { let y = G.height(x, z); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; y = Math.min(y, G.height(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return y; };
  G.groundMean = (x, z, r) => { let y = G.height(x, z); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; y += G.height(x + Math.cos(a) * r, z + Math.sin(a) * r); } return y / 9; };
  G.slopeAt = (x, z) => { const h0 = (px, pz) => G.baseSmooth(px, pz) + G.sculptAt(px, pz); const e = 1, hx = h0(x - e, z) - h0(x + e, z), hz = h0(x, z - e) - h0(x, z + e); return 1 - 2 * e / Math.hypot(hx, 2 * e, hz); };

  G.setSculpt = (list) => { G.sculpts = list.slice(0, SCULPT_MAX); uniforms.uSculpt.value.forEach((v, i) => { const s = G.sculpts[i]; s ? v.set(s.x, s.z, s.r, s.h) : v.set(0, 0, 1, 0); }); G.invalidate(); };
  /** polylines [[x,z],...] -> straight segments (callers pre-smooth); half = half width in metres */
  G.setPaths = (lines, half = 1.15) => {
    G.segs = []; for (const pl of lines) for (let i = 0; i < pl.length - 1; i++) G.segs.push([pl[i][0], pl[i][1], pl[i + 1][0], pl[i + 1][1]]);
    G.segs = G.segs.slice(0, PATH_MAX); G.pathHalf = half; uniforms.uPathCfg.value.set(G.segs.length, half, 0, 0);
    uniforms.uPath.value.forEach((v, i) => { const s = G.segs[i]; s ? v.set(...s) : v.set(0, 0, 0, 0); }); G.invalidate();
  };
  G.pathDist = (x, z) => { let best = 1e9; for (const [ax, az, bx, bz] of G.segs) { const pax = x - ax, paz = z - az, bax = bx - ax, baz = bz - az, h = clamp((pax * bax + paz * baz) / Math.max(bax * bax + baz * baz, 1e-4)); best = Math.min(best, Math.hypot(pax - bax * h, paz - baz * h)); } return best; };
  /** landmark footprint: r = ground radius of the object, k = contact strength 0..1 */
  G.addDisc = (x, z, r, k = 1) => { if (G.discs.length >= OBJ_MAX) return; G.discs.push({ x, z, r, k }); uniforms.uObj.value[G.discs.length - 1].set(x, z, r, k); G.invalidate(); };
  G.clearings = []; G.setClearings = (list) => { G.clearings = list.slice(); G.invalidate(); };
  G.discDist = (x, z) => {
    let best = 1e9, excl = 1e9, ring = 0, ao = 1;
    for (const o of G.discs) {
      const d = Math.hypot(x - o.x, z - o.z);
      best = Math.min(best, d - o.r);
      excl = Math.min(excl, d - (o.r * 0.72 + 0.1));                                   // grass grows right up to (and under the edge of) every base
      ao *= 1 - o.k * 0.3 * (1 - smooth(o.r * 0.5, o.r * 1.1, d));
      ring = Math.max(ring, o.k * smooth(o.r * 0.6, o.r * 0.95, d) * (1 - smooth(o.r + 0.4, o.r + 2.2, d)));
    }
    return { d: best, excl, ao, ring };
  };

  /* ---- toroidal field texture */
  const W = FIELD_W, fdata = new Float32Array(W * W * 4);
  const ftex = new THREE.DataTexture(fdata, W, W, THREE.RGBAFormat, THREE.FloatType);
  ftex.minFilter = ftex.magFilter = THREE.NearestFilter; ftex.wrapS = ftex.wrapT = THREE.RepeatWrapping; ftex.generateMipmaps = false; ftex.needsUpdate = true;
  uniforms.uField = { value: ftex }; uniforms.uFieldCfg = { value: new THREE.Vector4(W, 1, 0, 0) };
  const ownX = new Int32Array(W).fill(1e9), ownZ = new Int32Array(W).fill(1e9);
  const wmod = (a) => ((a % W) + W) % W;
  function bake(wx, wz, out) {
    const x = wx + 0.5, z = wz + 0.5, base = G.baseSmooth(x, z);
    const h = base + G.sculptAt(x, z) + G.microAt(x, z);
    const sAt = (px, pz) => G.baseSmooth(px, pz) + G.sculptAt(px, pz);
    const hx = sAt(x - 1, z) - sAt(x + 1, z), hz = sAt(x, z - 1) - sAt(x, z + 1), slope = 1 - 2 / Math.hypot(hx, 2, hz);
    const n1 = fbm(x / 15, z / 15, 3), n2 = vnoise(x / 3.2, z / 3.2, 8), n3 = vnoise(x / 1.3, z / 1.3, 9);
    const pd = G.segs.length ? G.pathDist(x, z) : 1e9, hw = G.pathHalf, disc = G.discDist(x, z);
    // drifts: wind-stretched dense patches beside open ground (bold shapes instead of an even spread)
    const ax = (x * 0.8 + z * 0.6) / 17, az = (-x * 0.6 + z * 0.8) / 7.5, drift = smooth(0.46, 0.6, fbm(ax + (n1 - 0.5) * 1.2, az, 31));
    let grass = 0.13 + 0.87 * drift; grass *= 0.72 + 0.56 * n2; grass *= 0.85 + 0.3 * n3;
    grass = Math.max(grass, 0.85 * disc.ring * smooth(0.3, 0.7, n3 + 0.2));       // tufts crowd the foot of every landmark
    grass *= smooth(0.7 * hw, 1.7 * hw, pd) * (1 - 0.86 * smooth(0.13, 0.34, slope) - 0.14 * smooth(0.45, 0.62, slope)) /* PLANTS: slopes keep some short grass */ * smooth(0.0, 0.5, disc.excl);
    for (const c of G.clearings) grass *= 1 - c[3] * (1 - smooth(c[2] * 0.45, c[2], Math.hypot(x - c[0], z - c[1])));
    let peb = 0.12 + 0.35 * smooth(0.45, 0.8, vnoise(x / 6, z / 6, 21)) + 0.3 * smooth(0.12, 0.34, slope);
    peb += 0.75 * (1 - smooth(hw * 0.9, hw * 2.8, pd)) * (0.5 + n3) + 1.4 * disc.ring;
    peb *= smooth(0.0, 0.35, disc.excl + 0.12);
    out[0] = h; out[1] = clamp(grass, 0, 1); out[2] = disc.ao; out[3] = clamp(peb, 0, 1.6);
  }
  const tmp = [0, 0, 0, 0];
  G.invalidate = () => { ownX.fill(1e9); ownZ.fill(1e9); G.dirty = true; };
  /** keep the field centred on (cx,cz); recompute the stale columns/rows (everything on first call) */
  G.update = (cx, cz, budgetRows = 6) => {
    const lo = [Math.floor(cx) - W / 2, Math.floor(cz) - W / 2]; let stale = 0, done = 0;
    const wantX = new Int32Array(W), wantZ = new Int32Array(W);
    for (let i = 0; i < W; i++) { wantX[i] = lo[0] + wmod(i - lo[0]); wantZ[i] = lo[1] + wmod(i - lo[1]); }
    const colStale = [], rowStale = [];
    for (let i = 0; i < W; i++) { if (ownX[i] !== wantX[i]) colStale.push(i); if (ownZ[i] !== wantZ[i]) rowStale.push(i); }
    stale = colStale.length + rowStale.length; if (!stale) return 0;
    const first = colStale.length === W || rowStale.length === W;
    if (!first && colStale.length + rowStale.length > budgetRows) { // spread big jumps over frames: advance only part of the stale set
      colStale.length = Math.min(colStale.length, Math.ceil(budgetRows / 2)); rowStale.length = Math.min(rowStale.length, Math.ceil(budgetRows / 2));
    }
    const doTex = (i, j) => { bake(wantX[i], wantZ[j], tmp); const o = (j * W + i) * 4; fdata[o] = tmp[0]; fdata[o + 1] = tmp[1]; fdata[o + 2] = tmp[2]; fdata[o + 3] = tmp[3]; done++; };
    const cs = new Set(colStale), rs = new Set(rowStale);
    for (const i of colStale) for (let j = 0; j < W; j++) if (!rs.has(j)) doTex(i, j);
    for (const j of rowStale) for (let i = 0; i < W; i++) doTex(i, j);
    for (const i of colStale) ownX[i] = wantX[i]; for (const j of rowStale) ownZ[j] = wantZ[j];
    ftex.needsUpdate = true; G.dirty = false; return done;
  };
  /** CPU mirror of the shader's field read: returns bilinear [h, grass, ao, pebble] into out */
  G.fieldAt = (x, z, out) => {
    const tx = x - 0.5, tz = z - 0.5, ix = Math.floor(tx), iz = Math.floor(tz), fx = tx - ix, fz = tz - iz;
    const i0 = wmod(ix), i1 = wmod(ix + 1), j0 = wmod(iz), j1 = wmod(iz + 1);
    for (let c = 0; c < 4; c++) { const a = fdata[(j0 * W + i0) * 4 + c], b = fdata[(j0 * W + i1) * 4 + c], cc = fdata[(j1 * W + i0) * 4 + c], d = fdata[(j1 * W + i1) * 4 + c]; out[c] = a + (b - a) * fx + (cc - a) * fz + (a - b - cc + d) * fx * fz; }
    return out;
  };
  G.fieldTex = ftex; G.FIELD_W = W;
  G.vn = vnoise; G.hash2 = hash2; G.smooth = smooth; G.clamp = clamp;
  return G;
}

/** GLSL: toroidal field fetch (vertex or fragment). Returns vec4(h, grass, ao, pebble) with manual bilinear. */
export const FIELD_GLSL = /* glsl */`
uniform sampler2D uField; uniform vec4 uFieldCfg;
vec4 fieldTexel(ivec2 c){ int W = int(uFieldCfg.x); int o = W * 16; return texelFetch(uField, ivec2((c.x + o) % W, (c.y + o) % W), 0); } // (negative % is implementation-defined: offset by a multiple of W instead)
vec4 fieldAt(vec2 p){
  vec2 t = p - 0.5; vec2 f = fract(t); ivec2 i = ivec2(floor(t));
  vec4 a = fieldTexel(i), b = fieldTexel(i + ivec2(1, 0)), c = fieldTexel(i + ivec2(0, 1)), d = fieldTexel(i + ivec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;
