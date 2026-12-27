"""The Noonwife: mesh, skeleton, weights, materials. Runs inside Blender (imported by run.py).
Metres, Z up, she faces -Y (glTF +Z, the game's forward). Her right side is -X."""
import math, os, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix, noise as mnoise
import sys
import tex
sys.path.insert(0, __import__('os').path.dirname(__file__))
import upper

rng = random.Random(5)
V = Vector
UP = V((0, 0, 1))


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def interp(tab, z):
    """tab rows (z, a, b, ...) ascending in z"""
    if z <= tab[0][0]:
        return tab[0][1:]
    for p, q in zip(tab, tab[1:]):
        if z <= q[0]:
            t = (z - p[0]) / (q[0] - p[0])
            return tuple(lerp(a, b, t) for a, b in zip(p[1:], q[1:]))
    return tab[-1][1:]


# ------------------------------------------------------------------ mesh collector
class Part:
    def __init__(s, name):
        s.name = name; s.v = []; s.f = []; s.uv = []; s.w = []

    def add(s, verts, faces, uvs, weights):
        o = len(s.v)
        s.v += [V(p) for p in verts]; s.w += weights
        s.f += [tuple(i + o for i in f) for f in faces]; s.uv += uvs

    @property
    def tris(s):
        return sum(len(f) - 2 for f in s.f)


PARTS = {k: Part(k) for k in ('solid', 'straw', 'inner', 'cloth', 'metal')}


def reg(name, u, v):
    x, y, w, h = tex.R[name]
    return ((x + 2 + min(max(u, 0), 1) * (w - 4)) / tex.S, (y + 2 + min(max(v, 0), 1) * (h - 4)) / tex.S)


def grid(part, rows, region, wfn, closed=False, uvfn=None, flip=False):
    """rows: list of equal-length point lists. closed wraps the columns."""
    nr, nc = len(rows), len(rows[0])
    verts = [p for r in rows for p in r]
    weights = [wfn(V(p), i, j) for i, r in enumerate(rows) for j, p in enumerate(r)]
    faces, uvs = [], []
    cols = nc if closed else nc - 1
    uvfn = uvfn or (lambda i, j: (j / cols, i / (nr - 1)))
    for i in range(nr - 1):
        for j in range(cols):
            j1 = (j + 1) % nc
            q = [(i * nc + j, i, j), (i * nc + j1, i, j + 1), ((i + 1) * nc + j1, i + 1, j + 1), ((i + 1) * nc + j, i + 1, j)]
            if flip:
                q = q[::-1]
            faces.append(tuple(a[0] for a in q)); uvs.append([reg(region, *uvfn(a[1], a[2])) for a in q])
    part.add(verts, faces, uvs, weights)


def frames(path, ref):
    """parallel-transported (side, other) axes along a path"""
    out = []
    side = None
    for i, p in enumerate(path):
        d = (V(path[min(i + 1, len(path) - 1)]) - V(path[max(i - 1, 0)])).normalized()
        s = V(ref) if side is None else side
        s = (s - d * s.dot(d))
        if s.length < 1e-5:
            s = d.orthogonal()
        side = s.normalized()
        out.append((side, d.cross(side).normalized()))
    return out


def tube(part, path, radii, sides, region, wfn, ref=(1, 0, 0), vspan=(0, 1), uspan=(0, 1), cap=True, squash=1.0):
    fr = frames(path, ref)
    rows = []
    for (a, b), p, r in zip(fr, path, radii):
        rows.append([V(p) + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides) * squash) * r for k in range(sides)])
    if cap:
        rows = [[V(path[0])] * sides] + rows + [[V(path[-1])] * sides]
    n = len(rows)
    grid(part, rows, region, lambda p, i, j: wfn(p), closed=True,
         uvfn=lambda i, j: (lerp(uspan[0], uspan[1], j / sides), lerp(vspan[0], vspan[1], i / (n - 1))))


# ------------------------------------------------------------------ skeleton layout
BONES = {}   # name -> (head, tail, parent)


def bone(name, head, tail, parent):
    BONES[name] = (V(head), V(tail), parent)


bone('root', (0, 0, 0), (0, 0, 0.2), None)
bone('hips', (0, 0, 1.80), (0, 0, 1.94), 'root')
bone('spine1', (0, 0, 1.94), (0, 0, 2.12), 'hips')
bone('spine2', (0, 0, 2.12), (0, 0, 2.32), 'spine1')
bone('spine3', (0, 0, 2.32), (0, 0, 2.57), 'spine2')
DH = 0.055          # longer neck
bone('neck1', (0, 0.0, 2.57), (0, -0.025, 2.76), 'spine3')
bone('neck2', (0, -0.025, 2.76), (0, -0.05, 2.945), 'neck1')
bone('head', (0, -0.05, 2.945), (0, -0.05, 3.195), 'neck2')
ARM = math.radians(26)
HAND = {}
CURLS, GRIPS = {}, {}
for side, sx in (('L', 1), ('R', -1)):
    d = V((sx * math.sin(ARM), 0, -math.cos(ARM)))
    sh = V((sx * 0.215, 0, 2.525)); el = sh + d * 0.52; wr = el + d * 0.50 + V((0, -0.02, 0))
    bone(f'shoulder.{side}', (sx * 0.035, 0, 2.50), sh, 'spine3')
    bone(f'upper_arm.{side}', sh, el, f'shoulder.{side}')
    bone(f'forearm.{side}', el, wr, f'upper_arm.{side}')
    hd = (wr - el).normalized()
    t = V((0, 1, 0)); t = (t - hd * t.dot(hd)).normalized()
    n = (hd.cross(t) if sx < 0 else t.cross(hd)).normalized()
    HAND[side] = dict(w=wr, d=hd, t=t, n=n)
    bone(f'hand.{side}', wr, wr + hd * 0.11, f'forearm.{side}')
    fingers, grip_curl, loose_curl, GRIPS[side] = upper.hand_setup(side, wr, hd, t, n)
    CURLS[side] = dict(grip=grip_curl, loose=loose_curl)
    HAND[side]['fingers'] = fingers
    for fn, pts in fingers.items():
        for j in range(3):
            bone(f'{fn}{j + 1}.{side}', pts[j], pts[j + 1], f'{fn}{j}.{side}' if j else f'hand.{side}')
    bone(f'thigh.{side}', (sx * 0.11, 0, 1.80), (sx * 0.11, -0.025, 0.93), 'hips')
    bone(f'shin.{side}', (sx * 0.11, -0.025, 0.93), (sx * 0.11, 0.02, 0.095), f'thigh.{side}')
    bone(f'foot.{side}', (sx * 0.11, 0.02, 0.095), (sx * 0.11, -0.16, 0.03), f'shin.{side}')
    bone(f'toe.{side}', (sx * 0.11, -0.16, 0.03), (sx * 0.11, -0.27, 0.022), f'foot.{side}')

