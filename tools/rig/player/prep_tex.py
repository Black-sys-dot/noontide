# tint + resize the Poly Haven CC0 fabric/leather maps (see public/assets/player/CREDITS.md). usage: python3 prep_tex.py <dl dir>
import sys, numpy as np
from PIL import Image
src = sys.argv[1]; out = 'tex/'
def tint(name, ph, res, target, outname, gain=1.0):
    im = Image.open(f'{src}/{ph}_Diffuse_{res}.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255; l = a.mean(axis=2, keepdims=True); l = l / l.mean()
    t = np.array(target, np.float32) / 255
    o = np.clip(t * (1 + (l - 1) * gain), 0, 1)
    Image.fromarray((o * 255).astype(np.uint8)).save(out + outname, quality=90)
    n = Image.open(f'{src}/{ph}_nor_gl_{res}.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS); n.save(out + outname.replace('_d.', '_n.'), quality=88)
tint('canvas', 'rough_linen', '2k', (172, 140, 90), 'canvas_d.jpg', 0.9)
tint('twill', 'caban', '1k', (98, 86, 58), 'twill_d.jpg', 0.9)
tint('leather', 'brown_leather', '1k', (80, 47, 27), 'leather_d.jpg', 0.9)
tint('boot', 'brown_leather', '1k', (66, 54, 40), 'boot_d.jpg', 0.9)
tint('scarf', 'cotton_jersey', '1k', (206, 192, 154), 'scarf_d.jpg', 0.7)

h = Image.open('../ubc/tex/T_Hair_1_BaseColor.png').convert('RGBA'); a = np.asarray(h).astype(np.float32) / 255
l = a[..., :3].mean(axis=2, keepdims=True); l = l / max(l.mean(), 1e-3)
o = np.concatenate([np.clip(np.array([0.20, 0.13, 0.08], np.float32) * (0.4 + 0.6 * l), 0, 1), a[..., 3:]], axis=2)
Image.fromarray((o * 255).astype(np.uint8)).resize((1024, 1024)).save(out + 'hair_d.png')

U = '../ubc/tex/'
Image.open(U + 'T_Superhero_Male_Ligh.png').convert('RGB').save(out + 'skin_d.jpg', quality=88)
Image.open(U + 'T_Superhero_Male_Normal.png').convert('RGB').save(out + 'skin_n.jpg', quality=88)
Image.open(U + 'T_Superhero_Male_Roughness.png').convert('RGB').save(out + 'skin_r.jpg', quality=85)
Image.open(U + 'T_Hair_1_Normal.png').convert('RGB').resize((1024, 1024)).save(out + 'hair_n.jpg', quality=88)
Image.open(out + 'hair_d.png').convert('RGB').save(out + 'hair_d.jpg', quality=90)
