import { HEADER, MATH } from './common.glsl.js';

export const skyVert = `${HEADER}
in vec3 position;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane: depth==1 -> only unoccluded sky pixels pass later depth tests
}`;

/**
 * Sky dome. Table-driven atmosphere (zenith/horizon/anti-solar colours from atmosphere.js, already in pre-exposure HDR)
 * plus Mie aureole, sunset haze, sun disc (angular radius exaggerated at noon), twin sun, moon, stars, black stars,
 * cirrus layer with 22deg halo, sun-dogs (parhelia) and the circumzenithal arc.
 * Defines: LOW (cheaper cirrus, no milky way)
 */
export const skyFrag = `${HEADER}${MATH}
in vec3 vDir;
out vec4 fragColor;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSun2Dir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uAnti;
uniform vec3 uFog;
uniform vec3 uSunTint;     // direct-sun colour (linear, ~unit luminance)
uniform vec3 uDisc;        // sun disc radiance (pre-exposure)
uniform vec3 uMoonRad;
uniform vec3 uCarcCol;     // pale second-sun colour
uniform vec4 uP0;          // x sunsetAmt, y night, z glowAmt, w discAngularRadius (rad)
uniform vec4 uP1;          // x cirrusCover, y haloAmt, z time, w sunUp
uniform vec4 uP2;          // x dogAmt, y blackStars, z twin, w czaAmt
uniform vec4 uCza;         // x CZA radius from zenith (rad), y star visibility 0..1 (lags night: stars only once the sun is well below the horizon)
uniform vec3 uDogL;
uniform vec3 uDogR;
uniform vec2 uWindDir;
uniform vec2 uCirrusOff;
uniform vec4 uBlack[11];   // xyz dir, w angular radius (rad)
uniform sampler2D uNoise;
uniform mat3 uStarRot;     // celestial rotation (stars + milky way turn through the night)

float cirrusField(vec3 d){
  float hgt = d.y; if (hgt <= 0.0) return 0.0;
  vec2 p = d.xz / (hgt + 0.14) * 0.55 + uCirrusOff;
  vec2 q = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
  q = vec2(q.x * 0.30, q.y * 1.5);                                    // streaks elongated along the wind
  float n  = texture(uNoise, q * 0.07).r;
  vec2  w  = texture(uNoise, q * 0.19 + 0.37).gb;
  float n2 = texture(uNoise, q * 0.43 + (w - 0.5) * 0.6).b;
#ifdef LOW
  float f = n * 0.62 + n2 * 0.38;
#else
  float n3 = texture(uNoise, q * 1.05 + (w - 0.5) * 0.9).a;
  float f = n * 0.46 + n2 * 0.34 + n3 * 0.20;
#endif
  float c = smoothstep(0.66 - uP1.x * 0.22, 0.95, f);
  return c * smoothstep(0.0, 0.18, hgt);
}
vec3 rainbow(float h){ return 0.5 + 0.5 * cos(TAU * (h + vec3(0.0, 0.33, 0.67))); }
float dogGlow(vec3 d, vec3 dogDir, vec3 outward, out float side){
  float a = acos(clamp(dot(d, dogDir), -1.0, 1.0));
  side = dot(d - dogDir, outward);
  float core = exp(-(a * a) / (2.0 * 0.018 * 0.018));
  float tail = exp(-a * 26.0) * smoothstep(-0.02, 0.1, side) * 0.35;  // tail streams away from the sun
  return core + tail;
}
vec3 starField(vec3 d, float night){
  vec3 p = d * 62.0; vec3 ip = floor(p); vec3 fp = fract(p);
  float h = hash13(ip);
  float sel = step(0.955, h);
  vec3 pos = hash33(ip + 7.7) * 0.7 + 0.15;
  float dd = length(fp - pos);
  float mag = hash13(ip + 3.1);
  float size = mix(0.07, 0.17, mag * mag);
  float tw = 0.75 + 0.25 * sin(uP1.z * (2.0 + mag * 5.0) + h * 90.0);
  float s = sel * exp(-(dd * dd) / (size * size * 0.5)) * tw * (0.35 + 1.8 * mag * mag);
  vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.72), hash13(ip + 11.0));
  // faint milky-way band
  vec3 gn = normalize(vec3(0.42, 0.74, 0.52));
  float band = exp(-pow(dot(d, gn) / 0.2, 2.0));
  float mw = 0.0;
#ifndef LOW
  mw = band * texture(uNoise, d.xz * 0.9 + d.y * 0.3).g * 0.05;
#endif
  return (tint * s * 3.0 + vec3(0.55, 0.65, 0.9) * mw) * night;
}

void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  float up = max(y, 0.0);
  float mu = dot(d, uSunDir);
  float ang = acos(clamp(mu, -1.0, 1.0));
  float sunsetAmt = uP0.x, night = uP0.y, sunUp = uP1.w;

  // ---- base gradient (airmass-like exponential falloff) + sun side / anti-solar horizon colours
  float hk = exp(-up * 6.0);
  vec2 hd = normalize(d.xz + vec2(1e-5, 0.0)); vec2 sd = normalize(uSunDir.xz + vec2(1e-5, 0.0));
  float side = 0.5 + 0.5 * dot(hd, sd);
  vec3 hor = mix(uHorizon, mix(uAnti, uHorizon, side), clamp(sunsetAmt, 0.0, 1.0));
  vec3 col = mix(uZenith, hor, hk);
  // earth-shadow / belt-of-venus band darkening high on the anti-solar side at twilight
  col = mix(col, uAnti * 0.9, clamp(sunsetAmt, 0.0, 1.0) * (1.0 - side) * smoothstep(0.0, 0.5, up) * 0.35 * (1.0 - smoothstep(0.5, 0.9, up)));

  // ---- Mie aureole + sunset haze (brightens towards the sun, tinted by the sun's transmitted colour)
  float glow = exp(-ang * 8.0) * 0.55 + exp(-ang * 2.2) * 0.10 + pow(max(mu, 0.0), 8.0) * 0.04;
  col += uSunTint * glow * uP0.z * sunUp;
  col += uSunTint * sunsetAmt * exp(-ang * 1.8) * hk * 0.55 * sunUp;

  // ---- below the horizon: darken towards a ground haze (terrain normally hides this)
  col *= mix(1.0, 0.55, smoothstep(0.0, -0.35, y));
  // horizon haze matches the scene fog colour so terrain fog and sky meet seamlessly
  col = mix(col, uFog, smoothstep(0.075, 0.0, y) * 0.75);

  // ---- cirrus layer + ice-crystal halos
  float cir = cirrusField(d);
  float skyL = min(luma(uZenith + uHorizon), 1.0) * 0.5;   // bounded: the raw horizon radiance is >1 pre-exposure and used to bleach everything white
  float lit = sunUp * (0.55 + 0.45 * pow(max(mu, 0.0), 2.0));
  vec3 cirCol = mix(uSunTint, vec3(1.0), 0.45) * (0.9 + 1.6 * pow(max(mu, 0.0), 6.0));
  col = mix(col, col * 0.9 + cirCol * 0.45 * (0.25 + lit) * skyL * 2.4, cir * 0.36);
  float breakup = 0.55 + 0.9 * texture(uNoise, vec2(atan(d.z, d.x) * 0.35, ang * 1.5) ).a;
  // 22 degree halo: sharp red inner edge, soft cyan outer
  float rH = 0.3840;
  float halo = smoothstep(rH - 0.012, rH, ang) * exp(-(ang - rH) * 34.0);
  vec3 haloCol = mix(vec3(1.0, 0.35, 0.18), vec3(0.35, 0.78, 1.0), smoothstep(rH, rH + 0.06, ang));
  float h46 = exp(-pow((ang - 0.803) / 0.03, 2.0)) * 0.18;
  col += (haloCol * halo + vec3(0.5, 0.7, 1.0) * h46) * uP1.y * breakup * skyL * 2.4 * (0.35 + cir * 0.8) * sunUp;
  // sun dogs
  if (uP2.x > 0.001) {
    vec3 oL = normalize(uDogL - uSunDir * dot(uDogL, uSunDir)); vec3 oR = normalize(uDogR - uSunDir * dot(uDogR, uSunDir));
    float sL, sR; float gL = dogGlow(d, uDogL, oL, sL); float gR = dogGlow(d, uDogR, oR, sR);
    vec3 cL = mix(vec3(1.0, 0.5, 0.3), vec3(0.55, 0.85, 1.0), smoothstep(-0.02, 0.06, sL));
    vec3 cR = mix(vec3(1.0, 0.5, 0.3), vec3(0.55, 0.85, 1.0), smoothstep(-0.02, 0.06, sR));
    col += (cL * gL + cR * gR) * uP2.x * skyL * 4.0 * (0.4 + cir) * sunUp;
  }
  // circumzenithal arc
  if (uP2.w > 0.001) {
    float za = acos(clamp(y, -1.0, 1.0));
    float band = exp(-pow((za - uCza.x) / 0.05, 2.0));
    float g = smoothstep(0.15, 0.85, dot(hd, sd));
    float hue = clamp((za - uCza.x) / 0.14 + 0.5, 0.0, 1.0);
    col += rainbow(1.0 - hue * 0.75) * band * g * uP2.w * skyL * 3.0 * (0.4 + cir);
  }

  // ---- night: stars + moon
  if (night > 0.001) {
    float hide = smoothstep(0.0, 0.12, y) * (1.0 - cir * 0.7);
    col += starField(uStarRot * d, uCza.y) * hide;
    float ma = acos(clamp(dot(d, uMoonDir), -1.0, 1.0)); float mr = 0.0135;
    float disc = smoothstep(mr, mr * 0.93, ma);
    float maria = 0.72 + 0.28 * texture(uNoise, d.xz * 3.0 + d.y * 2.0).r;
    col += uMoonRad * disc * maria * step(0.0, uMoonDir.y + 0.02) + uMoonRad * 0.07 * exp(-ma * 30.0) * step(0.0, uMoonDir.y + 0.02);
  }

  // ---- black stars (Carcosa tier >= 2): ink discs with white rings, visible even at noon
  if (uP2.y > 0.001) {
    for (int i = 0; i < 11; i++) {
      vec4 b = uBlack[i];
      float a = acos(clamp(dot(d, b.xyz), -1.0, 1.0));
      float r = b.w;
      float disc = smoothstep(r, r * 0.82, a);
      col = mix(col, vec3(0.002, 0.003, 0.006), disc * uP2.y);
      float ring = exp(-pow((a - r * 1.28) / (r * 0.11), 2.0));
      col += vec3(0.92, 0.95, 1.0) * ring * uP2.y * 2.6;
    }
  }

  // ---- twin sun (Carcosa): second disc 27 degrees from the first
  if (uP2.z > 0.001) {
    float a2 = acos(clamp(dot(d, uSun2Dir), -1.0, 1.0)); float r2 = uP0.w * 0.7;
    float disc2 = smoothstep(r2, r2 * 0.9, a2);
    col += uCarcCol * (exp(-a2 * 9.0) * 0.5 + exp(-a2 * 2.5) * 0.08) * uP2.z * 1.6;
    col = mix(col, uCarcCol * 38.0, disc2 * uP2.z);
  }

  // ---- sun disc with limb darkening (radius exaggerated by the caller; luminance >> 20 for bloom)
  float r = uP0.w;
  float disc = smoothstep(r, r * 0.93, ang) * sunUp;
  float limb = 0.62 + 0.38 * sqrt(max(1.0 - (ang / r) * (ang / r), 0.0));
  col = mix(col, uDisc * limb, disc);

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}`;
