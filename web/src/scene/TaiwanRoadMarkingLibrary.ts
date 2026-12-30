import type { Point2D, RoadGeometry, RoadMarking } from '../types/tad';
import { getRoadElevationPhys } from './coords';

/**
 * Authoritative Taiwan Road Marking Library (《道路交通標誌標線號誌設置規則》)
 *
 * Centralizes statutory dimensions, Z-layer stack, renderOrder hierarchy,
 * applicability gating (so markings are NEVER blindly stamped onto ineligible roads),
 * deduplication, Traditional Chinese text validation, and raised-sidewalk ground elevation.
 */

/**
 * Authoritative metric Z-layer stack (meters above asphalt = 0.000m) + Three.js renderOrder.
 * Strict separation prevents Z-fighting and alpha-sorting inversions (e.g. green crosswalk
 * backing painting over white zebra stripes from oblique 2.5D views).
 */
export const TAIWAN_MARKING_Z_LAYERS = {
  asphalt: 0.0,
  noise: 0.004,
  curbLine: 0.0058,
  roadEdge: 0.006,
  laneLine: 0.0062,
  centerLine: 0.0064,
  stopLine: 0.0068,
  greenCrosswalkBacking: 0.0085,
  yellowBox: 0.009,
  zebraStripes: 0.0098,
  textAndBoxes: 0.0102,
  contactAo: 0.015,
  renderOrder: {
    baseMarking: 0,
    greenCrosswalkBacking: 1,
    stopLine: 2,
    yellowBox: 2,
    zebraStripes: 3,
    textAndBoxes: 4,
    contactAo: 5,
  },
} as const;

export type TaiwanRoadMarkingCode =
  | 'ZEBRA_CROSSWALK'
  | 'STOP_LINE'
  | 'YELLOW_CENTER_LINE'
  | 'WHITE_LANE_LINE'
  | 'ROAD_EDGE_LINE'
  | 'MOTORCYCLE_WAITING_BOX'
  | 'LEFT_TURN_WAITING_AREA'
  | 'YELLOW_BOX_JUNCTION';

