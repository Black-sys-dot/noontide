import * as THREE from 'three';
import { SITES, SITE, TENTS, SCARECROWS, cairnSites } from './sites.js';
import { heightAt, siteGroundY } from './heightfield.js';
import { patchStandard } from './shaderlib.js';
import { MB, mergeSimple } from './geom.js';
import { surfaceNets, sdEllipsoid, sdBox, smin, smax } from './sdfmesh.js';
import { vnoise, rng } from './noise.js';

/**
 * Landmark meshes + colliders. Each entry in world.landmarks gets (a) a GLB from public/assets/<id>/ when present (via ctx.assets.load) or
 * (b) a procedural stand-in with a deliberate silhouette: sundial monoliths (14 m tapering shaft, bronze gnomon blade, stepped plinth, glyph plaque),
 * fallen monolith trios, the 30 m chalk skull (SDF surface nets, enterable eye socket cave), 20 m rib arches, the Yellow Sign stone, tents, cairns,
 * scarecrows, the barrow, the silo ruin, camp props. Colliders are registered in the world ColliderSet (shade + solid), so the analytic sun-occlusion
 * used for puzzles matches the rendered shadow caster.
 */
const ni = (g) => (g.index ? g.toNonIndexed() : g);
const lin = (hex) => new THREE.Color(hex);
const C = { stone: lin('#C9BFA4'), chalk: lin('#EEEAE0'), bone: lin('#E6DFC8'), ochre: lin('#B88C4A'), brass: lin('#B5893A'), turf: lin('#9A9446'), dark: lin('#4a463c') };

export function skullSDF(x, y, z) {
  let d = sdEllipsoid(x, y - 15.5, z + 4, 12.8, 12.5, 14);
  d = smin(d, sdEllipsoid(x, y - 7.5, z - 8, 9.6, 8.2, 8.5), 3);
  d = smin(d, sdEllipsoid(Math.abs(x) - 9.2, y - 8.5, z - 6, 3.4, 3.0, 4.5), 2.2);
  d = smin(d, sdEllipsoid(x, y - 14.6, z - 9, 11, 2.3, 4.2), 2.0);
  d = smin(d, sdBox(x, y - 2.4, z - 5.5, 7.6, 2.4, 9, 1.8), 2.5);
  const cav = sdEllipsoid(x, y - 7, z + 3, 7.5, 8, 9.5);
  const tun = (cx, cy, rx, ry) => Math.max((Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry), -(z + 6));
  d = smax(d, -Math.min(cav, tun(-5.4, 5.3, 3.6, 5.4), tun(5.4, 10.6, 3.5, 4.1)), 0.9);
  d = smax(d, -sdEllipsoid(x, y - 7, z - 14.5, 1.7, 3.2, 5), 0.7);
  d = smax(d, -sdBox(x, y - 4.3, z - 12.5, 7.4, 0.42, 4, 0.2), 0.3);
  const tx = ((x + 0.7) % 1.4 + 1.4) % 1.4 - 0.7;
  if (Math.abs(x) < 6.8) d = smax(d, -sdBox(tx, y - 3.2, z - 14, 0.09, 1.7, 3), 0.1);
  d += (vnoise(x * 0.33 + y * 0.2, z * 0.33 - y * 0.17, 31) - 0.5) * 1.1 + (vnoise(x * 1.1, z * 1.1 + y * 0.6, 32) - 0.5) * 0.22;
  return smax(d, -(y + 1.2), 0.0);
}
function barrowSDF(x, y, z) {
  let d = sdEllipsoid(x, y + 0.5, z, 11, 5.0, 11);
  d = smax(d, -sdBox(x, y - 1.3, z - 8, 1.2, 1.3, 7), 0.2); d = smax(d, -sdEllipsoid(x, y - 1.8, z - 1, 3.6, 2.2, 3.6), 0.3);
  d = Math.min(d, sdBox(x, y - 2.9, z - 10.2, 2.0, 0.45, 1.0, 0.1), sdBox(Math.abs(x) - 1.55, y - 1.4, z - 10.2, 0.45, 1.4, 1.0, 0.1));
  d += (vnoise(x * 0.4, z * 0.4, 51) - 0.5) * 0.5; return smax(d, -(y + 0.8), 0);
}

export class Landmarks {
  constructor(ctx, world, rig, veg) {
    this.ctx = ctx; this.world = world; this.rig = rig; this.veg = veg; this.group = new THREE.Group(); this.group.name = 'landmarks'; this.objects = new Map(); this.stats = { meshes: 0, tris: 0, glb: [] };
    this.mats = new Map(); this.rand = rng(4242);
  }

