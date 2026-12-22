"""Birches: 4 variants x 3 LODs (trunk, limbs, weeping twigs, leaf-spray cards) + a 2-view impostor atlas + Cycles previews.
Usage: blender -b --python trees.py -- <tex_dir> <out_dir> <preview_dir> [samples]"""
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa: E402,F403
from atlas import LEAF_W, LEAF_H, STRANDS, CLUSTERS, EYES  # noqa: E402

UP = np.array([0.0, 0.0, 1.0])

VARIANTS = [
    # tall weeping, eyed
    dict(name="tall", seed=11, H=12.0, r0=0.25, nl=19, t0=0.34, reach=0.28, droop=1.0, hang=1.12, strands=300, clusters=140, lean=(0.0, 0.0), wind=0.0, eyes=4),
    # medium, fuller
    dict(name="medium", seed=23, H=9.0, r0=0.18, nl=17, t0=0.3, reach=0.29, droop=0.8, hang=0.85, strands=250, clusters=150, lean=(0.25, -0.1), wind=0.0, eyes=0),
    # young, thin, upright
    dict(name="young", seed=37, H=6.0, r0=0.095, nl=13, t0=0.3, reach=0.23, droop=0.55, hang=0.75, strands=130, clusters=80, lean=(-0.1, 0.1), wind=0.0, eyes=0),
    # windswept: leaning, crown dragged to +x
    dict(name="windswept", seed=53, H=8.5, r0=0.18, nl=17, t0=0.34, reach=0.31, droop=0.75, hang=0.8, strands=220, clusters=110, lean=(1.3, 0.2), wind=1.0, eyes=0),
]


def tile_uv(rect, u, v):
    x, y, w, h = rect
    return ((x + 1.5 + u * (w - 3)) / LEAF_W, (y + 1.5 + v * (h - 3)) / LEAF_H)


