"""Rig the modular Surveyor body (T-pose, coat, no hat/bags) onto the Quaternius UAL skeleton with BLENDER AUTOMATIC WEIGHTS, then post-process.

blender -b -P rig_body.py -- <ual.glb> <body_geo.glb> <out.glb> [debug_dir]
  body_geo.glb: tools/rig/prep_geo.mjs output (plain float geometry, no textures)

1. Fit the UAL arm/leg/head bones to the mesh (translation/yaw only, so the library clips stay valid).
2. ARMATURE_AUTO (bone heat) on the deform bones (no fingers / root).
3. Post-process (numpy): arm weights only within a geometric radius of the arm segments (bind pose), coat below the hips never has arm/hand/shoulder weights,
   add 6 coat chains (FL FR SL SR BL BR) x 3 bones hanging from the hips, blend the skirt to the chains with a smooth falloff, limit to 4 influences, normalise.
4. Export GLB (textures re-attached by assemble.mjs).
"""
import bpy, sys, os, json
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
UAL, GEO, OUT = argv[:3]
DBG = argv[3] if len(argv) > 3 else None
KEEP = ['Idle_Loop', 'Idle_Torch_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop',
        'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Pistol_Idle_Loop', 'Pistol_Aim_Down', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Shoot',
        'Pistol_Reload', 'Hit_Chest', 'Hit_Head', 'Death01', 'Roll', 'Interact', 'PickUp_Table', 'A_TPose']
HEM = float(os.environ.get('HEM', 0.31))      # coat hem height (m)
HIP_Z = 0.92                                   # hips joint height
ZJ = [0.92, 0.71, 0.50, HEM]                   # coat chain joint heights

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UAL)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in list(bpy.data.objects):
    if o.type == 'MESH': bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a.name not in KEEP: bpy.data.actions.remove(a)
for a in bpy.data.actions: a.use_fake_user = True
for b in arm.data.bones: b.name = (b.name[4:] if b.name.startswith('DEF-') else b.name).replace('.', '_')

# ---------------------------------------------------------------- 1. fit bones to the mesh
J = dict(S=(0.19, 0.07, 1.38), E=(0.47, 0.045, 1.35), W=(0.745, -0.045, 1.31), H=(0.84, -0.07, 1.30))
LEG = dict(hip=(0.10, 0.0, 0.93), knee=(0.14, 0.0, 0.53), ankle=(0.165, 0.036, 0.104), ball=(0.17, -0.06, 0.025), toe=(0.17, -0.13, 0.025))
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
for sd, s in (('L', 1), ('R', -1)):
    P = lambda t: Vector((t[0] * s, t[1], t[2]))
    oldW = eb['hand_' + sd].head.copy()
    d = P(J['W']) - oldW
    for b in eb:
        if b.name.endswith('_' + sd) and (b.name.startswith('f_') or b.name.startswith('thumb')): b.head += d; b.tail += d
    eb['shoulder_' + sd].tail = P(J['S'])
    eb['upper_arm_' + sd].head = P(J['S']); eb['upper_arm_' + sd].tail = P(J['E'])
    eb['forearm_' + sd].head = P(J['E']); eb['forearm_' + sd].tail = P(J['W'])
    eb['hand_' + sd].head = P(J['W']); eb['hand_' + sd].tail = P(J['H'])
    for nm, h, t in (('thigh', 'hip', 'knee'), ('shin', 'knee', 'ankle'), ('foot', 'ankle', 'ball'), ('toe', 'ball', 'toe')):
        eb[nm + '_' + sd].head = P(LEG[h]); eb[nm + '_' + sd].tail = P(LEG[t])
eb['head'].tail = Vector((0, -0.01, 1.70))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- 2. mesh + automatic weights
bpy.ops.import_scene.gltf(filepath=GEO)
mo = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = mo.data
V = np.array([(mo.matrix_world @ v.co)[:] for v in me.vertices], dtype=np.float64)
V[:, 0] *= -1; V[:, 1] *= -1; V[:, 2] -= V[:, 2].min()
n = len(V)
mo.parent = None; mo.matrix_world.identity()
me.vertices.foreach_set('co', V.astype(np.float32).ravel()); me.update()
mo.name = 'surveyor'; me.name = 'surveyor'
for o in list(bpy.data.objects):
    if o not in (arm, mo): bpy.data.objects.remove(o, do_unlink=True)
