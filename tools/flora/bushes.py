"""Steppe shrubs + ground litter: leaf-spray atlas, 5 shrubs (2 mesh LODs + 8-view impostor), a tileable litter texture, previews.
Usage: blender -b --python bushes.py -- <tex_dir> <out_dir> <preview_dir> [samples]"""
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403
from atlas import Pix, P, stem_tube, curve, along, render_atlas  # noqa: E402
import trees as T  # noqa: E402

UP = np.array([0.0, 0.0, 1.0])
TS = 384
AW, AH = TS * 4, TS * 2
TILES = [(i * TS, j * TS, TS, TS) for j in range(2) for i in range(4)]   # sage sage broom broom / dry dry herb flower
TWIG = (112, 90, 62)


def col(r, pal, j=0.08):
    return np.clip(np.array(pal[r.integers(len(pal))], float) * r.uniform(1 - j, 1 + j), 0, 255)


def blade(px, r, base, ang, L, W, colr, depth, thick=1.0, bend=0.0):
    """narrow leaf: lanceolate, folded on a lighter midrib"""
    d = P(math.sin(ang), math.cos(ang)); s = P(d[2], -d[0]); f = np.array([0.0, -1.0, 0.0])
    lin = srgb_lin(colr); mid, le, ri = [], [], []
    for i in range(7):
        t = i / 6
        c = np.asarray(base, float) + d * L * t + s * bend * L * t * t + f * depth
        w = W * math.sin(math.pi * min(0.08 + t * 0.9, 1.0)) ** 0.8
        mid.append(c); le.append(c - s * w); ri.append(c + s * w)
    for side, edge, k in ((-1, le, 0.84), (1, ri, 1.06)):
        n = norm(f - s * side * -0.55 + d * 0.15)
        for i in range(6):
            g = 0.82 + 0.3 * i / 6
            mc = np.clip(lin * 1.18 * g, 0, 1); ec = np.clip(lin * k * g, 0, 1)
            px.poly([mid[i], edge[i], edge[i + 1], mid[i + 1]], [norm(f), n, n, norm(f)], [mc, ec, ec, mc], thick)


def twig(px, pts, r0, r1, colr=TWIG, thick=0.0):
    stem_tube(px, pts, [lerp(r0, r1, i / (len(pts) - 1)) for i in range(len(pts))], srgb_lin(colr), thick)


def sprig(px, r, x0, y0, n_whips, span, fn):
    """whips fanning up from the lower centre of a tile; fn(points) dresses each one"""
    base = P(x0 + TS / 2, -y0 - TS + 8)
    for k in range(n_whips):
        a = (k / max(n_whips - 1, 1) - 0.5) * span + r.uniform(-0.14, 0.14)
        L = TS * r.uniform(0.55, 0.86) * (1 - 0.22 * abs(a))
        end = base + P(math.sin(a) * L, math.cos(a) * L)
        end[0] = min(max(end[0], x0 + 30), x0 + TS - 30); end[2] = min(end[2], -y0 - 24)
        fn(curve(base + P(r.uniform(-8, 8), 0), end, r.uniform(-26, 26), 8, r, 5))


def sage_tile(px, r, x0, y0, v):
    pal = [(170, 172, 128), (184, 184, 138), (156, 158, 104), (192, 180, 120), (150, 148, 96), (200, 194, 150)]

    def whip(pts, sub=True):
        twig(px, pts, 3.4, 1.0, (134, 124, 88))
        for i in range(46 if sub else 22):
            t = r.uniform(0.12, 1.0); a = along(pts, t); tg = along(pts, min(t + 0.08, 1)) - along(pts, max(t - 0.08, 0))
            ang = math.atan2(tg[0], tg[2]) + (1 if i % 2 else -1) * r.uniform(0.25, 1.25)
            L = r.uniform(26, 48) * (1 - 0.25 * t)
            blade(px, r, a, ang, L, L * r.uniform(0.11, 0.17), col(r, pal), r.uniform(-16, 16), 1.0, r.uniform(-0.18, 0.18))
        for i in range(5):  # tip tuft
            blade(px, r, pts[-1], math.atan2(pts[-1][0] - pts[-3][0], pts[-1][2] - pts[-3][2]) + r.uniform(-0.7, 0.7), r.uniform(20, 36), 4.2, col(r, pal), r.uniform(-8, 8), 1.0)
        if sub:
            for k in range(3):
                t = r.uniform(0.15, 0.7); a = along(pts, t)
                side = 1 if k % 2 else -1
                e = a + P(side * r.uniform(30, 80), r.uniform(40, 110))
                e[0] = min(max(e[0], x0 + 30), x0 + TS - 30); e[2] = min(e[2], -y0 - 28)
                whip(curve(a, e, side * 12, 5, r, 3), False)

    sprig(px, r, x0, y0, 5 + v, 1.9, whip)


