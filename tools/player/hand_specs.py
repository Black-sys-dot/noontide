"""What each clip asks of the hand. Targets are in gun space (barrel +Y, up +Z, right +X). Used by hand_solve.py (run this file)."""
import json, math, os, sys
import numpy as np
import realhand as RH
from hand_solve import *

FDIR_R = (-0.215, 0.950, 0.225)     # forearm (elbow -> wrist) of the hip hold: locked, as before
FDIR_R_AIM = (-0.135, 0.968, 0.21)

# ---- right hand on the grip: web high on the backstrap, three fingers round the front strap, thumb forward on the left
GRIP_WAY = {
    'index':  [(0.036, -0.004, -0.004, 4.0), (0.028, 0.045, -0.003), (0.006, 0.058, -0.003), (-0.012, 0.056, -0.003)],
    'middle': [(0.037, -0.004, -0.035, 4.0), (0.024, 0.030, -0.036, 0.5), (-0.022, 0.030, -0.035), (-0.034, -0.024, -0.033, 9.0)],
    'ring':   [(0.037, -0.006, -0.052, 3.0), (0.023, 0.027, -0.050, 0.5), (-0.021, 0.026, -0.048), (-0.034, -0.026, -0.047, 9.0)],
    'pinky':  [(0.035, -0.010, -0.067, 1.5), (0.020, 0.021, -0.064, 1.5), (-0.017, 0.020, -0.061, 2.0), (-0.033, -0.022, -0.059, 9.0)],
    'thumb':  [(0.028, -0.056, 0.000, 3.0), (-0.018, -0.054, -0.002, 2.0), (-0.034, -0.024, 0.000, 4.0), (-0.034, 0.008, -0.001, 6.0)],
}
PINKY_LIM = [(-12, 8), (-20, 90), (0, 108), (0, 75)]
THUMB_LIM = [(-55, 55), (-45, 65), (-5, 38), (-8, 22), (-70, 70), (-14, 14)]


def seated(yaw, mcp=(0.038, 0.002, -0.042), pitch=0.1):
    """start placement: knuckles at the front-right corner, hand turned `yaw` degrees about the grip (palm facing forward-left)"""
    a = np.radians(yaw)
    F = np.array([-np.sin(a), np.cos(a), pitch]); F /= np.linalg.norm(F)
    T = np.array([0, -pitch, 1.0]); T -= F * F.dot(T); T /= np.linalg.norm(T)
    D = np.cross(F, T)
    return (F, T, np.array(mcp) - (F * 0.096 + T * -0.01 + D * -0.005))


def multi(build, frames, rounds=2):
    best = None
    for k, fr in enumerate(frames):
        p = build(fr); p.staged(rounds, seed=k + 1)
        print(' start', k, round(float(p.cost)))
        if best is None or p.cost < best.cost: best = p
    return best


def grip(gun, fdir=FDIR_R, frame=None):
    return Problem('R', gun, GRIP_WAY,
                   {'middle': (0.8, 1.0, 1.5), 'ring': (0.8, 1.0, 1.5), 'pinky': (0.5, 0.9, 1.3), 'index': (0, 0.4, 1.5), 'thumb': (0, 0.8, 2.2)},
                   region=[('web', (0.004, -0.052, -0.001), 0.6, 1.0), ('heel', None, 0, 2.5), ('palm', None, 0, 0.5), ('mcp', None, 0, 0.7)],
                   fdir=fdir, move=0.1, lim={'thumb': THUMB_LIM, 'pinky': PINKY_LIM}, tol=(0.0006, 0.0095),
                   prefer={'index': (0, 25, 60, 30), 'thumb': (0, 10, 12, 8, 0, 0)}, frame=frame)


SPEC = {}


def spec(f): SPEC[f.__name__] = f; return f


# ---- the tonic bottle held in the left fist (arms.js puts its own flask on tonic_anchor); axis toward the thumb
BOTTLE_C, BOTTLE_AXIS, BOTTLE_R = (0.095, -0.004, -0.040), (0.0, 1.0, 0.0), 0.021


def left_frame(F, T, wrist):
    F = np.array(F, float); F /= np.linalg.norm(F); T = np.array(T, float); T -= F * F.dot(T); T /= np.linalg.norm(T)
    return F, T, np.array(wrist, float)