arm.name = 'Armature'
print('mesh verts', n, 'height', V[:, 2].max())

NODEF = [b.name for b in arm.data.bones if b.name == 'root' or b.name.startswith('f_') or b.name.startswith('thumb')]
for nm in NODEF: arm.data.bones[nm].use_deform = False
# bone heat needs a watertight manifold: the generated body is ~400 loose shells, so weight a voxel-remeshed proxy and transfer to the real mesh
proxy = mo.copy(); proxy.data = mo.data.copy(); proxy.name = 'proxy'; bpy.context.collection.objects.link(proxy)
bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = proxy; proxy.select_set(True)
proxy.data.remesh_voxel_size = float(os.environ.get('VOXEL', 0.014)); proxy.data.remesh_voxel_adaptivity = 0.0
bpy.ops.object.voxel_remesh()
print('proxy verts', len(proxy.data.vertices))
bpy.ops.object.select_all(action='DESELECT'); proxy.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
with bpy.context.temp_override(active_object=arm, selected_objects=[proxy, arm], selected_editable_objects=[proxy, arm]):
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for nm in NODEF: arm.data.bones[nm].use_deform = True
DEF = [b.name for b in arm.data.bones if b.name not in NODEF]
gname = {vg.index: vg.name for vg in proxy.vertex_groups}
col = {k: i for i, k in enumerate(DEF)}
pn = len(proxy.data.vertices); PW = np.zeros((pn, len(DEF)))
for v in proxy.data.vertices:
    for g in v.groups:
        nm = gname[g.group]
        if nm in col: PW[v.index, col[nm]] = g.weight
PV = np.array([v.co[:] for v in proxy.data.vertices])
print('proxy unweighted', int((PW.sum(1) < 1e-6).sum()))
from mathutils.kdtree import KDTree
kd = KDTree(pn)
for i in range(pn): kd.insert(PV[i], i)
kd.balance()
W0 = np.zeros((n, len(DEF)))
for i in range(n):
    hits = kd.find_n(V[i], 6); ws = np.array([1.0 / (d + 0.004) for (_, _, d) in hits]); ws[np.array([PW[j].sum() < 1e-6 for (_, j, _) in hits])] = 0
    if ws.sum() == 0: continue
    W0[i] = sum(w * PW[j] for w, (_, j, _) in zip(ws, hits)) / ws.sum()
bpy.data.objects.remove(proxy, do_unlink=True)
unw = (W0.sum(1) < 1e-6).sum(); print('auto-weight: unweighted verts', unw)
# fallback for unweighted verts: nearest weighted vertex
if unw:
    ok = np.where(W0.sum(1) > 1e-6)[0]
    for i in np.where(W0.sum(1) < 1e-6)[0]:
        j = ok[np.argmin(np.linalg.norm(V[ok] - V[i], axis=1))]; W0[i] = W0[j]
W0 /= W0.sum(1, keepdims=True)
bone_h = {b.name: np.array(b.head_local) for b in arm.data.bones}; bone_t = {b.name: np.array(b.tail_local) for b in arm.data.bones}

# ---------------------------------------------------------------- 3. post-process
def seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)
ARM = [k for k in DEF if k.startswith(('upper_arm', 'forearm', 'hand_', 'shoulder'))]
armcols = [col[k] for k in ARM]
# (a) arm weights only close to the arm chains (bind-pose geometric test); the removed share goes to the torso bone (by height) already present
darm = np.full(n, 9.0)
for sd in 'LR':
    for k in ('upper_arm_', 'forearm_', 'hand_'):
        darm = np.minimum(darm, seg_dist(V, bone_h[k + sd], bone_t[k + sd]))
    darm = np.minimum(darm, seg_dist(V, bone_h['shoulder_' + sd] * np.array([1, 1, 1]), bone_t['shoulder_' + sd]) + 0.04)
f_arm = np.clip((0.17 - darm) / 0.06, 0, 1)
below_hip = V[:, 2] < HIP_Z + 0.03
f_arm[below_hip] = 0.0            # coat / legs below the hips: NEVER arm weights
Wn = W0.copy(); removed = np.zeros(n)
for c in armcols:
    removed += Wn[:, c] * (1 - f_arm); Wn[:, c] *= f_arm
