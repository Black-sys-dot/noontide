/** The Fool's moves as numbers: every clip returns a flat pose (the parameters jesterMoves.js turns into bones). Pure JS, any time, any frame rate.
 *  Metres, radians, root space: +Z forward, +Y up; side L is at -X, side R at +X ("out" values are mirrored for you).
 *  Feet are given by the BALL of the foot (that is what stays on the ground), arms by joint angles or a wrist target (ik 0..1; the target travels with him). */
export const SIDES = ['L', 'R'];
export const BALL = { x: 0.315, y: 0.09, z: 0.08 };

const BASE = {
  // hips: offset from rest, extra turns; sway = the whole figure leaning from the ankles
  hx: 0, hy: 0, hz: 0, hyaw: 0, hpitch: 0, hroll: 0, swayX: 0, swayZ: 0,
  bend: 0, twist: 0, side: 0, bendHi: 0,
  look: 1, headPitch: 0, headYaw: 0, headRoll: 0, pull: 0, turn: 0, wheel: 0, cy: 1.75, chain: 0, landL: 0, landR: 0, upr: 0, landZ: 0,

  balloon: 0, air: 0, eyes: 0,
  // horn tear: hands on the horn (gripL/R), pulling at it; cartwheel: turn side-on, wheel angle, centre height; whip: chain in hand
};
const SIDE = {
  // foot: out = distance from the centre line, z forward, y height of the ball; yaw turns the toe out (+), pitch lifts the heel (+)
  fo: 0.3, fz: 0.08, fy: 0.09, fyaw: 0, fpitch: 0, toeFree: 0, knee: 0,
  // arm: side raise, forward raise, twist (+ turns the palm forward), elbow bend, elbow inwards, forearm twist, hand
  sh: 0, shf: 0, aSide: 0, aFwd: 0, aTwist: 0, elbow: 0.08, elIn: 0, fTwist: 0, wFlex: 0, wSide: 0,
  // arm aimed at a place instead (ik 0..1): wrist target (tx out, ty, tz), elbow pole (px out, py, pz)
  ik: 0, tx: 0.35, ty: 1.6, tz: 0.1, px: 1, py: -0.2, pz: -0.8, grip: 0,
  // fingers thumb..little: -1 fist, 0 loose, 1 flat and spread
  f0: 0, f1: 0, f2: 0, f3: 0, f4: 0, spread: 0,
};
export const KEYS = [...Object.keys(BASE), ...SIDES.flatMap((s) => Object.keys(SIDE).map((k) => k + s))];
/** {hy: -0.2, aSide: 0.3 (both sides), aFwdR: -1} -> full pose on top of `from` */
export function pose(o = {}, from = null) {
  const p = from ? { ...from } : { ...BASE };
  if (!from) for (const s of SIDES) for (const [k, v] of Object.entries(SIDE)) p[k + s] = v;
  for (const [k, v] of Object.entries(o)) if (k in SIDE && !(k in BASE)) { p[k + 'L'] = v; p[k + 'R'] = v; }
  for (const [k, v] of Object.entries(o)) if (k in p) p[k] = v; else if (!(k in SIDE)) throw new Error('unknown pose value ' + k);
  return p;
}
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (x) => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };

/** monotone cubic through (ts, vs): equal neighbours stay dead still, no overshoot unless a key asks for it */
function curve(ts, vs) {
  const n = ts.length, m = new Float64Array(n), d = [];
  for (let i = 0; i < n - 1; i++) d.push((vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]));
  for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const w1 = 2 * (ts[i + 1] - ts[i]) + ts[i] - ts[i - 1], w2 = ts[i + 1] - ts[i] + 2 * (ts[i] - ts[i - 1]); m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  return (t) => {
    if (t <= ts[0]) return vs[0]; if (t >= ts[n - 1]) return vs[n - 1];
    let i = 0; while (t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
    return vs[i] * (2 * u3 - 3 * u2 + 1) + m[i] * h * (u3 - 2 * u2 + u) + vs[i + 1] * (-2 * u3 + 3 * u2) + m[i + 1] * h * (u3 - u2);
  };
}
/** keys: [time, {values changed at this key}] - each key is the whole state, so a value not named stays still. lag: {name: seconds} overlap. */
function keyed(start, keys, lag = {}) {
  const ts = [], poses = []; let cur = start;
  for (const [t, o] of keys) { cur = pose(o, cur); ts.push(t); poses.push(cur); }
  const tracks = KEYS.map((k) => { const vs = poses.map((p) => p[k]); return vs.every((v) => v === vs[0]) ? vs[0] : curve(ts, vs); });
  const lags = KEYS.map((k) => lag[k] ?? lag[k.replace(/[LR]$/, '')] ?? 0);
  return (t) => { const p = {}; for (let i = 0; i < KEYS.length; i++) p[KEYS[i]] = typeof tracks[i] === 'number' ? tracks[i] : tracks[i](t - lags[i]); return p; };
}
/** a damped swing that starts from nothing: for shocks and settles */
const ring = (t, f, d) => (t <= 0 ? 0 : Math.sin(t * f * 2 * Math.PI) * Math.exp(-t / d) * smooth(t / 0.05));

// ------------------------------------------------------------------ the stance he returns to: feet close, one a little ahead, weight on the back leg
export const STANCE = pose({
  hy: -0.05, hx: 0.025, hroll: -0.015, bend: -0.02, foL: 0.25, fzL: 0.16, foR: 0.27, fzR: 0.04, fyawL: -0.05,
  aSide: 0.06, aFwd: -0.02, elbow: 0.16, aTwistL: 0.1, aTwistR: 0.1, wFlex: 0.06, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25,
});

