"""Stage 5: seamless PBR ground/material textures (GPU gen via concept_batch size/suffix, CPU post)."""
import os
import time

from .common import VOLS, app, cpu_cost, matte_image, out_vol

TEX_SUFFIX = (", seamless tileable texture, perfectly flat top-down orthographic view, even diffuse lighting, "
              "no shadows, no perspective, no objects, uniform detail across the whole frame, painterly stylized realism, "
              "sun-bleached palette")


def make_seamless(a, border=0.5):
    """Offset-blend: result borders come from the rolled image whose seam sits in the middle."""
    import numpy as np
    h, w = a.shape[:2]
    rolled = np.roll(a, (h // 2, w // 2), axis=(0, 1))
    y = np.linspace(0, 1, h)[:, None]
    x = np.linspace(0, 1, w)[None, :]
    wy = np.sin(np.pi * y) ** 2
    wx = np.sin(np.pi * x) ** 2
    m = np.clip((wy * wx) ** 0.6 * 1.6, 0, 1)[..., None]  # 1 at center, 0 at borders
    return a * m + rolled * (1 - m)


@app.function(image=matte_image, volumes=VOLS, timeout=900, cpu=4, memory=8192)
def texture_post(ids: list, force: bool = False, plain: list = ()):
    import numpy as np
    from PIL import Image
    from scipy.ndimage import gaussian_filter, sobel

    t0 = time.time()
    res = {}
    for aid in ids:
        d = f"/out/{aid}/concept"
        outd = f"/out/{aid}/final"
        if not force and (os.path.exists(f"{outd}/{aid}_albedo_1024.png") or os.path.exists(f"{outd}/{aid}.png")):
            res[aid] = "skipped"
            continue
        os.makedirs(outd, exist_ok=True)
        if aid in plain:  # e.g. sky sprites/atlases: keep as generated, no tiling
            import shutil
            shutil.copy(f"{d}/v0.png", f"{outd}/{aid}.png")
            shutil.copy(f"{d}/v0.png", f"{outd}/preview.png")
            if aid.startswith("decal_"):  # chalk mask: bright white lines vs dark turf (smoothstep on blurred luminance)
                im = Image.open(f"{d}/v0.png").convert("RGB")
                L = np.asarray(im).astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32) / 255.0
                lo, hi = np.percentile(L, 55), np.percentile(L, 92)
                mk = np.clip((gaussian_filter(L, 1.2) - lo) / max(1e-3, hi - lo), 0, 1)
                mk = mk * mk * (3 - 2 * mk)
                Image.fromarray((mk * 255).astype(np.uint8)).save(f"{outd}/{aid}_mask.png")
            res[aid] = "ok-plain"
            out_vol.commit()
            continue
        src = Image.open(f"{d}/v0.png").convert("RGB")
        a = np.asarray(src).astype(np.float32) / 255.0
        # even out low-frequency lighting before tiling
        lum = a.mean(axis=2)
        low = np.stack([gaussian_filter(a[..., c], 80, mode="wrap") for c in range(3)], -1)
        a = np.clip(a / (low + 1e-3) * low.mean(axis=(0, 1)), 0, 1)
        a = make_seamless(a)
        base = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
        for size in (1024, 2048):
            alb = base.resize((size, size), Image.LANCZOS)
            arr = np.asarray(alb).astype(np.float32) / 255.0
            L = arr @ np.array([0.299, 0.587, 0.114], np.float32)
            height = gaussian_filter(L, size / 512, mode="wrap")
            height = (height - height.min()) / (np.ptp(height) + 1e-6)
            strength = 3.0 * size / 1024
            dx = sobel(height, axis=1, mode="wrap") / 8.0 * strength
            dy = sobel(height, axis=0, mode="wrap") / 8.0 * strength
            n = np.stack([-dx, dy, np.ones_like(dx)], -1)
            n /= np.linalg.norm(n, axis=-1, keepdims=True)
            nrm = ((n * 0.5 + 0.5) * 255).astype(np.uint8)
            rough = np.clip(0.55 + 0.4 * (1 - L) - 0.15 * (L - L.mean()), 0.35, 1.0)
            rough = gaussian_filter(rough, 1.0, mode="wrap")
            alb.save(f"{outd}/{aid}_albedo_{size}.png")
            Image.fromarray(nrm).save(f"{outd}/{aid}_normal_{size}.png")
            Image.fromarray((rough * 255).astype(np.uint8)).save(f"{outd}/{aid}_roughness_{size}.png")
            Image.fromarray((height * 255).astype(np.uint8)).save(f"{outd}/{aid}_height_{size}.png")
        # 3x3 tiling preview to eyeball seams
        t = base.resize((512, 512))
        prev = Image.new("RGB", (1536, 1536))
        for i in range(3):
            for j in range(3):
                prev.paste(t, (i * 512, j * 512))
        prev.save(f"{outd}/preview.png")
        res[aid] = "ok"
        out_vol.commit()
    s = time.time() - t0
    return {"stage": "texture_post", "billed_s_est": s, "cost_usd": cpu_cost(4, 8, s), "results": res}


@app.function(image=matte_image, volumes=VOLS, timeout=900, cpu=4, memory=8192)
def card_post(ids: list, force: bool = False):
    """RGBA billboard card atlas from the matted concept variants (all rgba_v*.png): 2x2 cells, plants rooted at cell bottom-centre."""
    import json
    import numpy as np
    from PIL import Image
    from scipy.ndimage import binary_erosion, distance_transform_edt

    t0 = time.time()
    res = {}
    for aid in ids:
        d, outd = f"/out/{aid}/concept", f"/out/{aid}/final"
        if not force and os.path.exists(f"{outd}/{aid}_atlas_2048.png"):
            res[aid] = "skipped"
            continue
        os.makedirs(outd, exist_ok=True)
        cells, k = [], 0
        while os.path.exists(f"{d}/rgba_v{k}.png"):
            im = np.asarray(Image.open(f"{d}/rgba_v{k}.png").convert("RGBA")).astype(np.float32) / 255.0
            k += 1
            a = im[..., 3]
            if (a > 0.5).mean() < 0.02:
                continue
            # decontaminate grey-matte fringe: erode alpha slightly, bleed interior colour outwards
            solid = binary_erosion(a > 0.9, iterations=1)
            idx = distance_transform_edt(~solid, return_distances=False, return_indices=True)
            rgb = im[..., :3][idx[0], idx[1]]
            a2 = np.clip((a - 0.15) / 0.75, 0, 1)
            ys, xs = np.where(a2 > 0.1)
            y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
            crop = np.dstack([rgb, a2])[y0:y1, x0:x1]
            cells.append(Image.fromarray((crop * 255).astype(np.uint8), "RGBA"))
        cells = cells[:4]
        S = 1024
        atlas = Image.new("RGBA", (2 * S, 2 * S), (0, 0, 0, 0))
        meta = {"cells": [], "grid": [2, 2]}
        for i, c in enumerate(cells):
            sc = min((S - 24) / c.width, (S - 24) / c.height)
            c = c.resize((max(1, int(c.width * sc)), max(1, int(c.height * sc))), Image.LANCZOS)
            cx, cy = (i % 2) * S, (i // 2) * S
            ox, oy = cx + (S - c.width) // 2, cy + S - 12 - c.height   # bottom-centre anchored
            atlas.alpha_composite(c, (ox, oy))
            meta["cells"].append({"u0": cx / (2 * S), "v0_top": cy / (2 * S), "u1": (cx + S) / (2 * S), "v1_top": (cy + S) / (2 * S),
                                  "content_px": [c.width, c.height], "aspect_w_over_h": c.width / c.height})
        atlas.save(f"{outd}/{aid}_atlas_2048.png")
        atlas.resize((1024, 1024), Image.LANCZOS).save(f"{outd}/{aid}_atlas_1024.png")
        bg = Image.new("RGBA", atlas.size, (150, 170, 120, 255))
        bg.alpha_composite(atlas)
        bg.convert("RGB").resize((1024, 1024)).save(f"{outd}/preview.png")
        json.dump(meta, open(f"{outd}/meta.json", "w"), indent=1)
        res[aid] = f"ok {len(cells)} cells"
        out_vol.commit()
    s = time.time() - t0
    return {"stage": "card_post", "billed_s_est": s, "cost_usd": cpu_cost(4, 8, s), "results": res}