export const TAIWAN_ROAD_MARKING_SPECS = {
  /** 《道路交通標誌標線號誌設置規則》第 185 條：枕木紋行人穿越道線 */
  ZEBRA_CROSSWALK: {
    code: 'ZEBRA_CROSSWALK' as const,
    article: '第 185 條',
    nameZh: '枕木紋行人穿越道線',
    nameEn: 'Zebra Pedestrian Crosswalk',
    stripeWidthM: 0.4,
    stripeGapMinM: 0.4,
    stripeGapMaxM: 0.8,
    defaultGapM: 0.4,
    lengthMinM: 2.0,
    lengthMaxM: 8.0,
    defaultLengthM: 3.8,
    intersectionSetbackRangeM: [3.0, 5.0] as const,
  },
  /** 《道路交通標誌標線號誌設置規則》第 170 條：停止線 */
  STOP_LINE: {
    code: 'STOP_LINE' as const,
    article: '第 170 條',
    nameZh: '停止線',
    nameEn: 'Stop Line',
    widthMinM: 0.3,
    widthMaxM: 0.4,
    defaultWidthM: 0.35,
    crosswalkClearanceMinM: 1.0,
    crosswalkClearanceRangeM: [2.0, 3.0] as const,
  },
  /** 《道路交通標誌標線號誌設置規則》第 181 條：行車分向線 / 分向限制線 */
  YELLOW_CENTER_LINE: {
    code: 'YELLOW_CENTER_LINE' as const,
    article: '第 181 條',
    nameZh: '行車分向線',
    nameEn: 'Yellow Center Line',
    widthM: 0.1,
    dashM: 4.0,
    gapM: 6.0,
    doubleGapM: 0.1,
  },
  /** 《道路交通標誌標線號誌設置規則》第 182 條：車道線 */
  WHITE_LANE_LINE: {
    code: 'WHITE_LANE_LINE' as const,
    article: '第 182 條',
    nameZh: '車道線',
    nameEn: 'White Lane Line',
    widthM: 0.1,
    dashM: 4.0,
    gapM: 6.0,
  },
  /** 《道路交通標誌標線號誌設置規則》第 183 條：路面邊線 */
  ROAD_EDGE_LINE: {
    code: 'ROAD_EDGE_LINE' as const,
    article: '第 183 條',
    nameZh: '路面邊線',
    nameEn: 'Road Edge Line',
    widthM: 0.15,
  },
  /** 《道路交通標誌標線號誌設置規則》第 174-2 條：機慢車停等區線 */
  MOTORCYCLE_WAITING_BOX: {
    code: 'MOTORCYCLE_WAITING_BOX' as const,
    article: '第 174-2 條',
    nameZh: '機慢車停等區線',
    nameEn: 'Motorcycle Waiting Box',
    frontBackWidthM: 0.2,
    sideWidthM: 0.15,
    depthMinM: 2.5,
    depthMaxM: 6.0,
    defaultDepthM: 2.8,
    maxSpeedLimitKmh: 60,
    requiresSignalizedIntersection: true,
    forbiddenOnNoMotoLane: true,
    forbiddenOnRightTurnOnRedLane: true,
  },
  /** 《道路交通標誌標線號誌設置規則》第 184 條：機慢車左轉待轉區線 */
  LEFT_TURN_WAITING_AREA: {
    code: 'LEFT_TURN_WAITING_AREA' as const,
    article: '第 184 條',
    nameZh: '左彎待轉區線',
    nameEn: 'Two-Stage Left-Turn Waiting Area',
    borderWidthM: 0.15,
    requiresTwoStageSignage: true,
  },
  /** 《道路交通標誌標線號誌設置規則》第 173 條：網狀線 */
  YELLOW_BOX_JUNCTION: {
    code: 'YELLOW_BOX_JUNCTION' as const,
    article: '第 173 條',
    nameZh: '網狀線',
    nameEn: 'Keep-Clear Yellow Box Junction',
    borderWidthM: 0.2,
    hatchWidthM: 0.1,
    hatchAngleDeg: 45,
  },
} as const;

export interface RoadMarkingApplicabilityContext {
  isIntersection: boolean;
  isSignalized: boolean;
  speedLimitKmh: number;
  hasSidewalks: boolean;
  isBidirectional: boolean;
  hasMultiLanesPerDir: boolean;
  isNoMotorcycleLane?: boolean;
  allowsRightTurnOnRed?: boolean;
  requiresTwoStageLeftTurn?: boolean;
  isEmergencyEntranceOrKeepClear?: boolean;
}

export interface MarkingApplicabilityResult {
  code: TaiwanRoadMarkingCode;
  applicable: boolean;
  basis: 'statutory' | 'road_adapted' | 'not_applicable';
  article: string;
  reasonZh: string;
  reasonEn: string;
}

/**
 * Evaluate whether a statutory Taiwan road marking is legally applicable to a given road context.
 * Guarantees that intersection-only markings (e.g. Art. 174-2 Motorcycle Waiting Box, Art. 184
 * Left-Turn Waiting Area) are NEVER stamped blindly onto mid-block corridors, freeways, or alleys.
 */
