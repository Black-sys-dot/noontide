import * as THREE from 'three';

/**
 * Pooled combat VFX. Everything is preallocated; no per-frame allocation.
 *   particles : one Points draw call (normal + additive via premultiplied alpha), 640 max
 *   tracers   : one mesh, 24 camera-facing ribbons
 *   decals    : one InstancedMesh ring buffer (80)
 *   flash     : crossed additive quads + a persistent PointLight (intensity pulsed; light count never changes)
 */
const PART_VERT = `
attribute float aSize; attribute vec4 aColor; attribute float aAdd;
varying vec4 vC; varying float vAdd; uniform float uHalfH;
void main(){ vC = aColor; vAdd = aAdd; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
  gl_PointSize = min(220.0, aSize * projectionMatrix[1][1] * uHalfH / max(0.05, -mv.z)); }`;
const PART_FRAG = `
varying vec4 vC; varying float vAdd;
void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d) * 4.0; if (r > 1.0) discard; float a = (1.0 - r); a *= a;
  float al = vC.a * a; gl_FragColor = vec4(vC.rgb * al, al * (1.0 - vAdd)); }`;
const TR_VERT = `
attribute vec3 aA; attribute vec3 aB; attribute vec2 aQ; attribute vec4 aCol; varying vec4 vC; varying float vT;
void main(){ vec3 a = (viewMatrix * vec4(aA,1.0)).xyz, b = (viewMatrix * vec4(aB,1.0)).xyz; vec3 p = mix(a,b,aQ.x);
  vec3 d = normalize(b - a + vec3(1e-5)); vec3 side = normalize(cross(d, normalize(p) + vec3(1e-5)));
  float w = max(0.018, -p.z * 0.0013) * mix(0.35, 1.0, aQ.x); p += side * aQ.y * w;
  gl_Position = projectionMatrix * vec4(p,1.0); vC = aCol; vT = aQ.x; }`;
const TR_FRAG = `varying vec4 vC; varying float vT; void main(){ float a = vC.a * (0.15 + 0.85 * vT); gl_FragColor = vec4(vC.rgb * a, 0.0); }`;