def broom_tile(px, r, x0, y0, v):
    pal = [(182, 162, 70), (198, 172, 74), (160, 150, 66), (214, 186, 86), (146, 138, 62)]

    def rod(pts, sub=True):
        twig(px, pts, 3.0 if sub else 1.8, 0.8, col(r, [(150, 132, 64), (132, 118, 56), (172, 148, 72)]), 0.5)
        for i in range(20 if sub else 11):
            t = r.uniform(0.15, 1.0); a = along(pts, t); tg = along(pts, min(t + 0.08, 1)) - along(pts, max(t - 0.08, 0))
            ang = math.atan2(tg[0], tg[2]) + (1 if i % 2 else -1) * r.uniform(0.3, 0.8)
            blade(px, r, a, ang, r.uniform(15, 30), r.uniform(2.6, 4.0), col(r, pal), r.uniform(-12, 12), 1.0)
        if r.random() < 0.6:   # a few small yellow pea flowers / pods near the tips
            for i in range(int(r.integers(2, 6))):
                a = along(pts, r.uniform(0.7, 1.0)) + P(r.uniform(-9, 9), r.uniform(-9, 9))
                blade(px, r, a, r.uniform(-3, 3), r.uniform(9, 14), 4.6, col(r, [(232, 196, 70), (240, 208, 96)]), 20, 1.0)
        if sub:
            for k in range(4):
                t = r.uniform(0.2, 0.75); a = along(pts, t); side = 1 if k % 2 else -1
                tg = norm(along(pts, min(t + 0.1, 1)) - along(pts, max(t - 0.1, 0)))
                e = a + tg * r.uniform(50, 120) + P(side * r.uniform(20, 55), 0)
                e[0] = min(max(e[0], x0 + 26), x0 + TS - 26); e[2] = min(e[2], -y0 - 20)
                rod([a, lerp(a, e, 0.5) + P(side * 8, 0), e], False)

    sprig(px, r, x0, y0, 7 + v, 1.5, rod)


def dry_tile(px, r, x0, y0, v):
    pal = [(170, 112, 62), (188, 134, 74), (146, 92, 54), (204, 162, 100), (160, 120, 70)]

    def branch(a, ang, L, w, depth):
        e = a + P(math.sin(ang) * L, math.cos(ang) * L)
        e[0] = min(max(e[0], x0 + 16), x0 + TS - 16); e[2] = min(max(e[2], -y0 - TS + 8), -y0 - 16)
        pts = curve(a, e, r.uniform(-14, 14), 5, r, 5)
        twig(px, pts, w, w * 0.55, col(r, [(150, 118, 86), (128, 100, 74), (172, 142, 104)]))
        if depth:
            for k in range(3):
                t = r.uniform(0.25, 0.95)
                branch(along(pts, t), ang + (1 if k % 2 else -1) * r.uniform(0.45, 1.0), L * r.uniform(0.42, 0.62), w * 0.55, depth - 1)
        if depth < 2:
            for i in range(int(r.integers(1, 4 + v))):
                p = along(pts, r.uniform(0.35, 1.0))
                blade(px, r, p, ang + r.uniform(-1.5, 1.5), r.uniform(16, 30), r.uniform(5, 8), col(r, pal), r.uniform(-10, 10), 1.0, r.uniform(-0.35, 0.35))

    base = P(x0 + TS / 2, -y0 - TS + 8)
    for k in range(4):
        a = (k / 3 - 0.5) * 1.5 + r.uniform(-0.15, 0.15)
        branch(base, a, TS * r.uniform(0.44, 0.6), 4.6, 2)


