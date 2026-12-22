"""NOONTIDE - Arcflare Pistol v2 (headless Blender 4.5/5.x). v1 (build_arcflare.py) is left untouched.

Usage: blender -b -P tools/gun/build_arcflare_v2.py -- [draft|full] [res]
 env GUN_OUT  = where arcflare_fp_v2.glb/.json go (default public/assets/weapons)
 env GUN_WORK = bake maps and .blend (required to be writable)
Same reference tracing, node names, pivots, axes, origin and extents as v1 (the game scales and centres by bounding box).
Profiles are in side-view reference pixels (y down), S converts px -> metres; muzzle = +Y, up = +Z, visible side = -X.
"""
import bpy, bmesh, math, json, sys, os
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MODE = ARGS[0] if ARGS else 'draft'
RES = int(ARGS[1]) if len(ARGS) > 1 else 2048
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.environ.get('GUN_OUT') or ROOT + '/public/assets/weapons'
WORK = os.environ.get('GUN_WORK') or '/tmp/arcflare_v2_work'
os.makedirs(OUT, exist_ok=True); os.makedirs(WORK, exist_ok=True)

S = 0.0003            # metres per reference pixel
X0, Z0 = 700, 395     # reference pixel that becomes the model origin (grip top, hand position)


def W(px, py, u=0.0):
    """side-px (px,py) + lateral px u -> blender world"""
    return Vector((u * S, (X0 - px) * S, (Z0 - py) * S))


# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
ROOT_OBJ = bpy.data.objects.new('arcflare', None)
scene.collection.objects.link(ROOT_OBJ)

# ---------------------------------------------------------------- images (bake targets / inputs)
IMG = {}


def newimg(name, cs):
    im = bpy.data.images.new(name, RES, RES, alpha=False)
    im.colorspace_settings.name = cs
    im.generated_color = (0, 0, 0, 1)
    IMG[name] = im
    return im


PROC = (MODE == 'full')
if PROC:
    newimg('ao', 'Non-Color'); newimg('curv', 'Non-Color')

# ---------------------------------------------------------------- source materials
def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c]
    return (*lin, 1.0)


MATS = {}