function softTex(inner = 0.2) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 32 * inner, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function decalTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.clearRect(0, 0, 64, 64);
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.65)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832, r = 24 + ((i * 7919) % 9) * 0.9; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2; for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createEffects(ctx) {
  const { scene, renderer, camera } = ctx;
  const group = new THREE.Group(); group.name = 'combat_fx'; scene.add(group);
  let qualityMul = 1;

  // ---------------- particles
  const N = 640;
  const P = {
    x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
    life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), drag: new Float32Array(N), grav: new Float32Array(N),
    r: new Float32Array(N), g: new Float32Array(N), b: new Float32Array(N), a: new Float32Array(N), add: new Float32Array(N), fade: new Float32Array(N),
  };
  const gPos = new Float32Array(N * 3), gSize = new Float32Array(N), gCol = new Float32Array(N * 4), gAdd = new Float32Array(N);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(gPos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aSize', new THREE.BufferAttribute(gSize, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aColor', new THREE.BufferAttribute(gCol, 4).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aAdd', new THREE.BufferAttribute(gAdd, 1).setUsage(THREE.DynamicDrawUsage));
  const pmat = new THREE.ShaderMaterial({ vertexShader: PART_VERT, fragmentShader: PART_FRAG, uniforms: { uHalfH: { value: 540 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const points = new THREE.Points(pg, pmat); points.frustumCulled = false; points.renderOrder = 6; group.add(points);
  let cursor = 0, alive = 0;
  function emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, add, drag = 2, grav = 0) {
    const i = cursor; cursor = (cursor + 1) % N;
    P.x[i] = x; P.y[i] = y; P.z[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz; P.life[i] = life; P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1;
    P.r[i] = r; P.g[i] = g; P.b[i] = b; P.a[i] = a; P.add[i] = add; P.drag[i] = drag; P.grav[i] = grav;
  }
  const rnd = () => Math.random(), sr = () => Math.random() * 2 - 1;
  const _c = new THREE.Color();
  const tint = (hex) => _c.set(hex);

  // ---------------- tracers
  const T = 24, tracers = [];
  const tg = new THREE.BufferGeometry();
  const tA = new Float32Array(T * 4 * 3), tB = new Float32Array(T * 4 * 3), tQ = new Float32Array(T * 4 * 2), tC = new Float32Array(T * 4 * 4), tIdx = new Uint16Array(T * 6);
  for (let i = 0; i < T; i++) {
    const v = i * 4; const q = [[0, -1], [0, 1], [1, 1], [1, -1]]; for (let k = 0; k < 4; k++) { tQ[(v + k) * 2] = q[k][0]; tQ[(v + k) * 2 + 1] = q[k][1]; }
    tIdx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6); tracers.push({ life: 0, max: 0.2, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, speed: 500, len: 14, age: 0, r: 1, g: 1, b: 1, dist: 0, dx: 0, dy: 0, dz: 0 });
  }
  tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(T * 4 * 3), 3));
  tg.setAttribute('aA', new THREE.BufferAttribute(tA, 3).setUsage(THREE.DynamicDrawUsage)); tg.setAttribute('aB', new THREE.BufferAttribute(tB, 3).setUsage(THREE.DynamicDrawUsage));
  tg.setAttribute('aQ', new THREE.BufferAttribute(tQ, 2)); tg.setAttribute('aCol', new THREE.BufferAttribute(tC, 4).setUsage(THREE.DynamicDrawUsage)); tg.setIndex(new THREE.BufferAttribute(tIdx, 1));
  const tmesh = new THREE.Mesh(tg, new THREE.ShaderMaterial({ vertexShader: TR_VERT, fragmentShader: TR_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  tmesh.frustumCulled = false; tmesh.renderOrder = 7; group.add(tmesh); let tCur = 0;

  // ---------------- decals
  const DN = 80; const dtex = decalTex();
  const dmesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: true }), DN);
  dmesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); dmesh.count = 0; dmesh.frustumCulled = false; dmesh.renderOrder = 2; group.add(dmesh);
  dmesh.setColorAt(0, _c.set(0xffffff)); let dCur = 0, dCount = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

  // ---------------- muzzle flash
  const flashMat = new THREE.MeshBasicMaterial({ map: softTex(0.05), color: 0xffd08a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const flash = new THREE.Group(); flash.visible = false; flash.renderOrder = 8;
  const fq1 = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.18), flashMat), fq2 = fq1.clone(); fq2.rotation.z = Math.PI / 2; const fq3 = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), flashMat);
  fq1.position.z = fq2.position.z = 0.12; fq1.rotation.y = fq2.rotation.y = Math.PI / 2; fq3.position.z = 0.02; flash.add(fq1, fq2, fq3); group.add(flash);
  // planes lie in YZ after rotation: fq1/fq2 are long along Z (barrel direction)
  const light = new THREE.PointLight(0xffc878, 0, 16, 2); light.castShadow = false; group.add(light);
  let flashT = 0, flashMax = 0.06, lightPeak = 0;

  const api = {
    group,
    setQuality(settings) { qualityMul = settings?.grass != null ? (settings.grass < 0.3 ? 0.5 : settings.grass < 0.7 ? 0.75 : 1) : 1; },
    /** worldPos + unit dir, colour hex, size scale, power for light */
    muzzleFlash(pos, dir, hex = 0xffd08a, scale = 1, power = 1) {
      flash.position.copy(pos); _p.copy(pos).add(dir); flash.lookAt(_p); flash.scale.setScalar(scale * (0.85 + rnd() * 0.3)); flash.rotation.z += rnd() * 6.28;
      flashMat.color.set(hex); flash.visible = true; flashT = flashMax = 0.05 + 0.02 * scale; light.color.set(hex); light.position.copy(pos).addScaledVector(dir, 0.3); lightPeak = 38 * power;
    },
    muzzleSmoke(pos, dir, n = 5, cyan = false) {
      n = Math.ceil(n * qualityMul);
      for (let i = 0; i < n; i++) emit(pos.x + dir.x * 0.05, pos.y + dir.y * 0.05, pos.z + dir.z * 0.05, dir.x * (1.2 + rnd() * 2.5) + sr() * 0.25, dir.y * 1.5 + 0.45 + rnd() * 0.5, dir.z * (1.2 + rnd() * 2.5) + sr() * 0.25,
        1.0 + rnd() * 0.9, 0.05, 0.28 + rnd() * 0.2, 0.86, 0.86, 0.82, 0.32, 0, 1.8, -0.05);
      if (cyan) for (let i = 0; i < 6; i++) emit(pos.x, pos.y, pos.z, dir.x * (2 + rnd() * 5) + sr(), dir.y * 3 + sr(), dir.z * (2 + rnd() * 5) + sr(), 0.35 + rnd() * 0.3, 0.05, 0.01, 0.3, 1.0, 0.92, 0.9, 1, 3, 0);
      else for (let i = 0; i < 3; i++) emit(pos.x, pos.y, pos.z, dir.x * (3 + rnd() * 6) + sr() * 0.8, dir.y * 3 + sr() * 0.8, dir.z * (3 + rnd() * 6) + sr() * 0.8, 0.14 + rnd() * 0.1, 0.03, 0.005, 1.0, 0.78, 0.35, 1, 1, 4, 0);
    },
    /** surface: 'soil'|'chalk'|'stone'|'wood'|'ash' (monster/phantom: pale motes, never gore) */
    impact(pt, nrm, surface = 'soil', big = 1) {
      const k = Math.ceil((surface === 'ash' ? 6 : 7) * qualityMul * big);
      let r = 0.72, g = 0.6, b = 0.4, ar = 0.55, sp = 2.4;
      if (surface === 'chalk') { r = 0.95; g = 0.94; b = 0.88; ar = 0.7; sp = 3; } else if (surface === 'stone') { r = 0.78; g = 0.74; b = 0.66; ar = 0.5; } else if (surface === 'wood') { r = 0.6; g = 0.45; b = 0.3; } else if (surface === 'ash') { r = 0.88; g = 0.9; b = 0.92; ar = 0.45; sp = 1.8; }
      for (let i = 0; i < k; i++) emit(pt.x + nrm.x * 0.04, pt.y + nrm.y * 0.04, pt.z + nrm.z * 0.04, nrm.x * sp * (0.4 + rnd()) + sr() * 1.2, nrm.y * sp * (0.4 + rnd()) + 0.6 + rnd() * 0.8, nrm.z * sp * (0.4 + rnd()) + sr() * 1.2,
        0.5 + rnd() * 0.7, 0.08, 0.35 + rnd() * 0.3, r, g, b, ar, 0, 2.6, -0.4);
      const f = Math.ceil(5 * qualityMul * big); for (let i = 0; i < f; i++) emit(pt.x, pt.y, pt.z, nrm.x * 4 * rnd() + sr() * 2.5, nrm.y * 4 * rnd() + 1.5 + rnd() * 2, nrm.z * 4 * rnd() + sr() * 2.5, 0.35 + rnd() * 0.35, 0.03, 0.02, r * 0.8, g * 0.8, b * 0.8, 1, 0, 0.6, 9);
      if (surface === 'stone') for (let i = 0; i < 4; i++) emit(pt.x, pt.y, pt.z, nrm.x * 5 + sr() * 4, nrm.y * 5 + rnd() * 3, nrm.z * 5 + sr() * 4, 0.16 + rnd() * 0.12, 0.03, 0.005, 1, 0.85, 0.5, 1, 1, 1.5, 9);
      if (surface === 'ash') for (let i = 0; i < 4; i++) emit(pt.x, pt.y, pt.z, sr() * 0.5, 0.4 + rnd() * 0.8, sr() * 0.5, 0.9 + rnd() * 0.6, 0.05, 0.02, 0.9, 0.95, 1, 0.9, 1, 1.2, 0.2);
    },
    runeBurst(pt, n = 10) { for (let i = 0; i < n; i++) emit(pt.x, pt.y, pt.z, sr() * 2.5, sr() * 2.5 + 0.5, sr() * 2.5, 0.5 + rnd() * 0.5, 0.07, 0.01, 0.3, 0.88, 0.82, 1, 1, 2.4, 0); },
    darkPuff(pt, n = 16, spread = 4) { for (let i = 0; i < n; i++) emit(pt.x + sr() * 0.3, pt.y + 0.2 + rnd() * 0.3, pt.z + sr() * 0.3, sr() * spread, rnd() * 1.6, sr() * spread, 1.0 + rnd() * 1.2, 0.3, 1.6 + rnd(), 0.06, 0.2, 0.25, 0.5, 0, 2.2, -0.1); },
    mote(x, y, z, hex = 0x4ce0d2, life = 1.2) { tint(hex); emit(x, y, z, sr() * 0.2, 0.2 + rnd() * 0.3, sr() * 0.2, life, 0.06, 0.02, _c.r, _c.g, _c.b, 0.9, 1, 0.5, 0); },
    spark(x, y, z, vx, vy, vz, life = 0.3) { emit(x, y, z, vx, vy, vz, life, 0.04, 0.01, 1, 0.8, 0.4, 1, 1, 0.8, 4); },
    tracer(a, b, hex = '#ffd89a', speed = 520, len = 14) {
      const t = tracers[tCur]; tCur = (tCur + 1) % T; tint(hex);
      t.ax = a.x; t.ay = a.y; t.az = a.z; t.bx = b.x; t.by = b.y; t.bz = b.z; t.dist = a.distanceTo(b); t.dx = (b.x - a.x) / (t.dist || 1); t.dy = (b.y - a.y) / (t.dist || 1); t.dz = (b.z - a.z) / (t.dist || 1);
      t.speed = speed; t.len = len; t.age = 0; t.life = t.dist / speed + 0.08; t.r = _c.r; t.g = _c.g; t.b = _c.b;
    },
    /** kind: 'soil'|'chalk'|'stone'|'wood' */
    decal(pt, nrm, kind = 'soil', size = 0.16) {
      const i = dCur; dCur = (dCur + 1) % DN; dCount = Math.min(DN, dCount + 1); dmesh.count = dCount;
      _q.setFromUnitVectors(_z, nrm); _q2.setFromAxisAngle(_z, rnd() * 6.283); _q.multiply(_q2);
      const s = size * (0.8 + rnd() * 0.5); _s.set(s, s, 1); _p.copy(pt).addScaledVector(nrm, 0.012); _m.compose(_p, _q, _s); dmesh.setMatrixAt(i, _m);
      _c.set(kind === 'chalk' ? 0x9c9889 : kind === 'stone' ? 0xe6dfc8 : kind === 'wood' ? 0x2a1d12 : 0x2c2418); dmesh.setColorAt(i, _c);
      dmesh.instanceMatrix.needsUpdate = true; if (dmesh.instanceColor) dmesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      pmat.uniforms.uHalfH.value = renderer.domElement.height * 0.5;
      // particles
      let any = false;
      for (let i = 0; i < N; i++) {
        const l = P.life[i];
        if (l <= 0) { if (gSize[i] !== 0) { gSize[i] = 0; gCol[i * 4 + 3] = 0; any = true; } continue; }
        any = true; P.life[i] = l - dt; const u = 1 - Math.max(0, P.life[i]) / P.max[i];
        const dr = Math.exp(-P.drag[i] * dt); P.vx[i] *= dr; P.vz[i] *= dr; P.vy[i] = P.vy[i] * dr - P.grav[i] * dt; // grav>0 falls, grav<0 rises
        P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
        gPos[i * 3] = P.x[i]; gPos[i * 3 + 1] = P.y[i]; gPos[i * 3 + 2] = P.z[i];
        gSize[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * u;
        const fade = u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88;
        gCol[i * 4] = P.r[i]; gCol[i * 4 + 1] = P.g[i]; gCol[i * 4 + 2] = P.b[i]; gCol[i * 4 + 3] = P.a[i] * fade; gAdd[i] = P.add[i];
      }
      if (any) { pg.attributes.position.needsUpdate = pg.attributes.aSize.needsUpdate = pg.attributes.aColor.needsUpdate = pg.attributes.aAdd.needsUpdate = true; }
      // tracers
      for (let i = 0; i < T; i++) {
        const t = tracers[i], v = i * 4; if (t.life <= 0) { if (tC[v * 4 + 3] !== 0) { for (let k = 0; k < 4; k++) tC[(v + k) * 4 + 3] = 0; tg.attributes.aCol.needsUpdate = true; } continue; }
        t.age += dt; t.life -= dt;
        const head = Math.min(t.dist, t.speed * t.age), tail = Math.max(0, head - t.len), fade = Math.max(0, Math.min(1, t.life / 0.08));
        const ax = t.ax + t.dx * tail, ay = t.ay + t.dy * tail, az = t.az + t.dz * tail, bx = t.ax + t.dx * head, by = t.ay + t.dy * head, bz = t.az + t.dz * head;
        for (let k = 0; k < 4; k++) { const o = (v + k) * 3; tA[o] = ax; tA[o + 1] = ay; tA[o + 2] = az; tB[o] = bx; tB[o + 1] = by; tB[o + 2] = bz; const c = (v + k) * 4; tC[c] = t.r; tC[c + 1] = t.g; tC[c + 2] = t.b; tC[c + 3] = fade; }
        tg.attributes.aA.needsUpdate = tg.attributes.aB.needsUpdate = tg.attributes.aCol.needsUpdate = true;
      }
      // flash
      if (flashT > 0) { flashT -= dt; const u = Math.max(0, flashT / flashMax); flashMat.opacity = u; light.intensity = lightPeak * u * u; if (flashT <= 0) { flash.visible = false; light.intensity = 0; } }
    },
    dispose() { group.removeFromParent(); pg.dispose(); pmat.dispose(); tg.dispose(); dmesh.dispose(); dtex.dispose(); },
  };
  return api;
}
