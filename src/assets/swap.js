import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Generic placeholder -> GLB swap (monsters, landmarks/props, weapons).
 *   const m = await swapIn(ctx, 'some_id', { height: 3.2, lodDist: [60, 160], rotY: Math.PI });  // null if no GLB exists
 *   parent.add(m.root)  // THREE.LOD (auto switches by camera distance), fitted to `height` (default manifest real_world_height_m), pivot at base, front -Z -> +Z via rotY
 *   m.mixer (if clips), m.clips; unrigged models: animate m.root with procedural bob/sway/snaps (root is a plain Group wrapper).
 * Returns null when files are missing so callers keep their procedural placeholder.
 */
export async function swapIn(ctx, id, { height, lodDist = [60, 160], rotY = 0, centre = false, maxLod = 2 } = {}) {
  const lods = [];
  for (let l = 0; l <= maxLod; l++) { try { const g = await ctx.assets.load(id, { lod: l }); if (!g.userData.placeholder) lods.push(g); else if (l === 0) return null; } catch (e) { if (l === 0) return null; } }
  if (!lods.length) return null;
  const def = lods[0].userData.def, H = height || def?.real_world_height_m || 1;
  const root = new THREE.Group(); root.name = id + '_swap'; const lod = new THREE.LOD(); root.add(lod);
  const bb = new THREE.Box3().setFromObject(lods[0], true), sc = H / Math.max(0.01, bb.max.y - bb.min.y);
  const inst = lods.map((src, i) => {
    const g = i === 0 ? src : cloneSkinned(src); g.userData.animations = src.userData.animations;
    g.scale.setScalar(sc); g.position.set(centre ? -(bb.min.x + bb.max.x) / 2 * sc : 0, -bb.min.y * sc, centre ? -(bb.min.z + bb.max.z) / 2 * sc : 0);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = i < 2; o.receiveShadow = true; o.frustumCulled = o.isSkinnedMesh ? false : true; } });
    const w = new THREE.Group(); w.rotation.y = rotY; w.add(g); lod.addLevel(w, i === 0 ? 0 : lodDist[i - 1] ?? lodDist[lodDist.length - 1] * i); return g;
  });
  const clips = lods[0].userData.animations || []; const mixer = clips.length ? new THREE.AnimationMixer(inst[0]) : null;
  const actions = {}; if (mixer) for (const c of clips) actions[c.name] = mixer.clipAction(c);
  return { root, lod, mixer, clips, actions, scale: sc, height: H, update: (dt) => mixer?.update(dt) };
}
