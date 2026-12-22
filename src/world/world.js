import * as THREE from 'three';
import { heightAt, normalAt, regionAt, HEIGHT_MAX } from './heightfield.js';
import { wheatCover, canopyCover } from './placement.js';
import { ColliderSet, resolveCapsule, sunOcclusion, rayCast, rayHit } from './colliders.js';
import { SITES } from './sites.js';
import { sunDirection } from '../core/sun.js';
import { EV } from '../core/events.js';
import { U, BOW_N, setShaderQuality } from './shaderlib.js';
import { Jobs } from './jobs.js';
import { Terrain, buildHeightTexture } from './terrain.js';
import { Vegetation } from './vegetation.js';
import { ShadowRig } from './shadows.js';
import { Landmarks } from './landmarks.js';

/**
 * world module. Simulation (deterministic terrain, landmarks registry, exposure, colliders) + visible world:
 *   terrain.js    quadtree terrain tiles (worker-baked, geomorph + skirts), biome splat shader, hill-figure
 *   vegetation.js GPU-instanced wheat/grass/flowers/birch(LOD+impostors)/rocks/slabs/logs with wind + bow field
 *   landmarks.js  monoliths, skull (enterable), ribs, sign stone, tents, cairns, scarecrows, barrow, silo, camp props (+ colliders)
 *   shadows.js    camera-fitted cascaded sun shadows (+ heightfield shadow march + cloud shadow in shaderlib.js)
 * API (simulation, unchanged): heightAt groundHeight groundNormal(x,z,out) regionAt inWheat(x,z)->0..1 wheatCover windAt(x,z)->0..1
 *   exposureAt(x,z)|(pos[,sunDir]) raycastSun(pos) raycast(origin,dir,max) resolveCapsule(pos,r,h,stepH)->support y
 *   colliders {add,remove,query}  landmarks: Map id->{id,name,kind,region,pos:Vector3,object?,colliders?}
 *   addLandmark(id,pos,rot,scale,{colliders,object})
 * API (visual): visual {terrain, vegetation, landmarks, shadows, jobs}, stats() -> {tiles, tris, groundInst, treeInst, shadowPasses, ...}, setVisualDebug(name, bool)
 */
