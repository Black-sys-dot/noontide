/**
 * NOONTIDE showcase ("diorama walk"). Served as /demo.html (separate vite page, does not touch the game).
 * Real pipeline only: render module (sky, volumetric clouds, post, tonemap, atmosphere) + world module (terrain with the real Modal textures,
 * cascaded sun shadows) + real GLBs from public/assets. NO placeholders: an asset that is missing is skipped, never substituted.
 * Look-dev: Poly Haven CC0 photoscans (public/assets/polyhaven, see CREDITS.md) for ground/rock/HDRI, soft hemisphere fill, rim light, albedo lift, contact blobs, crisp post.
 * Query: ?q=low|medium|high|ultra  ?t=10.5 (hour)  ?view=1..5  ?debug (fps/GPU)  ?mute (accepted, there is no audio)  ?shot (hide UI)
 */
import * as THREE from 'three';
import { bus } from '../core/bus.js';
import { EV } from '../core/events.js';
import { state } from '../core/state.js';
import * as config from '../core/config.js';
import { Quality } from '../core/quality.js';
import { ModuleManager } from '../core/registry.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { AssetLoader } from '../assets/loader.js';
import world from '../world/world.js';
import render from '../render/render.js';
import { patchStandard, U as SHADE_U } from '../world/shaderlib.js';
import { createGround, GROUND_GLSL, FIELD_GLSL } from './ground.js';
import { createCover, STONE_DAWN } from './grass.js';
import { applyCascades, createAO, ASSET_LIGHT } from './lighting.js';
import { buildLayout, makeRubble, makeScatter, MONO, START, CAMP, SKULL, KING } from './dressing.js';
import { createSurveyor } from '../player/surveyor.js';
import { CAM } from '../player/cameraRig.js';
import { loadWeaponModel } from '../combat/models.js';
import { createModels } from '../monsters/models.js';
import { initCreatures } from './creatures.js';
import { initFps } from '../fps/fps.js';
import { readSettings } from '../fps/save.js';
import { FLORA, loadFlora, createBirches } from './flora.js';
import createAudio from '../audio/audio.js';

const Q = new URLSearchParams(location.search);
const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
const LOOK = { cover: num('cover', 0.18), exposure: num('exp', 0.62), bloom: num('bloom', 0.55), hemi: num('hemi', 0.55), sun: num('sun', 2.5), pcf: num('pcf', 1.7), env: num('env', 0.36), tonemap: Q.get('tm') || 'aces' };
const DEBUG = Q.has('debug');
const SHOT = Q.has('shot'); let shotFrames = 0, shotArmed = false; const bench = Q.has('bench') ? [] : null, benchPx = new Uint8Array(4); // ?shot: after the scene + N warm frames, release scripts/shot.mjs' pending load event (see docs/INTEGRATION.md)
const $ = (id) => document.getElementById(id);
let loadStep = 0;
const setMsg = (t) => { const e = $('loadmsg'), b = $('loadbar'); if (e) e.textContent = t; if (b) b.style.width = Math.min(100, (++loadStep) * 19) + '%'; };
const TAU = Math.PI * 2;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const angDiff = (a, b) => ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const faceYaw = (x, z, tx, tz) => Math.atan2(tx - x, tz - z); // yaw that turns a +Z-front object toward (tx,tz)

/* ------------------------------------------------------------------ renderer + ctx (same settings as src/main.js) */
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9e2cf);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 3000);

// stage: the real chalk-ridge bench north of Monolith C (flat authored plateau + a ~70 m flat bench to its north), sculpted into compositions (dressing.js)
// ground = heightfield + sculpt (rises/hollows) + micro-relief; EVERY height in this file (props, Surveyor, camera clamp, grass roots) goes through it
const ground = createGround(), layout = buildLayout(); ground.setSculpt(layout.sculpt); ground.setPaths(layout.paths); ground.setClearings(layout.clearings);
const heightAt = ground.height;
state.settings.quality = ['low', 'medium', 'balanced', 'high', 'ultra'].includes(Q.get('q')) ? Q.get('q') : readSettings().quality;
state.time.hour = Q.has('t') ? +Q.get('t') : 10.5;
state.player.pos = [START.x, heightAt(START.x, START.z), START.z]; state.player.dread = 0;

const quality = new Quality(renderer); // fixed tier; gentle dynamic resolution (down to 0.8) when frames slip. Off in ?shot captures (sharp), on in ?perf
quality.enabled = (!Q.has('shot') || Q.has('perf')) && !Q.has('nodrs'); quality.min = 0.8;
const assets = new AssetLoader(renderer);
const ctx = { THREE, bus, EV, state, config, renderer, scene, camera, quality, assets, modules: null };
const mm = (ctx.modules = new ModuleManager(ctx));
mm.register(world); mm.register(render);
const audio = mm.register(createAudio); // procedural audio (src/audio): unlocks on the first click, silent with ?mute
bus.on(EV.QUALITY_CHANGE, ({ settings }) => mm.onQuality(settings));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); quality.apply(); });
window.noontide = ctx;

for (const k of [state.settings.quality, 'balanced', 'high', 'ultra']) config.QUALITY[k].cloudSteps = num('csteps', 128); // demo: dense march + blue-noise jitter = no visible step banding
setMsg('building terrain, sky and clouds...');
await mm.initAll();
bus.emit(EV.BOOT_DONE, {});
const W = mm.get('world'), R = mm.get('render');
{ const cu = R.cloudUniforms; if (cu) { cu.uCloud0.value.x = 2300; cu.uCloud0.value.y = 4300; } } // demo: no low cotton-wool blobs; only high, small, soft cumulus
R.setWeather({ coverage: LOOK.cover }); R.update(60); // (one long step: the cloud cover converges to the demo value immediately instead of fading in from the default)
 // fair-weather cumulus: scattered white cumulus on a deep blue sky (the real cloud/sky pipeline, lower coverage)

// ---- demo look: crisp post (no heat shimmer / chromatic aberration / grain), gentle bloom, AgX; soft hemisphere fill + sun trim
{
  const post = R.post, applyPost = () => post.atmos.setFeatures({ shimmer: false, ca: false, godrays: true, flare: 1 });
  applyPost(); bus.on(EV.QUALITY_CHANGE, applyPost);
  const bd = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(post.bloom), 'intensity');
  if (bd?.set) Object.defineProperty(post.bloom, 'intensity', { get() { return bd.get.call(this); }, set(v) { bd.set.call(this, v * LOOK.bloom); }, configurable: true });
  post.bloom.luminanceMaterial.threshold = 1.25;
  R.setTonemap(LOOK.tonemap); R.setExposure(LOOK.exposure);
  const au = R.atmosphere.update; // sky: deeper, more saturated blue overhead (noon only), clean pale horizon
  R.atmosphere.update = function (...a) { const o = au.apply(this, a), k = o.W * o.sunUp; o.zenith[0] *= 1 - 0.28 * k; o.zenith[1] *= 1 - 0.10 * k; o.zenith[2] *= 1 + 0.12 * k; return o; };
}
const ao = createAO(R.post, camera); // depth-only SSAO / contact shadow (lighting.js), high + ultra tiers
const aoSync = () => ao.set(!Q.has('noao') && (['balanced', 'high', 'ultra'].includes(quality.preset))); aoSync(); bus.on(EV.QUALITY_CHANGE, aoSync);
const SHADE_SKY = new THREE.Color(0.36, 0.42, 0.95), HAZE = new THREE.Color();
// mid-morning / late afternoon the low warm key on straw albedo turns everything mustard: pull the key toward cream (same luminance). 0 at 6:00, 12:00, 19:00.
const CREAM = new THREE.Color(1.0, 0.94, 0.92), WHITEN = new THREE.Color(), TMP_C = new THREE.Color();
const step01 = THREE.MathUtils.smoothstep;
const yellowFix = (h) => Math.max(step01(h, 6.2, 7.5) * (1 - step01(h, 10.5, 11.9)), step01(h, 12.4, 14) * (1 - step01(h, 17.6, 18.8)));
const neutralise = (c, k) => { const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; return c.lerp(WHITEN.copy(CREAM).multiplyScalar(l / 0.95), k); };
const demoLights = () => { // runs after render.update every frame: soft fill from the sky dome + a slightly gentler key, both on top of the PMREM
  // low sun (dawn / dusk, or the night edge): lift the cool fill and the exposure so shade stays readable; noon keeps the hard contrast
  const low = 1 - THREE.MathUtils.smoothstep(SHADE_U.uSunDirW.value.y, 0.12, 0.72);
  R.hemi.intensity *= LOOK.hemi * (1 + 2.6 * low); R.sun.intensity *= LOOK.sun;
  scene.environmentIntensity *= 1 + 0.9 * low; R.setExposure(LOOK.exposure * (1 + 0.42 * low));
  W.visual.uniforms.uShadowTint.value.set(0.07, 0.09, 0.24).multiplyScalar(1 + 1.6 * low);
  R.hemi.color.lerp(SHADE_SKY, 0.55 + 0.2 * low);
  const yk = yellowFix(state.time.hour);
  if (yk > 0) { neutralise(R.sun.color, 0.9 * yk); { const v = SHADE_U.uSunCol.value, c = neutralise(TMP_C.setRGB(v.x, v.y, v.z), 0.9 * yk); v.set(c.r, c.g, c.b); } neutralise(R.hemi.groundColor, 0.8 * yk); }
  scene.fog.color.lerp(HAZE.copy(SHADE_SKY).multiplyScalar(scene.fog.color.g * 1.1), 0.32);   // horizon haze leans blue, not cream-white                                  // blue-violet fill: shade reads cool against the straw-gold sun side
  W.visual.uniforms.uCloudShadowParams.value.x = Math.min(W.visual.uniforms.uCloudShadowParams.value.x, 0.5);
  W.visual.uniforms.uSInfo.value.y = LOOK.pcf / rig.cfg.size; // wider PCF radius = soft sun-shadow edges
};

// strip everything the world module would add that is not a real asset: its landmark set (we place our own), procedural vegetation/rocks, procedural skull cave, hill-figure
W.visual.landmarks && (W.visual.landmarks.group.visible = false);
const rig = W.visual.shadows; rig.root.clear();
applyCascades(rig, renderer, quality.preset); bus.on(EV.QUALITY_CHANGE, () => applyCascades(rig, renderer, quality.preset)); // 4 cascades on high: ~1.5 cm texels near the character
W.visual.vegetation.enabled = false; W.visual.vegetation.group.visible = false;
W._setCave(0, -1e5, 0, 1, 1, 1);
W.visual.terrain.texU?.uFig?.value.set(1e6, 1e6, 80, 0);

