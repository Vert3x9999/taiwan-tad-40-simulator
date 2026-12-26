import type {
  DimensionsConfig,
  EntityType,
  Point2D,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  StaticProp,
  StaticPropType,
  TrajectoryActor,
} from '../types/tad';
import {
  OCCLUSION_HALF_FOV_RAD,
  computeEgoFrontBumper,
  normalizeAngleRad,
} from './coords';

export interface EgoPose2D {
  x: number;
  y: number;
  heading: number;
}

export interface Occluder2D {
  id?: string;
  x: number;
  y: number;
  heading?: number;
  /** OBB length along local +X (meters). */
  length?: number;
  /** OBB width along local +Y (meters). */
  width?: number;
  /** Circular occluder radius (meters), e.g., umbrella canopy = 1.2m. */
  radius?: number;
  /** Optional explicit convex 2D polygon in physics XY coordinates. */
  polygon?: Point2D[];
}

export interface OcclusionWedgeMeta {
  polygon: Point2D[];
  pL: Point2D;
  pR: Point2D;
  relL: number;
  relR: number;
}

export interface ClipTriangle {
  verts: [Point2D, Point2D, Point2D];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface BufferedClipRegion {
  ring: Point2D[];
  isConvex: boolean;
  triangles: ClipTriangle[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ClippedOcclusionWedge {
  polygons: Point2D[][];
  pL: Point2D;
  pR: Point2D;
  relL: number;
  relR: number;
}

const MIN_NEAR_DIST = 0.15;
const MIN_WEDGE_ANGLE_SPAN = 0.015; // ~0.86 deg
const ARC_STEP_RAD = 0.085; // ~4.9 deg
const FOV_EPS = 1e-4;
const RANGE_EPS = 1e-4;

const OCCLUDING_STATIC_TYPES = new Set<StaticPropType>([
  'stall',
  'night_stall',
  'umbrella',
  'sedan',
  'suv',
  'taxi',
  'work_truck',
  'bus',
  'garbage_truck',
  'sound_wall',
  'arcade_pillar',
  'garage_pillar',
  'bus_shelter',
  'barricade',
  'arrow_board',
  'jersey_barrier',
]);

const OCCLUDING_ENTITY_TYPES = new Set<EntityType>([
  'sedan',
  'suv',
  'taxi',
  'ambulance',
  'fire_truck',
  'bus',
  'garbage_truck',
  'work_truck',
  'heavy_truck',
  'semi_truck',
]);

/** Build 4 corners of an oriented bounding box in physics XY coordinates. */
export function buildObbCorners(
  x: number,
  y: number,
  heading: number,
  length: number,
  width: number
): Point2D[] {
  const hl = length * 0.5;
  const hw = width * 0.5;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [
    [x + hl * c - hw * s, y + hl * s + hw * c],
    [x + hl * c + hw * s, y + hl * s - hw * c],
    [x - hl * c + hw * s, y - hl * s - hw * c],
    [x - hl * c - hw * s, y - hl * s + hw * c],
  ];
}

/**
 * Sutherland-Hodgman clip of a 2D polygon against half-plane:
 * (p - origin) · normal >= offset
 */
function clipPolygonHalfPlane(
  poly: Point2D[],
  ox: number,
  oy: number,
  nx: number,
  ny: number,
  offset: number
): Point2D[] {
  if (poly.length === 0) return [];
  const out: Point2D[] = [];
  const n = poly.length;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = (a[0] - ox) * nx + (a[1] - oy) * ny - offset;
    const db = (b[0] - ox) * nx + (b[1] - oy) * ny - offset;
    const aIn = da >= 0;
    const bIn = db >= 0;

    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-9) {
        const t = da / denom;
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    } else if (!aIn && bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-9) {
        const t = da / denom;
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      out.push(b);
    }
  }
  return out;
}

/**
 * Clip a convex polygon to the disk centered at (ox, oy) of radius R,
 * returning all vertices and segment-circle intersection points inside/on the disk.
 */
function clipPolygonPointsToDisk(
  poly: Point2D[],
  ox: number,
  oy: number,
  radius: number
): Point2D[] {
  if (poly.length < 2) return [];
  const rSq = radius * radius;
  const pts: Point2D[] = [];
  const n = poly.length;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ax = a[0] - ox;
    const ay = a[1] - oy;
    const bx = b[0] - ox;
    const by = b[1] - oy;

    const aInside = ax * ax + ay * ay <= rSq + 1e-9;
    if (aInside) {
      pts.push(a);
    }

    // Intersect segment a->b with circle of radius R
    const dx = bx - ax;
    const dy = by - ay;
    const A = dx * dx + dy * dy;
    if (A < 1e-10) continue;
    const B = 2 * (ax * dx + ay * dy);
    const C = ax * ax + ay * ay - rSq;
    const disc = B * B - 4 * A * C;
    if (disc < 0) continue;

    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-B - sqrtDisc) / (2 * A);
    const t2 = (-B + sqrtDisc) / (2 * A);
    if (t1 > 1e-6 && t1 < 1 - 1e-6) {
      pts.push([a[0] + t1 * dx, a[1] + t1 * dy]);
    }
    if (t2 > 1e-6 && t2 < 1 - 1e-6 && Math.abs(t2 - t1) > 1e-6) {
      pts.push([a[0] + t2 * dx, a[1] + t2 * dy]);
    }
  }

  return pts;
}

