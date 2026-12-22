import * as THREE from 'three';

/**
 * Locomotion animation controller for the Surveyor (public/assets/player/surveyor_player.glb: Quaternius UBC body, UAL clips retargeted onto it at build time,
 * bone names = the UAL names; see public/assets/anims/CREDITS.md).
 *
 * Layers (one AnimationMixer; every clip is split into a LOWER and an UPPER variant by bone name so the two halves blend independently and
 * each half's weights always sum to exactly 1):
 *   base      idle / walk / jog / sprint / crouch idle / crouch walk. One shared phase (speed -> cadence) so legs never cross while blending.
 *   air       jump start -> loop -> land (timers)
 *   upper     locomotion upper body <-> armed low-ready (pistol idle) <-> aim (Pistol_Aim_Up/Neutral/Down offset poses blended by camera pitch)
 *   one-shots fire (recoil) and reload on the upper half
 * Direction: the library has forward clips only. The pelvis is yawed toward the movement direction relative to the body and the three spine
 * bones counter-rotate so the torso keeps facing the aim (8-way strafe; back-pedal plays the cycle reversed). Turn in place drives the walk
 * cycle at turn-rate speed while the body rotates to the camera.
 * Grounding: `groundOffset` = how far the lowest foot is below the terrain (the surveyor lowers the model by it so no foot floats).
 */
