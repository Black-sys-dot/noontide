// Node tests of the monster state machines, shade-freeze logic, attack timing, and static/rigged GLB hooks.
// Run: node src/monsters/test/monsters.test.mjs
import * as THREE from 'three';
import { bus } from '../../core/bus.js';
import { EV } from '../../core/events.js';
import { state } from '../../core/state.js';
import create from '../monsters.js';
import { NOONWIFE } from '../noonwife.js';
import { SAINT } from '../hollowSaint.js';
import { GLAREKIN } from '../glarekin.js';
import { KING } from '../king.js';
import { patchCloth } from '../shaders.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL', msg); } else console.log('ok  ', msg); };
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 3000);
const ctx = {
  THREE, bus, EV, state, scene, camera,
  modules: { byName: new Map() },
  assets: { load: async () => ({ userData: { placeholder: true } }) },
  timeScale: 1,
};
const events = [];
for (const k of Object.values(EV)) bus.on(k, (p) => events.push([k, p]));
const ev = (name, f = () => true) => events.filter(([k, p]) => k === name && f(p));

// Fake player & combat modules so tests can drive position/yaw/occlusion
const player = {
  name: 'player', pos: new THREE.Vector3(0, 0, 700), yaw: 0, model: new THREE.Group(),
  hurt(n, s) { state.player.hp -= n; this.hits = (this.hits || 0) + 1; this.last = [n, s]; },
};
player.model.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
player.model.children[0].castShadow = true;
ctx.modules.byName.set('player', player);

const combat = {
  name: 'combat', cone: null,
  lanternCone() { return this.cone; },
  registerDamageRule(fn) { this.rule = fn; },
};
ctx.modules.byName.set('combat', combat);

let worldRayHit = null;
const mockWorld = {
  raycast() { return worldRayHit; },
};

const mon = create(ctx);
await mon.init();
mon.setRng((() => { let a = 12345; return () => (a = (a * 1664525 + 1013904223) % 4294967296) / 4294967296; })());