function buildWedgePolygon(
  sx: number,
  sy: number,
  heading: number,
  pL: Point2D,
  relL: number,
  pR: Point2D,
  relR: number,
  maxRadius: number
): Point2D[] | null {
  const span = relL - relR;
  if (span < MIN_WEDGE_ANGLE_SPAN) return null;

  const rSafe = Math.max(0.1, maxRadius - RANGE_EPS);
  const phiL = heading + relL;
  const phiR = heading + relR;

  const qL: Point2D = [sx + Math.cos(phiL) * rSafe, sy + Math.sin(phiL) * rSafe];
  const qR: Point2D = [sx + Math.cos(phiR) * rSafe, sy + Math.sin(phiR) * rSafe];

  const steps = Math.max(2, Math.ceil(span / ARC_STEP_RAD));
  const wedge: Point2D[] = [];

  const pushUnique = (pt: Point2D) => {
    const prev = wedge[wedge.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      wedge.push(pt);
    }
  };

  pushUnique(pL);
  pushUnique(qL);
  for (let i = 1; i < steps; i++) {
    const theta = relL - (span * i) / steps;
    const phi = heading + theta;
    pushUnique([sx + Math.cos(phi) * rSafe, sy + Math.sin(phi) * rSafe]);
  }
  pushUnique(qR);
  pushUnique(pR);

  // Close check: ensure first != last and non-degenerate area
  if (wedge.length >= 2) {
    const first = wedge[0];
    const last = wedge[wedge.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
      wedge.pop();
    }
  }
  if (wedge.length < 3) return null;

  // Verify non-trivial signed area (shoelace)
  let area2 = 0;
  for (let i = 0; i < wedge.length; i++) {
    const a = wedge[i];
    const b = wedge[(i + 1) % wedge.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(area2) * 0.5 < 0.04) return null;

  return wedge;
}

function computeCircleWedgeMeta(
  sx: number,
  sy: number,
  heading: number,
  cx: number,
  cy: number,
  radius: number,
  maxRadius: number,
  halfFov: number
): OcclusionWedgeMeta | null {
  const dx = cx - sx;
  const dy = cy - sy;
  const dist = Math.hypot(dx, dy);

  // Skip if origin is inside circle or circle is completely beyond range
  if (dist <= radius + 0.05) return null;
  if (dist - radius >= maxRadius - 0.05) return null;

  const tanDist = Math.sqrt(Math.max(0, dist * dist - radius * radius));
  if (tanDist >= maxRadius - 0.05) return null;

  const centerRel = normalizeAngleRad(Math.atan2(dy, dx) - heading);
  const alpha = Math.asin(Math.min(1, radius / dist));

  // If circle center is behind EGO past 90° + alpha, it cannot overlap ±70°
  if (Math.abs(centerRel) - alpha >= halfFov) return null;

  const safeHalfFov = halfFov - FOV_EPS;
  const rawL = centerRel + alpha;
  const rawR = centerRel - alpha;

  const relL = Math.min(rawL, safeHalfFov);
  const relR = Math.max(rawR, -safeHalfFov);
  if (relL - relR < MIN_WEDGE_ANGLE_SPAN) return null;

  const rayHitOnCircle = (relAngle: number, isExactTangent: boolean): Point2D => {
    const phi = heading + relAngle;
    const ux = Math.cos(phi);
    const uy = Math.sin(phi);
    if (isExactTangent) {
      const d = Math.min(tanDist, maxRadius - RANGE_EPS);
      return [sx + ux * d, sy + uy * d];
    }
    // Ray was clamped to FOV edge; compute entry intersection with circle
    const proj = dx * ux + dy * uy;
    const perpSq = dist * dist - proj * proj;
    const disc = Math.max(0, radius * radius - perpSq);
    const hitDist = Math.max(
      MIN_NEAR_DIST,
      Math.min(proj - Math.sqrt(disc), maxRadius - RANGE_EPS)
    );
    return [sx + ux * hitDist, sy + uy * hitDist];
  };

  const pL = rayHitOnCircle(relL, Math.abs(relL - rawL) < 1e-6);
  const pR = rayHitOnCircle(relR, Math.abs(relR - rawR) < 1e-6);

  const polygon = buildWedgePolygon(sx, sy, heading, pL, relL, pR, relR, maxRadius);
  if (!polygon) return null;
  return { polygon, pL, pR, relL, relR };
}

function computePolygonWedgeMeta(
  sx: number,
  sy: number,
  heading: number,
  polygon: Point2D[],
  maxRadius: number,
  halfFov: number
): OcclusionWedgeMeta | null {
  if (polygon.length < 3) return null;

  const safeHalfFov = halfFov - FOV_EPS;
  const rSafe = Math.max(0.1, maxRadius - RANGE_EPS);

  // Quick bounding-circle rejection
  let cx = 0;
  let cy = 0;
  for (const p of polygon) {
    cx += p[0];
    cy += p[1];
  }
  cx /= polygon.length;
  cy /= polygon.length;

  let boundR = 0;
  for (const p of polygon) {
    const d = Math.hypot(p[0] - cx, p[1] - cy);
    if (d > boundR) boundR = d;
  }
  if (Math.hypot(cx - sx, cy - sy) - boundR >= rSafe) return null;

  // Clip polygon to forward ±70° cone (intersection of 3 half-planes since 70° < 90°)
  const fwdX = Math.cos(heading);
  const fwdY = Math.sin(heading);

  const leftPhi = heading + safeHalfFov;
  const nLeftX = Math.sin(leftPhi);
  const nLeftY = -Math.cos(leftPhi);

  const rightPhi = heading - safeHalfFov;
  const nRightX = -Math.sin(rightPhi);
  const nRightY = Math.cos(rightPhi);

  let clipped = clipPolygonHalfPlane(polygon, sx, sy, fwdX, fwdY, MIN_NEAR_DIST);
  if (clipped.length < 3) return null;
  clipped = clipPolygonHalfPlane(clipped, sx, sy, nLeftX, nLeftY, 0);
  if (clipped.length < 3) return null;
  clipped = clipPolygonHalfPlane(clipped, sx, sy, nRightX, nRightY, 0);
  if (clipped.length < 3) return null;

  // Extract all points inside or on radius rSafe
  const visiblePts = clipPolygonPointsToDisk(clipped, sx, sy, rSafe);
  if (visiblePts.length < 2) return null;

  // Find extreme left (max relAngle) and extreme right (min relAngle) tangent points
  let relL = -Infinity;
  let distL = Infinity;
  let pL: Point2D | null = null;

  let relR = Infinity;
  let distR = Infinity;
  let pR: Point2D | null = null;

  let minDist = Infinity;

  for (const pt of visiblePts) {
    const vx = pt[0] - sx;
    const vy = pt[1] - sy;
    const d = Math.hypot(vx, vy);
    if (d < MIN_NEAR_DIST * 0.5) continue;
    if (d < minDist) minDist = d;

    const rel = Math.max(
      -safeHalfFov,
      Math.min(safeHalfFov, normalizeAngleRad(Math.atan2(vy, vx) - heading))
    );

    if (rel > relL + 1e-5 || (Math.abs(rel - relL) <= 1e-5 && d < distL)) {
      relL = rel;
      distL = d;
      pL = pt;
    }
    if (rel < relR - 1e-5 || (Math.abs(rel - relR) <= 1e-5 && d < distR)) {
      relR = rel;
      distR = d;
      pR = pt;
    }
  }

  if (!pL || !pR) return null;
  if (minDist >= rSafe - 0.05) return null;
  if (relL - relR < MIN_WEDGE_ANGLE_SPAN) return null;

  // Clamp P_L and P_R strictly inside radius rSafe and ±safeHalfFov
  const clampedPL: Point2D = [
    sx + Math.cos(heading + relL) * Math.min(distL, rSafe),
    sy + Math.sin(heading + relL) * Math.min(distL, rSafe),
  ];
  const clampedPR: Point2D = [
    sx + Math.cos(heading + relR) * Math.min(distR, rSafe),
    sy + Math.sin(heading + relR) * Math.min(distR, rSafe),
  ];

  const wedgePoly = buildWedgePolygon(
    sx,
    sy,
    heading,
    clampedPL,
    relL,
    clampedPR,
    relR,
    maxRadius
  );
  if (!wedgePoly) return null;
  return {
    polygon: wedgePoly,
    pL: clampedPL,
    pR: clampedPR,
    relL,
    relR,
  };
}

/**
 * Pure 2D forward-FOV occlusion wedge computation with occluder chord & angle metadata.
 */
export function computeOcclusionWedgesWithMeta(
  egoState: EgoPose2D,
  egoLength: number,
  occluders: readonly Occluder2D[],
  R: number
): OcclusionWedgeMeta[] {
  if (!Number.isFinite(R) || R <= 0.25 || occluders.length === 0) return [];

  const [sx, sy] = computeEgoFrontBumper(
    egoState.x,
    egoState.y,
    egoState.heading,
    egoLength
  );
  const heading = egoState.heading;
  const halfFov = OCCLUSION_HALF_FOV_RAD;

  const wedges: OcclusionWedgeMeta[] = [];

  for (const occ of occluders) {
    let wedge: OcclusionWedgeMeta | null = null;

    if (occ.polygon && occ.polygon.length >= 3) {
      wedge = computePolygonWedgeMeta(sx, sy, heading, occ.polygon, R, halfFov);
    } else if (
      typeof occ.radius === 'number' &&
      occ.radius > 0 &&
      !(typeof occ.length === 'number' && typeof occ.width === 'number')
    ) {
      wedge = computeCircleWedgeMeta(
        sx,
        sy,
        heading,
        occ.x,
        occ.y,
        occ.radius,
        R,
        halfFov
      );
    } else if (
      typeof occ.length === 'number' &&
      occ.length > 0 &&
      typeof occ.width === 'number' &&
      occ.width > 0
    ) {
      const corners = buildObbCorners(
        occ.x,
        occ.y,
        occ.heading ?? 0,
        occ.length,
        occ.width
      );
      wedge = computePolygonWedgeMeta(sx, sy, heading, corners, R, halfFov);
    }

    if (wedge) {
      wedges.push(wedge);
    }
  }

  return wedges;
}

/**
 * Pure 2D forward-FOV occlusion wedge computation (Python-parity contract).
 *
 * - Origin strictly at EGO front bumper: computeEgoFrontBumper(ego.x, ego.y, ego.heading, egoLength)
 * - Strictly clamped inside ±70° forward FOV and radius <= R
 * - NEVER projects backwards, NEVER exceeds R
 */
export function computeOcclusionWedges(
  egoState: EgoPose2D,
  egoLength: number,
  occluders: readonly Occluder2D[],
  R: number
): Point2D[][] {
  return computeOcclusionWedgesWithMeta(egoState, egoLength, occluders, R).map(
    (w) => w.polygon
  );
}

/**
 * Convert static road props into 2D occluder descriptors using dimensions.json fallbacks.
 */
export function buildStaticOccluders(
  staticProps: readonly StaticProp[] | undefined,
  dimensions: DimensionsConfig | null
): Occluder2D[] {
  if (!staticProps || staticProps.length === 0) return [];
  const out: Occluder2D[] = [];

  for (const prop of staticProps) {
    if (!OCCLUDING_STATIC_TYPES.has(prop.type)) continue;

    if (prop.type === 'umbrella') {
      const r = prop.radius ?? dimensions?.entities?.umbrella?.radius ?? 1.2;
      out.push({ id: prop.id, x: prop.x, y: prop.y, radius: r });
      continue;
    }

    const dim = dimensions?.entities?.[prop.type];
    const length = prop.length ?? dim?.length ?? 2.2;
    const width = prop.width ?? dim?.width ?? dim?.depth ?? 1.4;
    if (length > 0 && width > 0) {
      out.push({
        id: prop.id,
        x: prop.x,
        y: prop.y,
        heading: prop.heading ?? 0,
        length,
        width,
      });
    }
  }

  return out;
}

/**
 * Collect dynamic vehicle occluders from a live frame (excluding EGO and non-occluding VRUs).
 */
export function buildDynamicOccluders(
  frame: SimFrame | null,
  actorMap: ReadonlyMap<string, TrajectoryActor>,
  dimensions: DimensionsConfig | null
): Occluder2D[] {
  if (!frame || !frame.entities || frame.entities.length === 0) return [];
  const out: Occluder2D[] = [];

  for (const ent of frame.entities) {
    if (ent.id === 'EGO') continue;
    const actor = actorMap.get(ent.id);
    const type: EntityType = actor?.type ?? 'sedan';
    if (type === 'ego' || !OCCLUDING_ENTITY_TYPES.has(type)) continue;

    const dim = dimensions?.entities?.[type];
    const length = actor?.length ?? dim?.length ?? 4.55;
    const width = actor?.width ?? dim?.width ?? 1.85;
    out.push({
      id: ent.id,
      x: ent.x,
      y: ent.y,
      heading: ent.heading,
      length,
      width,
    });
  }

  return out;
}

/**
 * Convenience helper to compute live occlusion wedges for the current frame and road geometry.
 */
export function computeFrameOcclusionWedges(
  roadGeometry: RoadGeometry | null,
  frame: SimFrame | null,
  actorMap: ReadonlyMap<string, TrajectoryActor>,
  dimensions: DimensionsConfig | null,
  maxRange: number,
  staticOccludersCache?: readonly Occluder2D[]
): { origin: Point2D; wedges: Point2D[][] } | null {
  if (!frame) return null;
  const ego = frame.entities.find(
    (e) => e.id === 'EGO' || actorMap.get(e.id)?.type === 'ego'
  );
  if (!ego) return null;

  const egoActor = actorMap.get(ego.id);
  const egoLength =
    egoActor?.length ?? dimensions?.entities?.ego?.length ?? 4.75;

  const staticOcc =
    staticOccludersCache ??
    buildStaticOccluders(roadGeometry?.static_props, dimensions);
  const dynamicOcc = buildDynamicOccluders(frame, actorMap, dimensions);

  const origin = computeEgoFrontBumper(ego.x, ego.y, ego.heading, egoLength);
  const allOccluders =
    dynamicOcc.length > 0 ? [...staticOcc, ...dynamicOcc] : staticOcc;

  const wedges = computeOcclusionWedges(ego, egoLength, allOccluders, maxRange);
  return { origin, wedges };
}

/**
 * Verify that an entity list contains EGO and return its state + metric length.
 */
export function findEgoInFrame(
  frame: SimFrame | null,
  actorMap: ReadonlyMap<string, TrajectoryActor>,
  dimensions: DimensionsConfig | null
): { ego: SimEntityState; egoLength: number } | null {
  if (!frame) return null;
  const ego = frame.entities.find(
    (e) => e.id === 'EGO' || actorMap.get(e.id)?.type === 'ego'
  );
  if (!ego) return null;
  const egoActor = actorMap.get(ego.id);
  const egoLength =
    egoActor?.length ?? dimensions?.entities?.ego?.length ?? 4.75;
  return { ego, egoLength };
}

// ---------------------------------------------------------------------------
// Buffered Road Polygon Expansion & Sutherland-Hodgman Polygon Clipping
// ---------------------------------------------------------------------------

function cleanPolygonRing(pts: readonly Point2D[] | undefined): Point2D[] {
  if (!pts || pts.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
      out.push([p[0], p[1]]);
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
      out.pop();
    }
  }
  return out.length >= 3 ? out : [];
}

