/**
 * Showcase lighting add-ons:
 *  - cascade layout: 4 cascades on high/ultra (first one ends at ~27 m => ~1.5 cm texels = crisp character shadows), long soft far cascades (bigger texels, same PCF taps)
 *  - DepthAOEffect: depth-only screen-space ambient occlusion / contact shadow (alchemy-style, 14 taps, view-space normals rebuilt from depth), inserted right after the
 *    scene render so it darkens the HDR image before atmosphere/bloom. One fullscreen pass, no normal buffer, no extra scene render.
 *  - asset light strings (fill + rim) used by demo.js tuneMaterial
 *  - demo sky/cloud tuning: fair-weather cumulus (smaller scale, softer extinction, airy undersides, no giant blobby puffs or sprite blobs) + wispy high-altitude cirrus
 */
import * as THREE from 'three';
import { Effect, EffectAttribute, BlendFunction, EffectPass } from 'postprocessing';
import { U } from '../world/shaderlib.js';
import { mulberry32 } from '../render/noise.js';

/* ------------------------------------------------------------------ cascades */
const CASCADES = {
  low: { n: 2, size: 1024, dist: 120, every: [1, 3, 6, 9] },
  medium: { n: 3, size: 2048, dist: 220, every: [1, 2, 5, 8] },
  high: { n: 4, size: 2048, dist: 300, every: [1, 2, 4, 8] },
  ultra: { n: 4, size: 4096, dist: 420, every: [1, 1, 2, 4] },
};
function makeRT(size) {
  const dt = new THREE.DepthTexture(size, size); dt.type = THREE.UnsignedIntType; dt.format = THREE.DepthFormat;
  dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter; dt.generateMipmaps = false;
  return new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, stencilBuffer: false, depthTexture: dt, format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
}

