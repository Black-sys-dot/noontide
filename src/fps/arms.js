/**
 * The Surveyor's first-person arms (public/assets/player/arms_fp.glb, built by tools/player/build_arms.py).
 * The GLB is authored in the Arcflare's own model space, so it is parented to the gun model and follows every viewmodel motion
 * (vmHolder: bob, sway, aim, recoil, sprint, reload tilt). On top of that: the right index squeezes with the trigger node, and the
 * left hand has its own life: at the hip it is down out of the picture (one-handed hold), it comes up with the aim blend into the
 * two-handed grip, loads a fresh cell and drinks a tonic. The reload timeline comes from reload.js.
 *
 * Reload clips and nodes the GLB may carry (fallbacks in brackets): left 'cellhold' [pinch], left 'cellpalm' [the holding hand drives the cell home],
 * right 'spin' [grip with the other fingers opened], and an empty 'cell_anchor' under hand_L. cell_anchor's frame is
 * the gun's `cell` node frame: same origin (the node's pivot) and same axes, so the cell sits in it with an identity
 * transform. Without it an anchor is derived from where the 'pinch' hand holds the seated cell.
 * Poses are one-frame clips in the GLB: grip / squeeze, gripaim / squeezeaim / spin (right), support / relaxed / pinch / seat / bottle /
 * cellhold / cellpalm (left).
 * The right hand turns behind the backstrap as the aim blend comes in (gripaim + the mesh's `aim` morph target).
 */
import * as THREE from 'three';
import { STRIKE_AXIS, STRIKE_FINGERS, STRIKE_SHIFT } from './reload.js';

export const ARMS_URL = '/assets/player/arms_fp.glb';
/** hip pose with arms: higher, closer to centre and canted a little so the gun and the right glove read (build_arms.py uses the same) */
export const ARMS_HIP = [0.21, -0.185, -0.68];
export const ARMS_HIP_ROT = [-0.03, 0.22, -0.3];

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function makeFlask() {
  const g = new THREE.Group(); g.name = 'tonic_flask';
  const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const add = (geo, mat, order = 0) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; g.add(m); return m; };
  add(lathe([[0, -0.047], [0.0165, -0.0465], [0.0182, -0.042], [0.0182, 0.004], [0, 0.0045]]),
    new THREE.MeshStandardMaterial({ color: 0x5f8f00, emissive: 0x6da000, emissiveIntensity: 0.35, roughness: 0.15 }));
  add(lathe([[0, -0.051], [0.019, -0.050], [0.021, -0.045], [0.021, 0.022], [0.019, 0.029], [0.0095, 0.039], [0.0082, 0.058], [0.0105, 0.0595], [0.0105, 0.064], [0.0075, 0.065]]),
    new THREE.MeshStandardMaterial({ color: 0xcfe4e0, roughness: 0.04, metalness: 0.15, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 2.2 }), 2);
  add(new THREE.CylinderGeometry(0.0078, 0.007, 0.016, 16).translate(0, 0.070, 0), new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9 }));
  add(new THREE.TorusGeometry(0.0092, 0.0012, 8, 24).rotateX(Math.PI / 2).translate(0, 0.056, 0), new THREE.MeshStandardMaterial({ color: 0xb5893a, roughness: 0.35, metalness: 1 }));
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#e6dcc0'; x.fillRect(0, 0, 512, 128); x.fillStyle = '#2a2b22';
  x.fillRect(0, 8, 512, 6); x.fillRect(0, 114, 512, 6); x.font = 'bold 40px serif'; x.textAlign = 'center';
  for (const u of [128, 384]) { x.fillText('TONIC', u, 98); x.beginPath(); x.moveTo(u - 26, 62); x.lineTo(u - 28, 24); x.lineTo(u - 12, 36); x.lineTo(u + 12, 36); x.lineTo(u + 28, 24); x.lineTo(u + 26, 62); x.closePath(); x.fill(); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  add(new THREE.CylinderGeometry(0.0214, 0.0214, 0.030, 24, 1, true).translate(0, -0.029, 0), new THREE.MeshStandardMaterial({ map, roughness: 0.85 }), 1);
  return g;
}

