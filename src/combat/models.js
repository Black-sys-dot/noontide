import * as THREE from 'three';

/**
 * Weapon / tool models. GLB (brass_revolver, rune_carbine) when present, otherwise procedural stand-ins.
 * Convention: origin at the grip, +Z along the barrel, +Y up. Each model exposes:
 *   root, muzzle (Object3D), parts {cylinder?, hammer?, lever?}, runeMats [Material] (emissive runes, intensity driven by combat)
 *   foregrip (Vector3, local, for the support hand)
 */
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; return o; };

function procRevolver() {
  const steel = mat(0x2a3238, { metalness: 0.8, roughness: 0.35 }), brass = mat(0xb5893a, { metalness: 0.75, roughness: 0.35 }), wood = mat(0x4a2f1c, { roughness: 0.7 }), silver = mat(0xd8dde0, { metalness: 0.9, roughness: 0.25 });
  const root = new THREE.Group(); root.name = 'revolver';
  root.add(mesh(new THREE.BoxGeometry(0.032, 0.05, 0.13), brass, 0, 0.02, 0.03));
  const barrel = mesh(new THREE.CylinderGeometry(0.0115, 0.0125, 0.2, 10), steel, 0, 0.03, 0.17); barrel.rotation.x = Math.PI / 2; root.add(barrel);
  const rib = mesh(new THREE.BoxGeometry(0.012, 0.008, 0.2), brass, 0, 0.048, 0.17); root.add(rib);
  const cyl = new THREE.Group(); cyl.position.set(0, 0.025, 0.05); root.add(cyl);
  const drum = mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.055, 12), brass); drum.rotation.x = Math.PI / 2; cyl.add(drum);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const h = mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.058, 6), steel, Math.cos(a) * 0.019, Math.sin(a) * 0.019, 0); h.rotation.x = Math.PI / 2; cyl.add(h); }
  const hammer = new THREE.Group(); hammer.position.set(0, 0.048, -0.03); hammer.add(mesh(new THREE.BoxGeometry(0.01, 0.03, 0.012), steel, 0, 0.012, 0)); root.add(hammer);
  const grip = mesh(new THREE.BoxGeometry(0.03, 0.1, 0.045), wood, 0, -0.045, -0.035); grip.rotation.x = 0.35; root.add(grip);
  const medal = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 10), silver, 0.0165, -0.04, -0.03); medal.rotation.z = Math.PI / 2; root.add(medal);
  const guard = mesh(new THREE.TorusGeometry(0.026, 0.004, 5, 10, Math.PI), brass, 0, -0.012, 0.0); guard.rotation.z = Math.PI; guard.rotation.y = Math.PI / 2; root.add(guard);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, 0.275); root.add(muzzle);
  return { root, muzzle, parts: { cylinder: cyl, hammer }, runeMats: [], foregrip: new THREE.Vector3(0, -0.03, 0.0) };
}

function procCarbine() {
  const steel = mat(0x2a3238, { metalness: 0.8, roughness: 0.35 }), brass = mat(0xb5893a, { metalness: 0.75, roughness: 0.35 }), wood = mat(0x3a2314, { roughness: 0.7 });
  const rune = new THREE.MeshStandardMaterial({ color: 0x14414b, emissive: 0x4ce0d2, emissiveIntensity: 0.4, roughness: 0.4 });
  const root = new THREE.Group(); root.name = 'carbine';
  root.add(mesh(new THREE.BoxGeometry(0.04, 0.06, 0.22), brass, 0, 0.02, 0.06));
  const barrel = mesh(new THREE.CylinderGeometry(0.012, 0.0135, 0.56, 10), steel, 0, 0.035, 0.45); barrel.rotation.x = Math.PI / 2; root.add(barrel);
  const mag = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 8), steel, 0, 0.0, 0.42); mag.rotation.x = Math.PI / 2; root.add(mag);
  root.add(mesh(new THREE.BoxGeometry(0.044, 0.075, 0.3), wood, 0, 0.0, -0.2)); const butt = mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), wood, 0, -0.02, -0.37); butt.rotation.x = -0.15; root.add(butt);
  root.add(mesh(new THREE.BoxGeometry(0.046, 0.04, 0.22), wood, 0, 0.0, 0.5).translateY(-0.03));
  const lever = new THREE.Group(); lever.position.set(0, -0.012, 0.03); root.add(lever);
  const loop = mesh(new THREE.TorusGeometry(0.045, 0.006, 5, 14, Math.PI * 1.3), brass, 0, -0.03, 0.0); loop.rotation.y = Math.PI / 2; loop.rotation.z = Math.PI * 0.85; lever.add(loop);
  for (let i = 0; i < 5; i++) root.add(mesh(new THREE.BoxGeometry(0.004, 0.003, 0.05), rune, 0, 0.0475, 0.25 + i * 0.1));
  root.add(mesh(new THREE.BoxGeometry(0.041, 0.004, 0.14), rune, 0, 0.0505 - 0.0, 0.07)); root.add(mesh(new THREE.BoxGeometry(0.003, 0.03, 0.1), rune, 0.0215, 0.02, 0.06)); root.add(mesh(new THREE.BoxGeometry(0.003, 0.03, 0.1), rune, -0.0215, 0.02, 0.06));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.035, 0.74); root.add(muzzle);
  return { root, muzzle, parts: { lever }, runeMats: [rune], foregrip: new THREE.Vector3(0, -0.04, 0.46) };
}