@spec
def bottle(gun, cell, out):
    F, T, O = left_frame((1, 0, 0), (0, 0, 1), (-0.3, 0, 0))
    M = np.c_[F, T, -np.cross(F, T)]
    c, ax = M @ np.array(BOTTLE_C) * 1.0 + O, M @ np.array(BOTTLE_AXIS)
    c = np.c_[F, T, np.cross(F, T)] @ (np.array(BOTTLE_C) * (1, 1, -1)) + O
    ax = np.c_[F, T, np.cross(F, T)] @ np.array(BOTTLE_AXIS)
    p = Problem('L', capsule_cyl(c, ax, BOTTLE_R, 0.056), {}, {f: (0.7, 1.0, 1.0) for f in ('index', 'middle', 'ring', 'pinky')} | {'thumb': (0, 0.7, 1.0)},
                move=60.0, frame=(F, T, O), tol=(0.0006, 0.002), lim={'thumb': THUMB_LIM},
                prefer={f: (0, 50, 60, 35) for f in ('index', 'middle', 'ring', 'pinky')})
    p.staged(2); return p


@spec
def relaxed(gun, cell, out):
    """down and out of the picture at the hip"""
    F, T, O = left_frame((0.35, 0.86, -0.36), (0.10, 0.42, 0.90), (0, 0, 0))
    O = np.array(cam_to_gun((-0.10, -0.50, -0.50))) - F * 0.1
    p = Problem('L', lambda P: np.full(len(P), 0.03), {}, {}, frame=(F, T, O),
                fixed={'index': (0, 14, 22, 14), 'middle': (0, 22, 30, 18), 'ring': (0, 28, 36, 22), 'pinky': (-3, 34, 40, 25), 'thumb': (0, 8, 10, 10, 0, 0)})
    p.x = p.x0(); p.cost = 0; return p


def cam_to_gun(p, hip=(0.21, -0.185, -0.68), rot=(-0.03, 0.22, -0.3)):
    """camera space -> gun space for the game's hip pose with arms (src/fps/arms.js)"""
    a, b, c = rot
    X = RH.rot(np.array([1.0, 0, 0]), a); Y = RH.rot(np.array([0, 1.0, 0]), math.pi + b); Z = RH.rot(np.array([0, 0, 1.0]), c)
    g = RH.rot(np.array([0, 1.0, 0]), math.pi).T @ (Y @ X @ Z).T @ (np.array(p) - np.array(hip)) - np.array((0, 0.012, 0.061))
    return (g[0], -g[2], g[1])


def main():
    g = np.load(sys.argv[1])
    gun = Grid(g['gun_sdf'], g['gun_lo'], g['gun_h'])
    cell = Grid(g['cell_sdf'], g['cell_lo'], g['cell_h'])
    path = os.path.join(HERE, 'hand_poses.json')
    out = json.load(open(path)) if os.path.exists(path) else {}
    names = sys.argv[2:] or list(SPEC)
    for n in names:
        p = SPEC[n](gun=gun, cell=cell, out=out)
        p.report(n)
        out[n] = p.result()
        json.dump(out, open(path, 'w'), indent=1)


@spec
def grip_hip(gun, cell, out):
    p = multi(lambda fr: grip(gun, frame=fr), [seated(y) for y in (-10, 5, 20, 35)], 3)
    return fingers_even(gun, thumb_forward(gun, p))


# the thumb on its own, hand and fingers held: round behind the backstrap under the overhang, then forward along the left
# side under the cat panel. A plain search over its six angles: (IP joint target, tip target), penetration beyond 2 mm costs
THUMB_IP, THUMB_TIP = (-0.037, -0.018, -0.002), (-0.035, 0.012, -0.001)
THUMB_WIDE = [(-80, 80), (-65, 80), (-10, 55), (-10, 45), (-100, 100), (-35, 35)]


