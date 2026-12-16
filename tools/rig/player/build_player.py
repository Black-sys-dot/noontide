"""NOONTIDE player: Quaternius UBC (CC0) male base + procedural outfit fitted to it, UAL clips retargeted onto it.
blender -b -P build_player.py -- <ual.glb> <out.glb> [stage_dir]
Outfit pieces are duplicated from the base mesh (same skin weights), offset/smoothed/solidified, skirt lofted from the waist loop and weighted pelvis->thighs."""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.kdtree import KDTree
sys.path.insert(0, os.path.dirname(__file__))
from lib import *

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
UBC = ROOT + '/tools/rig/ubc'; TEX = ROOT + '/tools/rig/player/tex'
argv = sys.argv[sys.argv.index('--') + 1:]
UAL, OUT = argv[0], argv[1]
STAGE = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UBC + '/Superhero_Male_FullBody.gltf', merge_vertices=True)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in list(bpy.data.objects):
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o, do_unlink=True)
body = bpy.data.objects['SuperHero_Male']
FINGER = ('index', 'middle', 'ring', 'pinky', 'thumb')
def is_hand(n): return n is not None and (n.startswith('hand') or n.startswith(FINGER))
NECK = (0.0, 0.04)

# ------------------------------------------------------------------ materials
def mat(name, img=None, nrm=None, rough=0.85, color=(1, 1, 1, 1), nstr=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough; bsdf.inputs['Base Color'].default_value = color; bsdf.inputs['Metallic'].default_value = 0
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(img); t.image.colorspace_settings.name = 'sRGB'; nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    if nrm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(nrm); t.image.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs['Strength'].default_value = nstr
        nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], bsdf.inputs['Normal'])
    return m
M = dict(
    canvas=mat('jacket_canvas', TEX + '/canvas_d.jpg', TEX + '/canvas_n.jpg', 0.92),
    trouser=mat('trousers_twill', TEX + '/twill_d.jpg', TEX + '/twill_n.jpg', 0.93),
    leather=mat('leather', TEX + '/leather_d.jpg', TEX + '/leather_n.jpg', 0.62),
    boot=mat('boot_leather', TEX + '/boot_d.jpg', TEX + '/leather_n.jpg', 0.55),
    scarf=mat('scarf_cotton', TEX + '/scarf_d.jpg', TEX + '/scarf_n.jpg', 0.95),
    brass=mat('brass', None, None, 0.35, (0.55, 0.40, 0.14, 1)),
)
M['brass'].node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.8
SWAP = {'T_Superhero_Male_Ligh.png': 'skin_d.jpg', 'T_Superhero_Male_Dark.png': 'skin_d.jpg', 'T_Superhero_Male_Normal.png': 'skin_n.jpg',
        'T_Superhero_Male_Roughness.png': 'skin_r.jpg', 'T_Hair_1_Normal.png': 'hair_n.jpg', 'T_Hair_1_Normal_png.png': 'hair_n.jpg', 'T_Hair_1_BaseColor.png': 'hair_d.jpg'}
def relink():
    import glob
    for im in bpy.data.images:
        b0 = os.path.basename(im.filepath or '')
        if b0 in SWAP: im.filepath = TEX + '/' + SWAP[b0]; im.reload(); continue
        if im.filepath and not os.path.exists(bpy.path.abspath(im.filepath)):
            b = os.path.basename(im.filepath).replace('_png.png', '.png'); hits = glob.glob(UBC + '/tex/' + b) + glob.glob(TEX + '/' + b)
            if hits: im.filepath = hits[0]; im.reload()
relink()
# body: skin atlas (light variant) + UBC normal/roughness
skin = body.data.materials[0]
for n in skin.node_tree.nodes:
    if n.type == 'TEX_IMAGE' and n.image and 'Superhero_Male_Dark' in (n.image.filepath or n.image.name):
        n.image = bpy.data.images.load(TEX + '/skin_d.jpg')
relink()