export default function create(ctx) {
  const group = new THREE.Group(); group.name = 'world';
  const set = new ColliderSet();
  const sun = new THREE.Vector3(); const bubbles = []; let sm = 1;
  const landmarks = new Map();
  for (const s of SITES) landmarks.set(s.id, { ...s, pos: new THREE.Vector3(s.x, heightAt(s.x, s.z), s.z), position: null });
  for (const l of landmarks.values()) l.position = l.pos;
  const _p = new THREE.Vector3(), _cam = new THREE.Vector3();
  const jobs = new Jobs(2), rig = new ShadowRig(ctx.renderer, ctx), terrain = new Terrain(ctx, jobs), veg = new Vegetation(ctx, jobs, rig.root);
  let lm = null;

  /* ---------------- exposure (gameplay, analytic) ---------------- */
  function sunVis(x, y, z, s) {
    let vis = 1, t = 1.5;
    while (t < 700 && y + s.y * t < HEIGHT_MAX) {
      const clr = y + s.y * t - heightAt(x + s.x * t, z + s.z * t);
      vis = Math.min(vis, Math.max(0, Math.min(1, clr / (0.4 + t * 0.04)))); if (vis <= 0) return 0; t *= 1.18;
    }
    return vis;
  }
  function exposure(x, y, z, s) {
    if (s.y <= 0.02) return 0;
    let e = sunVis(x, y, z, s); if (e <= 0) return 0;
    e *= 1 - sunOcclusion(set, x, y, z, s.x, s.y, s.z);
    e *= 1 - 0.78 * Math.min(1, canopyCover(x, y, z, s.x, s.y, s.z) / 0.85);
    const r = ctx.modules.byName.get('render');
    if (typeof r?.cloudShadowAt === 'function') { const c = r.cloudShadowAt(x, z); if (c > 0) e *= c < 0.4 ? 1 - 0.65 * c / 0.4 : Math.max(0, 0.35 * (1 - (c - 0.4) / 0.4)); }
    for (const b of bubbles) { const d = Math.hypot(x - b.x, y - b.y, z - b.z); if (d < b.r) e *= Math.max(0, Math.min(1, (d - (b.r - 1.2)) / 1.2)); }
    return e;
  }

  /* ---------------- cloud shadow: render.cloudShadowUniforms (R = opacity) mirrored into the world uniforms ---------------- */
  function updateCloudShadow() {
    const cu = ctx.modules.byName.get('render')?.cloudShadowUniforms; if (!cu) return;
    U.uCloudShadowMap.value = cu.uCloudShadowMap.value;
    if (cu.uCloudShadowMatrix.value) U.uCloudShadowMatrix.value.copy(cu.uCloudShadowMatrix.value);
    U.uCloudShadowParams.value.copy(cu.uCloudShadowParams.value);
  }

  /* ---------------- per-frame shader globals ---------------- */
  let windT = 0, lastPx = 0, lastPz = 0, windAng = 0.55;
  const bowN = { n: 0 };
  function updateGlobals(dt, t) {
    const hour = ctx.state.time.hour, r = ctx.modules.byName.get('render'), sd = r?.sunDir || sunDirection(hour, sun);
    U.uSunDirW.value.copy(sd); U.uTime.value = t;
    const L = r?.sun; const up = Math.max(0, sd.y);
    if (L) { U.uSunCol.value.set(L.color.r, L.color.g, L.color.b).multiplyScalar(L.intensity / Math.PI); }
    else U.uSunCol.value.set(1, 0.92, 0.75).multiplyScalar((0.2 + 4.5 * up) / Math.PI);
    const glow = THREE.MathUtils.smoothstep(sd.y, -0.02, 0.25); U.uFogGlow.value.set(0.55, 0.42, 0.26).multiplyScalar(glow * (1.0 - 0.45 * up));
    const wmul = api.windAt(); windAng += dt * 0.004 * Math.sin(t * 0.01); windT += dt * (0.35 + 1.4 * wmul);
    U.uWind.value.set(Math.cos(windAng), Math.sin(windAng), Math.min(1, wmul * 1.1), windT);
    // bow field: player + monsters.wheatDisturbers
    const pp = ctx.state.player.pos, B = U.uBow.value, D = U.uBowDir.value; let n = 0;
    const sp = dt > 0 ? Math.hypot(pp[0] - lastPx, pp[2] - lastPz) / dt : 0; const vx = dt > 0 ? (pp[0] - lastPx) / dt : 0, vz = dt > 0 ? (pp[2] - lastPz) / dt : 0; lastPx = pp[0]; lastPz = pp[2];
    if (sp > 0.4 && sp < 12) { B[n].set(pp[0], pp[2], 1.1, Math.min(1, sp * 0.18)); const l = Math.hypot(vx, vz) || 1; D[n].set(vx / l, vz / l, 0, 0); n++; }
    const dist = ctx.modules.byName.get('monsters')?.wheatDisturbers; let li = 0; const Ls = U.uLine.value, Lp = U.uLineP.value; Ls[0].set(0, 0, 0, 0); Lp[0].set(0, 0, 0, 0); Ls[1].set(0, 0, 0, 0); Lp[1].set(0, 0, 0, 0);
    if (dist) for (const d of dist) {
      if (n >= BOW_N - 1) break;
      if (d.line && li < 2) { Ls[li].set(d.x, d.z, d.line.x2, d.line.z2); Lp[li].set(Math.max(0, Math.min(1, d.line.progress)), 1, 1.5, 0); li++; }
      const s = d.strength ?? 0; if (s <= 0.01) continue;
      B[n].set(d.x, d.z, (d.radius || 1.5) * 1.7, Math.min(1.2, s)); D[n].set(d.dx || 0, d.dz || 0, 0, 0); n++;
      const tr = d.trail; if (tr) for (let k = tr.length - 1; k >= 0 && n < BOW_N; k -= 2) { const q = tr[k], ss = s * Math.max(0, 1 - q.age / 4) * 0.8; if (ss < 0.05) continue; B[n].set(q.x, q.z, (d.radius || 1.5) * 1.2, ss); D[n].set(d.dx || 0, d.dz || 0, 0, 0); n++; }
    }
    for (let k = n; k < BOW_N; k++) B[k].w = 0; bowN.n = n;
    updateCloudShadow();
  }

  let lastQ = null;
  const api = {
    name: 'world', deps: [], landmarks, chunks: terrain.tiles, colliders: Object.assign(set, { query(q) { const out = []; set.each(q.x, q.z, q.radius || 1, (c) => out.push({ min: { x: c.minx, y: c.miny, z: c.minz }, max: { x: c.maxx, y: c.maxy, z: c.maxz }, noRay: c.kind === 'sdf' })); return out; } }),
    visual: { terrain, vegetation: veg, get landmarks() { return lm; }, shadows: rig, jobs, uniforms: U },
    heightAt, groundHeight: heightAt, groundNormal: (x, z, o) => normalAt(x, z, o), regionAt,
    inWheat: (x, z) => wheatCover(x, z), wheatCover,
    windAt() { return Math.max(0, 1 - ctx.state.sun.weight * 1.05) * 0.6 + 0.1; },
    exposureAt(a, b, c) {
      if (typeof a === 'number') { sunDirection(ctx.state.time.hour, sun); return exposure(a, heightAt(a, b) + 1.6, b, c || sun); }
      const s = b || sunDirection(ctx.state.time.hour, sun); const p = a.x !== undefined ? a : _p.set(a[0], a[1], a[2]); return exposure(p.x, p.y, p.z, s);
    },
    raycastSun(pos) { sunDirection(ctx.state.time.hour, sun); return exposure(pos.x, pos.y, pos.z, sun) < 0.25; },
    raycast(o, d, max = 200) { const t = rayCast(set, o.x, o.y, o.z, d.x, d.y, d.z, max); return t < 0 ? null : { dist: t, normal: [rayHit.nx, rayHit.ny, rayHit.nz], collider: rayHit.collider }; },
    resolveCapsule: (pos, r, h, step) => resolveCapsule(set, pos, r, h, step), // -> shared {y: highest standable top|-Infinity, pushed}
    /** Register a landmark entry. extra: {colliders:[...] (already in `colliders`), object:Object3D}. */
    addLandmark(id, pos, rot = 0, scale = 1, extra = {}) {
      const x = pos.x ?? pos[0], z = pos.z ?? pos[2] ?? pos[1], y = pos.y ?? heightAt(x, z);
      const l = { id, kind: 'dynamic', pos: new THREE.Vector3(x, y, z), rot, scale, colliders: extra.colliders || [], object: extra.object || null }; l.position = l.pos; landmarks.set(id, l); return l;
    },
    _setCave(x, y, z, rx, ry, rz) { U.uCave.value.set(x, y, z, 0); U.uCaveR.value.set(rx, ry, rz); },
    onQuality(s) {
      const preset = ctx.quality?.preset || 'medium'; if (lastQ === preset + s.viewDist) return; lastQ = preset + s.viewDist;
      terrain.setQuality(s); veg.setQuality(s, preset); rig.setQuality(preset); setShaderQuality(preset);
    },
    async init() {
      ctx.scene.add(group); group.add(terrain.group, veg.group); group.add(rig.hook);
      ctx.bus.on(EV.SHADE_BUBBLE, (p) => { const q = p.position; bubbles.push({ x: q.x ?? q[0], y: q.y ?? q[1], z: q.z ?? q[2], r: p.radius, ttl: p.ttl }); });
      this.onQuality(ctx.quality.settings);
      const pp = ctx.state.player.pos; const cam = new THREE.Vector3(pp[0], pp[1] + 1.6, pp[2]);
      updateGlobals(0.016, 0);
      const t0 = performance.now();
      const prime = terrain.prime(cam);
      const hm = buildHeightTexture(jobs).catch((e) => console.warn('[world] heightmap', e));
      await Promise.all([prime, hm]);
      lm = new Landmarks(ctx, api, rig, veg); group.add(lm.group); await lm.build(set).catch((e) => console.error('[world] landmarks', e));
      Promise.all([lm._glb('chalk_boulder'), lm._glb('chalk_cliff_slab')]).then(([a, b]) => { if (a || b) api.rockGLB = veg.useGLB(a, b); }).catch(() => {});
      terrain.texReady = terrain.loadTextures().then((r) => { api.textures = r; return r; }).catch(() => null);
      veg.update(cam, 0); veg.lastScan.set(1e9, 0, 0);
      api.bootMs = performance.now() - t0;
    },
    update(dt, t) {
      for (let i = bubbles.length - 1; i >= 0; i--) if ((bubbles[i].ttl -= dt) <= 0) bubbles.splice(i, 1);
      const pp = ctx.state.player.pos; sm += (exposure(pp[0], pp[1] + 1.6, pp[2], sunDirection(ctx.state.time.hour, sun)) - sm) * Math.min(1, dt / 0.4); ctx.state.sun.exposure = sm;
      updateGlobals(dt, t || 0);
      _cam.set(pp[0], pp[1] + 1.6, pp[2]); terrain.update(_cam, dt, t || 0); veg.update(_cam, dt);
    },
    stats() {
      const r = ctx.renderer.info;
      return { tiles: terrain.stats.tiles, terrainTris: terrain.stats.tris, groundCells: veg.stats.groundCells, groundInst: veg.stats.groundInst, treeInst: veg.stats.treeInst, impostors: veg.stats.impostors, shadowPasses: rig.stats.passes, shadowMs: rig.stats.ms, jobsQueued: jobs.load, landmarkTris: lm?.stats.tris || 0, glb: lm?.stats.glb || [], calls: r.render.calls, tris: r.render.triangles, bootMs: api.bootMs };
    },
    /** 0..1: Yellow-tier eye tracking on birch knots (eyes shift up to 2 degrees toward the camera). */
    setEyeTracking(v) { U.uVeg.value.y = THREE.MathUtils.clamp(v, 0, 1); },
    setVisualDebug(name, on) { const o = { terrain: terrain.group, vegetation: veg.group, landmarks: lm?.group }[name]; if (o) o.visible = !!on; if (name === 'shadows') rig.enabled = !!on; },
    dispose() { jobs.dispose(); terrain.dispose(); veg.dispose(); rig.dispose(); group.removeFromParent(); },
  };
  return api;
}
