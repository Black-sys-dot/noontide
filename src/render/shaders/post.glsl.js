import { HEADER } from './common.glsl.js';
import { quadVert } from './clouds.glsl.js';

/**
 * Post shaders. Fragment strings for postprocessing `Effect`s use its `mainImage(...)` convention (the library adds
 * inputBuffer/depthBuffer/resolution/texelSize/aspect/time/readDepth()/getViewZ()). Pipeline order (post.js):
 *   AtmosFx  (HDR, pre-exposure in): heat shimmer + chromatic aberration + dread breath-blur, god rays (from the 1/4-res
 *            shaft buffer), veiling glare, lens flare, then EXPOSURE and a highlight energy clamp.
 *   Bloom    (library, on exposed HDR)
 *   Grade    (tonemap ACES/AgX -> display-linear, then colour grade, dread white-out, goggle rim, grain)
 *   SMAA / FXAA (library)  -> sRGB encode + dither by the final EffectPass
 * Defines for AtmosFx: SHIMMER, CA, GODRAYS, FLARE (1 full, 2 lite).
 */
export const atmosFxFrag = `
uniform vec2 uSunUv;
uniform vec4 uSun;      // x on-screen visibility, y unused, z glareMul, w flare strength (W, glare gating already applied)
uniform vec3 uSunCol;   // sun colour, unit luminance
uniform vec4 uA;        // x shimmer amplitude (uv), y chromatic aberration, z dread 0..1, w exposure
uniform vec4 uB;        // x time (s), y god-ray strength, z veiling glare, w highlight clamp (post-exposure)
uniform sampler2D tShafts;
uniform sampler2D tCloud;   // resolved cloud buffer (a = transmittance); white if none

float fxHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float fxNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float hexD(vec2 p){ p = abs(p); return max(dot(p, vec2(0.8660254, 0.5)), p.y); }

float sunVisibility(){
  vec2 o = vec2(0.012 / aspect, 0.012);
  float v = 0.0;
  vec2 q[5] = vec2[5](vec2(0.0), vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
  for (int i = 0; i < 5; i++) {
    vec2 s = clamp(uSunUv + q[i] * o, vec2(0.001), vec2(0.999));
    v += step(0.99999, readDepth(s));
  }
  v *= 0.2;
  return v * texture2D(tCloud, clamp(uSunUv, vec2(0.001), vec2(0.999))).a;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
  vec2 suv = uv;
#ifdef SHIMMER
  if (uA.x > 0.00001) {
    float vz = -getViewZ(depth);
    float m = smoothstep(12.0, 40.0, vz) * (1.0 - smoothstep(180.0, 420.0, vz)) * step(depth, 0.99999);
    if (m > 0.001) {
      vec2 n = vec2(fxNoise(vec2(uv.x * 90.0, uv.y * 36.0 + uB.x * 1.7)), fxNoise(vec2(uv.x * 70.0 + 13.0, uv.y * 30.0 - uB.x * 1.3))) - 0.5;
      vec2 s2 = uv + n * uA.x * m * vec2(1.0, 1.7);
      if (readDepth(s2) < 0.99999) suv = s2;   // never pull sky into terrain
    }
  }
#endif
  vec2 c = suv - 0.5;
  float r2 = dot(c * vec2(aspect, 1.0), c * vec2(aspect, 1.0));
  vec3 col = texture2D(inputBuffer, suv).rgb;
#ifdef CA
  float ca = uA.y * (0.35 + 2.4 * r2);
  if (ca > 0.00002) col = vec3(texture2D(inputBuffer, suv + c * ca).r, col.g, texture2D(inputBuffer, suv - c * ca).b);
#endif
  if (uA.z > 0.5) {   // dread breathing blur at the edges (uA.z = max(0, (dread - 0.6) / 0.4) + 0.5 gate handled in JS)
    float k = (uA.z - 0.5) * 2.0, br = 0.5 + 0.5 * sin(uB.x * 1.3);
    float e = smoothstep(0.04, 0.35, r2) * k * (0.5 + 0.5 * br) * 0.012;
    vec3 acc = col;
    acc += texture2D(inputBuffer, suv - c * e).rgb; acc += texture2D(inputBuffer, suv - c * e * 2.0).rgb; acc += texture2D(inputBuffer, suv + c * e).rgb;
    col = mix(col, acc * 0.25, min(1.0, k * smoothstep(0.04, 0.3, r2)));
  }
#ifdef GODRAYS
  if (uB.y > 0.0001) col += uSunCol * texture2D(tShafts, uv).r * uB.y;
#endif
  vec2 as = vec2(aspect, 1.0);
  vec2 d0 = (uv - uSunUv) * as;
  // veiling glare: concentrated around the sun (tight core + wide skirt), nothing at the far side of the frame
  if (uB.z > 0.0001) { float dl = length(d0), vg = (exp(-dl * 3.2) * 0.30 + exp(-dl * 9.0) * 0.9) * uB.z * uSun.x; col += uSunCol * vg; col += vec3(0.05) * exp(-dl * 4.5) * uB.z * uSun.x; }
  if (uSun.w > 0.0005 && uSun.x > 0.001) {
    float vis = sunVisibility();
    if (vis > 0.001) {
      vec2 a = (uv - 0.5) * as, s = (uSunUv - 0.5) * as;
      vec3 fl = vec3(0.0);
#if FLARE == 1
      for (int i = 0; i < 6; i++) {
        float fi = float(i);
        float k = -0.32 - fi * 0.37 + step(2.5, fi) * 1.9;      // ghost positions along the sun-centre axis
        float rad = 0.035 + 0.028 * fract(fi * 0.618 + 0.3) * 2.0;
        float d = hexD(a - s * k) / rad;
        float g = smoothstep(1.0, 0.74, d) * 0.16 + smoothstep(0.84, 1.0, d) * smoothstep(1.12, 0.96, d) * 0.6;
        vec3 tint = mix(vec3(0.35, 0.9, 1.0), vec3(1.0, 0.82, 0.35), fract(fi * 0.37 + 0.1));
        fl += tint * g * (0.55 - 0.05 * fi);
      }
      // anamorphic-ish halo ring and 6-point diffraction star (very subtle)
      float rs = length(a - s), ang = atan(a.y - s.y, a.x - s.x);
      fl += vec3(1.0, 0.9, 0.7) * exp(-pow((length(a) - length(s) * 0.75) / 0.05, 2.0)) * 0.10;
      fl += uSunCol * (pow(abs(cos(3.0 * ang)), 48.0) * exp(-rs * 6.5) * 0.35 + exp(-rs * 28.0) * 0.5);
#else
      for (int i = 0; i < 2; i++) { float fi = float(i); float d = length(a - s * (-0.45 - fi * 0.7)) / (0.05 + 0.03 * fi); fl += mix(vec3(0.4, 0.9, 1.0), vec3(1.0, 0.85, 0.4), fi) * smoothstep(1.0, 0.0, d) * 0.22; }
      fl += uSunCol * exp(-length(a - s) * 20.0) * 0.5;
#endif
      col += fl * uSun.w * vis * (0.4 + 0.6 * uSun.x);
    }
  }
  col *= uA.w;
  float mx = max(col.r, max(col.g, col.b));
  if (mx > uB.w) col *= uB.w / mx;
  outputColor = vec4(col, inputColor.a);
}`;

