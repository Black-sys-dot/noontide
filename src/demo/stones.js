/**
 * The stone family of the map (tools/stones/build_stones.py, public/assets/stones): weathered chalk limestone for boulders, scatter,
 * rubble, cairns and the fallen sundial.
 * Meshes are geometry + UVs only; one albedo / normal / ORM atlas per set. A world-space triplanar grain keeps the big rocks crisp.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchStandard } from '../world/shaderlib.js';
import { STONE_DAWN } from './grass.js';
import { ASSET_LIGHT } from './lighting.js';
import { ASSET_BASE } from '../core/config.js';

const DIR = `${ASSET_BASE}stones/`;
const SETS = ['stones', 'cairn', 'fallen'];
let LIB = null;
/** the loaded family (null until loadStones has resolved): the camp fire takes its ring from it */
export const stoneLib = () => LIB;

const lightGLSL = () => /* glsl */`
{
  vec3 rN = inverseTransformDirection(normal, viewMatrix);
  float rf = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.62, 0.72, 1.0) * rf * (0.45 + 0.55 * clamp(rN.y * 0.5 + 0.5, 0.0, 1.0)) * 0.22;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * vec3(0.55, 0.42, 0.24) * clamp(0.75 - 0.5 * rN.y, 0.0, 1.0) * uSInfo.w * 0.25; // (ASSET_LIGHT already bounces warm: twice turned chalk orange)
}
` + ASSET_LIGHT + STONE_DAWN; // evaluated at load time: grass.js and dressing.js import each other round

/* grain at 30 cm and 2 m from the photoscanned rock (face-normal triplanar: nothing stretches at any size), soil-dark foot */
const grain = (k) => /* glsl */`
{
  vec3 sw = abs(cross(dFdx(vWPos), dFdy(vWPos))); sw /= max(max(sw.x, sw.y), max(sw.z, 1e-20)); sw *= sw * sw; sw /= max(sw.x + sw.y + sw.z, 1e-4);   // (never NaN: one bad pixel blacks the frame through the bloom)
  float g1 = dot(texture(uGrain, vWPos.zy * 0.83).rgb * sw.x + texture(uGrain, vWPos.xz * 0.83).rgb * sw.y + texture(uGrain, vWPos.xy * 0.83).rgb * sw.z, vec3(0.333));
  float g2 = dot(texture(uGrain, vWPos.zy * 2.9).rgb * sw.x + texture(uGrain, vWPos.xz * 2.9).rgb * sw.y + texture(uGrain, vWPos.xy * 2.9).rgb * sw.z, vec3(0.333));
  float gm = max(dot(textureLod(uGrain, vec2(0.5), 20.0).rgb, vec3(0.333)), 0.02);
  diffuseColor.rgb *= clamp(1.0 + ((g1 / gm - 1.0) * 0.45 + (g2 / gm - 1.0) * 0.4) * ${k.toFixed(2)}, 0.62, 1.35);
  float ag = vAg + (vn(vWPos.xz * 11.0) - 0.5) * 0.07;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.135, 0.088, 0.038) * (0.7 + 0.6 * g2 / gm), (1.0 - smoothstep(0.0, 0.13, ag)) * 0.72);
  diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(-0.02, 0.24, ag));
}`;

export async function loadStones({ detail, aniso = 8 }) {
  const tl = new THREE.TextureLoader(), gl = new GLTFLoader();
  const tex = async (n, srgb) => { const t = await tl.loadAsync(DIR + n + '.jpg'); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = Math.min(8, aniso); return t; };
  const geo = {}, maps = {}, mats = {};
  await Promise.all(SETS.map(async (set) => {
    const [g, map, normalMap, orm] = await Promise.all([gl.loadAsync(`${DIR}${set}.glb`), tex(set + '_albedo', true), tex(set + '_normal', false), tex(set + '_orm', false)]);
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (o.isMesh) { o.geometry.applyMatrix4(o.matrixWorld); geo[o.name] = o.geometry; } });
    maps[set] = { map, normalMap, normalScale: new THREE.Vector2(1, -1), aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, aoMapIntensity: 0.75 };
    mats[set] = patchStandard(new THREE.MeshStandardMaterial(maps[set]), 'stn-prop', { vHead: 'attribute float aAg; varying float vAg;\n', vBegin: '#include <begin_vertex>\n vAg = aAg;\n', fHead: 'uniform sampler2D uGrain; varying float vAg;\n', fColor: '#include <map_fragment>\n' + grain(1), fEnd: lightGLSL(), extraUniforms: { uGrain: { value: detail } } });
  }));
  LIB = { geo, mats, maps, detail };
  return LIB;
}

