// node assemble.mjs <rigged_raw.glb> <orig_lod0.glb> <out.glb>   (run from a dir with @gltf-transform/* + meshoptimizer installed)
// Re-attaches the original KTX2 material (textures) to the Blender-rigged, texture-less GLB and meshopt-compresses it.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, KHRTextureBasisu, EXTMeshoptCompression} from '@gltf-transform/extensions';
import {meshopt, quantize, prune, dedup} from '@gltf-transform/functions';
import {MeshoptDecoder, MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});
const [rigged, orig, out] = process.argv.slice(2);
const d = await io.read(rigged), o = await io.read(orig);
const om = o.getRoot().listMaterials()[0];
const mat = d.createMaterial('surveyor_hero_mat').setRoughnessFactor(om.getRoughnessFactor()).setMetallicFactor(om.getMetallicFactor());
d.createExtension(KHRTextureBasisu).setRequired(true);
const cp = (t) => t && d.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType()).setURI(t.getURI());
mat.setBaseColorTexture(cp(om.getBaseColorTexture())); mat.setNormalTexture(cp(om.getNormalTexture()));
mat.setMetallicRoughnessTexture(cp(om.getMetallicRoughnessTexture())); mat.setOcclusionTexture(cp(om.getOcclusionTexture()));
mat.setOcclusionStrength(om.getOcclusionStrength());
for (const [slot, f] of [['baseColor', 'BaseColor'], ['normal', 'Normal'], ['metallicRoughness', 'MetallicRoughness'], ['occlusion', 'Occlusion']]) {
  const oi = om['get' + f + 'TextureInfo'](), ni = mat['get' + f + 'TextureInfo'](); if (oi && ni) ni.setTexCoord(oi.getTexCoord());
}
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setMaterial(mat);
for (const m of d.getRoot().listMaterials()) if (m !== mat) m.dispose();
await d.transform(prune(), dedup(), meshopt({encoder: MeshoptEncoder, level: 'high'}));
await io.write(out, d);
console.log('ok', out);
