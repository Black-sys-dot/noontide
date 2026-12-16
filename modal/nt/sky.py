"""Stage 6 (low priority): procedural equirect HDR sky backplates per day phase (CPU, numpy). Radiance .hdr + PNG preview."""
import os
import time

from .common import VOLS, app, cpu_cost, matte_image, out_vol

PHASES = {  # sun elevation (deg), azimuth (deg), zenith RGB, horizon RGB, sun RGB intensity
    "dawn": (6, 80, (0.18, 0.30, 0.55), (0.95, 0.60, 0.42), 18.0),
    "noon": (68, 180, (0.12, 0.33, 0.78), (0.70, 0.82, 0.95), 60.0),
    "dusk": (4, 280, (0.14, 0.18, 0.42), (1.00, 0.45, 0.25), 20.0),
    "night": (-30, 0, (0.004, 0.008, 0.02), (0.01, 0.015, 0.03), 0.0),
}


def write_hdr(path, rgb):
    import numpy as np
    h, w, _ = rgb.shape
    mx = rgb.max(axis=2)
    m, e = np.frexp(np.maximum(mx, 1e-32))
    scale = (m * 256.0 / np.maximum(mx, 1e-32))[..., None]
    rgbe = np.zeros((h, w, 4), np.uint8)
    rgbe[..., :3] = np.clip(rgb * scale, 0, 255).astype(np.uint8)
    rgbe[..., 3] = (e + 128).astype(np.uint8)
    rgbe[mx < 1e-32] = 0
    with open(path, "wb") as f:
        f.write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode())
        f.write(rgbe.tobytes())


@app.function(image=matte_image, volumes=VOLS, timeout=600, cpu=4, memory=8192)
def sky_batch(phases: list, width: int = 2048, force: bool = False):
    import numpy as np
    from PIL import Image
    t0 = time.time()
    res = {}
    h, w = width // 2, width
    for ph in phases:
        out = f"/out/_sky/sky_{ph}.hdr"
        if os.path.exists(out) and not force:
            res[ph] = "skipped"
            continue
        os.makedirs("/out/_sky", exist_ok=True)
        el, az, zen, hor, sun_i = PHASES[ph]
        v = (np.arange(h) + 0.5) / h
        u = (np.arange(w) + 0.5) / w
        theta = (0.5 - v)[:, None] * np.pi           # elevation, +up
        phi = (u[None, :] - 0.5) * 2 * np.pi
        t = np.clip(np.sin(theta), 0, 1)[..., None] ** 0.55
        sky = np.array(hor) * (1 - t) + np.array(zen) * t
        below = (np.sin(theta) < 0)[..., None]
        sky = np.where(below, np.array(hor) * 0.45 * (1 + np.sin(theta)[..., None] * 0.5), sky)
        sv = np.array([np.cos(np.radians(el)) * np.sin(np.radians(az)), np.sin(np.radians(el)),
                       np.cos(np.radians(el)) * np.cos(np.radians(az))])
        d = np.stack([np.cos(theta) * np.sin(phi), np.sin(theta) * np.ones_like(phi), np.cos(theta) * np.cos(phi)], -1)
        cosang = np.clip((d * sv).sum(-1), -1, 1)
        if sun_i > 0:
            sky = sky + (np.exp((cosang - 1) * 600) * sun_i + np.exp((cosang - 1) * 25) * sun_i * 0.04)[..., None] \
                * np.array([1.0, 0.9, 0.75])
        sky = sky.astype(np.float32)
        write_hdr(out, sky)
        ldr = np.clip(sky / (1 + sky), 0, 1) ** (1 / 2.2)
        Image.fromarray((ldr * 255).astype(np.uint8)).resize((1024, 512)).save(f"/out/_sky/sky_{ph}.png")
        res[ph] = "ok"
    out_vol.commit()
    s = time.time() - t0
    return {"stage": "sky", "billed_s_est": s, "cost_usd": cpu_cost(4, 8, s), "results": res}
