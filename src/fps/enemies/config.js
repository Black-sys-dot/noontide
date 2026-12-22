/**
 * Shared tuning constants and math helpers for NOONTIDE micro v1 small shootable enemies.
 * All distances are in metres, time in seconds, angles in radians.
 */

export const ENEMY_CFG = {
  // Sun-scaling thresholds (getSunweight() returns 0..1)
  sun: {
    mothMinW: 0.14,       // below this, moths retreat/fade
    strawMinW: 0.12,      // below this, strawlings burrow/retreat
    maskMinW: 0.32,       // masks appear from late morning (~W >= 0.32..0.35)
    maskRetreatW: 0.18,   // masks retreat at dusk when W falls below this
  },

  moths: {
    maxPool: 44,
    wingspan: 0.34,       // ~18 cm wingspan
    bodyLen: 0.065,
    hitboxRadius: 0.26,
    minCountAtLowSun: 4,
    minNoonCount: 20,
    maxNoonCount: 40,
    flapHz: 14,           // ~14 Hz wingbeat
    orbitMinR: 4.5,
    orbitMaxR: 14,
    despawnR: 52,
    hoverMinH: 1.0,
    hoverMaxH: 3.3,
    boidsSpeed: 4.4,
    diveSpeedBase: 9.5,
    diveSpeedNoonBonus: 3.0,
    diveIntervalMin: 3.2,
    diveIntervalMax: 5.8,
    diveGroupMin: 1,
    diveGroupMax: 3,
    diveTelegraphDur: 0.45,
    diveMaxDur: 2.3,
    contactRadius: 0.72,
    lensDist: 1.6,        // closest approach to the camera; a dive bursts here
    contactDamage: 3,
    hp: 20,               // 1 hit kills (revolver/arcflare deals 25..50)
  },

  strawlings: {
    maxPool: 8,
    height: 0.45,         // ~45 cm tall
    hitboxW: 0.38,
    hitboxH: 0.52,
    minCount: 4,
    maxCount: 8,
    spawnMinR: 15,
    spawnMaxR: 36,
    despawnR: 58,
    wakeDistBase: 10.5,
    wakeDistNoon: 13.5,   // ~12 m average ambush radius
    twitchDur: 0.36,
    crouchDur: 0.16,
    hopVy: 4.1,
    hopSpeedBase: 5.4,
    hopSpeedNoonBonus: 1.8,
    gravity: 16.0,
    landPauseMin: 0.22,
    landPauseMax: 0.48,
    contactRadius: 1.05,
    contactDamage: 6,
    knockbackVy: 3.6,
    knockbackSpeed: 5.8,
    hp: 50,               // 2 hits at 25 dmg kill
  },

  masks: {
    maxPool: 5,
    height: 0.45,         // matches manifest real_world_height_m
    bodyHitboxSize: [0.38, 0.48, 0.24],
    eyeHitboxSize: [0.24, 0.13, 0.16],
    eyeHitboxOffset: [0, 0.045, 0.08],
    minCount: 2,
    maxCount: 3,
    spawnMinR: 16,
    spawnMaxR: 34,
    despawnR: 56,
    hoverHeight: 1.56,
    bobAmp: 0.09,
    bobFreq: 1.55,
    driftSpeedBase: 2.5,
    driftSpeedNoonBonus: 1.1,
    pauseDist: 6.2,
    pauseDurBase: 0.75,
    pauseDurMin: 0.42,
    lungeSpeed: 15.5,
    lungeDur: 0.55,
    recoverDur: 0.65,
    fleeDur: 1.35,
    fleeSpeed: 7.4,
    contactRadius: 2.3,   // from the head: the lunge lands before the mask fills the view
    lensDist: 2.2,        // closest approach to the camera
    contactDamage: 8,
    hp: 75,               // 3 body hits at 25 dmg, or 1 eye headshot (x3 = 75+)
    headDamageMul: 3,
    shatterMin: 8,
    shatterMax: 14,
    glbUrl: '/assets/pallid_mask/pallid_mask_lod0.glb',
  },
};

export const TAU = Math.PI * 2;

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);

export const lerp = (a, b, t) => a + (b - a) * t;

export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const rnd = (a, b) => a + Math.random() * (b - a);

export const angDiff = (a, b) => ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
