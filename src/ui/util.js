/** Tiny DOM helpers shared by the UI screens. */
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export function h(tag, cls = '', html = '', attrs) {
  const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html;
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const hhmm = (hour) => { const hh = Math.floor(hour) % 24, mm = Math.floor((hour - Math.floor(hour)) * 60); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
/** deterministic 0..1 hash from a string/number */
export function hash01(s) { s = String(s); let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } x ^= x >>> 15; x = Math.imul(x, 2246822519); x ^= x >>> 13; return ((x >>> 0) % 100000) / 100000; }
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
