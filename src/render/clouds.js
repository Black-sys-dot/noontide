import * as THREE from 'three';
import { quadVert, marchFrag, resolveFrag, compVert, compFrag, spriteVert, spriteFrag, shadowFrag } from './shaders/clouds.glsl.js';
import { genShape3D, genDetail3D, genWeather, genBlueNoise, sampleWeather, mulberry32 } from './noise.js';
import { genCumulusAtlas } from './spriteatlas.js';

/** Shared cloud-layer constants (metres). Weather map tile = 24 km, tiled forever; world is only 2 km wide. */
export const CLOUD = { base: 1500, top: 6000, tile: 24000, shapeScale: 1 / 12500, detailScale: 1 / 780, ext: 0.0075, haze: 34000, maxDist: 42000, shadowExtent: 2048, shadowRes: 256 };
const WEATHER_SIZE = 256, D2R = Math.PI / 180;
// the march runs every other frame into a buffer MARGIN wider than the view; the composite reprojects it (rotation only: clouds are kilometres away)
const EVERY = 2, MARGIN = 1.05;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

/** Godcloud schedule for one day (deterministic). Each slot i has exactly one event per day, visible from afar as a hunched titan. */
export function godEvents(day, tier = 0) {
  const r = mulberry32(((day | 0) * 7919 + 13) >>> 0), out = [];
  for (let i = 0; i < 3; i++) {
    const start = 7.2 + i * 4.3 + r() * 2.0, dur = (2.3 + r() * 1.6) * (1 + 0.25 * tier), b = r() * Math.PI * 2, dist = 7800 + r() * 3200, rare = r() < 0.4;
    out.push({ start, end: rare ? Math.min(23.5, start + dur) : start, x: Math.sin(b) * dist, z: -Math.cos(b) * dist, R: 1100 + r() * 500, rot: r() * Math.PI * 2, seed: r() * 6.28 });
  }
  return out;
}
export const godGrow = (e, h) => sstep(e.start, e.start + 0.7, h) * (1 - sstep(e.end - 0.9, e.end, h));

/** CPU port of godMass() in clouds.glsl.js (identical ellipsoid union). p = [x,y,z]; returns 0..1. */
function ell(qx, qy, qz, cx, cy, cz, rx, ry, rz) { const a = (qx - cx) / rx, b = (qy - cy) / ry, c = (qz - cz) / rz; return 1 - (a * a + b * b + c * c); }
export function godMassCPU(px, py, pz, cx, cz, R, grow, rot, seed) {
  if (grow <= 0.001) return 0;
  const H = 4300 * grow, rx = px - cx, rz = pz - cz, cr = Math.cos(rot), sr = Math.sin(rot);
  const qx = rx * cr - rz * sr, qy = py - 1500, qz = rx * sr + rz * cr;
  if (Math.hypot(qx, qz) > R * 1.9) return 0;
  const s = seed;
  const torso = ell(qx, qy, qz, 0, 0.40 * H, 0, 0.52 * R, 0.44 * H, 0.44 * R);
  const shoulders = ell(qx, qy, qz, 0.02 * R, 0.70 * H, 0, 0.70 * R, 0.12 * H, 0.36 * R);
  const head = ell(qx, qy, qz, 0.10 * R, 0.90 * H, 0.04 * R, 0.22 * R, 0.10 * H, 0.20 * R);
  const armL = ell(qx, qy, qz, -0.74 * R, 0.52 * H + 0.04 * H * Math.sin(s), 0.10 * R, 0.19 * R, 0.26 * H, 0.17 * R);
  const armR = ell(qx, qy, qz, 0.66 * R, 0.80 * H + 0.03 * H * Math.cos(s * 1.7), -0.10 * R, 0.36 * R, 0.08 * H, 0.15 * R);
  const skirt = ell(qx, qy, qz, 0, 0.12 * H, 0, 0.80 * R, 0.15 * H, 0.72 * R);
  const anvil = ell(qx, qy, qz, 0.04 * R, 0.985 * H, 0, 0.90 * R, 0.03 * H, 0.80 * R);
  return clamp(Math.max(torso, shoulders, head, armL, armR, skirt, anvil) * 1.6, 0, 1);
}

