import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, FXAAEffect, Effect, EffectAttribute, BlendFunction, LambdaPass } from 'postprocessing';
import { atmosFxFrag, gradeFrag, shaftFrag, shaftVert, captureFrag } from './shaders/post.glsl.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const U = (v) => new THREE.Uniform(v);

/** Atmospheric screen effects: shimmer, CA, dread blur, god rays, veiling glare, lens flare, exposure. HDR in, exposed HDR out. */
export class AtmosFxEffect extends Effect {
  constructor({ shimmer = true, ca = true, godrays = true, flare = 1 } = {}) {
    super('AtmosFx', atmosFxFrag, {
      blendFunction: BlendFunction.SET, attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      uniforms: new Map([['uSunUv', U(new THREE.Vector2(0.5, 0.5))], ['uSun', U(new THREE.Vector4())], ['uSunCol', U(new THREE.Vector3(1, 1, 1))], ['uA', U(new THREE.Vector4(0, 0, 0, 1))],
        ['uB', U(new THREE.Vector4(0, 0, 0, 24))], ['tShafts', U(null)], ['tCloud', U(null)]]),
    });
    this.setFeatures({ shimmer, ca, godrays, flare }, false);
  }
  setFeatures({ shimmer, ca, godrays, flare }, notify = true) {
    const d = this.defines; let ch = false;
    const set = (k, on, v = '1') => { if (on && d.get(k) !== v) { d.set(k, v); ch = true; } else if (!on && d.has(k)) { d.delete(k); ch = true; } };
    set('SHIMMER', shimmer); set('CA', ca); set('GODRAYS', godrays); set('FLARE', true, String(flare));
    if (ch && notify) this.setChanged();
  }
  get u() { return this.uniforms; }
}

/** Tonemap + colour grade + dread/goggle overlays. Exposed HDR in, display-linear out. */
export class GradeEffect extends Effect {
  constructor({ agx = false } = {}) {
    super('Grade', gradeFrag, { blendFunction: BlendFunction.SET, uniforms: new Map([['uG0', U(new THREE.Vector4())], ['uG1', U(new THREE.Vector4())], ['uG2', U(new THREE.Vector4())]]) });
    if (agx) this.defines.set('TONEMAP_AGX', '1');
  }
  setAgx(on) { if (on !== this.defines.has('TONEMAP_AGX')) { if (on) this.defines.set('TONEMAP_AGX', '1'); else this.defines.delete('TONEMAP_AGX'); this.setChanged(); } }
}

/** Effect variants compiled by check/glsl.check.mjs (node). */
export function __shaderCheck() {
  return { effectLists: [
    ['atmos-full', [new AtmosFxEffect({ shimmer: true, ca: true, godrays: true, flare: 1 })]],
    ['atmos-lite', [new AtmosFxEffect({ shimmer: false, ca: true, godrays: false, flare: 2 })]],
    ['grade-aces', [new GradeEffect()]], ['grade-agx', [new GradeEffect({ agx: true })]],
    ['bloom+grade', [new BloomEffect({ mipmapBlur: true }), new GradeEffect()]],
  ] };
}

/**
 * createPost(ctx) -> { render(dt, p), setQuality(settings, preset), resize(), dispose(), params }
 * HalfFloat EffectComposer: RenderPass -> [shaft buffer] -> AtmosFx -> Bloom+Grade -> SMAA|FXAA.
 * `p` (per frame, filled by render.js): see FRAME below. Cloud buffer texture is passed via p.cloudTex.
 */
