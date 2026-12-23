"""系统环境、硬件能力（CPU / CUDA GPU / 内存）与 Eclipse SUMO 自动探测配置模块。

严格遵循真实性原则：无法获取的硬件指标返回 None，绝不编造虚假数值。
"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
from pathlib import Path
from typing import Any

import psutil

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = PROJECT_ROOT / "data"
MAPS_DIR = DATA_DIR / "maps"
PROJECTS_DIR = DATA_DIR / "projects"
MODELS_DIR = DATA_DIR / "models"
DB_PATH = Path(os.environ.get("TF_DB_PATH", str(DATA_DIR / "trafficflow.db")))

for _d in (DATA_DIR, MAPS_DIR, PROJECTS_DIR, MODELS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def detect_sumo() -> dict[str, Any]:
    """探测系统中的 Eclipse SUMO 可执行程序与 SUMO_HOME 路径。"""
    sumo_bin = shutil.which("sumo")
    netconvert_bin = shutil.which("netconvert")
    sumo_home = os.environ.get("SUMO_HOME", "")

    if not sumo_home:
        for candidate in ("/usr/share/sumo", "C:\\Program Files (x86)\\Eclipse\\Sumo", "C:\\Program Files\\Eclipse\\Sumo"):
            if os.path.isdir(candidate):
                sumo_home = candidate
                os.environ["SUMO_HOME"] = candidate
                break

    version_str: str | None = None
    if sumo_bin:
        try:
            proc = subprocess.run(
                [sumo_bin, "--version"],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            first_line = (proc.stdout or proc.stderr or "").strip().splitlines()
            if first_line:
                version_str = first_line[0].strip()
        except Exception:
            version_str = None

    return {
        "available": bool(sumo_bin and netconvert_bin),
        "sumo_binary": sumo_bin,
        "netconvert_binary": netconvert_bin,
        "sumo_home": sumo_home or None,
        "version": version_str,
    }


def detect_gpu_and_system() -> dict[str, Any]:
    """真实采样 CPU、内存及 NVIDIA GPU / CUDA 状态（无 GPU 时返回 None）。"""
    cuda_available = False
    gpu_name: str | None = None
    gpu_util_percent: float | None = None
    gpu_mem_used_mb: float | None = None
    gpu_mem_total_mb: float | None = None

    try:
        import torch

        cuda_available = bool(torch.cuda.is_available())
        if cuda_available:
            gpu_name = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            gpu_mem_total_mb = round(props.total_memory / (1024 * 1024), 1)
            gpu_mem_used_mb = round(torch.cuda.memory_allocated(0) / (1024 * 1024), 1)
    except Exception:
        pass

    # 若系统有 nvidia-smi，采集实时 GPU 利用率与总显存占用
    nvidia_smi = shutil.which("nvidia-smi")
    if nvidia_smi:
        try:
            proc = subprocess.run(
                [
                    nvidia_smi,
                    "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=2,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                parts = [p.strip() for p in proc.stdout.strip().splitlines()[0].split(",")]
                if len(parts) >= 4:
                    gpu_name = gpu_name or parts[0]
                    gpu_util_percent = float(parts[1])
                    gpu_mem_used_mb = float(parts[2])
                    gpu_mem_total_mb = float(parts[3])
        except Exception:
            pass

    vm = psutil.virtual_memory()
    cpu_percent = psutil.cpu_percent(interval=None)

    return {
        "os": f"{platform.system()} {platform.release()}",
        "python_version": platform.python_version(),
        "cpu_cores": psutil.cpu_count(logical=True) or 1,
        "cpu_percent": round(cpu_percent, 1),
        "ram_used_gb": round((vm.total - vm.available) / (1024**3), 2),
        "ram_total_gb": round(vm.total / (1024**3), 2),
        "ram_percent": round(vm.percent, 1),
        "cuda_available": cuda_available,
        "gpu_name": gpu_name,
        "gpu_util_percent": gpu_util_percent,
        "gpu_mem_used_mb": gpu_mem_used_mb,
        "gpu_mem_total_mb": gpu_mem_total_mb,
    }
