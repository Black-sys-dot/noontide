/** HUD: Sunweight dial, compass ribbon (true shadow bearing), weapon plate, vitals, crosshair, prompt, toasts, subtitles. DOM + one 2D canvas. */
import { sunElevation } from '../core/sun.js';
import { h, esc, clamp, hhmm } from './util.js';
import { yellowSignSVG } from '../arg/glyphs.js';

const WNAME = { revolver: 'Brass Revolver', carbine: 'Rune Carbine', grenade: 'Shade Grenade', lantern: 'Lantern' };
const BANDS = { calm: 'Calm', tense: 'Tense', dread: 'Dread', zenith: 'Zenith' };
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const ARC = (cx, cy, r, a0, a1) => { const p = (a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; };

export function createHud(ui) {
  const { ctx } = ui; const { state, bus, EV, input } = ctx;
  const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  const root = document.getElementById('hud'); root.innerHTML = '';
  // ---------- dial
  const dial = h('div', 'u-plate'); dial.id = 'u-dial';
  const CX = 100, CY = 96; let ticks = '';
  for (let hr = 6; hr <= 18; hr++) { const a = Math.PI * (1 - (hr - 6) / 12), big = hr % 3 === 0, r0 = big ? 66 : 70, r1 = 76; ticks += `<line x1="${CX + r0 * Math.cos(a)}" y1="${CY - r0 * Math.sin(a)}" x2="${CX + r1 * Math.cos(a)}" y2="${CY - r1 * Math.sin(a)}" stroke="#2b2a26" stroke-width="${big ? 1.6 : .8}"/>`; }
  const lab = (hr, t) => { const a = Math.PI * (1 - (hr - 6) / 12); return `<text x="${CX + 87 * Math.cos(a)}" y="${CY - 87 * Math.sin(a) + 3}" font-size="9.5" text-anchor="middle" font-family="'Cormorant Garamond',Georgia,serif" font-weight="600" fill="#4a463c" letter-spacing=".6">${t}</text>`; };
  let bt = ''; for (const w of [0.25, 0.6, 0.9]) { const a = Math.PI * (1 - w); bt += `<line x1="${CX + 52 * Math.cos(a)}" y1="${CY - 52 * Math.sin(a)}" x2="${CX + 62 * Math.cos(a)}" y2="${CY - 62 * Math.sin(a)}" stroke="${w === 0.9 ? '#e8b923' : '#2b2a26'}" stroke-width="${w === 0.9 ? 1.5 : 1}"/>`; }
  dial.innerHTML = `<svg viewBox="0 0 200 106"><path d="${ARC(CX, CY, 80, Math.PI, 0)}" fill="none" stroke="#8a7447" stroke-width="2.1"/><path d="${ARC(CX, CY, 73, Math.PI, 0)}" fill="none" stroke="#8a7447" stroke-opacity=".35" stroke-width=".6" stroke-dasharray="1.5 3.5"/><path d="${ARC(CX, CY, 64, Math.PI, 0)}" fill="none" stroke="#2b2a26" stroke-opacity=".16" stroke-width="7" pathLength="100"/><path id="u-wt" d="${ARC(CX, CY, 64, Math.PI, 0)}" fill="none" stroke="#2b2a26" stroke-width="7" stroke-linecap="butt" pathLength="100" stroke-dasharray="0 100"/>${ticks}${bt}${lab(6, 'VI')}${lab(12, 'XII')}${lab(18, 'XVIII')}<line x1="${CX}" y1="${CY - 82}" x2="${CX}" y2="${CY - 77}" stroke="#2b2a26"/>
  <g id="u-sun"><g id="u-sunr" stroke="#2b2a26" stroke-width="1.2"></g><circle r="6.5" fill="#e8b923" stroke="#2b2a26" stroke-width="1.4"/></g>
  <text id="u-clock" x="${CX}" y="${CY - 22}" font-size="22" text-anchor="middle" font-family="'Cormorant Garamond',Georgia,serif" fill="#2b2a26" font-weight="700" letter-spacing="1.6" style="font-variant-numeric:tabular-nums lining-nums">00:00</text><text id="u-day" x="${CX}" y="${CY - 7}" font-size="9.5" text-anchor="middle" font-family="'Cormorant Garamond',Georgia,serif" font-weight="600" fill="#4a463c" letter-spacing="2.4">DAY 1</text></svg><div class="ln"><span>Sunweight</span><span class="band">Calm</span></div>`;
  const wt = dial.querySelector('#u-wt'), sunG = dial.querySelector('#u-sun'), sunR = dial.querySelector('#u-sunr'), clockT = dial.querySelector('#u-clock'), dayT = dial.querySelector('#u-day'), bandT = dial.querySelector('.band');
  { let s = ''; for (let i = 0; i < 10; i++) { const a = i * 36 * Math.PI / 180; s += `<line x1="${Math.cos(a) * 9}" y1="${Math.sin(a) * 9}" x2="${Math.cos(a) * 13}" y2="${Math.sin(a) * 13}"/>`; } sunR.innerHTML = s; }
  // ---------- compass ribbon
  const comp = h('div', 'u-plate'); comp.id = 'u-comp'; const cv = h('canvas'); comp.append(cv); const cinfo = h('div'); cinfo.id = 'u-compinfo';
  const c2 = cv.getContext('2d'); let cw = 0, ch = 0;
  // ---------- ammo
  const ammo = h('div', 'u-plate off'); ammo.id = 'u-ammo'; ammo.innerHTML = '<div class="wp"></div><div class="mag"></div><div class="pips"></div><div class="chg" style="display:none"><b></b></div><div class="rl"></div><div class="ex"></div>';
  const A = { wp: ammo.querySelector('.wp'), mag: ammo.querySelector('.mag'), pips: ammo.querySelector('.pips'), chg: ammo.querySelector('.chg'), chgb: ammo.querySelector('.chg b'), rl: ammo.querySelector('.rl'), ex: ammo.querySelector('.ex') };
  // ---------- vitals
  const vit = h('div'); vit.id = 'u-vit';
  const row = (cls, label) => { const r = h('div', 'r ' + cls, `<span></span><b></b><i style="left:33%"></i><i style="left:66%"></i><em>${label}</em>`); vit.append(r); return { r, b: r.querySelector('b') }; };
  const V = { hp: row('hp', 'Constitution'), st: row('st', 'Wind'), dr: row('dread', 'Dread') }; V.hp.r.querySelectorAll('i').forEach((i) => i.remove()); V.st.r.querySelectorAll('i').forEach((i) => i.remove());
  // ---------- crosshair
  const cross = h('div', 'idle'); cross.id = 'u-cross'; cross.innerHTML = '<i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="dot"></i><svg viewBox="-18 -18 36 36"><circle r="15" fill="none" stroke="#2b2a26" stroke-width="2" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90)" opacity=".85"/></svg><div class="hit"></div>';
  const X = { t: cross.querySelector('.t'), b: cross.querySelector('.b'), l: cross.querySelector('.l'), r: cross.querySelector('.r'), ring: cross.querySelector('circle'), hit: cross.querySelector('.hit') };
  // ---------- prompt / toasts / subs / hint
  const prompt = h('div', 'u-plate'); prompt.id = 'u-prompt'; const toasts = h('div'); toasts.id = 'u-toasts'; const subs = h('div'); subs.id = 'u-subs'; const hint = h('div', 'u-plate'); hint.id = 'u-hint';
  hint.innerHTML = 'WASD move &middot; Shift run &middot; <kbd>V</kbd> view &middot; <kbd>E</kbd> use &middot; <kbd>Tab</kbd> field book &middot; <kbd>M</kbd> map &middot; <kbd>Esc</kbd> menu';
  root.append(dial, comp, cinfo, ammo, vit, cross, prompt, toasts, subs, hint);
  let dbg = null; if (/[?&]debug/.test(location.search)) { dbg = h('div'); dbg.id = 'u-dbg'; root.append(dbg); }

  // ---------- toasts / subtitles
  const lastToast = { t: '', at: 0 };
  function toast(text, ms = 3200) {
    if (!text) return; const now = performance.now(); if (text === lastToast.t && now - lastToast.at < 900) return; lastToast.t = text; lastToast.at = now;
    const e = h('div', 'u-toast u-plate' + (/yellow|sign/i.test(text) ? ' yellow' : ''), esc(text)); toasts.append(e); while (toasts.children.length > 4) toasts.firstChild.remove();
    setTimeout(() => e.classList.add('out'), ms); setTimeout(() => e.remove(), ms + 800);
  }
  function subtitle(text, ms = 4000, who = '') {
    if (!text) return; const e = h('div', 'u-sub', (who ? `<b>${esc(String(who).replace(/_/g, ' '))}</b>` : '') + esc(text)); subs.append(e); while (subs.children.length > 3) subs.firstChild.remove();
    setTimeout(() => e.classList.add('out'), ms); setTimeout(() => e.remove(), ms + 700);
  }
  const offs = [bus.on(EV.TOAST, (p) => toast(p?.text, p?.ms)), bus.on(EV.SUBTITLE, (p) => subtitle(p?.text, p?.ms, p?.who))];
  let hintT = 0; function showHint(sec = 14) { hint.classList.add('on'); hintT = sec; }

  // ---------- compass drawing
  function drawRibbon(t, comp_) {
    const dpr = Math.min(devicePixelRatio || 1, 2); const W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
    if (cw !== W * dpr || ch !== H * dpr) { cv.width = cw = W * dpr; cv.height = ch = H * dpr; }
    c2.setTransform(dpr, 0, 0, dpr, 0, 0); c2.clearRect(0, 0, W, H);
    const hd = comp_ ? comp_.headingDeg : ((-state.player.yaw * 180 / Math.PI) % 360 + 360) % 360; const span = 110, ppd = W / span;
    const X0 = (d) => W / 2 + (((d - hd + 540) % 360) - 180) * ppd;
    c2.strokeStyle = '#2b2a26'; c2.fillStyle = '#2b2a26'; c2.lineCap = 'butt';
    for (let d = 0; d < 360; d += 5) {
      const x = X0(d); if (x < -20 || x > W + 20) continue; const maj = d % 45 === 0, mid = d % 15 === 0; c2.lineWidth = maj ? 1.6 : 1; c2.globalAlpha = maj ? 1 : 0.7;
      c2.beginPath(); c2.moveTo(x, H); c2.lineTo(x, H - (maj ? 12 : mid ? 8 : 4.5)); c2.stroke();
      if (maj) { c2.font = (d % 90 === 0 ? '700 16px ' : '600 12px ') + '"Cormorant Garamond",Georgia,serif'; c2.textAlign = 'center'; c2.globalAlpha = 1; c2.fillStyle = d === 0 ? '#a8651f' : '#2b2a26'; c2.fillText(CARD[d / 45], x, 16); }
      else if (d % 15 === 0) { c2.font = '10px "Courier Prime",monospace'; c2.textAlign = 'center'; c2.globalAlpha = .65; c2.fillStyle = '#2b2a26'; c2.fillText(d, x, 16); }
    }
    c2.globalAlpha = 1;
    // markers (only with the sun-compass up and the lens not smoked)
    if (comp_ && comp_.on && !comp_.obscured) {
      const mark = (deg, kind) => {
        let x = X0(deg), edge = 0; if (x < 12) { x = 12; edge = -1; } else if (x > W - 12) { x = W - 12; edge = 1; }
        if (kind === 'sun') { c2.fillStyle = '#e8b923'; c2.strokeStyle = '#2b2a26'; c2.lineWidth = 1.3; c2.beginPath(); c2.arc(x, 8, 4.5, 0, 7); c2.fill(); c2.stroke(); }
        else if (kind === 'shadow') { c2.fillStyle = '#2b2a26'; c2.beginPath(); c2.moveTo(x - 5, 2); c2.lineTo(x + 5, 2); c2.lineTo(x + 1.5, 17); c2.lineTo(x - 1.5, 17); c2.closePath(); c2.fill(); c2.strokeStyle = '#e9e2cf'; c2.lineWidth = .8; c2.stroke(); }
        else { c2.strokeStyle = '#a8651f'; c2.setLineDash([2, 2]); c2.lineWidth = 1.4; c2.beginPath(); c2.moveTo(x, 1); c2.lineTo(x, H); c2.stroke(); c2.setLineDash([]); }
        if (edge) { c2.fillStyle = kind === 'sun' ? '#e8b923' : '#2b2a26'; c2.beginPath(); c2.moveTo(x + edge * 7, 8); c2.lineTo(x + edge * 2, 3); c2.lineTo(x + edge * 2, 13); c2.fill(); }
      };
      mark(comp_.azimuthDeg, 'sun'); mark(comp_.shadowBearingDeg, 'shadow'); if (comp_.ghost?.active) mark(comp_.ghost.bearingDeg, 'ghost');
    }
    // centre lubber line + edge fade
    c2.fillStyle = '#2b2a26'; c2.beginPath(); c2.moveTo(W / 2 - 4, 0); c2.lineTo(W / 2 + 4, 0); c2.lineTo(W / 2, 6); c2.fill();
    c2.globalCompositeOperation = 'destination-out'; const g = c2.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.14, 'rgba(0,0,0,0)'); g.addColorStop(.86, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); c2.fillStyle = g; c2.fillRect(0, 0, W, H); c2.globalCompositeOperation = 'source-over';
    void t;
  }

  // ---------- update
  const L = { sx: 0, sy: 0, sp: 0, night: null, hd: -1, ck: '', gap: -1, ch: -1, hitO: -1, hp: -1, hpOn: null, st: -1, stOn: null, dr: -1, drOn: null };
  addEventListener('resize', () => { L.hd = -1e9; });
  let lastClock = '', lastDay = -1, lastBand = '', lastW = -1, lastInfo = '', lastAmmoKey = '', fpsAcc = 0, fpsN = 0, fps = 0, pipsKey = '';
  function update(dt, t) {
    const S = state, W = S.sun.weight || 0, hour = S.time.hour;
    // dial
    const clock = hhmm(hour); if (clock !== lastClock) { clockT.textContent = clock; lastClock = clock; }
    const day = S.time.day | 0; if (day !== lastDay) { dayT.textContent = 'DAY ' + day; lastDay = day; }
    if (S.sun.band !== lastBand) { bandT.textContent = BANDS[S.sun.band] || S.sun.band; lastBand = S.sun.band; dial.style.setProperty('--b', S.sun.band); dial.dataset.band = S.sun.band; }
    if (Math.abs(W - lastW) > 0.004) { wt.setAttribute('stroke-dasharray', (W * 100).toFixed(1) + ' 100'); lastW = W; }
    const tt = clamp((hour - 6) / 12, 0, 1), a = Math.PI * (1 - tt), night = sunElevation(hour) <= 0; const pul = S.sun.band === 'zenith' ? 1 + 0.12 * Math.sin(t * 5) : 1;
    { const sx = Math.round((CX + 80 * Math.cos(a)) * 10), sy = Math.round((CY - 80 * Math.sin(a)) * 10), sp = Math.round(pul * 100); if (sx !== L.sx || sy !== L.sy || sp !== L.sp) { L.sx = sx; L.sy = sy; L.sp = sp; sunG.setAttribute('transform', `translate(${sx / 10} ${sy / 10}) scale(${sp / 100})`); } if (night !== L.night) { L.night = night; sunG.style.opacity = night ? 0.35 : 1; } }
    // compass
    const pl = mod('player'), cp = pl?.compass;
    { const hd = cp ? cp.headingDeg : -state.player.yaw * 180 / Math.PI; const ck = cp && cp.on && !cp.obscured ? Math.round(cp.azimuthDeg * 10) + '|' + Math.round(cp.shadowBearingDeg * 10) + '|' + (cp.ghost?.active ? Math.round(cp.ghost.bearingDeg * 10) : '-') : '';
      if (Math.abs(hd - L.hd) > 0.05 || ck !== L.ck) { L.hd = hd; L.ck = ck; drawRibbon(t, cp); } }
    const info = cp && cp.on ? (cp.obscured ? 'The needle swims behind the smoked glass.' : `SHADOW ${String(Math.round(cp.shadowBearingDeg)).padStart(3, '0')}°   SUN ${String(Math.round(cp.azimuthDeg)).padStart(3, '0')}° EL ${cp.elevationDeg.toFixed(0)}°` + (cp.ghost?.active ? `   GHOST ${cp.ghost.clock} ${String(Math.round(cp.ghost.bearingDeg)).padStart(3, '0')}°` : `   scrub (wheel) ${cp.scrubsLeft ?? 0}`)) : '';
    if (info !== lastInfo) { cinfo.textContent = info; cinfo.classList.toggle('on', !!info); lastInfo = info; }
    // ammo
    const cb = mod('combat'), st = cb?.status, cur = cb?.current;
    const show = !!cb && (!!cur || st?.lantern);
    ammo.classList.toggle('off', !show);
    if (show && st) {
      const w = cur || 'lantern'; const key = [w, st.mag, st.magCap, st.reserve, st.grenades, st.silver, Math.round(st.oil), st.runeHits, st.runeReady, S.inventory.plates].join('|');
      if (key !== lastAmmoKey) {
        lastAmmoKey = key; A.wp.textContent = WNAME[w] || w;
        if (w === 'revolver' || w === 'carbine') { A.mag.innerHTML = `${st.mag}<small>/ ${st.reserve}</small>`; const k = w + st.magCap + ':' + st.mag; if (k !== pipsKey && st.magCap <= 10) { pipsKey = k; A.pips.innerHTML = Array.from({ length: st.magCap }, (_, i) => `<i class="${i < st.mag ? '' : 'e'}"></i>`).join(''); } else if (st.magCap > 10) { A.pips.innerHTML = ''; } }
        else if (w === 'grenade') { A.mag.innerHTML = `${st.grenades}<small>shade</small>`; A.pips.innerHTML = ''; pipsKey = ''; }
        else { A.mag.innerHTML = `${Math.round(st.oil)}<small>oil</small>`; A.pips.innerHTML = ''; pipsKey = ''; }
        const ex = []; if (w === 'revolver') ex.push(st.silver ? 'silver loaded' : 'lead loaded'); if (w === 'carbine' && st.runeHits) ex.push('rune chain ' + st.runeHits); if (w !== 'grenade' && st.grenades) ex.push('shade ×' + st.grenades); ex.push('plates ' + (S.inventory.plates | 0)); A.ex.textContent = ex.join('  ·  ');
      }
      const showChg = w === 'carbine' && (st.charge > 0.01 || st.runeReady); A.chg.style.display = showChg ? '' : 'none'; if (showChg) { A.chgb.style.width = (clamp(st.runeReady ? 1 : st.charge) * 100).toFixed(0) + '%'; A.chgb.classList.toggle('full', !!st.runeReady || st.charge >= 0.99); }
      A.rl.style.width = st.reloading > 0 ? (st.reloading * 100).toFixed(0) + '%' : '0';
    }
    // vitals (value-cached to avoid redundant DOM writes)
    const hp = S.player.hp ?? 100, stm = S.player.stamina ?? 100, dr = S.player.dread || 0;
    const hpOn = hp < 99, stOn = stm < 96, drOn = dr > 4;
    const hpPct = Math.round(clamp(hp / 100) * 500), stPct = Math.round(clamp(stm / 100) * 500), drPct = Math.round(clamp(dr / 100) * 500);
    if (hpOn !== L.hpOn) { L.hpOn = hpOn; V.hp.r.classList.toggle('on', hpOn); }
    if (hpPct !== L.hp) { L.hp = hpPct; V.hp.b.style.width = (hpPct / 5).toFixed(1) + '%'; }
    if (stOn !== L.stOn) { L.stOn = stOn; V.st.r.classList.toggle('on', stOn); }
    if (stPct !== L.st) { L.st = stPct; V.st.b.style.width = (stPct / 5).toFixed(1) + '%'; }
    if (drOn !== L.drOn) { L.drOn = drOn; V.dr.r.classList.toggle('on', drOn); }
    if (drPct !== L.dr) { L.dr = drPct; V.dr.b.style.width = (drPct / 5).toFixed(1) + '%'; }
    // crosshair
    const xc = cb?.crosshair, camUp = !!S.player.gear?.camera, ads = !!(cb?.canAim && input.mouse.right);
    const hideX = camUp || ctx.paused || ui.stack.length > 0;
    cross.classList.toggle('off', hideX); if (!hideX) {
      const armed = !!xc?.visible; cross.classList.toggle('idle', !armed); cross.classList.toggle('ads', ads && armed);
      if (armed) {
        const fov = ctx.camera.fov * Math.PI / 360; let gap = (xc.spread || 0.01) * (innerHeight / 2) / Math.tan(fov); gap = clamp(gap, 4, 90) * (ads ? 0.55 : 1);
        const g10 = Math.round(gap * 4); if (g10 !== L.gap) { L.gap = g10; gap = g10 / 4; X.t.style.transform = `translateY(${-(gap + 8)}px)`; X.b.style.transform = `translateY(${gap}px)`; X.l.style.transform = `translateX(${-(gap + 8)}px)`; X.r.style.transform = `translateX(${gap}px)`; }
        const ch = Math.round(clamp(xc.charge || 0) * 100); if (ch !== L.ch) { L.ch = ch; X.ring.setAttribute('stroke-dasharray', ch + ' 100'); }
      }
      const age = performance.now() / 1000 - (xc?.hitT ?? -10); if (age < 0.3) { L.hitO = 1; X.hit.style.opacity = (1 - age / 0.3).toFixed(2); X.hit.style.transform = `rotate(45deg) scale(${xc.hitKind === 'kill' ? 1.5 : 1})`; X.hit.style.filter = xc.hitKind === 'weak' ? 'drop-shadow(0 0 2px #e8b923)' : ''; } else if (L.hitO !== 0) { L.hitO = 0; X.hit.style.opacity = 0; }
    }
    // prompt
    const cur2 = mod('arg')?.interaction?.current; const on = !!cur2 && !ctx.paused && ui.stack.length === 0;
    if (on) { const k = `${cur2.key || 'E'}|${cur2.text}`; if (prompt._k !== k) { prompt._k = k; prompt.innerHTML = `<kbd>${esc(cur2.key || 'E')}</kbd><span>${esc(cur2.text)}</span>`; } }
    prompt.classList.toggle('on', on);
    if (hintT > 0) { hintT -= dt; if (hintT <= 0) hint.classList.remove('on'); }
    if (dbg) { fpsAcc += dt || 0.016; fpsN++; if (fpsAcc > 0.5) { fps = Math.round(fpsN / fpsAcc); fpsN = 0; fpsAcc = 0; const P = ctx.perf, q = ctx.quality; dbg.textContent = `${clock} W${W.toFixed(2)} ${S.sun.band} ${fps}fps ${q.preset}x${q.drs.toFixed(2)} ema${q.ema.toFixed(1)}ms` + (P ? ` | upd ${P.updMs.toFixed(1)} draw ${P.drawMs.toFixed(1)}ms worst ${P.worst.toFixed(0)}ms | ${P.calls} calls ${(P.tris / 1000).toFixed(0)}k tris | geo ${P.geos} tex ${P.tex} prog ${P.progs}` : '') + ` | ${q.gpu.replace(/^ANGLE \(|\)$/g, '').slice(0, 48)}`; } }
  }
  void yellowSignSVG;
  return { root, update, toast, subtitle, showHint, dispose() { offs.forEach((f) => f()); root.innerHTML = ''; } };
}
