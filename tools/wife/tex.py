"""Procedural 2048 atlas (base colour + alpha, normal). numpy only. Regions in pixels (x, y from the bottom, w, h)."""
import numpy as np

S = 2048
R = {'straw': (0, 0, 1024, 1024), 'inner': (1024, 0, 1024, 1024), 'linen': (0, 1024, 1024, 640), 'shawl': (0, 1664, 1024, 384), 'skin': (1024, 1024, 256, 512), 'hand': (1280, 1024, 256, 512),
     'bust': (1024, 1536, 1024, 512), 'wood': (1536, 1024, 128, 512), 'metal': (1664, 1024, 256, 512), 'ribbon': (1920, 1024, 128, 512)}


def noise(w, h, sx, sy, seed):
    """value noise with sx x sy cells, tiling"""
    g = np.random.default_rng(seed).random((sy, sx))
    x = np.arange(w) * sx / w; y = np.arange(h) * sy / h
    x0 = x.astype(int); y0 = y.astype(int); fx = x - x0; fy = y - y0
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    a = g[np.ix_(y0 % sy, x0 % sx)]; b = g[np.ix_(y0 % sy, (x0 + 1) % sx)]
    c = g[np.ix_((y0 + 1) % sy, x0 % sx)]; d = g[np.ix_((y0 + 1) % sy, (x0 + 1) % sx)]
    return (a * (1 - fx) + b * fx) * (1 - fy)[:, None] + (c * (1 - fx) + d * fx) * fy[:, None]


def fbm(w, h, sx, sy, seed, n=4):
    out = 0; amp = 0.5
    for i in range(n):
        out = out + amp * noise(w, h, sx * 2 ** i, sy * 2 ** i, seed + i); amp *= 0.5
    return out / (1 - 0.5 ** n)


def mix(a, b, k):
    return np.array(a, float) * (1 - k[..., None]) + np.array(b, float) * k[..., None]


