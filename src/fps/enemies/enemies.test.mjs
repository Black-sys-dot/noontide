import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEnemies } from './index.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 1000);
camera.position.set(0, 1.62, 0);
camera.updateMatrixWorld(true);

let sunWeight = 0.0;
const player = { pos: new THREE.Vector3(0, 0, 0), alive: true };
const hitsTaken = [];
const sfxLog = [];

const enemies = createEnemies({
  scene,
  camera,
  groundHeight: (x, z) => Math.sin(x * 0.05) * 0.2 + Math.cos(z * 0.05) * 0.2,
  getSunweight: () => sunWeight,
  getPlayer: () => player,
  damagePlayer: (amount, sourcePos) => hitsTaken.push({ amount, sourcePos: sourcePos?.clone?.() }),
  sfx: { play: (name, pos) => sfxLog.push({ name, pos }) },
});

// 1. Dawn: sunweight ~ 0 => no enemies active
for (let i = 0; i < 10; i++) enemies.update(1 / 30);
assert.equal(enemies.count(), 0, 'dawn should have 0 enemies');

// 2. Noon: sunweight = 0.95 => moths (20-40), strawlings (4-8), masks (2-5)
sunWeight = 0.95;
for (let i = 0; i < 90; i++) enemies.update(1 / 30);

const sub = enemies._sub;
const mothCount = sub.moths.aliveCount();
const strawCount = sub.strawlings.aliveCount();
const maskCount = sub.masks.aliveCount();
assert.ok(mothCount >= 20 && mothCount <= 40, `expected 20..40 moths at noon, got ${mothCount}`);
assert.ok(strawCount >= 4 && strawCount <= 8, `expected 4..8 strawlings at noon, got ${strawCount}`);
assert.ok(maskCount >= 2 && maskCount <= 5, `expected 2..5 masks at noon, got ${maskCount}`);
assert.equal(enemies.count(), mothCount + strawCount + maskCount);

// 3. targets() structure + head flag check + Raycaster intersection check
const tgts = enemies.targets();
assert.ok(tgts.length > 0, 'targets() must be non-empty at noon');
for (const t of tgts) {
  assert.ok(t.object && t.object.isObject3D, 'target.object must be a THREE.Object3D');
  assert.equal(typeof t.head, 'boolean', 'target.head must be a boolean');
  assert.ok(t.enemy, 'target.enemy must be defined');
}
const headTargets = tgts.filter((t) => t.head === true);
assert.equal(headTargets.length, maskCount, 'each Pallid Mask must expose one head:true eye target');

// Verify Raycaster can hit a target's object directly
const sampleTarget = headTargets[0];
const wp = new THREE.Vector3();
sampleTarget.object.getWorldPosition(wp);
const rc = new THREE.Raycaster(camera.position.clone(), wp.clone().sub(camera.position).normalize(), 0.01, 200);
const rayHits = rc.intersectObject(sampleTarget.object, true);
assert.ok(rayHits.length > 0, 'Raycaster must intersect invisible hitbox mesh');

// 4. Hit reactions & kill thresholds
// 4a. Noon Moth: 1 hit kills
const mothTarget = enemies.targets().find((t) => t.enemy.kind === 'noon_moth');
assert.ok(mothTarget, 'must find a noon_moth target');
const mothRes = enemies.hit(mothTarget, 25, mothTarget.enemy.pos.clone(), new THREE.Vector3(0, 0, -1));
assert.deepEqual(mothRes, { killed: true }, 'Noon Moth must die in 1 hit');

// 4b. Strawling: 2 hits kill
const strawTarget = enemies.targets().find((t) => t.enemy.kind === 'strawling');
assert.ok(strawTarget, 'must find a strawling target');
const strawRes1 = enemies.hit(strawTarget, 25, strawTarget.enemy.pos.clone(), new THREE.Vector3(0, 0, -1));
assert.deepEqual(strawRes1, { killed: false }, 'Strawling survives 1st hit');
const strawRes2 = enemies.hit(strawTarget, 25, strawTarget.enemy.pos.clone(), new THREE.Vector3(0, 0, -1));
assert.deepEqual(strawRes2, { killed: true }, 'Strawling dies on 2nd hit');

// 4c. Pallid Mask: 3 body hits kill
const maskBodyTargets = enemies.targets().filter((t) => t.enemy.kind === 'pallid_mask' && !t.head);
assert.ok(maskBodyTargets.length >= 2, 'must find at least 2 pallid_mask body targets');
const maskBody = maskBodyTargets[0];
assert.deepEqual(enemies.hit(maskBody, 25, maskBody.enemy.pos.clone(), new THREE.Vector3(0, 0, -1)), { killed: false }, 'Mask survives body hit 1');
assert.equal(maskBody.enemy.crackMesh.visible, true, 'Mask reveals crack mesh on hit');
assert.equal(maskBody.enemy.state, 'flee', 'Mask flees briefly when shot');
assert.deepEqual(enemies.hit(maskBody, 25, maskBody.enemy.pos.clone(), new THREE.Vector3(0, 0, -1)), { killed: false }, 'Mask survives body hit 2');
assert.deepEqual(enemies.hit(maskBody, 25, maskBody.enemy.pos.clone(), new THREE.Vector3(0, 0, -1)), { killed: true }, 'Mask shatters on body hit 3');

// 4d. Pallid Mask: 1 eye-area headshot kills
const maskHead = enemies.targets().find((t) => t.enemy.kind === 'pallid_mask' && t.head === true);
assert.ok(maskHead, 'must find a pallid_mask head target');
assert.deepEqual(enemies.hit(maskHead, 25, maskHead.enemy.pos.clone(), new THREE.Vector3(0, 0, -1)), { killed: true }, 'Mask dies in 1 eye-area headshot');

// Verify FX update runs cleanly after kills/shatter
for (let i = 0; i < 30; i++) enemies.update(1 / 30);

// 5. Dusk retreat: sunweight drops -> enemies retreat and despawn
sunWeight = 0.05;
for (let i = 0; i < 120; i++) enemies.update(1 / 30);
assert.equal(enemies.count(), 0, 'all enemies should retreat/fade away at dusk');

// 6. Reset check
sunWeight = 0.9;
for (let i = 0; i < 30; i++) enemies.update(1 / 30);
assert.ok(enemies.count() > 0, 'enemies respawn when sun rises');
enemies.reset();
assert.equal(enemies.count(), 0, 'reset() must clear all enemies');
assert.equal(enemies.targets().length, 0, 'targets() must be empty after reset()');

console.log(`PASS enemies.test.mjs (noon counts: moths=${mothCount}, strawlings=${strawCount}, masks=${maskCount}, sfx=${sfxLog.length})`);