// demo-only look of the terrain shader (same shader, same quadtree): Poly Haven CC0 photoscans replace the Modal ground/chalk detail
//   soil = sand_01 (dusty bleached steppe), tufts = grass_ground (desaturated to straw), slopes = rock_boulder_dry (pale limestone). Stochastic tiling at two scales + slope-to-rock blend (t_reveal).
const PH = `${config.ASSET_BASE}polyhaven/`;
const texLoader = new THREE.TextureLoader(), aniso = renderer.capabilities.getMaxAnisotropy();
async function phTex(path, srgb) {
  const t = await texLoader.loadAsync(PH + path); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const POM_GLSL = /* glsl */`
float pomH(vec2 p, float lod){
  float g = clamp((textureLod(uPhGrassH, p * 0.62, lod).r - 0.18) / 0.38, 0.0, 1.0);
  float g2 = clamp((textureLod(uPhGrassH, vec2(p.x * 0.83 - p.y * 0.55, p.x * 0.55 + p.y * 0.83) * 0.29 + 0.5, lod + 1.0).r - 0.18) / 0.38, 0.0, 1.0);
  float s = textureLod(uPhSoilH, p * 0.27 + 0.13, max(lod - 1.0, 0.0)).r;
  return clamp(0.5 * g + 0.2 * g2 + 0.3 * s, 0.0, 1.0);
}`;
// relief (steep parallax) march in world space: 6..14 steps by view angle, 8.5 cm deep, only within ~17 m of the camera; refines with a linear intersection
const POM_BODY = /* glsl */`vec2 t_p = vWPos.xz;
float t_pd = pathDist(vWPos.xz);   // a loop over every trail segment: once per pixel, not three times
float t_hh = 0.5, t_cav = 1.0, t_ocx = 1.0;
{
  float dcam = length(vWPos - cameraPosition); float pk = 1.0 - smoothstep(7.0, 17.0, dcam);
  if (pk > 0.01) {
    vec3 Vw = normalize(cameraPosition - vWPos); float lod = max(log2(max(dcam, 0.4) * 1.4) - 0.2, 0.0);
    float vy = max(Vw.y, 0.17); vec2 dp = -Vw.xz / vy * 0.085 * pk; int nS = int(mix(6.0, 14.0, 1.0 - clamp(Vw.y, 0.0, 1.0))); float ls = 1.0 / float(nS);
    vec2 cp = t_p; float cd = 0.0, hv = pomH(cp, lod), pD = 0.0, pH = hv;
    for (int i = 0; i < 14; i++) { if (i >= nS || cd >= 1.0 - hv) break; pD = cd; pH = hv; cp += dp * ls; cd += ls; hv = pomH(cp, lod); }
    float a0 = (1.0 - pH) - pD, a1 = (1.0 - hv) - cd, tt = clamp(a0 / max(a0 - a1, 1e-4), 0.0, 1.0);
    t_p = cp - dp * ls * (1.0 - tt); t_hh = mix(pH, hv, tt);
    t_cav = mix(1.0, mix(0.5, 1.12, smoothstep(0.1, 0.75, t_hh)), pk);
  }
}`;
setMsg('loading photoscanned ground...');
const ph = {};
try {
  [ph.soil, ph.grass, ph.grassN, ph.rock, ph.grassH, ph.soilH] = await Promise.all([
    phTex('sand_01/sand_01_diff_2k.jpg', true),
    phTex('grass_ground/grass_ground_diff_2k.jpg', true), phTex('grass_ground/grass_ground_nor_gl_2k.jpg', false),
    phTex('rock_boulder_dry/rock_boulder_dry_diff_2k.jpg', true),
    phTex('grass_ground/grass_ground_disp_2k.jpg', false), phTex('sand_01/sand_01_disp_2k.jpg', false),
  ]);
} catch (e) { console.warn('[demo] polyhaven textures missing, terrain keeps the Modal textures', e); }
{
  const tu = W.visual.terrain.texU;
  // the world's own soil and chalk sets are the look of the ground (they used to win a load race); the photoscans only stand in when a set is missing
  const own = await W.visual.terrain.texReady;
  if (ph.soil && !own?.soil) { tu.uTexSoil.value = ph.soil; tu.uTexSoilN.value = await phTex('sand_01/sand_01_nor_gl_2k.jpg', false); tu.uTexMix.value.x = 1; }
  if (ph.rock && !own?.chalk) { tu.uTexChalk.value = ph.rock; tu.uTexChalkN.value = await phTex('rock_boulder_dry/rock_boulder_dry_nor_gl_2k.jpg', false); tu.uTexMix.value.y = 1; }
  const tm = W.visual.terrain.material, prev = tm.onBeforeCompile;
  tm.onBeforeCompile = (sh, rr) => {
    prev(sh, rr);
    if (!ph.soil) return;
    let f = sh.fragmentShader, miss = 0;
    const rep2 = (a, b) => { if (!f.includes(a)) { miss++; console.warn('[demo] terrain patch missed:', a.slice(0, 70)); return; } f = f.replace(a, b); };
    sh.uniforms.uPhGrass = { value: ph.grass }; sh.uniforms.uPhGrassN = { value: ph.grassN }; sh.uniforms.uPhGrassH = { value: ph.grassH }; sh.uniforms.uPhSoilH = { value: ph.soilH };
    Object.assign(sh.uniforms, ground.uniforms);
    rep2('uniform vec4 uTexMix;', 'uniform vec4 uTexMix; uniform sampler2D uPhGrass; uniform sampler2D uPhGrassN; uniform sampler2D uPhGrassH; uniform sampler2D uPhSoilH; varying vec2 vGrad;\n' + GROUND_GLSL + FIELD_GLSL + POM_GLSL);
    { // vertex: micro-relief + sculpt (rises / hollows) displace the tile vertices; the analytic gradient is interpolated for lighting
      let v = sh.vertexShader;
      v = v.replace('attribute vec4 aBiome;', GROUND_GLSL + 'varying vec2 vGrad;\nattribute vec4 aBiome;');
      v = v.replace('vBiome = aBiome; vNrmW = normal;', 'vBiome = aBiome; { vec3 gwp = (modelMatrix * vec4(position, 1.0)).xyz; transformed.y += groundOffset(gwp.xz); vGrad = groundGrad(gwp.xz); vNrmW = normalize(normal + vec3(-vGrad.x, 0.0, -vGrad.y)); }');
      sh.vertexShader = v;
    }
    // sharper textures at grazing angles: sample the stochastic taps with a -0.7 mip bias (anisotropic filtering stays at max)
    rep2('vec2 dx = dFdx(uv), dy = dFdy(uv);', 'vec2 dx = dFdx(uv) * 0.6, dy = dFdy(uv) * 0.6;');
    // parallax occlusion: every texture lookup of the ground colour uses the relief-shifted position (t_p); cavity darkening from the height
    rep2('vec2 t_p = vWPos.xz;', POM_BODY);
    rep2('diffuseColor.rgb = t_alb;', `{
  vec2 t_oc = objectContact(vWPos.xz);
  float t_dv = length(vWPos - cameraPosition);
  // straw litter under the grass drifts (same density field the blades use), so the cover never sits on a grey carpet
  float t_dr = smoothstep(0.2, 0.95, fieldAt(t_p).g) * (1.0 - smoothstep(80.0, 118.0, t_dv));
  t_alb = mix(t_alb, vec3(0.23, 0.135, 0.032) * (0.6 + 0.8 * vn(t_p * 3.1)), t_dr * 0.72);
  // far hills: broad dark scrub blotches for readable shapes, and a calmer (less acid) tone toward the horizon
  float t_scr = 0.0; if (t_dv > 70.0) t_scr = smoothstep(0.56, 0.7, fbm2(t_p * 0.028 + 3.0) * 0.7 + fbm2(t_p * 0.13) * 0.3) * smoothstep(70.0, 170.0, t_dv);
  t_alb = mix(t_alb, vec3(0.085, 0.09, 0.045), t_scr * 0.65);
  t_alb = mix(t_alb, mix(vec3(dot(t_alb, vec3(0.3, 0.6, 0.1))), t_alb, 0.72), smoothstep(160.0, 700.0, t_dv));
  float t_near = 1.0 - smoothstep(5.0, 16.0, t_dv);
  if (t_near > 0.01) { // crisp soil close up: crossed straw fibres, grit and pale crumbs (cm scale)
    vec2 fa = vec2(t_p.x * 0.8 + t_p.y * 0.6, t_p.y * 0.8 - t_p.x * 0.6), fb = vec2(t_p.x * 0.25 - t_p.y * 0.97, t_p.x * 0.97 + t_p.y * 0.25);
    float f1 = smoothstep(0.68, 0.84, vn(fa * vec2(9.0, 75.0) + vn(t_p * 3.0) * 2.0)), f2 = smoothstep(0.7, 0.86, vn(fb * vec2(11.0, 68.0) + vn(t_p * 4.0) * 2.0));
    float gr = vn(t_p * 38.0), cr = smoothstep(0.76, 0.86, vn(t_p * 21.0 + 7.0));
    float soilK = 1.0 - smoothstep(uPathCfg.y * 0.5, uPathCfg.y * 1.3, t_pd);
    t_alb *= mix(1.0, 0.76 + 0.48 * gr, t_near);
    t_alb = mix(t_alb, vec3(0.46, 0.30, 0.085), max(f1, f2) * 0.45 * t_near * (1.0 - soilK));
    t_alb = mix(t_alb, vec3(0.42, 0.34, 0.18), cr * 0.4 * t_near);
  }
  ${FLORA ? `{ // wheat drifts continue past the last card ring
    float wf = vn(t_p * 0.055) * 0.62 + vn(t_p * 0.17 + 7.0) * 0.28 + vn(t_p * 0.61 + 3.0) * 0.1;
    float wp = smoothstep(0.43, 0.57, wf) * (1.0 - smoothstep(0.16, 0.3, t_slope)), wk = wp * smoothstep(80.0, 112.0, t_dv);
    t_alb = mix(t_alb, vec3(0.19, 0.145, 0.05) * (0.8 + 0.4 * vn(t_p * 5.0)), wp * (1.0 - wk) * 0.55 * smoothstep(2.0, 5.0, t_pd));   // litter and stem shade inside a patch
    t_alb = mix(t_alb, vec3(0.33, 0.25, 0.09) * (0.7 + 0.6 * swell(t_p)), wk * 0.7);
  }` : ''}
  // the far plain sinks into a warm-to-violet haze instead of bleaching to white
  t_alb = mix(t_alb, vec3(0.17, 0.135, 0.10), smoothstep(300.0, 900.0, t_dv) * 0.85);
  t_alb *= t_cav;
  t_ocx = t_oc.x;
}
diffuseColor.rgb = t_alb;`);
    rep2('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= t_ocx * mix(1.0, t_cav, 0.7); reflectedLight.directDiffuse *= mix(1.0, t_ocx, 0.5) * mix(1.0, t_cav, 0.35);\n#include <aomap_fragment>');
    rep2('vec3 nd = vec3(0.0);', `vec3 nd = vec3(0.0); nd.xz -= vGrad;
  { // crisp close-up detail: a second, much finer soil + grass normal (cm scale) that fades out by ~40 m
    vec3 dN = texture(uTexSoilN, t_p * 1.9).xyz * 2.0 - 1.0; vec3 dG = texture(uPhGrassN, t_p * 2.3 + 0.37).xyz * 2.0 - 1.0;
    float dF = (1.0 - smoothstep(8.0, 42.0, t_dist)) * (1.0 - t_reveal);
    nd.xz -= (dN.xy * 0.55 + dG.xy * 0.75) * dF;
  }`);
    // steppe: photographic dust + straw tufts at two scales (meso 3.7 m, macro 24 m) on top of the procedural macro tone
    rep2('t_steppe *= detailMul(tx, texAvg(uTexSoil), 0.95) * detailMul(txB, texAvg(uTexSoil), 0.45);', `{
  vec3 sA = stoch(uTexSoil, t_p * 0.27).rgb;
  vec3 g0 = stoch(uPhGrass, t_p * 0.62).rgb; float gl = dot(g0, vec3(0.299, 0.587, 0.114));
  vec3 straw = vec3(1.0, 0.80, 0.44) * gl * 3.4;
  float tuft = smoothstep(0.32, 0.72, t_m3 * 0.55 + t_f1 * 0.45);
  vec3 phC = mix(sA * 0.92, straw * 0.85, 0.5 * tuft); phC = mix(vec3(dot(phC, vec3(0.333))), phC, 0.86);
  phC *= detailMul(txB, texAvg(uTexSoil), 0.55);
  t_steppe = phC * mix(vec3(0.94, 0.92, 0.86), vec3(1.10, 1.05, 0.95), t_m1);
  // dry straw / olive-beige, not yellow: desaturate + warm-olive tone, then macro variation (dark patches, olive patches, bare-soil paths)
  t_steppe = mix(vec3(dot(t_steppe, vec3(0.333))), t_steppe, 0.86) * vec3(1.02, 0.85, 0.54);   // straw gold
  float mv = fbm2(t_p * 0.0065 + 31.0), mv2 = fbm2(t_p * 0.0021 + 5.0);
  t_steppe *= mix(0.72, 1.12, smoothstep(0.32, 0.66, mv));
  t_steppe = mix(t_steppe, t_steppe * vec3(0.82, 0.88, 0.66), smoothstep(0.52, 0.74, mv2) * 0.7);
  // trodden trails (the authored polylines of dressing.js): bare, paler, slightly compacted soil with a wobbling edge; the grass cover is cleared by the same mask
  float pw = uPathCfg.y, pd = pathDist(vWPos.xz);
  float pth = 1.0 - smoothstep(pw * 0.5 + (vn(t_p * 2.7) - 0.5) * 0.55 * pw, pw * 1.3, pd);
  vec3 pcol = vec3(dot(sA, vec3(0.333))) * vec3(1.42, 1.24, 0.9) * (0.82 + 0.3 * t_f2) * mix(1.0, 0.8, smoothstep(0.0, pw * 0.7, pw - pd));
  t_steppe = mix(t_steppe, pcol, pth * 0.94);
  { vec3 dA = texture(uTexSoil, t_p * 1.7 + 0.2).rgb, dB = texture(uPhGrass, t_p * 2.9 + 0.6).rgb; float dm = (1.0 - smoothstep(6.0, 34.0, length(vWPos - cameraPosition)));
    t_steppe = mix(vec3(dot(t_steppe, vec3(0.333))), t_steppe, 1.0 - 0.22 * dm);
    t_steppe *= mix(vec3(1.0), clamp(dA / texAvg(uTexSoil), vec3(0.55), vec3(1.5)), 0.55 * dm) * mix(1.0, clamp(dot(dB, vec3(0.333)) * 4.2, 0.55, 1.5), 0.35 * dm * (1.0 - pth)); }
}`);
    rep2('t_soilN = stoch(uTexSoilN, t_p * 0.21).xyz * 2.0 - 1.0;', 't_soilN = (stoch(uTexSoilN, t_p * 0.27).xyz * 2.0 - 1.0) * 0.8 + (stoch(uPhGrassN, t_p * 0.62).xyz * 2.0 - 1.0) * 0.5;');
    rep2('vec3 t_turf = mix(SRGB(142.,134.,68.), SRGB(200.,176.,96.), t_m1) * (0.92 + 0.16 * t_f1);', 'vec3 t_turf = t_steppe * vec3(0.97, 0.95, 0.90);');
    // chalk: no painted strata stripes / dark bands / blue cast; photographic limestone, desaturated and lifted so it reads pale and chalky
    // chalk only ever shows on far, steep ridge ground (t_reveal below): elsewhere its noise and six texture reads are skipped
    rep2('float t_cx = fbm2(', 'bool t_ck = t_ridge > 0.04 && t_slope > 0.05 && t_dist > 60.0;\nfloat t_cx = 0.0, t_cy = 0.0, t_cz = 0.0; if (t_ck) t_cx = fbm2(');
    rep2('if (uTexMix.y > 0.0) {', 'if (uTexMix.y > 0.0 && t_ck) {');
    rep2('t_chalk *= 0.93 + 0.07 * sin(vWPos.y * 2.3 + t_cn * 5.0);', '');
    rep2('t_chalk = mix(t_chalk, SRGB(92.,90.,84.), smoothstep(0.9, 0.97, sin(vWPos.y * 1.15 + t_cx * 3.0)) * 0.5);', '');
    rep2('t_chalk *= mix(vec3(0.8, 0.9, 0.93), vec3(1.0), smoothstep(0.2, 0.6, t_cn));', '');
    rep2('t_chalk *= detailMul(tx, texAvg(uTexChalk), 0.9) * detailMul(txB, texAvg(uTexChalk), 0.4);', `{
  vec3 rc = mix(vec3(dot(tx, vec3(0.333))), tx, 0.45);
  t_chalk = mix(vec3(dot(t_chalk, vec3(0.333))) * vec3(0.82, 0.76, 0.62), rc * vec3(1.12, 1.04, 0.86), 0.75) * detailMul(txB, texAvg(uTexChalk), 0.3);
}`);
    // hills = grassy steppe; chalk/rock only on steep faces (no ridge-wide white, no strata stripes)
    rep2('float t_reveal = smoothstep(0.11, 0.2, t_slope + (t_m2 - 0.5) * 0.07);', 'float t_strata = 0.0, t_reveal = 0.0; if (t_slope > 0.05 && t_dist > 60.0) { t_strata = smoothstep(0.3, 0.8, sin(vWPos.y * 0.5 + fbm2(t_p * 0.022) * 17.0 + fbm2(t_p * 0.11) * 3.0) * 0.5 + 0.5 + (fbm2(t_p * 0.16) - 0.5) * 1.3); t_reveal = smoothstep(0.14, 0.27, t_slope + (fbm2(t_p * 0.035) - 0.5) * 0.18) * smoothstep(0.45, 0.85, t_strata) * smoothstep(0.38, 0.62, fbm2(t_p * 0.012 + 19.0)) * smoothstep(60.0, 110.0, length(vWPos - cameraPosition)); } // broken chalk ledges on the steep flanks');
    rep2('t_reveal = max(t_reveal, smoothstep(0.6, 0.7, fbm2(t_p * 0.045 + 8.0)) * 0.5 * smoothstep(0.1, 0.5, t_ridge));', '');
    rep2('vec3 t_ridgeC = mix(t_turf, t_chalk, t_reveal);', 'vec3 t_ridgeC = mix(t_turf * vec3(0.93, 0.93, 0.76), t_chalk, t_reveal);');
    rep2('nd.y += cos(vWPos.y * 2.3 + t_cn * 5.0) * 0.07 * t_reveal * smoothstep(0.1, 0.25, t_slope) * (1.0 - smoothstep(60.0, 400.0, t_dist));', '');
    f = f.replace('return texture(uHsTex, guv).r;', 'return texture(uHsTex, guv).g;');
    f = f.replace('p.y + 0.6 - h', 'p.y + 3.5 - h'); // the drawn hills are de-terraced: give the heightfield march slack so it cannot paint black slivers
    sh.fragmentShader = f;
  };
  tm.needsUpdate = true;
  // airy shadows: warm-neutral sky fill instead of the teal tint, softer cloud shadows (the bluish stain on the ground)
  W.visual.uniforms.uShadowTint.value.set(0.07, 0.09, 0.24);   // blue-violet shade
}

/* ------------------------------------------------------------------ image-based lighting: PMREM from the procedural sky HDRs (sun disc clamped: the sun is the shadowed directional light) */
const envSets = [];
{
  const pm = new THREE.PMREMGenerator(renderer), ld = new HDRLoader().setDataType(THREE.FloatType);
  for (const [name, hour] of [['night', 0], ['dawn', 5.8], ['noon', 12.5], ['dusk', 19.2], ['night', 24]]) {
    let hit = envSets.find((e) => e.name === name);
    if (!hit) {
      try {
        const real = name === 'noon'; // midday: Poly Haven CC0 HDRI (clear blue sky, scattered cumulus, warm dry ground bounce)
        let t; try { t = await ld.loadAsync(real ? `${PH}hdri_dreifaltigkeitsberg/dreifaltigkeitsberg_2k.hdr` : `${config.ASSET_BASE}sky/sky_${name}.hdr`); } catch (e) { t = await ld.loadAsync(`${config.ASSET_BASE}sky/sky_${name}.hdr`); }
        const d = t.image.data, cl = real ? 3.5 : 6; for (let i = 0; i < d.length; i++) if (d[i] > cl) d[i] = cl; // clamp sun disc (the sun is the shadowed directional light)
        t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
        hit = { name, tex: pm.fromEquirectangular(t).texture }; t.dispose();
      } catch (e) { console.warn('[demo] sky env missing', name); continue; }
      envSets.push(hit);
    }
  }
  pm.dispose();
}
const ENV_KEYS = [['night', 0, 0.25], ['dawn', 5.8, 0.55], ['noon', 12.5, 1.15], ['dusk', 19.2, 0.55], ['night', 24, 0.25]];
function updateEnv(hour) { // nearest key env + smooth intensity (cheap: no per-frame PMREM)
  let best = ENV_KEYS[0], bd = 1e9; for (const k of ENV_KEYS) { const d = Math.abs(k[1] - hour); if (d < bd) { bd = d; best = k; } }
  if (hour > 7.4 && hour < 17.6) best = ENV_KEYS[2]; // the warm dawn / dusk sky stays at the ends of the day (it tinted 8:30 and 16:00 yellow)
  const e = envSets.find((x) => x.name === best[0]); if (e) scene.environment = e.tex;
  let i0 = ENV_KEYS[0], i1 = ENV_KEYS[ENV_KEYS.length - 1]; for (let n = 0; n < ENV_KEYS.length - 1; n++) if (hour >= ENV_KEYS[n][1] && hour <= ENV_KEYS[n + 1][1]) { i0 = ENV_KEYS[n]; i1 = ENV_KEYS[n + 1]; }
  const u = THREE.MathUtils.clamp((hour - i0[1]) / Math.max(1e-3, i1[1] - i0[1]), 0, 1); scene.environmentIntensity = THREE.MathUtils.lerp(i0[2], i1[2], u * u * (3 - 2 * u)) * LOOK.env;
}
updateEnv(state.time.hour);

/* ------------------------------------------------------------------ materials: tune the real GLB materials for the game sun */
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const colourReport = [];
// AI albedos have dirt + shading painted in: lift the darks (gamma < 1 raises shadows most) so it reads as weathering, not blotches
const ALBEDO_LIFT = /* glsl */`
#include <map_fragment>
{
  vec3 lc = max(diffuseColor.rgb, vec3(0.0)); float ll = dot(lc, vec3(0.2126, 0.7152, 0.0722));
  lc = pow(lc, vec3(0.86));
  lc += (1.0 - smoothstep(0.0, 0.25, ll)) * vec3(0.034, 0.030, 0.024);
  diffuseColor.rgb = lc;
}`;
// subtle sky rim: pale blue edge light on up-facing silhouettes so figures separate from the bleached ground
const RIM_LIGHT = /* glsl */`
{
  vec3 rN = inverseTransformDirection(normal, viewMatrix);
  float rf = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);
  float ru = 0.45 + 0.55 * clamp(rN.y * 0.5 + 0.5, 0.0, 1.0);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.62, 0.72, 1.0) * rf * ru * 0.32;
}`;
const FOLIAGE_LIGHT = 'reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * vec3(0.5, 0.42, 0.2) * uSInfo.w;\n';
const CHALK_F = /* glsl */`
{ vec3 cw = abs(normalize(cross(dFdx(vWPos), dFdy(vWPos)))); cw = pow(cw, vec3(4.0)); cw /= cw.x + cw.y + cw.z;
  vec3 det = vec3(0.0);
  for (int k = 0; k < 2; k++) { float cs = k == 0 ? 0.37 : 1.6; det += (texture(uDetail, vWPos.zy * cs).rgb * cw.x + texture(uDetail, vWPos.xz * cs).rgb * cw.y + texture(uDetail, vWPos.xy * cs).rgb * cw.z); }
  float dl = dot(det, vec3(0.333)) * 0.5, al = dot(texture(uDetail, vWPos.xz * 0.37, 9.0).rgb, vec3(0.333));
  float cl = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(pow(max(cl, 0.0), 0.6)) * vec3(0.80, 0.75, 0.62), uChalk);
  diffuseColor.rgb *= clamp(1.0 + (dl / max(al, 0.02) - 1.0) * 0.9, 0.55, 1.45);
}`;
const BOUNCE_F = 'reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * vec3(0.55, 0.42, 0.24) * clamp(0.75 - 0.5 * inverseTransformDirection(normal, viewMatrix).y, 0.0, 1.0) * uSInfo.w;\n';
function tuneMaterial(src, kind, inPlace) {
  const m = inPlace ? src : src.clone();
  if (!m.isMeshStandardMaterial) return m;
  for (const key of ['map', 'emissiveMap']) { const t = m[key]; if (t) { if (!t.isCompressedTexture && t.colorSpace !== THREE.SRGBColorSpace) { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; } t.anisotropy = maxAniso; colourReport.push(key + ':' + t.colorSpace); } }
  for (const key of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) { const t = m[key]; if (t) t.anisotropy = maxAniso; }
  if (m.aoMap) m.aoMapIntensity = 0.5; // baked AO (ORM red): half strength, it only darkens indirect light
  m.envMapIntensity = 1; // actual strength is scene.environmentIntensity (time of day)
  // canvas is not metal, and the packed ORM of the tent carries 4x4 compression blocks in metalness / roughness that printed pixel steps under a grazing sky
  if (kind === 'cloth') { m.metalnessMap = null; m.roughnessMap = null; m.aoMap = null; m.metalness = 0; m.roughness = 0.88; }
  const rocky = (kind === 'bone' || kind === 'stone') && ph.rock;
  patchStandard(m, 'demo-' + kind, rocky
    ? { fHead: 'uniform sampler2D uDetail; uniform float uChalk;\n', fColor: ALBEDO_LIFT + CHALK_F, fEnd: RIM_LIGHT + ASSET_LIGHT + BOUNCE_F + (kind === 'stone' ? STONE_DAWN : ''), extraUniforms: { uDetail: { value: ph.rock }, uChalk: { value: kind === 'bone' ? 0.6 : 0.25 } } }
    : { fColor: ALBEDO_LIFT, fEnd: RIM_LIGHT + ASSET_LIGHT + (kind === 'foliage' ? FOLIAGE_LIGHT : '') }); // world sun shadows + fog + albedo lift + rim; material values come from the GLB, lit by the PMREM sky
  return m;
}
function tuneObject(obj, kind, { inPlace = false, cast = false } = {}) {
  obj.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => tuneMaterial(m, kind, inPlace)) : tuneMaterial(o.material, kind, inPlace);
    o.castShadow = cast; o.receiveShadow = false; // three's own shadow map is unused: the world's cascaded rig does casting/receiving (patchStandard)
  });
}

