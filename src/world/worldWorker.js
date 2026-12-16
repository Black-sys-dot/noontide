/** Web Worker: terrain tiles, ground cover and static-cell bakes. Messages: {id, type:'tile'|'veg'|'static'|'hmap', args:[...]} -> {id, result}. */
import { buildTile, buildVeg, buildStatic, buildHeightmap } from './terrainData.js';

const JOBS = { tile: buildTile, veg: buildVeg, static: buildStatic, hmap: buildHeightmap };
self.onmessage = (e) => {
  const { id, type, args } = e.data;
  try {
    const result = JOBS[type](...args), tr = [];
    const scan = (v) => { if (v && v.buffer instanceof ArrayBuffer) tr.push(v.buffer); else if (v && typeof v === 'object') Object.values(v).forEach(scan); };
    scan(result);
    self.postMessage({ id, result }, [...new Set(tr)]);
  } catch (err) { self.postMessage({ id, error: String(err && err.stack || err) }); }
};
