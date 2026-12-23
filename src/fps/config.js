/**
 * FPS micro v1 config. ONE entry selects the viewmodel: `active`. Each profile has the GLB path, the node-name map and the ammo model.
 * The Arcflare Pistol GLB is loaded if public/assets/weapons/arcflare_fp.glb exists (optional arcflare_fp.json may override `nodes`); until then
 * the brass revolver (already loaded by demo.js as vmWeapons.revolver) is the fallback. Nodes are animated only if present in the GLB.
 */
export const FPS_CFG = {
  active: 'arcflare',
  vmFov: 55, vmEnv: 1.0, vmExposure: 1.1, emissiveScale: 0.5,   // viewmodel pass: own camera FOV, env + exposure trims, emissive tame factor
  whitePanel: { lo: 0.45, hi: 0.8, tint: [0.86, 0.83, 0.81] },   // multiplies bright, unsaturated albedo texels toward a warm off-white (~#dbd4cf)
  mag: 6, fireInterval: 0.35, range: 140,
  damageHeadMul: 2, shatterPoints: 4,           // body hit = 1 pt, head = 2 pts; 4 pts shatters a Saint (4 body or 2 head hits)
  spreadHip: 0.011, spreadAds: 0.0018,
  dayLen: 480, hourStart: 5.0, hourEnd: 19.5,   // compressed day (seconds, hours)
  kingHour: 18.6, noonHour: [11.4, 12.9],
  hp: 100, regenShade: 5, regenDelay: 3, tonicHeal: 35, tonicCooldown: 5, autoReload: true, showCharm: false, // Q = field tonic (test build: unlimited, 5 s cooldown)
  saintDamage: 15, noonwifeDamage: 30, noonwifeStagger: 2, enemyDamage: 0.5, // enemyDamage scales moth / strawling / mask hits
  profiles: {
    arcflare: {
      label: 'Arcflare Pistol', kind: 'cell', mag: 8, reload: 1.65, glb: '/assets/weapons/arcflare_fp.glb', json: '/assets/weapons/arcflare_fp.json',
      length: 0.26, barrel: '-z',                  // glTF convention: barrel points to -Z; the loader flips it for the viewmodel
      offset: [0, 0, 0], adsOffset: [0, 0, 0],   // tunable camera-space hip / ADS offsets (x right, y up, z forward)
      nodes: { trigger: 'trigger', muzzle: 'muzzle_core', charm: 'charm', cell: 'cell', strips: 'emissive_strips' },
      axes: { trigger: 'x', cellDir: [0, -0.94, 0.35] }, triggerPull: 0.31, cellTravel: 0.045,
      pose: { hip: [0.275, -0.270, -0.74], hipRot: [-0.065, 0.35, -0.11], ads: [0.0, -0.128, -0.62], kickZ: 0.03, kickP: -0.06 },
    },
    revolver: {
      label: 'Brass Revolver', kind: 'cylinder', mag: 6, reload: 2.5,
      nodes: { cylinder: 'cylinder', hammer: 'hammer', trigger: 'trigger', gate: 'loading_gate' },
      axes: { cylinder: 'z', hammer: 'x', trigger: 'x', gate: 'y' }, hammerCocked: -0.9, triggerPull: -0.35, gateOpen: 1.3,
    },
  },
};
