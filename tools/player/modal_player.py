"""Modal app for the Surveyor rebuild (app noontide-player, Volume noontide-player).
  .venv/bin/modal run tools/player/modal_player.py::concepts
  .venv/bin/modal run tools/player/modal_player.py::build --tag r1 [--what arms|body|all] [--res 2048]
  .venv/bin/modal volume get noontide-player r1 <local dir>
Weights for the concept model are read from the existing noontide-weights volume. Touches nothing outside noontide-*."""
import os
import subprocess
import time

import modal

app = modal.App("noontide-player")
vol = modal.Volume.from_name("noontide-player", create_if_missing=True)
weights = modal.Volume.from_name("noontide-weights", create_if_missing=True)
HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
ENV = {"HF_HOME": "/cache/hf", "HF_HUB_CACHE": "/cache/hf/hub", "PYTHONUNBUFFERED": "1"}

# same recipes as modal/nt/common.py (image layers are shared / cached)
concept_image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.8.0", "torchvision==0.23.0", "diffusers==0.36.0", "transformers==4.57.3", "accelerate==1.10.1",
                 "safetensors", "sentencepiece", "pillow", "numpy", "huggingface_hub[hf_xet]==0.34.4")
    .env(ENV)
)
# same recipe as tools/gun/modal_gun.py so the layers are reused
BLENDER_VERSION, KTX_VERSION, GLTF_TRANSFORM_VERSION = "4.5.17", "4.4.2", "4.5.1"
ENV2 = {"HF_HOME": "/cache/hf", "HF_HUB_CACHE": "/cache/hf/hub", "U2NET_HOME": "/cache/u2net", "PYTHONUNBUFFERED": "1"}
blender_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("wget", "xz-utils", "curl", "ca-certificates", "libxi6", "libxrender1", "libxkbcommon0",
                 "libsm6", "libgl1", "libxxf86vm1", "libxfixes3", "libegl1", "libglib2.0-0", "libgomp1",
                 "libxext6", "libx11-6", "gnupg")
    .run_commands(
        f"wget -q https://download.blender.org/release/Blender4.5/blender-{BLENDER_VERSION}-linux-x64.tar.xz -O /tmp/b.tar.xz"
        f" && tar -xf /tmp/b.tar.xz -C /opt && mv /opt/blender-{BLENDER_VERSION}-linux-x64 /opt/blender && rm /tmp/b.tar.xz",
        "ln -s /opt/blender/blender /usr/local/bin/blender",
        "curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs",
        f"npm install -g @gltf-transform/cli@{GLTF_TRANSFORM_VERSION}",
        f"wget -q https://github.com/KhronosGroup/KTX-Software/releases/download/v{KTX_VERSION}/KTX-Software-{KTX_VERSION}-Linux-x86_64.deb -O /tmp/ktx.deb"
        " && apt-get install -y /tmp/ktx.deb && rm /tmp/ktx.deb",
    )
    .pip_install("numpy", "pillow", "scipy", "opencv-python-headless")
    .env(ENV2)
    .add_local_dir(HERE, "/opt/tools/player", ignore=["__pycache__/**", "work/**"])
    .add_local_dir(os.path.join(TOOLS, "rig", "ubc"), "/opt/tools/rig/ubc")
    .add_local_file(os.path.join(TOOLS, "rig", "out", "ual.glb"), "/opt/tools/rig/out/ual.glb")
)


@app.function(image=concept_image, gpu="L40S", volumes={"/cache": weights, "/out": vol}, timeout=600, scaledown_window=2, max_containers=1)
def gen(prompts: list, seed: int):
    import torch
    from diffusers import ZImagePipeline
    t0 = time.time()
    pipe = ZImagePipeline.from_pretrained("Tongyi-MAI/Z-Image-Turbo", torch_dtype=torch.bfloat16, low_cpu_mem_usage=False).to("cuda")
    os.makedirs("/out/concept", exist_ok=True)
    import io
    out = []
    for k, p in enumerate(prompts):
        img = pipe(prompt=p, height=1024, width=1024, num_inference_steps=9, guidance_scale=0.0,
                   generator=torch.Generator("cuda").manual_seed(seed + k)).images[0]
        img.save(f"/out/concept/c{k}.png")
        b = io.BytesIO(); img.save(b, "PNG"); out.append(b.getvalue())
    vol.commit()
    dt = time.time() - t0
    print(f"concepts {dt:.0f}s ~${dt * (1.99 + 4 * 0.047) / 3600:.3f}")
    return out


