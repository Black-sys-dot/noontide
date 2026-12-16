import * as THREE from 'three';
import { sunDirection, sunweight, sunBand } from '../core/sun.js';
import { EV } from '../core/events.js';
import { createSky } from './sky.js';
import { createClouds } from './clouds.js';
import { createPost } from './post.js';
import { createAtmosphere } from './atmosphere.js';
import { hexToLin } from './tonemap.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, tgt, k, dt) => cur + (tgt - cur) * (1 - Math.exp(-k * dt));
const MOON_COL = hexToLin('#9FB4D6');

/**
 * render module: atmosphere + sky dome + volumetric clouds + lights/fog + post stack. Owns the sun/moon/hemisphere lights.
 *
 * Public API (see docs/TECH.md "Render module"):
 *   sunDir, moonDir (Vector3, read-only)  sun, moon, hemi (lights)  atmosphere (render/atmosphere.js state, pre-exposure HDR)
 *   setExposure(x)           user exposure multiplier (default 1) on top of the time-of-day exposure
 *   setCarcosa(0..3, immediate?)   Carcosa layer intensity (also driven by the yellow:tier event); smoothed
 *   cloudShadowAt(x,z)       SHADOW OPACITY 0 clear .. 1 fully shadowed (CPU mirror of the shadow map)
 *   cloudShadow              {texture, matrix, uniforms:{uCloudShadowMap,uCloudShadowMatrix,uCloudShadowParams}} for world shaders
 *   glareAt(dirOrNdcOrPos)   0..1 sun glare along a view direction (Vector3 dir or world position, [x,y]/Vector2 NDC, or null = view centre)
 *   glareIntensity(pos)      alias used by monsters/env.js          glare  smoothed glare at the screen centre
 *   tonemapForCapture(srcHdrRT, dstRT?, {exposure?, srgb?})  tonemap+grade an HDR render target for photos -> RGBA8 RT
 *   setWeather({coverage})   override cloud coverage (null = automatic)   setTonemap('aces'|'agx')
 *   draw(dt)                 called by the main loop after modules.update
 */
