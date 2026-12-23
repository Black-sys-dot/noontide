/**
 * The Arcflare reload as pure functions of time (no three.js, no DOM): sample it anywhere, test it in Node.
 * fps.js applies the gun motion, the cell states, the lights and the effects; arms.js applies the hands.
 *
 * Gun offsets are CAMERA space, added to the hold and rotating about the grip: x right, y up, z toward the eye;
 * pitch + = muzzle up, yaw + = muzzle left, roll - = bottom of the grip towards the left of the view.
 * The spin is in GUN space, about the gun's X axis through the trigger pivot.
 * Cell and left-hand targets are in GUN space.
 */
export const TRIGGER_PIVOT = [0, -0.003, -0.061]; // the hole in front of the trigger: the gun turns round the finger through it
export const FIRE_FROM = 0.8;      // fraction of the animation from which the trigger works again
export const FADE = 0.16;          // seconds to blend back to the hold when interrupted
export const SPIN_OFFSET = [-0.015, 0.012, -0.008]; // gun space; hand_specs.py solves 'spin' with the finger through the pivot moved by this
export const HAND_START_CAM = [-0.20, -0.46, -0.50]; // camera space: where the fresh cell starts, well below the view

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** smooth curve through [time, v0, v1, ...] keys (Catmull-Rom tangents on uneven spacing, flat at both ends) */
function curve(keys, t) {
  const n = keys.length, W = keys[0].length - 1;
  let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], h = b[0] - a[0], u = clamp((t - a[0]) / h), u2 = u * u, u3 = u2 * u;
  const out = [];
  for (let c = 1; c <= W; c++) {
    const tan = (j) => (j <= 0 || j >= n - 1 ? 0 : (keys[j + 1][c] - keys[j - 1][c]) / (keys[j + 1][0] - keys[j - 1][0]));
    out.push((2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * h * tan(i) + (-2 * u3 + 3 * u2) * b[c] + (u3 - u2) * h * tan(i + 1));
  }
  return out;
}

