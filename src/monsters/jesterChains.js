/** The Fool's hanging things (horns, chains, torn strips, cape, sleeves, trousers, sash ends) as springs on top of the animated pose.
 *  Each joint is its animated place T plus an offset e. The offset is a damped spring stepped at a fixed 120 Hz (exact solution per step), the
 *  target moving smoothly between frames; what is drawn is the newest T plus the offset interpolated between the last two steps. Limits are soft
 *  (tanh), pushes out of the body are smooth fields, low-passed, added beside the spring (never into its velocity). Nothing switches sides. */
import * as THREE from 'three';
const H = 1 / 120, Y = new THREE.Vector3(0, 1, 0);

/** kind: hz spring frequency, zeta damping, lag share of the body's motion it does not take at once, reach metres at the tip, hang pull to straight down, wind */
const KINDS = {
  horn: { hz: 3.6, zeta: 0.42, lag: 0.45, reach: 0.07, hang: 0 },
  chain: { hz: 1.25, zeta: 0.16, lag: 0.9, reach: 0.3, hang: 1 },
  strip: { hz: 3.0, zeta: 0.3, lag: 0.6, reach: 0.04, hang: 0 },
  cape: { hz: 2.6, zeta: 0.55, lag: 0.55, reach: 0.11, hang: 0.25, push: ['armL', 'armR', 'chest'], rad: 0.03 },
  sleeve: { hz: 2.8, zeta: 0.5, lag: 0.5, reach: 0.07, hang: 0.5 },
  trouser: { hz: 2.4, zeta: 0.45, lag: 0.38, reach: 0.09, hang: 0.25, push: ['legL', 'legR'], rad: 0.02 },
  sash: { hz: 1.7, zeta: 0.3, lag: 0.8, reach: 0.3, hang: 0.9, push: ['legL', 'legR', 'belly'], rad: 0.05 },
};
const CAPS = [ // name, from bone, to bone, radius, group
  ['thighL', 'shinL', 0.19, 'legL'], ['shinL', 'footL', 0.09, 'legL'], ['thighR', 'shinR', 0.19, 'legR'], ['shinR', 'footR', 0.09, 'legR'],
  ['upperarmL', 'forearmL', 0.09, 'armL'], ['upperarmR', 'forearmR', 0.09, 'armR'], ['spine2', 'neck', 0.17, 'chest'], ['hips', 'spine2', 0.15, 'belly'],
];

