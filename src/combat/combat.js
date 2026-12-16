import * as THREE from 'three';
import W from './weapons.json';
import { EV } from '../core/events.js';
import { createWorldAdapter } from '../player/worldAdapter.js';
import { DamageSystem, intersectTarget } from './damage.js';
import { createEffects } from './effects.js';
import { loadWeaponModel, procLantern, procGrenade } from './models.js';
import { createLantern } from './lantern.js';
import { createGrenades } from './grenade.js';

/**
 * combat module: weapons, hitscan, damage rules, effects, viewmodel, shade grenades, umbral lantern.
 *
 * PUBLIC API
 *   current ('revolver'|'carbine'|'grenade'|null)  armed  canAim  recentlyFired  adsFovMul  status (UI snapshot)  crosshair (UI snapshot)
 *   fire(id=current)->bool   reload()   equip(id|null)   throwGrenade()->bool   toggleLantern(force)
 *   raycast(origin, dir, range, opts)->{hit, kind:'terrain'|'collider'|'target', point, normal, distance, target, surface}
 *   damage(target, n, src={weapon,silver,charged,point,dir,part})->{applied, noEffect, damage}   (runs the per-target damage rules)
 *   registerDamageRule(kind, fn(info,out)) -> unregister     registerTarget(obj)/unregisterTarget(obj) (extra hittables besides monsters.all)
 *   lanternCone()->{pos,dir,range,halfAngle}|null   inLanternCone(point, margin)   bubbles   shadeAt(point)->bool (bubble OR lantern cone)
 *   revealActive() (carbine rune flash / goggles reveal window for Glarekin)   effects (pooled VFX: impact, decal, darkPuff ...)
 * EVENTS: WEAPON_FIRED, HIT, COMBAT_IMPACT, WEAPON_SWITCH, WEAPON_RELOAD, WEAPON_DRY, RUNE_FLASH, GRENADE_THROWN, SHADE_BUBBLE, GEAR_TOGGLE(lantern)
 */
const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const damp = (c, t, k, dt) => c + (t - c) * (1 - Math.exp(-k * dt));
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const WEAPONS = ['revolver', 'carbine', 'grenade'];
const now = () => performance.now() / 1000;

