/**
 * Module contract. Each src/<area>/<area>.js default-exports a factory: (ctx) => Module
 *   Module = { name:string, deps?:string[], init?():Promise|void, update?(dt,t), lateUpdate?(dt,t), onQuality?(settings), dispose?() }
 * Modules are created, then init()ed in dependency order, then updated in registration order (src/modules.js).
 */
export class ModuleManager {
  constructor(ctx) { this.ctx = ctx; this.list = []; this.byName = new Map(); }
  register(factory) {
    const m = factory(this.ctx);
    if (this.byName.has(m.name)) throw new Error('duplicate module ' + m.name);
    this.list.push(m); this.byName.set(m.name, m); return m;
  }
  get(name) { const m = this.byName.get(name); if (!m) throw new Error('no module ' + name); return m; }
  async initAll() {
    const done = new Set(); const pending = [...this.list];
    while (pending.length) {
      const i = pending.findIndex((m) => (m.deps || []).every((d) => done.has(d)));
      if (i < 0) throw new Error('module dependency cycle/missing: ' + pending.map((m) => m.name));
      const [m] = pending.splice(i, 1);
      try { await m.init?.(); } catch (e) { console.error('[init]', m.name, e); }
      done.add(m.name);
    }
  }
  update(dt, t) { for (const m of this.list) m.update?.(dt, t); for (const m of this.list) m.lateUpdate?.(dt, t); }
  onQuality(s) { for (const m of this.list) m.onQuality?.(s); }
}
