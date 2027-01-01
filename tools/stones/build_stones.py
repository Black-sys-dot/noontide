"""NOONTIDE stone family, fallen sundial obelisk, dry-stone cairns (headless Blender 4.5).
  blender -b --factory-startup -P build_stones.py -- <out_dir> [only: stones,cairn,fallen]
Out: <set>.glb (geometry + UV only) and <set>_{albedo,normal,orm}.jpg. Blender Z up, ground at z = 0."""
import bpy, bmesh, math, sys, os, random, time
import numpy as np
from mathutils import Vector, Matrix, Euler
from PIL import Image

A = sys.argv[sys.argv.index('--') + 1:]
OUT = A[0]
ONLY = A[1].split(',') if len(A) > 1 else ['stones', 'cairn', 'fallen']
os.makedirs(OUT, exist_ok=True)
T0 = time.time()

# ------------------------------------------------------------- noise
def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 1440662683 + seed * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1103515245) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff).astype(np.float32) / float(0xffffff)

def vnoise(p, freq, seed=0):
    q = p * freq + 17.13
    i = np.floor(q).astype(np.int64)
    f = (q - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                r = r + w * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return r

def fbm(p, freq, seed=0, oct=4):
    r, a, n = 0, 0.5, 0
    for o in range(oct):
        r = r + a * vnoise(p, freq * 2 ** o, seed + o * 31)
        n += a
        a *= 0.5
    return r / n

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ------------------------------------------------------------- mesh helpers
PARTS = dict(chalk=0, wood=1, cloth=2, bone=3, horn=4, carved=5)

def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.use_denoising = False
    sc.cycles.device = 'CPU'
    sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 0.6
    return sc

def select(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def mesh_obj(name, verts, faces, part, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    set_part(o, part)
    src = me.uv_layers.new(name='src')
    for p in me.polygons:
        p.use_smooth = smooth
    return o

def set_part(o, part):
    me = o.data
    a = me.attributes.get('part') or me.attributes.new('part', 'FLOAT', 'FACE')
    a.data.foreach_set('value', np.full(len(me.polygons), PARTS[part] if isinstance(part, str) else part, np.float32))

def coords(o):
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)

def set_coords(o, co):
    o.data.vertices.foreach_set('co', np.asarray(co, np.float32).ravel())
    o.data.update()

def apply_mod(o, m):
    select([o])
    bpy.ops.object.modifier_apply(modifier=m.name)

def apply_xf(o):
    select([o])
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def decimate(o, n):
    t = tris(o)
    if t > n:
        m = o.modifiers.new('d', 'DECIMATE')
        m.ratio = n / t
        m.use_collapse_triangulate = True
        apply_mod(o, m)

def dup(o, name):
    d = o.copy()
    d.data = o.data.copy()
    d.name = name
    bpy.context.scene.collection.objects.link(d)
    return d

def sharpen(o, ang=38):
    select([o])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(ang))

def ico(sub):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    v = np.array([p.co[:] for p in bm.verts], np.float32)
    f = [[q.index for q in p.verts] for p in bm.faces]
    bm.free()
    return v, f

def rock(name, seed, dims, cuts=11, sub=6, bed=0.035, part='chalk', rough=1.0, flat_bottom=0.14):
    """broken chalk block: lumpy sphere cut by planes (sharp broken faces), bedding ledges, pitting; min z = 0, bbox = dims"""
    r = random.Random(seed)
    d, F = ico(sub)
    p = d * (1 + 0.55 * (fbm(d, 1.25, seed, 3) - 0.5))[:, None]
    for i in range(cuts):
        n = np.array([r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.55, 1)], np.float32)
        n /= np.linalg.norm(n) + 1e-6
        k = float((p @ n).max()) * r.uniform(0.66, 0.9)
        e = np.maximum(p @ n - k, 0)
        p = p - n[None, :] * (e * 0.96)[:, None]
    mn, mx = p.min(0), p.max(0)
    p = (p - (mn + mx) / 2) / (mx - mn)          # unit box
    rad = p * 2
    L = np.linalg.norm(rad, axis=1, keepdims=True) + 1e-6
    nr = rad / L
    # bedding: thin soft/hard layers that step in and out
    zz = p[:, 2] + 0.12 * p[:, 0] + 0.05 * (fbm(d, 2.5, seed + 3) - 0.5)
    layer = ss(0.42, 0.58, vnoise(np.stack([zz * 9, zz * 0, zz * 0], 1), 1.0, seed + 5))
    side = np.clip(1 - np.abs(nr[:, 2:3]) * 1.4, 0, 1)
    p = p + nr * side * ((layer - 0.5) * bed)[:, None]
    # medium breaks + fine pitting
    ridge = np.abs(fbm(d, 3.2, seed + 7, 3) - 0.5)
    p = p + nr * (rough * (0.09 * (fbm(d, 3.6, seed + 11, 3) - 0.5) - 0.05 * np.maximum(0.06 - ridge, 0) / 0.06 * 0.6
                           + 0.028 * (fbm(d, 11.0, seed + 13, 3) - 0.5)))[:, None]
    mn, mx = p.min(0), p.max(0)
    p = (p - mn) / (mx - mn)
    p[:, 2] = np.maximum(p[:, 2], flat_bottom) - flat_bottom
    p[:, 2] /= (1 - flat_bottom)
    p[:, 0] -= 0.5
    p[:, 1] -= 0.5
    return mesh_obj(name, p * np.array(dims, np.float32), F, part)