def herb_tile(px, r, x0, y0, flower):
    base = P(x0 + TS / 2, -y0 - TS + 6)
    if not flower:
        pal = [(164, 166, 108), (182, 170, 104), (146, 146, 86), (196, 182, 124)]
        for i in range(85):
            a = r.uniform(-1.35, 1.35); L = TS * r.uniform(0.22, 0.6) * (1 - 0.3 * abs(a) / 1.35)
            blade(px, r, base + P(r.uniform(-60, 60), r.uniform(0, 30)), a, L, r.uniform(7, 13), col(r, pal), r.uniform(-20, 20), 1.0, r.uniform(-0.3, 0.3) + 0.15 * a)
        return
    for k in range(13):
        a = r.uniform(-0.9, 0.9); L = TS * r.uniform(0.42, 0.88) * (1 - 0.25 * abs(a))
        b = base + P(r.uniform(-40, 40), 0); e = b + P(math.sin(a) * L, math.cos(a) * L)
        e[0] = min(max(e[0], x0 + 30), x0 + TS - 30)
        pts = curve(b, e, r.uniform(-18, 18), 6, r, 4)
        twig(px, pts, 2.6, 1.4, (156, 148, 92), 0.4)
        for i in range(6):
            blade(px, r, along(pts, r.uniform(0.05, 0.6)), a + r.uniform(-1.2, 1.2), r.uniform(20, 40), 3.6, col(r, [(160, 160, 104), (184, 170, 100)]), r.uniform(-10, 10))
        white = [(244, 240, 220), (236, 226, 190), (246, 232, 150)] if k % 3 else [(214, 190, 214), (232, 214, 228)]
        for h in range(int(r.integers(1, 4))):
            c = e + P(r.uniform(-16, 16), r.uniform(-16, 8)); cc = col(r, white, 0.04); n = int(r.integers(5, 8))
            for q in range(n):
                blade(px, r, c, q / n * math.tau + h, r.uniform(9, 14), 4.2, cc, 24 + h, 0.6)
            blade(px, r, c - P(0, 4), 0.0, 8, 4, (216, 170, 66), 30, 0.2)


def build_atlas(out):
    r = rng(41); px = Pix()
    for i, (x0, y0, _, _) in enumerate(TILES):
        if i < 2: sage_tile(px, r, x0, y0, i)
        elif i < 4: broom_tile(px, r, x0, y0, i - 2)
        elif i < 6: dry_tile(px, r, x0, y0, i - 4)
        else: herb_tile(px, r, x0, y0, i == 7)
    render_atlas(px, AW, AH, out, "bush_leaf", samples=24)
    save_png(f"{out}/wood_albedo.png", np.ones((8, 8, 4), np.float32))


