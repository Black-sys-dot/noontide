"""Write a geometry-only copy of the Arcflare GLB (no KTX2 textures) that Blender can import, for fitting the hands.
python3 tools/player/strip_gun.py  -> tools/player/ref_gun.glb"""
import json, struct, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
b = open(ROOT + '/public/assets/weapons/arcflare_fp_v2.glb', 'rb').read()
n = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20 + n]); rest = b[20 + n:]
for m in j.get('materials', []):
    for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'): m.pop(k, None)
    p = m.get('pbrMetallicRoughness', {}); p.pop('baseColorTexture', None); p.pop('metallicRoughnessTexture', None)
for k in ('textures', 'images', 'samplers'): j.pop(k, None)
for k in ('extensionsUsed', 'extensionsRequired'):
    j[k] = [e for e in j.get(k, []) if e != 'KHR_texture_basisu']
    if not j[k]: j.pop(k)
s = json.dumps(j).encode(); s += b' ' * (-len(s) % 4)
open(ROOT + '/tools/player/ref_gun.glb', 'wb').write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(s) + len(rest)) + struct.pack('<I', len(s)) + b'JSON' + s + rest)
