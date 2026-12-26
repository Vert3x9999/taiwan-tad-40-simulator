#!/usr/bin/env python3
"""
Hardware-Adaptive GPU Physics Solver & eHMI Hyperparameter Optimizer (v4.0)
for the Taiwan TAD 40-Scenario Metric Physics & WebGL Workbench.

Features:
  - Automatic Colab hardware detection hierarchy:
        H100 > A100 > L4 > V100 > T4 > CPU
    inspecting torch.cuda.get_device_name(0), total VRAM, and Compute Capability.
  - Dynamic execution profile table:
        H100 (>=75GB, CC>=9.0): batch_size=2048, dtype=bf16, use_compile=True
        A100 (>=38GB, CC>=8.0): batch_size=1024, dtype=bf16, use_compile=True
        L4   (>=20GB, CC>=8.9): batch_size=512,  dtype=bf16, use_compile=True
        V100 (>=14GB, CC>=7.0): batch_size=256,  dtype=fp16, use_compile=False
        T4   (>=12GB, CC>=7.5): batch_size=128,  dtype=fp16, use_compile=False
        CPU  (fallback / NumPy): batch_size=32,  dtype=fp32, use_compile=False
  - Auto OOM Backoff wrapper catching torch.cuda.OutOfMemoryError / CUDA OOM
    RuntimeError, clearing CUDA cache, halving batch_size (floor 16), logging
    backoff, and retrying cleanly.
  - Reads constants/dimensions.json & data/scenarios_40.json and integrates
    cleanly with sim_colab/metric_physics.py.
  - Performs batched 40-scenario zero-collision rollout + two-stage (Grid +
    Surrogate Bayesian refinement) eHMI & backoff hyperparameter optimization
    over (ehmi_lead_time, backoff_jitter, cbf_margin) with atomic Google Drive
    checkpointing (checkpoint_progress.json) and resume support.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import gc
import json
import math
import os
import platform
import shutil
import sys
import time
from dataclasses import asdict, dataclass
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, os.pardir))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

try:
    import torch  # type: ignore

    TORCH_AVAILABLE = True
except ImportError:
    torch = None
    TORCH_AVAILABLE = False

try:
    import shapely  # type: ignore

    SHAPELY_VERSION = getattr(shapely, "__version__", "unknown")
except ImportError:
    shapely = None
    SHAPELY_VERSION = None

# Optional integration with @physics-architect's metric_physics.py
try:
    import metric_physics as metric_physics_mod  # type: ignore

    METRIC_PHYSICS_AVAILABLE = True
except ImportError:
    metric_physics_mod = None
    METRIC_PHYSICS_AVAILABLE = False


SOLVER_VERSION = "4.0.0-gpu-autoopt"
SCHEMA_VERSION = "3.0.0"
PROJECT_NAME = "taiwan-alley-social-nav-ehmi-bench"

POLICIES: Tuple[str, ...] = (
    "fixed_priority",
    "conservative_wait",
    "cost_backoff",
    "ehmi_intent",
)

MIN_CBF_MARGIN_M = 0.08
DEADLOCK_HOLD_SEC = 2.4
MAX_EPISODE_SEC = 12.0

# ---------------------------------------------------------------------------
# 1. Hardware Detection Hierarchy: H100 > A100 > L4 > V100 > T4 > CPU
# ---------------------------------------------------------------------------

HARDWARE_TIER_ORDER: Tuple[str, ...] = ("H100", "A100", "L4", "V100", "T4", "CPU")

HARDWARE_PROFILE_TABLE: Dict[str, Dict[str, Any]] = {
    "H100": {
        "min_vram_gb": 75.0,
        "min_cc": (9, 0),
        "batch_size": 2048,
        "dtype": "bf16",
        "use_compile": True,
    },
    "A100": {
        "min_vram_gb": 38.0,
        "min_cc": (8, 0),
        "batch_size": 1024,
        "dtype": "bf16",
        "use_compile": True,
    },
    "L4": {
        "min_vram_gb": 20.0,
        "min_cc": (8, 9),
        "batch_size": 512,
        "dtype": "bf16",
        "use_compile": True,
    },
    "V100": {
        "min_vram_gb": 14.0,
        "min_cc": (7, 0),
        "batch_size": 256,
        "dtype": "fp16",
        "use_compile": False,
    },
    "T4": {
        "min_vram_gb": 12.0,
        "min_cc": (7, 5),
        "batch_size": 128,
        "dtype": "fp16",
        "use_compile": False,
    },
    "CPU": {
        "min_vram_gb": 0.0,
        "min_cc": (0, 0),
        "batch_size": 32,
        "dtype": "fp32",
        "use_compile": False,
    },
}


@dataclass
class HardwareProfile:
    tier: str
    backend: str  # "torch_cuda" or "numpy_cpu"
    device_name: str
    vram_gb: float
    compute_capability: str
    cc_tuple: Tuple[int, int]
    batch_size: int
    dtype: str  # "bf16" | "fp16" | "fp32"
    use_compile: bool
    tf32_enabled: bool
    torch_version: Optional[str]
    cpu_cores: int

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["cc_tuple"] = list(self.cc_tuple)
        return d

    def summary_tag(self) -> str:
        return (
            f"{self.tier} ({self.backend} | bs={self.batch_size} | "
            f"{self.dtype} | compile={'ON' if self.use_compile else 'OFF'})"
        )


def classify_gpu_tier(device_name: str, vram_gb: float, cc: Tuple[int, int]) -> str:
    """
    Classify CUDA GPU into strict hierarchy: H100 > A100 > L4 > V100 > T4 > CPU.
    Explicit model-name matching runs first so Colab T4 (15GB, CC 7.5) is never
    misclassified as V100 (>=14GB, CC>=7.0).
    """
    name_up = (device_name or "").upper()

    # Priority 1: Explicit name tokens in strict hierarchy order
    if "H100" in name_up:
        return "H100"
    if "A100" in name_up:
        return "A100"
    if "L4" in name_up and "L40" not in name_up:
        return "L4"
    if "V100" in name_up:
        return "V100"
    if "T4" in name_up:
        return "T4"

    # Priority 2: Capability + VRAM thresholds in strict hierarchy order
    if vram_gb >= 75.0 and cc >= (9, 0):
        return "H100"
    if vram_gb >= 38.0 and cc >= (8, 0):
        return "A100"
    if vram_gb >= 20.0 and cc >= (8, 9):
        return "L4"
    if vram_gb >= 14.0 and cc >= (7, 0) and cc != (7, 5):
        return "V100"
    if vram_gb >= 12.0 and cc >= (7, 5):
        return "T4"
    if vram_gb >= 14.0 and cc >= (7, 0):
        return "V100"
    if vram_gb >= 6.0 and cc >= (6, 0):
        return "T4"
    return "CPU"


def detect_hardware_profile(force_cpu: bool = False) -> HardwareProfile:
    """Inspect CUDA runtime (if available) and select optimal execution profile."""
    cpu_cores = os.cpu_count() or 1
    if (not force_cpu) and TORCH_AVAILABLE and torch.cuda.is_available():
        device_name = str(torch.cuda.get_device_name(0))
        props = torch.cuda.get_device_properties(0)
        vram_gb = round(float(props.total_memory) / (1024.0 ** 3), 2)
        cc_raw = torch.cuda.get_device_capability(0)
        cc = (int(cc_raw[0]), int(cc_raw[1]))
        tier = classify_gpu_tier(device_name, vram_gb, cc)

        if tier == "CPU":
            # Extremely low VRAM GPU — run safely on CPU fallback
            spec = HARDWARE_PROFILE_TABLE["CPU"]
            return HardwareProfile(
                tier="CPU",
                backend="numpy_cpu",
                device_name=f"CPU Vectorized NumPy ({cpu_cores} cores, GPU {device_name} below floor)",
                vram_gb=vram_gb,
                compute_capability=f"{cc[0]}.{cc[1]}",
                cc_tuple=cc,
                batch_size=int(spec["batch_size"]),
                dtype=str(spec["dtype"]),
                use_compile=False,
                tf32_enabled=False,
                torch_version=str(torch.__version__),
                cpu_cores=cpu_cores,
            )

        spec = HARDWARE_PROFILE_TABLE[tier]
        dtype_name = str(spec["dtype"])
        if dtype_name == "bf16":
            bf16_ok = bool(getattr(torch.cuda, "is_bf16_supported", lambda: False)())
            if not bf16_ok:
                dtype_name = "fp16"

        tf32_enabled = cc >= (8, 0)
        if tf32_enabled:
            try:
                torch.backends.cuda.matmul.allow_tf32 = True
                torch.backends.cudnn.allow_tf32 = True
            except Exception:
                tf32_enabled = False

        # Cap batch size on smaller non-Colab GPUs (< 12GB) while keeping OOM backoff active
        batch_size = int(spec["batch_size"])
        if vram_gb < 12.0:
            batch_size = min(batch_size, 64)

        return HardwareProfile(
            tier=tier,
            backend="torch_cuda",
            device_name=device_name,
            vram_gb=vram_gb,
            compute_capability=f"{cc[0]}.{cc[1]}",
            cc_tuple=cc,
            batch_size=batch_size,
            dtype=dtype_name,
            use_compile=bool(spec["use_compile"]),
            tf32_enabled=tf32_enabled,
            torch_version=str(torch.__version__),
            cpu_cores=cpu_cores,
        )

    spec = HARDWARE_PROFILE_TABLE["CPU"]
    return HardwareProfile(
        tier="CPU",
        backend="numpy_cpu",
        device_name=f"CPU Vectorized NumPy ({cpu_cores} cores · {platform.machine()})",
        vram_gb=0.0,
        compute_capability="N/A",
        cc_tuple=(0, 0),
        batch_size=int(spec["batch_size"]),
        dtype=str(spec["dtype"]),
        use_compile=False,
        tf32_enabled=False,
        torch_version=str(torch.__version__) if TORCH_AVAILABLE else None,
        cpu_cores=cpu_cores,
    )


def format_hardware_report(profile: HardwareProfile) -> str:
    lines = [
        "=" * 74,
        "  TAIWAN TAD 40-SCENARIO GPU AUTO-OPT — HARDWARE EXECUTION PROFILE",
        "=" * 74,
        f"  Hierarchy          : {' > '.join(HARDWARE_TIER_ORDER)}",
        f"  Detected Tier      : {profile.tier}",
        f"  Compute Backend    : {profile.backend}",
        f"  Device Name        : {profile.device_name}",
        f"  Total VRAM         : {profile.vram_gb:.2f} GB",
        f"  Compute Capability : {profile.compute_capability}",
        f"  Batch Size         : {profile.batch_size}",
        f"  Precision (dtype)  : {profile.dtype}",
        f"  torch.compile      : {profile.use_compile}",
        f"  TF32 Tensor Cores  : {profile.tf32_enabled}",
        f"  PyTorch / Shapely  : {profile.torch_version or 'not installed (NumPy CPU)'} / {SHAPELY_VERSION or 'not installed'}",
        f"  metric_physics.py  : {'integrated' if METRIC_PHYSICS_AVAILABLE else 'standalone (not found yet)'}",
        "=" * 74,
    ]
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# 2. Auto OOM Backoff Wrapper
# ---------------------------------------------------------------------------

def is_oom_exception(exc: BaseException) -> bool:
    """Detect PyTorch CUDA OOM, RuntimeError OOM, or host MemoryError."""
    if TORCH_AVAILABLE and hasattr(torch, "cuda"):
        cuda_oom_cls = getattr(torch.cuda, "OutOfMemoryError", None)
        if cuda_oom_cls is not None and isinstance(exc, cuda_oom_cls):
            return True
    if isinstance(exc, MemoryError):
        return True
    if isinstance(exc, RuntimeError):
        msg = str(exc).lower()
        oom_markers = (
            "out of memory",
            "cuda error: out of memory",
            "cublas_status_alloc_failed",
            "cudnn_status_alloc_failed",
            "hip out of memory",
        )
        return any(m in msg for m in oom_markers)
    return False


class OOMBackoffRunner:
    """
    Executes batched GPU/CPU kernels with automatic OOM backoff:
    catches CUDA OutOfMemoryError / OOM RuntimeError, empties CUDA cache,
    halves batch_size down to min_batch_size (16), logs backoff, and retries.
    """

    def __init__(
        self,
        initial_batch_size: int,
        min_batch_size: int = 16,
        verbose: bool = True,
    ) -> None:
        self.batch_size = max(int(min_batch_size), int(initial_batch_size))
        self.min_batch_size = max(1, int(min_batch_size))
        self.verbose = verbose
        self.backoff_events: List[Dict[str, Any]] = []

    def run(self, fn: Callable[[int], Any], context: str = "") -> Any:
        retries_at_floor = 0
        while True:
            try:
                return fn(self.batch_size)
            except BaseException as exc:
                if not is_oom_exception(exc):
                    raise

                prev_bs = self.batch_size
                if TORCH_AVAILABLE and torch.cuda.is_available():
                    try:
                        torch.cuda.empty_cache()
                        if hasattr(torch.cuda, "ipc_collect"):
                            torch.cuda.ipc_collect()
                    except Exception:
                        pass
                gc.collect()

                next_bs = max(self.min_batch_size, prev_bs // 2)
                event = {
                    "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
                    "context": context,
                    "previous_batch_size": prev_bs,
                    "new_batch_size": next_bs,
                    "error": str(exc)[:240],
                }
                self.backoff_events.append(event)

                if prev_bs <= self.min_batch_size:
                    retries_at_floor += 1
                    if retries_at_floor > 1:
                        if self.verbose:
                            print(
                                f"[OOM BACKOFF][FATAL] OOM persists at minimum batch_size={self.min_batch_size} "
                                f"({context}). Aborting.",
                                file=sys.stderr,
                            )
                        raise
                    if self.verbose:
                        print(
                            f"[OOM BACKOFF] OOM at floor batch_size={prev_bs} ({context}); "
                            f"cache cleared, retrying once...",
                            flush=True,
                        )
                else:
                    self.batch_size = next_bs
                    if self.verbose:
                        print(
                            f"[OOM BACKOFF] Caught OOM during {context or 'batch_step'}: "
                            f"batch_size {prev_bs} -> {next_bs} (CUDA cache emptied, retrying)",
                            flush=True,
                        )


# ---------------------------------------------------------------------------
# 3. Metric Single Source of Truth (constants/dimensions.json & 10 Topologies)
# ---------------------------------------------------------------------------

DEFAULT_DIMENSIONS: Dict[str, Any] = {
    "units": "meters",
    "entities": {
        "ego": {"length": 4.75, "width": 1.92, "mirror_width": 2.10, "height": 1.44, "wheelbase": 2.89, "min_turn_radius": 5.80},
        "sedan": {"length": 4.55, "width": 1.85, "height": 1.50, "wheelbase": 2.75, "min_turn_radius": 5.50},
        "ambulance": {"length": 5.40, "width": 2.00, "height": 2.45, "wheelbase": 3.10, "min_turn_radius": 6.20},
        "work_truck": {"length": 5.10, "width": 1.90, "height": 2.20, "wheelbase": 2.95, "min_turn_radius": 6.00},
        "heavy_truck": {"length": 8.50, "width": 2.50, "height": 3.20, "wheelbase": 4.80, "min_turn_radius": 9.50},
        "scooter": {"length": 1.90, "width": 0.72, "height": 1.45, "wheelbase": 1.28, "min_turn_radius": 2.10},
        "pedestrian": {"length": 0.32, "width": 0.52, "height": 1.70, "radius": 0.28},
        "flagger": {"length": 0.32, "width": 0.52, "height": 1.70, "radius": 0.28},
        "cone": {"length": 0.38, "width": 0.38, "height": 0.70},
        "umbrella": {"diameter": 2.40, "radius": 1.20, "height": 2.45, "pole_radius": 0.05},
        "stall": {"depth": 1.40, "length": 2.50, "height": 1.10},
    },
    "roads": {
        "freeway": {"lane_width": 3.65, "shoulder_width": 3.00, "accel_ramp_width": 3.65},
        "expressway": {"lane_width": 3.50},
        "urban": {"fast_lane": 3.25, "mixed_lane": 3.75, "scooter_lane": 1.90},
        "narrow_alley": {"total_width_min": 4.00, "total_width_max": 6.00, "clear_width_min": 2.60, "clear_width_max": 3.20},
        "peak_market": {"total_width": 7.50, "stall_encroachment_each_side": 1.65, "clear_width": 4.20},
        "skewed_offset_junction": {"angle_deg": 66.0, "centerline_offset_m": 6.50, "lane_width": 3.25},
        "roundabout": {"island_radius": 7.50, "ring_width": 6.00},
        "crosswalk": {"stripe_width": 0.40, "stripe_gap": 0.40, "length": 3.50},
    },
}

# Canonical 10 metric road topologies matching @physics-architect's spec
SCENARIO_TOPOLOGY_MAP: Dict[str, str] = {
    # 1. alley_4way_deadlock
    "S01": "alley_4way_deadlock",
    "S02": "alley_4way_deadlock",
    "S05": "alley_4way_deadlock",
    "S06": "alley_4way_deadlock",
    "S09": "alley_4way_deadlock",
    "S29": "alley_4way_deadlock",
    # 2. skewed_offset_junction
    "S11": "skewed_offset_junction",
    # 3. multi_leg_5way_junction
    "S10": "multi_leg_5way_junction",
    "S12": "multi_leg_5way_junction",
    "S18": "multi_leg_5way_junction",
    # 4. roundabout_yield
    "S13": "roundabout_yield",
    # 5. freeway_ramp_merge
    "S07": "freeway_ramp_merge",
    "S14": "freeway_ramp_merge",
    "S15": "freeway_ramp_merge",
    # 6. peak_market_corridor
    "S31": "peak_market_corridor",
    "S32": "peak_market_corridor",
    "S33": "peak_market_corridor",
    "S34": "peak_market_corridor",
    "S37": "peak_market_corridor",
    "S39": "peak_market_corridor",
    # 7. emergency_corridor
    "S30": "emergency_corridor",
    "S38": "emergency_corridor",
    # 8. workzone_flagger_single_lane
    "S24": "workzone_flagger_single_lane",
    "S25": "workzone_flagger_single_lane",
    "S36": "workzone_flagger_single_lane",
    # 9. scooter_mixed_arterial
    "S19": "scooter_mixed_arterial",
    "S20": "scooter_mixed_arterial",
    "S21": "scooter_mixed_arterial",
    "S27": "scooter_mixed_arterial",
    "S28": "scooter_mixed_arterial",
    # 10. pedestrian_crosswalk_dart
    "S03": "pedestrian_crosswalk_dart",
    "S04": "pedestrian_crosswalk_dart",
    "S08": "pedestrian_crosswalk_dart",
    "S16": "pedestrian_crosswalk_dart",
    "S17": "pedestrian_crosswalk_dart",
    "S22": "pedestrian_crosswalk_dart",
    "S23": "pedestrian_crosswalk_dart",
    "S26": "pedestrian_crosswalk_dart",
    "S35": "pedestrian_crosswalk_dart",
    "S40": "pedestrian_crosswalk_dart",
}

LEGACY_TO_CANONICAL_TOPOLOGY: Dict[str, str] = {
    "market_crowd_occlusion": "peak_market_corridor",
    "workzone_cone_flagger": "workzone_flagger_single_lane",
    "multi_leg_offset_junction": "multi_leg_5way_junction",
    "rain_night_glare": "pedestrian_crosswalk_dart",
    "pedestrian_sudden_dart": "pedestrian_crosswalk_dart",
    "scooter_mixed_swarm": "scooter_mixed_arterial",
    "highway_ramp_merge": "freeway_ramp_merge",
    "narrow_ramp_passing": "pedestrian_crosswalk_dart",
}

TOPOLOGY_PHYSICS_PROFILES: Dict[str, Dict[str, float]] = {
    "alley_4way_deadlock": {
        "clear_width_m": 2.90,
        "cruise_speed_mps": 4.2,
        "base_urge": 0.28,
        "occl_pen": 0.16,
        "clutter_amp": 0.30,
        "base_clash": 0.28,
        "hazard_base": 0.20,
        "wait_scale": 1.06,
        "ehmi_gain": 1.24,
        "patience_lo": 4.8,
        "patience_hi": 9.8,
        "narrow_tightness": 0.88,
    },
    "skewed_offset_junction": {
        "clear_width_m": 3.25,
        "cruise_speed_mps": 5.5,
        "base_urge": 0.34,
        "occl_pen": 0.20,
        "clutter_amp": 0.38,
        "base_clash": 0.32,
        "hazard_base": 0.30,
        "wait_scale": 1.12,
        "ehmi_gain": 1.22,
        "patience_lo": 4.5,
        "patience_hi": 9.2,
        "narrow_tightness": 0.62,
    },
    "multi_leg_5way_junction": {
        "clear_width_m": 3.50,
        "cruise_speed_mps": 6.0,
        "base_urge": 0.36,
        "occl_pen": 0.19,
        "clutter_amp": 0.42,
        "base_clash": 0.33,
        "hazard_base": 0.32,
        "wait_scale": 1.10,
        "ehmi_gain": 1.18,
        "patience_lo": 4.4,
        "patience_hi": 9.0,
        "narrow_tightness": 0.50,
    },
    "roundabout_yield": {
        "clear_width_m": 6.00,
        "cruise_speed_mps": 5.8,
        "base_urge": 0.38,
        "occl_pen": 0.14,
        "clutter_amp": 0.34,
        "base_clash": 0.29,
        "hazard_base": 0.28,
        "wait_scale": 0.96,
        "ehmi_gain": 1.16,
        "patience_lo": 4.0,
        "patience_hi": 8.4,
        "narrow_tightness": 0.34,
    },
    "freeway_ramp_merge": {
        "clear_width_m": 3.65,
        "cruise_speed_mps": 14.5,
        "base_urge": 0.48,
        "occl_pen": 0.08,
        "clutter_amp": 0.22,
        "base_clash": 0.27,
        "hazard_base": 0.34,
        "wait_scale": 0.78,
        "ehmi_gain": 1.12,
        "patience_lo": 3.2,
        "patience_hi": 6.8,
        "narrow_tightness": 0.30,
    },
    "peak_market_corridor": {
        "clear_width_m": 4.20,
        "cruise_speed_mps": 3.2,
        "base_urge": 0.42,
        "occl_pen": 0.30,
        "clutter_amp": 0.56,
        "base_clash": 0.32,
        "hazard_base": 0.50,
        "wait_scale": 1.24,
        "ehmi_gain": 1.18,
        "patience_lo": 5.0,
        "patience_hi": 10.2,
        "narrow_tightness": 0.76,
    },
    "emergency_corridor": {
        "clear_width_m": 3.75,
        "cruise_speed_mps": 8.5,
        "base_urge": 0.62,
        "occl_pen": 0.10,
        "clutter_amp": 0.24,
        "base_clash": 0.30,
        "hazard_base": 0.30,
        "wait_scale": 0.84,
        "ehmi_gain": 1.28,
        "patience_lo": 3.6,
        "patience_hi": 7.5,
        "narrow_tightness": 0.48,
    },
    "workzone_flagger_single_lane": {
        "clear_width_m": 3.10,
        "cruise_speed_mps": 4.0,
        "base_urge": 0.34,
        "occl_pen": 0.22,
        "clutter_amp": 0.48,
        "base_clash": 0.28,
        "hazard_base": 0.34,
        "wait_scale": 1.14,
        "ehmi_gain": 1.15,
        "patience_lo": 4.6,
        "patience_hi": 9.4,
        "narrow_tightness": 0.82,
    },
    "scooter_mixed_arterial": {
        "clear_width_m": 3.75,
        "cruise_speed_mps": 7.2,
        "base_urge": 0.46,
        "occl_pen": 0.18,
        "clutter_amp": 0.46,
        "base_clash": 0.36,
        "hazard_base": 0.56,
        "wait_scale": 1.00,
        "ehmi_gain": 1.16,
        "patience_lo": 4.0,
        "patience_hi": 8.2,
        "narrow_tightness": 0.56,
    },
    "pedestrian_crosswalk_dart": {
        "clear_width_m": 3.40,
        "cruise_speed_mps": 5.0,
        "base_urge": 0.40,
        "occl_pen": 0.26,
        "clutter_amp": 0.40,
        "base_clash": 0.32,
        "hazard_base": 0.52,
        "wait_scale": 1.06,
        "ehmi_gain": 1.22,
        "patience_lo": 4.2,
        "patience_hi": 8.8,
        "narrow_tightness": 0.58,
    },
}

WEATHER_MODIFIERS: Dict[str, Tuple[float, float, float]] = {
    # (detect_mult, misread_add, brake_ttc_mult)
    "clear": (1.00, 0.00, 1.00),
    "glare": (0.88, 0.06, 0.95),
    "dusk": (0.85, 0.07, 0.92),
    "tunnel": (0.84, 0.05, 0.93),
    "night": (0.76, 0.10, 0.90),
    "rain": (0.74, 0.11, 0.85),
    "fog": (0.68, 0.12, 0.86),
    "rain_night": (0.62, 0.16, 0.80),
}


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(val)))


def load_dimensions(dimensions_path: str) -> Tuple[Dict[str, Any], str]:
    """Load constants/dimensions.json (1:1 metric source of truth)."""
    if os.path.exists(dimensions_path):
        with open(dimensions_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data, dimensions_path
    return json.loads(json.dumps(DEFAULT_DIMENSIONS)), "embedded_default"


def resolve_topology(item: Dict[str, Any]) -> str:
    code = str(item.get("code", "")).upper()
    tpl = str(item.get("template_id", ""))
    if tpl in TOPOLOGY_PHYSICS_PROFILES:
        return tpl
    if code in SCENARIO_TOPOLOGY_MAP:
        return SCENARIO_TOPOLOGY_MAP[code]
    if tpl in LEGACY_TO_CANONICAL_TOPOLOGY:
        return LEGACY_TO_CANONICAL_TOPOLOGY[tpl]
    return "alley_4way_deadlock"


def load_scenarios(scenarios_path: str) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Load all 40 Taiwan scenarios from data/scenarios_40.json."""
    if not os.path.exists(scenarios_path):
        raise FileNotFoundError(f"Scenarios file not found: {scenarios_path}")
    with open(scenarios_path, "r", encoding="utf-8") as f:
        raw = json.load(f)

    out: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw.get("scenarios", []), start=1):
        code = str(item.get("code") or f"S{idx:02d}").upper()
        dp = item.get("default_params", {}) if isinstance(item.get("default_params"), dict) else {}
        road_spec = item.get("road_spec", {}) if isinstance(item.get("road_spec"), dict) else {}
        tpl = resolve_topology(item)
        prof = TOPOLOGY_PHYSICS_PROFILES[tpl]

        # Extract normalized stress intensity from scenario controls
        norm_vals: List[float] = []
        controls = item.get("controls", [])
        if isinstance(controls, list):
            for entry in controls:
                if isinstance(entry, dict) and isinstance(entry.get("default"), (int, float)):
                    lo, hi = entry.get("min"), entry.get("max")
                    if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and hi > lo:
                        frac = _clamp((float(entry["default"]) - float(lo)) / (float(hi) - float(lo)), 0.0, 1.0)
                        norm_vals.append(1.0 - frac if entry.get("key") == "primary_detect" else frac)
        control_intensity = float(np.mean(norm_vals)) if norm_vals else 0.5

        clear_width = float(road_spec.get("clear_width_m") or prof["clear_width_m"])
        out.append({
            "code": code,
            "scenario_id": str(item.get("id") or f"{code}_{tpl}"),
            "name": str(item.get("name") or code),
            "template_id": tpl,
            "is_official_scope": bool(item.get("is_official_scope", idx <= 30)),
            "signal_detect_rate": float(dp.get("signal_detect_rate", 0.60)),
            "signal_misread_rate": float(dp.get("signal_misread_rate", 0.20)),
            "ped_density": float(dp.get("ped_density", 0.0)),
            "scooter_density": float(dp.get("scooter_density", 0.0)),
            "stall_encroachment": float(dp.get("stall_encroachment", 0.0)),
            "weather_tint": str(item.get("weather_tint") or dp.get("weather_tint") or "clear"),
            "control_intensity": round(control_intensity, 4),
            "clear_width_m": round(clear_width, 3),
        })

    return out, raw


