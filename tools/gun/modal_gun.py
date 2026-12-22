"""Modal app for the Arcflare v2 gun: Cycles bake, KTX2 compression and critique renders.
  .venv/bin/modal run --detach tools/gun/modal_gun.py --tag r1
  .venv/bin/modal volume get noontide-gun r1 <local dir>
Own app and Volume (noontide-gun); touches nothing else."""
import os
import subprocess
import time

import modal

app = modal.App("noontide-gun")
vol = modal.Volume.from_name("noontide-gun", create_if_missing=True)

# same recipe as modal/nt/common.py blender_image (layers are shared/cached)
BLENDER_VERSION, KTX_VERSION, GLTF_TRANSFORM_VERSION = "4.5.17", "4.4.2", "4.5.1"
ENV = {"HF_HOME": "/cache/hf", "HF_HUB_CACHE": "/cache/hf/hub", "U2NET_HOME": "/cache/u2net", "PYTHONUNBUFFERED": "1"}
HERE = os.path.dirname(os.path.abspath(__file__))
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
    .add_local_dir(HERE, "/opt/gun", ignore=["maps/**", "__pycache__/**"])
)

# $/s: T4 0.54/h + 4 cores + 12 GiB
RATE = (0.54 + 4 * 0.0473 + 12 * 0.008) / 3600


def run(cmd, log, env=None):
    print("$", " ".join(cmd))
    r = subprocess.run(cmd, env=env, capture_output=True, text=True)
    open(log, "a").write(r.stdout + r.stderr)
    keep = ("TRIS", "BBOX", "device", "Traceback", "Error", "error", "DONE", "culled", 'File "')
    for ln in (r.stdout + r.stderr).splitlines():
        if any(k in ln for k in keep):
            print(ln[:300])
    if r.returncode:
        print((r.stdout + r.stderr)[-4000:])
        raise RuntimeError(f"{cmd[0]} exit {r.returncode}")


@app.function(image=image, gpu="T4", cpu=4, memory=12288, timeout=900, volumes={"/out": vol}, max_containers=1)
def build(tag: str, mode: str, res: int, views: str, samples: int, v1: bytes):
    t0 = time.time()
    out, work = f"/out/{tag}", "/tmp/w"
    os.makedirs(out, exist_ok=True)
    env = dict(os.environ, GUN_OUT=work + "/out", GUN_WORK=work)
    try:
        run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/opt/gun/build_arcflare_v2.py", "--", mode, str(res)],
            out + "/build.log", env)
        raw = work + ("/out/arcflare_fp_v2.glb" if mode == "full" else "/arcflare_v2_draft.glb")
        if mode == "full":
            run(["gltf-transform", "uastc", raw, out + "/arcflare_fp_v2.glb", "--level", "2", "--rdo", "--rdo-lambda", "1.0",
                 "--zstd", "18"], out + "/build.log")
            for f in ("out/arcflare_fp_v2.json", "albedo.png", "orm.png", "normal.png", "emis.png"):
                subprocess.run(["cp", f"{work}/{f}", out], check=True)
        print("build", round(time.time() - t0), "s")
        run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/opt/gun/render_arcflare_v2.py", "--", raw, out + "/v2",
             views, str(samples)], out + "/render.log")
        if v1:
            open(work + "/v1.glb", "wb").write(v1)
            run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/opt/gun/render_arcflare_v2.py", "--",
                 work + "/v1.glb", out + "/v1", views, str(samples)], out + "/render.log")
    finally:
        vol.commit()
    dt = time.time() - t0
    print(f"TOTAL {dt:.0f}s  ~${dt * RATE:.3f} (excl. cold start)")


@app.local_entrypoint()
def main(tag: str = "r1", mode: str = "full", res: int = 2048, views: str = "hero,side,front,back,player,ads,rear34,muzzle",
         samples: int = 64, with_v1: bool = False):
    v1 = b""
    if with_v1:
        v1 = open(os.path.join(HERE, "..", "..", "public", "assets", "weapons", "arcflare_fp.glb"), "rb").read()
    t0 = time.time()
    build.remote(tag, mode, res, views, samples, v1)
    print(f"wall {time.time() - t0:.0f}s")