let HELD = null; // {lantern, grenade}: fitted GLB templates (null until preloaded)
function fitHeld(g, height, centre) { g.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(g, true), sc = height / Math.max(0.001, bb.max.y - bb.min.y); const w = new THREE.Group(); g.scale.multiplyScalar(sc); g.position.set(-(bb.min.x + bb.max.x) / 2 * sc, centre ? -(bb.min.y + bb.max.y) / 2 * sc : -bb.min.y * sc, -(bb.min.z + bb.max.z) / 2 * sc); w.add(g); g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } }); return w; }
async function preloadHeld(ctx) { if (HELD) return; HELD = {}; for (const [k, id, h, c] of [['lantern', 'umbral_lantern', 0.32, false], ['grenade', 'shade_grenade', 0.09, true]]) { try { const g = await ctx.assets.load(id); if (!g.userData.placeholder) HELD[k] = { g, h, c }; } catch (e) { /* proc */ } } }
const heldClone = (k) => { const e = HELD?.[k]; if (!e) return null; const c = e.g.clone(true); return fitHeld(c, e.h, e.c); };

export function procLantern() {
  const gl = heldClone('lantern'); if (gl) { let glass = null; gl.traverse((o) => { if (o.isMesh && o.material && !glass && o.material.emissive && o.material.emissive.getHex() !== 0) { o.material = o.material.clone(); glass = o.material; } }); return { root: gl, glass: glass || new THREE.MeshBasicMaterial() }; }
  return procLanternProc();
}
function procLanternProc() {
  const brass = mat(0xb5893a, { metalness: 0.75, roughness: 0.35 });
  const core = new THREE.MeshStandardMaterial({ color: 0x0b2a33, emissive: 0x2f7f8e, emissiveIntensity: 0.55, transparent: true, opacity: 0.85 });
  const root = new THREE.Group(); root.name = 'lantern';
  root.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 10), brass, 0, 0, 0)); root.add(mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.15, 10), core, 0, 0.085, 0));
  root.add(mesh(new THREE.ConeGeometry(0.06, 0.05, 10), brass, 0, 0.185, 0));
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; root.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 4), brass, Math.cos(a) * 0.048, 0.09, Math.sin(a) * 0.048)); }
  const handle = mesh(new THREE.TorusGeometry(0.055, 0.004, 4, 12, Math.PI), brass, 0, 0.205, 0); root.add(handle);
  return { root, glass: core };
}
export function procGrenade() {
  const gg = heldClone('grenade'); if (gg) return gg;
  const brass = mat(0xb5893a, { metalness: 0.75, roughness: 0.35 }), dark = new THREE.MeshStandardMaterial({ color: 0x0b2a33, emissive: 0x14414b, emissiveIntensity: 0.6, roughness: 0.3 });
  const root = new THREE.Group(); root.name = 'shade_grenade';
  root.add(mesh(new THREE.SphereGeometry(0.045, 12, 10), dark)); root.add(mesh(new THREE.TorusGeometry(0.046, 0.007, 5, 14), brass).rotateX(Math.PI / 2)); root.add(mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.03, 8), brass, 0, 0.052, 0));
  return root;
}

