import * as THREE from 'three';
import { setState } from '../core/state.js';
import { createEnv } from './env.js';
import { createModels } from './models.js';
import { E } from './events.js';
import { raySphere, clamp, D2R, TAU, mulberry32 } from './util.js';
import { Noonwife, NoonwifeDirector, WheatTrail } from './noonwife.js';
import { HollowSaint, SaintDirector } from './hollowSaint.js';
import { Glarekin, GlarekinDirector } from './glarekin.js';
import { KingInYellow, KingDirector } from './king.js';
import { YourShadow, ShadowHook } from './ownShadow.js';
import { EchoStag, StagDirector } from './echoStag.js';

/**
 * monsters module (docs/TECH.md s5). Spawn director + perception + state machines + pooling + throttled update + LOD.
 *
 * PUBLIC API (properties of the returned module):
 *   spawn(kind, pos, opts) -> monster      despawn(monsterOrId, reason)        all (live Array)        byId(id)
 *   registerKind(kind, {create(svc,opts)->Monster, alwaysTick?})     kinds (Map)
 *   raycast(origin, dir, range) -> {monster,id,kind,point,distance,weak,noEffect,passThrough}|null   (skips unhittable: invisible Glarekin, King, shadow)
 *   applyHit(hit|id, damage, {weapon,point,silver,weak}) -> {applied,noEffect,killed,weak}      damageRule(targetId, dmg, info) -> {damage,noEffect,passThrough}|null
 *   photoQuery(camera?) -> ids[] in frustum that a photo reveals     photoReveal(on:boolean) -> ids[]  (call true, render, call false)
 *   answerRiddle(answerIdOrText) -> bool       wheatDisturbers (Array of {x,z,radius,dx,dz,strength,trail,line}) for the wheat shader
 *   features {echoStag:false}   setRng(fn)   debug {...}   directors {noonwife,saints,glarekin,king,stag}
 * EVENTS emitted (names in core/events.js): monster:spawn/despawn/state/spotted/hunting/frozen/vanished/sound/echo, riddle:start/answer/end,
 *   monster:offering, shadow:lost, shadow:approached.  EVENTS consumed: sun:band, time:truenoon, combat:hit, combat:fired, camera:photo,
 *   riddle:choose, shade:bubble, finale:shadow, king:perform, player:footstep, player:died, yellow:tier.
 * Writes: state.flags.shadowLost, flags.noonwifeSolved/Seen/Truce/LastRiddle, inventory.silver/haloShards, ctx.timeScale (0.25 during a riddle, else 1).
 */
