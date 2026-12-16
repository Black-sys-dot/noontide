/**
 * Minimal self-contained DOM overlays owned by the player module (no deps on src/ui):
 *   compass readout, field-camera viewfinder + flash, goggle vignette, dread whiteout, blackout, hurt flash.
 * Disable with `player.hud.enabled = false` if the UI module draws its own versions (all values live in player.fx / player.compass).
 */
const CSS = `
.nt-ov{position:fixed;inset:0;pointer-events:none;z-index:20;opacity:0;transition:none}
#nt-goggle{background:radial-gradient(ellipse 62% 58% at 50% 50%,rgba(20,16,10,0) 52%,rgba(14,12,8,.78) 100%),rgba(36,30,20,.16)}
#nt-white{background:radial-gradient(circle at 50% 50%,rgba(255,252,236,.35),rgba(255,250,228,1) 85%)}
#nt-black{background:#05070c;z-index:90}
#nt-hurt{background:radial-gradient(ellipse at 50% 50%,rgba(120,20,10,0) 45%,rgba(120,20,10,.55) 100%)}
#nt-flash{background:#fff;z-index:60}
#nt-vf{z-index:25}
#nt-vf i{position:absolute;width:34px;height:34px;border:2px solid rgba(233,226,207,.9)}
#nt-vf .a{left:18%;top:16%;border-right:0;border-bottom:0}#nt-vf .b{right:18%;top:16%;border-left:0;border-bottom:0}
#nt-vf .c{left:18%;bottom:16%;border-right:0;border-top:0}#nt-vf .d{right:18%;bottom:16%;border-left:0;border-top:0}
#nt-vf b{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px;border:1px solid rgba(233,226,207,.8);border-radius:50%}
#nt-vf span{position:absolute;left:18%;bottom:11%;font:12px/1.2 ui-monospace,monospace;color:#e9e2cf;letter-spacing:.12em;text-shadow:0 1px 2px #000}
#nt-compass{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:30;pointer-events:none;display:none;
 font:12px/1.35 ui-monospace,Menlo,monospace;color:#2b2a26;background:rgba(233,226,207,.93);border:1px solid #8a7447;border-radius:3px;padding:8px 12px 7px;box-shadow:0 2px 10px rgba(0,0,0,.35);min-width:300px;text-align:center}
#nt-compass .row{display:flex;justify-content:space-between;gap:16px;letter-spacing:.04em}
#nt-compass .dial{position:relative;width:96px;height:96px;margin:4px auto 6px;border-radius:50%;border:2px solid #8a7447;background:radial-gradient(circle,#f3ecd6,#d9cfb0)}
#nt-compass .dial i{position:absolute;left:50%;top:50%;width:2px;transform-origin:50% 100%;background:#2b2a26}
#nt-compass .n{position:absolute;top:2px;left:50%;transform:translateX(-50%);font-weight:700;color:#a8651f}
#nt-compass .ghost{color:#a8651f;font-style:italic;min-height:1.3em}
#nt-compass.blind .dial{filter:blur(6px) brightness(1.8)}
`;
export function createGearHud() {
  if (typeof document === 'undefined') return null;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const mk = (id, cls = 'nt-ov', html = '') => { const d = document.createElement('div'); d.id = id; d.className = cls; d.innerHTML = html; document.body.appendChild(d); return d; };
  const els = {
    goggle: mk('nt-goggle'), white: mk('nt-white'), black: mk('nt-black'), hurt: mk('nt-hurt'), flash: mk('nt-flash'),
    vf: mk('nt-vf', 'nt-ov', '<i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i><b></b><span></span>'),
    compass: mk('nt-compass', '', '<div class="row"><span class="h"></span><span class="t"></span></div><div class="dial"><span class="n">N</span><i class="sun" style="height:40px;margin-top:-40px;background:#e8b923;width:3px"></i><i class="sh" style="height:34px;margin-top:-34px;background:#14414B;width:3px"></i><i class="hd" style="height:44px;margin-top:-44px"></i></div><div class="row"><span class="az"></span><span class="el"></span></div><div class="row"><span class="sb"></span><span class="sl"></span></div><div class="ghost"></div>'),
  };
  const q = (s) => els.compass.querySelector(s);
  const c = { h: q('.h'), t: q('.t'), az: q('.az'), el: q('.el'), sb: q('.sb'), sl: q('.sl'), ghost: q('.ghost'), n: q('.n'), sun: q('.sun'), sh: q('.sh'), hd: q('.hd') };
  const vfText = els.vf.querySelector('span');
  const hud = {
    enabled: true, els,
    update(fx, compass, plates, camOn) {
      if (!hud.enabled) { for (const k of ['goggle', 'white', 'black', 'hurt', 'flash', 'vf']) els[k].style.opacity = 0; els.compass.style.display = 'none'; return; }
      els.goggle.style.opacity = fx.goggles.toFixed(3); els.white.style.opacity = Math.max(0, (fx.dreadWhite - 0.0)).toFixed(3);
      els.black.style.opacity = fx.blackout.toFixed(3); els.hurt.style.opacity = fx.hurt.toFixed(3); els.flash.style.opacity = fx.flash.toFixed(3);
      els.vf.style.opacity = camOn ? 1 : 0; if (camOn) vfText.textContent = `PLATES ${plates}`;
      if (compass.on) {
        const n = els.compass; n.style.display = 'block'; n.classList.toggle('blind', compass.obscured);
        const h = (v) => v.toFixed(0).padStart(3, '0');
        c.h.textContent = `HDG ${h(compass.headingDeg)}° ${compass.cardinal}`; c.t.textContent = `${compass.clock}`;
        c.az.textContent = `SUN AZ ${h(compass.azimuthDeg)}°`; c.el.textContent = `EL ${compass.elevationDeg.toFixed(1)}°`;
        c.sb.textContent = `SHADOW BRG ${h(compass.shadowBearingDeg)}°`; c.sl.textContent = compass.shadowLenRatio > 0 ? `LEN ${Math.min(99, compass.shadowLenRatio).toFixed(2)} x H` : 'NO SHADOW';
        const rel = (b) => `rotate(${(b - compass.headingDeg).toFixed(1)}deg)`;
        c.n.style.transformOrigin = '0 46px'; c.n.style.transform = `translateX(-50%) rotate(${(-compass.headingDeg).toFixed(1)}deg)`; c.sun.style.transform = rel(compass.azimuthDeg); c.sh.style.transform = rel(compass.shadowBearingDeg); c.hd.style.transform = 'rotate(0deg)';
        c.ghost.textContent = compass.ghost.active ? `GHOST ${compass.ghost.clock}  BRG ${h(compass.ghost.bearingDeg)}°  (scrubs left ${compass.scrubsLeft})` : `wheel: scrub ghost shadow (${compass.scrubsLeft} left today)`;
      } else els.compass.style.display = 'none';
    },
    dispose() { st.remove(); for (const k in els) els[k].remove(); },
  };
  return hud;
}