def thumb_forward(gun, p):
    base = p.result()
    m = RH.HandMesh('R'); R = np.array(base['R']); O = np.array(base['O'])
    sel = m.W[:, [RH.BI['thumb_02'], RH.BI['thumb_03']]].sum(1) > 0.5
    lo, hi = np.array(THUMB_WIDE, float).T * D2R

    def cost(a):
        X, J = RH.bone_matrices(m, {**{f: np.zeros(6) for f in RH.FINGERS}, 'thumb': a})
        Jw = J['thumb'] @ R.T + O
        pen = np.maximum(0, -(gun(RH.skin(m.V[sel], m.W[sel], X) @ R.T + O) + 0.002)) * 1000
        return (((Jw[2] - THUMB_IP) ** 2).sum() * 0.6e6 + ((Jw[3] - THUMB_TIP) ** 2).sum() * 1e6 + 0.3 * (pen @ pen)
                + 0.02 * np.linalg.norm(a[[2, 3]] / D2R))

    rng = np.random.default_rng(3)
    cands = sorted(((cost(a), k, a) for k, a in enumerate(rng.uniform(lo, hi, (8000, 6)))))
    best = (np.inf, None)
    for c, _, a in cands[:12]:
        for step in (10, 5, 2.5, 1.2, 0.6):
            for _ in range(120):
                b = np.clip(a + rng.normal(0, step * D2R, 6), lo, hi); cb = cost(b)
                if cb < c: c, a = cb, b
        if c < best[0]: best = (c, a)
    base['angles']['thumb'] = (best[1] / D2R).tolist()
    p.result = lambda: base
    return p


# the three lower fingers, hand held: stacked evenly under the guard, last segments flat on the left panel. Each finger's four
# angles are searched for joint targets, pads on the gun and no finger inside its neighbour
EVEN = {f: (np.array([(0.022, 0.030, z - 0.003), (-0.022, 0.030, z - 0.001), (-0.034, -0.024, z)]))
        for f, z in (('middle', -0.032), ('ring', -0.048), ('pinky', -0.063))}
EVEN_LIM = [(-18, 16), (-20, 90), (0, 108), (0, 80)]


def inside(P, N, Q):
    """how deep points P lie inside the surface with vertices Q and normals N"""
    D = np.linalg.norm(P[:, None] - Q[None], axis=2); j = D.argmin(1)
    return np.maximum(0, -((P - Q[j]) * N[j]).sum(1)) * (D[np.arange(len(P)), j] < 0.008)


def fingers_even(gun, p):
    base = p.result()
    m = RH.HandMesh('R'); R = np.array(base['R']); O = np.array(base['O'])
    part = {f: m.W[:, [RH.BI[f'{f}_0{i}'] for i in (2, 3)]].sum(1) > 0.6 for f in RH.FINGERS}
    lo, hi = np.array(EVEN_LIM, float).T * D2R
    rng = np.random.default_rng(11)
    for turn in range(2):
        for f in ('middle', 'ring', 'pinky'):
            posed = placed(base, m); N = RH.vnormals(posed, m.F)
            near = {'middle': ('index', 'ring'), 'ring': ('middle', 'pinky'), 'pinky': ('ring',)}[f]
            if turn == 0: near = near[:1]
            Q = np.concatenate([posed[part[g]] for g in near]); QN = np.concatenate([N[part[g]] for g in near])
            sel = np.where(part[f])[0]; tip = m.W[sel, RH.BI[f'{f}_03']] > 0.6

            def cost(a):
                ang = {g: np.zeros(6 if g == 'thumb' else 4) for g in RH.FINGERS}; ang[f] = a
                X, J = RH.bone_matrices(m, ang)
                Jw = J[f] @ R.T + O
                P = RH.skin(m.V[sel], m.W[sel], X) @ R.T + O
                d = (Jw[1:] - EVEN[f]) * 1000 * np.array([(0.25, 0.1, 0.5), (0.3, 0.15, 0.7), (0.5, 0.35, 1.0)])
                sd = gun(P) * 1000
                pen = np.maximum(0, -sd - 4.5)
                gap = max(0.0, sd[tip].min()), max(0.0, sd[~tip].min())
                over = np.maximum(0, inside(P, QN, Q) * 1000 - 1.8)
                return (d * d).sum() + 0.4 * (pen @ pen) + 6 * (gap[0] ** 2 + gap[1] ** 2) + 3 * (over @ over) / 4

            start = np.array(base['angles'][f]) * D2R
            cands = sorted([(cost(a), k, a) for k, a in enumerate(rng.uniform(lo, hi, (2500, 4)))] + [(cost(start), -1, start)], key=lambda x: x[:2])
            best = (np.inf, None)
            for c, _, a in cands[:6]:
                for step in (10, 5, 2.5, 1.2, 0.6):
                    for _ in range(60):
                        b = np.clip(a + rng.normal(0, step * D2R, 4), lo, hi); cb = cost(b)
                        if cb < c: c, a = cb, b
                if c < best[0]: best = (c, a)
            base['angles'][f] = (best[1] / D2R).tolist()
            print(' even', f, round(float(best[0])), [round(float(x)) for x in best[1] / D2R])
    p.result = lambda: base
    return p


