import * as THREE from 'three';
/** Particles, muzzle flash, impact light and the Saint shatter (Voronoi-partitioned shell chunks with simple physics). */
const dotTex = (stops) => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => r.addColorStop(o, col)); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const rnd = (a, b) => a + Math.random() * (b - a);

export function createFx({ scene, heightAt }) {
  const root = new THREE.Group(); root.name = 'fps_fx'; scene.add(root);
  // --- puffs (dust / smoke): pooled sprites
  const puffTex = dotTex([[0, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]);
  const puffs = []; for (let i = 0; i < 110; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; s.frustumCulled = false; root.add(s); puffs.push({ s, life: 0, max: 1, v: new THREE.Vector3(), g0: 1, grow: 1 }); }
  function puff(pos, col, size, life, vel, grow = 2.4, op = 0.6) {
    const p = puffs.find((q) => q.life <= 0); if (!p) return; p.life = p.max = life; p.s.visible = true; p.s.position.copy(pos); p.s.material.color.set(col); p.g0 = size; p.grow = grow; p.op = op; p.v.copy(vel); p.s.scale.setScalar(size);
  }
  // --- chips: instanced little rocks
  const NCH = 160, chipGeo = new THREE.TetrahedronGeometry(0.035), chipMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  const chipsM = new THREE.InstancedMesh(chipGeo, chipMat, NCH); chipsM.frustumCulled = false; chipsM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(chipsM);
  const chips = []; const hid = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < NCH; i++) { chips.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, sc: 1 }); chipsM.setMatrixAt(i, hid); chipsM.setColorAt(i, new THREE.Color(0xaaaaaa)); }
  let chipCur = 0; const col = new THREE.Color();
  function chipBurst(pos, normal, n, color, speed = 3.2, scale = 1) {
    for (let k = 0; k < n; k++) { const c = chips[chipCur]; const i = chipCur; chipCur = (chipCur + 1) % NCH;
      c.p.copy(pos); c.v.set(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.3, 1) * speed).addScaledVector(normal, speed * 0.7); c.w.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)); c.life = rnd(0.7, 1.5); c.sc = rnd(0.6, 1.8) * scale;
      col.set(color).offsetHSL(0, 0, rnd(-0.08, 0.08)); chipsM.setColorAt(i, col); }
    chipsM.instanceColor.needsUpdate = true;
  }
  // --- flash + impact lights (always present so shader programs never recompile)
  const impactLight = new THREE.PointLight(0xdfe8ff, 0, 9, 2); root.add(impactLight);
  const flashLight = new THREE.PointLight(0xffb868, 0, 7, 2); flashLight.castShadow = false; root.add(flashLight);
  // muzzle flash: a small sharp star + ring sprite and a core, ~50 ms, with a short point light (both on the muzzle). No volume, no cone.
  const starTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64);
    const spike = (a, len, w) => { g.save(); g.rotate(a); const gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.lineTo(-len, 0 - 0); g.closePath(); g.fill(); g.restore(); };
    for (let k = 0; k < 4; k++) spike(k * Math.PI / 2, 62, 3.2); for (let k = 0; k < 4; k++) spike(k * Math.PI / 2 + Math.PI / 4, 34, 2.2);
    g.lineWidth = 2.2; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(0, 0, 25, 0, 6.2832); g.stroke();
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 20); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 20, 0, 6.2832); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const flashGroup = new THREE.Group(); flashGroup.visible = false;
  const fm = new THREE.SpriteMaterial({
    map: starTex, color: new THREE.Color(2.2, 1.8, 1.2), transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    depthWrite: false, depthTest: false, fog: false, toneMapped: false,
  });
  const fcore = new THREE.SpriteMaterial({
    map: puffTex, color: new THREE.Color(3, 2.4, 1.6), transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    depthWrite: false, depthTest: false, fog: false, toneMapped: false,
  });
  const starS = new THREE.Sprite(fm), coreS = new THREE.Sprite(fcore); starS.frustumCulled = coreS.frustumCulled = false; starS.renderOrder = coreS.renderOrder = 50; flashGroup.add(starS, coreS);
  const vmFlashLight = new THREE.PointLight(0xffb868, 0, 1.4, 2); flashGroup.add(vmFlashLight);
  let flashT = 0, impactT = 0; const FLASH = 0.05;
  // --- shatter: closed, solid stone fragments (a randomly plane-clipped icosahedron per chunk), triplanar-textured with the statue's own albedo
  const chunks = [], stoneMats = new Map();
  const stoneMat = (src) => {
    let m = stoneMats.get(src); if (m) return m;
    m = new THREE.MeshStandardMaterial({ color: src?.color ? src.color.clone() : new THREE.Color(0xb9b3a4), map: src?.map || null, roughness: 0.93, metalness: 0, flatShading: true });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;').replace('#include <map_fragment>', `
#ifdef USE_MAP
{ vec3 tw = pow(abs(vON), vec3(4.0)); tw /= (tw.x + tw.y + tw.z + 1e-5); vec3 tp = vOP * 1.6 + vec3(0.31, 0.17, 0.53);
  vec4 tx = texture2D(map, fract(tp.zy)) * tw.x + texture2D(map, fract(tp.xz)) * tw.y + texture2D(map, fract(tp.xy)) * tw.z;
  float cut = smoothstep(0.55, 0.9, abs(dot(normalize(vON), vec3(0.0, 1.0, 0.0))));
  diffuseColor.rgb *= mix(tx.rgb, vec3(dot(tx.rgb, vec3(0.333))) * 1.05, 0.5) * mix(0.8, 0.9, cut); }
#endif`);
    };
    stoneMats.set(src, m); return m;
  };
  function chunkGeo(sx, sy, sz) {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, v = new THREE.Vector3();
    const s0 = rnd(0, 6.28), s1 = rnd(0, 6.28), s2 = rnd(0, 6.28);
    const planes = []; const np = 2 + ((Math.random() * 3) | 0); for (let k = 0; k < np; k++) planes.push({ n: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), d: rnd(0.45, 0.8) });
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      // Position-keyed rock jitter before clipping keeps shared corners welded so fragments stay closed
      const j = 1 + 0.14 * Math.sin(v.x * 4.7 + s0) * Math.cos(v.y * 5.3 + s1) + 0.08 * Math.sin(v.z * 6.1 + s2);
      v.multiplyScalar(j);
      for (const pl of planes) { const t = v.dot(pl.n) - pl.d; if (t > 0) v.addScaledVector(pl.n, -t); }
      p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
    }
    g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
  function dustBurst(c, size) {
    for (let i = 0; i < 16; i++) { const a = rnd(0, 6.283), r = rnd(0.1, 0.6) * size.x; puff(_pv.set(c.x + Math.cos(a) * r, c.y + rnd(-0.2, 0.9) * size.y, c.z + Math.sin(a) * r), i % 3 ? 0xcfc6b0 : 0xa59b86, rnd(0.5, 1.1), rnd(1.3, 2.4), new THREE.Vector3(Math.cos(a) * rnd(0.8, 2.2), rnd(0.2, 0.9), Math.sin(a) * rnd(0.8, 2.2)), rnd(2.6, 3.8), rnd(0.4, 0.6)); }
    const gy = heightAt(c.x, c.z); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283 + rnd(-0.2, 0.2); puff(_pv.set(c.x, gy + 0.1, c.z), 0xb8ab90, 0.45, rnd(1.4, 2.2), new THREE.Vector3(Math.cos(a) * rnd(2.2, 3.6), 0.15, Math.sin(a) * rnd(2.2, 3.6)), 3.4, 0.4); }
  }
  function shatter(rootObj, hit, n = 14) {
    rootObj.updateWorldMatrix(true, true);
    const box = new THREE.Box3(), v = new THREE.Vector3(); let srcMat = null, best = 0;
    rootObj.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return; let p = o;
      while (p && p !== rootObj.parent) { if (p.visible === false) return; if (p.parent?.isLOD && p.parent.levels[0]?.object !== p) return; p = p.parent; }
      const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i += 3) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); box.expandByPoint(v); }
      if (a.count > best) { const mt = Array.isArray(o.material) ? o.material[0] : o.material; if (mt?.map || mt?.color) { best = a.count; srcMat = mt; } }
    });
    if (box.isEmpty()) return 0;
    const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3()), mat = stoneMat(srcMat).clone(), base = size.y * 0.095, rr = Math.min(size.x, size.z) * 0.32;
    const mainN = Math.min(16, Math.max(10, n)), smallN = Math.max(4, Math.min(20 - mainN, 4));
    const groupMat = { mat, refs: mainN + smallN };
    for (let i = 0; i < mainN; i++) {
      const u = (i + rnd(0.1, 0.9)) / mainN, a = rnd(0, 6.283), r = rr * rnd(0.1, 1) * (u > 0.86 ? 0.45 : 1), big = (u > 0.84 && u < 0.97) ? 1.15 : 1;
      const s = base * rnd(0.75, 1.35) * big, g = chunkGeo(s * rnd(0.8, 1.3), s * rnd(0.7, 1.2), s * rnd(0.8, 1.3));
      const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.frustumCulled = false; mesh.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      mesh.position.set(ctr.x + Math.cos(a) * r, box.min.y + size.y * u, ctr.z + Math.sin(a) * r); root.add(mesh);
      const dir = mesh.position.clone().sub(hit); dir.y += 0.5; dir.normalize();
      chunks.push({ mesh, g, groupMat, v: dir.multiplyScalar(rnd(1.8, 4.2)).add(new THREE.Vector3(rnd(-1, 1), rnd(1, 3.2), rnd(-1, 1))), w: new THREE.Vector3(rnd(-7, 7), rnd(-7, 7), rnd(-7, 7)), r: Math.max(0.07, g.boundingSphere.radius * 0.5), t: 0, rest: 0, dust: 0 });
    }
    for (let i = 0; i < smallN; i++) { // small fragments (total 14-20)
      const g = chunkGeo(base * rnd(0.24, 0.45), base * rnd(0.24, 0.45), base * rnd(0.24, 0.45)), mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      mesh.position.set(ctr.x + rnd(-rr, rr), box.min.y + size.y * rnd(0.15, 0.9), ctr.z + rnd(-rr, rr)); root.add(mesh);
      chunks.push({ mesh, g, groupMat, v: mesh.position.clone().sub(hit).setY(0.8).normalize().multiplyScalar(rnd(3, 7)).add(new THREE.Vector3(rnd(-1, 1), rnd(1.5, 4), rnd(-1, 1))), w: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), r: 0.05, t: 0, rest: 0, dust: 0 });
    }
    dustBurst(ctr, size); return mainN + smallN;
  }

  // --- energy weapon: bolts, sparks, scorch decals, pink flash style
  const boltGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 6); boltGeo.rotateX(Math.PI / 2);
  const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.6, 3.8), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const hdr = new THREE.Color(4, 0.9, 2.6);
  const _zAxis = new THREE.Vector3(0, 0, 1);
  const bolts = []; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(boltGeo, boltMat); m.visible = false; m.frustumCulled = false; const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: hdr, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); gl.scale.setScalar(0.3); gl.visible = false; root.add(m, gl); bolts.push({ m, gl, on: false, a: new THREE.Vector3(), d: new THREE.Vector3(), D: 0, head: 0 }); }
  function bolt(a, b) { const t = bolts.find((x) => !x.on) || bolts[0]; t.on = true; t.a.copy(a); t.d.copy(b).sub(a); t.D = t.d.length(); t.d.normalize(); t.head = 0.3; t.m.visible = t.gl.visible = true; t.m.quaternion.setFromUnitVectors(_zAxis, t.d); }
  const sparks = []; for (let i = 0; i < 48; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: hdr, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); s.visible = false; s.frustumCulled = false; root.add(s); sparks.push({ s, life: 0, v: new THREE.Vector3() }); }
  function spark(pos, normal, n = 12, size = 0.07) { for (let k = 0; k < n; k++) { const p = sparks.find((q) => q.life <= 0); if (!p) return; p.life = p.max = rnd(0.15, 0.4); p.size = size * rnd(0.5, 1.2); p.s.visible = true; p.s.position.copy(pos); p.v.set(rnd(-1, 1), rnd(-0.3, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(1, 4.5)).addScaledVector(normal, 2); } }
  // ground marks: a small ragged scorch with a faint pink ember, draped over the terrain (every vertex sits on the height field), gone in ~2.6 s
  const markTex = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const blob = (g, x, y, r, col, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); };
  let seed = 7; const sr = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // fixed pattern, no edge ever reaches the canvas border
  const scTex = markTex((g) => { blob(g, 48, 48, 26, '14,9,7', 0.95); for (let i = 0; i < 34; i++) { const a = sr() * 6.283, r = 6 + sr() * 26; blob(g, 48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 3 + sr() * 8, '18,12,9', 0.35 + 0.35 * sr()); } });
  const emTex = markTex((g) => { blob(g, 48, 48, 13, '255,96,176', 0.75); for (let i = 0; i < 9; i++) { const a = sr() * 6.283, r = 4 + sr() * 15; blob(g, 48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 2 + sr() * 3, '255,150,190', 0.8); } });
  const SEG = 4, MARK_LIFE = 2.6;
  const scorches = []; for (let i = 0; i < 16; i++) {
    const g = new THREE.PlaneGeometry(1, 1, SEG, SEG);
    const mk = (map, extra) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true, ...extra })); m.visible = false; m.frustumCulled = false; root.add(m); return m; };
    scorches.push({ g, base: g.attributes.position.array.slice(), m: mk(scTex), e: mk(emTex, { blending: THREE.AdditiveBlending, toneMapped: false }), life: 0 });
  }
  let scCur = 0;
  function scorch(p, size = 0.24) {
    const s = scorches[scCur++ % scorches.length], a = Math.random() * 6.283, c = Math.cos(a), sn = Math.sin(a), k = size * rnd(0.85, 1.2), pos = s.g.attributes.position;
    for (let i = 0; i < pos.count; i++) { const u = s.base[i * 3] * k, v = s.base[i * 3 + 1] * k, x = p.x + u * c - v * sn, z = p.z - u * sn - v * c; pos.setXYZ(i, x, heightAt(x, z) + 0.02, z); }
    pos.needsUpdate = true; s.life = MARK_LIFE; s.m.visible = s.e.visible = true; s.m.material.opacity = 1; s.e.material.opacity = 1;
  }
  function energyStyle(on) { if (on) { fm.color.setRGB(2.6, 0.9, 1.7); fcore.color.setRGB(3.2, 1.6, 2.6); flashLight.color.set(0xff4fb0); vmFlashLight.color.set(0xff5cb8); } }
  function updateEnergy(dt) {
    for (const t of bolts) { if (!t.on) continue; t.head += 420 * dt; const hd = Math.min(t.head, t.D), tl = Math.max(0, t.head - 2.6); if (tl >= t.D) { t.on = false; t.m.visible = t.gl.visible = false; continue; }
      const len = Math.max(0.05, hd - tl); t.m.position.copy(t.a).addScaledVector(t.d, tl + len / 2); t.m.scale.set(1, 1, len); t.gl.position.copy(t.a).addScaledVector(t.d, hd); }
    for (const p of sparks) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.s.visible = false; continue; } p.v.y -= 7 * dt; p.s.position.addScaledVector(p.v, dt); p.s.scale.setScalar(p.size * (p.life / p.max)); }
    for (const s of scorches) { if (s.life <= 0) continue; s.life -= dt; s.m.material.opacity = Math.min(1, s.life / 1.2); s.e.material.opacity = Math.max(0, 1 - (MARK_LIFE - s.life) / 1.1); if (s.life <= 0) s.m.visible = s.e.visible = false; }
  }
  const _pv = new THREE.Vector3(), _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _sc = new THREE.Vector3();
  function update(dt) {
    if (dt <= 0) return; updateEnergy(dt);
    for (const p of puffs) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) { p.s.visible = false; continue; } const u = 1 - p.life / p.max; p.s.position.addScaledVector(p.v, dt); p.v.multiplyScalar(Math.exp(-1.6 * dt)); p.s.scale.setScalar(p.g0 * (1 + (p.grow - 1) * Math.sqrt(u))); p.s.material.opacity = p.op * (1 - u) * Math.min(1, u * 8 + 0.2); }
    for (let i = 0; i < NCH; i++) { const c = chips[i]; if (c.life <= 0) continue; c.life -= dt; if (c.life <= 0) { chipsM.setMatrixAt(i, hid); continue; }
      c.v.y -= 12 * dt; c.p.addScaledVector(c.v, dt); const gy = heightAt(c.p.x, c.p.z) + 0.02; if (c.p.y < gy) { c.p.y = gy; c.v.multiplyScalar(0.2); c.v.y = Math.abs(c.v.y) * 0.3; c.w.multiplyScalar(0.3); }
      c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt; _q.setFromEuler(c.r); const s = c.sc * Math.min(1, c.life * 3); _sc.setScalar(s); _m4.compose(c.p, _q, _sc); chipsM.setMatrixAt(i, _m4); }
    chipsM.instanceMatrix.needsUpdate = true;
    flashT = Math.max(0, flashT - dt); flashGroup.visible = flashT > 0; const fu = flashT / FLASH; flashLight.intensity = flashT > 0 ? 16 * fu : 0; vmFlashLight.intensity = flashT > 0 ? 0.35 * fu : 0;
    if (flashT > 0) { const sc = 0.085 * (0.65 + 0.7 * (1 - fu)) * (0.9 + Math.random() * 0.2); starS.scale.setScalar(sc * 1.55); coreS.scale.setScalar(sc * 0.42); fm.rotation = Math.random() * 1.5; fm.opacity = Math.min(1, fu * 1.6 + 0.15); }
    impactT = Math.max(0, impactT - dt); impactLight.intensity = impactT > 0 ? 30 * (impactT / 0.1) : 0;
    for (let i = chunks.length - 1; i >= 0; i--) { const c = chunks[i]; c.t += dt; const m = c.mesh;
      if (c.rest < 1) { c.v.y -= 12 * dt; m.position.addScaledVector(c.v, dt); m.rotation.x += c.w.x * dt; m.rotation.y += c.w.y * dt; m.rotation.z += c.w.z * dt;
        const gy = heightAt(m.position.x, m.position.z) + c.r * 0.7; if (m.position.y < gy) { m.position.y = gy; if (c.v.y < -1.2) { c.v.y *= -0.3; c.v.x *= 0.6; c.v.z *= 0.6; c.w.multiplyScalar(0.55); if (c.r > 0.08 && c.dust++ < 2) puff(_pv.set(m.position.x, gy, m.position.z), 0xcdbf9f, 0.45, 0.9, new THREE.Vector3(0, 0.4, 0), 2.5, 0.35); } else { c.v.set(0, 0, 0); c.w.multiplyScalar(0.8); if (c.w.length() < 0.3) { c.rest = 1; c.t0 = c.t; } } } }
      if (c.t > 4.0) { const f = Math.min(1, (c.t - 4.0) / 1.5); if (c.groupMat) { c.groupMat.mat.transparent = true; c.groupMat.mat.opacity = Math.max(0, 1 - f); } m.position.y -= dt * c.r * 1.2 * f; m.scale.setScalar(Math.max(0.01, 1 - f * f * 0.7)); if (f >= 1) { root.remove(m); c.g.dispose(); if (c.groupMat && --c.groupMat.refs <= 0) c.groupMat.mat.dispose(); chunks.splice(i, 1); } } }
  }
  return {
    root, puff, chipBurst, shatter, dustBurst, vmFlashLight, update, bolt, spark, scorch, energyStyle, flashGroup, chunks,
    /** Clear every transient (restart / retry). */
    reset() {
      for (const p of puffs) { p.life = 0; p.s.visible = false; } for (const p of sparks) { p.life = 0; p.s.visible = false; } for (const s of scorches) { s.life = 0; s.m.visible = s.e.visible = false; } for (const t of bolts) { t.on = false; t.m.visible = t.gl.visible = false; }
      for (let i = 0; i < NCH; i++) { chips[i].life = 0; chipsM.setMatrixAt(i, hid); } chipsM.instanceMatrix.needsUpdate = true;
      for (const c of chunks.splice(0)) { root.remove(c.mesh); c.g.dispose(); if (c.groupMat && --c.groupMat.refs <= 0) c.groupMat.mat.dispose(); }
    },
    muzzleFlash() { flashT = FLASH; }, impactFlash(pos, color = 0xdfe8ff) { impactLight.position.copy(pos); impactLight.color.set(color); impactT = 0.1; },
    get flashT() { return flashT; },
    setFlashLightPos(p) { flashLight.position.copy(p); },
  };
}

