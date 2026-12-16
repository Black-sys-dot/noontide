/** Photo album: a grid of JPEG data-URI plates with hand captions; revealed things get a subtle annotation. */
import * as G from '../arg/glyphs.js';
import { h, esc, hash01, hhmm } from './util.js';

const PRETTY = { noonwife: 'a tall figure in white', hollow_saint: 'a saint, standing where it was not', hollow_saint_a: 'a saint', glarekin: 'something of light and glass', king: 'a figure in yellow, facing away', king_in_yellow: 'a figure in yellow, facing away', second_sun: 'a second sun', echo_stag: 'a stag that is not here', own_shadow: 'a shadow with no owner' };
const TAGS = { rule10: 'The board has a tenth rule.', eye_hill: 'The hill has an eye.' };

export function placeName(ctx, pos) {
  try {
    const m = ctx.modules.byName.get('arg')?.map; const [x, z] = [pos[0], pos[2]]; let best = null, bd = 150;
    for (const L of m?.landmarks?.() || []) { const d = Math.hypot(L.x - x, L.z - z); if (d < bd) { bd = d; best = L; } }
    if (best) return 'near ' + best.name;
    const w = ctx.modules.byName.get('world')?.regionAt?.(x, z); const rn = w?.name || w?.id || (typeof w === 'string' ? w : null);
    return (rn ? String(rn).replace(/_/g, ' ') : 'open steppe') + ` (${Math.round(x)}, ${Math.round(z)})`;
  } catch { return 'somewhere'; }
}
const caption = (ctx, p) => `Day ${p.day}, ${hhmm(p.hour)}, ${placeName(ctx, p.pos)}`;
function notes(p) {
  const out = [];
  for (const r of p.revealed || []) { const id = typeof r === 'string' ? r : r?.kind || r?.id; out.push(PRETTY[String(id).replace(/_\d+$/, '')] || 'something the eye was spared'); }
  for (const t of p.tags || []) { if (TAGS[t]) out.push(TAGS[t]); else if (t.startsWith('edited:')) out.push('A message laid out on the ground.'); }
  return out;
}

export function createAlbumView(ui) {
  const { ctx } = ui; const { state } = ctx; let host, big = null;
  function render() {
    host.innerHTML = ''; const list = state.arg.photos || [];
    if (!list.length) { host.append(h('div', 'u-empty', 'No plates yet. Raise the field camera with <span class="u-kbd">F</span>, then press the left button. Each plate costs one of your twelve.')); return; }
    const grid = h('div', 'u-grid');
    [...list].reverse().forEach((p, idx) => {
      const f = h('div', 'u-ph'); f.style.setProperty('--r', ((hash01(p.id) - 0.5) * 3).toFixed(1) + 'deg');
      const img = h('img'); img.src = p.uri; img.alt = 'plate'; img.loading = 'lazy'; f.append(img, h('div', 'cap', esc(caption(ctx, p))));
      if (notes(p).length || p.glyphs?.length) f.append(h('i', 'ann'));
      f.onclick = () => show(p); grid.append(f); void idx;
    });
    host.append(grid);
  }
  function show(p) {
    big = h('div', 'u-big'); const fr = h('div', 'fr'); const img = h('img'); img.src = p.uri; fr.append(img, h('div', 'cap', esc(caption(ctx, p))));
    const ns = notes(p); if (ns.length) fr.append(h('div', 'note', ns.map((n) => '— ' + esc(n)).join('<br>')));
    if (p.glyphs?.length) fr.append(h('div', 'note', '<span class="u-chip">' + p.glyphs.map((gid) => (typeof gid === 'string' && /^[A-Z0-9 ]+$/i.test(gid) ? G.textSVG(gid, { size: 22, gap: 3 }) : '')).join('') + '</span> glyphs on the plate'));
    const back = h('button', 'u-btn sm', '‹ Back to the plates'); back.onclick = () => { big = null; render(); };
    host.innerHTML = ''; host.append(big); big.append(fr, back);
  }
  return { mount(el) { host = el; render(); }, refresh() { if (!big) render(); }, back() { if (big) { big = null; render(); return true; } return false; } };
}
