import * as THREE from 'three';

/**
 * Secondary motion for the Surveyor's coat (and other loose bones): verlet particles on the tail of every chain bone, driven in WORLD space so the
 * coat lags behind the body when it moves/turns, with a stiffness pull back to the animated rest direction, a bone-length constraint, and
 * capsule colliders on the legs (thighs/shins) so the skirt swings but never passes through them.
 *
 * Chains are found by bone name: `coat_<TAG>_<i>` (i = 0..n) whose parent is the hips (i = 0) or the previous chain bone. The bones carry no
 * animation tracks (the clips only drive the UAL skeleton), so their local rest rotation is the pose we pull back toward.
 *
 * Call update(dt) once per frame AFTER the animation mixer and IK have run.
 */
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _pq2 = new THREE.Quaternion(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

/** push p out of the capsule (a,b,r); returns true when moved */
function pushOutCapsule(p, a, b, r) {
  _c.copy(b).sub(a); const l2 = Math.max(_c.lengthSq(), 1e-9);
  const t = THREE.MathUtils.clamp(_w.copy(p).sub(a).dot(_c) / l2, 0, 1);
  _w.copy(a).addScaledVector(_c, t); // closest point on the axis
  _v.copy(p).sub(_w); const d = _v.length();
  if (d >= r) return false;
  if (d < 1e-5) _v.set(0, 0, 1); else _v.divideScalar(d);
  p.copy(_w).addScaledVector(_v, r); return true;
}

/**
 * @param {THREE.Object3D} model  skinned model root (bones found by name)
 * @param {object} [opt]
 */
export function createSpringBones(model, opt = {}) {
  const o = Object.assign({ stiffness: 34, damping: 14, maxAng: 0.52, lateral: 0.5, gravity: 5.0, maxStep: 0.6, margin: 0.012, relax: 3 }, opt);
  const bone = (n) => model.getObjectByName(n);
  // ---- chains
  const chains = [];
  const tags = new Map();
  model.traverse((b) => { const m = /^coat_(.+)_(\d+)$/.exec(b.name); if (m && b.isBone) { if (!tags.has(m[1])) tags.set(m[1], []); tags.get(m[1])[+m[2]] = b; } });
  for (const [tag, arr] of tags) {
    const bs = arr.filter(Boolean);
    const ch = { tag, bones: bs, p: [], prev: [], len: [], restLocalQ: [], restDirLocal: [], init: false, stiff: o.stiffness };
    for (const b of bs) {
      b.updateWorldMatrix(true, false);
      ch.restLocalQ.push(b.quaternion.clone());
      // the bone's own axis is +Y in glTF joint space; its length = distance to the first child chain bone, else the previous length
      ch.p.push(new THREE.Vector3()); ch.prev.push(new THREE.Vector3());
    }
    // bone lengths (in model-local metres, then scaled by world scale at runtime)
    for (let i = 0; i < bs.length; i++) {
      const nxt = bs[i + 1]; let l;
      if (nxt) l = nxt.position.length(); else l = ch.len[i - 1] ?? 0.2;
      ch.len.push(l || 0.15);
    }
    chains.push(ch);
  }
  // ---- colliders (leg capsules from the bones, sized by radius at the top / bottom of the segment)
  const legs = [];
  const mk = (a, b, rA, rB) => { const A = bone(a), B = bone(b); if (A && B) legs.push({ A, B, rA, rB }); };
  mk('thigh_L', 'shin_L', 0.105, 0.075); mk('thigh_R', 'shin_R', 0.105, 0.075);
  mk('shin_L', 'foot_L', 0.075, 0.06); mk('shin_R', 'foot_R', 0.075, 0.06);
  const hips = bone('hips');
  const pel = hips ? { A: hips, off: new THREE.Vector3(0, 0.03, 0), r: 0.14 } : null;

  if (globalThis.location && /nocol/.test(location.search)) legs.length = 0;
  const NOSPRING = globalThis.location && /nospring/.test(location.search);
  const S = { scaleW: 1, lastPos: new THREE.Vector3(), first: true, enabled: true, debug: false };
  const _ws = new THREE.Vector3();

  function reset() { for (const ch of chains) ch.init = false; S.first = true; }

  function update(dt, extraVel) {
    if (!chains.length || !S.enabled || NOSPRING) return;
    dt = Math.min(dt, 1 / 20); if (dt <= 0) return;
    model.updateWorldMatrix(true, true);
    model.getWorldScale(_ws); const sc = _ws.y;
    // teleport detection (spawn / respawn): re-seed
    hips.getWorldPosition(_v);
    if (S.first || _v.distanceTo(S.lastPos) > 3) { reset(); S.first = false; }
    S.lastPos.copy(_v);
    // collider world data
    const caps = legs.map((l) => { l.A.getWorldPosition(_a.set(0, 0, 0)); const a = _a.clone(); l.B.getWorldPosition(_b.set(0, 0, 0)); return { a, b: _b.clone(), rA: l.rA * sc + o.margin, rB: l.rB * sc + o.margin }; });
    const g = o.gravity * dt * dt, kS = 1 - Math.exp(-o.stiffness * dt), kD = Math.exp(-o.damping * dt);
    for (const ch of chains) {
      let parent = ch.bones[0].parent; parent.updateWorldMatrix(true, false);
      let head = new THREE.Vector3(); ch.bones[0].getWorldPosition(head);
      for (let i = 0; i < ch.bones.length; i++) {
        const b = ch.bones[i];
        // animated (rest) tail position: parent world quat * rest local quat applied to +Y, times length
        b.parent.getWorldQuaternion(_pq); _q.copy(_pq).multiply(ch.restLocalQ[i]);
        const L = ch.len[i] * sc;
        const rest = _a.set(0, 1, 0).applyQuaternion(_q).multiplyScalar(L).add(head); // where the tail sits if the coat were rigid
        const p = ch.p[i], pv = ch.prev[i];
        if (!ch.init) { p.copy(rest); pv.copy(rest); }
        // verlet: velocity from the previous step, damped; gravity; pull toward the rest tail (stronger down the chain is not needed: parent follows)
        _v.copy(p).sub(pv).multiplyScalar(kD);
        const mv = _v.length(); if (mv > o.maxStep * dt * 10) _v.multiplyScalar(o.maxStep * dt * 10 / mv);
        pv.copy(p); p.add(_v); p.y -= g * sc;
        if (extraVel) p.addScaledVector(extraVel, -dt * o.lateral); // virtual body motion (capture poses move the controller but not the body)
        p.lerp(rest, kS);
        // constraints: leg capsules, bone length (a few relaxation passes)
        for (let it = 0; it < o.relax; it++) {
          for (const c of caps) pushOutCapsuleTapered(p, c);
          if (pel) { pel.A.getWorldPosition(_b); _b.y += pel.off.y * sc; const r = pel.r * sc; _c.copy(p).sub(_b); const d = _c.length(); if (d < r && d > 1e-5) p.copy(_b).addScaledVector(_c, r / d); }
          _v.copy(p).sub(head); const d = _v.length() || 1e-6; p.copy(head).addScaledVector(_v, L / d);
        }
        // limit the deflection from the animated direction (a coat does not stream horizontally)
        { const rd = _b.copy(rest).sub(head).normalize(), cd = _c.copy(p).sub(head).normalize(), ang = rd.angleTo(cd);
          if (ang > o.maxAng) { _q2.setFromUnitVectors(rd, cd); _pq.identity().slerp(_q2, o.maxAng / ang); cd.copy(rd).applyQuaternion(_pq); p.copy(head).addScaledVector(cd, L); } }
        // never fold above the parent's head (skirt cannot flip up over the hips): keep the tail at least slightly below the head
        if (p.y > head.y - 0.02 * sc) { p.y = head.y - 0.02 * sc; _v.copy(p).sub(head).setLength(L); p.copy(head).add(_v); }
        // write the rotation: world dir -> local
        _v.copy(p).sub(head).normalize();
        _q2.setFromUnitVectors(Y, _v); // world quat of the bone, shortest-arc from +Y (roll about the axis is irrelevant for a skirt chain)
        // keep the rest roll: rotate rest world quat toward the target direction instead of replacing it
        const restDir = _b.set(0, 1, 0).applyQuaternion(_q).normalize();
        _q2.setFromUnitVectors(restDir, _v).multiply(_q);
        b.quaternion.copy(_pq.invert().multiply(_q2));
        b.updateWorldMatrix(false, false);
        head = head.copy(p); // next bone starts at this tail (constrained position)
        // keep bone-space consistency: the next bone's head is its local position under this bone; use constrained tail as the new head world pos
        if (S.debug) b.userData.tail = p.clone();
      }
      ch.init = true;
    }
  }
  function pushOutCapsuleTapered(p, c) {
    _c.copy(c.b).sub(c.a); const l2 = Math.max(_c.lengthSq(), 1e-9);
    const t = THREE.MathUtils.clamp(_w.copy(p).sub(c.a).dot(_c) / l2, 0, 1);
    const r = c.rA + (c.rB - c.rA) * t; _w.copy(c.a).addScaledVector(_c, t);
    _v.copy(p).sub(_w); const d = _v.length(); if (d >= r) return;
    if (d < 1e-5) _v.set(0, 0, 1); else _v.divideScalar(d);
    p.copy(_w).addScaledVector(_v, r);
  }
  void pushOutCapsule; void _m;
  /** a hanging prop (satchel): pendulum particle at distance L under the pivot group's origin, same leg-capsule push-out. `grp` is a child of a bone. */
  function addPendulum(grp, L, opt2 = {}) {
    const P = { grp, L, p: new THREE.Vector3(), prev: new THREE.Vector3(), restQ: grp.quaternion.clone(), init: false, stiff: opt2.stiff ?? 0.1, damp: opt2.damping ?? 0.9, down: opt2.down ? opt2.down.clone() : new THREE.Vector3(0, -1, 0) };
    pendulums.push(P); return P;
  }
  const pendulums = [];
  function updatePendulums(dt, extraVel) {
    if (!pendulums.length) return; dt = Math.min(dt, 1 / 20); if (dt <= 0) return;
    model.getWorldScale(_ws); const sc = _ws.y;
    const caps = legs.map((l) => { l.A.getWorldPosition(_a.set(0, 0, 0)); const a = _a.clone(); l.B.getWorldPosition(_b.set(0, 0, 0)); return { a, b: _b.clone(), rA: l.rA * sc + o.margin, rB: l.rB * sc + o.margin }; });
    for (const P of pendulums) {
      const grp = P.grp; grp.parent.updateWorldMatrix(true, false); grp.updateWorldMatrix(false, false);
      const piv = grp.getWorldPosition(new THREE.Vector3()); grp.parent.getWorldQuaternion(_pq); _q.copy(_pq).multiply(P.restQ);
      const restDir = P.down.clone().applyQuaternion(_q), L = P.L * sc, rest = piv.clone().addScaledVector(restDir, L);
      if (!P.init || piv.distanceTo(P.pivLast || piv) > 3) { P.p.copy(rest); P.prev.copy(rest); P.init = true; }
      P.pivLast = piv.clone();
      _v.copy(P.p).sub(P.prev).multiplyScalar(Math.exp(-9 * dt)); P.prev.copy(P.p); P.p.add(_v); P.p.y -= 9 * dt * dt * 0.5; if (extraVel) P.p.addScaledVector(extraVel, -dt);
      P.p.lerp(rest, 1 - Math.exp(-16 * dt));
      for (let it = 0; it < 2; it++) { for (const c of caps) pushOutCapsuleTapered(P.p, c); _v.copy(P.p).sub(piv); const d = _v.length() || 1e-6; P.p.copy(piv).addScaledVector(_v, L / d); }
      _v.copy(P.p).sub(piv).normalize();
      { const ang = restDir.angleTo(_v), mx = 0.6; if (ang > mx) { _q2.setFromUnitVectors(restDir, _v); _pq2.identity().slerp(_q2, mx / ang); _v.copy(restDir).applyQuaternion(_pq2); } }
      _q2.setFromUnitVectors(restDir, _v).multiply(_q);
      grp.quaternion.copy(_pq.invert().multiply(_q2));
    }
  }
  return { update(dt, ev) { update(dt, ev); updatePendulums(dt, ev); }, reset, chains, addPendulum, state: S, colliders: legs };
}
