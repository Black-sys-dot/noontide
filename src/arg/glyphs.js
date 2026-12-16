/**
 * Sunscript: the glyph alphabet (GDD 9.1) and the original Yellow Sign (ART_BIBLE 9.2). PURE module: no DOM, no three.
 * A glyph = a ring with five slots at angles -90+72*i deg (i=0 top, clockwise). Ray (bit 1) = line r1.0->1.6, dot (bit 0) = r0.12 at r1.3.
 * Slot 0 is the MOST significant bit. A..Z = 1..26. Digits 0..9 = same ring + filled centre dot. Space = crescent.
 * 11111 without centre dot (31) is reserved: the Sign.
 *
 *   encodeChar(ch) -> {ch, bits:'00101', centre:false, kind}      decodeToken({bits,centre}) -> char
 *   encode(text) -> tokens[]    decode(tokens) -> string    encodeBits(text) -> '10011 00101 | ...'    decodeBits(str) -> string
 *   glyphSVG(token,opts) / textSVG(text,opts) / yellowSignSVG(opts) / signGeometry() / drawGlyph(c2d,token,cx,cy,scale,color) / atlasCanvas(cell)
 */
export const SIGN_CODE = 31;
export const SIGN_CHAR = '*';
export const SLOTS = 5;
export const slotAngleDeg = (i) => -90 + 72 * i;
const D2R = Math.PI / 180;
const slotVec = (i) => [Math.cos(slotAngleDeg(i) * D2R), Math.sin(slotAngleDeg(i) * D2R)]; // svg/canvas space (y down) => clockwise from top

