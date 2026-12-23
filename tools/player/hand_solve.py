"""Pose solver for the gloved hands against the Arcflare. Bends the skeleton's joints within human limits until the pads sit on the
gun (or cell / bottle) without digging in. numpy only:  python3 hand_solve.py <gun.npz from hand_sdf.py> [pose ...]
Writes hand_poses.json (gun space as in Blender: barrel +Y, up +Z, right +X), which build_arms.py turns into clips."""
import json, math, os, sys
import numpy as np
import realhand as RH

HERE = os.path.dirname(os.path.abspath(__file__))
D2R = math.pi / 180


class Grid:
    def __init__(self, sdf, lo, h): self.g, self.lo, self.h = sdf, lo, float(h)

    def __call__(self, P):
        q = (P - self.lo) / self.h
        n = np.array(self.g.shape)
        out = np.abs(q - np.clip(q, 0, n - 1.001)).max(1) * self.h
        q = np.clip(q, 0, n - 1.001); i = q.astype(int); f = q - i
        g = self.g; r = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                    r = r + w * g[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
        return r + out


def union(*f): return lambda P: np.minimum.reduce([x(P) for x in f])


def capsule_cyl(c, axis, r, half):
    axis = axis / np.linalg.norm(axis)

    def f(P):
        d = P - c; t = d @ axis
        rad = np.linalg.norm(d - t[:, None] * axis, axis=1) - r
        ax = np.abs(t) - half
        return np.minimum(np.maximum(rad, ax), 0) + np.hypot(np.maximum(rad, 0), np.maximum(ax, 0))
    return f


def rodrigues(r):
    a = np.linalg.norm(r)
    return np.eye(3) if a < 1e-9 else RH.rot(r / a, a)


def kabsch(A, B):
    ca, cb = A.mean(0), B.mean(0)
    U, _, Vt = np.linalg.svd((A - ca).T @ (B - cb))
    d = np.sign(np.linalg.det(U @ Vt))
    R = (U @ np.diag([1, 1, d]) @ Vt).T
    return R, cb - R @ ca


# limits in degrees: (spread, c1, c2, c3[, roll, spread2])
LIM_F = [(-16, 16), (-20, 88), (0, 108), (0, 75)]
LIM_T = [(-50, 50), (-42, 60), (-8, 62), (-25, 80), (-55, 55), (-12, 12)]
SEG_R = {'index': 0.0108, 'middle': 0.011, 'ring': 0.0105, 'pinky': 0.0095, 'thumb': 0.0125}


class Problem:
    def __init__(self, side, obstacle, way, contact, start=None, region=(), fdir=None, keep=1.0, fixed=None, prefer=None,
                 lim=None, tol=(0.0007, 0.0030), clear=None, frame=None, move=1.0, ceil=None):
        """ceil: the thumb stays below this height (under the gun's cat panel)"""
        self.ceil = ceil
        """way: {finger: [MCP, PIP, DIP, TIP]} (None entries ignored) with weights keep; contact: {finger: (w1,w2,w3)};
        region: [(name, target point or None, weight, contact weight)] ; fixed: {finger: angles} not solved;
        clear: (fn(P)->distance, margin) all hand verts must keep away; frame: (F, T, O) fixes the hand's placement start"""
        m = self.mesh = RH.HandMesh(side)
        self.side, self.s = side, (1 if side == 'R' else -1)
        self.mir = np.array([1, 1, self.s])
        self.obs, self.way, self.contact, self.fdir, self.keep = obstacle, way, contact, fdir, keep
        self.fixed = {f: np.array(v, float) * D2R for f, v in (fixed or {}).items()}
        self.prefer = {f: np.array(v, float) for f, v in (prefer or {}).items()}
        self.lim = lim or {}; self.clear = clear; self.move = move
        self.free = [f for f in RH.FINGERS if f not in self.fixed]
        W = m.W
        hand = W[:, RH.BI['hand']] + W[:, RH.BI['forearm']] + W[:, RH.BI['thumb_01']]
        self.soft = hand > 0.5
        self.tol = np.where(self.soft, tol[1], tol[0])
        self.pads = {}
        for f in RH.FINGERS:
            pd = RH.pad_dir(f, m.J[f])
            for i in range(3):
                sel = (W[:, RH.BI[f'{f}_0{i + 1}']] > 0.55) & (m.N @ pd > 0.45)
                if i == 2: sel = (W[:, RH.BI[f'{f}_03']] > 0.7) & (m.N @ pd > 0.3)
                self.pads[f, i] = np.where(sel)[0]
        grow = RH.SCALE / 1.12   # the region bounds were measured at 1.12
        u, v = m.V[:, 0] / grow, m.V[:, 1] / grow
        palm = (W[:, RH.BI['hand']] > 0.55) & (m.N[:, 2] < -0.45) & (u > 0.025) & (u < 0.10)
        web_c = np.array([0.068, 0.036, -0.020])
        self.regions = {'palm': np.where(palm)[0], 'heel': np.where(palm & (u < 0.062))[0],
                        'thenar': np.where((W[:, RH.BI['hand']] + W[:, RH.BI['thumb_01']] > 0.6) & (m.N[:, 2] < -0.3) & (u > 0.03) & (u < 0.075) & (v > 0.008))[0],
                        'web': np.where(np.linalg.norm(m.V - web_c * grow, axis=1) < 0.014 * grow)[0],
                        'mcp': np.where(palm & (u > 0.072))[0]}
        self.region = region
        # start
        if frame is not None:
            F, T, O = (np.array(x, float) for x in frame)
            F = F / np.linalg.norm(F); T = T - F * F.dot(T); T /= np.linalg.norm(T)
            self.R0 = np.c_[F, T, np.cross(F, T)]; self.O0 = O
        else:
            A, B = [], []
            for f in RH.FINGERS:
                if way.get(f) and way[f][0] is not None: A.append(m.J[f][0] * self.mir); B.append(way[f][0][:3])
            self.R0, self.O0 = kabsch(np.array(A), np.array(B))
        self.pivot = np.array([0.085, 0, 0]) * self.mir
        self.ang0 = {f: np.zeros(6 if f == 'thumb' else 4) for f in RH.FINGERS}
        for f, v in (start or {}).items(): self.ang0[f][:len(v)] = v

    def unpack(self, x):
        R = rodrigues(x[:3]) @ self.R0
        c = self.R0 @ self.pivot + self.O0
        O = c + x[3:6] * 0.01 - R @ self.pivot
        ang, k = {}, 6
        for f in RH.FINGERS:
            if f in self.fixed: ang[f] = self.fixed[f]; continue
            n = 6 if f == 'thumb' else 4
            ang[f] = x[k:k + n]; k += n
        return R, O, ang

    def x0(self):
        return np.concatenate([np.zeros(6)] + [self.ang0[f] * D2R for f in self.free])

    def world(self, x):
        R, O, ang = self.unpack(x)
        X, J = RH.bone_matrices(self.mesh, ang)
        P = (RH.skin(self.mesh.V, self.mesh.W, X) * self.mir) @ R.T + O
        J = {f: (J[f] * self.mir) @ R.T + O for f in J}
        return R, O, ang, P, J

    def residual(self, x):
        R, O, ang, P, J = self.world(x)
        sd = self.obs(P)
        r = [np.maximum(0, -(sd + self.tol)) * 1000 * np.where(self.soft, 0.6, 1.7)]
        for f, w in self.contact.items():
            for i in range(3):
                if not w[i]: continue
                d = sd[self.pads[f, i]]
                k = min(10, len(d))
                r.append(np.array([np.partition(d, k - 1)[:k].mean() * 1000 * w[i] * 1.6]))
        for f, pts in self.way.items():
            for i, p in enumerate(pts or []):
                if p is None: continue
                wk = self.keep * (1.0 if len(p) == 3 else p[3])
                r.append((J[f][i] - np.array(p[:3])) * 1000 * 0.12 * wk)
        for name, tgt, wp, wc in self.region:
            idx = self.regions[name]
            if tgt is not None: r.append((P[idx].mean(0) - np.array(tgt)) * 1000 * wp)
            if wc:
                d = sd[idx]; k = min(len(d), max(8, len(d) // 4))
                r.append(np.clip(np.partition(d, k - 1)[:k], 0, None) * 1000 * wc / math.sqrt(k) * 3)
        for f in self.free:
            a = ang[f] / D2R; lim = self.lim.get(f, LIM_T if f == 'thumb' else LIM_F)
            lo = np.array([l[0] for l in lim]); hi = np.array([l[1] for l in lim])
            r.append((np.maximum(0, lo - a) + np.maximum(0, a - hi)) * (2.2 if f == 'thumb' else 0.6))
            pref = self.prefer.get(f)
            if pref is None: pref = np.array([0, 15, 20, 0, 0, 0.]) if f == 'thumb' else np.array([0, 35, 55, 30.])
            wpref = np.array([0.06, 0.008, 0.012, 0.012, 0.04, 0.06]) if f == 'thumb' else np.array([0.12, 0.005, 0.005, 0.005])
            r.append((a - pref[:len(a)]) * wpref[:len(a)])
            if f != 'thumb': r.append(np.array([(a[3] - 0.65 * a[2]) * 0.05]))
        # fingers must not pass through each other
        S = {}
        for f in RH.FINGERS:
            pts, rad = [], []
            for i in range(3):
                if f == 'thumb' and i == 0: continue
                for t in (0.2, 0.55, 0.9):
                    pts.append(J[f][i] + (J[f][i + 1] - J[f][i]) * t); rad.append(SEG_R[f] * (1.0 - 0.07 * i))
            S[f] = (np.array(pts), np.array(rad))
        col = []
        for a, b in (('index', 'middle'), ('middle', 'ring'), ('ring', 'pinky'), ('thumb', 'index'), ('thumb', 'middle'), ('thumb', 'ring'), ('index', 'ring'), ('middle', 'pinky')):
            d = np.linalg.norm(S[a][0][:, None] - S[b][0][None], axis=2)
            col.append(np.maximum(0, S[a][1][:, None] + S[b][1][None] - 0.0015 - d).ravel() * 1000 * 0.45)
        r += col
        if self.fdir is not None:
            d = np.array(self.fdir, float); d /= np.linalg.norm(d)
            a = math.acos(max(-1, min(1, float(R[:, 0] @ d)))) / D2R
            r.append(np.array([max(0, a - self.fdir_max) * self.fdir_w, a * 0.01]))
        if self.ceil is not None:
            th = self.mesh.W[:, [RH.BI['thumb_02'], RH.BI['thumb_03']]].sum(1) > 0.5
            r.append(np.maximum(0, P[th, 2] - self.ceil) * 1000 * 0.5)
        if self.clear is not None:
            fn, margin = self.clear[:2]
            d = np.maximum(0, margin - fn(P)) * 1000 * 0.5
            if len(self.clear) > 2: d = d * (self.mesh.W[:, [RH.BI[f'{self.clear[2]}_0{i}'] for i in (1, 2, 3)]].sum(1) < 0.3)
            r.append(d)
        r.append(x[:3] * 2.0 * self.move); r.append(x[3:6] * 1.0 * self.move)
        return np.concatenate(r)

    fdir_max = 28
    fdir_w = 0.6

    def solve(self, iters=90, x=None, verbose=False):
        x = self.x0() if x is None else x
        r = self.residual(x); cost = r @ r; lam = 1e-2
        h = np.full(len(x), 0.6 * D2R); h[3:6] = 0.05
        for it in range(iters):
            J = np.empty((len(r), len(x)))
            for k in range(len(x)):
                x2 = x.copy(); x2[k] += h[k]
                J[:, k] = (self.residual(x2) - r) / h[k]
            g = J.T @ r; A = J.T @ J
            improved = False
            for _ in range(8):
                dx = -np.linalg.solve(A + lam * np.diag(np.diag(A) + 1.0), g)
                dx = np.clip(dx, -0.2, 0.2)
                r2 = self.residual(x + dx); c2 = r2 @ r2
                if c2 < cost: x, r, lam, improved = x + dx, r2, lam * 0.4, True; rel = (cost - c2) / cost; cost = c2; break
                lam *= 6
            if not improved or rel < 2e-4: break
        self.x, self.cost = x, cost
        return x

    def seed_fingers(self, x, rng, n=1500, fingers=None):
        """global search per finger (placement fixed): random angles within limits, scored on waypoints, pads and penetration"""
        x = x.copy()
        R, O, ang = self.unpack(x)
        W = self.mesh.W
        k = 6
        for f in self.free:
            m = 6 if f == 'thumb' else 4
            slot = slice(k, k + m); k += m
            if fingers and f not in fingers: continue
            sel = W[:, [RH.BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1) > 0.5
            V, Wt, tol = self.mesh.V[sel], W[sel], self.tol[sel]
            idx = np.cumsum(sel) - 1
            pads = [idx[self.pads[f, i][sel[self.pads[f, i]]]] for i in range(3)]
            lim = self.lim.get(f, LIM_T if f == 'thumb' else LIM_F)
            lo = np.array([l[0] for l in lim]) * D2R; hi = np.array([l[1] for l in lim]) * D2R

            def cost(a):
                X, J = RH.bone_matrices(self.mesh, {**{g: np.zeros(6) for g in RH.FINGERS}, f: a})
                P = (RH.skin(V, Wt, X) * self.mir) @ R.T + O
                sd = self.obs(P)
                c = (np.maximum(0, -(sd + tol)) * 1000 * np.where(tol >= tol.max() - 1e-9, 0.6, 1.7))
                c = c @ c
                Jw = (J[f] * self.mir) @ R.T + O
                if self.ceil is not None and f == 'thumb':
                    e = np.maximum(0, P[Wt[:, [RH.BI['thumb_02'], RH.BI['thumb_03']]].sum(1) > 0.5, 2] - self.ceil) * 500; c += e @ e
                for i, q in enumerate(self.way.get(f) or []):
                    if q is None: continue
                    wk = self.keep * (1.0 if len(q) == 3 else q[3])
                    e = (Jw[i] - np.array(q[:3])) * 1000 * 0.12 * wk; c += e @ e
                for i, w in enumerate(self.contact.get(f, (0, 0, 0))):
                    if w and len(pads[i]):
                        d = sd[pads[i]]; t = min(10, len(d)); c += (np.partition(d, t - 1)[:t].mean() * 1600 * w) ** 2
                return c
            best = (cost(x[slot]), x[slot].copy())
            for _ in range(n):
                a = rng.uniform(lo, hi); c = cost(a)
                if c < best[0]: best = (c, a)
            for step in (10, 4, 2):
                for _ in range(150):
                    a = np.clip(best[1] + rng.normal(0, step * D2R, m), lo, hi); c = cost(a)
                    if c < best[0]: best = (c, a)
            x[slot] = best[1]
        return x

    def staged(self, rounds=3, seed=1, iters=60):
        rng = np.random.default_rng(seed); best = None
        x = self.x0()
        for r in range(rounds):
            x = self.seed_fingers(x, rng)
            x = self.solve(iters=iters, x=x)
            if best is None or self.cost < best[0]: best = (self.cost, x)
            print('  round', r, round(float(self.cost)))
        self.cost, self.x = best
        return self.x

    def best(self, tries=4, seed=1, jitter=1.0):
        rng = np.random.default_rng(seed); res = None
        x0 = self.x0()
        for t in range(tries):
            x = x0.copy()
            if t:
                x[:3] += rng.normal(0, 0.12, 3) * jitter; x[3:6] += rng.normal(0, 0.5, 3) * jitter
                x[6:] += rng.normal(0, 12 * D2R, len(x) - 6) * jitter
            self.solve(x=x)
            if res is None or self.cost < res[0]: res = (self.cost, self.x)
        self.cost, self.x = res
        return self.x

    def report(self, name):
        R, O, ang, P, J = self.world(self.x)
        sd = self.obs(P)
        W = self.mesh.W
        hand = self.soft
        rep = {'pen_fingers_mm': round(float(max(0, -sd[~hand].min()) * 1000), 1), 'pen_palm_mm': round(float(max(0, -sd[hand].min()) * 1000), 1),
               'pad_gap_mm': {f: [round(float(sd[self.pads[f, i]].min() * 1000), 1) for i in range(3)] for f in RH.FINGERS}}
        if self.fdir is not None:
            d = np.array(self.fdir) / np.linalg.norm(self.fdir)
            rep['wrist_bend'] = round(math.degrees(math.acos(float(R[:, 0] @ d))))
        print(name, 'cost %.0f' % self.cost, json.dumps(rep))
        print('   ang', {f: [int(round(a / D2R)) for a in ang[f]] for f in RH.FINGERS})
        print('   O', O.round(4).tolist(), 'F', R[:, 0].round(2).tolist(), 'T', R[:, 1].round(2).tolist())
        print('   tips', {f: J[f][3].round(3).tolist() for f in RH.FINGERS})
        print('   mcp', {f: J[f][0].round(3).tolist() for f in RH.FINGERS})
        return rep

    def result(self):
        R, O, ang, P, J = self.world(self.x)
        return {'side': self.side, 'R': R.tolist(), 'O': O.tolist(), 'angles': {f: (np.array(ang[f]) / D2R).tolist() for f in RH.FINGERS}}


def placed(entry, mesh=None):
    """posed verts of a solved pose, gun space"""
    mesh = mesh or RH.HandMesh(entry['side'])
    X, _ = RH.bone_matrices(mesh, {f: np.array(a) * D2R for f, a in entry['angles'].items()})
    mir = np.array([1, 1, 1 if entry['side'] == 'R' else -1])
    return (RH.skin(mesh.V, mesh.W, X) * mir) @ np.array(entry['R']).T + np.array(entry['O'])


def conform(mesh, entry, obstacle, depth=0.0004, maxd=0.026, rounds=5):
    """soft tissue: where the posed glove sinks into the obstacle, flatten it onto the surface. Returns offsets of the REST vertices."""
    X, _ = RH.bone_matrices(mesh, {f: np.array(a) * D2R for f, a in entry['angles'].items()})
    mir = np.array([1, 1, 1 if entry['side'] == 'R' else -1]); R = np.array(entry['R']); O = np.array(entry['O'])
    B = np.einsum('nb,bij->nij', mesh.W, X)
    A = np.einsum('ij,njk->nik', R @ np.diag(mir), B[:, :, :3]); b = (B[:, :, 3] * mir) @ R.T + O
    P = np.einsum('nij,nj->ni', A, mesh.V) + b
    P0 = P.copy()
    adj = [set() for _ in P]
    for i, j, k in mesh.F:
        adj[i] |= {j, k}; adj[j] |= {i, k}; adj[k] |= {i, j}
    nb = [np.array(sorted(a)) for a in adj]

    def project(P):
        for _ in range(3):
            sd = obstacle(P); m = np.where((sd < -depth) & (sd > -maxd))[0]
            if not len(m): break
            e = 0.001
            g = np.stack([(obstacle(P[m] + np.eye(3)[k] * e) - obstacle(P[m] - np.eye(3)[k] * e)) for k in range(3)], 1)
            g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
            P[m] += g * (-depth - sd[m])[:, None]
        return P
    P = project(P)
    for _ in range(rounds):   # spread the dent so it stays smooth, then push out again
        D = P - P0
        moved = np.linalg.norm(D, axis=1) > 0.0004
        ring = set(np.where(moved)[0].tolist())
        for i in list(ring): ring |= set(nb[i].tolist())
        D2 = D.copy()
        for i in ring: D2[i] = 0.5 * D[i] + 0.5 * D[nb[i]].mean(0)
        P = project(P0 + D2)
    return np.einsum('nij,nj->ni', np.linalg.inv(A), P - b) - mesh.V


def mesh_grid(P, F, lo, hi, h=0.0018, reach=0.009):
    """signed distance grid of a posed mesh (nearest vertex and its normal; good to about a millimetre)"""
    N = RH.vnormals(P, F)
    cen = P[F].mean(1); P2 = np.concatenate([P, cen]); N2 = np.concatenate([N, RH.vnormals(P, F)[F].mean(1)])
    n = np.ceil((np.array(hi) - lo) / h).astype(int) + 1
    D = np.full(n, reach); S = np.ones(n)
    k = int(np.ceil(reach / h))
    off = np.stack(np.meshgrid(*[np.arange(-k, k + 1)] * 3, indexing='ij'), -1).reshape(-1, 3)
    for p, nn in zip(P2, N2):
        c = np.round((p - lo) / h).astype(int)
        q = c + off; ok = ((q >= 0) & (q < n)).all(1); q = q[ok]
        d = lo + q * h - p; dist = np.sqrt((d * d).sum(1))
        idx = tuple(q.T); m = dist < D[idx]
        D[tuple(q[m].T)] = dist[m]; S[tuple(q[m].T)] = np.where(d[m] @ nn >= -0.0004, 1.0, -1.0)
    return Grid((D * S).astype(np.float32), np.array(lo), h)
