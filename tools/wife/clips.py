"""Stage 2a clips. Every clip is fn(P, sc, t) -> (root yaw, root position); poses are in armature space (she faces -Y),
the game (and the films) move the root. Feet are solved from footfalls that are fixed in the world, so they cannot slide."""
import math
from mathutils import Vector as V, Matrix
import build as B
import anim as A

rot, smooth, X, Y, Z = A.rot, A.smooth, A.X, A.Y, A.Z
rad = math.radians
TAU = 2 * math.pi
ERR = {}


def lerp(a, b, k):
    return a + (b - a) * k


def ramp(t, a, b):
    return smooth(max(0.0, min(1.0, (t - a) / (b - a))))


def keys(t, ks):
    """ks = [(t, value)]; eased between keys"""
    if t <= ks[0][0]:
        return ks[0][1]
    for (a, va), (b, vb) in zip(ks, ks[1:]):
        if t <= b:
            return va + (vb - va) * smooth((t - a) / (b - a))
    return ks[-1][1]


# ---- hands on the staff
def set_staff(P, sc, origin, axis, blade):
    axis = axis.normalized()
    bx = blade - axis * blade.dot(axis)
    bx = (bx if bx.length > 1e-4 else X - axis * X.dot(axis)).normalized()
    D = Matrix((bx, axis.cross(bx), axis)).transposed() @ Matrix((sc['x'], sc['ax'].cross(sc['x']), sc['ax'])).transposed().inverted()
    P.put('scythe', D @ P.rest['scythe'].to_3x3(), origin)


def grip_target(P, side, pt, axis):
    sh = P.base(f'upper_arm.{side}').translation
    fd = pt - sh; fd = fd - axis * fd.dot(axis)
    fd = (fd if fd.length > 1e-3 else -Y).normalized()
    R = A.hand_frame(side, fd, -axis)
    return pt - R @ (B.GRIPS[side] - B.HAND[side]['w']), R


def loose_target(P, side, sx, swing, out=0.19, drag=None):
    drag = swing if drag is None else drag
    sh = P.base(f'upper_arm.{side}').translation
    wrist = sh + V((sx * out, swing - 0.03, -0.945 + abs(swing) * 0.16))
    d = V((sx * 0.06, drag * 1.3 + (drag - swing) * 1.6 - 0.12, -1)).normalized()
    return wrist, A.hand_frame(side, d, V((sx * 0.30, 1, 0)))


def put_arm(P, side, sx, target, cy, curl):
    wrist, R = target
    pole = rot(Z, cy) @ V((sx * 0.6, 0.55, -0.6))
    A.arm(P, side, wrist, pole, R, B.CURLS[side][curl])


def check(P, name, side, pt):
    real = P.m[f'hand.{side}'] @ P.rest[f'hand.{side}'].inverted() @ B.GRIPS[side]
    ERR[name] = max(ERR.get(name, 0.0), (real - pt).length)


def two_hands(P, sc, name, origin, axis, blade, sR, sL, cy, left=None, kl=1.0):
    """right hand at sR along the staff from its origin, left at sL; kl blends the left hand from `left` on to the staff"""
    axis = axis.normalized()
    pR = origin + axis * sR
    put_arm(P, 'R', -1, grip_target(P, 'R', pR, axis), cy, 'grip')
    real = P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R']
    origin = real - axis * sR          # the staff never leaves the right hand
    if kl > 0.99:
        shL = P.base('upper_arm.L').translation
        reach = sum((B.BONES[n][1] - B.BONES[n][0]).length for n in ('upper_arm.L', 'forearm.L')) - 0.012
        short = lambda s: (grip_target(P, 'L', origin + axis * s, axis)[0] - shL).length - reach
        for it in range(8):
            opts = [sR + d / 100 for d in range(14, 78, 2)] + [sR - d / 100 for d in range(14, 78, 2)]
            ok = [s for s in opts if short(s) <= 0 and (s - sR) * (sL - sR) > 0]
            if ok:
                sL = min(ok, key=lambda s: abs(s - sL))
                break
            s = min((s for s in opts if (s - sR) * (sL - sR) > 0), key=short)
            pr = pR + (shL - (origin + axis * s)).normalized() * (short(s) + 0.01) * min(1.0, 1.0)
            pR = pr
            put_arm(P, 'R', -1, grip_target(P, 'R', pR, axis), cy, 'grip')
            real = P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R']
            origin = real - axis * sR
    check(P, name, 'R', pR)
    set_staff(P, sc, origin, axis, blade)
    pL = origin + axis * sL
    w, R = grip_target(P, 'L', pL, axis)
    if left is not None and kl < 1:
        w = left[0].lerp(w, kl)
        R = left[1].to_quaternion().slerp(R.to_quaternion(), kl).to_matrix()
    put_arm(P, 'L', 1, (w, R), cy, 'grip' if kl > 0.5 else 'loose')
    if kl > 0.99:
        check(P, name, 'L', pL)


