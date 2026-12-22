/** Title screen (field-book paper over the live steppe) and the settings form it shares with the pause menu. */
const CSS = `
#fpsTitle{position:fixed;inset:0;z-index:22;display:none;align-items:center;justify-content:flex-start;padding-left:max(24px,6vw);box-sizing:border-box;background:linear-gradient(90deg,rgba(14,10,4,.55),rgba(14,10,4,.18) 42%,rgba(14,10,4,0) 62%);font-family:'CormorantFPS',Georgia,serif;color:#2a2116;pointer-events:auto;user-select:none}
#fpsTitle .sheet{width:min(530px,88vw);max-height:94vh;overflow:auto;box-sizing:border-box;padding:30px 42px 26px;text-align:center;background:linear-gradient(100deg,#d8c494,#ecdfbe 9%,#e9dab4 60%,#d5c08e);border:1px solid #6b5630;border-radius:3px;box-shadow:0 18px 60px rgba(0,0,0,.6),inset 0 0 60px rgba(120,90,40,.35)}
#fpsTitle h1{font-size:clamp(56px,7vh,72px);font-weight:600;letter-spacing:.14em;margin:0;line-height:1}
#fpsTitle .sub{font-size:clamp(13px,1.6vh,17px);font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#3f2f12;border-bottom:1px solid rgba(107,86,48,.5);padding:8px 0 12px;margin-bottom:14px}
#fpsTitle button,.fpsForm button{display:block;width:100%;font:600 clamp(21px,2.5vh,26px) 'CormorantFPS',serif;letter-spacing:.14em;text-transform:uppercase;margin:8px 0;padding:8px 10px;color:#2a2116;background:linear-gradient(#f0e4c6,#d5c08c);border:1px solid #6b5630;border-radius:2px;cursor:pointer}
#fpsTitle button:hover,.fpsForm button:hover{background:#f6ebcc}
#fpsTitle .info{font-family:'CourierFPS',monospace;font-size:16px;color:#3f2f12;margin:-2px 0 8px}
#fpsTitle table{width:100%;border-collapse:collapse;text-align:left;margin:4px 0 8px}
#fpsTitle td{padding:1px 4px;font-size:clamp(17px,2.1vh,23px);border-bottom:1px solid rgba(107,86,48,.25)}#fpsTitle td:first-child{font-family:'CourierFPS',monospace;font-size:clamp(13px,1.55vh,16px);white-space:nowrap;color:#2a1f0c}
#fpsPause .fpsForm label,.fpsForm label{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:clamp(19px,2.3vh,24px);margin:6px 0;text-align:left;width:100%}
.fpsForm label span{flex:0 0 148px}.fpsForm input[type=range]{flex:1;min-width:0;accent-color:#7c5a1c}.fpsForm output{flex:0 0 50px;font-family:'CourierFPS',monospace;font-size:16px;text-align:right}
.fpsForm select{flex:1;font:clamp(17px,2vh,22px) 'CormorantFPS',serif;background:#f0e4c6;border:1px solid #6b5630;color:#2a2116}.fpsForm input[type=checkbox]{width:18px;height:18px;accent-color:#7c5a1c}
`;
export const CONTROLS = [['W A S D', 'Walk'], ['Shift', 'Sprint'], ['C', 'Crouch'], ['Space', 'Jump'], ['Left click', 'Fire'], ['Right click', 'Aim'], ['R', 'Reload'], ['E', 'Interact · hold to survey'], ['Q', 'Field tonic'], ['J', 'Field book'], ['V', 'First / third person'], ['Esc', 'Pause']];

/** A settings form bound to `settings`; `onChange(key, value)` applies and stores. */
let styled = false;
function addStyle() { if (styled) return; styled = true; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); }

export function createSettingsForm(settings, onChange) {
  addStyle();
  const el = document.createElement('div'); el.className = 'fpsForm';
  const range = (k, label, min, max, step, fmt) => `<label><span>${label}</span><input data-k="${k}" type="range" min="${min}" max="${max}" step="${step}"><output data-o="${k}" data-f="${fmt}"></output></label>`;
  el.innerHTML = range('sens', 'Mouse', 0.3, 2.5, 0.05, 'x') + range('vol', 'Volume', 0, 1, 0.05, '%') + range('fov', 'Field of view', 55, 85, 1, 'd')
    + '<label><span>Quality</span><select data-k="quality"><option value="low">Low</option><option value="medium">Medium</option><option value="balanced">Balanced</option><option value="high">High</option><option value="ultra">Ultra</option></select></label>'
    + '<label><span>Frame rate</span><select data-k="fps"><option value="30">30 fps</option><option value="60">60 fps</option><option value="0">Display</option></select></label>'
    + '<label><span>Invert Y</span><input data-k="invertY" type="checkbox"></label>';
  const show = () => { for (const o of el.querySelectorAll('output')) { const v = settings[o.dataset.o], f = o.dataset.f; o.textContent = f === '%' ? Math.round(v * 100) + '%' : f === 'x' ? v.toFixed(2) : v + '°'; } };
  const sync = () => { for (const i of el.querySelectorAll('[data-k]')) { if (i.type === 'checkbox') i.checked = settings[i.dataset.k]; else i.value = settings[i.dataset.k]; } show(); };
  el.addEventListener('input', (e) => { const i = e.target, k = i.dataset?.k; if (!k) return; onChange(k, i.type === 'checkbox' ? i.checked : i.type === 'range' || k === 'fps' ? +i.value : i.value); show(); });
  sync();
  return { el, sync };
}

export function createTitle({ settings, onSettings, onContinue, onNew }) {
  addStyle();
  const root = document.createElement('div'); root.id = 'fpsTitle'; root.innerHTML = '<div class="sheet"><h1>NOONTIDE</h1><div class="sub">The sun is not your friend</div><div class="body"></div></div>';
  document.body.appendChild(root);
  const body = root.querySelector('.body'), form = createSettingsForm(settings, onSettings);
  let save = null, confirming = false;
  const button = (text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; body.appendChild(b); return b; };
  function page(name) {
    body.textContent = ''; confirming = name === 'confirm';
    if (name === 'menu') {
      if (save) { button('Continue', () => onContinue(save)); const i = document.createElement('div'); i.className = 'info'; i.textContent = `Day ${save.day}${save.day === 1 && !['night', 'free'].includes(save.stage) ? ' · the first day' : ''}`; body.appendChild(i); }
      button('New game', () => (save ? page('confirm') : onNew()));
      button('Settings', () => page('settings')); button('Controls', () => page('controls'));
    } else if (name === 'confirm') {
      const p = document.createElement('p'); p.style.fontSize = '20px'; p.textContent = `Begin again from the first dawn? The saved field book (day ${save.day}) will be replaced.`; body.appendChild(p);
      button('Begin again', () => onNew()); button('Keep it', () => page('menu'));
    } else if (name === 'settings') { form.sync(); body.appendChild(form.el); button('Back', () => page('menu')); }
    else { const t = document.createElement('table'); t.innerHTML = CONTROLS.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join(''); body.appendChild(t); button('Back', () => page('menu')); }
  }
  return {
    el: root, page,
    show(s) { save = s; page('menu'); root.style.display = 'flex'; },
    hide() { root.style.display = 'none'; },
    get visible() { return root.style.display === 'flex'; }, get confirming() { return confirming; },
  };
}
