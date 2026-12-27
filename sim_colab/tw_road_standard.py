#!/usr/bin/env python3
"""
Unified Taiwan Road Engineering Standard Module (Single Source of Truth).

Provides parametric geometry helpers shared across all standard Taiwan roads,
intersections, markings, clipping exclusions, and helical ramp elevation so
both Python physics and Three.js rendering match 1:1 in metric meters.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Sequence, Tuple

from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import unary_union

# ---------------------------------------------------------------------------
# Taiwan Urban Road & Marking Metric Constants (1:1 meters)
# ---------------------------------------------------------------------------
LANE_WIDTH_URBAN_M = 3.25
STANDARD_4LANE_ARM_WIDTH_M = LANE_WIDTH_URBAN_M * 4.0  # 13.00 m symmetric
STOP_LINE_WIDTH_M = 0.35
SCOOTER_STOP_BOX_DEPTH_M = 2.80
SCOOTER_STOP_BOX_SIDE_INSET_M = 0.15
CROSSWALK_DEPTH_M = 3.80
CROSSWALK_STRIPE_W_M = 0.40
CROSSWALK_STRIPE_GAP_M = 0.40
TWO_STAGE_BOX_WIDTH_M = 4.60   # Long side parallel & flush against rear crosswalk (4.20-4.80m multi-lane)
TWO_STAGE_BOX_LENGTH_M = 2.00  # Short side depth perpendicular to rear crosswalk (1.80-2.10m)
TWO_STAGE_BOX_GAP_M = 0.75     # Rear edge gap ahead of crosswalk inner edge (0.60-0.90m)
DOUBLE_YELLOW_WIDTH_M = 0.10
DOUBLE_YELLOW_GAP_M = 0.10
DASHED_LANE_DASH_M = 4.0
DASHED_LANE_GAP_M = 6.0

# Shared S33 spiral parking helix parameters (identical in Python & Three.js)
SPIRAL_INNER_R_M = 5.0
SPIRAL_OUTER_R_M = 12.2
SPIRAL_THETA_START_RAD = -math.pi * 0.5
SPIRAL_THETA_BEGIN_RAD = -math.pi * 0.55
SPIRAL_THETA_END_RAD = math.pi * 2.20
SPIRAL_TURNS = 1.35
SPIRAL_RISE_PER_TURN_M = 3.50

# Absolute Traffic Signal Prohibition Blocklists (Rule 4 / Problems 2, 7, 9)
SIGNAL_FORBIDDEN_ROAD_CLASSES = frozenset({
    "spiral_parking_ramp",
    "surface_parking_lot",
    "underground_garage",
    "river_bridge",
    "freeway",
    "expressway",
    "rural_ultra_narrow_farm",
    "mountain_curve",
    "narrow_alley",
    "peak_market",
    "night_market",
    "night_market_barricade",
    "old_street",
    "temple_procession",
    "roundabout",
    "workzone",
    "road_crash",
})

SIGNAL_FORBIDDEN_BLUEPRINTS = frozenset({
    "spiral_parking_ramp_3d",
    "surface_parking_lot_250",
    "underground_garage_ramp",
    "river_bridge_liling",
    "freeway_tunnel_portal",
    "expressway_short_ramp",
    "freeway_interchange_weave",
    "freeway_stop_and_go_jam",
    "rural_ultra_narrow_farm_300",
    "road_crash_incident_bypass",
    "mountain_fog_blind_curve",
    "hillside_8pct_skew_junction",
})


def _r2(v: float) -> float:
    return round(float(v), 2)


def _r3(v: float) -> float:
    return round(float(v), 3)


def tw_helix_z(
    theta: float,
    theta_start: float = SPIRAL_THETA_START_RAD,
    rise_per_turn: float = SPIRAL_RISE_PER_TURN_M,
) -> float:
    """Single-truth helical ramp elevation z(theta) shared by Python & Three.js."""
    return ((theta - theta_start) / (2.0 * math.pi)) * rise_per_turn


def unwrap_spiral_theta(x: float, y: float) -> float:
    """Unwrap atan2(y, x) continuously with branch cut at -0.55*pi (outside [-0.48*pi, +1.38*pi])."""
    th = math.atan2(y, x)
    if th < -math.pi * 0.55:
        th += 2.0 * math.pi
    return th


def build_oriented_box_polygon(
    cx: float,
    cy: float,
    heading: float,
    length: float,
    width: float,
    pad: float = 0.0,
) -> Polygon:
    """
    Build a Shapely rectangle centered at (cx, cy) aligned with `heading`:
      - `length` along (cos(h), sin(h))
      - `width` perpendicular (-sin(h), cos(h))
    """
    hl = max(0.05, length * 0.5 + pad)
    hw = max(0.05, width * 0.5 + pad)
    c = math.cos(heading)
    s = math.sin(heading)
    corners = [
        (cx + hl * c - hw * s, cy + hl * s + hw * c),
        (cx + hl * c + hw * s, cy + hl * s - hw * c),
        (cx - hl * c + hw * s, cy - hl * s - hw * c),
        (cx - hl * c - hw * s, cy - hl * s + hw * c),
    ]
    return Polygon(corners)


def build_standard_4way_intersection_markings(
    code: str = "S01",
    arm_w: float = STANDARD_4LANE_ARM_WIDTH_M,
    ext_x: float = 34.0,
    ext_y: float = 30.0,
    cw_x: float = 16.0,
    cw_y: float = 15.0,
    cw_len: float = CROSSWALK_DEPTH_M,
    stop_box_gap: float = 0.25,
    include_two_stage: bool = True,
    include_no_moto: bool = True,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Build unified, strictly symmetric Taiwan 4-lane signalized 4-way intersection
    crosswalks, base road markings (double-yellow, dashed lane lines, car stop lines),
    and Taiwan overlay markings (4-way scooter stop boxes + SE/NE two-stage turn boxes).

    Outer-to-inner exact order on every approach:
      Double-yellow & dashed dividers (stop 0.25m outside stop line)
        -> Car stop line (0.35m thick)
        -> Scooter stop box (2.80m deep, width = right_half - 0.30m, NEVER crosses double-yellow)
        -> Continuous zebra crosswalk (3.80m deep, 0.40m stripes, ZERO center island)
        -> Intersection box (2.40m x 4.80m two-stage turn boxes in right inner corners ahead of cross crosswalk)
    """
    half_w = arm_w * 0.5  # 6.50m
    lane_w = half_w * 0.5  # 3.25m
    cw_w = _r2(arm_w - 0.6)  # 12.40m
    sbox_w = _r2(half_w - 2.0 * SCOOTER_STOP_BOX_SIDE_INSET_M)  # 6.20m
    sbox_d = SCOOTER_STOP_BOX_DEPTH_M  # 2.80m
    sbox_center_lat = _r2(half_w * 0.5)  # 3.25m

    crosswalks = [
        {"x": _r2(cw_x), "y": 0.0, "heading": 0.0, "width": cw_w, "length": cw_len, "stripe_width": CROSSWALK_STRIPE_W_M, "stripe_gap": CROSSWALK_STRIPE_GAP_M},
        {"x": _r2(-cw_x), "y": 0.0, "heading": 0.0, "width": cw_w, "length": cw_len, "stripe_width": CROSSWALK_STRIPE_W_M, "stripe_gap": CROSSWALK_STRIPE_GAP_M},
        {"x": 0.0, "y": _r2(-cw_y), "heading": _r3(math.pi / 2), "width": cw_w, "length": cw_len, "stripe_width": CROSSWALK_STRIPE_W_M, "stripe_gap": CROSSWALK_STRIPE_GAP_M},
        {"x": 0.0, "y": _r2(cw_y), "heading": _r3(math.pi / 2), "width": cw_w, "length": cw_len, "stripe_width": CROSSWALK_STRIPE_W_M, "stripe_gap": CROSSWALK_STRIPE_GAP_M},
    ]

    # Outer edges of crosswalks
    cw_outer_x = cw_x + cw_len * 0.5  # 17.90
    cw_outer_y = cw_y + cw_len * 0.5  # 16.90

    # Scooter stop box centers (strictly between car stop line & crosswalk)
    sbox_cx = _r2(cw_outer_x + stop_box_gap + sbox_d * 0.5)  # 19.55
    sbox_cy = _r2(cw_outer_y + stop_box_gap + sbox_d * 0.5)  # 18.55

    # Car stop lines flush at outer rear edge of each scooter stop box
    stopline_x = _r2(sbox_cx + sbox_d * 0.5)  # 20.95
    stopline_y = _r2(sbox_cy + sbox_d * 0.5)  # 19.95

    # Dividers stop 0.25m cleanly outside stop lines
    div_stop_x = _r2(stopline_x + 0.25)  # 21.20
    div_stop_y = _r2(stopline_y + 0.25)  # 20.20

    edge_pad = _r2(half_w - 0.10)  # 6.40
    center_pad = 0.15

    markings: List[Dict[str, Any]] = [
        # Central double-yellow solid centerlines stopping cleanly outside stop boxes
        {"kind": "double_yellow", "points": [[-ext_x, 0.0], [-div_stop_x, 0.0]]},
        {"kind": "double_yellow", "points": [[div_stop_x, 0.0], [ext_x, 0.0]]},
        {"kind": "double_yellow", "points": [[0.0, -ext_y], [0.0, -div_stop_y]]},
        {"kind": "double_yellow", "points": [[0.0, div_stop_y], [0.0, ext_y]]},
        # Same-direction dashed lane lines at +-3.25m stopping cleanly outside stop boxes
        {"kind": "dashed", "points": [[-ext_x, -lane_w], [-div_stop_x, -lane_w]]},
        {"kind": "dashed", "points": [[-ext_x, lane_w], [-div_stop_x, lane_w]]},
        {"kind": "dashed", "points": [[div_stop_x, -lane_w], [ext_x, -lane_w]]},
        {"kind": "dashed", "points": [[div_stop_x, lane_w], [ext_x, lane_w]]},
        {"kind": "dashed", "points": [[lane_w, -ext_y], [lane_w, -div_stop_y]]},
        {"kind": "dashed", "points": [[-lane_w, -ext_y], [-lane_w, -div_stop_y]]},
        {"kind": "dashed", "points": [[lane_w, div_stop_y], [lane_w, ext_y]]},
        {"kind": "dashed", "points": [[-lane_w, div_stop_y], [-lane_w, ext_y]]},
        # Car stop lines (0.35m thick) strictly on right-hand approach half behind scooter stop box
        {"kind": "stop_line", "points": [[-stopline_x, -edge_pad], [-stopline_x, -center_pad]]},
        {"kind": "stop_line", "points": [[stopline_x, center_pad], [stopline_x, edge_pad]]},
        {"kind": "stop_line", "points": [[center_pad, -stopline_y], [edge_pad, -stopline_y]]},
        {"kind": "stop_line", "points": [[-edge_pad, stopline_y], [-center_pad, stopline_y]]},
    ]

    tw_markings: List[Dict[str, Any]] = [
        # All 4 approaches get right-half scooter stop boxes facing oncoming traffic
        {
            "id": f"TWM_SBOX_{code}_W",
            "kind": "scooter_stop_box",
            "x": _r2(-sbox_cx), "y": _r2(-sbox_center_lat), "heading": 0.0,
            "width": sbox_w, "length": sbox_d, "label": "機車停等區",
        },
        {
            "id": f"TWM_SBOX_{code}_E",
            "kind": "scooter_stop_box",
            "x": _r2(sbox_cx), "y": _r2(sbox_center_lat), "heading": _r3(math.pi),
            "width": sbox_w, "length": sbox_d, "label": "機車停等區",
        },
        {
            "id": f"TWM_SBOX_{code}_S",
            "kind": "scooter_stop_box",
            "x": _r2(sbox_center_lat), "y": _r2(-sbox_cy), "heading": _r3(math.pi / 2),
            "width": sbox_w, "length": sbox_d, "label": "機車停等區",
        },
        {
            "id": f"TWM_SBOX_{code}_N",
            "kind": "scooter_stop_box",
            "x": _r2(-sbox_center_lat), "y": _r2(sbox_cy), "heading": _r3(-math.pi / 2),
            "width": sbox_w, "length": sbox_d, "label": "機車停等區",
        },
    ]

    if include_two_stage:
        # Inner edges of the 4 crosswalks
        cw_inner_x = cw_x - cw_len * 0.5  # 14.10
        cw_inner_y = cw_y - cw_len * 0.5  # 13.10
        tb_w = TWO_STAGE_BOX_WIDTH_M      # 4.60m LONG side parallel to crosswalk (never crosses double-yellow or curb!)
        tb_l = TWO_STAGE_BOX_LENGTH_M     # 2.00m SHORT side depth perpendicular to crosswalk (ratio 2.30 >= 1.5!)
        tb_gap = TWO_STAGE_BOX_GAP_M      # 0.75m rear edge clearance from crosswalk inner edge
        lat_c = _r2(half_w * 0.5)         # 3.25m centered cleanly inside [0.95, 5.55] on right half

        # 4-Quadrant Taiwan Standard Two-Stage Left-Turn Boxes (absolute 2D top-down orientation):
        # 1. NW (top-left): directly below North crosswalk, West half, HORIZONTAL (E-W 4.60m > N-S 2.00m), faces South (-pi/2)
        nw_y = _r2(cw_inner_y - tb_gap - tb_l * 0.5)      # +11.35
        # 2. NE (top-right): directly left of East crosswalk, North half, VERTICAL (N-S 4.60m > E-W 2.00m), faces West (pi)
        ne_x = _r2(cw_inner_x - tb_gap - tb_l * 0.5)      # +12.35
        # 3. SE (bottom-right): directly above South crosswalk, East half, HORIZONTAL (E-W 4.60m > N-S 2.00m), faces North (+pi/2)
        se_y = _r2(-cw_inner_y + tb_gap + tb_l * 0.5)     # -11.35
        # 4. SW (bottom-left): directly right of West crosswalk, South half, VERTICAL (N-S 4.60m > E-W 2.00m), faces East (0.0)
        sw_x = _r2(-cw_inner_x + tb_gap + tb_l * 0.5)     # -12.35

        tw_markings.extend([
            {
                "id": f"TWM_2STAGE_{code}_NW",
                "kind": "two_stage_turn_box",
                "x": -lat_c, "y": nw_y, "heading": _r3(-math.pi / 2),
                "width": tb_w, "length": tb_l,
                "label": "待轉區",
                "overflow": False,
            },
            {
                "id": f"TWM_2STAGE_{code}_NE",
                "kind": "two_stage_turn_box",
                "x": ne_x, "y": lat_c, "heading": _r3(math.pi),
                "width": tb_w, "length": tb_l,
                "label": "待轉區",
                "overflow": False,
            },
            {
                "id": f"TWM_2STAGE_{code}_SE",
                "kind": "two_stage_turn_box",
                "x": lat_c, "y": se_y, "heading": _r3(math.pi / 2),
                "width": tb_w, "length": tb_l,
                "label": "待轉區",
                "overflow": False,
                "sign_pos": [_r2(half_w + 1.5), _r2(-cw_y + 1.2)],
            },
            {
                "id": f"TWM_2STAGE_{code}_SW",
                "kind": "two_stage_turn_box",
                "x": sw_x, "y": -lat_c, "heading": 0.0,
                "width": tb_w, "length": tb_l,
                "label": "待轉區",
                "overflow": False,
            },
        ])

    if include_no_moto:
        tw_markings.append({
            "id": f"TWM_NOMOTO_{code}",
            "kind": "no_motorcycle_lane",
            "x": _r2(-stopline_x - 6.0), "y": _r2(-lane_w * 0.5), "heading": 0.0,
            "width": 3.0, "length": 8.5,
            "label": "禁行機車",
        })

    return crosswalks, markings, tw_markings


