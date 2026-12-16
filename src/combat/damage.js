import { rayVerticalCapsule, raySphere } from '../player/worldAdapter.js';

/**
 * Pure damage model (no scene access) so it can be unit-tested in node.
 *
 * Target contract (all optional except pos): { id, kind, pos:Vector3(feet), hp, radius=0.45, height=1.8,
 *   hitSpheres?:[{x,y,z,r,part}]  (offsets from pos; replaces the capsule),
 *   weakPoint?:{x,y,z,r,mult}      (offset from pos; extra multiplier when hit),
 *   hittable?:boolean | ()=>boolean, glareVisible?:boolean (Glarekin), dead?:boolean,
 *   damageRule?(info, out), onHit?(hit) }
 * Rules run in order: built-in by kind -> combat.registerDamageRule(kind, fn) -> target.damageRule.
 * A rule mutates `out`: { pass (bullet continues, no hit), noEffect (hit marker "no effect"), mult, hittable }.
 */
export const BUILTIN_RULES = {
  // bullets pass straight through the Noonwife and the Second Sun
  noonwife(info, out) { out.pass = true; out.noEffect = true; },
  second_sun(info, out) { out.pass = true; out.noEffect = true; },
  // Hollow Saints: stone. Plain lead is weak, silver/charged rounds bite, eye crack hurts. Slow to damage.
  hollow_saint(info, out) {
    if (info.silver) out.mult *= info.silverVsMul; else if (!info.charged) out.mult *= 0.7;
  },
  // Glarekin: only hittable when visible (goggles, rune flash, camera, or the monster says it is glare-visible)
  glarekin(info, out) {
    const t = info.target;
    const visible = info.goggles || info.revealed || t.glareVisible === true || t.visible === true || t.revealed === true;
    if (!visible) { out.pass = true; out.hittable = false; return; }
    if (info.silver) out.mult *= info.silverVsMul;
  },
};

export class DamageSystem {
  constructor() { this.rules = new Map(); this.out = { pass: false, noEffect: false, mult: 1, hittable: true, damage: 0 }; }
  registerRule(kind, fn) { this.rules.set(kind, fn); return () => this.rules.delete(kind); }
  /** Fill and return the shared `out` (do not retain). info: see makeInfo fields. */
  resolve(target, info) {
    const out = this.out; out.pass = false; out.noEffect = false; out.mult = 1; out.hittable = true;
    info.target = target;
    if (target.dead || target.hp <= 0) { out.pass = true; out.hittable = false; return out; }
    if (typeof target.hittable === 'function' ? !target.hittable(info) : target.hittable === false) { out.pass = true; out.hittable = false; return out; }
    const b = BUILTIN_RULES[target.kind]; if (b) b(info, out);
    const r = this.rules.get(target.kind); if (r) r(info, out);
    if (target.damageRule) target.damageRule(info, out);
    const part = info.part === 'weak' ? (info.partMult || 1) : 1;
    out.damage = out.pass ? 0 : info.base * part * out.mult;
    return out;
  }
  /** Deliver damage to a target; returns remaining hp (or null). */
  apply(target, amount, hit) {
    if (typeof target.onHit === 'function') target.onHit(hit);
    else if (typeof target.hp === 'number') target.hp -= amount;
    return typeof target.hp === 'number' ? target.hp : null;
  }
}

const _o = {}, _ms = [];
/**
 * Ray vs target hit volume. Returns distance or -1; sets out.part ('body'|'weak'), out.nx/ny/nz.
 */
export function intersectTarget(target, ox, oy, oz, dx, dy, dz, maxT, out) {
  const p = target.pos; if (!p) return -1; let best = -1; out.part = 'body'; out.weakMult = 1;
  if (typeof target.hitSpheres === 'function') { // monsters module: hitSpheres(out) pushes WORLD-space spheres {x,y,z,r,weak}; unhittable ones (invisible Glarekin, King...) are skipped
    if (target.removing || (target.isHittable && !target.isHittable())) return -1;
    _ms.length = 0; target.hitSpheres(_ms);
    for (const s of _ms) {
      const t = raySphere(ox, oy, oz, dx, dy, dz, s.x, s.y, s.z, s.r);
      if (t >= 0 && (best < 0 || t < best)) { best = t; out.part = s.weak ? 'weak' : 'body'; if (s.weak) out.weakMult = 2.5; out.nx = -dx; out.ny = -dy; out.nz = -dz; }
    }
  } else if (target.hitSpheres) {
    for (const s of target.hitSpheres) {
      const t = raySphere(ox, oy, oz, dx, dy, dz, p.x + s.x, p.y + s.y, p.z + s.z, s.r);
      if (t >= 0 && (best < 0 || t < best)) { best = t; out.part = s.part || 'body'; out.nx = -dx; out.ny = -dy; out.nz = -dz; }
    }
  } else {
    const r = target.radius ?? 0.45, h = target.height ?? 1.8;
    const t = rayVerticalCapsule(ox, oy, oz, dx, dy, dz, p.x, p.y, p.z, r, h, _o);
    if (t >= 0) { best = t; const l = Math.hypot(_o.x, _o.y, _o.z) || 1; out.nx = _o.x / l; out.ny = _o.y / l; out.nz = _o.z / l; }
  }
  const w = target.weakPoint;
  if (w) {
    const t = raySphere(ox, oy, oz, dx, dy, dz, p.x + w.x, p.y + w.y, p.z + w.z, w.r);
    if (t >= 0 && (best < 0 || t <= best + 0.35)) { best = t; out.part = 'weak'; out.weakMult = w.mult ?? 2.5; out.nx = -dx; out.ny = -dy; out.nz = -dz; }
  }
  return best >= 0 && best <= maxT ? best : -1;
}
