"""NOONTIDE - Arcflare Pistol first-person weapon builder (headless Blender).

Usage: blender -b -P tools/gun/build_arcflare.py -- [draft|full] [res]
 draft: geometry + flat materials, quick export (no bake)
 full : geometry + UV pack + AO/curvature/normal/albedo/roughness bake + export

Geometry is traced from tools/gun/ref/arcflare_sheet.png (side view, 3x crop of
x1030..1470, y190..440).  All profile coordinates below are in that crop's pixels
(y down); S converts px -> metres.  Model space: muzzle = +Y, up = +Z, the visible
(emblem) side = -X.  glTF export (Y up) turns +Y into -Z, i.e. standard FPS forward.
"""
import bpy, bmesh, math, json, sys, os
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MODE = ARGS[0] if ARGS else 'draft'
RES = int(ARGS[1]) if len(ARGS) > 1 else 2048
ROOT = '/home/black/Projects/ARG Game'
OUT = ROOT + '/public/assets/weapons'
WORK = '/tmp/claude-1003/s/444627632785/scratchpad/gun/work'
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


def src_mat(name, base, rough, wear, wear_amt, kind='plain', metal=0.0):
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
    wmask = mul(wmask, wear_amt * 0.6)
    mott = mr(n1.outputs['Fac'], 0.3, 0.7, 0.95, 1.05)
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
    aom = mr(ao.outputs['Color'], 0.0, 1.0, 0.55, 1.0)
    ao3 = N_(nt, 'ShaderNodeCombineColor'); [L.new(aom, ao3.inputs[i]) for i in range(3)]
    cav.inputs['Factor'].default_value = 1.0
    L.new(mg.outputs[2], cav.inputs[6]); L.new(ao3.outputs[0], cav.inputs[7])
    L.new(cav.outputs[2], bs.inputs['Base Color'])
    # roughness variation + rougher at wear
    rn = mr(n2.outputs['Fac'], 0.3, 0.7, -0.07, 0.07)
    radd = N_(nt, 'ShaderNodeMath', operation='ADD'); radd.inputs[0].default_value = rough; L.new(rn, radd.inputs[1])
    rw = mul(wmask, 0.25)
    radd2 = N_(nt, 'ShaderNodeMath', operation='ADD'); L.new(radd.outputs[0], radd2.inputs[0]); L.new(rw, radd2.inputs[1])
    L.new(radd2.outputs[0], bs.inputs['Roughness'])
    # micro normal
    bump = N_(nt, 'ShaderNodeBump'); bump.inputs['Distance'].default_value = 0.0006
    if kind == 'knurl':
        sep = N_(nt, 'ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sep.inputs[0])
        f = 2 * math.pi / 0.0030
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
        L.new(hh.outputs[0], bump.inputs['Height']); bump.inputs['Strength'].default_value = 0.9
    else:
        L.new(n2.outputs['Fac'], bump.inputs['Height']); bump.inputs['Strength'].default_value = 0.12 if kind == 'plain' else 0.3
    L.new(bump.outputs['Normal'], bs.inputs['Normal'])
    MATS[name] = m
    return m


def make_materials():
    # name, base, rough, wear colour, wear amount
    src_mat('polymer', '#BEB5B4', 0.56, '#6E666B', 0.8)
    src_mat('polymer_lt', '#ADA5A6', 0.5, '#6E666B', 0.6)
    src_mat('charcoal', '#37303A', 0.5, '#6C6470', 0.6)
    src_mat('rubber', '#29232A', 0.86, '#4A424C', 0.5, kind='rough')
    src_mat('knurl', '#2B252C', 0.88, '#4A424C', 0.4, kind='knurl')
    src_mat('pink', '#EC5C8A', 0.34, '#F6B7CB', 0.6)
    src_mat('steel', '#B9B3BB', 0.35, '#E8E4EA', 0.4, metal=0.0)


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
emit_mat('glow_strip', '#FF4F95', 2.4)
emit_mat('glow_core', '#FF5CA0', 5.0)
emit_mat('glow_core_hot', '#FFC4DC', 7.0, base='#ffffff')
emit_mat('glow_emblem', '#FF5A9C', 3.2)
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


def cut(ob, tools, bev1, seg1=3, bev2=0.9):
    """boolean-cut tools out of ob (ob built with weights=True), then bevel only the original edges."""
    t = join(tools, 'cuttool') if len(tools) > 1 else tools[0]
    m = ob.modifiers.new('bool', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = t; m.solver = 'EXACT'
    apply_mod(ob, m)
    bpy.data.objects.remove(t, do_unlink=True)
    b = ob.modifiers.new('b1', 'BEVEL'); b.limit_method = 'WEIGHT'; b.width = bev1 * S; b.segments = seg1
    apply_mod(ob, b)
    b2 = ob.modifiers.new('b2', 'BEVEL'); b2.limit_method = 'ANGLE'; b2.angle_limit = math.radians(62); b2.width = bev2 * S; b2.segments = 2
    apply_mod(ob, b2)
    ob['bev'] = 0


def finish(ob):
    """bevel (angle limited), smooth shading + weighted normals."""
    if ob.get('bev', 0) > 0:
        b = ob.modifiers.new('bev', 'BEVEL'); b.limit_method = 'ANGLE'; b.angle_limit = math.radians(ob['ang'])
        b.width = ob['bev'] * 1.3 * S; b.segments = ob['seg'] + 1; pass
        apply_mod(ob, b)
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    wn = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); wn.mode = 'FACE_AREA'; wn.weight = 60; wn.keep_sharp = True; wn.thresh = 0.01
    apply_mod(ob, wn)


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


def build():
    # ------------------------------------------------ dark frame core
    part('core_up', CORE_UP, (-84, 84), 'charcoal', 7)
    part('core_grip', CORE_GRIP, (-66, 66), 'rubber', 5)

    # ------------------------------------------------ slide (real cuts: slashes, window, top groove)
    sl = prism('slide', SLIDE, (-112, 112), 'polymer', bev=0, weights=True)
    tools = []
    for i, x in enumerate((352, 389, 426)):
        tools.append(prism('t_sl%d' % i, [(x, 177), (x + 15, 177), (x + 35, 138), (x + 20, 138)], (107, 140), None, sym=True))
    tools.append(prism('t_win', [(168, 120), (212, 120), (222, 146), (178, 146)], (104, 140), None, sym=True))
    tools.append(prism('t_seam1', [(306, 189), (476, 189), (476, 192.5), (306, 192.5)], (108.5, 140), None, sym=True))
    tools.append(prism('t_seam4', [(488, 189), (562, 189), (562, 192.5), (488, 192.5)], (108.5, 140), None, sym=True))
    tools.append(prism('t_seam2', [(298, 98), (301.5, 98), (301.5, 160), (298, 160)], (108.5, 140), None, sym=True))
    tools.append(prism('t_seam3', [(480, 96), (483.5, 96), (483.5, 186), (480, 186)], (108.5, 140), None, sym=True))
    tools.append(prism('t_groove', [(258, 80), (612, 80), (612, 105), (258, 105)], (-20, 20), None))
    cut(sl, tools, 16, 5, 1.0); BODY.append(sl)
    for i, x in enumerate((352, 389, 426)):
        part('slash%d' % i, scale_poly([(x, 177), (x + 15, 177), (x + 35, 138), (x + 20, 138)], 0.93), (103, 110.6), 'pink', 0.8, sym=True, seg=1)
    part('win_floor', scale_poly([(168, 120), (212, 120), (222, 146), (178, 146)], 0.95), (100, 106.5), 'charcoal', 0.6, sym=True, seg=1)
    part('groove_floor', [(262, 100), (610, 100), (610, 110), (262, 110)], (-17, 17), 'charcoal', 1.2, seg=1)
    # slide top accent: thin pink inlay lines in the groove shoulders
    part('rear_cover', TOPCOVER, (-100, 100), 'polymer', 8, seg=3)
    part('rear_cover_dk', [(622, 150), (840, 156), (850, 160), (622, 160)], (-96, 96), 'charcoal', 1.5, seg=1)

    # ------------------------------------------------ hex side plates + inner panel
    part('hex', HEX, (-97, 97), 'charcoal', 8, seg=3)
    part('hex_inner', scale_poly(HEX, 0.9), (95, 100.2), 'charcoal', 3, sym=True, seg=2)

    # ------------------------------------------------ lower shell, stripes, guard
    part('lower', LOWER, (-90, 90), 'polymer', 9, seg=3)
    part('stripe', STRIPE, (80, 87.4), 'pink', 2.6, sym=True, seg=2)
    part('slash_s', SLASH_S, (80, 87.4), 'pink', 1.6, sym=True, seg=1)
    gd = prism('guard', GUARD_O, (-16, 16), 'polymer', bev=0, weights=True)
    gh = prism('t_gh', GUARD_I, (-40, 40), None)
    cut(gd, [gh], 6, 4, 3.5); BODY.append(gd)

    # ------------------------------------------------ rear
    part('wing', WING, (86, 112), 'polymer', 6, sym=True, seg=2)
    part('rsight', RSIGHT, (-44, 44), 'pink', 6, seg=2)
    part('fblade', FBLADE, (-42, 42), 'polymer', 5.5, seg=2)
    part('fneck', [(128, 84), (232, 84), (232, 102), (128, 102)], (-28, 28), 'charcoal', 2.5, seg=1)
    part('fnub', FNUB, (-40, 40), 'pink', 6, seg=2)

    # ------------------------------------------------ grip
    part('strap', STRAP, (-77, 77), 'polymer', 9, seg=3)
    part('panel_top', clip(PANEL, -0.36, -1, 501 + 0.36 * 664), (-70, 70), 'knurl', 4.2, seg=2)
    # ribs (real grooves)
    for k in range(7):
        y0 = 505 + k * 25 + 2
        poly = clip(PANEL, 0.36, 1, -(y0 + 0.36 * 664))          # below line y = y0 - .36(x-664)
        poly = clip(poly, -0.36, -1, (y0 + 20) + 0.36 * 664) if poly else []
        if len(poly) >= 3:
            part('rib%d' % k, poly, (-70, 70), 'knurl', 2.2, seg=1)
    # triangle mark
    c = (735, 462); r = 24
    tri = [(c[0], c[1] - r), (c[0] + r * 0.95, c[1] + r * 0.62), (c[0] - r * 0.95, c[1] + r * 0.62)]
    for i in range(3):
        part('tri%d' % i, seg_poly(tri[i], tri[(i + 1) % 3], 4.6), (70, 72.6), 'steel', 0.8, sym=True, seg=1)

    # ------------------------------------------------ muzzle
    HOUSE = octagon(0, 232, 80, 100, 38)
    hs = prism('housing', HOUSE, (86, 126), 'charcoal', plane='XZ', bev=0, weights=True)
    hole = prism('t_hhole', octagon(0, 232, 36, 46, 13), (60, 119), None, plane='XZ')
    cut(hs, [hole], 13, 4, 1.2); BODY.append(hs)
    rg = prism('ring', octagon(0, 230, 66, 74, 27), (62, 94), 'pink', plane='XZ', bev=0, weights=True)
    rh = prism('t_rhole', octagon(0, 230, 46, 53, 16), (40, 130), None, plane='XZ')
    cut(rg, [rh], 9, 4, 3.0); BODY.append(rg)

    # ------------------------------------------------ bezels (dark) around glow strips
    part('bezel_f', [(100, 220), (176, 220), (176, 268), (100, 268)], (80, 88.4), 'charcoal', 3, sym=True, seg=2)
    part('bezel_r', [(-38, 178), (38, 178), (38, 266), (-38, 266)], (892, 896.5), 'charcoal', 2.5, plane='XZ', seg=2)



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
    """glowing cat-face outline (tube along a polyline) on both hex side plates."""
    head = []
    # head contour with ears, units: px, y up
    pts = [(-50, 12), (-52, 30), (-47, 50), (-20, 36), (0, 38), (20, 36), (47, 50), (52, 30), (50, 12)]
    cheek = [(50, 12)]
    for t in range(1, 12):
        a = math.pi * t / 12
        cheek.append((50 * math.cos(a), 12 - 46 * math.sin(a)))
    pts += cheek[1:]
    pts = [(x * 1.0, y * 0.98) for x, y in pts]
    cxp, cyp = 738, 218
    objs = []
    for sgn in (-1, 1):
        def tube(name, pl, r, closed):
            cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r * S; cu.bevel_resolution = 3
            sp = cu.splines.new('POLY'); sp.points.add(len(pl) - 1)
            for i, (px_, py_) in enumerate(pl):
                v = W(px_, py_, sgn * 100.6); sp.points[i].co = (v.x, v.y, v.z, 1)
            sp.use_cyclic_u = closed
            ob = bpy.data.objects.new(name, cu); scene.collection.objects.link(ob)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            bpy.data.objects.remove(ob)
            mo = bpy.data.objects.new(name, me); scene.collection.objects.link(mo)
            return mo
        outline = chaikin([(cxp + x, cyp - y) for x, y in pts], 1)
        objs.append(tube('em_out', outline, 4.2, True))
        nose = [(cxp - 5, cyp + 2), (cxp + 5, cyp + 2), (cxp, cyp + 8)]
        objs.append(tube('em_nose', nose, 2.4, True))
        mouth = [(cxp - 12, cyp + 12), (cxp - 6, cyp + 18), (cxp, cyp + 12), (cxp + 6, cyp + 18), (cxp + 12, cyp + 12)]
        objs.append(tube('em_mouth', mouth, 2.0, False))
        for ex in (-22, 22):
            eye = [(cxp + ex + 5.5 * math.cos(t * math.pi / 6), cyp - 8 + 8 * math.sin(t * math.pi / 6)) for t in range(12)]
            objs.append(tube('em_eye', eye, 2.3, True))
        # small triangle mark on the grip panel handled in body
    return objs



def build_special():
    trig = prism('trigger', TRIGGER, (-11, 11), 'pink', bev=4.2, seg=2)
    a = Vector((0.35, 0.94)).normalized(); p = Vector((0.94, -0.35))
    c0 = Vector((790, 580)); stub = []
    for s_, l in ((-1, 0), (1, 0), (1, -105), (-1, -105)):
        q = c0 + p * 44 * s_ + a * l; stub.append((q.x, q.y))
    cell = [prism('cell_stub', stub, (-46, 46), 'charcoal', bev=2.5, seg=1),
            prism('cell_cap', BASE, (-79, 79), 'pink', bev=9, seg=3)]
    # glow strips (emissive_strips node)
    st = []
    st.append(prism('glow_f', [(110, 232), (164, 232), (164, 256), (110, 256)], (80, 89.8), 'glow_strip', bev=2.4, sym=True, seg=2))
    st.append(prism('glow_r', [(-30, 186), (30, 186), (30, 258), (-30, 258)], (890, 898.2), 'glow_strip', plane='XZ', bev=2.6, seg=2))
    core = [prism('core_disc', regular(0, 230, 33), (79.5, 85), 'glow_core', plane='XZ', bev=2, seg=1),
            prism('core_hot', regular(0, 230, 16), (76.5, 80), 'glow_core_hot', plane='XZ', bev=1.5, seg=1)]
    return trig, cell, st, core


build()
trig, cell, strips, core = build_special()
br, charm = charm_parts(None)
BODY_FIN = BODY + [trig] + cell + strips + core + charm
for o in BODY_FIN:
    finish(o)
emb = cat_emblem()
for o in emb:
    o.data.materials.append(MATS['glow_emblem'])
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))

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