def fill(mesh, entry, gun, rest):
    """the heel and palm flesh take up the space behind the backstrap: pull palm vertices that hover there onto the grip.
    Returns the rest offsets including this."""
    X, _ = RH.bone_matrices(mesh, {f: np.array(a) * D2R for f, a in entry['angles'].items()})
    mir = np.array([1, 1, 1 if entry['side'] == 'R' else -1]); R = np.array(entry['R']); O = np.array(entry['O'])
    B = np.einsum('nb,bij->nij', mesh.W, X)
    A = np.einsum('ij,njk->nik', R @ np.diag(mir), B[:, :, :3]); b = (B[:, :, 3] * mir) @ R.T + O
    P = np.einsum('nij,nj->ni', A, mesh.V + rest) + b
    sd = gun(P); e = 0.0015
    g = np.stack([gun(P + np.eye(3)[k] * e) - gun(P - np.eye(3)[k] * e) for k in range(3)], 1)
    g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
    N = RH.vnormals(P, mesh.F if entry['side'] == 'R' else mesh.F[:, ::-1])
    soft = mesh.W[:, RH.BI['hand']] + mesh.W[:, RH.BI['thumb_01']] > 0.6
    sel = (soft & ((N * g).sum(1) < -0.25) & (P[:, 1] < -0.022) & (P[:, 2] > -0.082) & (P[:, 2] < -0.004) & (sd > 0) & (sd < 0.022))
    D = np.zeros_like(P); D[sel] = -g[sel] * (sd[sel] + 0.0004)[:, None]
    adj = [set() for _ in P]
    for i, j, k in mesh.F:
        adj[i] |= {j, k}; adj[j] |= {i, k}; adj[k] |= {i, j}
    nb = [np.array(sorted(a)) for a in adj]
    D0 = D.copy()
    for _ in range(14):
        D = np.array([0.4 * D[i] + 0.6 * D[nb[i]].mean(0) for i in range(len(P))])
        D[sel] = 0.5 * D[sel] + 0.5 * D0[sel]
    Q = P + D; s2 = gun(Q); deep = (s2 < -0.0004) & (np.linalg.norm(D, axis=1) > 0.0003)
    Q[deep] += g[deep] * (-0.0004 - s2[deep])[:, None]
    print('CHECK fill: palm vertices pulled', int(sel.sum()), 'largest %.1f mm' % (np.linalg.norm(Q - P, axis=1).max() * 1000))
    return np.einsum('nij,nj->ni', np.linalg.inv(A), Q - b) - mesh.V


# ---- left hand, two-handed aim: palm fills the open left side, fingers over the right hand's fingers
SUP_WAY = {
    'index':  [(-0.042, 0.026, -0.038, 2.0), (-0.016, 0.052, -0.040), (0.016, 0.053, -0.041), (0.036, 0.040, -0.042, 2.0)],
    'middle': [(-0.043, 0.022, -0.056, 2.0), (-0.016, 0.049, -0.058), (0.017, 0.049, -0.059), (0.037, 0.035, -0.059, 2.0)],
    'ring':   [(-0.042, 0.015, -0.078, 1.0), (-0.017, 0.040, -0.079), (0.012, 0.041, -0.079), (0.032, 0.029, -0.079)],
    'pinky':  [(-0.040, 0.006, -0.094, 1.0), (-0.017, 0.028, -0.094), (0.006, 0.029, -0.094), (0.022, 0.021, -0.093)],
    'thumb':  [(-0.040, -0.052, -0.050, 0.3), (-0.040, -0.028, -0.026), (-0.038, 0.002, -0.020, 2.0), (-0.035, 0.028, -0.016, 2.0)],
}


