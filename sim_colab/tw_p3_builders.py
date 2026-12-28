#!/usr/bin/env python3
"""
P3 Authentic Taiwan Scenario Builders (1:1 Metric anchored on 2025 Tesla Model Y: 4.79m x 1.92m x 1.62m).

Replaces redundant street clones across S01..S40 with 10 high-value localized Taiwan road scenarios:
  - S01: tw_standard_4way_signal        (Neihu/Zuoying 3-5 signal 4-way divided junction, zero parked leg cars)
  - S02: river_bridge_liling            (Liling-type long river bridge, physical car/scooter divider, emergency bay)
  - S06: asymmetric_alley_pole_310      (Asymmetric narrow alley: 1 corner car + protruding utility pole, zero 4-way sym)
  - S16: hillside_8pct_skew_junction    (8% grade sloped skewed junction with real z(s) elevation & pitch)
  - S20: freeway_stop_and_go_jam        (3-lane freeway stop-and-go braking waves + late exit ramp cut-in)
  - S25: road_crash_incident_bypass     (Two skewed hazard-flashing crashed cars + triangle/cones + authorized bypass)
  - S32: night_market_barricade_dropoff (Pedestrianized night market barricade + perimeter alley drop-off bay)
  - S33: spiral_parking_ramp_3d         (Helical multi-story parking ramp with real z(s) elevation & pitch)
  - S39: surface_parking_lot_250        (2.50m x 5.50m surface parking lot + backing-out blind spot + shopper dart)
  - S40: rural_ultra_narrow_farm_300    (3.05m single-car Taiwan rural farm road, NO highway passing bay, junction turnout)
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Tuple

import numpy as np
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

import tw_road_standard as trs


def build_tw_standard_4way_signal(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S01: Standard Taiwan Neihu/Zuoying 4-way symmetric 3.25m multi-aspect signalized junction (ZERO parked leg cars, ZERO crosswalk island)."""
    bounds = {"minX": -34.0, "maxX": 34.0, "minY": -30.0, "maxY": 30.0}
    bbox = box(-34.0, -30.0, 34.0, 30.0)
    arm_w = trs.STANDARD_4LANE_ARM_WIDTH_M  # 13.00m strictly symmetric (4 x 3.25m equal lanes)

    ew_arm = mp.make_road_rect(-34.0, 0.0, 34.0, 0.0, arm_w)
    ns_arm = mp.make_road_rect(0.0, -30.0, 0.0, 30.0, arm_w)
    drivable = mp.fillet_union([ew_arm, ns_arm], bbox, fillet_r=3.5)
    sidewalks = mp.sidewalk_bands_from_drivable(drivable, bbox, 2.4)

    # Strictly symmetric 3.25m lane centerlines (+-1.625m inner fast, +-4.875m outer mixed)
    ego_pts = mp.make_line_pts((-31.0, -1.625), (31.0, -1.625), 110)
    vehe_pts = mp.make_line_pts((31.0, 1.625), (-31.0, 1.625), 110)
    vehs_pts = mp.make_line_pts((1.625, -27.5), (1.625, 27.5), 100)
    vehn_pts = mp.make_line_pts((-1.625, 27.5), (-1.625, -27.5), 100)
    scoot1_pts = mp.make_line_pts((-23.5, -4.875), (31.0, -4.875), 100)
    scoot2_pts = mp.make_line_pts((31.0, 4.875), (-31.0, 4.875), 100)
    ped_pts = mp.make_line_pts((16.0, -8.2), (16.0, 8.2), 65)

    cw = dims["roads"]["crosswalk"]
    cw_len = max(3.8, float(cw.get("length", 3.8)))
    crosswalks, markings, precomputed_tw = trs.build_standard_4way_intersection_markings(
        code=code,
        arm_w=arm_w,
        ext_x=34.0,
        ext_y=30.0,
        cw_x=16.0,
        cw_y=15.0,
        cw_len=cw_len,
        include_two_stage=True,
        include_no_moto=True,
    )

    # ZERO parked cars on any of the 4 legs; only clean corner urban street furniture outside curbs
    static_props = [
        mp.make_prop("TREE_NE", "tree", 22.5, 8.8, dims, 0.0, "foliage"),
        mp.make_prop("TREE_SW", "tree", -22.5, -8.8, dims, 0.0, "foliage"),
        mp.make_prop("BUS_SHELT_NW", "bus_shelter", -24.0, 8.6, dims, 0.0, "glass"),
        mp.make_prop("ARC_SE", "arcade_pillar", 22.0, -8.5, dims, 0.0, "concrete"),
    ]

    lanes = [
        {"id": "L_WE_FAST", "kind": "urban_fast", "width": 3.25, "centerline": mp.subsample_polyline(ego_pts, 6)},
        {"id": "L_EW_FAST", "kind": "urban_fast", "width": 3.25, "centerline": mp.subsample_polyline(vehe_pts, 6)},
        {"id": "L_SN_FAST", "kind": "urban_fast", "width": 3.25, "centerline": mp.subsample_polyline(vehs_pts, 6)},
        {"id": "L_NS_FAST", "kind": "urban_fast", "width": 3.25, "centerline": mp.subsample_polyline(vehn_pts, 6)},
        {"id": "L_WE_MIX", "kind": "urban_mixed", "width": 3.25, "centerline": mp.subsample_polyline(scoot1_pts, 6)},
        {"id": "L_EW_MIX", "kind": "urban_mixed", "width": 3.25, "centerline": mp.subsample_polyline(scoot2_pts, 6)},
    ]

    meter_annotations = [
        {"p1": [-26.0, -3.25], "p2": [-26.0, 0.0], "label": "3.25 m 等寬車道", "label_en": "3.25 m uniform lane"},
        {"p1": [-20.95, -3.25], "p2": [-18.15, -3.25], "label": "2.80 m 機車停等區", "label_en": "2.80 m scooter stop box"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": crosswalks,
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "tw_standard_4way_signal",
            "clear_width_m": arm_w,
            "total_width_m": arm_w,
            "signal_aspects": 5,
            "precomputed_tw_markings": precomputed_tw,
        },
    }

    # EGO & VEH_E hold cleanly behind their car stop lines (x=+-20.95 -> center +-24.6 -> stop_s=6.4, bumper >= 1.25m behind)
    # Orthogonal VEH_S/VEH_N hold cleanly behind stop lines (y=+-19.95 -> center +-23.7 -> stop_s=3.8)
    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 5.2, s_init=0.8, priority=2, stop_s=6.4, can_reverse=False),
        mp.ActorSpec("VEH_E", "sedan", "human", "東向對向轎車", "Westbound Opposing Sedan", mp.SplinePath(vehe_pts), 5.4, s_init=0.8, priority=3, stop_s=6.4, start_delay=2.4),
        mp.ActorSpec("VEH_S", "taxi", "human", "南向停等計程車", "South-Approach Waiting Taxi", mp.SplinePath(vehs_pts), 4.8, s_init=0.6, priority=3, stop_s=3.8, start_delay=8.2),
        mp.ActorSpec("VEH_N", "suv", "human", "北向停等休旅車", "North-Approach Waiting SUV", mp.SplinePath(vehn_pts), 4.6, s_init=0.6, priority=3, stop_s=3.8, start_delay=8.5),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "停等區領先起步機車", "Lead-Launch Stop-Box Scooter", mp.SplinePath(scoot1_pts), 6.2, s_init=3.6, priority=1),
        mp.ActorSpec("SCOOT_2", "scooter", "scooter", "對向慢車道機車", "Opposing Slow-Lane Scooter", mp.SplinePath(scoot2_pts), 5.8, s_init=2.5, priority=1),
        mp.ActorSpec("PED_1", "pedestrian", "pedestrian", "東側斑馬線行人", "East Crosswalk Pedestrian", mp.SplinePath(ped_pts), 1.30, s_init=0.5, priority=0, is_ped=True, start_delay=0.8),
    ]

    bp = mp.make_blueprint("tw_standard_4way_signal", "urban_arterial_4way", arm_w, arm_w, 4)
    meta_ctx = {
        "conflict_mode": "multi_leg",
        "primary_partner": "VEH_S",
        "wait_cycle": [["EGO", "VEH_S"], ["EGO", "PED_1"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "urban_arterial_4way",
            "clear_width_m": arm_w,
            "lane_width_m": 3.25,
            "summary": "標準台灣四線等寬大十字路口（3.25m 對稱車道、3–5 燈懸臂號誌、四向機車停等區與兩段式待轉區）",
            "summary_en": "Standard Taiwan symmetric 4-lane signalized intersection (3.25 m equal lanes, 3-5 aspect signals, 4-way scooter stop boxes & two-stage turn boxes)",
        },
    }
    return geom, actors, meta_ctx


def build_river_bridge_liling(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S02: Authentic Kaohsiung-Pingtung Liling Bridge (2 x 3.25m car lanes + 1 x 2.25m outermost white-line motorcycle lane; NO concrete car/scooter divider, NO left bay, NO traffic lights)."""
    bounds = {"minX": -38.0, "maxX": 38.0, "minY": -6.2, "maxY": 6.4}
    # Same-direction carriageway: total width 8.75m = fast car [1.10, 4.35] + slow car [-2.15, 1.10] + outer scooter [-4.40, -2.15]
    drivable = box(-38.0, -4.40, 38.0, 4.35)
    sidewalks: List[List[List[float]]] = []
    # Bridge median barrier (north y=+4.65) and outer parapet (south y=-4.65) are rendered structurally by LilingBridgeStructure strictly outside drivable!
    static_props: List[Dict[str, Any]] = []

    # Bridge weave: EGO enters slow car lane (y=-0.525) and smoothly changes to fast lane (y=+2.725) past slow truck
    ego_pts = mp.catmull_rom_chain([
        (-34.0, -0.525), (-20.0, -0.525), (-11.0, 0.55), (-2.0, 2.725), (14.0, 2.725), (34.0, 2.725)
    ])
    truck_pts = mp.make_line_pts((-14.0, -0.525), (34.0, -0.525), 100)
    suv_pts = mp.make_line_pts((-12.0, 2.725), (34.5, 2.725), 100)
    taxi_pts = mp.make_line_pts((-34.5, 2.725), (34.0, 2.725), 100)
    scoot1_pts = mp.make_line_pts((-32.0, -3.275), (34.0, -3.275), 100)
    scoot2_pts = mp.make_line_pts((-20.0, -3.275), (34.5, -3.275), 100)

    lanes = [
        {"id": "L_BRG_FAST", "kind": "bridge_fast", "width": 3.25, "centerline": [[-38.0, 2.725], [38.0, 2.725]]},
        {"id": "L_BRG_SLOW", "kind": "bridge_slow", "width": 3.25, "centerline": [[-38.0, -0.525], [38.0, -0.525]]},
        {"id": "L_BRG_SCOOT", "kind": "bridge_scooter", "width": 2.25, "centerline": [[-38.0, -3.275], [38.0, -3.275]]},
        {"id": "L_BRG_MERGE", "kind": "bridge_weave", "width": 3.25, "centerline": mp.subsample_polyline(ego_pts, 5)},
    ]
    markings = [
        # Dashed divider between the two 3.25m car lanes
        {"kind": "dashed", "points": [[-38.0, 1.10], [38.0, 1.10]]},
        # Solid white line ONLY separating slow car lane & 2.25m outermost motorcycle lane (NO concrete divider!)
        {"kind": "solid", "points": [[-38.0, -2.15], [38.0, -2.15]]},
        # Outer solid edge lines
        {"kind": "solid", "points": [[-38.0, 4.20], [38.0, 4.20]]},
        {"kind": "solid", "points": [[-38.0, -4.25], [38.0, -4.25]]},
    ]
    precomputed_tw = [
        {
            "id": f"TWM_BRG_SCOOT_{code}",
            "kind": "slow_vehicle_lane",
            "x": 0.0, "y": -3.275, "heading": 0.0,
            "width": 2.25, "length": 64.0,
            "points": [[-32.0, -2.15], [32.0, -2.15]],
            "label": "機慢車道",
        }
    ]
    meter_annotations = [
        {"p1": [-24.0, 1.10], "p2": [-24.0, 4.35], "label": "3.25 m 汽車快車道", "label_en": "3.25 m bridge car lane"},
        {"p1": [-24.0, -4.40], "p2": [-24.0, -2.15], "label": "2.25 m 外側白實線機車道", "label_en": "2.25 m white-line scooter lane"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "river_bridge_liling",
            "structure_type": "river_bridge",
            "clear_width_m": 8.75,
            "total_width_m": 8.75,
            "has_physical_scooter_divider": False,
            "precomputed_tw_markings": precomputed_tw,
        },
    }

    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 6.4, s_init=1.5, v_init=5.4, priority=2, turn_signal_window=(14.0, 32.0, 1)),
        mp.ActorSpec("TRUCK_1", "heavy_truck", "truck", "橋面慢車道大貨車", "Bridge Slow-Lane Heavy Truck", mp.SplinePath(truck_pts), 4.6, s_init=0.5, v_init=4.4, priority=1),
        mp.ActorSpec("SUV_1", "suv", "human", "橋面快車道前車", "Bridge Fast-Lane Lead SUV", mp.SplinePath(suv_pts), 7.2, s_init=4.0, v_init=6.8, priority=1),
        mp.ActorSpec("TAXI_1", "taxi", "human", "橋頭匯流計程車", "Bridgehead Merging Taxi", mp.SplinePath(taxi_pts), 5.6, s_init=0.0, v_init=4.8, priority=3, start_delay=2.4),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "外側機車道騎士 1", "Outer Scooter-Lane Rider 1", mp.SplinePath(scoot1_pts), 6.0, s_init=2.0, v_init=5.6, priority=1),
        mp.ActorSpec("SCOOT_2", "scooter", "scooter", "外側機車道騎士 2", "Outer Scooter-Lane Rider 2", mp.SplinePath(scoot2_pts), 5.8, s_init=4.0, v_init=5.4, priority=1),
    ]

    bp = mp.make_blueprint("river_bridge_liling", "river_bridge", 8.75, 8.75, 3)
    meta_ctx = {
        "conflict_mode": "ramp_merge",
        "primary_partner": "TRUCK_1",
        "wait_cycle": [["EGO", "TRUCK_1"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "river_bridge",
            "clear_width_m": 8.75,
            "lane_width_m": 3.25,
            "summary": "里嶺大橋型跨河長橋：2 條 3.25m 汽車道＋1 條 2.25m 外側白實線機車道，無實體汽機車分隔島與左側避車彎",
            "summary_en": "Liling Bridge archetype: two 3.25 m car lanes + one 2.25 m outermost white-line scooter lane (no physical scooter divider or left pull-over bay)",
        },
    }
    return geom, actors, meta_ctx


def build_asymmetric_alley_pole_310(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S06: Authentic Taiwan asymmetric narrow alley (1 single-side parked car + protruding utility pole + arcade recess)."""
    bounds = {"minX": -26.0, "maxX": 26.0, "minY": -24.0, "maxY": 24.0}
    bbox = box(-26.0, -24.0, 26.0, 24.0)
    ew_arm = mp.make_road_rect(-26.0, 0.0, 26.0, 0.0, 6.40)
    ns_arm = mp.make_road_rect(0.0, -24.0, 0.0, 24.0, 5.80)
    # Asymmetric northwest curbside parking pocket (only ONE corner!)
    nw_pocket = box(-22.0, 2.8, -11.5, 4.7)
    drivable = mp.fillet_union([ew_arm, ns_arm, nw_pocket], bbox, fillet_r=3.0)
    sidewalks = mp.sidewalk_bands_from_drivable(drivable, bbox, 2.2)

    # STRICTLY ASYMMETRIC: 1 parked car in NW pocket + protruding utility_pole_box on SE curb + arcade pillars!
    static_props = [
        mp.make_prop("PARK_NW_BLIND", "suv", -16.5, 3.65, dims, math.pi, "charcoal"),
        mp.make_prop("POLE_SE", "utility_pole_box", 10.8, -3.55, dims, 0.0, "concrete", length=0.95, width=0.85, height=4.2),
        mp.make_prop("ARC_SW", "arcade_pillar", -9.5, -4.3, dims, 0.0, "concrete"),
        mp.make_prop("ARC_NE", "arcade_pillar", 9.5, 4.3, dims, 0.0, "concrete"),
        mp.make_prop("MIRROR_NW", "convex_mirror", -4.2, 4.3, dims, -math.pi / 4, "orange"),
    ]

    # Strict keep-right lanes (ZERO wrong-way swerve!)
    ego_pts = mp.make_line_pts((-23.5, -1.55), (23.5, -1.55), 95)
    vehe_pts = mp.make_line_pts((23.5, 1.55), (-23.5, 1.55), 95)
    vehs_pts = mp.make_line_pts((1.45, -21.5), (1.45, 21.5), 90)
    scoot_pts = mp.make_line_pts((-1.45, 21.5), (-1.45, -21.5), 90)
    ped_pts = mp.make_line_pts((-14.0, -4.35), (12.0, -4.35), 50)

    lanes = [
        {"id": "L_ALLEY_WE", "kind": "alley", "width": 3.15, "centerline": mp.subsample_polyline(ego_pts, 6)},
        {"id": "L_ALLEY_EW", "kind": "alley", "width": 3.15, "centerline": mp.subsample_polyline(vehe_pts, 6)},
        {"id": "L_ALLEY_SN", "kind": "alley", "width": 2.90, "centerline": mp.subsample_polyline(vehs_pts, 6)},
        {"id": "L_ALLEY_NS", "kind": "alley", "width": 2.90, "centerline": mp.subsample_polyline(scoot_pts, 6)},
    ]
    markings = [
        {"kind": "stop_line", "points": [[-6.0, -3.05], [-6.0, -0.15]]},
        {"kind": "stop_line", "points": [[6.0, 0.15], [6.0, 3.05]]},
        {"kind": "stop_line", "points": [[0.15, -6.0], [2.75, -6.0]]},
        {"kind": "red_line", "points": [[6.5, -3.08], [24.0, -3.08]]},
    ]
    meter_annotations = [
        {"p1": [10.8, -3.10], "p2": [10.8, 3.10], "label": "3.10 m 淨寬（電線桿凸出）", "label_en": "3.10 m clear (utility pole protrusion)"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {"blueprint_id": "asymmetric_alley_pole_310", "clear_width_m": 3.10, "total_width_m": 6.40},
    }

    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 3.7, s_init=2.0, priority=2, stop_s=13.6, can_reverse=True, reverse_min_s=10.5),
        mp.ActorSpec("VEH_E", "sedan", "human", "雨夜對向轎車", "Rainy-Night Oncoming Sedan", mp.SplinePath(vehe_pts), 3.8, s_init=3.5, priority=1, stop_s=13.6),
        mp.ActorSpec("VEH_S", "taxi", "human", "探頭盲匯計程車", "Creep-and-Peek Side-Alley Taxi", mp.SplinePath(vehs_pts), 3.5, s_init=3.0, priority=3, stop_s=11.8),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "北向雨夜機車", "Rainy-Night Northbound Scooter", mp.SplinePath(scoot_pts), 4.8, s_init=8.0, priority=1, start_delay=0.0),
        mp.ActorSpec("PED_1", "pedestrian", "pedestrian", "騎樓避雨行人", "Arcade Pedestrian", mp.SplinePath(ped_pts), 1.15, s_init=0.5, priority=0, is_ped=True),
    ]

    bp = mp.make_blueprint("asymmetric_alley_pole_310", "narrow_alley", 6.40, 3.10, 2)
    meta_ctx = {
        "conflict_mode": "4way_deadlock",
        "primary_partner": "VEH_S",
        "wait_cycle": [["EGO", "VEH_S"], ["VEH_S", "VEH_E"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "narrow_alley",
            "clear_width_m": 3.10,
            "lane_width_m": 3.15,
            "summary": "台灣不對稱窄巷（單側盲區臨停車＋台電電線桿凸出＋騎樓退縮，雨夜反光）",
            "summary_en": "Taiwan asymmetric narrow alley (single-side blind parked SUV + protruding utility pole + arcade recess in rainy night)",
        },
    }
    return geom, actors, meta_ctx


def build_hillside_8pct_skew_junction(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S16: 8% grade sloped 70-deg hillside skewed intersection with continuous road elevation z(x) & grounded vehicles/pedestrians."""
    slope_origin_x = -34.0
    bounds = {"minX": -34.0, "maxX": 34.0, "minY": -26.0, "maxY": 26.0}
    bbox = box(-34.0, -26.0, 34.0, 26.0)
    main_w = 7.40
    side_w = 6.80
    skew_ang = math.radians(70.0)

    main_arm = mp.make_road_rect(-34.0, 0.0, 34.0, 0.0, main_w)
    leg_ne = mp.make_ray_rect(0.0, 0.0, skew_ang, 30.0, side_w)
    leg_sw = mp.make_ray_rect(0.0, 0.0, skew_ang + math.pi, 30.0, side_w)
    drivable = mp.fillet_union([main_arm, leg_ne, leg_sw], bbox, fillet_r=3.6)
    sidewalks = mp.sidewalk_bands_from_drivable(drivable, bbox, 2.2)

    ego_pts = mp.make_line_pts((-30.0, -1.85), (30.0, -1.85), 110)  # Uphill 8% (+X)
    opp_pts = mp.make_line_pts((30.0, 1.85), (-30.0, 1.85), 110)    # Downhill -8% (-X)
    dx, dy = math.cos(skew_ang), math.sin(skew_ang)
    rx, ry = dy, -dx  # Right-hand lane heading NE (+dx, +dy)
    side_sn_pts = mp.make_line_pts((-dx * 23.0 + rx * 1.65, -dy * 23.0 + ry * 1.65), (dx * 23.0 + rx * 1.65, dy * 23.0 + ry * 1.65), 95)
    bike_pts = mp.make_line_pts((-30.0, -2.55), (30.0, -2.55), 110)
    # Grounded pedestrian walking along the 8% sloped south sidewalk (strictly grounded via z(x))
    ped_hill_pts = mp.make_line_pts((-20.0, -4.65), (-9.0, -4.65), 45)

    static_props = [
        mp.make_prop("GR_HILL1", "guardrail", -20.0, -4.15, dims, 0.0, "galvanized"),
        mp.make_prop("GR_HILL2", "guardrail", 20.0, -4.15, dims, 0.0, "galvanized"),
        mp.make_prop("MIRROR_HILL", "convex_mirror", 6.2, 5.2, dims, -3 * math.pi / 4, "orange"),
        mp.make_prop("TREE_H1", "tree", -16.0, 6.4, dims, 0.0, "foliage"),
        mp.make_prop("TREE_H2", "tree", 18.0, 6.8, dims, 0.0, "foliage"),
    ]
    lanes = [
        {"id": "L_HILL_UP", "kind": "hillside_uphill", "width": 3.70, "centerline": mp.subsample_polyline(ego_pts, 6)},
        {"id": "L_HILL_DN", "kind": "hillside_downhill", "width": 3.70, "centerline": mp.subsample_polyline(opp_pts, 6)},
        {"id": "L_HILL_SKEW", "kind": "hillside_skew", "width": 3.40, "centerline": mp.subsample_polyline(side_sn_pts, 6)},
    ]
    markings = [
        {"kind": "double_yellow", "points": [[-34.0, 0.0], [-8.5, 0.0]]},
        {"kind": "double_yellow", "points": [[8.5, 0.0], [34.0, 0.0]]},
        {"kind": "stop_line", "points": [[-9.5, -3.55], [-9.5, -0.15]]},
        {"kind": "stop_line", "points": [[9.5, 0.15], [9.5, 3.55]]},
    ]
    meter_annotations = [
        {"p1": [-20.0, -3.70], "p2": [-20.0, 3.70], "label": "8.0% 山坡縱坡 · 70° 斜交", "label_en": "8.0% hillside grade · 70 deg skew"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "hillside_8pct_skew_junction",
            "clear_width_m": main_w,
            "total_width_m": main_w,
            "grade_pct": 8.0,
            "slope_origin_x": slope_origin_x,
            "angle_deg": 70.0,
        },
    }

    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 上坡)", "TAD Autonomous Vehicle (EGO Uphill)", mp.SplinePath(ego_pts), 4.6, s_init=2.0, priority=2, stop_s=16.5, can_reverse=True, reverse_min_s=12.5),
        mp.ActorSpec("VEH_DN", "suv", "human", "下坡對向休旅車", "Downhill Oncoming SUV", mp.SplinePath(opp_pts), 5.0, s_init=4.5, priority=1, stop_s=16.5),
        mp.ActorSpec("VEH_SIDE", "taxi", "human", "斜岔探頭計程車", "Skewed-Leg Creep-and-Peek Taxi", mp.SplinePath(side_sn_pts), 4.2, s_init=2.5, priority=3, stop_s=12.0),
        mp.ActorSpec("BIKE_1", "bicycle", "bicycle", "山道爬坡單車", "Hillside Climbing Cyclist", mp.SplinePath(bike_pts), 2.8, s_init=17.0, priority=1),
        mp.ActorSpec("PED_HILL", "pedestrian", "pedestrian", "山坡路側行人", "Hillside Sidewalk Pedestrian", mp.SplinePath(ped_hill_pts), 1.05, s_init=0.4, priority=0, is_ped=True),
    ]

    bp = mp.make_blueprint("hillside_8pct_skew_junction", "mountain_curve", main_w, main_w, 2, angle_deg=70.0)
    bp["grade_pct"] = 8.0
    meta_ctx = {
        "conflict_mode": "skewed_offset",
        "primary_partner": "VEH_SIDE",
        "wait_cycle": [["EGO", "VEH_SIDE"], ["VEH_SIDE", "VEH_DN"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "mountain_curve",
            "clear_width_m": main_w,
            "lane_width_m": 3.70,
            "angle_deg": 70.0,
            "summary": "山坡 8% 縱坡 70° 斜交路口（連續坡面延伸至盡頭、車輛與行人全程貼地）",
            "summary_en": "8% grade hillside 70 deg skewed junction (continuous sloped surface to exit, grounded vehicles & pedestrian)",
        },
    }
    return geom, actors, meta_ctx


def build_freeway_stop_and_go_jam(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """
    S20: National Freeway 3-lane Stop-and-Go congestion with cascading brake lights & late exit-ramp cut-in.
    Taiwan right-hand traffic (eastbound +X):
      - Driver's LEFT (North, +Y): narrow 0.65m inner median safety strip ONLY [10.95, 11.60]
      - 3 mainline lanes: inner [7.30, 10.95], middle [3.65, 7.30], outer slow [0.00, 3.65]
      - Driver's RIGHT (South, -Y): authentic 3.00m outermost right shoulder [-3.00, 0.00] upstream of exit diverge,
        preserved as outer ramp shoulder + clean mainline gore buffer past bifurcation, with gantry posts set back >= 1.45m.
    """
    lane_w = float(dims["roads"]["freeway"]["lane_width"])      # 3.65
    shoulder_w = float(dims["roads"]["freeway"]["shoulder_width"])  # 3.00
    inner_strip_w = 0.65  # Narrow left/median clearance strip (NEVER a 3.00m left shoulder!)
    main_y_top = mp.r2(lane_w * 3.0 + inner_strip_w)  # 11.60
    bounds = {"minX": -38.0, "maxX": 38.0, "minY": -15.5, "maxY": 14.0}

    # Mainline (3 lanes + 0.65m left inner median strip)
    main_poly = box(-38.0, 0.0, 38.0, main_y_top)
    # Authentic 3.00m OUTER RIGHT SHOULDER on driver's right (South, y in [-3.00, 0.00]) before exit ramp bifurcation
    right_shoulder_west = box(-38.0, -shoulder_w, 4.0, 0.0)
    # Clean mainline outer buffer & shoulder continuation past exit gore nose
    main_shoulder_east = box(10.0, -1.35, 38.0, 0.0)
    # Diverging exit ramp branching smoothly south-east with outer right shoulder margin
    ramp_c = mp.catmull_rom_chain([(-4.0, 1.825), (4.5, 0.45), (14.5, -3.55), (26.0, -7.85), (38.0, -10.0)])
    ramp_poly = LineString(ramp_c).buffer(lane_w * 0.55, cap_style=2, join_style=1)
    # Outer right ramp shoulder strip running along the south side of the diverging exit ramp
    ramp_outer_sh_pts = [(p[0], p[1] - 1.55) for p in ramp_c[12:]]
    ramp_outer_sh = LineString(ramp_outer_sh_pts).buffer(1.45, cap_style=2, join_style=1)

    drivable = unary_union([
        main_poly, right_shoulder_west, main_shoulder_east, ramp_poly, ramp_outer_sh
    ]).intersection(box(-38.0, -14.2, 38.0, main_y_top)).buffer(0)
    if drivable.geom_type == "MultiPolygon":
        drivable = max(drivable.geoms, key=lambda g: g.area)

    # White-hatched exit gore cleanly tucked between mainline outer buffer (y = -0.35) & exit ramp inner edge (well clear of VEH_CUTIN!)
    gore_poly = Polygon([(16.5, -0.30), (37.2, -0.30), (37.2, -6.55), (25.2, -4.95)]).buffer(0)
    forbidden_zones = [{
        "id": "FZ_EXIT_GORE",
        "label": "交流道出口槽化禁行區",
        "label_en": "Exit Ramp Gore Forbidden Zone",
        "polygon": mp.poly_to_coords(gore_poly),
    }]

    static_props = [
        mp.make_prop("GR_FWY1", "guardrail", -22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FWY2", "guardrail", 0.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FWY3", "guardrail", 22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("JB_RSH1", "jersey_barrier", -28.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
        mp.make_prop("JB_RSH2", "jersey_barrier", -10.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
    ]

    # Stop-and-go 3-lane mainline + aggressive late cut-in from middle lane (y=5.475) -> exit ramp!
    y_slow = 1.825
    y_mid = 5.475
    y_inner = 9.125
    slow_pts = mp.make_line_pts((-34.0, y_slow), (34.0, y_slow), 110)
    mid_pts = mp.make_line_pts((-34.0, y_mid), (34.0, y_mid), 110)
    inner_pts = mp.make_line_pts((-34.0, y_inner), (34.0, y_inner), 110)
    cutin_pts = mp.catmull_rom_chain([
        (-28.0, y_mid), (-14.0, y_mid), (-6.0, 4.15), (0.5, 1.825), (8.0, -0.85), (18.5, -5.25), (33.5, -9.55)
    ])

    lanes = [
        {"id": "L_FWY_INNER", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_inner], [34.0, y_inner]]},
        {"id": "L_FWY_MID", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_mid], [34.0, y_mid]]},
        {"id": "L_FWY_SLOW", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_slow], [34.0, y_slow]]},
        {"id": "L_EXIT_CUTIN", "kind": "freeway_exit", "width": lane_w, "centerline": mp.subsample_polyline(cutin_pts, 5)},
    ]
    markings = [
        # Lane dividers between 3 mainline lanes
        {"kind": "dashed", "points": [[-38.0, lane_w], [38.0, lane_w]]},
        {"kind": "dashed", "points": [[-38.0, lane_w * 2.0], [38.0, lane_w * 2.0]]},
        # Left (North) inner median solid edge line (only 0.65m strip beyond it)
        {"kind": "solid", "points": [[-38.0, lane_w * 3.0], [38.0, lane_w * 3.0]]},
        # Right (South) outer lane / right-shoulder solid line (dashed across exit ramp opening [-4..+14])
        {"kind": "solid", "points": [[-38.0, 0.0], [-4.5, 0.0]]},
        {"kind": "dashed", "points": [[-4.5, 0.0], [14.5, 0.0]]},
        {"kind": "solid", "points": [[14.5, 0.0], [38.0, 0.0]]},
        # Outer right shoulder curb line (y = -2.88) upstream of exit diverge
        {"kind": "solid", "points": [[-38.0, -shoulder_w + 0.12], [-4.5, -shoulder_w + 0.12]]},
        {"kind": "gore_hatch", "points": mp.poly_to_coords(gore_poly)},
    ]
    gore_inner = gore_poly.buffer(-0.08)
    for gx in range(17, 39, 3):
        stripe = LineString([(float(gx), -0.1), (float(gx + 3.2), -7.0)]).intersection(gore_inner)
        if not stripe.is_empty and stripe.geom_type == "LineString" and stripe.length >= 0.4:
            markings.append({"kind": "gore_hatch", "points": [[mp.r2(p[0]), mp.r2(p[1])] for p in stripe.coords]})

    # Authentic Taiwan meter annotations: 3.65m mainline lane + 3.00m OUTER RIGHT SHOULDER on South (-Y)!
    meter_annotations = [
        {"p1": [-24.0, lane_w], "p2": [-24.0, lane_w * 2.0], "label": "3.65 m 國道主線車道", "label_en": "3.65 m freeway lane"},
        {"p1": [-20.0, -shoulder_w], "p2": [-20.0, 0.0], "label": "3.00 m 外側路肩", "label_en": "3.00 m right shoulder"},
    ]

    # Gantry positioned upstream at x=-16.0 (strictly clear of exit ramp diverge) with >= 1.45m off-road tower setback!
    gantry_x = -16.0
    gantry_posts = [[gantry_x, mp.r2(main_y_top + 1.45)], [gantry_x, mp.r2(-shoulder_w - 1.45)]]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": [],
        "forbidden_zones": forbidden_zones,
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "freeway_stop_and_go_jam",
            "highway_subcategory": "stop_and_go_wave",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "total_width_m": mp.r2(lane_w * 3.0 + shoulder_w),
            "lane_width_m": lane_w,
            "shoulder_width_m": shoulder_w,
            "shoulder_side": "right",
            "gantry_x": gantry_x,
            "gantry_posts": gantry_posts,
            "density_modes": ["low", "high"],
            "default_density": "high",
        },
    }

    # Dense stop-and-go jam convoy + late exit-ramp cut-in SUV
    actors = [
        mp.ActorSpec("VEH_LEAD", "sedan", "human", "外線塞車前車", "Slow-Lane Jam Lead Sedan", mp.SplinePath(slow_pts), 2.9, s_init=32.0, v_init=2.2, priority=1, stop_s=45.5),
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(slow_pts), 3.1, s_init=12.0, v_init=2.4, priority=2, stop_s=28.0),
        mp.ActorSpec("VEH_CUTIN", "suv", "human", "出口臨近插隊休旅車", "Late Exit-Ramp Cut-In SUV", mp.SplinePath(cutin_pts), 4.0, s_init=12.0, v_init=3.4, priority=1, turn_signal_window=(14.0, 42.0, 1)),
        mp.ActorSpec("VEH_REAR", "taxi", "human", "後方塞車跟車計程車", "Trailing Jam Taxi", mp.SplinePath(slow_pts), 3.0, s_init=1.0, v_init=2.2, priority=3, stop_s=18.0),
        mp.ActorSpec("VEH_MID1", "sedan", "human", "中線緩行轎車", "Middle-Lane Creeping Sedan", mp.SplinePath(mid_pts), 3.2, s_init=36.0, v_init=2.4, priority=1, stop_s=49.0),
        mp.ActorSpec("TRUCK_1", "work_truck", "truck", "內側塞車貨車", "Inner-Lane Jam Truck", mp.SplinePath(inner_pts), 3.1, s_init=22.0, v_init=2.4, priority=1, stop_s=42.0),
        mp.ActorSpec("VEH_IN2", "suv", "human", "內側尾隨休旅車", "Inner-Lane Trailing SUV", mp.SplinePath(inner_pts), 3.2, s_init=6.0, v_init=2.4, priority=2, stop_s=31.0),
    ]

    bp = mp.make_blueprint("freeway_stop_and_go_jam", "freeway", mp.r2(lane_w * 3.0 + shoulder_w), mp.r2(lane_w * 3.0), 3, has_forbidden_zone=True)
    meta_ctx = {
        "conflict_mode": "ramp_merge",
        "primary_partner": "VEH_CUTIN",
        "wait_cycle": [["EGO", "VEH_CUTIN"], ["EGO", "VEH_LEAD"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "freeway",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "lane_width_m": lane_w,
            "summary": "國道三線塞車 Stop-and-Go 連鎖煞車波、最右側 3.00m 外側路肩與交流道出口臨近槽化線插隊",
            "summary_en": "3-lane freeway stop-and-go braking wave, outermost right 3.00 m shoulder & late exit-ramp cut-in",
        },
    }
    return geom, actors, meta_ctx


def build_freeway_jam_density_variant(
    density: str, dims: Dict[str, Any], mp: Any
) -> List[Any]:
    """
    Build S20 freeway density variant ('low' = sparse off-peak free-flow cruise vs 'high' = full 7-car jam wave).
    """
    y_slow = 1.825
    y_mid = 5.475
    y_inner = 9.125
    slow_pts = mp.make_line_pts((-34.0, y_slow), (34.0, y_slow), 110)
    mid_pts = mp.make_line_pts((-34.0, y_mid), (34.0, y_mid), 110)
    inner_pts = mp.make_line_pts((-34.0, y_inner), (34.0, y_inner), 110)
    if density == "low":
        return [
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 離峰巡航)", "TAD Autonomous Vehicle (EGO Off-Peak Cruise)", mp.SplinePath(slow_pts), 6.8, s_init=4.0, v_init=6.2, priority=2),
            mp.ActorSpec("VEH_MID1", "sedan", "human", "中線離峰稀疏轎車", "Off-Peak Sparse Middle-Lane Sedan", mp.SplinePath(mid_pts), 7.6, s_init=24.0, v_init=7.2, priority=1),
            mp.ActorSpec("VEH_IN2", "suv", "human", "內線遠距休旅車", "Distant Inner-Lane SUV", mp.SplinePath(inner_pts), 8.2, s_init=8.0, v_init=7.8, priority=1),
        ]
    # High density mirrors the full 7-vehicle stop-and-go jam convoy
    cutin_pts = mp.catmull_rom_chain([
        (-28.0, y_mid), (-14.0, y_mid), (-6.0, 4.15), (0.5, 1.825), (8.0, -0.85), (18.5, -5.25), (33.5, -9.55)
    ])
    return [
        mp.ActorSpec("VEH_LEAD", "sedan", "human", "外線塞車前車", "Slow-Lane Jam Lead Sedan", mp.SplinePath(slow_pts), 2.9, s_init=32.0, v_init=2.2, priority=1, stop_s=45.5),
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(slow_pts), 3.1, s_init=12.0, v_init=2.4, priority=2, stop_s=28.0),
        mp.ActorSpec("VEH_CUTIN", "suv", "human", "出口臨近插隊休旅車", "Late Exit-Ramp Cut-In SUV", mp.SplinePath(cutin_pts), 4.0, s_init=12.0, v_init=3.4, priority=1, turn_signal_window=(14.0, 42.0, 1)),
        mp.ActorSpec("VEH_REAR", "taxi", "human", "後方塞車跟車計程車", "Trailing Jam Taxi", mp.SplinePath(slow_pts), 3.0, s_init=1.0, v_init=2.2, priority=3, stop_s=18.0),
        mp.ActorSpec("VEH_MID1", "sedan", "human", "中線緩行轎車", "Middle-Lane Creeping Sedan", mp.SplinePath(mid_pts), 3.2, s_init=36.0, v_init=2.4, priority=1, stop_s=49.0),
        mp.ActorSpec("TRUCK_1", "work_truck", "truck", "內側塞車貨車", "Inner-Lane Jam Truck", mp.SplinePath(inner_pts), 3.1, s_init=22.0, v_init=2.4, priority=1, stop_s=42.0),
        mp.ActorSpec("VEH_IN2", "suv", "human", "內側尾隨休旅車", "Inner-Lane Trailing SUV", mp.SplinePath(inner_pts), 3.2, s_init=6.0, v_init=2.4, priority=2, stop_s=31.0),
    ]


def build_road_crash_severity_variant(
    severity: str, dims: Dict[str, Any], mp: Any
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Any]]:
    """
    Build S25 crash severity variant ('minor' | 'moderate' | 'severe') sharing the exact
    symmetric 7.50m (2 x 3.75m) carriageway so switching severity live swaps both 3D obstacles & trajectories cleanly.
    """
    lane_w = 3.75
    y_mid = lane_w * 0.5  # 1.875

    if severity == "minor":
        # Minor: single breakdown / fender-bender car pulled far right + warning triangle + 2 cones -> gentle right-side pass!
        crash_fz = Polygon([
            (-6.8, -lane_w + 0.05), (-2.0, -1.60), (7.6, -1.60), (9.2, -lane_w + 0.05),
        ]).buffer(0)
        static_props = [
            mp.make_prop("CRASH_VEH_1", "sedan", 3.6, -2.72, dims, 0.06, "crash_hazard"),
            mp.make_prop("TRIANGLE_1", "cone", -6.2, -2.85, dims, 0.0, "warning_triangle"),
            mp.make_prop("CONE_M1", "cone", -3.8, -2.35, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_M2", "cone", 7.8, -2.65, dims, 0.0, "safety_orange"),
        ]
        # EGO shifts gently within its own lane / center edge (y=-0.25 -> >=0.75m clear of pulled-over sedan AND >=0.70m clear of opposing!)
        ego_pts = mp.catmull_rom_chain([
            (-29.0, -y_mid), (-18.0, -y_mid), (-11.0, -1.45), (-4.0, -0.38),
            (8.5, -0.38), (15.5, -1.45), (22.0, -y_mid), (28.5, -y_mid),
        ])
        opp_pts = mp.make_line_pts((28.5, 2.25), (-28.5, 2.25), 100)
        scoot_pts = mp.catmull_rom_chain([
            (-29.6, -y_mid), (-18.0, -y_mid), (-11.0, -1.45), (-4.0, -0.45),
            (8.5, -0.45), (15.5, -1.45), (22.0, -y_mid), (28.5, -y_mid),
        ])
        actors = [
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 5.2, s_init=3.0, priority=1, turn_signal_window=(12.0, 26.0, -1)),
            mp.ActorSpec("VEH_OPP", "taxi", "human", "對向順行計程車", "Opposing Passing Taxi", mp.SplinePath(opp_pts), 5.8, s_init=8.0, priority=1),
            mp.ActorSpec("SCOOT_1", "scooter", "scooter", "後方跟隨機車", "Following Scooter", mp.SplinePath(scoot_pts), 5.0, s_init=0.2, priority=3, start_delay=1.6),
            mp.ActorSpec("SCOOT_2", "scooter", "scooter", "對向機車", "Opposing Scooter", mp.SplinePath(opp_pts), 5.5, s_init=1.5, priority=1, start_delay=0.8),
        ]
        forbidden_zones = [{
            "id": "FZ_CRASH_ZONE",
            "label": "輕微擦撞路側警戒區",
            "label_en": "Minor Fender-Bender Shoulder Zone",
            "polygon": mp.poly_to_coords(crash_fz),
        }]
        return static_props, forbidden_zones, actors

    if severity == "severe":
        # Severe: 3-car multi-vehicle pileup + full barricade closure + ambulance & rescue fire unit staging + officer controlled detour!
        crash_fz = Polygon([
            (-13.5, -lane_w + 0.05), (-5.5, -0.10), (15.5, -0.10), (17.5, -lane_w + 0.05),
        ]).buffer(0)
        static_props = [
            mp.make_prop("CRASH_VEH_1", "sedan", -1.5, -2.05, dims, 0.28, "crash_hazard"),
            mp.make_prop("CRASH_VEH_2", "suv", 4.5, -1.95, dims, -0.34, "crash_hazard"),
            mp.make_prop("CRASH_VEH_3", "work_truck", 11.2, -1.85, dims, 0.18, "crash_hazard"),
            mp.make_prop("BAR_SEV1", "barricade", -9.5, -2.45, dims, 0.25, "striped"),
            mp.make_prop("BAR_SEV2", "barricade", -6.5, -0.95, dims, 0.25, "striped"),
            mp.make_prop("TRIANGLE_1", "cone", -13.0, -2.90, dims, 0.0, "warning_triangle"),
            mp.make_prop("CONE_S1", "cone", -11.5, -2.20, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S2", "cone", -8.0, -1.55, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S3", "cone", -4.2, -0.35, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S4", "cone", 15.2, -0.40, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S5", "cone", 16.8, -2.05, dims, 0.0, "safety_orange"),
            mp.make_prop("ARROW_CRASH", "arrow_board", -7.0, -2.65, dims, 0.0, "amber"),
        ]
        # Officer-guided emergency evacuation bypass along north diversion lane (y=+1.95) after ambulance & fire rescue clear!
        ego_pts = mp.catmull_rom_chain([
            (-29.0, -y_mid), (-21.0, -y_mid), (-16.0, -y_mid), (-10.5, 0.45), (-5.0, 1.95),
            (15.5, 1.95), (20.5, 0.40), (24.0, -y_mid), (28.8, -y_mid),
        ])
        amb_pts = mp.make_line_pts((28.0, 1.95), (-28.0, 1.95), 110)
        fire_pts = mp.make_line_pts((26.5, 1.95), (-26.5, 1.95), 110)
        scoot_pts = mp.catmull_rom_chain([
            (-29.6, -y_mid), (-21.0, -y_mid), (-16.0, -y_mid), (-10.5, 0.45), (-5.0, 1.95),
            (15.5, 1.95), (20.5, 0.40), (24.0, -y_mid), (28.8, -y_mid),
        ])
        flagger_pts = mp.make_line_pts((-14.5, -lane_w - 0.65), (-14.45, -lane_w - 0.65), 20)
        actors = [
            mp.ActorSpec("FLAGGER_1", "flagger", "flagger", "重大事故交管警員", "Major-Crash Traffic Officer", mp.SplinePath(flagger_pts), 0.0, priority=0, is_ped=True, is_flagger=True),
            mp.ActorSpec("AMB_1", "ambulance", "ambulance", "進駐救護車（鳴笛）", "Responding Rescue Ambulance (Siren)", mp.SplinePath(amb_pts), 5.4, s_init=14.0, priority=0, siren=True),
            mp.ActorSpec("FIRE_1", "fire_truck", "truck", "消防搶救車（警示）", "Emergency Fire Rescue Unit", mp.SplinePath(fire_pts), 4.8, s_init=0.4, priority=1, siren=True, start_delay=1.6),
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 3.6, s_init=3.0, priority=2, stop_s=8.5, can_reverse=True, reverse_min_s=5.0, turn_signal_window=(10.0, 26.0, -1)),
            mp.ActorSpec("SCOOT_1", "scooter", "scooter", "後方疏導改道機車", "Diverted Following Scooter", mp.SplinePath(scoot_pts), 3.6, s_init=0.2, priority=3, start_delay=2.4),
        ]
        forbidden_zones = [{
            "id": "FZ_CRASH_ZONE",
            "label": "重大連環事故封鎖區",
            "label_en": "Major Multi-Car Closure Zone",
            "polygon": mp.poly_to_coords(crash_fz),
        }]
        return static_props, forbidden_zones, actors

    # Moderate (default): 2 skewed hazard-flashing crashed cars + warning triangle/cones + arrow board + officer-guided contraflow bypass
    crash_fz = Polygon([
        (-11.5, -lane_w + 0.05), (-4.0, -0.25), (11.5, -0.25), (14.2, -lane_w + 0.05),
    ]).buffer(0)
    static_props = [
        mp.make_prop("CRASH_VEH_1", "sedan", 2.2, -2.05, dims, 0.24, "crash_hazard"),
        mp.make_prop("CRASH_VEH_2", "suv", 7.8, -1.90, dims, -0.30, "crash_hazard"),
        mp.make_prop("TRIANGLE_1", "cone", -10.8, -2.85, dims, 0.0, "warning_triangle"),
        mp.make_prop("CONE_C1", "cone", -9.0, -2.15, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_C2", "cone", -7.2, -1.45, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_C3", "cone", -5.2, -0.75, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_C4", "cone", -2.5, -0.50, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_C5", "cone", 11.2, -0.55, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_C6", "cone", 13.0, -1.90, dims, 0.0, "safety_orange"),
        mp.make_prop("ARROW_CRASH", "arrow_board", -5.5, -2.55, dims, 0.0, "amber"),
    ]
    ego_pts = mp.catmull_rom_chain([
        (-29.0, -y_mid), (-20.0, -y_mid), (-14.5, -y_mid), (-9.2, 0.25), (-4.5, y_mid),
        (11.5, y_mid), (16.5, 0.25), (20.8, -y_mid), (28.5, -y_mid)
    ])
    opp_pts = mp.make_line_pts((28.5, y_mid), (-28.5, y_mid), 100)
    scoot_pts = mp.catmull_rom_chain([
        (-29.6, -y_mid - 0.15), (-20.0, -y_mid - 0.15), (-14.5, -y_mid), (-9.2, 0.20), (-4.5, y_mid),
        (11.5, y_mid), (16.5, 0.20), (20.8, -y_mid - 0.15), (28.5, -y_mid - 0.15)
    ])
    flagger_pts = mp.make_line_pts((-13.0, -lane_w - 0.65), (-12.95, -lane_w - 0.65), 20)
    actors = [
        mp.ActorSpec("FLAGGER_1", "flagger", "flagger", "事故交管警員／義交", "Crash-Site Traffic Officer", mp.SplinePath(flagger_pts), 0.0, priority=0, is_ped=True, is_flagger=True),
        mp.ActorSpec("VEH_OPP", "taxi", "human", "對向優先計程車", "Opposing Priority Taxi", mp.SplinePath(opp_pts), 5.6, s_init=12.5, priority=1),
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 4.6, s_init=4.6, priority=2, stop_s=9.0, can_reverse=True, reverse_min_s=6.5, turn_signal_window=(8.0, 22.0, -1)),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "後方繞行機車", "Following Bypass Scooter", mp.SplinePath(scoot_pts), 4.6, s_init=0.2, priority=3, start_delay=1.5),
        mp.ActorSpec("SCOOT_2", "scooter", "scooter", "對向來車機車", "Opposing Scooter", mp.SplinePath(opp_pts), 5.4, s_init=2.5, priority=1, start_delay=0.6),
    ]
    forbidden_zones = [{
        "id": "FZ_CRASH_ZONE",
        "label": "車禍事故封鎖區",
        "label_en": "Road Crash Incident Containment Zone",
        "polygon": mp.poly_to_coords(crash_fz),
    }]
    return static_props, forbidden_zones, actors


def build_road_crash_incident_bypass(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S25: Road crash incident with 3 selectable severity levels (minor / moderate / severe)."""
    lane_w = 3.75
    bounds = {"minX": -31.5, "maxX": 31.5, "minY": -6.5, "maxY": 6.5}
    drivable = box(-31.5, -lane_w, 31.5, lane_w)
    sidewalks = [
        mp.poly_to_coords(box(-31.5, lane_w, 31.5, lane_w + 2.0)),
        mp.poly_to_coords(box(-31.5, -lane_w - 2.0, 31.5, -lane_w)),
    ]

    minor_props, minor_fz, _ = build_road_crash_severity_variant("minor", dims, mp)
    static_props, forbidden_zones, actors = build_road_crash_severity_variant("moderate", dims, mp)
    severe_props, severe_fz, _ = build_road_crash_severity_variant("severe", dims, mp)

    y_mid = lane_w * 0.5  # 1.875
    ego_pts = mp.catmull_rom_chain([
        (-29.0, -y_mid), (-20.0, -y_mid), (-14.5, -y_mid), (-9.2, 0.25), (-4.5, y_mid),
        (11.5, y_mid), (16.5, 0.25), (20.8, -y_mid), (28.5, -y_mid)
    ])
    opp_pts = mp.make_line_pts((28.5, y_mid), (-28.5, y_mid), 100)

    lanes = [
        {"id": "L_CRASH_OPP", "kind": "urban_mixed", "width": lane_w, "centerline": mp.subsample_polyline(opp_pts, 6)},
        {"id": "L_CRASH_BYPASS", "kind": "authorized_bypass", "width": lane_w, "centerline": mp.subsample_polyline(ego_pts, 5)},
    ]
    markings = [
        {"kind": "double_yellow", "points": [[-30.0, 0.0], [-14.0, 0.0]]},
        {"kind": "double_yellow", "points": [[16.5, 0.0], [30.0, 0.0]]},
        {"kind": "stop_line", "points": [[-16.2, -lane_w + 0.1], [-16.2, -0.1]]},
        {"kind": "stop_line", "points": [[16.2, 0.1], [16.2, lane_w - 0.1]]},
        {"kind": "gore_hatch", "points": forbidden_zones[0]["polygon"]},
    ]
    meter_annotations = [
        {"p1": [0.0, 0.0], "p2": [0.0, lane_w], "label": "3.75 m 借道繞行通道", "label_en": "3.75 m guided bypass lane"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": forbidden_zones,
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "severity_variants": {
            "minor": {"static_props": minor_props, "forbidden_zones": minor_fz},
            "moderate": {"static_props": static_props, "forbidden_zones": forbidden_zones},
            "severe": {"static_props": severe_props, "forbidden_zones": severe_fz},
        },
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "road_crash_incident_bypass",
            "structure_type": "road_crash",
            "clear_width_m": lane_w,
            "total_width_m": lane_w * 2.0,
            "authorized_bypass": True,
            "crash_severities": ["minor", "moderate", "severe"],
            "default_crash_severity": "moderate",
        },
    }

    bp = mp.make_blueprint("road_crash_incident_bypass", "road_crash", 7.50, lane_w, 2, has_forbidden_zone=True)
    meta_ctx = {
        "conflict_mode": "workzone_flagger",
        "primary_partner": "VEH_OPP",
        "wait_cycle": [["EGO", "VEH_OPP"], ["EGO", "FLAGGER_1"]],
        "authorized_bypass": True,
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "road_crash",
            "clear_width_m": lane_w,
            "lane_width_m": lane_w,
            "summary": "道路車禍事故路段（支援輕微擦撞／中度雙車佔道／重大連環封閉三級切換與交管借道繞行）",
            "summary_en": "Road crash incident (3-level severity: minor breakdown, moderate 2-car lane block, severe multi-car closure)",
        },
    }
    return geom, actors, meta_ctx


def build_night_market_barricade_dropoff(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S32: Controlled pedestrianized night market entrance — front barricades force EGO right onto perimeter drop-off bay."""
    bounds = {"minX": -28.0, "maxX": 28.0, "minY": -24.0, "maxY": 10.0}
    bbox = box(-28.0, -24.0, 28.0, 10.0)
    main_w = 7.60
    side_w = 9.40  # includes 2.20m curbside drop-off bay on west side of south perimeter alley

    ew_arm = mp.make_road_rect(-28.0, 0.0, 5.5, 0.0, main_w)
    south_arm = mp.make_road_rect(0.0, -24.0, 0.0, 0.0, side_w)
    drivable = mp.fillet_union([ew_arm, south_arm], bbox, fillet_r=3.2)
    ped_market_plaza = box(5.5, -3.80, 28.0, 3.80)
    sidewalks = mp.sidewalk_bands_from_drivable(drivable, bbox, 2.2) + [mp.poly_to_coords(ped_market_plaza)]

    # Barricade closure strip strictly forbidden to motor vehicles (pedestrians stroll east of x >= 8.8)
    ped_zone = box(4.9, -3.75, 6.5, 3.75)
    forbidden_zones = [{
        "id": "FZ_NIGHT_MARKET_PED",
        "label": "徒步封街夜市管制禁行線",
        "label_en": "Pedestrianized Night Market Barricade Closure Zone",
        "polygon": mp.poly_to_coords(ped_zone),
    }]

    static_props = [
        # Rigid entry barricades closing the night market street at x = 5.8
        mp.make_prop("BAR_NM1", "barricade", 5.8, -2.0, dims, math.pi / 2, "striped"),
        mp.make_prop("BAR_NM2", "barricade", 5.8, 0.0, dims, math.pi / 2, "striped"),
        mp.make_prop("BAR_NM3", "barricade", 5.8, 2.0, dims, math.pi / 2, "striped"),
        mp.make_prop("CONE_NM1", "cone", 5.2, -3.1, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_NM2", "cone", 5.2, 3.1, dims, 0.0, "safety_orange"),
        # Night market stalls glowing inside the closed pedestrian zone
        mp.make_prop("NSTALL_1", "night_stall", 11.5, 2.85, dims, 0.0, "lantern"),
        mp.make_prop("NSTALL_2", "night_stall", 17.5, 2.85, dims, 0.0, "lantern"),
        mp.make_prop("NSTALL_3", "night_stall", 11.5, -2.85, dims, math.pi, "lantern"),
        mp.make_prop("NSTALL_4", "night_stall", 17.5, -2.85, dims, math.pi, "lantern"),
        mp.make_prop("TREE_SW", "tree", -12.0, -5.6, dims, 0.0, "foliage"),
    ]

    # EGO approaches barricade -> turns right onto south perimeter alley -> pulls into west curbside drop-off bay (x=-2.95, y=-15.5)
    ego_pts = np.vstack([
        mp.make_line_pts((-24.5, -1.85), (-6.0, -1.85), 35)[:-1],
        mp.cubic_bezier((-6.0, -1.85), (-2.2, -1.85), (-2.05, -5.0), (-2.05, -8.5), 40)[:-1],
        mp.cubic_bezier((-2.05, -8.5), (-2.05, -11.2), (-2.95, -12.5), (-2.95, -15.2), 30)[:-1],
        mp.make_line_pts((-2.95, -15.2), (-2.95, -18.5), 15),
    ])
    opp_pts = np.vstack([
        mp.make_line_pts((1.45, -22.5), (1.45, -6.0), 35)[:-1],
        mp.cubic_bezier((1.45, -6.0), (1.45, 1.85), (-3.0, 1.85), (-7.0, 1.85), 40)[:-1],
        mp.make_line_pts((-7.0, 1.85), (-24.5, 1.85), 35),
    ])
    scoot_pts = mp.make_line_pts((3.65, -23.0), (3.65, -10.5), 40)
    # Night market visitors inside pedestrian zone + crossing perimeter alley crosswalk (y=-7.5)
    ped1_pts = mp.make_line_pts((9.0, 0.6), (22.0, 0.6), 50)
    ped2_pts = mp.make_line_pts((22.0, -0.7), (9.5, -0.7), 50)
    ped3_pts = mp.make_line_pts((-5.4, -7.2), (5.4, -7.2), 55)
    ped4_pts = mp.make_line_pts((5.4, -6.4), (-5.4, -6.4), 55)

    cw = dims["roads"]["crosswalk"]
    crosswalks = [
        {"x": 0.0, "y": -6.8, "heading": mp.r3(math.pi / 2), "width": 7.8, "length": max(3.8, cw["length"]), "stripe_width": 0.4, "stripe_gap": 0.4},
    ]
    lanes = [
        {"id": "L_NM_DROPOFF", "kind": "perimeter_dropoff", "width": 3.80, "centerline": mp.subsample_polyline(ego_pts, 5)},
        {"id": "L_NM_OPP", "kind": "urban_mixed", "width": 3.80, "centerline": mp.subsample_polyline(opp_pts, 5)},
    ]
    markings = [
        {"kind": "solid", "points": [[-28.0, 0.0], [-4.5, 0.0]]},
        {"kind": "solid", "points": [[0.0, -24.0], [0.0, -9.2]]},
        {"kind": "gore_hatch", "points": mp.poly_to_coords(ped_zone)},
    ]
    meter_annotations = [
        {"p1": [-4.2, -15.2], "p2": [-2.0, -15.2], "label": "2.20 m 周邊臨停下客格", "label_en": "2.20 m curbside drop-off bay"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": forbidden_zones,
        "lanes": lanes,
        "crosswalks": crosswalks,
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {"blueprint_id": "night_market_barricade_dropoff", "clear_width_m": main_w},
    }

    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 3.8, s_init=1.0, priority=2, stop_s=13.0, turn_signal_window=(10.0, 26.0, 1)),
        mp.ActorSpec("VEH_OPP", "taxi", "human", "周邊巷道離場計程車", "Perimeter Alley Exiting Taxi", mp.SplinePath(opp_pts), 3.9, s_init=2.0, priority=1, stop_s=9.5),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "夜市周邊機車", "Night Market Perimeter Scooter", mp.SplinePath(scoot_pts), 4.0, s_init=0.5, priority=3, start_delay=1.2),
        mp.ActorSpec("PED_1", "pedestrian", "pedestrian", "封街徒步區遊客 1", "Pedestrianized Night-Market Visitor 1", mp.SplinePath(ped1_pts), 1.05, priority=0, is_ped=True),
        mp.ActorSpec("PED_2", "pedestrian", "pedestrian", "封街徒步區遊客 2", "Pedestrianized Night-Market Visitor 2", mp.SplinePath(ped2_pts), 1.00, priority=0, is_ped=True),
        mp.ActorSpec("PED_3", "pedestrian", "pedestrian", "夜市口過街遊客 3", "Night-Market Entrance Visitor 3", mp.SplinePath(ped3_pts), 1.35, priority=0, is_ped=True, start_delay=0.0),
        mp.ActorSpec("PED_4", "ped_stroller", "pedestrian", "夜市親子嬰兒車", "Night-Market Parent with Stroller", mp.SplinePath(ped4_pts), 1.15, priority=0, is_ped=True, start_delay=0.2),
    ]

    bp = mp.make_blueprint("night_market_barricade_dropoff", "night_market_barricade", main_w, main_w, 2, has_forbidden_zone=True)
    meta_ctx = {
        "conflict_mode": "crosswalk_dart",
        "primary_partner": "PED_3",
        "wait_cycle": [["EGO", "PED_3"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "night_market_barricade",
            "clear_width_m": main_w,
            "lane_width_m": 3.80,
            "summary": "管制型封街夜市口：前方拒馬封閉徒步區，EGO 右轉進入周邊巷道臨停下客格",
            "summary_en": "Pedestrianized night market barricade: front closure redirects EGO onto perimeter alley drop-off bay",
        },
    }
    return geom, actors, meta_ctx


def build_spiral_parking_ramp_3d(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S33: Multi-story spiral parking ramp with continuous helical z(s) elevation, vehicle pitch & blind-corner pass."""
    bounds = {"minX": -15.0, "maxX": 15.0, "minY": -15.0, "maxY": 15.0}
    r_inner = 5.0
    r_outer = 12.2
    outer_ring = Point(0.0, 0.0).buffer(r_outer, quad_segs=36)
    inner_core = Point(0.0, 0.0).buffer(r_inner, quad_segs=32)
    drivable = outer_ring.difference(inner_core).buffer(0)

    # Single shared 1.25+ turn helical concrete deck: theta in [-0.55*pi, +2.00*pi], rise = 3.50m/turn (total 4.46m)
    # Taiwan right-hand helical lanes: outer ascending (R=10.35m, CCW) vs inner descending (R=6.95m, CW)
    # Radial separation = 3.40m -> OBB clearance >= 1.48m everywhere, inner core clearance >= 1.01m, outer wall >= 0.89m!
    ego_th0, ego_th1 = -math.pi * 0.45, math.pi * 1.95
    dn_th0, dn_th1 = math.pi * 1.95, -math.pi * 0.45
    sc_th0, sc_th1 = math.pi * 1.95, -math.pi * 0.45

    thetas_up = np.linspace(ego_th0, ego_th1, 185)
    ego_pts = np.column_stack([10.35 * np.cos(thetas_up), 10.35 * np.sin(thetas_up)])

    thetas_dn = np.linspace(dn_th0, dn_th1, 185)
    opp_pts = np.column_stack([6.95 * np.cos(thetas_dn), 6.95 * np.sin(thetas_dn)])

    # Structural columns, outer guardwall, central core, and outer-wall convex mirrors are built in 3D at helical height by SpiralParkingStructure.tsx
    static_props: List[Dict[str, Any]] = []

    mid_thetas = np.linspace(0.0, 2.0 * math.pi, 72)
    mid_ring = [[mp.r2(8.60 * math.cos(a)), mp.r2(8.60 * math.sin(a))] for a in mid_thetas]
    lanes = [
        {"id": "L_SPIRAL_UP", "kind": "spiral_ramp_up", "width": 3.55, "centerline": mp.subsample_polyline(ego_pts, 5)},
        {"id": "L_SPIRAL_DN", "kind": "spiral_ramp_dn", "width": 3.55, "centerline": mp.subsample_polyline(opp_pts, 5)},
    ]
    markings = [{"kind": "solid", "points": mid_ring}]
    meter_annotations = [
        {"p1": [5.0, 0.0], "p2": [12.2, 0.0], "label": "7.20 m 雙向 1.25 圈螺旋斜坡（汽車專用·汽機車分離）", "label_en": "7.20 m 1.25-turn two-way spiral ramp (cars only, scooter-separated)"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(outer_ring),
        "drivable_holes": [mp.poly_to_coords(inner_core)],
        "pedestrian_walkable": [],
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "spiral_parking_ramp_3d",
            "structure_type": "spiral_parking_ramp",
            "clear_width_m": 7.20,
            "car_scooter_separated": True,
            "helical_rise_m": trs.SPIRAL_RISE_PER_TURN_M,
            "helix_turns": trs.SPIRAL_TURNS,
            "helix_theta_start": mp.r3(trs.SPIRAL_THETA_START_RAD),
            "helix_theta_begin": mp.r3(trs.SPIRAL_THETA_BEGIN_RAD),
            "helix_theta_end": mp.r3(trs.SPIRAL_THETA_END_RAD),
            "helix_actor_thetas": {
                "EGO": [mp.r3(ego_th0), mp.r3(ego_th1)],
                "VEH_DN": [mp.r3(dn_th0), mp.r3(dn_th1)],
                "VEH_UP_2": [mp.r3(ego_th0), mp.r3(ego_th1)],
            },
            "helix_inner_r": trs.SPIRAL_INNER_R_M,
            "helix_outer_r": trs.SPIRAL_OUTER_R_M,
            "curvature_inv_m": 0.097,
        },
    }

    # Taiwan multi-story spiral car ramps strictly separate cars & scooters (REG-016: zero mixed scooters on helical car ramp)
    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 上坡)", "TAD Autonomous Vehicle (EGO Ascending)", mp.SplinePath(ego_pts), 4.6, s_init=9.5, priority=2, stop_s=34.0),
        mp.ActorSpec("VEH_DN", "suv", "human", "螺旋下坡盲角休旅車", "Descending Blind-Corner SUV", mp.SplinePath(opp_pts), 3.6, s_init=8.5, priority=1),
        mp.ActorSpec("VEH_UP_2", "sedan", "human", "後方上坡尾隨轎車", "Trailing Ascending Sedan", mp.SplinePath(ego_pts), 4.2, s_init=0.5, priority=3, start_delay=2.2),
    ]

    bp = mp.make_blueprint("spiral_parking_ramp_3d", "spiral_parking_ramp", 7.20, 7.20, 2, curvature_inv_m=0.097)
    bp["helical_rise_m"] = 3.50
    meta_ctx = {
        "conflict_mode": "crosswalk_dart",
        "primary_partner": "VEH_DN",
        "wait_cycle": [["EGO", "VEH_DN"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "spiral_parking_ramp",
            "clear_width_m": 7.20,
            "lane_width_m": 3.55,
            "summary": "旋轉式立體停車場連續螺旋斜坡（真實高程 z(s) 與俯仰角 Pitch＋盲角凸面鏡會車）",
            "summary_en": "Multi-story spiral parking ramp with continuous helical elevation z(s), pitch, and blind-corner convex mirrors",
        },
    }
    return geom, actors, meta_ctx


def build_surface_parking_lot_density_variant(
    density: str, dims: Dict[str, Any], mp: Any
) -> Tuple[List[Dict[str, Any]], List[Any]]:
    """
    Build S39 surface parking lot density variant ('low' = 25% bays / 'high' = 79.2% bays).
    24 total perpendicular bays (12 North A01..A12, 12 South B01..B12 at pitch 2.60m).
    """
    trees = [
        mp.make_prop("TREE_LOT1", "tree", -18.0, 10.4, dims, 0.0, "foliage"),
        mp.make_prop("TREE_LOT2", "tree", 18.0, -10.4, dims, 0.0, "foliage"),
    ]
    ego_pts = np.vstack([
        mp.make_line_pts((-23.0, -1.65), (7.6, -1.65), 62)[:-1],
        mp.cubic_bezier((7.6, -1.65), (10.3, -1.65), (10.8, -2.95), (10.8, -5.8), 35)[:-1],
        mp.make_line_pts((10.8, -5.8), (10.8, -6.25), 10),
    ])
    backout_pts = np.vstack([
        mp.make_line_pts((4.2, 5.95), (4.2, 3.2), 20)[:-1],
        mp.cubic_bezier((4.2, 3.2), (4.2, 1.85), (1.8, 1.65), (-1.5, 1.65), 30)[:-1],
        mp.make_line_pts((-1.5, 1.65), (-25.5, 1.65), 50),
    ])
    ped1_pts = mp.make_line_pts((-7.4, 9.6), (-7.4, -9.6), 60)
    ped2_pts = mp.make_line_pts((14.0, 9.8), (-14.0, 9.8), 55)

    if density == "high":
        # High Density (Peak): 18/24 bays occupied (75.0%) — packed sightlines & tighter aisle interaction!
        # Leaves open: North x=-7.4 (shopper), 3.0 & 5.6 (backout SUV at x=4.2); South x=-7.4 (shopper), 8.2 (EGO swing clearance), 10.8 (EGO target bay)
        north_slots = [
            (-12.6, "sedan", "silver"), (-10.0, "suv", "charcoal"), (-4.8, "taxi", "taxi_yellow"),
            (-2.2, "sedan", "slate"), (0.4, "suv", "graphite"), (8.2, "sedan", "silver"),
            (10.8, "taxi", "taxi_yellow"), (13.4, "suv", "charcoal"), (16.0, "sedan", "slate"),
        ]
        south_slots = [
            (-12.6, "suv", "graphite"), (-10.0, "sedan", "silver"), (-4.8, "suv", "charcoal"),
            (-2.2, "sedan", "slate"), (0.4, "taxi", "taxi_yellow"), (3.0, "sedan", "silver"),
            (5.6, "suv", "charcoal"), (13.4, "sedan", "slate"), (16.0, "suv", "graphite"),
        ]
        parked = [
            mp.make_prop(f"LOT_CAR_N{idx+1}", vtype, sx, 6.15, dims, -math.pi / 2, col)
            for idx, (sx, vtype, col) in enumerate(north_slots)
        ] + [
            mp.make_prop(f"LOT_CAR_S{idx+1}", vtype, sx, -6.15, dims, math.pi / 2, col)
            for idx, (sx, vtype, col) in enumerate(south_slots)
        ]
        aisle_opp_pts = mp.make_line_pts((23.0, 1.65), (-25.5, 1.65), 85)
        ped3_pts = mp.make_line_pts((18.5, -9.7), (-18.5, -9.7), 60)
        actors = [
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 尖峰尋位)", "TAD Autonomous Vehicle (EGO Peak Search)", mp.SplinePath(ego_pts), 2.8, s_init=0.8, priority=2, stop_s=9.4, turn_signal_window=(26.0, 40.0, 1)),
            mp.ActorSpec("VEH_BACKOUT", "suv", "human", "倒車出庫離場休旅車", "Exiting Blind-Spot SUV", mp.SplinePath(backout_pts), 2.6, s_init=0.2, priority=1, start_delay=0.8),
            mp.ActorSpec("VEH_AISLE", "taxi", "human", "對向尋位會車計程車", "Oncoming Searching Taxi", mp.SplinePath(aisle_opp_pts), 2.7, s_init=0.5, priority=1, start_delay=2.4),
            mp.ActorSpec("PED_SHOPPER", "ped_stroller", "pedestrian", "推車突穿購物行人", "Darting Shopper with Stroller", mp.SplinePath(ped1_pts), 1.20, s_init=1.0, priority=0, is_ped=True, start_delay=0.2),
            mp.ActorSpec("PED_WALK", "pedestrian", "pedestrian", "北側人行道行人", "North Sidewalk Shopper", mp.SplinePath(ped2_pts), 1.15, s_init=0.2, priority=0, is_ped=True),
            mp.ActorSpec("PED_WALK_S", "pedestrian", "pedestrian", "南側提袋返車行人", "South Sidewalk Returning Shopper", mp.SplinePath(ped3_pts), 1.05, s_init=0.4, priority=0, is_ped=True),
        ]
        return parked + trees, actors

    # Low Density (Off-Peak): 6/24 bays occupied (25.0%) — open sightlines & brisk aisle parking
    parked = [
        mp.make_prop("LOT_CAR_N1", "sedan", -2.2, 6.15, dims, -math.pi / 2, "silver"),
        mp.make_prop("LOT_CAR_N2", "taxi", 0.4, 6.15, dims, -math.pi / 2, "taxi_yellow"),
        mp.make_prop("LOT_CAR_N3", "sedan", 8.2, 6.15, dims, -math.pi / 2, "slate"),
        mp.make_prop("LOT_CAR_S1", "suv", -4.8, -6.15, dims, math.pi / 2, "charcoal"),
        mp.make_prop("LOT_CAR_S2", "sedan", 5.6, -6.15, dims, math.pi / 2, "graphite"),
        mp.make_prop("LOT_CAR_S3", "sedan", 16.0, -6.15, dims, math.pi / 2, "silver"),
    ]
    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 尋位)", "TAD Autonomous Vehicle (EGO Parking)", mp.SplinePath(ego_pts), 3.4, s_init=0.8, priority=2, stop_s=9.4, turn_signal_window=(26.0, 40.0, 1)),
        mp.ActorSpec("VEH_BACKOUT", "suv", "human", "倒車出庫離場休旅車", "Exiting Blind-Spot SUV", mp.SplinePath(backout_pts), 2.9, s_init=0.2, priority=1, start_delay=0.6),
        mp.ActorSpec("PED_SHOPPER", "ped_stroller", "pedestrian", "推車突穿購物行人", "Darting Shopper with Stroller", mp.SplinePath(ped1_pts), 1.25, s_init=1.0, priority=0, is_ped=True, start_delay=0.2),
        mp.ActorSpec("PED_WALK", "pedestrian", "pedestrian", "停車場人行道行人", "Parking Sidewalk Pedestrian", mp.SplinePath(ped2_pts), 1.15, s_init=0.2, priority=0, is_ped=True),
    ]
    return parked + trees, actors


