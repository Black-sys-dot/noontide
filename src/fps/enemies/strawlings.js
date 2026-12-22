import * as THREE from 'three';
import { ENEMY_CFG, TAU, clamp, lerp, smoothstep, rnd, angDiff } from './config.js';

/**
 * Builds the procedural ~45 cm straw bundle geometry with vertex colors
 * matching dry steppe wheat (dark root -> golden stalk -> pale bleached tip + seed ears).
 */
function buildStrawBundleGeometry() {
  const pos = [];
  const col = [];
  const nrm = [];
  const idx = [];
  let v0 = 0;

  // Deterministic PRNG so every strawling shares clean geometry
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const cRoot = new THREE.Color(0x140c05);
  const cMid = new THREE.Color(0x36200c);
  const cTip = new THREE.Color(0x6e4a20);
  const cTmp = new THREE.Color();

  const STRANDS = 34;
  const SEGS = 6;
  for (let b = 0; b < STRANDS; b++) {
    const ring = b < 14 ? 0 : 1;
    const radBase = ring === 0 ? rand() * 0.055 : 0.055 + rand() * 0.065;
    const ang = (b / (ring === 0 ? 14 : 20)) * TAU + (rand() - 0.5) * 0.35;
    const bx = Math.cos(ang) * radBase;
    const bz = Math.sin(ang) * radBase;

    const h = (0.36 + rand() * 0.13) * (ring === 0 ? 1.04 : 0.96);
    const baseW = 0.009 + rand() * 0.006;
    const splay = (ring === 0 ? 0.03 : 0.09) + rand() * 0.05;
    const hasEar = b % 2 === 0;
    const shade = 0.85 + rand() * 0.3;

    // Ribbon orientation facing roughly outward with twist
    const outX = Math.cos(ang);
    const outZ = Math.sin(ang);
    const sideX = -outZ;
    const sideZ = outX;

    for (let s = 0; s <= SEGS; s++) {
      const t = s / SEGS;
      // Cinched waist at t ~ 0.32, flaring at base and crown
      const pinch = 1.0 - 0.36 * Math.exp(-Math.pow((t - 0.32) / 0.2, 2));
      const flare = Math.pow(t, 1.45) * splay;
      const cx = bx * pinch + outX * flare;
      const cz = bz * pinch + outZ * flare;
      const cy = h * t;

      let w = baseW * (1.0 - t * 0.72);
      if (hasEar && t > 0.72) {
        w = baseW * (1.9 + 1.4 * Math.sin(((t - 0.72) / 0.28) * Math.PI));
      }

      if (t < 0.35) cTmp.copy(cRoot).lerp(cMid, t / 0.35);
      else cTmp.copy(cMid).lerp(cTip, (t - 0.35) / 0.65);
      cTmp.multiplyScalar(shade);

      for (const sg of [-1, 1]) {
        pos.push(cx + sideX * w * sg, cy, cz + sideZ * w * sg);
        col.push(cTmp.r, cTmp.g, cTmp.b);
        nrm.push(outX * 0.85, 0.45, outZ * 0.85);
      }
    }

    for (let s = 0; s < SEGS; s++) {
      const i = v0 + s * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    v0 += (SEGS + 1) * 2;
  }

  // Cinched straw twine band around the middle waist
  const bandY = 0.145;
  const bandSegs = 12;
  const bandR = 0.088;
  for (let i = 0; i <= bandSegs; i++) {
    const a = (i / bandSegs) * TAU;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    for (const dy of [-0.028, 0.028]) {
      pos.push(nx * bandR, bandY + dy, nz * bandR);
      col.push(0.2, 0.012, 0.008); // oxblood binding cord
      nrm.push(nx, 0, nz);
    }
  }
  for (let i = 0; i < bandSegs; i++) {
    const a = v0 + i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Patches a MeshStandardMaterial with trailing-strand + landing-flare + wind-sway vertex deformation.
 */
function createStrawMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const uMotion = { value: new THREE.Vector4(0, 0, 0, 0) }; // x: trailX, y: trailZ, z: flare, w: time
  const uFlash = { value: 0 };
  mat.userData.uMotion = uMotion;
  mat.userData.uFlash = uFlash;
  mat.customProgramCacheKey = () => 'noontide_strawling_v1';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMotion = uMotion;
    shader.uniforms.uFlash = uFlash;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uMotion;
      `)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float yN = clamp(position.y / 0.45, 0.0, 1.0);
        float bendK = pow(yN, 1.65);
        // Trailing strands during hops
        transformed.x += uMotion.x * bendK;
        transformed.z += uMotion.y * bendK;
        // Landing radial flare / stretch tuck
        vec2 radDir = length(position.xz) > 0.005 ? normalize(position.xz) : vec2(0.0);
        transformed.xz += radDir * (uMotion.z * yN * 0.09);
        // Gentle dry-grass wind rustle
        float rustle = sin(uMotion.w * 2.6 + position.x * 18.0 + position.z * 14.0) * 0.015 * bendK;
        transformed.x += rustle;
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFlash;
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.9, 0.72, 0.35) * uFlash;
      `);
  };

  return mat;
}

