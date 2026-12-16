import * as THREE from 'three';

/**
 * Cloth sway + upper-head/veil tracking + hem dissolve patch for MeshStandardMaterial (via onBeforeCompile).
 * Works with both procedural meshes (y in 0..height) and static single-mesh GLBs (arbitrary local bbox yMin..yMin+ySpan).
 *   mat.userData.cloth = { uTime, uSway, uDissolve, uYMin, uYSpan, uHemFrac, uAmp, uInvScale, uTatter, uHeadYaw, uHeadTilt, uHeadStart, uFaceSign }
 */
export function patchCloth(mat, {
  hem = 3.0,
  height = 3.2,
  yMin = 0,
  ySpan = height,
  hemFrac,
  sway = 0.09,
  invScale = 1,
  tattered = false,
  headStartFrac = 0.74,
  faceSign = 1,
} = {}) {
  const span = Math.max(0.01, ySpan);
  const hFrac = hemFrac ?? Math.min(1, Math.max(0.15, hem / span));
  const u = {
    uTime: { value: 0 },
    uSway: { value: 1 },
    uDissolve: { value: 0 },
    uYMin: { value: yMin },
    uYSpan: { value: span },
    uHemFrac: { value: hFrac },
    uAmp: { value: sway },
    uInvScale: { value: invScale },
    uTatter: { value: tattered ? 1.0 : 0.0 },
    uHeadYaw: { value: 0 },
    uHeadTilt: { value: 0 },
    uHeadStart: { value: headStartFrac },
    uFaceSign: { value: faceSign },
  };
  mat.userData.cloth = u;
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, renderer) => {
    if (prevCompile) prevCompile(sh, renderer);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime; uniform float uSway; uniform float uYMin; uniform float uYSpan; uniform float uHemFrac;
uniform float uAmp; uniform float uInvScale; uniform float uTatter; uniform float uHeadYaw; uniform float uHeadTilt; uniform float uHeadStart; uniform float uFaceSign;
varying vec3 vObjP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float yNorm = clamp((position.y - uYMin) / max(uYSpan, 0.001), 0.0, 1.0);
        float hk = clamp(1.0 - yNorm / max(uHemFrac, 0.01), 0.0, 1.0);
        hk = pow(hk, 1.8);
        float ph = (position.x * 2.3 + position.z * 1.9) * uInvScale;
        float swayX = sin(uTime * 1.7 + yNorm * 4.2 + ph);
        float swayZ = cos(uTime * 1.3 + yNorm * 3.6 + ph * 0.7);
        if (uTatter > 0.5) {
          float bannerK = clamp(1.0 - yNorm / 0.88, 0.0, 1.0);
          swayX += sin(uTime * 5.1 + ph * 2.3 + yNorm * 8.0) * 0.45 * bannerK;
          swayZ += cos(uTime * 4.3 - ph * 1.9 + yNorm * 7.0) * 0.45 * bannerK;
        }
        float ampLocal = uAmp * uInvScale * hk * uSway;
        transformed.x += swayX * ampLocal;
        transformed.z += swayZ * ampLocal;
        if (abs(uHeadYaw) + abs(uHeadTilt) > 0.0005) {
          float headK = smoothstep(uHeadStart, 0.94, yNorm);
          if (headK > 0.001) {
            float hy = uHeadYaw * headK;
            float ht = uHeadTilt * uFaceSign * headK;
            float pivotY = uYMin + uHeadStart * uYSpan;
            float py = transformed.y - pivotY;
            float ct = cos(ht), st = sin(ht);
            float pz = transformed.z * ct - py * st;
            transformed.y = pivotY + transformed.z * st + py * ct;
            transformed.z = pz;
            float cy = cos(hy), sy = sin(hy);
            float px = transformed.x * cy + transformed.z * sy;
            transformed.z = -transformed.x * sy + transformed.z * cy;
            transformed.x = px;
          }
        }
        vObjP = position;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDissolve; uniform float uYMin; uniform float uYSpan; varying vec3 vObjP;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uDissolve > 0.001) {
          float yN = clamp((vObjP.y - uYMin) / max(uYSpan, 0.001), 0.0, 1.0);
          float nh = fract(sin(dot(floor(vObjP * 22.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          if (nh + yN * 0.35 < uDissolve * 1.35) discard;
        }`);
  };
  const key = tattered ? 'noontide_cloth_v2_t' : 'noontide_cloth_v2_n';
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
  return mat;
}

/** Zero-allocation uniform update for patched cloth materials. */
export function setClothTime(mat, t, sway, headYaw, headTilt) {
  const u = mat?.userData?.cloth;
  if (!u) return;
  u.uTime.value = t;
  if (sway !== undefined) u.uSway.value = sway;
  if (headYaw !== undefined) u.uHeadYaw.value = headYaw;
  if (headTilt !== undefined) u.uHeadTilt.value = headTilt;
}

/** Glarekin: additive heat-shimmer & spiked corona shell. */
export function makeGlarekinShell() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: {
      uTime: { value: 0 },
      uVis: { value: 0 },
      uGoggle: { value: 0 },
      uSeed: { value: Math.random() * 10 },
      uFade: { value: 1 },
      uPulse: { value: 1 },
      uJitter: { value: 0 },
    },
    vertexShader: `
      uniform float uTime; uniform float uVis; uniform float uSeed; uniform float uPulse; uniform float uJitter;
      varying vec3 vN; varying vec3 vV; varying float vH;
      void main(){
        vec3 p = position;
        float w = sin(uTime * 9.0 + p.y * 14.0 + uSeed) * 0.035 + sin(uTime * 23.0 + p.x * 20.0) * 0.015;
        float spike = pow(abs(sin(p.x * 16.0 + uTime * 6.0) * cos(p.z * 16.0 - uTime * 5.0)), 3.0) * 0.08 * uPulse;
        float jit = sin(uTime * 57.0 + p.y * 40.0 + uSeed) * 0.025 * uJitter;
        p += normal * (w * (0.6 + (1.0 - uVis) * 1.8) + spike + jit);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vH = position.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uVis; uniform float uGoggle; uniform float uSeed; uniform float uFade; uniform float uPulse;
      varying vec3 vN; varying vec3 vV; varying float vH;
      float h11(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float tq = floor(uTime * 18.0 + uSeed * 3.0);
        float fl = mix(step(0.55, h11(tq)), 1.0, smoothstep(0.55, 0.95, uVis));
        float band = 0.55 + 0.45 * sin(vH * 26.0 - uTime * 7.0);
        vec3 glare = mix(vec3(1.0, 0.93, 0.7), vec3(0.6, 0.95, 1.0), fres) * (0.6 + 1.6 * fres) * band * (0.75 + 0.55 * uPulse);
        float haze = (0.05 + 0.08 * fres) * (0.5 + 0.5 * sin(uTime * 5.0 + vH * 30.0));
        float a = mix(haze, (0.35 + 0.9 * fres) * fl * clamp(0.75 + 0.35 * uPulse, 0.5, 1.6), uVis);
        a *= mix(1.0, 0.18, uGoggle);
        a *= uFade;
        gl_FragColor = vec4(glare * a, a);
      }`,
  });
}

/** Dark core (goggles silhouette / glare core). */
export function makeGlarekinCore() {
  return new THREE.MeshBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0, depthWrite: false, fog: true });
}
