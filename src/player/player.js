import * as THREE from 'three';
import { EV } from '../core/events.js';
import { setState } from '../core/state.js';
import { sunweight } from '../core/sun.js';
import { createWorldAdapter } from './worldAdapter.js';
import { PlayerMotor, MOVE } from './movement.js';
import { CameraRig, CAM } from './cameraRig.js';
import { createSurveyor } from './surveyor.js';
import { createGear } from './gear.js';
import { createGearHud } from './gearHud.js';
import { DreadMeter } from './dread.js';

/**
 * player module (Surveyor): controller, cameras, kit, dread/health.
 *
 * PUBLIC API (docs/TECH.md 5.4 + extras)
 *   pos (Vector3, feet)  vel  yaw  pitch  camMode('first'|'third')  model (Object3D)  surveyor  sockets {handR,handL,head}
 *   eyePos(out)  aimRay(out:{origin,dir})  -> camera-centre ray (third person: starts at the head plane, never behind the player)
 *   hurt(n, source)  heal(n)  applyImpulse(vx,vy,vz)  stun(sec)  kick(pitchRad,yawRad)  addTrauma(0..1)  teleport(x,z)  respawn()
 *   setCamMode(m)  toggleCamMode()  swapShoulder()  frozen (UI sets true while menus/riddles are open)
 *   aiming  sprinting  crouching  onGround  speed  noise(0..1.5 decaying; footsteps/gunshots)  dead
 *   stamina  dread (0..100)  dreadMeter  detectionMul (1.5 when dread maxed)  exposure (smoothed 0..1)
 *   gear{goggles,compass,camera,lantern}  compass (readout)  album  takePhoto()  toggleGear(name)
 *   fx {goggles,glareMul,vignette,dreadWhite,blackout,hurt,flash}   rig (CameraRig)   hud (gear HUD; set hud.enabled=false to replace)
 * EVENTS emitted: PLAYER_HURT/DIED/HEAL/RESPAWN, PLAYER_FOOTSTEP, PLAYER_JUMP/LAND, PLAYER_DREAD, PLAYER_BLEACH, CAMERA_MODE,
 *   GEAR_TOGGLE, COMPASS_SCRUB, PHOTO_RENDER, PHOTO_TAKEN.
 * state written: state.player.{pos,yaw,pitch,hp,dread,stamina,camera,shoulder,gear}, state.sun.exposure
 */
const TAU = Math.PI * 2;
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
const SURFACE = { ridge: 'chalk', wood: 'leaf', flats: 'dust', lake: 'dust', steppe: 'wheat' };

