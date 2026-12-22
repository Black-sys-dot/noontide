import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSET_BASE } from '../core/config.js';
import { createLocomotion } from './locomotion.js';
import { createSpringBones } from './springBones.js';

/**
 * The Surveyor on the Quaternius UAL skeleton (surveyor_rigged.glb). Same public API as createSurveyor's result
 * ({root, sockets, update(dt,a), setGoggles, setVisibility, dispose}) plus fire(), reload(), loco (locomotion controller).
 * Origin at the feet, +Z forward (player.js rotates the model by bodyYaw + PI).
 * The default body is surveyor_player_v2.glb (tools/player): same skeleton and clip names, carries the Arcflare at its `grip_R` node. ?char=1 = the old one.
 */
export const PLAYER_URL = `${ASSET_BASE}player/surveyor_player.glb`; // Quaternius UBC base + fitted outfit (tools/rig/player), clips retargeted at build time
export const PLAYER_V2_URL = `${ASSET_BASE}player/surveyor_player_v2.glb`; // tools/player/build_body.py
const GUN_URL = `${ASSET_BASE}weapons/arcflare_fp_v2.glb`;
const oldChar = () => new URLSearchParams(location.search).get('char') === '1';
export const RIGGED_URL = `${ASSET_BASE}surveyor_hero/surveyor_rigged.glb`; // old AI-mesh rig: fallback only (or ?legacy)
let _tpl = null, _legacy = false;
async function tryUrl(url) { const res = await fetch(url, { method: 'HEAD' }); if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) throw new Error('missing ' + url); }
export async function loadRigged(ctx) {
  if (!_tpl) _tpl = (async () => {
    let url = oldChar() ? PLAYER_URL : PLAYER_V2_URL, gun = null;
    if (url === PLAYER_V2_URL) { try { await tryUrl(url); gun = (await ctx.assets.gltf.loadAsync(GUN_URL)).scene; } catch (e) { console.warn('[surveyor] v2 body / gun unavailable:', e.message || e); url = PLAYER_URL; } }
    try { if (new URLSearchParams(location.search).has('legacy')) throw new Error('legacy'); await tryUrl(url); } catch { url = RIGGED_URL; _legacy = true; await tryUrl(url); }
    const g = await ctx.assets.gltf.loadAsync(url);
    g.scene.userData.animations = g.animations;
    g.scene.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; for (const m of [].concat(o.material)) { if (!m) continue; if (m.map) m.map.colorSpace = THREE.SRGBColorSpace; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = ctx.assets.aniso; } });
    if (_legacy) patchBody(g.scene);
    else if (url === PLAYER_V2_URL) dressV2(g.scene, gun);
    return g;
  })();
  const g = await _tpl; const scene = cloneSkinned(g.scene); scene.userData.animations = g.animations; return scene;
}

/**
 * Body material fix (the albedo is a KTX2 so it cannot be re-baked offline): per-vertex masks from the skin weights (coat = spine/arms/hips/coat chains, glove = hands),
 * then in the fragment shader (1) the coat albedo luminance is pulled toward the atlas mean using a heavily blurred (high-mip) copy of the albedo, so the large blotchy
 * light/dark patches flatten while seams, colour and fine detail (albedo / blurred) are kept; (2) gloves are desaturated / darkened toward worn leather.
 */
