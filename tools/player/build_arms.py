"""First-person arms, fitted to the Arcflare in gun space.
blender -b -P build_arms.py -- <outdir> [draft|full]   -> <outdir>/arms_raw.glb (+ arms.blend)
Blender space here: gun barrel +Y, up +Z, right +X (= glTF x, -z, y)."""
import bpy, json, math, os, sys
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import V, Mesh, ss, lerp, bezier
import glove
import fphand as FH
from glove import RADIUS
RADIUS['thumb'] = [0.0175, 0.0138, 0.0118, 0.0102]   # in this process only: the third-person build keeps its own
SCALE = 0.955   # first-person hands, ~10% under the third-person ones so they do not dwarf the pistol
import bake as BK

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; MODE = argv[1] if len(argv) > 1 else 'draft'
os.makedirs(OUT, exist_ok=True)
FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb']

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref_gun.glb'))
gun_objs = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('charm')]


def watertight(verts, faces, voxel=0.0009):
    """voxel remesh: the gun and the glove are built from many overlapping shells, ray parity is wrong on them"""
    me = bpy.data.meshes.new('vox'); me.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new('vox', me); bpy.context.scene.collection.objects.link(ob)
    md = ob.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = voxel
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    vs = [v.co.copy() for v in ev.vertices]; fs = [list(p.vertices) for p in ev.polygons]
    bpy.data.objects.remove(ob, do_unlink=True)
    return vs, fs


_vox = {}


def obstacle(extra=()):
    """[(BVH)] of the watertight gun, plus one per extra mesh (verts, faces); queried together"""
    if 'gun' not in _vox:
        vs, fs = [], []
        for o in gun_objs:
            n = len(vs); vs += [o.matrix_world @ v.co for v in o.data.vertices]
            fs += [[n + i for i in p.vertices] for p in o.data.polygons]
        _vox['gun'] = BVHTree.FromPolygons(*watertight(vs, fs))
    return [_vox['gun']] + [BVHTree.FromPolygons(*watertight(*e)) for e in extra]


def sd(obs, p):
    """signed distance to the obstacle (negative inside)"""
    best = 1.0
    for b in obs:
        h = b.find_nearest(p)
        if h[0] is None: continue
        d = h[3] if (p - h[0]).dot(h[1]) >= 0 else -h[3]
        best = min(best, d)
    return best


def surface(obs, p):
    """(nearest surface point, outward normal) of the obstacle that p is deepest in / nearest to"""
    hits = [b.find_nearest(p) for b in obs]
    return min((h for h in hits if h[0] is not None), key=lambda h: h[3] if (p - h[0]).dot(h[1]) >= 0 else -h[3])


def inside(obs, p):
    return sd(obs, p) < 0


def depth(bvh, p, r):
    """how far a sphere (p, r) digs into the obstacle"""
    return max(0.0, r - sd(bvh, p))


# ------------------------------------------------------------------ hand placement
def placement(side, K, F, T):
    """rigid matrix taking the T-pose hand to gun space. K: where the knuckle centre goes; F: wrist->knuckle direction; T: thumb direction."""
    F = V(F).normalized(); T = V(T); T = (T - F * T.dot(F)).normalized()
    D = F.cross(T) if side == 'R' else -F.cross(T)
    fr = glove.frame(side)
    src = Matrix.Translation(fr @ (V((0.113, 0.004, -0.004)) * SCALE)) @ fr.to_3x3().to_4x4()
    dst = Matrix(((F.x, T.x, D.x, K[0]), (F.y, T.y, D.y, K[1]), (F.z, T.z, D.z, K[2]), (0, 0, 0, 1)))
    M = dst @ src.inverted()
    return M, F, T, D