/* ------------------------------------------------------------------ contact shadows: soft dark ellipse under every grounded thing (ambient occlusion the sun shadow cannot give) */
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(20,14,6,0.85)'); gr.addColorStop(0.45, 'rgba(20,14,6,0.45)'); gr.addColorStop(1, 'rgba(20,14,6,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function addBlob(x, z, rx, rz, op = 0.5, yaw = 0) {
  const m = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.scale.set(rx * 2, 1, rz * 2); m.rotation.y = yaw; m.position.set(x, groundMin(x, z, Math.min(rx, rz) * 0.7) + 0.06, z); m.renderOrder = 2; scene.add(m); return m;
}

/* ------------------------------------------------------------------ props */
const placed = new Map(), skipped = [], colliders = [], dynamicRigs = [];
async function realGLB(id) { try { const g = await assets.load(id, { lod: 0 }); return g.userData.placeholder ? null : g; } catch (e) { return null; } }
function groundMin(x, z, r) { let y = heightAt(x, z); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; y = Math.min(y, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return y; }
function addStaticCaster(root) { // static GLB -> depth-only clone in the world's shadow rig (same pattern as world/landmarks.js)
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (!o.isMesh) return; const p = new THREE.Mesh(o.geometry, rig.depthMat); p.matrixAutoUpdate = false; p.matrix.copy(o.matrixWorld); p.matrixWorld.copy(o.matrixWorld); rig.addCaster(p); });
}
/** quantile q of (underside - terrain) over an 8x8 grid across the object's base: > 0 means that share of the base still hangs in the air */
function footClearance(root, q) {
  const box = new THREE.Box3().setFromObject(root), H = box.max.y - box.min.y, sx = (box.max.x - box.min.x) / 8 || 1, sz = (box.max.z - box.min.z) / 8 || 1, v = new THREE.Vector3(), low = new Map();
  root.traverse((o) => {
    const p = o.isMesh && o.geometry.attributes.position; if (!p) return;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      const k = Math.min(7, Math.floor((v.x - box.min.x) / sx)) * 8 + Math.min(7, Math.floor((v.z - box.min.z) / sz)), b = low.get(k);
      if (!b || v.y < b.y) low.set(k, v.clone());
    }
  });
  const c = [...low.values()].filter((p) => p.y < box.min.y + 0.3 * H).map((p) => p.y - heightAt(p.x, p.z)).sort((a, b) => a - b);
  return c.length ? c[Math.min(c.length - 1, Math.floor(q * c.length))] : 0;
}
/**
 * o: {x, z, h | len, yaw, kind, key, collide:r factor, lie:bool, sink, name}. Finished GLB fronts are -Z: inner wrapper yaw PI so the front is +Z, then `yaw`
 * turns the +Z front to a direction (see faceYaw). h = fit by height (m), len = fit by longest horizontal side (m).
 */
