/** The whole jester: the drawn head (head.glb, its own little rig for horns, chains and torn strips) on the skinned body (body.glb). 3.0 m to the crown.
 *  Spring bones for the run-time cloth: hornL0..3 hornR0..3 chainL0..2 chainR0..2 strip*_0..2 (head), cape??0..1 sleeve? trouser???0..1 sashend?0..2 (body).
 *  Note for that runtime: interpolate the fixed steps, push out of colliders smoothly and always to the same side, no hard clamps (no jitter). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadFool, dress, makeGlow, HALO_WHITE } from './foolToon.js';
const HEAD_SCALE = 1.22, K = 3.0 / (890 - 68);

export async function loadJester(base = '/assets/fool/') {
  const [head, gltf] = await Promise.all([loadFool(base), new GLTFLoader().loadAsync(base + 'body.glb?' + Date.now())]);
  const root = new THREE.Group(), body = gltf.scene, mats = {};
  root.add(body);
  dress(body, mats, [0.0, 2.7]);
  const bones = {}; body.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  root.updateMatrixWorld(true);
  // head model -> world: its eye line sits where the picture's figure has it
  const eyeY = (head.meta.eyes.eyedisc_L[1] + head.meta.eyes.eyedisc_R[1]) / 2;
  head.object.scale.setScalar(HEAD_SCALE); head.object.position.set(0.008, (890 - 113.5) * K - HEAD_SCALE * eyeY, 0.027);
  root.add(head.object); root.updateMatrixWorld(true); bones.head.attach(head.object);

  // the body's soft halo, bone to bone (radii about those of the drawn shape)
  const at = (n) => bones[n].getWorldPosition(new THREE.Vector3()).toArray(), lerp = (p, q2, t) => p.map((v, i) => v + (q2[i] - v) * t);
  const seg = (a, b, ra, rb, col, t0 = 0, t1 = 1) => ({ a: bones[a], b: bones[b], pa: lerp(at(a), at(b), t0), pb: lerp(at(a), at(b), t1), ra, rb, col });
  const list = [];      // only round the white parts: the picture has no glow at the red cloth
  for (const s of ['L', 'R']) list.push(seg('forearm' + s, 'hand' + s, 0.047, 0.035, HALO_WHITE), seg('hand' + s, 'middle' + s + '_2', 0.05, 0.035, HALO_WHITE), seg('shin' + s, 'foot' + s, 0.052, 0.028, HALO_WHITE, 0.3, 1));
  root.add(makeGlow(list, 0.085));

  const rest = new Map(); for (const b of Object.values(bones)) rest.set(b, [b.quaternion.clone(), b.position.clone()]);
  const reset = () => { for (const [b, [q, p]] of rest) { b.quaternion.copy(q); b.position.copy(p); } root.updateMatrixWorld(true); };
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), pq = new THREE.Quaternion(), rq = new THREE.Quaternion();
  /** turn a bone about the figure's own axes (x: forward bend is +, y: turn, z: roll); parents first */
  function turn(name, x = 0, y = 0, z = 0) {
    const b = bones[name]; root.getWorldQuaternion(rq);
    q.setFromAxisAngle(Y, y).multiply(pq.setFromAxisAngle(Z, z)).multiply(pq.setFromAxisAngle(X, x));
    b.parent.getWorldQuaternion(pq); pq.premultiply(rq.clone().invert());
    b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq)); b.updateMatrixWorld(true);
  }
  /** midarm/midleg turn half as far as the upper limb, so shoulder and hip cloth keeps its volume. Call after posing (and after clips). */
  const helpers = [];
  root.updateMatrixWorld(true);
  const relq = (child, parent) => parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(child.getWorldQuaternion(new THREE.Quaternion()));
  for (const s of ['L', 'R']) for (const [mid, up] of [['midarm', 'upperarm'], ['midleg', 'thigh']]) {
    const m = bones[mid + s], u = bones[up + s];
    helpers.push({ m, u, p: m.parent, inv: relq(u, m.parent).invert(), rest: m.quaternion.clone() });
  }
  const I = new THREE.Quaternion(), d = new THREE.Quaternion(), hp = new THREE.Vector3();
  function solve() {
    root.updateMatrixWorld(true);
    for (const h of helpers) {
      d.copy(relq(h.u, h.p)).multiply(h.inv); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);    // always the short way round: no flips
      h.m.quaternion.copy(I).slerp(d, 0.5).multiply(h.rest);
      h.m.position.copy(h.p.worldToLocal(h.u.getWorldPosition(hp)));
    }
    root.updateMatrixWorld(true);
  }
  const POSES = {
    rest() {},
    bow() {      // the deep bow: folds at the hips, one arm across, one swept back, head stays up to the player
      turn('hips', 0.55); turn('spine1', 0.3); turn('spine2', 0.25); turn('spine3', 0.15); turn('neck', -0.45); turn('head', -0.45);
      turn('thighL', -0.62); turn('thighR', -0.45); turn('shinR', 0.25); turn('shinL', 0.05); turn('footL', 0.05); turn('footR', -0.3);
      turn('upperarmR', -1.3, 0, -0.25); turn('forearmR', -0.7, 0, -0.9); turn('upperarmL', 0.35, 0, -0.9); turn('forearmL', 0, 0, -0.35);
    },
    lunge() {    // wide lunge to the side and forward
      bones.hips.position.y -= 0.42; root.updateMatrixWorld(true);
      turn('thighR', -1.05, 0, 0.35); turn('shinR', 1.15); turn('footR', -0.1); turn('thighL', 0.55, 0, -0.55); turn('shinL', 0.2); turn('footL', -0.55, 0, 0.5);
      turn('spine1', 0.2, 0.25); turn('spine3', 0.1, 0.2); turn('head', -0.2, -0.4);
      turn('upperarmR', -1.2, 0, 0.5); turn('forearmR', -0.7); turn('upperarmL', 0.8, 0, -0.9); turn('forearmL', -0.4);
    },
    arms() {     // both arms high, fingers spread
      turn('spine2', -0.08); turn('head', 0.15, 0, 0.18);
      for (const [s, g] of [['L', -1], ['R', 1]]) {
        turn('shoulder' + s, 0, 0, g * 0.3); turn('upperarm' + s, 0, 0, g * 1.9); turn('forearm' + s, 0, 0, g * 0.25); turn('hand' + s, 0, 0, g * 0.2);
        ['thumb', 'index', 'middle', 'ring', 'pinky'].forEach((f, i) => { turn(f + s + '_0', -(i - 2) * 0.2); turn(f + s + '_1', 0, 0, g * 0.45); });
      }
    },
    crouch() {   // deep crouch, ready to spring
      bones.hips.position.y -= 0.78; root.updateMatrixWorld(true);
      turn('spine1', 0.35); turn('spine2', 0.25); turn('neck', -0.3); turn('head', -0.3);
      for (const [s, g] of [['L', -1], ['R', 1]]) {
        turn('thigh' + s, -1.45, 0, g * 0.5); turn('shin' + s, 2.05); turn('foot' + s, -0.6, 0, -g * 0.3);
        turn('upperarm' + s, -0.5, 0, g * 0.55); turn('forearm' + s, -1.0);
      }
    },
    kick() {     // high front kick, leaning back
      turn('hips', -0.2); turn('spine2', -0.1); turn('head', 0.2);
      turn('thighR', -1.55, 0, 0.1); turn('shinR', 0.25); turn('footR', 0.5); turn('thighL', 0.15); turn('shinL', 0.2);
      turn('upperarmL', -0.9, 0, -0.9); turn('forearmL', -0.6); turn('upperarmR', 0.7, 0, 0.8);
    },
    twist() {    // looks back over the shoulder
      turn('spine1', 0, 0.4); turn('spine2', 0, 0.4); turn('spine3', 0.05, 0.35); turn('neck', 0, 0.5); turn('head', 0, 0.7, -0.2);
      turn('upperarmL', -0.5, 0, -0.35); turn('upperarmR', 0.5, 0, 0.35); turn('forearmL', -0.5); turn('thighL', -0.25); turn('shinL', 0.3);
    },
  };
  const api = {
    object: root, head, bones,
    setState: (s) => head.setState(s), setEyes: (on, instant) => head.setEyes(on, instant), update: (dt, t) => head.update(dt, t),
    solve, pose(name) { reset(); POSES[name || 'rest'](); solve(); },
  };
  return api;
}