export const HOLD = 0.034; // the impact hold: gun and hand freeze this long at the slam
export const VARIANTS = {
  full: {
    dur: 1.65,
    // pose time (the impact hold comes on top), x, y, z, pitch, yaw, roll
    gun: [
      [0.00, 0, 0, 0, 0, 0, 0],
      [0.09, 0.004, -0.022, 0.004, -0.14, -0.03, 0.09],
      [0.22, -0.050, 0.058, 0, 0.42, 0.10, -0.92],
      [0.30, -0.064, 0.062, -0.010, 0.20, 0.10, -0.52],
      [0.44, -0.080, 0.058, -0.030, 0.04, 0.05, -0.16],
      [0.62, -0.080, 0.058, -0.030, 0.07, 0.05, -0.13],
      [0.73, -0.074, 0.036, -0.018, -0.12, 0.08, -0.36],
      [0.90, -0.070, 0.086, 0, 0.42, 0.18, -0.84],
      [1.03, -0.070, 0.080, 0, 0.36, 0.18, -0.82],
      [1.11, -0.070, 0.064, 0, 0.27, 0.17, -0.80],
      [1.14, -0.070, 0.068, 0, 0.30, 0.17, -0.80],
      [1.19, -0.056, 0.168, 0.040, 0.80, 0.12, -0.60],
      [1.27, -0.056, 0.062, 0.004, 0.14, 0.12, -0.66],
      [1.36, -0.036, 0.046, 0, 0.13, 0.08, -0.34],
      [1.44, -0.004, 0.012, 0, -0.08, -0.02, 0.46],
      [1.51, 0.003, -0.004, 0, 0.05, 0.01, -0.20],
      [1.565, -0.001, 0.001, 0, -0.012, 0, 0.06],
      [1.616, 0, 0, 0, 0, 0, 0],
    ],
    eject: 0.21,
    spin: [[0.28, 0], [0.36, 0.04], [0.44, 0.17], [0.52, 0.50], [0.60, 0.86], [0.66, 1.04], [0.70, 0.99], [0.73, 1]], // turns
    spinHand: [0.19, 0.30, 0.68, 0.79], shift: [0.19, 0.30, 0.68, 0.79], whoosh: [0.30, 0.47], tick: 0.70,
    reach: 0.28, take: 0.48, handoff: 1.04, drive: 1.105, slam: 1.14, leave: 1.22, gone: 1.47,
    path: [[0.48, 0], [0.66, 0.60], [0.90, 0.76], [1.04, 1]], flip: [[0.48, 3.14], [0.70, 3.14], [0.86, -0.28], [0.93, 0]],
    power: 1.21, refill: 1.52,
  },
  short: {
    dur: 1.2,
    gun: [
      [0.00, 0, 0, 0, 0, 0, 0],
      [0.07, 0.004, -0.018, 0.003, -0.12, -0.02, 0.07],
      [0.17, -0.052, 0.060, 0, 0.44, 0.10, -0.95],
      [0.29, -0.064, 0.078, 0, 0.34, 0.16, -0.76],
      [0.48, -0.070, 0.086, 0, 0.42, 0.18, -0.84],
      [0.61, -0.070, 0.080, 0, 0.36, 0.18, -0.82],
      [0.69, -0.070, 0.064, 0, 0.27, 0.17, -0.80],
      [0.72, -0.070, 0.068, 0, 0.30, 0.17, -0.80],
      [0.77, -0.056, 0.165, 0.040, 0.78, 0.12, -0.60],
      [0.85, -0.056, 0.060, 0.004, 0.14, 0.12, -0.66],
      [0.93, -0.034, 0.044, 0, 0.12, 0.08, -0.32],
      [1.00, -0.004, 0.012, 0, -0.08, -0.02, 0.44],
      [1.065, 0.003, -0.004, 0, 0.05, 0.01, -0.19],
      [1.118, -0.001, 0.001, 0, -0.012, 0, 0.055],
      [1.166, 0, 0, 0, 0, 0, 0],
    ],
    eject: 0.16,
    spin: null, spinHand: null, shift: null, whoosh: null, tick: null,
    reach: 0.12, take: 0.31, handoff: 0.63, drive: 0.69, slam: 0.72, leave: 0.80, gone: 1.04,
    path: [[0.31, 0], [0.42, 0.60], [0.54, 0.76], [0.63, 1]], flip: [[0.31, 3.14], [0.39, 3.14], [0.50, -0.28], [0.56, 0]],
    power: 0.79, refill: 1.09,
  },
};

/** sound and gameplay cues: [name, time] */
export function events(variant) {
  const V = VARIANTS[variant];
  const list = [['eject', V.eject]];
  if (V.spin) list.push(['whoosh', V.whoosh[0]], ['whoosh2', V.whoosh[1]], ['catch', V.tick]);
  list.push(['slam', V.slam], ['power', V.power]);
  return list;
}
/** the cues crossed going from t0 (exclusive) to t1 (inclusive) */
export const eventsIn = (variant, t0, t1) => events(variant).filter(([, t]) => t > t0 && t <= t1).map(([n]) => n);

export function neutral() {
  return { gun: { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 }, spin: 0, spinRate: 0, spinShift: 0, spinHand: 0,
    hand: { w: 0, palm: 0, u: 0, twist: 0 }, unaim: 0, cell: 'well', protr: 0, fly: -1, power: 1, flash: 0, fill: 1 };
}

const spinAt = (V, t) => (V.spin ? -2 * Math.PI * curve(V.spin, clamp(t, V.spin[0][0], V.spin[V.spin.length - 1][0]))[0] : 0);
/** how far out of the well (m, along eject_dir) the fresh cell waits for the slam */
export const PROTR = 0.042, WINDUP = 0.03;