def placed_grid(out, name):
    m = RH.HandMesh(out[name]['side']); m.V = m.V + CONF.get(out[name]['side'], 0)
    P = placed(out[name], m); F = m.F if out[name]['side'] == 'R' else m.F[:, ::-1]
    return mesh_grid(P, F, P.min(0) - 0.012, P.max(0) + 0.012)


CONF = {}
FDIR_L = (0.410, 0.890, 0.200)


@spec
def support(gun, cell, out):
    both = union(gun, placed_grid(out, 'grip'))

    def build(fr):
        return Problem('L', both, SUP_WAY, {f: (0.5, 0.8, 1.0) for f in ('index', 'middle', 'ring', 'pinky')} | {'thumb': (0, 0.6, 1.0)},
                       region=[('heel', None, 0, 0.6), ('palm', None, 0, 0.3)], fdir=FDIR_L, move=0.1, tol=(0.0006, 0.003), frame=fr)
    frames = []
    for yaw, roll in ((-10, 0), (10, 0), (25, 0)):
        a = np.radians(yaw); F = np.array([np.sin(a), np.cos(a), -0.12]); F /= np.linalg.norm(F)
        T = np.array([0, 0.35, 0.93]); T -= F * F.dot(T); T /= np.linalg.norm(T); D = -np.cross(F, T)
        frames.append((F, T, np.array((-0.042, 0.022, -0.060)) - (F * 0.096 + T * -0.01 + D * -0.005)))
    return apart(both, multi(build, frames, 2))


def apart(obstacle, p):
    """left index, middle and ring: small changes of spread and ring curl until none is inside another"""
    base = p.result(); m = RH.HandMesh('L'); rng = np.random.default_rng(5)
    part = {f: m.W[:, [RH.BI[f'{f}_0{i}'] for i in (2, 3)]].sum(1) > 0.8 for f in RH.FINGERS}
    both = part['index'] | part['middle'] | part['ring']

    def changed(v):
        a = {f: list(x) for f, x in base['angles'].items()}
        a['index'][0] += v[0]; a['middle'][0] += v[1]; a['ring'][0] += v[2]
        for k in (1, 2, 3): a['ring'][k] += v[2 + k]
        return {**base, 'angles': a}

    def cost(v):
        P = placed(changed(v), m); N = RH.vnormals(P, m.F[:, ::-1])
        over = [float(inside(P[part[a]], N[part[b]], P[part[b]]).max()) * 1000 for a, b in (('index', 'middle'), ('middle', 'ring'), ('ring', 'pinky'))]
        pen = max(0.0, float(-obstacle(P[both]).min()) * 1000 - 4)
        return sum(max(0, x - 1) ** 2 for x in over) + 0.3 * pen ** 2 + 0.002 * float(v @ v)
    best = np.zeros(6); bc = cost(best)
    for it in range(900):
        t = np.clip(best + rng.normal(0, 16 if it < 400 else 8 if it < 700 else 4, 6) * (rng.random(6) < 0.6), -35, 35); c = cost(t)
        if c < bc: best, bc = t, c
    out = changed(best); p.result = lambda: out
    return p


# ---- the cell (the magazine) in the left hand: it rests in the upturned palm, fingers up the far side, and the forearm comes from
# the lower left of the picture at the reload's gun attitude (CELL_ARM / PALM_ARM: that direction, elbow -> wrist, in gun space)
CELL_ARM, PALM_ARM = (0.519, 0.703, 0.486), (0.47, 0.72, 0.51)
CELL_BASE = np.array((0.0, -0.028, -0.074))
CELL_DOWN = np.array((0.0, -0.39, -0.92))   # out of the cell's sloping base


def palm_up(flat, u, pad, at=CELL_BASE):
    """left hand frame (F, T, wrist): palm under the base, fingers along `flat`"""
    F = np.array(flat, float); F /= np.linalg.norm(F)
    D = CELL_DOWN - F * F.dot(CELL_DOWN); D /= np.linalg.norm(D)
    T = np.cross(F, D)
    return (F, T, at + D * pad - F * u)


