"""The Surveyor, third person: UBC (CC0) skeleton + UAL clips, every garment / the head / the hair modelled here.
blender -b -P build_body.py -- <outdir> [draft|full]   -> <outdir>/body_raw.glb (+ body.blend)
UBC T-pose space: +Z up, faces -Y, character-left = +X. grip.json (from build_arms.py) gives the gun hand's finger pose."""
import bpy, json, math, os, re, sys
from mathutils import Vector, Matrix, Quaternion
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import V, Mesh, ss, lerp, table, bezier, emblem, frames_along
import glove
import bake as BK

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; MODE = argv[1] if len(argv) > 1 else 'draft'
os.makedirs(OUT, exist_ok=True)
TOOLS = os.path.dirname(HERE)
HS = 1.13                      # hands are a size up (stylised)
FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb']
RN = {'pelvis': 'hips', 'spine_01': 'spine_001', 'spine_02': 'spine_002', 'spine_03': 'spine_003', 'neck_01': 'neck', 'Head': 'head'}


def rname(n):
    if n in RN: return RN[n]
    if n.endswith('_l'): side, base = 'L', n[:-2]
    elif n.endswith('_r'): side, base = 'R', n[:-2]
    else: return n
    base = {'clavicle': 'shoulder', 'upperarm': 'upper_arm', 'lowerarm': 'forearm', 'calf': 'shin', 'ball': 'toe', 'ball_leaf': 'toe_leaf'}.get(base, base)
    return base + '_' + side


# ------------------------------------------------------------------ skeleton
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=TOOLS + '/rig/ubc/Superhero_Male_FullBody.gltf')
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in list(bpy.data.objects):
    if o is not arm: bpy.data.objects.remove(o, do_unlink=True)
for b in arm.data.bones: b.name = rname(b.name)
arm.name = 'Armature'
# bigger hands: move the finger joints out from the wrist (pure translation keeps bone roll, so the clips stay valid)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for s in 'LR':
    wrist = arm.data.edit_bones['hand_' + s].head.copy()
    glove.WRIST[s] = wrist.copy()
    for eb in arm.data.edit_bones:
        eb.use_connect = False
    for eb in arm.data.edit_bones:
        if eb.name.startswith(tuple(FINGERS)) and eb.name.endswith('_' + s):
            h, t = eb.head.copy(), eb.tail.copy()
            eb.head = wrist + (h - wrist) * HS; eb.tail = wrist + (t - wrist) * HS
bpy.ops.object.mode_set(mode='OBJECT')
glove.SCALE = HS


# ------------------------------------------------------------------ weight fields
def chain(names, stops, x, blends):
    w = {names[0]: 1.0}
    for i in range(1, len(names)):
        k = ss(stops[i - 1] - blends[i - 1], stops[i - 1] + blends[i - 1], x)
        if k <= 0: break
        w = {n: v * (1 - k) for n, v in w.items()}
        w[names[i]] = w.get(names[i], 0) + k
    return w


def spine_w(z):
    return chain(['hips', 'spine_001', 'spine_002', 'spine_003', 'neck'], [1.072, 1.178, 1.311, 1.53], z, [0.05, 0.05, 0.06, 0.03])


def torso_w(p):
    w = spine_w(p.z)
    s = 'L' if p.x > 0 else 'R'
    k = ss(0.09, 0.22, abs(p.x)) * ss(1.34, 1.45, p.z)
    u = ss(0.17, 0.26, abs(p.x)) * ss(1.34, 1.42, p.z)
    if k > 0:
        w = {n: v * (1 - k) for n, v in w.items()}
        w['shoulder_' + s] = k * (1 - u * 0.8); w['upper_arm_' + s] = k * u * 0.8
    return w


def arm_w(side, x):
    x = abs(x)
    w = chain(['spine_003', 'shoulder_' + side, 'upper_arm_' + side, 'forearm_' + side, 'hand_' + side], [0.135, 0.225, 0.463, 0.708], x, [0.035, 0.05, 0.05, 0.012])
    return w


def leg_w(p, side=None):
    s = side or ('L' if p.x > 0 else 'R')
    w = chain(['foot_' + s, 'shin_' + s, 'thigh_' + s], [0.105, 0.542], p.z, [0.035, 0.06])
    k = ss(0.84, 1.0, p.z)
    if k > 0:
        w = {n: v * (1 - k) for n, v in w.items()}; w['hips'] = w.get('hips', 0) + k
    return w


HEAD = {'head': 1.0}


def srect(cx, cy, z, hx, hf, hb, n, p=2.4):
    """horizontal superellipse ring; hf = depth to the front (-y), hb = to the back. angle 0 = +x, 90 = front"""
    out = []
    for j in range(n):
        a = 2 * math.pi * j / n
        c, s = math.cos(a), math.sin(a)
        k = (abs(c) ** p + abs(s) ** p) ** (-1 / p)
        out.append(V((cx + hx * c * k, cy - (hf if s > 0 else hb) * s * k, z)))
    return out


# ------------------------------------------------------------------ JACKET
#            z      cy     hx     front  back
TORSO = [(0.968, 0.014, 0.150, 0.110, 0.120), (0.995, 0.014, 0.151, 0.112, 0.120), (1.000, 0.012, 0.170, 0.134, 0.140),
         (1.035, 0.008, 0.188, 0.150, 0.152), (1.085, 0.004, 0.182, 0.144, 0.142), (1.14, 0.002, 0.172, 0.138, 0.134),
         (1.20, 0.004, 0.177, 0.143, 0.137), (1.27, 0.010, 0.190, 0.157, 0.150), (1.33, 0.016, 0.205, 0.164, 0.160),
         (1.39, 0.022, 0.224, 0.160, 0.160), (1.445, 0.030, 0.228, 0.140, 0.143), (1.485, 0.034, 0.204, 0.118, 0.121),
         (1.515, 0.036, 0.145, 0.094, 0.099), (1.535, 0.036, 0.082, 0.072, 0.074)]


