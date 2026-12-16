/** Field-book styled HUD + overlays (DOM). Fonts: public/fonts (Cormorant Garamond, Courier Prime). */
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
#fpsVig{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse 78% 74% at center,rgba(0,0,0,0) 58%,rgba(90,6,3,.34) 84%,rgba(70,4,2,.62) 100%)}
#fpsDir{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}
#fpsDir i{position:absolute;left:-90px;top:-250px;width:180px;height:44px;background:radial-gradient(ellipse 50% 50% at 50% 100%,rgba(205,28,14,.85),rgba(205,28,14,0) 100%);clip-path:polygon(0 100%,10% 20%,50% 0,90% 20%,100% 100%)}
#fpsHp{left:26px;bottom:24px;width:210px}
#fpsHp .bar{height:9px;margin-top:4px;background:#3b2f1a;border:1px solid #2a2116}
#fpsHp .bar i{display:block;height:100%;width:100%;background:linear-gradient(#b3361f,#7c1d10)}
#fpsSun{left:50%;top:16px;transform:translateX(-50%);text-align:center;min-width:230px}
#fpsSun .bar{height:8px;margin:4px 0 2px;background:#3b2f1a;border:1px solid #2a2116}
#fpsSun .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#d9a21c,#ffe27a)}
#fpsSun .clock{font-family:'CourierFPS',monospace;font-size:15px}
#fpsDot{position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.7)}
#fpsHit{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;opacity:0}
#fpsHit i{position:absolute;left:50%;top:50%;width:3px;height:11px;background:#fff;box-shadow:0 0 3px #000;transform-origin:center}
#fpsHit.head i{background:#ff5a2a;height:15px;width:4px}
#fpsToast{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-style:italic;font-size:30px;color:#fff3d6;text-shadow:0 2px 12px #000;opacity:0;transition:opacity .5s;white-space:nowrap}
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
.fpsOv .card p{font-size:26px;margin:8px 0;color:#2a2116}.fpsOv .card hr{border:0;border-top:1px solid #6b5630;opacity:.5;margin:14px 40px}
`;
export function createHud({ cfg, onResume, onRestart, onSens, onVol, sens = 1, vol = 0.8 }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const hud = document.createElement('div'); hud.id = 'fpsHud';
    hud.innerHTML = `<div id="fpsVig"></div><div id="fpsDir"><i></i></div><div id="fpsDot"></div><div id="fpsHit"><i style="transform:translate(-50%,-50%) rotate(45deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(135deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(225deg) translateY(-14px)"></i><i style="transform:translate(-50%,-50%) rotate(315deg) translateY(-14px)"></i></div>
<div id="fpsToast"></div>
<div class="tag" id="fpsSun"><div class="lab">Sunweight</div><div class="bar"><i></i></div><div class="clock">--:--</div></div>
<div class="tag" id="fpsHp"><div class="lab">Vigour</div><div class="bar"><i></i></div></div>
<div class="tag" id="fpsAmmo"></div>`;
  document.body.appendChild(hud);
  let cyl = null, rds = [];
  const $ = (s) => hud.querySelector(s), hit = $('#fpsHit'), vig = $('#fpsVig'), dirEl = $('#fpsDir'), toast = $('#fpsToast');
  const mkOv = (id, html) => { const d = document.createElement('div'); d.className = 'fpsOv'; d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
  const play = mkOv('fpsPlay', `<h1>Noontide</h1><p>Survive the day. The statues move when you do not look.</p><p>Click to play</p><div class="keys">WASD move &nbsp; Shift sprint &nbsp; C crouch &nbsp; Space jump<br>Left click fire &nbsp; Right click aim &nbsp; R reload &nbsp; Esc pause<br>Find shade to recover. Stone shatters at four hits, or two to the eye.</div>`);
  const pause = mkOv('fpsPause', `<h1>Paused</h1><button id="fpsResume">Resume</button><label>Sensitivity <input id="fpsSens" type="range" min="0.3" max="2.5" step="0.05" value="${sens}"></label><label>Volume <input id="fpsVol" type="range" min="0" max="1" step="0.05" value="${vol}"></label><button id="fpsRestart">Restart</button>`);
  const dead = mkOv('fpsDead', `<div class="card"><div class="lab">Field book &middot; Last entry</div><h1>The sun takes you</h1><hr><p>You did not find the shade in time.</p><button id="fpsRetry">Retry</button></div>`);
  const end = mkOv('fpsEnd', `<div class="card"><div class="lab">Field book &middot; Entry the first</div><h1>Dusk</h1><hr><p>You survived the noon.</p><p>The first word is <b style="letter-spacing:.2em">SHADOW</b>.</p><hr><button id="fpsAgain">Play again</button></div>`);
  pause.querySelector('#fpsResume').onclick = () => onResume(); pause.querySelector('#fpsRestart').onclick = () => onRestart(); dead.querySelector('#fpsRetry').onclick = () => onRestart(); end.querySelector('#fpsAgain').onclick = () => onRestart();
  play.addEventListener('click', () => onResume());
  pause.querySelector('#fpsSens').oninput = (e) => onSens(+e.target.value); pause.querySelector('#fpsVol').oninput = (e) => onVol(+e.target.value);
  const ovs = { play, pause, dead, end };
  let hitT = 0, dirT = 0, dirA = 0, vigA = 0, toastT = 0, cylA = 0, lastAmmo = -1;
  return {
    el: hud, overlay(name) { for (const k in ovs) ovs[k].style.display = k === name ? 'flex' : 'none'; },
    setWeapon(kind, mag, label) { lastAmmo = -1; const A = $('#fpsAmmo');
      if (kind === 'cylinder') { const R = 22, circ = [...Array(mag)].map((_, i) => { const a = i / mag * Math.PI * 2 - Math.PI / 2; return [37 + Math.cos(a) * R, 37 + Math.sin(a) * R]; });
        A.innerHTML = `<svg viewBox="0 0 74 74"><circle cx="37" cy="37" r="33" fill="#cdb988" stroke="#4a3a1c" stroke-width="2"/><circle cx="37" cy="37" r="5" fill="#4a3a1c"/><g id="fpsCyl">${circ.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8.5" fill="#2b2113" stroke="#4a3a1c"/><circle class="rd" cx="${x}" cy="${y}" r="5.6" fill="#c8922c"/>`).join('')}</g><path d="M37 0 L31 -2 L43 -2Z" fill="#7c1d10"/></svg><div><div class="lab">${label}</div><div class="n"><span id="fpsN">${mag}</span><span style="opacity:.5"> / ${mag}</span></div></div>`; }
      else { A.innerHTML = `<div><div class="lab">${label}</div><div style="display:flex;gap:5px;margin:7px 0 4px">${[...Array(mag)].map(() => '<i class="rd" style="width:11px;height:26px;border-radius:3px;background:linear-gradient(#ffd0ee,#ff4fb0);border:1px solid #5b1c43;box-shadow:0 0 7px #ff4fb0aa"></i>').join('')}</div><div class="n"><span id="fpsN">${mag}</span><span style="opacity:.5"> / ${mag} cell</span></div></div>`; }
      cyl = A.querySelector('#fpsCyl'); rds = [...A.querySelectorAll('.rd')]; },
    setAmmo(n, deg) { if (n !== lastAmmo) { lastAmmo = n; rds.forEach((r, i) => { r.style.opacity = i < n ? 1 : 0.12; }); $('#fpsN').textContent = n; } if (cyl) { cyl.style.transformOrigin = '37px 37px'; cyl.style.transform = `rotate(${deg}deg)`; } },
    setCylSlot(i, on) { rds[i].style.opacity = on ? 1 : 0; },
    setLoaded(mask) { rds.forEach((r, i) => { r.style.opacity = mask[i] ? 1 : 0; }); $('#fpsN').textContent = mask.filter(Boolean).length; lastAmmo = -1; },
    setHp(hp) { $('#fpsHp .bar i').style.width = Math.max(0, hp) + '%'; },
    setSun(W, clock) { $('#fpsSun .bar i').style.width = Math.round(W * 100) + '%'; $('#fpsSun .clock').textContent = clock; },
    showAim(ads) { $('#fpsDot').style.display = ads ? 'none' : 'block'; },
    hitMarker(head) { hit.className = head ? 'head' : ''; hit.style.opacity = 1; hit.style.transform = `scale(${head ? 1.5 : 1})`; hitT = head ? 0.35 : 0.2; },
    hurt(a, ang) { vigA = Math.max(vigA, a); if (ang != null) { dirA = ang; dirT = 0.8; dirEl.style.transform = `rotate(${ang}rad)`; } },
    toast(t, s = 3) { toast.textContent = t; toast.style.opacity = 1; toastT = s; },
    tick(dt, lowHp) { if (hitT > 0) { hitT -= dt; if (hitT <= 0) hit.style.opacity = 0; } vigA = Math.max(0, vigA - dt * 1.1); vig.style.opacity = Math.min(1, Math.max(vigA * 0.85, lowHp * 0.6)); dirT = Math.max(0, dirT - dt); dirEl.style.opacity = Math.min(1, dirT / 0.5); if (toastT > 0 && (toastT -= dt) <= 0) toast.style.opacity = 0; },
  };
}