export default function create(ctx) {
  const { input, scene, camera, bus, state } = ctx;
  const adapter = createWorldAdapter(ctx);
  const effects = createEffects(ctx);
  const dmg = new DamageSystem();
  const grenades = createGrenades(ctx, adapter, effects);
  let lantern = null;
  const inv = state.inventory; inv.mags = inv.mags || {}; const mags = inv.mags; mags.revolver ??= W.revolver.mag; mags.carbine ??= W.carbine.mag; mags.revolverType ??= 'normal';
  const extraTargets = new Set();
  const getPlayer = () => ctx.modules.byName.get('player');
  const getMonsters = () => ctx.modules.byName.get('monsters');

  // ---- weapon models
  const tp = {}, fp = {}; let lanternTP = null, lanternFP = null, grenTP = null, grenFP = null;
  const vm = new THREE.Group(); vm.name = 'viewmodel'; vm.visible = false; scene.add(vm);
  const holder = new THREE.Group(); vm.add(holder);
  const armMat = new THREE.MeshStandardMaterial({ color: 0xa3865a, roughness: 0.9 }), gloveMat = new THREE.MeshStandardMaterial({ color: 0x4b3a2c, roughness: 0.8 });
  const armGeo = new THREE.CapsuleGeometry(0.042, 0.5, 3, 8); armGeo.translate(0, 0.25, 0);
  const mkArm = () => { const g = new THREE.Group(); const m = new THREE.Mesh(armGeo, armMat); const h = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), gloveMat); h.position.y = 0.52; g.add(m, h); vm.add(g); return g; };
  const armR = mkArm(), armL = mkArm();

  // ---- state
  let cur = null, want = null, drawT = 0, switching = false, lastWeapon = 'revolver';
  let fireCd = 0, buffered = 0, bloom = 0, prevLeft = false, lastShotT = -10;
  const rel = { on: false, w: null, t: 0, total: 0, per: false, roundT: 0 };
  let chPrev = false, chT = 0;
  let charge = 0, runeHits = 0, runeT = 0, runeGlow = 0, revealUntil = 0, dryT = 0;
  const vmS = { recoil: 0, rot: 0, lever: 0, cyl: 0, cylT: 0, swayX: 0, swayY: 0, swayVX: 0, swayVY: 0, py: 0, pyaw: 0, sprint: 0, aim: 0, bobT: 0, hammer: 0 };
  const ray = { origin: new THREE.Vector3(), dir: new THREE.Vector3() };
  const shot = new THREE.Vector3(), mpos = new THREE.Vector3(), mdir = new THREE.Vector3(), hp = new THREE.Vector3(), hn = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const right = new THREE.Vector3(), upv = new THREE.Vector3(), throwO = new THREE.Vector3(), throwD = new THREE.Vector3(), lanternO = new THREE.Vector3(), lanternD = new THREE.Vector3();
  const tbuf = [], hits = []; for (let i = 0; i < 24; i++) hits.push({ t: 0, target: null, part: 'body', nx: 0, ny: 1, nz: 0, wm: 1 });
  const info = { weapon: '', base: 0, silver: false, charged: false, part: 'body', partMult: 1, distance: 0, goggles: false, revealed: false, silverVsMul: 1.6, target: null };
  const hitOut = { dist: 0, kind: '', surface: 'soil', target: null, nx: 0, ny: 1, nz: 0 };
  const status = { weapon: null, mag: 0, magCap: 0, reserve: 0, silver: false, reloading: 0, charge: 0, runeHits: 0, runeReady: false, grenades: 0, grenadeCooldown: 0, lantern: false, oil: 0 };
  const crosshair = { spread: 0, visible: false, charge: 0, glow: 0, hitT: -10, hitKind: '' };
  const lastShot = { t: -10, pos: new THREE.Vector3(), loudness: 0, weapon: null };

  const api = {
    name: 'combat', deps: ['player'], effects, bubbles: grenades.bubbles, status, crosshair, lastShot,
    get current() { return cur; }, get weaponDef() { return cur && W[cur]; },
    get armed() { return !!cur && cur !== 'grenade' && drawT > 0.5 && !suppressed(); },
    get canAim() { return !!cur && drawT > 0.7 && !suppressed(); },
    get recentlyFired() { return now() - lastShotT < 1.2; },
    get adsFovMul() { return cur && W[cur].adsFovMul ? W[cur].adsFovMul : 0.85; },
    revealActive() { return now() < revealUntil; },
    lanternCone() { return lantern?.active() || null; },
    inLanternCone(p, m) { return !!lantern?.contains(p, m); },
    shadeAt(p) { return grenades.inBubble(p) || !!lantern?.contains(p, 0); },
    registerDamageRule(kind, fn) { return dmg.registerRule(kind, fn); },
    registerTarget(t) { extraTargets.add(t); }, unregisterTarget(t) { extraTargets.delete(t); },
    toggleLantern(f) { lantern?.toggle(f); },

    equip(id) {
      if (id === cur && !switching) return; if (id && id !== 'grenade' && !W[id]) return;
      if (id === null && cur === null) return; cancelReload(); want = id; switching = true; charge = 0;
    },
    reload() { startReload(); },
    throwGrenade() { return doThrow(); },
    fire(id = cur) { return tryFire(id, true); },

    damage(target, n, src = {}) {
      info.weapon = src.weapon || 'direct'; info.base = n; info.silver = !!src.silver; info.charged = !!src.charged; info.part = src.part || 'body'; info.partMult = src.partMult || 2.5;
      info.distance = 0; info.goggles = !!state.player.gear.goggles; info.revealed = api.revealActive(); info.silverVsMul = W.revolver.silverVsMul;
      const o = dmg.resolve(target, info);
      if (o.pass) return { applied: false, noEffect: o.noEffect, damage: 0 };
      const point = src.point || target.pos; const hit = { damage: o.damage, source: src.source || 'player', weapon: info.weapon, point, dir: src.dir, part: info.part, silver: info.silver, charged: info.charged };
      const hpLeft = dmg.apply(target, o.damage, hit);
      bus.emit(EV.HIT, { targetId: target.id, weapon: info.weapon, damage: o.damage, point, kind: target.kind, part: info.part, noEffect: false, killed: hpLeft != null && hpLeft <= 0 });
      return { applied: true, noEffect: false, damage: o.damage };
    },

    /** Non-damaging world+target ray (used by tools, AI line-of-fire, photos). */
    raycast(origin, dir, range = 100, opts = {}) {
      const r = castRay(origin, dir, range, opts.targets !== false);
      const out = { hit: r.kind !== '', kind: r.kind, distance: r.dist, point: new THREE.Vector3(origin.x + dir.x * r.dist, origin.y + dir.y * r.dist, origin.z + dir.z * r.dist), normal: new THREE.Vector3(r.nx, r.ny, r.nz), target: r.target, surface: r.surface };
      return out;
    },

    async init() {
      const defs = [['revolver', 'brass_revolver'], ['carbine', 'rune_carbine']];
      for (const [id, asset] of defs) { tp[id] = await loadWeaponModel(ctx, id, asset); fp[id] = await loadWeaponModel(ctx, id, asset); tp[id].root.visible = false; fp[id].root.visible = false; holder.add(fp[id].root); fp[id].root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; o.renderOrder = 5; } }); }
      lanternTP = procLantern(); lanternFP = procLantern(); grenTP = procGrenade(); grenFP = procGrenade(); lanternTP.root.visible = lanternFP.root.visible = false; grenTP.visible = grenFP.visible = false;
      holder.add(grenFP); vm.add(lanternFP.root); lanternFP.root.traverse((o) => { o.frustumCulled = false; });
      lantern = createLantern(ctx, null);
      const p = getPlayer(); const sock = p?.sockets;
      if (sock?.handR) { for (const id in tp) sock.handR.add(tp[id].root); sock.handR.add(grenTP); }
      if (sock?.handL) { sock.handL.add(lanternTP.root); lanternTP.root.rotation.x = -Math.PI / 2; lanternTP.root.position.set(0, 0.05, 0.02); }
      const saved = state.player.weapon; cur = saved === undefined ? 'revolver' : saved; drawT = cur ? 1 : 0; if (cur) lastWeapon = cur; state.player.weapon = cur;
      lantern.toggle(false); if (state.player.gear.lantern) { state.player.gear.lantern = false; lantern.toggle(true); }
      if (cur) bus.emit(EV.WEAPON_SWITCH, { weapon: cur });
    },

    update(dt) {
      const p = getPlayer(); if (!p) return;
      const left = input.mouse.left, right = input.mouse.right;
      const active = !p.dead && !p.frozen && input.locked;
      const camUp = !!p.gear.camera;
      fireCd = Math.max(0, fireCd - dt); dryT = Math.max(0, dryT - dt);
      bloom = Math.max(0, bloom - dt * 2.2); const nowT = now();
      runeT += dt; if (runeHits > 0 && runeT > (W.carbine.chainWindow)) runeHits = 0;
      // ---- switching
      if (switching) {
        drawT = Math.max(0, drawT - dt * 7.5);
        if (drawT <= 0) { cur = want; want = null; switching = false; if (cur) lastWeapon = cur; state.player.weapon = cur; bus.emit(EV.WEAPON_SWITCH, { weapon: cur }); }
      } else if (cur) drawT = Math.min(1, drawT + dt * 5.5);
      if (active) {
        for (let i = 1; i <= 3; i++) if (input.wasPressed('weapon' + i)) { const id = WEAPONS[i - 1]; if (cur === id && !switching) api.equip(null); else api.equip(id); }
        if (input.wasPressed('weapon4') || input.wasPressed('lantern')) lantern.toggle();
        if (input.wasPressed('holster')) api.equip(cur ? null : lastWeapon);
        if (input.wasPressed('reload')) startReload();
        if (input.wasPressed('grenade')) doThrow();
        if (input.wasPressed('ammoType')) toggleAmmo();
        if (input.mouse.wheel !== 0 && !camUp) { const i = WEAPONS.indexOf(cur ?? lastWeapon); api.equip(WEAPONS[(i + (input.mouse.wheel > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length]); }
      }
      // ---- fire / charge
      const shooting = active && !camUp && !switching && cur && drawT > 0.7;
      const pressed = left && !prevLeft; if (pressed && shooting) buffered = 0.16; buffered = Math.max(0, buffered - dt);
      if (shooting) {
        if (cur === 'revolver') { if (buffered > 0 && fireCd <= 0 && !(rel.on)) { if (tryFire('revolver')) buffered = 0; } }
        else if (cur === 'carbine') {
          const ready = runeHits >= W.carbine.chainHits;
          if (ready && left) { charge = Math.min(1, charge + dt / W.carbine.chargeHold); }
          else if (ready && !left && charge > 0 && prevLeft) { if (fireCd <= 0) { tryFire('carbine', false, charge >= 1); } charge = 0; }
          else if (!ready) { charge = 0; if (buffered > 0 && fireCd <= 0) { if (rel.on && rel.w === 'carbine') cancelReload(); if (tryFire('carbine')) buffered = 0; } }
          else charge = 0;
        } else if (cur === 'grenade') {
          if (buffered > 0 && grenades.ready) { if (doThrow()) buffered = 0; }
        }
      } else charge = 0;
      prevLeft = left;
      { const chOn = charge > 0; if (chOn || chPrev) { chT -= dt; if (chOn !== chPrev || chT <= 0) { chT = 0.08; bus.emit(EV.WEAPON_CHARGE, { weapon: 'carbine', on: chOn, level: charge }); } chPrev = chOn; } }
      // ---- reload tick
      if (rel.on) {
        rel.t += dt;
        if (rel.per) { rel.roundT += dt; if (rel.roundT >= W.carbine.reloadPerRound) { rel.roundT = 0; if (reserve('carbine') > 0 && mags.carbine < W.carbine.mag) { mags.carbine++; inv.carbineAmmo--; bus.emit(EV.WEAPON_RELOAD, { weapon: 'carbine', phase: 'round', mag: mags.carbine }); } if (mags.carbine >= W.carbine.mag || reserve('carbine') <= 0) finishReload(); } }
        else if (rel.t >= rel.total) finishReload();
      }
      // rune glow / dry auto-reload
      const ready = runeHits >= W.carbine.chainHits; const gt = ready ? 0.55 + 0.45 * charge : Math.min(0.5, runeHits / W.carbine.chainHits * 0.5);
      runeGlow = damp(runeGlow, gt + (nowT < revealUntil ? 0.5 : 0), 10, dt);
      const runeMats = [tp.carbine?.runeMats, fp.carbine?.runeMats]; for (const ms of runeMats) if (ms) for (const m of ms) m.emissiveIntensity = 0.25 + runeGlow * 3.2;
      // ---- lantern + grenades
      lanternPose(p); lantern.update(dt, lanternO, lanternD);
      grenades.update(dt);
      const gAim = cur === 'grenade' && drawT > 0.7 && !suppressed() && right && active;
      if (gAim) { throwPose(p); grenades.showPreview(throwO, throwD, p.motor.vel, true); } else grenades.showPreview(throwO, throwD, null, false);
      effects.update(dt);
      // ---- ui snapshots
      refreshStatus(p, right);
    },

    lateUpdate(dt) {
      const p = getPlayer(); if (!p) return;
      updateViewmodel(p, dt);
    },
    onQuality(s) { effects.setQuality(s); },
    dispose() { effects.dispose(); grenades.dispose(); lantern?.dispose(); vm.removeFromParent(); },
  };

  // ------------------------------------------------------------------ helpers
  function suppressed() { const p = getPlayer(); return !!p?.gear.camera || !!p?.dead; }
  function reserve(w) { return w === 'revolver' ? (mags.revolverType === 'silver' ? inv.silver | 0 : inv.revolverAmmo | 0) : inv.carbineAmmo | 0; }
  function takeReserve(w, n) { if (w === 'revolver') { if (mags.revolverType === 'silver') inv.silver -= n; else inv.revolverAmmo -= n; } else inv.carbineAmmo -= n; }
  function refreshStatus(p, aimDown) {
    status.weapon = cur; const w = cur && W[cur]; status.magCap = w?.mag || 0; status.mag = cur === 'revolver' ? mags.revolver : cur === 'carbine' ? mags.carbine : 0; status.reserve = cur === 'revolver' || cur === 'carbine' ? reserve(cur) : 0;
    status.silver = mags.revolverType === 'silver'; status.reloading = rel.on ? Math.min(1, rel.t / (rel.total || 1)) : 0; status.charge = charge; status.runeHits = runeHits; status.runeReady = runeHits >= W.carbine.chainHits;
    status.grenades = inv.shadeGrenades | 0; status.grenadeCooldown = grenades.cooldown; status.lantern = !!lantern?.on; status.oil = inv.oil;
    crosshair.visible = api.armed || (cur === 'grenade' && drawT > 0.7); crosshair.spread = cur && cur !== 'grenade' ? spreadAngle(cur) : 0.01; crosshair.charge = charge; crosshair.glow = runeGlow;
  }
  function spreadAngle(id) {
    const d = W[id], p = getPlayer(); const ads = p.aiming;
    let a = d.spreadDeg * D2R * (ads ? d.adsMul : d.hipMul);
    a *= 1 + clamp(p.speed / 6, 0, 1) * 0.9; if (p.crouching) a *= 0.75; if (!p.onGround) a *= 2.6;
    a *= 1 + bloom * 1.6; const dl = p.dreadMeter.level; a *= 1 + (dl > 0.66 ? (dl - 0.66) / 0.34 * 1.6 : 0) + dl * 0.2;
    return a;
  }
  function toggleAmmo() {
    if (cur !== 'revolver' || rel.on) return; const to = mags.revolverType === 'silver' ? 'normal' : 'silver';
    if (to === 'silver' && (inv.silver | 0) <= 0) { bus.emit(EV.TOAST, { text: 'No silver rounds.', ms: 1500 }); return; }
    // unload to the matching reserve, then reload with the new type
    if (mags.revolverType === 'silver') inv.silver += mags.revolver; else inv.revolverAmmo += mags.revolver; mags.revolver = 0; mags.revolverType = to; startReload();
    bus.emit(EV.TOAST, { text: to === 'silver' ? 'Silver rounds.' : 'Standard rounds.', ms: 1200 });
  }
  function startReload() {
    if (rel.on || (cur !== 'revolver' && cur !== 'carbine') || switching || suppressed()) return; const d = W[cur], mag = cur === 'revolver' ? mags.revolver : mags.carbine;
    if (mag >= d.mag || reserve(cur) <= 0) return;
    rel.on = true; rel.w = cur; rel.t = 0; rel.roundT = 0; rel.per = cur === 'carbine'; rel.total = cur === 'revolver' ? d.reload : 99; charge = 0;
    bus.emit(EV.WEAPON_RELOAD, { weapon: cur, phase: 'start', mag });
  }
  function finishReload() {
    if (rel.w === 'revolver') { const take = Math.min(W.revolver.mag - mags.revolver, reserve('revolver')); mags.revolver += take; takeReserve('revolver', take); }
    bus.emit(EV.WEAPON_RELOAD, { weapon: rel.w, phase: 'end', mag: rel.w === 'revolver' ? mags.revolver : mags.carbine }); rel.on = false; rel.w = null;
  }
  function cancelReload() { if (!rel.on) return; bus.emit(EV.WEAPON_RELOAD, { weapon: rel.w, phase: 'cancel', mag: rel.w === 'revolver' ? mags.revolver : mags.carbine }); rel.on = false; rel.w = null; }

  // ---- world / target casting ------------------------------------------------
  function gatherTargets() {
    tbuf.length = 0; const m = getMonsters(); const all = m?.all;
    if (all) { if (all.values && !Array.isArray(all)) { for (const t of all.values()) tbuf.push(t); } else for (let i = 0; i < all.length; i++) tbuf.push(all[i]); }
    for (const t of extraTargets) tbuf.push(t); return tbuf;
  }
  const _io = { part: 'body', nx: 0, ny: 1, nz: 0, weakMult: 1 };
  /** Nearest blocker (terrain/collider) distance & surface info into hitOut; returns distance or Infinity. */
  function worldBlock(o, d, range) {
    let best = Infinity; hitOut.kind = ''; hitOut.target = null;
    const tt = adapter.rayTerrain(o.x, o.y, o.z, d.x, d.y, d.z, range);
    if (tt >= 0) { best = tt; hitOut.kind = 'terrain'; hp.set(o.x + d.x * tt, 0, o.z + d.z * tt); adapter.normal(hp.x, hp.z, hn); hitOut.nx = hn.x; hitOut.ny = hn.y; hitOut.nz = hn.z; hitOut.surface = adapter.region(hp.x, hp.z) === 'ridge' ? 'chalk' : 'soil'; }
    const tc = adapter.rayColliders(o.x, o.y, o.z, d.x, d.y, d.z, Math.min(range, best));
    if (tc >= 0 && tc < best) {
      best = tc; hitOut.kind = 'collider'; hitOut.nx = adapter.hit.nx; hitOut.ny = adapter.hit.ny; hitOut.nz = adapter.hit.nz;
      const c = adapter.hit.collider; const s = String(c?.surface || c?.material || c?.type || c?.kind || '').toLowerCase();
      hitOut.surface = /chalk|bone|cliff/.test(s) ? 'chalk' : /wood|birch|tree|cart/.test(s) ? 'wood' : 'stone';
    }
    hitOut.dist = best; return best;
  }
  function castRay(o, d, range, useTargets) {
    const b = worldBlock(o, d, range); let bt = b, bk = hitOut.kind, bs = hitOut.surface, bn = [hitOut.nx, hitOut.ny, hitOut.nz], btarget = null;
    if (useTargets) {
      const list = gatherTargets();
      for (let i = 0; i < list.length; i++) { const t = list[i]; if (!t || t.dead) continue; const r = intersectTarget(t, o.x, o.y, o.z, d.x, d.y, d.z, Math.min(range, bt), _io); if (r >= 0 && r < bt) { bt = r; bk = 'target'; btarget = t; bn = [_io.nx, _io.ny, _io.nz]; bs = 'ash'; } }
    }
    hitOut.dist = bt === Infinity ? range : bt; hitOut.kind = bt === Infinity ? '' : bk; hitOut.surface = bs; hitOut.target = btarget; hitOut.nx = bn[0]; hitOut.ny = bn[1]; hitOut.nz = bn[2]; return hitOut;
  }

  // ---- firing -----------------------------------------------------------------
  const _sp = new THREE.Vector3();
  function tryFire(id, force, chargedFlag) {
    const p = getPlayer(); if (!p || (id !== 'revolver' && id !== 'carbine') || fireCd > 0 || p.dead) return false; const d = W[id];
    if (rel.on && !(id === 'carbine' && rel.w === 'carbine')) return false; if (rel.on) cancelReload();
    const mag = id === 'revolver' ? mags.revolver : mags.carbine;
    if (mag <= 0) { if (dryT <= 0) { dryT = 0.35; bus.emit(EV.WEAPON_DRY, { weapon: id }); } if (reserve(id) > 0) startReload(); return false; }
    if (id === 'revolver') mags.revolver--; else mags.carbine--;
    const charged = id === 'carbine' && (chargedFlag === true); const silver = id === 'revolver' && mags.revolverType === 'silver';
    fireCd = id === 'carbine' && charged ? 1 / d.rof * 1.3 : 1 / d.rof; lastShotT = now();
    p.aimRay(ray); const spread = spreadAngle(id); bloom = Math.min(1, bloom + d.bloom);
    // random direction inside a cone around the aim dir
    right.crossVectors(ray.dir, tmp.set(0, 1, 0)); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize(); upv.crossVectors(right, ray.dir).normalize();
    const ang = spread * Math.sqrt(Math.random()), rot = Math.random() * Math.PI * 2; shot.copy(ray.dir).addScaledVector(right, Math.cos(rot) * Math.tan(ang)).addScaledVector(upv, Math.sin(rot) * Math.tan(ang)).normalize();
    muzzleWorld(p, id, mpos);
    // hits
    let endT = d.range, hitKind = '', killed = false, hitCount = 0, anyEffect = false;
    const blockT = worldBlock(ray.origin, shot, d.range); let stop = Math.min(d.range, blockT); const bkind = hitOut.kind, bsurf = hitOut.surface, bnx = hitOut.nx, bny = hitOut.ny, bnz = hitOut.nz;
    let n = 0; const list = gatherTargets();
    for (let i = 0; i < list.length && n < hits.length; i++) {
      const t = list[i]; if (!t || t.dead || !t.pos) continue; const r = intersectTarget(t, ray.origin.x, ray.origin.y, ray.origin.z, shot.x, shot.y, shot.z, stop, _io);
      if (r >= 0) { const h = hits[n++]; h.t = r; h.target = t; h.part = _io.part; h.nx = _io.nx; h.ny = _io.ny; h.nz = _io.nz; h.wm = _io.weakMult; }
    }
    for (let i = 1; i < n; i++) { const h = hits[i]; let j = i - 1; while (j >= 0 && hits[j].t > h.t) { const a = hits[j + 1]; hits[j + 1] = hits[j]; hits[j] = a; j--; } }
    const base = charged ? d.chargedDamage : (silver ? d.silverDamage : d.damage); const pierce = charged ? d.pierce : 1; let impactDone = false;
    const goggles = !!state.player.gear.goggles, revealed = api.revealActive();
    for (let i = 0; i < n; i++) {
      const h = hits[i]; if (h.t > stop) break;
      info.weapon = id; info.base = base; info.silver = silver; info.charged = charged; info.part = h.part; info.partMult = h.wm; info.distance = h.t; info.goggles = goggles; info.revealed = revealed; info.silverVsMul = W.revolver.silverVsMul;
      const o = dmg.resolve(h.target, info);
      hp.set(ray.origin.x + shot.x * h.t, ray.origin.y + shot.y * h.t, ray.origin.z + shot.z * h.t);
      if (o.pass) { if (o.noEffect) { bus.emit(EV.HIT, { targetId: h.target.id, weapon: id, damage: 0, point: hp.clone(), kind: h.target.kind, part: h.part, noEffect: true, killed: false }); crosshair.hitT = now(); crosshair.hitKind = 'noeffect'; } continue; }
      hn.set(h.nx, h.ny, h.nz);
      const hit = { damage: o.damage, source: 'player', weapon: id, point: hp.clone(), dir: shot.clone(), part: h.part, silver, charged, distance: h.t };
      const left = dmg.apply(h.target, o.damage, hit); const dead = left != null && left <= 0; killed = killed || dead; hitCount++; anyEffect = true;
      effects.impact(hp, hn, 'ash', charged ? 1.6 : 1); bus.emit(EV.COMBAT_IMPACT, { point: hp.clone(), normal: hn.clone(), surface: 'flesh', targetId: h.target.id });
      bus.emit(EV.HIT, { targetId: h.target.id, weapon: id, damage: o.damage, point: hp.clone(), kind: h.target.kind, part: h.part, noEffect: false, killed: dead, charged, silver });
      crosshair.hitT = now(); crosshair.hitKind = dead ? 'kill' : (h.part === 'weak' ? 'weak' : 'hit'); impactDone = true; endT = h.t;
      if (hitCount >= pierce) { stop = h.t; break; }
    }
    if (hitCount === 0 && bkind && blockT <= d.range) { // world impact
      endT = blockT; hp.set(ray.origin.x + shot.x * blockT, ray.origin.y + shot.y * blockT, ray.origin.z + shot.z * blockT); hn.set(bnx, bny, bnz);
      effects.impact(hp, hn, bsurf, charged ? 1.3 : 1); effects.decal(hp, hn, bsurf, charged ? 0.22 : 0.15);
      bus.emit(EV.COMBAT_IMPACT, { point: hp.clone(), normal: hn.clone(), surface: bsurf, targetId: null });
    } else if (hitCount > 0) endT = Math.max(endT, hitCount ? endT : 0);
    else endT = d.range;
    // rune chain
    if (id === 'carbine') { if (charged) runeHits = 0; else if (anyEffect) { runeHits = Math.min(W.carbine.chainHits + 2, runeHits + 1); runeT = 0; } else runeHits = 0;
      const secs = charged ? d.chargedRevealSecs : d.revealSecs; revealUntil = Math.max(revealUntil, now() + secs);
      bus.emit(EV.RUNE_FLASH, { position: mpos.clone(), until: revealUntil, radius: charged ? 45 : 30 }); effects.runeBurst(mpos, charged ? 18 : 8); }
    // visuals
    mdir.copy(shot); tmp2.set(ray.origin.x + shot.x * endT, ray.origin.y + shot.y * endT, ray.origin.z + shot.z * endT);
    mdir.copy(tmp2).sub(mpos); if (mdir.lengthSq() > 1e-4) mdir.normalize(); else mdir.copy(shot);
    effects.tracer(mpos, tmp2, charged ? '#9ffff4' : d.tracer, d.tracerSpeed, charged ? 24 : 14);
    effects.muzzleFlash(mpos, mdir.copy(shot), id === 'carbine' ? 0x8ff6ec : 0xffd08a, charged ? 1.6 : 1, charged ? 1.5 : 1);
    effects.muzzleSmoke(mpos, shot, id === 'carbine' ? 6 : 5, id === 'carbine');
    // recoil
    const ads = p.aiming ? 0.62 : 1, rc = d.recoil * 1; const rp = d.recoil.pitch * ads * (charged ? 1.8 : 1) * (0.85 + Math.random() * 0.3), ry = d.recoil.yaw * ads * (Math.random() * 2 - 1);
    p.kick(rp, ry); p.pitch += rp * 0.25; p.addTrauma(d.recoil.shake * (charged ? 1.6 : 1) * (p.aiming ? 0.6 : 1));
    vmS.recoil = Math.min(1.4, vmS.recoil + (charged ? 1.5 : 1)); vmS.rot = Math.min(1.5, vmS.rot + 1); vmS.cylT += Math.PI / 3; vmS.lever = 1; vmS.hammer = 1;
    // sound hooks + noise
    p.noise = d.loudness; lastShot.t = lastShotT; lastShot.pos.copy(p.pos); lastShot.loudness = d.loudness; lastShot.weapon = id;
    bus.emit(EV.WEAPON_FIRED, { weapon: id, origin: mpos.clone(), dir: shot.clone(), charged, silver, loudness: d.loudness, hit: hitCount > 0 });
    if (mag - 1 <= 0 && reserve(id) > 0 && id === 'revolver') { /* auto reload happens on next press (dry) */ }
    return true;
  }

  function muzzleWorld(p, id, out) {
    const useFP = p.rig.blend < 0.5; const m = useFP ? fp[id]?.muzzle : tp[id]?.muzzle;
    if (m) { m.updateWorldMatrix(true, false); return m.getWorldPosition(out); }
    return out.copy(ray.origin).addScaledVector(ray.dir, 0.6);
  }

  // ---- grenades / lantern pose --------------------------------------------------
  function throwPose(p) {
    p.aimRay(ray); p.eyePos(throwO); throwO.addScaledVector(ray.dir, 0.55); p.rig.fwd; // origin slightly ahead of the head, toward the aim point
    right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)); throwO.addScaledVector(right, 0.25); throwD.copy(ray.dir);
  }
  function doThrow() {
    const p = getPlayer(); if (!p || p.dead || suppressed() || (input && !input.locked && false)) return false; throwPose(p);
    const ok = grenades.throw(throwO, throwD, p.motor.vel); if (ok) { vmS.recoil = Math.min(1.4, vmS.recoil + 0.8); p.addTrauma(0.05); } else if (grenades.count() <= 0) bus.emit(EV.TOAST, { text: 'No shade grenades.', ms: 1400 }); else if (grenades.cooldown > 0) bus.emit(EV.TOAST, { text: `Shade grenade recharging (${Math.ceil(grenades.cooldown)} s)`, ms: 1200 });
    return ok;
  }
  function lanternPose(p) {
    p.eyePos(lanternO); lanternO.y -= 0.3; right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)); lanternO.addScaledVector(right, -0.28);
    p.aimRay(ray); lanternD.copy(ray.dir); lanternD.y = clamp(lanternD.y, -0.55, 0.55); lanternD.normalize();
  }

  // ---- viewmodel ---------------------------------------------------------------
  const POSES = { // camera-space [x,y,z] hip & ads; weapon model rotated PI about Y so barrel points -Z
    revolver: { hip: [0.15, -0.16, -0.36], ads: [0.0, -0.062, -0.3], sprint: [0.12, -0.26, -0.25] },
    carbine: { hip: [0.17, -0.19, -0.3], ads: [0.0, -0.068, -0.2], sprint: [0.12, -0.3, -0.24] },
    grenade: { hip: [0.18, -0.2, -0.4], ads: [0.1, -0.16, -0.38], sprint: [0.15, -0.3, -0.3] },
  };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _y = new THREE.Vector3(0, 1, 0), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _g = new THREE.Vector3(), _hq = new THREE.Quaternion();
  function orientArm(arm, from, to) { _a.copy(to).sub(from); const l = _a.length(); if (l < 1e-4) return; arm.position.copy(from); arm.quaternion.setFromUnitVectors(_y, _a.multiplyScalar(1 / l)); arm.scale.set(1, l / 0.52, 1); }

  function updateViewmodel(p, dt) {
    const showFP = p.rig.blend < 0.4 && !p.dead;
    // third person weapon visibility
    const showTP = !showFP && !suppressed() && drawT > 0.2;
    for (const id in tp) tp[id].root.visible = showTP && cur === id; grenTP.visible = showTP && cur === 'grenade'; lanternTP.root.visible = lantern?.on && p.rig.blend > 0.05;
    // fp weapon visibility
    for (const id in fp) fp[id].root.visible = showFP && cur === id && !suppressed(); grenFP.visible = showFP && cur === 'grenade' && !suppressed();
    const haveW = showFP && cur && !suppressed(); lanternFP.root.visible = showFP && !!lantern?.on && (cur !== 'carbine' || vmS.aim < 0.3);
    vm.visible = showFP && (haveW || lanternFP.root.visible); armR.visible = armL.visible = haveW;
    // always integrate springs
    const yawD = angDiff(vmS.pyaw, p.yaw) / Math.max(dt, 1e-3), pitchD = (p.pitch - vmS.py) / Math.max(dt, 1e-3); vmS.pyaw = p.yaw; vmS.py = p.pitch;
    vmS.swayVX += ((-clamp(yawD, -8, 8) * 0.0045 - vmS.swayX) * 90 - vmS.swayVX * 11) * dt; vmS.swayX += vmS.swayVX * dt;
    vmS.swayVY += ((clamp(pitchD, -8, 8) * 0.0045 - vmS.swayY) * 90 - vmS.swayVY * 11) * dt; vmS.swayY += vmS.swayVY * dt;
    vmS.recoil *= Math.exp(-11 * dt); vmS.rot *= Math.exp(-9 * dt); vmS.lever = Math.max(0, vmS.lever - dt * 2.4); vmS.hammer = Math.max(0, vmS.hammer - dt * 3.5);
    vmS.cyl += (vmS.cylT - vmS.cyl) * (1 - Math.exp(-18 * dt));
    vmS.aim = damp(vmS.aim, p.aiming ? 1 : 0, 14, dt); vmS.sprint = damp(vmS.sprint, p.sprinting && !p.aiming ? 1 : 0, 9, dt);
    const spd = Math.min(1, p.speed / 6) * (p.onGround ? 1 : 0); vmS.bobT = p.motor.phase;
    if (!showFP && !(tp.revolver || tp.carbine)) return;
    // ---- TP weapon small recoil via socket not needed. FP pose:
    if (!vm.visible) return;
    camera.updateMatrixWorld(); vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion);
    const id = cur === 'grenade' ? 'grenade' : cur; const P = POSES[id] || POSES.revolver; const a = vmS.aim, s = vmS.sprint;
    const hipK = 1 - a;
    let x = P.hip[0] * hipK + P.ads[0] * a, y = P.hip[1] * hipK + P.ads[1] * a, z = P.hip[2] * hipK + P.ads[2] * a;
    x += (P.sprint[0] - x) * s; y += (P.sprint[1] - y) * s; z += (P.sprint[2] - z) * s;
    const bobK = (1 - a * 0.85) * spd; x += Math.sin(vmS.bobT) * 0.006 * bobK; y += Math.cos(2 * vmS.bobT) * 0.007 * bobK;
    x += vmS.swayX * (1 - a * 0.7); y += vmS.swayY * (1 - a * 0.7) + (1 - drawT) * -0.28 + Math.sin(performance.now() * 0.0013) * 0.0009;
    z += vmS.recoil * (W[id]?.recoil?.kickBack || 0.04);
    // reload pose
    let rx = vmS.rot * -0.12 + s * 0.55 * 0 + vmS.swayY * 1.4, ry = vmS.swayX * 1.6, rz = 0;
    if (rel.on && rel.w === cur) {
      const u = rel.per ? Math.min(1, rel.t / 0.5) * (rel.roundT < 0.18 ? 1 : 0.7) : Math.min(1, Math.min(rel.t / 0.35, (rel.total - rel.t) / 0.35)); const k = clamp(u, 0, 1);
      if (cur === 'revolver') { y -= 0.07 * k; x -= 0.07 * k; rz += -0.7 * k; rx += 0.35 * k; vmS.cylT += dt * 6 * k; }
      else { y -= 0.05 * k; x -= 0.03 * k; rz += -0.4 * k; rx += 0.15 * k + Math.sin(rel.roundT / W.carbine.reloadPerRound * Math.PI) * 0.12; }
    }
    rx += s * 0.5; rz += s * -0.35; ry += s * 0.25;
    // charge shake
    if (charge > 0.05) { x += (Math.random() - 0.5) * 0.002 * charge; y += (Math.random() - 0.5) * 0.002 * charge; }
    holder.position.set(x, y, z); _e.set(rx, Math.PI + ry, rz); holder.quaternion.setFromEuler(_e);
    // weapon part animation
    const f = fp[cur]; if (f) {
      if (f.parts.cylinder) f.parts.cylinder.rotation.z = vmS.cyl; if (f.parts.hammer) f.parts.hammer.rotation.x = -vmS.hammer * 0.7;
      if (f.parts.lever) { const lv = vmS.lever; f.parts.lever.rotation.x = Math.sin(Math.min(1, (1 - lv) * 1.6) * Math.PI) * 0.95 * (lv > 0 ? 1 : 0); }
    }
    // arms: shoulder anchors (camera space) -> grip points
    const w = fp[cur];
    if (haveW) {
      _g.set(0, -0.01, -0.02).applyQuaternion(holder.quaternion).add(holder.position); _b.set(0.3, -0.42, 0.12); orientArm(armR, _b, _g);
      if (cur === 'carbine' && w) { _g.copy(w.foregrip).applyQuaternion(holder.quaternion).add(holder.position); _b.set(-0.28, -0.42, 0.1); orientArm(armL, _b, _g); }
      else if (cur === 'revolver') { _g.set(0.015, -0.055, -0.02).applyQuaternion(holder.quaternion).add(holder.position); _b.set(-0.26, -0.42, 0.1); orientArm(armL, _b, _g); }
      else { _g.set(-0.2, -0.22, -0.28); _b.set(-0.3, -0.42, 0.1); orientArm(armL, _b, _g); }
    }
    if (lanternFP.root.visible) { const t = performance.now() * 0.001; lanternFP.root.position.set(-0.3 + vmS.swayX * 2, -0.3 + Math.sin(t * 1.7) * 0.004, -0.45); lanternFP.root.rotation.set(Math.sin(t * 1.3) * 0.05 + vmS.swayY * 2, 0, Math.sin(t * 1.1) * 0.05); }
  }

  return api;
}