pieces = {}
def finish(g, name, mkey, thick, uvsize, shade_smooth=True, sol_off=-1.0):
    ob = g.to_object(name)
    # copy the weights (bmesh deform layer -> vertex groups)
    bm = g.bm; dl = g.dl
    for v in bm.verts:
        for gi, w in v[dl].items(): ob.vertex_groups[gi].add([v.index], w, 'REPLACE')
    ob.parent = None
    solidify_apply(ob, thick, sol_off)
    cube_uv(ob, uvsize)
    ob.data.materials.append(M[mkey])
    for p in ob.data.polygons: p.use_smooth = shade_smooth
    pieces[name] = ob; return ob

# ------------------------------------------------------------------ JACKET
g = Garment(body, 'jacket')
def jpred(c, f):
    if c.z < 0.88 or abs(c.x) > 0.7: return False
    if math.hypot(c.x - NECK[0], c.y - NECK[1]) < 0.078 and c.z > 1.46: return False
    if c.z > 1.56 and abs(c.x) < 0.1: return False
    return True
g.keep_faces(jpred)
g.bisect(Vector((0.655, 0, 0)), Vector((1, 0, 0)), clear_outer=True)
g.bisect(Vector((-0.655, 0, 0)), Vector((-1, 0, 0)), clear_outer=True)
g.bisect(Vector((0, 0, 0.90)), Vector((0, 0, 1)), clear_inner=True)
# neck loop onto a circle
for v in g.bm.verts:
    if any(e.is_boundary for e in v.link_edges) and v.co.z > 1.45 and abs(v.co.x) < 0.14:
        d = Vector((v.co.x - NECK[0], v.co.y - NECK[1], 0)); r = d.length or 1
        v.co.x = NECK[0] + d.x / r * 0.085; v.co.y = NECK[1] + d.y / r * 0.085
def jacket_off(v):
    z = v.co.z; ax = abs(v.co.x)
    if ax > 0.25 and z > 1.3: return 0.026 if ax < 0.45 else 0.020      # sleeves, a touch looser at the elbow
    return 0.024 + 0.010 * smoothstep(1.2, 0.95, z)                      # torso fuller at the waist
g.offset(jacket_off); g.smooth(8, 0.5)
# --- skirt: loft the waist loop down to a flared mid-thigh hem
bm = g.bm
loop = [v for v in g.boundary() if v.co.z < 0.95]
cx = sum(v.co.x for v in loop) / len(loop); cy = sum(v.co.y for v in loop) / len(loop)
def walk(vs):
    vs = set(vs); start = min(vs, key=lambda v: v.co.x); out = [start]; seen = {start}
    while True:
        nxt = [e.other_vert(out[-1]) for e in out[-1].link_edges if e.is_boundary and e.other_vert(out[-1]) in vs and e.other_vert(out[-1]) not in seen]
        if not nxt: break
        out.append(nxt[0]); seen.add(nxt[0])
    return out
L0 = len(loop); loop = walk(loop); print('skirt loop', L0, len(loop), sorted(round(v.co.x,3) for v in loop)[:60])
RINGS = [(0.0, 1.0, 1.0), (0.30, 0.82, 1.18), (0.55, 0.72, 1.32), (0.8, 0.66, 1.42), (1.0, 0.62, 1.50)]  # (t, hem z, flare)
z0 = 0.90; prev = loop
gl, gr = g.gi['thigh_l'], g.gi['thigh_r']
base_w = [g.wd(v) for v in loop]
rings = []
for t, zz, fl in RINGS[1:]:
    ring = []
    for i, v in enumerate(loop):
        d = Vector((v.co.x - cx, v.co.y - cy, 0))
        sx, sy = fl * 1.12, fl * 1.05
        p = Vector((cx + d.x * sx, cy + d.y * sy + 0.01 * t, zz + 0.015 * math.sin(v.co.x * 9) * t))
        nv = bm.verts.new(p)
        k = 0.94 * t ** 1.25; a = smoothstep(-0.07, 0.07, p.x)
        wd = {n: w * (1 - k) for n, w in base_w[i].items()}
        wd['thigh_l'] = wd.get('thigh_l', 0) + k * a; wd['thigh_r'] = wd.get('thigh_r', 0) + k * (1 - a)
        g.set_w(nv, wd); ring.append(nv)
    rings.append(ring)