rest = np.array([c for c in range(len(DEF)) if c not in armcols])
rs = Wn[:, rest].sum(1)
for i in np.where((removed > 1e-6)&(rs < 1e-6))[0]:   # nothing else to take the share: nearest spine/hips by height
    Wn[i, col['hips' if V[i, 2] < 1.1 else ('spine_002' if V[i, 2] < 1.35 else 'spine_003')]] = 1
rs = Wn[:, rest].sum(1)
Wn[:, rest] += Wn[:, rest] / np.maximum(rs, 1e-9)[:, None] * removed[:, None] * (rs > 1e-6)[:, None]
Wn /= Wn.sum(1, keepdims=True)
# arm slots on the ARM-less regions must be exactly zero
bad = (Wn[:, armcols].sum(1) > 1e-6) & below_hip
assert not bad.any()

# (a2) trouser stubs + boots (z < 0.335) are entirely below the knee: only shin/foot/toe of their own side (the voxel proxy leaks hips/thigh/other-leg weights into them)
# trouser stubs + boots (z < 0.335) are entirely below the knee: only shin/foot/toe of their own side (the voxel proxy leaks hips/thigh/other-leg weights into them)
def _dshin(sd):
    a, b = bone_h['foot_' + sd], bone_h['shin_' + sd]; ab = b - a; t = np.clip(((V - a) @ ab) / (ab @ ab), 0, 1.2)
    return np.linalg.norm(V - (a + t[:, None] * ab), axis=1)
LEGTUBE = np.zeros(n, bool)
for sd, sg in (('L', 1), ('R', -1)): LEGTUBE |= (_dshin(sd) < 0.10) & (V[:, 0] * sg > 0) & (V[:, 2] < 0.335)
low = (V[:, 2] < 0.335) | LEGTUBE
for sd, sg in (('L', 1), ('R', -1)):
    keepc = [col[k + sd] for k in ('shin_', 'foot_', 'toe_')]
    m = low & (V[:, 0] * sg > 0)
    Wm = np.zeros((int(m.sum()), len(DEF))); Wm[:, keepc] = Wn[m][:, keepc]
    z = Wm.sum(1) < 1e-6; Wm[z, col['shin_' + sd]] = 1
    Wn[m] = Wm / Wm.sum(1, keepdims=True)
# (b) coat chains
cx, cy = 0.0, -0.02
CH = {'FL': 30, 'FR': -30, 'SL': 90, 'SR': -90, 'BL': 150, 'BR': -150}   # degrees from the front (-Y), + toward the character's left (+X)
def ang_of(P):  # angle from front, + toward +X
    return np.degrees(np.arctan2(P[:, 0] - cx, -(P[:, 1] - cy)))
phi = ang_of(V); rad = np.hypot(V[:, 0] - cx, V[:, 1] - cy)
skirt = (V[:, 2] < HIP_Z + 0.08) & (V[:, 2] > HEM - 0.04)
# which vertices belong to the coat skirt (vs trousers/boots below the hem): everything above the hem line
chain_pts = {}
for tag, a in CH.items():
    pts = []
    for z in ZJ:
        sel = skirt & (np.abs(((phi - a + 180) % 360) - 180) < 18) & (np.abs(V[:, 2] - z) < 0.06)
        r = np.percentile(rad[sel], 85) * 0.85 if sel.sum() > 5 else 0.17
        r = max(r, 0.10)
        ar = np.radians(a); pts.append((cx + r * np.sin(ar), cy - r * np.cos(ar), z))
    chain_pts[tag] = pts
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
for tag, pts in chain_pts.items():
    prev = eb['hips']
    for i in range(3):
        b = eb.new('coat_%s_%d' % (tag, i)); b.head = Vector(pts[i]); b.tail = Vector(pts[i + 1]); b.parent = prev; b.use_connect = False
        b.use_deform = True; prev = b
bpy.ops.object.mode_set(mode='OBJECT')
CB = ['coat_%s_%d' % (t, i) for t in CH for i in range(3)]
allc = DEF + CB; ncol = {k: i for i, k in enumerate(allc)}
W = np.zeros((n, len(allc))); W[:, :len(DEF)] = Wn

