"""Poses and clips for the Noonwife: analytic IK in Python, every bone solved in armature space. 30 fps.
Clips are in place; the game drives the walk phase from metres travelled (STRIDE per cycle) and turns the group."""
import math
from mathutils import Vector as V, Matrix, Quaternion
import build as B

FPS = 30
STRIDE, CYCLE, DUTY = 1.8, 1.5, 0.60        # metres per cycle, seconds, share of the cycle a foot is down -> 1.2 m/s, the watched speed in wheat
TURN_T, TURN_A = 1.6, math.radians(90)
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
smooth = B.smooth


def rot(axis, a):
    return Matrix.Rotation(a, 3, axis)


def frame(d, n):
    d = d.normalized(); n = (n - d * n.dot(d)).normalized()
    return Matrix((d, n, d.cross(n))).transposed()


class Pose:
    def __init__(s, rig):
        s.rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
        s.parent = {b.name: (b.parent.name if b.parent else None) for b in rig.data.bones}
        s.m = {}

    def base(s, n):
        """where the bone would be if it only followed its parent"""
        p = s.parent[n]
        return s.rest[n].copy() if p is None else s.m[p] @ s.rest[p].inverted() @ s.rest[n]

    def put(s, n, R, head=None):
        M = R.to_4x4(); M.translation = s.base(n).translation if head is None else head
        s.m[n] = M

    def fk(s, n, q=None, head=None):
        M = s.base(n)
        R = M.to_3x3()
        s.put(n, R if q is None else q @ R, head if head is not None else M.translation)

    def aim(s, n, d, nrm, n0):
        """point the bone along d; n0 is the rest-space vector that must end up towards nrm"""
        h, t, _ = B.BONES[n]
        D = frame(d, nrm) @ frame(t - h, n0).inverted()
        s.put(n, D @ s.rest[n].to_3x3())

    def ik(s, up, low, target, pole, n0=None):
        a = s.base(up).translation
        h1, t1, _ = B.BONES[up]; h2, t2, _ = B.BONES[low]
        L1, L2 = (t1 - h1).length, (t2 - h2).length
        d = target - a
        dist = min(max(d.length, abs(L1 - L2) + 1e-3), L1 + L2 - 1e-4)
        u = d.normalized()
        p = (pole - u * pole.dot(u)).normalized()
        x = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist)
        mid = a + u * x + p * math.sqrt(max(0, L1 * L1 - x * x))
        end = a + u * dist
        n0 = n0 or (-Y if up.startswith('thigh') else Y)
        s.aim(up, mid - a, p, n0)
        s.aim(low, end - mid, p, n0)
        return end


# rest offsets from the ankle
HEEL = V((0, 0.050, -0.083)); BALL = V((0, -0.180, -0.076))


def foot_at(xy, yaw, pitch, lift=0.0):
    """ankle position for a foot whose flat sole would be at ankle (x, y); pitch>0 toes up (about heel), <0 heel up (about ball)"""
    base = V((xy[0], xy[1], 0.095))
    piv = HEEL if pitch > 0 else BALL
    Rz = rot(Z, yaw)
    pw = base + Rz @ piv
    return pw + Rz @ (rot(X, -pitch) @ (-piv)) + V((0, 0, lift))


def hermite(p0, p1, m0, m1, t):
    t2, t3 = t * t, t * t * t
    return p0 * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + p1 * (-2 * t3 + 3 * t2) + m1 * (t3 - t2)


PITCH_STRIKE, PITCH_OFF = math.radians(11), math.radians(-28)


def walk_foot(u, sx):
    """-> ankle, pitch, toe_flat  (u = this foot's phase, 0 = heel strike)"""
    x = sx * 0.115
    y0 = -STRIDE * DUTY / 2
    if u < DUTY:
        xy = (x, y0 + STRIDE * u)
        pitch = PITCH_STRIKE * (1 - smooth(u / 0.09)) if u < 0.09 else PITCH_OFF * smooth((u - 0.38) / (DUTY - 0.38)) ** 1.3 if u > 0.38 else 0.0
        return foot_at(xy, -sx * 0.06 * 0, pitch), pitch, pitch < 0
    s = (u - DUTY) / (1 - DUTY)
    p0 = foot_at((x, y0 + STRIDE * DUTY), 0, PITCH_OFF)
    p1 = foot_at((x, y0), 0, PITCH_STRIKE)
    m = V((0, STRIDE * (1 - DUTY), 0))
    p = hermite(p0, p1, m + V((0, 0.05, 0.14)), m + V((0, 0, -0.05)), s)
    p.z += 0.025 * math.sin(math.pi * s) ** 2
    pitch = PITCH_OFF + (PITCH_STRIKE - PITCH_OFF) * smooth((s - 0.15) / 0.85) - 0.08 * math.sin(math.pi * min(1, s * 1.6))
    return p, pitch, False


