"""Bake the procedural source materials of the given objects into one 2048 atlas (albedo+soft AO, roughness/metal, normal, emissive)."""
import bpy, math, os
import numpy as np

EMAX = 2.0


def enlarge(o, nverts, k):
    """scale the UV islands made of the first nverts vertices (the gloves, seen closest) by k about their centres, before packing"""
    me = o.data; uv = me.uv_layers.active.data
    par = list(range(len(me.polygons)))
    def find(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    edge = {}
    for f in me.polygons:
        ls = list(f.loop_indices)
        for a, b in zip(ls, ls[1:] + ls[:1]):
            ends = sorted((me.loops[x].vertex_index, round(uv[x].uv.x, 5), round(uv[x].uv.y, 5)) for x in (a, b))
            key = tuple(ends)
            if key in edge: par[find(f.index)] = find(edge[key])
            else: edge[key] = f.index
    isl = {}
    for f in me.polygons: isl.setdefault(find(f.index), []).append(f)
    big = 0
    for faces in isl.values():
        if me.loops[faces[0].loop_start].vertex_index >= nverts: continue
        ls = [l for f in faces for l in f.loop_indices]
        cx = sum(uv[l].uv.x for l in ls) / len(ls); cy = sum(uv[l].uv.y for l in ls) / len(ls)
        for l in ls: uv[l].uv = (cx + (uv[l].uv.x - cx) * k, cy + (uv[l].uv.y - cy) * k)
        big += 1
    print('CHECK uv islands', len(isl), 'enlarged', big)


def unwrap(objs, angle=72, margin=0.005, big=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0.0, area_weight=0.6, correct_aspect=True)
    bpy.ops.uv.average_islands_scale()
    if big:
        bpy.ops.object.mode_set(mode='OBJECT')
        for o in objs: enlarge(o, *big)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.context.scene.tool_settings.use_uv_select_sync = True      # pack everything: a stale UV selection leaves islands behind
        bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=margin, margin_method='FRACTION', rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def dilate(done, maps):
    """fill every uncovered texel from its nearest island (ring by ring), so no paint reaches another island's padding or mips"""
    done = done.copy()
    for _ in range(96):
        if done.all(): break
        new = np.zeros_like(done)
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            src = np.roll(done, d, ax); take = src & ~done & ~new
            for m in maps: m[take] = np.roll(m, d, ax)[take]
            new |= take
        done |= new
    print('CHECK dilated, uncovered left', int((~done).sum()))


def bake(objs, res, outdir, prefix, big=None, contact=None, paint=None):
    """big: (nverts, scale) — UV islands of the first nverts vertices get more texels
    paint: fn(pos, albedo, orm, emit) edits the maps in place; pos = the baked point attribute 'restp' per texel
    contact: {occluders, arm, actions, distance} — a second, short-range AO with the armature posed against those objects
    (the soft shadow where fingers press on the grip). Without it, occluders never appear in the bake."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t; pr.get_devices()
            if any(d.type == t for d in pr.devices):
                for d in pr.devices: d.use = (d.type == t)
                cy.device = 'GPU'; print('bake device', t); break
        except Exception as e:
            print('dev', e)
    sc.render.bake.margin = 6; sc.render.bake.margin_type = 'EXTEND'
    unwrap(objs, big=big)
    mats = []
    for o in objs:
        for m in o.data.materials:
            if m not in mats: mats.append(m)

    def img(name, cs):
        im = bpy.data.images.new(prefix + name, res, res, alpha=False, float_buffer=False)
        im.colorspace_settings.name = cs
        return im

    def target(im):
        for m in mats:
            nt = m.node_tree
            n = nt.nodes.get('baketgt') or nt.nodes.new('ShaderNodeTexImage')
            n.name = 'baketgt'; n.image = im
            for x in nt.nodes: x.select = False
            n.select = True; nt.nodes.active = n

    def run(im, kind, samples=4, **kw):
        target(im); cy.samples = samples
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.bake(type=kind, **kw)

    def pixels(im):
        a = np.empty(res * res * 4, dtype=np.float32); im.pixels.foreach_get(a); return a.reshape(res, res, 4)

    occ = contact['occluders'] if contact else []
    for o in occ: o.hide_render = True
    ao = img('ao', 'Non-Color'); run(ao, 'AO', 48)
    near = None
    if contact:
        arm = contact['arm']; arm.animation_data_create()
        for name in contact['actions']:          # pose the hands (one action per hand), keep the values, drop the action
            a = bpy.data.actions[name]; arm.animation_data.action = a
            if hasattr(a, 'slots') and a.slots: arm.animation_data.action_slot = a.slots[0]
            sc.frame_set(1); bpy.context.view_layer.update()
            vals = [(pb, pb.rotation_quaternion.copy(), pb.location.copy()) for pb in arm.pose.bones]
            arm.animation_data.action = None
            for pb, q, l in vals: pb.rotation_quaternion = q; pb.location = l
        for o in occ: o.hide_render = False
        old = sc.world
        w = bpy.data.worlds.new('contact'); sc.world = w; w.light_settings.distance = contact['distance']
        near = img('contact', 'Non-Color'); run(near, 'AO', 64)
        if os.environ.get('CONTACT_DBG'): near.filepath_raw = os.path.join(outdir, 'contact.png'); near.file_format = 'PNG'; near.save()
        sc.world = old
        for o in occ: o.hide_render = True
        for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
        bpy.context.view_layer.update()
    # albedo: bake with metallic zeroed, otherwise metals bake black
    saved = []
    for m in mats:
        b = m.node_tree.nodes['Principled BSDF']
        saved.append(b.inputs['Metallic'].default_value)
    for m in mats: m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.0
    alb = img('albedo', 'sRGB'); run(alb, 'DIFFUSE', pass_filter={'COLOR'})
    for m, s in zip(mats, saved): m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = s
    rgh = img('rough', 'Non-Color'); run(rgh, 'ROUGHNESS')
    nrm = img('normal', 'Non-Color'); run(nrm, 'NORMAL', normal_space='TANGENT')
    # emissive (scaled into 0..1) and metalness through EMIT
    emi = img('emit', 'sRGB'); met = img('metal', 'Non-Color')
    strengths = []
    for m in mats:
        b = m.node_tree.nodes['Principled BSDF']
        s = b.inputs['Emission Strength'].default_value; strengths.append(s)
        b.inputs['Emission Strength'].default_value = s / EMAX
    run(emi, 'EMIT')
    for m, s in zip(mats, saved):
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Emission Color'].default_value = (s, s, s, 1); b.inputs['Emission Strength'].default_value = 1.0
    run(met, 'EMIT')

    a, o_, r, mt = pixels(alb), pixels(ao), pixels(rgh), pixels(met)
    shade = 0.45 + 0.55 * np.clip(o_[..., :1], 0, 1)
    a[..., :3] *= shade ** 0.45          # soft AO, applied to the sRGB-encoded albedo
    if near is not None:
        a[..., :3] *= 0.45 + 0.55 * np.clip(pixels(near)[..., :1], 0, 1) ** 1.2
    orm = img('orm', 'Non-Color')
    p = np.ones((res, res, 4), dtype=np.float32)
    p[..., 0] = o_[..., 0]; p[..., 1] = r[..., 0]; p[..., 2] = mt[..., 0]
    if paint:
        pos = bpy.data.images.new(prefix + 'pos', res, res, alpha=False, float_buffer=True); pos.colorspace_settings.name = 'Non-Color'
        for m in mats:
            nt = m.node_tree; b = nt.nodes['Principled BSDF']
            for k in ('Emission Color', 'Emission Strength'):
                for l in list(b.inputs[k].links): nt.links.remove(l)
            n = nt.nodes.new('ShaderNodeAttribute'); n.attribute_name = 'restp'
            nt.links.new(n.outputs['Vector'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.0
        keep = sc.render.bake.margin; sc.render.bake.margin = 0      # no margin: exactly the texels the islands cover
        run(pos, 'EMIT'); sc.render.bake.margin = keep
        e = pixels(emi)
        xyz = pixels(pos)[..., :3]
        paint(xyz, a, p, e)
        dilate(np.abs(xyz).sum(2) > 1e-6, (a, p, e))
        emi.pixels.foreach_set(e.ravel())
    alb.pixels.foreach_set(a.ravel())
    orm.pixels.foreach_set(p.ravel())
    for name, im in (('albedo', alb), ('orm', orm), ('normal', nrm), ('emit', emi)):
        im.filepath_raw = os.path.join(outdir, f'{prefix}{name}.png'); im.file_format = 'PNG'; im.save()

    # one material for everything
    m = bpy.data.materials.new(prefix + 'atlas'); m.use_nodes = True
    nt = m.node_tree; L = nt.links; b = nt.nodes['Principled BSDF']

    def tex(im):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im; return n

    L.new(tex(alb).outputs['Color'], b.inputs['Base Color'])
    sep = nt.nodes.new('ShaderNodeSeparateColor'); L.new(tex(orm).outputs['Color'], sep.inputs[0])
    L.new(sep.outputs['Green'], b.inputs['Roughness']); L.new(sep.outputs['Blue'], b.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap'); L.new(tex(nrm).outputs['Color'], nm.inputs['Color']); L.new(nm.outputs[0], b.inputs['Normal'])
    L.new(tex(emi).outputs['Color'], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = EMAX
    for o in objs:
        o.data.materials.clear(); o.data.materials.append(m)
        o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
    return m