chain = [loop] + rings
for a_, b_ in zip(chain[:-1], chain[1:]):
    n = len(a_)
    for i in range(n):
        j = (i + 1) % n
        try: bm.faces.new((a_[i], a_[j], b_[j], b_[i]))
        except ValueError: pass
bm.verts.ensure_lookup_table(); bm.normal_update()
fix_winding(bm, 'y', -1)
# front opening look: pull the hem slightly open (nothing to model: a seam line is in the texture normal + buttons)
g.smooth(3, 0.35, lock_boundary=True)
# --- collar: extrude the neck loop up + out
nloop = [v for v in g.boundary() if v.co.z > 1.4 and abs(v.co.x) < 0.14]
nedges = [e for e in bm.edges if e.is_boundary and all(v in nloop for v in e.verts)]
res = bmesh.ops.extrude_edge_only(bm, edges=nedges)
newv = [x for x in res['geom'] if isinstance(x, bmesh.types.BMVert)]
for v in newv:
    d = Vector((v.co.x - NECK[0], v.co.y - NECK[1], 0)); r = d.length or 1
    front = max(0, -d.y / r)
    v.co += Vector((d.x / r * 0.035, d.y / r * 0.035, 0.055 - 0.02 * front))
bm.verts.ensure_lookup_table()
# pockets: inset + raise face groups
def pocket(xr, zr, front=True):
    bm.normal_update()
    fs = [f for f in bm.faces if xr[0] <= abs(f.calc_center_median().x) <= xr[1] and zr[0] <= f.calc_center_median().z <= zr[1] and f.normal.y < -0.6 and f.calc_center_median().y < cy]
    if not fs: return
    r = bmesh.ops.inset_region(bm, faces=fs, thickness=0.007, depth=0.0, use_even_offset=True)
    for f in fs:
        for v in f.verts: v.co += f.normal * 0.006
fix_winding(bm, 'y', -1)
pocket((0.14, 0.27), (0.95, 1.07))
bm.verts.ensure_lookup_table()
jacket = finish(g, 'jacket', 'canvas', 0.009, 0.30)

# ------------------------------------------------------------------ TROUSERS
g = Garment(body, 'trousers')
g.keep_faces(lambda c, f: c.z < 1.0 and c.z > 0.05 and not is_hand(None))
g.bisect(Vector((0, 0, 0.12)), Vector((0, 0, 1)), clear_inner=True)
g.offset(lambda v: 0.014 + 0.010 * smoothstep(0.5, 0.9, v.co.z) + 0.006 * math.exp(-((v.co.z - 0.5) / 0.08) ** 2)); g.smooth(8, 0.5)
trousers = finish(g, 'trousers', 'trouser', 0.007, 0.30)

# ------------------------------------------------------------------ BOOTS (shaft to calf, over the trouser hem)
g = Garment(body, 'boots')
g.keep_faces(lambda c, f: c.z < 0.40)
g.bisect(Vector((0, 0, 0.30)), Vector((0, 0, 1)), clear_outer=True)
def boot_off(v):
    z = v.co.z; s = 0.016 if z > 0.1 else 0.012
    return s + 0.004 * smoothstep(0.25, 0.1, z)
g.offset(boot_off)
for v in g.bm.verts:   # toe box forward + heel back, a little more ankle room; soles stay above the floor
    v.co.y -= 0.022 * smoothstep(-0.02, -0.12, v.co.y) * smoothstep(0.12, 0.02, v.co.z)
    v.co.y += 0.008 * smoothstep(0.06, 0.12, v.co.y) * smoothstep(0.1, 0.03, v.co.z)
    if v.co.z < 0.02: v.co.z = max(v.co.z, -0.004)
g.smooth(6, 0.5, lock_boundary=True)
boots = finish(g, 'boots', 'boot', 0.008, 0.25)

# ------------------------------------------------------------------ GLOVES
g = Garment(body, 'gloves')
g.keep_faces(lambda c, f: abs(c.x) > 0.60 and c.z > 1.3)
g.bisect(Vector((0.61, 0, 0)), Vector((1, 0, 0)), clear_inner=True) if False else None
g.delete_faces(lambda c, f: abs(c.x) < 0.62)
g.offset(lambda v: 0.0045); g.smooth(2, 0.3)
gloves = finish(g, 'gloves', 'leather', 0.003, 0.15)

