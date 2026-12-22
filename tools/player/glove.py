"""The glove (the star) and the jacket sleeve. Built in hand space (u = wrist -> fingertips, v = toward the thumb, w = back of hand)
and mapped to a side: right hand (-u is +X), left hand (u is +X), both in the UBC T-pose frame (palm down, thumb forward = -Y)."""
import math
from mathutils import Vector, Matrix
from kit import V, Mesh, ss, lerp, table, emblem, bezier, frames_along

SCALE = 1.06
WRIST = {'R': V((-0.706, 0.065, 1.456)), 'L': V((0.706, 0.065, 1.456))}
# (u, v, w) of each joint, from the UBC skeleton
JOINTS = {
    'index':  [(0.116, 0.042, -0.008), (0.150, 0.042, -0.009), (0.179, 0.041, -0.010), (0.204, 0.041, -0.011)],
    'middle': [(0.116, 0.015, -0.005), (0.153, 0.014, -0.007), (0.184, 0.013, -0.008), (0.213, 0.013, -0.009)],
    'ring':   [(0.110, -0.013, -0.005), (0.146, -0.013, -0.007), (0.174, -0.012, -0.008), (0.202, -0.012, -0.009)],
    'pinky':  [(0.100, -0.038, -0.007), (0.131, -0.040, -0.008), (0.157, -0.041, -0.009), (0.180, -0.042, -0.010)],
    'thumb':  [(0.034, 0.036, -0.018), (0.068, 0.058, -0.032), (0.097, 0.072, -0.046), (0.124, 0.083, -0.058)],
}
RADIUS = {'index': [0.0132, 0.0122, 0.0110, 0.0098], 'middle': [0.0134, 0.0124, 0.0112, 0.0100], 'ring': [0.0130, 0.0120, 0.0108, 0.0096],
          'pinky': [0.0120, 0.0110, 0.0100, 0.0090], 'thumb': [0.0205, 0.0145, 0.0122, 0.0105]}
# palm: u, centre v, half width v, centre w, half thickness w
PALM = [(-0.012, 0.000, 0.031, 0.000, 0.0235), (0.010, 0.002, 0.034, -0.001, 0.0245), (0.040, 0.004, 0.043, -0.003, 0.0235),
        (0.072, 0.003, 0.050, -0.004, 0.0200), (0.098, 0.002, 0.053, -0.004, 0.0165), (0.116, 0.001, 0.052, -0.005, 0.0140),
        (0.126, 0.001, 0.045, -0.006, 0.0095)]