// ------------------------------------------------------------------ 1. IDLE  (8 s loop)
export const IDLE_LEN = 8;
const idleHead = keyed(pose({ headRoll: -0.52, headPitch: 0.05 }, STANCE), [
  [0, {}], [1.0, {}], [3.1, { headRoll: 0, headPitch: 0 }],              // the tilt is taken back so slowly that it is hardly seen
  [4.55, {}],
  [4.69, { headRoll: -0.585, headPitch: 0.06 }], [4.86, { headRoll: -0.505, headPitch: 0.05 }], [5.02, { headRoll: -0.52 }], [8, {}],   // SNAP, and it stays
]);
// the fingers of the right hand open one after another, little finger first, and curl back together
const idleHand = keyed(STANCE, [
  [0, {}], [1.3, {}], [1.75, { f4R: 1, aFwdR: 0.2, elbowR: 0.55, aSideR: 0.16, aTwistR: 0.85, fTwistR: 0.7 }], [2.0, { f3R: 1, spreadR: 0.3 }], [2.25, { f2R: 1, spreadR: 0.6 }], [2.5, { f1R: 1, spreadR: 0.85 }], [2.8, { f0R: 0.9, spreadR: 1, wFlexR: -0.22 }],
  [5.6, {}], [6.9, { f0R: 0, f1R: -0.1, f2R: -0.15, f3R: -0.2, f4R: -0.25, spreadR: 0, wFlexR: 0.06, aFwdR: -0.02, elbowR: 0.16, aSideR: 0.06, aTwistR: 0.1, fTwistR: 0 }], [8, {}],
]);
export function idle(t) {
  t = ((t % IDLE_LEN) + IDLE_LEN) % IDLE_LEN;
  const p = idleHand(t), head = idleHead(t), w = (2 * Math.PI * t) / IDLE_LEN;
  p.headRoll = head.headRoll; p.headPitch = head.headPitch;
  p.swayZ = 0.020 * Math.sin(w); p.swayX = 0.014 * Math.sin(w + 1.9);        // slow sway from the ankles
  p.bend += 0.008 * Math.sin(2 * w - 0.6);                                    // and hardly any breath
  for (const [s, ph] of [['L', 0.0], ['R', 0.7]]) { p['aFwd' + s] += 0.025 * Math.sin(w - 0.9 + ph); p['aSide' + s] += 0.010 * Math.sin(2 * w + ph); }
  return p;
}

// ------------------------------------------------------------------ 2. STALK WALK: driven by metres, so the feet cannot slide
export const STRIDE = 2.1, DUTY = 0.58;   // metres per two steps; part of the cycle a foot is down
const periodic = (pts) => { const n = pts.length, ts = [], vs = []; for (let k = -1; k <= 1; k++) for (const [t, v] of pts) { ts.push(t + k); vs.push(v); } const c = curve(ts, vs); return (u) => c(((u % 1) + 1) % 1); };
const PITCH = periodic([[0, 0.38], [0.11, 0.0], [0.3, 0.0], [0.45, 0.34], [DUTY, 0.95], [0.72, 0.62], [0.88, 0.2]]);
const LIFT = periodic([[0, 0.028], [0.09, 0], [0.56, 0], [0.64, 0.085], [0.76, 0.19], [0.9, 0.1]]);
function walkFoot(p, s, u) {
  u = ((u % 1) + 1) % 1;
  const zf = 0.5 * STRIDE * DUTY + 0.05, zb = zf - STRIDE * DUTY;
  let z, out = 0.035, swing = 0;
  if (u < DUTY) z = zf - STRIDE * u;
  else {
    const L = 1 - DUTY, v = (u - DUTY) / L, v2 = v * v, v3 = v2 * v, m = -STRIDE * L;     // leaves and lands at ground speed
    z = zb * (2 * v3 - 3 * v2 + 1) + m * (v3 - 2 * v2 + v) + zf * (-2 * v3 + 3 * v2) + m * (v3 - v2);
    swing = Math.sin(Math.PI * v) ** 2;
  }
  p['fz' + s] = z; p['fo' + s] = out + 0.15 * swing;          // lands on the centre line, swings round the other leg
  p['fy' + s] = BALL.y + LIFT(u); p['fpitch' + s] = PITCH(u);
  p['toeFree' + s] = smooth((u - DUTY) / 0.07) * (1 - smooth((u - 0.97) / 0.03)) + (u < 0.08 ? 1 - smooth(u / 0.08) : smooth((u - 0.97) / 0.03));
  p['fyaw' + s] = -0.2 + 0.12 * swing;
}
export function walk(metres) {
  const u = metres / STRIDE, w = 2 * Math.PI * u;
  const p = pose({
    bend: 0.13, bendHi: 0.05, headRoll: -0.14, headPitch: 0.03,
    aSide: 0.09, elbow: 0.22, aTwist: 0.15, wFlex: 0.12, f0: 0.1, f1: 0.15, f2: 0, f3: -0.15, f4: -0.3, spread: 0.3,
  });
  walkFoot(p, 'L', u); walkFoot(p, 'R', u + 0.5);
  p.hy = -0.17 - 0.028 * Math.cos(2 * w);
  p.hx = -0.055 * Math.sin(w + 0.25); p.hroll = 0.05 * Math.sin(w + 0.25);
  p.hyaw = 0.17 * Math.cos(w);                      // pelvis leads with the front foot, the chest goes against it
  p.twist = -0.33 * Math.cos(w - 0.25); p.hz = 0.012 * Math.sin(2 * w);
  p.aFwdL = -0.02 - 0.17 * Math.cos(w - 0.6); p.aFwdR = -0.02 + 0.17 * Math.cos(w - 0.6);
  p.elbowL = 0.24 - 0.10 * Math.cos(w - 1.2); p.elbowR = 0.24 + 0.10 * Math.cos(w - 1.2);
  p.wFlexL = 0.1 + 0.14 * Math.cos(w - 1.7); p.wFlexR = 0.1 - 0.14 * Math.cos(w - 1.7);
  p.side = 0.025 * Math.sin(w - 0.4);
  return p;
}