def torso_ring(z, lift=0.0, n=48):
    cy, hx, hf, hb = table(z, TORSO)
    fold = 0.0032 * math.sin(z * 120) * math.exp(-((z - 1.06) / 0.06) ** 2)
    return srect(0, cy, z, hx + lift + fold, hf + lift + fold, hb + lift + fold, n)


def torso_pt(ang_deg, z, lift=0.0):
    cy, hx, hf, hb = table(z, TORSO)
    a = math.radians(ang_deg); c, s = math.cos(a), math.sin(a); p = 2.4
    k = (abs(c) ** p + abs(s) ** p) ** (-1 / p)
    return V(((hx + lift) * c * k, cy - ((hf if s > 0 else hb) + lift) * s * k, z))


body = Mesh()
zs = [0.968, 0.980, 0.995, 1.000, 1.012, 1.035, 1.06, 1.085, 1.11, 1.14, 1.17, 1.20, 1.235, 1.27, 1.30, 1.33, 1.36, 1.39, 1.418, 1.445, 1.468, 1.485, 1.515, 1.535]
N = 48
rings = [torso_ring(z, n=N) for z in zs]


def torso_mat(i, j):
    if zs[i] < 0.999: return 'rib'
    a = (j + 0.5) * 360 / N
    side = min(abs(a - 0), abs(a - 360), abs(a - 180))
    if side < 28 or (zs[i] >= 1.39 and abs(a - 90) > 40 and abs(a - 270) > 45): return 'gloss'
    return 'matte'


body.loft(rings, lambda i, j, p: torso_w(p), torso_mat, True, 'dark', None)


def line(pts, r, mat, wfn=torso_w, sides=5, caps=True):
    body.tube(pts, r, lambda p: wfn(p), mat, sides=sides, caps=caps)


# seams, hem piping
for a in (28, 152, 208, 332):
    line([torso_pt(a, z, 0.001) for z in zs[3:-6]], 0.0026, 'dark')
line([torso_pt(a, 0.999, 0.002) for a in range(0, 361, 9)], 0.0032, 'dark', sides=4, caps=False)
line([torso_pt(a, 1.39, 0.001) for a in range(215, 326, 8)], 0.0026, 'dark', sides=4)
# front zip: placket, teeth, pull, lime edge
for x in (-0.011, 0.011):
    line([torso_pt(90 + x * 400, z, 0.002) for z in zs[1:-1]], 0.0042, 'dark')
line([torso_pt(90, z, 0.0035) for z in zs[1:-1]], 0.0022, 'metal', sides=4)
line([torso_pt(84, z, 0.003) for z in zs[3:-2]], 0.0016, 'glow', sides=4)
pz = 1.375
body.box(torso_pt(90, pz, 0.010), V((0.006, 0, 0)), V((0, 0.003, 0)), V((0, 0, 0.013)), torso_w(V((0, 0, pz))), 'metal', p=4)
body.box(torso_pt(90, pz - 0.024, 0.011), V((0.005, 0, 0)), V((0, 0.002, 0)), V((0, 0, 0.009)), torso_w(V((0, 0, pz))), 'glow', p=3)
# chest pockets with slanted zips
for sx in (1, -1):
    a0 = 90 - sx * 17
    line([torso_pt(a0 - sx * k * 2.6, 1.245 + k * 0.012, 0.003) for k in range(6)], 0.0040, 'dark')
    line([torso_pt(a0 - sx * k * 2.6, 1.245 + k * 0.012, 0.006) for k in range(6)], 0.0016, 'metal', sides=4)
    p0 = torso_pt(a0, 1.242, 0.008)
    body.box(p0 + V((0, -0.002, -0.012)), V((0.0035, 0, 0)), V((0, 0.0018, 0)), V((0, 0, 0.010)), torso_w(p0), 'glow', p=3)
    # waist welt pockets
    line([torso_pt(90 - sx * (30 - k), 1.05 + k * 0.009, 0.004) for k in range(0, 9)], 0.0036, 'dark')
# light dots along the seams
for a, z in [(28, 1.08), (28, 1.13), (28, 1.18), (152, 1.08), (152, 1.13), (152, 1.18), (208, 1.10), (332, 1.10), (208, 1.15), (332, 1.15), (62, 1.43), (118, 1.43)]:
    p = torso_pt(a, z, 0.0035)
    o = (p - V((0, table(z, TORSO)[0], z))).normalized(); t = V((0, 0, 1)); e = o.cross(t).normalized()
    body.box(p, e * 0.0045, t * 0.0045, o * 0.002, torso_w(p), 'glow', p=2.2, seg=8, rows=(-1, 0, 1))
# patch on the left chest: the cat, small
emblem(body, torso_pt(62, 1.35, 0.002), (1, 0.6, 0), (0, 0, 1), (0.5, -1, 0), 0.022, torso_w(V((0.1, 0, 1.35))), None, 0.002)
# the big glowing cat on the back
def snap_back(p):
    cy, hx, hf, hb = table(p.z, TORSO)
    k = max(0.0, 1 - min(1, abs(p.x / hx)) ** 2.4) ** (1 / 2.4)
    return V((p.x, cy + hb * k, p.z))


emblem(body, (0, 0.18, 1.30), (-1, 0, 0), (0, 0, 1), (0, 1, 0), 0.080, {'spine_002': 0.5, 'spine_003': 0.5}, snap_back, 0.003)