def build_litter(out, S=1024):
    """top-down dry steppe floor, tileable (about 1.6 m across): grit, soil crumbs, broken straw, curled dead leaves"""
    r = rng(77); px = Pix(); f = np.array([0.0, -1.0, 0.0])

    def wrap(x, z, fn):
        for dx in (-S, 0, S):
            for dz in (-S, 0, S):
                if -70 < x + dx < S + 70 and -70 < z + dz < S + 70:
                    fn(x + dx, -(z + dz))

    # soil base: a fine grid with value-noise tone
    n = 129
    g1, g2, g3 = T_noise(r, n, 5), T_noise(r, n, 17), T_noise(r, n, 53)
    soil = [srgb_lin((150, 118, 74)), srgb_lin((184, 154, 102))]
    ids = []
    for j in range(n):
        for i in range(n):
            k = min(max(0.5 + 0.9 * (g1[j, i] - 0.5) + 0.7 * (g2[j, i] - 0.5) + 0.6 * (g3[j, i] - 0.5), 0), 1)
            c = lerp(soil[0], soil[1], k)
            ids.append(px.m.v(P(i * S / (n - 1), -j * S / (n - 1), 60), f, (0, 0), (*c, 1), (0, 0)))
    for j in range(n - 1):
        for i in range(n - 1):
            a = j * n + i
            px.m.quad(ids[a], ids[a + 1], ids[a + n + 1], ids[a + n])

    def pebble(x, z, rad, c, depth):
        k = 8; ph = r.uniform(0, 7); lin = srgb_lin(c)

        def put(X, Z):
            pts = [P(X, Z, -(depth + rad * 0.8))]; ns = [norm(f)]; cs = [lin * 1.08]
            for i in range(k + 1):
                a = i / k * math.tau; q = rad * (1 + 0.28 * math.sin(a * 3 + ph))
                pts.append(P(X + math.cos(a) * q, Z + math.sin(a) * q * 0.8, -depth)); ns.append(norm((math.cos(a), -0.5, math.sin(a)))); cs.append(np.clip(lin * (0.72 + 0.28 * math.sin(a)), 0, 1))
            for i in range(1, k + 1):
                px.poly([pts[0], pts[i], pts[i + 1]], [ns[0], ns[i], ns[i + 1]], [cs[0], cs[i], cs[i + 1]], 0.0)
        wrap(x, z, put)

    for _ in range(2600):  # crumbs and grit
        rad = 2.2 + 6 * r.random() ** 3
        pebble(r.uniform(0, S), r.uniform(0, S), rad, col(r, [(176, 150, 104), (142, 114, 76), (200, 178, 132), (160, 140, 110), (124, 98, 66)], 0.1), -40 + rad)
    for _ in range(34):
        pebble(r.uniform(0, S), r.uniform(0, S), r.uniform(9, 17), col(r, [(190, 174, 136), (164, 150, 122), (212, 200, 166)]), -20)

    def straw(x, z, a, L, w, c, depth, bend):
        def put(X, Z):
            b = P(X, Z, 0)
            # a soft shadow under the straw, then the straw itself
            sh = P(5, -6, 0)
            blade(px, r, b + sh, a, L, w * 1.1, (104, 80, 50), -60 + depth + 40 - 30, 0.0, bend)
            blade(px, r, b, a, L, w, c, depth, 0.0, bend)
        wrap(x, z, put)

    # short flattened straw in drifting directions
    flow = T_noise(r, 33, 4)
    for i in range(2100):
        x, z = r.uniform(0, S), r.uniform(0, S)
        a = flow[int(z / S * 32), int(x / S * 32)] * 7 + r.uniform(-0.8, 0.8)
        straw(x, z, a, r.uniform(24, 68), r.uniform(1.6, 3.2), col(r, [(218, 188, 112), (232, 208, 140), (188, 154, 88), (166, 132, 80), (240, 222, 164)]), r.uniform(-12, 24), r.uniform(-0.25, 0.25))
    for i in range(110):  # dead leaves and seed husks
        x, z = r.uniform(0, S), r.uniform(0, S)
        straw(x, z, r.uniform(0, 7), r.uniform(14, 30), r.uniform(4, 8), col(r, [(170, 120, 68), (198, 152, 84), (144, 112, 66), (150, 144, 92)]), r.uniform(8, 28), r.uniform(-0.5, 0.5))
    for i in range(46):  # little clumps of living blades, seen from above
        x, z = r.uniform(0, S), r.uniform(0, S); c = col(r, [(160, 152, 82), (184, 160, 84), (146, 140, 84)])
        for k in range(14):
            straw(x, z, r.uniform(0, 7), r.uniform(16, 40), 2.4, np.clip(c * r.uniform(0.85, 1.2), 0, 255), 26 + k, r.uniform(-0.3, 0.3))
    render_atlas(px, S, S, out, "litter", samples=10)


def T_noise(r, n, cells):
    """tileable value noise sampled on an n x n grid that includes both edges"""
    g = r.random((cells, cells)); x = np.linspace(0, cells, n); i = x.astype(int); fr = x - i; fr = fr * fr * (3 - 2 * fr)
    a = g[np.ix_(i % cells, i % cells)]; b = g[np.ix_(i % cells, (i + 1) % cells)]; c = g[np.ix_((i + 1) % cells, i % cells)]; d = g[np.ix_((i + 1) % cells, (i + 1) % cells)]
    return (a * (1 - fr) + b * fr) * (1 - fr[:, None]) + (c * (1 - fr) + d * fr) * fr[:, None]