const COAT_MIX = 1.0, GLOVE_COL = [0.075, 0.042, 0.022];
function patchBody(scene) {
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.material || !o.material.map) return;
    const names = o.skeleton.bones.map((b) => b.name);
    const coatW = names.map((n) => /^coat_|^spine|^chest|^upper_arm|^forearm|^shoulder|^hips/.test(n) ? 1 : 0);
    const gloveW = names.map((n) => /^hand_/.test(n) ? 1 : 0);
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, N = si.count, mask = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k), j = si.getComponent(i, k); mask[i * 2] += w * coatW[j]; mask[i * 2 + 1] += w * gloveW[j]; }
    o.geometry.setAttribute('aBodyMask', new THREE.BufferAttribute(mask, 2));
    const m = o.material; m.userData.bodyFix = true; m.aoMap = null; // the baked AO (ORM red) carries the camo-like blotches (demo tuneMaterial re-sets the intensity, so drop the map)
    const mine = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aBodyMask;\nvarying vec2 vBodyMask;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBodyMask = aBodyMask;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBodyMask;').replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          vec3 lowC = textureLod( map, vMapUv, 6.0 ).rgb, meanC = textureLod( map, vec2(0.5), 11.0 ).rgb;
          float lowL = max( dot( lowC, vec3(0.299,0.587,0.114) ), 1e-3 ), meanL = dot( meanC, vec3(0.299,0.587,0.114) );
          float gain = clamp( meanL / lowL, 0.3, 3.0 ); // in the (already sRGB-decoded, linear) texture domain
          float cm = smoothstep( 0.35, 0.8, vBodyMask.x ) * (1.0 - smoothstep( 0.2, 0.6, vBodyMask.y ));
          sampledDiffuseColor.rgb *= mix( 1.0, gain, cm * ${COAT_MIX.toFixed(2)} );
          float gl = smoothstep( 0.12, 0.5, vBodyMask.y ); float L = dot( sampledDiffuseColor.rgb, vec3(0.299,0.587,0.114) );
          sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3(${GLOVE_COL.join(',')}) * (0.55 + 1.6 * L), gl * 0.95 );
          diffuseColor *= sampledDiffuseColor;
        #endif`);
    };
    // the game / demo re-assign onBeforeCompile + customProgramCacheKey (patchStandard): keep theirs and run ours on top (ours is applied last, theirs keeps '#include <map_fragment>')
    let innerOBC = null, innerKey = null;
    Object.defineProperty(m, 'onBeforeCompile', { configurable: true, get: () => (sh, r) => { if (innerOBC) innerOBC(sh, r); mine(sh); }, set: (fn) => { innerOBC = fn; } });
    Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, get: () => () => (innerKey ? innerKey() : 'std') + '|bodyfix1', set: (fn) => { innerKey = fn; } });
    m.needsUpdate = true;
  });
}

/**
 * v2 body: the gun goes to the `grip_R` node; the near-black outfit keeps its values (the demo lifts dark albedo for the old AI textures, which would turn it grey)
 * and the lime is tamed so it glows without blowing out at noon.
 */
function dressV2(scene, gun) {
  const grip = scene.getObjectByName('grip_R');
  if (grip && gun) { gun.name = 'arcflare_3p'; gun.traverse((o) => { if (o.name === 'charm') o.visible = false; if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; for (const m of [].concat(o.material)) if (m.emissiveIntensity > 1) m.emissiveIntensity *= 0.5; } }); grip.add(gun); }
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const m = o.material;
    if (/^head_/.test(m.name)) return dressHead(m);
    if (m.emissiveMap) m.emissiveIntensity *= 0.62;
    let inner = null, key = null;
    Object.defineProperty(m, 'onBeforeCompile', { configurable: true, get: () => (sh, r) => { if (inner) inner(sh, r); sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb = lc;', 'diffuseColor.rgb = mix(diffuseColor.rgb, lc, 0.5);'); }, set: (fn) => { inner = fn; } });
    Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, get: () => () => (key ? key() : 'std') + '|surveyor2', set: (fn) => { key = fn; } });
  });
}

/**
 * The head (tools/player/build_head.py) is painted anime art, so it is lit flatter than the world: the scene's light on it is compressed into a light two-tone
 * ramp (still warm at dawn / dusk, never black in shade, never washed out at noon), with a thin lime / cool rim. No dark-albedo lift: the hair stays black.
 */