class Tree:
    def __init__(self, o):
        self.o = o
        r = self.r = rng(o["seed"])
        H = o["H"]
        # trunk spine
        n = 26
        ph = r.uniform(0, 7, 4)
        self.trunk = []
        for i in range(n):
            t = i / (n - 1)
            bend = t ** 1.6
            x = o["lean"][0] * bend + math.sin(t * 5.1 + ph[0]) * 0.012 * H * t + math.sin(t * 11 + ph[1]) * 0.004 * H
            y = o["lean"][1] * bend + math.sin(t * 4.3 + ph[2]) * 0.012 * H * t + math.sin(t * 13 + ph[3]) * 0.003 * H
            self.trunk.append(np.array([x, y, -0.12 + t * (H * 0.96 + 0.12)]))
        self.limbs, self.seconds, self.strands = [], [], []
        az = r.uniform(0, 7)
        for k in range(o["nl"]):
            f = (k + r.uniform(0, 0.7)) / o["nl"]
            t = o["t0"] + (0.95 - o["t0"]) * f
            az += 2.39996 + r.uniform(-0.35, 0.35)
            base = self.trunk_at(t)
            prof = 0.55 + 0.45 * math.sin(math.pi * min(0.2 + f * 0.8, 1.0)) - 0.25 * f * f
            L = H * o["reach"] * prof * r.uniform(0.82, 1.18)
            d = np.array([math.cos(az), math.sin(az), 0.0])
            if o["wind"]:
                L *= 1.0 + 0.28 * d[0]
            elev = math.radians(lerp(34, 66, f) + r.uniform(-9, 9))
            d = d * math.cos(elev) + UP * math.sin(elev)
            pts = self.grow(base, d, L, 7, droop=0.95 * o["droop"], jit=0.22)
            self.limbs.append(dict(pts=pts, r=min(self.trunk_r(t) * 0.55, o["r0"] * 0.34), L=L, f=f))
        top = self.trunk_at(1.0)
        for k in range(3):
            a = k * 2.1 + r.uniform(0, 1)
            d = norm(np.array([math.cos(a) * 0.45, math.sin(a) * 0.45, 1.0]))
            pts = self.grow(self.trunk_at(0.93 - 0.03 * k), d, H * 0.1, 6, droop=0.5, jit=0.12)
            self.limbs.append(dict(pts=pts, r=self.trunk_r(0.93) * 0.6, L=H * 0.1, f=1.0))
        for li, lb in enumerate(self.limbs):
            for k, s in enumerate((0.3, 0.5, 0.68, 0.86)):
                base = along(lb["pts"], min(s + r.uniform(-0.07, 0.07), 0.98))
                tg = norm(along(lb["pts"], min(s + 0.1, 1.0)) - along(lb["pts"], max(s - 0.1, 0.0)))
                a = math.atan2(tg[1], tg[0]) + (1 if (k + li) % 2 else -1) * r.uniform(0.6, 1.3)
                d = norm(np.array([math.cos(a), math.sin(a), r.uniform(0.0, 0.8)]))
                L = lb["L"] * r.uniform(0.28, 0.5)
                pts = self.grow(base, d, L, 5, droop=1.2 * o["droop"], jit=0.18)
                self.seconds.append(dict(pts=pts, r=lb["r"] * 0.38, L=L, f=lb["f"]))
        hosts = self.seconds + self.limbs
        nst = int(o["strands"] * 0.62)
        for i in range(nst):
            hb = hosts[r.integers(len(hosts))]
            s = 1.0 if r.random() < 0.3 else r.uniform(0.4, 1.0)
            base = along(hb["pts"], s)
            out = base - self.trunk_at(min(max(base[2] / H, 0), 1))
            out[2] = 0
            out = norm(out) if np.linalg.norm(out) > 0.05 else norm(r.uniform(-1, 1, 3))
            d = norm(out * 0.8 + r.uniform(-0.5, 0.5, 3) + UP * 0.25)
            L = H * o["hang"] * r.uniform(0.055, 0.16) * (1.0 - 0.35 * hb["f"])
            L = min(L, max(base[2] - H * 0.2, 0.3) * 1.2)
            pts = self.grow(base, d, L, 6, droop=4.5 * max(o["droop"], 0.75), jit=0.08)
            self.strands.append(dict(pts=pts, r=0.0045 + 0.002 * r.random(), L=L, f=hb["f"]))
        self.make_cards()

    def grow(self, base, d, L, n, droop, jit):
        r = self.r
        p, d = np.array(base, float), norm(d)
        pts = [p.copy()]
        step = L / (n - 1)
        for i in range(1, n):
            s = i / (n - 1)
            d = d - UP * droop * step / max(L, 0.01) * (0.25 + 1.5 * s) * 0.9 + r.uniform(-jit, jit, 3)
            if self.o["wind"]:
                d = d + np.array([1.0, 0.12, 0.0]) * 0.09
            d = norm(d)
            p = p + d * step
            if p[2] < 0.6:
                p[2] = 0.6
            pts.append(p.copy())
        return pts

    def trunk_at(self, t):
        H = self.o["H"]
        return along(self.trunk, min(max((t * H * 0.96 + 0.12) / (H * 0.96 + 0.12), 0), 1))

    def trunk_r(self, t):
        o = self.o
        return o["r0"] * (1.0 - 0.88 * min(max(t, 0), 1) ** 1.25) + 0.008

    def make_cards(self):
        r, o = self.r, self.o
        H = o["H"]
        cards = []
        sc = (H / 10.0) ** 0.45
        ns = o["strands"]
        for i in range(ns):
            if i < len(self.strands):
                st, s = self.strands[i], r.uniform(0.0, 0.3)
            else:
                st, s = self.strands[r.integers(len(self.strands))], r.uniform(0.1, 0.75)
            p = along(st["pts"], s)
            hh = r.uniform(0.75, 1.35) * sc * (0.75 + 0.25 * o["hang"])
            hh = min(hh, max(p[2] - H * 0.17, 0.35))
            tg = norm(along(st["pts"], min(s + 0.4, 1.0)) - p)
            d = norm(-UP * 1.0 + tg * 0.45 + (np.array([0.55, 0.05, 0.0]) if o["wind"] else 0))
            cards.append(dict(p=p + UP * 0.06, d=d, h=hh, w=hh * r.uniform(0.3, 0.37), tile=STRANDS[r.integers(len(STRANDS))], strand=True, yaw=r.uniform(0, math.pi), f=st["f"]))
        hosts = self.seconds * 2 + self.limbs
        top_hosts = [h for h in hosts if h["f"] > 0.6]
        for i in range(o["clusters"]):
            pool = top_hosts if r.random() < 0.4 else hosts
            hb = pool[r.integers(len(pool))]
            s = 1.0 if r.random() < 0.2 else r.uniform(0.45, 1.0)
            p = along(hb["pts"], s) + r.uniform(-0.14, 0.14, 3) * sc
            size = r.uniform(0.44, 0.74) * sc
            cards.append(dict(p=p + UP * size * 0.5, d=norm(-UP + r.uniform(-0.45, 0.45, 3)), h=size, w=size, tile=CLUSTERS[r.integers(len(CLUSTERS))], strand=False, yaw=r.uniform(0, math.pi), f=hb["f"]))
        # wisps: short narrow sprays past the outer tips, so the outline is feathery instead of a solid edge
        for i in range(int(o["strands"] * 0.3)):
            st = self.strands[r.integers(len(self.strands))]
            s = r.uniform(0.7, 1.0)
            p = along(st["pts"], s)
            tg = norm(p - along(st["pts"], max(s - 0.4, 0.0)))
            d = norm(tg * r.uniform(0.6, 1.2) - UP * r.uniform(0.1, 0.9) + r.uniform(-0.35, 0.35, 3))
            hh = r.uniform(0.38, 0.72) * sc
            cards.append(dict(p=p, d=d, h=hh, w=hh * r.uniform(0.26, 0.34), tile=STRANDS[r.integers(len(STRANDS))], strand=False, yaw=r.uniform(0, math.pi), f=st["f"]))
        order = r.permutation(len(cards))
        self.cards = [cards[i] for i in order]
        mids = np.array([c["p"] + c["d"] * c["h"] * 0.5 for c in self.cards])
        self.crown_z = float(np.median(mids[:, 2]))
        axis = np.array([self.trunk_at(min(m[2] / H, 1)) for m in mids])
        hd = np.hypot(mids[:, 0] - axis[:, 0], mids[:, 1] - axis[:, 1])
        self.crown_r = float(np.percentile(hd, 75))
        self.crown_c = self.trunk_at(min(self.crown_z / H, 1))[:2] + (np.median(mids[:, :2] - axis[:, :2], axis=0))
        self.rad = float(np.percentile(hd, 92))

    # ------------------------------------------------------------ meshes
    def card(self, m, c, scale, segs):
        r = self.r
        H = self.o["H"]
        h, w = c["h"] * scale, c["w"] * scale
        d = c["d"]
        right = norm(np.cross(d, np.array([math.cos(c["yaw"]), math.sin(c["yaw"]), 0.0])))
        face = norm(np.cross(right, d))
        p0 = c["p"] - d * (h - c["h"]) * 0.3
        mid = p0 + d * h * 0.5
        axis = self.trunk_at(min(max(mid[2] / H, 0), 1))
        outv = mid - axis
        depth = min(math.hypot(outv[0], outv[1]) / max(self.rad, 0.3), 1.0)
        height = min(max((mid[2] - H * 0.2) / (H * 0.75), 0), 1)
        ao = 0.62 + 0.36 * smooth(0.1, 0.85, depth) + 0.16 * height
        k = (hash_(c["p"]) % 1000) / 1000.0
        tint = np.array([1.0, 1.0, 1.0])
        if k < 0.14:
            tint = np.array([0.86, 0.96, 0.95])     # green-grey clumps
        elif k < 0.26:
            tint = np.array([0.94, 0.86, 0.78])     # dull straw
        elif k < 0.4:
            tint = np.array([1.08, 1.08, 1.1])      # pale
        tint = np.clip(tint * ao * (0.9 + 0.2 * (k * 7.3 % 1)), 0, 1)
        rows = []
        for i in range(segs + 1):
            v = i / segs
            bend = face * math.sin(v * math.pi) * w * 0.18
            row = []
            for u in (0.0, 1.0):
                p = p0 + d * h * v + right * (u - 0.5) * w + bend * (1 if segs > 1 else 0)
                ax = self.trunk_at(min(max((p[2] - 0.7) / H, 0), 1))
                nb = norm(np.array([(p - ax)[0], (p - ax)[1], (p[2] - self.crown_z) * 0.55]))
                nn = norm(nb * 0.85 + face * (0.3 if np.dot(face, nb) > 0 else -0.3) + UP * 0.3)
                uu = u if int(k * 10) % 2 else 1 - u
                sway = min(0.45 + 0.55 * v * (1.0 if c["strand"] else 0.4), 1.0)
                row.append(m.v(p, nn, tile_uv(c["tile"], uu, v), (tint[0], tint[1], tint[2], sway), (1.0, 0)))
            rows.append(row)
        for i in range(segs):
            m.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0])

    def wood_col(self, radius):
        k = smooth(self.o["r0"] * 0.2, self.o["r0"] * 0.5, radius)
        return tuple(lerp(np.array([0.24, 0.19, 0.14]), np.array([1.0, 1.0, 1.0]), k))

    def lod(self, level):
        o, H = self.o, self.o["H"]
        bark, leafm = Mesh(), Mesh()
        sides = (16, 10, 6)[level]
        idx = [list(range(26)), [0, 1, 2, 4, 7, 10, 13, 16, 19, 22, 25], [0, 2, 8, 14, 20, 25]][level]
        pts = [self.trunk[i] for i in idx]
        ph = self.o["seed"]

        def rad(i):
            p = pts[i]
            t = max(p[2], 0) / (H * 0.96)
            base = self.trunk_r(t)
            flare = math.exp(-max(p[2], 0) / (0.028 * H))
            return lambda a: base * (1 + flare * (0.75 + 1.1 * max(math.sin(a * 5 + ph) * math.sin(a * 2 + 1.7 * ph), -0.25)))

        rz = H * 0.13
        blend = lambda p, a: 1.0 - smooth(rz * 0.45, rz, p[2] + math.sin(a * 3 + ph) * rz * 0.25 + math.sin(a * 7) * rz * 0.12)
        tube(bark, pts, [rad(i) for i in range(len(pts))], sides,
             col=lambda i: self.wood_col(max(self.trunk_r(pts[i][2] / H) * 1.6, o["r0"] * 0.3)), sway=(0.0, 0.22),
             v_scale=0.5, blend=blend, u_rep=1.0)

        def branch(b, npts, ns, sway, r1=0.2):
            ids = np.linspace(0, len(b["pts"]) - 1, npts).round().astype(int)
            p = [b["pts"][i] for i in ids]
            rr = [lerp(b["r"], b["r"] * r1, i / (npts - 1)) for i in range(npts)]
            tube(bark, p, rr, ns, col=lambda i: self.wood_col(rr[i] * 1.15), sway=sway, v_scale=0.6, u_rep=1.0, v0=b["L"])

        for i, lb in enumerate(self.limbs):
            if level == 2 and i % 2:
                continue
            branch(lb, (9, 6, 4)[level], (6, 5, 3)[level], (0.18, 0.42))
        for i, sb in enumerate(self.seconds):
            if level == 2 and i % 4:
                continue
            branch(sb, (5, 4, 3)[level], (4, 3, 3)[level], (0.35, 0.55))
        if level == 0:
            for st in self.strands:   # only the upper run of each twig: the leaf cards carry it on, bare tips read as black wires
                branch(dict(pts=[along(st["pts"], i / 5 * 0.62) for i in range(6)], r=st["r"], L=st["L"]), 6, 3, (0.45, 0.8), r1=0.3)
        keep, scale, segs = [(1.0, 1.0, 3), (0.8, 1.1, 2), (0.45, 1.4, 1)][level]
        n = 0
        acc = 0.0
        for c in self.cards:
            acc += keep
            if acc < 1.0:
                continue
            acc -= 1.0
            sg = segs if c["strand"] else 1
            self.card(leafm, c, scale, sg)
            n += 1
        if level < 2 and o["eyes"]:
            self.eyes(leafm)
        return {"bark": bark, "leaf": leafm}

    def eyes(self, m):
        r = rng(self.o["seed"] + 5)
        H = self.o["H"]
        for k in range(self.o["eyes"]):
            z = H * (0.14 + 0.085 * k) + r.uniform(-0.15, 0.15)
            a = -math.pi / 2 + (0.0, 1.9, -1.6, 3.0)[k % 4] + r.uniform(-0.3, 0.3)
            t = z / (H * 0.96)
            rad = self.trunk_r(t)
            w = rad * r.uniform(1.7, 2.9)
            h = w * r.uniform(0.62, 1.05)
            c = self.trunk_at(z / H)
            roll = r.uniform(-0.34, 0.34)
            tile = EYES[k % len(EYES)]
            mirror = r.random() < 0.5
            grid = []
            for i in range(4):
                v = i / 3
                row = []
                for j in range(6):
                    u = j / 5
                    ang = a + (u - 0.5) * w / rad
                    zz = z + (0.5 - v) * h + (u - 0.5) * w * roll
                    n = np.array([math.cos(ang), math.sin(ang), 0.0])
                    bulge = 1.035 + 0.05 * math.sin(u * math.pi) * math.sin(v * math.pi)
                    cc = self.trunk_at(zz / H)
                    p = np.array([cc[0], cc[1], zz]) + n * self.trunk_r(zz / (H * 0.96)) * bulge * (1 + math.exp(-max(zz, 0) / (0.028 * H)) * 0.9)
                    row.append(m.v(p, n, tile_uv(tile, 1 - u if mirror else u, v), (0.95, 0.95, 0.95, 0.22 * zz / H), (0.0, 0)))
                grid.append(row)
            for i in range(3):
                for j in range(5):
                    m.quad(grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j])