# high collar: two walls, open at the front, lime edge
CN = 40
def collar_ring(z, r, dip):
    out = []
    for j in range(CN + 1):
        a = math.radians(lerp(116, 424, j / CN))
        front = max(0, math.sin(a)) ** 2
        out.append(V((r * 1.04 * math.cos(a), 0.030 - (r + 0.006 * front) * math.sin(a), z - dip * front)))
    return out


walls = [collar_ring(1.500, 0.096, 0.0), collar_ring(1.545, 0.090, 0.008), collar_ring(1.590, 0.094, 0.020), collar_ring(1.622, 0.102, 0.034),
         collar_ring(1.622, 0.093, 0.034), collar_ring(1.585, 0.084, 0.020), collar_ring(1.540, 0.078, 0.006), collar_ring(1.505, 0.070, 0.0)]
def collar_w(p):
    k = ss(1.51, 1.62, p.z)
    return {'spine_003': 1 - 0.65 * k, 'neck': 0.65 * k}


body.loft(walls, lambda i, j, p: collar_w(p), lambda i, j: ('rib' if i >= 4 else ('gloss' if i == 2 else 'matte')), False)
line(collar_ring(1.623, 0.0975, 0.034), 0.0042, 'glow', collar_w, sides=5)
line(collar_ring(1.546, 0.0925, 0.008), 0.0024, 'dark', collar_w, sides=4)

# ------------------------------------------------------------------ SLEEVES + GLOVES
for s in 'LR':
    W = glove.WRIST[s]
    sx = 1 if s == 'L' else -1
    path = [W, V((sx * 0.60, 0.069, 1.456)), V((sx * 0.463, 0.072, 1.456)), V((sx * 0.30, 0.067, 1.455)), V((sx * 0.20, 0.058, 1.447)), V((sx * 0.135, 0.045, 1.425))]
    sl = glove.build_sleeve(s, path, lambda p, d: arm_w(s, p.x), detail=0.5, up=(0, 0, 1),
                            radii=[(0.0, 0.035), (0.02, 0.040), (0.066, 0.042), (0.074, 0.056), (0.12, 0.068), (0.19, 0.056), (0.25, 0.064), (0.34, 0.068), (0.44, 0.076), (0.52, 0.082), (9, 0.070)])
    body.merge(sl)
    for k, x0 in enumerate((0.335, 0.362)):
        ring_ = [V((sx * (x0 + 0.026 * (1 - abs(math.sin(a)))), 0.069 + math.cos(a) * 0.071, 1.456 + math.sin(a) * 0.072)) for a in [j / 24 * 6.2832 for j in range(25)]]
        body.tube(ring_[0:13], 0.0050 - 0.0015 * k, lambda p, s=s: arm_w(s, p.x), 'glow', sides=5, caps=False)
    body.merge(glove.build_glove(s, detail=0.5))

# ------------------------------------------------------------------ TROUSERS
pelvis = [srect(0, 0.022, z, hx, hf, hb, 36, 2.6) for z, hx, hf, hb in
          ((0.862, 0.095, 0.060, 0.090), (0.885, 0.140, 0.084, 0.122), (0.93, 0.156, 0.094, 0.126), (0.975, 0.142, 0.098, 0.106), (1.01, 0.136, 0.096, 0.100))]
body.loft(pelvis, lambda i, j, p: leg_w(p) if p.z < 0.93 else {'hips': 1}, 'trouser', True, 'trouser', None)
LEG = [(0.170, 0.114, 0.068, 0.064), (0.200, 0.114, 0.072, 0.070), (0.235, 0.113, 0.068, 0.062), (0.32, 0.113, 0.058, 0.055), (0.43, 0.112, 0.052, 0.058),
       (0.50, 0.111, 0.043, 0.060), (0.542, 0.110, 0.038, 0.062), (0.59, 0.108, 0.040, 0.064), (0.70, 0.104, 0.038, 0.072),
       (0.82, 0.099, 0.032, 0.084), (0.90, 0.090, 0.026, 0.088), (0.95, 0.078, 0.024, 0.080)]
for s in 'LR':
    sx = 1 if s == 'L' else -1
    lz = [0.17, 0.185, 0.20, 0.218, 0.235, 0.27, 0.32, 0.38, 0.43, 0.47, 0.50, 0.52, 0.542, 0.565, 0.59, 0.64, 0.70, 0.76, 0.82, 0.87, 0.92, 0.95]
    rr = []
    for z in lz:
        x, y, r = table(z, LEG)
        r += 0.0045 * math.sin(z * 135) * math.exp(-((z - 0.225) / 0.06) ** 2) + 0.0035 * math.sin(z * 120) * math.exp(-((z - 0.53) / 0.06) ** 2)
        r *= 1.07 + 0.09 * math.exp(-((z - 0.72) / 0.20) ** 2) + 0.05 * math.exp(-((z - 0.34) / 0.10) ** 2)
        rr.append(srect(sx * x, y, z, r * 0.96, r, r, 22, 2.2))
    body.loft(rr, lambda i, j, p: leg_w(p, s), 'trouser', True, None, None)
    lw = lambda p: leg_w(p, s)
    for dx, dy in ((1, 0), (-1, 0)):
        line([V((sx * table(z, LEG)[0] + sx * dx * table(z, LEG)[2] * 0.965, table(z, LEG)[1], z)) for z in lz[2:]], 0.0024, 'dark', lw, sides=4)
    # cargo pocket on the outer thigh, lime tab; knee panel
    x, y, r = table(0.67, LEG)
    c = V((sx * (x + r * 0.95), y - 0.004, 0.665))
    body.box(c, V((sx * 0.018, 0, 0)), V((0, 0.050, 0)), V((0, 0, 0.075)), lw, 'trouser', p=5, seg=16)
    body.box(c + V((sx * 0.012, 0, 0.062)), V((sx * 0.012, 0, 0)), V((0, 0.056, 0)), V((0, 0, 0.020)), lw, 'gloss', p=5, seg=16)
    body.box(c + V((sx * 0.024, -0.02, 0.040)), V((sx * 0.003, 0, 0)), V((0, 0.006, 0)), V((0, 0, 0.014)), lw, 'glow', p=3)
    x, y, r = table(0.542, LEG)
    body.box(V((sx * x, y - r * 0.93, 0.548)), V((0.040, 0, 0)), V((0, 0.012, 0)), V((0, 0, 0.055)), lw, 'gloss', p=4, seg=16)
    line([V((sx * (x - 0.032), y - r - 0.011, 0.59)), V((sx * x, y - r - 0.013, 0.595)), V((sx * (x + 0.032), y - r - 0.011, 0.59))], 0.0018, 'glow', lw, sides=4)
