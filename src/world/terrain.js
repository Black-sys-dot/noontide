import * as THREE from 'three';
import { patchStandard, U, SRGB } from './shaderlib.js';
import { tileIndices, TILE_N } from './terrainData.js';
import { HILLFIGURE } from './sites.js';
import { ASSET_BASE } from '../core/config.js';

/**
 * Quadtree terrain. Root 3072 m (48 m leaves, 32x32 quads => 1.5 m near the player). A node splits when the camera is within KS * size of it.
 * Tiles bake in workers (jobs.js); a leaf that is not ready yet is covered by whatever cached ancestor/descendants exist (no holes after init).
 * Seams: 1-quad skirts + vertex-shader geomorph (per-vertex coarse-height delta, blended by camera distance).
 * Material: patched MeshStandardMaterial - biome splat (steppe/wood floor/chalk/lane), triplanar chalk on steep slopes, macro variation,
 * analytic detail normals, far-field wheat sea (moving wave bands), carved procedural sun-giant hill-figure, optional KTX2/PNG textures.
 */
const L0 = 48, ROOT_L = 6, ROOT = L0 * 64, KS = 1.1, KS_SPLIT = 1.04, KS_MERGE = 1.24;
const key = (L, i, j) => L + ':' + i + ':' + j;

const TERRAIN_GLSL_FUNCS = /* glsl */`
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
/* Sun-giant skeleton in figure units (1 = 80 m, +y = south/down-slope). Returns distance to the nearest carved line (pupil is filled). */
float figureDist(vec2 p){
  float r = length(p); float d = r - 0.055;
  d = min(d, abs(r - 0.125)); d = min(d, abs(r - 0.2));
  float sector = 6.2831853 / 24.0; float a = atan(p.y, p.x); float ai = floor(a / sector + 0.5); float la = a - ai * sector;
  vec2 q = vec2(cos(la), sin(la)) * r; float len = mod(ai + 24.0, 2.0) < 0.5 ? 0.31 : 0.265;
  d = min(d, sdSeg(q, vec2(0.225, 0.0), vec2(len, 0.0)));
  vec2 s = vec2(abs(p.x), p.y); float b = 9.0;
  b = min(b, sdSeg(s, vec2(0.0, -0.33), vec2(0.30, -0.33)));
  b = min(b, sdSeg(s, vec2(0.0, -0.33), vec2(0.0, -0.50)));
  b = min(b, sdSeg(s, vec2(0.30, -0.33), vec2(0.58, -0.52)));
  b = min(b, sdSeg(s, vec2(0.58, -0.52), vec2(0.74, -0.86)));
  b = min(b, abs(length(s - vec2(0.74, -0.92)) - 0.055));
  b = min(b, sdSeg(s, vec2(0.30, -0.33), vec2(0.22, 0.30)));
  b = min(b, sdSeg(s, vec2(0.0, 0.30), vec2(0.22, 0.30)));
  b = min(b, sdSeg(s, vec2(0.22, 0.30), vec2(0.30, 0.92)));
  b = min(b, sdSeg(s, vec2(0.05, 0.30), vec2(0.10, 0.92)));
  b = min(b, sdSeg(s, vec2(0.10, 0.92), vec2(0.30, 0.92)));
  vec2 hp = p - vec2(0.0, -0.63); float hr = length(hp);
  b = min(b, abs(hr - 0.13));
  float ha = atan(hp.x, -hp.y); float hs = 6.2831853 / 14.0; float hi = floor(ha / hs + 0.5); float hl = ha - hi * hs;
  if (hp.y < 0.02) b = min(b, sdSeg(vec2(sin(hl), cos(hl)) * hr, vec2(0.0, 0.16), vec2(0.0, 0.235)));
  return min(d, b * 0.8);
}
vec3 texTint(vec3 base, vec3 tx){ return tx * (dot(base, vec3(0.3333)) / max(dot(tx, vec3(0.3333)), 0.06)); }
/* Stochastic (triangle-grid) tiling: 3 randomly offset taps blended on a skewed grid => no visible repetition (Mikkelsen hex-tiling). */
vec2 sHash(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
vec4 stoch(sampler2D s, vec2 uv){
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec2 sk = mat2(1.0, 0.0, -0.57735027, 1.15470054) * uv * 3.4641016;
  vec2 b = floor(sk); vec3 t = vec3(fract(sk), 0.0); t.z = 1.0 - t.x - t.y;
  vec3 w; vec2 c0, c1, c2;
  if (t.z > 0.0) { w = vec3(t.z, t.y, t.x); c0 = b; c1 = b + vec2(0.0, 1.0); c2 = b + vec2(1.0, 0.0); }
  else { w = vec3(-t.z, 1.0 - t.y, 1.0 - t.x); c0 = b + vec2(1.0, 1.0); c1 = b + vec2(1.0, 0.0); c2 = b + vec2(0.0, 1.0); }
  // a tap that would add under 4% is not fetched (most pixels sit well inside one cell): about half the reads, same picture
  w = pow(w, vec3(6.0)); w /= (w.x + w.y + w.z);
  w = max(w - 0.04, 0.0); w /= (w.x + w.y + w.z);
  vec4 r = vec4(0.0);
  if (w.x > 0.0) r += textureGrad(s, uv + sHash(c0), dx, dy) * w.x;
  if (w.y > 0.0) r += textureGrad(s, uv + sHash(c1), dx, dy) * w.y;
  if (w.z > 0.0) r += textureGrad(s, uv + sHash(c2), dx, dy) * w.z;
  return r;
}
vec3 texAvg(sampler2D s){ return max(textureLod(s, vec2(0.5), 9.0).rgb, vec3(0.04)); }
vec3 detailMul(vec3 tx, vec3 avg, float k){ return mix(vec3(1.0), clamp(tx / avg, vec3(0.35), vec3(1.9)), k); }
`;