export function evaluateMarkingApplicability(
  code: TaiwanRoadMarkingCode,
  ctx: RoadMarkingApplicabilityContext
): MarkingApplicabilityResult {
  const spec = TAIWAN_ROAD_MARKING_SPECS[code];

  switch (code) {
    case 'ZEBRA_CROSSWALK':
      if (ctx.hasSidewalks) {
        return {
          code,
          applicable: true,
          basis: ctx.isIntersection ? 'statutory' : 'road_adapted',
          article: spec.article,
          reasonZh: ctx.isIntersection
            ? '交岔路口兩側銜接人行道，依第 185 條設置枕木紋行人穿越道'
            : '醫院急診路段兩側具人行道與行人穿越需求，依第 185 條規格銜接兩側人行道',
          reasonEn: ctx.isIntersection
            ? 'Signalized intersection linking sidewalks per Art. 185'
            : 'Mid-block pedestrian crossing linking sidewalks per Art. 185',
        };
      }
      return {
        code,
        applicable: false,
        basis: 'not_applicable',
        article: spec.article,
        reasonZh: '無行人穿越需求或非行人通行道路（如國道／封閉路段），不適用',
        reasonEn: 'Not applicable on restricted non-pedestrian roads',
      };

    case 'STOP_LINE':
      if (ctx.isSignalized || ctx.hasSidewalks) {
        return {
          code,
          applicable: true,
          basis: 'statutory',
          article: spec.article,
          reasonZh: '設有號誌或行人穿越道，依第 170 條於穿越道前 2–3 公尺劃設 30–40 公分白色實線',
          reasonEn: 'Required 2-3m before crosswalk/signal per Art. 170 (30-40cm white solid)',
        };
      }
      return {
        code,
        applicable: false,
        basis: 'not_applicable',
        article: spec.article,
        reasonZh: '無號誌且無停讓管制點，不設停止線',
        reasonEn: 'No signal or stop control point',
      };

    case 'YELLOW_CENTER_LINE':
      if (ctx.isBidirectional) {
        return {
          code,
          applicable: true,
          basis: 'statutory',
          article: spec.article,
          reasonZh: '雙向道路劃設黃色行車分向線／雙黃分向限制線分隔對向車流',
          reasonEn: 'Bidirectional roadway requires yellow center separation per Art. 181',
        };
      }
      return {
        code,
        applicable: false,
        basis: 'not_applicable',
        article: spec.article,
        reasonZh: '單行道或單向匝道，不適用行車分向線',
        reasonEn: 'One-way roadway does not use yellow center divider',
      };

    case 'WHITE_LANE_LINE':
      if (ctx.hasMultiLanesPerDir) {
        return {
          code,
          applicable: true,
          basis: 'statutory',
          article: spec.article,
          reasonZh: '同向多車道依第 182 條劃設 10 公分白色車道線（虛線 4m/6m 或快慢分隔實線）',
          reasonEn: 'Multi-lane same-direction carriageway uses 10cm white lane lines per Art. 182',
        };
      }
      return {
        code,
        applicable: false,
        basis: 'not_applicable',
        article: spec.article,
        reasonZh: '單一車道無須劃設同向車道線',
        reasonEn: 'Single lane per direction requires no lane divider',
      };

    case 'ROAD_EDGE_LINE':
      return {
        code,
        applicable: true,
        basis: 'statutory',
        article: spec.article,
        reasonZh: '依第 183 條於車道外側邊緣劃設 15 公分白色實線路面邊線',
        reasonEn: '15cm white solid road edge line per Art. 183',
      };

    case 'MOTORCYCLE_WAITING_BOX': {
      const motoSpec = TAIWAN_ROAD_MARKING_SPECS.MOTORCYCLE_WAITING_BOX;
      if (!ctx.isIntersection || !ctx.isSignalized) {
        return {
          code,
          applicable: false,
          basis: 'not_applicable',
          article: motoSpec.article,
          reasonZh: '第 174-2 條限設於號誌交岔路口停止線後方；路段中行人穿越道非交岔路口，依法不劃設',
          reasonEn: 'Art. 174-2 applies only at signalized intersections, not mid-block crosswalks',
        };
      }
      if (ctx.speedLimitKmh > motoSpec.maxSpeedLimitKmh) {
        return {
          code,
          applicable: false,
          basis: 'not_applicable',
          article: motoSpec.article,
          reasonZh: `速限超過 ${motoSpec.maxSpeedLimitKmh} km/h，依第 174-2 條不得劃設機慢車停等區`,
          reasonEn: `Speed limit exceeds ${motoSpec.maxSpeedLimitKmh} km/h; Art. 174-2 prohibits waiting box`,
        };
      }
      if (ctx.isNoMotorcycleLane || ctx.allowsRightTurnOnRed) {
        return {
          code,
          applicable: false,
          basis: 'not_applicable',
          article: motoSpec.article,
          reasonZh: '禁行機車車道或紅燈允許右轉車道依第 174-2 條不得劃設',
          reasonEn: 'Prohibited on no-motorcycle or right-turn-on-red lanes per Art. 174-2',
        };
      }
      return {
        code,
        applicable: true,
        basis: 'statutory',
        article: motoSpec.article,
        reasonZh: '符合速限 <= 60 km/h 之號誌交岔路口條件，依第 174-2 條設置於停止線後方',
        reasonEn: 'Eligible signalized intersection (<= 60 km/h) per Art. 174-2',
      };
    }

    case 'LEFT_TURN_WAITING_AREA':
      if (!ctx.isIntersection || !ctx.requiresTwoStageLeftTurn) {
        return {
          code,
          applicable: false,
          basis: 'not_applicable',
          article: spec.article,
          reasonZh: '非需兩段式左轉之交岔路口，依第 184 條不劃設左彎待轉區',
          reasonEn: 'Not an intersection requiring two-stage left turn per Art. 184',
        };
      }
      return {
        code,
        applicable: true,
        basis: 'statutory',
        article: spec.article,
        reasonZh: '具兩段式左轉管制之多車道交岔路口，依第 184 條劃設待轉區',
        reasonEn: 'Multi-lane intersection with two-stage left turn signage per Art. 184',
      };

    case 'YELLOW_BOX_JUNCTION':
      if (ctx.isEmergencyEntranceOrKeepClear || ctx.isIntersection) {
        return {
          code,
          applicable: true,
          basis: 'road_adapted',
          article: spec.article,
          reasonZh: '醫院急診出入口／易壅塞區段依第 173 條劃設網狀線告示禁止臨時停車淨空',
          reasonEn: 'Emergency entrance keep-clear yellow box per Art. 173',
        };
      }
      return {
        code,
        applicable: false,
        basis: 'not_applicable',
        article: spec.article,
        reasonZh: '無出入口或易壅塞淨空需求，不設網狀線',
        reasonEn: 'No keep-clear entrance requirement',
      };
  }
}