# the staff: grip point inside the right hand; rest axis along the hand's transverse axis
H = HAND['R']
GRIP_R = GRIPS['R']
STAFF_AXIS = -H['t']          # up the staff leaves the fist on the thumb / index side
bone('scythe', GRIP_R, GRIP_R + STAFF_AXIS * 0.3, 'hand.R')

# ------------------------------------------------------------------ skirt profile and chains
PROF = [(0.0, 0.54), (0.15, 0.50), (0.45, 0.445), (0.9, 0.375), (1.3, 0.31), (1.65, 0.235), (1.88, 0.165), (2.02, 0.138), (2.14, 0.150), (2.30, 0.178), (2.47, 0.205)]
DEPTH = 0.86


def skirt_r(z):
    return interp(PROF, z)[0]


def surf(a, z, k=1.0):
    r = skirt_r(z) * k
    return V((r * math.sin(a), -r * DEPTH * math.cos(a), z))


NSK = 16
SKZ = [2.0, 1.62, 1.22, 0.82, 0.42, 0.03]
CHAINS = []     # dicts for wifeChains.js (rest space)


def chain(prefix, pts, anchor, **kw):
    pts = [V(p) for p in pts]
    for j in range(len(pts) - 1):
        bone(f'{prefix}_{j}', pts[j], pts[j + 1], f'{prefix}_{j - 1}' if j else anchor)
    CHAINS.append(dict(name=prefix, anchor=anchor, pts=pts, bones=[f'{prefix}_{j}' for j in range(len(pts) - 1)], **kw))


for i in range(NSK):      # half a step off centre, so two chains straddle each leg
    chain(f'skirt{i}', [surf(2 * math.pi * (i + 0.5) / NSK, z, 0.93) for z in SKZ], 'hips',
          stiff=[1, 0.22, 0.09, 0.05, 0.035, 0.028], follow=[1, 0.99, 0.975, 0.95, 0.9, 0.85], damp=0.15, grav=2.6, wind=0.55, rad=0.012, reach=0.55,
          radial=True, bend=0.22, push=[0, 0.25, 0.85, 1, 1, 0.7], side=1 if i < NSK / 2 else -1)


def along(zs, names, z, blend=0.2):
    """weights down a chain whose joints are at descending heights zs"""
    n = len(names)
    for j in range(n):
        if z >= zs[j + 1] or j == n - 1:
            out = {names[j]: 1.0}
            if j and z > zs[j] - blend:
                k = 0.5 * smooth((z - (zs[j] - blend)) / blend)
                out = {names[j]: 1 - k, names[j - 1]: k}
            elif j < n - 1 and z < zs[j + 1] + blend:
                k = 0.5 * smooth((zs[j + 1] + blend - z) / blend)
                out = {names[j]: 1 - k, names[j + 1]: k}
            return out


def spine_w(z):
    tab = [(1.78, 'hips'), (1.99, 'spine1'), (2.19, 'spine2'), (2.42, 'spine3')]
    if z <= tab[0][0]:
        return {'hips': 1.0}
    for (a, x), (b, y) in zip(tab, tab[1:]):
        if z <= b:
            t = smooth((z - a) / (b - a)); return {x: 1 - t, y: t}
    return {'spine3': 1.0}


def mixw(a, b, t):
    out = {}
    for d, k in ((a, 1 - t), (b, t)):
        for n, w in d.items():
            out[n] = out.get(n, 0) + w * k
    return out


SPLIT = [0.5]


def skirt_w(p):
    a = math.atan2(p.x, -p.y / DEPTH) % (2 * math.pi)
    f = a / (2 * math.pi) * NSK - 0.5
    i = math.floor(f); t = f - i; i %= NSK
    # each stalk goes mostly with one neighbour or the other, at its own threshold, so the sheaf opens in ragged gaps
    t = smooth((t - SPLIT[0]) / 0.75 + 0.5)
    z = p.z
    low = mixw(along(SKZ, CHAINS[i]['bones'], z), along(SKZ, CHAINS[(i + 1) % NSK]['bones'], z), t)
    if z > 1.80:
        return mixw(low, spine_w(z), smooth((z - 1.80) / 0.2))
    return low


# ------------------------------------------------------------------ straw
def stalk(part, a, z0, z1, k, width, segs=5, lean=0.0, flare=0.0, prism=False, out=0.0, wfn=skirt_w):
    u = rng.uniform(0.02, 0.70) if rng.random() > 0.12 else rng.uniform(0.77, 0.95); v = rng.uniform(0, 0.45)
    SPLIT[0] = rng.uniform(0.22, 0.78)
    bend = rng.gauss(0, 0.045); bat = rng.uniform(0.35, 0.75)
    width *= rng.choice((0.6, 0.8, 1.0, 1.0, 1.2, 1.7))
    path = []
    for s in range(segs + 1):
        t = s / segs
        z = lerp(z0, z1, t)
        kk = k + flare * t * t * t + out * t + rng.uniform(-0.012, 0.012)
        aa = a + lean * (t - 0.3) + bend * max(0, 1 - abs(t - bat) / 0.3) / max(0.2, skirt_r(z)) + rng.uniform(-0.01, 0.01) / max(0.2, skirt_r(z))
        path.append(surf(aa, z, kk))
    across = V((math.cos(a), DEPTH * math.sin(a), 0)).normalized()
    out_n = V((math.sin(a), -math.cos(a), 0))
    across = (across + out_n * rng.uniform(-0.7, 0.7)).normalized()
    if prism:
        rad = [width * 0.5 * (1 - 0.45 * i / segs) for i in range(segs + 1)]
        tube(part, path, rad, 3, 'straw', wfn, ref=across, vspan=(v, v + 0.5), uspan=(u, u + 0.03), cap=False)
    else:
        rows = []
        for s, p in enumerate(path):
            w = width * 0.5 * (1 - 0.55 * (s / segs) ** 2)
            rows.append([p - across * w, p + across * w])
        grid(part, rows, 'straw', lambda p, i, j: wfn(p), uvfn=lambda i, j: (u + 0.025 * j, v + 0.5 * i / segs))


