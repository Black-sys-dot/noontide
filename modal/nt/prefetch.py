"""CPU-only weight prefetch into the weights Volume (so GPU containers never pay for downloads)."""
import os

from .common import HF_REPOS, VOLS, app, prefetch_image, weights_vol


@app.function(image=prefetch_image, volumes={"/cache": weights_vol}, timeout=3600, cpu=4, memory=8192)
def prefetch(which: list):
    from huggingface_hub import snapshot_download
    done = {}
    for key in which:
        if key == "birefnet":
            os.makedirs("/cache/u2net", exist_ok=True)
            from rembg import new_session
            new_session("birefnet-general")
            done[key] = "ok"
            continue
        repo, patterns = HF_REPOS[key]
        p = snapshot_download(repo, allow_patterns=patterns)
        done[key] = p
        weights_vol.commit()
    weights_vol.commit()
    return done