/**
 * Creates and manages Strawlings (4-8 hidden grass-clump ambushers).
 */
export function createStrawlings({ scene, groundHeight, getSunweight, getPlayer, damagePlayer, sfx, fx }) {
  const cfg = ENEMY_CFG.strawlings;
  const MAX = cfg.maxPool;

  const root = new THREE.Group();
  root.name = 'enemies_strawlings';
  scene.add(root);

  const bundleGeo = buildStrawBundleGeometry();
  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x16100a, emissive: 0xffa21f, emissiveIntensity: 2.2, roughness: 0.4 });
  const hbGeo = new THREE.BoxGeometry(cfg.hitboxW, cfg.hitboxH, cfg.hitboxW);
  const hbMat = new THREE.MeshBasicMaterial({ visible: false });

  const strawlings = Array.from({ length: MAX }, (_, i) => {
    const group = new THREE.Group();
    group.name = `strawling_${i}`;
    group.visible = false;
    group.scale.setScalar(1.55); // ~70 cm: the head stands clear of the grass
    root.add(group);

    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);

    const mat = createStrawMaterial();
    const mesh = new THREE.Mesh(bundleGeo, mat);
    mesh.castShadow = true;
    bodyPivot.add(mesh);

    // Two tiny dark seed eyes tucked into front (+Z)
    const eyesGroup = new THREE.Group();
    eyesGroup.position.set(0, 0.275, 0.085);
    eyesGroup.visible = false;
    eyesGroup.scale.setScalar(0.001);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(s * 0.044, 0, 0.014);
      eye.scale.set(0.85, 1.35, 0.75);
      eyesGroup.add(eye);
    }
    bodyPivot.add(eyesGroup);

    const hitbox = new THREE.Mesh(hbGeo, hbMat);
    hitbox.position.set(0, cfg.hitboxH * 0.5, 0);
    group.add(hitbox);

    return {
      idx: i,
      kind: 'strawling',
      active: false,
      state: 'dormant', // 'dormant' | 'twitch' | 'crouch' | 'hop' | 'land' | 'knockback' | 'retreat'
      group,
      bodyPivot,
      eyesGroup,
      mat,
      hitbox,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      hp: cfg.hp,
      stateT: 0,
      pauseDur: 0.3,
      eyeOpen: 0,
      flash: 0,
      seed: rnd(0, TAU),
      scaleX: 1,
      scaleY: 1,
      hitCooldown: 0,
    };
  });

  let elapsed = 0;
  const _v1 = new THREE.Vector3();

  function spawnOne(s, pPos, customPos = null, awake = false) {
    s.active = true;
    s.state = awake ? 'crouch' : 'dormant';
    s.hp = cfg.hp;
    s.stateT = 0;
    s.eyeOpen = awake ? 1 : 0;
    s.flash = 0;
    s.hitCooldown = 0;
    s.scaleX = 1;
    s.scaleY = 1;
    s.vel.set(0, 0, 0);

    if (customPos) {
      s.pos.copy(customPos);
    } else {
      const a = rnd(0, TAU);
      const r = rnd(cfg.spawnMinR, cfg.spawnMaxR);
      const x = pPos.x + Math.cos(a) * r;
      const z = pPos.z + Math.sin(a) * r;
      s.pos.set(x, groundHeight(x, z), z);
    }
    s.yaw = awake ? Math.atan2(pPos.x - s.pos.x, pPos.z - s.pos.z) : rnd(0, TAU);

    s.eyesGroup.visible = awake;
    s.eyesGroup.scale.setScalar(awake ? 1 : 0.001);
    s.group.visible = true;
    s.hitbox.visible = true;
    syncTransform(s);
  }

  function despawn(s) {
    s.active = false;
    s.group.visible = false;
    s.hitbox.visible = false;
  }

  function syncTransform(s) {
    const sink = s.state === 'dormant' ? 0 : s.state === 'retreat' ? -0.32 * clamp(s.stateT / 1.1) : 0;
    s.group.position.set(s.pos.x, s.pos.y + sink, s.pos.z);
    s.group.rotation.y = s.yaw;
    s.bodyPivot.scale.set(s.scaleX, s.scaleY, s.scaleX);
  }

  function launchHop(s, dirX, dirZ, speed, vy) {
    s.state = 'hop';
    s.stateT = 0;
    s.vel.set(dirX * speed, vy, dirZ * speed);
    s.scaleY = 1.28;
    s.scaleX = 0.86;
    sfx?.play?.('strawling_hop', s.pos);
  }

  function hit(target, damage, point, dir) {
    const s = target?.enemy || target;
    if (!s || !s.active) return { killed: false };
    s.hp -= damage;
    s.flash = 1.0;

    // Shooting a dormant strawling wakes it instantly
    if (s.state === 'dormant') {
      s.state = 'twitch';
      s.stateT = 0;
    }

    if (s.hp <= 0) {
      fx.spawnStrawBurst(s.pos, dir);
      sfx?.play?.('strawling_die', s.pos);
      despawn(s);
      return { killed: true };
    }

    // Non-lethal hit: chaff puff + knockback recoil hop
    fx.spawnDust(point || s.pos, 7, 0xd4b970, { speed: 2.0, scale: 0.9, life: 0.5, gravity: 1.5 });
    sfx?.play?.('strawling_hit', s.pos);
    if (dir) {
      const hx = dir.x;
      const hz = dir.z;
      const hl = Math.hypot(hx, hz) || 1;
      launchHop(s, hx / hl, hz / hl, 3.8, 2.6);
    }
    return { killed: false };
  }

  function targetCount(W) {
    if (W < ENEMY_CFG.sun.strawMinW) return 0;
    return Math.round(lerp(cfg.minCount, cfg.maxCount, smoothstep(ENEMY_CFG.sun.strawMinW, 0.95, W)));
  }

  function update(dt, sunOverride = null) {
    if (dt <= 0) return;
    elapsed += dt;

    const W = sunOverride != null ? sunOverride : clamp(getSunweight(), 0, 1);
    const player = getPlayer();
    const pPos = player.pos;
    const desired = targetCount(W);

    let activeCount = 0;
    for (const s of strawlings) if (s.active) activeCount++;

    if (W < ENEMY_CFG.sun.strawMinW) {
      for (const s of strawlings) {
        if (s.active && s.state !== 'retreat') {
          s.state = 'retreat';
          s.stateT = 0;
        }
      }
    } else if (activeCount < desired) {
      const slot = strawlings.find((s) => !s.active);
      if (slot) spawnOne(slot, pPos);
    }

    const wakeDist = lerp(cfg.wakeDistBase, cfg.wakeDistNoon, W);

    for (const s of strawlings) {
      if (!s.active) continue;
      s.stateT += dt;
      s.flash = Math.max(0, s.flash - dt * 6);
      s.hitCooldown = Math.max(0, s.hitCooldown - dt);

      const dx = pPos.x - s.pos.x;
      const dz = pPos.z - s.pos.z;
      const distXZ = Math.hypot(dx, dz);

      if (distXZ > cfg.despawnR && s.state !== 'retreat') {
        // Recycle closer ahead of player when out of range
        despawn(s);
        continue;
      }

      let trailX = 0;
      let trailZ = 0;
      let flare = 0;

      if (s.state === 'retreat') {
        s.eyeOpen = Math.max(0, s.eyeOpen - dt * 4);
        s.eyesGroup.scale.setScalar(Math.max(0.001, s.eyeOpen));
        if (s.eyeOpen <= 0.02) s.eyesGroup.visible = false;
        s.scaleY = lerp(s.scaleY, 0.35, dt * 4);
        s.scaleX = lerp(s.scaleX, 1.15, dt * 4);
        if (s.stateT > 1.2) {
          despawn(s);
          continue;
        }
      } else if (s.state === 'dormant') {
        s.pos.y = groundHeight(s.pos.x, s.pos.z);
        s.scaleX = lerp(s.scaleX, 1.0, dt * 6);
        s.scaleY = lerp(s.scaleY, 0.92, dt * 6);
        s.bodyPivot.rotation.set(0, 0, Math.sin(elapsed * 1.4 + s.seed) * 0.03);
        if (player.alive && distXZ <= wakeDist) {
          s.state = 'twitch';
          s.stateT = 0;
          sfx?.play?.('strawling_wake', s.pos);
        }
      } else if (s.state === 'twitch') {
        // Rapid ambush rattle + seed eyes snap open
        s.pos.y = groundHeight(s.pos.x, s.pos.z);
        const p = clamp(s.stateT / cfg.twitchDur);
        s.eyeOpen = smoothstep(0.15, 0.75, p);
        s.eyesGroup.visible = true;
        s.eyesGroup.scale.setScalar(Math.max(0.001, s.eyeOpen * (1 + 0.15 * Math.sin(p * Math.PI))));

        const targetYaw = Math.atan2(dx, dz);
        s.yaw += angDiff(s.yaw, targetYaw) * clamp(dt * 12, 0, 1);
        s.bodyPivot.rotation.z = Math.sin(elapsed * 58 + s.seed) * 0.16;
        s.bodyPivot.rotation.x = Math.cos(elapsed * 49) * 0.10;
        s.scaleY = 0.85 + 0.25 * Math.sin(p * Math.PI);
        s.scaleX = 1.12 - 0.15 * Math.sin(p * Math.PI);
        flare = 0.5 * (1 - p);

        if (s.stateT >= cfg.twitchDur) {
          s.bodyPivot.rotation.set(0, 0, 0);
          s.state = 'crouch';
          s.stateT = 0;
        }
      } else if (s.state === 'crouch') {
        // Squash down + twitchy turn before launching
        s.pos.y = groundHeight(s.pos.x, s.pos.z);
        s.eyeOpen = 1;
        s.eyesGroup.visible = true;
        s.eyesGroup.scale.setScalar(1);

        const targetYaw = Math.atan2(dx, dz);
        // Discrete twitchy turn snap
        const twitchJitter = Math.sin(elapsed * 45 + s.seed) * 0.12;
        s.yaw += angDiff(s.yaw, targetYaw + twitchJitter) * clamp(dt * 18, 0, 1);

        const p = clamp(s.stateT / cfg.crouchDur);
        s.scaleY = lerp(s.scaleY, 0.68, clamp(dt * 20, 0, 1));
        s.scaleX = lerp(s.scaleX, 1.22, clamp(dt * 20, 0, 1));
        flare = p * 0.6;

        if (s.stateT >= cfg.crouchDur) {
          const inv = 1 / Math.max(distXZ, 1e-4);
          const hopSpd = cfg.hopSpeedBase + cfg.hopSpeedNoonBonus * W;
          // Slight erratic lateral weave so hops feel skittish
          const side = (Math.random() - 0.5) * 0.35;
          const dirX = dx * inv - dz * inv * side;
          const dirZ = dz * inv + dx * inv * side;
          const dl = Math.hypot(dirX, dirZ) || 1;
          s.yaw = Math.atan2(dirX, dirZ);
          launchHop(s, dirX / dl, dirZ / dl, hopSpd, cfg.hopVy);
        }
      } else if (s.state === 'hop' || s.state === 'knockback') {
        s.vel.y -= cfg.gravity * dt;
        s.pos.addScaledVector(s.vel, dt);

        // Stretch while airborne, strands trail behind velocity
        const vyNorm = clamp(s.vel.y / cfg.hopVy, -1, 1);
        s.scaleY = lerp(s.scaleY, 1.24 - Math.abs(vyNorm) * 0.04, clamp(dt * 12, 0, 1));
        s.scaleX = lerp(s.scaleX, 0.87, clamp(dt * 12, 0, 1));
        s.bodyPivot.rotation.x = clamp(s.vel.y * -0.05, -0.22, 0.22);

        // Transform world velocity into local XZ for vertex shader trailing strands
        const cy = Math.cos(s.yaw);
        const sy = Math.sin(s.yaw);
        const localVx = cy * s.vel.x - sy * s.vel.z;
        const localVz = sy * s.vel.x + cy * s.vel.z;
        trailX = clamp(-localVx * 0.026, -0.18, 0.18);
        trailZ = clamp(-localVz * 0.026, -0.18, 0.18);
        flare = -0.35;

        // Contact attack during forward hop
        if (s.state === 'hop' && player.alive && s.hitCooldown <= 0) {
          const curDistXZ = Math.hypot(pPos.x - s.pos.x, pPos.z - s.pos.z);
          if (curDistXZ < cfg.contactRadius && Math.abs(s.pos.y - pPos.y) < 1.3) {
            s.hitCooldown = 0.9;
            damagePlayer?.(cfg.contactDamage, s.pos.clone());
            sfx?.play?.('strawling_attack', s.pos);
            // Knockback hop away from player
            const awayX = s.pos.x - pPos.x;
            const awayZ = s.pos.z - pPos.z;
            const al = Math.hypot(awayX, awayZ) || 1;
            s.state = 'knockback';
            s.stateT = 0;
            s.vel.set((awayX / al) * cfg.knockbackSpeed, cfg.knockbackVy, (awayZ / al) * cfg.knockbackSpeed);
          }
        }

        const gy = groundHeight(s.pos.x, s.pos.z);
        if (s.pos.y <= gy && s.vel.y <= 0) {
          s.pos.y = gy;
          s.vel.set(0, 0, 0);
          s.state = 'land';
          s.stateT = 0;
          s.scaleY = 0.65;
          s.scaleX = 1.26;
          s.bodyPivot.rotation.set(0, 0, 0);
          s.pauseDur = lerp(cfg.landPauseMax, cfg.landPauseMin, W) * rnd(0.85, 1.15);
          // Small dust puff on landing
          fx.spawnDust(_v1.set(s.pos.x, gy + 0.04, s.pos.z), 6, 0xcab584, {
            speed: 1.35,
            scale: 1.0,
            life: 0.55,
            gravity: 0.7,
            drag: 3.2,
            upBias: 0.25,
          });
        }
      } else if (s.state === 'land') {
        s.pos.y = groundHeight(s.pos.x, s.pos.z);
        s.scaleY = lerp(s.scaleY, 1.0, clamp(dt * 12, 0, 1));
        s.scaleX = lerp(s.scaleX, 1.0, clamp(dt * 12, 0, 1));
        flare = clamp(1 - s.stateT / 0.15, 0, 1) * 0.9;
        if (s.stateT >= s.pauseDur) {
          if (!player.alive || distXZ > wakeDist * 2.4) {
            s.state = 'dormant';
            s.eyesGroup.visible = false;
            s.eyeOpen = 0;
          } else {
            s.state = 'crouch';
          }
          s.stateT = 0;
        }
      }

      s.mat.userData.uMotion.value.set(trailX, trailZ, flare, elapsed + s.seed);
      s.mat.userData.uFlash.value = s.flash;
      syncTransform(s);
    }

    root.updateMatrixWorld(true);
  }

  function appendTargets(out) {
    for (const s of strawlings) {
      if (!s.active || s.state === 'retreat') continue;
      out.push({ object: s.hitbox, head: false, enemy: s });
    }
  }

  function spawnDebug(origin, forward) {
    reset();
    const s = strawlings[0];
    const x = origin.x + forward.x * 5.2 - forward.z * 1.4;
    const z = origin.z + forward.z * 5.2 + forward.x * 1.4;
    spawnOne(s, origin, new THREE.Vector3(x, groundHeight(x, z), z), true);
    root.updateMatrixWorld(true);
  }

  function reset() {
    for (const s of strawlings) despawn(s);
  }

  function aliveCount() {
    let n = 0;
    for (const s of strawlings) if (s.active) n++;
    return n;
  }

  return {
    root,
    update,
    hit,
    appendTargets,
    spawnDebug,
    reset,
    aliveCount,
    _pool: strawlings,
  };
}
