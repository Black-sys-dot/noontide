/**
 * The Arcflare reload as pure functions of time (no three.js, no DOM): sample it anywhere, test it in Node.
 * fps.js applies the gun motion, the cell states, the lights and the effects; arms.js applies the hands.
 *
 * `gun` and `right` (the right hand with its arm) are two poses of the same kind: CAMERA-space offsets x (right), y (up),
 * z (toward the eye), pitch + = muzzle up, yaw + = muzzle left, roll - = bottom of the grip towards the left, all added to
 * the hold and turning about the grip; then flip (about the gun's X axis, + = muzzle up) and twist (about the barrel), both
 * turning about COM in GUN space. While the gun is held the two are identical, so the fingers stay on it. In the throw the
 * gun follows its own ballistic path, which leaves the hand and comes back to it with the same position and velocity.
 * `spin` is the twirl on the trigger finger: GUN space, about the gun's X axis through the trigger pivot.
 * `left` = [x, y, z, rx, ry, rz]: where the left hand holds (or would hold) the fresh cell, CAMERA space (absolute) and the
 * wrist's rotation on top of the gun's rest orientation.
 */
export const TRIGGER_PIVOT = [0, -0.003, -0.061]; // the hole in front of the trigger: the gun turns round the finger through it
export const COM = [0, 0.012, -0.045];            // gun space: the thrown gun tumbles about this
export const FIRE_FROM = 0.8;      // fraction of the animation from which the trigger works again
export const FADE = 0.16;          // seconds to blend back to the hold when interrupted
export const SPIN_OFFSET = [-0.015, 0.012, -0.008]; // gun space; hand_specs.py solves 'spin' with the finger through the pivot moved by this
export const HOLD = 0.045;         // the impact freeze: everything stands this long at the slam
export const PROTR = 0.042;        // how far out of the well (m, along eject_dir) the cell is when the pull begins
export const PALM_UP = [-1.3, 0.25];   // left hand after the flick: twist about the forearm, flex of the wrist (rad)
/** the strike: the left forearm comes from the lower left at one angle (camera space, elbow to wrist) and drives the palm up along it */
export const STRIKE_AXIS = [0.70, 0.55, -0.45];
export const STRIKE_FINGERS = [0.28, 0.30, -0.91]; // fingers: forward under the gun, away from the right hand
export const STRIKE_SHIFT = [-0.028, -0.016, -0.004]; // the heel a little out to the lower left of the base plate (m)
export const STRIKE_BACK = 0.15;      // metres the palm starts back along the arm
export const POSE_KEYS = ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'flip', 'twist'];
const TURN = 2 * Math.PI;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * smooth curve through [time, v0, v1, ...] keys (Catmull-Rom tangents on uneven spacing, flat at both ends), written into out.
 * A key may carry its own tangent (value per second) as key.tan = [v0, v1, ...].
 */
function curve(keys, t, out) {
  const n = keys.length, W = keys[0].length - 1;
  let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], h = b[0] - a[0], u = clamp((t - a[0]) / h), u2 = u * u, u3 = u2 * u;
  for (let c = 1; c <= W; c++) {
    const ta = a.tan ? a.tan[c - 1] : i <= 0 ? 0 : (keys[i + 1][c] - keys[i - 1][c]) / (keys[i + 1][0] - keys[i - 1][0]);
    const tb = b.tan ? b.tan[c - 1] : i + 1 >= n - 1 ? 0 : (keys[i + 2][c] - keys[i][c]) / (keys[i + 2][0] - keys[i][0]);
    out[c - 1] = (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * h * ta + (-2 * u3 + 3 * u2) * b[c] + (u3 - u2) * h * tb;
  }
  return out;
}

/** time that almost stands still for a moment around tc (half width h, strength a): returns the slowed part, 0..h */
function dwell(t, tc, h) { const x = clamp(t - tc, -h, h); return (x + h + (h / Math.PI) * Math.sin(Math.PI * x / h)) / 2; }
/** progress 0..1 from t0 to t1, with the hang at tc bent into it (props only, never the game's clock) */
const warped = (V, t, t0, t1) => clamp((t - t0 - V.hang[2] * dwell(t, V.hang[0], V.hang[1])) / (t1 - t0 - V.hang[2] * V.hang[1]));

