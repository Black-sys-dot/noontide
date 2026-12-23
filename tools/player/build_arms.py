"""First-person arms, fitted to the Arcflare in gun space.
blender -b -P build_arms.py -- <outdir> [draft|full]   -> <outdir>/arms_raw.glb (+ arms.blend)
Blender space here: gun barrel +Y, up +Z, right +X (= glTF x, -z, y).

The hands are a real hand mesh (realhand.py) posed by the skeleton's joints (hand_solve.py / hand_specs.py, which wrote
hand_poses.json and hand_conform.npz against the gun; re-run them after changing the mesh or the gun). Cuff, strap and
sleeve are built here; piping, seams and pads are painted into the atlas (handpaint.py)."""
import bpy, json, math, os, sys
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import V, Mesh, ss, bezier, emblem
import glove
import realhand as RH
import handpaint
import bake as BK

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; MODE = argv[1] if len(argv) > 1 else 'draft'
os.makedirs(OUT, exist_ok=True)
CUFF = 0.955     # size of the strap, buckle and cuff (as before)
FINGERS = RH.FINGERS
POSES = json.load(open(os.path.join(HERE, 'hand_poses.json')))
CONF = np.load(os.path.join(HERE, 'hand_conform.npz'))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref_gun.glb'))
bpy.context.view_layer.update()
gun_objs = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('charm')]
CELL_AT = next(o for o in bpy.data.objects if o.name == 'cell').matrix_world.translation.copy()

FDIR = {'grip': (-0.215, 0.950, 0.225), 'gripaim': (-0.207, 0.976, 0.063), 'spin': (-0.215, 0.950, 0.225),
        'support': (0.410, 0.890, 0.200), 'cellhold': (0.55, 0.74, 0.38), 'cellpalm': (0.70, 0.62, 0.36), 'bottle': None, 'relaxed': None}
REST = {'R': 'grip', 'L': 'support'}


# the cell clips take the forearm direction their poses were solved for (from the lower left of the picture)
import hand_specs  # noqa: E402  (numpy only)
FDIR['cellhold'], FDIR['cellpalm'] = hand_specs.CELL_ARM, hand_specs.PALM_ARM


class Hand:
    """one hand: its mesh, and the armature's rest placement (the clip REST[side] with all joints straight)"""

    def __init__(self, side):
        self.side = side
        self.m = RH.HandMesh(side)
        self.mir = np.diag([1.0, 1.0, 1.0 if side == 'R' else -1.0])
        e = POSES[REST[side]]
        self.R0, self.O0 = np.array(e['R']), np.array(e['O'])
        self.fdir = V(FDIR[REST[side]]).normalized()
        self.wrist = V(self.O0.tolist())
        self.axis = V(self.R0[:, 0].tolist()).normalized()

    def world(self, p):
        return V((self.R0 @ self.mir @ np.array(p) + self.O0).tolist())

    def deltas(self, f, ang):
        """joint rotations in gun space (rest frame) as quaternions"""
        out = []
        for D in RH.finger_deltas(f, self.m.J[f], np.radians(ang)):
            W = self.R0 @ self.mir @ D @ self.mir @ self.R0.T
            out.append(Matrix(W.tolist()).to_quaternion())
        return out

    def rigid(self, name):
        """the hand's placement in clip `name`, as a transform from its rest placement"""
        e = POSES[name]; R = np.array(e['R']) @ self.R0.T; O = np.array(e['O']) - R @ self.O0
        M = np.eye(4); M[:3, :3] = R; M[:3, 3] = O
        return Matrix(M.tolist())


hands = {s: Hand(s) for s in 'RL'}


