"""Stage 2: image -> textured PBR mesh with Hunyuan3D-2.1 (shape DiT + PaintPBR). GPU L40S (48GB)."""
import os
import sys
import time
import types

from .common import REF_K, VOLS, Timer, active_ref, app, gpu_cost, jread, jwrite, mesh_image, out_vol, ref_sha

GPU = "L40S"


def _shim_tv():
    """torchvision>=0.17 removed transforms.functional_tensor; basicsr/realesrgan (and h3d) still import it."""
    import torchvision.transforms.functional as F
    m = types.ModuleType("torchvision.transforms.functional_tensor")
    m.rgb_to_grayscale = F.rgb_to_grayscale
    sys.modules["torchvision.transforms.functional_tensor"] = m



def _chosen_rgba(aid):
    d = f"/out/{aid}/concept"
    ref = active_ref(d)
    if ref:
        rgba = f"{d}/rgba_v{REF_K}.png"
        if not ref["transparent"] and jread(f"{d}/matte_ref.json", {}).get("sha") != ref["sha"]:
            raise RuntimeError("matte has not been run for this reference image (run the matte stage first)")
        return rgba, REF_K
    pick = jread(f"{d}/pick.json") or jread(f"{d}/pick_auto.json") or {"k": 0}
    return f"{d}/rgba_v{pick['k']}.png", pick["k"]


@app.function(image=mesh_image, gpu=GPU, volumes=VOLS, timeout=2400, scaledown_window=5)
def mesh_batch(jobs: list, force: bool = False, texture: bool = True, view_res: int = 512, max_views: int = 6):
    """jobs: [{id, seed}] -> /out/<id>/mesh/{shape.obj, textured.obj/.mtl/*.jpg}"""
    t_start = time.time()
    # bpy is only used for OBJ->GLB which we do in the Blender stage; stub for import.
    sys.modules.setdefault("bpy", types.ModuleType("bpy"))
    os.chdir("/opt/h3d")
    for p in ("/opt/h3d/hy3dshape", "/opt/h3d/hy3dpaint"):
        sys.path.insert(0, p)
    import torch
    from PIL import Image
    _shim_tv()

    tm = Timer()
    from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline
    shape_pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2.1")
    paint = None
    if texture:
        from textureGenPipeline import Hunyuan3DPaintConfig, Hunyuan3DPaintPipeline
        cfg = Hunyuan3DPaintConfig(max_num_view=max_views, resolution=view_res)
        cfg.multiview_cfg_path = "/opt/h3d/hy3dpaint/cfgs/hunyuan-paint-pbr.yaml"
        cfg.realesrgan_ckpt_path = "/opt/h3d/hy3dpaint/ckpt/RealESRGAN_x4plus.pth"
        paint = Hunyuan3DPaintPipeline(cfg)
    load_s = tm.lap()
    results = {}
    out_vol.reload()
    for j in jobs:
      aid = j["id"]
      try:
        d = f"/out/{aid}/mesh"
        sha = ref_sha(f"/out/{aid}/concept")   # a new/removed reference makes the cached mesh stale
        if not force and os.path.exists(f"{d}/done.json") and jread(f"{d}/done.json").get("ref_sha") == sha:
            results[aid] = {"skipped": True, "seconds": 0}
            continue
        os.makedirs(d, exist_ok=True)
        rgba_path, k = _chosen_rgba(aid)
        img = Image.open(rgba_path).convert("RGBA")
        seed = int(j.get("seed", 1234))
        gen = torch.Generator("cuda").manual_seed(seed)
        tm.lap()
        mesh = shape_pipe(image=img, generator=gen)[0]
        shape_s = tm.lap()
        raw_tris = int(len(mesh.faces))
        shape_obj = f"{d}/shape.obj"
        mesh.export(shape_obj)
        tex_s = 0.0
        if paint is not None:
            torch.cuda.empty_cache()
            out_obj = f"{d}/textured.obj"
            paint(mesh_path=shape_obj, image_path=img, output_mesh_path=out_obj, save_glb=False)
            tex_s = tm.lap()
        info = {"concept_variant": k, "seed": seed, "raw_shape_tris": raw_tris, "shape_s": shape_s,
                "paint_s": tex_s, "files": sorted(os.listdir(d)), "shape_model": "tencent/Hunyuan3D-2.1 (DiT)",
                "paint_model": "tencent/Hunyuan3D-2.1 (PaintPBR)"}
        info["seconds"] = shape_s + tex_s
        info["ref_sha"] = sha
        jwrite(f"{d}/done.json", info)
        out_vol.commit()  # per-asset commit
        results[aid] = info
      except Exception as ex:
        import traceback
        results[aid] = {"error": repr(ex), "seconds": 0}
        jwrite(f"/out/{aid}/mesh/error.json", {"error": repr(ex), "trace": traceback.format_exc()[-3000:]})
        out_vol.commit()
    total = time.time() - t_start
    return {"stage": "mesh", "gpu": GPU, "load_s": load_s, "billed_s_est": total + 10,
            "cost_usd": gpu_cost(GPU, total + 10), "results": results}


@app.function(image=mesh_image, gpu="T4", volumes=VOLS, timeout=900)
def import_check():
    """Cheap import smoke test (T4) to validate the image before spending L40S time."""
    sys.modules.setdefault("bpy", types.ModuleType("bpy"))
    os.chdir("/opt/h3d")
    for p in ("/opt/h3d/hy3dshape", "/opt/h3d/hy3dpaint"):
        sys.path.insert(0, p)
    import traceback
    out = {}
    try:
        import torch
        _shim_tv()
        out["torch"] = str(torch.__version__)
        out["cuda"] = bool(torch.cuda.is_available())
        import custom_rasterizer  # noqa
        from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline  # noqa
        from textureGenPipeline import Hunyuan3DPaintConfig, Hunyuan3DPaintPipeline  # noqa
        from DifferentiableRenderer.MeshRender import MeshRender  # noqa
        import open3d  # noqa
        out["ok"] = True
    except BaseException:
        out["ok"] = False
        out["trace"] = traceback.format_exc()[-3000:]
    return out