const HEAD_LOOK = {
  head_face: { ramp: [0.94, 1.12], rim: [0.035, 0.060, 0.010], emissive: 1.7, floor: 0.30 },
  head_hair: { ramp: [1.35, 1.75], rim: [0.030, 0.046, 0.020], emissive: 0.85, floor: 0.0 },
};
function dressHead(m) {
  const L = HEAD_LOOK[m.name] || HEAD_LOOK.head_hair, f = (v) => v.toFixed(3);
  if (m.emissiveMap) m.emissiveIntensity = L.emissive;
  if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
  const toon = `
    {
      vec3 hAlb = max( diffuseColor.rgb, vec3( 0.002 ) );
      vec3 hIrr = ( mix( hDirect, reflectedLight.directDiffuse, 0.3 ) + reflectedLight.indirectDiffuse ) / hAlb;   // world shadow mostly softened away
      float hK = max( dot( hIrr, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
      vec3 hHue = mix( vec3( 1.0 ), hIrr / hK, 0.55 );
      float hS = max( sqrt( hK ), ${f(L.floor)} );                                                  // soft exposure: keeps the time of day, halves the contrast
      float hLit = hS * mix( ${f(L.ramp[0])}, ${f(L.ramp[1])}, smoothstep( 0.45, 1.05, hS ) );
      float hRim = smoothstep( 0.62, 0.92, 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 ) );
      outgoingLight = hAlb * hHue * hLit + totalSpecular * 0.2 + totalEmissiveRadiance + vec3( ${L.rim.map(f).join(', ')} ) * hRim * ( 0.35 + hS );
    }
  `;
  let inner = null, key = null;
  Object.defineProperty(m, 'onBeforeCompile', { configurable: true, get: () => (sh, r) => {
    if (inner) inner(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb = lc;', '').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nvec3 hDirect = reflectedLight.directDiffuse;').replace('#include <opaque_fragment>', toon + '#include <opaque_fragment>');
  }, set: (fn) => { inner = fn; } });
  Object.defineProperty(m, 'customProgramCacheKey', { configurable: true, get: () => () => (key ? key() : 'std') + '|' + m.name + '3', set: (fn) => { key = fn; } });
  m.needsUpdate = true;
}

/** weapon grip: the holder is a child of hand_R; its rotation is derived from the Pistol_Aim_Neutral pose (barrel +Z along the body, +Y up), then offset by GRIP */
export const GRIP = { pos: new THREE.Vector3(0, 0.07, 0.0), euler: new THREE.Euler(0, 0, 0) };

/** rigid props (modular Surveyor): placed in the body's rest frame (g-local metres, +Z forward, glTF Y up), scale `f` in g-local units, anchor = which bbox point is the pivot */
const PROPS_LEGACY = {
  hat: { id: 'surveyor_hat', bone: 'head', pos: [0, 1.655, 0.01], rotY: Math.PI, f: 1.14, anchor: 'bottom' },
  satchel: { id: 'surveyor_satchel', bone: 'hips', pos: [0.30, 0.97, -0.01], rotY: -Math.PI / 2, f: 0.74, anchor: 'top', swing: 0.15 },
  tube: { id: 'surveyor_map_tube', bone: 'spine_002', pos: [-0.015, 1.10, -0.205], rotY: 0, rotZ: 0.6, rotX: 0.06, f: 0.78, anchor: 'center' },
};