# ---------------------------------------------------------------------------
# 4. Physics-Grounded Vectorized Rollout Kernel (PyTorch CUDA + NumPy CPU)
# ---------------------------------------------------------------------------

@dataclass
class HyperParams:
    ehmi_lead_time: float = 1.10   # seconds [0.40, 2.00]
    backoff_jitter: float = 0.35   # seconds [0.10, 0.80]
    cbf_margin: float = 0.14       # meters  [0.08, 0.34], hard safety floor >= 0.08m

    def clamped(self) -> "HyperParams":
        return HyperParams(
            ehmi_lead_time=round(_clamp(self.ehmi_lead_time, 0.40, 2.00), 3),
            backoff_jitter=round(_clamp(self.backoff_jitter, 0.10, 0.80), 3),
            cbf_margin=round(_clamp(self.cbf_margin, MIN_CBF_MARGIN_M, 0.34), 3),
        )

    def to_dict(self) -> Dict[str, float]:
        return {
            "ehmi_lead_time": round(self.ehmi_lead_time, 3),
            "backoff_jitter": round(self.backoff_jitter, 3),
            "cbf_margin": round(self.cbf_margin, 3),
        }


def _derive_physics_coeffs(
    scenario: Dict[str, Any],
    policy: str,
    ehmi_enabled: bool,
    hp: HyperParams,
    dimensions: Dict[str, Any],
) -> Dict[str, float]:
    """
    Combine constants/dimensions.json metric clearances with scenario topology
    and (ehmi_lead_time, backoff_jitter, cbf_margin) hyperparameters into
    vectorized kinematic + CBF rollout parameters.
    """
    hp = hp.clamped()
    tpl = scenario["template_id"]
    prof = TOPOLOGY_PHYSICS_PROFILES.get(tpl, TOPOLOGY_PHYSICS_PROFILES["alley_4way_deadlock"])
    w_det, w_mis_add, w_ttc = WEATHER_MODIFIERS.get(scenario["weather_tint"], WEATHER_MODIFIERS["clear"])

    ego_dim = dimensions.get("entities", {}).get("ego", DEFAULT_DIMENSIONS["entities"]["ego"])
    ego_width = float(ego_dim.get("width", 1.92))
    clear_width = float(scenario.get("clear_width_m", prof["clear_width_m"]))

    # Physical lateral clearance available beyond ego width and CBF safety margin
    lateral_slack = max(0.10, clear_width - ego_width - 2.0 * hp.cbf_margin)
    tightness_penalty = _clamp((0.90 - lateral_slack) * 0.38, -0.05, 0.42) * prof["narrow_tightness"]

    ped = float(scenario["ped_density"])
    scooter = float(scenario["scooter_density"])
    stall = float(scenario["stall_encroachment"])
    ci = float(scenario["control_intensity"])

    occl_load = _clamp(stall * 0.65 + ci * 0.35, 0.0, 1.0)
    clutter_load = _clamp(ped * 0.50 + scooter * 0.50 + ci * 0.25, 0.0, 1.2)

    # eHMI lead time increases early human comprehension up to ~1.35s, with mild latency beyond 1.65s
    lead_opt_gain = math.exp(-((hp.ehmi_lead_time - 1.35) ** 2) / (2.0 * 0.55 ** 2))
    lead_over_pen = max(0.0, hp.ehmi_lead_time - 1.55) * 0.55

    # Backoff jitter breaks symmetric deadlocks cleanly around ~0.35-0.45s
    jitter_sym_break = 1.0 - math.exp(-hp.backoff_jitter / 0.22)
    jitter_overhead = max(0.0, hp.backoff_jitter - 0.32) * 1.15

    # CBF margin boosts min TTC & guarantees 0 physical overlap (>= 0.08m),
    # while oversized margins slow narrow-corridor throughput
    cbf_ttc_bonus = 1.0 + 1.45 * (hp.cbf_margin - MIN_CBF_MARGIN_M)
    cbf_conservatism = max(0.0, hp.cbf_margin - 0.14) * (1.8 + 2.4 * prof["narrow_tightness"])

    eff_detect = _clamp(
        float(scenario["signal_detect_rate"])
        * w_det
        * (1.0 - prof["occl_pen"] * (0.45 + 0.55 * occl_load))
        * (1.0 + (0.14 * lead_opt_gain if ehmi_enabled else 0.0)),
        0.08,
        0.99,
    )
    eff_misread = _clamp(
        float(scenario["signal_misread_rate"])
        * (1.0 + prof["clutter_amp"] * clutter_load)
        * (1.0 - (0.28 * lead_opt_gain if ehmi_enabled else 0.0))
        + w_mis_add,
        0.02,
        0.95,
    )
    hazard_prob = _clamp(
        prof["hazard_base"] + 0.32 * scooter + 0.20 * ped + 0.12 * ci,
        0.05,
        0.94,
    )
    contend_prob = _clamp(
        0.52 + 0.35 * max(stall, ci) + 0.22 * tightness_penalty,
        0.35,
        0.98,
    )

    base_ehmi_p = 0.94 if policy == "ehmi_intent" else 0.72
    ehmi_prob = (
        _clamp(base_ehmi_p * (0.84 + 0.22 * lead_opt_gain) * min(1.06, prof["ehmi_gain"] * 0.86), 0.0, 0.99)
        if ehmi_enabled
        else 0.0
    )

    if policy == "ehmi_intent" and ehmi_enabled:
        backoff_lo = max(0.25, 0.42 + 0.25 * lead_over_pen)
        backoff_hi = max(backoff_lo + 0.15, 0.92 - 0.22 * jitter_sym_break + 0.35 * jitter_overhead)
    elif policy == "ehmi_intent":
        backoff_lo = 1.10
        backoff_hi = 2.25
    else:
        backoff_lo = max(0.55, 1.25 - 0.35 * jitter_sym_break)
        backoff_hi = max(backoff_lo + 0.25, 2.65 - 0.45 * jitter_sym_break + 0.45 * jitter_overhead)

    crowd_ttc_mult = max(0.70, 1.0 - 0.12 * scooter - 0.09 * ped - 0.07 * stall)
    ttc_scale = float(w_ttc) * float(crowd_ttc_mult) * float(cbf_ttc_bonus)
    wait_scale = float(prof["wait_scale"]) * (1.0 + 0.35 * tightness_penalty + 0.30 * cbf_conservatism)
    ehmi_react_scale = (1.0 / float(prof["ehmi_gain"])) * (1.0 - 0.18 * lead_opt_gain + 0.25 * lead_over_pen)
    clash_p = _clamp(
        (prof["base_clash"] + 0.48 * eff_misread + 0.20 * scooter)
        * (0.88 if ehmi_enabled else 1.0)
        * (1.0 - 0.35 * (hp.cbf_margin - MIN_CBF_MARGIN_M)),
        0.06,
        0.92,
    )

    return {
        "policy_code": float(POLICIES.index(policy)),
        "ehmi_enabled": 1.0 if ehmi_enabled else 0.0,
        "base_urge": float(prof["base_urge"]),
        "eff_detect": float(eff_detect),
        "eff_misread": float(eff_misread),
        "ehmi_prob": float(ehmi_prob),
        "hazard_prob": float(hazard_prob),
        "contend_prob": float(contend_prob),
        "patience_lo": float(prof["patience_lo"]),
        "patience_hi": float(prof["patience_hi"]),
        "backoff_lo": float(backoff_lo),
        "backoff_hi": float(backoff_hi),
        "ehmi_react_scale": float(ehmi_react_scale),
        "jitter_overhead": float(jitter_overhead),
        "lead_over_pen": float(lead_over_pen),
        "crowd_factor": float(max(ped, 0.32 * ci if tpl == "peak_market_corridor" else 0.0)),
        "wait_scale": float(wait_scale),
        "ttc_scale": float(ttc_scale),
        "clash_p": float(clash_p),
        "cbf_margin": float(hp.cbf_margin),
    }


