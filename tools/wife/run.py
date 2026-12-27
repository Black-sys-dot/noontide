"""blender -b -P run.py -- OUTDIR [stills|all]   build -> GLB -> chain sim (the game's wifeChains.js) -> renders"""
import json, math, os, random, subprocess, sys, time
import bpy
from mathutils import Vector as V, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build as B
import anim as A
import clips as C

OUT, MODE = sys.argv[sys.argv.index('--') + 1:][:2]
T0 = time.time()
rig, objs, scythe, stats = B.build(OUT)
print('TRIS built', stats['total'], f'{time.time() - T0:.0f}s')
P = A.Pose(rig)
ORDER = [b.name for b in rig.data.bones]

# ---- GLB with the body clips
A.key_clips.sc = scythe
A.key_clips(rig)
bpy.ops.export_scene.gltf(filepath=f'{OUT}/wife.glb', export_format='GLB', export_animation_mode='ACTIONS', export_image_format='WEBP',
                          export_image_quality=85, export_yup=True, export_skins=True, export_apply=False)
json.dump(dict(tris=stats, bones=len(ORDER), clips={'stalk_walk': dict(seconds=A.CYCLE, stride=A.STRIDE), 'turn_left': dict(seconds=A.TURN_T, deg=90),
          'turn_right': dict(seconds=A.TURN_T, deg=-90)}, glb_bytes=os.path.getsize(f'{OUT}/wife.glb')), open(f'{OUT}/meta.json', 'w'), indent=1)
print('CHECK glb', os.path.getsize(f'{OUT}/wife.glb'), 'bytes')
rig.animation_data_clear()


# ---- simulate
def defs():
    out = []
    for c in B.CHAINS:
        inv = P.rest[c['anchor']].inverted()
        d = {k: v for k, v in c.items() if k not in ('pts', 'bones')}
        d['pts'] = [list(inv @ p) for p in c['pts']]
        out.append(d)
    return out


def rings():
    ix = {c['name']: i for i, c in enumerate(B.CHAINS)}
    r = [[ix[f'skirt{i}'], ix[f'skirt{(i + 1) % B.NSK}'], 2.6, 0.15] for i in range(B.NSK)]
    r += [[ix[f'veil{i}'], ix[f'veil{i + 1}'], 1.35] for i in range(4)]
    r += [[ix[f'shawl{i}'], ix[f'shawl{(i + 1) % 8}'], 1.3] for i in range(8)]
    return r


def simulate(name, pose, times, speed=0.0, warm=2.0, gait=0.0):
    """-> list of (solved armature matrices, root world matrix, chain points)"""
    nw = int(warm * A.FPS)
    all_t = [times[0] - (nw - i) / A.FPS for i in range(nw)] + list(times)
    frames, keep = [], []
    for t in all_t:
        P.m = {}
        yaw, pos = pose(P, t) or 0.0, None
        if isinstance(yaw, tuple):
            yaw, pos = yaw
        for n in ORDER:
            if n not in P.m:
                P.m[n] = P.base(n)
        W = Matrix.Translation(pos if pos is not None else (0, -speed * t, 0)) @ Matrix.Rotation(yaw, 4, 'Z')
        col = lambda M: [M[r][c] for c in range(4) for r in range(4)]
        frames.append(dict(anchors={c['anchor']: col(W @ P.m[c['anchor']]) for c in B.CHAINS},
                           caps=[list(W @ a) + list(W @ b) + [r, leg] for a, b, r, leg in A.capsules(P)],
                           center=list(W @ P.m['hips'].translation), wave=gait(t) if callable(gait) else gait, phase=(t / A.CYCLE) % 1.0))
        keep.append((dict(P.m), W))
    src, dst = f'{OUT}/_{name}_in.json', f'{OUT}/_{name}_out.json'
    json.dump(dict(defs=defs(), rings=rings(), frames=frames, fps=A.FPS), open(src, 'w'))
    subprocess.run(['node', f'{HERE}/chains_cli.mjs', f'{HERE}/wifeChains.mjs', src, dst], check=True, timeout=120)
    pts = json.load(open(dst))
    os.remove(src); os.remove(dst)
    return [(m, W, p) for (m, W), p in zip(keep[nw:], pts[nw:])]