def legs(P, feet):
    """feet: {side: (ankle, pitch, yaw, toe_flat)}"""
    for side, sx in (('L', 1), ('R', -1)):
        ankle, pitch, yaw, flat = feet[side]
        fwd = rot(Z, yaw) @ -Y
        end = P.ik(f'thigh.{side}', f'shin.{side}', ankle, fwd + V((sx * 0.06, 0, 0)))
        Rf = rot(Z, yaw) @ rot(X, -pitch)
        P.put(f'foot.{side}', Rf @ P.rest[f'foot.{side}'].to_3x3(), P.base(f'foot.{side}').translation)
        Rt = rot(Z, yaw) if flat else Rf
        P.put(f'toe.{side}', Rt @ P.rest[f'toe.{side}'].to_3x3(), P.base(f'toe.{side}').translation)


def hand(P, side, R_delta, curls):
    """R_delta rotates the rest hand into the world; curls = {finger: [cumulative joint rotations]}"""
    P.put(f'hand.{side}', R_delta @ P.rest[f'hand.{side}'].to_3x3())
    for fn, Ms in curls.items():
        for j in range(3):
            name = f'{fn}{j + 1}.{side}'
            P.put(name, R_delta @ Ms[j] @ P.rest[name].to_3x3())


def arm(P, side, wrist, pole, R_delta, curls):
    n_hand = R_delta @ B.HAND[side]['t']
    P.ik(f'upper_arm.{side}', f'forearm.{side}', wrist, pole)
    hand(P, side, R_delta, curls)


def hand_frame(side, d_world, t_world):
    H = B.HAND[side]
    return frame(d_world, t_world) @ frame(H['d'], H['t']).inverted()


def staff_hold(P, sc, grip, axis, blade_dir, fingers_dir):
    """right hand on the staff: grip = world point, axis = staff up, blade_dir = long horn"""
    axis = axis.normalized()
    R = hand_frame('R', (fingers_dir - axis * fingers_dir.dot(axis)).normalized(), -axis)
    wrist = grip - R @ (B.GRIP_R - B.HAND['R']['w'])
    arm(P, 'R', wrist, V((-0.55, 0.55, -0.7)), R, B.CURLS['R']['grip'])
    bx = (blade_dir - axis * blade_dir.dot(axis)).normalized()
    D = Matrix((bx, axis.cross(bx), axis)).transposed() @ Matrix((sc['x'], sc['ax'].cross(sc['x']), sc['ax'])).transposed().inverted()
    # follow the hand exactly, even when the arm is at full reach
    real = P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIP_R
    P.put('scythe', D @ P.rest['scythe'].to_3x3(), real)


def loose_arm(P, side, sx, swing, out=0.19, lift=0.0, drag=None):
    """swing: wrist fore/aft (+ back); drag: the hand, which arrives late"""
    drag = swing if drag is None else drag
    sh = P.base(f'upper_arm.{side}').translation
    wrist = sh + V((sx * out, swing - 0.03, -0.945 + lift + abs(swing) * 0.16))
    d = V((sx * 0.06, drag * 1.3 + (drag - swing) * 1.6 - 0.12, -1)).normalized()
    R = hand_frame(side, d, V((sx * 0.30, 1, 0)))
    arm(P, side, wrist, V((sx * 0.35, 1, 0)), R, B.CURLS[side]['loose'])