export default function create(ctx) {
  const { input, camera, scene, bus, state } = ctx;
  const adapter = createWorldAdapter(ctx);
  const motor = new PlayerMotor(adapter);
  const rig = new CameraRig(camera, adapter);
  const dreadMeter = new DreadMeter();
  const pos = motor.pos;
  const model = new THREE.Group(); model.name = 'player_model';
  let surveyor = null, gear = null, hud = null;
  let yaw = state.player.yaw || 0, pitch = state.player.pitch || 0, bodyYaw = yaw, prevBodyYaw = yaw, bodyDir = 1;
  let camMode = state.player.camera === 'first' ? 'first' : 'third';
  rig.mode = camMode; rig.blend = camMode === 'third' ? 1 : 0; rig.side = rig.sideS = state.player.shoulder === -1 ? -1 : 1;
  const spawn = new THREE.Vector3(0, 0, 700);
  const fx = { goggles: 0, glareMul: 1, vignette: 0, dreadWhite: 0, blackout: 0, hurt: 0, flash: 0, dread: 0 };
  const bleach = { active: false, t: 0, moved: false };
  const anim = { groundAt: null, speed: 0, crouch: 0, grounded: true, vy: 0, turnRate: 0, phase: 0, aim: 0, aimPitch: 0, armed: 0, fwd: 0, right: 0, accelFwd: 0, accelRight: 0, camera: 0, dir: 1 };
  const camParams = { pos, yaw: 0, pitch: 0, crouchT: 0, speed: 0, phase: 0, grounded: true, lateral: 0, aim: false, sprint: false, fovBase: 70, adsFovMul: 1, dread: 0, moveN: 0 };
  const scratch = new THREE.Vector3(), scratch2 = new THREE.Vector3();
  const sockets = { handR: null, handL: null, head: null };
  let hpDeadTimer = 0, lastExposure = 1, lastDreadEmit = 0, lastStage = 0, noise = 0, bodyHidden = '';
  let prevLeft = false, frozenByUI = false, expSmooth = 1, aimingNow = false;
  const combat = () => ctx.modules.byName.get('combat');

  const api = {
    name: 'player', deps: ['world'],
    pos, vel: motor.vel, model, sockets, motor, rig, fx, dreadMeter,
    get yaw() { return yaw; }, set yaw(v) { yaw = v; }, get pitch() { return pitch; }, set pitch(v) { pitch = v; },
    get camMode() { return camMode; }, get surveyor() { return surveyor; },
    get frozen() { return frozenByUI; }, set frozen(v) { frozenByUI = !!v; },
    get aiming() { return aimingNow; }, get sprinting() { return motor.sprinting; }, get crouching() { return motor.crouchT > 0.5; },
    get onGround() { return motor.onGround; }, get speed() { return motor.speed; }, get stamina() { return motor.stamina; },
    get dread() { return dreadMeter.value; }, get detectionMul() { return dreadMeter.maxed ? 1.5 : 1; }, get exposure() { return expSmooth; },
    get noise() { return noise; }, set noise(v) { noise = Math.max(noise, v); }, dead: false, get bodyYaw() { return bodyYaw; },
    get gear() { return gear?.gear || state.player.gear; }, get compass() { return gear?.compass; }, get album() { return state.arg.photos; },
    get hud() { return hud; }, get crouchT() { return motor.crouchT; }, get height() { return motor.height; },
    toggleGear(n) { gear?.toggle(n); }, takePhoto() { return gear?.takePhoto() || null; },
    eyePos(out = new THREE.Vector3()) { return out.set(pos.x, pos.y + THREE.MathUtils.lerp(CAM.eye, CAM.crouchEye, motor.crouchT), pos.z); },
    aimRay(out = { origin: new THREE.Vector3(), dir: new THREE.Vector3() }) { out.origin.copy(rig.aimOrigin); out.dir.copy(rig.aimDir); return out; },
    setCamMode(m) { if (m === camMode) return; camMode = m; rig.setMode(m); state.player.camera = m; bus.emit(EV.CAMERA_MODE, { mode: m }); },
    toggleCamMode() { api.setCamMode(camMode === 'third' ? 'first' : 'third'); },
    swapShoulder() { rig.toggleSide(); state.player.shoulder = rig.side; },
    kick(p, y = 0) { rig.kick(p, y); }, addTrauma(a) { rig.addTrauma(a); },
    applyImpulse(vx, vy, vz) { motor.impulse(vx, vy, vz); }, stun(s) { motor.stun = Math.max(motor.stun, s); },
    teleport(x, z, y) { const gy = adapter.heightAt(x, z); motor.teleport(x, y ?? gy, z); rig.snap(); },
    hurt(n, source) {
      if (api.dead || n <= 0) return;
      state.player.hp = Math.max(0, state.player.hp - n); fx.hurt = Math.min(1, fx.hurt + 0.4 + n * 0.01); rig.addTrauma(0.25 + n * 0.01);
      bus.emit(EV.PLAYER_HURT, { amount: n, source, hp: state.player.hp });
      if (state.player.hp <= 0) { api.dead = true; hpDeadTimer = 0; bus.emit(EV.PLAYER_DIED, { source }); }
    },
    heal(n) { if (api.dead) return; state.player.hp = Math.min(100, state.player.hp + n); bus.emit(EV.PLAYER_HEAL, { amount: n, hp: state.player.hp }); },
    respawn() {
      api.dead = false; state.player.hp = 100; dreadMeter.reset(0); bleach.active = false; fx.blackout = 0;
      api.teleport(spawn.x, spawn.z); bus.emit(EV.PLAYER_RESPAWN, { pos });
    },
    autoRespawn: true,
    async init() {
      const sp = state.player.pos; pos.set(sp[0], 0, sp[2]); spawn.set(0, 0, 700);
      pos.y = adapter.heightAt(pos.x, pos.z); motor.onGround = true;
      if (!(state.player.hp > 0)) state.player.hp = 100;
      dreadMeter.value = Math.min(100, Math.max(0, state.player.dread || 0)); motor.stamina = state.player.stamina ?? 100;
      scene.add(model);
      try { surveyor = await createSurveyor(ctx); model.add(surveyor.root); sockets.handR = surveyor.sockets.handR; sockets.handL = surveyor.sockets.handL; sockets.head = surveyor.sockets.head; }
      catch (e) { console.error('[player] surveyor failed, using capsule', e); const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8), new THREE.MeshStandardMaterial({ color: 0xc9a46a })); m.position.y = 0.85; model.add(m); }
      if (!sockets.handR) { sockets.handR = new THREE.Group(); model.add(sockets.handR); sockets.handR.position.set(-0.25, 1.0, 0.2); }
      if (surveyor) surveyor.setGoggles(!!state.player.gear.goggles);
      if (surveyor?.fire) { bus.on?.(EV.WEAPON_FIRED, () => surveyor.fire()); bus.on?.(EV.WEAPON_RELOAD, (e) => { if (e?.phase === 'start') surveyor.reload(); }); }
      gear = createGear(ctx, api); hud = createGearHud(); camera.near = 0.08; camera.updateProjectionMatrix();
      rig.snap();
    },
    update(dt, t) {
      const mouse = input.mouse, S = state.settings;
      const cmb = combat();
      if (api.dead) {
        hpDeadTimer += dt; fx.hurt = Math.max(fx.hurt, 0.5); fx.blackout = Math.min(1, hpDeadTimer / 2.5);
        if (hpDeadTimer > 5 && api.autoRespawn) api.respawn();
        motor.update(dt, { frozen: true, mx: 0, mz: 0 }, yaw); mouse.dx = mouse.dy = 0;
        finishFrame(dt, cmb); return;
      }
      const frozen = frozenByUI || bleach.active;
      // ---- look
      const fovRatio = camera.fov / (S.fov || 70);
      const sens = 0.0022 * (S.sens ?? 1) * (aimingNow || gear?.gear.camera ? fovRatio : 1);
      if (!frozen) { yaw -= mouse.dx * sens; pitch = THREE.MathUtils.clamp(pitch + (S.invertY ? 1 : -1) * mouse.dy * sens, -1.45, 1.45); }
      yaw = ((yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
      // ---- toggles
      if (!frozen) {
        if (input.wasPressed('toggleView') && !gear?.gear.camera) api.toggleCamMode();
        if (input.wasPressed('shoulder')) api.swapShoulder();
      }
      if (gear) gear.update(frozen ? 0 : dt, mouse);
      // ---- movement
      const k = (a) => (input.isDown(a) ? 1 : 0);
      const wantAim = !frozen && mouse.right && !!cmb?.canAim && !gear?.gear.camera;
      aimingNow = wantAim;
      const cmd = { frozen, mx: k('right') - k('left'), mz: k('forward') - k('back'), run: input.isDown('run'), crouch: input.isDown('crouch'), jump: input.wasPressed('jump') || (input.isDown('jump') && false), aim: wantAim };
      if (!frozen && gear?.gear.camera && mouse.left && !prevLeft) gear.takePhoto();
      prevLeft = mouse.left;
      motor.update(dt, cmd, yaw);
      if (motor.justJumped) bus.emit(EV.PLAYER_JUMP, {});
      if (motor.justLanded) { rig.landed(motor.landSpeed); bus.emit(EV.PLAYER_LAND, { speed: motor.landSpeed }); noise = Math.max(noise, Math.min(1, motor.landSpeed * 0.1)); }
      if (motor.stepped >= 0) {
        const run = motor.sprinting, crouch = motor.crouchT > 0.5, loud = (crouch ? 0.2 : run ? 0.9 : 0.5) * Math.min(1, 0.4 + motor.speed / 5);
        noise = Math.max(noise, loud);
        bus.emit(EV.PLAYER_FOOTSTEP, { foot: motor.stepped, pos, speed: motor.speed, loudness: loud, surface: SURFACE[adapter.region(pos.x, pos.z)] || 'dust', crouch, run });
      }
      noise = Math.max(0, noise - dt * 1.4);
      finishFrame(dt, cmb);
    },
    lateUpdate() {
      camera.position.copy(rig.position); camera.rotation.set(rig.outPitch, rig.outYaw, rig.roll);
    },
    onQuality() {},
    dispose() { gear?.dispose(); hud?.dispose(); model.removeFromParent(); },
  };

  // ---------------------------------------------------------------- per-frame tail (shared by alive/dead)
  function finishFrame(dt, cmb) {
    const S = state.settings;
    // --- exposure (world exposure x shade bubbles) + sunweight -> dread
    let e = adapter.exposureAt(pos.x, pos.z); if (e == null) e = adapter.world?.raycastSun?.(pos) ? 0 : 1;
    if (cmb?.shadeAt && cmb.shadeAt(pos)) e = 0;
    expSmooth = damp(expSmooth, Math.min(1, Math.max(0, e)), 6, dt); state.sun.exposure = expSmooth;
    const gogglesOn = !!state.player.gear.goggles;
    fx.goggles = damp(fx.goggles, gogglesOn ? 1 : 0, 9, dt); fx.glareMul = 1 - 0.45 * fx.goggles; fx.vignette = fx.goggles;
    const weight = state.sun.weight > 0 ? state.sun.weight : sunweight(state.time.hour);
    if (!api.dead && !bleach.active) {
      const trig = dreadMeter.step(dt, expSmooth, weight, { lantern: !!state.player.gear.lantern, glareMul: fx.glareMul });
      if (trig) startBleach();
    }
    const v = dreadMeter.value; state.player.dread = v; state.player.stamina = motor.stamina;
    if (Math.abs(v - lastDreadEmit) >= 1 || dreadMeter.stage !== lastStage) { bus.emit(EV.PLAYER_DREAD, { value: v, prev: lastDreadEmit, stage: dreadMeter.stage, maxed: dreadMeter.maxed }); lastDreadEmit = v; lastStage = dreadMeter.stage; }
    const dl = dreadMeter.level; fx.dread = dl;
    const white = dl > 0.66 ? Math.pow((dl - 0.66) / 0.34, 2) * (0.7 + 0.15 * Math.sin(performance.now() * 0.004)) : 0;
    fx.dreadWhite = damp(fx.dreadWhite, white, 4, dt);
    if (bleach.active) updateBleach(dt);
    fx.hurt = Math.max(0, fx.hurt - dt * 1.6); fx.flash = Math.max(0, fx.flash - dt * 5);
    if (!api.dead && !bleach.active) fx.blackout = Math.max(0, fx.blackout - dt * 1.5);

    // --- body facing (third person): face movement, or camera while aiming/firing/FP
    const vx = motor.vel.x, vz = motor.vel.z, sp = motor.speed;
    const faceCam = camMode === 'first' || aimingNow || gear?.gear.camera || cmb?.recentlyFired;
    let target = bodyYaw;
    if (faceCam) target = yaw;
    else if (sp > 0.6) target = Math.atan2(-vx, -vz);
    else if (Math.abs(angDiff(bodyYaw, yaw)) > 1.25) target = yaw;
    bodyYaw += angDiff(bodyYaw, target) * (1 - Math.exp(-(faceCam ? 16 : 11) * dt));
    const turnRate = angDiff(prevBodyYaw, bodyYaw) / Math.max(dt, 1e-4); prevBodyYaw = bodyYaw;
    const sb = Math.sin(bodyYaw), cb = Math.cos(bodyYaw);
    const fwdB = -sb * vx - cb * vz, rightB = cb * vx - sb * vz;
    bodyDir = damp(bodyDir, fwdB < -0.4 && Math.abs(fwdB) > Math.abs(rightB) ? -1 : 1, 14, dt);

    // --- camera rig
    const adsMul = gear?.gear.camera ? 0.62 : (aimingNow ? (cmb?.adsFovMul ?? 0.8) : 1);
    const cp = camParams; cp.yaw = yaw; cp.pitch = pitch; cp.crouchT = motor.crouchT; cp.speed = sp; cp.phase = motor.phase; cp.grounded = motor.onGround;
    cp.lateral = motor.rightSpeed; cp.aim = aimingNow || !!gear?.gear.camera; cp.sprint = motor.sprinting; cp.fovBase = S.fov || 70; cp.adsFovMul = adsMul; cp.dread = dl;
    rig.update(dt, cp);

    // --- model
    model.position.copy(pos); model.rotation.y = bodyYaw + Math.PI;
    if (surveyor) {
      const a = anim; a.speed = sp; a.crouch = motor.crouchT; a.grounded = motor.onGround; a.vy = motor.vel.y; a.turnRate = turnRate; a.phase = motor.phase;
      a.aim = aimingNow ? 1 : 0; a.aimPitch = pitch; a.armed = cmb?.armed ? 1 : 0; a.fwd = fwdB; a.right = rightB; a.accelFwd = motor.accelFwd; a.accelRight = motor.accelRight; a.camera = gear?.gear.camera ? 1 : 0; a.dir = bodyDir;
      a.groundAt = adapter.heightAt ? (x, z) => adapter.heightAt(x, z) : null;
      surveyor.update(dt, a);
      const wantVis = rig.blend < 0.03 ? 'shadow' : (rig.blend > 0.9 && rig.camDist < 0.7 ? 'shadow' : 'full');
      if (wantVis !== bodyHidden) { bodyHidden = wantVis; surveyor.setVisibility(wantVis); }
    }
    // --- persistence
    const sp3 = state.player.pos; sp3[0] = pos.x; sp3[1] = pos.y; sp3[2] = pos.z; state.player.yaw = yaw; state.player.pitch = pitch;
    hud?.update(fx, gear.compass, state.inventory.plates | 0, !!gear?.gear.camera);
  }

  // ---------------------------------------------------------------- bleach-out (dread 100 for 8 s)
  function startBleach() { bleach.active = true; bleach.t = 0; bleach.moved = false; bus.emit(EV.PLAYER_BLEACH, { phase: 'begin', pos }); }
  function updateBleach(dt) {
    bleach.t += dt;
    if (bleach.t < 1.8) fx.blackout = Math.min(1, bleach.t / 1.8);
    else {
      if (!bleach.moved) {
        bleach.moved = true;
        const p = findShade(); if (p) api.teleport(p.x, p.z);
        const inv = state.inventory; for (const k of ['revolverAmmo', 'carbineAmmo', 'silver', 'oil', 'plates']) inv[k] = Math.floor((inv[k] || 0) * 0.9);
        dreadMeter.reset(55); motor.vel.set(0, 0, 0); bus.emit(EV.PLAYER_BLEACH, { phase: 'wake', pos });
        bus.emit(EV.TOAST, { text: 'You wake in the shade. Something is missing from the satchel.', ms: 4000 });
      }
      fx.blackout = Math.max(0, 1 - (bleach.t - 1.8) / 2.5); if (bleach.t > 4.3) bleach.active = false;
    }
  }
  function findShade() {
    if (adapter.exposureAt(pos.x, pos.z) == null) return null;
    const R = [8, 16, 28, 45, 70, 100, 140];
    for (const r of R) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + r * 0.37, x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
      if ((adapter.exposureAt(x, z) ?? 1) <= 0.05) { adapter.normal(x, z, scratch); if (scratch.y > 0.8) return scratch2.set(x, 0, z); }
    }
    return null;
  }

  return api;
}