def unwrap():
    select(TEXOBJS)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=0.6, correct_aspect=True)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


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


def all_src():
    return [MATS[k] for k in ('polymer', 'polymer_lt', 'charcoal', 'rubber', 'knurl', 'pink', 'steel')]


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
    for o in TEXOBJS: cull_hidden(o); tag_edges(o)
    unwrap()
    # --- AO
    scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = 0.03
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
    scene.cycles.samples = 8
    alb = newimg('albedo', 'sRGB'); rgh = newimg('rough', 'Non-Color'); nrm = newimg('normal', 'Non-Color')
    bake_pass(alb, 'DIFFUSE', pass_filter={'COLOR'}); save(alb, 'albedo')
    bake_pass(rgh, 'ROUGHNESS'); save(rgh, 'rough')
    bake_pass(nrm, 'NORMAL', normal_space='TANGENT'); save(nrm, 'normal')
    # --- ORM pack
    import numpy as np
    def px(im):
        a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); return a.reshape(-1, 4)
    aoa, rga = px(IMG['ao']), px(rgh)
    orm = np.ones_like(aoa); orm[:, 0] = aoa[:, 0]; orm[:, 1] = rga[:, 0]; orm[:, 2] = 0.0
    oi = newimg('orm', 'Non-Color'); oi.pixels.foreach_set(orm.ravel()); save(oi, 'orm')
    return alb, nrm, oi


