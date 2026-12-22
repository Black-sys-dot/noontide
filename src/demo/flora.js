/**
 * The scripted plants (default; ?flora=1 brings the old ones back) of tools/flora (public/assets/flora). This file: loading + the birches. The wheat pools live in grass.js.
 * Birches: 4 variants, 3 mesh LODs (bark opaque, leaf-spray cards alpha-tested) and an 8-view impostor beyond 150 m; instances are culled and
 * sorted near-to-far on the CPU. Shadow casters are separate, unculled instance lists on the cheaper LODs.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchStandard } from '../world/shaderlib.js';
import { ASSET_BASE } from '../core/config.js';

export const FLORA = typeof location !== 'undefined' && new URLSearchParams(location.search).get('flora') !== '1'; // default; ?flora=1 is the old look
const DIR = `${ASSET_BASE}flora/`;
const LOD_D = [20, 48, 150], HYST = 1.5;

export async function loadFlora(renderer) {
  const gl = new GLTFLoader(), tl = new THREE.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = async (name, srgb, repeat) => {
    const t = await tl.loadAsync(DIR + name + '.png'); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.anisotropy = aniso;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
  };
  const meshes = async (file) => {
    const g = await gl.loadAsync(DIR + file + '.glb'), out = {};
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const prim = o.material.name, node = o.parent && o.parent !== g.scene ? o.parent.name : o.name, a = o.geometry.attributes;
      const geo = new THREE.BufferGeometry(); geo.index = o.geometry.index;
      geo.setAttribute('position', a.position); geo.setAttribute('normal', a.normal); geo.setAttribute('uv', a.uv); geo.setAttribute('aCol', a.color); geo.setAttribute('aAux', a.uv1);
      (out[node] ||= {})[prim] = geo;
    });
    return { nodes: out, meta: g.scene.userData };
  };
  const [birch, wheat, leafA, leafN, barkW, barkR, impA, impN, partsA, partsN, cards] = await Promise.all([
    meshes('birch'), meshes('wheat'), tex('birch_leaf_albedo', true), tex('birch_leaf_nt', false), tex('bark_white', true, true), tex('bark_rough', true, true),
    tex('birch_imp_albedo', true), tex('birch_imp_n', false), tex('wheat_parts_albedo', true), tex('wheat_parts_nt', false), tex('wheat_cards', true),
  ]);
  return { birch, wheat, leafA, leafN, barkW, barkR, impA, impN, partsA, partsN, cards };
}

/* ------------------------------------------------------------------------------------------------ shaders */
const V_HEAD = 'attribute vec4 aInst; attribute vec2 aInst2; attribute vec4 aCol; attribute vec2 aAux;\nvarying vec4 vCol; varying vec2 vUvF; varying vec2 vAux;\n';
const F_HEAD = 'varying vec4 vCol; varying vec2 vUvF; varying vec2 vAux;\n';
// a single NaN pixel spreads through the bloom chain into black blocks: every normalize of a derived vector is guarded
const SAFE = 'vec3 flN(vec3 v) { float l = dot(v, v); return l > 1e-20 ? v * inversesqrt(l) : vec3(0.0, 0.0, 1.0); }\n';
const ROT = 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA));\n';
const NORMAL = ROT + 'vec3 objectNormal = normal; objectNormal.xz = sR * objectNormal.xz;\n';
// the instance is transformed, then the wind bends what carries weight: the whole crown leans with the gusts, hanging tips and leaves flutter
const MOVE = `vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz;
{ float w = aCol.a; float gust = 0.5 + 0.5 * sin(dot(aInst.xz, uWind.xy) * 0.23 - uWind.w * 1.35 + aInst.z * 0.05);
  transformed.xz += uWind.xy * (0.03 + 0.16 * gust * (0.3 + uWind.z)) * w * w * aInst.w;
  transformed.xz += vec2(sin(uTime * 2.3 + transformed.y * 2.1 + aInst.x), cos(uTime * 1.9 + transformed.x * 2.7)) * (0.008 + 0.022 * uWind.z) * max(w - 0.4, 0.0) * 1.6; }
vCol = vec4(aCol.rgb * aInst2.y, 1.0); vUvF = uv; vAux = aAux;\n`;
const ALPHA = (tex, ref) => `vec4 lt = texture(${tex}, vUvF);
{ vec2 ts = vec2(textureSize(${tex}, 0)); vec2 dx = dFdx(vUvF) * ts, dy = dFdy(vUvF) * ts; float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  if (lt.a * (1.0 + mip * 0.11) < ${ref}) discard; }\n`;
/* card-space normal from the atlas on top of the bent crown normal (tangent frame from screen derivatives) */
const LEAF_N = (tex) => `{ vec3 nn = flN(vNormal); vec4 nt = texture(${tex}, vUvF); vec2 cn = nt.xy * 2.0 - 1.0;
  vec3 p = -vViewPosition; vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(vUvF), du2 = dFdy(vUvF);
  vec3 fn = flN(cross(dp1, dp2)); vec3 dp2p = cross(dp2, fn), dp1p = cross(fn, dp1);
  vec3 T = dp2p * du1.x + dp1p * du2.x, B = dp2p * du1.y + dp1p * du2.y; float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  normal = flN(nn + (T * cn.x - B * cn.y) * inv * 0.55); }\n`;