# ------------------------------------------------------------------ the gloved hand + strap, buckle, zip, cat
def build_hand(h):
    """Mesh in gun space, and the per-vertex rest position in hand space (for the paint)"""
    s, m = h.side, h.m
    H = 'hand_' + s
    hw = {H: 1.0}
    g = Mesh()
    rest = m.V + (CONF[s] if s in CONF.files else 0)
    for i, p in enumerate(rest):
        w = {(RH.BONES[b] + '_' + s): float(m.W[i, b]) for b in np.nonzero(m.W[i] > 0.003)[0]}
        g.vert(V(p.tolist()), w)
    for f in m.F: g.face([int(i) for i in f], 'glove')
    n_hand = len(g.v)
    bvh = BVHTree.FromPolygons([V(p.tolist()) for p in rest], [[int(i) for i in f] for f in m.F])

    def wrist_w(u):
        k = ss(-0.02, 0.018, u)
        return {H: k, 'forearm_' + s: 1 - k} if k < 1 else hw

    def ps(u, ang, lift=0.0):
        return glove.palm_surface(u / CUFF, ang, lift / CUFF) * CUFF

    def snap(p, lift=0.0):
        """the point of the glove straight out from the hand's axis through p"""
        axis = V((p.x, 0.0, -0.002))
        d = (p - axis); d.x = 0; d.normalize()
        hit = bvh.ray_cast(axis + d * 0.09, -d, 0.09)
        return (hit[0] + d * lift) if hit[0] is not None else p

    def top(p):
        hit = bvh.ray_cast(V((p.x, p.y, 0.09)), V((0, 0, -1)))
        return hit[0] if hit[0] is not None else p

    N = 20

    def band(u0, u1, lift, mat):
        rr = [[ps(u, 2 * math.pi * j / N, l) for j in range(N)] for u, l in ((u0, lift * 0.4), (u0 + 0.002, lift), (u1 - 0.002, lift), (u1, lift * 0.55))]
        g.loft(rr, lambda i, j, p: wrist_w(p.x), mat, True)
    band(-0.0062, 0.0172, 0.0048, 'pad')
    band(0.0043, 0.0071, 0.0060, 'dark')
    g.tube([snap(ps(0.0192, 2 * math.pi * j / N, 0.004), 0.0012) for j in range(N + 1)], 0.0009, lambda p: wrist_w(p.x), 'glow', sides=4, caps=False)
    c = ps(0.0058, math.radians(48), 0.0060)
    o = (c - V((0.0058, 0, 0))).normalized()
    side_ = V((1, 0, 0)).cross(o).normalized()
    g.box(c + o * 0.001, V((0.0081, 0, 0)), side_ * 0.0072, o * 0.0033, wrist_w(0.006), 'metal', p=5)
    g.box(c + o * 0.0046, V((0.0040, 0, 0)), side_ * 0.0036, o * 0.0011, wrist_w(0.006), 'glow', p=4)
    ang = math.radians(150)
    for i in range(6):   # zip teeth running up the back toward the knuckles
        u = 0.022 + i * 0.0052
        q = snap(ps(u, ang, 0.004), 0.0008)
        g.box(q, V((0.0015, 0, 0)), V((0, 0.0030, 0)), V((0, 0, 0.0016)), hw, 'metal', p=4, seg=8, rows=(-1, 0, 1))
    q = snap(ps(0.0195, ang, 0.004), 0.0035)
    g.tube([q, q + V((-0.008, -0.004, 0.0012)), q + V((-0.016, -0.005, 0.0))], [0.0015] * 3, wrist_w(0.004), 'metal', sides=4)
    g.box(q + V((-0.020, -0.006, 0.0)), V((0.0054, 0, 0)), V((0, 0.0032, 0)), V((0, 0, 0.0015)), wrist_w(0.0), 'glow', p=3)
    emblem(g, (0.060, 0.000, 0.06), (1 if s == 'R' else -1, 0, 0), (0, 1, 0), (0, 0, 1), 0.0142, hw, top, 0.0008)

    hand_pos = [V((10.0, 10.0, 10.0))] * len(g.v)
    off = 0.0 if s == 'R' else 1.0
    for i in range(n_hand): hand_pos[i] = V((float(m.V[i, 0]) + off + 0.5, float(m.V[i, 1]) + 0.5, float(m.V[i, 2]) + 0.5))
    g.v = [h.world(p) for p in g.v]
    return g, hand_pos


# ------------------------------------------------------------------ sleeves: tapered to the cuff, gathered folds, forearm close to the hand's line
RADII = [(0.0, 0.0278), (0.020, 0.0295), (0.066, 0.0302), (0.074, 0.0345), (0.105, 0.0378), (0.17, 0.0362), (0.27, 0.0412), (0.34, 0.0450), (0.45, 0.0475), (9, 0.050)]


def cuff_w(side, q):
    """the cuff's first rings follow the hand, further up the forearm"""
    k = 1 - ss(-0.004, 0.055, q)
    return {'hand_' + side: k, 'forearm_' + side: 1 - k} if k > 0 else {'forearm_' + side: 1.0}