export default function create(ctx) {
  const { scene, camera, renderer, bus, state } = ctx;
  const sunDir = new THREE.Vector3(0, 1, 0), moonDir = new THREE.Vector3(0, -1, 0);
  const sun = new THREE.DirectionalLight(0xfff1d0, 4.0); sun.castShadow = false; // sun shadows come ONLY from world's cascaded rig (world/shadows.js); three's shadow map stays off
  const moon = new THREE.DirectionalLight(0x9fb4d6, 0); moon.castShadow = false;
  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0xe8d9a8, 0.9);
  const atmo = createAtmosphere();
  let sky, clouds, post, lastBand = 'calm', time = 0, userExposure = 1;
  const shadowUniforms = { uCloudShadowMap: { value: null }, uCloudShadowMatrix: { value: new THREE.Matrix3().set(1 / 2048, 0, 0.5, 0, 1 / 2048, 0.5, 0, 0, 1) }, uCloudShadowParams: { value: new THREE.Vector4(0.9, 0, 0, 0) } };
  const carc = { v: 0, target: 0 };
  let cloudOcc = 0, sunCloud = 0, glare = 0, preset = 'high';
  const frame = { dt: 0, time: 0, sunDir, atmo, W: 0, night: 0, twilight: 0, carcT: 0, goggles: 0, glareMul: 1, glareMulFlare: 1, dread: 0, hurt: 0, exposure: 1, cloudTex: null };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _sz = new THREE.Vector2();
  const playerFx = () => ctx.modules?.byName?.get('player')?.fx;

  /** Pre-compile scene + shadow shaders asynchronously and run one offscreen warm render to eliminate first-appearance hitches. */
  async function warmUp() {
    if (!renderer) return;
    camera.updateMatrixWorld();
    try {
      if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(scene, camera);
      else if (typeof renderer.compile === 'function') renderer.compile(scene, camera);
    } catch (e) { console.warn('[render] compileAsync scene', e); }
    const rig = ctx.modules?.byName?.get('world')?.visual?.shadows;
    if (rig?.scene && rig?.cams?.[0]) {
      try {
        if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(rig.scene, rig.cams[0]);
        else if (typeof renderer.compile === 'function') renderer.compile(rig.scene, rig.cams[0]);
      } catch (e) { console.warn('[render] compileAsync shadows', e); }
    }
    const comp = post?.composer, passes = comp?.passes || [];
    const savedAuto = comp?.autoRenderToScreen, savedFlags = passes.map((p) => p.renderToScreen);
    const prevRT = renderer.getRenderTarget?.() ?? null;
    const savedSunDir = _c.copy(sunDir);
    try {
      if (comp) {
        comp.autoRenderToScreen = false;
        for (const p of passes) p.renderToScreen = false;
      }
      if (atmo.sunUp > 0.01) {
        camera.getWorldDirection(_a);
        _b.copy(_a);
        if (_b.y < 0.15) { _b.y = 0.15; _b.normalize(); }
        frame.sunDir = _b;
      }
      api.draw(0);
    } catch (e) { console.warn('[render] warm render', e); }
    finally {
      frame.sunDir = sunDir;
      sunDir.copy(savedSunDir);
      if (comp) {
        comp.autoRenderToScreen = savedAuto;
        for (let i = 0; i < passes.length; i++) passes[i].renderToScreen = savedFlags[i];
      }
      renderer.setRenderTarget?.(prevRT);
      api.update(0);
    }
  }

  const api = {
    name: 'render', deps: [], sunDir, moonDir, sun, moon, hemi, atmosphere: atmo,
    get cloudShadow() { return clouds?.shadow; }, get cloudUniforms() { return clouds?.uniforms; }, get post() { return post; }, get cloudShadowUniforms() { return shadowUniforms; }, get glare() { return glare; }, get quality() { return preset; },
    async init() {
      ctx.sun = ctx.sun || sun;
      scene.add(sun, sun.target, moon, moon.target, hemi);
      sky = createSky(ctx); scene.add(sky.mesh);
      clouds = createClouds(ctx, shadowUniforms); scene.add(clouds.group);
      post = createPost(ctx);
      scene.fog = new THREE.FogExp2(0xe9e2cf, 0.0006);
      bus.on(EV.YELLOW_TIER, (p) => api.setCarcosa(p?.tier ?? 0));
      carc.v = carc.target = clamp(state.yellow?.tier | 0, 0, 3);
      this.onQuality(ctx.quality.settings);
      this.update(0, 0); // prime lights/fog/sky before the first frame
      await warmUp();
    },
    onQuality(s) {
      preset = ctx.quality.preset || preset;
      sky?.setQuality(preset); clouds?.setQuality(s, preset); post?.setQuality(s, preset);
    },
    update(dt) {
      time += dt;
      const h = state.time.hour; sunDirection(h, sunDir);
      const w = sunweight(h); state.sun.weight = w; const band = sunBand(w);
      if (band !== lastBand) { bus.emit(EV.SUNWEIGHT_BAND, { band, prev: lastBand }); lastBand = band; state.sun.band = band; }
      // moon: roughly opposite the sun, tilted
      moonDir.copy(sunDir).negate(); { const cs = Math.cos(0.28), sn = Math.sin(0.28), x = moonDir.x, z = moonDir.z; moonDir.x = x * cs - z * sn; moonDir.z = x * sn + z * cs; } moonDir.y = moonDir.y * 0.92 + 0.1; moonDir.normalize();
      carc.v = damp(carc.v, carc.target, 1.6, dt) ; if (Math.abs(carc.v - carc.target) < 0.002) carc.v = carc.target;
      atmo.update(sunDir.y, h, w, carc.v);
      const fx = playerFx(); const gog = fx?.goggles ?? 0, gMul = fx?.glareMul ?? 1;

      // ---- lights
      const p = camera.position;
      sun.position.set(Math.round(p.x * 2) / 2, Math.round(p.y * 2) / 2, Math.round(p.z * 2) / 2); sun.target.position.copy(sun.position); sun.position.addScaledVector(sunDir, 200);
      sun.color.setRGB(atmo.sunLight[0], atmo.sunLight[1], atmo.sunLight[2]);
      sunCloud = clouds.sunOcclusionAt(p.x, p.z);                                // cloud covering the sun right here
      cloudOcc = damp(cloudOcc, sunCloud, 2.5, dt);
      sun.intensity = atmo.sunI * (1 - 0.72 * cloudOcc);
      moon.position.copy(p).addScaledVector(moonDir, 200); moon.target.position.copy(p);
      moon.color.setRGB(MOON_COL[0], MOON_COL[1], MOON_COL[2]); moon.intensity = atmo.moonI;
      hemi.color.setRGB(atmo.hemiSky[0], atmo.hemiSky[1], atmo.hemiSky[2]); hemi.groundColor.setRGB(atmo.hemiGround[0], atmo.hemiGround[1], atmo.hemiGround[2]);
      hemi.intensity = atmo.hemiI * (1 - 0.18 * cloudOcc);
      scene.fog.color.setRGB(atmo.fogColor[0], atmo.fogColor[1], atmo.fogColor[2]); scene.fog.density = atmo.fogDensity;

      // ---- sky + clouds
      const day = state.time.day || 1;
      sky.update({ dt, time, sunDir, moonDir, atmo, hour: h, W: w, camera, day });
      clouds.update(dt, { time, day, hour: h, sunDir, moonDir, atmo, tier: carc.v, W: w });
      glare = damp(glare, api.glareAt(null), 6, dt);
      frame.W = w; frame.night = atmo.night; frame.twilight = atmo.twilight; frame.carcT = carc.v; frame.goggles = gog; frame.glareMul = gMul;
      frame.dread = clamp((state.player.dread || 0) / 100, 0, 1);
      frame.exposure = atmo.exposure * userExposure * (1 - 0.45 * gog);
    },
    draw(dt) {
      camera.updateMatrixWorld();
      renderer.getDrawingBufferSize(_sz); clouds.resize(_sz.x, _sz.y);
      clouds.render(renderer, camera);
      frame.dt = dt; frame.time = time; frame.cloudTex = clouds.transmittanceTexture;
      post.render(dt, frame);
    },
    setExposure(x) { userExposure = x; },
    setCarcosa(v, immediate = false) { carc.target = clamp(+v || 0, 0, 3); if (immediate) carc.v = carc.target; },
    setWeather(o) { clouds.setWeather(o || {}); },
    setTonemap(kind) { post.setTonemap(kind); },
    /** Field-camera photos: HDR WebGLRenderTarget (src) -> exposed + tonemapped + graded sRGB 8-bit RT (see TECH.md "tonemapForCapture"). */
    tonemapForCapture(src, dst = null, opts = {}) { return post.tonemapForCapture(src, dst, opts); },
    cloudShadowAt(x, z) { return clouds ? clouds.cloudShadowAt(x, z) : 0; },
    /** Sun glare 0..1 along a view direction. Accepts a unit direction Vector3, a world position Vector3 (|v| != 1), NDC as Vector2/[x,y]/{x,y}, or null for the view centre. */
    glareAt(arg) {
      camera.getWorldDirection(_a); const camPos = camera.position;
      const W = state.sun.weight; if (W < 0.12 || sunDir.y < 0.02) return 0;
      const fx = playerFx(); const gMul = fx?.glareMul ?? 1;
      const base = sstep(0.15, 0.6, W) * (1 - sunCloud) * gMul * sstep(0.02, 0.12, sunDir.y);
      const view = sstep(Math.cos(40 * D2R), Math.cos(12 * D2R), _a.dot(sunDir));
      if (base <= 0 || view <= 0) return 0;
      if (arg == null) return clamp(base * view, 0, 1);
      if (arg.isVector3) {
        if (Math.abs(arg.length() - 1) < 0.02) _b.copy(arg); else { _b.copy(arg).sub(camPos); const l = _b.length(); if (l < 0.1) return clamp(base * view, 0, 1); _b.multiplyScalar(1 / l); }
      } else {
        const x = arg.x ?? arg[0], y = arg.y ?? arg[1]; _b.set(x, y, 0.5).unproject(camera).sub(camPos).normalize();
      }
      if (_b.dot(_a) < 0.25) return 0;
      return clamp(base * view * sstep(Math.cos(45 * D2R), Math.cos(10 * D2R), _b.dot(sunDir)), 0, 1);
    },
    glareIntensity(pos) { return api.glareAt(pos ?? null); },
    dispose() { sky?.dispose(); clouds?.dispose(); post?.dispose(); },
  };
  return api;
}