export const CROUCH_DEPTH = 0.5; // 0..1 share of the library's (very deep) crouch clips blended in at full crouch
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const damp = (c, t, k, dt) => c + (t - c) * (1 - Math.exp(-k * dt));
const angDamp = (c, t, k, dt) => { const d = ((t - c + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return c + d * (1 - Math.exp(-k * dt)); };
const LOWER = /^(root|hips|thigh|shin|foot|toe)(_|$)/;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);

// nominal ground speed (m/s) of each cycle at native playback rate (estimated from foot travel); off = cycle fraction at which foot_L is most forward
export const CYC = {
  walk: { clip: 'Walk_Loop', speed: 0.95, off: 0.0 },
  jog: { clip: 'Jog_Fwd_Loop', speed: 3.2, off: 0.955 },
  sprint: { clip: 'Sprint_Loop', speed: 4.9, off: 0.875 },
  cwalk: { clip: 'Crouch_Fwd_Loop', speed: 0.8, off: 0.0 },
};
/** gameplay speeds (m/s) the controller is tuned for: playback rate = speed / stride, so the feet keep pace with the ground at every speed */
export const SPEEDS = { walk: 1.6, jog: 3.5, sprint: 6.0, crouch: 1.5 };

function split(clip) {
  const lo = [], up = [];
  for (const t of clip.tracks) { const n = t.name.split('.')[0]; (LOWER.test(n) ? lo : up).push(t.clone()); }
  return { lower: new THREE.AnimationClip(clip.name + '_lo', clip.duration, lo), upper: new THREE.AnimationClip(clip.name + '_up', clip.duration, up) };
}

export function createLocomotion(model, clips) {
  const byName = new Map(clips.map((c) => [c.name, c]));
  const mixer = new THREE.AnimationMixer(model);
  const bone = (n) => model.getObjectByName(n);
  const B = { hips: bone('hips'), s1: bone('spine_001'), s2: bone('spine_002'), s3: bone('spine_003'), footL: bone('foot_L'), footR: bone('foot_R'), handR: bone('hand_R'), handL: bone('hand_L'), head: bone('head') };
  const acts = {};
  const mk = (key, clipName, loop = true) => {
    const c = byName.get(clipName); if (!c) return null;
    const s = split(c); const e = { dur: c.duration, lo: mixer.clipAction(s.lower), up: mixer.clipAction(s.upper) };
    for (const a of [e.lo, e.up]) { a.setEffectiveWeight(0); a.play(); if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    acts[key] = e; return e;
  };
  mk('idle', 'Idle_Loop'); mk('walk', 'Walk_Loop'); mk('jog', 'Jog_Fwd_Loop'); mk('sprint', 'Sprint_Loop'); mk('cidle', 'Crouch_Idle_Loop'); mk('cwalk', 'Crouch_Fwd_Loop');
  mk('jstart', 'Jump_Start', false); mk('jloop', 'Jump_Loop'); mk('jland', 'Jump_Land', false);
  mk('pidle', 'Pistol_Idle_Loop'); mk('aimUp', 'Pistol_Aim_Up'); mk('aimMid', 'Pistol_Aim_Neutral'); mk('aimDown', 'Pistol_Aim_Down');
  mk('shoot', 'Pistol_Shoot', false); mk('reload', 'Pistol_Reload', false);
  for (const k of ['aimUp', 'aimMid', 'aimDown']) if (acts[k]) { for (const a of [acts[k].lo, acts[k].up]) { a.timeScale = 0; a.time = 0; } }
  const setW = (k, lo, up) => { const e = acts[k]; if (!e) return; e.lo.setEffectiveWeight(lo); e.up.setEffectiveWeight(up); };

  const S = { ph: 0, dirAng: 0, rev: false, aimT: 0, armedT: 0, jw: 0, jstate: 'ground', jt: 0, shootT: 9, reloadT: 9, reloading: false, groundOffset: 0, lowest: 0 };
  const W = { idle: 1, walk: 0, jog: 0, sprint: 0, cidle: 0, cwalk: 0 };
  let frozen = false, poseActs = [];

  /** cadence (cycles/s) of the shared phase at ground speed s */
  function cadence(s, crouch) {
    const wd = acts.walk?.dur || 1.33, jd = acts.jog?.dur || 0.92, sd = acts.sprint?.dur || 0.67, cd = acts.cwalk?.dur || 2.0;
    const sw = CYC.walk.speed * wd, sj = CYC.jog.speed * jd, ss = CYC.sprint.speed * sd, sc = CYC.cwalk.speed * cd; // stride lengths (m per cycle)
    let stride;
    if (s <= CYC.walk.speed) stride = sw;
    else if (s <= CYC.jog.speed) stride = lerp(sw, sj, (s - CYC.walk.speed) / (CYC.jog.speed - CYC.walk.speed));
    else stride = lerp(sj, ss, clamp((s - CYC.jog.speed) / (CYC.sprint.speed - CYC.jog.speed), 0, 1.4));
    return lerp(s / stride, s / sc, crouch);
  }

  /** a: {speed, fwd, right, crouch, grounded, turnRate, aim, aimPitch, armed, camera, groundAt?(x,z), groundY, modelObj} */
  function update(dt, a) {
    if (frozen) return;
    const sp = a.speed, cr = clamp(a.crouch, 0, 1) * CROUCH_DEPTH; // tactical crouch: the library crouch is a deep squat, blend only part of it in
    S.aimT = damp(S.aimT, a.aim ? 1 : 0, 12, dt); S.armedT = damp(S.armedT, a.armed ? 1 : 0, 7, dt);
    // ---- movement direction relative to the body (rig frame: character's right is -X; +angle turns +Z toward +X)
    const target = sp > 0.25 ? Math.atan2(-a.right, a.fwd) : S.dirAng;
    let t2 = target, rev = S.rev;
    if (sp > 0.25) { if (!rev && Math.abs(target) > 1.85) rev = true; else if (rev && Math.abs(target) < 1.35) rev = false; }
    if (rev) t2 = target - Math.sign(target || 1) * Math.PI;
    if (rev !== S.rev) { S.rev = rev; S.dirAng = t2; } else S.dirAng = angDamp(S.dirAng, t2, 12, dt);
    // ---- phase + base weights
    const air = a.grounded ? 0 : 1;
    const turnDrive = sp < 0.6 ? clamp(Math.abs(a.turnRate) / 2.2, 0, 1) * (1 - air) * 1.1 : 0;
    const eff = Math.max(sp, turnDrive);
    S.ph = (S.ph + cadence(eff, cr) * dt * (S.rev ? -1 : 1) + 8) % 1;
    const st = { idle: 0, walk: 0, jog: 0, sprint: 0 };
    if (eff < CYC.walk.speed) { const x = clamp(eff / CYC.walk.speed, 0, 1); st.idle = 1 - x; st.walk = x; }
    else if (eff < CYC.jog.speed) { const x = (eff - CYC.walk.speed) / (CYC.jog.speed - CYC.walk.speed); st.walk = 1 - x; st.jog = x; }
    else { const x = clamp((eff - CYC.jog.speed) / (CYC.sprint.speed - CYC.jog.speed), 0, 1); st.jog = 1 - x; st.sprint = x; }
    const cw = clamp(eff / CYC.cwalk.speed, 0, 1);
    const tg = { idle: st.idle * (1 - cr), walk: st.walk * (1 - cr), jog: st.jog * (1 - cr), sprint: st.sprint * (1 - cr), cidle: cr * (1 - cw), cwalk: cr * cw };
    for (const k in tg) W[k] = damp(W[k], tg[k], 14, dt);
    // ---- air state machine
    if (!a.grounded) {
      if (S.jstate === 'ground' || S.jstate === 'land') { S.jstate = 'start'; S.jt = 0; for (const x of [acts.jstart?.lo, acts.jstart?.up]) x?.reset().play(); }
      S.jt += dt; if (S.jstate === 'start' && S.jt > 0.42) S.jstate = 'loop';
    } else if (S.jstate === 'start' || S.jstate === 'loop') { S.jstate = 'land'; S.jt = 0; for (const x of [acts.jland?.lo, acts.jland?.up]) x?.reset().play(); }
    else if (S.jstate === 'land') { S.jt += dt; if (S.jt > 0.5) S.jstate = 'ground'; }
    const jt = { start: S.jstate === 'start' ? 1 : 0, loop: S.jstate === 'loop' ? 1 : 0, land: S.jstate === 'land' ? clamp(1.3 - S.jt * 2.3, 0, 1) : 0 };
    S.jw = damp(S.jw, Math.min(1, jt.start + jt.loop + jt.land), S.jstate === 'land' ? 9 : 22, dt);
    const jw = S.jw, jS = jt.start + jt.loop + jt.land || 1;
    // ---- upper-body layer split
    const ua = clamp(S.aimT, 0, 1), ur = clamp(S.armedT, 0, 1) * (1 - ua), ul = 1 - ua - ur;
    const pit = a.aimPitch || 0, upW = clamp(pit / 0.75, 0, 1), dnW = clamp(-pit / 0.75, 0, 1), mdW = 1 - upW - dnW;
    S.shootT += dt; if (S.reloading) { S.reloadT += dt; if (S.reloadT > (acts.reload?.dur || 1.67)) S.reloading = false; }
    const shootW = S.shootT < 0.5 ? 1 - clamp((S.shootT - 0.1) / 0.4, 0, 1) : 0;
    const rd = acts.reload?.dur || 1.67, reloadW = S.reloading ? Math.min(clamp(S.reloadT / 0.18, 0, 1), clamp((rd - S.reloadT) / 0.25, 0, 1)) : 0;
    const os = (1 - reloadW) * (1 - shootW);
    // ---- write weights (lower sums to 1; upper sums to 1)
    for (const k of ['idle', 'walk', 'jog', 'sprint', 'cidle', 'cwalk']) { const base = W[k] * (1 - jw); setW(k, base, base * ul * os); }
    setW('jstart', jw * jt.start / jS, jw * jt.start / jS * ul * os); setW('jloop', jw * jt.loop / jS, jw * jt.loop / jS * ul * os); setW('jland', jw * jt.land / jS, jw * jt.land / jS * ul * os);
    setW('pidle', 0, ur * os);
    setW('aimUp', 0, ua * upW * os); setW('aimMid', 0, ua * mdW * os); setW('aimDown', 0, ua * dnW * os);
    setW('shoot', 0, shootW * (1 - reloadW)); setW('reload', 0, reloadW);
    // ---- shared phase drives the cycles; everything else free-runs
    for (const [k, c] of Object.entries(CYC)) { const e = acts[k]; if (!e) continue; const t = ((S.ph + c.off) % 1) * e.dur; e.lo.timeScale = e.up.timeScale = 0; e.lo.time = e.up.time = t; }
    // the mixer skips bones whose value did not change (paused game, dt 0), so the yaw/IK added below would pile up: start from the clean animated pose
    for (const [b, q] of posed) b.quaternion.copy(q);
    mixer.update(dt);
    for (const [b, q] of posed) q.copy(b.quaternion);
    // ---- procedural 8-way: the pelvis keeps facing (mostly) the aim, only a mild yaw (max ~34 deg) toward travel + the spine counter-rotates; a pure sideways
    //      pelvis (the old 77 deg) twisted and flared the long coat. The leg cycle stays forward/reversed, the lean (surveyorRig) sells the direction.
    const dA = clamp(S.dirAng, -1.6, 1.6), fold = Math.sign(dA) * Math.min(Math.abs(dA) * 0.36, 0.6) * (1 - air * 0.8) * clamp(sp / 1.2, 0, 1);
    S.fold = fold;
    if (Math.abs(fold) > 1e-3 && B.hips) { yawBone(B.hips, fold); yawBone(B.s1, -fold * 0.34); yawBone(B.s2, -fold * 0.33); yawBone(B.s3, -fold * 0.33); }
    if (ua > 0.01 && Math.abs(pit) > 0.75) { const ex = (pit - Math.sign(pit) * 0.75) * ua; pitchBone(B.s2, -ex * 0.5); pitchBone(B.s3, -ex * 0.5); }
    // ---- foot planting: per-foot terrain probe + two-bone IK (hip->knee->ankle), pelvis dropped to the lower foot, foot tilted to the slope
    if (a.groundAt && a.modelObj && !air) footIK(dt, a, 1 - S.jw); else { S.groundOffset = damp(S.groundOffset, 0, 10, dt); }
    if (S.supportT && !a.fp) supportIK(dt, a);
  }

  const _A = new THREE.Vector3(), _Bk = new THREE.Vector3(), _C = new THREE.Vector3(), _T = new THREE.Vector3(), _u = new THREE.Vector3(), _n = new THREE.Vector3(), _nk = new THREE.Vector3(), _pq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _w = new THREE.Quaternion();
  const LEG = { L: { th: null, sh: null, ft: null }, R: { th: null, sh: null, ft: null } };
  for (const sd of ['L', 'R']) { LEG[sd].th = bone('thigh_' + sd); LEG[sd].sh = bone('shin_' + sd); LEG[sd].ft = bone('foot_' + sd); }
  const ARM = { th: bone('upper_arm_L'), sh: bone('forearm_L'), ft: bone('hand_L') };
  const posed = new Map([B.hips, B.s1, B.s2, B.s3, LEG.L.th, LEG.L.sh, LEG.L.ft, LEG.R.th, LEG.R.sh, LEG.R.ft, ARM.th, ARM.sh, ARM.ft].filter(Boolean).map((x) => [x, x.quaternion.clone()])); // bones changed after the mixer
  /** rotate `b` (world) so the world direction (from -> to) swings onto (from -> goal) */
  function aim(b, from, to, goal) {
    _u.copy(to).sub(from).normalize(); _n.copy(goal).sub(from).normalize(); _w.setFromUnitVectors(_u, _n);
    b.getWorldQuaternion(_fq); _fq.premultiply(_w); b.parent.getWorldQuaternion(_pq); b.quaternion.copy(_pq.invert().multiply(_fq)); b.updateMatrixWorld(true);
  }
  /** analytic two-bone IK: root bone th, mid bone sh, end bone ft -> world target T (knee/elbow keeps its current bend side, `pole` optional hint) */
  function twoBone(th, sh, ft, T, pole) {
    th.updateWorldMatrix(true, true); th.getWorldPosition(_A); sh.getWorldPosition(_Bk); ft.getWorldPosition(_C);
    const l1 = _A.distanceTo(_Bk), l2 = _Bk.distanceTo(_C); let d = _A.distanceTo(T); const dmax = (l1 + l2) * 0.999, dmin = Math.abs(l1 - l2) + 1e-3;
    const tgt = _T.copy(T); if (d > dmax) { tgt.sub(_A).multiplyScalar(dmax / d).add(_A); d = dmax; } else if (d < dmin) d = dmin;
    _u.copy(tgt).sub(_A).normalize();
    _nk.copy(pole || _Bk).sub(_A); _nk.addScaledVector(_u, -_nk.dot(_u)); if (_nk.lengthSq() < 1e-8) _nk.set(0, 0, 1); _nk.normalize();
    const aL = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - aL * aL));
    const nb = _n.copy(_A).addScaledVector(_u, aL).addScaledVector(_nk, h); const nbk = nb.clone(), tg = tgt.clone(), Ac = _A.clone(), Bc = _Bk.clone(), Cc = _C.clone();
    aim(th, Ac, Bc, nbk); // thigh swings the knee to its new place
    sh.updateWorldMatrix(true, true); sh.getWorldPosition(_Bk); ft.getWorldPosition(_C); const Bn = _Bk.clone(), Cn = _C.clone();
    aim(sh, Bn, Cn, tg); // shin swings the ankle onto the target
    void Cc;
  }
  const _fp = new THREE.Vector3(), _tg = new THREE.Vector3(), _fo = new THREE.Quaternion(), _nrm = new THREE.Vector3(), _ue = new THREE.Vector3(0, 1, 0), _tq = new THREE.Quaternion();
  const fl = { L: { d: 0, tilt: 0 }, R: { d: 0, tilt: 0 } };
  function footIK(dt, a, wgt) {
    a.modelObj.updateMatrixWorld(true);
    const off = S.groundOffset; let minD = 0; const info = {};
    for (const sd of ['L', 'R']) { const f = LEG[sd].ft; if (!f) continue; f.getWorldPosition(_fp);
      const g0 = a.groundAt(_fp.x, _fp.z), dl = clamp(g0 - a.groundY, -0.45, 0.45); info[sd] = { x: _fp.x, y: _fp.y, z: _fp.z, d: dl }; minD = Math.min(minD, dl); }
    const drop = clamp(minD, -0.4, 0); S.groundOffset = damp(S.groundOffset, drop * wgt, 14, dt);
    for (const sd of ['L', 'R']) { const e = LEG[sd], i = info[sd]; if (!e.ft || !i) continue;
      // feet that are lifted (swing) keep their animated clearance; planted ones are pushed onto the terrain
      const animY = i.y - off, rel = animY - a.groundY; // ankle height above the body's own ground plane in the animation
      const wt = wgt * (1 - clamp((rel - 0.16) / 0.2, 0, 1) * 0.6);
      fl[sd].d = damp(fl[sd].d, i.d * wt, 22, dt);
      // the body (fit.position.y) moves to S.groundOffset right after this update, so the target is expressed in the current (pre-shift) frame
      _tg.set(i.x, i.y + fl[sd].d - S.groundOffset, i.z);
      e.ft.getWorldQuaternion(_fo);
      twoBone(e.th, e.sh, e.ft, _tg, null);
      // keep the animated foot orientation, tilted toward the slope normal (planted feet only)
      const gx = a.groundAt(i.x + 0.12, i.z) - a.groundAt(i.x - 0.12, i.z), gz = a.groundAt(i.x, i.z + 0.12) - a.groundAt(i.x, i.z - 0.12);
      _nrm.set(-gx / 0.24, 1, -gz / 0.24).normalize(); _tq.setFromUnitVectors(_ue, _nrm); const k = wt * 0.8; _w.identity().slerp(_tq, k);
      _fo.premultiply(_w); e.ft.parent.getWorldQuaternion(_pq); e.ft.quaternion.copy(_pq.invert().multiply(_fo)); e.ft.updateMatrixWorld(true);
    }
  }
  function supportIK(dt, a) { // two-handed grip: the left arm reaches the weapon's fore-grip (carbine)
    const tgt = S.supportT; S.supportW = damp(S.supportW ?? 0, a.armed ? 1 : 0, 8, dt);
    if (S.supportW < 0.02 || !ARM.ft) return;
    tgt.getWorldPosition(_tg); ARM.ft.getWorldPosition(_C); _tg.lerp(_C, 1 - S.supportW);
    const pole = _A.set(0, 0, 0); ARM.sh.getWorldPosition(pole); pole.y -= 0.25; pole.add(_n.set(0.15, 0, 0).applyQuaternion(S.supportQ || _fq.identity()));
    twoBone(ARM.th, ARM.sh, ARM.ft, _tg, pole.clone());
    if (S.supportQuat) { ARM.ft.getWorldQuaternion(_fo); _fo.slerp(S.supportQuat, S.supportW * 0.7); ARM.ft.parent.getWorldQuaternion(_pq); ARM.ft.quaternion.copy(_pq.invert().multiply(_fo)); ARM.ft.updateMatrixWorld(true); }
  }

  /** rotate a bone about the world up axis by `ang` (on top of its animated rotation) */
  function yawBone(b, ang) {
    if (!b) return; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(_q); _q2.setFromAxisAngle(UP, ang);
    _qa.copy(_q).invert().multiply(_q2).multiply(_q); b.quaternion.premultiply(_qa); b.updateMatrixWorld(true);
  }
  function pitchBone(b, ang) {
    if (!b) return; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(_q); _q2.setFromAxisAngle(RIGHT, ang);
    _qa.copy(_q).invert().multiply(_q2).multiply(_q); b.quaternion.premultiply(_qa); b.updateMatrixWorld(true);
  }
  function fire() { S.shootT = 0; for (const x of [acts.shoot?.lo, acts.shoot?.up]) x?.reset().play(); }
  function reload() { if (S.reloading) return false; S.reloading = true; S.reloadT = 0; for (const x of [acts.reload?.lo, acts.reload?.up]) x?.reset().play(); return true; }
  /** debug/capture: freeze the whole body on one clip at time t (seconds; frac=true -> 0..1 of its duration); optional yaw leg-turn */
  function poseClip(name, t, frac = false) {
    const c = byName.get(name); if (!c) return false; frozen = true;
    for (const k in acts) setW(k, 0, 0);
    const s = split(c); const lo = mixer.clipAction(s.lower), up = mixer.clipAction(s.upper);
    poseActs = [lo, up];
    for (const x of [lo, up]) { x.play(); x.paused = false; x.timeScale = 0; x.time = frac ? t * c.duration : t; x.setEffectiveWeight(1); }
    mixer.update(0); return true;
  }
  function setSupport(obj, quat) { S.supportT = obj || null; S.supportQuat = quat || null; if (!obj) S.supportW = 0; }
  return { mixer, update, setSupport, fire, reload, poseClip, bones: B, state: S, acts, clips: byName, unfreeze() { frozen = false; for (const x of poseActs) { x.setEffectiveWeight(0); x.stop(); } poseActs = []; } };
}