const VHEAD = 'attribute vec4 aBiome; attribute vec2 aMorph; varying vec4 vBiome; varying vec3 vNrmW;\n';
const VBEGIN = /* glsl */`
vec3 transformed = vec3(position);
{ vec3 wpm = (modelMatrix * vec4(position, 1.0)).xyz; float dv = length(wpm.xz - cameraPosition.xz); float mf = smoothstep(0.72, 1.0, dv / aMorph.y); transformed.y += aMorph.x * mf; }
vBiome = aBiome; vNrmW = normal;
`;

const FHEAD = /* glsl */`
varying vec4 vBiome; varying vec3 vNrmW;
uniform sampler2D uTexSoil; uniform sampler2D uTexChalk; uniform sampler2D uTexFloor; uniform sampler2D uTexFig; uniform sampler2D uTexSoilN; uniform sampler2D uTexChalkN;
uniform vec4 uTexMix;   // soil, chalk, floor, figure-texture
uniform vec4 uFig;      // x, z, half size, unused
${TERRAIN_GLSL_FUNCS}
`;

const FCOLOR = /* glsl */`
vec3 t_n = normalize(vNrmW);
vec2 t_p = vWPos.xz;
float t_dist = length(vWPos - cameraPosition);
float t_slope = 1.0 - t_n.y;
float t_wood = vBiome.x, t_ridge = vBiome.y, t_lane = vBiome.z, t_wheat = vBiome.w;
float t_m1 = vn(t_p * 0.0021), t_m2 = fbm2(t_p * 0.0085 + 11.0), t_m3 = vn(t_p * 0.047 + 3.0);
float t_f1 = vn(t_p * 1.6 + t_m2 * 4.0), t_f2 = vn(t_p * 6.3);
float t_fd = 1.0 - smoothstep(30.0, 140.0, t_dist);

vec3 t_soil = mix(SRGB(184.,140.,74.), SRGB(150.,118.,62.), t_m2);
vec3 t_dry = mix(SRGB(214.,180.,92.), SRGB(236.,214.,142.), smoothstep(0.25, 0.75, t_m1));
vec3 t_steppe = mix(t_soil, t_dry, 0.35 + 0.55 * smoothstep(0.2, 0.8, t_f1 * 0.6 + t_m3 * 0.4));
t_steppe *= 0.9 + 0.2 * t_f2 * t_fd + 0.1 * (1.0 - t_fd);
vec3 t_soilN = vec3(0.0);
if (uTexMix.x > 0.0) {
  vec3 tx = stoch(uTexSoil, t_p * 0.21).rgb;
  vec3 txB = stoch(uTexSoil, t_p * 0.047 + 3.7).rgb;                       // second, larger scale: breaks the 5 m rhythm
  t_steppe *= detailMul(tx, texAvg(uTexSoil), 0.95) * detailMul(txB, texAvg(uTexSoil), 0.45);
  t_soilN = stoch(uTexSoilN, t_p * 0.21).xyz * 2.0 - 1.0;
}

vec3 t_floor = mix(SRGB(88.,70.,40.), SRGB(140.,112.,62.), t_f1);
if (t_wood > 0.12) {   // the floor of the wood is mixed in only there
t_floor = mix(t_floor, SRGB(190.,160.,84.), smoothstep(0.62, 0.8, fbm2(t_p * 0.18)) * 0.7);
t_floor = mix(t_floor, SRGB(98.,108.,54.), smoothstep(0.66, 0.8, fbm2(t_p * 0.07 + 5.0)) * 0.5);
}
t_floor *= 0.85 + 0.3 * t_f2 * t_fd;
t_floor = mix(t_floor, SRGB(222.,216.,198.), step(0.972, h12(floor(t_p * 9.0))) * t_fd * 0.6);
if (uTexMix.z > 0.0 && t_wood > 0.12) t_floor *= detailMul(stoch(uTexFloor, t_p * 0.23).rgb, texAvg(uTexFloor), 0.95);

vec3 t_turf = mix(SRGB(142.,134.,68.), SRGB(200.,176.,96.), t_m1) * (0.92 + 0.16 * t_f1);
vec3 t_b = pow(abs(t_n), vec3(5.0)); t_b /= (t_b.x + t_b.y + t_b.z);
float t_cx = fbm2(vec2(vWPos.z * 0.22, vWPos.y * 0.9)), t_cy = fbm2(vWPos.xz * 0.35), t_cz = fbm2(vec2(vWPos.x * 0.22, vWPos.y * 0.9));
float t_cn = t_cx * t_b.x + t_cy * t_b.y + t_cz * t_b.z;
vec3 t_chalk = mix(SRGB(214.,209.,194.), SRGB(236.,232.,222.), smoothstep(0.3, 0.8, t_cn));
t_chalk *= 0.93 + 0.07 * sin(vWPos.y * 2.3 + t_cn * 5.0);
t_chalk = mix(t_chalk, SRGB(92.,90.,84.), smoothstep(0.9, 0.97, sin(vWPos.y * 1.15 + t_cx * 3.0)) * 0.5);
t_chalk *= mix(vec3(0.8, 0.9, 0.93), vec3(1.0), smoothstep(0.2, 0.6, t_cn));
vec3 t_chN = vec3(0.0);
if (uTexMix.y > 0.0) {
  vec3 tx = texture2D(uTexChalk, vWPos.zy * 0.22).rgb * t_b.x + texture2D(uTexChalk, vWPos.xz * 0.22 + vec2(0.37, 0.61)).rgb * t_b.y + texture2D(uTexChalk, vWPos.xy * 0.22 + vec2(0.71, 0.13)).rgb * t_b.z;
  vec3 txB = texture2D(uTexChalk, (vWPos.xz + vWPos.y) * 0.051).rgb;
  t_chalk *= detailMul(tx, texAvg(uTexChalk), 0.9) * detailMul(txB, texAvg(uTexChalk), 0.4);
  vec2 cuv = t_b.y > 0.5 ? vWPos.xz : (t_b.x > t_b.z ? vWPos.zy : vWPos.xy);
  t_chN = texture2D(uTexChalkN, cuv * 0.22).xyz * 2.0 - 1.0;
}
float t_reveal = smoothstep(0.11, 0.2, t_slope + (t_m2 - 0.5) * 0.07);
t_reveal = max(t_reveal, smoothstep(0.6, 0.7, fbm2(t_p * 0.045 + 8.0)) * 0.5 * smoothstep(0.1, 0.5, t_ridge));
vec3 t_ridgeC = mix(t_turf, t_chalk, t_reveal);

float t_wf = smoothstep(55.0, 125.0, t_dist);
float t_sw = t_wf > 0.0 && t_wheat > 0.0 ? swell(t_p) : 0.5;   // only the far wheat sea shows it
vec3 t_wh = mix(SRGB(205.,166.,70.), SRGB(240.,222.,152.), clamp(t_f1 * 0.8 + t_sw * 0.7 - 0.15, 0.0, 1.0));
float t_str = vn(vec2(dot(t_p, vec2(-uWind.y, uWind.x)) * 1.15, dot(t_p, uWind.xy) * 0.09));
t_wh *= (0.8 + 0.3 * t_str) * (0.86 + 0.26 * t_sw);

vec3 t_alb = t_steppe;
t_alb *= mix(1.0, 0.62, t_wheat * (1.0 - t_wf));
t_alb = mix(t_alb, t_wh, clamp(t_wheat * 1.4, 0.0, 1.0) * t_wf);
t_alb = mix(t_alb, t_floor, smoothstep(0.12, 0.55, t_wood));
t_alb = mix(t_alb, t_ridgeC, smoothstep(0.04, 0.4, t_ridge));
t_alb = mix(t_alb, mix(SRGB(196.,170.,106.), SRGB(222.,200.,140.), t_f1), t_lane * 0.85);

// hill-figure carved into the chalk
vec2 t_fp = (t_p - uFig.xy) / uFig.z;
float t_faa = fwidth(t_fp.x) + fwidth(t_fp.y);
float t_fig = 0.0;
if (abs(t_fp.x) < 1.15 && abs(t_fp.y) < 1.15) {
  if (uTexMix.w > 0.5) { vec4 ft = texture2D(uTexFig, t_fp * 0.5 + 0.5); t_fig = ft.a < 0.99 ? ft.a : dot(ft.rgb, vec3(0.333)); }
  else { float fw = (0.9 + t_dist * 0.0028) / uFig.z; float fd = figureDist(t_fp); t_fig = 1.0 - smoothstep(fw - t_faa, fw + t_faa, fd); }
}
t_alb = mix(t_alb, SRGB(238.,234.,224.) * 0.96, t_fig * 0.95);
t_alb = min(t_alb, vec3(0.78));
diffuseColor.rgb = t_alb;
float t_rough = mix(0.95, 0.86, t_reveal * smoothstep(0.04, 0.4, t_ridge)); t_rough = mix(t_rough, 0.78, clamp(t_wheat, 0.0, 1.0) * t_wf);
`;