# ------------------------------------------------------------------ SCARF / bandana over the lower face + neck wrap
g = Garment(body, 'scarf')
g.keep_faces(lambda c, f: 1.40 < c.z < 1.75 and abs(c.x) < 0.14 and c.y > -0.15 and math.hypot(c.x, c.y - 0.01) < 0.2)
nz = Vector((0, 0.655, 1)).normalized()
g.bisect(Vector((0, -0.10, 1.668)), nz, clear_outer=True)
g.bisect(Vector((0, 0, 1.49)), Vector((0, 0, 1)), clear_inner=True)
g.offset(lambda v: 0.012 + 0.020 * smoothstep(1.60, 1.52, v.co.z)); g.smooth(6, 0.5, lock_boundary=True)
scarf = finish(g, 'scarf', 'scarf', 0.006, 0.25)

# ------------------------------------------------------------------ BELT + cross-body strap (leather bands cut from the jacket's outer surface)
def band(name, cuts, pred, off, thick=0.004):
    gg = Garment(jacket, name)
    gg.keep_faces(lambda c, f: pred(c, f))
    for co, no, inner in cuts: gg.bisect(co, no, clear_inner=inner, clear_outer=not inner)
    gg.offset(lambda v: off); 
    return finish(gg, name, 'leather', thick, 0.2)
def outward(c, f): return (c.x * f.normal.x + (c.y - cy) * f.normal.y) > 0
belt = band('belt', [(Vector((0, 0, 0.985)), Vector((0, 0, 1)), True), (Vector((0, 0, 1.045)), Vector((0, 0, 1)), False)],
            lambda c, f: 0.95 < c.z < 1.08 and outward(c, f) and abs(c.x) < 0.3, 0.006)
D = Vector((0.46, 0, -0.52)).normalized(); P0 = Vector((-0.16, 0, 1.50)); NN = Vector((D.z, 0, -D.x)).normalized()
strap = band('strap', [(P0 + NN * -0.024, NN, True), (P0 + NN * 0.024, NN, False)],
             lambda c, f: ((Vector((c.x, 0, c.z)) - P0).dot(D) > -0.05) and ((Vector((c.x, 0, c.z)) - P0).dot(D) < 0.75) and abs((Vector((c.x, 0, c.z)) - P0).dot(NN)) < 0.06 and outward(c, f) and c.z > 0.93, 0.006)

# ------------------------------------------------------------------ BUTTONS (brass) on the front placket, weighted from the nearest jacket vertex
kd = KDTree(len(jacket.data.vertices)); [kd.insert(v.co, v.index) for v in jacket.data.vertices]; kd.balance()
bm = bmesh.new()
for z in (1.40, 1.31, 1.22, 1.13, 1.04):
    # front surface y at x=0: ray from the front
    best = None
    for v in jacket.data.vertices:
        if abs(v.co.x) < 0.012 and abs(v.co.z - z) < 0.02 and v.co.y < cy and (best is None or v.co.y < best.co.y): best = v
    if best is None: continue
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0115, matrix=Matrix.Translation((0.0, best.co.y - 0.002, z)))
me = bpy.data.meshes.new('buttons'); bm.to_mesh(me); buttons = bpy.data.objects.new('buttons', me); bpy.context.scene.collection.objects.link(buttons)
for gnm in [vg.name for vg in body.vertex_groups]: buttons.vertex_groups.new(name=gnm)
for v in me.vertices:
    _, idx, _ = kd.find(v.co)
    for ge in jacket.data.vertices[idx].groups: buttons.vertex_groups[ge.group].add([v.index], ge.weight, 'REPLACE')
me.materials.append(M['brass']); [setattr(p, 'use_smooth', True) for p in me.polygons]; pieces['buttons'] = buttons