// ------------------------------------------------------------------ 3. FAKE BOW into GRAB.  Feet and hips are in the clip's own space; travel = how far the root has gone
const GRAB_TRAVEL = curve([0, 3.08, 3.13, 3.19, 3.25, 3.32, 7], [0, 0, 0.42, 1.55, 2.38, 2.6, 2.6]);
const G = 2.6;    // where he ends up
const bowSweepL = { aSideL: 1.0, aFwdL: -1.35, elbowL: 0.18, aTwistL: -0.6, wFlexL: -0.45, f1L: 0.9, f2L: 0.6, f3L: 0.2, f4L: -0.3, spreadL: 0.6, f0L: 0.6 };
const grabKeys = keyed(STANCE, [
  [0, {}],
  // he gathers himself: up and back before going down
  [0.34, { hy: -0.03, bend: -0.09, hz: -0.04, aSide: 0.34, aFwd: -0.2, elbow: 0.45, shL: 0.1, shR: 0.1, f1: 0.5, f2: 0.4, f3: 0.3, f4: 0.2, headPitch: -0.08 }],
  // one foot slides back, one arm sweeps out wide, the other folds across the chest
  [0.70, { fzR: -0.42, fyR: 0.17, fpitchR: 0.55, toeFreeR: 1, foR: 0.3, hy: -0.13, hz: -0.14, bend: 0.3, aSideL: 1.9, aFwdL: 0.35, elbowL: 0.3, aSideR: 0.5, aFwdR: 0.55, elbowR: 1.5 }],
  [1.02, { fzR: -0.74, fyR: 0.09, fpitchR: 0.62, toeFreeR: 0, foR: 0.22, fyawR: 0.25, hy: -0.38, hz: -0.43, hpitch: 0.5, bend: 0.98, bendHi: 0.2, look: 0, headPitch: 0.34, ...bowSweepL,
    aSideR: 0.14, aFwdR: 1.15, elbowR: 1.6, elInR: 0.6, aTwistR: -1.1, wFlexR: 0.2, f1R: 0.3, f2R: 0.1, f3R: -0.2, f4R: -0.4, spreadR: 0.2, shL: 0, shR: 0 }],
  [1.22, { hy: -0.42, bend: 1.06, aSideL: 1.08, aFwdL: -1.5 }],            // overshoot
  [1.42, { hy: -0.40, bend: 1.01, aSideL: 1.02, aFwdL: -1.42 }],            // settle, then nothing moves
  [2.20, {}],
  // the head comes up first, while everything else stays bowed
  [2.42, { look: 1, headPitch: -0.03, headRoll: 0.1 }], [2.52, { headRoll: 0.16 }],
  [2.86, {}],
  // loads: sinks back, arms draw back
  [3.04, { hy: -0.50, hz: -0.40, bend: 0.9, hpitch: 0.42, aSideL: 0.65, aFwdL: 0.35, elbowL: 0.35, aTwistL: 0, aSideR: 0.65, aFwdR: 0.35, elbowR: 0.35, elInR: 0, aTwistR: 0, f1: -0.2, f2: -0.3, f3: -0.4, f4: -0.5, spread: 0, headRoll: 0, txL: 0.58, tyL: 1.28, tzL: -0.34, txR: 0.6, tyR: 1.2, tzR: -0.36, pxL: 1, pyL: 0.25, pzL: -0.45, pxR: 1, pyR: 0.25, pzR: -0.45 }],
  // SHOOTS forward, low and long: front knee deep, back leg stretched out behind, head and both claws far over the front foot
  [3.10, { fzR: -0.2, fyR: 0.22, fpitchR: 1.0, toeFreeR: 1, fzL: 0.55, fyL: 0.3, fpitchL: 0.2, toeFreeL: 1, ikL: 1, ikR: 1 }],
  [3.20, { fzL: G + 0.1, fyL: 0.24, fzR: 1.25, fyR: 0.24, hy: -0.66, hz: 0.06, hpitch: 0.42, bend: 0.68, txL: 1.2, tyL: 1.45, tzL: 0.55, txR: 1.2, tyR: 1.35, tzR: 0.5, pxL: 0.3, pyL: 0.5, pzL: -0.8, pxR: 0.3, pyR: 0.5, pzR: -0.8 }],
  [3.255, { txL: 0.95, txR: 1.0, tzL: 1.5, tzR: 1.42 }],
  [3.31, { fzL: G + 0.74, fyL: 0.09, fpitchL: 0, toeFreeL: 0, foL: 0.24, fzR: G - 1.0, fyR: 0.09, fpitchR: 1.0, toeFreeR: 0, foR: 0.3, fyawR: 0.35, hy: -0.62, hz: 0.12, hpitch: 0.58, bend: 0.6, bendHi: -0.24, headRoll: -0.1, headPitch: -0.05,
    txL: 0.4, tyL: 1.42, tzL: 1.95, txR: 0.46, tyR: 1.12, tzR: 1.86, pxL: 1, pyL: -0.6, pzL: -0.2, pxR: 1, pyR: -0.6, pzR: -0.2,
    f0: 1, f1: 1, f2: 1, f3: 1, f4: 1, spread: 1, wFlexL: -0.45, wFlexR: -0.45, shfL: 0.4, shfR: 0.4, aTwist: 0 }],
  // the claws snap shut
  [3.40, { txL: 0.1, txR: 0.13, tzL: 1.95, tzR: 1.9, f0: -0.6, f1: -0.9, f2: -0.95, f3: -1, f4: -1, spread: 0, wFlexL: 0.25, wFlexR: 0.25, hy: -0.65, hz: 0.12 }],
  [3.52, { txL: 0.15, txR: 0.18, hy: -0.62, hz: 0.07 }],
  [4.35, {}],                                                                                                      // frozen
  // the return is slow and wrong: the legs stand up under him while the claws stay exactly where they were
  [5.25, { hy: -0.42, hz: 0.14, hpitch: 0.3, bend: 0.3, bendHi: 0, headRoll: 0.42, fpitchR: 0.9, tyL: 1.6, tyR: 1.5, tzL: 1.4, tzR: 1.35 }],
  [5.5, { fzR: G - 0.7, fyR: 0.26, fpitchR: 0.6, toeFreeR: 1, hz: 0.2, hx: -0.08 }],
  [5.8, { fzR: G + 0.04, fyR: 0.09, fpitchR: 0, toeFreeR: 0, foR: 0.27, fyawR: 0, hz: 0.02, hx: 0.07, hy: -0.16 }],
  [5.95, {}],
  [6.25, { fzL: G + 0.4, fyL: 0.22, fpitchL: 0.35, toeFreeL: 1, hx: 0.08 }],
  [6.55, { fzL: G + 0.16, fyL: 0.09, fpitchL: 0, toeFreeL: 0, foL: 0.25, hx: 0.025, hy: -0.05, hz: 0, hpitch: 0, bend: -0.02, ikL: 0, ikR: 0, aSide: 0.3, aFwd: 0.25, elbow: 0.5, f0: 0, f1: 0, f2: 0, f3: -0.1, f4: -0.15, wFlexL: 0.06, wFlexR: 0.06, shfL: 0, shfR: 0 }],
  [7.0, { aSide: 0.06, aFwd: -0.02, elbow: 0.16, aTwist: 0.1, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25, headRoll: 0 }],
], { aFwd: 0.015, wFlex: 0.035, f0: 0.02, f1: 0.025, f2: 0.035, f3: 0.045, f4: 0.055 });
export const GRAB = { len: 7.0, travel: GRAB_TRAVEL, hit: 3.36, pose: grabKeys };