def show(state):
    m, W, pts = state
    P.m = dict(m)
    Wi = W.inverted()
    for n in ORDER:                      # chain bones: aim each at its next particle
        if n.startswith(('skirt', 'veil', 'shawl', 'ribbon')):
            del P.m[n]
    for c, flat in zip(B.CHAINS, pts):
        q = [Wi @ V(flat[i:i + 3]) for i in range(0, len(flat), 3)]
        for j, n in enumerate(c['bones']):
            base = P.base(n)
            R = base.to_3x3()
            want = q[j + 1] - q[j]
            R = (R @ V((0, 1, 0))).rotation_difference(want).to_matrix() @ R
            P.put(n, R, q[j])
    rig.matrix_world = W
    A.apply(rig, P, ORDER)


# ---- the stage
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
pref = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        pref.compute_device_type = kind; pref.get_devices()
        if any(d.type == kind for d in pref.devices):
            for d in pref.devices:
                d.use = d.type == kind
            sc.cycles.device = 'GPU'; print('device', kind)
            break
    except Exception as e:
        print('device', kind, e)
sc.cycles.use_denoising = True
sc.cycles.transparent_max_bounces = 256
sc.cycles.max_bounces = 6
sc.render.use_persistent_data = True
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 92
w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB')
nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
e = ramp.color_ramp.elements
e[0].position, e[0].color = 0.0, (0.88, 0.72, 0.44, 1)
e[1].position, e[1].color = 0.5, (0.30, 0.46, 0.66, 1)
ramp.color_ramp.elements.new(0.08).color = (0.80, 0.74, 0.60, 1)
nt.links.new(ramp.outputs[0], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.85
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.4; sun.data.color = (1.0, 0.84, 0.58); sun.data.angle = 0.02
sun.rotation_euler = (math.radians(46), 0, math.radians(-38))
rim = bpy.data.objects.new('rim', bpy.data.lights.new('rim', 'SUN')); sc.collection.objects.link(rim)
rim.data.energy = 2.0; rim.data.color = (1.0, 0.82, 0.55); rim.rotation_euler = (math.radians(60), 0, math.radians(150))


def flat_mat(name, color, rough=0.9):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    return m


def ground():
    r = random.Random(11)
    def mesh(name, verts, faces, mat):
        me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.materials.append(mat)
        ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    mesh('soil', [(-60, -60, -0.004), (60, -60, -0.004), (60, 60, -0.004), (-60, 60, -0.004)], [(0, 1, 2, 3)], flat_mat('soil', (0.22, 0.135, 0.05)))
    mats = [flat_mat(f'st{i}', c) for i, c in enumerate(((0.55, 0.39, 0.15), (0.36, 0.25, 0.09), (0.68, 0.52, 0.22)))]
    for k, mat in enumerate(mats):
        v, f = [], []
        for i in range(3500):                       # trampled straw: fixed marks, so sliding feet would show
            x, y, a, L = r.uniform(-5, 5), r.uniform(-13, 6), r.uniform(0, 6.3), r.uniform(0.06, 0.28)
            dx, dy, wx, wy = math.cos(a) * L, math.sin(a) * L, -math.sin(a) * 0.006, math.cos(a) * 0.006
            n = len(v); z = r.uniform(0.001, 0.008)
            v += [(x - wx, y - wy, z), (x + wx, y + wy, z), (x + dx, y + dy, z + r.uniform(0, 0.02))]; f.append((n, n + 1, n + 2))
        for i in range(2600):                       # standing wheat, well clear of her path
            x = r.choice((-1, 1)) * r.uniform(2.4, 14); y = r.uniform(-20, 14)
            if (i % 2) == 0:
                x = r.uniform(-14, 14); y = r.uniform(7, 30)
            if -1 < y < 1 or (x > 1.5 and i % 7):    # keep the side camera (on +X) clear
                x = -abs(x)
            h = r.uniform(0.45, 0.95)
            for s in range(3):
                bx, by = x + r.uniform(-0.1, 0.1), y + r.uniform(-0.1, 0.1); lx, ly = r.uniform(-0.15, 0.15), r.uniform(-0.15, 0.15)
                n = len(v)
                v += [(bx - 0.005, by, 0), (bx + 0.005, by, 0), (bx + lx, by + ly, h), (bx + lx + 0.014, by + ly, h - 0.02), (bx + lx * 1.15, by + ly * 1.15, h + 0.09), (bx + lx - 0.014, by + ly, h - 0.02)]
                f += [(n, n + 1, n + 2), (n + 2, n + 3, n + 4, n + 5)]
        mesh(f'straw{k}', v, f, mat)


ground()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam


def aim(pos, look, lens):
    cam.location = V(pos); cam.data.lens = lens
    cam.rotation_euler = (V(look) - V(pos)).to_track_quat('-Z', 'Y').to_euler()


def render(path, size, samples):
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.cycles.samples = samples
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ---- stills
st = simulate('stand', lambda P, t: A.stand(P, scythe, t), [3.0], warm=3.0)[0]
show(st)
S = f'{OUT}/stills'
for name, pos, look, lens, size in (
        ('front', (-0.1, -10.5, 1.45), (-0.1, 0, 1.66), 90, (832, 1280)),
        ('quarter', (6.2, -8.3, 1.7), (-0.1, 0, 1.64), 90, (832, 1280)),
        ('side', (10.4, -0.2, 1.6), (0, -0.2, 1.64), 90, (832, 1280)),
        ('back', (0.6, 10.5, 1.6), (-0.1, 0, 1.64), 90, (832, 1280)),
        ('head', (0.75, -2.3, 2.92), (0, -0.05, 2.86), 85, (900, 900)),
        ('hand', (-1.45, -1.3, 2.22), (-0.70, -0.17, 2.08), 170, (900, 900)),
        ('hem', (2.0, -3.2, 1.0), (0, 0, 0.55), 60, (900, 900)),
        ('bust', (-0.25, -4.6, 2.35), (-0.03, -0.05, 2.70), 135, (900, 900)),
        ('bust34', (2.6, -3.6, 2.75), (0, -0.05, 2.72), 135, (900, 900))):
    if MODE.startswith('c:') or MODE == 'quick' and name not in ('front', 'head') or MODE == 'up' and name not in ('head', 'bust', 'bust34', 'hand'):
        continue
    aim(pos, look, lens); render(f'{S}/{name}.jpg', size, 48)
print('DONE stills', f'{time.time() - T0:.0f}s')

# ---- films
def straw_bits(n, seed):
    """loose stalks for the hit and the dissolve (the game will spawn its own)"""
    r = random.Random(seed)
    mat = flat_mat(f'bits{seed}', (0.72, 0.52, 0.18))
    out = []
    for i in range(n):
        me = bpy.data.meshes.new('bit'); L = r.uniform(0.08, 0.26)
        me.from_pydata([(-L / 2, 0, -0.006), (-L / 2, 0, 0.006), (L / 2, 0, 0)], [], [(0, 1, 2)]); me.materials.append(mat)
        ob = bpy.data.objects.new('bit', me); sc.collection.objects.link(ob); ob.hide_render = True
        out.append((ob, [r.random() for _ in range(10)]))
    return out


def fly(bits, t, origin_z, spread, speed, rise):
    for ob, v in bits:
        born = v[0] * spread
        x = t - born
        ob.hide_render = x < 0
        if x < 0:
            continue
        a = v[1] * 6.283; s = speed * (0.35 + v[2])
        z = origin_z(v[3], born) + (rise * (0.3 + v[4])) * x - 2.6 * x * x
        ob.location = (math.cos(a) * (0.12 + s * x), math.sin(a) * (0.12 + s * x) + (v[5] - 0.5) * 0.2, max(0.012, z))
        ob.rotation_euler = (v[6] * 6 + x * 7 * (v[7] - 0.5), v[8] * 6 + x * 6 * (v[9] - 0.5), a) if z > 0.02 else (0, 0, a)


def breakup(n=2600, seed=4):
    """she comes apart into drifting straw and linen threads, each leaving from where she was, the top first"""
    r = random.Random(seed)
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objs:
        ev = o.evaluated_get(dg); me = ev.to_mesh()
        pts += [ev.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    mats = [flat_mat('b_straw', (0.72, 0.52, 0.18)), flat_mat('b_straw2', (0.50, 0.34, 0.11)), flat_mat('b_linen', (0.80, 0.74, 0.60))]
    out = []
    for i in range(n):
        p0 = pts[r.randrange(len(pts))].copy()
        linen = p0.z > 2.3 and r.random() < 0.75 or r.random() < 0.08
        L = r.uniform(0.06, 0.20); wd = 0.0025 if linen else 0.0055
        me = bpy.data.meshes.new('bit')
        if linen:           # a loose thread, bent
            me.from_pydata([(-L / 2, 0, -wd), (-L / 2, 0, wd), (0, L * 0.22, wd), (0, L * 0.22, -wd), (L / 2, -L * 0.05, 0)], [], [(0, 1, 2, 3), (3, 2, 4)])
        else:
            me.from_pydata([(-L / 2, 0, -wd), (-L / 2, 0, wd), (L / 2, 0, 0)], [], [(0, 1, 2)])
        me.materials.append(mats[2] if linen else mats[r.random() < 0.35])
        ob = bpy.data.objects.new('bit', me); sc.collection.objects.link(ob); ob.hide_render = True
        thr = 1.12 - 0.19 * p0.z + r.uniform(-0.12, 0.16)
        born = max(0.0, (thr - 0.40) / 1.0) * 1.6
        out.append((ob, p0, born, linen, [r.random() for _ in range(8)]))
    return out


def drift(bits, x):
    """x = seconds since the break-up started"""
    for ob, p0, born, linen, v in bits:
        a = x - born
        ob.hide_render = a < 0
        if a < 0:
            continue
        fall = (0.35 if linen else 0.9) * (0.5 + v[0])
        swirl = math.sin(a * (2 + 3 * v[1]) + v[2] * 6.3)
        px = p0.x + (v[3] - 0.5) * 0.7 * a + 0.55 * a * a * 0.5 + 0.07 * swirl * min(1, a * 3)
        py = p0.y + (v[4] - 0.5) * 0.7 * a + 0.05 * swirl
        z = p0.z + 0.30 * v[5] * a - fall * a * a
        ob.location = (px, py, max(0.012, z))
        ob.rotation_euler = (v[6] * 6 + a * 5 * (v[1] - 0.5), v[7] * 6 + a * 4 * (v[2] - 0.5), v[3] * 6 + a) if z > 0.015 else (0, 0, v[3] * 6)


def add_dissolve():
    """every one of her materials: gone where progress has passed a mix of noise and height (top goes last)"""
    nodes = []
    for m in {s.material for o in objs for s in o.material_slots}:
        nt = m.node_tree
        outn = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        src = outn.inputs['Surface'].links[0].from_socket
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        noise = nt.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 9.0
        nt.links.new(geo.outputs['Position'], noise.inputs['Vector'])
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(geo.outputs['Position'], sep.inputs[0])
        h = nt.nodes.new('ShaderNodeMath'); h.operation = 'MULTIPLY_ADD'; h.inputs[1].default_value = -0.19; h.inputs[2].default_value = 0.62
        nt.links.new(sep.outputs['Z'], h.inputs[0])
        f = nt.nodes.new('ShaderNodeMath'); nt.links.new(noise.outputs['Fac'], f.inputs[0]); nt.links.new(h.outputs[0], f.inputs[1])
        gone = nt.nodes.new('ShaderNodeMath'); gone.operation = 'GREATER_THAN'
        nt.links.new(f.outputs[0], gone.inputs[1]); gone.inputs[0].default_value = -1.0
        tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(gone.outputs[0], mix.inputs['Fac']); nt.links.new(src, mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], outn.inputs['Surface'])
        nodes.append(gone.inputs[0])
    return nodes


if MODE not in ('stills', 'up'):
    quick = MODE == 'quick' or MODE.startswith('c:')
    # telling view: (offset, look offset, lens, follows her); player view: distance in front of the start
    TELL = dict(rest=((5.6, -8.4, 1.9), (-0.1, 0, 1.62), 80, False), hunt=((10.5, -1.6, 1.7), (0, -0.1, 1.55), 70, True),
                transition=((9.0, -6.0, 2.0), (-0.1, 0, 1.55), 70, True), sweep=((6.0, -10.0, 5.6), (0, -1.3, 1.45), 52, False),
                stagger=((9.6, -3.6, 1.7), (0, 0, 1.6), 80, False), bow=((7.4, -6.4, 1.9), (0, -0.2, 1.45), 75, False),
                pacing=((0.0, -11.0, 1.8), (0, 0, 1.5), 70, False), turn=((3.6, -10.0, 2.0), (0, 0, 1.6), 80, False))
    TELL['stalk_walk'] = ((10.5, -1.6, 1.7), (0, -0.1, 1.55), 70, True)
    FRONT = dict(stalk_walk=7.6, rest=4.6, hunt=9.6, transition=11.5, sweep=5.3, stagger=4.6, bow=5.0, pacing=6.0, turn=5.0)
    dis = None
    names = ['stalk_walk'] + list(C.LIST) + ['turn']
    if MODE.startswith('c:'):
        names = MODE[2:].split(',')
    for name in names:
        if name == 'stalk_walk':
            fn = lambda P, t: A.walk(P, scythe, t); dur = 2 * A.CYCLE
        elif name == 'turn':
            fn = lambda P, t: A.turn(P, scythe, max(0, t - 0.4), 1); dur = A.TURN_T + 1.4
        else:
            fn = (lambda f: lambda P, t: f(P, scythe, t))(C.LIST[name][0]); dur = C.LIST[name][1]
        moving = name in ('hunt', 'transition', 'pacing', 'stalk_walk')
        g = 1.0 if name in ('hunt',) else (lambda t: 0.8) if moving else 0.0
        st = simulate(name, fn, [i / A.FPS for i in range(int(dur * A.FPS))], speed=A.STRIDE / A.CYCLE if name == 'stalk_walk' else 0.0, warm=3.0, gait=g)
        if name == 'bow':
            dis = dis or add_dissolve()
        bits = straw_bits(130, 3) if name == 'stagger' else []
        torn = None
        step = (3 if name in ('sweep', 'stagger') else 6) if quick else (2 if name in ('rest', 'turn') else 1)
        pos, look, lens, follow = TELL[name]
        for i, state in enumerate(st):
            if i % step:
                continue
            t = i / A.FPS
            show(state)
            if name == 'stagger':
                fly(bits, t - 0.3, lambda u, born: 1.3 + 1.2 * u, 0.1, 1.5, 2.4)
            if name == 'bow':
                p = max(0.0, (t - 1.7) / 1.6)
                for d_ in dis:
                    d_.default_value = 0.40 + p * 1.0 if p > 0 else -1.0
                for o in objs:
                    o.hide_render = p >= 1.0 or (p > 0.3 and o.name == 'wife_inner')
                    o.visible_shadow = p <= 0           # no black insides while she is open
                if p > 0:
                    if torn is None:
                        bpy.context.view_layer.update()
                        torn = breakup()
                    drift(torn, t - 1.7)
            y = state[1].translation.y if follow else 0.0
            aim((pos[0], pos[1] + y, pos[2]), (look[0], look[1] + y, look[2]), lens)
            render(f'{OUT}/film/{name}_a_{i:03d}.jpg', (400, 500) if quick else (480, 600), 8)
            aim((0.35, -FRONT[name], 1.7), (0.0, 0.0, 1.72), 21)
            render(f'{OUT}/film/{name}_b_{i:03d}.jpg', (500, 400) if quick else (680, 540), 8)
        for ob, _ in bits:
            bpy.data.objects.remove(ob)
        for b_ in torn or []:
            bpy.data.objects.remove(b_[0])
        for o in objs:
            o.hide_render = False
            o.visible_shadow = True
        if name == 'bow':
            for s in dis:
                s.default_value = -1.0
        print(f'DONE {name} film', f'{time.time() - T0:.0f}s')
    for k, v in C.ERR.items():
        print(f'CHECK grip error {k} {v * 1000:.0f} mm')
    for i in range(0, 45):
        T = 0.75 + i / 100
        if C.theta(T) >= 0:
            print(f'CHECK sweep blade crosses the player at {T:.2f} s after the wind-up starts (hit window 0.85-1.02)')
            break
    for name in [n for n in ('hunt', 'transition', 'pacing') if n in C.GAITS]:
        G = C.GAITS[name]; worst = 0.0; held = {}
        for i in range(int(C.LIST[name][1] * 120)):
            d, _ = G.at(i / 120)
            for side, par in (('L', 0), ('R', 1)):
                S, D, S2, D2 = G.plant(d, par)
                if S < d < S + D * 0.5:
                    f = G.foot(d, side, 1 if side == 'L' else -1)
                    if f[1] == 0:
                        wy = f[0].y - d
                        worst = max(worst, abs(wy - held.setdefault((side, S), wy)))
        print(f'CHECK {name} planted foot drift {worst * 1000:.0f} mm')