def frame(side):
    """matrix: hand space (u,v,w) -> world"""
    sx = -1 if side == 'R' else 1
    M = Matrix(((sx, 0, 0, 0), (0, -1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    return Matrix.Translation(WRIST[side]) @ M


def joints(side, finger, scale=None):
    M = frame(side)
    return [M @ (V(p) * (scale or SCALE)) for p in JOINTS[finger]]


def superring(u, v0, a, w0, b, n, p=2.6):
    out = []
    for j in range(n):
        t = 2 * math.pi * j / n
        c, s = math.cos(t), math.sin(t)
        k = (abs(c) ** p + abs(s) ** p) ** (-1 / p)
        out.append(V((u, v0 + a * c * k, w0 + b * s * k)))
    return out


def chain_weights(names, stops, x, blend=0.008):
    """weights along a chain: names[i] owns [stops[i], stops[i+1]]"""
    w = {names[0]: 1.0}
    for i in range(1, len(names)):
        k = ss(stops[i] - blend, stops[i] + blend, x)
        if k <= 0: break
        w = {n: v * (1 - k) for n, v in w.items()}
        w[names[i]] = w.get(names[i], 0) + k
    return w


def palm_surface(u, ang, lift=0.0, p=2.6):
    v0, a, w0, b = table(u, PALM)
    c, s = math.cos(ang), math.sin(ang)
    k = (abs(c) ** p + abs(s) ** p) ** (-1 / p)
    return V((u, v0 + (a + lift) * c * k, w0 + (b + lift) * s * k))


def build_glove(side, detail=1.0, scale=None, fingers=True):
    """returns a Mesh in WORLD (T-pose) space weighted to forearm_S / hand_S / <finger>_0N_S"""
    g = Mesh()
    H = 'hand_' + side
    hw = {H: 1.0}
    N = 22 if detail >= 1 else 16

    def wrist_w(u):
        k = ss(-0.02, 0.018, u)
        return {H: k, 'forearm_' + side: 1 - k} if k < 1 else hw

    # ---- palm / back of hand
    us = [r[0] for r in PALM]
    fine = []
    for a, b in zip(us, us[1:]):
        fine += [a, (a + b) / 2]
    fine.append(us[-1])
    rings = [[palm_surface(u, 2 * math.pi * j / N) for j in range(N)] for u in fine]

    def palm_mat(i, j):
        ang = 2 * math.pi * (j + 0.5) / N
        if math.sin(ang) < -0.55 and 2 <= i <= len(fine) - 3: return 'palm'
        return 'glove'

    g.loft(rings, lambda i, j, p: wrist_w(p.x), palm_mat, True, 'glove', 'glove')
    # raised lime palm panel with a crisp dark border (seen during the reload and the tonic)
    def panel(u0, u1, a0, a1, lift, mat, nu=9, na=9):
        pts = []
        for i in range(nu):
            u = lerp(u0, u1, i / (nu - 1))
            row = []
            for j in range(na):
                ang = lerp(a0, a1, j / (na - 1))
                edge = 0.0 if (i in (0, nu - 1) or j in (0, na - 1)) else 1.0
                row.append(palm_surface(u, ang, lift * (0.35 + 0.65 * edge)))
            pts.append(row)
        g.loft(pts, lambda i, j, p: wrist_w(p.x), mat, False)
    panel(0.016, 0.108, math.radians(232), math.radians(318), 0.0028, 'palm')
    for k in (0, 1):
        for a in (math.radians(228), math.radians(322)):
            pass
    for a in (math.radians(228), math.radians(322)):
        g.tube([palm_surface(lerp(0.014, 0.11, t / 8), a, 0.0018) for t in range(9)], 0.0014, lambda p: wrist_w(p.x), 'dark', sides=4)
    g.tube([palm_surface(0.062, lerp(math.radians(228), math.radians(322), t / 8), 0.0032) for t in range(9)], 0.0010, hw, 'dark', sides=4)

    # ---- side piping along both edges of the hand (lime, on a dark welt)
    for ang in (math.radians(12), math.radians(168)):
        path = [palm_surface(lerp(0.004, 0.118, t / 14), ang, 0.0012) for t in range(15)]
        g.tube(path, 0.0017, lambda p: wrist_w(p.x), 'glow', sides=4)

    # ---- fingers
    for name in ('index', 'middle', 'ring', 'pinky', 'thumb') if fingers else ():   # first person builds its own (fphand.py)
        J = [V(p) for p in JOINTS[name]]
        R = RADIUS[name]
        bones = [f'{name}_0{i}_{side}' for i in (1, 2, 3)]
        seg = [(J[i + 1] - J[i]).length for i in range(3)]
        total = sum(seg)
        stops = [0, seg[0], seg[0] + seg[1]]
        d0 = (J[1] - J[0]).normalized()
        start = J[0] - d0 * (0.020 if name != 'thumb' else 0.012)

        def point(x):
            if x < 0: return J[0] + d0 * x
            for i in range(3):
                if x <= seg[i] or i == 2:
                    return J[i] + (J[i + 1] - J[i]).normalized() * x
                x -= seg[i]

        def radius(x):
            if x <= stops[1]: r = lerp(R[0], R[1], max(0, x) / seg[0])
            elif x <= stops[2]: r = lerp(R[1], R[2], (x - stops[1]) / seg[1])
            else: r = lerp(R[2], R[3], (x - stops[2]) / seg[2])
            # pinch at the creases, swell mid-segment
            for s in stops[1:]:
                r *= 1 - 0.07 * math.exp(-((x - s) / 0.0032) ** 2)
            return r

        def weights(x):
            w = chain_weights(bones, stops, x, 0.0085)
            k = ss(-0.016, 0.010, x)
            if k < 1:
                w = {n: v * k for n, v in w.items()}; w[H] = w.get(H, 0) + 1 - k
            return w

        xs = [-(J[0] - start).length, -0.008, 0.0, 0.008]
        for s in stops[1:]:
            xs += [s - 0.010, s - 0.004, s, s + 0.004, s + 0.010]
        xs += [stops[2] + seg[2] * 0.55, total - 0.009, total - 0.003]
        xs = sorted(xs)
        # frames: a = back of hand direction at this finger
        dorsal = V((0, 0, 1)) if name != 'thumb' else V((-0.25, 0.45, 0.86)).normalized()

        def fr(x):
            t = (point(x + 0.002) - point(x - 0.002)).normalized()
            a = (dorsal - t * dorsal.dot(t)).normalized()
            return t, a, t.cross(a)

        def surf(x, ang, lift=0.0, sq=1.0):
            t, a, b = fr(x)
            r = radius(x) * sq + lift
            c, s = math.cos(ang), math.sin(ang)
            k = (abs(c) ** 2.5 + abs(s) ** 2.5) ** (-1 / 2.5)
            return point(x) + a * (c * k * r) + b * (s * k * r * 1.02)

        S = 12 if detail >= 1 else 8
        rings = [[surf(x, 2 * math.pi * j / S) for j in range(S)] for x in xs]
        rings += [[surf(total + 0.0028, 2 * math.pi * j / S, sq=0.62) for j in range(S)]]
        ws = [weights(x) for x in xs] + [{bones[2]: 1}]
        g.loft(rings, lambda i, j, p: ws[i], 'glove', True, 'glove', 'glove')
        # lime piping down every finger: two welts on the back, joined over the tip
        for sgn in (-1, 1):
            a = sgn * math.radians(58)
            px = [x for x in xs if x >= (-0.006 if name != 'thumb' else 0.012)]
            path = [surf(x, a, 0.0006) for x in px] + [surf(total + 0.0028, a, 0.0006, 0.62), surf(total + 0.0045, 0.0, 0.0, 0.2)]
            pw = [weights(x) for x in px] + [{bones[2]: 1}] * 2
            g.tube(path, 0.0017, pw, 'glow', sides=4)
        # lime grip pads on the palm side of the segments
        for i in range(3):
            if name == 'thumb' and i == 0: continue
            x0 = stops[i] + 0.007
            x1 = (stops[i] + seg[i]) - 0.006
            pts = []
            for k in range(5):
                x = lerp(x0, x1, k / 4)
                row = []
                for m in range(5):
                    a = math.pi + lerp(-0.62, 0.62, m / 4)
                    inner = 0 < k < 4 and 0 < m < 4
                    row.append(surf(x, a, 0.0022 if inner else 0.0004))
                pts.append(row)
            pw = [weights(lerp(x0, x1, k / 4)) for k in range(5)]
            g.loft(pts, lambda i_, j_, p: pw[i_], 'palm', False)
        # knuckle plate on the back of the first segment
        if name != 'thumb':
            t, a, b = fr(0.001)
            c = point(0.0) + a * (radius(0.0) + 0.0012) - t * 0.004
            g.box(c, t * 0.013, b * 0.0098, a * 0.0052, weights(-0.004), 'pad', p=3.2)
            g.tube([c - t * 0.008 + a * 0.0052, c + t * 0.008 + a * 0.0052], 0.0011, weights(-0.004), 'glow', sides=4)

    # ---- the cat on the back of the hand
    def snap(p):
        v0, a, w0, b = table(p.x, PALM)
        k = max(0.0, 1 - abs((p.y - v0) / a) ** 2.6)
        return V((p.x, p.y, w0 + b * k ** (1 / 2.6)))
    emblem(g, (0.060, 0.000, 0), (1 if side == 'R' else -1, 0, 0), (0, 1, 0), (0, 0, 1), 0.0215, hw, snap, 0.0011)

    # ---- wrist strap with a small zip and buckle
    def band(u0, u1, lift, mat, n=N):
        rr = [[palm_surface(u, 2 * math.pi * j / n, l) for j in range(n)] for u, l in ((u0, lift * 0.4), (u0 + 0.002, lift), (u1 - 0.002, lift), (u1, lift * 0.4))]
        g.loft(rr, lambda i, j, p: wrist_w(p.x), mat, True)
    band(-0.006, 0.018, 0.0050, 'pad')
    band(0.0045, 0.0075, 0.0062, 'dark')
    g.tube([palm_surface(0.0198, 2 * math.pi * j / N, 0.0028) for j in range(N + 1)], 0.0011, lambda p: wrist_w(p.x), 'glow', sides=4, caps=False)
    # buckle on top toward the thumb, zip pull hanging on the back
    c = palm_surface(0.006, math.radians(48), 0.0062)
    o = (c - V((0.006, 0, 0))).normalized()
    s = V((1, 0, 0)).cross(o).normalized()
    g.box(c + o * 0.001, V((0.0085, 0, 0)), s * 0.0075, o * 0.0035, wrist_w(0.006), 'metal', p=5)
    g.box(c + o * 0.0048, V((0.0042, 0, 0)), s * 0.0038, o * 0.0012, wrist_w(0.006), 'glow', p=4)
    for i in range(7):   # zip teeth running up the back toward the knuckles
        u = 0.022 + i * 0.0052
        q = palm_surface(u, math.radians(150), 0.0016)
        g.box(q, V((0.0015, 0, 0)), V((0, 0.0032, 0)), V((0, 0, 0.0017)), hw, 'metal', p=4, seg=8, rows=(-1, 0, 1))
    q = palm_surface(0.020, math.radians(150), 0.004)
    g.tube([q, q + V((-0.008, -0.006, 0.002)), q + V((-0.017, -0.007, 0.0))], [0.0016, 0.0016, 0.0016], wrist_w(0.004), 'metal', sides=4)
    g.box(q + V((-0.021, -0.008, 0.0)), V((0.0058, 0, 0)), V((0, 0.0034, 0)), V((0, 0, 0.0016)), wrist_w(0.0), 'glow', p=3)

    g.v = [p * (scale or SCALE) for p in g.v]
    g.transform(frame(side))
    return g


def build_sleeve(side, path, weights, detail=1.0, radii=None, up=None, folds=1.0, fine=False, seg=None):
    """jacket sleeve along `path` (path[0] = wrist, then up the arm). weights: fn(point, distance) -> dict.
    Ribbed cuff, matte body with a glossy outer panel, folds, a zip and lime light dots on the seam."""
    g = Mesh()
    pts = [V(p) for p in path]
    lens = [0]
    for a, b in zip(pts, pts[1:]): lens.append(lens[-1] + (b - a).length)
    total = lens[-1]

    def point(d):
        for i in range(len(pts) - 1):
            if d <= lens[i + 1] or i == len(pts) - 2:
                return pts[i].lerp(pts[i + 1], (d - lens[i]) / max(1e-6, lens[i + 1] - lens[i]))

    R = radii or [(0.0, 0.0335), (0.020, 0.0370), (0.066, 0.0385), (0.074, 0.0455), (0.105, 0.0515), (0.17, 0.0470), (0.27, 0.0520), (0.34, 0.0560), (0.45, 0.0590), (9, 0.0610)]
    N = seg or (30 if detail >= 1 else 22)
    ds = [-0.004, 0.003, 0.012, 0.028, 0.044, 0.060, 0.068, 0.071, 0.076, 0.084]
    d = 0.095
    step = 0.022 if detail >= 1 else 0.028
    if fine: step = 0.019
    while d < total:
        ds.append(d); d += step * (1 + 1.2 * ss(0.3, 0.5, d))
    ds.append(total)
    frames = frames_along([point(max(0, x)) - (pts[1] - pts[0]).normalized() * max(0, -x) for x in ds], up)

    def ring(d, fr, ang, lift=0.0):
        t, a, b = fr
        r = table(max(0, d), R)[0]
        c, s = math.cos(ang), math.sin(ang)
        if d < 0.071:      # ribbed knit cuff
            r += (0.0016 if math.cos(ang * N / 3.0) > 0 else -0.0004) * ss(0.0, 0.012, d) * (1 - ss(0.062, 0.071, d))
        else:              # cloth folds: broad diagonal creases, strongest just above the cuff and at the elbow
            k = 0.0042 * math.exp(-((d - 0.115) / 0.05) ** 2) + 0.0036 * math.exp(-((d - 0.27) / 0.06) ** 2) + 0.0012
            r += folds * k * math.sin(d * 150 + 2.2 * math.sin(ang * 2 + d * 23)) * (0.6 + 0.4 * math.sin(ang * 3 + 1.3))
            if folds > 1:   # sharper gathered creases above the cuff
                r += 0.0030 * (folds - 1) * math.exp(-((d - 0.10) / 0.035) ** 2) * max(0.0, math.sin(d * 330 + 1.7 * math.sin(ang * 3))) 
        cpt = point(max(0, d)) + (pts[1] - pts[0]).normalized() * min(0, d)
        return cpt + a * (c * (r + lift)) + b * (s * (r + lift) * 0.96)

    rings = [[ring(x, frames[i], 2 * math.pi * j / N) for j in range(N)] for i, x in enumerate(ds)]
    wl = [weights(point(max(0, x)), x) for x in ds]

    def mat(i, j):
        if ds[i] < 0.070: return 'rib'
        ang = ((j + 0.5) / N) * 360
        return 'gloss' if (ang < 62 or ang > 318) and ds[i] > 0.08 else 'matte'

    g.loft(rings, lambda i, j, p: wl[i], mat, True, 'dark', 'matte')

    def seam(ang, d0, d1, radius, mat_, lift, n=None):
        idx = [i for i, x in enumerate(ds) if d0 <= x <= d1]
        g.tube([ring(ds[i], frames[i], ang, lift) for i in idx], radius, [wl[i] for i in idx], mat_, sides=4)

    seam(math.radians(62), 0.082, total, 0.0022, 'dark', 0.0012)
    seam(math.radians(318), 0.082, total, 0.0022, 'dark', 0.0012)
    seam(math.radians(68), 0.085, total, 0.0009, 'metal', 0.0022)
    # cuff edge piping and the light dots
    for dd, m_, rr in ((0.001, 'glow', 0.0014), (0.072, 'dark', 0.0030)):
        i = min(range(len(ds)), key=lambda k: abs(ds[k] - dd))
        g.tube([ring(ds[i], frames[i], 2 * math.pi * j / 24, 0.0012) for j in range(25)], rr, wl[i], m_, sides=4, caps=False)
    for dd in (0.115, 0.152, 0.189, 0.30, 0.34):
        if dd > total: continue
        i = min(range(len(ds)), key=lambda k: abs(ds[k] - dd))
        t, a, b = frames[i]
        p = ring(ds[i], frames[i], math.radians(308), 0.0026)
        o = (p - point(ds[i])).normalized()
        e = t.cross(o).normalized()
        g.box(p, t * 0.0048, e * 0.0048, o * 0.0016, wl[i], 'dark', p=2.2, seg=8, rows=(-1, 0, 1))
        g.box(p + o * 0.0016, t * 0.0030, e * 0.0030, o * 0.0012, wl[i], 'glow', p=2.2, seg=8, rows=(-1, 0, 1))
    return g
