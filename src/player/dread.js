/**
 * Pure Dread-meter model (GDD 3): 0..100, driven by exposure x Sunweight.
 *   rise  : +4/s at zenith (S>0.6, scaled by (S-0.6)/0.4) while in direct sun (scaled by exposure)
 *   fall  : up to -8/s in shade (E<0.5), -1.5/s idle decay when sun is weak, lantern -4/s
 *   100   : whiteout, aim sway, whispers, monsters +50% detection ("maxed")
 *   100 for 8 s : bleach-out
 * Kept free of three/DOM so it can be unit-tested in node.
 */
export const DREAD = { max: 100, riseZenith: 4, shadeFall: 8, idleFall: 1.5, lanternFall: 4, bleachAfter: 8, stages: [0.33, 0.66, 1.0] };
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Net dread change per second. exposure & weight in 0..1. */
export function dreadRate(exposure, weight, { lantern = false, glareMul = 1 } = {}) {
  const e = sat(exposure) * glareMul;
  const drive = weight > 0.6 ? DREAD.riseZenith * sat((weight - 0.6) / 0.4) * e : 0;
  let rate = drive;
  if (drive <= 0) rate -= DREAD.idleFall;
  rate -= 2 * DREAD.shadeFall * Math.max(0, 0.5 - sat(exposure));
  if (lantern) rate -= DREAD.lanternFall;
  return rate;
}
/** Stage 0 calm, 1 uneasy (>=33), 2 rattled (>=66), 3 maxed (>=100). */
export function dreadStage(v) { return v >= 100 ? 3 : v >= 66 ? 2 : v >= 33 ? 1 : 0; }

export class DreadMeter {
  constructor() { this.value = 0; this.maxedFor = 0; this.stage = 0; this.bleach = false; }
  /** Returns true the frame a bleach-out should trigger. */
  step(dt, exposure, weight, opts) {
    this.value = Math.min(DREAD.max, Math.max(0, this.value + dreadRate(exposure, weight, opts) * dt));
    this.stage = dreadStage(this.value);
    if (this.value >= DREAD.max - 1e-6) this.maxedFor += dt; else this.maxedFor = Math.max(0, this.maxedFor - dt * 2);
    if (this.maxedFor >= DREAD.bleachAfter && !this.bleach) { this.bleach = true; return true; }
    return false;
  }
  reset(v = 60) { this.value = v; this.maxedFor = 0; this.bleach = false; this.stage = dreadStage(v); }
  /** 0..1 intensity used by FX (sway, whiteout). */
  get level() { return this.value / DREAD.max; }
  get maxed() { return this.value >= DREAD.max - 1e-6; }
}
