/** Node smoke test (no GL): terrain priming, vegetation cells, landmark geometry + collider registration, and perf-relevant counts. */
import * as THREE from 'three';
import { Jobs } from '../jobs.js';
import { Terrain } from '../terrain.js';
import { Vegetation } from '../vegetation.js';
import { Landmarks } from '../landmarks.js';
import { ColliderSet } from '../colliders.js';
import { heightAt } from '../heightfield.js';

const ctx = { assets: { load: async () => ({ userData: { placeholder: true } }) }, modules: { byName: new Map() } };
const jobs = new Jobs(2); console.log('jobs sync =', jobs.sync);
const terrain = new Terrain(ctx, jobs); terrain.setQuality({ viewDist: Number(process.env.VD || 1000) });
const spots = { camp: [0, 702], wood: [-300, -120], ridge: [520, -520], skull: [520, -535] };
for (const [name, [x, z]] of Object.entries(spots)) {
  const cam = new THREE.Vector3(x, heightAt(x, z) + 1.7, z); const t = performance.now();
  terrain.tiles.clear(); terrain.visible = []; terrain.group.clear();
  const ok = await terrain.prime(cam, 30000);
  console.log(name, 'prime', ok, (performance.now() - t).toFixed(0) + 'ms', 'tiles', terrain.stats.tiles, 'tris', terrain.stats.tris, 'cached', terrain.tiles.size);
}
const rig = { depthMat: new THREE.MeshBasicMaterial(), root: new THREE.Group(), addCaster(o) { this.root.add(o); } };
const veg = new Vegetation(ctx, jobs, rig.root); veg.setQuality({ grass: 1, viewDist: 1000 }, 'high');
const world = { landmarks: new Map(), addLandmark(id, pos, rot, scale, extra) { this.landmarks.set(id, { id, pos, ...extra }); }, _setCave() {} };
const set = new ColliderSet();
const lm = new Landmarks(ctx, world, rig, veg); const t0 = performance.now(); await lm.build(set);
console.log('landmarks', lm.group.children.length, 'objects; tris', Math.round(lm.stats.tris), 'meshes', lm.stats.meshes, 'colliders', set.all.size, 'ms', (performance.now() - t0).toFixed(0));
for (const [id, l] of world.landmarks) if (l.object) { let tr = 0; l.object.traverse?.((o) => { if (o.isMesh) tr += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); console.log('  ', id, Math.round(tr), 'tris', l.colliders?.length, 'cols'); }
for (const [name, [x, z]] of [['camp', [0, 700]], ['wood', [-300, -120]], ['wheat', [150, 200]]]) {
  const cam = new THREE.Vector3(x, heightAt(x, z) + 1.7, z); veg.lastScan.set(1e9, 0, 0); veg.ground.forEach((e) => veg._dropGround(e)); veg.ground.clear(); veg.statics.forEach((e) => veg._dropStatic(e)); veg.statics.clear();
  const t = performance.now(); veg.update(cam, 0);
  for (let i = 0; i < 4000 && jobs.load > 0; i++) { jobs.pump(50); await new Promise((r) => setTimeout(r, 0)); }
  veg.update(cam, 0); veg.lastPart.set(1e9, 0, 0); veg.update(cam, 0);
  let draws = 0, tris = 0; veg.group.traverse((o) => { if (o.isMesh && o.visible) { const g = o.geometry, per = g.index ? g.index.count / 3 : g.attributes.position.count / 3, n = g.instanceCount ?? 1; if (n > 0) { draws++; tris += per * n; } } });
  console.log(name, 'veg', (performance.now() - t).toFixed(0) + 'ms', 'ground cells', veg.stats.groundCells, 'inst', veg.stats.groundInst, 'trees(near)', veg.stats.treeInst, 'impostors', veg.stats.impostors, 'drawlike', draws, 'tris(all, uncull)', Math.round(tris));
}
process.exit(0);
