/**
 * Spring chains for the Noonwife (straw skirt, veil, shawl, ribbon). Pure JS, no imports: the game and the Blender
 * films (tools/wife/chains_cli.mjs) run this same step. Matrices are column-major 4x4 (THREE.Matrix4.elements).
 *   defs:  [{ name, anchor, pts: [[x,y,z]...] (rest, in anchor-bone space), stiff: [..], follow, wind, rad, radial }]
 *   frame: { anchors: { bone: m16 }, caps: [[ax,ay,az,bx,by,bz,r,isLeg]], center: [x,y,z] (hips), wave, phase, ground }
 *
 * Built to be smooth: every particle is its animated point T plus an offset. The offset is a damped spring solved
 * exactly for the frame's own dt (no fixed steps, the same motion at 30 or 144 fps). Legs, body and ground never fight
 * the spring: they are continuous fields, low-passed, added on top. Nothing switches sides or snaps.
 */
const len = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

export function createChains(defs, { up = 1, ground: floor = 0 } = {}) {
  let ground = floor;
  const fw = up === 1 ? 2 : 1; // the other horizontal axis
  const ZETA = 0.7;
  const chains = defs.map((d, ci) => {
    const n = d.pts.length;
    return {
      ...d, ci, n,
      radial: !!d.radial, drape: d.drape || 0, ripple: d.ripple || 0, P: Float64Array.from(d.pts.flat()), R: d.rest ? Float64Array.from(d.rest.flat()) : null, // one shape for every chain
      p: new Float64Array(n * 3), // what is drawn
      t: new Float64Array(n * 3), // animated target
      u: new Float64Array(n * 3), // previous target
      e: new Float64Array(n * 3), // spring offset
      v: new Float64Array(n * 3), // and its velocity
      c: new Float64Array(n * 3), // low-passed push from legs / body
      d: new Float64Array(n * 3), // low-passed push from the straw underneath
    };
  });
  const skirt = chains.filter((c) => c.radial);
  const angle = new Float64Array(skirt.length);
  const push = new Float64Array(3);
  let time = 0, started = false;

  // how much of each skirt joint hangs from the hips' PLACE rather than their tilt and twist: straw is not a stiff
  // cone on a two metre lever. Low down it hangs under its own weight, at its own height over the ground.
  const HANG = [0, 0.3, 0.7, 0.92, 1, 1];
  function targets(c, m, out, hang) {
    for (let i = 0; i < c.n; i++) {
      const x = c.P[i * 3], y = c.P[i * 3 + 1], z = c.P[i * 3 + 2];
      let X = m[0] * x + m[4] * y + m[8] * z + m[12];
      let Y = m[1] * x + m[5] * y + m[9] * z + m[13];
      let Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (hang && c.R) {
        const k = HANG[i] ?? 1, rx = c.R[i * 3], rz = c.R[i * 3 + 2];
        X += (hang.x + hang.cos * rx + hang.sin * rz - X) * k;
        Y += (ground + c.R[i * 3 + 1] - Y) * k;
        Z += (hang.z - hang.sin * rx + hang.cos * rz - Z) * k;
      }
      out[i * 3] = X; out[i * 3 + 1] = Y; out[i * 3 + 2] = Z;
    }
  }
  const softplus = (x, k) => (x > 8 * k ? x : x < -8 * k ? 0 : k * Math.log1p(Math.exp(x / k)));
  const softmax = (x, m) => (x <= 0 ? 0 : m * Math.tanh(x / m));

  /** straw over a leg: only ever outwards from the body axis, as much as the leg needs, blended over angle and height */
  function legPush(x, o, caps, center) {
    const px = x[o] - center[0], pf = x[o + fw] - center[fw], R = len(px, pf) || 1e-6, ux = px / R, uf = pf / R;
    let sum = 0;
    for (let ci = 0; ci < caps.length; ci++) {
      const cap = caps[ci];
      if (!cap[7]) continue;
      for (let s = 0; s <= 6; s++) {
        const k = s / 6;
        const lx = cap[0] + (cap[3] - cap[0]) * k - center[0], lf = cap[fw] + (cap[3 + fw] - cap[fw]) * k - center[fw];
        const h = cap[up] + (cap[3 + up] - cap[up]) * k;
        const lu = lx * ux + lf * uf, lv = lf * ux - lx * uf;
        const need = softplus(lu + cap[6] + 0.1 - R, 0.035);
        if (need <= 0) continue;
        const dz = h - x[o + up];
        // thighs and knees stay under the straw; lower down the shin may come through
        const cover = 0.15 + 0.85 / (1 + Math.exp(-(h - ground - 0.6) / 0.1));
        const a = Math.exp(-(dz * dz) / (dz > 0 ? 0.1 : 0.32) - (lv * lv) / 0.09) * need * cover;
        sum += a * a * a * a;
      }
    }
    const amt = softmax(Math.sqrt(Math.sqrt(sum)), 0.8);
    push[0] = 0; push[1] = 0; push[2] = 0;
    push[0] = ux * amt; push[fw] = uf * amt;
  }

  /** veil, shawl: out of the body's capsules */
  function bodyPush(x, o, rad, caps) {
    let qx = x[o], qy = x[o + 1], qz = x[o + 2];
    for (let ci = 0; ci < caps.length; ci++) {
      const cap = caps[ci];
      const dx = cap[3] - cap[0], dy = cap[4] - cap[1], dz = cap[5] - cap[2];
      let k = ((qx - cap[0]) * dx + (qy - cap[1]) * dy + (qz - cap[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1);
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      const ex = qx - cap[0] - dx * k, ey = qy - cap[1] - dy * k, ez = qz - cap[2] - dz * k;
      const d = len(ex, ey, ez);
      const pen = softplus(cap[6] + rad - d, 0.012);
      if (pen <= 0) continue;
      const s = pen / (d + 0.03); // fades out at the axis instead of flipping
      qx += ex * s; qy += ey * s; qz += ez * s;
    }
    push[0] = qx - x[o]; push[1] = qy - x[o + 1]; push[2] = qz - x[o + 2];
  }

  /** where the straw is at this height, per skirt chain: any angle is then a smooth blend of its neighbours */
  function drapePush(x, o, mode, center) {
    const px = x[o] - center[0], pf = x[o + fw] - center[fw], R = len(px, pf) || 1e-6, a = Math.atan2(pf, px), z = x[o + up];
    let sw = 0, sr = 0;
    for (let i = 0; i < skirt.length; i++) {
      const c = skirt[i], p = c.p;
      const w = Math.exp((Math.cos(angle[i] - a) - 1) * 14);
      let r = 0;
      for (let j = 1; j < c.n; j++) {
        const q = j * 3;
        if (p[q + up] <= z || j === c.n - 1) {
          let k = (p[q - 3 + up] - z) / ((p[q - 3 + up] - p[q + up]) || 1e-6);
          k = k < 0 ? 0 : k > 1 ? 1 : k;
          r = len(p[q - 3] + (p[q] - p[q - 3]) * k - center[0], p[q - 3 + fw] + (p[q + fw] - p[q - 3 + fw]) * k - center[fw]);
          break;
        }
      }
      sw += w; sr += w * r;
    }
    push[0] = 0; push[1] = 0; push[2] = 0;
    if (!sw) return;
    const fade = 1 / (1 + Math.exp((z - ground - 1.85) / 0.08)); // above the skirt there is nothing to lie on
    const min = (sr / sw) * 1.07 + 0.02;
    let d = softplus(min - R, 0.025);
    if (mode === 2) d -= softplus(R - min - 0.03, 0.025) * 0.5; // the ribbon lies ON the straw, both ways
    d *= fade;
    push[0] = (px / R) * d; push[fw] = (pf / R) * d;
  }

  function lowpass(buf, k, value, rise, fall) {
    buf[k] = started ? buf[k] + (value - buf[k]) * (Math.abs(value) > Math.abs(buf[k]) ? rise : fall) : value;
    return buf[k];
  }

  function solve(c, dt, frame) {
    const { p, t, u, e, v } = c, center = frame.center;
    for (let i = 0; i < 3; i++) p[i] = t[i]; // the root particle is pinned
    const reach = c.radial ? 0.18 : c.drape === 1 ? 0.3 : 0.16;
    const rise = 1 - Math.exp(-(c.radial ? 20 : 14) * dt), fall = 1 - Math.exp(-7 * dt);
    for (let i = 1; i < c.n; i++) {
      const o = i * 3, f = c.follow.length ? c.follow[i] : c.follow;
      const lag = c.radial ? Math.min(0.45, (1 - f) * 2.5) : (0.22 * i) / (c.n - 1);
      const w = Math.min(20, Math.max(6, Math.sqrt(c.stiff[i]) * (c.radial ? 36 : 48))), wd = w * Math.sqrt(1 - ZETA * ZETA);
      const ex = Math.exp(-ZETA * w * dt), C = Math.cos(wd * dt), S = Math.sin(wd * dt);
      // where the offset wants to rest: wind, and a wave that runs down the cloth with every step
      const gust = c.wind * 0.018 * (i / c.n) * (0.6 + 0.4 * Math.sin(time * 1.9 + c.ci * 0.8 - i * 0.7));
      const wave = c.ripple && frame.wave ? frame.wave * 0.03 * (i / c.n) * Math.sin(frame.phase * Math.PI * 4 - i * 1.5 - c.ci * 0.9) : 0;
      const dx = t[o] - center[0], df = t[o + fw] - center[fw], l = len(dx, df) || 1;
      for (let a = 0; a < 3; a++) {
        const rest = a === 0 ? gust * Math.sin(time * 0.7 + c.ci * 0.5) + (dx / l) * wave : a === fw ? gust * Math.cos(time * 1.3 + c.ci * 0.37) + (df / l) * wave : 0;
        const x0 = e[o + a] - (t[o + a] - u[o + a]) * lag - rest, v0 = v[o + a];
        e[o + a] = rest + ex * (x0 * C + ((v0 + ZETA * w * x0) / wd) * S);
        v[o + a] = ex * (v0 * C - ((w * w * x0 + ZETA * w * v0) / wd) * S);
      }
    }
    // soft limit, then the fields, each through its own low-pass so nothing ever jumps
    for (let i = 1; i < c.n; i++) {
      const o = i * 3, max = (reach * i) / (c.n - 1);
      const l = len(e[o], e[o + 1], e[o + 2]), s = l > 1e-9 ? softmax(l, max) / l : 0;
      p[o] = t[o] + e[o] * s; p[o + 1] = t[o + 1] + e[o + 1] * s; p[o + 2] = t[o + 2] + e[o + 2] * s;
      if (c.radial) legPush(p, o, frame.caps, center);
      else if (c.drape !== 2) bodyPush(p, o, c.rad, frame.caps);
      else push.fill(0);
      for (let a = 0; a < 3; a++) p[o + a] += lowpass(c.c, o + a, push[a], rise, fall);
      if (c.drape) {
        drapePush(p, o, c.drape, center);
        for (let a = 0; a < 3; a++) p[o + a] += lowpass(c.d, o + a, push[a], rise, rise);
      }
      // straw runs downwards: each length of stalk leans at most about 25 degrees to the side, giving softly
      if (c.radial) {
        const dx = t[o] - center[0], df = t[o + fw] - center[fw], l = len(dx, df) || 1, sx = -df / l, sf = dx / l;
        const side = (p[o] - p[o - 3] - (t[o] - t[o - 3])) * sx + (p[o + fw] - p[o - 3 + fw] - (t[o + fw] - t[o - 3 + fw])) * sf;
        const max = 0.45 * Math.abs(t[o + up] - t[o - 3 + up]) + 1e-4, a = Math.abs(side), knee = 0.6 * max;
        if (a > knee) {
          const cut = Math.sign(side) * (a - knee - (max - knee) * Math.tanh((a - knee) / (max - knee)));
          p[o] -= sx * cut; p[o + fw] -= sf * cut;
        }
      }
      // straw and cloth that meet the ground lie out on it: what cannot go down goes outwards, so no segment folds up
      const under = softplus(ground + 0.02 - p[o + up], 0.03);
      if (under > 0) {
        const dx = t[o] - center[0], df = t[o + fw] - center[fw], l = len(dx, df) || 1;
        p[o + up] += under; p[o] += (dx / l) * under * 0.6; p[o + fw] += (df / l) * under * 0.6;
      }
    }
  }

  return {
    chains,
    reset() { started = false; },
    /** Advance by dt seconds to this frame's pose. */
    step(dt, frame) {
      if (frame.ground !== undefined) ground = frame.ground;
      for (const c of chains) { c.u.set(c.t); targets(c, frame.anchors[c.anchor], c.t, c.radial ? frame.hang : null); }
      const step = Math.min(dt, 0.1);
      // a jump of the whole body (spawn, teleport) starts afresh
      if (started && chains.length && Math.abs(chains[0].t[0] - chains[0].u[0]) + Math.abs(chains[0].t[fw] - chains[0].u[fw]) > 1.2) started = false;
      if (!started) for (const c of chains) { c.u.set(c.t); c.e.fill(0); c.v.fill(0); c.c.fill(0); c.d.fill(0); }
      time += step;
      for (let i = 0; i < skirt.length; i++) {
        const c = skirt[i], k = (c.n - 1) * 3;
        angle[i] = Math.atan2(c.t[k + fw] - frame.center[fw], c.t[k] - frame.center[0]);
      }
      // skirt first: veil and ribbon lie on it
      for (const c of skirt) solve(c, step, frame);
      for (const c of chains) if (!c.radial) solve(c, step, frame);
      started = true;
    },
  };
}
