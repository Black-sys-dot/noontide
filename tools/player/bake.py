"""Bake the procedural source materials of the given objects into one 2048 atlas (albedo+soft AO, roughness/metal, normal, emissive)."""
import bpy, math, os
import numpy as np

EMAX = 2.0


def unwrap(objs, angle=62, margin=0.002):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0.0, area_weight=0.6, correct_aspect=True)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, margin_method='FRACTION', rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(objs, res, outdir, prefix, big=None):
    """big: {material_key: scale} — UV islands of those materials get more texels"""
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
    unwrap(objs)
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

    ao = img('ao', 'Non-Color'); run(ao, 'AO', 48)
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
    alb.pixels.foreach_set(a.ravel())
    orm = img('orm', 'Non-Color')
    p = np.ones((res, res, 4), dtype=np.float32)
    p[..., 0] = o_[..., 0]; p[..., 1] = r[..., 0]; p[..., 2] = mt[..., 0]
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
