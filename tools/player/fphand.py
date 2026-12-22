"""First-person fingers, thumb and palm heel. Everything is designed in the POSED space (the shape the player sees), then taken
back through the inverse of the skinning to the rest mesh, so bent joints keep their volume, creases and roundness."""
import math
from mathutils import Vector, Matrix, Quaternion
from kit import V, Mesh, ss, lerp
from glove import chain_weights

# phalanx lengths (m), anatomical: each segment shorter than the one before; middle longest, then ring, index, little
LENGTHS = {'index': (0.038, 0.027, 0.020), 'middle': (0.043, 0.031, 0.022), 'ring': (0.041, 0.029, 0.021),
           'pinky': (0.035, 0.024, 0.018), 'thumb': (0.054, 0.031, 0.023)}
# cross-section at base, middle joint, end joint, tip: half-depth (back<->pad) and half-width (side to side)
DEPTH = {'index': (0.0112, 0.0103, 0.0093, 0.0081), 'middle': (0.0106, 0.0098, 0.0089, 0.0078), 'ring': (0.0101, 0.0093, 0.0085, 0.0074),
         'pinky': (0.0090, 0.0083, 0.0076, 0.0067), 'thumb': (0.0180, 0.0118, 0.0091, 0.0069)}
WIDTH = {'index': (0.0096, 0.0090, 0.0083, 0.0074), 'middle': (0.0074, 0.0071, 0.0069, 0.0064), 'ring': (0.0071, 0.0068, 0.0066, 0.0061),
         'pinky': (0.0063, 0.0060, 0.0058, 0.0054), 'thumb': (0.0172, 0.0108, 0.0087, 0.0069)}


def lengthen(hand, f, base=None, lengths=None):
    """rest skeleton of one finger: knuckle at `base` (or where it was), straight along the old first bone, real phalanx lengths"""
    J = hand.J[f]
    ln = lengths or LENGTHS[f]
    p = V(base) if base else J[0].copy()
    if f == 'thumb':
        out = [p]
        for i in range(3):
            out.append(out[-1] + (J[i + 1] - J[i]).normalized() * ln[i])
    else:
        d = (J[1] - J[0]).normalized()
        out = [p]
        for i in range(3):
            out.append(out[-1] + d * ln[i])
    hand.J[f] = out
    hand.R[f] = list(DEPTH[f])


class Sweep:
    """the path of one finger through its (posed or rest) joints, with filleted knuckles and a matching frame"""

    def __init__(self, hand, f, posed=True):
        J = hand.J[f]
        D = hand.deltas(f, hand.pose[f]) if posed else [Quaternion()] * 3
        d0 = (J[1] - J[0]).normalized()
        dors = (-hand.D * 0.55 - hand.T * 0.85).normalized() if f == 'thumb' else -hand.D
        dors = -(dors - d0 * dors.dot(d0)).normalized()
        lat = dors.cross(d0).normalized()
        q = Quaternion(); self.K = [J[0]]; self.dirs = []; self.lats = []
        for i in range(3):
            q = q @ D[i]
            seg = q @ (J[i + 1] - J[i])
            self.K.append(self.K[-1] + seg); self.dirs.append(seg.normalized()); self.lats.append(q @ lat)
        self.L = [(J[i + 1] - J[i]).length for i in range(3)]
        self.S = [0, self.L[0], self.L[0] + self.L[1], sum(self.L)]

    def frame(self, s, fl=0.0075):
        """(point, tangent, dorsal, lateral) at arc length s"""
        K, d, S = self.K, self.dirs, self.S
        i = 0 if s < S[1] else 1 if s < S[2] else 2
        p = K[i] + d[i] * (s - S[i]); t = d[i]; lat = self.lats[i]
        for j in (1, 2):
            if abs(s - S[j]) < fl:
                u = (s - S[j] + fl) / (2 * fl)
                a, b = K[j] - d[j - 1] * fl, K[j] + d[j] * fl
                p = a * (1 - u) ** 2 + K[j] * 2 * u * (1 - u) + b * u * u
                t = (d[j - 1] * (1 - u) + d[j] * u).normalized()
                lat = self.lats[j - 1].lerp(self.lats[j], u)
        lat = (lat - t * lat.dot(t)).normalized()
        return p, t, t.cross(lat), lat