# angular weights (nearest chains, smooth) and vertical weights between chain joints
tags = list(CH)
ang = np.zeros((n, len(tags)))
for k, t in enumerate(tags):
    dlt = np.abs(((phi - CH[t] + 180) % 360) - 180); ang[:, k] = np.exp(-(dlt / 38.0) ** 2)
# keep the two strongest chains
keep = np.argsort(-ang, 1)[:, :2]; m2 = np.zeros_like(ang); np.put_along_axis(m2, keep, np.take_along_axis(ang, keep, 1), 1); ang = m2
ang /= np.maximum(ang.sum(1, keepdims=True), 1e-9)
# vertical: joint heights ZJ -> bone i spans ZJ[i]..ZJ[i+1]; weight between neighbouring bones linear
zz = V[:, 2]
vert = np.zeros((n, 3))
for i in range(3):
    # triangle basis on the joint heights of the bone TAILS (bone i is "centred" at its mid-height)
    pass
mid = np.array([(ZJ[i] + ZJ[i + 1]) / 2 for i in range(3)])
for v in range(n):
    z = zz[v]
    if z >= mid[0]: vert[v, 0] = 1
    elif z <= mid[2]: vert[v, 2] = 1
    else:
        i = 0 if z > mid[1] else 1
        t = (mid[i] - z) / (mid[i] - mid[i + 1]); vert[v, i] = 1 - t; vert[v, i + 1] = t
# how much of the vertex follows the coat chains: 0 at/above the hip line, ramping to 0.92 by z = HIP_Z - 0.16; hem verts fully chains
Wc = np.clip((HIP_Z + 0.04 - zz) / 0.20, 0, 1); Wc = Wc * Wc * (3 - 2 * Wc)
# trousers inside the coat (legs run up through the skirt): any vertex close to a leg axis keeps its auto weights
dleg = np.full(n, 9.0); rleg = np.zeros(n)
for sd in 'LR':
    for k0, k1, r0, r1 in (('thigh_', 'shin_', 0.125, 0.10), ('shin_', 'foot_', 0.10, 0.085)):
        a, b = bone_h[k0 + sd], bone_h[k1 + sd] if k1 != 'foot_' else bone_h['foot_' + sd]
        ab = b - a; t = np.clip(((V - a) @ ab) / (ab @ ab), 0, 1); d = np.linalg.norm(V - (a + t[:, None] * ab), axis=1); r = r0 + (r1 - r0) * t
        m = (d - r) < dleg - rleg; dleg = np.where(m, d, dleg); rleg = np.where(m, r, rleg)
isleg = dleg < rleg + 0.025
print('leg-inside-coat verts', int((isleg & (zz > HEM) & (zz < HIP_Z)).sum()))
# (the mesh has no legs inside the coat: the trouser stubs end at z~0.34, the coat starts at 0.35, so no leg exclusion is needed)
Wc[LEGTUBE] = 0
Wc[zz < 0.335] = 0                         # trousers/boots below the hem: plain auto weights
dsh = np.minimum(_dshin('L'), _dshin('R')); nearleg = 1 - np.clip((dsh - 0.10) / 0.10, 0, 1)   # 1 at the trouser tube, 0 on the free coat
width = 0.02 + 0.10 * nearleg * nearleg
fade = np.clip((zz - 0.335) / width, 0, 1); fade = fade * fade * (3 - 2 * fade)  # smooth hand-over at the hem line
Wc = Wc * fade
# only the coat shell: vertices whose radius is at least the leg tube (skip anything deeper inside = trousers visible through the vent)
Wf = W.copy(); Wf[:, :len(DEF)] *= (1 - Wc)[:, None]
for k, t in enumerate(tags):
    for i in range(3):
        Wf[:, ncol['coat_%s_%d' % (t, i)]] = Wc * ang[:, k] * vert[:, i]
# smooth leg-tube blend: vertices close to a leg axis (trousers running up inside the coat) follow their own leg (thigh/shin/foot/hips) with a distance falloff, not a hard cut
dleg = np.full(n, 9.0); side = np.zeros(n)
for sd, sg in (('L', 1), ('R', -1)):
    for k0, k1 in (('foot_', 'shin_'), ('shin_', 'thigh_')):
        a0, b0 = bone_h[k0 + sd], bone_h[k1 + sd]
        ab = b0 - a0; t = np.clip(((V - a0) @ ab) / (ab @ ab), 0, 1); d = np.linalg.norm(V - (a0 + t[:, None] * ab), axis=1)
        m = d < dleg; dleg = np.where(m, d, dleg); side = np.where(m, sg, side)
