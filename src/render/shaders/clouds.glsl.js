import { HEADER, MATH } from './common.glsl.js';

/** Godcloud: hunched colossus described by a union of soft ellipsoids (pareidolia, never literal). Shared by march + shadow shaders. */
const GOD = `uniform vec4 uGodA[3];    // x cx, y cz (world, m), z radius (m), w grow 0..1
uniform vec4 uGodB[3];    // x rotation, y seed, z glow, w unused
// ---- godcloud: hunched colossus described by a union of soft ellipsoids (pareidolia, never literal)
float ell(vec3 p, vec3 c, vec3 r){ vec3 q = (p - c) / r; return 1.0 - dot(q, q); }
float godMass(vec3 p, vec4 A, vec4 B, out float hN){
  hN = 0.0;
  float grow = A.w; if (grow <= 0.001) return 0.0;
  float R = A.z; float H = 4300.0 * grow;
  vec2 rel = p.xz - A.xy; float cr = cos(B.x), sr = sin(B.x);
  vec3 q = vec3(rel.x * cr - rel.y * sr, p.y - 1500.0, rel.x * sr + rel.y * cr);   // local frame, y = height above base
  if (length(q.xz) > R * 1.9) return 0.0;
  float s = B.y;
  hN = q.y / max(H, 1.0);
  float torso = ell(q, vec3(0.0, 0.40 * H, 0.0), vec3(0.52 * R, 0.44 * H, 0.44 * R));
  float shoulders = ell(q, vec3(0.02 * R, 0.70 * H, 0.0), vec3(0.70 * R, 0.12 * H, 0.36 * R));
  float head  = ell(q, vec3(0.10 * R, 0.90 * H, 0.04 * R), vec3(0.22 * R, 0.10 * H, 0.20 * R));
  float armL  = ell(q, vec3(-0.74 * R, 0.52 * H + 0.04 * H * sin(s), 0.10 * R), vec3(0.19 * R, 0.26 * H, 0.17 * R));
  float armR  = ell(q, vec3(0.66 * R, 0.80 * H + 0.03 * H * cos(s * 1.7), -0.10 * R), vec3(0.36 * R, 0.08 * H, 0.15 * R));
  float skirt = ell(q, vec3(0.0, 0.12 * H, 0.0), vec3(0.80 * R, 0.15 * H, 0.72 * R));
  float anvil = ell(q, vec3(0.04 * R, 0.985 * H, 0.0), vec3(0.90 * R, 0.03 * H, 0.80 * R));
  float m = max(max(max(torso, shoulders), max(head, armL)), max(max(armR, skirt), anvil));
  return clamp(m * 1.1, 0.0, 1.0);
}

`;

/** Fullscreen triangle vertex (quad pass). */
export const quadVert = `${HEADER}
in vec3 position;
out vec2 vUv;
void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Cloud ray-march (low-res, jittered). Output: rgb = in-scattered radiance (premultiplied), a = transmittance.
 * Slab [base, topMax]; regular cumulus tops <= 4500 m, godclouds up to 6000 m. Defines: STEPS_MAX
 */
export const marchFrag = `${HEADER}${MATH}
in vec2 vUv;
out vec4 fragColor;
uniform sampler3D uShape;
uniform sampler3D uDetail;
uniform sampler2D uWeather;
uniform sampler2D uBlue;
uniform vec3 uCamPos;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform vec2 uTan;        // tan(fovY/2)*aspect, tan(fovY/2)
uniform vec2 uJitter;     // NDC sub-pixel jitter
uniform vec4 uFrame;      // x frame, y blue-noise u offset, z blue-noise v offset, w time (s)
uniform vec3 uLightDir;   // towards the light (sun, or moon at night)
uniform vec3 uSunRad;     // sun radiance on cloud (pre-exposure)
uniform vec3 uAmbTop;
uniform vec3 uAmbBot;
uniform vec4 uCloud0;     // x base (m), y topMax (m), z coverage 0..1 (0.5 = map as authored), w extinction (1/m)
uniform vec4 uCloud1;     // x weather tile (m), y shape scale (1/m), z detail scale (1/m), w steps
uniform vec4 uWind;       // xy weather offset (m, wrapped), zw shape offset (tile units, wrapped)
uniform vec4 uQ;          // x light steps, y detail on, z haze distance (m), w max distance (m)
uniform vec3 uGlowCol;    // godcloud internal glow colour (pre-exposure)

const float PI_ = 3.14159265;

