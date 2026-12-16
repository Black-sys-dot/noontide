"""Shared helpers for build_player.py (Blender, headless). Rest pose = Quaternius UBC T-pose, +Z up, character faces -Y, character-left = +X."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.kdtree import KDTree

def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if a != b else (1.0 if x >= b else 0.0)
    return t * t * (3 - 2 * t)

class Garment:
    """a bmesh copy of the body (all verts keep the body's skin weights) that is cut / offset / lofted into a garment"""
    def __init__(self, body, name):
        self.body, self.name = body, name
        self.gn = {g.index: g.name for g in body.vertex_groups}
        self.gi = {g.name: g.index for g in body.vertex_groups}
        self.bm = bmesh.new(); self.bm.from_mesh(body.data)
        self.dl = self.bm.verts.layers.deform.verify()
        self.bm.verts.ensure_lookup_table()

    # ---- weights
    def wd(self, v):
        return {self.gn[i]: w for i, w in v[self.dl].items()}
    def dom(self, v):
        d = v[self.dl]
        if not len(d): return None
        i = max(d.keys(), key=lambda k: d[k]); return self.gn[i]
    def set_w(self, v, wd):
        d = v[self.dl]; d.clear()
        tot = sum(wd.values()) or 1.0
        for n, w in sorted(wd.items(), key=lambda kv: -kv[1])[:4]:
            if w / tot > 0.002: d[self.gi[n]] = w / tot
        # renormalise the kept 4
        s = sum(d.values()) or 1.0
        for k in list(d.keys()): d[k] = d[k] / s

    # ---- selection / cutting
    def keep_faces(self, pred):
        bm = self.bm
        kill = [f for f in bm.faces if not pred(f.calc_center_median(), f)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        self.cleanup()
    def delete_faces(self, pred):
        bm = self.bm
        kill = [f for f in bm.faces if pred(f.calc_center_median(), f)]
        bmesh.ops.delete(bm, geom=kill, context='FACES'); self.cleanup()
    def cleanup(self):
        bm = self.bm
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    def bisect(self, co, no, clear_inner=False, clear_outer=False):
        bm = self.bm
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_inner=clear_inner, clear_outer=clear_outer, dist=1e-5)
        self.cleanup()
    def boundary(self):
        return [v for v in self.bm.verts if any(e.is_boundary for e in v.link_edges)]
    def components(self):
        """list of vert-sets of connected face islands"""
        bm = self.bm; seen = set(); out = []
        for f in bm.faces:
            if f.index in seen: continue
            stack = [f]; comp = set()
            while stack:
                g = stack.pop()
                if g.index in seen: continue
                seen.add(g.index); comp.add(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen: stack.append(h)
            out.append(comp)
        return out

    # ---- shape
    def normals(self):
        self.bm.normal_update()
    def offset(self, fn):
        """move every vert along its (smooth) normal by fn(v) metres"""
        self.normals()
        offs = [(v, v.normal.copy() * fn(v)) for v in self.bm.verts]
        for v, o in offs: v.co += o
    def smooth(self, iters=4, fac=0.5, lock_boundary=True, keep=None):
        bm = self.bm
        for _ in range(iters):
            new = {}
            for v in bm.verts:
                if lock_boundary and any(e.is_boundary for e in v.link_edges): continue
                if keep and keep(v): continue
                nb = [e.other_vert(v).co for e in v.link_edges]
                if not nb: continue
                avg = sum(nb, Vector()) / len(nb)
                new[v] = v.co.lerp(avg, fac)
            for v, c in new.items(): v.co = c
    def to_object(self, name=None, mats=None):
        self.bm.normal_update()
        me = bpy.data.meshes.new(name or self.name); self.bm.to_mesh(me)
        ob = bpy.data.objects.new(name or self.name, me); bpy.context.scene.collection.objects.link(ob)
        for g in self.body.vertex_groups: ob.vertex_groups.new(name=g.name)
        return ob

def solidify_apply(ob, thickness, offset=-1.0, rim=True):
    mod = ob.modifiers.new('sol', 'SOLIDIFY'); mod.thickness = thickness; mod.offset = offset; mod.use_rim = rim; mod.use_even_offset = False
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev); old = ob.data; ob.modifiers.remove(mod); ob.data = me
    # vertex group data survives new_from_object; keep names
    bpy.data.meshes.remove(old)

def cube_uv(ob, size):
    """tiling world-scale UVs: box projection, `size` metres per tile"""
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    if not ob.data.uv_layers: ob.data.uv_layers.new(name='UVMap')
    bpy.ops.uv.cube_project(cube_size=size, correct_aspect=True, clip_to_bounds=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')

def fix_winding(bm, axis, sign):
    """make face normals consistent, then flip the whole mesh if the front (min-y) faces point backwards"""
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); bm.normal_update()
    fr = [f for f in bm.faces if f.calc_center_median().y < -0.02 and abs(f.calc_center_median().x) < 0.1 and f.calc_center_median().z > 1.0]
    s = sum(f.normal.y for f in fr)
    if s > 0: bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    bm.normal_update()