# thigh strap on the right
x, y, r = table(0.73, LEG)
line([V((-x + (r + 0.006) * math.cos(a / 24 * 6.2832), y + (r + 0.006) * math.sin(a / 24 * 6.2832), 0.735)) for a in range(25)], 0.008, 'pad', lambda p: leg_w(p, 'R'), sides=5, caps=False)

# ------------------------------------------------------------------ BELT + compass
belt = [srect(0, 0.020, z, hx, hf, hb, 40, 2.6) for z, hx, hf, hb in ((0.932, 0.160, 0.102, 0.124), (0.938, 0.166, 0.110, 0.130), (0.966, 0.160, 0.110, 0.122), (0.972, 0.150, 0.102, 0.112))]
body.loft(belt, {'hips': 1}, 'pad', True, None, None)
hw = {'hips': 1}
body.box((0, -0.096, 0.952), V((0.024, 0, 0)), V((0, 0.006, 0)), V((0, 0, 0.018)), hw, 'metal', p=5)
body.box((0, -0.104, 0.952), V((0.012, 0, 0)), V((0, 0.002, 0)), V((0, 0, 0.007)), hw, 'glow', p=5)
cc = V((0.098, -0.092, 0.918)); cn = V((0.45, -1, 0)).normalized(); ce = V((0, 0, 1)); cr_ = cn.cross(ce).normalized()
def disc(centre, rad, depth, mat):
    body.loft([[centre + cn * d + (cr_ * math.cos(2 * math.pi * j / 20) + ce * math.sin(2 * math.pi * j / 20)) * r for j in range(20)]
               for d, r in ((-depth, rad), (depth, rad), (depth * 1.6, rad * 0.86))], hw, mat, True, mat, mat)


disc(cc, 0.030, 0.008, 'brass'); disc(cc + cn * 0.011, 0.023, 0.001, 'eyew')
body.tube([cc + cn * 0.015 - ce * 0.017, cc + cn * 0.015, cc + cn * 0.015 + ce * 0.018], [0.0006, 0.004, 0.0006], hw, 'dark', sides=4)
body.tube([cc + cn * 0.015 + ce * 0.004, cc + cn * 0.016 + ce * 0.019], [0.003, 0.0006], hw, 'glow', sides=4)
line([cc + ce * 0.03, cc + ce * 0.048 - cn * 0.004, V((0.082, -0.093, 0.95))], 0.0032, 'brass', lambda p: hw, sides=5)

# ------------------------------------------------------------------ BOOTS
for s in 'LR':
    sx = 1 if s == 'L' else -1
    cx = sx * 0.114
    def bw(p, s=s):
        if p.z > 0.11: return chain(['foot_' + s, 'shin_' + s], [0.135], p.z, [0.04])
        return chain(['toe_' + s, 'foot_' + s], [-0.072], p.y, [0.025])
    shaft = [srect(cx, cy, z, hx, hf, hb, 24, 2.4) for z, cy, hx, hf, hb in
             ((0.085, 0.066, 0.064, 0.090, 0.070), (0.125, 0.072, 0.063, 0.080, 0.066), (0.17, 0.070, 0.070, 0.074, 0.072), (0.215, 0.068, 0.078, 0.082, 0.078), (0.232, 0.068, 0.080, 0.085, 0.080), (0.232, 0.068, 0.070, 0.074, 0.070), (0.20, 0.068, 0.064, 0.068, 0.064))]
    body.loft(shaft, lambda i, j, p: bw(p), lambda i, j: 'rib' if i >= 4 else 'boot', True, None, None)
    #          y      half width, z bottom, z top
    FOOT = [(0.150, 0.040, 0.045, 0.095), (0.135, 0.062, 0.042, 0.135), (0.085, 0.068, 0.040, 0.150), (0.030, 0.066, 0.040, 0.138),
            (-0.020, 0.068, 0.040, 0.112), (-0.070, 0.074, 0.040, 0.112), (-0.115, 0.076, 0.042, 0.106), (-0.150, 0.068, 0.046, 0.096), (-0.168, 0.046, 0.052, 0.078)]
    def fr(y, hw_, zb, zt, grow=0.0, n=24, flat=3.0):
        out = []
        zc = (zb + zt) / 2; h = (zt - zb) / 2
        for j in range(n):
            a = 2 * math.pi * j / n; c, sn = math.cos(a), math.sin(a)
            p = flat if sn < 0 else 2.3
            k = (abs(c) ** p + abs(sn) ** p) ** (-1 / p)
            out.append(V((cx + (hw_ + grow) * c * k, y, zc + (h + grow) * sn * k)))
        return out
    body.loft([fr(*r) for r in FOOT], lambda i, j, p: bw(p), 'boot', True, 'boot', 'boot')
    SOLE = [(0.152, 0.042, 0.004, 0.044), (0.136, 0.066, 0.000, 0.048), (0.060, 0.070, 0.000, 0.046), (0.000, 0.066, 0.008, 0.046), (-0.060, 0.076, 0.000, 0.046), (-0.125, 0.077, 0.000, 0.048), (-0.156, 0.065, 0.006, 0.052), (-0.170, 0.042, 0.018, 0.054)]
    body.loft([fr(*r, flat=5.0) for r in SOLE], lambda i, j, p: bw(p), lambda i, j: 'dark' if 3 <= j <= 8 else 'sole', True, 'sole', 'sole')
    body.tube([V((cx + (hw_ + 0.001) * math.copysign(1, k), y, 0.028)) for k in (1,) for y, hw_, zb, zt in SOLE], 0.0032, lambda p: bw(p), 'dark', sides=4)
    body.tube([V((cx - (hw_ + 0.001), y, 0.028)) for y, hw_, zb, zt in SOLE], 0.0032, lambda p: bw(p), 'dark', sides=4)
    for i in range(3):       # lace straps
        y = -0.035 - i * 0.030
        zt = table(-y, [(-a[0], a[3]) for a in FOOT])[0]
        body.tube([V((cx - 0.045, y, zt - 0.014)), V((cx - 0.02, y, zt + 0.003)), V((cx + 0.02, y, zt + 0.003)), V((cx + 0.045, y, zt - 0.014))], 0.0045, lambda p: bw(p), 'pad', sides=5)
    ring_ = srect(cx, 0.070, 0.178, 0.074, 0.079, 0.076, 24)
    body.tube(ring_ + ring_[:1], 0.007, lambda p: bw(p), 'pad', sides=5, caps=False)
    body.box((cx + sx * 0.076, 0.06, 0.178), V((sx * 0.006, 0, 0)), V((0, 0.012, 0)), V((0, 0, 0.012)), bw, 'metal', p=5)
    body.box((cx, 0.149, 0.105), V((0.010, 0, 0)), V((0, 0.006, 0)), V((0, 0, 0.028)), bw, 'glow', p=4)