const TIERS = { // preset -> cloud config (res/steps come from core QUALITY via settings)
  low: { mode: 'sprite', lsteps: 0, detail: 0, gods: 0 },
  medium: { mode: 'march', lsteps: 3, detail: 1, gods: 2 },
  high: { mode: 'march', lsteps: 4, detail: 1, gods: 3 },
  ultra: { mode: 'march', lsteps: 4, detail: 1, gods: 3 },
};

function fullscreenTriangle() {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g;
}
function dataTex3D(data, size) {
  const t = new THREE.Data3DTexture(data, size, size, size); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

/**
 * createClouds(ctx) -> {
 *   group,                                  // add to scene (composite mesh + low-tier sprites)
 *   update(dt, env), render(renderer, camera), setQuality(settings, preset), dispose(),
 *   cloudShadowAt(x,z) -> 0..1 shadow opacity, shadow {texture, matrix, uniforms}, resolved (transmittance RT texture), info
 * }
 * env = { time, day, hour, sunDir, moonDir, atmo, tier, W }
 */
export function createClouds(ctx, shadowUniforms = null) {
  const weatherData = genWeather(WEATHER_SIZE, 7);
  const weatherTex = new THREE.DataTexture(weatherData, WEATHER_SIZE, WEATHER_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  weatherTex.wrapS = weatherTex.wrapT = THREE.RepeatWrapping; weatherTex.minFilter = weatherTex.magFilter = THREE.LinearFilter; weatherTex.generateMipmaps = false; weatherTex.needsUpdate = true;
  let shapeTex = null, detailTex = null, blueTex = null, atlasTex = null;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---- shared uniform objects (march + shadow share the same value holders)
  const U = {
    uWeather: { value: weatherTex }, uShape: { value: null }, uDetail: { value: null }, uBlue: { value: null },
    uCamPos: { value: V(0, 0, 0) }, uRight: { value: V(1, 0, 0) }, uUp: { value: V(0, 1, 0) }, uFwd: { value: V(0, 0, -1) },
    uTan: { value: new THREE.Vector2(1, 1) }, uJitter: { value: new THREE.Vector2() }, uFrame: { value: new THREE.Vector4() },
    uLightDir: { value: V(0, 1, 0) }, uSunRad: { value: V(1, 1, 1) }, uAmbTop: { value: V(0.5, 0.6, 0.8) }, uAmbBot: { value: V(0.2, 0.3, 0.3) },
    uCloud0: { value: new THREE.Vector4(CLOUD.base, CLOUD.top, 0.5, CLOUD.ext) },
    uCloud1: { value: new THREE.Vector4(CLOUD.tile, CLOUD.shapeScale, CLOUD.detailScale, 32) },
    uWind: { value: new THREE.Vector4() }, uQ: { value: new THREE.Vector4(4, 1, CLOUD.haze, CLOUD.maxDist) },
    uGodA: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uGodB: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uGlowCol: { value: V(0.5, 1.1, 1.25) },
  };
  const raw = (vs, fs, uniforms, defines) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const marchMat = raw(quadVert, marchFrag, U, { STEPS_MAX: 32 });
  const resU = { uCur: { value: null }, uHist: { value: null }, uTexel: { value: new THREE.Vector2() }, uRight: U.uRight, uUp: U.uUp, uFwd: U.uFwd, uTan: U.uTan,
    pRight: { value: V(1, 0, 0) }, pUp: { value: V(0, 1, 0) }, pFwd: { value: V(0, 0, -1) }, pTan: { value: new THREE.Vector2(1, 1) }, uBlend: { value: 0 } };
  const resolveMat = raw(quadVert, resolveFrag, resU);
  const shadowU = { uWeather: U.uWeather, uCloud0: U.uCloud0, uCloud1: U.uCloud1, uWind: U.uWind, uGodA: U.uGodA, uGodB: U.uGodB, uShadow: { value: new THREE.Vector4(0, 0, CLOUD.shadowExtent, 0) } };
  const shadowMat = raw(quadVert, shadowFrag, shadowU);

  const tri = fullscreenTriangle(), qScene = new THREE.Scene(), qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const qMesh = new THREE.Mesh(tri, marchMat); qMesh.frustumCulled = false; qScene.add(qMesh);

  // ---- cloud shadow map (world xz, camera independent). Also valid on the low tier.
  const shadowRT = new THREE.WebGLRenderTarget(CLOUD.shadowRes, CLOUD.shadowRes, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
  shadowRT.texture.wrapS = shadowRT.texture.wrapT = THREE.ClampToEdgeWrapping;
  const shadow = {
    texture: shadowRT.texture, extent: CLOUD.shadowExtent,
    /** Matrix3: (worldX, worldZ, 1) -> shadow uv */
    matrix: new THREE.Matrix3().set(1 / CLOUD.shadowExtent, 0, 0.5, 0, 1 / CLOUD.shadowExtent, 0.5, 0, 0, 1),
    uniforms: null,
  };
  // x of params: max direct-light darkening. `shadowUniforms` (optional) is a pre-made holder (render.js creates it at module creation so
  // the world module can bind it before render.init has run); its .value fields are filled/redirected here.
  shadow.uniforms = shadowUniforms || { uCloudShadowMap: { value: null }, uCloudShadowMatrix: { value: null }, uCloudShadowParams: { value: new THREE.Vector4() } };
  shadow.uniforms.uCloudShadowMap.value = shadowRT.texture; shadow.uniforms.uCloudShadowMatrix.value = shadow.matrix; shadow.uniforms.uCloudShadowParams.value.set(0.9, 0, 0, 0);

  // ---- composite (far plane, premultiplied)
  const compU = { uCloud: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uOpacity: { value: 1 },
    cRight: { value: V(1, 0, 0) }, cUp: { value: V(0, 1, 0) }, cFwd: { value: V(0, 0, -1) }, cTan: { value: new THREE.Vector2(1, 1) },
    bRight: resU.pRight, bUp: resU.pUp, bFwd: resU.pFwd, bTan: resU.pTan };
  const compMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: compVert, fragmentShader: compFrag, uniforms: compU, depthTest: true, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const compMesh = new THREE.Mesh(tri, compMat); compMesh.frustumCulled = false; compMesh.renderOrder = -5; compMesh.name = 'cloud-composite';

  // ---- low tier sprites
  const spriteU = { uAtlas: { value: null }, uLightDir: U.uLightDir, uSunRad: U.uSunRad, uAmbTop: U.uAmbTop, uAmbBot: U.uAmbBot, uFade: { value: 1 }, uCamPos: U.uCamPos, uOffset: { value: new THREE.Vector2() }, uRange: { value: CLOUD.tile / 2 }, uAspectFix: { value: 1 } };
  const spriteMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: spriteVert, fragmentShader: spriteFrag, uniforms: spriteU, depthTest: true, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  let spriteMesh = null;
  function buildSprites() {
    const N = 46, r = mulberry32(4242), g = new THREE.InstancedBufferGeometry(), tmp = [0, 0, 0, 0];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new Float32Array(N * 4), m = new Float32Array(N * 2); let n = 0, guard = 0;
    while (n < N && guard++ < 4000) {
      const x = (r() - 0.5) * CLOUD.tile, z = (r() - 0.5) * CLOUD.tile; sampleWeather(weatherData, WEATHER_SIZE, x / CLOUD.tile, z / CLOUD.tile, tmp);
      if (tmp[0] < 0.34 && r() > 0.12) continue; // follow the high-tier coverage map at neutral weather
      a.set([x, z, (2600 + r() * 3200) * (0.8 + 0.7 * tmp[0]), Math.floor(r() * 16)], n * 4); m.set([1800 + tmp[1] * 900 + r() * 300, r() < 0.5 ? 1 : 0], n * 2); n++;
    }
    g.setAttribute('aData', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aMisc', new THREE.InstancedBufferAttribute(m, 2)); g.instanceCount = n;
    spriteMesh = new THREE.Mesh(g, spriteMat); spriteMesh.frustumCulled = false; spriteMesh.renderOrder = -5; spriteMesh.name = 'cloud-sprites';
    group.add(spriteMesh);
  }
  const group = new THREE.Group(); group.name = 'clouds'; group.add(compMesh);

  // ---- render targets
  const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
  let rtCur = null, hist = [null, null], hr = 0, rw = 0, rh = 0, cfg = TIERS.high, preset = 'high', settings = { cloudRes: 0.5, cloudSteps: 48 };
  let frame = 0, reset = 3, lastSizeKey = '', since = 0;
  const prev = { right: V(1, 0, 0), up: V(0, 1, 0), fwd: V(0, 0, -1), tan: new THREE.Vector2(1, 1) };
  function allocRTs(w, h) {
    rtCur?.dispose(); hist[0]?.dispose(); hist[1]?.dispose();
    rtCur = new THREE.WebGLRenderTarget(w, h, rtOpts); hist[0] = new THREE.WebGLRenderTarget(w, h, rtOpts); hist[1] = new THREE.WebGLRenderTarget(w, h, rtOpts);
    rw = w; rh = h; reset = 3; resU.uTexel.value.set(1 / w, 1 / h); compU.uSize.value.set(w, h);
  }
  function ensureVolume() {
    if (shapeTex) return;
    shapeTex = dataTex3D(genShape3D(64), 64); detailTex = dataTex3D(genDetail3D(32), 32);
    blueTex = new THREE.DataTexture(genBlueNoise(64), 64, 64, THREE.RedFormat, THREE.UnsignedByteType);
    blueTex.wrapS = blueTex.wrapT = THREE.RepeatWrapping; blueTex.minFilter = blueTex.magFilter = THREE.NearestFilter; blueTex.generateMipmaps = false; blueTex.needsUpdate = true;
    U.uShape.value = shapeTex; U.uDetail.value = detailTex; U.uBlue.value = blueTex;
  }

  // ---- weather state (CPU mirror of everything the shaders read)
  const W = { cover: 0.5, coverTarget: 0.5, override: null, windDir: 0.4, windSpeed: 8, off: new THREE.Vector2(), shape: new THREE.Vector2() };
  const sunShift = new THREE.Vector2(), sun3 = new THREE.Vector3(0, 1, 0);
  let sunFactor = 0, events = godEvents(1), eventDay = 1, eventTier = 0, godCount = 3;
  const godState = [0, 1, 2].map(() => ({ x: 0, z: 0, R: 1000, grow: 0, rot: 0, seed: 0 }));
  const wtmp = [0, 0, 0, 0];

  function setWeather(o) { if (o.coverage !== undefined) W.override = o.coverage; if (o.coverage === null) W.override = null; }

  function update(dt, env) {
    const { time, day, hour, sunDir, moonDir, atmo: a, tier = 0, W: sw = 0 } = env;
    // coverage drifts per day and slowly within the day; Carcosa adds a little
    W.coverTarget = W.override ?? clamp(0.47 + 0.11 * Math.sin(day * 2.17 + 1.3) + 0.05 * Math.sin(time * 0.0011) + 0.035 * tier, 0.28, 0.74);
    W.cover += (W.coverTarget - W.cover) * Math.min(1, dt * 0.25);
    W.windDir = 0.35 + 0.4 * Math.sin(day * 1.3); W.windSpeed = 2 + 9 * (1 - 0.55 * sw) + 1.5 * Math.sin(time * 0.013);
    const vx = Math.cos(W.windDir) * W.windSpeed, vz = Math.sin(W.windDir) * W.windSpeed;
    W.off.x = (W.off.x - vx * dt) % CLOUD.tile; W.off.y = (W.off.y - vz * dt) % CLOUD.tile;
    W.shape.set(((W.off.x * CLOUD.shapeScale) % 1 + 1) % 1, ((W.off.y * CLOUD.shapeScale) % 1 + 1) % 1);
    U.uWind.value.set(W.off.x, W.off.y, W.shape.x, W.shape.y);
    U.uCloud0.value.z = W.cover; U.uFrame.value.w = time % 3600;
    spriteU.uOffset.value.set(-W.off.x, -W.off.y);
    // light: sun by day, moon at night (cross-faded)
    U.uLightDir.value.copy(sunDir).lerp(moonDir, clamp(a.night * 1.3, 0, 1)).normalize();
    U.uSunRad.value.fromArray(a.cloudSun); U.uAmbTop.value.fromArray(a.cloudAmbTop); U.uAmbBot.value.fromArray(a.cloudAmbBot);
    U.uGlowCol.value.set(0.5, 1.1, 1.25).multiplyScalar(1.0 + 0.25 * tier);
    // godcloud events
    if (day !== eventDay || tier !== eventTier) { events = godEvents(day, tier); eventDay = day; eventTier = tier; }
    for (let i = 0; i < 3; i++) {
      const e = events[i], s = godState[i], g = i < godCount ? godGrow(e, hour) : 0;
      s.x = e.x; s.z = e.z; s.R = e.R; s.grow = g; s.rot = e.rot; s.seed = e.seed;
      U.uGodA.value[i].set(e.x, e.z, e.R, g); U.uGodB.value[i].set(e.rot, e.seed, g * (1.5 + 0.1 * tier), 0);
    }
    // sun shift for ground shadows
    sun3.copy(sunDir); const iy = 1 / Math.max(sunDir.y, 0.12);
    sunShift.set(clamp(sunDir.x * iy, -8, 8), clamp(sunDir.z * iy, -8, 8)); sunFactor = sstep(0.03, 0.14, sunDir.y);
    shadowU.uShadow.value.set(sunShift.x, sunShift.y, CLOUD.shadowExtent, sunFactor);
    shadow.uniforms.uCloudShadowParams.value.y = sunFactor;
  }

  /** CPU mirror of the shadow shader: 0 = clear sky above, 1 = fully shadowed. x,z world metres. */
  function cloudShadowAt(x, z) {
    if (sunFactor <= 0.001) return 0;
    const h = CLOUD.base + 700, cx = x + sunShift.x * h, cz = z + sunShift.y * h;
    sampleWeather(weatherData, WEATHER_SIZE, (cx + W.off.x) / CLOUD.tile, (cz + W.off.y) / CLOUD.tile, wtmp);
    const cov = clamp(wtmp[0] + (W.cover - 0.5) * 1.2, 0, 1), typ = wtmp[1], core = wtmp[2];
    const ext = 900 + 1000 * typ + 2500 * typ * sstep(0.15, 0.75, core) * sstep(0.35, 0.75, cov);
    let op = sstep(0.12, 0.70, cov * (0.55 + 0.45 * clamp((ext - 900) / 3500, 0, 1)));
    for (let i = 0; i < godCount; i++) {
      const s = godState[i]; if (s.grow <= 0.001 || op >= 0.97) continue;
      let gm = 0; for (let k = 0; k < 3; k++) { const hh = 1900 + 1300 * k; gm = Math.max(gm, godMassCPU(x + sunShift.x * hh, hh, z + sunShift.y * hh, s.x, s.z, s.R, s.grow, s.rot, s.seed)); }
      op = Math.max(op, sstep(0, 0.5, gm) * 0.97);
    }
    return op * sunFactor;
  }
  /** Cloud opacity along an arbitrary view ray from the camera (0..1), used for sun visibility: approximated by the shadow-map value at the camera. */
  function sunOcclusionAt(x, z) { return cloudShadowAt(x, z); }

  function pass(mat, target, renderer) { qMesh.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }
  let shadowTick = 0;
  function render(renderer, camera) {
    const ac = renderer.autoClear, prevRT = renderer.getRenderTarget(); renderer.autoClear = false;
    // shadow map every 3rd frame
    if ((shadowTick++ % 3) === 0) pass(shadowMat, shadowRT, renderer);
    if (cfg.mode === 'march' && rtCur) {
      const e = camera.matrixWorld.elements, vr = U.uRight.value, vu = U.uUp.value, vf = U.uFwd.value;
      const ty = Math.tan(camera.fov * 0.5 * D2R) / (camera.zoom || 1);
      compU.cRight.value.set(e[0], e[1], e[2]).normalize(); compU.cUp.value.set(e[4], e[5], e[6]).normalize(); compU.cFwd.value.set(-e[8], -e[9], -e[10]).normalize();
      compU.cTan.value.set(ty * camera.aspect, ty);
      // march again when it is due, or at once when the view has left the margin (fast turn, zoom) or the history was dropped
      const off = Math.acos(clamp(compU.cFwd.value.dot(prev.fwd), -1, 1)), zoomed = Math.abs(ty * MARGIN - prev.tan.y) > 0.012 * prev.tan.y;
      if (++since < EVERY && reset <= 0 && off < 0.02 && !zoomed) { renderer.setRenderTarget(prevRT); renderer.autoClear = ac; return; }
      since = 0;
      vr.copy(compU.cRight.value); vu.copy(compU.cUp.value); vf.copy(compU.cFwd.value);
      U.uCamPos.value.set(e[12], e[13], e[14]);
      U.uTan.value.set(ty * camera.aspect * MARGIN, ty * MARGIN);
      const fi = frame++;
      U.uJitter.value.set((halton((fi % 16) + 1, 2) - 0.5) * 2 / rw, (halton((fi % 16) + 1, 3) - 0.5) * 2 / rh);
      U.uFrame.value.set(fi % 65536, ((fi * 37) % 64) / 64, ((fi * 23 + 11) % 64) / 64, U.uFrame.value.w);
      pass(marchMat, rtCur, renderer);
      const ang = Math.acos(clamp(vf.dot(prev.fwd), -1, 1));
      resU.uBlend.value = reset > 0 ? 0 : 0.88 - 0.40 * sstep(0.004, 0.06, ang);
      if (reset > 0) reset--;
      const w = 1 - hr; resU.uCur.value = rtCur.texture; resU.uHist.value = hist[hr].texture;
      pass(resolveMat, hist[w], renderer);
      compU.uCloud.value = hist[w].texture; hr = w;
      prev.right.copy(vr); prev.up.copy(vu); prev.fwd.copy(vf); prev.tan.copy(U.uTan.value);
      resU.pRight.value.copy(prev.right); resU.pUp.value.copy(prev.up); resU.pFwd.value.copy(prev.fwd); resU.pTan.value.copy(prev.tan);
    } else if (cfg.mode === 'sprite') { U.uCamPos.value.set(camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]); }
    renderer.setRenderTarget(prevRT); renderer.autoClear = ac;
  }

  /** @param s core QUALITY entry; @param presetName low|medium|high|ultra */
  function setQuality(s, presetName) {
    preset = presetName || preset; settings = s; cfg = TIERS[preset] || TIERS.high; godCount = cfg.gods;
    const march = cfg.mode === 'march';
    compMesh.visible = march; if (spriteMesh) spriteMesh.visible = !march;
    if (march) {
      ensureVolume();
      const steps = Math.max(16, s.cloudSteps | 0);
      if (marchMat.defines.STEPS_MAX !== steps) { marchMat.defines.STEPS_MAX = steps; marchMat.needsUpdate = true; }
      U.uCloud1.value.w = steps; U.uQ.value.x = cfg.lsteps; U.uQ.value.y = cfg.detail; lastSizeKey = '';
    } else {
      if (!atlasTex) { atlasTex = new THREE.DataTexture(genCumulusAtlas(192), 768, 768, THREE.RGBAFormat, THREE.UnsignedByteType); atlasTex.minFilter = atlasTex.magFilter = THREE.LinearFilter; atlasTex.generateMipmaps = false; atlasTex.needsUpdate = true; spriteU.uAtlas.value = atlasTex; }
      if (!spriteMesh) buildSprites(); spriteMesh.visible = true;
    }
  }
  /** Call when the renderer drawing-buffer size may have changed (cheap if unchanged). */
  function resize(dw, dh) {
    if (cfg.mode !== 'march') return;
    const w = Math.max(64, Math.ceil(dw * settings.cloudRes * MARGIN)), h = Math.max(36, Math.ceil(dh * settings.cloudRes * MARGIN)), key = w + 'x' + h;
    if (key !== lastSizeKey) { lastSizeKey = key; allocRTs(w, h); }
  }
  function dispose() { [rtCur, hist[0], hist[1], shadowRT].forEach((r) => r?.dispose()); [weatherTex, shapeTex, detailTex, blueTex, atlasTex].forEach((t) => t?.dispose()); tri.dispose(); [marchMat, resolveMat, shadowMat, compMat, spriteMat].forEach((m) => m.dispose()); spriteMesh?.geometry.dispose(); }

  return {
    group, uniforms: U, update, render, resize, setQuality, dispose, setWeather, cloudShadowAt, sunOcclusionAt, shadow,
    /** resolved cloud buffer (rgb in-scatter, a transmittance) in screen space; null on the sprite tier */
    get transmittanceTexture() { return cfg.mode === 'march' ? hist[hr]?.texture ?? null : null; },
    get mode() { return cfg.mode; },
    info: { weather: W, godclouds: godState, get events() { return events; } },
  };
}
