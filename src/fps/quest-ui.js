/** DOM layer of the quest: objective line + direction cue, prompts, field-book pages, cipher ring, shade tag, dread and fades. */
import { caesar, ringSolved } from './quest-core.js';

const CSS = `
#qUi{position:fixed;inset:0;pointer-events:none;z-index:13;font-family:'CormorantFPS',Georgia,serif;color:#2a2116;user-select:none}
#qObj{position:absolute;left:26px;top:18px;max-width:420px;display:none;gap:10px;align-items:center;padding:7px 14px 8px 10px;background:linear-gradient(#e9dcbb,#d9c796);border:1px solid #6b5630;border-radius:3px;box-shadow:0 2px 8px rgba(0,0,0,.45),inset 0 0 18px rgba(120,90,40,.28)}
#qObj .arrow{width:30px;height:30px;flex:0 0 30px;transition:opacity .3s}
#qObj .t{font-size:23px;font-weight:600;line-height:1.15}
#qObj .s{font-family:'CourierFPS',monospace;font-size:15px;font-weight:700;color:#3f2f12}
#qPrompt{position:absolute;left:45%;bottom:21%;transform:translateX(-50%);font-size:clamp(19px,2.6vh,28px);line-height:1.25;color:#fff3d6;text-shadow:0 1px 4px #000;display:none;width:max-content;max-width:28vw;box-sizing:border-box;text-align:center;padding:5px 14px 6px;background:rgba(24,16,7,.76);border:1px solid rgba(214,190,134,.5);border-radius:3px}
#qPrompt b{font-family:'CourierFPS',monospace;font-size:17px;border:1px solid #fff3d6;border-radius:3px;padding:1px 8px;margin-right:10px;background:rgba(20,14,6,.55)}
#qProg{position:absolute;left:45%;bottom:16%;transform:translateX(-50%);width:300px;text-align:center;color:#fff3d6;text-shadow:0 1px 6px #000;font-size:20px;display:none}
#qProg .bar{height:8px;background:rgba(20,14,6,.6);border:1px solid #e9dcbb;margin-top:4px}#qProg .bar i{display:block;height:100%;width:0;background:#8fb8d8}
#qShade{position:absolute;left:26px;bottom:106px;font-size:13px;letter-spacing:.28em;color:#dcecff;background:rgba(24,38,58,.78);border:1px solid #8fb0d0;border-radius:3px;padding:3px 12px;display:none}
#qDread,#qFade,#qCool{position:absolute;inset:0;opacity:0}
#qDread{background:radial-gradient(ellipse 80% 76% at center,rgba(0,0,0,0) 46%,rgba(255,232,150,.34) 74%,rgba(190,120,10,.62) 100%)}
#qCool{background:radial-gradient(ellipse 80% 76% at center,rgba(0,0,0,0) 55%,rgba(30,56,100,.42) 100%)}
#qFade{background:#120c05}
#qArc{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}
#qArc i{position:absolute;left:-110px;top:-290px;width:220px;height:34px;border-top:5px solid rgba(235,225,200,.9);border-radius:50%;filter:drop-shadow(0 0 5px rgba(0,0,0,.8))}
#qArc.attack i{border-top:9px solid #ff3a1c;filter:drop-shadow(0 0 9px #ff3a1c)}
#qRead{position:fixed;inset:0;z-index:19;display:none;align-items:center;justify-content:center;background:rgba(14,10,4,.55);font-family:'CormorantFPS',Georgia,serif;color:#2a2116;pointer-events:auto}
#qRead .page{width:min(680px,88vw);max-height:88vh;overflow:auto;padding:30px 52px 22px;background:linear-gradient(100deg,#d8c494,#ecdfbe 9%,#e9dab4 60%,#d5c08e);border:1px solid #6b5630;border-radius:3px;box-shadow:0 18px 60px rgba(0,0,0,.7),inset 0 0 60px rgba(120,90,40,.35)}
#qRead h2{font-size:clamp(34px,4vh,42px);margin:0;font-weight:600;letter-spacing:.04em}
#qRead .sub{font-size:clamp(13px,1.45vh,16px);letter-spacing:.18em;text-transform:uppercase;color:#4a3815;border-bottom:1px solid rgba(107,86,48,.5);padding-bottom:10px;margin-bottom:6px}
#qRead p{font-size:clamp(19px,2.3vh,25px);line-height:1.34;margin:10px 0}
#qRead p.hand{font-style:italic}
#qRead p.rule{font-weight:700;font-size:clamp(20px,2.4vh,26px);margin:8px 0 8px 12px;border-left:3px solid #7c1d10;padding-left:12px}
#qRead p.cipher{font-family:'CourierFPS',monospace;font-size:19px;text-align:center;letter-spacing:.06em}
#qRead p.glyph{font-size:40px;text-align:center;letter-spacing:.3em;font-weight:700}
#qRead .foot{margin-top:14px;text-align:center;font-family:'CourierFPS',monospace;font-size:clamp(13px,1.5vh,16px);color:#4a3815}
#qRead button{font:600 clamp(17px,1.9vh,21px) 'CormorantFPS',serif;letter-spacing:.12em;text-transform:uppercase;margin:0 6px;padding:5px 20px;color:#2a2116;background:linear-gradient(#f0e4c6,#d5c08c);border:1px solid #6b5630;cursor:pointer}
#qRead .ring{display:block;margin:4px auto;width:min(270px,34vh);height:auto}
#qRead .out{font-family:'CourierFPS',monospace;font-size:19px;text-align:center;min-height:50px;font-weight:700}
#qRead .page.book{width:min(1380px,96vw);max-height:96vh;box-sizing:border-box;padding:2vh 34px 1.4vh}
#qRead .cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0 28px}
#qRead h3{font-size:clamp(13px,1.6vh,17px);letter-spacing:.16em;text-transform:uppercase;color:#4a3815;margin:8px 0 4px;border-bottom:1px solid rgba(107,86,48,.4)}
#qRead .book p,#qRead .book li{font-size:clamp(15px,2vh,21px);line-height:1.2;margin:2px 0}
#qRead .book ul,#qRead .book ol{margin:0;padding-left:22px}#qRead .book ul{list-style:none;padding-left:2px}
#qRead .book .done{color:#27400f}#qRead .book .no{color:#5c4a28}
`;
const ARROW = '<svg class="arrow" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13.5" fill="none" stroke="#6b5630" stroke-width="1.5"/><path class="n" d="M15 4 L21 21 L15 17 L9 21 Z" fill="#7c1d10"/></svg>';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const wheel = (r, size, cls) => [...A].map((c, i) => { const a = (i / 26) * Math.PI * 2 - Math.PI / 2; return `<text x="${(Math.cos(a) * r).toFixed(1)}" y="${(Math.sin(a) * r).toFixed(1)}" font-size="${size}" text-anchor="middle" dominant-baseline="central" transform="rotate(${(i / 26 * 360).toFixed(2)} ${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)})" class="${cls}">${c}</text>`; }).join('');