# ------------------------------------------------------------------ MAP TUBE + strap
A, B = V((-0.205, 0.178, 1.030)), V((0.200, 0.178, 1.092))
ax = (B - A).normalized(); L = (B - A).length
tw = {'spine_001': 0.6, 'hips': 0.4}
def cyl(prof, mat_fn, n=18):
    e1 = ax.orthogonal().normalized(); e2 = ax.cross(e1)
    body.loft([[A + ax * t + (e1 * math.cos(2 * math.pi * j / n) + e2 * math.sin(2 * math.pi * j / n)) * r for j in range(n)] for t, r in prof], tw, mat_fn, True, 'brass', 'brass')


cyl([(0.0, 0.036), (0.012, 0.045), (0.07, 0.045), (0.072, 0.040), (L - 0.09, 0.040), (L - 0.088, 0.046), (L - 0.02, 0.046), (L, 0.040), (L + 0.02, 0.018)],
    lambda i, j: {0: 'brass', 1: 'brass', 2: 'dark', 3: 'tube', 4: 'dark', 5: 'brass', 6: 'brass', 7: 'glass'}[i])
for t in (0.16, L - 0.17):
    cyl([(t, 0.0415), (t + 0.004, 0.044), (t + 0.02, 0.044), (t + 0.024, 0.0415)], lambda i, j: 'pad')
cyl([(L * 0.5, 0.0412), (L * 0.5 + 0.012, 0.0412)], lambda i, j: 'glow')
# strap over the left shoulder, across the chest to the right hip
pts = [torso_pt(a, z, 0.010) for a, z in ((250, 1.47), (300, 1.50))]
front = [torso_pt(lerp(52, 138, t), lerp(1.47, 1.06, t), 0.011) for t in [i / 10 for i in range(11)]]
strap = [V((0.10, 0.15, 1.45)), V((0.125, 0.10, 1.525)), V((0.12, 0.0, 1.53)), *front, torso_pt(168, 1.055, 0.011), torso_pt(205, 1.07, 0.011), torso_pt(240, 1.09, 0.012)]
body.tube(strap, 0.017, lambda p: torso_w(p), 'pad', sides=8, flat=0.28, up=(0, -1, 0))
m_ = front[4]
body.box(m_ + V((0, -0.009, 0)), V((0.019, 0, 0.014)), V((0, 0.005, 0)), V((-0.012, 0, 0.017)), torso_w(m_), 'metal', p=5)

# ------------------------------------------------------------------ HEAD (old)
# Superseded by build_head.py (called at the end). The old geometry is still built so the approved body bakes into the same atlas;
# `build_head.py splice` cuts it out of the finished glb.
#            z      cy     hx     front  back
SKULL = [(1.578, -0.052, 0.016, 0.022, 0.016), (1.588, -0.028, 0.038, 0.058, 0.040), (1.605, -0.008, 0.056, 0.084, 0.062), (1.632, 0.004, 0.070, 0.096, 0.082),
         (1.662, 0.010, 0.081, 0.099, 0.102), (1.695, 0.012, 0.086, 0.098, 0.112), (1.728, 0.012, 0.086, 0.098, 0.114), (1.758, 0.014, 0.078, 0.086, 0.106),
         (1.783, 0.016, 0.060, 0.064, 0.086), (1.798, 0.018, 0.034, 0.036, 0.055)]


def face_y(x, z):
    cy, hx, hf, hb = table(z, SKULL)
    k = max(0.0, 1 - min(0.98, abs(x / hx)) ** 2.3) ** (1 / 2.3)
    return cy - hf * k