export const PROPS_UBC = {
  hat: { id: 'surveyor_hat', bone: 'head', pos: [0, 1.715, 0.005], rotY: Math.PI, f: 1.12, anchor: 'bottom' },
  satchel: { id: 'surveyor_satchel', bone: 'hips', pos: [0.36, 0.93, -0.02], rotY: -Math.PI / 2, f: 0.74, anchor: 'top', swing: 0.15 },
  tube: { id: 'surveyor_map_tube', bone: 'spine_002', pos: [-0.015, 1.14, -0.215], rotY: 0, rotZ: 0.6, rotX: 0.06, f: 0.78, anchor: 'center' },
};
export const PROPS = new Proxy({}, { get: (_, k) => (_legacy ? PROPS_LEGACY : PROPS_UBC)[k], ownKeys: () => Reflect.ownKeys(_legacy ? PROPS_LEGACY : PROPS_UBC), getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: (_legacy ? PROPS_LEGACY : PROPS_UBC)[k] }) });
async function attachProps(ctx, g, springs, HEIGHT, sockets, restM) {
  let sm = null; g.traverse((o) => { if (o.isSkinnedMesh && !sm) sm = o; }); if (!sm) return;
  const bones = sm.skeleton.bones;
  for (const [key, def] of Object.entries(PROPS)) {
    try {
      const bi = bones.findIndex((b) => b.name === def.bone); if (bi < 0) continue;
      const o = await ctx.assets.load(def.id); if (o.userData.placeholder) continue;
      o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
      const bb = new THREE.Box3().setFromObject(o); const c = bb.getCenter(new THREE.Vector3());
      o.position.set(-c.x, def.anchor === 'bottom' ? -bb.min.y : def.anchor === 'top' ? -bb.max.y : -c.y, -c.z);
      const inner = new THREE.Group(); inner.add(o);
      const Mb = restM[def.bone]; // bone rest matrix in the body (g) frame, captured before any animation (the skin's inverse binds carry the quantisation transform)
      const Mp = new THREE.Matrix4().compose(new THREE.Vector3(...def.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(def.rotX || 0, def.rotY || 0, def.rotZ || 0, 'YXZ')), new THREE.Vector3().setScalar(def.f));
      const Ml = Mb.clone().invert().multiply(Mp);
      const holder = new THREE.Group(); holder.name = 'prop_' + key; Ml.decompose(holder.position, holder.quaternion, holder.scale); holder.add(inner); bones[bi].add(holder);
      if (def.swing) { // pivot at the top (strap hang point): the pendulum swings the whole holder about its own origin
        inner.position.y = 0; springs.addPendulum(holder, def.swing);
        // pendulum length is in g-local metres: the bob hangs swing metres below the pivot
      }
      sockets[key] = holder;
    } catch (e) { console.warn('[surveyor] prop', key, e.message || e); }
  }
}

