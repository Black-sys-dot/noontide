// Prints JSON header info (extensions, nodes, anims, bbox) of a GLB: node scripts/glb-check.mjs <file.glb>
import { readFileSync } from 'node:fs';
const b = readFileSync(process.argv[2]); const len = b.readUInt32LE(12);
const j = JSON.parse(b.slice(20, 20 + len).toString());
console.log('used', j.extensionsUsed, 'required', j.extensionsRequired);
console.log('nodes', j.nodes?.length, 'skins', j.skins?.length, 'joints', j.skins?.[0]?.joints.length);
console.log('anims', (j.animations || []).map((a) => a.name));
console.log('images', (j.images || []).map((i) => i.mimeType), 'accessor POSITION bounds', j.accessors.filter((a) => a.min && a.type === 'VEC3').slice(0, 2).map((a) => [a.min, a.max]));