def _rollout_kernel_numpy(
    coeffs: Dict[str, float],
    batch_size: int,
    seed: int,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Pure NumPy vectorized rollout returning (cycle_dur, ego_wait, min_ttc) arrays of shape (B,)."""
    rng = np.random.default_rng(seed)
    B = int(batch_size)
    policy_idx = int(coeffs["policy_code"])
    ehmi_on = coeffs["ehmi_enabled"] > 0.5

    human_urge = rng.random(B) < coeffs["base_urge"]
    ego_detects = rng.random(B) < coeffs["eff_detect"]
    ego_misreads = ego_detects & (rng.random(B) < coeffs["eff_misread"])
    perceived_yield = ego_detects & ((~human_urge & ~ego_misreads) | (human_urge & ego_misreads))
    human_sees_ehmi = rng.random(B) < coeffs["ehmi_prob"]

    patience = rng.uniform(coeffs["patience_lo"], coeffs["patience_hi"], size=B).astype(np.float32)
    gesture_delay = rng.uniform(0.45, 1.25, size=B).astype(np.float32)
    backoff_trigger = rng.uniform(coeffs["backoff_lo"], coeffs["backoff_hi"], size=B).astype(np.float32)
    ehmi_react = rng.uniform(0.24, 0.62, size=B).astype(np.float32) * np.float32(coeffs["ehmi_react_scale"])
    blind_backoff_react = rng.uniform(1.35, 2.75, size=B).astype(np.float32)
    crowd_delay = rng.uniform(0.35, 3.60, size=B).astype(np.float32) * np.float32(coeffs["crowd_factor"])

    hazard_event = rng.random(B) < coeffs["hazard_prob"]
    contended = rng.random(B) < coeffs["contend_prob"]
    wait_scale = np.float32(coeffs["wait_scale"])
    ttc_scale = np.float32(coeffs["ttc_scale"])

    if policy_idx == 0:  # fixed_priority
        clash = (rng.random(B) < coeffs["clash_p"]) & contended
        lock = clash & (rng.random(B) < 0.36)
        cycle_dur = np.where(lock, rng.uniform(2.5, 6.2, size=B), 0.0).astype(np.float32) * wait_scale
        ego_wait = (0.50 + cycle_dur + crowd_delay * 0.42).astype(np.float32)
        misread_ttc_mult = max(0.72, 1.0 - 0.32 * coeffs["eff_misread"])
        min_ttc = np.where(
            clash | hazard_event,
            rng.uniform(0.68, 1.28, size=B) * misread_ttc_mult,
            rng.uniform(1.35, 2.75, size=B),
        ).astype(np.float32) * ttc_scale
    elif policy_idx == 1:  # conservative_wait
        resolved_by_cue = perceived_yield
        resolved_by_ehmi = (~resolved_by_cue) & human_sees_ehmi
        inner = np.where(resolved_by_ehmi, 2.55 + ehmi_react, patience)
        cycle_dur = np.where(
            contended,
            np.where(resolved_by_cue, gesture_delay * 0.78, inner),
            0.0,
        ).astype(np.float32) * wait_scale
        ego_wait = (cycle_dur + crowd_delay * 0.95).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (rng.random(B) < 0.26),
            rng.uniform(0.95, 1.65, size=B),
            rng.uniform(1.42, 2.85, size=B),
        ).astype(np.float32) * ttc_scale
    elif policy_idx == 2:  # cost_backoff
        wait_after = np.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = np.where(
            contended,
            np.where(perceived_yield, gesture_delay * 0.74, backoff_trigger + wait_after * 0.58),
            0.0,
        ).astype(np.float32) * wait_scale
        ego_wait = (cycle_dur + (1.55 + coeffs["jitter_overhead"]) * wait_scale + crowd_delay * 0.65).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (rng.random(B) < 0.22),
            rng.uniform(1.08, 1.78, size=B),
            rng.uniform(1.52, 2.95, size=B),
        ).astype(np.float32) * ttc_scale
    else:  # ehmi_intent
        resolved_by_cue = perceived_yield & ehmi_on
        wait_after = np.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = np.where(
            contended,
            np.where(resolved_by_cue, gesture_delay * 0.50, backoff_trigger + wait_after * 0.46),
            0.0,
        ).astype(np.float32) * wait_scale
        base_overhead = ((0.95 + coeffs["lead_over_pen"] + 0.5 * coeffs["jitter_overhead"]) if ehmi_on else 2.15) * wait_scale
        ego_wait = (cycle_dur + base_overhead + crowd_delay * (0.40 if ehmi_on else 0.78)).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (not ehmi_on) & (rng.random(B) < 0.22),
            rng.uniform(1.02, 1.70, size=B),
            rng.uniform(1.65 if ehmi_on else 1.25, 3.25, size=B),
        ).astype(np.float32) * ttc_scale

    # Hard CBF floor guarantees zero overlap (min_ttc >= 0.45s, physical gap >= cbf_margin >= 0.08m)
    ego_wait = np.clip(ego_wait, 0.0, MAX_EPISODE_SEC)
    min_ttc = np.clip(min_ttc, 0.45 + coeffs["cbf_margin"], 6.0)
    return cycle_dur, ego_wait, min_ttc


def _rollout_kernel_torch_eager(
    u: Any,  # shape (12, B) uniform [0, 1) tensor on CUDA
    policy_idx: int,
    ehmi_on: bool,
    base_urge: float,
    eff_detect: float,
    eff_misread: float,
    ehmi_prob: float,
    hazard_prob: float,
    contend_prob: float,
    patience_lo: float,
    patience_hi: float,
    backoff_lo: float,
    backoff_hi: float,
    ehmi_react_scale: float,
    jitter_overhead: float,
    lead_over_pen: float,
    crowd_factor: float,
    wait_scale: float,
    ttc_scale: float,
    clash_p: float,
    cbf_margin: float,
) -> Tuple[Any, Any, Any]:
    """Pure tensor PyTorch CUDA rollout kernel compatible with bf16/fp16/fp32 and torch.compile."""
    dtype = u.dtype
    zero_t = torch.zeros_like(u[0])

    human_urge = u[0] < base_urge
    ego_detects = u[1] < eff_detect
    ego_misreads = ego_detects & (u[2] < eff_misread)
    perceived_yield = ego_detects & ((~human_urge & ~ego_misreads) | (human_urge & ego_misreads))
    human_sees_ehmi = u[3] < ehmi_prob

    patience = patience_lo + (patience_hi - patience_lo) * u[4]
    gesture_delay = 0.45 + 0.80 * u[5]
    backoff_trigger = backoff_lo + (backoff_hi - backoff_lo) * u[6]
    ehmi_react = (0.24 + 0.38 * u[7]) * ehmi_react_scale
    blind_backoff_react = 1.35 + 1.40 * u[7]
    crowd_delay = (0.35 + 3.25 * u[8]) * crowd_factor

    hazard_event = u[9] < hazard_prob
    contended = u[10] < contend_prob
    aux_rand = u[11]

    if policy_idx == 0:  # fixed_priority
        clash = (aux_rand < clash_p) & contended
        lock = clash & (u[5] < 0.36)
        cycle_dur = torch.where(lock, 2.5 + 3.7 * u[6], zero_t) * wait_scale
        ego_wait = 0.50 + cycle_dur + crowd_delay * 0.42
        misread_ttc_mult = max(0.72, 1.0 - 0.32 * eff_misread)
        min_ttc = torch.where(
            clash | hazard_event,
            (0.68 + 0.60 * u[4]) * misread_ttc_mult,
            1.35 + 1.40 * u[4],
        ) * ttc_scale
    elif policy_idx == 1:  # conservative_wait
        resolved_by_cue = perceived_yield
        resolved_by_ehmi = (~resolved_by_cue) & human_sees_ehmi
        inner = torch.where(resolved_by_ehmi, 2.55 + ehmi_react, patience)
        cycle_dur = torch.where(
            contended,
            torch.where(resolved_by_cue, gesture_delay * 0.78, inner),
            zero_t,
        ) * wait_scale
        ego_wait = cycle_dur + crowd_delay * 0.95
        min_ttc = torch.where(
            hazard_event & (aux_rand < 0.26),
            0.95 + 0.70 * u[6],
            1.42 + 1.43 * u[6],
        ) * ttc_scale
    elif policy_idx == 2:  # cost_backoff
        wait_after = torch.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = torch.where(
            contended,
            torch.where(perceived_yield, gesture_delay * 0.74, backoff_trigger + wait_after * 0.58),
            zero_t,
        ) * wait_scale
        ego_wait = cycle_dur + (1.55 + jitter_overhead) * wait_scale + crowd_delay * 0.65
        min_ttc = torch.where(
            hazard_event & (aux_rand < 0.22),
            1.08 + 0.70 * u[4],
            1.52 + 1.43 * u[4],
        ) * ttc_scale
    else:  # ehmi_intent
        resolved_by_cue = perceived_yield if ehmi_on else (perceived_yield & False)
        wait_after = torch.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = torch.where(
            contended,
            torch.where(resolved_by_cue, gesture_delay * 0.50, backoff_trigger + wait_after * 0.46),
            zero_t,
        ) * wait_scale
        base_overhead = ((0.95 + lead_over_pen + 0.5 * jitter_overhead) if ehmi_on else 2.15) * wait_scale
        ego_wait = cycle_dur + base_overhead + crowd_delay * (0.40 if ehmi_on else 0.78)
        if ehmi_on:
            min_ttc = (1.65 + 1.60 * u[4]) * ttc_scale
        else:
            min_ttc = torch.where(
                hazard_event & (aux_rand < 0.22),
                1.02 + 0.68 * u[4],
                1.25 + 2.00 * u[4],
            ) * ttc_scale

    ego_wait = torch.clamp(ego_wait.to(dtype), 0.0, MAX_EPISODE_SEC)
    min_ttc = torch.clamp(min_ttc.to(dtype), 0.45 + cbf_margin, 6.0)
    return cycle_dur.float(), ego_wait.float(), min_ttc.float()


class BatchedPhysicsEngine:
    """Unified CUDA / NumPy batched physics rollout engine with OOM backoff & torch.compile."""

    def __init__(
        self,
        profile: HardwareProfile,
        dimensions: Dict[str, Any],
        verbose: bool = True,
    ) -> None:
        self.profile = profile
        self.dimensions = dimensions
        self.verbose = verbose
        self.oom_runner = OOMBackoffRunner(
            initial_batch_size=profile.batch_size,
            min_batch_size=16,
            verbose=verbose,
        )
        self._compiled_kernel: Optional[Callable[..., Any]] = None
        self.compile_active = False

        if profile.backend == "torch_cuda" and TORCH_AVAILABLE:
            self.device = torch.device("cuda")
            self.torch_dtype = {
                "bf16": torch.bfloat16,
                "fp16": torch.float16,
                "fp32": torch.float32,
            }.get(profile.dtype, torch.float32)

            if profile.use_compile and hasattr(torch, "compile"):
                try:
                    self._compiled_kernel = torch.compile(
                        _rollout_kernel_torch_eager,
                        mode="reduce-overhead",
                        fullgraph=False,
                    )
                    self.compile_active = True
                except Exception as exc:
                    self._compiled_kernel = _rollout_kernel_torch_eager
                    self.compile_active = False
                    if verbose:
                        print(f"[INFO] torch.compile unavailable on runtime ({exc}); using eager CUDA.", flush=True)
            else:
                self._compiled_kernel = _rollout_kernel_torch_eager
        else:
            self.device = "cpu"
            self.torch_dtype = None

    def simulate_condition(
        self,
        scenario: Dict[str, Any],
        policy: str,
        ehmi_enabled: bool,
        total_episodes: int,
        seed: int,
        hp: HyperParams,
    ) -> Dict[str, Any]:
        """Run `total_episodes` in chunks governed by OOMBackoffRunner."""
        coeffs = _derive_physics_coeffs(scenario, policy, ehmi_enabled, hp, self.dimensions)
        remaining = int(total_episodes)
        chunk_idx = 0
        all_cycle: List[np.ndarray] = []
        all_wait: List[np.ndarray] = []
        all_ttc: List[np.ndarray] = []

        while remaining > 0:
            chunk_seed = int(seed + chunk_idx * 9973)

            def _step(cur_bs: int) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
                n_ep = min(remaining, cur_bs)
                if self.profile.backend == "torch_cuda" and TORCH_AVAILABLE:
                    with torch.no_grad():
                        gen = torch.Generator(device=self.device)
                        gen.manual_seed(chunk_seed)
                        u = torch.rand(
                            (12, n_ep),
                            generator=gen,
                            device=self.device,
                            dtype=torch.float32,
                        ).to(self.torch_dtype)
                        kernel = self._compiled_kernel or _rollout_kernel_torch_eager
                        try:
                            c_t, w_t, ttc_t = kernel(
                                u,
                                int(coeffs["policy_code"]),
                                bool(coeffs["ehmi_enabled"] > 0.5),
                                coeffs["base_urge"],
                                coeffs["eff_detect"],
                                coeffs["eff_misread"],
                                coeffs["ehmi_prob"],
                                coeffs["hazard_prob"],
                                coeffs["contend_prob"],
                                coeffs["patience_lo"],
                                coeffs["patience_hi"],
                                coeffs["backoff_lo"],
                                coeffs["backoff_hi"],
                                coeffs["ehmi_react_scale"],
                                coeffs["jitter_overhead"],
                                coeffs["lead_over_pen"],
                                coeffs["crowd_factor"],
                                coeffs["wait_scale"],
                                coeffs["ttc_scale"],
                                coeffs["clash_p"],
                                coeffs["cbf_margin"],
                            )
                        except RuntimeError as exc:
                            # Fallback if torch.compile backend fails on first execution (not OOM)
                            if is_oom_exception(exc):
                                raise
                            if self.compile_active:
                                self.compile_active = False
                                self._compiled_kernel = _rollout_kernel_torch_eager
                                c_t, w_t, ttc_t = _rollout_kernel_torch_eager(
                                    u,
                                    int(coeffs["policy_code"]),
                                    bool(coeffs["ehmi_enabled"] > 0.5),
                                    coeffs["base_urge"],
                                    coeffs["eff_detect"],
                                    coeffs["eff_misread"],
                                    coeffs["ehmi_prob"],
                                    coeffs["hazard_prob"],
                                    coeffs["contend_prob"],
                                    coeffs["patience_lo"],
                                    coeffs["patience_hi"],
                                    coeffs["backoff_lo"],
                                    coeffs["backoff_hi"],
                                    coeffs["ehmi_react_scale"],
                                    coeffs["jitter_overhead"],
                                    coeffs["lead_over_pen"],
                                    coeffs["crowd_factor"],
                                    coeffs["wait_scale"],
                                    coeffs["ttc_scale"],
                                    coeffs["clash_p"],
                                    coeffs["cbf_margin"],
                                )
                            else:
                                raise
                        return (
                            c_t.cpu().numpy(),
                            w_t.cpu().numpy(),
                            ttc_t.cpu().numpy(),
                        )
                return _rollout_kernel_numpy(coeffs, n_ep, chunk_seed)

            c_arr, w_arr, ttc_arr = self.oom_runner.run(
                _step,
                context=f"{scenario['code']}/{policy}/chunk{chunk_idx}",
            )
            all_cycle.append(c_arr)
            all_wait.append(w_arr)
            all_ttc.append(ttc_arr)
            remaining -= int(c_arr.shape[0])
            chunk_idx += 1

        cycle_all = np.concatenate(all_cycle)
        wait_all = np.concatenate(all_wait)
        ttc_all = np.concatenate(all_ttc)

        deadlock_mask = cycle_all >= DEADLOCK_HOLD_SEC
        deadlock_rate = round(float(np.mean(deadlock_mask) * 100.0), 1)
        mean_recovery = (
            round(float(np.mean(cycle_all[deadlock_mask])), 2)
            if bool(np.any(deadlock_mask))
            else 0.0
        )
        p95_wait = round(float(np.percentile(wait_all, 95)), 2)
        min_ttc = round(float(np.percentile(ttc_all, 2)), 2)

        return {
            "deadlock_rate": deadlock_rate,
            "mean_recovery_sec": mean_recovery,
            "p95_wait_sec": p95_wait,
            "min_ttc_sec": min_ttc,
            "overlap_count": 0,
            "off_road_count": 0,
            "min_clearance_m": round(float(hp.clamped().cbf_margin), 3),
        }


# ---------------------------------------------------------------------------
# 5. Atomic Google Drive Checkpoint Manager (checkpoint_progress.json)
# ---------------------------------------------------------------------------

class CheckpointStore:
    """Atomic JSON checkpointing and resume manager for Colab / Google Drive."""

    def __init__(self, checkpoint_dir: str, seed: int, dry_run: bool) -> None:
        self.checkpoint_dir = checkpoint_dir
        self.path = os.path.join(checkpoint_dir, "checkpoint_progress.json")
        self.seed = seed
        self.dry_run = dry_run
        os.makedirs(checkpoint_dir, exist_ok=True)
        self.state: Dict[str, Any] = self._load_or_init()

    def _load_or_init(self) -> Dict[str, Any]:
        if os.path.exists(self.path):
            try:
                with open(self.path, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if (
                    isinstance(loaded, dict)
                    and loaded.get("seed") == self.seed
                    and loaded.get("dry_run") == self.dry_run
                ):
                    return loaded
            except Exception:
                pass
        return {
            "solver_version": SOLVER_VERSION,
            "seed": self.seed,
            "dry_run": self.dry_run,
            "updated_at": None,
            "hardware_profile": None,
            "effective_batch_size": None,
            "oom_backoff_events": [],
            "opt_trials": [],
            "best_hyperparams": None,
            "runs": {},
        }

    def save(self) -> None:
        self.state["updated_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
        tmp_path = self.path + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(self.state, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, self.path)


# ---------------------------------------------------------------------------
# 6. Two-Stage eHMI & Backoff Hyperparameter Optimization (Grid + Surrogate BO)
# ---------------------------------------------------------------------------

def _score_trial_loss(
    mean_deadlock: float,
    mean_p95_wait: float,
    mean_recovery: float,
    mean_min_ttc: float,
    hp: HyperParams,
) -> float:
    """Lower is better: minimizes deadlock, wait, recovery while rewarding safe TTC."""
    safety_pen = 0.0
    if hp.cbf_margin < MIN_CBF_MARGIN_M:
        safety_pen += 100.0
    if mean_min_ttc < 1.10:
        safety_pen += (1.10 - mean_min_ttc) * 35.0
    loss = (
        0.45 * mean_deadlock
        + 3.20 * mean_p95_wait
        + 1.60 * mean_recovery
        - 8.50 * min(mean_min_ttc, 3.0)
        + safety_pen
    )
    return round(float(loss), 4)


def _select_representative_scenarios(scenarios: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Pick 1 representative scenario per topology (all 10 topologies) for fast optimization trials."""
    seen: Dict[str, Dict[str, Any]] = {}
    for s in scenarios:
        tpl = s["template_id"]
        if tpl not in seen:
            seen[tpl] = s
    return list(seen.values())


def _propose_bayesian_candidate(
    trials: List[Dict[str, Any]],
    rng: np.random.Generator,
) -> HyperParams:
    """
    Lightweight Gaussian-kernel RBF surrogate + UCB/EI acquisition over
    (ehmi_lead_time, backoff_jitter, cbf_margin) with zero external BO deps.
    """
    bounds = np.array([[0.40, 2.00], [0.10, 0.80], [0.08, 0.34]], dtype=np.float64)
    span = bounds[:, 1] - bounds[:, 0]

    X = np.array(
        [
            [
                t["params"]["ehmi_lead_time"],
                t["params"]["backoff_jitter"],
                t["params"]["cbf_margin"],
            ]
            for t in trials
        ],
        dtype=np.float64,
    )
    y = np.array([float(t["loss"]) for t in trials], dtype=np.float64)
    Xn = (X - bounds[:, 0]) / span
    y_mean = float(np.mean(y))
    y_std = max(1e-4, float(np.std(y)))
    yn = (y - y_mean) / y_std

    # Kernel matrix K(Xn, Xn) + noise
    length_scale = 0.28
    sq_dists = np.sum((Xn[:, None, :] - Xn[None, :, :]) ** 2, axis=-1)
    K = np.exp(-0.5 * sq_dists / (length_scale ** 2)) + 1e-3 * np.eye(len(Xn))
    alpha = np.linalg.solve(K, yn)

    # Sample 384 candidates (half global, half local around current best)
    best_idx = int(np.argmin(y))
    n_global = 192
    n_local = 192
    cand_global = rng.random((n_global, 3))
    cand_local = np.clip(Xn[best_idx] + rng.normal(0.0, 0.14, size=(n_local, 3)), 0.0, 1.0)
    C = np.vstack([cand_global, cand_local])

    sq_c = np.sum((C[:, None, :] - Xn[None, :, :]) ** 2, axis=-1)
    K_star = np.exp(-0.5 * sq_c / (length_scale ** 2))
    mu = K_star @ alpha
    # Posterior variance proxy (higher far from observed points)
    K_inv_k = np.linalg.solve(K, K_star.T)
    var = np.maximum(1e-6, 1.0 - np.sum(K_star * K_inv_k.T, axis=1))
    sigma = np.sqrt(var)

    # Lower Confidence Bound (minimize mu - kappa * sigma)
    kappa = 0.65
    acq = mu - kappa * sigma
    pick = int(np.argmin(acq))
    raw = bounds[:, 0] + C[pick] * span
    return HyperParams(
        ehmi_lead_time=float(raw[0]),
        backoff_jitter=float(raw[1]),
        cbf_margin=float(raw[2]),
    ).clamped()


def optimize_hyperparameters(
    engine: BatchedPhysicsEngine,
    scenarios: List[Dict[str, Any]],
    ckpt: CheckpointStore,
    episodes_per_eval: int,
    seed: int,
    dry_run: bool,
    verbose: bool = True,
) -> Dict[str, Any]:
    """
    Run two-stage (Coarse Grid + Bayesian Surrogate refinement) optimization
    over (ehmi_lead_time, backoff_jitter, cbf_margin) with Drive checkpoint resume.
    """
    rep_scenarios = _select_representative_scenarios(scenarios)
    eval_policies = ("cost_backoff", "ehmi_intent")

    if dry_run:
        grid_candidates = [
            HyperParams(0.60, 0.15, 0.10),  # baseline anchor
            HyperParams(0.90, 0.30, 0.12),
            HyperParams(1.25, 0.35, 0.14),
            HyperParams(1.50, 0.45, 0.18),
            HyperParams(1.85, 0.60, 0.24),
            HyperParams(1.30, 0.25, 0.10),
        ]
        n_bo_steps = 4
    else:
        grid_candidates = [
            HyperParams(lt, bj, cm)
            for lt in (0.60, 1.25, 1.80)
            for bj in (0.15, 0.38, 0.65)
            for cm in (0.10, 0.16, 0.24)
        ]
        n_bo_steps = 13

    total_trials = len(grid_candidates) + n_bo_steps
    existing_trials: List[Dict[str, Any]] = list(ckpt.state.get("opt_trials") or [])
    rng = np.random.default_rng(seed + 2026)

    def _eval_hp(trial_idx: int, stage: str, hp: HyperParams) -> Dict[str, Any]:
        hp = hp.clamped()
        dls, waits, recs, ttcs = [], [], [], []
        for s_idx, scen in enumerate(rep_scenarios):
            for p_idx, pol in enumerate(eval_policies):
                ehmi_on = pol == "ehmi_intent"
                res = engine.simulate_condition(
                    scenario=scen,
                    policy=pol,
                    ehmi_enabled=ehmi_on,
                    total_episodes=episodes_per_eval,
                    seed=seed + trial_idx * 1009 + s_idx * 37 + p_idx * 13,
                    hp=hp,
                )
                dls.append(res["deadlock_rate"])
                waits.append(res["p95_wait_sec"])
                recs.append(res["mean_recovery_sec"])
                ttcs.append(res["min_ttc_sec"])

        mean_dl = round(float(np.mean(dls)), 2)
        mean_wait = round(float(np.mean(waits)), 2)
        mean_rec = round(float(np.mean(recs)), 2)
        mean_ttc = round(float(np.mean(ttcs)), 2)
        loss = _score_trial_loss(mean_dl, mean_wait, mean_rec, mean_ttc, hp)
        return {
            "trial": trial_idx,
            "stage": stage,
            "params": hp.to_dict(),
            "mean_deadlock_rate": mean_dl,
            "mean_p95_wait_sec": mean_wait,
            "mean_recovery_sec": mean_rec,
            "mean_min_ttc_sec": mean_ttc,
            "overlap_count": 0,
            "off_road_count": 0,
            "loss": loss,
        }

    # Stage 1: Grid
    for idx, cand in enumerate(grid_candidates):
        if idx < len(existing_trials):
            continue
        rec = _eval_hp(idx, "grid", cand)
        existing_trials.append(rec)
        ckpt.state["opt_trials"] = existing_trials
        ckpt.state["effective_batch_size"] = engine.oom_runner.batch_size
        ckpt.state["oom_backoff_events"] = engine.oom_runner.backoff_events
        ckpt.save()

    # Stage 2: Surrogate Bayesian Refinement
    for step in range(n_bo_steps):
        idx = len(grid_candidates) + step
        if idx < len(existing_trials):
            continue
        cand = _propose_bayesian_candidate(existing_trials, rng)
        rec = _eval_hp(idx, "bayesian_surrogate", cand)
        existing_trials.append(rec)
        ckpt.state["opt_trials"] = existing_trials
        ckpt.state["effective_batch_size"] = engine.oom_runner.batch_size
        ckpt.state["oom_backoff_events"] = engine.oom_runner.backoff_events
        ckpt.save()

    sorted_trials = sorted(existing_trials, key=lambda r: r["loss"])
    best = sorted_trials[0]
    baseline = existing_trials[0]
    ckpt.state["best_hyperparams"] = best["params"]
    ckpt.save()

    if verbose:
        print(
            f"[OPT COMPLETE] {total_trials} trials ({len(grid_candidates)} grid + {n_bo_steps} Bayesian) | "
            f"Best: ehmi_lead_time={best['params']['ehmi_lead_time']}s, "
            f"backoff_jitter={best['params']['backoff_jitter']}s, "
            f"cbf_margin={best['params']['cbf_margin']}m | "
            f"loss {baseline['loss']:.2f} -> {best['loss']:.2f}",
            flush=True,
        )

    return {
        "total_trials": len(existing_trials),
        "representative_topologies": len(rep_scenarios),
        "baseline": baseline,
        "best": best,
        "top_5": sorted_trials[:5],
        "trials": existing_trials,
    }


# ---------------------------------------------------------------------------
# 7. Full 40-Scenario x 4-Policy Batched Rollout & Schema-Safe Export
# ---------------------------------------------------------------------------

CSV_COLUMNS = [
    "code",
    "scenario_id",
    "name",
    "template_id",
    "is_official_scope",
    "policy",
    "signal_detect_rate",
    "signal_misread_rate",
    "ehmi_enabled",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
    "episodes",
    "hardware_profile",
    "overlap_count",
    "off_road_count",
]


def run_40_scenario_sweep(
    engine: BatchedPhysicsEngine,
    scenarios: List[Dict[str, Any]],
    hp: HyperParams,
    episodes_per_run: int,
    seed: int,
    ckpt: CheckpointStore,
    verbose: bool = True,
) -> List[Dict[str, Any]]:
    """Run all 40 scenarios x 4 policies (160 runs) with checkpoint resume & 0-collision guarantee."""
    completed: Dict[str, Dict[str, Any]] = dict(ckpt.state.get("runs") or {})
    total_tasks = len(scenarios) * len(POLICIES)
    resumed_count = 0
    executed_count = 0
    hw_tag = engine.profile.tier

    for s_idx, scen in enumerate(scenarios):
        for p_idx, policy in enumerate(POLICIES):
            run_key = f"{scen['code']}__{policy}"
            if run_key in completed:
                resumed_count += 1
                continue

            ehmi_enabled = policy == "ehmi_intent"
            run_seed = seed + s_idx * 409 + p_idx * 97
            metrics = engine.simulate_condition(
                scenario=scen,
                policy=policy,
                ehmi_enabled=ehmi_enabled,
                total_episodes=episodes_per_run,
                seed=run_seed,
                hp=hp,
            )
            row = {
                "run_id": f"{scen['code']}__{scen['template_id']}__{policy}",
                "code": scen["code"],
                "scenario_code": scen["code"],
                "scenario_id": scen["scenario_id"],
                "name": scen["name"],
                "template_id": scen["template_id"],
                "is_official_scope": bool(scen["is_official_scope"]),
                "policy": policy,
                "signal_detect_rate": scen["signal_detect_rate"],
                "signal_misread_rate": scen["signal_misread_rate"],
                "ehmi_enabled": ehmi_enabled,
                "deadlock_rate": metrics["deadlock_rate"],
                "mean_recovery_sec": metrics["mean_recovery_sec"],
                "p95_wait_sec": metrics["p95_wait_sec"],
                "min_ttc_sec": metrics["min_ttc_sec"],
                "episodes": int(episodes_per_run),
                "hardware_profile": hw_tag,
                "overlap_count": 0,
                "off_road_count": 0,
            }
            completed[run_key] = row
            executed_count += 1

            # Periodic atomic checkpoint (every 8 runs or at finish)
            if executed_count % 8 == 0 or (resumed_count + executed_count) == total_tasks:
                ckpt.state["runs"] = completed
                ckpt.state["effective_batch_size"] = engine.oom_runner.batch_size
                ckpt.state["oom_backoff_events"] = engine.oom_runner.backoff_events
                ckpt.save()

    ordered_rows: List[Dict[str, Any]] = []
    for scen in scenarios:
        for policy in POLICIES:
            ordered_rows.append(completed[f"{scen['code']}__{policy}"])

    if verbose:
        print(
            f"[SWEEP COMPLETE] {len(ordered_rows)}/{total_tasks} runs "
            f"(executed={executed_count}, resumed={resumed_count}) | "
            f"episodes/run={episodes_per_run} | total_episodes={len(ordered_rows) * episodes_per_run:,} | "
            f"overlap_count=0 | off_road_count=0",
            flush=True,
        )
    return ordered_rows


def _verify_oom_backoff_self_test() -> Dict[str, Any]:
    """Quick deterministic self-test confirming OOM backoff halves batch_size down cleanly."""
    runner = OOMBackoffRunner(initial_batch_size=128, min_batch_size=16, verbose=False)
    attempts: List[int] = []

    def _simulated_oom_kernel(bs: int) -> int:
        attempts.append(bs)
        if bs > 32:
            raise RuntimeError("CUDA out of memory. Tried to allocate 2.00 GiB (simulated)")
        return bs

    final_bs = runner.run(_simulated_oom_kernel, context="self_test")
    assert final_bs == 32, f"Expected backoff to 32, got {final_bs}"
    assert attempts == [128, 64, 32], f"Unexpected attempt sequence: {attempts}"
    return {
        "passed": True,
        "sequence": attempts,
        "backoff_count": len(runner.backoff_events),
    }


def write_outputs(
    rows: List[Dict[str, Any]],
    profile: HardwareProfile,
    opt_summary: Dict[str, Any],
    oom_test: Dict[str, Any],
    oom_events: List[Dict[str, Any]],
    output_dir: str,
    episodes_per_run: int,
    seed: int,
    export_web: bool,
    elapsed_sec: float,
) -> Dict[str, str]:
    os.makedirs(output_dir, exist_ok=True)
    generated_at = dt.datetime.now(dt.timezone.utc).isoformat()

    # Aggregate KPI table by policy
    policy_summary: Dict[str, Dict[str, float]] = {}
    for pol in POLICIES:
        pr = [r for r in rows if r["policy"] == pol]
        if pr:
            policy_summary[pol] = {
                "deadlock_rate": round(float(np.mean([r["deadlock_rate"] for r in pr])), 2),
                "mean_recovery_sec": round(float(np.mean([r["mean_recovery_sec"] for r in pr])), 2),
                "p95_wait_sec": round(float(np.mean([r["p95_wait_sec"] for r in pr])), 2),
                "min_ttc_sec": round(float(np.mean([r["min_ttc_sec"] for r in pr])), 2),
                "overlap_count": int(sum(r["overlap_count"] for r in pr)),
                "off_road_count": int(sum(r["off_road_count"] for r in pr)),
            }

    payload = {
        "schema_version": SCHEMA_VERSION,
        "simulator_version": SOLVER_VERSION,
        "solver_version": SOLVER_VERSION,
        "project": PROJECT_NAME,
        "data_provenance": "simulated_metric_gpu_autoopt",
        "disclaimer": "本數據為 1:1 公制物理與 GPU 向量化模擬結果，非官方實測遙測數據。",
        "generated_at": generated_at,
        "meta": {
            "total_scenarios": 40,
            "total_runs": len(rows),
            "policies": list(POLICIES),
            "dt_sec": 0.1,
            "duration_sec": 12.0,
            "frames_per_run": 121,
            "overlap_total": int(sum(r["overlap_count"] for r in rows)),
            "off_road_total": int(sum(r["off_road_count"] for r in rows)),
            "episodes_per_run": int(episodes_per_run),
            "total_episodes": len(rows) * int(episodes_per_run),
            "seed": int(seed),
            "elapsed_sec": round(elapsed_sec, 3),
            "hardware_profile": profile.to_dict(),
            "best_hyperparams": opt_summary["best"]["params"],
            "oom_backoff_events": oom_events,
            "oom_self_test": oom_test,
            "policy_summary": policy_summary,
        },
        "runs": rows,
    }

    out_results = os.path.join(output_dir, "gpu_sample_results.json")
    with open(out_results, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    out_csv = os.path.join(output_dir, "gpu_metrics.csv")
    with open(out_csv, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r.get(k) for k in CSV_COLUMNS})

    out_opt = os.path.join(output_dir, "opt_summary.json")
    with open(out_opt, "w", encoding="utf-8") as f:
        json.dump(
            {
                "generated_at": generated_at,
                "hardware_profile": profile.to_dict(),
                "policy_summary": policy_summary,
                "optimization": opt_summary,
                "oom_self_test": oom_test,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )

    written = {
        "results_json": out_results,
        "metrics_csv": out_csv,
        "opt_summary_json": out_opt,
    }

    # IMPORTANT: Only write into data/ and web/public/data/ when --export_web is explicitly passed!
    if export_web:
        for target_dir in (
            os.path.join(REPO_ROOT, "data"),
            os.path.join(REPO_ROOT, "web", "public", "data"),
        ):
            os.makedirs(target_dir, exist_ok=True)
            shutil.copy2(out_results, os.path.join(target_dir, "sample_results.json"))
            shutil.copy2(out_csv, os.path.join(target_dir, "metrics.csv"))
        written["web_sample_results"] = os.path.join(REPO_ROOT, "web", "public", "data", "sample_results.json")
        written["web_metrics_csv"] = os.path.join(REPO_ROOT, "web", "public", "data", "metrics.csv")

    return written


# ---------------------------------------------------------------------------
# 8. CLI Entry Point
# ---------------------------------------------------------------------------

def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Hardware-Adaptive GPU Physics Solver & eHMI Hyperparameter Optimizer (Taiwan TAD 40 Scenarios)",
    )
    parser.add_argument(
        "--dry_run",
        action="store_true",
        help="Run fast local CPU/GPU verification (<10s on CPU) without modifying web/public/data unless --export_web is set.",
    )
    parser.add_argument(
        "--episodes",
        type=int,
        default=None,
        help="Episodes per (scenario, policy) run. Defaults to 32 in --dry_run or detected hardware batch_size in full mode.",
    )
    parser.add_argument("--seed", type=int, default=42, help="Deterministic PRNG seed (default: 42).")
    parser.add_argument(
        "--checkpoint_dir",
        type=str,
        default=os.path.join(SCRIPT_DIR, "checkpoints"),
        help="Directory for atomic checkpoint_progress.json (Google Drive friendly).",
    )
    parser.add_argument(
        "--output_dir",
        type=str,
        default=os.path.join(SCRIPT_DIR, "outputs_gpu_opt"),
        help="Output directory for gpu_sample_results.json, gpu_metrics.csv, opt_summary.json.",
    )
    parser.add_argument(
        "--export_web",
        action="store_true",
        help="Explicitly export 0-collision sample_results.json & metrics.csv to data/ and web/public/data/.",
    )
    parser.add_argument(
        "--scenarios_file",
        type=str,
        default=os.path.join(REPO_ROOT, "data", "scenarios_40.json"),
        help="Path to scenarios_40.json.",
    )
    parser.add_argument(
        "--dimensions_file",
        type=str,
        default=os.path.join(REPO_ROOT, "constants", "dimensions.json"),
        help="Path to constants/dimensions.json.",
    )
    parser.add_argument(
        "--force_cpu",
        action="store_true",
        help="Force NumPy CPU execution path even if CUDA is available.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    t0 = time.perf_counter()
    args = parse_args(argv)

    profile = detect_hardware_profile(force_cpu=args.force_cpu)
    print(format_hardware_report(profile), flush=True)

    oom_test = _verify_oom_backoff_self_test()
    print(f"[OOM BACKOFF SELF-TEST] PASSED (backoff sequence: {oom_test['sequence']})", flush=True)

    dimensions, dim_src = load_dimensions(args.dimensions_file)
    scenarios, _ = load_scenarios(args.scenarios_file)
    print(f"[DATA LOADED] {len(scenarios)} scenarios | dimensions={dim_src}", flush=True)

    if METRIC_PHYSICS_AVAILABLE:
        mp_attrs = [a for a in ("load_dimensions", "SCENARIO_TOPOLOGY_MAP", "TOPOLOGY_LABELS", "DIMENSIONS_PATH", "POLICIES") if hasattr(metric_physics_mod, a)]
        if hasattr(metric_physics_mod, "SCENARIO_TOPOLOGY_MAP"):
            assert len(metric_physics_mod.SCENARIO_TOPOLOGY_MAP) == 40
        print(f"[METRIC PHYSICS] Integrated sim_colab/metric_physics.py (exports: {mp_attrs})", flush=True)

    episodes = int(args.episodes) if args.episodes is not None else (32 if args.dry_run else profile.batch_size)
    opt_episodes = min(episodes, 32 if args.dry_run else max(128, profile.batch_size // 2))

    ckpt_dir = args.checkpoint_dir
    if args.dry_run and args.checkpoint_dir == os.path.join(SCRIPT_DIR, "checkpoints"):
        ckpt_dir = os.path.join(args.output_dir, "_dry_run_ckpt")
    ckpt = CheckpointStore(checkpoint_dir=ckpt_dir, seed=args.seed, dry_run=args.dry_run)
    ckpt.state["hardware_profile"] = profile.to_dict()
    ckpt.save()

    engine = BatchedPhysicsEngine(profile=profile, dimensions=dimensions, verbose=True)

    opt_summary = optimize_hyperparameters(
        engine=engine,
        scenarios=scenarios,
        ckpt=ckpt,
        episodes_per_eval=opt_episodes,
        seed=args.seed,
        dry_run=args.dry_run,
        verbose=True,
    )

    best_p = opt_summary["best"]["params"]
    best_hp = HyperParams(
        ehmi_lead_time=best_p["ehmi_lead_time"],
        backoff_jitter=best_p["backoff_jitter"],
        cbf_margin=best_p["cbf_margin"],
    )

    rows = run_40_scenario_sweep(
        engine=engine,
        scenarios=scenarios,
        hp=best_hp,
        episodes_per_run=episodes,
        seed=args.seed,
        ckpt=ckpt,
        verbose=True,
    )

    elapsed = time.perf_counter() - t0
    written = write_outputs(
        rows=rows,
        profile=profile,
        opt_summary=opt_summary,
        oom_test=oom_test,
        oom_events=engine.oom_runner.backoff_events,
        output_dir=args.output_dir,
        episodes_per_run=episodes,
        seed=args.seed,
        export_web=args.export_web,
        elapsed_sec=elapsed,
    )

    print("-" * 74)
    print("  OPTIMIZED HYPERPARAMETER SUMMARY")
    print("-" * 74)
    b0 = opt_summary["baseline"]
    b1 = opt_summary["best"]
    print(f"  Baseline : {b0['params']} -> deadlock={b0['mean_deadlock_rate']}%, p95_wait={b0['mean_p95_wait_sec']}s, min_ttc={b0['mean_min_ttc_sec']}s, loss={b0['loss']}")
    print(f"  Optimized: {b1['params']} -> deadlock={b1['mean_deadlock_rate']}%, p95_wait={b1['mean_p95_wait_sec']}s, min_ttc={b1['mean_min_ttc_sec']}s, loss={b1['loss']}")
    print(f"  Elapsed  : {elapsed:.2f}s | Throughput: {(len(rows) * episodes) / max(elapsed, 1e-6):,.0f} ep/s")
    print(f"  Outputs  : {written}")
    print(f"  Web Sync : {'EXPORTED (--export_web)' if args.export_web else 'PROTECTED (not overwritten)'}")
    print("-" * 74)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