// ------------------------------------------------------------------ 4. LEAP and SLAM
const T0 = 1.18;    // leaves the ground
export function leapClip(D = 3.6) {
  // farther means longer in the air, a little higher and a flatter, harder lean
  const far = clamp01((D - 3) / 7), T1 = T0 + 0.9 + 0.3 * far, HIGH = 1.6 + 0.5 * far, X = T1 - 2.18, LEAN = 0.45 + 0.35 * far;
  const flight = (t) => { const u = (t - T0) / (T1 - T0); return u <= 0 || u >= 1 ? 0 : 4 * HIGH * u * (1 - u); };
  const airAt = (t) => { let s = 0; for (let k = -3; k <= 3; k++) s += flight(t + k * 0.012) * (4 - Math.abs(k)); return s / 16; };   // corners rounded over ~70 ms
  const travelU = curve([0, T0 - 0.06, T0 + 0.14, T1 - 0.16, T1 + 0.04, 8], [0, 0, 0.13, 0.9, 1, 1]);
  const lean = curve([0, T0 - 0.12, T0 + 0.1, T0 + 0.42 + 0.3 * X, T1 - 0.16, T1 + 0.08, 8], [0, 0, LEAN, LEAN * 0.75, -0.12, 0, 0]);
  const trail = curve([0, T0 - 0.02, T0 + 0.18, T0 + 0.52 + 0.4 * X, T1 - 0.12, T1, 8], [0, 0, -0.45 - 0.2 * far, -0.15, 0.3, 0, 0]);
  const keys = keyed(STANCE, [
    [0, {}],
    // a little rise first: the arms float out
    [0.30, { hy: -0.03, bend: -0.1, aSide: 0.55, aFwd: 0.35, elbow: 0.4, headPitch: -0.05, f1: 0.6, f2: 0.5, f3: 0.4, f4: 0.3 }],
    // folds deep, like a tool closing
    [0.78, { hy: -0.80, hz: -0.14, hx: 0, hroll: 0, bend: 0.82, bendHi: 0.1, hpitch: 0.22, aSide: 0.55, aFwd: -1.0, elbow: 0.25, knee: 0.35, fpitch: 0.14, headPitch: 0, wFlex: -0.3, f0: 0.4, f1: 0.8, f2: 0.8, f3: 0.8, f4: 0.8, spread: 0.6 }],
    [0.90, { hy: -0.84, bend: 0.86, aFwd: -1.1 }], [1.04, { hy: -0.83, bend: 0.85 }],
    // EXPLODES upward
    [1.17, { hy: 0.02, hz: 0.04, bend: -0.12, bendHi: -0.06, hpitch: 0, fpitch: 1.15, toeFree: 0, aSide: 0.8, aFwd: 0.7, elbow: 0.3, knee: 0 }],
    [1.34, { toeFree: 1, fpitch: 0.9, hy: -0.04, fyL: 0.34, fyR: 0.30, aSide: 1.7, aFwd: 1.6, elbow: 0.5 }],
    // at the top: legs pulled up and out, arms wide, the trousers balloon
    [1.66 + 0.45 * X, { balloon: 1, hy: -0.06, bend: 0.3, bendHi: 0, fyL: 0.86, fyR: 0.72, fzL: 0.34, fzR: 0.05, foL: 0.42, foR: 0.45, knee: 0.8, fpitch: 0.8, aSide: 2.15, aFwd: 0.45, elbow: 0.55, wFlex: -0.55, f0: 1, f1: 1, f2: 1, f3: 1, f4: 1, spread: 1, headPitch: 0.05 }],
    [1.90 + 0.7 * X, { fyL: 0.70, fyR: 0.52, aSide: 2.0, aFwd: 0.9, bend: 0.22, ikR: 0, txR: 0.34, tyR: 1.9, tzR: 0.3 }],
    // legs reach for the ground, right hand raised to strike
    [2.08 + X, { fyL: 0.17, fyR: 0.15, fzL: 0.36, fzR: -0.28, foL: 0.42, foR: 0.46, fpitch: 0.5, knee: 0.3, balloon: 0.7, aSideR: 1.6, aFwdR: 2.2, elbowR: 0.5, hy: -0.05 }],
    [2.18 + X, { fyL: 0.09, fyR: 0.09, fpitch: 0.05, toeFree: 0, hy: -0.52, bend: 0.5 }],
    // the whole weight arrives: hand flat on the ground, the other arm flung back
    [2.31 + X, { hy: -0.92, hz: -0.02, bend: 1.18, bendHi: 0.22, hpitch: 0.26, knee: 0.55, fyawL: 0.2, fyawR: 0.25, balloon: 0.25, ikR: 1, txR: 0.22, tyR: 0.1, tzR: 0.66, pxR: 0.8, pyR: 0.3, pzR: -0.6, wFlexR: -1.15, fpitchR: 0.5,
      aSideL: 0.9, aFwdL: -1.7, elbowL: 0.2, wFlexL: -0.3, headPitch: 0 }],
    [2.46 + X, { hy: -0.88, bend: 1.14, balloon: 0, aSideL: 1.0, aFwdL: -1.9, spreadL: 1 }],
    [2.62 + X, { hy: -0.9, bend: 1.16, aSideL: 0.97, aFwdL: -1.85 }],
    [3.45 + X, {}],                                                                                                             // dead still
    // and rises very slowly, head first staying on you, hand leaving the ground last
    [4.05 + X, { hy: -0.74, bend: 0.95, hpitch: 0.22, headRoll: -0.3 }],
    [4.60 + X, { hy: -0.36, hz: 0, bend: 0.42, bendHi: 0.05, hpitch: 0.12, ikR: 0, aSideR: 0.2, aFwdR: 0.35, elbowR: 0.45, wFlexR: 0.2, aSideL: 0.6, aFwdL: -0.3, elbowL: 0.3, fpitchR: 0, knee: 0.2 }],
    [5.40 + X, { hy: -0.05, hx: 0.025, hroll: -0.015, bend: -0.02, bendHi: 0, hpitch: 0, aSide: 0.06, aFwd: -0.02, elbow: 0.16, wFlex: 0.06, knee: 0, f0: 0, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25, spread: 0 }],
    [5.55 + X, { headRoll: -0.34 }], [6.00 + X, {}],
  ], { aFwd: 0.012, wFlex: 0.03, f1: 0.02, f2: 0.03, f3: 0.04, f4: 0.05 });
  // the feet come to rest where the stance wants them, one small step each while he rises
  const travel = (t) => D * travelU(t);
  return {
    len: 6.0 + X, travel, hit: 2.31 + X, takeoff: T0, land: T1,
    pose(t) {
      const p = keys(t), z = travel(t), a = airAt(t);
      // feet: planted at the start until take-off, planted at the far end from landing; in between they ride with the body
      const carry = t < 1.19 ? 0 : t > T1 - 0.01 ? D : D * smooth((t - 1.19) / (T1 - 1.2));
      p.fzL += carry; p.fzR += carry;
      p.air = a; p.fyL += a; p.fyR += a;
      const bend = lean(t), back = trail(t); p.hpitch += bend; p.hz += 0.22 * bend; p.fzL += back; p.fzR += back * 0.8;
      if (p.ikR > 0 && t < T1 + 0.02) p.tyR += a;
      // the blow goes through him: hips, then chest, then head and arms
      const s = t - T1 - 0.02;
      p.hy += -0.05 * ring(s, 3.6, 0.16); p.bend += 0.11 * ring(s - 0.06, 3.6, 0.17); p.bendHi += 0.10 * ring(s - 0.11, 3.6, 0.18); p.headPitch += 0.16 * ring(s - 0.16, 3.4, 0.2);
      p.aSideL += 0.16 * ring(s - 0.14, 3.2, 0.22);
      // two small steps back into the stance while rising
      const step = (side, a0, a1, z1, fo1) => { const u = smooth((t - a0) / (a1 - a0)); if (u <= 0) return; p['fz' + side] += (D + z1 - p['fz' + side]) * u; p['fo' + side] += (fo1 - p['fo' + side]) * u; p['fyaw' + side] *= 1 - u; const h = Math.sin(Math.PI * clamp01((t - a0) / (a1 - a0))) ** 2; p['fy' + side] += 0.13 * h; p['fpitch' + side] += 0.4 * h; p['toeFree' + side] = Math.max(p['toeFree' + side], h); };
      step('R', 4.25 + X, 4.75 + X, 0.04, 0.27); step('L', 4.85 + X, 5.35 + X, 0.16, 0.25);
      return p;
    },
  };
}