const FNORMAL = /* glsl */`
{
  float nfade = 1.0 - smoothstep(25.0, 130.0, t_dist);
  vec3 g1 = vnd(t_p * 1.35 + 7.0), g2 = vnd(t_p * 0.31);
  vec3 nd = vec3(0.0);
  nd.xz -= g1.yz * 0.1 * nfade + g2.yz * 0.05 * (1.0 - smoothstep(60.0, 300.0, t_dist));
  nd.xz -= t_soilN.xy * 0.55 * (1.0 - t_reveal) * (1.0 - smoothstep(18.0, 70.0, t_dist)) * uTexMix.x;
  nd.xz -= t_chN.xy * 0.5 * t_reveal * (1.0 - smoothstep(25.0, 110.0, t_dist)) * uTexMix.y;
  nd.y += cos(vWPos.y * 2.3 + t_cn * 5.0) * 0.07 * t_reveal * smoothstep(0.1, 0.25, t_slope) * (1.0 - smoothstep(60.0, 400.0, t_dist));
  normal = normalize(normal + (viewMatrix * vec4(nd, 0.0)).xyz);
}
`;

export class Terrain {
  constructor(ctx, jobs) {
    this.ctx = ctx; this.jobs = jobs; this.group = new THREE.Group(); this.group.name = 'terrain';
    this.tiles = new Map(); this.visible = []; this.splitNodes = new Set(); this.dirty = true; this.last = new THREE.Vector3(1e9, 0, 0); this.viewDist = 600; this.inflight = 0; this.maxInflight = 3;
    this._frustum = new THREE.Frustum(); this._projMat = new THREE.Matrix4(); this._sph = new THREE.Sphere();
    this.index = new THREE.BufferAttribute(tileIndices(TILE_N), 1);
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
    this.texU = { uTexSoil: { value: white }, uTexChalk: { value: white }, uTexFloor: { value: white }, uTexFig: { value: white }, uTexSoilN: { value: white }, uTexChalkN: { value: white }, uTexMix: { value: new THREE.Vector4() }, uFig: { value: new THREE.Vector4(HILLFIGURE.x, HILLFIGURE.z, HILLFIGURE.size / 2, 0) } };
    this.material = patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }), 'terrain', {
      vHead: VHEAD, vBegin: VBEGIN, fHead: FHEAD, fColor: FCOLOR, fRough: 'float roughnessFactor = t_rough;', fNormal: FNORMAL, extraUniforms: this.texU,
    });
    this.stats = { tiles: 0, activeTiles: 0, tris: 0, built: 0 };
  }

  /** Optional ground textures: tex_steppe_ground, tex_chalk, tex_forest_floor, decal_sun_giant_hillfigure. Silent when absent. */
  async loadTextures() {
    const ctx = this.ctx, probe = async (url) => { try { const r = await fetch(url, { method: 'HEAD' }); return r.ok && !(r.headers.get('content-type') || '').includes('text/html'); } catch (e) { return false; } };
    const png = async (url, srgb) => {
      try { if (!(await probe(url))) return null; const t = await new THREE.TextureLoader().loadAsync(url); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t; } catch (e) { return null; }
    };
    // Modal PBR sets: <id>/<id>_albedo_1024.png + <id>_normal_1024.png (seamless, stochastic-tiled in the shader). Falls back to <id>/<id>.png.
    const get = async (id, wantN) => {
      const base = `${ASSET_BASE}${id}/${id}`;
      let a = await png(`${base}_albedo_1024.png`, true); if (!a) a = await png(`${base}.png`, true);
      const n = a && wantN ? await png(`${base}_normal_1024.png`, false) : null;
      return { a, n };
    };
    const m = this.texU.uTexMix.value;
    const [soil, chalk, flo] = await Promise.all([get('tex_steppe_ground', true), get('tex_chalk', true), get('tex_forest_floor', false)]);
    if (soil.a) { this.texU.uTexSoil.value = soil.a; m.x = 1; if (soil.n) this.texU.uTexSoilN.value = soil.n; }
    if (chalk.a) { this.texU.uTexChalk.value = chalk.a; m.y = 1; if (chalk.n) this.texU.uTexChalkN.value = chalk.n; }
    if (flo.a) { this.texU.uTexFloor.value = flo.a; m.z = 1; }
    this.material.needsUpdate = true;
    return { soil: !!soil.a, chalk: !!chalk.a, floor: !!flo.a, figure: false };
  }

  setQuality(s) { this.viewDist = s.viewDist; this.splitNodes.clear(); this.dirty = true; }

  _tile(L, i, j) {
    const k = key(L, i, j); let t = this.tiles.get(k);
    if (!t) { const size = L0 * (1 << L); t = { k, L, i, j, size, x0: -ROOT / 2 + i * size, z0: -ROOT / 2 + j * size, state: 0, mesh: null, used: 0, job: null }; this.tiles.set(k, t); }
    return t;
  }
  _request(t, prio) {
    if (t.state !== 0) return; t.state = 1; this.inflight++;
    t.job = this.jobs.run('tile', [t.x0, t.z0, t.size, TILE_N, t.size * 2 * KS_MERGE], prio);
    t.job.promise.then((d) => { this.inflight--; if (d) this._finish(t, d); else t.state = 0; }, (e) => { this.inflight--; t.state = 0; console.warn('[terrain] tile failed', e); });
  }
  _finish(t, d) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nrm, 3));
    g.setAttribute('aBiome', new THREE.BufferAttribute(d.bio, 4)); g.setAttribute('aMorph', new THREE.BufferAttribute(d.mor, 2)); g.setIndex(this.index);
    const s = t.size, cy = (d.minY + d.maxY) / 2; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(s / 2, cy, s / 2), Math.hypot(s / 2, s / 2, (d.maxY - d.minY) / 2) + 2);
    const m = new THREE.Mesh(g, this.material); m.position.set(t.x0, 0, t.z0); m.matrixAutoUpdate = false; m.updateMatrix(); m.visible = false; m.frustumCulled = true; m.receiveShadow = false; m.castShadow = false;
    m.renderOrder = 1;   // the costliest shader in the game: after grass, props and rocks, so what they hide is never shaded
    m.userData.tile = t; this.group.add(m); t.mesh = m; t.state = 2; t.minY = d.minY; t.maxY = d.maxY; this.dirty = true; this.stats.built++;
  }
  /** Walk the quadtree: returns true when the node's area is fully covered by ready tiles. */
  _walk(L, i, j, cam, out, depthOnly) {
    const size = L0 * (1 << L), x0 = -ROOT / 2 + i * size, z0 = -ROOT / 2 + j * size;
    const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + size)), dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + size)), bd = Math.hypot(dx, dz, cam.y * 0.5);
    if (bd > this.viewDist) return true;                                          // beyond view distance: nothing needed
    const nk = key(L, i, j);
    const splitK = this.splitNodes.has(nk) ? KS_MERGE : KS_SPLIT;
    if (L > 0 && bd < size * splitK) {
      this.splitNodes.add(nk);
      const mark = out.length; let ok = true; const kids = [];
      for (let c = 0; c < 4; c++) { const sub = []; const r = this._walk(L - 1, i * 2 + (c & 1), j * 2 + (c >> 1), cam, sub, depthOnly); ok = ok && r; kids.push(sub); }
      if (ok) { for (const s of kids) for (const t of s) out.push(t); return true; }
      const t = this._tile(L, i, j); this._request(t, L * 1000 - bd * 0.01 + 5000);   // parent as a fallback while children bake (lower priority than children)
      if (t.state === 2) { out.length = mark; out.push(t); t.used = this.time; return true; }
      for (const s of kids) for (const t2 of s) out.push(t2); return false;
    }
    this.splitNodes.delete(nk);
    const t = this._tile(L, i, j); t.used = this.time;
    if (t.state === 0) this._request(t, bd * 0.01 + (ROOT_L - L) * 0);
    if (t.state === 2) { out.push(t); return true; }
    return false;
  }
  /** Ensure the initial ring exists (await behind the loading screen). */
  async prime(cam, maxMs = 8000) {
    const t0 = performance.now(); this.time = 0;
    for (;;) {
      this.jobs.pump(30); const out = []; const ok = this._walk(ROOT_L, 0, 0, cam, out);
      if (ok || performance.now() - t0 > maxMs) { this._apply(out); this.last.copy(cam); return ok; }
      await new Promise((r) => setTimeout(r, 16));
    }
  }
  _cullVisible() {
    const cam = this.ctx?.camera;
    const hasCam = !!(cam && cam.projectionMatrix && cam.matrixWorldInverse);
    if (hasCam) {
      cam.updateMatrixWorld();
      this._projMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this._frustum.setFromProjectionMatrix(this._projMat);
    }
    let drawn = 0, tris = 0; const per = this.index.count / 3;
    for (const t of this.visible) {
      if (!t.mesh) continue;
      let vis = true;
      if (hasCam) {
        const bs = t.mesh.geometry.boundingSphere;
        this._sph.center.set(t.x0 + bs.center.x, bs.center.y, t.z0 + bs.center.z);
        this._sph.radius = bs.radius + 6;
        vis = this._frustum.intersectsSphere(this._sph);
      }
      t.mesh.visible = vis;
      if (vis) { drawn++; tris += per; }
    }
    this.stats.tiles = drawn; this.stats.activeTiles = this.visible.length; this.stats.tris = tris;
  }
  _apply(out) {
    for (const t of this.visible) if (t.mesh) t.mesh.visible = false;
    this.visible = out;
    this._cullVisible();
    this.dirty = false;
  }
  update(cam, dt, time) {
    this.time = time; this.jobs.pump(2.5);
    if (this.dirty || cam.distanceToSquared(this.last) > 9) {
      const out = []; this._walk(ROOT_L, 0, 0, cam, out); this._apply(out); this.last.copy(cam);
      if (this.tiles.size > 260) this._evict(time);
    } else {
      if (this.inflight > 0) this.dirty = true;
      this._cullVisible();
    }
  }
  _evict(time) {
    const arr = [...this.tiles.values()].filter((t) => t.state === 2 && time - t.used > 8).sort((a, b) => a.used - b.used);
    for (let k = 0; k < Math.min(arr.length, 40); k++) { const t = arr[k]; this.group.remove(t.mesh); t.mesh.geometry.dispose(); this.tiles.delete(t.k); }
  }
  /** Meshes currently drawn (for the shadow rig / stats). */
  get meshes() { return this.visible.map((t) => t.mesh); }
  dispose() { for (const t of this.tiles.values()) t.mesh?.geometry.dispose(); this.tiles.clear(); this.splitNodes.clear(); this.material.dispose(); }
}