def N_(nt, typ, **kw):
    n = nt.nodes.new(typ)
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def src_mat(name, base, rough, wear, wear_amt, kind='plain', metal=0.0, rvar=0.06):
    """Source material.  Draft: flat principled.  Full: procedural (curvature wear, AO cavity,
    mottling, micro-normal) used only for baking."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); L = nt.links
    out = N_(nt, 'ShaderNodeOutputMaterial'); bs = N_(nt, 'ShaderNodeBsdfPrincipled')
    L.new(bs.outputs['BSDF'], out.inputs['Surface'])
    bs.inputs['Metallic'].default_value = metal
    base_c, wear_c = hexc(base), hexc(wear)
    if not PROC:
        bs.inputs['Base Color'].default_value = base_c
        bs.inputs['Roughness'].default_value = rough
        MATS[name] = m
        return m
    tc = N_(nt, 'ShaderNodeTexCoord')
    ao = N_(nt, 'ShaderNodeTexImage'); ao.image = IMG['ao']; L.new(tc.outputs['UV'], ao.inputs['Vector'])
    cv = N_(nt, 'ShaderNodeTexImage'); cv.image = IMG['curv']; L.new(tc.outputs['UV'], cv.inputs['Vector'])
    n1 = N_(nt, 'ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 14; n1.inputs['Detail'].default_value = 5
    L.new(tc.outputs['Object'], n1.inputs['Vector'])
    n2 = N_(nt, 'ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 900; n2.inputs['Detail'].default_value = 6
    L.new(tc.outputs['Object'], n2.inputs['Vector'])
    n3 = N_(nt, 'ShaderNodeTexNoise'); n3.inputs['Scale'].default_value = 140; n3.inputs['Detail'].default_value = 7
    L.new(tc.outputs['Object'], n3.inputs['Vector'])

    def mr(inp, a, b, c=0.0, d=1.0):
        n = N_(nt, 'ShaderNodeMapRange'); n.clamp = True
        n.inputs['From Min'].default_value = a; n.inputs['From Max'].default_value = b
        n.inputs['To Min'].default_value = c; n.inputs['To Max'].default_value = d
        L.new(inp, n.inputs['Value']); return n.outputs['Result']

    def mul(a, b):
        n = N_(nt, 'ShaderNodeMath', operation='MULTIPLY'); L.new(a, n.inputs[0])
        if isinstance(b, float): n.inputs[1].default_value = b
        else: L.new(b, n.inputs[1])
        return n.outputs[0]

    # wear = convex-edge curvature * chip noise
    wmask = mul(mr(cv.outputs['Color'], 0.35, 0.8), mr(n3.outputs['Fac'], 0.36, 0.6))
    # thin scuffs on edges plus a soft stylised edge highlight
    hi = mul(mr(cv.outputs['Color'], 0.2, 0.75), 0.32)
    wadd = N_(nt, 'ShaderNodeMath', operation='ADD'); wadd.use_clamp = True
    L.new(mul(wmask, wear_amt * 0.45), wadd.inputs[0]); L.new(mul(hi, wear_amt), wadd.inputs[1])
    wmask = wadd.outputs[0]
    mott = mr(n1.outputs['Fac'], 0.3, 0.7, 0.955, 1.045)
    mg = N_(nt, 'ShaderNodeMix', data_type='RGBA'); mg.blend_type = 'MIX'
    L.new(wmask, mg.inputs['Factor'])
    # base * mottling
    bm = N_(nt, 'ShaderNodeMix', data_type='RGBA'); bm.blend_type = 'MULTIPLY'; bm.inputs['Factor'].default_value = 1.0
    bm.inputs[6].default_value = base_c
    mott3 = N_(nt, 'ShaderNodeCombineColor'); L.new(mott, mott3.inputs[0]); L.new(mott, mott3.inputs[1]); L.new(mott, mott3.inputs[2])
    L.new(mott3.outputs[0], bm.inputs[7])
    L.new(bm.outputs[2], mg.inputs[6]); mg.inputs[7].default_value = wear_c
    # AO cavity darkening (stylised, 45%)
    cav = N_(nt, 'ShaderNodeMix', data_type='RGBA'); cav.blend_type = 'MULTIPLY'
    cav.inputs['Factor'].default_value = 0.0
    aom = mr(ao.outputs['Color'], 0.0, 1.0, 0.45, 1.0)
    ao3 = N_(nt, 'ShaderNodeCombineColor'); [L.new(aom, ao3.inputs[i]) for i in range(3)]
    cav.inputs['Factor'].default_value = 1.0
    L.new(mg.outputs[2], cav.inputs[6]); L.new(ao3.outputs[0], cav.inputs[7])
    L.new(cav.outputs[2], bs.inputs['Base Color'])
    # roughness variation + rougher at wear
    rn0 = mr(n2.outputs['Fac'], 0.3, 0.7, -rvar * 0.5, rvar * 0.5)
    sm = mr(n1.outputs['Fac'], 0.35, 0.65, -rvar, rvar)      # broad smudges
    rsum = N_(nt, 'ShaderNodeMath', operation='ADD'); L.new(rn0, rsum.inputs[0]); L.new(sm, rsum.inputs[1])
    rn = rsum.outputs[0]
    radd = N_(nt, 'ShaderNodeMath', operation='ADD'); radd.inputs[0].default_value = rough; L.new(rn, radd.inputs[1])
    rw = mul(wmask, 0.25)
    radd2 = N_(nt, 'ShaderNodeMath', operation='ADD'); L.new(radd.outputs[0], radd2.inputs[0]); L.new(rw, radd2.inputs[1])
    L.new(radd2.outputs[0], bs.inputs['Roughness'])
    # micro normal
    bump = N_(nt, 'ShaderNodeBump'); bump.inputs['Distance'].default_value = 0.0004
    bvl = N_(nt, 'ShaderNodeBevel'); bvl.samples = 8; bvl.inputs['Radius'].default_value = 0.00045
    L.new(bvl.outputs['Normal'], bump.inputs['Normal'])
    if kind == 'knurl':
        sep = N_(nt, 'ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sep.inputs[0])
        f = 2 * math.pi / 0.0026
        def sn(sign):
            a = N_(nt, 'ShaderNodeMath', operation='ADD' if sign > 0 else 'SUBTRACT')
            L.new(sep.outputs[1], a.inputs[0]); L.new(sep.outputs[2], a.inputs[1])
            m_ = N_(nt, 'ShaderNodeMath', operation='MULTIPLY'); L.new(a.outputs[0], m_.inputs[0]); m_.inputs[1].default_value = f
            s_ = N_(nt, 'ShaderNodeMath', operation='SINE'); L.new(m_.outputs[0], s_.inputs[0])
            return s_.outputs[0]
        prod = N_(nt, 'ShaderNodeMath', operation='MULTIPLY'); L.new(sn(1), prod.inputs[0]); L.new(sn(-1), prod.inputs[1])
        h = mr(prod.outputs[0], -0.6, 0.6)
        grain = mr(n2.outputs['Fac'], 0.3, 0.7, 0.0, 0.25)
        hh = N_(nt, 'ShaderNodeMath', operation='ADD'); L.new(h, hh.inputs[0]); L.new(grain, hh.inputs[1])
        L.new(hh.outputs[0], bump.inputs['Height']); bump.inputs['Strength'].default_value = 1.0
    else:
        L.new(n2.outputs['Fac'], bump.inputs['Height']); bump.inputs['Strength'].default_value = 0.035 if kind == 'plain' else 0.28
    L.new(bump.outputs['Normal'], bs.inputs['Normal'])
    MATS[name] = m
    return m


def make_materials():
    # name, base, rough, wear colour, wear amount
    src_mat('polymer', '#D3C9D6', 0.34, '#F1EAF4', 0.55)                    # satin light shell
    src_mat('charcoal', '#4C4554', 0.42, '#8A8190', 0.8)                    # satin dark frame
    src_mat('graphite', '#67616F', 0.33, '#A39BAA', 0.8)                    # lighter satin insets
    src_mat('plate', '#5B5465', 0.36, '#9A91A4', 0.8)                       # emblem plate
    src_mat('gap', '#1D1721', 0.75, '#2A2430', 0.2)                          # recess floors
    src_mat('rubber', '#39333E', 0.7, '#544C57', 0.6, kind='rough', rvar=0.04)
    src_mat('knurl', '#3A343F', 0.68, '#5A525E', 0.6, kind='knurl', rvar=0.04)
    src_mat('pink', '#E9608A', 0.24, '#FFC3D3', 0.7, rvar=0.05)              # coated
    src_mat('steel', '#AFA8B2', 0.3, '#E8E4EA', 0.5, metal=1.0, rvar=0.09)


def emit_mat(name, color, strength, base='#40202c'):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = hexc(base)
    bs.inputs['Roughness'].default_value = 0.4
    bs.inputs['Emission Color'].default_value = hexc(color)
    bs.inputs['Emission Strength'].default_value = strength
    MATS[name] = m
    return m


def plain_mat(name, color, rough, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = hexc(color)
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal
    MATS[name] = m
    return m


make_materials()
emit_mat('glow_strip', '#FF6C98', 2.4)
emit_mat('glow_core', '#FF5CA0', 5.0)
emit_mat('glow_core_hot', '#FFC4DC', 7.0, base='#ffffff')
emit_mat('glow_emblem', '#FF75A0', 2.4)
emit_mat('glow_strip_hot', '#FFB6D8', 3.0, base='#ffffff')
emit_mat('glow_emblem_hot', '#FFB4CC', 2.6, base='#ffd0e0')
emit_mat('glow_ring', '#FF5890', 2.2)
plain_mat('charm_cream', '#F4E2DD', 0.62)
plain_mat('charm_pink', '#EA7FA2', 0.45)
plain_mat('charm_dark', '#3B2D36', 0.5)
plain_mat('charm_steel', '#A9A8B0', 0.3, 0.9)
plain_mat('charm_grey', '#8F8890', 0.5)

# ---------------------------------------------------------------- geometry helpers
def centroid(poly):
    return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))


def scale_poly(poly, f):
    cx, cy = centroid(poly)
    return [(cx + (x - cx) * f, cy + (y - cy) * f) for x, y in poly]


def chaikin(pts, n=2):
    for _ in range(n):
        new = []
        for i in range(len(pts)):
            p, q = pts[i], pts[(i + 1) % len(pts)]
            new.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            new.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        pts = new
    return pts


def seg_poly(p, q, w):
    dx, dy = q[0] - p[0], q[1] - p[1]; l = math.hypot(dx, dy); nx, ny = -dy / l * w / 2, dx / l * w / 2
    return [(p[0] + nx, p[1] + ny), (q[0] + nx, q[1] + ny), (q[0] - nx, q[1] - ny), (p[0] - nx, p[1] - ny)]


def clip(poly, nx, ny, c):
    """keep part of poly where nx*x+ny*y+c >= 0 (Sutherland-Hodgman)"""
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        da, db = nx * a[0] + ny * a[1] + c, nx * b[0] + ny * b[1] + c
        if da >= 0: out.append(a)
        if (da >= 0) != (db >= 0):
            t = da / (da - db); out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def regular(cx, cy, r, n=8, rot=22.5):
    return [(cx + r * math.cos(math.radians(rot + 360 / n * i)), cy + r * math.sin(math.radians(rot + 360 / n * i))) for i in range(n)]


def octagon(cx, cy, hw, hh, ch):
    return [(cx - hw + ch, cy - hh), (cx + hw - ch, cy - hh), (cx + hw, cy - hh + ch), (cx + hw, cy + hh - ch),
            (cx + hw - ch, cy + hh), (cx - hw + ch, cy + hh), (cx - hw, cy + hh - ch), (cx - hw, cy - hh + ch)]


def new_obj(name, bm, mat):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    if mat: me.materials.append(MATS[mat])
    return ob


def prism(name, poly, xr, mat, plane='YZ', sym=False, bev=0.0, seg=2, ang=32, weights=False, smooth_limit=None):
    """Extrude 2D polygon. plane YZ: poly in side px, extruded laterally xr=(lo,hi) px.
    plane XZ: poly=(lateral u, py) extruded along the gun axis between side-px values xr=(front,back)."""
    bm = bmesh.new()
    ranges = [xr] + ([(-xr[1], -xr[0])] if sym else [])
    for lo, hi in ranges:
        if plane == 'YZ':
            vs = [bm.verts.new(W(px, py, lo)) for px, py in poly]
        else:
            vs = [bm.verts.new(W(lo, py, u)) for u, py in poly]
        f = bm.faces.new(vs)
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        vv = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
        vec = Vector(((hi - lo) * S, 0, 0)) if plane == 'YZ' else Vector((0, -(hi - lo) * S, 0))
        bmesh.ops.translate(bm, vec=vec, verts=vv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_obj(name, bm, mat)
    ob['bev'] = bev; ob['seg'] = seg; ob['ang'] = ang
    if weights:
        a = ob.data.attributes.new('bevel_weight_edge', 'FLOAT', 'EDGE')
        a.data.foreach_set('value', [1.0] * len(ob.data.edges))
    return ob


def apply_mod(ob, mod):
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def join(objs, name):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    return ob


def bevel(ob, width, segments, method='ANGLE', angle=32):
    if width <= 0: return
    b = ob.modifiers.new('bv', 'BEVEL'); b.limit_method = method; b.width = width * S; b.segments = segments
    if method == 'ANGLE': b.angle_limit = math.radians(angle)
    b.miter_outer = 'MITER_ARC'
    apply_mod(ob, b)


def cut(ob, tools, bev1, seg1=1, bev2=1.0):
    """boolean-cut tools out of ob (ob built with weights=True), chamfer the original edges, micro-round everything."""
    for t in tools:     # one boolean per tool: overlapping tools joined into one mesh wreck the result
        bmesh_t = bmesh.new(); bmesh_t.from_mesh(t.data); bmesh.ops.recalc_face_normals(bmesh_t, faces=bmesh_t.faces)
        bmesh_t.to_mesh(t.data); bmesh_t.free()
        before = len(ob.data.polygons)
        m = ob.modifiers.new('bool', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = t; m.solver = 'EXACT'
        apply_mod(ob, m)
        if len(ob.data.polygons) < 6: print('Error: boolean emptied', ob.name, before)
        bpy.data.objects.remove(t, do_unlink=True)
    bevel(ob, bev1, seg1, method='WEIGHT')
    bevel(ob, bev2, MSEG, angle=28)
    ob['bev'] = 0


MSEG = 1


def finish(ob):
    """flat chamfer + micro round, smooth shading + weighted normals."""
    bv = ob.get('bev', 0)
    if bv > 0:
        bevel(ob, bv * 1.05, 1, angle=ob['ang'])
        bevel(ob, min(bv * 0.22, 1.1), MSEG, angle=20)
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    wn = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); wn.mode = 'FACE_AREA'; wn.weight = 80; wn.keep_sharp = True; wn.thresh = 0.01
    apply_mod(ob, wn)


def finish_charm(ob):
    """v1 finish, so the charm (which sets the bottom of the bounding box) is the same mesh"""
    if ob.get('bev', 0) > 0: bevel(ob, ob['bev'] * 1.3, ob['seg'] + 1, angle=ob['ang'])
    ob['bev'] = 0; finish(ob)


def set_origin(ob, pivot):
    ob.data.transform(Matrix.Translation(-Vector(pivot)))
    ob.location = Vector(pivot)


BODY, STRIPS = [], []


def part(name, poly, xr, mat, bev, plane='YZ', sym=False, seg=2, group=None, ang=32):
    o = prism(name, poly, xr, mat, plane=plane, sym=sym, bev=bev, seg=seg, ang=ang)
    (group if group is not None else BODY).append(o)
    return o


# ================================================================ PROFILES (reference px)
SLIDE = [(120, 118), (134, 98), (300, 96), (600, 90), (612, 130), (588, 185), (562, 214), (160, 214), (138, 200)]
TOPCOVER = [(620, 96), (846, 104), (874, 136), (868, 152), (620, 152)]
HEX = [(565, 215), (600, 158), (836, 156), (868, 205), (846, 256), (652, 264)]
CORE_UP = [(98, 150), (120, 128), (640, 118), (850, 138), (892, 175), (892, 262), (850, 300), (720, 334), (560, 336),
           (150, 334), (105, 300), (96, 240)]
LOWER = [(138, 350), (152, 320), (330, 316), (418, 262), (590, 258), (592, 284), (458, 312), (384, 356), (300, 370), (162, 372)]
STRIPE = [(538, 232), (538, 252), (366, 252), (302, 316), (264, 316), (326, 232)]
SLASH_S = [(207, 283), (222, 283), (250, 246), (235, 246)]
GUARD_O = [(384, 336), (645, 330), (645, 468), (436, 468), (390, 416)]
GUARD_I = [(426, 366), (612, 366), (612, 438), (458, 438), (422, 402)]
GUARD = [(382, 352), (414, 350), (458, 418), (642, 418), (642, 458), (432, 458), (398, 420)]
TRIGGER = [(548, 330), (590, 334), (606, 372), (594, 418), (568, 432), (534, 432), (546, 396), (552, 362)]
WING = [(858, 148), (906, 158), (930, 186), (932, 236), (902, 264), (862, 262)]
RSIGHT = [(650, 100), (664, 68), (806, 64), (830, 98)]
FBLADE = [(100, 62), (108, 48), (228, 48), (246, 62), (244, 88), (112, 88)]
FNUB = [(92, 70), (104, 38), (146, 38), (150, 70), (150, 94), (94, 94)]
CORE_GRIP = [(575, 320), (640, 380), (645, 450), (655, 530), (676, 585), (700, 612), (880, 549.7), (800, 325), (720, 320)]
STRAP = [(700, 322), (790, 298), (846, 408), (880, 518), (836, 534), (700, 330)]
PANEL = [(652, 420), (700, 372), (752, 410), (806, 524), (772, 566), (694, 566), (664, 524)]
BASE = [(660, 564), (676, 598), (680, 640), (688, 657), (700, 664), (822, 606), (838, 594), (886, 598), (893, 566), (888, 516), (850, 524), (700, 584)]


def prism_w(name, poly, xr, mat, plane='YZ', sym=False):
    """prism that will be boolean-cut (bevel weights on its own edges)."""
    return prism(name, poly, xr, mat, plane=plane, sym=sym, bev=0, weights=True)


def loft(name, pa, xa, pb, xb, mat, bev, group=None, ang=18):
    """XZ cross-section pa at gun-axis px xa joined to pb at xb (same point count)"""
    bm = bmesh.new()
    a = [bm.verts.new(W(xa, py, u)) for u, py in pa]
    b = [bm.verts.new(W(xb, py, u)) for u, py in pb]
    bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(len(a)):
        j = (i + 1) % len(a); bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_obj(name, bm, mat); ob['bev'] = bev; ob['seg'] = 2; ob['ang'] = ang
    (group if group is not None else BODY).append(ob)
    return ob


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def tool(poly, xr, plane='YZ', sym=False):
    return prism('tool', poly, xr, None, plane=plane, sym=sym)


def oriented(c, d, half_len, half_w):
    """rectangle centred at c, long axis along unit vector d"""
    n = (-d[1], d[0])
    return [(c[0] + d[0] * a + n[0] * b, c[1] + d[1] * a + n[1] * b) for a, b in
            ((-half_len, -half_w), (half_len, -half_w), (half_len, half_w), (-half_len, half_w))]


def pin(name, cx, cy, r, u, depth=2.0, mat='steel', n=8):
    """side pin head on both flanks, outer face at lateral u"""
    part(name, regular(cx, cy, r, n), (u - depth, u), mat, 0.7, sym=True)
    part(name + 's', rect(cx - r * 0.55, cy - 0.9, cx + r * 0.55, cy + 0.9), (u - 0.6, u + 0.35), 'gap', 0.2, sym=True)


SLASHES = [[(x, 179), (x + 20, 179), (x + 41, 136), (x + 21, 136)] for x in (348, 387, 426)]
WINDOW = [(168, 120), (212, 120), (222, 146), (178, 146)]
SLIDE_PLATE = [(134, 121), (147, 105), (296, 103), (312, 117), (470, 112), (483, 99), (588, 98), (599, 130), (579, 180),
               (556, 204), (170, 204), (149, 191)]
HEX_PLATE = [(590, 210), (622, 156), (690, 154), (700, 164), (716, 164), (726, 154), (826, 154), (858, 204), (832, 262), (652, 266)]
HEX_OUT = [(554, 212), (592, 140), (848, 140), (886, 205), (850, 278), (638, 280)]
CORE_PANEL = [(196, 219), (548, 219), (566, 236), (552, 272), (334, 274), (292, 322), (200, 326), (186, 300), (186, 232)]
LOWER_DEEP = [(134, 352), (150, 318), (330, 316), (418, 262), (590, 258), (594, 290), (476, 318), (424, 356), (384, 362),
              (362, 386), (172, 388), (144, 372)]
LOWER_PLATE = [(148, 350), (163, 328), (337, 326), (424, 272), (578, 268), (580, 286), (462, 310), (414, 348), (374, 353),
               (352, 376), (178, 378), (158, 366)]
GUARD_OUT = [(370, 340), (648, 330), (648, 488), (428, 488), (374, 424)]
def build():
    # ------------------------------------------------ dark frame core
    core = prism_w('core_up', CORE_UP, (-83, 83), 'charcoal')
    cut(core, [tool(rect(590, 290, 700, 294), (80, 100), sym=True), tool([(108, 292), (150, 292), (146, 296), (108, 296)], (80, 100), sym=True),
               tool([(600, 300), (640, 326), (636, 330), (596, 304)], (80, 100), sym=True),
               tool(octagon(0, 230, 50.5, 58.5, 18), (40, 119), plane='XZ')], 7, 1, 1.0); BODY.append(core)
    part('core_grip', CORE_GRIP, (-66, 66), 'rubber', 5)
    part('core_panel', CORE_PANEL, (81, 85.6), 'charcoal', 2.2, sym=True)

    # ------------------------------------------------ slide: shell + raised cheek plates, real cuts
    sl = prism_w('slide', SLIDE, (-107, 107), 'polymer')
    tools = [tool(p, (103, 140), sym=True) for p in SLASHES]
    tools.append(tool(WINDOW, (100, 140), sym=True))
    for p in (rect(306, 189, 476, 192.5), rect(488, 189, 562, 192.5)):
        tools.append(tool(p, (103.5, 140), sym=True))
    tools.append(tool(rect(298, 70, 301.5, 112), (-140, 140)))            # seam across the top
    tools.append(tool(rect(505, 70, 508.5, 104), (-140, 140)))
    tools.append(tool(rect(258, 80, 612, 106), (-22, 22)))                # top channel
    cut(sl, tools, 13, 1, 1.0); BODY.append(sl)
    ch = prism_w('cheek_r', SLIDE_PLATE, (104, 112), 'polymer', sym=True)
    tools = [tool(p, (100, 140), sym=True) for p in SLASHES]
    tools.append(tool(scale_poly(WINDOW, 1.16), (100, 140), sym=True))
    tools.append(tool(rect(306, 188.5, 476, 192.5), (109, 140), sym=True))
    tools.append(tool(rect(488, 188.5, 562, 192.5), (109, 140), sym=True))
    tools.append(tool([(486, 96), (489.5, 96), (473, 190), (469.5, 190)], (108.5, 140), sym=True))
    cut(ch, tools, 4.5, 1, 0.9); BODY.append(ch)
    for i, p in enumerate(SLASHES):
        part('slash%d' % i, scale_poly(p, 0.97), (101, 112), 'pink', 1.2, sym=True)
    part('win_lip', scale_poly(WINDOW, 1.02), (100, 108), 'gap', 0.8, sym=True)
    part('win_bar', scale_poly(WINDOW, 0.6), (104, 109.4), 'graphite', 1.0, sym=True)
    # top channel: dark floor, vent comb, pink inlays, side rails
    part('groove_floor', [(262, 101), (610, 101), (610, 111), (262, 111)], (-20, 20), 'gap', 1.0)
    for k in range(9):
        x = 318 + k * 19
        part('vent%d' % k, [(x, 97), (x + 9, 97), (x + 13, 104), (x + 4, 104)], (-17, 17), 'graphite', 1.4)
    part('rib_rear', [(505, 95), (608, 93), (608, 104), (505, 104)], (-13, 13), 'charcoal', 3)
    part('rib_pink', [(530, 92.5), (586, 91.5), (586, 97), (530, 97)], (-5, 5), 'pink', 1.6)
    part('inlay', [(320, 94.5), (486, 91.8), (486, 100), (320, 102)], (30, 37), 'pink', 1.2, sym=True)
    part('rail', [(312, 92.6), (500, 89.6), (500, 100), (312, 103)], (56, 78), 'charcoal', 2.4, sym=True)
    for k in range(5):
        x = 180 + k * 15
        part('serr%d' % k, [(x, 93), (x + 7, 93), (x + 7, 101), (x, 101)], (30, 70), 'charcoal', 1.2, sym=True)

    # ------------------------------------------------ rear cover (top), layered
    rc = prism_w('rear_cover', TOPCOVER, (-100, 100), 'polymer')
    tools = [tool(rect(838, 60, 842, 118), (-62, 62)), tool(rect(851, 60, 855, 126), (-62, 62)),
             tool(rect(656, 60, 834, 106), (46, 50), sym=True), tool([(618, 118), (700, 118), (712, 130), (618, 130)], (96, 120), sym=True),
             tool(rect(722, 128, 846, 132), (97, 120), sym=True)]
    cut(rc, tools, 9, 1, 1.0); BODY.append(rc)
    part('rear_cover_dk', [(622, 150), (840, 156), (850, 162), (622, 162)], (-96, 96), 'gap', 1.0)
    part('cover_pad', [(668, 94.5), (826, 100), (826, 108), (668, 106)], (58, 86), 'graphite', 2.2, sym=True)
    for k in range(4):
        x = 690 + k * 30
        part('pad_slit%d' % k, [(x, 92), (x + 8, 92), (x + 8, 101), (x, 101)], (62, 82), 'gap', 0.8, sym=True)

    # ------------------------------------------------ hex side plates: recessed frame, dark gap, thick raised plate
    pocket = scale_poly(HEX_PLATE, 1.1)
    hx = prism_w('hex', HEX_OUT, (-103, 103), 'charcoal')
    cut(hx, [tool(pocket, (95, 130), sym=True)], 7, 1, 1.1); BODY.append(hx)
    part('hex_gap', scale_poly(pocket, 0.995), (90, 96), 'gap', 0.8, sym=True)
    part('hex_plate', HEX_PLATE, (93, 109.8), 'plate', 8.5, sym=True)
    pin('hex_pin', 866, 205, 5.5, 104.5, 4)
    part('hex_tab', [(610, 270), (664, 272), (656, 282), (618, 280)], (100, 105), 'graphite', 1.6, sym=True)

    # ------------------------------------------------ lower shell (deep shell + raised plate + keel step), stripes, guard
    lw = prism_w('lower', LOWER_DEEP, (-92, 92), 'polymer')
    cut(lw, [], 11, 1, 1.0); BODY.append(lw)
    lp = prism_w('lower_plate', LOWER_PLATE, (89, 98), 'polymer', sym=True)
    tri = [(207, 344), (219, 360), (195, 360)]
    cut(lp, [tool([(330, 356), (338, 356), (386, 316), (378, 316)], (93.5, 130), sym=True), tool(tri, (93, 130), sym=True),
             tool(rect(442, 280, 520, 284), (95, 130), sym=True)], 4.5, 1, 0.8); BODY.append(lp)
    part('tri_floor', scale_poly(tri, 1.05), (91.8, 94), 'graphite', 0.3, sym=True)
    part('keel', [(284, 382), (360, 382), (346, 408), (296, 408)], (-70, 70), 'polymer', 7)
    part('keel_line', [(286, 385), (358, 385), (357, 389), (287, 389)], (-88, 88), 'gap', 0.6)
    part('stripe', STRIPE, (82, 89.2), 'pink', 2.2, sym=True)
    part('slash_s', SLASH_S, (82, 89.2), 'pink', 1.8, sym=True)
    part('stripe_under', [(550, 222), (550, 262), (372, 262), (322, 320), (254, 320), (320, 222)], (82, 86.8), 'gap', 0.8, sym=True)
    gd = prism_w('guard', GUARD_OUT, (-25, 25), 'polymer')
    gh = tool(GUARD_I, (-50, 50))
    cut(gd, [gh, tool(rect(470, 468, 600, 473), (20, 50), sym=True)], 9, 1, 2.2); BODY.append(gd)
    pin('trig_pin', 572, 316, 6, 86.5, 3)
    pin('front_pin', 222, 306, 5.5, 87, 3)

    # ------------------------------------------------ rear wings
    part('wing', WING, (86, 108), 'polymer', 7, sym=True)
    part('wing_cap', [(866, 160), (900, 167), (916, 191), (917, 227), (896, 250), (868, 249)], (104, 109.5), 'polymer', 2.8, sym=True)
    part('wing_slot', [(874, 196), (904, 200), (904, 212), (874, 208)], (107, 110), 'pink', 0.8, sym=True)

    # ------------------------------------------------ rear plate (what the player looks at)
    fr = prism_w('rear_frame', [(-66, 98), (66, 98), (109, 146), (109, 254), (74, 306), (-74, 306), (-109, 254), (-109, 146)],
                 (854, 897), 'polymer', plane='XZ')
    cut(fr, [tool([(-60, 108), (60, 108), (82, 146), (82, 248), (56, 296), (44, 330), (-44, 330), (-56, 296), (-82, 248), (-82, 146)],
                  (840, 930), plane='XZ')], 9, 1, 1.2)
    BODY.append(fr)
    part('rear_well', [(-62, 108), (62, 108), (84, 146), (84, 250), (58, 298), (-58, 298), (-84, 250), (-84, 146)],
         (866, 886), 'gap', 1.5, plane='XZ')
    cap_a = [(-48, 112), (48, 112), (70, 136), (70, 194), (52, 208), (-52, 208), (-70, 194), (-70, 136)]
    cap_b = [(-40, 122), (40, 122), (55, 140), (55, 186), (42, 196), (-42, 196), (-55, 186), (-55, 140)]
    loft('rear_cap', cap_a, 884, cap_b, 914, 'graphite', 3.5)
    # dark tongue: stands off the rear face, then follows the backstrap down (side profile)
    part('tongue', [(866, 212), (905, 216), (905, 298), (858, 388), (824, 376), (866, 296)], (-46, 46), 'charcoal', 7)
    part('tongue_slot', [(900, 220), (906.5, 221), (906.5, 299), (860.5, 385), (855, 382), (900, 295)], (-20, 20), 'gap', 1.2)

    # ------------------------------------------------ sights
    rs = prism_w('rsight', RSIGHT, (-46, 46), 'pink')
    cut(rs, [tool(rect(600, 40, 900, 80), (-11, 11)), tool(rect(700, 40, 704, 70), (-60, 60))], 6, 1, 1.1); BODY.append(rs)
    part('rsight_floor', [(668, 79), (810, 79), (810, 84), (668, 84)], (-9, 9), 'gap', 0.5)
    part('rsight_base', [(640, 96), (840, 100), (840, 110), (640, 108)], (-52, 52), 'charcoal', 2.5)
    fb = prism_w('fblade', FBLADE, (-42, 42), 'polymer')
    cut(fb, [tool(rect(160, 30, 164, 58), (-60, 60)), tool(rect(120, 68, 220, 72), (39, 60), sym=True)], 5.5, 1, 1.0); BODY.append(fb)
    part('fneck', [(128, 84), (232, 84), (232, 102), (128, 102)], (-28, 28), 'charcoal', 2.5)
    part('fnub', FNUB, (-40, 40), 'pink', 6)

    # ------------------------------------------------ grip
    part('strap', STRAP, (-73, 73), 'polymer', 9)
    # large angular side panel as on the sheet: forward point under the emblem plate, long diagonal front edge
    side = [(722, 316), (794, 300), (848, 404), (884, 512), (880, 544), (830, 558), (800, 496), (746, 420), (698, 348), (704, 328)]
    part('side_gap', scale_poly(side, 1.045), (66, 74), 'gap', 0.8, sym=True)
    part('side_panel', side, (70, 80), 'polymer', 7, sym=True)
    part('button', [(838, 484), (848, 481), (854, 498), (844, 501)], (77, 81), 'graphite', 2.0, sym=True)
    # backstrap: one calm light panel with a single bevelled inset edge
    part('back_plate', [(830, 384), (846, 380), (890, 512), (874, 522)], (-60, 60), 'polymer', 4)
    part('back_inset', [(844, 396), (854, 393), (890, 502), (880, 506)], (-44, 44), 'polymer', 4.5)
    part('panel_top', clip(PANEL, -0.36, -1, 501 + 0.36 * 664), (-70, 70), 'knurl', 4.2)
    for k in range(5):                                                    # deep, wide ribs
        y0 = 500 + k * 33
        poly = clip(PANEL, 0.36, 1, -(y0 + 0.36 * 664))
        poly = clip(poly, -0.36, -1, (y0 + 21) + 0.36 * 664) if poly else []
        if len(poly) >= 3:
            part('rib%d' % k, poly, (-78, 78), 'rubber', 4.5)
    part('panel_back', scale_poly(PANEL, 1.07), (-66.5, 66.5), 'gap', 1.5)
    c = (735, 458); r = 26
    tri = [(c[0], c[1] - r), (c[0] + r * 0.95, c[1] + r * 0.62), (c[0] - r * 0.95, c[1] + r * 0.62)]
    for i in range(3):
        part('tri%d' % i, seg_poly(tri[i], tri[(i + 1) % 3], 5.0), (68, 72.8), 'graphite', 0.9, sym=True)

    # ------------------------------------------------ muzzle: housing, collar, deep stepped ring, liner
    HOUSE = octagon(0, 232, 80, 100, 38)
    hs = prism_w('housing', HOUSE, (100, 128), 'charcoal', plane='XZ')
    cut(hs, [tool(octagon(0, 232, 50, 60, 19), (60, 120), plane='XZ'), tool(rect(-100, 124, 100, 134), (112, 117), plane='XZ'),
             tool(rect(-100, 330, 100, 340), (112, 117), plane='XZ')], 9, 1, 1.2); BODY.append(hs)
    cl = prism_w('collar', octagon(0, 231, 76, 90, 34), (90, 102), 'graphite', plane='XZ')
    cut(cl, [tool(octagon(0, 231, 56, 64, 21), (40, 130), plane='XZ')], 4, 1, 1.0); BODY.append(cl)
    rg = prism_w('ring', octagon(0, 230, 83, 92, 36), (62, 94), 'pink', plane='XZ')
    cut(rg, [tool(octagon(0, 230, 50, 58, 18), (40, 130), plane='XZ'), tool(octagon(0, 230, 58, 66, 22), (40, 67), plane='XZ')], 13, 1, 2.0)
    BODY.append(rg)
    ln = prism_w('liner', octagon(0, 230, 50.5, 58.5, 18), (74, 119), 'charcoal', plane='XZ')
    cut(ln, [tool(octagon(0, 230, 41, 49, 14), (40, 113), plane='XZ'), tool(octagon(0, 230, 45, 53, 15), (84, 88), plane='XZ')], 2.5, 1, 0.8)
    BODY.append(ln)
    for k, (sx, sy) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):    # bore claws around the emitter
        part('claw%d' % k, octagon(sx * 26, 230 + sy * 31, 6, 6, 3), (90, 114), 'steel', 1.2, plane='XZ')

    part('nose_top', [(-96, 132), (-60, 106), (60, 106), (96, 132), (96, 146), (84, 146), (54, 124), (-54, 124), (-84, 146),
                      (-96, 146)], (126, 156), 'polymer', 3.5, plane='XZ')
    part('nose_bot', [(-76, 318), (-58, 346), (58, 346), (76, 318), (94, 330), (94, 372), (70, 394), (-70, 394), (-94, 372),
                      (-94, 330)], (140, 168), 'polymer', 5.0, plane='XZ')

    # ------------------------------------------------ bezel around the front glow strips
    bf = prism_w('bezel_f', rect(98, 218, 180, 270), (78, 88.8), 'charcoal', sym=True)
    cut(bf, [tool([(108, 230), (166, 230), (166, 252), (160, 258), (108, 258)], (84, 120), sym=True)], 3.5, 1, 0.9); BODY.append(bf)


def charm_parts(pivot_px):
    cx = 250
    parts = []

    def cp(name, poly, xr, mat, bev, sym=False, seg=2):
        o = prism(name, poly, xr, mat, bev=bev, sym=sym, seg=seg); parts.append(o); return o

    # bracket (static, on the gun)
    br = part('charm_bracket', [(226, 370), (270, 370), (268, 398), (250, 408), (230, 398)], (-13, 13), 'pink', 4, seg=2)
    # ring (YZ plane) + link
    def torus(name, center, major, minor, axis, mat, scale=(1, 1, 1)):
        bm = bmesh.new()
        import math as m_
        nu, nv = 28, 8
        verts = []
        for i in range(nu):
            for j in range(nv):
                u = 2 * m_.pi * i / nu; v = 2 * m_.pi * j / nv
                rr = major + minor * m_.cos(v)
                loc = (rr * m_.cos(u), rr * m_.sin(u), minor * m_.sin(v))
                verts.append(bm.verts.new(loc))
        for i in range(nu):
            for j in range(nv):
                a_, b_ = verts[i * nv + j], verts[i * nv + (j + 1) % nv]
                c_, d_ = verts[((i + 1) % nu) * nv + (j + 1) % nv], verts[((i + 1) % nu) * nv + j]
                bm.faces.new((a_, b_, c_, d_))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
        # torus built in XY plane (axis Z). axis 'X' -> ring in YZ plane ; 'Y' -> ring in XZ plane
        if axis == 'X': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
        if axis == 'Y': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bm.verts)
        bmesh.ops.translate(bm, vec=W(*center), verts=bm.verts)
        ob = new_obj(name, bm, mat); ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
        parts.append(ob); return ob
    torus('c_ring', (cx, 413), 14 * S, 2.8 * S, 'X', 'charm_steel')
    torus('c_l1', (cx, 437), 6 * S, 2.5 * S, 'Y', 'charm_steel', scale=(1, 1.8, 1))
    torus('c_l2', (cx, 460), 6 * S, 2.5 * S, 'X', 'charm_steel', scale=(1.8, 1, 1))
    torus('c_l3', (cx, 483), 6 * S, 2.5 * S, 'Y', 'charm_steel', scale=(1, 1.8, 1))
    torus('c_ring2', (cx, 510), 12 * S, 2.8 * S, 'X', 'charm_steel')
    cp('c_clip', [(241, 500), (259, 500), (258, 520), (242, 520)], (-7, 7), 'charm_grey', 3, seg=2)
    # face
    fy = 584
    head = [(-60, -2), (-62, -16), (-50, -72), (-20, -42), (0, -45), (20, -42), (50, -72), (62, -16), (60, -2),
            (62, 14), (46, 38), (20, 48), (0, 49), (-20, 48), (-46, 38), (-62, 14)]
    head = chaikin(head, 2)
    poly = [(cx + u, fy + v) for u, v in head]
    # screen y is down: v up => py = fy - v
    cp('c_face', poly, (-13, 13), 'charm_cream', 6.5, seg=3)
    for sgn in (-1, 1):
        # cheeks
        ch = [(cx + sgn * 38 + 11 * math.cos(t * math.pi / 8), fy - 12 + 8.5 * math.sin(t * math.pi / 8)) for t in range(16)]
        cp('c_cheek', ch, (12.6, 14.2), 'charm_pink', 0.5, sym=True, seg=1)
        ey = [(cx + sgn * 24 + 4.8 * math.cos(t * math.pi / 8), fy - 2 + 7 * math.sin(t * math.pi / 8)) for t in range(16)]
        cp('c_eye', ey, (12.6, 14.3), 'charm_dark', 0.4, sym=True, seg=1)
    mouth = [(cx - 10, fy + 13), (cx - 5, fy + 19), (cx, fy + 13), (cx + 5, fy + 19), (cx + 10, fy + 13)]
    for i in range(4):
        cp('c_mouth', seg_poly(mouth[i], mouth[i + 1], 2.6), (12.8, 14.3), 'charm_dark', 0.4, sym=True, seg=1)
    # strap tail
    cp('c_cap', [(241, 626), (259, 626), (259, 648), (241, 648)], (-9, 9), 'charm_grey', 2.5, seg=1)
    cp('c_tail', [(243, 644), (257, 644), (257, 700), (243, 700)], (-6, 6), 'charm_pink', 2.5, seg=1)
    return br, parts


def cat_emblem():
    """glowing cat face on both hex plates: outline tube with a hot core line, solid oval eyes, small nose and mouth."""
    cxp, cyp = 722, 212
    half = [(0, 25), (13, 25), (31, 50), (36, 32), (40, 10), (50, -13), (47, -27), (33, -40), (17, -46), (0, -48)]
    pts = half + [(-x, y) for x, y in half[-2:0:-1]]
    pts = [(x * 1.08, y * 0.88) for x, y in pts]
    outline = chaikin_soft([(cxp + x, cyp - y) for x, y in pts], 0.14, 2)
    objs = []
    for sgn in (-1, 1):
        def tube(name, pl, r, closed, mat, off=0.0, res=2):
            cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r * S; cu.bevel_resolution = res
            sp = cu.splines.new('POLY'); sp.points.add(len(pl) - 1)
            for i, (px_, py_) in enumerate(pl):
                v = W(px_, py_, sgn * (109.4 + off)); sp.points[i].co = (v.x, v.y, v.z, 1)
            sp.use_cyclic_u = closed; cu.use_fill_caps = True
            ob = bpy.data.objects.new(name, cu); scene.collection.objects.link(ob)
            bpy.context.view_layer.update()
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            bpy.data.objects.remove(ob)
            mo = bpy.data.objects.new(name, me); scene.collection.objects.link(mo)
            me.materials.append(MATS[mat]); objs.append(mo)

        def blob(name, poly, mat, lo=108.0, hi=111.4, b=1.2):
            o = prism(name, poly, (lo, hi) if sgn > 0 else (-hi, -lo), mat, bev=b, seg=1); finish(o); objs.append(o)

        tube('em_out', outline, 3.3, True, 'glow_emblem', -0.6)
        tube('em_hot', outline, 1.4, True, 'glow_emblem_hot', 2.2, res=1)
        for ex in (-20, 20):
            eye = [(cxp + ex + 5.4 * math.cos(t * math.pi / 8), cyp + 4 + 10.0 * math.sin(t * math.pi / 8)) for t in range(16)]
            blob('em_eye', eye, 'glow_emblem_hot')
        blob('em_nose', [(cxp - 5, cyp + 18), (cxp + 5, cyp + 18), (cxp, cyp + 23)], 'glow_emblem_hot', b=0.9)
        tube('em_mouth', [(cxp - 9, cyp + 27), (cxp - 4.5, cyp + 31), (cxp, cyp + 27.5), (cxp + 4.5, cyp + 31), (cxp + 9, cyp + 27)],
             1.5, False, 'glow_emblem', 0.3, res=1)
    return objs


def chaikin_soft(pts, f, n):
    """corner-only rounding: keeps the ears pointed while softening the outline"""
    for _ in range(n):
        new = []
        for i in range(len(pts)):
            a, p, q = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
            new.append((p[0] + (a[0] - p[0]) * f, p[1] + (a[1] - p[1]) * f))
            new.append((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
        pts = new
    return pts


def build_special():
    trig = prism('trigger', chaikin_soft(TRIGGER, 0.22, 2), (-11.5, 11.5), 'pink', bev=4.0, seg=2, ang=40)
    a = Vector((0.35, 0.94)).normalized(); p = Vector((0.94, -0.35))
    c0 = Vector((790, 580)); stub = []
    for s_, l in ((-1, 0), (1, 0), (1, -105), (-1, -105)):
        q = c0 + p * 44 * s_ + a * l; stub.append((q.x, q.y))
    cap = prism_w('cell_cap', BASE, (-79, 79), 'pink')
    cut(cap, [tool([(702, 632), (884, 566), (885.5, 570), (703.5, 636)], (75.5, 100), sym=True), tool([(838, 600), (854, 590), (862, 606), (848, 612)], (60, 100), sym=True),
              tool(rect(884, 556, 910, 562), (-52, 52)), tool(rect(884, 578, 910, 583), (-30, 30))], 9, 1, 1.4)
    cell = [prism('cell_stub', stub, (-46, 46), 'charcoal', bev=2.5, seg=1), cap,
            prism('cell_lamp', [(886, 586), (893, 572), (896, 573), (889, 589)], (-14, 14), 'graphite', bev=1.4)]
    for k in range(3):
        q = c0 + a * (-25 - k * 26)
        cell.append(prism('cell_band%d' % k, oriented((q.x, q.y), (p.x, p.y), 45.5, 4), (-48, 48), 'graphite', bev=1.5))
    # glow (emissive_strips node): saturated body + pale hot core
    st = []

    def glow(name, poly, xr, mat, bev, plane='YZ', sym=False):
        st.append(prism(name, poly, xr, mat, plane=plane, sym=sym, bev=bev, seg=1))

    glow('glow_f', [(111, 233), (163, 233), (163, 250), (158, 255), (111, 255)], (80, 88.0), 'glow_strip', 2.0, sym=True)
    glow('glow_f_hot', rect(117, 240, 157, 248), (80, 89.0), 'glow_strip_hot', 2.0, sym=True)
    glow('glow_r', [(898, 228), (909.5, 228), (909.5, 299.5), (863.5, 382), (854, 377), (898, 295)], (-13, 13), 'glow_strip', 3.0)
    glow('glow_r_hot', [(905, 236), (911.5, 236), (911.5, 300), (869.5, 376), (864, 373), (905, 296)], (-5, 5), 'glow_strip_hot', 1.6)
    ring = prism_w('glow_ring', octagon(0, 230, 42.5, 50.5, 14.5), (92, 97), 'glow_ring', plane='XZ')
    cut(ring, [tool(octagon(0, 230, 38.5, 46.5, 13), (40, 130), plane='XZ')], 1.0, 1, 0.5); st.append(ring)
    core = [prism('core_disc', regular(0, 230, 19), (104, 114), 'glow_core', plane='XZ', bev=4, seg=1),
            prism('core_hot', regular(0, 230, 10), (99, 106), 'glow_core_hot', plane='XZ', bev=2.5, seg=1)]
    return trig, cell, st, core


build()
trig, cell, strips, core = build_special()
br, charm = charm_parts(None)
BODY_FIN = BODY + [trig] + cell + strips + core
for o in BODY_FIN:
    finish(o)
for o in charm:
    finish_charm(o)
SPILL = {'strip': [o for o in strips if o.name.startswith('glow_') and not o.name.startswith('glow_ring')],
         'core': list(core)}
emb = cat_emblem()
SPILL['emblem'] = [o for o in emb]
for o in emb:
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))

for k, lst in list(SPILL.items()):
    dup = []
    for o in lst:
        c = bpy.data.objects.new(o.name + '_spill', o.data.copy()); scene.collection.objects.link(c); c.matrix_world = o.matrix_world.copy(); dup.append(c)
        c.hide_render = True
    SPILL[k] = dup
body = join(BODY, 'body')
cell_o = join(cell, 'cell'); set_origin(cell_o, W(790, 590))
trig.name = 'trigger'; set_origin(trig, W(570, 340))
core_o = join(core, 'muzzle_core'); set_origin(core_o, W(82, 230))
strips_o = join(strips + emb, 'emissive_strips')
charm_empty = bpy.data.objects.new('charm', None); scene.collection.objects.link(charm_empty)
PIV = W(250, 392); charm_empty.location = PIV
groups = {}
for o in charm:
    groups.setdefault(o.data.materials[0].name, []).append(o)
charm_meshes = []
for mname, lst in groups.items():
    o = join(lst, 'charm_' + mname.replace('charm_', ''))
    o.data.transform(Matrix.Translation(-PIV)); o.location = (0, 0, 0)
    charm_meshes.append(o)
for o in [body, cell_o, trig, core_o, strips_o, charm_empty]:
    o.parent = ROOT_OBJ
for o in charm_meshes:
    o.parent = charm_empty

# ================================================================ UV + BAKE
TEXOBJS = [body, trig, cell_o]


def select(objs):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def cull_hidden(ob):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)
    kill = []
    for f in bm.faces:
        n = f.normal
        if n.length < 0.5: continue
        c = f.calc_center_median(); pts = [c] + [v.co + (c - v.co) * 0.12 for v in f.verts]
        inside = 0
        for p in pts:
            loc, nr, idx, d = bvh.ray_cast(p + n * 0.00012, n)
            if loc is not None and nr.dot(n) > 0: inside += 1
        if inside == len(pts): kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(ob.data); bm.free()
    print('culled', len(kill), 'of', len(ob.data.polygons) + len(kill))


def tag_edges(ob):
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    flags = []
    for f in bm.faces:
        per = sum(e.calc_length() for e in f.edges)
        inr = 2 * f.calc_area() / max(per, 1e-9)
        mx = 0.0
        for e in f.edges:
            for g in e.link_faces:
                if g is not f: mx = max(mx, f.normal.angle(g.normal, 0.0))
        flags.append(1.0 if (mx > math.radians(7) and inr < 0.0014) else 0.0)
    bm.free()
    arr = [0.0] * len(me.loops)
    for p in me.polygons:
        for li in p.loop_indices: arr[li] = flags[p.index]
    a = me.attributes.new('edgew', 'FLOAT', 'CORNER'); a.data.foreach_set('value', arr)


def uv_used():
    a = 0.0; lo = [1e9, 1e9]; hi = [-1e9, -1e9]
    for o in TEXOBJS:
        bm = bmesh.new(); bm.from_mesh(o.data); uv = bm.loops.layers.uv.active
        for f in bm.faces:
            p = [l[uv].uv for l in f.loops]
            a += abs(sum(p[i - 1].x * p[i].y - p[i].x * p[i - 1].y for i in range(len(p)))) / 2
            for q in p: lo = [min(lo[0], q.x), min(lo[1], q.y)]; hi = [max(hi[0], q.x), max(hi[1], q.y)]
        bm.free()
    return a, lo, hi


def unwrap():
    for o in TEXOBJS:     # zero-area slivers give islands that wreck the packer
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.dissolve_degenerate(bm, dist=2e-6, edges=bm.edges[:])
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-10], context='FACES')
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        bm.to_mesh(o.data); bm.free()
    select(TEXOBJS)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.6, correct_aspect=True)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in TEXOBJS: shrink_far_side(o)
    select(TEXOBJS)
    for rot in (True, False):
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(margin=0.0014, rotate=rot, margin_method='FRACTION')
        bpy.ops.object.mode_set(mode='OBJECT')
        a, lo, hi = uv_used()
        print('device UV used %.3f  lo %.3f %.3f  hi %.3f %.3f' % (a, lo[0], lo[1], hi[0], hi[1]))
        if a > 0.35: break
    if a <= 0.35: raise SystemExit('Error: UV packing failed')


def shrink_far_side(ob):
    """the right flank (+X) is turned away from the player: give its islands less of the atlas"""
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    uv = bm.loops.layers.uv.active
    seen = set()
    for f0 in bm.faces:
        if f0.index in seen: continue
        isl, stack = [], [f0]; seen.add(f0.index)
        while stack:
            f = stack.pop(); isl.append(f)
            for l in f.loops:
                r = l.link_loop_radial_next
                if r == l or r.face.index in seen: continue
                if (r.link_loop_next[uv].uv - l[uv].uv).length < 1e-5 and (r[uv].uv - l.link_loop_next[uv].uv).length < 1e-5:
                    seen.add(r.face.index); stack.append(r.face)
        area = sum(f.calc_area() for f in isl) or 1e-12
        nx = sum(f.normal.x * f.calc_area() for f in isl) / area
        if nx > 0.6:
            loops = [l for f in isl for l in f.loops]
            c = sum((l[uv].uv for l in loops), Vector((0, 0))) / len(loops)
            for l in loops: l[uv].uv = c + (l[uv].uv - c) * 0.55
    bm.to_mesh(me); bm.free()


def setup_cycles():
    scene.render.engine = 'CYCLES'
    cy = scene.cycles
    cy.samples = 96; cy.use_denoising = False
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try:
                pr.compute_device_type = t; pr.get_devices()
                if any(d.type == t for d in pr.devices):
                    for d in pr.devices: d.use = (d.type == t)
                    cy.device = 'GPU'; print('bake device', t); break
            except Exception as e:
                print('dev fail', t, e)
    except Exception as e:
        print('cycles prefs', e)
    scene.render.bake.margin = 5
    scene.render.bake.margin_type = 'EXTEND'


def set_target(mats, img):
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get('BAKE_IMG') or nt.nodes.new('ShaderNodeTexImage')
        n.name = 'BAKE_IMG'; n.image = img; nt.nodes.active = n


SRC = ('polymer', 'charcoal', 'graphite', 'plate', 'gap', 'rubber', 'knurl', 'pink', 'steel')


def all_src():
    return [MATS[k] for k in SRC]


def swap_all(mat):
    saved = []
    for o in TEXOBJS:
        saved.append([s.material for s in o.material_slots])
        for s in o.material_slots: s.material = mat
    return saved


def restore(saved):
    for o, ms in zip(TEXOBJS, saved):
        for s, m in zip(o.material_slots, ms): s.material = m


def bake_pass(img, typ, **kw):
    set_target(all_src(), img)
    select(TEXOBJS)
    bpy.ops.object.bake(type=typ, **kw)


def save(img, name):
    img.filepath_raw = WORK + '/' + name + '.png'; img.file_format = 'PNG'; img.save()


def run_bake():
    setup_cycles()
    for o in TEXOBJS:
        cull_hidden(o); tag_edges(o)
        m = o.modifiers.new('tri', 'TRIANGULATE')
        if hasattr(m, 'keep_custom_normals'): m.keep_custom_normals = True
        apply_mod(o, m)
    unwrap()
    # --- AO
    metal_of = {}
    for k in SRC:
        bs = next(n for n in MATS[k].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        metal_of[k] = bs.inputs['Metallic'].default_value; bs.inputs['Metallic'].default_value = 0.0
    scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = 0.014
    scene.cycles.samples = 192
    bake_pass(IMG['ao'], 'AO'); save(IMG['ao'], 'ao')
    # --- curvature / edge map from tagged bevel strips (real geometry edges), softened
    tm = bpy.data.materials.new('tmp_curv'); tm.use_nodes = True; nt = tm.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'edgew'; at.attribute_type = 'GEOMETRY'
    nt.links.new(at.outputs['Fac'], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs[0])
    sv = swap_all(tm)
    set_target([tm], IMG['curv']); select(TEXOBJS)
    scene.cycles.samples = 4
    bpy.ops.object.bake(type='EMIT'); restore(sv)
    import numpy as np
    ci = IMG['curv']; ca = np.empty(len(ci.pixels), np.float32); ci.pixels.foreach_get(ca); ca = ca.reshape(RES, RES, 4)
    g = ca[..., 0]
    for _ in range(3):
        g = (np.roll(g, 1, 0) + g + np.roll(g, -1, 0)) / 3; g = (np.roll(g, 1, 1) + g + np.roll(g, -1, 1)) / 3
    ca[..., 0] = ca[..., 1] = ca[..., 2] = g; ci.pixels.foreach_set(ca.ravel()); save(ci, 'curv')
    # --- albedo / roughness / normal from source materials
    scene.cycles.samples = 12
    alb = newimg('albedo', 'sRGB'); rgh = newimg('rough', 'Non-Color'); nrm = newimg('normal', 'Non-Color')
    bake_pass(alb, 'DIFFUSE', pass_filter={'COLOR'}); save(alb, 'albedo')
    bake_pass(rgh, 'ROUGHNESS'); save(rgh, 'rough')
    scene.cycles.samples = 48
    bake_pass(nrm, 'NORMAL', normal_space='TANGENT'); save(nrm, 'normal')
    # --- metalness mask and world position (for the glow spill)
    scene.cycles.samples = 2
    met = newimg('metal', 'Non-Color')
    pos = bpy.data.images.new('pos', RES, RES, alpha=True, float_buffer=True); pos.colorspace_settings.name = 'Non-Color'
    pos.generated_color = (0, 0, 0, 0)

    def emit_tmp(name, setup):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(em.outputs[0], out.inputs[0]); setup(nt, em)
        return m
    tmps = {}
    for k in SRC:
        v = metal_of[k]
        tmps[k] = emit_tmp('met_' + k, lambda nt, em, v=v: setattr(em.inputs['Color'], 'default_value', (v, v, v, 1)))
    saved = [[s.material for s in o.material_slots] for o in TEXOBJS]
    for o in TEXOBJS:
        for s in o.material_slots: s.material = tmps[s.material.name]
    set_target(list(tmps.values()), met); select(TEXOBJS); bpy.ops.object.bake(type='EMIT'); restore(saved)

    def setpos(nt, em):
        g = nt.nodes.new('ShaderNodeNewGeometry'); ad = nt.nodes.new('ShaderNodeVectorMath'); ad.operation = 'ADD'
        ad.inputs[1].default_value = (0.5, 0.5, 0.5)
        nt.links.new(g.outputs['Position'], ad.inputs[0]); nt.links.new(ad.outputs[0], em.inputs['Color'])
    pm = emit_tmp('pos', setpos)
    sv = swap_all(pm); set_target([pm], pos); select(TEXOBJS); bpy.ops.object.bake(type='EMIT', use_clear=True); restore(sv)
    spill = glow_spill(pos)
    # --- ORM pack
    import numpy as np
    def px(im):
        a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); return a.reshape(-1, 4)
    aoa, rga = px(IMG['ao']), px(rgh)
    orm = np.ones_like(aoa); orm[:, 0] = aoa[:, 0]; orm[:, 1] = rga[:, 0]; orm[:, 2] = px(met)[:, 0]
    oi = newimg('orm', 'Non-Color'); oi.pixels.foreach_set(orm.ravel()); save(oi, 'orm')
    return alb, nrm, oi, spill


def glow_spill(pos):
    """soft pink light bleeding from the strips / emblem / core onto the surrounding panels (body emissive map)."""
    import numpy as np
    from mathutils.kdtree import KDTree   # Blender's python has no scipy
    a = np.empty(RES * RES * 4, np.float32); pos.pixels.foreach_get(a); a = a.reshape(-1, 4)
    valid = np.abs(a[:, :3]).sum(1) > 1e-4
    P = a[valid, :3] - 0.5
    rng = np.random.default_rng(3)

    def sample(objs, n):
        tris, wts = [], []
        for o in objs:
            me = o.data; me.calc_loop_triangles(); M = o.matrix_world
            for t in me.loop_triangles:
                v = [np.array(M @ me.vertices[i].co) for i in t.vertices]
                tris.append(v); wts.append(np.linalg.norm(np.cross(v[1] - v[0], v[2] - v[0])))
        tris = np.array(tris); w = np.array(wts); idx = rng.choice(len(tris), n, p=w / w.sum())
        r1, r2 = np.sqrt(rng.random(n))[:, None], rng.random(n)[:, None]
        T = tris[idx]
        return (1 - r1) * T[:, 0] + r1 * (1 - r2) * T[:, 1] + r1 * r2 * T[:, 2]

    bpy.context.view_layer.update()
    total = np.zeros(len(P), np.float32)
    for objs, sigma, k in ((SPILL['strip'], 0.0022, 0.55), (SPILL['emblem'], 0.0014, 0.34), (SPILL['core'], 0.0045, 0.28)):
        S_ = sample(objs, 30000)
        kd = KDTree(len(S_))
        for i, q in enumerate(S_): kd.insert(q, i)
        kd.balance()
        # only texels near these sources can receive light; one query per 0.3 mm cell
        lo, hi = S_.min(0) - 3 * sigma, S_.max(0) + 3 * sigma
        near = np.nonzero(np.all((P >= lo) & (P <= hi), axis=1))[0]
        cells, inv = np.unique(np.round(P[near] / 0.0003).astype(np.int32), axis=0, return_inverse=True)
        d = np.array([kd.find(c * 0.0003)[2] for c in cells], np.float32)[inv.ravel()]
        total[near] = np.maximum(total[near], k * np.exp(-(d / sigma) ** 2))
    col = np.array([1.0, 0.13, 0.30], np.float32)      # linear pink
    rgb = np.zeros((RES * RES, 3), np.float32); rgb[valid] = total[:, None] * col
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-8), 1 / 2.4) - 0.055)
    # dilate into the island margins
    img = srgb.reshape(RES, RES, 3); mask = valid.reshape(RES, RES)
    for _ in range(6):
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            m2 = np.roll(mask, sh, ax) & ~mask
            img[m2] = np.roll(img, sh, ax)[m2]; mask = mask | m2
    out = np.ones((RES, RES, 4), np.float32); out[..., :3] = img
    im = newimg('emis', 'sRGB'); im.pixels.foreach_set(out.ravel()); save(im, 'emis')
    return im


def final_body_material(alb, nrm, orm, emis):
    m = bpy.data.materials.new('arcflare_body'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); L = nt.links
    out = nt.nodes.new('ShaderNodeOutputMaterial'); bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    L.new(bs.outputs[0], out.inputs[0])
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = body.data.uv_layers[0].name
    def tex(img):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; L.new(uv.outputs[0], n.inputs[0]); return n
    a = tex(alb); L.new(a.outputs['Color'], bs.inputs['Base Color'])
    o = tex(orm); sp = nt.nodes.new('ShaderNodeSeparateColor'); L.new(o.outputs['Color'], sp.inputs[0])
    L.new(sp.outputs[1], bs.inputs['Roughness']); L.new(sp.outputs[2], bs.inputs['Metallic'])
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = nt.nodes.new('ShaderNodeGroup'); gn.node_tree = g; L.new(sp.outputs[0], gn.inputs[0])
    e = tex(emis); L.new(e.outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
    n = tex(nrm); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = uv.uv_map
    L.new(n.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs[0], bs.inputs['Normal'])
    return m


if PROC:
    alb, nrm, orm, spill = run_bake()
    fm = final_body_material(alb, nrm, orm, spill)
    for o in TEXOBJS:
        o.data.materials.clear(); o.data.materials.append(fm)
    for im in (alb, nrm, orm, spill): im.pack()
else:
    # draft: collapse slot duplicates only, keep flat colours
    pass

# ================================================================ EXPORT
for o in [o for lst in SPILL.values() for o in lst]:
    bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type in ('CAMERA', 'LIGHT'): bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and any(len(p.vertices) > 4 for p in o.data.polygons):
        m = o.modifiers.new('tri', 'TRIANGULATE')
        if hasattr(m, 'keep_custom_normals'): m.keep_custom_normals = True
        apply_mod(o, m)
tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
bm_t = 0
for o in bpy.data.objects:
    if o.type == 'MESH':
        bm_ = bmesh.new(); bm_.from_mesh(o.data); bm_t += len(bmesh.ops.triangulate(bm_, faces=bm_.faces[:])['faces']); bm_.free()
print('TRIS', bm_t)
bpy.context.view_layer.update()
_co = [o.matrix_world @ v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
# glTF axes: x, y = blender z, z = -blender y
print('BBOX x %.5f %.5f  y %.5f %.5f  z %.5f %.5f' % (min(c.x for c in _co), max(c.x for c in _co), min(c.z for c in _co), max(c.z for c in _co),
                                                      min(-c.y for c in _co), max(-c.y for c in _co)))
for o in bpy.data.objects:
    if o.type == 'MESH': print('  part', o.name, len(o.data.polygons))
glb = OUT + '/arcflare_fp_v2.glb' if MODE == 'full' else WORK + '/arcflare_v2_draft.glb'
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=False, export_yup=True, export_apply=False,
                          export_cameras=False, export_lights=False, export_animations=False, export_extras=False, export_tangents=(MODE == 'full'),
                          export_image_format='AUTO', export_materials='EXPORT')


def gl(v):  # blender -> gltf
    return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]


if MODE == 'full':
    a = Vector((0.35, 0.94)).normalized()
    info = {
        'file': 'arcflare_fp_v2.glb', 'units': 'metres', 'forward': '-Z', 'up': '+Y',
        'origin': 'grip, roughly where the palm sits; gun length ~0.27 m, muzzle at about z=-0.19, rear at z=+0.08',
        'tris': bm_t,
        'nodes': {
            'arcflare': {'role': 'root'},
            'body': {'role': 'static body mesh (single material, %d atlas)' % RES},
            'trigger': {'pivot': gl(W(570, 340)), 'axis': 'X', 'note': 'rotate about +X; pulling back = positive rotation about X (about 18 deg max)'},
            'muzzle_core': {'pivot': gl(W(82, 230)), 'spin_axis': 'Z', 'note': 'emissive core; spin about local Z or pulse emissiveIntensity'},
            'emissive_strips': {'pivot': [0, 0, 0], 'note': 'side strips, rear strip, cat emblems (pulse emissiveIntensity)'},
            'cell': {'pivot': gl(W(790, 590)), 'eject_dir': [round(-0.35 * 0, 4), round(-0.94, 4), round(0.35, 4)],
                     'eject_dir_note': 'slide this node along eject_dir (down and slightly rearward) ~0.09 m to eject; reverse to insert',
                     'travel_m': 0.09},
            'charm': {'pivot': gl(PIV), 'note': 'empty at the ring; swing as pendulum about X (fore/aft) and Z (sway); children: charm_* meshes'},
        },
        'muzzle_point': gl(W(55, 230)),
        'materials': {'arcflare_body': 'baked albedo/ORM/normal/emissive atlas', 'glow_strip': 'emissive 2.4', 'glow_strip_hot': 'emissive 3.0',
                      'glow_ring': 'emissive 3.0', 'glow_core': 'emissive 5.0', 'glow_core_hot': 'emissive 7.0', 'glow_emblem': 'emissive 2.6',
                      'glow_emblem_hot': 'emissive 3.0', 'charm_*': 'flat colours'},
    }
    json.dump(info, open(OUT + '/arcflare_fp_v2.json', 'w'), indent=2)
else:
    bpy.ops.wm.save_as_mainfile(filepath=WORK + '/arcflare_v2_%s.blend' % MODE)
print('DONE')
