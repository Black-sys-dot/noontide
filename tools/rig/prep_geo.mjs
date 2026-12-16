// node tools/rig/prep_geo.mjs <in.glb> <out.glb> : decode meshopt/quantization, drop textures+materials+animations -> plain float geometry (pos/normal/uv) for Blender
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dequantize, prune} from '@gltf-transform/functions';
import {MeshoptDecoder, MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});
const [inp, out] = process.argv.slice(2);
const d = await io.read(inp);
await d.transform(dequantize());
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { for (const s of p.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(s)) p.setAttribute(s, null); p.setMaterial(null); }
for (const t of d.getRoot().listTextures()) t.dispose(); for (const m of d.getRoot().listMaterials()) m.dispose();
for (const a of d.getRoot().listAnimations()) a.dispose(); for (const s of d.getRoot().listSkins()) s.dispose();
for (const e of d.getRoot().listExtensionsUsed()) if (e.extensionName.includes('meshopt') || e.extensionName.includes('basisu')) e.dispose();
await d.transform(prune());
await io.write(out, d); console.log('ok', out);
