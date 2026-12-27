"""blender -b -P export.py -- OUTDIR : the game's model. One GLB: three LODs on one skeleton, the clips the game plays,
and the spring chain definitions (rig node extras)."""
import json, math, os, random, sys
import bpy
from mathutils import Vector as V

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build as B
import anim as A
import clips as C

OUT = sys.argv[sys.argv.index('--') + 1]
rig, objs, scythe, stats = B.build(OUT)
P = A.Pose(rig)


def parts_of_straw(part):
    """union-find over the faces: one stalk, one grain or one awn per component"""
    up = list(range(len(part.v)))

    def find(i):
        while up[i] != i:
            up[i] = up[up[i]]; i = up[i]
        return i
    for f in part.f:
        for i in f[1:]:
            up[find(i)] = find(f[0])
    comps = {}
    for i in range(len(part.v)):
        comps.setdefault(find(i), [[], []])[0].append(i)
    for k, f in enumerate(part.f):
        comps[find(f[0])][1].append(k)
    return list(comps.values())


def straw_lod(part, keep, ear_keep, rows_keep, wide, ear_size):
    r = random.Random(5)
    out = B.Part('straw')
    for ids, fids in parts_of_straw(part):
        n = len(ids)
        nc = 2 if len(fids) == n // 2 - 1 and n % 2 == 0 and n >= 6 else 3 if n % 3 == 0 and len(fids) == n - 3 and n >= 9 else 0
        if nc:                                   # a stalk: fewer of them, fewer joints, wider
            if r.random() > keep:
                continue
            rows = [ids[i:i + nc] for i in range(0, n, nc)]
            pick = [rows[round(t * (len(rows) - 1))] for t in rows_keep]
            uvs = {}
            for k in fids:
                for c, i in enumerate(part.f[k]):
                    uvs[i] = part.uv[k][c]
            verts, uv, w = [], [], []
            for row in pick:
                mid = sum((part.v[i] for i in row), V()) / nc
                for i in row:
                    verts.append(mid + (part.v[i] - mid) * wide); uv.append(uvs[i]); w.append(part.w[i])
            faces = [(a * nc + j, a * nc + (j + 1) % nc, (a + 1) * nc + (j + 1) % nc, (a + 1) * nc + j) for a in range(len(pick) - 1) for j in range(1 if nc == 2 else nc)]
            out.add(verts, faces, [[uv[i] for i in f] for f in faces], w)
        elif n == 6 and r.random() <= ear_keep:   # a grain of an ear
            mid = sum((part.v[i] for i in ids), V()) / n
            back = {i: j for j, i in enumerate(ids)}
            out.add([mid + (part.v[i] - mid) * ear_size for i in ids], [tuple(back[i] for i in part.f[k]) for k in fids], [part.uv[k] for k in fids], [part.w[i] for i in ids])
    return out


def mesh_object(name, part, mat):
    me = bpy.data.meshes.new(name); me.from_pydata(part.v, [], part.f)
    uvl = me.uv_layers.new(name='UVMap')
    k = 0
    for f in part.uv:
        for uv in f:
            uvl.data[k].uv = uv; k += 1
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    groups = {}
    for i, w in enumerate(part.w):
        top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(v for _, v in top) or 1
        for n, v in top:
            if v / tot >= 0.004:
                if n not in groups:
                    groups[n] = ob.vertex_groups.new(name=n)
                groups[n].add([i], v / tot, 'REPLACE')
    ob.modifiers.new('rig', 'ARMATURE').object = rig
    ob.parent = rig
    return ob


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


from mathutils.bvhtree import BVHTree


def occluders():
    v, f, w = [], [], []
    for key, part in B.PARTS.items():
        n = len(v); v.extend(part.v); f.extend([tuple(i + n for i in face) for face in part.f])
        w.extend([0.55 if key == 'cloth' else 1.0] * len(part.f))
    n = len(v)
    v.extend([V((-3, -3, 0)), V((3, -3, 0)), V((3, 3, 0)), V((-3, 3, 0))]); f.append((n, n + 1, n + 2, n + 3)); w.append(1.0)
    return BVHTree.FromPolygons(v, f), w


def bake_ao(ob, bvh, weight, key):
    me = ob.data
    rnd = random.Random(11)
    dirs = []
    while len(dirs) < 20:
        d = V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < d.length <= 1:
            d.normalize(); dirs.append(d)
    reach, strength = {'straw': (0.16, 0.85), 'inner': (0.2, 0.7), 'solid': (0.14, 0.95), 'cloth': (0.18, 0.55), 'metal': (0.1, 0.4)}[key]
    normals = [V(n.vector) for n in me.vertex_normals]
    ao = []
    for i, vert in enumerate(me.vertices):
        n = normals[i]
        hit = tot = 0.0
        for d in dirs:
            if key in ('straw', 'cloth', 'inner'):              # thin two-sided things: the outward side decides
                out = V((vert.co.x, vert.co.y, 0.25)).normalized()
                if d.dot(out) < 0:
                    d = -d
            elif d.dot(n) < 0:
                d = -d
            loc, nn, idx, dist = bvh.ray_cast(vert.co + d * 0.012, d, reach)
            tot += 1
            if idx is not None:
                hit += weight[idx] * (1 - 0.5 * dist / reach)
        ao.append(max(0.34, 1 - 0.8 * strength * hit / tot))
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i, a in enumerate(ao):
        col.data[i].color = (a, a * (0.96 + 0.04 * a), a * (0.9 + 0.1 * a), 1.0)     # shade in straw is a little warm
    me.color_attributes.active_color = col
    me.color_attributes.render_color_index = 0
    return sum(ao) / max(1, len(ao))


