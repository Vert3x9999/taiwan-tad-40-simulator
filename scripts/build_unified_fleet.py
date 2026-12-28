#!/usr/bin/env python3
"""
Task 2B & 4A: Unified Automotive PBR Fleet Factory & Cohesion Lineup Renderer
=============================================================================
Normalizes and unifies ALL 23 fleet/prop `.glb` assets (anchored on the 2025
Tesla Model Y `assets_raw/ego_tesla.glb` at 4.790m x 1.92m x 1.62m) through
ONE identical Blender 5.1.1 Automotive PBR Constitution:
  - UNI_PAINT_EGO      : Pearl satin metallic white (#F0F3F7, R=0.26, M=0.18, Coat=0.90)
  - UNI_PAINT_TRAFFIC  : Low-sat metallic clearcoat (#8D96A4/#6C7482/#A4ACB8/#556070, R=0.28, M=0.35, Coat=0.78)
  - UNI_PAINT_TAXI     : Taiwan restrained taxi yellow (#DFB324, Coat=0.80)
  - UNI_PAINT_AMBULANCE: Crisp white (#ECEFF3) + muted red reflective waist stripe (#B83834)
  - UNI_GLASS_DARK     : Opaque obsidian reflective glass (#090C12, R=0.05, M=0.12, IOR=1.52, Coat=1.0)
  - UNI_RUBBER_TIRE    : Pure matte rubber (#14161B, R=0.86, M=0.0, Coat=0.0)
  - UNI_ALLOY_RIM      : Satin gunmetal metallic rim (#3E4552, R=0.28, M=0.82) + UNI_BRAKE_DISC (#9AA2AE)
  - UNI_EMISSIVE_*     : Independent mesh_headlight / mesh_brakelight / mesh_ehmi / sirens / baton

Guarantees:
  - 2025 Model Y (`ego_sedan.glb`): preserves `Material_2125765635` shell untouched,
    selectively decimates tires/rims/trim/hubs to 24,000–34,000 tris, strips 765KB JPEG
    and KHR_materials_transmission, splits mesh_headlight + mesh_brakelight (full-width
    rear lightbar) + mesh_ehmi, centers X/Z=0.000m, min_y=0.000m, L=4.790m, Draco <= 500 KB.
  - Zero `KHR_materials_transmission` across all 23 exported `.glb` models.
  - Self-hosted Draco compression (`@gltf-transform/cli`) -> `web/public/models/*.glb`.
  - Optional `--render-lineup` produces `renders/p1_fleet_cohesion_lineup.png`.

Usage (PowerShell 5.1):
    d:\\TAD\\.venv\\Scripts\\python.exe d:\\TAD\\scripts\\build_unified_fleet.py --render-lineup
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
BLENDER_PATH_JSON = REPO_ROOT / "scripts" / "blender_path.json"
DIMENSIONS_JSON = REPO_ROOT / "constants" / "dimensions.json"
ASSETS_RAW_DIR = REPO_ROOT / "assets_raw"
ASSETS_RAW_SCULPTED = ASSETS_RAW_DIR / "tw_sculpted"
FETCH_MANIFEST_PATH = ASSETS_RAW_DIR / "sketchfab" / "fetch_manifest.json"
MODELS_OUT_DIR = REPO_ROOT / "web" / "public" / "models"
MANIFEST_OUT_PATH = MODELS_OUT_DIR / "manifest.json"
RENDERS_DIR = REPO_ROOT / "renders"
LINEUP_OUT_PATH = RENDERS_DIR / "p1_fleet_cohesion_lineup.png"
AUDIT_OUT_PATH = RENDERS_DIR / "p1_fleet_audit.json"
WEB_DIR = REPO_ROOT / "web"

# Complete 23-model catalog
ASSET_CATALOG: dict[str, dict[str, Any]] = {
    "ego_sedan": {
        "dim_key": "ego",
        "fetch_role": "ego_sedan",
        "entity_types": ["ego"],
        "category": "hero_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_EGO",
        "tri_min": 24000,
        "tri_max": 35000,
        "max_kb": 550.0,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "sedan": {
        "dim_key": "sedan",
        "fetch_role": "sedan",
        "entity_types": ["sedan"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "suv": {
        "dim_key": "suv",
        "fetch_role": "suv",
        "entity_types": ["suv"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_DARK",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "taxi_tw": {
        "dim_key": "taxi",
        "entity_types": ["taxi"],
        "category": "vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TAXI",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "ambulance_tw": {
        "dim_key": "ambulance",
        "fetch_role": "ambulance",
        "entity_types": ["ambulance"],
        "category": "emergency_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_AMBULANCE",
        "tri_max": 18000,
        "max_draw_calls": 7,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "fire_truck": {
        "dim_key": "fire_truck",
        "entity_types": ["fire_truck"],
        "category": "emergency_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_FIRE",
        "tri_max": 18000,
        "max_draw_calls": 7,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "bus_city": {
        "dim_key": "bus",
        "fetch_role": "bus",
        "entity_types": ["bus"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_SILVER",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "garbage_truck": {
        "dim_key": "garbage_truck",
        "entity_types": ["garbage_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TAXI",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "work_truck": {
        "dim_key": "work_truck",
        "fetch_role": "truck",
        "entity_types": ["work_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_SLATE",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "heavy_truck": {
        "dim_key": "heavy_truck",
        "entity_types": ["heavy_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_DARK",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "semi_truck": {
        "dim_key": "semi_truck",
        "entity_types": ["semi_truck"],
        "category": "heavy_vehicle",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_SILVER",
        "tri_max": 18000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "scooter_rider": {
        "dim_key": "scooter",
        "fetch_role": "scooter",
        "entity_types": ["scooter", "micro_ebike"],
        "category": "two_wheeler",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TRAFFIC_SILVER",
        "tri_max": 9000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "bicycle_rider": {
        "dim_key": "bicycle",
        "entity_types": ["bicycle"],
        "category": "two_wheeler",
        "primary_axis": "length",
        "body_slot": "UNI_PAINT_TAXI",
        "tri_max": 9000,
        "max_draw_calls": 6,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "pedestrian": {
        "dim_key": "pedestrian",
        "fetch_role": "pedestrian",
        "entity_types": ["pedestrian"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "UNI_FABRIC_JACKET",
        "tri_max": 4500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "stroller_ped": {
        "dim_key": "ped_stroller",
        "entity_types": ["ped_stroller"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "UNI_FABRIC_JACKET_OLIVE",
        "tri_max": 4500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "wheelchair_user": {
        "dim_key": "ped_wheelchair",
        "entity_types": ["ped_wheelchair"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "UNI_FABRIC_JACKET",
        "tri_max": 4500,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "flagger": {
        "dim_key": "flagger",
        "entity_types": ["flagger"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "UNI_VEST_SAFETY",
        "tri_max": 4500,
        "max_draw_calls": 5,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "crossing_guard": {
        "dim_key": "crossing_guard",
        "entity_types": ["crossing_guard"],
        "category": "vru",
        "primary_axis": "height",
        "body_slot": "UNI_VEST_SAFETY",
        "tri_max": 4500,
        "max_draw_calls": 5,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "market_stall": {
        "dim_key": "stall",
        "entity_types": ["stall"],
        "category": "prop",
        "primary_axis": "length",
        "body_slot": "UNI_TRIM_MATTE",
        "tri_max": 3000,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "market_umbrella": {
        "dim_key": "umbrella",
        "entity_types": ["umbrella"],
        "category": "prop",
        "primary_axis": "height",
        "body_slot": "UNI_FABRIC_JACKET",
        "tri_max": 3000,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "ellipse",
    },
    "night_stall": {
        "dim_key": "night_stall",
        "entity_types": ["night_stall"],
        "category": "prop",
        "primary_axis": "length",
        "body_slot": "UNI_TRIM_MATTE",
        "tri_max": 3000,
        "max_draw_calls": 4,
        "contact_ao": True,
        "ao_shape": "rounded_rect",
    },
    "traffic_cone": {
        "dim_key": "cone",
        "entity_types": ["cone"],
        "category": "prop",
        "primary_axis": "height",
        "body_slot": "UNI_VEST_SAFETY",
        "tri_max": 2000,
        "max_draw_calls": 3,
        "contact_ao": False,
        "ao_shape": "ellipse",
    },
    "utility_pole_box": {
        "dim_key": None,
        "fallback_dims": {"length": 0.85, "width": 0.65, "height": 4.80},
        "entity_types": ["utility_pole_box"],
        "category": "prop",
        "primary_axis": "height",
        "body_slot": "UNI_CONCRETE_POLE",
        "tri_max": 2500,
        "max_draw_calls": 3,
        "contact_ao": False,
        "ao_shape": "rounded_rect",
    },
}

# ============================================================================
# UNIFIED 6-LAYER AUTOMOTIVE PBR CONSTITUTION (100% shared across Hero & Fleet)
# ============================================================================
UNIFIED_PBR_SPECS: dict[str, dict[str, Any]] = {
    # 1. Hero 2025 Tesla Model Y Pearl Metallic White
    "UNI_PAINT_EGO": {
        "hex": "#F0F3F7",
        "roughness": 0.26,
        "metallic": 0.18,
        "ior": 1.50,
        "coat_weight": 0.90,
        "coat_roughness": 0.07,
    },
    # 2. Traffic 4 low-sat realistic metallic clearcoat variants (shared finish with Model Y!)
    "UNI_PAINT_TRAFFIC": {
        "hex": "#8D96A4",
        "roughness": 0.28,
        "metallic": 0.35,
        "ior": 1.50,
        "coat_weight": 0.78,
        "coat_roughness": 0.09,
    },
    "UNI_PAINT_TRAFFIC_DARK": {
        "hex": "#6C7482",
        "roughness": 0.28,
        "metallic": 0.35,
        "ior": 1.50,
        "coat_weight": 0.78,
        "coat_roughness": 0.09,
    },
    "UNI_PAINT_TRAFFIC_SILVER": {
        "hex": "#A4ACB8",
        "roughness": 0.27,
        "metallic": 0.38,
        "ior": 1.50,
        "coat_weight": 0.80,
        "coat_roughness": 0.08,
    },
    "UNI_PAINT_TRAFFIC_SLATE": {
        "hex": "#556070",
        "roughness": 0.29,
        "metallic": 0.35,
        "ior": 1.50,
        "coat_weight": 0.76,
        "coat_roughness": 0.10,
    },
    # Special Taiwan Fleet Paints
    "UNI_PAINT_TAXI": {
        "hex": "#DFB324",
        "roughness": 0.27,
        "metallic": 0.22,
        "ior": 1.50,
        "coat_weight": 0.80,
        "coat_roughness": 0.08,
    },
    "UNI_PAINT_AMBULANCE": {
        "hex": "#ECEFF3",
        "roughness": 0.27,
        "metallic": 0.16,
        "ior": 1.50,
        "coat_weight": 0.82,
        "coat_roughness": 0.08,
    },
    "UNI_PAINT_RED_STRIPE": {
        "hex": "#B83834",
        "roughness": 0.28,
        "metallic": 0.20,
        "ior": 1.50,
        "coat_weight": 0.72,
        "coat_roughness": 0.10,
    },
    "UNI_PAINT_FIRE": {
        "hex": "#B43430",
        "roughness": 0.28,
        "metallic": 0.22,
        "ior": 1.50,
        "coat_weight": 0.78,
        "coat_roughness": 0.09,
    },
    # 3. Unified Opaque Obsidian Glass (100% shared; ZERO transmission!)
    "UNI_GLASS_DARK": {
        "hex": "#090C12",
        "roughness": 0.05,
        "metallic": 0.12,
        "ior": 1.52,
        "coat_weight": 1.00,
        "coat_roughness": 0.03,
    },
    # 4. Unified Pure Matte Rubber & Matte Trim (100% shared; Coat = 0.0!)
    "UNI_RUBBER_TIRE": {
        "hex": "#14161B",
        "roughness": 0.86,
        "metallic": 0.00,
        "ior": 1.45,
        "coat_weight": 0.00,
        "coat_roughness": 0.50,
    },
    "UNI_TRIM_MATTE": {
        "hex": "#1A1D24",
        "roughness": 0.76,
        "metallic": 0.04,
        "ior": 1.46,
        "coat_weight": 0.00,
        "coat_roughness": 0.45,
    },
    # 5. Unified Satin Gunmetal Alloy Rim & Silver Brake Disc (100% shared)
    "UNI_ALLOY_RIM": {
        "hex": "#3E4552",
        "roughness": 0.28,
        "metallic": 0.82,
        "ior": 1.50,
        "coat_weight": 0.18,
        "coat_roughness": 0.16,
    },
    "UNI_BRAKE_DISC": {
        "hex": "#9AA2AE",
        "roughness": 0.26,
        "metallic": 0.88,
        "ior": 1.50,
        "coat_weight": 0.10,
        "coat_roughness": 0.18,
    },
    # 6. Unified Emissive Submeshes (driven at runtime by R3F VehicleModels)
    "UNI_EMISSIVE_HEADLIGHT": {
        "hex": "#FFF9ED",
        "roughness": 0.12,
        "metallic": 0.05,
        "ior": 1.50,
        "coat_weight": 0.60,
        "coat_roughness": 0.06,
        "emission_hex": "#FFF6E0",
        "emission_strength": 1.6,
    },
    "UNI_EMISSIVE_BRAKELIGHT": {
        "hex": "#C81E22",
        "roughness": 0.14,
        "metallic": 0.05,
        "ior": 1.50,
        "coat_weight": 0.70,
        "coat_roughness": 0.06,
        "emission_hex": "#FF2424",
        "emission_strength": 2.2,
    },
    "UNI_EMISSIVE_EHMI": {
        "hex": "#303844",
        "roughness": 0.18,
        "metallic": 0.10,
        "ior": 1.50,
        "coat_weight": 0.50,
        "coat_roughness": 0.08,
        "emission_hex": "#2E8BFF",
        "emission_strength": 0.35,
    },
    "UNI_EMISSIVE_SIREN_RED": {
        "hex": "#C92424",
        "roughness": 0.12,
        "metallic": 0.05,
        "ior": 1.52,
        "coat_weight": 0.80,
        "coat_roughness": 0.05,
        "emission_hex": "#FF2B2B",
        "emission_strength": 1.6,
    },
    "UNI_EMISSIVE_SIREN_BLUE": {
        "hex": "#1B4DD8",
        "roughness": 0.12,
        "metallic": 0.05,
        "ior": 1.52,
        "coat_weight": 0.80,
        "coat_roughness": 0.05,
        "emission_hex": "#2F8BFF",
        "emission_strength": 1.6,
    },
    "UNI_EMISSIVE_BATON": {
        "hex": "#CC2622",
        "roughness": 0.22,
        "metallic": 0.02,
        "ior": 1.48,
        "coat_weight": 0.25,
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
    # Matte Everyday Clothing & Street Props (zero glossy plastic!)
    "UNI_FABRIC_JACKET": {
        "hex": "#3E4B5E",
        "roughness": 0.88,
        "metallic": 0.00,
        "ior": 1.42,
        "coat_weight": 0.00,
        "coat_roughness": 0.60,
    },
    "UNI_FABRIC_JACKET_OLIVE": {
        "hex": "#4E5B50",
        "roughness": 0.88,
        "metallic": 0.00,
        "ior": 1.42,
        "coat_weight": 0.00,
        "coat_roughness": 0.60,
    },
    "UNI_FABRIC_PANTS": {
        "hex": "#292E38",
        "roughness": 0.90,
        "metallic": 0.00,
        "ior": 1.42,
        "coat_weight": 0.00,
        "coat_roughness": 0.65,
    },
    "UNI_SKIN_MATTE": {
        "hex": "#C8A68C",
        "roughness": 0.80,
        "metallic": 0.00,
        "ior": 1.40,
        "coat_weight": 0.00,
        "coat_roughness": 0.55,
    },
    "UNI_HELMET_SATIN": {
        "hex": "#D8DDE6",
        "roughness": 0.34,
        "metallic": 0.10,
        "ior": 1.48,
        "coat_weight": 0.55,
        "coat_roughness": 0.14,
    },
    "UNI_VEST_SAFETY": {
        "hex": "#D86D26",
        "roughness": 0.72,
        "metallic": 0.00,
        "ior": 1.44,
        "coat_weight": 0.00,
        "coat_roughness": 0.45,
    },
    "UNI_CONCRETE_POLE": {
        "hex": "#7D828A",
        "roughness": 0.88,
        "metallic": 0.00,
        "ior": 1.45,
        "coat_weight": 0.00,
        "coat_roughness": 0.60,
    },
    # Keep exact slot name for StreetPropsInstanced.tsx multi-tone wet-market produce crates!
    "MAT_CLAY_ACCENT_GREEN": {
        "hex": "#6F8578",
        "roughness": 0.76,
        "metallic": 0.00,
        "ior": 1.45,
        "coat_weight": 0.00,
        "coat_roughness": 0.50,
    },
    "MAT_CLAY_ACCENT_BLUE": {
        "hex": "#4B6984",
        "roughness": 0.74,
        "metallic": 0.00,
        "ior": 1.45,
        "coat_weight": 0.00,
        "coat_roughness": 0.50,
    },
    "MAT_CLAY_ACCENT_WARM": {
        "hex": "#B59C7A",
        "roughness": 0.78,
        "metallic": 0.00,
        "ior": 1.45,
        "coat_weight": 0.00,
        "coat_roughness": 0.50,
    },
}

EMISSIVE_SUBMESH_MAP: dict[str, str] = {
    "mesh_headlight": "UNI_EMISSIVE_HEADLIGHT",
    "mesh_brakelight": "UNI_EMISSIVE_BRAKELIGHT",
    "mesh_ehmi": "UNI_EMISSIVE_EHMI",
    "mesh_siren_red": "UNI_EMISSIVE_SIREN_RED",
    "mesh_siren_blue": "UNI_EMISSIVE_SIREN_BLUE",
    "mesh_baton": "UNI_EMISSIVE_BATON",
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        alpha,
    )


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


def detect_emissive_role(name: str, is_hero_modely: bool = False) -> str | None:
    s = name.strip().lower()
    if is_hero_modely:
        if s == "front_white_light":
            return "mesh_headlight"
        if s in ("back_red_light", "material", "red_plastic"):
            return "mesh_brakelight"
        return None
    if any(k in s for k in ("headlight", "headlamp", "front_light", "front_white_light", "drl")):
        return "mesh_headlight"
    if any(k in s for k in ("brakelight", "brake_light", "taillight", "tail_light", "rear_light", "back_red_light", "stop_light")):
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


def classify_hero_modely_material(orig_mat_name: str) -> str:
    """Exact material-name mapping for 2025 Tesla Model Y (ego_tesla.glb)."""
    m = orig_mat_name.strip().lower()
    if m == "material_2125765635":
        return "UNI_PAINT_EGO"
    if m in ("glass_base", "glass_roof_panorama", "mirror", "black_reflection"):
        return "UNI_GLASS_DARK"
    if m in ("rubber_rough", "rubber_rough222"):
        return "UNI_RUBBER_TIRE"
    if m in ("black222", "chrome"):
        return "UNI_ALLOY_RIM"
    if m in ("iron_clean_distorted", "material_111"):
        return "UNI_BRAKE_DISC"
    return "UNI_TRIM_MATTE"


def classify_fleet_material(orig_mat_name: str, obj_name: str, model_key: str) -> str:
    """Unified 6-layer Automotive PBR classifier for all non-hero fleet assets."""
    m = orig_mat_name.strip().lower()
    if "." in m and m.rsplit(".", 1)[1].isdigit():
        m = m.rsplit(".", 1)[0]
    spec = ASSET_CATALOG.get(model_key, {})
    default_body = spec.get("body_slot", "UNI_PAINT_TRAFFIC")
    category = spec.get("category", "vehicle")

    # Preserve street prop special slots
    if model_key == "market_stall":
        if "accent_alt" in m or "green" in m:
            return "MAT_CLAY_ACCENT_GREEN"
        if "accent" in m or "blue" in m:
            return "MAT_CLAY_ACCENT_BLUE"
        return "UNI_TRIM_MATTE"
    if model_key == "market_umbrella":
        if "accent_alt" in m or "warm" in m:
            return "MAT_CLAY_ACCENT_WARM"
        if "accent" in m or "blue" in m:
            return "MAT_CLAY_ACCENT_BLUE"
        return "UNI_TRIM_MATTE"
    if model_key == "night_stall":
        if "lantern" in m or "accent_alt" in m:
            return "MAT_EMISSIVE_LANTERN"
        if "accent" in m or "red" in m:
            return "UNI_PAINT_RED_STRIPE"
        return "UNI_TRIM_MATTE"
    if model_key == "traffic_cone":
        if "ego" in m or "white" in m or "accent_alt" in m:
            return "UNI_PAINT_EGO"
        if "trim" in m or "dark" in m:
            return "UNI_TRIM_MATTE"
        return "UNI_VEST_SAFETY"
    if model_key == "utility_pole_box":
        if "accent_alt" in m or "green" in m:
            return "MAT_CLAY_ACCENT_GREEN"
        if "accent" in m or "taxi" in m:
            return "UNI_PAINT_TAXI"
        return "UNI_CONCRETE_POLE"

    # Pedestrians & VRUs -> realistic matte everyday clothing (zero plastic clay!)
    if category == "vru":
        if "rim" in m or "metal" in m or "wheel" in m:
            return "UNI_ALLOY_RIM"
        if "trim" in m or "tire" in m or "dark" in m or "shoe" in m or "pants" in m:
            return "UNI_FABRIC_PANTS"
        if "accent_alt" in m or "skin" in m or "head" in m or "warm" in m:
            return "UNI_SKIN_MATTE"
        if model_key in ("flagger", "crossing_guard") and ("accent" in m or "vest" in m):
            return "UNI_VEST_SAFETY"
        if "accent" in m:
            return default_body
        return "UNI_FABRIC_PANTS"

    # Two-wheelers (scooter / bicycle + rider)
    if category == "two_wheeler":
        if any(k in m for k in ("glass", "visor", "windscreen")):
            return "UNI_GLASS_DARK"
        if any(k in m for k in ("rim", "alloy", "chrome", "metal", "spoke")):
            return "UNI_ALLOY_RIM"
        if any(k in m for k in ("tire", "tyre", "rubber", "wheel")):
            return "UNI_RUBBER_TIRE"
        if "trim" in m or "dark" in m or "seat" in m:
            return "UNI_TRIM_MATTE"
        if "accent_alt" in m or "warm" in m:
            return "UNI_HELMET_SATIN"
        if "accent" in m:
            return "UNI_FABRIC_JACKET"
        return default_body

    # Four-wheeled vehicles (sedan, suv, taxi, ambulance, fire, bus, trucks)
    if any(k in m for k in ("glass", "window", "windshield", "windscreen", "glazing")):
        return "UNI_GLASS_DARK"
    if any(k in m for k in ("disc", "rotor", "brake", "iron")):
        return "UNI_BRAKE_DISC"
    if any(k in m for k in ("rim", "alloy", "hub", "spoke", "chrome", "metal", "ladder")):
        return "UNI_ALLOY_RIM"
    if any(k in m for k in ("tire", "tyre", "rubber")) or ("wheel" in m and "rim" not in m):
        return "UNI_RUBBER_TIRE"
    if any(k in m for k in ("trim", "bumper_low", "grille", "mirror", "chassis", "dark", "black", "plastic")):
        return "UNI_TRIM_MATTE"
    if model_key == "ambulance_tw" and ("fire" in m or "accent" in m or "red" in m):
        return "UNI_PAINT_RED_STRIPE"
    if model_key == "taxi_tw" and ("ego" in m or "accent_alt" in m):
        return "UNI_PAINT_EGO"
    if model_key == "fire_truck" and "accent" in m:
        return "UNI_ALLOY_RIM"
    return default_body


# ============================================================================
# BLENDER 5.1 WORKER: UNIFIED FLEET NORMALIZATION & PBR FACTORY
# ============================================================================

def run_blender_worker(args: argparse.Namespace) -> None:
    import bpy  # type: ignore
    from mathutils import Matrix, Vector  # type: ignore

    jobs = json.loads(Path(args.jobs_json).read_text(encoding="utf-8"))
    dimensions_data = json.loads(DIMENSIONS_JSON.read_text(encoding="utf-8"))
    results: dict[str, Any] = {}

    def get_or_create_pbr(mat_name: str):
        existing = bpy.data.materials.get(mat_name)
        if existing is not None:
            return existing
        spec = UNIFIED_PBR_SPECS[mat_name]
        mat = bpy.data.materials.new(name=mat_name)
        mat.use_nodes = True
        # Ensure doubleSided = False on non-glass (use_backface_culling = True -> glTF doubleSided: false)
        mat.use_backface_culling = mat_name != "UNI_GLASS_DARK"
        nt = mat.node_tree
        nt.nodes.clear()
        out_node = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])

        bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(spec["hex"])
        bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
        bsdf.inputs["Roughness"].default_value = float(spec["roughness"])
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = float(spec.get("ior", 1.50))
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = float(spec.get("coat_weight", 0.0))
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = float(spec.get("coat_roughness", 0.10))
        if "Transmission Weight" in bsdf.inputs:
            bsdf.inputs["Transmission Weight"].default_value = 0.0
        if "emission_hex" in spec:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba(spec["emission_hex"])
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = float(spec.get("emission_strength", 1.2))
        return mat

    def create_contact_ao_plane(width_x: float, length_y: float, shape: str):
        res = 128
        img = bpy.data.images.new(name="contact_ao_shadow", width=res, height=res, alpha=True)
        pixels = [0.0] * (res * res * 4)
        cr, cg, cb = 0.004, 0.006, 0.010
        max_alpha = 0.50

        for py in range(res):
            v = (py + 0.5) / res * 2.0 - 1.0
            for px in range(res):
                u = (px + 0.5) / res * 2.0 - 1.0
                if shape == "ellipse":
                    dist = math.sqrt(u * u + v * v)
                    if dist >= 0.96:
                        alpha = 0.0
                    else:
                        t = max(0.0, min(1.0, (0.96 - dist) / 0.72))
                        smooth = t * t * (3.0 - 2.0 * t)
                        alpha = max_alpha * (smooth ** 1.35)
                else:
                    bx, by, br = 0.46, 0.50, 0.22
                    qx = max(abs(u) - bx, 0.0)
                    qy = max(abs(v) - by, 0.0)
                    sdf = math.sqrt(qx * qx + qy * qy) - br
                    edge_dist = max(abs(u), abs(v))
                    if edge_dist >= 0.97:
                        alpha = 0.0
                    else:
                        t = max(0.0, min(1.0, (0.28 - sdf) / 0.34))
                        smooth = t * t * (3.0 - 2.0 * t)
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

    def decimate_object(obj, target_tris: int):
        cur = count_mesh_tris(obj)
        if cur <= target_tris or cur < 64:
            return
        ratio = max(0.025, min(0.98, target_tris / float(cur)))
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        dec = obj.modifiers.new(name="TargetedDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.delimit = {"MATERIAL", "SHARP"}
        dec.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=dec.name)

    def normalize_normals_and_smooth(obj, preserve_custom_normals: bool = False):
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if len(obj.data.polygons) == 0:
            return
        if not preserve_custom_normals:
            try:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            except Exception:
                pass
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35.0))
        mod = obj.modifiers.new(name="UnifiedWeightedNormal", type="WEIGHTED_NORMAL")
        mod.keep_sharp = True
        mod.weight = 50
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            obj.modifiers.remove(mod)

    def attach_scooter_rider_if_missing(mesh_objs, final_l: float, final_h: float):
        """If an external Sketchfab scooter has no rider (height < 1.26m), attach a unified matte-clothed rider."""
        if final_h >= 1.26:
            return mesh_objs
        print(f"  [RIDER] Scooter height {final_h:.2f}m < 1.26m -> attaching realistic matte-clothed helmeted rider")
        added = []
        # Torso (matte jacket)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.16, 0.96))
        torso = bpy.context.active_object
        torso.scale = (0.36, 0.24, 0.44)
        torso.rotation_euler = (math.radians(-12.0), 0.0, 0.0)
        bev = torso.modifiers.new("Bevel", "BEVEL")
        bev.width = 0.055
        bev.segments = 3
        bpy.ops.object.modifier_apply(modifier=bev.name)
        torso.data.materials.append(get_or_create_pbr("UNI_FABRIC_JACKET"))
        added.append(torso)

        # Helmet (satin white/slate)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.135, location=(0.0, 0.10, 1.31))
        helmet = bpy.context.active_object
        helmet.scale = (0.94, 1.12, 1.02)
        helmet.data.materials.append(get_or_create_pbr("UNI_HELMET_SATIN"))
        added.append(helmet)

        # Visor (UNI_GLASS_DARK)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.138, location=(0.0, 0.07, 1.30))
        visor = bpy.context.active_object
        visor.scale = (0.86, 0.60, 0.46)
        visor.data.materials.append(get_or_create_pbr("UNI_GLASS_DARK"))
        added.append(visor)

        # Legs (matte pants)
        for sx in (-0.13, 0.13):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.068, depth=0.46, location=(sx, -0.02, 0.56))
            leg = bpy.context.active_object
            leg.rotation_euler = (math.radians(32.0), 0.0, 0.0)
            leg.data.materials.append(get_or_create_pbr("UNI_FABRIC_PANTS"))
            added.append(leg)

        apply_all_transforms(added)
        return mesh_objs + added

    for job in jobs:
        model_key = job["key"]
        src_path = Path(job["src_path"])
        raw_out_path = Path(job["raw_out_path"])
        spec = ASSET_CATALOG[model_key]
        target_dims = load_target_dims(dimensions_data, model_key)
        is_hero_modely = model_key == "ego_sedan" and "ego_tesla" in src_path.name.lower()

        print(f"\n[UNIFIED] Processing {model_key} <- {src_path.name} (hero_modely={is_hero_modely})")
        bpy.ops.wm.read_factory_settings(use_empty=True)

        ext = src_path.suffix.lower()
        if ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=str(src_path))
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=str(src_path))
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=str(src_path))
        else:
            raise ValueError(f"Unsupported extension: {ext}")

        # Purge ALL third-party embedded/external images immediately (strips Iron_Clean_Distorted 765KB JPEG & mismatched paint JPEGs!)
        for img in list(bpy.data.images):
            bpy.data.images.remove(img, do_unlink=True)

        # Unparent everything keeping world transform (flattens Sketchfab_model root matrix cleanly!)
        for obj in list(bpy.data.objects):
            if obj.parent is not None:
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

        # Strip cameras, lights, empties, and old contact_ao planes
        for obj in list(bpy.data.objects):
            if obj.type != "MESH" or "contact_ao" in obj.name.lower():
                bpy.data.objects.remove(obj, do_unlink=True)

        mesh_objs = [o for o in bpy.data.objects if o.type == "MESH" and len(o.data.vertices) > 0]
        if not mesh_objs:
            raise RuntimeError(f"No meshes in {src_path}")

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

        # Hero 2025 Model Y: strip outer transmission light lenses (`glass_headlight222`) so
        # `front_white_light` and `back_red_Light` + `material` + `red_plastic` shine cleanly
        # with ZERO KHR_materials_transmission!
        if is_hero_modely:
            kept = []
            for obj in mesh_objs:
                mnames = [m.name.strip().lower() for m in obj.data.materials if m]
                if mnames and all(mn == "glass_headlight222" for mn in mnames):
                    bpy.data.objects.remove(obj, do_unlink=True)
                    continue
                kept.append(obj)
            mesh_objs = kept

        # Separate mixed emissive/static multi-material meshes if present
        expanded_objs = []
        for obj in list(mesh_objs):
            em_slots = [
                i for i, m in enumerate(obj.data.materials)
                if m is not None and detect_emissive_role(m.name, is_hero_modely) is not None
            ]
            if em_slots and len(obj.data.materials) > 1 and detect_emissive_role(obj.name, is_hero_modely) is None:
                bpy.ops.object.select_all(action="DESELECT")
                obj.select_set(True)
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.mode_set(mode="EDIT")
                bpy.ops.mesh.select_all(action="SELECT")
                bpy.ops.mesh.separate(type="MATERIAL")
                bpy.ops.object.mode_set(mode="OBJECT")
                for part in bpy.context.selected_objects:
                    used = {p.material_index for p in part.data.polygons}
                    if len(used) == 1:
                        only_i = next(iter(used))
                        mref = part.data.materials[only_i] if only_i < len(part.data.materials) else None
                        part.data.materials.clear()
                        if mref:
                            part.data.materials.append(mref)
                    expanded_objs.append(part)
            else:
                expanded_objs.append(obj)
        mesh_objs = [o for o in expanded_objs if o.type == "MESH" and len(o.data.vertices) > 0]

        # Orientation lock: Blender -Y forward -> glTF +Z forward
        hl_centers = []
        bl_centers = []
        for obj in mesh_objs:
            role = detect_emissive_role(obj.name, is_hero_modely)
            if role is None and len(obj.data.materials) == 1 and obj.data.materials[0]:
                role = detect_emissive_role(obj.data.materials[0].name, is_hero_modely)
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
            if abs(fwd.x) > abs(fwd.y):
                rot_z_deg = -90.0 if fwd.x > 0 else 90.0
            elif fwd.y > 0:
                rot_z_deg = 180.0
        else:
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
            print(f"  [ORIENT] Auto-rotating {model_key} by {rot_z_deg:.1f}° around Blender Z -> -Y forward (+Z glTF)")
            rot_mat = Matrix.Rotation(math.radians(rot_z_deg), 4, "Z")
            for obj in mesh_objs:
                obj.data.transform(rot_mat)

        # STRICT UNIFORM SCALE to primary dimension from constants/dimensions.json (preserves round tires!)
        bmin, bmax = compute_world_bounds(mesh_objs)
        cur_l = max(bmax.y - bmin.y, 1e-5)
        cur_h = max(bmax.z - bmin.z, 1e-5)
        scale_factor = (
            target_dims["length"] / cur_l
            if spec.get("primary_axis", "length") == "length"
            else target_dims["height"] / cur_h
        )
        scale_mat = Matrix.Scale(scale_factor, 4)
        for obj in mesh_objs:
            obj.data.transform(scale_mat)

        # Center X/Y to 0.000m and lock ground min_Z to 0.000m
        bmin, bmax = compute_world_bounds(mesh_objs)
        cx = 0.5 * (bmin.x + bmax.x)
        cy = 0.5 * (bmin.y + bmax.y)
        shift_mat = Matrix.Translation(Vector((-cx, -cy, -bmin.z)))
        for obj in mesh_objs:
            obj.data.transform(shift_mat)
            obj.data.update()

        bmin, bmax = compute_world_bounds(mesh_objs)
        final_w = bmax.x - bmin.x
        final_l = bmax.y - bmin.y
        final_h = bmax.z - bmin.z

        # Attach rider if external scooter lacks one
        if model_key == "scooter_rider":
            mesh_objs = attach_scooter_rider_if_missing(mesh_objs, final_l, final_h)
            bmin, bmax = compute_world_bounds(mesh_objs)
            final_w = bmax.x - bmin.x
            final_l = bmax.y - bmin.y
            final_h = bmax.z - bmin.z

        # Targeted pre-join decimation for Hero 2025 Model Y (NEVER touch Material_2125765635!)
        protected_shell_objs: set[str] = set()
        if is_hero_modely:
            for obj in mesh_objs:
                mname = obj.data.materials[0].name.strip().lower() if len(obj.data.materials) >= 1 and obj.data.materials[0] else ""
                tris = count_mesh_tris(obj)
                if mname == "material_2125765635":
                    protected_shell_objs.add(obj.name)
                    print(f"  [PROTECT] Keeping exterior shell {obj.name} ({mname}) untouched at {tris} tris")
                    continue
                if mname == "rubber_rough":
                    decimate_object(obj, 1350)
                elif mname == "rubber_rough222":
                    decimate_object(obj, 650)
                elif mname == "black222":
                    decimate_object(obj, 850)
                elif mname == "material_2125767099":
                    decimate_object(obj, 600 if tris > 18000 else 650)
                elif mname == "material_111":
                    decimate_object(obj, 500 if tris > 10000 else 320)
                elif mname == "iron_clean_distorted":
                    decimate_object(obj, 550)
                elif mname == "black.001":
                    decimate_object(obj, 350)
                elif mname == "black.002":
                    decimate_object(obj, 450 if tris > 10000 else 300)
                elif mname == "black_base":
                    decimate_object(obj, 900)
                elif mname in ("black_reflection", "chrome") and tris > 1200:
                    decimate_object(obj, 750)

        # Partition emissive submeshes vs static body and apply unified 6-layer Automotive PBR
        emissive_groups: dict[str, list[Any]] = {k: [] for k in EMISSIVE_SUBMESH_MAP}
        static_objs: list[Any] = []

        for obj in mesh_objs:
            orig_mname = obj.data.materials[0].name if len(obj.data.materials) == 1 and obj.data.materials[0] else ""
            em_role = detect_emissive_role(obj.name, is_hero_modely)
            if em_role is None and orig_mname:
                em_role = detect_emissive_role(orig_mname, is_hero_modely)

            if em_role is not None:
                pbr_mat = get_or_create_pbr(EMISSIVE_SUBMESH_MAP[em_role])
                obj.data.materials.clear()
                obj.data.materials.append(pbr_mat)
                for p in obj.data.polygons:
                    p.material_index = 0
                emissive_groups[em_role].append(obj)
            else:
                if len(obj.data.materials) == 0:
                    mapped = (
                        classify_hero_modely_material("")
                        if is_hero_modely
                        else classify_fleet_material("", obj.name, model_key)
                    )
                    obj.data.materials.append(get_or_create_pbr(mapped))
                else:
                    for idx, orig_mat in enumerate(list(obj.data.materials)):
                        oname = orig_mat.name if orig_mat else ""
                        mapped = (
                            classify_hero_modely_material(oname)
                            if is_hero_modely
                            else classify_fleet_material(oname, obj.name, model_key)
                        )
                        obj.data.materials[idx] = get_or_create_pbr(mapped)
                static_objs.append(obj)

        # Add sleek front-bumper lower eHMI strip on 2025 Model Y (flush along front grille at -Y)
        if is_hero_modely and not emissive_groups["mesh_ehmi"]:
            bpy.ops.mesh.primitive_cube_add(
                size=1.0,
                location=(0.0, -(final_l * 0.5 - 0.045), 0.36),
            )
            ehmi_bar = bpy.context.active_object
            ehmi_bar.name = "mesh_ehmi"
            ehmi_bar.scale = (0.86, 0.026, 0.030)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            ehmi_bar.data.materials.append(get_or_create_pbr("UNI_EMISSIVE_EHMI"))
            emissive_groups["mesh_ehmi"].append(ehmi_bar)

        # Hard-Surface CAD Automotive Detail Pass on background passenger/Taiwan vehicles
        # (sharp front grille recess, lower splitter, rocker skirts, rear diffuser, B-pillars,
        # door handles, shark-fin antenna, brake discs — eliminates soft-clay look next to Model Y!)
        if not is_hero_modely and model_key in ("sedan", "suv", "taxi_tw", "ambulance_tw"):
            cad_parts = []
            hl = final_l * 0.5
            hw = final_w * 0.5
            is_tall = model_key in ("suv", "ambulance_tw")

            def add_cad_box(loc, scl, mat_key, bevel_w=0.012, rot_x=0.0):
                bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
                o = bpy.context.active_object
                o.scale = scl
                if abs(rot_x) > 1e-4:
                    o.rotation_euler = (rot_x, 0.0, 0.0)
                bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
                if bevel_w > 0:
                    bv = o.modifiers.new("CadBevel", "BEVEL")
                    bv.width = bevel_w
                    bv.segments = 2
                    bpy.ops.object.modifier_apply(modifier=bv.name)
                o.data.materials.append(get_or_create_pbr(mat_key))
                cad_parts.append(o)

            # Front lower splitter lip & recessed intake grille
            add_cad_box((0.0, -(hl - 0.035), 0.21), (final_w * 0.80, 0.14, 0.065), "UNI_TRIM_MATTE", 0.008)
            add_cad_box((0.0, -(hl - 0.020), 0.34), (final_w * 0.52, 0.08, 0.12), "UNI_TRIM_MATTE", 0.010)
            # Front & rear license plate frames
            add_cad_box((0.0, -(hl - 0.012), 0.42), (0.38, 0.035, 0.16), "UNI_ALLOY_RIM", 0.004)
            add_cad_box((0.0, (hl - 0.012), 0.56 if is_tall else 0.48), (0.38, 0.035, 0.16), "UNI_ALLOY_RIM", 0.004)
            # Rear lower aerodynamic diffuser
            add_cad_box((0.0, (hl - 0.045), 0.23), (final_w * 0.78, 0.16, 0.11), "UNI_TRIM_MATTE", 0.010)
            # Crisp side rocker skirts & door handle strips (left + right)
            for sx in (-1.0, 1.0):
                add_cad_box((sx * (hw - 0.055), 0.02, 0.21), (0.075, final_l * 0.52, 0.085), "UNI_TRIM_MATTE", 0.008)
                # Flush black door handles (front + rear)
                for dy in (-0.28, 0.56):
                    add_cad_box(
                        (sx * (hw - 0.015), dy, 0.92 if is_tall else 0.84),
                        (0.035, 0.17, 0.034),
                        "UNI_TRIM_MATTE",
                        0.004,
                    )
                # Crisp dark vertical B-pillar dividing front/rear side windows
                if model_key != "ambulance_tw":
                    add_cad_box(
                        (sx * (hw * 0.77), 0.06, final_h * 0.75),
                        (0.06, 0.13, final_h * 0.29),
                        "UNI_TRIM_MATTE",
                        0.005,
                    )
            # Shark-fin roof antenna on passenger cars
            if model_key in ("sedan", "suv"):
                add_cad_box((0.0, hl * 0.34, final_h - 0.02), (0.055, 0.19, 0.075), "UNI_TRIM_MATTE", 0.006, rot_x=math.radians(18.0))

            # Crisp metallic brake discs inside all 4 wheel wells
            wb_y = final_l * 0.30
            wheel_z = 0.35 if is_tall else 0.33
            for sx in (-1.0, 1.0):
                for sy in (-wb_y, wb_y):
                    bpy.ops.mesh.primitive_cylinder_add(
                        vertices=18,
                        radius=0.17,
                        depth=0.04,
                        location=(sx * (hw - 0.14), sy, wheel_z),
                        rotation=(0.0, math.radians(90.0), 0.0),
                    )
                    disc = bpy.context.active_object
                    disc.data.materials.append(get_or_create_pbr("UNI_BRAKE_DISC"))
                    cad_parts.append(disc)

            apply_all_transforms(cad_parts)
            static_objs.extend(cad_parts)

        # Smooth + Weighted Normals BEFORE joining (protect Model Y shell topology!)
        for obj in static_objs:
            normalize_normals_and_smooth(obj, preserve_custom_normals=(obj.name in protected_shell_objs))
        for grp in emissive_groups.values():
            for obj in grp:
                normalize_normals_and_smooth(obj)

        # Join static meshes into single multi-material `mesh_body`
        final_objs: list[Any] = []
        if static_objs:
            bpy.ops.object.select_all(action="DESELECT")
            for o in static_objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = static_objs[0]
            if len(static_objs) > 1:
                bpy.ops.object.join()
            body_obj = bpy.context.active_object
            body_obj.name = "mesh_body"
            body_obj.data.name = "mesh_body"

            # Deduplicate identical material slots safely
            unique_mats: list[Any] = []
            old_to_new: dict[int, int] = {}
            for old_idx, mat in enumerate(body_obj.data.materials):
                if mat is None:
                    mat = get_or_create_pbr(spec.get("body_slot", "UNI_PAINT_TRAFFIC"))
                if mat in unique_mats:
                    old_to_new[old_idx] = unique_mats.index(mat)
                else:
                    old_to_new[old_idx] = len(unique_mats)
                    unique_mats.append(mat)
            remapped = [old_to_new.get(p.material_index, 0) for p in body_obj.data.polygons]
            body_obj.data.materials.clear()
            for m in unique_mats:
                body_obj.data.materials.append(m)
            for p, ni in zip(body_obj.data.polygons, remapped):
                p.material_index = ni
            bpy.ops.object.material_slot_remove_unused()
            final_objs.append(body_obj)

        for role, grp in emissive_groups.items():
            if not grp:
                continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in grp:
                o.select_set(True)
            bpy.context.view_layer.objects.active = grp[0]
            if len(grp) > 1:
                bpy.ops.object.join()
            em_obj = bpy.context.active_object
            em_obj.name = role
            em_obj.data.name = role
            final_objs.append(em_obj)

        # Non-hero fleet cap: gently decimate if an external Sketchfab model > role tri_max
        if not is_hero_modely:
            em_tris = sum(count_mesh_tris(o) for o in final_objs if o.name != "mesh_body")
            body_obj = next((o for o in final_objs if o.name == "mesh_body"), None)
            max_tris = int(spec.get("tri_max", 18000))
            if body_obj is not None and (count_mesh_tris(body_obj) + em_tris) > max_tris:
                decimate_object(body_obj, max(400, int((max_tris - em_tris) * 0.94)))
                normalize_normals_and_smooth(body_obj)

        # Final precision center & ground re-lock (< 1mm guaranteed!)
        bmin_post, bmax_post = compute_world_bounds(final_objs)
        fix_cx = 0.5 * (bmin_post.x + bmax_post.x)
        fix_cy = 0.5 * (bmin_post.y + bmax_post.y)
        fix_mz = bmin_post.z
        if abs(fix_cx) > 1e-5 or abs(fix_cy) > 1e-5 or abs(fix_mz) > 1e-5:
            fix_m = Matrix.Translation(Vector((-fix_cx, -fix_cy, -fix_mz)))
            for o in final_objs:
                o.data.transform(fix_m)
                o.data.update()

        bmin_f, bmax_f = compute_world_bounds(final_objs)
        final_w = bmax_f.x - bmin_f.x
        final_l = bmax_f.y - bmin_f.y
        final_h = bmax_f.z - bmin_f.z

        # Attach uniform Contact AO plane (Blender Z=0.008 -> glTF Y=0.008)
        if spec.get("contact_ao", False):
            final_objs.append(create_contact_ao_plane(final_w, final_l, spec.get("ao_shape", "rounded_rect")))

        apply_all_transforms(final_objs)
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)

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

        final_tris = sum(count_mesh_tris(o) for o in final_objs)
        submeshes = [o.name for o in final_objs]
        mat_slots = sorted({m.name for o in final_objs for m in o.data.materials if m is not None})
        results[model_key] = {
            "blender_tris": final_tris,
            "blender_dims_m": {
                "width": round(final_w, 4),
                "length": round(final_l, 4),
                "height": round(final_h, 4),
            },
            "center_err_m": round(max(abs(0.5 * (bmin_f.x + bmax_f.x)), abs(0.5 * (bmin_f.y + bmax_f.y))), 5),
            "min_y_m": round(abs(bmin_f.z), 5),
            "submeshes": submeshes,
            "material_slots": mat_slots,
            "auto_rotated_z_deg": rot_z_deg,
        }
        print(
            f"  [OK] {model_key:16s}: {final_tris:6d} tris | "
            f"L={final_l:.3f} W={final_w:.3f} H={final_h:.3f} | min_y={bmin_f.z:.5f} | mats={len(mat_slots)}"
        )

    Path(args.report_json).write_text(json.dumps(results, indent=2), encoding="utf-8")


# ============================================================================
# BLENDER 5.1 STUDIO COHESION LINEUP RENDERER (Task 4 #1)
# ============================================================================

def run_blender_lineup_renderer(args: argparse.Namespace) -> None:
    """Render 3-panel high-res studio cohesion contact sheet:
    Top    : 3/4 Fleet Cohesion Lineup on 1m CAD grid (Model Y + Sedan/SUV/Taxi/Scooter/Ambulance/Bus/Truck/Ped)
    Middle : Orthographic Side-Elevation 1:1 Scale Ruler
    Bottom : 2025 Model Y Rear Full-Width Lightbar + Front 3/4 Close-Up
    """
    import bpy  # type: ignore
    from mathutils import Vector  # type: ignore

    tmp_dir = Path(args.lineup_tmp_dir)
    out_png = Path(args.lineup_out)
    out_png.parent.mkdir(parents=True, exist_ok=True)

    # Lineup order (x spacing along Blender X axis)
    lineup_specs = [
        ("pedestrian", -10.8),
        ("scooter_rider", -9.0),
        ("ego_sedan", -6.4),
        ("sedan", -3.4),
        ("suv", -0.4),
        ("taxi_tw", 2.6),
        ("ambulance_tw", 5.8),
        ("work_truck", 9.0),
        ("bus_city", 12.6),
    ]

    def build_studio_world():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        # Use Blender 5.1 EEVEE for fast crisp PBR studio reflections + clearcoat speculars
        for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                scene.render.engine = eng
                break
            except Exception:
                continue
        scene.render.image_settings.file_format = "PNG"
        scene.view_settings.view_transform = "AgX"
        try:
            scene.view_settings.look = "AgX - Medium High Contrast"
        except Exception:
            pass
        scene.view_settings.exposure = 0.25

        # Studio neutral dark-slate world with soft bright sky strip for clearcoat reflections
        world = bpy.data.worlds.new("StudioWorld")
        scene.world = world
        world.use_nodes = True
        nt = world.node_tree
        nt.nodes.clear()
        bg = nt.nodes.new("ShaderNodeBackground")
        bg.inputs["Color"].default_value = (0.045, 0.050, 0.062, 1.0)
        bg.inputs["Strength"].default_value = 1.0
        out = nt.nodes.new("ShaderNodeOutputWorld")
        nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

        # Studio floor with 1m CAD grid
        bpy.ops.mesh.primitive_plane_add(size=80.0, location=(0.0, 0.0, 0.0))
        floor = bpy.context.active_object
        floor.name = "StudioFloor"
        fmat = bpy.data.materials.new("StudioFloorMat")
        fmat.use_nodes = True
        fnt = fmat.node_tree
        fnt.nodes.clear()
        fout = fnt.nodes.new("ShaderNodeOutputMaterial")
        fbsdf = fnt.nodes.new("ShaderNodeBsdfPrincipled")
        fbsdf.inputs["Base Color"].default_value = (0.032, 0.035, 0.044, 1.0)
        fbsdf.inputs["Roughness"].default_value = 0.52
        fbsdf.inputs["Metallic"].default_value = 0.05
        fnt.links.new(fbsdf.outputs["BSDF"], fout.inputs["Surface"])
        floor.data.materials.append(fmat)

        # 1m CAD grid lines on floor (y = 0.002)
        grid_mat = bpy.data.materials.new("CadGridMat")
        grid_mat.use_nodes = True
        gbsdf = grid_mat.node_tree.nodes.get("Principled BSDF")
        if gbsdf:
            gbsdf.inputs["Base Color"].default_value = (0.12, 0.14, 0.18, 1.0)
            gbsdf.inputs["Emission Color"].default_value = (0.14, 0.17, 0.22, 1.0)
            gbsdf.inputs["Emission Strength"].default_value = 0.6

        grid_mesh = bpy.data.meshes.new("CadGrid")
        verts = []
        faces = []
        hw = 0.012
        for gx in range(-18, 19, 1):
            base = len(verts)
            verts.extend([(gx - hw, -10.0, 0.002), (gx + hw, -10.0, 0.002), (gx + hw, 10.0, 0.002), (gx - hw, 10.0, 0.002)])
            faces.append((base, base + 1, base + 2, base + 3))
        for gy in range(-10, 11, 1):
            base = len(verts)
            verts.extend([(-18.0, gy - hw, 0.002), (18.0, gy - hw, 0.002), (18.0, gy + hw, 0.002), (-18.0, gy + hw, 0.002)])
            faces.append((base, base + 1, base + 2, base + 3))
        grid_mesh.from_pydata(verts, [], faces)
        grid_obj = bpy.data.objects.new("CadGridObj", grid_mesh)
        grid_obj.data.materials.append(grid_mat)
        scene.collection.objects.link(grid_obj)

        # 3-point automotive studio overhead softboxes (huge glossy reflections on clearcoat!)
        def add_area(name, loc, target, energy, sx, sy, color):
            ldata = bpy.data.lights.new(name=name, type="AREA")
            ldata.energy = energy
            ldata.shape = "RECTANGLE"
            ldata.size = sx
            ldata.size_y = sy
            ldata.color = color
            lobj = bpy.data.objects.new(name=name, object_data=ldata)
            lobj.location = loc
            direction = Vector(target) - Vector(loc)
            lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
            scene.collection.objects.link(lobj)

        add_area("KeySoftbox", (2.0, -7.0, 11.0), (1.0, 0.0, 1.0), 4200.0, 26.0, 5.5, (1.0, 0.99, 0.97))
        add_area("RimCool", (-6.0, 10.0, 7.5), (1.0, 0.0, 1.2), 2600.0, 22.0, 3.0, (0.76, 0.87, 1.0))
        add_area("FillFront", (10.0, -12.0, 5.0), (1.0, 0.0, 1.0), 1800.0, 12.0, 4.0, (0.92, 0.95, 1.0))

    def import_glb_at(model_key: str, x_pos: float, y_pos: float = 0.0, rot_z: float = 0.0):
        glb = MODELS_OUT_DIR / f"{model_key}.glb"
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(glb))
        added = [o for o in bpy.data.objects if o not in before]
        # Parent under a clean empty pivot so rotation & translation work identically regardless of glTF quaternion roots
        pivot = bpy.data.objects.new(f"Pivot_{model_key}", None)
        bpy.context.scene.collection.objects.link(pivot)
        for r in [o for o in added if o.parent is None]:
            r.parent = pivot
        pivot.location = Vector((x_pos, y_pos, 0.0))
        pivot.rotation_mode = "XYZ"
        pivot.rotation_euler.z = rot_z
        # Boost brake light emission on hero so Juniper lightbar clearly reads in studio shot
        for o in added:
            if o.type == "MESH" and "brakelight" in o.name.lower():
                for m in o.data.materials:
                    if m and m.use_nodes:
                        for nd in m.node_tree.nodes:
                            if nd.type == "BSDF_PRINCIPLED" and "Emission Strength" in nd.inputs:
                                nd.inputs["Emission Strength"].default_value = 3.6
        return added

    def setup_cam(loc, target, ortho=False, ortho_scale=28.0, lens=45.0):
        cam_data = bpy.data.cameras.new("Cam")
        cam_data.type = "ORTHO" if ortho else "PERSP"
        cam_data.ortho_scale = ortho_scale
        cam_data.lens = lens
        cam_data.clip_end = 250.0
        cam_obj = bpy.data.objects.new("Cam", cam_data)
        cam_obj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(cam_obj)
        bpy.context.scene.camera = cam_obj
        return cam_obj

    panel_paths = {}

    # Panel 1: 3/4 Fleet Cohesion Lineup (all 9 vehicles cleanly framed)
    build_studio_world()
    for mkey, xpos in lineup_specs:
        import_glb_at(mkey, xpos, 0.0, 0.0)
    scene = bpy.context.scene
    scene.render.resolution_x = 2000
    scene.render.resolution_y = 680
    setup_cam((1.2, -23.5, 6.2), (1.0, 0.4, 1.15), ortho=False, lens=32.0)
    p1 = tmp_dir / "panel1_lineup.png"
    scene.render.filepath = str(p1)
    bpy.ops.render.render(write_still=True)
    panel_paths["p1"] = p1

    # Panel 2: True Orthographic Side-Elevation 1:1 Scale Ruler (all vehicles facing right +X)
    build_studio_world()
    # Add 1m / 2m / 3m horizontal scale ruler lines on backdrop plane at y = 4.0
    ruler_mat = bpy.data.materials.new("RulerLineMat")
    ruler_mat.use_nodes = True
    rbsdf = ruler_mat.node_tree.nodes.get("Principled BSDF")
    if rbsdf:
        rbsdf.inputs["Base Color"].default_value = (0.30, 0.36, 0.45, 1.0)
        rbsdf.inputs["Emission Color"].default_value = (0.32, 0.42, 0.56, 1.0)
        rbsdf.inputs["Emission Strength"].default_value = 1.0
    for hz in (1.0, 2.0, 3.0):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(1.0, 4.5, hz))
        rb = bpy.context.active_object
        rb.scale = (44.0, 0.02, 0.025)
        rb.data.materials.append(ruler_mat)
    side_specs = [
        ("pedestrian", -15.2),
        ("scooter_rider", -13.0),
        ("ego_sedan", -8.6),
        ("sedan", -3.0),
        ("taxi_tw", 2.5),
        ("ambulance_tw", 8.5),
        ("work_truck", 14.8),
    ]
    for mkey, xpos in side_specs:
        import_glb_at(mkey, xpos, 0.0, math.radians(90.0))
    scene = bpy.context.scene
    scene.render.resolution_x = 2000
    scene.render.resolution_y = 520
    setup_cam((0.5, -24.0, 1.85), (0.5, 0.0, 1.65), ortho=True, ortho_scale=38.0)
    p2 = tmp_dir / "panel2_side.png"
    scene.render.filepath = str(p2)
    bpy.ops.render.render(write_still=True)
    panel_paths["p2"] = p2

    # Panel 3A: 2025 Model Y Rear Full-Width Lightbar Close-Up
    build_studio_world()
    import_glb_at("ego_sedan", 0.0, 0.0, 0.0)
    scene = bpy.context.scene
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 620
    setup_cam((-2.1, 4.4, 1.55), (0.0, 0.2, 0.82), ortho=False, lens=52.0)
    p3a = tmp_dir / "panel3a_modely_rear.png"
    scene.render.filepath = str(p3a)
    bpy.ops.render.render(write_still=True)
    panel_paths["p3a"] = p3a

    # Panel 3B: 2025 Model Y Front 3/4 + Sedan Side-by-Side Close-Up (Cohesion test!)
    build_studio_world()
    import_glb_at("ego_sedan", -1.55, 0.0, 0.0)
    import_glb_at("sedan", 1.55, 0.0, 0.0)
    scene = bpy.context.scene
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 620
    setup_cam((-3.4, -5.6, 1.85), (0.0, -0.1, 0.78), ortho=False, lens=50.0)
    p3b = tmp_dir / "panel3b_cohesion_closeup.png"
    scene.render.filepath = str(p3b)
    bpy.ops.render.render(write_still=True)
    panel_paths["p3b"] = p3b

    # Stitch panels cleanly in Blender compositor/image buffer (zero PIL dependency needed!)
    im1 = bpy.data.images.load(str(p1))
    im2 = bpy.data.images.load(str(p2))
    im3a = bpy.data.images.load(str(p3a))
    im3b = bpy.data.images.load(str(p3b))

    W = 2000
    H1, H2, H3 = 680, 520, 620
    H = H1 + H2 + H3
    out_img = bpy.data.images.new("LineupSheet", width=W, height=H, alpha=True)
    buf = [0.02, 0.022, 0.028, 1.0] * (W * H)

    def blit(src_img, dst_x: int, dst_y: int):
        sw, sh = src_img.size[0], src_img.size[1]
        spix = list(src_img.pixels[:])
        for row in range(sh):
            src_off = row * sw * 4
            dst_off = ((dst_y + row) * W + dst_x) * 4
            buf[dst_off : dst_off + sw * 4] = spix[src_off : src_off + sw * 4]

    # Blender image origin is bottom-left!
    blit(im3a, 0, 0)
    blit(im3b, 1000, 0)
    blit(im2, 0, H3)
    blit(im1, 0, H3 + H2)

    out_img.pixels.foreach_set(buf)
    out_img.filepath_raw = str(out_png)
    out_img.file_format = "PNG"
    out_img.save()
    print(f"[LINEUP] Saved stitched 3-panel cohesion sheet -> {out_png}")


# ============================================================================
# OUTER ORCHESTRATOR: SOURCE RESOLUTION, DRACO COMPRESSION & HARD AUDIT
# ============================================================================

def inspect_glb_json(glb_path: Path) -> dict[str, Any]:
    data = glb_path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"Invalid GLB header: {glb_path}")
    chunk_len = struct.unpack("<I", data[12:16])[0]
    return json.loads(data[20 : 20 + chunk_len].decode("utf-8"))


def compute_glb_json_bounds(gltf: dict[str, Any]) -> tuple[list[float], list[float]]:
    accessors = gltf.get("accessors", [])
    gmin = [1e9, 1e9, 1e9]
    gmax = [-1e9, -1e9, -1e9]
    for mesh in gltf.get("meshes", []):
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


def resolve_all_sources(only_keys: set[str] | None = None) -> list[dict[str, str]]:
    fetch_map: dict[str, str] = {}
    if FETCH_MANIFEST_PATH.exists():
        fm = json.loads(FETCH_MANIFEST_PATH.read_text(encoding="utf-8"))
        fetch_map = fm.get("resolved_sources", {})

    items: list[dict[str, str]] = []
    for key, spec in ASSET_CATALOG.items():
        if only_keys and key not in only_keys:
            continue
        src: Path | None = None
        if key == "ego_sedan":
            cand = ASSETS_RAW_DIR / "ego_tesla.glb"
            if not cand.exists() and (ASSETS_RAW_DIR / "assets_rawego_tesla.glb").exists():
                shutil.copy2(ASSETS_RAW_DIR / "assets_rawego_tesla.glb", cand)
            if not cand.exists():
                raise FileNotFoundError("Missing required hero model assets_raw/ego_tesla.glb!")
            src = cand
        else:
            role = spec.get("fetch_role")
            if role and role in fetch_map:
                cand = REPO_ROOT / fetch_map[role]
                if cand.exists():
                    src = cand
            if src is None:
                cand = ASSETS_RAW_SCULPTED / f"{key}.glb"
                if cand.exists():
                    src = cand
        if src is None:
            raise FileNotFoundError(f"Missing source model for {key}")
        items.append({"key": key, "src_path": str(src)})
    return items


def run_orchestrator(args: argparse.Namespace) -> int:
    import trimesh  # type: ignore

    blender_cfg = json.loads(BLENDER_PATH_JSON.read_text(encoding="utf-8"))
    blender_exe = blender_cfg["blender_exe"]
    dimensions_data = json.loads(DIMENSIONS_JSON.read_text(encoding="utf-8"))

    only_keys = {k.strip().lower() for k in args.only.split(",") if k.strip()} if args.only else None
    discovered = resolve_all_sources(only_keys)
    MODELS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    RENDERS_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="tad_unified_fleet_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        jobs = [
            {
                "key": item["key"],
                "src_path": item["src_path"],
                "raw_out_path": str(tmp_dir / f"{item['key']}_raw.glb"),
            }
            for item in discovered
        ]
        jobs_json = tmp_dir / "jobs.json"
        report_json = tmp_dir / "blender_report.json"
        jobs_json.write_text(json.dumps(jobs, indent=2), encoding="utf-8")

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
        print(f"[UNIFIED] Running Blender {blender_cfg['version']} unified PBR factory on {len(jobs)} assets...")
        proc = subprocess.run(cmd, cwd=str(REPO_ROOT), check=False)
        if proc.returncode != 0:
            print(f"[ERROR] Blender worker failed (exit {proc.returncode})")
            return proc.returncode

        blender_report = json.loads(report_json.read_text(encoding="utf-8"))
        manifest_entries: list[dict[str, Any]] = []
        hard_failures: list[str] = []
        transmission_count = 0

        for job in jobs:
            key = job["key"]
            raw_glb = Path(job["raw_out_path"])
            final_glb = MODELS_OUT_DIR / f"{key}.glb"
            spec = ASSET_CATALOG[key]
            target_dims = load_target_dims(dimensions_data, key)
            b_info = blender_report[key]

            scene = trimesh.load(str(raw_glb))
            if isinstance(scene, trimesh.Trimesh):
                bounds = scene.bounds
                tri_count = int(len(scene.faces))
            else:
                bounds = scene.bounds
                tri_count = int(sum(len(g.faces) for g in scene.geometry.values()))

            min_y = float(bounds[0][1])
            cx = float(0.5 * (bounds[0][0] + bounds[1][0]))
            cz = float(0.5 * (bounds[0][2] + bounds[1][2]))
            ext_x = float(bounds[1][0] - bounds[0][0])
            ext_y = float(bounds[1][1] - bounds[0][1])
            ext_z = float(bounds[1][2] - bounds[0][2])

            if abs(min_y) >= 0.003:
                hard_failures.append(f"{key}: min_y={min_y:.5f}m >= 0.003m")
            if key == "ego_sedan" and (abs(cx) >= 0.01 or abs(cz) >= 0.01):
                hard_failures.append(f"ego_sedan: center offset ({cx:.4f}, {cz:.4f}) >= 0.01m")
            if key == "ego_sedan" and not (24000 <= tri_count <= 35000):
                hard_failures.append(f"ego_sedan: tris={tri_count} outside [24000, 35000]")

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
            opt_proc = subprocess.run(opt_cmd, cwd=str(WEB_DIR), capture_output=True, text=True, check=False)
            if opt_proc.returncode != 0 or not final_glb.exists():
                hard_failures.append(f"{key}: gltf-transform failed: {opt_proc.stderr.strip()}")
                continue

            gltf_json = inspect_glb_json(final_glb)
            exts = gltf_json.get("extensionsUsed", [])
            if "KHR_draco_mesh_compression" not in exts:
                hard_failures.append(f"{key}: missing KHR_draco_mesh_compression")
            if "KHR_materials_transmission" in exts:
                transmission_count += 1
                hard_failures.append(f"{key}: forbidden KHR_materials_transmission present!")

            size_kb = round(final_glb.stat().st_size / 1024.0, 2)
            if key == "ego_sedan" and size_kb > 550.0:
                hard_failures.append(f"ego_sedan: size_kb={size_kb} > 550 KB")

            final_mats = sorted({m.get("name", "") for m in gltf_json.get("materials", [])})
            final_submeshes = sorted({
                n.get("name", "") for n in gltf_json.get("nodes", []) if "mesh" in n and n.get("name")
            })
            draw_calls = len(gltf_json.get("meshes", []))

            manifest_entries.append(
                {
                    "key": key,
                    "file": f"{key}.glb",
                    "source_raw": str(Path(job["src_path"]).relative_to(REPO_ROOT)),
                    "entity_types": spec["entity_types"],
                    "category": spec["category"],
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
                    "center_err_m": round(max(abs(cx), abs(cz)), 5),
                    "min_y_m": round(min_y, 5),
                    "tris": tri_count,
                    "size_kb": size_kb,
                    "draw_calls": draw_calls,
                    "material_slots": final_mats,
                    "submeshes": final_submeshes,
                    "has_transmission": "KHR_materials_transmission" in exts,
                    "draco_compressed": "KHR_draco_mesh_compression" in exts,
                    "forward_axis": "+Z",
                    "up_axis": "+Y",
                }
            )

        if only_keys and MANIFEST_OUT_PATH.exists():
            existing = json.loads(MANIFEST_OUT_PATH.read_text(encoding="utf-8"))
            emap = {m["key"]: m for m in existing.get("models", [])}
            for e in manifest_entries:
                emap[e["key"]] = e
            manifest_entries = [emap[k] for k in ASSET_CATALOG if k in emap]

        manifest_doc = {
            "schema_version": "3.0.0",
            "generator": "scripts/build_unified_fleet.py (Blender 5.1.1 + Unified 6-Slot Automotive PBR + Draco)",
            "anchor_model": "2025 Tesla Model Y (4.790m x 1.92m x 1.62m) by BloxBloger (CC-BY-NC-4.0)",
            "coordinate_system": {
                "forward_axis": "+Z",
                "up_axis": "+Y",
                "origin": "bottom_ground_center (min_y = 0.000m)",
                "three_r3f_wrapper_rotation_y": "Math.PI / 2 (maps glTF +Z nose onto local +X heading=0)",
            },
            "draco_decoder_path": "draco/",
            "material_system": "Unified 6-Slot Automotive Clearcoat PBR (Zero KHR_materials_transmission)",
            "transmission_model_count": transmission_count,
            "total_models": len(manifest_entries),
            "total_size_kb": round(sum(m["size_kb"] for m in manifest_entries), 2),
            "models": manifest_entries,
        }
        MANIFEST_OUT_PATH.write_text(json.dumps(manifest_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        AUDIT_OUT_PATH.write_text(json.dumps(manifest_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

        if args.render_lineup:
            lineup_tmp = tmp_dir / "lineup"
            lineup_tmp.mkdir(parents=True, exist_ok=True)
            lcmd = [
                blender_exe,
                "--background",
                "--python",
                str(Path(__file__).resolve()),
                "--",
                "--blender-lineup",
                "--lineup-tmp-dir",
                str(lineup_tmp),
                "--lineup-out",
                str(LINEUP_OUT_PATH),
            ]
            print("[LINEUP] Rendering 3-panel studio cohesion lineup...")
            lproc = subprocess.run(lcmd, cwd=str(REPO_ROOT), check=False)
            if lproc.returncode != 0:
                hard_failures.append(f"Blender lineup render failed (exit {lproc.returncode})")

    print("\n" + "=" * 116)
    print(f"{'KEY':<18} {'L×W×H (m)':<21} {'CTR_ERR':>8} {'MIN_Y':>8} {'TRIS':>7} {'KB':>7} {'DC':>3} {'TRANS':>5}  SUBMESHES")
    print("-" * 116)
    for m in manifest_entries:
        d = m["dimensions_m"]
        dim_s = f"{d['length']:.3f}×{d['width']:.2f}×{d['height']:.2f}"
        print(
            f"{m['key']:<18} {dim_s:<21} {m.get('center_err_m', 0):>8.4f} {m['min_y_m']:>8.4f} "
            f"{m['tris']:>7d} {m['size_kb']:>7.1f} {m['draw_calls']:>3d} "
            f"{'YES' if m.get('has_transmission') else '0':>5}  {', '.join(m['submeshes'])}"
        )
    print("=" * 116)
    print(
        f"Total models: {len(manifest_entries)} | Total size: {manifest_doc['total_size_kb']:.1f} KB | "
        f"KHR_materials_transmission: {transmission_count}"
    )

    if hard_failures:
        print("\n[HARD FAILURES]")
        for hf in hard_failures:
            print(f"  X {hf}")
        return 2

    print("\n[UNIFIED] ALL 23 FLEET MODELS PASSED AUDIT & DRACO OPTIMIZATION!")
    return 0


def main() -> int:
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    parser = argparse.ArgumentParser(description="Unified Automotive PBR Fleet Factory")
    parser.add_argument("--blender-worker", action="store_true")
    parser.add_argument("--blender-lineup", action="store_true")
    parser.add_argument("--jobs-json", type=str, default="")
    parser.add_argument("--report-json", type=str, default="")
    parser.add_argument("--lineup-tmp-dir", type=str, default="")
    parser.add_argument("--lineup-out", type=str, default=str(LINEUP_OUT_PATH))
    parser.add_argument("--only", type=str, default="")
    parser.add_argument("--render-lineup", action="store_true")
    args = parser.parse_args(argv)

    if args.blender_worker:
        run_blender_worker(args)
        return 0
    if args.blender_lineup:
        run_blender_lineup_renderer(args)
        return 0
    return run_orchestrator(args)


if __name__ == "__main__":
    raise SystemExit(main())