class Hand:
    def __init__(self, side, M, F, T, D):
        self.side, self.M, self.F, self.T, self.D = side, M, F, T, D
        self.J = {f: [M @ p for p in glove.joints(side, f, SCALE)] for f in FINGERS}
        self.R = {f: [r * SCALE for r in RADIUS[f]] for f in FINGERS}
        self.pose = {f: (0.0, 0.0, 0.0, 0.0) for f in FINGERS}   # (spread, curl1, curl2, curl3) or 3 quaternions
        self.wrist = M @ glove.WRIST[side]

    def axes(self, f):
        d = (self.J[f][1] - self.J[f][0]).normalized()
        pd = (-self.D * 0.55 - self.T * 0.85).normalized() if f == 'thumb' else -self.D
        curl = d.cross(pd).normalized()
        spread = (-self.D - d * d.dot(-self.D)).normalized()
        return curl, spread

    def deltas(self, f, ang):
        if isinstance(ang[0], Quaternion): return list(ang)
        curl, spread = self.axes(f)
        s, a, b, c = ang
        return [Quaternion(spread, s) @ Quaternion(curl, a), Quaternion(curl, b), Quaternion(curl, c)]

    def fk(self, f, ang):
        J = self.J[f]; D = self.deltas(f, ang)
        out, q = [J[0]], Quaternion()
        for i in range(3):
            q = q @ D[i]
            out.append(out[-1] + q @ (J[i + 1] - J[i]))
        return out

    def aim(self, f, targets, pads=None):
        """aim each segment at a waypoint; pads: per segment, the direction the finger pad should face (twist about the segment)"""
        J = self.J[f]; D, q, at = [], Quaternion(), J[0]
        rest_pad = (-self.D * 0.55 - self.T * 0.85).normalized() if f == 'thumb' else -self.D
        pts = [at]
        for i in range(3):
            have = q @ (J[i + 1] - J[i])
            want = V(targets[i]) - at
            d = have.rotation_difference(want)
            nq = d @ q
            if pads and pads[i] is not None:
                ax = (nq @ (J[i + 1] - J[i])).normalized()
                a = nq @ rest_pad; a -= ax * a.dot(ax)
                b = V(pads[i]); b -= ax * b.dot(ax)
                if a.length > 1e-5 and b.length > 1e-5:
                    ang = math.atan2(a.cross(b).dot(ax), a.dot(b))
                    nq = Quaternion(ax, ang) @ nq
            D.append(q.inverted() @ nq); q = nq
            at = at + q @ (J[i + 1] - J[i]); pts.append(at)
        return D, pts

    def samples(self, f, pts, seg):
        R = self.R[f]
        a, b = pts[seg], pts[seg + 1]
        for k in (0.25, 0.5, 0.75, 1.0):
            yield a.lerp(b, k), lerp(R[seg], R[seg + 1], k)

    def finger(self, bvh, f, way, pads=None, touch=(1, 1, 1), skin=0.0012, keep=0.04, label='', zlock=0.0):
        """hand-set waypoints, then a small local search so the segments touch the surface without digging in"""
        start = [V(w) for w in way]

        def cost(w):
            D, pts = self.aim(f, w, pads)
            c = keep * sum((a - b).length_squared for a, b in zip(w, start))
            c += zlock * sum((pts[i + 1].z - start[i].z) ** 2 for i in range(3))      # keep a finger in its own row
            for s in range(3):
                gaps = [sd(bvh, p) - r - skin for p, r in self.samples(f, pts, s)]
                if s == 0 and f == 'thumb': gaps = gaps[2:]
                c += sum(max(0.0, -g - 0.0012) ** 2 for g in gaps) * 6.0
                if touch[s]: c += touch[s] * (min(gaps) ** 2 * 0.6 + gaps[-1] ** 2 * (1.0 if s == 2 else 0.2))
            return c
        best = [v.copy() for v in start]; bc = cost(best)
        step = 0.008
        while step > 0.0006:
            better = False
            for i in range(3):
                for k in range(3):
                    for sg in (1, -1):
                        t = [v.copy() for v in best]; t[i][k] += sg * step
                        ct = cost(t)
                        if ct < bc - 1e-12: best, bc, better = t, ct, True
            if not better: step *= 0.5
        D, pts = self.aim(f, best, pads)
        self.pose[f] = D
        g = [min(sd(bvh, p) - r for p, r in self.samples(f, pts, s)) for s in range(3)]
        print('CHECK finger', label or self.side, f, 'gap(mm) per segment', [round(x * 1000, 1) for x in g], 'tip', [round(x, 3) for x in pts[3]])

    def grasp(self, bvh, f, spread=0.0, rates=(1.0, 1.15, 0.85), limits=(1.55, 1.75, 1.3), step=0.02, squash=0.95):
        """close the finger until each joint's distal chain touches the obstacle (round things: the bottle)"""
        ang = [spread, 0, 0, 0]
        free = [True, True, True]
        pen = lambda a: [max(depth(bvh, p, r * squash) for p, r in self.samples(f, self.fk(f, a), s)) for s in (0, 1, 2)]
        base = pen(ang)
        for _ in range(200):
            moved = False
            trial = list(ang)
            for i in range(3):
                if free[i] and trial[i + 1] < limits[i]: trial[i + 1] += step * rates[i]; moved = True
                else: free[i] = False
            if not moved: break
            worse = [h > base[i] + 0.0005 for i, h in enumerate(pen(trial))]
            if any(worse):
                last = max(i for i in range(3) if worse[i])
                stop = False
                for i in range(last + 1):
                    if free[i]: free[i] = False; stop = True
                if not stop: break
                continue
            ang = trial
        self.pose[f] = tuple(ang)

    def matrices(self):
        X = {}
        for f in FINGERS:
            J = self.J[f]; D = self.deltas(f, self.pose[f]); M = Matrix()
            for i in range(3):
                M = M @ Matrix.Translation(J[i]) @ D[i].to_matrix().to_4x4() @ Matrix.Translation(-J[i])
                X[f'{f}_0{i + 1}_{self.side}'] = M.copy()
        return X

    def posed(self, mesh):
        """LBS of the glove mesh -> (posed points, blended matrix per vertex)"""
        X = self.matrices(); out, mats = [], []
        for p, w in zip(mesh.v, mesh.w):
            B = Matrix(((0,) * 4,) * 4); tot = 0
            for n, x in w.items():
                B += X.get(n, Matrix()) * x; tot += x
            B = B * (1 / tot)
            out.append(B @ p); mats.append(B)
        return out, mats

    def posed_mesh(self, mesh):
        return self.posed(mesh)[0], mesh.f

    def conform(self, bvh, mesh, maxd=0.012, label=''):
        """soft tissue: where the posed glove sinks into the obstacle, flatten it onto the surface (edit the rest mesh)"""
        pts, mats = self.posed(mesh); n = 0; worst = 0.0
        for i, q in enumerate(pts):
            x = sd(bvh, q)
            if x >= -0.0003 or x < -maxd: continue
            h = surface(bvh, q)
            mesh.v[i] = mats[i].inverted() @ (h[0] + h[1] * 0.0005); n += 1; worst = max(worst, -x)
        print('CHECK conform', label or self.side, 'verts', n, 'deepest before(mm)', round(worst * 1000, 1))


