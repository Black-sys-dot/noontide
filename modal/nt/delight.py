"""Albedo de-lighting (numpy/scipy/PIL only). Removes baked shading blotches while keeping colour regions + detail.
Soft colour clustering on CHROMA only (so a dark patch of the same cloth stays in the cloth's cluster); inside each cluster the
low-frequency luminance (masked / normalised gaussian) is flattened toward the cluster's own median luminance. Detail (high frequency) kept."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom


def _kmeans(x, k, iters=12, seed=0):
    rng = np.random.default_rng(seed)
    c = x[rng.choice(len(x), k, replace=False)]
    for _ in range(iters):
        d = ((x[:, None, :] - c[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for j in range(k):
            m = lab == j
            if m.any():
                c[j] = x[m].mean(0)
    return c


def delight_albedo(src, dst, strength=0.85, sigma_frac=0.035, k=14, gain_lo=0.7, gain_hi=1.6, work=512, sat_boost=1.0, gain_blur=1.5, member_sigma=0.12):
    im = Image.open(src).convert("RGB")
    full = np.asarray(im).astype(np.float32) / 255.0
    H, W = full.shape[:2]
    small = np.asarray(im.resize((work, work), Image.LANCZOS)).astype(np.float32) / 255.0
    lin = small ** 2.2
    L = lin @ np.array([0.2126, 0.7152, 0.0722], np.float32) + 1e-4
    chroma = lin / L[..., None]                      # luminance-independent colour
    feat = np.log(chroma + 0.02)
    flat = feat.reshape(-1, 3)
    cen = _kmeans(flat[::7], k)
    d2 = ((flat[:, None, :] - cen[None]) ** 2).sum(-1)
    wgt = np.exp(-d2 / (2 * member_sigma ** 2))               # soft membership (broad: neighbouring hues share a baseline)
    wgt /= wgt.sum(1, keepdims=True) + 1e-9
    wgt = wgt.reshape(work, work, k)
    sig = sigma_frac * work
    logL = np.log(L)
    base = np.zeros_like(L)
    tgt = np.zeros_like(L)
    for j in range(k):
        m = wgt[..., j]
        if m.sum() < 50:
            continue
        num = gaussian_filter(logL * m, sig)
        den = gaussian_filter(m, sig) + 1e-6
        b = num / den
        med = np.average(logL, weights=m + 1e-9)       # cluster mean luminance (log)
        base += m * b
        tgt += m * med
    gain = np.exp(np.clip((tgt - base) * strength, np.log(gain_lo), np.log(gain_hi)))
    gain = gaussian_filter(gain, gain_blur)
    g_full = zoom(gain, (H / work, W / work), order=1)[:H, :W]
    out = (full ** 2.2) * g_full[..., None]
    out = np.clip(out, 0, 1) ** (1 / 2.2)
    if sat_boost != 1.0:
        gr = out.mean(-1, keepdims=True)
        out = np.clip(gr + (out - gr) * sat_boost, 0, 1)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(dst, quality=95) if str(dst).lower().endswith("jpg") else \
        Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(dst)
    return {"gain_min": float(g_full.min()), "gain_max": float(g_full.max())}