export function sample(variant, time) {
  const V = VARIANTS[variant], t = clamp(time, 0, V.dur), p = neutral();
  const tw = t < V.slam ? t : Math.max(V.slam, t - HOLD); // pose time: stands still for HOLD at the impact
  const [x, y, z, pitch, yaw, roll] = curve(V.gun, tw);
  p.gun = { x, y, z, pitch, yaw, roll };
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
  h.u = curve(V.path, clamp(t, V.take, V.handoff))[0];
  h.twist = curve(V.flip, clamp(t, V.flip[0][0], V.flip[V.flip.length - 1][0]))[0];
  h.palm = ss(V.handoff, V.handoff + 0.085, t);
  // the cell of the gun: in the well, then the spent one flies, the fresh one is in the hand, then back in the well
  p.cell = t < V.eject ? 'well' : t < V.take ? 'flying' : t < V.handoff ? 'hand' : 'well';
  if (t >= V.eject) p.protr = t < V.handoff ? PROTR : (PROTR + WINDUP * ss(V.handoff, V.drive - 0.008, t)) * (1 - clamp((t - V.drive) / (V.slam - V.drive)) ** 2);
  p.fly = t >= V.eject ? t - V.eject : -1;
  // lights: dead from the eject (one tick at the catch), a white-hot flash at the slam, then they run up the gun from the base
  if (t >= V.eject && t < V.slam) p.power = 1 - 0.96 * ss(V.eject, V.eject + 0.14, t);
  if (V.tick) p.flash = 0.35 * ss(V.tick - 0.015, V.tick, t) * (1 - ss(V.tick + 0.02, V.tick + 0.08, t));
  if (t >= V.slam) p.flash = Math.min(1, (t - V.slam) / 0.012) * (1 - ss(V.slam + HOLD, V.power + 0.02, t));
  p.fill = t < V.power ? 1 : clamp((t - V.power) / (V.refill - V.power));
  return p;
}

/** blend a sampled pose back to the hold (k = 1: untouched, 0: neutral). The spin finishes by the shorter way round. */
export function faded(p, k) {
  const g = p.gun, h = p.hand, turn = 2 * Math.PI, home = Math.round(p.spin / turn) * turn;
  const q = neutral();
  q.gun = { x: g.x * k, y: g.y * k, z: g.z * k, pitch: g.pitch * k, yaw: g.yaw * k, roll: g.roll * k };
  q.spin = home + (p.spin - home) * k; if (k <= 0) q.spin = 0;
  q.spinShift = p.spinShift * k; q.spinHand = p.spinHand * k;
  q.hand = { w: h.w * k, palm: h.palm, u: h.u, twist: h.twist }; q.unaim = p.unaim * k;
  q.cell = p.cell === 'hand' ? 'hand' : 'well'; q.protr = p.cell === 'well' ? p.protr * k : p.protr;
  q.fly = p.fly; q.power = 1 + (p.power - 1) * k; q.flash = p.flash * k; q.fill = 1 + (p.fill - 1) * k;
  return q;
}

/** fresh cell in the hand: from `start` to the mouth of the well, arriving along the eject direction */
export function cellPath(start, rest, dir, u) {
  const end = rest.map((v, i) => v + dir[i] * PROTR), mid = end.map((v, i) => v + dir[i] * 0.15 + [-0.035, 0, 0.01][i]);
  return end.map((v, i) => (1 - u) * (1 - u) * start[i] + 2 * u * (1 - u) * mid[i] + u * u * v);
}

/** the spent cell after `tau` seconds: displacement (camera space, m) and tumble angle (rad). v0 = camera-space launch velocity */
export function flight(v0, tau) {
  const G = -3.4;
  return { d: [v0[0] * tau, v0[1] * tau + 0.5 * G * tau * tau, v0[2] * tau], angle: 11 * tau };
}
export const FLIGHT_TIME = 0.7;
