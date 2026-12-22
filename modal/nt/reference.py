"""Reference-image route: a user image takes the place of the generated concept (variant k=REF_K).
Ingest runs on a tiny CPU container (the laptop has no image libraries and does no image work)."""
import hashlib
import io
import os

from .common import REF_K, VOLS, app, jwrite, matte_image, out_vol

SIZE = 1024      # canvas handed to the shape/paint models
CONTENT = 880    # longest side of the subject on it (same framing as the matte stage)


def _png(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


@app.function(image=matte_image, volumes=VOLS, timeout=300, cpu=1, memory=2048)
def ref_ingest(aid: str, images: list, crop=None):
    """images: [(view, filename, bytes)], front view first. Writes /out/<aid>/concept/{v90.png,rgba_v90.png?,source.json}."""
    import numpy as np
    from PIL import Image, ImageOps

    def load(data):
        im = Image.open(io.BytesIO(data))
        if im.format not in ("PNG", "JPEG", "WEBP"):
            raise ValueError(f"unsupported image format {im.format}")
        return ImageOps.exif_transpose(im).convert("RGBA")

    d = f"/out/{aid}/concept"
    view, name, data = images[0]
    im = load(data)
    if crop:
        x, y, w, h = crop
        if x < 0 or y < 0 or w < 16 or h < 16 or x + w > im.width or y + h > im.height:
            raise ValueError(f"crop {crop} is outside the {im.width}x{im.height} image (after EXIF rotation)")
        im = im.crop((x, y, x + w, y + h))
    src_size = im.size
    alpha = np.array(im)[..., 3]
    transparent = float((alpha < 128).mean()) > 0.01   # a real cutout, not just a stray alpha channel

    rgba = None
    if transparent:
        ys, xs = np.where(alpha > 127)
        if len(ys) == 0:
            raise ValueError("image is fully transparent")
        sub = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        s = CONTENT / max(sub.size)
        sub = sub.resize((max(1, round(sub.width * s)), max(1, round(sub.height * s))), Image.LANCZOS)
        rgba = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        rgba.paste(sub, ((SIZE - sub.width) // 2, (SIZE - sub.height) // 2))
        flat = Image.new("RGBA", (SIZE, SIZE), (200, 200, 200, 255))
        flat.alpha_composite(rgba)
        square = flat.convert("RGB")
    else:
        rgb = im.convert("RGB")
        a = np.array(rgb)
        border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
        fill = tuple(int(v) for v in np.median(border, axis=0))
        side = max(rgb.size)
        square = Image.new("RGB", (side, side), fill)
        square.paste(rgb, ((side - rgb.width) // 2, (side - rgb.height) // 2))
        square = square.resize((SIZE, SIZE), Image.LANCZOS)

    files = {f"v{REF_K}.png": _png(square)}
    if rgba is not None:
        files[f"rgba_v{REF_K}.png"] = _png(rgba)
    sha = hashlib.sha256(b"".join(files[k] for k in sorted(files))).hexdigest()[:16]
    os.makedirs(f"{d}/ref_views", exist_ok=True)
    for fn, buf in files.items():
        with open(f"{d}/{fn}", "wb") as f:
            f.write(buf)
    for v, _, extra in images[1:]:   # kept for the record only: the shape model is single-view
        load(extra).save(f"{d}/ref_views/{v}.png")
    info = {"type": "reference", "sha": sha, "transparent": transparent, "file": name, "view": view,
            "crop": crop, "source_size": list(src_size)}
    jwrite(f"{d}/source.json", info)
    jwrite(f"{d}/concept_meta.json", {"model": "reference", "seed": None, "file": name})
    jwrite(f"{d}/pick.json", {"k": REF_K})
    out_vol.commit()
    return info