def final_body_material(alb, nrm, orm):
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
    n = tex(nrm); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = uv.uv_map
    L.new(n.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs[0], bs.inputs['Normal'])
    return m


if PROC:
    alb, nrm, orm = run_bake()
    fm = final_body_material(alb, nrm, orm)
    for o in TEXOBJS:
        o.data.materials.clear(); o.data.materials.append(fm)
    for im in (alb, nrm, orm): im.pack()
else:
    # draft: collapse slot duplicates only, keep flat colours
    pass

# ================================================================ EXPORT
for o in list(bpy.data.objects):
    if o.type in ('CAMERA', 'LIGHT'): bpy.data.objects.remove(o)
tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
bm_t = 0
for o in bpy.data.objects:
    if o.type == 'MESH':
        bm_ = bmesh.new(); bm_.from_mesh(o.data); bm_t += len(bmesh.ops.triangulate(bm_, faces=bm_.faces[:])['faces']); bm_.free()
print('TRIS', bm_t)
glb = OUT + '/arcflare_fp.glb' if MODE == 'full' else WORK + '/arcflare_draft.glb'
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=False, export_yup=True, export_apply=False,
                          export_cameras=False, export_lights=False, export_animations=False, export_extras=False,
                          export_image_format='AUTO', export_materials='EXPORT')


