"""NOONTIDE flora on Modal (app noontide-flora, Volume noontide-flora). Renders atlases, builds GLBs, renders previews on CPU containers.
  .venv/bin/modal run --detach tools/flora/modal_flora.py --what atlas,trees,wheat
Outputs are committed to the Volume and copied to public/assets/flora/ (game files) and tools/flora/_out/ (previews)."""
import os
import subprocess
import sys
import time

import modal

BLENDER_VERSION = "4.5.17"   # image recipe: same as modal/nt/common.py (shares its cached layers)
KTX_VERSION = "4.4.2"
GLTF_TRANSFORM_VERSION = "4.5.1"
ENV = {"HF_HOME": "/cache/hf", "HF_HUB_CACHE": "/cache/hf/hub", "U2NET_HOME": "/cache/u2net", "PYTHONUNBUFFERED": "1"}
CORES, MEM = 8.0, 12288

app = modal.App("noontide-flora")
vol = modal.Volume.from_name("noontide-flora", create_if_missing=True)
image = (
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
    .env(ENV)
    .add_local_dir(os.path.dirname(os.path.abspath(__file__)), "/opt/flora", ignore=["_out", "__pycache__"])
)


@app.function(image=image, volumes={"/out": vol}, cpu=CORES, memory=MEM, timeout=1500, retries=0, max_containers=1)
def build(what: str):
    t0 = time.time()
    tex, glb, prev = "/out/tex", "/out/glb", "/out/preview"
    for d in (tex, glb, prev):
        os.makedirs(d, exist_ok=True)
    jobs = []
    for w in what.split(","):
        if w in ("leaf", "bark", "wheatparts"):
            jobs.append(["atlas.py", tex, {"wheatparts": "wheat"}.get(w, w)])
        elif w == "atlas":
            jobs.append(["atlas.py", tex])
        elif w == "trees":
            jobs.append(["trees.py", tex, glb, prev])
        elif w == "wheat":
            jobs.append(["wheat.py", tex, glb, prev])
    for j in jobs:
        s = time.time()
        p = subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "--python", f"/opt/flora/{j[0]}", "--", *j[1:]],
                           capture_output=True, text=True)
        tail = [l for l in (p.stdout + p.stderr).splitlines() if not l.startswith(("Fra:", "Saved:", " Time:"))]
        print("\n".join(l for l in tail if l.startswith("variant") or "rror" in l or "Traceback" in l))
        if p.returncode:
            print("\n".join(tail[-40:]))
            raise RuntimeError(j[0] + " failed")
        print(j[0], f"{time.time() - s:.0f}s", flush=True)
        vol.commit()
    files = {}
    for d, sub in ((tex, "game"), (glb, "game"), (prev, "preview")):
        for f in os.listdir(d):
            with open(f"{d}/{f}", "rb") as fh:
                files[f"{sub}/{f}"] = fh.read()
    sec = time.time() - t0
    cost = (CORES * 0.0473 + MEM / 1024 * 0.008) * sec / 3600
    return files, sec, cost


@app.local_entrypoint()
def main(what: str = "atlas,trees,wheat"):
    files, sec, cost = build.remote(what)
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    dst = {"game": os.path.join(root, "public", "assets", "flora"), "preview": os.path.join(root, "tools", "flora", "_out")}
    for name, data in files.items():
        sub, f = name.split("/", 1)
        os.makedirs(dst[sub], exist_ok=True)
        with open(os.path.join(dst[sub], f), "wb") as fh:
            fh.write(data)
    print(f"RESULT {what}: {sec:.0f}s, est ${cost:.3f}, {len(files)} files")
