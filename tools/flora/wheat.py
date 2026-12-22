"""Wheat: 4 small-group variants x 2 LODs (modelled ears with awns, thin curved leaves, broken / leaning stalks), an 8-tile card atlas of sparse
groups for the far field, and previews. Usage: blender -b --python wheat.py -- <tex_dir> <out_dir> <preview_dir>"""
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403
from atlas import WHEAT_W, WHEAT_H, EARS, LEAVES, STEMS  # noqa: E402
from trees import material, ortho_cam, light_scene, on_grey  # noqa: E402

UP = np.array([0.0, 0.0, 1.0])
# art bible section 7: base #7C7A3A -> straw gold #E3C466 -> head #F0DFA0
BASE, MID, HEAD = srgb_lin((124, 122, 58)), srgb_lin((227, 196, 102)), srgb_lin((240, 223, 160))
CARD_W, CARD_H = 1.4, 1.4   # metres covered by one card tile


def tuv(rect, u, v):
    x, y, w, h = rect
    return ((x + 1.5 + u * (w - 3)) / WHEAT_W, (y + 1.5 + v * (h - 3)) / WHEAT_H)


def grad(f, tone):
    f = min(max(f, 0.0), 1.0)
    c = lerp(BASE, MID, smooth(0.0, 0.55, f)) if f < 0.55 else lerp(MID, HEAD, smooth(0.55, 0.95, f))
    return np.clip(c * tone * 1.05, 0, 1)


def ribbon(m, pts, widths, side, rect, tone, h, up_n=0.35):
    """strip along pts; vertex colour = straw gradient by height, alpha = sway weight (height squared)"""
    n = len(pts)
    rows = []
    for i in range(n):
        p = pts[i]
        t = norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        s = norm(np.cross(t, np.cross(side, t)))
        nr = norm(np.cross(s, t))
        nr = norm(nr * (1 - up_n) + UP * up_n)
        f = p[2] / h
        c = grad(f, tone)
        sway = min(max(f, 0.0), 1.2) ** 2 / 1.2
        rows.append([m.v(p + s * widths[i] * (u - 0.5), nr, tuv(rect, u, 1 - i / (n - 1)), (c[0], c[1], c[2], sway), (0.7, 0)) for u in (0.0, 1.0)])
    for i in range(n - 1):
        m.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0])


def stalk(m, r, base, h, lean_dir, lean, lod, broken=False, tone=1.0):
    side = np.array([-lean_dir[1], lean_dir[0], 0.0])
    q = r.random()   # no two stalks alike: ripe gold, still grey-green, weathered ochre-brown
    tone = tone * np.array((0.80, 0.92, 0.72) if q < 0.2 else (0.86, 0.70, 0.52) if q < 0.38 else (1.06, 1.03, 0.96) if q > 0.82 else (1.0, 0.95, 0.85))
    a = r.uniform(0, math.tau)
    face = np.array([math.cos(a), math.sin(a), 0.0])
    segs = 5 if lod == 0 else 3
    pts = []
    for i in range(segs + 1):
        t = i / segs
        off = lean * h * t ** 2.2
        pts.append(base + lean_dir * off + UP * h * (t - 0.35 * lean * t ** 2.4))
    if broken:
        k = int(segs * 0.6)
        for i in range(k + 1, segs + 1):
            d = (i - k) / segs * h
            pts[i] = pts[k] + lean_dir * d * 0.9 - UP * d * 0.3 * (i - k)
        tone = tone * 0.8
    ribbon(m, pts, [lerp(0.011, 0.0065, i / segs) * (1.0 if lod == 0 else 1.35) for i in range(segs + 1)], face, STEMS[r.integers(2)], tone * 0.95, h)
    # ear: along the tip tangent, nodding
    tg = norm(pts[-1] - pts[-2])
    d = norm(tg + lean_dir * r.uniform(0.1, 0.5) - UP * r.uniform(0.0, 0.25) * lean * 2)
    eh = r.uniform(0.24, 0.31)
    ew = eh * 0.27
    rect = EARS[r.integers(len(EARS))]
    nseg = 3 if lod == 0 else 2
    epts = []
    p = pts[-1].copy()
    dd = d.copy()
    for i in range(nseg + 1):
        epts.append(p.copy())
        dd = norm(dd - UP * 0.1 * lean + lean_dir * 0.06)
        p = p + dd * eh / nseg
    s1 = norm(np.cross(d, face))
    for s in ([s1, norm(np.cross(d, s1))] if lod == 0 else [s1]):
        ribbon(m, epts, [ew * (1.0 if lod == 0 else 1.15)] * (nseg + 1), s, rect, tone * 1.04, h, up_n=0.25)
    for k in range(2 if lod == 0 else 1):
        leaf(m, r, base + (pts[1] - base) * r.uniform(0.1, 1.0), h, lod, tone * r.uniform(0.85, 1.05))