export function createPost(ctx) {
  const { renderer, scene, camera } = ctx;
  const composer = new EffectComposer(renderer, { multisampling: 0, frameBufferType: THREE.HalfFloatType, depthBuffer: true });
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); white.needsUpdate = true;

  const atmos = new AtmosFxEffect(), bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.1, luminanceSmoothing: 0.4, intensity: 0.6, radius: 0.72, levels: 7 }), grade = new GradeEffect();
  atmos.u.get('tCloud').value = white;
  const renderPass = new RenderPass(scene, camera);
  const atmosPass = new EffectPass(camera, atmos);
  const bloomGradePass = new EffectPass(camera, bloom, grade);
  let aaPass = null, smaa = null, fxaa = null, aaKind = '';

  // ---- god-ray buffer (1/4 res)
  const shaftRT = new THREE.WebGLRenderTarget(8, 8, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
  const shaftU = { uDepth: { value: null }, uCloud: { value: white }, uSunUv: { value: new THREE.Vector2() }, uParam: { value: new THREE.Vector4(0.92, 0, 0, 0) } };
  const shaftMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: shaftVert, fragmentShader: shaftFrag, uniforms: shaftU, defines: { SHAFT_N: 24 }, depthTest: false, depthWrite: false });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const qMesh = new THREE.Mesh(tri, shaftMat); qMesh.frustumCulled = false; const qScene = new THREE.Scene(); qScene.add(qMesh); const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  atmos.u.get('tShafts').value = shaftRT.texture;
  let shaftOn = false, shaftWork = 0, frame = 0;
  const shaftPass = new LambdaPass(() => {
    if (!shaftOn || shaftWork < 0.002) return;
    const depth = composer.stableDepthTexture; if (!depth) return;
    shaftU.uDepth.value = depth; shaftU.uParam.value.y = frame & 1023;
    const prevRT = renderer.getRenderTarget(); renderer.setRenderTarget(shaftRT); renderer.render(qScene, qCam); renderer.setRenderTarget(prevRT);
  });

  // ---- tonemapForCapture (field-camera photos bypass the composer): same tonemap + core grade as the Grade effect
  const capU = { uTex: { value: null }, uG0: { value: new THREE.Vector4() }, uG2: { value: new THREE.Vector4() }, uExposure: { value: 1 }, uSrgb: { value: 1 } };
  const capMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: shaftVert, fragmentShader: captureFrag, uniforms: capU, defines: {}, depthTest: false, depthWrite: false });
  const capMesh = new THREE.Mesh(tri, capMat); capMesh.frustumCulled = false; const capScene = new THREE.Scene(); capScene.add(capMesh);
  let capRT = null, lastFrame = null;
  /**
   * @param src  WebGLRenderTarget holding an HDR (linear, un-exposed, un-tonemapped) scene render
   * @param dst  optional WebGLRenderTarget to write into (same size recommended). If omitted a cached RGBA8 target sized like `src` is returned (valid until the next call).
   * @param opts { exposure?: number (default = current frame exposure incl. goggles), srgb?: boolean (default true: sRGB-encoded 8-bit, ready for readPixels/canvas/PNG; false = display-linear) }
   */
  function tonemapForCapture(src, dst = null, opts = {}) {
    const f = lastFrame, atmo = f?.atmo;
    if (!dst) {
      if (!capRT || capRT.width !== src.width || capRT.height !== src.height) { capRT?.dispose(); capRT = new THREE.WebGLRenderTarget(src.width, src.height, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }); }
      dst = capRT;
    }
    const agx = grade.defines.has('TONEMAP_AGX');
    if (agx !== capMat.defines.TONEMAP_AGX > 0) { if (agx) capMat.defines.TONEMAP_AGX = 1; else delete capMat.defines.TONEMAP_AGX; capMat.needsUpdate = true; }
    capU.uTex.value = src.texture;
    capU.uExposure.value = opts.exposure ?? f?.exposure ?? (atmo ? atmo.exposure : 1);
    capU.uSrgb.value = opts.srgb === false ? 0 : 1;
    capU.uG0.value.set(f?.W ?? 0, f?.goggles ?? 0, f?.carcT ?? 0, f?.night ?? 0); capU.uG2.value.set(f?.twilight ?? 0, 0, 0, 0);
    const prevRT = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false;
    renderer.setRenderTarget(dst); renderer.render(capScene, qCam); renderer.setRenderTarget(prevRT); renderer.autoClear = ac;
    return dst;
  }

  const cfg = { preset: 'high', post: true, godrays: true, shimmer: true, flare: 1, bloomLevels: 7, aa: 'smaa', smaaPreset: SMAAPreset.MEDIUM, shaftN: 24 };
  let sizeKey = '', failed = false, t = 0, passKey = '';
  const v3 = new THREE.Vector3(), cf = new THREE.Vector3(), res = new THREE.Vector2();
  const params = { sunUv: new THREE.Vector2(), sunOnScreen: 0, glareView: 0, exposure: 1, shaftStrength: 0 };

  function applyPasses() {
    const wantAA = cfg.aa;
    if (wantAA === 'smaa' && !smaa) smaa = new SMAAEffect({ preset: cfg.smaaPreset });
    if (wantAA === 'fxaa' && !fxaa) fxaa = new FXAAEffect();
    if (smaa && wantAA === 'smaa') { try { smaa.applyPreset?.(cfg.smaaPreset); } catch (e) { /* older API */ } }
    const key = [wantAA, cfg.godrays].join('|');
    if (key === passKey) return; passKey = key;
    aaPass = new EffectPass(camera, wantAA === 'smaa' ? smaa : fxaa); aaPass.dithering = true;
    composer.removeAllPasses(); composer.autoRenderToScreen = true;
    composer.addPass(renderPass); if (cfg.godrays) composer.addPass(shaftPass);
    composer.addPass(atmosPass); composer.addPass(bloomGradePass); composer.addPass(aaPass);
  }
  applyPasses();

  function setQuality(s, preset) {
    cfg.preset = preset || cfg.preset;
    const low = cfg.preset === 'low';
    cfg.godrays = !!s.godrays && !low; cfg.shimmer = !low; cfg.flare = low ? 2 : 1; cfg.aa = low ? 'fxaa' : 'smaa';
    cfg.smaaPreset = cfg.preset === 'ultra' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM; cfg.bloomLevels = low ? 5 : 7; cfg.shaftN = cfg.preset === 'ultra' ? 40 : 24;
    atmos.setFeatures({ shimmer: cfg.shimmer, ca: true, godrays: cfg.godrays, flare: cfg.flare });
    bloom.mipmapBlurPass.levels = cfg.bloomLevels;
    if (shaftMat.defines.SHAFT_N !== cfg.shaftN) { shaftMat.defines.SHAFT_N = cfg.shaftN; shaftMat.needsUpdate = true; }
    applyPasses(); sizeKey = '';
  }

  function updateSizes() {
    renderer.getDrawingBufferSize(res); const key = res.x + 'x' + res.y;
    if (key === sizeKey) return; sizeKey = key;
    composer.setSize(undefined, undefined, false);
    shaftRT.setSize(Math.max(8, Math.ceil(res.x / 4)), Math.max(8, Math.ceil(res.y / 4)));
  }
  function resize() { sizeKey = ''; }

  /**
   * FRAME inputs (render.js fills `f` every frame):
   * { dt, time, sunDir:Vector3, atmo (atmosphere.js object), W, night, twilight, carcT, goggles 0..1, glareMul, dread 0..1, hurt 0..1,
   *   exposure (final multiplier incl. goggles), cloudTex (THREE.Texture|null) }
   */
  function render(dt, f) {
    t += dt; frame++; lastFrame = f;
    // ---- sun on screen
    cf.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const facing = cf.dot(f.sunDir);
    v3.copy(camera.position).addScaledVector(f.sunDir, 1000).project(camera);
    const m = Math.max(Math.abs(v3.x), Math.abs(v3.y));
    const onScreen = facing > 0.02 ? 1 - sstep(1.05, 1.6, m) : 0;
    params.sunUv.set(v3.x * 0.5 + 0.5, v3.y * 0.5 + 0.5); params.sunOnScreen = onScreen;
    const sunUp = f.atmo.sunUp * sstep(0.0, 0.06, f.sunDir.y);
    // looking within ~25-30 degrees of the sun: flare + veil
    const view = sstep(Math.cos(32 * Math.PI / 180), Math.cos(8 * Math.PI / 180), facing);
    params.glareView = view * sunUp;
    const W = f.W, gog = f.goggles;
    const flareK = view * sunUp * (0.35 + 0.65 * sstep(0.1, 0.7, W)) * (1 - 0.7 * gog) * f.glareMulFlare;
    const veil = (0.25 + 0.75 * sstep(0.2, 0.9, W)) * view * view * sunUp * f.glareMul * 1.6;
    const shimmer = W * W * 0.003 * (1 - 0.5 * gog) * f.glareMul * (f.windless ?? 1);
    const dread = f.dread, ca = 0.0004 + 0.0006 * W * W + 0.0035 * sstep(0.35, 1.0, dread);
    const breath = dread > 0.6 ? 0.5 + clamp((dread - 0.6) / 0.4, 0, 1) * 0.5 : 0;
    const sun = f.atmo.sunLight, L = Math.max(0.05, 0.2126 * sun[0] + 0.7152 * sun[1] + 0.0722 * sun[2]);
    const shaft = cfg.godrays ? sunUp * onScreen * (0.25 + 0.75 * sstep(0.1, 0.8, W)) * f.glareMul * (0.5 + 0.5 * view) : 0;
    params.shaftStrength = shaft; shaftWork = shaft; shaftOn = cfg.godrays;
    shaftU.uSunUv.value.copy(params.sunUv); shaftU.uCloud.value = f.cloudTex || white; atmos.u.get('tCloud').value = f.cloudTex || white;

    const u = atmos.u;
    u.get('uSunUv').value.copy(params.sunUv); u.get('uSun').value.set(onScreen, 0, f.glareMul, flareK);
    u.get('uSunCol').value.set(sun[0] / L, sun[1] / L, sun[2] / L);
    u.get('uA').value.set(shimmer, ca, breath, f.exposure); u.get('uB').value.set(t % 600, shaft * 0.55, veil * 0.22, 24);
    bloom.intensity = (0.4 + 0.75 * W) * (1 - 0.3 * gog) * (0.6 + 0.4 * f.glareMul) + 0.25 * f.atmo.twilight;
    const g = grade.uniforms;
    g.get('uG0').value.set(W, gog, f.carcT, f.night); g.get('uG1').value.set(dread, t % 600, gog, 0.012 * (1 - sstep(0.0, 0.5, W))); g.get('uG2').value.set(f.twilight, f.hurt, 0, 0);

    if (failed) { renderer.render(scene, camera); return; }
    try { updateSizes(); composer.render(dt); } catch (e) { failed = true; console.error('[render/post] composer failed, falling back to direct render', e); renderer.autoClear = true; }
  }

  const grade_ = grade;
  return {
    render, setQuality, resize, params, composer, bloom, atmos, grade: grade_, tonemapForCapture,
    setTonemap(kind) { grade.setAgx(kind === 'agx'); },
    dispose() { composer.dispose(); shaftRT.dispose(); shaftMat.dispose(); capMat.dispose(); capRT?.dispose(); tri.dispose(); white.dispose(); },
  };
}
