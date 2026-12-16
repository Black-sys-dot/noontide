"""Runs INSIDE Blender: render N turntable views of a GLB with Cycles (CPU).
cfg: {glb, outdir, views:int, res:[w,h], samples, pose:{action,frame}|null, tag}"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

cfg = json.load(open(sys.argv[sys.argv.index("--") + 1]))
os.makedirs(cfg["outdir"], exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=cfg["glb"])
sc = bpy.context.scene
objs = [o for o in sc.objects if o.type == "MESH"]
pose = cfg.get("pose")
if pose:
    for a in sc.objects:
        if a.type == "ARMATURE" and a.animation_data is not None:
            act = bpy.data.actions.get(pose["action"])
            if act:
                a.animation_data.nla_tracks.clear() if hasattr(a.animation_data.nla_tracks, "clear") else None
                a.animation_data.action = act
                sc.frame_set(pose["frame"])
                bpy.context.view_layer.update()
mins = Vector((1e9,) * 3)
maxs = Vector((-1e9,) * 3)
dg = bpy.context.evaluated_depsgraph_get()
for o in objs:
    eo = o.evaluated_get(dg)
    for c in eo.bound_box:
        w = o.matrix_world @ Vector(c)
        mins = Vector(min(a, b) for a, b in zip(mins, w))
        maxs = Vector(max(a, b) for a, b in zip(maxs, w))
ctr = (mins + maxs) / 2
size = (maxs - mins)
R = max(size.x, size.y, size.z)

# ground + world + light
bpy.ops.mesh.primitive_plane_add(size=R * 6, location=(ctr.x, ctr.y, mins.z))
gm = bpy.data.materials.new("g")
gm.use_nodes = True
gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.42, 0.40, 0.37, 1)
gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
bpy.context.object.data.materials.append(gm)
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.62, 0.68, 0.78, 1)
bg.inputs["Strength"].default_value = 0.9
sun = bpy.data.lights.new("sun", "SUN")
sun.energy = 3.5
sun.angle = math.radians(5)
so = bpy.data.objects.new("sun", sun)
sc.collection.objects.link(so)
so.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.lens = 70
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = cfg.get("samples", 24)
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = cfg.get("res", [360, 480])
sc.render.image_settings.file_format = "PNG"
sc.view_settings.view_transform = "Standard"
dist = R * 2.6 * (70 / 50.0) * 0.62
n = cfg.get("views", 4)
for i in range(n):
    ang = 2 * math.pi * i / n
    # project convention: asset front faces -Z in glTF (= +Y in Blender); view 0 looks at the front
    cam.location = ctr + Vector((math.sin(ang) * dist, math.cos(ang) * dist, size.z * 0.05))
    d = ctr - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(cfg["outdir"], f"{cfg.get('tag', 'v')}_{i}.png")
    bpy.ops.render.render(write_still=True)
print("[render] done", flush=True)
