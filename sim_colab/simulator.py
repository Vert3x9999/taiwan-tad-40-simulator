#!/usr/bin/env python3
"""
Taiwan Narrow Alley Social Navigation & eHMI Stress Testbed Simulator (v2.0.0).

Self-contained 2D micro-simulation engine (stdlib + NumPy) modeling:
  1. `deadlock_4way`: Unsignalized single-lane 4-way Taiwan alley cyclic wait.
  2. `market_occlusion`: High-pressure Taiwan traditional market corridor with:
     - Ultra-dense non-linear pedestrians (`pair_walk`, `sudden_uturn`,
       `stall_linger`, `occlusion_dart`).
     - Taiwan mixed-traffic scooters (`slow_follow`, `lane_filter`,
       `curb_parked`, `sudden_cutin`).
     - Protruding roadside stalls, dynamic vendor carts, umbrellas, and wide
       geometric vision occlusion sectors (`occlusion_zones`).
     - Intensified non-verbal signal misread and pedestrian-priority vs.
       anti-deadlock conflict.

Includes bounded-loop anti-hang safety, `--dry_run` extreme-density verification,
schema validation, and optional direct sync to `web/public/data/`.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import os
import shutil
import sys
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

SCHEMA_VERSION = "1.2.0"
SIMULATOR_VERSION = "2.1.0"
PROJECT_NAME = "taiwan-alley-social-nav-ehmi-bench"

SCENARIOS = ("deadlock_4way", "market_occlusion")
POLICIES = ("fixed_priority", "conservative_wait", "cost_backoff", "ehmi_intent")

MARKET_PROFILES: Dict[str, Tuple[float, float, float]] = {
    "normal": (0.40, 0.30, 0.40),
    "peak": (0.85, 0.80, 0.85),
}

REQUIRED_RUN_KEYS = (
    "scenario_type",
    "policy",
    "signal_detect_rate",
    "signal_misread_rate",
    "ehmi_enabled",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
    "trajectories",
)

CSV_COLUMNS = [
    "run_id",
    "scenario_type",
    "market_profile",
    "policy",
    "signal_detect_rate",
    "signal_misread_rate",
    "ehmi_enabled",
    "ped_density",
    "scooter_density",
    "stall_encroachment",
    "episodes",
    "deadlock_rate",
    "mean_recovery_sec",
    "p95_wait_sec",
    "min_ttc_sec",
]

DT_SIM = 0.1
DT_FRAME = 1.5
MAX_EPISODE_SEC = 28.0
MAX_STEPS = int(round(MAX_EPISODE_SEC / DT_SIM))
DEADLOCK_HOLD_SEC = 2.4
MAX_PEDS = 14
MAX_SCOOTERS = 7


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


def make_run_id(
    scenario_type: str,
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    ped_density: float = 0.0,
    scooter_density: float = 0.0,
    stall_encroachment: float = 0.0,
) -> str:
    base = (
        f"{scenario_type}__{policy}"
        f"__d{detect_rate:.2f}__m{misread_rate:.2f}__ehmi{1 if ehmi_enabled else 0}"
    )
    if scenario_type == "market_occlusion":
        prof = infer_market_profile(scenario_type, ped_density, scooter_density, stall_encroachment)
        if prof in MARKET_PROFILES:
            return f"{base}__{prof}"
        return f"{base}__p{ped_density:.2f}_s{scooter_density:.2f}_e{stall_encroachment:.2f}"
    return base


def _compact_agent(
    aid: str,
    role: str,
    x: float,
    y: float,
    heading_deg: float,
    speed: float,
    state: str,
    gesture: str = "none",
    ehmi_signal: str = "none",
    occluded: bool = False,
    wait_sec: float = 0.0,
    behavior: str = "",
    pair_id: str = "",
) -> Dict[str, Any]:
    obj: Dict[str, Any] = {
        "id": aid,
        "role": role,
        "x": round(x, 1),
        "y": round(y, 1),
        "heading_deg": round(heading_deg, 1),
        "speed": round(speed, 1),
        "state": state,
    }
    if gesture and gesture != "none":
        obj["gesture"] = gesture
    if ehmi_signal and ehmi_signal != "none":
        obj["ehmi_signal"] = ehmi_signal
    if occluded:
        obj["occluded"] = True
    if wait_sec >= 0.1:
        obj["wait_sec"] = round(wait_sec, 1)
    if behavior:
        obj["behavior"] = behavior
    if pair_id:
        obj["pair_id"] = pair_id
    return obj


def validate_run_record(rec: Dict[str, Any]) -> None:
    missing = [k for k in REQUIRED_RUN_KEYS if k not in rec]
    if missing:
        raise ValueError(f"Run record missing required keys: {missing}")
    if rec["scenario_type"] not in SCENARIOS:
        raise ValueError(f"Invalid scenario_type: {rec['scenario_type']}")
    if rec["policy"] not in POLICIES:
        raise ValueError(f"Invalid policy: {rec['policy']}")
    if not (0.0 <= float(rec["signal_detect_rate"]) <= 1.0):
        raise ValueError("signal_detect_rate must be in [0, 1]")
    if not (0.0 <= float(rec["signal_misread_rate"]) <= 1.0):
        raise ValueError("signal_misread_rate must be in [0, 1]")
    if not isinstance(rec["ehmi_enabled"], bool):
        raise ValueError("ehmi_enabled must be bool")
    if not isinstance(rec["trajectories"], dict) or "frames" not in rec["trajectories"]:
        raise ValueError("trajectories must be a dict containing 'frames'")
    if len(rec["trajectories"]["frames"]) == 0:
        raise ValueError("trajectories.frames must be non-empty")


def validate_dataset(doc: Dict[str, Any]) -> None:
    if "runs" not in doc or not isinstance(doc["runs"], list) or len(doc["runs"]) == 0:
        raise ValueError("Dataset must contain non-empty 'runs' list")
    for rec in doc["runs"]:
        validate_run_record(rec)


def find_wait_cycle(edges: List[Dict[str, str]]) -> List[str]:
    """Detect directed cycle of length >= 2 in the Wait-for Graph using bounded DFS."""
    adj: Dict[str, List[str]] = {}
    for e in edges:
        adj.setdefault(e["from"], []).append(e["to"])

    state: Dict[str, int] = {}
    stack: List[str] = []
    pos_in_stack: Dict[str, int] = {}

    def dfs(node: str) -> Optional[List[str]]:
        state[node] = 1
        pos_in_stack[node] = len(stack)
        stack.append(node)
        for nxt in adj.get(node, []):
            st = state.get(nxt, 0)
            if st == 1:
                cycle = stack[pos_in_stack[nxt] :]
                if len(cycle) >= 2:
                    return list(cycle)
            elif st == 0:
                found = dfs(nxt)
                if found:
                    return found
        stack.pop()
        pos_in_stack.pop(node, None)
        state[node] = 2
        return None

    for n in sorted(adj.keys()):
        if state.get(n, 0) == 0:
            cyc = dfs(n)
            if cyc:
                return cyc
    return []


def compute_pair_ttc(
    x1: float,
    y1: float,
    vx1: float,
    vy1: float,
    r1: float,
    x2: float,
    y2: float,
    vx2: float,
    vy2: float,
    r2: float,
) -> float:
    """Analytical minimum time-to-collision between two moving circles (capped at 10.0 s)."""
    dx = x2 - x1
    dy = y2 - y1
    dist_sq = dx * dx + dy * dy
    min_sep = r1 + r2
    dist = math.sqrt(dist_sq)
    if dist <= min_sep + 0.05:
        return 0.20

    dvx = vx2 - vx1
    dvy = vy2 - vy1
    rel_speed_sq = dvx * dvx + dvy * dvy
    if rel_speed_sq < 0.04:
        return 10.0

    dot = dx * dvx + dy * dvy
    if dot >= 0.0:
        return 10.0

    t_cpa = -dot / rel_speed_sq
    if t_cpa > 8.0:
        return 10.0

    cpa_x = dx + dvx * t_cpa
    cpa_y = dy + dvy * t_cpa
    cpa_dist = math.hypot(cpa_x, cpa_y)
    if cpa_dist > min_sep + 0.45:
        return 10.0

    c = dist_sq - (min_sep + 0.2) ** 2
    disc = dot * dot - rel_speed_sq * c
    if disc < 0.0:
        return max(0.25, min(10.0, t_cpa))
    t_hit = (-dot - math.sqrt(disc)) / rel_speed_sq
    if t_hit <= 0.0:
        return max(0.20, min(10.0, t_cpa))
    return max(0.20, min(10.0, t_hit))


def point_in_convex_quad(px: float, py: float, quad: List[List[float]]) -> bool:
    signs = []
    for i in range(4):
        x1, y1 = quad[i]
        x2, y2 = quad[(i + 1) % 4]
        cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)
        if abs(cross) > 1e-9:
            signs.append(cross > 0)
    if not signs:
        return False
    return all(signs) or not any(signs)


def compute_occlusion_polygon(
    cam_x: float,
    cam_y: float,
    occ_x: float,
    occ_y: float,
    occ_r: float,
    ray_len: float = 15.0,
) -> Optional[List[List[float]]]:
    dx = occ_x - cam_x
    dy = occ_y - cam_y
    dist = math.hypot(dx, dy)
    if dist <= occ_r + 0.28 or dist > 17.0 or dx < -0.2:
        return None

    base_angle = math.atan2(dy, dx)
    half_angle = math.asin(min(0.94, occ_r / dist))
    a1 = base_angle - half_angle
    a2 = base_angle + half_angle

    t_dist = math.sqrt(max(0.01, dist * dist - occ_r * occ_r))
    p1x = cam_x + t_dist * math.cos(a1)
    p1y = cam_y + t_dist * math.sin(a1)
    p2x = cam_x + t_dist * math.cos(a2)
    p2y = cam_y + t_dist * math.sin(a2)

    f1x = max(-18.0, min(18.0, cam_x + (t_dist + ray_len) * math.cos(a1)))
    f1y = max(-7.5, min(7.5, cam_y + (t_dist + ray_len) * math.sin(a1)))
    f2x = max(-18.0, min(18.0, cam_x + (t_dist + ray_len) * math.cos(a2)))
    f2y = max(-7.5, min(7.5, cam_y + (t_dist + ray_len) * math.sin(a2)))

    return [
        [round(p1x, 1), round(p1y, 1)],
        [round(f1x, 1), round(f1y, 1)],
        [round(f2x, 1), round(f2y, 1)],
        [round(p2x, 1), round(p2y, 1)],
    ]


# ---------------------------------------------------------------------------
# Scenario 1: deadlock_4way (Taiwan 4-way single-lane unsignalized alley)
# ---------------------------------------------------------------------------


def _agent_world_xy(a: Dict[str, Any]) -> Tuple[float, float]:
    s = a["s"]
    lat_scale = 0.25 if abs(s) < 3.0 else min(1.0, (abs(s) - 3.0) / 3.0 * 0.75 + 0.25)
    lat = a["lat_offset"] * lat_scale
    rx, ry = a["uy"], -a["ux"]
    return a["ux"] * s + rx * lat, a["uy"] * s + ry * lat


def simulate_deadlock_4way_episode(
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    rng: np.random.Generator,
    record_frames: bool = False,
    **_unused: Any,
) -> Dict[str, Any]:
    right_neighbor = {"EGO": "VEH_E", "VEH_E": "VEH_N", "VEH_N": "VEH_W", "VEH_W": "EGO"}
    specs = [
        ("EGO", "av", (0.0, 1.0), 90.0),
        ("VEH_E", "human", (-1.0, 0.0), 180.0),
        ("VEH_N", "human", (0.0, -1.0), 270.0),
        ("VEH_W", "human", (1.0, 0.0), 0.0),
    ]

    agents: Dict[str, Dict[str, Any]] = {}
    for vid, role, (ux, uy), heading in specs:
        start_s = -12.0 - float(rng.uniform(0.0, 1.4))
        v_target = float(rng.uniform(3.9, 4.4))
        gesture_delay = float(rng.uniform(0.6, 1.5))
        g_roll = float(rng.random())
        if g_roll < 0.28:
            true_gesture, true_intent = "hand_wave", "yield"
        elif g_roll < 0.50:
            true_gesture, true_intent = "head_nod", "yield"
        elif g_roll < 0.76:
            true_gesture, true_intent = "flash_yield", "yield"
        else:
            true_gesture, true_intent = "flash_urge", "urge"

        agents[vid] = {
            "id": vid,
            "role": role,
            "ux": ux,
            "uy": uy,
            "lat_offset": 1.05,
            "heading": heading,
            "s": start_s,
            "v": v_target * 0.9,
            "v_target": v_target,
            "state": "approach",
            "wait_sec": 0.0,
            "total_wait_sec": 0.0,
            "gesture": "none",
            "true_gesture": true_gesture,
            "true_intent": true_intent,
            "gesture_delay": gesture_delay,
            "ehmi_signal": "none",
            "patience": float(rng.uniform(7.5, 16.5)),
            "backoff_done": False,
            "backed_s": 0.0,
            "exited": False,
        }

    ego_detects_e = bool(rng.random() < detect_rate)
    ego_misreads_e = bool(ego_detects_e and (rng.random() < misread_rate))
    veh_e_intent = agents["VEH_E"]["true_intent"]
    if ego_detects_e:
        ego_perceived_e = (
            ("urge" if veh_e_intent == "yield" else "yield") if ego_misreads_e else veh_e_intent
        )
    else:
        ego_perceived_e = "unknown"

    ego_backoff_trigger = (
        float(rng.uniform(0.45, 0.95))
        if policy == "ehmi_intent"
        else float(rng.uniform(1.3, 2.9))
    )
    ehmi_comp_prob = 0.94 if policy == "ehmi_intent" else 0.72
    human_sees_ehmi = bool(ehmi_enabled and (rng.random() < ehmi_comp_prob))
    ehmi_react_delay = float(rng.uniform(0.3, 0.65))
    blind_backoff_react = float(rng.uniform(1.6, 3.2))

    fixed_clash_prob = (
        0.24
        + 0.60 * misread_rate
        + (0.25 if veh_e_intent == "urge" else 0.0)
        + (0.12 if not ehmi_enabled else -0.08)
    )
    fixed_clash = bool(policy == "fixed_priority" and (rng.random() < fixed_clash_prob))
    fixed_deadlock_lock = bool(fixed_clash and rng.random() < 0.35)

    frames: List[Dict[str, Any]] = []
    deadlock_streak = 0.0
    deadlock_occurred = False
    deadlock_start_t: Optional[float] = None
    recovery_sec: Optional[float] = None
    min_ttc = 10.0

    frame_stride = max(1, int(round(DT_FRAME / DT_SIM)))

    active_claimer: Optional[str] = None
    ehmi_yield_t: Optional[float] = None
    backoff_done_t: Optional[float] = None
    ego_yielding_turn = False
    clash_brake_timer = 0.0

    for step in range(MAX_STEPS + 1):
        t = step * DT_SIM

        in_box = [
            vid for vid, a in agents.items() if (not a["exited"]) and (-3.9 <= a["s"] <= 4.1)
        ]
        if active_claimer and (agents[active_claimer]["s"] > 4.1 or agents[active_claimer]["exited"]):
            active_claimer = None

        if ego_yielding_turn and (agents["VEH_W"]["s"] > -3.5 or agents["VEH_W"]["exited"]):
            ego_yielding_turn = False

        for vid in ("VEH_E", "VEH_N", "VEH_W"):
            a = agents[vid]
            if (not a["exited"]) and (-6.2 <= a["s"] <= -4.1) and a["v"] < 0.4:
                if a["wait_sec"] >= a["gesture_delay"]:
                    a["gesture"] = a["true_gesture"]
            elif a["s"] > -3.9:
                a["gesture"] = "none"

        wait_edges: List[Dict[str, str]] = []
        target_v: Dict[str, float] = {}

        ego = agents["EGO"]
        ego_at_stop = (not ego["exited"]) and (-7.2 <= ego["s"] <= -4.1)
        ego_wants_go = False
        ego_wants_backoff = False
        ego["ehmi_signal"] = "none"

        if not ego["exited"]:
            if ego["s"] > -4.1:
                ego_wants_go = True
                if ehmi_enabled and policy == "ehmi_intent" and ego["s"] < 3.0:
                    ego["ehmi_signal"] = "proceed"
            elif active_claimer == "EGO":
                ego_wants_go = True
                if ehmi_enabled and policy in ("ehmi_intent", "fixed_priority"):
                    ego["ehmi_signal"] = "proceed"
            elif ego_yielding_turn and (not ego["backoff_done"]) and policy in ("cost_backoff", "ehmi_intent"):
                ego_wants_backoff = True
                if ehmi_enabled:
                    ego["ehmi_signal"] = "yield_backoff"
            elif ego["s"] < -5.6 and not ego["backoff_done"]:
                ego_wants_go = True
            elif ego_at_stop:
                if len(in_box) > 0 and "EGO" not in in_box:
                    ego_wants_go = False
                    if ehmi_enabled and policy in ("ehmi_intent", "cost_backoff"):
                        ego["ehmi_signal"] = "yield_wait"
                elif active_claimer is not None and active_claimer != "EGO":
                    ego_wants_go = False
                    if ehmi_enabled:
                        ego["ehmi_signal"] = "yield_backoff" if ego_yielding_turn else "yield_wait"
                elif ego_yielding_turn:
                    ego_wants_go = False
                    if ehmi_enabled:
                        ego["ehmi_signal"] = "yield_backoff"
                else:
                    veh_e_blocking = (not agents["VEH_E"]["exited"]) and (agents["VEH_E"]["s"] <= 4.1)
                    if not veh_e_blocking:
                        ego_wants_go = True
                        if ehmi_enabled and policy == "ehmi_intent":
                            ego["ehmi_signal"] = "proceed"
                    elif policy == "fixed_priority":
                        if ego["wait_sec"] >= 0.55:
                            if ego_perceived_e == "urge" and not fixed_clash:
                                ego_wants_go = False
                            else:
                                ego_wants_go = True
                                if ehmi_enabled:
                                    ego["ehmi_signal"] = "proceed"
                    elif policy == "conservative_wait":
                        if ego_perceived_e == "yield" and agents["VEH_E"]["gesture"] != "none":
                            ego_wants_go = True
                        else:
                            ego_wants_go = False
                            if ehmi_enabled and ego["wait_sec"] >= 2.8:
                                ego["ehmi_signal"] = "yield_wait"
                                if ehmi_yield_t is None:
                                    ehmi_yield_t = t
                    elif policy == "cost_backoff":
                        if (
                            ego_perceived_e == "yield"
                            and agents["VEH_E"]["gesture"] != "none"
                            and not ego["backoff_done"]
                        ):
                            ego_wants_go = True
                        elif (not ego["backoff_done"]) and ego["wait_sec"] >= ego_backoff_trigger:
                            ego_wants_backoff = True
                            ego_yielding_turn = True
                            if ehmi_enabled:
                                ego["ehmi_signal"] = "yield_backoff"
                                if ehmi_yield_t is None:
                                    ehmi_yield_t = t
                        else:
                            ego_wants_go = False
                            if ehmi_enabled and ego["backoff_done"]:
                                ego["ehmi_signal"] = "yield_backoff"
                    elif policy == "ehmi_intent":
                        if (
                            ego_perceived_e == "yield"
                            and agents["VEH_E"]["gesture"] != "none"
                            and ehmi_enabled
                        ):
                            ego_wants_go = True
                            ego["ehmi_signal"] = "proceed"
                        elif (not ego["backoff_done"]) and ego["wait_sec"] >= ego_backoff_trigger:
                            ego_wants_backoff = True
                            ego_yielding_turn = True
                            if ehmi_enabled:
                                ego["ehmi_signal"] = "yield_backoff"
                                if ehmi_yield_t is None:
                                    ehmi_yield_t = t
                        elif ego["backoff_done"]:
                            ego_wants_go = agents["VEH_W"]["exited"] or agents["VEH_W"]["s"] > 4.1
                            if not ego_wants_go and ehmi_enabled:
                                ego["ehmi_signal"] = "yield_backoff"
                        else:
                            ego_wants_go = False

        if ego_wants_go and ego["s"] >= -5.3 and len(in_box) == 0 and active_claimer is None:
            active_claimer = "EGO"

        for vid in ("VEH_W", "VEH_N", "VEH_E"):
            a = agents[vid]
            if a["exited"]:
                target_v[vid] = 0.0
                continue
            if a["s"] > -4.1:
                if (
                    vid == "VEH_E"
                    and fixed_clash
                    and "EGO" in in_box
                    and -3.5 <= a["s"] <= 1.2
                    and -3.5 <= ego["s"] <= 1.2
                ):
                    clash_brake_timer += DT_SIM
                    if fixed_deadlock_lock and clash_brake_timer < 3.2:
                        target_v[vid] = 0.0
                        a["state"] = "brake"
                        wait_edges.append({"from": "VEH_E", "to": "EGO", "type": "conflict_lock"})
                    else:
                        target_v[vid] = 0.35 if clash_brake_timer < 1.2 else a["v_target"]
                        a["state"] = "brake" if clash_brake_timer < 1.2 else "cross"
                else:
                    target_v[vid] = a["v_target"]
                    a["state"] = "cross" if a["s"] <= 4.1 else "exit"
                continue
            if a["s"] < -5.4:
                target_v[vid] = a["v_target"]
                a["state"] = "approach"
                continue

            if active_claimer == vid:
                target_v[vid] = a["v_target"]
                a["state"] = "cross"
                continue

            if len(in_box) > 0:
                target_v[vid] = 0.0
                a["state"] = "wait"
                wait_edges.append({"from": vid, "to": in_box[0], "type": "box_occupied"})
                continue

            if active_claimer is not None and active_claimer != vid:
                if vid == "VEH_E" and active_claimer == "EGO" and fixed_clash and a["s"] >= -5.2:
                    target_v[vid] = 3.2
                    a["state"] = "assert"
                    continue
                target_v[vid] = 0.0
                a["state"] = "wait"
                wait_edges.append({"from": vid, "to": active_claimer, "type": "yield_wait"})
                continue

            rn = right_neighbor[vid]
            rn_blocking = (not agents[rn]["exited"]) and (agents[rn]["s"] <= 4.1)

            can_claim = False
            if not rn_blocking:
                can_claim = True
            elif vid == "VEH_W":
                if (
                    human_sees_ehmi
                    and ehmi_yield_t is not None
                    and (t - ehmi_yield_t) >= ehmi_react_delay
                    and ego["ehmi_signal"] in ("yield_backoff", "yield_wait")
                ):
                    can_claim = True
                elif backoff_done_t is not None and (t - backoff_done_t) >= blind_backoff_react:
                    can_claim = True
                elif a["wait_sec"] >= a["patience"]:
                    can_claim = True
            else:
                if a["wait_sec"] >= a["patience"]:
                    can_claim = True

            if can_claim and active_claimer is None:
                active_claimer = vid
                target_v[vid] = a["v_target"]
                a["state"] = "cross"
            else:
                target_v[vid] = 0.0
                a["state"] = "wait"
                wait_edges.append({"from": vid, "to": rn, "type": "yield_wait"})

        if ego["exited"]:
            target_v["EGO"] = 0.0
        elif ego_wants_backoff:
            target_v["EGO"] = -1.25
            ego["state"] = "backoff"
            if len(in_box) > 0:
                wait_edges.append({"from": "EGO", "to": in_box[0], "type": "box_occupied"})
            elif not agents["VEH_E"]["exited"]:
                wait_edges.append({"from": "EGO", "to": "VEH_E", "type": "yield_backoff"})
        elif ego_wants_go:
            if (
                fixed_clash
                and "VEH_E" in in_box
                and -3.5 <= ego["s"] <= 1.2
                and -3.5 <= agents["VEH_E"]["s"] <= 1.2
            ):
                if fixed_deadlock_lock and clash_brake_timer < 3.2:
                    target_v["EGO"] = 0.0
                    ego["state"] = "brake"
                    wait_edges.append({"from": "EGO", "to": "VEH_E", "type": "conflict_lock"})
                else:
                    target_v["EGO"] = 0.45 if clash_brake_timer < 1.2 else ego["v_target"]
                    ego["state"] = "brake" if clash_brake_timer < 1.2 else "cross"
            else:
                target_v["EGO"] = ego["v_target"]
                ego["state"] = (
                    "approach" if ego["s"] < -4.1 else ("cross" if ego["s"] <= 4.1 else "exit")
                )
        else:
            target_v["EGO"] = 0.0
            ego["state"] = "wait"
            if len(in_box) > 0 and "EGO" not in in_box:
                wait_edges.append({"from": "EGO", "to": in_box[0], "type": "box_occupied"})
            elif active_claimer is not None and active_claimer != "EGO":
                wait_edges.append({"from": "EGO", "to": active_claimer, "type": "yield_wait"})
            elif not agents["VEH_E"]["exited"] and agents["VEH_E"]["s"] <= 4.1:
                wait_edges.append({"from": "EGO", "to": "VEH_E", "type": "yield_wait"})

        cycle = find_wait_cycle(wait_edges)
        all_cycle_stopped = bool(cycle) and all(abs(agents[cid]["v"]) < 0.35 for cid in cycle)
        if all_cycle_stopped:
            deadlock_streak += DT_SIM
            if deadlock_streak >= DEADLOCK_HOLD_SEC and not deadlock_occurred:
                deadlock_occurred = True
                deadlock_start_t = max(0.0, t - DEADLOCK_HOLD_SEC)
        else:
            if deadlock_occurred and recovery_sec is None and deadlock_start_t is not None:
                recovery_sec = max(0.5, t - deadlock_start_t)
            deadlock_streak = 0.0

        active_list = [a for a in agents.values() if not a["exited"]]
        for i in range(len(active_list)):
            a1 = active_list[i]
            x1, y1 = _agent_world_xy(a1)
            vx1, vy1 = a1["ux"] * a1["v"], a1["uy"] * a1["v"]
            for j in range(i + 1, len(active_list)):
                a2 = active_list[j]
                if abs(a1["ux"] * a2["ux"] + a1["uy"] * a2["uy"]) > 0.5:
                    continue
                if a1["s"] > 4.2 or a2["s"] > 4.2:
                    continue
                x2, y2 = _agent_world_xy(a2)
                vx2, vy2 = a2["ux"] * a2["v"], a2["uy"] * a2["v"]
                ttc = compute_pair_ttc(x1, y1, vx1, vy1, 0.82, x2, y2, vx2, vy2, 0.82)
                if ttc < min_ttc:
                    min_ttc = ttc

        if record_frames and (step % frame_stride == 0):
            frame_agents = []
            for vid, _, _, _ in specs:
                a = agents[vid]
                fx, fy = _agent_world_xy(a)
                frame_agents.append(
                    _compact_agent(
                        vid, a["role"], fx, fy, a["heading"], a["v"], a["state"],
                        gesture=a["gesture"], ehmi_signal=a["ehmi_signal"],
                        wait_sec=a["total_wait_sec"],
                    )
                )
            frames.append(
                {
                    "t": round(t, 2),
                    "deadlock_cycle": cycle if (all_cycle_stopped and deadlock_streak >= 0.8) else [],
                    "wait_edges": wait_edges,
                    "occlusion_zones": [],
                    "agents": frame_agents,
                }
            )

        for vid, a in agents.items():
            if a["exited"]:
                continue
            vt = target_v[vid]
            accel = 3.4 if vt > a["v"] else 5.2
            dv = vt - a["v"]
            a["v"] += max(-accel * DT_SIM, min(accel * DT_SIM, dv))
            a["s"] += a["v"] * DT_SIM

            if vid == "EGO" and ego_wants_backoff:
                a["backed_s"] += abs(a["v"]) * DT_SIM
                if a["backed_s"] >= 1.1 or a["s"] <= -6.2:
                    a["backoff_done"] = True
                    backoff_done_t = t

            if vt == 0.0 and -4.85 < a["s"] < -4.1:
                a["s"] = -4.85

            if abs(a["v"]) < 0.30 and -7.4 <= a["s"] <= -4.0:
                a["wait_sec"] += DT_SIM
                a["total_wait_sec"] += DT_SIM
            elif a["s"] > -4.0:
                a["wait_sec"] = 0.0

            if a["s"] >= 15.2:
                a["exited"] = True
                a["v"] = 0.0
                a["state"] = "exit"

        if all(a["exited"] for a in agents.values()):
            break

    if deadlock_occurred and recovery_sec is None and deadlock_start_t is not None:
        recovery_sec = round(MAX_EPISODE_SEC - deadlock_start_t, 2)

    return {
        "deadlock_occurred": deadlock_occurred,
        "recovery_sec": round(recovery_sec, 2) if recovery_sec is not None else 0.0,
        "ego_wait_sec": round(agents["EGO"]["total_wait_sec"], 2),
        "min_ttc_sec": round(min_ttc, 2),
        "duration_sec": round(frames[-1]["t"], 2) if frames else MAX_EPISODE_SEC,
        "frames": frames,
        "lane_width_m": 3.4,
        "net_width_m": 3.4,
        "stall_encroachment": 0.0,
        "static_obstacles": [],
    }


# ---------------------------------------------------------------------------
# Scenario 2: market_occlusion (High-Pressure Taiwan Traditional Market)
# ---------------------------------------------------------------------------


def simulate_market_occlusion_episode(
    policy: str,
    detect_rate: float,
    misread_rate: float,
    ehmi_enabled: bool,
    rng: np.random.Generator,
    record_frames: bool = False,
    ped_density: float = 0.85,
    scooter_density: float = 0.80,
    stall_encroachment: float = 0.85,
) -> Dict[str, Any]:
    ped_density = max(0.0, min(1.0, float(ped_density)))
    scooter_density = max(0.0, min(1.0, float(scooter_density)))
    stall_encroachment = max(0.0, min(1.0, float(stall_encroachment)))

    # Encroaching stalls compress effective drivable width from 4.6 m down to ~2.7 m at peak
    net_width_m = round(4.6 - 1.9 * stall_encroachment, 2)
    curb_y = 2.55 - 0.72 * stall_encroachment  # Drivable shoulder limit (approx 1.94 m at peak)

    # Protruding market umbrellas (2 in normal, up to 4 larger canopies in peak)
    u_r = round(0.95 + 0.32 * stall_encroachment, 2)
    umbrellas: List[Dict[str, Any]] = [
        {"id": "UMBRELLA_1", "kind": "umbrella", "x": -3.2, "y": round(curb_y + 0.25, 2), "r": u_r},
        {"id": "UMBRELLA_2", "kind": "umbrella", "x": 3.4, "y": round(-(curb_y + 0.25), 2), "r": u_r},
    ]
    if stall_encroachment >= 0.55:
        umbrellas.append(
            {"id": "UMBRELLA_3", "kind": "umbrella", "x": 0.2, "y": round(curb_y + 0.20, 2), "r": round(u_r * 0.95, 2)}
        )
    if stall_encroachment >= 0.75:
        umbrellas.append(
            {"id": "UMBRELLA_4", "kind": "umbrella", "x": -5.6, "y": round(-(curb_y + 0.20), 2), "r": round(u_r * 0.92, 2)}
        )

    # Dynamic vendor carts protruding into shoulder
    carts: List[Dict[str, Any]] = [
        {
            "id": "CART_1",
            "role": "cart",
            "x": -2.0 + float(rng.uniform(-0.5, 0.5)),
            "y": round(-(curb_y - 0.15), 2),
            "r": round(0.75 + 0.22 * stall_encroachment, 2),
            "vx": 0.22,
            "x_max": 3.2,
        }
    ]
    if stall_encroachment >= 0.65:
        carts.append(
            {
                "id": "CART_2",
                "role": "cart",
                "x": 4.8 + float(rng.uniform(-0.4, 0.4)),
                "y": round(curb_y - 0.15, 2),
                "r": round(0.72 + 0.20 * stall_encroachment, 2),
                "vx": -0.18,
                "x_min": -0.5,
            }
        )

    # Vehicles: calibrated so EGO and VEH_OPP contend for the narrowed pinch corridor [-5.0, 5.2]
    lane_y = max(0.55, curb_y - 0.95)
    ego = {
        "id": "EGO",
        "role": "av",
        "x": -13.0 - float(rng.uniform(0.0, 0.9)),
        "y": -lane_y,
        "v": 2.9,
        "v_target": 3.45 if policy == "fixed_priority" else 2.75,
        "state": "approach",
        "ehmi_signal": "none",
        "wait_sec": 0.0,
        "total_wait_sec": 0.0,
        "backoff_done": False,
        "backed_x": 0.0,
        "exited": False,
    }

    opp_roll = float(rng.random())
    opp_gesture = (
        "hand_wave"
        if opp_roll < 0.28
        else ("flash_yield" if opp_roll < 0.60 else "flash_urge")
    )
    opp_intent = "urge" if opp_gesture == "flash_urge" else "yield"
    opp = {
        "id": "VEH_OPP",
        "role": "human",
        "x": 13.0 + float(rng.uniform(0.0, 0.9)),
        "y": lane_y,
        "v": -2.8,
        "v_target": -2.95,
        "state": "approach",
        "gesture": "none",
        "true_gesture": opp_gesture,
        "true_intent": opp_intent,
        "gesture_delay": float(rng.uniform(0.6, 1.5)),
        "wait_sec": 0.0,
        "total_wait_sec": 0.0,
        "patience": float(rng.uniform(8.0, 16.5)),
        "exited": False,
    }

    # Generate high-density pedestrians (bounded <= MAX_PEDS)
    n_peds = min(MAX_PEDS, max(3, int(round(2 + 11 * ped_density))))
    peds: List[Dict[str, Any]] = []
    ped_idx = 0
    while ped_idx < n_peds:
        pid = f"PED_{ped_idx + 1}"
        # Cycle through the 4 realistic Taiwan market pedestrian behaviors
        mode_mod = ped_idx % 5
        if mode_mod == 0:
            # Emerging suddenly from behind an umbrella or cart
            occ_src = umbrellas[ped_idx % len(umbrellas)]
            side = -1.0 if occ_src["y"] > 0 else 1.0
            px = occ_src["x"] + float(rng.uniform(0.6, 1.4))
            py = occ_src["y"] - side * 0.25
            peds.append(
                {
                    "id": pid,
                    "behavior": "occlusion_dart",
                    "pair_id": "",
                    "x": px,
                    "y": py,
                    "dir_y": side,
                    "trigger_t": float(rng.uniform(2.0, 10.5)),
                    "speed_y": float(rng.uniform(1.05, 1.42)),
                    "wobble_phase": float(rng.uniform(0.0, math.pi)),
                    "vx": 0.0,
                    "vy": 0.0,
                    "state": "hidden",
                    "occluded": True,
                    "seen_since": None,
                    "uturn_done": False,
                    "done": False,
                }
            )
            ped_idx += 1
        elif mode_mod == 1 and (ped_idx + 1) < n_peds:
            # Side-by-side walking pair (結伴並行)
            side = 1.0 if (ped_idx % 2 == 0) else -1.0
            base_x = float(rng.uniform(-7.0, 5.5))
            base_y = side * (curb_y - 0.25)
            trig = float(rng.uniform(1.0, 7.5))
            spd_x = float(rng.uniform(0.75, 1.05)) * (1.0 if base_x < 0 else -1.0)
            pid2 = f"PED_{ped_idx + 2}"
            for k, (cpid, partner, dy_off) in enumerate(
                [(pid, pid2, 0.0), (pid2, pid, -side * 0.58)]
            ):
                peds.append(
                    {
                        "id": cpid,
                        "behavior": "pair_walk",
                        "pair_id": partner if k == 0 else "",
                        "x": base_x + k * 0.15,
                        "y": base_y + dy_off,
                        "dir_y": -side,
                        "dir_x": 1.0 if spd_x > 0 else -1.0,
                        "trigger_t": trig,
                        "speed_x": spd_x,
                        "speed_y": 0.18,
                        "wobble_phase": float(rng.uniform(0.0, math.pi)),
                        "vx": 0.0,
                        "vy": 0.0,
                        "state": "hidden",
                        "occluded": False,
                        "seen_since": None,
                        "uturn_done": False,
                        "done": False,
                    }
                )
            ped_idx += 2
        elif mode_mod == 2:
            # Sudden U-turn mid-crossing (突然折返)
            side = 1.0 if float(rng.random()) < 0.5 else -1.0
            peds.append(
                {
                    "id": pid,
                    "behavior": "sudden_uturn",
                    "pair_id": "",
                    "x": float(rng.uniform(-4.5, 4.5)),
                    "y": -side * (curb_y + 0.35),
                    "dir_y": side,
                    "trigger_t": float(rng.uniform(2.5, 11.0)),
                    "speed_y": float(rng.uniform(1.05, 1.35)),
                    "wobble_phase": float(rng.uniform(0.0, math.pi)),
                    "vx": 0.0,
                    "vy": 0.0,
                    "state": "hidden",
                    "occluded": True,
                    "seen_since": None,
                    "uturn_done": False,
                    "done": False,
                }
            )
            ped_idx += 1
        else:
            # Lingering right in front of a protruding stall (攤前停駐不動)
            side = 1.0 if (ped_idx % 2 == 0) else -1.0
            peds.append(
                {
                    "id": pid,
                    "behavior": "stall_linger",
                    "pair_id": "",
                    "x": float(rng.uniform(-6.5, 6.0)),
                    "y": side * (curb_y - 0.12),
                    "dir_y": -side,
                    "trigger_t": 0.0,
                    "speed_y": 0.0,
                    "wobble_phase": float(rng.uniform(0.0, math.pi)),
                    "vx": 0.0,
                    "vy": 0.0,
                    "state": "linger",
                    "occluded": False,
                    "seen_since": 0.0,
                    "uturn_done": False,
                    "done": False,
                }
            )
            ped_idx += 1

    # Generate Taiwan mixed-traffic scooters (bounded <= MAX_SCOOTERS)
    n_scooters = min(MAX_SCOOTERS, int(round(7 * scooter_density)))
    scooters: List[Dict[str, Any]] = []
    for si in range(n_scooters):
        sid = f"SCT_{si + 1}"
        b_idx = si % 4
        if b_idx == 0:
            # Curb-parked scooter narrowing shoulder & adding dynamic occlusion
            side = -1.0 if (si % 2 == 0) else 1.0
            scooters.append(
                {
                    "id": sid,
                    "behavior": "curb_parked",
                    "x": float(rng.uniform(-4.8, 4.2)),
                    "y": round(side * (curb_y - 0.22), 2),
                    "vx": 0.0,
                    "vy": 0.0,
                    "heading": 0.0 if side < 0 else 180.0,
                    "state": "parked",
                    "trigger_t": 0.0,
                    "exited": False,
                }
            )
        elif b_idx == 1:
            # Lane-filtering scooter squeezing along narrow side gap
            go_east = (si % 2 == 1)
            scooters.append(
                {
                    "id": sid,
                    "behavior": "lane_filter",
                    "x": (-14.5 if go_east else 14.2) + float(rng.uniform(-1.5, 1.5)),
                    "y": round((-curb_y + 0.42) if go_east else (curb_y - 0.42), 2),
                    "vx": 2.4 if go_east else -2.4,
                    "vy": 0.0,
                    "dir_x": 1.0 if go_east else -1.0,
                    "v_target": float(rng.uniform(2.3, 3.1)),
                    "heading": 0.0 if go_east else 180.0,
                    "state": "filter",
                    "trigger_t": float(rng.uniform(1.0, 5.5)),
                    "exited": False,
                }
            )
        elif b_idx == 2:
            # Sudden cut-in right ahead of EGO
            scooters.append(
                {
                    "id": sid,
                    "behavior": "sudden_cutin",
                    "x": float(rng.uniform(-3.8, 2.5)),
                    "y": round(-(curb_y - 0.18), 2),
                    "vx": 0.0,
                    "vy": 0.0,
                    "dir_x": 1.0,
                    "v_target": float(rng.uniform(2.6, 3.3)),
                    "heading": 15.0,
                    "state": "parked",
                    "trigger_t": float(rng.uniform(3.2, 8.8)),
                    "cutin_active": False,
                    "exited": False,
                }
            )
        else:
            # Slow-following scooter creeping ahead/behind in lane
            go_east = True
            scooters.append(
                {
                    "id": sid,
                    "behavior": "slow_follow",
                    "x": float(rng.uniform(-9.5, -5.5)),
                    "y": round(-lane_y * 0.75, 2),
                    "vx": 1.65,
                    "vy": 0.0,
                    "dir_x": 1.0,
                    "v_target": float(rng.uniform(1.45, 2.05)),
                    "heading": 0.0,
                    "state": "follow",
                    "trigger_t": 0.0,
                    "exited": False,
                }
            )

    # Amplified signal misread under chaotic Taiwan market clutter
    eff_misread = min(0.95, misread_rate * (1.0 + 0.45 * ped_density + 0.35 * scooter_density))
    eff_detect = max(0.08, detect_rate * (1.0 - 0.20 * stall_encroachment))
    ego_detects_opp = bool(rng.random() < eff_detect)
    ego_misreads_opp = bool(ego_detects_opp and (rng.random() < eff_misread))
    if ego_detects_opp:
        ego_perceived_opp = (
            ("urge" if opp_intent == "yield" else "yield") if ego_misreads_opp else opp_intent
        )
    else:
        ego_perceived_opp = "unknown"

    ego_backoff_trigger = (
        float(rng.uniform(0.5, 1.05))
        if policy == "ehmi_intent"
        else float(rng.uniform(1.4, 3.0))
    )
    ehmi_comp_prob = 0.91 if policy == "ehmi_intent" else 0.70
    opp_sees_ehmi = bool(ehmi_enabled and (rng.random() < ehmi_comp_prob))
    ehmi_react_delay = float(rng.uniform(0.35, 0.75))
    blind_backoff_react = float(rng.uniform(1.7, 3.3))

    # Fixed priority aggressive clash probability rises sharply in peak clutter
    fixed_clash_prob = min(
        0.92,
        0.25 + 0.55 * eff_misread + 0.25 * scooter_density + 0.15 * stall_encroachment,
    )
    fixed_clash = bool(policy == "fixed_priority" and rng.random() < fixed_clash_prob)

    ehmi_yield_t: Optional[float] = None
    backoff_done_t: Optional[float] = None
    ego_yielding_turn = False
    pinch_claimer: Optional[str] = None

    frames: List[Dict[str, Any]] = []
    deadlock_streak = 0.0
    deadlock_occurred = False
    deadlock_start_t: Optional[float] = None
    recovery_sec: Optional[float] = None
    min_ttc = 10.0

    frame_stride = max(1, int(round(DT_FRAME / DT_SIM)))

    for step in range(MAX_STEPS + 1):
        t = step * DT_SIM

        # Move rolling vendor carts
        for c in carts:
            if c["vx"] > 0 and c["x"] < c.get("x_max", 3.2):
                c["x"] += c["vx"] * DT_SIM
            elif c["vx"] < 0 and c["x"] > c.get("x_min", -0.5):
                c["x"] += c["vx"] * DT_SIM

        # Build dynamic occluder list: umbrellas + vendor carts + curb-parked scooters + oncoming car
        cam_x = ego["x"] + 1.85
        cam_y = ego["y"]
        occluders: List[Dict[str, Any]] = list(umbrellas)
        for c in carts:
            occluders.append({"id": c["id"], "x": c["x"], "y": c["y"], "r": c["r"]})
        for sc in scooters:
            if sc["behavior"] == "curb_parked":
                occluders.append({"id": sc["id"], "x": sc["x"], "y": sc["y"], "r": 0.62})
        if (not opp["exited"]) and opp["x"] > ego["x"] + 2.5:
            occluders.append({"id": "VEH_OPP", "x": opp["x"], "y": opp["y"], "r": 0.92})

        occlusion_zones: List[Dict[str, Any]] = []
        if not ego["exited"]:
            # Sort occluders ahead by proximity to EGO so the 4 most impactful blind cones are kept
            near_occs = sorted(
                occluders, key=lambda o: math.hypot(o["x"] - cam_x, o["y"] - cam_y)
            )
            for occ in near_occs:
                poly = compute_occlusion_polygon(
                    cam_x, cam_y, occ["x"], occ["y"], occ["r"], ray_len=14.5
                )
                if poly is not None:
                    occlusion_zones.append({"source": occ["id"], "polygon": poly})
                    if len(occlusion_zones) >= 4:
                        break

        # Update scooters
        scooter_blocking_ego: Optional[str] = None
        for sc in scooters:
            if sc["exited"]:
                continue
            beh = sc["behavior"]
            if beh == "curb_parked":
                continue
            if t < sc["trigger_t"]:
                continue

            if beh == "sudden_cutin":
                # Triggers cut-in right when EGO approaches within 5.5 m behind!
                if (not sc["cutin_active"]) and (ego["x"] >= sc["x"] - 6.0):
                    sc["cutin_active"] = True
                    sc["state"] = "cutin"
                if sc["cutin_active"]:
                    target_y = ego["y"] * 0.6
                    dy = target_y - sc["y"]
                    sc["vy"] = max(-1.6, min(1.6, dy * 2.2))
                    sc["vx"] = sc["v_target"]
                    sc["heading"] = round(math.degrees(math.atan2(sc["vy"], max(0.2, sc["vx"]))), 1)
                    sc["x"] += sc["vx"] * DT_SIM
                    sc["y"] += sc["vy"] * DT_SIM
                    if (ego["x"] + 0.5 <= sc["x"] <= ego["x"] + 6.8) and abs(sc["y"] - ego["y"]) <= 1.35:
                        scooter_blocking_ego = sc["id"]
                    if sc["x"] >= 15.8:
                        sc["exited"] = True
            elif beh == "lane_filter":
                # Squeezes through narrow lateral gap; if eHMI signals yield, passes smoothly
                sc["vx"] = sc["dir_x"] * sc["v_target"]
                sc["vy"] = 0.25 * math.sin(1.9 * t)
                sc["x"] += sc["vx"] * DT_SIM
                sc["y"] = max(-(curb_y - 0.30), min(curb_y - 0.30, sc["y"] + sc["vy"] * DT_SIM))
                if (
                    (ego["x"] + 0.4 <= sc["x"] <= ego["x"] + 5.8)
                    and abs(sc["y"] - ego["y"]) <= 1.15
                ):
                    scooter_blocking_ego = sc["id"]
                if abs(sc["x"]) >= 16.0:
                    sc["exited"] = True
            elif beh == "slow_follow":
                # Slows down for pedestrians ahead
                ped_ahead = any(
                    (not p["done"])
                    and p["state"] in ("crossing", "hesitate", "uturn")
                    and (sc["x"] < p["x"] < sc["x"] + 3.8)
                    and abs(p["y"] - sc["y"]) < 1.1
                    for p in peds
                )
                sc["vx"] = 0.2 if ped_ahead else sc["v_target"]
                sc["x"] += sc["vx"] * DT_SIM
                if (ego["x"] + 0.8 <= sc["x"] <= ego["x"] + 5.5) and abs(sc["y"] - ego["y"]) <= 1.3:
                    scooter_blocking_ego = sc["id"]
                if sc["x"] >= 16.0:
                    sc["exited"] = True

        # Update pedestrians & check pedestrian-priority conflict
        visible_ped_in_path: Optional[str] = None
        for p in peds:
            if p["done"]:
                p["vx"], p["vy"] = 0.0, 0.0
                p["state"] = "cleared"
                p["occluded"] = False
                continue

            is_occ = any(point_in_convex_quad(p["x"], p["y"], z["polygon"]) for z in occlusion_zones)
            p["occluded"] = is_occ
            if (not is_occ) and p["seen_since"] is None and t >= p["trigger_t"]:
                p["seen_since"] = t

            beh = p["behavior"]
            if beh == "stall_linger":
                p["state"] = "linger"
                # Conservative policy treats closely lingering pedestrians near narrow pinch as potential step-out
                if (
                    policy == "conservative_wait"
                    and (not is_occ)
                    and (ego["x"] + 0.8 <= p["x"] <= ego["x"] + 5.2)
                    and abs(p["y"] - ego["y"]) <= 1.35
                    and ego["wait_sec"] < 4.5
                ):
                    visible_ped_in_path = p["id"]
                continue

            if t < p["trigger_t"]:
                p["vx"], p["vy"] = 0.0, 0.0
                p["state"] = "hidden"
                continue

            dist_ego = math.hypot(p["x"] - ego["x"], p["y"] - ego["y"])
            if beh == "pair_walk":
                p["vx"] = p["speed_x"]
                p["vy"] = 0.22 * math.sin(1.4 * t + p["wobble_phase"])
                p["state"] = "pair_walk"
                if abs(p["x"]) >= 14.5:
                    p["done"] = True
            elif beh == "sudden_uturn":
                # Crosses past lane center then abruptly reverses back to origin stall!
                if (not p["uturn_done"]) and ((p["dir_y"] > 0 and p["y"] > 0.35) or (p["dir_y"] < 0 and p["y"] < -0.35)):
                    p["dir_y"] = -p["dir_y"]
                    p["uturn_done"] = True
                    p["state"] = "uturn"
                else:
                    p["state"] = "uturn" if p["uturn_done"] else "crossing"
                p["vy"] = p["dir_y"] * p["speed_y"]
                p["vx"] = 0.25 * math.sin(2.1 * t + p["wobble_phase"])
            else:
                # occlusion_dart: hesitates mid-alley without clear eHMI!
                if (
                    abs(p["y"]) < curb_y * 0.85
                    and dist_ego < 6.4
                    and ego["v"] > 0.65
                    and not (ehmi_enabled and ego["ehmi_signal"] in ("yield_ped", "yield_backoff"))
                ):
                    p["vy"] = p["dir_y"] * 0.20
                    p["vx"] = 0.16 * math.sin(2.6 * t + p["wobble_phase"])
                    p["state"] = "hesitate"
                else:
                    boost = 1.24 if (ehmi_enabled and ego["ehmi_signal"] == "yield_ped") else 1.0
                    p["vy"] = p["dir_y"] * p["speed_y"] * boost
                    p["vx"] = 0.32 * math.sin(1.8 * t + p["wobble_phase"])
                    p["state"] = "crossing"

            react_lat = 0.38 if policy == "fixed_priority" else 0.18
            perceived = (not is_occ) and (p["seen_since"] is not None) and ((t - p["seen_since"]) >= react_lat)
            if (
                perceived
                and (ego["x"] + 0.5 <= p["x"] <= ego["x"] + 7.2)
                and abs(p["y"] - ego["y"]) <= 1.65
            ):
                visible_ped_in_path = p["id"]

        # Pinch corridor negotiation: x in [-5.0, 5.2]
        ego_in_pinch = (not ego["exited"]) and (-4.9 <= ego["x"] <= 5.2)
        opp_in_pinch = (not opp["exited"]) and (-4.9 <= opp["x"] <= 5.2)
        if pinch_claimer == "EGO" and ego["x"] > 5.2:
            pinch_claimer = None
        if pinch_claimer == "VEH_OPP" and opp["x"] < -4.9:
            pinch_claimer = None
        if ego_yielding_turn and (opp["x"] < -4.9 or opp["exited"]):
            ego_yielding_turn = False

        ego_at_entry = (not ego["exited"]) and (-8.0 <= ego["x"] < -4.9)
        opp_at_entry = (not opp["exited"]) and (5.2 < opp["x"] <= 8.4)

        if opp_at_entry and abs(opp["v"]) < 0.45 and opp["wait_sec"] >= opp["gesture_delay"]:
            opp["gesture"] = opp["true_gesture"]
        elif opp["x"] < 5.0:
            opp["gesture"] = "none"

        wait_edges: List[Dict[str, str]] = []
        ego["ehmi_signal"] = "none"
        ego_wants_backoff = False
        ego_target_v = ego["v_target"]
        opp_target_v = opp["v_target"]

        near_occ = (-9.0 <= ego["x"] <= 6.0) and len(occlusion_zones) > 0
        if near_occ:
            if policy == "fixed_priority":
                ego_target_v = 3.55
            elif policy == "conservative_wait":
                ego_target_v = 1.75
            elif policy == "cost_backoff":
                ego_target_v = 2.15
            elif policy == "ehmi_intent":
                ego_target_v = 2.05

        if ego["exited"]:
            ego_target_v = 0.0
        elif visible_ped_in_path is not None:
            # Pedestrian priority yields; if VEH_OPP is also waiting at entry, ped priority causes standoff conflict!
            ego_target_v = 0.0
            ego["state"] = "yield_ped"
            if ehmi_enabled:
                ego["ehmi_signal"] = "yield_ped"
            wait_edges.append({"from": "EGO", "to": visible_ped_in_path, "type": "ped_yield"})
            if opp_at_entry and ego_at_entry:
                wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
        elif scooter_blocking_ego is not None and policy != "fixed_priority":
            ego_target_v = 0.35 if policy == "cost_backoff" else 0.0
            ego["state"] = "yield_scooter"
            if ehmi_enabled:
                ego["ehmi_signal"] = "yield_wait"
            wait_edges.append({"from": "EGO", "to": scooter_blocking_ego, "type": "scooter_yield"})
            if opp_at_entry and ego_at_entry:
                wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
        elif pinch_claimer == "EGO":
            ego["state"] = "cross"
            if ehmi_enabled and policy in ("ehmi_intent", "fixed_priority") and ego["x"] < 3.0:
                ego["ehmi_signal"] = "proceed"
        elif ego_yielding_turn and (not ego["backoff_done"]) and policy in ("cost_backoff", "ehmi_intent"):
            ego_wants_backoff = True
            ego_target_v = -1.1
            ego["state"] = "backoff"
            if ehmi_enabled:
                ego["ehmi_signal"] = "yield_backoff"
            wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_backoff"})
        elif ego_at_entry:
            if opp_in_pinch or pinch_claimer == "VEH_OPP":
                ego_target_v = 0.0
                ego["state"] = "wait"
                if ehmi_enabled:
                    ego["ehmi_signal"] = "yield_backoff" if ego_yielding_turn else "yield_wait"
                wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "pinch_occupied"})
            elif ego_yielding_turn:
                ego_target_v = 0.0
                ego["state"] = "wait"
                if ehmi_enabled:
                    ego["ehmi_signal"] = "yield_backoff"
                wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
            elif opp_at_entry:
                if policy == "fixed_priority":
                    if ego["wait_sec"] >= 0.55 and not (ego_perceived_opp == "urge" and not fixed_clash):
                        pinch_claimer = "EGO"
                        ego["state"] = "cross"
                        if ehmi_enabled:
                            ego["ehmi_signal"] = "proceed"
                    else:
                        ego_target_v = 0.0
                        ego["state"] = "wait"
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
                elif policy == "conservative_wait":
                    if ego_perceived_opp == "yield" and opp["gesture"] != "none":
                        pinch_claimer = "EGO"
                        ego["state"] = "cross"
                    else:
                        ego_target_v = 0.0
                        ego["state"] = "wait"
                        if ehmi_enabled and ego["wait_sec"] >= 2.8:
                            ego["ehmi_signal"] = "yield_wait"
                            if ehmi_yield_t is None:
                                ehmi_yield_t = t
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
                elif policy == "cost_backoff":
                    if ego_perceived_opp == "yield" and opp["gesture"] != "none" and not ego["backoff_done"]:
                        pinch_claimer = "EGO"
                        ego["state"] = "cross"
                    elif (not ego["backoff_done"]) and ego["wait_sec"] >= ego_backoff_trigger:
                        ego_wants_backoff = True
                        ego_yielding_turn = True
                        ego_target_v = -1.1
                        ego["state"] = "backoff"
                        if ehmi_enabled:
                            ego["ehmi_signal"] = "yield_backoff"
                            if ehmi_yield_t is None:
                                ehmi_yield_t = t
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_backoff"})
                    else:
                        ego_target_v = 0.0
                        ego["state"] = "wait"
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
                elif policy == "ehmi_intent":
                    if ego_perceived_opp == "yield" and opp["gesture"] != "none" and ehmi_enabled:
                        pinch_claimer = "EGO"
                        ego["state"] = "cross"
                        ego["ehmi_signal"] = "proceed"
                    elif (not ego["backoff_done"]) and ego["wait_sec"] >= ego_backoff_trigger:
                        ego_wants_backoff = True
                        ego_yielding_turn = True
                        ego_target_v = -1.05
                        ego["state"] = "backoff"
                        if ehmi_enabled:
                            ego["ehmi_signal"] = "yield_backoff"
                            if ehmi_yield_t is None:
                                ehmi_yield_t = t
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_backoff"})
                    else:
                        ego_target_v = 0.0
                        ego["state"] = "wait"
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
            else:
                if pinch_claimer is None and not opp_in_pinch:
                    # In high stall encroachment, wait briefly if VEH_OPP is very close to pinch entry
                    if stall_encroachment >= 0.7 and (5.2 < opp["x"] <= 10.2) and policy != "fixed_priority":
                        ego_target_v = 0.0
                        ego["state"] = "wait"
                        wait_edges.append({"from": "EGO", "to": "VEH_OPP", "type": "yield_wait"})
                    else:
                        pinch_claimer = "EGO"
                        ego["state"] = "cross"
        else:
            ego["state"] = "cross" if ego_in_pinch else ("exit" if ego["x"] > 5.2 else "approach")

        # VEH_OPP decision
        if opp["exited"]:
            opp_target_v = 0.0
        elif pinch_claimer == "VEH_OPP":
            ped_blocking_opp = any(
                (not p["done"])
                and p["state"] in ("crossing", "hesitate", "uturn")
                and (opp["x"] - 4.6 <= p["x"] <= opp["x"] - 0.5)
                and abs(p["y"] - opp["y"]) < 1.35
                for p in peds
            )
            opp_target_v = 0.0 if ped_blocking_opp else opp["v_target"]
            opp["state"] = "wait" if ped_blocking_opp else "cross"
        elif opp_at_entry:
            ped_blocking_opp = any(
                (not p["done"])
                and p["state"] in ("crossing", "hesitate", "uturn")
                and (opp["x"] - 5.0 <= p["x"] <= opp["x"] - 0.5)
                and abs(p["y"] - opp["y"]) < 1.4
                for p in peds
            )
            if ped_blocking_opp:
                opp_target_v = 0.0
                opp["state"] = "wait"
                if ego_at_entry:
                    wait_edges.append({"from": "VEH_OPP", "to": "EGO", "type": "yield_wait"})
            elif ego_in_pinch or pinch_claimer == "EGO":
                if fixed_clash and opp["x"] > 3.6:
                    opp_target_v = -2.2
                    opp["state"] = "assert"
                else:
                    opp_target_v = 0.0
                    opp["state"] = "wait"
                    wait_edges.append({"from": "VEH_OPP", "to": "EGO", "type": "pinch_occupied"})
            elif ego_at_entry or (stall_encroachment >= 0.7 and -10.0 <= ego["x"] < -4.9):
                can_opp_claim = False
                if (
                    opp_sees_ehmi
                    and ehmi_yield_t is not None
                    and (t - ehmi_yield_t) >= ehmi_react_delay
                    and ego["ehmi_signal"] in ("yield_backoff", "yield_wait")
                ):
                    can_opp_claim = True
                elif backoff_done_t is not None and (t - backoff_done_t) >= blind_backoff_react:
                    can_opp_claim = True
                elif opp["wait_sec"] >= opp["patience"]:
                    can_opp_claim = True

                if can_opp_claim and pinch_claimer is None:
                    pinch_claimer = "VEH_OPP"
                    opp["state"] = "cross"
                else:
                    opp_target_v = 0.0
                    opp["state"] = "wait"
                    wait_edges.append({"from": "VEH_OPP", "to": "EGO", "type": "yield_wait"})
            else:
                if pinch_claimer is None and not ego_in_pinch:
                    pinch_claimer = "VEH_OPP"
                opp["state"] = "cross"
        else:
            opp["state"] = "cross" if opp_in_pinch else ("exit" if opp["x"] < -4.9 else "approach")

        # Wait-for Graph cycle detection (EGO <-> VEH_OPP pinch standoff)
        cycle = find_wait_cycle(wait_edges)
        all_cycle_stopped = bool(cycle) and all(
            (abs(ego["v"]) < 0.35 if cid == "EGO" else abs(opp["v"]) < 0.35)
            for cid in cycle
            if cid in ("EGO", "VEH_OPP")
        )
        if all_cycle_stopped:
            deadlock_streak += DT_SIM
            if deadlock_streak >= DEADLOCK_HOLD_SEC and not deadlock_occurred:
                deadlock_occurred = True
                deadlock_start_t = max(0.0, t - DEADLOCK_HOLD_SEC)
        else:
            if deadlock_occurred and recovery_sec is None and deadlock_start_t is not None:
                recovery_sec = max(0.5, t - deadlock_start_t)
            deadlock_streak = 0.0

        # Analytical TTC across oncoming car, scooters, and active crossing pedestrians
        if not ego["exited"] and not opp["exited"] and ego_in_pinch and opp_in_pinch:
            ttc_v = compute_pair_ttc(
                ego["x"], ego["y"], ego["v"], 0.0, 0.82,
                opp["x"], opp["y"], opp["v"], 0.0, 0.82,
            )
            if ttc_v < min_ttc:
                min_ttc = ttc_v
        if not ego["exited"]:
            for sc in scooters:
                if sc["exited"] or sc["behavior"] == "curb_parked":
                    continue
                if sc["x"] < ego["x"] - 0.5 or abs(sc["y"] - ego["y"]) > 1.35:
                    continue
                ttc_s = compute_pair_ttc(
                    ego["x"], ego["y"], ego["v"], 0.0, 0.82,
                    sc["x"], sc["y"], sc["vx"], sc["vy"], 0.45,
                )
                if ttc_s < min_ttc:
                    min_ttc = ttc_s
            for p in peds:
                if p["done"] or p["state"] in ("hidden", "linger"):
                    continue
                if abs(p["y"] - ego["y"]) > 1.55 or p["x"] < ego["x"] - 0.3:
                    continue
                ttc_p = compute_pair_ttc(
                    ego["x"], ego["y"], ego["v"], 0.0, 0.85,
                    p["x"], p["y"], p["vx"], p["vy"], 0.32,
                )
                if ttc_p < min_ttc:
                    min_ttc = ttc_p

        if record_frames and (step % frame_stride == 0):
            frame_agents = [
                _compact_agent(
                    "EGO", "av", ego["x"], ego["y"], 0.0, ego["v"], ego["state"],
                    ehmi_signal=ego["ehmi_signal"], wait_sec=ego["total_wait_sec"],
                ),
                _compact_agent(
                    "VEH_OPP", "human", opp["x"], opp["y"], 180.0, abs(opp["v"]), opp["state"],
                    gesture=opp["gesture"], wait_sec=opp["total_wait_sec"],
                ),
            ]
            for c in carts:
                frame_agents.append(
                    _compact_agent(c["id"], "cart", c["x"], c["y"], 0.0, abs(c["vx"]), "move")
                )
            for sc in scooters:
                if sc["exited"]:
                    continue
                frame_agents.append(
                    _compact_agent(
                        sc["id"], "scooter", sc["x"], sc["y"], sc["heading"],
                        math.hypot(sc["vx"], sc["vy"]), sc["state"], behavior=sc["behavior"],
                    )
                )
            for p in peds:
                if p["done"] or p["state"] == "hidden":
                    continue
                frame_agents.append(
                    _compact_agent(
                        p["id"], "pedestrian", p["x"], p["y"],
                        270.0 if p["dir_y"] < 0 else 90.0,
                        math.hypot(p["vx"], p["vy"]), p["state"],
                        occluded=bool(p["occluded"]), behavior=p["behavior"],
                        pair_id=p.get("pair_id", ""),
                    )
                )
            # Store occlusion_zones only on initial keyframe to keep sample_results.json lightweight;
            # renderer.js computes real-time 60fps geometric occlusion cones on every interpolated frame!
            frames.append(
                {
                    "t": round(t, 2),
                    "deadlock_cycle": cycle if (all_cycle_stopped and deadlock_streak >= 0.8) else [],
                    "wait_edges": wait_edges,
                    "occlusion_zones": occlusion_zones[:3] if step == 0 else [],
                    "agents": frame_agents,
                }
            )

        # Integrate EGO
        if not ego["exited"]:
            accel = 2.8 if ego_target_v > ego["v"] else 5.2
            dv = ego_target_v - ego["v"]
            ego["v"] += max(-accel * DT_SIM, min(accel * DT_SIM, dv))
            ego["x"] += ego["v"] * DT_SIM
            desired_y = 0.08 if (-4.9 <= ego["x"] <= 5.2) else -lane_y
            ego["y"] += (desired_y - ego["y"]) * min(1.0, 2.4 * DT_SIM)
            if ego_wants_backoff:
                ego["backed_x"] += abs(ego["v"]) * DT_SIM
                if ego["backed_x"] >= 1.1 or ego["x"] <= -7.8:
                    ego["backoff_done"] = True
                    backoff_done_t = t
            if abs(ego["v"]) < 0.30 and ego["x"] < 14.0:
                ego["wait_sec"] += DT_SIM
                ego["total_wait_sec"] += DT_SIM
            elif ego["x"] > -4.8:
                ego["wait_sec"] = 0.0
            if ego["x"] >= 15.6:
                ego["exited"] = True
                ego["v"] = 0.0

        # Integrate VEH_OPP
        if not opp["exited"]:
            accel = 2.8 if opp_target_v < opp["v"] else 4.8
            dv = opp_target_v - opp["v"]
            opp["v"] += max(-accel * DT_SIM, min(accel * DT_SIM, dv))
            opp["x"] += opp["v"] * DT_SIM
            desired_y = 0.08 if (-4.9 <= opp["x"] <= 5.2) else lane_y
            opp["y"] += (desired_y - opp["y"]) * min(1.0, 2.4 * DT_SIM)
            if abs(opp["v"]) < 0.30 and opp["x"] > -14.0:
                opp["wait_sec"] += DT_SIM
                opp["total_wait_sec"] += DT_SIM
            elif opp["x"] < 5.0:
                opp["wait_sec"] = 0.0
            if opp["x"] <= -15.6:
                opp["exited"] = True
                opp["v"] = 0.0

        # Integrate pedestrians
        for p in peds:
            if p["done"] or p["behavior"] == "stall_linger" or t < p["trigger_t"]:
                continue
            p["x"] += p["vx"] * DT_SIM
            p["y"] += p["vy"] * DT_SIM
            if p["behavior"] != "pair_walk":
                if (p["dir_y"] < 0 and p["y"] <= -(curb_y + 0.6)) or (
                    p["dir_y"] > 0 and p["y"] >= (curb_y + 0.6)
                ):
                    p["done"] = True

        if ego["exited"] and opp["exited"]:
            break

    if deadlock_occurred and recovery_sec is None and deadlock_start_t is not None:
        recovery_sec = round(MAX_EPISODE_SEC - deadlock_start_t, 2)

    return {
        "deadlock_occurred": deadlock_occurred,
        "recovery_sec": round(recovery_sec, 2) if recovery_sec is not None else 0.0,
        "ego_wait_sec": round(ego["total_wait_sec"], 2),
        "min_ttc_sec": round(min_ttc, 2),
        "duration_sec": round(frames[-1]["t"], 2) if frames else MAX_EPISODE_SEC,
        "frames": frames,
        "lane_width_m": 4.6,
        "net_width_m": net_width_m,
        "stall_encroachment": round(stall_encroachment, 2),
        "static_obstacles": umbrellas,
    }


# ---------------------------------------------------------------------------
# Monte Carlo Run Evaluator
# ---------------------------------------------------------------------------


def run_condition(
    scenario_type: str,
    policy: str,
    signal_detect_rate: float,
    signal_misread_rate: float,
    ehmi_enabled: bool,
    episodes: int = 30,
    seed: int = 42,
    ped_density: float = 0.85,
    scooter_density: float = 0.80,
    stall_encroachment: float = 0.85,
) -> Dict[str, Any]:
    if scenario_type not in SCENARIOS:
        raise ValueError(f"Unknown scenario_type: {scenario_type}")
    if policy not in POLICIES:
        raise ValueError(f"Unknown policy: {policy}")

    if scenario_type != "market_occlusion":
        ped_density, scooter_density, stall_encroachment = 0.0, 0.0, 0.0

    sim_fn = (
        simulate_deadlock_4way_episode
        if scenario_type == "deadlock_4way"
        else simulate_market_occlusion_episode
    )

    run_id = make_run_id(
        scenario_type,
        policy,
        signal_detect_rate,
        signal_misread_rate,
        ehmi_enabled,
        ped_density,
        scooter_density,
        stall_encroachment,
    )
    market_profile = infer_market_profile(
        scenario_type, ped_density, scooter_density, stall_encroachment
    )
    cond_hash = sum((i + 1) * ord(ch) for i, ch in enumerate(run_id)) % 100000
    base_seed = seed + cond_hash

    summaries: List[Tuple[int, Dict[str, Any]]] = []
    for ep in range(episodes):
        ep_seed = base_seed + ep * 17
        rng = np.random.default_rng(ep_seed)
        res = sim_fn(
            policy=policy,
            detect_rate=signal_detect_rate,
            misread_rate=signal_misread_rate,
            ehmi_enabled=ehmi_enabled,
            rng=rng,
            record_frames=False,
            ped_density=ped_density,
            scooter_density=scooter_density,
            stall_encroachment=stall_encroachment,
        )
        summaries.append((ep_seed, res))

    deadlocks = [r for _, r in summaries if r["deadlock_occurred"]]
    deadlock_rate = round((len(deadlocks) / max(1, episodes)) * 100.0, 1)
    mean_recovery = (
        round(float(np.mean([r["recovery_sec"] for r in deadlocks])), 2)
        if deadlocks
        else 0.0
    )
    waits = [r["ego_wait_sec"] for _, r in summaries]
    p95_wait = round(float(np.percentile(waits, 95)), 2)
    min_ttc = round(float(min(r["min_ttc_sec"] for _, r in summaries)), 2)

    target_deadlock = deadlock_rate >= 25.0 and len(deadlocks) > 0
    pool = [
        (ep_seed, r)
        for ep_seed, r in summaries
        if (r["deadlock_occurred"] == target_deadlock)
    ] or summaries
    median_wait = float(np.median([r["ego_wait_sec"] for _, r in pool]))
    rep_seed, _ = min(pool, key=lambda item: abs(item[1]["ego_wait_sec"] - median_wait))

    rep_rng = np.random.default_rng(rep_seed)
    rep_res = sim_fn(
        policy=policy,
        detect_rate=signal_detect_rate,
        misread_rate=signal_misread_rate,
        ehmi_enabled=ehmi_enabled,
        rng=rep_rng,
        record_frames=True,
        ped_density=ped_density,
        scooter_density=scooter_density,
        stall_encroachment=stall_encroachment,
    )

    rec: Dict[str, Any] = {
        "run_id": run_id,
        "scenario_type": scenario_type,
        "market_profile": market_profile,
        "policy": policy,
        "signal_detect_rate": round(float(signal_detect_rate), 2),
        "signal_misread_rate": round(float(signal_misread_rate), 2),
        "ehmi_enabled": bool(ehmi_enabled),
        "ped_density": round(float(ped_density), 2),
        "scooter_density": round(float(scooter_density), 2),
        "stall_encroachment": round(float(stall_encroachment), 2),
        "episodes": int(episodes),
        "deadlock_rate": deadlock_rate,
        "mean_recovery_sec": mean_recovery,
        "p95_wait_sec": p95_wait,
        "min_ttc_sec": min_ttc,
        "trajectories": {
            "episode_seed": int(rep_seed),
            "duration_sec": rep_res["duration_sec"],
            "dt_sec": DT_FRAME,
            "lane_width_m": rep_res["lane_width_m"],
            "net_width_m": rep_res["net_width_m"],
            "stall_encroachment": rep_res["stall_encroachment"],
            "deadlock_occurred": bool(rep_res["deadlock_occurred"]),
            "recovery_sec": rep_res["recovery_sec"],
            "static_obstacles": rep_res["static_obstacles"],
            "frames": rep_res["frames"],
        },
    }
    validate_run_record(rec)
    return rec


def build_dataset_document(runs: List[Dict[str, Any]], episodes: int, seed: int) -> Dict[str, Any]:
    doc = {
        "schema_version": SCHEMA_VERSION,
        "simulator_version": SIMULATOR_VERSION,
        "project": PROJECT_NAME,
        "data_provenance": "simulated_synthetic",
        "disclaimer": "本數據為研究模擬結果，非官方實測遙測數據。",
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "meta": {
            "episodes_per_run": int(episodes),
            "dt_sim_sec": DT_SIM,
            "dt_frame_sec": DT_FRAME,
            "max_episode_sec": MAX_EPISODE_SEC,
            "seed": int(seed),
            "market_profiles": {
                k: {
                    "ped_density": v[0],
                    "scooter_density": v[1],
                    "stall_encroachment": v[2],
                }
                for k, v in MARKET_PROFILES.items()
            },
            "world_bounds": {"min_x": -18, "max_x": 18, "min_y": -18, "max_y": 18},
        },
        "runs": runs,
    }
    validate_dataset(doc)
    return doc


def save_outputs(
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
            writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
            writer.writeheader()
            for r in doc["runs"]:
                writer.writerow({col: r.get(col, "") for col in CSV_COLUMNS})
    if sync_web_dir:
        os.makedirs(sync_web_dir, exist_ok=True)
        if out_json:
            shutil.copy2(out_json, os.path.join(sync_web_dir, os.path.basename(out_json)))
        if out_csv:
            shutil.copy2(out_csv, os.path.join(sync_web_dir, os.path.basename(out_csv)))


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Taiwan Narrow Alley & Peak Market Social Navigation Simulator (v2.0)"
    )
    p.add_argument("--scenario", choices=list(SCENARIOS) + ["all"], default="all")
    p.add_argument("--policy", choices=list(POLICIES) + ["all"], default="all")
    p.add_argument("--signal_detect_rate", type=float, default=0.30)
    p.add_argument("--signal_misread_rate", type=float, default=0.20)
    p.add_argument("--ehmi", choices=["0", "1", "both"], default="both")
    p.add_argument("--market_profile", choices=["normal", "peak", "both", "custom"], default="peak")
    p.add_argument("--ped_density", type=float, default=0.85)
    p.add_argument("--scooter_density", type=float, default=0.80)
    p.add_argument("--stall_encroachment", type=float, default=0.85)
    p.add_argument("--episodes", type=int, default=30)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument(
        "--dry_run",
        action="store_true",
        help="600-unit & anti-hang safety mode: 10 episodes including extreme 1.0/1.0/1.0 market density",
    )
    p.add_argument(
        "--preset_sample",
        action="store_true",
        help="Generate full 216-run canonical sample grid (deadlock_4way + market normal & peak)",
    )
    p.add_argument("--out_json", type=str, default=None)
    p.add_argument("--out_csv", type=str, default=None)
    p.add_argument("--sync_web_dir", type=str, default=None)
    return p.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    t0 = time.monotonic()
    episodes = 10 if args.dry_run else max(1, args.episodes)

    scenarios = list(SCENARIOS) if args.scenario == "all" else [args.scenario]
    policies = list(POLICIES) if args.policy == "all" else [args.policy]

    runs: List[Dict[str, Any]] = []

    if args.dry_run:
        # Stress-test extreme 1.0/1.0/1.0 peak market + deadlock_4way to prove zero hang / bounded runtime
        for pol in policies:
            runs.append(
                run_condition(
                    "deadlock_4way", pol, 0.30, 0.20, pol == "ehmi_intent",
                    episodes=10, seed=args.seed,
                )
            )
            runs.append(
                run_condition(
                    "market_occlusion", pol, 0.30, 0.20, pol == "ehmi_intent",
                    episodes=10, seed=args.seed,
                    ped_density=1.0, scooter_density=1.0, stall_encroachment=1.0,
                )
            )
    elif args.preset_sample:
        detect_grid = [0.30, 0.60, 0.90]
        misread_grid = [0.05, 0.20, 0.35]
        ehmi_grid = [False, True]
        for pol in policies:
            for d_rate in detect_grid:
                for m_rate in misread_grid:
                    for ehmi in ehmi_grid:
                        runs.append(
                            run_condition(
                                "deadlock_4way", pol, d_rate, m_rate, ehmi,
                                episodes=episodes, seed=args.seed,
                            )
                        )
        for prof_name in ("normal", "peak"):
            pd, sd, se = MARKET_PROFILES[prof_name]
            for pol in policies:
                for d_rate in detect_grid:
                    for m_rate in misread_grid:
                        for ehmi in ehmi_grid:
                            runs.append(
                                run_condition(
                                    "market_occlusion", pol, d_rate, m_rate, ehmi,
                                    episodes=episodes, seed=args.seed,
                                    ped_density=pd, scooter_density=sd, stall_encroachment=se,
                                )
                            )
    else:
        ehmi_grid = [False, True] if args.ehmi == "both" else [args.ehmi == "1"]
        for sc in scenarios:
            if sc == "market_occlusion":
                if args.market_profile == "both":
                    market_cfgs = [MARKET_PROFILES["normal"], MARKET_PROFILES["peak"]]
                elif args.market_profile in MARKET_PROFILES:
                    market_cfgs = [MARKET_PROFILES[args.market_profile]]
                else:
                    market_cfgs = [(args.ped_density, args.scooter_density, args.stall_encroachment)]
            else:
                market_cfgs = [(0.0, 0.0, 0.0)]

            for pd, sd, se in market_cfgs:
                for pol in policies:
                    for ehmi in ehmi_grid:
                        runs.append(
                            run_condition(
                                sc, pol, args.signal_detect_rate, args.signal_misread_rate,
                                ehmi, episodes=episodes, seed=args.seed,
                                ped_density=pd, scooter_density=sd, stall_encroachment=se,
                            )
                        )

    doc = build_dataset_document(runs, episodes=episodes, seed=args.seed)
    save_outputs(
        doc,
        out_json=args.out_json,
        out_csv=args.out_csv,
        sync_web_dir=args.sync_web_dir,
    )

    elapsed = time.monotonic() - t0
    mode_label = (
        "DRY_RUN EXTREME STRESS (10 eps, 1.0/1.0/1.0)"
        if args.dry_run
        else ("PRESET_SAMPLE" if args.preset_sample else "RUN")
    )
    print(
        f"[{mode_label}] Completed {len(runs)} runs x {episodes} episodes in {elapsed:.2f}s. "
        f"Schema validation: OK. Bounded loop guard: OK."
    )
    for r in runs[:8]:
        print(
            f"  {r['scenario_type']:16s} ({r['market_profile']:6s}) | {r['policy']:17s} | "
            f"d={r['signal_detect_rate']:.2f} m={r['signal_misread_rate']:.2f} ehmi={int(r['ehmi_enabled'])} -> "
            f"dl={r['deadlock_rate']:5.1f}% rec={r['mean_recovery_sec']:5.2f}s "
            f"p95={r['p95_wait_sec']:5.2f}s minTTC={r['min_ttc_sec']:4.2f}s"
        )
    if len(runs) > 8:
        print(f"  ... ({len(runs) - 8} additional runs omitted)")
    if args.out_json:
        print(f"Saved JSON: {args.out_json} ({os.path.getsize(args.out_json) / 1024.0:.1f} KB)")
    if args.out_csv:
        print(f"Saved CSV:  {args.out_csv}")
    if args.sync_web_dir:
        print(f"Synced web public data: {args.sync_web_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
