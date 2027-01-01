/**
 * Small props the quest dresses the world with: the camp fire and the looks of the hidden caches. No lights of their own, no shadow casters.
 * Meshes and baked maps come from tools/props/build_props.py (public/assets/props). Each prop seats itself on the ground slope and lays its own
 * contact shadow as soon as the quest has placed it.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGround } from '../demo/ground.js';
import { buildLayout } from '../demo/dressing.js';
import { patchStandard } from '../world/shaderlib.js';
import { STONE_DAWN } from '../demo/grass.js';
import { stoneLib } from '../demo/stones.js'; // STONES
import { ASSET_BASE } from '../core/config.js';

const DIR = `${ASSET_BASE}props/`;
const UP = new THREE.Vector3(0, 1, 0);

/* ------------------------------------------------------------------ assets (fetched once, at import) */
const browser = typeof window !== 'undefined';
const texLoader = browser ? new THREE.TextureLoader() : null, gltfLoader = browser ? new GLTFLoader() : null;
const tex = (name, srgb) => { const t = texLoader.load(`${DIR}${name}.jpg`); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
const mats = {};
function material(name, o = {}) {
  if (mats[name]) return mats[name];
  const orm = tex(`${name}_orm`, false);
  const m = new THREE.MeshStandardMaterial({ map: tex(`${name}_albedo`, true), normalMap: tex(`${name}_normal`, false), normalScale: new THREE.Vector2(1, -1), aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, ...o });
  return (mats[name] = patchStandard(m, 'quest-prop', { fEnd: STONE_DAWN }));
}
const files = {};
const load = (name) => (files[name] ??= gltfLoader.loadAsync(`${DIR}${name}.glb`).then((g) => { const n = {}; g.scene.traverse((o) => { if (o.isMesh) n[o.name] = o; }); return n; }));
if (browser) for (const n of ['campfire', 'satchel', 'tin', 'page']) load(n).catch((e) => console.warn('[props] ' + n + ' missing', e));
const part = (src, m) => { const k = new THREE.Mesh(src.geometry, m); k.receiveShadow = true; k.position.copy(src.position); k.quaternion.copy(src.quaternion); k.scale.copy(src.scale); return k; };

/* ------------------------------------------------------------------ the ground */
let ground = null;
function heightAt(x, z) {
  if (!ground) { ground = createGround(); ground.setSculpt(buildLayout().sculpt); }
  return ground.height(x, z);
}
/** world x/z of a point given in the prop's own (yawed) frame */
const toWorld = (g, x, z) => { const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y); return [g.position.x + x * c + z * s, g.position.z - x * s + z * c]; };
const lift = (g, x, z) => heightAt(...toWorld(g, x, z)) - g.position.y;
/** turn `obj` (a child of g) so that its up follows the ground under g */
function tilt(g, obj, e = 0.3) {
  const { x, z } = g.position, n = new THREE.Vector3(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
  const yaw = new THREE.Quaternion().setFromAxisAngle(UP, g.rotation.y);
  obj.quaternion.copy(yaw).invert().multiply(new THREE.Quaternion().setFromUnitVectors(UP, n)).multiply(yaw);
}

/** run fn whenever the prop has been moved or turned (the quest places it after creating it) */
function onPlaced(g, fn) {
  let key = '';
  const base = g.updateMatrixWorld;
  g.updateMatrixWorld = function (force) {
    const k = `${g.position.x},${g.position.y},${g.position.z},${g.rotation.y}`;
    if (k !== key) { key = k; fn(); }
    base.call(this, force);
  };
  return () => { key = ''; };
}

const canvasTex = (size, draw) => { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const radial = (size, stops) => canvasTex(size, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); for (const [at, col] of stops) r.addColorStop(at, col); g.fillStyle = r; g.fillRect(0, 0, s, s); });

