"""Modal app noontide-stones (Volume noontide-stones), CPU only:  modal run --detach tools/stones/modal_stones.py --tag r1 [--only stones,cairn,fallen]
then: modal volume get noontide-stones <tag>/<set> <dir>. Same image layers as tools/props/modal_props.py (cached)."""
import os
import subprocess
import time

import modal

app = modal.App("noontide-stones")
vol = modal.Volume.from_name("noontide-stones", create_if_missing=True)
HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER, KTX = "4.5.17", "4.4.2"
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
        "/opt/blender/4.5/python/bin/python3.11 -m ensurepip && /opt/blender/4.5/python/bin/python3.11 -m pip install -q pillow",
    )
)
CORES, MEM = 8.0, 12288


@app.function(image=image, cpu=CORES, memory=MEM, timeout=900, volumes={"/out": vol}, max_containers=4, retries=0)
def build(tag: str, script: str, only: str):
    t0 = time.time()
    out = f"/out/{tag}/{only}"
    os.makedirs(out, exist_ok=True)
    open("/tmp/build.py", "w").write(script)
    try:
        r = subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/tmp/build.py", "--", out, only],
                           capture_output=True, text=True, timeout=840)
        for ln in (r.stdout + r.stderr).splitlines():
            if any(k in ln for k in ("DONE", "Traceback", "Error:", 'File "')):
                print(ln[:400])
        if r.returncode:
            print((r.stdout + r.stderr)[-3000:])
            raise RuntimeError("blender failed")
    finally:
        vol.commit()
    dt = time.time() - t0
    print(f"TOTAL {only} {dt:.0f}s  ~${dt * (CORES * 0.0473 + MEM / 1024 * 0.008) / 3600:.3f}")


@app.local_entrypoint()
def main(tag: str = "r1", only: str = "stones,cairn,fallen"):
    script = open(os.path.join(HERE, "build_stones.py")).read()
    list(build.starmap([(tag, script, o) for o in only.split(",")]))
