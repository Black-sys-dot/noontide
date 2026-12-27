"""The game's GLB on Modal (CPU only).  modal run tools/wife/modal_export.py
-> public/assets/noonwife_v2/noonwife_v2_lod0.glb (all LODs inside)"""
import os, subprocess, sys, time
import modal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from modal_wife import image as base

app = modal.App("noontide-wife-export")
image = base.add_local_python_source("modal_wife")


@app.function(image=image, cpu=4, memory=8192, timeout=600, scaledown_window=2, max_containers=1)
def job():
    import shutil
    t0 = time.time()
    shutil.copytree("/opt/wife", "/tmp/w"); shutil.copy("/opt/chains/wifeChains.mjs", "/tmp/w/")
    out = "/tmp/out"; os.makedirs(out)

    def run(cmd, limit=300):
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=limit)
        for ln in p.stdout.splitlines():
            if any(k in ln for k in ("TRIS", "CHECK", "DONE")):
                print(ln[:200])
        if p.returncode:
            print(p.stdout[-3000:]); raise RuntimeError(f"{cmd[0]} {p.returncode}")
    run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P", "/tmp/w/export.py", "--", out])
    g = lambda *a: run(["gltf-transform", *a])
    g("resample", f"{out}/raw.glb", f"{out}/a.glb")
    g("uastc", f"{out}/a.glb", f"{out}/b.glb", "--slots", "normalTexture", "--level", "2", "--rdo", "--rdo-lambda", "1.5", "--zstd", "18")
    g("etc1s", f"{out}/b.glb", f"{out}/c.glb", "--slots", "baseColorTexture", "--quality", "230")
    g("meshopt", f"{out}/c.glb", f"{out}/d.glb", "--level", "medium")
    data = open(f"{out}/d.glb", "rb").read()
    dt = time.time() - t0
    print(f"CHECK glb {len(data)} bytes; TOTAL {dt:.0f}s ~${dt * (4 * 0.0473 + 8 * 0.008) / 3600:.3f}")
    return data


@app.local_entrypoint()
def main():
    d = os.path.join(ROOT, "public", "assets", "noonwife_v2"); os.makedirs(d, exist_ok=True)
    data = job.remote()
    open(os.path.join(d, "noonwife_v2_lod0.glb"), "wb").write(data)
    print(f"wrote {len(data)} bytes")
