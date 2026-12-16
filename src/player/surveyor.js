import * as THREE from 'three';
import { loadRigged, createRiggedSurveyor } from './surveyorRig.js';

/**
 * The Surveyor character: loads `surveyor_hero` GLB.
 *  - GLB with clips  -> AnimationMixer with weight blending (idle/walk/run/crouch/jump by name).
 *  - GLB without rig -> procedural body motion on the whole model + goggle toggle.
 *  - Missing GLB     -> hand-built placeholder (coat, hat, goggles, theodolite, satchel) driven by procedural skeleton.
 * Origin at feet, +Z forward (glTF). Sockets: handR/handL are holders whose +Z is the forearm direction (weapons slot in with +Z = barrel).
 */
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, ...o });
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0);

function mesh(geo, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; }
function grp(x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }

function buildPlaceholder() {
  const M = {
    coat: mat(0xa3865a), trousers: mat(0x6c5c46), boots: mat(0x3a2e24, { roughness: 0.7 }), hat: mat(0xc9b27a), band: mat(0x4a3a2a),
    brass: mat(0xb5893a, { metalness: 0.7, roughness: 0.4 }), leather: mat(0x5a4330), skin: mat(0xc79a76), glove: mat(0x4b3a2c),
    glass: new THREE.MeshStandardMaterial({ color: 0x2b2a26, transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.3 }), paper: mat(0xe9e2cf),
  };
  const root = new THREE.Group(); root.name = 'surveyor_placeholder';
  const parts = {};
  const hips = grp(0, 0.95, 0); root.add(hips); parts.hips = hips;
  // legs
  const mkLeg = (sx) => {
    const hip = grp(sx * 0.1, 0, 0); const thigh = mesh(new THREE.CapsuleGeometry(0.075, 0.34, 3, 8), M.trousers, 0, -0.23, 0); hip.add(thigh);
    const knee = grp(0, -0.46, 0); hip.add(knee); knee.add(mesh(new THREE.CapsuleGeometry(0.065, 0.34, 3, 8), M.trousers, 0, -0.22, 0));
    const ankle = grp(0, -0.44, 0); knee.add(ankle);
    ankle.add(mesh(new THREE.BoxGeometry(0.11, 0.22, 0.12), M.boots, 0, 0.07, 0.0)); ankle.add(mesh(new THREE.BoxGeometry(0.1, 0.07, 0.15), M.boots, 0, -0.05, 0.07));
    hips.add(hip); return { hip, knee, ankle };
  };
  parts.legL = mkLeg(1); parts.legR = mkLeg(-1); // character's left is +X when facing +Z
  // torso (chest pivot at hips)
  const torso = grp(0, 0, 0); hips.add(torso); parts.torso = torso;
  const chestPts = [[0.0, 0.0], [0.21, 0.0], [0.205, 0.2], [0.195, 0.4], [0.17, 0.52], [0.11, 0.56], [0.0, 0.57]].map(([x, y]) => new THREE.Vector2(x, y));
  const chest = mesh(new THREE.LatheGeometry(chestPts, 14), M.coat); chest.scale.z = 0.78; torso.add(chest);
  // brass buttons
  for (let i = 0; i < 4; i++) torso.add(mesh(new THREE.SphereGeometry(0.014, 6, 4), M.brass, 0, 0.05 + i * 0.12, 0.165));
  // collar + scarf
  torso.add(mesh(new THREE.TorusGeometry(0.1, 0.03, 6, 12), M.leather, 0, 0.55, 0).rotateX(Math.PI / 2));
  // coat skirt (swings)
  const skirt = grp(0, 0.02, 0); hips.add(skirt); parts.skirt = skirt;
  const skPts = [[0.19, 0.0], [0.22, -0.18], [0.27, -0.38], [0.3, -0.5]].map(([x, y]) => new THREE.Vector2(x, y));
  const sk = mesh(new THREE.LatheGeometry(skPts, 16), M.coat); sk.scale.z = 0.8; sk.material = M.coat.clone(); sk.material.side = THREE.DoubleSide; skirt.add(sk);
  const tail = grp(0, -0.05, -0.16); skirt.add(tail); parts.tail = tail; tail.add(mesh(new THREE.BoxGeometry(0.24, 0.5, 0.015), M.coat, 0, -0.27, -0.02));
  // head + hat + goggles
  const neck = grp(0, 0.6, 0); torso.add(neck); parts.neck = neck;
  neck.add(mesh(new THREE.SphereGeometry(0.095, 12, 10), M.skin, 0, 0.1, 0.0));
  const hat = grp(0, 0.2, 0); neck.add(hat); parts.hat = hat;
  hat.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.014, 20), M.hat, 0, 0, 0.0)); hat.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.13, 14), M.hat, 0, 0.065, 0));
  hat.add(mesh(new THREE.CylinderGeometry(0.152, 0.152, 0.03, 14), M.band, 0, 0.025, 0));
  const goggles = grp(0, 0.09, 0.075); goggles.name = 'goggles'; neck.add(goggles); parts.goggles = goggles;
  const lensL = mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 14), M.glass, 0.05, 0, 0.02).rotateX(Math.PI / 2); const lensR = lensL.clone(); lensR.position.x = -0.05;
  goggles.add(lensL, lensR, mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 14), M.brass, 0.05, 0, 0.03), mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 14), M.brass, -0.05, 0, 0.03));
  goggles.add(mesh(new THREE.BoxGeometry(0.2, 0.03, 0.02), M.leather, 0, 0, -0.0));
  parts.lens = [lensL, lensR]; parts.glass = M.glass;
  // arms
  const mkArm = (sx) => {
    const sh = grp(sx * 0.225, 0.5, 0); torso.add(sh);
    sh.add(mesh(new THREE.CapsuleGeometry(0.052, 0.22, 3, 8), M.coat, 0, -0.17, 0));
    const el = grp(0, -0.31, 0); sh.add(el); el.add(mesh(new THREE.CapsuleGeometry(0.045, 0.2, 3, 8), M.coat, 0, -0.15, 0));
    const wrist = grp(0, -0.3, 0); el.add(wrist); wrist.add(mesh(new THREE.SphereGeometry(0.052, 8, 6), M.glove, 0, -0.02, 0));
    const holder = grp(0, -0.04, 0); holder.rotation.x = Math.PI / 2; wrist.add(holder); // +Z of holder == -Y of arm (forearm direction)
    return { sh, el, wrist, holder };
  };
  parts.armL = mkArm(1); parts.armR = mkArm(-1);
  // gear on the back: theodolite + tripod bundle, satchel
  const back = grp(0.0, 0.3, -0.17); torso.add(back);
  back.add(mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.28, 10), M.brass, 0.08, 0.05, 0)); back.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), M.brass, 0.08, 0.26, 0));
  back.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 6), M.leather, -0.06, -0.05, -0.02));
  const satchel = grp(-0.26, -0.18, 0.0); torso.add(satchel); satchel.add(mesh(new THREE.BoxGeometry(0.08, 0.2, 0.26), M.leather)); parts.satchel = satchel;
  for (let i = 0; i < 3; i++) satchel.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), M.paper, -0.0, 0.12, -0.07 + i * 0.07).rotateZ(Math.PI / 2 * 0.0));
  const strap = mesh(new THREE.BoxGeometry(0.03, 0.62, 0.34), M.leather, 0, 0.3, 0); strap.rotation.z = 0.6; torso.add(strap); strap.position.set(0.0, 0.3, 0.0); strap.scale.set(0.5, 1, 1.05);
  return { root, parts, M };
}