def lowpoly(hi, n, ang=38):
    lo = dup(hi, hi.name + '_lo')
    decimate(lo, n)
    sharpen(lo, ang)
    return lo

def unwrap(o, cell):
    """smart project into atlas cell (x, y, w, h) in 0..1"""
    me = o.data
    uv = me.uv_layers.get('atlas') or me.uv_layers.new(name='atlas')
    me.uv_layers.active = uv
    select([o])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(84), island_margin=0.014)
    bpy.ops.object.mode_set(mode='OBJECT')
    u = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers['atlas'].data.foreach_get('uv', u)
    u = u.reshape(-1, 2)
    mn, mx = u.min(0), u.max(0)
    u = (u - mn) / (mx - mn + 1e-9)
    x, y, w, h = cell
    pad = 0.004
    u = u * np.array([w - 2 * pad, h - 2 * pad], np.float32) + np.array([x + pad, y + pad], np.float32)
    me.uv_layers['atlas'].data.foreach_set('uv', u.ravel().astype(np.float32))

def cubewrap(o, cell):
    """six radial (cube-map) charts in the piece's principal frame: no slivers, no overlaps on a star-shaped rock; shelf-packed into the cell"""
    me = o.data
    co = coords(o).astype(np.float64)
    c = (co.max(0) + co.min(0)) / 2
    q = co - c
    _, _, Vt = np.linalg.svd(q - q.mean(0), full_matrices=False)
    q = q @ Vt.T
    mid = (q.max(0) + q.min(0)) / 2
    q = q - mid
    half = (q.max(0) - q.min(0)) / 2 + 1e-6
    n = q / half
    loops = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', loops)
    charts = [[] for _ in range(6)]
    for p in me.polygons:
        cen = n[list(p.vertices)].mean(0)
        ax = int(np.argmax(np.abs(cen)))
        charts[ax * 2 + (cen[ax] > 0)].append(p)
    items = []
    for ci, fs in enumerate(charts):
        if not fs:
            continue
        ax = ci // 2
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        idx = [i for p in fs for i in p.loop_indices]
        v = n[loops[idx]]
        d = np.maximum(np.abs(v[:, ax]), 0.3)
        uv = np.stack([v[:, a] / d * half[a] * (1 if ci % 2 else -1), v[:, b] / d * half[b]], 1)
        uv -= uv.min(0)
        wh = uv.max(0)
        if wh[1] > wh[0]:
            uv = np.stack([uv[:, 1], wh[0] - uv[:, 0]], 1)
            wh = wh[::-1]
        items.append((idx, uv, wh))
    items.sort(key=lambda t: -t[2][1])
    x0, y0, cw, ch = cell
    gap = 0.012

    def pack(s):
        x, y, row, pos = gap * cw, gap * ch, 0, []
        for _, _, wh in items:
            w, h = wh[0] * s, wh[1] * s
            if x + w > cw * (1 - gap):
                x, y, row = gap * cw, y + row + gap * ch, 0
            if w > cw * (1 - 2 * gap):
                return None
            pos.append((x, y))
            x += w + gap * cw
            row = max(row, h)
        return pos if y + row <= ch * (1 - gap) else None

    lo, hi = 0.0, 10.0
    for _ in range(40):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if pack(m) else (lo, m)
    out = np.zeros((len(me.loops), 2), np.float32)
    for (idx, uv, wh), (px, py) in zip(items, pack(lo)):
        out[idx] = uv * lo + (x0 + px, y0 + py)
    layer = me.uv_layers.get('atlas') or me.uv_layers.new(name='atlas')
    me.uv_layers.active = me.uv_layers['atlas']
    me.uv_layers['atlas'].data.foreach_set('uv', out.ravel())

