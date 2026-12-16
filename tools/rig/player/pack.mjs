// node tools/rig/player/pack.mjs <raw.glb> <out.glb>: prune/dedup + meshopt (textures stay JPG/PNG, <= 2048)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {meshopt, prune, dedup, quantize} from '@gltf-transform/functions';
import {MeshoptDecoder, MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});
const [a, b] = process.argv.slice(2); const d = await io.read(a);
await d.transform(prune(), dedup(), meshopt({encoder: MeshoptEncoder, level: 'high'}));
await io.write(b, d);
const r = d.getRoot(); console.log('meshes', r.listMeshes().map(m => m.getName()).join(','), 'skins', r.listSkins().length, 'joints', r.listSkins()[0].listJoints().length, 'anims', r.listAnimations().length);