def along(pts, t):
    k = min(max(t, 0.0), 1.0) * (len(pts) - 1)
    i = min(int(k), len(pts) - 2)
    return pts[i] + (pts[i + 1] - pts[i]) * (k - i)


def hash_(p):
    return abs(int(p[0] * 7919 + p[1] * 6271 + p[2] * 4447))


# ---------------------------------------------------------------- Blender materials
def img(nt, path, data=False):
    import bpy
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(path, check_existing=True)
    if data:
        n.image.colorspace_settings.name = "Non-Color"
    return n


def material(tex, kind, mode):
    """mode: 'lit' (preview), 'albedo' or 'normal' (impostor passes)"""
    import bpy
    mat = bpy.data.materials.new(f"{kind}_{mode}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    col = nt.nodes.new("ShaderNodeAttribute"); col.attribute_name = "col"
    aux = nt.nodes.new("ShaderNodeAttribute"); aux.attribute_name = "aux"
    sep = nt.nodes.new("ShaderNodeSeparateColor"); L(aux.outputs["Color"], sep.inputs[0])

    def mix(fac, a, b, blend="MIX"):
        n = nt.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = blend
        if isinstance(fac, float):
            n.inputs["Factor"].default_value = fac
        else:
            L(fac, n.inputs["Factor"])
        L(a, n.inputs["A"]); L(b, n.inputs["B"])
        return n.outputs["Result"]

    alpha = None
    if kind == "bark":
        base = mix(sep.outputs[0], img(nt, f"{tex}/bark_white.png").outputs["Color"], img(nt, f"{tex}/bark_rough.png").outputs["Color"])
    else:
        t = img(nt, f"{tex}/{kind}_albedo.png")
        base = t.outputs["Color"]
        g = nt.nodes.new("ShaderNodeMath"); g.operation = "GREATER_THAN"; g.inputs[1].default_value = 0.4
        L(t.outputs["Alpha"], g.inputs[0])
        alpha = g.outputs[0]
    base = mix(1.0, base, col.outputs["Color"], "MULTIPLY")
    if mode == "lit":
        dif = nt.nodes.new("ShaderNodeBsdfDiffuse"); L(base, dif.inputs["Color"])
        sh = dif.outputs[0]
        if kind != "bark":
            tr = nt.nodes.new("ShaderNodeBsdfTranslucent"); L(base, tr.inputs["Color"])
            ms = nt.nodes.new("ShaderNodeMixShader"); ms.inputs[0].default_value = 0.34
            L(sh, ms.inputs[1]); L(tr.outputs[0], ms.inputs[2])
            sh = ms.outputs[0]
            em = nt.nodes.new("ShaderNodeEmission"); L(base, em.inputs["Color"]); em.inputs["Strength"].default_value = 0.12
            ad = nt.nodes.new("ShaderNodeAddShader"); L(sh, ad.inputs[0]); L(em.outputs[0], ad.inputs[1])
            sh = ad.outputs[0]
    else:
        em = nt.nodes.new("ShaderNodeEmission")
        if mode == "albedo":
            L(base, em.inputs["Color"])
        else:
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            # custom (bent) normals in world space; views are yawed by rotating the object, so camera space = (x, z, -y)
            nn = nt.nodes.new("ShaderNodeNormalMap"); nn.space = "OBJECT"
            tc = nt.nodes.new("ShaderNodeAttribute"); tc.attribute_name = "bent"
            vt = nt.nodes.new("ShaderNodeVectorTransform"); vt.vector_type = "NORMAL"; vt.convert_from = "OBJECT"; vt.convert_to = "WORLD"
            L(tc.outputs["Vector"], vt.inputs[0])
            s = nt.nodes.new("ShaderNodeSeparateXYZ"); L(vt.outputs[0], s.inputs[0])
            c = nt.nodes.new("ShaderNodeCombineColor")
            for sock, ci, k in ((s.outputs["X"], 0, 0.5), (s.outputs["Z"], 1, 0.5), (s.outputs["Y"], 2, -0.5)):
                m1 = nt.nodes.new("ShaderNodeMath"); m1.operation = "MULTIPLY_ADD"
                L(sock, m1.inputs[0]); m1.inputs[1].default_value = k; m1.inputs[2].default_value = 0.5
                L(m1.outputs[0], c.inputs[ci])
            L(c.outputs[0], em.inputs["Color"])
        sh = em.outputs[0]
    if alpha is not None:
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        ms = nt.nodes.new("ShaderNodeMixShader")
        L(alpha, ms.inputs[0]); L(tr.outputs[0], ms.inputs[1]); L(sh, ms.inputs[2])
        sh = ms.outputs[0]
    L(sh, out.inputs[0])
    return mat


def add_bent(ob, m):
    a = ob.data.attributes.new("bent", "FLOAT_VECTOR", "POINT")
    a.data.foreach_set("vector", np.asarray(m.n, np.float32).reshape(-1))


def scene_with(tex, lods, mode, yaw=0.0, at=(0, 0, 0)):
    import bpy
    obs = []
    for kind, m in (("bark", lods["bark"]), ("birch_leaf", lods["leaf"])):
        if not m.tri:
            continue
        ob = bl_object(kind, m, material(tex, kind, mode))
        add_bent(ob, m)
        ob.rotation_euler = (0, 0, yaw)
        ob.location = at
        obs.append(ob)
    return obs


def ortho_cam(scene, cx, cz, size, tilt=0.0):
    import bpy
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = size; cam.clip_end = 1000
    co = bpy.data.objects.new("c", cam); scene.collection.objects.link(co)
    co.location = (cx, -100, cz + 100 * math.tan(tilt)); co.rotation_euler = (math.pi / 2 - tilt, 0, 0)
    scene.camera = co
    return co


def light_scene(scene, ground=True):
    import bpy
    w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.62, 0.66, 0.74, 1); bg.inputs["Strength"].default_value = 0.95
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 3.4; sun.color = (1.0, 0.93, 0.8); sun.angle = 0.05
    so = bpy.data.objects.new("s", sun); scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(46), 0, math.radians(-38))


