// Loads the real jester in node through the unchanged src/monsters/jester.js (GLTFLoader and fetch are pointed at the files; textures are
// stripped from the GLB and kept aside for the software renderer). Run scripts that use it from the copy root.
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();      // the painted front view is only for the real shader

export const images = {};            // material name -> {w, h, data (RGBA)}
globalThis.self = globalThis;
function split(buf) {
  const len = buf.readUInt32LE(12), j = JSON.parse(buf.subarray(20, 20 + len).toString()), bin = buf.subarray(28 + len);
  for (const m of j.materials || []) {
    const t = m.pbrMetallicRoughness?.baseColorTexture;
    if (t) { const img = j.images[j.textures[t.index].source], v = j.bufferViews[img.bufferView]; images[m.name] = png(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); }
  }
  delete j.textures; delete j.images; delete j.samplers;
  for (const m of j.materials || []) if (m.pbrMetallicRoughness) delete m.pbrMetallicRoughness.baseColorTexture;
  let txt = Buffer.from(JSON.stringify(j)); txt = Buffer.concat([txt, Buffer.alloc((4 - (txt.length % 4)) % 4, 0x20)]);
  const rest = buf.subarray(20 + len), head = Buffer.from(buf.subarray(0, 20));
  head.writeUInt32LE(20 + txt.length + rest.length, 8); head.writeUInt32LE(txt.length, 12);
  const out = Buffer.concat([head, txt, rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}
const cache = new Map();
function png(b) {
  const key = b.length + ':' + b.subarray(-12).toString('hex'); if (cache.has(key)) return cache.get(key);
  let p = 8, w, h, ch, idat = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[12]) throw new Error('png kind'); ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[d[9]]; }
    if (type === 'IDAT') idat.push(d);
    p += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), s = w * ch, out = Buffer.alloc(s * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (s + 1)];
    for (let x = 0; x < s; x++) {
      const v = raw[y * (s + 1) + 1 + x], a = x >= ch ? out[y * s + x - ch] : 0, u = y ? out[(y - 1) * s + x] : 0, c = x >= ch && y ? out[(y - 1) * s + x - ch] : 0;
      let q = 0;
      if (f === 1) q = a; else if (f === 2) q = u; else if (f === 3) q = (a + u) >> 1;
      else if (f === 4) { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); q = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      out[y * s + x] = v + q;
    }
  }
  const img = { w, h, ch, data: out }; cache.set(key, img); return img;
}
const path = (url) => new URL('../../public' + url.split('?')[0], import.meta.url);
GLTFLoader.prototype.loadAsync = function (url) { return new Promise((res, rej) => this.parse(split(fs.readFileSync(path(url))), '', res, rej)); };
globalThis.fetch = async (url) => ({ json: async () => JSON.parse(fs.readFileSync(path(url), 'utf8')) });
export async function loadRig() {
  const { loadJester } = await import('../../src/monsters/jester.js');
  return loadJester('/assets/fool/');
}
