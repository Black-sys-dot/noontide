import * as THREE from 'three';
import { heightAt as hfHeight, normalAt as hfNormal } from '../world/heightfield.js';

/**
 * Safe, allocation-light facade over the world module (shared by player/ and combat/).
 * Every call degrades gracefully when the world module lacks the method:
 *   heightAt   <- world.heightAt | world.groundHeight | heightfield.js
 *   normal     <- world.groundNormal | world.normal | heightfield.js
 *   exposureAt <- world.exposureAt | null
 *   colliders  <- world.raycast(o,d,max) (exact) else world.colliders.query({x,z,radius}) -> AABBs {min:{x,y,z},max:{x,y,z},noRay} (VERIFIED against world.js)
 *   resolve    <- world.resolveCapsule(pos,r,h) if present, else generic collider push-out with step-up
 */
const _q = { x: 0, y: 0, z: 0, radius: 1, r: 1, center: new THREE.Vector3(), position: new THREE.Vector3() };
const _ab = { minx: 0, miny: 0, minz: 0, maxx: 0, maxy: 0, maxz: 0 };
const _n = new THREE.Vector3(), _ro = new THREE.Vector3(), _rd = new THREE.Vector3();

function num(v, d = 0) { return typeof v === 'number' && isFinite(v) ? v : d; }
function vec(v, k, d = 0) { return v ? num(v[k], d) : d; }

/** Fill _ab from an AABB-like collider; returns true if it is box-shaped. */
function boxOf(c) {
  const mn = c.min || c.aabb?.min, mx = c.max || c.aabb?.max;
  if (mn && mx) {
    _ab.minx = vec(mn, 'x', mn[0]); _ab.miny = vec(mn, 'y', mn[1]); _ab.minz = vec(mn, 'z', mn[2]);
    _ab.maxx = vec(mx, 'x', mx[0]); _ab.maxy = vec(mx, 'y', mx[1]); _ab.maxz = vec(mx, 'z', mx[2]);
    return true;
  }
  if (c.box && c.box.min && c.box.max) return boxOf(c.box);
  return false;
}
function sphereOf(c, out) {
  const ctr = c.center || c.position || c.pos; const r = c.radius ?? c.r;
  if (!ctr || typeof r !== 'number') return false;
  out.set(vec(ctr, 'x', ctr[0]), vec(ctr, 'y', ctr[1]), vec(ctr, 'z', ctr[2])); out.w = r; return true;
}
const _s = new THREE.Vector4();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _cp = new THREE.Vector3();
function capsuleOf(c) {
  const a = c.a || c.p0 || c.base || c.start, b = c.b || c.p1 || c.top || c.end; const r = c.radius ?? c.r;
  if (!a || !b || typeof r !== 'number') return false;
  _a.set(vec(a, 'x', a[0]), vec(a, 'y', a[1]), vec(a, 'z', a[2])); _b.set(vec(b, 'x', b[0]), vec(b, 'y', b[1]), vec(b, 'z', b[2])); _s.w = r; return true;
}