// ------------------------------------------------------------------ 5. HORN TEAR (phase change)
const TEAR = 2.98, DROP = 4.3;
const reachUp = { ikL: 1, ikR: 1, gripL: 1, gripR: 1, pxL: 1, pyL: -0.45, pzL: 0.25, pxR: 1, pyR: -0.7, pzR: 0.55, f0: -0.45, f1: -0.6, f2: -0.65, f3: -0.7, f4: -0.7 };
const tearKeys = keyed(STANCE, [
  [0, {}],
  // hit: the head is knocked back, one flinch, then he is perfectly still
  [0.09, { headPitch: -0.55, headRoll: -0.2, bend: -0.22, hz: -0.07, aSide: 0.5, aFwd: -0.3, elbow: 0.5, spread: 1, f1: 0.8, f2: 0.8, f3: 0.8, f4: 0.8, look: 0.4 }],
  [0.26, { headPitch: -0.4, bend: -0.16 }], [0.5, { headPitch: 0.2, bend: 0.06, hz: 0, aSide: 0.08, aFwd: 0, elbow: 0.14, spread: 0, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25, look: 1 }],
  [1.02, {}],
  // the head jerks sideways
  [1.10, { headRoll: 0.62, headYaw: 0.35, headPitch: 0.05, look: 0.25 }], [1.18, { headRoll: 0.5 }], [1.30, {}],
  // both hands go to the horn
  [1.5, { aSide: 1.2, aFwd: 0.5, elbow: 1.6, aSideR: 0.7, aFwdR: 1.2 }],
  [1.82, { ...reachUp, headRoll: 0.28, headYaw: 0.12, headPitch: 0.16, bend: 0.1, look: 0.55, txL: 0.3, tyL: 2.6, tzL: 0.2, txR: -0.2, tyR: 2.55, tzR: 0.35 }],
  [2.02, { hy: -0.1, bend: 0.2, headRoll: 0.2 }],
  // first pull: the head comes with it
  [2.2, { pull: 1, hy: -0.03, side: 0.34, headRoll: 0.72, bend: -0.05, twist: -0.25, hx: -0.07 }],
  [2.32, { pull: 0.85 }], [2.56, { pull: 0.05, side: -0.04, headRoll: 0.18, bend: 0.2, hy: -0.13, twist: 0.05 }],
  [2.78, { pull: -0.12, hy: -0.22, bend: 0.34, side: -0.12, hx: 0.06, headRoll: 0.02, hpitch: 0.08 }],
  // second pull: it comes off
  [TEAR, { pull: 1, hy: -0.04, bend: -0.14, side: 0.36, twist: -0.35, headRoll: 0.7, hx: -0.08 }],
  [3.14, { gripL: 0, gripR: 0, txL: 0.95, tyL: 2.05, tzL: 0.2, pxL: 0.6, pyL: -1, pzL: -0.3, txR: 0.8, tyR: 1.9, tzR: 0.25, pxR: 1, pyR: -0.6, pzR: -0.3, pull: 0, hy: -0.14, side: 0.22, bend: 0.14, hpitch: 0, headRoll: -0.72, headYaw: -0.3, headPitch: -0.25, look: 0, fyawL: 0.15,
    f0R: 0.6, f1R: 0.9, f2R: 0.9, f3R: 0.8, f4R: 0.7, spreadR: 0.8 }],
  [3.34, { txL: 0.88, tyL: 2.12, headRoll: -0.58 }],
  // he brings it before his face and looks at it
  [3.55, {}],
  [4.0, { txL: 0.08, tyL: 2.34, tzL: 0.72, hx: 0.025, pxL: 1, pyL: -0.8, pzL: 0, ikR: 0, aSideR: 0.1, aFwdR: 0, elbowR: 0.2, f0R: 0, f1R: -0.1, f2R: -0.15, f3R: -0.2, f4R: -0.25, spreadR: 0,
    side: 0, twist: 0, hy: -0.06, bend: 0.14, headRoll: 0.34, headYaw: -0.12, headPitch: 0.42, wFlexL: -0.3 }],
  [4.22, {}],
  // the fingers open
  [DROP + 0.06, { f0L: 1, f1L: 1, f2L: 1, f3L: 0.9, f4L: 0.8, spreadL: 0.8 }],
  [4.55, {}],
  [4.85, { headPitch: 0.75, headRoll: 0.2, headYaw: -0.05, ikL: 0.0, aSideL: 0.1, aFwdL: 0.05, elbowL: 0.2, wFlexL: 0.06, spreadL: 0, f0L: 0, f1L: -0.1, f2L: -0.15, f3L: -0.2, f4L: -0.25, bend: 0.1, hy: -0.05 }],
  [5.2, {}],
  // and only the head comes up, slowly
  [6.1, { headPitch: 0.0, headRoll: -0.2, headYaw: 0, look: 1 }],
  [6.5, {}],
]);
export const TEARCLIP = { len: 6.5, pose: tearKeys, hit: TEAR, tear: TEAR, drop: DROP };