def thenar(mesh, side, amount):
    """the ball of the thumb, which the loft palm does not have: it is what fills the web against the backstrap (first person only)"""
    fr = glove.frame(side); inv = fr.inverted()
    for i, p in enumerate(mesh.v):
        h = inv @ p / SCALE
        k = max(0.0, 1 - ((h.x - 0.040) / 0.040) ** 2) * ss(-0.002, 0.030, h.y) * (1 - ss(0.050, 0.066, h.y)) * ss(0.002, -0.014, h.z)
        hand = mesh.w[i].get('hand_' + side, 0)
        if k > 0 and hand > 0:
            mesh.v[i] = fr @ ((h + V((0, 0.25, -1.0)) * (amount * k * hand)) * SCALE)


# ------------------------------------------------------------------ RIGHT HAND: web high on the backstrap, forearm in line with the barrel
# gun: backstrap y=-0.048..-0.057, front strap y=+0.015, grip half width 0.024, trigger guard floor z=-0.027, trigger blade y~0.04 z~0.003
UP = V((0, 0.10, 0.995))
RK, RF = V((0.0335, 0.0020, -0.0350)), V((-0.270, 0.960, -0.060))
right = Hand('R', *placement('R', RK, RF, UP))
bvh = obstacle()
# three fingers round the front strap, tips coming back on the left side. Knuckles sit at the front-right corner of the grip.
FNAMES = ['index', 'middle', 'ring', 'pinky']
# knuckles (gun space): index at the guard, the other three stacked tightly under it
for f, k in (('index', (0.0340, 0.0110, -0.0140)), ('middle', (0.0395, 0.0000, -0.0367)),
             ('ring', (0.0390, -0.0020, -0.0505)), ('pinky', (0.0370, -0.0040, -0.0640))):
    FH.lengthen(right, f, k, {'middle': (0.052, 0.032, 0.024), 'ring': (0.050, 0.030, 0.023), 'pinky': (0.044, 0.026, 0.019)}.get(f))
FH.lengthen(right, 'thumb', (0.030, -0.063, -0.013), (0.062, 0.031, 0.023))
# per segment the way the finger pad looks: in (right side), back (front strap), in (left side)
PADS = [(-1, 0.2, 0), (0, -1, 0), (1, -0.15, 0)]
TPADS = [(0.3, 1, -0.3), (1, 0.4, -0.2), (1, 0, -0.15)]


def wrap_fingers(h, tag):
    # round the front strap, then back along the left panel, rising with the slope of the cell base so all three stay above it
    for f, way in (('middle', [(-0.0090, 0.0245, -0.0367), (-0.0340, 0.0050, -0.0335), (-0.0348, -0.0185, -0.0270)]),
                   ('ring', [(-0.0080, 0.0220, -0.0505), (-0.0335, 0.0030, -0.0470), (-0.0343, -0.0190, -0.0400)]),
                   ('pinky', [(-0.0050, 0.0185, -0.0640), (-0.0315, 0.0020, -0.0605), (-0.0333, -0.0160, -0.0535)])):
        h.finger(bvh, f, way, pads=[(-1, -0.6, 0), (0, -1, 0), (1, 0, 0)], touch=(0, 0.5, 1.2), skin=-0.0014, keep=1.5, zlock=4.0, label=tag)
    # index along the right of the frame, then hooked through the guard: pad on the trigger, tip showing on the left
    h.finger(bvh, 'index', [(0.0300, 0.0510, -0.0110), (0.0070, 0.0590, -0.0100), (-0.0130, 0.0500, -0.0100)],
             pads=[(-1, 0, 0), (-0.4, -1, 0), (0.4, -1, 0)], touch=(0, 0, 1.0), skin=-0.0006, keep=1.5, label=tag)