function signedArea2D(ring: readonly Point2D[]): number {
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return area2 * 0.5;
}

function ensureCCW(ring: readonly Point2D[]): Point2D[] {
  const cleaned = cleanPolygonRing(ring);
  if (cleaned.length < 3) return [];
  return signedArea2D(cleaned) < 0 ? cleaned.slice().reverse() : cleaned;
}

function isConvexCCW(ring: readonly Point2D[]): boolean {
  const n = ring.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const c = ring[(i + 2) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross < -1e-5) return false;
  }
  return true;
}

/**
 * Expand a simple 2D road polygon outward by `marginM` (default 2.5m) using
 * miter-clamped outward edge normals. Used as fallback when `road_buffered_polygon`
 * is absent from road_geometries.json.
 */
export function expandRoadPolygon(
  polygon: readonly Point2D[] | undefined,
  marginM = 2.5
): Point2D[] {
  const ring = ensureCCW(polygon ?? []);
  const n = ring.length;
  if (n < 3 || marginM <= 0) return ring;

  const expanded: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];

    const e1x = curr[0] - prev[0];
    const e1y = curr[1] - prev[1];
    const l1 = Math.hypot(e1x, e1y) || 1;
    // Outward normal for CCW ring is right-hand perpendicular: (dy, -dx)
    const n1x = e1y / l1;
    const n1y = -e1x / l1;

    const e2x = next[0] - curr[0];
    const e2y = next[1] - curr[1];
    const l2 = Math.hypot(e2x, e2y) || 1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;

    let mx = n1x + n2x;
    let my = n1y + n2y;
    const mLen = Math.hypot(mx, my);
    if (mLen < 1e-4) {
      mx = n2x;
      my = n2y;
    } else {
      mx /= mLen;
      my /= mLen;
      const dot = Math.max(0.45, mx * n2x + my * n2y);
      const miterScale = Math.min(1.6, 1 / dot);
      mx *= miterScale;
      my *= miterScale;
    }
    expanded.push([curr[0] + mx * marginM, curr[1] + my * marginM]);
  }
  return expanded;
}