def ear(base, d, length, wfn):
    d = V(d).normalized(); a = d.orthogonal().normalized(); b = d.cross(a)
    w = wfn(base)
    fixed = lambda p: w
    n = 9
    for i in range(n):
        t = i / n
        s = (1 if i % 2 else -1)
        ax = a if (i // 2) % 2 == 0 else (a * 0.8 + b * 0.6)
        c = base + d * (length * (0.06 + 0.84 * t)) + ax * s * length * 0.055 * (1 - 0.5 * t)
        g = (d + ax * s * 0.45).normalized()
        L = length * 0.21 * (1 - 0.35 * t); R = L * 0.3
        x = g.orthogonal().normalized(); y = g.cross(x)
        verts = [c - g * L * 0.6, c + x * R, c + y * R, c - x * R, c - y * R, c + g * L * 0.7]
        faces = [(0, 2, 1), (0, 3, 2), (0, 4, 3), (0, 1, 4), (5, 1, 2), (5, 2, 3), (5, 3, 4), (5, 4, 1)]
        u0 = 0.77 + rng.random() * 0.18; v0 = rng.random() * 0.8
        uvs = [[reg('straw', u0 + 0.03 * (k % 2), v0 + 0.05 * (k // 2)) for k in range(3)] for _ in faces]
        PARTS['straw'].add(verts, faces, uvs, [w] * 6)
        if i % 3 == 2 or i == n - 1:      # awns
            tip = c + (d * 1.0 + ax * s * 0.35).normalized() * length * rng.uniform(0.4, 0.7)
            PARTS['straw'].add([c - x * 0.0014, c + x * 0.0014, tip], [(0, 1, 2)], [[reg('straw', 0.8, 0.1), reg('straw', 0.83, 0.1), reg('straw', 0.81, 0.3)]], [w] * 3)


def build_straw():
    st = PARTS['straw']
    # skirt: two ribbon layers and a layer of round stalks
    for count, k0, k1, wd, prism in ((300, 0.80, 0.92, 0.019, False), (460, 0.93, 1.05, 0.013, False), (90, 1.00, 1.10, 0.0105, True)):
        for i in range(count):
            a = 2 * math.pi * (i + rng.uniform(-0.6, 0.6)) / count
            r = rng.random()
            z1 = rng.uniform(0.012, 0.05) if r > 0.16 else rng.uniform(0.08, 0.55)
            k = rng.uniform(k0, k1)
            stalk(st, a, rng.uniform(1.99, 2.04), z1, k, wd * rng.uniform(0.75, 1.25), lean=rng.gauss(0, 0.07),
                  flare=rng.uniform(-0.03, 0.16) if z1 < 0.06 else 0, prism=prism)
    # stray stalks standing out of the sheaf
    for i in range(110):
        a = rng.uniform(0, 2 * math.pi)
        z0 = rng.uniform(0.5, 1.85)
        stalk(st, a, z0, max(0.02, z0 - rng.uniform(0.25, 0.75)), 1.0, 0.006, segs=3, lean=rng.gauss(0, 0.16), out=rng.uniform(0.1, 0.3))
    # loose straw lying out on the ground at the hem
    for i in range(46):
        a = rng.uniform(0, 2 * math.pi)
        stalk(st, a, rng.uniform(0.18, 0.4), 0.014, 0.98, 0.008, segs=3, lean=rng.gauss(0, 0.35), out=rng.uniform(0.1, 0.35))
    for i in range(60):
        a = rng.uniform(0, 2 * math.pi); z0 = rng.uniform(0.25, 1.5)
        u = rng.uniform(0.02, 0.7); da = rng.choice((-1, 1)) * rng.uniform(0.03, 0.12)
        path = [surf(a + da * t, max(0.014, z0 + 0.22 * math.sin(math.pi * t * 0.8) - t * rng.uniform(0.3, 0.8)), 1.06 + 0.3 * t * t) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        rows = []
        for k, q in enumerate(path):
            wd = 0.0075 * math.sin(math.pi * (k + 0.6) / 5.2)
            rows.append([q - V((0, 0, wd)), q + V((0, 0, wd))])
        grid(st, rows, 'straw', lambda p, i, j: skirt_w(p), uvfn=lambda i, j: (u + 0.03 * j, i / 8))
    # the straw inside: whatever opens shows more stalks behind, never a wall or a hole
    for count, k0, k1, wd in ((150, 0.69, 0.76, 0.022), (130, 0.77, 0.84, 0.017)):
        for i in range(count):
            a = rng.uniform(-1.5, 1.5) if i % 3 else rng.uniform(0, 2 * math.pi)
            stalk(st, a, rng.uniform(1.6, 2.0), rng.uniform(0.03, 0.3), rng.uniform(k0, k1), wd * rng.uniform(0.75, 1.3), segs=5, lean=rng.gauss(0, 0.05))
    # bodice: stalks rising from under the ribbon to the chest
    for count, k0, k1, wd in ((180, 0.86, 0.98, 0.0145), (190, 0.98, 1.08, 0.0108)):
        for i in range(count):
            a = 2 * math.pi * (i + rng.uniform(-0.6, 0.6)) / count
            top = rng.uniform(2.34, 2.47) - 0.05 * max(0, -math.cos(a))
            stalk(st, a, rng.uniform(1.98, 2.03), top, rng.uniform(k0, k1), wd * rng.uniform(0.8, 1.2), segs=4, lean=rng.gauss(0, 0.09), wfn=skirt_w)
    # ears: a crown at the chest, a fringe under the ribbon, a few down the skirt
    for i in range(30):
        a = rng.uniform(-1.9, 1.9) if i < 24 else rng.uniform(1.9, 4.4)
        z = rng.uniform(2.13, 2.26)
        p = surf(a, z, 1.04)
        ear(p, (math.sin(a) * 0.22 + rng.gauss(0, 0.1), -math.cos(a) * 0.22, 1), rng.uniform(0.15, 0.21), skirt_w)
    for i in range(26):
        a = (i / 26) * 2 * math.pi + rng.uniform(-0.1, 0.1)
        if abs(math.atan2(math.sin(a), math.cos(a))) < 0.16:
            continue
        z = rng.uniform(1.82, 1.93)
        p = surf(a, z, 1.13)
        ear(p, (math.sin(a) * 0.35 + rng.gauss(0, 0.1), -math.cos(a) * 0.35, -1), rng.uniform(0.12, 0.17), skirt_w)
    for c, zc in ((-0.55, 1.78), (0.6, 1.74), (-1.5, 1.80), (1.55, 1.82)):      # bunches on the hips
        for i in range(6):
            a = c + rng.uniform(-0.22, 0.22); z = zc + rng.uniform(-0.08, 0.06)
            ear(surf(a, z, 1.15), (math.sin(a) * 0.22 + rng.gauss(0, 0.08), -math.cos(a) * 0.22, -1), rng.uniform(0.14, 0.19), skirt_w)
    for i in range(16):
        a = rng.uniform(0, 2 * math.pi); z = rng.uniform(0.45, 1.45)
        ear(surf(a, z, 1.09), (math.sin(a) * 0.3 + rng.gauss(0, 0.2), -math.cos(a) * 0.3, -1), rng.uniform(0.11, 0.15), skirt_w)
    # inner textured sheaf, so the gaps show more straw and not the void
    zs = [2.45, 2.3, 2.12, 2.0, 1.8, 1.55, 1.25, 0.95, 0.65, 0.35, 0.1]
    for k, turn in ((0.80, 0.0), (0.68, 0.37)):
        span = lambda z: 0.3 * smooth((0.72 - z) / 0.35)
        rows = [[surf(span(z) + (2 * math.pi - 2 * span(z)) * j / 48, z, k * (1 + 0.05 * math.sin(j * 5.3 + z * 4 + turn * 9))) for j in range(49)] for z in zs]
        grid(PARTS['inner'], rows, 'inner', lambda p, i, j: skirt_w(p),
             uvfn=lambda i, j: ((j / 48) * 1.0, 1 - i / (len(zs) - 1)))


# ------------------------------------------------------------------ head, neck, torso
HEADTAB0 = [(2.868, .014, .050, .004), (2.884, .040, .072, .020), (2.912, .058, .080, .048), (2.945, .070, .080, .068), (2.975, .077, .082, .082),
           (3.015, .081, .083, .090), (3.055, .083, .088, .094), (3.095, .074, .078, .086), (3.126, .050, .050, .060), (3.146, .010, .010, .012)]
HEADTAB = [(z, w * 0.97, f * 1.0, b * 1.02) for z, w, f, b in HEADTAB0]
HCY = -0.062


def g(x, s):
    return math.exp(-(x / s) ** 2)


def head_point(a, z, lift=0.0):
    z0 = z - DH
    w, f, b = interp(HEADTAB, z0)
    c, s = math.cos(a), math.sin(a)     # a = 0 at the front
    d = f if c > 0 else b
    x = w * math.copysign(abs(s) ** 0.96, s); y = -d * math.copysign(abs(c) ** 0.96, c)
    if c > 0:       # everything only pressed through tight cloth
        nose = g(x, 0.010) * 0.012 * smooth((3.035 - z0) / 0.07) * smooth((z0 - 2.938) / 0.02)
        eyes = -0.0086 * (g(x - 0.030, 0.015) + g(x + 0.030, 0.015)) * g(z0 - 3.012, 0.014)
        lips = g(x, 0.015) * (0.0058 * g(z0 - 2.924, 0.0050) + 0.0046 * g(z0 - 2.911, 0.0045) - 0.0042 * g(z0 - 2.918, 0.0024))
        cheek = 0.0052 * (g(x - 0.038, 0.020) + g(x + 0.038, 0.020)) * g(z0 - 2.966, 0.022)
        y -= nose + eyes + lips + cheek
    n = V((x, y, 0)).normalized()
    return V((x, HCY + y, z)) + n * lift


def build_body():
    so = PARTS['solid']
    upper.bust(sys.modules[__name__])
    # torso (mostly hidden under straw and shawl)
    tab = [(1.72, .10, .07), (1.83, .125, .085), (2.00, .085, .066), (2.16, .10, .078), (2.34, .128, .088), (2.44, .136, .074)]
    zs = [1.72, 1.78, 1.84, 1.92, 2.00, 2.08, 2.16, 2.25, 2.34, 2.41, 2.44]
    rows = []
    for z in zs:
        w, d = interp(tab, z)
        row = []
        for j in range(28):
            a = 2 * math.pi * j / 28
            bone_ridge = 0.007 * g(z - 2.53, 0.014) * max(0, math.cos(a)) + 0.003 * max(0, math.sin(z * 95)) * (2.2 < z < 2.45)
            row.append(V((math.sin(a) * (w + bone_ridge), -math.cos(a) * (d + bone_ridge), z)))
        rows.append(row)
    rows = [[V((0, 0, 1.70))] * 28] + rows + [[V((0, 0, 2.45))] * 28]
    grid(so, rows, 'skin', lambda p, i, j: spine_w(p.z), closed=True, uvfn=lambda i, j: (j / 28, i / (len(rows) - 1) * 0.6))


# ------------------------------------------------------------------ arms, hands, legs, feet
def build_limbs():
    so = PARTS['solid']
    for side, sx in (('L', 1), ('R', -1)):
        sh, el = BONES[f'upper_arm.{side}'][0], BONES[f'forearm.{side}'][0]
        wr = HAND[side]['w']
        up = (el - sh); lo = (wr - el)
        start = sh - up.normalized() * 0.035 + V((-sx * 0.035, 0, 0.0))
        path, rad = [start], [0.040]
        for t, r in ((0.02, .050), (0.16, .043), (0.34, .036), (0.55, .033), (0.75, .030), (0.88, .033), (0.95, .037), (1.0, .039)):
            path.append(sh + up * t); rad.append(r)
        for t, r in ((0.05, .036), (0.11, .035), (0.18, .037), (0.36, .034), (0.55, .029), (0.74, .023), (0.90, .0205), (0.97, .0225), (1.0, .022)):
            path.append(el + lo * t); rad.append(r)
        L1 = up.length; L2 = lo.length

        def arm_w(p, side=side, sh=sh, el=el, wr=wr, up=up.normalized(), lo=lo.normalized(), L1=L1, L2=L2):
            s1 = (p - sh).dot(up); s2 = (p - el).dot(lo)
            if s2 < -0.02 and s1 < L1 - 0.12:
                t = smooth((s1 + 0.04) / 0.14)
                return {f'shoulder.{side}': 1 - t, f'upper_arm.{side}': t}
            if s2 < L2 - 0.05:
                t = smooth((s2 + 0.11) / 0.22)
                return {f'upper_arm.{side}': 1 - t, f'forearm.{side}': t}
            t = smooth((s2 - (L2 - 0.05)) / 0.08)
            return {f'forearm.{side}': 1 - t, f'hand.{side}': t}
        rad = [r * 1.16 for r in rad]
        first = len(so.v)
        tube(so, path, rad, 18, 'skin', arm_w, ref=(0, 1, 0), vspan=(0, 0.92), cap=False, squash=0.88)
        lon = lo.normalized(); e1 = HAND[side]['n'] - lon * HAND[side]['n'].dot(lon); e1.normalize(); e2 = lon.cross(e1)
        for i in range(first, len(so.v)):
            p = so.v[i]; s_ = (p - el).dot(lon) / L2
            if not -0.06 < s_ < 1.0:
                continue
            r = p - (el + lon * s_ * L2); a_ = math.atan2(r.dot(e2), r.dot(e1))
            back = g(a_, 1.1)
            hh = 0.0042 * sum(g(math.sin((a_ - c_) / 2), 0.10) for c_ in (-0.55, 0.05, 0.6)) * smooth((s_ - 0.45) / 0.35) * back
            hh += 0.0030 * g(math.sin((a_ - 0.7 - 1.3 * math.sin(s_ * 5.0)) / 2), 0.09) * smooth(s_ / 0.2) * smooth((0.9 - s_) / 0.3)
            hh += 0.0050 * g(s_ - 0.01, 0.05) * g(math.sin((a_ - math.pi) / 2), 0.25)        # elbow
            hh += 0.0035 * g(s_ - 0.94, 0.03) * g(math.sin((abs(a_) - 1.57) / 2), 0.2)         # wrist bones
            so.v[i] = p + r.normalized() * (hh - 0.0015 * back * smooth((s_ - 0.5) / 0.3))
        hand(side)
        leg(side, sx)


def hand(side):
    upper.add_hand(sys.modules[__name__], side)


def leg(side, sx):
    so = PARTS['solid']
    hip, knee = BONES[f'thigh.{side}'][0], BONES[f'shin.{side}'][0]
    ank = BONES[f'foot.{side}'][0]
    path, rad = [], []
    for t, r in ((0.0, .075), (0.25, .060), (0.5, .048), (0.78, .040), (0.93, .046), (1.0, .048)):
        path.append(hip.lerp(knee, t)); rad.append(r)
    for t, r in ((0.08, .042), (0.24, .045), (0.45, .036), (0.7, .026), (0.9, .022), (1.0, .028), (1.04, .024)):
        path.append(knee.lerp(ank, t)); rad.append(r)

    def lw(p):
        if p.z > knee.z + 0.07:
            return {f'thigh.{side}': 1.0}
        if p.z > knee.z - 0.07:
            t = smooth((knee.z + 0.07 - p.z) / 0.14); return {f'thigh.{side}': 1 - t, f'shin.{side}': t}
        t = smooth((0.15 - p.z) / 0.08); return {f'shin.{side}': 1 - t, f'foot.{side}': t}
    tube(so, path, rad, 14, 'skin', lw, ref=(1, 0, 0), vspan=(0, 0.8), cap=False)

    def footw(p):
        t = smooth((-p.y - 0.135) / 0.05); return {f'foot.{side}': 1 - t, f'toe.{side}': t}
    x = ank.x
    spec = [(0.070, .014, .030, .040), (0.055, .028, .012, .085), (0.020, .032, .006, .120), (-0.030, .030, .008, .105), (-0.085, .034, .004, .072), (-0.140, .044, .002, .048), (-0.175, .044, .002, .038), (-0.190, .030, .006, .026)]
    rows = []
    for y, hw, z0, z1 in spec:
        rows.append([V((x + math.cos(2 * math.pi * j / 14) * hw, y, (z0 + z1) / 2 + math.sin(2 * math.pi * j / 14) * (z1 - z0) / 2)) for j in range(14)])
    rows = [[V((x, 0.074, 0.035))] * 14] + rows + [[V((x, -0.192, 0.016))] * 14]
    grid(so, rows, 'skin', lambda p, i, j: footw(p), closed=True, uvfn=lambda i, j: (j / 14, 0.55 + 0.25 * i / 9))
    for k, (ox, ln) in enumerate(((-0.030, 0.095), (-0.010, 0.085), (0.010, 0.072), (0.029, 0.058))):
        tx = x + ox * (1 if sx > 0 else 1)
        base = V((tx, -0.168, 0.026))
        tube(so, [base, base + V((0, -ln * 0.4, 0.006)), base + V((0, -ln * 0.75, -0.002)), base + V((0, -ln, -0.014))], [.0125, .0108, .0095, .0045], 7, 'skin', footw, vspan=(0.85, 1.0), cap=True)


# ------------------------------------------------------------------ veil
VEIL = [(3.237, -.060, .012, .012, .012, 180), (3.227, -.062, .046, .050, .050, 180), (3.203, -.064, .080, .090, .092, 150), (3.150, -.064, .104, .120, .116, 132),
        (3.045, -.058, .112, .130, .112, 121), (2.945, -.045, .120, .140, .11, 118), (2.82, -.015, .150, .150, .11, 116), (2.68, 0.0, .24, .175, .11, 115),
        (2.56, 0.01, .355, .195, .12, 108), (2.34, 0.02, .405, .225, .14, 92), (2.05, 0.02, .385, .205, .16, 80), (1.70, 0.02, .355, .235, .18, 74),
        (1.35, 0.02, .340, .285, .18, 70), (1.05, 0.02, .325, .310, .18, 66)]
VCOLS = [-1, -0.5, 0, 0.5, 1]
VZ = [2.54, 2.26, 1.98, 1.70, 1.42, 1.14]


def spline(tab, z):
    n = len(tab)
    if z <= tab[0][0]:
        return tab[0][1:]
    for i in range(n - 1):
        p1, p2 = tab[i], tab[i + 1]
        if z <= p2[0]:
            p0, p3 = tab[max(i - 1, 0)], tab[min(i + 2, n - 1)]
            h = p2[0] - p1[0]; t = (z - p1[0]) / h
            out = []
            for k in range(1, len(p1)):
                m1 = (p2[k] - p0[k]) / (p2[0] - p0[0]) * h; m2 = (p3[k] - p1[k]) / (p3[0] - p1[0]) * h
                t2, t3 = t * t, t * t * t
                out.append(p1[k] * (2 * t3 - 3 * t2 + 1) + m1 * (t3 - 2 * t2 + t) + p2[k] * (-2 * t3 + 3 * t2) + m2 * (t3 - t2))
            return tuple(out)
    return tab[-1][1:]


def veil_point(s, z):
    tab = sorted(VEIL)
    cy, rx, rb, rf, A = spline(tab, max(1.05, z))
    hk = 1 + 0.08 * smooth((z - 2.86) / 0.08)
    rx *= hk; rf *= hk; rb *= hk
    if z > 3.1:
        z += (z - 3.1) * 0.16
    a = s * math.radians(A)       # 0 = straight back
    amp = 0.26 * smooth((2.9 - z) / 0.6)
    fold = 1 + amp * (math.sin(a * 7.0 + z * 2.6 + math.sin(a * 2.3) * 2) * 0.7 + math.sin(a * 15 - z * 4.0) * 0.32) + 0.03 * math.sin(z * 17 + a * 3) * smooth((2.9 - z) / 0.3)
    c = math.cos(a)
    p = V((rx * math.sin(a) * fold, cy + (rb if c > 0 else rf) * c * fold, z))
    if z <= 1.06:      # hem: longest in the middle of the back
        p.z -= 0.16 * (1 - abs(s)) + 0.09 * math.sin(s * 9.0) + 0.05 * math.sin(s * 23.0)
    return p


def build_veil():
    zs = []
    for (z0, *_), (z1, *_) in zip(VEIL, VEIL[1:]):
        n = max(3 if z0 > 3.0 else 1, int(math.ceil((z0 - z1) / 0.055)))
        zs += [lerp(z0, z1, i / n) for i in range(n)]
    zs.append(1.05)
    NC = 56
    rows = [[veil_point(-1 + 2 * j / NC, z) for j in range(NC + 1)] for z in zs]
    for i in range(5):
        chain(f'veil{i}', [veil_point(VCOLS[i], z) for z in VZ], 'spine3',
              stiff=[1, 0.09, 0.045, 0.03, 0.022, 0.018], follow=0.985, damp=0.10, grav=3.4, wind=1.3, rad=0.035, bend=0.09, drape=1, ripple=13.0, reach=0.55)
    names = {i: [f'veil{i}_{j}' for j in range(5)] for i in range(5)}

    def w(p, i, j):
        z = zs[i]; s = -1 + 2 * j / NC
        if z > 2.98:
            return {'head': 1.0}
        if z > 2.84:
            t = smooth((2.98 - z) / 0.14); return {'head': 1 - t, 'neck2': t}
        if z > 2.66:
            t = smooth((2.84 - z) / 0.18); return {'neck2': 1 - t, 'spine3': t}
        f = (s + 1) / 2 * 4; c = min(3, int(f)); u = f - c
        low = mixw(along(VZ, names[c], z), along(VZ, names[c + 1], z), u)
        return mixw({'spine3': 1.0}, low, smooth((2.66 - z) / 0.25))
    grid(PARTS['cloth'], rows, 'linen', w, uvfn=lambda i, j: (j / NC, 1 - i / (len(rows) - 1)), flip=True)


# ------------------------------------------------------------------ shawl: draped with Blender's cloth solver
NS, NR = 72, 12


def shawl_rest():
    rows = []
    for i in range(NR + 1):
        t = i / NR
        row = []
        for j in range(NS):
            a = 2 * math.pi * j / NS           # 0 = front
            outer = 0.50 + 0.10 * max(0, -math.cos(a)) + 0.08 * max(0, math.cos(a)) ** 6 - 0.02 * abs(math.sin(a)) + 0.025 * math.sin(a * 3 + 1.3)
            open_v = max(0, math.cos(a)) ** 3
            r = lerp(0.066 + 0.055 * open_v, outer, t)
            row.append(V((math.sin(a) * r, -0.015 - math.cos(a) * r * 0.9, 2.650 - 0.10 * open_v * (1 - t) - 0.02 * t + 0.016 * math.sin(a * 13 + t * 3) * t + 0.01 * math.sin(a * 7) * t)))
        rows.append(row)
    return rows


def proxy_collider():
    """neck, shoulders, chest and upper arms as one collision mesh"""
    bm = bmesh.new()

    def ball(p, r):
        m = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)
        bmesh.ops.translate(bm, verts=m['verts'], vec=p)
    for z, rx in ((2.64, .06), (2.57, .07), (2.50, .10), (2.40, .14), (2.30, .15), (2.20, .14)):
        for x in (-rx * 0.6, 0, rx * 0.6):
            ball(V((x, 0, z)), rx * 0.66 if z < 2.45 else rx * 0.55)
    for side, sx in (('L', 1), ('R', -1)):
        sh, el = BONES[f'upper_arm.{side}'][0], BONES[f'forearm.{side}'][0]
        for i in range(8):
            ball(sh.lerp(el, i / 9), 0.062)
        for i in range(5):
            ball(V((sx * 0.03, 0, 2.535)).lerp(sh, i / 4), 0.068)
    me = bpy.data.meshes.new('col'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('col', me); bpy.context.collection.objects.link(ob)
    ob.modifiers.new('c', 'COLLISION')
    ob.collision.thickness_outer = 0.008; ob.collision.cloth_friction = 12
    return ob


def cloth_sim(rows, pins, colliders, closed, frames=60, bend=0.2):
    """rows of points -> draped rows. pins = set of (i, j) held in place."""
    nr, nc = len(rows), len(rows[0])
    cols = nc if closed else nc - 1
    verts = [p for r in rows for p in r]
    faces = [(i * nc + j, (i + 1) * nc + j, (i + 1) * nc + (j + 1) % nc, i * nc + (j + 1) % nc) for i in range(nr - 1) for j in range(cols)]
    me = bpy.data.meshes.new('cl'); me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new('cl', me); bpy.context.collection.objects.link(ob)
    pin = ob.vertex_groups.new(name='pin'); pin.add([i * nc + j for i, j in pins], 1.0, 'REPLACE')
    m = ob.modifiers.new('cl', 'CLOTH')
    cs = m.settings
    cs.quality = 8; cs.mass = 0.12; cs.tension_stiffness = 14; cs.compression_stiffness = 3; cs.shear_stiffness = 3; cs.bending_stiffness = bend
    cs.vertex_group_mass = 'pin'; cs.air_damping = 3
    m.collision_settings.collision_quality = 4; m.collision_settings.distance_min = 0.007
    m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = 0.005
    sc = bpy.context.scene
    sc.frame_start = 1; sc.frame_end = frames
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    pts = [v.co.copy() for v in ev.data.vertices]
    bpy.data.objects.remove(ob)
    sc.frame_set(1)
    return [[pts[i * nc + j] for j in range(nc)] for i in range(nr)]


WRAP = [(2.262, .385, .232, .205), (2.34, .390, .232, .195), (2.42, .368, .205, .175), (2.50, .322, .160, .145),
        (2.57, .245, .138, .122), (2.63, .150, .108, .098), (2.685, .072, .064, .068), (2.718, .050, .046, .054)]


def wrap_point(a, t, lift=0.0):
    """a: 0 = front; t: 0 = neck, 1 = hem"""
    front = max(0, math.cos(a)); back = max(0, -math.cos(a))
    hem = 2.325 - 0.035 * front ** 6 - 0.10 * back ** 2 + 0.018 * math.sin(a * 2 + 0.7)
    top = 2.718 - 0.04 * front ** 5             # snug round the root of the neck
    z = lerp(top, hem, t)
    rx, rf, rb = interp(WRAP, z)
    c, s = math.cos(a), math.sin(a)
    ry = rf if c > 0 else rb
    # a few broad folds swept from one shoulder down across the chest, uneven in depth
    ph = (t * 2.3 + 0.85 * s * front + 0.22 * math.sin(a * 2 + 2.0)) * math.pi * 2
    crease = math.sin(ph) + 0.35 * math.sin(2 * ph + 0.9)
    deep = (0.6 + 0.4 * math.sin(a * 3 + t * 4)) * smooth(t / 0.22) * (1 - 0.45 * t * t)
    fold = 0.020 * crease * deep + 0.004 * math.sin(a * 17 + t * 3) * t * t + 0.014 * g(t - 0.42 - 0.22 * s, 0.05) * front
    e = 0.82
    return V(((rx + fold + lift) * math.copysign(abs(s) ** e, s), -0.012 - (ry + fold + lift) * math.copysign(abs(c) ** e, c), z + 0.014 * math.cos(ph) * deep))


def build_shawl():
    upper.shawl(sys.modules[__name__])


# ------------------------------------------------------------------ ribbon
def build_ribbon():
    so = PARTS['solid']
    rows = [[surf(2 * math.pi * j / 48, z, k) for j in range(48)] for z, k in ((1.995, 1.12), (2.003, 1.18), (2.022, 1.15), (2.041, 1.18), (2.05, 1.12))]
    grid(so, rows, 'ribbon', lambda p, i, j: spine_w(p.z), closed=True, uvfn=lambda i, j: (i / 4, j / 48))
    front = surf(0, 2.02, 1.22)

    def band(path, width, wfn, ref=(1, 0, 0), notch=False):
        rows = []
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            a = V(ref); a = (a - d * a.dot(d)).normalized()
            nn = d.cross(a).normalized()
            w = width(i / (len(path) - 1)) / 2
            row = [p - a * w, p - a * w * 0.33 + nn * 0.004, p + a * w * 0.33 - nn * 0.003, p + a * w]
            if notch and i == len(path) - 1:
                row[0] += d * 0.035; row[3] += d * 0.035
            rows.append(row)
        grid(so, rows, 'ribbon', lambda p, i, j: wfn(p), uvfn=lambda i, j: (j / 3, i / (len(path) - 1)))
    for s in (-1, 1):
        loop = []
        for k in range(15):
            t = k / 14; a = 2 * math.pi * t
            loop.append(front + V((s * 0.105 * math.sin(math.pi * t), -0.025 * math.sin(math.pi * t), 0.040 * math.sin(a) - 0.045 * math.sin(math.pi * t))))
        band(loop, lambda t: 0.018 + 0.018 * math.sin(math.pi * t), lambda p: {'spine1': 1.0}, ref=(0, 0, 1))
    tube(so, [front + V((-0.028, -0.005, 0)), front + V((0, -0.018, 0)), front + V((0.028, -0.005, 0))], [0.016, 0.022, 0.016], 8, 'ribbon', lambda p: {'spine1': 1.0})
    for i, (s, bottom) in enumerate(((-1, 1.34), (1, 1.43))):
        zs = [2.0 - (2.0 - bottom) * k / 4 for k in range(5)]
        pts = [V((s * (0.022 + 0.055 * (k / 4)), -skirt_r(z) * DEPTH * 1.17 - 0.012, z)) for k, z in enumerate(zs)]
        chain(f'ribbon{i}', pts, 'spine1', stiff=[1, 0.012, 0.006, 0.004, 0.003], follow=0.97, damp=0.07, grav=6.0, wind=0.9, rad=0.02, drape=2, ripple=1.5)
        names = [f'ribbon{i}_{j}' for j in range(4)]
        path = []
        for k in range(17):
            f = k / 4; j = min(3, int(f)); u = f - j
            path.append(pts[j].lerp(pts[j + 1], u) + V((0.008 * math.sin(k * 0.9 + i), 0, 0)))
        band(path, lambda t: 0.028 + 0.012 * t, lambda p, names=names, zs=zs: along(zs, names, p.z, 0.08), notch=True)


# ------------------------------------------------------------------ the scythe
def build_scythe():
    """built upright in staff space (z along the staff, 0 at the grip, long horn towards +x), then moved into the right hand"""
    ax = STAFF_AXIS.normalized()
    xx = V((0, 0, 1)); xx = (xx - ax * xx.dot(ax)).normalized()
    yy = ax.cross(xx).normalized()

    def M(p):
        return GRIP_R + xx * p[0] + yy * p[1] + ax * p[2]
    W = lambda p: {'scythe': 1.0}
    BOT, TOP = -2.08, 1.20
    pts, rad = [], []
    n = 44
    for i in range(n + 1):
        z = lerp(BOT, TOP, i / n)
        k = smooth(abs(z) / 0.22)      # straight where she holds it
        x = k * 0.55 * (0.026 * math.sin(z * 4.3 + 0.6) + 0.006 * math.sin(z * 9.0) + 0.012 * math.sin(z * 2.0 + 2))
        y = k * 0.55 * (0.014 * math.sin(z * 6.1 + 1.9))
        knot = 1 + 0.45 * max(0, math.sin(z * 9.3 + 1.0)) ** 12
        pts.append(M((x, y, z))); rad.append((0.0225 + 0.006 * (z - BOT) / 3.2) * knot * (1.35 if i >= n - 1 else 1))
    tube(PARTS['solid'], pts, rad, 10, 'wood', W, ref=xx, vspan=(0, 1), uspan=(0, 1))
    topx = pts[-1]
    head = M((0.0, 0, TOP - 0.035))
    for z0 in (-0.085, -0.045, -0.005):
        ring = [head + ax * z0 + (xx * math.cos(a) + yy * math.sin(a)) * 0.039 for a in [2 * math.pi * k / 12 for k in range(13)]]
        tube(PARTS['metal'], ring, [0.008] * 13, 6, 'metal', W, ref=ax, cap=False)

    def blade(length, drop, rise, width, sign):
        n = 22
        rows = []
        for i in range(n + 1):
            t = i / n
            x = sign * length * (t * (1.0 if sign > 0 else 0.96))
            z = TOP - 0.035 + rise * math.sin(math.pi * min(1, t * 1.15)) * (1 - t * 0.3) - drop * t ** 2.1
            x2 = min(1.0, t + 0.04)
            z2 = TOP - 0.035 + rise * math.sin(math.pi * min(1, x2 * 1.15)) * (1 - x2 * 0.3) - drop * x2 ** 2.1
            d = V((sign * length * (x2 - t + 1e-4), 0, z2 - z)).normalized()
            nrm = V((-d.z, 0, d.x)) * sign        # towards the spine of the blade
            w = width * (1 - t ** 1.8) + 0.004
            th = 0.011 * (1 - t * 0.85)
            c = V((x, 0, z))
            sp, ed = c + nrm * w * 0.42, c - nrm * w * 0.58
            rows.append([M(sp + V((0, th, 0))), M(c + V((0, th * 0.7, 0))), M(ed), M(c - V((0, th * 0.7, 0))), M(sp - V((0, th, 0)))])
        us = [0.5, 0.3, 0.05, 0.3, 0.5]
        grid(PARTS['metal'], rows, 'metal', lambda p, i, j: {'scythe': 1.0}, closed=True, uvfn=lambda i, j: (us[j % 5], i / n), flip=sign < 0)
    blade(0.68, 0.19, 0.075, 0.130, 1)
    blade(0.44, 0.31, 0.060, 0.110, -1)
    tube(PARTS['metal'], [M((-0.07, 0, TOP - 0.035)), M((0, 0, TOP - 0.028)), M((0.09, 0, TOP - 0.03))], [0.028, 0.040, 0.026], 8, 'metal', W, ref=ax)
    return dict(bot=BOT, top=TOP, x=xx, y=yy, ax=ax)


# ------------------------------------------------------------------ assemble
def images(out):
    col, nrm = tex.build()
    imgs = []
    for name, arr, cs in (('wife_base', col, 'sRGB'), ('wife_normal', nrm, 'Non-Color')):
        im = bpy.data.images.new(name, tex.S, tex.S, alpha=True)
        im.colorspace_settings.name = cs
        im.pixels.foreach_set(arr.astype(np.float32).ravel())
        im.filepath_raw = os.path.join(out, name + '.png'); im.file_format = 'PNG'; im.save()
        im.pack()
        imgs.append(im)
    return imgs


def material(name, base, nrm, rough, metal=0.0, alpha=None, emit=0.0, opacity=1.0, nstr=1.0):
    m = bpy.data.materials.new('wife_' + name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = base
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstr
    nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if alpha == 'clip':
        rn = nt.nodes.new('ShaderNodeMath'); rn.operation = 'ROUND'
        nt.links.new(t.outputs['Alpha'], rn.inputs[0]); nt.links.new(rn.outputs[0], b.inputs['Alpha'])
    elif alpha == 'blend':
        mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = opacity
        nt.links.new(t.outputs['Alpha'], mu.inputs[0]); nt.links.new(mu.outputs[0], b.inputs['Alpha'])
        m.surface_render_method = 'BLENDED'
    if emit:
        b.inputs['Emission Color'].default_value = (1.0, 0.93, 0.80, 1) if name == 'linen' else (1.0, 0.72, 0.38, 1)
        b.inputs['Emission Strength'].default_value = emit
    m.use_backface_culling = False
    return m


def build(out):
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    build_shawl(); build_body(); build_limbs(); build_straw(); build_veil(); build_ribbon()
    scythe = build_scythe()
    base, nrm = images(out)
    mats = dict(solid=material('skin_cloth', base, nrm, 0.74, nstr=0.8),
                straw=material('straw', base, nrm, 0.5, nstr=0.6),
                inner=material('straw_inner', base, nrm, 0.7, alpha='clip'),
                cloth=material('linen', base, nrm, 0.88, alpha='blend', emit=0.13, opacity=0.68, nstr=0.6),
                metal=material('iron', base, nrm, 0.42, metal=0.85))
    arm = bpy.data.armatures.new('wife_skel')
    rig = bpy.data.objects.new('wife_rig', arm); bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (h, t, par) in BONES.items():
        eb = arm.edit_bones.new(name); eb.head = h; eb.tail = t
        d = (t - h).normalized()
        eb.align_roll(V((0, -1, 0)) if abs(d.y) < 0.8 else V((0, 0, 1)))
        if par:
            eb.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    objs, stats = [], {}
    for key, part in PARTS.items():
        me = bpy.data.meshes.new('wife_' + key)
        me.from_pydata(part.v, [], part.f)
        uvl = me.uv_layers.new(name='UVMap')
        k = 0
        for f in part.uv:
            for uv in f:
                uvl.data[k].uv = uv; k += 1
        me.materials.append(mats[key])
        for p in me.polygons:
            p.use_smooth = True
        ob = bpy.data.objects.new('wife_' + key, me); bpy.context.collection.objects.link(ob)
        groups = {}
        for i, w in enumerate(part.w):
            top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
            tot = sum(v for _, v in top) or 1
            for n, v in top:
                if v / tot < 0.004:
                    continue
                if n not in groups:
                    groups[n] = ob.vertex_groups.new(name=n)
                groups[n].add([i], v / tot, 'REPLACE')
        mod = ob.modifiers.new('rig', 'ARMATURE'); mod.object = rig
        ob.parent = rig
        objs.append(ob); stats[key] = part.tris
    stats['total'] = sum(stats.values())
    print('TRIS', stats, 'BONES', len(BONES))
    return rig, objs, scythe, stats
