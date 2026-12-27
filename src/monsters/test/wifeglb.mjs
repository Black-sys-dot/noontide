// loads her real model in node (textures stripped), for the rig tests
import fs from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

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

export const file = new URL('../../../public/assets/noonwife_v2/noonwife_v2_lod0.glb', import.meta.url);
export async function loadWife(path = process.env.WIFE_GLB || file) {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((res, rej) => loader.parse(noTextures(fs.readFileSync(path)), '', res, rej));
  gltf.scene.userData.animations = gltf.animations;
  return gltf.scene;
}
