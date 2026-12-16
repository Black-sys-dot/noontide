/**
 * Live creatures for the showcase: the real src/monsters state machines (noonwife glide/freeze/lurch/scythe, hollow saint weeping-angel,
 * king on the ridge, glarekin skitter/pounce) driven by the monsters module with the demo's ground heightfield and the player/camera state.
 * Monsters never kill: a hit becomes a camera shake + red vignette and the player's hp is refilled. ?calm = no AI (demo.js keeps the static statues).
 */
import * as THREE from 'three';
import monstersFactory from '../monsters/monsters.js';

const ZONE = { x: 455, z: -545, r: 95 }; // contained stalking zone (north of the camp, away from the START trail)

export async function initCreatures({ ctx, mm, ground, tune, P, KING, state, bus, camera }) {
  // the monsters' env reads world.groundHeight: give it the demo's sculpted ground so they stand on the real surface
  const W = mm.get('world'); W.groundHeight = (x, z) => ground.height(x, z);
  const mod = mm.register(monstersFactory); await mod.init();
  mod.features.echoStag = false;
  for (const d of Object.values(mod.directors)) if (d) d.update = () => {}; // no random director spawns: only the cast below
  const cast = [];
  const spawn = (kind, x, z, opts = {}, home = true) => {
    const m = mod.spawn(kind, new THREE.Vector3(x, 0, z), { persistent: true, ...opts });
    m.demoHome = home ? { x, z } : null; tune(m.group); cast.push(m); return m;
  };
  let noonwife = null; // spawned lazily at ~55 m from the player once he is near the zone (a hunt started from 100 m away is lost at once)
  const saint = spawn('hollow_saint', ZONE.x - 45, ZONE.z + 10, { state: 'approach', slot: 0 });
  const saint2 = spawn('hollow_saint', ZONE.x + 40, ZONE.z + 70, { state: 'approach', slot: 1 });
  const king = spawn('king_in_yellow', KING.x, KING.z, { mode: 'glimpse', ttl: 1e9 }, false);
  const glare = null; // glarekin removed from the demo: static mesh, no locomotion animation yet (add back only when properly animated)
  // the King never leaves his crest (the module's approach-vanish stays; he is re-posed when it ends)
  state.player.hp = 100;
  // ---- hit feedback: shake + vignette, never lethal
  const vg = document.createElement('div'); vg.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 38%,rgba(150,10,5,0.78) 100%)';
  document.body.appendChild(vg);
  let shake = 0, vgA = 0, grace = 0; const gm = { on: false }; // gm.on: src/fps game owns hp / spawns
  const onHurt = () => { if (grace > 0) return; grace = gm.on ? 0.4 : 1.8; shake = gm.on ? 0.5 : 1; vgA = gm.on ? 0 : 1; if (!gm.on) state.player.hp = 100; };
  bus.on('player:hurt', onHurt);
  const o = new THREE.Vector3();
  return {
    mod, cast, spawn, tune, get gameMode() { return gm.on; }, set gameMode(v) { gm.on = !!v; }, noonwife: null, saint, saint2, king, glare, ZONE,
    /** after the module update: leash the stalkers to the zone, refill hp, keep the King on his crest */
    update(dt) {
      grace -= dt; if (!gm.on && state.player.hp < 100) state.player.hp = 100;
      for (const m of cast) {
        if (!m.demoHome || m.removing) continue;
        const dx = m.pos.x - ZONE.x, dz = m.pos.z - ZONE.z, d = Math.hypot(dx, dz);
        if (d > ZONE.r) { const k = ZONE.r / d; m.pos.x = ZONE.x + dx * k; m.pos.z = ZONE.z + dz * k; m.pos.y = ground.height(m.pos.x, m.pos.z); m.sync?.(); }
      }
      { const k = this.king; if (k && !k.removing && !k.vanishing && Math.hypot(k.pos.x - KING.x, k.pos.z - KING.z) > 2) { k.pos.x = KING.x; k.pos.z = KING.z; k.pos.y = ground.height(KING.x, KING.z); k.sync?.(); } } // he stays at his crest
      const glare = this.glare; if (glare && !glare.removing) { const dx = glare.pos.x - ZONE.x, dz = glare.pos.z - ZONE.z; if (Math.hypot(dx, dz) > ZONE.r + 40) { glare.pos.x = ZONE.x; glare.pos.z = ZONE.z; } }
      // a dissolved glarekin / a vanished noonwife / King is replaced so the demo keeps living
      for (const [m, kind, x, z, opts, name] of [[this.king, 'king_in_yellow', KING.x, KING.z, { mode: 'glimpse', ttl: 1e9 }, 'king']]) {
        if (!gm.on && m.removing && !this['_r' + name]) { this['_r' + name] = 4; }
        if (this['_r' + name] > 0 && (this['_r' + name] -= dt) <= 0) { const n = spawn(kind, x, z, opts, kind === 'noonwife'); this['_r' + name] = 0; if (name === 'noonwife') this.noonwife = n; else if (name === 'glare') this.glare = n; else this.king = n; }
      }
      { const nw = this.noonwife; const near = Math.hypot(P.x - ZONE.x, P.z - ZONE.z) < ZONE.r + 30;
        if (!gm.on && (!nw || nw.removing) && near) { this._nwT = (this._nwT ?? 3) - dt; if (this._nwT <= 0) { this._nwT = 6; const a = Math.random() * 6.28; let x = P.x + Math.sin(a) * 55, z = P.z + Math.cos(a) * 55; const dx = x - ZONE.x, dz = z - ZONE.z, d = Math.hypot(dx, dz); if (d > ZONE.r) { x = ZONE.x + dx / d * ZONE.r; z = ZONE.z + dz / d * ZONE.r; } this.noonwife = spawn('noonwife', x, z, { state: 'hunt', omenDur: 0 }); } } }
      shake = Math.max(0, shake - dt * 1.6); vgA = Math.max(0, vgA - dt * 1.1); vg.style.opacity = String(Math.min(1, vgA));
    },
    /** call after the camera is placed */
    applyShake(t) { if (shake <= 0) return; const a = shake * shake * 0.09; camera.rotation.x += Math.sin(t * 61) * a; camera.rotation.z += Math.sin(t * 47 + 1) * a * 1.2; camera.rotation.y += Math.sin(t * 53 + 2) * a * 0.6; o.set(0, 0, 0); },
  };
}
