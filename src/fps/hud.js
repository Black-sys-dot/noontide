/** Field-book styled HUD + overlays (DOM). Fonts: public/fonts (Cormorant Garamond, Courier Prime). */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const CSS = `
@font-face{font-family:'CormorantFPS';src:url('/fonts/cormorant-garamond/CormorantGaramond-Variable.ttf') format('truetype');font-weight:300 700}
@font-face{font-family:'CormorantFPS';font-style:italic;src:url('/fonts/cormorant-garamond/CormorantGaramond-Italic-Variable.ttf') format('truetype');font-weight:300 700}
@font-face{font-family:'CourierFPS';src:url('/fonts/courier-prime/CourierPrime-Regular.ttf') format('truetype')}
#fpsHud{position:fixed;inset:0;pointer-events:none;z-index:12;font-family:'CormorantFPS',Georgia,serif;color:#2a2116;user-select:none}
#fpsHud .tag{position:absolute;background:linear-gradient(#e9dcbb,#d9c796);border:1px solid #6b5630;box-shadow:0 2px 8px rgba(0,0,0,.45),inset 0 0 18px rgba(120,90,40,.28);border-radius:3px;padding:6px 12px}
#fpsHud .lab{font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:#6a5328;font-weight:600}
#fpsAmmo{right:26px;bottom:24px;display:flex;align-items:center;gap:12px}
#fpsAmmo svg{width:74px;height:74px;transition:transform .16s cubic-bezier(.3,1.5,.5,1)}
#fpsAmmo .n{font-family:'CourierFPS',monospace;font-size:26px;font-weight:700;line-height:1}
#fpsVig,#fpsLowVig,#fpsHealVig{position:absolute;inset:0;opacity:0;pointer-events:none}
#fpsVig{background:radial-gradient(ellipse 78% 74% at center,rgba(0,0,0,0) 58%,rgba(90,6,3,.34) 84%,rgba(70,4,2,.62) 100%)}
#fpsLowVig{background:radial-gradient(ellipse 74% 68% at center,rgba(0,0,0,0) 50%,rgba(14,7,4,.36) 82%,rgba(6,3,2,.72) 100%)}
#fpsHealVig{background:radial-gradient(ellipse 78% 72% at center,rgba(0,0,0,0) 62%,rgba(235,162,28,.2) 82%,rgba(248,188,46,.5) 100%)}
#fpsMotes{position:absolute;inset:0;overflow:hidden;pointer-events:none}
#fpsMotes i{position:absolute;left:0;bottom:0;width:8px;height:8px;border-radius:50%;opacity:0;background:radial-gradient(circle,#fffbe2 0%,#f7be42 54%,rgba(240,165,30,0) 100%);box-shadow:0 0 10px rgba(255,205,75,.92)}
#fpsDir{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}
/* a wide arc out by the screen edge: a short wedge near the crosshair read as a red ribbon floating in the world */
#fpsDir i{position:absolute;left:-170px;top:-440px;width:340px;height:60px;border-top:12px solid rgba(205,28,14,.72);border-radius:50%;filter:drop-shadow(0 0 10px rgba(205,28,14,.9))}
#fpsVital{position:absolute;left:26px;bottom:24px;display:flex;align-items:center;gap:12px}
#fpsHud #fpsHp{position:relative;left:auto;bottom:auto;width:210px}
#fpsHp .bar{height:9px;margin-top:4px;background:#3b2f1a;border:1px solid #2a2116;overflow:hidden;position:relative;transform-origin:center}
#fpsHp .bar i{display:block;height:100%;width:100%;background:linear-gradient(#b3361f,#7c1d10)}
#fpsTonic{position:relative;width:56px;height:56px;border-radius:50%;flex:0 0 56px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 34% 30%,#efe3c4,#d4bf8b 72%,#b8a067);border:1.5px solid #6b5630;box-shadow:0 2px 8px rgba(0,0,0,.45),inset 0 0 12px rgba(120,90,40,.32),inset 0 0 0 2px rgba(255,244,214,.32)}
#fpsTonic.ready{border-color:#c99020;box-shadow:0 2px 10px rgba(0,0,0,.45),0 0 14px 3px rgba(242,182,48,.68),inset 0 0 14px rgba(245,192,68,.45),inset 0 0 0 2px rgba(255,246,214,.48)}
#fpsTonic.muted{border-color:#6b5630;box-shadow:0 2px 8px rgba(0,0,0,.45),inset 0 0 12px rgba(120,90,40,.28)}
#fpsTonic.muted svg{opacity:.72;filter:saturate(.68)}
#fpsTonic.cooling svg{opacity:.42;filter:saturate(.38)}
#fpsTonic svg{width:32px;height:32px;display:block;position:relative;z-index:1}
#fpsTonic .sweep{position:absolute;inset:1px;border-radius:50%;z-index:2;pointer-events:none;display:none}
#fpsTonic .cd{position:absolute;inset:0;display:none;align-items:center;justify-content:center;font-family:'CourierFPS',monospace;font-size:13px;font-weight:700;color:#fff2cf;text-shadow:0 1px 3px #000,0 0 6px rgba(0,0,0,.9);z-index:3}
#fpsTonic .num{position:absolute;left:-4px;top:-5px;z-index:4;min-width:14px;font-family:'CourierFPS',monospace;font-size:12px;font-weight:700;line-height:16px;text-align:center;color:#fff2cf;background:#6e1c10;border:1px solid #2a2116;border-radius:9px;display:none}
#fpsTonic.empty svg{opacity:.25;filter:grayscale(1)}
#fpsTonic .key{position:absolute;bottom:-4px;right:-2px;z-index:4;font-family:'CourierFPS',monospace;font-size:11px;font-weight:700;line-height:14px;padding:0 4px;color:#2a2116;background:linear-gradient(#f0e4c6,#d5c08c);border:1px solid #6b5630;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.45)}
#fpsTonic .pulse{position:absolute;inset:-3px;border-radius:50%;border:2px solid #ffd96a;box-shadow:0 0 12px rgba(245,186,52,.85);opacity:0;pointer-events:none;z-index:0}
#fpsSun{left:50%;top:16px;transform:translateX(-50%);text-align:center;min-width:230px}
#fpsSun .head{display:flex;align-items:center;justify-content:center;gap:6px}
#fpsSun .sun{width:16px;height:16px;display:block;transform-origin:center}
#fpsSun .bar{height:8px;margin:4px 0 2px;background:#3b2f1a;border:1px solid #2a2116}
#fpsSun .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#d9a21c,#ffe27a)}
#fpsSun .clock{font-family:'CourierFPS',monospace;font-size:15px}
#fpsCross{position:absolute;left:50%;top:50%;width:0;height:0}
#fpsCross .dot{position:absolute;left:0;top:0;width:4px;height:4px;margin:-2px;border-radius:50%;background:#fffaf0;box-shadow:0 0 0 1px rgba(0,0,0,.72)}
#fpsCross .ring{position:absolute;left:0;top:0;width:18px;height:18px;margin:-9px;box-sizing:border-box;border-radius:50%;border:1px solid rgba(255,248,230,.76);box-shadow:0 0 0 1px rgba(0,0,0,.38),inset 0 0 0 1px rgba(0,0,0,.22)}
#fpsHit{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;opacity:0}
#fpsHit i{position:absolute;left:50%;top:50%;width:3px;height:11px;background:#fff;box-shadow:0 0 3px #000;transform-origin:center}
#fpsHit.head i{background:#ff5a2a;height:15px;width:4px}
#fpsHit.kill i{height:22px;width:5px}
#fpsHit.kill.head i{background:#ffc93a}
#fpsToast{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-style:italic;font-size:30px;line-height:1.25;color:#fff3d6;text-shadow:0 1px 4px #000;opacity:0;transition:opacity .5s;width:max-content;max-width:min(900px,78vw);box-sizing:border-box;text-align:center;padding:6px 22px 8px;background:rgba(24,16,7,.76);border:1px solid rgba(214,190,134,.5);border-radius:3px;box-shadow:0 3px 16px rgba(0,0,0,.4)}
.fpsOv{position:fixed;inset:0;z-index:20;display:none;align-items:center;justify-content:center;flex-direction:column;background:rgba(14,10,4,.62);font-family:'CormorantFPS',Georgia,serif;color:#f1e4c3;text-align:center;pointer-events:auto}
.fpsOv h1{font-size:56px;font-weight:500;letter-spacing:.14em;margin:0 0 8px;text-transform:uppercase}
.fpsOv p{font-size:22px;margin:6px 0;font-style:italic;max-width:640px}
.fpsOv button{pointer-events:auto;font:600 20px 'CormorantFPS',serif;letter-spacing:.16em;text-transform:uppercase;margin:8px;padding:10px 34px;color:#2a2116;background:linear-gradient(#ecdfbe,#d6c391);border:1px solid #6b5630;cursor:pointer}
.fpsOv button:hover{background:#f3e8c8}
.fpsOv label{display:flex;gap:14px;align-items:center;font-size:20px;margin:6px;justify-content:space-between;width:340px}
.fpsOv .keys{font-family:'CourierFPS',monospace;font-size:14px;opacity:.8;margin-top:16px;line-height:1.7}
#fpsDead{background:rgba(22,5,3,.78)} #fpsEnd{background:rgba(10,8,6,0.72)}
.fpsOv .card{position:relative;padding:34px 64px 30px;max-width:640px;color:#2a2116;background:linear-gradient(#ecdfbe,#d9c796);border:1px solid #6b5630;border-radius:3px;box-shadow:0 14px 50px rgba(0,0,0,.65),inset 0 0 46px rgba(120,90,40,.34),inset 0 0 0 7px rgba(236,223,190,.5),inset 0 0 0 8px rgba(107,86,48,.55)}
.fpsOv .card h1{color:#3a2a10;font-size:46px;margin:0 0 4px}.fpsOv .card .lab{margin-bottom:14px}
.fpsOv .card p{font-size:26px;margin:8px 0;color:#2a2116}.fpsOv .card button{display:inline-block}
#fpsPause .card{padding:18px 44px 16px;width:540px;max-height:96vh;overflow:auto;box-sizing:border-box}#fpsPause .card button{display:block;width:100%;margin:5px 0;padding:min(8px,.7vh) 10px;font-size:clamp(20px,2.4vh,25px)}#fpsPause h1{font-size:clamp(36px,4.4vh,46px)}#fpsPause hr{margin:6px 20px}#fpsPause .card .lab{margin-bottom:6px;font-size:clamp(13px,1.6vh,16px)}
.fpsOv .card hr{border:0;border-top:1px solid #6b5630;opacity:.5;margin:14px 40px}
`;
const VIAL_SVG = `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="fpsAmber" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f7ca54"/><stop offset="48%" stop-color="#e18c1e"/><stop offset="100%" stop-color="#a84e09"/></linearGradient></defs><rect x="13" y="3" width="6" height="4" rx="1" fill="#8b5a2b" stroke="#4a3518" stroke-width="1.2"/><path d="M11.5 7.5 H20.5 M13 7.5 V11.5 L8.5 17.5 C7.5 18.8 7.5 21 8 23.2 C8.5 25.5 10.5 27 13 27 H19 C21.5 27 23.5 25.5 24 23.2 C24.5 21 24.5 18.8 23.5 17.5 L19 11.5 V7.5" fill="rgba(255,250,236,0.56)" stroke="#4a3518" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/><path d="M9.4 18.2 H22.6 C23.3 19.6 23.3 21.4 22.9 23 C22.4 24.9 20.8 26.1 18.8 26.1 H13.2 C11.2 26.1 9.6 24.9 9.1 23 C8.7 21.4 8.7 19.6 9.4 18.2 Z" fill="url(#fpsAmber)"/><ellipse cx="16" cy="18.2" rx="6.4" ry="1.1" fill="#fde392" opacity="0.78"/><path d="M10.6 19.2 C10.3 21 10.5 23.2 11.6 24.5" fill="none" stroke="#fff6d6" stroke-width="1.2" stroke-linecap="round" opacity="0.72"/></svg>`;
const SUN_SVG = `<svg class="sun" viewBox="0 0 20 20" aria-hidden="true"><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="10" y1="1.5" x2="10" y2="3.8"/><line x1="10" y1="16.2" x2="10" y2="18.5"/><line x1="1.5" y1="10" x2="3.8" y2="10"/><line x1="16.2" y1="10" x2="18.5" y2="10"/><line x1="4" y1="4" x2="5.6" y2="5.6"/><line x1="14.4" y1="14.4" x2="16" y2="16"/><line x1="16" y1="4" x2="14.4" y2="5.6"/><line x1="5.6" y1="14.4" x2="4" y2="16"/></g><circle cx="10" cy="10" r="3.9" fill="currentColor"/><circle class="core" cx="10" cy="10" r="2.1" fill="#fff5bf"/></svg>`;
export function createHud({ cfg, form, onResume, onRetry, onBook, onQuit, onStay }) {
  const maxHp = cfg?.hp || 100;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const hud = document.createElement('div'); hud.id = 'fpsHud';
  hud.innerHTML = `<div id="fpsVig"></div><div id="fpsLowVig"></div><div id="fpsHealVig"></div><div id="fpsMotes">${'<i></i>'.repeat(26)}</div><div id="fpsDir"><i></i></div><div id="fpsCross"><div class="ring"></div><div class="dot"></div></div><div id="fpsHit"><i style="transform:translate(-50%,-50%) rotate(45deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(135deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(225deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(315deg) translateY(-14px)"></i></div>
<div id="fpsToast"></div>
<div class="tag" id="fpsSun"><div class="head">${SUN_SVG}<div class="lab">Sunweight</div></div><div class="bar"><i></i></div><div class="clock">--:--</div></div>
<div id="fpsVital"><div class="tag" id="fpsHp"><div class="lab">Vigour</div><div class="bar"><i></i></div></div><div id="fpsTonic" class="muted"><div class="pulse"></div>${VIAL_SVG}<div class="sweep"></div><div class="cd"></div><span class="num"></span><span class="key">Q</span></div></div>
<div class="tag" id="fpsAmmo"></div>`;
  document.body.appendChild(hud);
  let cyl = null, rds = [];
  const $ = (s) => hud.querySelector(s), hit = $('#fpsHit'), vig = $('#fpsVig'), lowVig = $('#fpsLowVig'), healVig = $('#fpsHealVig'), dirEl = $('#fpsDir'), toast = $('#fpsToast');
  const hpBox = $('#fpsHp'), hpBar = $('#fpsHp .bar'), hpFill = $('#fpsHp .bar i');
  const tonicEl = $('#fpsTonic'), tonicSweep = $('#fpsTonic .sweep'), tonicCd = $('#fpsTonic .cd'), tonicPulse = $('#fpsTonic .pulse');
  const cross = $('#fpsCross'), crossRing = $('#fpsCross .ring');
  const sunBox = $('#fpsSun'), sunBar = $('#fpsSun .bar i'), sunClock = $('#fpsSun .clock'), sunIcon = $('#fpsSun .sun'), sunCore = $('#fpsSun .sun .core');
  const motes = [...hud.querySelectorAll('#fpsMotes i')].map((el) => ({ el, x: 0, y: 0, vx: 0, vy: 0, t: 0, max: 0, sc: 1, freq: 4, ph: 0 }));
  const mkOv = (id, html) => { const d = document.createElement('div'); d.className = 'fpsOv'; d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
  const pause = mkOv('fpsPause', `<div class="card"><div class="lab">Field book &middot; Bookmark</div><h1>Paused</h1><hr><button id="fpsResume">Resume</button><button id="fpsBook">Field book</button><div id="fpsForm"></div><button id="fpsRestart">Last checkpoint</button><button id="fpsQuit">Quit to title</button></div>`);
  const dead = mkOv('fpsDead', `<div class="card"><div class="lab">Field book &middot; Last entry</div><h1>The sun takes you</h1><hr><p>You did not find the shade in time.</p><button id="fpsRetry">Return to the last checkpoint</button></div>`);
  const end = mkOv('fpsEnd', '');
  pause.querySelector('#fpsResume').onclick = () => onResume(); pause.querySelector('#fpsRestart').onclick = () => onRetry(); dead.querySelector('#fpsRetry').onclick = () => onRetry();
  pause.querySelector('#fpsBook').onclick = () => onBook(); pause.querySelector('#fpsQuit').onclick = () => onQuit();
  if (form) pause.querySelector('#fpsForm').appendChild(form.el);
  const ovs = { pause, dead, end };
  let hitT = 0, dirT = 0, vigA = 0, toastT = 0, lastAmmo = -1;
  let targetHp = maxHp, dispHp = maxHp, healVigT = 0, healFlash = 0, beatT = 0, crossBloom = 0;
  let prevTonic = 0, tonicPulseT = 0, sunW = 0, nwActive = false, sunPulseT = 0;
  const HEAL_DUR = 0.65, PULSE_DUR = 0.55;
  return {
    el: hud, overlay(name) { if (name === 'pause') form?.sync(); toast.style.visibility = name ? 'hidden' : ''; for (const k in ovs) ovs[k].style.display = k === name ? 'flex' : 'none'; },
    setWeapon(kind, mag, label) { lastAmmo = -1; const A = $('#fpsAmmo');
      if (kind === 'cylinder') { const R = 22, circ = [...Array(mag)].map((_, i) => { const a = i / mag * Math.PI * 2 - Math.PI / 2; return [37 + Math.cos(a) * R, 37 + Math.sin(a) * R]; });
        A.innerHTML = `<svg viewBox="0 0 74 74"><circle cx="37" cy="37" r="33" fill="#cdb988" stroke="#4a3a1c" stroke-width="2"/><circle cx="37" cy="37" r="5" fill="#4a3a1c"/><g id="fpsCyl">${circ.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8.5" fill="#2b2113" stroke="#4a3a1c"/><circle class="rd" cx="${x}" cy="${y}" r="5.6" fill="#c8922c"/>`).join('')}</g><path d="M37 0 L31 -2 L43 -2Z" fill="#7c1d10"/></svg><div><div class="lab">${label}</div><div class="n"><span id="fpsN">${mag}</span><span style="opacity:.5"> / ${mag}</span></div></div>`; }
      else { A.innerHTML = `<div><div class="lab">${label}</div><div style="display:flex;gap:5px;margin:7px 0 4px">${[...Array(mag)].map(() => '<i class="rd" style="width:11px;height:26px;border-radius:3px;background:linear-gradient(#ffd0ee,#ff4fb0);border:1px solid #5b1c43;box-shadow:0 0 7px #ff4fb0aa"></i>').join('')}</div><div class="n"><span id="fpsN">${mag}</span><span style="opacity:.5"> / ${mag} cell</span></div></div>`; }
      cyl = A.querySelector('#fpsCyl'); rds = [...A.querySelectorAll('.rd')]; },
    setAmmo(n, deg) { if (n !== lastAmmo) { lastAmmo = n; rds.forEach((r, i) => { r.style.opacity = i < n ? 1 : 0.12; }); $('#fpsN').textContent = n; } if (cyl) { cyl.style.transformOrigin = '37px 37px'; cyl.style.transform = `rotate(${deg}deg)`; } },
    setCylSlot(i, on) { rds[i].style.opacity = on ? 1 : 0; },
    setLoaded(mask) { rds.forEach((r, i) => { r.style.opacity = mask[i] ? 1 : 0; }); $('#fpsN').textContent = mask.filter(Boolean).length; lastAmmo = -1; },
    setHp(hp) { targetHp = clamp(hp, 0, maxHp); },
    snapHp(hp) { targetHp = dispHp = clamp(hp, 0, maxHp); hpFill.style.width = ((dispHp / maxHp) * 100).toFixed(2) + '%'; },
    setTonic(rem, maxCd = 5, hp = targetHp, charges = null) {
      const num = tonicEl.querySelector('.num'); num.style.display = charges == null ? 'none' : 'block'; if (charges != null) num.textContent = charges;
      const r = Math.max(0, rem || 0), cd = Math.max(0.01, maxCd || 5);
      if (prevTonic > 0 && r <= 0) tonicPulseT = PULSE_DUR;
      prevTonic = r;
      if (r > 0) {
        tonicEl.className = 'cooling';
        const deg = ((1 - Math.min(1, r / cd)) * 360).toFixed(1);
        tonicSweep.style.display = 'block';
        tonicSweep.style.background = `conic-gradient(transparent 0deg ${deg}deg,rgba(24,17,8,0.74) ${deg}deg 360deg)`;
        tonicCd.style.display = 'flex';
        tonicCd.textContent = r.toFixed(1) + 's';
      } else {
        tonicSweep.style.display = 'none';
        tonicCd.style.display = 'none';
        tonicEl.className = charges === 0 ? 'empty' : hp >= maxHp - 0.5 ? 'muted' : 'ready';
      }
    },
    heal() {
      healVigT = HEAL_DUR; healFlash = 1;
      const w = typeof window !== 'undefined' ? window.innerWidth : 1920;
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        m.x = (0.05 + 0.90 * Math.random()) * w;
        m.y = 6 + Math.random() * 44;
        m.vy = 200 + Math.random() * 240;
        m.t = 0; m.max = 0.65 + Math.random() * 0.45;
        m.sc = 0.7 + Math.random() * 0.9;
        m.freq = 3.2 + Math.random() * 3.0;
        m.ph = Math.random() * 6.283;
        m.vx = 10 + Math.random() * 16;
      }
    },
    fire() { crossBloom = 1; },
    setEnd(html) { end.innerHTML = html; end.style.background = 'linear-gradient(90deg, rgba(10,8,6,.04) 0 54%, rgba(10,8,6,.34) 66%)'; const b = end.querySelector('#fpsStay'); if (b) b.onclick = () => onStay(); const t = end.querySelector('#fpsQuit2'); if (t) t.onclick = () => onQuit(); },
    killMarker(head) { hit.className = head ? 'kill head' : 'kill'; hit.style.opacity = 1; hit.style.transform = 'scale(1.7)'; hitT = 0.45; },
    clear() { vigA = dirT = toastT = hitT = healVigT = healFlash = 0; toast.style.opacity = 0; hit.style.opacity = 0; prevTonic = 0; },
    setSun(W, clock, nw = false) {
      sunW = clamp(W, 0, 1); nwActive = !!nw;
      sunBar.style.width = Math.round(sunW * 100) + '%';
      sunClock.textContent = clock;
    },
    showAim(ads) { cross.style.display = ads ? 'none' : 'block'; },
    hitMarker(head) { hit.className = head ? 'head' : ''; hit.style.opacity = 1; hit.style.transform = `scale(${head ? 1.5 : 1})`; hitT = head ? 0.35 : 0.2; },
    hurt(a, ang) { vigA = Math.max(vigA, a); if (ang != null) { dirT = 0.8; dirEl.style.transform = `rotate(${ang}rad)`; } },
    toast(t, s = 3) { toast.textContent = t; toast.style.opacity = 1; toastT = s; },
    tick(dt) {
      if (dt > 0) {
        if (hitT > 0) { hitT -= dt; if (hitT <= 0) hit.style.opacity = 0; }
        vigA = Math.max(0, vigA - dt * 1.1);
        dirT = Math.max(0, dirT - dt);
        if (toastT > 0 && (toastT -= dt) <= 0) toast.style.opacity = 0;
        const rate = targetHp > dispHp ? 8.5 : 11;
        dispHp += (targetHp - dispHp) * (1 - Math.exp(-rate * dt));
        if (Math.abs(targetHp - dispHp) < 0.05) dispHp = targetHp;
        healVigT = Math.max(0, healVigT - dt);
        healFlash = Math.max(0, healFlash - dt * 2.2);
        crossBloom *= Math.exp(-12 * dt); if (crossBloom < 0.005) crossBloom = 0;
        if (tonicPulseT > 0) tonicPulseT = Math.max(0, tonicPulseT - dt);
        if (targetHp < maxHp * 0.3) beatT += dt * 1.15; else beatT = 0;
        sunPulseT = nwActive ? sunPulseT + dt * 3.4 : 0;
      }
      vig.style.opacity = Math.min(1, vigA * 0.85).toFixed(3);
      dirEl.style.opacity = Math.min(1, dirT / 0.5).toFixed(3);
      hpFill.style.width = ((dispHp / maxHp) * 100).toFixed(2) + '%';
      // heal vignette + bar highlight + rising golden motes
      const hv = healVigT > 0 ? Math.sin(Math.min(1, (HEAL_DUR - healVigT) / 0.08) * Math.PI * 0.5) * Math.pow(healVigT / HEAL_DUR, 0.75) : 0;
      healVig.style.opacity = Math.min(1, hv * 1.05).toFixed(3);
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        if (m.max <= 0) continue;
        if (dt > 0) m.t += dt;
        if (m.t >= m.max) { m.max = 0; m.el.style.opacity = '0'; continue; }
        const u = m.t / m.max, y = m.y + m.vy * m.t, x = m.x + Math.sin(m.t * m.freq + m.ph) * m.vx;
        const op = Math.min(1, u * 5) * Math.pow(1 - u, 1.3) * 0.9;
        m.el.style.opacity = op.toFixed(3);
        m.el.style.transform = `translate3d(${x.toFixed(1)}px,${(-y).toFixed(1)}px,0) scale(${(m.sc * (1 - 0.25 * u)).toFixed(2)})`;
      }
      // low vigour (<30%): subtle heartbeat pulse on bar + faint pulsing edge darkening
      let pulse = 0, lowFrac = 0;
      if (targetHp < maxHp * 0.3) {
        lowFrac = clamp((maxHp * 0.3 - targetHp) / (maxHp * 0.16), 0.45, 1);
        const ph = beatT % 1;
        pulse = Math.min(1, Math.exp(-Math.pow((ph - 0.12) / 0.055, 2)) + 0.65 * Math.exp(-Math.pow((ph - 0.28) / 0.065, 2)));
      }
      lowVig.style.opacity = (lowFrac * (0.55 + 0.40 * pulse)).toFixed(3);
      hpBar.style.transform = lowFrac > 0 ? `scaleY(${(1 + 0.16 * pulse * lowFrac).toFixed(3)})` : '';
      hpBox.style.boxShadow = lowFrac > 0 ? `0 2px 8px rgba(0,0,0,.45),0 0 ${(6 + 8 * pulse * lowFrac).toFixed(1)}px rgba(135,24,14,${(0.35 * lowFrac * (0.5 + 0.5 * pulse)).toFixed(2)}),inset 0 0 18px rgba(120,90,40,.28)` : '';
      if (healFlash > 0.01) {
        hpFill.style.background = `linear-gradient(#f5ca5a,#d4851d)`;
        hpFill.style.boxShadow = `0 0 ${(10 * healFlash).toFixed(1)}px rgba(255,220,115,${(0.9 * healFlash).toFixed(2)})`;
        hpFill.style.filter = `brightness(${(1 + 0.42 * healFlash).toFixed(2)})`;
      } else {
        hpFill.style.background = '';
        hpFill.style.boxShadow = '';
        hpFill.style.filter = lowFrac > 0 ? `brightness(${(1 + 0.35 * pulse * lowFrac).toFixed(2)})` : '';
      }
      // crosshair ring bloom
      crossRing.style.transform = `scale(${(1 + crossBloom * 0.62).toFixed(3)})`;
      crossRing.style.opacity = (0.76 + crossBloom * 0.24).toFixed(3);
      // tonic cooldown-ready golden ring pulse
      if (tonicPulseT > 0) {
        const pu = 1 - tonicPulseT / PULSE_DUR;
        tonicPulse.style.opacity = (Math.sin(Math.min(1, pu * 4) * Math.PI * 0.5) * (1 - pu)).toFixed(3);
        tonicPulse.style.transform = `scale(${(1 + pu * 0.45).toFixed(3)})`;
      } else {
        tonicPulse.style.opacity = '0';
      }
      // sunweight glyph brightness toward noon + gentle pulse while Noonwife is active
      const np = nwActive ? 0.5 + 0.5 * Math.sin(sunPulseT) : 0;
      const r = Math.round(125 + sunW * 112), g = Math.round(97 + sunW * 74), b = Math.round(45 - sunW * 18);
      sunIcon.style.color = `rgb(${r},${g},${b})`;
      sunIcon.style.opacity = (0.62 + 0.38 * sunW).toFixed(2);
      sunIcon.style.transform = `scale(${(1 + 0.08 * sunW + 0.14 * np).toFixed(3)})`;
      const glowA = Math.min(1, sunW * 0.72 + np * 0.45), glowR = sunW * 5 + np * 6;
      sunIcon.style.filter = glowR > 0.3 ? `drop-shadow(0 0 ${glowR.toFixed(1)}px rgba(255,192,48,${glowA.toFixed(2)}))` : '';
      sunCore.style.opacity = (0.15 + 0.85 * sunW).toFixed(2);
      sunBox.style.boxShadow = nwActive ? `0 2px 8px rgba(0,0,0,.45),0 0 ${(8 + 10 * np).toFixed(1)}px rgba(242,175,42,${(0.28 + 0.32 * np).toFixed(2)}),inset 0 0 18px rgba(120,90,40,.28)` : '';
    },
  };
}