/**
 * Reload effects drawn in the viewmodel pass (so they are not hidden behind the gun). Each burst is a pure function of the
 * seconds since it started, so a frozen capture (?armr) shows exactly the same particles.
 */
export function createReloadFx(parent) {
  const tex = dotTex([[0, 'rgba(255,255,255,0.95)'], [0.45, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  const ringTex = dotTex([[0, 'rgba(255,255,255,0)'], [0.62, 'rgba(255,255,255,0)'], [0.82, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]);
  const glowMat = (map, color) => new THREE.SpriteMaterial({ map, color, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const make = (mat, n) => Array.from({ length: n }, () => { const s = new THREE.Sprite(mat.clone()); s.visible = false; s.frustumCulled = false; s.renderOrder = 40; parent.add(s); return s; });
  const vapour = make(new THREE.SpriteMaterial({ map: tex, color: 0x9a8e98, transparent: true, depthWrite: false }), 5);
  const sparks = make(glowMat(tex, new THREE.Color(4, 0.9, 2.4)), 10), ring = make(glowMat(tex, new THREE.Color(4, 0.7, 2.4)), 22), halo = make(glowMat(ringTex, new THREE.Color(3, 0.5, 1.8)), 1)[0];
  for (const s of [...ring, halo]) s.material.depthTest = false; // the hit is under the palm: show it anyway
  const off = (list) => { for (const s of list) s.visible = false; };
  const _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  return {
    /** vapour and a few sparks leaving the well: origin, unit direction (parent space), seconds since the eject */
    eject(o, dir, t) {
      vapour.forEach((s, i) => { const life = 0.34 + 0.2 * hash(i, 1), u = t / life; s.visible = t >= 0 && u < 1; if (!s.visible) return;
        _d.set(hash(i, 2) - 0.5, hash(i, 3) - 0.2, hash(i, 4) - 0.5).multiplyScalar(0.14).addScaledVector(dir, 0.16);
        s.position.copy(o).addScaledVector(_d, (1 - Math.exp(-4 * t)) / 4 * 1.6); s.scale.setScalar(0.014 + 0.05 * Math.sqrt(u)); s.material.opacity = 0.22 * (1 - u); });
      sparks.forEach((s, i) => { const life = 0.14 + 0.16 * hash(i, 5), u = t / life; s.visible = t >= 0 && u < 1; if (!s.visible) return;
        _d.set(hash(i, 6) - 0.5, hash(i, 7) - 0.5, hash(i, 8) - 0.5).normalize().multiplyScalar(0.22 + 0.3 * hash(i, 9)).addScaledVector(dir, 0.35);
        s.position.copy(o).addScaledVector(_d, t); s.position.y -= 0.9 * t * t; s.scale.setScalar(0.013 * (1 - u) + 0.003); });
    },
    /** the ring of sparks thrown off the well by the slam; dir = the well's axis, t = seconds since the slam */
    slam(o, dir, t) {
      _a.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize(); _b.crossVectors(dir, _a);
      ring.forEach((s, i) => { const life = 0.11 + 0.09 * hash(i, 11), u = t / life; s.visible = t >= 0 && u < 1; if (!s.visible) return;
        const a = i / ring.length * 6.2832 + 0.2 * hash(i, 12), r = 0.035 + (0.34 + 0.3 * hash(i, 13)) * (1 - Math.exp(-9 * t)) / 9 * 2;
        s.position.copy(o).addScaledVector(_a, Math.cos(a) * r).addScaledVector(_b, Math.sin(a) * r); s.scale.setScalar(0.008 * (1 - u) + 0.002); });
      const u = t / 0.16; halo.visible = t >= 0 && u < 1; if (halo.visible) { halo.position.copy(o); halo.scale.setScalar(0.04 + 0.11 * Math.sqrt(u)); halo.material.opacity = 0.28 * (1 - u); }
    },
    off() { off(vapour); off(sparks); off(ring); halo.visible = false; },
  };
}