def sleeve(h, length, tail):
    w, axis, d = h.wrist, h.axis, h.fdir
    elbow = w - d * length
    end = elbow + V(tail)
    a = w - axis * 0.004
    path = bezier(a, a - axis * 0.050, elbow + d * 0.11, elbow, 16) + [elbow.lerp(end, 0.5), end]
    print('CHECK wrist', h.side, 'bend vs hand %.0f deg, forearm vs barrel %.0f deg' % (math.degrees(d.angle(axis)), math.degrees(d.angle(V((0, 1, 0))))))
    return glove.build_sleeve(h.side, path, lambda p, q: cuff_w(h.side, q), radii=RADII, folds=1.7, fine=True, seg=16)


parts, restp = [], []
for s in 'RL':
    g, hp = build_hand(hands[s]); parts.append(g); restp += hp
GLOVE_VERTS = len(restp)
for s, length, tail in (('R', 0.27, (0.06, -0.22, -0.20)), ('L', 0.42, (-0.16, -0.26, -0.28))):
    g = sleeve(hands[s], length, tail); parts.append(g); restp += [V((10.0, 10.0, 10.0))] * len(g.v)

# a dark plug inside each wrist, half on the hand and half on the forearm: no hole into the cuff however the wrist bends
for h in hands.values():
    g = type(parts[-1])()
    ax = h.axis.normalized(); e1 = ax.orthogonal().normalized(); e2 = ax.cross(e1)
    rings = [[h.wrist + ax * t + (e1 * math.cos(j * math.tau / 12) + e2 * math.sin(j * math.tau / 12)) * r for j in range(12)]
             for t, r in ((-0.024, 0.016), (-0.012, 0.0215), (0.004, 0.0215), (0.016, 0.014))]
    wt = {'forearm_' + h.side: 0.5, 'hand_' + h.side: 0.5}
    g.loft(rings, lambda i, j, p, wt=wt: wt, lambda i, j: 'dark', True, 'dark', 'dark')
    parts.append(g); restp += [V((10.0, 10.0, 10.0))] * len(g.v)

def web_fix(ob, h, DR):
    """the thumb web of the gun hand: the thumb's roll pinched it into a fold in the grip. Offsets DR (rest hand space) open it
    again; applied after the bake, so the atlas is that of the undistorted rest mesh. The vertex normals there are set so that
    linear skinning (which turns normals with the blended matrix) lands on the posed surface's own normals."""
    m = h.m; e = POSES['grip']
    X, _ = RH.bone_matrices(m, {f: np.radians(a) for f, a in e['angles'].items()})
    B = np.einsum('nb,bij->nij', m.W, X); A = np.einsum('ij,njk->nik', np.array(e['R']), B[:, :, :3])
    n = len(m.V)
    P = np.einsum('nij,nj->ni', A, m.V + CONF['R'] + DR) + B[:, :, 3] @ np.array(e['R']).T + np.array(e['O'])
    want = np.einsum('nij,nj->ni', np.linalg.inv(A), RH.vnormals(P, m.F))
    want /= np.linalg.norm(want, axis=1, keepdims=True)
    want = want @ h.R0.T
    D = (DR @ h.R0.T)
    me = ob.data
    for kb in me.shape_keys.key_blocks:
        for i in range(n): kb.data[i].co += V(D[i].tolist())
    for i in range(n): me.vertices[i].co += V(D[i].tolist())
    me.update()
    w = (np.linalg.norm(DR, axis=1) > 1e-5).astype(float)
    ring = w.copy()
    for tri in m.F:
        if w[tri].any(): ring[tri] = 1
    w = np.where(w > 0, 1.0, ring * 0.5)
    normals = [c.vector.copy() for c in me.corner_normals]
    for li, loop in enumerate(me.loops):
        i = loop.vertex_index
        if i < n and w[i] > 0: normals[li] = normals[li].lerp(V(want[i].tolist()), float(w[i])).normalized()
    me.normals_split_custom_set(normals)
    print('CHECK web fix: verts', int((w == 1).sum()), 'largest %.1f mm' % (np.linalg.norm(D, axis=1).max() * 1000))


