"""NOONTIDE camp fire and hidden-cache props (headless Blender 4.5/5.x).

  blender -b --factory-startup -P tools/props/build_props.py -- <in_dir> <out_dir> [res] [only]

in_dir: satchel.glb + satchel_{albedo,normal,orm}.png (tools/props/unpack_satchel.mjs, then ktx extract),
        bark.png, rock.png, rock_h.png (Poly Haven). out_dir: <name>.glb (geometry + UVs only) and
        <atlas>_{albedo,normal,orm}.jpg, campfire_emis.jpg; src/fps/campfire.js builds the materials.
Geometry is real metres, Blender Z up (glTF Y up). Textures are painted in numpy from baked position /
normal / AO / part maps; the normal map is baked in Cycles from the painted height.
"""
import bpy, bmesh, math, sys, os, random, time
import numpy as np
from mathutils import Vector, Matrix, noise
from PIL import Image, ImageDraw, ImageFont, ImageFilter

A = sys.argv[sys.argv.index('--') + 1:]
IN, OUT = A[0], A[1]
RES = int(A[2]) if len(A) > 2 else 1024
ONLY = A[3].split(',') if len(A) > 3 else ['camp', 'satchel', 'tin', 'page']
os.makedirs(OUT, exist_ok=True)
T0 = time.time()


# ================================================================ scene + geometry helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    cy.use_denoising = False
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try:
                pr.compute_device_type = t
                pr.get_devices()
                if any(d.type == t for d in pr.devices):
                    for d in pr.devices:
                        d.use = (d.type == t)
                    cy.device = 'GPU'
                    print('device', t)
                    break
            except Exception:
                pass
    except Exception as e:
        print('prefs', e)
    sc.render.bake.margin = 8
    sc.world = bpy.data.worlds.new('w')
    return sc


