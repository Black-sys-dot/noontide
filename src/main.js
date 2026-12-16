import * as THREE from 'three';
import { bus } from './core/bus.js';
import { EV } from './core/events.js';
import { state } from './core/state.js';
import * as config from './core/config.js';
import { Input } from './core/input.js';
import { loadSave, writeSave } from './core/save.js';
import { Quality } from './core/quality.js';
import { ModuleManager } from './core/registry.js';
import { AssetLoader } from './assets/loader.js';
import { MODULES } from './modules.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9e2cf);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 3000);
loadSave();
const input = new Input(canvas);
const quality = new Quality(renderer);
const assets = new AssetLoader(renderer);
const ctx = { THREE, bus, EV, state, config, input, renderer, scene, camera, quality, assets, modules: null };
const mm = (ctx.modules = new ModuleManager(ctx));
MODULES.forEach((f) => mm.register(f));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); quality.apply(); });
bus.on(EV.QUALITY_CHANGE, ({ settings }) => mm.onQuality(settings));
window.noontide = ctx; // debug handle (also used by the ARG dev-console layer)

await mm.initAll();
bus.emit(EV.BOOT_DONE, {});
setInterval(writeSave, 15000); addEventListener('beforeunload', writeSave);

// perf: resolve modules once (no per-frame Map lookups). ?debug: per-frame renderer.info totals + CPU split in ctx.perf (shown by the HUD overlay).
const uiMod = mm.byName.get('ui'), audioMod = mm.byName.get('audio'), renderMod = mm.get('render');
const DBG = /[?&]debug/.test(location.search); if (DBG) renderer.info.autoReset = false;
const perf = ctx.perf = { updMs: 0, drawMs: 0, calls: 0, tris: 0, geos: 0, tex: 0, progs: 0, worst: 0 };
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const ms = now - last; last = now; const dt = Math.min(ms / 1000, 0.1);
  const t0 = DBG ? performance.now() : 0; if (DBG) renderer.info.reset();
  if (ctx.paused) { uiMod?.update?.(0, now / 1000); audioMod?.update?.(dt, now / 1000); } // world frozen; ui + audio (radio, ambience) keep running // ARG/UI layer: menus/journal/map/wireless freeze the world (ctx.paused set by ui)
  else {
  state.time.hour = (state.time.hour + dt * (ctx.timeScale ?? 1) * 24 / config.TIME.dayLengthSec) % 24; // clock is advanced here ONLY (monsters set ctx.timeScale=0.25 in riddles)
  if (input.isDown('debug')) state.time.hour = (state.time.hour + dt * 2) % 24; // hold ` to fast-forward
  mm.update(dt, now / 1000);
  }
  const t1 = DBG ? performance.now() : 0;
  renderMod.draw(dt);
  if (DBG) { const t2 = performance.now(), r = renderer.info; perf.updMs += ((t1 - t0) - perf.updMs) * 0.1; perf.drawMs += ((t2 - t1) - perf.drawMs) * 0.1; perf.calls = r.render.calls; perf.tris = r.render.triangles; perf.geos = r.memory.geometries; perf.tex = r.memory.textures; perf.progs = r.programs?.length | 0; perf.worst = Math.max(perf.worst * 0.99, ms); }
  input.endFrame(); quality.tick(ms);
});
