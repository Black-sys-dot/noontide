"""The gloved hand made from a real hand mesh: the WebXR "generic hand" (hands/{left,right}.glb, MIT, Copyright (c) 2019 Amazon,
immersive-web/webxr-input-profiles; see public/assets/player/CREDITS.md). numpy only, so the pose solver and Blender share it.
Hand space: u = wrist -> fingertips, v = toward the thumb, w = back of the hand (metres)."""
import json, os, struct
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SCALE = 1.21
DISTAL = {'index': 1.0, 'middle': 1.24, 'ring': 1.26, 'pinky': 1.22, 'thumb': 1.0}   # last segment: the pads must reach back along the grip's side
LENGTH = {'index': 1.06, 'middle': 1.17, 'ring': 1.17, 'pinky': 1.19, 'thumb': 1.06}   # the Arcflare's grip is fat: longer fingers to close round it
FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb']
BONES = ['forearm', 'hand'] + [f'{f}_0{i}' for f in FINGERS for i in (1, 2, 3)]
BI = {n: i for i, n in enumerate(BONES)}
CHAIN = {f: [f'{f}-finger-phalanx-proximal', f'{f}-finger-phalanx-intermediate', f'{f}-finger-phalanx-distal', f'{f}-finger-tip']
         for f in ('index', 'middle', 'ring', 'pinky')}
CHAIN['thumb'] = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']
# wrist cross-section of the glove the cuff / strap were built on: u, centre v, half width, centre w, half thickness
WRIST = [(-0.012, 0.000, 0.031, 0.000, 0.0235), (0.010, 0.002, 0.034, -0.001, 0.0245), (0.040, 0.004, 0.043, -0.003, 0.0235)]


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _load(side):
    b = open(os.path.join(HERE, 'hands', ('right' if side == 'R' else 'left') + '.glb'), 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); raw = b[20 + n + 8:]

    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        dt = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]
        nc = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride') or dt().itemsize * nc
        return np.array([np.frombuffer(raw, dt, nc, off + k * stride) for k in range(a['count'])])
    pr = j['meshes'][0]['primitives'][0]; A = pr['attributes']
    nodes = j['nodes']; skin = j['skins'][0]['joints']
    return (acc(A['POSITION']).astype(float), acc(pr['indices']).reshape(-1, 3).astype(int), acc(A['JOINTS_0']).astype(int),
            acc(A['WEIGHTS_0']).astype(float), {nodes[i]['name']: np.array(nodes[i]['translation']) for i in skin}, [nodes[i]['name'] for i in skin])


def vnormals(V, F):
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def loop_subdivide(V, F, W):
    n = len(V)
    E = {}
    for fi, f in enumerate(F):
        for k in range(3):
            a, b, c = f[k], f[(k + 1) % 3], f[(k + 2) % 3]
            E.setdefault((min(a, b), max(a, b)), []).append(c)
    nb = [set() for _ in range(n)]; bnd = [[] for _ in range(n)]
    for (a, b), o in E.items():
        nb[a].add(b); nb[b].add(a)
        if len(o) == 1: bnd[a].append(b); bnd[b].append(a)
    nv = [None] * n; nw = [None] * n
    for i in range(n):
        if bnd[i]:
            nv[i] = V[i] * 0.75 + V[bnd[i]].sum(0) * (0.25 / len(bnd[i])); nw[i] = W[i]
        else:
            k = len(nb[i])
            if k == 0: nv[i] = V[i]; nw[i] = W[i]; continue
            beta = (0.625 - (0.375 + 0.25 * np.cos(2 * np.pi / k)) ** 2) / k
            idx = list(nb[i])
            nv[i] = V[i] * (1 - k * beta) + V[idx].sum(0) * beta
            nw[i] = W[i] * (1 - k * beta) + W[idx].sum(0) * beta
    mid = {}
    for (a, b), o in E.items():
        mid[(a, b)] = len(nv)
        if len(o) == 2:
            nv.append((V[a] + V[b]) * 0.375 + (V[o[0]] + V[o[1]]) * 0.125); nw.append((W[a] + W[b]) * 0.375 + (W[o[0]] + W[o[1]]) * 0.125)
        else:
            nv.append((V[a] + V[b]) * 0.5); nw.append((W[a] + W[b]) * 0.5)
    nf = []
    for a, b, c in F:
        ab, bc, ca = (mid[(min(p, q), max(p, q))] for p, q in ((a, b), (b, c), (c, a)))
        nf += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
    return np.array(nv), np.array(nf), np.array(nw)