def cells(n, cols, rows):
    return [((i % cols) / cols, (i // cols) / rows, 1 / cols, 1 / rows) for i in range(n)]

# ------------------------------------------------------------- baking
def emit_mat(kind):
    m = bpy.data.materials.new(kind)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    if kind in ('pos', 'nrm', 'point'):
        g = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(g.outputs[{'pos': 'Position', 'nrm': 'True Normal', 'point': 'Pointiness'}[kind]], em.inputs[0])
    elif kind in ('part', 'src'):
        at = nt.nodes.new('ShaderNodeAttribute')
        at.attribute_name = kind
        nt.links.new(at.outputs['Fac' if kind == 'part' else 'Vector'], em.inputs[0])
    return m

def image(name, res):
    im = bpy.data.images.new(name, res, res, alpha=True, float_buffer=True)
    im.colorspace_settings.name = 'Non-Color'
    return im

def arr(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)

def target(objs, mat, img):
    nt = mat.node_tree
    t = nt.nodes.get('T') or nt.nodes.new('ShaderNodeTexImage')
    t.name = 'T'
    t.image = img
    nt.nodes.active = t
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        o.data.uv_layers.active = o.data.uv_layers['atlas']

def bake(lo, mat, img, typ, samples=1, hi=None, **kw):
    bpy.context.scene.cycles.samples = samples
    target([lo], mat, img)
    if hi:
        hi.data.materials.clear()
        hi.data.materials.append(emit_mat('point') if typ == 'EMIT' else bpy.data.materials.new('h'))
        select([hi, lo], lo)
        bpy.ops.object.bake(type=typ, use_selected_to_active=True, cage_extrusion=0.035, max_ray_distance=0.09, margin=6, use_clear=True, **kw)
    else:
        select([lo])
        bpy.ops.object.bake(type=typ, margin=6, use_clear=True, **kw)
    return arr(img)

def join(objs, name):
    ds = [dup(o, name + '_j') for o in objs]
    select(ds)
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    return j

def bake_set(pairs, res, ground=True):
    """pairs: [(hi, lo, home_offset)] built at their own origin. Returns buffers. hi/lo are exploded for the high->low bakes and assembled for AO."""
    for i, (hi, lo, home) in enumerate(pairs):
        off = Vector(((i % 8) * 6.0, (i // 8) * 6.0, 0))
        hi.location = off
        lo.location = off
        apply_xf(hi)
        apply_xf(lo)
    jl = join([p[1] for p in pairs], 'JL')
    jh = join([p[0] for p in pairs], 'JH')
    for hi, lo, home in pairs:
        hi.hide_render = lo.hide_render = True
    G = {}
    jh.hide_render = False
    G['point'] = bake(jl, emit_mat('nm'), image('point', res), 'EMIT', 1, hi=jh)
    G['nm'] = bake(jl, bpy.data.materials.new('n'), image('nm', res), 'NORMAL', 4, hi=jh, normal_space='TANGENT') if False else None
    m = bpy.data.materials.new('n'); m.use_nodes = True
    G['nm'] = bake(jl, m, image('nm', res), 'NORMAL', 4, hi=jh, normal_space='TANGENT')
    bpy.data.objects.remove(jl)
    bpy.data.objects.remove(jh)
    # assembled
    for i, (hi, lo, home) in enumerate(pairs):
        off = Vector(((i % 8) * 6.0, (i // 8) * 6.0, 0))
        lo.location = Vector(home) - off
        apply_xf(lo)
    jl = join([p[1] for p in pairs], 'JA')
    jl.hide_render = False
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.01))
        gp = bpy.context.object
    for k in ('pos', 'nrm', 'part', 'src'):
        G[k] = bake(jl, emit_mat(k), image(k, res), 'EMIT', 1)
    am = bpy.data.materials.new('ao'); am.use_nodes = True
    G['ao'] = bake(jl, am, image('ao', res), 'AO', 48)
    if ground:
        bpy.data.objects.remove(gp)
    for i, (hi, lo, home) in enumerate(pairs):   # lows back to their own origin for export
        lo.location = -Vector(home)
        apply_xf(lo)
    return G, jl

# ------------------------------------------------------------- painting
def srgb(r, g, b):
    return np.array([r, g, b], np.float32) / 255

def mix(a, b, t):
    return a + (b - a) * t[..., None]

LICHEN = [1.0]   # cairns turn it down: on small slabs the ochre read as orange stone

def paint(G, res, height_fn=None):
    P = G['pos'][..., :3]
    N = G['nrm'][..., :3]
    N = N / (np.linalg.norm(N, axis=2, keepdims=True) + 1e-6)
    ids = np.rint(G['part'][..., 0]).astype(np.int32)
    cov = G['pos'][..., 3] > 0.5
    ao = np.clip(G['ao'][..., 0], 0, 1)
    pt = G['point'][..., 0]
    edge = ss(0.52, 0.66, pt)
    crev = ss(0.48, 0.36, pt)
    alb = np.zeros((res, res, 3), np.float32)
    rough = np.full((res, res), 0.92, np.float32)
    metal = np.zeros((res, res), np.float32)
    height = np.zeros((res, res), np.float32)     # painted detail, metres
    up = np.clip(N[..., 2], 0, 1)
    n1, n2, n3, n4 = fbm(P, 2.3, 1), fbm(P, 7.0, 2), fbm(P, 24.0, 3, 3), fbm(P, 70.0, 4, 2)
    # ---- one chalk / limestone colour family (chalk and carved stone share it)
    st = (ids == 0) | (ids == 5)
    c = mix(np.broadcast_to(srgb(192, 180, 154), alb.shape), srgb(160, 146, 118), ss(0.42, 0.66, n1))
    c = mix(c, srgb(208, 199, 178), ss(0.52, 0.72, n2) * 0.8)
    c = mix(c, srgb(178, 154, 110), ss(0.56, 0.74, fbm(P, 1.4, 9)) * 0.55 * LICHEN[0])              # iron-tan bloom, faint
    c = mix(c, srgb(222, 215, 197), edge * (0.45 + 0.55 * ss(0.35, 0.65, n3)))           # fresh worn arrises
    c = mix(c, srgb(104, 91, 68), np.clip(crev * 0.75 + ss(0.62, 0.35, ao) * 0.35, 0, 1))
    c = c * (0.90 + 0.20 * n3)[..., None]
    c = mix(c, srgb(94, 84, 66), ss(0.70, 0.80, n4) * 0.55)                              # pits
    lich = ss(0.57, 0.66, fbm(P, 4.2, 21) + 0.22 * (n3 - 0.5) + 0.10 * up - 0.04) * ss(-0.25, 0.35, N[..., 2]) * LICHEN[0]
    lc = mix(np.broadcast_to(srgb(160, 126, 62), alb.shape), srgb(182, 152, 86), ss(0.4, 0.7, n3))
    c = mix(c, lc, lich * (0.55 + 0.4 * ss(0.4, 0.6, n4)))
    grey = ss(0.61, 0.68, fbm(P, 5.5, 33) + 0.2 * (n4 - 0.5)) * up
    c = mix(c, srgb(122, 120, 100), grey * 0.6)
    alb[st] = c[st]
    height[st] = ((n3 - 0.5) * 0.008 + (n4 - 0.5) * 0.004 - ss(0.70, 0.80, n4) * 0.004 + lich * 0.002)[st]
    # cracks
    cr = np.abs(fbm(P + (fbm(P, 3.0, 61)[..., None]) * 0.35, 2.6, 60) - 0.5)
    crk = ss(0.014, 0.0, cr) * ss(0.45, 0.6, fbm(P, 1.1, 62))
    alb[st] = mix(alb, srgb(112, 100, 80), crk * 0.38)[st]
    height[st] -= (crk * 0.006)[st]
    # ---- wood, cloth, bone, horn
    grain = fbm(P * np.array([38, 38, 2.2], np.float32), 1.0, 71)
    wd = mix(np.broadcast_to(srgb(122, 104, 82), alb.shape), srgb(158, 146, 126), ss(0.4, 0.65, n2))
    wd = mix(wd, srgb(62, 50, 38), ss(0.56, 0.68, grain))
    m = ids == 1; alb[m] = wd[m]; height[m] = ((grain - 0.5) * -0.006)[m]
    weave = 0.5 + 0.5 * np.sin(P[..., 0] * 900) * np.sin(P[..., 2] * 900)
    cl = mix(np.broadcast_to(srgb(150, 122, 82), alb.shape), srgb(178, 158, 120), ss(0.45, 0.7, n2))
    cl = mix(cl, srgb(106, 86, 58), ss(0.55, 0.72, n1) * 0.7) * (0.92 + 0.12 * weave)[..., None]
    m = ids == 2; alb[m] = cl[m]; rough[m] = 0.97
    bn = mix(np.broadcast_to(srgb(234, 228, 210), alb.shape), srgb(210, 201, 178), ss(0.44, 0.68, n2))
    bn = mix(bn, srgb(120, 108, 86), crev * 0.35)
    m = ids == 3; alb[m] = bn[m]; height[m] = ((n4 - 0.5) * 0.002)[m]; rough[m] = 0.7
    ring = 0.5 + 0.5 * np.sin(G['src'][..., 1] * 190 + n2 * 6)
    hn = mix(np.broadcast_to(srgb(112, 98, 76), alb.shape), srgb(150, 136, 108), ss(0.3, 0.9, ring))
    m = ids == 4; alb[m] = hn[m]; height[m] = (ring * 0.004)[m]; rough[m] = 0.6
    if height_fn:
        height_fn(G, alb, height)
    ao = np.where((ids == 3) | (ids == 4), np.maximum(ao, 0.8), ao)   # the skull's thin shells baked near black
    return alb, rough, metal, height, ao, cov

def save(a, path, q=92):
    # Blender rows run bottom-up; glTF UVs are top-left and the game loads with flipY=false -> flip to image order
    Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=q, subsampling=0)

def finish(name, pairs, res, height_fn=None, extra=()):
    G, jl = bake_set(pairs, res)
    alb, rough, metal, height, ao, cov = paint(G, res, height_fn)
    # normal: baked high->low, then the painted height on top (Cycles bump bake)
    nmimg = image('nmf', res)
    nmimg.pixels.foreach_set(G['nm'].ravel())
    him = image('h', res)
    hh = np.ones((res, res, 4), np.float32)
    hh[..., :3] = (height * 10 + 0.5)[..., None]
    him.pixels.foreach_set(hh.ravel())
    m = bpy.data.materials.new('comb'); m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    t1 = nt.nodes.new('ShaderNodeTexImage'); t1.image = nmimg
    nmap = nt.nodes.new('ShaderNodeNormalMap'); nmap.uv_map = 'atlas'
    nt.links.new(t1.outputs[0], nmap.inputs['Color'])
    t2 = nt.nodes.new('ShaderNodeTexImage'); t2.image = him
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 1.0; bump.inputs['Distance'].default_value = 0.1
    nt.links.new(t2.outputs[0], bump.inputs['Height'])
    nt.links.new(nmap.outputs[0], bump.inputs['Normal'])
    nt.links.new(bump.outputs[0], bsdf.inputs['Normal'])
    nf = bake(jl, m, image('nout', res), 'NORMAL', 4, normal_space='TANGENT')[..., :3]
    nf[~(G['nm'][..., 3] > 0.01)] = (0.5, 0.5, 1.0)
    save(alb * (0.82 + 0.18 * ao)[..., None], f'{OUT}/{name}_albedo.jpg', 90)
    save(nf, f'{OUT}/{name}_normal.jpg', 93)
    save(np.stack([ao, rough, metal], 2), f'{OUT}/{name}_orm.jpg', 88)
    bpy.data.objects.remove(jl)
    # export lows (+ extra LODs)
    objs = [p[1] for p in pairs] + list(extra)
    for o in objs:
        o.data.materials.clear()
        u = o.data.uv_layers
        if 'src' in u:
            u.remove(u['src'])
        o.hide_render = False
    select(objs)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', use_selection=True, export_yup=True, export_materials='NONE', export_texcoords=True, export_normals=True, export_attributes=False)
    print('DONE', name, 'TRIS', {o.name: tris(o) for o in objs}, f'{time.time() - T0:.0f}s', flush=True)

# ------------------------------------------------------------- 1. stone family
def build_stones():
    LICHEN[0] = 1.0
    scene()
    # (dims w, d, h), cuts. s0-s3 boulders, s4 tall broken block, s5 low wide rock, s6 flat bedding slab (seat), s7 sharp shard
    spec = [((1.0, 0.9, 0.78), 11), ((0.92, 1.0, 0.95), 13), ((1.15, 0.85, 0.62), 10), ((0.95, 0.9, 0.85), 16),
            ((0.8, 0.7, 1.15), 12), ((1.3, 1.05, 0.5), 10), ((1.15, 0.85, 0.36), 12), ((0.75, 0.62, 0.9), 15)]
    cl = cells(9, 3, 3)
    pairs, lods = [], []
    for i, (dims, cuts) in enumerate(spec):
        hi = rock(f's{i}', 100 + i * 7, dims, cuts=cuts, bed=0.07 if i in (1, 4, 6) else 0.04)
        lo = lowpoly(hi, 1300)
        cubewrap(lo, cl[i])
        lo.name = f's{i}_l0'
        pairs.append((hi, lo, ((i % 4) * 2.6, (i // 4) * 2.6, 0)))
    for i, (_, lo, _) in enumerate(pairs):
        for lv, n in ((1, 280), (2, 64)):
            d = dup(lo, f's{i}_l{lv}')
            decimate(d, n)
            sharpen(d, 45)
            lods.append(d)
    for d in lods:
        d.hide_render = True
    finish('stones', pairs, 2048, extra=lods)

# ------------------------------------------------------------- 2. cairns
def tube(name, pts, radii, sides, part, src_len=True):
    pts = [Vector(p) for p in pts]
    V, F, U = [], [], []
    side = None
    length = 0
    lens = []
    for i, p in enumerate(pts):
        length += (p - pts[i - 1]).length if i else 0
        lens.append(length)
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = (t.orthogonal() if side is None else side - t * side.dot(t)).normalized()
        b = t.cross(side)
        for k in range(sides):
            a = k / sides * math.tau
            V.append(p + (side * math.cos(a) + b * math.sin(a)) * radii[i])
    n = len(pts)
    for i in range(n - 1):
        for k in range(sides):
            a, c = i * sides + k, i * sides + (k + 1) % sides
            F.append((a, c, c + sides, a + sides))
            U.append((lens[i], lens[i], lens[i + 1], lens[i + 1]))
    F.append(tuple(range(sides))[::-1]); U.append(tuple([0] * sides))
    F.append(tuple(range((n - 1) * sides, n * sides))); U.append(tuple([lens[-1]] * sides))
    o = mesh_obj(name, V, F, part)
    flat = [c for f in U for v in f for c in (0.0, v)]
    o.data.uv_layers['src'].data.foreach_set('uv', np.array(flat, np.float32))
    return o

def src_attr(o):
    """copy the 'src' uv into a corner vector attribute 'src' is impossible (same name) -> keep uv layer; the Attribute node reads it by name"""

def build_cairns():
    LICHEN[0] = 0.3
    scene()
    items = []   # (hi, lo, home, group)
    for v in range(3):
        r = random.Random(500 + v)
        z, W = 0.0, 0.70
        n = [9, 8, 10][v]
        raw = [r.uniform(0.7, 1.3) for _ in range(n)]
        hs = [h * (1.02 / sum(raw)) for h in raw]
        lean = (r.uniform(-0.05, 0.05), r.uniform(-0.05, 0.05))
        placed = []
        for i in range(n):
            t = i / (n - 1)
            w = W * (1 - 0.55 * t ** 1.15) * r.uniform(0.9, 1.1)
            per = 1 if w < 0.45 else (2 if r.random() < 0.75 else 1)
            for k in range(per):
                ww = w if per == 1 else w * r.uniform(0.55, 0.68)
                hi = rock(f'c{v}_{i}_{k}', 900 + v * 100 + i * 3 + k, (ww, ww * r.uniform(0.68, 0.95), hs[i] * (1.22 if per == 1 else r.uniform(1.0, 1.28))), cuts=12, sub=5, bed=0.09, rough=0.8, flat_bottom=0.1)
                ang = r.uniform(0, math.tau)
                ox = lean[0] * t * 2 + r.uniform(-0.03, 0.03) + (0 if per == 1 else (k - 0.5) * w * 0.52)
                oy = lean[1] * t * 2 + r.uniform(-0.035, 0.035)
                rot = Euler((r.uniform(-0.09, 0.09), r.uniform(-0.09, 0.09), ang if per == 1 else r.uniform(-0.3, 0.3)))
                co = coords(hi) @ np.array(rot.to_matrix(), np.float32).T + np.array((ox, oy, z - 0.012), np.float32)
                set_coords(hi, co)
                placed.append(hi)
            z += hs[i] * 0.93
        top = z
        # wedge stones round the foot
        for k in range(6):
            a = k / 6 * math.tau + r.uniform(-0.3, 0.3)
            s = r.uniform(0.11, 0.2)
            hi = rock(f'c{v}_f{k}', 1300 + v * 10 + k, (s * 1.3, s, s * 0.6), cuts=9, sub=4, rough=0.8)
            set_coords(hi, coords(hi) + np.array((math.cos(a) * 0.34, math.sin(a) * 0.3, -0.02), np.float32))
            placed.append(hi)
        stones = []
        for i, hi in enumerate(placed):
            lo = lowpoly(hi, 190)
            stones.append((hi, lo))
        # stake: crooked weathered pole wedged in the top, with a notch cap
        sx, sy = lean[0] * 2, lean[1] * 2
        tipz = top + [0.48, 0.55, 0.42][v]
        tx, ty = sx + r.uniform(-0.08, 0.08), sy + r.uniform(-0.08, 0.08)
        pts = [(sx, sy, top - 0.3), (sx + (tx - sx) * 0.35 + 0.012, sy + (ty - sy) * 0.3, top + 0.1), (sx + (tx - sx) * 0.7 - 0.008, sy + (ty - sy) * 0.72, top + (tipz - top) * 0.65), (tx, ty, tipz)]
        stake = tube(f'c{v}_stake', pts, [0.032, 0.03, 0.027, 0.022], 7, 'wood')
        sharpen(stake, 50)
        # cloth: a faded strip knotted under the tip, hanging and lifting a little
        knot = Vector(pts[3]) + Vector((0, 0, -0.07))
        V, F = [], []
        L, Wc, ns = 0.5 if v != 2 else 0.4, 0.105, 14
        for i in range(ns + 1):
            u = i / ns
            cx = knot.x + 0.03 + L * u * 0.72
            cy = knot.y + math.sin(u * 7 + v) * 0.035 * u
            cz = knot.z - L * 0.55 * u ** 1.6 + math.sin(u * 11) * 0.012
            hw = Wc / 2 * (1 - 0.35 * u) * (1 + 0.12 * math.sin(u * 23))
            V.append((cx, cy + math.sin(u * 13) * 0.014, cz + hw))
            V.append((cx - 0.015 * math.sin(u * 9), cy - math.sin(u * 13) * 0.014, cz - hw * (1.0 if i < ns else 0.2)))
        for i in range(ns):
            F.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2))
        cloth = mesh_obj(f'c{v}_cloth', V, F, 'cloth')
        m = cloth.modifiers.new('s', 'SOLIDIFY'); m.thickness = 0.006; m.offset = 0
        apply_mod(cloth, m)
        set_part(cloth, 'cloth')
        wrap = tube(f'c{v}_knot', [knot + Vector((0, 0, -0.045)), knot + Vector((0, 0, 0.045))], [0.04, 0.038], 8, 'cloth')
        for ex in (stake, cloth, wrap):
            stones.append((dup(ex, ex.name + '_h'), ex))
        items.append(stones)
    # ram skull (kingCairn only)
    r = random.Random(77)
    blobs = []
    def ell(c, s):
        d, F = ico(4)
        o = mesh_obj('e', d * np.array(s, np.float32) + np.array(c, np.float32), F, 'bone')
        blobs.append(o)
    ell((0, -0.02, 0.085), (0.082, 0.085, 0.07))                       # cranium
    for i in range(7):
        t = i / 6
        ell((0, 0.04 + 0.16 * t, 0.085 - 0.045 * t), (0.062 - 0.035 * t, 0.045, 0.045 - 0.022 * t))   # face
    for sx in (-1, 1):
        ell((sx * 0.062, 0.035, 0.095), (0.032, 0.038, 0.032))          # orbit rim
    select(blobs)
    bpy.ops.object.join()
    sk = bpy.context.view_layer.objects.active
    sk.name = 'skull_b'
    m = sk.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = 0.006; apply_mod(sk, m)
    co = coords(sk)
    for c, rad, depth in (((0.088, 0.045, 0.098), 0.034, 0.045), ((-0.088, 0.045, 0.098), 0.034, 0.045), ((0.018, 0.215, 0.05), 0.022, 0.022), ((-0.018, 0.215, 0.05), 0.022, 0.022)):
        d = np.linalg.norm(co - np.array(c, np.float32), axis=1)
        k = ss(rad, rad * 0.45, d)
        inward = np.array((0, 0.02, 0.07), np.float32) - co
        inward /= np.linalg.norm(inward, axis=1, keepdims=True)
        co = co + inward * (k * depth)[:, None]
    set_coords(sk, co)
    set_part(sk, 'bone')
    sh = dup(sk, 'skull_h')
    decimate(sk, 1100); sharpen(sk, 55)
    horns = []
    for sx in (-1, 1):
        pts, rad = [], []
        for i in range(22):
            t = i / 21
            a = t * 4.6
            R = 0.095 - 0.035 * t
            pts.append((sx * (0.05 + 0.085 * t + 0.02 * math.sin(a)), -0.035 - R * math.sin(a) * 0.9, 0.125 - (0.095 - R * math.cos(a)) * 0.85))
            rad.append(0.027 * (1 - 0.85 * t) + 0.002)
        h = tube(f'horn{sx}', pts, rad, 10, 'horn')
        sharpen(h, 60)
        horns.append(h)
    items.append([(sh, sk)] + [(dup(h, h.name + '_h'), h) for h in horns])
    # atlas: each variant gets a quadrant
    quad = cells(4, 2, 2)
    pairs, names = [], ['c0', 'c1', 'c2', 'skull']
    for gi, group in enumerate(items):
        qx, qy, qw, qh = quad[gi]
        n = len(group)
        cols = math.ceil(math.sqrt(n))
        for i, (hi, lo) in enumerate(group):
            f = cubewrap if lo.data.attributes['part'].data[0].value == 0 else unwrap
            f(lo, (qx + (i % cols) / cols * qw, qy + (i // cols) / cols * qh, qw / cols, qh / cols))
            pairs.append((hi, lo, (gi * 2.0, 0, 0.0 if gi < 3 else 0.0)))
    # bake
    G_objs = finish_groups('cairn', pairs, 2048, items, names)

def finish_groups(name, pairs, res, items, names, height_fn=None):
    """bake all pairs, then join each group's lows into one object named after the group"""
    G, jl = bake_set(pairs, res)
    alb, rough, metal, height, ao, cov = paint(G, res, height_fn)
    nmimg = image('nmf', res); nmimg.pixels.foreach_set(G['nm'].ravel())
    him = image('h', res)
    hh = np.ones((res, res, 4), np.float32); hh[..., :3] = (height * 10 + 0.5)[..., None]
    him.pixels.foreach_set(hh.ravel())
    m = bpy.data.materials.new('comb'); m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    t1 = nt.nodes.new('ShaderNodeTexImage'); t1.image = nmimg
    nmap = nt.nodes.new('ShaderNodeNormalMap'); nmap.uv_map = 'atlas'
    nt.links.new(t1.outputs[0], nmap.inputs['Color'])
    t2 = nt.nodes.new('ShaderNodeTexImage'); t2.image = him
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Distance'].default_value = 0.1
    nt.links.new(t2.outputs[0], bump.inputs['Height'])
    nt.links.new(nmap.outputs[0], bump.inputs['Normal'])
    nt.links.new(bump.outputs[0], bsdf.inputs['Normal'])
    nf = bake(jl, m, image('nout', res), 'NORMAL', 4, normal_space='TANGENT')[..., :3]
    nf[~(G['nm'][..., 3] > 0.01)] = (0.5, 0.5, 1.0)
    save(alb * (0.80 + 0.20 * ao)[..., None], f'{OUT}/{name}_albedo.jpg', 90)
    save(nf, f'{OUT}/{name}_normal.jpg', 93)
    save(np.stack([ao, rough, metal], 2), f'{OUT}/{name}_orm.jpg', 88)
    bpy.data.objects.remove(jl)
    i = 0
    out = []
    for gi, group in enumerate(items):
        lows = [pairs[i + k][1] for k in range(len(group))]
        i += len(group)
        for o in lows:
            o.data.materials.clear()
            u = o.data.uv_layers
            if 'src' in u:
                u.remove(u['src'])
            o.hide_render = False
        select(lows)
        if len(lows) > 1:
            bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = names[gi]
        out.append(j)
    select(out)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', use_selection=True, export_yup=True, export_materials='NONE', export_texcoords=True, export_normals=True, export_attributes=False)
    print('DONE', name, 'TRIS', {o.name: tris(o) for o in out}, f'{time.time() - T0:.0f}s', flush=True)

# ------------------------------------------------------------- 3. the fallen sundial obelisk
def shaft(name, seed, L, w0, w1, jag0=0.0, jag1=0.0, tip=0.0, cuts=70):
    """square tapered obelisk piece along +z from 0 to L; broken ends jagged; chipped arrises; src uv = (face lateral, metres)"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    bm.verts.index_update(); bm.faces.index_update()
    v = np.array([p.co[:] for p in bm.verts], np.float32)
    F = [[q.index for q in f.verts] for f in bm.faces]
    nf = [f.normal.copy() for f in bm.faces]
    bm.free()
    u, w, t = v[:, 0], v[:, 1], (v[:, 2] + 1) / 2
    z = t * L
    wid = w0 + (w1 - w0) * t
    if tip:
        wid = wid * np.clip((L - z) / tip, 0.04, 1.0)
    p = np.stack([u * wid / 2, w * wid / 2, z], 1)
    # chipped edges
    corner = ss(0.72, 1.0, np.minimum(np.abs(u), np.abs(w)))
    chip = ss(0.38, 0.72, fbm(p, 3.1, seed + 1))
    p[:, :2] *= (1 - corner * (0.03 + 0.2 * chip))[:, None]
    # broken ends
    brk = fbm(np.stack([p[:, 0], p[:, 1], p[:, 0] * 0], 1), 2.6, seed + 2) - 0.5
    brk2 = fbm(p, 9.0, seed + 3) - 0.5
    p[:, 2] += jag0 * ss(0.30, 0.0, t) * (brk * 1.7 + brk2 * 0.5 + u * 0.35)
    p[:, 2] += jag1 * ss(0.70, 1.0, t) * (brk * 1.7 + brk2 * 0.5 - w * 0.4)
    rad = np.stack([u, w, np.zeros_like(u)], 1)
    rad /= np.linalg.norm(rad, axis=1, keepdims=True) + 1e-5
    p += rad * ((fbm(p, 4.5, seed + 4) - 0.5) * 0.035 + (fbm(p, 16, seed + 5) - 0.5) * 0.014)[:, None]
    o = mesh_obj(name, p, F, 'carved')
    uvs = []
    part = np.zeros(len(F), np.float32)
    for fi, f in enumerate(F):
        n = nf[fi]
        cap = abs(n.z) > 0.7
        part[fi] = 0 if cap else 5
        for vi in f:
            lat = (v[vi, 0] if abs(n.y) > 0.7 else v[vi, 1])
            uvs += [float(lat), float(p[vi, 2]) + (0 if cap else 0)]
    o.data.uv_layers['src'].data.foreach_set('uv', np.array(uvs, np.float32))
    o.data.attributes['part'].data.foreach_set('value', part)
    return o

def glyphs(G, alb, height):
    """carving on the obelisk faces: double border lines, hour bands with square sigils (the language of the standing gnomon)"""
    ids = np.rint(G['part'][..., 0]).astype(np.int32)
    m = ids == 5
    lat, z = G['src'][..., 0][m], G['src'][..., 1][m]
    ax = np.abs(lat)
    groove = np.maximum(ss(0.028, 0.012, np.abs(ax - 0.76)), ss(0.024, 0.01, np.abs(ax - 0.63)))
    inner = (ax < 0.55).astype(np.float32)
    band = z / 0.27 + 0.16 * lat * lat              # curved hour lines
    groove = np.maximum(groove, ss(0.07, 0.025, np.abs(band - np.rint(band))) * inner)
    cz = np.floor(band); cx = np.floor((lat + 0.55) / 0.275)
    fx = (lat + 0.55) / 0.275 - cx; fz = band - cz
    h = lambda k: _hash(cx.astype(np.int64) + 40, cz.astype(np.int64) + 40, np.full(cx.shape, k), 7)
    sig = np.zeros_like(lat)
    box = (fx > 0.2) & (fx < 0.8) & (fz > 0.24) & (fz < 0.76)
    for k, (x0, z0, x1, z1) in enumerate([(0.22, 0.26, 0.78, 0.32), (0.22, 0.47, 0.78, 0.53), (0.22, 0.68, 0.78, 0.74), (0.22, 0.26, 0.29, 0.74), (0.47, 0.26, 0.54, 0.74), (0.71, 0.26, 0.78, 0.74)]):
        on = h(k) > 0.52
        sig = np.maximum(sig, ((fx > x0) & (fx < x1) & (fz > z0) & (fz < z1) & on).astype(np.float32))
    dot = ss(0.11, 0.06, np.hypot(fx - 0.5, fz - 0.5)) * (h(9) > 0.6)
    sig = np.maximum(sig, dot) * inner * box
    g = np.clip(np.maximum(groove, sig), 0, 1)
    P = G['pos'][..., :3][m]
    g = g * (1 - 0.75 * ss(0.52, 0.68, fbm(P, 2.2, 91)))        # weathered away in places
    a = alb[m]
    alb[m] = a * (1 - 0.38 * g)[:, None] + srgb(108, 82, 46) * (0.22 * g)[:, None]
    height[m] = height[m] - 0.009 * g

def place(o, rot, loc):
    co = coords(o) @ np.array(Euler(rot).to_matrix(), np.float32).T + np.array(loc, np.float32)
    set_coords(o, co)

def build_fallen():
    LICHEN[0] = 1.0
    scene()
    items, names = [], ['fallen', 'kingFallen']
    def pieces(big):
        out = []
        if big:   # footprint about 3.0 (x) by 4.0 (y); stump still standing, shaft fallen against it, pyramidion in the grass
            stump = shaft('stump', 11, 2.75, 1.08, 0.94, jag1=0.55)
            place(stump, (math.radians(-7), math.radians(6), 0.25), (-0.35, 1.15, -0.42))
            main = shaft('main', 23, 3.0, 0.9, 0.74, jag0=0.45, jag1=0.4)
            # lying flat beside the stump, bedded in the soil: a propped shaft throws a black pocket under itself that reads as a hole
            place(main, (math.radians(93), math.radians(9), math.radians(-14)), (-0.05, 0.55, 0.24))
            top = shaft('tip', 31, 1.35, 0.72, 0.6, jag0=0.35, tip=0.55, cuts=50)
            place(top, (math.radians(91), math.radians(31), math.radians(58)), (1.5, -1.25, 0.2))
            out += [stump, main, top]
            deb = [((-1.15, 0.35), 0.5), ((0.75, 1.55), 0.42), ((0.6, -0.55), 0.34), ((-0.85, -1.35), 0.46), ((1.1, 0.35), 0.24), ((-0.2, -1.8), 0.22)]
        else:     # footprint about 1.15 x 1.5
            stump = shaft('kstump', 41, 1.45, 0.62, 0.55, jag1=0.4, cuts=50)
            place(stump, (math.radians(-11), math.radians(-8), 0.5), (-0.1, 0.3, -0.2))
            lie = shaft('klie', 47, 1.15, 0.52, 0.42, jag0=0.3, tip=0.34, cuts=46)
            place(lie, (math.radians(98), 0.6, math.radians(-34)), (-0.2, -0.05, 0.22))
            out += [stump, lie]
            deb = [((0.4, -0.25), 0.26), ((-0.42, 0.4), 0.2), ((0.25, 0.6), 0.15)]
        for k, ((x, y), s) in enumerate(deb):
            d = rock(f'deb{big}{k}', 700 + k + 20 * big, (s, s * 0.8, s * 0.55), cuts=10, sub=5)
            set_coords(d, coords(d) + np.array((x, y, -0.06), np.float32))
            out.append(d)
        return out
    for gi, big in enumerate((True, False)):
        group = []
        for i, hi in enumerate(pieces(big)):
            lo = lowpoly(hi, [2600, 2800, 1500][i] if big and i < 3 else (1500 if i < 2 and not big else 220), ang=35)
            group.append((hi, lo))
        items.append(group)
    pairs = []
    # atlas: the big pieces get most of it
    cl = {0: [(0, 0, .5, .5), (.5, 0, .5, .5), (0, .5, .375, .375)], 1: [(.375, .5, .3125, .3125), (.6875, .5, .3125, .3125)]}
    deb = 0
    for gi, group in enumerate(items):
        nbig = 3 if gi == 0 else 2
        for i, (hi, lo) in enumerate(group):
            if i < nbig:
                cubewrap(lo, cl[gi][i])
            else:
                cubewrap(lo, ((deb % 8) * 0.125, 0.875, 0.125, 0.125) if deb < 8 else (0.375 + (deb - 8) * 0.125, 0.8125 - 0.0001, 0.0625, 0.0625))
                deb += 1
            pairs.append((hi, lo, (gi * 8.0, 0, 0)))
    finish_groups('fallen', pairs, 2048, items, names, glyphs)

for n, fn in (('stones', build_stones), ('cairn', build_cairns), ('fallen', build_fallen)):
    if n in ONLY:
        fn()