async function addProp(id, o) {
  const g = await realGLB(id);
  if (!g) { skipped.push(id); return null; }
  tuneObject(g, o.kind || 'stone');
  g.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(g), sz = bb.getSize(new THREE.Vector3());
  const s = o.h ? o.h / Math.max(sz.y, 1e-3) : o.len / Math.max(sz.x, sz.z, 1e-3);
  g.scale.multiplyScalar(s); g.updateMatrixWorld(true); bb.setFromObject(g);
  g.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const inner = new THREE.Group(); inner.rotation.y = Math.PI; inner.add(g);
  const root = new THREE.Group(); root.rotation.order = 'YXZ'; root.add(inner); root.rotation.y = o.yaw || 0; if (o.lie) root.rotation.x = -Math.PI / 2 * (o.lie === true ? 0.92 : o.lie);
  if (o.pitch) root.rotation.x += o.pitch; if (o.roll) root.rotation.z += o.roll;
  root.position.set(o.x, 0, o.z); scene.add(root); root.updateMatrixWorld(true);
  const wb = new THREE.Box3().setFromObject(root), ws = wb.getSize(new THREE.Vector3());
  const gy = groundMin(o.x, o.z, Math.min(Math.max(ws.x, ws.z) * 0.32, 14));
  root.position.y = gy - wb.min.y - (o.sink ?? 0.03); root.updateMatrixWorld(true);
  // the box minimum is wrong for pitched / rolled meshes on slopes: push down until the real underside meets the drawn terrain
  { const c = footClearance(root, o.bury ?? 0.4); if (c > -0.04) { root.position.y -= c + 0.04; root.updateMatrixWorld(true); } }
  wb.setFromObject(root);
  // o.onto: stand it on top of an already placed prop (the field book on the tent's camp table); `lift` = how far above its ground seat that is
  let lift = 0;
  if (o.onto && placed.has(o.onto)) { const hit = new THREE.Raycaster(new THREE.Vector3(o.x, wb.max.y + 3, o.z), new THREE.Vector3(0, -1, 0)).intersectObject(placed.get(o.onto).root, true)[0]; if (hit && hit.point.y - gy < 1) { lift = hit.point.y - wb.min.y; root.position.y += lift; root.updateMatrixWorld(true); wb.setFromObject(root); } }
  if (!o.onto) addStaticCaster(root);
  if (!o.noBlob && Math.max(ws.x, ws.z) < 3.2) addBlob(o.x, o.z, Math.max(ws.x * 0.34, 0.22), Math.max(ws.z * 0.34, 0.22), 0.42, root.rotation.y); // small things only: landmarks get sun shadow + SSAO
  const info = { id, root, x: o.x, z: o.z, y: root.position.y, size: ws, box: wb, scale: s, lift };
  placed.set(o.name || id, info);
  if (o.collide) colliders.push({ x: o.x, z: o.z, r: Math.max(ws.x, ws.z) / 2 * o.collide });
  return info;
}

// scripted birches and wheat (tools/flora); ?flora=1 keeps the old trees and wheat cards
const flora = FLORA ? await loadFlora(renderer) : null, birches = flora ? createBirches({ scene, rig, data: flora }) : null;
const groveOccluders = [];
function addBirch(o) { // grove birches: same spots and heights as the old props, about a third of them eyed
  const i = +(o.name.match(/\d+$/)?.[0] ?? 0), v = o.name.startsWith('kingBirch') ? [3, 0][i] : [0, 1, 0, 3, 1, 3, 1][i];
  const meta = birches.meta[v], y = groundMin(o.x, o.z, meta.trunkR * o.h / meta.height * 2) - (o.sink ?? 0.05);
  groveOccluders.push(birches.add(o.x, y, o.z, o.h, o.yaw || 0, 1, v));
  addBlob(o.x, o.z, o.h * 0.055, o.h * 0.055, 0.35);
  // the old prop's footprint (bbox 1.155 x 0.968 at height 1.986), so grass wear, rubble and therefore the scatter stay exactly as they were
  const c = Math.abs(Math.cos(o.yaw || 0)), n = Math.abs(Math.sin(o.yaw || 0)), a = 1.155 * o.h / 1.986, b = 0.968 * o.h / 1.986;
  return { size: { x: c * a + n * b, z: n * a + c * b } };
}
setMsg('placing the landmarks...');
const T = CAMP, tentYaw = layout.tentYaw, campAt = layout.campAt;
const rubbleDiscs = [];
for (const { id, o } of layout.props) {
  const inf = birches && id === 'birch_tree_eyed' ? addBirch(o) : await addProp(id, o);
  if (!inf || !(o.rubble || o.ao)) continue;
  const r = THREE.MathUtils.clamp(0.5 * Math.sqrt(inf.size.x * inf.size.z) * (o.rubbleR ?? 0.8), 0.35, 16), k = o.rubble ?? o.ao;
  ground.addDisc(o.x, o.z, r, Math.min(k, 1)); if (o.rubble) rubbleDiscs.push({ x: o.x, z: o.z, r, k: o.rubble });
}
{ // fire ring: a charred patch and a ring of stones, seats (two boulders) and the tent entrance around it
  const f = layout.fire; ground.addDisc(f.x, f.z, 0.8, 1); rubbleDiscs.push({ x: f.x, z: f.z, r: 0.8, k: 0.8 }); addBlob(f.x, f.z, 1.15, 1.15, 0.95);
}
let rubbleN = 0;
if (ph.rock) rubbleN = makeRubble({ scene, ground, ph, discs: rubbleDiscs }); // pebble / stone rings around every landmark base
const scatter = makeScatter({ scene, ground, rig, discs: ground.discs, birches, camera });
scatter.occluders.push(...groveOccluders);
for (const o of scatter.occluders) colliders.push({ x: o.x, z: o.z, r: o.r }); // trunks and big rocks block walking
// near-camera 3D ground cover (grass tufts, stalks, pebbles, stones, twigs): see grass.js. Quality tier scales the instance count.
const cards = {};
for (const [k, f] of [...(FLORA ? [] : [['wheat', 'wheat_clump/wheat_clump_atlas_1024.png']]), ['flowers', 'steppe_wildflowers/steppe_wildflowers_atlas_1024.png']]) {
  try { const t = await texLoader.loadAsync(config.ASSET_BASE + f); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, aniso); cards[k] = t; } catch (e) { console.warn('[demo] no', f); }
}
const cover = ph.grass && ph.soil && ph.rock ? createCover({ renderer, ground, ph, scene, cards, flora }) : null;
if (cover) { cover.setQuality(state.settings.quality); bus.on(EV.QUALITY_CHANGE, () => cover.setQuality(quality.preset)); }
const fieldCam = { x: 1e9, z: 1e9 };