${GOD}
// ---- density
float weatherCov(vec4 w){ return clamp(w.r + (uCloud0.z - 0.5) * 1.2, 0.0, 1.0); }
float regularThickness(vec4 w, float cov){
  float typ = w.g; float core = w.b;
  return mix(900.0, 1900.0, typ) + 2500.0 * typ * smoothstep(0.15, 0.75, core) * smoothstep(0.35, 0.75, cov);
}
/** lod 0 = cheap (light march), 1 = full (adds detail erosion). hn out = height fraction inside the cloud */
float cloudDensity(vec3 p, int lod, out float hn){
  float base = uCloud0.x;
  float hm = p.y - base;
  hn = 0.0;
  float d = 0.0;
  vec4 w = texture(uWeather, (p.xz + uWind.xy) / uCloud1.x);
  float cov = weatherCov(w);
  float ext = regularThickness(w, cov);
  float hr = hm / ext;
  float dens = 0.0;
  vec3 q = p * uCloud1.y + vec3(uWind.z, uFrame.w * 0.0004, uWind.w);
  if (hr > 0.0 && hr < 1.0 && cov > 0.02) {
    float gradient = smoothstep(0.0, 0.09, hr) * (1.0 - smoothstep(0.62, 1.0, hr));
    float covH = cov * (1.0 - hr * (1.0 - w.b) * 0.55);
    vec4 s = texture(uShape, q);
    float wf = dot(s.gba, vec3(0.5, 0.3, 0.2));
    float shape = clamp(s.r + (wf - 0.48) * 0.9, 0.0, 1.0);
    // billowy base: flatten the bottom, round the top
    // sharp coverage remap (edge band ~0.25 wide instead of ~1/cov): defined cauliflower edges + high density contrast
    dens = clamp((shape * gradient - (1.0 - covH)) * 3.6, 0.0, 1.0);
    dens = dens * dens * (3.0 - 2.0 * dens) * mix(0.85, 1.0, smoothstep(0.0, 0.4, hr));
    hn = hr;
  }
  // godclouds
  float gd = 0.0;
  for (int g = 0; g < 3; g++) {
    if (uGodA[g].w > 0.001) {
      float gh; float gm = godMass(p, uGodA[g], uGodB[g], gh);
      if (gm > 0.0) {
        vec4 s2 = texture(uShape, q * 0.8 + float(g) * 0.31);
        vec4 s3 = texture(uShape, q * 2.3 + float(g) * 0.57);
        float sh = clamp(mix(s2.r, s3.r, 0.45) + (dot(mix(s2.gba, s3.gba, 0.45), vec3(0.5, 0.3, 0.2)) - 0.48) * 1.0, 0.0, 1.0);
        float gdn = clamp((sh * (0.55 + 0.45 * gm) - (1.0 - gm)) / max(gm, 0.05), 0.0, 1.0);
        if (gdn > gd) { gd = gdn; hn = clamp(gh, 0.0, 1.0); }
      }
    }
  }
  d = max(dens, gd);
  if (lod > 0 && d > 0.0 && uQ.y > 0.5) {
    vec3 dq = p * uCloud1.z + vec3(uWind.z * 6.0, uFrame.w * 0.0013, uWind.w * 6.0);
    vec3 dn = texture(uDetail, dq).rgb;
    float dfbm = dot(dn, vec3(0.5, 0.3, 0.2));
    float erode = mix(dfbm, 1.0 - dfbm, clamp(hn * 5.0, 0.0, 1.0));
    d = clamp((d - erode * 0.5) / (1.0 - erode * 0.5), 0.0, 1.0);
  }
  return d;
}

float phaseDual(float mu, float c){ // dual-lobe HG with a strong forward lobe (silver linings), normalised so isotropic == 1, clamped
  return min(4.0 * PI_ * mix(hgPhase(mu, -0.25 * c), hgPhase(mu, 0.80 * c), 0.30), 14.0);
}

