/**
 * The reload's light show, drawn in the viewmodel pass (vm space = camera space, the eye at the origin). Everything is a pure
 * function of the reload time, so a frozen or filmed moment always looks the same. All geometry, materials and textures are
 * made once, here; a frame only writes into them. Neon pink with white-hot cores; nothing is left at rest.
 *
 * update(c): c = { variant, t, k (1, less while an interrupt fades), V, gun (Matrix4: the gun node's frame now),
 *   gunAt(t, out), cell (Vector3, the fresh cell now), grip / mouthDir (the mouth of the well now), spentAt(tau, out), px (viewport height) }
 */
import * as THREE from 'three';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (i, k = 0) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const BACK = 1.3; // how far behind its source the slam's flash and ring stand, so the hands cover them
export const SPENT_BURST = 0.28; // seconds after the eject at which the spent cell comes apart

// gun-node space
const P_BODY = [0, 0.03, -0.05], P_GRIP = [0, 0, 0.005], P_CORE = [0, 0.04, -0.06], P_MID = [0, 0.05, -0.02];
const MUZZLE = [0, 0.05, -0.188], TAIL = [0, 0.045, 0.078], EMBLEM = [0.034, 0.055, 0.007];
const SKIN = [MUZZLE, [0, 0.078, -0.12], [0.027, 0.05, -0.09], [-0.027, 0.05, -0.09], [0, 0.092, -0.03], EMBLEM, [-0.034, 0.055, 0.007], [0, 0.08, 0.06], TAIL, [0, -0.008, -0.07], [0.02, -0.035, 0.025], [-0.02, -0.035, 0.025]];
const VENTS = [[0.027, 0.062, -0.1], [-0.027, 0.062, -0.1], [0, 0.092, 0.035]];

const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true, depthWrite: false, fog: false, toneMapped: false };

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const radial = (stops) => canvasTex(128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); for (const [o, col] of stops) r.addColorStop(o, col); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });

/** the cat of the emblem, drawn from the emblem's own triangles (side view), with both eyes open or the right one winking */
function catTex(emblems, wink) {
  const tris = [], box = new THREE.Box2().makeEmpty(), v = new THREE.Vector2();
  for (const m of emblems) {
    const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2;
      if (p.getX(a) > 0) continue; // one side of the gun
      const t = [p.getZ(a), p.getY(a), p.getZ(b), p.getY(b), p.getZ(c), p.getY(c)]; tris.push(t);
      for (let k = 0; k < 6; k += 2) box.expandByPoint(v.set(t[k], t[k + 1]));
    }
  }
  return canvasTex(512, (g, S) => {
    if (!tris.length) return;
    const w = box.max.x - box.min.x, h = box.max.y - box.min.y, k = S * 0.82 / Math.max(w, h), cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2;
    const path = () => {
      g.beginPath();
      for (const t of tris) {
        const mx = (t[0] + t[2] + t[4]) / 3 - cx, my = (t[1] + t[3] + t[5]) / 3 - cy;
        if (wink && mx > 0.12 * w && mx < 0.34 * w && my > -0.14 * h && my < 0.2 * h) continue; // the eye that shuts
        g.moveTo(S / 2 + (t[0] - cx) * k, S / 2 - (t[1] - cy) * k); g.lineTo(S / 2 + (t[2] - cx) * k, S / 2 - (t[3] - cy) * k); g.lineTo(S / 2 + (t[4] - cx) * k, S / 2 - (t[5] - cy) * k); g.closePath();
      }
    };
    const back = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.45); back.addColorStop(0, 'rgba(30,0,22,0.8)'); back.addColorStop(0.7, 'rgba(30,0,22,0.6)'); back.addColorStop(1, 'rgba(30,0,22,0)');
    g.save(); g.translate(S / 2, S / 2); g.scale(1, h / w * 1.05); g.translate(-S / 2, -S / 2); g.fillStyle = back; g.fillRect(0, -S / 2, S, S * 2); g.restore();
    const pass = (col, blur, line) => { g.shadowColor = '#ff2a8d'; g.shadowBlur = blur; g.fillStyle = col; g.strokeStyle = col; g.lineWidth = line; g.lineJoin = 'round'; path(); if (line) g.stroke(); g.fill(); };
    pass('#ff3d97', 18, 4); g.shadowBlur = 0; g.fillStyle = '#ff9fd0'; path(); g.fill();
    if (wink) { g.strokeStyle = '#ffe6f4'; g.shadowColor = '#ff2a8d'; g.shadowBlur = 16; g.lineWidth = 13; g.lineCap = 'round'; const x = S / 2 + 0.23 * w * k, y = S / 2 - 0.02 * h * k; g.beginPath(); g.moveTo(x - 24, y + 8); g.quadraticCurveTo(x, y - 24, x + 24, y + 8); g.stroke(); }
  });
}