// ------------------------------------------------------------------ 6. STAGGER (hit in the eyes)
const staggerKeys = keyed(STANCE, [
  [0, {}],
  [0.08, { headPitch: -0.6, headRoll: 0.3, look: 0.2, bend: -0.3, hz: -0.14, ikL: 0, aSide: 0.7, aFwd: 0.9, elbow: 1.5, spread: 1, f1: 0.9, f2: 0.9, f3: 0.9, f4: 0.9 }],
  [0.22, { fzR: -0.4, fyR: 0.14, fpitchR: 0.3, toeFreeR: 1, bend: -0.36, hz: -0.22, hy: -0.1, headPitch: -0.2, ikL: 1, txL: 0.07, tyL: 2.66, tzL: 0.22, pxL: 1, pyL: -0.7, pzL: 0.2, f0L: 0.3, f1L: 0.5, f2L: 0.55, f3L: 0.6, f4L: 0.65, spreadL: 0.3, aSideR: 1.3, aFwdR: -0.4, elbowR: 0.6, twist: 0.3 }],
  [0.34, { fzR: -0.55, fyR: 0.09, fpitchR: 0, toeFreeR: 0, hy: -0.14, bend: 0.2, hz: -0.24, headPitch: 0.3, twist: 0.2 }],
  [0.46, { bend: 0.3, headRoll: -0.25 }], [0.55, {}],
  [0.72, { fzR: -0.22, fyR: 0.17, fpitchR: 0.3, toeFreeR: 1, look: 1 }],
  [0.9, { ikL: 0, fzR: 0.04, fyR: 0.09, fpitchR: 0, toeFreeR: 0, hy: -0.05, hz: 0, bend: -0.02, twist: 0, headPitch: 0, headRoll: 0, aSide: 0.06, aFwd: -0.02, elbow: 0.16, elInL: 0, spread: 0, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25 }],
]);
export const STAGGER = { len: 0.9, pose: staggerKeys };

// ------------------------------------------------------------------ 7. BROKEN RUN (5.5 m/s), driven by metres
export const RUN_STRIDE = 3.1, RUN_DUTY = 0.34;
const RPITCH = periodic([[0, 0.25], [0.08, 0.05], [0.2, 0.25], [RUN_DUTY, 1.05], [0.5, 1.2], [0.68, 0.5], [0.86, 0.1]]);
const RLIFT = periodic([[0, 0.02], [0.05, 0], [0.31, 0], [0.42, 0.2], [0.56, 0.46], [0.74, 0.36], [0.9, 0.14]]);
function runFoot(p, s, u) {
  u = ((u % 1) + 1) % 1;
  const zf = 0.55, zb = zf - RUN_STRIDE * RUN_DUTY;
  let z, swing = 0;
  if (u < RUN_DUTY) z = zf - RUN_STRIDE * u;
  else {
    const L = 1 - RUN_DUTY, v = (u - RUN_DUTY) / L, v2 = v * v, v3 = v2 * v, m = -RUN_STRIDE * L * 0.55;
    z = zb * (2 * v3 - 3 * v2 + 1) + m * (v3 - 2 * v2 + v) + zf * (-2 * v3 + 3 * v2) + m * (v3 - v2);
    if (u - RUN_DUTY < 0.08) z = z + (zb - RUN_STRIDE * (u - RUN_DUTY) - z) * (1 - smooth((u - RUN_DUTY) / 0.08));   // leaves at ground speed
    swing = Math.sin(Math.PI * v) ** 2;
    z += -0.5 * Math.sin(Math.PI * clamp01(v / 0.55)) ** 2 + 0.34 * Math.sin(Math.PI * clamp01((v - 0.5) / 0.5)) ** 2;   // long trailing leg, long reach
  }
  p['fz' + s] = z; p['fo' + s] = 0.14 + 0.2 * swing;
  p['fy' + s] = BALL.y + RLIFT(u); p['fpitch' + s] = RPITCH(u);
  p['toeFree' + s] = smooth((u - RUN_DUTY) / 0.1) * (1 - smooth((u - 0.94) / 0.06)); p['fyaw' + s] = -0.3; p['knee' + s] = 0.25;
}
export function run(metres) {
  const u = metres / RUN_STRIDE, w = 2 * Math.PI * u;
  const p = pose({
    bend: 0.72, bendHi: 0.04, hpitch: 0.45, side: 0.12, twist: 0.3, headRoll: -0.32, headPitch: -0.04,
    ik: 1, spread: 0.9, f0: 0.5, f1: 0.55, f2: 0.4, f3: 0.25, f4: 0.1, wFlex: -0.35, pxL: 1, pyL: 0.3, pzL: -0.8, pxR: 1, pyR: 0.3, pzR: -0.8,
  });
  runFoot(p, 'L', u); runFoot(p, 'R', u + 0.5);
  p.hy = -0.47 - 0.07 * Math.cos(2 * w - 1.4); p.hz = -0.14; p.hx = -0.04 * Math.sin(w + 0.6); p.hyaw = 0.2 * Math.cos(w); p.hroll = 0.06 * Math.sin(w + 0.3);
  p.twist += -0.2 * Math.cos(w - 0.3); p.side += 0.07 * Math.sin(w - 0.5);
  // the hands skim the ground, one reaching ahead while the other trails far behind
  const sw = Math.cos(w - 0.5);
  p.txL = 0.82 + 0.1 * sw * sw; p.tzL = 0.22 - 0.78 * sw; p.tyL = 0.3 + 0.34 * Math.max(0, sw) ** 2 + 0.1 * Math.sin(w - 0.5) ** 2;
  p.txR = 0.82 + 0.1 * sw * sw; p.tzR = 0.22 + 0.78 * sw; p.tyR = 0.3 + 0.34 * Math.max(0, -sw) ** 2 + 0.1 * Math.sin(w - 0.5) ** 2;
  return p;
}

