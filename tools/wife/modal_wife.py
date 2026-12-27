"""Noonwife build and films on Modal (app noontide-wife, Volume noontide-wife).
  modal run tools/wife/modal_wife.py --tag r1 [--mode stills|all]
  modal volume get noontide-wife r1 <local dir>"""
import os, subprocess, time
import modal

app = modal.App("noontide-wife")
vol = modal.Volume.from_name("noontide-wife", create_if_missing=True)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BV, KTX, GT = "4.5.17", "4.4.2", "4.5.1"
# the first layers are the recipe of tools/player/modal_player.py, so they are cached
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("wget", "xz-utils", "curl", "ca-certificates", "libxi6", "libxrender1", "libxkbcommon0",
                 "libsm6", "libgl1", "libxxf86vm1", "libxfixes3", "libegl1", "libglib2.0-0", "libgomp1",
                 "libxext6", "libx11-6", "gnupg")
    .run_commands(
        f"wget -q https://download.blender.org/release/Blender4.5/blender-{BV}-linux-x64.tar.xz -O /tmp/b.tar.xz"
        f" && tar -xf /tmp/b.tar.xz -C /opt && mv /opt/blender-{BV}-linux-x64 /opt/blender && rm /tmp/b.tar.xz",
        "ln -s /opt/blender/blender /usr/local/bin/blender",
        "curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs",
        f"npm install -g @gltf-transform/cli@{GT}",
        f"wget -q https://github.com/KhronosGroup/KTX-Software/releases/download/v{KTX}/KTX-Software-{KTX}-Linux-x86_64.deb -O /tmp/ktx.deb"
        " && apt-get install -y /tmp/ktx.deb && rm /tmp/ktx.deb",
    )
    .pip_install("numpy", "pillow", "scipy", "opencv-python-headless")
    .apt_install("ffmpeg")
    .env({"PYTHONUNBUFFERED": "1", "NVIDIA_DRIVER_CAPABILITIES": "all"})
    .add_local_dir(HERE, "/opt/wife", ignore=["__pycache__/**"])
    .add_local_file(os.path.join(ROOT, "tools", "player", "realhand.py"), "/opt/wife/hand/realhand.py")
    .add_local_dir(os.path.join(ROOT, "tools", "player", "hands"), "/opt/wife/hand/hands")
    .add_local_file(os.path.join(ROOT, "src", "monsters", "wifeChains.js"), "/opt/chains/wifeChains.mjs")
)


@app.function(image=image, gpu="T4", cpu=4, memory=16384, timeout=1700, volumes={"/out": vol}, scaledown_window=2, max_containers=1)
def job(tag: str, mode: str):
    import shutil
    t0 = time.time()
    shutil.copytree("/opt/wife", "/tmp/w"); shutil.copy("/opt/chains/wifeChains.mjs", "/tmp/w/")
    out = f"/out/{tag}"
    shutil.rmtree(out, ignore_errors=True); os.makedirs(out + "/stills")
    def run(cmd, limit):
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        tail = []
        for ln in p.stdout:
            tail = (tail + [ln])[-60:]
            if any(k in ln for k in ("TRIS", "CHECK", "DONE", "device ", "Traceback", "Error", 'File "', "WARN")):
                print(ln.rstrip()[:300], flush=True)
        if p.wait(timeout=limit):
            print("".join(tail)[-4000:]); raise RuntimeError(f"{cmd[0]} exit {p.returncode}")
    try:
        run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/tmp/w/run.py", "--", out, mode], 1600)
        if os.path.exists("/tmp/w/ref/N5.png"):  # the concept picture is not in the repo
            run(["python3", "/tmp/w/sheets.py", out, "/tmp/w/ref/N5.png"], 300)
        shutil.rmtree(out + "/film", ignore_errors=True)
    finally:
        vol.commit()
    dt = time.time() - t0
    print(f"TOTAL {dt:.0f}s ~${dt * (0.54 + 4 * 0.0473 + 16 * 0.008) / 3600:.3f} (excl. cold start)")


@app.local_entrypoint()
def main(tag: str = "r1", mode: str = "stills"):
    t0 = time.time(); job.remote(tag, mode); print(f"wall {time.time() - t0:.0f}s")