/* ------------------------------------------------------------------ creatures (glarekin always; the others only if their lod0.glb exists) */
setMsg('waking the creatures...');
const CALM = Q.has('calm'); // ?calm: static statues, no AI (screenshots)
const models = createModels(ctx);
await models.preload(['glarekin', 'noonwife', 'hollow_saint', 'king_in_yellow']);
let live = null, fps = null;
const CREATURES = [
  ['glarekin', 452, -526], ['glarekin', 460, -534],
  ['noonwife', 498, -548], ['hollow_saint', 350, -520], ['king_in_yellow', KING.x, KING.z],
];
for (const [kind, x, z] of CREATURES) {
  if (!models.real.has(kind)) { if (!skipped.includes(kind)) skipped.push(kind); continue; }
  if (!CALM) { dynamicRigs.push({ kind, x, z, yaw: 0, ph: x, rg: null }); continue; } // live: src/monsters drives the creatures (creatures.js); stubs keep the view layout
  const rg = models.acquire(kind); rg.root.position.set(x, heightAt(x, z), z); scene.add(rg.root);
  rg.root.traverse((o) => { if (o.isMesh && o.material && !o.material.isShaderMaterial) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => tuneMaterial(m, 'char', true)); o.castShadow = true; o.receiveShadow = false; } });
  addBlob(x, z, 0.9, 0.9, 0.5); dynamicRigs.push({ kind, rg, x, z, yaw: 0, ph: x });
}

/* ------------------------------------------------------------------ the Surveyor (rigged, third person) + weapons */
setMsg('the Surveyor...');
const sv = await createSurveyor(ctx);
const svReal = !sv.isPlaceholder && sv.hasClips;
const body = new THREE.Group(); scene.add(body);
const svBlob = addBlob(START.x, START.z, 0.62, 0.62, 0.5);
if (svReal) { body.add(sv.root); tuneObject(sv.root, 'char', { inPlace: true, cast: true }); } else skipped.push('surveyor_hero');
const weapons = {}, vmWeapons = {}, foregrips = {};
const vm = new THREE.Group(); vm.name = 'viewmodel'; vm.visible = false; scene.add(vm);
const vmHolder = new THREE.Group(); vm.add(vmHolder);
camera.near = 0.05; camera.updateProjectionMatrix();
if (svReal) for (const [id, asset, name] of [['revolver', 'brass_revolver', 'brass_revolver'], ['carbine', 'rune_carbine', 'rune_carbine']]) {
  try {
    const w = await loadWeaponModel(ctx, id, asset);
    if (!w?.root?.userData?.fit) { skipped.push(name); continue; } // fit info exists only for the real GLB; the procedural stand-in is never shown
    tuneObject(w.root, 'metal', { inPlace: false, cast: true }); w.root.visible = false; sv.sockets.handR.add(w.root); weapons[id] = w.root;
    { const fg = new THREE.Object3D(); fg.name = 'foregrip'; fg.position.copy(w.foregrip); w.root.add(fg); foregrips[id] = fg; } // support-hand target (left hand reaches it for the carbine)
    const vw = await loadWeaponModel(ctx, id, asset);
    if (vw?.root?.userData?.fit) {
      tuneObject(vw.root, 'metal', { inPlace: false, cast: false });
      vw.root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
      vw.root.visible = false; vmHolder.add(vw.root); vmWeapons[id] = vw.root;
    }
  } catch (e) { skipped.push(name); }
}
/* ------------------------------------------------------------------ controls + camera */
const keys = new Set();
const P = { x: START.x, z: START.z, y: heightAt(START.x, START.z), vx: 0, vz: 0, vy: 0, speed: 0, bodyYaw: 0, prevBodyYaw: 0, phase: 0, grounded: true, crouch: 0, aimDrive: 0, fireT: 9, sprint: false };
const C = { yaw: 0, pitch: -0.14, dist: 4.6, first: false, free: null, aimT: 0, boom: 4.6, fov: 62, side: 1, sideS: 1, posInit: false };
let weaponIdx = weapons.revolver ? 1 : 0; const weaponList = [null, ...['revolver', 'carbine'].filter((k) => weapons[k])];
const syncWeapons = () => {
  const w = weaponList[weaponIdx];
  for (const k in weapons) weapons[k].visible = !C.first && w === k;
  for (const k in vmWeapons) vmWeapons[k].visible = C.first && w === k;
  sv.setSupportHand?.(!C.first && w === 'carbine' ? foregrips.carbine : null);
};
const setWeapon = (i) => { weaponIdx = i % weaponList.length; syncWeapons(); };
const setFirstPerson = (fp) => { C.first = !!fp; sv.setVisibility(C.first ? 'shadow' : 'full'); syncWeapons(); };
setWeapon(weaponIdx);
const MV = { walk: 1.6, jog: 3.5, sprint: 6.0, crouch: 1.5, accel: 13, decel: 17, air: 5, gravity: 19, jump: 6.2, aimMul: 0.55 };
let viewTitleT = 0;
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'SELECT' && e.code.startsWith('Arrow')) return;
  const k = e.code;
  if (window.__fpsTitle) return; // the menu is up
  if (fps && !Q.has('dev') && (/^Digit[1-5]$/.test(k) || /^Bracket/.test(k) || k === 'KeyF' || k === 'KeyT' || k === 'KeyH')) return; // cheats (viewpoints, weapon swap, clock) need ?dev
  keys.add(k);
  if (k === 'KeyE' && fps) { if (!e.repeat) fps.interact(); return; }
  if (k === 'KeyH') { for (const id of ['hint', 'ctl']) $(id).classList.toggle('hide'); }
  else if (k === 'KeyV') { C.free = null; setFirstPerson(!C.first); }
  else if (k === 'KeyF') setWeapon(weaponIdx + 1);
  else if (k === 'KeyQ' && fps) fps.tonic();
  else if (k === 'KeyR' && weaponList[weaponIdx] && svReal) { if (fps) fps.reload(); else sv.reload?.(); }
  else if (k === 'KeyQ') C.side = -C.side;
  else if (k === 'Space' && P.grounded && !C.free) P.vy = MV.jump;
  else if (/^Digit[1-5]$/.test(k)) gotoView(+k.slice(5));
  else if (k === 'KeyT') autoTime = !autoTime;
  if (k === 'Space' || k.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let dragging = false;
canvas.addEventListener('click', () => { if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.(); });
let aiming = false;
canvas.addEventListener('mousedown', (e) => { if (e.button === 2) aiming = true; else { dragging = true; if (e.button === 0 && weaponList[weaponIdx] && document.pointerLockElement === canvas && svReal) { if (fps) fps.fire(); else { P.fireT = 0; vmS.recoil = 1; sv.fire?.(); } } } });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mouseup', (e) => { if (e.button === 2) aiming = false; else dragging = false; });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas && !dragging) return;
  const dx = e.movementX || 0, dy = e.movementY || 0; if (!dx && !dy) return;
  releaseFree(); const sn = 0.0022 * (window.__fpsSens ?? 1); C.yaw -= dx * sn; C.pitch = THREE.MathUtils.clamp(C.pitch - dy * sn * (window.__fpsInvertY ? -1 : 1), -1.2, 1.35);
});
addEventListener('wheel', (e) => { C.dist = THREE.MathUtils.clamp(C.dist * (1 + Math.sign(e.deltaY) * 0.1), 1.6, 14); }, { passive: true });

function releaseFree() { // curated camera -> orbit camera around the Surveyor, position-continuous
  if (!C.free) return; const piv = new THREE.Vector3(P.x, P.y + 1.55, P.z), d = piv.clone().sub(camera.position);
  C.dist = THREE.MathUtils.clamp(d.length(), 2.2, 14); d.normalize(); C.yaw = Math.atan2(-d.x, -d.z); C.pitch = THREE.MathUtils.clamp(Math.asin(d.y), -1.2, 1.35); C.free = null;
}

/* ------------------------------------------------------------------ curated viewpoints (1-5): camera pose + where the Surveyor stands for scale */
const VIEWS = [];
function buildViews() {
  const at = (n) => placed.get(n);
  const v = (title, cam, look, px, pz, face, fov = 62) => VIEWS.push({ title, cam: new THREE.Vector3(...cam), look: new THREE.Vector3(...look), px, pz, fov, yaw: Math.atan2(-(face[0] - px), -(face[1] - pz)) });
  const gy = (x, z, up) => heightAt(x, z) + up;
  // 1  the Gnomon: standing on the trail, cairns on alternating sides lead the eye up the rise to the monolith
  const mo = at('monolith');
  if (mo) v('The Gnomon', [398.5, gy(398.5, -402, 1.55), -402], [MONO.x - 1, mo.y + mo.size.y * 0.38, MONO.z], 402, -422, [MONO.x, MONO.z], 60);
  // 2  the camp nestled in its hollow: tent, fire ring and seats, theodolite aimed at the Gnomon, field camera aimed at the colossus
  const te = at('tent');
  if (te) { const c = [CAMP.x - 12.5, 0, CAMP.z + 11]; c[1] = gy(c[0], c[2], 1.9); const sp = campAt(3.4, 8.6); v("The Surveyors' camp", c, [CAMP.x - 1.5, te.y + 0.7, CAMP.z + 1.5], sp.x, sp.z, [CAMP.x, CAMP.z], 56); }
  // 3  the Yellow Sign with Glarekin lurking in the grass beyond it
  const sg = at('sign');
  if (sg) { const cx = 416, cz = -503; v('The Yellow Sign', [cx, gy(cx, cz, 1.25), cz], [431, heightAt(431, -518) + 0.7, -518], 412, -507, [sg.x, sg.z], 52); }
  // 4  the fallen colossus: skull half-buried on the slope, ribs trailing up the hill, the King on the ridge crest against the sky
  const sk = at('skull');
  if (sk) { const cx = 430, cz = -590; v("The Giant's remains", [cx, gy(cx, cz, 1.8), cz], [492, gy(492, -669, 4), -669], 436, -601, [SKULL.x, SKULL.z], 62); }
  // 5  the King in Yellow, small and exact on the ridge crest, long lens
  const kg = dynamicRigs.find((d) => d.kind === 'king_in_yellow');
  if (kg) { const cx = 441, cz = -596, ky = heightAt(kg.x, kg.z); v('The King, at distance', [cx, gy(cx, cz, 2.7), cz], [kg.x, ky + 3.4, kg.z], cx - 1, cz + 5, [kg.x, kg.z], 20); }
}
function gotoView(n) {
  const vw = VIEWS[n - 1]; if (!vw) return;
  P.x = vw.px; P.z = vw.pz; P.y = heightAt(P.x, P.z); P.vx = P.vz = P.speed = 0; P.bodyYaw = P.prevBodyYaw = vw.yaw; C.yaw = vw.yaw; setFirstPerson(false);
  C.free = vw; const t = $('view'); t.textContent = n + ' / ' + VIEWS.length + '  ' + vw.title; t.style.opacity = 1; viewTitleT = 3.2;
}
// ?cam=g1|g2|g3: ground close-ups with the real third-person orbit camera (Surveyor standing in the cover): trail edge, low on the trail, camp fire ring
const GCAMS = {
  g1: { x: 401.5, z: -424, yaw: 0.35, pitch: -0.3, dist: 4.4 },
  g2: { x: 394.5, z: -401, yaw: 0.2, pitch: -0.62, dist: 2.7 },
  g3: { x: 429, z: -440, yaw: -0.9, pitch: -0.16, dist: 4.4 },
};
function gotoGround(name) {
  const g = GCAMS[name]; if (!g) return;
  P.x = g.x; P.z = g.z; P.y = heightAt(P.x, P.z); P.vx = P.vz = P.speed = 0; P.bodyYaw = P.prevBodyYaw = g.yaw; C.yaw = g.yaw; C.pitch = g.pitch; C.dist = g.dist; C.free = null; setFirstPerson(false);
}