head = [srect(0, cy, z, hx, hf, hb, 40, 2.3) for z, cy, hx, hf, hb in SKULL]
body.loft(head, HEAD, 'skin', True, 'skin', 'skin')
neck = [srect(0, cy, z, r, r, r, 18, 2.1) for z, cy, r in ((1.475, 0.042, 0.066), (1.52, 0.034, 0.050), (1.575, 0.024, 0.045), (1.63, 0.020, 0.046))]
body.loft(neck, lambda i, j, p: chain(['spine_003', 'neck', 'head'], [1.525, 1.60], p.z, [0.02, 0.025]), 'skin', True, None, None)


def on_face(x, z, lift):
    return V((x, face_y(x, z) - lift, z))


def patch(outline, centre, mat, lift, w=HEAD):
    """flat decal following the face: outline = [(x, z)]"""
    cx, cz = centre
    loops = [[on_face(cx + (x - cx) * k, cz + (z - cz) * k, lift) for x, z in outline] for k in (1.0, 0.66, 0.33)]
    body.loft(loops, w, mat, True, None, None)
    ids = [body.vert(p, w) for p in loops[-1]]; ci = body.vert(on_face(cx, cz, lift), w)
    for j in range(len(ids)): body.face((ids[j], ids[(j + 1) % len(ids)], ci), mat)


for sx in (1, -1):
    ex, ez = sx * 0.035, 1.679
    # almond eye: outer corner higher, heavy upper lid
    eye = [(ex + sx * x, ez + z) for x, z in ((-0.022, -0.003), (-0.012, 0.009), (0.004, 0.012), (0.019, 0.010), (0.025, 0.006), (0.017, -0.007), (0.002, -0.011), (-0.014, -0.009))]
    patch(eye, (ex, ez), 'eyew', 0.0016)
    iris = [(ex - sx * 0.001 + 0.0104 * math.cos(a / 16 * 6.2832), ez - 0.0003 + 0.0110 * math.sin(a / 16 * 6.2832)) for a in range(16)]
    patch(iris, (ex, ez), 'iris', 0.0026)
    pup = [(ex - sx * 0.001 + 0.0034 * math.cos(a / 10 * 6.2832), ez + 0.0050 * math.sin(a / 10 * 6.2832)) for a in range(10)]
    patch(pup, (ex - sx * 0.001, ez), 'dark', 0.0033)
    patch([(ex - sx * 0.004 + 0.0022 * math.cos(a / 8 * 6.2832), ez + 0.0045 + 0.0022 * math.sin(a / 8 * 6.2832)) for a in range(8)], (ex - sx * 0.004, ez + 0.0045), 'eyew', 0.0042)
    lid = [on_face(x, z + 0.0008, 0.0035) for x, z in eye[:5]] + [on_face(ex + sx * 0.031, ez + 0.010, 0.002)]
    body.tube(lid, [0.0016, 0.0028, 0.0033, 0.0033, 0.0028, 0.0008], HEAD, 'dark', sides=5)
    body.tube([on_face(x, z - 0.0006, 0.002) for x, z in eye[5:]], 0.0009, HEAD, 'dark', sides=4)
    brow = [on_face(sx * x, z, 0.004) for x, z in ((0.012, 1.696), (0.034, 1.7055 + (0.002 if sx < 0 else 0)), (0.064, 1.706))]
    body.tube(brow, [0.0042, 0.0038, 0.0012], HEAD, 'hair', sides=5)
    # ears
    body.box((sx * 0.0855, 0.020, 1.668), V((sx * 0.010, 0.003, 0)), V((0, 0.017, 0)), V((0, 0.003, 0.027)), HEAD, 'skin', p=2.4, seg=14)
body.tube([V((0.0975, 0.019, 1.644)) + V((0, math.cos(a / 12 * 6.2832) * 0.008, math.sin(a / 12 * 6.2832) * 0.008)) for a in range(13)], 0.0018, HEAD, 'metal', sides=5, caps=False)
# nose: small wedge
body.tube([on_face(0, 1.666, -0.004), on_face(0, 1.650, 0.0035), on_face(0, 1.643, 0.0062), on_face(0, 1.639, -0.002)], [0.0035, 0.0052, 0.0046, 0.0028], HEAD, 'skin', sides=8)
# smirk: rises toward his left
mouth = [on_face(-0.021, 1.6125, 0.0012), on_face(-0.008, 1.6095, 0.0018), on_face(0.008, 1.6105, 0.0018), on_face(0.020, 1.6155, 0.0014), on_face(0.027, 1.6215, 0.0008)]
body.tube(mouth, [0.0007, 0.0019, 0.0020, 0.0016, 0.0005], HEAD, 'lip', sides=5)

# ------------------------------------------------------------------ HAIR: chunky tapered locks over a cap
cap = []
for z, cy, hx, hf, hb in SKULL[3:]:
    ring = []
    for j in range(40):
        a = 2 * math.pi * j / 40; c, sn = math.cos(a), math.sin(a)
        p = 2.3; k = (abs(c) ** p + abs(sn) ** p) ** (-1 / p)
        low = z < 1.735 and sn > 0.52         # only the face stays open below the hairline
        low = low or (z < 1.66 and sn > -0.2)
        g = -0.006 if low else 0.009
        ring.append(V(((hx + g) * c * k, cy - ((hf + g) if sn > 0 else (hb + g)) * sn * k, z + (0.006 if z > 1.75 else 0))))
    cap.append(ring)
body.loft(cap, HEAD, 'hair', True, None, 'hair')