# ------------------------------------------------------------------ armature
arm = bpy.data.objects.new('arms_rig', bpy.data.armatures.new('arms_rig'))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for h in hands.values():
    s = h.side

    def bone(name, a, b, parent=None):
        e = arm.data.edit_bones.new(name); e.head = a; e.tail = b
        if parent: e.parent = arm.data.edit_bones[parent]
    bone('forearm_' + s, h.wrist - h.axis * 0.25, h.wrist)
    bone('hand_' + s, h.wrist, h.wrist + h.axis * 0.07, 'forearm_' + s)
    for f in FINGERS:
        J = [h.world(p) for p in h.m.J[f]]; par = 'hand_' + s
        for i in range(3):
            bone(f'{f}_0{i + 1}_{s}', J[i], J[i + 1], par); par = f'{f}_0{i + 1}_{s}'
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'

armsM = Mesh()
for g in parts: armsM.merge(g)
ob = armsM.to_object('arms_mesh', arm)
att = ob.data.attributes.new('restp', 'FLOAT_VECTOR', 'POINT')
att.data.foreach_set('vector', np.array(restp, np.float32).ravel())
ob.shape_key_add(name='Basis', from_mix=False)
ob.shape_key_add(name='aim', from_mix=False)    # arms.js drives it with the aim blend; the hold is the same at the hip and aiming
# the flesh is pressed differently in the aim hold (its own seat): rest offsets on the 'aim' shape key, which arms.js drives
_at = 0
for _n, _s in enumerate('RL'):
    _h = hands[_s]; _new, _old = _s + 'A', _s
    if _new in CONF.files:
        _D = (CONF[_new] - CONF[_old]) @ _h.mir @ _h.R0.T
        _kb = ob.data.shape_keys.key_blocks['aim']
        for _i in range(len(_D)): _kb.data[_at + _i].co += V(_D[_i].tolist())
        print('CHECK aim morph', _s, 'largest %.1f mm' % (np.linalg.norm(_D, axis=1).max() * 1000))
    _at += len(parts[_n].v)
print('TRIS', ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons))


def empty(name, bone, world):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
    e.parent = arm; e.parent_type = 'BONE'; e.parent_bone = bone
    bpy.context.view_layer.update()
    e.matrix_world = world
    bpy.context.view_layer.update()
    return e


# tonic bottle anchor: Blender Z = bottle neck (glTF +Y), Blender -Y = back of the hand (glTF +Z): arms.js aims the bottle with these two
left = hands['L']
LM = left.R0 @ left.mir
import hand_solve  # noqa: E402  (numpy only)
C_b, A_b = np.array((0.095, -0.004, -0.040)), np.array((0.0, 1.0, 0.0))
amat = Vector((LM @ C_b + left.O0).tolist())
ax = Vector((LM @ A_b).tolist()).normalized()
dors = Vector((LM @ np.array((0.0, 0, 1))).tolist()).normalized()
dors = (dors - ax * dors.dot(ax)).normalized()
ay = -dors; axx = ay.cross(ax)
anchor = empty('tonic_anchor', 'hand_L', Matrix(((axx.x, ay.x, ax.x, amat.x), (axx.y, ay.y, ax.y, amat.y), (axx.z, ay.z, ax.z, amat.z), (0, 0, 0, 1))))


# ------------------------------------------------------------------ poses -> one action each
def set_fingers(h, ang):
    for f in FINGERS:
        D = h.deltas(f, ang[f])
        for i in range(3):
            pb = arm.pose.bones[f'{f}_0{i + 1}_{h.side}']
            R = pb.bone.matrix_local.to_quaternion()
            pb.rotation_quaternion = R.inverted() @ D[i] @ R


def set_arm(h, D, fdir):
    """D: rigid motion of the hand from its rest placement; fdir: forearm direction there (else the arm moves with the hand)"""
    pb = arm.pose.bones['forearm_' + h.side]
    if fdir is None:
        pb.matrix = D @ pb.bone.matrix_local
        bpy.context.view_layer.update()
        return
    w, w2 = h.wrist, D @ h.wrist
    # the forearm turns with the hand, then swings to `fdir`; the sleeve's cuff is skinned across the wrist, so it stays closed
    Dm = D.to_3x3()
    swing = (Dm @ h.fdir).normalized().rotation_difference(V(fdir).normalized())
    print('CHECK wrist', h.side, 'bend in clip %.0f deg' % math.degrees(V(fdir).normalized().angle(Dm @ h.axis)))
    pb.matrix = Matrix.Translation(w2) @ (swing.to_matrix() @ Dm).to_4x4() @ Matrix.Translation(-w) @ pb.bone.matrix_local
    bpy.context.view_layer.update()
    hb = arm.pose.bones['hand_' + h.side]
    hb.matrix = D @ hb.bone.matrix_local
    bpy.context.view_layer.update()