// pale sunlit gold with a hint of green (between #C9C77A and #E3C466, far from the King's #E8B923); the atlas keeps the light and dark of each leaf.
// Only yellow pixels are recoloured, so bark and twigs in the impostor atlas stay as baked.
const GOLD = 'vec3 flGold(vec3 c, float hue, float ao) { float leafy = smoothstep(0.12, 0.4, (c.g - c.b) / max(c.g, 0.01)) * smoothstep(0.03, 0.09, c.g);\n'
  + '  float l = clamp(dot(c, vec3(0.3, 0.6, 0.1)) / 0.46, 0.0, 1.35);\n'
  + '  vec3 g = mix(vec3(0.66, 0.52, 0.13), vec3(0.81, 0.50, 0.10), hue) * (0.3 + 0.7 * l) * mix(1.0, ao, 0.75);\n'
  + '  return mix(c * ao * 0.75, g * 0.68, leafy); }\n';
// lifted and backlit: the bent crown normals are pulled toward the sky so the shaded side never drops below the hill behind it
const LEAF_LIFT = 'normal = flN(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.35));\n';
const LEAF_LIGHT = (trans) => `{ vec3 lV = normalize(cameraPosition - vWPos); float back = pow(clamp(dot(-lV, uSunDirW), 0.0, 1.0), 2.5);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * (0.09 + 0.55 * back) * (${trans}) * max(sunVis, 0.55);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * 0.15 * uSInfo.w; }\n`;