gloveR = glove.build_glove('R', scale=SCALE, fingers=False)
thenar(gloveR, 'R', 0.014)
gloveR.transform(right.M)
wrap_fingers(right, 'R')
# thumb: broad base over the web, knuckle at the back-left corner, then forward along the left of the frame, bent at both joints
right.finger(bvh, 'thumb', [(-0.024, -0.060, 0.0120), (-0.0340, -0.0300, 0.0055), (-0.0322, -0.0100, -0.0090)],
             pads=TPADS, touch=(0.4, 1, 1.2), skin=-0.0009, keep=0.6)
for _i, _face in enumerate(gloveR.f):
    if gloveR.m[_i] == 'palm' and sum(gloveR.v[v].z for v in _face) / len(_face) > -0.020: gloveR.m[_i] = 'glove'
NPALM = len(gloveR.v)
fR = FH.fingers(right, FNAMES + ['thumb'])
gloveR.merge(fR)
FH.crossing(right, FNAMES + ['thumb'], 'R')

# ------------------------------------------------------------------ LEFT HAND (aim): palm fills the open left side, fingers over the right fingers
gloveR.merge(FH.heel(_vox['gun']))
right.conform(bvh, gloveR, label='R glove on gun')
# ------------------------------------------------------------------ RIGHT HAND, AIM: turned round the grip so the web sits behind the
# backstrap and the thumb runs forward along the left side. Same mesh: the flattening against the gun becomes a morph target ('aim').
RZ = Matrix.Translation((0, -0.020, 0)) @ Matrix.Rotation(math.radians(-27), 4, 'Z') @ Matrix.Translation((0, 0.020, 0))
raim = Hand('R', RZ @ right.M, (RZ.to_3x3() @ right.F), (RZ.to_3x3() @ right.T), (RZ.to_3x3() @ right.D))
for f in FINGERS:
    raim.J[f] = [RZ @ p for p in right.J[f]]; raim.R[f] = list(right.R[f])
wrap_fingers(raim, 'Raim')
raim.finger(bvh, 'thumb', [(-0.030, -0.048, 0.0100), (-0.0340, -0.0180, 0.0055), (-0.0322, 0.0020, -0.0080)],
            pads=[(0.3, 1, -0.2), (1, 0.2, -0.1), (1, 0, -0.1)], touch=(0.3, 1, 1.2), skin=-0.0009, keep=0.6, label='Raim')
FH.crossing(raim, FNAMES + ['thumb'], 'Raim')
tmp = Mesh(); tmp.v = [RZ @ p for p in gloveR.v]; tmp.w = gloveR.w; tmp.f = gloveR.f; tmp.m = gloveR.m
fA = FH.fingers(raim, FNAMES + ['thumb'])
tmp.v[NPALM:NPALM + len(fA.v)] = fA.v
web = FH.heel(_vox['gun'], left=-0.017)
tmp.v[len(tmp.v) - len(web.v):] = web.v
raim.conform(bvh, tmp, label='R aim glove on gun')
AIM_REST = [RZ.inverted() @ p for p in tmp.v]

bvhL = obstacle([raim.posed_mesh(tmp)])
LK, LF, LT = V((-0.0480, 0.0220, -0.0660)), V((0.170, 0.977, -0.130)), V((0.00, 0.36, 0.93))
left = Hand('L', *placement('L', LK, LF, LT))
for f in FINGERS: FH.lengthen(left, f)
LPADS = [(1, -0.4, 0), (0, -1, 0), (-1, -0.4, 0)]
for f, z, y, ti in (('index', -0.0410, 0.046, 0.030), ('middle', -0.0580, 0.043, 0.030), ('ring', -0.0725, 0.037, 0.027), ('pinky', -0.0860, 0.028, 0.019)):
    left.finger(bvhL, f, [(-0.029, y - 0.004, z), (0.002, y + 0.003, z), (ti, y - 0.010, z)], pads=LPADS, label='Lsup',
                touch=(0.5, 1.5, 2), skin=-0.0004, keep=0.04, zlock=2.0)
left.finger(bvhL, 'thumb', [(-0.044, -0.008, -0.012), (-0.035, 0.022, 0.003), (-0.0286, 0.050, 0.006)],
            pads=[(1, 0, 0), (1, 0, 0), (1, 0, 0)], label='Lsup', touch=(0, 2, 2), keep=0.05)