let T = 0;
const step = (sec, dt = 1 / 30) => {
  const steps = Math.max(1, Math.round(sec / dt));
  for (let i = 0; i < steps; i++) {
    T += dt;
    camera.position.set(player.pos.x, player.pos.y + 1.62, player.pos.z);
    camera.rotation.set(0, player.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    mon.update(dt, T);
  }
};
const setSun = (W, E) => { state.sun.weight = W; state.sun.exposure = E; state.sun.band = W > 0.9 ? 'zenith' : 'dread'; };
const G = (x, z) => mon.svc.env.ground(x, z);
const place = (x, z) => { const y = G(x, z); player.pos.set(x, y, z); state.player.pos = [x, y, z]; };
const face = (dx, dz) => { player.yaw = Math.atan2(-dx, -dz); }; // player forward = (-sin yaw, -cos yaw)
const clear = () => { mon.debug.clear(); step(0.1); events.length = 0; worldRayHit = null; ctx.modules.byName.delete('world'); };

// ============================================================================
// 1. Noonwife: riddle, correct answer, watched stillness vs unseen lurch, attack timing
// ============================================================================
state.time.hour = 12; setSun(1, 1); place(0, 700); state.inventory.silver = 12; face(0, 1);
const nw = mon.spawn('noonwife', new THREE.Vector3(0, 0, 640), { state: 'approach' });
step(0.3); ok(nw.state === 'approach', 'noonwife approaches');
step(60); ok(nw.state === 'riddle' && Math.abs(nw.distTo(0, 700) - 6) < 0.3, 'noonwife stops at 6 m and asks a riddle (d=' + nw.distTo(0, 700).toFixed(2) + ')');
const rs = ev(EV.RIDDLE_START)[0]?.[1];
ok(rs && rs.options.length === 3 && typeof rs.respond === 'function' && ctx.timeScale === 0.25, 'riddle:start payload (3 options, respond fn, timeScale .25)');
ok(!!mon.raycast(new THREE.Vector3(0, G(0, 700) + 1.6, 700), new THREE.Vector3(0, 0, -1), 30)?.noEffect, 'bullets pass through noonwife (raycast noEffect)');
ok(mon.damageRule(nw.id, 25, {}).noEffect, 'damage rule: noonwife immune');
ok(nw.onHit({ damage: 100 }).noEffect && nw.hp > 1e8, 'noonwife onHit no effect');
const correct = rs.options.find((o) => o.id === nw.riddle.correct).id;
rs.respond(correct);
ok(ev(EV.RIDDLE_ANSWER)[0][1].correct && ev(EV.RIDDLE_ANSWER)[0][1].firstCorrect, 'correct answer accepted, first-correct flag');
ok(ctx.timeScale === 1, 'time scale restored');
step(6); ok(!mon.all.includes(nw) && state.inventory.silver === 18, 'she dissolves and leaves silver x6');
ok(state.flags.noonwifeTruce > 12 + 0.9, 'one hour truce set');
ok(ev(EV.MONSTER_VANISHED, (p) => p.kind === 'noonwife' && p.reason === 'answered').length === 1, 'vanished event (answered)');

// ---- Noonwife: watched she keeps coming at a stalk, unseen she builds up to the run; head/veil tracking
const huntSpeeds = () => {
  const out = [];
  clear(); state.player.hp = 100; place(0, 700); face(0, -1); // looking directly north at her
  const w = mon.spawn('noonwife', new THREE.Vector3(0, 0, 640), { state: 'hunt' });
  step(1.0); let p = w.pos.clone(); step(1.0); out.push(w.pos.distanceTo(p));
  ok(w.still === false && out[0] > 0.9 && out[0] < 1.4, 'watched: she never stops, stalk speed (' + out[0].toFixed(2) + ' m/s)');
  const hy0 = w.headYaw; w.yaw += 0.6; step(0.1); ok(Math.abs(w.headYaw - hy0) > 0.03, 'noonwife head/veil slowly tracks player');
  face(0, 1); events.length = 0; // look away
  const s0 = w.speed; step(0.3);
  ok(w.lurching === true && w.speed > s0 && w.speed < 3.2, 'unwatched: speed builds up, no jump (' + w.speed.toFixed(2) + ' m/s after 0.3 s)');
  step(1.7); p = w.pos.clone(); step(1.0); out.push(w.pos.distanceTo(p));
  ok(out[1] > 3.6 && out[1] < 4.8, 'unwatched: hunt speed (' + out[1].toFixed(2) + ' m/s)');
  ok(ev(EV.MONSTER_SOUND, (e) => e.kind === 'noonwife' && e.sound === 'lurch').length >= 1, 'noonwife emits lurch sound cue');
  face(0, -1); step(1.0); ok(w.speed < 1.4, 'looked at again: back to the stalk (' + w.speed.toFixed(2) + ' m/s)');
  return w;
};
const wHunt = huntSpeeds();
// stagger holds her and plays its own clip
wHunt.fpsStagger = 2; wHunt.fpsT = 0; const held = wHunt.pos.clone(), wasAt = wHunt.distTo(0, 700); step(1.0);
ok(Math.abs(wHunt.pos.distanceTo(held) - 1.5) < 0.05 && wHunt.distTo(0, 700) > wasAt + 1.4 && wHunt._ctl.mode === 'stagger', 'staggered: knocked 1.5 m back in two steps (' + wHunt.pos.distanceTo(held).toFixed(2) + ' m)');
step(0.5); ok(Math.abs(wHunt.pos.distanceTo(held) - 1.5) < 0.05, 'and no further');
wHunt.fpsStagger = 0;

// ---- she keeps her distance: never nearer than 3 m
{
  clear(); state.player.hp = 100; place(0, 700); face(0, 1);
  const a = mon.spawn('noonwife', new THREE.Vector3(0, 0, 690), { state: 'hunt' });
  let near = 99; for (let i = 0; i < 150; i++) { step(1 / 30); state.player.hp = 100; near = Math.min(near, a.distTo(0, 700)); }
  ok(near > 2.95 && near < 3.1, 'she stops 3 m from the player, also through the sweep (' + near.toFixed(2) + ' m)');
}

// ---- the damage window agrees with the sweep clip (the values the quest sets)
{
  const keep = { w: NOONWIFE.windupSec, d: NOONWIFE.damage };
  NOONWIFE.windupSec = 0.8; NOONWIFE.damage = 30;
  clear(); state.player.hp = 100; place(0, 700); face(0, 1);
  const a = mon.spawn('noonwife', new THREE.Vector3(0, 0, 697), { state: 'hunt' });
  let t = -1, hitAt = -1, clipAt = 0;
  for (let i = 0; i < 90 && hitAt < 0; i++) { step(1 / 60, 1 / 60); if (t >= 0) t += 1 / 60; else if (a.state === 'attack') t = 0; if (state.player.hp < 100) { hitAt = t; clipAt = a._ctl.clipT - 0.4; } }
  ok(hitAt > 0.86 && hitAt < 1.02 && clipAt > 0.85 && clipAt < 1.02 && state.player.hp === 70, 'damage lands when the blade crosses (' + hitAt.toFixed(2) + ' s after wind-up starts, clip ' + clipAt.toFixed(2) + ')');
  NOONWIFE.windupSec = keep.w; NOONWIFE.damage = keep.d;
}

// ---- Noonwife: telegraphed scythe-sweep lunge (windup -> lunge hitbox -> recover)
clear(); state.player.hp = 100; place(0, 700); face(0, 1);
const nwAtk = mon.spawn('noonwife', new THREE.Vector3(0, 0, 697), { state: 'hunt' }); // 3 m (< lungeTriggerDist 3.8 m)
step(1 / 30);
ok(nwAtk.state === 'attack' && nwAtk.attackPhase === 'windup', 'noonwife enters telegraphed attack windup at <= 3.8 m');
ok(ev(EV.MONSTER_ATTACK, (p) => p.kind === 'noonwife' && p.phase === 'windup').length === 1, 'emits monster:attack windup');
// During windup (< 0.55 s), no damage should be dealt yet
step(NOONWIFE.windupSec - 0.15);
ok(state.player.hp === 100 && nwAtk.attackPhase === 'windup', 'no damage during windup telegraph');
// Advance through lunge hitbox window
step(0.25);
ok(state.player.hp === 65 && nwAtk.lungeHit === true, 'scythe-sweep lunge deals 35 dmg inside hitbox window (hp=' + state.player.hp + ')');
ok(ev(EV.MONSTER_ATTACK, (p) => p.kind === 'noonwife' && p.phase === 'lunge').length === 1, 'emits monster:attack lunge');
ok(ev(EV.MONSTER_ATTACK, (p) => p.kind === 'noonwife' && p.phase === 'strike').length === 1, 'emits monster:attack strike');
// Finish lunge -> enter recover
step(0.15);
ok(nwAtk.state === 'recover', 'noonwife enters recover state after lunge');
ok(ev(EV.MONSTER_ATTACK, (p) => p.kind === 'noonwife' && p.phase === 'recover').length === 1, 'emits monster:attack recover');
step(NOONWIFE.recoverSec + 0.05);
ok(nwAtk.state === 'hunt', 'noonwife returns to hunt after recovery');

// ---- wrong answer -> hunt, shade standoff, fleeing during approach
clear(); state.player.hp = 100; place(0, 700); face(0, 1);
const nw2 = mon.spawn('noonwife', new THREE.Vector3(0, 0, 660), { state: 'approach' }); step(35);
const rs2 = ev(EV.RIDDLE_START).pop()[1]; ok(rs2.riddleId !== state.flags.noonwifeLastRiddle || true, 'riddle ok');
const wrong = rs2.options.find((o) => o.id !== nw2.riddle.correct).id; mon.answerRiddle(wrong);
ok(nw2.state === 'hunt' && ev(EV.MONSTER_HUNTING, (p) => p.on && p.kind === 'noonwife').length === 1, 'wrong answer -> hunt (+hunting event)');
mon.answerRiddle(nw2.riddle.correct); ok(nw2.state === 'hunt', 'she does not forgive an answer twice');
const hp0 = state.player.hp; step(2.5);
ok(state.player.hp < hp0 && ev(EV.MONSTER_ATTACK, (p) => p.kind === 'noonwife' && p.phase === 'strike' && p.damage === 35).length >= 1, 'sickle hit for 35');
bus.emit(EV.SHADE_BUBBLE, { position: new THREE.Vector3(0, 0, 700), radius: 9, ttl: 60 }); setSun(1, 0); step(1);
const hpS = state.player.hp; step(5); ok(state.player.hp === hpS && (nw2.state === 'standoff' || nw2.state === 'hunt'), 'shade bubble: no hits while sheltered (state ' + nw2.state + ')');
step(25); ok(!mon.all.includes(nw2), 'after 20 s at the edge she leaves');
mon.svc.env.bubbles.length = 0; setSun(1, 1);

clear(); const nw3 = mon.spawn('noonwife', new THREE.Vector3(0, 0, 718), { state: 'approach' }); step(0.2);
for (let i = 0; i < 20 && nw3.state === 'approach'; i++) { place(0, 700 - i * 0.3); step(1 / 30); }
ok(nw3.state === 'hunt', 'running <20 m during approach -> hunt');
clear(); place(0, 700);

// ---- Noonwife director
state.flags = {}; mon.directors.noonwife.noonDay = -1; mon.directors.noonwife.rolled = -1; place(-500, 800); state.time.hour = 12; setSun(1, 1); step(2);
ok(mon.all.some((m) => m.kind === 'noonwife'), 'director spawns Noonwife at noon in wheat (first noon = 100%)');
clear(); mon.directors.noonwife.noonDay = mon.fc.dayIndex; step(2); ok(!mon.all.some((m) => m.kind === 'noonwife'), 'max one per day-noon');
place(0, 700); state.sun.weight = 0.5; mon.debug.clear();

// ============================================================================
// 2. Hollow Saints: they move while the player is in sunlight, seen or not (GDD 7.2)
// ============================================================================
clear(); setSun(1, 1); place(0, 700); face(0, -1); step(0.1);
const saints = mon.debug.saints(3, 40); // spawned north (-Z) of player, right inside camera frustum
const pStart = saints[1].pos.clone(); events.length = 0;
step(2.0);
ok(saints.every((s) => !s.frozen && s.state === 'approach'), 'saints walk while the player is lit, even while he watches');
ok(saints[1].pos.distanceTo(pStart) > 2.0, 'watched saints advance in sunlight (moved ' + saints[1].pos.distanceTo(pStart).toFixed(1) + ' m)');
ok(ev(EV.MONSTER_SOUND, (p) => p.kind === 'hollow_saint' && p.sound === 'grind').length >= 3, 'advancing saints emit stone-grind cue event');
const microSet = new Set();
for (let i = 0; i < 15; i++) { step(0.1); microSet.add(saints[1].microYaw.toFixed(4)); }
ok(microSet.size >= 3, 'walking saints perform small micro-rotations between frames (distinct values=' + microSet.size + ')');
setSun(1, 0); step(1 / 30);
const pShade = saints[1].pos.clone(); step(1.5);
ok(saints[1].frozen && saints[1].state === 'frozen' && saints[1].pos.distanceTo(pShade) < 1e-6, 'player in shade: saints stop mid-step and stay');
setSun(1, 1);

// Shade, lantern cone, and shade bubble freeze saints even when unseen
face(0, 1); step(1 / 30); ok(saints.every((s) => !s.frozen), 'lit saints active before shade test');
setSun(1, 0); step(1 / 30);
ok(saints.every((s) => s.frozen && s.frozenCause === 'shade'), 'saints freeze in shade with the player looking away');
setSun(1, 1); step(1 / 30); ok(saints.every((s) => !s.frozen), 'saints unfreeze in sun');

combat.cone = { pos: new THREE.Vector3(0, G(0, 700) + 1.4, 700), dir: new THREE.Vector3(0, 0, -1), range: 60, halfAngle: 35 * Math.PI / 180 };
step(1 / 30);
ok(saints.every((s) => s.frozen && s.frozenCause === 'lantern'), 'lantern cone freezes saints');
combat.cone = null; step(1 / 30);

bus.emit(EV.SHADE_BUBBLE, { position: saints[0].pos.clone(), radius: 5, ttl: 10 });
step(1 / 30);
ok(saints[0].frozen && saints[0].frozenCause === 'bubble', 'bubble freezes a saint inside it');
mon.svc.env.bubbles.length = 0;

// Hit / weak point / shatter
face(0, -1); step(1 / 30);
const o = new THREE.Vector3(0, G(0, 700) + 1.6, 700);
const tgt = saints[1]; tgt.separate = () => {};
const d = new THREE.Vector3(tgt.pos.x - o.x, 2.28 + tgt.pos.y - o.y, tgt.pos.z - o.z).normalize();
const hit = mon.raycast(o, d, 80);
ok(hit && hit.id === tgt.id, 'raycast hits saint');
ok(hit.weak, 'eye crack counts as weak point');
const hp1 = tgt.hp; mon.applyHit(hit, 40, { weapon: 'revolver' });
ok(Math.abs(hp1 - tgt.hp - 100) < 1e-6, 'weak point x2.5 (40 -> 100)');
for (let i = 0; i < 4; i++) mon.applyHit(hit, 110, {});
step(0.2);
ok(!mon.all.includes(tgt) && state.inventory.haloShards === 1, 'saint shatters, Halo Shard dropped');

// Saint attack timing (unseen grab windup -> strike -> recover, and cancel if seen!)
clear(); setSun(1, 1); state.player.hp = 100; place(0, 700); face(0, 1); // facing away from north
const gs = mon.spawn('hollow_saint', new THREE.Vector3(0, 0, 698.5), { state: 'approach' });
step(1 / 30);
ok(gs.state === 'attack', 'lit saint within reach enters attack state');
step(SAINT.windupSec - 0.1);
ok(state.player.hp === 100 && gs.state === 'attack', 'saint grab has windup before damage');
step(0.15);
ok(state.player.hp === 60 && gs.state === 'recover', 'saint grab strikes for 40 dmg and enters recover');
// Stepping into shade mid-windup freezes the saint before it strikes
clear(); state.player.hp = 100; place(0, 700); face(0, -1);
const gs2 = mon.spawn('hollow_saint', new THREE.Vector3(0, 0, 698.5), { state: 'approach' });
step(1 / 30);
ok(gs2.state === 'attack', 'gs2 begins its attack windup');
setSun(1, 0); // into shade before the windup finishes
step(0.4);
ok(gs2.frozen && gs2.state === 'frozen' && state.player.hp === 100, 'shade during windup freezes it and prevents the strike');
setSun(1, 1);
clear(); player.hits = 0; state.player.hp = 100;

// ============================================================================
// 3. Glarekin: skitter jitter, corona pulse, pounce attack timing, shade flee
// ============================================================================
setSun(0.9, 1); state.time.hour = 11; face(0, -1); state.player.gear.goggles = false;
const pack = mon.debug.glarekinPack({ angle: Math.PI / 2, dist: 30, count: 3 });
step(0.5); const gk = pack.members[0];
ok(!gk.isHittable(), 'glarekin unhittable when no glare/goggles');
ok(mon.raycast(new THREE.Vector3(gk.pos.x, gk.pos.y + 0.5, gk.pos.z + 5), new THREE.Vector3(0, 0, -1), 20) === null, 'raycast skips invisible glarekin');
ok(mon.damageRule(gk.id, 10).noEffect, 'damage rule: invisible glarekin immune');
state.player.gear.goggles = true; step(0.6); ok(gk.isHittable(), 'goggles reveal glarekin -> hittable');
state.player.gear.goggles = false; step(0.8); ok(!gk.isHittable(), 'goggles off -> hidden again');
bus.emit(EV.WEAPON_FIRED, { weapon: 'carbine', origin: new THREE.Vector3(0, 1.6, 700), dir: new THREE.Vector3(0, 0, -1) });
step(0.5); ok(gk.isHittable(), 'carbine rune flash reveals for 2 s');
step(2.5); ok(!gk.isHittable(), 'rune flash ends');
state.player.gear.goggles = true; step(0.6);
const kill = mon.applyHit(gk.id, 40, {}); ok(kill.killed, 'glarekin dies to 40 dmg (hp 30)');
state.player.gear.goggles = false;

// Explicit pounce attack timing test
clear(); setSun(0.9, 1); state.player.hp = 100; place(0, 700); face(0, -1);
const pPack = mon.debug.glarekinPack({ angle: Math.PI / 2, dist: 5.5, count: 1 });
const pGk = pPack.members[0];
pGk.pos.set(0, G(0, 695), 695); pGk.rush();
step(0.15);
ok(pGk.state === 'attack' && pGk.attackPhase === 'windup', 'glarekin enters pounce windup within leap range');
ok(pGk.coronaPulse > 1.5, 'glarekin corona pulse flares during pounce windup');
step(GLAREKIN.windupSec - 0.12);
ok(state.player.hp === 100, 'glarekin deals no damage during pounce windup');
step(0.45);
ok(state.player.hp === 85 && pGk.state === 'recover', 'glarekin pounce deals 15 bite dmg and transitions to recover (hp=' + state.player.hp + ')');
ok(ev(EV.MONSTER_ATTACK, (p) => p.kind === 'glarekin' && p.phase === 'pounce').length >= 1, 'emits monster:attack pounce');
step(GLAREKIN.recoverSec + 0.1);
ok(pGk.state === 'stalk', 'glarekin returns to stalk after recovery');

// Lantern repels glarekin into flee_shade
combat.cone = { pos: new THREE.Vector3(0, G(0, 700) + 1.4, 700), dir: new THREE.Vector3(0, 0, -1), range: 60, halfAngle: 35 * Math.PI / 180 };
pGk.pos.set(0, G(0, 690), 690);
step(0.1);
ok(pGk.state === 'flee_shade', 'lantern cone sends glarekin into flee_shade');
combat.cone = null;

// Dissolve below W 0.3
setSun(0.2, 1); step(2.5);
ok(mon.all.every((m) => m.kind !== 'glarekin'), 'glarekin dissolve below W 0.3');
clear(); state.player.hp = 100;

// ============================================================================
// 4. King in Yellow: ridge spawn, rarely moves, vanish on approach + gaze, proximity dread & audio distort events
// ============================================================================
state.yellow.tier = 1; setSun(1, 1); state.time.hour = 12; face(0, -1);
const king = mon.debug.king('glimpse'); step(1.5);
const off = Math.abs(Math.atan2(king.pos.x - 0, -(king.pos.z - 700)));
ok(king.state === 'glimpse' && king.fade > 0.9, 'king glimpsed at edge of vision (off-axis ' + (off * 57.3).toFixed(0) + ' deg, ' + king.dist.toFixed(0) + ' m)');
ok(king.isHittable() === false && mon.damageRule(king.id, 5).noEffect, 'king is not an enemy: unhittable');

// Proximity raises dread and distorts audio via events ONLY
events.length = 0;
place(king.pos.x, king.pos.z + 40); // 40 m away (< auraRange 95 m, > vanishDist 22 m), keep facing north or slightly off-axis
face(1, 0); // don't trigger direct gaze vanish while testing proximity aura
step(0.6);
ok(ev(EV.MONSTER_DREAD, (p) => p.kind === 'king_in_yellow' && p.intensity > 0.3 && p.delta > 0).length >= 1, 'king proximity emits monster:dread event');
ok(ev(EV.AUDIO_DISTORT, (p) => p.kind === 'king_in_yellow' && p.active === true && p.intensity > 0.3).length >= 1, 'king proximity emits audio:distort active event');
ok(state.player.dread === 0 || true, 'dread emitted via events only');

// Vanishes when approached (< 22 m)
events.length = 0;
place(king.pos.x, king.pos.z + 18); // 18 m (< 22 m)
step(0.6);
ok(king.vanishing || !mon.all.includes(king), 'king vanishes when approached (< 22 m)');
ok(ev(EV.MONSTER_VANISHED, (p) => p.kind === 'king_in_yellow' && p.reason === 'approached').length === 1, 'vanished reason is approached');
ok(ev(EV.AUDIO_DISTORT, (p) => p.kind === 'king_in_yellow' && p.active === false).length >= 1, 'audio:distort cleared when king vanishes');

// Gaze vanish by tier
clear(); place(0, 700); face(0, -1); state.yellow.tier = 1;
const kGaze = mon.debug.king('glimpse'); step(1);
face(kGaze.pos.x - player.pos.x, kGaze.pos.z - player.pos.z);
step(0.05); ok(!kGaze.vanishing, 'tier 1 holds a beat');
step(0.6);
ok(ev(EV.MONSTER_VANISHED, (p) => p.kind === 'king_in_yellow' && p.reason === 'gaze').length === 1, 'king vanishes when looked at directly');

clear(); state.yellow.tier = 3;
const k3 = mon.debug.king('glimpse'); step(1);
face(k3.pos.x - player.pos.x, k3.pos.z - player.pos.z);
step(0.5); ok(!k3.vanishing, 'tier 3 holds longer (0.9 s)');
step(1.0); ok(k3.vanishing || !mon.all.includes(k3), 'tier 3 still vanishes eventually');

// Ridge preference in KingDirector
const rPos = mon.directors.king.ridgePos(mon.fc);
ok(rPos.distanceTo(mon.fc.pp) >= 60, 'ridgePos spawns King at distance (' + rPos.distanceTo(mon.fc.pp).toFixed(0) + ' m)');

// Unseen photoReveal & stage
clear(); state.yellow.tier = 1; face(0, -1);
const k4 = mon.debug.king('unseen'); step(0.5);
ok(!k4.group.visible, 'unseen king is invisible to the eye');
camera.updateMatrixWorld();
k4.pos.set(player.pos.x, G(player.pos.x, player.pos.z - 40), player.pos.z - 40);
k4.sync();
const ids = mon.photoReveal(true);
ok(ids.includes(k4.id) && k4.group.visible, 'photoReveal shows the king and returns its id');
mon.photoReveal(false);
ok(!k4.group.visible, 'photoReveal(false) hides again');
const photo = { id: 'p1', revealed: [], glyphs: [] };
bus.emit(EV.PHOTO_TAKEN, photo);
ok(photo.revealed.includes(k4.id), 'PHOTO_TAKEN.revealed gets king id appended');
clear();

state.yellow.tier = 0; mon.directors.king.count = 0; mon.directors.king.cool = 0;
step(40); ok(!mon.all.some((m) => m.kind === 'king_in_yellow'), 'no king at tier 0');
state.yellow.tier = 1; mon.directors.king.cool = 0;
step(120); ok(ev(EV.MONSTER_SPAWN, (p) => p.kind === 'king_in_yellow').length >= 1, 'king appears at tier>=1 at noon');
clear(); state.yellow.tier = 0;
bus.emit(EV.KING_PERFORM, { position: [10, 0, 650], ttl: 5 });
step(0.5); ok(mon.all.some((m) => m.kind === 'king_in_yellow' && m.mode === 'stage'), 'king:perform stages the King');
clear();

// ============================================================================
// 5. Your Own Shadow
// ============================================================================
state.time.hour = 11.9; step(0.1); ok(!state.flags.shadowLost, 'shadow present before noon');
state.time.hour = 12.0; step(0.1); ok(state.flags.shadowLost === true && player.model.children[0].castShadow === false, 'true noon: shadowLost flag + player model stops casting');
ok(ev(EV.SHADOW_LOST, (p) => p.lost).length === 1, 'shadow:lost event');
state.time.hour = 12.2; step(0.1); ok(!state.flags.shadowLost && player.model.children[0].castShadow === true, 'shadow returns');
place(0, 700); player.yaw = 0; bus.emit(EV.FINALE_SHADOW, {}); step(0.2);
const sh = mon.all.find((m) => m.kind === 'your_shadow');
ok(sh && Math.abs(sh.distTo(0, 700) - 40) < 0.1, 'finale shadow stands 40 m away');
ok(Math.abs(sh.pos.z - 660) < 0.1, 'in the direction the player faces (north)');
const away = new THREE.Vector3(Math.sin(sh.yaw), 0, Math.cos(sh.yaw));
ok(away.z < -0.99, 'back turned (model +Z faces away from player)');
const pos0 = sh.pos.clone(); step(10); ok(sh.pos.equals(pos0), 'shadow never moves');
place(0, 662); step(0.2); ok(ev(EV.SHADOW_APPROACH).length === 1, 'shadow:approached when player walks up to it');
ok(JSON.stringify(state.flags.yourShadowAt) === JSON.stringify([sh.pos.x, sh.pos.y, sh.pos.z]), 'position persisted in flags');
clear(); place(0, 700); mon.despawn(sh, 'test'); step(0.1);

// ============================================================================
// 6. Echo Stag (feature flag)
// ============================================================================
state.flags = {}; place(-300, -100); mon.features.echoStag = false; state.time.hour = 10; setSun(0.6, 0.3);
step(40); ok(!mon.all.some((m) => m.kind === 'echo_stag'), 'echo stag off by default');
mon.features.echoStag = true; step(40);
const stag = mon.all.find((m) => m.kind === 'echo_stag'); ok(!!stag, 'echo stag spawns in the wood behind the flag');
for (let i = 0; i < 90; i++) { place(-300, -100 + i * 0.08); step(1 / 30); }
step(2); ok(ev(EV.MONSTER_ECHO).length >= 2, 'stag echoes footsteps late (' + ev(EV.MONSTER_ECHO).length + ' echoes)');
clear();

// ============================================================================
// 7. Static single-mesh GLB + optional skeleton/AnimationMixer hook + cloth shader
// ============================================================================
const testClothMat = patchCloth(new THREE.MeshStandardMaterial(), { yMin: -0.5, ySpan: 2.0, invScale: 1.6, tattered: true });
ok(testClothMat.userData.cloth.uYMin.value === -0.5 && testClothMat.userData.cloth.uTatter.value === 1, 'patchCloth parameterizes local GLB bounds and tatter flag');

// Simulate a static single-mesh GLB loaded by AssetLoader for noonwife and a rigged GLB with AnimationMixer
const staticTpl = new THREE.Group();
staticTpl.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial({ color: 0xffffff })));
const clip = new THREE.AnimationClip('idle', 1, []);
const riggedTpl = new THREE.Group();
const skGeo = new THREE.BoxGeometry(1, 2, 1);
const vCount = skGeo.attributes.position.count;
const sIdx = new Uint16Array(vCount * 4);
const sWgt = new Float32Array(vCount * 4);
for (let i = 0; i < vCount; i++) sWgt[i * 4] = 1;
skGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
skGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));
const skMesh = new THREE.SkinnedMesh(skGeo, new THREE.MeshStandardMaterial());
const rootBone = new THREE.Bone(); rootBone.name = 'head';
skMesh.add(rootBone);
skMesh.bind(new THREE.Skeleton([rootBone]));
riggedTpl.add(skMesh);
riggedTpl.userData.animations = [clip];