/* ------------------------------------------------------------------ UI */
let autoTime = false;
const hourEl = $('hour'), clockEl = $('clock');
const fmtClock = (h) => { const hh = Math.floor(h), mm_ = Math.round((h - hh) * 60); return String(mm_ === 60 ? hh + 1 : hh).padStart(2, '0') + ':' + String(mm_ === 60 ? 0 : mm_).padStart(2, '0'); };
hourEl.value = state.time.hour; clockEl.textContent = fmtClock(state.time.hour);
hourEl.addEventListener('input', () => { state.time.hour = +hourEl.value; clockEl.textContent = fmtClock(state.time.hour); hourEl.blur(); });
$('q').value = quality.preset; $('q').addEventListener('change', (e) => { quality.set(e.target.value); e.target.blur(); });
if (Q.has('shot')) for (const id of ['hint', 'ctl']) $(id).classList.add('hide');
const dbgEl = $('dbg'); if (DEBUG) { dbgEl.style.display = 'block'; renderer.info.autoReset = false; }

/* ------------------------------------------------------------------ frame */
const _piv = new THREE.Vector3(), _dir = new THREE.Vector3();
/* ?autoplay=seq[&autot=<s>]: scripted input (walk, turn, jog, sprint, stop, aim-strafe, crouch) for captures; autot fast-forwards then holds the clock */
const AUTO = Q.has('autoplay') ? { t: 0, hold: false, fired: false } : null;
const AUTO_SEQ = [ // [t0, t1, keys, yaw rate (rad/s), aim]
  [0.8, 3.0, ['KeyW', 'AltLeft'], 0, 0], [3.0, 4.4, ['KeyW', 'AltLeft'], -1.1, 0], [4.4, 7.0, ['KeyW'], 0, 0], [7.0, 9.0, ['KeyW', 'ShiftLeft'], 0, 0],
  [10.5, 12.5, ['KeyA'], 0, 1], [12.5, 14.5, ['KeyD'], 0, 1], [14.5, 15.5, [], 0, 1], [16, 18, ['KeyC'], 0, 0], [18, 20, ['KeyC', 'KeyW'], 0, 0],
];
function autoDrive(dt) {
  if (!AUTO) return; if (!AUTO.hold) AUTO.t += dt;
  const t = AUTO.t; keys.delete('KeyW'); keys.delete('KeyA'); keys.delete('KeyD'); keys.delete('KeyC'); keys.delete('ShiftLeft'); keys.delete('AltLeft'); aiming = false;
  for (const [t0, t1, ks, yr, am] of AUTO_SEQ) if (t >= t0 && t < t1) { for (const k of ks) keys.add(k); C.yaw += yr * dt; aiming = !!am; }
  if (t > 10.4 && t < 15.6 && weaponList[weaponIdx] == null) setWeapon(1);
}
function autoFastForward() { const T = +Q.get('autot'); if (!AUTO || !(T > 0)) return; releaseFree(); for (let i = 0; i < Math.round(T * 60); i++) { autoDrive(1 / 60); stepPlayer(1 / 60); stepCamera(1 / 60); } AUTO.hold = true; }
const anim = { speed: 0, crouch: 0, grounded: true, vy: 0, turnRate: 0, phase: 0, aim: 0, aimPitch: 0, armed: 0, fwd: 0, right: 0, accelFwd: 0, accelRight: 0, camera: 0, dir: 1 };
let tNow = 0, fpsEma = 16.7, last = performance.now(), running = true;
const monoCol = () => colliders;

