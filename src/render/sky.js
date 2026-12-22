import * as THREE from 'three';
import { skyVert, skyFrag } from './shaders/sky.glsl.js';
import { genNoise2D } from './noise.js';

const D2R = Math.PI / 180;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** 11 fixed black-star directions (Carcosa tier >= 2), golden-angle spiral on the upper sky, world fixed. */
function blackStarDirs() {
  const out = []; let a = 0.7;
  for (let i = 0; i < 11; i++) {
    a += 2.399963; const el = (16 + (i * 53 % 61)) * D2R; // pseudo-random elevations 16..77 deg
    const r = (0.019 + 0.011 * ((i * 37 % 11) / 10));       // angular radius ~1.1..1.7 deg
    out.push(new THREE.Vector4(Math.cos(el) * Math.sin(a), Math.sin(el), -Math.cos(el) * Math.cos(a), r));
  }
  return out;
}

/**
 * Sky dome. Drawn at the far plane (depth 1) so only unoccluded pixels survive later depth tests. All colours are
 * pre-exposure HDR linear straight from render/atmosphere.js (post applies exposure + tonemap).
 *
 * createSky(ctx) -> { mesh, noiseTex, update(env), setQuality(preset), dispose() }
 * env = { dt, time, sunDir, moonDir, atmo, hour, W, camera, cirrus? }
 */
