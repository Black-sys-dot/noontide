"""Stage 1: text -> concept images (GPU) and matting / auto-pick (CPU)."""
import os
import time

from .common import (GPU_PRICE, VOLS, Timer, app, concept_image, cpu_cost, gpu_cost, jread, jwrite,
                     matte_image, out_vol, weights_vol)

GPU = "L40S"

# Appended to every concept prompt: tuned for image->3D (single subject, neutral bg, readable silhouette).
I23D_SUFFIX = (
    ", single subject, full body fully visible and centered, three-quarter front view, "
    "plain flat neutral light-grey studio background, soft even lighting, no cast shadow on background, "
    "no text, no watermark, concept art, painterly stylized realism, sun-bleached palette"
)


@app.function(image=concept_image, gpu=GPU, volumes=VOLS, timeout=1200, scaledown_window=5)
def concept_batch(jobs: list, model: str = "turbo", force: bool = False):
    """jobs: [{id, prompt, negative_prompt, n, seed, kind}] -> generates /out/<id>/concept/v{k}.png"""
    import torch
    from diffusers import ZImagePipeline

    tm = Timer()
    t_start = time.time()
    repo = {"turbo": "Tongyi-MAI/Z-Image-Turbo", "base": "Tongyi-MAI/Z-Image"}[model]
    pipe = ZImagePipeline.from_pretrained(repo, torch_dtype=torch.bfloat16, low_cpu_mem_usage=False).to("cuda")
    load_s = tm.lap()
    results = {}
    for j in jobs:
      try:
        d = f"/out/{j['id']}/concept"
        n = int(j.get("n", 4))
        if not force and all(os.path.exists(f"{d}/v{k}.png") for k in range(n)):
            results[j["id"]] = {"skipped": True, "seconds": 0}
            continue
        ta = time.time()
        os.makedirs(d, exist_ok=True)
        seed = int(j.get("seed", 1234))
        prompt = j["prompt"] + (j.get("suffix") if j.get("suffix") is not None else I23D_SUFFIX)
        for k in range(n):
            g = torch.Generator("cuda").manual_seed(seed + k)
            sz = int(j.get('size', 1024))
            kw = dict(prompt=prompt, height=sz, width=sz, generator=g)
            if model == "turbo":
                kw.update(num_inference_steps=9, guidance_scale=0.0)
            else:
                kw.update(num_inference_steps=30, guidance_scale=4.0,
                          negative_prompt=j.get("negative_prompt") or None)
            img = pipe(**kw).images[0]
            img.save(f"{d}/v{k}.png")
        jwrite(f"{d}/concept_meta.json", {"model": repo, "seed": seed, "n": n, "prompt": prompt,
                                          "negative_prompt": j.get("negative_prompt")})
        out_vol.commit()  # per-asset commit: nothing lost if the batch dies later
        results[j["id"]] = {"n": n, "seconds": time.time() - ta}
      except Exception as ex:  # one bad asset must not kill the batch
        results[j["id"]] = {"error": repr(ex), "seconds": 0}
    gen_s = tm.lap()
    total = time.time() - t_start
    return {"stage": "concept", "gpu": GPU, "load_s": load_s, "gen_s": gen_s, "billed_s_est": total + 10,
            "cost_usd": gpu_cost(GPU, total + 10), "results": results}


@app.function(image=matte_image, volumes=VOLS, timeout=900, cpu=8, memory=8192)
def matte_batch(ids: list, force: bool = False):
    """Background removal (BiRefNet) + recenter to 1024 RGBA, score variants, write pick.json."""
    import numpy as np
    from PIL import Image
    from rembg import new_session, remove

    t0 = time.time()
    sess = new_session("birefnet-general")
    out = {}
    for aid in ids:
        d = f"/out/{aid}/concept"
        pick = jread(f"{d}/pick.json", {})
        scores = {}
        k = 0
        while os.path.exists(f"{d}/v{k}.png"):
            rp = f"{d}/rgba_v{k}.png"
            if force or not os.path.exists(rp):
                im = Image.open(f"{d}/v{k}.png").convert("RGB")
                rgba = remove(im, session=sess, post_process_mask=True)
                a = np.array(rgba)[..., 3]
                ys, xs = np.where(a > 127)
                if len(ys) == 0:
                    scores[k] = {"score": -1}
                    k += 1
                    continue
                y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
                crop = rgba.crop((x0, y0, x1 + 1, y1 + 1))
                s = 880 / max(crop.size)
                crop = crop.resize((max(1, int(crop.width * s)), max(1, int(crop.height * s))), Image.LANCZOS)
                canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
                canvas.paste(crop, ((1024 - crop.width) // 2, (1024 - crop.height) // 2), crop)
                canvas.save(rp)
                touches = bool(y0 <= 2 or x0 <= 2 or y1 >= im.height - 3 or x1 >= im.width - 3)
                fill = float((a > 127).mean())
                scores[k] = {"bbox": [int(x0), int(y0), int(x1), int(y1)], "touches_border": touches,
                             "fill": fill, "score": (0 if touches else 1.0) + min(fill, 0.35)}
            k += 1
        if scores and "k" not in pick:
            best = max(scores, key=lambda q: scores[q]["score"])
            jwrite(f"{d}/pick_auto.json", {"k": int(best), "scores": scores})
        out[aid] = {"variants": k, "scores": scores}
        out_vol.commit()
    s = time.time() - t0
    return {"stage": "matte", "billed_s_est": s, "cost_usd": cpu_cost(8, 8, s), "results": out}


@app.function(image=matte_image, volumes=VOLS, timeout=120)
def set_pick(aid: str, k: int):
    jwrite(f"/out/{aid}/concept/pick.json", {"k": int(k)})
    out_vol.commit()
    return True
