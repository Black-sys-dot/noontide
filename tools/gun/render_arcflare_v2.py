"""Critique renders of an exported Arcflare GLB (v1 or v2), reference-sheet views plus the in-game camera.
blender -b -P render_arcflare_v2.py -- <glb> <outprefix> [views] [samples]"""
import bpy, math, sys
from mathutils import Vector, Matrix, Euler

A = sys.argv[sys.argv.index('--') + 1:]
GLB, PFX = A[0], A[1]
VIEWS = (A[2] if len(A) > 2 else 'hero,side,front,back,player,ads,rear34,muzzle').split(',')
SAMPLES = int(A[3]) if len(A) > 3 else 64

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
cy = sc.cycles; cy.samples = SAMPLES; cy.use_denoising = True
pr = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA'):
    try:
        pr.compute_device_type = t; pr.get_devices()
        if any(d.type == t for d in pr.devices):
            for d in pr.devices: d.use = (d.type == t)
            cy.device = 'GPU'; print('render device', t); break
    except Exception as e:
        print('dev', e)
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = 0.0

w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'], sep.inputs[0])
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -1.0; mr.inputs['From Max'].default_value = 1.0
nt.links.new(sep.outputs[2], mr.inputs[0])
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.05, 0.04, 0.065, 1); ramp.color_ramp.elements[1].color = (0.85, 0.82, 0.92, 1)
e = ramp.color_ramp.elements.new(0.55); e.color = (0.25, 0.21, 0.30, 1)
nt.links.new(mr.outputs[0], ramp.inputs[0])
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.55
out = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(ramp.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], out.inputs[0])
# camera sees a flat sheet-like backdrop, reflections see the gradient
lp = nt.nodes.new('ShaderNodeLightPath'); bg2 = nt.nodes.new('ShaderNodeBackground'); bg2.inputs['Color'].default_value = (0.052, 0.044, 0.065, 1)
mx = nt.nodes.new('ShaderNodeMixShader'); nt.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0])
nt.links.new(bg.outputs[0], mx.inputs[1]); nt.links.new(bg2.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])

roots = [o for o in sc.collection.all_objects if o.parent is None]
root = next(o for o in roots if o.name.startswith('arcflare'))
charm = next((o for o in bpy.data.objects if o.name == 'charm'), None)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.clip_start = 0.005


def area(loc, tgt, energy, size, color=(1, 1, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = energy; l.size = size; l.color = color
    o = bpy.data.objects.new('a', l); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def studio(campos, tgt):
    """key above-left of the camera, soft fill, pink rim from behind"""
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
    t = Vector(tgt); d = (Vector(campos) - t).normalized()
    right = d.cross(Vector((0, 0, 1))).normalized() * -1; up = Vector((0, 0, 1))
    area(t + d * 0.45 + up * 0.45 - right * 0.35, t, 6.5, 0.3, (1, 0.95, 0.9))
    area(t + d * 0.5 + right * 0.6, t, 2.2, 0.9, (0.9, 0.9, 1))
    area(t - d * 0.4 + right * 0.25 + up * 0.35, t, 5.0, 0.3, (1, 0.72, 0.86))
    area(t + up * 0.6, t, 1.5, 0.5)


def look(loc, tgt, lens):
    cam.data.type = 'PERSP'; cam.data.sensor_fit = 'AUTO'; cam.location = loc
    cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens


def ortho(loc, tgt, scale):
    look(loc, tgt, 50); cam.data.type = 'ORTHO'; cam.data.ortho_scale = scale


def shoot(name, w_, h_):
    sc.render.resolution_x, sc.render.resolution_y = w_, h_
    sc.render.filepath = PFX + '_' + name + '.png'
    bpy.ops.render.render(write_still=True)


def bounds():
    bpy.context.view_layer.update()
    co = [o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == 'MESH' for c in o.bound_box]
    return Vector([min(c[i] for c in co) for i in range(3)]), Vector([max(c[i] for c in co) for i in range(3)])


def game_pose(pos, rot):
    """the exact in-game transform (fps.js loader + config pose), converted from three.js to Blender axes."""
    mn, mxx = bounds()
    mn3 = Vector((mn.x, mn.z, -mxx.y)); mx3 = Vector((mxx.x, mxx.z, -mn.y))
    size = mx3 - mn3; k = 0.26 / max(size)
    c = (mn3 + mx3) * 0.5 * k
    off = Vector((-c.x, -(mn3.y * k + size.y * k * 0.4), -c.z))
    # the loader turns the model by pi and the holder turns it back: net rotation is the pose only
    M3 = (Matrix.Translation(Vector(pos)) @ Euler(rot, 'ZYX').to_matrix().to_4x4()
          @ Matrix.Translation(off) @ Matrix.Scale(k, 4))
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    return C @ M3 @ C.inverted()


HOME = root.matrix_world.copy()
for v in VIEWS:
    root.matrix_world = HOME
    if charm:
        for o in charm.children_recursive: o.hide_render = v in ('player', 'ads', 'rear34')
    t = (0, 0.028, 0.012)
    if v == 'hero':
        tt = (0, 0.038, 0.006); p = (-0.44, 0.42, 0.085); studio(p, tt); look(p, tt, 66); shoot('hero', 1200, 1150)
    elif v == 'muzzle':
        tt = (0, 0.185, 0.047); p = (-0.09, 0.36, 0.09); studio(p, tt); look(p, tt, 80); shoot('muzzle', 800, 700)
    elif v == 'side':
        p = (-1.0, 0.06, 0.006); studio(p, (0, 0.06, 0.006)); ortho(p, (0, 0.06, 0.006), 0.31); shoot('side', 1400, 1000)
    elif v == 'front':
        p = (0, 1.0, 0.008); studio((-0.4, 0.8, 0.1), (0, 0.1, 0)); ortho(p, (0, 0, 0.008), 0.22); shoot('front', 700, 1000)
    elif v == 'back':
        p = (0, -1.0, 0.008); studio((-0.3, -0.8, 0.2), (0, -0.05, 0)); ortho(p, (0, 0, 0.008), 0.22); shoot('back', 700, 1000)
    elif v == 'rear34':
        tt = (0, -0.02, 0.03); p = (-0.22, -0.36, 0.19); studio(p, tt); look(p, tt, 80); shoot('rear34', 1200, 900)
    elif v in ('player', 'ads'):
        if v == 'player': root.matrix_world = game_pose((0.275, -0.270, -0.74), (-0.065, 0.35, -0.11)) @ HOME
        else: root.matrix_world = game_pose((0.0, -0.128, -0.62), (0, 0, 0)) @ HOME
        cam.data.type = 'PERSP'; cam.location = (0, 0, 0); cam.rotation_euler = (math.radians(90), 0, 0)
        cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 32; cam.data.lens = 16 / math.tan(math.radians(27.5))
        for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
        g = (0.2, 0.7, -0.25)
        area((-0.5, 0.2, 0.55), g, 16, 0.4, (1, 0.95, 0.88)); area((0.6, 0.1, -0.1), g, 4, 0.8, (1, 0.87, 0.78)); area((0.5, 1.2, 0.4), g, 10, 0.6, (0.8, 0.86, 1))
        area((0.1, 0.5, 0.8), g, 6, 0.8)
        sc.render.use_border = True; sc.render.use_crop_to_border = True
        b = (0.56, 0.90, 0.0, 0.46) if v == 'player' else (0.38, 0.62, 0.08, 0.55)
        sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = b
        shoot(v, 2880, 1620)
        sc.render.use_border = False
