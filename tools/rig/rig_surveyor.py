"""Re-skin the Surveyor mesh onto the Quaternius Universal Animation Library skeleton (headless Blender).

blender -b -P rig_surveyor.py -- <ual.glb> <surv_geo.glb> <out.glb> [debug_dir]

 ual.glb       Quaternius UAL Standard (Godot glb): armature 'Rig' + actions (CC0)
 surv_geo.glb  Surveyor lod0 geometry only (positions/normals/uv, no skin, no textures; textures are re-attached by tools/rig/assemble.mjs)
Weights: capsule-distance soft-min against the UAL bones (arms fitted in the mesh's A-pose), shell-based arm exclusion (the mesh is ~450
loose shells: a shell only takes arm weights if it is mostly arm), 3x edge smoothing. The mesh is then deformed A-pose -> UAL T-pose (rest) so
the library's clips (authored relative to the T-pose rest) drive it directly.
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

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=UAL)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in list(bpy.data.objects):
    if o.type == 'MESH': bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a.name not in KEEP: bpy.data.actions.remove(a)
for a in bpy.data.actions: a.use_fake_user = True

# ---- rename bones: DEF-upper_arm.L -> upper_arm_L
def newname(n):
    n = n[4:] if n.startswith('DEF-') else n
    return n.replace('.', '_')
for b in arm.data.bones: b.name = newname(b.name)

# ---- widen the legs to match the mesh stance (pure x translation: keeps bone roll/orientation, so the clips stay valid)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for eb in arm.data.edit_bones:
    for pre in ('thigh', 'shin', 'foot', 'toe'):
        if eb.name.startswith(pre + '_'):
            dx = 0.061 if eb.name.endswith('_L') else -0.061
            eb.head.x += dx; eb.tail.x += dx
bpy.ops.object.mode_set(mode='OBJECT')
bones = {b.name: (np.array(b.head_local), np.array(b.tail_local)) for b in arm.data.bones}

# ---- load + transform the surveyor mesh to the game frame (faces -Y like the UAL rig, 1.80 m, feet at z=0)
bpy.ops.import_scene.gltf(filepath=GEO)
mo = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = mo.data
V = np.array([(mo.matrix_world @ v.co)[:] for v in me.vertices], dtype=np.float64)
V[:, 0] *= -1; V[:, 1] *= -1
V[:, 2] -= V[:, 2].min(); V *= 1.80 / V[:, 2].max()
F = np.array([p.vertices[:] for p in me.polygons], dtype=np.int64)
n = len(V)

# ---- arm chains in the mesh's A-pose (fitted by hand against slices of the mesh) and their T-pose targets (UAL rest)
A = {'L': dict(S=(0.22, -0.02, 1.40), E=(0.35, -0.09, 1.12), W=(0.33, -0.15, 0.84), H=(0.32, -0.16, 0.72)),
     'R': dict(S=(-0.22, 0.06, 1.40), E=(-0.33, 0.07, 1.12), W=(-0.34, 0.0, 0.85), H=(-0.33, -0.01, 0.72))}
seg = {}  # bone -> (head, tail) used for weighting, in A-pose space
for k, (h, t) in bones.items(): seg[k] = (h.copy(), t.copy())
xf = {}  # arm bone -> (A joint, T joint, rot matrix, axial scale)
def rot_from_to(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b
    if c < -0.9999: return -np.eye(3) * np.array([1, 1, -1])  # unlikely
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx / (1 + c)
for sd in 'LR':
    a = A[sd]; S, E, W, H = (np.array(a[k]) for k in 'SEWH')
    tS, tE = bones['upper_arm_' + sd][0], bones['forearm_' + sd][0]; tW, tH = bones['hand_' + sd][0], bones['hand_' + sd][1]
    seg['upper_arm_' + sd] = (S, E); seg['forearm_' + sd] = (E, W); seg['hand_' + sd] = (W, H)
    for name, (a0, a1, t0, t1, ax) in {'upper_arm_' + sd: (S, E, tS, tE, True), 'forearm_' + sd: (E, W, tE, tW, True), 'hand_' + sd: (W, H, tW, tH, False)}.items():
        R = rot_from_to(a1 - a0, t1 - t0); s = np.linalg.norm(t1 - t0) / np.linalg.norm(a1 - a0) if ax else 1.0
        xf[name] = (a0, t0, R, s, (a1 - a0) / np.linalg.norm(a1 - a0))
# head capsule runs through the hat
seg['head'] = (bones['head'][0], np.array([0, -0.01, 1.74]))
seg['hips'] = (np.array([0, 0.03, 0.90]), np.array([0, 0.02, 1.03]))

RAD = {'hips': 0.21, 'spine_001': 0.21, 'spine_002': 0.21, 'spine_003': 0.22, 'neck': 0.07, 'head': 0.13,
       'thigh_L': 0.12, 'thigh_R': 0.12, 'shin_L': 0.09, 'shin_R': 0.09, 'foot_L': 0.10, 'foot_R': 0.10, 'toe_L': 0.08, 'toe_R': 0.08,
       'upper_arm_L': 0.085, 'upper_arm_R': 0.085, 'forearm_L': 0.08, 'forearm_R': 0.08, 'hand_L': 0.09, 'hand_R': 0.09}
names = list(RAD)
ARM = [k for k in names if 'arm' in k or 'hand' in k]

def seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)

D = np.zeros((n, len(names)))
for j, k in enumerate(names):
    D[:, j] = np.maximum(0, seg_dist(V, *seg[k]) - RAD[k])
SIG = 0.05
Wt = np.exp(-(D - D.min(1, keepdims=True)) / SIG)
Wt[Wt < 0.04] = 0
armcols = [names.index(k) for k in ARM]

# ---- arm weights only close to the arm capsules (kills the strap/coat strip), then 3D spatial blur so touching loose shells share weights
SIGARM = 0.05
def cut_arms(W):
    W = W.copy(); far = D[:, armcols].min(1) > SIGARM
    W[np.ix_(far, armcols)] = 0
    return renorm(W)
def renorm(W):
    bad = W.sum(1) < 1e-6
    if bad.any():
        D2 = D.copy(); D2[np.ix_(D[:, armcols].min(1) > SIGARM, armcols)] = 1e9
        for i in np.where(bad)[0]: W[i, np.argmin(D2[i])] = 1
    return W / W.sum(1, keepdims=True)
Wt = cut_arms(Wt)
R = 0.04
cell = np.floor(V / R).astype(np.int64); keys = {}
for i, c in enumerate(map(tuple, cell)): keys.setdefault(c, []).append(i)
nbr = [None] * n
for i in range(n):
    cx, cy, cz = cell[i]; cand = []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1): cand += keys.get((cx + dx, cy + dy, cz + dz), [])
    cand = np.array(cand); d = np.linalg.norm(V[cand] - V[i], axis=1); nbr[i] = cand[d < R]
for it in range(4):
    Wn = np.empty_like(Wt)
    for i in range(n): Wn[i] = Wt[nbr[i]].mean(0)
    Wt = cut_arms(0.4 * Wt + 0.6 * Wn)

# ---- top-4
idx = np.argsort(-Wt, 1)[:, :4]
W4 = np.take_along_axis(Wt, idx, 1); W4[W4 < 0.02] = 0
W4 /= W4.sum(1, keepdims=True)

# ---- deform A-pose -> T-pose (LBS with arm-bone rigid+axial-scale transforms; everything else identity)
Vt = np.zeros_like(V)
for slot in range(4):
    w = W4[:, slot]; bi = idx[:, slot]
    P = V.copy()
    for j, k in enumerate(names):
        m = (bi == j) & (w > 0)
        if not m.any() or k not in xf: 
            if m.any(): Vt[m] += w[m, None] * V[m]
            continue
        a0, t0, R, s, ax = xf[k]
        q = V[m] - a0; par_ = (q @ ax)[:, None] * ax; perp = q - par_
        Vt[m] += w[m, None] * (t0 + perp @ R.T + s * (par_ @ R.T))
# ---- write back
mo.data.vertices.foreach_set('co', Vt.astype(np.float32).ravel()); mo.data.update()
mo.matrix_world.identity(); mo.parent = None; mo.matrix_parent_inverse.identity()
mo.location = (0, 0, 0); mo.rotation_euler = (0, 0, 0); mo.scale = (1, 1, 1)
mo.name = 'surveyor'; mo.data.name = 'surveyor'
for vg in list(mo.vertex_groups): mo.vertex_groups.remove(vg)
for k in names: mo.vertex_groups.new(name=k)
for slot in range(4):
    for i in range(n):
        w = W4[i, slot]
        if w > 0: mo.vertex_groups[names[idx[i, slot]]].add([i], float(w), 'REPLACE')
mo.parent = arm; mo.matrix_parent_inverse.identity()
md = mo.modifiers.new('Armature', 'ARMATURE'); md.object = arm
mat = bpy.data.materials.new('surveyor_hero_mat'); mo.data.materials.clear(); mo.data.materials.append(mat)
for o in bpy.data.objects:
    if o not in (arm, mo): bpy.data.objects.remove(o, do_unlink=True)
arm.name = 'Armature'

if DBG:
    os.makedirs(DBG, exist_ok=True)
    np.save(os.path.join(DBG, 'tpose.npy'), Vt); np.save(os.path.join(DBG, 'apose.npy'), V)
    pass

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
                          export_apply=False, export_yup=True, export_image_format='NONE', export_materials='EXPORT', export_force_sampling=True,
                          export_optimize_animation_size=True, export_def_bones=False)
print('RIG_DONE', OUT)