void main(){
  vec2 ndc = vUv * 2.0 - 1.0 + uJitter;
  vec3 rd = normalize(uFwd + ndc.x * uTan.x * uRight + ndc.y * uTan.y * uUp);
  fragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (rd.y < 0.004) return;
  float base = uCloud0.x;
  float t0 = max((base - uCamPos.y) / rd.y, 0.0);
  float t1 = (uCloud0.y - uCamPos.y) / rd.y;
  if (t0 > uQ.w) return;
  t1 = min(t1, uQ.w);
  float L = t1 - t0; if (L <= 0.0) return;
  float Nf = uCloud1.w; int N = int(Nf);
  float s0 = L / (Nf + 0.02 * Nf * Nf);
  float jit = texture(uBlue, gl_FragCoord.xy / 64.0 + uFrame.yz).r;
  float t = t0 + s0 * jit;
  float mu = dot(rd, uLightDir);
  float T = 1.0; vec3 acc = vec3(0.0); float firstHit = -1.0;
  vec3 rj = hash33(vec3(gl_FragCoord.xy, uFrame.x)) - 0.5;
  float powderK = 0.5 * (1.0 - max(mu, 0.0));
  int lsteps = int(uQ.x);
  for (int i = 0; i < STEPS_MAX; i++) {
    if (i >= N || t > t1 || T < 0.03) break;
    float stp = s0 * (1.0 + 0.04 * float(i));
    vec3 p = uCamPos + rd * t;
    float hn; float d = cloudDensity(p, 1, hn);
    if (d < 0.004) { t += stp * 1.5; continue; }
    if (firstHit < 0.0) firstHit = t;
    float sigma = d * uCloud0.w;
    // light march (cone-jittered, growing steps) + one far sample
    float od = 0.0; float lt = 40.0; float ls = 40.0; float hh;
    for (int k = 0; k < 4; k++) {
      if (k >= lsteps) break;
      vec3 lp = p + uLightDir * lt + rj * (lt * 0.35);
      od += cloudDensity(lp, 0, hh) * ls * uCloud0.w;
      lt += ls * 1.0; ls *= 2.1;
    }
    od += cloudDensity(p + uLightDir * 1500.0, 0, hh) * 1100.0 * uCloud0.w;
    // grazing / sunken sun: the light ray crosses the whole deck, which left a black core inside a bright rim. Thin it so the body stays filled
    float lowSun = 1.0 - smoothstep(0.0, 0.3, uLightDir.y);
    od *= 1.0 - 0.75 * lowSun;
    // multiple scattering approximation: octaves with attenuated extinction/phase/energy
    float a = 1.0, b = 1.0, c = 1.0; float sunE = 0.0;
    for (int n = 0; n < 4; n++) { sunE += b * phaseDual(mu, c) * exp(-od * a); a *= 0.5; b *= 0.5; c *= 0.5; }
    sunE *= 0.56;
    float powder = 1.0 - exp(-d * 5.0);
    sunE *= mix(1.0, powder, powderK * (1.0 - lowSun)) * (1.0 - 0.35 * lowSun);
    vec3 amb = mix(uAmbBot, uAmbTop, smoothstep(0.0, 1.0, hn)) * mix(mix(0.45, 0.9, lowSun), 1.0, T) * (1.0 + 0.3 * lowSun);
    vec3 S = uSunRad * sunE + amb;
    // godcloud inner glow: cold cyan-white pulse in the dense core, no lightning
    if (uGodA[0].w + uGodA[1].w + uGodA[2].w > 0.001) {
      float gl = 0.0;
      for (int g = 0; g < 3; g++) if (uGodA[g].w > 0.001) {
        float gh2; float gm = godMass(p, uGodA[g], uGodB[g], gh2);
        gl += gm * uGodB[g].z * (0.65 + 0.35 * sin(uFrame.w * 0.9 + uGodB[g].y * 6.0 + p.y * 0.0021));
      }
      S += uGlowCol * gl * d;
    }
    float dT = exp(-sigma * stp);
    acc += T * (1.0 - dT) * S;
    T *= dT;
    t += stp;
  }
  if (firstHit < 0.0) { fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  // aerial perspective: distant clouds dissolve into the horizon haze (sky) rather than getting a colour of their own
  float atten = exp(-firstHit / uQ.z);
  float Tout = 1.0 - (1.0 - T) * atten;
  fragColor = vec4(acc * atten, Tout);
}`;

/** Temporal resolve: reproject history by view direction, variance-clip against the current 3x3 neighbourhood, blend. */
export const resolveFrag = `${HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uCur;
uniform sampler2D uHist;
uniform vec2 uTexel;
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd; uniform vec2 uTan;
uniform vec3 pRight; uniform vec3 pUp; uniform vec3 pFwd; uniform vec2 pTan;
uniform float uBlend;   // 0 = no history
void main(){
  vec4 c = texture(uCur, vUv);
  vec4 m1 = vec4(0.0), m2 = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec4 s = texture(uCur, vUv + vec2(float(i), float(j)) * uTexel);
    m1 += s; m2 += s * s;
  }
  m1 /= 9.0; m2 /= 9.0;
  vec4 sg = sqrt(max(m2 - m1 * m1, vec4(0.0)));
  vec4 mn = m1 - 1.2 * sg, mx = m1 + 1.2 * sg;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rd = normalize(uFwd + ndc.x * uTan.x * uRight + ndc.y * uTan.y * uUp);
  float fz = dot(rd, pFwd);
  vec2 puv = vec2(dot(rd, pRight) / (fz * pTan.x), dot(rd, pUp) / (fz * pTan.y)) * 0.5 + 0.5;
  float valid = (fz > 0.01 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) ? 1.0 : 0.0;
  vec4 h = clamp(texture(uHist, puv), mn, mx);
  fragColor = mix(c, h, uBlend * valid);
}`;

/** Composite vertex: full-screen triangle at the far plane (only sky pixels pass the depth test). */
export const compVert = `${HEADER}
in vec3 position;
out vec2 vUv;
void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/** Bilateral upsample of the low-res cloud buffer (edge weights from transmittance similarity). Premultiplied output. */
export const compFrag = `${HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uCloud;
uniform vec2 uSize;      // low-res size in texels
uniform float uOpacity;
uniform vec3 cRight; uniform vec3 cUp; uniform vec3 cFwd; uniform vec2 cTan;   // the camera now
uniform vec3 bRight; uniform vec3 bUp; uniform vec3 bFwd; uniform vec2 bTan;   // the camera the buffer was marched from (a little wider)
void main(){
  // the buffer is marched every other frame: find this pixel's view direction in it, so the clouds never lag the look
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rd = cFwd + ndc.x * cTan.x * cRight + ndc.y * cTan.y * cUp;
  vec2 buv = vec2(dot(rd, bRight), dot(rd, bUp)) / (max(dot(rd, bFwd), 0.01) * bTan) * 0.5 + 0.5;
  vec2 pos = buv * uSize - 0.5;
  vec2 fl = floor(pos); vec2 f = pos - fl;
  ivec2 mx = ivec2(uSize) - 1;
  ivec2 i0 = clamp(ivec2(fl), ivec2(0), mx), i1 = clamp(ivec2(fl) + 1, ivec2(0), mx);
  vec4 s00 = texelFetch(uCloud, ivec2(i0.x, i0.y), 0);
  vec4 s10 = texelFetch(uCloud, ivec2(i1.x, i0.y), 0);
  vec4 s01 = texelFetch(uCloud, ivec2(i0.x, i1.y), 0);
  vec4 s11 = texelFetch(uCloud, ivec2(i1.x, i1.y), 0);
  float tRef = mix(mix(s00.a, s10.a, f.x), mix(s01.a, s11.a, f.x), f.y);
  float w00 = (1.0 - f.x) * (1.0 - f.y) * exp(-10.0 * abs(s00.a - tRef)) + 1e-4;
  float w10 = f.x * (1.0 - f.y) * exp(-10.0 * abs(s10.a - tRef)) + 1e-4;
  float w01 = (1.0 - f.x) * f.y * exp(-10.0 * abs(s01.a - tRef)) + 1e-4;
  float w11 = f.x * f.y * exp(-10.0 * abs(s11.a - tRef)) + 1e-4;
  vec4 c = (s00 * w00 + s10 * w10 + s01 * w01 + s11 * w11) / (w00 + w10 + w01 + w11);
  // premultiplied: dst = src.rgb + dst * src.a
  fragColor = vec4(c.rgb * uOpacity, mix(1.0, c.a, uOpacity));
}`;

/** Low tier: instanced billboard sprites (cumulus + cirrus atlases), drawn at the far plane. */
export const spriteVert = `${HEADER}
in vec3 position;
in vec4 aData;      // x cloud-space x (m), y cloud-space z (m), z size (m), w atlas tile
in vec2 aMisc;      // x height (m), y flip
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 uCamPos;
uniform vec2 uOffset;   // wind offset (m)
uniform float uRange;   // half-size of the wrapped torus (m)
uniform float uAspectFix;
out vec2 vUv;
out vec4 vInfo;
out vec3 vWorldDir;
out vec2 vQuad;
void main(){
  vec2 pxz = mod(aData.xy + uOffset - uCamPos.xz + uRange, 2.0 * uRange) - uRange;
  vec3 rel = vec3(pxz.x, aMisc.x - uCamPos.y, pxz.y);
  float dist = length(rel);
  vec3 dir = rel / dist;
  vec3 vd = (viewMatrix * vec4(dir, 0.0)).xyz;
  float ang = aData.z / dist;                       // angular size
  vec2 corner = position.xy;
  vec3 vp = vd * 100.0 + vec3(corner * ang * 100.0 * vec2(1.0, 0.62), 0.0);
  vec4 p = projectionMatrix * vec4(vp, 1.0);
  gl_Position = p.xyww;
  float tile = aData.w; vec2 tuv = vec2(mod(tile, 4.0), floor(tile / 4.0));
  vec2 cuv = corner * 0.5 + 0.5; if (aMisc.y > 0.5) cuv.x = 1.0 - cuv.x;
  vQuad = corner * 0.5 + 0.5;
  vUv = (tuv + 0.5 + (cuv - 0.5) * 0.97) * 0.25;   // inset ~1.5 texels: bilinear never reaches the neighbouring tile
  vInfo = vec4(clamp(1.0 - dist / (2.0 * uRange), 0.0, 1.0), smoothstep(0.0, 0.1, dir.y), 0.0, 0.0);
  vWorldDir = dir;
}`;
export const spriteFrag = `${HEADER}
in vec2 vUv;
in vec4 vInfo;
in vec3 vWorldDir;
in vec2 vQuad;
out vec4 fragColor;
uniform sampler2D uAtlas;
uniform vec3 uLightDir;
uniform vec3 uSunRad;
uniform vec3 uAmbTop;
uniform vec3 uAmbBot;
uniform float uFade;
void main(){
  vec4 t = texture(uAtlas, vUv);
  vec2 qe = min(vQuad, 1.0 - vQuad);
  float a = t.a * vInfo.y * smoothstep(0.0, 0.5, vInfo.x + 0.15) * smoothstep(0.0, 0.12, min(qe.x, qe.y));   // quad border fade: never a visible rectangle
  if (a < 0.003) discard;
  float lum = clamp(dot(t.rgb, vec3(0.3333)) * 1.15, 0.0, 1.0);
  float mu = max(dot(vWorldDir, uLightDir), 0.0);
  vec3 lit = uSunRad * (0.75 + 1.4 * pow(mu, 6.0)) + uAmbTop;
  vec3 col = mix(uAmbBot, lit, lum);
  col += uSunRad * pow(mu, 12.0) * (1.0 - t.a) * 0.9;   // silver rim
  fragColor = vec4(col * a, a) ; // premultiplied
}`;

/**
 * Cloud shadow map (R = shadow opacity 0 clear .. 1 fully shadowed, in WORLD xz space, camera independent).
 * Mirrors weatherCov/regularThickness of the march shader and render/clouds.js (CPU mirror) exactly. Output RGBA8.
 */
export const shadowFrag = `${HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uWeather;
uniform vec4 uCloud0;     // x base, y topMax, z coverage, w extinction
uniform vec4 uCloud1;     // x weather tile (m), ...
uniform vec4 uWind;       // xy weather offset (m)
uniform vec4 uShadow;     // x sun horizontal shift per metre of height (east), y same (south), z map extent (m), w sun factor 0..1
${GOD}
void main(){
  vec2 g = (vUv - 0.5) * uShadow.z;
  float h = uCloud0.x + 700.0;
  vec2 c = g + uShadow.xy * h;
  vec4 w = texture(uWeather, (c + uWind.xy) / uCloud1.x);
  float cov = clamp(w.r + (uCloud0.z - 0.5) * 1.2, 0.0, 1.0);
  float typ = w.g, core = w.b;
  float ext = mix(900.0, 1900.0, typ) + 2500.0 * typ * smoothstep(0.15, 0.75, core) * smoothstep(0.35, 0.75, cov);
  float t01 = clamp((ext - 900.0) / 3500.0, 0.0, 1.0);
  float dens = cov * (0.55 + 0.45 * t01);
  float op = smoothstep(0.12, 0.70, dens);
  for (int i = 0; i < 3; i++) {
    if (uGodA[i].w > 0.001) {
      float gm = 0.0, gh;
      for (int k = 0; k < 3; k++) {
        float hh = 1900.0 + 1300.0 * float(k);
        gm = max(gm, godMass(vec3(g.x + uShadow.x * hh, hh, g.y + uShadow.y * hh), uGodA[i], uGodB[i], gh));
      }
      op = max(op, smoothstep(0.0, 0.5, gm) * 0.97);
    }
  }
  fragColor = vec4(op * uShadow.w, 0.0, 0.0, 1.0);
}`;