BASE = ("original stylized 3D game hero, a lean cocky young man, messy layered chunky black hair falling over the eyes with neon lime green inner strands "
        "at the neck and one thin lime streak on top, large glowing lime green eyes, slight smirk, black high-collar techwear bomber jacket with matte and glossy "
        "panels, ribbed cuffs, zippers, tiny lime light dots along seams, black gloves with neon lime piping down every finger and bright lime palm panels, wrist "
        "strap with small zip, small glowing cat head emblem on the back of each glove and on the jacket back, slim charcoal cargo trousers, chunky black boots "
        "with lime soles, a slim map tube slung across the back, a small brass compass on the belt, only near-black and charcoal with one accent colour neon lime, "
        "crisp bevelled cel-friendly shapes, ")
TAIL = "plain flat light grey studio background, clean stylized game character model render, soft even lighting, no text"
VARS = ["character turnaround sheet, front view, side view and back view, full body, ",
        "character turnaround sheet, front view, side view and back view, full body, hero shooter style, ",
        "full body front three-quarter view, confident stance, holding a small white charcoal and pink sci-fi pistol, ",
        "full body back view, jacket back with glowing cat emblem, map tube, ",
        "close-up sheet of the gloves, back of hand and lime palm, sleeves with ribbed cuffs, ",
        "first person view of two gloved hands and jacket sleeves holding a small white and pink sci-fi pistol, ",
        "head and shoulders portrait, front view, ", "full body front view, A-pose model sheet, "]


@app.local_entrypoint()
def concepts(outdir: str = "/tmp/claude-1003/s/767786048805/scratchpad/char/concept", seed: int = 7100):
    t0 = time.time()
    os.makedirs(outdir, exist_ok=True)
    for k, b in enumerate(gen.remote([BASE + v + TAIL for v in VARS], seed)):
        open(f"{outdir}/c{k}.png", "wb").write(b)
    print(f"wall {time.time() - t0:.0f}s")


# $/s: T4 0.54/h + 4 cores + 12 GiB
RATE = (0.54 + 4 * 0.0473 + 12 * 0.008) / 3600


def run(cmd, log):
    r = subprocess.run(cmd, capture_output=True, text=True)
    open(log, "a").write(r.stdout + r.stderr)
    keep = ("TRIS", "BBOX", "device", "Traceback", "Error", "DONE", "WARN", "CHECK", "SPLICE", 'File "')
    for ln in (r.stdout + r.stderr).splitlines():
        if any(k in ln for k in keep):
            print(ln[:300])
    if r.returncode:
        print((r.stdout + r.stderr)[-4000:])
        raise RuntimeError(f"{cmd[0]} exit {r.returncode}")


@app.function(image=blender_image, gpu="T4", cpu=4, memory=12288, timeout=900, volumes={"/out": vol}, scaledown_window=2, max_containers=1)
def job(tag: str, scripts: list):
    t0 = time.time()
    out = f"/out/{tag}"
    os.makedirs(out, exist_ok=True)
    try:
        for s in scripts:
            run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", f"/opt/tools/player/{s[0]}", "--", out, *s[1:]],
                out + "/log.txt")
            if s[0].startswith("build_") and s[1] == "full":
                k = s[0][6:-3]
                run(["gltf-transform", "uastc", f"{out}/{k}_raw.glb", f"{out}/{k}.glb", "--level", "2", "--rdo", "--rdo-lambda", "1.0",
                     "--zstd", "18"], out + "/log.txt")
                if k == "body":      # cut the old head out of the compressed glb and put the new one in
                    run(["python3", "/opt/tools/player/build_head.py", "splice", f"{out}/body.glb", f"{out}/head_raw.glb", f"{out}/body.glb"], out + "/log.txt")
    finally:
        vol.commit()
    dt = time.time() - t0
    print(f"TOTAL {dt:.0f}s ~${dt * RATE:.3f} (excl. cold start)")


@app.local_entrypoint()
def build(tag: str = "r1", what: str = "all", mode: str = "full", views: str = "all", samples: int = 32):
    scripts = []
    if what in ("arms", "all"):
        scripts += [("build_arms.py", mode), ("render_player.py", "arms", views, str(samples))]
    if what in ("body", "all"):
        scripts += [("build_body.py", mode), ("render_player.py", "body", views, str(samples))]
    t0 = time.time()
    job.remote(tag, scripts)
    print(f"wall {time.time() - t0:.0f}s")