/**
 * Return `roadGeometry.road_buffered_polygon` if present, otherwise expand
 * `drivable_polygon` outward by `fallbackMarginM` (default 2.5m).
 */
export function getBufferedRoadPolygon(
  roadGeometry: RoadGeometry | null,
  fallbackMarginM = 2.5
): Point2D[] | null {
  if (!roadGeometry) return null;
  if (
    roadGeometry.road_buffered_polygon &&
    roadGeometry.road_buffered_polygon.length >= 3
  ) {
    const cleaned = ensureCCW(roadGeometry.road_buffered_polygon);
    if (cleaned.length >= 3) return cleaned;
  }
  const expanded = expandRoadPolygon(
    roadGeometry.drivable_polygon,
    fallbackMarginM
  );
  return expanded.length >= 3 ? expanded : null;
}

/** Sutherland-Hodgman clip of `subject` against a CCW convex polygon `clipCCW`. */
function clipPolygonAgainstConvexCCW(
  subject: readonly Point2D[],
  clipCCW: readonly Point2D[]
): Point2D[] {
  let poly: Point2D[] = subject.map((p) => [p[0], p[1]]);
  const m = clipCCW.length;
  for (let i = 0; i < m; i++) {
    if (poly.length < 3) return [];
    const a = clipCCW[i];
    const b = clipCCW[(i + 1) % m];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    // Inward normal for CCW edge a->b is (-ey, ex)
    const nx = -ey;
    const ny = ex;
    poly = clipPolygonHalfPlane(poly, a[0], a[1], nx, ny, 0);
  }
  return poly.length >= 3 && Math.abs(signedArea2D(poly)) > 0.01 ? poly : [];
}