export function createWorldAdapter(ctx) {
  let w = null;
  const world = () => w || (w = ctx.modules?.byName?.get('world') || null);
  const hit = { dist: 0, nx: 0, ny: 1, nz: 0, kind: '', collider: null };
  const support = { y: -Infinity, pushed: false };
  const scratchShapes = [];

  const A = {
    hit, support,
    get world() { return world(); },
    heightAt(x, z) { const W = world(); const f = W?.heightAt || W?.groundHeight; return f ? f.call(W, x, z) : hfHeight(x, z); },
    normal(x, z, out = _n) {
      const W = world(); const f = W?.groundNormal || W?.normal;
      if (f) { const r = f.call(W, x, z, out); if (r && r !== out) out.copy(r); return out; }
      return hfNormal(x, z, out);
    },
    exposureAt(x, z) { const W = world(); return W?.exposureAt ? W.exposureAt(x, z) : null; },
    region(x, z) { const W = world(); return W?.regionAt ? W.regionAt(x, z) : 'steppe'; },
    /** Returns array (reused) of nearby collider objects. */
    query(x, y, z, radius) {
      const W = world(); const col = W?.colliders; scratchShapes.length = 0;
      if (!col || !col.query) return scratchShapes;
      _q.x = x; _q.y = y; _q.z = z; _q.radius = radius; _q.r = radius; _q.center.set(x, y, z); _q.position.set(x, y, z);
      let r; try { r = col.query(_q); } catch (e) { return scratchShapes; }
      if (r && r.length) for (let i = 0; i < r.length; i++) scratchShapes.push(r[i]);
      return scratchShapes;
    },
    /** March a ray over the heightfield. Returns distance or -1. */
    rayTerrain(ox, oy, oz, dx, dy, dz, maxDist) {
      let t = 0, prevT = 0, prevAbove = oy - A.heightAt(ox, oz);
      if (prevAbove < 0) return -1; // origin underground: ignore
      while (t < maxDist) {
        const step = Math.max(0.35, Math.min(4, prevAbove * 0.6 + 0.2));
        t = Math.min(maxDist, t + step);
        const above = oy + dy * t - A.heightAt(ox + dx * t, oz + dz * t);
        if (above <= 0) { // bisect
          let lo = prevT, hi = t;
          for (let i = 0; i < 7; i++) { const m = (lo + hi) * 0.5; if (oy + dy * m - A.heightAt(ox + dx * m, oz + dz * m) > 0) lo = m; else hi = m; }
          return hi;
        }
        prevT = t; prevAbove = above; if (t >= maxDist) break;
      }
      return -1;
    },
    /** Ray vs colliders (AABB + spheres + capsules as spheres chain). Fills hit{dist,nx,ny,nz}; returns dist or -1. */
    rayColliders(ox, oy, oz, dx, dy, dz, maxDist) {
      const W = world(); if (!W?.colliders?.query) return -1;
      if (W.raycast) { // exact collider ray (obb/cyl/sdf), unlike colliders.query which only returns bounding boxes
        _ro.set(ox, oy, oz); _rd.set(dx, dy, dz); const r = W.raycast(_ro, _rd, maxDist);
        if (!r) return -1; hit.dist = r.dist; hit.nx = r.normal[0]; hit.ny = r.normal[1]; hit.nz = r.normal[2]; hit.kind = 'collider'; hit.collider = r.collider; return r.dist;
      }
      let best = Infinity; const SEG = 48;
      for (let s = 0; s < maxDist; s += SEG) {
        const len = Math.min(SEG, maxDist - s), mid = s + len * 0.5;
        const list = A.query(ox + dx * mid, oy + dy * mid, oz + dz * mid, len * 0.5 + 2);
        for (let i = 0; i < list.length; i++) {
          const c = list[i]; if (!c || c.trigger || c.noRay) continue;
          let t = -1;
          if (boxOf(c)) t = rayBox(ox, oy, oz, dx, dy, dz);
          else if (sphereOf(c, _s)) t = raySphere(ox, oy, oz, dx, dy, dz, _s.x, _s.y, _s.z, _s.w);
          else if (capsuleOf(c)) t = rayCapsuleApprox(ox, oy, oz, dx, dy, dz, c);
          if (t >= 0 && t < best && t <= maxDist) { best = t; hit.nx = rb.nx; hit.ny = rb.ny; hit.nz = rb.nz; hit.collider = c; }
        }
        if (best < Infinity) break;
      }
      if (best === Infinity) return -1; hit.dist = best; hit.kind = 'collider'; return best;
    },
    /**
     * Push the player capsule (feet pos) out of colliders; supports step-up. Mutates pos.x/z.
     * support.y = highest standable collider top under the feet (or -Infinity).
     */
    resolve(pos, radius, height, stepH) {
      support.y = -Infinity; support.pushed = false;
      const W = world(); if (!W) return support;
      if (W.resolveCapsule) { try { const r = W.resolveCapsule(pos, radius, height, stepH); if (typeof r === 'number') support.y = r; else if (r && typeof r.y === 'number') { support.y = r.y; support.pushed = !!r.pushed; } else if (r && typeof r.support === 'number') support.y = r.support; return support; } catch (e) { /* fall through */ } }
      if (!W.colliders?.query) return support;
      const list = A.query(pos.x, pos.y + height * 0.5, pos.z, radius + height + 1.5);
      for (let i = 0; i < list.length; i++) {
        const c = list[i]; if (!c || c.trigger || c.walkable === true) continue;
        if (boxOf(c)) {
          const cx = Math.min(Math.max(pos.x, _ab.minx), _ab.maxx), cz = Math.min(Math.max(pos.z, _ab.minz), _ab.maxz);
          let dx = pos.x - cx, dz = pos.z - cz; const d2 = dx * dx + dz * dz;
          if (d2 >= radius * radius) continue;
          if (pos.y >= _ab.maxy - 0.001 && pos.y - _ab.maxy < 0.5 && d2 < radius * radius) { if (_ab.maxy > support.y) support.y = _ab.maxy; continue; }
          if (pos.y + height <= _ab.miny || pos.y >= _ab.maxy) continue;
          if (_ab.maxy - pos.y <= stepH) { if (_ab.maxy > support.y) support.y = _ab.maxy; continue; }
          if (d2 > 1e-8) { const d = Math.sqrt(d2), push = radius - d; pos.x += (dx / d) * push; pos.z += (dz / d) * push; }
          else { // centre inside box: push along least-penetration axis
            const l = pos.x - _ab.minx, r = _ab.maxx - pos.x, f = pos.z - _ab.minz, b = _ab.maxz - pos.z; const m = Math.min(l, r, f, b);
            if (m === l) pos.x = _ab.minx - radius; else if (m === r) pos.x = _ab.maxx + radius; else if (m === f) pos.z = _ab.minz - radius; else pos.z = _ab.maxz + radius;
          }
          support.pushed = true;
        } else if (sphereOf(c, _s)) {
          const top = _s.y + _s.w; if (pos.y + height <= _s.y - _s.w || pos.y >= top) continue;
          const dx = pos.x - _s.x, dz = pos.z - _s.z, rr = radius + _s.w * Math.min(1, Math.sqrt(Math.max(0, 1 - Math.pow((Math.min(Math.max(pos.y + height * 0.5, _s.y - _s.w), top) - _s.y) / _s.w, 2))));
          const d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4; const push = rr - d; pos.x += (dx / d) * push; pos.z += (dz / d) * push; support.pushed = true;
        } else if (capsuleOf(c)) {
          // closest point on segment to body axis midpoint
          _cp.set(pos.x, pos.y + height * 0.5, pos.z); _b.sub(_a); const l2 = _b.lengthSq() || 1;
          const tt = Math.min(1, Math.max(0, _cp.sub(_a).dot(_b) / l2)); _cp.copy(_a).addScaledVector(_b, tt);
          const dx = pos.x - _cp.x, dz = pos.z - _cp.z, rr = radius + _s.w, d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4; const push = rr - d; pos.x += (dx / d) * push; pos.z += (dz / d) * push; support.pushed = true;
        }
      }
      return support;
    },
  };
  return A;
}