/* ------------------------------------------------------------------ demo fair-weather cumulus + wispy cirrus tuning */
function makeFairWeatherMap(S = 256, seed = 19) {
  const mod = (a, n) => ((a % n) + n) % n;
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const mkLat = (sd, p) => { const r = mulberry32(sd), a = new Float32Array(p * p); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const vn = (l, p, x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = fade(x - xi), yf = fade(y - yi);
    const f = (i, j) => l[mod(j, p) * p + mod(i, p)];
    return lerp(lerp(f(xi, yi), f(xi + 1, yi), xf), lerp(f(xi, yi + 1), f(xi + 1, yi + 1), xf), yf);
  };
  const fbm = (lats, base, u, v) => {
    let amp = 1, sum = 0, norm = 0, f = base;
    for (let i = 0; i < lats.length; i++) { sum += amp * vn(lats[i], f, u * f, v * f); norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  };
  const covL = [0, 1, 2, 3].map((i) => mkLat(seed * 100 + i, 8 * 2 ** i));
  const typL = [0, 1, 2].map((i) => mkLat(seed * 200 + i, 8 * 2 ** i));
  const coreL = [0, 1, 2].map((i) => mkLat(seed * 300 + i, 12 * 2 ** i));
  const out = new Uint8Array(S * S * 4);
  let o = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const f = fbm(covL, 8, u, v);
    // Scattered fair-weather cumulus cells (peaks ~0.88..1.0 -> ~0.50..0.62 effective cov at LOOK.cover=0.18, clean blue sky between)
    const c = cl((f - 0.38) / 0.24);
    const t = cl(0.12 + 0.36 * fbm(typL, 8, u, v) * (0.4 + 0.6 * c));
    const core = cl((fbm(coreL, 12, u, v) - 0.22) / 0.5);
    out[o++] = (c * 255) | 0; out[o++] = (t * 255) | 0; out[o++] = (core * 255) | 0; out[o++] = (f * 255) | 0;
  }
  const tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

let _fairWeatherTex = null;
function applyCloudAndSkyParams(ctx) {
  const R = ctx?.modules?.byName?.get('render');
  const cu = R?.cloudUniforms;
  if (cu) {
    // High, flat-bottomed fair-weather cumulus with airy extinction and finer 3D breakup
    cu.uCloud0.value.x = 2500;
    cu.uCloud0.value.y = 3800;
    cu.uCloud0.value.w = 0.0044;
    cu.uCloud1.value.x = 30000;      // fewer, larger cloud masses
    cu.uCloud1.value.y = 1 / 10500;
    cu.uCloud1.value.z = 1 / 620;
    for (let i = 0; i < 3; i++) cu.uGodA.value[i].w = 0;
    // Soften shaded cloud undersides toward pale sky blue
    cu.uAmbBot.value.lerp(cu.uAmbTop.value, 0.38);
    if (!_fairWeatherTex) _fairWeatherTex = makeFairWeatherMap(256, 19);
    if (cu.uWeather.value !== _fairWeatherTex) cu.uWeather.value = _fairWeatherTex;
    const sh = cu.uShape.value;
    if (sh?.image?.data && !sh.userData._demoSoftened) {
      const d = sh.image.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255;
        d[i] = Math.min(255, Math.max(0, Math.round((0.10 + 0.78 * Math.pow(r, 1.05)) * 255)));
        for (let k = 1; k < 4; k++) d[i + k] = Math.min(255, Math.max(0, Math.round((0.15 + 0.75 * (d[i + k] / 255)) * 255)));
      }
      sh.needsUpdate = true; sh.userData._demoSoftened = true;
    }
  }
  const scene = ctx?.scene;
  if (scene) {
    const cloudsGrp = scene.getObjectByName('clouds');
    const sprites = cloudsGrp?.getObjectByName('cloud-sprites');
    if (sprites) sprites.visible = false; // never show blobby low-tier sprites in the showcase
    const skyMesh = scene.getObjectByName('sky-dome');
    const su = skyMesh?.material?.uniforms;
    if (su) {
      su.uP1.value.x = Math.max(su.uP1.value.x, 0.46); // wispy high-altitude cirrus streaks
      const nt = su.uNoise?.value;
      if (nt?.image?.data && !nt.userData._demoCirrus) {
        const d = nt.image.data;
        for (let i = 0; i < d.length; i++) {
          const v = (d[i] / 255 - 0.5) * 1.9 + 0.52;
          d[i] = v < 0 ? 0 : v > 1 ? 255 : Math.round(v * 255);
        }
        nt.needsUpdate = true; nt.userData._demoCirrus = true;
      }
    }
  }
}

function tuneDemoSky(ctx) {
  const R = ctx?.modules?.byName?.get('render');
  if (!R) return;
  if (!R._demoCloudTuned) {
    R._demoCloudTuned = true;
    const origUpdate = R.update;
    R.update = function (...args) {
      const res = origUpdate.apply(this, args);
      applyCloudAndSkyParams(ctx);
      return res;
    };
  }
  applyCloudAndSkyParams(ctx);
}

/** replace the world rig's cascade layout (the rig's own presets stop at 3 cascades on high); re-run after every quality change */
export function applyCascades(rig, renderer, preset) {
  const cfg = CASCADES[preset] || CASCADES.high; rig.preset = preset; rig.cfg = cfg;
  for (const rt of rig.rts) { rt.depthTexture.dispose(); rt.dispose(); }
  rig.rts = []; for (let i = 0; i < 4; i++) rig.rts.push(makeRT(i < cfg.n ? cfg.size : 4));
  const prev = renderer.getRenderTarget(); for (const rt of rig.rts) { renderer.setRenderTarget(rt); renderer.clear(true, true, false); } renderer.setRenderTarget(prev);
  U.uSM0.value = rig.rts[0].depthTexture; U.uSM1.value = rig.rts[1].depthTexture; U.uSM2.value = rig.rts[2].depthTexture; U.uSM3.value = rig.rts[3].depthTexture;
  U.uSInfo.value.y = 1 / cfg.size; for (const s of rig.state) s.last = -999;
  tuneDemoSky(rig.ctx);
}

/* ------------------------------------------------------------------ depth-only SSAO */
const AO_FRAG = /* glsl */`
uniform vec2 uTan; uniform float uRadius; uniform float uStrength; uniform float uMaxDist;
vec3 aoPos(vec2 uv){ float z = getViewZ(readDepth(uv)); return vec3((uv * 2.0 - 1.0) * uTan * -z, z); }
float aoNoise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float d0 = readDepth(uv);
  vec3 P = aoPos(uv);
  float dist = -P.z;
  if (d0 > 0.99999 || dist > uMaxDist) { outputColor = inputColor; return; }
  vec2 tx = texelSize;
  vec3 pl = aoPos(uv - vec2(tx.x, 0.0)), pr = aoPos(uv + vec2(tx.x, 0.0)), pd = aoPos(uv - vec2(0.0, tx.y)), pu = aoPos(uv + vec2(0.0, tx.y));
  vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl, dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
  vec3 N = normalize(cross(dx, dy)); if (N.z < 0.0) N = -N;
  float rWorld = uRadius * mix(0.8, 1.6, smoothstep(2.0, 30.0, dist));
  float rScreen = rWorld / (dist * uTan.y * 2.0);                       // radius in uv-height units
  float ang = aoNoise(gl_FragCoord.xy) * 6.2831853, occ = 0.0;
  for (int i = 0; i < 14; i++) {
    float fi = (float(i) + 0.5) / 14.0, r = sqrt(fi), a = ang + float(i) * 2.3999632;
    vec2 off = vec2(cos(a), sin(a) * (resolution.x / resolution.y)) * r * rScreen;
    vec2 suv = uv + vec2(off.x / (resolution.x / resolution.y), off.y);
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
    vec3 S = aoPos(suv), v = S - P; float vv = dot(v, v), vn = dot(v, N);
    float rng = smoothstep(rWorld * 2.2, rWorld * 0.6, length(v));          // ignore far-away depth discontinuities (halos)
    occ += max(0.0, vn - 0.025 * dist) / (vv + 0.02) * rng * rWorld * 0.8;
  }
  float ao = clamp(1.0 - uStrength * occ / 14.0 * 2.0, 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(uMaxDist * 0.6, uMaxDist, dist));
  outputColor = vec4(inputColor.rgb * ao, inputColor.a);
}`;
export class DepthAOEffect extends Effect {
  constructor(camera) {
    super('DepthAO', AO_FRAG, { blendFunction: BlendFunction.SET, attributes: EffectAttribute.DEPTH, uniforms: new Map([['uTan', new THREE.Uniform(new THREE.Vector2(1, 1))], ['uRadius', new THREE.Uniform(0.55)], ['uStrength', new THREE.Uniform(1.0)], ['uMaxDist', new THREE.Uniform(70)]]) });
    this.camera = camera;
  }
  update() { const th = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2); this.uniforms.get('uTan').value.set(th * this.camera.aspect, th); }
}
/** insert the AO pass after the scene render (index 1); returns {effect, pass, enable(on)} */
export function createAO(post, camera) {
  const effect = new DepthAOEffect(camera), pass = new EffectPass(camera, effect); let on = false;
  const sync = () => { const has = post.composer.passes.includes(pass); if (on && !has) post.composer.addPass(pass, 1); else if (!on && has) post.composer.removePass(pass); };
  return { effect, pass, set(v) { on = v; sync(); }, sync, get on() { return on; } };
}

