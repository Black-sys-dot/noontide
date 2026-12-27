/** The defeat: the body is gone and the costume comes down, bottom first; the head stays a moment, falls, rolls once and lies mask up.
 *  Done on the bones' world matrices only (after the pose), so the skeleton, mesh and shader are untouched. Call release() before posing.
 *  The fall is a squash of space towards the floor: whatever is below a rising front lies flat, what is above comes down by as much.
 *  Neighbouring points stay neighbours, so cloth cannot knot or stretch into needles. */
import * as THREE from 'three';
const FALL = 0.8, LAG = 0.42, THIN = 0.2;
const clamp01 = (x) => Math.max(0, Math.min(1, x)), smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

export function createCollapse(jester, bones) {
  const root = jester.object, head = bones.head;
  const body = Object.entries(jester.bones).filter(([n, b]) => b !== head && !/^(foot|toe)/.test(n)).map(([, b]) => b);
  const arm = body.map((b) => /arm|hand|thumb|index|middle|ring|pinky|sleeve|shin|midleg/.test(b.name));      // thin things that would lie there like sticks
  const chains = []; head.traverse((b) => { if (b.isBone && /^chain/.test(b.name)) chains.push(b); });      // parents first
  const touched = new Set(), inv = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  const restQ = new THREE.Quaternion(); head.matrixWorld.clone().premultiply(inv.copy(root.matrixWorld).invert()).decompose(P, restQ, S);
  // points of the head (mask, hood, horns) in the head bone's own frame, to rest it on the floor
  const shell = [], toHead = head.matrixWorld.clone().invert();
  jester.head.object.traverse((o) => {
    if (!o.isMesh || !o.name || /chain|strip|halo|_ink/.test(o.name)) return;
    const a = o.geometry.attributes.position, pts = [];
    for (let i = 0; i < a.count; i += 9) {
      v.fromBufferAttribute(a, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, v);
      pts.push(v.applyMatrix4(o.matrixWorld).applyMatrix4(toHead).clone());
    }
    shell.push({ o, pts });
  });
  /** lowest point of the head below its bone, turned by q */
  const drop = (q, scale, torn) => {
    let min = 0;
    for (const { o, pts } of shell) { if (torn && /hornL/.test(o.name)) continue; let shown = true; for (let p = o; p && p !== head; p = p.parent) shown &&= p.visible; if (!shown) continue; for (const p of pts) min = Math.min(min, v.copy(p).multiply(scale).applyQuaternion(q).y); }
    return -min;
  };
  const fix = (b, m) => { b.matrixWorld.multiplyMatrices(root.matrixWorld, m); b.matrixWorldAutoUpdate = false; touched.add(b); };

  return {
    release() { for (const b of touched) { b.matrixWorldAutoUpdate = true; b.matrixWorldNeedsUpdate = true; } touched.clear(); },
    /** t: seconds since the body left (< 0: not yet); keep: bones that must stay where they are (the torn horn on the floor) */
    update(t, keep = []) {
      if (t < 0) return;
      root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
      const local = (b) => b.matrixWorld.clone().premultiply(inv);
      const posed = body.map(local), H = local(head), K = keep.map(local);
      const u = clamp01(t / FALL), front = 3.5 * u * u * (2 - u), after = Math.max(0, t - FALL);
      const k = THIN * (1 + 0.5 * Math.exp(-after * 7) * Math.abs(Math.sin(after * 13)));      // the last air goes out of it
      const soft = (x) => 0.12 * Math.log1p(Math.exp(x / 0.12));
      const zc = 0.5 * (new THREE.Vector3().setFromMatrixPosition(local(bones.footL)).z + new THREE.Vector3().setFromMatrixPosition(local(bones.footR)).z);
      body.forEach((b, i) => {
        const m = posed[i]; P.setFromMatrixPosition(m);
        const y = P.y, over = soft(y - front) - soft(-front), gone = 1 - 1 / (1 + Math.exp(-(y - front) / 0.12)), started = smooth(t / 0.18);
        const s = gone * started, sv = 1 - (1 - k) * s;
        P.y = y + ((0.5 * k * y + (1 - 0.5 * k) * over) - y) * started + s * (0.06 + 0.06 * (1 + Math.sin(y * 8 + P.x * 5)));
        P.x *= 1 + 0.12 * s;
        P.z = zc + (P.z - zc) * (1 - 0.3 * s) + 0.2 * s * Math.sin(y * 5.4);      // it folds over itself as it lands
        // arms and whatever else stuck out fall in beside the rest, and go limp and short
        const rx = P.x, rz = P.z - zc, far = Math.hypot(rx, rz) - 0.36; if (far > 0) { const c = 1 - (s * 0.75 * far) / (far + 0.36); P.x = rx * c; P.z = zc + rz * c; }
        const e = m.elements, sh = arm[i] ? 1 - 0.45 * s : 1 + 0.06 * s;
        for (let c = 0; c < 3; c++) { e[c * 4] *= sh; e[c * 4 + 1] *= sv; e[c * 4 + 2] *= sh; }
        m.setPosition(P); fix(b, m);
      });
      // the head
      H.decompose(P, Q, S);
      const tf = t - LAG;
      if (tf > 0) {
        // mask to the sky, tipped a little to the player, the neck turned away to the side
        const X = new THREE.Vector3(1, 0, 0), up = new THREE.Quaternion().setFromAxisAngle(X, 0.45).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 2.1))
          .multiply(new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2)).multiply(restQ);
        const torn = keep.length > 0, low = drop(up, S, torn), h = Math.max(0.05, P.y - low), g = 9.81, hit = Math.sqrt((2 * h) / g), roll = 0.95;
        const w = smooth((tf - hit * 0.55) / (hit * 0.45 + roll));
        const q = Q.clone().slerp(up, smooth(tf / (hit + roll))).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 2 * Math.PI * w));
        const tb = tf - hit, bounce = tb > 0 ? Math.max(0, 1.25 * tb - 4.9 * tb * tb) : 0, floor = drop(q, S, torn) + bounce;
        const y0 = P.y - (g * Math.min(tf, hit) ** 2) / 2;
        P.y = tf < hit ? Math.max(y0, floor) : floor;
        P.z += 0.75 * w; P.x += 0.16 * w;
        Q.copy(q);
      }
      fix(head, H.compose(P, Q, S));
      // the short chains do not stand up from the lying head: they settle on the floor
      const flat = smooth((tf - 0.3) / 0.45);
      if (flat > 0) {
        head.updateMatrixWorld(true);
        const ms = chains.map(local);
        chains.forEach((b, i) => { const m = ms[i]; P.setFromMatrixPosition(m); const e = m.elements; for (let c = 0; c < 3; c++) e[c * 4 + 1] *= 1 - 0.92 * flat; P.y += (0.035 - P.y) * flat; m.setPosition(P); fix(b, m); });
      }
      keep.forEach((b, i) => fix(b, K[i]));
    },
  };
}