export const VARIANTS = {
  full: {
    dur: 2.2, // pose seconds; `pace` = playback speed along them: the throw and the cat play slower, the hits nearly full speed (about 2.9 s in all)
    pace: [[0, 0.9], [0.30, 0.9], [0.42, 0.62], [0.86, 0.62], [0.94, 0.9], [1.24, 0.9], [1.32, 0.6], [1.58, 0.6], [1.66, 0.8], [2.2, 0.85]],
    // the right hand (and the gun while held): pose time (the freeze comes on top), then POSE_KEYS
    hand: [
      [0.00, 0, 0, 0, 0, 0, 0, 0, 0],
      [0.07, 0.005, -0.028, 0.005, -0.18, -0.05, 0.12, 0, 0],
      [0.17, -0.060, 0.062, 0, 0.46, 0.12, -1.08, 0, 0],
      [0.255, -0.040, -0.030, 0.004, -0.22, 0.42, -0.42, 0.10, 0],
      [0.36, -0.090, 0.075, -0.020, 0.30, 0.62, -0.20, 0, 0],            // release
      [0.45, -0.062, 0.028, -0.012, 0.20, 0.48, -0.34, -0.32, 0],
      [0.62, -0.038, 0.002, -0.008, 0.22, 0.34, -0.55, -0.04, 0],
      [0.80, -0.072, 0.058, -0.015, 0.16, 0.46, -0.40, 0.10, 0],
      [0.94, -0.085, 0.200, -0.020, 0.15, 0.60, -0.24, 0, 0],            // catch
      [1.005, -0.080, 0.155, -0.010, -0.22, 0.48, -0.46, -0.24, 0],
      [1.075, -0.030, 0.268, 0.012, 0.66, 0.18, -0.74, 0.06, 0],
      [1.17, -0.020, 0.160, 0.010, 0.22, 0.14, -0.96, 0, 0],                 // slam
      [1.225, -0.004, 0.232, 0.070, 0.92, 0.08, -0.72, 0, 0],
      [1.33, -0.018, 0.138, 0.012, 0.10, 0.11, -0.85, 0, 0],
      [1.46, -0.100, 0.108, 0.150, 0.18, 0.72, -0.34, 0, 0],            // presented: up, near, cat side to the eye
      [1.61, -0.128, 0.122, 0.225, 0.20, 1.02, -0.12, 0, 0],
      [1.79, -0.050, 0.070, 0.070, 0.02, 0.30, -0.18, 0, 0],
      [1.955, 0.006, -0.012, 0.004, -0.12, -0.03, 0.24, 0, 0],
      [2.035, -0.003, 0.004, -0.001, 0.035, 0.01, -0.08, 0, 0],
      [2.10, 0.001, -0.001, 0, -0.01, 0, 0.022, 0, 0],
      [2.155, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
    eject: 0.17,
    // the throw: leaves the hand, back in it at `catch`; lift = how far above the straight line it flies
    throw: { release: 0.36, catch: 0.94, lift: [-0.033, 0.080, 0.215], yaw: 0.78, turns: -2, slope: 0.6 },
    hang: [0.70, 0.11, 0.9],                  // [centre, half width, strength] of the time stretch
    open: [0.362, 0.45, 0.89, 0.955],
    spin: [[1.63, 0], [1.69, -0.03], [1.76, 0.16], [1.84, 0.58], [1.905, 0.93], [1.95, 1.045], [2.00, 0.99], [2.04, 1]], // turns, + = backwards
    spinHand: [1.55, 1.69, 1.96, 2.08], shift: [1.55, 1.69, 1.96, 2.08],
    left: [
      [0.00, -0.300, -0.600, -0.600, 0, 0, 0],
      [0.22, -0.250, -0.460, -0.610, 0, 0, 0.30],
      [0.37, -0.180, -0.300, -0.620, 0, 0, 0.20],
      [0.41, -0.180, -0.320, -0.620, -0.35, 0, 0.35],
      [0.47, -0.120, -0.230, -0.625, 0.25, 0, -0.10],                    // toss
      [0.56, -0.135, -0.205, -0.640, 0.65, 0, -0.30],
      [0.72, -0.165, -0.265, -0.625, 0.10, 0, 0],                        // turns over, sinks
      [0.90, -0.190, -0.272, -0.610, -0.10, 0, 0.10],
      [1.04, -0.205, -0.312, -0.600, -0.25, 0, 0.15],                    // wound up low
      [1.17, -0.050, -0.330, -0.650, 0, 0, 0],
      [1.70, -0.250, -0.520, -0.600, 0, 0, 0],
    ],
    reach: 0.20, take: 0.34, toss: 0.47, apex: [0.130, -0.130, -0.632], via: [-0.092, -0.012, -0.355], arrive: 1.10, coins: 3, pull: 1.075,
    smack: 1.055, slam: 1.17, leave: 1.27, gone: 1.56,
    whoosh: [0.36, 0.66], tick: 0.94, shudder: [1.24, 1.30, 1.60, 1.68], power: 1.27, refill: 1.55, cat: 1.40,
    // the right elbow swung in the picture plane about the wrist (rad, + = out to the right); the hand stays on the grip
    elbow: [[0, 0], [0.17, 0], [0.36, -0.12], [0.62, -0.10], [0.86, -0.45], [0.95, -0.85], [1.02, -0.72], [1.09, -0.10], [1.17, 0.62], [1.33, 0.55], [1.46, -0.25], [1.62, -0.45], [1.80, -0.10], [2.0, 0], [2.2, 0]],
  },
  short: {
    dur: 1.2, // about 1.5 s played
    pace: [[0, 0.9], [0.30, 0.85], [0.38, 0.62], [0.60, 0.62], [0.66, 0.9], [0.80, 0.85], [1.2, 0.8]],
    hand: [
      [0.00, 0, 0, 0, 0, 0, 0, 0, 0],
      [0.07, 0.004, -0.022, 0.004, -0.15, -0.04, 0.10, 0, 0],
      [0.16, -0.055, 0.060, 0, 0.44, 0.10, -1.00, 0, 0],
      [0.29, -0.030, 0.070, 0, 0.30, 0.02, -0.62, 0, 0],
      [0.48, 0.096, 0.108, 0.012, 0.22, -0.55, -0.02, 0, 0],             // wound up to the right
      [0.59, 0.108, 0.114, 0.015, 0.20, -0.62, 0.02, 0, 0],
      [0.72, -0.098, 0.128, 0.008, 0.16, 0.44, -1.02, 0, 0],            // swiped onto the cell
      [0.775, -0.140, 0.150, 0.050, 0.55, 0.56, -0.96, 0, 0],
      [0.88, -0.072, 0.066, 0, 0.10, 0.18, -0.56, 0, 0],
      [0.99, 0.004, -0.008, 0.003, -0.10, -0.03, 0.32, 0, 0],
      [1.05, -0.002, 0.003, 0, 0.04, 0.01, -0.15, 0, 0],
      [1.10, 0.001, -0.001, 0, -0.01, 0, 0.04, 0, 0],
      [1.155, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
    eject: 0.16,
    throw: null,
    hang: [0.56, 0.07, 0.8],
    open: null, spin: null, spinHand: null, shift: null,
    left: [
      [0.00, -0.300, -0.580, -0.600, 0, 0, 0],
      [0.14, -0.240, -0.400, -0.610, 0, 0, 0.30],
      [0.25, -0.190, -0.280, -0.620, -0.30, 0, 0.30],
      [0.35, -0.140, -0.235, -0.630, 0.25, 0, -0.15],                    // toss
      [0.45, -0.130, -0.230, -0.640, 0.45, 0, -0.20],
      [0.59, -0.180, -0.350, -0.640, 0, 0, 0],
      [0.72, -0.120, -0.330, -0.650, 0, 0, 0],
      [1.10, -0.260, -0.520, -0.600, 0, 0, 0],
    ],
    reach: 0.10, take: 0.24, toss: 0.35, apex: [0.030, -0.160, -0.635], via: [-0.085, -0.140, -0.530], viaAt: 0.45, arrive: 0.66, coins: 1, pull: 0.645,
    smack: 0.62, slam: 0.72, leave: 0.81, gone: 1.05,
    whoosh: null, tick: null, shudder: [0.78, 0.84, 0.94, 1.02], power: 0.79, refill: 1.09, cat: null,
    elbow: [[0, 0], [0.55, 0], [0.72, 0.58], [0.86, 0.45], [1.02, 0], [1.2, 0]],
  },
};

/** the thrown gun at time t (release..catch), written into o (a pose) */
function flight(V, t, o) {
  const T = V.throw, u = warped(V, t, T.release, T.catch), a = T.from, b = T.to, air = 4 * u * (1 - u), wing = Math.sin(Math.PI * u) ** 2;
  for (let i = 0; i < 6; i++) o[POSE_KEYS[i]] = a[i] + (b[i] - a[i]) * u;
  o.x += T.lift[0] * air; o.y += T.lift[1] * air; o.z += T.lift[2] * air;
  o.yaw += T.yaw * wing;                                         // into profile, so the flips read
  const m = T.slope, u2 = u * u, u3 = u2 * u, s = (u3 - 2 * u2 + u) * m + (-2 * u3 + 3 * u2) + (u3 - u2) * m; // turns at a lively rate from the very first moment
  o.flip = TURN * T.turns * s; o.twist = Math.PI * wing;          // two forward flips, and half a roll that comes back
  return o;
}

// the hand meets the thrown gun moving exactly as the gun does: its curve takes the flight's velocity at both ends
for (const V of Object.values(VARIANTS)) {
  const E = 1e-5;
  if (V.throw) {
    const T = V.throw, at = (time) => V.hand.find((k) => k[0] === time);
    const k0 = at(T.release), k1 = at(T.catch); T.from = k0.slice(1); T.to = k1.slice(1);
    const vel = (a, b) => { const p = flight(V, a, {}), q = flight(V, b, {}); return POSE_KEYS.map((k) => (q[k] - p[k]) / (b - a)); };
    k0.tan = vel(T.release, T.release + E); k1.tan = vel(T.catch - E, T.catch);
  }
  // the swing that takes the cell exactly through `via` at the hang
  { const at = V.left.find((k) => k[0] === V.toss).slice(1, 4), when = V.viaAt ?? V.hang[0], u = warped(V, when, V.toss, V.arrive), w = Math.sin(Math.PI * u ** 0.65) ** 2;
    V.swing = null; const base = arc(V, when, at, [0, 0, 0]); V.swing = V.via.map((v, i) => (v - base[i]) / w); }
  // and the cell leaves the left hand with the velocity the hand has
  const key = V.left.find((k) => k[0] === V.toss), from = key.slice(1, 4), a = arc(V, V.toss, from, [0, 0, 0]), b = arc(V, V.toss + E, from, [0, 0, 0]);
  V.tossKey = key; key.tan = [...a.map((v, i) => (b[i] - v) / E), 1.5, 0, -1.5];
}

/** the free cell on its way up to the top of its arc (camera space) */
function arc(V, t, from, out) {
  const u = warped(V, t, V.toss, V.arrive), e = 1 - (1 - u) * (1 - u), up = 1 - (1 - u) ** 3;
  for (let i = 0; i < 3; i++) out[i] = from[i] + (V.apex[i] - from[i]) * (i === 1 ? up : i === 0 ? u * (0.3 + 0.7 * u) : u * 0.35 + e * 0.65);
  // swung out past the gun at the hang (up and towards the eye), then floating down to where the gun will take it
  if (V.swing) { const w = Math.sin(Math.PI * u ** 0.65) ** 2; for (let i = 0; i < 3; i++) out[i] += V.swing[i] * w; }
  return out;
}
const _from = [0, 0, 0], _k = [0, 0, 0, 0, 0, 0, 0, 0], _a = [0], _b = [0];
/** how far the pull into the well has got, 0..1 (1 at the slam) */
export const pullAt = (variant, t) => { const V = VARIANTS[variant]; return clamp((t - V.pull) / (V.slam - V.pull)) ** 2; };
/**
 * The fresh cell in the air, camera space: tossed by the left hand, up to the top of its arc, then pulled into the gun over
 * the last moment. well = where the gun's cell sits at time t, dir = the well's axis (both camera space).
 */
export function cellAt(variant, t, well, dir, out = [0, 0, 0]) {
  const V = VARIANTS[variant], key = V.tossKey;
  _from[0] = key[1]; _from[1] = key[2]; _from[2] = key[3];
  arc(V, t, _from, out);
  const k = pullAt(variant, t);
  for (let i = 0; i < 3; i++) out[i] += (well[i] + dir[i] * PROTR * (1 - k) - out[i]) * k;
  return out;
}

/** playback speed at pose time t: the caller advances the reload by dt * paceAt() */
export function paceAt(variant, t) {
  const K = VARIANTS[variant].pace; let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1]; return a[1] + (b[1] - a[1]) * clamp((t - a[0]) / (b[0] - a[0]));
}
/** real seconds from the start until pose time t */
export function realTime(variant, t) { const n = Math.max(1, Math.ceil(t / 0.002)), h = t / n; let s = 0; for (let i = 0; i < n; i++) s += h / paceAt(variant, (i + 0.5) * h); return s; }
/** how much longer than its pose time the stretch after t lasts (the long sounds follow it) */
export const stretch = (variant, t) => (realTime(variant, t + 0.3) - realTime(variant, t)) / 0.3;

/** sound and gameplay cues: [name, time] */
export function events(variant) {
  const V = VARIANTS[variant];
  const list = [['eject', V.eject]];
  list.push(['toss', V.toss], ['hang', V.hang[0] - 0.09], ['slam', V.slam], ['power', V.power], ['lock', V.dur - 0.09]);
  if (V.throw) list.push(['whoosh', V.whoosh[0]], ['whoosh2', V.whoosh[1]], ['catch', V.tick], ['cat', V.cat], ['spin', V.spin[0][0] + 0.03]);
  return list;
}
/** the cues crossed going from t0 (exclusive) to t1 (inclusive) */
export const eventsIn = (variant, t0, t1) => events(variant).filter(([, t]) => t > t0 && t <= t1).map(([n]) => n);

const zeroPose = () => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, flip: 0, twist: 0 });
export function neutral() {
  return { gun: zeroPose(), right: zeroPose(), open: 0, loose: 0, elbowR: 0, cup: 0, wrist: [0, 0], strike: { aim: 0, on: 0, travel: 0 }, spin: 0, spinRate: 0, spinShift: 0, spinHand: 0,
    hand: { w: 0, palm: 0, loose: 0 }, left: [0, 0, 0, 0, 0, 0], unaim: 0, cell: 'well', protr: 0, coin: 0, settle: 0, pull: 0,
    fly: -1, power: 1, flash: 0, fill: 1 };
}

const spinAt = (V, t) => (V.spin ? TURN * curve(V.spin, clamp(t, V.spin[0][0], V.spin[V.spin.length - 1][0]), _a)[0] : 0);

export function sample(variant, time, p = neutral()) {
  const V = VARIANTS[variant], t = clamp(time, 0, V.dur);
  const tw = t < V.slam ? t : Math.max(V.slam, t - HOLD); // pose time: stands still for HOLD at the impact
  curve(V.hand, tw, _k);
  for (let i = 0; i < 8; i++) p.right[POSE_KEYS[i]] = p.gun[POSE_KEYS[i]] = _k[i];
  if (V.throw && t > V.throw.release && t < V.throw.catch) flight(V, t, p.gun);
  // overcharge: the gun shudders, the hand with it
  const [s0, s1, s2, s3] = V.shudder, sh = ss(s0, s1, t) * (1 - ss(s2, s3, t)) * (0.6 + 1.3 * clamp((t - s1) / (s2 - s1)) ** 2); // harder and harder, let go into the spin
  if (sh > 0) for (let i = 0; i < 2; i++) { const o = i ? p.right : p.gun; o.x += 0.0028 * sh * Math.sin(t * 190); o.y += 0.0022 * sh * Math.sin(t * 263); o.roll += 0.022 * sh * Math.sin(t * 227); o.pitch += 0.012 * sh * Math.sin(t * 171); }
  // the empty right hand: flung open, then loosely curled while it follows the gun, open again just before the catch
  const gone = V.open ? ss(V.open[0], V.open[1], t) * (1 - ss(V.open[2], V.open[3], t)) : 0, wide = Math.max(1 - ss(0.49, 0.66, t), ss(0.79, 0.89, t));
  p.open = gone * wide; p.loose = gone * (1 - wide);
  p.elbowR = curve(V.elbow, t < V.slam ? t : Math.max(V.slam, t - HOLD), _b)[0];
  // the empty left hand: turns over palm up with half-curled fingers, sinks, winds up, strikes
  const turn = ss(V.toss + 0.03, V.toss + 0.20, t) * (1 - ss(V.smack - 0.06, V.slam - 0.02, t));
  p.wrist[0] = PALM_UP[0] * turn; p.wrist[1] = PALM_UP[1] * turn; p.cup = turn;
  const S = p.strike, out = 1 - ss(V.leave, V.gone, tw), go = clamp((tw - V.smack + 0.03) / (V.slam - V.smack + 0.03));
  S.aim = ss(V.toss + 0.08, V.toss + 0.22, tw) * (1 - ss(V.leave + 0.05, V.gone, tw));
  S.on = ss(V.smack - 0.17, V.smack - 0.02, tw) * out;
  S.travel = STRIKE_BACK * (1 - go * go) + 0.14 * (1 - out);
  p.spin = p.spinRate = p.spinShift = p.spinHand = 0;
  if (V.spin) {
    p.spin = t >= V.spin[V.spin.length - 1][0] ? 0 : spinAt(V, t);  // a whole turn is the same as none
    p.spinRate = (spinAt(V, t + 0.004) - spinAt(V, t - 0.004)) / 0.008;
    const [a, b, c, d] = V.shift, [o0, o1, c0, c1] = V.spinHand;
    p.spinShift = ss(a, b, t) * (1 - ss(c, d, t));
    p.spinHand = ss(o0, o1, t) * (1 - ss(c0, c1, t));
  }
  p.unaim = ss(0, 0.2, t) * (1 - ss(V.dur - 0.28, V.dur, t)); // aiming: the gun comes down out of the sights meanwhile
  // left hand
  const h = p.hand;
  h.w = ss(V.reach, V.take, tw) * (1 - ss(V.leave, V.gone, tw));
  h.palm = clamp((tw - V.smack) / (V.slam - V.smack)) ** 2;           // accelerates into the smack
  h.loose = ss(V.toss, V.toss + 0.09, t);                             // fingers open behind the tossed cell
  curve(V.left, clamp(tw, V.left[0][0], V.left[V.left.length - 1][0]), p.left);
  // the cell of the gun: in the well, the spent one flies, the fresh one is in the hand, then in the air, then in the well
  p.cell = t < V.eject ? 'well' : t < V.take ? 'flying' : t < V.toss ? 'hand' : t < V.slam ? 'air' : 'well';
  const u = warped(V, t, V.toss, V.arrive);
  p.coin = p.cell === 'air' ? TURN * V.coins * (1 - (1 - u) * (1 - u)) : 0;
  p.settle = ss(0.45, 1, u); p.pull = pullAt(variant, t);
  p.protr = p.cell === 'air' ? PROTR * (1 - p.pull) : 0;
  p.fly = t >= V.eject ? t - V.eject : -1;
  // lights: dead from the eject (one tick at the catch), a white-hot flash at the slam, then they run up the gun from the base
  p.power = 1; p.flash = 0;
  if (t >= V.eject && t < V.slam) p.power = 1 - 0.96 * ss(V.eject, V.eject + 0.14, t);
  if (V.tick) p.flash = 0.35 * ss(V.tick - 0.015, V.tick, t) * (1 - ss(V.tick + 0.02, V.tick + 0.08, t));
  if (t >= V.slam) p.flash = Math.min(1, (t - V.slam) / 0.012) * (1 - ss(V.slam + HOLD, V.power + 0.02, t));
  p.fill = t < V.power ? 1 : clamp((t - V.power) / (V.refill - V.power));
  return p;
}

/** an angle brought back towards nothing by the shorter way round (k = 1: untouched) */
const home = (a, k) => (k <= 0 ? 0 : Math.round(a / TURN) * TURN + (a - Math.round(a / TURN) * TURN) * k);
/** blend a sampled pose back to the hold (k = 1: untouched, 0: neutral): gun and hand come home together */
export function faded(p, k, q = neutral()) {
  for (let i = 0; i < 16; i++) { const who = i < 8 ? 'gun' : 'right', c = POSE_KEYS[i % 8]; q[who][c] = i % 8 >= 6 ? home(p[who][c], k) : p[who][c] * k; }
  q.open = p.open * k; q.loose = p.loose * k; q.elbowR = p.elbowR * k; q.strike.aim = p.strike.aim * k; q.strike.on = p.strike.on * k; q.strike.travel = p.strike.travel; q.cup = p.cup * k; q.wrist[0] = p.wrist[0] * k; q.wrist[1] = p.wrist[1] * k; q.spin = home(p.spin, k); q.spinRate = p.spinRate * k;
  q.spinShift = p.spinShift * k; q.spinHand = p.spinHand * k;
  q.hand.w = p.hand.w * k; q.hand.palm = p.hand.palm; q.hand.loose = p.hand.loose; q.unaim = p.unaim * k;
  for (let i = 0; i < 6; i++) q.left[i] = p.left[i];
  q.cell = p.cell === 'hand' || p.cell === 'air' ? p.cell : 'well'; q.protr = p.protr; q.coin = p.coin; q.settle = p.settle; q.pull = p.pull;
  q.fly = p.fly; q.power = 1 + (p.power - 1) * k; q.flash = p.flash * k; q.fill = 1 + (p.fill - 1) * k;
  return q;
}

/** the spent cell after `tau` seconds: tumble (rad), size */
export function spent(tau, out = {}) {
  out.angle = 19 * tau; out.size = 1 - ss(FLIGHT_TIME - 0.14, FLIGHT_TIME, tau);
  return out;
}
export const FLIGHT_TIME = 0.55;
