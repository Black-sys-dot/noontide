// Copies the Basis/KTX2 transcoder + draco decoders from three into public/ so loaders work offline.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = 'node_modules/three/examples/jsm/libs/basis';
if (existsSync(src)) { mkdirSync('public/basis', { recursive: true }); cpSync(src, 'public/basis', { recursive: true }); console.log('[noontide] basis transcoder copied'); }