/**
 * Compute uniform statutory zebra crosswalk stripe lateral offsets (Art. 185: 0.40m stripe,
 * 0.40–0.80m uniform gap) spanning `spanWidthM` cleanly without half-clipped edge stripes.
 */
export function computeZebraStripeOffsets(
  spanWidthM: number,
  stripeWidthM: number = TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.stripeWidthM,
  stripeGapM: number = TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.defaultGapM
): number[] {
  const safeW = Math.max(0.4, stripeWidthM || 0.4);
  const safeGap = Math.max(0.4, Math.min(0.8, stripeGapM || 0.4));
  const pitch = safeW + safeGap;
  const count = Math.max(2, Math.floor((spanWidthM + safeGap) / pitch));
  const totalSpan = count * safeW + (count - 1) * safeGap;
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    offsets.push(-totalSpan * 0.5 + safeW * 0.5 + i * pitch);
  }
  return offsets;
}

/**
 * Deduplicate identical or near-identical polyline road markings of the same kind so
 * duplicate white/yellow lines never stack or Z-fight on the asphalt.
 */
export function deduplicateRoadMarkings(
  markings: readonly RoadMarking[] | undefined
): RoadMarking[] {
  if (!markings || markings.length === 0) return [];
  const seen = new Set<string>();
  const out: RoadMarking[] = [];

  const quantizePt = (p: Point2D): string =>
    `${Math.round(p[0] * 12.5)},${Math.round(p[1] * 12.5)}`; // ~0.08m bucket

  for (const m of markings) {
    if (!m.points || m.points.length < 2) continue;
    const fwd = m.points.map(quantizePt).join('|');
    const rev = [...m.points].reverse().map(quantizePt).join('|');
    const canonical = fwd < rev ? fwd : rev;
    const key = `${m.kind}:${canonical}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

/** Whitelist of statutory Traditional Chinese pavement markings in Taiwan. */
const ALLOWED_ROAD_TEXT_MARKINGS = new Set([
  '禁行機車',
  '機車停等區',
  '機慢車停等區',
  '待轉區',
  '機慢車待轉區',
  '慢車道',
  '公車停靠區',
  '停',
  '讓',
]);

/**
 * Validate Traditional Chinese pavement text marking against statutory Taiwan wording.
 * Rejects garbled, simplified, or unverified invented text.
 */
export function validateRoadTextMarking(text: string): {
  valid: boolean;
  normalized: string;
} {
  const normalized = (text || '').trim();
  if (ALLOWED_ROAD_TEXT_MARKINGS.has(normalized)) {
    return { valid: true, normalized };
  }
  return { valid: false, normalized: '' };
}

/** Standard 2D ray-casting point-in-polygon helper (physics XY meters). */
export function isPointInPolygon2D(
  x: number,
  y: number,
  ring: readonly Point2D[] | undefined
): boolean {
  if (!ring || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Exact top elevation (m) of raised concrete sidewalks rendered in RoadSurfaceMesh.tsx. */
export const SIDEWALK_SURFACE_HEIGHT_M = 0.125;
const CURB_RAMP_BLEND_M = 0.38;

/** Minimum distance from point (x, y) to the nearest boundary edge of a polygon ring. */
function distToPolygonEdge2D(x: number, y: number, ring: readonly Point2D[]): number {
  let minD = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0];
    const ay = ring[j][1];
    const bx = ring[i][0];
    const by = ring[i][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-8) {
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq));
    }
    const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Authoritative VRU ground elevation in physics meters (Z-up):
 * - Returns `roadElev + SIDEWALK_SURFACE_HEIGHT_M` (0.125m) when standing on raised concrete
 *   `pedestrian_walkable` slabs so feet and wheelchair wheels NEVER sink 12.5cm into sidewalks.
 * - Smoothly ramps down over `0.38m` at curb/crosswalk transitions to `roadElev + 0.000m`
 *   on asphalt crosswalks so stepping off/onto curbs is physically continuous.
 */
export function getWalkableGroundElevationPhys(
  x: number,
  y: number,
  roadGeometry?: RoadGeometry | null
): number {
  const baseRoadElev = getRoadElevationPhys(x, y, roadGeometry);
  if (!roadGeometry?.pedestrian_walkable?.length) {
    return baseRoadElev;
  }
  // Skip sidewalk lift on 3D spiral parking ramps
  if (String(roadGeometry.metadata?.blueprint_id ?? '') === 'spiral_parking_ramp_3d') {
    return baseRoadElev;
  }

  for (const poly of roadGeometry.pedestrian_walkable) {
    if (isPointInPolygon2D(x, y, poly)) {
      const edgeDist = distToPolygonEdge2D(x, y, poly);
      // Smooth curb-ramp transition near the drivable road edge
      if (edgeDist < CURB_RAMP_BLEND_M) {
        const frac = Math.max(0, Math.min(1, edgeDist / CURB_RAMP_BLEND_M));
        // Only ramp down along edges bordering drivable asphalt
        const nearRoad =
          isPointInPolygon2D(x, y + CURB_RAMP_BLEND_M, roadGeometry.drivable_polygon) ||
          isPointInPolygon2D(x, y - CURB_RAMP_BLEND_M, roadGeometry.drivable_polygon) ||
          isPointInPolygon2D(x + CURB_RAMP_BLEND_M, y, roadGeometry.drivable_polygon) ||
          isPointInPolygon2D(x - CURB_RAMP_BLEND_M, y, roadGeometry.drivable_polygon);
        if (nearRoad) {
          return baseRoadElev + SIDEWALK_SURFACE_HEIGHT_M * (0.25 + 0.75 * frac);
        }
      }
      return baseRoadElev + SIDEWALK_SURFACE_HEIGHT_M;
    }
  }
  return baseRoadElev;
}