/* ------------------------------------------------------------------ light on the assets (fCol / fEnd strings) */
/** warm ground bounce on undersides, cool sky fill from the side opposite the sun, sun-side silhouette rim */
export const ASSET_LIGHT = /* glsl */`
{
  vec3 aN = inverseTransformDirection(normal, viewMatrix);
  vec3 aV = normalize(cameraPosition - vWPos);
  float aNV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float aUp = uSInfo.w;                                                       // sun elevation weight 0..1
  // ground bounce: the sunlit ground throws warm light up into everything that faces down / sideways
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.60, 0.46, 0.28) * clamp(0.55 - 0.55 * aN.y, 0.0, 1.0) * 0.55 * aUp;
  // sky fill from the side away from the sun: lifts the shaded flank
  vec3 aFd = normalize(vec3(-uSunDirW.x, 0.35, -uSunDirW.z) + vec3(1e-4));
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.40, 0.55, 0.85) * clamp(dot(aN, aFd), 0.0, 1.0) * 0.30 * (0.35 + 0.65 * aUp);
  // rim: sun-side silhouette (back-lit edge), shadowed by the same sun visibility
  float aRim = pow(1.0 - aNV, 3.0) * clamp(dot(aN, uSunDirW) * 0.6 + 0.55, 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * aRim * 0.32 * sunVis;
}`;
