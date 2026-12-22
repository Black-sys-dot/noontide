"""Shared helpers for the NOONTIDE flora scripts (run inside Blender's Python: bpy + numpy).

Everything is authored Z-up (Blender) and written to GLB as Y-up. A `Mesh` carries the attributes the game shaders read:
  POSITION, NORMAL, TEXCOORD_0, COLOR_0 (rgb = linear tint / baked occlusion, a = wind sway weight), TEXCOORD_1 (x = rough-bark blend or translucency scale)
"""
import json
import math
import os
import struct

import numpy as np


def rng(seed):
    return np.random.default_rng(seed)


def norm(v):
    v = np.asarray(v, dtype=float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else np.array([0.0, 0.0, 1.0])


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def srgb_lin(c):
    """sRGB 0..255 triple -> linear 0..1"""
    c = np.asarray(c, dtype=float) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


class Mesh:
    def __init__(self):
        self.p, self.n, self.uv, self.c, self.uv1, self.tri = [], [], [], [], [], []

    def v(self, p, n, uv, c=(1, 1, 1, 0), uv1=(0, 0)):
        self.p.append(tuple(p)); self.n.append(tuple(n)); self.uv.append(tuple(uv)); self.c.append(tuple(c)); self.uv1.append(tuple(uv1))
        return len(self.p) - 1

    def quad(self, a, b, c, d):
        self.tri.append((a, b, c)); self.tri.append((a, c, d))

    @property
    def ntri(self):
        return len(self.tri)


def tube(m, pts, radii, sides, col=(1, 1, 1), sway=(0, 0), v_scale=1.0, blend=None, cap=False, u_rep=1.0, v0=0.0):
    """Tapered tube along a polyline. `col` may be a function of the point index; `blend` a function(point)->uv1.x."""
    pts = [np.asarray(p, float) for p in pts]
    n = len(pts)
    ref = np.array([1.0, 0.0, 0.0])
    rings, acc = [], v0
    for i in range(n):
        t = norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        a = ref - t * np.dot(ref, t)
        if np.linalg.norm(a) < 1e-3:
            a = np.array([0.0, 1.0, 0.0]) - t * t[1]
        a = norm(a); b = np.cross(t, a); ref = a
        if i:
            acc += float(np.linalg.norm(pts[i] - pts[i - 1]))
        k = i / max(n - 1, 1)
        cc = col(i) if callable(col) else col
        r = radii[i]
        ring = []
        for s in range(sides + 1):
            ang = s / sides * math.tau
            nr = a * math.cos(ang) + b * math.sin(ang)
            rr = r(ang) if callable(r) else r
            ring.append(m.v(pts[i] + nr * rr, nr, (s / sides * u_rep, acc * v_scale), (cc[0], cc[1], cc[2], lerp(sway[0], sway[1], k)),
                            (blend(pts[i], ang) if blend else 0.0, 0.0)))
        rings.append(ring)
    for i in range(n - 1):
        for s in range(sides):
            m.quad(rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s])
    if cap:
        t = norm(pts[-1] - pts[-2])
        tip = m.v(pts[-1] + t * 0.02, t, (0.5, acc * v_scale), (1, 1, 1, sway[1]))
        for s in range(sides):
            m.tri.append((rings[-1][s], rings[-1][s + 1], tip))