/* ------------------------------------------------------------------ props: same ids, names and footprints as the old GLBs */
/* footprint of the old model per 1 unit of layout h: colliders, grass wear, rubble and scatter gaps come from it, so they do not move */
const OLD = { chalk_boulder: [0.902, 1, 0.979], stone_cairn_marker: [0.706, 1, 0.715], sundial_monolith_fallen: [0.755, 1, 1.0] };
const BOULDER = { kingBo0: 's0', kingBo1: 's3', kingBo2: 's1', kingBo3: 's2', bo0: 's1', bo1: 's5', bo2: 's4', bo3: 's3', bo4: 's0', bo5: 's7', seat0: 's6', bookStone: 's6' };
/** returns { group, fitH (layout h that means scale 1), foot, keep (no foot-clearance push) } or null for ids this family does not replace */
export function stoneProp(lib, id, o) {
  if (!lib || !OLD[id]) return null;
  const group = new THREE.Group(), foot = OLD[id];
  const put = (name, set) => { const m = new THREE.Mesh(lib.geo[name], lib.mats[set]); m.name = name; group.add(m); return m; };
  if (id === 'sundial_monolith_fallen') { const n = o.name === 'kingFallen' ? 'kingFallen' : 'fallen'; put(n, 'fallen'); if (n === 'fallen') group.rotation.y = 1.45; return { group, fitH: o.h, foot, authored: true }; }
  if (id === 'stone_cairn_marker') {
    const i = +(o.name.match(/\d+$/)?.[0] ?? (o.name === 'kingCairn' ? 2 : 1)), v = i % 3;
    put('c' + v, 'cairn');
    if (o.name === 'kingCairn') { const k = put('skull', 'cairn'); k.position.set(0.03, 1.17, -0.085); k.rotation.set(-1.2, 0.12, -0.05); k.scale.setScalar(1.15); } // nose down, brow to the path
    return { group, fitH: 1, foot };
  }
  const v = BOULDER[o.name] || 's0', m = put(v + '_l0', 'stones'), g = m.geometry; g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3());
  if (o.name === 'seat0') m.scale.set(0.95 / s.x / o.h, 0.44 / s.y / o.h, 0.56 / s.z / o.h); // a flat bedding slab to sit on
  else if (o.name === 'bookStone') m.scale.set(0.82 / s.x / o.h, 0.34 / s.y / o.h, 0.66 / s.z / o.h); // the field book lies on it
  else m.scale.set(1.04 / s.x, 0.98 / s.y, 1.0 / s.z);
  return { group, fitH: 1, foot };
}