/** The generated rig's auto-weights bleed the upper/fore-arm bones onto the coat skirt and hips, so aiming (arm swing) dragged the coat hem and a "leg" up.
 *  Strip arm-bone weights from every vertex that is not near the arm chain (bind pose) and renormalise onto the remaining bones. */
function cleanArmWeights(root) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  root.updateMatrixWorld(true);
  root.traverse((m) => {
    if (!m.isSkinnedMesh || !m.skeleton || m.userData._armClean) return; m.userData._armClean = true;
    const bones = m.skeleton.bones, names = bones.map((b) => b.name.replace(/[._]/g, ''));
    const bindPos = (n) => { const i = names.indexOf(n); if (i < 0) return null; return V().setFromMatrixPosition(m.skeleton.boneInverses[i].clone().invert()); };
    const armIdx = new Set(), chains = {};
    for (const side of ['L', 'R']) {
      const u = bindPos('upperarm' + side), f = bindPos('forearm' + side), h = bindPos('hand' + side); if (!u || !f || !h) return;
      chains[side] = [u, f, h, h.clone().add(h.clone().sub(f).setLength(0.12))];
      for (const n of ['upperarm', 'forearm', 'hand']) armIdx.add(names.indexOf(n + side));
    }
    const fallback = Math.max(0, names.indexOf('spine'));
    const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position; if (!si || !sw) return;
    const p = V(), ab = V(), ap = V(), R = 0.17;
    const segDist = (A, B, P) => { ab.copy(B).sub(A); ap.copy(P).sub(A); const t = THREE.MathUtils.clamp(ap.dot(ab) / Math.max(ab.lengthSq(), 1e-9), 0, 1); return ap.sub(ab.multiplyScalar(t)).length(); };
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.bindMatrix);
      let near = false;
      for (const side of ['L', 'R']) { const c = chains[side]; if (Math.min(segDist(c[0], c[1], p) - R, segDist(c[1], c[2], p) - R, segDist(c[2], c[3], p) - R) < 0) near = true; }
      if (near) continue;
      let moved = 0, tot = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); tot += w; if (w > 0 && armIdx.has(si.getComponent(i, k))) { moved += w; sw.setComponent(i, k, 0); } }
      if (moved <= 0) continue;
      let rem = tot - moved;
      if (rem < 1e-4) { sw.setComponent(i, 0, 1); si.setComponent(i, 0, fallback); sw.setComponent(i, 1, 0); sw.setComponent(i, 2, 0); sw.setComponent(i, 3, 0); continue; }
      for (let k = 0; k < 4; k++) sw.setComponent(i, k, sw.getComponent(i, k) / rem);
    }
    sw.needsUpdate = true; si.needsUpdate = true;
  });
}