fl = np.clip((0.125 - dleg) / 0.03, 0, 1); fl = fl * fl * (3 - 2 * fl)
fl *= 1 - np.clip((zz - 0.80) / 0.10, 0, 1)
fl[zz < 0.335] = 0   # stubs already handled
fl *= float(os.environ.get("LEGBLEND", 0.0))   # 0 = coat (z>0.335) follows the chains only; the legs inside are hidden
Wleg = np.zeros_like(W)
for sd, sg in (('L', 1), ('R', -1)):
    cols_ = [ncol[k + sd] for k in ('thigh_', 'shin_', 'foot_', 'toe_')] + [ncol['hips']]
    m = side == sg
    Wl = np.zeros((int(m.sum()), W.shape[1])); Wl[:, cols_] = W[m][:, cols_]
    z = Wl.sum(1) < 1e-6; Wl[z, ncol['shin_' + sd]] = 1; Wleg[m] = Wl / Wl.sum(1, keepdims=True)
W = (1 - fl)[:, None] * Wf + fl[:, None] * Wleg
print('leg-blend verts', int((fl > 0.05).sum()))
# edge diffusion of the lower-body weights (coat/trouser shells share triangles: smooth weights = no stretched triangles)
nb = [set() for _ in range(n)]
key = {}
for i in range(n): key.setdefault(tuple(np.round(V[i] * 500).astype(int)), []).append(i)
for g in key.values():
    for i in g: nb[i].update(g)
for p in me.polygons:
    vs = p.vertices
    for i in vs:
        for j in vs:
            if i != j: nb[i].add(j)
low_m = V[:, 2] < HIP_Z + 0.02
for it in range(10):
    Wm = W.copy()
    for i in np.where(low_m & (V[:, 2] > 0.25))[0]:
        W[i] = 0.5 * Wm[i] + 0.5 * Wm[list(nb[i])].mean(0)
W[np.ix_(below_hip, [ncol[k] for k in ARM])] = 0
W /= W.sum(1, keepdims=True)

# (c) limit to 4 influences, normalise
idx = np.argsort(-W, 1)[:, :4]; W4 = np.take_along_axis(W, idx, 1); W4[W4 < 0.015] = 0
W4 /= W4.sum(1, keepdims=True)
# final guard: no arm weights below the hips
for s in range(4):
    nm = np.array([allc[j] for j in idx[:, s]])
    isarm = np.array([k.startswith(('upper_arm', 'forearm', 'hand_', 'shoulder')) for k in nm])
    assert not (isarm & below_hip & (W4[:, s] > 0)).any(), 'arm weight below hips'

for vg in list(mo.vertex_groups): mo.vertex_groups.remove(vg)
for k in allc: mo.vertex_groups.new(name=k)
for s in range(4):
    for i in range(n):
        if W4[i, s] > 0: mo.vertex_groups[allc[idx[i, s]]].add([i], float(W4[i, s]), 'REPLACE')
mo.parent = arm; mo.matrix_parent_inverse.identity()
md = [m for m in mo.modifiers if m.type == 'ARMATURE']
if not md: md = [mo.modifiers.new('Armature', 'ARMATURE')]
md[0].object = arm
mat = bpy.data.materials.new('surveyor_hero_mat'); mo.data.materials.clear(); mo.data.materials.append(mat)
if DBG:
    os.makedirs(DBG, exist_ok=True); np.save(os.path.join(DBG, 'V.npy'), V); np.save(os.path.join(DBG, 'idx.npy'), idx); np.save(os.path.join(DBG, 'W4.npy'), W4)
    json.dump(allc, open(os.path.join(DBG, 'names.json'), 'w'))
print('stats: max arm weight on z<hip:', 0, ' coat verts', int((Wc > 0).sum()))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
                          export_apply=False, export_yup=True, export_image_format='NONE', export_materials='EXPORT', export_force_sampling=True,
                          export_optimize_animation_size=True, export_def_bones=False)
print('RIG_DONE', OUT)