# ---------------------------------------------------------------- GLB writer
def write_glb(path, nodes, extras=None):
    """nodes: {node_name: {primitive_name: Mesh}}. One glTF mesh per node, one primitive (+ named material) per Mesh."""
    blob = bytearray()
    views, accessors, meshes, gnodes, materials = [], [], [], [], []
    mat_index = {}

    def add(arr, ctype, gtype, target=34962, minmax=False, normalized=False):
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        data = arr.tobytes()
        blob.extend(data)
        views.append({"buffer": 0, "byteOffset": off, "byteLength": len(data), "target": target})
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": int(arr.shape[0]), "type": gtype}
        if normalized:
            acc["normalized"] = True
        if minmax:
            acc["min"] = arr.min(0).tolist(); acc["max"] = arr.max(0).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    def yup(a):
        return np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1).astype(np.float32)

    for name, prims in nodes.items():
        out = []
        for pname, m in prims.items():
            if not m.tri:
                continue
            if pname not in mat_index:
                mat_index[pname] = len(materials); materials.append({"name": pname})
            P = yup(np.asarray(m.p, np.float32))
            N = np.asarray(m.n, np.float32)
            N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
            C = (np.clip(np.asarray(m.c, np.float32), 0, 1) * 65535 + 0.5).astype(np.uint16)
            idx = np.asarray(m.tri, np.uint32).reshape(-1)
            idx = idx.astype(np.uint16) if len(m.p) < 65535 else idx
            out.append({
                "attributes": {
                    "POSITION": add(P, 5126, "VEC3", minmax=True),
                    "NORMAL": add(yup(N), 5126, "VEC3"),
                    "TEXCOORD_0": add(np.asarray(m.uv, np.float32), 5126, "VEC2"),
                    "COLOR_0": add(C, 5123, "VEC4", normalized=True),
                    "TEXCOORD_1": add(np.asarray(m.uv1, np.float32), 5126, "VEC2"),
                },
                "indices": add(idx, 5123 if idx.dtype == np.uint16 else 5125, "SCALAR", 34963),
                "material": mat_index[pname],
            })
        meshes.append({"name": name, "primitives": out})
        gnodes.append({"name": name, "mesh": len(meshes) - 1})
    while len(blob) % 4:
        blob.append(0)
    doc = {"asset": {"version": "2.0", "generator": "noontide tools/flora"}, "scene": 0,
           "scenes": [{"nodes": list(range(len(gnodes))), "extras": extras or {}}], "nodes": gnodes, "meshes": meshes, "materials": materials,
           "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(blob), 0x004E4942)); f.write(bytes(blob))


# ---------------------------------------------------------------- Blender side
def bl_reset():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def bl_object(name, m, mat, coll=None):
    import bpy
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in m.p], [], m.tri)
    me.uv_layers.new(name="uv")
    me.color_attributes.new("col", "FLOAT_COLOR", "CORNER")
    me.color_attributes.new("aux", "FLOAT_COLOR", "CORNER")
    # fetch after all layers exist: adding a layer reallocates and leaves earlier references dangling
    uv, col, aux = me.uv_layers["uv"], me.color_attributes["col"], me.color_attributes["aux"]
    li = 0
    for t in m.tri:
        for vi in t:
            # image rows are top-down in the game (flipY false) and bottom-up in Blender
            uv.data[li].uv = (m.uv[vi][0], 1.0 - m.uv[vi][1])
            col.data[li].color = m.c[vi]
            aux.data[li].color = (m.uv1[vi][0], m.uv1[vi][1], 0, 1)
            li += 1
    me.normals_split_custom_set_from_vertices([tuple(norm(n)) for n in m.n])
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


def bl_cycles(scene, w, h, samples=16, transparent=True, raw=False, threads=0):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.transparent_max_bounces = 64
    scene.cycles.max_bounces = 4
    scene.cycles.filter_width = 1.3
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.view_settings.view_transform = "Raw" if raw else "Standard"
    scene.view_settings.look = "None"
    scene.render.dither_intensity = 0.0


def load_png(path):
    """-> float array (h, w, 4), top row first, values as stored"""
    import bpy
    im = bpy.data.images.load(path, check_existing=False)
    im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1].copy()


def save_png(path, arr, alpha=True):
    """arr (h, w, 3|4) top row first, values as they should be stored (pure zlib: Blender's Python has no PIL)"""
    import zlib
    n = 4 if alpha else 3
    a = (np.clip(arr[..., :n], 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w = a.shape[:2]
    # "up" filter: big win on painted textures
    f = a.astype(np.int16)
    f[1:] -= a[:-1].astype(np.int16)
    raw = np.concatenate([np.full((h, 1), 2, np.uint8), (f & 255).astype(np.uint8).reshape(h, -1)], 1).tobytes()

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if alpha else 2, 0, 0, 0))
                 + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def dilate(rgb, alpha, thresh=0.5):
    """push-pull fill of transparent texels with nearby opaque colour so mips do not darken the leaf edges"""
    solid = (alpha > thresh).astype(np.float32)[..., None]
    if not solid.any():
        return rgb
    levels = [(rgb * solid, solid)]
    while min(levels[-1][0].shape[:2]) > 1:
        c, w = levels[-1]
        h2, w2 = (c.shape[0] + 1) // 2, (c.shape[1] + 1) // 2
        cp = np.zeros((h2 * 2, w2 * 2, 3), np.float32); wp = np.zeros((h2 * 2, w2 * 2, 1), np.float32)
        cp[:c.shape[0], :c.shape[1]] = c; wp[:w.shape[0], :w.shape[1]] = w
        cs = cp[0::2, 0::2] + cp[1::2, 0::2] + cp[0::2, 1::2] + cp[1::2, 1::2]
        ws = wp[0::2, 0::2] + wp[1::2, 0::2] + wp[0::2, 1::2] + wp[1::2, 1::2]
        levels.append((cs / np.maximum(ws, 1), np.minimum(ws, 1)))
    out = levels[-1][0]
    for c, w in levels[-2::-1]:
        up = out.repeat(2, 0).repeat(2, 1)[:c.shape[0], :c.shape[1]]
        out = np.where(w > 0, c / np.maximum(w, 1e-6), up)
    return out.astype(np.float32)