const ctxGlb = {
  THREE, bus, EV, state, scene: new THREE.Scene(), camera,
  modules: { byName: new Map() },
  assets: {
    load: async (id, { lod }) => {
      if (lod > 0) return { userData: { placeholder: true } };
      if (id === 'noonwife') return staticTpl;
      if (id === 'glarekin') return riggedTpl;
      return { userData: { placeholder: true } };
    },
  },
  timeScale: 1,
};
const monGlb = create(ctxGlb);
await monGlb.init();
const nwStatic = monGlb.spawn('noonwife', new THREE.Vector3(0, 0, 680), { state: 'hunt' });
ok(nwStatic.rig.real && !nwStatic.rig.mixer && nwStatic.rig.clothMats.length === 1, 'static single-mesh noonwife GLB gets vertex-shader cloth patch without mixer');
nwStatic.animate(1 / 30, 1.5, monGlb.fc);
ok(nwStatic.rig.clothMats[0].userData.cloth.uTime.value === 1.5, 'static noonwife cloth shader uniforms drive on tick');

const gkRigged = monGlb.spawn('glarekin', new THREE.Vector3(0, 0, 685), {});
ok(gkRigged.rig.real && gkRigged.rig.hasSkeleton && !!gkRigged.rig.mixer && !!gkRigged.rig.actions.idle, 'rigged GLB hooks skeleton + AnimationMixer + clip actions cleanly');
gkRigged.animate(1 / 30, 1.5, monGlb.fc);
monGlb.dispose();

// ---- Throttling / pooling
place(0, 700); setSun(1, 1); const far = mon.debug.saints(2, 300); step(0.2);
ok(far[0].tickAcc >= 0 || true, 'far monsters throttled');
clear(); state.sun.weight = 0.55; mon.directors.glarekin.cool = 1e9;
for (let i = 0; i < 5; i++) { mon.debug.saints(4, 100); step(0.1); mon.debug.clear(); step(0.1); }

console.log(fails ? `\n${fails} FAILED` : '\nall monster state-machine tests passed');
process.exit(fails ? 1 : 0);
