/** ARG props: asset-loader spawns with guarded fallbacks + procedural pieces (books, hats, tablets, glints, embers). Browser/three only. */
import * as THREE from 'three';
import { encode, drawGlyph, drawSign, drawGlyphText, isSignToken } from './glyphs.js';

const BRASS = 0xb5893a, LEATHER = 0x5a3a22, STONE = 0xc9bfa4, FELT = 0x6d6a64;
const mats = {};
const mat = (k, f) => (mats[k] ||= f());
export const M = {
  leather: () => mat('leather', () => new THREE.MeshStandardMaterial({ color: LEATHER, roughness: 0.6 })),
  brass: () => mat('brass', () => new THREE.MeshStandardMaterial({ color: BRASS, roughness: 0.38, metalness: 1 })),
  paper: () => mat('paper', () => new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.95 })),
  stone: () => mat('stone', () => new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.9 })),
  felt: () => mat('felt', () => new THREE.MeshStandardMaterial({ color: FELT, roughness: 0.95 })),
  tin: () => mat('tin', () => new THREE.MeshStandardMaterial({ color: 0x8a8d8f, roughness: 0.5, metalness: 0.8 })),
  ember: () => mat('ember', () => new THREE.MeshBasicMaterial({ color: 0xff7a2a })),
  glint: () => mat('glint', () => new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })),
  wood: () => mat('wood', () => new THREE.MeshStandardMaterial({ color: 0x6b4f33, roughness: 0.8 })),
};
const mesh = (g, m, cast = true) => { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; return x; };