def build_finger(hand, f, posed=True, seg=10, blend=0.0065):
    s_ = hand.side
    sw = Sweep(hand, f, posed)
    g = Mesh()
    bones = [f'{f}_0{i}_{s_}' for i in (1, 2, 3)]
    H = 'hand_' + s_
    L, S = sw.L, sw.S
    total = S[3]
    thumb = f == 'thumb'
    stops = [0, S[1], S[2]]

    def weights(x):
        w = chain_weights(bones, stops, x, blend)
        k = ss(-0.014, 0.010, x)
        if k < 1:
            w = {n: v * k for n, v in w.items()}; w[H] = w.get(H, 0) + 1 - k
        return w

    def section(x):
        """(half-depth back, half-depth pad, half-width) at arc length x"""
        i = 0 if x < S[1] else 1 if x < S[2] else 2
        k = min(1.0, max(0.0, (x - S[i]) / L[i]))
        hd = lerp(DEPTH[f][i], DEPTH[f][i + 1], k); hw = lerp(WIDTH[f][i], WIDTH[f][i + 1], k)
        waist = math.sin(math.pi * k)          # phalanx shaft is leaner than the joints
        hd *= 1 - (0.13 if thumb else 0.035) * waist
        hw *= 1 - (0.14 if thumb else 0.045) * waist
        back, pad = hd, hd * 0.96
        pad += 0.0007 * waist                  # fleshy pad
        for n, j in enumerate((S[1], S[2])):
            g1 = math.exp(-((x - j) / 0.0055) ** 2)
            back += ((0.0038 if n == 0 else 0.0030) if thumb else (0.0016 if n == 0 else 0.0011)) * g1      # knuckle
            hw += 0.0006 * g1
            pad -= 0.0026 * math.exp(-((x - j) / 0.0020) ** 2)          # the crease
            pad += 0.0006 * math.exp(-((x - j - 0.0036) / 0.0016) ** 2) + 0.0006 * math.exp(-((x - j + 0.0036) / 0.0016) ** 2)
        return back, pad, hw

    def surf(x, ang, lift=0.0, sc=1.0):
        p, t, dors, lat = sw.frame(min(x, total))
        if x > total: p = p + t * (x - total)
        back, pad, hw = section(min(x, total))
        c, sn = math.cos(ang), math.sin(ang)
        n = 2.3 if c >= 0 else 2.8
        k = (abs(c) ** n + abs(sn) ** n) ** (-1 / n)
        hd = back if c >= 0 else pad
        return p + dors * (c * k * (hd * sc + lift)) + lat * (sn * k * (hw * sc + lift))

    xs = [-0.022 if not thumb else -0.012, -0.010, 0.0, 0.009]
    if thumb: xs += [0.020, 0.030]
    else: xs += [(0.009 + S[1]) / 2]
    for j in (S[1], S[2]):
        xs += [j - 0.0085, j - 0.0045, j - 0.0022, j, j + 0.0022, j + 0.0045, j + 0.0085]
    xs += [(S[2] + total) / 2 + 0.002, total - 0.004, total]
    xs = sorted(x for x in xs)
    tip = DEPTH[f][3]
    cap = [(total + tip * 0.95 * math.sin(a), math.cos(a)) for a in (0.42, 0.80, 1.13, 1.40)]
    rows = [(x, 1.0) for x in xs] + cap
    angs = [2 * math.pi * j / seg for j in range(seg)]
    rings = [[surf(x, a, 0.0, sc) for a in angs] for x, sc in rows]
    ws = [weights(x) for x, _ in rows]

    def mat(i, j):
        x = rows[i][0]
        a = (j + 0.5) / seg * 2 * math.pi
        c = math.cos(a)
        if c < -0.72 and not (thumb and x < S[1]):       # lime grip pads between the creases
            for i0 in range(3):
                if S[i0] + 0.006 < x < S[i0 + 1] - 0.006: return 'palm'
        if c > 0.55 and abs(x - S[1]) < 0.0065 and not thumb: return 'pad'   # knuckle padding
        return 'glove'

    g.loft(rings, lambda i, j, p: ws[i], mat, True, 'glove', 'glove')
    # seams either side of each joint: a fine welt standing just proud of the leather
    for j in (S[1], S[2]):
        for off in (-0.0062, 0.0062):
            x = j + off
            g.tube([surf(x, 2 * math.pi * m / seg, 0.0001) for m in range(seg + 1)], 0.00065, weights(x), 'dark', sides=3, caps=False)
    # lime piping: two welts on the back of the finger, joined over the tip
    px = [x for x in xs if x >= (-0.008 if not thumb else 0.016)]
    for sgn in (-1, 1):
        a = sgn * math.radians(60 if not thumb else 50)
        path = [surf(x, a, 0.0004) for x in px] + [surf(x, a * k, 0.0004, sc) for (x, sc), k in zip(cap[:3], (0.9, 0.65, 0.35))]
        pw = [weights(x) for x in px] + [{bones[2]: 1}] * 3
        path.append(surf(cap[3][0], 0.0, 0.0006, cap[3][1])); pw.append({bones[2]: 1})
        r = 0.00135 if thumb or f == 'index' else 0.00095
        g.tube(path, [r] * (len(path) - 3) + [r * 0.85, r * 0.72, r * 0.6], pw, 'glow', sides=4)
    # padded knuckle plate on the back of the first phalanx
    if not thumb:
        x = 0.006
        p, t, dors, lat = sw.frame(x)
        back = section(x)[0]
        c = p + dors * (back + 0.0002)
        g.box(c - dors * 0.0006, t * 0.0110, lat * WIDTH[f][0] * 0.78, dors * 0.0026, weights(x), 'pad', p=2.3)
        g.tube([c - t * 0.0070 + dors * 0.0017, c + dors * 0.0022, c + t * 0.0070 + dors * 0.0017], 0.0009, weights(x), 'glow', sides=4)
    return g


