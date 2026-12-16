"""Render critique views of the exported Arcflare GLB (what the game actually loads).
blender -b -P render_arcflare.py -- <glb> <outprefix> [views comma list] [samples]"""
import bpy, math, sys
from mathutils import Vector

A = sys.argv[sys.argv.index('--') + 1:]
GLB, PFX = A[0], A[1]
VIEWS = (A[2] if len(A) > 2 else 'side,hero,fp,muzzle,emblem').split(',')
SAMPLES = int(A[3]) if len(A) > 3 else 48
S = 0.0003; X0, Z0 = 700, 395

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
cy = sc.cycles; cy.samples = SAMPLES; cy.use_denoising = True
try:
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        pr.compute_device_type = t; pr.get_devices()
        if any(d.type == t for d in pr.devices):
            for d in pr.devices: d.use = (d.type == t)
            cy.device = 'GPU'; break
except Exception as e:
    print('dev', e)
sc.view_settings.view_transform = 'AgX' if 'AgX' in [v.identifier for v in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'
sc.view_settings.look = 'None'; sc.view_settings.exposure = -0.9
sc.render.film_transparent = False

# world: soft studio gradient
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'], sep.inputs[0])
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -1.0; mr.inputs['From Max'].default_value = 1.0
nt.links.new(sep.outputs[2], mr.inputs[0])
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.035, 0.028, 0.045, 1); ramp.color_ramp.elements[1].color = (0.9, 0.86, 0.95, 1)
e = ramp.color_ramp.elements.new(0.5); e.color = (0.28, 0.24, 0.32, 1)
nt.links.new(mr.outputs[0], ramp.inputs[0])
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.22
out = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(ramp.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], out.inputs[0])


def area(name, loc, target, energy, size, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = energy; l.size = size; l.color = color
    o = bpy.data.objects.new(name, l); sc.collection.objects.link(o); o.location = loc
    d = Vector(target) - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


root = [o for o in bpy.data.objects if o.name.startswith('arcflare')][0]
root_obj = root
while root_obj.parent: root_obj = root_obj.parent

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam


def lights(kind):
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
    if kind == 'side':
        area('k', (-0.9, 0.2, 0.7), (0, 0, 0), 90, 1.2, (1, 0.96, 0.92)); area('f', (-0.8, -0.6, 0.1), (0, 0, 0), 45, 1.5, (0.9, 0.9, 1)); area('r', (0.4, 0.9, 0.6), (0, 0, 0), 60, 1.0, (1, 0.75, 0.9))
    else:
        area('k', (-0.6, 0.35, 0.7), (0, 0.1, 0), 55, 0.35, (1, 0.95, 0.9)); area('f', (0.7, -0.4, 0.3), (0, 0.1, 0), 8, 1.3, (0.9, 0.92, 1))
        area('r', (0.3, 0.9, 0.5), (0, 0.1, 0), 70, 0.8, (1, 0.7, 0.88)); area('t', (0, 0.1, 1.0), (0, 0.1, 0), 35, 1.2)


def look(c, loc, tgt, lens=50):
    c.location = loc; c.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); c.data.lens = lens
    c.data.type = 'PERSP'; c.data.clip_start = 0.005


def shoot(name, w_, h_):
    sc.render.resolution_x, sc.render.resolution_y = w_, h_; sc.render.resolution_percentage = 100
    sc.render.filepath = PFX + '_' + name + '.png'
    bpy.ops.render.render(write_still=True)


for v in VIEWS:
    root_obj.location = (0, 0, 0); root_obj.rotation_euler = (0, 0, 0)
    if v == 'side':
        lights('side')
        c = cam.data; c.type = 'ORTHO'; c.ortho_scale = 1320 * S
        cam.location = (-1.0, (X0 - 660) * S, (Z0 - 375) * S); cam.rotation_euler = (math.radians(90), 0, math.radians(-90))
        shoot('side', 1320, 750)
    elif v == 'hero':
        lights('hero'); look(cam, (-0.40, 0.46, 0.15), (0.0, 0.0, -0.03), 50); shoot('hero', 1600, 1000)
    elif v == 'fp':
        lights('hero'); cam.location = (0, 0, 0)
        cam.data.type = 'PERSP'; cam.data.lens = 28; cam.data.sensor_width = 36; cam.data.sensor_fit = 'HORIZONTAL'
        cam.rotation_euler = (math.radians(90), 0, 0)
        root_obj.location = (0.068, 0.26, -0.128); root_obj.rotation_euler = (math.radians(3.0), 0, math.radians(23))
        for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
        area('k', (-0.5, -0.2, 0.5), (0.1, 0.35, -0.15), 70, 0.4, (1, 0.95, 0.9)); area('r', (0.5, 0.8, 0.3), (0.1, 0.35, -0.15), 45, 0.8, (1, 0.7, 0.88)); area('t', (0.1, 0.3, 0.8), (0.1, 0.35, -0.15), 12, 1.0)
        shoot('fp', 1600, 1000)
    elif v == 'fp_top':
        lights('hero'); cam.location = (0, 0, 0); cam.data.type = 'PERSP'; cam.data.lens = 28
        cam.rotation_euler = (math.radians(90), 0, 0)
        root_obj.location = (0.068, 0.26, -0.128); root_obj.rotation_euler = (math.radians(3.0), 0, math.radians(23))
        shoot('fp_top', 1600, 1000)
    elif v == 'muzzle':
        lights('hero'); look(cam, (-0.10, 0.34, 0.075), (0, 0.19, 0.045), 60); shoot('muzzle', 1600, 1000)
    elif v == 'emblem':
        lights('hero'); look(cam, (-0.22, 0.025, 0.075), (0, -0.011, 0.053), 55); shoot('emblem', 1600, 1000)
    elif v == 'grip':
        lights('hero'); look(cam, (-0.30, -0.12, -0.10), (0, -0.03, -0.07), 55); shoot('grip', 1600, 1000)
    elif v == 'rear':
        lights('hero'); look(cam, (0.12, -0.35, 0.10), (0, -0.03, 0.0), 55); shoot('rear', 1600, 1000)
    elif v == 'charm':
        lights('hero'); look(cam, (-0.25, 0.13, -0.05), (0, 0.10, -0.06), 60); shoot('charm', 1600, 1000)
