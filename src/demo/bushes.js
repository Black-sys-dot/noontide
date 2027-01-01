/**
 * Steppe shrubs (tools/flora/bushes.py): wormwood, thorn broom and a dry russet bush. Instanced, culled and sorted on the CPU like the birches:
 * near mesh, mid mesh, 8-view impostor that turns into a pale hazy tuft far off and dissolves before the horizon. Levels cross-fade by dithering.
 * A soft contact-shade disc lies on the slope under every near shrub.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { patchStandard } from '../world/shaderlib.js';
import { ASSET_BASE } from '../core/config.js';

const DIR = `${ASSET_BASE}flora/`;
const D01 = 17, D12 = 46, B01 = 2.5, B12 = 6, FAR0 = 220, FAR1 = 320; // level distances, half widths of the cross-fades, far dissolve

export async function loadBushes(renderer) {
  const gl = new GLTFLoader(), tl = new THREE.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = async (name, srgb) => { const t = await tl.loadAsync(DIR + name + '.png'); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.anisotropy = aniso; t.needsUpdate = true; return t; };
  const [g, leafA, leafN, impA, impN] = await Promise.all([gl.loadAsync(DIR + 'bush.glb'), tex('bush_leaf_albedo', true), tex('bush_leaf_nt', false), tex('bush_imp_albedo', true), tex('bush_imp_n', false)]);
  const nodes = {};
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const prim = o.material.name, node = o.parent && o.parent !== g.scene ? o.parent.name : o.name, a = o.geometry.attributes;
    const geo = new THREE.BufferGeometry(); geo.index = o.geometry.index;
    geo.setAttribute('position', a.position); geo.setAttribute('normal', a.normal); geo.setAttribute('uv', a.uv); geo.setAttribute('aCol', a.color);
    (nodes[node] ||= {})[prim] = geo;
  });
  return { nodes, meta: g.scene.userData.variants, leafA, leafN, impA, impN };
}

const INST = 'attribute vec4 aInst; attribute vec3 aInst2;\n';
const ROT = 'float sA = aInst2.x; mat2 sR = mat2(cos(sA), sin(sA), -sin(sA), cos(sA));\n';
const SAFE = 'vec3 bsN(vec3 v) { float l = dot(v, v); return l > 1e-20 ? v * inversesqrt(l) : vec3(0.0, 0.0, 1.0); }\n';
// screen-door cross-fade: aInst2.z = f for the level fading in (pixels below f), f - 1 for the one fading out (the pixels from f up); 2 = fully there
const DITHER = 'varying float vFade;\nvoid bsFade() { float h = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (vFade >= 0.0 ? h > vFade : h < 1.0 + vFade) discard; }\n';
const MOVE = `vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz;
{ float w = aCol.a; float gust = 0.5 + 0.5 * sin(dot(aInst.xz, uWind.xy) * 0.23 - uWind.w * 1.35 + aInst.z * 0.05);
  transformed.xz += uWind.xy * (0.015 + 0.075 * gust * (0.3 + uWind.z)) * w * w * aInst.w;
  transformed.xz += vec2(sin(uTime * 2.7 + transformed.y * 5.0 + transformed.x * 3.0), cos(uTime * 2.2 + transformed.x * 4.0)) * (0.004 + 0.012 * uWind.z) * w * aInst.w; }
vCol = vec4(aCol.rgb, aInst2.y); vUvF = uv; vFade = aInst2.z;\n`;
const ALPHA = (tex, ref) => `bsFade(); vec4 lt = texture(${tex}, vUvF);
{ vec2 ts = vec2(textureSize(${tex}, 0)); vec2 dx = dFdx(vUvF) * ts, dy = dFdy(vUvF) * ts; float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  if (lt.a * (1.0 + mip * 0.22) < ${ref}) discard; }\n`;
const LIFT = 'normal = bsN(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.3));\n';
const LIGHT = `{ vec3 lV = normalize(cameraPosition - vWPos); float back = pow(clamp(dot(-lV, uSunDirW), 0.0, 1.0), 2.5);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * (0.06 + 0.42 * back) * mix(0.3, 1.0, smoothstep(0.03, 0.4, uSunDirW.y)) * max(sunVis, 0.4) * vec3(1.05, 0.98, 0.8);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * 0.12 * uSInfo.w; }\n`;
// the baked leaf colours pulled into the golden world: instance tone shifts between cooler sage and warmer straw
const TONE = 'vec3 bsTone(vec3 c, float t) { return c * mix(vec3(0.90, 0.91, 0.88), vec3(1.16, 1.03, 0.80), clamp((t - 0.85) / 0.3, 0.0, 1.0)); }\n';

function meshMats(F) {
  const std = (o) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 0.8, ...o });
  const head = 'varying vec4 vCol; varying vec2 vUvF; ' + DITHER + SAFE + TONE;
  const vHead = INST + 'attribute vec4 aCol; varying vec4 vCol; varying vec2 vUvF; varying float vFade;\n';
  const vNormal = ROT + 'vec3 objectNormal = normal; objectNormal.xz = sR * objectNormal.xz;\n';
  const wood = patchStandard(std(), 'bush-wood', {
    vHead, vNormal, vBegin: MOVE, fHead: head, fNormal: 'normal = bsN(vNormal);\n',
    fColor: 'bsFade(); diffuseColor.rgb = vCol.rgb * (0.75 + 0.5 * vn(vWPos.xz * 40.0 + vWPos.y * 55.0));\n',
    fEnd: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunCol * 0.14 * uSInfo.w;\n',
  });
  const leaf = patchStandard(std({ side: THREE.DoubleSide }), 'bush-leaf', {
    vHead, vNormal, vBegin: MOVE, fHead: 'uniform sampler2D uLeafA; uniform sampler2D uLeafN;\n' + head,
    fColor: ALPHA('uLeafA', '0.45') + 'diffuseColor.rgb = bsTone(lt.rgb, vCol.a) * vCol.rgb * vec3(0.52, 0.55, 0.50);\n',
    // the crown normal stays on both faces; the atlas adds a little leaf-to-leaf relief
    fNormal: 'normal = bsN(vNormal); normal = bsN(normal + vec3((texture(uLeafN, vUvF).xy * 2.0 - 1.0) * 0.35, 0.0));\n' + LIFT,
    fEnd: LIGHT, extraUniforms: { uLeafA: { value: F.leafA }, uLeafN: { value: F.leafN } },
  });
  return { wood, leaf };
}
function casterMat(tex) {
  const m = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + INST + 'varying vec2 vUvF;')
      .replace('#include <begin_vertex>', ROT + 'vec3 transformed = position * aInst.w; transformed.xz = sR * transformed.xz; transformed += aInst.xyz; vUvF = uv;');
    if (tex) { sh.uniforms.uCut = { value: tex }; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uCut; varying vec2 vUvF;').replace('#include <map_fragment>', 'if (texture(uCut, vUvF).a < 0.35) discard;'); }
  };
  m.customProgramCacheKey = () => 'bush-depth' + (tex ? '-cut' : '');
  return m;
}
function impostorMat(F) {
  const rows = F.meta.length.toFixed(1);
  return patchStandard(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 }), 'bush-impostor', {
    vHead: INST + 'attribute vec3 aImp; varying vec2 vUvF; varying vec3 vRight; varying vec3 vFwd; varying float vTone; varying float vHaze; varying float vFade;\n',
    vNormal: `vec3 toC = vec3(cameraPosition.x - aInst.x, 0.0, cameraPosition.z - aInst.z); float bd = max(length(toC), 1e-3); toC /= bd;
vec3 right = vec3(toC.z, 0.0, -toC.x); vec3 objectNormal = toC; vRight = right; vFwd = toC; vTone = aInst2.y; vFade = aInst2.z; vHaze = smoothstep(120.0, 270.0, bd);
float cA = cos(aInst2.x), sA = sin(aInst2.x); vec2 ld = vec2(cA * toC.x + sA * toC.z, -sA * toC.x + cA * toC.z);
float view = mod(floor(atan(-ld.x, ld.y) / 0.7853982 + 0.5), 8.0);
vUvF = vec2((view + uv.x) / 8.0, (aImp.x + 1.0 - uv.y) / ${rows});\n`,
    vBegin: 'vec3 transformed = aInst.xyz + right * position.x * aImp.y * aInst.w + vec3(0.0, (position.y * aImp.z - 0.04) * aInst.w, 0.0);\n',
    fHead: 'uniform sampler2D uImpA; uniform sampler2D uImpN; varying vec2 vUvF; varying vec3 vRight; varying vec3 vFwd; varying float vTone; varying float vHaze;\n' + DITHER + SAFE + TONE,
    // far off a shrub is a soft pale tuft in the colour of the ground around it, never a dark dot
    fColor: ALPHA('uImpA', 'mix(0.42, 0.3, vHaze)') + 'diffuseColor.rgb = mix(bsTone(lt.rgb, vTone) * vec3(0.52, 0.55, 0.50), vec3(0.235, 0.175, 0.068), vHaze * 0.62);\n',
    fNormal: '{ vec3 n = texture(uImpN, vUvF).xyz * 2.0 - 1.0; vec3 wn = vRight * n.x + vec3(0.0, 1.0, 0.0) * n.y + vFwd * max(n.z, 0.1); normal = bsN((viewMatrix * vec4(wn, 0.0)).xyz); normal = bsN(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, vHaze * 0.7)); }\n' + LIFT,
    fEnd: LIGHT, extraUniforms: { uImpA: { value: F.impA }, uImpN: { value: F.impN } },
  });
}
function blobMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: INST + `attribute vec2 aSlope; varying vec2 vP; varying float vK;
void main() { vP = position.xz; vec3 w = aInst.xyz + vec3(position.x, 0.0, position.z) * aInst.w; w.y += dot(aSlope, position.xz) * aInst.w + 0.035;
  vK = 1.0 - smoothstep(30.0, 55.0, distance(w, cameraPosition)); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: `varying vec2 vP; varying float vK; void main() { float r = length(vP); float a = (1.0 - smoothstep(0.15, 1.0, r)) * 0.42 * vK; if (a < 0.004) discard; gl_FragColor = vec4(0.06, 0.035, 0.012, a); }`,
  });
}

export function createBushes({ scene, rig, ground, data }) {
  const meta = data.meta, list = [];
  let built = null;
  /** ground point, height in metres */
  const add = (x, z, h, yaw, tone, v) => {
    const m = meta[v], k = h / m.top, r = m.radius * k, e = Math.max(0.4, r * 0.8);
    const y = ground.height(x, z), sx = (ground.height(x + e, z) - ground.height(x - e, z)) / (2 * e), sz = (ground.height(x, z + e) - ground.height(x, z - e)) / (2 * e);
    list.push({ x, y: y - 0.02 - Math.hypot(sx, sz) * r * 0.22, gy: y, z, k, yaw, tone, v, r: r + h, br: r * 1.05, sx, sz });
  };
  const sphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  function build() {
    const N = Math.max(1, list.length), mats = meshMats(data), solid = casterMat(null), cut = casterMat(data.leafA);
    const dyn = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const bucket = (geo, material, name, extra) => {
      const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]);
      g.setAttribute('aInst', dyn(4)); g.setAttribute('aInst2', dyn(3)); for (const a in extra || {}) g.setAttribute(a, extra[a]); g.instanceCount = 0; g.boundingSphere = sphere;
      const mesh = new THREE.Mesh(g, material); mesh.name = name; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; return mesh;
    };
    const set = (parts, o) => ({ parts, list: [], fade: [], ...o });
    const lods = meta.map((_, v) => [0, 1].map((l) => set(['wood', 'leaf'].map((p) => { const m = bucket(data.nodes[`v${v}_lod${l}`][p], mats[p], `scatter_bush_v${v}l${l}${p}`); m.renderOrder = p === 'wood' ? 0 : 1; scene.add(m); return m; }))));
    const casters = meta.map((_, v) => set(['wood', 'leaf'].map((p) => { const m = bucket(data.nodes[`v${v}_lod1`][p], p === 'wood' ? solid : cut, `bush_caster_v${v}${p}`); m.userData.shadowMaxCascade = 1; rig.addCaster(m); return m; })));
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    const aImp = dyn(3), imp = set([bucket(quad, impostorMat(data), 'scatter_bush_impostor', { aImp })], { aImp }); scene.add(imp.parts[0]);
    const pos = [], idx = []; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) pos.push(i / 2 - 1, 0, j / 2 - 1);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const a = j * 5 + i; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    const disc = new THREE.BufferGeometry(); disc.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); disc.setIndex(idx);
    const aSlope = dyn(2), blob = set([bucket(disc, blobMat(), 'scatter_bush_shade', { aSlope })], { aSlope }); scene.add(blob.parts[0]);
    built = { lods, casters, imp, blob };
  }
  const flush = (s) => {
    for (const mesh of s.parts) {
      const g = mesh.geometry, a = g.attributes.aInst, b = g.attributes.aInst2, n = s.list.length;
      for (let i = 0; i < n; i++) {
        const t = s.list[i];
        a.array[i * 4] = t.x; a.array[i * 4 + 1] = s.aSlope ? t.gy : t.y; a.array[i * 4 + 2] = t.z; a.array[i * 4 + 3] = s.aSlope ? t.br : t.k;
        b.array[i * 3] = t.yaw; b.array[i * 3 + 1] = t.tone; b.array[i * 3 + 2] = s.fade[i] ?? 2;
        if (s.aImp) { const m = meta[t.v]; s.aImp.array[i * 3] = t.v; s.aImp.array[i * 3 + 1] = m.quadW; s.aImp.array[i * 3 + 2] = m.quadH; }
        if (s.aSlope) { s.aSlope.array[i * 2] = t.sx; s.aSlope.array[i * 2 + 1] = t.sz; }
      }
      for (const at of [a, b, s.aImp, s.aSlope]) { if (!at) continue; at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true; }
      g.instanceCount = n; mesh.visible = n > 0;
    }
  };
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere(), last = new THREE.Matrix4();
  let all = null;
  const put = (s, t, f) => { s.fade[s.list.length] = f; s.list.push(t); };
  function update(camera) {
    if (!built) { build(); all = [...built.lods.flat(), ...built.casters, built.imp, built.blob]; }
    camera.updateMatrixWorld();
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let moved = false; for (let i = 0; i < 16; i++) if (Math.abs(pm.elements[i] - last.elements[i]) > 1e-3) { moved = true; break; }
    if (!moved) return;
    last.copy(pm); frustum.setFromProjectionMatrix(pm);
    const cp = camera.position, zoom = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(31));
    for (const s of all) s.list.length = 0;
    for (const t of list) t.d = Math.hypot(t.x - cp.x, t.z - cp.z);
    list.sort((a, b) => a.d - b.d);
    for (const t of list) {
      if (t.d < 65) built.casters[t.v].list.push(t);
      const d = t.d * zoom;
      if (d > FAR1) continue;
      ball.center.set(t.x, t.y + t.r * 0.3, t.z); ball.radius = t.r;
      if (!frustum.intersectsSphere(ball)) continue;
      if (t.d < 55) built.blob.list.push(t);
      const near = built.lods[t.v][0], mid = built.lods[t.v][1], imp = built.imp;
      if (d < D01 - B01) put(near, t, 2);
      else if (d < D01 + B01) { const f = (d - D01 + B01) / (2 * B01); put(mid, t, f); put(near, t, f - 1); }
      else if (d < D12 - B12) put(mid, t, 2);
      else if (d < D12 + B12) { const f = (d - D12 + B12) / (2 * B12); put(imp, t, f); put(mid, t, f - 1); }
      else put(imp, t, d < FAR0 ? 2 : (FAR1 - d) / (FAR1 - FAR0));
    }
    for (const s of all) flush(s);
  }
  return { add, update, list, meta, get count() { return list.length; } };
}