def build_marking_exclusion_polygons(
    crosswalks: Sequence[Dict[str, Any]],
    tw_markings: Sequence[Dict[str, Any]],
    pad: float = 0.08,
) -> List[Polygon]:
    """Build Shapely polygons for all crosswalks, scooter stop boxes, and two-stage turn boxes."""
    polys: List[Polygon] = []
    for cw in crosswalks or []:
        polys.append(
            build_oriented_box_polygon(
                float(cw["x"]),
                float(cw["y"]),
                float(cw.get("heading", 0.0)),
                float(cw.get("length", CROSSWALK_DEPTH_M)),
                float(cw.get("width", 6.0)),
                pad=pad,
            )
        )
    for m in tw_markings or []:
        kind = m.get("kind")
        if kind == "scooter_stop_box":
            polys.append(
                build_oriented_box_polygon(
                    float(m["x"]),
                    float(m["y"]),
                    float(m.get("heading", 0.0)),
                    float(m.get("length", SCOOTER_STOP_BOX_DEPTH_M)),
                    float(m.get("width", 5.0)),
                    pad=pad,
                )
            )
        elif kind == "two_stage_turn_box":
            polys.append(
                build_oriented_box_polygon(
                    float(m["x"]),
                    float(m["y"]),
                    float(m.get("heading", 0.0)),
                    float(m.get("length", TWO_STAGE_BOX_LENGTH_M)),
                    float(m.get("width", TWO_STAGE_BOX_WIDTH_M)),
                    pad=pad,
                )
            )
    return polys


