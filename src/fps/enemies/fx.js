import * as THREE from 'three';
import { rnd, clamp } from './config.js';

/**
 * Pooled particle and debris effects for small enemies:
 *  - Glowing pale moth dust + sandy strawling landing puffs
 *  - Fluttering torn moth wing shards (two per killed moth)
 *  - Scattered straw strands + dark seeds (strawling death burst)
 *  - Voronoi-partitioned porcelain shards (8-14 pieces on Pallid Mask shatter)
 */
export function createEnemyFx({ scene, groundHeight }) {
  const root = new THREE.Group();
  root.name = 'enemies_fx';
  scene.add(root);

  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _v = new THREE.Vector3();
  const _hide = new THREE.Matrix4().makeScale(0, 0, 0);

  // ------------------------------------------------------------------ 1. Dust motes (pale moth glow + earthy landing puff)
  const DUST_N = 144;
  const dustGeo = new THREE.IcosahedronGeometry(0.032, 0);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, DUST_N);
  dustMesh.frustumCulled = false;
  dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(dustMesh);

  const dust = Array.from({ length: DUST_N }, (_, i) => {
    dustMesh.setMatrixAt(i, _hide);
    dustMesh.setColorAt(i, new THREE.Color(0xf7f3e3));
    return {
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      life: 0,
      max: 1,
      sc: 1,
      gravity: 0,
      drag: 2.5,
    };
  });
  let dustCur = 0;

  function spawnDust(pos, count, color, { speed = 1.6, scale = 1.0, life = 0.75, gravity = -0.25, drag = 2.6, upBias = 0.4 } = {}) {
    for (let k = 0; k < count; k++) {
      const i = dustCur;
      dustCur = (dustCur + 1) % DUST_N;
      const d = dust[i];
      d.p.copy(pos);
      d.v.set(rnd(-1, 1), rnd(-0.2, 1) + upBias, rnd(-1, 1)).normalize().multiplyScalar(rnd(0.35, 1.0) * speed);
      d.life = d.max = life * rnd(0.7, 1.25);
      d.sc = scale * rnd(0.6, 1.45);
      d.gravity = gravity;
      d.drag = drag;
      _c.set(color).offsetHSL(0, 0, rnd(-0.04, 0.06));
      dustMesh.setColorAt(i, _c);
    }
    if (dustMesh.instanceColor) dustMesh.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ 2. Fluttering moth wing pieces (2 per kill)
  const WING_N = 48;
  const wingGeo = (() => {
    const nx = 6, nz = 3, pos = [], idx = [];
    for (let ix = 0; ix <= nx; ix++) {
      const u = ix / nx;
      for (let iz = 0; iz <= nz; iz++) {
        const v = iz / nz;
        const span = 0.008 + u * 0.082;
        const leadZ = 0.024 + Math.sin(u * Math.PI * 0.82) * 0.015 - u * u * 0.014;
        const trailZ = -0.028 - Math.sin(u * Math.PI) * 0.012 + Math.sin(u * Math.PI * 3.0) * 0.0025;
        const z = (trailZ + (leadZ - trailZ) * v) * (1.0 - 0.38 * Math.pow(u, 2.8));
        const camber = Math.sin(v * Math.PI) * 0.0035 * (1.0 - u * 0.5);
        pos.push(span, camber, z);
      }
    }
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const a = ix * (nz + 1) + iz, b = (ix + 1) * (nz + 1) + iz, c = b + 1, d = a + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  })();
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xf4f0e4,
    emissive: 0x3b382f,
    emissiveIntensity: 0.25,
    roughness: 0.75,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const wingMesh = new THREE.InstancedMesh(wingGeo, wingMat, WING_N);
  wingMesh.frustumCulled = false;
  wingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(wingMesh);

  const wings = Array.from({ length: WING_N }, (_, i) => {
    wingMesh.setMatrixAt(i, _hide);
    return {
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      r: new THREE.Euler(),
      phase: rnd(0, 6.28),
      life: 0,
      max: 2.2,
      side: 1,
    };
  });
  let wingCur = 0;

  function spawnMothDeath(pos, dir, awayFromCamera = false) {
    spawnDust(pos, 14, 0xfff8e4, { speed: 1.9, scale: 1.15, life: 0.85, gravity: -0.15, drag: 3.0, upBias: 0.2 });
    for (let s = -1; s <= 1; s += 2) {
      const i = wingCur;
      wingCur = (wingCur + 1) % WING_N;
      const w = wings[i];
      w.p.copy(pos).addScaledVector(_v.set(s * 0.04, 0.01, 0), 1);
      if (awayFromCamera && dir) {
        // Contact kill near the camera: push shards outward/downward away from the lens
        w.v.set(-dir.z * s * rnd(0.8, 1.5), rnd(-0.6, 0.05), dir.x * s * rnd(0.8, 1.5));
        w.v.addScaledVector(dir, rnd(1.2, 2.0));
      } else {
        w.v.set(s * rnd(0.5, 1.3), rnd(0.4, 1.1), rnd(-0.7, 0.7));
        if (dir) w.v.addScaledVector(dir, rnd(0.5, 1.4));
      }
      w.r.set(rnd(-0.5, 0.5), rnd(0, 6.28), rnd(-0.4, 0.4));
      w.phase = rnd(0, 6.28);
      w.life = w.max = rnd(1.8, 2.6);
      w.side = s;
    }
  }

  // ------------------------------------------------------------------ 3. Straw strands & seeds (strawling burst)
  const STRAW_N = 128;
  const strawGeo = new THREE.CylinderGeometry(0.005, 0.008, 0.24, 4, 1);
  strawGeo.rotateX(Math.PI / 2);
  const strawMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
  });
  const strawMesh = new THREE.InstancedMesh(strawGeo, strawMat, STRAW_N);
  strawMesh.frustumCulled = false;
  strawMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(strawMesh);

  const SEED_N = 48;
  const seedGeo = new THREE.OctahedronGeometry(0.02, 0);
  const seedMat = new THREE.MeshStandardMaterial({
    color: 0x241910,
    roughness: 0.45,
    metalness: 0.05,
  });
  const seedMesh = new THREE.InstancedMesh(seedGeo, seedMat, SEED_N);
  seedMesh.frustumCulled = false;
  seedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(seedMesh);

  const straws = Array.from({ length: STRAW_N }, (_, i) => {
    strawMesh.setMatrixAt(i, _hide);
    strawMesh.setColorAt(i, new THREE.Color(0xc8a34f));
    return { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, max: 3.5, sc: 1, settled: false };
  });
  const seeds = Array.from({ length: SEED_N }, (_, i) => {
    seedMesh.setMatrixAt(i, _hide);
    return { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, max: 3.5, sc: 1, settled: false };
  });
  let strawCur = 0;
  let seedCur = 0;

  function spawnStrawBurst(pos, dir, countStraws = 26, countSeeds = 10) {
    spawnDust(pos, 10, 0xd8c38c, { speed: 2.2, scale: 1.5, life: 0.65, gravity: 1.2, drag: 2.8, upBias: 0.4 });
    for (let k = 0; k < countStraws; k++) {
      const i = strawCur;
      strawCur = (strawCur + 1) % STRAW_N;
      const st = straws[i];
      st.p.copy(pos).add(new THREE.Vector3(rnd(-0.1, 0.1), rnd(0.05, 0.35), rnd(-0.1, 0.1)));
      st.v.set(rnd(-1, 1), rnd(0.4, 1.3), rnd(-1, 1)).normalize().multiplyScalar(rnd(2.2, 5.2));
      if (dir) st.v.addScaledVector(dir, rnd(0.8, 2.2));
      st.r.set(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28));
      st.w.set(rnd(-11, 11), rnd(-11, 11), rnd(-11, 11));
      st.life = st.max = rnd(2.8, 4.2);
      st.sc = rnd(0.7, 1.3);
      st.settled = false;
      _c.setHex(0xc9a350).offsetHSL(rnd(-0.02, 0.02), rnd(-0.08, 0.05), rnd(-0.12, 0.1));
      strawMesh.setColorAt(i, _c);
    }
    if (strawMesh.instanceColor) strawMesh.instanceColor.needsUpdate = true;

    for (let k = 0; k < countSeeds; k++) {
      const i = seedCur;
      seedCur = (seedCur + 1) % SEED_N;
      const sd = seeds[i];
      sd.p.copy(pos).add(new THREE.Vector3(rnd(-0.08, 0.08), rnd(0.15, 0.38), rnd(-0.08, 0.08)));
      sd.v.set(rnd(-1, 1), rnd(0.6, 1.4), rnd(-1, 1)).normalize().multiplyScalar(rnd(2.6, 5.6));
      if (dir) sd.v.addScaledVector(dir, rnd(0.6, 1.8));
      sd.r.set(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28));
      sd.w.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
      sd.life = sd.max = rnd(2.8, 4.0);
      sd.sc = rnd(0.8, 1.3);
      sd.settled = false;
    }
  }

  // ------------------------------------------------------------------ 4. Porcelain shards (Pallid Mask shatter, 8-14 pieces)
  const shards = [];
  const innerPorcelainMat = new THREE.MeshStandardMaterial({
    color: 0xd6d0c4,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.BackSide,
    transparent: true,
    opacity: 1,
  });

  /**
   * Shatters a mask object's meshes into `nPieces` (8..14) Voronoi-partitioned shards.
   */
  function spawnMaskShatter(sourceRoot, hitPos, hitDir, nPieces = 11) {
    sourceRoot.updateWorldMatrix(true, true);
    const meshes = [];
    sourceRoot.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      if (o.userData?.noShatter) return;
      let p = o;
      while (p && p !== sourceRoot.parent) {
        if (p.visible === false) return;
        p = p.parent;
      }
      meshes.push(o);
    });
    if (!meshes.length) return 0;

    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const m of meshes) {
      const posAttr = m.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i += 2) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(m.matrixWorld);
        box.expandByPoint(v);
      }
    }
    const size = box.getSize(new THREE.Vector3());
    const count = clamp(Math.round(nPieces), 8, 14);
    const seedsList = [];
    // Distribute Voronoi seeds across height and width so pieces read as broken ceramic shards
    for (let i = 0; i < count; i++) {
      const row = (i + rnd(0.15, 0.85)) / count;
      seedsList.push(new THREE.Vector3(
        box.min.x + size.x * rnd(0.1, 0.9),
        box.min.y + size.y * row,
        box.min.z + size.z * rnd(0.15, 0.85),
      ));
    }

    const cells = seedsList.map(() => ({ P: [], N: [], U: [], mat: null, c: new THREE.Vector3(), k: 0 }));
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cen = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    const tn = new THREE.Vector3();

    for (const m of meshes) {
      const g = m.geometry;
      const pos = g.attributes.position;
      const nor = g.attributes.normal;
      const uv = g.attributes.uv;
      const idx = g.index;
      nm.getNormalMatrix(m.matrixWorld);
      const baseMat = Array.isArray(m.material) ? m.material[0] : m.material;
      const ntri = Math.floor((idx ? idx.count : pos.count) / 3);
      const stride = Math.max(1, Math.floor(ntri / 2500));

      for (let t = 0; t < ntri; t += stride) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
        cen.copy(a).add(b).add(c).multiplyScalar(1 / 3);

        let bi = 0;
        let bd = Infinity;
        for (let s = 0; s < seedsList.length; s++) {
          const dd = cen.distanceToSquared(seedsList[s]);
          if (dd < bd) {
            bd = dd;
            bi = s;
          }
        }
        const cell = cells[bi];
        cell.mat = cell.mat || baseMat;
        cell.c.add(cen);
        cell.k++;
        for (const [vi, wp] of [[i0, a], [i1, b], [i2, c]]) {
          cell.P.push(wp.x, wp.y, wp.z);
          if (nor) {
            tn.fromBufferAttribute(nor, vi).applyMatrix3(nm).normalize();
            cell.N.push(tn.x, tn.y, tn.z);
          }
          if (uv) cell.U.push(uv.getX(vi), uv.getY(vi));
        }
      }
    }

    let made = 0;
    for (const cell of cells) {
      if (cell.k < 3) continue;
      cell.c.multiplyScalar(1 / cell.k);
      for (let i = 0; i < cell.P.length; i += 3) {
        cell.P[i] -= cell.c.x;
        cell.P[i + 1] -= cell.c.y;
        cell.P[i + 2] -= cell.c.z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cell.P, 3));
      if (cell.N.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(cell.N, 3));
      else g.computeVertexNormals();
      if (cell.U.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(cell.U, 2));
      g.computeBoundingSphere();

      const outerMat = (cell.mat && cell.mat.isMeshStandardMaterial)
        ? cell.mat.clone()
        : new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.18, side: THREE.FrontSide });
      outerMat.transparent = true;
      outerMat.opacity = 1;

      const shard = new THREE.Mesh(g, outerMat);
      const inner = new THREE.Mesh(g, innerPorcelainMat.clone());
      shard.add(inner);
      shard.position.copy(cell.c);
      shard.castShadow = false;
      shard.frustumCulled = false;
      inner.frustumCulled = false;
      root.add(shard);

      const radial = cell.c.clone().sub(hitPos);
      if (radial.lengthSq() < 1e-4) radial.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1));
      radial.normalize();
      const vel = radial.multiplyScalar(rnd(2.0, 4.4));
      if (hitDir) vel.addScaledVector(hitDir, rnd(1.5, 3.6));
      vel.y += rnd(0.8, 2.6);

      shards.push({
        mesh: shard,
        inner,
        geo: g,
        mats: [outerMat, inner.material],
        v: vel,
        w: new THREE.Vector3(rnd(-10, 10), rnd(-10, 10), rnd(-10, 10)),
        r: Math.max(0.03, (g.boundingSphere?.radius || 0.06) * 0.45),
        t: 0,
        max: rnd(3.2, 4.4),
        rest: false,
      });
      made++;
    }

    spawnDust(hitPos, 10, 0xf6f3ea, { speed: 2.4, scale: 1.1, life: 0.65, gravity: 1.6, drag: 2.5 });
    return made;
  }

  // ------------------------------------------------------------------ update & reset
  function update(dt) {
    if (dt <= 0) return;

    // Dust motes
    let dustDirty = false;
    for (let i = 0; i < DUST_N; i++) {
      const d = dust[i];
      if (d.life <= 0) continue;
      dustDirty = true;
      d.life -= dt;
      if (d.life <= 0) {
        dustMesh.setMatrixAt(i, _hide);
        continue;
      }
      d.v.y -= d.gravity * dt;
      d.v.multiplyScalar(Math.exp(-d.drag * dt));
      d.p.addScaledVector(d.v, dt);
      const u = 1 - d.life / d.max;
      const sc = d.sc * (1 - u * 0.85) * Math.min(1, u * 10 + 0.35);
      _q.identity();
      _s.setScalar(Math.max(0.001, sc));
      _m4.compose(d.p, _q, _s);
      dustMesh.setMatrixAt(i, _m4);
    }
    if (dustDirty) dustMesh.instanceMatrix.needsUpdate = true;

    // Moth wing pieces fluttering down
    let wingDirty = false;
    for (let i = 0; i < WING_N; i++) {
      const w = wings[i];
      if (w.life <= 0) continue;
      wingDirty = true;
      w.life -= dt;
      if (w.life <= 0) {
        wingMesh.setMatrixAt(i, _hide);
        continue;
      }
      w.phase += dt * 7.5;
      const gy = groundHeight(w.p.x, w.p.z) + 0.02;
      if (w.p.y > gy) {
        w.v.y = Math.max(-0.95, w.v.y - 2.6 * dt);
        w.v.x += Math.sin(w.phase) * 1.4 * dt;
        w.v.z += Math.cos(w.phase * 0.8) * 1.2 * dt;
        w.v.x *= Math.exp(-1.5 * dt);
        w.v.z *= Math.exp(-1.5 * dt);
        w.p.addScaledVector(w.v, dt);
        w.r.x = Math.sin(w.phase) * 0.55;
        w.r.z = Math.cos(w.phase * 1.3) * 0.65;
        w.r.y += dt * 3.2 * w.side;
      } else {
        w.p.y = gy;
        w.r.x = 0;
        w.r.z = 0;
      }
      const fade = clamp(w.life / 0.6, 0, 1);
      _q.setFromEuler(w.r);
      _s.set(w.side * fade, fade, fade);
      _m4.compose(w.p, _q, _s);
      wingMesh.setMatrixAt(i, _m4);
    }
    if (wingDirty) wingMesh.instanceMatrix.needsUpdate = true;

    // Straw strands & seeds
    let strawDirty = false;
    for (let i = 0; i < STRAW_N; i++) {
      const st = straws[i];
      if (st.life <= 0) continue;
      strawDirty = true;
      st.life -= dt;
      if (st.life <= 0) {
        strawMesh.setMatrixAt(i, _hide);
        continue;
      }
      if (!st.settled) {
        st.v.y -= 12.5 * dt;
        st.v.x *= Math.exp(-0.9 * dt);
        st.v.z *= Math.exp(-0.9 * dt);
        st.p.addScaledVector(st.v, dt);
        st.r.x += st.w.x * dt;
        st.r.y += st.w.y * dt;
        st.r.z += st.w.z * dt;
        const gy = groundHeight(st.p.x, st.p.z) + 0.015;
        if (st.p.y < gy) {
          st.p.y = gy;
          if (st.v.y < -1.1) {
            st.v.y *= -0.25;
            st.v.x *= 0.45;
            st.v.z *= 0.45;
            st.w.multiplyScalar(0.35);
          } else {
            st.settled = true;
            st.r.x = 0;
          }
        }
      }
      const fade = clamp(st.life / 0.8, 0, 1);
      _q.setFromEuler(st.r);
      _s.setScalar(st.sc * fade);
      _m4.compose(st.p, _q, _s);
      strawMesh.setMatrixAt(i, _m4);
    }
    if (strawDirty) strawMesh.instanceMatrix.needsUpdate = true;

    let seedDirty = false;
    for (let i = 0; i < SEED_N; i++) {
      const sd = seeds[i];
      if (sd.life <= 0) continue;
      seedDirty = true;
      sd.life -= dt;
      if (sd.life <= 0) {
        seedMesh.setMatrixAt(i, _hide);
        continue;
      }
      if (!sd.settled) {
        sd.v.y -= 14.0 * dt;
        sd.p.addScaledVector(sd.v, dt);
        sd.r.x += sd.w.x * dt;
        sd.r.y += sd.w.y * dt;
        const gy = groundHeight(sd.p.x, sd.p.z) + 0.015;
        if (sd.p.y < gy) {
          sd.p.y = gy;
          if (sd.v.y < -1.2) {
            sd.v.y *= -0.3;
            sd.v.x *= 0.4;
            sd.v.z *= 0.4;
          } else {
            sd.settled = true;
          }
        }
      }
      const fade = clamp(sd.life / 0.8, 0, 1);
      _q.setFromEuler(sd.r);
      _s.setScalar(sd.sc * fade);
      _m4.compose(sd.p, _q, _s);
      seedMesh.setMatrixAt(i, _m4);
    }
    if (seedDirty) seedMesh.instanceMatrix.needsUpdate = true;

    // Porcelain shards
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.t += dt;
      if (!sh.rest) {
        sh.v.y -= 13.5 * dt;
        sh.mesh.position.addScaledVector(sh.v, dt);
        sh.mesh.rotation.x += sh.w.x * dt;
        sh.mesh.rotation.y += sh.w.y * dt;
        sh.mesh.rotation.z += sh.w.z * dt;
        const gy = groundHeight(sh.mesh.position.x, sh.mesh.position.z) + sh.r * 0.45;
        if (sh.mesh.position.y < gy) {
          sh.mesh.position.y = gy;
          if (sh.v.y < -1.1) {
            sh.v.y *= -0.32;
            sh.v.x *= 0.55;
            sh.v.z *= 0.55;
            sh.w.multiplyScalar(0.5);
          } else {
            sh.v.set(0, 0, 0);
            sh.w.multiplyScalar(0.6);
            if (sh.w.lengthSq() < 0.05) sh.rest = true;
          }
        }
      }
      if (sh.t > sh.max - 1.0) {
        const alpha = clamp(sh.max - sh.t, 0, 1);
        for (const m of sh.mats) m.opacity = alpha;
        if (alpha <= 0.01) {
          root.remove(sh.mesh);
          sh.geo.dispose();
          for (const m of sh.mats) m.dispose();
          shards.splice(i, 1);
        }
      }
    }
  }

  function reset() {
    for (let i = 0; i < DUST_N; i++) { dust[i].life = 0; dustMesh.setMatrixAt(i, _hide); }
    dustMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < WING_N; i++) { wings[i].life = 0; wingMesh.setMatrixAt(i, _hide); }
    wingMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < STRAW_N; i++) { straws[i].life = 0; strawMesh.setMatrixAt(i, _hide); }
    strawMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < SEED_N; i++) { seeds[i].life = 0; seedMesh.setMatrixAt(i, _hide); }
    seedMesh.instanceMatrix.needsUpdate = true;
    for (const sh of shards) {
      root.remove(sh.mesh);
      sh.geo.dispose();
      for (const m of sh.mats) m.dispose();
    }
    shards.length = 0;
  }

  return {
    root,
    spawnDust,
    spawnMothDeath,
    spawnStrawBurst,
    spawnMaskShatter,
    update,
    reset,
  };
}