# ---------------------------------------------------------------- shrubs (authored about 1 m tall; the game scales them)
VARIANTS = [
    dict(name="sageA", seed=5, kind="sage", H=0.86, R=0.74, stems=15, tiles=(0, 1), cards=520, size=(0.16, 0.25)),
    dict(name="sageB", seed=8, kind="sage", H=0.72, R=0.80, stems=13, tiles=(1, 0), cards=430, size=(0.15, 0.23)),
    dict(name="broomA", seed=13, kind="broom", H=1.12, R=0.62, stems=17, tiles=(2, 3), cards=400, size=(0.20, 0.34)),
    dict(name="broomB", seed=19, kind="broom", H=0.95, R=0.70, stems=15, tiles=(3, 2), cards=340, size=(0.20, 0.32)),
    dict(name="dry", seed=29, kind="dry", H=0.92, R=0.66, stems=13, tiles=(4, 5), cards=190, size=(0.18, 0.32)),
]


def tile_uv(i, u, v):
    x, y, w, h = TILES[i]
    return ((x + 2 + u * (w - 4)) / AW, (y + 2 + v * (h - 4)) / AH)


class Bush:
    def __init__(self, o):
        self.o = o; r = self.r = rng(o["seed"]); H, R = o["H"], o["R"]; kind = o["kind"]
        self.stems, self.subs = [], []
        az = r.uniform(0, 7)
        for k in range(o["stems"]):
            az += 2.39996 + r.uniform(-0.3, 0.3)
            f = (k + 0.5) / o["stems"]   # 0 = outer skirt .. 1 = top
            elev = math.radians(lerp(12 if kind == "sage" else 30, 88, f ** 0.8) + r.uniform(-8, 8))
            d = np.array([math.cos(az) * math.cos(elev), math.sin(az) * math.cos(elev), math.sin(elev)])
            L = 1.0 / math.sqrt((math.cos(elev) / R) ** 2 + (math.sin(elev) / H) ** 2) * r.uniform(0.72, 0.95)
            base = np.array([math.cos(az) * 0.05, math.sin(az) * 0.05, -0.04])
            pts = self.grow(base, norm(d + UP * 0.35), d, L, 6, 0.09 if kind != "dry" else 0.16)
            self.stems.append(dict(pts=pts, L=L))
        for st in self.stems:
            for k, s in enumerate((0.34, 0.52, 0.68, 0.84)):
                base = T.along(st["pts"], s + r.uniform(-0.07, 0.07))
                tg = norm(T.along(st["pts"], min(s + 0.15, 1)) - T.along(st["pts"], s - 0.15))
                d = norm(tg + r.uniform(-0.9, 0.9, 3) + UP * 0.3)
                L = st["L"] * r.uniform(0.22, 0.42)
                self.subs.append(dict(pts=self.grow(base, d, norm(d + UP * 0.4), L, 4, 0.14), L=L))
        self.cards = []
        hosts = self.subs * 2 + self.stems
        for i in range(o["cards"]):
            hb = hosts[r.integers(len(hosts))]
            s = r.uniform(0.35, 1.0)
            p = T.along(hb["pts"], s)
            tg = norm(T.along(hb["pts"], min(s + 0.25, 1)) - T.along(hb["pts"], s - 0.25))
            out = norm(p - np.array([0, 0, H * 0.25]))
            spread = 0.55 if kind == "sage" else 0.35
            d = norm(tg * 0.6 + out * 0.5 + UP * (0.25 if kind == "sage" else 0.75) + r.uniform(-spread, spread, 3))
            h = r.uniform(*o["size"])
            self.cards.append(dict(p=p - d * h * 0.18, d=d, h=h, w=h * r.uniform(0.78, 0.98), tile=o["tiles"][0 if r.random() < 0.65 else 1], yaw=r.uniform(0, math.pi)))

    def grow(self, base, d0, d1, L, n, jit):
        r = self.r; p = np.array(base, float); pts = [p.copy()]; step = L / (n - 1)
        for i in range(1, n):
            s = i / (n - 1)
            d = norm(lerp(d0, d1, s) + r.uniform(-jit, jit, 3))
            p = p + d * step
            p[2] = max(p[2], 0.015 if i < 2 else 0.06)
            pts.append(p.copy())
        return pts

    def wood(self, level):
        o = self.o; m = Mesh()
        dry = o["kind"] == "dry"
        base = srgb_lin((138, 112, 82) if dry else (116, 94, 64)); tip = srgb_lin((178, 152, 112) if dry else (150, 134, 80))
        r0 = 0.017 if dry else 0.014
        for i, st in enumerate(self.stems):
            ids = range(6) if level == 0 else (0, 2, 5)
            pts = [st["pts"][k] for k in ids]
            if level == 1 and i % 2 and not dry:
                continue
            tube(m, pts, [lerp(r0, r0 * 0.28, k / (len(pts) - 1)) for k in range(len(pts))], 4 if level == 0 else 3,
                 col=lambda k: lerp(base, tip, k / (len(pts) - 1)), sway=(0.0, 0.35))
        for i, sb in enumerate(self.subs):
            if level == 1 and (i % 3 or not dry):
                continue
            pts = sb["pts"] if level == 0 else [sb["pts"][0], sb["pts"][-1]]
            tube(m, pts, [lerp(r0 * 0.5, r0 * 0.14, k / (len(pts) - 1)) for k in range(len(pts))], 3,
                 col=lambda k: lerp(base, tip, 0.4 + 0.6 * k / (len(pts) - 1)), sway=(0.25, 0.55))
        return m

    def leaves(self, level):
        o = self.o; H, R = o["H"], o["R"]; m = Mesh()
        keep, scale, segs = [(1.0, 1.0, 2), (0.3, 1.65, 1)][level]
        acc = 0.0
        for c in self.cards:
            acc += keep
            if acc < 1.0:
                continue
            acc -= 1.0
            h, w, d = c["h"] * scale, c["w"] * scale, c["d"]
            right = norm(np.cross(d, np.array([math.cos(c["yaw"]), math.sin(c["yaw"]), 0.15])))
            face = norm(np.cross(right, d))
            p0 = c["p"] - d * (h - c["h"]) * 0.35
            mid = p0 + d * h * 0.5
            depth = min(math.sqrt((mid[0] / R) ** 2 + (mid[1] / R) ** 2 + (mid[2] / H) ** 2), 1.0)
            k = (T.hash_(c["p"] * 13) % 997) / 997.0
            tint = np.array([1.0, 1.0, 1.0])
            if k < 0.16: tint = np.array([0.92, 0.94, 0.90])
            elif k < 0.34: tint = np.array([1.10, 1.02, 0.84])
            ao = 0.62 + 0.4 * smooth(0.25, 0.95, depth) + 0.08 * smooth(0.2, 0.9, mid[2] / H)
            tint = np.clip(tint * ao * (0.93 + 0.14 * (k * 7.3 % 1)), 0, 1)
            rows = []
            for i in range(segs + 1):
                v = i / segs
                bend = face * math.sin(v * math.pi) * w * 0.14
                row = []
                for u in (0.0, 1.0):
                    p = p0 + d * h * v + right * (u - 0.5) * w + (bend if segs > 1 else 0)
                    p[2] = max(p[2], 0.01)
                    nb = norm(np.array([p[0] / R, p[1] / R, (p[2] - H * 0.2) / H]))
                    nn = norm(nb * 0.9 + face * (0.25 if np.dot(face, nb) > 0 else -0.25) + UP * 0.45)
                    uu = u if int(k * 10) % 2 else 1 - u
                    sway = min(0.35 + 0.6 * v * max(p[2] / H, 0), 1.0)
                    # the tile's stem is at its bottom edge: v=0 (card base) samples the bottom
                    row.append(m.v(p, nn, tile_uv(c["tile"], uu, 1 - v), (tint[0], tint[1], tint[2], sway), (1.0, 0)))
                rows.append(row)
            for i in range(segs):
                m.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0])
        return m

    def lod(self, level):
        return {"wood": self.wood(level), "leaf": self.leaves(level)}