SPEC = {1: dict(straw=(0.37, 0.34, (0, 0.34, 0.68, 1), 2.2, 1.6), solid=0.21, cloth=0.27, inner=0.65, metal=0.55),
        2: dict(straw=(0.11, 0.09, (0, 0.5, 1), 4.6, 3.0), solid=0.048, cloth=0.065, inner=0.25, metal=0.22)}
src = {o.name.split('_')[1]: o for o in objs}
for key, o in src.items():
    o.name = f'wife_{key}_lod0'
for lod, spec in SPEC.items():
    total = 0
    for key, o in src.items():
        if key == 'straw':
            ob = mesh_object(f'wife_straw_lod{lod}', straw_lod(B.PARTS['straw'], *spec['straw']), o.data.materials[0])
        else:
            ob = o.copy(); ob.data = o.data.copy(); ob.name = f'wife_{key}_lod{lod}'; bpy.context.collection.objects.link(ob)
            ob.modifiers.clear()
            d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = spec[key]; d.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = ob
            bpy.ops.object.modifier_apply(modifier='d')
            ob.modifiers.new('rig', 'ARMATURE').object = rig
        total += tris(ob.data)
    print('CHECK lod', lod, 'triangles', total)

bvh, weight = occluders()
for o in [o for o in bpy.context.collection.objects if o.name.startswith('wife_') and o.type == 'MESH']:
    print('CHECK ao', o.name, round(bake_ao(o, bvh, weight, o.name.split('_')[1]), 3))

# ---- the clips the game plays
G = C.gait('hunt', C.v_hunt)
j = 0
while G.S[j] < 0.5:
    j += 2
HUNT_CYCLE = G.S[j + 2] - G.S[j]
T0 = G.S[j] / C.v_hunt(0)
GP = C.gait('pacing', lambda t: 0.85)
k = 0
while GP.S[k] < 0.5:
    k += 2
PACE_CYCLE = GP.S[k + 2] - GP.S[k]
CLIPS = {'rest': (C.rest, 4.0), 'stalk': (A.walk, A.CYCLE), 'hunt': (lambda P, sc, t: C.hunt(P, sc, T0 + t), HUNT_CYCLE / C.v_hunt(0)),
         'pacing': (lambda P, sc, t: C.pacing(P, sc, GP.S[k] / 0.85 + t), PACE_CYCLE / 0.85), 'sweep': (C.sweep, 2.9),
         'stagger': (C.stagger, 2.6), 'bow': (C.bow, 4.2)}
A.CLIPS = {n: (f, d, {}) for n, (f, d) in CLIPS.items()}
A.key_clips.sc = scythe
bpy.context.scene.render.fps = 30; bpy.context.scene.render.fps_base = 1.0     # or the clips play 25% slow
A.key_clips(rig)

# ---- chains, in anchor-bone space, with the names three.js gives the bones
clean = lambda n: n.replace('.', '')
defs = []
for c in B.CHAINS:
    inv = P.rest[c['anchor']].inverted()
    d = {key: v for key, v in c.items() if key not in ('pts', 'bones')}
    d['anchor'] = clean(c['anchor']); d['bones'] = [clean(b) for b in c['bones']]
    d['pts'] = [[round(x, 5) for x in inv @ p] for p in c['pts']]
    defs.append(d)
ix = {c['name']: i for i, c in enumerate(B.CHAINS)}
rings = [[ix[f'skirt{i}'], ix[f'skirt{(i + 1) % B.NSK}'], 2.2, 0.3] for i in range(B.NSK)]
rings += [[ix[f'veil{i}'], ix[f'veil{i + 1}'], 1.12] for i in range(4)]
rings += [[ix[f'shawl{i}'], ix[f'shawl{(i + 1) % 8}'], 1.3] for i in range(8)]
rig['wife'] = json.dumps(dict(chains=defs, rings=rings, stride=dict(stalk=A.STRIDE, hunt=HUNT_CYCLE, pacing=PACE_CYCLE)))
bpy.ops.export_scene.gltf(filepath=f'{OUT}/raw.glb', export_format='GLB', export_animation_mode='ACTIONS', export_image_format='AUTO',
                          export_yup=True, export_skins=True, export_apply=False, export_extras=True,
                          export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True)
print('CHECK stride', A.STRIDE, HUNT_CYCLE, PACE_CYCLE, 'bones', len(rig.data.bones))
print('DONE export')