def unpose(mesh, hand):
    """posed-space mesh -> rest mesh under this hand's pose (inverse linear blend skinning)"""
    X = hand.matrices()
    out = []
    for p, w in zip(mesh.v, mesh.w):
        B = Matrix(((0,) * 4,) * 4); tot = 0
        for n, x in w.items():
            B += X.get(n, Matrix()) * x; tot += x
        out.append((B * (1 / tot)).inverted_safe() @ p)
    return out


def fingers(hand, names, correct=1.0):
    """all fingers of a hand as one rest-space Mesh. correct < 1 blends toward the plain straight rest shape (for hands with many poses)"""
    g = Mesh()
    for f in names:
        a = build_finger(hand, f, True)
        v = unpose(a, hand)
        if correct < 1:
            b = build_finger(hand, f, False)
            v = [q.lerp(p, correct) for p, q in zip(v, b.v)]
        a.v = v
        g.merge(a)
    return g


def crossing(hand, names, label):
    """smallest clearance between the flesh of any two fingers (negative = one runs through another)"""
    pts = {}
    for f in names:
        sw = Sweep(hand, f)
        first = 0.02 if f == 'thumb' else 0.008
        pts[f] = [(sw.frame(x)[0], WIDTH[f][min(3, int(x > sw.S[1]) + int(x > sw.S[2]))]) for x in [first + (sw.S[3] - first) * i / 40 for i in range(41)]]
    out = {}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            out[a[:2] + '-' + b[:2]] = round(min((p - q).length - r - s for p, r in pts[a] for q, s in pts[b]) * 1000, 1)
    print('CHECK CROSS', label, 'clearance mm', out)


def smooth_closed(ctrl, per):
    """Catmull-Rom through a closed control polygon"""
    out = []
    n = len(ctrl)
    for i in range(n):
        p0, p1, p2, p3 = (ctrl[(i + k - 1) % n] for k in range(4))
        for j in range(per):
            t = j / per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out


def heel(gunb, left=-0.006):
    """the web and heel of the right hand: a domed cushion of flesh moulded round the backstrap, running down into the wrist"""
    g = Mesh(); w = {'hand_R': 1.0}

    def back(x, z):
        h = gunb.ray_cast(V((x, -0.2, z)), V((0, 1, 0)))
        return h[0].y if h[0] is not None and h[0].y < -0.02 else -0.053
    ZLO, ZHI = -0.066, 0.013
    rings = []
    NZ = 16
    for i in range(NZ):
        a = -1 + 2 * i / (NZ - 1)
        a = math.sin(a * math.pi / 2)                      # denser toward the rounded ends
        z = (ZLO + ZHI) / 2 + a * (ZHI - ZLO) / 2
        dome = max(0.0, 1 - abs(a) ** 2.4) ** 0.5
        fat = lerp(0.12, 1.0, dome)
        down = 1 - ss(-0.052, -0.014, z)                   # lower down the flesh draws in toward the wrist, a diagonal edge
        xl = lerp(0.008, lerp(left, -0.001, down), dome ** 0.5)
        e = back(0.018, z)
        yb = lambda x: back(x, z) + 0.0002
        swell = 0.0035 * math.exp(-((z + 0.030) / 0.020) ** 2)
        ctrl = [V((xl, yb(xl), z)),
                V((lerp(xl, 0.022, 0.35), yb(lerp(xl, 0.022, 0.35)), z)),
                V((0.022, e, z)),
                V((0.0272, e + 0.006, z)),
                V((0.029, e + 0.016, z)),
                V((0.030 + 0.012 * fat, e + 0.013, z)),
                V((0.031 + 0.013 * fat, e - 0.001, z)),
                V((0.028 + 0.009 * fat, e - (0.011 + swell) * fat, z)),
                V((0.019, e - (0.0155 + swell) * fat, z)),
                V((lerp(xl, 0.019, 0.55), yb(xl) - (0.012 + swell) * fat, z)),
                V((lerp(xl, 0.019, 0.18), yb(xl) - 0.0085 * fat, z)),
                V((xl - 0.001, yb(xl) - 0.003 * fat, z))]
        rings.append(smooth_closed(ctrl, 2))
    g.loft(rings, w, 'glove', True, 'glove', 'glove')
    # one curved lime welt following the swell from the web down to the wrist, and a dark seam beside it
    mid = rings[1:-4]
    for col, mat, r, lift in ((17.0, 'glow', 0.0011, 0.0003), (15.4, 'dark', 0.0008, 0.0002)):
        path = []
        for i, ring in enumerate(mid):
            k = i / (len(mid) - 1)
            j = col - 1.6 + 4.2 * math.sin(k * math.pi * 0.5) ** 2
            j0 = int(j); p = ring[j0].lerp(ring[j0 + 1], j - j0)
            path.append(p + V((0, -lift, 0)))
        g.tube(path, r, w, mat, sides=4)
    return g
