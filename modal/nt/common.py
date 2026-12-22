"""Shared Modal app, volumes, images, price table and helpers."""
import json
import os
import time

import modal

APP_NAME = "noontide-assets"
app = modal.App(APP_NAME)

weights_vol = modal.Volume.from_name("noontide-weights", create_if_missing=True)
out_vol = modal.Volume.from_name("noontide-assets-out", create_if_missing=True)
VOLS = {"/cache": weights_vol, "/out": out_vol}

# $/hour from `modal billing rates` (Dec 2026). CPU is $0.0473/core/h, mem $0.008/GiB/h.
GPU_PRICE = {"L40S": 1.99, "A10G": 0.99, "L4": 0.74, "A100-40GB": 2.19, "H100": 4.29, "T4": 0.54}
CPU_CORE_H = 0.0473
MEM_GIB_H = 0.008

# ---- pinned model revisions / versions -------------------------------------------------
HF_REPOS = {
    "zimage_turbo": ("Tongyi-MAI/Z-Image-Turbo", None),          # Apache-2.0
    "zimage_base": ("Tongyi-MAI/Z-Image", None),                  # Apache-2.0
    "hunyuan3d": ("tencent/Hunyuan3D-2.1",
                  ["hunyuan3d-dit-v2-1/*", "hunyuan3d-vae-v2-1/*", "hunyuan3d-paintpbr-v2-1/*"]),
    "dinov2": ("facebook/dinov2-giant", ["*.json", "model.safetensors"]),  # Apache-2.0
}
H3D_COMMIT = "82920d643c0dc2f7bfd7255f45f62d386edfe60c"
BLENDER_VERSION = "4.5.17"
KTX_VERSION = "4.4.2"
GLTF_TRANSFORM_VERSION = "4.5.1"

ENV = {
    "HF_HOME": "/cache/hf",
    "HF_HUB_CACHE": "/cache/hf/hub",
    "U2NET_HOME": "/cache/u2net",
    "PYTHONUNBUFFERED": "1",
}


def gpu_cost(gpu: str, seconds: float) -> float:
    return GPU_PRICE[gpu] * seconds / 3600.0


def cpu_cost(cores: float, mem_gib: float, seconds: float) -> float:
    return (cores * CPU_CORE_H + mem_gib * MEM_GIB_H) * seconds / 3600.0


# ---- images -----------------------------------------------------------------------------
_src = lambda img: img.add_local_python_source("nt")  # noqa: E731

prefetch_image = _src(
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("huggingface_hub[hf_xet]==0.34.4", "rembg==2.0.92", "onnxruntime==1.22.1", "pillow", "numpy")
    .env(ENV)
)

concept_image = _src(
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "torch==2.8.0", "torchvision==0.23.0",
        "diffusers==0.36.0", "transformers==4.57.3", "accelerate==1.10.1",
        "safetensors", "sentencepiece", "pillow", "numpy", "huggingface_hub[hf_xet]==0.34.4",
    )
    .env(ENV)
)

matte_image = _src(
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("rembg==2.0.92", "onnxruntime==1.22.1", "pillow", "numpy", "scipy", "opencv-python-headless")
    .env(ENV)
)

mesh_image = _src(
    modal.Image.from_registry("nvidia/cuda:12.4.1-devel-ubuntu22.04", add_python="3.11")
    .apt_install("git", "build-essential", "clang", "ninja-build", "libgl1", "libglib2.0-0", "libgomp1",
                 "libsm6", "libxext6", "libxrender1", "libegl1", "libglu1-mesa", "wget")
    .pip_install("torch==2.5.1", "torchvision==0.20.1", "torchaudio==2.5.1",
                 index_url="https://download.pytorch.org/whl/cu124")
    .pip_install(
        "ninja==1.11.1.1", "pybind11==2.13.4",
        "transformers==4.46.0", "diffusers==0.30.0", "accelerate==1.1.1", "pytorch-lightning==1.9.5",
        "huggingface-hub==0.30.2", "safetensors==0.4.4", "numpy==1.24.4", "scipy==1.14.1",
        "einops==0.8.0", "pandas==2.2.2", "opencv-python-headless==4.10.0.84", "imageio==2.36.0",
        "scikit-image==0.24.0", "rembg==2.0.65", "onnxruntime==1.16.3", "trimesh==4.4.7",
        "pymeshlab==2023.12.post3", "pygltflib==1.16.3", "xatlas==0.0.9", "omegaconf==2.3.0",
        "pyyaml==6.0.2", "configargparse==1.7", "tqdm==4.66.5", "psutil==6.0.0", "timm",
        "torchdiffeq", "torchmetrics==1.6.0", "pydantic==2.10.6", "tensorboard", "cupy-cuda12x==13.4.1",
        "tomli", "future", "lmdb", "addict", "yapf",
    )
    .run_commands(
        # basicsr 1.4.2 needs build w/o isolation and imports a removed torchvision module
        "pip install wheel \"setuptools<70\" && pip install --no-build-isolation basicsr==1.4.2 realesrgan==0.3.0",
        "sed -i 's/from torchvision.transforms.functional_tensor import rgb_to_grayscale/from torchvision.transforms.functional import rgb_to_grayscale/' "
        "$(python -c \"import sysconfig;print(sysconfig.get_paths()['purelib'])\")/basicsr/data/degradations.py",
        f"git clone https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1.git /opt/h3d && cd /opt/h3d && git checkout {H3D_COMMIT}",
    )
    .env({"TORCH_CUDA_ARCH_LIST": "8.0;8.6;8.9;9.0", "CUDA_HOME": "/usr/local/cuda", "FORCE_CUDA": "1"})
    .run_commands(
        "cd /opt/h3d/hy3dpaint/custom_rasterizer && pip install --no-build-isolation .",
        "cd /opt/h3d/hy3dpaint/DifferentiableRenderer && bash compile_mesh_painter.sh",
        "mkdir -p /opt/h3d/hy3dpaint/ckpt && wget -q -O /opt/h3d/hy3dpaint/ckpt/RealESRGAN_x4plus.pth "
        "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth",
    )
    .run_commands("pip install open3d==0.18.0 numpy==1.24.4 scipy==1.14.1 pillow")
    .env(ENV)
)

blender_image = _src(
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
    .add_local_dir(os.path.join(os.path.dirname(__file__), "blender"), "/opt/nt_blender")
)


# ---- small helpers ----------------------------------------------------------------------
def jwrite(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(obj, f, indent=2)


def jread(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return default


REF_K = 90  # concept variant index reserved for a user reference image (never collides with generated v0..vN)


def active_ref(concept_dir):
    """source.json of the reference image if it is the picked concept, else None (generated concept)."""
    if (jread(f"{concept_dir}/pick.json") or {}).get("k") != REF_K:
        return None
    src = jread(f"{concept_dir}/source.json")
    return src if src and src.get("type") == "reference" else None


def ref_sha(concept_dir):
    return (active_ref(concept_dir) or {}).get("sha")


class Timer:
    def __init__(self):
        self.t0 = time.time()

    def lap(self):
        t = time.time()
        d = t - self.t0
        self.t0 = t
        return d