def on_grey(path, out, bg=(0.83, 0.82, 0.80)):
    a = load_png(path)
    al = a[..., 3:4]
    save_png(out, a[..., :3] * al + np.array(bg) * (1 - al), alpha=False)


def main(tex, out, prev, samples=24, only=None):
    import bpy
    os.makedirs(prev, exist_ok=True)
    trees = [Tree(v) for v in VARIANTS]
    nodes, meta = {}, {"variants": []}
    lods_all = []
    for vi, t in enumerate(trees):
        lods = [t.lod(k) for k in range(3)]
        lods_all.append(lods)
        for k in range(3):
            nodes[f"v{vi}_lod{k}"] = lods[k]
        allp = np.array(lods[0]["bark"].p + lods[0]["leaf"].p)
        width = float(2 * max(np.abs(allp[:, 0]).max(), np.abs(allp[:, 1]).max()))
        top = float(allp[:, 2].max())
        quad_h = max(top * 1.02 + 0.1, width / 0.75 * 1.02)
        meta["variants"].append(dict(name=t.o["name"], height=t.o["H"], top=top, trunkR=t.trunk_r(1.3 / t.o["H"]),
                                     crownR=t.crown_r, crownZ=t.crown_z, crownX=float(t.crown_c[0]), crownY=float(t.crown_c[1]),
                                     quadH=quad_h, tris=[lods[k]["bark"].ntri + lods[k]["leaf"].ntri for k in range(3)],
                                     bark=[lods[k]["bark"].ntri for k in range(3)]))
        print("variant", t.o["name"], meta["variants"][-1], flush=True)
    write_glb(f"{out}/birch.glb", nodes, extras=meta)

    # impostor atlas: 8 yaw views across, one row per variant
    TW, TH, NV = 192, 256, 8
    alb = np.zeros((TH * 4, TW * NV, 4), np.float32)
    nrm = np.zeros((TH * 4, TW * NV, 4), np.float32)
    for vi, t in enumerate(trees):
        qh = meta["variants"][vi]["quadH"]
        for view in range(NV):
            for mode, dst in (("albedo", alb), ("normal", nrm)):
                scene = bl_reset()
                scene_with(tex, lods_all[vi][0], mode, view * math.tau / NV)
                ortho_cam(scene, 0, qh / 2 - 0.05, qh)
                bl_cycles(scene, TW * 2, TH * 2, samples=6, transparent=True, raw=(mode == "normal"))
                scene.render.filepath = "/tmp/imp.png"
                bpy.ops.render.render(write_still=True)
                a = load_png("/tmp/imp.png")
                al = a[..., 3:4]
                pm = a[..., :3] * al
                pm = pm[0::2, 0::2] + pm[1::2, 0::2] + pm[0::2, 1::2] + pm[1::2, 1::2]
                al = al[0::2, 0::2] + al[1::2, 0::2] + al[0::2, 1::2] + al[1::2, 1::2]
                rgb = dilate(pm / np.maximum(al, 1e-5), al[..., 0] / 4, 0.2)
                dst[vi * TH:(vi + 1) * TH, view * TW:(view + 1) * TW] = np.dstack([rgb, al / 4])
    save_png(f"{out}/birch_imp_albedo.png", alb)
    save_png(f"{out}/birch_imp_n.png", nrm[..., :3], alpha=False)
    with open(f"{out}/birch.json", "w") as f:
        json.dump(meta, f, indent=1)

    # previews: each variant LOD0 (reference-like framing), LOD1/2 of the tall one, a trunk close-up
    def shot(name, lods, view, res=(1024, 1024), yaw=0.0):
        scene = bl_reset()
        scene_with(tex, lods, "lit", yaw)
        light_scene(scene)
        ortho_cam(scene, *view)
        bl_cycles(scene, res[0], res[1], samples=samples, transparent=True)
        scene.render.filepath = "/tmp/p.png"
        bpy.ops.render.render(write_still=True)
        on_grey("/tmp/p.png", f"{prev}/{name}.png")

    for vi, t in enumerate(trees):
        H = t.o["H"]
        shot(f"birch_v{vi}", lods_all[vi][0], (0, H * 0.49, H * 1.08), res=(1024, 1024))
    H = trees[0].o["H"]
    shot("birch_v0_lod1", lods_all[0][1], (0, H * 0.49, H * 1.08), res=(640, 640))
    shot("birch_v0_lod2", lods_all[0][2], (0, H * 0.49, H * 1.08), res=(640, 640))
    shot("birch_v0_trunk", lods_all[0][0], (0, 2.3, 5.0), res=(768, 768))


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]
    main(a[0], a[1], a[2], int(a[3]) if len(a) > 3 else 24)
