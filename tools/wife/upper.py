"""Upper body of stage 2a: the real hand mesh (tools/player: WebXR generic hand, MIT, (c) 2019 Amazon) slimmed and lengthened,
a slim sinewed neck with a chest under it, and the shawl as two cloth-simulated strips. B = the build module."""
import math, os, sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector as V, Matrix

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hand'))
import realhand as RH

SCALE = np.array((1.29, 1.08, 1.08))
STAFF_R = 0.0264
MESH, T_, W_ = {}, {}, {}


def chain_pts(mesh, f, a):
    J = mesh.J[f]; D = RH.finger_deltas(f, J, a)
    R = np.eye(3); t = np.zeros(3); pts = []; cum = []
    for i in range(3):
        pts.append(R @ J[i] + t)
        t = R @ (J[i] - D[i] @ J[i]) + t; R = R @ D[i]; cum.append(R)
    pts.append(R @ J[3] + t)
    return np.array(pts), cum


def solve_grip(mesh):
    ug = np.mean([mesh.J[f][0][0] for f in RH.FINGERS[:4]]) - 0.012
    wg = -(0.019 + STAFF_R)
    dist = lambda p: np.hypot(p[..., 0] - ug, p[..., 2] - wg)
    ang, pose = {}, {}
    s = np.linspace(0.3, 1.0, 8)[:, None]
    for f in RH.FINGERS[:4]:
        a = [0.0, 0.0, 0.0, 0.0]
        for j, fr in ((1, 0.0078), (2, 0.0068), (3, 0.0058)):
            last = 0.0
            for x in np.arange(0.0, 1.66, 0.025):
                a[j] = x
                p, _ = chain_pts(mesh, f, a)
                if dist(p[j - 1] + (p[j] - p[j - 1]) * s).min() < STAFF_R + fr:
                    break
                last = x
            a[j] = last
        ang[f] = a; pose[f] = chain_pts(mesh, f, a)[0]
    m = (pose['index'][1] + pose['index'][2]) / 2
    out = np.array((m[0] - ug, 0, m[2] - wg)); out /= np.linalg.norm(out)
    tgt = m + out * 0.019
    best = (1e9, None)
    for sp in np.linspace(-0.7, 0.7, 8):
        for s2 in np.linspace(-0.6, 0.6, 5):
            for c1 in np.linspace(-0.2, 1.2, 8):
                for c2 in np.linspace(0.0, 1.2, 6):
                    for c3 in np.linspace(0.0, 1.1, 5):
                        a = (sp, c1, c2, c3, 0.0, s2)
                        p, _ = chain_pts(mesh, 'thumb', a)
                        cost = np.linalg.norm(p[3] - tgt)
                        for k in (1, 2):
                            cost += 2.5 * max(0, STAFF_R + 0.009 - dist((p[k] + p[k + 1]) / 2)) + 2.5 * max(0, STAFF_R + 0.008 - dist(p[k + 1]))
                        if cost < best[0]:
                            best = (cost, a)
    ang['thumb'] = best[1]
    print('CHECK thumb to index gap %.0f mm' % (best[0] * 1000))
    return ang, (ug, 0.0, wg)