gloveL = glove.build_glove('L', scale=SCALE, fingers=False)
thenar(gloveL, 'L', 0.008)
gloveL.transform(left.M)
gloveL.merge(FH.fingers(left, FINGERS, correct=0.55))
FH.crossing(left, FINGERS, 'Lsup')
left.conform(bvhL, gloveL, maxd=0.010, label='L glove on R+gun')

# the other left poses are whole-hand placements of the same mesh
# (away: down and out of the picture. pinch: cradles the cell's base plate. seat: open palm under it)
HIP, HIPROT = (0.21, -0.185, -0.68), (-0.03, 0.22, -0.3)   # the game's hip pose with arms (src/fps/arms.js, fps.js)


def cam_to_gun(p, hip=HIP, rot=HIPROT):
    H = Matrix.Rotation(math.pi + rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[2], 3, 'Z')
    g = Matrix.Rotation(math.pi, 3, 'Y').inverted() @ H.inverted() @ (V(p) - V(hip)) - V((0, 0.012, 0.061))
    return V((g.x, -g.z, g.y))


def cam_point(p): return cam_to_gun(p)


def place_L(K, F, T):
    return placement('L', K, F, T)


awayK = cam_point((-0.10, -0.50, -0.50))
relaxM = place_L(awayK, (0.35, 0.86, -0.36), (0.10, 0.42, 0.90))[0]


def variant(K, F, T):
    h = Hand('L', *place_L(K, F, T))
    for f in FINGERS: FH.lengthen(h, f)
    return h


# (the cell's base plate at z=-0.055 spans y -0.058 .. +0.010, x +-0.024; its bottom slopes up toward the back)
pin = variant(V((-0.047, -0.014, -0.084)), (0.02, 1.0, 0.04), (0.0, -0.04, 1.0))
cell_o = next(o for o in gun_objs if o.name.startswith('cell'))
cell_bvh = [BVHTree.FromPolygons(*watertight([cell_o.matrix_world @ v.co for v in cell_o.data.vertices], [list(p.vertices) for p in cell_o.data.polygons]))]
pin.finger(cell_bvh, 'index', [(-0.038, 0.019, -0.052), (-0.012, 0.025, -0.055), (0.012, 0.020, -0.057)], label='Lpinch', touch=(0, 1, 1), keep=0.1)
pin.finger(cell_bvh, 'middle', [(-0.038, 0.019, -0.074), (-0.012, 0.022, -0.073), (0.012, 0.018, -0.070)], label='Lpinch', touch=(0, 1, 1), keep=0.1)
pin.finger(cell_bvh, 'thumb', [(-0.034, -0.066, -0.062), (-0.014, -0.066, -0.054), (0.010, -0.064, -0.052)],
           pads=[(0.5, 1, 0), (0, 1, 0), (0, 1, 0)], label='Lpinch', touch=(0, 1, 1), keep=0.1)
for f, c in (('ring', (0, 1.25, 1.4, 0.8)), ('pinky', (0.05, 1.35, 1.45, 0.85))):
    pin.pose[f] = c
pinchM, pinch = pin.M, pin.pose
seatM = place_L(V((0.012, 0.045, -0.100)), (0.42, 0.90, 0.10), (-0.82, 0.36, 0.45))[0]
seat = {'index': (0, 0.55, 0.9, 0.6), 'middle': (0, 0.65, 1.0, 0.65), 'ring': (0, 0.8, 1.1, 0.7), 'pinky': (0.05, 0.95, 1.2, 0.75), 'thumb': (0, 0.2, 0.35, 0.3)}

# tonic bottle: held in the left fist (hand space of the flat hand), neck toward the thumb
FL = glove.frame('L')
axis_t = V((0, 1, 0))
centre = V((0.080, -0.006, -0.045))
prof = [(-0.052, 0.004), (-0.050, 0.018), (-0.036, 0.021), (0.024, 0.021), (0.036, 0.015), (0.044, 0.009), (0.060, 0.009), (0.062, 0.012)]
wt = {'hand_L': 1.0}
bot = Mesh()
rings = [[centre + axis_t * h + V((math.cos(2 * math.pi * j / 20) * r, 0, math.sin(2 * math.pi * j / 20) * r)) for j in range(20)] for h, r in prof]
bot.loft(rings, wt, lambda i, j: 'liquid' if i in (1, 2) else ('metal' if i >= 5 else 'glass'), True, 'brass', 'brass')
bot.box(centre + axis_t * 0.072, V((0.0105, 0, 0)), V((0, 0, 0.0105)), axis_t * 0.010, wt, 'brass', p=4)
bot.box(centre + V((0, -0.008, 0.021)), V((0.011, 0, 0)), axis_t * 0.016, V((0, 0, 0.0016)), wt, 'mapp', p=6)
bot.transform(left.M @ FL)