def clip_markings_against_exclusions(
    markings: Sequence[Dict[str, Any]],
    crosswalks: Sequence[Dict[str, Any]],
    tw_markings: Sequence[Dict[str, Any]],
    pad: float = 0.08,
    min_seg_len: float = 0.60,
) -> List[Dict[str, Any]]:
    """
    Clip ALL solid / double_yellow / dashed lane divider polylines cleanly outside
    every crosswalk, scooter_stop_box, and two_stage_turn_box polygon.
    """
    excl_polys = build_marking_exclusion_polygons(crosswalks, tw_markings, pad=pad)
    if not excl_polys:
        return list(markings)

    excl_union = unary_union(excl_polys)
    clipped: List[Dict[str, Any]] = []

    for m in markings:
        kind = m.get("kind", "")
        pts = m.get("points") or []
        if kind not in ("solid", "double_yellow", "dashed") or len(pts) < 2:
            clipped.append(m)
            continue

        line = LineString([(float(p[0]), float(p[1])) for p in pts])
        if not line.intersects(excl_union):
            clipped.append(m)
            continue

        diff = line.difference(excl_union)
        if diff.is_empty:
            continue

        geoms: List[LineString] = []
        if isinstance(diff, LineString):
            geoms = [diff]
        elif isinstance(diff, MultiLineString):
            geoms = list(diff.geoms)
        elif hasattr(diff, "geoms"):
            geoms = [g for g in diff.geoms if isinstance(g, LineString)]

        for seg in geoms:
            if seg.length < min_seg_len:
                continue
            coords = [[_r2(x), _r2(y)] for x, y in seg.coords]
            if len(coords) >= 2:
                clipped.append({"kind": kind, "points": coords})

    return clipped
