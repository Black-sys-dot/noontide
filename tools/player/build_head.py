"""The Surveyor's head: anime face mesh (painted texture, head_tex/ from paint_head.py) + layered strand hair.
  blender -b -P build_head.py -- <outdir> <base.blend>   -> <outdir>/head.blend (approved body with the new head, for renders) + head_raw.glb
  python3 build_head.py splice <base.glb> <head.glb> <out.glb>   -> base glb with its old head cut out and the new one added
The splice leaves the approved body's textures, weights and clips byte-identical: only index buffers are filtered and the head appended.
Same skeleton; every head vertex is weighted to `head` (the neck blends spine_003 / neck / head exactly as before)."""
import json, math, os, random, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PIVOT, SCALE = (0.0, 0.02, 1.575), 1.09        # the same "head a size up" as build_body.py
NECK = ((1.475, 0.042, 0.066), (1.52, 0.034, 0.050), (1.575, 0.024, 0.045), (1.63, 0.020, 0.046))


# ====================================================================== glb splice (plain python)
def read_glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    return j, bytearray(b[28 + n:])


def write_glb(path, j, bin_):
    while len(bin_) % 4: bin_.append(0)
    j['buffers'] = [{'byteLength': len(bin_)}]
    s = json.dumps(j, separators=(',', ':')).encode(); s += b' ' * (-len(s) % 4)
    open(path, 'wb').write(b'glTF' + struct.pack('<II', 2, 28 + len(s) + len(bin_)) + struct.pack('<II', len(s), 0x4E4F534A) + s
                           + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


CT = {5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def acc(j, bin_, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    fmt, size = CT[a['componentType']]; n = NC[a['type']]
    stride = bv.get('byteStride') or size * n
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [struct.unpack_from('<' + fmt * n, bin_, o + k * stride) for k in range(a['count'])]


def add_view(j, bin_, data, target=None):
    while len(bin_) % 4: bin_.append(0)
    bv = {'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(data)}
    if target: bv['target'] = target
    bin_.extend(data); j['bufferViews'].append(bv)
    return len(j['bufferViews']) - 1


def cut_old_head(j, bin_):
    """remove the connected parts that are the old head / hair / neck (returns triangles removed)"""
    skin = j['skins'][0]
    names = [j['nodes'][k]['name'] for k in skin['joints']]
    ih = names.index('head'); ineck = names.index('neck')
    removed = 0
    for mesh in j['meshes']:
        for pr in mesh['primitives']:
            at = pr['attributes']
            pos = acc(j, bin_, at['POSITION']); jt = acc(j, bin_, at['JOINTS_0']); wt = acc(j, bin_, at['WEIGHTS_0'])
            idx = [t[0] for t in acc(j, bin_, pr['indices'])]
            norm = 1.0 if j['accessors'][at['WEIGHTS_0']]['componentType'] == 5126 else (255.0 if j['accessors'][at['WEIGHTS_0']]['componentType'] == 5121 else 65535.0)
            par = list(range(len(pos)))

            def find(x):
                while par[x] != x:
                    par[x] = par[par[x]]; x = par[x]
                return x
            seen = {}
            for i, p in enumerate(pos):
                k = (round(p[0], 5), round(p[1], 5), round(p[2], 5))
                if k in seen: par[find(i)] = find(seen[k])
                else: seen[k] = i
            for t in range(0, len(idx), 3):
                a = find(idx[t])
                for k in (1, 2): par[find(idx[t + k])] = a
            comp = {}
            for i in range(len(pos)): comp.setdefault(find(i), []).append(i)

            def w(i, joint):
                return sum(x for y, x in zip(jt[i], wt[i]) if y == joint) / norm
            drop = set()
            for root, vs in comp.items():
                headness = sum(w(i, ih) for i in vs) / len(vs)
                # neck loft: glTF space is (x, up, -forward) -> blender (x, -z, y)
                neck = all(1.47 < pos[i][1] < 1.70 and math.hypot(pos[i][0], -pos[i][2] - _neck_cy(pos[i][1])) < 0.078 for i in vs) \
                    and sum(w(i, ineck) + w(i, ih) for i in vs) / len(vs) > 0.3 \
                    and all(_on_neck(pos[i]) for i in vs)
                if headness > 0.97 or neck: drop.add(root)
            keep = []
            for t in range(0, len(idx), 3):
                if find(idx[t]) in drop: removed += 1
                else: keep += idx[t:t + 3]
            data = struct.pack('<%dI' % len(keep), *keep)
            j['accessors'].append({'bufferView': add_view(j, bin_, data, 34963), 'componentType': 5125, 'count': len(keep), 'type': 'SCALAR'})
            pr['indices'] = len(j['accessors']) - 1
    return removed


def _neck_cy(z):
    for (z0, c0, _), (z1, c1, _) in zip(NECK, NECK[1:]):
        if z <= z1:
            return c0 + (c1 - c0) * max(0.0, (z - z0) / (z1 - z0))
    return NECK[-1][1]


def _on_neck(p):
    """is this glTF-space vertex on one of the neck loft rings (head ones were scaled by 1.09)?"""
    for z, cy, r in NECK:
        for s in (1.0, SCALE):
            zz = PIVOT[2] + (z - PIVOT[2]) * s; yy = PIVOT[1] + (cy - PIVOT[1]) * s
            if abs(p[1] - zz) < 0.002 and abs(math.hypot(p[0], -p[2] - yy) - r * s) < 0.004: return True
    return False


def splice(base, head, out):
    j, bin_ = read_glb(base); h, hbin = read_glb(head)
    removed = cut_old_head(j, bin_)
    names = [j['nodes'][k]['name'] for k in j['skins'][0]['joints']]
    hnames = [h['nodes'][k]['name'] for k in h['skins'][0]['joints']]
    base_node = next(n for n in j['nodes'] if 'mesh' in n and 'skin' in n)
    off = {k: len(j.get(k, [])) for k in ('images', 'textures', 'samplers', 'materials')}
    for k in off: j.setdefault(k, [])
    for im in h.get('images', []):
        bv = h['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
        im = dict(im); im['bufferView'] = add_view(j, bin_, bytes(hbin[o:o + bv['byteLength']])); j['images'].append(im)
    j['samplers'] += h.get('samplers', [])
    for t in h.get('textures', []):
        t = json.loads(json.dumps(t))
        if 'source' in t: t['source'] += off['images']
        if 'sampler' in t: t['sampler'] += off['samplers']
        for e in t.get('extensions', {}).values():
            if 'source' in e: e['source'] += off['images']
        j['textures'].append(t)
    for m in h['materials']:
        m = json.loads(json.dumps(m))

        def shift(d):
            for k, v in d.items():
                if isinstance(v, dict):
                    if k.endswith('Texture'): v['index'] += off['textures']
                    else: shift(v)
        shift(m); j['materials'].append(m)
    tris = 0
    for mesh in h['meshes']:
        prims = []
        for pr in mesh['primitives']:
            new = {'attributes': {}, 'material': pr['material'] + off['materials']}

            def copy(i, joints=False, target=34962):
                a = dict(h['accessors'][i]); fmt, size = CT[a['componentType']]; n = NC[a['type']]
                vals = acc(h, hbin, i)
                if joints:
                    vals = [tuple(names.index(hnames[v]) for v in t) for t in vals]
                    a['componentType'] = 5121; fmt = 'B'
                data = b''.join(struct.pack('<' + fmt * n, *t) for t in vals)
                a['bufferView'] = add_view(j, bin_, data, target); a.pop('byteOffset', None)
                j['accessors'].append(a); return len(j['accessors']) - 1
            for k, i in pr['attributes'].items():
                new['attributes'][k] = copy(i, k.startswith('JOINTS'))
            new['indices'] = copy(pr['indices'], target=34963)
            tris += h['accessors'][pr['indices']]['count'] // 3
            prims.append(new)
        j['meshes'].append({'name': 'surveyor_head', 'primitives': prims})
        j['nodes'].append({'name': 'surveyor_head', 'mesh': len(j['meshes']) - 1, 'skin': base_node['skin']})
        parent = next((n for n in j['nodes'] if j['nodes'].index(base_node) in n.get('children', [])), None)
        if parent: parent['children'].append(len(j['nodes']) - 1)
        else: j['scenes'][0]['nodes'].append(len(j['nodes']) - 1)
    for k in ('extensionsUsed', 'extensionsRequired'):
        both = sorted(set(j.get(k, []) + h.get(k, [])))
        if both: j[k] = both
    write_glb(out, j, bin_)
    body = sum(j['accessors'][p['indices']]['count'] // 3 for p in j['meshes'][0]['primitives'])
    print(f'SPLICE removed {removed} old head tris; body {body} + head {tris} = {body + tris}')


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == 'splice':
    splice(*sys.argv[2:5])
    sys.exit(0)


# ====================================================================== Blender side
import bpy, bmesh
from mathutils import Vector, noise

V = Vector
sys.path.insert(0, HERE)
from kit import Mesh, table, ss, lerp

HEADW = {'head': 1.0}
FX0, FX1, FZ0, FZ1 = -0.12, 0.12, 1.56, 1.80


def fuv(x, z):
    return ((x - FX0) / (FX1 - FX0), (z - FZ0) / (FZ1 - FZ0))


#          z      cy      hx     front  back
FACE = [(1.578, -0.064, 0.0045, 0.012, 0.012), (1.583, -0.052, 0.014, 0.027, 0.025), (1.591, -0.034, 0.0245, 0.047, 0.042), (1.602, -0.018, 0.036, 0.065, 0.056),
        (1.616, -0.006, 0.048, 0.078, 0.070), (1.632, 0.003, 0.060, 0.087, 0.086), (1.650, 0.008, 0.0695, 0.093, 0.098), (1.670, 0.011, 0.0755, 0.096, 0.106),
        (1.695, 0.012, 0.0795, 0.099, 0.111), (1.728, 0.012, 0.081, 0.099, 0.112), (1.758, 0.014, 0.075, 0.087, 0.105), (1.783, 0.016, 0.058, 0.065, 0.086),
        (1.798, 0.018, 0.034, 0.036, 0.055)]


def gauss(x, z, cx, cz, sx, sz):
    return math.exp(-((x - cx) / sx) ** 2 - ((z - cz) / sz) ** 2)


def relief(x, z):
    """forward (-y) displacement of the face front: a hint of nose, inset eyes, chin"""
    d = 0.0052 * gauss(x, z, 0, 1.6468, 0.0062, 0.0058 if z < 1.6468 else 0.013)
    d -= 0.0038 * (gauss(x, z, 0.035, 1.670, 0.017, 0.010) + gauss(x, z, -0.035, 1.670, 0.017, 0.010))
    d += 0.0016 * gauss(x, z, 0, 1.618, 0.020, 0.010) + 0.0022 * gauss(x, z, 0, 1.592, 0.012, 0.008)
    return d


def face_y(x, z):
    cy, hx, hf, hb = table(z, FACE)
    k = max(0.0, 1 - min(0.985, abs(x / hx)) ** 2.35) ** (1 / 2.35)
    return cy - hf * k - relief(x, z) * min(1.0, k * 1.6)


class Geo:
    """verts with weights, per-corner uv, material index and a smooth proxy normal per vert"""
    def __init__(self):
        self.v, self.w, self.n, self.f, self.uv, self.m = [], [], [], [], [], []

    def vert(self, p, w=HEADW, n=None):
        self.v.append(V(p)); self.w.append(w); self.n.append(n); return len(self.v) - 1

    def face(self, idx, uvs, mat, inside):
        """wind the face so it looks away from `inside` (the game culls back faces)"""
        p = [self.v[i] for i in idx]
        c = sum(p, V()) / len(p)
        nn = sum((p[i].cross(p[(i + 1) % len(p)]) for i in range(len(p))), V())
        if nn.dot(c - V(inside)) < 0: idx, uvs = list(idx)[::-1], list(uvs)[::-1]
        self.f.append(tuple(idx)); self.uv.append(tuple(uvs)); self.m.append(mat)


def proxy(p, c=(0, 0.022, 1.665), r=(0.085, 0.102, 0.125)):
    d = V(((p.x - c[0]) / r[0] ** 2, (p.y - c[1]) / r[1] ** 2, (p.z - c[2]) / r[2] ** 2))
    return d.normalized()


FACE_M, HAIR_M = 0, 1


def build_face(g):
    zs = [1.578, 1.5805, 1.583, 1.587, 1.591, 1.596, 1.602, 1.606, 1.610, 1.614, 1.618, 1.622, 1.627, 1.632, 1.638, 1.643, 1.647, 1.651, 1.656, 1.661,
          1.665, 1.670, 1.675, 1.680, 1.687, 1.695, 1.710, 1.728, 1.746, 1.762, 1.776, 1.788, 1.798]
    # angles: dense on the front, sparse behind (90 deg = front)
    front = [-10, 2, 14, 25, 36, 46, 55, 63, 70, 76, 81, 85.5, 90, 94.5, 99, 104, 110, 117, 125, 134, 144, 155, 166, 178, 190]
    angs = front + [206, 224, 244, 270, 296, 316, 334]
    rings = []
    for z in zs:
        cy, hx, hf, hb = table(z, FACE)
        ring = []
        for a in angs:
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            p_ = 2.35
            k = (abs(c) ** p_ + abs(s) ** p_) ** (-1 / p_)
            x, y = hx * c * k, cy - (hf if s > 0 else hb) * s * k
            if s > 0: y -= relief(x, z) * min(1.0, s * 1.6)
            p = V((x, y, z))
            pn = proxy(p)
            gn = V((pn.x * 0.8, pn.y, pn.z * 0.35)).normalized()
            if z < 1.60: gn = (gn + V((0, -0.3, -1.0)) * ss(1.60, 1.578, z)).normalized()
            gn = (gn + V((0, -0.55, 0.05)) * max(0, s)).normalized()      # flatten the front: soft anime light
            ring.append((g.vert(p, n=gn), p, s))
        rings.append(ring)

    def uv_of(p, s):
        if s < -0.05: return (0.02 + 0.0 * p.x, 0.95)                      # back of the head: plain skin (under hair)
        return fuv(p.x, p.z)
    n = len(angs)
    for i in range(len(rings) - 1):
        for k in range(n):
            q = [rings[i][k], rings[i][(k + 1) % n], rings[i + 1][(k + 1) % n], rings[i + 1][k]]
            back = sum(x[2] for x in q) / 4 < 0.0
            g.face([x[0] for x in q], [((0.02, 0.9) if back else uv_of(x[1], max(0.0, x[2]))) for x in q], FACE_M, (0, 0.012, sum(x[1].z for x in q) / 4))
    for i, rev in ((0, True), (len(rings) - 1, False)):
        ring = rings[i]
        c = sum((x[1] for x in ring), V()) / n
        ci = g.vert(c, n=V((0, -0.4, -1)).normalized() if rev else V((0, 0, 1)))
        for k in range(n):
            a, b = ring[k], ring[(k + 1) % n]
            ids = (b[0], a[0], ci) if rev else (a[0], b[0], ci)
            g.face(ids, [(0.02, 0.9)] * 3, FACE_M, c - V((0, 0, -0.02 if rev else 0.02)))


def neck_w(z):
    k1 = ss(1.505, 1.545, z); k2 = ss(1.575, 1.625, z)
    w = {'spine_003': 1 - k1, 'neck': k1 * (1 - k2), 'head': k1 * k2}
    return {a: b for a, b in w.items() if b > 0.001}


def build_neck(g):
    n = 18
    prof = [(1.475, 0.042, 0.062), (1.50, 0.037, 0.050), (1.525, 0.032, 0.040), (1.56, 0.022, 0.037), (1.59, 0.016, 0.038), (1.63, 0.014, 0.042)]
    rings = []
    for z, cy, r in prof:
        ring = []
        for j in range(n):
            a = 2 * math.pi * j / n
            p = V((r * math.cos(a), cy - r * math.sin(a), z))
            p = V(PIVOT) + (p - V(PIVOT)) / (SCALE if z > 1.56 else 1.0)   # undo the later head scale where the collar must still fit
            ring.append(g.vert(p, neck_w(z), V((math.cos(a), -math.sin(a), -0.15)).normalized()))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            vv = lambda r: 0.02 + 0.14 * min(1.0, max(0.0, (prof[r][0] - 1.50) / 0.10))
            g.face((rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]),
                   ((0.04, vv(i)), (0.05, vv(i)), (0.05, vv(i + 1)), (0.04, vv(i + 1))), FACE_M, (0, (prof[i][1] + prof[i + 1][1]) / 2, (prof[i][0] + prof[i + 1][0]) / 2))


def tube(g, path, radii, uv, mat=FACE_M, sides=5):
    rings = []
    for i, (p, r) in enumerate(zip(path, radii)):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized(); b = t.cross(a)
        ring = []
        for j in range(sides):
            d = a * math.cos(6.2832 * j / sides) + b * math.sin(6.2832 * j / sides)
            ring.append(g.vert(p + d * r, n=d))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(sides):
            k = (j + 1) % sides
            g.face((rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]), [uv] * 4, mat, (path[i] + path[i + 1]) / 2)
    for ring, p, rev in ((rings[0], path[0], True), (rings[-1], path[-1], False)):
        ci = g.vert(p, n=(path[0] - path[1]).normalized() if rev else (path[-1] - path[-2]).normalized())
        for j in range(sides):
            a, b = ring[j], ring[(j + 1) % sides]
            g.face((b, a, ci) if rev else (a, b, ci), [uv] * 3, mat, path[1] if rev else path[-2])


def build_extras(g):
    white = fuv(0.108, 1.570)
    # lollipop stick at the right corner of the grin, angled out and down
    a = V((0.0172, face_y(0.0172, 1.6175) + 0.003, 1.6180)); b = V((0.047, -0.1195, 1.5885))
    tube(g, [a, a.lerp(b, 0.5), b], [0.0014, 0.0014, 0.0014], white, sides=5)
    # small ears, mostly under the hair
    for sx in (1, -1):
        pts = [V((sx * 0.076, 0.022, 1.643)), V((sx * 0.084, 0.026, 1.660)), V((sx * 0.087, 0.028, 1.682)), V((sx * 0.078, 0.022, 1.694))]
        tube(g, pts, [0.004, 0.010, 0.012, 0.004], (0.02, 0.9), sides=6)


# ---------------------------------------------------------------- hair
def scalp(th, ph, d=0.0):
    """ellipsoid scalp: th from the crown, ph 0 = front, +ph toward +x"""
    return V(((0.084 + d) * math.sin(th) * math.sin(ph), 0.018 - (0.104 + d) * math.sin(th) * math.cos(ph), 1.703 + (0.101 + d) * math.cos(th)))


def catmull(pts, n):
    q = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    m = len(pts) - 1
    for i in range(n):
        u = i / (n - 1) * m
        k = min(int(u), m - 1); t = u - k
        p0, p1, p2, p3 = q[k], q[k + 1], q[k + 2], q[k + 3]
        out.append((p1 * 2 + (p2 - p0) * t + (p0 * 2 - p1 * 5 + p2 * 4 - p3) * t * t + (p1 * 3 - p0 - p2 * 3 + p3) * t ** 3) * 0.5)
    return out


NCOL = 16


def huv(col, across, z):
    return ((col + 0.04 + 0.92 * across) / NCOL, min(0.995, max(0.005, (z - 1.50) / 0.40)))


def strand(g, ctrl, width, col, n=7, flat=0.36, cross=None, out=None, root=0.75, wave=0.0, phase=0.0, vt=False):
    """one tapered clump: ribbed flat cross-section, pointed tip; normals from the head proxy"""
    path = catmull([V(c) for c in ctrl], n)
    if wave:                                          # S-bend across the clump so locks are not straight spikes
        base = list(path)
        for i, p in enumerate(base):
            t = i / (n - 1)
            tan = (base[min(i + 1, n - 1)] - base[max(i - 1, 0)]).normalized()
            o = V(out) if out else (p - V((0, 0.018, 1.69))).normalized()
            s = tan.cross(o)
            if s.length > 1e-4: path[i] = p + s.normalized() * wave * math.sin(phase + t * 4.3) * min(1.0, t * 2.2)
    cross = cross or ((-1.0, -0.04), (-0.46, 0.66), (0.46, 0.66), (1.0, -0.04), (0.0, -0.45))
    rings = []
    side_prev = None
    for i, p in enumerate(path):
        t = i / (n - 1)
        tan = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        o = V(out) if out else (p - V((0, 0.018, 1.69))).normalized()
        side = tan.cross(o)
        if side.length < 1e-4: side = tan.orthogonal()
        side.normalize()
        if side_prev and side.dot(side_prev) < 0: side.negate()
        side_prev = side
        up = side.cross(tan).normalized()
        if up.dot(o) < 0: up.negate()
        w = width * (root + (1 - root) * min(1.0, t / 0.3)) * max(0.0, 1 - t ** 2.1) ** 0.85
        pn = proxy(p, (0, 0.018, 1.70), (0.11, 0.125, 0.125))
        if i == n - 1:
            rings.append([g.vert(p, n=pn)]); break
        ring = []
        for cx, cz in cross:
            q = p + side * (cx * w) + up * (cz * w * flat * 1.6)
            own = (up * (0.8 if cz > 0 else -0.6) + side * cx * 0.9).normalized()
            ring.append(g.vert(q, n=(pn * 0.66 + own * 0.34).normalized()))
        rings.append(ring)
    m = len(cross)
    acr = [(c[0] + 1) / 2 for c in cross]
    for i in range(len(rings) - 1):
        z0, z1 = path[i].z, path[i + 1].z
        if vt: z0, z1 = 1.50 + 0.40 * i / (n - 1), 1.50 + 0.40 * (i + 1) / (n - 1)
        mid = sum((g.v[x] for x in rings[i]), V()) / len(rings[i])
        if len(rings[i + 1]) > 1: mid = (mid + sum((g.v[x] for x in rings[i + 1]), V()) / m) / 2
        for j in range(m):
            k = (j + 1) % m
            a0, a1 = acr[j], acr[k]
            if len(rings[i + 1]) == 1:
                g.face((rings[i][j], rings[i][k], rings[i + 1][0]), (huv(col, a0, z0), huv(col, a1, z0), huv(col, 0.5, z1)), HAIR_M, mid)
            else:
                g.face((rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]), (huv(col, a0, z0), huv(col, a1, z0), huv(col, a1, z1), huv(col, a0, z1)), HAIR_M, mid)


def build_cap(g):
    na, nr = 40, 8

    def zlow(a):                                     # a: 90 = front
        d = abs(((a - 90 + 180) % 360) - 180)        # 0 front .. 180 back
        return table(d, [(0, 1.752), (30, 1.745), (52, 1.722), (68, 1.690), (85, 1.690), (95, 1.664), (125, 1.640), (180, 1.625)])[0]
    rings = []
    for r in range(nr + 1):
        ring = []
        for k in range(na):
            a = 360 * k / na
            z = lerp(zlow(a), 1.800, (r / nr) ** 0.9)
            cy, hx, hf, hb = table(z, FACE)
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            p_ = 2.35; kk = (abs(c) ** p_ + abs(s) ** p_) ** (-1 / p_)
            gr = 0.0055 + 0.003 * ss(1.70, 1.80, z)
            p = V(((hx + gr) * c * kk, cy - ((hf if s > 0 else hb) + gr) * s * kk, z + 0.004 * ss(1.75, 1.80, z)))
            ring.append((g.vert(p, n=proxy(p, (0, 0.018, 1.70), (0.11, 0.125, 0.125))), p))
        rings.append(ring)
    for r in range(nr):
        for k in range(na):
            q = [rings[r][k], rings[r][(k + 1) % na], rings[r + 1][(k + 1) % na], rings[r + 1][k]]
            g.face([x[0] for x in q], [huv(15, (k % 2) * 0.9 + 0.05, x[1].z) for x in q], HAIR_M, (0, 0.018, 1.69))
    top = V((0, 0.018, 1.811)); ti = g.vert(top, n=V((0, 0, 1)))
    for k in range(na):
        a, b = rings[nr][k], rings[nr][(k + 1) % na]
        g.face((a[0], b[0], ti), [huv(15, 0.5, a[1].z)] * 2 + [huv(15, 0.5, 1.81)], HAIR_M, (0, 0.018, 1.69))


def build_hair(g):
    R = random.Random(21)
    U = R.uniform
    dark = lambda: R.randrange(12)          # columns 2, 7, 10 are the greyer clumps
    diamond = ((-1.0, 0.0), (0.0, 0.85), (1.0, 0.0), (0.0, -0.45))
    count = {}

    def add(layer, *a, **k):
        count[layer] = count.get(layer, 0) + 1
        amp = {'main': 0.0055, 'side': 0.0060, 'fringe': 0.0038, 'under': 0.0042, 'fly': 0.0095}.get(layer, 0.0)
        k.setdefault('wave', amp * U(-1.0, 1.0)); k.setdefault('phase', U(-1.2, 1.2))
        strand(g, *a, **k)

    # ---- 1 main: clumps radiating from the crown whorl down the sides and back
    n_main = 44
    for i in range(n_main):
        # azimuth of the tip: 55 deg .. 305 deg (the face stays for the fringe)
        phe = math.radians(58 + 244 * ((i + U(0.1, 0.9)) / n_main))
        back = ss(1.2, 2.4, math.pi - abs(phe - math.pi))
        ph0 = phe + U(-0.55, 0.55)
        th0 = U(0.05, 0.55)
        the = U(1.45, 1.80) + 0.30 * back + (0.22 if R.random() < 0.18 else 0)
        curl = U(-0.38, 0.38)
        lift = U(0.006, 0.019)
        tipd = U(0.004, 0.045)
        pts = [scalp(th0, ph0, 0.004),
               scalp(lerp(th0, the, 0.34), lerp(ph0, phe, 0.6), lift + 0.004),
               scalp(lerp(th0, the, 0.68), phe + curl * 0.3, lift),
               scalp(the, phe + curl, tipd + 0.002)]
        col = dark()
        add('main', pts, U(0.012, 0.022), col, n=11, root=0.5, flat=0.30)
    # crown volume: short upper tufts that break the silhouette
    for i in range(10):
        ph = math.radians(U(0, 360))
        th0 = U(0.0, 0.4); th1 = th0 + U(0.6, 1.05)
        if math.cos(ph) > 0.45: th1 = min(th1, 0.95)
        h = U(0.010, 0.027)
        pts = [scalp(th0, ph + U(-0.7, 0.7), 0.004), scalp((th0 + th1) / 2, ph + U(-0.2, 0.2), h), scalp(th1, ph + U(-0.3, 0.3), h * U(0.7, 1.5))]
        add('main', pts, U(0.014, 0.022), dark(), n=10, root=0.45, flat=0.30)
    # side locks framing the face, in front of the ears down to the jaw
    for sx in (1, -1):
        for i in range(11):
            f = i / 10
            x1 = sx * U(0.083, 0.101); y1 = lerp(-0.064, 0.02, f) + U(-0.008, 0.008)
            zt = lerp(1.625, 1.600, f) + U(-0.020, 0.030)
            xt = sx * (lerp(0.070, 0.096, f) + U(-0.008, 0.016))
            pts = [scalp(U(0.35, 0.75), sx * lerp(0.75, 1.75, f), 0.006), V((x1, y1 - 0.004, 1.735 + U(-0.01, 0.015))),
                   V((x1 * 1.02, y1 - 0.010, 1.675 + U(-0.012, 0.012))), V((xt, y1 - U(0.004, 0.022), zt))]
            add('side', pts, U(0.0075, 0.015), dark(), n=11)

    # ---- 2 fringe: ragged, between and over the eyes down to nose level
    # (root x, tip x, tip z, half width, lift of the tip off the face)
    fringe = [
        (-0.008, 0.0035, 1.6470, 0.0095, 0.010), (0.006, -0.0090, 1.6600, 0.0085, 0.012), (0.014, 0.0110, 1.6680, 0.0060, 0.008), (-0.022, -0.0120, 1.6750, 0.0070, 0.009),
        (-0.028, -0.0180, 1.6640, 0.0065, 0.011), (-0.048, -0.0470, 1.6600, 0.0065, 0.010), (-0.036, -0.0140, 1.6940, 0.0065, 0.007), (-0.055, -0.0510, 1.6600, 0.0085, 0.013),
        (-0.060, -0.0660, 1.6540, 0.0105, 0.012), (-0.066, -0.0800, 1.6640, 0.0110, 0.008), (-0.012, -0.0340, 1.6820, 0.0055, 0.009), (-0.050, -0.0280, 1.6960, 0.0085, 0.006),
        (0.030, 0.0150, 1.6690, 0.0085, 0.009), (0.026, 0.0170, 1.6960, 0.0080, 0.007), (0.047, 0.0560, 1.7000, 0.0080, 0.007), (0.046, 0.0640, 1.6640, 0.0100, 0.010),
        (0.058, 0.0760, 1.6520, 0.0105, 0.009), (0.020, 0.0520, 1.7220, 0.0070, 0.006), (0.062, 0.0840, 1.6800, 0.0100, 0.006), (0.000, 0.0120, 1.6900, 0.0075, 0.008),
        (-0.022, -0.0580, 1.6830, 0.0070, 0.012),
    ]

    def fr(xr, xt, zt, w, lift, col, n=12, root=0.6, sway=0.0):
        rt = scalp(U(0.30, 0.66), math.asin(max(-0.95, min(0.95, xr / 0.07))) * 0.95, 0.007)
        xm = lerp(xr, xt, 0.30) + sway
        m1 = V((xm, face_y(max(-0.07, min(0.07, xm)), 1.752) - 0.018 - U(0, 0.008), 1.752 + U(-0.008, 0.008)))
        xm2 = lerp(xr, xt, 0.72) + sway * 0.6
        zm2 = zt + (1.73 - zt) * 0.42
        m2 = V((xm2, face_y(max(-0.07, min(0.07, xm2)), zm2) - 0.010 - lift * 0.7, zm2))
        tip = V((xt, face_y(max(-0.072, min(0.072, xt)), zt) - lift, zt))
        add('fringe', [rt, m1, m2, tip], w, col, n=n, out=(xm * 4, -1, 0.15), root=root, flat=0.30)
    for xr, xt, zt, w, lift in fringe:
        fr(xr, xt, zt + U(-0.002, 0.002), w, lift, dark(), sway=U(-0.008, 0.008))
    for xr, xt, zt, w in ((-0.010, -0.050, 1.660, 0.0034), (-0.050, -0.022, 1.656, 0.0030), (-0.022, -0.042, 1.648, 0.0026)):
        fr(xr, xt, zt, w, 0.013, dark(), root=0.8)
    # short upper fringe to close the hairline, and fine wisps crossing the eyes
    for i in range(13):
        x = -0.066 + 0.011 * i + U(-0.004, 0.004)
        gap = 0.012 < x < 0.050
        fr(x * 0.8, x + U(-0.016, 0.016) * (0.4 if gap else 1.0), U(1.728, 1.740) if gap else U(1.700, 1.730), U(0.008, 0.013), U(0.005, 0.012), dark(), n=9, sway=U(-0.008, 0.008))
    for xr, xt, zt in ((-0.010, -0.047, 1.668), (-0.025, -0.004, 1.650), (0.010, -0.022, 1.664), (-0.048, -0.068, 1.646), (0.022, 0.006, 1.655),
                       (0.040, 0.058, 1.662), (-0.030, -0.040, 1.676), (0.052, 0.040, 1.684), (-0.052, -0.020, 1.686), (0.002, -0.012, 1.640)):
        fr(xr, xt, zt, U(0.0018, 0.0028), U(0.010, 0.018), dark(), n=8, root=0.8, sway=U(-0.012, 0.012))

    # ---- 3 under layer: lime at the nape and sides
    for i in range(18):
        ph = math.radians(100 + 160 * (i + 0.5) / 18 + U(-7, 7))
        out_ = U(0.000, 0.022)
        zt = U(1.565, 1.615)
        r0 = scalp(1.55, ph, -0.004); mid = scalp(1.95, ph, 0.000 + out_ * 0.3)
        tip = scalp(2.05, ph + U(-0.25, 0.25), out_ + 0.014); tip.z = zt
        add('under', [r0, mid, tip], U(0.0075, 0.014), 12 + (i % 2), n=6, cross=diamond, flat=0.5)
    for sx in (1, -1):                                       # lime that shows beside the jaw
        for i in range(5 if sx > 0 else 3):
            y = U(-0.035, 0.012)
            pts = [V((sx * 0.072, y + 0.008, 1.695 + U(-0.01, 0.01))), V((sx * U(0.084, 0.092), y - 0.004, 1.648 + U(-0.008, 0.008))),
                   V((sx * U(0.070, 0.112), y - U(0.008, 0.030), U(1.588, 1.625)))]
            add('under', pts, U(0.0050, 0.0095), 12 + (i % 2), n=6, cross=diamond, flat=0.5)

    for x, y, z0, zt, w in ((0.090, -0.050, 1.668, 1.598, 0.010), (0.094, -0.036, 1.690, 1.612, 0.011), (0.096, -0.020, 1.672, 1.590, 0.012),
                            (0.100, -0.040, 1.652, 1.578, 0.0085), (0.090, -0.058, 1.645, 1.605, 0.0060), (0.104, -0.008, 1.700, 1.628, 0.009)):
        add('under', [V((x - 0.022, y + 0.012, z0 + 0.036)), V((x, y, z0)), V((x + U(-0.004, 0.016), y - 0.010, zt))], w, 13 if w < 0.0105 else 12, n=7, cross=diamond, flat=0.5,
            out=(1, -0.6, 0.1))

    # ---- 4 flyaways + the one long ahoge
    for i in range(14):
        ph = math.radians(U(40, 320)) if i < 10 else math.radians(U(-70, 70))
        th = U(0.3, 1.5) if i < 10 else U(0.2, 0.7)
        out_ = U(0.022, 0.038)
        drop = U(0.15, 0.75)
        sw = U(-0.6, 0.6)
        add('fly', [scalp(th, ph, 0.010), scalp(th + drop * 0.45, ph + sw * 0.35, out_ * 0.72), scalp(th + drop, ph + sw, out_ * U(0.6, 1.1))],
            U(0.0017, 0.0034), dark(), n=8, cross=diamond, root=1.0, flat=0.5)
    for sx, th, zt, x, y in ((-1, 0.75, 1.690, 0.112, -0.030), (1, 0.70, 1.700, 0.110, -0.020), (-1, 0.35, 1.790, 0.100, -0.040)):
        r0 = scalp(th, sx * U(1.0, 1.5), 0.012)
        add('fly', [r0, V((sx * (x - 0.030), y - 0.012, (r0.z + zt) / 2 + 0.018)), V((sx * x, y, zt))], U(0.0022, 0.0042), dark(), n=7, cross=diamond, root=1.0, flat=0.5)
    add('ahoge', [V((0.016, -0.014, 1.798)), V((0.018, -0.028, 1.842)), V((-0.002, -0.040, 1.864)), V((-0.026, -0.048, 1.868)), V((-0.044, -0.052, 1.856)), V((-0.050, -0.054, 1.840))],
        0.0017, 14, n=14, out=(0, -1, 0.2), root=0.9, flat=0.6, vt=True)
    print('CHECK strands', sum(count.values()), count)


# ---------------------------------------------------------------- objects, materials
def material(name, albedo, emit, rough, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; L = nt.links; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = 0.0

    def tex(f):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(HERE, 'head_tex', f)); n.image.pack(); return n
    L.new(tex(albedo).outputs['Color'], b.inputs['Base Color'])
    L.new(tex(emit).outputs['Color'], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = strength
    return m


def build(arm):
    g = Geo()
    build_face(g); build_neck(g); build_extras(g)
    nface = len(g.f)
    nvert_face = len(g.v)
    g.v = [V((p.x, p.y, 1.650 - (1.650 - p.z) * 0.93)) if (i < nvert_face and 1.57 < p.z < 1.650) else p for i, p in enumerate(g.v)]
    build_cap(g); build_hair(g)
    g.v = [V(PIVOT) + (p - V(PIVOT)) * SCALE for p in g.v]
    me = bpy.data.meshes.new('surveyor_head')
    me.from_pydata(g.v, [], g.f)
    ob = bpy.data.objects.new('surveyor_head', me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(material('head_face', 'face_albedo.png', 'face_emit.png', 0.85, 1.6))
    me.materials.append(material('head_hair', 'hair_albedo.png', 'hair_emit.png', 0.72, 0.9))
    uv = me.uv_layers.new(name='UVMap')
    assert len(me.polygons) == len(g.f)
    for p, uvs, m in zip(me.polygons, g.uv, g.m):
        p.material_index = m; p.use_smooth = True
        for li, t in zip(p.loop_indices, uvs): uv.data[li].uv = t
    me.update()
    auto = [v.normal.copy() for v in me.vertices]
    me.normals_split_custom_set_from_vertices([tuple(n if n is not None else a) for n, a in zip(g.n, auto)])
    groups = {}
    for i, w in enumerate(g.w):
        for name, x in w.items():
            if name not in groups: groups[name] = ob.vertex_groups.new(name=name)
            groups[name].add([i], x, 'REPLACE')
    ob.parent = arm
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = arm
    tri = lambda fs: sum(len(f) - 2 for f in fs)
    print(f'TRIS head face+neck {tri(g.f[:nface])} hair {tri(g.f[nface:])} total {tri(g.f)}')
    return ob


def cut_preview(body):
    """delete the old head from the Blender copy of the body (preview renders; the game file is spliced from the glb)"""
    me = body.data
    hi = body.vertex_groups['head'].index
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    dl = bm.verts.layers.deform.active
    seen, drop = set(), []
    for v0 in bm.verts:
        if v0 in seen: continue
        stack, comp = [v0], []
        seen.add(v0)
        while stack:
            v = stack.pop(); comp.append(v)
            for e in v.link_edges:
                o = e.other_vert(v)
                if o not in seen: seen.add(o); stack.append(o)
        headness = sum(v[dl].get(hi, 0.0) for v in comp) / len(comp)
        neck = all(_on_neck((v.co.x, v.co.z, -v.co.y)) for v in comp)
        if headness > 0.97 or neck: drop += comp
    bmesh.ops.delete(bm, geom=drop, context='VERTS')
    bm.to_mesh(me); bm.free()


def relink(blend_dir):
    """the baked body images are saved next to the blend; point them there if their stored path is from another machine"""
    for im in bpy.data.images:
        if im.source == 'FILE' and not im.packed_file:
            p = os.path.join(blend_dir, os.path.basename(im.filepath.replace('\\', '/')))
            if os.path.exists(p): im.filepath = p


def main(out, base=None):
    os.makedirs(out, exist_ok=True)
    if base:
        bpy.ops.wm.open_mainfile(filepath=base)
        relink(os.path.dirname(os.path.abspath(base)))
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    body = bpy.data.objects['surveyor_mesh']
    ob = build(arm)
    # head-only glb (skeleton + head), for the splice
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(filepath=out + '/head_raw.glb', export_format='GLB', use_selection=True, export_animations=False, export_skins=True,
                              export_apply=False, export_yup=True, export_def_bones=False, export_image_format='AUTO', export_normals=True)
    cut_preview(body)
    bpy.ops.wm.save_as_mainfile(filepath=out + '/head.blend')
    print('DONE head')


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    main(a[0], a[1] if len(a) > 1 else None)
