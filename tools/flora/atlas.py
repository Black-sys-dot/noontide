"""Atlases: birch leaf sprays + eye knots, birch bark (white + rough base), wheat parts. Leaves, twigs and grains are modelled, then rendered
orthographically with emission passes (albedo, alpha, card-space normal, translucency). Usage: blender -b --python atlas.py -- <out_dir>"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403

# tile rects in atlas pixels (x, y from the top, w, h); the same numbers are used by trees.py
LEAF_W, LEAF_H = 2048, 1536
STRANDS = [(i * 256, 0, 256, 1024) for i in range(7)]
EYES = [(1792, 0, 256, 256), (1792, 256, 256, 256)]
CLUSTERS = [(i * 512, 1024, 512, 512) for i in range(4)]
WHEAT_W, WHEAT_H = 1024, 640
EARS = [(i * 144, 0, 144, 640) for i in range(5)]
LEAVES = [(720 + i * 72, 0, 72, 640) for i in range(3)]
STEMS = [(936, 0, 40, 640), (976, 0, 40, 640)]

# art bible: sparse yellow-green to pale gold, well under the King's saffron (#E8B923)
GOLD = [(208, 196, 106), (224, 208, 128), (188, 182, 96), (236, 220, 156), (172, 168, 90), (228, 204, 118)]
GREENGREY = [(146, 154, 92), (130, 142, 96), (166, 170, 112)]
OLDLEAF = [(172, 146, 88), (150, 130, 80)]
TWIG = (64, 47, 34)


class Pix:
    """geometry in tile-pixel units on the XZ plane (x right, z up), y toward -camera"""

    def __init__(self):
        self.m = Mesh()

    def poly(self, pts, ns, cols, thick):
        ids = [self.m.v(p, n, (0, 0), (c[0], c[1], c[2], 1), (thick, 0)) for p, n, c in zip(pts, ns, cols)]
        for k in range(1, len(ids) - 1):
            self.m.tri.append((ids[0], ids[k], ids[k + 1]))


def P(x, z, y=0.0):
    return np.array([x, y, z], float)


def leaf(px, r, base, ang, length, colr, pitch, roll, depth, thick=1.0):
    """birch leaf: ovate-triangular, serrated, folded along the midrib, short petiole"""
    d = np.array([math.sin(ang), 0.0, math.cos(ang)])
    s = np.array([d[2], 0.0, -d[0]])
    f = np.array([0.0, -1.0, 0.0])  # towards the camera
    d = norm(d * math.cos(pitch) + f * math.sin(pitch))
    s = norm(s * math.cos(roll) + f * math.sin(roll))
    nrm = norm(np.cross(d, s))
    if nrm[1] > 0:
        nrm = -nrm
    start = np.asarray(base, float) + d * length * 0.24
    stem_tube(px, [base, start], [length * 0.028, length * 0.022], srgb_lin((120, 92, 40)), 0.6)
    W = length * r.uniform(0.34, 0.42)
    prof = [(0.0, 0.05), (0.07, 0.55), (0.2, 0.96), (0.3, 1.0), (0.38, 0.86), (0.46, 0.9), (0.56, 0.68), (0.64, 0.7), (0.74, 0.43), (0.83, 0.38), (0.92, 0.12), (1.0, 0.0)]
    fold = r.uniform(0.2, 0.45)
    lin = srgb_lin(colr)
    for side in (-1, 1):
        mid = [start + d * length * t for t, _ in prof]
        edge = [start + d * length * t + s * side * W * w + f * W * w * fold for t, w in prof]
        en = norm(nrm - s * side * fold * 0.9)
        for i in range(len(prof) - 1):
            k = 0.86 + 0.24 * prof[i][0]
            mc = np.clip(lin * 1.25 + 0.02, 0, 1)
            ec = lin * k * (0.92 if side < 0 else 1.06)
            px.poly([mid[i] + f * depth, edge[i] + f * depth, edge[i + 1] + f * depth, mid[i + 1] + f * depth],
                    [norm(nrm + d * 0.1), en, en, norm(nrm + d * 0.1)], [mc, ec, ec, mc], thick)


def stem_tube(px, pts, radii, lin, thick=0.0, col2=None):
    pts = [np.asarray(p, float) for p in pts]
    base = len(px.m.p)
    tube(px.m, pts, radii, 6, col=lambda i: lin if col2 is None else lerp(lin, col2, i / max(len(pts) - 1, 1)))
    for i in range(base, len(px.m.p)):
        px.m.uv1[i] = (thick, 0)
        px.m.c[i] = (*px.m.c[i][:3], 1)


def pick_leaf(r):
    u = r.random()
    pal = GREENGREY if u < 0.09 else OLDLEAF if u < 0.14 else GOLD
    c = np.array(pal[r.integers(len(pal))], float)
    return np.clip(c * r.uniform(0.86, 1.1), 0, 255)


def curve(p0, p1, bow, n, r, jit=0.0):
    out = []
    for i in range(n + 1):
        t = i / n
        p = lerp(p0, p1, t) + P(math.sin(t * math.pi) * bow, 0)
        if 0 < i < n:
            p = p + P(r.uniform(-jit, jit), r.uniform(-jit, jit))
        out.append(p)
    return out


def along(pts, t):
    k = t * (len(pts) - 1)
    i = min(int(k), len(pts) - 2)
    return lerp(pts[i], pts[i + 1], k - i)


def strand_tile(px, r, x0, y0, w, h, variant):
    """a weeping spray hanging from the top centre: main whip + side whips, small leaves all along"""
    cx, top, bot = x0 + w / 2, -y0 - 6, -y0 - h + 30
    main = curve(P(cx + r.uniform(-12, 12), top), P(cx + r.uniform(-45, 45), bot + r.uniform(0, 90)), r.uniform(-34, 34), 14, r, 5)
    whips = [(main, 1.0)]
    for k in range(3 + variant % 3):
        t = r.uniform(0.02, 0.6)
        a = along(main, t)
        side = -1 if k % 2 else 1
        end = a + P(side * r.uniform(40, 100), -r.uniform(220, 520))
        end[2] = max(end[2], bot)
        end[0] = min(max(end[0], x0 + 34), x0 + w - 34)
        whips.append((curve(a, end, side * r.uniform(10, 45), 9, r, 4), 0.6))
    for pts, k in whips:
        stem_tube(px, pts, [lerp(3.6 * k, 0.9, i / (len(pts) - 1)) for i in range(len(pts))], srgb_lin(TWIG))
        nl = int((35 if k == 1.0 else 20) * r.uniform(0.85, 1.15))
        for i in range(nl):
            t = min((i + r.uniform(0, 1)) / nl * 1.02 + 0.02, 1.0)
            a = along(pts, t)
            side = 1 if i % 2 else -1
            length = r.uniform(40, 60) * (1.0 - 0.2 * t)
            ang = math.pi + side * r.uniform(0.25, 1.35)
            room = min(a[0] - x0, x0 + w - a[0]) - 6
            length = min(length, max(room * 1.25, 24))
            leaf(px, r, a, ang, length, pick_leaf(r), r.uniform(-0.6, 0.6), r.uniform(-0.8, 0.8), r.uniform(-14, 14))


def cluster_tile(px, r, x0, y0, w, h):
    """an airy crown clump: twigs radiating from the lower centre, drooping at the ends, ragged outline"""
    c = P(x0 + w / 2, -y0 - h * 0.56)
    for k in range(13):
        a = k / 13 * math.tau + r.uniform(-0.25, 0.25)
        L = r.uniform(0.24, 0.4) * w
        end = c + P(math.sin(a) * L, math.cos(a) * L * 0.8 - r.uniform(10, 55))
        pts = curve(c, end, 0, 6, r, 8)
        for i, p in enumerate(pts):
            p[2] += math.sin(i / 6 * math.pi) * 26
        stem_tube(px, pts, [lerp(3.2, 0.8, i / 6) for i in range(7)], srgb_lin(TWIG))
        for i in range(17):
            t = r.uniform(0.18, 1.0)
            a0 = along(pts, t)
            length = r.uniform(30, 48)
            ang = math.pi + r.uniform(-1.7, 1.7)
            tipz = a0[2] + math.cos(ang) * length * 1.3
            if tipz < -y0 - h + 12:
                continue
            leaf(px, r, a0, ang, length, pick_leaf(r), r.uniform(-0.7, 0.7), r.uniform(-0.8, 0.8), r.uniform(-18, 18))


def eye_tile(px, r, x0, y0, w, h):
    """a branch scar that happens to look like an eye: ragged off-centre knot, broken bark folds, horizontal fissures; no outline, no highlight"""
    cx, cz = x0 + w / 2, -y0 - h / 2

    def blob(ax, az, colr, y, ox=0.0, oz=0.0, rag=0.2, n=40, bend=0.0, skew=0.0):
        pts, ns, cols = [], [], []
        ph = r.uniform(0, 7, 3)
        for i in range(n):
            a = i / n * math.tau
            ca, sa = math.cos(a), math.sin(a)
            k = 1 + rag * (0.6 * math.sin(a * 3 + ph[0]) + 0.5 * math.sin(a * 7 + ph[1]) * 0.6 + 0.7 * r.uniform(-1, 1) * 0.6)
            x = math.copysign(abs(ca) ** 1.25, ca) * ax * k * (1 + skew * ca)
            z = sa * az * k * (1 - 0.3 * abs(ca)) + bend * (x / max(ax, 1)) ** 2
            px_, pz = min(max(ox + x, -w / 2 + 3), w / 2 - 3), min(max(oz + z, -h / 2 + 3), h / 2 - 3)
            pts.append(P(cx + px_, cz + pz, -y))
            ns.append(norm((ca * 0.5, -1.0, sa * 0.6)))
            cols.append(srgb_lin(np.clip(np.array(colr) * r.uniform(0.8, 1.2), 0, 255)))
        px.poly(pts, ns, cols, 0.0)

    def arc(x0_, x1_, z0, z1, rise, thick, colr, y, rag=0.45):
        """a bark fold: a tapered ragged strip (quads, so a curved fold stays a fold), here and there broken"""
        n = 16
        prev = None
        for i in range(n + 1):
            t = i / n
            x = lerp(x0_, x1_, t)
            z = lerp(z0, z1, t) + rise * math.sin(t * math.pi) + r.uniform(-2, 2)
            th = thick * (0.15 + 0.85 * math.sin(math.pi * min(max(t, 0.04), 0.96)) ** 0.7) * (1 + rag * r.uniform(-1, 1))
            cur = [P(cx + x, cz + z + th, -y), P(cx + x, cz + z - th, -y)]
            if prev and r.random() > 0.07:
                c = srgb_lin(np.clip(np.array(colr) * r.uniform(0.75, 1.25), 0, 255))
                px.poly([prev[1], cur[1], cur[0], prev[0]], [norm((0, -1, -0.5)), norm((0, -1, -0.5)), norm((0, -1, 0.6)), norm((0, -1, 0.6))], [c] * 4, 0.0)
            prev = cur

    lean = r.uniform(-12, 12)
    drop = r.uniform(-4, 4)
    # the knot: a small ragged dark heart, off centre, pale bark left around it
    blob(r.uniform(25, 33), r.uniform(17, 22), (58, 50, 42), 3, lean, drop, 0.3)
    blob(r.uniform(12, 17), r.uniform(10, 14), (30, 26, 22), 4, lean + r.uniform(-6, 6), drop + r.uniform(-3, 3), 0.25)
    for _ in range(4):
        blob(r.uniform(4, 10), r.uniform(2, 5), (92, 82, 68), 5, lean + r.uniform(-32, 32), drop + r.uniform(-18, 18), 0.4, n=14)
    # two folds curl over and under it and do not quite meet
    up = r.uniform(30, 40)
    arc(-r.uniform(70, 96), r.uniform(58, 92), r.uniform(-4, 8), r.uniform(-6, 6), up, r.uniform(8, 12), (52, 44, 36), 2)
    arc(-r.uniform(40, 66), r.uniform(50, 80), -r.uniform(8, 16), -r.uniform(2, 12), -r.uniform(16, 24), r.uniform(4, 6.5), (84, 74, 62), 1)
    arc(-r.uniform(30, 70), r.uniform(20, 66), up * 0.9, up * 0.7, r.uniform(20, 30), r.uniform(3, 5.5), (116, 106, 92), 0.5)
    for side in (-1, 1):   # fissures running out along the trunk's lenticels
        for _ in range(int(r.integers(2, 4))):
            x0_, L, z = r.uniform(48, 80), r.uniform(22, 44), r.uniform(-20, 14)
            arc(side * x0_, side * min(x0_ + L, 123), z, z + r.uniform(-8, 8), r.uniform(-3, 3), r.uniform(1.5, 3.5), (56, 48, 40), 6)


def ear_tile(px, r, x0, y0, w, h, variant):
    """bearded ear: two ranks of overlapping grains on a rachis, long awns sweeping up and out"""
    cx = x0 + w / 2
    base, top = -y0 - h + 8, -y0 - 215
    ng = int(r.integers(8, 12))
    step = (top - base) / ng
    awn = srgb_lin((206, 194, 164))
    stem_tube(px, [P(cx, base), P(cx + r.uniform(-4, 4), top)], [5.5, 3.0], srgb_lin((128, 112, 82)), 0.3)
    hue = [(236, 228, 208), (240, 234, 216), (226, 218, 198), (232, 230, 212), (222, 214, 192)][variant % 5]

    def grain(bx, bz, ang, L, W, depth, tone):
        d = np.array([math.sin(ang), 0, math.cos(ang)])
        s = np.array([d[2], 0, -d[0]])
        rows, cols = 9, 8
        ids = []
        for i in range(rows + 1):
            t = i / rows
            rad = math.sin(math.pi * min(t * 0.92 + 0.04, 1.0)) ** 0.75 * (1 - 0.3 * t)
            ring = []
            for j in range(cols + 1):
                a = -math.pi / 2 + j / cols * math.pi
                p = P(bx, bz) + d * L * t + s * math.sin(a) * W * rad + np.array([0, -math.cos(a) * W * rad * 0.8 - depth, 0])
                n = norm(s * math.sin(a) + np.array([0, -math.cos(a), 0]) + d * (t - 0.5) * 0.6)
                seam = 0.7 if j == cols // 2 else 1.0
                rim = 0.5 + 0.5 * max(math.cos(a), 0.0) ** 0.6
                cc = srgb_lin(hue) * tone * seam * rim * (0.34 + 0.78 * min(t * 1.5, 1.0))
                ring.append(px.m.v(p, n, (0, 0), (*np.clip(cc, 0, 1), 1), (0.6, 0)))
            ids.append(ring)
        for i in range(rows):
            for j in range(cols):
                px.m.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j])
        return P(bx, bz) + d * L * 0.96

    for i in range(ng + 1):
        side = 1 if i % 2 else -1
        z = base + i * step
        t = i / ng
        L = step * r.uniform(2.0, 2.45) * (1 - 0.22 * t)
        W = w * r.uniform(0.11, 0.135) * (1 - 0.2 * t)
        ang = side * r.uniform(0.3, 0.46) * (1 - 0.6 * t * t)
        if i == ng:
            ang = r.uniform(-0.06, 0.06)
        tip = grain(cx + side * 8, z, ang, L, W, 6 if side > 0 else 0, r.uniform(0.9, 1.12))
        # awn: fine tapered bristle
        al = r.uniform(120, 215)
        a2 = ang * r.uniform(0.7, 1.15) + r.uniform(-0.08, 0.08)
        end = tip + P(math.sin(a2) * al, math.cos(a2) * al)
        end[0] = min(max(end[0], x0 + 8), x0 + w - 8)
        end[2] = min(end[2], -y0 - 4)
        mid = lerp(tip, end, 0.5) + P(-side * r.uniform(0, 7), 0)
        stem_tube(px, [tip, mid, end], [2.1, 1.3, 0.45], awn, 1.0)
        if i % 3 == 0 and i < ng:  # a grain facing the camera
            grain(cx + r.uniform(-4, 4), z + step * 0.6, r.uniform(-0.1, 0.1), L * 0.85, W * 0.85, 16, r.uniform(0.95, 1.15))


def strip_tile(px, r, x0, y0, w, h, kind, variant):
    """long leaf blade (kind='leaf') or straw stem, painted as parallel veins; fills the tile so the mesh shape defines the outline"""
    n = 9 if kind == "leaf" else 7
    cols = {"leaf": [(228, 222, 202), (220, 216, 196), (212, 214, 194)], "stem": [(232, 224, 204), (218, 214, 192)]}[kind]
    base = srgb_lin(cols[variant % len(cols)])
    rows = 16
    grid = []
    stripe = [r.uniform(0.82, 1.18) for _ in range(n + 1)]
    for i in range(rows + 1):
        t = i / rows
        z = -y0 - h + t * h
        row = []
        for j in range(n + 1):
            u = j / n * 2 - 1
            wmax = w / 2 - 2
            if kind == "leaf":
                wmax *= min(1.0, 0.55 + t * 2.5) * (1 - max(t - 0.45, 0) ** 1.6 * 2.4)
            x = x0 + w / 2 + u * max(wmax, 1.5)
            k = stripe[j] * (1.0 + 0.3 * (1 - abs(u)) * (1 if j != n // 2 else 2.0)) * (0.86 + 0.14 * math.sin(t * 23 + j * 1.7 + variant))
            k *= 0.8 if kind == "stem" and abs(t * 3.2 % 1 - 0.5) < 0.02 else 1.0
            tip = max(t - 0.7, 0) * (1.4 if kind == "leaf" else 0.0)
            c = np.clip(base * k * (1 - tip * 0.4) + srgb_lin((176, 150, 120)) * tip * 0.4, 0, 1)
            nz = norm((u * 0.55, -1, 0.0))
            row.append(px.m.v(P(x, z), nz, (0, 0), (*c, 1), (0.8 if kind == "leaf" else 0.35, 0)))
        grid.append(row)
    for i in range(rows):
        for j in range(n):
            px.m.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j])


def render_atlas(px, W, H, out, name, samples=20):
    """three passes of the same geometry: albedo+alpha, then normal.xy (card space) + translucency"""
    import bpy
    scene = bl_reset()
    mat = bpy.data.materials.new("pass"); mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(em.outputs[0], outn.inputs[0])
    bl_object("atlas", px.m, mat)
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = max(W, H); cam.clip_end = 5000
    co = bpy.data.objects.new("c", cam); scene.collection.objects.link(co)
    co.location = (W / 2, -1000, -H / 2); co.rotation_euler = (math.pi / 2, 0, 0); scene.camera = co

    def shoot(raw, path):
        bl_cycles(scene, W, H, samples=samples, transparent=True, raw=raw)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        return load_png(path)

    col = nt.nodes.new("ShaderNodeAttribute"); col.attribute_name = "col"
    nt.links.new(col.outputs["Color"], em.inputs["Color"])
    a = shoot(False, f"/tmp/{name}_a.png")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    aux = nt.nodes.new("ShaderNodeAttribute"); aux.attribute_name = "aux"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sep.inputs[0])
    sa = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(aux.outputs["Color"], sa.inputs[0])

    def half(sock):
        m1 = nt.nodes.new("ShaderNodeMath"); m1.operation = "MULTIPLY_ADD"
        nt.links.new(sock, m1.inputs[0]); m1.inputs[1].default_value = 0.5; m1.inputs[2].default_value = 0.5
        return m1.outputs[0]

    comb = nt.nodes.new("ShaderNodeCombineColor")
    nt.links.new(half(sep.outputs["X"]), comb.inputs[0])   # card right
    nt.links.new(half(sep.outputs["Z"]), comb.inputs[1])   # card up
    nt.links.new(sa.outputs[0], comb.inputs[2])            # translucency
    nt.links.new(comb.outputs[0], em.inputs["Color"])
    n = shoot(True, f"/tmp/{name}_n.png")
    alpha = a[..., 3]
    rgb = np.clip(dilate(a[..., :3], alpha), 56 / 255, 240 / 255)
    save_png(f"{out}/{name}_albedo.png", np.dstack([rgb, alpha]))
    save_png(f"{out}/{name}_nt.png", dilate(n[..., :3], n[..., 3]), alpha=False)


# ---------------------------------------------------------------- bark (numpy)
def vnoise(r, w, h, cx, cy):
    """tileable value noise, w x h pixels, cx x cy cells"""
    g = r.random((cy, cx))
    x = np.arange(w) / w * cx
    y = np.arange(h) / h * cy
    xi, yi = x.astype(int), y.astype(int)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), (fy * fy * (3 - 2 * fy))[:, None]
    a = g[np.ix_(yi % cy, xi % cx)]; b = g[np.ix_(yi % cy, (xi + 1) % cx)]
    c = g[np.ix_((yi + 1) % cy, xi % cx)]; d = g[np.ix_((yi + 1) % cy, (xi + 1) % cx)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(r, w, h, cx, cy, octaves=4):
    s, a, tot = 0, 1.0, 0
    for o in range(octaves):
        s = s + a * vnoise(r, w, h, cx * 2 ** o, cy * 2 ** o); tot += a; a *= 0.55
    return s / tot


def bark(out):
    r = rng(7)
    W, H = 512, 1024  # u = once around the trunk, v = 2 m of trunk
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    col = np.zeros((H, W, 3)) + np.array([232, 227, 214]) / 255
    big = fbm(r, W, H, 4, 6)
    col *= (0.9 + 0.18 * big)[..., None]
    warm = np.clip((fbm(r, W, H, 3, 4) - 0.52) * 4, 0, 1)[..., None]
    col = col * (1 - warm * 0.3) + np.array([214, 196, 162]) / 255 * warm * 0.3
    grey = np.clip((fbm(r, W, H, 5, 3) - 0.55) * 5, 0, 1)[..., None]
    col = col * (1 - grey * 0.55) + np.array([164, 164, 148]) / 255 * grey * 0.55
    peel = fbm(r, W, H, 3, 40)  # thin horizontal papery layers
    col *= (1 - 0.16 * np.clip((peel - 0.58) * 8, 0, 1) + 0.07 * np.clip((0.4 - peel) * 8, 0, 1))[..., None]
    wob = (fbm(r, W, H, 24, 48) - 0.5) * 9

    def stamp(cx, cy, hw, hh, colr, strength, sharp=1.6):
        dx = np.minimum(np.abs(xx - cx), W - np.abs(xx - cx)) / hw
        dy = ((yy - cy + H / 2) % H - H / 2 + wob * min(hh / 5, 1.0)) / (hh * np.clip(1 - dx ** 2, 0.02, 1))
        m = np.clip((1 - np.maximum(np.abs(dy), dx)) * sharp, 0, 1)[..., None] * strength
        col[...] = col * (1 - m) + np.array(colr) / 255 * m

    for _ in range(330):  # lenticels: short fine horizontal dashes
        stamp(r.uniform(0, W), r.uniform(0, H), r.uniform(6, 30), r.uniform(1.2, 2.8), (96, 80, 66), r.uniform(0.45, 0.95), 2.5)
    for _ in range(34):  # dark lenticel bands
        x, y = r.uniform(0, W), r.uniform(0, H)
        stamp(x, y, r.uniform(34, 100), r.uniform(3.5, 8), (52, 44, 38), r.uniform(0.75, 1.0), 2.2)
        stamp(x + r.uniform(-20, 20), y + r.uniform(4, 9), r.uniform(20, 55), r.uniform(1.5, 3), (110, 94, 78), 0.6)
    for _ in range(9):  # triangular branch scars
        x, y = r.uniform(0, W), r.uniform(0, H)
        w = r.uniform(24, 58)
        stamp(x, y, w, w * 0.28, (36, 30, 27), 1.0, 2.5)
        for s in (-1, 1):
            for k in range(5):
                stamp(x + s * (w * 0.55 + k * w * 0.2), y + k * w * 0.11, w * 0.26, max(w * 0.1 - k, 2.0), (50, 42, 36), 0.85)
    col *= (0.94 + 0.12 * fbm(r, W, H, 96, 192, 2))[..., None]
    save_png(f"{out}/bark_white.png", np.clip(col, 56 / 255, 240 / 255), alpha=False)

    # rough base: broken corky plates with deep vertical cracks (tileable worley), chalk remnants
    r = rng(19)
    nx, ny = 9, 7
    jx, jy = r.random((ny, nx)), r.random((ny, nx))
    tone = r.random((ny, nx))
    px_ = xx / W * nx + (fbm(r, W, H, 12, 24) - 0.5) * 0.9
    py_ = yy / H * ny + (fbm(r, W, H, 12, 24) - 0.5) * 0.7
    f1 = np.full((H, W), 9.0); f2 = np.full((H, W), 9.0); tid = np.zeros((H, W))
    ix, iy = np.floor(px_).astype(int), np.floor(py_).astype(int)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx, cy = (ix + dx) % nx, (iy + dy) % ny
            d = np.hypot(px_ - (ix + dx + jx[cy, cx]), (py_ - (iy + dy + jy[cy, cx])) * 0.8)
            nearer = d < f1
            f2 = np.where(nearer, f1, np.minimum(f2, d))
            tid = np.where(nearer, tone[cy, cx], tid)
            f1 = np.minimum(f1, d)
    ridge = np.clip((f2 - f1) * 3.2 - 0.08, 0, 1)
    dark, mid = np.array([30, 24, 20]) / 255, np.array([104, 88, 72]) / 255
    col = dark + (mid - dark) * (ridge * (0.55 + 0.8 * tid))[..., None]
    col *= (0.6 + 0.8 * fbm(r, W, H, 32, 64, 3))[..., None]
    chalk = np.clip((fbm(r, W, H, 5, 9) - 0.63) * 6, 0, 1)[..., None] * np.clip(ridge * 2 - 0.8, 0, 1)[..., None] * 0.7
    col = col * (1 - chalk) + np.array([212, 204, 186]) / 255 * chalk
    moss = np.clip((fbm(r, W, H, 6, 9) - 0.6) * 5, 0, 1)[..., None]
    col = col * (1 - moss * 0.45) + np.array([124, 112, 62]) / 255 * moss * 0.45
    save_png(f"{out}/bark_rough.png", np.clip(col * 1.4, 62 / 255, 240 / 255), alpha=False)


def build_atlases(out, what=("leaf", "bark", "wheat")):
    os.makedirs(out, exist_ok=True)
    if "bark" in what:
        bark(out)
    if "leaf" in what:
        r = rng(3)
        px = Pix()
        for i, t in enumerate(STRANDS):
            strand_tile(px, r, *t, variant=i)
        for t in CLUSTERS:
            cluster_tile(px, r, *t)
        for t in EYES:
            eye_tile(px, r, *t)
        render_atlas(px, LEAF_W, LEAF_H, out, "birch_leaf")
    if "wheat" in what:
        r = rng(5)
        px = Pix()
        for i, t in enumerate(EARS):
            ear_tile(px, r, *t, variant=i)
        for i, t in enumerate(LEAVES):
            strip_tile(px, r, *t, "leaf", i)
        for i, t in enumerate(STEMS):
            strip_tile(px, r, *t, "stem", i)
        render_atlas(px, WHEAT_W, WHEAT_H, out, "wheat_parts")


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]
    build_atlases(a[0], a[1].split(",") if len(a) > 1 else ("leaf", "bark", "wheat"))
