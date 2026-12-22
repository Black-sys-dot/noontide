"""Head-only review renders of head.blend (anime-toon draft shading that mimics the in-game head shader).
  blender -b <outdir>/head.blend -P render_head.py -- <outdir> [views]   -> <outdir>/h_<view>.png
`ref` = the framing of refs/player_ref_1_head.png (1080x990, head tilted, looking into the camera)."""
import bpy, math, sys
from mathutils import Vector, Matrix
V = Vector
a = sys.argv[sys.argv.index('--') + 1:]
OUT = a[0]; VIEWS = (a[1] if len(a) > 1 else 'ref,front,q34,side,back').split(',')
sc = bpy.context.scene
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in bpy.data.objects:
    if o.name.startswith('charm') or o.name.startswith('Icosphere'): o.hide_render = True
arm.animation_data_create(); arm.animation_data.action = None
for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
act = bpy.data.actions.get('Idle_Loop')
if act:
    arm.animation_data.action = act
    if getattr(act, 'slots', None): arm.animation_data.action_slot = act.slots[0]
    sc.frame_set(1)
bpy.context.view_layer.update()


def toon(mat):
    nt = mat.node_tree; L = nt.links
    b = nt.nodes.get('Principled BSDF')
    if not b: return
    head = mat.name.startswith('head_')

    def src(name, fallback):
        s = b.inputs[name]
        if s.links: return s.links[0].from_socket
        r = nt.nodes.new('ShaderNodeRGB'); r.outputs[0].default_value = fallback; return r.outputs[0]
    alb = src('Base Color', tuple(b.inputs['Base Color'].default_value))
    emi = src('Emission Color', tuple(b.inputs['Emission Color'].default_value))
    es = b.inputs['Emission Strength'].default_value
    geo = nt.nodes.new('ShaderNodeNewGeometry')

    def vm(op, x, y=None):
        n = nt.nodes.new('ShaderNodeVectorMath'); n.operation = op
        for i, v in enumerate((x, y)):
            if v is None: continue
            if isinstance(v, bpy.types.NodeSocket): L.new(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs['Value'] if op == 'DOT_PRODUCT' else n.outputs[0]

    def mr(x, a0, a1, b0, b1):
        n = nt.nodes.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'
        L.new(x, n.inputs[0]); n.inputs[1].default_value = a0; n.inputs[2].default_value = a1; n.inputs[3].default_value = b0; n.inputs[4].default_value = b1
        return n.outputs[0]

    def scale(col, k):
        n = nt.nodes.new('ShaderNodeVectorMath'); n.operation = 'SCALE'; L.new(col, n.inputs[0])
        if isinstance(k, bpy.types.NodeSocket): L.new(k, n.inputs['Scale'])
        else: n.inputs['Scale'].default_value = k
        return n.outputs[0]
    ndl = vm('DOT_PRODUCT', geo.outputs['Normal'], tuple(V((-0.35, -0.8, 0.48)).normalized()))
    shade = mr(ndl, 0.15, 0.45, 0.62, 1.0) if head else mr(ndl, -0.2, 0.9, 0.25, 0.9)
    col = scale(alb, shade)
    ndv = vm('DOT_PRODUCT', geo.outputs['Normal'], geo.outputs['Incoming'])
    if head:
        rim = mr(ndv, 0.42, 0.12, 0.0, 1.0)
        side = mr(vm('DOT_PRODUCT', geo.outputs['Normal'], (1.0, 0.0, 0.0)), 0.2, 0.6, 0.0, 1.0)
        rk = nt.nodes.new('ShaderNodeMath'); rk.operation = 'MULTIPLY'; L.new(rim, rk.inputs[0]); L.new(side, rk.inputs[1])
        r = nt.nodes.new('ShaderNodeRGB'); r.outputs[0].default_value = (0.20, 0.34, 0.01, 1) if 'hair' in mat.name else (0.10, 0.17, 0.02, 1)
        col = vm('ADD', col, scale(r.outputs[0], rk.outputs[0]))
    col = vm('ADD', col, scale(emi, es * 0.55))
    em = nt.nodes.new('ShaderNodeEmission'); L.new(col, em.inputs[0])
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
    L.new(em.outputs[0], out.inputs[0])


for m in bpy.data.materials:
    if m.use_nodes: toon(m)

sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.use_denoising = False; sc.cycles.filter_width = 1.2
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.clip_start = 0.01

mesh = bpy.data.objects['surveyor_head']
dg = bpy.context.evaluated_depsgraph_get()
pb = arm.pose.bones['head']
M = arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted()        # rest -> posed
PIV = V((0, 0.02, 1.575))


def W(p):                       # pre-scale head coordinates -> posed world
    return M @ (PIV + (V(p) - PIV) * 1.09)


def shoot(name, az, el, roll, tgt, width, res, dist=1.6, colour=(0.16, 0.155, 0.15)):
    if name not in VIEWS: return
    bg.inputs[0].default_value = (*colour, 1); bg.inputs[1].default_value = 1.0
    az, el, roll = math.radians(az), math.radians(el), math.radians(roll)
    fwd = M.to_3x3() @ V((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    t = W(tgt)
    cam.location = t + fwd * dist
    d = -fwd
    r = d.cross(V((0, 0, 1))).normalized(); u = r.cross(d)
    r2 = r * math.cos(roll) + u * math.sin(roll); u2 = u * math.cos(roll) - r * math.sin(roll)
    cam.rotation_euler = Matrix((r2, u2, -d)).transposed().to_euler()
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.lens = 36 * dist / width
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = f'{OUT}/h_{name}.png'
    bpy.ops.render.render(write_still=True)


# the picture: eyes at (415,590) and (705,535) of 1080x990, chin lower left, seen slightly from above
shoot('ref', 9, 6, -8.0, (-0.0010, -0.075, 1.690), 0.285, (1080, 990), colour=(0.035, 0.034, 0.036))
shoot('front', 0, 2, 0, (0, -0.06, 1.700), 0.33, (800, 800))
shoot('q34', 36, 6, 0, (0, -0.02, 1.705), 0.34, (800, 800))
shoot('side', 90, 3, 0, (0, 0.0, 1.705), 0.35, (800, 800))
shoot('back', 180, 8, 0, (0, 0.0, 1.705), 0.35, (800, 800))
print('DONE render head')