const toBits = (n) => n.toString(2).padStart(5, '0');
export function encodeChar(ch) {
  const c = String(ch).toUpperCase();
  if (c >= 'A' && c <= 'Z') return { ch: c, bits: toBits(c.charCodeAt(0) - 64), centre: false, kind: 'letter' };
  if (c >= '0' && c <= '9') return { ch: c, bits: toBits(+c), centre: true, kind: 'digit' };
  if (c === SIGN_CHAR) return { ch: c, bits: '11111', centre: false, kind: 'sign' };
  return { ch: ' ', bits: '00000', centre: false, kind: 'space' };
}
export function decodeToken(t) {
  const v = parseInt(t.bits, 2);
  if (t.centre) return v <= 9 ? String(v) : '?';
  if (v === 0) return ' ';
  if (v === SIGN_CODE) return SIGN_CHAR;
  return v <= 26 ? String.fromCharCode(64 + v) : '?';
}
export const encode = (text) => [...String(text)].map(encodeChar);
export const decode = (tokens) => tokens.map(decodeToken).join('');
/** '10011 00101 | 10111' style (GDD F2 line). Letters space-separated, words '|'. Digits written with a trailing 'c' (e.g. '00010c'). */
export function encodeBits(text) {
  return String(text).toUpperCase().split(/\s+/).filter(Boolean).map((w) => encode(w).map((t) => t.bits + (t.centre ? 'c' : '')).join(' ')).join(' | ');
}
export function decodeBits(str) {
  return str.split('|').map((w) => w.trim().split(/\s+/).filter(Boolean).map((b) => decodeToken({ bits: b.slice(0, 5), centre: b.endsWith('c') })).join('')).join(' ');
}
export const isSignToken = (t) => t.bits === '11111' && !t.centre;
/** Reference table, handy for UI crib and tests. */
export const ALPHABET = Object.freeze(Object.fromEntries('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => [c, toBits(c.charCodeAt(0) - 64)])));

// ---- geometry (unit ring, R=1) ----
const f = (n) => +n.toFixed(4);
/** Primitive list for one glyph: rings, rays, dots, centre. Coordinates in ring units. */
export function glyphShapes(t) {
  const out = { ring: { cx: 0, cy: 0, r: 1 }, rays: [], dots: [], centre: !!t.centre, crescent: t.kind === 'space' || (t.bits === '00000' && !t.centre && t.ch === ' ') };
  if (out.crescent) return out;
  for (let i = 0; i < SLOTS; i++) {
    const [cx, cy] = slotVec(i);
    if (t.bits[i] === '1') out.rays.push({ slot: i, x1: f(cx), y1: f(cy), x2: f(cx * 1.6), y2: f(cy * 1.6) });
    else out.dots.push({ slot: i, cx: f(cx * 1.3), cy: f(cy * 1.3), r: 0.12 });
  }
  return out;
}
/** The ORIGINAL Yellow Sign, exact ART_BIBLE 9.2 geometry. */
export function signGeometry() {
  const rings = [{ id: 'L', cx: 0, cy: 0, r: 1.0, stroke: 0.08 }, { id: 'R', cx: 0.45, cy: 0, r: 1.0, stroke: 0.08 }];
  const rays = [];
  for (let i = 0; i < SLOTS; i++) { const [cx, cy] = slotVec(i); rays.push({ kind: 'out', slot: i, x1: f(cx), y1: f(cy), x2: f(cx * 1.6), y2: f(cy * 1.6) }); }
  const [tx, ty] = slotVec(0); rays.push({ kind: 'in', slot: 0, x1: f(tx), y1: f(ty), x2: f(tx * 0.5), y2: f(ty * 0.5) }); // sixth ray, inward, length 0.5
  return { rings, rays, color: '#E8B923', viewBox: [-1.8, -1.75, 3.6, 3.5] };
}
const INK = '#2B2A26', RUST = '#A8651F', SAFFRON = '#E8B923';
export function glyphSVG(t, { size = 48, color = RUST, stroke = 0.075, cls = '' } = {}) {
  const s = glyphShapes(t); const vb = '-1.9 -1.9 3.8 3.8';
  let g = '';
  if (s.crescent) g = `<path d="M-0.55 0.1 A0.6 0.6 0 1 0 0.55 0.1 A0.45 0.45 0 1 1 -0.55 0.1Z" fill="${color}"/>`;
  else {
    g += `<circle r="1" fill="none" stroke="${color}" stroke-width="${stroke}"/>`;
    for (const r of s.rays) g += `<line x1="${r.x1}" y1="${r.y1}" x2="${r.x2}" y2="${r.y2}" stroke="${color}" stroke-width="${stroke * 1.15}" stroke-linecap="round"/>`;
    for (const d of s.dots) g += `<circle cx="${d.cx}" cy="${d.cy}" r="${d.r}" fill="${color}"/>`;
    if (s.centre) g += `<circle r="0.2" fill="${color}"/>`;
  }
  return `<svg class="glyph ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${size}" aria-label="${t.ch}">${g}</svg>`;
}
export function yellowSignSVG({ size = 96, outline = true, cls = '' } = {}) {
  const g = signGeometry(); const [x, y, w, h] = g.viewBox; let body = '';
  const draw = (col, extra) => {
    let s = '';
    for (const r of g.rings) s += `<circle cx="${r.cx}" cy="${r.cy}" r="${r.r}" fill="none" stroke="${col}" stroke-width="${r.stroke + extra}"/>`;
    for (const r of g.rays) s += `<line x1="${r.x1}" y1="${r.y1}" x2="${r.x2}" y2="${r.y2}" stroke="${col}" stroke-width="${0.08 + extra}" stroke-linecap="butt"/>`;
    return s;
  };
  if (outline) body += draw(INK, 0.05);
  body += draw(g.color, 0);
  return `<svg class="yellow-sign ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${size}" height="${size * h / w}" aria-label="the Yellow Sign">${body}</svg>`;
}
/** A line of glyphs as one inline-flow SVG row set (words wrap by the container). */
export function textSVG(text, { size = 40, color = RUST, gap = 6 } = {}) {
  const words = String(text).toUpperCase().split(/\s+/).filter(Boolean);
  return words.map((w) => `<span class="gword" style="display:inline-flex;gap:${gap}px;margin:0 ${gap * 2}px ${gap}px 0">${encode(w).map((t) => (isSignToken(t) ? yellowSignSVG({ size: size * 1.1 }) : glyphSVG(t, { size, color }))).join('')}</span>`).join('');
}

// ---- canvas renderers (map, textures, spectrogram) ----
export function drawGlyph(c, t, cx, cy, scale, color = RUST) {
  const s = glyphShapes(t); c.save(); c.translate(cx, cy); c.scale(scale, scale); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 0.075; c.lineCap = 'round';
  if (s.crescent) { c.beginPath(); c.arc(0, 0.1, 0.6, 0, Math.PI * 2); c.arc(0.2, -0.05, 0.5, 0, Math.PI * 2, true); c.fill('evenodd'); c.restore(); return; }
  c.beginPath(); c.arc(0, 0, 1, 0, Math.PI * 2); c.stroke();
  for (const r of s.rays) { c.beginPath(); c.moveTo(r.x1, r.y1); c.lineTo(r.x2, r.y2); c.stroke(); }
  for (const d of s.dots) { c.beginPath(); c.arc(d.cx, d.cy, d.r, 0, Math.PI * 2); c.fill(); }
  if (s.centre) { c.beginPath(); c.arc(0, 0, 0.2, 0, Math.PI * 2); c.fill(); }
  c.restore();
}
export function drawSign(c, cx, cy, scale, { color = SAFFRON, outline = INK, outlineW = 0.05 } = {}) {
  const g = signGeometry();
  const pass = (col, extra) => {
    c.save(); c.translate(cx, cy); c.scale(scale, scale); c.strokeStyle = col; c.lineCap = 'butt';
    for (const r of g.rings) { c.lineWidth = r.stroke + extra; c.beginPath(); c.arc(r.cx, r.cy, r.r, 0, Math.PI * 2); c.stroke(); }
    for (const r of g.rays) { c.lineWidth = 0.08 + extra; c.beginPath(); c.moveTo(r.x1, r.y1); c.lineTo(r.x2, r.y2); c.stroke(); }
    c.restore();
  };
  if (outline) pass(outline, outlineW);
  pass(color, 0);
}
export function drawGlyphText(c, text, x, y, size, color = RUST, gap = 0.35) {
  let px = x; for (const t of encode(text)) { if (t.kind === 'sign') drawSign(c, px + size * 0.5, y, size * 0.5); else drawGlyph(c, t, px + size * 0.5, y, size * 0.5 * 0.55, color); px += size * (1 + gap) * (t.kind === 'space' ? 0.6 : 0.8); }
  return px;
}
/** Font atlas export: A-Z, 0-9, space, Sign on a canvas (browser only). */
export function atlasCanvas(cell = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 *'.split(''); const cols = 8, rows = Math.ceil(chars.length / cols);
  const cv = document.createElement('canvas'); cv.width = cols * cell; cv.height = rows * cell; const c = cv.getContext('2d');
  chars.forEach((ch, i) => { const cx = (i % cols + 0.5) * cell, cy = (Math.floor(i / cols) + 0.5) * cell; const t = encodeChar(ch); if (t.kind === 'sign') drawSign(c, cx, cy, cell * 0.28); else drawGlyph(c, t, cx, cy, cell * 0.26); });
  return cv;
}
export default { encode, decode, encodeBits, decodeBits, encodeChar, decodeToken, glyphSVG, textSVG, yellowSignSVG, signGeometry, drawGlyph, drawSign, atlasCanvas, ALPHABET, SIGN_CODE };
