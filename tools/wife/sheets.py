"""stills next to the reference, contact sheets and mp4s. python3 sheets.py OUTDIR REF.png"""
import glob, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
out, ref = sys.argv[1:3]
font = ImageFont.load_default(size=28)


def label(im, text):
    g = ImageDraw.Draw(im); g.rectangle((0, 0, 16 * len(text) + 14, 38), fill=(0, 0, 0)); g.text((7, 4), text, font=font, fill=(255, 255, 0))
    return im


def row(items, h, path):
    ims = [label(im.resize((round(im.width * h / im.height), h), Image.LANCZOS), t) for t, im in items]
    s = Image.new('RGB', (sum(i.width for i in ims) + 4 * (len(ims) - 1), h), (20, 20, 20)); x = 0
    for i in ims:
        s.paste(i, (x, 0)); x += i.width + 4
    s.save(path, quality=90)


o = lambda n: Image.open(f'{out}/stills/{n}.jpg').convert('RGB')
r = Image.open(ref).convert('RGB')
os.path.exists(f'{out}/stills/front.jpg') and row([('reference N5', r), ('front', o('front'))] + ([('3/4', o('quarter'))] if os.path.exists(f'{out}/stills/quarter.jpg') else []), 1280, f'{out}/compare_front.jpg')
if os.path.exists(f'{out}/stills/back.jpg'):
    row([('side', o('side')), ('back', o('back'))], 1280, f'{out}/compare_side_back.jpg')
    row([('ref hand', r.crop((130, 440, 310, 620))), ('hand on staff', o('hand')), ('hem', o('hem'))], 900, f'{out}/compare_hand_hem.jpg')
os.path.exists(f'{out}/stills/head.jpg') and row([('ref head', r.crop((300, 180, 600, 480))), ('head', o('head'))], 900, f'{out}/compare_head.jpg')
if os.path.exists(f'{out}/stills/bust.jpg'):
    row([('ref', r.crop((300, 190, 590, 480))), ('bust', o('bust')), ('3/4', o('bust34'))], 640, f'{out}/compare_bust.jpg')
    row([('ref hand', r.crop((140, 450, 260, 570))), ('hand', o('hand'))], 640, f'{out}/compare_hand.jpg')
for name in ('stalk_walk', 'rest', 'hunt', 'transition', 'sweep', 'stagger', 'bow', 'pacing', 'turn'):
    a = sorted(glob.glob(f'{out}/film/{name}_a_*.jpg')); b = sorted(glob.glob(f'{out}/film/{name}_b_*.jpg'))
    if not a:
        continue
    n = min(7, len(a))
    ids = [round(i * (len(a) - 1) / (n - 1)) for i in range(n)]
    want = dict(sweep=(0.0, 0.8, 1.1, 1.3, 1.37, 1.5, 1.9), stagger=(0.2, 0.5, 0.7, 0.95, 1.2, 1.6, 2.4), bow=(1.0, 1.9, 2.3, 2.7, 3.1, 3.5, 4.1)).get(name)
    if want:                      # the moments that matter, in film time (the sweep's wind-up starts at 0.4 s)
        ids = [min(range(len(a)), key=lambda i: abs(int(a[i][-7:-4]) / 30 - t)) for t in want]
        n = len(ids)
    sheet = Image.new('RGB', (320 * n, 400 + 254), (15, 15, 15))
    for k, i in enumerate(ids):
        t = f'{int(a[i][-7:-4]) / 30:.2f}s'
        sheet.paste(label(Image.open(a[i]).convert('RGB').resize((320, 400), Image.LANCZOS), t), (k * 320, 0))
        sheet.paste(Image.open(b[i]).convert('RGB').resize((320, 254), Image.LANCZOS), (k * 320, 400))
    sheet.save(f'{out}/sheet_{name}.jpg', quality=88)
    if len(a) < 20:
        continue
    fps = 30 / (int(a[1][-7:-4]) - int(a[0][-7:-4]))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-pattern_type', 'glob', '-i', f'{out}/film/{name}_a_*.jpg',
                    '-framerate', str(fps), '-pattern_type', 'glob', '-i', f'{out}/film/{name}_b_*.jpg', '-filter_complex',
                    '[0:v]scale=480:600[a];[1:v]scale=756:600[b];[a][b]hstack', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', f'{out}/{name}.mp4'], check=True, timeout=120)
print('DONE sheets')