# ...fingers closed round it, against the bottle itself
bot_bvh = [BVHTree.FromPolygons(*watertight(bot.v, bot.f))]   # the bottle alone: the gun is not there while drinking
hold = Hand('L', left.M, left.F, left.T, left.D)
for f in FINGERS: FH.lengthen(hold, f)
for f, sp in (('index', 0.0), ('middle', 0.0), ('ring', 0.02), ('pinky', 0.05)):
    hold.grasp(bot_bvh, f, sp, squash=1.02)
    print('CHECK grasp bottle', f, [round(x, 2) for x in hold.pose[f]])
at = lambda u, v, w: left.M @ (FL @ V((u, v, w)))
hold.finger(bot_bvh, 'thumb', [at(0.052, 0.050, -0.034), at(0.070, 0.050, -0.064), at(0.096, 0.046, -0.068)],
            pads=[None, at(0.079, 0.05, -0.043) - at(0.064, 0.050, -0.064), at(0.079, 0.05, -0.043) - at(0.092, 0.046, -0.068)], label='Lbottle', touch=(0, 1, 1))
wrap = hold.pose

relaxed = {'index': (0, 0.25, 0.35, 0.2), 'middle': (0, 0.4, 0.5, 0.3), 'ring': (0, 0.5, 0.6, 0.35), 'pinky': (0.05, 0.6, 0.65, 0.4), 'thumb': (0, 0.2, 0.25, 0.2)}


# ------------------------------------------------------------------ sleeves: tapered to the cuff, gathered folds, forearm close to the hand's line
RADII = [(0.0, 0.0278), (0.020, 0.0295), (0.066, 0.0302), (0.074, 0.0345), (0.105, 0.0378), (0.17, 0.0362), (0.27, 0.0412), (0.34, 0.0450), (0.45, 0.0475), (9, 0.050)]


def sleeve(hand, fdir, length=0.27, tail=None):
    """fdir: elbow -> wrist"""
    w = hand.wrist
    axis = hand.F
    d = V(fdir).normalized()
    elbow = w - d * length
    end = elbow + V(tail)
    a = w - axis * 0.004
    path = bezier(a, a - axis * 0.050, elbow + d * 0.11, elbow, 16) + [elbow.lerp(end, 0.5), end]
    ang = lambda x, y: math.degrees(x.angle(y))
    print('CHECK wrist', hand.side, 'bend vs hand %.0f deg, forearm vs barrel %.0f deg' % (ang(d, axis), ang(d, V((0, 1, 0)))))
    return glove.build_sleeve(hand.side, path, lambda p, q: {'forearm_' + hand.side: 1.0}, radii=RADII, folds=1.7, fine=True, seg=20)


sleeveR = sleeve(right, (-0.215, 0.950, 0.225), 0.27, (0.06, -0.22, -0.20))
sleeveL = sleeve(left, (0.410, 0.890, 0.200), 0.28, (-0.14, -0.20, -0.22))
ARM_DIR = {'R': V((-0.215, 0.950, 0.225)).normalized(), 'L': V((0.410, 0.890, 0.200)).normalized()}   # rest forearm directions
PIN_FDIR = (0.22, 0.87, 0.44)


