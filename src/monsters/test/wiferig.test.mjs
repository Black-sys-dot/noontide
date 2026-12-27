// The Noonwife's runtime rig on her real model (textures stripped): clips, planted feet (also on a slope), break-up.
// Run: node src/monsters/test/wiferig.test.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createWifeRig, stumbleTravel } from '../wifeRig.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL', msg); } else console.log('ok  ', msg); };

function noTextures(buf) {
  const len = buf.readUInt32LE(12), j = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete j.textures; delete j.images; delete j.samplers;
  for (const m of j.materials) { delete m.normalTexture; delete m.emissiveTexture; delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; }
  j.extensionsUsed = (j.extensionsUsed || []).filter((e) => e !== 'KHR_texture_basisu');
  j.extensionsRequired = (j.extensionsRequired || []).filter((e) => e !== 'KHR_texture_basisu');
  let txt = Buffer.from(JSON.stringify(j));
  txt = Buffer.concat([txt, Buffer.alloc((4 - (txt.length % 4)) % 4, 0x20)]);
  const rest = buf.subarray(20 + len), head = Buffer.from(buf.subarray(0, 20));
  head.writeUInt32LE(20 + txt.length + rest.length, 8); head.writeUInt32LE(txt.length, 12);
  const out = Buffer.concat([head, txt, rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}

const file = new URL('../../../public/assets/noonwife_v2/noonwife_v2_lod0.glb', import.meta.url);
const bytes = fs.readFileSync(file);
ok(bytes.length <= 10e6, 'download ' + (bytes.length / 1e6).toFixed(1) + ' MB (at most 10)');
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await new Promise((res, rej) => loader.parse(noTextures(bytes), '', res, rej));
gltf.scene.userData.animations = gltf.animations;
const rig = createWifeRig(gltf.scene);
ok(rig.real && rig.hasSkeleton && ['root', 'setLod', 'setFade', 'tick', 'reset', 'dispose', 'eyeLocal'].every((k) => rig[k] !== undefined), 'rig interface');
for (let l = 0; l < 3; l++) {
  const n = [rig.lods.hi, rig.lods.mid, rig.lods.lo][l].reduce((a, o) => a + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3, 0);
  ok(l === 0 ? n > 30000 : l === 1 ? n > 9000 && n < 17000 : n > 2500 && n < 4600, `LOD${l} ${n} triangles`);
}

const scene = new THREE.Scene(); scene.add(rig.root);
const dt = 1 / 60;
const foot = new THREE.Vector3();
function walk(name, speed, ground, seconds, mode = 'loco') {
  rig.reset(); rig.root.position.set(0, ground(0, 0), 0); rig.root.rotation.y = 0;
  let worst = 0, high = 0, planted = 0;
  const locked = [null, null];
  for (let i = 0; i < seconds / dt; i++) {
    const z = rig.root.position.z + speed * dt;
    rig.root.position.set(0, ground(0, z), z);
    rig.tick(dt, i * dt, { mode, ground, headYaw: 0.5 });
    scene.updateMatrixWorld(true);
    for (let k = 0; k < 2; k++) {
      const f = rig.feet[k];
      rig.bones[f.foot].getWorldPosition(foot);
      if (i > 60 && f.stance) {
        planted++;
        if (!locked[k]) locked[k] = foot.clone();
        else worst = Math.max(worst, Math.hypot(foot.x - locked[k].x, foot.z - locked[k].z));
        high = Math.max(high, Math.abs(foot.y - ground(foot.x, foot.z) - 0.085));
      } else locked[k] = null;
    }
  }
  ok(planted > 30 && worst <= 0.02, `${name}: planted feet slide ${(worst * 100).toFixed(1)} cm (at most 2)`);
  ok(high < 0.13, `${name}: planted ankle stays on the ground (off by ${(high * 100).toFixed(1)} cm)`);
}
const flat = () => 0, slope = (x, z) => z * 0.18, down = (x, z) => -z * 0.18;
walk('stalk', 1.2, flat, 5);
walk('hunt', 4.6, flat, 4);
walk('stalk uphill', 1.2, slope, 5);
walk('hunt downhill', 4.6, down, 4);
walk('pacing', 0.85, slope, 6, 'pace');
// shot: two steps back, each foot stays where it lands
{
  rig.reset(); rig.root.position.set(0, 0, 0);
  for (let i = 0; i < 30; i++) rig.tick(dt, i * dt, { mode: 'loco', ground: flat });
  let worst = 0; const locked = [null, null], start = [0, 0];
  for (let i = 0; i < 90; i++) {
    const T = i * dt;
    rig.root.position.z = -1.5 * stumbleTravel(T);
    rig.tick(dt, T, { mode: 'stagger', clipT: 0.3 + T, ground: flat });
    scene.updateMatrixWorld(true);
    for (let k = 0; k < 2; k++) {
      rig.bones[rig.feet[k].foot].getWorldPosition(foot);
      if (i === 0) start[k] = foot.z;
      if (rig.feet[k].stance) { if (!locked[k]) locked[k] = foot.clone(); else worst = Math.max(worst, Math.hypot(foot.x - locked[k].x, foot.z - locked[k].z)); } else locked[k] = null;
    }
  }
  const back = [0, 1].map((k) => start[k] - (rig.bones[rig.feet[k].foot].getWorldPosition(foot), foot.z));
  ok(worst <= 0.02 && back[0] > 1.1 && back[1] > 1.1, `stumble back: both feet step ${back[0].toFixed(2)} / ${back[1].toFixed(2)} m, planted slide ${(worst * 100).toFixed(1)} cm`);
}

// nothing is left broken by the clips or by leaving
for (const mode of ['sweep', 'stagger', 'bow']) {
  rig.reset(); let bad = false;
  for (let i = 0; i < 150; i++) {
    rig.tick(dt, i * dt, { mode, clipT: i * dt, ground: flat, dissolve: mode === 'bow' ? i / 150 : 0 });
    for (const b of rig.bones) if (!Number.isFinite(b.quaternion.x + b.position.x)) bad = true;
  }
  ok(!bad, mode + ': finite pose');
}
rig.tick(dt, 0, { mode: 'bow', clipT: 4, ground: flat, dissolve: 1 });
ok(rig.lods.hi.every((o) => !o.visible), 'break-up ends with nothing of her body drawn');
rig.reset(); ok(rig.lods.hi.every((o) => o.visible), 'reset shows her again');
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
