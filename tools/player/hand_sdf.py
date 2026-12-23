"""Signed distance grids of the gun and of its cell (for hand_solve.py).  blender -b -P hand_sdf.py -- <out.npz>"""
import bpy, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref_gun.glb'))
bpy.context.view_layer.update()


def tris(objs):
    vs, fs = [], []
    for o in objs:
        me = o.data; me.calc_loop_triangles(); n = len(vs)
        vs += [tuple(o.matrix_world @ v.co) for v in me.vertices]; fs += [[n + i for i in t.vertices] for t in me.loop_triangles]
    return vs, fs


def watertight(vs, fs, voxel=0.0009):
    me = bpy.data.meshes.new('vox'); me.from_pydata(vs, [], fs)
    ob = bpy.data.objects.new('vox', me); bpy.context.scene.collection.objects.link(ob)
    md = ob.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = voxel
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    a = [v.co.copy() for v in ev.vertices]; b = [list(p.vertices) for p in ev.polygons]
    bpy.data.objects.remove(ob, do_unlink=True); return a, b


gun = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('charm')]
out = {}
for name, objs, lo, hi, h in (('gun', gun, (-0.10, -0.14, -0.17), (0.10, 0.10, 0.06), 0.0014),
                              ('cell', [o for o in gun if o.name.startswith('cell')], (-0.07, -0.10, -0.17), (0.07, 0.06, 0.03), 0.0014)):
    bvh = BVHTree.FromPolygons(*watertight(*tris(objs)))
    xs = [np.arange(lo[i], hi[i] + h / 2, h) for i in range(3)]
    G = np.full([len(x) for x in xs], 0.03, np.float32)
    for i, x in enumerate(xs[0]):
        for j, y in enumerate(xs[1]):
            for k, z in enumerate(xs[2]):
                p = Vector((x, y, z)); r = bvh.find_nearest(p, 0.03)
                if r[0] is not None: G[i, j, k] = r[3] if (p - r[0]).dot(r[1]) >= 0 else -r[3]
    out[name + '_sdf'] = G; out[name + '_lo'] = np.array(lo); out[name + '_h'] = h
np.savez_compressed(OUT, **out)
print('DONE sdf')