export function createRiggedSurveyor(ctx, g) {
  const root = new THREE.Group(); root.name = 'surveyor';
  const lean = new THREE.Group(); root.add(lean);
  const fit = new THREE.Group(); fit.name = 'surveyor_fit'; lean.add(fit); fit.add(g);
  const HEIGHT = _legacy ? 0.95 : 0.985; // the UBC body is 1.81 m (hair); with the hat the Surveyor stands ~1.85 m
  fit.scale.setScalar(_legacy ? 1 : HEIGHT);
  const restM = {}; { root.updateMatrixWorld(true); const ig = g.matrixWorld.clone().invert(); for (const k of ['head', 'hips', 'spine_002']) { const b = g.getObjectByName(k); if (b) restM[k] = ig.clone().multiply(b.matrixWorld); } }
  const loco = createLocomotion(g, g.userData.animations);
  const B = loco.bones;
  const springs = createSpringBones(g);
  const _rp = new THREE.Vector3(), _ev = new THREE.Vector3(), _rq = new THREE.Quaternion();
  const v2 = !!g.getObjectByName('grip_R');
  if (!v2) attachProps(ctx, g, springs, HEIGHT, {}, restM).catch(() => {});
  // sockets
  const holderR = new THREE.Group(); holderR.name = 'socket_handR'; B.handR.add(holderR);
  const holderL = new THREE.Group(); holderL.name = 'socket_handL'; B.handL.add(holderL);
  // v2 carries its own Arcflare: whatever the demo puts in the right-hand socket (the old revolver / carbine) goes into a hidden sink, and our gun follows its visibility
  const sink = new THREE.Group(); sink.visible = !v2; holderR.add(sink);
  const gun3 = v2 ? g.getObjectByName('arcflare_3p') : null;
  const sockets = { handR: v2 ? sink : holderR, handL: holderL, head: B.head };
  // derive the grip rotation from the library's aim pose
  loco.poseClip('Pistol_Aim_Neutral', 0); root.updateMatrixWorld(true);
  { const qh = B.handR.getWorldQuaternion(new THREE.Quaternion()), qb = root.getWorldQuaternion(new THREE.Quaternion());
    holderR.quaternion.copy(qh.invert().multiply(qb)); holderR.position.copy(GRIP.pos).divideScalar(HEIGHT);
    const qh2 = B.handL.getWorldQuaternion(new THREE.Quaternion()); holderL.quaternion.copy(qh2.invert().multiply(qb)); }
  loco.unfreeze();
  const gSock = new THREE.Quaternion().setFromEuler(GRIP.euler); holderR.quaternion.multiply(gSock);
  const parts = null;
  let curVis = 'full';
  const _fw = new THREE.Vector3();
  const A = { groundAt: null, groundY: 0, modelObj: root };

  function update(dt, a) {
    const sc = fit.scale.y;
    root.getWorldPosition(_fw); A.groundY = _fw.y; A.modelObj = root;
    a.groundAt = a.groundAt || ctx.groundAt || null; A.groundAt = a.groundAt;
    const loA = Object.assign(a, { groundY: A.groundY, modelObj: root, fp: curVis === 'shadow' });
    loco.update(dt, loA);
    fit.position.y = loco.state.groundOffset;
    if (gun3) gun3.visible = !sink.children.length || sink.children.some((c) => c.visible) || curVis === 'shadow';
    // coat / satchel secondary motion (after the pose + IK). When the controller says we move but the body does not (capture poses), feed the virtual velocity.
    root.getWorldPosition(_rp); const real = _rp.distanceTo(A.lastPos || _rp) / Math.max(dt, 1e-4); A.lastPos = (A.lastPos || new THREE.Vector3()).copy(_rp);
    let ev = null; if (real < 0.2 && (a.speed || 0) > 0.3) { root.getWorldQuaternion(_rq); ev = _ev.set(-(a.right || 0), 0, a.fwd || 0).applyQuaternion(_rq); }
    springs.update(dt, ev);
    // lean the whole body a touch into acceleration (weight)
    const ax = THREE.MathUtils.clamp((a.accelRight || 0) * 0.006, -0.08, 0.08), af = THREE.MathUtils.clamp((a.accelFwd || 0) * 0.004, -0.07, 0.09);
    // a mild lean into the travel direction (the pelvis itself stays square to the aim): roll for strafing, pitch for fwd/back
    const k = a.grounded ? Math.min(1, (a.speed || 0) / 2) : 0, lz = -THREE.MathUtils.clamp((a.right || 0) * 0.022, -0.07, 0.07) * k, lx = THREE.MathUtils.clamp((a.fwd || 0) * 0.008, -0.03, 0.045) * k;
    lean.rotation.z += (-ax * (a.grounded ? 1 : 0) + lz - lean.rotation.z) * Math.min(1, dt * 8); lean.rotation.x += (af * (a.grounded ? 1 : 0) + lx - lean.rotation.x) * Math.min(1, dt * 8);
    void sc;
  }
  function setVisibility(mode) {
    if (mode === curVis) return; curVis = mode; root.visible = mode !== 'hidden';
    const draw = mode === 'full';
    root.traverse((o) => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.colorWrite = draw; m.depthWrite = draw ? (m.userData._dw ?? (m.transparent ? false : true)) : false; } } });
  }
  return {
    root, sockets, update, setGoggles() {}, setVisibility, dispose() { root.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); },
    isPlaceholder: false, hasClips: true, rigless: false, parts, setSupportHand: (o, q) => loco.setSupport(o, q), fire: () => loco.fire(), reload: () => loco.reload(), loco, rigged: true,
  };
}
