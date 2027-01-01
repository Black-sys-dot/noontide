/**
 * The player in first person: nobody sees a body, but the sun still needs something to throw a shadow. A very light figure (about 400 triangles, three meshes,
 * no textures, no skeleton) that writes neither colour nor depth and only casts: torso with head and both arms on the gun, and two legs that swing with the step.
 * update(dt, a) takes the same animation state as the old Surveyor model ({ speed, phase, crouch, grounded, fwd }); +Z is forward, origin at the feet.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HIP = 0.92;
/** a tapered limb between two points */
function limb(a, b, ra, rb, seg = 7) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(rb, ra, d.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return g;
}
const ball = (x, y, z, rx, ry, rz) => { const g = new THREE.SphereGeometry(1, 9, 6); g.scale(rx, ry, rz); g.translate(x, y, z); return g; };

export function createShadowFigure() {
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const root = new THREE.Group(); root.name = 'playerShadow';
  const mesh = (parts, name) => { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); const m = new THREE.Mesh(g, mat); m.name = name; m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; return m; };
  // upper body, built around the hip so that it can lean and sink
  const upper = mesh([
    limb([0, -0.04, 0], [0, 0.5, 0], 0.15, 0.2, 9), ball(0, 0.5, 0, 0.22, 0.1, 0.13), limb([0, 0.5, 0], [0, 0.62, 0.01], 0.07, 0.065), ball(0, 0.73, 0.02, 0.112, 0.14, 0.128),
    limb([0.2, 0.5, 0], [0.24, 0.24, 0.12], 0.072, 0.058), limb([0.24, 0.24, 0.12], [0.06, 0.34, 0.42], 0.058, 0.046),   // right arm, hand on the gun
    limb([-0.2, 0.5, 0], [-0.22, 0.24, 0.14], 0.072, 0.058), limb([-0.22, 0.24, 0.14], [0.02, 0.33, 0.42], 0.058, 0.046), // left arm
    limb([0.04, 0.37, 0.4], [0.04, 0.38, 0.66], 0.045, 0.036),
  ], 'upper');
  const leg = (s) => { const pivot = new THREE.Group(); pivot.position.set(0.1 * s, HIP, 0); pivot.add(mesh([limb([0, 0.02, 0], [0, -0.46, 0.02], 0.092, 0.064), limb([0, -0.46, 0.02], [0, -0.86, 0], 0.062, 0.046), ball(0, -0.87, 0.06, 0.05, 0.05, 0.14)], 'leg')); return pivot; };
  const legR = leg(1), legL = leg(-1); upper.position.y = HIP; root.add(upper, legR, legL);
  const handR = new THREE.Object3D(); root.add(handR);
  let amp = 0;
  const update = (dt, a) => {
    const want = a.grounded === false ? 0.25 : Math.min(0.62, a.speed * 0.13); amp += (want - amp) * (1 - Math.exp(-10 * dt));
    const c = a.crouch || 0, sw = Math.sin(a.phase) * amp * (a.fwd < -0.1 ? -1 : 1), hip = HIP * (1 - 0.36 * c);
    legR.position.y = legL.position.y = hip; legR.scale.y = legL.scale.y = hip / HIP; legR.rotation.x = sw; legL.rotation.x = -sw;
    upper.position.y = hip + Math.abs(Math.cos(a.phase)) * 0.02 * Math.min(1, a.speed); upper.rotation.x = 0.04 + 0.3 * c + Math.min(0.14, a.speed * 0.022);
  };
  return { root, sockets: { handR }, update };
}
