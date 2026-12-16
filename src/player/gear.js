import * as THREE from 'three';
import { EV } from '../core/events.js';
import { setState } from '../core/state.js';
import { sunElevation, sunAzimuthDeg, shadowBearingDeg } from '../core/sun.js';

/**
 * Surveyor kit logic owned by the player module: smoked goggles (G), sun-compass (Q + wheel), field camera (F).
 * (Umbral lantern + shade grenades live in combat/.)
 *
 * Flags other modules can read:
 *   state.player.gear.goggles / .compass / .camera / .lantern   (booleans, change via EV.GEAR_TOGGLE + state:change)
 *   player.fx.goggles   0..1 smoothed   player.fx.glareMul  (1 normally, 0.55 with goggles: render scales glare/bloom/shimmer)
 *   player.fx.vignette  0..1 peripheral-awareness loss     player.compass  (readout object, see below)
 */
const D2R = Math.PI / 180;
export const PHOTO = { w: 240, h: 160, jpeg: 0.62, max: 24, cooldown: 1.1, fov: 42 };
const hourClock = (h) => { const hh = Math.floor(h) % 24, mm = Math.floor((h - Math.floor(h)) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function createGear(ctx, player) {
  const { input, bus, state, renderer, scene } = ctx;
  const gear = state.player.gear;
  for (const k of ['goggles', 'compass', 'camera', 'lantern']) gear[k] = !!gear[k];
  gear.camera = false; // never start with the camera raised

  const compass = {
    on: !!gear.compass, obscured: false, headingDeg: 0, cardinal: 'N', hour: 8, clock: '08:00', azimuthDeg: 0, elevationDeg: 0, shadowBearingDeg: 0,
    shadowLenRatio: 0, shadowDir: new THREE.Vector3(), // unit vector (x,z) the true shadow falls toward
    scrubsLeft: 3, ghost: { active: false, hour: 12, clock: '12:00', bearingDeg: 0, dir: new THREE.Vector3(), lenRatio: 0 },
    builtinHud: true,
  };
  let scrubClock = 0, gesture = false;
  const flags = state.flags;

  const photoCam = new THREE.PerspectiveCamera(PHOTO.fov, PHOTO.w / PHOTO.h, 0.1, 2500);
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere();
  let rt = null, px = null, cvs = null, cx = null, img = null, photoCd = 0, prevMode = null;

  function setGear(name, on, silent) {
    if (gear[name] === on) return;
    setState('player.gear.' + name, on);
    if (!silent) bus.emit(EV.GEAR_TOGGLE, { gear: name, on });
  }
  const refreshScrubs = () => {
    const day = state.time.day; if (!flags.compassScrubs || flags.compassScrubs.day !== day) flags.compassScrubs = { day, used: 0 };
    compass.scrubsLeft = Math.max(0, 3 - flags.compassScrubs.used);
  };
  function shadowVec(hour, outDir) {
    const b = shadowBearingDeg(hour) * D2R; outDir.set(Math.sin(b), 0, -Math.cos(b)); const el = sunElevation(hour);
    return el > 0.02 ? 1 / Math.tan(el) : 0;
  }
  function fireToast(text) { bus.emit(EV.TOAST, { text, ms: 2500 }); }

  const api = {
    gear, compass, album: state.arg.photos, get cameraUp() { return gear.camera; }, photoCooldown: () => photoCd,
    toggle(name) { setGear(name, !gear[name]); },
    setGear,
    update(dt, mouse) {
      refreshScrubs();
      if (!player.dead) {
        if (input.wasPressed('goggles')) { setGear('goggles', !gear.goggles); player.surveyor?.setGoggles(gear.goggles); }
        if (input.wasPressed('compass')) { setGear('compass', !gear.compass); if (!gear.compass) compass.ghost.active = false; }
        if (input.wasPressed('camera')) {
          setGear('camera', !gear.camera);
          if (gear.camera) { prevMode = player.camMode; player.setCamMode('first'); } else if (prevMode) { player.setCamMode(prevMode); prevMode = null; }
        }
      }
      compass.on = gear.compass;
      // --- compass readout (cheap; always up to date so UI can poll even if hidden)
      const hour = state.time.hour; compass.hour = hour; compass.clock = hourClock(hour);
      const hd = ((-player.yaw / D2R) % 360 + 360) % 360; compass.headingDeg = hd; compass.cardinal = CARD[Math.round(hd / 45) % 8];
      compass.azimuthDeg = sunAzimuthDeg(hour); compass.elevationDeg = sunElevation(hour) / D2R; compass.shadowBearingDeg = shadowBearingDeg(hour);
      compass.shadowLenRatio = shadowVec(hour, compass.shadowDir);
      compass.obscured = gear.goggles; // goggles darken the dial (GDD)
      // scrubbing: a gesture = wheel ticks within 1.4 s of each other; costs one of 3 scrubs/day when it begins
      scrubClock -= dt; if (scrubClock <= 0) gesture = false;
      if (gear.compass && !compass.obscured && mouse.wheel !== 0) {
        if (!gesture && compass.scrubsLeft <= 0 && !compass.ghost.active) fireToast('The needle will not settle again today.');
        else {
          if (!gesture) { if (!compass.ghost.active) { compass.ghost.hour = hour; } if (compass.scrubsLeft > 0) { flags.compassScrubs.used++; compass.scrubsLeft--; gesture = true; compass.ghost.active = true; } }
          if (gesture) {
            compass.ghost.hour = (compass.ghost.hour + Math.sign(mouse.wheel) * -0.25 + 24) % 24; scrubClock = 1.4;
            compass.ghost.clock = hourClock(compass.ghost.hour); compass.ghost.lenRatio = shadowVec(compass.ghost.hour, compass.ghost.dir); compass.ghost.bearingDeg = shadowBearingDeg(compass.ghost.hour);
            bus.emit(EV.COMPASS_SCRUB, { hour: compass.ghost.hour, bearingDeg: compass.ghost.bearingDeg, scrubsLeft: compass.scrubsLeft });
          }
        }
        mouse.wheel = 0; // consume
      }
      if (!gear.compass) compass.ghost.active = false;
      if (photoCd > 0) photoCd -= dt;
    },
    /** Field camera: renders an offscreen low-res capture; emits PHOTO_RENDER (begin/end) and PHOTO_TAKEN. Returns photo record or null. */
    takePhoto() {
      if (!gear.camera || photoCd > 0 || player.dead) return null;
      if ((state.inventory.plates | 0) <= 0) { fireToast('No plates left.'); photoCd = 0.6; return null; }
      photoCd = PHOTO.cooldown; state.inventory.plates--;
      if (!rt) {
        rt = new THREE.WebGLRenderTarget(PHOTO.w, PHOTO.h, { depthBuffer: true, type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
        px = new Uint8Array(PHOTO.w * PHOTO.h * 4); cvs = document.createElement('canvas'); cvs.width = PHOTO.w; cvs.height = PHOTO.h; cx = cvs.getContext('2d'); img = cx.createImageData(PHOTO.w, PHOTO.h);
      }
      // photo camera sits at the eyes, looking down the aim direction
      const eye = player.eyePos(photoCam.position); photoCam.position.copy(eye);
      photoCam.quaternion.copy(ctx.camera.quaternion); photoCam.fov = Math.min(PHOTO.fov, ctx.camera.fov); photoCam.updateProjectionMatrix(); photoCam.updateMatrixWorld(true);
      pm.multiplyMatrices(photoCam.projectionMatrix, photoCam.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
      const payload = { phase: 'begin', camera: photoCam, frustum, revealed: [], glyphs: [], tags: [], hour: state.time.hour, position: photoCam.position };
      // default: every monster inside the frustum within 160 m is "seen"
      const mons = ctx.modules.byName.get('monsters'); const list = mons?.all;
      if (list) for (const m of (list.values ? list.values() : list)) {
        if (!m?.pos || m.dead) continue; const h = m.height || 1.8;
        sph.center.set(m.pos.x, m.pos.y + h * 0.5, m.pos.z); sph.radius = Math.max(h * 0.6, m.radius || 0.5);
        if (sph.center.distanceTo(photoCam.position) < 160 && frustum.intersectsSphere(sph)) payload.revealed.push(m.id);
      }
      bus.emit(EV.PHOTO_RENDER, payload); // listeners show photo-only things (Glarekin, ghost graffiti ...)
      const vis = player.model.visible; player.model.visible = false;
      const prevRT = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, photoCam); renderer.setRenderTarget(prevRT);
      player.model.visible = vis;
      payload.phase = 'end'; bus.emit(EV.PHOTO_RENDER, payload);
      // HDR scene -> render.tonemapForCapture -> sRGB RGBA8 target (exposure + ACES + core grade, same as the main view)
      const rmod = ctx.modules.byName.get('render'); let srgb = false, src = rt;
      if (rmod?.tonemapForCapture) { try { src = rmod.tonemapForCapture(rt) || rt; srgb = src !== rt; } catch (e) { console.warn('[gear] tonemapForCapture', e); src = rt; } }
      renderer.readRenderTargetPixels(src, 0, 0, PHOTO.w, PHOTO.h, px);
      // grade: exposure, sRGB, sepia-ish, vignette, grain; flip Y
      const d = img.data, W = PHOTO.w, H = PHOTO.h;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const si = ((H - 1 - y) * W + x) * 4, di = (y * W + x) * 4;
        const vx = x / W - 0.5, vy = y / H - 0.5, vig = 1 - (vx * vx + vy * vy) * 1.5, n = (Math.random() - 0.5) * 0.06;
        let r = px[si] / 255, g = px[si + 1] / 255, b = px[si + 2] / 255;
        if (!srgb) { r = Math.pow(Math.min(1, r * 0.9), 1 / 2.2); g = Math.pow(Math.min(1, g * 0.9), 1 / 2.2); b = Math.pow(Math.min(1, b * 0.9), 1 / 2.2); }
        const l = r * 0.3 + g * 0.59 + b * 0.11;
        r = (r * 0.45 + (l * 1.08) * 0.55 + n) * vig; g = (g * 0.45 + (l * 0.96) * 0.55 + n) * vig; b = (b * 0.45 + (l * 0.78) * 0.55 + n) * vig;
        d[di] = r * 255; d[di + 1] = g * 255; d[di + 2] = b * 255; d[di + 3] = 255;
      }
      cx.putImageData(img, 0, 0);
      const rec = {
        id: 'ph' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), day: state.time.day, hour: state.time.hour,
        pos: [player.pos.x, player.pos.y, player.pos.z], yaw: player.yaw, pitch: player.pitch, uri: cvs.toDataURL('image/jpeg', PHOTO.jpeg),
        revealed: payload.revealed.slice(), glyphs: payload.glyphs.slice(), tags: payload.tags.slice(),
      };
      const album = state.arg.photos; album.push(rec); while (album.length > PHOTO.max) album.shift();
      bus.emit(EV.PHOTO_TAKEN, { id: rec.id, revealed: rec.revealed, glyphs: rec.glyphs, tags: rec.tags, record: rec });
      player.fx.flash = 1;
      return rec;
    },
    dispose() { rt?.dispose(); },
  };
  return api;
}
