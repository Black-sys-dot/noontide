"""Modal app for the camp fire / cache props: unpack textures and run build_props.py (Cycles bakes) on a T4.
  node tools/props/unpack_satchel.mjs <in>   (then copy bark.png, rock.png, rock_h.png into <in>)
  .venv/bin/modal run tools/props/modal_props.py --tag r1 --in-dir <in>
  .venv/bin/modal volume get noontide-props r1 <local dir>
Own app and Volume (noontide-props); touches nothing else."""
import os
import subprocess
import time

import modal

app = modal.App("noontide-props")
vol = modal.Volume.from_name("noontide-props", create_if_missing=True)
HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER, KTX = "4.5.17", "4.4.2"
# first layers match tools/gun/modal_gun.py so they come from the cache
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("wget", "xz-utils", "curl", "ca-certificates", "libxi6", "libxrender1", "libxkbcommon0",
                 "libsm6", "libgl1", "libxxf86vm1", "libxfixes3", "libegl1", "libglib2.0-0", "libgomp1",
                 "libxext6", "libx11-6", "gnupg")
    .run_commands(
        f"wget -q https://download.blender.org/release/Blender4.5/blender-{BLENDER}-linux-x64.tar.xz -O /tmp/b.tar.xz"
        f" && tar -xf /tmp/b.tar.xz -C /opt && mv /opt/blender-{BLENDER}-linux-x64 /opt/blender && rm /tmp/b.tar.xz",
        "ln -s /opt/blender/blender /usr/local/bin/blender",
    )
    .apt_install("fonts-ebgaramond", "fonts-dejavu-core")
    .run_commands(
        f"wget -q https://github.com/KhronosGroup/KTX-Software/releases/download/v{KTX}/KTX-Software-{KTX}-Linux-x86_64.deb -O /tmp/ktx.deb"
        " && apt-get install -y /tmp/ktx.deb && rm /tmp/ktx.deb",
        # Blender's bundled Python needs numpy (shipped) and Pillow
        "/opt/blender/4.5/python/bin/python3.11 -m ensurepip && /opt/blender/4.5/python/bin/python3.11 -m pip install -q pillow",
    )
)
RATE = (0.59 + 4 * 0.0473 + 12 * 0.008) / 3600  # $/s: T4 + 4 cores + 12 GiB


@app.function(image=image, gpu="T4", cpu=4, memory=12288, timeout=600, volumes={"/out": vol}, max_containers=1, retries=0)
def build(tag: str, files: dict, script: str, res: int, only: str):
    t0 = time.time()
    work, out = "/tmp/w", f"/out/{tag}"
    os.makedirs(work, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    for name, data in files.items():
        open(f"{work}/{name}", "wb").write(data)
    for k in ("albedo", "normal", "orm"):
        if f"satchel_{k}.ktx2" in files:
            r = subprocess.run(["ktx", "extract", "--transcode", "rgba8", f"{work}/satchel_{k}.ktx2", f"{work}/satchel_{k}.png"],
                               capture_output=True, text=True)
            if r.returncode:
                print(r.stderr[-800:])
                raise RuntimeError("ktx extract")
    open(f"{work}/build.py", "w").write(script)
    try:
        r = subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", f"{work}/build.py", "--",
                            work, out, str(res), only], capture_output=True, text=True, timeout=540)
        for ln in (r.stdout + r.stderr).splitlines():
            if any(k in ln for k in ("TRIS", "device", "Traceback", "Error", "DONE", 'File "', "metal share")):
                print(ln[:300])
        if r.returncode:
            print((r.stdout + r.stderr)[-3500:])
            raise RuntimeError("blender failed")
    finally:
        vol.commit()
    dt = time.time() - t0
    print(f"TOTAL {dt:.0f}s  ~${dt * RATE:.3f} (excl. cold start)")


@app.local_entrypoint()
def main(in_dir: str, tag: str = "r1", res: int = 1024, only: str = "camp,satchel,tin,page"):
    files = {f: open(os.path.join(in_dir, f), "rb").read() for f in os.listdir(in_dir)}
    script = open(os.path.join(HERE, "build_props.py")).read()
    t0 = time.time()
    build.remote(tag, files, script, res, only)
    print(f"wall {time.time() - t0:.0f}s")