/* ------------------------------------------------------------------ contact shadow draped over the ground */
const shadeTex = {};
function contact(rx, rz, color = 'rgba(30,20,10,', op = 0.62, ragged = 0) {
  const key = color + op + ragged;
  shadeTex[key] ??= canvasTex(128, (g, s) => {
    const r = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    r.addColorStop(0, color + op + ')'); r.addColorStop(0.55, color + op * 0.6 + ')'); r.addColorStop(1, color + '0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = 'destination-out';
    let a = 77; const rnd = () => ((a = (a * 48271) % 2147483647) / 2147483647);
    for (let i = 0; i < ragged; i++) { const an = rnd() * 6.283, d = 30 + rnd() * 34; const gr = g.createRadialGradient(64 + Math.cos(an) * d, 64 + Math.sin(an) * d, 0, 64 + Math.cos(an) * d, 64 + Math.sin(an) * d, 3 + rnd() * 9); gr.addColorStop(0, `rgba(0,0,0,${0.3 + rnd() * 0.5})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }
  });
  const geo = new THREE.PlaneGeometry(rx * 2, rz * 2, 14, 14); geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: shadeTex[key], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.renderOrder = 1;
  m.userData.drape = (g, ox = 0, oz = 0) => { const p = geo.attributes.position, b = m.userData.base ??= Float32Array.from(p.array); for (let i = 0; i < p.count; i++) { const x = b[i * 3] + ox, z = b[i * 3 + 2] + oz; p.setXYZ(i, x, lift(g, x, z) + 0.014, z); } p.needsUpdate = true; geo.computeBoundingSphere(); };
  return m;
}

/* ------------------------------------------------------------------ flames: layered camera-facing tongues, licking and eroding upward.
   STONES: premultiplied "over" blending, not additive: in noon light additive flames washed into one orange blob. */
const FLAME_VS = `varying vec2 vUv; uniform float wide, tall, t, seed, lift;
void main(){
  vUv = uv;
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 side = normalize(cross(up, -normalize(c.xyz)));
  float y = position.y;
  float sway = (sin(t * 3.1 + seed * 7.0 - y * 4.0) * 0.6 + sin(t * 5.7 + seed * 3.0 - y * 9.0) * 0.4) * wide * 0.28 * y;
  c.xyz += side * (position.x * wide + sway) + up * (y * tall + lift);
  c.xyz += -normalize(c.xyz) * 0.10;
  gl_Position = projectionMatrix * c;
}`;
const FLAME_FS = `varying vec2 vUv; uniform float t, k, seed, power;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  float y = vUv.y;
  float n1 = n(vec2(vUv.x * 3.0 + seed * 9.0, y * 3.0 - t * 2.4)), n2 = n(vec2(vUv.x * 7.0 + seed * 4.0, y * 7.0 - t * 4.6));
  float x = (vUv.x - 0.5) * 2.0 + (n1 - 0.5) * 1.25 * y + (n2 - 0.5) * 0.45;
  float hw = 0.9 * sqrt(smoothstep(0.0, 0.25, y + 0.03)) * pow(max(1.0 - y, 0.0), 1.15);
  float body = 1.0 - smoothstep(hw * 0.12, hw * 1.25 + 0.04, abs(x));                  // wide soft flank: no cut-out teardrop
  float torn = smoothstep(y * 1.05 - 0.22, y * 1.05 + 0.02, n1 * 0.55 + n2 * 0.5);     // holes and loose licks toward the tip
  float a = body * torn * smoothstep(0.0, 0.07, y);
  float heat = clamp((1.0 - y * 1.5) * (1.0 - abs(x) / (hw + 0.001) * 0.8) + (n2 - 0.5) * 0.35, 0.0, 1.0);
  vec3 col = mix(vec3(0.55, 0.045, 0.004), vec3(1.15, 0.30, 0.012), smoothstep(0.02, 0.38, heat));
  col = mix(col, vec3(1.45, 0.82, 0.16), smoothstep(0.38, 0.70, heat));
  col = mix(col, vec3(1.6, 1.38, 0.75), smoothstep(0.72, 0.95, heat));
  a *= k * power * (1.0 - 0.7 * smoothstep(0.22, 0.95, y)) * (0.7 + 0.6 * n2);      // thin, broken, see-through top
  gl_FragColor = vec4(col * a, a * (1.0 - 0.45 * heat));
}`;
const flameGeo = (() => { const g = new THREE.PlaneGeometry(1, 1, 1, 8); g.translate(0, 0.5, 0); return g; })();
function tongue(x, z, y, wide, tall, seed, power) {
  const u = { t: { value: 0 }, k: { value: 1 }, seed: { value: seed }, power: { value: power }, wide: { value: wide }, tall: { value: tall }, lift: { value: 0 } };
  const m = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  m.position.set(x, y, z); m.frustumCulled = false; m.renderOrder = 3; m.userData = { u, tall };
  return m;
}

/** The stone ring, charred branches and ash are always there; flame, glowing coals, embers and smoke only while it burns. */
export function createCampfire(scene, x, y, z) {
  const root = new THREE.Group(); root.position.set(x, y, z); scene.add(root);
  const scorch = contact(1.0, 1.0, 'rgba(34,24,14,', 0.72, 90); root.add(scorch);
  const body = new THREE.Group(); root.add(body);
  let coreMat = null;
  const stones = [];
  const reseat = onPlaced(root, () => {
    scorch.userData.drape(root);
    for (const s of stones) s.position.y = s.userData.h + lift(root, s.position.x, s.position.z);
    const core = body.children[0]; if (core) tilt(root, body);
  });
  load('campfire').then((n) => {
    coreMat = material('core', { emissive: 0xffffff, emissiveMap: tex('core_emis', true), emissiveIntensity: 0 });
    body.add(part(n.core, coreMat));
    const lib = stoneLib(); // STONES: the ring is built from the map's stone family
    if (lib) {
      for (let i = 0; i < 11; i++) {
        const a = i / 11 * 6.283 + Math.sin(i * 7.1) * 0.12, g = lib.geo[['s0', 's1', 's3', 's5', 's2'][i % 5] + '_l1'].clone();
        g.computeBoundingBox(); const b = g.boundingBox, w = 0.23 + 0.07 * Math.abs(Math.sin(i * 3.7));
        g.scale(w / (b.max.x - b.min.x), (0.12 + 0.05 * Math.abs(Math.sin(i * 5.3))) / (b.max.y - b.min.y), w * 0.78 / (b.max.z - b.min.z));
        g.setAttribute('aAg', new THREE.BufferAttribute(Float32Array.from(g.attributes.position.array.filter((_, j) => j % 3 === 1), (v) => v + 0.05), 1));
        const s = new THREE.Mesh(g, lib.mats.stones); s.position.set(Math.cos(a) * 0.56, -0.025, Math.sin(a) * 0.56); s.rotation.y = -a + Math.PI / 2 + Math.sin(i * 2.3) * 0.25; s.userData.h = -0.025; stones.push(s); root.add(s);
      }
    } else for (let i = 0; n['stone' + i]; i++) { const s = part(n['stone' + i], material('stones')); s.userData.h = s.position.y; stones.push(s); root.add(s); }
    reseat();
  });

  const flames = new THREE.Group();
  flames.add( // outer low tongues round the logs, taller ones in the middle, a pale heart
    tongue(-0.17, -0.02, 0.05, 0.17, 0.34, 0.11, 0.92), tongue(0.18, 0.05, 0.05, 0.16, 0.30, 0.63, 0.92), tongue(0.02, -0.17, 0.05, 0.15, 0.36, 0.37, 0.92),
    tongue(-0.06, 0.16, 0.05, 0.17, 0.32, 0.81, 0.92), tongue(-0.06, 0.01, 0.07, 0.25, 0.70, 0.23, 0.95), tongue(0.08, -0.03, 0.07, 0.21, 0.56, 0.52, 0.95),
    tongue(0.01, 0.06, 0.07, 0.18, 0.46, 0.92, 0.95), tongue(0.0, 0.0, 0.06, 0.20, 0.30, 0.44, 0.85),
  );
  const spark = radial(32, [[0, 'rgba(255,235,180,1)'], [0.4, 'rgba(255,140,40,.85)'], [1, 'rgba(255,90,0,0)']]);
  const haze = radial(64, [[0, 'rgba(128,120,112,.55)'], [0.45, 'rgba(140,132,124,.22)'], [1, 'rgba(150,142,134,0)']]);
  const sprite = (map, blending) => new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending, toneMapped: false }));
  const embers = Array.from({ length: 18 }, () => sprite(spark, THREE.AdditiveBlending)), smoke = Array.from({ length: 16 }, () => sprite(haze, THREE.NormalBlending));
  // ember bed between the logs: a few dozen glowing crumbs and the warm breath over them
  const bedTex = canvasTex(128, (g) => {
    let a = 31; const rnd = () => ((a = (a * 48271) % 2147483647) / 2147483647);
    const dot = (x, y, r, c0, c1) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c0); q.addColorStop(1, c1); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
    dot(64, 64, 62, 'rgba(255,90,10,.5)', 'rgba(255,60,0,0)');
    for (let i = 0; i < 90; i++) { const t = rnd() * 6.283, d = Math.sqrt(rnd()) * 40; dot(64 + Math.cos(t) * d, 64 + Math.sin(t) * d, 1.5 + rnd() * 4.5, rnd() < 0.3 ? 'rgba(255,215,120,1)' : 'rgba(255,110,20,.95)', 'rgba(200,40,0,0)'); }
  });
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: bedTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  bed.position.y = 0.065; bed.renderOrder = 2;
  root.add(bed, flames, ...embers, ...smoke);
  const api = { // CAMP: posed once at creation (end of this function): un-posed, all 34 sprites sat at the origin at 1 m each and read as a solid orange dome
    root,
    update(k, t) {
      const lit = k > 0.02; flames.visible = lit; bed.visible = lit; bed.material.opacity = k * (0.72 + 0.18 * Math.sin(t * 3.7) + 0.1 * Math.sin(t * 8.9));
      if (coreMat) coreMat.emissiveIntensity = lit ? k * (1.7 + 0.4 * Math.sin(t * 2.3) + 0.2 * Math.sin(t * 7.1)) : 0;
      for (let i = 0; i < flames.children.length; i++) { const f = flames.children[i], u = f.userData.u; u.t.value = t * (1 + i * 0.04); u.k.value = k; u.tall.value = f.userData.tall * (1 + 0.17 * Math.sin(t * (5.3 + i * 0.7) + i * 2.1) + 0.1 * Math.sin(t * 12.7 + i)); }
      for (let i = 0; i < embers.length; i++) { const s = embers[i], p = (t * (0.22 + (i % 5) * 0.07) + i * 0.37) % 1; s.visible = lit; s.position.set(Math.sin(i * 9 + t * 1.7 + p * 4) * (0.05 + p * 0.22) + p * p * 0.3, 0.2 + p * (0.9 + (i % 3) * 0.45), Math.cos(i * 5 + t * 1.3 + p * 3) * (0.05 + p * 0.22)); s.scale.setScalar(0.024 * (1 - p * 0.6)); s.material.opacity = k * (1 - p) * (0.7 + 0.3 * Math.sin(t * 20 + i)); }
      for (let i = 0; i < smoke.length; i++) { const s = smoke[i], p = (t * 0.085 + i / smoke.length) % 1; s.visible = lit; s.position.set(p * p * 0.9 + Math.sin(i * 3 + t * 0.5 + p * 5) * 0.09 * (0.3 + p), 0.62 + p * 2.7, p * p * 0.3 + Math.cos(i * 2 + p * 6) * 0.08 * p); s.scale.setScalar(0.13 + p * 0.75); s.material.opacity = k * 0.46 * Math.sin(Math.min(1, p * 1.6) * Math.PI / 2) * (1 - p); }
    },
  };
  api.update(1, 0);
  return api;
}

/** A hidden cache in one of three looks: 0 a surveyor's satchel, 1 a tin, 2 a loose page weighted by a stone. About half a metre. */
export function createCache(kind) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  if (kind === 0 || kind === 1) {
    const name = kind === 0 ? 'satchel' : 'tin';
    const shade = kind === 0 ? contact(0.38, 0.27) : contact(0.25, 0.25); g.add(shade);
    const reseat = onPlaced(g, () => { shade.userData.drape(g); tilt(g, body, 0.2); });
    load(name).then((n) => {
      const m = part(Object.values(n)[0], material(name));
      if (kind === 0) m.rotateY(Math.PI); // buckles to the front
      if (kind === 1) m.scale.multiplyScalar(1.18);
      m.position.y -= kind === 0 ? 0.012 : 0.01; // settled into the soil
      if (kind === 1) m.rotateZ(-0.07);
      body.add(m); reseat();
    });
  } else {
    const shade = contact(0.21, 0.26, 'rgba(30,20,10,', 0.45), under = contact(0.14, 0.13); g.add(shade, under);
    let sheet = null, stone = null;
    const reseat = onPlaced(g, () => {
      shade.userData.drape(g); under.userData.drape(g, 0.035, 0.13);
      if (!sheet) return;
      const p = sheet.geometry.attributes.position, b = sheet.userData.base;
      for (let i = 0; i < p.count; i++) p.setY(i, b[i * 3 + 1] + lift(g, b[i * 3], b[i * 3 + 2]) + 0.013);
      p.needsUpdate = true; sheet.geometry.computeVertexNormals(); sheet.geometry.computeBoundingSphere();
      stone.position.y = lift(g, stone.position.x, stone.position.z) + 0.035;
    });
    Promise.all([load('page'), load('campfire')]).then(([pg, fire]) => {
      sheet = new THREE.Mesh(pg.page.geometry.clone(), material('page', { side: THREE.DoubleSide })); sheet.receiveShadow = true;
      sheet.geometry.scale(1.15, 1, 1.15);
      sheet.userData.base = Float32Array.from(sheet.geometry.attributes.position.array);
      stone = part(fire.pstone, material('stones')); stone.position.set(0.035, 0, 0.13); // weighs down the lower end; the far corner curls free
      body.add(sheet, stone); reseat();
    });
  }
  return g;
}