// ------------------------------------------------------------------ 8. CARTWHEEL RUSH: turns side-on, wheels, turns to you, stops dead
export const WHEEL = 3.6;      // metres per turn of the wheel
const star = { aSide: 2.55, aFwd: 0.05, elbow: 0.06, aTwist: 0, ik: 0, foL: 1.0, foR: 1.0, fzL: 0.02, fzR: 0.02, fyL: 0.42, fyR: 0.42, hy: 0, hx: 0, hroll: 0, bend: 0, f0: 0.8, f1: 0.9, f2: 0.9, f3: 0.9, f4: 0.9, spread: 1, wFlex: -0.2 };
export function cartClip(D = 7.2) {
  const N = Math.min(3, Math.max(2, Math.round(D / WHEEL))), t0 = 0.95, t1 = t0 + 0.78 * N + 0.12, t2 = t1 + 1.5, len = t2 + 1.3;
  // the wheel: gets going, holds its speed, and runs out onto one foot, then the other
  const spin = curve([0, t0, t0 + 0.3, t0 + 0.66, t1 - 0.6, t1 - 0.25, t1, len], [0, 0, 0.2 / N, 0.66 / N, (N - 0.6) / N, (N - 0.12) / N, 1, 1]);
  const low = { aSideR: 3.0, aFwdR: 0.05, aSideL: 1.3, aFwdL: 0.1, elbow: 0.08, foL: 0.74, foR: 0.74, fzL: 0, fzR: 0, fyL: 0.09, fyR: 0.09, fyawL: 0.75, fyawR: 0.75, kneeL: 0.35, kneeR: 0.35, hy: -0.5, hx: 0, bend: 0.06, headRoll: -0.35, spread: 1, wFlexL: 0.45, wFlexR: -0.35, balloon: 0.2 };
  const keys = keyed(STANCE, [
    [0, {}],
    [0.3, { hy: -0.22, bend: 0.2, aSide: 0.3, aFwd: -0.5, headRoll: -0.2 }],
    [0.78, { ...star, turn: 1, headRoll: 0 }], [t0, {}],
    [t0 + 0.2, { balloon: 0.9 }], [t1 - 0.5, {}],
    // the run-out: low and wide, one arm straight up, and nothing moves
    [t1, { ...low }],
    [t1 + 0.16, { hy: -0.6, aSideR: 2.86, aSideL: 1.42, headRoll: -0.5 }], [t1 + 0.34, { hy: -0.54, aSideR: 2.95, aSideL: 1.34, headRoll: -0.45, balloon: 0 }],
    [t2, {}],
    // then he stands up out of it and turns to you, one foot after the other
    [t2 + 0.3, { hy: -0.24, hx: 0.07 }], [t2 + 0.55, { hx: -0.06 }],
    [t2 + 0.95, { turn: 0, aSide: 0.06, aFwd: -0.02, elbow: 0.16, foL: 0.25, foR: 0.27, fzL: 0.16, fzR: 0.04, hy: -0.05, hx: 0.025, fyawL: -0.05, fyawR: 0, kneeL: 0, kneeR: 0, bend: -0.02, headRoll: 0, spread: 0, wFlex: 0.06, f0: 0, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25 }],
    [len, {}],
  ]);
  const travel = (t) => WHEEL * N * spin(t);
  const ramp = (t, a, b) => smooth((t - a) / (b - a));
  return {
    len, travel, wheels: N, window: [t0, t1], still: [t1 + 0.4, t2], pose(t) {
      const p = keys(t); p.wheel = 2 * Math.PI * N * spin(t); p.cy = 1.68 + 0.07 * (Math.cos(2 * p.wheel) - 1);
      p.fzL += travel(t); p.fzR += travel(t);      // clip space: the feet of the start and of the end pose are where he is
      p.landZ = WHEEL * N; p.upr = t >= t2 ? 1 : 0;
      p.landL = ramp(t, t1 - 0.42, t1 - 0.2) * (1 - ramp(t, t2 + 0.08, t2 + 0.46));
      p.landR = ramp(t, t1 - 0.2, t1 + 0.02) * (1 - ramp(t, t2 + 0.48, t2 + 0.86));
      // the head finds you again in every turn: it lets go while he is upside down and snaps back
      const up = 0.5 + 0.5 * Math.cos(p.wheel); p.look = 0.15 + 0.85 * smooth((up - 0.15) / 0.6);
      return p;
    },
  };
}

// ------------------------------------------------------------------ 9. CHAIN WHIP: draws the long chain, one flat strike, one from above
export const CHAIN_LEN = 4.3;
/** where the chain points: az (+ = towards side R), el (up), in radians; el beyond PI/2 is behind him */
const whipAz = curve([0, 0.6, 1.0, 1.3, 1.62, 1.78, 2.0, 2.12, 2.24, 2.36, 2.55, 2.75, 3.3, 3.65, 4.0, 4.35, 6], [0.5, 1.2, 2.6, 4.9, 7.6, 8.4, 8.75, 7.7, 5.7, 4.6, 4.35, 4.5, 6.0, 6.3, 6.28, 6.55, 6.6]);
const whipEl = curve([0, 0.6, 1.0, 1.3, 1.62, 2.0, 2.3, 2.75, 3.25, 3.62, 3.78, 3.96, 4.1, 4.4, 5.0, 6], [-1.45, -0.9, -0.2, 0.25, 0.3, 0.05, -0.12, -0.3, 1.2, 2.55, 2.3, 0.35, -0.62, -0.58, -1.3, -1.45]);
export const whipDir = (t) => ({ az: whipAz(t), el: whipEl(t) });
const whipKeys = keyed(STANCE, [
  [0, {}],
  // reaches up to the long chain at his horn and draws it down
  [0.45, { ikR: 1, txR: 0.55, tyR: 2.75, tzR: 0.2, pxR: 1, pyR: -0.4, pzR: -0.2, f0R: -0.6, f1R: -0.8, f2R: -0.85, f3R: -0.9, f4R: -0.9, headRoll: -0.3, headPitch: 0.1, chain: 0.12 }],
  [0.62, {}],
  [1.0, { txR: 0.8, tyR: 2.1, tzR: 0.3, headRoll: 0, headPitch: 0, hy: -0.16, foL: 0.36, foR: 0.4, fzL: 0.3, fyawR: 0.3, chain: 1, aSideL: 0.6, aFwdL: -0.2 }],
  // circles it once over his head, then loads to the side
  [1.62, { hy: -0.2, twist: 0.1, bend: 0.06 }],
  [2.0, { twist: 0.75, hyaw: 0.25, bend: 0.14, hy: -0.32, hx: 0.12, aSideL: 1.0, aFwdL: 0.5 }],
  // FLAT STRIKE
  [2.34, { twist: -0.85, hyaw: -0.3, bend: 0.3, hy: -0.4, hx: -0.14, aSideL: 1.4, aFwdL: -0.9 }],
  [2.5, { twist: -0.95, hx: -0.16 }], [2.75, {}],
  // up and behind, held for a beat
  [3.5, { twist: 0.2, hyaw: 0.05, bend: -0.28, bendHi: -0.08, hy: -0.12, hx: 0.02, hz: -0.16, aSideL: 0.9, aFwdL: 1.3, fzL: 0.36 }],
  [3.72, { bend: -0.34, hz: -0.18 }],
  // OVERHEAD STRIKE
  [4.02, { twist: -0.2, bend: 0.85, bendHi: 0.1, hpitch: 0.3, hy: -0.56, hz: 0.12, aSideL: 1.1, aFwdL: -1.1 }],
  [4.14, { bend: 0.95, hy: -0.6 }], [4.28, { bend: 0.86, hy: -0.56 }],
  [4.6, {}],
  [5.2, { twist: 0, hyaw: 0, bend: 0.1, bendHi: 0, hpitch: 0, hy: -0.12, hz: 0, hx: 0.02, txR: 0.5, tyR: 2.2, tzR: 0.35, aSideL: 0.1, aFwdL: 0, chain: 0.12 }],
  [6.0, { ikR: 0, hy: -0.05, hx: 0.025, bend: -0.02, foL: 0.25, foR: 0.27, fzL: 0.16, fyawR: 0, f0R: 0, f1R: -0.1, f2R: -0.15, f3R: -0.2, f4R: -0.25, chain: 0 }],
]);
export const WHIP = {
  len: 6.0, hits: [[2.1, 2.45], [3.92, 4.28]], take: 0.45, give: 5.2,
  pose(t) {
    const p = whipKeys(t);
    // the hand leads the chain: while circling and striking it follows the chain's own direction, a moment ahead
    const k = smooth((t - 1.0) / 0.3) * (1 - smooth((t - 4.55) / 0.5));
    if (k > 0) {
      const { az, el } = whipDir(t + 0.07), r = 0.72;
      p.txR += (0.22 + r * Math.cos(el) * Math.sin(az) - p.txR) * k; p.tyR += (2.35 + r * Math.sin(el) - p.tyR) * k; p.tzR += (0.08 + r * Math.cos(el) * Math.cos(az) - p.tzR) * k;
    }
    return p;
  },
};