def scene_with(tex, lods, mode, yaw=0.0, at=(0, 0, 0)):
    for kind, m in (("wood", lods["wood"]), ("bush_leaf", lods["leaf"])):
        ob = bl_object(kind, m, T.material(tex, kind, mode))
        T.add_bent(ob, m)
        ob.rotation_euler = (0, 0, yaw); ob.location = at


def main(tex, out, prev, samples=24):
    import bpy
    os.makedirs(prev, exist_ok=True)
    build_atlas(tex)
    build_litter(tex)
    bushes = [Bush(v) for v in VARIANTS]
    nodes, meta, all_lods = {}, {"variants": []}, []
    for vi, b in enumerate(bushes):
        lods = [b.lod(0), b.lod(1)]
        all_lods.append(lods)
        for k in range(2):
            nodes[f"v{vi}_lod{k}"] = lods[k]
        allp = np.array(lods[0]["leaf"].p + lods[0]["wood"].p)
        rad = float(np.hypot(allp[:, 0], allp[:, 1]).max())
        top = float(allp[:, 2].max())
        meta["variants"].append(dict(name=b.o["name"], kind=b.o["kind"], top=top, radius=rad, quadW=rad * 2.04, quadH=top * 1.04 + 0.04,
                                     tris=[lods[k]["wood"].ntri + lods[k]["leaf"].ntri for k in range(2)]))
        print("variant", meta["variants"][-1], flush=True)
    write_glb(f"{out}/bush.glb", nodes, extras=meta)

    TW, TH, NV, n = 224, 160, 8, len(bushes)
    alb = np.zeros((TH * n, TW * NV, 4), np.float32); nrm = np.zeros((TH * n, TW * NV, 4), np.float32)
    for vi in range(n):
        v = meta["variants"][vi]
        for view in range(NV):
            for mode, dst in (("albedo", alb), ("normal", nrm)):
                scene = bl_reset()
                scene_with(tex, all_lods[vi][0], mode, view * math.tau / NV)
                # ortho view: width = quadW, height = quadH, bottom edge 4 cm under the ground
                cam = T.ortho_cam(scene, 0, v["quadH"] / 2 - 0.04, v["quadW"])
                bl_cycles(scene, TW * 2, TH * 2, samples=6, transparent=True, raw=(mode == "normal"))
                scene.render.pixel_aspect_x = 1.0
                scene.render.pixel_aspect_y = max(v["quadH"] / v["quadW"] * TW / TH, 1e-3)
                cam.data.sensor_fit = "HORIZONTAL"
                scene.render.filepath = "/tmp/imp.png"
                bpy.ops.render.render(write_still=True)
                a = load_png("/tmp/imp.png")
                al = a[..., 3:4]; pm = a[..., :3] * al
                pm = pm[0::2, 0::2] + pm[1::2, 0::2] + pm[0::2, 1::2] + pm[1::2, 1::2]
                al = al[0::2, 0::2] + al[1::2, 0::2] + al[0::2, 1::2] + al[1::2, 1::2]
                rgb = dilate(pm / np.maximum(al, 1e-5), al[..., 0] / 4, 0.2)
                dst[vi * TH:(vi + 1) * TH, view * TW:(view + 1) * TW] = np.dstack([rgb, al / 4])
    save_png(f"{out}/bush_imp_albedo.png", alb)
    save_png(f"{out}/bush_imp_n.png", nrm[..., :3], alpha=False)
    with open(f"{out}/bush.json", "w") as f:
        json.dump(meta, f, indent=1)

    # previews: all shrubs in one lit row
    scene = bl_reset()
    for vi in range(n):
        scene_with(tex, all_lods[vi][0], "lit", 0.4, (vi * 1.6, 0, 0))
    T.light_scene(scene)
    T.ortho_cam(scene, (n - 1) * 0.8, 0.5, n * 1.6, tilt=0.12)
    bl_cycles(scene, 1800, 420, samples=samples, transparent=True)
    scene.render.filepath = "/tmp/p.png"
    bpy.ops.render.render(write_still=True)
    T.on_grey("/tmp/p.png", f"{prev}/bushes.png", bg=(0.62, 0.72, 0.86))
    for name in ("bush_leaf",):
        T.on_grey(f"{tex}/{name}_albedo.png", f"{prev}/{name}.png", bg=(0.3, 0.3, 0.4))


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]
    main(a[0], a[1], a[2], int(a[3]) if len(a) > 3 else 24)