# ---- locomotion: walk (k = 0) to hunt (k = 1), footfalls fixed along the distance travelled
HUNT_DUTY, HUNT_FRONT = 0.34, 0.40


class Gait:
    def __init__(s, vfn, t_max=12.0):
        dt = 1 / 120
        t, d = -6.0, 0.0
        s.T, s.D, s.V = [], [], []
        while t < t_max:
            v = vfn(t); s.T.append(t); s.D.append(d); s.V.append(v); d += v * dt; t += dt
        i0 = int(6.0 / dt)
        z = s.D[i0]; s.D = [x - z for x in s.D]
        S = [s.D[0] - 6.0]
        while S[-1] < s.D[-1] + 8.0:
            S.append(S[-1] + s.step(s.k_at(S[-1])))
        s.S = S

    def at(s, t):
        i = max(0, min(len(s.T) - 2, int((t - s.T[0]) * 120)))
        f = max(0.0, min(1.0, (t - s.T[i]) * 120))
        return lerp(s.D[i], s.D[i + 1], f), s.V[i]

    def k_at(s, dist):
        lo, hi = 0, len(s.D) - 1
        while hi - lo > 1:
            m = (lo + hi) // 2
            lo, hi = (m, hi) if s.D[m] < dist else (lo, m)
        return smooth(max(0.0, min(1.0, (s.V[lo] - 1.2) / 3.4)))

    step = staticmethod(lambda k: lerp(0.9, 1.65, k))

    def phase(s, d):
        i = 0
        while s.S[i + 1] <= d:
            i += 1
        return ((i + (d - s.S[i]) / (s.S[i + 1] - s.S[i])) / 2) % 1.0

    def plant(s, d, par):
        i = par
        while i + 2 < len(s.S) and s.S[i + 2] <= d:
            i += 2
        k = s.k_at(s.S[i])
        D = lerp(0.60, HUNT_DUTY, k) * 2 * s.step(k)
        k2 = s.k_at(s.S[i + 2])
        return s.S[i], D, s.S[i + 2], lerp(0.60, HUNT_DUTY, k2) * 2 * s.step(k2)

    def foot(s, d, side, sx):
        k = s.k_at(d)
        S, D, S2, D2 = s.plant(d, 0 if side == 'L' else 1)
        x = sx * lerp(0.115, 0.085, k)
        # hunting she lands close in front and pushes off far behind (-y is forward)
        front, front2 = lerp(D / 2, HUNT_FRONT, k), lerp(D2 / 2, HUNT_FRONT, k)
        if d < S + D:
            f = (d - S) / D
            y = -front + (d - S)
            pitch = A.PITCH_STRIKE * (1 - smooth(f / 0.12)) if f < 0.12 else (A.PITCH_OFF * smooth((f - 0.55) / 0.45) if f > 0.55 else 0.0)
            return A.foot_at((x, y), 0, pitch), pitch, 0.0, pitch < 0
        u = max(0.0, min(1.0, (d - S - D) / (S2 - S - D)))
        if k > 0.5:
            # in her own frame: from far behind to just ahead, leaving and arriving with the ground's own motion
            span = S2 - S - D
            back, ahead = D - front, -front2
            y = A.hermite(V((0, back, 0)), V((0, ahead, 0)), V((0, 0.45 * span, 0)), V((0, 0.45 * span, 0)), u).y
            pitch = lerp(A.PITCH_OFF, A.PITCH_STRIKE, smooth(u))
            z0 = A.foot_at((x, 0), 0, A.PITCH_OFF).z
            z1 = A.foot_at((x, 0), 0, A.PITCH_STRIKE).z
            p = A.foot_at((x, y), 0, pitch)
            p.z = lerp(z0, z1, smooth(u)) + 0.016 * math.sin(math.pi * u) ** 2
            p.x += sx * 0.05 * math.sin(math.pi * u) ** 2
            return p, pitch, 0.0, False
        y = lerp(-front - S, -front2 - S2, smooth(u)) + d
        pitch = lerp(A.PITCH_OFF, A.PITCH_STRIKE, smooth((u - 0.1) / 0.9)) - 0.30 * k * math.sin(math.pi * u)
        p = A.foot_at((x, y), 0, pitch)
        p.z += lerp(0.025, 0.16, k) * math.sin(math.pi * u ** lerp(1.0, 0.75, k)) ** 1.6
        return p, pitch, 0.0, False


