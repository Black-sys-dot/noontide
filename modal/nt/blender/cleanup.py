"""Runs INSIDE Blender (blender -b -P cleanup.py -- cfg.json).
OBJ(+PBR jpgs) -> cleaned, normalized, LOD'd (optionally rigged) GLBs.
cfg: {obj, albedo, mr, normal, outdir, height_m, tri_budget[], up_axis, yaw_deg, rig:{type, animations}|null}
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

cfg = json.load(open(sys.argv[sys.argv.index("--") + 1]))
OUT = cfg["outdir"]
os.makedirs(OUT, exist_ok=True)
stats = {"lods": [], "notes": []}


def log(*a):
    print("[cleanup]", *a, flush=True)


# ---- import ------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=cfg["obj"], forward_axis="NEGATIVE_Z", up_axis=cfg.get("up_axis", "Y"))
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
obj.name = cfg["id"]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
stats["raw_tris"] = sum(len(p.vertices) - 2 for p in obj.data.polygons)
log("imported", stats["raw_tris"], "tris")

# optional manual yaw (about +Z, Blender up) to fix facing
if cfg.get("yaw_deg"):
    obj.rotation_euler = Euler((0, 0, math.radians(cfg["yaw_deg"])))
    bpy.ops.object.transform_apply(rotation=True)

# ---- high-poly source for normal/AO baking (same import axes + yaw as the low mesh) ----------------------------
hi = None
if cfg.get("hi_obj") and os.path.exists(cfg["hi_obj"]):
    before = set(bpy.context.scene.objects)
    bpy.ops.wm.obj_import(filepath=cfg["hi_obj"], forward_axis="NEGATIVE_Z", up_axis=cfg.get("up_axis", "Y"))
    new = [o for o in bpy.context.scene.objects if o not in before and o.type == "MESH"]
    if new:
        bpy.ops.object.select_all(action="DESELECT")
        for o in new:
            o.select_set(True)
        bpy.context.view_layer.objects.active = new[0]
        if len(new) > 1:
            bpy.ops.object.join()
        hi = bpy.context.view_layer.objects.active
        hi.name = cfg["id"] + "_hi"
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if cfg.get("yaw_deg"):
            hi.rotation_euler = Euler((0, 0, math.radians(cfg["yaw_deg"])))
            bpy.ops.object.transform_apply(rotation=True)
        log("hi-poly", sum(len(p.vertices) - 2 for p in hi.data.polygons), "tris")
        bpy.ops.object.select_all(action="DESELECT")

# ---- clean: merge by distance, remove floaters, fix normals ------------------------------------
bm = bmesh.new()
bm.from_mesh(obj.data)
dims = obj.dimensions
diag = dims.length
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=max(1e-6, diag * 1e-5))
# connected components by faces
bm.faces.ensure_lookup_table()
seen = set()
comps = []
for f in bm.faces:
    if f.index in seen:
        continue
    stack = [f]
    comp = []
    seen.add(f.index)
    while stack:
        cur = stack.pop()
        comp.append(cur)
        for e in cur.edges:
            for nf in e.link_faces:
                if nf.index not in seen:
                    seen.add(nf.index)
                    stack.append(nf)
    comps.append(comp)
comps.sort(key=len, reverse=True)
removed = 0
if comps:
    keep_min = max(30, int(len(comps[0]) * 0.02))
    dead = [f for c in comps[1:] if len(c) < keep_min for f in c]
    removed = len(comps) - 1 - sum(1 for c in comps[1:] if len(c) >= keep_min)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(obj.data)
bm.free()
stats["floaters_removed"] = removed
stats["components"] = len(comps)

# ---- normalize: Z-up height -> real_world_height_m, pivot at base center ---------------------------
verts = [v.co.copy() for v in obj.data.vertices]
zmin = min(v.z for v in verts)
zmax = max(v.z for v in verts)
h = zmax - zmin
scale = cfg["height_m"] / h
low = [v for v in verts if v.z < zmin + h * 0.04]
cx = sum(v.x for v in low) / len(low)
cy = sum(v.y for v in low) / len(low)
if cfg.get("pivot", "feet") == "bbox":
    cx = (min(v.x for v in verts) + max(v.x for v in verts)) / 2
    cy = (min(v.y for v in verts) + max(v.y for v in verts)) / 2
for v in obj.data.vertices:
    v.co = Vector(((v.co.x - cx) * scale, (v.co.y - cy) * scale, (v.co.z - zmin) * scale))
obj.data.update()
if hi is not None:
    import numpy as np
    n = len(hi.data.vertices)
    a = np.empty(n * 3, dtype=np.float32)
    hi.data.vertices.foreach_get("co", a)
    a = a.reshape(-1, 3).astype(np.float64)
    lo_min = np.array([min(v.x for v in verts), min(v.y for v in verts), zmin])
    lo_max = np.array([max(v.x for v in verts), max(v.y for v in verts), zmax])
    h_min, h_max = a.min(0), a.max(0)
    diag_raw = float(np.linalg.norm(lo_max - lo_min))
    mism = float(max(np.abs(h_min - lo_min).max(), np.abs(h_max - lo_max).max())) / diag_raw
    if mism > 0.03:   # frames differ: fit the hi-poly bbox onto the low bbox
        log("hi/low bbox mismatch", mism, "-> bbox fit")
        a = (a - h_min) / np.maximum(h_max - h_min, 1e-9) * (lo_max - lo_min) + lo_min
        stats["notes"].append(f"hi-poly bbox fit (mismatch {mism:.3f})")
    a[:, 0] = (a[:, 0] - cx) * scale
    a[:, 1] = (a[:, 1] - cy) * scale
    a[:, 2] = (a[:, 2] - zmin) * scale
    hi.data.vertices.foreach_set("co", a.astype(np.float32).ravel())
    hi.data.update()
stats["scale_applied"] = scale
stats["bbox_m"] = [round(x, 3) for x in obj.dimensions]

# ---- material ---------------------------------------------------------------------------------
def occlusion_group():
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng is None:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def build_material(orm=None, normal=None):
    mat = bpy.data.materials.new(cfg["id"] + "_mat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    albedo = nt.nodes.new("ShaderNodeTexImage")
    albedo.image = bpy.data.images.load(cfg["albedo"])
    albedo.image.colorspace_settings.name = "sRGB"
    nt.links.new(albedo.outputs["Color"], bsdf.inputs["Base Color"])
    mrp = orm or cfg.get("mr")
    if mrp:
        mr = nt.nodes.new("ShaderNodeTexImage")
        mr.image = bpy.data.images.load(mrp)
        mr.image.colorspace_settings.name = "Non-Color"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(mr.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        if orm:  # R = baked AO -> glTF occlusionTexture (same image => one packed ORM texture)
            og = nt.nodes.new("ShaderNodeGroup")
            og.node_tree = occlusion_group()
            nt.links.new(sep.outputs["Red"], og.inputs["Occlusion"])
    else:
        bsdf.inputs["Roughness"].default_value = 0.85
    nmp = normal or cfg.get("normal")
    if nmp:
        nm = nt.nodes.new("ShaderNodeTexImage")
        nm.image = bpy.data.images.load(nmp)
        nm.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(nm.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def make_lod(src, budget, name):
    o = src.copy()
    o.data = src.data.copy()
    o.name = name
    bpy.context.scene.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    # triangulate first so ratio maps to tris
    tri = o.modifiers.new("tri", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=tri.name)
    n = tri_count(o)
    if n > budget:
        dec = o.modifiers.new("dec", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.001, budget / n)
        dec.use_collapse_triangulate = True
        dec.delimit = {"MATERIAL"}
        bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.shade_smooth()
    return o


def bake_maps(low_budget):
    """Cycles CPU selected-to-active bake: tangent-space normal + AO from the high-poly onto the LOD0 mesh.
    Returns (normal_png, orm_png or None). ORM = R baked AO, G roughness, B metallic (glTF packing)."""
    import numpy as np
    res = int(cfg.get("bake_res", 2048))
    low = make_lod(obj, low_budget, "bake_low")
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.use_denoise = False
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    diag_m = low.dimensions.length
    ext, ray = diag_m * 0.006, diag_m * 0.02
    try:
        sc.world.light_settings.distance = diag_m * 0.15
    except Exception:
        pass
    mat = bpy.data.materials.new("bake_mat")
    mat.use_nodes = True
    low.data.materials.clear()
    low.data.materials.append(mat)
    nodes = mat.node_tree.nodes

    def bake(kind, name, samples, **kw):
        img = bpy.data.images.new(name, res, res, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        node = nodes.new("ShaderNodeTexImage")
        node.image = img
        nodes.active = node
        sc.cycles.samples = samples
        bpy.ops.object.select_all(action="DESELECT")
        hi.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ray,
                            margin=16, margin_type="EXTEND", use_clear=True, **kw)
        path = os.path.join(OUT, name + ".png")
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        nodes.remove(node)
        return img, path

    log("bake normal", res)
    _, npath = bake("NORMAL", "bake_normal", 1, normal_space="TANGENT")
    log("bake ao", res)
    ao_img, _ = bake("AO", "bake_ao", cfg.get("ao_samples", 32))
    ao = np.empty(res * res * 4, dtype=np.float32)
    ao_img.pixels.foreach_get(ao)
    ao = np.clip(ao[0::4], 0.0, 1.0)
    # soften: AO from a decimated cage + hi-poly tends to be harsh in crevices; keep 0.35..1
    ao = 0.35 + 0.65 * ao
    mrp = cfg.get("mr")
    if mrp:
        m = bpy.data.images.load(mrp)
        if m.size[0] != res or m.size[1] != res:
            m.scale(res, res)
        px = np.empty(res * res * 4, dtype=np.float32)
        m.pixels.foreach_get(px)
        rough, metal = px[1::4], px[2::4]
    else:
        rough, metal = np.full(res * res, 0.85, np.float32), np.zeros(res * res, np.float32)
    out = np.empty(res * res * 4, dtype=np.float32)
    out[0::4], out[1::4], out[2::4], out[3::4] = ao, rough, metal, 1.0
    oi = bpy.data.images.new("orm", res, res, alpha=False)
    oi.colorspace_settings.name = "Non-Color"
    oi.pixels.foreach_set(out)
    opath = os.path.join(OUT, "orm.png")
    oi.filepath_raw = opath
    oi.file_format = "PNG"
    oi.save()
    bpy.data.objects.remove(low, do_unlink=True)
    return npath, opath


baked = (None, None)
if hi is not None:
    try:
        baked = bake_maps(sorted(cfg["tri_budget"], reverse=True)[0])
        stats["baked"] = True
    except Exception as ex:
        import traceback
        traceback.print_exc()
        stats["notes"].append(f"bake failed: {ex}")
        stats["baked"] = False
    sc = bpy.context.scene
    bpy.data.objects.remove(hi, do_unlink=True)
    hi = None

mat = build_material(orm=baked[1], normal=baked[0])
obj.data.materials.clear()
obj.data.materials.append(mat)
bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.shade_smooth()
if hasattr(obj.data, "use_auto_smooth"):
    obj.data.use_auto_smooth = False


# ---- humanoid / quadruped rigging (best effort) -----------------------------------------------------
def humanoid_bones(H, halfw):
    s = H
    arm_x = max(halfw * 0.75, 0.11 * s)
    b = {}
    def add(name, head, tail, parent=None, connect=False):
        b[name] = (Vector(head), Vector(tail), parent, connect)
    add("hips", (0, 0, .52 * s), (0, 0, .58 * s))
    add("spine", (0, 0, .58 * s), (0, 0, .70 * s), "hips", True)
    add("chest", (0, 0, .70 * s), (0, 0, .80 * s), "spine", True)
    add("neck", (0, 0, .80 * s), (0, 0, .86 * s), "chest", True)
    add("head", (0, 0, .86 * s), (0, 0, .98 * s), "neck", True)
    for sd, sx in (("L", 1), ("R", -1)):
        add(f"upperarm.{sd}", (sx * .06 * s, 0, .79 * s), (sx * arm_x * 1.05, 0, .62 * s), "chest")
        add(f"forearm.{sd}", (sx * arm_x * 1.05, 0, .62 * s), (sx * arm_x * 1.15, 0, .47 * s), f"upperarm.{sd}", True)
        add(f"hand.{sd}", (sx * arm_x * 1.15, 0, .47 * s), (sx * arm_x * 1.2, 0, .39 * s), f"forearm.{sd}", True)
        add(f"thigh.{sd}", (sx * .05 * s, 0, .52 * s), (sx * .055 * s, 0, .28 * s), "hips")
        add(f"shin.{sd}", (sx * .055 * s, 0, .28 * s), (sx * .055 * s, 0, .06 * s), f"thigh.{sd}", True)
        add(f"foot.{sd}", (sx * .055 * s, 0, .06 * s), (sx * .055 * s, -.09 * s, .02 * s), f"shin.{sd}", True)
    return b


def make_rig(o, kind):
    H = cfg["height_m"]
    halfw = o.dimensions.x / 2
    if kind != "humanoid":
        return None
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm = bpy.context.object
    arm.name = "Armature"
    ad = arm.data
    for eb in list(ad.edit_bones):
        ad.edit_bones.remove(eb)
    spec = humanoid_bones(H, halfw)
    eb = {}
    for name, (hd, tl, par, con) in spec.items():
        e = ad.edit_bones.new(name)
        e.head, e.tail = hd, tl
        if par:
            e.parent = eb[par]
            e.use_connect = con
        eb[name] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except Exception as ex:  # bone heat failure
        log("auto weights failed:", ex)
        return None
    # verify that weights exist
    unweighted = sum(1 for v in o.data.vertices if not any(g.weight > 0.01 for g in v.groups))
    ratio = unweighted / max(1, len(o.data.vertices))
    stats["rig_unweighted_ratio"] = ratio
    if ratio > 0.05:
        log("too many unweighted verts", ratio)
        return None
    return arm


def keyframe_clips(arm, clips):
    import math as m
    for _a in list(bpy.data.actions):  # per-LOD fresh actions (else idle.001 / walk.001 pile up)
        bpy.data.actions.remove(_a)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    pb = arm.pose.bones
    for p in pb:
        p.rotation_mode = "XYZ"
    fps = 30
    def reset():
        for p in pb:
            p.rotation_euler = (0, 0, 0)
            p.location = (0, 0, 0)
    def key(frame):
        for p in pb:
            p.keyframe_insert("rotation_euler", frame=frame)
            if p.name == "hips":
                p.keyframe_insert("location", frame=frame)
    made = []
    if "idle" in clips:
        act = bpy.data.actions.new("idle")
        act.use_fake_user = True
        arm.animation_data_create().action = act
        N = 90
        for f in range(0, N + 1, 5):
            reset()
            ph = 2 * m.pi * f / N
            pb["spine"].rotation_euler.x = m.radians(1.5) * m.sin(ph)
            pb["chest"].rotation_euler.x = m.radians(2.0) * m.sin(ph - .4)
            pb["head"].rotation_euler.x = m.radians(-1.5) * m.sin(ph - .8)
            for sd in "LR":
                pb[f"upperarm.{sd}"].rotation_euler.y = m.radians(1.5) * m.sin(ph - .6) * (1 if sd == "L" else -1)
            key(f + 1)
        made.append("idle")
    if "walk" in clips:
        act = bpy.data.actions.new("walk")
        act.use_fake_user = True
        arm.animation_data.action = act
        N = 32
        for f in range(0, N + 1, 2):
            reset()
            ph = 2 * m.pi * f / N
            for sd, sg in (("L", 1), ("R", -1)):
                s = m.sin(ph) * sg
                pb[f"thigh.{sd}"].rotation_euler.x = m.radians(28) * s
                pb[f"shin.{sd}"].rotation_euler.x = m.radians(35) * max(0.0, -m.cos(ph) * sg) if True else 0
                pb[f"foot.{sd}"].rotation_euler.x = m.radians(-10) * s
                pb[f"upperarm.{sd}"].rotation_euler.x = m.radians(-22) * s
                pb[f"forearm.{sd}"].rotation_euler.x = m.radians(-12) * (1 - s) / 2 * 1.0
            pb["hips"].location.z = 0.012 * cfg["height_m"] * abs(m.cos(ph))
            pb["hips"].rotation_euler.z = m.radians(3) * m.sin(ph)
            pb["chest"].rotation_euler.z = m.radians(-4) * m.sin(ph)
            key(f + 1)
        made.append("walk")
    bpy.ops.object.mode_set(mode="OBJECT")
    # park actions as NLA strips so all export
    for a in list(bpy.data.actions):
        tr = arm.animation_data.nla_tracks.new()
        tr.name = a.name
        tr.strips.new(a.name, 1, a)
    arm.animation_data.action = None
    return made


# ---- LODs ---------------------------------------------------------------------------------------------
budgets = sorted(cfg["tri_budget"], reverse=True)
rig_cfg = cfg.get("rig")
rig_ok = False
for i, b in enumerate(budgets):
    name = f"{cfg['id']}_lod{i}"
    lod = make_lod(obj, b, name)
    arm = None
    if rig_cfg:
        arm = make_rig(lod, rig_cfg["type"])
        if arm is not None:
            clips = [a for a in rig_cfg.get("animations", []) if a in ("idle", "walk")]
            if i == 0:
                stats["rig_clips"] = keyframe_clips(arm, clips)
            else:
                keyframe_clips(arm, clips)
            rig_ok = True
        elif i == 0:
            stats["notes"].append("rigging skipped: automatic weights failed or poor coverage")
    # export just this LOD (+armature)
    bpy.ops.object.select_all(action="DESELECT")
    lod.select_set(True)
    if arm is not None:
        arm.select_set(True)
    path = os.path.join(OUT, f"lod{i}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_image_format="AUTO", export_apply=False, export_normals=True,
                              export_texcoords=True, export_animations=arm is not None,
                              export_skins=arm is not None, export_cameras=False, export_lights=False)
    stats["lods"].append({"lod": i, "budget": b, "tris": tri_count(lod), "file": path, "rigged": arm is not None})
    log("exported", path, tri_count(lod))
    # remove exported objects so the next LOD export is clean
    for o in [lod] + ([arm] if arm else []):
        bpy.data.objects.remove(o, do_unlink=True)
stats["rigged"] = rig_ok
json.dump(stats, open(os.path.join(OUT, "cleanup_stats.json"), "w"), indent=2)