/* movement: accelerated kinematic body (jog default, Shift sprint, aim = walk, C crouch, Space jump), facing: movement dir / camera while aiming or in FP, turn-in-place past 70 deg */
const POSE = Q.has('pose') ? Object.fromEntries(Q.get('pose').split(',').map((kv) => { const [k, v] = kv.split(':'); return [k, +v]; })) : null; // ?pose=speed:3,fwd:3,right:0,aim:1,armed:1,crouch:0,pitch:0,air:0,turn:0,settle:1.5
const _gnd = (x, z) => heightAt(x, z);
function stepPlayer(dt) {
  const a = anim;
  if (POSE) { // capture pose: fixed body, synthetic velocity; the animation controller runs normally (settled in warmPose)
    a.speed = POSE.speed || 0; a.fwd = POSE.fwd ?? a.speed; a.right = POSE.right || 0; a.aim = POSE.aim ? 1 : 0; a.armed = POSE.armed ? 1 : 0; a.crouch = POSE.crouch || 0; a.aimPitch = POSE.pitch || 0; a.grounded = !POSE.air; a.turnRate = POSE.turn || 0;
    a.groundAt = _gnd; P.speed = a.speed; P.crouch = a.crouch; P.phase += a.speed * dt * 2.3; if (POSE.aim && !Q.has("noaimcam")) aiming = true; if (POSE.ph != null && sv.loco) sv.loco.state.ph = POSE.ph; P.y = heightAt(P.x, P.z); body.position.set(P.x, P.y, P.z); body.rotation.y = P.bodyYaw + Math.PI; svBlob.position.set(P.x, P.y + 0.06, P.z);
    if (svReal) sv.update(dt, a); return;
  }
  const mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), mz = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  if ((mx || mz) && C.free) releaseFree();
  const armed = !!weaponList[weaponIdx], aimNow = aiming && armed;
  const wantCrouch = keys.has('KeyC') || keys.has('ControlLeft');
  P.crouch += ((wantCrouch ? 1 : 0) - P.crouch) * (1 - Math.exp(-9 * dt));
  P.sprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && mz > 0 && !aimNow && P.crouch < 0.3;
  let spd = P.sprint ? MV.sprint : MV.jog; if (aimNow || keys.has('AltLeft')) spd = MV.walk; if (P.crouch > 0.01) spd = THREE.MathUtils.lerp(spd, MV.crouch, P.crouch);
  if (mz < 0) spd *= 0.72; else if (!mz && mx) spd *= 0.9; // back-pedal / strafe are slower
  const fx = -Math.sin(C.yaw), fz = -Math.cos(C.yaw), rx = Math.cos(C.yaw), rz = -Math.sin(C.yaw);
  let tx = fx * mz + rx * mx, tz = fz * mz + rz * mx; const l = Math.hypot(tx, tz); if (l > 0) { tx = tx / l * spd; tz = tz / l * spd; }
  // acceleration limited (weight): ramps up at accel, brakes at decel, little air control
  const dvx = tx - P.vx, dvz = tz - P.vz, dl = Math.hypot(dvx, dvz);
  if (dl > 1e-5) { const rate = P.grounded ? (l > 0 ? MV.accel : MV.decel) : MV.air; const m = Math.min(1, rate * dt / dl); P.vx += dvx * m; P.vz += dvz * m; }
  const ax = P.vx, az = P.vz; P.x += P.vx * dt; P.z += P.vz * dt;
  for (const c of monoCol()) { const dx = P.x - c.x, dz = P.z - c.z, d = Math.hypot(dx, dz), m = c.r + 0.45; if (d < m && d > 1e-4) { P.x = c.x + dx / d * m; P.z = c.z + dz / d * m; } }
  const gy = heightAt(P.x, P.z);
  if (P.grounded) { if (P.y - gy > 0.5) P.grounded = false; else P.y = gy; }
  if (!P.grounded || P.vy > 0) { P.grounded = false; P.vy -= MV.gravity * dt; P.y += P.vy * dt; if (P.y <= gy && P.vy <= 0) { P.y = gy; P.vy = 0; P.grounded = true; } }
  P.speed = Math.hypot(P.vx, P.vz);
  P.fireT += dt;
  // facing
  const faceCam = C.first || aimNow || P.fireT < 1.2 && armed;
  let target = P.bodyYaw, rate = 9;
  if (faceCam) { target = C.yaw; rate = 15; } else if (P.speed > 0.8) target = Math.atan2(-P.vx, -P.vz); else if (Math.abs(angDiff(P.bodyYaw, C.yaw)) > 1.22) { target = C.yaw; rate = 7; }
  else if (P.turning) { target = C.yaw; rate = 7; }
  { const dY = Math.abs(angDiff(P.bodyYaw, C.yaw)); if (!faceCam && P.speed <= 0.8) { if (dY > 1.22) P.turning = true; else if (dY < 0.08) P.turning = false; } else P.turning = false; }
  P.bodyYaw += angDiff(P.bodyYaw, target) * (1 - Math.exp(-rate * dt));
  const turnRate = angDiff(P.prevBodyYaw, P.bodyYaw) / Math.max(dt, 1e-4); P.prevBodyYaw = P.bodyYaw; P.phase += P.speed * dt * 2.3;
  svBlob.position.set(P.x, P.y + 0.06, P.z);
  body.position.set(P.x, P.y, P.z); body.rotation.y = P.bodyYaw + Math.PI;
  if (svReal) {
    a.speed = P.speed; a.turnRate = turnRate; a.phase = P.phase; a.armed = armed ? 1 : 0; a.aim = aimNow ? 1 : 0; a.aimPitch = C.pitch; a.crouch = P.crouch; a.grounded = P.grounded; a.vy = P.vy;
    const sb = Math.sin(P.bodyYaw), cb = Math.cos(P.bodyYaw); a.fwd = -sb * P.vx - cb * P.vz; a.right = cb * P.vx - sb * P.vz;
    a.accelFwd = 0; a.accelRight = 0; a.groundAt = _gnd; void ax; void az;
    sv.update(dt, a);
  }
}
/* camera: over-the-shoulder spring arm (terrain + prop collision, quick pull-in / slow release), RMB aim shifts the shoulder + zooms + narrows the FOV, V = first person */
const _ro = new THREE.Vector3(), _rd = new THREE.Vector3();
function boomFree(piv, dir, maxLen) { // distance along dir (unit) before terrain / a prop collider
  let best = maxLen;
  for (let t = 0.25; t <= maxLen; t += 0.2) {
    const x = piv.x + dir.x * t, y = piv.y + dir.y * t, z = piv.z + dir.z * t;
    if (y < heightAt(x, z) + 0.35) { best = Math.max(0.3, t - 0.25); break; }
    let hit = false; for (const c of monoCol()) { const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < (c.r + 0.2) * (c.r + 0.2) && c.r > 0.8) { hit = true; break; } }
    if (hit) { best = Math.max(0.3, t - 0.3); break; }
  }
  return best;
}
const VM_POSE = {
  revolver: { hip: [0.16, -0.15, -0.34], hipRot: [0.03, 0.09, -0.04], ads: [0.0, -0.052, -0.26], kickZ: 0.035, kickP: 0.08 },
  carbine:  { hip: [0.18, -0.155, -0.43], hipRot: [0.03, 0.09, -0.04], ads: [0.0, -0.054, -0.48], kickZ: 0.025, kickP: 0.05 },
};
const vmS = { swayX: 0, swayY: 0, swayVX: 0, swayVY: 0, pyaw: 0, ppitch: 0, recoil: 0 };
function stepCamera(dt = 1 / 60) {
  const safeDt = Math.max(dt, 1e-3);
  const yawD = angDiff(vmS.pyaw, C.yaw) / safeDt, pitchD = (C.pitch - vmS.ppitch) / safeDt;
  vmS.pyaw = C.yaw; vmS.ppitch = C.pitch;
  vmS.swayVX += ((-THREE.MathUtils.clamp(yawD, -8, 8) * 0.004 - vmS.swayX) * 90 - vmS.swayVX * 11) * dt; vmS.swayX += vmS.swayVX * dt;
  vmS.swayVY += ((THREE.MathUtils.clamp(pitchD, -8, 8) * 0.004 - vmS.swayY) * 90 - vmS.swayVY * 11) * dt; vmS.swayY += vmS.swayVY * dt;
  vmS.recoil *= Math.exp(-11 * dt);
  if (C.free) { vm.visible = false; camera.position.copy(C.free.cam); camera.lookAt(C.free.look); return; }
  camera.rotation.order = 'YXZ';
  const activeW = weaponList[weaponIdx], armed = !!activeW, aimNow = aiming && armed;
  C.aimT += ((aimNow ? 1 : 0) - C.aimT) * (1 - Math.exp(-11 * dt)); C.sideS += (C.side - C.sideS) * (1 - Math.exp(-9 * dt));
  const base = window.__fpsFov ?? 62, fovT = (aimNow ? base * 0.74 : P.sprint ? base + 4 : base); C.fov += (fovT - C.fov) * (1 - Math.exp(-(aimNow ? 14 : 7) * dt));
  if (Math.abs(camera.fov - C.fov) > 0.01) { camera.fov = C.fov; camera.updateProjectionMatrix(); }
  const eye = THREE.MathUtils.lerp(CAM.eye, CAM.crouchEye, P.crouch);
  if (C.first) {
    const moveN = P.grounded ? Math.min(1, P.speed / 5) * (1 - 0.45 * P.crouch) : 0;
    const bobX = Math.sin(P.phase) * 0.012 * moveN * (1 - 0.75 * C.aimT);
    const bobY = Math.cos(2 * P.phase) * 0.016 * moveN * (1 - 0.75 * C.aimT);
    camera.position.set(P.x + Math.cos(C.yaw) * bobX, P.y + eye + bobY, P.z - Math.sin(C.yaw) * bobX);
    camera.rotation.set(C.pitch, C.yaw, 0); C.boom = 0.5;
    vm.visible = !!activeW && !!vmWeapons[activeW];
    if (vm.visible) {
      vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion);
      const pose = VM_POSE[activeW] || VM_POSE.revolver, a = C.aimT, k = 1 - a, swayMul = 1 - 0.75 * a;
      const idleX = Math.sin(tNow * 1.3) * 0.0022 * swayMul, idleY = Math.cos(tNow * 2.1) * 0.0016 * swayMul;
      const wBobX = Math.sin(P.phase) * 0.007 * moveN * swayMul, wBobY = Math.cos(2 * P.phase) * 0.008 * moveN * swayMul;
      const vx = THREE.MathUtils.lerp(pose.hip[0], pose.ads[0], a) + vmS.swayX * swayMul + idleX + wBobX;
      const vy = THREE.MathUtils.lerp(pose.hip[1], pose.ads[1], a) + vmS.swayY * swayMul + idleY + wBobY;
      const vz = THREE.MathUtils.lerp(pose.hip[2], pose.ads[2], a) + vmS.recoil * pose.kickZ;
      const rx = pose.hipRot[0] * k + vmS.recoil * pose.kickP + vmS.swayY * 1.4 * swayMul;
      const ry = Math.PI + pose.hipRot[1] * k + vmS.swayX * 1.6 * swayMul;
      const rz = pose.hipRot[2] * k - Math.sin(P.phase) * 0.018 * moveN * swayMul;
      vmHolder.position.set(vx, vy, vz); vmHolder.rotation.order = 'YXZ'; vmHolder.rotation.set(rx, ry, rz);
    }
    return;
  }
  vm.visible = false;
  const cp = Math.cos(C.pitch);
  _dir.set(-Math.sin(C.yaw) * cp, Math.sin(C.pitch), -Math.cos(C.yaw) * cp); // view dir
  const shoulder = THREE.MathUtils.lerp(0.5, 0.5, C.aimT) * C.sideS, up = THREE.MathUtils.lerp(0.22, 0.3, C.aimT);
  // spring-arm pivot: the follow point trails the body a little (exp. smoothing, snaps after a teleport) so the camera has weight but never jitters
  if (!C.pv || Math.hypot(P.x - C.pv.x, P.z - C.pv.z) > 3) C.pv = new THREE.Vector3(P.x, P.y, P.z);
  C.pv.x = damp(C.pv.x, P.x, 12, dt); C.pv.z = damp(C.pv.z, P.z, 12, dt); C.pv.y = damp(C.pv.y, P.y, 9, dt);
  _piv.set(C.pv.x + Math.cos(C.yaw) * shoulder, C.pv.y + eye + up, C.pv.z - Math.sin(C.yaw) * shoulder);
  const want = THREE.MathUtils.lerp(C.dist, 2.2, C.aimT) * (1 - 0.15 * P.crouch);
  _rd.copy(_dir).negate(); const free = boomFree(_piv, _rd, want + 0.3) - 0.3;
  const tgt = Math.max(0.3, Math.min(want, free)); C.boom = tgt < C.boom ? damp(C.boom, tgt, 40, dt) : damp(C.boom, tgt, 4, dt); C.boom = Math.min(C.boom, Math.max(0.3, free));
  camera.position.copy(_piv).addScaledVector(_rd, C.boom);
  const gmin = heightAt(camera.position.x, camera.position.z) + 0.3; if (camera.position.y < gmin) camera.position.y = gmin;
  camera.rotation.set(C.pitch, C.yaw, 0);
}
function stepCreatures(dt, t) {
  for (const d of dynamicRigs) {
    if (!d.rg) continue;
    const want = faceYaw(d.x, d.z, P.x, P.z), dist = Math.hypot(P.x - d.x, P.z - d.z);
    d.yaw += angDiff(d.yaw, dist < 160 ? want : d.yaw) * (1 - Math.exp(-0.9 * dt)); d.rg.root.rotation.y = d.yaw;
    d.rg.tick(dt, t, { vis: 1, goggle: 0, fade: 1, run: false, sway: 1, frozen: false, headYaw: angDiff(d.yaw, want) });
  }
}

// ?shot: headless Firefox --screenshot does not composite WebGL canvases, so the finished frame is copied into an <img> over the page, then the pending load event is released
function shotFinish() {
  const im = new Image(); im.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:9'; im.src = canvas.toDataURL('image/png');
  if (Q.has('probe') && live) console.warn('live W=' + state.sun.weight + ' band=' + state.sun.band, live.cast.map((m) => `${m.kind}:${m.state}@${m.pos.x.toFixed(0)},${m.pos.z.toFixed(0)} d=${Math.hypot(m.pos.x - P.x, m.pos.z - P.z).toFixed(0)}${m.removing ? ' REMOVED' : ''}${m.frozen ? " frozen" : ""}${m.leaveReason ? " leave=" + m.leaveReason : ""}`).join(' | '));
  if (Q.has('probe')) console.warn('dyn', dynamicRigs.map((d) => `${d.kind}@${d.x},${d.z}`).join(' '), '| placed', [...placed.entries()].map(([k, v]) => `${k}@${v.x.toFixed(0)},${v.z.toFixed(0)}`).join(' '));
  if (cover && Q.has('probe')) { const cp = camera.position; const g = ground.fieldAt(cp.x, cp.z, [0, 0, 0, 0]); console.warn('probe cpu', g.map((v) => v.toFixed(2)).join(' '), 'gpu', cover.probe(cp.x, cp.z).map((v) => v.toFixed(2)).join(' '), 'height', ground.height(cp.x, cp.z).toFixed(2)); }
  const fps = (1000 / fpsEma).toFixed(1); document.title = `fps ${fps}`;
  im.decode().catch(() => {}).then(() => { document.body.appendChild(im); $('view').style.display = 'none'; fetch(`/__shot_ready?fps=${fps}&cover=${encodeURIComponent(window.__demo?.grass?.() ?? '')}`).catch(() => {}); });
}
let nextAt = 0;
renderer.setAnimationLoop(frame);
function frame(now) {
  if (!running) return;
  // frame cap: the player's setting; 30 in the menus and title and while the window is not focused; nothing while it is hidden
  let cap = 0;
  if (!SHOT || Q.has('captest')) {   // ?captest=<fps>: the cap in a headless run
    if (document.hidden) return;
    cap = Q.has('captest') ? num('captest', 60) : fps?.paused || !document.hasFocus() ? 30 : (window.__fpsCap ?? 60);
    // the wide margin (0.4 of a step): a late frame must not cost the next one too
    if (cap) { const step = 1000 / cap; if (now < nextAt - step * 0.4) return; nextAt = Math.max(nextAt + step, now + step - 4); }
  }
  const ms = now - last; last = now; const dt = window.__fpsPaused ? 0 : Math.min(ms / 1000, 0.1);
  if (!window.__fpsPaused && cap !== 30) { const was = quality.drs; quality.tick(ms); if (quality.drs !== was && Q.has('perf')) console.warn(`[drs] ${was.toFixed(2)} -> ${quality.drs.toFixed(2)} ema ${quality.ema.toFixed(1)} ms`); } tNow += dt; fpsEma += (Math.min(ms, 100) - fpsEma) * 0.05;   // (a 30 fps cap is not a slow frame)
  if (DEBUG) renderer.info.reset();
  // time of day: [ ] scrub (hold), slider, T = auto
  const sc = (keys.has('BracketRight') ? 1 : 0) - (keys.has('BracketLeft') ? 1 : 0);
  if (sc || autoTime) { state.time.hour = THREE.MathUtils.clamp(state.time.hour + (sc ? sc * 1.1 : 0.25) * dt, 4.5, 20); if (autoTime && state.time.hour >= 20) state.time.hour = 4.5; hourEl.value = state.time.hour; clockEl.textContent = fmtClock(state.time.hour); }
  if (viewTitleT > 0 && (viewTitleT -= dt) <= 0) $('view').style.opacity = 0;
  if (SHOT && shotArmed) { if (shotFrames === 0) C.yaw += num('turn', 0); C.yaw += num('spin', 0); }   // test only: ?turn=<rad> once, ?spin=<rad per frame>
  autoDrive(dt); stepPlayer(dt); stepCamera(dt); state.player.pos[0] = P.x; state.player.pos[1] = P.y; state.player.pos[2] = P.z;
  stepCreatures(dt, tNow);
  { const cp = camera.position, jump = Math.hypot(cp.x - fieldCam.x, cp.z - fieldCam.z) > 24; ground.update(cp.x, cp.z, jump ? 1e9 : 8); if (jump || ground.dirty) { fieldCam.x = cp.x; fieldCam.z = cp.z; }
    scatter.update(cp); cover?.update(cp, P, 1, dt); if (C.free) { const wf = C.free.fov || 62; if (camera.fov !== wf) { camera.fov = wf; camera.updateProjectionMatrix(); } } }
  const benchT = bench ? performance.now() : 0;
  updateEnv(state.time.hour); mm.update(dt, tNow); live?.update(dt); live?.applyShake(tNow); fps?.update(dt); demoLights(); R.draw(dt); fps?.drawViewmodel();
  if (bench && shotArmed && shotFrames >= 60) { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, benchPx); bench.push(performance.now() - benchT); }
  if (bench && shotFrames === num('warm', 40) - 1) { const s = [...bench].sort((a, b) => a - b); console.warn(`[bench] frames ${s.length} mean ${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2)} median ${s[s.length >> 1].toFixed(2)} p95 ${s[Math.floor(s.length * 0.95)].toFixed(2)} ms`); }
  if (SHOT && shotArmed && ++shotFrames === num('warm', 40)) shotFinish();
  if (DEBUG && ((tNow * 4) | 0) !== (((tNow - dt) * 4) | 0)) { const r = renderer.info; dbgEl.textContent = `${(1000 / fpsEma).toFixed(0)} fps  ${fpsEma.toFixed(1)} ms\n${quality.gpu}\ncalls ${r.render.calls}  tris ${(r.render.triangles / 1000).toFixed(0)}k  tex ${r.memory.textures}\ntier ${quality.preset}  hour ${state.time.hour.toFixed(2)}${cover ? '\n' + cover.summary() : ''}`; }
}

