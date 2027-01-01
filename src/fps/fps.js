import * as THREE from 'three';
import { FPS_CFG as CFG } from './config.js';
import { createSound } from './sound.js';
import { createArms, ARMS_HIP, ARMS_HIP_ROT } from './arms.js';
import { createFx } from './fx.js';
import { createReloadVfx, punch, SPENT_BURST } from './reload-fx.js';
import * as RL from './reload.js';
import { rlCheck } from './reload-check.js';
import { createHud } from './hud.js';
import { NOONWIFE } from '../monsters/noonwife.js';
import { SAINT } from '../monsters/hollowSaint.js';
import { createQuest } from './quest.js';
import { createJesterBoss } from './enemies/jesterBoss.js';
import { createPerf } from './perf.js';
import { createTitle, createSettingsForm } from './title.js';
import { readSettings, writeSettings, readSave } from './save.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const fmtClock = (h) => { const m = Math.floor(h * 60); return String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

/**
 * First-person gun + shooting + minimal day loop. Model-agnostic: nodes named cylinder / hammer / trigger / loading_gate are animated if the
 * GLB has them (see config.js); otherwise only whole-gun procedural recoil + reload motion is applied.
 */
export function initFps(o) {
  const { scene, camera, renderer, state, bus, Q, C, P, vm, vmHolder, vmS, canvas, heightAt, setHour, KING, getLive, VM_POSE } = o;
  const vmWeapons = o.vmWeapons;
  const revRoot = vmWeapons.revolver || (() => { if (CFG.active !== 'arcflare') return null; const g = new THREE.Group(); vmHolder.add(g); vmWeapons.revolver = g; return g; })();
  if (!revRoot) return null;
  let wRoot = revRoot, PROF = CFG.profiles.revolver, ENERGY = false, arms = null;
  const mute = Q.has('mute'), snd = createSound(mute), fx = createFx({ scene, heightAt });
  const S = { loaded: Array(PROF.mag).fill(true), cur: 0, cylDeg: 0, cd: 0, since: 9, reload: null, tonic: 0, started: false, paused: true, dead: false, ended: false, dayT: 0, hp: CFG.hp, noHurt: 0, kills: 0, shots: 0, cap: false, capEnemies: false, kickP: 0, kickV: 0, kickY: 0, smokeT: 0, cylRot: 0, cylTarget: 0, sens: 1, vol: 0.8, hitStop: 0, title: false, perk: null };
  const settings = readSettings(); if (Q.has('q')) settings.quality = Q.get('q');
  const ammo = () => S.loaded.filter(Boolean).length;
  state.player.hp = CFG.hp; NOONWIFE.damage = CFG.noonwifeDamage; SAINT.damage = CFG.saintDamage;
  for (const id of ['hint', 'ctl']) document.getElementById(id)?.classList.add('hide');

  // --- viewmodel setup (runs for the fallback revolver and again for the Arcflare GLB when it loads)
  const maxA = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  // --- viewmodel pass: its OWN scene + camera (FOV 55, near 0.01) rendered after the world/post into a 4x MSAA HDR target, then tone-mapped onto the canvas.
  // The gun never clips into the world and is not FOV-distorted. Own light rig: sun key (from the world sun) + moon + warm bounce fill + the scene environment.
  const vmScene = new THREE.Scene(); scene.remove(vm); vmScene.add(vm);
  const vmCam = new THREE.PerspectiveCamera(CFG.vmFov, 1, 0.01, 6);
  const vmSun = new THREE.DirectionalLight(0xfff1d0, 2), vmMoon = new THREE.DirectionalLight(0x9fb4d6, 0), vmKey = new THREE.DirectionalLight(0xfff4e2, 0.9), vmFill = new THREE.DirectionalLight(0xffdec8, 0.35), vmRim = new THREE.DirectionalLight(0xc6dcff, 0.35);
  vmScene.add(vmSun, vmMoon, vmKey, vmFill, vmRim, vmSun.target, vmMoon.target, vmKey.target, vmFill.target, vmRim.target);
  const vmRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
  const blitMat = new THREE.MeshBasicMaterial({ map: vmRT.texture, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const blitScene = new THREE.Scene(), blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const blitQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blitMat); blitQuad.frustumCulled = false; blitScene.add(blitQuad);
  let worldSun = null, worldMoon = null; const _sz = new THREE.Vector2(), _cc = new THREE.Color(), shadeF = { v: 0 };
  scene.traverse((l) => { if (l.isDirectionalLight) { if (!worldSun) worldSun = l; else if (!worldMoon) worldMoon = l; } });
  const _ld = new THREE.Vector3(), _lq = new THREE.Vector3();
  // Screen rect (device px, top-left origin) that covers everything in the viewmodel scene. The target only ever grows (in 128 px steps)
  // until the canvas changes, so recoil and reload motion do not reallocate it. ?vmfull forces the old full-screen pass (pixel comparison).
  const _vp = new THREE.Vector4(), _vb = new THREE.Vector3(), _vm4 = new THREE.Matrix4(), VMFULL = Q.has('vmfull');
  let vmW = 0, vmH = 0, vmSW = 0, vmSH = 0, vmFullNow = VMFULL;
  function vmRect(sw, sh) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, full = vmFullNow;
    vmCam.aspect = sw / sh; vmCam.clearViewOffset(); vmCam.updateProjectionMatrix(); vmCam.updateMatrixWorld(true); vmScene.updateMatrixWorld(true);
    const add = () => { _vb.applyMatrix4(vmCam.matrixWorldInverse); if (_vb.z > -vmCam.near) { full = true; return; } _vb.applyMatrix4(vmCam.projectionMatrix); const px = (_vb.x + 1) * 0.5 * sw, py = (1 - _vb.y) * 0.5 * sh; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); };
    vm.traverseVisible((o) => {
      if (o.isSprite) { const e = o.matrixWorld.elements, r = 0.75 * Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6])); if (o.material.opacity <= 0.001) return; for (let i = 0; i < 4; i++) { _vb.set(i & 1 ? r : -r, i & 2 ? r : -r, 0).applyQuaternion(vmCam.quaternion); _vb.x += e[12]; _vb.y += e[13]; _vb.z += e[14]; add(); } return; }
      if (!o.geometry) return; if (o.isInstancedMesh) { full = true; return; }
      if (o.isSkinnedMesh) { o.skeleton.update(); const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += 17) { o.getVertexPosition(i, _vb); _vb.applyMatrix4(o.matrixWorld); add(); } x0 -= 12; y0 -= 12; x1 += 12; y1 += 12; return; } // arms: sampled posed vertices, so the pass stays small
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox; if (bb.isEmpty()) return;
      for (let i = 0; i < 8; i++) { _vb.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(o.matrixWorld); add(); }
    });
    if (full || x1 < x0) { x0 = 0; y0 = 0; x1 = sw; y1 = sh; }
    x0 = Math.max(0, Math.floor(x0) - 8); y0 = Math.max(0, Math.floor(y0) - 8); x1 = Math.min(sw, Math.ceil(x1) + 8); y1 = Math.min(sh, Math.ceil(y1) + 8);
    if (sw !== vmSW || sh !== vmSH) { vmSW = sw; vmSH = sh; vmW = vmH = 0; }
    vmW = Math.min(sw, Math.max(vmW, Math.ceil(Math.max(1, x1 - x0) / 128) * 128)); vmH = Math.min(sh, Math.max(vmH, Math.ceil(Math.max(1, y1 - y0) / 128) * 128));
    if (vmRT.width !== vmW || vmRT.height !== vmH) vmRT.setSize(vmW, vmH);
    return { x: Math.max(0, Math.min(x0, sw - vmW)), y: Math.max(0, Math.min(y0, sh - vmH)), w: vmW, h: vmH };
  }
  const _sideQ = new THREE.Quaternion();
  function drawViewmodel() {
    if (reloadCold && scene.environment) compileReload();
    if (!vm.visible) return;
    vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion); vmCam.position.copy(camera.position); vmCam.quaternion.copy(camera.quaternion);
    if (S.side) { // captures (?film=side): look at the hands from the player's left, orbiting a point at the grip
      const at = _ld.set(0.08, -0.08, -0.62).applyQuaternion(camera.quaternion).add(camera.position); _lq.set(0, 1, 0).applyQuaternion(camera.quaternion); const turn = _sideQ.setFromAxisAngle(_lq, -S.side);
      vmCam.position.sub(at).applyQuaternion(turn).add(at); vmCam.quaternion.premultiply(turn); }
    renderer.getDrawingBufferSize(_sz); const R = vmRect(_sz.x, _sz.y);
    const lightFrom = (L, tgt, k) => { tgt.target.position.copy(camera.position); if (!L) { tgt.intensity = 0; return; } _ld.copy(L.position).sub(L.target.position).normalize(); tgt.position.copy(camera.position).addScaledVector(_ld, 5); tgt.color.copy(L.color); tgt.intensity = L.intensity * k; };
    const camLight = (tgt, x, y, z, intensity) => { _lq.set(x, y, z).normalize().applyQuaternion(camera.quaternion); tgt.target.position.copy(camera.position); tgt.position.copy(camera.position).addScaledVector(_lq, 5); tgt.intensity = intensity; };
    const W = state.sun.weight ?? 0, sh = 1 - 0.78 * shadeF.v;
    lightFrom(worldSun, vmSun, 0.35 * sh); lightFrom(worldMoon, vmMoon, 0.45);
    camLight(vmKey, -0.55, 0.65, 0.45, (0.65 + 0.50 * W) * (0.6 + 0.4 * sh));
    camLight(vmFill, 0.55, -0.30, 0.65, 0.24 + 0.16 * W);
    camLight(vmRim, 0.50, 0.65, -0.65, 0.30 + 0.16 * W);
    vmScene.environment = scene.environment; vmScene.environmentIntensity = (scene.environmentIntensity ?? 1) * CFG.vmEnv * (0.55 + 0.45 * sh);
    const ac = renderer.autoClear, tm = renderer.toneMapping, te = renderer.toneMappingExposure, rt = renderer.getRenderTarget(), ca = renderer.getClearAlpha(); renderer.getClearColor(_cc);
    vmCam.setViewOffset(_sz.x, _sz.y, R.x, R.y, R.w, R.h);
    renderer.setRenderTarget(vmRT); renderer.setClearColor(0x000000, 0); renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.render(vmScene, vmCam);
    vmCam.clearViewOffset(); // the muzzle reprojection needs the full-screen projection
    const pr = renderer.getPixelRatio(); renderer.setRenderTarget(null); renderer.getViewport(_vp);
    renderer.setViewport((R.x + 0.01) / pr, (_sz.y - R.y - R.h + 0.01) / pr, (R.w + 0.01) / pr, (R.h + 0.01) / pr);
    renderer.autoClear = false; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = CFG.vmExposure * (0.8 + 0.3 * W); renderer.render(blitScene, blitCam);
    renderer.setViewport(_vp);
    renderer.autoClear = ac; renderer.toneMapping = tm; renderer.toneMappingExposure = te; renderer.setRenderTarget(rt); renderer.setClearColor(_cc, ca);
  }
  const muzzle = new THREE.Vector3(0, 0.02, 0.18); let N = {};
  const charm = { ax: 0, az: 0, vx: 0, vz: 0, n: 0, p1: new THREE.Vector3(), p2: new THREE.Vector3(), pStrafeV: 0, pFwdV: 0, pyaw: C.yaw, ppitch: C.pitch, pDyaw: 0, pDpitch: 0 };
  // --- cell reload (timeline: reload.js). The spent cell is a dead, opaque clone that flies; the fresh one rides in the left hand.
  const dbgR = parseFloat(Q.get('armr')), dbgK = Q.get('armshort');   // captures: ?armr=<s> freezes the reload there, ?armshort = the short one
  let vfx = null; const uBurn = { value: 0 }, _punch = [0, 0, 1], uFill = { value: 1 };
  let spentCell = null, heldCell = null, airCell = null, gunNode = null, gunModel = null, fade = null;
  const _hp = new THREE.Vector3(), _hq = new THREE.Quaternion(), _eu = new THREE.Euler(), _rq = new THREE.Quaternion(), _rv = new THREE.Vector3(), _rv2 = new THREE.Vector3(), _rv3 = new THREE.Vector3(), _rm = new THREE.Matrix4(), _gm = new THREE.Matrix4(), _rs = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _X = new THREE.Vector3(1, 0, 0), _pivot = new THREE.Vector3().fromArray(RL.TRIGGER_PIVOT), _rq2 = new THREE.Quaternion();
  const cellCopy = (node, dead) => { const c = node.clone(true); c.traverse((m) => { if (!m.isMesh) return; m.frustumCulled = false;
    const list = [].concat(m.material).map((mt) => { const k = mt.clone(); k.transparent = false; k.opacity = 1; if (dead) { k.emissive?.setRGB(0, 0, 0); k.emissiveIntensity = 0; k.color?.multiplyScalar(0.42); } return k; });
    m.material = Array.isArray(m.material) ? list : list[0]; }); c.position.set(0, 0, 0); c.quaternion.identity(); c.visible = false; return c; };
  /** make a material's glow run back up the gun after the slam: base, rear bar, side strips (back to front), cat emblem, muzzle (uFill 0..1) */
  function refillable(mt) {
    const prev = mt.onBeforeCompile, key = mt.customProgramCacheKey();
    mt.onBeforeCompile = (sh, r) => { prev.call(mt, sh, r); sh.uniforms.uFill = uFill;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGunP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGunP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGunP;\nuniform float uFill;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uFill < 0.999) { float at = vGunP.y < -0.01 ? 0.04 : vGunP.z > 0.04 ? 0.2 : vGunP.z < -0.176 ? 0.9 : (vGunP.y > 0.041 && vGunP.z > -0.012 && vGunP.z < 0.025) ? 0.76 : 0.3 + 0.36 * clamp((0.04 - vGunP.z) / 0.215, 0.0, 1.0);
  float f = uFill * 1.04; float lit = step(at, f); float front = lit * (1.0 - smoothstep(0.0, 0.13, f - at)); totalEmissiveRadiance *= mix(0.04, 1.0, lit) + 2.6 * front; }`); };
    mt.customProgramCacheKey = () => key + '-refill'; mt.needsUpdate = true;
  }
  /** a charged cell: pink bands, lit edges and its own pink parts glowing (amount = uniform `u`) */
  function charged(mt, u) {
    mt.onBeforeCompile = (sh) => { sh.uniforms.uCG = u;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCellP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCellP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCellP;\nuniform float uCG;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float sat = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
  float band = step(abs(vCellP.y + 0.0135), 0.0022) + step(abs(vCellP.y - 0.006), 0.0018) + step(abs(vCellP.y - 0.022), 0.0018);
  float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.0);
  totalEmissiveRadiance += uCG * (vec3(1.0, 0.06, 0.42) * (1.7 * band + 0.7 * rim + 0.03) + diffuseColor.rgb * smoothstep(0.08, 0.35, sat) * 0.55); }`); };
    mt.customProgramCacheKey = () => 'cell-charged'; mt.needsUpdate = true;
  }
  /** the spent cell: orange heat at its edges (amount = uBurn) */
  function burning(mt) {
    mt.onBeforeCompile = (sh) => { sh.uniforms.uBurn = uBurn;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBurn;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 1.4); totalEmissiveRadiance += uBurn * vec3(1.0, 0.3, 0.02) * (0.04 + 4.0 * rim * rim); }`); };
    mt.customProgramCacheKey = () => 'cell-burning'; mt.needsUpdate = true;
  }
  const uGunCell = { value: 0 }, uHandCell = { value: 1 };
  function setupReload(model) {
    gunModel = model; gunNode = model.getObjectByName('arcflare') || null;
    const cn = N.cell; if (!cn) return;
    spentCell = cellCopy(cn.n, true); vm.add(spentCell);
    spentCell.traverse((m) => { if (m.isMesh) for (const mt of [].concat(m.material)) burning(mt); }); heldCell = cellCopy(cn.n, false); airCell = cellCopy(cn.n, false); vm.add(airCell);
    for (const c of [heldCell, airCell]) c.traverse((m) => { if (m.isMesh) for (const mt of [].concat(m.material)) charged(mt, uHandCell); });
    for (const mt of cn.mats || []) charged(mt, uGunCell);
    for (const mt of N.strips?.mats || []) refillable(mt);
  }
  /** this frame's reload pose: the running reload, or an interrupted one blending back to the hold (scratch objects: no garbage) */
  const _poseP = RL.neutral(), _fadeP = RL.neutral(), _atP = RL.neutral(), _fly = { d: [0, 0, 0] };
  const reloadPose = () => { const r = S.reload; if (r && r.kind === 'cell') return RL.sample(r.variant, r.t, _poseP); return fade ? RL.faded(RL.sample(fade.variant, fade.t, _fadeP), 1 - ss(0, RL.FADE, fade.age), _poseP) : null; };
  const _com = new THREE.Vector3().fromArray(RL.COM), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _Z = new THREE.Vector3(0, 0, 1);
  /** gun space: the thrown gun's tumble (flip, then twist) about its centre of mass */
  function tumble(o, out) {
    _qa.setFromAxisAngle(_X, o.flip).multiply(_qb.setFromAxisAngle(_Z, o.twist));
    _rv.copy(_com).applyQuaternion(_qa); _rv.subVectors(_com, _rv); return out.compose(_rv, _qa, _one);
  }
  /** gun space: the twirl round the trigger finger */
  function twirl(angle, shift, out) {
    _qb.setFromAxisAngle(_X, angle); _rv.copy(_pivot).applyQuaternion(_qb); _rv.subVectors(_pivot, _rv);
    _rv.x += RL.SPIN_OFFSET[0] * shift; _rv.y += RL.SPIN_OFFSET[1] * shift; _rv.z += RL.SPIN_OFFSET[2] * shift; return out.compose(_rv, _qb, _one);
  }
  const _nm = new THREE.Matrix4(), _nm2 = new THREE.Matrix4(), _ns = new THREE.Vector3();
  /** vmHolder transform = the hold (basePos, baseQuat) plus the reload pose `g`, weakened a little while aiming */
  function holderWith(g, basePos, baseQuat, ads, pos, quat) {
    const k = 1 - 0.4 * ads; _eu.set(g.pitch * k, g.yaw * k, g.roll * k, 'YXZ'); pos.copy(basePos); pos.x += g.x * (1 - 0.3 * ads); pos.y += g.y * (1 - 0.5 * ads); pos.z += g.z; quat.setFromEuler(_eu).multiply(baseQuat);
  }
  const _U = new THREE.Matrix4();
  const gunLocal = () => { wRoot.updateMatrix(); gunModel.updateMatrix(); return _U.copy(wRoot.matrix).multiply(gunModel.matrix); };
  /** gun model space -> vm space at the moment `t` of the reload (where the eject happened) */
  function gunAt(variant, t, basePos, baseQuat, ads, out) {
    const p = RL.sample(variant, t, _atP); holderWith(p.gun, basePos, baseQuat, ads, _hp, _hq); out.compose(_hp, _hq, _one); return out.multiply(gunLocal());
  }
  const _baseP = new THREE.Vector3(), _baseQ = new THREE.Quaternion(), _org = new THREE.Vector3(), _dir = new THREE.Vector3();
  const unmove = new THREE.Matrix4(), rightM = new THREE.Matrix4(), cellM = new THREE.Matrix4(), toModel = new THREE.Matrix4();
  const _Hg = new THREE.Matrix4(), _Hb = new THREE.Matrix4(), _hh = new THREE.Vector3(), _hhq = new THREE.Quaternion(), _bq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _cq = new THREE.Quaternion(), _bs = new THREE.Vector3(), _bp = new THREE.Vector3();
  const _well = [0, 0, 0], _wdir = [0, 0, 0], _cpos = [0, 0, 0], _coinAxis = new THREE.Vector3(0.3, 0.1, 1).normalize();
  /** what arms.js needs from the reload: rightM = gun-space transform of the right arm, cellM = where the left hand holds the cell (gun space) */
  const armsIn = { rl: null, unmove, rightM, cellM, toModel, view: new THREE.Vector3() };
  /** everything the reload does to the gun, its cell and the effects (the hands: arms.js) */
  function applyReload(p, ads) {
    _baseP.copy(vmHolder.position); _baseQ.copy(vmHolder.quaternion);
    if (p) holderWith(p.gun, _baseP, _baseQ, ads, vmHolder.position, vmHolder.quaternion);
    if (p && gunModel) { // gun space: where a thing that stays with the body went while the gun moved
      const U = gunLocal();
      _Hg.compose(vmHolder.position, vmHolder.quaternion, _one).multiply(U); toModel.copy(_Hg).invert();
      _Hb.compose(_baseP, _baseQ, _one).multiply(U); unmove.copy(toModel).multiply(_Hb); armsIn.view.set(0, 0, 1).transformDirection(toModel);
      holderWith(p.right, _baseP, _baseQ, ads, _hh, _hhq); rightM.compose(_hh, _hhq, _one).multiply(U).premultiply(toModel).multiply(tumble(p.right, _nm));
      // the left hand's cell: camera space -> gun space
      _Hb.decompose(_bp, _bq, _bs); const l = p.left;
      _wq.setFromEuler(_eu.set(l[3], l[4], l[5], 'YXZ')).multiply(_bq);
      cellM.compose(_rv.set(l[0], l[1], l[2]), _wq, _bs).premultiply(toModel);
    }
    if (gunNode) { if (p) { tumble(p.gun, _nm2).multiply(twirl(p.spin, p.spinShift, _nm)); _nm2.decompose(gunNode.position, gunNode.quaternion, _ns); } else { gunNode.position.set(0, 0, 0); gunNode.quaternion.identity(); } }
    uFill.value = p ? p.fill : 1;
    // the seated fresh cell keeps its charge glow and lets it die down as the reload ends
    const act = S.reload?.kind === 'cell' ? S.reload : fade, A = act && RL.VARIANTS[act.variant];
    const glow = p && act && act.t >= A.slam ? (1 - ss(A.dur - 0.4, A.dur, act.t)) * (fade ? 1 - ss(0, RL.FADE, fade.age) : 1) : 0;
    uGunCell.value = glow;
    const cn = N.cell; if (!cn) return;
    const dir = PROF.axes.cellDir;
    cn.n.visible = !p || p.cell === 'well'; cn.n.position.copy(cn.pos);
    if (heldCell) { if (arms?.cellAnchor && heldCell.parent !== arms.cellAnchor) arms.cellAnchor.add(heldCell); heldCell.visible = !!p && p.cell === 'hand' && p.hand.w > 0; }
    // (after an interrupt the effects already in the air finish on their own clock)
    const run = S.reload?.kind === 'cell' ? S.reload : fade && fade.ejected ? { variant: fade.variant, t: fade.t + fade.age } : null;
    if (spentCell) spentCell.visible = false;
    if (airCell) airCell.visible = false;
    vfx?.off();
    if (!p || !gunModel) return;
    if (airCell && p.cell === 'air' && act) { // the fresh cell on its own: from the hand's last pose, up its arc and into the well
      _Hg.compose(vmHolder.position, vmHolder.quaternion, _one).multiply(gunLocal()); _Hg.decompose(_hp, _rq2, _rs);
      _org.copy(cn.pos).applyMatrix4(_Hg); _org.toArray(_well); _dir.fromArray(dir).applyQuaternion(_rq2).normalize().toArray(_wdir);
      RL.cellAt(act.variant, act.t, _well, _wdir, _cpos);
      const l = RL.sample(act.variant, A.toss, _atP).left; _Hb.compose(_baseP, _baseQ, _one).multiply(gunLocal()); _Hb.decompose(_bp, _bq, _bs);
      _cq.setFromEuler(_eu.set(l[3], l[4], l[5], 'YXZ')).multiply(_bq).slerp(_rq2, Math.max(p.settle, p.pull));
      _cq.premultiply(_qa.setFromAxisAngle(_coinAxis, p.coin));
      const age = fade ? fade.age : 0, k = fade ? 1 - ss(0, RL.FADE, age) : 1;
      airCell.position.set(_cpos[0], _cpos[1] - 2 * age * age, _cpos[2]); airCell.quaternion.copy(_cq); airCell.scale.copy(_rs).multiplyScalar(k); airCell.visible = k > 0.01;
    }
    if (!run || !act) return;
    const T = RL.VARIANTS[run.variant], tau = run.t - T.eject, k = fade ? 1 - ss(0, RL.FADE, fade.age) : 1;
    const gl = gunLocal(); // gun model -> holder
    if (tau >= 0 && tau < RL.FLIGHT_TIME) {
      spentFrom(run.variant, T.eject, ads, dir, cn);
      if (spentCell) {
        const fl = RL.spent(tau, _fly);
        _rq.setFromAxisAngle(_rv.set(0.25, 0.2, 0.95).normalize(), fl.angle); _rq.multiply(_sq);
        _rv2.set(0, 0.0075, -0.003); // the cell mesh's centre from its pivot: tumble about that
        _rv3.copy(_so).add(_rv.copy(_rv2).applyQuaternion(_sq)).sub(_rv2.applyQuaternion(_rq));
        spentPos(tau, spentCell.position).add(_rv3).sub(_so); spentCell.quaternion.copy(_rq); spentCell.scale.copy(_ss).multiplyScalar(k); spentCell.visible = tau < SPENT_BURST + 0.02;
        uBurn.value = ss(0.04, SPENT_BURST, tau);
      }
    } else if (tau >= 0) spentFrom(run.variant, T.eject, ads, dir, cn);
    if (!vfx || (S.paused && !(dbgR >= 0))) return; // no effects behind the pause or death screen
    // the mouth of the grip now, and the effects
    vmHolder.updateMatrix(); _gm.copy(vmHolder.matrix).multiply(gl); _gm.decompose(_hp, _rq2, _rs);
    _fx.mouth.copy(cn.pos).applyMatrix4(_gm).addScaledVector(_dir.fromArray(dir).applyQuaternion(_rq2).normalize(), 0.004);
    _fx.variant = run.variant; _fx.V = T; _fx.t = run.t; _fx.k = k; _fx.ads = ads;
    gunMatrix(p, ads, _fx.gun);
    if (airCell.visible) _fx.cell.copy(airCell.position).add(_rv.set(0, 0.0075, -0.003).applyQuaternion(airCell.quaternion)); else _fx.cell.copy(_fx.mouth);
    _fx.px = renderer.getDrawingBufferSize(_sz).y;
    vfx.update(_fx);
  }
  const _so = new THREE.Vector3(), _sq = new THREE.Quaternion(), _ss = new THREE.Vector3(), _sd = new THREE.Vector3(), _sm = new THREE.Matrix4(), _gn = new THREE.Matrix4(), _tm = new THREE.Matrix4();
  /** where the spent cell left the gun: position, rotation, scale */
  function spentFrom(variant, t, ads, dir, cn) {
    gunAt(variant, t, _baseP, _baseQ, ads, _sm); _sm.decompose(_hp, _sq, _ss);
    _sd.fromArray(dir).applyQuaternion(_sq).normalize(); _so.copy(cn.pos).applyMatrix4(_sm).addScaledVector(_sd, 0.02);
  }
  /** the gun node's frame in vm space for the pose p */
  function gunMatrix(p, ads, out) {
    holderWith(p.gun, _baseP, _baseQ, ads, _hp, _hq); out.compose(_hp, _hq, _one).multiply(gunLocal());
    return out.multiply(tumble(p.gun, _gn)).multiply(twirl(p.spin, p.spinShift, _tm));
  }
  const _trailP = RL.neutral(), _fx = { variant: 'full', V: null, t: 0, k: 1, ads: 0, px: 1000, gun: new THREE.Matrix4(), cell: new THREE.Vector3(), mouth: new THREE.Vector3(),
    gunAt: (t, out) => gunMatrix(RL.sample(_fx.variant, t, _trailP), _fx.ads, out),
    spentAt: (tau, out) => { spentPos(tau, out); out.y += 0.0075; return out; } };
  const SPENT_TO = new THREE.Vector3(-0.31, 0.135, -0.77); // the upper left third of the view, well clear of the left hand
  /** the spent cell shot from the grip to where it burns up: fast at first, climbing */
  function spentPos(tau, out) {
    const u = Math.min(1, tau / SPENT_BURST), v = 1 - (1 - u) * (1 - u);
    return out.set(_so.x + (SPENT_TO.x - _so.x) * (u + v) / 2, _so.y + (SPENT_TO.y - _so.y) * v, _so.z + (SPENT_TO.z - _so.z) * u);
  }

  let reloadCold = false;
  /** build the reload's effects at load; its shaders, textures and buffers follow with the first frame that has the sky light */
  function warmReload() {
    if (!N.cell || !gunModel) return;
    const emblems = []; gunModel.traverse((m) => { if (m.isMesh && /^glow_emblem/.test(m.material?.name || '')) emblems.push(m); });
    vfx = createReloadVfx(vm, emblems); vfx.warm(renderer); reloadCold = true;
    if (arms?.cellAnchor && heldCell) arms.cellAnchor.add(heldCell);
    for (let i = 0; i < 2; i++) for (const variant of ['full', 'short']) for (let t = 0; t <= RL.VARIANTS[variant].dur; t += 1 / 60) RL.sample(variant, t, _atP); // (warms the script too)
  }
  /** draw every reload thing once into the viewmodel target, with the lights exactly as a normal frame has them */
  function compileReload() {
    reloadCold = false;
    const shown = [], culled = [], show = (o) => o.traverse((c) => { if (!c.visible) { shown.push(c); c.visible = true; } if (c.frustumCulled) { culled.push(c); c.frustumCulled = false; } });
    for (const o of [vfx.root, spentCell, airCell, heldCell]) if (o) show(o);
    const was = vm.visible, rt = renderer.getRenderTarget(), tm = renderer.toneMapping, ac = renderer.autoClear;
    vm.visible = true; renderer.setRenderTarget(vmRT); renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true;
    vmScene.environment = scene.environment; vfx.fill();
    renderer.render(vmScene, vmCam);
    // the slam's dust uses the world's puff material
    for (let i = 0; i < 9; i++) fx.puff(_du.set(P.x, -500, P.z), 0xcdbf9f, 0.01, 0.05, _dv.set(0, 0, 0), 1, 0.01);
    renderer.compile(scene, camera);
    renderer.autoClear = ac; renderer.setRenderTarget(rt); renderer.toneMapping = tm; vm.visible = was;
    for (const o of shown) o.visible = false; for (const o of culled) o.frustumCulled = true; vfx.off();
  }

  function setupWeapon(root, prof) {
    wRoot = root; PROF = prof; ENERGY = prof.kind === 'cell';
    root.traverse((m) => { if (!m.isMesh) return; m.frustumCulled = false; for (const mt of [].concat(m.material)) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (mt[k]) { mt[k].anisotropy = maxA; mt[k].needsUpdate = true; } });
    root.updateWorldMatrix(true, true); const inv = root.matrixWorld.clone().invert(), bw = new THREE.Box3().setFromObject(root), lb = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? bw.max.x : bw.min.x, i & 2 ? bw.max.y : bw.min.y, i & 4 ? bw.max.z : bw.min.z).applyMatrix4(inv); lb.expandByPoint(v); }
    if (isFinite(lb.max.z)) muzzle.set((lb.min.x + lb.max.x) / 2, lb.min.y * 0.35 + lb.max.y * 0.65, lb.max.z + 0.01);
    const mz = root.getObjectByName(prof.nodes.muzzle || '__none'); if (mz) { root.updateWorldMatrix(true, true); muzzle.copy(root.worldToLocal(mz.getWorldPosition(new THREE.Vector3()))); if (prof.muzzlePoint && root.userData.model) muzzle.copy(root.worldToLocal(root.userData.model.localToWorld(new THREE.Vector3(...prof.muzzlePoint)))); }
    fx.flashGroup.position.copy(muzzle); root.add(fx.flashGroup); if (ENERGY) fx.energyStyle(true);
    N = {}; for (const [k, name] of Object.entries(prof.nodes)) { const n = root.getObjectByName(name); if (n) { N[k] = { n, rest: n.rotation.clone(), pos: n.position.clone() };
      if (k === 'muzzle' || k === 'strips' || k === 'cell') { n.traverse((m) => { if (m.isMesh) { m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone(); for (const mt of [].concat(m.material)) { mt.userData.e0 = mt.emissiveIntensity ?? 1; (N[k].mats ||= []).push(mt); } } }); } } }
    hud.setWeapon?.(prof.kind, prof.mag, prof.label);
  }
  const setNode = (k, a) => { const e = N[k]; if (e) e.n.rotation[PROF.axes[k] || 'x'] = e.rest[PROF.axes[k] || 'x'] + a; };
  const emis = (k, f) => { const e = N[k]; if (e?.mats) for (const m of e.mats) m.emissiveIntensity = m.userData.e0 * f; };

  let quest = null, boss = null;
  // settings: shared by the title screen and the pause menu, stored on every change
  function applySetting(k) {
    if (k === 'sens' || !k) window.__fpsSens = S.sens = settings.sens;
    if (k === 'invertY' || !k) window.__fpsInvertY = settings.invertY;
    if (k === 'fov' || !k) window.__fpsFov = settings.fov;
    if (k === 'vol' || !k) { S.vol = settings.vol; snd.setVolume(S.vol); quest?.au.volume(S.vol); }
    if (k === 'quality') o.setQuality?.(settings.quality);
    if (k === 'fps' || !k) window.__fpsCap = settings.fps;
  }
  const onSettings = (k, v) => { settings[k] = v; applySetting(k); if (!Q.has('fpsdbg')) writeSettings(settings); };
  const hud = createHud({ cfg: CFG, form: createSettingsForm(settings, onSettings),
    onResume: () => { if (S.dead || S.ended) return; lockPointer(); if (S.cap) resume(); },
    onRetry: () => retry(), onBook: () => { resume(); quest?.openBook(); }, onQuit: () => location.reload(), onStay: () => quest?.stay() });
  applySetting();
  setupWeapon(revRoot, CFG.profiles.revolver);
  let arcReady = Promise.resolve();
  if (Q.has('energytest')) { setupWeapon(revRoot, CFG.profiles.arcflare); S.loaded = Array(8).fill(true); } // capture: energy-weapon effects on the revolver mesh (no nodes)
  else if (CFG.active === 'arcflare' && !Q.has('revolver')) arcReady = loadArcflare(); // ?revolver = the old brass one (checks)
  async function loadArcflare() {
    const P0 = Q.get('gun') !== 'v1' ? { ...CFG.profiles.arcflare, glb: '/assets/weapons/arcflare_fp_v2.glb', json: '/assets/weapons/arcflare_fp_v2.json', whitePanel: { lo: 0.45, hi: 0.8, tint: [0.9, 0.85, 0.9] }, spill: true, triggerPull: -0.31 } : CFG.profiles.arcflare; // v2 is the default; ?gun=v1 = the old model
    try {
      const head = await fetch(P0.glb, { method: 'HEAD' }); if (!head.ok || /text\/html/.test(head.headers.get('content-type') || '')) return;   // not delivered yet: stay on the revolver
      let J = null; try { J = await (await fetch(P0.json)).json(); } catch (e) { /* optional */ }
      const [{ GLTFLoader }, { MeshoptDecoder }, { KTX2Loader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'), import('three/addons/loaders/KTX2Loader.js')]);
      const ld = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); const k2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer); ld.setKTX2Loader(k2);
      const g = await ld.loadAsync(P0.glb); const model = g.scene, wrap = new THREE.Group();
      const box = new THREE.Box3().setFromObject(model), sz = box.getSize(new THREE.Vector3()), long = Math.max(sz.x, sz.y, sz.z), sc = P0.length / long;
      model.scale.setScalar(sc); box.setFromObject(model); const c = box.getCenter(new THREE.Vector3());
      model.position.set(-c.x, -(box.min.y + (box.max.y - box.min.y) * 0.4), -c.z); wrap.add(model); if (P0.barrel === '-z') wrap.rotation.y = Math.PI;
      wrap.userData.fit = true; wrap.visible = revRoot.visible; revRoot.visible = false; revRoot.parent.add(wrap); vmWeapons.revolver = wrap;
      // materials: white panels -> warm off-white (~0.86, 0.83, 0.81), emissive pink tamed so it blooms without blowing out
      const WP = P0.whitePanel || CFG.whitePanel;
      model.traverse((m) => { if (!m.isMesh) return; m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
        m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
        for (const mt of [].concat(m.material)) {
          if (mt.name === 'arcflare_body') { mt.envMapIntensity = 1; mt.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{ vec3 lc = max(diffuseColor.rgb, vec3(0.0)); float ll = dot(lc, vec3(0.2126, 0.7152, 0.0722)); float sat = max(max(lc.r, lc.g), lc.b) - min(min(lc.r, lc.g), lc.b);
  float w = smoothstep(${WP.lo.toFixed(2)}, ${WP.hi.toFixed(2)}, ll) * (1.0 - smoothstep(0.06, 0.22, sat)); diffuseColor.rgb *= mix(vec3(1.0), vec3(${WP.tint.map((x) => x.toFixed(3)).join(',')}), w); }`); }; mt.customProgramCacheKey = () => 'arcflare-body'; }
          else if (mt.color && (!mt.emissiveIntensity || mt.emissiveIntensity <= 0.01) && (!mt.emissive || mt.emissive.r + mt.emissive.g + mt.emissive.b < 0.01)) {
            const c0 = mt.color, ll = 0.2126 * c0.r + 0.7152 * c0.g + 0.0722 * c0.b, sat = Math.max(c0.r, c0.g, c0.b) - Math.min(c0.r, c0.g, c0.b);
            if (ll > 0.6 && sat < 0.2) mt.color.setRGB(c0.r * WP.tint[0], c0.g * WP.tint[1], c0.b * WP.tint[2]);
          }
          if (mt.emissive && mt.emissiveIntensity > 1) mt.emissiveIntensity *= CFG.emissiveScale; } });
      const pose = { ...P0.pose }; const qv = (k) => { const v = Q.get(k); return v ? v.split(',').map(Number) : null; };
      if (qv('vmhip')) pose.hip = qv('vmhip'); if (qv('vmrot')) pose.hipRot = qv('vmrot'); if (qv('vmads')) pose.ads = qv('vmads');
      VM_POSE.revolver = pose;
      if (J?.muzzle_point) P0.muzzlePoint = J.muzzle_point; if (J?.nodes?.cell?.eject_dir) P0.axes.cellDir = J.nodes.cell.eject_dir;
      model.updateMatrixWorld(true); wrap.userData.model = model;
      setupWeapon(wrap, P0); setupReload(model); S.loaded = Array(P0.mag).fill(true); S.reload = null;
      if (P0.spill && N.strips?.mats) model.traverse((m) => { if (m.isMesh && m.material.name === 'arcflare_body') { m.material.userData.e0 = m.material.emissiveIntensity; N.strips.mats.push(m.material); } }); // the baked glow spill dims with the strips
      hud.setAmmo(ammo(), 0); console.info('[fps] Arcflare GLB active, nodes:', Object.keys(N).join(','));
      if (Q.get('char') !== '1') { try { arms = await createArms({ loader: ld, model, camera, maxAniso: maxA }); if (!qv('vmhip')) pose.hip = ARMS_HIP; if (!qv('vmrot')) pose.hipRot = ARMS_HIP_ROT; } catch (e) { console.warn('[fps] arms unavailable', e?.message || e); } }
      warmReload(); snd.warm(); // the Surveyor's gloves (src/fps/arms.js); ?char=1 = gun alone
    } catch (e) { console.warn('[fps] arcflare load failed, staying on revolver', e); }
  }
  const pause = (p) => { S.paused = p; window.__fpsPaused = p; if (p) { snd.reloadStop(); vfx?.off(); } };
  const start = () => { if (quest?.reading || S.title) return; S.started = true; resume(); };
  const lockPointer = () => { if (!S.cap && document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {}); };
  const resume = () => { S.paused = false; window.__fpsPaused = false; hud.overlay(null); quest?.au.volume(S.vol); };
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) { snd.unlock(); start(); }
    else if (S.started && !S.title && !S.dead && !S.ended && !quest?.reading) { pause(true); hud.overlay('pause'); }
  });
  const autostart = Q.has('shot') || Q.has('autostart') || Q.has('fpscap') || Q.has('fpsdbg') || Q.has('perf') || Q.has('boss');
  if (autostart) { S.started = true; resume(); } else pause(true);

  // --- optional small enemies (src/fps/enemies, built by another helper): loaded via import.meta.glob so a missing folder never breaks the build
  let EN = null; const _rc = new THREE.Raycaster(); const _rayObjs = []; const playerProxy = { pos: new THREE.Vector3(), alive: true };
  const enGlob = import.meta.glob('./enemies/index.js');
  let enReady = Promise.resolve();
  const enemySfx = { play: (name) => {
    if (name === 'moth_die' || name === 'strawling_hit' || name === 'strawling_die') snd.hit('flesh');
    else if (name === 'mask_crack') snd.hit('stone');
    else if (name === 'mask_shatter' || name === 'mask_headshot') snd.crack();
    else if (name === 'strawling_attack' || name === 'mask_attack') snd.hurt();
  } };
  if (enGlob['./enemies/index.js']) enReady = enGlob['./enemies/index.js']().then((m) => { EN = m.createEnemies({ scene, camera, groundHeight: heightAt, getSunweight: () => quest?.enemySun(state.sun.weight ?? 0) ?? state.sun.weight ?? 0,
    getPlayer: () => { playerProxy.pos.set(P.x, P.y, P.z); playerProxy.alive = !S.dead && (!S.cap || S.capEnemies); return playerProxy; },
    damagePlayer: (amount, src) => { if (S.dead || S.paused || quest?.safe || (quest?.active && quest.state.shade) || (S.cap && !S.capEnemies)) return; amount = Math.max(1, Math.round(amount * CFG.enemyDamage * (quest?.enemyDamage ?? 1))); state.player.hp = Math.max(0, state.player.hp - amount); bus.emit('player:hurt', { amount, source: 'enemy', hp: state.player.hp, from: src && src.isVector3 ? src : null }); },
    sfx: enemySfx }); window.__fpsEnemies = EN; }).catch((e) => console.info('[fps] enemies unavailable', e?.message));
  // --- hitscan
  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
  function groundHit(origin, dir, range) {
    let t = 0, prev = 0; for (; t < range; t += 0.75) { const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t; if (y < heightAt(x, z)) { let a = prev, b = t; for (let i = 0; i < 8; i++) { const m = (a + b) / 2; (origin.y + dir.y * m < heightAt(origin.x + dir.x * m, origin.z + dir.z * m)) ? (b = m) : (a = m); } return b; } prev = t; }
    return Infinity;
  }
  const saints = () => (getLive()?.cast || []).filter((m) => m.kind === 'hollow_saint' && !m.removing && !m.dead);
  function hitscan() {
    const live = getLive(); const cp = Math.cos(C.pitch), spread = (CFG.spreadHip + (CFG.spreadAds - CFG.spreadHip) * C.aimT) * (S.perk?.aim ?? 1);
    _o.copy(camera.position); _d.set(-Math.sin(C.yaw) * cp, Math.sin(C.pitch), -Math.cos(C.yaw) * cp);
    if (!C.first) _o.addScaledVector(_d, C.boom); // third person: the ray starts past the Surveyor, not behind him
    if (spread) { const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * spread; _d.x += Math.cos(a) * r; _d.y += Math.sin(a) * r; _d.z += Math.cos(a + 1) * r * 0.5; _d.normalize(); }
    const wall = quest?.cover?.raycast(_o, _d, CFG.range) || null, wd = wall ? wall.t : Infinity; // props stop bullets
    const gd = groundHit(_o, _d, CFG.range); let r = live?.mod.raycast(_o, _d, CFG.range); if (r && r.distance > wd) r = null;
    const bh = boss?.raycast(_o, _d, Math.min(gd, wd, r ? r.distance : Infinity, CFG.range));
    if (bh) return { kind: 'boss', weak: bh.head, head: bh.head, p: bh.p.clone(), n: bh.n.clone() };
    if (EN) { const ts = EN.targets(); if (ts.length) { _rc.set(_o, _d); _rc.far = Math.min(gd, wd, r ? r.distance : Infinity, CFG.range); _rayObjs.length = 0; for (let i = 0; i < ts.length; i++) _rayObjs.push(ts[i].object); const hits = _rc.intersectObjects(_rayObjs, true);
      if (hits.length) { const hi = hits[0]; let tg = ts.find((t) => { for (let q = hi.object; q; q = q.parent) if (q === t.object) return true; return false; });
        if (tg) { const isHead = tg.head === true || (tg.head && tg.head.isObject3D && (() => { for (let q = hi.object; q; q = q.parent) if (q === tg.head) return true; return false; })()); return { kind: 'enemy', tg, hit: hi, weak: !!isHead, p: hi.point.clone(), n: _n.copy(_d).negate().clone() }; } } } }
    if (wall && wd < gd && !(r && r.distance < gd)) return { kind: 'cover', mat: wall.mat, name: wall.name, p: wall.point, n: wall.normal };
    if (r && r.distance < gd) { _p.copy(_o).addScaledVector(_d, r.distance); _n.copy(_d).negate(); return { kind: 'monster', m: r.monster, weak: !!r.weak, p: _p.clone(), n: _n.clone() }; }
    if (gd < CFG.range) { _p.copy(_o).addScaledVector(_d, gd); return { kind: 'ground', p: _p.clone(), n: new THREE.Vector3(0, 1, 0) }; }
    return null;
  }
  const IMPACT = { stone: [0xcfc9ba, 0xb9b3a4, 'stone'], bone: [0xe6dfcc, 0xe2d9c2, 'stone'], wood: [0xbfae90, 0x8a6a44, 'flesh'], cloth: [0xb9a882, 0x9c8b66, 'flesh'], metal: [0xd8d4c8, 0xffd27a, 'stone'] };
  const hitStop = (ms) => { if (S.cap) return; S.hitStop = performance.now() + ms; window.__fpsPaused = true; };
  function applyHit(h) {
    S.lastHit = h ? { kind: h.kind, name: h.name || h.m?.kind || h.tg?.enemy?.kind || '', dist: h.p.distanceTo(camera.position) } : null;
    if (!h) return;
    if (ENERGY) { if (h.kind === 'ground') { fx.spark(h.p, h.n, 6, 0.045); fx.scorch(h.p); } else fx.spark(h.p, h.n, 10); }
    if (h.kind === 'boss') { boss.hit(h); return; }
    if (h.kind === 'enemy') { const res = EN.hit(h.tg, h.weak ? 50 : 25, h.p, _d.clone()); if (res?.killed) quest?.onSmallKill(h.p); fx.spark(h.p, h.n, 8); hud.hitMarker(h.weak || !!res?.killed); snd.marker(h.weak); return; }
    if (h.kind === 'cover') { const [dust, chip, snap] = IMPACT[h.mat] || IMPACT.stone; fx.puff(h.p.clone().addScaledVector(h.n, 0.08), dust, 0.22, 0.9, h.n.clone().multiplyScalar(0.7), 3, 0.5); fx.chipBurst(h.p, h.n, 11, chip, 2.8, 0.9); snd.hit(snap); return; }
    if (h.kind === 'ground') { fx.puff(h.p, 0xc2a878, 0.35, 1.1, new THREE.Vector3(0, 0.5, 0), 3.2, 0.5); fx.chipBurst(h.p, h.n, 9, 0x8a6e45, 2.2, 0.8); return; }
    const m = h.m;
    if (m.kind === 'hollow_saint') {
      m.onHit({ damage: 0.001, weapon: 'revolver', weak: h.weak }); m.fpsPts = (m.fpsPts || 0) + (h.weak ? CFG.damageHeadMul : 1);
      fx.chipBurst(h.p, h.n, h.weak ? 26 : 16, 0xb9b3a4, 3.6, 1); fx.puff(h.p, 0xcfc9ba, 0.3, 0.9, new THREE.Vector3(0, 0.3, 0).addScaledVector(h.n, 0.6), 3, 0.45); fx.impactFlash(h.p.clone().addScaledVector(h.n, 0.15), ENERGY ? 0xff6ac0 : 0xdfe8ff);
      hud.hitMarker(h.weak); snd.hit('stone'); snd.marker(h.weak); if (h.weak) { fx.spark(h.p, h.n, 14, 0.11); snd.ring(); } hitStop(h.weak ? 70 : 35);
      if (m.fpsPts >= CFG.shatterPoints) { const n = fx.shatter(m.group, h.p); m.onHit({ damage: 1e9, weapon: 'revolver' }); if (m.group) m.group.visible = false; S.kills++; snd.crack(); hitStop(h.weak ? 130 : 90); S.kickV += h.weak ? 1.6 : 1.0; hud.killMarker(h.weak); quest?.onShatter(h.p, h.weak); fx.puff(h.p, 0xcfc9ba, 1.6, 1.8, new THREE.Vector3(0, 0.6, 0), 3.5, 0.55); return n; }
    } else if (m.kind === 'noonwife') {
      m.fpsStagger = CFG.noonwifeStagger; m.fpsT = 0; m.attackCd = Math.max(m.attackCd || 0, CFG.noonwifeStagger + 0.5);
      if (m.state === 'attack') { m.attackPhase = null; m.setState?.('recover'); }
      fx.puff(h.p, 0xf2e6b8, 0.5, 0.7, new THREE.Vector3(0, 0.3, 0), 3, 0.5); fx.impactFlash(h.p, 0xffe9a0); hud.hitMarker(false); snd.hit('flesh'); snd.marker(false);
    }
  }
  // muzzle in WORLD space, corrected for the viewmodel's own FOV: where the muzzle appears on screen (vmCam) is re-projected through the world camera
  const _mn = new THREE.Vector3(), _mf = new THREE.Vector3(), _mr = new THREE.Vector3();
  function muzzleWorld(out) {
    vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion); vmCam.position.copy(camera.position); vmCam.quaternion.copy(camera.quaternion); vmCam.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    wRoot.updateWorldMatrix(true, true); wRoot.localToWorld(out.copy(muzzle));
    camera.getWorldDirection(_mf); const depth = _mn.copy(out).sub(camera.position).dot(_mf); _mn.copy(out).project(vmCam);
    _mr.set(_mn.x, _mn.y, 0.5).unproject(camera).sub(camera.position).normalize(); return out.copy(camera.position).addScaledVector(_mr, depth / Math.max(0.2, _mr.dot(_mf)));
  }
  const _mw = new THREE.Vector3();
  function fire() {
    if (!S.started || S.paused || S.dead || S.ended || S.cd > 0) return false;
    if (S.reload) {
      if (ammo() < 1) return false;
      if (S.reload.kind === 'cell' && S.reload.ejected && S.reload.t < S.reload.end * RL.FIRE_FROM) return false; // hands are busy
      cancelReload();
    }
    if (ammo() < 1) { S.cd = 0.3; ENERGY ? snd.fizzle() : snd.dry(); return false; }
    let s = S.cur; for (let i = 0; i < PROF.mag && !S.loaded[s]; i++) s = (s + 1) % PROF.mag; S.loaded[s] = false; S.cur = (s + 1) % PROF.mag; if (!ENERGY) { S.cylDeg -= 60; S.cylTarget += Math.PI / 3; } S.pulse = 1;
    S.cd = CFG.fireInterval; S.since = 0; S.shots++; S.cocked = false; vmS.recoil = 1; ENERGY ? snd.zap() : snd.shot(); S.charmKick = 1;
    const ads = C.aimT; S.kickV += (1.8 - 0.6 * ads) * (0.4 + 0.6 * (S.perk?.aim ?? 1)); S.kickY += rnd(-0.004, 0.004);
    fx.muzzleFlash(); S.smokeT = C.first ? 0.9 : 0; muzzleWorld(_mw); if (!C.first) _mw.set(P.x + Math.cos(C.yaw) * 0.25 - Math.sin(C.yaw) * 0.5, P.y + 1.3, P.z - Math.sin(C.yaw) * 0.25 - Math.cos(C.yaw) * 0.5); fx.setFlashLightPos(_mw);
    for (let i = 0; i < (ENERGY ? 1 : 3); i++) fx.puff(_mw, ENERGY ? 0xffc8e8 : 0xd9d6d0, 0.08 + i * 0.03, 1.6 + i * 0.3, new THREE.Vector3(rnd(-0.1, 0.1), 0.25, rnd(-0.1, 0.1)).add(_d.set(-Math.sin(C.yaw), 0, -Math.cos(C.yaw)).multiplyScalar(0.5)), 5, 0.35);
    const hs = hitscan(); if (ENERGY) { _d.set(-Math.sin(C.yaw) * Math.cos(C.pitch), Math.sin(C.pitch), -Math.cos(C.yaw) * Math.cos(C.pitch)); fx.bolt(_mw, hs ? hs.p : _mw.clone().addScaledVector(_d, 90)); }
    applyHit(hs); hud.setAmmo(ammo(), S.cylDeg); hud.fire?.();
    if (ammo() < 1 && CFG.autoReload) S.autoReload = 0.3; // empty -> reload on its own after the last shot reads
    return true;
  }
  function reload() {
    if (S.reload || S.dead || S.paused || !S.started || ammo() >= PROF.mag) return false;
    if (ENERGY) {
      const variant = ammo() > 0 ? 'short' : 'full';
      if (S.tonic > 0 && !S.tonicSilent && CFG.tonicCooldown - S.tonic < 1.55) { S.autoReload = 1.56 - (CFG.tonicCooldown - S.tonic); return false; } // drink first
      fade = null; snd.reloadStart(); S.reload = { t: 0, kind: 'cell', variant, end: RL.VARIANTS[variant].dur, tClose: 9, n: 0, missing: 0 }; return true;
    }
    const missing = PROF.mag - ammo(); S.reload = { t: 0, n: 0, missing, gate: 0, step: 0, ejected: false, tClose: 0.8 + missing * 0.22, end: 0.8 + missing * 0.22 + 0.5 }; S.reload.end = Math.max(S.reload.end, PROF.reload * missing / PROF.mag + 0.9); return true;
  }
  function cancelReload() { if (S.reload?.kind === 'cell') { snd.reloadStop(); fade = { variant: S.reload.variant, t: S.reload.t, age: 0, ejected: !!S.reload.ejected }; S.reload = null; return; } if (S.reload) { S.reload.t = Math.max(S.reload.t, S.reload.end - 0.25); S.reload.cancel = true; S.reload.closed = true; S.reload.t = S.reload.end - 0.25; } }
  const reloadEnv = () => { const r = S.reload; if (!r) return 0; return ss(0, 0.4, r.t) * (1 - ss(r.end - 0.3, r.end, r.t)); };
  const _du = new THREE.Vector3(), _dv = new THREE.Vector3();
  /** the slam shakes a little dust off the ground in front */
  function slamDust() {
    if (!C.first) return;
    for (let i = 0; i < 9; i++) {
      const a = (i - 4) * 0.13, d = 2.9 + rnd(-0.3, 0.3), x = P.x - Math.sin(C.yaw + a) * d, z = P.z - Math.cos(C.yaw + a) * d;
      fx.puff(_du.set(x, heightAt(x, z) + 0.05, z), 0xcdbf9f, 0.16, rnd(0.5, 0.8), _dv.set(-Math.sin(C.yaw + a * 2.4) * 1.1, rnd(0.25, 0.6), -Math.cos(C.yaw + a * 2.4) * 1.1), 3.4, 0.42);
    }
  }
  function stepReload(dt) {
    if (fade && (fade.age += dt) >= RL.FADE) fade = null;
    const r = S.reload; if (!r) return; const t0 = r.t; r.t += dt * (S.perk?.reload ?? 1) * (r.kind === 'cell' ? RL.paceAt(r.variant, r.t) : 1);
    if (r.kind === 'cell') {
      if (dbgR >= 0) r.t = Math.min(dbgR, r.end);
      for (const e of RL.eventsIn(r.variant, t0, r.t)) {
        snd.reload(e, RL.stretch(r.variant, r.t) / (S.perk?.reload ?? 1));
        if (e === 'eject') { r.ejected = true; S.loaded.fill(false); hud.setAmmo(0, 0); }
        else if (e === 'slam') { r.opened = true; S.loaded.fill(true); hud.setAmmo(ammo(), 0); slamDust(); }
      }
      if (r.t >= r.end && !(dbgR >= 0)) S.reload = null;
      return;
    }
    if (r.t > 0.4 && !r.opened) { r.opened = true; snd.gate(true); }
    if (r.t > 0.55 && !r.ejected) { r.ejected = true; snd.eject(); }
    while (r.n < r.missing && r.t > 0.8 + r.n * 0.22) { let s = S.cur; for (let i = 0; i < PROF.mag && S.loaded[s]; i++) s = (s + 1) % PROF.mag; S.loaded[s] = true; S.cur = (s + 1) % PROF.mag; S.cylDeg -= 60; S.cylTarget += Math.PI / 3; r.n++; snd.load(r.n); hud.setAmmo(ammo(), S.cylDeg); }
    if (r.t > r.tClose && !r.closed) { r.closed = true; snd.gate(false); }
    if (r.t >= r.end) S.reload = null;
  }
  const gateOpen = () => { const r = S.reload; return r ? ss(0.35, 0.5, r.t) * (r.cancel ? 0 : 1 - ss(r.tClose, r.tClose + 0.15, r.t)) : 0; };

  // --- damage, death, the end
  bus.on('player:hurt', (e) => {
    if (S.dead) return; S.noHurt = 0;
    let src = e?.from; if (!src) { let bd = 1e9; for (const m of (getLive()?.cast || [])) { if (m.removing || !m.pos || (m.kind !== 'hollow_saint' && m.kind !== 'noonwife')) continue; const d = Math.hypot(m.pos.x - P.x, m.pos.z - P.z); if (d < bd && d < 9) { bd = d; src = m.pos; } } }
    let ang = null; if (src) { const dx = src.x - P.x, dz = src.z - P.z; ang = Math.atan2(dx * Math.cos(C.yaw) - dz * Math.sin(C.yaw), -dx * Math.sin(C.yaw) - dz * Math.cos(C.yaw)); }
    hud.hurt(clamp((e?.amount || 25) / 65, 0.25, 1), ang); if (!o.audio?.unlocked) (e?.source === 'noonwife' ? snd.hurt : snd.grab)(); // (src/audio plays its own hurt once unlocked)
    if (state.player.hp <= 0) die();
  });
  function die() { S.dead = true; pause(true); hud.clear?.(); hud.overlay('dead'); document.exitPointerLock?.(); }
  function endGame(html) { S.ended = true; pause(true); hud.clear?.(); if (html) hud.setEnd(html); hud.overlay('end'); snd.chime(); document.exitPointerLock?.(); }
  const uncard = () => { S.ended = false; hud.overlay(null); };
  const toLive = (kind, dx, dz, opts) => { const L = getLive(); if (!L) return null; return L.spawn(kind, P.x + dx, P.z + dz, opts, false); };
  function director(dt) {
    const L = getLive(); if (!L) return;
    if (!L.gameMode) { L.gameMode = true; for (const m of [L.saint, L.saint2, L.king, L.noonwife]) if (m) L.mod.despawn(m, 'game'); }
    // stagger (noonwife): no attacks while she reels (the reeling itself is her own clip: noonwife.js / wifeRig.js)
    for (const m of L.cast) { if (m.kind !== 'noonwife' || !(m.fpsStagger > 0) || m.removing) continue;
      m.fpsStagger -= dt; m.fpsT += dt; m.attackCd = Math.max(m.attackCd || 0, 0.6); }
  }

  let tN = 0, wasGrounded = true, minAirVy = 0, landY = 0, landV = 0; const tNow = () => tN;
  function update(dt) {
    const L = getLive();
    if (S.hitStop && performance.now() > S.hitStop) { S.hitStop = 0; if (!S.paused) window.__fpsPaused = false; }
    if (!S.paused && S.started && !S.dead && !S.ended) {
      if (L) director(dt);
      quest?.update(dt);
      boss?.update(dt);
      S.cd = Math.max(0, S.cd - dt); S.tonic = Math.max(0, (S.tonic || 0) - dt); if (S.autoReload > 0 && (S.autoReload -= dt) <= 0) { S.autoReload = 0; reload(); } S.since += dt; S.noHurt += dt; stepReload(dt);
      const fc = L?.mod.fc; const shade = fc ? (fc.pShade || fc.pExposure < 0.2) : false; shadeF.v += ((shade ? 1 : 0) - shadeF.v) * (1 - Math.exp(-3 * dt));
      if (shade && S.noHurt > CFG.regenDelay && state.player.hp < CFG.hp) state.player.hp = Math.min(CFG.hp, state.player.hp + CFG.regenShade * dt);
      if (state.player.hp <= 0) die();
      // re-cock click after the hammer falls
      if (!S.cocked && S.since > 0.16) { S.cocked = true; if (!ENERGY) snd.cock(); else snd.whine(true, 0.25); }
      // spring camera kick + landing dip
      for (let i = Math.ceil(dt / 0.016); i > 0; i--) { const h = dt / Math.ceil(dt / 0.016); S.kickV += (-180 * S.kickP - 26.8 * S.kickV) * h; S.kickP += S.kickV * h; } S.kickY *= Math.exp(-8 * dt); // substepped: one 0.1 s hitch would blow the spring up
      if (dt > 0) {
        if (!P.grounded) minAirVy = Math.min(minAirVy, P.vy || 0);
        else if (!wasGrounded) { landV -= 0.24 * clamp(-minAirVy / 8.5, 0.3, 1); minAirVy = 0; }
        wasGrounded = !!P.grounded;
        for (let i = Math.ceil(dt / 0.016); i > 0; i--) { const h = dt / Math.ceil(dt / 0.016); landV += (-165 * landY - 19 * landV) * h; landY = clamp(landY + landV * h, -0.045, 0.025); }
      }
      S.cylRot += (S.cylTarget - S.cylRot) * (1 - Math.exp(-22 * dt));
      if (S.smokeT > 0) { S.smokeT -= dt; if (((S.smokeT * 12) | 0) !== (((S.smokeT + dt) * 12) | 0)) { muzzleWorld(_mw); fx.puff(_mw, 0xcfcdc8, 0.07, 1.4, new THREE.Vector3(rnd(-0.05, 0.05), 0.35, rnd(-0.05, 0.05)), 4.5, 0.22); } }
    }
    fx.update(dt); tN += dt; if (EN && !S.paused && !boss?.engaged) EN.update(dt);
    if (S.title) { vm.visible = false; C.yaw = titleYaw + 0.07 * Math.sin(tN * 0.09); } // the slow look across the dawn steppe
    // --- apply to the camera + viewmodel (after demo.stepCamera)
    camera.rotation.x += S.kickP; camera.rotation.y += S.kickY;
    // the reload's knocks: the view only, never C.yaw / C.pitch (where the player aims)
    { const r = S.reload; if (r && r.kind === 'cell') { punch(RL.VARIANTS[r.variant], r.t, _punch); camera.rotation.x += _punch[0]; camera.rotation.z += _punch[1]; if (_punch[2] !== 1) { camera.fov *= _punch[2]; camera.updateProjectionMatrix(); } } }
    const ads = C.aimT, re = ENERGY ? 0 : reloadEnv(), f = S.since; // (re: the revolver's own reload tilt)
    if (vm.visible) {
      const idleW = (1 - clamp((P.speed || 0) / 1.5)) * (1 - 0.75 * ads);
      const spdN = P.grounded ? clamp((P.speed || 0) / 6.0) * (1 - 0.45 * (P.crouch || 0)) : 0;
      const moveAmp = spdN * (P.sprint ? 1.45 : 1.0) * (1 - 0.75 * ads), sprAmp = P.sprint ? spdN * (1 - 0.75 * ads) : 0;
      const ph = P.phase || 0, dipS = 1 - 0.65 * ads;
      vmHolder.position.y += -0.06 * re * (1 - 0.5 * ads) + Math.sin(tN * 1.6) * 0.0016 * idleW - Math.abs(Math.sin(ph)) * 0.004 * sprAmp + landY * dipS;
      vmHolder.position.x += -0.03 * re + Math.sin(tN * 0.8) * 0.0011 * idleW;
      vmHolder.position.z += 0.02 * re + Math.cos(2 * ph) * 0.0035 * moveAmp;
      vmHolder.rotation.z += -0.75 * re * (1 - 0.4 * ads) + Math.sin(tN * 0.8) * 0.004 * idleW + Math.cos(ph) * 0.012 * sprAmp + landY * 0.5 * dipS;
      vmHolder.rotation.x += 0.28 * re - S.kickP * 0.9 + Math.cos(tN * 1.6) * 0.0048 * idleW + Math.sin(2 * ph) * 0.009 * moveAmp + landY * 1.4 * dipS;
      vmHolder.rotation.y += 0.22 * re;
      if (f < 0.35) vmHolder.rotation.x -= 0.03 * Math.sin(clamp((f - 0.12) / 0.2) * Math.PI);
      if (ENERGY) {
        setNode('trigger', PROF.triggerPull * (f < 0.04 ? f / 0.04 : 1 - ss(0.08, 0.3, f)));
        S.pulse = Math.max(0, (S.pulse || 0) - dt * 9);
        const rl = reloadPose(), power = rl ? rl.power : 1, flash = rl ? rl.flash : 0, amt = rl && rl.fill < 1 ? 1 : 0.45 + 0.55 * ammo() / PROF.mag;
        emis('muzzle', (0.55 + 2.2 * S.pulse) * (0.1 + 0.9 * power) * (rl && rl.fill < 0.88 ? 0.1 : 1) + (rl && rl.fill > 0.88 && rl.fill < 1 ? 3 : 0) + 2.5 * flash); if (N.muzzle) N.muzzle.n.rotation.z = N.muzzle.rest.z + tNow() * 2.2 + S.shots * 0.9;
        emis('strips', (0.85 + 0.1 * Math.sin(tNow() * 3)) * power * amt + 0.9 * S.pulse * power + 3.2 * flash);
        vmHolder.position.x += PROF.offset[0] + PROF.adsOffset[0] * ads;
        vmHolder.position.y += PROF.offset[1] + PROF.adsOffset[1] * ads;
        vmHolder.position.z += PROF.offset[2] + PROF.adsOffset[2] * ads;
        // charm: real 2-axis pendulum hanging from the ring, driven by gun acceleration (recoil, sway, strafe, mouse-look, reload motion)
        const ch = N.charm; if (ch && !CFG.showCharm) ch.n.visible = false; if (ch && CFG.showCharm) { const hp = vmHolder.position, h1 = charm.p1, h2 = charm.p2;
          if (dt > 0 && charm.n > 1) {
            const axVm = (hp.x - 2 * h1.x + h2.x) / (dt * dt), azVm = (hp.z - 2 * h1.z + h2.z) / (dt * dt), ayVm = (hp.y - 2 * h1.y + h2.y) / (dt * dt);
            const rX = Math.cos(C.yaw), rZ = -Math.sin(C.yaw), fX = -Math.sin(C.yaw), fZ = -Math.cos(C.yaw);
            const strafeV = (P.vx || 0) * rX + (P.vz || 0) * rZ, fwdV = (P.vx || 0) * fX + (P.vz || 0) * fZ;
            const strafeAx = (strafeV - charm.pStrafeV) / dt, fwdAz = -(fwdV - charm.pFwdV) / dt;
            charm.pStrafeV = strafeV; charm.pFwdV = fwdV;
            const dyaw = (((C.yaw - charm.pyaw + Math.PI) % 6.2831853 + 6.2831853) % 6.2831853 - Math.PI) / dt;
            const dpitch = (C.pitch - charm.ppitch) / dt;
            const lookAx = ((dyaw - charm.pDyaw) / dt) * 0.22 + dyaw * 0.6;
            const lookAz = ((dpitch - charm.pDpitch) / dt) * 0.15 + dpitch * 0.35;
            charm.pyaw = C.yaw; charm.ppitch = C.pitch; charm.pDyaw = dyaw; charm.pDpitch = dpitch;
            if (S.charmKick) { charm.vx += 4.2 * S.charmKick; charm.vz += (Math.random() - 0.5) * 2.2 * S.charmKick; S.charmKick = 0; }
            const ax = clamp(axVm + strafeAx * 0.55 + lookAx, -45, 45), az = clamp(azVm + fwdAz * 0.45 + lookAz, -45, 45), ay = clamp(ayVm, -45, 45);
            const W2 = 170, G = 9.8, steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
            for (let i = 0; i < steps; i++) { charm.vz += (-W2 * (charm.az + ax / G) - 5.5 * charm.vz) * h; charm.az = clamp(charm.az + charm.vz * h, -1.1, 1.1); charm.vx += (-W2 * (charm.ax - az / G) - 5.5 * charm.vx - ay * 1.2 * charm.ax) * h; charm.ax = clamp(charm.ax + charm.vx * h, -1.1, 1.1); }
          }
          charm.n++; h2.copy(h1); h1.copy(hp); ch.n.rotation.x = ch.rest.x + charm.ax; ch.n.rotation.z = ch.rest.z + charm.az; ch.n.rotation.y = ch.rest.y + charm.az * 0.25; }
      } else {
        const hd = 0.9, hamm = f < 0.05 ? -hd * (1 - f / 0.05) : f < 0.15 ? 0 : f < 0.32 ? -hd * ss(0.15, 0.32, f) : -hd; setNode('hammer', S.reload && gateOpen() > 0.5 ? -hd : hamm);
        setNode('trigger', PROF.triggerPull * (f < 0.04 ? f / 0.04 : 1 - ss(0.08, 0.25, f))); setNode('cylinder', S.cylRot); setNode('gate', PROF.gateOpen * gateOpen());
      }
      const rl = ENERGY ? reloadPose() : null;
      let adsNow = ads;
      if (rl && ads > 0 && VM_POSE.revolver?.ads) { const P1 = VM_POSE.revolver, a = ads * rl.unaim; adsNow = ads - a;
        vmHolder.position.x += (P1.hip[0] - P1.ads[0]) * a; vmHolder.position.y += (P1.hip[1] - P1.ads[1]) * a; vmHolder.position.z += (P1.hip[2] - P1.ads[2]) * a;
        vmHolder.rotation.x += P1.hipRot[0] * a; vmHolder.rotation.y += P1.hipRot[1] * a; vmHolder.rotation.z += P1.hipRot[2] * a; }
      if (ENERGY) applyReload(rl, adsNow);
      armsIn.rl = gunModel ? rl : null;
      arms?.update(dt, { reload: armsIn, cellDir: PROF.axes.cellDir, S, P, C, ads: adsNow, cooldown: CFG.tonicCooldown, cell: N.cell, trigger: N.trigger ? (N.trigger.n.rotation.x - N.trigger.rest.x) / PROF.triggerPull : 0 });
      muzzleWorld(_mw); fx.setFlashLightPos(_mw);
    }
    hud.setHp(state.player.hp); hud.setTonic(S.tonic, CFG.tonicCooldown, state.player.hp, quest?.tonics);
    hud.setSun(state.sun.weight ?? 0, fmtClock(state.time.hour), !!(L?.noonwife && !L.noonwife.removing));
    hud.showAim(ads > 0.5); hud.setAmmo(ammo(), S.cylDeg); hud.tick(dt);
  }

  // --- capture scenarios: ?fpsdbg=<state> (or ?fpscap=<name>), simulated with fixed steps then frozen (see docs/INTEGRATION.md)
  function capture(name, step) {
    S.cap = true; S.started = true; pause(true);
    Promise.all([enReady, arcReady]).then(() => EN?.ready).then(() => capture0(name, step));
  }
  const ENEMY_CAPS = new Set(['moths', 'dive', 'mothdbg', 'straw', 'mask', 'maskshat']);
  function capture0(name, step) {
    const alias = { endcard: 'end', saintshatter: 'saintshatter', maskshatter: 'maskshat' };
    name = alias[name] || name;
    if (name === 'bossrun') return; // the scripted jester fight drives the game itself (enemies/jesterBoss-sim.js)
    if (quest && (name === 'questrun' || name.startsWith('q_'))) { S.cap = false; quest.capture(name, step); return; }
    S.cap = true; S.capEnemies = ENEMY_CAPS.has(name); S.started = true; resume(); const L = getLive(); if (L) L.gameMode = true; state.player.hp = 1e6;
    if (L) for (const m of [L.saint, L.saint2, L.king, L.noonwife]) if (m) L.mod.despawn(m, 'cap');
    const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) step(1 / 60); };
    const stepCamera0 = () => step(1 / 60);
    const place = (kind, d, side = 0, opts = {}) => { const m = toLive(kind, -Math.sin(C.yaw) * d + Math.cos(C.yaw) * side, -Math.cos(C.yaw) * d - Math.sin(C.yaw) * side, { state: 'approach', persistent: true, ...opts }); return m; };
    const aimAt = (m, y) => { const dx = m.pos.x - P.x, dz = m.pos.z - P.z, hy = P.y + 1.62; C.yaw = Math.atan2(-dx, -dz); C.pitch = Math.atan2(m.pos.y + y - hy, Math.hypot(dx, dz)); };
    if (name === 'rlcheck') { // the reload against every interrupt (reload-check.js)
      rlCheck({ fxState: () => ({ fx: !!vfx?.root.visible, sound: snd.reloadLive() }), S, C, P, step, fire, reload, tonic, reset, resume, pause, die, setAim: o.setAim, state, vm, vmCam, camera, root: wRoot, cfg: CFG, mag: PROF.mag, energy: ENERGY });
    } else if (name === 'hip' || name === 'hud' || name === 'flash' || name === 'ads' || name === 'reload') {
      place('hollow_saint', 13, 3); place('hollow_saint', 22, -6); run(1.2);
      if (name === 'ads') { o.setAim(true); run(0.8); }
      if (name === 'flash') { run(0.3); fire(); run(0.022); }
      if (name === 'reload') { for (let i = 0; i < 3; i++) { fire(); run(0.4); } if (ENERGY && dbgK === null) S.loaded.fill(false); reload(); run(ENERGY ? 0.58 : 1.55); }
    } else if (name === 'chip' || name === 'shat1' || name === 'shat2' || name === 'saintshatter') {
      const m = place('hollow_saint', 7, 0); run(0.6); aimAt(m, 1.0); run(0.4);
      const shots = name === 'chip' ? 1 : 4, maxShots = name === 'saintshatter' ? 6 : shots;
      for (let i = 0; i < maxShots; i++) {
        if (name === 'saintshatter' && (m.fpsPts || 0) >= CFG.shatterPoints) break;
        aimAt(m, 1.0); run(0.05); fire();
        const done = (name === 'saintshatter' && (m.fpsPts || 0) >= CFG.shatterPoints) || i === maxShots - 1;
        run(done ? 0 : CFG.fireInterval + 0.05);
      }
      run(name === 'chip' ? 0.12 : name === 'shat1' ? 0.1 : name === 'saintshatter' ? 0.45 : 0.85);
    } else if (name === 'nw') {
      const m = place('noonwife', 9, 0, { state: 'hunt', omenDur: 0 }); L.noonwife = m; run(1.2); aimAt(m, 1.7); run(0.2); fire(); run(0.35);
    } else if (name === 'hurt') { place('hollow_saint', 8, 2); run(0.5); bus.emit('player:hurt', { amount: 40, source: 'hollow_saint', hp: 60 }); state.player.hp = 60; run(0.15); }
    else if (name === 'tonic') { place('hollow_saint', 13, 3); place('hollow_saint', 22, -6); run(1.0); state.player.hp = 45; hud.snapHp?.(45); tonic(); run(0.22); S.tonic = 2.5; }
    else if (name === 'lowhp') { place('hollow_saint', 13, 3); place('hollow_saint', 22, -6); state.player.hp = 20; hud.snapHp?.(20); run(0.98); }
    else if (name === 'end') { S.ended = true; hud.overlay('end'); }
    else if (name === 'dead') { S.dead = true; hud.overlay('dead'); }
    else if (name === 'charm') { place('hollow_saint', 18, 3); run(0.6); fire(); run(0.11); }
    else if (name === 'moths' || name === 'dive') {
      const M = EN._sub.moths._pool, act = () => M.filter((m) => m.active && m.pos && Math.hypot(m.pos.x - P.x, m.pos.z - P.z) < 30);
      const look = (pts, up = 0.08) => { const c = new THREE.Vector3(); for (const q of pts) c.add(q); c.multiplyScalar(1 / Math.max(1, pts.length)); C.yaw = Math.atan2(-(c.x - P.x), -(c.z - P.z)); C.pitch = Math.atan2(c.y - (P.y + 1.62), Math.hypot(c.x - P.x, c.z - P.z)) + up; };
      run(16);
      if (name === 'moths') { let best = 0, by = 0; const A = act(); for (let k = 0; k < 24; k++) { const y = k * Math.PI / 12; let n = 0; for (const m of A) { const a = Math.atan2(-(m.pos.x - P.x), -(m.pos.z - P.z)); if (Math.abs(((a - y + 9.42478) % 6.28319) - 3.14159) < 0.5 && Math.hypot(m.pos.x - P.x, m.pos.z - P.z) < 22) n++; } if (n > best) { best = n; by = y; } }
        const cl = A.filter((m) => Math.abs(((Math.atan2(-(m.pos.x - P.x), -(m.pos.z - P.z)) - by + 9.42478) % 6.28319) - 3.14159) < 0.5), cc = new THREE.Vector3(); cl.forEach((m) => cc.add(m.pos)); cc.multiplyScalar(1 / Math.max(1, cl.length)); P.x = cc.x + Math.sin(by) * 4.5; P.z = cc.z + Math.cos(by) * 4.5; P.y = heightAt(P.x, P.z); stepCamera0(); C.yaw = by; look(A.filter((m) => Math.abs(((Math.atan2(-(m.pos.x - P.x), -(m.pos.z - P.z)) - by + 9.42478) % 6.28319) - 3.14159) < 0.5).map((m) => m.pos), 0); C.yaw = by; run(0.05); console.warn('moths', A.length, best); }
      else { let g = 0; while (g++ < 1500 && !M.some((m) => m.active && m.state === 'dive' && Math.hypot(m.pos.x - P.x, m.pos.z - P.z) < 3.2)) { const d = M.find((m) => m.active && m.state === 'dive'); if (d) look([d.pos], 0); step(1 / 60); } look(M.filter((m) => m.active && m.state === 'dive').map((m) => m.pos), 0); }
    }
    else if (name === 'mothdbg') { C.yaw = 0.3; C.pitch = 0.05; _d.set(-Math.sin(C.yaw), 0, -Math.cos(C.yaw)); EN._sub.moths.spawnDebug(camera.position, _d); run(0.09); }
    else if (name === 'straw') {
      const SW = EN._sub.strawlings; C.yaw = 0.4; _d.set(-Math.sin(C.yaw), 0, -Math.cos(C.yaw)); SW.spawnDebug(playerProxy.pos, _d); const s0 = SW._pool.find((q) => q.active);
      let g = 0; while (g++ < 900 && !(s0.state === 'hop' && s0.pos.y > heightAt(s0.pos.x, s0.pos.z) + 0.34)) { step(1 / 60); aimAt(s0, 0.3); }
      aimAt(s0, 0.3); run(0.02);
    }
    else if (name === 'mask' || name === 'maskshat') {
      const MK = EN._sub.masks; C.yaw = 0.3; _d.set(-Math.sin(C.yaw), 0, -Math.cos(C.yaw)); MK.spawnDebug(playerProxy.pos, _d); const m0 = MK._pool.find((q) => q.active);
      run(0.4); m0.pos.set(P.x - Math.sin(C.yaw) * (name === 'mask' ? 1.9 : 4.2), m0.pos.y, P.z - Math.cos(C.yaw) * (name === 'mask' ? 1.9 : 4.2)); m0.state = 'pause'; m0.stateT = 0; run(0.05); aimAt(m0, 0);
      if (name === 'maskshat') { aimAt(m0, 0.05); fire(); const tg = EN.targets().find((t) => t.enemy === m0); if (tg) EN.hit(tg, 150, m0.pos.clone(), _d.set(0, 0, -1)); run(0.14); }
    }
    else if (name === 'king') { L.king = L.spawn('king_in_yellow', KING.x, KING.z, { mode: 'glimpse', ttl: 1e9 }, false); run(1); }
    if (Q.has('hide') && EN) for (const k of Q.get('hide').split(',')) { const r = EN._sub[k]?.root; if (r) r.visible = false; }
    if (Q.has('probe') && L) console.warn('cap', L.cast.map((m) => `${m.kind}:${m.state}@${(m.pos.x - P.x).toFixed(1)},${(m.pos.z - P.z).toFixed(1)} vis=${m.group?.visible} rm=${m.removing} yaw=${C.yaw.toFixed(2)}`).join(' | '));
    vmS.swayX = vmS.swayY = vmS.swayVX = vmS.swayVY = 0; vmS.pyaw = C.yaw; vmS.ppitch = C.pitch; landY = landV = minAirVy = 0; wasGrounded = true; state.player.hp = Math.min(CFG.hp, state.player.hp > 1e5 ? CFG.hp : state.player.hp);
    update(0); pause(true);
  }
  function reset() { fade = null; snd.reloadStop(); vfx?.off(); S.tonicSilent = false; S.tonic = 0; S.autoReload = 0; landY = landV = minAirVy = 0; wasGrounded = true;
    boss?.reset(); EN?.reset(); fx.reset(); S.hitStop = 0; S.kickP = S.kickV = S.kickY = 0; S.smokeT = 0;
    S.loaded.fill(true); S.cur = 0; S.cd = 0; S.since = 9; S.reload = null;
    S.dead = false; S.ended = false; S.noHurt = 0; S.kills = 0; S.shots = 0;
    state.player.hp = CFG.hp;
    hud.snapHp?.(CFG.hp); hud.setTonic?.(0, CFG.tonicCooldown, CFG.hp, quest?.tonics); hud.setAmmo(ammo(), 0); hud.clear?.(); hud.overlay(null);
  }
  /** Death and the pause menu both go back to the last checkpoint. No page reload. */
  function retry() {
    if (!quest?.active) { location.reload(); return; }
    reset(); quest.retry(); resume(); lockPointer();
  }
  // --- title screen: the live dawn steppe behind the field-book menu
  let title = null, titleYaw = 0;
  const showHud = (on) => { hud.el.style.display = on ? '' : 'none'; if (quest) quest.ui.el.style.display = on ? '' : 'none'; };
  function showTitle(save = readSave()) {
    title ||= createTitle({ settings, onSettings, onContinue: (sv) => startGame(sv), onNew: () => startGame(null) });
    reset(); S.title = true; window.__fpsTitle = true; S.started = false; S.paused = true; window.__fpsPaused = false; showHud(false);
    quest.title(); titleYaw = C.yaw; title.show(save);
  }
  function startGame(save) {
    title?.hide(); S.title = false; window.__fpsTitle = false; showHud(true); reset();
    if (save) quest.continueGame(save); else quest.newGame();
    S.started = true; snd.unlock(); resume(); lockPointer();
    if (!save) hud.toast('Dawn. A field book lies by the fire ring.', 4);
  }
  // Field tonic (Q): heals CFG.tonicHeal; 3 charges (refilled at camp, sometimes dropped by broken Saints). ?testtonic = unlimited.
  function tonic() {
    if (!S.started || S.dead || S.ended || S.paused) return;
    if ((S.tonic || 0) > 0) return;
    if (quest?.active && !quest.canTonic()) { hud.toast('No tonic left. The camp has more.', 2); return; }
    if (state.player.hp >= CFG.hp) { hud.toast('Vigour already full', 1.2); return; }
    state.player.hp = Math.min(CFG.hp, state.player.hp + CFG.tonicHeal); S.tonic = CFG.tonicCooldown; S.tonicSilent = !!S.reload; // mid-reload: heal, but the left hand is busy if (quest?.active) quest.useTonic();
    hud.heal?.(); snd.tonic?.();
  }
  // --- quest (src/fps/quest.js). Plain ?shot / ?view / ?cam captures of the showcase keep their own pose and hour: the quest stays off there.
  quest = createQuest({ ...o, state, hud, fx, snd, S, cfg: CFG, ctl: { pause, resume, lock: lockPointer, end: endGame, uncard, fire, tonic: () => tonic(), enemies: () => EN, boss: () => boss, showTitle: (sv) => showTitle(sv), startGame: (sv) => startGame(sv), title: () => title, hudOn: showHud } });
  // the jester of the ridge road (off without his model files); ?boss=jester starts the game at his field
  boss = createJesterBoss({ scene, camera, renderer, heightAt, P, C, Q, S, hud, fx, snd, colliders: o.colliders || [], quest: () => quest, onEngage: () => EN?.reset(),
    hurt: (n, from) => { if (S.dead || S.paused) return; n = Math.round(n * (quest?.enemyDamage ?? 1)); state.player.hp = Math.max(0, state.player.hp - n); bus.emit('player:hurt', { amount: n, source: 'jester', hp: state.player.hp, from }); } });
  if (Q.get('boss') === 'jester') queueMicrotask(() => { quest.begin(); quest.jump('ridge'); const a = boss.cfg.arena; quest.place(a.x + 27, a.z, a, -0.02); });
  const plain = !['shot', 'view', 'cam', 'bx', 'fpscap', 'fpsdbg', 'boss'].some((k) => Q.has(k));
  if (Q.get('fpsdbg') === 'q_boot' || (plain && Q.has('autostart'))) queueMicrotask(() => quest.begin());
  const ready = Promise.all([enReady, arcReady]).then(() => EN?.ready).then(() => { if (!autostart) showTitle(); });
  /** captures: the reload's sound (or one shot, to compare) rendered offline, as mono samples */
  async function renderSound(variant, seconds, stopAt) {
    const ctx = new OfflineAudioContext(1, Math.ceil(48000 * seconds), 48000), s = createSound(false, ctx);
    if (variant === 'shot') s.shot();
    else for (const [e, t] of RL.events(variant)) { s.at(RL.realTime(variant, t)); s.reload(e, RL.stretch(variant, t)); }
    if (stopAt) s.reloadStop(stopAt); // interrupt check: the same fade, scheduled
    return (await ctx.startRendering()).getChannelData(0);
  }
  const api = { get boss() { return boss; }, get quest() { return quest; }, hud, snd, renderSound, reloadSeconds: (v) => RL.realTime(v, RL.VARIANTS[v].dur), camera, gl: renderer.getContext(), ready, vmFull: (on) => { vmFullNow = on || VMFULL; vmW = vmH = 0; }, S, fire, reload, tonic, reset, update, capture, drawViewmodel, hud, fx, snd, quest, interact: () => quest.interact(), nodes: N, muzzle, get paused() { return S.paused; } };
  if (Q.has('perf')) Promise.all([enReady, arcReady]).then(() => EN?.ready).then(() => createPerf({ api, quest, EN, getLive, fx, Q, start: () => {
    // a live (not frozen) quest scene: the Yellow Sign reading, in wheat, monsters and small enemies active
    quest.begin(); quest.jump('sign'); quest.place(quest.SIGN.x + 3.5, quest.SIGN.z + 1, quest.SIGN, -0.1); S.cap = false; S.started = true; resume(); state.player.hp = 1e6;
  } }));
  return api;
}