export default function create(ctx) {
  const { bus, state, scene, camera } = ctx;
  const env = createEnv(ctx); const models = createModels(ctx);
  const list = [], saints = [], pending = [], kinds = new Map(); let idc = 1;
  const rngBox = { fn: Math.random }; const rng = () => rngBox.fn();
  const features = { echoStag: false }; const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
  const wheatDisturbers = [];
  const group = new THREE.Group(); group.name = 'monsters_fx'; let trail = null;
  const fc = {
    t: 0, dt: 0, hour: 8, day: 1, dayIndex: 1, totalHours: 8, W: 0, band: 'calm', S: 0, pp: new THREE.Vector3(), pe: new THREE.Vector3(), pvx: 0, pvz: 0, pspeed: 0, noise: 0, pExposure: 1, pLit: true, pShade: false,
    camPos: new THREE.Vector3(), camFwd: new THREE.Vector3(0, 0, -1), frustum: new THREE.Frustum(), _projMat: new THREE.Matrix4(), hasFrustum: false,
    goggles: false, fieldCamera: false, tier: 0, dread: 0, aiming: false, runeFlash: 0, glare: 0, region: 'steppe', playerYaw: 0,
  };
  let dayCount = state.time.day | 0 || 1, lastHour = state.time.hour, lastPx = null, lastPz = 0, gunT = 99, runeUntil = 0, simT = 0, ruleTimer = 0, ruleOk = false;
  const offs = []; let debris = null; let directors = {}; let shadowHook = null; let shadowEnt = null;

  const svc = {
    ctx, env, models, bus, scene, rng, list, saints, tmpV, tmpV2, nextId: () => (ctx.nextId ? ctx.nextId() : idc++),
    api: null,
    spawn: (kind, pos, opts) => api.spawn(kind, pos, opts), despawn: (m, r) => api.despawn(m, r),
    sound(m, name, gain = 1) { bus.emit(E.SOUND, { id: m.id, kind: m.kind, sound: name, position: m.pos.clone(), gain }); },
    shatter(pos) { debris?.burst(pos); },
  };

  // ------------------------------------------------------------------ kinds
  const reg = (kind, ctor, extra = {}) => kinds.set(kind, { create: (s, o) => new ctor(s, o), ...extra });
  reg('noonwife', Noonwife); reg('hollow_saint', HollowSaint); reg('glarekin', Glarekin); reg('king_in_yellow', KingInYellow); reg('your_shadow', YourShadow); reg('echo_stag', EchoStag);

  // ------------------------------------------------------------------ debris (shattered saints; stone, never gore)
  class Debris {
    constructor() { this.geo = new THREE.BoxGeometry(0.18, 0.14, 0.12); this.mat = new THREE.MeshStandardMaterial({ color: 0xe0dccb, roughness: 0.92 }); this.items = []; for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(this.geo, this.mat); m.visible = false; m.castShadow = true; group.add(m); this.items.push({ m, v: new THREE.Vector3(), life: 0, spin: new THREE.Vector3() }); } }
    burst(pos) { let n = 0; for (const it of this.items) { if (it.life > 0) continue; it.life = 1.8 + Math.random(); it.m.visible = true; it.m.position.set(pos.x + (Math.random() - 0.5) * 0.8, pos.y + 0.4 + Math.random() * 1.8, pos.z + (Math.random() - 0.5) * 0.8); it.m.scale.setScalar(0.6 + Math.random() * 1.6); it.v.set((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4); it.spin.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); if (++n >= 14) break; } }
    update(dt) { for (const it of this.items) { if (it.life <= 0) continue; it.life -= dt; it.v.y -= 14 * dt; it.m.position.addScaledVector(it.v, dt); const g = env.ground(it.m.position.x, it.m.position.z); if (it.m.position.y < g + 0.05) { it.m.position.y = g + 0.05; it.v.set(0, 0, 0); it.spin.multiplyScalar(0.8); } it.m.rotation.x += it.spin.x * dt; it.m.rotation.z += it.spin.z * dt; if (it.life < 0.4) it.m.scale.multiplyScalar(0.9); if (it.life <= 0) it.m.visible = false; } }
    dispose() { this.geo.dispose(); this.mat.dispose(); }
  }

  // ------------------------------------------------------------------ frame context
  function buildFc(dt, t) {
    const player = env.player; fc.t = t; fc.dt = dt;
    const h = state.time.hour; if (h < lastHour - 12) dayCount++; lastHour = h; if ((state.time.day | 0) > dayCount) dayCount = state.time.day | 0;
    fc.hour = h; fc.day = state.time.day | 0; fc.dayIndex = dayCount; fc.totalHours = dayCount * 24 + h;
    fc.W = state.sun.weight; fc.band = state.sun.band; const pp = player?.pos?.isVector3 ? player.pos : null;
    if (pp) fc.pp.copy(pp); else fc.pp.set(state.player.pos[0], state.player.pos[1], state.player.pos[2]);
    if (player?.eyePos) player.eyePos(fc.pe); else fc.pe.set(fc.pp.x, fc.pp.y + 1.62, fc.pp.z);
    if (lastPx !== null && dt > 0) { fc.pvx = (fc.pp.x - lastPx) / dt; fc.pvz = (fc.pp.z - lastPz) / dt; const sp = Math.hypot(fc.pvx, fc.pvz); fc.pspeed += (Math.min(sp, 12) - fc.pspeed) * Math.min(1, dt * 12); }
    lastPx = fc.pp.x; lastPz = fc.pp.z; fc.playerYaw = player?.yaw ?? 0;
    gunT += dt; const s = fc.pspeed; fc.noise = Math.max(s > 4.5 ? 1 : s > 1.5 ? 0.5 : s > 0.3 ? 0.2 : 0.02, gunT < 2 ? 1.2 : 0);
    fc.pExposure = env.exposureAt(fc.pp.x, fc.pp.z); fc.pShade = fc.pExposure <= 0.05 || env.inBubble(fc.pp.x, fc.pp.y + 1, fc.pp.z); fc.pLit = fc.pExposure > 0.35 && !fc.pShade;
    fc.S = fc.W * (0.15 + 0.85 * fc.pExposure);
    camera.getWorldPosition(fc.camPos); camera.getWorldDirection(fc.camFwd);
    if (camera.projectionMatrix && camera.matrixWorldInverse) {
      camera.updateMatrixWorld();
      fc._projMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      fc.frustum.setFromProjectionMatrix(fc._projMat);
      fc.hasFrustum = true;
    } else {
      fc.hasFrustum = false;
    }
    fc.goggles = env.goggles(); fc.fieldCamera = env.fieldCamera(); fc.tier = env.tier(); fc.dread = env.dread(); fc.aiming = !!ctx.input?.mouse?.right; fc.runeFlash = simT < runeUntil ? 1 : 0;
    fc.region = env.region(fc.pp.x, fc.pp.z); fc.glare = fc.W > 0.2 ? env.glareAt(null) : 0;
    return fc;
  }

  // ------------------------------------------------------------------ helpers exposed to kinds
  function pickWheatSpot(f, minD, maxD, forward) {
    const fwd = Math.atan2(f.camFwd.x, f.camFwd.z); let fallback = null;
    for (let i = 0; i < 16; i++) {
      const a = forward ? fwd + (rng() - 0.5) * 140 * D2R : rng() * TAU; const d = minD + rng() * (maxD - minD); const x = f.pp.x + Math.sin(a) * d, z = f.pp.z + Math.cos(a) * d;
      if (!env.inWheat(x, z)) continue; fallback = { x, z }; if (env.isShade(x, z) || env.distToMonolith(x, z) < 30) continue; return { x, z };
    }
    return fallback;
  }
  svc.api = null;

  // ------------------------------------------------------------------ the module
  const api = {
    name: 'monsters', deps: [],
    all: list, kinds, features, wheatDisturbers, svc, get fc() { return fc; }, get directors() { return directors; },
    setRng(fn) { rngBox.fn = fn || Math.random; },
    registerKind(kind, def) { kinds.set(kind, def); },
    byId(id) { for (const m of list) if (m.id === id) return m; return null; },
    spawn(kind, pos, opts = {}) {
      const def = kinds.get(kind); if (!def) throw new Error('unknown monster kind ' + kind);
      const p = pos?.isVector3 ? pos : new THREE.Vector3(pos?.x ?? pos?.[0] ?? 0, pos?.y ?? pos?.[1] ?? 0, pos?.z ?? pos?.[2] ?? 0);
      const m = def.create(svc, { ...opts, pos: p }); if (def.alwaysTick) m.alwaysTick = true; if (m.kind === 'hollow_saint') saints.push(m);
      m.pos.y = env.ground(m.pos.x, m.pos.z); m.sync?.(); m.dist = Math.hypot(m.pos.x - fc.pp.x, m.pos.z - fc.pp.z); list.push(m);
      bus.emit(E.SPAWN, { id: m.id, kind: m.kind, position: m.pos.clone() }); return m;
    },
    despawn(target, reason = 'despawn') {
      const m = typeof target === 'number' ? api.byId(target) : target; if (!m || m.removing) return; m.removing = true; pending.push(m);
      bus.emit(E.DESPAWN, { id: m.id, kind: m.kind, reason });
      if (reason !== 'streamed') bus.emit(E.VANISHED, { id: m.id, kind: m.kind, reason });
    },
    raycast(origin, dir, range = 100) {
      let best = null; _raySpheres.length = 0;
      for (const m of list) {
        if (m.removing || m.dead || !m.isHittable(fc)) continue; if (m.dist > range + 12) continue; _raySpheres.length = 0; m.hitSpheres(_raySpheres);
        for (const s of _raySpheres) { const d = raySphere(origin, dir, s, s.r); const dd = d - (s.weak ? 0.8 : 0); if (d >= 0 && d <= range && (!best || dd < best.distance - (best.weak ? 0.8 : 0))) best = { monster: m, id: m.id, kind: m.kind, distance: d, weak: !!s.weak, noEffect: !!m.bulletsPass, passThrough: !!m.bulletsPass, point: new THREE.Vector3().copy(origin).addScaledVector(dir, d) }; }
      }
      return best;
    },
    applyHit(hitOrId, damage, meta = {}) {
      const m = typeof hitOrId === 'number' ? api.byId(hitOrId) : hitOrId?.monster || null; if (!m) return { applied: 0, noEffect: true, killed: false };
      const weak = meta.weak ?? (typeof hitOrId === 'object' ? hitOrId.weak : false); return m.onHit({ damage, weapon: meta.weapon, point: meta.point, silver: meta.silver, weak });
    },
    /** Hook for the combat agent's damage-rule registry: declare immunities. Returns null when the target is not ours. */
    damageRule(targetId, damage, info = {}) {
      const m = api.byId(targetId); if (!m) return null;
      if (m.bulletsPass) return { damage: 0, noEffect: true, passThrough: true };
      if (m.kind === 'glarekin' && !m.isHittable()) return { damage: 0, noEffect: true, passThrough: true };
      if (m.kind === 'king_in_yellow' || m.kind === 'your_shadow' || m.kind === 'echo_stag') return { damage: 0, noEffect: true, passThrough: true };
      return null;
    },
    photoQuery(cam = camera) {
      cam.updateMatrixWorld(); const fr = photoFrustum.setFromProjectionMatrix(photoM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const ids = [];
      for (const m of list) { if (m.removing || !(m.kind === 'glarekin' || m.kind === 'king_in_yellow' || m.kind === 'echo_stag')) continue; if (m.kind === 'glarekin' && m.dissolveT >= 0) continue; if (m.dist > 260) continue;
        photoSphere.center.set(m.pos.x, m.pos.y + m.height * 0.5, m.pos.z); photoSphere.radius = m.height * 0.6; if (fr.intersectsSphere(photoSphere)) ids.push(m.id); }
      return ids;
    },
    photoReveal(on) {
      const ids = on ? api.photoQuery() : [];
      for (const m of list) {
        const want = on && ids.includes(m.id); if (m.photoRevealed === want) continue; m.photoRevealed = want;
        if (want) { if (m.group) m.group.visible = true; if (m.kind === 'king_in_yellow') m.rig?.setFade(1); if (m.kind === 'glarekin') m.rig?.tick(0, simT, { vis: 1, goggle: 0, fade: 1, run: 0 }); } else if (m.wantVisible && m.group) m.group.visible = m.wantVisible();
      }
      return ids;
    },
    answerRiddle(a) { const m = list.find((x) => x.kind === 'noonwife' && x.state === 'riddle'); return m ? m.answer(a) : false; },
    noonwifeTruce() { setState('flags.noonwifeTruce', fc.totalHours + 1); },
    pickWheatSpot,
    /** Finale / ARG hooks. */
    spawnYourShadow(position, distance = 40) {
      if (shadowEnt && !shadowEnt.removing) return shadowEnt; let p;
      if (position) p = new THREE.Vector3(position.x ?? position[0], 0, position.z ?? position[2]);
      else { const yaw = fc.playerYaw; p = new THREE.Vector3(fc.pp.x - Math.sin(yaw) * distance, 0, fc.pp.z - Math.cos(yaw) * distance); }
      p.y = env.ground(p.x, p.z); shadowEnt = api.spawn('your_shadow', p, { faceAwayFrom: fc.pp.clone() }); setState('flags.yourShadowAt', [p.x, p.y, p.z]); return shadowEnt;
    },
    performKing(position, ttl) { return directors.king.stage(position, ttl); },
    isShadowLost() { return !!state.flags.shadowLost; },
    debug: {
      noonwife(stateName = 'omen', opts = {}) { const p = pickWheatSpot(fc, 60, 90, true) || { x: fc.pp.x + 80, z: fc.pp.z }; return api.spawn('noonwife', new THREE.Vector3(p.x, 0, p.z), { state: stateName, omenDur: 3, ...opts }); },
      king(mode = 'glimpse') { return mode === 'unseen' ? directors.king.phantom(fc) : directors.king.glimpse(fc); },
      glarekinPack(opts) { return directors.glarekin.spawnPack(fc, opts); },
      saints(n = 4, dist = 60) { const a = Math.atan2(fc.camFwd.x, fc.camFwd.z); const out = []; for (let i = 0; i < n; i++) out.push(api.spawn('hollow_saint', new THREE.Vector3(fc.pp.x + Math.sin(a + (i - n / 2) * 0.15) * dist, 0, fc.pp.z + Math.cos(a + (i - n / 2) * 0.15) * dist), { slot: i })); return out; },
      yourShadow: () => api.spawnYourShadow(),
      clear() { for (const m of [...list]) api.despawn(m, 'debug'); },
    },

    async init() {
      scene.add(group); debris = new Debris(); trail = new WheatTrail(scene); svc.api = api;
      try { features.echoStag = /[?&]echoStag/.test(globalThis.location?.search || '') || !!state.flags.echoStag; } catch (e) { /* node */ }
      directors = { noonwife: new NoonwifeDirector(svc), saints: new SaintDirector(svc), glarekin: new GlarekinDirector(svc), king: new KingDirector(svc), stag: new StagDirector(svc) };
      shadowHook = new ShadowHook(svc); await models.preload();
      offs.push(
        bus.on(E.BAND, ({ band }) => { if (band === 'calm') for (const m of list) { if (m.kind === 'noonwife' && m.state !== 'resolved') m.leave?.('dusk'); if (m.kind === 'glarekin') m.dissolve?.('dusk'); } }),
        bus.on(E.HIT, (p) => { if (!p || p.handled) return; const m = api.byId(p.targetId); if (m) { p.result = m.onHit({ damage: p.damage, weapon: p.weapon, point: p.point, silver: p.silver, weak: p.weak }); p.handled = true; } }),
        bus.on(E.FIRED, (p) => { gunT = 0; if (p && /carbine|rune/i.test(String(p.weapon))) runeUntil = simT + 2; const nw = list.find((m) => m.kind === 'noonwife' && m.state === 'approach'); if (nw && p?.dir && p?.origin) { tmpV.set(nw.pos.x - p.origin.x, nw.pos.y + 1.6 - p.origin.y, nw.pos.z - p.origin.z).normalize(); if (tmpV.dot(p.dir) > Math.cos(12 * D2R)) nw.provoked = true; } }),
        bus.on(E.RIDDLE_CHOOSE, (p) => { api.answerRiddle(p?.answerId ?? p?.text ?? p?.id); }),
        bus.on(E.PHOTO, (p) => { if (p && Array.isArray(p.revealed)) for (const id of api.photoQuery()) if (!p.revealed.includes(id)) p.revealed.push(id); }),
        bus.on(E.FINALE_SHADOW, (p) => { api.spawnYourShadow(p?.position, p?.distance ?? 40); }),
        bus.on(E.KING_PERFORM, (p) => { if (p?.position) api.performKing(p.position, p.ttl ?? 30); }),
        bus.on(E.PLAYER_DIED, () => { ctx.timeScale = 1; for (const m of list) if (m.kind === 'noonwife' || m.kind === 'glarekin') api.despawn(m, 'player_died'); }),
      );
      const at = state.flags.yourShadowAt; if (Array.isArray(at) && state.flags.m1_complete) { shadowEnt = api.spawn('your_shadow', new THREE.Vector3(at[0], at[1], at[2]), { faceAwayFrom: new THREE.Vector3(state.player.pos[0], 0, state.player.pos[2]) }); }
      ctx.timeScale = 1;
    },

    update(dt, t) {
      simT += dt; env.tick(dt); buildFc(dt, simT); if (!directors.noonwife) return;
      tryRegisterRule(dt); shadowHook.update(dt, fc);
      directors.noonwife.update(dt, fc); directors.saints.update(dt, fc); directors.glarekin.update(dt, fc); directors.king.update(dt, fc); directors.stag.update(dt, fc);
      for (let i = 0; i < list.length; i++) {
        const m = list[i]; if (m.removing) continue; m.dist = Math.hypot(m.pos.x - fc.pp.x, m.pos.z - fc.pp.z);
        if (!m.persistent && m.kind !== 'king_in_yellow' && m.dist > 520) { api.despawn(m, 'streamed'); continue; }
        // LOD (hysteresis) + cull
        const l = m.lod; const nl = m.dist < (l === 0 ? 75 : 68) ? 0 : m.dist < (l <= 1 ? 190 : 170) ? 1 : 2; if (nl !== l && m.rig) { m.rig.setLod(nl); m.lod = nl; }
        if (m.group) { const culled = m.dist > m.cullDist; if (culled !== !!m._culled) { m._culled = culled; m.group.visible = culled ? false : (m.wantVisible ? m.wantVisible() : true); } }
        // distance-based update throttling
        m.tickAcc += dt; const every = m.alwaysTick || m.dist < 50 ? 0 : m.dist < 130 ? 0.05 : m.dist < 300 ? 0.125 : 0.33;
        if (m.tickAcc >= every) { const d = m.tickAcc; m.tickAcc = 0; m.update(d, fc); }
        if (m.dist < 140 && !m._culled) m.animate(dt, simT, fc);
      }
      if (pending.length) flush();
      trail.update(wheatDisturbers, env); debris.update(dt);
    },
    lateUpdate() {},
    onQuality(s) { svc.quality = s; },
    dispose() {
      offs.forEach((f) => f()); for (const m of [...list]) { m.dispose(); } list.length = saints.length = 0; models.dispose(); env.dispose(); trail?.dispose(); debris?.dispose(); shadowHook?.dispose(); group.removeFromParent(); ctx.timeScale = 1;
    },
  };
  svc.api = api;
  const photoFrustum = new THREE.Frustum(), photoM = new THREE.Matrix4(), photoSphere = new THREE.Sphere(), _raySpheres = [];
  function flush() {
    for (const m of pending) { const i = list.indexOf(m); if (i >= 0) list.splice(i, 1); const j = saints.indexOf(m); if (j >= 0) saints.splice(j, 1); if (m === shadowEnt) shadowEnt = null; try { m.dispose(); } catch (e) { console.error('[monsters] dispose', e); } }
    pending.length = 0;
  }
  function tryRegisterRule(dt) {
    if (ruleOk) return; ruleTimer -= dt; if (ruleTimer > 0) return; ruleTimer = 2; const c = env.combat; if (!c) return;
    const fn = c.registerDamageRule || c.addDamageRule || c.setDamageRule; if (typeof fn === 'function') { try { fn.call(c, (id, dmg, info) => api.damageRule(id, dmg, info)); ruleOk = true; } catch (e) { /* retry */ } }
  }
  return api;
}