export async function createArms({ loader, model, camera, maxAniso = 8 }) {
  const gltf = await loader.loadAsync(ARMS_URL);
  const root = gltf.scene; root.name = 'fp_arms';
  let tonic = null; const morphs = [];
  root.traverse((o) => {
    if (o.morphTargetInfluences) morphs.push(o);
    if (o.name === 'tonic') tonic = o;
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
    for (const m of [].concat(o.material)) {
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = maxAniso;
      m.envMapIntensity = 1.15;
      if (m.emissiveMap) m.emissiveIntensity *= 0.62;
    }
  });
  const anchor = root.getObjectByName('tonic_anchor');
  if (tonic) tonic.visible = false;
  // the tonic bottle: glass, liquid, neck, cork and a paper label (+Y = neck, origin = where the fist closes)
  const flask = makeFlask(); flask.visible = false; anchor?.add(flask); if (anchor) tonic = flask;

  // ---- poses: { name: { boneName: { q, p } } }
  const bones = {}, poses = {};
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  for (const clip of gltf.animations) {
    const P = poses[clip.name] = {};
    for (const t of clip.tracks) {
      const i = t.name.lastIndexOf('.'), node = t.name.slice(0, i), prop = t.name.slice(i + 1);
      if (!bones[node]) continue;
      const e = P[node] ||= {};
      if (prop === 'quaternion') e.q = new THREE.Quaternion().fromArray(t.values);
      else if (prop === 'position') e.p = new THREE.Vector3().fromArray(t.values);
    }
  }
  const names = (side) => Object.keys(bones).filter((n) => n.endsWith('_' + side));
  const leftNames = names('L'), rightNames = names('R');
  const restQ = {}, restP = {};
  for (const n in bones) { restQ[n] = bones[n].quaternion.clone(); restP[n] = bones[n].position.clone(); }

  const _q = new THREE.Quaternion(), _p = new THREE.Vector3();
  /** weighted blend of poses onto the given bones; list = [[poseName, weight], ...] with the weights summing to 1 */
  function blend(list, set) {
    for (const n of set) {
      let acc = 0; const b = bones[n];
      for (const [name, w] of list) {
        if (w <= 0.0001) continue;
        const e = poses[name]?.[n]; const q = e?.q || restQ[n], p = e?.p || restP[n];
        if (!acc) { b.quaternion.copy(q); b.position.copy(p); acc = w; }
        else { acc += w; b.quaternion.slerp(q, w / acc); b.position.lerp(p, w / acc); }
      }
    }
  }

  // ---- left-arm helpers: the forearm bone is the arm's root, its parent space is the gun model
  const armL = bones.forearm_L;
  model.add(root);
  // where the bottle anchor sits relative to the forearm while holding it (constant: the fingers do not move during the sip)
  const anchorInArm = new THREE.Matrix4();
  if (anchor && armL) { blend([['bottle', 1]], leftNames); model.updateWorldMatrix(true, true); anchorInArm.copy(armL.matrixWorld).invert().multiply(anchor.matrixWorld); }
  // ---- reload poses, with stand-ins until the GLB has them
  const HOLD = poses.cellhold ? 'cellhold' : 'pinch', PALM = poses.cellpalm ? 'cellpalm' : HOLD;
  if (!poses.spin) {
    const S = poses.spin = {};
    for (const n of rightNames) {
      const g = poses.grip?.[n]; const e = S[n] = { q: (g?.q || restQ[n]).clone(), p: g?.p };
      if (/^(middle|ring|pinky)_/.test(n)) e.q.slerp(restQ[n], 0.7); else if (/^thumb_/.test(n)) e.q.slerp(restQ[n], 0.45);
    }
  }
  // the thrown gun: an open, spread hand waiting for it (grip fingers let go most of the way to the bind pose, then splayed)
  {
    const O = poses.open = {}, spread = { index: -0.13, middle: -0.02, ring: 0.10, pinky: 0.22 }, z = V(0, 0, 1), sq = new THREE.Quaternion();
    for (const n of rightNames) {
      const g = poses.grip?.[n], e = O[n] = { q: (g?.q || restQ[n]).clone(), p: g?.p };
      const m = /^(index|middle|ring|pinky|thumb)_0(\d)/.exec(n); if (!m) continue;
      e.q.slerp(restQ[n], m[1] === 'thumb' ? 0.7 : 0.94);
      if (m[2] === '1' && spread[m[1]] !== undefined) e.q.multiply(sq.setFromAxisAngle(z, spread[m[1]]));
    }
  }
  // loosely curled right hand (waiting), and the left hand cupped, palm up
  { const L = poses.loose = {}, C = poses.cup = {};
    for (const n of rightNames) { const g = poses.grip?.[n], e = L[n] = { q: (g?.q || restQ[n]).clone(), p: g?.p }; if (/^(index|middle|ring|pinky|thumb)_/.test(n)) e.q.slerp(restQ[n], /^index_/.test(n) ? 0.62 : 0.45); }
    for (const n of leftNames) { const a = poses.relaxed?.[n], e = C[n] = { q: (a?.q || restQ[n]).clone(), p: a?.p }; if (/^(index|middle|ring|pinky|thumb)_/.test(n)) e.q.copy(restQ[n]).slerp(poses[HOLD]?.[n]?.q || restQ[n], /^pinky_/.test(n) ? 0.8 : 0.55); }
  }
  const cellNode = model.getObjectByName('cell');
  let cellAnchor = root.getObjectByName('cell_anchor');
  if (!cellAnchor && cellNode && bones.hand_L) {
    cellAnchor = new THREE.Object3D(); cellAnchor.name = 'cell_anchor_fallback';
    blend([[HOLD, 1]], leftNames); model.updateWorldMatrix(true, true); cellNode.updateWorldMatrix(true, false);
    // the 'pinch' hand comes at the base plate from the side: turned a quarter turn about the cell it holds it from below,
    // palm under it and the cell standing clear above the fingers
    const c = cellNode.getWorldPosition(new THREE.Vector3()); const s = model.getWorldScale(new THREE.Vector3()).x;
    c.add(new THREE.Vector3(0, -0.012, 0.003).multiplyScalar(s).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion())));
    const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
    const turn = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    const hand = poses.cellhold ? bones.hand_L.matrixWorld.clone() : turn.multiply(bones.hand_L.matrixWorld);
    const rel = hand.invert().multiply(cellNode.matrixWorld);
    rel.decompose(cellAnchor.position, cellAnchor.quaternion, cellAnchor.scale); bones.hand_L.add(cellAnchor);
  }
  // where the cell sits relative to the left forearm in the holding pose (the free hand is placed by this too)
  const cellInArm = new THREE.Matrix4();
  if (cellAnchor && armL) { blend([[HOLD, 1]], leftNames); model.updateWorldMatrix(true, true); cellInArm.copy(armL.matrixWorld).invert().multiply(cellAnchor.matrixWorld).invert(); }
  blend([['support', 1]], leftNames); blend([['grip', 1]], rightNames);
  // the striking palm, in the hand bone's own frame: finger direction, palm normal, and the point that meets the base plate
  const palm = { q: new THREE.Quaternion(), at: V(0, 0, 0), ok: false };
  { const h = bones.hand_L, i1 = bones.index_01_L, m1 = bones.middle_01_L, p1 = bones.pinky_01_L, m3 = bones.middle_03_L;
    if (h && i1 && m1 && p1 && m3) {
      const at = (b) => b.getWorldPosition(V(0, 0, 0));
      blend([[HOLD, 1]], leftNames); model.updateWorldMatrix(true, true);
      const inv = h.matrixWorld.clone().invert(), curl = at(m3).applyMatrix4(inv);
      blend([[PALM, 1]], leftNames); model.updateWorldMatrix(true, true);
      const inv2 = h.matrixWorld.clone().invert(), F = at(m1).applyMatrix4(inv2), A = at(i1).applyMatrix4(inv2).sub(at(p1).applyMatrix4(inv2));
      const f = F.clone().normalize(), n = V(0, 0, 0).crossVectors(f, A).normalize(); if (n.dot(curl) < 0) n.negate();
      palm.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, n, V(0, 0, 0).crossVectors(f, n))).invert();
      const toModel = model.matrixWorld.clone().invert().multiply(h.matrixWorld), s = V(0, 0, 0).setFromMatrixScale(toModel).x;
      palm.at.copy(F).multiplyScalar(0.62).addScaledVector(n, 0.016 / s); palm.scale = s; palm.ok = true;
    } }
  // the right arm's parent in gun space: the reload moves the whole arm by a gun-space transform
  const armR = bones.forearm_R, parentR = new THREE.Matrix4(), parentRinv = new THREE.Matrix4();
  if (armR) { model.updateWorldMatrix(true, true); parentR.copy(model.matrixWorld).invert().multiply(armR.parent.matrixWorld); parentRinv.copy(parentR).invert(); }

  const _m = new THREE.Matrix4(), _cam = new THREE.Matrix4(), _des = new THREE.Matrix4(), _inv = new THREE.Matrix4();
  const _x = V(0, 0, 0), _y = V(0, 0, 0), _z = V(0, 0, 0), _s = V(1, 1, 1), _bp = V(0, 0, 0), _bq = new THREE.Quaternion();
  /** forearm transform (gun space) that puts the bottle at camera-space `pos` with its neck along `up` and the back of the hand along `back` */
  function bottleAt(pos, up, back) {
    _y.copy(up).normalize(); _z.copy(back).addScaledVector(_y, -back.dot(_y)).normalize(); _x.crossVectors(_y, _z);
    _des.makeBasis(_x, _y, _z).setPosition(pos);
    _cam.compose(camera.position, camera.quaternion, _s.set(1, 1, 1));
    model.updateWorldMatrix(true, false); _inv.copy(model.matrixWorld).invert();
    _des.premultiply(_cam).premultiply(_inv).multiply(_m.copy(anchorInArm).invert());
    _des.decompose(_bp, _bq, _s);
  }

  const dbgT = parseFloat(new URLSearchParams(location.search).get('armt')); // ?armt=<s>: freeze the tonic animation there (captures)
  const DRINK = 1.55; // seconds the tonic animation lasts
  // captures only (?armr=<s>, the reload freeze, lives in fps.js): ?armads=<0..1> freezes the hip-to-aim blend
  const Q = new URLSearchParams(location.search), dbgA = parseFloat(Q.get('armads')), dbgS = parseFloat(Q.get('armsprint'));
  const _T = new THREE.Matrix4(), _A = new THREE.Matrix4(), _R = new THREE.Matrix4(), _tp = V(0, 0, 0), _tq = new THREE.Quaternion(), _pp = V(0, 0, 0), _pq = new THREE.Quaternion(), _bs = V(1, 1, 1), _ax = V(0, 0, 0), _c = V(0, 0, 0), _st = V(0, 0, 0), _1 = V(1, 1, 1), _I = new THREE.Quaternion();
  const setForearm = (name, p, q) => { const e = poses[name]?.forearm_L; p.copy(e?.p || restP.forearm_L); q.copy(e?.q || restQ.forearm_L); };
  const handR = bones.hand_R, handL = bones.hand_L, _sw = new THREE.Matrix4(), _hm = new THREE.Matrix4(), _w = V(0, 0, 0), _wx = V(1, 0, 0), _wy = V(0, 1, 0), _qs = new THREE.Quaternion();
  /** swing the forearm about the wrist, round the view axis, leaving the hand exactly where it is (axis: gun space) */
  function swingArm(arm, hand, angle, axis) {
    if (!hand || Math.abs(angle) < 1e-4) return;
    arm.updateMatrix(); hand.updateMatrix(); _hm.multiplyMatrices(arm.matrix, hand.matrix); // the hand in the arm's parent space
    _w.setFromMatrixPosition(_hm); _ax.copy(axis).transformDirection(parentRinv); _qs.setFromAxisAngle(_ax, angle);
    arm.position.sub(_w).applyQuaternion(_qs).add(_w); arm.quaternion.premultiply(_qs); arm.updateMatrix();
    _sw.copy(arm.matrix).invert().multiply(_hm).decompose(hand.position, hand.quaternion, _bs);
  }
  /** place the left forearm for the reload: R = fps.js armsIn, cell = the gun's cell node, support = the aim blend */
  function reloadArm(R, cell, dir, support) {
    const rl = R.rl, h = rl.hand; if (!armL) return;
    // base placement: where the hand would be without a reload
    // (the lowered hand stays with the body: the gun's flick and roll must not swing it into view)
    setForearm('relaxed', _bp, _bq); _bp.applyMatrix4(R.unmove); _bq.premultiply(_q.setFromRotationMatrix(R.unmove));
    setForearm('support', _pp, _pq); _bp.lerp(_pp, support); _bq.slerp(_pq, support);
    if (h.w <= 0 || !cellAnchor || !cell) { armL.position.copy(_bp); armL.quaternion.copy(_bq); return; }
    // the forearm that puts the cell anchor on the reload's target
    _T.multiplyMatrices(R.cellM, cellInArm); _T.decompose(_tp, _tq, _bs);
    // the palm under the base, which smacks the cell home
    if (poses.cellpalm && h.palm > 0) { setForearm(PALM, _pp, _pq); const k = rl.protr; _pp.x += dir[0] * k; _pp.y += dir[1] * k; _pp.z += dir[2] * k;
      _tp.lerp(_pp, h.palm); _tq.slerp(_pq, h.palm); }
    armL.position.copy(_bp).lerp(_tp, h.w); armL.quaternion.copy(_bq).slerp(_tq, h.w);
    // palm up after the flick: the arm turns about its own length, the wrist flexes (only once the cell has left)
    if (rl.wrist[0]) armL.quaternion.multiply(_qs.setFromAxisAngle(_wy, rl.wrist[0]));
    if (handL) { if (rl.wrist[1]) handL.quaternion.multiply(_qs.setFromAxisAngle(_wx, rl.wrist[1])); } // (hand_L was posed afresh by the blend)
    if (palm.ok && handL && (rl.strike.aim > 0 || rl.strike.on > 0)) strike(R, cell, dir);
  }
  const _sq1 = new THREE.Quaternion(), _sq2 = new THREE.Quaternion(), _sq3 = new THREE.Quaternion(), _n = V(0, 0, 0), _f = V(0, 0, 0), _d = V(0, 0, 0), _b3 = V(0, 0, 0), _wp = V(0, 0, 0), _sp = V(0, 0, 0), _bm = new THREE.Matrix4(), _nm = new THREE.Matrix3();
  /** the forearm held at one angle from the lower left, the open palm driven up along it onto the base plate */
  function strike(R, cell, dir) {
    const rl = R.rl, S = rl.strike;
    _d.fromArray(STRIKE_AXIS).transformDirection(R.toModel);
    // where the hand is now (model space)
    _sq1.copy(armL.quaternion).multiply(handL.quaternion); // hand rotation
    _wp.copy(handL.position).multiply(armL.scale).applyQuaternion(armL.quaternion).add(armL.position);
    if (S.on > 0) { // where it strikes: palm up into the well (-dir), fingers away from the right hand
      _n.fromArray(dir).normalize().negate(); _f.fromArray(STRIKE_FINGERS).transformDirection(R.toModel); _f.addScaledVector(_n, -_f.dot(_n)).normalize();
      _sq2.setFromRotationMatrix(_bm.makeBasis(_f, _n, _b3.crossVectors(_f, _n))).multiply(palm.q);
      _sp.copy(palm.at).multiplyScalar(palm.scale).applyQuaternion(_sq2).negate().add(cell.pos).addScaledVector(_n, -(0.012 + rl.protr)).addScaledVector(_d, -S.travel);
      _sp.add(_b3.fromArray(STRIKE_SHIFT).applyMatrix3(_nm.setFromMatrix4(R.toModel)));
      _wp.lerp(_sp, S.on); _sq1.slerp(_sq2, S.on);
    }
    // the forearm: the pose's own wrist, turned as little as needed to lie along the axis
    _sq2.copy(poses[PALM]?.hand_L?.q || restQ.hand_L).invert(); _sq2.premultiply(_sq1);
    _f.copy(handL.position).normalize().applyQuaternion(_sq2); _sq3.setFromUnitVectors(_f, _d); _sq2.premultiply(_sq3);
    armL.quaternion.slerp(_sq2, S.aim);
    armL.position.copy(handL.position).multiply(armL.scale).applyQuaternion(armL.quaternion).negate().add(_wp);
    handL.quaternion.copy(armL.quaternion).invert().multiply(_sq1);
  }

  /** called once a frame after the gun's own node animation. S = fps state, P = player, cell = {n, pos} gun cell node */
  function update(dt, { S, P, C, ads, cooldown, cell, trigger, reload, cellDir }) {
    const rl = reload?.rl ?? null;
    if (dbgA >= 0 && C) C.aimT = dbgA;
    if (dbgS >= 0 && P) { P.sprint = true; P.grounded = true; P.speed = 6; P.phase = dbgS; } // ?armsprint=<phase>
    // right hand: locked to the grip (hip hold, or turned behind the backstrap when aiming), only the trigger finger moves
    const pull = Math.min(1, Math.max(0, trigger || 0)), aim = ss(0.05, 0.95, ads);
    const spin = rl ? rl.spinHand : 0, open = rl ? rl.open : 0, loose = rl ? rl.loose : 0, held = (1 - spin) * (1 - open - loose);
    blend([['grip', (1 - aim) * (1 - pull) * held], ['squeeze', (1 - aim) * pull * held], ['gripaim', aim * (1 - pull) * held], ['squeezeaim', aim * pull * held], ['spin', spin * (1 - open - loose)], ['open', open], ['loose', loose]], rightNames);
    if (rl && armR) { armR.updateMatrix(); _T.multiplyMatrices(parentRinv, reload.rightM).multiply(parentR).multiply(armR.matrix).decompose(armR.position, armR.quaternion, _bs); swingArm(armR, handR, rl.elbowR, reload.view); }
    for (const m of morphs) m.morphTargetInfluences[0] = aim * held;

    let support = ss(0.05, 0.95, ads), bottle = 0;
    const ads01 = support;
    let relaxed = 1 - support, hold = 0, palm = 0;
    const r = S.reload || rl;
    let cup = rl ? rl.cup : 0, lw = 0; if (rl && rl.hand.w > 0) { const k = rl.hand.w, f = 1 - rl.hand.palm; hold = k * f * (1 - rl.hand.loose); lw = k * f * rl.hand.loose; palm = k * rl.hand.palm; support *= 1 - k; relaxed *= 1 - k; }

    // tonic: the cooldown timer starts at `cooldown` the moment it is used
    const tt = dbgT >= 0 ? dbgT : S.tonic > 0 && !S.tonicSilent ? cooldown - S.tonic : 99;
    let drinkW = 0;
    if (tt < DRINK && anchor && !r) {
      drinkW = ss(0.06, 0.45, tt) * (1 - ss(1.15, DRINK, tt));
      bottle = ss(0.04, 0.25, tt) * (1 - ss(1.3, DRINK, tt));
      support *= 1 - bottle; relaxed *= 1 - bottle;
    }
    if (tonic) tonic.visible = tt > 0.12 && tt < 1.42 && !r;

    const on = rl ? rl.strike.on : 0, off = 1 - on; // the strike has its own flat hand
    blend([['support', support * off], ['relaxed', (relaxed + lw * (1 - cup)) * off], ['cup', lw * cup * off], [HOLD, hold * off], [PALM, palm * off + on], ['bottle', bottle]], leftNames);
    if (rl) reloadArm(reload, cell, cellDir, ads01);
    if (drinkW > 0) {
      const tip = ss(0.45, 0.78, tt) * (1 - ss(1.08, 1.3, tt));
      bottleAt(V(-0.11 + 0.055 * tip, -0.17 + 0.06 * tip - 0.14 * (1 - drinkW), -0.56 + 0.08 * tip),
        V(-0.45 + 0.50 * tip, 0.92 - 0.25 * tip, -0.10 + 0.55 * tip), V(-0.56, -0.51, -0.55));
      armL.position.lerp(_bp, drinkW); armL.quaternion.slerp(_bq, drinkW);
    }
  }
  return { root, update, cellAnchor };
}
