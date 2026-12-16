# Animation credits

## Universal Animation Library (Standard) - Quaternius
- Source: https://opengameart.org/content/universal-animation-library (official upload by Quaternius; also https://quaternius.com/packs/universalanimationlibrary.html)
- File used: `Godot/AnimationLibrary_Godot_Standard.glb` from `universal_animation_librarystandard.zip` (45 clips, shared humanoid "Rig")
- Licence: CC0 1.0 Universal (public domain dedication, see the pack's License.txt). Credit is not required; given here anyway.
- Clips baked into `public/assets/surveyor_hero/surveyor_rigged.glb`: Idle_Loop, Idle_Torch_Loop, Walk_Loop, Walk_Formal_Loop, Jog_Fwd_Loop, Sprint_Loop,
  Crouch_Idle_Loop, Crouch_Fwd_Loop, Jump_Start/Loop/Land, Pistol_Idle_Loop, Pistol_Aim_Up/Neutral/Down, Pistol_Shoot, Pistol_Reload, Hit_Chest, Hit_Head,
  Death01, Roll, Interact, PickUp_Table, A_TPose.
- Not in the free Standard pack (so not available): strafe left/right, walk backward, turn in place, crouch idle variants. These are produced
  procedurally by `src/player/locomotion.js` (pelvis yaw + counter-rotating spine, reversed walk, walk cycle driven by turn rate).
- Rebuild: `tools/rig/rig_surveyor.py` (Blender, headless) + `tools/rig/assemble.mjs` (gltf-transform).