  /* -------- materials -------- */
  mat(key, params, slots = {}) {
    if (this.mats.has(key)) return this.mats.get(key);
    const m = patchStandard(new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, params)), 'lm-' + key, slots); this.mats.set(key, m); return m;
  }
  get stoneMat() {
    return this.mat('stone', { color: 0xffffff }, {
      vHead: 'varying vec3 vObjP;', vBegin: 'vec3 transformed = vec3(position); vObjP = position;', fHead: 'varying vec3 vObjP;',
      fColor: `vec3 sp = vObjP; float n1 = fbm2(sp.xz * 1.3 + sp.y * 0.4), st = vn(vec2((sp.x + sp.z) * 5.0, sp.y * 0.6));
        vec3 b = mix(SRGB(178.,168.,138.), SRGB(214.,205.,178.), n1); b *= 0.88 + 0.22 * st;
        b = mix(b, SRGB(120.,116.,84.), smoothstep(0.6, 0.8, vn(sp.xz * 2.0 + sp.y * 1.4)) * smoothstep(4.0, 0.0, sp.y) * 0.5);
        b *= 0.8 + 0.2 * smoothstep(0.0, 3.0, sp.y); diffuseColor.rgb = b;`,
    });
  }
  get chalkMat() { // vertex colour = baked AO * tint; adds strata + staining
    return this.mat('chalk', { color: 0xffffff, vertexColors: true }, {
      fColor: `vec3 cb = mix(SRGB(222.,216.,198.), SRGB(240.,236.,226.), fbm2(vWPos.xz * 0.4 + vWPos.y * 0.2));
        cb *= 0.92 + 0.08 * sin(vWPos.y * 2.6 + fbm2(vWPos.xz * 0.5) * 4.0);
        cb = mix(cb, SRGB(150.,146.,110.), smoothstep(0.62, 0.8, fbm2(vWPos.xz * 0.3 + vWPos.y * 0.5)) * 0.35);
        diffuseColor.rgb = cb;`,
    });
  }
  get propMat() { return this.mat('prop', { color: 0xffffff, vertexColors: true, roughness: 0.92 }, { fColor: 'diffuseColor.rgb *= 0.9 + 0.2 * vn(vWPos.xz * 3.1 + vWPos.y * 2.3);' }); }
  get brassMat() { return this.mat('brass', { color: C.brass, metalness: 0.9, roughness: 0.4 }); }

  /* -------- helpers -------- */
  _tag(obj, id) { obj.name = id; obj.traverse((o) => { if (o.isMesh) { this.stats.meshes++; this.stats.tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } }); }
  _caster(obj) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { if (!o.isMesh) return; const p = new THREE.Mesh(o.geometry, this.rig.depthMat); p.matrixAutoUpdate = false; p.matrix.copy(o.matrixWorld); p.matrixWorld.copy(o.matrixWorld); p.frustumCulled = true; this.rig.addCaster(p); });
  }
  _place(obj, x, y, z, yaw = 0) { obj.position.set(x, y, z); obj.rotation.y = yaw; this.group.add(obj); obj.updateMatrixWorld(true); }
  _col(set, list, c) { set.add(c); list.push(c); return c; }
  _paint(geo, c, jitter = 0.08) { const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = 1 + (this.rand() - 0.5) * jitter * 2; a[i * 3] = c.r * j; a[i * 3 + 1] = c.g * j; a[i * 3 + 2] = c.b * j; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; }
  async _glb(id) { try { const g = await Promise.race([this.ctx.assets.load(id), new Promise((r) => setTimeout(() => r(null), 4000))]); if (g && !g.userData.placeholder) { this.stats.glb.push(id); g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.isMeshStandardMaterial) patchStandard(m, 'glb-' + m.uuid); }); } }); return g; } } catch (e) { /* procedural */ } return null; }
  _fit(g, height, centreXZ = true) { const b = new THREE.Box3().setFromObject(g), s = height / Math.max(0.01, b.max.y - b.min.y); g.scale.multiplyScalar(s); b.setFromObject(g); g.position.y -= b.min.y; if (centreXZ) { g.position.x -= (b.min.x + b.max.x) / 2; g.position.z -= (b.min.z + b.max.z) / 2; } const w = new THREE.Group(); w.add(g); return w; }

  /* -------- monolith -------- */
  _glyphPlaque(inscription, hidden) {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 360; const c = cv.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, 360); g.addColorStop(0, '#a89c80'); g.addColorStop(1, '#8e8468'); c.fillStyle = g; c.fillRect(0, 0, 1024, 360);
    for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(${60 + (i * 7) % 80},${55 + (i * 5) % 60},40,0.05)`; c.fillRect((i * 193) % 1024, (i * 71) % 360, 3, 3); }
    c.strokeStyle = 'rgba(40,34,24,0.55)'; c.lineWidth = 6; c.strokeRect(10, 10, 1004, 340);
    this._glyphs?.drawGlyphText && inscription && inscription.forEach((line, i) => this._glyphs.drawGlyphText(c, line, 60, 110 + i * 130, 92, '#7a4a18', 0.3));
    if (!inscription) { this._glyphs?.drawGlyphText?.(c, 'WE', 60, 180, 100, '#7a4a18', 0.3); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  _monolith(site, hidden, tex, set) {
    const g = new THREE.Group(), cols = [], stone = this.stoneMat, y0 = 0;
    const step = (r, h, y) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.35, h, 20), stone); m.position.y = y + h / 2; g.add(m); };
    step(7.6, 0.3, 0); step(6.5, 0.3, 0.3); step(5.5, 0.3, 0.6);
    const base = 0.9, H = 11.9, wb = 1.25, wt = 0.78;
    const shaft = new THREE.CylinderGeometry(wt * Math.SQRT2, wb * Math.SQRT2, H, 4, 6); shaft.rotateY(Math.PI / 4); shaft.translate(0, base + H / 2, 0);
    const sg = ni(shaft); sg.computeVertexNormals();
    const pos = sg.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + (vnoise(y * 0.7, 3) - 0.5) * 0.03); }
    sg.computeVertexNormals(); g.add(new THREE.Mesh(sg, stone));
    const cap = new THREE.ConeGeometry(wt * Math.SQRT2, 0.9, 4); cap.rotateY(Math.PI / 4); cap.translate(0, base + H + 0.45, 0); const cg = ni(cap); cg.computeVertexNormals(); g.add(new THREE.Mesh(cg, stone));
    for (const [y, w] of [[9.1, wb - 0.5], [9.55, wb - 0.52], [4.2, wb - 0.17]]) { const r = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.12, 0.09, w * 2 + 0.12), stone); r.position.y = y; g.add(r); } // carved ring bands (read as glyph rings)
    const sh = new THREE.Shape(); sh.moveTo(-0.85, 0); sh.lineTo(0.85, 0); sh.lineTo(0.05, 2.1); sh.lineTo(-0.05, 2.1); sh.closePath();
    const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false }), this.brassMat); blade.position.set(0, base + H + 0.45, -0.06); g.add(blade);
    const plaqueMat = tex ? this.mat('plaque' + site.id, { map: tex, color: 0xffffff, roughness: 0.85 }) : stone;
    const pl = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.7, 0.12), plaqueMat); pl.position.set(0, 1.55, wb + 0.03 - 0.05); pl.rotation.x = 0; g.add(pl);
    const x = site.x, z = site.z, y = siteGroundY(site.id) ?? heightAt(x, z);
    [[0.9, 5.2, 1.12], [5.2, 9.4, 0.95], [9.4, 13.0, 0.74]].forEach(([a, b, hw]) => this._col(set, cols, { kind: 'obb', cx: x, cy: y + (a + b) / 2, cz: z, hx: hw, hy: (b - a) / 2, hz: hw, yaw: 0 }));
    this._col(set, cols, { kind: 'obb', cx: x, cy: y + 13.9, cz: z, hx: 0.85, hy: 1.0, hz: 0.07, yaw: 0 });
    for (const [r, h, yy] of [[7.6, 0.3, 0], [6.5, 0.6, 0], [5.5, 0.9, 0]]) this._col(set, cols, { kind: 'cyl', x, z, r: r, y0: y + yy, y1: y + h, shade: false });
    return { obj: g, cols, x, y, z };
  }
  _fallenMonolith(x, z, yaw, set) {
    const g = new THREE.Group(), cols = [], stone = this.stoneMat, y = heightAt(x, z);
    const piece = (len, hw, px, pz, rot, tilt, lift) => {
      const geo = new THREE.CylinderGeometry(hw * 0.78 * Math.SQRT2, hw * Math.SQRT2, len, 4, 3); geo.rotateY(Math.PI / 4); const gg = ni(geo); gg.computeVertexNormals();
      const m = new THREE.Mesh(gg, stone); m.rotation.set(0, rot, Math.PI / 2 + tilt); m.position.set(px, hw * 0.7 + lift, pz); g.add(m);
      this._col(set, cols, { kind: 'obb', cx: x + px * Math.cos(yaw) + pz * Math.sin(yaw), cy: y + hw * 0.8 + lift, cz: z - px * Math.sin(yaw) + pz * Math.cos(yaw), hx: len / 2 * 0.9, hy: hw * 0.8, hz: hw * 0.9, yaw: yaw + rot });
    };
    piece(6.2, 1.0, 0, 0, 0.1, -0.08, 0.1); piece(3.4, 0.85, 5.8, 2.6, 0.7, 0.14, 0.15); piece(1.8, 0.7, -3.6, -3.0, -0.4, 0.2, 0.2);
    return { obj: g, cols, x, y, z, yaw };
  }

  /* -------- skull -------- */
  _skull(site, set) {
    const x = site.x, z = site.z, y = siteGroundY(site.id) ?? heightAt(x, z), cols = [];
    const geo = surfaceNets(skullSDF, [-16, -1.4, -19.5], [16, 30.5, 19.5], 0.62, (px, py, pz, nx, ny, nz, ao) => { const t = Math.min(1, ao * 1.05), cave = Math.hypot(px / 7.5, (py - 7) / 8, (pz + 3) / 9.5) < 1.02 ? 0.55 : 1; return [t * cave, t * cave * 0.99, t * cave * 0.95]; });
    const m = new THREE.Mesh(geo, this.chalkMat); const g = new THREE.Group(); g.add(m);
    const fn = (wx, wy, wz) => skullSDF(wx - x, wy - y, wz - z);
    this._col(set, cols, { kind: 'sdf', fn, min: [x - 16, y - 1.4, z - 19.5], max: [x + 16, y + 30.5, z + 19.5] });
    this.world._setCave?.(x, y + 7, z - 3, 7.0, 8.2, 9.2);
    return { obj: g, cols, x, y, z };
  }

  /* -------- ribs -------- */
  _ribs(site, set) {
    const x = site.x, z = site.z, y = siteGroundY(site.id) ?? heightAt(x, z), cols = [], mb = new MB(), N = 8, sp = 7.0, r = rng(77);
    const spine = [], spineR = [];
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2 - 1, rx = 9.2 * (1 - 0.22 * u * u), ry = 20 * (1 - 0.34 * u * u), zc = u * sp * (N - 1) / 2, pts = [], rad = [];
      for (let k = 0; k <= 26; k++) {
        const t = (k / 26) * Math.PI, a = Math.cos(t) * rx, h = Math.sin(t) ** 0.85 * ry - 0.6;
        pts.push(new THREE.Vector3(a + (r() - 0.5) * 0.06, h, zc + Math.sin(t) * 1.3 + Math.sin(k * 0.9 + i) * 0.1)); rad.push(0.55 + 0.9 * Math.pow(Math.abs(Math.cos(t)), 1.5) + 0.25 * Math.sin(t) + (vnoise(k * 0.7, i * 3.1, 9) - 0.5) * 0.2);
      }
      mb.tube(pts, rad, 10, 0); spine.push(new THREE.Vector3(0, ry - 0.6 + 0.2, zc + 1.3)); spineR.push(1.35);
      for (const s of [-1, 1]) for (let q = 0; q < 6; q++) { const t = (q / 5) * Math.PI * 0.45, cx = s * Math.cos(t) * rx, hy = Math.sin(t) ** 0.85 * ry - 0.6; this._col(set, cols, { kind: 'sphere', x: x + cx, y: y + hy, z: z + zc + Math.sin(t) * 1.3, r: 1.0 + 0.6 * Math.cos(t), shade: false }); }
    }
    const sp3 = []; for (let k = 0; k < spine.length; k++) sp3.push(spine[k]); mb.tube(sp3, spineR, 10, 0);
    const geo = mb.build(); geo.deleteAttribute('aPart'); const col = new Float32Array(geo.attributes.position.count * 3); for (let i = 0; i < col.length; i += 3) { const v = 0.92 + (vnoise(i * 0.013, 5, 3) - 0.5) * 0.12; col[i] = v; col[i + 1] = v * 0.98; col[i + 2] = v * 0.93; } geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const g = new THREE.Group(); g.add(new THREE.Mesh(geo, this.chalkMat));
    return { obj: g, cols, x, y, z };
  }

  /* -------- sign stone -------- */
  _signStone(site, set) {
    const x = site.x, z = site.z, y = heightAt(x, z), cols = [];
    let map = null;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 640; const c = cv.getContext('2d'); c.fillStyle = '#b9ae90'; c.fillRect(0, 0, 512, 640);
      for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${70 + (i * 11) % 90},${64 + (i * 7) % 70},50,0.06)`; c.fillRect((i * 197) % 512, (i * 61) % 640, 4, 4); }
      try { this._glyphs?.drawSign?.(c, 230, 340, 150, { color: '#c4a03a', outline: '#3a2e18', outlineW: 0.07 }); } catch (e) { /* ignore */ }
      map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.repeat.set(1, 1 / 1.3); map.offset.set(0.5, 0);
    }
    const shape = new THREE.Shape(); shape.moveTo(-0.5, 0); shape.lineTo(0.5, 0); shape.lineTo(0.48, 1.18); shape.lineTo(0.2, 1.3); shape.lineTo(-0.36, 1.24); shape.lineTo(-0.5, 1.05); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }); geo.translate(0, 0, -0.13);
    const mat = this.mat('signstone', { map, color: 0xffffff, roughness: 0.9 }, { fColor: '#include <map_fragment>\ndiffuseColor.rgb *= 0.85 + 0.3 * vn(vWPos.xz * 8.0 + vWPos.y * 6.0);' });
    const g = new THREE.Group(); const m = new THREE.Mesh(geo, mat); g.add(m);
    this._col(set, cols, { kind: 'obb', cx: x, cy: y + 0.65, cz: z, hx: 0.5, hy: 0.65, hz: 0.14, yaw: site.yaw || 0 });
    return { obj: g, cols, x, y, z, yaw: site.yaw || 0 };
  }

  /* -------- small props -------- */
  _tentGeo() {
    const mb = new MB(), W = 1.45, L = 1.7, Hh = 2.4, n = new THREE.Vector3();
    const tri = (a, b, c) => { n.crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a)).normalize(); const i0 = mb.vert(a.x, a.y, a.z, n.x, n.y, n.z, 0, 0, 0), i1 = mb.vert(b.x, b.y, b.z, n.x, n.y, n.z, 1, 0, 0), i2 = mb.vert(c.x, c.y, c.z, n.x, n.y, n.z, 0, 1, 0); mb.tri(i0, i1, i2); };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const s of [-1, 1]) { // side panels (slightly bellied)
      const a = V(s * W, 0, -L), b = V(s * W, 0, L), c = V(0, Hh, L), d = V(0, Hh, -L); const mid = V(s * W * 0.5 + s * 0.08, Hh * 0.5, 0);
      tri(a, mid, d); tri(mid, c, d); tri(a, b, mid); tri(b, c, mid);
    }
    for (const s of [-1, 1]) tri(V(-W, 0, s * L), V(W, 0, s * L), V(0, Hh, s * L)); // gables
    const g = mb.build(); g.deleteAttribute('aPart'); return g;
  }
  _tents(cfg, set) {
    const out = [], geoBase = this._tentGeo(), mat = this.mat('tent', { color: C.ochre, side: THREE.DoubleSide, roughness: 0.95 }, { fColor: 'diffuseColor.rgb *= 0.86 + 0.28 * vn(vec2(vWPos.x * 38.0, vWPos.z * 38.0) + vWPos.y * 11.0) * (0.7 + 0.3 * vn(vWPos.xz * 1.1));' });
    const geos = [], cols = [], glbGrp = new THREE.Group(); glbGrp.name = 'tents';
    for (const [id, list] of Object.entries(cfg)) {
      const s = SITE[id]; if (!s) continue; const gy = siteGroundY(id) ?? heightAt(s.x, s.z);
      list.forEach(([dx, dz, yaw]) => {
        const x = s.x + dx, z = s.z + dz, y = heightAt(x, z), gg = geoBase.clone(); gg.rotateY(yaw); gg.translate(x, y - 0.02, z); geos.push(gg);
        if (this._gTent) { const w = this._fit(this._gTent.clone(true), 2.0); w.position.set(x, y - 0.02, z); w.rotation.y = yaw + Math.PI / 2; glbGrp.add(w); } // real expedition_tent GLB (front -Z; ridge along its long axis)
        this._col(set, cols, { kind: 'obb', cx: x, cy: y + 1.0, cz: z, hx: 1.0, hy: 1.05, hz: 1.65, yaw }); void gy;
      });
    }
    if (!geos.length) return out;
    if (this._gTent) { this.group.add(glbGrp); return { mesh: glbGrp, cols }; }
    const merged = mergeSimple(geos), m = new THREE.Mesh(merged, mat); m.name = 'tents'; this.group.add(m); out.push(m); return { mesh: m, cols };
  }
  _cairns(set) {
    const geos = [], cols = [], r = rng(99), glbGrp = new THREE.Group(); glbGrp.name = 'cairns';
    for (const c of cairnSites()) {
      const y = heightAt(c.x, c.z);
      if (this._gCairn) { const w = this._fit(this._gCairn.clone(true), 1.1 * c.s); w.position.set(c.x, y - 0.05, c.z); w.rotation.y = r() * 6.28; glbGrp.add(w); this._col(set, cols, { kind: 'cyl', x: c.x, z: c.z, r: 0.5 * c.s, y0: y, y1: y + 1.2 * c.s }); continue; } // real stone_cairn_marker GLB
      let yy = y - 0.1; const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const rad = (0.55 - i * 0.07) * c.s, h = rad * 0.55, g = new THREE.IcosahedronGeometry(1, 1); g.scale(rad * (1 + r() * 0.2), h, rad * (1 + r() * 0.2)); g.rotateY(r() * 6.28); g.translate(c.x + (r() - 0.5) * 0.12 * c.s, yy + h, c.z + (r() - 0.5) * 0.12 * c.s); const gg = ni(g); gg.computeVertexNormals();
        this._paint(gg, new THREE.Color().setHSL(0.11, 0.1, 0.62 + r() * 0.18), 0.1); geos.push(gg); yy += h * 1.55;
      }
      this._col(set, cols, { kind: 'cyl', x: c.x, z: c.z, r: 0.5 * c.s, y0: y, y1: y + 1.2 * c.s });
    }
    if (this._gCairn) { this.group.add(glbGrp); return { mesh: glbGrp, cols }; }
    const m = new THREE.Mesh(mergeSimple(geos), this.propMat); m.name = 'cairns'; this.group.add(m); return { mesh: m, cols };
  }
  _scarecrows(set) {
    const s = SITE.hanging_scarecrows, geos = [], cols = [], r = rng(31);
    const box = (w, h, d, x, y, z, rot, col) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rot); g.translate(x, y, z); const gg = ni(g); gg.computeVertexNormals(); this._paint(gg, col); geos.push(gg); };
    for (const q of SCARECROWS) {
      const y = heightAt(q.x, q.z), yaw = Math.PI + Math.atan2(-0.3, 1) + q.yaw; // faces the (southern) noon sun
      box(0.12, 2.9, 0.12, q.x, y + 1.45, q.z, yaw, new THREE.Color(0x6a5030));
      box(2.0, 0.1, 0.1, q.x, y + 2.15, q.z, yaw, new THREE.Color(0x6a5030));
      const h = new THREE.SphereGeometry(0.25, 8, 6); h.scale(1, 1.15, 1); h.translate(q.x, y + 2.75, q.z); const hg = ni(h); hg.computeVertexNormals(); this._paint(hg, new THREE.Color(0xcdbb90)); geos.push(hg);
      const rob = new THREE.ConeGeometry(0.55, 1.5, 8, 1, true); rob.translate(q.x, y + 1.5, q.z); const rg = ni(rob); rg.computeVertexNormals(); this._paint(rg, new THREE.Color().setHSL(0.12, 0.35, 0.34 + r() * 0.1), 0.15); geos.push(rg);
      this._col(set, cols, { kind: 'cyl', x: q.x, z: q.z, r: 0.35, y0: y, y1: y + 2.9, shade: false });
    }
    void s; const m = new THREE.Mesh(mergeSimple(geos), this.mat('scare', { color: 0xffffff, vertexColors: true, side: THREE.DoubleSide })); m.name = 'scarecrows'; this.group.add(m); return { mesh: m, cols };
  }
  _barrow(site, set) {
    const x = site.x, z = site.z, y = siteGroundY(site.id) ?? heightAt(x, z), cols = [];
    const geo = surfaceNets(barrowSDF, [-12, -1, -12], [12, 6, 13], 0.5, (px, py, pz, nx, ny, nz, ao) => {
      const stone = (Math.abs(px) < 3.4 && pz > 5.5 && py < 3.8) || (ny < 0.4 && Math.hypot(px, pz) < 3.8 && py < 3.5), t = 0.4 + 0.6 * ao, n = 0.9 + (vnoise(px * 2, pz * 2 + py, 4) - 0.5) * 0.25;
      return stone ? [0.74 * t * n, 0.69 * t * n, 0.58 * t * n] : [0.52 * t * n, 0.5 * t * n, 0.2 * t * n];
    });
    const g = new THREE.Group(); g.add(new THREE.Mesh(geo, this.propMat)); const fn = (wx, wy, wz) => barrowSDF(wx - x, wy - y, wz - z);
    this._col(set, cols, { kind: 'sdf', fn, min: [x - 12, y - 1, z - 12], max: [x + 12, y + 6, z + 13] });
    return { obj: g, cols, x, y, z };
  }
  _silo(site, set) {
    const x = site.x, z = site.z, y = siteGroundY(site.id) ?? heightAt(x, z), r = rng(12), geos = [], cols = [];
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * Math.PI * 2, h = 1.2 + 6.8 * Math.pow(r(), 1.7) * (0.35 + 0.65 * Math.max(0, Math.cos(a - 0.9))), rad = 5.2;
      const g = new THREE.BoxGeometry(1.5, h, 0.9, 1, 3, 1); g.rotateY(-a + Math.PI / 2); g.translate(Math.cos(a) * rad, h / 2 - 0.2, Math.sin(a) * rad); const gg = ni(g); gg.computeVertexNormals();
      this._paint(gg, new THREE.Color().setHSL(0.09, 0.18, 0.46 + r() * 0.12), 0.12); geos.push(gg);
      this._col(set, cols, { kind: 'obb', cx: x + Math.cos(a) * rad, cy: y + h / 2 - 0.2, cz: z + Math.sin(a) * rad, hx: 0.75, hy: h / 2, hz: 0.45, yaw: -a + Math.PI / 2 });
    }
    for (let k = 0; k < 9; k++) { const g = new THREE.IcosahedronGeometry(0.4 + r() * 0.5, 0); g.translate((r() - 0.5) * 12, 0.25, (r() - 0.5) * 12); const gg = ni(g); gg.computeVertexNormals(); this._paint(gg, new THREE.Color(0x8a7c60)); geos.push(gg); }
    const g = new THREE.Group(); const m = new THREE.Mesh(mergeSimple(geos), this.propMat); g.add(m); return { obj: g, cols, x, y, z };
  }
  _campProps(set) {
    const s = SITE.camp_zero, geos = [], cols = [], r = rng(8); const y = siteGroundY('camp_zero') ?? heightAt(s.x, s.z);
    const add = (g, x, yy, z, col, rot = 0) => { g.rotateY(rot); g.translate(x, yy, z); const gg = ni(g); gg.computeVertexNormals(); this._paint(gg, col, 0.1); geos.push(gg); };
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; add(new THREE.IcosahedronGeometry(0.2, 0), s.x + 3 + Math.cos(a) * 0.9, y + 0.12, s.z - 10 + Math.sin(a) * 0.9, new THREE.Color(0x7f786a)); }
    add(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 12), s.x + 3, y + 0.05, s.z - 10, new THREE.Color(0x2c2a26));
    for (const [dx, dz, rot] of [[-3, -9, 0.2], [-3.2, -7.7, 0.6]]) { add(new THREE.BoxGeometry(1.0, 0.6, 0.7), s.x + dx, y + 0.3, s.z + dz, new THREE.Color(0x7a5a34), rot); this._col(set, cols, { kind: 'obb', cx: s.x + dx, cy: y + 0.3, cz: s.z + dz, hx: 0.5, hy: 0.3, hz: 0.35, yaw: rot }); }
    add(new THREE.CylinderGeometry(0.32, 0.34, 0.9, 10), s.x - 5, y + 0.45, s.z - 8, new THREE.Color(0x6a4a28)); this._col(set, cols, { kind: 'cyl', x: s.x - 5, z: s.z - 8, r: 0.34, y0: y, y1: y + 0.9 });
    add(new THREE.CylinderGeometry(0.04, 0.05, 4.4, 6), s.x + 7, y + 2.2, s.z + 3, new THREE.Color(0x6a5030)); add(new THREE.BoxGeometry(1.5, 0.9, 0.02), s.x + 7.8, y + 3.8, s.z + 3, new THREE.Color(0xd8cdb0));
    void r; const m = new THREE.Mesh(mergeSimple(geos), this.propMat); m.name = 'camp_props'; this.group.add(m); return { mesh: m, cols };
  }

  /** Build everything. Returns when GLB probing is done (procedural stand-ins are used per missing asset). */
  async build(set) {
    const world = this.world; try { this._glyphs = await import('../arg/glyphs.js'); } catch (e) { this._glyphs = null; }
    let MON = {}; try { MON = (await import('../arg/puzzles.js')).MONOLITHS; } catch (e) { /* no inscriptions */ }
    const [gMono, gFall, gSign, gSkull, gRibs, gTent, gCairn] = await Promise.all(['sundial_monolith', 'sundial_monolith_fallen', 'yellow_sign_stone', 'chalk_giant_skull', 'giant_ribcage_arches', 'expedition_tent', 'stone_cairn_marker'].map((id) => this._glb(id)));
    this._gTent = gTent; this._gCairn = gCairn;
    const reg = (id, r, extra = {}) => { world.addLandmark(id, { x: r.x, y: r.y, z: r.z }, r.yaw || 0, 1, { colliders: r.cols, object: r.obj || r.mesh, ...extra }); };
    const put = (id, r, glb, fitH, shadow = true) => {
      let obj = r.obj; if (glb) { obj = this._fit(glb.clone(true), fitH); }
      obj.position.add(new THREE.Vector3(r.x, r.y, r.z)); obj.rotation.y = (r.yaw || 0) + (glb ? Math.PI : 0); /* finished GLBs face -Z; sites are authored for +Z fronts */ this.group.add(obj); obj.updateMatrixWorld(true); this._tag(obj, id); if (shadow) this._caster(obj); r.obj = obj; reg(id, r); this.objects.set(id, obj);
    };
    for (const s of SITES.filter((q) => q.kind === 'monolith')) {
      const ins = MON[s.monolith]?.inscription || null, r = this._monolith(s, !!s.hidden, this._glyphPlaque(ins, !!s.hidden), set); put(s.id, r, gMono, 14, true);
    }
    [[-188, 548, 0.5], [-330, -150, 2.1]].forEach(([fx, fz, fy], i) => { const r = this._fallenMonolith(fx, fz, fy, set); put('fallen_monolith_' + (i + 1), r, gFall, 4); });
    const skull = SITE.giant_skull, rs = this._skull(skull, set); put('giant_skull', rs, gSkull, 30, true);
    const ribs = SITE.ribcage_arches, rr = this._ribs(ribs, set); put('ribcage_arches', rr, gRibs, 20, true);
    const sign = SITE.yellow_sign_stone, ss = this._signStone(sign, set); put('yellow_sign_stone', ss, gSign, 1.3, true);
    const bar = SITE.windbreak_barrow, rb = this._barrow(bar, set); put('windbreak_barrow', rb, null, 0, true);
    const silo = SITE.silo_ruin, sr = this._silo(silo, set); put('silo_ruin', sr, null, 0, true);
    const tents = this._tents(TENTS, set); if (tents?.mesh) { this._tag(tents.mesh, 'tents'); this._caster(tents.mesh); world.addLandmark('tents', { x: SITE.camp_zero.x, z: SITE.camp_zero.z }, 0, 1, { colliders: tents.cols, object: tents.mesh }); }
    const cairns = this._cairns(set); this._tag(cairns.mesh, 'cairns'); this._caster(cairns.mesh); world.addLandmark('cairns', { x: SITE.cairn_row.x, z: SITE.cairn_row.z }, 0, 1, { colliders: cairns.cols, object: cairns.mesh });
    const sc = this._scarecrows(set); this._tag(sc.mesh, 'scarecrows'); this._caster(sc.mesh); world.addLandmark('scarecrow_field', { x: SITE.hanging_scarecrows.x, z: SITE.hanging_scarecrows.z }, 0, 1, { colliders: sc.cols, object: sc.mesh });
    const camp = this._campProps(set); this._tag(camp.mesh, 'camp'); this._caster(camp.mesh); world.addLandmark('camp_props', { x: SITE.camp_zero.x, z: SITE.camp_zero.z }, 0, 1, { colliders: camp.cols, object: camp.mesh });
    const hb = SITE.hollow_birch, hy = heightAt(hb.x, hb.z);
    this.veg?.addFeatureTree(hb.x, hy - 0.1, hb.z, 2.1, 0.7, 4, 2.1);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), new THREE.MeshBasicMaterial({ color: 0x050403 })); hole.scale.set(0.8, 1.5, 1); hole.position.set(hb.x + 0.5, hy + 1.3, hb.z + 0.46); hole.lookAt(hb.x + 4, hy + 1.3, hb.z + 4); this.group.add(hole);
    set.add({ kind: 'cyl', x: hb.x, z: hb.z, r: 0.72, y0: hy - 0.2, y1: hy + 25, shade: true });
    return this;
  }
}