/** 512^2 half-float heightmap over [-1024,1024) used by the heightfield-shadow march (async, yields between row batches). */
export async function buildHeightTexture(jobs) {
  const RES = 512, SIZE = 2048, X0 = -1024, rows = 64, data = new Uint16Array(RES * RES);
  const parts = []; for (let r = 0; r < RES; r += rows) parts.push(jobs.run('hmap', [X0, X0, SIZE, RES, r, r + rows], 9000 + r).promise.then((a) => { for (let k = 0; k < a.length; k++) data[r * RES + k] = THREE.DataUtils.toHalfFloat(a[k]); }));
  for (let n = 0; n < 400 && jobs.sync; n++) { jobs.pump(8); await new Promise((r) => setTimeout(r, 0)); if (jobs.load === 0) break; }
  await Promise.all(parts);
  let hMax = -1e4; for (let k = 0; k < data.length; k++) { const h = THREE.DataUtils.fromHalfFloat(data[k]); if (h > hMax) hMax = h; }
  U.uHMax.value = hMax + 1.0;
  const tex = new THREE.DataTexture(data, RES, RES, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true; tex.generateMipmaps = false;
  U.uHeightTex.value = tex; U.uHRect.value.set(X0, X0, 1 / SIZE, 1 / SIZE); // zw = 1/size for BOTH axes (w was 0: every height-shadow march sampled row 0 = the ridge crest -> whole terrain shadowed at medium/high)
  return tex;
}
