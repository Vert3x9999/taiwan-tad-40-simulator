#!/usr/bin/env python3
"""
Blender 5.1 Automated Normalization & Tesla Studio Clay PBR Factory
===================================================================
Processes all sculpted / CC0 raw assets from `assets_raw/tw_sculpted/` (and
optionally `assets_raw/cc0/`) into production-ready, Draco-compressed glTF 2.0
`.glb` assets in `web/public/models/` + `web/public/models/manifest.json`.

Usage (from PowerShell 5.1):
    d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\blender_asset_factory.py
    d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\blender_asset_factory.py --only ego_sedan,scooter_rider
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

# ============================================================================
# Shared Constants & Asset Catalog (1:1 Metric SSoT with constants/dimensions.json)
# ============================================================================

REPO_ROOT = Path(__file__).resolve().parent.parent
BLENDER_PATH_JSON = REPO_ROOT / "scripts" / "blender_path.json"
DIMENSIONS_JSON = REPO_ROOT / "constants" / "dimensions.json"
ASSETS_RAW_SCULPTED = REPO_ROOT / "assets_raw" / "tw_sculpted"
ASSETS_RAW_CC0 = REPO_ROOT / "assets_raw" / "cc0"
MODELS_OUT_DIR = REPO_ROOT / "web" / "public" / "models"
MANIFEST_OUT_PATH = MODELS_OUT_DIR / "manifest.json"
WEB_DIR = REPO_ROOT / "web"

# Canonical catalog: model_key -> metadata
# primary_axis: "length" (glTF +Z / Blender Y) or "height" (glTF +Y / Blender Z)
ASSET_CATALOG: dict[str, dict[str, Any]] = {
    # --- Vehicles ---
    "ego_sedan": {
        "dim_key": "ego",
        "entity_types": ["ego"],
        "category": "hero_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_EGO",
        "tri_min": 4000,
        "tri_max": 12000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "sedan": {
        "dim_key": "sedan",
        "entity_types": ["sedan"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "suv": {
        "dim_key": "suv",
        "entity_types": ["suv"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "taxi_tw": {
        "dim_key": "taxi",
        "entity_types": ["taxi"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TAXI",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "ambulance_tw": {
        "dim_key": "ambulance",
        "entity_types": ["ambulance"],
        "category": "emergency_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_AMBULANCE",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "fire_truck": {
        "dim_key": "fire_truck",
        "entity_types": ["fire_truck"],
        "category": "emergency_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_FIRE",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "bus_city": {
        "dim_key": "bus",
        "entity_types": ["bus"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_HEAVY",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "garbage_truck": {
        "dim_key": "garbage_truck",
        "entity_types": ["garbage_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TAXI",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "work_truck": {
        "dim_key": "work_truck",
        "entity_types": ["work_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_HEAVY",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "heavy_truck": {
        "dim_key": "heavy_truck",
        "entity_types": ["heavy_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_HEAVY",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "semi_truck": {
        "dim_key": "semi_truck",
        "entity_types": ["semi_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_HEAVY",
        "tri_min": 2000,
        "tri_max": 6000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    # --- Two-Wheelers ---
    "scooter_rider": {
        "dim_key": "scooter",
        "entity_types": ["scooter"],
        "category": "two_wheeler",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 1800,
        "tri_max": 4500,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "bicycle_rider": {
        "dim_key": "bicycle",
        "entity_types": ["bicycle"],
        "category": "two_wheeler",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_TAXI",
        "tri_min": 1200,
        "tri_max": 4500,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    # --- VRUs ---
    "pedestrian": {
        "dim_key": "pedestrian",
        "entity_types": ["pedestrian"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 200,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": False,
        "ao_shape": "ellipse",
    },
    "stroller_ped": {
        "dim_key": "ped_stroller",
        "entity_types": ["ped_stroller"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 300,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": False,
        "ao_shape": "rounded_rect",
    },
    "wheelchair_user": {
        "dim_key": "ped_wheelchair",
        "entity_types": ["ped_wheelchair"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 300,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "flagger": {
        "dim_key": "flagger",
        "entity_types": ["flagger"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 200,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": False,
        "ao_shape": "ellipse",
    },
    "crossing_guard": {
        "dim_key": "crossing_guard",
        "entity_types": ["crossing_guard"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_TRAFFIC",
        "tri_min": 200,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": False,
        "ao_shape": "ellipse",
    },
    # --- Taiwan Signature Props ---
    "market_stall": {
        "dim_key": "stall",
        "entity_types": ["stall"],
        "category": "prop",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_ACCENT_WARM",
        "tri_min": 100,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "market_umbrella": {
        "dim_key": "umbrella",
        "entity_types": ["umbrella"],
        "category": "prop",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_ACCENT_BLUE",
        "tri_min": 100,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "night_stall": {
        "dim_key": "night_stall",
        "entity_types": ["night_stall"],
        "category": "prop",
        "primary_axis": "length",
        "body_slot": "MAT_CLAY_ACCENT_RED",
        "tri_min": 100,
        "tri_max": 2500,
        "max_draw_calls": 5,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "traffic_cone": {
        "dim_key": "cone",
        "entity_types": ["cone"],
        "category": "prop",
        "primary_axis": "height",
        "body_slot": "MAT_CLAY_ACCENT_ORANGE",
        "tri_min": 80,
        "tri_max": 2500,
        "max_draw_calls": 3,
        "contact_ao": False,
        "ao_shape": "ellipse",
    },
    "utility_pole_box": {
        "dim_key": None,
        "entity_types": ["utility_pole_box"],
        "category": "prop",
        "primary_axis": "height",
        "fallback_dims": {"length": 1.25, "width": 0.65, "height": 4.80},
        "body_slot": "MAT_CLAY_HEAVY",
        "tri_min": 80,
        "tri_max": 2500,
        "max_draw_calls": 4,
        "contact_ao": False,
        "ao_shape": "rounded_rect",
    },
}

# Dynamic emissive submesh canonical names -> material name
EMISSIVE_SUBMESH_MAP: dict[str, str] = {
    "mesh_headlight": "MAT_EMISSIVE_HEADLIGHT",
    "mesh_brakelight": "MAT_EMISSIVE_BRAKELIGHT",
    "mesh_ehmi": "MAT_EMISSIVE_EHMI",
    "mesh_siren_red": "MAT_EMISSIVE_SIREN_RED",
    "mesh_siren_blue": "MAT_EMISSIVE_SIREN_BLUE",
    "mesh_baton": "MAT_EMISSIVE_BATON",
}

# Tesla Studio Clay 5-Slot PBR Palette + Muted Role Accents
# All hex colors are sRGB and converted to linear RGB before writing into Blender BSDF!
PBR_MATERIAL_SPECS: dict[str, dict[str, Any]] = {
    # Core 5 Tesla Studio Clay slots
    "MAT_CLAY_EGO": {
        "hex": "#EDF1F6",
        "roughness": 0.36,
        "metallic": 0.05,
        "ior": 1.48,
        "coat_weight": 0.45,
        "coat_roughness": 0.14,
    },
    "MAT_CLAY_TRAFFIC": {
        "hex": "#B8C0CC",
        "roughness": 0.52,
        "metallic": 0.06,
        "ior": 1.46,
        "coat_weight": 0.20,
        "coat_roughness": 0.24,
    },
    "MAT_GLASS_DARK": {
        "hex": "#141820",
        "roughness": 0.08,
        "metallic": 0.15,
        "ior": 1.52,
        "coat_weight": 0.80,
        "coat_roughness": 0.04,
    },
    "MAT_TRIM_MATTE": {
        "hex": "#181A1F",
        "roughness": 0.84,
        "metallic": 0.02,
        "ior": 1.45,
        "coat_weight": 0.0,
        "coat_roughness": 0.50,
    },
    "MAT_ALLOY_RIM": {
        "hex": "#4B525E",
        "roughness": 0.30,
        "metallic": 0.78,
        "ior": 1.50,
        "coat_weight": 0.15,
        "coat_roughness": 0.18,
    },
    # Muted Role-Coded Studio Clay Variants (same tactile clay family, never garish)
    "MAT_CLAY_HEAVY": {
        "hex": "#9FA8B6",
        "roughness": 0.52,
        "metallic": 0.06,
        "ior": 1.46,
        "coat_weight": 0.20,
        "coat_roughness": 0.26,
    },
    "MAT_CLAY_TAXI": {
        "hex": "#D4B458",
        "roughness": 0.48,
        "metallic": 0.06,
        "ior": 1.46,
        "coat_weight": 0.24,
        "coat_roughness": 0.22,
    },
    "MAT_CLAY_FIRE": {
        "hex": "#B83B35",
        "roughness": 0.46,
        "metallic": 0.06,
        "ior": 1.48,
        "coat_weight": 0.26,
        "coat_roughness": 0.20,
    },
    "MAT_CLAY_AMBULANCE": {
        "hex": "#EDF1F6",
        "roughness": 0.42,
        "metallic": 0.05,
        "ior": 1.48,
        "coat_weight": 0.32,
        "coat_roughness": 0.18,
    },
    "MAT_CLAY_ACCENT_RED": {
        "hex": "#C4453E",
        "roughness": 0.52,
        "metallic": 0.04,
        "ior": 1.45,
        "coat_weight": 0.16,
        "coat_roughness": 0.26,
    },
    "MAT_CLAY_ACCENT_ORANGE": {
        "hex": "#D46538",
        "roughness": 0.54,
        "metallic": 0.03,
        "ior": 1.45,
        "coat_weight": 0.12,
        "coat_roughness": 0.30,
    },
    "MAT_CLAY_ACCENT_BLUE": {
        "hex": "#54728F",
        "roughness": 0.56,
        "metallic": 0.03,
        "ior": 1.45,
        "coat_weight": 0.10,
        "coat_roughness": 0.32,
    },
    "MAT_CLAY_ACCENT_GREEN": {
        "hex": "#678170",
        "roughness": 0.58,
        "metallic": 0.04,
        "ior": 1.45,
        "coat_weight": 0.10,
        "coat_roughness": 0.32,
    },
    "MAT_CLAY_ACCENT_WARM": {
        "hex": "#CFC7BA",
        "roughness": 0.58,
        "metallic": 0.02,
        "ior": 1.45,
        "coat_weight": 0.08,
        "coat_roughness": 0.34,
    },
    "MAT_CLAY_ACCENT_SLATE": {
        "hex": "#667080",
        "roughness": 0.60,
        "metallic": 0.04,
        "ior": 1.45,
        "coat_weight": 0.08,
        "coat_roughness": 0.34,
    },
    # Dynamic Emissive Materials (driven in real-time by R3F telemetry)
    "MAT_EMISSIVE_HEADLIGHT": {
        "hex": "#F4F7FF",
        "roughness": 0.14,
        "metallic": 0.05,
        "ior": 1.50,
        "coat_weight": 0.60,
        "coat_roughness": 0.08,
        "emission_hex": "#F4F7FF",
        "emission_strength": 1.4,
    },
    "MAT_EMISSIVE_BRAKELIGHT": {
        "hex": "#6B1214",
        "roughness": 0.16,
        "metallic": 0.05,
        "ior": 1.50,
        "coat_weight": 0.60,
        "coat_roughness": 0.08,
        "emission_hex": "#FF2E2A",
        "emission_strength": 0.35,
    },
    "MAT_EMISSIVE_EHMI": {
        "hex": "#2A2E38",
        "roughness": 0.14,
        "metallic": 0.08,
        "ior": 1.50,
        "coat_weight": 0.70,
        "coat_roughness": 0.06,
        "emission_hex": "#F5A63B",
        "emission_strength": 0.45,
    },
    "MAT_EMISSIVE_SIREN_RED": {
        "hex": "#A81E1E",
        "roughness": 0.12,
        "metallic": 0.05,
        "ior": 1.52,
        "coat_weight": 0.80,
        "coat_roughness": 0.05,
        "emission_hex": "#FF2B2B",
        "emission_strength": 1.5,
    },
    "MAT_EMISSIVE_SIREN_BLUE": {
        "hex": "#1B4DD8",
        "roughness": 0.12,
        "metallic": 0.05,
        "ior": 1.52,
        "coat_weight": 0.80,
        "coat_roughness": 0.05,
        "emission_hex": "#2F8BFF",
        "emission_strength": 1.5,
    },
    "MAT_EMISSIVE_BATON": {
        "hex": "#CC2622",
        "roughness": 0.22,
        "metallic": 0.02,
        "ior": 1.48,
        "coat_weight": 0.30,
        "coat_roughness": 0.16,
        "emission_hex": "#FF3B30",
        "emission_strength": 1.8,
    },
    "MAT_EMISSIVE_LANTERN": {
        "hex": "#F4D392",
        "roughness": 0.32,
        "metallic": 0.02,
        "ior": 1.45,
        "coat_weight": 0.10,
        "coat_roughness": 0.25,
        "emission_hex": "#F5A63B",
        "emission_strength": 1.4,
    },
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def load_target_dims(dimensions_data: dict[str, Any], model_key: str) -> dict[str, float]:
    spec = ASSET_CATALOG.get(model_key, {})
    dim_key = spec.get("dim_key")
    entities = dimensions_data.get("entities", {})
    if dim_key and dim_key in entities:
        raw = entities[dim_key]
        if "diameter" in raw:
            d = float(raw["diameter"])
            return {"length": d, "width": d, "height": float(raw["height"])}
        return {
            "length": float(raw.get("length", raw.get("depth", 1.0))),
            "width": float(raw.get("width", raw.get("depth", 1.0))),
            "height": float(raw.get("height", 1.0)),
        }
    if "fallback_dims" in spec:
        return {k: float(v) for k, v in spec["fallback_dims"].items()}
    return {"length": 1.0, "width": 1.0, "height": 1.0}


def detect_emissive_role(name: str) -> str | None:
    s = name.lower()
    if any(k in s for k in ("headlight", "headlamp", "front_light", "drl")):
        return "mesh_headlight"
    if any(k in s for k in ("brakelight", "brake_light", "taillight", "tail_light", "rear_light", "stop_light")):
        return "mesh_brakelight"
    if any(k in s for k in ("ehmi", "e_hmi", "yield_strip")):
        return "mesh_ehmi"
    if any(k in s for k in ("siren_red", "beacon_red", "lightbar_red", "strobe_red")):
        return "mesh_siren_red"
    if any(k in s for k in ("siren_blue", "beacon_blue", "lightbar_blue", "strobe_blue")):
        return "mesh_siren_blue"
    if any(k in s for k in ("baton", "glow_wand", "light_wand")):
        return "mesh_baton"
    return None


# Per-model bespoke mapping for `body_accent` and `body_accent_alt` (prevents flat single-color dips!)
MODEL_ACCENT_MAP: dict[str, tuple[str, str]] = {
    "taxi_tw": ("MAT_CLAY_TAXI", "MAT_CLAY_EGO"),
    "ambulance_tw": ("MAT_CLAY_ACCENT_RED", "MAT_CLAY_EGO"),
    "work_truck": ("MAT_CLAY_ACCENT_WARM", "MAT_CLAY_ACCENT_SLATE"),
    "scooter_rider": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM"),
    "bicycle_rider": ("MAT_CLAY_TAXI", "MAT_CLAY_ACCENT_WARM"),
    "pedestrian": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM"),
    "stroller_ped": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM"),
    "wheelchair_user": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM"),
    "flagger": ("MAT_CLAY_ACCENT_ORANGE", "MAT_CLAY_ACCENT_WARM"),
    "crossing_guard": ("MAT_CLAY_ACCENT_ORANGE", "MAT_CLAY_ACCENT_WARM"),
    "market_stall": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_GREEN"),
    "market_umbrella": ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM"),
    "night_stall": ("MAT_CLAY_ACCENT_RED", "MAT_EMISSIVE_LANTERN"),
    "traffic_cone": ("MAT_CLAY_ACCENT_ORANGE", "MAT_CLAY_EGO"),
    "utility_pole_box": ("MAT_CLAY_TAXI", "MAT_CLAY_ACCENT_GREEN"),
}


def classify_static_material(orig_mat_name: str, obj_name: str, model_key: str) -> str:
    """Map semantic material name (preferred) or object name to canonical Studio Clay PBR slot."""
    m = orig_mat_name.strip().lower()
    # Strip Blender .001 suffixes
    if "." in m and m.rsplit(".", 1)[1].isdigit():
        m = m.rsplit(".", 1)[0]

    accent_primary, accent_alt = MODEL_ACCENT_MAP.get(
        model_key, ("MAT_CLAY_ACCENT_BLUE", "MAT_CLAY_ACCENT_WARM")
    )

    # 1. Exact semantic material tags from assets_raw/tw_sculpted/
    exact_map = {
        "body_ego": "MAT_CLAY_EGO",
        "body_traffic": "MAT_CLAY_TRAFFIC",
        "body_heavy": "MAT_CLAY_HEAVY",
        "body_taxi": "MAT_CLAY_TAXI",
        "body_ambulance": "MAT_CLAY_AMBULANCE",
        "body_fire": "MAT_CLAY_FIRE",
        "body_accent": accent_primary,
        "body_accent_alt": accent_alt,
        "glass": "MAT_GLASS_DARK",
        "trim": "MAT_TRIM_MATTE",
        "rim": "MAT_ALLOY_RIM",
    }
    if m in exact_map:
        # Subtle muted crimson stripe on ambulance_tw
        if model_key == "ambulance_tw" and m == "body_fire":
            return "MAT_CLAY_ACCENT_RED"
        # Consolidate redundant static clay slots on standard vehicles so static body prims <= 4
        if model_key == "bus_city" and m in ("body_traffic", "body_heavy"):
            return "MAT_CLAY_HEAVY"
        if model_key == "work_truck" and m in ("body_traffic", "body_heavy", "body_accent"):
            return "MAT_CLAY_HEAVY"
        if model_key in ("scooter_rider", "bicycle_rider") and m == "body_heavy":
            return "MAT_CLAY_TRAFFIC"
        return exact_map[m]

    # 2. Fallback heuristic on material name first, then object name
    s = m if m else obj_name.lower()
    spec = ASSET_CATALOG.get(model_key, {})
    default_body = spec.get("body_slot", "MAT_CLAY_TRAFFIC")

    if "lantern" in s or "lamp_glow" in s or "sign_glow" in s:
        return "MAT_EMISSIVE_LANTERN"
    if any(k in s for k in ("glass", "window", "windshield", "windscreen", "visor", "glazing")):
        return "MAT_GLASS_DARK"
    if any(k in s for k in ("rim", "alloy", "hub", "spoke", "chrome", "metal", "ladder", "hardware")):
        return "MAT_ALLOY_RIM"
    if any(k in s for k in ("trim", "tire", "tyre", "rubber", "bumper_low", "grille", "mirror", "chassis", "base_dark", "cone_base", "dark", "black")):
        return "MAT_TRIM_MATTE"
    if "wheel" in s and "rim" not in s and "spoke" not in s and "hub" not in s:
        return "MAT_TRIM_MATTE"
    if "body_ego" in s or "clay_ego" in s:
        return "MAT_CLAY_EGO"
    if "body_taxi" in s or "clay_taxi" in s:
        return "MAT_CLAY_TAXI"
    if "body_fire" in s or "clay_fire" in s:
        return "MAT_CLAY_FIRE"
    if "body_ambulance" in s or "clay_ambulance" in s:
        return "MAT_CLAY_AMBULANCE"
    if "body_heavy" in s or "clay_heavy" in s:
        return "MAT_CLAY_HEAVY"
    if "accent_alt" in s:
        return accent_alt
    if "accent" in s:
        return accent_primary

    return default_body


# ============================================================================
# BLENDER 5.1 WORKER MODE
# ============================================================================

def run_blender_worker(args: argparse.Namespace) -> None:
    import bpy  # type: ignore
    from mathutils import Matrix, Vector  # type: ignore

    jobs = json.loads(Path(args.jobs_json).read_text(encoding="utf-8"))
    dimensions_data = json.loads(DIMENSIONS_JSON.read_text(encoding="utf-8"))
    results: dict[str, Any] = {}

    def get_or_create_pbr_material(mat_name: str):
        existing = bpy.data.materials.get(mat_name)
        if existing is not None:
            return existing
        spec = PBR_MATERIAL_SPECS[mat_name]
        mat = bpy.data.materials.new(name=mat_name)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

        bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(spec["hex"])
        bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
        bsdf.inputs["Roughness"].default_value = float(spec["roughness"])
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = float(spec.get("ior", 1.46))
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = float(spec.get("coat_weight", 0.0))
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = float(spec.get("coat_roughness", 0.2))
        if "emission_hex" in spec:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba(spec["emission_hex"])
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = float(spec.get("emission_strength", 1.0))
        return mat

    def create_contact_ao_plane(width_x: float, length_y: float, shape: str):
        """Create rounded-rect / ellipse soft gradient alpha plane at Blender Z = 0.008m (glTF Y = 0.008m)."""
        res = 128
        img = bpy.data.images.new(name="contact_ao_shadow", width=res, height=res, alpha=True)
        pixels = [0.0] * (res * res * 4)
        # Very dark neutral cool-slate linear RGB
        cr, cg, cb = 0.004, 0.006, 0.011
        max_alpha = 0.46

        for py in range(res):
            v = (py + 0.5) / res * 2.0 - 1.0  # -1..1
            for px in range(res):
                u = (px + 0.5) / res * 2.0 - 1.0  # -1..1
                if shape == "ellipse":
                    dist = math.sqrt(u * u + v * v)
                    # Smooth Gaussian-like radial falloff, exact 0 at dist >= 0.96
                    if dist >= 0.96:
                        alpha = 0.0
                    else:
                        t = max(0.0, min(1.0, (0.96 - dist) / 0.72))
                        smooth = t * t * (3.0 - 2.0 * t)
                        alpha = max_alpha * (smooth ** 1.35)
                else:
                    # Signed distance to inset rounded rectangle
                    bx, by, br = 0.46, 0.50, 0.22
                    qx = max(abs(u) - bx, 0.0)
                    qy = max(abs(v) - by, 0.0)
                    sdf = math.sqrt(qx * qx + qy * qy) - br
                    # sdf <= 0 inside core; sdf >= 0.24 reaches 0 cleanly before UV boundary
                    edge_dist = max(abs(u), abs(v))
                    if edge_dist >= 0.97:
                        alpha = 0.0
                    else:
                        t = max(0.0, min(1.0, (0.28 - sdf) / 0.34))
                        smooth = t * t * (3.0 - 2.0 * t)
                        # Extra safety window near UV boundary to guarantee zero hard edge
                        border_fade = max(0.0, min(1.0, (0.97 - edge_dist) / 0.08))
                        alpha = max_alpha * (smooth ** 1.35) * border_fade

                idx = (py * res + px) * 4
                pixels[idx] = cr
                pixels[idx + 1] = cg
                pixels[idx + 2] = cb
                pixels[idx + 3] = alpha

        img.pixels.foreach_set(pixels)
        img.pack()

        mat = bpy.data.materials.new(name="MAT_CONTACT_AO")
        mat.use_nodes = True
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        mat.use_backface_culling = True
        nt = mat.node_tree
        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.extension = "EXTEND"

        bsdf.inputs["Roughness"].default_value = 1.0
        bsdf.inputs["Metallic"].default_value = 0.0
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.0
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.0

        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, 0.0, 0.008))
        ao_obj = bpy.context.active_object
        ao_obj.name = "mesh_contact_ao"
        ao_obj.data.name = "mesh_contact_ao"
        # Exact 1.00x footprint so bounding box width/length is NEVER distorted!
        ao_obj.scale = (max(width_x, 0.25), max(length_y, 0.25), 1.0)
        bpy.ops.object.select_all(action="DESELECT")
        ao_obj.select_set(True)
        bpy.context.view_layer.objects.active = ao_obj
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        ao_obj.data.materials.append(mat)
        return ao_obj

    def compute_world_bounds(mesh_objs):
        min_v = Vector((1e9, 1e9, 1e9))
        max_v = Vector((-1e9, -1e9, -1e9))
        for obj in mesh_objs:
            mw = obj.matrix_world
            for v in obj.data.vertices:
                p = mw @ v.co
                min_v.x = min(min_v.x, p.x)
                min_v.y = min(min_v.y, p.y)
                min_v.z = min(min_v.z, p.z)
                max_v.x = max(max_v.x, p.x)
                max_v.y = max(max_v.y, p.y)
                max_v.z = max(max_v.z, p.z)
        return min_v, max_v

    def count_mesh_tris(obj) -> int:
        return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)

    def apply_all_transforms(objs):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        if objs:
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    def normalize_normals_and_smooth(obj):
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if len(obj.data.polygons) == 0:
            return
        # Clear bad custom split normals
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception:
            pass
        # Recalculate normals outside
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        # Blender 5.1 smooth by angle + weighted normal
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35.0))
        mod = obj.modifiers.new(name="StudioWeightedNormal", type="WEIGHTED_NORMAL")
        mod.keep_sharp = True
        mod.weight = 50
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            obj.modifiers.remove(mod)

    for job in jobs:
        model_key = job["key"]
        src_path = Path(job["src_path"])
        raw_out_path = Path(job["raw_out_path"])
        spec = ASSET_CATALOG.get(model_key, {
            "dim_key": None,
            "entity_types": [model_key],
            "category": "prop",
            "primary_axis": "height",
            "body_slot": "MAT_CLAY_TRAFFIC",
            "tri_min": 50,
            "tri_max": 6000,
            "max_draw_calls": 6,
            "contact_ao": False,
            "ao_shape": "rounded_rect",
        })
        target_dims = load_target_dims(dimensions_data, model_key)

        print(f"\n[FACTORY] Processing {model_key} <- {src_path.name}")
        bpy.ops.wm.read_factory_settings(use_empty=True)

        # 1. Import source asset
        ext = src_path.suffix.lower()
        if ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=str(src_path))
        elif ext == ".blend":
            bpy.ops.wm.open_mainfile(filepath=str(src_path))
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=str(src_path))
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=str(src_path))
        else:
            raise ValueError(f"Unsupported extension: {ext}")

        # 2. Unparent keeping world transform, strip cameras/lights/empties/etc.
        all_objs = list(bpy.data.objects)
        for obj in all_objs:
            if obj.parent is not None:
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

        for obj in list(bpy.data.objects):
            if obj.type != "MESH" or "contact_ao" in obj.name.lower():
                bpy.data.objects.remove(obj, do_unlink=True)

        mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
        if not mesh_objs:
            raise RuntimeError(f"No mesh objects found in {src_path}")

        # Make sure each mesh object has single-user mesh data & apply any pending modifiers
        for obj in mesh_objs:
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            for mod in list(obj.modifiers):
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except Exception:
                    obj.modifiers.remove(mod)

        apply_all_transforms(mesh_objs)

        # 3. Separate any multi-material object if it contains an emissive slot mixed with static slots
        expanded_objs = []
        for obj in list(mesh_objs):
            emissive_slots = [
                i for i, m in enumerate(obj.data.materials)
                if m is not None and detect_emissive_role(m.name) is not None
            ]
            if emissive_slots and len(obj.data.materials) > 1 and detect_emissive_role(obj.name) is None:
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.mode_set(mode="EDIT")
                bpy.ops.mesh.select_all(action="SELECT")
                bpy.ops.mesh.separate(type="MATERIAL")
                bpy.ops.object.mode_set(mode="OBJECT")
                for part in bpy.context.selected_objects:
                    # Clean unused material slots on separated piece
                    used_mats = {p.material_index for p in part.data.polygons}
                    if len(used_mats) == 1:
                        only_idx = next(iter(used_mats))
                        mat_ref = part.data.materials[only_idx] if only_idx < len(part.data.materials) else None
                        part.data.materials.clear()
                        if mat_ref:
                            part.data.materials.append(mat_ref)
                            role = detect_emissive_role(mat_ref.name)
                            if role:
                                part.name = role
                    expanded_objs.append(part)
            else:
                expanded_objs.append(obj)
        mesh_objs = [o for o in expanded_objs if o.type == "MESH" and len(o.data.vertices) > 0]

        # 4. Orientation verification (Blender +Z up, -Y forward -> glTF +Y up, +Z forward)
        # Check headlights vs brakelights if present
        hl_centers = []
        bl_centers = []
        for obj in mesh_objs:
            role = detect_emissive_role(obj.name)
            if role is None and len(obj.data.materials) == 1 and obj.data.materials[0]:
                role = detect_emissive_role(obj.data.materials[0].name)
            if role in ("mesh_headlight", "mesh_brakelight"):
                bmin, bmax = compute_world_bounds([obj])
                ctr = (bmin + bmax) * 0.5
                if role == "mesh_headlight":
                    hl_centers.append(ctr)
                else:
                    bl_centers.append(ctr)

        rot_z_deg = 0.0
        if hl_centers and bl_centers:
            hl_avg = sum(hl_centers, Vector((0, 0, 0))) / len(hl_centers)
            bl_avg = sum(bl_centers, Vector((0, 0, 0))) / len(bl_centers)
            fwd = hl_avg - bl_avg
            # Desired forward in Blender is (0, -1, 0) so export_yup=True maps to glTF +Z
            if abs(fwd.x) > abs(fwd.y):
                # Forward is along +X or -X
                rot_z_deg = -90.0 if fwd.x > 0 else 90.0
            elif fwd.y > 0:
                # Forward is +Y (180° reversed)
                rot_z_deg = 180.0
        else:
            # Aspect ratio sanity check for elongated assets without lights
            bmin, bmax = compute_world_bounds(mesh_objs)
            ext_x = bmax.x - bmin.x
            ext_y = bmax.y - bmin.y
            t_len = target_dims["length"]
            t_wid = target_dims["width"]
            if t_len > t_wid * 1.18 and ext_x > ext_y * 1.18:
                rot_z_deg = -90.0
            elif t_wid > t_len * 1.18 and ext_y > ext_x * 1.18:
                rot_z_deg = 90.0

        if abs(rot_z_deg) > 1e-3:
            print(f"  [ORIENT] Auto-rotating {model_key} by {rot_z_deg:.1f}° around Blender Z to lock -Y forward (+Z glTF)")
            rot_mat = Matrix.Rotation(math.radians(rot_z_deg), 4, "Z")
            for obj in mesh_objs:
                obj.data.transform(rot_mat)

        # 5. Measure wheel roundness BEFORE joining (strictly uniform scale preserves ratio!)
        wheel_ratios: list[float] = []
        for obj in mesh_objs:
            lname = obj.name.lower()
            is_single_wheel = (
                any(k in lname for k in ("_tire", "_tyre", "_rim", "wheel_"))
                and "trim" not in lname
                and "wheels" not in lname
                and "wheelchair" not in lname
                and "steer" not in lname
            )
            if is_single_wheel:
                wmin, wmax = compute_world_bounds([obj])
                wy = wmax.y - wmin.y
                wz = wmax.z - wmin.z
                wx = wmax.x - wmin.x
                if wz > 0.05 and wy > 0.05 and wx < wz * 0.95:
                    wheel_ratios.append(wy / wz)

        # 6. STRICTLY UNIFORM SCALE to match primary dimension from constants/dimensions.json
        bmin, bmax = compute_world_bounds(mesh_objs)
        cur_w = max(bmax.x - bmin.x, 1e-5)
        cur_l = max(bmax.y - bmin.y, 1e-5)
        cur_h = max(bmax.z - bmin.z, 1e-5)

        primary_axis = spec.get("primary_axis", "length")
        if primary_axis == "length":
            scale_factor = target_dims["length"] / cur_l
        else:
            scale_factor = target_dims["height"] / cur_h

        # Apply uniform scale cleanly
        scale_mat = Matrix.Scale(scale_factor, 4)
        for obj in mesh_objs:
            obj.data.transform(scale_mat)

        # Recompute bounds and lock Origin to bottom ground center (X=0, Y=0, min_Z=0.000m)
        bmin, bmax = compute_world_bounds(mesh_objs)
        cx = 0.5 * (bmin.x + bmax.x)
        cy = 0.5 * (bmin.y + bmax.y)
        min_z = bmin.z
        shift_mat = Matrix.Translation(Vector((-cx, -cy, -min_z)))
        for obj in mesh_objs:
            obj.data.transform(shift_mat)
            obj.data.update()

        bmin, bmax = compute_world_bounds(mesh_objs)
        final_w = bmax.x - bmin.x
        final_l = bmax.y - bmin.y
        final_h = bmax.z - bmin.z

        # 7. Overwrite ALL materials with 5-Slot Studio Clay PBR System + partition emissive vs static
        emissive_groups: dict[str, list[Any]] = {k: [] for k in EMISSIVE_SUBMESH_MAP}
        static_objs: list[Any] = []

        for obj in mesh_objs:
            # Determine if whole object is a dynamic emissive submesh
            emissive_role = detect_emissive_role(obj.name)
            if emissive_role is None and len(obj.data.materials) == 1 and obj.data.materials[0]:
                emissive_role = detect_emissive_role(obj.data.materials[0].name)

            if emissive_role is not None:
                mat_name = EMISSIVE_SUBMESH_MAP[emissive_role]
                pbr_mat = get_or_create_pbr_material(mat_name)
                obj.data.materials.clear()
                obj.data.materials.append(pbr_mat)
                for p in obj.data.polygons:
                    p.material_index = 0
                emissive_groups[emissive_role].append(obj)
            else:
                # Remap every material slot cleanly to Studio Clay PBR
                if len(obj.data.materials) == 0:
                    mapped_name = classify_static_material("", obj.name, model_key)
                    obj.data.materials.append(get_or_create_pbr_material(mapped_name))
                else:
                    for idx, orig_mat in enumerate(list(obj.data.materials)):
                        orig_name = orig_mat.name if orig_mat else ""
                        mapped_name = classify_static_material(orig_name, obj.name, model_key)
                        obj.data.materials[idx] = get_or_create_pbr_material(mapped_name)
                static_objs.append(obj)

        # 8. Normalize normals & smooth shading BEFORE joining so sharp edges are respected
        for obj in static_objs:
            normalize_normals_and_smooth(obj)
        for role, group in emissive_groups.items():
            for obj in group:
                normalize_normals_and_smooth(obj)

        # 9. Join all static meshes into a single multi-material `mesh_body` (minimizes draw calls!)
        final_objs: list[Any] = []
        if static_objs:
            bpy.ops.object.select_all(action="DESELECT")
            for o in static_objs:
                o.select_set(True)
            body_obj = static_objs[0]
            bpy.context.view_layer.objects.active = body_obj
            if len(static_objs) > 1:
                bpy.ops.object.join()
            body_obj = bpy.context.active_object
            body_obj.name = "mesh_body"
            body_obj.data.name = "mesh_body"
            # Deduplicate identical material slots on mesh_body
            # CRITICAL: save remapped polygon indices BEFORE materials.clear() because
            # materials.clear() resets every polygon.material_index to 0 in Blender!
            unique_mats: list[Any] = []
            old_to_new: dict[int, int] = {}
            for old_idx, mat in enumerate(body_obj.data.materials):
                if mat is None:
                    mat = get_or_create_pbr_material(spec.get("body_slot", "MAT_CLAY_TRAFFIC"))
                if mat in unique_mats:
                    old_to_new[old_idx] = unique_mats.index(mat)
                else:
                    old_to_new[old_idx] = len(unique_mats)
                    unique_mats.append(mat)
            remapped_indices = [old_to_new.get(p.material_index, 0) for p in body_obj.data.polygons]
            body_obj.data.materials.clear()
            for m in unique_mats:
                body_obj.data.materials.append(m)
            for p, new_idx in zip(body_obj.data.polygons, remapped_indices):
                p.material_index = new_idx
            # Remove any unused material slots
            bpy.ops.object.material_slot_remove_unused()
            final_objs.append(body_obj)

        # Join each emissive role into a single clean named submesh (`mesh_headlight`, etc.)
        for role, group in emissive_groups.items():
            if not group:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in group:
                o.select_set(True)
            bpy.context.view_layer.objects.active = group[0]
            if len(group) > 1:
                bpy.ops.object.join()
            em_obj = bpy.context.active_object
            em_obj.name = role
            em_obj.data.name = role
            final_objs.append(em_obj)

        # 10. Enforce Triangle Budget (decimate mesh_body cleanly if over role budget or 15,000 hard cap)
        emissive_tris = sum(count_mesh_tris(o) for o in final_objs if o.name != "mesh_body")
        body_obj = next((o for o in final_objs if o.name == "mesh_body"), None)
        body_tris = count_mesh_tris(body_obj) if body_obj else 0
        total_tris = body_tris + emissive_tris
        max_tris = min(int(spec.get("tri_max", 6000)), 15000)

        if body_obj is not None and total_tris > max_tris:
            target_body_tris = max(200, int((max_tris - emissive_tris) * 0.94))
            ratio = max(0.08, min(0.99, target_body_tris / max(body_tris, 1)))
            print(f"  [DECIMATE] {model_key}: {total_tris} tris > budget {max_tris} -> ratio {ratio:.3f}")
            bpy.ops.object.select_all(action="DESELECT")
            body_obj.select_set(True)
            bpy.context.view_layer.objects.active = body_obj
            dec = body_obj.modifiers.new(name="BudgetDecimate", type="DECIMATE")
            dec.decimate_type = "COLLAPSE"
            dec.delimit = {"MATERIAL", "SHARP"}
            dec.ratio = ratio
            bpy.ops.object.modifier_apply(modifier=dec.name)
            normalize_normals_and_smooth(body_obj)
            # Re-lock ground contact in case decimation shifted lowest tire vertex by 0.5mm
            bmin_post, _ = compute_world_bounds(final_objs)
            if abs(bmin_post.z) > 1e-5:
                z_fix = Matrix.Translation(Vector((0.0, 0.0, -bmin_post.z)))
                for o in final_objs:
                    o.data.transform(z_fix)
                    o.data.update()

        # 11. Attach Soft Ground Contact Shadow (`mesh_contact_ao`) at Blender Z=0.008 (glTF Y=0.008)
        if spec.get("contact_ao", False):
            ao_obj = create_contact_ao_plane(final_w, final_l, spec.get("ao_shape", "rounded_rect"))
            final_objs.append(ao_obj)

        # Final identity transform check & purge orphan data blocks
        apply_all_transforms(final_objs)
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

        # Gather pre-export telemetry
        submesh_names = [o.name for o in final_objs]
        mat_slots = sorted({m.name for o in final_objs for m in o.data.materials if m is not None})
        final_tris = sum(count_mesh_tris(o) for o in final_objs)
        wheel_aspect = round(sum(wheel_ratios) / len(wheel_ratios), 4) if wheel_ratios else None

        # 12. Export glTF 2.0 (.glb, +Y up, +Z forward via export_yup=True)
        raw_out_path.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=str(raw_out_path),
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_materials="EXPORT",
            export_normals=True,
            export_texcoords=True,
            export_cameras=False,
            export_lights=False,
            export_animations=False,
            export_draco_mesh_compression_enable=False,
        )

        results[model_key] = {
            "blender_tris": final_tris,
            "blender_dims_m": {
                "width": round(final_w, 4),
                "length": round(final_l, 4),
                "height": round(final_h, 4),
            },
            "submeshes": submesh_names,
            "material_slots": mat_slots,
            "wheel_aspect_ratio": wheel_aspect,
            "auto_rotated_z_deg": rot_z_deg,
        }
        print(
            f"  [OK] {model_key}: {final_tris} tris | "
            f"L={final_l:.2f} W={final_w:.2f} H={final_h:.2f} | "
            f"submeshes={submesh_names} | mats={len(mat_slots)}"
        )

    Path(args.report_json).write_text(json.dumps(results, indent=2), encoding="utf-8")


# ============================================================================
# OUTER PYTHON ORCHESTRATOR (trimesh + gltf-transform Draco + JSON Audit)
# ============================================================================

def inspect_glb_json(glb_path: Path) -> dict[str, Any]:
    """Read glTF 2.0 JSON chunk directly from a .glb file."""
    data = glb_path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"Invalid GLB header: {glb_path}")
    chunk_len = struct.unpack("<I", data[12:16])[0]
    chunk_type = data[16:20]
    if chunk_type != b"JSON":
        raise ValueError(f"First GLB chunk is not JSON: {glb_path}")
    return json.loads(data[20 : 20 + chunk_len].decode("utf-8"))


def compute_glb_json_bounds(gltf: dict[str, Any]) -> tuple[list[float], list[float]]:
    """Compute overall min/max bounds from glTF POSITION accessors (works even with Draco!)."""
    accessors = gltf.get("accessors", [])
    meshes = gltf.get("meshes", [])
    gmin = [1e9, 1e9, 1e9]
    gmax = [-1e9, -1e9, -1e9]
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            pos_idx = prim.get("attributes", {}).get("POSITION")
            if pos_idx is None:
                continue
            acc = accessors[pos_idx]
            if "min" in acc and "max" in acc:
                for i in range(3):
                    gmin[i] = min(gmin[i], float(acc["min"][i]))
                    gmax[i] = max(gmax[i], float(acc["max"][i]))
    return gmin, gmax


def discover_source_assets(only_keys: set[str] | None = None) -> list[dict[str, str]]:
    """Discover raw assets from assets_raw/tw_sculpted/ (primary) and assets_raw/cc0/ (fallback)."""
    found: dict[str, Path] = {}
    supported_exts = (".glb", ".gltf", ".blend", ".obj", ".fbx")

    # Priority 1: CC0 assets (only if matching a catalog key)
    if ASSETS_RAW_CC0.exists():
        for p in sorted(ASSETS_RAW_CC0.rglob("*")):
            if p.is_file() and p.suffix.lower() in supported_exts:
                stem = p.stem.lower()
                if stem in ASSET_CATALOG and stem not in found:
                    found[stem] = p

    # Priority 2: Taiwan sculpted Studio SubSurf assets (always takes precedence)
    if ASSETS_RAW_SCULPTED.exists():
        for p in sorted(ASSETS_RAW_SCULPTED.glob("*")):
            if p.is_file() and p.suffix.lower() in supported_exts:
                stem = p.stem.lower()
                # Prefer .glb over .blend if both exist for the same stem
                if stem not in found or p.suffix.lower() == ".glb":
                    found[stem] = p

    # Order cleanly according to ASSET_CATALOG, then any extra keys alphabetically
    ordered_keys = [k for k in ASSET_CATALOG if k in found] + sorted(k for k in found if k not in ASSET_CATALOG)
    if only_keys:
        ordered_keys = [k for k in ordered_keys if k in only_keys]

    return [{"key": k, "src_path": str(found[k])} for k in ordered_keys]


def run_orchestrator(args: argparse.Namespace) -> int:
    import trimesh  # type: ignore

    blender_cfg = json.loads(BLENDER_PATH_JSON.read_text(encoding="utf-8"))
    blender_exe = blender_cfg["blender_exe"]
    dimensions_data = json.loads(DIMENSIONS_JSON.read_text(encoding="utf-8"))

    only_keys = {k.strip().lower() for k in args.only.split(",") if k.strip()} if args.only else None
    discovered = discover_source_assets(only_keys)
    if not discovered:
        print(f"[ERROR] No source assets found in {ASSETS_RAW_SCULPTED} or {ASSETS_RAW_CC0}")
        return 1

    print(f"[FACTORY] Found {len(discovered)} raw assets to normalize with {blender_cfg['version']}")
    MODELS_OUT_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="tad_clay_factory_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        jobs = []
        for item in discovered:
            raw_out = tmp_dir / f"{item['key']}_raw.glb"
            jobs.append({
                "key": item["key"],
                "src_path": item["src_path"],
                "raw_out_path": str(raw_out),
            })

        jobs_json = tmp_dir / "jobs.json"
        report_json = tmp_dir / "blender_report.json"
        jobs_json.write_text(json.dumps(jobs, indent=2), encoding="utf-8")

        # Step 1: Run Blender 5.1 batch worker
        cmd = [
            blender_exe,
            "--background",
            "--python",
            str(Path(__file__).resolve()),
            "--",
            "--blender-worker",
            "--jobs-json",
            str(jobs_json),
            "--report-json",
            str(report_json),
        ]
        print("[FACTORY] Launching Blender 5.1.1 normalization & Studio Clay PBR pass...")
        proc = subprocess.run(cmd, cwd=str(REPO_ROOT), check=False)
        if proc.returncode != 0:
            print(f"[ERROR] Blender worker failed with exit code {proc.returncode}")
            return proc.returncode

        blender_report = json.loads(report_json.read_text(encoding="utf-8"))

        # Step 2: trimesh validation + Draco compression + final glTF JSON audit
        manifest_entries: list[dict[str, Any]] = []
        warnings_list: list[str] = []
        hard_failures: list[str] = []

        for job in jobs:
            key = job["key"]
            raw_glb = Path(job["raw_out_path"])
            final_glb = MODELS_OUT_DIR / f"{key}.glb"
            spec = ASSET_CATALOG.get(key, {})
            target_dims = load_target_dims(dimensions_data, key)
            b_info = blender_report[key]

            # 2a. Pre-Draco trimesh verification (exact decoded vertices!)
            scene = trimesh.load(str(raw_glb))
            if isinstance(scene, trimesh.Trimesh):
                bounds = scene.bounds
                tri_count = int(len(scene.faces))
            else:
                bounds = scene.bounds
                tri_count = int(sum(len(g.faces) for g in scene.geometry.values()))

            min_y = float(bounds[0][1])
            ext_x = float(bounds[1][0] - bounds[0][0])  # width
            ext_y = float(bounds[1][1] - bounds[0][1])  # height
            ext_z = float(bounds[1][2] - bounds[0][2])  # length (+Z forward)

            # Check ground lock
            if abs(min_y) >= 0.002:
                hard_failures.append(f"{key}: min_y={min_y:.5f}m (must be < 0.002m)")

            # Check width / height error vs constants/dimensions.json
            w_err = abs(ext_x - target_dims["width"]) / max(target_dims["width"], 0.01)
            h_err = abs(ext_y - target_dims["height"]) / max(target_dims["height"], 0.01)
            l_err = abs(ext_z - target_dims["length"]) / max(target_dims["length"], 0.01)
            if spec.get("dim_key") is not None:
                if w_err > 0.08 or h_err > 0.08 or l_err > 0.08:
                    warnings_list.append(
                        f"{key}: dim delta L={l_err*100:.1f}% W={w_err*100:.1f}% H={h_err*100:.1f}% "
                        f"(actual {ext_z:.2f}x{ext_x:.2f}x{ext_y:.2f} vs target "
                        f"{target_dims['length']:.2f}x{target_dims['width']:.2f}x{target_dims['height']:.2f})"
                    )

            # Check wheel roundness
            wheel_aspect = b_info.get("wheel_aspect_ratio")
            if wheel_aspect is not None and not (0.95 <= wheel_aspect <= 1.05):
                hard_failures.append(f"{key}: wheel_aspect_ratio={wheel_aspect} outside [0.95, 1.05]")

            # Check triangle budget
            if tri_count > 15000:
                hard_failures.append(f"{key}: tris={tri_count} > 15,000 hard limit")

            # 2b. Draco compression via gltf-transform optimize
            # NOTE: --join false preserves named emissive submeshes & mesh_contact_ao
            # NOTE: --palette false preserves distinct Studio Clay PBR material slots
            # NOTE: --simplify false preserves exact sculpted automotive contours & normals
            opt_cmd = [
                "npx.cmd",
                "gltf-transform",
                "optimize",
                str(raw_glb),
                str(final_glb),
                "--compress",
                "draco",
                "--join",
                "false",
                "--palette",
                "false",
                "--simplify",
                "false",
                "--texture-compress",
                "false",
            ]
            opt_proc = subprocess.run(
                opt_cmd,
                cwd=str(WEB_DIR),
                capture_output=True,
                text=True,
                check=False,
            )
            if opt_proc.returncode != 0 or not final_glb.exists():
                hard_failures.append(f"{key}: gltf-transform optimize failed: {opt_proc.stderr.strip()}")
                continue

            # 2c. Audit final Draco GLB JSON chunk
            gltf_json = inspect_glb_json(final_glb)
            exts_used = gltf_json.get("extensionsUsed", [])
            draco_ok = "KHR_draco_mesh_compression" in exts_used
            if not draco_ok:
                hard_failures.append(f"{key}: final GLB missing KHR_draco_mesh_compression")

            final_meshes = gltf_json.get("meshes", [])
            final_nodes = gltf_json.get("nodes", [])
            final_mats = [m.get("name", "") for m in gltf_json.get("materials", [])]
            final_submeshes = sorted({
                n.get("name", "") for n in final_nodes if "mesh" in n and n.get("name")
            })
            draw_calls = len(final_meshes)
            max_dc = int(spec.get("max_draw_calls", 6))
            if spec.get("category") in ("hero_vehicle", "vehicle", "emergency_vehicle", "heavy_vehicle") and draw_calls > max_dc:
                hard_failures.append(f"{key}: draw_calls={draw_calls} > {max_dc}")

            jmin, jmax = compute_glb_json_bounds(gltf_json)
            draco_min_y = float(jmin[1])
            if abs(draco_min_y) >= 0.005:
                hard_failures.append(f"{key}: post-Draco min_y={draco_min_y:.5f}m")

            # Ensure NOT a single-color dip (at least 2 distinct non-AO materials)
            non_ao_mats = [m for m in final_mats if m != "MAT_CONTACT_AO"]
            if len(non_ao_mats) < 2:
                warnings_list.append(f"{key}: only {len(non_ao_mats)} material slot(s): {non_ao_mats}")

            size_kb = round(final_glb.stat().st_size / 1024.0, 2)

            entry = {
                "key": key,
                "file": f"{key}.glb",
                "entity_types": spec.get("entity_types", [key]),
                "category": spec.get("category", "prop"),
                "dimensions_m": {
                    "length": round(ext_z, 3),
                    "width": round(ext_x, 3),
                    "height": round(ext_y, 3),
                },
                "target_dimensions_m": {
                    "length": round(target_dims["length"], 3),
                    "width": round(target_dims["width"], 3),
                    "height": round(target_dims["height"], 3),
                },
                "min_y_m": round(min_y, 5),
                "tris": tri_count,
                "size_kb": size_kb,
                "draw_calls": draw_calls,
                "material_slots": sorted(final_mats),
                "submeshes": final_submeshes,
                "wheel_aspect_ratio": wheel_aspect,
                "draco_compressed": draco_ok,
                "forward_axis": "+Z",
                "up_axis": "+Y",
                "replacement_guide": (
                    f"Drop replacement mesh into assets_raw/tw_sculpted/{key}.glb "
                    f"(tag parts: body/glass/trim/rim/mesh_headlight/mesh_brakelight/mesh_ehmi/mesh_siren_red/mesh_siren_blue/mesh_baton) "
                    f"and re-run: d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\blender_asset_factory.py --only {key}"
                ),
            }
            manifest_entries.append(entry)

        # Merge with existing manifest if --only was used
        if only_keys and MANIFEST_OUT_PATH.exists():
            existing = json.loads(MANIFEST_OUT_PATH.read_text(encoding="utf-8"))
            existing_map = {m["key"]: m for m in existing.get("models", [])}
            for e in manifest_entries:
                existing_map[e["key"]] = e
            ordered = [existing_map[k] for k in ASSET_CATALOG if k in existing_map] + [
                v for k, v in sorted(existing_map.items()) if k not in ASSET_CATALOG
            ]
            manifest_entries = ordered

        manifest_doc = {
            "schema_version": "2.0.0",
            "generator": "scripts/blender_asset_factory.py (Blender 5.1.1 + gltf-transform Draco)",
            "coordinate_system": {
                "forward_axis": "+Z",
                "up_axis": "+Y",
                "origin": "bottom_ground_center (min_y = 0.000m)",
                "three_r3f_wrapper_rotation_y": "Math.PI / 2 (maps glTF +Z nose onto local +X heading=0)",
            },
            "draco_decoder_path": "draco/",
            "material_system": "Tesla Studio Clay 5-Slot PBR (sRGB->Linear calibrated)",
            "total_models": len(manifest_entries),
            "total_size_kb": round(sum(m["size_kb"] for m in manifest_entries), 2),
            "models": manifest_entries,
        }
        MANIFEST_OUT_PATH.write_text(json.dumps(manifest_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Print crisp audit summary table
    print("\n" + "=" * 112)
    print(f"{'KEY':<18} {'L×W×H (m)':<20} {'MIN_Y':>8} {'TRIS':>7} {'KB':>7} {'DC':>3} {'MATS':>4}  SUBMESHES")
    print("-" * 112)
    for m in manifest_entries:
        d = m["dimensions_m"]
        dim_s = f"{d['length']:.2f}×{d['width']:.2f}×{d['height']:.2f}"
        print(
            f"{m['key']:<18} {dim_s:<20} {m['min_y_m']:>8.4f} {m['tris']:>7d} "
            f"{m['size_kb']:>7.1f} {m['draw_calls']:>3d} {len(m['material_slots']):>4d}  "
            f"{', '.join(m['submeshes'])}"
        )
    print("=" * 112)
    print(f"Total models: {len(manifest_entries)} | Total size: {manifest_doc['total_size_kb']:.1f} KB | Manifest: {MANIFEST_OUT_PATH}")

    if warnings_list:
        print("\n[WARNINGS]")
        for w in warnings_list:
            print(f"  ! {w}")

    if hard_failures:
        print("\n[HARD FAILURES]")
        for f in hard_failures:
            print(f"  X {f}")
        return 2

    print("\n[FACTORY] ALL ASSETS PASSED VERIFICATION & DRACO OPTIMIZATION!")
    return 0


def main() -> int:
    # Blender passes its own args before `--`
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]

    parser = argparse.ArgumentParser(description="Blender 5.1 Tesla Studio Clay PBR Asset Factory")
    parser.add_argument("--blender-worker", action="store_true", help="Internal Blender worker mode")
    parser.add_argument("--jobs-json", type=str, default="", help="Path to jobs JSON for Blender worker")
    parser.add_argument("--report-json", type=str, default="", help="Path to report JSON output")
    parser.add_argument("--only", type=str, default="", help="Comma-separated subset of model keys to process")
    args = parser.parse_args(argv)

    if args.blender_worker:
        run_blender_worker(args)
        return 0
    return run_orchestrator(args)


if __name__ == "__main__":
    raise SystemExit(main())