function treeMats(F) {
  const std = (opts) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0, envMapIntensity: 0.8, ...opts });
  const bark = patchStandard(std(), 'flora-bark', {
    vHead: V_HEAD, vNormal: NORMAL, vBegin: MOVE, fHead: F_HEAD + 'uniform sampler2D uBarkW; uniform sampler2D uBarkR;\n' + SAFE,
    fNormal: 'normal = flN(vNormal);\n',
    fColor: 'diffuseColor.rgb = mix(texture(uBarkW, vUvF).rgb, texture(uBarkR, vUvF * vec2(1.0, 1.4)).rgb * 1.25, vAux.x * 0.9) * vCol.rgb;\n',
    fEnd: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * 0.1 * uSInfo.w;\n',
    extraUniforms: { uBarkW: { value: F.barkW }, uBarkR: { value: F.barkR } },
  });
  const leaf = patchStandard(std({ side: THREE.DoubleSide }), 'flora-leaf', {
    vHead: V_HEAD, vNormal: NORMAL, vBegin: MOVE, fHead: F_HEAD + 'uniform sampler2D uLeafA; uniform sampler2D uLeafN;\n' + SAFE + GOLD,
    fColor: ALPHA('uLeafA', '0.46') + 'diffuseColor.rgb = flGold(lt.rgb, fract(vCol.b * 9.0), dot(vCol.rgb, vec3(0.3, 0.6, 0.1)));\n',
    fNormal: LEAF_N('uLeafN') + LEAF_LIFT, fEnd: LEAF_LIGHT('texture(uLeafN, vUvF).b * vAux.x'),
    extraUniforms: { uLeafA: { value: F.leafA }, uLeafN: { value: F.leafN } },
  });
  return { bark, leaf };
}
function casterMat(tex) { // depth only, same instance transform; leaves keep their cut-out so the crown shade stays dappled
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aInst; attribute vec2 aInst2; varying vec2 vUvF;')
      .replace('#include <begin_vertex>', ROT + 'vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz; vUvF = uv;');
    if (tex) { sh.uniforms.uCut = { value: tex }; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uCut; varying vec2 vUvF;').replace('#include <map_fragment>', 'if (texture(uCut, vUvF).a < 0.35) discard;'); }
  };
  m.customProgramCacheKey = () => 'flora-depth' + (tex ? '-cut' : '');
  return m;
}
function impostorMat(F) {
  return patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 }), 'flora-impostor', {
    vHead: 'attribute vec4 aInst; attribute vec2 aInst2; attribute vec3 aImp; varying vec2 vUvF; varying vec3 vRight; varying vec3 vFwd; varying float vTone;\n',
    vNormal: `vec3 toC = vec3(cameraPosition.x - aInst.x, 0.0, cameraPosition.z - aInst.z); toC /= max(length(toC), 1e-3);
vec3 right = vec3(toC.z, 0.0, -toC.x); vec3 objectNormal = toC; vRight = right; vFwd = toC; vTone = aInst2.y;
float cA = cos(aInst2.x), sA = sin(aInst2.x); vec2 ld = vec2(cA * toC.x + sA * toC.z, -sA * toC.x + cA * toC.z);
float view = mod(floor(atan(-ld.x, ld.y) / 0.7853982 + 0.5), 8.0);
vUvF = vec2((view + uv.x) / 8.0, (aImp.x + 1.0 - uv.y) / 4.0);\n`,
    vBegin: 'float qh = aImp.y * aInst.w; vec3 transformed = aInst.xyz + right * position.x * qh * 0.75 + vec3(0.0, position.y * qh - 0.05 * aInst.w, 0.0);\n',
    fHead: 'uniform sampler2D uImpA; uniform sampler2D uImpN; varying vec2 vUvF; varying vec3 vRight; varying vec3 vFwd; varying float vTone;\n' + SAFE + GOLD,
    fColor: ALPHA('uImpA', '0.4') + 'diffuseColor.rgb = flGold(lt.rgb, 0.5, vTone);\n',
    fNormal: '{ vec3 n = texture(uImpN, vUvF).xyz * 2.0 - 1.0; vec3 wn = vRight * n.x + vec3(0.0, 1.0, 0.0) * n.y + vFwd * max(n.z, 0.1); normal = flN((viewMatrix * vec4(wn, 0.0)).xyz); }\n' + LEAF_LIFT,
    fEnd: LEAF_LIGHT('0.6'),
    extraUniforms: { uImpA: { value: F.impA }, uImpN: { value: F.impN } },
  });
}

