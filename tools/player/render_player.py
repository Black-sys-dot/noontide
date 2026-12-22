"""Preview renders of the built arms / body.  blender -b -P render_player.py -- <outdir> arms|body <views> <samples>
samples 0 = fast Workbench draft (local), otherwise Cycles."""
import bpy, math, os, sys
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index('--') + 1:]
OUT, KIND = argv[0], argv[1]
VIEWS = argv[2] if len(argv) > 2 else 'all'
SAMPLES = int(argv[3]) if len(argv) > 3 else 32
V = Vector
src = OUT + f'/{KIND}_baked.blend'
if not os.path.exists(src) or SAMPLES == 0: src = OUT + f'/{KIND}.blend'
bpy.ops.wm.open_mainfile(filepath=src)
sc = bpy.context.scene
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
if KIND == 'arms' and not any(o.name == 'body' for o in bpy.data.objects):
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref_gun.glb'))
for o in bpy.data.objects:
    if o.name.startswith('charm'): o.hide_render = True
for m in bpy.data.materials:
    if m.name.startswith('arcflare_body'):
        tint = (0.62, 0.6, 0.6, 1); b0 = m.node_tree.nodes.get('Principled BSDF'); [m.node_tree.links.remove(l) for k in ('Emission Strength', 'Emission Color', 'Base Color') for l in list(b0.inputs[k].links)]; b0.inputs['Emission Strength'].default_value = 0.0; b0.inputs['Base Color'].default_value = (0.55, 0.53, 0.55, 1)
    elif m.name.startswith('glow'): tint = (0.9, 0.12, 0.35, 1)
    else: continue
    m.diffuse_color = tint
    b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
    if b: b.inputs['Base Color'].default_value = tint
    if b and m.name.startswith('glow'): b.inputs['Emission Color'].default_value = tint; b.inputs['Emission Strength'].default_value = 1.5

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.clip_start = 0.01
if SAMPLES == 0:
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.cavity_type = 'BOTH'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.35, 0.34, 0.33)
else:
    sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SAMPLES; cy.use_denoising = True
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t; pr.get_devices()
            if any(d.type == t for d in pr.devices):
                for d in pr.devices: d.use = (d.type == t)
                cy.device = 'GPU'; break
        except Exception as e:
            print(e)
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.50, 0.46, 0.40, 1); bg.inputs[1].default_value = 0.8

    def sun(rot, e, col):
        l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.color = col; l.angle = 0.05
        o = bpy.data.objects.new('s', l); sc.collection.objects.link(o); o.rotation_euler = rot
    sun((math.radians(40), math.radians(-30), 0), 3.2, (1, 0.96, 0.86))     # hard noon-ish key
    sun((math.radians(65), math.radians(60), math.radians(20)), 0.8, (0.75, 0.85, 1))
    sun((math.radians(-50), math.radians(20), 0), 1.0, (1, 0.85, 0.7))


def look(loc, tgt, lens=60, up=None, fov=None):
    cam.location = loc
    d = (V(tgt) - V(loc)).normalized()
    if up:
        r = d.cross(V(up)).normalized(); u = r.cross(d)
        cam.rotation_euler = Matrix((r, u, -d)).transposed().to_euler()
    else:
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    if fov:
        cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = math.radians(fov)
    else:
        cam.data.sensor_fit = 'AUTO'; cam.data.lens = lens


def shoot(name, w_, h_):
    if VIEWS != 'all' and name not in VIEWS.split(','): return
    sc.render.resolution_x, sc.render.resolution_y = w_, h_
    sc.render.filepath = f'{OUT}/{KIND}_{name}.png'
    bpy.ops.render.render(write_still=True)


def cam_to_gun(p, hip, rot):
    H = Matrix.Rotation(math.pi + rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[2], 3, 'Z')
    g = Matrix.Rotation(math.pi, 3, 'Y').inverted() @ H.inverted() @ (V(p) - V(hip)) - V((0, 0.012, 0.061))
    return V((g.x, -g.z, g.y))


def pose(*names):
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    arm.animation_data_create()
    for n in names:
        a = bpy.data.actions[n]
        arm.animation_data.action = a
        if hasattr(a, 'slots') and a.slots: arm.animation_data.action_slot = a.slots[0]
        sc.frame_set(1); bpy.context.view_layer.update()
        vals = [(pb, pb.rotation_quaternion.copy(), pb.location.copy()) for pb in arm.pose.bones]
        arm.animation_data.action = None
        for pb, q, l in vals: pb.rotation_quaternion = q; pb.location = l
    bpy.context.view_layer.update()


if KIND == 'arms':
    for o in bpy.data.objects:
        if o.name.startswith('tonic'): o.hide_render = True
    HIP = ((0.235, -0.232, -0.72), (-0.065, 0.35, -0.11)); ADS = ((0.0, -0.128, -0.62), (0, 0, 0))

    def game(name, P, fov=55):
        e = cam_to_gun((0, 0, 0), *P); f = cam_to_gun((0, 0, -1), *P); u = cam_to_gun((0, 1, 0), *P)
        look(e, f, up=u - e, fov=fov); shoot(name, 1280, 720)

    def around(name, d, dist=0.55, tgt=(0, -0.03, -0.04), lens=70, size=(900, 700)):
        t = V(tgt); look(t + V(d).normalized() * dist, t, lens); shoot(name, *size)
    pose('grip', 'support')
    game('hip', HIP); game('ads', ADS)
    game('hipzoom', HIP, 32)
    around('right', (1, -0.15, 0.1)); around('left', (-1, -0.15, 0.1)); around('back', (-0.25, -1, 0.45)); around('top', (0, -0.15, 1))
    around('front', (-0.4, 1, 0.1)); around('under', (-0.3, 0.2, -1))
    pose('grip', 'pinch'); game('reload', HIP)
    around('palm', (-0.5, -0.7, 0.75), 0.5, (0.0, -0.05, -0.1))
    pose('grip', 'relaxed'); around('relaxed', (-0.6, -0.5, 0.7), 0.55, (-0.08, -0.05, -0.08))
    for o in bpy.data.objects:
        if o.name.startswith('tonic'): o.hide_render = False
    pose('grip', 'bottle'); around('bottle', (-1, -0.4, 0.3), 0.5, (-0.05, 0.0, -0.05))
else:
    exec(open(os.path.join(HERE, 'render_body.py')).read())
print('DONE render', KIND)