@spec
def cellhold(gun, cell, out):
    def build(fr):
        p = Problem('L', cell, {}, {f: (0.6, 1.0, 1.3) for f in ('index', 'middle', 'ring', 'pinky')} | {'thumb': (0, 0.9, 1.6)},
                    region=[('palm', tuple(CELL_BASE + CELL_DOWN * 0.005), 0.25, 1.0), ('heel', None, 0, 0.3)], fdir=CELL_ARM, move=0.08,
                    tol=(0.0005, 0.002), frame=fr, clear=(lambda P: -0.043 - P[:, 2], 0.0),
                    prefer={'thumb': (0, 8, 14, 10, 0, 0), **{f: (0, 45, 50, 30) for f in ('index', 'middle', 'ring', 'pinky')}},
                    lim={'thumb': THUMB_LIM, **{f: [(-12, 12), (-6, 88), (0, 100), (0, 75)] for f in ('index', 'middle', 'ring', 'pinky')}})
        p.fdir_max, p.fdir_w = 30, 4.0
        return p
    return multi(build, [palm_up(f, u, 0.023) for f, u in (((0.6, 0.76, 0.2), 0.065), ((0.75, 0.62, 0.25), 0.075), ((0.5, 0.8, 0.3), 0.085), ((0.85, 0.45, 0.25), 0.07))], 2)


@spec
def cellpalm(gun, cell, out):
    F, T, O = palm_up((0.58, 0.79, 0.18), 0.066, 0.0235, np.array((0.0, -0.033, -0.0765)))
    p = Problem('L', cell, {}, {}, region=[('palm', None, 0, 0.6)], move=3.0, frame=(F, T, O), tol=(0.0005, 0.001), fdir=PALM_ARM,
                fixed={'index': (0, 6, 14, 8), 'middle': (0, 8, 16, 8), 'ring': (0, 12, 20, 10), 'pinky': (-4, 16, 24, 12), 'thumb': (20, -10, 6, 4, 0, 0)})
    p.solve(); return p


# ---- the gun twirling on the index finger. The spin axis runs through the hole in front of the trigger (reload.js:
# TRIGGER_PIVOT and SPIN_OFFSET are these in glTF axes), the finger lies along it and everything else stays clear to the right
SPIN_HOLE, SPIN_OFF = np.array((0.0, 0.061, -0.003)), np.array((-0.015, 0.008, 0.012))
SPIN_WIDE = 0.038      # the gun is within +-34 mm of its middle plane