# ------------------------------------------------------------------ HAIR (buzz cut, from the pack) joined to the skeleton by vertex group
hair_obj = None
try:
    bpy.ops.import_scene.gltf(filepath=UBC + '/hair/Hair_Buzzed.gltf')
    for o in list(bpy.data.objects):
        if o.type == 'ARMATURE' and o is not arm: bpy.data.objects.remove(o, do_unlink=True)
        elif o.name.startswith('Icosphere'): bpy.data.objects.remove(o, do_unlink=True)
    hair_obj = bpy.data.objects.get('Hair_Buzzed'); hair_obj.parent = None
    hm = mat('hair', TEX + '/hair_d.jpg', UBC + '/tex/T_Hair_1_Normal.png', 0.6); hair_obj.data.materials.clear(); hair_obj.data.materials.append(hm)
    for md in list(hair_obj.modifiers): hair_obj.modifiers.remove(md)
    pieces['hair'] = hair_obj
except Exception as e: print('hair failed', e)

# ------------------------------------------------------------------ BODY: keep only head + neck (everything else is clothed)
bb = bmesh.new(); bb.from_mesh(body.data)
kill = [f for f in bb.faces if f.calc_center_median().z < 1.46 or abs(f.calc_center_median().x) > 0.14]
bmesh.ops.delete(bb, geom=kill, context='FACES')
bmesh.ops.delete(bb, geom=[v for v in bb.verts if not v.link_faces], context='VERTS'); bb.to_mesh(body.data)
body.name = 'head_skin'

# ------------------------------------------------------------------ join all skinned pieces under the armature
allp = [body] + [pieces[k] for k in pieces]
for o in allp:
    o.parent = arm
    for md in [m for m in o.modifiers if m.type == 'ARMATURE']: o.modifiers.remove(md)
    m = o.modifiers.new('Armature', 'ARMATURE'); m.object = arm
eyes = [o for o in bpy.data.objects if o.name in ('Eyes', 'Eyebrows', 'Face')]
if STAGE:
    bpy.ops.wm.save_as_mainfile(filepath=STAGE + '/stage.blend')

# ================================================================== rename the skeleton to the names the runtime / UAL use
RN = {'pelvis': 'hips', 'spine_01': 'spine_001', 'spine_02': 'spine_002', 'spine_03': 'spine_003', 'neck_01': 'neck', 'Head': 'head'}
def rname(n):
    if n in RN: return RN[n]
    side = None
    if n.endswith('_l'): side, base = 'L', n[:-2]
    elif n.endswith('_r'): side, base = 'R', n[:-2]
    else: return n
    base = {'clavicle': 'shoulder', 'upperarm': 'upper_arm', 'lowerarm': 'forearm', 'calf': 'shin', 'ball': 'toe', 'ball_leaf': 'toe_leaf'}.get(base, base)
    return base + '_' + side
bpy.context.view_layer.objects.active = arm
old_names = [b.name for b in arm.data.bones]
vgmap = {n: rname(n) for n in old_names}
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        for vg in o.vertex_groups:
            if vg.name in vgmap: vg.name = vgmap[vg.name]
for b in arm.data.bones:
    if b.name in vgmap and b.name != vgmap[b.name]: b.name = vgmap[b.name]
# the pack's Eyes/Eyebrows are separate objects: keep them (parent to the armature already)

# ================================================================== retarget the UAL clips (global-rotation-delta retarget; both rigs are T-pose)
KEEP = ['Idle_Loop', 'Idle_Torch_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop',
        'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Pistol_Idle_Loop', 'Pistol_Aim_Down', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Shoot',
        'Pistol_Reload', 'Hit_Chest', 'Hit_Head', 'Death01', 'Roll', 'Interact', 'PickUp_Table', 'A_TPose']
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=UAL)
src = [o for o in bpy.data.objects if o.type == 'ARMATURE' and o not in before][0]
srcmesh = [o for o in bpy.data.objects if o not in before and o is not src]
def sname(t):
    if t == 'root': return 'root'
    q = t.replace('_', '.', 0)
    import re
    q = re.sub(r'_(\d\d\d)$', r'.\1', t)           # spine_001 -> spine.001
    q = re.sub(r'_([LR])$', r'.\1', q)               # upper_arm_L -> upper_arm.L
    return 'DEF-' + q