def body(P, G, t, head_yaw=0.0):
    d, v = G.at(t)
    k = G.k_at(d)
    u = G.phase(d)
    w = TAU
    hips = V((lerp(0.125, 0.055, k) * math.sin(w * (u - 0.04)), 0.0,
              lerp(1.728, 1.765, k) + lerp(0.020, 0.028, k) * math.cos(2 * w * (u - lerp(0.31, 0.2, k)))))
    py = -rad(lerp(10, 17, k)) * math.cos(w * u)
    cy = rad(lerp(10, 9, k)) * math.cos(w * (u - 0.09))
    wave = tuple(lerp(0.038, 0.06, k) * math.sin(2 * w * u - 1.1 * i) for i in range(3))
    A.torso(P, hips, py, -rad(lerp(8.5, 5, k)) * math.sin(w * (u - 0.02)), rad(lerp(6, 31, k)), cy, head_yaw,
            rad(8) * (1 - 0.6 * k) + rad(3) * math.sin(w * (u - 0.3)), lerp(0.03, -0.05, k), wave=wave,
            chest_roll=rad(lerp(8, 4, k)) * math.sin(w * (u - 0.13)) - 0.02)
    A.legs(P, {'L': G.foot(d, 'L', 1), 'R': G.foot(d, 'R', -1)})
    return d, k, u, hips, cy


def carry_and_trail(P, sc, G, name, t):
    """walking with the staff planted in rhythm, turning into the scythe trailing in both hands"""
    d, k, u, hips, cy = body(P, G, t)
    S, D, S2, D2 = G.plant(d, 0)
    cyc = S2 - S
    pl = S + 0.56 * cyc
    if d < pl:
        tip = V((A.TIP_X, -0.74 + (d - S), 0.004))
    else:
        s = (d - pl) / (S2 - pl)
        tip = V((A.TIP_X, lerp(-0.74 - S, -0.74 - S2, smooth(s)) + d, 0.004 + 0.09 * math.sin(math.pi * s) ** 2))
    gx, gy = -0.74, -0.30 + 0.34 * (tip.y + 0.18)
    dx, dy = gx - tip.x, gy - tip.y
    g0 = V((gx, gy, tip.z + math.sqrt(max(0.1, A.STAFF_LEN ** 2 - dx * dx - dy * dy))))
    ax0 = (g0 - tip).normalized()
    C = rot(Z, cy)
    ax1 = (C @ V((-0.34, 0.91, -0.22))).normalized()
    g1 = hips + C @ V((-0.40, -0.06, -0.08 + 0.05 * math.sin(2 * TAU * u)))
    q = smooth(max(0.0, min(1.0, k * 1.15)))
    axis = ax0.lerp(ax1, q).normalized()
    sR = lerp(0.0, -0.55, q)
    origin = g0.lerp(g1, q) - axis * sR
    blade = V((0.84, -0.55, 0)).lerp(C @ V((0.3, 0, -1)), q)
    left = loose_target(P, 'L', 1, 0.33 * math.cos(TAU * (u - 0.09)), 0.23, 0.33 * math.cos(TAU * (u - 0.19)))
    two_hands(P, sc, name, origin, axis, blade, sR, sR - 0.62, cy, left, ramp(q, 0.25, 0.85))
    return d


def v_hunt(t):
    return 4.6


def v_trans(t):
    return 1.2 + 3.4 * ramp(t, 0.9, 2.1)


GAITS = {}


def gait(name, vfn):
    if name not in GAITS:
        GAITS[name] = Gait(vfn)
    return GAITS[name]