if (!CALM) { setMsg('waking the creatures...'); try { live = await initCreatures({ ctx, mm, ground, tune: (g) => g.traverse((o) => { if (o.isMesh && o.material && !o.material.isShaderMaterial) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => tuneMaterial(m, 'char', true)); o.castShadow = true; o.receiveShadow = false; } }), P, KING, state, bus, camera }); } catch (e) { console.error('[demo] creatures', e); } }
// FPS micro v1 (src/fps): gun, shooting, minimal day loop. First person is the default; ?tp keeps the third-person camera, ?nogame disables the layer.
const stepWorld = (dt) => { tNow += dt; stepPlayer(dt); stepCamera(dt); camera.updateMatrixWorld(true); mm.update(dt, tNow); live?.update(dt); fps?.update(dt); };
if (!Q.has('tp')) setFirstPerson(true);
if (!Q.has('nogame') && !Q.has('tp') && svReal) fps = initFps({ scene, camera, renderer, state, bus, Q, C, P, vm, vmHolder, vmS, vmWeapons, VM_POSE, canvas, heightAt, KING, getLive: () => live, audio, placed, colliders, occluders: scatter.occluders, paths: layout.paths, setHour: (h) => window.__demo?.setHour(h), setAim: (v) => { aiming = !!v; }, setQuality: (n) => { quality.set(n); $('q').value = n; }, tune: (r) => tuneObject(r, 'metal', { inPlace: false, cast: false }) });
buildViews();
if (Q.has('view')) gotoView(+Q.get('view'));
if (Q.has('cam')) gotoGround(Q.get('cam'));
// ?perf phases "w:<part>": switch one world cost off (src/fps/perf.js); returns the undo
window.__perfWorld = (part) => {
  const rg = W.visual.shadows, cu = R.cloudUniforms;
  if (part === 'ao') { ao.set(false); return aoSync; }
  if (part === 'ground' || part === 'cast') { const h = []; if (part === 'cast') for (const c of rg.root.children) { if (c.visible) { c.visible = false; h.push(c); } } else scene.traverse((o) => { if (o.isMesh && o.visible && /ground|terrain/i.test(o.name)) { o.visible = false; h.push(o); } }); return () => h.forEach((o) => { o.visible = true; }); }
  if (part === 'props') { const h = []; for (const v of placed.values()) { v.root.visible = false; h.push(v.root); } return () => h.forEach((o) => { o.visible = true; }); }
  if (part === 'scatter') { const h = []; scene.traverse((o) => { if (o.isMesh && o.visible && /scatter|rubble/.test(o.name)) { o.visible = false; h.push(o); } }); const u = scatter.update; scatter.update = () => {}; return () => { h.forEach((o) => { o.visible = true; }); scatter.update = u; }; }
  if (part === 'smdraw') { const f = rg.render; rg.render = () => {}; return () => { rg.render = f; }; }
  if (part === 'sm') { rg.enabled = false; return () => { rg.enabled = true; }; }
  if (part === 'grass') { cover?.setEnabled(false); return () => cover?.setEnabled(true); }
  if (part === 'clouds') { const n = cu.uCloud1.value.w; cu.uCloud1.value.w = 8; return () => { cu.uCloud1.value.w = n; }; }
  if (part === 'bloom') { const p = R.post.composer.passes; const i = p.length - 1; const e = p[i]; e.enabled = false; p[i - 1].renderToScreen = true; return () => { e.enabled = true; p[i - 1].renderToScreen = false; }; }
  if (part === 'res') { quality.drs = 0.8; quality.apply(); return () => { quality.drs = 1; quality.apply(); }; }
};
// capture options for the player (scripts/shot.mjs --extra): cyaw/cpitch/cdist orbit camera, byaw body yaw, fp=1 first person, pose=... (see POSE), clip=<UAL clip>&ct=<0..1> raw clip pose, wpn=0|1|2
if (Q.has('cyaw')) { releaseFree(); C.yaw = +Q.get('cyaw'); C.pitch = num('cpitch', -0.1); C.dist = num('cdist', 3.6); C.free = null; }
if (Q.has('bx') || Q.has('bz')) { P.x = num('bx', P.x); P.z = num('bz', P.z); P.y = heightAt(P.x, P.z); body.position.set(P.x, P.y, P.z); } // capture: body position
if (Q.has('byaw')) P.bodyYaw = P.prevBodyYaw = +Q.get('byaw');
if (Q.has('wpn')) setWeapon(+Q.get('wpn'));
if (Q.has('fp')) setFirstPerson(true);
if (Q.has('aimcam')) { aiming = true; }
vmS.pyaw = C.yaw; vmS.ppitch = C.pitch;
if (svReal && Q.has('clip')) sv.loco?.poseClip(Q.get('clip'), num('ct', 0), true);
if (svReal && AUTO) autoFastForward();
if (svReal && POSE) { for (let i = 0; i < 180; i++) { if (i === 172 && POSE.fire) sv.fire(); if (i === 150 && POSE.reload) sv.reload(); stepPlayer(1 / 60); } }
if (svReal && !POSE && !Q.has('clip')) sv.update(1 / 60, anim);
if (Q.has('aimcam') || Q.has('fp') || POSE) { for (let i = 0; i < 120; i++) stepCamera(1 / 60); }
// capture: ?simt=<s>[&away=1] fast-forwards the live creatures (the player looks away if `away`, so unseen-advance can be shown), then restores the view
if (live && Q.has('simt')) { const n = Math.round(+Q.get('simt') * 30), y0 = C.yaw, p0 = C.pitch; for (let i = 0; i < n; i++) { if (Q.has('away')) { C.yaw = y0 + Math.PI; } tNow += 1 / 30; stepPlayer(1 / 30); stepCamera(1 / 30); mm.update(1 / 30, tNow); live.update(1 / 30); } C.yaw = y0; C.pitch = p0; for (let i = 0; i < 4; i++) { stepCamera(1 / 30); mm.update(1 / 30, tNow); } }
if (fps && (Q.has('fpsdbg') || Q.has('fpscap'))) fps.capture(Q.get('fpsdbg') || Q.get('fpscap'), stepWorld);
// capture: ?tapv=<n> presses V n times in the running game (first/third person check)
if (Q.has('tapv')) for (let i = 0; i < +Q.get('tapv'); i++) { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV' })); for (let j = 0; j < 90; j++) { if (Q.has('tapw')) keys.add('KeyW'); stepPlayer(1 / 60); stepCamera(1 / 60); } }
// debug/capture handle: stop() halts all rendering (GPU rule), start() resumes
window.__demo = {
  ctx, placed, skipped, dyn: dynamicRigs, body, VIEWS, colourReport, P, C, gotoView,
  stop() { running = false; renderer.setAnimationLoop(null); },
  start() { if (running) return; running = true; last = performance.now(); renderer.setAnimationLoop(frame); },
  fps, live: () => live, look(yaw, pitch) { C.yaw = yaw; if (pitch != null) C.pitch = pitch; }, tp(x, z) { P.x = x; P.z = z; P.y = heightAt(x, z); },
  birches, grass: () => cover?.summary(), cover, ground, setAim(v) { aiming = !!v; }, setWeapon, LOOK,
  setHour(h) { state.time.hour = h; hourEl.value = h; clockEl.textContent = fmtClock(h); },
};
console.info('[demo] placed:', [...placed.keys()].join(', '), '| creatures:', dynamicRigs.map((d) => d.kind).join(', '), '| skipped (no real asset):', skipped.join(', ') || 'none');
setMsg('opening the field book...');
if (fps) await Promise.race([fps.ready, new Promise((r) => setTimeout(r, 15000))]).catch((e) => console.warn('[demo] ready', e)); // the title is up before the page is uncovered
// test only: the scripted jester fight (?shot&fpsdbg=bossrun, scripts/jestershot.mjs)
if (SHOT && fps && Q.get('fpsdbg') === 'bossrun') await (await import('../fps/enemies/jesterBoss-sim.js')).bossSim({ Q, fps, P, C, state, camera, canvas, shadows: W.visual.shadows, step: stepWorld,
  draw: (gun) => { updateEnv(state.time.hour); mm.update(0, tNow); demoLights(); R.draw(1 / 60); if (gun) fps.drawViewmodel(); } });
// test only: films of the Noonwife (scripts/nwfilm.sh)
if (SHOT && fps && live && Q.has('nwfilm')) await (await import('./nwfilm.js')).nwfilm({ list: Q.get('nwfilm').split(','), shadows: W.visual.shadows, lights: scene, fps, live, P, C, state, bus, ground, camera, canvas, renderer, step: stepWorld,
  draw: (gun) => { updateEnv(state.time.hour); mm.update(0, tNow); demoLights(); R.draw(1 / 60); if (gun) fps.drawViewmodel(); } });
$('load').style.opacity = 0; setTimeout(() => { $('load').remove(); shotArmed = true; }, 1000);