MAPPED = ['root', 'hips', 'spine_001', 'spine_002', 'spine_003', 'neck', 'head', 'shoulder_L', 'upper_arm_L', 'forearm_L', 'hand_L', 'shoulder_R', 'upper_arm_R', 'forearm_R', 'hand_R',
          'thigh_L', 'shin_L', 'foot_L', 'toe_L', 'thigh_R', 'shin_R', 'foot_R', 'toe_R']
PAR = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
Rt = {n: arm.data.bones[n].matrix_local.to_3x3().to_quaternion() for n in MAPPED if n in arm.data.bones}
Rs = {n: src.data.bones[sname(n)].matrix_local.to_3x3().to_quaternion() for n in MAPPED if sname(n) in src.data.bones}
MAPPED = [n for n in MAPPED if n in Rt and n in Rs]
print('mapped', len(MAPPED))
HIPS_SCALE = arm.data.bones['hips'].head_local.z / src.data.bones[sname('hips')].head_local.z
# finger curl (relaxed grip): angle about the bone's local X, signed so the tip moves toward -Z (palm down)
CURL = {'01': math.radians(28), '02': math.radians(45), '03': math.radians(35)}
fing = {}
for b in arm.data.bones:
    if b.name.startswith(FINGER) and not b.name.startswith(tuple(x + '_04' for x in FINGER)) and '_leaf' not in b.name:
        k = b.name.split('_')[1]; ang = CURL.get(k, 0) * (0.5 if b.name.startswith('thumb') else 1.0)
        R3 = b.matrix_local.to_3x3(); sgn = -1 if R3[2][2] > 0 else 1
        # rotation about local X by sgn*ang takes the local Y (bone dir) toward sgn*local Z -> world z change = sgn*R3[2][2]; we need it negative
        sgn = -1 if R3[2][2] > 0 else 1
        fing[b.name] = Quaternion((1, 0, 0), sgn * ang)
arm.animation_data_create(); src.animation_data_create()
scn = bpy.context.scene
newacts = []
for aname in KEEP:
    act = bpy.data.actions.get(aname)
    if not act: print('missing clip', aname); continue
    src.animation_data.action = act
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    out = bpy.data.actions.new(aname); out.use_fake_user = True; arm.animation_data.action = out
    for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'
    for f in range(f0, f1 + 1):
        scn.frame_set(f); bpy.context.view_layer.update()
        D = {}
        for n in MAPPED:
            G = src.pose.bones[sname(n)].matrix.to_3x3().to_quaternion()
            D[n] = G @ Rs[n].inverted()
        for n in MAPPED:
            par = PAR.get(n); Dp = D[par] if par in D else Quaternion()
            q = Rt[n].inverted() @ Dp.inverted() @ D[n] @ Rt[n]
            pb = arm.pose.bones[n]; pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f - f0 + 1)
            if n in ('hips', 'root'):
                sp = src.pose.bones[sname(n)]
                disp = Rs[n] @ sp.location
                pb.location = (Rt[n].inverted() @ disp) * (HIPS_SCALE if n == 'hips' else 1.0); pb.keyframe_insert('location', frame=f - f0 + 1)
        for fn, fq in fing.items():
            pb = arm.pose.bones[fn]; pb.rotation_quaternion = fq; pb.keyframe_insert('rotation_quaternion', frame=f - f0 + 1)
    newacts.append(out)
    print('clip', aname, f1 - f0 + 1)
for o in [src] + srcmesh: bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a not in newacts: bpy.data.actions.remove(a)
for a_ in newacts: a_.name = a_.name.split('.0')[0] if '.0' in a_.name else a_.name
arm.animation_data.action = None
for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
scn.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=(STAGE or '/tmp') + '/final.blend')

# ================================================================== export
relink()
for m_ in bpy.data.materials:
    if m_.use_nodes:
        for l_ in list(m_.node_tree.links):
            if l_.to_socket.name == 'Roughness' and l_.from_node.type == 'TEX_IMAGE': m_.node_tree.links.remove(l_); l_.to_node.inputs['Roughness'].default_value = 0.55
for o in bpy.data.objects: o.select_set(False)
for o in bpy.data.objects:
    if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
                          export_image_format='AUTO', export_yup=True, export_apply=False, export_optimize_animation_size=True, export_def_bones=False)
print('exported', OUT)