def clear():
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update()


def action(name, side, pose, fdir, curl=0.0):
    """clip `name`: the solved pose `pose`, the forearm along `fdir`; curl: extra degrees on the trigger finger"""
    h = hands[side]
    a = bpy.data.actions.new(name); a.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = a
    ang = {f: list(v) for f, v in POSES[pose]['angles'].items()}
    ang['index'][2] += curl; ang['index'][3] += curl
    set_fingers(h, ang)
    set_arm(h, h.rigid(pose), fdir)
    for n in [f'forearm_{side}', f'hand_{side}'] + [f'{f}_0{i}_{side}' for f in FINGERS for i in (1, 2, 3)]:
        pb = arm.pose.bones[n]
        for fr in (1, 2):
            pb.keyframe_insert('rotation_quaternion', frame=fr)
            if n.startswith('forearm') or n.startswith('hand'): pb.keyframe_insert('location', frame=fr)
    arm.animation_data.action = None
    clear()


action('grip', 'R', 'grip', FDIR['grip'])
action('squeeze', 'R', 'grip', FDIR['grip'], curl=5.7)
action('gripaim', 'R', 'gripaim', FDIR['gripaim'])
action('squeezeaim', 'R', 'gripaim', FDIR['gripaim'], curl=5.7)
action('spin', 'R', 'spin', FDIR['spin'])
action('support', 'L', 'support', FDIR['support'])
action('relaxed', 'L', 'relaxed', None)
action('pinch', 'L', 'cellhold', FDIR['cellhold'])
action('seat', 'L', 'cellpalm', FDIR['cellpalm'])
action('cellhold', 'L', 'cellhold', FDIR['cellhold'])
action('cellpalm', 'L', 'cellpalm', FDIR['cellpalm'])
action('bottle', 'L', 'bottle', None)

# the cell anchor: in the cellhold pose it has the frame of the gun's `cell` node, so the cell mesh sits in it untransformed
set_fingers(left, POSES['cellhold']['angles']); set_arm(left, left.rigid('cellhold'), FDIR['cellhold'])
cell_anchor = empty('cell_anchor', 'hand_L', Matrix.Translation(CELL_AT))
print('CHECK cell_anchor world', [round(x, 4) for x in cell_anchor.matrix_world.translation], 'gun cell node', [round(x, 4) for x in CELL_AT])
clear()
# the third-person body (build_body.py) takes the gun hand's finger pose in the T-pose hand frame
Fm = glove.frame('R').to_quaternion()
qR = Matrix((hands['R'].R0).tolist()).to_quaternion()
json.dump({f: [list(Fm @ qR.inverted() @ d @ qR @ Fm.inverted()) for d in hands['R'].deltas(f, POSES['grip']['angles'][f])] for f in FINGERS},
          open(OUT + '/grip.json', 'w'))

bpy.ops.wm.save_as_mainfile(filepath=OUT + '/arms.blend')
keep = (arm, anchor, cell_anchor, ob)
occluders = [o for o in gun_objs if o.name in bpy.data.objects]
for o in list(bpy.data.objects):
    if o not in keep and not (MODE == 'full' and o in occluders): bpy.data.objects.remove(o, do_unlink=True)
if MODE == 'full':
    BK.bake([ob], int(os.environ.get('ARMS_RES', 2048)), OUT, 'arms_',
            contact={'occluders': occluders, 'arm': arm, 'actions': ('relaxed', 'grip'), 'distance': 0.011},
            big=(GLOVE_VERTS, 2.4),
            paint=lambda pos, a, o, e: handpaint.paint({s: hands[s].m for s in 'RL'}, pos, a, o, e))
    for o in occluders: bpy.data.objects.remove(o, do_unlink=True)
    ob.data.attributes.remove(ob.data.attributes['restp'])
    if 'DR' in CONF.files: web_fix(ob, hands['R'], CONF['DR'])
    bpy.ops.wm.save_as_mainfile(filepath=OUT + '/arms_baked.blend')
bpy.ops.export_scene.gltf(filepath=OUT + '/arms_raw.glb', export_format='GLB', export_animations=True, export_animation_mode='ACTIONS',
                          export_skins=True, export_yup=True, export_apply=False, export_optimize_animation_size=False,
                          export_force_sampling=True, export_def_bones=False, export_image_format='AUTO')
print('DONE arms')
