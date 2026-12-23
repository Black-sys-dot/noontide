"""Piping, seams, knuckle pad and the small palm accent of the gloves, painted into the baked atlas from each texel's rest position
(hand space), so every line is clean, continuous and skinned with the hand."""
import numpy as np
import realhand as RH

LIME = np.array([0xb6, 0xf0, 0x00]) / 255
LIME_EMIT = np.array([0.60, 0.79, 0.0])      # lime x 1.35 strength / EMAX, sRGB encoded
PIPE = 0.00118                                # half width of the piping (m)


def seg_dist(P, a, b):
    ab = b - a
    t = np.clip((P - a) @ ab / ab.dot(ab), 0, 1)
    return np.linalg.norm(P - a - t[:, None] * ab, axis=1)


def line(P, pts):
    d = np.full(len(P), 1.0)
    for a, b in zip(pts[:-1], pts[1:]): d = np.minimum(d, seg_dist(P, a, b))
    return d


def cover(d, w):
    """antialiased coverage of a stroke of half width w"""
    return np.clip((w + 0.0003 - d) / 0.0006, 0, 1)


def fingers_frame(mesh, P):
    """nearest finger per texel: index, arc length along it, lateral and dorsal offsets, radius"""
    n = len(P)
    best = np.full(n, 1.0); who = -np.ones(n, int); S = np.zeros(n); B = np.zeros(n); D = np.zeros(n); L = np.zeros(5); R = np.zeros(5)
    for k, f in enumerate(RH.FINGERS):
        J = mesh.J[f]; dors = -RH.pad_dir(f, J)
        own = mesh.W[:, [RH.BI[f'{f}_0{i}'] for i in (1, 2, 3)]].sum(1) > 0.6
        d_v = np.min([seg_dist(mesh.V[own], J[i], J[i + 1]) for i in range(3)], axis=0)
        R[k] = np.percentile(d_v, 55)
        acc = 0
        for i in range(3):
            a, b = J[i], J[i + 1]; ab = b - a; l = np.linalg.norm(ab); t_ = ab / l
            t = (P - a) @ t_
            lo = -0.012 if i == 0 else 0.0
            hi = 0.03 if i == 2 else l
            tc = np.clip(t, lo, hi)
            q = P - a - np.clip(t, 0, l)[:, None] * t_
            d = np.linalg.norm(q, axis=1)
            rad = P - a - tc[:, None] * t_
            nd = dors - t_ * t_.dot(dors); nd /= np.linalg.norm(nd)
            side = np.cross(t_, nd)
            m = d < best
            best[m] = d[m]; who[m] = k; S[m] = acc + tc[m]; B[m] = rad[m] @ side; D[m] = rad[m] @ nd
            acc += l
        L[k] = acc
    who[best > R[np.maximum(who, 0)] * 1.6] = -1
    return who, S, B, D, L, R


def paint_side(mesh, P):
    """(lime, dark, pad) coverage for rest points P"""
    n = len(P)
    lime = np.zeros(n); dark = np.zeros(n)
    who, S, B, D, L, R = fingers_frame(mesh, P)
    for k, f in enumerate(RH.FINGERS):
        m = who == k
        if not m.any(): continue
        s, b, d, r = S[m], B[m], D[m], R[k]
        c = r * 0.74                                  # the two welts on the back, joined in a U over the tip
        tip = L[k] - 0.0035
        start = 0.058 if f == 'thumb' else 0.004     # thumb: piping on the outer half only, no stray end by the web
        u = np.where(s <= tip, np.abs(np.abs(b) - c), np.abs(np.hypot(b, s - tip) - c))
        on = cover(u, PIPE) * (d > r * 0.15) * np.clip((s - start) / 0.002, 0, 1)
        lime[m] = np.maximum(lime[m], on)
        dark[m] = np.maximum(dark[m], cover(np.abs(u - 0.0021), 0.00035) * (d > r * 0.15) * (s > start))   # stitched welt beside it
        dark[m] = np.maximum(dark[m], cover(np.abs(d + r * 0.12), 0.0003) * (s > 0.008) * (s < L[k] - 0.006) * 0.8)   # side seam
    # edge of the hand: along the little-finger side from the cuff to the knuckle
    own = (mesh.W[:, RH.BI['hand']] > 0.6)
    V = mesh.V[own]
    edge = []
    for u0 in np.linspace(0.022, mesh.J['pinky'][0][0] - 0.004, 9):
        band = V[np.abs(V[:, 0] - u0) < 0.004]
        band = band[band[:, 2] > np.percentile(band[:, 2], 25)]
        edge.append(band[np.argmin(band[:, 1] - 0.3 * band[:, 2])])
    edge = np.array(edge)
    edge[1:-1] = (edge[:-2] + 2 * edge[1:-1] + edge[2:]) / 4
    edge = np.vstack([edge, mesh.J['pinky'][0] + (0, -0.0085, 0.003)])
    lime = np.maximum(lime, cover(line(P, edge), PIPE))
    # knuckle pads on the back
    pad = np.zeros(n)
    for f in RH.FINGERS[:4]:
        c = mesh.J[f][0]
        e = np.sqrt(((P[:, 0] - (c[0] - 0.004)) / 0.0082) ** 2 + ((P[:, 1] - c[1]) / 0.0064) ** 2)
        up = P[:, 2] > c[2] + 0.004
        pad = np.maximum(pad, np.clip((1.0 - e) / 0.05 + 0.5, 0, 1) * up)
        dark = np.maximum(dark, cover(np.abs(e - 1.1) * 0.0072, 0.0005) * up)
    # the lime palm accent: two thin chevrons, nothing more
    palm = P[:, 2] < -0.008
    for du in (0.0, 0.0065):
        pts = [np.array((0.050 + du, -0.014, 0)), np.array((0.062 + du, 0.0, 0)), np.array((0.050 + du, 0.014, 0))]
        flat = P.copy(); flat[:, 2] = 0
        lime = np.maximum(lime, cover(line(flat, pts), 0.0009) * palm)
    lime *= P[:, 0] > 0.018
    dark *= P[:, 0] > 0.018
    return lime, dark, pad


def paint(meshes, pos, alb, orm, emit):
    """meshes: {side: HandMesh}; pos holds hand-space rest + 0.5 (the left hand a further +1 in x); edits the maps in place"""
    P = pos.reshape(-1, 3).astype(float) - 0.5
    A, O, E = alb.reshape(-1, 4), orm.reshape(-1, 4), emit.reshape(-1, 4)
    for side, off in (('R', 0.0), ('L', 1.0)):
        q = P - (off, 0, 0)
        idx = np.where((q[:, 0] > -0.05) & (q[:, 0] < 0.3) & (np.abs(q[:, 1]) < 0.15) & (np.abs(q[:, 2]) < 0.15))[0]
        for k in range(0, len(idx), 200000):
            i = idx[k:k + 200000]
            lime, dark, pad = paint_side(meshes[side], q[i])
            shade = ((0.45 + 0.55 * np.clip(O[i, 0], 0, 1)) ** 0.45)[:, None]
            col = A[i, :3].copy()
            col += (np.array([0x3d, 0x40, 0x45]) / 255 * shade - col) * pad[:, None]
            col *= 1 - 0.55 * dark[:, None]
            col += (LIME * shade - col) * lime[:, None]
            A[i, :3] = col
            O[i, 1] += (0.30 - O[i, 1]) * pad
            O[i, 1] += (0.42 - O[i, 1]) * lime
            E[i, :3] += (LIME_EMIT - E[i, :3]) * lime[:, None]
    print('CHECK paint done')