// ---- ray helpers (module scope, allocation-free) ----
const rb = { nx: 0, ny: 0, nz: 0 };
function rayBox(ox, oy, oz, dx, dy, dz) {
  let tmin = 0, tmax = Infinity, nx = 0, ny = 0, nz = 0;
  const mn = [_ab.minx, _ab.miny, _ab.minz], mx = [_ab.maxx, _ab.maxy, _ab.maxz], o = [ox, oy, oz], d = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return -1; continue; }
    let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i], sgn = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; sgn = 1; }
    if (t1 > tmin) { tmin = t1; nx = ny = nz = 0; if (i === 0) nx = sgn; else if (i === 1) ny = sgn; else nz = sgn; }
    if (t2 < tmax) tmax = t2; if (tmin > tmax) return -1;
  }
  rb.nx = nx; rb.ny = ny; rb.nz = nz; if (nx === 0 && ny === 0 && nz === 0) { rb.ny = 1; } return tmin;
}
function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = ox - cx, ly = oy - cy, lz = oz - cz; const b = lx * dx + ly * dy + lz * dz, c = lx * lx + ly * ly + lz * lz - r * r;
  if (c > 0 && b > 0) return -1; const disc = b * b - c; if (disc < 0) return -1; let t = -b - Math.sqrt(disc); if (t < 0) t = 0;
  rb.nx = (ox + dx * t - cx) / r; rb.ny = (oy + dy * t - cy) / r; rb.nz = (oz + dz * t - cz) / r; return t;
}
function rayCapsuleApprox(ox, oy, oz, dx, dy, dz, c) { // chain of spheres along the segment
  capsuleOf(c); const r = _s.w; let best = -1; const n = Math.max(2, Math.ceil(_a.distanceTo(_b) / (r * 1.2)));
  for (let i = 0; i <= n; i++) { const f = i / n; const t = raySphere(ox, oy, oz, dx, dy, dz, _a.x + (_b.x - _a.x) * f, _a.y + (_b.y - _a.y) * f, _a.z + (_b.z - _a.z) * f, r); if (t >= 0 && (best < 0 || t < best)) { best = t; } }
  return best;
}
export { raySphere };
/** Exposed for combat: ray vs vertical capsule (feet p, radius r, height h). Returns t or -1; normal in rb via out. */
export function rayVerticalCapsule(ox, oy, oz, dx, dy, dz, px, py, pz, r, h, out) {
  // axis segment from (px,py+r,pz) to (px,py+h-r,pz)
  const y0 = py + r, y1 = py + Math.max(r, h - r);
  // infinite cylinder in xz
  let best = -1; const a = dx * dx + dz * dz; const lx = ox - px, lz = oz - pz;
  if (a > 1e-9) {
    const b = lx * dx + lz * dz, c = lx * lx + lz * lz - r * r; const disc = b * b - a * c;
    if (disc >= 0) { const t = (-b - Math.sqrt(disc)) / a; const y = oy + dy * t; if (t >= 0 && y >= y0 && y <= y1) { best = t; if (out) { out.x = ox + dx * t - px; out.y = 0; out.z = oz + dz * t - pz; } } }
  }
  for (let k = 0; k < 2; k++) {
    const cy = k ? y1 : y0; const t = raySphere(ox, oy, oz, dx, dy, dz, px, cy, pz, r);
    if (t >= 0 && (best < 0 || t < best)) {
      const yy = oy + dy * t; if ((k === 0 && yy <= y0 + 1e-6) || (k === 1 && yy >= y1 - 1e-6)) { best = t; if (out) { out.x = rb.nx; out.y = rb.ny; out.z = rb.nz; } }
    }
  }
  return best;
}