export async function createSurveyor(ctx) {
  // preferred: the UAL-skeleton rig with the full clip set (public/assets/surveyor_hero/surveyor_rigged.glb); falls back to the old 17-bone rig below
  try { const rg = await loadRigged(ctx); return createRiggedSurveyor(ctx, rg); } catch (e) { console.warn('[surveyor] rigged GLB unavailable, using legacy rig:', e.message || e); }
  const g = await ctx.assets.load('surveyor_hero');
  const clips = g.userData.animations || [];
  const isPlaceholder = !!g.userData.placeholder;
  const root = new THREE.Group(); root.name = 'surveyor';
  const lean = new THREE.Group(); root.add(lean); // procedural lean/bob wrapper for rigless models
  let parts = null, mixer = null, actions = null, goggleNode = null, glassMats = [];
  let bonesR = null, bonesL = null, sockR = null, sockL = null;
  const sockets = { handR: null, handL: null, head: null };

  if (isPlaceholder || (clips.length === 0 && !g.getObjectByName('hand_R') && g.children.length === 0)) {
    const pb = buildPlaceholder(); parts = pb.parts; lean.add(pb.root);
    sockets.handR = parts.armR.holder; sockets.handL = parts.armL.holder; sockets.head = parts.neck; goggleNode = parts.goggles;
  } else {
    // normalise: the finished GLB front is -Z (verified in third person: with yaw 0 the face points at the camera), game forward is +Z in this
    // rig's local frame (player.js rotates the model by bodyYaw + PI) -> yaw PI. Scale to manifest height; pivot at the feet.
    const fit = new THREE.Group(); fit.name = 'surveyor_fit'; fit.rotation.y = Math.PI; fit.add(g); lean.add(fit);
    fit.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(g, true), hh = bb.max.y - bb.min.y;
    if (hh > 0.2) { const sc = (g.userData.def?.real_world_height_m || 1.78) / hh; fit.scale.setScalar(sc); fit.position.y = -bb.min.y * sc; }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    cleanArmWeights(g);
    goggleNode = g.getObjectByName('goggles') || null;
    if (goggleNode) goggleNode.traverse((o) => { if (o.isMesh && o.material) { o.material = o.material.clone(); glassMats.push(o.material); } });
    // bone names in the generated rig: handR/handL (also accept hand_R/hand_L). The sockets are children of the hand bones whose
    // world orientation is re-aligned every frame to the body frame (+Z barrel forward, pitched by aim), so weapons follow the hand but stay level.
    const hr = g.getObjectByName('handR') || g.getObjectByName('hand_R'); const hl = g.getObjectByName('handL') || g.getObjectByName('hand_L');
    const holderR = new THREE.Group(); holderR.name = 'socket_handR';
    if (hr) { hr.add(holderR); bonesR = { hand: hr, fore: hr.parent, up: hr.parent?.parent }; } else { holderR.position.set(-0.26, 1.0, 0.18); lean.add(holderR); }
    sockets.handR = holderR; sockR = hr ? holderR : null;
    const holderL = new THREE.Group(); holderL.name = 'socket_handL';
    if (hl) { hl.add(holderL); bonesL = { hand: hl, fore: hl.parent, up: hl.parent?.parent }; } else { holderL.position.set(0.26, 1.0, 0.18); lean.add(holderL); } sockets.handL = holderL; sockL = hl ? holderL : null;
    sockets.head = g.getObjectByName('head') || lean;
    if (clips.length) {
      mixer = new THREE.AnimationMixer(g); actions = {};
      const find = (re, not) => clips.find((c) => re.test(c.name) && !(not && not.test(c.name)));
      const pick = { idle: find(/idle|stand|breath/i, /crouch/i), walk: find(/walk/i, /crouch|sneak/i), run: find(/run|sprint|jog/i), crouchIdle: find(/crouch.*idle|idle.*crouch/i), crouchWalk: find(/crouch.*walk|sneak/i) || find(/crouch/i, /idle/i), jump: find(/jump|fall|air/i) };
      for (const [k, c] of Object.entries(pick)) if (c) { const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); actions[k] = a; }
      if (!actions.idle) { const a = mixer.clipAction(clips[0]); a.play(); a.setEffectiveWeight(0); actions.idle = a; }
      if (actions.jump) actions.jump.setLoop(THREE.LoopOnce, 1), (actions.jump.clampWhenFinished = true);
    }
  }
  const rigless = !parts && !mixer;

  // procedural state
  const S = { coat: 0, coatV: 0, coatZ: 0, coatZV: 0, tail: 0, hatP: 0, hatV: 0, leanZ: 0, leanX: 0, aimT: 0, armedT: 0, camT: 0, gog: 0, t: 0, jumpPlayed: false };
  const w = { idle: 0, walk: 0, run: 0, cIdle: 0, cWalk: 0 };

  function setGoggles(on) {
    S.gogTarget = on ? 1 : 0;
    if (glassMats.length) glassMats.forEach((m) => { if (m.color) m.color.setScalar(on ? 0.02 : 0.2); });
  }

  /** a: {speed, crouch, grounded, vy, turnRate, phase, aim, aimPitch, armed, fwd, right, accelFwd, accelRight, camera(0/1)} */
  function update(dt, a) {
    S.t += dt; const t = S.t;
    S.aimT = damp(S.aimT, a.aim, 14, dt); S.armedT = damp(S.armedT, a.armed, 8, dt); S.camT = damp(S.camT, a.camera || 0, 10, dt);
    if (S.gogTarget !== undefined) S.gog = damp(S.gog, S.gogTarget, 10, dt);
    const moveN = Math.min(1, a.speed / 3.2), runN = Math.max(0, Math.min(1, (a.speed - 3.2) / 2.8)), cr = a.crouch, air = a.grounded ? 0 : 1;
    // coat spring: target lean-back with speed + opposite to acceleration
    const wind = Math.sin(t * 1.9) * 0.02 + Math.sin(t * 0.7 + 1) * 0.015;
    const cTarget = THREE.MathUtils.clamp(0.06 + moveN * 0.16 + runN * 0.22 - a.accelFwd * 0.012, -0.35, 0.9) + wind + (air ? 0.25 : 0);
    S.coatV += ((cTarget - S.coat) * 70 - S.coatV * 9) * dt; S.coat += S.coatV * dt;
    const czTarget = THREE.MathUtils.clamp(-a.accelRight * 0.01 + a.turnRate * 0.03, -0.4, 0.4);
    S.coatZV += ((czTarget - S.coatZ) * 60 - S.coatZV * 8) * dt; S.coatZ += S.coatZV * dt;
    const hTarget = THREE.MathUtils.clamp(-a.accelFwd * 0.006 + (air ? -a.vy * 0.015 : 0), -0.3, 0.3);
    S.hatV += ((hTarget - S.hatP) * 80 - S.hatV * 10) * dt; S.hatP += S.hatV * dt;
    // turn lean (toward inside of turn) and accel lean
    S.leanZ = damp(S.leanZ, -THREE.MathUtils.clamp(a.turnRate * 0.05, -0.22, 0.22) * Math.min(1, a.speed / 3), 8, dt);
    S.leanX = damp(S.leanX, 0.05 * moveN + 0.1 * runN + THREE.MathUtils.clamp(a.accelFwd * 0.004, -0.1, 0.12) + 0.25 * cr, 9, dt);

    if (mixer) {
      // weights: idle <-> walk <-> run, crouch variants, jump overlay
      const tIdle = (1 - moveN) * (1 - cr), tWalk = moveN * (1 - runN) * (1 - cr), tRun = runN * (1 - cr);
      const tCI = (1 - moveN) * cr, tCW = moveN * cr;
      const tgt = { idle: tIdle, walk: tWalk, run: tRun, cIdle: tCI, cWalk: tCW };
      if (!actions.run) { tgt.walk += tgt.run; tgt.run = 0; }
      if (!actions.crouchIdle) { tgt.idle += tgt.cIdle; tgt.cIdle = 0; }
      if (!actions.crouchWalk) { tgt.walk += tgt.cWalk; tgt.cWalk = 0; }
      if (!actions.walk) { tgt.idle += tgt.walk; tgt.walk = 0; }
      const jw = actions.jump ? air : 0; const k = 1 - jw * 0.9;
      const set = (n, name) => { const act = actions[name]; if (!act) return; w[n] = damp(w[n], tgt[n], 10, dt); act.setEffectiveWeight(w[n] * k); };
      set('idle', 'idle'); set('walk', 'walk'); set('run', 'run'); set('cIdle', 'crouchIdle'); set('cWalk', 'crouchWalk');
      if (actions.walk) actions.walk.timeScale = Math.max(0.4, a.speed / 3.2); if (actions.run) actions.run.timeScale = Math.max(0.6, a.speed / 6);
      if (actions.crouchWalk) actions.crouchWalk.timeScale = Math.max(0.4, a.speed / 1.6);
      if (actions.jump) { if (air && !S.jumpPlayed) { actions.jump.reset().play(); S.jumpPlayed = true; } if (!air) S.jumpPlayed = false; actions.jump.setEffectiveWeight(jw); }
      mixer.update(dt);
      if (bonesR) poseArms(a);
    }
    if (parts) animatePlaceholder(a, moveN, runN, cr, air, t);
    else { // rigless GLB or clip-driven model: add body-level secondary motion
      lean.rotation.z = S.leanZ; lean.rotation.x = mixer ? S.leanX * 0.3 : S.leanX;
      if (!mixer) lean.position.y = Math.cos(2 * a.phase) * 0.025 * moveN - cr * 0.35 + (air ? 0.05 : 0);
      if (!mixer) lean.scale.y = 1 - cr * 0.28;
    }
  }

  /** swing a bone chain's upper arm so shoulder->hand points at `dir` (world), blended by w. Forearm keeps its animated bend. */
  function swingArm(b, dir, w) {
    if (!b || w < 0.01) return;
    b.up.updateWorldMatrix(true, true);
    b.up.getWorldPosition(_v1); b.hand.getWorldPosition(_v2); _v2.sub(_v1).normalize();
    _q1.setFromUnitVectors(_v2, dir); b.up.getWorldQuaternion(_q2); b.up.parent.getWorldQuaternion(_q3).invert();
    _q1.multiply(_q2); _q3.multiply(_q1); b.up.quaternion.slerp(_q3, w); b.up.updateMatrixWorld(true);
  }
  /** Armed / aiming / camera pose for the rigged GLB (clips only have idle+walk): arms raised toward the aim line, sockets level in the body frame. */
  function poseArms(a) {
    root.updateWorldMatrix(true, true);
    const rq = root.getWorldQuaternion(_q4); // body frame: +Z forward
    const pitch = THREE.MathUtils.clamp(a.aimPitch || 0, -1.2, 1.2) * Math.max(S.aimT, S.camT);
    const fwd = _v3.set(0, Math.sin(pitch), Math.cos(pitch)).applyQuaternion(rq);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(rq);
    bonesR.up.getWorldPosition(_v1); bonesL.up.getWorldPosition(_v2); const cen = _v1.clone().add(_v2).multiplyScalar(0.5);
    const raise = Math.max(S.aimT, S.camT); const wR = Math.min(1, raise + S.camT);
    // armed-idle / walking: the gun arm is NOT swung (wR = 0): the idle/walk clip hangs it naturally at the side, the weapon points down-forward (see sockets).
    // aiming (RMB) / camera: right arm swings to the aim point, level with the chest, pitched with the view
    const ptR = cen.clone().addScaledVector(fwd, 0.5).addScaledVector(down, 0.28 * (1 - raise)).addScaledVector(_v4.set(-0.08, 0, 0).applyQuaternion(rq), 1);
    _v1.copy(bonesR.up.getWorldPosition(new THREE.Vector3())); swingArm(bonesR, ptR.sub(_v1).normalize(), wR);
    const wL = Math.min(1, raise * 0.9 + S.camT);
    if (wL > 0.01) { const ptL = cen.clone().addScaledVector(fwd, 0.55).addScaledVector(down, 0.08 * (1 - raise)).add(_v4.set(0.08, 0, 0).applyQuaternion(rq)); swingArm(bonesL, ptL.sub(bonesL.up.getWorldPosition(new THREE.Vector3())).normalize(), wL); }
    // sockets: world orientation = body frame, pitched by aim (so weapon barrels point where the player aims)
    const carry = -1.0 * S.armedT * (1 - raise); // low carry: barrel angled ~57 deg down while the arm hangs; blends to the aim line when raised
    if (sockR) { bonesR.hand.getWorldQuaternion(_q1); _q2.setFromAxisAngle(AX, -(pitch + carry)); _q2.premultiply(rq); sockR.quaternion.copy(_q1.invert().multiply(_q2)); }
    if (sockL) { bonesL.hand.getWorldQuaternion(_q1); sockL.quaternion.copy(_q1.invert().multiply(rq)); }
  }

  function animatePlaceholder(a, moveN, runN, cr, air, t) {
    const P = parts, ph = a.phase, sw = Math.sin(ph) * (a.dir ?? 1);
    const legAmp = 0.5 * moveN + 0.3 * runN, kneeAmp = 0.55 + 0.7 * runN;
    // crouch geometry: lower hips and fold legs so feet stay planted (L1=L2)
    const hipsDrop = 0.43 * cr; const th = Math.acos(THREE.MathUtils.clamp((0.9 - hipsDrop) / 0.92, 0.2, 1)); // thigh flex when crouching
    const hipsBob = Math.cos(2 * ph) * 0.03 * moveN * (1 - cr * 0.5);
    P.hips.position.y = 0.95 - hipsDrop + hipsBob - air * 0.0;
    const setLeg = (leg, s, lead) => {
      const swing = s * legAmp * (1 - 0.4 * cr), kn = Math.max(0, Math.cos(ph + (lead ? 0 : Math.PI))) * kneeAmp * moveN * (1 - 0.5 * cr);
      const hipX = -swing + (th * cr) + (air ? 0.55 : 0) * (lead ? 1 : 0.4), kneeX = kn + (2 * th * cr) + (air ? 1.0 : 0) * (lead ? 1 : 0.6);
      leg.hip.rotation.x = hipX; leg.knee.rotation.x = kneeX; leg.ankle.rotation.x = -(hipX * 0.35) + (air ? 0.3 : 0);
    };
    setLeg(P.legL, sw, true); setLeg(P.legR, -sw, false);
    // torso: twist + bob + lean + breath
    const breath = Math.sin(t * 1.4) * 0.006;
    P.torso.rotation.set(S.leanX + a.aimPitch * 0.28 * S.aimT, -sw * 0.14 * moveN * (1 - S.aimT) + (a.aim ? 0.18 * S.aimT : 0), S.leanZ);
    P.torso.scale.y = 1 + breath;
    P.neck.rotation.set(-a.aimPitch * 0.5 - S.leanX * 0.5 + S.hatP * 0.4, 0, -S.leanZ * 0.6);
    P.hat.rotation.set(S.hatP, 0, S.coatZ * 0.25);
    P.skirt.rotation.set(S.coat - S.leanX * 0.6 + hipsDrop * 0.9, 0, S.coatZ);
    P.tail.rotation.set(Math.sin(t * 7.5 + ph) * 0.06 * (0.3 + runN * 1.5) + S.coat * 0.3, 0, 0);
    P.satchel.rotation.z = S.coatZ * 0.5 + Math.sin(ph) * 0.05 * moveN;
    // arms
    const armSwing = 0.55 * moveN + 0.3 * runN;
    const aimPitch = a.aimPitch, aimBlend = Math.max(S.aimT, S.camT * 0.0);
    const idleSway = Math.sin(t * 1.2) * 0.02;
    // armed-idle: gun hand held forward and down; aim: both arms raised along view pitch
    const rIdle = -(0.25 + 0.45 * S.armedT) + sw * armSwing * 0.7 * (1 - S.armedT * 0.8);
    const rAim = -(Math.PI / 2 + aimPitch * 0.85);
    P.armR.sh.rotation.set(THREE.MathUtils.lerp(rIdle, rAim, aimBlend), THREE.MathUtils.lerp(0, 0.06, aimBlend), THREE.MathUtils.lerp(0.04 + idleSway, -0.02, aimBlend));
    P.armR.el.rotation.x = -THREE.MathUtils.lerp(0.25 + 0.7 * S.armedT + (runN * 0.5), 0.12, aimBlend);
    const lAimW = Math.max(aimBlend, S.camT);
    const lIdle = -sw * armSwing - 0.1;
    const lAim = -(Math.PI / 2 + aimPitch * 0.85) * 0.96;
    P.armL.sh.rotation.set(THREE.MathUtils.lerp(lIdle, lAim, lAimW), THREE.MathUtils.lerp(0, -0.42, lAimW), THREE.MathUtils.lerp(-0.04 - idleSway, 0.12, lAimW));
    P.armL.el.rotation.x = -THREE.MathUtils.lerp(0.2 + runN * 0.6, 0.55, lAimW);
    // goggles: pushed up on the hat when off; down over the eyes when on
    P.goggles.position.set(0, 0.09 + (1 - S.gog) * 0.1, 0.075 - (1 - S.gog) * 0.06); P.goggles.rotation.x = (1 - S.gog) * -0.5;
    P.glass.opacity = 0.35 + 0.55 * S.gog;
    // camera-held pose (field camera): arms up in front
    root_camera(P, S.camT);
  }
  function root_camera(P, k) { if (k < 0.01) return; P.armR.sh.rotation.x = THREE.MathUtils.lerp(P.armR.sh.rotation.x, -1.3, k); P.armR.el.rotation.x = THREE.MathUtils.lerp(P.armR.el.rotation.x, -1.5, k); P.armL.el.rotation.x = THREE.MathUtils.lerp(P.armL.el.rotation.x, -1.6, k); P.armL.sh.rotation.x = THREE.MathUtils.lerp(P.armL.sh.rotation.x, -1.2, k); }

  /** Visibility modes used by the camera rig: 'full' | 'shadow' (FP: casts shadow only) | 'hidden'. */
  let curVis = 'full';
  function setVisibility(mode) {
    if (mode === curVis) return; curVis = mode;
    root.visible = mode !== 'hidden';
    const draw = mode === 'full';
    root.traverse((o) => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.colorWrite = draw; m.depthWrite = draw ? (m.userData._dw ?? (m.transparent ? false : true)) : false; } } });
  }
  function dispose() { root.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }

  return { root, sockets, update, setGoggles, setVisibility, dispose, isPlaceholder, hasClips: !!mixer, rigless, parts };
}
