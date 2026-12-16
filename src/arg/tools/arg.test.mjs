import assert from 'node:assert'; import fs from 'node:fs';
import { caesar, vigenere, natoDecode } from '../ciphers.js'; import { decodeBits, signGeometry } from '../glyphs.js';
import * as P from '../puzzles.js'; import * as C from '../content.js'; import { decodePNG, extractLSB } from './make_arg_assets.mjs';
assert.equal(caesar(C.CIPHER_F1, -3), 'THE FIRST WORD IS SHADOW. THE SUN TAKES IT AT NOON.');
assert.equal(decodeBits(C.GLYPH_F2_BITS), C.GLYPH_F2_TEXT);
assert.equal(vigenere(C.CIPHER_F3, 'NOON', true), 'THIRD WORD IS ALONE. SAY IT AT THE EYE.');
assert.equal(vigenere(C.CIPHER_P8, 'LENGTHEN', true), 'THE SIGN IS TWO SUNS AND ALL FIVE RAYS. THE LETTER THAT IS NOT A LETTER.');
assert.equal(natoDecode('Tango Hotel Echo / Sierra Hotel Alpha Delta Oscar Whiskey Sierra / Lima Echo November Golf Tango Hotel Echo November'), 'THE SHADOWS LENGTHEN');
const exp = { A: [90, 88], B: [-323.4, -266.6], C: [410, -504] };
for (const k of 'ABC') { const s = P.cacheSpot(P.MONOLITHS[k]); assert(Math.hypot(s[0] - exp[k][0], s[1] - exp[k][1]) < 0.1, k); assert(P.shadowPointsAt(P.MONOLITHS[k], P.hourOf(P.MONOLITHS[k]))); assert(!P.shadowPointsAt(P.MONOLITHS[k], P.hourOf(P.MONOLITHS[k]) + 0.5)); }
const y = P.y1Decode(); assert.deepEqual([y.x, y.z], [612, 345]);
assert(P.eyePhraseOk('shadow  stands alone')); assert.equal(P.checkEye({ phrase: 'SHADOW STANDS ALONE', hour: 12, shadowGone: true }).ok, true); assert.equal(P.checkEye({ phrase: 'SHADOW STANDS ALONE', hour: 11, shadowGone: false }).reason, 'time');
assert.deepEqual([P.tierFor(0), P.tierFor(1), P.tierFor(3), P.tierFor(6)], [0, 1, 2, 3]);
assert.deepEqual([P.y4Beacon().x, P.y4Beacon().z], [2417, 1092]);
const g = signGeometry(); assert.equal(g.rays.filter((r) => r.kind === 'out').length, 5); assert.equal(g.rays.filter((r) => r.kind === 'in').length, 1); assert.equal(g.rings[1].cx, 0.45);
const d = decodePNG(fs.readFileSync(new URL('../../../public/arg/plate_0001.png', import.meta.url))); assert(extractLSB(d.rgb).includes('2417 1092'));
console.log('all ARG round-trip tests passed');