def hunt(P, sc, t):
    d = carry_and_trail(P, sc, gait('hunt', v_hunt), 'hunt', t)
    return 0.0, V((0, -d, 0))


def transition(P, sc, t):
    d = carry_and_trail(P, sc, gait('transition', v_trans), 'transition', t)
    return 0.0, V((0, -d, 0))


def pacing(P, sc, t):
    """along the edge of the shade, head on the player, the blade dragging behind her"""
    G = gait('pacing', lambda t: 0.85)
    d, k, u, hips, cy = body(P, G, t, head_yaw=-1.22)
    hand = hips + V((-0.40, 0.04, -0.20 + 0.015 * math.sin(2 * TAU * u)))
    axis = V((-0.10, 0.86, -0.49 + 0.012 * math.sin(TAU * u * 7))).normalized()
    two = loose_target(P, 'L', 1, 0.24 * math.cos(TAU * (u - 0.09)), 0.22, 0.24 * math.cos(TAU * (u - 0.2)))
    put_arm(P, 'R', -1, grip_target(P, 'R', hand, axis), cy, 'grip')
    real = P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R']
    check(P, 'pacing', 'R', hand)
    set_staff(P, sc, real + axis * 0.85, axis, V((0.25, -0.45, -0.86)))
    put_arm(P, 'L', 1, two, cy, 'loose')
    yaw = math.pi / 2
    return yaw, V((-1.4 + d, 0, 0))


# ---- standing clips
def stance_feet(P, l=(0.14, -0.03, 0.12), r=(-0.14, 0.05, -0.18)):
    A.legs(P, {s: (A.foot_at((p[0], p[1]), p[2], 0), 0, p[2], False) for s, p in (('L', l), ('R', r))})


STAND_G = V((-0.74, -0.17, 0))


def stand_staff(sway=0.0):
    tip = V((-0.87, -0.16, 0.005))
    gx, gy = -0.74 + sway * 0.3, -0.17 + sway * 0.1
    dx, dy = gx - tip.x, gy - tip.y
    g = V((gx, gy, tip.z + math.sqrt(A.STAFF_LEN ** 2 - dx * dx - dy * dy)))
    return g, (g - tip).normalized()


