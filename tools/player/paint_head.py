"""Paint the Surveyor's face and hair textures (vector shapes, supersampled).  python3 tools/player/paint_head.py
-> tools/player/head_tex/{face_albedo,face_emit,hair_albedo,hair_emit}.png
Face space = front projection in head metres (before the 1.09 head scale): x in +-0.12, z in 1.56..1.80, +x = the right of a front view."""
import math, os, random
from PIL import Image, ImageDraw, ImageFilter, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'head_tex'); os.makedirs(OUT, exist_ok=True)
S, SS = 2048, 4
N = S * SS
X0, X1, Z0, Z1 = -0.12, 0.12, 1.56, 1.80
K = N / (X1 - X0)                       # pixels per metre
random.seed(7)


def P(x, z):
    return ((x - X0) * K, (Z1 - z) * K)


def curve(pts, n=14):
    """Catmull-Rom through the points (metres) -> dense list of (x, z)"""
    q = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(q) - 2):
        p0, p1, p2, p3 = q[i - 1], q[i], q[i + 1], q[i + 2]
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t ** 3) for d in (0, 1)))
    out.append(tuple(pts[-1]))
    return out


def poly(d, pts, fill):
    d.polygon([P(*p) for p in pts], fill=fill)


def stroke(d, pts, widths, fill, n=14):
    """tapered brush stroke: widths (metres) interpolated along the curve"""
    c = curve(pts, n)
    L, R = [], []
    for i, p in enumerate(c):
        a, b = c[max(0, i - 1)], c[min(len(c) - 1, i + 1)]
        tx, tz = b[0] - a[0], b[1] - a[1]
        l = math.hypot(tx, tz) or 1
        nx, nz = -tz / l, tx / l
        u = i / (len(c) - 1) * (len(widths) - 1)
        j = min(int(u), len(widths) - 2)
        w = (widths[j] + (widths[j + 1] - widths[j]) * (u - j)) / 2
        L.append((p[0] + nx * w, p[1] + nz * w)); R.append((p[0] - nx * w, p[1] - nz * w))
    poly(d, L + R[::-1], fill)


def ell(cx, cz, rx, rz, n=96):
    return [(cx + rx * math.cos(a / n * 6.283185), cz + rz * math.sin(a / n * 6.283185)) for a in range(n)]