/* ------------------------------------------------------------------------------------------------ instances */
export function createBirches({ scene, rig, data }) {
  const meta = data.birch.meta.variants, nodes = data.birch.nodes, mats = treeMats(data), impM = impostorMat(data);
  const depthSolid = casterMat(null), depthCut = casterMat(data.leafA);
  const trees = [];
  let built = null;
  /** list entry: ground point, height in metres, yaw, tone; variant optional */
  const add = (x, y, z, s, yaw, tone, variant, accept) => {
    const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    const v = variant ?? (s < 7 ? 2 : h < 0.32 ? 0 : h < 0.68 ? 1 : 3);
    const m = meta[v], k = s / m.height;
    const occluder = { x, z, y, r: m.trunkR * k * 1.15, h: m.top * k, kind: 'tree', crownR: m.crownR * k, crownY: y + m.crownZ * k };
    if (accept && !accept(occluder)) return null;
    trees.push({ x, y, z, k, yaw, tone: 0.9 + 0.2 * Math.min(1, Math.max(0, (tone - 0.75) / 0.45)), v, r: Math.max(m.quadH * 0.5, m.crownR) * k + 1.5 });
    return occluder;
  };
  const sphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  function build() {
    const N = Math.max(1, trees.length);
    const bucket = (geo, material, name, extra) => {
      const inst = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), inst2 = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
      inst.setUsage(THREE.DynamicDrawUsage); inst2.setUsage(THREE.DynamicDrawUsage);
      const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]);
      g.setAttribute('aInst', inst); g.setAttribute('aInst2', inst2); if (extra) for (const a in extra) g.setAttribute(a, extra[a]); g.instanceCount = 0; g.boundingSphere = sphere;
      const mesh = new THREE.Mesh(g, material); mesh.name = name; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; return mesh;
    };
    const set = (parts) => ({ parts, n: 0, list: [] });
    const lods = meta.map((_, v) => [0, 1, 2].map((l) => set(['bark', 'leaf'].map((p) => { const m = bucket(nodes[`v${v}_lod${l}`][p], mats[p], `scatter_tree_v${v}l${l}${p}`); m.renderOrder = p === 'bark' ? 0 : 1; scene.add(m); return m; }))));
    const casters = meta.map((_, v) => [1, 2].map((l) => set(['bark', 'leaf'].map((p) => { const m = bucket(nodes[`v${v}_lod${l}`][p], p === 'bark' ? depthSolid : depthCut, `flora_caster_v${v}l${l}${p}`); if (l === 1) m.userData.shadowMaxCascade = 1; rig.addCaster(m); return m; }))));
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    const aImp = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); aImp.setUsage(THREE.DynamicDrawUsage);
    const imp = set([bucket(quad, impM, 'scatter_tree_impostor', { aImp })]); scene.add(imp.parts[0]); imp.aImp = aImp;
    built = { lods, casters, imp };
  }
  const flush = (s) => {
    for (const mesh of s.parts) {
      const g = mesh.geometry, a = g.attributes.aInst, b = g.attributes.aInst2; let i = 0;
      for (const t of s.list) { a.array[i * 4] = t.x; a.array[i * 4 + 1] = t.y; a.array[i * 4 + 2] = t.z; a.array[i * 4 + 3] = t.k; b.array[i * 2] = t.yaw; b.array[i * 2 + 1] = t.tone; if (s.aImp) { s.aImp.array[i * 3] = t.v; s.aImp.array[i * 3 + 1] = meta[t.v].quadH; } i++; }
      for (const at of s.aImp ? [a, b, s.aImp] : [a, b]) { at.clearUpdateRanges(); at.addUpdateRange(0, i * at.itemSize); at.needsUpdate = true; }
      g.instanceCount = i; mesh.visible = i > 0;
    }
  };
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere(), last = new THREE.Matrix4();
  /** call once per frame with the render camera */
  function update(camera) {
    if (!built) build();
    camera.updateMatrixWorld();
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let moved = false; for (let i = 0; i < 16; i++) if (Math.abs(pm.elements[i] - last.elements[i]) > 1e-3) { moved = true; break; }
    if (!moved) return;
    last.copy(pm); frustum.setFromProjectionMatrix(pm);
    const cp = camera.position, zoom = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(31));
    const all = [...built.lods.flat(), ...built.casters.flat(), built.imp]; for (const s of all) s.list.length = 0;
    for (const t of trees) { t.d = Math.hypot(t.x - cp.x, t.z - cp.z); }
    trees.sort((a, b) => a.d - b.d);
    for (const t of trees) {
      if (t.d < 320) built.casters[t.v][t.d < 30 ? 0 : 1].list.push(t);
      ball.center.set(t.x, t.y + meta[t.v].top * t.k * 0.5, t.z); ball.radius = t.r;
      if (!frustum.intersectsSphere(ball)) continue;
      const d = t.d * zoom; let l = t.lod ?? 3;
      // hysteresis so a tree standing on a boundary does not flicker between levels
      const want = d < LOD_D[0] ? 0 : d < LOD_D[1] ? 1 : d < LOD_D[2] ? 2 : 3;
      if (want !== l && (t.lod == null || Math.abs(d - LOD_D[Math.min(want, l)]) > HYST)) l = want;
      t.lod = l;
      (l === 3 ? built.imp : built.lods[t.v][l]).list.push(t);
    }
    for (const s of all) flush(s);
  }
  return { add, update, trees, meta, get count() { return trees.length; }, stats: () => built && { lod: [0, 1, 2].map((l) => built.lods.reduce((n, v) => n + v[l].list.length, 0)), impostor: built.imp.list.length, total: trees.length } };
}