def lock(p0, p1, p2, p3, w, mat='hair', t=0.45, n=9, sides=8):
    """a clump: flattened tube along a bezier, fat near the root, sharp tip"""
    path = bezier(p0, p1, p2, p3, n)
    rad = [w * (0.55 + 0.9 * math.sin(math.pi * min(1, (i / (n - 1)) * 0.85 + 0.12))) * (1 - (i / (n - 1)) ** 3) + 0.0006 for i in range(n)]
    out = (path[n // 2] - V((0, 0.012, 1.69))).normalized()
    body.tube(path, rad, HEAD, mat, sides=sides, flat=t, up=out)


# bangs: sweep across the forehead toward his right, one heavy lock across the right eye
lock((0.050, -0.040, 1.800), (0.065, -0.110, 1.790), (0.062, -0.112, 1.735), (0.074, -0.082, 1.700), 0.019)
lock((0.030, -0.030, 1.815), (0.030, -0.130, 1.800), (-0.010, -0.125, 1.735), (-0.030, -0.108, 1.697), 0.024)
lock((0.012, -0.020, 1.820), (-0.020, -0.130, 1.805), (-0.050, -0.122, 1.720), (-0.052, -0.100, 1.655), 0.023)
lock((-0.015, -0.030, 1.815), (-0.060, -0.115, 1.800), (-0.085, -0.095, 1.720), (-0.080, -0.072, 1.660), 0.021)
lock((0.020, -0.050, 1.805), (0.010, -0.122, 1.780), (0.018, -0.115, 1.745), (0.008, -0.108, 1.715), 0.013)
lock((0.040, -0.035, 1.805), (0.085, -0.090, 1.800), (0.095, -0.070, 1.740), (0.098, -0.045, 1.665), 0.017)
# thin lime streak on top
lock((0.025, -0.015, 1.832), (0.000, -0.120, 1.832), (-0.050, -0.135, 1.765), (-0.070, -0.108, 1.712), 0.0095, 'hairlime', 0.5)
# crown swoop + cowlick
lock((-0.030, 0.030, 1.800), (0.020, -0.040, 1.875), (0.075, -0.055, 1.840), (0.112, -0.040, 1.775), 0.028)
lock((0.020, 0.050, 1.800), (-0.040, 0.000, 1.870), (-0.095, -0.020, 1.835), (-0.118, -0.010, 1.760), 0.028)
lock((0.000, 0.070, 1.800), (0.000, 0.030, 1.868), (0.045, 0.000, 1.872), (0.060, -0.020, 1.845), 0.017)
lock((-0.005, 0.045, 1.815), (-0.020, 0.010, 1.885), (-0.030, -0.020, 1.880), (-0.058, -0.028, 1.862), 0.0085)
# sides
for sx in (1, -1):
    lock((sx * 0.055, -0.010, 1.805), (sx * 0.125, -0.040, 1.770), (sx * 0.112, -0.055, 1.700), (sx * 0.090, -0.068, 1.625), 0.021)
    lock((sx * 0.060, 0.030, 1.795), (sx * 0.135, 0.030, 1.760), (sx * 0.118, 0.010, 1.690), (sx * 0.128, -0.005, 1.640), 0.024)
    lock((sx * 0.055, 0.060, 1.790), (sx * 0.130, 0.090, 1.750), (sx * 0.112, 0.092, 1.680), (sx * 0.138, 0.095, 1.625), 0.027)
    lock((sx * 0.068, -0.025, 1.720), (sx * 0.102, -0.045, 1.690), (sx * 0.095, -0.050, 1.640), (sx * 0.078, -0.064, 1.585), 0.0105, 'hairlime', 0.5)
    lock((sx * 0.075, 0.045, 1.700), (sx * 0.110, 0.055, 1.660), (sx * 0.095, 0.060, 1.620), (sx * 0.122, 0.070, 1.582), 0.015, 'hairlime', 0.5)
for sx in (1, -1):
    lock((sx * 0.050, 0.005, 1.800), (sx * 0.130, -0.010, 1.775), (sx * 0.115, -0.020, 1.710), (sx * 0.112, -0.040, 1.655), 0.026)
    lock((sx * 0.070, 0.040, 1.750), (sx * 0.128, 0.060, 1.710), (sx * 0.100, 0.055, 1.650), (sx * 0.125, 0.040, 1.600), 0.024)
# back: two rows of locks flicking out
for i, x in enumerate((-0.068, -0.030, 0.008, 0.048, 0.078)):
    j = 0.012 * (i % 2)
    lock((x * 0.5, 0.050, 1.815), (x * 1.2, 0.170 + j, 1.790), (x * 1.5, 0.165, 1.700), (x * 1.75, 0.150 + j, 1.645 - j), 0.029)
for i, x in enumerate((-0.060, -0.022, 0.018, 0.056)):
    j = 0.014 * (i % 2)
    lock((x * 0.7, 0.095, 1.735), (x * 1.1, 0.150, 1.680), (x * 1.2, 0.115, 1.640), (x * 1.6, 0.138 + j, 1.585 - j), 0.024)
for x in (-0.050, -0.016, 0.018, 0.052):
    lock((x * 0.7, 0.085, 1.680), (x, 0.118, 1.640), (x * 1.05, 0.094, 1.605), (x * 1.55, 0.118, 1.560), 0.015, 'hairlime', 0.5)

# stylised: the head and hair a size up
pivot = V((0, 0.02, 1.575))
body.v = [pivot + (p - pivot) * 1.09 if w.get('head', 0) > 0.99 else p for p, w in zip(body.v, body.w)]
ob = body.to_object('surveyor_mesh', arm, sharp=48)
print('TRIS body', sum(len(p.vertices) - 2 for p in ob.data.polygons))

# ------------------------------------------------------------------ the gun sits where the first-person fit put it
def gun_in_hand():
    fr = glove.frame('R')
    F = V((-0.12, 0.96, -0.25)).normalized(); T = V((0, 0.25, 0.968)); T = (T - F * T.dot(F)).normalized(); D = F.cross(T)
    K = V((0.0405, 0.012, -0.041))
    src = Matrix.Translation(fr @ (V((0.113, 0.004, -0.004)) * HS)) @ fr.to_3x3().to_4x4()
    dst = Matrix(((F.x, T.x, D.x, K.x), (F.y, T.y, D.y, K.y), (F.z, T.z, D.z, K.z), (0, 0, 0, 1)))
    return (dst @ src.inverted()).inverted()


grip = bpy.data.objects.new('grip_R', None); bpy.context.scene.collection.objects.link(grip)
grip.parent = arm; grip.parent_type = 'BONE'; grip.parent_bone = 'hand_R'
bpy.context.view_layer.update()
grip.matrix_world = gun_in_hand()
GRIPQ = {}
if os.path.exists(OUT + '/grip.json'):
    GRIPQ = {f: [Quaternion(q) for q in v] for f, v in json.load(open(OUT + '/grip.json')).items()}

# ------------------------------------------------------------------ clips: global-rotation-delta retarget from the UAL rig (both T-pose)
KEEP = ['Idle_Loop', 'Idle_Torch_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop',
        'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Pistol_Idle_Loop', 'Pistol_Aim_Down', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Shoot',
        'Pistol_Reload', 'Hit_Chest', 'Hit_Head', 'Death01', 'Roll', 'Interact', 'PickUp_Table', 'A_TPose']
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=TOOLS + '/rig/out/ual.glb')
src = [o for o in bpy.data.objects if o.type == 'ARMATURE' and o not in before][0]
srcmesh = [o for o in bpy.data.objects if o not in before and o is not src]


def sname(t):
    if t == 'root': return 'root'
    t = re.sub(r'_(\d\d\d)$', r'.\1', t)
    t = re.sub(r'_([LR])$', r'.\1', t)
    return 'DEF-' + t


MAPPED = ['root', 'hips', 'spine_001', 'spine_002', 'spine_003', 'neck', 'head'] + [b + '_' + s for s in 'LR' for b in ('shoulder', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot', 'toe')]
order = [b.name for b in arm.data.bones]
MAPPED = sorted([n for n in MAPPED if n in arm.data.bones and sname(n) in src.data.bones], key=order.index)
PAR = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
Rt = {n: arm.data.bones[n].matrix_local.to_3x3().to_quaternion() for n in order}
Rs = {n: src.data.bones[sname(n)].matrix_local.to_3x3().to_quaternion() for n in MAPPED}
HIPS_SCALE = arm.data.bones['hips'].head_local.z / src.data.bones[sname('hips')].head_local.z

# finger pose: right hand from the first-person grip, left hand relaxed
fing = {}
for s in 'LR':
    for f in FINGERS:
        J = [arm.data.bones[f'{f}_0{i}_{s}'].head_local for i in (1, 2, 3)]
        d = (J[1] - J[0]).normalized()
        pd = V((0, 0, -1)) if f != 'thumb' else V((0, 0.85, -0.55)).normalized()
        axis = d.cross(pd).normalized()
        for i, a in enumerate((0.28, 0.42, 0.30) if f != 'thumb' else (0.08, 0.18, 0.12)):
            n = f'{f}_0{i + 1}_{s}'
            D = Quaternion(axis, a)
            if s == 'R' and f in GRIPQ: D = GRIPQ[f][i]
            fing[n] = Rt[n].inverted() @ D @ Rt[n]

arm.animation_data_create()
if not src.animation_data: src.animation_data_create()
scn = bpy.context.scene
newacts = []
for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'
srcacts = {a.name: a for a in bpy.data.actions}
for name in KEEP:
    act = srcacts.get(name)
    if not act: print('WARN missing clip', name); continue
    act.name = 'src_' + name
    src.animation_data.action = act
    if getattr(act, 'slots', None): src.animation_data.action_slot = act.slots[0]
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    out = bpy.data.actions.new(name); out.use_fake_user = True; arm.animation_data.action = out
    for f in range(f0, f1 + 1):
        scn.frame_set(f); bpy.context.view_layer.update()
        D = {n: src.pose.bones[sname(n)].matrix.to_3x3().to_quaternion() @ Rs[n].inverted() for n in MAPPED}
        for n in MAPPED:
            par = PAR.get(n); Dp = D[par] if par in D else Quaternion()
            pb = arm.pose.bones[n]; pb.rotation_quaternion = Rt[n].inverted() @ Dp.inverted() @ D[n] @ Rt[n]
            pb.keyframe_insert('rotation_quaternion', frame=f - f0 + 1)
            if n in ('hips', 'root'):
                disp = Rs[n] @ src.pose.bones[sname(n)].location
                pb.location = (Rt[n].inverted() @ disp) * (HIPS_SCALE if n == 'hips' else 1.0); pb.keyframe_insert('location', frame=f - f0 + 1)
        for fn, q in fing.items():
            pb = arm.pose.bones[fn]; pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=1); pb.keyframe_insert('rotation_quaternion', frame=f1 - f0 + 1)
    newacts.append(out)
print('CHECK clips', len(newacts))
for o in [src] + srcmesh: bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a not in newacts: bpy.data.actions.remove(a)
arm.animation_data.action = None
for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
scn.frame_set(1)

bpy.ops.wm.save_as_mainfile(filepath=OUT + '/body.blend')
if MODE == 'full':
    BK.bake([ob], 2048, OUT, 'body_')
    bpy.ops.wm.save_as_mainfile(filepath=OUT + '/body_baked.blend')
bpy.ops.export_scene.gltf(filepath=OUT + '/body_raw.glb', export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True,
                          export_apply=False, export_yup=True, export_optimize_animation_size=True, export_def_bones=False, export_image_format='AUTO')
import build_head
build_head.main(OUT)      # head_raw.glb (face textures: paint_head.py -> head_tex/); then: build_head.py splice <body.glb> <head_raw.glb> <out.glb>
print('DONE body')
