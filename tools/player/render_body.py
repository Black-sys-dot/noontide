# exec'd by render_player.py for KIND == 'body': turnaround, head, and posed clips (gun attached at grip_R)
grip = bpy.data.objects.get('grip_R')
if grip:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'ref_gun.glb'))
    bpy.context.view_layer.update()
    for o in [o for o in bpy.data.objects if o not in before and o.parent is None]:
        m = o.matrix_world.copy(); o.parent = grip; o.matrix_parent_inverse = Matrix(); o.matrix_basis = m
    for o in bpy.data.objects:
        if o.name.startswith('charm'): o.hide_render = True
    for m in bpy.data.materials:
        if m.name.startswith('arcflare_body'): m.diffuse_color = (0.6, 0.58, 0.58, 1)


def clip(name, frac=0.0):
    arm.animation_data_create()
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    a = bpy.data.actions[name]
    arm.animation_data.action = a
    if getattr(a, 'slots', None): arm.animation_data.action_slot = a.slots[0]
    f0, f1 = a.frame_range
    sc.frame_set(int(f0 + (f1 - f0) * frac)); bpy.context.view_layer.update()


def turn(name, ang, z=0.93, dist=4.2, lens=80, size=(600, 900)):
    a = math.radians(ang)
    look(V((math.sin(a) * dist, -math.cos(a) * dist, z + 0.25)), V((0, 0, z)), lens); shoot(name, *size)


clip('Idle_Loop')
turn('front', 0); turn('quarter', 38); turn('side', 90); turn('back', 180)
for n, a in (('head', 0), ('head34', 35), ('headside', 90)):
    turn(n, a, 1.69, 1.0, 85, (600, 600))
for n, c, f, a in (('walk', 'Walk_Loop', 0.15, 60), ('run', 'Sprint_Loop', 0.3, 80), ('crouch', 'Crouch_Idle_Loop', 0.0, 40),
                   ('aim', 'Pistol_Aim_Neutral', 0.0, 55), ('reload', 'Pistol_Reload', 0.4, 20), ('aimback', 'Pistol_Aim_Neutral', 0.0, 215)):
    clip(c, f); turn(n, a, 0.9, 4.2, 80, (600, 800))
