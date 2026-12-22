import { QUALITY } from './config.js';
import { bus } from './bus.js';
import { EV } from './events.js';
import { state } from './state.js';
/** Preset selection + dynamic resolution scaling (DRS). DRS multiplies preset.scale by a factor in [0.5,1]. */
export class Quality {
  constructor(renderer) {
    this.renderer = renderer; this.preset = 'medium'; this.drs = 1; this.ema = 16.7; this.cool = 0; this.enabled = true; this.min = 0.5;
    const dbg = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
    this.gpu = dbg ? renderer.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    this.set(state.settings.quality === 'auto' ? this.guess() : state.settings.quality);
  }
  /** Discrete NVIDIA/AMD (RTX, GTX, GeForce, Radeon RX, Arc) -> high; weak iGPUs / mobile / software -> low; unknown -> medium. */
  guess() {
    const g = this.gpu || '';
    if (/llvmpipe|SwiftShader|Software|Mali|Adreno|PowerVR|Videocore|Microsoft Basic/i.test(g)) return 'low';
    if (/NVIDIA|GeForce|RTX|GTX|Quadro|Radeon RX|Radeon Pro|Radeon\(TM\) RX|Intel\(R\) Arc|\bArc\b|Apple M\d/i.test(g)) return 'high';
    if (/Intel|UHD|Iris|Apple GPU|Radeon.*Graphics|Vega/i.test(g)) return 'low';
    return 'medium';
  }
  get settings() { return QUALITY[this.preset]; }
  set(name) { if (!QUALITY[name]) return; this.preset = name; this.apply(); bus.emit(EV.QUALITY_CHANGE, { preset: name, settings: this.settings }); }
  apply() { const s = this.settings; const dpr = Math.min(devicePixelRatio || 1, s.maxDpr); this.renderer.setPixelRatio(dpr * s.scale * this.drs); this.renderer.setSize(innerWidth, innerHeight, false); }
  /**
   * Call every frame with raw frame ms. Steps DRS down after 2 s above 19 ms and up slowly. On a vsynced 60 Hz display the frame time never drops below
   * ~16.7 ms, so "up" is probed whenever the EMA is near the vsync interval and no step to that level failed in the last 20 s.
   * Sustained DRS floor -> drop one preset. The first frames (shader compiles, hidden-tab gaps) are ignored/clamped.
   */
  tick(ms) {
    this.frames = (this.frames | 0) + 1; if (this.frames < 240) return; // load-in: shader compiles and first-use uploads are not a frame-rate problem
    ms = Math.min(ms, 50); this.ema += (ms - this.ema) * 0.05; this.slowT = this.ema > 19 ? (this.slowT || 0) + ms : 0; // one hitch must not resize anything
    if (!this.enabled) return; this.cool -= ms;
    if (this.cool > 0) return;
    const now = performance.now(); this.fail ||= {};
    if (this.slowT > 2000 && this.drs > this.min + 1e-6) { this.slowT = 0; this.fail[Math.round(this.drs * 20)] = now; this.drs = Math.max(this.min, this.drs - 0.1); this.apply(); this.cool = 1500; this.floorT = 0; }
    else if (this.ema > 22 && this.drs <= this.min + 1e-6) { this.floorT = (this.floorT || 0) + 1; if (this.floorT > 4 && state.settings.quality === 'auto') { const down = { ultra: 'high', high: 'medium', medium: 'low' }[this.preset]; if (down) { this.drs = 1; this.floorT = 0; this.cool = 3000; this.fail = {}; this.set(down); } } }
    else if (this.ema < 17.8 && this.drs < 1) { const nd = Math.min(1, this.drs + 0.05); if (now - (this.fail[Math.round(nd * 20)] || -1e9) > 20000) { this.drs = nd; this.apply(); this.cool = 4000; } }
  }
}