def build():
    col = np.zeros((S, S, 4)); hgt = np.zeros((S, S))

    def put(name, rgb, height, alpha=1.0):
        x, y, w, h = R[name]
        col[y:y + h, x:x + w, :3] = rgb; col[y:y + h, x:x + w, 3] = alpha * 255; hgt[y:y + h, x:x + w] = height

    # straw: long fibres along v, joints; the right quarter is the darker, richer ear colour
    x, y, w, h = R['straw']
    fib = fbm(w, h, 128, 3, 1); wide = fbm(w, h, 24, 5, 2); spot = fbm(w, h, 90, 90, 3)
    c = mix((176, 128, 52), (246, 210, 122), np.clip((fib - 0.25) * 1.8, 0, 1))
    c = mix((0, 0, 0), (1, 1, 1), wide * 0.5 + 0.72) * c
    c[spot > 0.68] *= 0.82
    node = np.exp(-(((np.arange(h) % 257) - 30) / 4.0) ** 2)[:, None] * (noise(w, h, 96, 2, 4) > 0.55)
    c *= (1 - 0.3 * node)[..., None]
    ear = c[:, 768:] * np.array((1.0, 0.97, 0.87)) * (0.8 + 0.4 * fbm(256, h, 64, 64, 5))[..., None]
    c[:, 768:] = ear
    put('straw', np.clip(c, 0, 255), fib * 2.0 + node * 1.5)

    # inner layer: packed stalks with real gaps, ragged towards the bottom
    x, y, w, h = R['inner']
    u = np.arange(w)[None, :] + (fbm(w, h, 20, 6, 6) - 0.5) * 34
    stalk = np.abs(((u / 11.0) % 1.0) - 0.5) * 2
    tone = fbm(w, h, 93, 2, 7)
    c = mix((105, 76, 34), (208, 172, 96), np.clip((tone - 0.3) * 2.2, 0, 1)) * (1.05 - 0.45 * stalk ** 2)[..., None]
    v = (np.arange(h) / h)[:, None]
    gap = (stalk > 0.82) & (noise(w, h, 140, 7, 8) > 0.45)
    rag = v < noise(w, 1, 90, 1, 9) * 0.16
    put('inner', c, (1 - stalk ** 2) * 2.0, (~(gap | rag)).astype(float))

    # linen: warp/weft, slubs, faint stains; frayed bottom edge in alpha (v=0 is the hem)
    x, y, w, h = R['linen']
    warp = fbm(w, h, 340, 10, 10); weft = fbm(w, h, 10, 340, 11); blot = fbm(w, h, 5, 5, 12)
    weave = warp * 0.5 + weft * 0.5
    c = mix((232, 228, 216), (252, 250, 242), np.clip((weave - 0.35) * 2.0, 0, 1)) * (0.9 + 0.16 * blot)[..., None]
    v = (np.arange(h) / h)[:, None]
    fray = v < 0.012 + 0.045 * noise(w, 1, 220, 1, 13) * noise(w, 1, 37, 1, 14) * 2
    thin = (fbm(w, h, 60, 60, 15) > 0.78) & (v < 0.07)
    uu = np.arange(w)[None, :] / w; vv = np.arange(h)[:, None] / h
    fold = np.zeros((h, w))
    for freq, slant, seed, amp in ((11.0, 0.9, 71, 1.0), (19.0, -1.4, 74, 0.6), (31.0, 2.2, 77, 0.3)):
        ph = uu * freq + vv * slant + (fbm(w, h, 6, 9, seed) - 0.5) * 2.4
        fold += amp * np.abs(np.sin(ph * np.pi)) ** 0.6 * np.clip(fbm(w, h, 7, 5, seed + 1) * 2.4 - 0.6, 0, 1)
    thread = np.clip((np.sin(uu * np.pi * 250) * 0.5 + 0.5) * 0.5 + (np.sin(vv * np.pi * 170) * 0.5 + 0.5) * 0.5, 0, 1)
    c = c * (0.90 + 0.08 * thread + 0.05 * np.clip(fold, 0, 1))[..., None]
    put('linen', np.clip(c, 0, 255), weave * 1.2 + thread * 1.1 + fold * 7.0, (~(fray | thin)).astype(float))

    # shawl: heavier linen; secondary wrinkles run along the folds (u = round her, v = across the folds)
    x, y, w, h = R['shawl']
    yy, xx = np.mgrid[0:h, 0:w]
    weave = fbm(w, h, 420, 30, 40) * 0.5 + fbm(w, h, 30, 190, 41) * 0.5
    wrn = np.zeros((h, w))
    for per, seed, amp, slant in ((23.0, 42, 1.0, 0.055), (37.0, 52, 0.8, -0.085)):
        ph = (yy + xx * slant + (fbm(w, h, 9, 5, seed) - 0.5) * 70) / per
        wrn += amp * np.abs(np.sin(ph * np.pi)) ** 0.5 * np.clip(fbm(w, h, 14, 7, seed + 3) * 2.6 - 0.85, 0, 1)
    c = mix((224, 211, 182), (240, 230, 206), np.clip((weave - 0.35) * 2.0, 0, 1)) * (0.93 + 0.10 * fbm(w, h, 6, 4, 43))[..., None]
    ff = ((1 - yy / h) * 6.0) % 1.0
    band = np.minimum(5, ((1 - yy / h) * 6.0).astype(int))
    ao = np.exp(-(ff / 0.10) ** 2) * (band > 0) + 0.8 * np.exp(-((1 - ff) / 0.16) ** 2) * (band < 5)
    c = c * (1 - np.clip(ao, 0, 1)[..., None] * np.array((0.26, 0.31, 0.38)))
    fine = np.abs(np.sin((yy + xx * 0.13 + (fbm(w, h, 21, 9, 55) - 0.5) * 44) / 9.0 * np.pi)) ** 0.5 * np.clip(fbm(w, h, 24, 10, 56) * 2.6 - 0.9, 0, 1)
    put('shawl', np.clip(c, 0, 255), weave * 0.9 + wrn * 2.4 + fine * 1.4)

    # skin: pale, long sinews running along v, faint veins, grime in the hollows
    x, y, w, h = R['skin']
    warpx = (fbm(w, h, 4, 5, 16) - 0.5) * 60
    uu = np.arange(w)[None, :] + warpx
    ten = np.abs(np.sin(uu * np.pi * 14 / 410.0)) ** 6 * np.clip(fbm(w, h, 9, 4, 17) * 2 - 0.55, 0, 1)
    mott = fbm(w, h, 14, 30, 18); fine = fbm(w, h, 120, 160, 19); vein = np.exp(-((fbm(w, h, 8, 8, 20) - 0.5) / 0.018) ** 2)
    c = mix((178, 148, 128), (226, 204, 180), mott) * (0.92 + 0.14 * fine)[..., None] * (0.94 + 0.12 * ten)[..., None]
    c = mix((0, 0, 0), (1, 1, 1), vein) * (np.array((138, 116, 116.0)) - c) * 0.55 + c
    put('skin', np.clip(c, 0, 255), ten * 1.3 + fine * 0.35 + vein * 1.1)
    # the hands: warm, mottled, fine veins on the back, ruddy knuckles and finger joints (v: up = towards the finger tips)
    x, y, w, h = R['hand']
    yy, xx = np.mgrid[0:h, 0:w]
    mott = fbm(w, h, 9, 22, 61); fine = fbm(w, h, 90, 170, 62)
    c = mix((180, 146, 122), (224, 198, 172), mott) * (0.91 + 0.17 * fine)[..., None]
    wob = (fbm(w, h, 6, 8, 63) - 0.5)
    vn = np.zeros((h, w))
    for x0, amp, ph in ((0.34, 0.07, 0.3), (0.52, 0.09, 2.0), (0.70, 0.06, 4.1)):
        d = xx / w - x0 - amp * np.sin(yy / h * 9 + ph) - wob * 0.10
        vn = np.maximum(vn, np.exp(-(d / 0.016) ** 2) * np.clip((0.47 - yy / h) * 8, 0, 1))
    c += (np.array((128, 122, 130.0)) - c) * (0.50 * vn)[..., None]
    red = np.zeros((h, w))
    for v0, amp in ((0.47, 1.0), (0.62, 0.7), (0.74, 0.55), (0.84, 0.35)):
        red += amp * np.exp(-((yy / h - v0 - wob * 0.04) / 0.022) ** 2)
    c += (np.array((168, 104, 90.0)) - c) * np.clip(red * (0.25 + 0.55 * fbm(w, h, 16, 30, 64)), 0, 0.6)[..., None]
    crease = np.abs(np.sin(yy / h * 90 + wob * 9)) ** 14 * np.clip(red, 0, 1)
    c *= (1 - 0.22 * crease)[..., None]
    put('hand', np.clip(c, 0, 255), fine * 0.5 + vn * 2.0 - crease * 1.2 + mott * 0.4)

    # bust: cloth wound tight over head and face, warm bare skin below the jaw (cylindrical, see upper.bust_uv)
    x, y, w, h = R['bust']
    yy, xx = np.mgrid[0:h, 0:w]
    uu = xx / (w - 1) * 2 - 1
    a = np.sign(uu) * np.abs(uu) ** (1 / 0.72) * np.pi
    z = np.interp(yy / (h - 1), (0.0, 0.24, 0.45, 1.0), (2.34, 2.66, 2.90, 3.21))
    z0 = z - 0.055
    g = lambda v, s: np.exp(-(v / s) ** 2)
    sm = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
    lx = np.sin(a) * np.interp(z, (2.34, 2.66, 2.74, 2.86, 2.93, 3.0, 3.15), (.15, .09, .046, .040, .055, .075, .07))
    front = sm((np.cos(a) - 0.1) / 0.4)
    weave = fbm(w, h, 420, 30, 24) * 0.5 + fbm(w, h, 40, 260, 25) * 0.5
    blot = fbm(w, h, 9, 7, 26)
    # cloth
    cloth = mix((214, 203, 178), (242, 235, 216), np.clip((weave - 0.35) * 2.0, 0, 1)) * (0.93 + 0.11 * blot)[..., None]
    wr = np.zeros((h, w))
    wob = (fbm(w, h, 11, 9, 27) - 0.5) * 0.010
    az = np.abs(a) * np.sign(a)
    for zc, sl, a0, aw, dp in ((3.088, 0.022, 0.0, 2.4, 1.0), (3.047, -0.030, -0.5, 1.6, 0.7), (3.000, 0.042, 0.3, 1.9, 0.8), (2.962, -0.036, -0.2, 2.0, 0.9),
                               (2.945, 0.048, 0.7, 1.2, 0.6), (3.118, -0.018, 1.2, 2.2, 0.8), (2.905, 0.020, -0.9, 1.3, 0.6)):
        line = z0 - (zc + sl * (az - a0) + wob)
        fall = g(az - a0, aw)
        wr += dp * fall * (g(line, 0.0040) - 0.7 * g(line + 0.0080, 0.0060))
    eyes = front * g(np.abs(lx) - 0.031, 0.015) * g(z0 - 3.010, 0.010)
    lipline = front * g(lx, 0.012) * g(z0 - 2.9205 - 6.0 * lx ** 2 * -1, 0.0016)
    lips = front * g(lx, 0.012) * g(z0 - 2.920, 0.008)
    nost = front * g(np.abs(lx) - 0.008, 0.004) * g(z0 - 2.946, 0.0028)
    cloth *= (1 + 0.030 * wr)[..., None]
    cloth = mix(cloth[..., :] * 0 + 1, (1, 1, 1), eyes) * cloth
    cloth += (np.array((168, 138, 112.0)) - cloth) * (0.46 * eyes + 0.30 * lips + 0.55 * lipline + 0.45 * nost)[..., None]
    chgt = weave * 1.5 + wr * 1.3
    # skin
    mott = fbm(w, h, 26, 16, 44); fine = fbm(w, h, 300, 180, 45)
    skin = mix((176, 150, 134), (215, 192, 172), mott) * (0.94 + 0.11 * fine)[..., None]
    k = np.clip((z - 2.678) / 0.235, 0, 1)
    xs = 0.015 + 0.030 * k ** 1.25
    fade = sm((z - 2.668) / 0.03) * sm((2.93 - z) / 0.03) * front
    skin *= (1 + 0.07 * g(np.abs(lx) - xs, 0.006) * fade - 0.10 * g(np.abs(lx) - xs - 0.013, 0.007) * fade)[..., None]
    lines = np.zeros((h, w))
    for zc, curv, per in ((2.868, 1.6, 0.0), (2.832, 2.4, 1.0), (2.797, 1.9, 2.0), (2.762, 3.0, 3.0), (2.727, 2.2, 4.0)):
        line = z - (zc + curv * lx ** 2 + wob * 0.8)
        lines += g(line, 0.0016) * np.clip(fbm(w, h, 14, 4, 46 + int(per)) * 2.4 - 0.7, 0, 1)
    skin += (np.array((140, 100, 82.0)) - skin) * (0.30 * lines * front)[..., None]
    zc = 2.648 + 0.10 * np.clip(np.abs(lx) - 0.02, 0, 1)
    shade = g(lx, 0.014) * g(z - 2.668, 0.014) + 0.7 * g(z - zc - 0.028, 0.012) * g(np.abs(lx) - 0.085, 0.04)
    skin += (np.array((136, 98, 84.0)) - skin) * (0.42 * shade * front)[..., None]
    skin *= (1 + 0.08 * g(z - zc, 0.006) * sm((np.abs(lx) - 0.012) / 0.012) * front)[..., None]
    shgt = fine * 0.4 + mott * 0.6 - lines * 0.9 * front
    # the cloth ends under the jaw, higher at the back, with a soft hem
    edge = np.interp(np.abs(a), (0, 1.0, 1.8, 3.14), (2.921, 2.938, 2.962, 2.975)) + wob * 0.7
    k = sm((z - edge + 0.004) / 0.008)
    c = skin * (1 - k[..., None]) + cloth * k[..., None]
    c *= (1 - 0.20 * g(z - edge + 0.007, 0.006))[..., None]
    put('bust', np.clip(c, 0, 255), shgt * (1 - k) + chgt * k + 1.2 * g(z - edge - 0.003, 0.004))

    x, y, w, h = R['wood']
    g = fbm(w, h, 24, 4, 25); kn = fbm(w, h, 6, 24, 26)
    put('wood', mix((52, 36, 22), (128, 94, 58), np.clip((g - 0.3) * 2, 0, 1)) * (0.8 + 0.4 * kn)[..., None], g * 4 + kn * 2)
    x, y, w, h = R['metal']
    a = fbm(w, h, 10, 20, 27); sc = fbm(w, h, 90, 6, 28)
    edge = np.clip((np.abs(np.arange(w) / w - 0.5) * 2 - 0.8) * 5, 0, 1)[None, :]
    c = mix((68, 66, 62), (138, 130, 116), a) * (0.85 + 0.3 * sc)[..., None]
    c = c + (np.array((190, 186, 176.0)) - c) * (edge * np.clip(sc * 2 - 0.6, 0, 1))[..., None]
    put('metal', np.clip(c, 0, 255), a * 3 + sc * 1.5)
    x, y, w, h = R['ribbon']
    a = fbm(w, h, 64, 8, 29); b = fbm(w, h, 8, 120, 30)
    put('ribbon', mix((108, 12, 10), (190, 28, 22), a * 0.6 + b * 0.4), a + b * 1.5)

    def patch(name):
        x, y, w, h = R[name]
        return col[y:y + h, x:x + w, :3]
    for name in ('straw', 'inner'):
        p = patch(name)
        lum = p.mean(axis=2, keepdims=True)
        p *= np.clip(0.62 + 0.40 * lum / 180.0, 0.7, 1.14)          # darker gaps, the lit fibres keep their gold
        p *= np.array((0.98, 0.92, 0.70))
    for name in ('linen', 'shawl'):
        p = patch(name)
        p *= np.array((0.96, 0.92, 0.80))
    # the face: softer eyes and mouth, and the weave of the cloth over it
    p = patch('bust')
    h, w = p.shape[:2]
    soft = p.copy()
    for axis in (0, 1):
        for _ in range(3):
            soft = sum(np.roll(soft, s, axis) for s in range(-7, 8)) / 15
    cloth = np.clip((p.mean(axis=2) - 165) / 45.0, 0, 1)[..., None]     # only where the linen is, not the neck
    p[:] = p * (1 - 0.45 * cloth) + soft * 0.45 * cloth
    yy, xx = np.mgrid[0:h, 0:w]
    weave = (np.sin(xx * np.pi / 3.0) * 0.5 + np.sin(yy * np.pi / 3.0) * 0.5)[..., None]
    p *= 1 + cloth * (0.085 * weave - 0.10)
    np.clip(col[..., :3], 0, 255, out=col[..., :3])

    dx = np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1); dy = np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)
    n = np.dstack((-dx * 0.55, -dy * 0.55, np.ones_like(hgt)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    nrm = np.dstack((n * 0.5 + 0.5, np.ones_like(hgt)))
    return col / 255.0, nrm