/** Shared tonemap + core colour grade (used by the Grade effect and by render.tonemapForCapture). Expects exposed HDR. */
const GRADE_CORE = `
vec3 tmAces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 agxContrast(vec3 x){ vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 tmAgx(vec3 c){
  const mat3 S2R = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 INS = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 OUTS = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  const mat3 R2S = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  vec3 v = INS * (S2R * c);
  v = clamp((log2(max(v, vec3(1e-10))) + 12.47393) / 16.500999, 0.0, 1.0);
  v = agxContrast(v);
  v = pow(max(OUTS * v, vec3(0.0)), vec3(2.2));
  return clamp(R2S * v, 0.0, 1.0);
}
// g0 = (Sunweight, goggles, Carcosa tier 0..3, night), dread 0..1, twi twilight 0..1 -> display-linear colour
vec3 gradeCore(vec3 c, vec4 g0, float dread, float twi){
  c = max(c, vec3(0.0));
#ifdef TONEMAP_AGX
  vec3 t = tmAgx(c);
#else
  vec3 t = tmAces(c);
#endif
  float W = g0.x, gog = g0.y, tier = g0.z / 3.0, night = g0.w;
  float dv = smoothstep(0.55, 1.0, dread);
  // saturation: bleached noon (-35%, midtones keep 65%), goggles pull it back to 0.8 (smoked glass), dread drains it
  float sat = mix(1.0, 0.9, smoothstep(0.55, 1.0, W));
  sat = mix(sat, mix(1.0, 0.8, smoothstep(0.3, 0.8, W)), gog);
  sat *= 1.0 - 0.45 * dv;
  float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
  t = mix(vec3(l), t, sat);
  // noon contrast lift
  t = mix(t, t * t * (3.0 - 2.0 * t), 0.28 * smoothstep(0.5, 1.0, W));
  l = dot(t, vec3(0.2126, 0.7152, 0.0722));
  // dawn/dusk: warm highlights, teal-blue shadows. Night: cool, lifted blacks.
  t *= mix(vec3(1.0), vec3(1.05, 0.99, 0.92), twi * smoothstep(0.25, 1.0, l));
  t *= mix(vec3(1.0), vec3(0.88, 1.0, 1.08), twi * (1.0 - smoothstep(0.0, 0.45, l)));
  t *= mix(vec3(1.0), vec3(0.88, 0.98, 1.12), night * 0.8);
  t += vec3(0.003, 0.007, 0.013) * night;
  // Carcosa: +4 saffron / -4 cyan per tier
  t *= mix(vec3(1.0), vec3(1.07, 1.02, 0.82), tier * 0.8 * smoothstep(0.15, 1.0, l));
  t *= mix(vec3(1.0), vec3(0.97, 1.0, 0.94), tier * (1.0 - smoothstep(0.0, 0.5, l)));
  return t;
}
float gHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

export const gradeFrag = `
uniform vec4 uG0;   // x Sunweight, y goggles 0..1, z Carcosa tier 0..3 (smoothed), w night 0..1
uniform vec4 uG1;   // x dread 0..1, y time (s), z goggle rim 0..1, w grain amplitude (~0.012 => +-1.2%)
uniform vec4 uG2;   // x twilight 0..1, y hurt 0..1, z unused, w unused
${GRADE_CORE}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  float dread = uG1.x, twi = uG2.x;
  vec3 t = gradeCore(inputColor.rgb, uG0, dread, twi);
  float dv = smoothstep(0.55, 1.0, dread);
  // goggle rim (dark brown, ~12%)
  vec2 pc = (uv - 0.5) * vec2(aspect, 1.0);
  float rr = length(pc);
  t = mix(t, vec3(0.09, 0.055, 0.035), uG1.z * 0.12 * smoothstep(0.35, 0.95, rr));
  // dread white-out vignette with breathing
  float br = 0.78 + 0.22 * sin(uG1.y * (1.1 + 1.4 * dread));
  t = mix(t, vec3(0.96, 0.97, 0.93), dv * smoothstep(0.2, 0.95, rr) * smoothstep(0.2, 0.95, rr) * br * 0.7);
  // hurt tint
  t = mix(t, t * vec3(1.0, 0.55, 0.5), uG2.y * smoothstep(0.3, 0.9, rr) * 0.6);
  // grain: subtle (about +-1-2% multiplicative, so dark pixels do not turn to speckle), zero at noon
  float gn = gHash(uv * resolution + fract(uG1.y) * 71.0) - 0.5;
  t *= 1.0 + gn * 2.0 * uG1.w;
  outputColor = vec4(clamp(t, 0.0, 1.0), inputColor.a);
}`;

/** render.tonemapForCapture: HDR render target -> exposed + tonemapped + graded + sRGB-encoded 8-bit-range image (full-screen triangle, RawShaderMaterial, GLSL3). */
export const captureFrag = `${HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec4 uG0;
uniform vec4 uG2;
uniform float uExposure;
uniform float uSrgb;     // 1 = write sRGB-encoded values (for readPixels / canvas / PNG), 0 = display-linear
${GRADE_CORE}
vec3 toSrgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main(){
  vec4 s = texture(uTex, vUv);
  vec3 t = clamp(gradeCore(s.rgb * uExposure, uG0, 0.0, uG2.x), 0.0, 1.0);
  fragColor = vec4(uSrgb > 0.5 ? toSrgb(t) : t, 1.0);
}`;

export const shaftVert = quadVert;
/** God-ray buffer, quarter res. R = integrated open-sky visibility towards the sun (terrain/trees/cloud bodies block). Define SHAFT_N. */
export const shaftFrag = `${HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uDepth;
uniform sampler2D uCloud;
uniform vec2 uSunUv;
uniform vec4 uParam;     // x density (fraction of the way to the sun), y frame, z unused, w unused
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec2 delta = (uSunUv - vUv) * uParam.x / float(SHAFT_N);
  vec2 p = vUv + delta * ign(gl_FragCoord.xy + uParam.y * 5.588238);
  float acc = 0.0, w = 1.0;
  for (int i = 0; i < SHAFT_N; i++) {
    bool inside = p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0;
    float open = inside ? step(0.99999, texture(uDepth, p).r) * texture(uCloud, p).a : 0.6;
    float glow = exp(-length(p - uSunUv) * 2.2);
    acc += open * glow * w; w *= 0.985; p += delta;
  }
  fragColor = vec4(acc / float(SHAFT_N), 0.0, 0.0, 1.0);
}`;
