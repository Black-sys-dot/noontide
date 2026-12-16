/** Hand-inked survey map. Fog = arg.map reveal grid. Base layer is cached; markers drawn live. Left click: pin, right click/shift: remove. Wheel zoom, drag pan. */
import { h, clamp, rng, hash01 } from './util.js';
import { hhmm } from './util.js';

const INK = '#2b2a26', BRASS = '#8a7447', RUST = '#a8651f', COLD = '#2f3a45', SAFF = '#e8b923';
const BASE = 1600; // base canvas px for 2000 m
const wob = (r, a) => (r() - 0.5) * a;

export function createMap(ui) {
  const { ctx } = ui; const { state } = ctx; const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  let root, cvs, g, tip, lbl, baseCv, baseKey = '', view = { s: 1, x: 0, y: 0 }, W = 0, H = 0, drag = null, pending = null, hover = null, newCount = 0, legend;
  const arg = () => mod('arg'); const M = () => arg()?.map;
  const toW = (px, py) => { const k = fit() * view.s; return [(px - view.x) / k - 1000, (py - view.y) / k - 1000]; };
  const toS = (x, z) => { const k = fit() * view.s; return [(x + 1000) * k + view.x, (z + 1000) * k + view.y]; };
  const fit = () => Math.min(W, H) / 2000;
  function resetView() { view.s = 1; const k = fit(); view.x = (W - 2000 * k) / 2; view.y = (H - 2000 * k) / 2; }

  // ---- base (terrain wash + hachures + fog), redrawn when the reveal count changes
  function buildBase() {
    const m = M(); if (!m) return; const key = m.revealedCount() + ':' + m.grid; if (key === baseKey && baseCv) return; baseKey = key;
    const cv = baseCv || (baseCv = document.createElement('canvas')); cv.width = cv.height = BASE; const c = cv.getContext('2d'); const k = BASE / 2000;
    const world = mod('world'); const hf = (x, z) => { try { const v = world?.heightAt?.(x, z); return Number.isFinite(v) ? v : 0; } catch { return 0; } };
    // paper
    c.fillStyle = '#e4d9ba'; c.fillRect(0, 0, BASE, BASE); const r = rng(77);
    for (let i = 0; i < 2200; i++) { c.fillStyle = `rgba(${120 + r() * 40},${95 + r() * 30},50,${r() * 0.05})`; const s = 2 + r() * 14; c.fillRect(r() * BASE, r() * BASE, s, s); }
    const N = m.grid, cell = m.cell, SZ = cell * k;
    // height wash + hachures on surveyed cells
    const sub = 2; const hs = []; let hmin = 1e9, hmax = -1e9;
    for (let j = 0; j < N * sub; j++) for (let i = 0; i < N * sub; i++) { const x = -1000 + (i + .5) * cell / sub, z = -1000 + (j + .5) * cell / sub; const v = hf(x, z); hs[j * N * sub + i] = v; if (v < hmin) hmin = v; if (v > hmax) hmax = v; }
    const span = Math.max(1, hmax - hmin); const rr = rng(1234);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!m.revealed(i, j)) continue;
      for (let sj = 0; sj < sub; sj++) for (let si = 0; si < sub; si++) {
        const ii = i * sub + si, jj = j * sub + sj; const v = hs[jj * N * sub + ii]; const t = (v - hmin) / span;
        c.fillStyle = `rgba(${150 + t * 20},${128 + t * 22},${78 + t * 10},${0.1 + t * 0.2})`; c.fillRect((i * cell + si * cell / sub) * k, (j * cell + sj * cell / sub) * k, SZ / sub + 1, SZ / sub + 1);
        const gx = ((hs[jj * N * sub + Math.min(N * sub - 1, ii + 1)] ?? v) - (hs[jj * N * sub + Math.max(0, ii - 1)] ?? v)), gz = ((hs[Math.min(N * sub - 1, jj + 1) * N * sub + ii] ?? v) - (hs[Math.max(0, jj - 1) * N * sub + ii] ?? v));
        const sl = Math.hypot(gx, gz);
        if (sl > 0.9) { // hachure: short strokes along downhill direction
          const n = Math.min(4, 1 + (sl | 0)), px = (i * cell + (si + .5) * cell / sub) * k, py = (j * cell + (sj + .5) * cell / sub) * k, ang = Math.atan2(gz, gx);
          c.strokeStyle = 'rgba(43,42,38,.42)'; c.lineWidth = 1.1; c.lineCap = 'round';
          for (let q = 0; q < n; q++) { const ox = wob(rr, SZ / sub * .9), oy = wob(rr, SZ / sub * .9), len = 3 + Math.min(9, sl * 2.2) * rr(); c.beginPath(); c.moveTo(px + ox, py + oy); c.lineTo(px + ox + Math.cos(ang) * len, py + oy + Math.sin(ang) * len); c.stroke(); }
        }
      }
    }
    // coastline of fog: wobbly ink boundary
    c.strokeStyle = INK; c.lineWidth = 2.2; c.lineJoin = 'round'; const rb = rng(9);
    const rev = (i, j) => i >= 0 && j >= 0 && i < N && j < N && m.revealed(i, j);
    c.beginPath();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!rev(i, j)) continue; const x0 = i * SZ, y0 = j * SZ;
      const edge = (a, b, c2, d) => { const mx = (a + c2) / 2 + wob(rb, 6), my = (b + d) / 2 + wob(rb, 6); c.moveTo(a, b); c.quadraticCurveTo(mx, my, c2, d); };
      if (!rev(i, j - 1)) edge(x0, y0, x0 + SZ, y0); if (!rev(i, j + 1)) edge(x0, y0 + SZ, x0 + SZ, y0 + SZ); if (!rev(i - 1, j)) edge(x0, y0, x0, y0 + SZ); if (!rev(i + 1, j)) edge(x0 + SZ, y0, x0 + SZ, y0 + SZ);
    }
    c.stroke();
    // fog: darker paper + hatching on unrevealed cells
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (rev(i, j)) continue; const x0 = i * SZ, y0 = j * SZ;
      c.fillStyle = 'rgba(176,160,118,.55)'; c.fillRect(x0, y0, SZ + .5, SZ + .5);
      c.strokeStyle = 'rgba(43,42,38,.10)'; c.lineWidth = 1; c.beginPath();
      for (let q = -SZ; q < SZ; q += 9) { c.moveTo(x0 + q, y0 + SZ); c.lineTo(x0 + q + SZ, y0); } c.stroke();
    }
    // grid ticks (every 250 m) on revealed land only is overkill; draw faint full grid
    c.strokeStyle = 'rgba(138,116,71,.35)'; c.lineWidth = 1; c.setLineDash([2, 6]); c.beginPath(); for (let q = 0; q <= 2000; q += 250) { c.moveTo(q * k, 0); c.lineTo(q * k, BASE); c.moveTo(0, q * k); c.lineTo(BASE, q * k); } c.stroke(); c.setLineDash([]);
    // old-survey flourishes in the fog
    c.fillStyle = 'rgba(43,42,38,.35)'; c.font = 'italic 36px "Cormorant Garamond",Georgia,serif'; c.textAlign = 'center';
    for (const [x, z, t] of [[-780, -760, 'terra incognita'], [760, 700, 'unsurveyed'], [-760, 780, 'here the Office has not walked'], [770, -120, 'terra incognita']]) { const i = Math.floor((x + 1000) / cell), j = Math.floor((z + 1000) / cell); if (!rev(i, j)) { c.save(); c.translate((x + 1000) * k, (z + 1000) * k); c.rotate(-0.08); c.fillText(t, 0, 0); c.restore(); } }
  }

  // ---- marker glyphs
  function drawLandmark(c, kind, x, y, s) {
    c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = 1.6; c.lineCap = 'round'; c.lineJoin = 'round';
    switch (kind) {
      case 'camp': c.beginPath(); c.moveTo(x - s, y + s * .7); c.lineTo(x, y - s); c.lineTo(x + s, y + s * .7); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(x, y + s * .7); c.lineTo(x, y); c.stroke(); break;
      case 'monolith': c.beginPath(); c.moveTo(x - s * .35, y + s); c.lineTo(x - s * .18, y - s * 1.1); c.lineTo(x + s * .18, y - s * 1.1); c.lineTo(x + s * .35, y + s); c.closePath(); c.fill(); c.beginPath(); c.moveTo(x, y + s); c.lineTo(x + s * 1.2, y + s * .55); c.lineWidth = 1; c.stroke(); break;
      case 'tree': c.beginPath(); c.moveTo(x, y + s); c.lineTo(x, y - s * .2); c.stroke(); c.beginPath(); c.arc(x, y - s * .55, s * .6, 0, 7); c.stroke(); c.beginPath(); c.arc(x, y - s * .55, s * .12, 0, 7); c.fill(); break;
      case 'skull': c.beginPath(); c.arc(x, y - s * .1, s * .85, Math.PI, 0); c.lineTo(x + s * .6, y + s * .8); c.lineTo(x - s * .6, y + s * .8); c.closePath(); c.stroke(); c.beginPath(); c.arc(x - s * .3, y, s * .2, 0, 7); c.arc(x + s * .3, y, s * .2, 0, 7); c.fill(); break;
      case 'eye': c.beginPath(); c.moveTo(x - s * 1.2, y); c.quadraticCurveTo(x, y - s * 1.1, x + s * 1.2, y); c.quadraticCurveTo(x, y + s * 1.1, x - s * 1.2, y); c.stroke(); c.beginPath(); c.arc(x, y, s * .38, 0, 7); c.fill(); break;
      case 'barrow': c.beginPath(); c.arc(x, y + s * .6, s, Math.PI, 0); c.stroke(); c.beginPath(); c.moveTo(x - s * 1.2, y + s * .6); c.lineTo(x + s * 1.2, y + s * .6); c.stroke(); break;
      default: c.beginPath(); c.arc(x, y, s * .5, 0, 7); c.stroke();
    }
  }
  function drawWrong(c, kind, x, y, t, id) {
    // "not yours": too clean, cold blue-black, perfectly geometric, never jitters like hand ink
    const f = 0.82 + 0.18 * Math.sin(t * 1.7 + hash01(id) * 9); c.save(); c.globalAlpha = f; c.strokeStyle = COLD; c.fillStyle = COLD; c.lineWidth = 1.3; c.lineCap = 'butt';
    if (kind === 'hat') { c.beginPath(); c.ellipse(x, y + 4, 11, 3.2, 0, 0, 7); c.stroke(); c.beginPath(); c.moveTo(x - 6, y + 3); c.lineTo(x - 5, y - 6); c.lineTo(x + 5, y - 6); c.lineTo(x + 6, y + 3); c.stroke(); c.beginPath(); c.moveTo(x - 5.5, y - 1); c.lineTo(x + 5.5, y - 1); c.stroke(); }
    else if (kind === 'tomorrow') { c.beginPath(); c.moveTo(x - 6, y - 6); c.lineTo(x + 6, y + 6); c.moveTo(x + 6, y - 6); c.lineTo(x - 6, y + 6); c.stroke(); c.font = '600 12px "Courier Prime",monospace'; c.textAlign = 'left'; c.fillText(String((state.time.day | 0) + 1), x + 9, y - 6); }
    else { c.beginPath(); c.arc(x, y, 5, 0, 7); c.stroke(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.beginPath(); c.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8); c.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); c.stroke(); } }
    c.restore();
  }
  function rose(c, x, y, s) {
    c.save(); c.translate(x, y); c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, s * .55, 0, 7); c.stroke();
    for (let i = 0; i < 4; i++) { c.save(); c.rotate(i * Math.PI / 2); c.beginPath(); c.moveTo(0, -s); c.lineTo(s * .12, -s * .2); c.lineTo(0, 0); c.lineTo(-s * .12, -s * .2); c.closePath(); if (i === 0) c.fill(); else c.stroke(); c.restore(); }
    c.font = '700 ' + s * .48 + 'px "Cormorant Garamond",Georgia,serif'; c.textAlign = 'center'; c.fillText('N', 0, -s - 4); c.restore();
  }

  function draw(t) {
    if (!g) return; const dpr = Math.min(devicePixelRatio || 1, 2); const w = cvs.clientWidth, hh = cvs.clientHeight;
    if (w !== W || hh !== H) { W = w; H = hh; cvs.width = w * dpr; cvs.height = hh * dpr; if (!view._init) { resetView(); view._init = true; } }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#cfc3a0'; g.fillRect(0, 0, W, H);
    buildBase(); const k = fit() * view.s;
    if (baseCv) { g.imageSmoothingQuality = 'high'; g.drawImage(baseCv, view.x, view.y, 2000 * k, 2000 * k); }
    g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(view.x, view.y, 2000 * k, 2000 * k);
    const m = M(); if (!m) return;
    // landmarks
    g.font = 'italic 600 18px "Cormorant Garamond",Georgia,serif'; g.textAlign = 'left';
    const lms = m.landmarks(); const items = [];
    for (const L of lms) { const [sx, sy] = toS(L.x, L.z); drawLandmark(g, L.kind, sx, sy, 8 + view.s * 2); g.fillStyle = INK; g.fillText(L.name, sx + 14, sy + 5); items.push({ x: sx, y: sy, text: L.name }); }
    // own pins
    const pins = arg()?.pins?.list?.() || [];
    pins.forEach((p, i) => { const [sx, sy] = toS(p.x, p.z); g.strokeStyle = RUST; g.lineWidth = 2.4; g.beginPath(); g.moveTo(sx - 6, sy - 6); g.lineTo(sx + 6, sy + 6); g.moveTo(sx + 6, sy - 6); g.lineTo(sx - 6, sy + 6); g.stroke(); g.fillStyle = RUST; g.font = 'italic 600 17px "Cormorant Garamond",Georgia,serif'; if (p.label) g.fillText(p.label, sx + 10, sy - 6); items.push({ x: sx, y: sy, text: p.label || 'your mark (day ' + p.day + ')', pin: i }); });
    // not yours
    for (const n of m.notYours()) { const [sx, sy] = toS(n.x, n.z); drawWrong(g, n.kind, sx, sy, t, n.id); items.push({ x: sx, y: sy, text: n.kind === 'hat' ? 'A hat.' : n.kind === 'tomorrow' ? 'Dated tomorrow.' : 'Not yours.', wrong: true }); }
    // player: saffron wedge
    const [px, py] = toS(state.player.pos[0], state.player.pos[2]); const yaw = state.player.yaw || 0;
    g.save(); g.translate(px, py); g.rotate(-yaw); g.fillStyle = SAFF; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke(); g.restore();
    items.push({ x: px, y: py, text: 'You, ' + hhmm(state.time.hour) });
    rose(g, W - 52, 58, 24);
    // scale bar
    const bar = 250 * k; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(24, H - 22); g.lineTo(24 + bar, H - 22); g.moveTo(24, H - 27); g.lineTo(24, H - 17); g.moveTo(24 + bar, H - 27); g.lineTo(24 + bar, H - 17); g.stroke(); g.fillStyle = INK; g.font = '12px "Courier Prime",monospace'; g.fillText('250 paces ~ 250 m', 30, H - 30);
    // hover tip
    hover = null; if (drag?.moved) { tip.style.display = 'none'; return; }
    if (cvs._mx != null) { let best = 16; for (const it of items) { const d = Math.hypot(it.x - cvs._mx, it.y - cvs._my); if (d < best) { best = d; hover = it; } } }
    if (hover) { tip.style.display = 'block'; tip.textContent = hover.text; tip.style.left = Math.min(W - 160, hover.x + 14) + 'px'; tip.style.top = Math.max(0, hover.y - 30) + 'px'; tip.style.color = hover.wrong ? COLD : INK; tip.style.fontFamily = hover.wrong ? '"Courier Prime",monospace' : ''; tip.style.fontStyle = hover.wrong ? 'normal' : ''; } else tip.style.display = 'none';
  }

  function build() {
    root = h('div', 'u-scr u-veil'); const box = h('div', 'u-paper u-map'); const x = h('button', 'u-x', '×'); x.onclick = () => ui.close('map');
    box.append(x, h('div', 'bar', '<b>Survey of the Steppe</b><span>Day ' + (state.time.day | 0) + ' &middot; ' + hhmm(state.time.hour) + '</span>'));
    const wrap = h('div', 'cv'); cvs = h('canvas'); tip = h('div', 'tip'); lbl = h('input', 'lbl', '', { maxlength: 24, placeholder: 'name this mark' }); wrap.append(cvs, tip, lbl); box.append(wrap);
    legend = h('div', 'leg', '<span>Click: mark &middot; Right-click or Shift-click a mark: rub out &middot; Wheel: zoom &middot; Drag: move</span><span class="note"></span>'); box.append(legend); root.append(box); g = cvs.getContext('2d'); view._init = false; baseKey = ''; W = H = 0;
    const m = M(); newCount = m?.onOpen?.() || 0; if (newCount > 0) setTimeout(() => ui.hud.toast(newCount > 1 ? 'There are markers on your chart that you did not place.' : 'There is a marker on your chart that you did not place.', 4800), 350);
    legend.querySelector('.note').textContent = m ? Math.round(m.revealedCount() / (m.grid * m.grid) * 100) + '% surveyed' : '';
    const pos = (e) => { const r = cvs.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cvs.addEventListener('mousemove', (e) => { const [mx, my] = pos(e); cvs._mx = mx; cvs._my = my; if (drag) { if (Math.hypot(mx - drag.x, my - drag.y) > 4) drag.moved = true; if (drag.moved) { view.x = drag.vx + mx - drag.x; view.y = drag.vy + my - drag.y; } } });
    cvs.addEventListener('mouseleave', () => { cvs._mx = null; });
    cvs.addEventListener('mousedown', (e) => { if (e.button === 0) { const [mx, my] = pos(e); drag = { x: mx, y: my, vx: view.x, vy: view.y, moved: false }; } });
    cvs.addEventListener('mouseup', (e) => {
      const [mx, my] = pos(e); const d = drag; drag = null;
      if (e.button === 2 || (e.button === 0 && e.shiftKey)) { removeNear(mx, my); return; }
      if (e.button === 0 && d && !d.moved) { if (hover?.pin != null) { if (e.shiftKey) removeNear(mx, my); return; } place(mx, my); }
    });
    cvs.addEventListener('contextmenu', (e) => e.preventDefault());
    cvs.addEventListener('wheel', (e) => { e.preventDefault(); const [mx, my] = pos(e); const [wx, wz] = toW(mx, my); view.s = clamp(view.s * (e.deltaY < 0 ? 1.18 : 1 / 1.18), 1, 5); const k = fit() * view.s; view.x = mx - (wx + 1000) * k; view.y = my - (wz + 1000) * k; clampView(); }, { passive: false });
    lbl.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.code === 'Enter') { commitLabel(); } else if (ev.code === 'Escape') { cancelLabel(); } });
    return root;
  }
  function clampView() { const k = fit() * view.s; view.x = clamp(view.x, W - 2000 * k - 40, 40); view.y = clamp(view.y, H - 2000 * k - 40, 40); if (2000 * k < W) view.x = (W - 2000 * k) / 2; if (2000 * k < H) view.y = (H - 2000 * k) / 2; }
  function place(mx, my) {
    const [x, z] = toW(mx, my); if (x < -1000 || x > 1000 || z < -1000 || z > 1000) return; const pins = arg()?.pins; if (!pins) return;
    pins.add(Math.round(x), Math.round(z), ''); const n = pins.list().length - 1; pending = n; lbl.style.display = 'block'; lbl.style.left = Math.min(W - 160, mx + 12) + 'px'; lbl.style.top = Math.min(H - 30, my + 8) + 'px'; lbl.value = ''; setTimeout(() => lbl.focus(), 0);
  }
  function commitLabel() { const p = arg()?.pins?.list?.()[pending]; if (p) p.label = lbl.value.trim(); cancelLabel(true); }
  function cancelLabel() { lbl.style.display = 'none'; lbl.blur(); pending = null; }
  function removeNear(mx, my) { const pins = arg()?.pins; if (!pins) return; let bi = -1, bd = 14; pins.list().forEach((p, i) => { const [sx, sy] = toS(p.x, p.z); const d = Math.hypot(sx - mx, sy - my); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0) pins.remove(bi); }
  return {
    id: 'map', pause: true, open: build, update(dt, t) { draw(t); },
    onKey(e) { if (e.target === lbl) return false; if (e.code === 'Escape' || e.code === 'KeyM') { if (pending != null) { cancelLabel(); return true; } ui.close('map'); return true; } return false; },
    close() { cancelLabel(); },
  };
}