const STATE = ['e', 'v', 'f', 'a', 'b'], XYZ = ['x', 'y', 'z'], rqi = new THREE.Quaternion();      // (kept: this runs many times a frame)
export function createJesterChains(root, bones) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const local = (o, v) => o.getWorldPosition(v).applyMatrix4(inv);
  const list = [];
  const add = (kind, names) => {
    const bs = names.map((n) => bones[n]).filter(Boolean); if (!bs.length) return;
    const n = bs.length + 1;
    const last = bs[bs.length - 1], len = bs.length > 1 ? last.position.length() : kind === 'sleeve' ? 0.18 : 0.08;
    const c = { ...KINDS[kind], kind, bones: bs, n, tip: new THREE.Vector3(0, len, 0), rest: bs.map((b) => b.quaternion.clone()), rel: [], T: [], U: [], e: [], v: [], f: [], a: [], b: [] };
    for (let i = 0; i < n; i++) for (const k of ['T', 'U', 'e', 'v', 'f', 'a', 'b', 'rel']) c[k].push(new THREE.Vector3());
    for (let i = 0; i < n; i++) { if (i < bs.length) local(bs[i], c.T[i]); else c.T[i].copy(c.tip).applyMatrix4(bs[i - 1].matrixWorld).applyMatrix4(inv); c.rel[i].copy(c.T[i]).sub(c.T[0]); }
    list.push(c);
  };
  for (const s of ['L', 'R']) {
    add('horn', [0, 1, 2, 3].map((i) => `horn${s}${i}`)); add('chain', [0, 1, 2].map((i) => `chain${s}${i}`)); add('sleeve', ['sleeve' + s]);
    for (const k of ['F', 'B', 'O']) add('trouser', [0, 1].map((i) => `trouser${s}${k}${i}`));
  }
  for (const k of ['FL', 'FR', 'SL', 'SR', 'BL', 'BR']) add('cape', [`cape${k}0`, `cape${k}1`]);
  for (const k of [0, 1]) add('sash', [0, 1, 2].map((i) => `sashend${k}${i}`));
  for (const k of [0, 1, 2, 4]) add('strip', [0, 1, 2].map((i) => `strip${k}_${i}`));
  // parents before children: the hanging chains hang from the horns
  list.sort((x, y) => depth(x.bones[0]) - depth(y.bones[0]));
  function depth(b) { let d = 0; while (b) { d++; b = b.parent; } return d; }

  const caps = CAPS.map(([a, b, r, g]) => ({ a: bones[a], b: bones[b], r, g, A: new THREE.Vector3(), B: new THREE.Vector3(), pa: new THREE.Vector3(), pb: new THREE.Vector3(), A1: new THREE.Vector3(), B1: new THREE.Vector3() }));
  const near = (p, c, out) => { const ab = out.copy(c.B).sub(c.A), k = Math.min(1, Math.max(0, (p.x - c.A.x) * ab.x + (p.y - c.A.y) * ab.y + (p.z - c.A.z) * ab.z) / (ab.lengthSq() || 1)); return out.multiplyScalar(k).add(c.A); };
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), q = new THREE.Quaternion(), w = new THREE.Quaternion(), pw = new THREE.Quaternion(), rq = new THREE.Quaternion();
  // at rest nothing is pushed: a capsule is only as thick here as the rest shape allows
  for (const cp of caps) { local(cp.a, cp.A); local(cp.b, cp.B); }
  for (const c of list) c.room = c.T.map((p) => caps.map((cp) => (c.push?.includes(cp.g) ? Math.min(cp.r + c.rad, p.distanceTo(near(p, cp, tmp))) : 0)));

  let acc = 0, started = false, time = 0;
  const softplus = (x, k) => (x > 8 * k ? x : x < -8 * k ? 0 : k * Math.log1p(Math.exp(x / k)));

  function targets(c, gravity) {
    for (let i = 0; i < c.bones.length; i++) { c.bones[i].quaternion.copy(c.rest[i]); }
    c.bones[0].updateWorldMatrix(true, true);
    for (let i = 0; i < c.n; i++) {
      if (i < c.bones.length) local(c.bones[i], c.T[i]); else c.T[i].copy(c.tip).applyMatrix4(c.bones[i - 1].matrixWorld).applyMatrix4(inv);
      if (c.hang && i) c.T[i].lerp(tmp.copy(c.rel[i]).add(c.T[0]), c.hang * gravity);
    }
  }

  return {
    chains: list,
    reset() { started = false; acc = 0; },
    /** move: how far the root went this frame, in root space (the world stays put while he goes); spin: yaw change */
    step(dt, move, spin, gravity = 1) {
      root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
      for (const cp of caps) { cp.pa.copy(cp.A1); cp.pb.copy(cp.B1); local(cp.a, cp.A1); local(cp.b, cp.B1); if (!started) { cp.pa.copy(cp.A1); cp.pb.copy(cp.B1); } }
      for (const c of list) {
        for (let i = 0; i < c.n; i++) c.U[i].copy(c.T[i]);
        targets(c, gravity);
        // carry last frame's targets into this frame's root space, so travel and turning are felt
        if (started) for (let i = 0; i < c.n; i++) c.U[i].applyAxisAngle(Y, -spin).sub(move);
        if (!started) for (let i = 0; i < c.n; i++) { c.U[i].copy(c.T[i]); for (const k of STATE) c[k][i].set(0, 0, 0); }
        else if (spin || move.lengthSq()) for (let i = 0; i < c.n; i++) for (const k of STATE) c[k][i].applyAxisAngle(Y, -spin);
      }
      started = true;
      const step = Math.min(dt, 0.1); acc += step;
      let todo = Math.floor(acc / H + 1e-9);
      while (todo-- > 0) {
        acc -= H; time += H;
        const at = step > 0 ? Math.min(1, Math.max(0, 1 - acc / step)) : 1, before = step > 0 ? Math.min(1, Math.max(0, 1 - (acc + H) / step)) : 1;
        for (const cp of caps) { cp.A.lerpVectors(cp.pa, cp.A1, at); cp.B.lerpVectors(cp.pb, cp.B1, at); }
        for (const c of list) {
          const om = 2 * Math.PI * c.hz, z = c.zeta, wd = om * Math.sqrt(1 - z * z), ex = Math.exp(-z * om * H), C = Math.cos(wd * H), S = Math.sin(wd * H);
          for (let i = 1; i < c.n; i++) {
            const k = i / (c.n - 1), e = c.e[i], v = c.v[i];
            tmp.lerpVectors(c.U[i], c.T[i], at); tmp2.lerpVectors(c.U[i], c.T[i], before);
            e.addScaledVector(tmp2.sub(tmp), c.lag * (0.6 + 0.4 * k));          // the target ran ahead; the joint stays behind a while
            for (const a of XYZ) {
              const x0 = e[a], v0 = v[a];
              e[a] = ex * (x0 * C + ((v0 + z * om * x0) / wd) * S);
              v[a] = ex * (v0 * C - ((om * om * x0 + z * om * v0) / wd) * S);
            }
            // soft limit on the offset itself, so a long fall or leap cannot wind it up
            const l = e.length(), max = c.reach * (0.45 + 0.55 * k), knee = max * 0.6;
            if (l > knee) { const s = (knee + (max - knee) * Math.tanh((l - knee) / (max - knee))) / l; e.multiplyScalar(1 - (1 - s) * 0.5); }
            const out = d0.copy(e); const ll = out.length(); if (ll > knee) out.multiplyScalar((knee + (max - knee) * Math.tanh((ll - knee) / (max - knee))) / ll);
            // out of legs, arms and body
            if (c.push) {
              const p = d1.copy(tmp).add(out), px = p.x, py = p.y, pz = p.z;
              for (let j = 0; j < caps.length; j++) {
                const room = c.room[i][j]; if (!room) continue;
                near(p, caps[j], tmp2); tmp2.subVectors(p, tmp2); const d = tmp2.length(), pen = softplus(room - d - 0.006, 0.012);
                if (pen > 0) p.addScaledVector(tmp2, pen / (d + 0.03));
              }
              p.x -= px; p.y -= py; p.z -= pz;
              c.f[i].lerp(p, 1 - Math.exp(-H * 22)); out.add(c.f[i]);
            }
            c.a[i].copy(c.b[i]); c.b[i].copy(out);
          }
        }
      }
      const alpha = Math.min(1, Math.max(0, acc / H));
      // turn the bones so that each one points at its joint
      for (const c of list) {
        c.bones[0].parent.updateWorldMatrix(true, false);
        for (let i = 0; i < c.bones.length; i++) {
          const bone = c.bones[i]; bone.updateWorldMatrix(false, false);
          const origin = local(bone, tmp);
          const next = c.bones[i + 1];
          d0.copy(next ? next.position : c.tip).applyMatrix4(bone.matrixWorld).applyMatrix4(inv).sub(origin).normalize();
          d1.lerpVectors(c.a[i + 1], c.b[i + 1], alpha).multiplyScalar(c.gain ?? 1).add(c.T[i + 1]).sub(origin).normalize();
          q.setFromUnitVectors(d0, d1);                                  // shortest way; the soft limit keeps it far from opposite
          bone.getWorldQuaternion(w); root.getWorldQuaternion(rq); bone.parent.getWorldQuaternion(pw);
          // world' = rq q rq^-1 w
          w.premultiply(rqi.copy(rq).invert()).premultiply(q).premultiply(rq);
          bone.quaternion.copy(pw.invert().multiply(w)); bone.updateWorldMatrix(false, false);
        }
        c.bones[0].updateWorldMatrix(false, true);
      }
    },
  };
}
