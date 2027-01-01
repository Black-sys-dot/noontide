/** The Fool moves. Modes: idle, walk, run (broken), grab, leap, cart, whip, tear (turns him broken), stagger.
 *  moves.horn {torn, free, position, velocity}: the torn-off horn; moves.whip.points / .tip: the long chain (world). createJesterMoves(await loadJester()) -> { root, tick(dt, t, ctl), reset, clip, travelAt, dispose-free }.
 *  Only bone rotations (and the hips' place, a little trouser scale) are written, by name: a newer body.glb / head.glb with the same skeleton drops in.
 *  ctl: { mode: 'idle'|'walk'|'grab'|'leap', clipT (s, grab/leap), dist (leap metres), look: world Vector3 (the player's eyes) }.
 *  The GAME moves root: walk steps from the metres the root really covers; for grab and leap add travelAt(mode, clipT) along his facing. */
import * as THREE from 'three';
import { SIDES, BALL, KEYS, idle, walk, run, clipFor, WHEEL, smooth, clamp01 } from './jesterClips.js';
import { createWhip } from './jesterWhip.js';
import { createCollapse } from './jesterCollapse.js';
import { createJesterChains } from './jesterChains.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const qx = (a) => new THREE.Quaternion().setFromAxisAngle(X, a), qy = (a) => new THREE.Quaternion().setFromAxisAngle(Y, a), qz = (a) => new THREE.Quaternion().setFromAxisAngle(Z, a);
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
/** rotation that takes direction a0 and hinge n0 onto a1 and n1 */
function frameTurn(a0, n0, a1, n1) {
  const basis = (a, n) => { const x = a.clone().normalize(), z = n.clone().addScaledVector(x, -n.dot(x)).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z); };
  return new THREE.Quaternion().setFromRotationMatrix(basis(a1, n1).multiply(basis(a0, n0).invert()));
}