def gl(v):  # blender -> gltf
    return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]


if MODE == 'full':
    a = Vector((0.35, 0.94)).normalized()
    info = {
        'file': 'arcflare_fp.glb', 'units': 'metres', 'forward': '-Z', 'up': '+Y',
        'origin': 'grip, roughly where the palm sits; gun length ~0.27 m, muzzle at about z=-0.19, rear at z=+0.08',
        'tris': bm_t,
        'nodes': {
            'arcflare': {'role': 'root'},
            'body': {'role': 'static body mesh (single material, 2048 atlas)'},
            'trigger': {'pivot': gl(W(570, 340)), 'axis': 'X', 'note': 'rotate about +X; pulling back = positive rotation about X (about 18 deg max)'},
            'muzzle_core': {'pivot': gl(W(82, 230)), 'spin_axis': 'Z', 'note': 'emissive core; spin about local Z or pulse emissiveIntensity'},
            'emissive_strips': {'pivot': [0, 0, 0], 'note': 'side strips, rear strip, cat emblems (pulse emissiveIntensity)'},
            'cell': {'pivot': gl(W(790, 590)), 'eject_dir': [round(-0.35 * 0, 4), round(-0.94, 4), round(0.35, 4)],
                     'eject_dir_note': 'slide this node along eject_dir (down and slightly rearward) ~0.09 m to eject; reverse to insert',
                     'travel_m': 0.09},
            'charm': {'pivot': gl(PIV), 'note': 'empty at the ring; swing as pendulum about X (fore/aft) and Z (sway); children: charm_* meshes'},
        },
        'muzzle_point': gl(W(55, 230)),
        'materials': {'arcflare_body': 'baked albedo/ORM/normal atlas', 'glow_strip': 'emissive 2.4', 'glow_core': 'emissive 5.0',
                      'glow_core_hot': 'emissive 7.0', 'glow_emblem': 'emissive 3.2', 'charm_*': 'flat colours'},
    }
    json.dump(info, open(OUT + '/arcflare_fp.json', 'w'), indent=2)
bpy.ops.wm.save_as_mainfile(filepath=WORK + '/arcflare_%s.blend' % MODE)
print('DONE')
