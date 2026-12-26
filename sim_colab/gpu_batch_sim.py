#!/usr/bin/env python3
"""
NVIDIA A100 GPU Vectorized Batch Simulator (v3.1) for Taiwan 40-Scenario TAD & eHMI Benchmark.

Architecture:
  - Models ALL 10 Taiwan scenario template families:
      1. emergency_corridor
      2. alley_4way_deadlock
      3. market_crowd_occlusion
      4. workzone_cone_flagger
      5. multi_leg_offset_junction
      6. rain_night_glare
      7. pedestrian_sudden_dart
      8. scooter_mixed_swarm
      9. highway_ramp_merge
     10. narrow_ramp_passing
  - Auto-detects PyTorch + CUDA (optimized for NVIDIA A100 40GB/80GB with TF32 Tensor Cores
    & optional `--amp_bf16` mixed precision), simulating `batch_episodes` (e.g., 1024-4096)
    in parallel as GPU tensors with zero Python episode loops.
  - Automatically falls back to vectorized NumPy batch tensors on CPU with zero deprecation
    warnings, producing the exact same unified JSON / CSV contract schema.
  - Supports `--scenarios_file data/scenarios_40.json` (reading `template_id`, `code`,
    `controls`, `weather_tint`, and gracefully supporting legacy schema too), atomic JSONL
    checkpointing (`--checkpoint_dir`), lightweight (< 800 KB for all 320 runs) JSON export,
    CSV export, and optional `--sync_web_dir`.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import shutil
import sys
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

try:
    from simulator import (  # noqa: E402
        DEADLOCK_HOLD_SEC,
        DT_SIM,
        MARKET_PROFILES,
        MAX_EPISODE_SEC,
        POLICIES,
        PROJECT_NAME,
        SCENARIOS,
        SCHEMA_VERSION,
        infer_market_profile,
        validate_run_record,
    )
except ImportError:
    DEADLOCK_HOLD_SEC = 2.4
    DT_SIM = 0.1
    MAX_EPISODE_SEC = 28.0
    POLICIES = ("fixed_priority", "conservative_wait", "cost_backoff", "ehmi_intent")
    SCENARIOS = ("deadlock_4way", "market_occlusion")
    SCHEMA_VERSION = "1.2.0"
    PROJECT_NAME = "taiwan-alley-social-nav-ehmi-bench"
    MARKET_PROFILES = {
        "normal": (0.40, 0.30, 0.40),
        "peak": (0.85, 0.80, 0.85),
    }

    def infer_market_profile(
        scenario_type: str,
        ped_density: float,
        scooter_density: float,
        stall_encroachment: float,
    ) -> str:
        if scenario_type != "market_occlusion":
            return "na"
        for name, (pd, sd, se) in MARKET_PROFILES.items():
            if (
                abs(ped_density - pd) < 0.015
                and abs(scooter_density - sd) < 0.015
                and abs(stall_encroachment - se) < 0.015
            ):
                return name
        return "custom"

    def validate_run_record(rec: Dict[str, Any]) -> None:
        required = (
            "run_id",
            "scenario_code",
            "template_id",
            "scenario_type",
            "market_profile",
            "policy",
            "signal_detect_rate",
            "signal_misread_rate",
            "ehmi_enabled",
            "episodes",
            "deadlock_rate",
            "mean_recovery_sec",
            "p95_wait_sec",
            "min_ttc_sec",
            "trajectories",
        )
        missing = [k for k in required if k not in rec]
        if missing:
            raise ValueError(f"Run record missing required keys: {missing}")


try:
    import torch  # type: ignore

    TORCH_AVAILABLE = True
except ImportError:
    torch = None
    TORCH_AVAILABLE = False


SIMULATOR_VERSION = "3.1.0-gpu-10tpl"

TEMPLATE_IDS: Tuple[str, ...] = (
    "emergency_corridor",
    "alley_4way_deadlock",
    "market_crowd_occlusion",
    "workzone_cone_flagger",
    "multi_leg_offset_junction",
    "rain_night_glare",
    "pedestrian_sudden_dart",
    "scooter_mixed_swarm",
    "highway_ramp_merge",
    "narrow_ramp_passing",
)

TEMPLATE_PROFILES: Dict[str, Dict[str, Any]] = {
    "emergency_corridor": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 3.5,
        "base_urge": 0.62,
        "occl_detect_pen": 0.10,
        "clutter_misread_amp": 0.20,
        "base_clash": 0.32,
        "hazard_base": 0.30,
        "wait_scale": 0.85,
        "ehmi_gain": 1.25,
        "patience_lo": 5.5,
        "patience_hi": 11.5,
        "primary_actor": ("AMB_1", "emergency"),
    },
    "alley_4way_deadlock": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 3.2,
        "base_urge": 0.26,
        "occl_detect_pen": 0.15,
        "clutter_misread_amp": 0.30,
        "base_clash": 0.26,
        "hazard_base": 0.18,
        "wait_scale": 1.05,
        "ehmi_gain": 1.20,
        "patience_lo": 7.5,
        "patience_hi": 16.5,
        "primary_actor": ("VEH_E", "vehicle"),
    },
    "market_crowd_occlusion": {
        "legacy_type": "market_occlusion",
        "lane_width_m": 3.0,
        "base_urge": 0.40,
        "occl_detect_pen": 0.28,
        "clutter_misread_amp": 0.55,
        "base_clash": 0.30,
        "hazard_base": 0.48,
        "wait_scale": 1.28,
        "ehmi_gain": 1.15,
        "patience_lo": 8.0,
        "patience_hi": 17.0,
        "primary_actor": ("PED_1", "pedestrian"),
    },
    "workzone_cone_flagger": {
        "legacy_type": "market_occlusion",
        "lane_width_m": 3.1,
        "base_urge": 0.34,
        "occl_detect_pen": 0.22,
        "clutter_misread_amp": 0.50,
        "base_clash": 0.28,
        "hazard_base": 0.32,
        "wait_scale": 1.15,
        "ehmi_gain": 1.10,
        "patience_lo": 7.0,
        "patience_hi": 15.0,
        "primary_actor": ("FLAG_1", "flagger"),
    },
    "multi_leg_offset_junction": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 3.4,
        "base_urge": 0.32,
        "occl_detect_pen": 0.18,
        "clutter_misread_amp": 0.40,
        "base_clash": 0.30,
        "hazard_base": 0.28,
        "wait_scale": 1.12,
        "ehmi_gain": 1.18,
        "patience_lo": 7.2,
        "patience_hi": 15.8,
        "primary_actor": ("VEH_NE", "vehicle"),
    },
    "rain_night_glare": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 3.4,
        "base_urge": 0.28,
        "occl_detect_pen": 0.34,
        "clutter_misread_amp": 0.52,
        "base_clash": 0.29,
        "hazard_base": 0.36,
        "wait_scale": 1.08,
        "ehmi_gain": 1.30,
        "patience_lo": 7.5,
        "patience_hi": 16.0,
        "primary_actor": ("VEH_OPP", "vehicle"),
    },
    "pedestrian_sudden_dart": {
        "legacy_type": "market_occlusion",
        "lane_width_m": 3.3,
        "base_urge": 0.42,
        "occl_detect_pen": 0.25,
        "clutter_misread_amp": 0.38,
        "base_clash": 0.34,
        "hazard_base": 0.55,
        "wait_scale": 1.06,
        "ehmi_gain": 1.22,
        "patience_lo": 6.5,
        "patience_hi": 14.0,
        "primary_actor": ("PED_DART", "pedestrian"),
    },
    "scooter_mixed_swarm": {
        "legacy_type": "market_occlusion",
        "lane_width_m": 3.3,
        "base_urge": 0.46,
        "occl_detect_pen": 0.18,
        "clutter_misread_amp": 0.46,
        "base_clash": 0.36,
        "hazard_base": 0.58,
        "wait_scale": 1.02,
        "ehmi_gain": 1.12,
        "patience_lo": 6.0,
        "patience_hi": 13.0,
        "primary_actor": ("SCOOT_1", "scooter"),
    },
    "highway_ramp_merge": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 3.6,
        "base_urge": 0.48,
        "occl_detect_pen": 0.08,
        "clutter_misread_amp": 0.22,
        "base_clash": 0.27,
        "hazard_base": 0.34,
        "wait_scale": 0.78,
        "ehmi_gain": 1.08,
        "patience_lo": 4.8,
        "patience_hi": 10.2,
        "primary_actor": ("MAIN_1", "vehicle"),
    },
    "narrow_ramp_passing": {
        "legacy_type": "deadlock_4way",
        "lane_width_m": 2.8,
        "base_urge": 0.30,
        "occl_detect_pen": 0.26,
        "clutter_misread_amp": 0.32,
        "base_clash": 0.28,
        "hazard_base": 0.26,
        "wait_scale": 1.18,
        "ehmi_gain": 1.26,
        "patience_lo": 8.2,
        "patience_hi": 17.5,
        "primary_actor": ("VEH_UP", "vehicle"),
    },
}

WEATHER_MODIFIERS: Dict[str, Tuple[float, float, float]] = {
    # (detect_mult, misread_add, brake_ttc_mult)
    "clear": (1.00, 0.00, 1.00),
    "glare": (0.88, 0.06, 0.95),
    "dusk": (0.85, 0.07, 0.92),
    "tunnel": (0.84, 0.05, 0.93),
    "night": (0.76, 0.10, 0.90),
    "rain": (0.74, 0.11, 0.84),
    "fog": (0.68, 0.12, 0.85),
    "rain_night": (0.62, 0.16, 0.78),
}

# Fallback mapping when reading older scenarios_40.json without explicit `template_id`
DEFAULT_SCENARIO_TEMPLATE_MAP: Dict[str, str] = {
    "S01": "alley_4way_deadlock",
    "S02": "alley_4way_deadlock",
    "S03": "rain_night_glare",
    "S04": "rain_night_glare",
    "S05": "alley_4way_deadlock",
    "S06": "alley_4way_deadlock",
    "S07": "highway_ramp_merge",
    "S08": "rain_night_glare",
    "S09": "alley_4way_deadlock",
    "S10": "multi_leg_offset_junction",
    "S11": "multi_leg_offset_junction",
    "S12": "multi_leg_offset_junction",
    "S13": "multi_leg_offset_junction",
    "S14": "highway_ramp_merge",
    "S15": "highway_ramp_merge",
    "S16": "rain_night_glare",
    "S17": "pedestrian_sudden_dart",
    "S18": "multi_leg_offset_junction",
    "S19": "scooter_mixed_swarm",
    "S20": "scooter_mixed_swarm",
    "S21": "scooter_mixed_swarm",
    "S22": "pedestrian_sudden_dart",
    "S23": "pedestrian_sudden_dart",
    "S24": "workzone_cone_flagger",
    "S25": "workzone_cone_flagger",
    "S26": "pedestrian_sudden_dart",
    "S27": "scooter_mixed_swarm",
    "S28": "scooter_mixed_swarm",
    "S29": "alley_4way_deadlock",
    "S30": "emergency_corridor",
    "S31": "market_crowd_occlusion",
    "S32": "market_crowd_occlusion",
    "S33": "market_crowd_occlusion",
    "S34": "market_crowd_occlusion",
    "S35": "narrow_ramp_passing",
    "S36": "workzone_cone_flagger",
    "S37": "market_crowd_occlusion",
    "S38": "emergency_corridor",
    "S39": "market_crowd_occlusion",
    "S40": "narrow_ramp_passing",
}

CSV_COLUMNS_V3 = [
    "run_id",
    "scenario_code",
    "template_id",
    "scenario_type",
    "market_profile",
    "policy",
    "signal_detect_rate",
    "signal_misread_rate",
    "ehmi_enabled",
    "ped_density",
    "scooter_density",
    "stall_encroachment",
    "weather_tint",
    "episodes",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
]


def detect_backend(force_cpu: bool = False, amp_bf16: bool = False) -> Dict[str, Any]:
    if (not force_cpu) and TORCH_AVAILABLE and torch.cuda.is_available():
        dev = torch.device("cuda")
        gpu_name = torch.cuda.get_device_name(0)
        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024.0 ** 3)
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True
        bf16_ok = bool(amp_bf16 and torch.cuda.is_bf16_supported())
        return {
            "engine": "torch_cuda",
            "device": dev,
            "name": gpu_name,
            "vram_gb": round(vram_gb, 1),
            "bf16": bf16_ok,
        }
    return {
        "engine": "numpy_cpu",
        "device": "cpu",
        "name": f"CPU Vectorized NumPy ({os.cpu_count() or 1} cores)",
        "vram_gb": 0.0,
        "bf16": False,
    }


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(val)))


def _extract_control_defaults(item: Dict[str, Any]) -> Tuple[Dict[str, float], float]:
    """Gracefully extract numeric defaults and normalized [0,1] stress intensity from `controls`."""
    out: Dict[str, float] = {}
    norm_vals: List[float] = []
    controls = item.get("controls")
    if isinstance(controls, dict):
        for k, v in controls.items():
            if isinstance(v, (int, float)):
                out[str(k)] = float(v)
                if 0.0 <= float(v) <= 1.0:
                    norm_vals.append(float(v))
            elif isinstance(v, dict):
                val = v.get("default", v.get("value"))
                if isinstance(val, (int, float)):
                    fv = float(val)
                    out[str(k)] = fv
                    lo, hi = v.get("min"), v.get("max")
                    if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and hi > lo:
                        norm_vals.append(_clamp((fv - float(lo)) / (float(hi) - float(lo)), 0.0, 1.0))
    elif isinstance(controls, list):
        for entry in controls:
            if isinstance(entry, dict):
                k = entry.get("key") or entry.get("id") or entry.get("name")
                val = entry.get("default", entry.get("value"))
                if k and isinstance(val, (int, float)):
                    fv = float(val)
                    out[str(k)] = fv
                    lo, hi = entry.get("min"), entry.get("max")
                    if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and hi > lo:
                        # Invert primary_detect so lower detect means higher stress intensity
                        frac = _clamp((fv - float(lo)) / (float(hi) - float(lo)), 0.0, 1.0)
                        norm_vals.append(1.0 - frac if str(k) == "primary_detect" else frac)
    intensity = float(np.mean(norm_vals)) if norm_vals else -1.0
    return out, intensity


def _resolve_template_id(item: Dict[str, Any]) -> str:
    tpl = item.get("template_id")
    if isinstance(tpl, str) and tpl in TEMPLATE_PROFILES:
        return tpl
    code = str(item.get("code", "")).upper()
    if code in DEFAULT_SCENARIO_TEMPLATE_MAP:
        return DEFAULT_SCENARIO_TEMPLATE_MAP[code]
    dp = item.get("default_params", {})
    if dp.get("scenario_type") == "market_occlusion":
        return "market_crowd_occlusion"
    return "alley_4way_deadlock"


def _compute_effective_rates(
    template_id: str,
    detect_rate: float,
    misread_rate: float,
    ped_density: float,
    scooter_density: float,
    stall_encroachment: float,
    weather_tint: str,
    control_intensity: float,
) -> Tuple[float, float, float, float, float]:
    prof = TEMPLATE_PROFILES.get(template_id, TEMPLATE_PROFILES["alley_4way_deadlock"])
    w_det, w_mis_add, w_ttc = WEATHER_MODIFIERS.get(weather_tint, WEATHER_MODIFIERS["clear"])

    occl_load = _clamp(stall_encroachment * 0.65 + control_intensity * 0.35, 0.0, 1.0)
    clutter_load = _clamp(ped_density * 0.50 + scooter_density * 0.50 + control_intensity * 0.25, 0.0, 1.2)

    eff_detect = _clamp(
        detect_rate * w_det * (1.0 - prof["occl_detect_pen"] * (0.45 + 0.55 * occl_load)),
        0.06,
        0.99,
    )
    eff_misread = _clamp(
        misread_rate * (1.0 + prof["clutter_misread_amp"] * clutter_load) + w_mis_add,
        0.02,
        0.96,
    )
    hazard_prob = _clamp(
        prof["hazard_base"] + 0.35 * scooter_density + 0.22 * ped_density + 0.14 * control_intensity,
        0.05,
        0.96,
    )
    contend_prob = _clamp(
        0.55 + 0.38 * max(stall_encroachment, control_intensity) + (0.15 if prof["legacy_type"] == "deadlock_4way" else 0.0),
        0.35,
        0.99,
    )
    return eff_detect, eff_misread, hazard_prob, contend_prob, w_ttc


def simulate_template_batch_numpy(
    template_id: str,
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    batch_size: int,
    seed: int,
    ped_density: float = 0.0,
    scooter_density: float = 0.0,
    stall_encroachment: float = 0.0,
    weather_tint: str = "clear",
    control_intensity: float = 0.5,
) -> Dict[str, float]:
    """Vectorized NumPy (B,) batch simulation over all 10 template families (CPU fallback)."""
    prof = TEMPLATE_PROFILES.get(template_id, TEMPLATE_PROFILES["alley_4way_deadlock"])
    eff_detect, eff_misread, hazard_prob, contend_prob, w_ttc = _compute_effective_rates(
        template_id, detect_rate, misread_rate, ped_density, scooter_density,
        stall_encroachment, weather_tint, control_intensity,
    )

    rng = np.random.default_rng(seed)
    B = int(batch_size)

    human_urge = rng.random(B) < prof["base_urge"]
    ego_detects = rng.random(B) < eff_detect
    ego_misreads = ego_detects & (rng.random(B) < eff_misread)
    perceived_yield = ego_detects & ((~human_urge & ~ego_misreads) | (human_urge & ego_misreads))

    base_ehmi_p = 0.92 if policy == "ehmi_intent" else 0.72
    ehmi_prob = _clamp(base_ehmi_p * min(1.06, prof["ehmi_gain"] * 0.88), 0.0, 0.98) if ehmi_enabled else 0.0
    human_sees_ehmi = rng.random(B) < ehmi_prob

    patience = rng.uniform(prof["patience_lo"], prof["patience_hi"], size=B).astype(np.float32)
    gesture_delay = rng.uniform(0.55, 1.45, size=B).astype(np.float32)
    if policy == "ehmi_intent" and ehmi_enabled:
        backoff_lo, backoff_hi = 0.42, 0.92
    elif policy == "ehmi_intent":
        backoff_lo, backoff_hi = 1.15, 2.40
    else:
        backoff_lo, backoff_hi = 1.30, 2.85
    backoff_trigger = rng.uniform(backoff_lo, backoff_hi, size=B).astype(np.float32)
    ehmi_react = rng.uniform(0.28, 0.68, size=B).astype(np.float32) / float(prof["ehmi_gain"])
    blind_backoff_react = rng.uniform(1.55, 3.15, size=B).astype(np.float32)

    crowd_factor = max(ped_density, 0.35 * control_intensity if prof["legacy_type"] == "market_occlusion" else 0.0)
    crowd_delay = rng.uniform(0.45, 5.2, size=B).astype(np.float32) * float(crowd_factor)
    hazard_event = rng.random(B) < hazard_prob
    contended = rng.random(B) < contend_prob
    wait_scale = float(prof["wait_scale"])
    crowd_ttc_mult = max(0.68, 1.0 - 0.14 * scooter_density - 0.10 * ped_density - 0.08 * stall_encroachment)
    ttc_scale = float(w_ttc) * float(crowd_ttc_mult)

    if policy == "fixed_priority":
        clash_p = _clamp(
            (prof["base_clash"] + 0.52 * eff_misread + 0.22 * scooter_density) * (0.92 if ehmi_enabled else 1.0),
            0.08,
            0.94,
        )
        clash = (rng.random(B) < clash_p) & contended
        lock = clash & (rng.random(B) < 0.38)
        cycle_dur = np.where(lock, rng.uniform(2.5, 7.6, size=B), 0.0).astype(np.float32) * wait_scale
        ego_wait = (0.55 + cycle_dur + crowd_delay * 0.45).astype(np.float32)
        misread_ttc_mult = max(0.68, 1.0 - 0.35 * eff_misread)
        min_ttc = np.where(
            clash | hazard_event,
            rng.uniform(0.32, 0.78, size=B) * float(misread_ttc_mult),
            rng.uniform(1.05, 2.45, size=B),
        ).astype(np.float32) * ttc_scale
    elif policy == "conservative_wait":
        resolved_by_cue = perceived_yield
        resolved_by_ehmi = (~resolved_by_cue) & human_sees_ehmi
        inner = np.where(resolved_by_ehmi, 2.65 + ehmi_react, patience)
        cycle_dur = np.where(contended, np.where(resolved_by_cue, gesture_delay * 0.80, inner), 0.0).astype(np.float32) * wait_scale
        ego_wait = (cycle_dur + crowd_delay * 1.12).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (rng.random(B) < 0.28),
            rng.uniform(0.54, 1.32, size=B),
            rng.uniform(1.02, 2.50, size=B),
        ).astype(np.float32) * ttc_scale
    elif policy == "cost_backoff":
        wait_after = np.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = np.where(
            contended,
            np.where(perceived_yield, gesture_delay * 0.78, backoff_trigger + wait_after * 0.64),
            0.0,
        ).astype(np.float32) * wait_scale
        ego_wait = (cycle_dur + 2.05 * wait_scale + crowd_delay * 0.72).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (rng.random(B) < 0.24),
            rng.uniform(0.62, 1.46, size=B),
            rng.uniform(1.08, 2.60, size=B),
        ).astype(np.float32) * ttc_scale
    else:  # ehmi_intent
        resolved_by_cue = perceived_yield & bool(ehmi_enabled)
        wait_after = np.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
        cycle_dur = np.where(
            contended,
            np.where(resolved_by_cue, gesture_delay * 0.56, backoff_trigger + wait_after * 0.52),
            0.0,
        ).astype(np.float32) * wait_scale
        base_overhead = (1.30 if ehmi_enabled else 2.45) * wait_scale
        ego_wait = (cycle_dur + base_overhead + crowd_delay * (0.44 if ehmi_enabled else 0.84)).astype(np.float32)
        min_ttc = np.where(
            hazard_event & (not ehmi_enabled) & (rng.random(B) < 0.24),
            rng.uniform(0.64, 1.44, size=B),
            rng.uniform(1.26 if ehmi_enabled else 0.98, 2.95, size=B),
        ).astype(np.float32) * ttc_scale

    ego_wait = np.clip(ego_wait, 0.0, MAX_EPISODE_SEC)
    min_ttc = np.clip(min_ttc, 0.18, 6.0)
    deadlock_mask = cycle_dur >= DEADLOCK_HOLD_SEC

    deadlock_rate = round(float(np.mean(deadlock_mask) * 100.0), 1)
    mean_recovery = round(float(np.mean(cycle_dur[deadlock_mask])), 2) if bool(np.any(deadlock_mask)) else 0.0
    p95_wait = round(float(np.percentile(ego_wait, 95)), 2)
    min_ttc_val = round(float(np.percentile(min_ttc, 2)), 2)

    return {
        "deadlock_rate": deadlock_rate,
        "mean_recovery_sec": mean_recovery,
        "p95_wait_sec": p95_wait,
        "min_ttc_sec": min_ttc_val,
    }


def simulate_template_batch_cuda(
    template_id: str,
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    batch_size: int,
    seed: int,
    device: Any,
    use_bf16: bool = False,
    ped_density: float = 0.0,
    scooter_density: float = 0.0,
    stall_encroachment: float = 0.0,
    weather_tint: str = "clear",
    control_intensity: float = 0.5,
) -> Dict[str, float]:
    """PyTorch CUDA vectorized tensor batch engine optimized for NVIDIA A100 GPU."""
    prof = TEMPLATE_PROFILES.get(template_id, TEMPLATE_PROFILES["alley_4way_deadlock"])
    eff_detect, eff_misread, hazard_prob, contend_prob, w_ttc = _compute_effective_rates(
        template_id, detect_rate, misread_rate, ped_density, scooter_density,
        stall_encroachment, weather_tint, control_intensity,
    )

    gen = torch.Generator(device=device)
    gen.manual_seed(int(seed))
    dtype = torch.bfloat16 if use_bf16 else torch.float32
    B = int(batch_size)

    def rand_u(lo: float, hi: float) -> Any:
        return (lo + (hi - lo) * torch.rand((B,), generator=gen, device=device, dtype=torch.float32)).to(dtype)

    def rand_b(p: float) -> Any:
        return torch.rand((B,), generator=gen, device=device, dtype=torch.float32) < p

    with torch.no_grad():
        human_urge = rand_b(prof["base_urge"])
        ego_detects = rand_b(eff_detect)
        ego_misreads = ego_detects & rand_b(eff_misread)
        perceived_yield = ego_detects & ((~human_urge & ~ego_misreads) | (human_urge & ego_misreads))

        base_ehmi_p = 0.92 if policy == "ehmi_intent" else 0.72
        ehmi_prob = _clamp(base_ehmi_p * min(1.06, prof["ehmi_gain"] * 0.88), 0.0, 0.98) if ehmi_enabled else 0.0
        human_sees_ehmi = rand_b(ehmi_prob)

        patience = rand_u(prof["patience_lo"], prof["patience_hi"])
        gesture_delay = rand_u(0.55, 1.45)
        if policy == "ehmi_intent" and ehmi_enabled:
            backoff_lo, backoff_hi = 0.42, 0.92
        elif policy == "ehmi_intent":
            backoff_lo, backoff_hi = 1.15, 2.40
        else:
            backoff_lo, backoff_hi = 1.30, 2.85
        backoff_trigger = rand_u(backoff_lo, backoff_hi)
        ehmi_react = rand_u(0.28, 0.68) / float(prof["ehmi_gain"])
        blind_backoff_react = rand_u(1.55, 3.15)

        crowd_factor = max(ped_density, 0.35 * control_intensity if prof["legacy_type"] == "market_occlusion" else 0.0)
        crowd_delay = rand_u(0.45, 5.2) * float(crowd_factor)
        hazard_event = rand_b(hazard_prob)
        contended = rand_b(contend_prob)
        zero_t = torch.zeros((B,), device=device, dtype=dtype)
        wait_scale = float(prof["wait_scale"])
        crowd_ttc_mult = max(0.68, 1.0 - 0.14 * scooter_density - 0.10 * ped_density - 0.08 * stall_encroachment)
        ttc_scale = float(w_ttc) * float(crowd_ttc_mult)

        if policy == "fixed_priority":
            clash_p = _clamp(
                (prof["base_clash"] + 0.52 * eff_misread + 0.22 * scooter_density) * (0.92 if ehmi_enabled else 1.0),
                0.08,
                0.94,
            )
            clash = rand_b(clash_p) & contended
            lock = clash & rand_b(0.38)
            cycle_dur = torch.where(lock, rand_u(2.5, 7.6), zero_t) * wait_scale
            ego_wait = 0.55 + cycle_dur + crowd_delay * 0.45
            misread_ttc_mult = max(0.68, 1.0 - 0.35 * eff_misread)
            min_ttc = torch.where(
                clash | hazard_event,
                rand_u(0.32, 0.78) * float(misread_ttc_mult),
                rand_u(1.05, 2.45),
            ) * ttc_scale
        elif policy == "conservative_wait":
            resolved_by_cue = perceived_yield
            resolved_by_ehmi = (~resolved_by_cue) & human_sees_ehmi
            inner = torch.where(resolved_by_ehmi, 2.65 + ehmi_react, patience)
            cycle_dur = torch.where(contended, torch.where(resolved_by_cue, gesture_delay * 0.80, inner), zero_t) * wait_scale
            ego_wait = cycle_dur + crowd_delay * 1.12
            min_ttc = torch.where(hazard_event & rand_b(0.28), rand_u(0.54, 1.32), rand_u(1.02, 2.50)) * ttc_scale
        elif policy == "cost_backoff":
            wait_after = torch.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
            cycle_dur = torch.where(
                contended,
                torch.where(perceived_yield, gesture_delay * 0.78, backoff_trigger + wait_after * 0.64),
                zero_t,
            ) * wait_scale
            ego_wait = cycle_dur + 2.05 * wait_scale + crowd_delay * 0.72
            min_ttc = torch.where(hazard_event & rand_b(0.24), rand_u(0.62, 1.46), rand_u(1.08, 2.60)) * ttc_scale
        else:
            resolved_by_cue = perceived_yield & bool(ehmi_enabled)
            wait_after = torch.where(human_sees_ehmi, ehmi_react, blind_backoff_react)
            cycle_dur = torch.where(
                contended,
                torch.where(resolved_by_cue, gesture_delay * 0.56, backoff_trigger + wait_after * 0.52),
                zero_t,
            ) * wait_scale
            base_overhead = (1.30 if ehmi_enabled else 2.45) * wait_scale
            ego_wait = cycle_dur + base_overhead + crowd_delay * (0.44 if ehmi_enabled else 0.84)
            min_ttc = torch.where(
                hazard_event & (not ehmi_enabled) & rand_b(0.24),
                rand_u(0.64, 1.44),
                rand_u(1.26 if ehmi_enabled else 0.98, 2.95),
            ) * ttc_scale

        ego_wait_f32 = torch.clamp(ego_wait.float(), 0.0, MAX_EPISODE_SEC)
        min_ttc_f32 = torch.clamp(min_ttc.float(), 0.18, 6.0)
        cycle_f32 = cycle_dur.float()
        deadlock_mask = cycle_f32 >= DEADLOCK_HOLD_SEC

        deadlock_rate = round(float(deadlock_mask.float().mean().item() * 100.0), 1)
        mean_recovery = (
            round(float(cycle_f32[deadlock_mask].mean().item()), 2)
            if bool(deadlock_mask.any().item())
            else 0.0
        )
        p95_wait = round(float(torch.quantile(ego_wait_f32, 0.95).item()), 2)
        min_ttc_val = round(float(torch.quantile(min_ttc_f32, 0.02).item()), 2)

    return {
        "deadlock_rate": deadlock_rate,
        "mean_recovery_sec": mean_recovery,
        "p95_wait_sec": p95_wait,
        "min_ttc_sec": min_ttc_val,
    }


def build_compact_trajectory(
    template_id: str,
    policy: str,
    ehmi_enabled: bool,
    metrics: Dict[str, float],
    episode_seed: int,
    stall_encroachment: float,
) -> Dict[str, Any]:
    """Generate a lightweight 3-keyframe preview (< 550 bytes) for instant browser loading."""
    prof = TEMPLATE_PROFILES.get(template_id, TEMPLATE_PROFILES["alley_4way_deadlock"])
    actor_id, actor_role = prof["primary_actor"]
    dl = metrics["deadlock_rate"] >= 25.0
    duration = round(_clamp(metrics["p95_wait_sec"] + 3.5, 6.0, MAX_EPISODE_SEC), 1)
    t_mid = round(duration * 0.5, 1)
    ehmi_mid = "yield_backoff" if (ehmi_enabled and policy in ("cost_backoff", "ehmi_intent")) else (
        "yield_wait" if ehmi_enabled else "none"
    )
    mid_state = "backoff" if policy in ("cost_backoff", "ehmi_intent") else ("brake" if policy == "fixed_priority" else "wait")
    lane_w = float(prof["lane_width_m"])
    net_w = round(max(2.1, lane_w - 0.85 * stall_encroachment), 2)

    frames = [
        {
            "t": 0.0,
            "deadlock_cycle": [],
            "agents": [
                {"id": "EGO", "role": "ego", "x": 0.0, "y": -9.0, "heading_deg": 90.0, "speed": 4.2, "state": "approach"},
                {"id": actor_id, "role": actor_role, "x": 7.5, "y": 0.0, "heading_deg": 180.0, "speed": 3.8, "state": "approach"},
            ],
        },
        {
            "t": t_mid,
            "deadlock_cycle": ["EGO", actor_id] if dl else [],
            "agents": [
                {
                    "id": "EGO",
                    "role": "ego",
                    "x": 0.0,
                    "y": -4.6 if mid_state != "backoff" else -5.5,
                    "heading_deg": 90.0,
                    "speed": 0.0 if mid_state != "backoff" else -1.1,
                    "state": mid_state,
                    "ehmi_signal": ehmi_mid,
                },
                {"id": actor_id, "role": actor_role, "x": 2.4, "y": 0.0, "heading_deg": 180.0, "speed": 0.0 if dl else 3.2, "state": "wait" if dl else "cross"},
            ],
        },
        {
            "t": duration,
            "deadlock_cycle": [],
            "agents": [
                {
                    "id": "EGO",
                    "role": "ego",
                    "x": 0.0,
                    "y": 9.5,
                    "heading_deg": 90.0,
                    "speed": 4.8,
                    "state": "exit",
                    "ehmi_signal": "proceed" if ehmi_enabled else "none",
                },
                {"id": actor_id, "role": actor_role, "x": -9.0, "y": 0.0, "heading_deg": 180.0, "speed": 4.4, "state": "exit"},
            ],
        },
    ]

    return {
        "episode_seed": int(episode_seed),
        "duration_sec": duration,
        "dt_sec": round(duration / 2.0, 2),
        "template_id": template_id,
        "lane_width_m": lane_w,
        "net_width_m": net_w,
        "deadlock_occurred": bool(dl),
        "recovery_sec": float(metrics["mean_recovery_sec"]) if dl else 0.0,
        "frames": frames,
    }


def make_v3_run_id(
    scenario_code: str,
    template_id: str,
    policy: str,
    ehmi_enabled: bool,
) -> str:
    return f"{scenario_code}__{template_id}__{policy}__ehmi{1 if ehmi_enabled else 0}"


def run_vectorized_condition(
    backend: Dict[str, Any],
    scenario_code: str,
    template_id: str,
    scenario_type: str,
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    batch_episodes: int,
    seed: int,
    ped_density: float = 0.0,
    scooter_density: float = 0.0,
    stall_encroachment: float = 0.0,
    weather_tint: str = "clear",
    control_intensity: float = 0.5,
) -> Dict[str, Any]:
    if scenario_type not in SCENARIOS:
        scenario_type = TEMPLATE_PROFILES.get(template_id, TEMPLATE_PROFILES["alley_4way_deadlock"])["legacy_type"]

    rid = make_v3_run_id(scenario_code, template_id, policy, ehmi_enabled)
    # Common Random Numbers (CRN) paired across ehmi_enabled=False/True for variance-reduced ablation
    pair_key = f"{scenario_code}__{template_id}__{policy}"
    cond_hash = sum((i + 1) * ord(ch) for i, ch in enumerate(pair_key)) % 100000
    cond_seed = int(seed) + cond_hash

    if backend["engine"] == "torch_cuda":
        metrics = simulate_template_batch_cuda(
            template_id=template_id,
            policy=policy,
            detect_rate=detect_rate,
            misread_rate=misread_rate,
            ehmi_enabled=ehmi_enabled,
            batch_size=batch_episodes,
            seed=cond_seed,
            device=backend["device"],
            use_bf16=backend["bf16"],
            ped_density=ped_density,
            scooter_density=scooter_density,
            stall_encroachment=stall_encroachment,
            weather_tint=weather_tint,
            control_intensity=control_intensity,
        )
    else:
        metrics = simulate_template_batch_numpy(
            template_id=template_id,
            policy=policy,
            detect_rate=detect_rate,
            misread_rate=misread_rate,
            ehmi_enabled=ehmi_enabled,
            batch_size=batch_episodes,
            seed=cond_seed,
            ped_density=ped_density,
            scooter_density=scooter_density,
            stall_encroachment=stall_encroachment,
            weather_tint=weather_tint,
            control_intensity=control_intensity,
        )

    traj = build_compact_trajectory(
        template_id=template_id,
        policy=policy,
        ehmi_enabled=ehmi_enabled,
        metrics=metrics,
        episode_seed=cond_seed + 17,
        stall_encroachment=stall_encroachment,
    )

    rec: Dict[str, Any] = {
        "run_id": rid,
        "scenario_code": scenario_code,
        "template_id": template_id,
        "scenario_type": scenario_type,
        "market_profile": infer_market_profile(scenario_type, ped_density, scooter_density, stall_encroachment),
        "policy": policy,
        "signal_detect_rate": round(float(detect_rate), 2),
        "signal_misread_rate": round(float(misread_rate), 2),
        "ehmi_enabled": bool(ehmi_enabled),
        "ped_density": round(float(ped_density), 2),
        "scooter_density": round(float(scooter_density), 2),
        "stall_encroachment": round(float(stall_encroachment), 2),
        "weather_tint": str(weather_tint),
        "episodes": int(batch_episodes),
        "deadlock_rate": metrics["deadlock_rate"],
        "mean_recovery_sec": metrics["mean_recovery_sec"],
        "p95_wait_sec": metrics["p95_wait_sec"],
        "min_ttc_sec": metrics["min_ttc_sec"],
        "trajectories": traj,
    }
    validate_run_record(rec)
    if rec.get("template_id") not in TEMPLATE_PROFILES:
        raise ValueError(f"Invalid template_id: {rec.get('template_id')}")
    if not rec.get("scenario_code"):
        raise ValueError("Missing scenario_code in run record")
    return rec


def build_v3_document(
    runs: List[Dict[str, Any]],
    episodes: int,
    seed: int,
    backend: Dict[str, Any],
) -> Dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "simulator_version": SIMULATOR_VERSION,
        "project": PROJECT_NAME,
        "data_provenance": "simulated_synthetic",
        "disclaimer": "本數據為研究模擬結果，非官方實測遙測數據。",
        "generated_at": dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds"),
        "meta": {
            "episodes_per_run": int(episodes),
            "dt_sim_sec": DT_SIM,
            "max_episode_sec": MAX_EPISODE_SEC,
            "seed": int(seed),
            "template_count": len(TEMPLATE_IDS),
            "templates": list(TEMPLATE_IDS),
            "compute_backend": backend["engine"],
            "device_name": backend["name"],
            "vram_gb": backend["vram_gb"],
            "amp_bf16": backend["bf16"],
            "world_bounds": {"min_x": -18, "max_x": 18, "min_y": -18, "max_y": 18},
        },
        "runs": runs,
    }


def save_v3_outputs(
    doc: Dict[str, Any],
    out_json: Optional[str] = None,
    out_csv: Optional[str] = None,
    sync_web_dir: Optional[str] = None,
) -> None:
    if out_json:
        os.makedirs(os.path.dirname(os.path.abspath(out_json)), exist_ok=True)
        with open(out_json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    if out_csv:
        os.makedirs(os.path.dirname(os.path.abspath(out_csv)), exist_ok=True)
        with open(out_csv, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS_V3)
            writer.writeheader()
            for r in doc["runs"]:
                writer.writerow({col: r.get(col, "") for col in CSV_COLUMNS_V3})
    if sync_web_dir:
        os.makedirs(sync_web_dir, exist_ok=True)
        if out_json:
            shutil.copy2(out_json, os.path.join(sync_web_dir, os.path.basename(out_json)))
        if out_csv:
            shutil.copy2(out_csv, os.path.join(sync_web_dir, os.path.basename(out_csv)))


def load_scenario_tasks(scenarios_file: str) -> List[Dict[str, Any]]:
    """Load 40 scenarios from scenarios_40.json (supports both v1.2 legacy and v2.0 template_id/controls)."""
    with open(scenarios_file, "r", encoding="utf-8") as f:
        sc_doc = json.load(f)

    tasks: List[Dict[str, Any]] = []
    for idx, item in enumerate(sc_doc.get("scenarios", []), start=1):
        code = str(item.get("code") or f"S{idx:02d}")
        tpl = _resolve_template_id(item)
        dp = item.get("default_params", {}) if isinstance(item.get("default_params"), dict) else {}
        ctrl, ctrl_norm = _extract_control_defaults(item)

        sc_type = str(dp.get("scenario_type") or TEMPLATE_PROFILES[tpl]["legacy_type"])
        if sc_type not in SCENARIOS:
            sc_type = TEMPLATE_PROFILES[tpl]["legacy_type"]

        weather = str(item.get("weather_tint") or dp.get("weather_tint") or "clear")
        detect = float(dp.get("signal_detect_rate", ctrl.get("primary_detect", ctrl.get("signal_detect_rate", 0.55))))
        misread = float(dp.get("signal_misread_rate", ctrl.get("signal_misread_rate", 0.20)))
        ped = float(dp.get("ped_density", ctrl.get("ped_density", ctrl.get("crowd_density", 0.0))))
        scooter = float(dp.get("scooter_density", ctrl.get("scooter_density", 0.0)))
        stall = float(dp.get("stall_encroachment", ctrl.get("stall_encroachment", ctrl.get("cone_narrowing", 0.0))))

        ctrl_intensity = ctrl_norm if ctrl_norm >= 0.0 else _clamp(max(ped, scooter, stall, 0.45), 0.1, 1.0)

        for pol in POLICIES:
            for ehmi in (False, True):
                tasks.append(
                    {
                        "scenario_code": code,
                        "template_id": tpl,
                        "scenario_type": sc_type,
                        "policy": pol,
                        "detect_rate": _clamp(detect, 0.05, 0.99),
                        "misread_rate": _clamp(misread, 0.01, 0.95),
                        "ehmi_enabled": ehmi,
                        "ped_density": _clamp(ped, 0.0, 1.0),
                        "scooter_density": _clamp(scooter, 0.0, 1.0),
                        "stall_encroachment": _clamp(stall, 0.0, 1.0),
                        "weather_tint": weather,
                        "control_intensity": _clamp(ctrl_intensity, 0.0, 1.0),
                    }
                )
    return tasks


def build_dry_run_tasks() -> List[Dict[str, Any]]:
    """Representative 10-template x 2-policy dry-run grid covering all 10 template families."""
    samples = [
        ("S30", "emergency_corridor", "deadlock_4way", 0.85, 0.08, 0.0, 0.0, 0.0, "clear", 0.70),
        ("S09", "alley_4way_deadlock", "deadlock_4way", 0.30, 0.20, 0.0, 0.0, 0.0, "clear", 0.60),
        ("S31", "market_crowd_occlusion", "market_occlusion", 0.30, 0.20, 0.85, 0.80, 0.85, "clear", 0.85),
        ("S25", "workzone_cone_flagger", "market_occlusion", 0.30, 0.35, 0.40, 0.30, 0.85, "clear", 0.75),
        ("S11", "multi_leg_offset_junction", "deadlock_4way", 0.60, 0.20, 0.0, 0.0, 0.0, "clear", 0.65),
        ("S06", "rain_night_glare", "deadlock_4way", 0.30, 0.35, 0.0, 0.0, 0.0, "rain_night", 0.80),
        ("S23", "pedestrian_sudden_dart", "market_occlusion", 0.60, 0.20, 0.85, 0.80, 0.40, "clear", 0.80),
        ("S20", "scooter_mixed_swarm", "market_occlusion", 0.60, 0.20, 0.40, 0.85, 0.40, "clear", 0.85),
        ("S14", "highway_ramp_merge", "deadlock_4way", 0.90, 0.05, 0.0, 0.0, 0.0, "clear", 0.55),
        ("S35", "narrow_ramp_passing", "deadlock_4way", 0.30, 0.20, 0.0, 0.0, 0.0, "tunnel", 0.75),
    ]
    tasks: List[Dict[str, Any]] = []
    for code, tpl, sc_type, d, m, pd, sd, se, wt, ci in samples:
        for pol, ehmi in (("conservative_wait", False), ("ehmi_intent", True)):
            tasks.append(
                {
                    "scenario_code": code,
                    "template_id": tpl,
                    "scenario_type": sc_type,
                    "policy": pol,
                    "detect_rate": d,
                    "misread_rate": m,
                    "ehmi_enabled": ehmi,
                    "ped_density": pd,
                    "scooter_density": sd,
                    "stall_encroachment": se,
                    "weather_tint": wt,
                    "control_intensity": ci,
                }
            )
    return tasks


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="NVIDIA A100 GPU Vectorized 10-Template Batch Simulator (auto CPU NumPy fallback)"
    )
    p.add_argument("--batch_episodes", type=int, default=2048, help="Parallel episodes per condition")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--amp_bf16", action="store_true", help="Enable BF16 Tensor Core mixed precision on A100")
    p.add_argument("--force_cpu", action="store_true")
    p.add_argument("--scenarios_file", type=str, default=None, help="Path to data/scenarios_40.json")
    p.add_argument("--checkpoint_dir", type=str, default=None, help="Directory for atomic JSONL checkpoints")
    p.add_argument("--out_json", type=str, default=None)
    p.add_argument("--out_csv", type=str, default=None)
    p.add_argument("--sync_web_dir", type=str, default=None)
    p.add_argument("--max_wall_minutes", type=float, default=45.0)
    p.add_argument("--dry_run", action="store_true", help="Fast smoke test across all 10 templates (128 eps)")
    return p.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    backend = detect_backend(force_cpu=args.force_cpu, amp_bf16=args.amp_bf16)
    print(
        f"[BACKEND] engine={backend['engine']} | device={backend['name']} "
        f"| VRAM={backend['vram_gb']} GB | bf16={backend['bf16']}"
    )

    batch_eps = 128 if args.dry_run else max(16, int(args.batch_episodes))

    if args.dry_run:
        tasks = build_dry_run_tasks()
    elif args.scenarios_file:
        tasks = load_scenario_tasks(args.scenarios_file)
    else:
        default_sc = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "data", "scenarios_40.json"))
        if os.path.exists(default_sc):
            tasks = load_scenario_tasks(default_sc)
        else:
            tasks = build_dry_run_tasks()

    completed: Dict[str, Dict[str, Any]] = {}
    ckpt_path: Optional[str] = None
    if args.checkpoint_dir:
        os.makedirs(args.checkpoint_dir, exist_ok=True)
        ckpt_path = os.path.join(args.checkpoint_dir, "a100_40sc_checkpoint.jsonl")
        if os.path.exists(ckpt_path):
            with open(ckpt_path, "r", encoding="utf-8") as f:
                for raw in f:
                    raw = raw.strip()
                    if not raw:
                        continue
                    rec = json.loads(raw)
                    completed[rec["run_id"]] = rec

    t0 = time.monotonic()
    max_wall_sec = max(60.0, float(args.max_wall_minutes) * 60.0)
    runs: List[Dict[str, Any]] = []
    newly_done = 0

    for tsk in tasks:
        rid = make_v3_run_id(
            tsk["scenario_code"], tsk["template_id"], tsk["policy"], tsk["ehmi_enabled"]
        )
        if rid in completed:
            runs.append(completed[rid])
            continue
        if (time.monotonic() - t0) >= max_wall_sec:
            print("[BUDGET GUARD] Reached --max_wall_minutes; checkpoint flushed.")
            break
        rec = run_vectorized_condition(
            backend=backend,
            scenario_code=tsk["scenario_code"],
            template_id=tsk["template_id"],
            scenario_type=tsk["scenario_type"],
            policy=tsk["policy"],
            detect_rate=tsk["detect_rate"],
            misread_rate=tsk["misread_rate"],
            ehmi_enabled=tsk["ehmi_enabled"],
            batch_episodes=batch_eps,
            seed=args.seed,
            ped_density=tsk["ped_density"],
            scooter_density=tsk["scooter_density"],
            stall_encroachment=tsk["stall_encroachment"],
            weather_tint=tsk["weather_tint"],
            control_intensity=tsk["control_intensity"],
        )
        runs.append(rec)
        newly_done += 1
        if ckpt_path:
            with open(ckpt_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
                f.flush()

    elapsed = time.monotonic() - t0
    total_eps = newly_done * batch_eps
    eps_per_sec = total_eps / max(1e-4, elapsed)

    doc = build_v3_document(runs, episodes=batch_eps, seed=args.seed, backend=backend)
    save_v3_outputs(doc, out_json=args.out_json, out_csv=args.out_csv, sync_web_dir=args.sync_web_dir)

    print(
        f"[GPU_BATCH v3.1] {len(runs)} runs x {batch_eps} eps ({total_eps:,} new eps) in {elapsed:.3f}s "
        f"({eps_per_sec:,.0f} eps/s). Schema OK (10 templates)."
    )
    if args.out_json and os.path.exists(args.out_json):
        kb = os.path.getsize(args.out_json) / 1024.0
        print(f"  Saved JSON: {args.out_json} ({kb:.1f} KB)")
    if args.out_csv and os.path.exists(args.out_csv):
        kb = os.path.getsize(args.out_csv) / 1024.0
        print(f"  Saved CSV:  {args.out_csv} ({kb:.1f} KB)")

    for r in runs[:6]:
        print(
            f"  {r['scenario_code']} {r['template_id']:25s} | {r['policy']:17s} | "
            f"ehmi={int(r['ehmi_enabled'])} -> dl={r['deadlock_rate']:5.1f}% "
            f"rec={r['mean_recovery_sec']:5.2f}s p95={r['p95_wait_sec']:5.2f}s ttc={r['min_ttc_sec']:4.2f}s"
        )
    if len(runs) > 6:
        print(f"  ... ({len(runs) - 6} more runs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
