/** Wireless: tuning dial + live spectrum/spectrogram (audio.getAnalyser). Find the Sign in the noon broadcast. */
import { h, clamp, esc } from './util.js';

const freqKc = (f) => 530 + f * (1700 - 530); // dial 0..1 -> AM kilocycles, flavour only

export function createRadioView(ui) {
  const { ctx } = ui; const { state, bus } = ctx; const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  let host, spec, sg, dial, readEl, swEl, logEl, an = null, buf = null, lastCol = 0, ds = null, dragging = false, scroll = 0;
  const radio = () => mod('audio')?.radio;
  function has() { return !!state.flags.radio; }
  function mount(el) {
    host = el; host.innerHTML = '';
    const box = h('div', 'u-radio'); box.style.cssText = 'width:auto;padding:0';
    if (!has()) { box.append(h('div', 'u-empty', 'The Surveyors’ wireless is not yours yet. Somewhere below the Eye there is a set that will be.')); host.append(box); host._dead = true; return; }
    host._dead = false;
    box.append(h('h2', '', 'The Wireless'));
    spec = h('canvas'); spec.height = 90; spec.style.height = '90px'; sg = h('canvas'); sg.height = 190; sg.style.cssText = 'height:190px;margin-top:6px;background:#e6dcc0';
    const row = h('div', 'u-dialrow'); dial = h('div', 'dial'); readEl = h('div', 'read', '---'); swEl = h('div', 'u-sw' + (radio()?.on ? ' on' : '')); swEl.title = 'Power';
    row.append(swEl, dial, readEl);
    logEl = h('div', 'log'); box.append(spec, sg, row, h('div', 'help', 'Drag the dial or use ← → (Shift for fine). Space switches the set. The voice at noon draws pictures in the sound: watch the lower trace (time runs left to right, pitch upward).'), logEl);
    host.append(box); drawDial();
    swEl.onclick = () => power(!radio()?.on);
    const setF = (e) => { const r = dial.getBoundingClientRect(); tune(clamp((e.clientX - r.left - 14) / (r.width - 28))); };
    dial.onmousedown = (e) => { dragging = true; setF(e); }; window.addEventListener('mousemove', mv); window.addEventListener('mouseup', mu); host._cleanup = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', mu); };
    function mv(e) { if (dragging) setF(e); } function mu() { dragging = false; }
    dial.addEventListener('wheel', (e) => { e.preventDefault(); tune(clamp((radio()?.freq ?? 0.3) + (e.deltaY > 0 ? 1 : -1) * 0.002)); }, { passive: false });
    const lg = state.arg.radioLog || []; logEl.innerHTML = lg.length ? 'Taken down in pencil: ' + lg.map((l) => `<div>${esc(l)}</div>`).join('') : '';
    an = mod('audio')?.getAnalyser?.() || null; if (an) buf = new Uint8Array(an.frequencyBinCount);
    sizeCanvases(); lastCol = 0;
  }
  function power(on) { const a = mod('arg')?.radio; if (a) a.power(on); else bus.emit('radio:power', { on }); if (radio()?.power && !a) radio().power(on); swEl?.classList.toggle('on', on); }
  function tune(f) { const a = mod('arg')?.radio; if (a) a.tune(f); radio()?.tune?.(f); bus.emit('radio:tune', { freq: f }); }
  function sizeCanvases() { for (const c of [spec, sg]) { if (!c) continue; c.width = Math.max(300, c.clientWidth || 800); } sg?.getContext('2d').clearRect(0, 0, sg.width, sg.height); scroll = 0; }
  function drawDial() {
    const w = 700; let s = `<svg viewBox="0 0 ${w} 74" width="100%" height="74" preserveAspectRatio="none"><rect x="14" y="8" width="${w - 28}" height="52" fill="#efe6cc" stroke="#2b2a26" stroke-width="1.4"/>`;
    for (let i = 0; i <= 60; i++) { const x = 14 + (w - 28) * i / 60; s += `<line x1="${x}" y1="${60}" x2="${x}" y2="${i % 10 === 0 ? 40 : i % 5 === 0 ? 48 : 54}" stroke="#2b2a26" stroke-width="${i % 10 === 0 ? 1.4 : .8}"/>`; if (i % 10 === 0) s += `<text x="${x}" y="33" text-anchor="middle" font-size="12" font-family="'Courier Prime',monospace" fill="#2b2a26">${Math.round(freqKc(i / 60) / 10) * 10}</text>`; }
    s += `<g id="needle"><line x1="0" y1="2" x2="0" y2="72" stroke="#a8651f" stroke-width="2.2"/><circle cx="0" cy="8" r="5" fill="#e8b923" stroke="#2b2a26" stroke-width="1.4"/></g></svg>`;
    dial.innerHTML = s; dial._needle = dial.querySelector('#needle');
  }
  function update(dt, t) {
    if (!host || host._dead) return; const r = radio(); if (!r) return;
    const f = r.freq ?? 0.3; dial._needle?.setAttribute('transform', `translate(${14 + (700 - 28) * f} 0)`); if (readEl) readEl.textContent = (r.on ? Math.round(freqKc(f)) + ' kc' : 'OFF');
    swEl?.classList.toggle('on', !!r.on);
    const d = Math.abs(f - (r.stationFreq ?? 0.62)); const near = clamp(1 - d / 0.15); readEl && (readEl.style.background = `rgba(232,185,35,${(near * near * 0.5).toFixed(2)})`);
    if (!an) { an = mod('audio')?.getAnalyser?.() || null; if (an) buf = new Uint8Array(an.frequencyBinCount); }
    if (!an || !buf) return;
    if (spec.width !== spec.clientWidth && spec.clientWidth) sizeCanvases();
    an.getByteFrequencyData(buf); const n = buf.length, sr = an.context?.sampleRate || 44100, nyq = sr / 2;
    // spectrum
    const c = spec.getContext('2d'), W = spec.width, H = spec.height; c.fillStyle = '#e6dcc0'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(138,116,71,.5)'; c.lineWidth = 1; c.fillStyle = '#4a463c'; c.font = '10px "Courier Prime",monospace'; const maxHz = Math.min(8000, nyq);
    for (let hz = 0; hz <= maxHz; hz += 1000) { const x = (hz / maxHz) * W; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); c.fillText(hz / 1000 + 'k', x + 2, H - 3); }
    c.strokeStyle = '#2b2a26'; c.lineWidth = 1.4; c.beginPath(); const bins = Math.min(n, Math.floor(n * maxHz / nyq)); for (let i = 0; i < bins; i++) { const x = (i / bins) * W, y = H - (buf[i] / 255) * (H - 6) - 2; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
    // spectrogram: time along x (newest at right), frequency up the y axis (high at top), as a sonogram reads
    if (t - lastCol > 0.025) {
      lastCol = t; const g = sg.getContext('2d'), SW = sg.width, SH = sg.height, CW = 2; const sBins = Math.min(n, Math.floor(n * Math.min(12000, nyq) / nyq));
      g.drawImage(sg, CW, 0, SW - CW, SH, 0, 0, SW - CW, SH);
      const col = g.createImageData(CW, SH);
      for (let y = 0; y < SH; y++) { const bi = Math.min(n - 1, Math.floor(((SH - 1 - y) / SH) * sBins)); const v = buf[bi] / 255, q = Math.pow(v, 1.15), hi = v > 0.82 ? (v - 0.82) / 0.18 : 0; const rr = 230 - q * 190, gg = 220 - q * 178, bb = 190 - q * 150; for (let xx = 0; xx < CW; xx++) { const o = (y * CW + xx) * 4; col.data[o] = rr + hi * (232 - rr); col.data[o + 1] = gg + hi * (185 - gg); col.data[o + 2] = bb + hi * (35 - bb); col.data[o + 3] = 255; } }
      g.putImageData(col, SW - CW, 0);
    }
  }
  function onKey(e) {
    if (host?._dead) return false; const r = radio(); const f = r?.freq ?? 0.3;
    if (e.code === 'ArrowLeft') { tune(clamp(f - (e.shiftKey ? 0.0006 : 0.004))); return true; } if (e.code === 'ArrowRight') { tune(clamp(f + (e.shiftKey ? 0.0006 : 0.004))); return true; }
    if (e.code === 'Space') { power(!r?.on); return true; } return false;
  }
  function unmount() { host?._cleanup?.(); an = null; }
  return { mount, update, onKey, unmount };
}
