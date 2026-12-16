import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSET_BASE } from '../core/config.js';
import { createLocomotion } from './locomotion.js';
import { createSpringBones } from './springBones.js';

/**
 * The Surveyor on the Quaternius UAL skeleton (surveyor_rigged.glb). Same public API as createSurveyor's result
 * ({root, sockets, update(dt,a), setGoggles, setVisibility, dispose}) plus fire(), reload(), loco (locomotion controller).
 * Origin at the feet, +Z forward (player.js rotates the model by bodyYaw + PI). Mesh is 1.80 m incl. the hat; scaled to the manifest height.
 */
export const RIGGED_URL = `${ASSET_BASE}surveyor_hero/surveyor_rigged.glb`;
let _tpl = null;
export async function loadRigged(ctx) {
  if (!_tpl) _tpl = (async () => {
    const res = await fetch(RIGGED_URL, { method: 'HEAD' });
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) throw new Error('rigged surveyor missing');
    const g = await ctx.assets.gltf.loadAsync(RIGGED_URL);
    g.scene.userData.animations = g.animations;
    g.scene.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; for (const m of [].concat(o.material)) { if (!m) continue; if (m.map) m.map.colorSpace = THREE.SRGBColorSpace; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = ctx.assets.aniso; } });
    return g;
  })();
  const g = await _tpl; const scene = cloneSkinned(g.scene); scene.userData.animations = g.animations; return scene;
}

/** weapon grip: the holder is a child of hand_R; its rotation is derived from the Pistol_Aim_Neutral pose (barrel +Z along the body, +Y up), then offset by GRIP */
export const GRIP = { pos: new THREE.Vector3(0, 0.07, 0.0), euler: new THREE.Euler(0, 0, 0) };

/** rigid props (modular Surveyor): placed in the body's rest frame (g-local metres, +Z forward, glTF Y up), scale `f` in g-local units, anchor = which bbox point is the pivot */
export const PROPS = {
  hat: { id: 'surveyor_hat', bone: 'head', pos: [0, 1.655, 0.01], rotY: Math.PI, f: 1.14, anchor: 'bottom' },
  satchel: { id: 'surveyor_satchel', bone: 'hips', pos: [0.30, 0.97, -0.01], rotY: -Math.PI / 2, f: 0.74, anchor: 'top', swing: 0.15 },
  tube: { id: 'surveyor_map_tube', bone: 'spine_002', pos: [-0.015, 1.10, -0.205], rotY: 0, rotZ: 0.6, rotX: 0.06, f: 0.78, anchor: 'center' },
};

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
  const HEIGHT = 0.95; // body mesh is 1.78 m without the hat; with the hat the Surveyor stands ~1.82 m fit.scale.setScalar(HEIGHT);
  const restM = {}; { root.updateMatrixWorld(true); const ig = g.matrixWorld.clone().invert(); for (const k of ['head', 'hips', 'spine_002']) { const b = g.getObjectByName(k); if (b) restM[k] = ig.clone().multiply(b.matrixWorld); } }
  const loco = createLocomotion(g, g.userData.animations);
  const B = loco.bones;
  const springs = createSpringBones(g);
  const _rp = new THREE.Vector3(), _ev = new THREE.Vector3(), _rq = new THREE.Quaternion();
  attachProps(ctx, g, springs, HEIGHT, {}, restM).catch(() => {});
  // sockets
  const holderR = new THREE.Group(); holderR.name = 'socket_handR'; B.handR.add(holderR);
  const holderL = new THREE.Group(); holderL.name = 'socket_handL'; B.handL.add(holderL);
  const sockets = { handR: holderR, handL: holderL, head: B.head };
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
