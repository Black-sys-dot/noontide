import * as THREE from 'three';
import { FPS_CFG as CFG } from './config.js';
import { createSound } from './sound.js';
import { createFx } from './fx.js';
import { createHud } from './hud.js';
import { NOONWIFE } from '../monsters/noonwife.js';
import { SAINT } from '../monsters/hollowSaint.js';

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
  let wRoot = revRoot, PROF = CFG.profiles.revolver, ENERGY = false;
  const mute = Q.has('mute'), snd = createSound(mute), fx = createFx({ scene, heightAt });
  const S = { loaded: Array(PROF.mag).fill(true), cur: 0, cylDeg: 0, cd: 0, since: 9, reload: null, tonic: 0, started: false, paused: true, dead: false, ended: false, dayT: 0, hp: CFG.hp, noHurt: 0, kills: 0, shots: 0, cap: false, capEnemies: false, kickP: 0, kickV: 0, kickY: 0, smokeT: 0, cylRot: 0, cylTarget: 0, sens: 1, vol: 0.8, king: false, nwT: 0, spT: 2, nwDone: false, nwNext: 0 };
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
  function drawViewmodel() {
    if (!vm.visible) return;
    vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion); vmCam.position.copy(camera.position); vmCam.quaternion.copy(camera.quaternion);
    renderer.getDrawingBufferSize(_sz); if (vmRT.width !== _sz.x || vmRT.height !== _sz.y) { vmRT.setSize(_sz.x, _sz.y); vmCam.aspect = _sz.x / _sz.y; vmCam.updateProjectionMatrix(); }
    const lightFrom = (L, tgt, k) => { tgt.target.position.copy(camera.position); if (!L) { tgt.intensity = 0; return; } _ld.copy(L.position).sub(L.target.position).normalize(); tgt.position.copy(camera.position).addScaledVector(_ld, 5); tgt.color.copy(L.color); tgt.intensity = L.intensity * k; };
    const camLight = (tgt, x, y, z, intensity) => { _lq.set(x, y, z).normalize().applyQuaternion(camera.quaternion); tgt.target.position.copy(camera.position); tgt.position.copy(camera.position).addScaledVector(_lq, 5); tgt.intensity = intensity; };
    const W = state.sun.weight ?? 0, sh = 1 - 0.78 * shadeF.v;
    lightFrom(worldSun, vmSun, 0.35 * sh); lightFrom(worldMoon, vmMoon, 0.45);
    camLight(vmKey, -0.55, 0.65, 0.45, (0.65 + 0.50 * W) * (0.6 + 0.4 * sh));
    camLight(vmFill, 0.55, -0.30, 0.65, 0.24 + 0.16 * W);
    camLight(vmRim, 0.50, 0.65, -0.65, 0.30 + 0.16 * W);
    vmScene.environment = scene.environment; vmScene.environmentIntensity = (scene.environmentIntensity ?? 1) * CFG.vmEnv * (0.55 + 0.45 * sh);
    const ac = renderer.autoClear, tm = renderer.toneMapping, te = renderer.toneMappingExposure, rt = renderer.getRenderTarget(), ca = renderer.getClearAlpha(); renderer.getClearColor(_cc);
    renderer.setRenderTarget(vmRT); renderer.setClearColor(0x000000, 0); renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.render(vmScene, vmCam);
    renderer.setRenderTarget(null); renderer.autoClear = false; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = CFG.vmExposure * (0.8 + 0.3 * W); renderer.render(blitScene, blitCam);
    renderer.autoClear = ac; renderer.toneMapping = tm; renderer.toneMappingExposure = te; renderer.setRenderTarget(rt); renderer.setClearColor(_cc, ca);
  }
  const muzzle = new THREE.Vector3(0, 0.02, 0.18); let N = {};
  const charm = { ax: 0, az: 0, vx: 0, vz: 0, n: 0, p1: new THREE.Vector3(), p2: new THREE.Vector3(), pStrafeV: 0, pFwdV: 0, pyaw: C.yaw, ppitch: C.pitch, pDyaw: 0, pDpitch: 0 };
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

  const hud = createHud({ cfg: CFG, sens: S.sens, vol: S.vol,
    onResume: () => { if (S.dead || S.ended) return; canvas.requestPointerLock?.(); if (S.cap) resume(); },
    onRestart: () => { location.reload(); }, onSens: (v) => { S.sens = v; window.__fpsSens = v; }, onVol: (v) => { S.vol = v; snd.setVolume(v); } });
  setupWeapon(revRoot, CFG.profiles.revolver);
  let arcReady = Promise.resolve();
  if (Q.has('energytest')) { setupWeapon(revRoot, CFG.profiles.arcflare); S.loaded = Array(8).fill(true); } // capture: energy-weapon effects on the revolver mesh (no nodes)
  else if (CFG.active === 'arcflare') arcReady = loadArcflare();
  async function loadArcflare() {
    const P0 = CFG.profiles.arcflare;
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
      const WP = CFG.whitePanel;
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
      setupWeapon(wrap, P0); S.loaded = Array(P0.mag).fill(true); S.reload = null; hud.setAmmo(ammo(), 0); console.info('[fps] Arcflare GLB active, nodes:', Object.keys(N).join(','));
    } catch (e) { console.warn('[fps] arcflare load failed, staying on revolver', e); }
  }
  const pause = (p) => { S.paused = p; window.__fpsPaused = p; };
  const start = () => { if (!S.started) { S.started = true; hud.toast('Dawn. Keep to the shade when the sun is high.', 4); } resume(); };
  const resume = () => { S.paused = false; window.__fpsPaused = false; hud.overlay(null); };
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) { snd.unlock(); start(); }
    else if (S.started && !S.dead && !S.ended) { pause(true); hud.overlay('pause'); }
  });
  const autostart = Q.has('shot') || Q.has('autostart') || Q.has('fpscap') || Q.has('fpsdbg');
  if (autostart) { S.started = true; resume(); } else { pause(true); hud.overlay('play'); }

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
  if (enGlob['./enemies/index.js']) enReady = enGlob['./enemies/index.js']().then((m) => { EN = m.createEnemies({ scene, camera, groundHeight: heightAt, getSunweight: () => state.sun.weight ?? 0,
    getPlayer: () => { playerProxy.pos.set(P.x, P.y, P.z); playerProxy.alive = !S.dead && (!S.cap || S.capEnemies); return playerProxy; },
    damagePlayer: (amount, src) => { if (S.dead || S.paused || (S.cap && !S.capEnemies)) return; state.player.hp = Math.max(0, state.player.hp - amount); bus.emit('player:hurt', { amount, source: 'enemy', hp: state.player.hp, from: src && src.isVector3 ? src : null }); },
    sfx: enemySfx }); window.__fpsEnemies = EN; }).catch((e) => console.info('[fps] enemies unavailable', e?.message));
  // --- hitscan
  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
  function groundHit(origin, dir, range) {
    let t = 0, prev = 0; for (; t < range; t += 0.75) { const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t; if (y < heightAt(x, z)) { let a = prev, b = t; for (let i = 0; i < 8; i++) { const m = (a + b) / 2; (origin.y + dir.y * m < heightAt(origin.x + dir.x * m, origin.z + dir.z * m)) ? (b = m) : (a = m); } return b; } prev = t; }
    return Infinity;
  }
  const saints = () => (getLive()?.cast || []).filter((m) => m.kind === 'hollow_saint' && !m.removing && !m.dead);
  function hitscan() {
    const live = getLive(); const cp = Math.cos(C.pitch), spread = CFG.spreadHip + (CFG.spreadAds - CFG.spreadHip) * C.aimT;
    _o.copy(camera.position); _d.set(-Math.sin(C.yaw) * cp, Math.sin(C.pitch), -Math.cos(C.yaw) * cp);
    if (spread) { const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * spread; _d.x += Math.cos(a) * r; _d.y += Math.sin(a) * r; _d.z += Math.cos(a + 1) * r * 0.5; _d.normalize(); }
    const gd = groundHit(_o, _d, CFG.range); const r = live?.mod.raycast(_o, _d, CFG.range);
    if (EN) { const ts = EN.targets(); if (ts.length) { _rc.set(_o, _d); _rc.far = Math.min(gd, r ? r.distance : Infinity, CFG.range); _rayObjs.length = 0; for (let i = 0; i < ts.length; i++) _rayObjs.push(ts[i].object); const hits = _rc.intersectObjects(_rayObjs, true);
      if (hits.length) { const hi = hits[0]; let tg = ts.find((t) => { for (let q = hi.object; q; q = q.parent) if (q === t.object) return true; return false; });
        if (tg) { const isHead = tg.head === true || (tg.head && tg.head.isObject3D && (() => { for (let q = hi.object; q; q = q.parent) if (q === tg.head) return true; return false; })()); return { kind: 'enemy', tg, hit: hi, weak: !!isHead, p: hi.point.clone(), n: _n.copy(_d).negate().clone() }; } } } }
    if (r && r.distance < gd) { _p.copy(_o).addScaledVector(_d, r.distance); _n.copy(_d).negate(); return { kind: 'monster', m: r.monster, weak: !!r.weak, p: _p.clone(), n: _n.clone() }; }
    if (gd < CFG.range) { _p.copy(_o).addScaledVector(_d, gd); return { kind: 'ground', p: _p.clone(), n: new THREE.Vector3(0, 1, 0) }; }
    return null;
  }
  function applyHit(h) {
    if (!h) return;
    if (ENERGY) { fx.spark(h.p, h.n, h.kind === 'ground' ? 14 : 10); if (h.kind === 'ground' || h.m?.kind === 'hollow_saint') fx.scorch(h.p, h.n, h.kind === 'ground' ? 0.35 : 0.22); if (h.kind === 'ground') fx.impactFlash(h.p.clone().addScaledVector(h.n, 0.2), 0xff4fb0); }
    if (h.kind === 'enemy') { const res = EN.hit(h.tg, h.weak ? 50 : 25, h.p, _d.clone()); fx.spark(h.p, h.n, 8); hud.hitMarker(h.weak || !!res?.killed); snd.marker(h.weak); return; }
    if (h.kind === 'ground') { fx.puff(h.p, 0xc2a878, 0.35, 1.1, new THREE.Vector3(0, 0.5, 0), 3.2, 0.5); fx.chipBurst(h.p, h.n, 9, 0x8a6e45, 2.2, 0.8); return; }
    const m = h.m;
    if (m.kind === 'hollow_saint') {
      m.onHit({ damage: 0.001, weapon: 'revolver', weak: h.weak }); m.fpsPts = (m.fpsPts || 0) + (h.weak ? CFG.damageHeadMul : 1);
      fx.chipBurst(h.p, h.n, h.weak ? 26 : 16, 0xb9b3a4, 3.6, 1); fx.puff(h.p, 0xcfc9ba, 0.3, 0.9, new THREE.Vector3(0, 0.3, 0).addScaledVector(h.n, 0.6), 3, 0.45); fx.impactFlash(h.p.clone().addScaledVector(h.n, 0.15), ENERGY ? 0xff6ac0 : 0xdfe8ff);
      hud.hitMarker(h.weak); snd.hit('stone'); snd.marker(h.weak); if (ENERGY) h.p.y += 0;
      if (m.fpsPts >= CFG.shatterPoints) { const n = fx.shatter(m.group, h.p); m.onHit({ damage: 1e9, weapon: 'revolver' }); if (m.group) m.group.visible = false; S.kills++; snd.crack(); fx.puff(h.p, 0xcfc9ba, 1.6, 1.8, new THREE.Vector3(0, 0.6, 0), 3.5, 0.55); return n; }
    } else if (m.kind === 'noonwife') {
      m.fpsStagger = CFG.noonwifeStagger; m.fpsT = 0; m.fpsLock = m.pos.clone(); m.attackCd = Math.max(m.attackCd || 0, CFG.noonwifeStagger + 0.5);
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
    if (!S.started || S.paused || S.dead || S.ended || !C.first || S.cd > 0) return false;
    if (S.reload) { if (ammo() < 1) return false; cancelReload(); }
    if (ammo() < 1) { S.cd = 0.3; ENERGY ? snd.fizzle() : snd.dry(); return false; }
    let s = S.cur; for (let i = 0; i < PROF.mag && !S.loaded[s]; i++) s = (s + 1) % PROF.mag; S.loaded[s] = false; S.cur = (s + 1) % PROF.mag; if (!ENERGY) { S.cylDeg -= 60; S.cylTarget += Math.PI / 3; } S.pulse = 1;
    S.cd = CFG.fireInterval; S.since = 0; S.shots++; S.cocked = false; vmS.recoil = 1; ENERGY ? snd.zap() : snd.shot(); S.charmKick = 1;
    const ads = C.aimT; S.kickV += (1.8 - 0.6 * ads); S.kickY += rnd(-0.004, 0.004);
    fx.muzzleFlash(); S.smokeT = 0.9; muzzleWorld(_mw); fx.setFlashLightPos(_mw);
    for (let i = 0; i < (ENERGY ? 1 : 3); i++) fx.puff(_mw, ENERGY ? 0xffc8e8 : 0xd9d6d0, 0.08 + i * 0.03, 1.6 + i * 0.3, new THREE.Vector3(rnd(-0.1, 0.1), 0.25, rnd(-0.1, 0.1)).add(_d.set(-Math.sin(C.yaw), 0, -Math.cos(C.yaw)).multiplyScalar(0.5)), 5, 0.35);
    const hs = hitscan(); if (ENERGY) { _d.set(-Math.sin(C.yaw) * Math.cos(C.pitch), Math.sin(C.pitch), -Math.cos(C.yaw) * Math.cos(C.pitch)); fx.bolt(_mw, hs ? hs.p : _mw.clone().addScaledVector(_d, 90)); }
    applyHit(hs); hud.setAmmo(ammo(), S.cylDeg); hud.fire?.();
    if (ammo() < 1 && CFG.autoReload) S.autoReload = 0.3; // empty -> reload on its own after the last shot reads
    return true;
  }
  function reload() {
    if (S.reload || S.dead || S.paused || !S.started || ammo() >= PROF.mag) return false;
    if (ENERGY) { S.reload = { t: 0, kind: 'cell', end: PROF.reload, tClose: 9, n: 0, missing: 0 }; return true; }
    const missing = PROF.mag - ammo(); S.reload = { t: 0, n: 0, missing, gate: 0, step: 0, ejected: false, tClose: 0.8 + missing * 0.22, end: 0.8 + missing * 0.22 + 0.5 }; S.reload.end = Math.max(S.reload.end, PROF.reload * missing / PROF.mag + 0.9); return true;
  }
  function cancelReload() { if (S.reload) { S.reload.t = Math.max(S.reload.t, S.reload.end - 0.25); S.reload.cancel = true; S.reload.closed = true; S.reload.t = S.reload.end - 0.25; } }
  const reloadEnv = () => { const r = S.reload; if (!r) return 0; return ss(0, 0.4, r.t) * (1 - ss(r.end - 0.3, r.end, r.t)); };
  function stepReload(dt) {
    const r = S.reload; if (!r) return; r.t += dt;
    if (r.kind === 'cell') { if (r.t > 0.3 && !r.ejected) { r.ejected = true; S.loaded.fill(false); snd.cellOut(); hud.setAmmo(0, 0); } if (r.t > 1.15 && !r.opened) { r.opened = true; S.loaded.fill(true); snd.cellIn(); hud.setAmmo(ammo(), 0); } if (r.t >= r.end) S.reload = null; return; }
    if (r.t > 0.4 && !r.opened) { r.opened = true; snd.gate(true); }
    if (r.t > 0.55 && !r.ejected) { r.ejected = true; snd.eject(); }
    while (r.n < r.missing && r.t > 0.8 + r.n * 0.22) { let s = S.cur; for (let i = 0; i < PROF.mag && S.loaded[s]; i++) s = (s + 1) % PROF.mag; S.loaded[s] = true; S.cur = (s + 1) % PROF.mag; S.cylDeg -= 60; S.cylTarget += Math.PI / 3; r.n++; snd.load(r.n); hud.setAmmo(ammo(), S.cylDeg); }
    if (r.t > r.tClose && !r.closed) { r.closed = true; snd.gate(false); }
    if (r.t >= r.end) S.reload = null;
  }
  // cell reload timeline: 0.3-0.62 the spent cell slides out, 0.62-0.92 it drops a short distance and fades, 0.95-1.3 a fresh cell slides in from below; strips dim then re-power
  const cellPhase = () => { const r = S.reload; if (!r || r.kind !== 'cell') return { y: 0, vis: true, power: 1, spin: 0, alpha: 1 }; const t = r.t;
    const y = t < 0.62 ? ss(0.3, 0.62, t) : t < 0.92 ? 1 + 0.7 * ss(0.62, 0.92, t) : t < 1.3 ? 1.0 - ss(0.95, 1.3, t) : 0;
    const alpha = t < 0.44 ? 1 : t < 0.92 ? 1 - ss(0.44, 0.86, t) : t < 0.95 ? 0 : ss(0.95, 1.10, t);
    return { y, spin: t > 0.62 && t < 0.92 ? (t - 0.62) * 3.0 : 0, vis: !(t >= 0.92 && t < 0.95), alpha, power: t < 0.3 ? 1 : t < 1.15 ? Math.max(0.04, 1 - ss(0.3, 0.7, t)) : ss(1.15, 1.7, t) }; };
  const gateOpen = () => { const r = S.reload; return r ? ss(0.35, 0.5, r.t) * (r.cancel ? 0 : 1 - ss(r.tClose, r.tClose + 0.15, r.t)) : 0; };

  // --- day loop
  const hourNow = () => CFG.hourStart + (S.dayT / (+Q.get('daylen') || CFG.dayLen)) * (CFG.hourEnd - CFG.hourStart);
  bus.on('player:hurt', (e) => {
    if (S.dead) return; S.noHurt = 0;
    let src = e?.from; if (!src) { let bd = 1e9; for (const m of (getLive()?.cast || [])) { if (m.removing || !m.pos || (m.kind !== 'hollow_saint' && m.kind !== 'noonwife')) continue; const d = Math.hypot(m.pos.x - P.x, m.pos.z - P.z); if (d < bd && d < 9) { bd = d; src = m.pos; } } }
    let ang = null; if (src) { const dx = src.x - P.x, dz = src.z - P.z; ang = Math.atan2(dx * Math.cos(C.yaw) - dz * Math.sin(C.yaw), -dx * Math.sin(C.yaw) - dz * Math.cos(C.yaw)); }
    hud.hurt(clamp((e?.amount || 25) / 65, 0.25, 1), ang); (e?.source === 'noonwife' ? snd.hurt : snd.grab)();
    if (state.player.hp <= 0) die();
  });
  function die() { S.dead = true; pause(true); hud.overlay('dead'); document.exitPointerLock?.(); }
  function endGame() { S.ended = true; pause(true); hud.overlay('end'); snd.chime(); document.exitPointerLock?.(); }
  const toLive = (kind, dx, dz, opts, abs) => { const L = getLive(); if (!L) return null; return L.spawn(kind, abs ? dx : P.x + dx, abs ? dz : P.z + dz, opts, false); };
  function director(dt) {
    const L = getLive(); if (!L) return; const W = state.sun.weight ?? 0, h = state.time.hour;
    if (!L.gameMode) { L.gameMode = true; for (const m of [L.saint, L.saint2, L.king, L.noonwife]) if (m) L.mod.despawn(m, 'game'); }
    // Hollow Saints: count ramps with the sun, spawned behind the player (they move only while unseen, by design)
    S.spT -= dt; const alive = saints();
    for (const m of alive) if (m.dist > 140 && !m.frozenSeen) L.mod.despawn(m, 'streamed');
    const target = W < 0.12 || h > 19.2 ? 0 : Math.round(1 + 7 * Math.pow(W, 0.9));
    if (!S.cap && S.spT <= 0 && alive.length < target) { S.spT = 2.2; const a = C.yaw + Math.PI + rnd(-1.5, 1.5), r = rnd(34, 55); const m = toLive('hollow_saint', -Math.sin(a) * r, -Math.cos(a) * r, { state: 'approach', persistent: true, yaw: rnd(0, 6.28) }); }
    // Noonwife: one window around true noon; bullets only stagger her
    const inNoon = h >= CFG.noonHour[0] && h <= CFG.noonHour[1];
    const nw = L.noonwife && !L.noonwife.removing ? L.noonwife : null;
    if (!S.cap && inNoon && !nw && W > 0.75 && (S.nwNext -= dt) <= 0) { S.nwNext = 15; const a = C.yaw + rnd(-0.8, 0.8) + Math.PI * (Math.random() < 0.5 ? 0 : 1); L.noonwife = toLive('noonwife', -Math.sin(a) * 55, -Math.cos(a) * 55, { state: 'hunt', omenDur: 0, persistent: true }); if (L.noonwife && !S.nwWarned) { S.nwWarned = true; hud.toast('Noon. She is walking the wheat. Find shade.', 5); } }
    if (h > CFG.noonHour[1] + 0.3 && nw) L.mod.despawn(nw, 'noon-over');
    if (!S.cap && h >= CFG.kingHour && !S.king) { S.king = true; L.king = L.spawn('king_in_yellow', KING.x, KING.z, { mode: 'glimpse', ttl: 1e9 }, false); hud.toast('Dusk. Someone stands on the ridge.', 5); }
    // stagger (noonwife): impulse back, lean, no attacks
    for (const m of L.cast) { if (m.kind !== 'noonwife' || !(m.fpsStagger > 0) || m.removing) continue;
      m.fpsStagger -= dt; m.fpsT += dt; const away = _d.set(m.pos.x - P.x, 0, m.pos.z - P.z).normalize(); const sp = 7 * Math.exp(-m.fpsT * 3.2);
      m.pos.copy(m.fpsLock).addScaledVector(away, sp * dt); m.pos.y = heightAt(m.pos.x, m.pos.z); m.fpsLock.copy(m.pos); m.attackCd = Math.max(m.attackCd || 0, 0.6); m.sync?.();
      if (m.group) m.group.rotation.x = -0.32 * Math.exp(-m.fpsT * 1.1) * Math.sin(Math.min(1, m.fpsT * 6) * Math.PI / 2); }
  }

  let tN = 0, wasGrounded = true, minAirVy = 0, landY = 0, landV = 0; const tNow = () => tN;
  function update(dt) {
    const L = getLive();
    if (!S.paused && S.started && !S.dead && !S.ended) {
      if (!S.cap) { S.dayT += dt; setHour(hourNow()); }
      if (L) director(dt);
      S.cd = Math.max(0, S.cd - dt); S.tonic = Math.max(0, (S.tonic || 0) - dt); if (S.autoReload > 0 && (S.autoReload -= dt) <= 0) { S.autoReload = 0; reload(); } S.since += dt; S.noHurt += dt; stepReload(dt);
      const fc = L?.mod.fc; const shade = fc ? (fc.pShade || fc.pExposure < 0.2) : false; shadeF.v += ((shade ? 1 : 0) - shadeF.v) * (1 - Math.exp(-3 * dt));
      if (shade && S.noHurt > CFG.regenDelay && state.player.hp < CFG.hp) state.player.hp = Math.min(CFG.hp, state.player.hp + CFG.regenShade * dt);
      if (state.player.hp <= 0) die();
      if (!S.cap && hourNow() >= CFG.hourEnd) endGame();
      // re-cock click after the hammer falls
      if (!S.cocked && S.since > 0.16) { S.cocked = true; if (!ENERGY) snd.cock(); else snd.whine(true, 0.25); }
      // spring camera kick + landing dip
      S.kickV += (-180 * S.kickP - 26.8 * S.kickV) * dt; S.kickP += S.kickV * dt; S.kickY *= Math.exp(-8 * dt);
      if (dt > 0) {
        if (!P.grounded) minAirVy = Math.min(minAirVy, P.vy || 0);
        else if (!wasGrounded) { landV -= 0.24 * clamp(-minAirVy / 8.5, 0.3, 1); minAirVy = 0; }
        wasGrounded = !!P.grounded;
        landV += (-165 * landY - 19 * landV) * dt; landY = clamp(landY + landV * dt, -0.045, 0.025);
      }
      S.cylRot += (S.cylTarget - S.cylRot) * (1 - Math.exp(-22 * dt));
      if (S.smokeT > 0) { S.smokeT -= dt; if (((S.smokeT * 12) | 0) !== (((S.smokeT + dt) * 12) | 0)) { muzzleWorld(_mw); fx.puff(_mw, 0xcfcdc8, 0.07, 1.4, new THREE.Vector3(rnd(-0.05, 0.05), 0.35, rnd(-0.05, 0.05)), 4.5, 0.22); } }
    }
    fx.update(dt); tN += dt; if (EN && !S.paused) EN.update(dt);
    // --- apply to the camera + viewmodel (after demo.stepCamera)
    camera.rotation.x += S.kickP; camera.rotation.y += S.kickY;
    const ads = C.aimT, re = reloadEnv(), f = S.since;
    if (vm.visible) {
      const relDip = ENERGY && S.reload ? -0.025 * Math.sin(clamp(S.reload.t / 0.35) * Math.PI) - 0.02 * Math.sin(clamp((S.reload.t - 1.1) / 0.35) * Math.PI) : 0;
      const idleW = (1 - clamp((P.speed || 0) / 1.5)) * (1 - 0.75 * ads);
      const spdN = P.grounded ? clamp((P.speed || 0) / 6.0) * (1 - 0.45 * (P.crouch || 0)) : 0;
      const moveAmp = spdN * (P.sprint ? 1.45 : 1.0) * (1 - 0.75 * ads), sprAmp = P.sprint ? spdN * (1 - 0.75 * ads) : 0;
      const ph = P.phase || 0, dipS = 1 - 0.65 * ads;
      vmHolder.position.y += (ENERGY ? 0.080 : -0.06) * re * (1 - 0.5 * ads) + relDip + Math.sin(tN * 1.6) * 0.0016 * idleW - Math.abs(Math.sin(ph)) * 0.004 * sprAmp + landY * dipS;
      vmHolder.position.x += (ENERGY ? -0.045 : -0.03) * re + Math.sin(tN * 0.8) * 0.0011 * idleW;
      vmHolder.position.z += (ENERGY ? -0.02 : 0.02) * re + Math.cos(2 * ph) * 0.0035 * moveAmp;
      vmHolder.rotation.z += (ENERGY ? -0.20 : -0.75) * re * (1 - 0.4 * ads) + Math.sin(tN * 0.8) * 0.004 * idleW + Math.cos(ph) * 0.012 * sprAmp + landY * 0.5 * dipS;
      vmHolder.rotation.x += (ENERGY ? -0.34 : 0.28) * re - S.kickP * 0.9 + Math.cos(tN * 1.6) * 0.0048 * idleW + Math.sin(2 * ph) * 0.009 * moveAmp + landY * 1.4 * dipS;
      vmHolder.rotation.y += (ENERGY ? 0.16 : 0.22) * re;
      if (f < 0.35) vmHolder.rotation.x -= 0.03 * Math.sin(clamp((f - 0.12) / 0.2) * Math.PI);
      if (ENERGY) {
        setNode('trigger', PROF.triggerPull * (f < 0.04 ? f / 0.04 : 1 - ss(0.08, 0.3, f)));
        S.pulse = Math.max(0, (S.pulse || 0) - dt * 9); const cp = cellPhase();
        const cn = N.cell; if (cn) { cn.n.visible = cp.vis; const d = PROF.axes.cellDir, k = PROF.cellTravel * cp.y; cn.n.position.set(cn.pos.x + d[0] * k, cn.pos.y + d[1] * k, cn.pos.z + d[2] * k); cn.n.rotation.set(cn.rest.x + cp.spin * 0.35, cn.rest.y, cn.rest.z + cp.spin * 0.2); if (cn.mats) for (const m of cn.mats) { m.opacity = cp.alpha; m.transparent = cp.alpha < 0.999; } }
        emis('muzzle', (0.55 + 2.2 * S.pulse) * (0.1 + 0.9 * cp.power)); if (N.muzzle) N.muzzle.n.rotation.z = N.muzzle.rest.z + tNow() * 2.2 + S.shots * 0.9;
        emis('strips', (0.85 + 0.1 * Math.sin(tNow() * 3)) * cp.power * (0.45 + 0.55 * ammo() / PROF.mag) + 0.9 * S.pulse * cp.power);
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
      muzzleWorld(_mw); fx.setFlashLightPos(_mw);
    }
    hud.setHp(state.player.hp); hud.setTonic(S.tonic, CFG.tonicCooldown, state.player.hp);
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
    S.cap = true; S.capEnemies = ENEMY_CAPS.has(name); S.started = true; resume(); const L = getLive(); if (L) L.gameMode = true; state.player.hp = 1e6;
    if (L) for (const m of [L.saint, L.saint2, L.king, L.noonwife]) if (m) L.mod.despawn(m, 'cap');
    const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) step(1 / 60); };
    const stepCamera0 = () => step(1 / 60);
    const place = (kind, d, side = 0, opts = {}) => { const m = toLive(kind, -Math.sin(C.yaw) * d + Math.cos(C.yaw) * side, -Math.cos(C.yaw) * d - Math.sin(C.yaw) * side, { state: 'approach', persistent: true, ...opts }); return m; };
    const aimAt = (m, y) => { const dx = m.pos.x - P.x, dz = m.pos.z - P.z, hy = P.y + 1.62; C.yaw = Math.atan2(-dx, -dz); C.pitch = Math.atan2(m.pos.y + y - hy, Math.hypot(dx, dz)); };
    if (name === 'hip' || name === 'hud' || name === 'flash' || name === 'ads' || name === 'reload') {
      place('hollow_saint', 13, 3); place('hollow_saint', 22, -6); run(1.2);
      if (name === 'ads') { o.setAim(true); run(0.8); }
      if (name === 'flash') { run(0.3); fire(); run(0.022); }
      if (name === 'reload') { for (let i = 0; i < 3; i++) { fire(); run(0.4); } reload(); run(ENERGY ? 0.58 : 1.55); }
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
  function reset() { S.tonic = 0; S.autoReload = 0; landY = landV = minAirVy = 0; wasGrounded = true;
    EN?.reset();
    S.loaded.fill(true); S.cur = 0; S.cd = 0; S.since = 9; S.reload = null;
    S.dead = false; S.ended = false; S.dayT = 0; S.noHurt = 0; S.kills = 0; S.shots = 0;
    state.player.hp = CFG.hp;
    hud.snapHp?.(CFG.hp); hud.setTonic?.(0, CFG.tonicCooldown, CFG.hp); hud.setAmmo(ammo(), 0); hud.overlay(null);
  }
  // Field tonic (Q): heals CFG.tonicHeal, unlimited uses, CFG.tonicCooldown seconds between uses
  function tonic() {
    if (!S.started || S.dead || S.ended || S.paused) return;
    if ((S.tonic || 0) > 0) return;
    if (state.player.hp >= CFG.hp) { hud.toast('Vigour already full', 1.2); return; }
    state.player.hp = Math.min(CFG.hp, state.player.hp + CFG.tonicHeal); S.tonic = CFG.tonicCooldown;
    hud.heal?.(); snd.tonic?.();
  }
  return { S, fire, reload, tonic, reset, update, capture, drawViewmodel, hud, fx, snd, nodes: N, muzzle, get paused() { return S.paused; } };
}