function pointInTriangle2D(
  p: Point2D,
  a: Point2D,
  b: Point2D,
  c: Point2D
): boolean {
  const c1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const c2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
  const c3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
  return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
}

/** Lightweight ear-clipping triangulation for simple CCW polygons (zero external deps). */
function triangulateSimpleCCW(ring: readonly Point2D[]): ClipTriangle[] {
  const idxList: number[] = [];
  for (let i = 0; i < ring.length; i++) idxList.push(i);

  const tris: ClipTriangle[] = [];
  let guard = 0;
  const maxIter = ring.length * ring.length + 32;

  while (idxList.length > 3 && ++guard < maxIter) {
    let earFound = false;
    const len = idxList.length;

    for (let i = 0; i < len; i++) {
      const iPrev = idxList[(i - 1 + len) % len];
      const iCurr = idxList[i];
      const iNext = idxList[(i + 1) % len];

      const a = ring[iPrev];
      const b = ring[iCurr];
      const c = ring[iNext];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-6) continue;

      let hasInside = false;
      for (let j = 0; j < len; j++) {
        const idx = idxList[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTriangle2D(ring[idx], a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (hasInside) continue;

      tris.push({
        verts: [a, b, c],
        minX: Math.min(a[0], b[0], c[0]),
        maxX: Math.max(a[0], b[0], c[0]),
        minY: Math.min(a[1], b[1], c[1]),
        maxY: Math.max(a[1], b[1], c[1]),
      });
      idxList.splice(i, 1);
      earFound = true;
      break;
    }

    if (!earFound) {
      // Degenerate/collinear vertex recovery: drop sharpest collinear ear
      let dropped = false;
      for (let i = 0; i < len; i++) {
        const a = ring[idxList[(i - 1 + len) % len]];
        const b = ring[idxList[i]];
        const c = ring[idxList[(i + 1) % len]];
        const cross = Math.abs(
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        );
        if (cross <= 1e-5) {
          idxList.splice(i, 1);
          dropped = true;
          break;
        }
      }
      if (!dropped) break;
    }
  }

  if (idxList.length === 3) {
    const a = ring[idxList[0]];
    const b = ring[idxList[1]];
    const c = ring[idxList[2]];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross > 1e-6) {
      tris.push({
        verts: [a, b, c],
        minX: Math.min(a[0], b[0], c[0]),
        maxX: Math.max(a[0], b[0], c[0]),
        minY: Math.min(a[1], b[1], c[1]),
        maxY: Math.max(a[1], b[1], c[1]),
      });
    }
  }

  return tris;
}

/**
 * Precompute convex/triangulated clip region once per scenario so per-frame
 * clipping inside useFrame runs in microseconds with zero redundant ear-clipping.
 */
export function prepareClipRegion(
  clipPoly: readonly Point2D[] | null
): BufferedClipRegion | null {
  if (!clipPoly || clipPoly.length < 3) return null;
  const ring = ensureCCW(clipPoly);
  if (ring.length < 3) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const convex = isConvexCCW(ring);
  const triangles = convex ? [] : triangulateSimpleCCW(ring);
  return { ring, isConvex: convex, triangles, minX, maxX, minY, maxY };
}

/**
 * Lightweight Sutherland-Hodgman polygon clipper supporting both convex
 * polygons (direct single-pass S-H) and non-convex buffered road footprints
 * (exact AABB-filtered triangle S-H decomposition so arms of intersections
 * and roundabouts clip cleanly without losing geometry).
 */
export function clipPolygonToConvexOrBuffered(
  subject: readonly Point2D[],
  clipPolyOrRegion: readonly Point2D[] | BufferedClipRegion | null
): Point2D[][] {
  if (!subject || subject.length < 3) return [];
  if (!clipPolyOrRegion) return [subject.map((p) => [p[0], p[1]])];

  const region: BufferedClipRegion | null = Array.isArray(clipPolyOrRegion)
    ? prepareClipRegion(clipPolyOrRegion)
    : (clipPolyOrRegion as BufferedClipRegion);
  if (!region) return [subject.map((p) => [p[0], p[1]])];

  let sMinX = Infinity;
  let sMaxX = -Infinity;
  let sMinY = Infinity;
  let sMaxY = -Infinity;
  for (const [x, y] of subject) {
    if (x < sMinX) sMinX = x;
    if (x > sMaxX) sMaxX = x;
    if (y < sMinY) sMinY = y;
    if (y > sMaxY) sMaxY = y;
  }

  if (
    sMaxX < region.minX ||
    sMinX > region.maxX ||
    sMaxY < region.minY ||
    sMinY > region.maxY
  ) {
    return [];
  }

  if (region.isConvex) {
    const clipped = clipPolygonAgainstConvexCCW(subject, region.ring);
    return clipped.length >= 3 ? [clipped] : [];
  }

  if (region.triangles.length === 0) {
    // Fallback to axis-aligned bounding box of buffered road polygon
    const fallbackBox: Point2D[] = [
      [region.minX, region.minY],
      [region.maxX, region.minY],
      [region.maxX, region.maxY],
      [region.minX, region.maxY],
    ];
    const clipped = clipPolygonAgainstConvexCCW(subject, fallbackBox);
    return clipped.length >= 3 ? [clipped] : [];
  }

  const out: Point2D[][] = [];
  for (let i = 0; i < region.triangles.length; i++) {
    const tri = region.triangles[i];
    if (
      sMaxX < tri.minX ||
      sMinX > tri.maxX ||
      sMaxY < tri.minY ||
      sMinY > tri.maxY
    ) {
      continue;
    }
    const piece = clipPolygonAgainstConvexCCW(subject, tri.verts);
    if (piece.length >= 3) {
      out.push(piece);
    }
  }
  return out;
}

/**
 * Compute live occlusion wedges clipped cleanly to the buffered road polygon
 * (using `road_buffered_polygon` or a 2.5m expanded `drivable_polygon` fallback),
 * preserving exact occluder chord & angular bounds for fragment-shader denoising.
 */
export function computeClippedFrameOcclusionWedges(
  roadGeometry: RoadGeometry | null,
  frame: SimFrame | null,
  actorMap: ReadonlyMap<string, TrajectoryActor>,
  dimensions: DimensionsConfig | null,
  maxRange: number,
  staticOccludersCache?: readonly Occluder2D[],
  clipRegionCache?: BufferedClipRegion | null
): {
  origin: Point2D;
  heading: number;
  wedges: ClippedOcclusionWedge[];
} | null {
  if (!frame) return null;
  const egoInfo = findEgoInFrame(frame, actorMap, dimensions);
  if (!egoInfo) return null;

  const { ego, egoLength } = egoInfo;
  const staticOcc =
    staticOccludersCache ??
    buildStaticOccluders(roadGeometry?.static_props, dimensions);
  const dynamicOcc = buildDynamicOccluders(frame, actorMap, dimensions);
  const allOccluders =
    dynamicOcc.length > 0 ? [...staticOcc, ...dynamicOcc] : staticOcc;

  const origin = computeEgoFrontBumper(ego.x, ego.y, ego.heading, egoLength);
  const rawWedges = computeOcclusionWedgesWithMeta(
    ego,
    egoLength,
    allOccluders,
    maxRange
  );
  if (rawWedges.length === 0) {
    return { origin, heading: ego.heading, wedges: [] };
  }

  const clipRegion =
    clipRegionCache !== undefined
      ? clipRegionCache
      : prepareClipRegion(getBufferedRoadPolygon(roadGeometry, 2.5));

  const clippedWedges: ClippedOcclusionWedge[] = [];
  for (const w of rawWedges) {
    const polygons = clipPolygonToConvexOrBuffered(w.polygon, clipRegion);
    if (polygons.length > 0) {
      clippedWedges.push({
        polygons,
        pL: w.pL,
        pR: w.pR,
        relL: w.relL,
        relR: w.relR,
      });
    }
  }

  return { origin, heading: ego.heading, wedges: clippedWedges };
}