export function createQuestUi() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'qUi';
  ui.innerHTML = `<div id="qDread"></div><div id="qCool"></div><div id="qArc"><i></i></div><div id="qShade">IN SHADE</div><div id="qObj">${ARROW}<div><div class="t"></div><div class="s"></div></div></div><div id="qPrompt"></div><div id="qProg"><span></span><div class="bar"><i></i></div></div><div id="qFade"></div>`;
  document.body.appendChild(ui);
  const read = document.createElement('div'); read.id = 'qRead'; document.body.appendChild(read);
  const $ = (s) => ui.querySelector(s);
  const obj = $('#qObj'), objT = $('#qObj .t'), objS = $('#qObj .s'), arrow = $('#qObj .arrow'), needle = $('#qObj .arrow .n'), prompt = $('#qPrompt'), prog = $('#qProg'), progL = $('#qProg span'), progI = $('#qProg .bar i'), shade = $('#qShade'), dread = $('#qDread'), cool = $('#qCool'), fade = $('#qFade'), arc = $('#qArc');
  let arcT = 0, lastPrompt = '', lastT = '', lastS = '';
  needle.style.transformOrigin = '15px 15px';
  return {
    el: ui, read,
    objective(t, s = '', ang = null) {
      if (t !== lastT) { lastT = t; objT.textContent = t; } if (s !== lastS) { lastS = s; objS.textContent = s; }
      obj.style.display = t ? 'flex' : 'none'; arrow.style.opacity = ang == null ? 0.18 : 1; needle.style.transform = `rotate(${(ang || 0).toFixed(3)}rad)`;
    },
    prompt(t) { if (t === lastPrompt) return; lastPrompt = t; prompt.style.display = t ? 'block' : 'none'; prompt.innerHTML = t ? `<b>E</b>${t}` : ''; },
    progress(label, f) { prog.style.display = label ? 'block' : 'none'; if (label) { progL.textContent = label; progI.style.width = (Math.min(1, f) * 100).toFixed(1) + '%'; } },
    shade(on) { shade.style.display = on ? 'block' : 'none'; },
    dread(v, c) { dread.style.opacity = v.toFixed(3); cool.style.opacity = c.toFixed(3); },
    fade(v) { fade.style.opacity = v.toFixed(3); },
    arc(ang, attack = false) { arc.className = attack ? 'attack' : ''; arc.style.transform = `rotate(${ang}rad)`; arcT = attack ? 0.9 : 0.6; },
    tick(dt) { arcT = Math.max(0, arcT - dt); arc.style.opacity = Math.min(1, arcT / 0.35).toFixed(3); },
    reset() { arcT = 0; arc.style.opacity = 0; fade.style.opacity = 0; dread.style.opacity = 0; prompt.style.display = 'none'; lastPrompt = ''; prog.style.display = 'none'; },
    /** page: {title, sub, blocks:[{t,x}], foot} */
    page(page, onClose) {
      read.innerHTML = `<div class="page"><h2>${page.title}</h2><div class="sub">${page.sub}</div>${page.blocks.map((b) => `<p class="${b.t}">${b.x}</p>`).join('')}<div class="foot"><button>${page.button || 'Close the book'}</button><br>E to close</div></div>`;
      read.querySelector('button').onclick = onClose; read.style.display = 'flex';
    },
    cipher(text, shift, onRotate, onClose) {
      const solved = ringSolved(shift), plain = caesar(text, shift);
      read.innerHTML = `<div class="page"><h2>Fragment I</h2><div class="sub">Cache of the First Gnomon</div><p class="hand">Dear Caesar, three paces behind the sun.</p><p class="cipher">${text}</p>
<svg class="ring" viewBox="-110 -110 220 220"><circle r="106" fill="#cdb988" stroke="#4a3a1c" stroke-width="2"/><circle r="84" fill="#e9dcbb" stroke="#4a3a1c"/><circle r="62" fill="#c4ad76" stroke="#4a3a1c"/><g fill="#2a2116" font-family="CourierFPS,monospace" font-weight="700">${wheel(95, 12, 'o')}</g><g fill="#6e1c10" font-family="CourierFPS,monospace" font-weight="700" transform="rotate(${(shift / 26 * 360).toFixed(2)})">${wheel(73, 11, 'i')}</g><path d="M0 -110 L-6 -100 L6 -100 Z" fill="#7c1d10"/><text y="-6" text-anchor="middle" font-size="15" fill="#2a2116">shift</text><text y="18" text-anchor="middle" font-size="26" font-weight="700" fill="#2a2116">${((shift % 26) + 26) % 26}</text></svg>
<div class="out">${solved ? plain : plain.slice(0, 19) + ' ...'}</div>
<div class="foot"><button data-d="-1">&#9664; A</button><button data-d="1">D &#9654;</button>${solved ? '<button data-d="0">Keep it</button>' : ''}<br>${solved ? 'The ring holds. E to keep the words.' : 'Turn the inner ring with A / D until the line reads true'}</div></div>`;
      for (const b of read.querySelectorAll('button')) b.onclick = () => (+b.dataset.d ? onRotate(+b.dataset.d) : onClose());
      read.style.display = 'flex';
    },
    /** The field book (J): goals, notes, survey list and rewards, rules learned. */
    book(d, onClose) {
      const li = (x) => `<li>${x}</li>`;
      read.innerHTML = `<div class="page book"><h2>Field Book</h2><div class="sub">Day ${d.day} · ${d.clock} · ${d.pct}% surveyed · ${d.caches} of ${d.cacheTotal} caches</div><div class="cols"><div>
<h3>Goals</h3><ul>${d.goals.map(li).join('')}</ul>
<h3>Survey (hold E beside a landmark)</h3><ul>${d.survey.map((l) => `<li class="${l.done ? 'done' : 'no'}">${l.done ? '\u2713' : '\u25CB'} ${l.name}</li>`).join('')}</ul>
</div><div><h3>What the survey earns</h3><ul>${d.rewards.map((r) => `<li class="${r.have ? 'done' : 'no'}">${r.at}% · <b>${r.name}.</b> ${r.text}</li>`).join('')}</ul>
<h3>Notes</h3>${d.notes.length ? d.notes.map((n) => `<p><b>${n.title}.</b> <i>${n.text}</i></p>`).join('') : '<p class="no">Nothing written yet.</p>'}
</div><div><h3>Rules of the Light</h3><ol>${d.rules.map((r) => `<li class="${r ? '' : 'no'}">${r || '· · ·'}</li>`).join('')}</ol>
<h3>Learned in the field</h3><ul>${d.learned.map(li).join('')}</ul></div></div><div class="foot"><button>Close the book</button> J or E to close</div></div>`;
      read.querySelector('button').onclick = onClose; read.style.display = 'flex';
    },
    closePage() { read.style.display = 'none'; },
  };
}
