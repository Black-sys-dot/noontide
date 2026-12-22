/**
 * ?perf: frame-time and CPU cost of the FPS layer, logged through console.warn. After warm-up it runs phases of 150 frames, each
 * with one part switched off (CPU timers cannot see GPU cost; the difference between phases can). Use with scripts/shot.mjs:
 *   --views none --timeout 60 --extra "perf&warm=1500"   (optional &perfphases=all,vm,..., &perfframes=N frames per phase (default 150) and &perfsync: wait for the GPU each
 *   frame with readPixels, for a render time that ignores the 60 Hz cap; it inflates the frame times, so read only the sync figure then)
 */
const SETTLE = 40;
let FRAMES = 150;
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
const f2 = (x) => x.toFixed(2);

export function createPerf({ api, quest, EN, getLive, fx, Q, start }) {
  FRAMES = +Q.get('perfframes') || 150;
  const names = (Q.get('perfphases') || 'all,vm,enemies,monsters,lights,hud,none,all').split(',');
  const off = new Set(), cpu = {}, frameCpu = {}, restore = [];
  let phase = -1, n = -80, last = 0, times = [], started = false, hooked = false;
  const timed = (obj, key, label, skip) => {
    if (!obj) return; const f = obj[key];
    obj[key] = (...a) => { if (skip && off.has(skip)) return; const t = performance.now(); const r = f.apply(obj, a); frameCpu[label] = (frameCpu[label] || 0) + performance.now() - t; return r; };
  };
  const lights = () => { const out = []; fx.root?.traverse((o) => { if (o.isPointLight) out.push(o); }); return out; };
  function apply(name) {
    while (restore.length) restore.pop()();
    off.clear(); api.vmFull(name === 'vmfull');
    const set = name === 'none' ? ['vm', 'enemies', 'lights', 'hud', 'quest'] : name === 'all' ? [] : name.split('+');
    for (const s of set) off.add(s);
    for (const s of off) if (s.startsWith('w:')) { const undo = window.__perfWorld?.(s.slice(2)); if (undo) restore.push(undo); } // world parts, switched in demo.js
    const hide = (o) => { if (o && o.visible) { o.visible = false; restore.push(() => { o.visible = true; }); } };
    if (off.has('enemies') && EN) for (const s of Object.values(EN._sub)) hide(s.root);
    if (off.has('lights')) lights().forEach(hide);
    for (const s of off) if (s.startsWith('en:') && EN) hide(EN._sub[s.slice(3)]?.root);
    if (off.has('noshadow') && EN) for (const s of Object.values(EN._sub)) s.root?.traverse((o) => { if (o.castShadow) { o.castShadow = false; restore.push(() => { o.castShadow = true; }); } });
    if (off.has('hud')) for (const el of document.body.children) if (el.tagName !== 'CANVAS' && el.tagName !== 'IMG' && el.style.display !== 'none') { const d = el.style.display; el.style.display = 'none'; restore.push(() => { el.style.display = d; }); }
  }
  function report() {
    const med = pct(times, 0.5), r = cpu.render || [0], sync = !cpu.render ? '' : `gpu-sync render mean ${f2(r.reduce((a, b) => a + b, 0) / r.length)} ms p95 ${f2(pct(r, 0.95))} | `, parts = Object.entries(cpu).map(([k, v]) => `${k}=${f2(pct(v, 0.5))}/${f2(pct(v, 0.95))}`).join(' ');
    console.warn(`[perf] ${names[phase]}: frame median ${f2(med)} ms p95 ${f2(pct(times, 0.95))} ms mean ${f2(times.reduce((a, b) => a + b, 0) / (times.length || 1))} ms | ${sync}cpu median/p95 ms: ${parts}`);
  }
  function costs() {
    const c = quest?.cover; if (!c) return; const o = api.camera.position, ray = [];
    for (let i = 0; i < 400; i++) { const a = i * 2.399, y = ((i % 9) - 4) * 0.03, t = performance.now(); c.raycast(o, { x: Math.cos(a), y, z: Math.sin(a) }, 120); ray.push(performance.now() - t); }
    let t = performance.now(); for (let i = 0; i < 400; i++) c.raycast(o, { x: Math.cos(i), y: 0, z: Math.sin(i) }, 120); const rayMs = (performance.now() - t) / 400;
    const shots = []; for (let i = 0; i < 12; i++) { api.S.cd = 0; api.S.loaded.fill(true); t = performance.now(); api.fire(); shots.push(performance.now() - t); }
    console.warn(`[perf] cover BVH: ${c.items.length} props, ${c.tris} tris + ${c.solids.length} occluders, build ${f2(quest.state.coverMs)} ms (with shade search ${f2(quest.state.coverAllMs)} ms) | cover ray ${rayMs.toFixed(3)} ms avg, max ${f2(Math.max(...ray))} ms | whole shot median ${f2(pct(shots, 0.5))} ms, max ${f2(Math.max(...shots))} ms (timer step is about 1 ms)`);
  }
  function hook() {
    hooked = true; const L = getLive();
    if (quest) timed(quest, 'update', 'quest', 'quest');
    timed(EN, 'update', 'enemies', 'enemies'); timed(L, 'update', 'monsters', null);
    // monsters off = their rigs hidden (the AI stays on, the director owns them)
    const mu = L && L.update; if (L) L.update = (dt) => { mu(dt); if (off.has('monsters')) for (const m of L.cast) if (m.group) m.group.visible = false; };
  }
  const draw = api.drawViewmodel; const px = new Uint8Array(4); let t0 = 0;
  api.drawViewmodel = () => { const t = performance.now(); if (!off.has('vm')) draw(); frameCpu.viewmodel = performance.now() - t;
    if (!Q.has('perfsync')) return;
    api.gl.readPixels(0, 0, 1, 1, api.gl.RGBA, api.gl.UNSIGNED_BYTE, px); frameCpu.render = performance.now() - t0; }; // readPixels waits for the GPU: world + post + gun
  const upd = api.update; api.update = (dt) => {
    if (!hooked) hook();
    const now = performance.now();
    if (!started) { started = true; start(); }
    if (phase >= 0 && phase < names.length && n >= SETTLE && last) { times.push(now - last); for (const [k, v] of Object.entries(frameCpu)) (cpu[k] ||= []).push(v); }
    for (const k of Object.keys(frameCpu)) frameCpu[k] = 0;
    last = now; n++;
    if (phase < 0 ? n >= 0 : n >= SETTLE + FRAMES) {
      if (phase >= 0 && phase < names.length) report();
      phase++; n = 0; times = []; for (const k of Object.keys(cpu)) delete cpu[k];
      if (phase < names.length) apply(names[phase]); else if (phase === names.length) { apply('all'); console.warn('[perf] done'); costs(); }
    }
    const t = performance.now(); upd(dt); t0 = performance.now(); frameCpu.fpsUpdate = t0 - t;
  };
}
