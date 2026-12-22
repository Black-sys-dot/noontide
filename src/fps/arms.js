/**
 * The Surveyor's first-person arms (public/assets/player/arms_fp.glb, built by tools/player/build_arms.py).
 * The GLB is authored in the Arcflare's own model space, so it is parented to the gun model and follows every viewmodel motion
 * (vmHolder: bob, sway, aim, recoil, sprint, reload tilt). On top of that: the right index squeezes with the trigger node, and the
 * left hand has its own life: at the hip it is down out of the picture (one-handed hold), it comes up with the aim blend into the
 * two-handed grip, does the cell swap following the gun's `cell` node, and drinks a tonic.
 * Poses are one-frame clips in the GLB: grip / squeeze, gripaim / squeezeaim (right), support / relaxed / pinch / seat / bottle (left).
 * The right hand turns behind the backstrap as the aim blend comes in (gripaim + the mesh's `aim` morph target).
 */
import * as THREE from 'three';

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
  const armL = bones.forearm_L, off = V(0, 0, 0);
  model.add(root);
  // where the bottle anchor sits relative to the forearm while holding it (constant: the fingers do not move during the sip)
  const anchorInArm = new THREE.Matrix4();
  if (anchor && armL) { blend([['bottle', 1]], leftNames); model.updateWorldMatrix(true, true); anchorInArm.copy(armL.matrixWorld).invert().multiply(anchor.matrixWorld); }
  blend([['support', 1]], leftNames); blend([['grip', 1]], rightNames);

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
  // captures only: ?armr=<s> freezes the cell reload at that time, ?armads=<0..1> freezes the hip-to-aim blend
  const Q = new URLSearchParams(location.search), dbgR = parseFloat(Q.get('armr')), dbgA = parseFloat(Q.get('armads')), dbgS = parseFloat(Q.get('armsprint'));
  /** called once a frame after the gun's own node animation. S = fps state, P = player, cell = {n, pos} gun cell node */
  function update(dt, { S, P, C, ads, cooldown, cell, trigger }) {
    if (dbgA >= 0 && C) C.aimT = dbgA;
    if (dbgR >= 0 && S.reload) S.reload.t = dbgR;
    if (dbgS >= 0 && P) { P.sprint = true; P.grounded = true; P.speed = 6; P.phase = dbgS; } // ?armsprint=<phase>
    // right hand: locked to the grip (hip hold, or turned behind the backstrap when aiming), only the trigger finger moves
    const pull = Math.min(1, Math.max(0, trigger || 0)), aim = ss(0.05, 0.95, ads);
    blend([['grip', (1 - aim) * (1 - pull)], ['squeeze', (1 - aim) * pull], ['gripaim', aim * (1 - pull)], ['squeezeaim', aim * pull]], rightNames);
    for (const m of morphs) m.morphTargetInfluences[0] = aim;

    const r = S.reload;
    let support = ss(0.05, 0.95, ads), pinch = 0, seat = 0, bottle = 0;
    let relaxed = 1 - support;
    off.set(0, 0, 0);
    if (r && r.kind === 'cell') {
      const rt = r.t, k = ss(0.02, 0.30, rt) * (1 - ss(1.42, 1.74, rt));                     // comes up from below, leaves again
      const palm = ss(1.18, 1.30, rt);                                                     // fingers open, the palm drives the cell home
      pinch = k * (1 - palm); seat = k * palm; support *= 1 - k; relaxed *= 1 - k;
      if (cell) off.subVectors(cell.n.position, cell.pos).multiplyScalar(k);              // the hand carries the cell
      const away = ss(0.60, 0.84, rt) * (1 - ss(0.90, 1.12, rt));                         // ...drops the spent one, fetches a fresh one
      off.x -= 0.075 * away; off.y -= 0.085 * away; off.z += 0.06 * away;
      const slap = Math.sin(Math.min(1, Math.max(0, (rt - 1.28) / 0.18)) * Math.PI);
      off.y += 0.012 * slap - 0.02 * palm * (1 - ss(1.28, 1.34, rt));
    }

    // tonic: the cooldown timer starts at `cooldown` the moment it is used
    const tt = dbgT >= 0 ? dbgT : S.tonic > 0 ? cooldown - S.tonic : 99;
    let drinkW = 0;
    if (tt < DRINK && anchor && !r) {
      drinkW = ss(0.06, 0.45, tt) * (1 - ss(1.15, DRINK, tt));
      bottle = ss(0.04, 0.25, tt) * (1 - ss(1.3, DRINK, tt));
      support *= 1 - bottle; relaxed *= 1 - bottle;
    }
    if (tonic) tonic.visible = tt > 0.12 && tt < 1.42 && !r;

    blend([['support', support], ['relaxed', relaxed], ['pinch', pinch], ['seat', seat], ['bottle', bottle]], leftNames);
    armL.position.add(off);
    if (drinkW > 0) {
      const tip = ss(0.45, 0.78, tt) * (1 - ss(1.08, 1.3, tt));
      bottleAt(V(-0.11 + 0.055 * tip, -0.17 + 0.06 * tip - 0.14 * (1 - drinkW), -0.56 + 0.08 * tip),
        V(-0.45 + 0.50 * tip, 0.92 - 0.25 * tip, -0.10 + 0.55 * tip), V(-0.56, -0.51, -0.55));
      armL.position.lerp(_bp, drinkW); armL.quaternion.slerp(_bq, drinkW);
    }
  }
  return { root, update };
}