export function createSky(ctx) {
  const noiseTex = new THREE.DataTexture(genNoise2D(256), 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.minFilter = noiseTex.magFilter = THREE.LinearFilter; noiseTex.generateMipmaps = false; noiseTex.needsUpdate = true;
  const black = blackStarDirs();
  const u = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uSun2Dir: { value: new THREE.Vector3(0, 1, 0) },
    uZenith: { value: new THREE.Vector3() }, uHorizon: { value: new THREE.Vector3() }, uAnti: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector3() },
    uSunTint: { value: new THREE.Vector3(1, 1, 1) }, uDisc: { value: new THREE.Vector3() }, uMoonRad: { value: new THREE.Vector3() },
    uCarcCol: { value: new THREE.Vector3(1.0, 0.89, 0.55) },
    uP0: { value: new THREE.Vector4() }, uP1: { value: new THREE.Vector4() }, uP2: { value: new THREE.Vector4() }, uCza: { value: new THREE.Vector4() },
    uDogL: { value: new THREE.Vector3() }, uDogR: { value: new THREE.Vector3() },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6) }, uCirrusOff: { value: new THREE.Vector2() },
    uBlack: { value: black }, uNoise: { value: noiseTex }, uStarRot: { value: new THREE.Matrix3() },
  };
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: skyVert, fragmentShader: skyFrag, uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: true, defines: {} });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.frustumCulled = false; mesh.renderOrder = 2;   /* after the terrain: only the open sky is shaded */ mesh.scale.setScalar(1000); mesh.name = 'sky-dome';
  const axis = new THREE.Vector3(0, Math.sin(50 * D2R), -Math.cos(50 * D2R)), m4 = new THREE.Matrix4(), tmp = new THREE.Vector3();
  const state = { cirrus: 0.5, off: new THREE.Vector2(), lastPreset: '' };
  const out = { cirrus: 0.5, halo: 0, dogs: 0, cza: 0 }; // read by render.js / glare

  function update(env) {
    const { dt, time, sunDir, moonDir, atmo: a, hour, W, camera } = env;
    const sunY = sunDir.y, el = Math.asin(Math.max(-1, Math.min(1, sunY)));
    u.uSunDir.value.copy(sunDir); u.uMoonDir.value.copy(moonDir);
    u.uZenith.value.fromArray(a.zenith); u.uHorizon.value.fromArray(a.horizon); u.uAnti.value.fromArray(a.anti); u.uFog.value.fromArray(a.fogColor);
    const L = Math.max(0.05, lumOf(a.sunLight)); u.uSunTint.value.set(a.sunLight[0] / L, a.sunLight[1] / L, a.sunLight[2] / L);
    u.uDisc.value.fromArray(a.discRad); u.uMoonRad.value.fromArray(a.moonRad);
    // twin sun (Carcosa): 27 degrees to the side, pale
    tmp.set(0, 1, 0).cross(sunDir); if (tmp.lengthSq() < 1e-4) tmp.set(1, 0, 0); tmp.normalize();
    u.uSun2Dir.value.copy(sunDir).multiplyScalar(Math.cos(27 * D2R)).addScaledVector(tmp, Math.sin(27 * D2R)).normalize();
    // cirrus coverage drifts slowly; never thin at high Sunweight so the halo / sun-dogs of the bible are always available
    const tier = a.carc ? a.carc.t : 0;
    const cir = Math.min(1, Math.max(0.1, 0.30 + 0.1 * W + 0.2 * Math.sin(time * 0.0021 + env.day * 1.7) + 0.08 * tier));
    out.cirrus = cir;
    const sunUp = a.sunUp;
    const halo = (0.12 + 0.88 * sstep(0.2, 0.7, W)) * sstep(0.0, 0.1, sunY) * (0.55 + 0.45 * cir);
    // parhelia: same elevation as the sun, +-22 degrees on the sky
    const c22 = Math.cos(22.2 * D2R), ce2 = 1 - sunY * sunY, dAz = ce2 > 0.02 ? Math.acos(Math.max(-1, Math.min(1, (c22 - sunY * sunY) / ce2))) : 1.2;
    const cs = Math.cos(dAz), sn = Math.sin(dAz);
    u.uDogL.value.set(sunDir.x * cs - sunDir.z * sn, sunDir.y, sunDir.x * sn + sunDir.z * cs).normalize();
    u.uDogR.value.set(sunDir.x * cs + sunDir.z * sn, sunDir.y, -sunDir.x * sn + sunDir.z * cs).normalize();
    const dogs = Math.max(sstep(0.65, 0.8, W) * sstep(0.25, 0.4, cir), 0.35 * sstep(0.5, 0.25, el) * cir) * sunUp;
    // circumzenithal arc: 46 degrees above the sun, only exists for sun elevation < ~32 degrees
    const cza = sstep(0.56, 0.40, el) * sstep(0.03, 0.15, el) * sstep(0.2, 0.45, cir) * 0.85;
    u.uCza.value.set(Math.max(0.05, 44 * D2R - el), a.stars, 0, 0);
    out.halo = halo; out.dogs = dogs; out.cza = cza;
    const discR = 0.0047 * (2.2 + 3.8 * W) * (1 + 0.5 * a.sunsetAmt);
    u.uP0.value.set(a.sunsetAmt, a.night, 0.55 + 0.55 * W, discR);
    u.uP1.value.set(cir, halo, time % 4000, sunUp);
    u.uP2.value.set(dogs, a.carc ? a.carc.blackStars : 0, a.carc ? a.carc.twin : 0, cza);
    // wind drift of the cirrus deck
    u.uCirrusOff.value.addScaledVector(u.uWindDir.value, dt * 0.0035);
    u.uCirrusOff.value.x %= 64; u.uCirrusOff.value.y %= 64;
    // stars wheel around the celestial pole
    m4.makeRotationAxis(axis, hour / 24 * Math.PI * 2); u.uStarRot.value.setFromMatrix4(m4);
    mesh.position.copy(camera.position);
  }
  function setQuality(preset) {
    const low = preset === 'low';
    if (low !== !!mat.defines.LOW) { if (low) mat.defines.LOW = 1; else delete mat.defines.LOW; mat.needsUpdate = true; }
  }
  return { mesh, noiseTex, uniforms: u, info: out, update, setQuality, dispose() { mesh.geometry.dispose(); mat.dispose(); noiseTex.dispose(); } };
}
