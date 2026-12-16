// Generates public/arg/plate_0001.png: an aged survey plate with an LSB-steganographic message in the RED channel.
// Run: node src/arg/tools/make_arg_assets.mjs   (also exports extractLSB for the tests)
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { glyphShapes, encode } from '../glyphs.js';

export const PLATE_MESSAGE = 'HAVE YOU SEEN THE YELLOW SIGN?\nTHE SHADOWS LENGTHEN\n2417 1092\nLOOK UP';
const W = 512, H = 384;
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
export function encodePNG(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
export function decodePNG(buf) { // only what encodePNG writes (RGB8, filter 0)
  let o = 8, idat = [], w = 0, h = 0;
  while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8); const d = buf.subarray(o + 8, o + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); } if (type === 'IDAT') idat.push(d); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)); const rgb = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) raw.copy(rgb, y * w * 3, y * (w * 3 + 1) + 1, (y + 1) * (w * 3 + 1));
  return { w, h, rgb };
}
function embed(rgb, msg) {
  const data = Buffer.concat([Buffer.from('NTD1'), Buffer.from([msg.length >> 8, msg.length & 255]), Buffer.from(msg, 'utf8')]); let bit = 0;
  for (const byte of data) for (let k = 7; k >= 0; k--) { const i = bit++ * 3; rgb[i] = (rgb[i] & 0xfe) | ((byte >> k) & 1); }
}
export function extractLSB(rgb) {
  const bytes = (n, from) => { const out = Buffer.alloc(n); for (let i = 0; i < n * 8; i++) out[i >> 3] |= (rgb[(from * 8 + i) * 3] & 1) << (7 - (i & 7)); return out; };
  if (bytes(4, 0).toString() !== 'NTD1') return null; const l = bytes(2, 4); const len = (l[0] << 8) | l[1]; return bytes(len, 6).toString('utf8');
}
function seeded(s) { return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function renderPlate() {
  const rnd = seeded(1894); const rgb = Buffer.alloc(W * H * 3);
  const put = (x, y, r, g, b, a = 1) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 3; rgb[i] = rgb[i] * (1 - a) + r * a; rgb[i + 1] = rgb[i + 1] * (1 - a) + g * a; rgb[i + 2] = rgb[i + 2] * (1 - a) + b * a; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const n = (rnd() - 0.5) * 22; const v = Math.hypot((x - W / 2) / W, (y - H / 2) / H); const f = 1 - v * v * 1.6; const i = (y * W + x) * 3; rgb[i] = Math.max(0, Math.min(255, (233 + n) * f)); rgb[i + 1] = Math.max(0, Math.min(255, (226 + n) * f * 0.99)); rgb[i + 2] = Math.max(0, Math.min(255, (207 + n * 1.1) * f * 0.93)); }
  const INK = [43, 42, 38], RUST = [168, 101, 31];
  const line = (x1, y1, x2, y2, c, a = 0.85, t = 1.2) => { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2); for (let k = 0; k <= n; k++) { const x = x1 + (x2 - x1) * k / n, y = y1 + (y2 - y1) * k / n; for (let dx = -t; dx <= t; dx += 0.5) for (let dy = -t; dy <= t; dy += 0.5) if (dx * dx + dy * dy <= t * t) put(x + dx, y + dy, c[0], c[1], c[2], a); } };
  const circle = (cx, cy, r, c, a = 0.85, t = 1.2, fill = false) => { const n = Math.ceil(2 * Math.PI * r * 2); for (let k = 0; k < n; k++) { const q = k / n * 2 * Math.PI; for (let dx = -t; dx <= t; dx += 0.5) for (let dy = -t; dy <= t; dy += 0.5) if (dx * dx + dy * dy <= t * t) put(cx + r * Math.cos(q) + dx, cy + r * Math.sin(q) + dy, c[0], c[1], c[2], a); } if (fill) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (dx * dx + dy * dy <= r * r) put(cx + dx, cy + dy, c[0], c[1], c[2], a); };
  // frame
  for (const o of [14, 20]) { line(o, o, W - o, o, INK, 0.7, o === 14 ? 1.6 : 0.8); line(o, H - o, W - o, H - o, INK, 0.7, o === 14 ? 1.6 : 0.8); line(o, o, o, H - o, INK, 0.7, o === 14 ? 1.6 : 0.8); line(W - o, o, W - o, H - o, INK, 0.7, o === 14 ? 1.6 : 0.8); }
  // sundial: ring of hour ticks and a gnomon shadow pointing north-west
  const cx = 130, cy = 190; circle(cx, cy, 96, INK, 0.8, 1.2); circle(cx, cy, 84, INK, 0.6, 0.7);
  for (let h = 0; h < 24; h++) { const q = (h / 24) * 2 * Math.PI - Math.PI / 2; line(cx + 84 * Math.cos(q), cy + 84 * Math.sin(q), cx + (h % 6 === 0 ? 70 : 77) * Math.cos(q), cy + (h % 6 === 0 ? 70 : 77) * Math.sin(q), INK, 0.8, 1); }
  line(cx, cy, cx - 52, cy - 52, INK, 0.9, 2); circle(cx, cy, 3, INK, 0.9, 1, true);
  // glyph rows: LOOK UP (rust)
  const row = (text, x0, y0, s) => { let x = x0; for (const t of encode(text)) { const sh = glyphShapes(t); if (sh.crescent) { x += s * 1.2; continue; } circle(x, y0, s, RUST, 0.85, 1.1); for (const r of sh.rays) line(x + r.x1 * s, y0 + r.y1 * s, x + r.x2 * s, y0 + r.y2 * s, RUST, 0.85, 1.1); for (const d of sh.dots) circle(x + d.cx * s, y0 + d.cy * s, d.r * s, RUST, 0.85, 0.6, true); x += s * 3.6; } };
  row('LOOK UP', 266, 74, 8.5); row('SURVEY OFFICE', 262, 130, 5);
  // a few ink hatch lines (the Ridge)
  for (let i = 0; i < 40; i++) line(270 + i * 5, 330 - (Math.sin(i * 0.4) * 18 + 20), 270 + i * 5 + 3, 330 - (Math.sin(i * 0.4) * 18 + 20) - 4, INK, 0.5, 0.8);
  // faint hand-written lines (ruled)
  for (let y = 190; y < 300; y += 14) line(262, y, 484, y + (rnd() - 0.5) * 2, INK, 0.25, 0.6);
  embed(rgb, PLATE_MESSAGE);
  return encodePNG(rgb, W, H);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/arg/plate_0001.png');
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, renderPlate()); console.log('wrote', out);
}