def hand_setup(side, w, d, t, n):
    """-> finger joints (armature space), grip curls, loose curls, grip point"""
    T = np.column_stack([np.array(d), -np.array(t), -np.array(n)])     # hand space u,v(thumb),w(back) -> armature
    mesh = RH.HandMesh(side, thick=0.0, fat=1.07, levels=1)
    mesh.V = mesh.V * SCALE
    mesh.J = {f: mesh.J[f] * SCALE for f in RH.FINGERS}
    grip, gp = solve_grip(mesh)
    # tendons on the back of the hand and knuckles
    V_, N = mesh.V, RH.vnormals(mesh.V, mesh.F)
    back = np.clip(N[:, 2] * 2, 0, 1)
    bump = np.zeros(len(V_))
    for f in RH.FINGERS[:4]:
        k = mesh.J[f][0]; a = np.array((0.015, k[1] * 0.25))
        ab = k[:2] - a; s = np.clip((V_[:, :2] - a) @ ab / ab.dot(ab), 0, 1)
        dd = np.linalg.norm(V_[:, :2] - a - s[:, None] * ab, axis=1)
        bump = np.maximum(bump, 0.0024 * np.exp(-(dd / 0.0042) ** 2) * back * (s < 0.97))
        for j, h in ((0, 0.0038), (1, 0.0020), (2, 0.0014)):
            bump = np.maximum(bump, h * np.exp(-(np.linalg.norm(V_ - mesh.J[f][j], axis=1) / 0.015) ** 4) * back)
    mesh.V = V_ + N * bump[:, None]
    MESH[side], T_[side], W_[side] = mesh, T, np.array(w)

    def curls(ang):
        out = {}
        for f in RH.FINGERS:
            _, cum = chain_pts(mesh, f, ang[f])
            out[f] = [Matrix((T @ R @ T.T).tolist()) for R in cum]
        return out
    loose = {f: [0.0, 0.10 + 0.07 * i, 0.24 + 0.09 * i, 0.20 + 0.05 * i] for i, f in enumerate(RH.FINGERS[:4])}
    loose['thumb'] = (0.0, 0.10, 0.25, 0.22, 0.0, 0.0)
    fingers = {f: [V((W_[side] + T @ p).tolist()) for p in mesh.J[f]] for f in RH.FINGERS}
    return fingers, curls(grip), curls(loose), V((W_[side] + T @ np.array(gp)).tolist())


def add_hand(B, side):
    mesh, T, w = MESH[side], T_[side], W_[side]
    verts = [tuple(w + T @ p) for p in mesh.V]
    faces = [tuple(int(i) for i in (f[::-1] if np.linalg.det(T) < 0 else f)) for f in mesh.F]
    me = bpy.data.meshes.new('h'); me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new('h', me); bpy.context.collection.objects.link(ob)
    names = [f'forearm.{side}', f'hand.{side}'] + [f'{f}{i}.{side}' for f in RH.FINGERS for i in (1, 2, 3)]
    groups = [ob.vertex_groups.new(name=n) for n in names]
    for i, row in enumerate(mesh.W):
        for k in np.nonzero(row > 0.003)[0]:
            groups[k].add([i], float(row[k]), 'REPLACE')
    ob.modifiers.new('d', 'DECIMATE').ratio = 0.36
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg); m2 = ev.to_mesh()
    pts = [v.co.copy() for v in m2.vertices]
    wts = [{names[g.group]: g.weight for g in v.groups if g.weight > 0} or {f'hand.{side}': 1.0} for v in m2.vertices]
    Ti = T.T

    def uv(i):
        u, v, ww = Ti @ (np.array(pts[i]) - w)
        return B.reg('hand', 0.5 + v * 5.0 + ww * 1.8, 0.10 + u * 4.0)
    fc = [tuple(p.vertices) for p in m2.polygons]
    B.PARTS['solid'].add(pts, fc, [[uv(i) for i in f] for f in fc], wts)
    ev.to_mesh_clear(); bpy.data.objects.remove(ob)


# ------------------------------------------------------------------ bust: head, neck, trapezius, collarbones as ONE surface
def bust_cy(z):
    return float(np.interp(z, (2.62, 2.74, 2.90, 2.95), (-0.012, -0.042, -0.055, -0.062)))


def bust_uv(a, z):
    """a: angle, 0 = front"""
    u = 0.5 + 0.5 * math.copysign((abs(a) / math.pi) ** 0.72, a)
    return u, float(np.interp(z, BUST_Z, BUST_V))


BUST_Z, BUST_V = (2.34, 2.66, 2.90, 3.21), (0.0, 0.24, 0.45, 1.0)


def _loft(bm, rows):
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    n = len(rows[0])
    for i in range(len(rows) - 1):
        for j in range(n):
            bm.faces.new((vs[i][j], vs[i][(j + 1) % n], vs[i + 1][(j + 1) % n], vs[i + 1][j]))
    bm.faces.new(vs[0][::-1]); bm.faces.new(vs[-1])


def _capsules(bm, pts):
    """chain of (point, radius): overlapping balls, merged by the remesh"""
    for (p, r), (q, s) in zip(pts, pts[1:]):
        n = max(2, int((V(q) - V(p)).length / (min(r, s) * 0.18)))
        for i in range(n + 1):
            t = i / n
            m = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r + (s - r) * t)
            bmesh.ops.translate(bm, verts=m['verts'], vec=V(p).lerp(V(q), t))