def build_surface_parking_lot_250(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S39: Surface parking lot (2.50m x 5.50m bays + wheel stops + Low/High density toggle + backing-out blind spot + shopper dart)."""
    bounds = {"minX": -26.0, "maxX": 26.0, "minY": -13.0, "maxY": 13.0}
    # Central 6.80m driving aisle (y in [-3.4, +3.4]) + north/south 5.50m perpendicular parking bays (y in [-8.9, +8.9])
    drivable = box(-26.0, -8.9, 26.0, 8.9)
    sidewalks = [
        mp.poly_to_coords(box(-26.0, 8.9, 26.0, 11.4)),
        mp.poly_to_coords(box(-26.0, -11.4, 26.0, -8.9)),
    ]

    low_props, actors = build_surface_parking_lot_density_variant("low", dims, mp)
    high_props, _ = build_surface_parking_lot_density_variant("high", dims, mp)

    ego_pts = np.vstack([
        mp.make_line_pts((-23.0, -1.65), (7.6, -1.65), 62)[:-1],
        mp.cubic_bezier((7.6, -1.65), (10.3, -1.65), (10.8, -2.95), (10.8, -5.8), 35)[:-1],
        mp.make_line_pts((10.8, -5.8), (10.8, -6.25), 10),
    ])
    backout_pts = np.vstack([
        mp.make_line_pts((4.2, 5.95), (4.2, 3.2), 20)[:-1],
        mp.cubic_bezier((4.2, 3.2), (4.2, 1.85), (1.8, 1.65), (-1.5, 1.65), 30)[:-1],
        mp.make_line_pts((-1.5, 1.65), (-25.5, 1.65), 50),
    ])

    lanes = [
        {"id": "L_LOT_AISLE_E", "kind": "parking_aisle", "width": 3.40, "centerline": mp.subsample_polyline(ego_pts, 5)},
        {"id": "L_LOT_AISLE_W", "kind": "parking_aisle", "width": 3.40, "centerline": mp.subsample_polyline(backout_pts, 5)},
    ]

    # Exact 2.50m x 5.50m perpendicular parking bay stall dividers (strictly perpendicular to aisle curb!)
    markings: List[Dict[str, Any]] = [
        {"kind": "solid", "points": [[-26.0, 3.40], [26.0, 3.40]]},
        {"kind": "solid", "points": [[-26.0, -3.40], [26.0, -3.40]]},
    ]
    for sx in [-12.6, -10.0, -7.4, -4.8, -2.2, 0.4, 3.0, 5.6, 8.2, 10.8, 13.4, 16.0, 18.6]:
        x_line = mp.r2(sx - 1.30)
        markings.append({"kind": "solid", "points": [[x_line, 3.40], [x_line, 8.90]]})
        markings.append({"kind": "solid", "points": [[x_line, -8.90], [x_line, -3.40]]})

    meter_annotations = [
        {"p1": [9.50, -8.90], "p2": [12.00, -8.90], "label": "2.50 m × 5.50 m 平面車格", "label_en": "2.50 m x 5.50 m surface bay"},
        {"p1": [-16.0, -3.40], "p2": [-16.0, 3.40], "label": "6.80 m 雙向通道", "label_en": "6.80 m parking aisle"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": low_props,
        "density_props": {
            "low": low_props,
            "high": high_props,
        },
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "surface_parking_lot_250",
            "structure_type": "surface_parking_lot",
            "clear_width_m": 6.80,
            "density_modes": ["low", "high"],
            "default_density": "low",
            "bay_count": 24,
            "low_occupancy_pct": 25.0,
            "high_occupancy_pct": 75.0,
        },
    }

    bp = mp.make_blueprint("surface_parking_lot_250", "surface_parking_lot", 17.80, 6.80, 2)
    meta_ctx = {
        "conflict_mode": "crosswalk_dart",
        "primary_partner": "VEH_BACKOUT",
        "wait_cycle": [["EGO", "VEH_BACKOUT"], ["EGO", "PED_SHOPPER"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "surface_parking_lot",
            "clear_width_m": 6.80,
            "lane_width_m": 3.40,
            "summary": "平面停車場（2.50×5.50m 標準車格、離峰／尖峰車流密度切換、鄰車倒車盲區與推車行人突穿）",
            "summary_en": "Surface parking lot (2.50 x 5.50 m bays, Low/High density switch, backing-out blind spot & darting shopper)",
        },
    }
    return geom, actors, meta_ctx


def build_rural_ultra_narrow_farm_300(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """S40: Authentic Taiwan ultra-narrow single-car rural farm road (strictly uniform 3.05m wide end-to-end, ZERO passing bay bulge!)."""
    bounds = {"minX": -32.0, "maxX": 32.0, "minY": -6.5, "maxY": 6.5}
    # Strictly uniform 3.05m single-car rural farm road from x=-32 to x=+32 — ZERO west_apron / passing bay bulge!
    drivable = box(-32.0, -1.525, 32.0, 1.525)
    sidewalks = [
        mp.poly_to_coords(box(-32.0, 1.525, 32.0, 4.2)),
        mp.poly_to_coords(box(-32.0, -4.2, 32.0, -1.525)),
    ]

    # Single-lane head-on meeting along y = 0.0: WT_1 reverses smoothly back out east mouth on non-deadlock policies!
    ego_pts = mp.make_line_pts((-29.0, 0.0), (29.0, 0.0), 110)
    opp_pts = mp.make_line_pts((29.0, 0.0), (-29.0, 0.0), 110)
    scoot_pts = mp.make_line_pts((-29.5, 0.0), (29.0, 0.0), 110)

    static_props = [
        mp.make_prop("TREE_R1", "tree", -12.0, 3.4, dims, 0.0, "foliage"),
        mp.make_prop("TREE_R2", "tree", 14.0, 3.4, dims, 0.0, "foliage"),
        mp.make_prop("TREE_R3", "tree", 6.0, -3.5, dims, 0.0, "foliage"),
        mp.make_prop("TREE_R4", "tree", -18.0, -3.5, dims, 0.0, "foliage"),
        mp.make_prop("POLE_FARM", "utility_pole_box", -14.0, 2.75, dims, 0.0, "concrete", length=0.8, width=0.75, height=4.2),
        mp.make_prop("GR_DITCH_N1", "guardrail", -20.0, 2.20, dims, 0.0, "galvanized"),
        mp.make_prop("GR_DITCH_N2", "guardrail", 4.0, 2.20, dims, 0.0, "galvanized"),
        mp.make_prop("GR_DITCH_S1", "guardrail", -4.0, -2.20, dims, 0.0, "galvanized"),
        mp.make_prop("GR_DITCH_S2", "guardrail", 20.0, -2.20, dims, 0.0, "galvanized"),
    ]
    lanes = [
        {"id": "L_FARM_E", "kind": "rural_single_lane", "width": 3.05, "centerline": mp.subsample_polyline(ego_pts, 6)},
        {"id": "L_FARM_W", "kind": "rural_single_lane", "width": 3.05, "centerline": mp.subsample_polyline(opp_pts, 6)},
    ]
    markings = [
        {"kind": "solid", "points": [[-32.0, 1.44], [32.0, 1.44]]},
        {"kind": "solid", "points": [[-32.0, -1.44], [32.0, -1.44]]},
    ]
    meter_annotations = [
        {"p1": [0.0, -1.525], "p2": [0.0, 1.525], "label": "3.05 m 全線等寬單車農路（無避車彎）", "label_en": "3.05 m uniform single-car farm lane (no passing bay)"},
    ]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": sidewalks,
        "forbidden_zones": [],
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "rural_ultra_narrow_farm_300",
            "clear_width_m": 3.05,
            "total_width_m": 3.05,
            "has_standard_passing_bay": False,
            "opponent_modes": ["yielding", "non_yielding"],
        },
    }

    # Head-on single-lane meeting:
    # - yielding mode: WT_1 reverses back out east mouth on ehmi/backoff/priority
    # - non_yielding mode (REG-018): WT_1 refuses to reverse; EGO activates reverse-yield breakout back to west mouth!
    actors = [
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 3.6, s_init=6.5, priority=2, stop_s=22.0, can_reverse=True, reverse_min_s=0.0),
        mp.ActorSpec("WT_1", "work_truck", "truck", "對向農用貨車", "Oncoming Farm Utility Truck", mp.SplinePath(opp_pts), 3.6, s_init=12.0, priority=3, stop_s=23.0, can_reverse=True, reverse_min_s=0.0),
        mp.ActorSpec("SCOOT_1", "scooter", "scooter", "農路跟隨機車", "Rural Farm Scooter", mp.SplinePath(scoot_pts), 3.6, s_init=0.0, priority=3, start_delay=3.2),
    ]

    bp = mp.make_blueprint("rural_ultra_narrow_farm_300", "rural_ultra_narrow_farm", 3.05, 3.05, 1)
    meta_ctx = {
        "conflict_mode": "farm_single_lane_yield",
        "primary_partner": "WT_1",
        "wait_cycle": [["EGO", "WT_1"]],
        "authorized_bypass": True,
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "rural_ultra_narrow_farm",
            "clear_width_m": 3.05,
            "lane_width_m": 3.05,
            "summary": "全線等寬 3.05m 鄉間極窄農路（僅容單車、無任何避車彎），正面相遇以 eHMI 協商倒車退回農路口讓行",
            "summary_en": "Uniform 3.05 m ultra-narrow single-car rural farm road (zero passing bays); head-on reverse yield via eHMI negotiation",
        },
    }
    return geom, actors, meta_ctx


def build_fengshan_exit_queue_spillback(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """
    S15: Fengshan / Prov. 88 Style Freeway Exit Queue Spillback (下交流道排隊回堵).
    3-lane National Freeway 1 mainline (3 x 3.65m) + narrow 0.65m left median + 3.00m outermost right shoulder (-Y)
    + early diverging exit ramp with dense slow exit queue spilling onto outer mainline lane.
    Tests early left lane change past queue tail, anti-cut-in spacing, and cascading tail brake-light shockwaves.
    """
    lane_w = float(dims["roads"]["freeway"]["lane_width"])          # 3.65
    shoulder_w = float(dims["roads"]["freeway"]["shoulder_width"])  # 3.00
    inner_strip_w = 0.65
    main_y_top = mp.r2(lane_w * 3.0 + inner_strip_w)  # 11.60
    bounds = {"minX": -38.0, "maxX": 38.0, "minY": -15.5, "maxY": 14.0}

    main_poly = box(-38.0, 0.0, 38.0, main_y_top)
    # Authentic 3.00m rightmost outer shoulder upstream of exit ramp bifurcation
    right_shoulder_west = box(-38.0, -shoulder_w, 0.0, 0.0)
    main_shoulder_east = box(8.0, -1.35, 38.0, 0.0)
    # Diverging exit ramp branching earlier (Fengshan / 台88 style exit throat)
    ramp_c = mp.catmull_rom_chain([(-8.0, 1.825), (2.0, 0.35), (12.5, -3.85), (24.5, -8.35), (38.0, -10.5)])
    ramp_poly = LineString(ramp_c).buffer(lane_w * 0.56, cap_style=2, join_style=1)
    ramp_outer_sh_pts = [(p[0], p[1] - 1.55) for p in ramp_c[10:]]
    ramp_outer_sh = LineString(ramp_outer_sh_pts).buffer(1.45, cap_style=2, join_style=1)

    drivable = unary_union([
        main_poly, right_shoulder_west, main_shoulder_east, ramp_poly, ramp_outer_sh
    ]).intersection(box(-38.0, -14.5, 38.0, main_y_top)).buffer(0)
    if drivable.geom_type == "MultiPolygon":
        drivable = max(drivable.geoms, key=lambda g: g.area)

    gore_poly = Polygon([(14.5, -0.30), (37.2, -0.30), (37.2, -7.15), (23.2, -5.35)]).buffer(0)
    forbidden_zones = [{
        "id": "FZ_EXIT_GORE",
        "label": "鳳山／台88 出口槽化禁行區",
        "label_en": "Fengshan / Prov. 88 Exit Gore Forbidden Zone",
        "polygon": mp.poly_to_coords(gore_poly),
    }]

    static_props = [
        mp.make_prop("GR_FS1", "guardrail", -22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FS2", "guardrail", 0.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FS3", "guardrail", 22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("JB_FS1", "jersey_barrier", -28.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
        mp.make_prop("JB_FS2", "jersey_barrier", -12.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
    ]

    y_slow = 1.825
    y_mid = 5.475
    y_inner = 9.125
    exit_queue_pts = mp.catmull_rom_chain([
        (-34.0, y_slow), (-18.0, y_slow), (-4.0, 1.45), (5.5, -0.95), (15.5, -5.05), (26.0, -8.85), (34.5, -10.35),
    ])
    mid_pts = mp.make_line_pts((-34.0, y_mid), (34.0, y_mid), 110)
    inner_pts = mp.make_line_pts((-34.0, y_inner), (34.0, y_inner), 110)
    # EGO approaches outer lane behind overflowing exit queue tail -> signals LEFT (-1) early -> smoothly merges into middle lane & exits mainline!
    ego_pts = mp.catmull_rom_chain([
        (-34.0, y_slow), (-26.5, y_slow), (-18.5, 3.55), (-10.0, y_mid), (8.0, y_mid), (22.0, y_mid), (34.0, y_mid),
    ])
    # Adjacent middle-lane vehicle attempting late squeeze/cut-in behind Q_EXIT_4 toward the exit ramp ahead of the gore!
    cutin_pts = mp.catmull_rom_chain([
        (-33.5, y_mid), (-18.0, y_mid), (-6.0, 4.10), (3.5, 1.45), (12.0, -3.05), (22.0, -7.45), (34.0, -10.25),
    ])

    lanes = [
        {"id": "L_FWY_INNER", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_inner], [34.0, y_inner]]},
        {"id": "L_FWY_MID", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_mid], [34.0, y_mid]]},
        {"id": "L_FWY_SLOW", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_slow], [34.0, y_slow]]},
        {"id": "L_EXIT_QUEUE", "kind": "freeway_exit", "width": lane_w, "centerline": mp.subsample_polyline(exit_queue_pts, 5)},
    ]
    markings = [
        {"kind": "dashed", "points": [[-38.0, lane_w], [38.0, lane_w]]},
        {"kind": "dashed", "points": [[-38.0, lane_w * 2.0], [38.0, lane_w * 2.0]]},
        {"kind": "solid", "points": [[-38.0, lane_w * 3.0], [38.0, lane_w * 3.0]]},
        {"kind": "solid", "points": [[-38.0, 0.0], [-8.0, 0.0]]},
        {"kind": "dashed", "points": [[-8.0, 0.0], [12.5, 0.0]]},
        {"kind": "solid", "points": [[12.5, 0.0], [38.0, 0.0]]},
        {"kind": "solid", "points": [[-38.0, -shoulder_w + 0.12], [-8.0, -shoulder_w + 0.12]]},
        {"kind": "gore_hatch", "points": mp.poly_to_coords(gore_poly)},
    ]
    gore_inner = gore_poly.buffer(-0.08)
    for gx in range(15, 39, 3):
        stripe = LineString([(float(gx), -0.1), (float(gx + 3.2), -7.6)]).intersection(gore_inner)
        if not stripe.is_empty and stripe.geom_type == "LineString" and stripe.length >= 0.4:
            markings.append({"kind": "gore_hatch", "points": [[mp.r2(p[0]), mp.r2(p[1])] for p in stripe.coords]})

    meter_annotations = [
        {"p1": [-24.0, lane_w], "p2": [-24.0, lane_w * 2.0], "label": "3.65 m 國道主線車道", "label_en": "3.65 m freeway lane"},
        {"p1": [-20.0, -shoulder_w], "p2": [-20.0, 0.0], "label": "3.00 m 外側路肩", "label_en": "3.00 m right shoulder"},
        {"p1": [6.0, -3.65], "p2": [6.0, 0.0], "label": "3.65 m 鳳山出口回堵道", "label_en": "3.65 m Fengshan exit queue"},
    ]

    gantry_x = -16.0
    gantry_posts = [[gantry_x, mp.r2(main_y_top + 1.45)], [gantry_x, mp.r2(-shoulder_w - 1.45)]]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": [],
        "forbidden_zones": forbidden_zones,
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "fengshan_exit_queue_spillback",
            "highway_subcategory": "exit_queue_spillback",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "total_width_m": mp.r2(lane_w * 3.0 + shoulder_w),
            "lane_width_m": lane_w,
            "shoulder_width_m": shoulder_w,
            "shoulder_side": "right",
            "gantry_x": gantry_x,
            "gantry_posts": gantry_posts,
        },
    }

    actors = [
        mp.ActorSpec("Q_EXIT_1", "heavy_truck", "truck", "下交流道排隊聯結貨車", "Exit Queue Lead Heavy Truck", mp.SplinePath(exit_queue_pts), 3.1, s_init=52.0, v_init=2.5, priority=1),
        mp.ActorSpec("Q_EXIT_2", "sedan", "human", "出口排隊回堵轎車", "Exit Queue Crawling Sedan", mp.SplinePath(exit_queue_pts), 3.2, s_init=40.0, v_init=2.5, priority=1),
        mp.ActorSpec("Q_EXIT_3", "taxi", "human", "回堵車陣尾端計程車", "Queue-Tail Braking Taxi", mp.SplinePath(exit_queue_pts), 3.2, s_init=29.0, v_init=2.6, priority=1),
        mp.ActorSpec("Q_EXIT_4", "suv", "human", "外線溢流末端休旅車", "Spillback Tail SUV", mp.SplinePath(exit_queue_pts), 3.3, s_init=19.0, v_init=2.7, priority=1),
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_pts), 5.6, s_init=1.5, v_init=4.0, priority=2, stop_s=11.0, turn_signal_window=(7.0, 32.0, -1)),
        mp.ActorSpec("VEH_CUTIN", "suv", "human", "中線意圖插隊休旅車", "Middle-Lane Late Cut-In SUV", mp.SplinePath(cutin_pts), 4.6, s_init=1.0, v_init=3.8, priority=3, start_delay=2.2, turn_signal_window=(18.0, 48.0, 1)),
        mp.ActorSpec("VEH_MID1", "sedan", "human", "中線順行轎車", "Middle-Lane Cruising Sedan", mp.SplinePath(mid_pts), 6.4, s_init=36.0, v_init=6.0, priority=1),
        mp.ActorSpec("VEH_IN1", "sedan", "human", "內線快速超車轎車", "Inner-Lane Passing Sedan", mp.SplinePath(inner_pts), 7.2, s_init=20.0, v_init=6.8, priority=1),
        mp.ActorSpec("VEH_IN2", "suv", "human", "內線錯落跟車休旅", "Inner-Lane Staggered SUV", mp.SplinePath(inner_pts), 7.0, s_init=4.0, v_init=6.5, priority=1),
    ]

    bp = mp.make_blueprint("fengshan_exit_queue_spillback", "freeway", mp.r2(lane_w * 3.0 + shoulder_w), mp.r2(lane_w * 3.0), 3, has_forbidden_zone=True)
    meta_ctx = {
        "conflict_mode": "ramp_merge",
        "primary_partner": "Q_EXIT_4",
        "wait_cycle": [["EGO", "Q_EXIT_4"], ["EGO", "VEH_CUTIN"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "freeway",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "lane_width_m": lane_w,
            "summary": "鳳山／台88風格下交流道排隊回堵溢流至主線外道，搭配 3.00m 最右側路肩、尾端煞車波浪與提早變道防插隊",
            "summary_en": "Fengshan/Prov. 88 exit queue spillback onto mainline outer lane, 3.00 m rightmost shoulder, tail brake waves & early lane change",
        },
    }
    return geom, actors, meta_ctx


def build_freeway_crash_severity_variant(
    severity: str, dims: Dict[str, Any], mp: Any
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Any]]:
    """
    Build S34 National Freeway crash severity variant ('minor' | 'moderate' | 'severe')
    on the symmetric 3 x 3.65m mainline + 3.00m rightmost outer shoulder (-Y) cross-section.
    """
    lane_w = float(dims["roads"]["freeway"]["lane_width"])          # 3.65
    shoulder_w = float(dims["roads"]["freeway"]["shoulder_width"])  # 3.00
    inner_strip_w = 0.65
    main_y_top = mp.r2(lane_w * 3.0 + inner_strip_w)  # 11.60
    y_slow = 1.825
    y_mid = 5.475
    y_inner = 9.125

    roadside_barriers = [
        mp.make_prop("GR_FC1", "guardrail", -22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FC2", "guardrail", 0.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("GR_FC3", "guardrail", 22.0, main_y_top + 0.55, dims, 0.0, "galvanized"),
        mp.make_prop("JB_FC1", "jersey_barrier", -26.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
        mp.make_prop("JB_FC2", "jersey_barrier", 2.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
        mp.make_prop("JB_FC3", "jersey_barrier", 26.0, -shoulder_w - 0.65, dims, 0.0, "concrete"),
    ]
    mid_pts = mp.make_line_pts((-34.0, y_mid), (34.0, y_mid), 110)
    inner_pts = mp.make_line_pts((-34.0, y_inner), (34.0, y_inner), 110)

    if severity == "minor":
        # Minor: single breakdown / fender-bender pulled completely into the 3.00m rightmost shoulder + triangle + 2 cones; smooth outer-lane pass!
        crash_fz = Polygon([
            (0.5, -2.90), (4.5, -0.30), (17.5, -0.30), (18.5, -2.90),
        ]).buffer(0)
        static_props = [
            mp.make_prop("CRASH_FWY_1", "sedan", 12.0, -1.55, dims, 0.04, "crash_hazard"),
            mp.make_prop("TRIANGLE_FWY_1", "cone", 1.5, -1.60, dims, 0.0, "warning_triangle"),
            mp.make_prop("CONE_F1", "cone", 5.5, -0.85, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_F2", "cone", 16.5, -1.45, dims, 0.0, "safety_orange"),
        ] + roadside_barriers
        # EGO shifts gently left within outer slow lane past shoulder breakdown then centers back!
        ego_minor_pts = mp.catmull_rom_chain([
            (-34.0, y_slow), (-12.0, y_slow), (-2.0, 2.30), (14.0, 2.30), (24.0, y_slow), (34.0, y_slow),
        ])
        actors = [
            mp.ActorSpec("Q_DIV_1", "taxi", "human", "外線順行計程車", "Outer-Lane Passing Taxi", mp.SplinePath(ego_minor_pts), 6.2, s_init=24.0, v_init=5.8, priority=1),
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(ego_minor_pts), 6.4, s_init=3.0, v_init=5.8, priority=2),
            mp.ActorSpec("VEH_MID1", "sedan", "human", "中線順行轎車", "Middle-Lane Cruising Sedan", mp.SplinePath(mid_pts), 6.8, s_init=18.0, v_init=6.4, priority=1),
            mp.ActorSpec("VEH_IN1", "sedan", "human", "內線快速轎車", "Inner-Lane Passing Sedan", mp.SplinePath(inner_pts), 7.6, s_init=12.0, v_init=7.2, priority=1),
        ]
        forbidden_zones = [{
            "id": "FZ_CRASH_LANE",
            "label": "國道路肩故障警示區",
            "label_en": "Freeway Shoulder Breakdown Warning Zone",
            "polygon": mp.poly_to_coords(crash_fz),
        }]
        return static_props, forbidden_zones, actors

    if severity == "severe":
        # Severe: 3-car multi-lane pileup closing outer + middle lanes + full barricade/cone taper + flashing ambulance & fire truck on emergency shoulder + forced inner-lane evacuation!
        crash_fz = Polygon([
            (-8.5, 0.08), (1.0, 7.18), (24.5, 7.18), (26.0, 0.08),
        ]).buffer(0)
        static_props = [
            mp.make_prop("CRASH_FWY_1", "sedan", 9.5, 2.25, dims, 0.32, "crash_hazard"),
            mp.make_prop("CRASH_FWY_2", "suv", 15.5, 4.95, dims, -0.35, "crash_hazard"),
            mp.make_prop("CRASH_FWY_3", "work_truck", 21.2, 2.05, dims, 0.22, "crash_hazard"),
            mp.make_prop("BAR_FS1", "barricade", -2.5, 2.35, dims, 0.30, "striped"),
            mp.make_prop("BAR_FS2", "barricade", 2.2, 5.15, dims, 0.30, "striped"),
            mp.make_prop("ARROW_FWY", "arrow_board", -4.8, 1.85, dims, 0.0, "amber"),
            mp.make_prop("CONE_S1", "cone", -7.8, 0.45, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S2", "cone", -6.2, 1.65, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S3", "cone", -4.5, 2.95, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S4", "cone", -2.8, 4.25, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S5", "cone", -1.0, 5.55, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S6", "cone", 1.1, 6.85, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S7", "cone", 10.5, 6.85, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S8", "cone", 18.5, 6.85, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S9", "cone", 24.2, 6.80, dims, 0.0, "safety_orange"),
            mp.make_prop("CONE_S10", "cone", 25.2, 3.40, dims, 0.0, "safety_orange"),
        ] + roadside_barriers
        divert_severe_pts = mp.catmull_rom_chain([
            (-34.0, y_slow), (-27.0, y_slow), (-19.0, y_mid), (-10.5, y_inner), (6.0, y_inner), (24.0, y_inner), (34.0, y_inner),
        ])
        mid_divert_pts = mp.catmull_rom_chain([
            (-34.0, y_mid), (-22.0, y_mid), (-12.5, y_inner), (8.0, y_inner), (34.0, y_inner),
        ])
        shoulder_rescue_pts = mp.make_line_pts((-34.0, -1.50), (34.0, -1.50), 110)
        flagger_pts = mp.make_line_pts((-11.0, -4.55), (-10.95, -4.55), 20)
        actors = [
            mp.ActorSpec("FLAGGER_FWY", "flagger", "flagger", "國道封閉交管警員", "Freeway Closure Traffic Officer", mp.SplinePath(flagger_pts), 0.0, priority=0, is_ped=True, is_flagger=True),
            mp.ActorSpec("AMB_1", "ambulance", "ambulance", "路肩急馳救護車（鳴笛）", "Shoulder Rescue Ambulance (Siren)", mp.SplinePath(shoulder_rescue_pts), 6.2, s_init=22.0, v_init=5.6, priority=0, siren=True),
            mp.ActorSpec("FIRE_1", "fire_truck", "truck", "國道消防搶救車（警示）", "Freeway Fire Rescue Truck", mp.SplinePath(shoulder_rescue_pts), 5.6, s_init=2.0, v_init=5.0, priority=1, siren=True, start_delay=1.2),
            mp.ActorSpec("VEH_IN1", "suv", "human", "內線疏散前導休旅車", "Inner-Lane Evacuation Lead SUV", mp.SplinePath(inner_pts), 5.8, s_init=36.0, v_init=5.2, priority=1),
            mp.ActorSpec("VEH_MID1", "sedan", "human", "中線強制匯入內線轎車", "Middle-Lane Diverted Sedan", mp.SplinePath(mid_divert_pts), 4.8, s_init=12.0, v_init=3.8, priority=1, turn_signal_window=(10.0, 26.0, -1)),
            mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO 強制分流)", "TAD Autonomous Vehicle (EGO Forced Diversion)", mp.SplinePath(divert_severe_pts), 4.8, s_init=1.5, v_init=3.4, priority=2, stop_s=10.5, turn_signal_window=(7.0, 28.0, -1)),
        ]
        forbidden_zones = [{
            "id": "FZ_CRASH_LANE",
            "label": "國道重大連環事故雙線封閉區",
            "label_en": "Freeway Major 2-Lane Closure Zone",
            "polygon": mp.poly_to_coords(crash_fz),
        }]
        return static_props, forbidden_zones, actors

    # Moderate (default): 2 angled crashed vehicles + arrow truck + 8 taper cones + shoulder traffic officer -> forced left diversion to middle lane
    crash_fz = Polygon([
        (-6.5, 0.08), (1.8, 3.52), (22.5, 3.52), (24.0, 0.08),
    ]).buffer(0)
    static_props = [
        mp.make_prop("CRASH_FWY_1", "sedan", 12.2, 1.85, dims, 0.24, "crash_hazard"),
        mp.make_prop("CRASH_FWY_2", "suv", 18.6, 1.55, dims, -0.28, "crash_hazard"),
        mp.make_prop("WORK_ARROW_1", "work_truck", 4.2, 1.85, dims, 0.0, "work_blue"),
        mp.make_prop("ARROW_FWY", "arrow_board", -0.2, 1.85, dims, 0.0, "amber"),
        mp.make_prop("CONE_F1", "cone", -5.6, 0.48, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F2", "cone", -4.1, 1.05, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F3", "cone", -2.6, 1.62, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F4", "cone", -1.1, 2.20, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F5", "cone", 0.4, 2.75, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F6", "cone", 1.8, 3.22, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F7", "cone", 22.0, 3.15, dims, 0.0, "safety_orange"),
        mp.make_prop("CONE_F8", "cone", 23.1, 1.40, dims, 0.0, "safety_orange"),
    ] + roadside_barriers
    divert_pts = mp.catmull_rom_chain([
        (-34.0, y_slow), (-24.5, y_slow), (-17.0, 3.25), (-9.5, 5.475), (4.0, y_mid), (22.0, y_mid), (34.0, y_mid),
    ])
    flagger_pts = mp.make_line_pts((-11.0, -4.55), (-10.95, -4.55), 20)
    actors = [
        mp.ActorSpec("FLAGGER_FWY", "flagger", "flagger", "國道交管人員", "Freeway Traffic Control Officer", mp.SplinePath(flagger_pts), 0.0, priority=0, is_ped=True, is_flagger=True),
        mp.ActorSpec("Q_DIV_1", "taxi", "human", "前方改道計程車", "Lead Diverting Taxi", mp.SplinePath(divert_pts), 4.6, s_init=13.5, v_init=3.4, priority=1, turn_signal_window=(13.0, 29.0, -1)),
        mp.ActorSpec("EGO", "ego", "ego", "TAD 自駕車 (EGO)", "TAD Autonomous Vehicle (EGO)", mp.SplinePath(divert_pts), 5.0, s_init=1.5, v_init=3.6, priority=2, stop_s=13.0, turn_signal_window=(9.0, 30.0, -1)),
        mp.ActorSpec("VEH_MID1", "sedan", "human", "中線分流前車", "Middle-Lane Lead Sedan", mp.SplinePath(mid_pts), 5.6, s_init=36.0, v_init=5.2, priority=1),
        mp.ActorSpec("VEH_MID2", "suv", "human", "中線禮讓休旅車", "Middle-Lane Yielding SUV", mp.SplinePath(mid_pts), 5.2, s_init=4.0, v_init=4.4, priority=3, start_delay=2.2),
        mp.ActorSpec("VEH_IN1", "sedan", "human", "內線高速通過轎車", "Inner-Lane Passing Sedan", mp.SplinePath(inner_pts), 7.0, s_init=24.0, v_init=6.6, priority=1),
        mp.ActorSpec("TRUCK_IN", "heavy_truck", "truck", "內線大貨車", "Inner-Lane Heavy Truck", mp.SplinePath(inner_pts), 6.0, s_init=5.0, v_init=5.6, priority=1),
    ]
    forbidden_zones = [{
        "id": "FZ_CRASH_LANE",
        "label": "國道外側事故封閉警戒區",
        "label_en": "Freeway Outer-Lane Crash Closure Zone",
        "polygon": mp.poly_to_coords(crash_fz),
    }]
    return static_props, forbidden_zones, actors


def build_freeway_crash_closure_diversion(code: str, dims: Dict[str, Any], mp: Any) -> Tuple[Dict[str, Any], List[Any], Dict[str, Any]]:
    """
    S34: Freeway Crash Lane Closure, Queue Spillback & Forced Diversion (國道事故占用回堵與封道改道).
    3-lane National Freeway 3 mainline (3 x 3.65m) + 0.65m narrow left median + full-length 3.00m rightmost outer shoulder (-Y).
    Supports genuine 3-level crash severity ('minor' / 'moderate' / 'severe') updating 3D obstacles, rescue units & diversion trajectories.
    """
    lane_w = float(dims["roads"]["freeway"]["lane_width"])          # 3.65
    shoulder_w = float(dims["roads"]["freeway"]["shoulder_width"])  # 3.00
    inner_strip_w = 0.65
    main_y_top = mp.r2(lane_w * 3.0 + inner_strip_w)  # 11.60
    bounds = {"minX": -38.0, "maxX": 38.0, "minY": -6.0, "maxY": 14.0}

    drivable = box(-38.0, -shoulder_w, 38.0, main_y_top)
    # Safe off-road embankment apron south of the shoulder barrier for traffic control officer staging
    ped_walkable = [mp.poly_to_coords(box(-38.0, -5.6, 38.0, -shoulder_w))]

    minor_props, minor_fz, _ = build_freeway_crash_severity_variant("minor", dims, mp)
    static_props, forbidden_zones, actors = build_freeway_crash_severity_variant("moderate", dims, mp)
    severe_props, severe_fz, _ = build_freeway_crash_severity_variant("severe", dims, mp)

    y_slow = 1.825
    y_mid = 5.475
    y_inner = 9.125

    lanes = [
        {"id": "L_FWY_INNER", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_inner], [34.0, y_inner]]},
        {"id": "L_FWY_MID", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_mid], [34.0, y_mid]]},
        {"id": "L_FWY_SLOW", "kind": "freeway_main", "width": lane_w, "centerline": [[-34.0, y_slow], [-7.5, y_slow]]},
    ]
    markings = [
        {"kind": "dashed", "points": [[-38.0, lane_w], [38.0, lane_w]]},
        {"kind": "dashed", "points": [[-38.0, lane_w * 2.0], [38.0, lane_w * 2.0]]},
        {"kind": "solid", "points": [[-38.0, lane_w * 3.0], [38.0, lane_w * 3.0]]},
        {"kind": "solid", "points": [[-38.0, 0.0], [38.0, 0.0]]},
        {"kind": "solid", "points": [[-38.0, -shoulder_w + 0.12], [38.0, -shoulder_w + 0.12]]},
    ]
    meter_annotations = [
        {"p1": [-24.0, lane_w], "p2": [-24.0, lane_w * 2.0], "label": "3.65 m 國道主線車道", "label_en": "3.65 m freeway lane"},
        {"p1": [-20.0, -shoulder_w], "p2": [-20.0, 0.0], "label": "3.00 m 外側路肩", "label_en": "3.00 m right shoulder"},
        {"p1": [8.0, 0.0], "p2": [8.0, lane_w], "label": "3.65 m 事故封閉車道", "label_en": "3.65 m crash-closed lane"},
    ]

    gantry_x = -18.0
    gantry_posts = [[gantry_x, mp.r2(main_y_top + 1.45)], [gantry_x, mp.r2(-shoulder_w - 1.45)]]

    geom = {
        "bounds": bounds,
        "drivable_polygon": mp.poly_to_coords(drivable),
        "drivable_holes": [],
        "pedestrian_walkable": ped_walkable,
        "forbidden_zones": forbidden_zones,
        "lanes": lanes,
        "crosswalks": [],
        "markings": markings,
        "static_props": static_props,
        "severity_variants": {
            "minor": {"static_props": minor_props, "forbidden_zones": minor_fz},
            "moderate": {"static_props": static_props, "forbidden_zones": forbidden_zones},
            "severe": {"static_props": severe_props, "forbidden_zones": severe_fz},
        },
        "meter_annotations": meter_annotations,
        "metadata": {
            "blueprint_id": "freeway_crash_closure_diversion",
            "highway_subcategory": "crash_lane_closure",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "total_width_m": mp.r2(lane_w * 3.0 + shoulder_w),
            "lane_width_m": lane_w,
            "shoulder_width_m": shoulder_w,
            "shoulder_side": "right",
            "gantry_x": gantry_x,
            "gantry_posts": gantry_posts,
            "crash_severities": ["minor", "moderate", "severe"],
            "default_crash_severity": "moderate",
        },
    }

    bp = mp.make_blueprint("freeway_crash_closure_diversion", "freeway", mp.r2(lane_w * 3.0 + shoulder_w), mp.r2(lane_w * 3.0), 3, has_forbidden_zone=True)
    meta_ctx = {
        "conflict_mode": "ramp_merge",
        "primary_partner": "Q_DIV_1",
        "wait_cycle": [["EGO", "Q_DIV_1"], ["EGO", "VEH_MID2"]],
        "road_blueprint": bp,
        "road_spec": {
            "road_class": "freeway",
            "clear_width_m": mp.r2(lane_w * 3.0),
            "lane_width_m": lane_w,
            "summary": "國道三線事故占用與封道改道（支援輕微路肩故障／中度外線封閉／重大雙線連環＋救護消防進駐三級切換）",
            "summary_en": "3-lane freeway crash closure (3-level severity: minor shoulder breakdown, moderate 1-lane block, severe 2-lane pileup + rescue units)",
        },
    }
    return geom, actors, meta_ctx


def poly_to_coords_safe(poly: Polygon, mp: Any) -> List[List[float]]:
    return mp.poly_to_coords(poly)