class HandMesh:
    """.V (n,3) hand space, .F (m,3), .W (n, len(BONES)), .J[finger] (4,3): three joints and the tip"""

    def __init__(self, side, thick=0.0012, fat=1.02, levels=1):
        P, F, J, W, N, names = _load(side)
        wr = N['wrist']
        u = N['middle-finger-phalanx-proximal'] - wr; u /= np.linalg.norm(u)
        v = N['index-finger-phalanx-proximal'] - N['pinky-finger-phalanx-proximal']; v -= u * u.dot(v); v /= np.linalg.norm(v)
        w = np.cross(u, v)
        if np.dot(N['thumb-tip'] - wr, w) > 0: w = -w
        B = np.c_[u, v, w]
        P = (P - wr) @ B * SCALE
        self.J = {f: np.array([(N[n] - wr) @ B * SCALE for n in CHAIN[f]]) for f in FINGERS}
        for f in FINGERS:   # the tip joint sits inside the pad: take the tip 4 mm further so contact reaches the end
            d = self.J[f][3] - self.J[f][2]; self.J[f][3] = self.J[f][3] + d / np.linalg.norm(d) * 0.003
        # weld the uv seams
        key = np.round(P, 6); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        V = P[first]; F = inv.ravel()[F]
        full = np.zeros((len(P), len(BONES)))
        for k, name in enumerate(names):
            if name == 'wrist' or (name.endswith('metacarpal') and not name.startswith('thumb')): b = 'hand'
            elif name.startswith('thumb'): b = {'metacarpal': 'thumb_01', 'proximal': 'thumb_02', 'distal': 'thumb_03', 'tip': 'thumb_03'}[name.split('-')[-1]]
            else:
                f = name.split('-')[0]; b = {'proximal': f + '_01', 'intermediate': f + '_02', 'distal': f + '_03', 'tip': f + '_03'}[name.split('-')[-1]]
            for c in range(4):
                m = J[:, c] == k; full[m, BI[b]] += W[m, c]
        WW = full[first]
        F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
        # open the wrist: drop the source's end cap
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
        cen = V[F].mean(1)
        F = F[~((np.abs(fn[:, 0]) > 0.8) & (cen[:, 0] < -0.012))]
        vol = np.einsum('ij,ij->i', V[F[:, 0]] - V.mean(0), np.cross(V[F[:, 1]] - V.mean(0), V[F[:, 2]] - V.mean(0))).sum()
        if vol < 0: F = F[:, ::-1]
        for _ in range(levels): V, F, WW = loop_subdivide(V, F, WW)
        used = np.unique(F); remap = -np.ones(len(V), int); remap[used] = np.arange(len(used))
        V, F, WW = V[used], remap[F], WW[used]
        WW /= WW.sum(1, keepdims=True)
        # ---- the glove: thicker fingers, leather thickness, rounded tips
        for f in FINGERS:
            J_ = self.J[f]; own = WW[:, [BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1)
            d = J_[3] - J_[0]; d = d / np.linalg.norm(d)
            V = V + d * (own * np.maximum(0, (V - J_[0]) @ d) * (LENGTH[f] - 1))[:, None]
            self.J[f] = J_[0] + (J_ - J_[0]) * LENGTH[f]
        for f in FINGERS[:4]:
            J_ = self.J[f]; own = WW[:, BI[f'{f}_03']]
            d = J_[3] - J_[2]; d = d / np.linalg.norm(d)
            V = V + d * (own * np.maximum(0, (V - J_[2]) @ d) * (DISTAL[f] - 1))[:, None]
            J_[3] = J_[2] + (J_[3] - J_[2]) * DISTAL[f]
        # the little and ring knuckles sit higher than the source hand's, so all three lower fingers fit on the short grip
        u_, v_ = V[:, 0], V[:, 1]
        for f, dv in (('pinky', 0.007), ('ring', 0.002)):
            V[:, 1] += dv * WW[:, [BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1)
            self.J[f] = self.J[f] + (0, dv, 0)
        V[:, 1] += 0.007 * WW[:, BI['hand']] * ss(0.04, 0.09, u_) * ss(0.012, 0.032, -v_)
        # a flatter ball of the thumb, so the web can seat on the backstrap and the knuckles sit close to the grip
        u_, v_ = V[:, 0], V[:, 1]
        k = ss(0.022, 0.045, u_) * (1 - ss(0.075, 0.098, u_)) * ss(0.0, 0.022, v_) * (WW[:, BI['hand']] + WW[:, BI['thumb_01']])
        V[:, 2] = np.where(V[:, 2] < -0.016, V[:, 2] + (-0.016 - V[:, 2]) * 0.45 * np.clip(k, 0, 1), V[:, 2])
        N0 = vnormals(V, F)
        adj = [set() for _ in V]
        for a, b, c in F:
            adj[a] |= {b, c}; adj[b] |= {a, c}; adj[c] |= {a, b}
        for f in FINGERS:
            J_ = self.J[f]; own = WW[:, [BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1)
            best = np.full(len(V), 1e9); axis = np.zeros_like(V)
            for i in range(3):
                a, b = J_[i], J_[i + 1]; ab = b - a
                t = np.clip((V - a) @ ab / ab.dot(ab), 0, 1); q = a + t[:, None] * ab
                d = np.linalg.norm(V - q, axis=1); m = d < best; best[m] = d[m]; axis[m] = q[m]
            k = own * (ss(0.0, 0.35, own)) * (fat - 1)
            if f == 'thumb': k = k * (0.35 + 0.65 * ss(0.0, 0.03, np.linalg.norm(V - J_[0], axis=1) - 0.02))
            V = V + (V - axis) * k[:, None]
        V = V + vnormals(V, F) * thick
        # rounded fingertips that run straight on from the shaft: the last third keeps the shaft's own oval section (no
        # swollen ball at the end) and closes as a dome
        for f in FINGERS:
            a, b = self.J[f][2], self.J[f][3]; d = (b - a) / np.linalg.norm(b - a); L = np.linalg.norm(b - a)
            own = WW[:, BI[f'{f}_03']]
            s_ = (V - a) @ d; rad = V - a - s_[:, None] * d; r = np.linalg.norm(rad, axis=1)
            e1 = np.cross(d, [0, 0, 1.0]); e1 /= np.linalg.norm(e1); e2 = np.cross(d, e1)
            th = np.arctan2(rad @ e2, rad @ e1)
            ring = (own > 0.5) & (np.abs(s_ - 0.28 * L) < 0.2 * L)
            o = np.argsort(th[ring])
            tt, rr = th[ring][o], r[ring][o]
            grid = np.linspace(-np.pi, np.pi, 13)[:-1]
            prof = np.array([np.average(rr, weights=np.exp((np.cos(tt - g) - 1) / 0.12)) for g in grid])
            P_ = np.interp(th, np.r_[grid, np.pi], np.r_[prof, prof[0]])
            m = (own > 0.5) & (s_ > 0.3 * L)
            end = s_[m].max(); h = np.median(prof) * 0.95; c = end - h
            phi = np.arctan2(np.maximum(r / np.maximum(P_, 1e-9), 1e-9), np.maximum(s_ - c, 0) / h)
            taper = 1.0 - 0.07 * ss(0.3 * L, c, s_)
            dome = s_ > c
            rn = np.where(dome, P_ * taper * np.sin(phi), np.minimum(r, P_ * taper))
            sn = np.where(dome, c + h * np.cos(phi), s_)
            tgt = a + d * sn[:, None] + rad / np.maximum(r, 1e-9)[:, None] * rn[:, None]
            k = (m * ss(0.5, 0.75, own))[:, None]
            V = V * (1 - k) + tgt * k
        # wrist: take the section of the strap and cuff, weights split to the forearm
        uu = V[:, 0]
        k = (1 - ss(0.010, 0.038, uu)) * WW[:, BI['hand']]
        tab = np.array(WRIST)
        vc, a_, wc, b_ = (np.interp(uu, tab[:, 0] * 0.955, tab[:, i] * 0.955) for i in (1, 2, 3, 4))
        dv, dw = V[:, 1] - vc, V[:, 2] - wc
        q = (np.abs(dv / a_) ** 2.6 + np.abs(dw / b_) ** 2.6) ** (-1 / 2.6)
        V[:, 1] = vc + dv * (1 - k + k * q); V[:, 2] = wc + dw * (1 - k + k * q)
        fa = WW[:, BI['hand']] * (1 - ss(-0.020, 0.018, uu))
        WW[:, BI['forearm']] += fa; WW[:, BI['hand']] -= fa
        # a small knuckle pad on the back of the hand
        N1 = vnormals(V, F)
        self.pad = np.zeros(len(V))
        for f in FINGERS[:4]:
            c = self.J[f][0]
            d = np.sqrt(((V[:, 0] - (c[0] - 0.004)) / 0.0085) ** 2 + ((V[:, 1] - c[1]) / 0.0068) ** 2)
            self.pad = np.maximum(self.pad, (1 - ss(0.75, 1.1, d)) * (N1[:, 2] > 0.3))
        V = V + N1 * (self.pad * 0.0012)[:, None]
        self.V, self.F, self.W = V, F, WW
        self.N = vnormals(V, F)
        self.side = side


def pad_dir(f, J):
    """rest direction the pad of finger f faces (hand space)"""
    d = J[1] - J[0]; d = d / np.linalg.norm(d)
    p = -np.array([0, 0.85, 0.55]) if f == 'thumb' else np.array([0, 0, -1.0])
    p = p - d * d.dot(p)
    return p / np.linalg.norm(p)


def rot(axis, a):
    x, y, z = axis / np.linalg.norm(axis)
    c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def axes(f, J):
    d = J[1] - J[0]; d = d / np.linalg.norm(d)
    p = pad_dir(f, J)
    return np.cross(d, p), p, d      # curl (+ closes toward the pad), spread, roll


def finger_deltas(f, J, a):
    """joint rotations (3x3, rest hand space) from angles. fingers: a = (spread, c1, c2, c3); thumb: (spread, c1, c2, c3, roll, spread2)"""
    curl, sp, roll = axes(f, J)
    if f == 'thumb':
        return [rot(sp, a[0]) @ rot(curl, a[1]) @ rot(roll, a[4]), rot(sp, a[5]) @ rot(curl, a[2]), rot(curl, a[3])]
    return [rot(sp, a[0]) @ rot(curl, a[1]), rot(curl, a[2]), rot(curl, a[3])]


def bone_matrices(mesh, ang):
    """{finger: angles} -> (len(BONES), 3, 4) rest -> posed, hand space; also the posed joints"""
    X = np.zeros((len(BONES), 3, 4)); X[:, :3, :3] = np.eye(3)
    joints = {}
    for f in FINGERS:
        J = mesh.J[f]; D = finger_deltas(f, J, ang[f])
        R = np.eye(3); t = np.zeros(3); pts = []
        for i in range(3):
            pts.append(R @ J[i] + t)
            t = R @ (J[i] - D[i] @ J[i]) + t; R = R @ D[i]
            X[BI[f'{f}_0{i + 1}'], :3, :3] = R; X[BI[f'{f}_0{i + 1}'], :3, 3] = t
        pts.append(R @ J[3] + t)
        joints[f] = np.array(pts)
    return X, joints


def skin(V, W, X):
    B = np.einsum('nb,bij->nij', W, X)
    return np.einsum('nij,nj->ni', B[:, :, :3], V) + B[:, :, 3]
