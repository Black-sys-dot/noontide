"""Shared modelling kit for the Surveyor (Blender). Every part is built from explicit rings (clean loops at the joints) with an
explicit bone weight per vertex and a material per face. No image-to-3D."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

V = Vector
LIME = '#b6f000'


def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if a != b else float(x >= b)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def table(t, rows):
    """piecewise-linear lookup: rows = [(t, v0, v1, ...)]"""
    if t <= rows[0][0]: return rows[0][1:]
    for a, b in zip(rows, rows[1:]):
        if t <= b[0]:
            k = (t - a[0]) / (b[0] - a[0])
            return tuple(lerp(x, y, k) for x, y in zip(a[1:], b[1:]))
    return rows[-1][1:]


# ------------------------------------------------------------------ materials: (albedo, roughness, metal, emit strength, grain kind)
MATS = {
    'matte':   ('#343639', 0.78, 0.0, 0.0, 'weave'),    # jacket matte panels
    'gloss':   ('#2e3033', 0.34, 0.0, 0.0, 'leather'),  # jacket glossy panels
    'rib':     ('#2b2d2f', 0.85, 0.0, 0.0, 'none'),     # ribbed knit cuffs / hem / collar
    'glove':   ('#313336', 0.52, 0.0, 0.0, 'leather'),
    'pad':     ('#3b3e42', 0.30, 0.0, 0.0, 'leather'),  # knuckle armour, straps
    'palm':    ('#a6da00', 0.55, 0.0, 0.22, 'leather'), # lime palm panels
    'glow':    ('#b6f000', 0.40, 0.0, 1.35, 'none'),    # piping, dots, emblem
    'dark':    ('#161719', 0.55, 0.0, 0.0, 'none'),     # surround of the glows, seams
    'metal':   ('#9aa0a6', 0.32, 1.0, 0.0, 'none'),     # zips, buckles
    'brass':   ('#b5893a', 0.34, 1.0, 0.0, 'none'),
    'trouser': ('#3a3c40', 0.86, 0.0, 0.0, 'weave'),
    'boot':    ('#2c2e31', 0.46, 0.0, 0.0, 'leather'),
    'sole':    ('#a6da00', 0.60, 0.0, 0.25, 'none'),
    'hair':    ('#2a2b30', 0.42, 0.0, 0.0, 'hair'),
    'hairlime':('#a8dc00', 0.45, 0.0, 0.35, 'hair'),
    'skin':    ('#f2c3a2', 0.62, 0.0, 0.0, 'skin'),
    'lip':     ('#a9685a', 0.55, 0.0, 0.0, 'none'),
    'eyew':    ('#e8ecec', 0.30, 0.0, 0.08, 'none'),
    'iris':    ('#b6f000', 0.25, 0.0, 1.7, 'none'),
    'mapp':    ('#d9cfae', 0.85, 0.0, 0.0, 'weave'),    # map paper
    'tube':    ('#4a4038', 0.55, 0.0, 0.0, 'leather'),
    'liquid':  ('#b6f000', 0.20, 0.0, 0.9, 'none'),
    'glass':   ('#8fa0a0', 0.08, 0.0, 0.0, 'none'),
}
MAT_ORDER = list(MATS)


class Mesh:
    def __init__(self):
        self.v, self.f, self.m, self.w = [], [], [], []

    def vert(self, p, w):
        self.v.append(V(p)); self.w.append(dict(w)); return len(self.v) - 1

    def face(self, idx, mat):
        self.f.append(list(idx)); self.m.append(mat)

    def loft(self, rings, weights, mat, closed=True, cap0=None, cap1=None):
        """rings: list of equal-length point lists. weights: fn(ring_i, seg_j, p) or dict. mat: str or fn(ring_i, seg_j)."""
        n = len(rings[0])
        wf = weights if callable(weights) else ((lambda i, j, p: weights[i]) if isinstance(weights, list) else (lambda i, j, p: weights))
        mf = mat if callable(mat) else (lambda i, j: mat)
        ids = [[self.vert(p, wf(i, j, p)) for j, p in enumerate(r)] for i, r in enumerate(rings)]
        for i in range(len(rings) - 1):
            for j in range(n if closed else n - 1):
                k = (j + 1) % n
                self.face((ids[i][j], ids[i][k], ids[i + 1][k], ids[i + 1][j]), mf(i, j))
        for cap, ring, i, rev in ((cap0, ids[0], 0, True), (cap1, ids[-1], len(rings) - 1, False)):
            if not cap: continue
            c = sum((self.v[x] for x in ring), V()) / n
            ci = self.vert(c, wf(i, 0, c))
            for j in range(n):
                a, b = ring[j], ring[(j + 1) % n]
                self.face((b, a, ci) if rev else (a, b, ci), cap)
        return ids

    def tube(self, path, radii, weights, mat, sides=6, caps=True, flat=1.0, up=None):
        """swept tube along `path`. radii: float or list. flat: squash of the second axis."""
        pts = [V(p) for p in path]
        rad = radii if isinstance(radii, (list, tuple)) else [radii] * len(pts)
        frames = frames_along(pts, up)
        rings = []
        for p, r, (t, a, b) in zip(pts, rad, frames):
            rings.append([p + a * (math.cos(2 * math.pi * j / sides) * r) + b * (math.sin(2 * math.pi * j / sides) * r * flat) for j in range(sides)])
        if callable(weights): weights = [weights(p) for p in pts]
        return self.loft(rings, weights, mat, True, mat if caps else None, mat if caps else None)

    def box(self, c, x, y, z, weights, mat, p=4.0, seg=10, rows=(-1, -0.8, -0.35, 0.35, 0.8, 1)):
        """rounded box (superellipsoid): centre c, half-axis vectors x, y, z."""
        c, x, y, z = V(c), V(x), V(y), V(z)
        rings = []
        for h in rows:
            s = max(0.0, 1 - abs(h) ** p) ** (1 / p)
            s = max(s, 0.55) if abs(h) == 1 else s
            ring = []
            for j in range(seg):
                a = 2 * math.pi * (j + 0.5) / seg
                cs, sn = math.cos(a), math.sin(a)
                k = (abs(cs) ** p + abs(sn) ** p) ** (-1 / p)
                ring.append(c + x * (cs * k * s) + y * (sn * k * s) + z * h)
            rings.append(ring)
        wf = weights if callable(weights) else None
        return self.loft(rings, (lambda i, j, q: wf(q)) if wf else weights, mat, True, mat, mat)

    def transform(self, M):
        self.v = [M @ p for p in self.v]

    def merge(self, other):
        n = len(self.v)
        self.v += other.v; self.w += other.w
        self.f += [[i + n for i in f] for f in other.f]; self.m += other.m

    def tris(self):
        return sum(len(f) - 2 for f in self.f)

    def bvh(self):
        return BVHTree.FromPolygons(self.v, self.f)

    def to_object(self, name, arm=None, sharp=42):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        used = [k for k in MAT_ORDER if k in set(self.m)]
        for k in used: me.materials.append(material(k))
        me.polygons.foreach_set('material_index', [used.index(k) for k in self.m])
        me.polygons.foreach_set('use_smooth', [True] * len(self.f))
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        me.set_sharp_from_angle(angle=math.radians(sharp))
        groups = {}
        for i, w in enumerate(self.w):
            top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
            tot = sum(x for _, x in top) or 1
            for n, x in top:
                if x / tot > 0.004:
                    if n not in groups: groups[n] = ob.vertex_groups.new(name=n)
                    groups[n].add([i], x / tot, 'REPLACE')
        if arm:
            ob.parent = arm
            md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = arm
        return ob


def frames_along(pts, up=None):
    """parallel-transport frames: [(tangent, a, b)]"""
    tans = [(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(len(pts))]
    ref = V(up) if up else (V((0, 0, 1)) if abs(tans[0].z) < 0.9 else V((1, 0, 0)))
    a = (ref - tans[0] * ref.dot(tans[0])).normalized()
    out = []
    for t in tans:
        a = (a - t * a.dot(t)).normalized()
        out.append((t, a, t.cross(a)))
    return out


def bezier(p0, p1, p2, p3, n):
    out = []
    for i in range(n):
        t = i / (n - 1); s = 1 - t
        out.append(V(p0) * s ** 3 + V(p1) * 3 * s * s * t + V(p2) * 3 * s * t * t + V(p3) * t ** 3)
    return out


def lin(c):
    c = c.lstrip('#')
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return tuple(f(int(c[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(key):
    """Source material with procedural grain + edge wear; the bake reads these."""
    name = 'src_' + key
    if name in bpy.data.materials: return bpy.data.materials[name]
    col, rough, metal, emit, grain = MATS[key]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; L = nt.links
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    base = lin(col)
    b.inputs['Base Color'].default_value = base
    m.diffuse_color = base; m.roughness = rough; m.metallic = metal
    tc = nt.nodes.new('ShaderNodeTexCoord')

    def noise(scale, detail=2.0):
        n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
        L.new(tc.outputs['Object'], n.inputs['Vector']); return n.outputs['Fac']

    height = None
    if grain == 'leather':
        height, strength, dist = noise(420.0), 0.55, 0.0012
    elif grain == 'weave':
        height, strength, dist = noise(650.0, 1.0), 0.6, 0.0011
    elif grain == 'skin':
        height, strength, dist = noise(300.0), 0.15, 0.0006
    if height is not None:
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = strength; bump.inputs['Distance'].default_value = dist
        L.new(height, bump.inputs['Height']); L.new(bump.outputs['Normal'], b.inputs['Normal'])
    if grain != 'none' and grain != 'skin' and key not in ('palm', 'hairlime'):
        # light edge wear (pointiness) + broad value variation so near-black keeps readable form in hard sun
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.515; mr.inputs['From Max'].default_value = 0.6
        L.new(geo.outputs['Pointiness'], mr.inputs[0])
        var = nt.nodes.new('ShaderNodeMapRange'); var.inputs['From Min'].default_value = 0.35; var.inputs['From Max'].default_value = 0.65
        var.inputs['To Min'].default_value = 0.88; var.inputs['To Max'].default_value = 1.12
        L.new(noise(14.0, 3.0), var.inputs[0])
        mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; mul.inputs[0].default_value = base[:3]
        L.new(var.outputs[0], mul.inputs['Scale'])
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        L.new(mr.outputs[0], mix.inputs[0]); L.new(mul.outputs[0], mix.inputs[6])
        mix.inputs[7].default_value = tuple(min(1, x * 2.4 + 0.015) for x in base[:3]) + (1,)
        L.new(mix.outputs[2], b.inputs['Base Color'])
    if emit:
        b.inputs['Emission Color'].default_value = base
        b.inputs['Emission Strength'].default_value = emit
    return m


# ------------------------------------------------------------------ cat emblem (same motif as the Arcflare)
CAT = [(-0.95, 0.15), (-1.0, 0.98), (-0.45, 0.66), (0.0, 0.72), (0.45, 0.66), (1.0, 0.98), (0.95, 0.15), (0.99, -0.3),
       (0.72, -0.68), (0.3, -0.86), (-0.3, -0.86), (-0.72, -0.68), (-0.99, -0.3)]


def emblem(mesh, c, right, up, out, size, weights, snap=None, lift=0.0012):
    """glowing cat head on a dark backing plate. snap: fn(point) -> point on the underlying surface."""
    c, right, up, out = V(c), V(right).normalized(), V(up).normalized(), V(out).normalized()

    def pt(x, y, h):
        p = c + right * (x * size) + up * (y * size)
        if snap: p = snap(p)
        return p + out * h

    def fan(sc, h, mat, rings=(1.0, 0.66, 0.33)):
        loops = [[pt(x * sc * k, y * sc * k, h) for x, y in CAT] for k in rings]
        mesh.loft(loops, weights, mat, True, None, None)
        inner = loops[-1]
        ids = [mesh.vert(p, weights) for p in inner]
        ci = mesh.vert(pt(0, 0, h), weights)
        for j in range(len(ids)): mesh.face((ids[j], ids[(j + 1) % len(ids)], ci), mat)

    fan(1.28, lift, 'dark')
    fan(1.0, lift * 2.2, 'glow')
    for sx in (-0.4, 0.4):   # eyes: dark slits
        mesh.tube([pt(sx, 0.12, lift * 2.6), pt(sx, -0.22, lift * 2.6)], size * 0.11, weights, 'dark', sides=5)
    mesh.tube([pt(-0.2, -0.45, lift * 2.6), pt(-0.08, -0.55, lift * 2.6), pt(0, -0.45, lift * 2.6), pt(0.08, -0.55, lift * 2.6), pt(0.2, -0.45, lift * 2.6)], size * 0.035, weights, 'dark', sides=4)