def soft(img, pts, colour, alpha, blur, mode='normal'):
    """blurred translucent shape composited onto img (blur in metres)"""
    s = 8                                   # work small, blur, scale up
    m = Image.new('L', (N // s, N // s), 0)
    ImageDraw.Draw(m).polygon([(P(*p)[0] / s, P(*p)[1] / s) for p in pts], fill=int(255 * alpha))
    if blur: m = m.filter(ImageFilter.GaussianBlur(blur * K / s))
    m = m.resize((N, N), Image.BILINEAR)
    layer = Image.new('RGB', (N, N), colour)
    if mode == 'multiply': layer = ImageChops.multiply(img, layer)
    img.paste(layer, (0, 0), m)


SKIN = (180, 168, 168)
img = Image.new('RGB', (N, N), SKIN)
emit = Image.new('RGB', (N // 2, N // 2), (0, 0, 0))

# ---------------- base planes: cool jaw edges, warm cheeks, under-chin
for sx in (-1, 1):
    soft(img, [(sx * 0.052, 1.70), (sx * 0.12, 1.72), (sx * 0.12, 1.56), (sx * 0.012, 1.56), (sx * 0.020, 1.587), (sx * 0.050, 1.618), (sx * 0.064, 1.66)], (176, 150, 164), 0.62, 0.005)
    soft(img, ell(sx * 0.038, 1.646, 0.016, 0.007), (184, 134, 142), 0.18, 0.006)
soft(img, ell(0.0, 1.690, 0.030, 0.018), (196, 184, 182), 0.45, 0.008)
soft(img, ell(0.001, 1.6335, 0.012, 0.004), (194, 180, 178), 0.45, 0.003)

# ---------------- shadow cast by the fringe: forehead to the upper lid, ragged teeth
teeth = [(-0.12, 1.80), (-0.12, 1.66), (-0.076, 1.668)]
for x, z in ((-0.068, 1.690), (-0.060, 1.662), (-0.050, 1.688), (-0.040, 1.670), (-0.031, 1.691), (-0.022, 1.674), (-0.013, 1.688), (-0.002, 1.652),
             (0.008, 1.689), (0.016, 1.676), (0.025, 1.694), (0.040, 1.684), (0.048, 1.697), (0.058, 1.668), (0.066, 1.690), (0.076, 1.662)):
    teeth.append((x, z))
teeth += [(0.12, 1.66), (0.12, 1.80)]
soft(img, teeth, (160, 138, 160), 0.72, 0.0030, 'multiply')
soft(img, [(-0.12, 1.80), (-0.12, 1.715), (-0.04, 1.700), (0.0, 1.708), (0.05, 1.702), (0.12, 1.715), (0.12, 1.80)], (166, 140, 162), 0.55, 0.006, 'multiply')
soft(img, [(-0.085, 1.70), (-0.085, 1.60), (-0.062, 1.60), (-0.066, 1.70)], (165, 138, 166), 0.55, 0.004, 'multiply')
soft(img, [(0.085, 1.70), (0.085, 1.61), (0.066, 1.61), (0.068, 1.70)], (165, 138, 166), 0.45, 0.004, 'multiply')

# ---------------- eyes: large, half lidded, outer corner higher
EYE_Z = 1.6695
INK = (20, 14, 20)
for sx in (-1, 1):
    cx = sx * 0.0345

    def E(dx, dz):                      # dx > 0 = toward the outer corner
        return (cx + sx * dx, EYE_Z + dz)
    soft(img, [E(-0.021, 0.004), E(0.0, 0.014), E(0.024, 0.014), E(0.026, 0.004), E(0.018, -0.010), E(-0.004, -0.014), E(-0.018, -0.008)], (150, 112, 142), 0.55, 0.004)
    # dark rings under the eye
    soft(img, [E(-0.017, -0.008), E(-0.004, -0.0135), E(0.012, -0.0125), E(0.022, -0.005), E(0.012, -0.018), E(-0.006, -0.018)], (122, 84, 122), 0.70, 0.0022)
    d = ImageDraw.Draw(img)
    stroke(d, [E(-0.012, -0.0128), E(0.000, -0.0153), E(0.014, -0.0125)], [0.0001, 0.0009, 0.0001], (140, 98, 128))
    top = [E(-0.0200, -0.0030), E(-0.0120, 0.0014), E(-0.0010, 0.0038), E(0.0110, 0.0052), E(0.0215, 0.0062)]
    bot = [E(0.0215, 0.0062), E(0.0170, -0.0028), E(0.0070, -0.0094), E(-0.0045, -0.0105), E(-0.0145, -0.0076), E(-0.0200, -0.0030)]
    opening = curve(top) + curve(bot)[1:]
    mask = Image.new('L', (N, N), 0); ImageDraw.Draw(mask).polygon([P(*p) for p in opening], fill=255)
    ball = Image.new('RGB', (N, N), (206, 204, 208))
    soft(ball, [E(-0.026, 0.02), E(0.028, 0.02), E(0.028, 0.0030), E(0.008, 0.0015), E(-0.012, -0.001), E(-0.026, -0.006)], (128, 120, 148), 0.95, 0.0016)
    bd = ImageDraw.Draw(ball)
    icx, icz = -0.0012, -0.0004
    R = 0.0092

    def iris_disc(draw, r, col, dz=0.0, rx=1.0):
        poly(draw, ell(*E(icx, icz + dz), r * rx, r), col)
    iris_disc(bd, R + 0.0006, (44, 66, 10))
    iris_disc(bd, R, (116, 208, 0))
    iris_disc(bd, R * 0.90, (158, 238, 0))
    poly(bd, ell(*E(icx, icz - 0.0035), R * 0.66, R * 0.46), (206, 255, 80))
    soft(ball, ell(*E(icx, icz + 0.0068), R * 1.15, R * 0.75), (28, 48, 4), 0.85, 0.0018)
    bd = ImageDraw.Draw(ball)
    bd.line([P(*p) for p in ell(*E(icx, icz), R * 0.56, R * 0.56) + [ell(*E(icx, icz), R * 0.56, R * 0.56)[0]]], fill=(96, 148, 0), width=int(0.0012 * K))
    iris_disc(bd, 0.0031, (10, 16, 4))
    for a in range(14):                  # iris spokes
        an = a / 14 * 6.283 + 0.2
        stroke(bd, [E(icx + math.cos(an) * R * 0.62, icz + math.sin(an) * R * 0.62), E(icx + math.cos(an) * R * 0.88, icz + math.sin(an) * R * 0.88)], [0.0006, 0.0001], (126, 184, 0))
    poly(bd, ell(*E(icx - 0.0034, icz + 0.0018), 0.0017, 0.0017), (250, 255, 240))
    poly(bd, ell(*E(icx + 0.0036, icz - 0.0044), 0.0009, 0.0009), (250, 255, 240))
    img.paste(ball, (0, 0), mask)
    # glow: iris only, clipped by the lids, pupil stays dark
    em = Image.new('RGB', (N, N), (0, 0, 0)); ed = ImageDraw.Draw(em)
    iris_disc(ed, R, (88, 170, 0)); poly(ed, ell(*E(icx, icz - 0.003), R * 0.72, R * 0.55), (140, 232, 0)); iris_disc(ed, 0.0033, (0, 0, 0))
    soft(em, ell(*E(icx, icz + 0.0068), R * 1.15, R * 0.75), (16, 28, 0), 0.85, 0.0018); ed = ImageDraw.Draw(em)
    poly(ed, ell(*E(icx - 0.0034, icz + 0.0018), 0.0017, 0.0017), (200, 220, 180))
    black = Image.new('RGB', (N, N), (0, 0, 0)); black.paste(em, (0, 0), mask)
    emit = ImageChops.add(emit, black.resize((N // 2, N // 2), Image.LANCZOS))
    d = ImageDraw.Draw(img)
    # heavy upper lid with outer wing and clumped lashes
    lid = [E(-0.0208, -0.0042), E(-0.0122, 0.0025), E(-0.0010, 0.0054), E(0.0112, 0.0068), E(0.0220, 0.0071), E(0.0272, 0.0104)]
    stroke(d, lid, [0.0012, 0.0042, 0.0054, 0.0060, 0.0052, 0.0006], INK)
    for a, b, w in ((E(0.0180, 0.0082), E(0.0262, 0.0042), 0.0030), (E(0.0140, 0.0078), E(0.0232, 0.0128), 0.0022), (E(0.0050, 0.0074), E(0.0100, 0.0110), 0.0014),
                    (E(0.0212, 0.0070), E(0.0245, -0.0004), 0.0016)):
        stroke(d, [a, b], [w, 0.0001], INK)
    stroke(d, [E(-0.0165, 0.0105), E(-0.002, 0.0150), E(0.014, 0.0158), E(0.023, 0.0140)], [0.0001, 0.0009, 0.0010, 0.0002], (112, 74, 96))
    stroke(d, [E(0.0222, 0.0050), E(0.0165, -0.0045), E(0.0060, -0.0103), E(-0.0050, -0.0112)], [0.0019, 0.0017, 0.0010, 0.0001], (44, 26, 40))
    stroke(d, [E(-0.0130, -0.0084), E(-0.0185, -0.0052)], [0.0006, 0.0001], (80, 50, 66))
    # thin flat brow, low and tilted
    stroke(d, [E(-0.019, 0.0185), E(-0.004, 0.0230), E(0.012, 0.0262), E(0.029, 0.0245)], [0.0010, 0.0036, 0.0030, 0.0003], (34, 27, 34))

d = ImageDraw.Draw(img)
# ---------------- nose: only a hint
soft(img, [(0.0018, 1.660), (0.0062, 1.6445), (0.0024, 1.6440)], (182, 140, 146), 0.55, 0.0012)
stroke(d, [(0.0054, 1.6458), (0.0022, 1.6432), (-0.0016, 1.6440)], [0.0001, 0.0010, 0.0001], (128, 82, 90))
poly(d, ell(-0.0008, 1.6495, 0.0010, 0.0017), (216, 204, 200))

# ---------------- mouth: wide crooked grin with clenched teeth, right corner (lollipop side) higher
MS = lambda pts: [(x * 0.93, 1.617 + (z - 1.617) * 0.82) for x, z in pts]
up = [(-0.0285, 1.6178), (-0.019, 1.6172), (-0.008, 1.6189), (0.001, 1.6180), (0.012, 1.6200), (0.024, 1.6232), (0.0330, 1.6288)]
lo = [(0.0330, 1.6288), (0.0240, 1.6143), (0.012, 1.6064), (0.000, 1.6042), (-0.012, 1.6064), (-0.022, 1.6120), (-0.0285, 1.6178)]
up, lo = MS(up), MS(lo)
_P = P
P = lambda x, z: _P(0.002 + (x - 0.002) * 0.74, z)      # the whole mouth, narrowed
mouth = curve(up) + curve(lo)[1:]
mm = Image.new('L', (N, N), 0); ImageDraw.Draw(mm).polygon([P(*p) for p in mouth], fill=255)
inside = Image.new('RGB', (N, N), (204, 198, 204)); idr = ImageDraw.Draw(inside)
soft(inside, curve([(-0.040, 1.64), (-0.040, 1.6172), (-0.012, 1.6162), (0.012, 1.6176), (0.040, 1.628), (0.040, 1.64)], 8), (138, 118, 140), 0.9, 0.0008)
soft(inside, ell(-0.027, 1.6170, 0.0075, 0.006), (70, 34, 46), 1.0, 0.0012)
soft(inside, ell(0.031, 1.6265, 0.0065, 0.006), (70, 34, 46), 1.0, 0.0012)
idr = ImageDraw.Draw(inside)
bite = [(-0.0270, 1.6168), (-0.0185, 1.6130), (-0.0150, 1.6142), (-0.012, 1.6122), (-0.001, 1.6112), (0.010, 1.6128), (0.0165, 1.6168), (0.0195, 1.6158), (0.0310, 1.6262)]
stroke(idr, bite, [0.0004, 0.0008, 0.0009, 0.0008, 0.0004], (116, 98, 102), 6)
for x in (-0.0205, -0.0085, -0.0028, 0.0030, 0.0088, 0.0232):
    stroke(idr, [(x + 0.0006, 1.6225), (x - 0.0004, 1.6040)], [0.00012, 0.00038, 0.00012], (168, 154, 162))
for x, dirn, zt, zb in ((-0.0150, -1, 1.6188, 1.6098), (0.0172, -1, 1.6212, 1.6118), (-0.0112, 1, 1.6095, 1.6162), (0.0135, 1, 1.6108, 1.6178)):   # canines
    if dirn < 0:
        poly(idr, [(x - 0.0034, zt), (x + 0.0034, zt), (x + 0.0002, zb)], (224, 220, 222))
        stroke(idr, [(x - 0.0034, zt), (x + 0.0002, zb), (x + 0.0034, zt)], [0.0002, 0.0007, 0.0002], (104, 84, 88), 1)
    else:
        poly(idr, [(x - 0.0026, zt), (x + 0.0026, zt), (x, zb)], (214, 209, 214))
        stroke(idr, [(x - 0.0026, zt), (x, zb), (x + 0.0026, zt)], [0.0001, 0.0006, 0.0001], (136, 118, 126), 1)
img.paste(inside, (0, 0), mm)
d = ImageDraw.Draw(img)
stroke(d, [(-0.0295, 1.6182)] + up[:6] + [(0.0310, 1.6260), (0.0328, 1.6278)], [0.0003, 0.0010, 0.0013, 0.0015, 0.0017, 0.0018, 0.0004], (66, 46, 46))
stroke(d, lo, [0.0012, 0.0009, 0.0007, 0.0009, 0.0010, 0.0010, 0.0006], (78, 56, 56))
stroke(d, [(-0.0306, 1.6204), (-0.0300, 1.6165), (-0.0284, 1.6145)], [0.0001, 0.0005, 0.0001], (130, 98, 100))
stroke(d, [(0.0342, 1.6308), (0.0356, 1.6280), (0.0348, 1.6256)], [0.0001, 0.0005, 0.0001], (130, 98, 100))
stroke(d, [(-0.008, 1.5995), (0.002, 1.5985), (0.011, 1.6000)], [0.0001, 0.0012, 0.0001], (164, 112, 118))
soft(img, [(-0.010, 1.599), (0.012, 1.599), (0.006, 1.594), (-0.005, 1.594)], (176, 136, 146), 0.6, 0.002)
P = _P

# ---------------- reserved patches (bottom corners, outside the face): neck shade ramp, lollipop stick white
d = ImageDraw.Draw(img)
for k in range(64):     # neck: z 1.56..1.60 of the patch column, dark at the top (under the chin)
    t = k / 63
    c = tuple(int(a + (b - a) * t) for a, b in zip((120, 98, 122), (188, 164, 164)))
    d.rectangle([P(-0.119, 1.600 - t * 0.036), P(-0.100, 1.600 - (k + 1.5) / 63 * 0.036)], fill=c)
poly(d, [(0.098, 1.562), (0.119, 1.562), (0.119, 1.578), (0.098, 1.578)], (236, 236, 232))

img.resize((S, S), Image.LANCZOS).save(OUT + '/face_albedo.png')
emit.resize((1024, 1024), Image.LANCZOS).save(OUT + '/face_emit.png')

# ---------------- hair atlas: 16 columns (strand variants); vertical = height on the head (top z 1.90, bottom 1.50)
W = H = 2048
NC = 16
CW = W // NC
hz0, hz1 = 1.50, 1.90


def mixc(a, b, t):
    t = max(0, min(1, t))
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


hair = Image.new('RGB', (W, H), (26, 26, 31))
hemit = Image.new('RGB', (W, H), (0, 0, 0))
hd, he = ImageDraw.Draw(hair), ImageDraw.Draw(hemit)
Y = lambda z: (hz1 - z) / (hz1 - hz0) * H
for c in range(NC):
    x0 = c * CW
    rng = random.Random(100 + c)
    tone = rng.uniform(-1, 1)
    k1 = (0.95, 0.35, 0.65, 0.85, 0.45, 0.55)[c % 6]                    # neighbouring clumps differ, so each lock reads
    bands = [(1.764 + rng.uniform(-0.016, 0.014), 0.027, (80, 89, 90), k1), (1.668 + rng.uniform(-0.022, 0.022), 0.020, (56, 66, 66), rng.uniform(0.15, 0.8))]
    for y in range(0, H, 2):
        z = hz1 - y / H * (hz1 - hz0)
        if c in (12, 13):               # lime inner layer: dark roots, lime below
            col = mixc((32, 40, 22), (136, 188, 8), (1.676 - z) / 0.085)
            he.rectangle([x0, y, x0 + CW, y + 2], fill=mixc((0, 0, 0), (70, 100, 0), (1.662 - z) / 0.085))
        elif c == 15:
            col = (26, 27, 31)
        else:                           # c 14 = the ahoge: v runs root -> tip
            col = mixc((21, 22, 27), (46, 49, 55), 0.45 * (z - 1.58) / 0.22 + 0.3 + tone * 0.4)
            if c != 14:
                for zc, hh, colr, k in bands:
                    col = mixc(col, colr, k * math.exp(-((z - zc) / hh) ** 2))
        hd.rectangle([x0, y, x0 + CW, y + 2], fill=col)
    if c == 14:                         # a thin lit lime edge towards the tip
        for y in range(0, H, 2):
            t = (hz1 - y / H * (hz1 - hz0) - 1.50) / 0.40
            k = max(0.0, min(1.0, (t - 0.35) / 0.35))
            for xa, xb in ((x0, x0 + 34), (x0 + CW - 34, x0 + CW)):
                hd.rectangle([xa, y, xb, y + 2], fill=mixc((30, 32, 34), (170, 228, 0), k))
                he.rectangle([xa, y, xb, y + 2], fill=mixc((0, 0, 0), (120, 165, 0), k))
# one very soft shading across each clump (no lines)
shade = Image.new('L', (W, 1))
for x in range(W):
    u = (x % CW) / CW
    shade.putpixel((x, 0), int(166 + 89 * math.sin(math.pi * u) ** 0.9))
shaded = ImageChops.multiply(hair, shade.resize((W, H)).convert('RGB'))
lime = hair.crop((14 * CW, 0, 15 * CW, H))
hair = shaded; hair.paste(lime, (14 * CW, 0))
hair.resize((1024, 1024), Image.LANCZOS).save(OUT + '/hair_albedo.png')
hemit.resize((512, 512), Image.LANCZOS).save(OUT + '/hair_emit.png')
print('painted', OUT)