# ------------------------------------------------------------------ contact report
def report():
    R = right.posed(gloveR)[0]
    gunb = bvh
    gr = BVHTree.FromPolygons(*watertight(R, gloveR.f))
    for name, org, d in (('backstrap', lambda a, z: V((a, -0.2, z)), V((0, 1, 0))), ('right side', lambda a, z: V((0.2, a, z)), V((-1, 0, 0)))):
        gaps = []
        for z in (-0.008, -0.018, -0.028, -0.038, -0.048):
            for a in ((0.0, 0.008, 0.016) if name == 'backstrap' else (-0.045, -0.030, -0.015)):
                o = org(a, z); h = gunb[0].ray_cast(o, d)
                if h[0] is None: continue
                q = h[0] - d * 0.0002
                gaps.append(max(0.0, sd([gr], q) - 0.0002))
        gaps.sort()
        print('CHECK palm', name, 'gap mm: median %.1f, 75%% %.1f, max %.1f' % (gaps[len(gaps) // 2] * 1000, gaps[len(gaps) * 3 // 4] * 1000, gaps[-1] * 1000))
    for lab, H, m, ob in (('R', right, gloveR, bvh), ('L support', left, gloveL, bvhL)):
        P = H.posed(m)[0]
        deep = 0.0; tips = {}
        for q, w in zip(P, m.w):
            x = sd(ob, q)
            deep = max(deep, -x)
            for f in FINGERS:
                if w.get(f'{f}_03_{H.side}', 0) > 0.9: tips[f] = min(tips.get(f, 1), x)
        print('CHECK', lab, 'max penetration mm %.1f' % (deep * 1000), 'fingertip gap mm', {f: round(max(0, v) * 1000, 1) for f, v in tips.items()})


report()
_P = raim.posed(tmp)[0]; _deep = 0.0; _tips = {}
for q, w in zip(_P, tmp.w):
    x = sd(bvh, q); _deep = max(_deep, -x)
    for f in FINGERS:
        if w.get(f'{f}_03_R', 0) > 0.9: _tips[f] = min(_tips.get(f, 1), x)
print('CHECK R aim max penetration mm %.1f' % (_deep * 1000), 'fingertip gap mm', {f: round(max(0, v) * 1000, 1) for f, v in _tips.items()})
_bb = [BVHTree.FromPolygons(*watertight(bot.v, bot.f))]
_keep = left.pose; left.pose = wrap
_d = min((sd(_bb, q), max(w, key=w.get)) for q, w in zip(left.posed(gloveL)[0], gloveL.w))
print('CHECK bottle max penetration mm %.1f' % (max(0.0, -_d[0]) * 1000), _d[1])
left.pose = _keep

# ------------------------------------------------------------------ armature
arm = bpy.data.objects.new('arms_rig', bpy.data.armatures.new('arms_rig'))
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for h in (right, left):
    s = h.side
    axis = (h.M.to_3x3() @ (glove.frame(s).to_3x3() @ V((1, 0, 0)))).normalized()

    def bone(name, a, b, parent=None):
        e = arm.data.edit_bones.new(name); e.head = a; e.tail = b
        if parent: e.parent = arm.data.edit_bones[parent]
    bone('forearm_' + s, h.wrist - axis * 0.25, h.wrist)
    bone('hand_' + s, h.wrist, h.wrist + axis * 0.07, 'forearm_' + s)
    for f in FINGERS:
        J = h.J[f]; par = 'hand_' + s
        for i in range(3):
            bone(f'{f}_0{i + 1}_{s}', J[i], J[i + 1], par); par = f'{f}_0{i + 1}_{s}'
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'

objs = {}
armsM = Mesh()
for m in (gloveR, gloveL, sleeveR, sleeveL): armsM.merge(m)
objs['arms'] = armsM.to_object('arms_mesh', arm)
objs['tonic'] = bot.to_object('tonic', arm)
_o = objs['arms']
_o.shape_key_add(name='Basis', from_mix=False)
_k = _o.shape_key_add(name='aim', from_mix=False)
for i, p_ in enumerate(AIM_REST): _k.data[i].co = p_
for o in objs.values(): print('TRIS', o.name, sum(len(p.vertices) - 2 for p in o.data.polygons))

anchor = bpy.data.objects.new('tonic_anchor', None); bpy.context.scene.collection.objects.link(anchor)
anchor.parent = arm; anchor.parent_type = 'BONE'; anchor.parent_bone = 'hand_L'
bpy.context.view_layer.update()
amat = (left.M @ FL) @ Matrix.Translation(centre)
ax = (left.M.to_3x3() @ FL.to_3x3() @ axis_t).normalized()
# Blender Z = bottle neck (glTF +Y), Blender -Y = back of the hand (glTF +Z): arms.js aims the bottle with these two
dors = (left.M.to_3x3() @ FL.to_3x3() @ V((0, 0, 1))).normalized()
dors = (dors - ax * dors.dot(ax)).normalized()
ay = -dors; axx = ay.cross(ax)
anchor.matrix_world = Matrix(((axx.x, ay.x, ax.x, amat.translation.x), (axx.y, ay.y, ax.y, amat.translation.y), (axx.z, ay.z, ax.z, amat.translation.z), (0, 0, 0, 1)))


# ------------------------------------------------------------------ poses -> one action each
def set_fingers(h, pose):
    for f in FINGERS:
        D = h.deltas(f, pose[f])
        for i in range(3):
            pb = arm.pose.bones[f'{f}_0{i + 1}_{h.side}']
            R = pb.bone.matrix_local.to_quaternion()
            pb.rotation_quaternion = R.inverted() @ D[i] @ R


def set_arm(h, M2=None, fdir=None):
    """put the hand at placement M2. fdir: forearm direction there (elbow -> wrist); else the arm moves rigidly with the hand"""
    pb = arm.pose.bones['forearm_' + h.side]
    D = (M2 @ h.M.inverted()) if M2 else Matrix()
    if fdir is None:
        pb.matrix = D @ pb.bone.matrix_local
        bpy.context.view_layer.update()
        return
    w, w2 = h.wrist, D @ h.wrist
    Q = ARM_DIR[h.side].rotation_difference(V(fdir).normalized())
    pb.matrix = Matrix.Translation(w2) @ Q.to_matrix().to_4x4() @ Matrix.Translation(-w) @ pb.bone.matrix_local
    bpy.context.view_layer.update()
    hb = arm.pose.bones['hand_' + h.side]
    hb.matrix = D @ hb.bone.matrix_local
    bpy.context.view_layer.update()


def action(name, sides, poses, places, fdirs=None):
    a = bpy.data.actions.new(name); a.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = a
    for h in sides:
        set_fingers(h, poses[h.side]); set_arm(h, places.get(h.side), (fdirs or {}).get(h.side))
        for n in [f'forearm_{h.side}', f'hand_{h.side}'] + [f'{f}_0{i}_{h.side}' for f in FINGERS for i in (1, 2, 3)]:
            pb = arm.pose.bones[n]
            for fr in (1, 2):
                pb.keyframe_insert('rotation_quaternion', frame=fr)
                if n.startswith('forearm'): pb.keyframe_insert('location', frame=fr)
    arm.animation_data.action = None
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)


relaxed = {'index': (0, 0.25, 0.35, 0.2), 'middle': (0, 0.4, 0.5, 0.3), 'ring': (0, 0.5, 0.6, 0.35), 'pinky': (0.05, 0.6, 0.65, 0.4), 'thumb': (0, 0.2, 0.25, 0.2)}
# the grip finger pose, expressed in the T-pose hand frame, for the third-person body (build_body.py)
qM = right.M.to_quaternion()
json.dump({f: [list(qM.inverted() @ d @ qM) for d in right.deltas(f, right.pose[f])] for f in FINGERS}, open(OUT + '/grip.json', 'w'))
action('grip', [right], {'R': right.pose}, {})
# trigger pull: the last two joints of the index close a little further
_c = right.axes('index')[0]
_i = right.pose['index']
action('squeeze', [right], {'R': {**right.pose, 'index': [_i[0], _i[1] @ Quaternion(_c, 0.10), _i[2] @ Quaternion(_c, 0.10)]}}, {})
# the aim pose of the right hand, written as rotations of the hip-rest armature
_q = RZ.to_quaternion()
aim_pose = {f: [_q.inverted() @ d @ _q for d in raim.deltas(f, raim.pose[f])] for f in FINGERS}
AIM_FDIR = (-0.135, 0.968, 0.21)
action('gripaim', [right], {'R': aim_pose}, {'R': raim.M}, {'R': AIM_FDIR})
_a = aim_pose['index']
action('squeezeaim', [right], {'R': {**aim_pose, 'index': [_a[0], _a[1] @ Quaternion(_c, 0.10), _a[2] @ Quaternion(_c, 0.10)]}}, {'R': raim.M}, {'R': AIM_FDIR})
print('CHECK wrist R aim bend vs hand %.0f deg, vs barrel %.0f deg' % (math.degrees(V(AIM_FDIR).angle(raim.F)), math.degrees(V(AIM_FDIR).angle(V((0, 1, 0))))))
action('support', [left], {'L': left.pose}, {})
action('relaxed', [left], {'L': relaxed}, {'L': relaxM})
action('pinch', [left], {'L': pinch}, {'L': pinchM}, {'L': PIN_FDIR})
action('seat', [left], {'L': seat}, {'L': seatM}, {'L': PIN_FDIR})
print('CHECK wrist L pinch bend %.0f deg' % math.degrees(V(PIN_FDIR).angle(pin.F)))
action('bottle', [left], {'L': wrap}, {})
arm.animation_data.action = None

bpy.ops.wm.save_as_mainfile(filepath=OUT + '/arms.blend')
keep = (arm, anchor, *objs.values())
occluders = [o for o in gun_objs if o.name in bpy.data.objects]
for o in list(bpy.data.objects):
    if o not in keep and not (MODE == 'full' and o in occluders): bpy.data.objects.remove(o, do_unlink=True)
if MODE == 'full':
    # the GLB's bottle is never shown (arms.js makes its own flask) and its UVs landed on top of the glove's: leave it out
    bpy.data.objects.remove(objs.pop('tonic'), do_unlink=True)
    BK.bake([objs['arms']], int(os.environ.get('ARMS_RES', 2048)), OUT, 'arms_',
            contact={'occluders': occluders, 'arm': arm, 'actions': ('relaxed', 'grip'), 'distance': 0.011})
    for o in occluders: bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT + '/arms_baked.blend')
bpy.ops.export_scene.gltf(filepath=OUT + '/arms_raw.glb', export_format='GLB', export_animations=True, export_animation_mode='ACTIONS',
                          export_skins=True, export_yup=True, export_apply=False, export_optimize_animation_size=False,
                          export_force_sampling=True, export_def_bones=False, export_image_format='AUTO')
print('DONE arms')