// ------------------------------------------------------------------ 10. DEFEAT: one knee, up again, a real bow, and the costume is empty
export const EMPTY = 5.7, HEADFALL = EMPTY + 0.42;
const heart = { ikR: 1, txR: -0.03, tyR: 2.22, tzR: 0.3, pxR: 1, pyR: -0.9, pzR: -0.1, f0R: 0, f1R: -0.1, f2R: -0.1, f3R: -0.15, f4R: -0.2, wFlexR: 0.1, spreadR: 0 };
const defeatKeys = keyed(STANCE, [
  [0, {}],
  [0.14, { headPitch: -0.4, bend: -0.16, hz: -0.06, aSide: 0.4, aFwd: -0.2, elbow: 0.5 }],
  [0.4, { headPitch: 0.1, bend: 0.1 }],
  // sinks: a foot slides back, then the knee finds the floor
  [0.62, { fzR: -0.34, fyR: 0.2, fpitchR: 0.7, toeFreeR: 1, hy: -0.22, bend: 0.2 }],
  [0.85, { fzR: -0.72, fyR: 0.1, fpitchR: 1.3, toeFreeR: 0, foR: 0.24, hy: -0.4 }],
  [1.12, { fzL: 0.36, fyL: 0.2, foL: 0.28, hy: -0.6 }],
  [1.4, { hy: -0.79, hz: -0.04, fzL: 0.44, fyL: 0.09, bend: 0.34, headPitch: 0.45, headRoll: 0.18, look: 0, aSide: 0.2, aFwd: 0.45, elbow: 0.25, f1: 0.3, f2: 0.3, f3: 0.3, f4: 0.3, wFlex: 0.3 }],
  [1.6, { hy: -0.81, bend: 0.38 }],
  [1.9, {}],
  // up again, very slowly; the head comes last
  [2.55, { hy: -0.45, bend: 0.3, headPitch: 0.4 }],
  [3.15, { hy: -0.07, bend: 0.02, headPitch: 0.05, headRoll: 0, look: 1, aSide: 0.1, aFwd: 0, elbow: 0.16, f1: -0.1, f2: -0.15, f3: -0.2, f4: -0.25, wFlex: 0.06 }],
  [3.3, {}],
  // the bow: hand on the heart, the other arm opening wide, one leg drawn behind
  [3.75, { ...heart, aSideL: 1.35, aFwdL: 0.1, elbowL: 0.12, wFlexL: -0.3, f1L: 0.3, f3L: -0.3, f4L: -0.5, bend: -0.06, hy: -0.03, headRoll: -0.12 }],
  [4.3, { hy: -0.26, hz: -0.22, bend: 0.74, bendHi: 0.08, hpitch: 0.24, headPitch: 0.34, headRoll: 0.06, look: 0.25, aSideL: 1.2, aFwdL: -0.45, tyR: 2.0, tzR: 0.62 }],
  [4.55, { bend: 0.78, hy: -0.28, aSideL: 1.14 }], [4.75, { bend: 0.76, hy: -0.27 }],
  [7.6, {}],
]);
export const DEFEAT = { len: 8.0, pose: defeatKeys, empty: EMPTY, headFall: HEADFALL };

/** For the fight code. hits: windows in clip seconds with their shape (spheres on bones, or 'chain' = points of moves.whip);
 *  travel(t) = metres the root moves along his facing; len in seconds. leap and cart depend on the distance: clipFor(mode, dist). */
export const HITS = {
  grab: { len: GRAB.len, hits: [{ t: [3.24, 3.55], bones: ['handL', 'handR'], radius: 0.35 }], travel: 'GRAB.travel, 2.6 m between 3.08 and 3.32 s' },
  leap: { len: '6.0 + X', hits: [{ t: 'land .. hit + 0.05 (clip.land, clip.hit)', bones: ['handR'], radius: 1.6, ground: true }], travel: 'clip.travel = dist' },
  cart: { len: 'clip.len', hits: [{ t: 'clip.window', bones: ['handL', 'handR', 'footL', 'footR'], radius: 0.35 }], travel: 'WHEEL (3.6 m) x clip.wheels' },
  whip: { len: WHIP.len, hits: WHIP.hits.map((t) => ({ t, shape: 'chain', radius: 0.22 })), travel: 0 },
  tear: { len: TEARCLIP.len, hits: [], events: { torn: TEAR, dropped: DROP }, travel: 0 },
  stagger: { len: STAGGER.len, hits: [], travel: 0 },
  defeat: { len: DEFEAT.len, hits: [], events: { empty: EMPTY, headFalls: HEADFALL }, travel: 0 },
};
export function clipFor(mode, dist) {
  if (mode === 'leap') return leapClip(dist ?? 3.6);
  if (mode === 'cart') return cartClip(dist ?? 7.2);
  return { grab: GRAB, tear: TEARCLIP, stagger: STAGGER, whip: WHIP, defeat: DEFEAT }[mode] || null;
}
