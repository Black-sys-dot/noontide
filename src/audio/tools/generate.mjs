// node src/audio/tools/generate.mjs  -> writes public/audio/{numbers_noon.wav,bells_noon.wav,manifest.json}
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { encodeWav16 } from '../dsp.js';
import { buildNumbersStation, buildBellsFile } from '../station.js';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../public/audio'); mkdirSync(out, { recursive: true });
const a = buildNumbersStation(), b = buildBellsFile();
writeFileSync(join(out, 'numbers_noon.wav'), encodeWav16(a.samples, a.sr));
writeFileSync(join(out, 'bells_noon.wav'), encodeWav16(b.samples, b.sr));
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ numbers_noon: a.meta, bells_noon: b.meta }, null, 1));
console.log('numbers', a.meta.duration.toFixed(1) + 's', 'bells', b.meta.duration.toFixed(1) + 's');