// Weapon GLBs are modelled lengthwise along X and scaled by *height* (so a 1.05 m "height" carbine would be 5 m long). We re-fit by length,
// detect the barrel end (the end whose cross-section is thinner / lower in Y) and rotate it onto +Z, origin near the grip.
const FIT = { revolver: { len: 0.30, grip: 0.16, muzzleY: 0.72, fore: [0, -0.03, 0.05] }, carbine: { len: 1.0, grip: 0.30, muzzleY: 0.62, fore: [0, -0.04, 0.46] } };
function fitWeapon(g, weaponId) {
  const cfg = FIT[weaponId] || FIT.revolver; g.updateMatrixWorld(true);
  const pts = []; const v = new THREE.Vector3();
  g.traverse((o) => { if (o.isMesh && o.geometry?.attributes.position) { const a = o.geometry.attributes.position; const step = Math.max(1, Math.floor(a.count / 4000)); for (let i = 0; i < a.count; i += step) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); pts.push(v.x, v.y, v.z); } } });
  const bb = new THREE.Box3().setFromObject(g, true); const sz = bb.getSize(new THREE.Vector3());
  const ax = sz.x >= sz.z ? 0 : 2; const L = ax === 0 ? sz.x : sz.z; const lo = ax === 0 ? bb.min.x : bb.min.z;
  // thickness (Y range) in the first / last 15% along the long axis
  let a0 = [1e9, -1e9], a1 = [1e9, -1e9];
  for (let i = 0; i < pts.length; i += 3) { const t = (pts[i + ax] - lo) / L; const y = pts[i + 1]; if (t < 0.15) { a0[0] = Math.min(a0[0], y); a0[1] = Math.max(a0[1], y); } else if (t > 0.85) { a1[0] = Math.min(a1[0], y); a1[1] = Math.max(a1[1], y); } }
  const barrelAtMax = (a1[1] - a1[0]) < (a0[1] - a0[0]); // thinner end = barrel
  const s = cfg.len / L, yawBarrel = ax === 0 ? (barrelAtMax ? -Math.PI / 2 : Math.PI / 2) : (barrelAtMax ? 0 : Math.PI); // rotation about Y taking the barrel direction onto +Z
  const dirSign = barrelAtMax ? 1 : -1; const back = barrelAtMax ? lo : lo + L; // coordinate of the grip/stock end along the axis
  const pivot = new THREE.Group(); pivot.rotation.y = yawBarrel; g.scale.multiplyScalar(s);
  const gripPos = back + dirSign * cfg.grip * L; // along the axis, original units
  const off = new THREE.Vector3(ax === 0 ? gripPos : (bb.min.x + bb.max.x) / 2, 0, ax === 2 ? gripPos : (bb.min.z + bb.max.z) / 2);
  const yOrigin = bb.min.y + (bb.max.y - bb.min.y) * 0.62; // grip height: just under the frame
  g.position.set(-off.x * s, -yOrigin * s, -off.z * s); pivot.add(g);
  const muzzle = new THREE.Object3D(); const mz = (1 - cfg.grip) * cfg.len; muzzle.position.set(0, (bb.min.y + (bb.max.y - bb.min.y) * cfg.muzzleY - yOrigin) * s, mz); pivot.add(muzzle);
  return { pivot, muzzle, fore: new THREE.Vector3(...cfg.fore), info: { ax, barrelAtMax, L, s } };
}

/** Load a weapon model (GLB if available) -> {root, muzzle, parts, runeMats, foregrip}. */
export async function loadWeaponModel(ctx, weaponId, assetId) {
  await preloadHeld(ctx);
  const g = await ctx.assets.load(assetId).catch(() => null);
  if (!g || g.userData.placeholder) return weaponId === 'carbine' ? procCarbine() : procRevolver();
  const root = new THREE.Group(); root.name = weaponId;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  let fit; try { fit = fitWeapon(g, weaponId); } catch (e) { console.warn('[weapon fit]', e); return weaponId === 'carbine' ? procCarbine() : procRevolver(); }
  root.add(fit.pivot); const muzzle = fit.muzzle;
  const runeMats = []; // only materials that really emit: matching the NAME 'rune_carbine_mat' (ordinary PBR) used to make the whole carbine glow cyan
  g.traverse((o) => { if (!o.isMesh || !o.material) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
    ms.forEach((m, i) => { if (m.emissive && m.emissive.getHex() !== 0) { const c = m.clone(); if (!c.emissive || c.emissive.getHex() === 0) c.emissive = new THREE.Color(0x4ce0d2); if (Array.isArray(o.material)) o.material[i] = c; else o.material = c; runeMats.push(c); } }); });
  root.userData.fit = fit.info;
  return { root, muzzle, parts: { cylinder: g.getObjectByName('cylinder'), hammer: g.getObjectByName('hammer'), lever: g.getObjectByName('lever') }, runeMats, foregrip: fit.fore };
}
