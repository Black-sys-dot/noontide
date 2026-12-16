import * as bake from './terrainData.js';

/**
 * Job pool for the bake functions in terrainData.js. Uses 2 module workers when available, otherwise runs jobs on the main thread inside
 * `pump(budgetMs)` (call it every frame). run() returns {promise, cancel()}; lower `priority` runs first.
 */
export class Jobs {
  constructor(n = 2) {
    this.queue = []; this.busy = 0; this.seq = 1; this.pending = new Map(); this.workers = []; this.cap = n; this.sync = false;
    if (typeof Worker === 'undefined') { this.sync = true; return; }
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./worldWorker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => this._done(w, e.data); w.onerror = (e) => { console.warn('[world] worker failed, falling back to main thread', e.message); this._fallback(); };
        w.busy = 0; this.workers.push(w);
      }
    } catch (e) { this._fallback(); }
  }
  _fallback() {
    this.sync = true; for (const w of this.workers) { try { w.terminate(); } catch (e) { /* ignore */ } } this.workers = [];
    for (const [id, p] of this.pending) { this.queue.push(p.job); } this.pending.clear(); this.busy = 0;
  }
  run(type, args, priority = 0) {
    const job = { id: this.seq++, type, args, priority, cancelled: false };
    job.promise = new Promise((res, rej) => { job.res = res; job.rej = rej; });
    this.queue.push(job); if (!this.sync) this._dispatch();
    return { promise: job.promise, cancel: () => { job.cancelled = true; } };
  }
  _dispatch() {
    while (!this.sync && this.queue.length) {
      const w = this.workers.find((x) => x.busy < 1); if (!w) return;
      let bi = -1; for (let i = 0; i < this.queue.length; i++) { const q = this.queue[i]; if (q.cancelled) { this.queue.splice(i--, 1); continue; } if (bi < 0 || q.priority < this.queue[bi].priority) bi = i; }
      if (bi < 0) return;
      const job = this.queue.splice(bi, 1)[0]; w.busy++; this.pending.set(job.id, { job, w });
      w.postMessage({ id: job.id, type: job.type, args: job.args });
    }
  }
  _done(w, m) {
    const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); w.busy = Math.max(0, w.busy - 1);
    if (m.error) p.job.rej(new Error(m.error)); else if (!p.job.cancelled) p.job.res(m.result); else p.job.res(null);
    this._dispatch();
  }
  /** Main-thread fallback: run queued jobs until the time budget is spent (at least one). */
  pump(budgetMs = 4) {
    if (!this.sync) return; const t0 = performance.now();
    do {
      let bi = -1; for (let i = 0; i < this.queue.length; i++) { const q = this.queue[i]; if (q.cancelled) { this.queue.splice(i--, 1); continue; } if (bi < 0 || q.priority < this.queue[bi].priority) bi = i; }
      if (bi < 0) return; const job = this.queue.splice(bi, 1)[0];
      try { job.res(bake[{ tile: 'buildTile', veg: 'buildVeg', static: 'buildStatic', hmap: 'buildHeightmap' }[job.type]](...job.args)); } catch (e) { job.rej(e); }
    } while (performance.now() - t0 < budgetMs);
  }
  get load() { return this.queue.length + this.pending.size; }
  dispose() { for (const w of this.workers) w.terminate(); this.workers = []; }
}