def rest(P, sc, t):
    w = TAU * t / 4.0
    s = math.sin(w)
    A.torso(P, V((0.045 * s, 0.01 * math.sin(2 * w), 1.765 + 0.004 * math.sin(2 * w + 1))), 0.04 * s, -0.045 * s, 0.035, -0.035 * math.sin(w - 0.6),
            -0.27 + 0.06 * math.sin(w - 0.9), math.radians(9) + 0.09 * math.sin(w - 1.4), 0.08 + 0.025 * math.sin(2 * w), breathe=0.022 * math.sin(2 * w),
            chest_roll=0.035 * math.sin(w - 0.5), wave=(0.012 * math.sin(w), 0.018 * math.sin(w - 0.7), 0.024 * math.sin(w - 1.4)))
    stance_feet(P)
    g, ax = stand_staff(0.035 * math.sin(w - 0.8))
    put_arm(P, 'R', -1, grip_target(P, 'R', g, ax), 0, 'grip')
    set_staff(P, sc, P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R'], ax, V((0.84, -0.55, 0)))
    check(P, 'rest', 'R', g)
    put_arm(P, 'L', 1, loose_target(P, 'L', 1, 0.02 + 0.05 * math.sin(w - 1.0), drag=0.02 + 0.07 * math.sin(w - 1.7)), 0, 'loose')
    return 0.0, V((0, 0, 0))


LUNGE = 0.8


def theta(T):
    """blade angle round her, degrees: 0 = at the player, - = behind her right"""
    if T < 0.82:
        return keys(T, [(0.0, -35.0), (0.55, -150.0), (0.82, -160.0)])      # wind up, then hold
    if T < 1.04:
        u = (T - 0.82) / 0.22
        return -160 + 285 * smooth(u ** 1.15)
    return keys(T, [(1.04, 125.0), (1.30, 158.0), (1.85, 128.0), (2.45, -35.0)])


def sweep(P, sc, t):
    T = t - 0.4                       # 0 = the wind-up starts (quest.js: 0.8 s)
    m = ramp(T, 0.0, 0.35) * (1 - ramp(T, 1.85, 2.45))
    th = rad(theta(max(0.0, T)))
    hip_th = rad(theta(max(0.0, T + 0.09)))      # the hips go first
    ly = -LUNGE * ramp(T, 0.82, 1.08)
    pos = V((0, ly, 0))
    back = keys(T, [(0.0, 0), (0.55, 1), (0.82, 1.15), (0.96, 0)])      # weight on the rear foot
    low = keys(T, [(0.0, 0), (0.55, 0.14), (0.82, 0.19), (1.0, 0.27), (1.4, 0.24), (2.45, 0.0)])
    lean = keys(T, [(0.0, 0.035), (0.55, -0.14), (0.82, -0.20), (1.0, 0.36), (1.35, 0.42), (1.9, 0.25), (2.45, 0.035)])
    cy = rad(max(-105.0, min(95.0, theta(max(0.0, T)) * 0.55))) * m
    A.torso(P, V((0.0, 0.14 * back, 1.75 - low)), hip_th * 0.36 * m, 0.05 * math.sin(th) * m, lean, cy, 0.12 * math.sin(th) * m,
            0.10, 0.04 - 0.06 * back, chest_roll=-0.10 * math.sin(th) * m,
            wave=(0.05 * m * ramp(T, 0.9, 1.2), 0.04 * m * ramp(T, 0.95, 1.25), 0.03 * m * ramp(T, 1.0, 1.3)))
    # feet: a long leaping step with the left as the blade comes, the right dragged after it
    lp = V((0.14, -0.03, 0)).lerp(V((0.22, -LUNGE - 0.62, 0)), ramp(T, 0.78, 1.0))
    rp = V((-0.14, 0.05, 0)).lerp(V((-0.30, 0.42, 0)), ramp(T, 0.15, 0.55)).lerp(V((-0.30, -LUNGE + 0.45, 0)), ramp(T, 0.92, 1.22))
    hl = math.sin(math.pi * max(0, min(1, (T - 0.78) / 0.22))) * 0.34
    hr = math.sin(math.pi * max(0, min(1, (T - 0.92) / 0.30))) * 0.22 + math.sin(math.pi * max(0, min(1, (T - 0.15) / 0.4))) * 0.10
    A.legs(P, {'L': (A.foot_at((lp.x, lp.y - ly), 0.1, 0) + V((0, 0, hl)), -hl, 0.1, False),
               'R': (A.foot_at((rp.x, rp.y - ly), -0.5 * m - 0.18, 0) + V((0, 0, hr)), -hr, -0.5 * m - 0.18, False)})
    g0, ax0 = stand_staff()
    elev = keys(T, [(0.0, 0.2), (0.55, 0.45), (0.82, 0.48), (0.95, -0.05), (1.08, -0.17), (1.35, 0.05), (1.9, 0.0)])
    ax1 = rot(Z, th) @ V((0, -math.cos(elev), math.sin(elev)))
    hz = keys(T, [(0.0, 1.75), (0.55, 1.98), (0.82, 2.0), (0.93, 1.52), (1.3, 1.55), (1.9, 1.7)])
    g1 = V((0, 0.14 * back, hz)) + rot(Z, th * 0.40) @ V((-0.16, -0.44, 0))
    axis = ax0.lerp(ax1, m).normalized() if m < 1 else ax1
    # the wind-up: the blade high up beside and behind her head, the whole crescent turned to the player
    kw = keys(T, [(0.0, 0.0), (0.55, 1.0), (0.82, 1.0), (0.93, 0.0)])
    axis = axis.lerp(V((-0.86, 0.22, 0.38)), kw).normalized()
    sR = lerp(0.0, -keys(T, [(0.0, 1.0), (0.82, 0.95), (0.93, 0.85), (1.3, 1.1), (1.9, 1.3)]), m)
    origin = g0.lerp(g1, m) - axis * sR
    tang = rot(Z, th + math.pi / 2) @ V((0, -1, 0))
    flat = (tang * 0.5 + V((0, 0, 1))).normalized()          # through the hit the crescent stands up, not edge on
    blade = V((0.84, -0.55, 0)).lerp(flat, m).lerp(V((0.70, 0, 0.72)), kw)
    two_hands(P, sc, 'sweep', origin, axis, blade, sR, sR + 0.46, cy, loose_target(P, 'L', 1, 0.02), ramp(T, 0.02, 0.3) * (1 - ramp(T, 1.95, 2.4)))
    return 0.0, pos


def stagger(P, sc, t):
    """shot: the whole of her bends back like a stalk and swings upright in two damped swings; she cannot be killed"""
    def a(x):
        return 0.0 if x <= 0 else math.exp(-1.55 * x) * math.sin(TAU * x / 0.90) * (1 - math.exp(-x * 40)) * 1.4
    T = t - 0.3
    k = a(T)
    A.torso(P, V((0.05 * a(T - 0.05), 0.20 * a(T), 1.765 - 0.15 * abs(k))), 0.22 * k, 0.06 * k, 0.035 - 0.52 * a(T - 0.02), -0.50 * a(T - 0.05), 0.30 * a(T - 0.2),
            0.09 - 0.25 * a(T - 0.18), 0.02 - 0.80 * a(T - 0.14), chest_roll=0.24 * a(T - 0.08), wave=(-0.24 * a(T - 0.04), -0.30 * a(T - 0.09), -0.30 * a(T - 0.14)))
    stance_feet(P, (0.16, -0.10, 0.12), (-0.18, 0.20, -0.3))
    g, ax = stand_staff()
    tip = g - ax * A.STAFF_LEN
    moved = P.base('upper_arm.R').translation - V((-0.215, 0, 2.525))
    ax = (g + V((moved.x * 0.55, moved.y * 0.75, 0)) - tip).normalized()
    g = tip + ax * A.STAFF_LEN
    put_arm(P, 'R', -1, grip_target(P, 'R', g, ax), 0, 'grip')
    set_staff(P, sc, P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R'], ax, V((0.84, -0.55, 0)))
    check(P, 'stagger', 'R', g)
    f = a(T - 0.13)                      # the free arm trails the body and whips past it
    w, R = loose_target(P, 'L', 1, 0.3 * f, drag=0.7 * a(T - 0.22))
    sh = P.base('upper_arm.L').translation
    far = sh + (V((0.66, -0.50, 0.02)) if f > 0 else V((0.30, 0.45, -0.70)))
    put_arm(P, 'L', 1, (w.lerp(far, min(1.0, abs(f) * 1.15)), R), 0, 'loose')
    return 0.0, V((0, 0, 0))


def bow(P, sc, t):
    """she is leaving: a deep, slow bow; the films then take her apart into straw"""
    k = ramp(t, 0.3, 1.9)
    A.torso(P, V((0.02, 0.20 * k, 1.765 - 0.14 * k)), 0.0, 0.0, 0.035 + 0.62 * k, 0.0, 0.0, 0.09 * (1 - k), 0.02 + 0.95 * ramp(t, 0.6, 2.1),
            wave=(0.16 * k, 0.20 * ramp(t, 0.45, 2.0), 0.24 * ramp(t, 0.6, 2.2)))
    stance_feet(P, (0.12, -0.10, 0.1), (-0.14, 0.18, -0.25))
    g, ax = stand_staff()
    g = g.lerp(V((-0.66, -0.50, 2.0)), k); ax = ax.lerp(V((0.0, -0.05, 1)), k).normalized()
    put_arm(P, 'R', -1, grip_target(P, 'R', g, ax), 0, 'grip')
    set_staff(P, sc, P.m['hand.R'] @ P.rest['hand.R'].inverted() @ B.GRIPS['R'], ax, V((0.84, -0.55, 0)))
    check(P, 'bow', 'R', g)
    w, R = loose_target(P, 'L', 1, 0.02)
    chest = P.m['spine3'].translation + V((0.10, -0.34, -0.10))
    put_arm(P, 'L', 1, (w.lerp(chest, k), R.to_quaternion().slerp(A.hand_frame('L', V((-1, -0.2, 0.2)).normalized(), V((0, 0, 1))).to_quaternion(), k).to_matrix()), 0, 'loose')
    return 0.0, V((0, 0, 0))


# name: (fn, seconds, warm-up start of the chains is before t = 0)
LIST = {'rest': (rest, 4.0), 'hunt': (hunt, 1.4), 'transition': (transition, 3.0), 'sweep': (sweep, 2.9),
        'stagger': (stagger, 2.6), 'bow': (bow, 4.2), 'pacing': (pacing, 3.4)}