def torso(P, hips_pos, pelvis_yaw, pelvis_roll, lean, chest_yaw, head_yaw, head_tilt, head_pitch, breathe=0.0,
          chest_roll=0.0, wave=(0, 0, 0)):
    """the head is set in world angles, so it stays on the player whatever the body does underneath"""
    P.fk('root')
    P.put('hips', rot(Z, pelvis_yaw) @ rot(Y, pelvis_roll) @ rot(X, lean * 0.3) @ P.rest['hips'].to_3x3(), hips_pos)
    for i, n in enumerate(('spine1', 'spine2', 'spine3')):
        P.fk(n, rot(Z, (chest_yaw - pelvis_yaw) / 3) @ rot(Y, (chest_roll - pelvis_roll) / 3) @ rot(X, lean * 0.23 + wave[i] + breathe * (i == 2)))
    chest = rot(Z, chest_yaw) @ rot(Y, chest_roll) @ rot(X, lean)
    qa = chest.to_quaternion()
    qb = (rot(Z, head_yaw) @ rot(Y, head_tilt) @ rot(X, head_pitch)).to_quaternion()
    for n, k in (('neck1', 0.35), ('neck2', 0.7), ('head', 1.0)):
        P.put(n, qa.slerp(qb, k).to_matrix() @ P.rest[n].to_3x3())
    for side, sx in (('L', 1), ('R', -1)):
        P.fk(f'shoulder.{side}', rot(Y, -sx * pelvis_roll * 0.5))


TIP_X = -0.88
STAFF_LEN = 2.08


def staff_from_tip(P, sc, tip, gx, gy, bl=V((0.84, -0.55, 0))):
    dx, dy = gx - tip.x, gy - tip.y
    grip = V((gx, gy, tip.z + math.sqrt(max(0.1, STAFF_LEN ** 2 - dx * dx - dy * dy))))
    staff_hold(P, sc, grip, grip - tip, bl, V((-0.9, -0.45, 0)))


def stand(P, sc, t=0.0):
    torso(P, V((0.012, 0, 1.768)), 0.02, -0.02, 0.035, -0.02, -0.27, math.radians(9), 0.08)
    legs(P, {'L': (foot_at((0.14, -0.03), 0.12, 0), 0, 0.12, False), 'R': (foot_at((-0.14, 0.05), -0.18, 0), 0, -0.18, False)})
    staff_from_tip(P, sc, V((-0.87, -0.16, 0.005)), -0.74, -0.17)
    loose_arm(P, 'L', 1, 0.02)


def walk(P, sc, t):
    u = (t / CYCLE) % 1.0
    w = 2 * math.pi
    fl = walk_foot(u, 1); fr = walk_foot((u + 0.5) % 1, -1)
    side = math.sin(w * (u - 0.04))             # +1 over the left leg
    hips = V((0.125 * side, 0.012 * math.sin(2 * w * u), 1.728 + 0.020 * math.cos(2 * w * (u - 0.31))))
    py = -math.radians(10) * math.cos(w * u)
    wave = tuple(0.038 * math.sin(2 * w * u - 1.1 * i) for i in range(3))
    torso(P, hips, py, -math.radians(8.5) * math.sin(w * (u - 0.02)), math.radians(6),
          math.radians(10) * math.cos(w * (u - 0.09)), 0.0,
          math.radians(8) + math.radians(3) * math.sin(w * (u - 0.3)), 0.03, wave=wave,
          chest_roll=math.radians(8) * math.sin(w * (u - 0.13)) - 0.02)
    legs(P, {'L': (fl[0], fl[1], 0.0, fl[2]), 'R': (fr[0], fr[1], 0.0, fr[2])})
    # the staff is planted with the left heel and stays where it is put
    plant = 0.56
    y0 = -0.74
    if u < plant:
        tip = V((TIP_X, y0 + STRIDE * u, 0.004))
    else:
        s = (u - plant) / (1 - plant)
        m = V((0, STRIDE * (1 - plant), 0))
        tip = hermite(V((TIP_X, y0 + STRIDE * plant, 0.004)), V((TIP_X, y0, 0.004)), m + V((0, 0, 0.3)), m + V((0, 0, -0.2)), s)
        tip.z += 0.09 * math.sin(math.pi * s) ** 2
    gy = -0.30 + 0.34 * (tip.y + 0.18)
    staff_from_tip(P, sc, tip, -0.74, gy)
    loose_arm(P, 'L', 1, 0.33 * math.cos(w * (u - 0.09)), out=0.23, drag=0.33 * math.cos(w * (u - 0.19)))