/* ------------------------------------------------------------------ the field book: closed, lying flat (the old model stood upright) */
export function fieldBook() {
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  let a = 91; const rnd = () => ((a = (a * 48271) % 2147483647) / 2147483647);
  const leather = (tooled) => canvas(256, 320, (g, w, h) => {
    g.fillStyle = '#6b3f22'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(40,20,8,0.16)' : 'rgba(176,122,74,0.13)'; g.beginPath(); g.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 3.4, 0, 7); g.fill(); }
    if (!tooled) return;
    g.strokeStyle = 'rgba(30,14,4,0.75)'; g.lineWidth = 5; g.strokeRect(16, 16, w - 32, h - 32); g.lineWidth = 2; g.strokeRect(27, 27, w - 54, h - 54);
    g.strokeStyle = '#b9913f'; g.lineWidth = 5; g.beginPath(); g.arc(w / 2, h * 0.42, 34, 0, 7); g.stroke();   // the sun over a gnomon
    for (let i = 0; i < 12; i++) { const t = i / 12 * 6.283; g.beginPath(); g.moveTo(w / 2 + Math.cos(t) * 44, h * 0.42 + Math.sin(t) * 44); g.lineTo(w / 2 + Math.cos(t) * 58, h * 0.42 + Math.sin(t) * 58); g.stroke(); }
    g.beginPath(); g.moveTo(w / 2 - 40, h * 0.76); g.lineTo(w / 2 + 40, h * 0.76); g.stroke();
  });
  const pages = canvas(128, 64, (g, w, h) => { g.fillStyle = '#d9c9a0'; g.fillRect(0, 0, w, h); for (let y = 2; y < h; y += 3) { g.fillStyle = `rgba(110,88,52,${0.2 + rnd() * 0.35})`; g.fillRect(0, y, w, 1); } });
  const std = (o) => patchStandard(new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...o }), 'fieldbook', { fEnd: lightGLSL() });
  const group = new THREE.Group(), front = std({ map: leather(true) }), hide = std({ map: leather(false) }), paper = std({ map: pages, roughness: 0.95 }), brass = std({ color: 0xb08a3c, roughness: 0.4, metalness: 0.7 });
  const box = (w, h, d, x, y, z, m, ry = 0) => { const k = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); k.position.set(x, y, z); k.rotation.y = ry; group.add(k); return k; };
  box(0.25, 0.012, 0.33, 0, 0.006, 0, hide); box(0.232, 0.04, 0.312, 0.004, 0.032, 0, paper); box(0.25, 0.012, 0.33, 0, 0.058, 0, [hide, hide, front, hide, hide, hide]);
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.33, 10, 1, false, Math.PI, Math.PI).rotateX(Math.PI / 2), hide); spine.scale.x = 0.55; spine.position.set(-0.122, 0.032, 0); group.add(spine);
  box(0.262, 0.006, 0.03, 0, 0.066, 0.075, hide); box(0.008, 0.066, 0.03, 0.131, 0.033, 0.075, hide); box(0.018, 0.022, 0.044, 0.135, 0.04, 0.075, brass);   // strap and clasp
  box(0.07, 0.003, 0.1, 0.05, 0.026, 0.17, paper, 0.25);   // a loose leaf slipping out
  return { group, fitH: 0.34, foot: [0.9, 0.22, 1], metres: true };
}

/** height of every vertex above the ground, for the soil-dark foot (world space, once, after the prop has been placed) */
export function setGround(root, heightAt) {
  const v = new THREE.Vector3(); root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(), p = g.attributes.position, a = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); a[i] = v.y - heightAt(v.x, v.z); }
    g.setAttribute('aAg', new THREE.BufferAttribute(a, 1)); o.geometry = g;
  });
}

/** copy of a stone mapped affinely into a target box (THREE.Box3) */
function fitBox(src, box) {
  const g = src.clone(); g.computeBoundingBox();
  const b = g.boundingBox, s = b.getSize(new THREE.Vector3()), t = box.getSize(new THREE.Vector3());
  g.translate(-b.min.x, -b.min.y, -b.min.z); g.scale(t.x / s.x, t.y / s.y, t.z / s.z); g.translate(box.min.x, box.min.y, box.min.z);
  return g;
}
const hash = (x, z, k = 0) => { const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };

/** rubble shapes with the same reach as the old rockGeo ones (x,z in -1..1, a little under ground) */
export function rubbleShapes(lib, big) {
  return ['s0', 's2', 's3'].map((n, i) => fitBox(lib.geo[n + (big ? '_l1' : '_l2')], new THREE.Box3(new THREE.Vector3(-1.05, -0.24, -0.95), new THREE.Vector3(1.05, [0.62, 0.48, 0.72][i], 0.95))));
}
export function rubbleMaterial(lib) { return lib.mats.stones; }

/* ------------------------------------------------------------------ scatter: instanced, three detail levels with a dithered hand-over */
const BANDS = [16, 52, 270];   // distance / (size + 0.7) where l0 -> l1 -> l2 -> gone
const VHEAD = 'attribute vec4 aInst; attribute vec3 aInst2; varying float vAg; varying float vTone; varying float vLodK; uniform vec2 uBand;\n';
const VNORMAL = 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA)); vec3 objectNormal = normal; objectNormal.xz = sR * objectNormal.xz;\n';
const VBEGIN = `vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz;
vAg = transformed.y - aInst2.z; vTone = aInst2.y; vLodK = length(aInst.xz - cameraPosition.xz) / (aInst.w + 0.7);
if (vLodK < uBand.x * 0.9 || vLodK > uBand.y * 1.1) transformed = vec3(0.0, -1e5, 0.0);
`;
const FHEAD = 'uniform sampler2D uGrain; uniform vec2 uBand; varying float vAg; varying float vTone; varying float vLodK;\n';
const DITHER = `{ float dh = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (uBand.x > 0.0 && dh >= smoothstep(uBand.x * 0.9, uBand.x * 1.1, vLodK)) discard;
  if (dh < smoothstep(uBand.y * 0.9, uBand.y * 1.1, vLodK)) discard; }\n`;
