#!/usr/bin/env node
/**
 * Verify UV compatibility between surveyor_hero_lod0.glb and surveyor_rigged.glb and swap KTX2 textures
 * (albedo, normal, ORM) from lod0 into rigged ONLY if vertex count and UV samples match.
 *
 * Note: @gltf-transform/core is not installed in node_modules (only three, postprocessing, vite are),
 * so this script decodes EXT_meshopt_compression attributes directly with Three's MeshoptDecoder.
 *
 * Usage: node tools/rig/swap_textures.mjs [lod0.glb] [rigged.glb]
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { MeshoptDecoder } from '../../node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';

await MeshoptDecoder.ready;

const lod0Path = resolve(process.argv[2] || 'public/assets/surveyor_hero/surveyor_hero_lod0.glb');
const riggedPath = resolve(process.argv[3] || 'public/assets/surveyor_hero/surveyor_rigged.glb');

function parseGlb(path) {
  const buf = readFileSync(path);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`Not a GLB file: ${path}`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen + 8;
  const binLen = buf.readUInt32LE(20 + jsonLen);
  const bin = buf.subarray(binOff, binOff + binLen);
  return { json, bin };
}

function decodeAttribute(json, bin, accIdx) {
  const acc = json.accessors[accIdx];
  const bv = json.bufferViews[acc.bufferView];
  const ext = bv.extensions?.EXT_meshopt_compression;
  if (ext) {
    const comp = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
    const out = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, comp, ext.mode, ext.filter);
    return { acc, buf: out, count: ext.count };
  }
  const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || 8;
  return { acc, buf: bin.subarray(off, off + acc.count * stride), count: acc.count };
}

function readUVs(acc, buf, count) {
  const uv = new Float32Array(count * 2);
  if (acc.componentType === 5123) {
    const u16 = new Uint16Array(buf.buffer, buf.byteOffset, count * 2);
    const scale = acc.normalized ? 1 / 65535 : 1;
    for (let i = 0; i < uv.length; i++) uv[i] = u16[i] * scale;
  } else if (acc.componentType === 5126) {
    const f32 = new Float32Array(buf.buffer, buf.byteOffset, count * 2);
    uv.set(f32);
  } else {
    throw new Error(`Unsupported TEXCOORD_0 componentType: ${acc.componentType}`);
  }
  return uv;
}

function inspectGlb(path) {
  const { json, bin } = parseGlb(path);
  const prim = json.meshes?.[0]?.primitives?.[0];
  if (!prim) throw new Error(`No mesh primitive in ${path}`);
  const posAcc = json.accessors[prim.attributes.POSITION];
  const uvDec = decodeAttribute(json, bin, prim.attributes.TEXCOORD_0);
  const uvs = readUVs(uvDec.acc, uvDec.buf, uvDec.count);
  const images = (json.images || []).map((img, i) => {
    const bv = json.bufferViews[img.bufferView];
    const data = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    return { index: i, name: img.name || `image_${i}`, mimeType: img.mimeType, bytes: bv.byteLength, sha256: createHash('sha256').update(data).digest('hex').slice(0, 16) };
  });
  return { vertexCount: posAcc.count, uvs, images };
}

const lod0 = inspectGlb(lod0Path);
const rigged = inspectGlb(riggedPath);

console.log('lod0:', lod0Path);
console.log('  vertexCount:', lod0.vertexCount);
console.log('  images:', lod0.images);
console.log('rigged:', riggedPath);
console.log('  vertexCount:', rigged.vertexCount);
console.log('  images:', rigged.images);

const vertexMatch = lod0.vertexCount === rigged.vertexCount;
const sampleIndices = [0, 1, 2, 10, 100, 1000, 5000, 10000, 20000];
let uvSampleMatch = true;
const sampleReport = [];
for (const i of sampleIndices) {
  if (i >= lod0.vertexCount || i >= rigged.vertexCount) continue;
  const u0 = lod0.uvs[i * 2], v0 = lod0.uvs[i * 2 + 1];
  const u1 = rigged.uvs[i * 2], v1 = rigged.uvs[i * 2 + 1];
  const match = Math.abs(u0 - u1) < 1e-4 && Math.abs(v0 - v1) < 1e-4;
  if (!match) uvSampleMatch = false;
  sampleReport.push({ index: i, lod0: [+u0.toFixed(5), +v0.toFixed(5)], rigged: [+u1.toFixed(5), +v1.toFixed(5)], match });
}
console.log('UV sample comparison:', JSON.stringify(sampleReport));

if (!vertexMatch || !uvSampleMatch) {
  console.log(`NO CHANGE: vertex counts (${lod0.vertexCount} vs ${rigged.vertexCount}) or indexed UV samples do not match; surveyor_rigged.glb left untouched.`);
  process.exit(0);
}
console.log('MATCH: vertex count and UV samples match.');