def turn(P, sc, t, sgn=1):
    """-> root yaw at time t (the game turns the group by this curve)"""
    yaw = sgn * TURN_A * smooth((t - 0.12) / 1.25)
    head = sgn * TURN_A * smooth(t / 0.75); chest = sgn * TURN_A * smooth((t - 0.04) / 1.05)
    first = 'L' if sgn > 0 else 'R'
    feet, lifts = {}, {}
    for side, sx in (('L', 1), ('R', -1)):
        a, b = (0.12, 0.78) if side == first else (0.70, 1.36)
        s = smooth((t - a) / (b - a))
        fa = sgn * TURN_A * s
        world = rot(Z, fa) @ V((sx * 0.14, 0, 0))
        local = rot(Z, -yaw) @ world
        h = math.sin(math.pi * min(1, max(0, (t - a) / (b - a))))
        pitch = -0.35 * h
        fy = fa - yaw
        feet[side] = (foot_at((local.x, local.y), fy, 0, 0.13 * h * h) + V((0, 0, 0.0)), pitch * 0.6, fy, False)
        lifts[side] = h
    shift = 0.07 * (lifts['R'] - lifts['L'])
    hips = V((shift, 0, 1.755 - 0.03 * (lifts['L'] + lifts['R'])))
    torso(P, hips, (chest - yaw) * 0.25, 0.04 * (lifts['R'] - lifts['L']), math.radians(5), (chest - yaw) * 0.85, max(-1.2, min(1.2, head - yaw)) , math.radians(6), 0.0)
    legs(P, feet)
    s = smooth((t - 0.55) / 0.75)
    tip0 = V((-0.88, -0.18, 0.005))
    world = rot(Z, sgn * TURN_A * s) @ tip0
    tip = rot(Z, -yaw) @ world
    tip.z += 0.10 * math.sin(math.pi * s) ** 2
    g = rot(Z, (chest - yaw) * 0.5) @ V((-0.74, -0.18, 0))
    staff_from_tip(P, sc, tip, g.x, g.y, rot(Z, (chest - yaw) * 0.5) @ V((0.84, -0.55, 0)))
    loose_arm(P, 'L', 1, 0.10 * sgn * math.sin(math.pi * min(1, t / TURN_T)))
    return yaw


CLIPS = {'stalk_walk': (walk, CYCLE, {}), 'turn_left': (turn, TURN_T, {'sgn': 1}), 'turn_right': (turn, TURN_T, {'sgn': -1})}


def capsules(P):
    """[a, b, radius, isLeg] in armature space, for the chains"""
    def J(n, tail=False):
        M = P.m[n]
        h, t, _ = B.BONES[n]
        return M @ (V((0, (t - h).length, 0)) if tail else V((0, 0, 0)))
    out = []
    for s in 'LR':
        out += [(J(f'thigh.{s}'), J(f'shin.{s}'), 0.095, 1), (J(f'shin.{s}'), J(f'foot.{s}'), 0.075, 1), (J(f'foot.{s}'), J(f'toe.{s}', True), 0.06, 1)]
        out += [(J(f'upper_arm.{s}'), J(f'forearm.{s}'), 0.07, 0), (J(f'forearm.{s}'), J(f'hand.{s}'), 0.05, 0)]
    out += [(J('hips'), J('spine2'), 0.13, 0), (J('spine2'), J('spine3', True), 0.15, 0), (J('neck1'), J('head', True), 0.09, 0),
            (J('upper_arm.L'), J('upper_arm.R'), 0.09, 0)]
    return out


def key_clips(rig):
    """bake every clip into an action for the GLB"""
    import bpy
    P = Pose(rig)
    sc = key_clips.sc
    order = [b.name for b in rig.data.bones]
    rig.animation_data_create()
    for name, (fn, dur, kw) in CLIPS.items():
        act = bpy.data.actions.new(name)
        rig.animation_data.action = act
        n = round(dur * FPS)
        prev = {}
        for f in range(n + 1):
            P.m = {}
            fn(P, sc, dur * f / n, **kw)
            apply(rig, P, order, prev, f)
        tr = rig.animation_data.nla_tracks.new(); tr.name = name
        tr.strips.new(name, 0, act); tr.mute = True
        rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis.identity()


def apply(rig, P, order, prev=None, key=None):
    """armature-space matrices -> pose bone channels (bones without a solved pose follow their parent)"""
    for n in order:
        if n not in P.m:
            P.m[n] = P.base(n)
        b = P.base(n)
        basis = b.inverted() @ P.m[n]
        loc, q, _ = basis.decompose()
        pb = rig.pose.bones[n]
        pb.rotation_mode = 'QUATERNION'
        if prev is not None:
            if n in prev:
                q.make_compatible(prev[n])
            prev[n] = q
        pb.location, pb.rotation_quaternion = loc, q
        if key is not None and not n.startswith(('skirt', 'veil', 'shawl', 'ribbon')):
            pb.keyframe_insert('rotation_quaternion', frame=key, group=n)
            if n in ('hips', 'scythe', 'root'):
                pb.keyframe_insert('location', frame=key, group=n)