export function createJesterMoves(jester) {
  const root = jester.object, B = { ...jester.bones };
  jester.pose('rest'); root.updateMatrixWorld(true);
  jester.head.object.traverse((o) => { if (o.isBone && !B[o.name]) B[o.name] = o; });      // horns, chains, torn strips
  const rootInv = root.matrixWorld.clone().invert(), rq = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rest = {};
  for (const [n, b] of Object.entries(B)) rest[n] = { q: b.quaternion.clone(), p: b.position.clone(), s: b.scale.clone(), w: b.getWorldQuaternion(new THREE.Quaternion()).premultiply(rq), at: b.getWorldPosition(V()).applyMatrix4(rootInv) };
  const chains = createJesterChains(root, B), whip = createWhip(root), collapse = createCollapse(jester, B);
  const hornChain = chains.chains.find((c) => c.bones[0] === B.hornL0), strips = [0, 1, 2, 4].map((k) => B[`strip${k}_0`]).filter(Boolean);
  const horn = { torn: false, free: false, position: V(), velocity: V(), t: 0, rel: new THREE.Matrix4(), q0: new THREE.Quaternion(), p0: V(), v0: V(), scale: V(), grip: { L: V(), R: V() } };
  const feet = { L: { lock: null, step: null, prev: V(), has: false }, R: { lock: null, step: null, prev: V(), has: false } };
  const rootWas = V(), rootStep = V();
  const whole = (name) => jester.head.object.getObjectByName(name);
  const showHorn = () => { for (const n of ['hornL', 'chainL', 'chainL_core']) { const o = whole(n); if (o) o.visible = true; } };
  const showShort = (on) => { for (const n of ['chainR', 'chainR_core']) { const o = whole(n); if (o) o.visible = on; } };

  // ---- bone helpers, all in the figure's own space
  const worldQ = (b, out = new THREE.Quaternion()) => { b.updateWorldMatrix(true, false); b.getWorldQuaternion(out); return out.premultiply(root.getWorldQuaternion(new THREE.Quaternion()).invert()); };
  const at = (b, out = V()) => { b.updateWorldMatrix(true, false); return root.worldToLocal(out.setFromMatrixPosition(b.matrixWorld)); };
  /** turn by d (figure axes, as seen from the rest pose), carried along by the parent */
  const carry = (name, d) => { const r = rest[name]; B[name].quaternion.copy(r.q).multiply(r.w.clone().invert().multiply(d).multiply(r.w)); };
  /** give the bone this turn from its rest direction in figure space, whatever the parents do */
  const absolute = (name, d) => { const b = B[name]; b.quaternion.copy(worldQ(b.parent).invert().multiply(d).multiply(rest[name].w)); };
  const turnOf = (name) => worldQ(B[name]).multiply(rest[name].w.clone().invert());

  const side = {};
  for (const [s, sg] of [['L', -1], ['R', 1]]) {
    const R = (n) => rest[n + s].at;
    const down = V(-sg * 0.04, -1, 0.05).normalize(), inward = V(-sg, 0, 0); inward.addScaledVector(down, -down.dot(inward)).normalize();
    const footDir = R('toe').clone().sub(R('foot')), turn = Math.atan2(footDir.x, footDir.z);
    side[s] = {
      sg, turn, curl: down.clone().cross(inward).normalize(), fan: inward.clone(),
      l1: R('thigh').distanceTo(R('shin')), l2: R('shin').distanceTo(R('foot')), toBall: V(sg * BALL.x, BALL.y, BALL.z).sub(R('foot')),
      a1: R('upperarm').distanceTo(R('forearm')), a2: R('forearm').distanceTo(R('hand')),
    };
  }

  /** two bones to a target; hinge is the joint's axis; the joint bends to cross(dir, hinge) */
  function reach(upper, lower, end, target, hinge, l1, l2) {
    const A = at(B[upper]), d = target.clone().sub(A), full = l1 + l2;
    let len = d.length(); d.divideScalar(len || 1);
    const knee = full * 0.975, top = full * 0.999; if (len > knee) len = knee + (top - knee) * Math.tanh((len - knee) / (top - knee));
    len = Math.max(len, Math.abs(l1 - l2) + 0.05);
    const h = hinge.clone().addScaledVector(d, -hinge.dot(d)).normalize(), bend = d.clone().cross(h).normalize();
    const c = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), a = Math.acos(Math.min(1, Math.max(-1, c)));
    const K = A.clone().addScaledVector(d, Math.cos(a) * l1).addScaledVector(bend, Math.sin(a) * l1), E = A.clone().addScaledVector(d, len);
    const r0 = rest[upper].at, r1 = rest[lower].at, r2 = rest[end].at;
    const u0 = r1.clone().sub(r0), v0 = r2.clone().sub(r1);
    // the rest joint is already a little bent; its own axis keeps the roll of the limb steady
    const h0 = u0.clone().cross(V(0, 0, upper.startsWith('thigh') ? -1 : 1)).normalize();   // (fixed sign: flipping it with the hinge turned a limb over in one frame)
    const up = frameTurn(u0, h0, K.clone().sub(A), h), lo = frameTurn(v0, h0, E.clone().sub(K), h);
    return { up, lo };
  }

  /** a foot that stands on the ground stays exactly where it is; if the clip wants it elsewhere it is picked up and set down (a quick step).
   *  Works in world space on the ball of the foot (given and returned in his own space). */
  let frameDt = 0, blending = false, since = 9;
  function capFoot(f, out) {
    if (f.has && frameDt > 0) {
      // just after a change of clip the allowance starts small and opens over a quarter second, so no frame stands out
      const steady = state.mode === 'idle' ? 2.8 : state.mode === 'walk' ? 8 : state.mode === 'run' || state.mode === 'stagger' ? 13 : state.mode === 'cart' && state.clipT < 0.95 ? 3.5 : Infinity;
      const limit = since < 0.3 ? Math.min(steady, 1.2 + 16 * since) : steady;
      if (limit < Infinity) { const way = out.distanceTo(f.prev), most = limit * frameDt + rootStep.length(); if (way > most && way < 2) out = f.prev.clone().lerp(out, most / way); }
    }
    f.prev.copy(out); f.has = true;
    return out;
  }
  function plant(s, ball) {
    const f = feet[s], other = feet[s === 'L' ? 'R' : 'L'];
    const d = root.localToWorld(ball.clone()), ground = root.position.y + BALL.y, down = d.y < ground + 0.012;
    const off = f.lock ? Math.hypot(d.x - f.lock.x, d.z - f.lock.z) : 0;
    if (off > 2 || (f.step && Math.hypot(d.x - f.step.from.x, d.z - f.step.from.z) > 4)) { f.lock = null; f.step = null; }
    let out = d;
    const yaw = root.rotation.y;
    if (!blending && !f.step) {
      // a steady clip is right by construction; only while he turns does a standing foot stay behind until it has to step
      const turned = f.lock && Math.abs(Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw))) > 1e-4;
      if (down && turned && off <= 0.25) out = f.lock.clone();
      else if (down && turned && !(other.step && other.step.u < 0.7)) { f.step = { from: f.lock.clone(), u: 0, h: Math.min(0.11, 0.045 + 0.4 * off) }; out = f.lock.clone(); f.lock = null; f.yaw = yaw; }
      else if (down && turned) out = f.lock.clone();
      else if (down) { f.lock = d.clone().setY(ground); f.yaw = yaw; }
      else if (turned && off > 0.012) { f.step = { from: f.lock.clone(), u: 0, h: Math.min(0.11, 0.045 + 0.4 * off) }; out = f.lock.clone(); f.lock = null; }   // lifts from where it stood
      else f.lock = null;
    } else if (f.step) {
      const st = f.step; st.u = Math.min(1, st.u + frameDt / 0.17);
      const e = smooth(clamp01((st.u - 0.12) / 0.76)); out = st.from.clone().lerp(down ? d.clone().setY(ground) : d, e);  out.y += st.h * Math.sin(Math.PI * st.u) ** 2;      // up first, then across, then down
      if (st.u >= 1) { f.step = null; f.lock = down ? d.clone().setY(ground) : null; f.yaw = yaw; }
    } else if (f.lock) {
      const small = off <= 0.012;
      if (off <= 0.012 && !down) f.lock = null;
      else if ((down && small) || (other.step && other.step.u < 0.7 && off < 0.2)) out = f.lock.clone();
      else { f.step = { from: f.lock.clone(), u: 0, h: Math.min(0.11, 0.045 + 0.4 * off) }; out = f.lock.clone(); f.lock = null; }
    } else if (down) { f.lock = d.clone().setY(ground); f.yaw = yaw; }
    // whatever the planner decided, a standing or walking foot is never moved faster than a foot can go: a jump becomes the end of a step
    out = capFoot(f, out);
    root.worldToLocal(ball.copy(out));
  }

  /** the arm from its angles */
  function armFK(p, s) {
    const g = side[s].sg, v = (n) => p[n + s];
    carry('shoulder' + s, qy(-g * v('shf')).multiply(qz(g * (v('sh') + 0.22 * Math.max(0, v('aSide') - 0.8) + 0.12 * Math.max(0, v('aFwd') - 1.2)))));
    carry('upperarm' + s, qx(-v('aFwd')).multiply(qz(g * v('aSide'))).multiply(qy(g * v('aTwist'))));
    carry('forearm' + s, qz(-g * v('elIn')).multiply(qx(-v('elbow'))).multiply(qy(g * v('fTwist'))));
    carry('hand' + s, qx(-v('wFlex')).multiply(qz(g * v('wSide'))));
  }
  const look = V(0, 1.7, 6), lookL = V();
  function apply(p) {
    // ---- hips: offset, sway from the ankles, own turns
    const hips = rest.hips.at, sway = qx(p.swayZ).multiply(qz(-p.swayX));
    const hp = V(hips.x + p.hx, hips.y + p.hy + p.air, hips.z + p.hz);
    const pivot = V(0, 0.2 + p.air, hips.z); hp.sub(pivot).applyQuaternion(sway).add(pivot);
    const travelZ = state.travel;
    B.hips.position.copy(B.hips.parent.worldToLocal(root.localToWorld(hp)));
    absolute('hips', sway.clone().multiply(qy(p.hyaw)).multiply(qz(p.hroll)).multiply(qx(p.hpitch)));
    // cartwheel: the whole figure turns side-on and rolls about a point at its middle
    const Q = qx(p.wheel).multiply(qy(-Math.PI / 2 * p.turn)), C0 = V(hp.x, 1.75, hips.z), C = V(hp.x, 1.75 + (p.cy - 1.75) * p.turn, hips.z);
    const wheeling = p.turn > 1e-5 || Math.abs(Math.sin(p.wheel / 2)) > 1e-5;
    if (wheeling) {
      const h = at(B.hips).sub(C0).applyQuaternion(Q).add(C);
      B.hips.position.copy(B.hips.parent.worldToLocal(root.localToWorld(h)));
      absolute('hips', Q.clone().multiply(sway).multiply(qy(p.hyaw)).multiply(qz(p.hroll)).multiply(qx(p.hpitch)));
    }
    /** where a limb end meets the ground during the wheel: [weight, place]; a = its spoke's angle from straight up, towards travel */
    const contact = (a) => {
      let d = a + p.wheel - Math.PI; d = Math.atan2(Math.sin(d), Math.cos(d));
      return [smooth((0.9 - Math.abs(d)) / 0.8) ** 0.8 * p.turn, V(0, 0, (WHEEL * (p.wheel - d)) / (2 * Math.PI) - travelZ)];
    };
    // ---- spine
    for (const [n, kb, kt] of [['spine1', 0.42, 0.28], ['spine2', 0.34, 0.36], ['spine3', 0.24, 0.36]])
      carry(n, qy(p.twist * kt).multiply(qz(p.side * kb - p.hroll * 0.4)).multiply(qx(p.bend * kb + p.bendHi * (n === 'spine3' ? 1 : n === 'spine2' ? 0.4 : -0.3))));
    // cartwheel hands: while one carries him the whole body hangs from that spot on the ground, so the hand cannot wander
    const hold = {};
    if (wheeling) for (const s of SIDES) {
      const g = side[s].sg; let d = g * 0.61 + p.wheel - Math.PI; d = Math.atan2(Math.sin(d), Math.cos(d));
      const w = smooth((0.95 - Math.abs(d)) / 0.55) * p.turn; if (w < 1e-4) continue;
      const c = V(0, 0.13, (WHEEL * (p.wheel - d)) / (2 * Math.PI) - travelZ);
      armFK(p, s);
      const sh = at(B['upperarm' + s]), reachLen = at(B['hand' + s]).distanceTo(sh);
      const move = c.clone().addScaledVector(sh.clone().sub(c).normalize(), reachLen).sub(sh).multiplyScalar(w);
      const h = at(B.hips).add(move); B.hips.position.copy(B.hips.parent.worldToLocal(root.localToWorld(h))); C.add(move);
      hold[s] = { w, c };
    }
    head(p);
    // ---- arms
    for (const s of SIDES) {
      const k = side[s], g = k.sg, v = (n) => p[n + s];
      armFK(p, s);
      let ik = v('ik'); const grip = v('grip');
      let target = V(g * v('tx'), v('ty'), v('tz')), pole = V(g * v('px'), v('py'), v('pz'));
      if (grip > 1e-4) {
        const G = horn.grip[s];
        if (!horn.torn) {      // the horn where it grows now, stretched by the pull
          G.copy(at(s === 'L' ? B.hornL1 : B.hornL2));
          const sh = at(B['upperarm' + s]); G.addScaledVector(sh.sub(G).normalize(), 0.1);
          G.x -= 0.17 * p.pull; G.y += 0.02 * p.pull; G.z += 0.07 * p.pull;
        }
        target.lerp(G, grip);
      }
      if (hold[s]) {
        const { w, c } = hold[s], sh = at(B['upperarm' + s]), a = at(B['hand' + s]).sub(sh).normalize(), b = c.clone().sub(sh).normalize();
        const turn = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(a, b), w);
        absolute('upperarm' + s, turn.multiply(turnOf('upperarm' + s)));
      }
      if (ik > 1e-4) {
        const A = at(B['upperarm' + s]), dir = target.clone().sub(A).normalize(), hinge = pole.clone().cross(dir).normalize();
        const { up, lo } = reach('upperarm' + s, 'forearm' + s, 'hand' + s, target, hinge, k.a1, k.a2);
        const u = B['upperarm' + s], fkU = u.quaternion.clone(); absolute('upperarm' + s, up); u.quaternion.copy(fkU.slerp(u.quaternion, ik));
        const f = B['forearm' + s], fkF = f.quaternion.clone(); absolute('forearm' + s, lo); f.quaternion.copy(fkF.slerp(f.quaternion, ik));
        // hand: in line with the forearm, then flexed
        const h = B['hand' + s]; h.quaternion.copy(rest['hand' + s].q).multiply(rest['hand' + s].w.clone().invert().multiply(qx(-v('wFlex'))).multiply(rest['hand' + s].w));
      }
      // fingers
      FINGERS.forEach((f, i) => {
        const o = v('f' + i), open = o > 0 ? o : 0, fist = o < 0 ? -o : 0;
        const fan = i ? (i - 2.5) * 0.16 * v('spread') : -0.3 * v('spread');
        [0, 1, 2].forEach((j) => {
          const curl = (i ? [-0.34, -0.66, -0.62][j] : [-0.2, -0.3, -0.3][j]) * open + (i ? [0.85, 0.65, 0.35][j] : [0.2, 0.4, 0.4][j]) * fist;
          const d = new THREE.Quaternion().setFromAxisAngle(k.curl, curl);
          if (!j) d.premultiply(new THREE.Quaternion().setFromAxisAngle(k.fan, fan));
          carry(f + s + '_' + j, d);
        });
      });
    }
    // ---- legs: the ball of the foot is where the clip says, the ankle follows from the foot's angle
    for (const s of SIDES) {
      const k = side[s], g = k.sg, v = (n) => p[n + s];
      const yaw = k.turn + g * v('fyaw'), foot = qy(yaw).multiply(qx(v('fpitch'))).multiply(qy(-k.turn));
      let ball = V(g * v('fo'), v('fy'), v('fz') - travelZ), footQ = foot, hinge = V(1, 0, 0).applyAxisAngle(Y, p.hyaw * 0.6 + g * (0.12 + 0.45 * v('fyaw') + 0.75 * v('knee')));
      if (wheeling) {
        const rigid = ball.clone().add(V(0, 0, travelZ * 0)).sub(C0).applyQuaternion(Q).add(C), [w, c] = contact(g * 2.53);
        const stand = V(g * v('fo'), v('fy'), v('fz') - travelZ).lerp(rigid, p.turn);
        footQ = Q.clone().multiply(foot).slerp(qy(-Math.PI / 2 * p.turn).multiply(foot), Math.max(w, 1 - p.turn));
        c.y = BALL.y; ball = stand.lerp(c, w); ball.y += 0.22 * Math.sin(Math.PI * p.turn) ** 2;
        const land = p['land' + s];
        if (p.upr > 0.5) { ball = V(g * v('fo'), v('fy'), v('fz') - travelZ); footQ = foot.clone(); }      // standing again: the clip's own feet
        if (land > 0) {      // the last wheel sets this foot on its own spot and leaves it there
          const spot = V(hp.x * 0, BALL.y, hips.z + g * 0.74 + p.landZ - travelZ), turned = qy(-Math.PI / 2).multiply(foot);
          ball.lerp(spot, land); ball.y += 0.16 * Math.sin(Math.PI * land) ** 2 * (p.upr > 0.5 ? 1 : 0.3); footQ = footQ.clone().slerp(turned, land);
        }
        ball.y = BALL.y + 0.02 * Math.log1p(Math.exp((ball.y - BALL.y) / 0.02)) - 0.02 * Math.exp(-Math.max(0, ball.y - BALL.y) / 0.02) * Math.LN2;
        hinge.applyQuaternion(Q);
        feet[s].lock = null; feet[s].step = null;
        if (state.mode === 'cart' && state.clipT < 0.95) root.worldToLocal(ball.copy(capFoot(feet[s], root.localToWorld(ball.clone())))); else feet[s].has = false;
      } else if (state.mode === 'hop') { feet[s].lock = null; feet[s].step = null; const d = root.localToWorld(ball.clone()); feet[s].prev.copy(d); feet[s].has = true; }
      else plant(s, ball);
      const ankle = ball.clone().sub(k.toBall.clone().applyQuaternion(footQ));
      const { up, lo } = reach('thigh' + s, 'shin' + s, 'foot' + s, ankle, hinge, k.l1, k.l2);
      absolute('thigh' + s, up); absolute('shin' + s, lo); absolute('foot' + s, footQ);
      const free = v('toeFree'), tp = v('fpitch') * free + Math.min(0, v('fpitch')) * (1 - free);
      if (wheeling) B['toe' + s].quaternion.copy(rest['toe' + s].q); else absolute('toe' + s, qy(yaw).multiply(qx(tp)).multiply(qy(-k.turn)));
    }
    // ---- trousers fill with air
    for (const s of SIDES) for (const [n, ax, a] of [['F', X, -1], ['B', X, 1], ['O', Z, side[s].sg]]) {
      const name = `trouser${s}${n}0`; if (!B[name]) continue;
      B[name].scale.copy(rest[name].s).multiplyScalar(1 + 0.16 * p.balloon);
      const c = chains.chains.find((c) => c.bones[0] === B[name]);
      c.rest[0].copy(rest[name].q).multiply(rest[name].w.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(ax, a * 0.42 * p.balloon)).multiply(rest[name].w));
    }
  }

  /** the head stays on the player while the body turns and bends; p.look 0 lets it go with the body */
  function head(p) {
    const chest = turnOf('spine3');
    carry('neck', new THREE.Quaternion()); carry('head', new THREE.Quaternion());
    const eye = at(B.head).add(V(0, 0.15, 0));
    lookL.copy(look); root.worldToLocal(lookL); lookL.sub(eye);
    const f = V(0, 0, 1).applyQuaternion(chest), chestYaw = Math.atan2(f.x, Math.max(0.25, f.z));
    let rel = Math.atan2(lookL.x, lookL.z) - chestYaw; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const behind = smooth((Math.PI - Math.abs(rel)) / 0.8);          // a player right behind him is let go of, not flipped round
    const yaw = chestYaw + 1.7 * Math.tanh(rel / 1.7) * behind + p.headYaw;
    const pitch = 0.75 * Math.tanh(-Math.atan2(lookL.y, Math.hypot(lookL.x, lookL.z)) / 0.75) + p.headPitch;
    const own = chest.clone().multiply(qy(p.headYaw)).multiply(qx(p.headPitch)).multiply(qz(p.headRoll));
    const gaze = qy(yaw).multiply(qx(pitch)).multiply(qz(p.headRoll));
    const want = own.slerp(gaze, clamp01(p.look));
    absolute('neck', chest.clone().slerp(want, 0.45));
    absolute('head', want);
  }

  // ---- which clip, and blending from one to the next
  const state = { mode: null, clipT: 0, metres: 0, travel: 0, dist: undefined, clips: {} };
  const n = KEYS.length, last = new Float64Array(n), vel = new Float64Array(n), x0 = new Float64Array(n), c1 = new Float64Array(n), stood = {};
  const prevPos = V(), move = V(); let prevYaw = 0, first = true, blend = 1, blendLen = 0.4;
  const footKey = KEYS.map((k) => /^(fo|fz|fy|fyaw|fpitch|toeFree)[LR]$/.test(k));
  const clip = (mode, dist = state.dist) => {
    const key = mode + (mode === 'leap' || mode === 'cart' ? dist ?? '' : '');
    return key in state.clips ? state.clips[key] : (state.clips[key] = clipFor(mode, dist));
  };

  function sample(mode, ctl) {
    const c = clip(mode);
    if (c) { state.travel = c.travel?.(state.clipT) ?? 0; return c.pose(state.clipT); }
    state.travel = 0;
    if (mode === 'hop') {      // a spring away (the game moves the root, 0.45 s): crouch, both feet off the ground, crouch
      const p = { ...idle(state.clipT) }, u = clamp01(state.clipT / 0.45), air = Math.sin(Math.PI * u);
      p.hy += 0.22 * air - 0.12 * (1 - air) * Math.min(1, 8 * u); p.bend += 0.14; p.fyL += 0.3 * air; p.fyR += 0.22 * air; p.aSideL += 0.45 * air; p.aSideR += 0.45 * air;
      return p;
    }
    return mode === 'walk' ? walk(state.metres) : mode === 'run' ? run(state.metres) : idle(state.clipT);
  }

  const api = {
    object: root, root, jester, bones: B, chains, whip, horn,
    clip, duration: (mode) => clip(mode)?.len ?? (mode === 'idle' ? 8 : Infinity),
    travelAt(mode, t, dist) { return clip(mode, dist)?.travel?.(t) ?? 0; },
    reset() {
      collapse.release();
      state.mode = null; state.dist = undefined; first = true; state.metres = 0; chains.reset(); blend = 1; vel.fill(0);
      for (const f of Object.values(feet)) { f.lock = null; f.step = null; f.has = false; }
      horn.torn = horn.free = false; jester.setState('intact'); whip.hide(); showShort(true); if (hornChain) hornChain.gain = 1;
      for (const n of ['hornL0', ...strips.map((b) => b.name)]) { B[n].position.copy(rest[n].p); B[n].quaternion.copy(rest[n].q); B[n].scale.copy(rest[n].s); }
    },
    pose: () => last,
    tick(dt, t, ctl = {}) {
      collapse.release();
      root.updateWorldMatrix(true, false);
      const yaw = root.rotation.y, pos = root.position;
      if (first) { prevPos.copy(pos); prevYaw = yaw; }
      move.copy(pos).sub(prevPos).applyAxisAngle(Y, -yaw); const spin = Math.atan2(Math.sin(yaw - prevYaw), Math.cos(yaw - prevYaw));
      rootStep.copy(pos).sub(prevPos);
      prevPos.copy(pos); prevYaw = yaw;
      if (ctl.look) look.copy(ctl.look); else look.set(0, 1.7, 7).applyMatrix4(root.matrixWorld);
      const mode = ctl.mode || 'idle';
      state.dist = ctl.dist; frameDt = dt;
      const forward = move.z;
      const cyclic = mode === 'walk' || mode === 'run';
      if (cyclic) state.metres = ctl.metres ?? state.metres + forward;
      const changed = mode !== state.mode || (ctl.clipT !== undefined && ctl.clipT < state.clipT - 0.25 && !!clip(mode));
      if (changed && cyclic && ctl.metres === undefined) state.metres = mode === 'walk' ? 0.29 * 2.1 : 0.17 * 3.1;    // starts mid-step: one foot under him, the other just swinging past
      state.clipT = ctl.clipT ?? (changed ? 0 : state.clipT + dt);
      const p = sample(mode, ctl);
      if (changed && !first) {
        // inertial blend: what is on screen fades into the new clip, keeping its speed. Feet that stand are left to plant().
        blend = 0; blendLen = (cyclic || state.mode === 'walk' || state.mode === 'run' ? 0.5 : 0.4) + 0.2 * Math.min(1, last[KEYS.indexOf('air')]);
        KEYS.forEach((k, i) => {
          let was = last[i]; if (/^fz[LR]$/.test(k)) was -= lastTravel; if (k === 'wheel') was = p[k];
          x0[i] = was - p[k]; let v = vel[i] * blendLen; if (v * x0[i] > 0) v = 0; c1[i] = Math.sign(v) * Math.min(Math.abs(v), 5 * Math.abs(x0[i]));
        });
        for (const s of SIDES) stood[s] = mode !== 'hop' && !!(feet[s].lock || feet[s].step);
      }
      state.mode = mode; since = changed ? 0 : since + dt;
      blending = blend < 1 || !cyclic;                      // (a made clip that shifts a standing foot gets a step too)
      if (blend < 1) {
        blend = Math.min(1, blend + dt / blendLen);
        const q = (u, i) => { u = clamp01(u); const a = x0[i], b = c1[i], u2 = u * u, u3 = u2 * u; return a + b * u + (-10 * a - 6 * b) * u3 + (15 * a + 8 * b) * u3 * u + (-6 * a - 3 * b) * u3 * u2; };
        KEYS.forEach((k, i) => {
          if (!footKey[i]) p[k] += q(blend, i);
          else if (!stood[k.slice(-1)] || /^(fpitch|fyaw|toeFree)/.test(k)) p[k] += q(/^(fo|fz|fyaw)/.test(k) ? blend * 1.6 : blend, i);
        });
      }
      KEYS.forEach((k, i) => { const v = dt > 0 && !first && !changed ? (p[k] - last[i]) / dt : vel[i]; vel[i] = v; last[i] = p[k]; });
      lastTravel = state.travel;
      // the horn's own bones start from their places each frame; while hands hold it, it does not swing
      if (!horn.free) { B.hornL0.position.copy(rest.hornL0.p); B.hornL0.quaternion.copy(rest.hornL0.q); B.hornL0.scale.copy(rest.hornL0.s); }
      apply(p);
      jester.solve();
      hornPhase(dt, mode, p);
      // in root space the body already stands still during a clip's own travel; the chains must still feel it
      chains.step(dt, move, spin);
      jester.setEyes?.(ctl.eyes ?? false);
      jester.update?.(dt, t);
      const c = clip(mode);
      if (mode === 'whip' && state.clipT > c.take && state.clipT < c.give) { showShort(false); whip.update(B.middleR_0.getWorldPosition(V()), state.clipT, p.chain); }
      else { whip.hide(); showShort(true); }
      collapse.update(mode === 'defeat' ? state.clipT - c.empty : -1, horn.torn ? [B.hornL0] : []);
      first = false;
      return p;
    },
  };
  /** the horn: stretched by the pull, torn off into the right hand (side L), dropped, lying. Strips burst out of the hole. */
  function hornPhase(dt, mode, p) {
    const tear = mode === 'tear' ? clip('tear') : null, b = B.hornL0;
    if (hornChain) hornChain.gain = horn.torn ? 0 : 1 - Math.max(p.gripL, p.gripR);
    b.parent.updateWorldMatrix(true, false);
    const place = (m) => { m.premultiply(b.parent.matrixWorld.clone().invert()).decompose(b.position, b.quaternion, b.scale); b.updateMatrixWorld(true); };
    if (!horn.torn && p.pull && p.gripL > 0.01) {      // the root of the horn gives a little before it goes
      const m = b.matrixWorld.clone(), o = V(-0.05, 0.008, 0.02).multiplyScalar(p.pull * p.gripL).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      m.elements[12] += o.x; m.elements[13] += o.y; m.elements[14] += o.z; place(m);
    }
    if (tear && !horn.torn && state.clipT >= tear.tear) {
      horn.torn = true; horn.t = 0; B.handL.updateWorldMatrix(true, false); b.updateWorldMatrix(true, false);
      horn.rel.copy(B.handL.matrixWorld).invert().multiply(b.matrixWorld);
      jester.setState('broken');
    }
    if (!horn.torn) return;
    showHorn(); horn.t += dt;
    const k = 1 - Math.exp(-horn.t * 11) * Math.cos(horn.t * 17);
    for (const st of strips) st.scale.copy(rest[st.name].s).multiplyScalar(Math.max(0.04, k * (1.25 + 1.0 * Math.exp(-horn.t * 2.5))));
    const before = horn.position.clone();
    const holding = tear && state.clipT < tear.drop && !horn.free;
    if (holding) {
      B.handL.updateWorldMatrix(true, false); const m = B.handL.matrixWorld.clone().multiply(horn.rel); place(m.clone());
      horn.position.setFromMatrixPosition(m); if (dt > 0) horn.velocity.copy(horn.position).sub(before).divideScalar(dt);
      return;
    }
    if (!horn.free) {
      horn.free = true; b.updateWorldMatrix(true, false); b.matrixWorld.decompose(horn.p0, horn.q0, horn.scale);
      horn.v0.copy(horn.velocity).clampLength(0, 1.2); horn.since = tear ? Math.max(0, state.clipT - tear.drop) : 0;
    } else horn.since += dt;
    // falls, bounces once, lies on its side
    const g = 9.81, floor = root.position.y + 0.09, h = Math.max(0.01, horn.p0.y - floor), vy = Math.min(0, horn.v0.y);
    const hit = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g, t = horn.since, up = 0.22 * (g * hit - vy), air2 = (2 * up) / g;
    const tb = Math.max(0, t - hit), y = t < hit ? horn.p0.y + vy * t - (g * t * t) / 2 : floor + Math.max(0, up * tb - (g * tb * tb) / 2);
    const slide = Math.min(t, hit + air2);
    horn.position.set(horn.p0.x + horn.v0.x * slide - 0.12 * smooth(slide / (hit + air2)), y, horn.p0.z + horn.v0.z * slide + 0.05 * smooth(slide / (hit + air2)));
    const lie = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 1.45).multiply(horn.q0);
    const q = horn.q0.clone().slerp(lie, smooth(t / (hit + air2)));
    if (dt > 0) horn.velocity.copy(horn.position).sub(before).divideScalar(dt);
    place(new THREE.Matrix4().compose(horn.position, q, horn.scale));
  }
  let lastTravel = 0;
  return api;
}
