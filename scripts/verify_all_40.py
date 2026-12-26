#!/usr/bin/env python3
"""
Taiwan TAD 40-Scenario Metric Physics Hard-Gate Verifier
=======================================================
Audits EVERY frame (121 frames) of ALL 40 scenarios (S01..S40) x ALL 4 policies
(fixed_priority, conservative_wait, cost_backoff, ehmi_intent) using exact Shapely
rotated OBB geometry.

Exit code 0 ONLY if 40/40 scenarios PASS all 4 hard gates:
  1. overlap_count == 0
  2. off_road_or_forbidden_zone_count == 0
  3. metric_ratio_valid == True
  4. skewed_offset_intersection_verified == True
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = Path(r"d:\TAD")
WEB_DATA_DIR = ROOT / "web" / "public" / "data"
CONSTANTS_DIM_PATH = ROOT / "constants" / "dimensions.json"
WEB_DIM_PATH = WEB_DATA_DIR / "dimensions.json"
ROAD_GEOM_PATH = WEB_DATA_DIR / "road_geometries.json"
SCENARIOS_PATH = WEB_DATA_DIR / "scenarios_40.json"
TRAJ_DIR = WEB_DATA_DIR / "trajectories"

POLICIES = ["fixed_priority", "conservative_wait", "cost_backoff", "ehmi_intent"]
EXPECTED_FRAMES = 121
AREA_TOL = 1e-4  # m^2 threshold above which intersection / off-road counts as violation
PED_TYPES = {"pedestrian", "flagger"}
DYNAMIC_TYPES = {
    "ego",
    "sedan",
    "ambulance",
    "work_truck",
    "heavy_truck",
    "scooter",
    "pedestrian",
    "flagger",
}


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


def ensure_valid_polygon(coords: list[list[float]], holes: list[list[list[float]]] | None = None) -> Polygon:
    poly = Polygon(coords, holes=holes or None)
    if not poly.is_valid:
        poly = make_valid(poly)
    return poly


def bbox_disjoint(b1: tuple[float, float, float, float], b2: tuple[float, float, float, float], pad: float = 0.0) -> bool:
    return (
        b1[2] + pad < b2[0]
        or b2[2] + pad < b1[0]
        or b1[3] + pad < b2[1]
        or b2[3] + pad < b1[1]
    )


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def check_metric_ratios(dims: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    ent = dims.get("entities", {})
    roads = dims.get("roads", {})

    def assert_close(label: str, actual: Any, expected: float, tol: float = 1e-6) -> None:
        if actual is None or not isinstance(actual, (int, float)) or abs(float(actual) - expected) > tol:
            errors.append(f"{label}: expected {expected}, got {actual}")

    ego = ent.get("ego", {})
    assert_close("ego.length", ego.get("length"), 4.75)
    assert_close("ego.width", ego.get("width"), 1.92)
    assert_close("ego.height", ego.get("height"), 1.44)

    scooter = ent.get("scooter", {})
    assert_close("scooter.width", scooter.get("width"), 0.72)
    if isinstance(scooter.get("width"), (int, float)) and isinstance(ego.get("width"), (int, float)):
        if not (float(scooter["width"]) < 0.40 * float(ego["width"])):
            errors.append(
                f"scooter width ratio invalid: {scooter['width']} >= 0.40 * {ego['width']}"
            )

    amb = ent.get("ambulance", {})
    assert_close("ambulance.length", amb.get("length"), 5.40)
    assert_close("ambulance.width", amb.get("width"), 2.00)
    assert_close("ambulance.height", amb.get("height"), 2.45)

    pm = roads.get("peak_market", {})
    assert_close("peak_market.clear_width", pm.get("clear_width"), 4.20)

    na = roads.get("narrow_alley", {})
    cw_min = na.get("clear_width_min")
    cw_max = na.get("clear_width_max")
    cw_single = na.get("clear_width")
    if cw_min is not None and cw_max is not None:
        if not (2.60 - 1e-6 <= float(cw_min) <= float(cw_max) <= 3.20 + 1e-6):
            errors.append(f"narrow_alley clear_width_min/max out of [2.60, 3.20]: {cw_min}, {cw_max}")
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
        angle = (s11_meta.get("road_spec") or {}).get("angle_deg")
    if offset is None and s11_meta:
        rs = s11_meta.get("road_spec") or {}
        offset = rs.get("centerline_offset_m", rs.get("offset_m"))

    if angle is None or abs(float(angle) - 66.0) > 1e-3:
        errors.append(f"S11 angle_deg expected 66.0, got {angle}")
    if offset is None or abs(float(offset) - 6.50) > 1e-3:
        errors.append(f"S11 centerline_offset_m expected 6.50, got {offset}")

    # Verify actual lane geometry contains a non-orthogonal skewed axis (~66 deg or 114 deg)
    lanes = s11_geom.get("lanes", [])
    found_skewed_lane = False
    for lane in lanes:
        pts = lane.get("centerline", [])
        if len(pts) >= 2:
            dx = pts[-1][0] - pts[0][0]
            dy = pts[-1][1] - pts[0][1]
            if math.hypot(dx, dy) > 2.0:
                deg = abs(math.degrees(math.atan2(dy, dx))) % 180.0
                # Check if angle from horizontal is close to 66 deg or 114 deg (180 - 66)
                if abs(deg - 66.0) < 12.0 or abs(deg - 114.0) < 12.0:
                    found_skewed_lane = True
                    break
    if not found_skewed_lane:
        errors.append("S11 lane centerlines do not show a non-orthogonal ~66 deg skewed leg")

    # Check non-zero smooth motion across all 4 policies
    policies_data = s11_traj.get("policies", {})
    for pol in POLICIES:
        pdata = policies_data.get(pol)
        if not pdata:
            errors.append(f"S11 missing policy {pol}")
            continue
        frames = pdata.get("frames", [])
        if len(frames) != EXPECTED_FRAMES:
            errors.append(f"S11/{pol} expected {EXPECTED_FRAMES} frames, got {len(frames)}")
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
            errors.append(f"S11/{pol} discontinuous jump detected (max_step={max_step:.2f}m/frame)")

    if s11_overlaps > 0:
        errors.append(f"S11 has {s11_overlaps} overlaps")
    if s11_off_road > 0:
        errors.append(f"S11 has {s11_off_road} off-road/forbidden violations")

    return errors


def build_static_obstacles(geom: dict[str, Any], dims: dict[str, Any]) -> list[tuple[str, str, Polygon, tuple[float, float, float, float]]]:
    ent_dims = dims.get("entities", {})
    obstacles: list[tuple[str, str, Polygon, tuple[float, float, float, float]]] = []
    for prop in geom.get("static_props", []):
        pid = str(prop.get("id", "prop"))
        ptype = str(prop.get("type", ""))
        x = float(prop["x"])
        y = float(prop["y"])
        heading = float(prop.get("heading", 0.0))

        if ptype == "umbrella":
            # Canopy is 2.45m overhead; check pole radius=0.05m against vehicles/peds
            pole_r = float(
                prop.get(
                    "pole_radius",
                    ent_dims.get("umbrella", {}).get("pole_radius", 0.05),
                )
            )
            poly = Point(x, y).buffer(pole_r, quad_segs=12)
        elif ptype == "island":
            r = float(prop.get("radius", dims.get("roads", {}).get("roundabout", {}).get("island_radius", 7.5)))
            poly = Point(x, y).buffer(r, quad_segs=32)
        else:
            spec = ent_dims.get(ptype, {})
            length = float(prop.get("length", spec.get("length", 1.0)))
            width = float(prop.get("width", spec.get("width", spec.get("depth", 1.0))))
            poly = make_obb(x, y, heading, length, width)

        obstacles.append((pid, ptype, poly, poly.bounds))
    return obstacles


def verify_scenario(
    code: str,
    geom: dict[str, Any],
    traj: dict[str, Any],
    dims: dict[str, Any],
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

    # Map actor id -> (type, length, width)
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
    min_clearance = float("inf")
    failures: list[str] = []
    missing_frames = False

    policies_data = traj.get("policies", {})
    for pol in POLICIES:
        pdata = policies_data.get(pol)
        if not pdata:
            missing_frames = True
            failures.append(f"({code}, {pol}, frame=-, missing_policy, -)")
            continue
        frames = pdata.get("frames", [])
        if len(frames) != EXPECTED_FRAMES:
            missing_frames = True
            failures.append(
                f"({code}, {pol}, frame=count, expected={EXPECTED_FRAMES}, got={len(frames)})"
            )

        for f_idx, fr in enumerate(frames):
            entities = fr.get("entities", [])
            dyn_polys: list[tuple[str, str, Polygon, tuple[float, float, float, float]]] = []
            for ent in entities:
                eid = str(ent["id"])
                if eid in actor_map:
                    atype, length, width = actor_map[eid]
                else:
                    atype = str(ent.get("type", "sedan"))
                    spec = ent_dims.get(atype, {})
                    length = float(spec.get("length", 4.55))
                    width = float(spec.get("width", 1.85))
                poly = make_obb(
                    float(ent["x"]),
                    float(ent["y"]),
                    float(ent["heading"]),
                    length,
                    width,
                )
                dyn_polys.append((eid, atype, poly, poly.bounds))

            n = len(dyn_polys)
            # 1a. Dynamic-Dynamic OBB checks
            for i in range(n):
                id_a, _, poly_a, b_a = dyn_polys[i]
                for j in range(i + 1, n):
                    id_b, _, poly_b, b_b = dyn_polys[j]
                    if not bbox_disjoint(b_a, b_b, pad=0.0):
                        area = poly_a.intersection(poly_b).area
                        if area > AREA_TOL:
                            overlap_count += 1
                            if len(failures) < 12:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, {id_b}) overlap={area:.4f}m2"
                                )
                            min_clearance = 0.0
                            continue
                    # Only compute exact distance if bboxes are within current min_clearance
                    if min_clearance > 0.0 and not bbox_disjoint(b_a, b_b, pad=min(min_clearance, 5.0)):
                        d = poly_a.distance(poly_b)
                        if d < min_clearance:
                            min_clearance = d

            # 1b. Dynamic-Static OBB checks
            for id_a, _, poly_a, b_a in dyn_polys:
                for sid, _, poly_s, b_s in static_obs:
                    if not bbox_disjoint(b_a, b_s, pad=0.0):
                        area = poly_a.intersection(poly_s).area
                        if area > AREA_TOL:
                            overlap_count += 1
                            if len(failures) < 12:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, static:{sid}) overlap={area:.4f}m2"
                                )
                            min_clearance = 0.0
                            continue
                    if min_clearance > 0.0 and not bbox_disjoint(b_a, b_s, pad=min(min_clearance, 5.0)):
                        d = poly_a.distance(poly_s)
                        if d < min_clearance:
                            min_clearance = d

            # 2. Off-road and forbidden zone checks
            for id_a, atype, poly_a, b_a in dyn_polys:
                allowed = ped_walkable_union if atype in PED_TYPES else drivable_poly
                if not allowed.covers(poly_a):
                    outside_area = poly_a.difference(allowed).area
                    if outside_area > AREA_TOL:
                        off_road_count += 1
                        if len(failures) < 12:
                            failures.append(
                                f"({code}, {pol}, frame={f_idx}, {id_a}, off_road) outside={outside_area:.4f}m2"
                            )

                for fz_id, fz_poly, fz_b in forbidden_zones:
                    if not bbox_disjoint(b_a, fz_b, pad=0.0):
                        fz_area = poly_a.intersection(fz_poly).area
                        if fz_area > AREA_TOL:
                            off_road_count += 1
                            if len(failures) < 12:
                                failures.append(
                                    f"({code}, {pol}, frame={f_idx}, {id_a}, forbidden:{fz_id}) area={fz_area:.4f}m2"
                                )

    if min_clearance == float("inf"):
        min_clearance = 99.99

    passed = (overlap_count == 0) and (off_road_count == 0) and (not missing_frames)
    return {
        "code": code,
        "passed": passed,
        "overlaps": overlap_count,
        "off_road": off_road_count,
        "min_clearance_m": min_clearance,
        "failures": failures,
    }


def main() -> int:
    dim_path = WEB_DIM_PATH if WEB_DIM_PATH.exists() else CONSTANTS_DIM_PATH
    if not dim_path.exists():
        print(f"ERROR: dimensions.json not found at {WEB_DIM_PATH} or {CONSTANTS_DIM_PATH}")
        return 1
    if not ROAD_GEOM_PATH.exists():
        print(f"ERROR: road_geometries.json not found at {ROAD_GEOM_PATH}")
        return 1

    dims = load_json(dim_path)
    if CONSTANTS_DIM_PATH.exists() and WEB_DIM_PATH.exists():
        const_dims = load_json(CONSTANTS_DIM_PATH)
        if const_dims != dims:
            print("WARNING: constants/dimensions.json differs from web/public/data/dimensions.json")

    metric_errors = check_metric_ratios(dims)
    metric_ratio_valid = len(metric_errors) == 0

    road_geoms = load_json(ROAD_GEOM_PATH)
    scenarios_map: dict[str, dict[str, Any]] = {}
    if SCENARIOS_PATH.exists():
        sc_raw = load_json(SCENARIOS_PATH)
        sc_list = sc_raw.get("scenarios", sc_raw) if isinstance(sc_raw, dict) else sc_raw
        if isinstance(sc_list, list):
            for item in sc_list:
                if isinstance(item, dict) and "code" in item:
                    scenarios_map[item["code"]] = item

    print("=" * 72)
    print("TAIWAN TAD 40-SCENARIO METRIC PHYSICS HARD-GATE AUDIT (SHAPELY OBB)")
    print("=" * 72)
    print(f"{'CODE':<6} | {'STATUS':<6} | {'OVERLAPS':>8} | {'OFF_ROAD':>8} | {'MIN_CLEAR_M':>11}")
    print("-" * 72)

    results: list[dict[str, Any]] = []
    total_overlaps = 0
    total_off_road = 0
    s11_traj: dict[str, Any] | None = None
    s11_res: dict[str, Any] | None = None

    for idx in range(1, 41):
        code = f"S{idx:02d}"
        traj_path = TRAJ_DIR / f"{code}.json"
        if code not in road_geoms or not traj_path.exists():
            res = {
                "code": code,
                "passed": False,
                "overlaps": -1,
                "off_road": -1,
                "min_clearance_m": 0.0,
                "failures": [
                    f"({code}, -, -, missing_data, geom={code in road_geoms}, traj={traj_path.exists()})"
                ],
            }
        else:
            traj = load_json(traj_path)
            res = verify_scenario(code, road_geoms[code], traj, dims)
            if code == "S11":
                s11_traj = traj
                s11_res = res

        results.append(res)
        if res["overlaps"] > 0:
            total_overlaps += res["overlaps"]
        if res["off_road"] > 0:
            total_off_road += res["off_road"]

        status = "PASS" if res["passed"] else "FAIL"
        print(
            f"{code:<6} | {status:<6} | {res['overlaps']:>8} | {res['off_road']:>8} | {res['min_clearance_m']:>11.3f}"
        )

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

    pass_count = sum(1 for r in results if r["passed"])
    if not skewed_ok and s11_res and s11_res["passed"]:
        s11_res["passed"] = False
        pass_count -= 1

    print("-" * 72)
    print(f"overlap_count                      : {total_overlaps}")
    print(f"off_road_or_forbidden_zone_count   : {total_off_road}")
    print(f"metric_ratio_valid                 : {metric_ratio_valid}")
    print(f"skewed_offset_intersection_verified: {skewed_ok}")

    if metric_errors:
        print("\n[METRIC RATIO ERRORS]")
        for e in metric_errors:
            print(f"  - {e}")

    if s11_errors:
        print("\n[S11 SKEWED OFFSET INTERSECTION ERRORS]")
        for e in s11_errors:
            print(f"  - {e}")

    any_failures = [r for r in results if r["failures"]]
    if any_failures:
        print("\n[FAILURE DETAILS (up to 12 per scenario)]")
        for r in any_failures:
            for msg in r["failures"]:
                print(f"  {msg}")

    all_pass = (
        pass_count == 40
        and total_overlaps == 0
        and total_off_road == 0
        and metric_ratio_valid
        and skewed_ok
    )
    print("=" * 72)
    if all_pass:
        print("FINAL VERDICT: 40/40 PASS")
        return 0
    else:
        print(f"FINAL VERDICT: {pass_count}/40 PASS (FAIL)")
        return 1


if __name__ == "__main__":
    sys.exit(main())
