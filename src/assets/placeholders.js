import * as THREE from 'three';
/** Colour-coded placeholder meshes so the game runs with zero generated assets. Sized from manifest real_world_height_m. */
const COLORS = { character: 0xc9a46a, monster: 0xe8e4d8, prop: 0xb08d57, landmark: 0xd9d2bd, vegetation: 0xcdb85a, rock: 0xd8d4c6, weapon: 0xb5893a, texture: 0xcccccc, sky: 0xffffff };
export function makePlaceholder(def) {
  const h = def?.real_world_height_m || 1; const cat = def?.category || 'prop';
  const mat = new THREE.MeshStandardMaterial({ color: COLORS[cat] ?? 0xff00ff, roughness: 0.8, metalness: cat === 'weapon' ? 0.6 : 0 });
  let geo;
  if (cat === 'character' || cat === 'monster') geo = new THREE.CapsuleGeometry(h * 0.16, h * 0.68, 4, 8);
  else if (cat === 'vegetation') geo = new THREE.ConeGeometry(h * 0.25, h, 6);
  else if (cat === 'landmark') geo = new THREE.BoxGeometry(h * 0.25, h, h * 0.12);
  else if (cat === 'weapon') geo = new THREE.BoxGeometry(h * 0.08, h * 0.12, h);
  else geo = new THREE.DodecahedronGeometry(h * 0.5);
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
  if (cat !== 'weapon') m.position.y = cat === 'prop' || cat === 'rock' ? h * 0.5 : h / 2; // origin at feet
  const g = new THREE.Group(); g.add(m); g.name = (def?.id || 'placeholder') + '_placeholder'; g.userData.placeholder = true; g.userData.animations = [];
  return g;
}
