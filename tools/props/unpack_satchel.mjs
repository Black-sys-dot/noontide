// Decode the meshopt + KTX2 satchel GLB into a plain GLB (geometry only) and its raw .ktx2 images, for Blender.
// usage: node tools/props/unpack_satchel.mjs <outdir>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { dequantize } from '@gltf-transform/functions';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('public/assets/surveyor_satchel/surveyor_satchel_lod0.glb');
const m = doc.getRoot().listMaterials()[0];
for (const [name, t] of [['albedo', m.getBaseColorTexture()], ['normal', m.getNormalTexture()], ['orm', m.getMetallicRoughnessTexture()]]) writeFileSync(`${out}/satchel_${name}.ktx2`, t.getImage());
for (const t of doc.getRoot().listTextures()) t.dispose();
for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|basisu/.test(e.extensionName)) e.dispose();
await doc.transform(dequantize());
await io.write(`${out}/satchel.glb`, doc);
console.log('ok');