const SC_DEPTH_HEAD = 'attribute vec4 aInst; attribute vec3 aInst2;\n';
function depthMat() {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SC_DEPTH_HEAD).replace('#include <begin_vertex>', 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA)); vec3 transformed = position * aInst.w * 0.95; transformed.xz = sR * transformed.xz; transformed += aInst.xyz;'); }; // 0.95: a coarse caster outside the fine surface printed hard dark blotches on it
  m.customProgramCacheKey = () => 'stn-depth';
  return m;
}

/**
 * items: [{kind: 'rock'|'crag', x, y, z, s, yaw, tone}] exactly where the old scatter put them; oldBoxes: {rock, crag: [boxes]} of the
 * old shapes (colliders were made from them). Adds small broken pieces round the larger stones (no colliders). Returns update(camera).
 */
export function makeStoneScatter({ lib, scene, rig, ground, items, oldBoxes }) {
  const V = [];   // variants: [l0, l1, l2]
  const LV = ['_l0', '_l1', '_l2'];
  for (const n of ['s0', 's1', 's3', 's5']) V.push(LV.map((l) => fitBox(lib.geo[n + l], oldBoxes.rock)));
  const nRock = V.length;
  for (const set of [['s4', 's1', 's3'], ['s0', 's7', 's2'], ['s1', 's3', 's5']]) V.push(LV.map((l) => mergeGeometries(set.map((n, i) => fitBox(lib.geo[n + l], oldBoxes.crag[i])))));
  const all = [];
  for (const it of items) {
    const crag = it.kind === 'crag';
    const v = crag ? nRock + Math.floor(hash(it.x, it.z) * 3) : Math.floor(hash(it.x, it.z) * nRock);
    const gy = ground.height(it.x, it.z);
    all.push({ ...it, v, gy, crag });
    if (!crag && it.s < 0.55) continue;
    const n = crag ? 5 + Math.floor(hash(it.x, it.z, 1) * 5) : 1 + Math.floor(hash(it.x, it.z, 1) * 3);
    for (let k = 0; k < n; k++) {
      const a = hash(it.x, it.z, 2 + k) * 6.283, d = it.s * (1.05 + hash(it.x, it.z, 20 + k) * (crag ? 1.1 : 0.8)), s = it.s * (0.07 + 0.2 * hash(it.x, it.z, 40 + k) ** 2);
      const x = it.x + Math.cos(a) * d, z = it.z + Math.sin(a) * d, y = ground.height(x, z);
      all.push({ kind: 'debris', x, z, y: y - s * 0.12, gy: y, s, yaw: a * 2.7, tone: it.tone, v: Math.floor(hash(x, z) * nRock), crag: false });
    }
  }
  const N = all.length, data = new Float32Array(N * 7);
  all.forEach((r, i) => data.set([r.x, r.y, r.z, r.s, r.yaw, 1 + (r.tone - 1) * 0.45, r.gy], i * 7));
  const counts = new Array(V.length).fill(0); for (const r of all) counts[r.v]++;

  const bandU = [{ value: new THREE.Vector2(0, BANDS[0]) }, { value: new THREE.Vector2(BANDS[0], BANDS[1]) }, { value: new THREE.Vector2(BANDS[1], BANDS[2]) }];
  const mats = bandU.map((uBand) => patchStandard(new THREE.MeshStandardMaterial(lib.maps.stones), 'stn-scatter', {
    vHead: VHEAD, vNormal: VNORMAL, vBegin: VBEGIN, fHead: FHEAD, fColor: DITHER + '#include <map_fragment>\n' + grain(1) + 'diffuseColor.rgb *= vTone;\n', fEnd: lightGLSL(),
    extraUniforms: { uGrain: { value: lib.detail }, uBand },
  }));
  const meshes = [];   // [lod][variant]
  for (let l = 0; l < 3; l++) {
    meshes.push(V.map((geos, v) => {
      const cap = counts[v]; if (!cap) return null;
      const g = new THREE.InstancedBufferGeometry(), base = geos[l];
      for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, base.attributes[k]);
      g.setIndex(base.index);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aInst', a); g.setAttribute('aInst2', b); g.instanceCount = 0;
      const m = new THREE.Mesh(g, mats[l]); m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = 'stone_scatter_' + v + '_' + l; m.visible = false; scene.add(m);
      return m;
    }));
  }
  // shadow casters: lowest detail, chunked as before so the rig can cull them
  const depth = depthMat(), cells = new Map();
  all.forEach((r, i) => { if (r.kind === 'debris') return; const key = r.kind + ':' + Math.floor(r.x / 160) + ':' + Math.floor(r.z / 160); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(i); });
  for (const [key, list] of cells) {
    const crag = key.startsWith('crag'), base = V[crag ? nRock : 0][crag ? 1 : 2], g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', base.attributes.position); g.setIndex(base.index);
    const a = new Float32Array(list.length * 4), b = new Float32Array(list.length * 3), box = new THREE.Box3(), p = new THREE.Vector3();
    list.forEach((i, j) => { a.set(data.subarray(i * 7, i * 7 + 4), j * 4); b.set(data.subarray(i * 7 + 4, i * 7 + 7), j * 3); box.expandByPoint(p.set(data[i * 7], data[i * 7 + 1], data[i * 7 + 2])); });
    box.expandByScalar(6); g.setAttribute('aInst', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aInst2', new THREE.InstancedBufferAttribute(b, 3));
    g.instanceCount = list.length; g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const c = new THREE.Mesh(g, depth); c.matrixAutoUpdate = false; if (!crag) c.userData.shadowMaxCascade = 1; rig.addCaster(c);
  }

  const vi = Int32Array.from(all, (r) => r.v), fill = [0, 1, 2].map(() => new Int32Array(V.length)), dir = new THREE.Vector3();
  let lx = 1e9, lz = 1e9, la = 1e9, lf = 0;
  function update(camera) {
    const cp = camera.position; camera.getWorldDirection(dir);
    const ang = Math.atan2(dir.z, dir.x), fov = camera.fov * (camera.aspect || 1.78);
    if (Math.hypot(cp.x - lx, cp.z - lz) < 1.2 && Math.abs(((ang - la + 9.4248) % 6.2832) - 3.1416) < 0.08 && fov === lf) return;
    lx = cp.x; lz = cp.z; la = ang; lf = fov;
    const hl = Math.hypot(dir.x, dir.z), fx = hl > 0.3 ? dir.x / hl : 0, fz = hl > 0.3 ? dir.z / hl : 0, cone = hl > 0.3 ? 0.34 : -2; // ~70 degrees each side; looking down keeps all
    fill[0].fill(0); fill[1].fill(0); fill[2].fill(0);
    for (let i = 0; i < N; i++) {
      const o = i * 7, dx = data[o] - cp.x, dz = data[o + 2] - cp.z, s = data[o + 3], d = Math.sqrt(dx * dx + dz * dz);
      if (d > s * 3 + 12 && dx * fx + dz * fz < d * cone) continue;
      const q = s + 0.7, k = d / q, m = 1.5 / q, v = vi[i];
      for (let l = 0; l < 3; l++) {
        if (k < bandU[l].value.x * 0.9 - m || k > bandU[l].value.y * 1.1 + m) continue;
        const g = meshes[l][v].geometry, a = g.attributes.aInst.array, b = g.attributes.aInst2.array, n = fill[l][v]++;
        a[n * 4] = data[o]; a[n * 4 + 1] = data[o + 1]; a[n * 4 + 2] = data[o + 2]; a[n * 4 + 3] = s;
        b[n * 3] = data[o + 4]; b[n * 3 + 1] = data[o + 5]; b[n * 3 + 2] = data[o + 6];
      }
    }
    for (let l = 0; l < 3; l++) for (let v = 0; v < V.length; v++) {
      const m = meshes[l][v]; if (!m) continue;
      const n = fill[l][v], g = m.geometry; g.instanceCount = n; m.visible = n > 0;
      if (!n) continue;
      const a = g.attributes.aInst, b = g.attributes.aInst2;
      a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; b.clearUpdateRanges(); b.addUpdateRange(0, n * 3); b.needsUpdate = true;
    }
  }
  console.warn(`[stones] scatter ${items.length} rocks and crags + ${N - items.length} broken pieces`);
  return { update, count: N };
}