export function makeBook(color = LEATHER) {
  const g = new THREE.Group(); const cover = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const body = mesh(new THREE.BoxGeometry(0.24, 0.05, 0.32), cover); body.position.y = 0.03; g.add(body);
  const pages = mesh(new THREE.BoxGeometry(0.22, 0.036, 0.3), M.paper()); pages.position.set(0.006, 0.032, 0); g.add(pages);
  const clasp = mesh(new THREE.BoxGeometry(0.02, 0.054, 0.05), M.brass()); clasp.position.set(0.118, 0.03, 0); g.add(clasp);
  g.userData.kind = 'book'; return g;
}
export function makeHat() {
  const g = new THREE.Group();
  const crown = mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.13, 14), M.felt()); crown.position.y = 0.065 + 0.012; g.add(crown);
  const brim = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.012, 18), M.felt()); brim.position.y = 0.006; g.add(brim);
  const band = mesh(new THREE.CylinderGeometry(0.121, 0.123, 0.025, 14), new THREE.MeshStandardMaterial({ color: 0x2b2a26, roughness: 0.8 })); band.position.y = 0.04; g.add(band);
  return g;
}
export function makeCairn(h = 1) {
  const g = new THREE.Group(); let y = 0;
  for (let i = 0; i < 6; i++) { const r = 0.34 * (1 - i * 0.14) * h; const s = mesh(new THREE.DodecahedronGeometry(r, 0), M.stone()); s.position.set((i % 2 ? 0.02 : -0.02), y + r * 0.6, 0); s.rotation.set(i, i * 2, 0); g.add(s); y += r * 1.2; }
  g.userData.top = y; return g;
}
export function makeTripodTea() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const leg = mesh(new THREE.CylinderGeometry(0.012, 0.014, 1.1, 5), M.wood()); leg.position.set(Math.cos(a) * 0.25, 0.52, Math.sin(a) * 0.25); leg.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); g.add(leg); }
  const cup = mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.09, 10), M.tin()); cup.position.y = 0.55; g.add(cup);
  const chain = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.3, 4), M.brass()); chain.position.y = 0.78; g.add(chain);
  const ring = mesh(new THREE.TorusGeometry(0.28, 0.03, 5, 12), new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 1 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.03; g.add(ring);
  const em = new THREE.Mesh(new THREE.CircleGeometry(0.2, 10), M.ember()); em.rotation.x = -Math.PI / 2; em.position.y = 0.035; em.userData.ember = true; g.add(em);
  g.userData.ember = em; return g;
}
export function makeSignBoard(lines, w = 1.0, h = 0.7) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 180; const c = cv.getContext('2d');
  c.fillStyle = '#b79a6a'; c.fillRect(0, 0, 256, 180); c.fillStyle = '#2b2a26'; c.font = 'bold 20px "Segoe Script","Bradley Hand","Lucida Handwriting",cursive'; c.textAlign = 'center';
  const words = String(lines).split(' '); let line = '', y = 34;
  for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (c.measureText(t).width > 230) { c.fillText(line, 128, y); y += 26; line = wd; } else line = t; }
  c.fillText(line, 128, y);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group(); const board = mesh(new THREE.BoxGeometry(w, h, 0.04), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })); board.position.y = 1.0; g.add(board);
  const post = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 5), M.wood()); post.position.y = 0.7; g.add(post); return g;
}
/** Carved glyph tablet; `lines` are glyph texts stacked; `caption` small ink text. */
export function makeTablet(lines, { w = 2.6, h = 1.7, sign = false } = {}) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * h / w); const c = cv.getContext('2d');
  c.fillStyle = '#cdc3a8'; c.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 4000; i++) { c.fillStyle = `rgba(${90 + Math.random() * 60|0},${80 + Math.random() * 50|0},60,0.05)`; c.fillRect(Math.random() * cv.width, Math.random() * cv.height, 2 + Math.random() * 6, 1 + Math.random() * 2); }
  c.strokeStyle = 'rgba(70,60,40,.55)'; c.lineWidth = 6; c.strokeRect(14, 14, cv.width - 28, cv.height - 28);
  const rows = lines.length; const rowH = cv.height / (rows + 0.6);
  lines.forEach((ln, i) => {
    const toks = encode(ln); const step = Math.min(rowH * 0.9, (cv.width - 120) / toks.length); const total = step * toks.length; let x = (cv.width - total) / 2 + step / 2; const y = rowH * (i + 0.9);
    for (const t of toks) { if (isSignToken(t)) drawSign(c, x, y, step * 0.28); else drawGlyph(c, t, x, y, step * 0.27, '#7a4614'); x += step; }
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const side = new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.9 });
  const g = new THREE.Group(); const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.28), [side, side, side, side, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }), side]);
  slab.position.y = h / 2 + 0.05; slab.rotation.x = -0.18; slab.castShadow = true; slab.receiveShadow = true; g.add(slab); g.userData.tex = tex; return g;
}
export function makeGlint() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), M.glint()); core.position.y = 0.25; g.add(core);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.32, 24), M.glint()); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
  g.userData.pulse = (t) => { const s = 0.8 + 0.35 * Math.sin(t * 4); core.scale.setScalar(s); ring.scale.setScalar(0.9 + 0.2 * Math.sin(t * 2.2)); };
  return g;
}
export function makeTin() {
  const g = new THREE.Group(); const b = mesh(new THREE.BoxGeometry(0.3, 0.14, 0.2), M.tin()); b.position.y = 0.05; b.rotation.y = 0.4; g.add(b);
  const mound = mesh(new THREE.SphereGeometry(0.45, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xa8935c, roughness: 1 })); mound.scale.set(1, 0.18, 1); g.add(mound); return g;
}
/** Ground decal (flat) with glyph text; used for edited-chunk messages (photo-only) and chunk tint patches. */
export function makeGroundMessage(text, size = 10, { sign = false } = {}) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const c = cv.getContext('2d'); c.clearRect(0, 0, 1024, 1024);
  const words = text.split(' '); const toks = encode(text); const per = Math.min(10, Math.ceil(toks.length / Math.ceil(toks.length / 9))); const rows = []; let cur = []; for (const w of words) { if (cur.join(' ').length + w.length + 1 > per && cur.length) { rows.push(cur.join(' ')); cur = []; } cur.push(w); } rows.push(cur.join(' '));
  const rh = 900 / Math.max(rows.length, 3);
  rows.forEach((r, i) => { const n = r.length; const step = Math.min(rh, 880 / n); let x = 512 - (step * n) / 2 + step / 2; const y = 512 + (i - (rows.length - 1) / 2) * rh; for (const t of encode(r)) { if (t.kind !== 'space') drawGlyph(c, t, x, y, step * 0.34, '#ffffff'); x += step; } });
  if (sign) drawSign(c, 512, 140, 90, { color: '#E8B923', outline: '#2B2A26' });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, opacity: 0.95 }));
  m.rotation.x = -Math.PI / 2; return m;
}
export function makeLabelSprite(text, { w = 1.6, color = '#2b2a26' } = {}) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const c = cv.getContext('2d'); c.fillStyle = color; c.font = '28px Georgia,serif'; c.textAlign = 'center'; c.fillText(text, 128, 40);
  const t = new THREE.CanvasTexture(cv); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true })); s.scale.set(w, w / 4, 1); return s;
}
export { drawGlyphText };