@spec
def spin(gun, cell, out):
    P = SPIN_HOLE + SPIN_OFF
    m = RH.HandMesh('R')
    F = np.array((-0.28, 0.95, 0.14)); F /= np.linalg.norm(F)
    T = np.array((0.0, 0.0, 1.0)); T -= F * F.dot(T); T /= np.linalg.norm(T)
    R = np.c_[F, T, np.cross(F, T)]
    ang = {'index': [0, 86, 6, 4], 'middle': [0, 14, 30, 20], 'ring': [-2, 22, 36, 24], 'pinky': [-5, 28, 40, 26], 'thumb': [10, -5, 10, 8, 0, 0]}

    def posed(a):
        X, J = RH.bone_matrices(m, {f: np.array(v, float) * D2R for f, v in a.items()})
        return RH.skin(m.V, m.W, X), J
    _, J = posed(ang)
    e = R @ (J['index'][3] - J['index'][1]); e /= np.linalg.norm(e); want = np.array((-1.0, 0, 0))
    axis = np.cross(e, want); n = np.linalg.norm(axis)
    if n > 1e-6: R = RH.rot(axis / n, math.atan2(n, e @ want)) @ R
    mcp, pip = R @ J['index'][0], R @ J['index'][1]
    O = np.array((0.067 - mcp[0], P[1] - pip[1], P[2] - pip[2]))
    part = {f: m.W[:, [RH.BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1) > 0.5 for f in RH.FINGERS}
    rng = np.random.default_rng(2)
    lims = {f: [(-14, 14), (-10, 45), (5, 70), (5, 50)] for f in ('middle', 'ring', 'pinky')} | {'thumb': [(-55, 55), (-55, 40), (-5, 35), (-5, 30), (-60, 60), (-14, 14)]}
    for f, lim in lims.items():
        lo, hi = np.array(lim, float).T

        def cost(a):
            V, _ = posed({**{g: np.zeros(len(ang[g])) for g in ang}, f: a})
            x = (V[part[f]] @ R.T + O)[:, 0]
            over = np.maximum(0, SPIN_WIDE - x) * 1000
            return over @ over + 0.02 * np.sum((np.array(a) - ang[f]) ** 2)
        best = np.array(ang[f], float); bc = cost(best)
        for it in range(500):
            t = np.clip(best + rng.normal(0, 14 if it < 200 else 6 if it < 400 else 2, len(lim)), lo, hi); c = cost(t)
            if c < bc: best, bc = t, c
        ang[f] = best.tolist()
    V, J = posed(ang); G = V @ R.T + O
    print('CHECK spin nearest non-index point from the gun plane %.0f mm (gun half width 34)' % (G[~part['index'], 0].min() * 1000))
    idx = G[part['index']]
    for deg in range(0, 360, 45):
        back = (idx - P) @ RH.rot(np.array((1.0, 0, 0)), -deg * D2R).T + SPIN_HOLE
        sd = gun(back)
        print('CHECK spin angle %3d: index into guard %.1f mm, gap %.1f mm' % (deg, max(0, -sd.min()) * 1000, max(0, sd.min()) * 1000))
    print('CHECK spin index tip', np.round(R @ J['index'][3] + O, 3).tolist(), 'mcp', np.round(R @ J['index'][0] + O, 3).tolist(),
          'wrist bend %.0f' % math.degrees(math.acos(float(R[:, 0] @ (np.array(FDIR_R) / np.linalg.norm(FDIR_R))))))
    entry = {'side': 'R', 'R': R.tolist(), 'O': O.tolist(), 'angles': {f: [float(x) for x in ang[f]] for f in RH.FINGERS}}

    class Done:
        def report(self, n): pass

        def result(self): return entry
    return Done()


def cam_to_gun(p, hip=(0.21, -0.185, -0.68), rot=(-0.03, 0.22, -0.3)):
    """camera space -> gun space for the game's hip pose with arms (src/fps/arms.js)"""
    a, b, c = rot
    X = RH.rot(np.array([1.0, 0, 0]), a); Y = RH.rot(np.array([0, 1.0, 0]), math.pi + b); Z = RH.rot(np.array([0, 0, 1.0]), c)
    g = RH.rot(np.array([0, 1.0, 0]), math.pi).T @ (Y @ X @ Z).T @ (np.array(p) - np.array(hip)) - np.array((0, 0.012, 0.061))
    return (g[0], -g[2], g[1])


def main():
    g = np.load(sys.argv[1])
    gun = Grid(g['gun_sdf'], g['gun_lo'], g['gun_h'])
    cell = Grid(g['cell_sdf'], g['cell_lo'], g['cell_h'])
    path = os.path.join(HERE, 'hand_poses.json')
    cpath = os.path.join(HERE, 'hand_conform.npz')
    out = json.load(open(path)) if os.path.exists(path) else {}
    if os.path.exists(cpath): CONF.update(np.load(cpath))
    names = sys.argv[2:] or list(SPEC)
    for n in names:
        if n != 'conform':
            p = SPEC[n](gun=gun, cell=cell, out=out)
            p.report(n)
            out[n] = p.result()
            json.dump(out, open(path, 'w'), indent=1)
        # the right hand's flesh flattens on the grip as soon as the grip is known
        if n in ('support', 'conform'):
            m = RH.HandMesh('L'); CONF['L'] = conform(m, out['support'], union(gun, placed_grid(out, 'grip')), maxd=0.009)
            np.savez_compressed(cpath, **CONF)
        if n in ('grip', 'conform'):
            m = RH.HandMesh('R'); CONF['R'] = conform(m, out['grip'], gun)
            CONF['R'] = fill(m, out['grip'], gun, CONF['R'])
            m.V = m.V + CONF['R']; sd = gun(placed(out['grip'], m))
            print('CHECK R grip after flattening: max penetration mm %.1f' % (-sd.min() * 1000))
            np.savez_compressed(cpath, **CONF)


if __name__ == '__main__':
    SPEC = {('grip' if k == 'grip_hip' else k): v for k, v in SPEC.items()}
    main()
