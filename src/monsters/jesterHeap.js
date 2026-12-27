/** The empty costume left on the ground after the jester's defeat (public/assets/fool/heap.glb, made by tools/fool/heap.py).
 *  Same drawn materials as the standing body: each vertex carries its place on the figure (_REST), which the shader paints from.
 *  Put `object` on the ground at the impact point (its flat underside is 3 cm below its origin). Light comes from foolShared, as for the jester. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dress, foolShared } from './foolToon.js';

export async function loadHeap(base = '/assets/fool/') {
  const gltf = await new GLTFLoader().loadAsync(base + 'heap.glb?' + Date.now());
  if (!foolShared.uFront.value) {      // normally loaded with the head already
    const front = await new THREE.TextureLoader().loadAsync(base + 'front.png?' + Date.now());
    front.colorSpace = THREE.NoColorSpace; front.anisotropy = 8; foolShared.uFront.value = front;
  }
  const object = gltf.scene, mats = {};
  dress(object, mats, [0.0, 2.7]);
  for (const m of Object.values(mats)) if (m.name !== 'fool-ink') { m.defines.REST = 1; m.needsUpdate = true; }
  object.traverse((o) => { if (o.isMesh && !/_ink$/.test(o.name)) { o.castShadow = true; o.receiveShadow = false; } });
  return { object, mats, update() {} };      // nothing moves; same call as the jester's so the game can treat them alike
}