def leaf(m, r, p0, h, lod, tone):
    a = r.uniform(0, math.tau)
    out = np.array([math.cos(a), math.sin(a), 0.0])
    L = h * r.uniform(0.4, 0.75)
    segs = 5 if lod == 0 else 3
    d = norm(out * r.uniform(0.2, 0.55) + UP)
    p = np.array(p0, float)
    pts = []
    droop = r.uniform(0.35, 1.25)
    for i in range(segs + 1):
        pts.append(p.copy())
        d = norm(d + out * 0.1 - UP * droop * ((i + 1) / segs) ** 1.5 * 1.1 * 3 / segs)
        p = p + d * L / segs
        p[2] = max(p[2], 0.02)
    w = r.uniform(0.012, 0.022) * (1.0 if lod == 0 else 1.4)
    ribbon(m, pts, [w * (0.7 + 0.6 * math.sin(math.pi * min(i / segs * 0.8 + 0.1, 1.0))) * (1 - (i / segs) ** 3 * 0.9) for i in range(segs + 1)],
           np.cross(out, UP), LEAVES[r.integers(3)], tone, h, up_n=0.45)


def group(seed, n, radius, h0, h1, lod, broken=0, lean=(0.05, 0.3), grass=3):
    r = rng(seed)
    m = Mesh()
    wind = np.array([1.0, 0.15, 0.0])
    for i in range(n):
        a = r.uniform(0, math.tau)
        rr = math.sqrt(r.random()) * radius
        base = np.array([math.cos(a) * rr, math.sin(a) * rr, -0.03])
        out = norm(np.array([math.cos(a), math.sin(a), 0.0]) * 0.7 + wind * 0.5 + r.uniform(-0.3, 0.3, 3) * np.array([1, 1, 0]))
        tone = r.uniform(0.86, 1.08)
        rs = rng(seed * 100 + i)          # per stalk stream: LOD1 is the same plant with fewer parts
        if lod == 1 and n > 2 and i % 3 == 2:
            continue
        stalk(m, rs, base, r.uniform(h0, h1), out, r.uniform(*lean), lod, broken=i < broken, tone=tone)
    for i in range(grass if lod == 0 else grass // 2):
        a = r.uniform(0, math.tau)
        base = np.array([math.cos(a), math.sin(a), 0.0]) * r.uniform(0, radius * 1.3) - UP * 0.02
        leaf(m, rng(seed * 100 + 50 + i), base, r.uniform(0.45, 0.8), lod, r.uniform(0.75, 1.0))
    return m


GROUPS = [
    dict(seed=2, n=9, radius=0.24, h0=0.8, h1=1.08, broken=0, grass=8),
    dict(seed=3, n=6, radius=0.25, h0=0.68, h1=1.02, broken=0, grass=6),
    dict(seed=4, n=5, radius=0.26, h0=0.58, h1=0.95, broken=1, lean=(0.1, 0.45), grass=7),
    dict(seed=8, n=3, radius=0.18, h0=0.72, h1=0.98, broken=0, lean=(0.25, 0.55), grass=9),
]


def card_group(k):
    """sparse, ragged, several heights: the far tile must have holes and a thin outline"""
    r = rng(400 + k)
    m = Mesh()
    n = 11 + k % 4 * 3
    for i in range(n):
        x = r.uniform(-0.55, 0.55) * (0.75 + 0.25 * r.random())
        base = np.array([x, r.uniform(-0.3, 0.3), -0.02])
        out = norm(np.array([x * 1.2 + r.uniform(-0.5, 0.7), r.uniform(-0.6, 0.6), 0.0]))
        h = r.uniform(0.6, 1.1) * (1.0 - 0.25 * abs(x))
        stalk(m, rng(5000 + k * 100 + i), base, h, out, r.uniform(0.05, 0.3), 0, broken=(i == 0 and k % 3 == 0), tone=r.uniform(0.85, 1.1))
    for i in range(14):
        x = r.uniform(-0.55, 0.55)
        leaf(m, rng(9000 + k * 100 + i), np.array([x, r.uniform(-0.3, 0.3), -0.02]), r.uniform(0.4, 0.8), 0, r.uniform(0.75, 1.0))
    return m


def place(m, x, y, s, yaw):
    o = Mesh()
    c, sn = math.cos(yaw), math.sin(yaw)

    def rot(v):
        return (v[0] * c - v[1] * sn, v[0] * sn + v[1] * c, v[2])

    for i, p in enumerate(m.p):
        q = rot(p)
        o.v((q[0] * s + x, q[1] * s + y, q[2] * s), rot(m.n[i]), m.uv[i], m.c[i], m.uv1[i])
    o.tri = list(m.tri)
    return o


def merge(ms):
    o = Mesh()
    for m in ms:
        b = len(o.p)
        o.p += m.p; o.n += m.n; o.uv += m.uv; o.c += m.c; o.uv1 += m.uv1
        o.tri += [(a + b, c + b, d + b) for a, c, d in m.tri]
    return o


def main(tex, out, prev):
    import bpy
    os.makedirs(prev, exist_ok=True)
    nodes, meta = {}, {"variants": [], "card": {"w": CARD_W, "h": CARD_H, "cols": 4, "rows": 2}}
    lods = []
    for i, g in enumerate(GROUPS):
        pair = [group(lod=k, **g) for k in (0, 1)]
        lods.append(pair)
        for k in (0, 1):
            nodes[f"w{i}_lod{k}"] = {"wheat": pair[k]}
        meta["variants"].append({"tris": [pair[0].ntri, pair[1].ntri], "stalks": g["n"]})
        print("variant wheat", i, meta["variants"][-1], flush=True)
    write_glb(f"{out}/wheat.glb", nodes, extras=meta)
    with open(f"{out}/wheat.json", "w") as f:
        json.dump(meta, f, indent=1)

    TW, TH = 512, 512
    atlas = np.zeros((TH * 2, TW * 4, 4), np.float32)
    for k in range(8):
        scene = bl_reset()
        bl_object("g", card_group(k), material(tex, "wheat_parts", "albedo"))
        ortho_cam(scene, 0, CARD_H / 2, CARD_H)
        bl_cycles(scene, TW, TH, samples=16, transparent=True)
        scene.render.filepath = "/tmp/c.png"
        bpy.ops.render.render(write_still=True)
        a = load_png("/tmp/c.png")
        a[..., :3] = dilate(a[..., :3], a[..., 3], 0.3)
        atlas[(k // 4) * TH:(k // 4 + 1) * TH, (k % 4) * TW:(k % 4 + 1) * TW] = a
    save_png(f"{out}/wheat_cards.png", atlas)

    def shot(name, m, view, res, tilt=0.0, persp=None):
        scene = bl_reset()
        bl_object("g", m, material(tex, "wheat_parts", "lit"))
        light_scene(scene)
        if persp:
            cam = bpy.data.cameras.new("c"); cam.lens = 30
            co = bpy.data.objects.new("c", cam); scene.collection.objects.link(co)
            co.location = persp[0]; co.rotation_euler = persp[1]; scene.camera = co
        else:
            ortho_cam(scene, *view, tilt=tilt)
        bl_cycles(scene, res[0], res[1], samples=24, transparent=True)
        scene.render.filepath = "/tmp/p.png"
        bpy.ops.render.render(write_still=True)
        on_grey("/tmp/p.png", f"{prev}/{name}.png")

    # reference-like dense clump built from the variants
    r = rng(1)
    clump = merge([place(lods[i % 2][0], r.uniform(-0.18, 0.18), r.uniform(-0.18, 0.18), r.uniform(0.95, 1.2), r.uniform(0, 7)) for i in range(5)])
    shot("wheat_clump", clump, (0, 0.66, 1.55), (1024, 1024), tilt=0.12)
    row = merge([place(lods[i][0], -1.2 + i * 0.8, 0, 1.0, 0) for i in range(4)])
    shot("wheat_variants", row, (0, 0.6, 3.4), (1400, 700), tilt=0.1)
    field = []
    for i in range(520):
        x, y = r.uniform(-6, 6), r.uniform(0, 14)
        d = math.sin(x * 0.9 + 1.3) * math.sin(y * 0.6 + 0.4) + 0.5 * math.sin(x * 2.1 + y * 1.7)
        if d < -0.15:
            continue
        v = r.integers(4)
        field.append(place(lods[v][0 if y < 5 else 1], x, y, lerp(0.65, 1.15, min(max((d + 0.15), 0), 1)), r.uniform(0, 7)))
    shot("wheat_field", merge(field), None, (1400, 788), persp=((0, -2.2, 1.65), (math.radians(80), 0, 0)))
    at = load_png(f"{out}/wheat_cards.png")
    al = at[..., 3:4]
    save_png(f"{prev}/wheat_cards.png", at[..., :3] * al + np.array((0.83, 0.82, 0.8)) * (1 - al), alpha=False)


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]
    main(a[0], a[1], a[2])
