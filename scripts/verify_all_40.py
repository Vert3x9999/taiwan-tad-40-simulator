#!/usr/bin/env python3
"""
Taiwan TAD 40-Scenario Metric Physics, Occlusion, Uniqueness & Hygiene Hard-Gate Verifier
=========================================================================================
Audits EVERY frame (121 frames) of ALL 40 scenarios (S01..S40) x ALL 4 policies
(fixed_priority, conservative_wait, cost_backoff, ehmi_intent) using exact Shapely
rotated OBB geometry.

Exit code 0 ONLY if ALL hard gates pass:
  1. overlap_count == 0 (dynamic-dynamic & dynamic-static incl. stalls, night_stalls,
     cones, barriers, pillars, parked vehicles, islands, umbrella poles)
  2. off_road_or_forbidden_zone_count == 0 (vehicles inside drivable minus holes,
     disjoint from forbidden_zones; VRUs inside drivable U pedestrian_walkable)
  3. occlusion_violation_count == 0 (all occlusion_sectors vertices within R(weather)+0.05m
     of EGO FRONT BUMPER and inside +-70 deg of EGO heading, zero backward vertices)
  4. uniqueness: unique_fingerprints == 40, unique_road_geometries >= 16,
     unique_actor_count_vectors >= 32, unique_climate_combinations >= 10 covering
     all 6 weather values and >= 5 time_of_day values
  5. S31 peak wet market: stalls>=8, umbrellas>=6, scooters>=8, ped+VRU>=14 with
     ped_stroller or ped_wheelchair, cars>=2
  6. S11 skewed offset junction: angle 66.0 deg, offset 6.50 m, genuine skewed lane + smooth motion
  7. metric_ratio_valid == True (constants/dimensions.json & web/public/data/dimensions.json)
  8. data hygiene: scenarios_index.json < 80 KB, ZERO CJK in any *_en field across all data files,
     trajectory coordinates rounded to <= 2 decimal places
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import re
import struct
import subprocess
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

_SIM_COLAB_DIR = str(Path(__file__).resolve().parent.parent / "sim_colab")
if _SIM_COLAB_DIR not in sys.path:
    sys.path.insert(0, _SIM_COLAB_DIR)
import tw_road_standard as trs

ROOT = Path(r"d:\TAD")
WEB_DATA_DIR = ROOT / "web" / "public" / "data"
CONSTANTS_DIM_PATH = ROOT / "constants" / "dimensions.json"
WEB_DIM_PATH = WEB_DATA_DIR / "dimensions.json"
ROAD_GEOM_PATH = WEB_DATA_DIR / "road_geometries.json"
SCENARIOS_PATH = WEB_DATA_DIR / "scenarios_40.json"
SCENARIOS_INDEX_PATH = WEB_DATA_DIR / "scenarios_index.json"
SAMPLE_RESULTS_PATH = WEB_DATA_DIR / "sample_results.json"
TRAJ_DIR = WEB_DATA_DIR / "trajectories"
REPORTS_DIR = ROOT / "reports"
VERIFY_REPORT_PATH = REPORTS_DIR / "verify_all_40.json"
MODELS_DIR = ROOT / "web" / "public" / "models"
VEHICLE_MODELS_PATH = ROOT / "web" / "src" / "scene" / "models" / "VehicleModels.tsx"
WEATHER_RIG_PATH = ROOT / "web" / "src" / "scene" / "WeatherClimateRig.tsx"
THEME_PALETTE_PATH = ROOT / "web" / "src" / "scene" / "themePalette.ts"
SPIRAL_PARKING_PATH = ROOT / "web" / "src" / "scene" / "SpiralParkingStructure.tsx"
SIM_STAGE_PATH = ROOT / "web" / "src" / "components" / "SimulationStage.tsx"

POLICIES = ["fixed_priority", "conservative_wait", "cost_backoff", "ehmi_intent"]
MULTI_PHASE_CODES = {
    "S01", "S04", "S05", "S08", "S10", "S11", "S12",
    "S17", "S20", "S21", "S22", "S23", "S28", "S29",
    "S31", "S32", "S33", "S34", "S35", "S36", "S39", "S40",
}
PARKED_COMPLETE_CODES = {"S32", "S35", "S39"}
REQUIRED_P3_BLUEPRINTS = {
    "tw_standard_4way_signal",
    "river_bridge_liling",
    "asymmetric_alley_pole_310",
    "hillside_8pct_skew_junction",
    "freeway_stop_and_go_jam",
    "road_crash_incident_bypass",
    "night_market_barricade_dropoff",
    "spiral_parking_ramp_3d",
    "surface_parking_lot_250",
    "rural_ultra_narrow_farm_300",
}
STANDARD_ZERO_PARKED_LEG_CODES = {"S01", "S05", "S10", "S12"}
FOUR_WAY_JUNCTION_BPS = {
    "tw_standard_4way_signal",
    "narrow_alley_4way_270",
    "narrow_alley_4way_290",
    "narrow_alley_4way_310",
    "asymmetric_alley_pole_310",
    "multi_leg_5way_urban",
    "multi_leg_6way_plaza",
    "skewed_offset_66deg",
    "asymmetric_flash_junction_tw",
}
PARKED_VEHICLE_TYPES = {"sedan", "suv", "taxi", "work_truck"}
ISLAND_OBSTACLE_TYPES = {"island", "refuge_island", "divider_island"}
BUILDING_MASSING_PATH = ROOT / "web" / "src" / "scene" / "BuildingMassing.tsx"
STRUCTURES_RIG_PATH = ROOT / "web" / "src" / "scene" / "TaiwanStructuresRig.tsx"
SIGNALS_RIG_PATH = ROOT / "web" / "src" / "scene" / "TaiwanSignalsRig.tsx"
MARKINGS_LAYER_PATH = ROOT / "web" / "src" / "scene" / "TaiwanMarkingsLayer.tsx"
VALID_END_STATES = {"cleared", "deadlock_timeout", "parked_complete"}
SCOOTER_4_MARKINGS = {
    "two_stage_turn_box",
    "no_motorcycle_lane",
    "scooter_stop_box",
    "slow_vehicle_lane",
}
REQUIRED_TW_MARKINGS = {
    "two_stage_turn_box",
    "no_motorcycle_lane",
    "scooter_stop_box",
    "slow_vehicle_lane",
    "yellow_box_junction",
    "green_crosswalk_refuge",
    "offset_left_turn",
    "optical_speed_bars",
    "reversible_lane",
}
REQUIRED_TW_SIGNALS = {
    "flashing_yellow_red",
    "flashing_ped_signal",
    "exclusive_ped_phase",
    "leading_ped_interval",
    "rail_crossing",
}
REQUIRED_TW_HAZARDS = {
    "double_parking_bypass",
    "micro_ebike",
    "dooring_event",
    "divider_gap_cutin",
    "off_tracking_blindspot",
    "creep_and_peek",
}
REQUIRED_VISUAL_NOISE = {
    "asphalt_patch",
    "drain_manhole",
    "wet_ghost_reflection",
    "blacked_out_markings",
    "branch_occluded_sign",
    "elevated_bridge_stripes",
}
FLASHING_RED_SCENARIOS = {"S05", "S29"}
MICRO_EBIKE_MAX_SPEED_MPS = 6.95  # 25 km/h
S31_MAX_GZIP_BYTES = 350 * 1024
AREA_TOL = 1e-4  # m^2 threshold above which intersection / off-road counts as violation

VRU_TYPES = {
    "pedestrian",
    "ped_stroller",
    "ped_wheelchair",
    "flagger",
    "crossing_guard",
}

CAR_TYPES = {
    "ego",
    "sedan",
    "suv",
    "taxi",
    "ambulance",
    "fire_truck",
    "bus",
    "garbage_truck",
    "work_truck",
    "heavy_truck",
    "semi_truck",
}

WEATHER_RANGE_M: dict[str, float] = {
    "clear_dry": 26.0,
    "humid_haze": 22.0,
    "light_rain": 20.0,
    "windy_gust": 19.0,
    "heavy_downpour": 16.0,
    "dense_fog": 12.0,
}

VALID_TIMES_OF_DAY = {
    "dawn_low_sun",
    "noon_harsh",
    "dusk_rush",
    "night_urban",
    "night_glare",
    "tunnel_transition",
}

OCCLUSION_HALF_FOV_DEG = 70.0
OCCLUSION_HALF_FOV_RAD = math.radians(OCCLUSION_HALF_FOV_DEG)
OCCLUSION_RADIUS_TOL = 0.05

# Hard clearance & tight-corridor speed-gate thresholds
CLEARANCE_GENERAL_VEH_VEH_M = 0.65
CLEARANCE_GENERAL_VEH_VRU_M = 1.00
CLEARANCE_TIGHT_VEH_VEH_M = 0.45
CLEARANCE_TIGHT_VEH_VRU_M = 0.65
TIGHT_CORRIDOR_SPEED_GATE_MPS = 1.80  # 6.5 km/h
CLEARANCE_EPS = 1e-4

TIGHT_CORRIDOR_BLUEPRINTS = {
    "narrow_alley_4way_270",
    "narrow_alley_4way_290",
    "narrow_alley_4way_310",
    "asymmetric_alley_pole_310",
    "alley_delivery_bottleneck",
    "peak_wet_market_420",
    "night_market_lantern_440",
    "rural_ultra_narrow_farm_300",
}

INDEX_MAX_BYTES = 80 * 1024  # 80 KB
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")


def wrap_pi(angle: float) -> float:
    return (angle + math.pi) % (2.0 * math.pi) - math.pi


def make_obb(x: float, y: float, heading: float, length: float, width: float) -> Polygon:
    hl = length * 0.5
    hw = width * 0.5
    c = math.cos(heading)
    s = math.sin(heading)
    return Polygon(
        [
            (x + hl * c - hw * s, y + hl * s + hw * c),
            (x + hl * c + hw * s, y + hl * s - hw * c),
            (x - hl * c + hw * s, y - hl * s - hw * c),
            (x - hl * c - hw * s, y - hl * s + hw * c),
        ]
    )


def ensure_valid_polygon(
    coords: list[list[float]], holes: list[list[list[float]]] | None = None
) -> Polygon:
    poly = Polygon(coords, holes=holes or None)
    if not poly.is_valid:
        poly = make_valid(poly)
    return poly


def bbox_disjoint(
    b1: tuple[float, float, float, float],
    b2: tuple[float, float, float, float],
    pad: float = 0.0,
) -> bool:
    return (
        b1[2] + pad < b2[0]
        or b2[2] + pad < b1[0]
        or b1[3] + pad < b2[1]
        or b2[3] + pad < b1[1]
    )


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def is_rounded_2dec(val: float) -> bool:
    return abs(val - round(val, 2)) <= 1e-6


def scan_en_fields_for_cjk(obj: Any, source_label: str, path: str = "") -> tuple[int, list[str]]:
    """Recursively scan all keys ending with '_en' for CJK characters."""
    en_count = 0
    violations: list[str] = []

    if isinstance(obj, dict):
        for k, v in obj.items():
            sub_path = f"{path}.{k}" if path else str(k)
            if isinstance(k, str) and k.endswith("_en"):
                en_count += 1
                if isinstance(v, str):
                    m = CJK_RE.search(v)
                    if m:
                        violations.append(
                            f"{source_label}:{sub_path} contains CJK '{m.group(0)}' in {v!r}"
                        )
                elif v is not None:
                    c2, v2 = scan_en_fields_for_cjk(v, source_label, sub_path)
                    en_count += c2
                    violations.extend(v2)
            else:
                c2, v2 = scan_en_fields_for_cjk(v, source_label, sub_path)
                en_count += c2
                violations.extend(v2)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            c2, v2 = scan_en_fields_for_cjk(item, source_label, f"{path}[{idx}]")
            en_count += c2
            violations.extend(v2)
    return en_count, violations


def check_metric_ratios(dims: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    ent = dims.get("entities", {})
    roads = dims.get("roads", {})

    def assert_close(label: str, actual: Any, expected: float, tol: float = 1e-6) -> None:
        if (
            actual is None
            or not isinstance(actual, (int, float))
            or abs(float(actual) - expected) > tol
        ):
            errors.append(f"{label}: expected {expected}, got {actual}")

    ego = ent.get("ego", {})
    assert_close("ego.length", ego.get("length"), 4.79)
    assert_close("ego.width", ego.get("width"), 1.92)
    assert_close("ego.height", ego.get("height"), 1.62)
    assert_close("ego.mirror_width", ego.get("mirror_width"), 2.13)

    scooter = ent.get("scooter", {})
    assert_close("scooter.width", scooter.get("width"), 0.72)
    if isinstance(scooter.get("width"), (int, float)) and isinstance(
        ego.get("width"), (int, float)
    ):
        if not (float(scooter["width"]) < 0.40 * float(ego["width"])):
            errors.append(
                f"scooter width ratio invalid: {scooter['width']} >= 0.40 * {ego['width']}"
            )

    ebike = ent.get("micro_ebike", {})
    assert_close("micro_ebike.length", ebike.get("length"), 1.65)
    assert_close("micro_ebike.width", ebike.get("width"), 0.65)
    assert_close("micro_ebike.height", ebike.get("height"), 1.38)

    amb = ent.get("ambulance", {})
    assert_close("ambulance.length", amb.get("length"), 5.38)
    assert_close("ambulance.width", amb.get("width"), 1.95)
    assert_close("ambulance.height", amb.get("height"), 2.38)

    rf = roads.get("rural_farm_road", {})
    assert_close("rural_farm_road.total_width_min", rf.get("total_width_min"), 2.90)
    assert_close("rural_farm_road.total_width_max", rf.get("total_width_max"), 3.20)

    pk = roads.get("parking", {})
    assert_close("parking.surface_bay_width", pk.get("surface_bay_width"), 2.50)
    assert_close("parking.surface_bay_length", pk.get("surface_bay_length"), 5.50)
    assert_close("parking.curbside_bay_width", pk.get("curbside_bay_width"), 2.20)
    assert_close("parking.curbside_bay_length", pk.get("curbside_bay_length"), 6.00)

    pm = roads.get("peak_market", {})
    assert_close("peak_market.clear_width", pm.get("clear_width"), 4.20)

    na = roads.get("narrow_alley", {})
    cw_min = na.get("clear_width_min")
    cw_max = na.get("clear_width_max")
    cw_single = na.get("clear_width")
    if cw_min is not None and cw_max is not None:
        if not (2.60 - 1e-6 <= float(cw_min) <= float(cw_max) <= 3.20 + 1e-6):
            errors.append(
                f"narrow_alley clear_width_min/max out of [2.60, 3.20]: {cw_min}, {cw_max}"
            )
    elif cw_single is not None:
        if not (2.60 - 1e-6 <= float(cw_single) <= 3.20 + 1e-6):
            errors.append(f"narrow_alley clear_width out of [2.60, 3.20]: {cw_single}")
    else:
        errors.append("narrow_alley missing clear_width / clear_width_min / clear_width_max")

    rb = roads.get("roundabout", {})
    assert_close("roundabout.island_radius", rb.get("island_radius"), 7.50)
    assert_close("roundabout.ring_width", rb.get("ring_width"), 6.00)

    cw = roads.get("crosswalk", {})
    assert_close("crosswalk.stripe_width", cw.get("stripe_width"), 0.40)

    sk = roads.get("skewed_offset_junction", {})
    assert_close("skewed_offset_junction.angle_deg", sk.get("angle_deg"), 66.0)
    assert_close("skewed_offset_junction.centerline_offset_m", sk.get("centerline_offset_m"), 6.50)

    return errors


def check_s11_skewed_offset(
    s11_geom: dict[str, Any],
    s11_traj: dict[str, Any],
    s11_meta: dict[str, Any] | None,
    s11_overlaps: int,
    s11_off_road: int,
) -> list[str]:
    errors: list[str] = []
    meta = s11_geom.get("metadata", {}) or {}
    angle = meta.get("angle_deg")
    offset = meta.get("centerline_offset_m")
    if offset is None:
        offset = meta.get("offset_m")
    if angle is None and s11_meta:
        angle = (s11_meta.get("road_spec") or {}).get("angle_deg") or (
            s11_meta.get("road_blueprint") or {}
        ).get("angle_deg")
    if offset is None and s11_meta:
        rs = s11_meta.get("road_spec") or {}
        rb = s11_meta.get("road_blueprint") or {}
        offset = rs.get("centerline_offset_m", rs.get("offset_m", rb.get("offset_m")))

    if angle is None or abs(float(angle) - 66.0) > 1e-3:
        errors.append(f"S11 angle_deg expected 66.0, got {angle}")
    if offset is None or abs(float(offset) - 6.50) > 1e-3:
        errors.append(f"S11 centerline_offset_m expected 6.50, got {offset}")

    lanes = s11_geom.get("lanes", [])
    found_skewed_lane = False
    for lane in lanes:
        pts = lane.get("centerline", [])
        if len(pts) >= 2:
            dx = pts[-1][0] - pts[0][0]
            dy = pts[-1][1] - pts[0][1]
            if math.hypot(dx, dy) > 2.0:
                deg = abs(math.degrees(math.atan2(dy, dx))) % 180.0
                if abs(deg - 66.0) < 12.0 or abs(deg - 114.0) < 12.0:
                    found_skewed_lane = True
                    break
    if not found_skewed_lane:
        errors.append("S11 lane centerlines do not show a non-orthogonal ~66 deg skewed leg")

    policies_data = s11_traj.get("policies", {})
    for pol in POLICIES:
        pdata = policies_data.get(pol)
        if not pdata:
            errors.append(f"S11 missing policy {pol}")
            continue
        frames = pdata.get("frames", [])
        if not (121 <= len(frames) <= 451):
            errors.append(f"S11/{pol} expected 121..451 frames (full exit lifecycle), got {len(frames)}")
            continue
        prev_pos: dict[str, tuple[float, float]] = {}
        total_disp: dict[str, float] = {}
        max_step = 0.0
        for fr in frames:
            for e in fr.get("entities", []):
                eid = e["id"]
                pos = (float(e["x"]), float(e["y"]))
                if eid in prev_pos:
                    step = math.hypot(pos[0] - prev_pos[eid][0], pos[1] - prev_pos[eid][1])
                    total_disp[eid] = total_disp.get(eid, 0.0) + step
                    if step > max_step:
                        max_step = step
                prev_pos[eid] = pos
        max_disp = max(total_disp.values(), default=0.0)
        if max_disp < 2.0:
            errors.append(f"S11/{pol} insufficient motion (max displacement={max_disp:.2f}m)")
        if max_step > 5.0:
            errors.append(
                f"S11/{pol} discontinuous jump detected (max_step={max_step:.2f}m/frame)"
            )

    if s11_overlaps > 0:
        errors.append(f"S11 has {s11_overlaps} overlaps")
    if s11_off_road > 0:
        errors.append(f"S11 has {s11_off_road} off-road/forbidden violations")

    return errors


def check_s31_peak_market(
    s31_geom: dict[str, Any], s31_traj: dict[str, Any]
) -> tuple[dict[str, int], list[str]]:
    props = s31_geom.get("static_props", [])
    prop_counts = Counter(str(p.get("type", "")) for p in props)
    stalls = prop_counts.get("stall", 0) + prop_counts.get("night_stall", 0)
    umbrellas = prop_counts.get("umbrella", 0)

    actors = s31_traj.get("actors", [])
    actor_counts = Counter(str(a.get("type", "")) for a in actors)
    scooters = actor_counts.get("scooter", 0)
    vru_total = sum(actor_counts.get(t, 0) for t in VRU_TYPES)
    stroller_or_wheelchair = actor_counts.get("ped_stroller", 0) + actor_counts.get(
        "ped_wheelchair", 0
    )
    cars = sum(actor_counts.get(t, 0) for t in CAR_TYPES)

    summary = {
        "stalls": stalls,
        "umbrellas": umbrellas,
        "scooters": scooters,
        "pedestrians_vru": vru_total,
        "stroller_or_wheelchair": stroller_or_wheelchair,
        "cars": cars,
    }
    errors: list[str] = []
    if stalls < 8:
        errors.append(f"S31 stalls={stalls} < 8")
    if umbrellas < 6:
        errors.append(f"S31 umbrellas={umbrellas} < 6")
    if scooters < 8:
        errors.append(f"S31 scooters={scooters} < 8")
    if vru_total < 14:
        errors.append(f"S31 pedestrians+VRU={vru_total} < 14")
    if stroller_or_wheelchair < 1:
        errors.append("S31 missing ped_stroller or ped_wheelchair")
    if cars < 2:
        errors.append(f"S31 cars={cars} < 2")

    return summary, errors


def build_static_obstacles(
    geom: dict[str, Any], dims: dict[str, Any]
) -> list[tuple[str, str, Polygon, tuple[float, float, float, float]]]:
    ent_dims = dims.get("entities", {})
    obstacles: list[tuple[str, str, Polygon, tuple[float, float, float, float]]] = []
    for prop in geom.get("static_props", []):
        pid = str(prop.get("id", "prop"))
        ptype = str(prop.get("type", ""))
        x = float(prop["x"])
        y = float(prop["y"])
        heading = float(prop.get("heading", 0.0))

        if ptype == "umbrella":
            pole_r = float(
                prop.get(
                    "pole_radius",
                    ent_dims.get("umbrella", {}).get("pole_radius", 0.05),
                )
            )
            poly = Point(x, y).buffer(pole_r, quad_segs=12)
            obstacles.append((pid, ptype, poly, poly.bounds))
        elif ptype == "convex_mirror":
            pole_r = float(
                prop.get(
                    "pole_radius",
                    ent_dims.get("convex_mirror", {}).get("pole_radius", 0.05),
                )
            )
            poly = Point(x, y).buffer(pole_r, quad_segs=12)
            obstacles.append((pid, ptype, poly, poly.bounds))
        elif ptype == "tree":
            pole_r = float(
                prop.get(
                    "pole_radius",
                    ent_dims.get("tree", {}).get("pole_radius", 0.18),
                )
            )
            poly = Point(x, y).buffer(pole_r, quad_segs=12)
            obstacles.append((pid, ptype, poly, poly.bounds))
        elif ptype == "island":
            r = float(
                prop.get(
                    "radius",
                    dims.get("roads", {}).get("roundabout", {}).get("island_radius", 7.5),
                )
            )
            poly = Point(x, y).buffer(r, quad_segs=32)
            obstacles.append((pid, ptype, poly, poly.bounds))
        elif ptype == "gantry":
            # Overhead highway sign portal (6.20m clearance); vehicles pass underneath.
            # Check side support posts at +-width/2 perpendicular to heading.
            spec = ent_dims.get("gantry", {})
            span_w = float(prop.get("width", spec.get("width", 14.0)))
            half_w = span_w * 0.5
            nx = -math.sin(heading)
            ny = math.cos(heading)
            for side_idx, sign in enumerate((-1.0, 1.0)):
                px = x + nx * half_w * sign
                py = y + ny * half_w * sign
                poly = Point(px, py).buffer(0.30, quad_segs=12)
                obstacles.append((f"{pid}_post{side_idx}", ptype, poly, poly.bounds))
        else:
            spec = ent_dims.get(ptype, {})
            length = float(prop.get("length", spec.get("length", 1.0)))
            width = float(prop.get("width", spec.get("width", spec.get("depth", 1.0))))
            poly = make_obb(x, y, heading, length, width)
            obstacles.append((pid, ptype, poly, poly.bounds))

    # Rule 5: Register rigid pedestrian refuge islands & concrete divider_gap islands as vehicle obstacles!
    for m in geom.get("tw_markings") or []:
        mk = str(m.get("kind", ""))
        if mk == "green_crosswalk_refuge" and m.get("refuge_island"):
            ri = m["refuge_island"]
            poly = make_obb(
                float(ri["x"]),
                float(ri["y"]),
                float(ri.get("heading", m.get("heading", 0.0))),
                float(ri.get("length", 3.2)),
                float(ri.get("width", 1.85)),
            )
            obstacles.append((f"{m.get('id', 'REFUGE')}_island", "refuge_island", poly, poly.bounds))
        elif mk == "divider_gap":
            dx0 = float(m.get("x", 0.0))
            dy0 = float(m.get("y", 2.75))
            dh = float(m.get("heading", 0.0))
            dw = float(m.get("width", 0.40))
            dlen = float(m.get("length", 36.0))
            gc = m.get("gap_center") or [dx0, dy0]
            glen = float(m.get("gap_length", 7.5))
            half_l = dlen * 0.5
            g_rel = (float(gc[0]) - dx0) * math.cos(dh) + (float(gc[1]) - dy0) * math.sin(dh)
            for s_idx, (s0, s1) in enumerate([(-half_l, g_rel - glen * 0.5), (g_rel + glen * 0.5, half_l)]):
                if s1 - s0 > 0.5:
                    smid = 0.5 * (s0 + s1)
                    sx = dx0 + smid * math.cos(dh)
                    sy = dy0 + smid * math.sin(dh)
                    poly = make_obb(sx, sy, dh, s1 - s0, dw)
                    obstacles.append((f"{m.get('id', 'DGAP')}_seg{s_idx}", "divider_island", poly, poly.bounds))

    return obstacles


def check_p3_geometry_rules(
    code: str,
    bp_id: str,
    geom: dict[str, Any],
    drivable_poly: Polygon,
) -> tuple[int, int, int, int, int, list[str]]:
    """
    Evaluate P3 Taiwan Road Engineering hard gates on road geometry:
      Returns (sym_4leg_parked, invalid_refuge_island, marking_align_err, short_fake_tunnel, road_exit_block, errs)
    """
    errs: list[str] = []
    sym_4leg_parked = 0
    invalid_refuge_island = 0
    marking_align_err = 0
    short_fake_tunnel = 0
    road_exit_block = 0

    props = geom.get("static_props") or []
    # 1. Symmetrical 4-leg parked cars check
    parked_cars = [p for p in props if str(p.get("type", "")) in PARKED_VEHICLE_TYPES]
    if code in STANDARD_ZERO_PARKED_LEG_CODES and len(parked_cars) > 0:
        sym_4leg_parked += len(parked_cars)
        errs.append(f"({code}, symmetrical_or_unwanted_leg_parked) standard junction has {len(parked_cars)} parked leg cars")
    elif bp_id in FOUR_WAY_JUNCTION_BPS and len(parked_cars) >= 3:
        legs_hit: set[str] = set()
        for p in parked_cars:
            px, py = float(p["x"]), float(p["y"])
            if abs(px) >= abs(py):
                legs_hit.add("E" if px >= 0 else "W")
            else:
                legs_hit.add("N" if py >= 0 else "S")
        if len(legs_hit) >= 3:
            sym_4leg_parked += 1
            errs.append(f"({code}, symmetrical_four_leg_parked_car) legs={sorted(legs_hit)}")

    # 2. Road Overhaul: ZERO crosswalk center islands across ALL 40 scenarios!
    tw_markings = geom.get("tw_markings") or []
    crosswalks = geom.get("crosswalks") or []
    for m in tw_markings:
        mk = str(m.get("kind", ""))
        if mk == "green_crosswalk_refuge":
            ri = m.get("refuge_island")
            if ri is not None:
                invalid_refuge_island += 1
                errs.append(f"({code}, crosswalk_center_island_prohibited) refuge_island must be None")
        elif mk == "scooter_stop_box":
            sl = float(m.get("length", 0.0))
            if abs(sl - 2.80) > 0.05:
                marking_align_err += 1
                errs.append(f"({code}, scooter_stop_box_depth) length={sl:.2f}m != 2.80m")
            sx, sy, sh = float(m["x"]), float(m["y"]), float(m.get("heading", 0.0))
            dx, dy = math.cos(sh), math.sin(sh)
            # Must sit strictly BEHIND (outer side of) at least one crosswalk along approach heading!
            behind_cw = False
            for cw in crosswalks:
                proj = (float(cw["x"]) - sx) * dx + (float(cw["y"]) - sy) * dy
                if 1.8 <= proj <= 6.5:
                    behind_cw = True
                    break
            if crosswalks and not behind_cw:
                marking_align_err += 1
                errs.append(f"({code}, scooter_stop_box_order) ({sx},{sy}) h={sh:.2f} not behind any crosswalk")
        elif mk == "two_stage_turn_box":
            tw_w = float(m.get("width", 0.0))   # Long side parallel & flush against rear crosswalk
            tw_l = float(m.get("length", 0.0))  # Short side depth perpendicular to rear crosswalk
            if not (2.80 - 1e-3 <= tw_w <= 4.90 + 1e-3 and 1.55 - 1e-3 <= tw_l <= 2.20 + 1e-3 and tw_w >= tw_l * 1.5 - 1e-3):
                marking_align_err += 1
                errs.append(f"({code}, two_stage_box_dims) width={tw_w:.2f} x depth={tw_l:.2f} violates Taiwan wide-front >= 1.5x depth spec")
            if not drivable_poly.buffer(0.25).contains(Point(float(m["x"]), float(m["y"]))):
                marking_align_err += 1
                errs.append(f"({code}, two_stage_box_off_road) ({m['x']},{m['y']})")

    for cw in crosswalks:
        if abs(float(cw.get("stripe_width", 0.0)) - 0.40) > 1e-3 or float(cw.get("length", 0.0)) < 3.50 - 1e-3:
            marking_align_err += 1
            errs.append(f"({code}, crosswalk_dims) stripe={cw.get('stripe_width')}, len={cw.get('length')}")

    # 3. Rule 6: Zero short fake tunnels (< 45m)
    meta = geom.get("metadata") or {}
    t_len = meta.get("tunnel_length_m")
    if t_len is not None and float(t_len) < 45.0:
        short_fake_tunnel += 1
        errs.append(f"({code}, short_fake_tunnel) tunnel_length_m={t_len} < 45.0m")
    for p in props:
        if "tunnel" in str(p.get("type", "")).lower() and float(p.get("length", 0.0)) < 45.0:
            short_fake_tunnel += 1
            errs.append(f"({code}, short_fake_tunnel_prop) {p.get('id')} len={p.get('length')}")

    # 4. Rule 3: Check no static obstacle blocks open road exit portals at boundary
    b = geom.get("bounds") or {}
    min_x, max_x = float(b.get("minX", -30)), float(b.get("maxX", 30))
    min_y, max_y = float(b.get("minY", -30)), float(b.get("maxY", 30))
    if bp_id not in ("night_market_barricade_dropoff", "surface_parking_lot_250", "spiral_parking_ramp_3d"):
        for lane in geom.get("lanes") or []:
            cl = lane.get("centerline") or []
            if len(cl) < 2:
                continue
            for end_pt in (cl[0], cl[-1]):
                ex, ey = float(end_pt[0]), float(end_pt[1])
                near_b = (
                    abs(ex - min_x) < 4.5 or abs(ex - max_x) < 4.5
                    or abs(ey - min_y) < 4.5 or abs(ey - max_y) < 4.5
                )
                if not near_b:
                    continue
                end_circle = Point(ex, ey).buffer(0.85)
                for p in props:
                    pt = str(p.get("type", ""))
                    if pt in ("gantry", "umbrella", "tree", "convex_mirror", "guardrail", "sound_wall", "jersey_barrier"):
                        continue
                    px, py = float(p["x"]), float(p["y"])
                    if end_circle.contains(Point(px, py)):
                        road_exit_block += 1
                        errs.append(f"({code}, road_exit_blocked) prop {p.get('id')} blocks lane end ({ex},{ey})")

    return sym_4leg_parked, invalid_refuge_island, marking_align_err, short_fake_tunnel, road_exit_block, errs


def geometry_signature(geom: dict[str, Any]) -> str:
    payload = {
        "drivable": [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in geom.get("drivable_polygon", [])],
        "holes": [
            [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in h]
            for h in (geom.get("drivable_holes") or [])
        ],
        "lanes": [
            [
                lane.get("kind", ""),
                round(float(lane.get("width", 0.0)), 2),
                [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in lane.get("centerline", [])],
            ]
            for lane in geom.get("lanes", [])
        ],
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def verify_scenario(
    code: str,
    geom: dict[str, Any],
    traj: dict[str, Any],
    dims: dict[str, Any],
    scenario_meta: dict[str, Any] | None,
) -> dict[str, Any]:
    drivable_coords = geom.get("drivable_polygon", [])
    holes_coords = geom.get("drivable_holes") or []
    drivable_poly = ensure_valid_polygon(drivable_coords, holes_coords)

    walk_polys = [drivable_poly]
    for wp in geom.get("pedestrian_walkable") or []:
        if len(wp) >= 3:
            walk_polys.append(ensure_valid_polygon(wp))
    ped_walkable_union = unary_union(walk_polys)

    forbidden_zones: list[tuple[str, Polygon, tuple[float, float, float, float]]] = []
    for fz in geom.get("forbidden_zones") or []:
        poly = ensure_valid_polygon(fz["polygon"])
        forbidden_zones.append((str(fz.get("id", "fz")), poly, poly.bounds))

    static_obs = build_static_obstacles(geom, dims)
    ent_dims = dims.get("entities", {})
    default_ego_len = float(ent_dims.get("ego", {}).get("length", 4.75))

    # Climate / occlusion max range
    climate = (scenario_meta or {}).get("climate_profile") or {}
    weather = str(climate.get("weather", ""))
    tod = str(climate.get("time_of_day", ""))
    max_occl_r = WEATHER_RANGE_M.get(weather)

    actor_map: dict[str, tuple[str, float, float]] = {}
    for a in traj.get("actors", []):
        aid = str(a["id"])
        atype = str(a["type"])
        spec = ent_dims.get(atype, {})
        length = float(a.get("length", spec.get("length", 1.0)))
        width = float(a.get("width", spec.get("width", 1.0)))
        actor_map[aid] = (atype, length, width)

    overlap_count = 0
    off_road_count = 0
    occlusion_errors = 0
    rounding_errors = 0
    clearance_errors = 0
    truncated_mid_conflict = 0
    ebike_speed_errors = 0
    tw_rule_errors = 0
    static_island_collisions = 0
    wrong_way_intrusions = 0
    unfinished_mid_road_ego = 0
    despawn_before_road_end = 0
    min_clearance = float("inf")
    min_veh_veh = float("inf")
    min_veh_vru = float("inf")
    failures: list[str] = []
    missing_frames = False
    min_dur = 8.0
    max_dur = 45.0 if code in MULTI_PHASE_CODES else 32.0

    bp_id = str(
        ((scenario_meta or {}).get("road_blueprint") or {}).get("blueprint_id")
        or (geom.get("metadata") or {}).get("blueprint_id")
        or "-"
    )
    road_class = str(((scenario_meta or {}).get("road_blueprint") or {}).get("road_class") or "")
    is_tight_corridor = bp_id in TIGHT_CORRIDOR_BLUEPRINTS
    exception_reasons: set[str] = set()
    exception_max_speed = 0.0

    # P3 Taiwan Road Engineering geometry checks (Rules 1-6)
    sym_4leg_parked, invalid_refuge_island, marking_align_err, short_fake_tunnel, road_exit_block, p3_geom_errs = (
        check_p3_geometry_rules(code, bp_id, geom, drivable_poly)
    )
    static_island_collisions += invalid_refuge_island
    failures.extend(p3_geom_errs)

    # S40 rural ultra-narrow farm road rule check (Rule 7: 2.90-3.20m width, NO highway passing bay)
    if code == "S40":
        md = geom.get("metadata") or {}
        if float(md.get("total_width_m", 99.0)) > 3.20 + 1e-3 or md.get("has_standard_passing_bay", True) is not False:
            tw_rule_errors += 1
            failures.append(f"(S40, rural_farm_rule7) total_width={md.get('total_width_m')}, passing_bay={md.get('has_standard_passing_bay')}")

    # Check double roundabout prohibition (S33 spiral parking ramp has 1 central core hole & 0 islands -> allowed!)
    island_count = sum(1 for p in geom.get("static_props", []) if str(p.get("type", "")) == "island")
    is_double_roundabout = (
        ("double" in bp_id.lower() and "roundabout" in bp_id.lower())
        or road_class == "double_roundabout"
        or len(holes_coords) >= 2
        or island_count >= 2
    )
    if is_double_roundabout:
        failures.append(
            f"({code}, -, -, double_roundabout_prohibited) bp={bp_id}, holes={len(holes_coords)}, islands={island_count}"
        )

    # Check road_buffered_polygon present, valid & 2-decimal rounded
    rbp_coords = geom.get("road_buffered_polygon")
    road_buffered_ok = False
    if isinstance(rbp_coords, list) and len(rbp_coords) >= 3:
        rbp_round_ok = True
        for pt in rbp_coords:
            if not (isinstance(pt, list) and len(pt) >= 2 and is_rounded_2dec(float(pt[0])) and is_rounded_2dec(float(pt[1]))):
                rbp_round_ok = False
                break
        if rbp_round_ok:
            rbp_poly = ensure_valid_polygon(rbp_coords)
            if not rbp_poly.is_empty and rbp_poly.area >= drivable_poly.area * 0.95:
                road_buffered_ok = True
    if not road_buffered_ok:
        failures.append(f"({code}, -, -, road_buffered_polygon_missing_or_invalid)")

    if max_occl_r is None:
        occlusion_errors += 1
        failures.append(f"({code}, -, -, climate_weather, unknown='{weather}')")
        max_occl_r = 26.0

    policies_data = traj.get("policies", {})
    for pol in POLICIES:
        pdata = policies_data.get(pol)
        if not pdata:
            missing_frames = True
            failures.append(f"({code}, {pol}, frame=-, missing_policy, -)")
            continue
        frames = pdata.get("frames", [])
        pol_dur = pdata.get("duration")
        end_state = pdata.get("end_state")
        milestones = pdata.get("timeline_milestones") or {}
        if not frames or pol_dur is None:
            missing_frames = True
            truncated_mid_conflict += 1
            failures.append(f"({code}, {pol}, horizon_missing) frames={len(frames)}, duration={pol_dur}")
            continue
        expected_n = int(round(float(pol_dur) / 0.1)) + 1
        if len(frames) != expected_n or not (min_dur - 1e-3 <= float(pol_dur) <= max_dur + 1e-3):
            truncated_mid_conflict += 1
            failures.append(
                f"({code}, {pol}, horizon_bounds) dur={pol_dur}s not in [{min_dur},{max_dur}] or len={len(frames)}!={expected_n}"
            )
        if end_state not in VALID_END_STATES:
            truncated_mid_conflict += 1
            failures.append(f"({code}, {pol}, invalid_end_state) {end_state!r}")
        if pol == "ehmi_intent" and end_state == "deadlock_timeout":
            truncated_mid_conflict += 1
            failures.append(f"({code}, {pol}, default_ehmi_deadlock)")
        if "conflict_start_s" not in milestones or "yield_trigger_s" not in milestones or "cleared_s" not in milestones:
            truncated_mid_conflict += 1
            failures.append(f"({code}, {pol}, missing_milestones) {milestones}")

        # Verify event-driven completion semantics from actual EGO trajectory frames
        ego_pos_seq: list[tuple[float, float, float, str, float, float]] = []
        for fr in frames:
            ft = float(fr.get("t", 0.0))
            for e in fr.get("entities", []):
                if e.get("id") == "EGO":
                    ego_pos_seq.append((float(e["x"]), float(e["y"]), abs(float(e.get("speed", 0.0))), str(e.get("state", "")), float(e["heading"]), ft))
                    break
        # P1 Check 1: Flashing-red mandatory full stop (v <= 0.05 m/s for >= 1.0s = 10 consecutive ticks) on S05, S09, S29
        if code in FLASHING_RED_SCENARIOS:
            max_stop_ticks = 0
            cur_stop_ticks = 0
            for item in ego_pos_seq:
                if item[2] <= 0.05:
                    cur_stop_ticks += 1
                    if cur_stop_ticks > max_stop_ticks:
                        max_stop_ticks = cur_stop_ticks
                else:
                    cur_stop_ticks = 0
            if max_stop_ticks < 10:
                tw_rule_errors += 1
                failures.append(f"({code}, {pol}, flashing_red_full_stop_lt_1s) max_stop_ticks={max_stop_ticks}")

        # P1 Check 2: Rail crossing yellow-box anti-blocking check on S17
        if code == "S17":
            ybox_item = next((m for m in (geom.get("tw_markings") or []) if m.get("kind") == "yellow_box_junction" and m.get("polygon")), None)
            rail_sig = next((s for s in (geom.get("tw_signals") or []) if s.get("kind") == "rail_crossing"), None)
            if ybox_item is None or rail_sig is None:
                tw_rule_errors += 1
                failures.append(f"({code}, {pol}, missing_rail_or_yellow_box)")
            else:
                ybox_poly = ensure_valid_polygon(ybox_item["polygon"])
                g_close = float(rail_sig.get("gate_close_s", 4.5))
                g_open = float(rail_sig.get("gate_open_s", 13.5))
                ego_l = float(ent_dims.get("ego", {}).get("length", 4.75))
                ego_w = float(ent_dims.get("ego", {}).get("width", 1.92))
                for ex, ey, ev, _, eh, ft in ego_pos_seq:
                    if (g_close <= ft <= g_open) or (ev <= 0.05):
                        e_obb = make_obb(ex, ey, eh, ego_l, ego_w)
                        if e_obb.intersection(ybox_poly).area > AREA_TOL:
                            tw_rule_errors += 1
                            if len(failures) < 16:
                                failures.append(f"({code}, {pol}, t={ft}, rail_yellow_box_blocked) v={ev:.2f}")
                            break

        if end_state == "cleared":
            cl_s = milestones.get("cleared_s")
            ego_last_v = float(
                next((e.get("v", 1.0) for e in frames[-1].get("entities", []) if e.get("id") == "EGO"), 1.0)
            )
            if cl_s is None or ((float(pol_dur) - float(cl_s)) < 1.2 and ego_last_v > 0.05):
                truncated_mid_conflict += 1
                failures.append(f"({code}, {pol}, insufficient_post_clear_buffer) dur={pol_dur}, cleared_s={cl_s}")
            if ego_pos_seq and ego_pos_seq[-1][3] == "deadlock":
                truncated_mid_conflict += 1
                failures.append(f"({code}, {pol}, final_frame_deadlock_on_cleared)")
        elif end_state == "deadlock_timeout":
            max_zero = 0
            cur_zero = 0
            for k in range(1, len(ego_pos_seq)):
                ds = math.hypot(ego_pos_seq[k][0] - ego_pos_seq[k - 1][0], ego_pos_seq[k][1] - ego_pos_seq[k - 1][1])
                if ds < 0.05:
                    cur_zero += 1
                    if cur_zero > max_zero:
                        max_zero = cur_zero
                else:
                    cur_zero = 0
            if max_zero < 60:
                truncated_mid_conflict += 1
                failures.append(f"({code}, {pol}, deadlock_lt_6s) max_zero_ticks={max_zero}")
        elif end_state == "parked_complete":
            tail_hold = 0
            for k in range(len(ego_pos_seq) - 1, -1, -1):
                if ego_pos_seq[k][2] <= 0.16:
                    tail_hold += 1
                else:
                    break
            if tail_hold < 20:
                truncated_mid_conflict += 1
                failures.append(f"({code}, {pol}, parked_hold_lt_2s) tail_hold_ticks={tail_hold}")

        # P3 Hard Gate A: Under ehmi_intent, EGO MUST reach exit (v <= 0.05) on non-parking scenarios or park completely on parking scenarios!
        if pol == "ehmi_intent":
            ego_last = next((e for e in frames[-1].get("entities", []) if e.get("id") == "EGO"), None)
            if code in PARKED_COMPLETE_CODES:
                if end_state != "parked_complete":
                    unfinished_mid_road_ego += 1
                    failures.append(f"({code}, ehmi_intent, parking_not_complete) end_state={end_state}")
            else:
                ego_v_end = float(ego_last.get("v", 1.0)) if ego_last else 1.0
                if end_state != "cleared" or ego_v_end > 0.05:
                    unfinished_mid_road_ego += 1
                    failures.append(
                        f"({code}, ehmi_intent, unfinished_mid_road_ego) end={end_state} v_end={ego_v_end:.2f} xy=({ego_last.get('x') if ego_last else '?'},{ego_last.get('y') if ego_last else '?'})"
                    )

        # P3 Hard Gate B: NO actor may fade/despawn (v < 0.99) before reaching within 4.25m of its final road-end coordinate!
        final_pos_by_id: dict[str, tuple[float, float]] = {}
        for ent in frames[-1].get("entities", []):
            final_pos_by_id[str(ent["id"])] = (float(ent["x"]), float(ent["y"]))
        premature_flagged: set[str] = set()
        for f_idx_v, fr_v in enumerate(frames):
            for ent_v in fr_v.get("entities", []):
                eid_v = str(ent_v["id"])
                if eid_v in premature_flagged:
                    continue
                vv = float(ent_v.get("v", 1.0))
                if vv < 0.99 and eid_v in final_pos_by_id:
                    fx, fy = final_pos_by_id[eid_v]
                    dist_to_exit = math.hypot(float(ent_v["x"]) - fx, float(ent_v["y"]) - fy)
                    if dist_to_exit > 4.25:
                        despawn_before_road_end += 1
                        premature_flagged.add(eid_v)
                        if len(failures) < 16:
                            failures.append(
                                f"({code}, {pol}, frame={f_idx_v}, {eid_v}, despawn_before_road_end) v={vv:.2f} dist_to_exit={dist_to_exit:.2f}m"
                            )

        for f_idx, fr in enumerate(frames):
            entities = fr.get("entities", [])
            dyn_polys: list[tuple[str, str, Polygon, tuple[float, float, float, float], float]] = []
            ego_state: tuple[float, float, float, float] | None = None

            for ent in entities:
                eid = str(ent["id"])
                if eid in actor_map:
                    atype, length, width = actor_map[eid]
                else:
                    atype = str(ent.get("type", "sedan"))
                    spec = ent_dims.get(atype, {})
                    length = float(spec.get("length", 4.55))
                    width = float(spec.get("width", 1.85))
                ex = float(ent["x"])
                ey = float(ent["y"])
                eh = float(ent["heading"])
                espeed = abs(float(ent.get("speed", 0.0)))
                evis = float(ent.get("v", 1.0))

                if not (is_rounded_2dec(ex) and is_rounded_2dec(ey)):
                    rounding_errors += 1
                    if len(failures) < 16:
                        failures.append(
                            f"({code}, {pol}, frame={f_idx}, {eid}, rounding) x={ent['x']}, y={ent['y']}"
                        )

                if atype == "micro_ebike" and espeed > MICRO_EBIKE_MAX_SPEED_MPS:
                    ebike_speed_errors += 1
                    if len(failures) < 16:
                        failures.append(
                            f"({code}, {pol}, frame={f_idx}, {eid}, micro_ebike_speed) v={espeed:.2f}m/s > 6.94m/s"
                        )

                if eid == "EGO" or atype == "ego":
                    ego_state = (ex, ey, eh, length)

                # Despawned entities (v <= 0.01) have cleanly exited the road end and are invisible
                if evis <= 0.01:
                    continue

                poly = make_obb(ex, ey, eh, length, width)
                dyn_polys.append((eid, atype, poly, poly.bounds, espeed))

            n = len(dyn_polys)
            # 1a. Dynamic-Dynamic OBB overlap + exact veh-veh / veh-vru clearance checks
            for i in range(n):
                id_a, type_a, poly_a, b_a, v_a = dyn_polys[i]
                vru_a = type_a in VRU_TYPES
                for j in range(i + 1, n):
                    id_b, type_b, poly_b, b_b, v_b = dyn_polys[j]
                    vru_b = type_b in VRU_TYPES
                    if not bbox_disjoint(b_a, b_b, pad=0.0):
                        area = poly_a.intersection(poly_b).area
                        if area > AREA_TOL:
                            overlap_count += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, {id_b}) overlap={area:.4f}m2"
                                )
                            min_clearance = 0.0
                            if not vru_a and not vru_b:
                                min_veh_veh = 0.0
                            elif vru_a != vru_b:
                                min_veh_vru = 0.0
                            continue
                    # Compute exact pairwise distance whenever within 2.5m or improving min
                    if vru_a and vru_b:
                        if min_clearance > 0.0 and not bbox_disjoint(b_a, b_b, pad=min(min_clearance, 2.0)):
                            d = poly_a.distance(poly_b)
                            if d < min_clearance:
                                min_clearance = d
                        continue

                    if not bbox_disjoint(b_a, b_b, pad=max(2.5, min(min_veh_veh if (not vru_a and not vru_b) else min_veh_vru, 6.0))):
                        d = poly_a.distance(poly_b)
                        if d < min_clearance:
                            min_clearance = d
                        if not vru_a and not vru_b:
                            if d < min_veh_veh:
                                min_veh_veh = d
                            if d < CLEARANCE_GENERAL_VEH_VEH_M - CLEARANCE_EPS:
                                v_pair = max(v_a, v_b)
                                if (
                                    is_tight_corridor
                                    and d >= CLEARANCE_TIGHT_VEH_VEH_M - CLEARANCE_EPS
                                    and v_pair <= TIGHT_CORRIDOR_SPEED_GATE_MPS + CLEARANCE_EPS
                                ):
                                    exception_reasons.add("veh-veh")
                                    if v_pair > exception_max_speed:
                                        exception_max_speed = v_pair
                                else:
                                    clearance_errors += 1
                                    if len(failures) < 16:
                                        failures.append(
                                            f"({code}, {pol}, frame={f_idx}, {id_a}, {id_b}, veh-veh_clearance) d={d:.3f}m v_max={v_pair:.2f}m/s tight={is_tight_corridor}"
                                        )
                        else:
                            if d < min_veh_vru:
                                min_veh_vru = d
                            if d < CLEARANCE_GENERAL_VEH_VRU_M - CLEARANCE_EPS:
                                v_veh = v_b if vru_a else v_a
                                if (
                                    is_tight_corridor
                                    and d >= CLEARANCE_TIGHT_VEH_VRU_M - CLEARANCE_EPS
                                    and v_veh <= TIGHT_CORRIDOR_SPEED_GATE_MPS + CLEARANCE_EPS
                                ):
                                    exception_reasons.add("veh-vru")
                                    if v_veh > exception_max_speed:
                                        exception_max_speed = v_veh
                                else:
                                    clearance_errors += 1
                                    if len(failures) < 16:
                                        failures.append(
                                            f"({code}, {pol}, frame={f_idx}, {id_a}, {id_b}, veh-vru_clearance) d={d:.3f}m v_veh={v_veh:.2f}m/s tight={is_tight_corridor}"
                                        )

            # 1b. Dynamic-Static OBB checks (incl. rigid refuge_island & divider_island!)
            for id_a, atype_a, poly_a, b_a, _ in dyn_polys:
                for sid, stype, poly_s, b_s in static_obs:
                    # Pedestrians may stand/cross over refuge islands; vehicles NEVER may!
                    if atype_a in VRU_TYPES and stype in ("refuge_island", "divider_island"):
                        continue
                    if not bbox_disjoint(b_a, b_s, pad=0.0):
                        area = poly_a.intersection(poly_s).area
                        if area > AREA_TOL:
                            overlap_count += 1
                            if stype in ISLAND_OBSTACLE_TYPES:
                                static_island_collisions += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, static:{sid}[{stype}]) overlap={area:.4f}m2"
                                )
                            min_clearance = 0.0
                            continue
                    if min_clearance > 0.0 and not bbox_disjoint(
                        b_a, b_s, pad=min(min_clearance, 5.0)
                    ):
                        d = poly_a.distance(poly_s)
                        if d < min_clearance:
                            min_clearance = d

            # 1c. Rule 2: Strict Taiwan Keep-Right & Lane-Centering check (zero unauthorized wrong-way intrusion!)
            if code in ("S01", "S05", "S06", "S09"):
                for id_a, atype_a, poly_a, b_a, _ in dyn_polys:
                    if atype_a in VRU_TYPES:
                        continue
                    ent_ref = next((e for e in entities if e["id"] == id_a), None)
                    if ent_ref is None:
                        continue
                    ex, ey, eh = float(ent_ref["x"]), float(ent_ref["y"]), float(ent_ref["heading"])
                    if abs(ex) > 8.5 and abs(ey) < 7.5:
                        if math.cos(eh) > 0.85 and b_a[3] > 0.06:
                            wrong_way_intrusions += 1
                            if len(failures) < 16:
                                failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_EW) ymax={b_a[3]:.2f}>0")
                        elif math.cos(eh) < -0.85 and b_a[1] < -0.06:
                            wrong_way_intrusions += 1
                            if len(failures) < 16:
                                failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_WE) ymin={b_a[1]:.2f}<0")
                    elif abs(ey) > 8.5 and abs(ex) < 7.5:
                        if math.sin(eh) > 0.85 and b_a[0] < -0.06:
                            wrong_way_intrusions += 1
                            if len(failures) < 16:
                                failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_SN) xmin={b_a[0]:.2f}<0")
                        elif math.sin(eh) < -0.85 and b_a[2] > 0.06:
                            wrong_way_intrusions += 1
                            if len(failures) < 16:
                                failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_NS) xmax={b_a[2]:.2f}>0")
            elif code in ("S04", "S08", "S17", "S22", "S23", "S26", "S19", "S21", "S27", "S28", "S30", "S38"):
                center_y = 0.0
                for id_a, atype_a, poly_a, b_a, _ in dyn_polys:
                    if atype_a in VRU_TYPES:
                        continue
                    ent_ref = next((e for e in entities if e["id"] == id_a), None)
                    if ent_ref is None:
                        continue
                    eh = float(ent_ref["heading"])
                    if math.cos(eh) > 0.85 and b_a[3] > center_y + 0.06:
                        wrong_way_intrusions += 1
                        if len(failures) < 16:
                            failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_arterial_E) ymax={b_a[3]:.2f}>{center_y:.2f}")
                    elif math.cos(eh) < -0.85 and b_a[1] < center_y - 0.06:
                        wrong_way_intrusions += 1
                        if len(failures) < 16:
                            failures.append(f"({code}, {pol}, f={f_idx}, {id_a}, wrong_way_arterial_W) ymin={b_a[1]:.2f}<{center_y:.2f}")
            elif code in ("S24", "S25", "S36"):
                # Authorized bypass: verify EGO returns cleanly to its right-hand lane center (<= 0.18m) once x >= 22.0
                target_ry = -1.65 if code == "S36" else -1.875
                ego_ref = next((e for e in entities if e["id"] == "EGO"), None)
                if ego_ref is not None and float(ego_ref["x"]) >= 22.0:
                    if abs(float(ego_ref["y"]) - target_ry) > 0.18:
                        wrong_way_intrusions += 1
                        if len(failures) < 16:
                            failures.append(f"({code}, {pol}, f={f_idx}, EGO, bypass_return_err) y={ego_ref['y']} target={target_ry}")

            # 2. Off-road and forbidden zone checks
            for id_a, atype, poly_a, b_a, _ in dyn_polys:
                allowed = ped_walkable_union if atype in VRU_TYPES else drivable_poly
                if not allowed.covers(poly_a):
                    outside_area = poly_a.difference(allowed).area
                    if outside_area > AREA_TOL:
                        off_road_count += 1
                        if len(failures) < 16:
                            failures.append(
                                f"({code}, {pol}, frame={f_idx}, {id_a}, off_road) outside={outside_area:.4f}m2"
                            )

                for fz_id, fz_poly, fz_b in forbidden_zones:
                    if not bbox_disjoint(b_a, fz_b, pad=0.0):
                        fz_area = poly_a.intersection(fz_poly).area
                        if fz_area > AREA_TOL:
                            off_road_count += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, forbidden:{fz_id}) area={fz_area:.4f}m2"
                                )

            # 3. Occlusion sector checks (EGO front bumper origin, +-70 deg, <= R(weather)+0.05m)
            sectors = fr.get("occlusion_sectors") or []
            if sectors and ego_state is not None:
                ex, ey, eh, elen = ego_state
                if elen <= 0:
                    elen = default_ego_len
                bx = ex + math.cos(eh) * (elen * 0.5)
                by = ey + math.sin(eh) * (elen * 0.5)
                r_limit = max_occl_r + OCCLUSION_RADIUS_TOL

                for s_idx, sec in enumerate(sectors):
                    origin = sec.get("origin")
                    if origin and len(origin) >= 2:
                        ox, oy = float(origin[0]), float(origin[1])
                        if not (is_rounded_2dec(ox) and is_rounded_2dec(oy)):
                            rounding_errors += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, occl[{s_idx}].origin, rounding) ({origin[0]}, {origin[1]})"
                                )
                        odist = math.hypot(ox - bx, oy - by)
                        if odist > 0.06:
                            occlusion_errors += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, occl[{s_idx}].origin, bumper_mismatch) dist={odist:.3f}m expected=({bx:.2f},{by:.2f}) got=({ox:.2f},{oy:.2f})"
                                )

                    for v_idx, vtx in enumerate(sec.get("polygon") or []):
                        vx, vy = float(vtx[0]), float(vtx[1])
                        if not (is_rounded_2dec(vx) and is_rounded_2dec(vy)):
                            rounding_errors += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, occl[{s_idx}].v[{v_idx}], rounding) ({vtx[0]}, {vtx[1]})"
                                )
                        dx = vx - bx
                        dy = vy - by
                        dist = math.hypot(dx, dy)
                        if dist > r_limit:
                            occlusion_errors += 1
                            if len(failures) < 16:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, occl[{s_idx}].v[{v_idx}], range_exceeded) dist={dist:.3f}m > {r_limit:.2f}m ({weather})"
                                )
                        if dist > 0.04:
                            rel = abs(wrap_pi(math.atan2(dy, dx) - eh))
                            # Allow 0.02m 2-decimal rounding jitter at small distances (capped at 1 deg)
                            ang_tol = min(math.radians(1.0), math.atan2(0.02, max(dist, 0.1)))
                            if rel > OCCLUSION_HALF_FOV_RAD + ang_tol or math.cos(rel) <= 0.0:
                                occlusion_errors += 1
                                if len(failures) < 16:
                                    failures.append(
                                        f"({code}, {pol}, frame={f_idx}, occl[{s_idx}].v[{v_idx}], fov_violation) angle={math.degrees(rel):.2f}deg > 70deg"
                                    )

    # Verify real 3D elevation z(s) and pitch on sloped hillside (S16) & helical spiral parking ramp (S33)
    if code in ("S16", "S33"):
        ehmi_frames = (policies_data.get("ehmi_intent") or {}).get("frames") or []
        zs = [float(e["z"]) for fr in ehmi_frames for e in fr.get("entities", []) if e.get("id") == "EGO" and "z" in e]
        pitches = [abs(float(e["pitch"])) for fr in ehmi_frames for e in fr.get("entities", []) if e.get("id") == "EGO" and "pitch" in e]
        if not zs or (max(zs) - min(zs)) < 0.8 or not pitches or max(pitches) < 0.02:
            tw_rule_errors += 1
            failures.append(f"({code}, missing_3d_elevation_or_pitch) dz={max(zs)-min(zs) if zs else 0:.2f}, max_pitch={max(pitches) if pitches else 0:.3f}")

    if min_clearance == float("inf"):
        min_clearance = 99.99

    passed = (
        overlap_count == 0
        and off_road_count == 0
        and occlusion_errors == 0
        and rounding_errors == 0
        and clearance_errors == 0
        and truncated_mid_conflict == 0
        and ebike_speed_errors == 0
        and tw_rule_errors == 0
        and sym_4leg_parked == 0
        and wrong_way_intrusions == 0
        and static_island_collisions == 0
        and road_exit_block == 0
        and marking_align_err == 0
        and short_fake_tunnel == 0
        and unfinished_mid_road_ego == 0
        and despawn_before_road_end == 0
        and road_buffered_ok
        and not is_double_roundabout
        and not missing_frames
    )
    tw_m_kinds = {str(m.get("kind", "")) for m in (geom.get("tw_markings") or [])}
    tw_s_kinds = {str(s.get("kind", "")) for s in (geom.get("tw_signals") or [])}
    tw_h_kinds = {str(h.get("kind", "")) for h in (geom.get("tw_hazards") or [])}
    vn_kinds = {str(n.get("kind", "")) for n in (geom.get("visual_noise") or [])}
    has_scooter_marking = len(tw_m_kinds & SCOOTER_4_MARKINGS) > 0
    has_visual_noise = len(vn_kinds) > 0
    return {
        "code": code,
        "passed": passed,
        "overlaps": overlap_count,
        "off_road": off_road_count,
        "occl_err": occlusion_errors,
        "round_err": rounding_errors,
        "clr_err": clearance_errors,
        "trunc_err": truncated_mid_conflict,
        "ebike_err": ebike_speed_errors,
        "tw_rule_err": tw_rule_errors,
        "sym_4leg_parked": sym_4leg_parked,
        "wrong_way_intrusions": wrong_way_intrusions,
        "static_island_collisions": static_island_collisions,
        "road_exit_block": road_exit_block,
        "marking_align_err": marking_align_err,
        "short_fake_tunnel": short_fake_tunnel,
        "unfinished_mid_road_ego": unfinished_mid_road_ego,
        "despawn_before_road_end": despawn_before_road_end,
        "tw_m_kinds": tw_m_kinds,
        "tw_s_kinds": tw_s_kinds,
        "tw_h_kinds": tw_h_kinds,
        "vn_kinds": vn_kinds,
        "has_scooter_marking": has_scooter_marking,
        "has_visual_noise": has_visual_noise,
        "min_clearance_m": min_clearance,
        "min_veh_veh_m": None if min_veh_veh == float("inf") else min_veh_veh,
        "min_veh_vru_m": None if min_veh_vru == float("inf") else min_veh_vru,
        "is_tight_corridor": is_tight_corridor,
        "exception_triggered": len(exception_reasons) > 0,
        "exception_reasons": sorted(exception_reasons),
        "exception_max_speed_mps": exception_max_speed,
        "road_buffered_ok": road_buffered_ok,
        "is_double_roundabout": is_double_roundabout,
        "weather": weather or "-",
        "tod": tod or "-",
        "blueprint_id": bp_id,
        "failures": failures,
    }


def evaluate_ledger_checks(
    scenarios_map: dict[str, dict[str, Any]],
    road_geoms: dict[str, dict[str, Any]],
    results: list[dict[str, Any]],
    metrics: dict[str, Any],
) -> list[dict[str, Any]]:
    """
    Evaluate REG-001 through REG-026 honestly against live data, models, and source files.
    Missing required schema fields or violated thresholds MUST emit FAIL or WARN (never fake PASS).
    """
    checks: list[dict[str, Any]] = []

    def add(reg_id: str, status: str, summary: str, details: list[str] | None = None) -> None:
        checks.append(
            {
                "id": reg_id,
                "status": status,  # PASS | WARN | FAIL
                "summary": summary,
                "details": details or [],
            }
        )

    vm_src = VEHICLE_MODELS_PATH.read_text(encoding="utf-8") if VEHICLE_MODELS_PATH.exists() else ""
    wc_src = WEATHER_RIG_PATH.read_text(encoding="utf-8") if WEATHER_RIG_PATH.exists() else ""
    tp_src = THEME_PALETTE_PATH.read_text(encoding="utf-8") if THEME_PALETTE_PATH.exists() else ""
    sr_src = STRUCTURES_RIG_PATH.read_text(encoding="utf-8") if STRUCTURES_RIG_PATH.exists() else ""
    sig_src = SIGNALS_RIG_PATH.read_text(encoding="utf-8") if SIGNALS_RIG_PATH.exists() else ""
    sp_src = SPIRAL_PARKING_PATH.read_text(encoding="utf-8") if SPIRAL_PARKING_PATH.exists() else ""
    stage_src = SIM_STAGE_PATH.read_text(encoding="utf-8") if SIM_STAGE_PATH.exists() else ""

    # REG-001: Model Y origin/dimensions, zero KHR_materials_transmission, zero material.clone() inside useFrame
    reg001_errs: list[str] = []
    if not metrics["metric_ratio_valid"]:
        reg001_errs.append("dimensions.json Model Y metric ratio invalid")
    if MODELS_DIR.exists():
        for gp in sorted(MODELS_DIR.glob("*.glb")):
            raw = gp.read_bytes()
            if len(raw) >= 20:
                jlen = struct.unpack_from("<I", raw, 12)[0]
                chunk = raw[20 : 20 + jlen]
                if b"KHR_materials_transmission" in chunk:
                    reg001_errs.append(f"{gp.name} contains forbidden KHR_materials_transmission")
                if gp.name == "ego_sedan.glb":
                    try:
                        gj = json.loads(chunk.decode("utf-8"))
                        pos_mins = [
                            a["min"]
                            for a in gj.get("accessors", [])
                            if a.get("type") == "VEC3" and isinstance(a.get("min"), list) and len(a["min"]) == 3
                        ]
                        pos_maxs = [
                            a["max"]
                            for a in gj.get("accessors", [])
                            if a.get("type") == "VEC3" and isinstance(a.get("max"), list) and len(a["max"]) == 3
                        ]
                        if pos_mins and pos_maxs:
                            min_y = min(v[1] for v in pos_mins)
                            cx = 0.5 * (min(v[0] for v in pos_mins) + max(v[0] for v in pos_maxs))
                            cz = 0.5 * (min(v[2] for v in pos_mins) + max(v[2] for v in pos_maxs))
                            if abs(min_y) > 0.08:
                                reg001_errs.append(f"ego_sedan.glb min_y={min_y:.3f}m != 0")
                            if abs(cx) > 0.12 or abs(cz) > 0.12:
                                reg001_errs.append(f"ego_sedan.glb origin offset cx={cx:.3f}, cz={cz:.3f}")
                    except Exception as exc:
                        reg001_errs.append(f"ego_sedan.glb parse error: {exc}")
    # Ensure no material.clone() inside useFrame block
    for m_uf in re.finditer(r"useFrame\s*\([^)]*\)\s*=>\s*\{", vm_src):
        snippet = vm_src[m_uf.start() : m_uf.start() + 3000]
        if ".clone(" in snippet and "useMemo" not in snippet[: snippet.find(".clone(")]:
            reg001_errs.append("VehicleModels.tsx calls .clone() inside useFrame")
            break
    add("REG-001", "PASS" if not reg001_errs else "FAIL", "Model Y origin, zero transmission & zero-GC fade", reg001_errs)

    # REG-002: Turn signals shell-mounted & right-hand left/right consistency
    reg002_notes: list[str] = []
    turn_present_count = 0
    for code in [f"S{i:02d}" for i in range(1, 41)]:
        tp = TRAJ_DIR / f"{code}.json"
        if not tp.exists():
            continue
        td = load_json(tp)
        p_frames = (td.get("policies") or {}).get("ehmi_intent", {}).get("frames") or []
        if any("turn" in e for fr in p_frames[:30] for e in fr.get("entities", [])):
            turn_present_count += 1
    if turn_present_count < 40:
        reg002_notes.append(f"Only {turn_present_count}/40 trajectories emit explicit turn signal field")
    if "TurnSignalPod" in vm_src or "boxGeometry" in vm_src.lower():
        if re.search(r"turn.*boxGeometry|boxGeometry.*turn", vm_src, re.IGNORECASE | re.DOTALL):
            reg002_notes.append("VehicleModels.tsx uses BoxGeometry for turn signals (verify flush shell mounting)")
    add(
        "REG-002",
        "PASS" if not reg002_notes else "WARN",
        f"Turn signal field coverage {turn_present_count}/40 & shell-mount check",
        reg002_notes,
    )

    # REG-003: Standard junction 4-corner two-stage turn boxes
    reg003_errs: list[str] = []
    if not metrics["marking_alignment_valid"]:
        reg003_errs.append(f"marking_align_err={metrics['total_marking_err']}")
    s01_tw = [m for m in (road_geoms.get("S01", {}).get("tw_markings") or []) if m.get("kind") == "two_stage_turn_box"]
    if len(s01_tw) < 4:
        reg003_errs.append(f"S01 two_stage_turn_box count={len(s01_tw)} < 4")
    add("REG-003", "PASS" if not reg003_errs else "FAIL", f"Standard junction 4-corner turn boxes (S01={len(s01_tw)})", reg003_errs)

    # REG-004: Stop line -> Scooter stop box -> Crosswalk order + uniform crosswalk style
    reg004_errs: list[str] = []
    s01_sb = [m for m in (road_geoms.get("S01", {}).get("tw_markings") or []) if m.get("kind") == "scooter_stop_box"]
    if len(s01_sb) < 4:
        reg004_errs.append(f"S01 scooter_stop_box count={len(s01_sb)} < 4")
    if not metrics["marking_alignment_valid"]:
        reg004_errs.append("marking alignment order check failed")
    add("REG-004", "PASS" if not reg004_errs else "FAIL", f"Stop-line / scooter-box / crosswalk sequence (S01 boxes={len(s01_sb)})", reg004_errs)

    # REG-005: Lane divider clipped before stop line (zero overlap)
    reg005_errs = (
        []
        if metrics["marking_overlaps_lane_divider_count"] == 0
        else [f"marking_overlaps_lane_divider_count={metrics['marking_overlaps_lane_divider_count']}"]
    )
    add("REG-005", "PASS" if not reg005_errs else "FAIL", "Zero lane divider overlap into stop/turn boxes or crosswalks", reg005_errs)

    # REG-006: Mixed-lane floor arrows (no single left/right arrow on mixed lanes)
    reg006_details: list[str] = []
    explicit_arrow_scenarios = 0
    bad_mixed_arrows = 0
    for code, g in road_geoms.items():
        arrows = g.get("lane_arrows")
        if isinstance(arrows, list) and len(arrows) > 0:
            explicit_arrow_scenarios += 1
            for a in arrows:
                if a.get("is_mixed_lane") and a.get("arrow") in ("left_only", "right_only"):
                    bad_mixed_arrows += 1
                    reg006_details.append(f"{code} mixed lane has forbidden {a.get('arrow')} arrow")
    if explicit_arrow_scenarios == 0:
        reg006_details.append("Missing explicit 'lane_arrows' contract field across all 40 road_geometries (0/40)")
        add("REG-006", "WARN", "Mixed-lane floor arrows contract not yet populated (0/40)", reg006_details)
    else:
        add("REG-006", "PASS" if bad_mixed_arrows == 0 else "FAIL", f"Mixed-lane arrows validated ({explicit_arrow_scenarios}/40)", reg006_details)

    # REG-007: road_width_spec SSoT consistency across all 40 scenarios
    reg007_missing = [
        c for c in [f"S{i:02d}" for i in range(1, 41)]
        if "road_width_spec" not in (scenarios_map.get(c) or {}) and "road_width_spec" not in (road_geoms.get(c) or {})
    ]
    if reg007_missing:
        add(
            "REG-007",
            "FAIL",
            f"Missing unified road_width_spec SSoT in {len(reg007_missing)}/40 scenarios",
            [f"Missing road_width_spec: {', '.join(reg007_missing[:10])}{'...' if len(reg007_missing) > 10 else ''}"],
        )
    else:
        add("REG-007", "PASS", "All 40 scenarios provide unified road_width_spec SSoT")

    # REG-008: Crosswalk center islands & rigid obstacle collision
    reg008_errs: list[str] = []
    if metrics["crosswalk_center_island_count"] != 0:
        reg008_errs.append(f"crosswalk_center_island_count={metrics['crosswalk_center_island_count']}")
    if metrics["total_island_coll"] != 0:
        reg008_errs.append(f"static_island_collision_count={metrics['total_island_coll']}")
    add("REG-008", "PASS" if not reg008_errs else "FAIL", "Crosswalk center islands & rigid obstacle clearance", reg008_errs)

    # REG-009: Road-end >= 25m exclusion corridor & prop placement
    reg009_errs = (
        []
        if metrics["total_road_exit_block"] == 0
        else [f"building_blocking_road_exit_count={metrics['total_road_exit_block']}"]
    )
    add("REG-009", "PASS" if not reg009_errs else "FAIL", "Road-end >= 25m no-build corridor & unobstructed exits", reg009_errs)

    # REG-010: Zero 4-leg symmetrical parked cars & leg length >= 15m
    reg010_errs: list[str] = []
    if metrics["total_sym_4leg"] != 0:
        reg010_errs.append(f"symmetrical_four_leg_parked_car_count={metrics['total_sym_4leg']}")
    for code in STANDARD_ZERO_PARKED_LEG_CODES:
        b = (road_geoms.get(code) or {}).get("bounds") or {}
        span_x = float(b.get("maxX", 0)) - float(b.get("minX", 0))
        span_y = float(b.get("maxY", 0)) - float(b.get("minY", 0))
        if span_x < 30.0 or span_y < 30.0:
            reg010_errs.append(f"{code} junction span ({span_x:.1f}x{span_y:.1f}m) < 30m (legs < 15m)")
    add("REG-010", "PASS" if not reg010_errs else "FAIL", "Zero 4-leg symmetrical parked cars & junction leg reach >= 15m", reg010_errs)

    # REG-011: Traffic signal visor +Y facing oncoming & 3-5 aspects
    reg011_errs: list[str] = []
    if "TaiwanSignalsRig" not in sig_src and "CantileverSignal" not in sig_src:
        reg011_errs.append("TaiwanSignalsRig.tsx missing cantilever signal implementation")
    add("REG-011", "PASS" if not reg011_errs else "FAIL", "3-5 aspect horizontal cantilever signal & visor rig present", reg011_errs)

    # REG-012: Signal prohibition allowlist & unsignalized title/signal consistency
    reg012_errs: list[str] = []
    if metrics["parking_or_bridge_traffic_light_count"] != 0:
        reg012_errs.append(f"parking_or_bridge_traffic_light_count={metrics['parking_or_bridge_traffic_light_count']}")
    # Check unsignalized title scenarios that still declare flashing signals (note: S09/S29 say 無號誌 while carrying flashing_yellow_red)
    unsig_conflicts: list[str] = []
    for code, sc in scenarios_map.items():
        name = str(sc.get("name", ""))
        tw_sigs = (road_geoms.get(code) or {}).get("tw_signals") or []
        if "無號誌" in name and len(tw_sigs) > 0:
            unsig_conflicts.append(f"{code} title says '無號誌' but has tw_signals={[s.get('kind') for s in tw_sigs]}")
    if reg012_errs:
        add("REG-012", "FAIL", "Forbidden signals on parking/bridge/highway/farm", reg012_errs + unsig_conflicts)
    elif unsig_conflicts:
        add("REG-012", "WARN", "Signal blocklist clean, but unsignalized titles carry flashing_yellow_red", unsig_conflicts)
    else:
        add("REG-012", "PASS", "Signal blocklist and title/signal consistency verified")

    # REG-013: Liling Bridge (S02) layout
    reg013_errs: list[str] = []
    s02_g = road_geoms.get("S02") or {}
    if (s02_g.get("tw_signals") or []):
        reg013_errs.append("S02 Liling Bridge has traffic signals")
    if "LilingBridgeStructure" not in sr_src:
        reg013_errs.append("TaiwanStructuresRig.tsx missing LilingBridgeStructure")
    s02_lanes = s02_g.get("lanes") or []
    if len(s02_lanes) < 3:
        reg013_errs.append(f"S02 lane count={len(s02_lanes)} < 3 (expected 2 car + 1 white-line scooter)")
    add("REG-013", "PASS" if not reg013_errs else "FAIL", "S02 Liling Bridge 2 car + 1 white-line scooter lane", reg013_errs)

    # REG-014: Tunnel & ramp separation (S07 pure tunnel; independent right-merge white gore)
    reg014_errs: list[str] = []
    if metrics["total_short_tunnel"] != 0:
        reg014_errs.append(f"short_fake_tunnel_count={metrics['total_short_tunnel']}")
    if not metrics["highway_onramp_is_on_driver_right"]:
        reg014_errs.append("highway_onramp_is_on_driver_right=False")
    if not metrics["highway_gore_is_white"]:
        reg014_errs.append("highway_gore_is_white=False")
    s07_lanes = (road_geoms.get("S07") or {}).get("lanes") or []
    s07_ramps = [ln.get("id") for ln in s07_lanes if "ramp" in str(ln.get("id", "")).lower() or "ramp" in str(ln.get("kind", "")).lower()]
    if s07_ramps:
        reg014_errs.append(f"S07 still mixes tunnel portal with ramp lanes: {s07_ramps}")
    add("REG-014", "PASS" if not reg014_errs else "FAIL", "Tunnel/ramp separation, right-side merge & white gore", reg014_errs)

    # REG-015: Roundabout (S13) single ring & tangent entry
    reg015_errs: list[str] = []
    if metrics["double_roundabout_count"] != 0:
        reg015_errs.append(f"double_roundabout_count={metrics['double_roundabout_count']}")
    s13_tp = TRAJ_DIR / "S13.json"
    if s13_tp.exists():
        s13_t = load_json(s13_tp)
        frames = (s13_t.get("policies") or {}).get("ehmi_intent", {}).get("frames") or []
        island_r = 7.5
        max_radial_dot = 0.0
        for fr in frames:
            ego = next((e for e in fr.get("entities", []) if e.get("id") == "EGO"), None)
            if not ego:
                continue
            r = math.hypot(float(ego["x"]), float(ego["y"]))
            if island_r + 0.5 <= r <= island_r + 5.5 and float(ego.get("speed", 0.0)) > 1.5:
                rx, ry = float(ego["x"]) / r, float(ego["y"]) / r
                hx, hy = math.cos(float(ego["heading"])), math.sin(float(ego["heading"]))
                radial_inward = -(rx * hx + ry * hy)
                if radial_inward > max_radial_dot:
                    max_radial_dot = radial_inward
        if max_radial_dot > 0.72:  # > ~46 deg directly toward island center
            reg015_errs.append(f"S13 EGO radial-inward component {max_radial_dot:.2f} > 0.72 (non-tangent T-bone entry)")
    add("REG-015", "PASS" if not reg015_errs else "FAIL", "S13 single roundabout & tangent CCW entry", reg015_errs)

    # REG-016: Spiral parking (S33) 3D elevation >= 3.2m, car/scooter split & outer-wall mirrors
    reg016_errs: list[str] = []
    if metrics["spiral_parking_elevation_delta_m"] < 3.2:
        reg016_errs.append(f"spiral_parking_elevation_delta_m={metrics['spiral_parking_elevation_delta_m']:.2f}m < 3.20m")
    if not sp_src:
        reg016_errs.append("SpiralParkingStructure.tsx missing")
    s33_tp = TRAJ_DIR / "S33.json"
    s33_has_scooter = False
    if s33_tp.exists():
        s33_actors = load_json(s33_tp).get("actors") or []
        s33_has_scooter = any(a.get("type") == "scooter" for a in s33_actors)
    if s33_has_scooter and "scooter" not in sp_src.lower():
        reg016_errs.append("S33 mixes scooters on ramp without explicit car/scooter separation")
    add("REG-016", "PASS" if not reg016_errs else "WARN", f"S33 3D helical ramp (dz={metrics['spiral_parking_elevation_delta_m']:.2f}m)", reg016_errs)

    # REG-017: Underground garage ramp (S35) retaining walls, ceiling beam lights & flush gate
    reg017_notes: list[str] = []
    idx_ug = sr_src.find("UndergroundGarage")
    if idx_ug < 0:
        reg017_notes.append("TaiwanStructuresRig.tsx missing UndergroundGarage component")
    else:
        ug_block = sr_src[idx_ug : idx_ug + 9000].lower()
        if not any(k in ug_block for k in ("retaining", "sidewall", "retainingwall")):
            reg017_notes.append("UndergroundGarage missing solid side retaining walls")
        if not any(k in ug_block for k in ("ceiling", "fluorescent", "beamlight", "overheadbeam")):
            reg017_notes.append("UndergroundGarage missing overhead ceiling beams & mounted tube lights")
        if not any(k in ug_block for k in ("flushgate", "enclosedgate", "portalwall", "gateframe", "flush-portal-gate", "flushportalgate")):
            reg017_notes.append("UndergroundGarage entry gate not wall-flushed/enclosed (verify visually on sheet_05)")
    add("REG-017", "PASS" if not reg017_notes else "FAIL", "S35 underground retaining walls, ceiling beams & entry gate", reg017_notes)

    # REG-018: S40 ultra-narrow farm road 3.05m uniform, tree >= 0.6m, opponent_mode="non_yielding"
    reg018_errs: list[str] = []
    if metrics["s40_max_road_width_m"] > 3.25:
        reg018_errs.append(f"s40_max_road_width_m={metrics['s40_max_road_width_m']:.2f}m > 3.25m")
    if metrics["s40_has_passing_bay_bulge"]:
        reg018_errs.append("s40_has_passing_bay_bulge=True")
    s40_g = road_geoms.get("S40") or {}
    s40_poly = ensure_valid_polygon(s40_g.get("drivable_polygon", []), s40_g.get("drivable_holes") or [])
    for p in s40_g.get("static_props") or []:
        if p.get("type") == "tree":
            d_edge = s40_poly.distance(Point(float(p["x"]), float(p["y"])))
            if d_edge < 0.60 - 1e-3:
                reg018_errs.append(f"S40 tree {p.get('id')} distance to road edge={d_edge:.2f}m < 0.60m")
    s40_sc = scenarios_map.get("S40") or {}
    s40_tp = TRAJ_DIR / "S40.json"
    s40_t = load_json(s40_tp) if s40_tp.exists() else {}
    has_non_yielding = (
        s40_sc.get("opponent_mode") == "non_yielding"
        or s40_t.get("opponent_mode") == "non_yielding"
        or "non_yielding" in (s40_t.get("opponent_modes") or {})
        or any(
            isinstance(v, dict) and v.get("opponent_mode") == "non_yielding"
            for v in (s40_t.get("policies") or {}).values()
        )
    )
    if not has_non_yielding:
        reg018_errs.append("S40 missing opponent_mode: 'non_yielding' reverse-yield branch")
    else:
        ny_ehmi = ((s40_t.get("opponent_modes") or {}).get("non_yielding") or {}).get("ehmi_intent") or {}
        ny_frames = ny_ehmi.get("frames") or []
        ego_reversing = any(
            e.get("id") == "EGO" and (e.get("reverse") or float(e.get("speed", 0.0)) < -0.1)
            for fr in ny_frames
            for e in fr.get("entities", [])
        )
        if not ego_reversing:
            reg018_errs.append("S40 non_yielding branch EGO never enters reverse-yield breakout")
    add("REG-018", "PASS" if not reg018_errs else "FAIL", f"S40 3.05m farm road, tree clearance & non_yielding branch", reg018_errs)

    # REG-019: Complete lifecycle & exit despawn
    reg019_errs: list[str] = []
    if metrics["unfinished_mid_road_ego_count"] != 0:
        reg019_errs.append(f"unfinished_mid_road_ego_count={metrics['unfinished_mid_road_ego_count']}")
    if metrics["despawn_before_road_end_count"] != 0:
        reg019_errs.append(f"despawn_before_road_end_count={metrics['despawn_before_road_end_count']}")
    if metrics["total_trunc_err"] != 0:
        reg019_errs.append(f"truncated_mid_conflict_count={metrics['total_trunc_err']}")
    add("REG-019", "PASS" if not reg019_errs else "FAIL", "Full drive-to-exit despawn & zero mid-road truncation", reg019_errs)

    # REG-020: Rain streaks <= 0.24, ripples <= 0.18, headlight cones <= 0.14
    reg020_errs: list[str] = []
    # Check rainOpacity in WeatherClimateRig.tsx
    m_rain_block = re.search(r"const\s+rainOpacity\s*=([^;]+);", wc_src)
    if m_rain_block:
        rain_nums = [float(x) for x in re.findall(r"0\.\d+", m_rain_block.group(1))]
        if any(v > 0.24 + 1e-6 for v in rain_nums):
            reg020_errs.append(f"WeatherClimateRig rainOpacity values {rain_nums} exceed <= 0.24")
    # Check ripple opacity near SplashRipples / RingGeometry
    m_rip = re.search(r"SplashRipples[\s\S]{0,2500}?opacity=\{([^}]+)\}", wc_src)
    if m_rip:
        rip_nums = [float(x) for x in re.findall(r"0\.\d+", m_rip.group(1))]
        if any(v > 0.18 + 1e-6 for v in rip_nums):
            reg020_errs.append(f"WeatherClimateRig ripple opacity values {rip_nums} exceed <= 0.18")
    # Check headlight beam opacity in VehicleModels.tsx
    m_beam = re.search(r"baseBeamOpacity\s*=([^;]+);", vm_src)
    if m_beam:
        beam_nums = [float(x) for x in re.findall(r"0\.\d+", m_beam.group(1))]
        if any(v > 0.14 + 1e-6 for v in beam_nums):
            reg020_errs.append(f"VehicleModels baseBeamOpacity values {beam_nums} exceed <= 0.14")
    add("REG-020", "PASS" if not reg020_errs else "FAIL", "Rain <= 0.24, ripple <= 0.18 & headlight cone <= 0.14", reg020_errs)

    # REG-021: Weather & lighting decoupled from Dark UI; clear_dry never rains
    reg021_errs: list[str] = []
    for code, sc in scenarios_map.items():
        cp = sc.get("climate_profile") or {}
        if cp.get("weather") == "clear_dry" and float(cp.get("rain_intensity", 0.0)) > 0.0:
            reg021_errs.append(f"{code} weather=clear_dry has rain_intensity={cp.get('rain_intensity')} > 0")
    # Check WeatherClimateRig noon_harsh dark background tint / exposure decoupling
    if "bgTint: isDark ? '#0B0A10'" in wc_src:
        reg021_errs.append("WeatherClimateRig noon_harsh still uses dark obsidian '#0B0A10' sky/bg under Dark UI (not decoupled to daylight)")
    add("REG-021", "PASS" if not reg021_errs else "WARN", "Daylight/weather decoupling & clear_dry zero-rain check", reg021_errs)

    # REG-022: Layout zero-overflow & completion pill gap >= 14px (static guard; DOM verified in autoloop)
    reg022_notes: list[str] = []
    if "overflow-x-hidden" not in stage_src:
        reg022_notes.append("SimulationStage.tsx missing overflow-x-hidden")
    if 'data-testid="sim-complete-badge"' in stage_src:
        idx_b = stage_src.find('data-testid="sim-complete-badge"')
        snippet_b = stage_src[idx_b : idx_b + 350]
        if "mb-2" in snippet_b and "mb-4" not in snippet_b and "mb-[14px]" not in snippet_b and "mb-[16px]" not in snippet_b:
            reg022_notes.append("sim-complete-badge uses mb-2 (8px) < required >= 14px clearance above dock")
    add("REG-022", "PASS" if not reg022_notes else "FAIL", "Zero horizontal overflow & completion pill gap >= 14px", reg022_notes)

    # REG-023: Hover edge-flip, FSD clearance, Light asphalt #C2C8D2
    reg023_errs: list[str] = []
    if "#C2C8D2" not in tp_src.upper():
        reg023_errs.append("themePalette.ts missing Light Mode asphalt '#C2C8D2'")
    if "tooltipAnchor" not in stage_src:
        reg023_errs.append("SimulationStage.tsx missing edge-flipping tooltipAnchor")
    add("REG-023", "PASS" if not reg023_errs else "FAIL", "Hover default-off/edge-flip, FSD clearance & Light asphalt #C2C8D2", reg023_errs)

    # REG-024: Bilingual zero-CJK & telemetry SSoT (runtime verified in autoloop)
    reg024_errs = [] if metrics["cjk_violation_count"] == 0 else [f"cjk_violations={metrics['cjk_violation_count']}"]
    add("REG-024", "PASS" if not reg024_errs else "FAIL", f"EN zero-CJK ({metrics['cjk_violation_count']} violations) & telemetry SSoT", reg024_errs)

    # REG-025: Scenario deduplication & day/night market consolidation
    reg025_notes: list[str] = []
    bp_to_codes: dict[str, list[str]] = {}
    for code, sc in scenarios_map.items():
        bp = str((sc.get("road_blueprint") or {}).get("blueprint_id") or "")
        if bp:
            bp_to_codes.setdefault(bp, []).append(code)
    dup_bps = {bp: cs for bp, cs in bp_to_codes.items() if len(cs) > 1}
    if dup_bps:
        reg025_notes.append(f"Duplicate road blueprints sharing slots: {dup_bps}")
    market_codes = [c for c, sc in scenarios_map.items() if "market" in str((sc.get("road_blueprint") or {}).get("blueprint_id") or "")]
    if len(market_codes) >= 3:
        reg025_notes.append(f"Multiple market slots not yet time-of-day consolidated: {market_codes}")
    add("REG-025", "PASS" if not reg025_notes else "WARN", f"40-scenario deduplication ({len(bp_to_codes)} unique blueprints)", reg025_notes)

    # REG-026: 6 emergency & sudden-incident scenario classes with non-zero maneuver/yield events
    incident_map = {
        "crash_bypass": [c for c, sc in scenarios_map.items() if "crash" in str((sc.get("road_blueprint") or {}).get("blueprint_id") or "")],
        "workzone": [c for c, sc in scenarios_map.items() if "workzone" in str((sc.get("road_blueprint") or {}).get("blueprint_id") or "")],
        "dooring": [c for c, sc in scenarios_map.items() if "dooring_event" in (sc.get("tw_hazards") or [])],
        "ambulance_yield": [c for c, sc in scenarios_map.items() if "emergency" in str((sc.get("road_blueprint") or {}).get("blueprint_id") or "")],
        "rail_crossing": [c for c, sc in scenarios_map.items() if "rail_crossing" in (sc.get("tw_signals") or [])],
        "off_tracking": [c for c, sc in scenarios_map.items() if "off_tracking_blindspot" in (sc.get("tw_hazards") or [])],
    }
    reg026_errs: list[str] = []
    for label, codes in incident_map.items():
        if not codes:
            reg026_errs.append(f"Missing incident class '{label}'")
        else:
            # Verify trajectory has events and zero overlaps
            c0 = codes[0]
            res_c = next((r for r in results if r["code"] == c0), None)
            if not res_c or not res_c.get("passed"):
                reg026_errs.append(f"Incident class '{label}' ({c0}) failed physics pass")
    add(
        "REG-026",
        "PASS" if not reg026_errs else "FAIL",
        f"6 emergency/incident classes covered ({sum(1 for v in incident_map.values() if v)}/6)",
        reg026_errs,
    )

    # REG-027 (Self-Learned): S35 underground curved retaining walls must be continuous seamless BufferGeometry (zero box seam gaps)
    reg027_errs: list[str] = []
    if "buildCurvedRetainingWallGeometry" not in sr_src:
        reg027_errs.append("TaiwanStructuresRig.tsx missing seamless buildCurvedRetainingWallGeometry for S35")
    add("REG-027", "PASS" if not reg027_errs else "FAIL", "S35 continuous seamless curved retaining wall geometry", reg027_errs)

    # REG-028 (Self-Learned): Targeted --only autoloop captures never overwrite full 40-scenario reports/qa_all_40_dom.json
    autoloop_path = ROOT / "web" / "scripts" / "qa_all_40_autoloop.mjs"
    reg028_errs: list[str] = []
    if autoloop_path.exists():
        al_src = autoloop_path.read_text(encoding="utf-8")
        if "qa_targeted_dom.json" not in al_src:
            reg028_errs.append("qa_all_40_autoloop.mjs missing qa_targeted_dom.json separation for --only runs")
    else:
        reg028_errs.append("web/scripts/qa_all_40_autoloop.mjs missing")
    add("REG-028", "PASS" if not reg028_errs else "FAIL", "Autoloop --only writes qa_targeted_dom.json without clobbering full 40 report", reg028_errs)

    # REG-029 (Self-Learned): Symmetric arterial lane widths (S26 etc.) + crosswalk/yellow-box divider clipping + zero green crosswalk duplicate seam
    reg029_errs: list[str] = []
    s26_g = road_geoms.get("S26") or {}
    s26_lanes = s26_g.get("lanes") or []
    s26_ys = sorted(round(float(ln["centerline"][0][1]), 3) for ln in s26_lanes if ln.get("centerline"))
    if len(s26_ys) == 4:
        if abs(s26_ys[0] + s26_ys[3]) > 0.05 or abs(s26_ys[1] + s26_ys[2]) > 0.05:
            reg029_errs.append(f"S26 lanes asymmetric about center=0: ys={s26_ys}")
        widths = [round(float(ln.get("width", 0.0)), 2) for ln in s26_lanes]
        if len(set(widths)) > 1:
            reg029_errs.append(f"S26 lane widths non-uniform: {widths}")
    else:
        reg029_errs.append(f"S26 expected 4 symmetric lanes, got {len(s26_ys)}")
    if metrics["marking_overlaps_lane_divider_count"] != 0:
        reg029_errs.append(f"marking_overlaps_lane_divider_count={metrics['marking_overlaps_lane_divider_count']}")
    road_surf_src = (ROOT / "web" / "src" / "scene" / "RoadSurfaceMesh.tsx").read_text(encoding="utf-8") if (ROOT / "web" / "src" / "scene" / "RoadSurfaceMesh.tsx").exists() else ""
    if "green_crosswalk_refuge" not in road_surf_src or "redundant white CrosswalkMesh" not in road_surf_src:
        reg029_errs.append("RoadSurfaceMesh.tsx missing green_crosswalk_refuge duplicate-crosswalk filter")
    add("REG-029", "PASS" if not reg029_errs else "FAIL", "Symmetric arterial lanes, yellow-box/crosswalk clipping & zero green-crosswalk seam", reg029_errs)

    # REG-030 (Self-Learned): Zero slow_vehicle_lane/reversible_lane piercing stop/turn/crosswalk boxes + wet-curb noise damping
    reg030_errs: list[str] = list(metrics.get("reg030_errors") or [])
    ml_src = MARKINGS_LAYER_PATH.read_text(encoding="utf-8") if MARKINGS_LAYER_PATH.exists() else ""
    if "arrowOffsets" not in ml_src or "const pad = 2.0" not in ml_src:
        reg030_errs.append("TaiwanMarkingsLayer.tsx missing arrowOffsets >= 2.0m exclusion filter")
    if "asphaltNormalScale" not in road_surf_src or "surface.hasPuddles\n      ? 0.04" not in road_surf_src:
        reg030_errs.append("RoadSurfaceMesh.tsx missing heavy-rain asphaltNormalScale damping (<= 0.04)")
    add("REG-030", "PASS" if not reg030_errs else "FAIL", "Zero stray slow-lane/arrow piercing boxes & wet-curb speckle damped", reg030_errs)

    # REG-031 (Self-Learned): S16 8% hillside continuous slope grounding (abs(veh_y - road_y) < 0.05m for ALL cars & pedestrians)
    reg031_errs: list[str] = list(metrics.get("reg031_errors") or [])
    max_slope_err = float(metrics.get("s16_max_slope_grounding_err_m", 99.0))
    if max_slope_err >= 0.05:
        reg031_errs.append(f"S16 max slope grounding error={max_slope_err:.4f}m >= 0.05m")
    vru_path = ROOT / "web" / "src" / "scene" / "models" / "VruModels.tsx"
    vru_src = vru_path.read_text(encoding="utf-8") if vru_path.exists() else ""
    if "applySlopeElevationToGeometry" not in road_surf_src:
        reg031_errs.append("RoadSurfaceMesh.tsx missing applySlopeElevationToGeometry")
    if "getRoadElevationPhys" not in vm_src:
        reg031_errs.append("VehicleModels.tsx missing getRoadElevationPhys")
    if "getRoadElevationPhys" not in vru_src:
        reg031_errs.append("VruModels.tsx missing getRoadElevationPhys")
    add("REG-031", "PASS" if not reg031_errs else "FAIL", f"S16 8% slope grounding max_err={max_slope_err:.4f}m (< 0.05m)", reg031_errs)

    # REG-032 (Self-Learned): S33 spiral parking convex mirrors mounted upright on outer guardwall (1.65-1.80m, -10deg inward)
    reg032_errs: list[str] = []
    if "convex-mirror-upright-head" not in sp_src:
        reg032_errs.append("SpiralParkingStructure.tsx missing convex-mirror-upright-head upright mount")
    if "-Math.PI / 2 - (10 * Math.PI) / 180" not in sp_src:
        reg032_errs.append("SpiralParkingStructure.tsx missing -10 deg downward tilt rotation on convex mirror")
    if "z + 1.72" not in sp_src:
        reg032_errs.append("SpiralParkingStructure.tsx convex mirror mount height not in 1.65-1.80m band")
    add("REG-032", "PASS" if not reg032_errs else "FAIL", "S33 spiral parking convex mirrors upright on outer guardwall (-10deg)", reg032_errs)

    # REG-033 (Self-Learned): Highway 3.00m outer shoulder strictly on driver's RIGHT (-Y) & gantry post setback >= 0.80m
    reg033_errs: list[str] = list(metrics.get("reg033_errors") or [])
    gantry_clr = float(metrics.get("gantry_post_min_clearance_m", 0.0))
    if not metrics.get("highway_shoulder_is_on_right", False):
        reg033_errs.append("highway_shoulder_is_on_right=False")
    if gantry_clr < 0.80 - 1e-4:
        reg033_errs.append(f"gantry_post_min_clearance_m={gantry_clr:.3f}m < 0.80m")
    add("REG-033", "PASS" if not reg033_errs else "FAIL", f"Highway right 3.00m shoulder & gantry clearance={gantry_clr:.2f}m (>= 0.80m)", reg033_errs)

    # REG-034 (Self-Learned): S39 dual parking density (low 20-30% / high 75-85%, Shapely zero-collision) & right sidebar zero-clip
    reg034_errs: list[str] = list(metrics.get("reg034_errors") or [])
    if 'data-testid="s39-density-toggle"' not in stage_src:
        reg034_errs.append("SimulationStage.tsx missing s39-density-toggle")
    add("REG-034", "PASS" if not reg034_errs else "FAIL", "S39 dual parking density modes (low/high zero-collision) & sidebar safety", reg034_errs)

    # REG-035 (Self-Learned): S25 3-level crash severity (minor/moderate/severe, Shapely zero-collision) & bilingual EN zero-CJK
    reg035_errs: list[str] = list(metrics.get("reg035_errors") or [])
    if 'data-testid="s25-severity-toggle"' not in stage_src:
        reg035_errs.append("SimulationStage.tsx missing s25-severity-toggle")
    add("REG-035", "PASS" if not reg035_errs else "FAIL", "S25 3-level crash severity (minor/moderate/severe zero-collision)", reg035_errs)

    # REG-036 (Self-Learned): List row zero-overlap, stage headline line-height/zero-clip & HUD meter ruler right-edge clamping
    reg036_errs: list[str] = []
    hud_path = ROOT / "web" / "src" / "scene" / "SafeAreaHudOverlay.tsx"
    hud_src = hud_path.read_text(encoding="utf-8") if hud_path.exists() else ""
    idx_css_path = ROOT / "web" / "src" / "index.css"
    idx_css_src = idx_css_path.read_text(encoding="utf-8") if idx_css_path.exists() else ""
    sc_idx_path = ROOT / "web" / "src" / "components" / "ScenarioIndex.tsx"
    sc_idx_src = sc_idx_path.read_text(encoding="utf-8") if sc_idx_path.exists() else ""
    if "size.w - item.x - safeInset" not in hud_src or "safeRight" not in hud_src:
        reg036_errs.append("SafeAreaHudOverlay.tsx missing per-label right-edge clamp (size.w - item.x - safeInset)")
    if "line-height: 1.08" in idx_css_src:
        reg036_errs.append("index.css .font-display still has cramped line-height: 1.08 causing CJK title clipping")
    if "scroll-mt-16" not in stage_src:
        reg036_errs.append("SimulationStage.tsx missing scroll-mt-16 top-header safe offset")
    if "min-w-0 flex-1" not in sc_idx_src:
        reg036_errs.append("ScenarioIndex.tsx missing min-w-0 flex-1 row title anti-overlap guard")
    add("REG-036", "PASS" if not reg036_errs else "FAIL", "UI list anti-overlap, headline line-height & HUD ruler right-edge clamping", reg036_errs)

    # REG-037 (Self-Learned): Highway deduplication & Taiwan news-inspired scenarios (S14/S15/S20/S34) + right 3.00m shoulder & gantry >= 0.80m
    reg037_errs: list[str] = []
    req_hw_bps = {
        "S14": "ramp_metering_workzone_merge",
        "S15": "fengshan_exit_queue_spillback",
        "S20": "freeway_stop_and_go_jam",
        "S34": "freeway_crash_closure_diversion",
    }
    for hw_code, exp_bp in req_hw_bps.items():
        got_bp = str(((scenarios_map.get(hw_code) or {}).get("road_blueprint") or {}).get("blueprint_id") or "")
        if got_bp != exp_bp:
            reg037_errs.append(f"{hw_code} blueprint_id={got_bp!r} != expected {exp_bp!r}")
        sw_m = float(((road_geoms.get(hw_code) or {}).get("metadata") or {}).get("shoulder_width_m", 0.0))
        if abs(sw_m - 3.00) > 0.05:
            reg037_errs.append(f"{hw_code} rightmost shoulder_width_m={sw_m:.2f} != 3.00m")
    if not metrics.get("highway_shoulder_is_on_right", False) or float(metrics.get("gantry_post_min_clearance_m", 0.0)) < 0.80 - 1e-4:
        reg037_errs.append("Highway right shoulder or gantry clearance < 0.80m failed across S07/S14/S15/S20/S34")
    add("REG-037", "PASS" if not reg037_errs else "FAIL", "Highway S14/S15/S20/S34 dedup, 3.00m right shoulder & gantry setback", reg037_errs)

    # REG-038 (Self-Learned): 4 Highway dynamic subcategories & staggered brake-wave rhythm (zero rigid frozen convoys)
    reg038_errs: list[str] = list(metrics.get("reg038_errors") or [])
    req_subs = {"exit_queue_spillback", "crash_lane_closure", "stop_and_go_wave", "ramp_metering_merge"}
    found_subs = {
        str(sc.get("highway_subcategory"))
        for sc in scenarios_map.values()
        if sc.get("highway_subcategory")
    }
    missing_subs = sorted(req_subs - found_subs)
    if missing_subs:
        reg038_errs.append(f"Missing highway_subcategory coverage: {missing_subs}")
    if 'data-testid="highway-subcategory-bar"' not in sc_idx_src:
        reg038_errs.append("ScenarioIndex.tsx missing highway-subcategory-bar UI filter")
    add("REG-038", "PASS" if not reg038_errs else "FAIL", "4 highway dynamic subcategories & staggered multi-lane wave rhythm", reg038_errs)

    # REG-039 (Self-Learned): Floating circular TAD AI widget, 3-tier engine, serverless API route & zero hardcoded keys
    reg039_errs: list[str] = []
    ai_widget_path = ROOT / "web" / "src" / "components" / "TadAiWidget.tsx"
    ai_engine_path = ROOT / "web" / "src" / "utils" / "tadAiEngine.ts"
    ai_api_path = ROOT / "web" / "api" / "tad-ask.ts"
    vercel_json_path = ROOT / "web" / "vercel.json"
    for req_p in (ai_widget_path, ai_engine_path, ai_api_path, vercel_json_path):
        if not req_p.exists():
            reg039_errs.append(f"Missing required file: {req_p.relative_to(ROOT)}")
    if not reg039_errs:
        w_src = ai_widget_path.read_text(encoding="utf-8")
        e_src = ai_engine_path.read_text(encoding="utf-8")
        a_src = ai_api_path.read_text(encoding="utf-8")
        v_src = vercel_json_path.read_text(encoding="utf-8")
        for tok in ('data-testid="tad-ai-fab"', 'data-testid="tad-ai-panel"', 'data-testid="ai-jump-btn"', 'data-testid="ai-unmapped-badge"'):
            if tok not in w_src:
                reg039_errs.append(f"TadAiWidget.tsx missing {tok}")
        if "tad_unmapped_questions" not in e_src:
            reg039_errs.append("tadAiEngine.ts missing tad_unmapped_questions persistence")
        if "process.env.GEMINI_API_KEY" not in a_src or "TAD_UNMAPPED_QUESTIONS" not in a_src:
            reg039_errs.append("web/api/tad-ask.ts missing process.env key lookup or unmapped question logging")
        if "api/" not in v_src:
            reg039_errs.append("web/vercel.json SPA rewrite does not exclude api/ serverless routes")
        # Scan web/src and web/api for hardcoded secret key prefixes
        key_pat = re.compile(r"(AIza[0-9A-Za-z_\-]{25,}|sk-[0-9A-Za-z]{20,})")
        for scan_root in (ROOT / "web" / "src", ROOT / "web" / "api"):
            if scan_root.exists():
                for fp in scan_root.rglob("*.ts*"):
                    txt = fp.read_text(encoding="utf-8", errors="ignore")
                    if key_pat.search(txt):
                        reg039_errs.append(f"Hardcoded API key detected in {fp.relative_to(ROOT)}")
    add("REG-039", "PASS" if not reg039_errs else "FAIL", "Circular TAD AI widget, 3-tier engine, /api/tad-ask & zero hardcoded keys", reg039_errs)

    # REG-040 (Self-Learned): 5-axis scenario parameter matrix (without exceeding 40 core scenarios)
    reg040_errs: list[str] = []
    for tok in (
        'data-testid="param-matrix-section"',
        'data-testid="weather-override-toggle"',
        'data-testid="rail-market-period-toggle"',
        'data-testid="s25-severity-toggle"',
        'data-testid="s39-density-toggle"',
        'data-testid="rail-opponent-toggle"',
        'data-testid="workzone-scale-toggle"',
    ):
        if tok not in stage_src:
            reg040_errs.append(f"SimulationStage.tsx missing {tok}")
    add("REG-040", "PASS" if not reg040_errs else "FAIL", "5-axis live scenario parameter matrix maintaining 40 core scenarios", reg040_errs)

    # REG-043 (Self-Learned): Genuine 3D parameter-driven scene/trajectory updates (S34/S20/S24/S36/alleys/S40),
    # InstancedMesh count keys & IBL refresh, and strict center=0 symmetric two-way arterial widths (< 0.02m error)
    reg043_errs: list[str] = list(metrics.get("reg043_errors") or [])
    sp_props_path = ROOT / "web" / "src" / "scene" / "models" / "StreetPropsInstanced.tsx"
    if sp_props_path.exists():
        sp_props_src = sp_props_path.read_text(encoding="utf-8")
        for tok in ('key={`jb-body-${count}`}', 'key={`bar-board-${barricades.length}`}', 'CrashHazardLightsInstanced', 'WarningTrianglesInstanced'):
            if tok not in sp_props_src:
                reg043_errs.append(f"StreetPropsInstanced.tsx missing {tok}")
    if 'key={`env-${climate.time_of_day}-${climate.weather}-${theme}`}' not in wc_src:
        reg043_errs.append("WeatherClimateRig.tsx <Environment> missing dynamic climate key")
    if 'sceneVariantKey' not in stage_src:
        reg043_errs.append("SimulationStage.tsx missing sceneVariantKey clean-reset binding")
    add(
        "REG-043",
        "PASS" if not reg043_errs else "FAIL",
        "Real 3D param-driven variants (S34/S20/S24/S36/alleys/S40), InstancedMesh buffer keys & center=0 road symmetry",
        reg043_errs,
    )

    # REG-044 (Self-Learned): Full UI glossary KB with fuzzy Chinese matching, default-collapsed Colab settings,
    # zero horizontal clipping guards, and valid 4-cell Colab GPU Server Notebook returning unified schema
    reg044_errs: list[str] = []
    kb_path = ROOT / "web" / "src" / "data" / "siteKnowledgeBase.ts"
    nb_path = ROOT / "sim_colab" / "TAD_AI_Colab_GPU_Server.ipynb"
    if not kb_path.exists():
        reg044_errs.append("Missing web/src/data/siteKnowledgeBase.ts")
    else:
        kb_src = kb_path.read_text(encoding="utf-8")
        for tok in (
            "kb-signal-sensitivity",
            "kb-kpi-metrics",
            "kb-policies-4",
            "kb-obb-blindspot-cbf",
            "kb-camera-shortcuts",
            "kb-layers-matrix-theme",
            "kb-opendata-colab",
            "kb-engineering-physics",
            "kb-tad-regulation",
            "normalizeQuery",
            "cjkBigramHits",
            "訊號靈敏度",
            "偵測率",
            "誤讀率",
            "eHMI 覆寫",
            "控制障礙函數",
        ):
            if tok not in kb_src:
                reg044_errs.append(f"siteKnowledgeBase.ts missing {tok}")
    if ai_widget_path.exists():
        w_src_44 = ai_widget_path.read_text(encoding="utf-8")
        for tok in (
            "useState(false)",
            "ai-colab-advanced-notice",
            "overflow-x-hidden",
            "[overflow-wrap:anywhere]",
            "sanitizeBackendActions",
            "suggested_actions",
        ):
            if tok not in w_src_44:
                reg044_errs.append(f"TadAiWidget.tsx missing REG-044 guard {tok}")
    if ai_api_path.exists():
        a_src_44 = ai_api_path.read_text(encoding="utf-8")
        if "suggested_actions" not in a_src_44 or "validateHttpsEndpoint" not in a_src_44:
            reg044_errs.append("web/api/tad-ask.ts missing suggested_actions pass-through or HTTPS validator")
    if not nb_path.exists():
        reg044_errs.append("Missing sim_colab/TAD_AI_Colab_GPU_Server.ipynb")
    else:
        try:
            nb_raw = nb_path.read_text(encoding="utf-8")
            nb_obj = json.loads(nb_raw)
            code_cells = [c for c in nb_obj.get("cells", []) if c.get("cell_type") == "code"]
            if len(code_cells) < 4:
                reg044_errs.append(f"TAD_AI_Colab_GPU_Server.ipynb expected >= 4 code cells, got {len(code_cells)}")
            nb_joined = "\n".join("".join(c.get("source") or []) for c in code_cells)
            for tok in ("COLAB_AI_TOKEN", "suggested_actions", "'mode': 'colab_gpu'", "cloudflared", "Qwen2.5"):
                if tok not in nb_joined:
                    reg044_errs.append(f"TAD_AI_Colab_GPU_Server.ipynb missing {tok}")
            secret_pat = re.compile(r"(AIza[0-9A-Za-z_\-]{25,}|sk-[0-9A-Za-z]{20,}|hf_[0-9A-Za-z]{20,})")
            if secret_pat.search(nb_raw):
                reg044_errs.append("Hardcoded token/API key detected in TAD_AI_Colab_GPU_Server.ipynb")
        except Exception as exc:
            reg044_errs.append(f"Invalid JSON in TAD_AI_Colab_GPU_Server.ipynb: {exc}")
    add(
        "REG-044",
        "PASS" if not reg044_errs else "FAIL",
        "Full UI glossary KB with fuzzy matching, default-collapsed Colab settings, zero-clip drawer & Colab GPU Notebook",
        reg044_errs,
    )

    # REG-045 (Self-Learned): Inference-first AI reasoning, fishing-trap correction, NL numeric+semantic parser
    # with compound 1-click auto-apply, and zero canned reply badges
    reg045_errs: list[str] = []
    ai_parser_path = ROOT / "web" / "src" / "utils" / "tadAiParser.ts"
    if not ai_parser_path.exists():
        reg045_errs.append("Missing web/src/utils/tadAiParser.ts")
    else:
        p_src = ai_parser_path.read_text(encoding="utf-8")
        for tok in ("parseNaturalLanguageParams", "buildCompoundPresetAction", "invalidCodes", "detectRateRaw", "misreadRateRaw", "autoSlowMo", "pauseForFrameStep"):
            if tok not in p_src:
                reg045_errs.append(f"tadAiParser.ts missing {tok}")
    if ai_engine_path.exists():
        e_src_45 = ai_engine_path.read_text(encoding="utf-8")
        for tok in ("evaluateFishingTrap", "evaluateSignalReasoning", "parseNaturalLanguageParams"):
            if tok not in e_src_45:
                reg045_errs.append(f"tadAiEngine.ts missing {tok}")
    if ai_widget_path.exists():
        w_src_45 = ai_widget_path.read_text(encoding="utf-8")
        if "badgeLabel(" in w_src_45:
            reg045_errs.append("TadAiWidget.tsx still renders canned badgeLabel prefix")
    add(
        "REG-045",
        "PASS" if not reg045_errs else "FAIL",
        "Inference-first AI reasoning, fishing-trap correction, NL compound auto-apply & zero canned badges",
        reg045_errs,
    )

    # REG-046 (Self-Learned): Verifiable Colab GPU bridge (health metadata, history+activeContext forwarding,
    # explicit fallback_reason, CORS, frontend diagnostics & local smoke-test script)
    reg046_errs: list[str] = []
    smoke_script_path = ROOT / "scripts" / "test_colab_gpu_endpoint.py"
    if not smoke_script_path.exists():
        reg046_errs.append("Missing scripts/test_colab_gpu_endpoint.py")
    if nb_path.exists():
        nb_txt = nb_path.read_text(encoding="utf-8")
        for tok in ("quantization", "kb_version", "CORSMiddleware", "activeContext", "history", "tokens_generated", "parse_structured_llm_output"):
            if tok not in nb_txt:
                reg046_errs.append(f"TAD_AI_Colab_GPU_Server.ipynb missing REG-046 token {tok}")
    if ai_api_path.exists():
        api_txt = ai_api_path.read_text(encoding="utf-8")
        for tok in ("fallback_reason", "schema_mismatch", "activeContext", "history", "COLAB_TIMEOUT_MS", "kb_version"):
            if tok not in api_txt:
                reg046_errs.append(f"web/api/tad-ask.ts missing REG-046 token {tok}")
    if ai_widget_path.exists():
        w_txt = ai_widget_path.read_text(encoding="utf-8")
        for tok in ("ai-diagnostics-box", "ai-fallback-reason", "activeContext", "history", "ai-reasoning-details"):
            if tok not in w_txt:
                reg046_errs.append(f"TadAiWidget.tsx missing REG-046 token {tok}")
    add(
        "REG-046",
        "PASS" if not reg046_errs else "FAIL",
        "Verifiable Colab GPU bridge, context forwarding, explicit fallback_reason & smoke script",
        reg046_errs,
    )

    return checks


def main() -> int:
    dim_path = WEB_DIM_PATH if WEB_DIM_PATH.exists() else CONSTANTS_DIM_PATH
    if not dim_path.exists():
        print(f"ERROR: dimensions.json not found at {WEB_DIM_PATH} or {CONSTANTS_DIM_PATH}")
        return 1
    if not ROAD_GEOM_PATH.exists():
        print(f"ERROR: road_geometries.json not found at {ROAD_GEOM_PATH}")
        return 1

    dims = load_json(dim_path)
    dim_sync_ok = True
    if CONSTANTS_DIM_PATH.exists() and WEB_DIM_PATH.exists():
        const_dims = load_json(CONSTANTS_DIM_PATH)
        if const_dims != dims:
            dim_sync_ok = False
            print("ERROR: constants/dimensions.json differs from web/public/data/dimensions.json")

    metric_errors = check_metric_ratios(dims)
    metric_ratio_valid = len(metric_errors) == 0 and dim_sync_ok

    road_geoms = load_json(ROAD_GEOM_PATH)

    scenarios_map: dict[str, dict[str, Any]] = {}
    sc_full_raw: Any = None
    if SCENARIOS_PATH.exists():
        sc_full_raw = load_json(SCENARIOS_PATH)
        sc_list = sc_full_raw.get("scenarios", sc_full_raw) if isinstance(sc_full_raw, dict) else sc_full_raw
        if isinstance(sc_list, list):
            for item in sc_list:
                if isinstance(item, dict) and "code" in item:
                    scenarios_map[item["code"]] = item

    # Data hygiene: scenarios_index.json < 80 KB & *_en CJK checks
    hygiene_errors: list[str] = []
    index_bytes = -1
    sc_index_raw: Any = None
    if SCENARIOS_INDEX_PATH.exists():
        index_bytes = SCENARIOS_INDEX_PATH.stat().st_size
        if index_bytes >= INDEX_MAX_BYTES:
            hygiene_errors.append(
                f"scenarios_index.json too large: {index_bytes} bytes ({index_bytes/1024:.2f} KB >= 80 KB)"
            )
        sc_index_raw = load_json(SCENARIOS_INDEX_PATH)
        # Fill scenarios_map from index if scenarios_40 lacked anything
        idx_list = sc_index_raw.get("scenarios", sc_index_raw) if isinstance(sc_index_raw, dict) else sc_index_raw
        if isinstance(idx_list, list):
            for item in idx_list:
                if isinstance(item, dict) and "code" in item and item["code"] not in scenarios_map:
                    scenarios_map[item["code"]] = item
    else:
        hygiene_errors.append(f"scenarios_index.json missing at {SCENARIOS_INDEX_PATH}")

    total_en_fields = 0
    cjk_en_violations: list[str] = []
    for label, payload in [
        ("scenarios_40.json", sc_full_raw),
        ("scenarios_index.json", sc_index_raw),
        ("road_geometries.json", road_geoms),
    ]:
        if payload is not None:
            cnt, viols = scan_en_fields_for_cjk(payload, label)
            total_en_fields += cnt
            cjk_en_violations.extend(viols)
            if cnt == 0:
                hygiene_errors.append(f"{label} contains zero *_en bilingual fields")

    if SAMPLE_RESULTS_PATH.exists():
        sr_raw = load_json(SAMPLE_RESULTS_PATH)
        cnt, viols = scan_en_fields_for_cjk(sr_raw, "sample_results.json")
        total_en_fields += cnt
        cjk_en_violations.extend(viols)
        if cnt == 0:
            hygiene_errors.append("sample_results.json contains zero *_en bilingual fields")
    else:
        hygiene_errors.append(f"sample_results.json missing at {SAMPLE_RESULTS_PATH}")

    print("=" * 128)
    print("TAIWAN TAD 40-SCENARIO METRIC PHYSICS, CLEARANCE, OCCLUSION & UNIQUENESS HARD-GATE AUDIT")
    print("=" * 128)
    print(
        f"{'CODE':<5} | {'STAT':<4} | {'OV':>2} | {'OR':>2} | {'OC':>2} | {'CL':>2} | "
        f"{'VV_M':>5} | {'VR_M':>5} | {'EXC':<5} | {'BUF':<3} | {'WEATHER':<14} | {'BLUEPRINT_ID'}"
    )
    print("-" * 128)

    results: list[dict[str, Any]] = []
    total_overlaps = 0
    total_off_road = 0
    total_occl_err = 0
    total_round_err = 0
    total_clr_err = 0
    total_trunc_err = 0
    total_ebike_err = 0
    total_tw_rule_err = 0
    total_sym_4leg = 0
    total_wrong_way = 0
    total_island_coll = 0
    total_road_exit_block = 0
    total_marking_err = 0
    total_short_tunnel = 0
    unfinished_mid_road_ego_count = 0
    despawn_before_road_end_count = 0
    tw_motorcycle_markings_scenarios = 0
    visual_noise_scenarios = 0
    seen_tw_markings: set[str] = set()
    seen_tw_signals: set[str] = set()
    seen_tw_hazards: set[str] = set()
    seen_visual_noise: set[str] = set()
    double_roundabout_count = 0
    road_buffered_count = 0
    s11_traj: dict[str, Any] | None = None
    s11_res: dict[str, Any] | None = None
    s31_traj: dict[str, Any] | None = None

    fingerprints: set[str] = set()
    missing_fp_codes: list[str] = []
    blueprint_ids: set[str] = set()
    geom_hashes: set[str] = set()
    actor_vectors: set[tuple[tuple[str, int], ...]] = set()
    climate_combos: set[tuple[str, str]] = set()
    weathers_seen: set[str] = set()
    tods_seen: set[str] = set()
    traj_en_count = 0

    for idx in range(1, 41):
        code = f"S{idx:02d}"
        traj_path = TRAJ_DIR / f"{code}.json"
        sc_meta = scenarios_map.get(code)

        if sc_meta:
            fp = sc_meta.get("fingerprint")
            if isinstance(fp, str) and fp.strip():
                fingerprints.add(fp.strip())
            else:
                missing_fp_codes.append(code)

            cp = sc_meta.get("climate_profile") or {}
            w = str(cp.get("weather", ""))
            t = str(cp.get("time_of_day", ""))
            if w and t:
                climate_combos.add((t, w))
            if w in WEATHER_RANGE_M:
                weathers_seen.add(w)
            if t in VALID_TIMES_OF_DAY:
                tods_seen.add(t)

            bp = (sc_meta.get("road_blueprint") or {}).get("blueprint_id")
            if bp:
                blueprint_ids.add(str(bp))
        else:
            missing_fp_codes.append(code)

        if code not in road_geoms or not traj_path.exists():
            res = {
                "code": code,
                "passed": False,
                "overlaps": -1,
                "off_road": -1,
                "occl_err": -1,
                "round_err": -1,
                "clr_err": -1,
                "trunc_err": -1,
                "ebike_err": -1,
                "has_scooter_marking": False,
                "has_visual_noise": False,
                "min_clearance_m": 0.0,
                "min_veh_veh_m": None,
                "min_veh_vru_m": None,
                "is_tight_corridor": False,
                "exception_triggered": False,
                "exception_reasons": [],
                "exception_max_speed_mps": 0.0,
                "road_buffered_ok": False,
                "is_double_roundabout": False,
                "weather": "-",
                "tod": "-",
                "blueprint_id": "-",
                "failures": [
                    f"({code}, -, -, missing_data, geom={code in road_geoms}, traj={traj_path.exists()})"
                ],
            }
        else:
            geom = road_geoms[code]
            geom_hashes.add(geometry_signature(geom))
            meta_bp = (geom.get("metadata") or {}).get("blueprint_id")
            if meta_bp:
                blueprint_ids.add(str(meta_bp))

            traj = load_json(traj_path)
            t_en, t_viols = scan_en_fields_for_cjk(traj, f"trajectories/{code}.json")
            traj_en_count += t_en
            cjk_en_violations.extend(t_viols)

            vec = tuple(sorted(Counter(str(a.get("type", "")) for a in traj.get("actors", [])).items()))
            actor_vectors.add(vec)

            res = verify_scenario(code, geom, traj, dims, sc_meta)
            if code == "S11":
                s11_traj = traj
                s11_res = res
            if code == "S31":
                s31_traj = traj

        results.append(res)
        if res["overlaps"] > 0:
            total_overlaps += res["overlaps"]
        if res["off_road"] > 0:
            total_off_road += res["off_road"]
        if res["occl_err"] > 0:
            total_occl_err += res["occl_err"]
        if res["round_err"] > 0:
            total_round_err += res["round_err"]
        if res["clr_err"] > 0:
            total_clr_err += res["clr_err"]
        if res.get("trunc_err", 0) > 0:
            total_trunc_err += res["trunc_err"]
        if res.get("ebike_err", 0) > 0:
            total_ebike_err += res["ebike_err"]
        if res.get("tw_rule_err", 0) > 0:
            total_tw_rule_err += res["tw_rule_err"]
        total_sym_4leg += int(res.get("sym_4leg_parked", 0))
        total_wrong_way += int(res.get("wrong_way_intrusions", 0))
        total_island_coll += int(res.get("static_island_collisions", 0))
        total_road_exit_block += int(res.get("road_exit_block", 0))
        total_marking_err += int(res.get("marking_align_err", 0))
        total_short_tunnel += int(res.get("short_fake_tunnel", 0))
        unfinished_mid_road_ego_count += int(res.get("unfinished_mid_road_ego", 0))
        despawn_before_road_end_count += int(res.get("despawn_before_road_end", 0))
        seen_tw_markings.update(res.get("tw_m_kinds") or ())
        seen_tw_signals.update(res.get("tw_s_kinds") or ())
        seen_tw_hazards.update(res.get("tw_h_kinds") or ())
        seen_visual_noise.update(res.get("vn_kinds") or ())
        if res.get("has_scooter_marking"):
            tw_motorcycle_markings_scenarios += 1
        if res.get("has_visual_noise"):
            visual_noise_scenarios += 1
        if res["is_double_roundabout"]:
            double_roundabout_count += 1
        if res["road_buffered_ok"]:
            road_buffered_count += 1

        status = "PASS" if res["passed"] else "FAIL"
        vv_str = f"{res['min_veh_veh_m']:.2f}" if res["min_veh_veh_m"] is not None else "  -  "
        vr_str = f"{res['min_veh_vru_m']:.2f}" if res["min_veh_vru_m"] is not None else "  -  "
        exc_str = "TIGHT" if res["exception_triggered"] else "-"
        buf_str = "OK" if res["road_buffered_ok"] else "NO"
        print(
            f"{code:<5} | {status:<4} | {res['overlaps']:>2} | {res['off_road']:>2} | "
            f"{res['occl_err']:>2} | {res['clr_err']:>2} | {vv_str:>5} | {vr_str:>5} | "
            f"{exc_str:<5} | {buf_str:<3} | {res['weather']:<14} | {res['blueprint_id']}"
        )

    if traj_en_count == 0:
        hygiene_errors.append("trajectories/S01..S40.json contain zero *_en bilingual fields")

    # S11 Skewed Offset verification
    s11_errors: list[str] = []
    if "S11" in road_geoms and s11_traj is not None and s11_res is not None:
        s11_errors = check_s11_skewed_offset(
            road_geoms["S11"],
            s11_traj,
            scenarios_map.get("S11"),
            s11_res["overlaps"],
            s11_res["off_road"],
        )
    else:
        s11_errors.append("S11 geometry or trajectory missing")
    skewed_ok = len(s11_errors) == 0

    # S31 Peak Wet Market verification
    s31_summary: dict[str, int] = {}
    s31_errors: list[str] = []
    if "S31" in road_geoms and s31_traj is not None:
        s31_summary, s31_errors = check_s31_peak_market(road_geoms["S31"], s31_traj)
    else:
        s31_errors.append("S31 geometry or trajectory missing")
    s31_ok = len(s31_errors) == 0

    # Uniqueness gate
    uniqueness_errors: list[str] = []
    unique_fp_count = len(fingerprints)
    unique_bp_count = len(blueprint_ids)
    unique_geom_hash_count = len(geom_hashes)
    unique_road_geometries = min(unique_bp_count, unique_geom_hash_count) if unique_bp_count > 0 else unique_geom_hash_count
    unique_actor_vectors = len(actor_vectors)
    unique_climate_combos = len(climate_combos)

    if missing_fp_codes:
        uniqueness_errors.append(f"Missing fingerprint on scenarios: {missing_fp_codes[:10]}")
    if unique_fp_count != 40:
        uniqueness_errors.append(f"unique_fingerprints={unique_fp_count} != 40")
    if unique_bp_count < 16:
        uniqueness_errors.append(f"unique_blueprint_ids={unique_bp_count} < 16")
    if unique_geom_hash_count < 16:
        uniqueness_errors.append(f"unique_geometry_hashes={unique_geom_hash_count} < 16")
    if unique_actor_vectors < 32:
        uniqueness_errors.append(f"unique_actor_count_vectors={unique_actor_vectors} < 32")
    if unique_climate_combos < 10:
        uniqueness_errors.append(f"unique_climate_combinations={unique_climate_combos} < 10")
    missing_weathers = sorted(set(WEATHER_RANGE_M.keys()) - weathers_seen)
    if missing_weathers:
        uniqueness_errors.append(f"Missing weather coverage: {missing_weathers}")
    if len(tods_seen) < 5:
        uniqueness_errors.append(f"time_of_day coverage={len(tods_seen)} < 5 ({sorted(tods_seen)})")

    uniqueness_ok = len(uniqueness_errors) == 0
    hygiene_ok = len(hygiene_errors) == 0 and len(cjk_en_violations) == 0 and total_round_err == 0

    pass_count = sum(1 for r in results if r["passed"])
    if not skewed_ok and s11_res and s11_res["passed"]:
        s11_res["passed"] = False
        pass_count -= 1
    if not s31_ok:
        for r in results:
            if r["code"] == "S31" and r["passed"]:
                r["passed"] = False
                pass_count -= 1

    general_vv = [r["min_veh_veh_m"] for r in results if not r["exception_triggered"] and r["min_veh_veh_m"] is not None]
    general_vr = [r["min_veh_vru_m"] for r in results if not r["exception_triggered"] and r["min_veh_vru_m"] is not None]
    all_vv = [r["min_veh_veh_m"] for r in results if r["min_veh_veh_m"] is not None]
    all_vr = [r["min_veh_vru_m"] for r in results if r["min_veh_vru_m"] is not None]
    tight_exc_list = [r for r in results if r["exception_triggered"]]

    s31_gzip_bytes = len(gzip.compress((TRAJ_DIR / "S31.json").read_bytes())) if (TRAJ_DIR / "S31.json").exists() else -1
    s31_gzip_ok = 0 < s31_gzip_bytes < S31_MAX_GZIP_BYTES
    missing_tw_markings = sorted(REQUIRED_TW_MARKINGS - seen_tw_markings)
    missing_tw_signals = sorted(REQUIRED_TW_SIGNALS - seen_tw_signals)
    missing_tw_hazards = sorted(REQUIRED_TW_HAZARDS - seen_tw_hazards)
    missing_visual_noise = sorted(REQUIRED_VISUAL_NOISE - seen_visual_noise)
    tw_extended_rules_covered = (
        len(missing_tw_markings) == 0
        and len(missing_tw_signals) == 0
        and len(missing_tw_hazards) == 0
        and len(missing_visual_noise) == 0
        and total_tw_rule_err == 0
    )

    # Verify P2/P3 architectural guards & Hard Gates
    parking_or_bridge_traffic_light_count = 0
    crosswalk_center_island_count = 0
    marking_overlaps_lane_divider_count = 0
    s40_has_passing_bay_bulge = False
    s40_max_road_width_m = 0.0
    spiral_parking_elevation_delta_m = 0.0
    highway_onramp_is_on_driver_right = True
    highway_shoulder_is_on_right = True
    gantry_post_min_clearance_m = float("inf")
    s16_max_slope_grounding_err_m = 0.0
    reg030_errors: list[str] = []
    reg031_errors: list[str] = []
    reg033_errors: list[str] = []
    reg034_errors: list[str] = []
    reg035_errors: list[str] = []
    reg038_errors: list[str] = []
    reg043_errors: list[str] = []
    highway_gore_is_white = False
    tunnel_pillar_road_clipping_count = 0
    overhaul_errors: list[str] = []

    # Measure S33 spiral parking vertical elevation delta directly from generated trajectory frames
    s33_traj_path = TRAJ_DIR / "S33.json"
    if s33_traj_path.exists():
        s33_t = load_json(s33_traj_path)
        ego_deltas: list[float] = []
        for pol in POLICIES:
            p_frames = (s33_t.get("policies") or {}).get(pol, {}).get("frames") or []
            ego_zs = [
                float(e["z"])
                for fr in p_frames
                for e in fr.get("entities", [])
                if e.get("id") == "EGO" and "z" in e
            ]
            if ego_zs:
                ego_deltas.append(max(ego_zs) - min(ego_zs))
        if ego_deltas:
            spiral_parking_elevation_delta_m = min(ego_deltas)
    if spiral_parking_elevation_delta_m < 3.2:
        overhaul_errors.append(
            f"S33 spiral_parking_elevation_delta_m={spiral_parking_elevation_delta_m:.2f}m < 3.20m"
        )

    for code in [f"S{i:02d}" for i in range(1, 41)]:
        g = road_geoms.get(code)
        if not g:
            continue
        sc_m = scenarios_map.get(code) or {}
        bp = str(((sc_m.get("road_blueprint") or {}).get("blueprint_id")) or ((g.get("metadata") or {}).get("blueprint_id")) or "")
        rc = str((sc_m.get("road_blueprint") or {}).get("road_class") or "")

        # Gate 1: Zero traffic lights on parking lots/garages/ramps, bridges, freeways, or rural farm roads
        strict_no_sig_classes = {
            "spiral_parking_ramp", "surface_parking_lot", "underground_garage",
            "river_bridge", "freeway", "expressway", "rural_ultra_narrow_farm",
        }
        if bp in trs.SIGNAL_FORBIDDEN_BLUEPRINTS or rc in strict_no_sig_classes:
            tw_sigs = g.get("tw_signals") or []
            if len(tw_sigs) > 0:
                parking_or_bridge_traffic_light_count += len(tw_sigs)
                overhaul_errors.append(f"{code} ({bp}/{rc}) has {len(tw_sigs)} forbidden tw_signals")

        # Gate 2: Zero crosswalk center islands across all 40 scenarios
        for m in g.get("tw_markings") or []:
            if m.get("kind") == "green_crosswalk_refuge" and m.get("refuge_island") is not None:
                crosswalk_center_island_count += 1
                overhaul_errors.append(f"{code} has forbidden crosswalk center refuge_island")

        # Gate 3: Zero lane divider / double-yellow / solid line penetrating any crosswalk, scooter stop box, or two-stage turn box
        excl_polys = trs.build_marking_exclusion_polygons(
            g.get("crosswalks") or [],
            g.get("tw_markings") or [],
            pad=-0.06,  # Interior check (6cm inset so flush stop-line boundaries never false-trigger)
        )
        if excl_polys:
            excl_union = unary_union(excl_polys)
            for mk in g.get("markings") or []:
                if mk.get("kind") not in ("solid", "double_yellow", "dashed"):
                    continue
                pts = mk.get("points") or []
                if len(pts) < 2:
                    continue
                line = LineString([(float(p[0]), float(p[1])) for p in pts])
                inter = line.intersection(excl_union)
                if not inter.is_empty and inter.length > 0.05:
                    marking_overlaps_lane_divider_count += 1
                    overhaul_errors.append(
                        f"{code} {mk.get('kind')} marking overlaps crosswalk/stop-box/turn-box by {inter.length:.2f}m"
                    )
            # REG-030: Check slow_vehicle_lane & reversible_lane polylines do NOT pierce stop/turn/crosswalk/yellow boxes
            for twm in g.get("tw_markings") or []:
                if twm.get("kind") not in ("slow_vehicle_lane", "reversible_lane"):
                    continue
                for key in ("points", "line"):
                    pts = twm.get(key) or []
                    if len(pts) < 2:
                        continue
                    line = LineString([(float(p[0]), float(p[1])) for p in pts])
                    inter = line.intersection(excl_union)
                    if not inter.is_empty and inter.length > 0.05:
                        reg030_errors.append(
                            f"{code} {twm.get('kind')} ({twm.get('id')}) pierces box/crosswalk by {inter.length:.2f}m"
                        )

        # Gate 4: S40 narrow farm road strictly uniform <= 3.25m (3.05m end-to-end, ZERO passing-bay bulge)
        if code == "S40":
            d_poly = ensure_valid_polygon(g.get("drivable_polygon", []), g.get("drivable_holes") or [])
            for sx in range(-30, 31, 2):
                slice_line = LineString([(float(sx), -20.0), (float(sx), 20.0)])
                inter = d_poly.intersection(slice_line)
                w_slice = inter.length
                if w_slice > s40_max_road_width_m:
                    s40_max_road_width_m = w_slice
                if abs(w_slice - 3.05) > 0.05 or w_slice > 3.25:
                    s40_has_passing_bay_bulge = True
                    overhaul_errors.append(f"S40 x={sx} road width={w_slice:.3f}m != 3.05m (passing-bay bulge!)")

        # Gate 4B: Taiwan right-hand driving highway ramp check (on-ramp / exit-ramp MUST sit on driver's RIGHT side!)
        if code in ("S07", "S14", "S15", "S20", "S34"):
            lanes = g.get("lanes") or []
            main_lane = next((ln for ln in lanes if "slow" in str(ln.get("id", "")).lower() or "main" in str(ln.get("kind", "")).lower()), None)
            ramp_lane = next((ln for ln in lanes if "ramp" in str(ln.get("id", "")).lower() or "exit" in str(ln.get("id", "")).lower()), None)
            if main_lane and ramp_lane:
                m_pts = main_lane.get("centerline") or []
                r_pts = ramp_lane.get("centerline") or []
                if len(m_pts) >= 2 and len(r_pts) >= 2:
                    vmx = float(m_pts[-1][0]) - float(m_pts[0][0])
                    vmy = float(m_pts[-1][1]) - float(m_pts[0][1])
                    # Use outer entry end of accel ramp (r_pts[0]) or exit end of diverging exit ramp (r_pts[-1])
                    ref_r = r_pts[-1] if code in ("S15", "S20") else r_pts[0]
                    dx = float(ref_r[0]) - float(m_pts[0][0])
                    dy = float(ref_r[1]) - float(m_pts[0][1])
                    # In right-handed 2D (X=East, Y=North), driver's RIGHT of heading v_main has cross(v_main, offset) < 0!
                    cross_z = vmx * dy - vmy * dx
                    if cross_z >= 0.0:
                        highway_onramp_is_on_driver_right = False
                        overhaul_errors.append(
                            f"{code} highway ramp is on driver's LEFT (cross_z={cross_z:.2f} >= 0)!"
                        )

        # Gate 5: Zero gantry pillar / highway wall / tunnel wall clipping into drivable lanes
        if code in ("S02", "S07", "S14", "S15", "S20", "S34"):
            d_poly = ensure_valid_polygon(g.get("drivable_polygon", []), g.get("drivable_holes") or [])
            fz_polys = [ensure_valid_polygon(fz["polygon"]) for fz in (g.get("forbidden_zones") or [])]
            fz_u = unary_union(fz_polys) if fz_polys else Polygon()
            open_lanes = d_poly.difference(fz_u) if not fz_u.is_empty else d_poly
            for p in g.get("static_props") or []:
                pt = str(p.get("type", ""))
                if pt not in ("gantry", "sound_wall", "guardrail", "garage_pillar", "jersey_barrier"):
                    continue
                p_obb = make_obb(
                    float(p["x"]),
                    float(p["y"]),
                    float(p.get("heading", 0.0)),
                    float(p.get("length", 1.0)),
                    float(p.get("width", 0.5)),
                )
                clip_area = p_obb.intersection(d_poly).area
                if clip_area > 0.02:
                    tunnel_pillar_road_clipping_count += 1
                    overhaul_errors.append(
                        f"{code} prop {p.get('id')} ({pt}) clips drivable_polygon area={clip_area:.3f}m2"
                    )
            if code == "S07":
                # Verify S07 solid arched concrete tunnel walls (x in [-68, -10], south [-0.65, 0.00], north [7.95, 8.60]) clear open drivable lanes!
                south_wall = Polygon([(-68.0, -0.65), (-10.0, -0.65), (-10.0, -0.02), (-68.0, -0.02)])
                north_wall = Polygon([(-68.0, 7.97), (-10.0, 7.97), (-10.0, 8.60), (-68.0, 8.60)])
                for w_name, w_poly in (("south_tunnel_wall", south_wall), ("north_tunnel_wall", north_wall)):
                    clip_area = w_poly.intersection(open_lanes).area
                    if clip_area > 0.05:
                        tunnel_pillar_road_clipping_count += 1
                        overhaul_errors.append(f"S07 {w_name} clips open drivable lanes area={clip_area:.3f}m2")

            # REG-033 + REG-037: Verify outer 3.00m shoulder is strictly on driver's RIGHT (-Y) & gantry posts setback >= 0.80m
            if code in ("S07", "S14", "S15", "S20", "S34"):
                meta_h = g.get("metadata") or {}
                if meta_h.get("shoulder_side") != "right":
                    highway_shoulder_is_on_right = False
                    reg033_errors.append(f"{code} metadata.shoulder_side={meta_h.get('shoulder_side')} != 'right'")
                # Ensure north median above top mainline lane is narrow (<= 0.85m, never a fake 3.00m left shoulder!)
                max_driv_y = max(float(pt[1]) for pt in (g.get("drivable_polygon") or [[0.0, 0.0]]))
                main_lane_tops = [
                    float(ln["centerline"][0][1]) + float(ln.get("width", 3.65)) * 0.5
                    for ln in (g.get("lanes") or [])
                    if "ramp" not in str(ln.get("id", "")).lower() and "exit" not in str(ln.get("id", "")).lower()
                ]
                if main_lane_tops:
                    north_strip = max_driv_y - max(main_lane_tops)
                    if north_strip > 0.85:
                        highway_shoulder_is_on_right = False
                        reg033_errors.append(f"{code} left/north median strip={north_strip:.2f}m > 0.85m (mislocated left shoulder!)")
                # Ensure shoulder meter annotation sits strictly on driver's RIGHT (y <= 0.05)
                for ann in g.get("meter_annotations") or []:
                    lbl = str(ann.get("label", "")) + " " + str(ann.get("label_en", ""))
                    if "路肩" in lbl or "shoulder" in lbl.lower():
                        ay_mid = 0.5 * (float(ann["p1"][1]) + float(ann["p2"][1]))
                        if ay_mid > 0.05:
                            highway_shoulder_is_on_right = False
                            reg033_errors.append(f"{code} shoulder ruler '{ann.get('label')}' at y={ay_mid:.2f} > 0 (left side!)")
                # Check gantry post clearance >= 0.80m from drivable_polygon U forbidden_zones
                road_plus_fz = unary_union([d_poly] + fz_polys) if fz_polys else d_poly
                for gp in meta_h.get("gantry_posts") or []:
                    gx, gy = float(gp[0]), float(gp[1])
                    post_obb = make_obb(gx, gy, 0.0, 0.48, 0.48)
                    clr = post_obb.distance(road_plus_fz)
                    if clr < gantry_post_min_clearance_m:
                        gantry_post_min_clearance_m = clr
                    if clr < 0.80 - 1e-4:
                        reg033_errors.append(f"{code} gantry post ({gx:.2f},{gy:.2f}) clearance={clr:.3f}m < 0.80m")

    if gantry_post_min_clearance_m == float("inf"):
        gantry_post_min_clearance_m = 0.0
        reg033_errors.append("No highway metadata.gantry_posts found to measure gantry post clearance")

    # REG-031: S16 hillside slope grounding across ALL policies, frames & actors (vehicles + pedestrians)
    s16_g = road_geoms.get("S16") or {}
    s16_tp = TRAJ_DIR / "S16.json"
    if s16_g and s16_tp.exists():
        s16_meta = s16_g.get("metadata") or {}
        s16_ox = float(s16_meta.get("slope_origin_x", -34.0))
        s16_grade = float(s16_meta.get("grade_pct", 8.0))
        s16_t = load_json(s16_tp)
        s16_has_ped = any(a.get("type") in VRU_TYPES for a in (s16_t.get("actors") or []))
        if not s16_has_ped:
            reg031_errors.append("S16 missing grounded hillside pedestrian actor")
        for pol in POLICIES:
            for f_idx, fr in enumerate((s16_t.get("policies") or {}).get(pol, {}).get("frames") or []):
                for ent in fr.get("entities") or []:
                    ex = float(ent["x"])
                    ez = float(ent.get("z", 0.0))
                    road_y = trs.tw_hillside_z(ex, s16_ox, s16_grade)
                    err = abs(ez - road_y)
                    if err > s16_max_slope_grounding_err_m:
                        s16_max_slope_grounding_err_m = err
                    if err >= 0.05 and len(reg031_errors) < 12:
                        reg031_errors.append(
                            f"S16/{pol} f={f_idx} {ent.get('id')} floating: veh_y={ez:.3f}m vs road_y={road_y:.3f}m (err={err:.3f}m)"
                        )
    else:
        reg031_errors.append("S16 geometry or trajectory missing")

    # Helper to verify variant trajectories against variant static_props / forbidden_zones
    def verify_variant_zero_collision(
        v_label: str,
        base_geom: dict[str, Any],
        variant_geom_override: dict[str, Any],
        variant_actors: list[dict[str, Any]],
        variant_policies: dict[str, Any],
        err_sink: list[str],
    ) -> None:
        v_geom = dict(base_geom)
        if "static_props" in variant_geom_override:
            v_geom["static_props"] = variant_geom_override["static_props"]
        if "forbidden_zones" in variant_geom_override:
            v_geom["forbidden_zones"] = variant_geom_override["forbidden_zones"]
        d_poly = ensure_valid_polygon(v_geom.get("drivable_polygon", []), v_geom.get("drivable_holes") or [])
        w_polys = [d_poly] + [ensure_valid_polygon(wp) for wp in (v_geom.get("pedestrian_walkable") or []) if len(wp) >= 3]
        ped_u = unary_union(w_polys)
        fzs = [(str(fz.get("id", "fz")), ensure_valid_polygon(fz["polygon"])) for fz in (v_geom.get("forbidden_zones") or [])]
        st_obs = build_static_obstacles(v_geom, dims)
        ent_dims = dims.get("entities", {})
        amap = {
            str(a["id"]): (
                str(a["type"]),
                float(a.get("length", ent_dims.get(str(a["type"]), {}).get("length", 1.0))),
                float(a.get("width", ent_dims.get(str(a["type"]), {}).get("width", 1.0))),
            )
            for a in variant_actors
        }
        for pol in POLICIES:
            p_frames = (variant_policies.get(pol) or {}).get("frames") or []
            if len(p_frames) < 60:
                err_sink.append(f"{v_label}/{pol} too few frames ({len(p_frames)})")
                continue
            for f_idx, fr in enumerate(p_frames):
                dyn: list[tuple[str, str, Polygon]] = []
                for e in fr.get("entities") or []:
                    if float(e.get("v", 1.0)) <= 0.05:
                        continue
                    aid = str(e["id"])
                    if aid not in amap:
                        continue
                    at, al, aw = amap[aid]
                    poly = make_obb(float(e["x"]), float(e["y"]), float(e["heading"]), al, aw)
                    dyn.append((aid, at, poly))
                for i in range(len(dyn)):
                    id_a, at_a, p_a = dyn[i]
                    for j in range(i + 1, len(dyn)):
                        id_b, _, p_b = dyn[j]
                        if p_a.intersection(p_b).area > AREA_TOL:
                            if len(err_sink) < 12:
                                err_sink.append(f"{v_label}/{pol} f={f_idx} dyn overlap {id_a}-{id_b}")
                    for sid, _, p_s, _ in st_obs:
                        if p_a.intersection(p_s).area > AREA_TOL:
                            if len(err_sink) < 12:
                                err_sink.append(f"{v_label}/{pol} f={f_idx} static overlap {id_a}-{sid}")
                    allowed = ped_u if at_a in VRU_TYPES else d_poly
                    if p_a.difference(allowed).area > AREA_TOL:
                        if len(err_sink) < 12:
                            err_sink.append(f"{v_label}/{pol} f={f_idx} {id_a} off-road")
                    for fzid, fzp in fzs:
                        if p_a.intersection(fzp).area > AREA_TOL:
                            if len(err_sink) < 12:
                                err_sink.append(f"{v_label}/{pol} f={f_idx} {id_a} inside {fzid}")

    # REG-034: S39 dual parking density modes (low 20-30% & high 75-85% bays)
    s39_g = road_geoms.get("S39") or {}
    s39_tp = TRAJ_DIR / "S39.json"
    s39_density_modes_ok = False
    if s39_g and s39_tp.exists():
        s39_t = load_json(s39_tp)
        d_props = s39_g.get("density_props") or {}
        d_modes = s39_t.get("density_modes") or {}
        for d_key, (min_cars, max_cars) in (("low", (4, 8)), ("high", (17, 21))):
            if d_key not in d_props or d_key not in d_modes:
                reg034_errors.append(f"S39 missing density mode '{d_key}'")
                continue
            parked_n = sum(1 for p in d_props[d_key] if str(p.get("type", "")) in PARKED_VEHICLE_TYPES)
            if not (min_cars <= parked_n <= max_cars):
                reg034_errors.append(f"S39 density '{d_key}' parked cars={parked_n} outside [{min_cars},{max_cars}]")
            dm = d_modes[d_key]
            verify_variant_zero_collision(
                f"S39[{d_key}]",
                s39_g,
                {"static_props": d_props[d_key]},
                dm.get("actors") or [],
                dm.get("policies") or {},
                reg034_errors,
            )
        s39_density_modes_ok = len(reg034_errors) == 0
    else:
        reg034_errors.append("S39 geometry or trajectory missing")

    # REG-035: S25 3-level crash severity (minor, moderate, severe)
    s25_g = road_geoms.get("S25") or {}
    s25_tp = TRAJ_DIR / "S25.json"
    s25_severity_modes_ok = False
    if s25_g and s25_tp.exists():
        s25_t = load_json(s25_tp)
        s_vars = s25_g.get("severity_variants") or {}
        s_modes = s25_t.get("severity_modes") or {}
        for s_key in ("minor", "moderate", "severe"):
            if s_key not in s_vars or s_key not in s_modes:
                reg035_errors.append(f"S25 missing severity mode '{s_key}'")
                continue
            sm = s_modes[s_key]
            sv = s_vars[s_key]
            if s_key == "severe":
                actor_types = {str(a.get("type", "")) for a in (sm.get("actors") or [])}
                if "ambulance" not in actor_types or "fire_truck" not in actor_types:
                    reg035_errors.append(f"S25 severe missing ambulance/fire_truck actors: {sorted(actor_types)}")
            verify_variant_zero_collision(
                f"S25[{s_key}]",
                s25_g,
                sv,
                sm.get("actors") or [],
                sm.get("policies") or {},
                reg035_errors,
            )
        s25_severity_modes_ok = len(reg035_errors) == 0
    else:
        reg035_errors.append("S25 geometry or trajectory missing")

    # REG-038: Verify staggered multi-lane wave rhythm & dynamic brake lights across S14, S15, S20, S34
    for hw_code in ("S14", "S15", "S20", "S34"):
        hw_tp = TRAJ_DIR / f"{hw_code}.json"
        if not hw_tp.exists():
            reg038_errors.append(f"{hw_code} trajectory missing")
            continue
        hw_t = load_json(hw_tp)
        frames = ((hw_t.get("policies") or {}).get("ehmi_intent") or {}).get("frames") or []
        speeds_by_actor: dict[str, list[float]] = {}
        brake_frames = 0
        for fr in frames:
            for e in fr.get("entities") or []:
                if float(e.get("v", 1.0)) <= 0.1:
                    continue
                aid = str(e.get("id", ""))
                speeds_by_actor.setdefault(aid, []).append(float(e.get("speed", 0.0)))
                if e.get("brake"):
                    brake_frames += 1
        non_ego_dv = [
            max(vs) - min(vs)
            for aid, vs in speeds_by_actor.items()
            if aid != "EGO" and len(vs) >= 10
        ]
        max_non_ego_dv = max(non_ego_dv, default=0.0)
        if max_non_ego_dv < 0.80:
            reg038_errors.append(f"{hw_code} non-EGO traffic rigid (max dv={max_non_ego_dv:.2f} m/s < 0.80)")
        if brake_frames < 5:
            reg038_errors.append(f"{hw_code} lacks cascading brake-light dynamics (brake_frames={brake_frames} < 5)")

    # REG-043: Verify genuine 3D param variants (S34 severity, S20 density, S24/S36 workzone, S05/S06/S09/S40 opponent)
    # AND strict center=0 symmetry (< 0.02m error) on two-way arterial roads
    s34_g = road_geoms.get("S34") or {}
    s34_tp = TRAJ_DIR / "S34.json"
    if s34_g and s34_tp.exists():
        s34_t = load_json(s34_tp)
        s34_vars = s34_g.get("severity_variants") or {}
        s34_modes = s34_t.get("severity_modes") or {}
        for sk in ("minor", "moderate", "severe"):
            if sk not in s34_vars or sk not in s34_modes:
                reg043_errors.append(f"S34 missing severity mode '{sk}'")
                continue
            sm = s34_modes[sk]
            sv = s34_vars[sk]
            if sk == "severe":
                atypes = {str(a.get("type", "")) for a in (sm.get("actors") or [])}
                if "ambulance" not in atypes or "fire_truck" not in atypes:
                    reg043_errors.append(f"S34 severe missing ambulance/fire_truck: {sorted(atypes)}")
            verify_variant_zero_collision(
                f"S34[{sk}]", s34_g, sv, sm.get("actors") or [], sm.get("policies") or {}, reg043_errors
            )
    else:
        reg043_errors.append("S34 geometry or trajectory missing")

    s20_g = road_geoms.get("S20") or {}
    s20_tp = TRAJ_DIR / "S20.json"
    if s20_g and s20_tp.exists():
        s20_t = load_json(s20_tp)
        d20_modes = s20_t.get("density_modes") or {}
        if "low" not in d20_modes or "high" not in d20_modes:
            reg043_errors.append("S20 missing low/high density_modes")
        else:
            n_lo = len(d20_modes["low"].get("actors") or [])
            n_hi = len(d20_modes["high"].get("actors") or [])
            if not (n_lo <= 4 and n_hi >= 6 and n_hi > n_lo):
                reg043_errors.append(f"S20 density actor counts not distinct (low={n_lo}, high={n_hi})")
            verify_variant_zero_collision(
                "S20[low]", s20_g, {}, d20_modes["low"].get("actors") or [], d20_modes["low"].get("policies") or {}, reg043_errors
            )

    for wz_code in ("S24", "S36"):
        wz_g = road_geoms.get(wz_code) or {}
        wz_tp = TRAJ_DIR / f"{wz_code}.json"
        if not wz_g or not wz_tp.exists():
            reg043_errors.append(f"{wz_code} missing geometry/trajectory")
            continue
        wz_t = load_json(wz_tp)
        w_vars = wz_g.get("workzone_variants") or {}
        w_modes = wz_t.get("workzone_modes") or {}
        if "single_side" not in w_vars or "severe_block" not in w_vars or "severe_block" not in w_modes:
            reg043_errors.append(f"{wz_code} missing workzone_variants/workzone_modes")
        else:
            n_single = len(w_vars["single_side"].get("static_props") or [])
            n_severe = len(w_vars["severe_block"].get("static_props") or [])
            if n_severe <= n_single:
                reg043_errors.append(f"{wz_code} severe_block prop count ({n_severe}) <= single_side ({n_single})")
            verify_variant_zero_collision(
                f"{wz_code}[severe_block]",
                wz_g,
                w_vars["severe_block"],
                w_modes["severe_block"].get("actors") or [],
                w_modes["severe_block"].get("policies") or {},
                reg043_errors,
            )

    # Verify S40 non_yielding: fixed_priority triggers deadlock while ehmi_intent triggers EGO active reverse!
    s40_tp = TRAJ_DIR / "S40.json"
    if s40_tp.exists():
        s40_ny = (load_json(s40_tp).get("opponent_modes") or {}).get("non_yielding") or {}
        fp_ny = s40_ny.get("fixed_priority") or {}
        ehmi_ny = s40_ny.get("ehmi_intent") or {}
        fp_has_dl = fp_ny.get("end_state") == "deadlock_timeout" or any(
            len(fr.get("wait_edges") or []) > 0 for fr in (fp_ny.get("frames") or [])
        )
        ehmi_has_rev = any(
            e.get("id") == "EGO" and (e.get("reverse") or float(e.get("speed", 0.0)) < -0.1)
            for fr in (ehmi_ny.get("frames") or [])
            for e in (fr.get("entities") or [])
        )
        if not fp_has_dl:
            reg043_errors.append("S40 non_yielding fixed_priority did not trigger deadlock")
        if not ehmi_has_rev:
            reg043_errors.append("S40 non_yielding ehmi_intent did not trigger EGO reverse breakout")

    for alley_code in ("S05", "S06", "S09"):
        a_tp = TRAJ_DIR / f"{alley_code}.json"
        if a_tp.exists():
            a_om = load_json(a_tp).get("opponent_modes") or {}
            if "non_yielding" not in a_om:
                reg043_errors.append(f"{alley_code} missing opponent_modes.non_yielding")

    # Verify strict center=0 symmetric bounds (|minY + maxY| < 0.02m) on all symmetric two-way arterials
    for sym_code in ("S04", "S08", "S19", "S21", "S22", "S23", "S24", "S25", "S26", "S27", "S28", "S30", "S36", "S38"):
        sg = road_geoms.get(sym_code) or {}
        d_poly = ensure_valid_polygon(sg.get("drivable_polygon", []), sg.get("drivable_holes") or [])
        if not d_poly.is_empty:
            _, min_y, _, max_y = d_poly.bounds
            asym = abs(min_y + max_y)
            if asym >= 0.02:
                reg043_errors.append(f"{sym_code} two-way road asymmetric about center=0: minY={min_y:.3f}, maxY={max_y:.3f} (diff={asym:.3f}m)")

    # Static source-code verification of frontend prohibition, white highway gore & zero-clipping guards
    if SIGNALS_RIG_PATH.exists():
        sig_src = SIGNALS_RIG_PATH.read_text(encoding="utf-8")
        for tok in ("isHardSignalBlocklisted", "river_bridge", "spiral_parking", "surface_parking", "underground_garage", "freeway", "rural"):
            if tok not in sig_src:
                parking_or_bridge_traffic_light_count += 1
                overhaul_errors.append(f"TaiwanSignalsRig.tsx missing forbidden signal guard token: {tok}")
    road_surf_path = ROOT / "web" / "src" / "scene" / "RoadSurfaceMesh.tsx"
    if road_surf_path.exists():
        rs_src = road_surf_path.read_text(encoding="utf-8")
        if "isHighwayGore" in rs_src and "'#FFFFFF'" in rs_src:
            highway_gore_is_white = True
        else:
            overhaul_errors.append("RoadSurfaceMesh.tsx highway gore_hatch must render Taiwan standard WHITE (#FFFFFF)")
    if MARKINGS_LAYER_PATH.exists():
        ml_src = MARKINGS_LAYER_PATH.read_text(encoding="utf-8")
        if "allowRefugeIsland" in ml_src:
            crosswalk_center_island_count += 1
            overhaul_errors.append("TaiwanMarkingsLayer.tsx still contains allowRefugeIsland rendering path")

    if BUILDING_MASSING_PATH.exists():
        bm_src = BUILDING_MASSING_PATH.read_text(encoding="utf-8")
        m_ex = re.search(r"ROAD_END_EXCLUSION_LEN_M\s*=\s*([0-9.]+)", bm_src)
        if not m_ex or float(m_ex.group(1)) < 25.0:
            total_road_exit_block += 1
            hygiene_errors.append("BuildingMassing.tsx missing ROAD_END_EXCLUSION_LEN_M >= 25.0 Rule 3 guard")
    if STRUCTURES_RIG_PATH.exists():
        sr_src = STRUCTURES_RIG_PATH.read_text(encoding="utf-8")
        m_tun = re.search(r"MIN_LEGAL_TUNNEL_LENGTH_M\s*=\s*([0-9.]+)", sr_src)
        if not m_tun or float(m_tun.group(1)) < 45.0:
            total_short_tunnel += 1
            hygiene_errors.append("TaiwanStructuresRig.tsx missing MIN_LEGAL_TUNNEL_LENGTH_M >= 45.0 Rule 6 guard")
        if "buildCutawayTunnelVaultGeometry" not in sr_src or "LilingBridgeStructure" not in sr_src or "SurfaceParkingScenarioRig" not in sr_src:
            tunnel_pillar_road_clipping_count += 1
            overhaul_errors.append("TaiwanStructuresRig.tsx missing cutaway tunnel vault, LilingBridgeStructure, or SurfaceParkingScenarioRig")

    marking_alignment_valid = (total_marking_err == 0)
    missing_p3_bps = sorted(REQUIRED_P3_BLUEPRINTS - blueprint_ids)
    p3_scenarios_ok = (len(missing_p3_bps) == 0)
    if missing_p3_bps:
        uniqueness_errors.append(f"Missing P3 localized Taiwan blueprints: {missing_p3_bps}")
        uniqueness_ok = False

    print("-" * 128)
    print(f"overlap_count                         : {total_overlaps}")
    print(f"off_road_or_forbidden_zone_count      : {total_off_road}")
    print(f"symmetrical_four_leg_parked_car_count : {total_sym_4leg} (req==0)")
    print(f"wrong_way_lane_intrusion_count        : {total_wrong_way} (req==0)")
    print(f"static_island_collision_count         : {total_island_coll} (req==0)")
    print(f"building_blocking_road_exit_count     : {total_road_exit_block} (req==0)")
    print(f"marking_alignment_valid               : {marking_alignment_valid} (errors={total_marking_err}, req==True)")
    print(f"short_fake_tunnel_count               : {total_short_tunnel} (req==0)")
    highway_merge_from_right_side = highway_onramp_is_on_driver_right
    print(f"parking_or_bridge_traffic_light_count : {parking_or_bridge_traffic_light_count} (req==0)")
    print(f"spiral_parking_elevation_delta_m      : {spiral_parking_elevation_delta_m:.2f}m (req>=3.20m)")
    print(f"highway_onramp_is_on_driver_right     : {highway_onramp_is_on_driver_right} (req==True)")
    print(f"highway_shoulder_is_on_right          : {highway_shoulder_is_on_right} (req==True)")
    print(f"gantry_post_min_clearance_m           : {gantry_post_min_clearance_m:.2f}m (req>=0.80m)")
    print(f"s16_max_slope_grounding_err_m         : {s16_max_slope_grounding_err_m:.4f}m (req<0.05m)")
    print(f"s39_density_modes_ok                  : {s39_density_modes_ok} (low/high zero-collision)")
    print(f"s25_severity_modes_ok                 : {s25_severity_modes_ok} (minor/moderate/severe zero-collision)")
    print(f"highway_merge_from_right_side         : {highway_merge_from_right_side} (req==True)")
    print(f"highway_gore_is_white                 : {highway_gore_is_white} (req==True)")
    print(f"unfinished_mid_road_ego_count         : {unfinished_mid_road_ego_count} (req==0)")
    print(f"despawn_before_road_end_count         : {despawn_before_road_end_count} (req==0)")
    print(f"s40_max_road_width_m                  : {s40_max_road_width_m:.2f}m (req<=3.25m)")
    print(f"crosswalk_center_island_count         : {crosswalk_center_island_count} (req==0)")
    print(f"marking_overlaps_lane_divider_count   : {marking_overlaps_lane_divider_count} (req==0)")
    print(f"s40_has_passing_bay_bulge             : {s40_has_passing_bay_bulge} (req==False)")
    print(f"tunnel_pillar_road_clipping_count     : {tunnel_pillar_road_clipping_count} (req==0)")
    print(f"double_roundabout_count               : {double_roundabout_count} (req==0)")
    print(f"p3_localized_tw_blueprints            : {len(REQUIRED_P3_BLUEPRINTS) - len(missing_p3_bps)}/{len(REQUIRED_P3_BLUEPRINTS)}")
    print(f"occlusion_violation_count             : {total_occl_err}")
    print(f"clearance_violation_count             : {total_clr_err}")
    print(f"truncated_mid_conflict_count          : {total_trunc_err} (req==0)")
    print(f"micro_ebike_speed_violation_count     : {total_ebike_err} (req==0, <=25 km/h)")
    print(f"tw_rule_behavior_violation_count      : {total_tw_rule_err} (flashing-red>=1s, rail yellow-box, 3D z/pitch, rural Rule 7)")
    print(f"tw_extended_rules_covered             : {tw_extended_rules_covered} (markings={len(seen_tw_markings & REQUIRED_TW_MARKINGS)}/{len(REQUIRED_TW_MARKINGS)}, signals={len(seen_tw_signals & REQUIRED_TW_SIGNALS)}/{len(REQUIRED_TW_SIGNALS)}, hazards={len(seen_tw_hazards & REQUIRED_TW_HAZARDS)}/{len(REQUIRED_TW_HAZARDS)}, noise={len(seen_visual_noise & REQUIRED_VISUAL_NOISE)}/{len(REQUIRED_VISUAL_NOISE)})")
    print(f"tw_motorcycle_markings_scenarios      : {tw_motorcycle_markings_scenarios} (req>=6)")
    print(f"visual_noise_scenarios                : {visual_noise_scenarios} (req>=6)")
    print(f"s31_trajectory_gzip_bytes             : {s31_gzip_bytes} ({s31_gzip_bytes/1024:.1f} KB, req<350 KB)")
    print(f"coord_rounding_violation_count        : {total_round_err}")
    print(f"road_buffered_polygon_present         : {road_buffered_count}/40")
    print(
        f"general_min_veh_veh_m / veh_vru_m  : "
        f"{min(general_vv):.3f}m (>=0.65m) / {min(general_vr):.3f}m (>=1.00m)"
        if general_vv and general_vr
        else "N/A"
    )
    print(
        f"overall_min_veh_veh_m / veh_vru_m  : "
        f"{min(all_vv):.3f}m / {min(all_vr):.3f}m"
        if all_vv and all_vr
        else "N/A"
    )
    print(f"tight_corridor_exception_scenarios : {len(tight_exc_list)} (speed-gated <= 1.80 m/s, floor 0.45m VV / 0.65m VR)")
    for r in tight_exc_list:
        vv_s = f"{r['min_veh_veh_m']:.3f}m" if r["min_veh_veh_m"] is not None else "-"
        vr_s = f"{r['min_veh_vru_m']:.3f}m" if r["min_veh_vru_m"] is not None else "-"
        print(
            f"  * {r['code']} ({r['blueprint_id']}): min_vv={vv_s}, min_vr={vr_s}, "
            f"reasons={','.join(r['exception_reasons'])}, max_speed_in_band={r['exception_max_speed_mps']:.2f} m/s"
        )
    print(f"metric_ratio_valid                 : {metric_ratio_valid}")
    print(f"skewed_offset_intersection_verified: {skewed_ok}")
    print(f"s31_peak_market_verified           : {s31_ok} {s31_summary}")
    print(f"unique_fingerprints                : {unique_fp_count}/40")
    print(f"unique_road_geometries             : {unique_road_geometries} (blueprints={unique_bp_count}, geom_hashes={unique_geom_hash_count}, req>=16)")
    print(f"unique_actor_count_vectors         : {unique_actor_vectors} (req>=32)")
    print(f"unique_climate_combinations        : {unique_climate_combos} (weathers={len(weathers_seen)}/6, time_of_day={len(tods_seen)}/6)")
    print(f"scenarios_index_bytes              : {index_bytes} ({index_bytes/1024:.2f} KB, req<80 KB)")
    print(f"en_fields_scanned / cjk_violations : {total_en_fields + traj_en_count} / {len(cjk_en_violations)}")

    if metric_errors:
        print("\n[METRIC RATIO ERRORS]")
        for e in metric_errors:
            print(f"  - {e}")

    if s11_errors:
        print("\n[S11 SKEWED OFFSET ERRORS]")
        for e in s11_errors:
            print(f"  - {e}")

    if s31_errors:
        print("\n[S31 PEAK MARKET ERRORS]")
        for e in s31_errors:
            print(f"  - {e}")

    if uniqueness_errors:
        print("\n[UNIQUENESS ERRORS]")
        for e in uniqueness_errors:
            print(f"  - {e}")

    if hygiene_errors or cjk_en_violations:
        print("\n[DATA HYGIENE / CJK-IN-EN ERRORS]")
        for e in hygiene_errors:
            print(f"  - {e}")
        for e in cjk_en_violations[:25]:
            print(f"  - {e}")
        if len(cjk_en_violations) > 25:
            print(f"  ... and {len(cjk_en_violations) - 25} more CJK-in-_en violations")

    if overhaul_errors:
        print("\n[ROAD OVERHAUL HARD GATE ERRORS]")
        for e in overhaul_errors[:25]:
            print(f"  - {e}")

    any_failures = [r for r in results if r["failures"]]
    if any_failures:
        print("\n[PER-SCENARIO FAILURE DETAILS (up to 16 per scenario)]")
        for r in any_failures:
            for msg in r["failures"]:
                print(f"  {msg}")

    all_pass = (
        pass_count == 40
        and total_overlaps == 0
        and total_off_road == 0
        and total_sym_4leg == 0
        and total_wrong_way == 0
        and total_island_coll == 0
        and total_road_exit_block == 0
        and marking_alignment_valid
        and total_short_tunnel == 0
        and parking_or_bridge_traffic_light_count == 0
        and spiral_parking_elevation_delta_m >= 3.2
        and highway_onramp_is_on_driver_right
        and highway_shoulder_is_on_right
        and gantry_post_min_clearance_m >= 0.80 - 1e-4
        and s16_max_slope_grounding_err_m < 0.05
        and len(reg030_errors) == 0
        and len(reg031_errors) == 0
        and len(reg033_errors) == 0
        and s39_density_modes_ok
        and s25_severity_modes_ok
        and len(reg038_errors) == 0
        and len(reg043_errors) == 0
        and highway_merge_from_right_side
        and highway_gore_is_white
        and unfinished_mid_road_ego_count == 0
        and despawn_before_road_end_count == 0
        and s40_max_road_width_m <= 3.25
        and crosswalk_center_island_count == 0
        and marking_overlaps_lane_divider_count == 0
        and (not s40_has_passing_bay_bulge)
        and tunnel_pillar_road_clipping_count == 0
        and p3_scenarios_ok
        and total_occl_err == 0
        and total_clr_err == 0
        and total_trunc_err == 0
        and total_ebike_err == 0
        and tw_extended_rules_covered
        and tw_motorcycle_markings_scenarios >= 6
        and visual_noise_scenarios >= 6
        and s31_gzip_ok
        and total_round_err == 0
        and double_roundabout_count == 0
        and road_buffered_count == 40
        and metric_ratio_valid
        and skewed_ok
        and s31_ok
        and uniqueness_ok
        and hygiene_ok
    )

    ledger_metrics = {
        "metric_ratio_valid": metric_ratio_valid,
        "marking_alignment_valid": marking_alignment_valid,
        "total_marking_err": total_marking_err,
        "marking_overlaps_lane_divider_count": marking_overlaps_lane_divider_count,
        "crosswalk_center_island_count": crosswalk_center_island_count,
        "total_island_coll": total_island_coll,
        "total_road_exit_block": total_road_exit_block,
        "total_sym_4leg": total_sym_4leg,
        "parking_or_bridge_traffic_light_count": parking_or_bridge_traffic_light_count,
        "total_short_tunnel": total_short_tunnel,
        "highway_onramp_is_on_driver_right": highway_onramp_is_on_driver_right,
        "highway_shoulder_is_on_right": highway_shoulder_is_on_right,
        "gantry_post_min_clearance_m": gantry_post_min_clearance_m,
        "s16_max_slope_grounding_err_m": s16_max_slope_grounding_err_m,
        "reg030_errors": reg030_errors,
        "reg031_errors": reg031_errors,
        "reg033_errors": reg033_errors,
        "reg034_errors": reg034_errors,
        "reg035_errors": reg035_errors,
        "reg038_errors": reg038_errors,
        "reg043_errors": reg043_errors,
        "highway_gore_is_white": highway_gore_is_white,
        "double_roundabout_count": double_roundabout_count,
        "spiral_parking_elevation_delta_m": spiral_parking_elevation_delta_m,
        "s40_max_road_width_m": s40_max_road_width_m,
        "s40_has_passing_bay_bulge": s40_has_passing_bay_bulge,
        "unfinished_mid_road_ego_count": unfinished_mid_road_ego_count,
        "despawn_before_road_end_count": despawn_before_road_end_count,
        "total_trunc_err": total_trunc_err,
        "cjk_violation_count": len(cjk_en_violations),
    }
    ledger_checks = evaluate_ledger_checks(scenarios_map, road_geoms, results, ledger_metrics)
    ledger_counts = Counter(c["status"] for c in ledger_checks)

    git_branch = ""
    git_commit = ""
    try:
        git_branch = subprocess.check_output(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=ROOT, text=True
        ).strip()
        git_commit = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True
        ).strip()
    except Exception:
        pass

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "branch": git_branch,
        "commit": git_commit,
        "overall_physics_pass": all_pass,
        "pass_count": pass_count,
        "total_scenarios": 40,
        "ledger_summary": {
            "total": len(ledger_checks),
            "pass": ledger_counts.get("PASS", 0),
            "warn": ledger_counts.get("WARN", 0),
            "fail": ledger_counts.get("FAIL", 0),
        },
        "ledger_checks": ledger_checks,
        "summary_metrics": {
            "overlap_count": total_overlaps,
            "off_road_or_forbidden_zone_count": total_off_road,
            "symmetrical_four_leg_parked_car_count": total_sym_4leg,
            "wrong_way_lane_intrusion_count": total_wrong_way,
            "static_island_collision_count": total_island_coll,
            "building_blocking_road_exit_count": total_road_exit_block,
            "marking_alignment_valid": marking_alignment_valid,
            "short_fake_tunnel_count": total_short_tunnel,
            "parking_or_bridge_traffic_light_count": parking_or_bridge_traffic_light_count,
            "spiral_parking_elevation_delta_m": round(spiral_parking_elevation_delta_m, 3),
            "highway_onramp_is_on_driver_right": highway_onramp_is_on_driver_right,
            "highway_shoulder_is_on_right": highway_shoulder_is_on_right,
            "gantry_post_min_clearance_m": round(gantry_post_min_clearance_m, 3),
            "s16_max_slope_grounding_err_m": round(s16_max_slope_grounding_err_m, 4),
            "s39_density_modes_ok": s39_density_modes_ok,
            "s25_severity_modes_ok": s25_severity_modes_ok,
            "highway_gore_is_white": highway_gore_is_white,
            "unfinished_mid_road_ego_count": unfinished_mid_road_ego_count,
            "despawn_before_road_end_count": despawn_before_road_end_count,
            "s40_max_road_width_m": round(s40_max_road_width_m, 3),
            "s40_has_passing_bay_bulge": s40_has_passing_bay_bulge,
            "crosswalk_center_island_count": crosswalk_center_island_count,
            "marking_overlaps_lane_divider_count": marking_overlaps_lane_divider_count,
            "tunnel_pillar_road_clipping_count": tunnel_pillar_road_clipping_count,
            "double_roundabout_count": double_roundabout_count,
            "occlusion_violation_count": total_occl_err,
            "clearance_violation_count": total_clr_err,
            "truncated_mid_conflict_count": total_trunc_err,
            "micro_ebike_speed_violation_count": total_ebike_err,
            "tw_rule_behavior_violation_count": total_tw_rule_err,
            "unique_fingerprints": unique_fp_count,
            "unique_blueprints": unique_bp_count,
            "unique_geom_hashes": unique_geom_hash_count,
            "unique_actor_vectors": unique_actor_vectors,
            "unique_climate_combinations": unique_climate_combos,
            "scenarios_index_bytes": index_bytes,
            "s31_trajectory_gzip_bytes": s31_gzip_bytes,
            "en_cjk_violations": len(cjk_en_violations),
        },
        "scenarios": [
            {
                "code": r["code"],
                "passed": r["passed"],
                "blueprint_id": r["blueprint_id"],
                "weather": r["weather"],
                "tod": r["tod"],
                "overlaps": r["overlaps"],
                "off_road": r["off_road"],
                "occl_err": r["occl_err"],
                "clr_err": r["clr_err"],
                "min_veh_veh_m": r["min_veh_veh_m"],
                "min_veh_vru_m": r["min_veh_vru_m"],
                "tight_exception": r["exception_triggered"],
                "failures": r["failures"],
            }
            for r in results
        ],
    }
    VERIFY_REPORT_PATH.write_text(
        json.dumps(report_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"\n[QA REGRESSION LEDGER AUDIT (REG-001 .. REG-{len(ledger_checks):03d})]")
    for chk in ledger_checks:
        tag = chk["status"]
        det = f" :: {'; '.join(chk['details'][:2])}" if chk["details"] else ""
        print(f"  {chk['id']} [{tag:<4}] {chk['summary']}{det}")
    print(
        f"Ledger Summary: PASS={ledger_counts.get('PASS', 0)}, "
        f"WARN={ledger_counts.get('WARN', 0)}, FAIL={ledger_counts.get('FAIL', 0)} "
        f"-> written to {VERIFY_REPORT_PATH}"
    )

    print("=" * 128)
    print(f"unique_fingerprints = {unique_fp_count}/40")
    strict_ledger = "--strict-ledger" in sys.argv
    if all_pass and (not strict_ledger or ledger_counts.get("FAIL", 0) == 0):
        print("FINAL VERDICT: 40/40 PASS")
        return 0
    else:
        print(f"FINAL VERDICT: {pass_count}/40 PASS (FAIL)")
        return 1


if __name__ == "__main__":
    sys.exit(main())
