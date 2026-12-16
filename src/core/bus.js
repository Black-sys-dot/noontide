/** Tiny synchronous event bus. Handlers must not throw; errors are caught and logged. */
export class Bus {
  constructor() { this._m = new Map(); }
  on(evt, fn) { let s = this._m.get(evt); if (!s) this._m.set(evt, (s = new Set())); s.add(fn); return () => s.delete(fn); }
  once(evt, fn) { const off = this.on(evt, (p) => { off(); fn(p); }); return off; }
  off(evt, fn) { this._m.get(evt)?.delete(fn); }
  emit(evt, payload) {
    const s = this._m.get(evt); if (!s) return;
    for (const fn of [...s]) { try { fn(payload); } catch (e) { console.error('[bus]', evt, e); } }
  }
}
export const bus = new Bus();