def obj(name, verts, faces, parts, uvs=None, smooth=True, loc=(0, 0, 0)):
    """faces: index tuples; parts: int or list per face; uvs: per-face list of (u,v) -> 'src' layer"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    pa = me.attributes.new('part', 'FLOAT', 'FACE')
    pa.data.foreach_set('value', np.full(len(faces), parts, np.float32) if np.isscalar(parts) else np.array(parts, np.float32))
    src = me.uv_layers.new(name='src')
    if uvs:
        flat = [c for f in uvs for uv in f for c in uv]
        src.data.foreach_set('uv', np.array(flat, np.float32))
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    return o


def ico(sub):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    bm.verts.ensure_lookup_table()
    v = [p.co.copy() for p in bm.verts]
    f = [[q.index for q in p.verts] for p in bm.faces]
    bm.free()
    return v, f


def decimate(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n <= tris:
        return
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = tris / n
    m.use_collapse_triangulate = True
    select([o])
    bpy.ops.object.modifier_apply(modifier=m.name)


def select(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def stone(name, seed, size, flat, loc, yaw, budget, part=0):
    """same family as the game's ground stones (grass.js rockGeo): displaced icosphere, squashed flat bottom,
    plus a few broken facets and fine lumps"""
    r = random.Random(seed)
    ph = [r.random() * math.tau for _ in range(9)]
    cuts = [(Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-.2, 1))).normalized(), r.uniform(.72, .9)) for _ in range(5)]
    off = Vector((r.random() * 40, r.random() * 40, r.random() * 40))
    V, F = ico(5)
    ax, ay = r.uniform(.95, 1.3), r.uniform(.8, 1.05)
    out = []
    for p in V:
        x, y, z = p
        n = (math.sin(x * 2.3 + ph[0]) * math.sin(z * 2.9 + ph[1]) * .5 + math.sin(y * 3.7 + ph[2] + x * 1.7) * .3
             + math.sin((x + y + z) * 6.1 + ph[3]) * .12 + math.sin(x * 11 + y * 9 + ph[4]) * .03)
        q = p * (1 + .24 * n)
        for d, k in cuts:
            e = q.dot(d) - k
            if e > 0:
                q -= d * e * .85
        q *= 1 + .09 * noise.noise(p * 3.1 + off) + .035 * noise.noise(p * 8.0 + off)
        q = Vector((q.x * ax, q.y * ay, q.z * flat))
        if q.z < -.34 * flat:
            q.z = -.34 * flat - (q.z + .34 * flat) * .08
        out.append(q * size)
    o = obj(name, out, F, part)
    o.rotation_euler = (0, 0, yaw)
    o.location = loc
    decimate(o, budget)
    for p in o.data.polygons:
        p.use_smooth = True
    select([o])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    return o


def tube(name, pts, radii, sides, part, cap_parts, seed, jag=(0, 0)):
    """branch along pts; src uv = (angle, metres along). cap_parts = part id of the start / end cross-section"""
    r = random.Random(seed)
    pts = [Vector(p) for p in pts]
    V, F, P, U = [], [], [], []
    length = 0.0
    lens = []
    for i, p in enumerate(pts):
        length += (p - pts[i - 1]).length if i else 0
        lens.append(length)
    side = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = (t.orthogonal() if side is None else side - t * side.dot(t)).normalized()
        b = t.cross(side)
        for k in range(sides):
            a = k / sides * math.tau
            d = side * math.cos(a) + b * math.sin(a)
            rr = radii[i] * (1 + .16 * noise.noise(Vector((k * 1.7, i * .9, seed))) + .07 * noise.noise(Vector((k * 4.1, i * 2.3, seed))))
            v = p + d * rr
            if i == 0 and jag[0]:
                v += t * r.uniform(-1, 1) * jag[0]
            if i == len(pts) - 1 and jag[1]:
                v += t * r.uniform(-1, 1) * jag[1]
            V.append(v)
    for i in range(len(pts) - 1):
        for k in range(sides):
            a, b_ = i * sides + k, i * sides + (k + 1) % sides
            F.append((a, b_, b_ + sides, a + sides))
            P.append(part)
            u0, u1 = k / sides, (k + 1) / sides
            U.append([(u0, lens[i]), (u1, lens[i]), (u1, lens[i + 1]), (u0, lens[i + 1])])
    for end, i in ((0, 0), (1, len(pts) - 1)):
        c = len(V)
        t = (pts[-1] - pts[-2]).normalized() if end else (pts[0] - pts[1]).normalized()
        V.append(pts[i] + t * radii[i] * .25)
        for k in range(sides):
            a, b_ = i * sides + k, i * sides + (k + 1) % sides
            F.append((a, b_, c) if end else (b_, a, c))
            P.append(cap_parts[end])
            U.append([(0, lens[i])] * 3)
    o = obj(name, V, F, P, U)
    select([o])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
    return o


# ================================================================ baking
def emit_mat(name, setup):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    setup(nt, em)
    return m


def fimg(name, res):
    im = bpy.data.images.new(name, res, res, alpha=True, float_buffer=True)
    im.colorspace_settings.name = 'Non-Color'
    im.generated_color = (0, 0, 0, 0)
    return im


def arr(im):
    a = np.empty(len(im.pixels), np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def set_mat(objs, m):
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(m)


def bake(objs, m, im, typ, samples, **kw):
    set_mat(objs, m)
    nt = m.node_tree
    n = nt.nodes.get('T') or nt.nodes.new('ShaderNodeTexImage')
    n.name = 'T'
    n.image = im
    nt.nodes.active = n
    bpy.context.scene.cycles.samples = samples
    select(objs)
    bpy.ops.object.bake(type=typ, use_clear=True, margin=8, **kw)


def unwrap(objs):
    for o in objs:
        uv = o.data.uv_layers.new(name='atlas')
        o.data.uv_layers.active = uv
        uv.active_render = True
    select(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.004, correct_aspect=True)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, margin_method='FRACTION')
    bpy.ops.object.mode_set(mode='OBJECT')


def gbuffer(objs, res, ao_dist, ground=True):
    """position, object(world)-space normal, part id, source uv, AO, pointiness in the atlas"""
    g = None
    if ground:
        g = obj('ground', [(-9, -9, -.004), (9, -9, -.004), (9, 9, -.004), (-9, 9, -.004)], [(0, 1, 2, 3)], 0)

    def m_pos(nt, em):
        n = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(n.outputs['Position'], em.inputs['Color'])

    def m_nrm(nt, em):
        n = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(n.outputs['True Normal'], em.inputs['Color'])

    def m_ids(nt, em):
        c = nt.nodes.new('ShaderNodeCombineXYZ')
        a = nt.nodes.new('ShaderNodeAttribute')
        a.attribute_name = 'part'
        nt.links.new(a.outputs['Fac'], c.inputs[0])
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(geo.outputs['Pointiness'], c.inputs[1])
        c.inputs[2].default_value = 1.0
        nt.links.new(c.outputs[0], em.inputs['Color'])

    def m_uv(nt, em):
        a = nt.nodes.new('ShaderNodeUVMap')
        a.uv_map = 'src'
        nt.links.new(a.outputs['UV'], em.inputs['Color'])

    out = {}
    for k, fn in (('pos', m_pos), ('nrm', m_nrm), ('ids', m_ids), ('uv', m_uv)):
        im = fimg(k, res)
        bake(objs, emit_mat(k, fn), im, 'EMIT', 1)
        out[k] = arr(im)[..., :3].copy()
        bpy.data.images.remove(im)
    bpy.context.scene.world.light_settings.distance = ao_dist
    am = bpy.data.materials.new('ao')
    am.use_nodes = True
    im = fimg('aob', res)
    bake(objs, am, im, 'AO', 160)
    out['ao'] = arr(im)[..., 0].copy()
    bpy.data.images.remove(im)
    if g:
        bpy.data.objects.remove(g)
    out['part'] = np.round(out['ids'][..., 0]).astype(np.int32)
    out['point'] = out['ids'][..., 1]
    return out


def normal_bake(objs, height, base_normal=None, strength=1.0):
    """height: (res,res) metres, bottom-up -> tangent-space normal map (optionally on top of an existing one)"""
    res = height.shape[0]
    hi = fimg('height', res)
    rgba = np.ones((res, res, 4), np.float32)
    rgba[..., :3] = height[..., None]
    hi.pixels.foreach_set(rgba.ravel())
    hi.pack()
    m = bpy.data.materials.new('nb')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = hi
    t.interpolation = 'Cubic'
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = 1.0
    bump.inputs['Strength'].default_value = strength
    nt.links.new(t.outputs['Color'], bump.inputs['Height'])
    if base_normal:
        bn = nt.nodes.new('ShaderNodeTexImage')
        bn.image = bpy.data.images.load(base_normal)
        bn.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.uv_map = 'atlas'
        nt.links.new(bn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bump.inputs['Normal'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    im = bpy.data.images.new('n', res, res, alpha=False)
    im.colorspace_settings.name = 'Non-Color'
    bake(objs, m, im, 'NORMAL', 24, normal_space='TANGENT')
    a = arr(im)[..., :3].copy()
    bpy.data.images.remove(im)
    return a


def save(a, name, q=90):
    """a: bottom-up (h,w,3) 0..1, values written as they are"""
    Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.jpg', quality=q)


def export(objs, name, keep_uv=True):
    for o in objs:
        me = o.data
        for ln in [u.name for u in me.uv_layers if u.name != 'atlas']:
            me.uv_layers.remove(me.uv_layers[ln])
        me.materials.clear()
    select(objs)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', use_selection=True,
                              export_materials='NONE', export_apply=True, export_attributes=False)
    print('TRIS', name, sum(tris(o) for o in objs))


# ================================================================ numpy painting
def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 2147483647 + seed * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1103515245) & 0xffffffff
    h ^= h >> 16
    return (h & 0xffffff).astype(np.float32) / 0xffffff


def vnoise(p, freq, seed=0):
    q = p * freq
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
    r, a, s = 0, 1.0, 0.0
    for o in range(oct):
        r = r + a * vnoise(p, freq * 2 ** o, seed + o * 17)
        s += a
        a *= .55
    return r / s


def cracks(p, freq, seed=0):
    """Worley F2-F1: ~0 on the cell borders (alligator char, leather creases)"""
    q = p * freq
    i = np.floor(q).astype(np.int64)
    f1 = np.full(q.shape[:-1], 9.0, np.float32)
    f2 = f1.copy()
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + np.array((dx, dy, dz))
                pt = c + np.stack([_hash(c[..., 0], c[..., 1], c[..., 2], seed + k) for k in range(3)], -1)
                d = np.sqrt(((q - pt) ** 2).sum(-1)).astype(np.float32)
                lo = d < f1
                f2 = np.where(lo, f1, np.minimum(f2, d))
                f1 = np.where(lo, d, f1)
    return f2 - f1


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, np.float32)[..., None]
    return a * (1 - t) + np.asarray(b, np.float32) * t


def col(c, shape):
    return np.broadcast_to(np.asarray(c, np.float32), shape + (3,)).copy()


def load_rgb(path):
    """bottom-up float array"""
    return np.asarray(Image.open(path).convert('RGB'), np.float32)[::-1] / 255


def sample(img, u, v):
    h, w = img.shape[:2]
    x = (u % 1.0) * w - .5
    y = (v % 1.0) * h - .5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    g = lambda a, b: img[b % h, a % w]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


def triplanar(img, p, n, scale):
    w = np.abs(n) ** 4
    w /= w.sum(-1, keepdims=True) + 1e-6
    return (sample(img, p[..., 1] * scale, p[..., 2] * scale) * w[..., :1]
            + sample(img, p[..., 0] * scale, p[..., 2] * scale) * w[..., 1:2]
            + sample(img, p[..., 0] * scale, p[..., 1] * scale) * w[..., 2:])


def orm(ao, rough, metal):
    return np.stack([ao, rough * np.ones_like(ao), metal * np.ones_like(ao)], -1)


DUST = (.56, .49, .37)


# ================================================================ 1. camp fire
def camp():
    reset()
    R = random.Random(11)
    stones = []
    a = 0.0
    sizes = [R.uniform(.108, .158) for _ in range(10)]
    tot = sum(sizes)
    for i, s in enumerate(sizes):
        a += s / tot * math.pi
        rad = .6 + R.uniform(-.025, .035)
        z = s * R.uniform(.02, .2)
        stones.append(stone(f'stone{i}', 100 + i, s, R.uniform(.62, .82), (math.cos(a) * rad, math.sin(a) * rad, z), a + math.pi / 2 + R.uniform(-.3, .3), 470))
        a += s / tot * math.pi
    pstone = stone('pstone', 207, .105, .62, (3.0, 0, .025), .4, 470, 1)

    # ---- burnt branches, ash mound, coals. part: 0 bark, 1 ash mound, 2 coal, 3 broken wood end, 4 burnt end, 5 ash flakes
    core = []
    for i in range(5):
        ang = i / 5 * math.tau + .35 + R.uniform(-.22, .22)
        out = Vector((math.cos(ang), math.sin(ang), 0))
        sid = Vector((-out.y, out.x, 0))
        r0 = R.uniform(.036, .052)
        a0 = out * R.uniform(.5, .57) + sid * R.uniform(-.06, .06) + Vector((0, 0, r0 * .85))
        a1 = out * R.uniform(-.04, .06) + sid * R.uniform(-.05, .05) + Vector((0, 0, .085 + .028 * (i % 3)))
        N = 11
        pts, rad = [], []
        for k in range(N):
            t = k / (N - 1)
            bend = math.sin(t * math.pi) * R.uniform(.012, .026) * (1 if i % 2 else -1)
            pts.append(a0.lerp(a1, t) + sid * (bend + R.uniform(-.008, .008)) + Vector((0, 0, R.uniform(-.005, .005))))
            rad.append(r0 * (1.0 - .2 * t) * (1 - .5 * max(0, t - .82) / .18))
        core.append(tube(f'log{i}', pts, rad, 12, 0, (3, 4), 40 + i, jag=(.018, .03)))
        k = 3 + i % 3
        d = (sid * (1 if i % 2 else -1) + Vector((0, 0, .7)) + out * .5).normalized()
        core.append(tube(f'twig{i}', [pts[k], pts[k] + d * .045, pts[k] + d * .085 + out * .012], [rad[k] * .55, rad[k] * .4, rad[k] * .25], 6, 0, (3, 3), 60 + i, jag=(0, .008)))

    NR, NS = 9, 30
    V, F = [(0, 0, .046)], []
    for j in range(1, NR + 1):
        for k in range(NS):
            an = k / NS * math.tau + (j % 2) * math.pi / NS
            edge = .46 * (1 + .2 * noise.noise(Vector((math.cos(an) * 2.3, math.sin(an) * 2.3, 4))) + .09 * noise.noise(Vector((k * 1.9, 0, 7))))
            rr = edge * (j / NR)
            x, y = math.cos(an) * rr, math.sin(an) * rr
            z = .044 * (1 - (j / NR) ** 2) + .011 * noise.noise(Vector((x * 11, y * 11, 1))) * (1 - (j / NR) ** 3) - .006 * (j == NR)
            V.append((x, y, z))
    for k in range(NS):
        F.append((0, 1 + k, 1 + (k + 1) % NS))
    for j in range(1, NR):
        b0, b1 = 1 + (j - 1) * NS, 1 + j * NS
        for k in range(NS):
            p, q = b0 + k, b0 + (k + 1) % NS
            if j % 2:
                F += [(p, b1 + k, q), (q, b1 + k, b1 + (k + 1) % NS)][:2]
            else:
                F += [(p, b1 + k, b1 + (k + 1) % NS), (p, b1 + (k + 1) % NS, q)]
    bed = obj('bed', V, F, 1)
    select([bed])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    if sum(p.normal.z for p in bed.data.polygons) < 0:
        bed.data.flip_normals()
    core.append(bed)

    def lump(name, seed, size, flat, loc, part, sub):
        rr = random.Random(seed)
        V, F = ico(sub)
        off = Vector((rr.random() * 9, rr.random() * 9, rr.random() * 9))
        V = [p * (size * (1 + .45 * noise.noise(p * 1.7 + off))) for p in V]
        V = [Vector((p.x * rr.uniform(.9, 1.4), p.y, p.z * flat)) for p in V]
        o = obj(name, V, F, part, smooth=False, loc=loc)
        o.rotation_euler = (rr.uniform(-.4, .4), rr.uniform(-.4, .4), rr.uniform(0, 6))
        return o

    for i in range(30):  # coals: heaped in the middle
        an = i * 2.399
        rr = .022 + .27 * math.sqrt(i / 30) * R.uniform(.8, 1.15)
        z = .045 * (1 - (rr / .46) ** 2) + .012
        core.append(lump(f'coal{i}', 300 + i, R.uniform(.022, .038), .7, (math.cos(an) * rr, math.sin(an) * rr, z), 2, 2 if i < 8 else 1))
    for i in range(26):  # flakes and crumbs spilled to the stones
        an = R.uniform(0, 6.28)
        rr = R.uniform(.24, .5)
        core.append(lump(f'flake{i}', 400 + i, R.uniform(.009, .019), .45, (math.cos(an) * rr, math.sin(an) * rr, .044 * max(0, 1 - (rr / .46) ** 2) + .006), 5, 1))

    select(core)
    bpy.ops.object.join()
    core = bpy.context.view_layer.objects.active
    core.name = 'core'
    core.data.name = 'core'
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # ---- stones atlas: the game's photoscanned rock with its in-game tint, soot toward the fire
    allst = stones + [pstone]
    unwrap(allst)
    G = gbuffer(allst, RES, .11)
    p, n, ao, part = G['pos'], G['nrm'], G['ao'], G['part']
    shp = ao.shape
    rock = load_rgb(f'{IN}/rock.png')
    rh = load_rgb(f'{IN}/rock_h.png')
    base = triplanar(rock, p, n, 1.7)
    lum = (base * (.299, .587, .114)).sum(-1, keepdims=True)
    alb = (lum + (base - lum) * .55) * np.array((1.05, .98, .86), np.float32) * 1.14
    alb *= (.86 + .3 * fbm(p, 9, 3))[..., None]
    to_fire = -p[..., :2] / (np.linalg.norm(p[..., :2], axis=-1, keepdims=True) + 1e-6)
    inward = (n[..., :2] * to_fire).sum(-1)
    soot = ss(-.6, .5, inward + (fbm(p, 15, 5) - .5) * 1.7 + n[..., 2] * .3) * (part == 0)
    alb = mix(alb, (.065, .054, .046), soot * .93)
    halo = ss(.35, .75, fbm(p, 24, 8)) * ss(-.6, .1, inward) * (1 - soot) * (part == 0)
    alb = mix(alb, (.34, .25, .17), halo * .55)  # brown heat stain around the soot
    dirt = ss(.075, -.005, p[..., 2] + (fbm(p, 30, 9) - .5) * .05)
    alb = mix(alb, (.34, .26, .15), dirt * .8)
    dust = ss(.6, .95, n[..., 2]) * ss(.45, .7, fbm(p, 19, 12)) * (1 - soot)
    alb = mix(alb, DUST, dust * .45)
    pit = ss(.62, .8, fbm(p, 70, 13, 3))
    alb *= (1 - .25 * pit)[..., None]
    alb *= (.55 + .45 * ao)[..., None]
    h = triplanar(rh, p, n, 1.7)[..., 0] * .012 + fbm(p, 55, 21) * .0035 - pit * .0012
    save(alb, 'stones_albedo')
    save(orm(ao, np.clip(.86 + .1 * soot - .06 * dust, 0, 1), 0.0), 'stones_orm')
    save(normal_bake(allst, h), 'stones_normal', 92)

    # ---- wood / ash atlas
    unwrap([core])
    G = gbuffer([core], RES, .07)
    p, n, ao, part = G['pos'], G['nrm'], G['ao'], G['part']
    shp = ao.shape
    u, v = G['uv'][..., 0], G['uv'][..., 1]
    r = np.hypot(p[..., 0], p[..., 1])
    alb = col((.5, .46, .41), shp)
    hgt = fbm(p, 60, 31) * .004
    rough = np.full(shp, .93, np.float32)
    emis = np.zeros(shp + (3,), np.float32)

    # bark (the birch photo), charring toward the fire, white ash on the burnt tips
    bark = load_rgb(f'{IN}/bark.png')
    b = sample(bark, u * 1.0, v * 1.9)
    b = b * np.array((.8, .72, .62), np.float32) * (.75 + .4 * fbm(p, 14, 33))[..., None]
    charred = ss(.47, .25, r + (fbm(p, 17, 35) - .5) * .26)
    scorch = ss(.62, .34, r + (fbm(p, 23, 36) - .5) * .2) * (1 - charred)
    cr = cracks(p * np.array((1, 1, 1.0)), 38, 37)
    crk = ss(.14, .02, cr)
    cc = mix(col((.085, .07, .062), shp), (.16, .14, .125), ss(.45, .75, fbm(p, 40, 38)))
    cc = mix(cc, (.02, .016, .014), crk)
    wood = mix(mix(b, (.22, .13, .07), scorch * .85), cc, charred)
    ashw = ss(.2, .06, r + (fbm(p, 28, 39) - .5) * .2) * ss(.02, .3, cr)
    ashw = np.maximum(ashw, ss(.55, .78, fbm(p, 33, 40)) * ss(.36, .14, r) * ss(-.1, .6, n[..., 2]))
    wood = mix(wood, (.68, .65, .6), ashw)
    log = part == 0
    alb = np.where(log[..., None], wood, alb)
    grain = (sample(bark, u, v * 1.9) * (.3, .6, .1)).sum(-1)
    hgt = np.where(log, grain * .004 * (1 - charred) + charred * (ss(0, .25, cr) * .006) + fbm(p, 90, 41) * .0015, hgt)
    emis += (np.array((1.0, .3, .04), np.float32) * (ss(.09, .015, cr) * charred * ss(.3, .08, r) * ss(.4, .62, fbm(p, 21, 42)) * log)[..., None])

    # broken outer ends and burnt inner ends
    e = part == 3
    rings = .5 + .5 * np.sin(np.hypot(*(np.stack([p[..., 0], p[..., 2]]) % .2)) * 900)
    end = mix(col((.36, .24, .13), shp), (.2, .13, .075), rings * .5 + fbm(p, 60, 43) * .5)
    alb = np.where(e[..., None], end, alb)
    e4 = part == 4
    alb = np.where(e4[..., None], mix(col((.66, .63, .58), shp), (.2, .17, .15), ss(.45, .7, fbm(p, 45, 44))), alb)
    emis += np.array((1.0, .34, .05), np.float32) * (ss(.5, .75, fbm(p, 40, 45)) * e4)[..., None]

    # ash mound: pale powder, charcoal flecks, darker and earthier at the rim
    bed_m = part == 1
    ash = mix(col((.5, .47, .43), shp), (.26, .235, .21), ss(.38, .68, fbm(p, 9, 46)))
    ash = mix(ash, (.66, .64, .6), ss(.6, .78, fbm(p, 16, 47)))
    ash = mix(ash, (.07, .06, .05), ss(.66, .76, fbm(p, 42, 48, 3)))
    ash = mix(ash, (.3, .23, .14), ss(.3, .48, r + (fbm(p, 12, 49) - .5) * .2))
    ash = mix(ash, (.08, .066, .055), ss(.55, .72, fbm(p, 7, 50)) * ss(.45, .25, r) * .7)
    alb = np.where(bed_m[..., None], ash, alb)
    hgt = np.where(bed_m, fbm(p, 34, 51) * .008 + fbm(p, 110, 52) * .002, hgt)
    ec = ss(.17, .0, cracks(p, 17, 53)) * ss(.38, .1, r) * ss(.3, .58, fbm(p, 11, 54))
    emis += np.array((.9, .22, .02), np.float32) * ((ec * 1.0 + ss(.33, .0, r) * .5 * ss(.35, .7, fbm(p, 30, 55))) * bed_m)[..., None]

    # coals: black lumps with ashy crust, glowing in the fissures and undersides
    c = part == 2
    ccr = cracks(p, 46, 56)
    coal = mix(col((.055, .047, .044), shp), (.56, .53, .49), ss(.48, .7, fbm(p, 37, 57)) * ss(-.1, .7, n[..., 2]))
    coal = mix(coal, (.015, .012, .011), ss(.12, .02, ccr))
    alb = np.where(c[..., None], coal, alb)
    hgt = np.where(c, ss(0, .2, ccr) * .004, hgt)
    heat = ss(.36, .05, r)
    g = (ss(.2, .03, ccr) * .9 + ss(.5, .72, fbm(p, 25, 58)) * .75) * (.35 + .65 * heat) * (1 - ss(.55, .75, fbm(p, 37, 57)) * ss(.2, .8, n[..., 2]) * .8)
    emis += np.clip(g, 0, 1.2)[..., None] * np.where((g > .75)[..., None], np.array((1.0, .55, .12), np.float32), np.array((1.0, .26, .025), np.float32)) * c[..., None]

    f = part == 5
    alb = np.where(f[..., None], mix(col((.66, .63, .58), shp), (.09, .075, .065), ss(.4, .62, vnoise(p, 30, 59))), alb)

    alb *= (.5 + .5 * ao)[..., None]
    save(alb, 'core_albedo')
    save(orm(ao, rough, 0.0), 'core_orm')
    save(np.clip(emis, 0, 1), 'core_emis')
    save(normal_bake([core], hgt), 'core_normal', 92)
    # origin of each stone = its own centre so the game can set every one on the ground
    select(allst)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    pstone.location = (0, 0, .03)
    export(allst + [core], 'campfire')


# ================================================================ 2. satchel
def satchel():
    reset()
    bpy.ops.import_scene.gltf(filepath=f'{IN}/satchel.glb')
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    select(ms)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    select(ms)
    if len(ms) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = 'satchel'
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [x for x in bpy.context.scene.objects if x != o]:
        bpy.data.objects.remove(e)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    o.data.materials.clear()
    decimate(o, 5900)
    co = np.array([v.co for v in o.data.vertices])
    lo, hi = co.min(0), co.max(0)
    cen = (lo + hi) / 2
    k = .48 / (hi[0] - lo[0])
    for v in o.data.vertices:
        x, y, z = (v.co.x - cen[0]) * k, (v.co.y - cen[1]) * k, (v.co.z - lo[2]) * k
        hz = z / ((hi[2] - lo[2]) * k)
        e = abs(x) / .24
        # slumped: the belly spreads, the top sinks in the middle and leans back, one shoulder lower
        belly = 1 + .16 * math.sin(math.pi * min(1, hz * 1.5)) * (1 - e * e * .4)
        y *= belly * (1 - .08 * hz)
        z *= 1 - .09 * hz * (1 - e * e) - .05 * hz * (x / .24)
        y += -.035 * hz * hz
        z += .006 * noise.noise(Vector((x * 14, y * 14, z * 14))) * min(1, hz * 4)
        v.co = (x, y, max(z, .004 * hz))
    uv = o.data.uv_layers[0]
    uv.name = 'atlas'
    src = o.data.uv_layers.new(name='src')
    me = o.data
    pa = me.attributes.new('part', 'FLOAT', 'FACE')
    me.uv_layers.active = me.uv_layers['atlas']
    me.uv_layers['atlas'].active_render = True
    G = gbuffer([o], RES, .05)
    p, n, ao, pt = G['pos'], G['nrm'], G['ao'], G['point']
    shp = ao.shape

    def fit(name, mode='RGB'):
        return np.asarray(Image.open(f'{IN}/{name}').convert(mode).resize((RES, RES), Image.LANCZOS), np.float32)[::-1] / 255

    oa = Image.open(f'{IN}/satchel_albedo.png').convert('L').resize((RES, RES), Image.LANCZOS)
    L = np.asarray(oa, np.float32)[::-1] / 255
    tone = np.asarray(oa.filter(ImageFilter.MedianFilter(11)).filter(ImageFilter.GaussianBlur(5)), np.float32)[::-1] / 255
    detail = L - np.asarray(oa.filter(ImageFilter.GaussianBlur(2.2)), np.float32)[::-1] / 255
    detail = np.clip(detail, -.12, .12) * ss(.02, .06, np.abs(detail))  # stitching and seams only, not the paint blotches
    om = fit('satchel_orm.png')
    metal = ss(.45, .7, om[..., 2])
    oc = fit('satchel_albedo.png')
    brassy = ss(.25, .4, oc[..., 1] - oc[..., 2]) * ss(.45, .6, oc[..., 1])
    metal = np.maximum(metal, brassy * ss(.15, .4, om[..., 2]))
    print('metal share', float(metal.mean()))

    body = ss(.25, .55, tone)
    alb = mix(col((.19, .105, .058), shp), (.37, .235, .13), body)
    alb *= (.82 + .36 * fbm(p, 12, 61))[..., None]
    alb = mix(alb, (.12, .065, .038), ss(.55, .75, fbm(p, 8, 62)) * .55)         # grease and water marks
    cr = cracks(p + (fbm(p, 16, 63)[..., None] - .5) * .03, 60, 64)
    crease = ss(.09, .0, cr) * ss(.48, .68, fbm(p, 11, 65))
    alb = mix(alb, (.56, .41, .27), crease * .55)
    edge = ss(.53, .62, pt)
    scuff = np.clip(edge * ss(.34, .62, fbm(p, 38, 66)) + ss(.66, .8, fbm(p, 21, 67)) * .5, 0, 1)
    alb = mix(alb, (.58, .43, .27), scuff * .8)
    alb += (detail * 1.5)[..., None] * np.array((1.0, .82, .58), np.float32)
    dust = np.clip(ss(.35, .95, n[..., 2]) * ss(.34, .7, fbm(p, 17, 68)) + ss(.09, .0, p[..., 2] + (fbm(p, 25, 69) - .5) * .06), 0, 1)
    alb = mix(alb, DUST, dust * .5)
    brass = mix(col((.55, .43, .2), shp), (.2, .16, .09), ss(.4, .7, fbm(p, 55, 70)))
    brass = mix(brass, (.22, .33, .26), ss(.66, .8, fbm(p, 30, 71)) * .7)
    alb = mix(alb, brass, metal)
    alb *= (.45 + .55 * ao)[..., None]
    rough = np.clip(.7 - .12 * scuff * 0 + .12 * ss(.4, .7, fbm(p, 9, 72)) - .2 * ss(.55, .75, fbm(p, 8, 62)) + .25 * dust, .38, 1)
    rough = rough * (1 - metal) + .42 * metal
    grain = cracks(p, 260, 73)
    h = (ss(0, .35, grain) * .0006 - crease * .0012 + fbm(p, 45, 74) * .0025) * (1 - metal) + detail * .006
    save(alb, 'satchel_albedo')
    save(orm(ao, rough, metal * .9), 'satchel_orm')
    save(normal_bake([o], h, f'{IN}/satchel_normal.png'), 'satchel_normal', 92)
    export([o], 'satchel')


# ================================================================ 3. tin
def label_image():
    W, H = 2048, 384
    im = Image.new('RGB', (W, H), (196, 178, 140))
    d = ImageDraw.Draw(im)
    import glob
    fonts = glob.glob('/usr/share/fonts/**/*EBGaramond*', recursive=True) + glob.glob('/usr/share/fonts/**/DejaVuSerif-Bold.ttf', recursive=True)
    bold = [f for f in fonts if 'Bold' in f or 'SC' in f] or fonts

    def font(sz, b=True):
        return ImageFont.truetype((bold if b else fonts)[0], sz) if fonts else ImageFont.load_default(sz)

    ink, red = (52, 36, 24), (122, 46, 34)
    for half in (0, 1):
        x0 = half * W // 2
        cx = x0 + W // 4
        d.rectangle([x0 + 24, 22, x0 + W // 2 - 24, H - 22], outline=ink, width=9)
        d.rectangle([x0 + 40, 38, x0 + W // 2 - 40, H - 38], outline=ink, width=3)
        if half == 0:
            d.text((cx, 92), 'ASHGROVE & VEY', font=font(70), fill=ink, anchor='mm')
            d.rectangle([x0 + 90, 140, x0 + W // 2 - 90, 250], fill=red)
            d.text((cx, 194), "SHIP'S BISCUIT", font=font(88), fill=(218, 201, 160), anchor='mm')
            d.text((cx, 298), 'FIELD PROVISIONS  \u00b7  2 lb  \u00b7  1891', font=font(44, False), fill=ink, anchor='mm')
        else:
            cy = 196
            for i in range(24):  # own emblem: a noon sun over a gnomon
                a = i / 24 * math.tau
                d.line([cx + math.cos(a) * 66, cy + math.sin(a) * 66, cx + math.cos(a) * (116 if i % 2 == 0 else 92), cy + math.sin(a) * (116 if i % 2 == 0 else 92)], fill=red, width=9)
            d.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], outline=ink, width=9)
            d.polygon([(cx - 15, cy + 46), (cx, cy - 48), (cx + 15, cy + 46)], fill=ink)
            d.text((cx - 300, cy - 34), 'KEEPS', font=font(58), fill=ink, anchor='mm')
            d.text((cx - 300, cy + 34), 'DRY', font=font(58), fill=ink, anchor='mm')
            d.text((cx + 300, cy - 34), 'UNDER', font=font(58), fill=ink, anchor='mm')
            d.text((cx + 300, cy + 34), 'ANY SUN', font=font(48), fill=ink, anchor='mm')
    return np.asarray(im.filter(ImageFilter.GaussianBlur(.8)), np.float32)[::-1] / 255


def lathe(name, prof, seg, part, dents, loc=(0, 0, 0)):
    V, F, U = [], [], []
    for r, z in prof:
        for k in range(seg):
            a = k / seg * math.tau
            rr = r
            v = Vector((math.cos(a) * r, math.sin(a) * r, z))
            for c, rad, depth in dents:
                d = (v - Vector(c)).length / rad
                if d < 1:
                    rr -= depth * (1 - d * d) ** 2
            V.append((math.cos(a) * rr, math.sin(a) * rr, z))
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            F.append((a, b, b + seg, a + seg))
            u0, u1 = k / seg, (k + 1) / seg
            U.append([(u0, prof[i][1]), (u1, prof[i][1]), (u1, prof[i + 1][1]), (u0, prof[i + 1][1])])
    o = obj(name, V, F, part, U, loc=loc)
    select([o])
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    return o


def tin():
    reset()
    D = lambda a, z, r, d: ((math.cos(a) * .092, math.sin(a) * .092, z), r, d)
    dents = [D(.5, .15, .085, .016), D(2.6, .06, .06, .011), D(3.9, .17, .05, .009), D(5.2, .03, .07, .012), D(1.7, .2, .04, .007)]
    body_z = [.02 + i * (.168 / 13) for i in range(14)]
    prof = [(.001, .007), (.082, .007), (.089, .0005), (.0965, .002), (.0975, .009), (.0915, .016)] + [(.0915, z) for z in body_z] + \
           [(.0955, .192), (.096, .197), (.091, .2), (.087, .2)]
    body = lathe('body', prof, 48, 0, dents)
    lprof = [(.089, .186), (.0985, .188), (.101, .192), (.0975, .196), (.0975, .222), (.0995, .226), (.096, .232), (.087, .2305),
             (.079, .2365), (.05, .238), (.02, .2395), (.001, .24)]
    lid = lathe('lid', lprof, 48, 1, [D(.9, .23, .05, .008), D(4.4, .2, .045, .009)])
    lid.location = (.003, -.002, 0)
    lid.rotation_euler = (.035, -.025, 0)
    select([body, lid])
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = 'tin'
    unwrap([o])
    G = gbuffer([o], RES, .045)
    p, n, ao, part = G['pos'], G['nrm'], G['ao'], G['part']
    shp = ao.shape
    u = G['uv'][..., 0]
    z = G['uv'][..., 1]
    r = np.hypot(p[..., 0], p[..., 1])
    a = np.arctan2(p[..., 1], p[..., 0])

    paint = mix(col((.19, .25, .2), shp), (.27, .32, .24), fbm(p, 14, 81))  # faded japanned green
    paint = np.where((part == 1)[..., None], mix(col((.46, .16, .11), shp), (.56, .27, .17), fbm(p, 17, 82)), paint)
    gold = (np.abs(z - .034) < .0022) | (np.abs(z - .176) < .0022) | ((part == 1) & (np.abs(r - .06) < .0022) & (n[..., 2] > .5))
    paint = mix(paint, (.55, .47, .28), gold * .85)

    lab = label_image()
    band = ((part == 0) & (z > .048) & (z < .158)).astype(np.float32)
    lv = np.clip((z - .048) / .11, .001, .999)
    lc = sample(lab, np.clip(u, 0, 1) % 1.0, lv)
    lc = mix(lc, (.68, .6, .45), ss(.45, .8, fbm(p, 13, 83)) * .4)          # sun fade
    lc = mix(lc, (.42, .29, .15), ss(.6, .76, fbm(p, 24, 84)) * .5)         # foxing and water stain
    torn = ss(.65, .71, fbm(p, 19, 85)) + ss(.56, .66, fbm(p, 31, 86)) * ss(.012, .0, np.minimum(z - .048, .158 - z))
    band = band * (1 - np.clip(torn, 0, 1))
    alb = mix(paint, lc, band)

    rimd = np.minimum.reduce([np.abs(z - .008), np.abs(z - .195), np.abs(z - .19), np.abs(z - .227)])
    nz = fbm(p, 42, 87)
    rust = ss(.018, .002, rimd + (nz - .5) * .032)
    rust = np.maximum(rust, ss(.63, .72, fbm(p, 16, 88)) * ss(.4, .6, fbm(p, 60, 89)))
    rust = np.maximum(rust, ss(.035, .0, z + (nz - .5) * .03))
    streak = ss(.55, .75, vnoise(np.stack([a * 9, z * 7, r * 0], -1), 1.0, 90)) * ss(.09, .0, np.abs(z - .187)) * (part == 0)
    rc = mix(col((.33, .15, .06), shp), (.16, .085, .045), ss(.4, .65, fbm(p, 80, 91)))
    rc = mix(rc, (.52, .29, .1), ss(.6, .75, fbm(p, 120, 92)) * .7)
    steel = ss(.58, .66, fbm(p, 33, 93)) * ss(.008, .0, rimd)
    alb = mix(alb, (.4, .22, .1), streak * .5)
    alb = mix(alb, rc, rust)
    alb = mix(alb, (.5, .48, .45), steel * (1 - rust * .5))
    scratch = ss(.035, .0, cracks(p * np.array((1, 1, 3.0)), 30, 94)) * ss(.55, .7, fbm(p, 14, 95))
    alb = mix(alb, (.62, .58, .5), scratch * .5)
    dust = np.clip(ss(.5, 1, n[..., 2]) * ss(.35, .7, fbm(p, 22, 96)) + ss(.05, .0, p[..., 2] + (nz - .5) * .04), 0, 1)
    alb = mix(alb, DUST, dust * .5)
    alb *= (.55 + .45 * ao)[..., None]
    metal = np.clip(.45 * (1 - band) * (1 - rust) + .9 * steel, 0, 1) * (1 - dust * .7)
    rough = np.clip(.42 + .1 * fbm(p, 9, 97) + .4 * rust + .3 * band + .35 * dust, 0, 1)
    h = -rust * .0006 * ss(.4, .7, fbm(p, 150, 98)) + rust * fbm(p, 220, 99) * .001 + band * .0004 + fbm(p, 30, 100) * .0012 - scratch * .0002
    save(alb, 'tin_albedo')
    save(orm(ao, rough, metal), 'tin_orm')
    save(normal_bake([o], h), 'tin_normal', 92)
    export([o], 'tin')


# ================================================================ 4. loose page
def page_art(W, H):
    R = random.Random(5)
    ink = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(ink)

    def script(x, y, width, size, strength):
        end = x + width
        while x < end:
            pts = []
            ln = R.randint(3, 9)
            phase = R.random() * 6
            for i in range(ln * 9):
                t = i / 9
                pts.append((x + t * size * .62 + math.sin(t * math.tau + phase) * size * .28,
                            y - abs(math.sin(t * math.pi + phase * .3)) * size * (.55 + (.8 if R.random() < .03 else 0)) + R.uniform(-1, 1)))
            d.line(pts, fill=strength, width=max(2, int(size * .13)), joint='curve')
            x += ln * size * .62 + size * .9

    script(W * .12, H * .1, W * .45, 36, 255)
    d.line([W * .12, H * .12, W * .6, H * .118], fill=200, width=3)
    for i in range(14):
        y = H * (.18 + i * .037)
        if 6 <= i <= 9:
            script(W * .1, y, W * .32, 24, R.randint(170, 235))
        else:
            script(W * .1 + (40 if i in (0, 10) else 0), y, W * R.uniform(.62, .76), 24, R.randint(170, 240))
    cx, cy = W * .67, H * .45  # a surveyor's sketch: ring, bearing lines, a standing stone
    d.ellipse([cx - 90, cy - 90, cx + 90, cy + 90], outline=220, width=4)
    for a in (-1.57, -.5, .9, 2.4):
        d.line([cx, cy, cx + math.cos(a) * 130, cy + math.sin(a) * 130], fill=190, width=3)
    d.polygon([(cx - 16, cy + 26), (cx - 6, cy - 46), (cx + 8, cy - 46), (cx + 16, cy + 26)], outline=240, width=4)
    script(W * .5, H * .78, W * .3, 30, 220)
    return np.asarray(ink.filter(ImageFilter.GaussianBlur(.7)), np.float32)[::-1] / 255


def page():
    reset()
    R = random.Random(9)
    W_, H_, NX, NY = .27, .37, 18, 24
    V, F, U = [], [], []
    for j in range(NY + 1):
        for i in range(NX + 1):
            u, v = i / NX, j / NY
            x, y = (u - .5) * W_, (v - .5) * H_
            if i in (0, NX):
                x += R.uniform(-.004, .002) * (1 if i else -1)
            if j in (0, NY):
                y += R.uniform(-.006, .001) * (1 if j else -1)
            c1 = max(0, 1 - math.hypot(u - 1, v - 1) / .55)
            c2 = max(0, 1 - math.hypot(u, v - .95) / .42)
            z = .006 + .062 * c1 ** 2 + .03 * c2 ** 2 + .007 * max(0, abs(u - .5) * 2 - .55) + .006 * noise.noise(Vector((x * 19, y * 19, 2))) \
                + .0025 * noise.noise(Vector((x * 60, y * 60, 5)))
            z -= .007 * math.exp(-((v - .52) * 14) ** 2)  # old fold
            x -= .018 * c1 ** 2
            y -= .012 * c1 ** 2
            V.append((x, y, z + .006 * math.exp(-((v - .52) * 14) ** 2) * 0))
    for j in range(NY):
        for i in range(NX):
            a = j * (NX + 1) + i
            F.append((a, a + 1, a + NX + 2, a + NX + 1))
            q = lambda ii, jj: (ii / NX, jj / NY)
            U.append([q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)])
    o = obj('page', V, F, 0, U)
    me = o.data
    at = me.uv_layers.new(name='atlas')
    for l in range(len(me.loops)):  # the sheet fills the atlas: no islands, full texel density
        s = me.uv_layers['src'].data[l].uv
        at.data[l].uv = (.01 + s.x * .98, .01 + s.y * .98)
    me.uv_layers.active = me.uv_layers['atlas']
    me.uv_layers['atlas'].active_render = True
    G = gbuffer([o], RES, .03)
    p, ao = G['pos'], G['ao']
    shp = ao.shape
    g = (np.arange(RES) + .5) / RES
    u, v = np.meshgrid(np.clip((g - .01) / .98, 0, 1), np.clip((g - .01) / .98, 0, 1))
    p2 = np.stack([(u - .5) * W_, (v - .5) * H_, u * 0], -1)
    ink = sample(page_art(1024, 1400), u.astype(np.float32), np.clip(v, .001, .999))[..., 0] if False else None
    art = page_art(1024, 1400)
    ink = sample(art[..., None], np.clip(u, .001, .999), np.clip(v, .001, .999))[..., 0]
    edge = np.minimum.reduce([u * W_, (1 - u) * W_, v * H_, (1 - v) * H_])
    paper = mix(col((.76, .68, .52), shp), (.68, .57, .39), ss(.35, .7, fbm(p2, 14, 111)))
    paper = mix(paper, (.5, .35, .19), ss(.035, .0, edge + (fbm(p2, 40, 112) - .5) * .045) * .75)
    ring = np.hypot(u * W_ - .19, v * H_ - .1) + (fbm(p2, 25, 113) - .5) * .025
    paper = mix(paper, (.55, .4, .22), np.exp(-((ring - .062) / .004) ** 2) * .6 + ss(.062, .04, ring) * .22)
    paper = mix(paper, (.45, .28, .13), ss(.71, .8, fbm(p2, 75, 114, 3)) * .65)
    paper *= (.93 + .12 * fbm(p2, 260, 115, 2))[..., None]
    fold = np.exp(-((v - .52) * 90) ** 2)
    paper = mix(paper, (.5, .4, .26), fold * .45)
    paper = mix(paper, (.2, .13, .09), ink * (.82 + .18 * fbm(p2, 30, 116)))
    dirt = ss(.55, .74, fbm(p2, 9, 117)) * .4
    paper = mix(paper, (.42, .32, .18), dirt)
    paper *= (.72 + .28 * ao)[..., None]
    h = fbm(p2, 70, 118) * .0016 + fbm(p2, 320, 119, 2) * .0003 + fold * .0012 + ink * .00008
    save(paper, 'page_albedo')
    save(orm(ao, np.full(shp, .88, np.float32), 0.0), 'page_orm')
    save(normal_bake([o], h), 'page_normal', 92)
    export([o], 'page')


for name, fn in (('camp', camp), ('satchel', satchel), ('tin', tin), ('page', page)):
    if name in ONLY:
        t = time.time()
        fn()
        print('DONE', name, round(time.time() - t), 's')
print('DONE all', round(time.time() - T0), 's')