def bust_displace(P, N):
    """face pressed through the cloth, neck sinews, collarbones. P, N: (n, 3) arrays"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    g = lambda v, s: np.exp(-(v / s) ** 2)
    sm = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
    cy = np.interp(z, (2.62, 2.74, 2.90, 2.95), (-0.012, -0.042, -0.055, -0.062))
    front = sm((cy - y) / 0.025)
    ax = np.abs(x)
    z0 = z - 0.055
    d = np.zeros(len(x))
    # ---- face (z0: chin 2.868, crown 3.146)
    face = front * sm((z - 2.915) / 0.012)
    nose = g(x, 0.0085 + 0.003 * sm((2.985 - z0) / 0.04)) * 0.0155 * sm((3.030 - z0) / 0.06) * sm((z0 - 2.944) / 0.016)
    socket = -0.0100 * g(ax - 0.030, 0.019) * g(z0 - 3.010, 0.016)
    brow = 0.0024 * g(ax - 0.029, 0.032) * g(z0 - 3.036, 0.013)
    lid = 0.0030 * g(ax - 0.030, 0.010) * g(z0 - 3.011, 0.006)
    lips = g(x, 0.0145) * (0.0054 * g(z0 - 2.9265, 0.0045) + 0.0042 * g(z0 - 2.9145, 0.0040) - 0.0035 * g(z0 - 2.9208, 0.0017))
    cheek = 0.0050 * g(ax - 0.043, 0.022) * g(z0 - 2.980, 0.022) - 0.0030 * g(ax - 0.039, 0.019) * g(z0 - 2.942, 0.024)
    chin = 0.0048 * g(x, 0.016) * g(z0 - 2.885, 0.012)
    under = -0.0030 * g(x, 0.014) * g(z0 - 2.901, 0.006)
    d += face * (nose + socket + brow + lid + lips + cheek + chin + under)
    # ---- the two sinews: a V from behind the jaw to the pit between the collarbones
    k = np.clip((z - 2.678) / 0.235, 0, 1)
    xs = 0.015 + 0.030 * k ** 1.25
    fr2 = sm((cy + 0.012 - y) / 0.025)
    fade = sm((z - 2.668) / 0.03) * sm((2.93 - z) / 0.03)
    d += 0.0068 * g(ax - xs, 0.0072) * fade * fr2
    d -= 0.0030 * g(ax - xs - 0.018, 0.010) * fade * fr2
    d -= 0.0022 * g(x, 0.010) * fade * front
    d += 0.0022 * g(x, 0.006) * g(z - 2.80, 0.015) * front          # throat
    d -= 0.0115 * g(x, 0.016) * g(z - 2.668, 0.015) * front        # pit
    zc = 2.648 + 0.10 * np.clip(ax - 0.02, 0, 1) - 1.0 * np.clip(ax - 0.09, 0, 1) ** 2 * 3 + 0.004 * np.sin(ax * 60)
    span = sm((ax - 0.010) / 0.015) * sm((0.175 - ax) / 0.04)
    d += 0.0095 * g(z - zc, 0.0085) * span * front
    d -= 0.0065 * g(z - zc - 0.030, 0.014) * sm((ax - 0.035) / 0.02) * sm((0.14 - ax) / 0.04) * front
    d -= 0.0028 * g(z - zc + 0.022, 0.012) * span * front
    # ---- faint skin folds
    neck = sm((z - 2.70) / 0.04) * sm((2.89 - z) / 0.03)
    d += 0.00045 * np.sin(z * 260 + 2.2 * np.sin(x * 55) + y * 40) * neck
    return P + N * d[:, None]


def bust(B):
    so = B.PARTS['solid']; smooth, lerp = B.smooth, B.lerp
    bm = bmesh.new()
    # head
    TAB = [(2.868, .008, .048, .002), (2.884, .030, .070, .018), (2.912, .046, .077, .045), (2.945, .060, .078, .066), (2.975, .072, .078, .081),
           (3.015, .0745, .078, .090), (3.055, .078, .083, .095), (3.095, .073, .076, .087), (3.126, .051, .052, .062), (3.146, .010, .010, .012)]
    rows = []
    for i in range(41):
        z0 = 2.868 + (3.146 - 2.868) * i / 40
        w, f, bk = B.interp(TAB, z0)
        w *= 1.19; f *= 1.07
        row = []
        for j in range(48):
            a = 2 * math.pi * j / 48; c, s = math.cos(a), math.sin(a)
            row.append(V((w * math.copysign(abs(s) ** 0.94, s), -0.062 - (f if c > 0 else bk) * math.copysign(abs(c) ** 0.94, c), z0 + B.DH)))
        rows.append(row)
    for r_ in rows:
        for p in r_:
            p.z = 2.93 + (p.z - 2.93) * 1.06
    _loft(bm, rows)
    # neck and chest
    for tab in ([(2.66, -.020, .066, .052, .052), (2.72, -.036, .047, .046, .047), (2.79, -.046, .0385, .040, .042), (2.87, -.052, .0375, .040, .044), (2.93, -.054, .040, .042, .050), (2.97, -.055, .040, .040, .050)],
                [(2.34, -.012, .128, .088, .085), (2.47, -.012, .150, .084, .080), (2.55, -.012, .152, .074, .076), (2.61, -.012, .130, .064, .068), (2.65, -.012, .090, .060, .060), (2.70, -.015, .048, .048, .050)]):
        rows = []
        for i in range(37):
            z = lerp(tab[0][0], tab[-1][0], i / 36)
            cy, rx, rf, rb = B.interp(tab, z)
            rows.append([V((rx * math.sin(a), cy - (rf if math.cos(a) > 0 else rb) * math.cos(a), z)) for a in (2 * math.pi * j / 40 for j in range(40))])
        _loft(bm, rows)
    for sx in (-1, 1):      # trapezius into the shoulder
        _capsules(bm, [((sx * .014, -.020, 2.86), .024), ((sx * .045, -.008, 2.745), .031), ((sx * .092, .000, 2.652), .034), ((sx * .150, .000, 2.585), .040), ((sx * .215, .000, 2.522), .050)])
    me = bpy.data.meshes.new('bust'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('bust', me); bpy.context.collection.objects.link(ob)

    def evaluate():
        dg = bpy.context.evaluated_depsgraph_get()
        m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        ob.modifiers.clear(); ob.data = m2
        return m2
    r = ob.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.0036
    evaluate()
    sm_ = ob.modifiers.new('s', 'SMOOTH'); sm_.factor = 0.6; sm_.iterations = 14
    me = evaluate()
    n = len(me.vertices)
    P = np.empty(n * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3)
    N = np.array([v.normal[:] for v in me.vertices])
    me.vertices.foreach_set('co', bust_displace(P, N).ravel()); me.update()
    ob.modifiers.new('t', 'TRIANGULATE'); me = evaluate()
    d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, 8600 / len(me.polygons))
    me = evaluate()
    pts = [v.co.copy() for v in me.vertices]
    faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)

    def w(p):
        z = p.z
        if z > 2.88:
            t = smooth((z - 2.89) / 0.05); base = {'neck2': 1 - t, 'head': t}
        elif z > 2.70:
            t = smooth((z - 2.74) / 0.10); base = {'neck1': 1 - t, 'neck2': t}
        else:
            t = smooth((z - 2.56) / 0.14); base = {'spine3': 1 - t, 'neck1': t}
        ax = abs(p.x)
        if ax > 0.05 and z < 2.68:
            base = B.mixw(base, {('shoulder.L' if p.x > 0 else 'shoulder.R'): 1.0}, smooth((ax - 0.05) / 0.12))
        return base
    uvs = []
    for f in faces:
        us = []
        for i in f:
            p = pts[i]
            us.append(bust_uv(math.atan2(p.x, -(p.y - bust_cy(p.z))), p.z))
        if max(u for u, _ in us) - min(u for u, _ in us) > 0.5:
            us = [(u if u > 0.5 else 1.0, v) for u, v in us]
        uvs.append([B.reg('bust', u, v) for u, v in us])
    so.add(pts, faces, uvs, [w(p) for p in pts])


# ------------------------------------------------------------------ shawl: modelled, fold by fold
def _cr(pts, t):
    """Catmull-Rom through evenly spaced points, t in 0..1"""
    n = len(pts) - 1
    x = min(max(t, 0.0), 1.0) * n
    i = min(int(x), n - 1); u = x - i
    p1, p2 = pts[i], pts[i + 1]
    p0 = pts[i - 1] if i else p1 * 2 - p2
    p3 = pts[i + 2] if i + 2 <= n else p2 * 2 - p1
    return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3)


KNOTS = [  # every 45 degrees from the front, over her left (+X): profile from the neck to the lower edge
    [(0, -.112, 2.572), (0, -.152, 2.538), (0, -.194, 2.488), (0, -.222, 2.425), (0, -.228, 2.325)],
    [(.122, -.078, 2.622), (.172, -.124, 2.576), (.228, -.168, 2.500), (.258, -.186, 2.42), (.262, -.186, 2.34)],
    [(.128, -.006, 2.668), (.198, -.010, 2.628), (.272, -.010, 2.578), (.318, -.010, 2.49), (.335, -.010, 2.36)],
    [(.076, .042, 2.710), (.155, .095, 2.625), (.232, .138, 2.525), (.262, .160, 2.385), (.272, .170, 2.245)],
    [(0, .058, 2.715), (0, .112, 2.635), (0, .148, 2.52), (0, .168, 2.36), (0, .182, 2.17)]]


def base_point(a, t):
    k = [[V(p) for p in r] for r in KNOTS]
    k += [[V((-p.x, p.y, p.z)) for p in k[i]] for i in (3, 2, 1)]
    k = [[V((p.x * 0.962, p.y * 0.962, p.z)) if j else p for j, p in enumerate(r)] for r in k]
    x = (a / (2 * math.pi)) % 1.0 * 8
    i = int(x) % 8; u = x - int(x)
    ring = [_cr(k[j], t) for j in range(5)] if False else None
    q = [_cr(k[(i + o) % 8], t) for o in (-1, 0, 1, 2)]
    p0, p1, p2, p3 = q
    return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3)


# the valleys between the folds, top to bottom: (height t, slant across the body: + = lower on her left, sway, phase)
VALLEYS = [(0.00, 0.0, 0.0, 0.0), (0.22, -0.10, 0.015, 1.0), (0.33, -0.17, 0.02, 3.1), (0.57, -0.24, 0.03, 4.4), (0.66, -0.12, 0.015, 0.4), (0.84, -0.17, 0.025, 2.2), (1.00, 0.0, 0.0, 0.0)]
DEPTHS = (.050, .014, .052, .012, .042, .010)
USTEP = (0.0, 0.09, 0.28, 0.55, 0.83)


def shawl(B):
    so = B.PARTS['solid']; smooth, lerp = B.smooth, B.lerp
    rng = B.rng
    NA = 84
    K = len(VALLEYS) - 1

    def valleys(a):
        out = [0.0]
        for c, s, sway, ph in VALLEYS[1:-1]:
            t = c + s * math.sin(a + 0.15) * (0.75 + 0.35 * max(0, math.cos(a))) + sway * math.sin(3 * a + ph)
            out.append(min(0.97, max(out[-1] + 0.006, t)))
        return out + [1.0]

    def warp(a, t):       # the folds hang lower in front
        return t + 0.08 * math.sin(math.pi * min(1, max(0, t))) * max(0.0, math.cos(a))

    def normal(a, t):
        t = min(0.99, max(0.01, t))
        da = base_point(a + 0.02, t) - base_point(a - 0.02, t)
        dt = base_point(a, t + 0.01) - base_point(a, t - 0.01)
        n = da.cross(dt).normalized()
        if n.dot(V((math.sin(a), -math.cos(a), 0.35))) < 0:
            n = -n
        return n
    cols = []
    steps = [(k, u) for k in range(K) for u in USTEP] + [(K - 1, 1.0)]
    for j in range(NA):
        a = 2 * math.pi * j / NA
        v = valleys(a)
        hem_wave = 0.014 * math.sin(a * 7 + 0.5) + 0.010 * math.sin(a * 13 + 2) - 0.105 * math.exp(-((math.atan2(math.sin(a - 0.95), math.cos(a - 0.95))) / 0.55) ** 2) + 0.022 * math.exp(-((math.atan2(math.sin(a + 0.8), math.cos(a + 0.8))) / 0.6) ** 2)
        col, vco = [], []
        length = sum((base_point(a, (i + 1) / 8) - base_point(a, i / 8)).length for i in range(8))
        for k, u in steps:
            share = v[k + 1] - v[k]
            t = v[k] + u * share
            depth = DEPTHS[k] * (0.72 + 0.45 * math.sin(a * 2 + VALLEYS[k][3] * 1.9))
            depth = min(depth, share * length * 0.55)
            h = depth * math.sin(math.pi * min(1, u)) ** 0.45 * (0.40 + 0.75 * u) - (0.007 if u < 0.01 and k else 0.0)
            tt = min(1.0, max(0.0, warp(a, t + 0.3 * h / length)))     # crests hang over the valley below
            p = base_point(a, tt) + normal(a, tt) * (h + 0.0030 * math.sin(a * 13 + k * 2.6 + u * 3) * math.sin(a * 5 + k) * u)
            p.z += hem_wave * smooth((t - 0.55) / 0.45)
            col.append(p); vco.append((k + u) / K)
        cols.append((col, vco))
    nr = len(cols[0][0])
    rows = [[cols[j][0][i] for j in range(NA)] for i in range(nr)]
    # the soft cowl: the upper edge rolls over and in towards the neck
    lip = []
    for dr, out, dz in ((0.9, -0.012, -0.012), (0.75, -0.020, 0.004), (0.35, -0.006, 0.017)):
        row = []
        for j in range(NA):
            a = 2 * math.pi * j / NA
            n = V((math.sin(a), -math.cos(a), 0))
            wav = 1 + 0.45 * math.sin(a * 5 + 1.0) * math.sin(a * 2)
            row.append(rows[0][j] + n * out * wav + V((0, 0, dz * wav)))
        lip.append(row)
    rows = lip + rows
    vs = [0.0, 0.01, 0.02] + cols[0][1]

    for c in range(8):
        a = 2 * math.pi * c / 8
        B.chain(f'shawl{c}', [base_point(a, t) for t in (0.45, 0.72, 1.0)], 'spine3', stiff=[1, 0.3, 0.2], follow=0.96, damp=0.14, grav=1.4, wind=0.6, rad=0.03)

    def w(p):
        a = math.atan2(p.x, -(p.y + 0.012)) % (2 * math.pi)
        base = {'spine3': 1.0}
        k = smooth((2.50 - p.z) / 0.2)
        if k > 0:
            f = a / (2 * math.pi) * 8; c = int(f) % 8; u = f - int(f)
            one = lambda c: {f'shawl{c}_0': 0.5, f'shawl{c}_1': 0.5} if p.z < 2.33 else {f'shawl{c}_0': 1.0}
            base = B.mixw(base, B.mixw(one(c), one((c + 1) % 8), u), k * 0.7)
        if abs(p.x) > 0.17 and p.z < 2.63:
            side = 'L' if p.x > 0 else 'R'
            base = B.mixw(base, {f'upper_arm.{side}': 1.0}, 0.55 * smooth((abs(p.x) - 0.17) / 0.14) * smooth((2.60 - p.z) / 0.16))
        return base
    B.grid(so, rows, 'shawl', lambda p, i, j: w(p), closed=True, uvfn=lambda i, j: (j / NA, 1 - vs[i]), flip=True)
    hem = rows[-1]
    for i in range(460):                     # thread fringe
        f = (i + rng.uniform(-0.4, 0.4)) / 460 * NA
        j = int(f) % NA; p = hem[j].lerp(hem[(j + 1) % NA], f - math.floor(f))
        side = (hem[(j + 1) % NA] - hem[j]).normalized() * 0.0016
        tip = p + V((rng.gauss(0, 0.005), rng.gauss(0, 0.005), -rng.uniform(0.022, 0.058)))
        u = rng.random() * 0.9
        so.add([p - side, p + side, tip], [(0, 1, 2)], [[B.reg('shawl', u, 0.04), B.reg('shawl', u + 0.01, 0.04), B.reg('shawl', u, 0.02)]], [w(p)] * 3)
