"""Stages 3+4 (+previews): Blender cleanup/LOD/rig -> gltf-transform meshopt+KTX2 -> turntable previews. CPU container."""
import glob
import json
import os
import shutil
import struct
import subprocess
import time

from .common import (VOLS, Timer, app, blender_image, cpu_cost, jread, jwrite, out_vol, ref_sha)

CORES, MEM = 8, 16
HERO_CATS = ("character", "monster", "landmark")
HERO_TRIS = [60000, 20000, 6000]   # LOD0/1/2 floor for hero assets (the Hunyuan paint mesh is ~40-60k; detail comes from the baked normal map)
# Hunyuan3D front (image-facing side) lands on +Z after OBJ import; contract wants front = -Z (measured on surveyor_hero).
DEFAULT_YAW_DEG = 180


def sh(cmd, **kw):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"cmd failed ({r.returncode}): {cmd}\n{r.stdout[-2500:]}\n{r.stderr[-2500:]}")
    return r.stdout


def glb_info(path):
    """tris + texture sizes straight from the GLB container."""
    from PIL import Image
    import io
    with open(path, "rb") as f:
        data = f.read()
    jl, _ = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + jl])
    off = 20 + jl + 8
    binchunk = data[off:]
    tris = 0
    for m in js.get("meshes", []):
        for p in m["primitives"]:
            if "indices" in p:
                tris += js["accessors"][p["indices"]]["count"] // 3
            else:
                tris += js["accessors"][p["attributes"]["POSITION"]]["count"] // 3
    tex = []
    for im in js.get("images", []):
        bv = js["bufferViews"][im["bufferView"]]
        raw = binchunk[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
        if im.get("mimeType") == "image/ktx2":
            w, h = struct.unpack_from("<II", raw, 20)
            tex.append({"w": w, "h": h, "fmt": "ktx2", "bytes": len(raw)})
        else:
            i = Image.open(io.BytesIO(raw))
            tex.append({"w": i.width, "h": i.height, "fmt": im.get("mimeType"), "bytes": len(raw)})
    return {"tris": tris, "textures": tex, "bytes": len(data),
            "animations": [a.get("name") for a in js.get("animations", [])],
            "skins": len(js.get("skins", []))}


def pack_mr(mesh_dir, dst, category=""):
    """glTF ORM-style pack (G=roughness, B=metallic) with material sanity clamps.
    Hunyuan PaintPBR tends to output glossy, wet-looking plastic; flatten that."""
    import numpy as np
    from PIL import Image
    met = glob.glob(f"{mesh_dir}/*_metallic.*")
    rou = glob.glob(f"{mesh_dir}/*_roughness.*")
    if not (met and rou):
        return None
    m = np.array(Image.open(met[0]).convert("L"))
    r = np.array(Image.open(rou[0]).convert("L"))
    if m.shape != r.shape:
        r = np.array(Image.fromarray(r).resize((m.shape[1], m.shape[0])))
    metal_ok = category in ("weapon", "prop")
    if not metal_ok:
        m = np.zeros_like(m)
    rf = r.astype(np.float32) / 255.0
    if category in ("rock", "landmark", "monster", "character", "bone", "cloth", "plant", "ground"):
        rf = np.clip(rf, 0.85, 0.95) if category in ("rock", "landmark", "bone") else np.clip(rf, 0.7, 0.95)
    elif metal_ok:
        # keep real metal (metallic>0.5) glossy-ish, everything else >= 0.6
        mm = m.astype(np.float32) / 255.0 > 0.5
        rf = np.where(mm, np.clip(rf, 0.3, 1.0), np.clip(rf, 0.6, 1.0))
    else:
        rf = np.clip(rf, 0.6, 1.0)
    r = (rf * 255).astype(np.uint8)
    packed = np.stack([np.full_like(m, 255), r, m], axis=-1)
    Image.fromarray(packed).save(dst)
    return dst


def run_preview(glb, outdir, tag, pose=None, views=4, res=(360, 480), samples=24):
    cfgp = f"{outdir}/{tag}_cfg.json"
    jwrite(cfgp, {"glb": glb, "outdir": outdir, "views": views, "res": list(res), "samples": samples,
                  "tag": tag, "pose": pose})
    sh(f"blender -b -noaudio -P /opt/nt_blender/render_preview.py -- {cfgp}")
    return [f"{outdir}/{tag}_{i}.png" for i in range(views)]


def sheet(paths, dst, label=None):
    from PIL import Image, ImageDraw
    ims = [Image.open(p).convert("RGB") for p in paths]
    w, h = ims[0].size
    out = Image.new("RGB", (w * len(ims), h))
    for i, im in enumerate(ims):
        out.paste(im, (i * w, 0))
    if label:
        ImageDraw.Draw(out).text((6, 4), label, fill=(255, 255, 255))
    out.save(dst)


@app.function(image=blender_image, volumes=VOLS, timeout=1800, cpu=CORES, memory=MEM * 1024)
def finish_asset(job: dict, force: bool = False):
    t0 = time.time()
    tm = Timer()
    aid = job["id"]
    mesh_dir = f"/out/{aid}/mesh"
    fin = f"/out/{aid}/final"
    out_vol.reload()
    sha = ref_sha(f"/out/{aid}/concept")
    if (jread(f"{mesh_dir}/done.json") or {}).get("ref_sha") != sha:
        raise RuntimeError(f"{aid}: mesh is older than the current reference/concept; run the mesh stage first")
    if not force and os.path.exists(f"{fin}/meta.json") and jread(f"{fin}/meta.json")["source"].get("ref_sha") == sha:
        return {"id": aid, "skipped": True, "cost_usd": 0.0}
    work = f"/tmp/work_{aid}"
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    timings = {}

    obj = f"{mesh_dir}/textured.obj"
    albedo = (glob.glob(f"{mesh_dir}/textured.jpg") + glob.glob(f"{mesh_dir}/textured.png"))[0]
    normal = (glob.glob(f"{mesh_dir}/*_normal.*") or [None])[0]
    ov = job.get("overrides", {})
    if ov.get("delight"):   # remove baked shading blotches from the Paint albedo (textures only, geometry untouched)
        from .delight import delight_albedo
        dl = f"{work}/albedo_delit.png"
        timings["delight"] = delight_albedo(albedo, dl, **(ov["delight"] if isinstance(ov["delight"], dict) else {}))
        albedo = dl
    mr = pack_mr(mesh_dir, f"{work}/mr_packed.png", job.get("category", ""))
    hero = job.get("category", "") in HERO_CATS
    budgets = sorted(job["tri_budget"], reverse=True)
    if hero:
        budgets = [max(b, f) for b, f in zip(budgets + HERO_TRIS[len(budgets):], HERO_TRIS)]
    res = 2048 if hero else min(int(job.get("texture_res", 1024)), 1024)
    hi_obj = f"{mesh_dir}/shape.obj"
    cfg = {
        "hi_obj": hi_obj if os.path.exists(hi_obj) else None, "bake_res": res,
        "id": aid, "obj": obj, "albedo": albedo, "mr": mr, "normal": normal, "outdir": f"{work}/lods",
        "height_m": job["real_world_height_m"], "tri_budget": budgets,
        "up_axis": ov.get("up_axis", "Y"), "yaw_deg": ov.get("yaw_deg", DEFAULT_YAW_DEG), "pivot": ov.get("pivot", "feet"),
        "rig": ({"type": job.get("rig_type") or "humanoid", "animations": job.get("animations", [])}
                if job.get("needs_rig") else None),
    }
    jwrite(f"{work}/cfg.json", cfg)
    sh(f"blender -b -noaudio -P /opt/nt_blender/cleanup.py -- {work}/cfg.json")
    timings["cleanup_s"] = tm.lap()
    cstats = jread(f"{work}/lods/cleanup_stats.json")

    # ---- optimize: resize -> ETC1S (albedo/MR) / UASTC (normal) -> meshopt
    os.makedirs(fin, exist_ok=True)
    for ent in cstats["lods"]:
        i = ent["lod"]
        src = f"{work}/lods/lod{i}.glb"
        # lower LODs get smaller textures: lod0=res, lod1=res/2, lod2+=res/4 (min 256)
        r = max(256, res >> min(i, 2))
        a, b = f"{work}/a.glb", f"{work}/b.glb"
        sh(f"gltf-transform dedup {src} {a}")
        sh(f"gltf-transform prune {a} {b}")
        sh(f"gltf-transform resize {b} {a} --width {r} --height {r}")
        # ORM (rough/metal/AO) is smooth data: ETC1S is fine. Albedo + normal need UASTC (ETC1S is blotchy on both).
        sh(f"gltf-transform etc1s {a} {b} --quality 200 --slots '{{metallicRoughness,occlusion}}Texture'")
        sh(f"gltf-transform uastc {b} {a} --level 2 --zstd 18 --slots '{{baseColor,normal,emissive}}Texture'")
        b, a = a, b
        sh(f"gltf-transform meshopt {b} {fin}/{aid}_lod{i}.glb --level high")
        ent["final"] = glb_info(f"{fin}/{aid}_lod{i}.glb")
    timings["optimize_s"] = tm.lap()

    # ---- previews (Cycles CPU) of the uncompressed lod0 + rig check
    shutil.rmtree(f"{work}/prev", ignore_errors=True)
    paths = run_preview(f"{work}/lods/lod0.glb", f"{work}/prev", "t")
    sheet(paths, f"{fin}/preview.png", f"{aid} lod0 {cstats['lods'][0]['tris']} tris  (view0 = front, -Z forward)")
    for i, p in enumerate(paths):
        shutil.copy(p, f"{fin}/preview_view{i}.png")
    if cstats.get("rigged"):
        try:
            w = run_preview(f"{work}/lods/lod0.glb", f"{work}/prev", "walk", pose={"action": "walk", "frame": 9}, views=2)
            sheet(w, f"{fin}/rig_check_walk.png", "walk frame 9")
        except Exception as ex:
            cstats["notes"].append(f"rig check render failed: {ex}")
    timings["preview_s"] = tm.lap()

    # ---- concept + meta
    cdir = f"/out/{aid}/concept"
    pk = (jread(f"{cdir}/pick.json") or jread(f"{cdir}/pick_auto.json") or {"k": 0})["k"]
    shutil.copy(f"{cdir}/v{pk}.png", f"{fin}/concept.png")
    mdone = jread(f"{mesh_dir}/done.json", {})
    cmeta = jread(f"{cdir}/concept_meta.json", {})
    total = time.time() - t0
    meta = {
        "id": aid,
        "lods": [{"lod": e["lod"], "tri_budget": e["budget"], "tris": e["final"]["tris"],
                  "textures": e["final"]["textures"], "bytes": e["final"]["bytes"],
                  "rigged": e["rigged"], "animations": e["final"]["animations"]} for e in cstats["lods"]],
        "real_world_height_m": job["real_world_height_m"],
        "bbox_m": cstats.get("bbox_m"),
        "rigged": cstats.get("rigged", False),
        "rig_notes": cstats.get("notes", []),
        "source": {"concept_model": cmeta.get("model"), "concept_seed": cmeta.get("seed"),
                   "concept_variant": pk, "ref_sha": sha, "image_to_3d": "Hunyuan3D-2.1 (shape DiT + PaintPBR)",
                   "cleanup": "Blender 4.5.17", "optimize": "gltf-transform 4.5.1 (meshopt + KTX2 UASTC albedo/normal, ETC1S ORM); normal+AO baked from Hunyuan shape mesh (Blender Cycles)"},
        "seed": mdone.get("seed"),
        "compression": "EXT_meshopt_compression + KHR_texture_basisu (needs MeshoptDecoder + KTX2Loader)",
        "timings_s": {**timings, "mesh_shape_s": mdone.get("shape_s"), "mesh_paint_s": mdone.get("paint_s")},
        "cost_usd_est": {"finish_cpu": round(cpu_cost(CORES, MEM, total), 4)},
        "convention": "+Y up, asset front faces -Z, meters, origin at base/feet",
    }
    jwrite(f"{fin}/meta.json", meta)
    out_vol.commit()
    return {"id": aid, "billed_s_est": total, "cost_usd": cpu_cost(CORES, MEM, total), "timings": timings,
            "rigged": meta["rigged"], "notes": meta["rig_notes"]}