export function createReloadVfx(parent, emblems) {
  const root = new THREE.Group(); root.name = 'reload_vfx'; root.visible = false; parent.add(root);

  // ---- particles: one draw call for every spark and ember
  const NP = 200, pPos = new Float32Array(NP * 3), pCol = new Float32Array(NP * 4), pSize = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('pcol', new THREE.BufferAttribute(pCol, 4).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('psize', new THREE.BufferAttribute(pSize, 1).setUsage(THREE.DynamicDrawUsage));
  pGeo.boundingBox = new THREE.Box3(); pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  const uPx = { value: 1000 };
  const points = new THREE.Points(pGeo, new THREE.ShaderMaterial({ ...ADD, uniforms: { uPx },
    vertexShader: 'attribute vec4 pcol; attribute float psize; uniform float uPx; varying vec4 vC; void main(){ vC = pcol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.5, psize * uPx * projectionMatrix[1][1] * 0.5 / -mv.z); }',
    fragmentShader: 'varying vec4 vC; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float a = (1.0 - r) * (1.0 - r); vec3 c = mix(vC.rgb, vec3(2.4), smoothstep(0.45, 0.0, r) * 0.6); gl_FragColor = vec4(c * a * vC.a * 1.6, 0.0); }' }));
  points.frustumCulled = false; points.renderOrder = 44; root.add(points);
  let np = 0;
  const spark = (x, y, z, r, g, b, a, size) => {
    if (np >= NP || a <= 0.003) return; const i = np++; pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pCol[i * 4] = r; pCol[i * 4 + 1] = g; pCol[i * 4 + 2] = b; pCol[i * 4 + 3] = a; pSize[i] = size;
  };

  // ---- ribbons (light trails and lightning): one mesh; 5 vertices across: edge, neon, white-hot, neon, edge
  const NR = 14, NL = 20, NA = 5, rPos = new Float32Array(NR * NL * NA * 3), rCol = new Float32Array(NR * NL * NA * 3), rIdx = [];
  for (let r = 0; r < NR; r++) for (let i = 0; i < NL - 1; i++) for (let e = 0; e < NA - 1; e++) { const a = (r * NL + i) * NA + e; rIdx.push(a, a + 1, a + NA, a + 1, a + NA + 1, a + NA); }
  const rGeo = new THREE.BufferGeometry(); rGeo.setIndex(rIdx);
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3).setUsage(THREE.DynamicDrawUsage)); rGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3).setUsage(THREE.DynamicDrawUsage));
  rGeo.boundingBox = new THREE.Box3(); rGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  const ribbons = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ ...ADD, vertexColors: true, side: THREE.DoubleSide }));
  ribbons.frustumCulled = false; ribbons.renderOrder = 43; root.add(ribbons);
  const line = new Float32Array(NL * 3), gainA = new Float32Array(NL); let nr = 0;
  const _s = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
  /** turn the polyline in `line` (n points, gains in gainA) into the next ribbon, facing the eye */
  function ribbon(n, width) {
    if (nr >= NR) return; const r = nr++;
    for (let i = 0; i < NL; i++) {
      const j = Math.min(i, n - 1), a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1);
      _p.fromArray(line, j * 3); _d.set(line[b * 3] - line[a * 3], line[b * 3 + 1] - line[a * 3 + 1], line[b * 3 + 2] - line[a * 3 + 2]);
      _s.crossVectors(_d, _p).normalize(); const w = width * -_p.z, g = i < n ? gainA[j] : 0;
      for (let e = 0; e < NA; e++) {
        const at = ((r * NL + i) * NA + e) * 3, o = (e - 2) * 0.5 * w * (0.35 + 0.65 * Math.min(1, g));
        rPos[at] = _p.x + _s.x * o; rPos[at + 1] = _p.y + _s.y * o; rPos[at + 2] = _p.z + _s.z * o;
        const c = e === 2 ? 1 : e === 1 || e === 3 ? 0.55 : 0;
        rCol[at] = g * c * (e === 2 ? 2.6 : 2.6); rCol[at + 1] = g * c * (e === 2 ? 0.9 : 0.05); rCol[at + 2] = g * c * (e === 2 ? 1.7 : 0.9);
      }
    }
  }
  /** a branching arc from a to b; seed changes make it jump */
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _f = new THREE.Vector3();
  function arc(a, b, seed, amp, gain, width, branch) {
    _u.subVectors(b, a); const len = _u.length(); if (len < 1e-4 || gain <= 0.01) return;
    _v.crossVectors(_u, a).normalize(); _f.crossVectors(_v, _u).normalize();
    const n = 11;
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1), env = Math.sin(Math.PI * s), o1 = (hash(seed, i) - 0.5) * 2 * amp * len * env, o2 = (hash(seed + 7, i) - 0.5) * amp * len * env;
      line[i * 3] = a.x + _u.x * s + _v.x * o1 + _f.x * o2; line[i * 3 + 1] = a.y + _u.y * s + _v.y * o1 + _f.y * o2; line[i * 3 + 2] = a.z + _u.z * s + _v.z * o1 + _f.z * o2;
      gainA[i] = gain;
    }
    ribbon(n, width);
    if (!branch) return;
    const at = 3 + Math.floor(hash(seed, 31) * 5);
    _a.fromArray(line, at * 3);
    _b.copy(_a).addScaledVector(_u, 0.28).addScaledVector(_v, (hash(seed, 32) - 0.5) * len * 0.8).addScaledVector(_f, (hash(seed, 33) - 0.5) * len * 0.4);
    for (let i = 0; i < 6; i++) { const s = i / 5, o = (hash(seed + 3, i) - 0.5) * 0.12 * len * (i ? 1 : 0); line[i * 3] = _a.x + (_b.x - _a.x) * s + _v.x * o; line[i * 3 + 1] = _a.y + (_b.y - _a.y) * s + _v.y * o; line[i * 3 + 2] = _a.z + (_b.z - _a.z) * s + _v.z * o; gainA[i] = gain * (1 - 0.8 * s); }
    ribbon(6, width * 0.6);
  }

  // ---- sprites: glows, the flash, the shock ring, smoke, the cat
  const glowTex = radial([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [0.6, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']]);
  const ringTex = radial([[0, 'rgba(255,255,255,0)'], [0.66, 'rgba(255,255,255,0)'], [0.82, 'rgba(255,255,255,1)'], [0.9, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]);
  const slamTex = radial([[0, 'rgba(255,255,255,0)'], [0.75, 'rgba(255,255,255,0)'], [0.83, 'rgba(255,255,255,1)'], [0.91, 'rgba(255,255,255,0.3)'], [0.97, 'rgba(255,255,255,0)']]);
  const sprite = (map, add, order, depthTest = true) => {
    const m = new THREE.SpriteMaterial(add ? { map, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true, depthWrite: false, depthTest, fog: false, toneMapped: false } : { map, transparent: true, depthWrite: false, fog: false });
    const s = new THREE.Sprite(m); s.frustumCulled = false; s.visible = false; s.renderOrder = order; root.add(s); return s;
  };
  const show = (s, pos, size, r, g, b, a) => { s.visible = a > 0.004 && size > 0; if (!s.visible) return; s.position.copy(pos); s.scale.setScalar(size); s.material.color.setRGB(r, g, b); s.material.opacity = Math.min(1, a); };
  const gunGlow = sprite(glowTex, true, 30), cellGlow = sprite(glowTex, true, 30), flash = sprite(glowTex, true, 45), ring = sprite(slamTex, true, 45), catchRing = sprite(ringTex, true, 45, false), snapRing = sprite(ringTex, true, 45, false), burstGlow = sprite(glowTex, true, 41), muzzleGlow = sprite(glowTex, true, 41);
  const smoke = Array.from({ length: 5 }, () => sprite(glowTex, false, 39)), vapour = Array.from({ length: 9 }, () => sprite(glowTex, false, 39));
  const cats = [catTex(emblems, false), catTex(emblems, true)];
  const cat = sprite(cats[0], false, 46), catHalo = sprite(glowTex, true, 45); cat.material.depthTest = false; cat.material.toneMapped = false;

  const _g = new THREE.Matrix4(), _h = new THREE.Matrix4(), _q = new THREE.Vector3(), _c = new THREE.Vector3(), _o = new THREE.Vector3(), _m = new THREE.Vector3(), _e = new THREE.Vector3();
  const onGun = (M, p, out) => out.fromArray(p).applyMatrix4(M);

  /** light ribbons behind muzzle and tail over the last `span` seconds, between t0 and t1 */
  function trails(c, t0, t1, span, gain, width) {
    if (gain <= 0.01) return;
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < NL; i++) {
        const u = i / (NL - 1); c.gunAt(clamp(c.t - span * u, t0, t1), _h); onGun(_h, side ? TAIL : MUZZLE, _q);
        _q.toArray(line, i * 3); gainA[i] = gain * (1 - u) ** 1.6 * (side ? 0.7 : 1);
      }
      ribbon(NL, width * (side ? 0.8 : 1));
    }
  }

  function update(c) {
    const { V, t, k } = c; root.visible = k > 0.01; if (!root.visible) return;
    np = 0; nr = 0; uPx.value = c.px; _g.copy(c.gun);
    const flick = Math.floor(t / 0.032);

    // a. the spent cell glows, then comes apart into embers and thin smoke in the air
    const tau = t - V.eject - SPENT_BURST;
    burstGlow.visible = false; for (const s of smoke) s.visible = false;
    if (tau > -0.2 && tau < 0.55) {
      c.spentAt(Math.min(SPENT_BURST, t - V.eject), _o);
      const heat = tau < 0 ? ss(-0.2, 0, tau) * 0.5 : Math.max(0, 1 - tau / 0.12);
      show(burstGlow, _o, tau < 0 ? 0.035 : 0.05 + 0.5 * tau, 2.6, 0.9, 0.2, heat * k);
      if (tau >= 0) {
        for (let i = 0; i < 46; i++) {
          const life = 0.16 + 0.3 * hash(i, 41), u = tau / life; if (u >= 1) continue;
          const reach = (1 - Math.exp(-7 * tau)) / 7;
          const vx = (hash(i, 42) - 0.5) * 1.1 - 0.35, vy = (hash(i, 43) - 0.35) * 0.9, vz = (hash(i, 44) - 0.5) * 0.5;
          spark(_o.x + vx * reach, _o.y + vy * reach - 0.35 * tau * tau, _o.z + vz * reach, 3, 1.25 - 0.9 * u, 0.25 * (1 - u), (1 - u) * k, 0.019 * (1 - 0.6 * u));
        }
        smoke.forEach((s, i) => { const u = tau / 0.5; if (u >= 1) return; _q.set(_o.x + (hash(i, 45) - 0.5) * 0.07 * (0.4 + u) - 0.05 * u, _o.y + 0.02 * i * u + 0.06 * u, _o.z); show(s, _q, 0.025 + 0.08 * Math.sqrt(u), 0.16, 0.13, 0.14, 0.34 * (1 - u) * k); });
      }
    }

    // b. the throw: ribbons of light behind muzzle and tail   f. the final twirl: a full ring of light
    if (V.throw) {
      const T = V.throw;
      if (t > T.release && t < T.catch + 0.1) trails(c, T.release, T.catch, 0.15, k * ss(T.release, T.release + 0.07, t) * (1 - ss(T.catch - 0.04, T.catch + 0.09, t)) * 0.9, 0.022);
      if (V.spin) { const s0 = V.spin[0][0] + 0.06, s1 = V.spin[V.spin.length - 1][0]; if (t > s0 && t < s1 + 0.12) trails(c, s0, s1, 0.2, k * ss(s0, s0 + 0.08, t) * (1 - ss(s1 - 0.07, s1 + 0.1, t)), 0.022); }
    }

    // c. the cross: lightning between gun and cell while time hangs; arcs again in the last centimetres before the slam
    const [hc, hw] = V.hang, inAir = t >= V.toss && t < V.slam;
    const hang = inAir ? ss(hc - hw - 0.04, hc - hw + 0.03, t) * (1 - ss(hc + hw - 0.02, hc + hw + 0.05, t)) : 0;
    const pull = inAir ? ss(V.pull - 0.03, V.pull + 0.02, t) : 0;
    gunGlow.visible = cellGlow.visible = false;
    if (inAir) {
      show(cellGlow, c.cell, 0.09 + 0.03 * hang, 1.6, 0.12, 0.8, (0.16 + 0.22 * hang + 0.2 * pull) * k);
      if (hang > 0.02) {
        onGun(_g, P_BODY, _m); show(gunGlow, _m, 0.26, 1.4, 0.1, 0.75, 0.3 * hang * k);
        const n = V.throw ? 4 : 3;
        for (let i = 0; i < n; i++) { const seed = flick * 13 + i * 101; onGun(_g, SKIN[Math.floor(hash(seed, 3) * SKIN.length)], _e); arc(_e, c.cell, seed, V.throw ? 0.16 : 0.2, k * hang * (0.55 + 0.45 * hash(seed, 4)), 0.0075, i < 2); }
      }
      if (pull > 0.02) for (let i = 0; i < 3; i++) { const seed = flick * 17 + i * 53 + 5; onGun(_g, SKIN[9 + (i % 3)], _e); arc(_e, c.cell, seed, 0.22, k * pull, 0.007, i === 0); }
    }

    // the catch: a short bright ring where the hand claps the grip
    catchRing.visible = false;
    if (V.throw) { const s = t - V.throw.catch; if (s >= 0 && s < 0.13) { onGun(_g, P_GRIP, _m); show(catchRing, _m, 0.05 + 0.2 * Math.sqrt(s / 0.13), 2.4, 0.8, 1.8, 0.55 * (1 - s / 0.13) * k);
      for (let i = 0; i < 18; i++) { const u = s / (0.1 + 0.08 * hash(i, 61)); if (u >= 1) continue; const a = hash(i, 62) * 6.283, r = (0.03 + 0.55 * (1 - Math.exp(-11 * s)) / 11); spark(_m.x + Math.cos(a) * r, _m.y + Math.sin(a) * r, _m.z + (hash(i, 63) - 0.5) * 0.04, 3, 0.8, 1.9, (1 - u) * k, 0.006); } } }

    // d. the slam: a small white-pink flash, a shock ring, sparks thrown outward
    const hit = t - V.slam; flash.visible = ring.visible = false;
    if (hit >= 0 && hit < 0.4) {
      _o.copy(c.mouth).multiplyScalar(BACK);
      show(flash, _o, (0.07 + 0.8 * Math.min(hit, 0.06)) * BACK, 2.6, 1.3, 2.1, 0.55 * Math.max(0, 1 - hit / 0.07) * k);
      const u = hit / 0.2; if (u < 1) show(ring, _o, (0.05 + 0.27 * (1 - (1 - u) ** 2.5)) * BACK, 2.6, 0.45, 1.6, 0.6 * (1 - u) ** 1.5 * k);
      for (let i = 0; i < 70; i++) {
        const life = 0.12 + 0.26 * hash(i, 11), w = hit / life; if (w >= 1) continue;
        const a = hash(i, 12) * 6.283, sp = 0.5 + 1.2 * hash(i, 13), reach = (1 - Math.exp(-9 * hit)) / 9 * sp, dz = (hash(i, 14) - 0.5) * 0.7;
        const dx = Math.cos(a), dy = Math.sin(a) * 0.8;
        for (let j = 0; j < 2; j++) { const q = reach * (1 - 0.13 * j); spark(c.mouth.x + dx * q, c.mouth.y + dy * q - 0.6 * hit * hit, c.mouth.z + dz * q, 3, 0.5 + 0.9 * (1 - w), 1.7, (1 - w) * (1 - 0.45 * j) * k, 0.008 * (1 - 0.5 * w)); }
      }
    }

    // e. overcharge: light runs up the gun (the gun's own glow), small arcs crawl over it, vapour from the vents
    const over = ss(V.power - 0.02, V.power + 0.1, t) * (1 - ss(V.shudder[2], V.shudder[3] + 0.02, t));
    if (over > 0.02) {
      for (let i = 0; i < 7; i++) { const seed = flick * 19 + i * 71 + 9, a = Math.floor(hash(seed, 1) * 8), b = a + 1 + Math.floor(hash(seed, 2) * 3); if (hash(seed, 5) > 0.35 + 0.65 * ss(V.power, V.shudder[2], t)) continue; onGun(_g, SKIN[a], _e); onGun(_g, SKIN[Math.min(b, SKIN.length - 1)], _m); arc(_e, _m, seed, 0.34, k * over * 1.35, 0.0068, false); }
      onGun(_g, P_CORE, _m); show(gunGlow, _m, 0.22 + 0.04 * hash(flick, 8), 1.5, 0.12, 0.8, 0.26 * over * k);
    }
    vapour.forEach((s, i) => {
      const born = V.power + 0.05 + 0.04 * i, a = t - born, life = 0.3; s.visible = false; if (a < 0 || a > life || born > V.shudder[2]) return;
      c.gunAt(born, _h); onGun(_h, VENTS[i % 3], _q); const u = a / life;
      _q.x += (i % 3 === 0 ? 0.04 : i % 3 === 1 ? -0.04 : 0) * u; _q.y += 0.1 * u;
      _q.y += 0.02 * u; show(s, _q, 0.035 + 0.13 * u, 0.62, 0.5, 0.66, 0.42 * (1 - u) * Math.min(1, u * 6) * k); s.scale.x *= 0.62;
    });
    cat.visible = catHalo.visible = false;
    if (V.cat) {
      const a = t - V.cat, life = 0.42;
      if (a >= 0 && a < life) {
        const pop = ss(0, 0.09, a), over2 = 1 + 0.22 * Math.sin(Math.PI * clamp(a / 0.17)), away = ss(life - 0.09, life, a);
        onGun(_g, P_MID, _m); _q.set(_m.x - 0.19 + 0.015 * a, _m.y + 0.082 + 0.045 * a, _m.z + 0.01);
        const flicker = a > 0.06 && a < life - 0.09 ? 0.93 + 0.07 * hash(flick, 2) : a <= 0.06 ? (hash(flick, 3) > 0.3 ? 1 : 0.4) : 1;
        cat.material.map = cats[a > 0.17 && a < 0.33 ? 1 : 0];
        show(cat, _q, 0.12 * pop * over2 * (1 + 0.25 * away), 1, 1, 1, (1 - away) * flicker * k);
        show(catHalo, _q, 0.18 * pop, 1.3, 0.1, 0.7, 0.1 * (1 - away) * k);
      }
    }

    // f. the snap: a small ring of sparks at the muzzle
    snapRing.visible = muzzleGlow.visible = false;
    { const s = t - (V.spin ? V.spin[V.spin.length - 1][0] - 0.05 : V.dur - 0.17);
      if (s >= 0 && s < 0.16) { onGun(_g, MUZZLE, _m); const u = s / 0.16; show(snapRing, _m, 0.02 + 0.09 * Math.sqrt(u), 2.6, 0.6, 1.8, 0.7 * (1 - u) * k); show(muzzleGlow, _m, 0.05, 2.4, 1.2, 2.0, (1 - u) * k);
        for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + 0.3 * hash(i, 71), r = 0.01 + 0.5 * (1 - Math.exp(-13 * s)) / 13 * (0.7 + 0.5 * hash(i, 72)); spark(_m.x + Math.cos(a) * r, _m.y + Math.sin(a) * r, _m.z, 3, 0.7, 1.8, (1 - u) * k, 0.005); } } }

    // upload
    pGeo.setDrawRange(0, np); points.visible = np > 0;
    pGeo.boundingBox.makeEmpty(); for (let i = 0; i < np; i++) pGeo.boundingBox.expandByPoint(_c.fromArray(pPos, i * 3));
    if (points.visible) { pGeo.boundingBox.expandByScalar(0.02); pGeo.attributes.position.needsUpdate = pGeo.attributes.pcol.needsUpdate = pGeo.attributes.psize.needsUpdate = true; }
    rGeo.setDrawRange(0, nr * (NL - 1) * (NA - 1) * 6); ribbons.visible = nr > 0;
    rGeo.boundingBox.makeEmpty(); for (let i = 0; i < nr * NL * NA; i++) rGeo.boundingBox.expandByPoint(_c.fromArray(rPos, i * 3));
    if (ribbons.visible) rGeo.attributes.position.needsUpdate = rGeo.attributes.color.needsUpdate = true;
  }

  return {
    update, off() { root.visible = false; },
    /** draw everything once (empty-sized) so shaders and textures are ready before the first reload */
    warm(renderer) { for (const t of [glowTex, ringTex, slamTex, cats[0], cats[1]]) renderer.initTexture(t); },
    /** every buffer full length (all zeros), for the one compile draw */
    fill() { pGeo.setDrawRange(0, NP); points.visible = true; rGeo.setDrawRange(0, Infinity); ribbons.visible = true; },
    root,
  };
}

/** the small camera knock at eject, catch and slam: [pitch (rad, up +), roll (rad), field-of-view factor]; a pure function of time */
export function punch(V, t, out) {
  const env = (s) => (s < 0 || s > 0.24 ? 0 : s < 0.03 ? s / 0.03 : (1 - (s - 0.03) / 0.21) ** 2);
  const e = env(t - V.eject), c = V.throw ? env(t - V.throw.catch) : 0, h = env(t - V.slam), D = Math.PI / 180;
  out[0] = (0.35 * e - 0.5 * c + 1.2 * h) * D; out[1] = (-0.3 * e + 0.35 * c - 0.45 * h) * D; out[2] = 1 - 0.008 * c - 0.03 * h;
  return out;
}
