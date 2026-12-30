import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type {
  ClimateProfile,
  Point2D,
  RoadGeometry,
  ScenarioMeta,
  ThemeMode,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import { getRoadElevationPhys, physToThree } from './coords';

export interface BuildingMassingProps {
  roadGeometry: RoadGeometry;
  scenario: ScenarioMeta;
  theme: ThemeMode;
  climate?: ClimateProfile | null;
}

interface BuildingInstanceSpec {
  /** Center in 2D physics coords (meters). */
  cx: number;
  cy: number;
  /** Frontage heading in physics XY (rad); local -Z faces road. */
  heading: number;
  width: number;
  depth: number;
  height: number;
  boundRadius: number;
  matrix: THREE.Matrix4;
}

const THEME_BUILDING_STYLE: Record<
  ThemeMode,
  {
    fill: string;
    highlight: string;
    window: string;
    fillOpacity: number;
    edge: string;
    edgeOpacity: number;
  }
> = {
  dark: {
    // Run 1 Dark 3D Architectural Concrete: Main #353C43 | Lit Face #444C54 | Window #69737C
    fill: '#353C43',
    highlight: '#444C54',
    window: '#69737C',
    fillOpacity: 0.95,
    edge: '#505860',
    edgeOpacity: 0.60,
  },
  light: {
    // Run 1 Light 3D Limestone Concrete: Main #C7C2B8 | Lit Face #D8D2C8 | Window #858D92
    fill: '#C7C2B8',
    highlight: '#D8D2C8',
    window: '#858D92',
    fillOpacity: 0.96,
    edge: '#ABA497',
    edgeOpacity: 0.64,
  },
};

const FADED_OPACITY = 0.14;
const MIN_SETBACK_M = 2.5;
const ROAD_END_EXCLUSION_LEN_M = 25.0;
const ROAD_END_LATERAL_PAD_M = 3.0;
const MAX_BUILDINGS = 28;

const BUILDING_FILL_VERTEX_SHADER = /* glsl */ `
  attribute float aInstanceAlpha;
  varying float vInstanceAlpha;
  varying vec3 vWorldNormal;
  varying vec3 vLocalNormal;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vDims;
  varying float vSeed;

  void main() {
    vInstanceAlpha = aInstanceAlpha;
    vLocalPos = position;
    vLocalNormal = normal;
    vec4 localPos = vec4(position, 1.0);
    vec3 localNorm = normal;
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNorm = mat3(instanceMatrix) * localNorm;
      vDims = vec3(
        length(instanceMatrix[0].xyz),
        length(instanceMatrix[1].xyz),
        length(instanceMatrix[2].xyz)
      );
      vSeed = floor(fract(sin(instanceMatrix[3][0] * 12.9898 + instanceMatrix[3][2] * 78.233) * 43758.5453) * 97.0);
    #else
      vDims = vec3(10.0, 12.0, 9.0);
      vSeed = 37.0;
    #endif
    vec4 wp = modelMatrix * localPos;
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * localNorm);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BUILDING_FILL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHighlightColor;
  uniform vec3 uWindowColor;
  uniform float uBaseOpacity;
  uniform float uIsDark;
  uniform float uNightWindows;

  varying float vInstanceAlpha;
  varying vec3 vWorldNormal;
  varying vec3 vLocalNormal;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vDims;
  varying float vSeed;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  // 4x4 Bayer screen-door threshold for artifact-free foreground fade while keeping solid depthWrite
  float bayer4x4(vec2 fragCoord) {
    int x = int(mod(floor(fragCoord.x), 4.0));
    int y = int(mod(floor(fragCoord.y), 4.0));
    int idx = y * 4 + x;
    if (idx == 0) return 0.0 / 16.0;
    if (idx == 1) return 8.0 / 16.0;
    if (idx == 2) return 2.0 / 16.0;
    if (idx == 3) return 10.0 / 16.0;
    if (idx == 4) return 12.0 / 16.0;
    if (idx == 5) return 4.0 / 16.0;
    if (idx == 6) return 14.0 / 16.0;
    if (idx == 7) return 6.0 / 16.0;
    if (idx == 8) return 3.0 / 16.0;
    if (idx == 9) return 11.0 / 16.0;
    if (idx == 10) return 1.0 / 16.0;
    if (idx == 11) return 9.0 / 16.0;
    if (idx == 12) return 15.0 / 16.0;
    if (idx == 13) return 7.0 / 16.0;
    if (idx == 14) return 13.0 / 16.0;
    return 5.0 / 16.0;
  }

  void main() {
    // Dissolve foreground obstructing blocks cleanly so road markings & PathRibbon remain 100% unobstructed
    if (vInstanceAlpha < 0.96) {
      float fillVis = smoothstep(0.22, 0.96, vInstanceAlpha);
      if (fillVis <= bayer4x4(gl_FragCoord.xy) + 0.01) discard;
    }

    vec3 n = normalize(vWorldNormal);
    vec3 ln = normalize(vLocalNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 keyDir = normalize(vec3(0.45, 0.78, 0.42));
    float ndl = max(0.0, dot(n, keyDir));
    float hemi = n.y * 0.5 + 0.5;
    float litFactor = clamp(hemi * 0.55 + ndl * 0.45, 0.0, 1.0);

    vec3 col = mix(uColor * 0.92, uHighlightColor, litFactor);

    // Subtle Taiwan qilou ground arcade recess shadow (y in [0.0, 0.34])
    if (vLocalPos.y < 0.34 && vLocalPos.y >= -0.01) {
      col *= mix(0.86, 0.80, uIsDark);
    }

    // Rooftop parapet rim & darker inner roof deck (y > 0.945)
    if (ln.y > 0.75) {
      float edgeDist = min(0.5 - abs(vLocalPos.x), 0.5 - abs(vLocalPos.z));
      if (edgeDist > 0.065) {
        col *= mix(0.88, 0.72, uIsDark);
      } else {
        col *= 1.06;
      }
    }

    // Crisp anti-aliased building-local facade window grid (zero world-axis aliasing)
    if (abs(ln.y) < 0.4 && vLocalPos.y > 0.36 && vLocalPos.y < 0.91) {
      float faceSpan = abs(ln.x) > 0.5 ? vDims.z : vDims.x;
      float uMeters = abs(ln.x) > 0.5
        ? (vLocalPos.z + 0.5) * vDims.z
        : (vLocalPos.x + 0.5) * vDims.x;
      float vMeters = vLocalPos.y * vDims.y;

      // Keep concrete corner pilasters solid
      float cornerMask = smoothstep(0.45, 0.75, uMeters) * (1.0 - smoothstep(faceSpan - 0.75, faceSpan - 0.45, uMeters));
      // Grazing-angle fade eliminates pixel shimmer on steep oblique walls
      float facingMask = smoothstep(0.16, 0.42, abs(dot(n, viewDir)));

      float floorH = 3.25;
      float bayW = 2.85;
      vec2 grid = vec2(uMeters / bayW, vMeters / floorH);
      vec2 cell = floor(grid);
      vec2 f = fract(grid);

      float wx = smoothstep(0.14, 0.21, f.x) * (1.0 - smoothstep(0.79, 0.86, f.x));
      float wy = smoothstep(0.24, 0.31, f.y) * (1.0 - smoothstep(0.71, 0.78, f.y));
      float winMask = wx * wy * cornerMask * facingMask;

      if (winMask > 0.01) {
        float bSeed = floor(vSeed + 0.5);
        float faceId = abs(ln.x) > 0.5 ? (ln.x > 0.0 ? 1.0 : 2.0) : (ln.z > 0.0 ? 3.0 : 4.0);
        float h = hash21(cell + vec2(bSeed * 1.37 + faceId * 7.13, bSeed * 2.11));
        float h2 = hash21(cell + vec2(7.1 + faceId, bSeed * 3.17));

        // Architectural recessed glazing calibrated to theme window tone (#69737C Dark / #858D92 Light)
        vec3 baseGlass = uWindowColor * mix(0.95, 0.72, uIsDark * uNightWindows);
        // Clean uniform warm-amber interior windows at night/dusk in Dark theme
        vec3 warmLit = vec3(0.78, 0.62, 0.38) * (0.82 + 0.18 * h2);
        float litProb = uNightWindows * uIsDark * 0.28;
        float isLit = step(1.0 - litProb, h);

        vec3 winCol = mix(baseGlass, warmLit, isLit);
        col = mix(col, winCol, winMask * 0.88);
      }
    }

    col = clamp(col, 0.0, 1.0);
    gl_FragColor = vec4(col, uBaseOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BUILDING_EDGE_VERTEX_SHADER = /* glsl */ `
  attribute float aEdgeAlpha;
  varying float vEdgeAlpha;

  void main() {
    vEdgeAlpha = aEdgeAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BUILDING_EDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uBaseOpacity;

  varying float vEdgeAlpha;

  void main() {
    float alpha = clamp(uBaseOpacity * vEdgeAlpha, 0.0, 1.0);
    gl_FragColor = vec4(uColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Deterministic PRNG (Mulberry32) seeded from scenario code. */
function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let a = h || 1337;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Enable ONLY for urban junctions, narrow alleys, wet markets, night markets,
 * school zones, bus stops, urban workzones, and roundabout outer rings.
 * Strictly OFF for freeway, expressway, mountain curve, tunnel, garage, and rural roads.
 */
function classifyBuildingMode(
  scenario: ScenarioMeta
): 'off' | 'alley_market' | 'urban_arterial' {
  const roadClass = (
    scenario.road_blueprint?.road_class ??
    scenario.road_spec?.road_class ??
    ''
  ).toLowerCase();
  const templateId = (scenario.template_id ?? '').toLowerCase();
  const tod = (scenario.climate_profile?.time_of_day ?? '').toLowerCase();
  const combined = `${roadClass} ${templateId} ${tod} ${(scenario.name_en ?? '').toLowerCase()}`;

  if (
    combined.includes('freeway') ||
    combined.includes('expressway') ||
    combined.includes('mountain') ||
    combined.includes('hillside') ||
    combined.includes('tunnel') ||
    combined.includes('underground_garage') ||
    combined.includes('spiral_parking') ||
    combined.includes('surface_parking') ||
    combined.includes('river_bridge') ||
    combined.includes('rural')
  ) {
    return 'off';
  }

  if (
    combined.includes('narrow_alley') ||
    combined.includes('peak_market') ||
    combined.includes('wet_market') ||
    combined.includes('night_market') ||
    combined.includes('alley_bottleneck') ||
    combined.includes('t_junction_alley') ||
    combined.includes('community_lane') ||
    combined.includes('old_street') ||
    combined.includes('temple_procession')
  ) {
    return 'alley_market';
  }

  return 'urban_arterial';
}

function cleanRing(pts: readonly Point2D[] | undefined): Point2D[] {
  if (!pts || pts.length < 3) return [];
  const out: Point2D[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-3) {
      out.push([p[0], p[1]]);
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-3) {
      out.pop();
    }
  }
  return out.length >= 3 ? out : [];
}

function signedArea(ring: readonly Point2D[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function pointInPolygon(x: number, y: number, ring: readonly Point2D[]): boolean {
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

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function minDistToPolygonEdges(
  px: number,
  py: number,
  ring: readonly Point2D[]
): number {
  let minD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const d = pointToSegmentDist(px, py, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function getObbCorners(
  cx: number,
  cy: number,
  heading: number,
  width: number,
  depth: number
): Point2D[] {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // Local X along frontage (heading), local Y outward from road (-s, c) or (s, -c)
  return [
    [cx + hw * c - hd * s, cy + hw * s + hd * c],
    [cx + hw * c + hd * s, cy + hw * s - hd * c],
    [cx - hw * c + hd * s, cy - hw * s - hd * c],
    [cx - hw * c - hd * s, cy - hw * s + hd * c],
  ];
}

/** 2D SAT OBB overlap test with extra separation margin. */
function obbsOverlap(
  a: { cx: number; cy: number; heading: number; width: number; depth: number },
  b: { cx: number; cy: number; heading: number; width: number; depth: number },
  margin = 0.8
): boolean {
  const maxR =
    Math.hypot(a.width * 0.5, a.depth * 0.5) +
    Math.hypot(b.width * 0.5, b.depth * 0.5) +
    margin;
  if (Math.hypot(a.cx - b.cx, a.cy - b.cy) > maxR) return false;

  const cornersA = getObbCorners(
    a.cx,
    a.cy,
    a.heading,
    a.width + margin,
    a.depth + margin
  );
  const cornersB = getObbCorners(b.cx, b.cy, b.heading, b.width, b.depth);

  const axes: [number, number][] = [
    [Math.cos(a.heading), Math.sin(a.heading)],
    [-Math.sin(a.heading), Math.cos(a.heading)],
    [Math.cos(b.heading), Math.sin(b.heading)],
    [-Math.sin(b.heading), Math.cos(b.heading)],
  ];

  for (const [ax, ay] of axes) {
    let minA = Infinity;
    let maxA = -Infinity;
    for (const [px, py] of cornersA) {
      const proj = px * ax + py * ay;
      if (proj < minA) minA = proj;
      if (proj > maxA) maxA = proj;
    }
    let minB = Infinity;
    let maxB = -Infinity;
    for (const [px, py] of cornersB) {
      const proj = px * ax + py * ay;
      if (proj < minB) minB = proj;
      if (proj > maxB) maxB = proj;
    }
    if (maxA < minB || maxB < minA) return false;
  }
  return true;
}

/**
 * Unit architectural building BufferGeometry (X in [-0.5, 0.5], Z in [-0.5, 0.5], Y in [-0.25, 1.0]):
 * - Road-facing front is -Z (local z = -0.5)
 * - Ground Taiwan qílóu arcade recess on y in [0.0, 0.34], front inset by 0.10*D (0.7–1.2m)
 * - Upper massing overhang on y in [0.34, 1.0], full footprint
 * - Downward slope skirt on y in [-0.25, 0.0] (~2.5m below grade at typical heights)
 */
function buildUnitBuildingGeometry(): THREE.BufferGeometry {
  // 2D cross-section in (z, y) extruded along X = [-0.5, 0.5]
  // Note: ExtrudeGeometry extrudes in +Z from 2D (x, y) shape.
  // We construct shape in (z, y) then rotateY(+PI/2) and center X so shape.x -> -Z or +Z cleanly.
  const shape = new THREE.Shape();
  // Walk CCW in (x_shape = z_local, y_shape = y_local)
  // Front road face is at z = -0.5, back face at z = +0.5
  shape.moveTo(-0.525, -0.25); // skirt front bottom
  shape.lineTo(0.525, -0.25); // skirt back bottom
  shape.lineTo(0.5, 0.0); // back grade
  shape.lineTo(0.5, 1.0); // back roof
  shape.lineTo(-0.5, 1.0); // front roof (overhangs arcade)
  shape.lineTo(-0.5, 0.34); // arcade soffit front lip
  shape.lineTo(-0.4, 0.34); // arcade ceiling recess (0.10*D = 0.7..1.2m)
  shape.lineTo(-0.4, 0.0); // arcade ground recess
  shape.lineTo(-0.5, 0.0); // curb/skirt top front
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 1.0,
    bevelEnabled: false,
    steps: 1,
  });
  // ExtrudeGeometry puts shape in XY and extrudes along Z in [0, 1].
  // Center extrusion to [-0.5, 0.5], then rotateY(-PI/2) maps:
  //   old Z (width) -> -X (still symmetric [-0.5, 0.5])
  //   old X (depth: front=-0.5, back=+0.5) -> +Z (front=-0.5, back=+0.5)!
  geom.translate(0, 0, -0.5);
  geom.rotateY(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/** Generate deterministic perimeter buildings strictly >= 2.5m outside curb with ZERO road overlap. */
function generatePerimeterBuildings(
  roadGeometry: RoadGeometry,
  scenario: ScenarioMeta,
  mode: 'alley_market' | 'urban_arterial'
): BuildingInstanceSpec[] {
  const rawRing = cleanRing(roadGeometry.drivable_polygon);
  if (rawRing.length < 3) return [];
  const ring = signedArea(rawRing) < 0 ? rawRing.slice().reverse() : rawRing;

  const rng = createSeededRng(`${scenario.code}:${scenario.template_id}:massing`);
  const bounds = roadGeometry.bounds;
  const maxExtentX = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX)) + 16;
  const maxExtentY = Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY)) + 16;

  const minH = mode === 'alley_market' ? 6.5 : 9.0;
  const maxH = mode === 'alley_market' ? 11.5 : 16.0;

  const placed: BuildingInstanceSpec[] = [];
  const props = roadGeometry.static_props ?? [];

  // Rule 3: Build ironclad >=25m Road-End No-Build Exclusion Corridors (+3m each side)
  // via BOTH (A) lane ray-marching to exact polygon boundary exit AND (B) open road-cap edge detection!
  const exitCorridors: Array<{
    cx: number;
    cy: number;
    heading: number;
    width: number;
    depth: number;
  }> = [];

  // (A) Ray-march every lane endpoint outward up to 16m to find exact exit from drivable_polygon
  for (const lane of roadGeometry.lanes ?? []) {
    const pts = lane.centerline;
    if (!pts || pts.length < 2) continue;
    const endpoints: Array<[Point2D, Point2D]> = [
      [pts[0], pts[1]],
      [pts[pts.length - 1], pts[pts.length - 2]],
    ];
    for (const [ep, prev] of endpoints) {
      const dx = ep[0] - prev[0];
      const dy = ep[1] - prev[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1e-4) continue;
      const ux = dx / segLen;
      const uy = dy / segLen;
      const px = -uy;
      const py = ux;

      // March outward in 0.5m increments until leaving drivable_polygon
      let exitDist = -1;
      for (let d = 0.5; d <= 16.0; d += 0.5) {
        if (!pointInPolygon(ep[0] + ux * d, ep[1] + uy * d, ring)) {
          exitDist = d;
          break;
        }
      }
      if (exitDist < 0) continue;

      const exitX = ep[0] + ux * exitDist;
      const exitY = ep[1] + uy * exitDist;

      // Measure actual road arm cross-width just inside the exit
      const inX = exitX - ux * 1.0;
      const inY = exitY - uy * 1.0;
      let leftW = 0;
      let rightW = 0;
      for (let s = 0.5; s <= 12.0; s += 0.5) {
        if (pointInPolygon(inX + px * s, inY + py * s, ring)) leftW = s;
        else break;
      }
      for (let s = 0.5; s <= 12.0; s += 0.5) {
        if (pointInPolygon(inX - px * s, inY - py * s, ring)) rightW = s;
        else break;
      }
      const armCenterShift = (leftW - rightW) * 0.5;
      const armWidth = Math.max(leftW + rightW, lane.width ?? 3.5, 6.5);
      const corridorWidth = armWidth + ROAD_END_LATERAL_PAD_M * 2;
      const corridorLen = ROAD_END_EXCLUSION_LEN_M + 3.0; // 3m overlap inside + 25.0m outward

      exitCorridors.push({
        cx: exitX + px * armCenterShift + ux * (ROAD_END_EXCLUSION_LEN_M * 0.5 - 1.5),
        cy: exitY + py * armCenterShift + uy * (ROAD_END_EXCLUSION_LEN_M * 0.5 - 1.5),
        heading: Math.atan2(uy, ux),
        width: corridorLen,
        depth: corridorWidth,
      });
    }
  }

  // (B) Direct polygon road-end cap edge detector (catches ALL open stubs in 5-way / 6-way plazas
  // even when no active lane terminates on a stub!)
  const capEdgeIndices = new Set<number>();
  const ringN = ring.length;
  for (let k = 0; k < ringN; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ringN];
    const edx = b[0] - a[0];
    const edy = b[1] - a[1];
    const elen = Math.hypot(edx, edy);
    if (elen < 2.2 || elen > 24.0) continue;

    // Outward normal for CCW ring is (edy, -edx) / elen
    const nx = edy / elen;
    const ny = -edx / elen;
    const mx = (a[0] + b[0]) * 0.5;
    const my = (a[1] + b[1]) * 0.5;

    const nearBbox =
      Math.abs(mx - bounds.minX) < 1.8 ||
      Math.abs(mx - bounds.maxX) < 1.8 ||
      Math.abs(my - bounds.minY) < 1.8 ||
      Math.abs(my - bounds.maxY) < 1.8;

    // Check convex corner angles at both ends of this edge (road stub cap turns ~90° at both corners)
    const prevPt = ring[(k - 1 + ringN) % ringN];
    const nextPt = ring[(k + 2) % ringN];
    const pDx = a[0] - prevPt[0];
    const pDy = a[1] - prevPt[1];
    const pLen = Math.hypot(pDx, pDy) || 1;
    const nDx = nextPt[0] - b[0];
    const nDy = nextPt[1] - b[1];
    const nLen = Math.hypot(nDx, nDy) || 1;
    const ux = edx / elen;
    const uy = edy / elen;
    const turnIn = (pDx / pLen) * uy - (pDy / pLen) * ux; // > 0.65 means crisp left turn onto cap
    const turnOut = ux * (nDy / nLen) - uy * (nDx / nLen); // > 0.65 means crisp left turn off cap
    const isStubCap = turnIn > 0.62 && turnOut > 0.62 && elen >= 2.8 && elen <= 20.0;

    if (!nearBbox && !isStubCap) continue;

    const outsideClear = !pointInPolygon(mx + nx * 1.5, my + ny * 1.5, ring);
    const insideRoad =
      pointInPolygon(mx - nx * 1.2, my - ny * 1.2, ring) &&
      pointInPolygon(mx - nx * 4.5, my - ny * 4.5, ring);
    if (!outsideClear || !insideRoad) continue;

    capEdgeIndices.add(k);
    exitCorridors.push({
      cx: mx + nx * (ROAD_END_EXCLUSION_LEN_M * 0.5 - 1.5),
      cy: my + ny * (ROAD_END_EXCLUSION_LEN_M * 0.5 - 1.5),
      heading: Math.atan2(ny, nx),
      width: ROAD_END_EXCLUSION_LEN_M + 3.0,
      depth: elen + ROAD_END_LATERAL_PAD_M * 2,
    });
  }

  const isCandidateValid = (
    cx: number,
    cy: number,
    heading: number,
    width: number,
    depth: number
  ): boolean => {
    // Rule 3 hard check: reject any building touching ANY 25m road-end exit corridor
    for (const excl of exitCorridors) {
      if (obbsOverlap({ cx, cy, heading, width, depth }, excl, 0.35)) {
        return false;
      }
    }
    // Keep within expanded plinth neighborhood
    if (
      cx < bounds.minX - 15 ||
      cx > bounds.maxX + 15 ||
      cy < bounds.minY - 15 ||
      cy > bounds.maxY + 15 ||
      Math.abs(cx) > maxExtentX ||
      Math.abs(cy) > maxExtentY
    ) {
      return false;
    }

    const corners = getObbCorners(cx, cy, heading, width, depth);
    // Check corners, edge midpoints, and center against drivable_polygon
    const testPts: Point2D[] = [
      [cx, cy],
      ...corners,
      [(corners[0][0] + corners[1][0]) * 0.5, (corners[0][1] + corners[1][1]) * 0.5],
      [(corners[1][0] + corners[2][0]) * 0.5, (corners[1][1] + corners[2][1]) * 0.5],
      [(corners[2][0] + corners[3][0]) * 0.5, (corners[2][1] + corners[3][1]) * 0.5],
      [(corners[3][0] + corners[0][0]) * 0.5, (corners[3][1] + corners[0][1]) * 0.5],
    ];

    for (const [px, py] of testPts) {
      if (pointInPolygon(px, py, ring)) return false;
      if (minDistToPolygonEdges(px, py, ring) < MIN_SETBACK_M - 0.05) {
        return false;
      }
    }

    // Check building edges don't cross any road boundary edge
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      for (let j = 0; j < ring.length; j++) {
        const c = ring[j];
        const d = ring[(j + 1) % ring.length];
        if (segmentsIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) {
          return false;
        }
      }
    }

    // Ensure ZERO overlap with static props (shelters, trees, stalls, etc.)
    const boundR = Math.hypot(width * 0.5, depth * 0.5) + 0.8;
    for (const prop of props) {
      if (Math.hypot(prop.x - cx, prop.y - cy) > boundR + 3.0) continue;
      const dx = prop.x - cx;
      const dy = prop.y - cy;
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      const propPad = Math.max(prop.radius ?? 0.6, (prop.width ?? 1.0) * 0.5) + 0.5;
      if (
        Math.abs(lx) < width * 0.5 + propPad &&
        Math.abs(ly) < depth * 0.5 + propPad
      ) {
        return false;
      }
    }

    // Ensure ZERO overlap with already-placed buildings
    for (const other of placed) {
      if (obbsOverlap({ cx, cy, heading, width, depth }, other, 0.9)) {
        return false;
      }
    }

    return true;
  };

  // Build candidate edge segments (merge short curved segments into ~8-14m chords for roundabouts)
  interface EdgeSpan {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    nx: number;
    ny: number;
    len: number;
  }

  const spans: EdgeSpan[] = [];
  const n = ring.length;
  let i = 0;
  while (i < n) {
    // Rule 3: NEVER spawn buildings along an open road-end cap edge!
    if (capEdgeIndices.has(i)) {
      i += 1;
      continue;
    }
    const a = ring[i];
    let j = (i + 1) % n;
    let b = ring[j];
    let segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);

    // Group tiny arc segments (e.g. roundabout outer ring) into chord spans >= 6m
    let acc = segLen;
    let steps = 1;
    while (acc < 6.5 && i + steps < n && steps < 8) {
      if (capEdgeIndices.has(i + steps)) break;
      const nextIdx = (i + steps + 1) % n;
      const prevPt = ring[(i + steps) % n];
      const nextPt = ring[nextIdx];
      const d1x = prevPt[0] - a[0];
      const d1y = prevPt[1] - a[1];
      const d2x = nextPt[0] - prevPt[0];
      const d2y = nextPt[1] - prevPt[1];
      const l1 = Math.hypot(d1x, d1y) || 1;
      const l2 = Math.hypot(d2x, d2y) || 1;
      const cosAng = (d1x * d2x + d1y * d2y) / (l1 * l2);
      // Stop merging at sharp corners (> 40 deg bend)
      if (cosAng < 0.76) break;
      b = nextPt;
      acc += l2;
      steps++;
    }

    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const chordLen = Math.hypot(dx, dy);
    if (chordLen >= 4.2) {
      // Outward normal for CCW ring is right-hand perpendicular: (dy, -dx)
      spans.push({
        ax: a[0],
        ay: a[1],
        bx: b[0],
        by: b[1],
        nx: dy / chordLen,
        ny: -dx / chordLen,
        len: chordLen,
      });
    }
    i += steps;
  }

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const span of spans) {
    if (placed.length >= MAX_BUILDINGS) break;
    const ux = (span.bx - span.ax) / span.len;
    const uy = (span.by - span.ay) / span.len;
    const edgeHeading = Math.atan2(uy, ux);

    let cursor = 1.5 + rng() * 2.2;
    while (cursor < span.len - 2.5 && placed.length < MAX_BUILDINGS) {
      const width = 8.0 + rng() * 6.0; // 8–14m
      const depth = 7.0 + rng() * 5.0; // 7–12m
      const height = minH + rng() * (maxH - minH); // 6.5–11.5m or 9–16m
      const setback = MIN_SETBACK_M + 0.15 + rng() * 1.15; // >= 2.65m strictly

      const centerAlong = cursor + width * 0.5;
      if (centerAlong > span.len - 1.5) break;

      const cx =
        span.ax + ux * centerAlong + span.nx * (setback + depth * 0.5);
      const cy =
        span.ay + uy * centerAlong + span.ny * (setback + depth * 0.5);

      if (isCandidateValid(cx, cy, edgeHeading, width, depth)) {
        // Orient local +X along edgeHeading and local -Z toward the road (opposite outward normal).
        // In physToThree: physics (ux, uy) -> Three (ux, 0, -uy); outward normal (uy, -ux) -> Three (uy, 0, ux).
        // With rotationY(edgeHeading):
        //   local +X (1,0,0) -> (cos, 0, -sin) = (ux, 0, -uy)
        //   local +Z (0,0,1) -> (sin, 0, cos)  = (uy, 0, ux) = outward away from road!
        //   local -Z (0,0,-1) -> (-uy, 0, -ux) = inward FACING THE ROAD (arcade front)!
        const groundY = getRoadElevationPhys(cx, cy, roadGeometry);
        const [wx, wy, wz] = physToThree(cx, cy, groundY);
        pos.set(wx, wy, wz);
        quat.setFromAxisAngle(yAxis, edgeHeading);
        scl.set(width, height, depth);
        const matrix = new THREE.Matrix4().compose(pos, quat, scl);

        placed.push({
          cx,
          cy,
          heading: edgeHeading,
          width,
          depth,
          height,
          boundRadius: Math.hypot(width * 0.5, depth * 0.5),
          matrix,
        });

        cursor += width + 1.4 + rng() * 2.4;
      } else {
        cursor += 3.5;
      }
    }
  }

  return placed;
}

/**
 * Minimalist architectural perimeter building massing (Taiwan qílóu arcade silhouette)
 * rendered with a single InstancedMesh + single hairline LineSegments edge pass.
 * Automatically fades foreground buildings near the camera->EGO ray to 0.15 opacity.
 */
export function BuildingMassing({
  roadGeometry,
  scenario,
  theme,
  climate,
}: BuildingMassingProps) {
  const { camera } = useThree();
  const mode = useMemo(() => classifyBuildingMode(scenario), [scenario]);
  const style = THEME_BUILDING_STYLE[theme];
  const activeTod = climate?.time_of_day ?? scenario.climate_profile?.time_of_day ?? 'noon_harsh';
  const nightWindowStrength =
    activeTod === 'night_urban' || activeTod === 'night_glare'
      ? 1.0
      : activeTod === 'dusk_rush'
        ? 0.65
        : activeTod === 'dawn_low_sun'
          ? 0.28
          : 0.0;

  const buildings = useMemo(() => {
    if (mode === 'off') return [];
    return generatePerimeterBuildings(roadGeometry, scenario, mode);
  }, [mode, roadGeometry, scenario]);

  const count = buildings.length;

  const unitGeom = useMemo(() => buildUnitBuildingGeometry(), []);
  useEffect(() => () => unitGeom.dispose(), [unitGeom]);

  // Per-instance alpha attribute attached to InstancedMesh geometry
  const instancedGeom = useMemo(() => {
    if (count === 0) return null;
    const g = unitGeom.clone();
    const alphas = new Float32Array(count);
    alphas.fill(1.0);
    const attr = new THREE.InstancedBufferAttribute(alphas, 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aInstanceAlpha', attr);
    return g;
  }, [unitGeom, count]);

  useEffect(() => () => instancedGeom?.dispose(), [instancedGeom]);

  // Single merged hairline LineSegments outline geometry with per-vertex alpha
  const edgeBundle = useMemo(() => {
    if (count === 0) return null;
    const unitEdges = new THREE.EdgesGeometry(unitGeom, 20);
    const unitPos = unitEdges.getAttribute('position') as THREE.BufferAttribute;
    const vertsPerBuilding = unitPos.count;

    const totalVerts = vertsPerBuilding * count;
    const positions = new Float32Array(totalVerts * 3);
    const alphas = new Float32Array(totalVerts);
    alphas.fill(1.0);

    const v = new THREE.Vector3();
    for (let b = 0; b < count; b++) {
      const mat = buildings[b].matrix;
      const baseVert = b * vertsPerBuilding;
      for (let k = 0; k < vertsPerBuilding; k++) {
        v.fromBufferAttribute(unitPos, k).applyMatrix4(mat);
        const o = (baseVert + k) * 3;
        positions[o] = v.x;
        positions[o + 1] = v.y;
        positions[o + 2] = v.z;
      }
    }

    unitEdges.dispose();

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const alphaAttr = new THREE.BufferAttribute(alphas, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('aEdgeAlpha', alphaAttr);

    return { geom, vertsPerBuilding };
  }, [unitGeom, buildings, count]);

  useEffect(() => () => edgeBundle?.geom.dispose(), [edgeBundle]);

  const fillMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: BUILDING_FILL_VERTEX_SHADER,
      fragmentShader: BUILDING_FILL_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(style.fill) },
        uHighlightColor: { value: new THREE.Color(style.highlight) },
        uWindowColor: { value: new THREE.Color(style.window) },
        uBaseOpacity: { value: 1.0 },
        uIsDark: { value: theme === 'dark' ? 1.0 : 0.0 },
        uNightWindows: { value: nightWindowStrength },
      },
      transparent: false,
      depthWrite: true,
      side: THREE.FrontSide,
    });
  }, []);

  const edgeMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: BUILDING_EDGE_VERTEX_SHADER,
      fragmentShader: BUILDING_EDGE_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(style.edge) },
        uBaseOpacity: { value: style.edgeOpacity },
      },
      transparent: true,
      depthWrite: false,
    });
  }, []);

  useEffect(() => {
    fillMaterial.uniforms.uColor.value.set(style.fill);
    fillMaterial.uniforms.uHighlightColor.value.set(style.highlight);
    fillMaterial.uniforms.uWindowColor.value.set(style.window);
    fillMaterial.uniforms.uBaseOpacity.value = 1.0;
    fillMaterial.uniforms.uIsDark.value = theme === 'dark' ? 1.0 : 0.0;
    fillMaterial.uniforms.uNightWindows.value = nightWindowStrength;
    edgeMaterial.uniforms.uColor.value.set(style.edge);
    edgeMaterial.uniforms.uBaseOpacity.value = style.edgeOpacity;
  }, [fillMaterial, edgeMaterial, style, theme, nightWindowStrength]);

  useEffect(() => {
    return () => {
      fillMaterial.dispose();
      edgeMaterial.dispose();
    };
  }, [fillMaterial, edgeMaterial]);

  const instMeshRef = useRef<THREE.InstancedMesh>(null);
  const currentAlphasRef = useRef<Float32Array>(new Float32Array(0));

  useLayoutEffect(() => {
    const mesh = instMeshRef.current;
    if (!mesh || count === 0) return;
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, buildings[i].matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    currentAlphasRef.current = new Float32Array(count).fill(1.0);
  }, [buildings, count]);

  // Pre-allocated scratch vectors for zero-GC foreground camera fade in useFrame
  const egoPosThree = useMemo(() => new THREE.Vector3(), []);
  const roadCenterThree = useMemo(() => new THREE.Vector3(), []);
  const rayDir = useMemo(() => new THREE.Vector3(), []);
  const roadRayDir = useMemo(() => new THREE.Vector3(), []);
  const vehPosThree = useMemo(() => new THREE.Vector3(), []);
  const vehRayDir = useMemo(() => new THREE.Vector3(), []);
  const bPos = useMemo(() => new THREE.Vector3(), []);

  const baseFillOpacityRef = useRef(style.fillOpacity);
  baseFillOpacityRef.current = style.fillOpacity;

  const fallbackCenter = useMemo(() => {
    const b = roadGeometry.bounds;
    return physToThree((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, 1.2);
  }, [roadGeometry.bounds]);

  // 5 anchor points spanning the road footprint so south-side foreground blocks clear crosswalks & turn boxes
  const roadAnchors = useMemo(() => {
    const b = roadGeometry.bounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const dx = Math.max(4, (b.maxX - b.minX) * 0.30);
    const dy = Math.max(4, (b.maxY - b.minY) * 0.30);
    return [
      physToThree(cx, cy, 1.0),
      physToThree(cx - dx, cy, 1.0),
      physToThree(cx + dx, cy, 1.0),
      physToThree(cx, cy - dy, 1.0),
      physToThree(cx, cy + dy, 1.0),
    ];
  }, [roadGeometry.bounds]);

  useFrame((_, delta) => {
    if (count === 0 || !instancedGeom || !edgeBundle) return;

    const liveFrame = useSimStore.getState().liveFrame;
    const entities = liveFrame?.entities ?? [];
    const ego = entities.find((e) => e.id === 'EGO');
    if (ego) {
      const [ex, ey, ez] = physToThree(ego.x, ego.y, 1.2);
      egoPosThree.set(ex, ey, ez);
    } else {
      egoPosThree.set(fallbackCenter[0], fallbackCenter[1], fallbackCenter[2]);
    }

    rayDir.subVectors(egoPosThree, camera.position);
    const rayLenSq = rayDir.lengthSq();
    if (rayLenSq < 1e-4) return;

    const isLowChaseCam = camera.position.y < 6.5;

    // Sample up to 6 non-EGO vehicles for foreground sightline clearance
    const activeVehCount = Math.min(6, entities.length);

    const alphaAttr = instancedGeom.getAttribute(
      'aInstanceAlpha'
    ) as THREE.InstancedBufferAttribute;
    const alphaArr = alphaAttr.array as Float32Array;
    const edgeAlphaAttr = edgeBundle.geom.getAttribute(
      'aEdgeAlpha'
    ) as THREE.BufferAttribute;
    const edgeAlphaArr = edgeAlphaAttr.array as Float32Array;
    const vertsPerB = edgeBundle.vertsPerBuilding;
    const curAlphas = currentAlphasRef.current;

    const fadedScale = Math.min(
      1.0,
      FADED_OPACITY / Math.max(0.14, baseFillOpacityRef.current)
    );
    const lerpRate = 1 - Math.exp(-Math.min(delta, 0.1) * 14.0);
    let dirty = false;

    for (let i = 0; i < count; i++) {
      const b = buildings[i];
      const [bx, , bz] = physToThree(b.cx, b.cy, b.height * 0.45);
      bPos.set(bx, b.height * 0.45, bz);

      let blocking = false;

      // 0) Low FSD chase camera proximity clearance (never clip inside a roadside facade)
      if (isLowChaseCam) {
        const camDistXZ = Math.hypot(bx - camera.position.x, bz - camera.position.z);
        if (camDistXZ < b.boundRadius + 3.2) {
          blocking = true;
        }
      }

      // 1) Camera -> EGO cone (widened)
      if (!blocking) {
        const tEgo =
          ((bPos.x - camera.position.x) * rayDir.x +
            (bPos.y - camera.position.y) * rayDir.y +
            (bPos.z - camera.position.z) * rayDir.z) /
          rayLenSq;
        if (tEgo > 0.04 && tEgo < 0.96) {
          const rx = camera.position.x + rayDir.x * tEgo;
          const ry = camera.position.y + rayDir.y * tEgo;
          const rz = camera.position.z + rayDir.z * tEgo;
          if (Math.hypot(bx - rx, bz - rz) < b.boundRadius + 4.8 && ry < b.height + 2.2) {
            blocking = true;
          }
        }
      }

      // 2) Camera -> 5 road corridor anchors foreground sweep (only in overhead/2.5D views)
      if (!blocking && !isLowChaseCam) {
        for (let ai = 0; ai < roadAnchors.length; ai++) {
          const [ax, ay, az] = roadAnchors[ai];
          roadCenterThree.set(ax, ay, az);
          roadRayDir.subVectors(roadCenterThree, camera.position);
          const rLenSq = roadRayDir.lengthSq();
          if (rLenSq < 1e-4) continue;
          const tRoad =
            ((bPos.x - camera.position.x) * roadRayDir.x +
              (bPos.y - camera.position.y) * roadRayDir.y +
              (bPos.z - camera.position.z) * roadRayDir.z) /
            rLenSq;
          if (tRoad > 0.04 && tRoad < 0.93) {
            const rx = camera.position.x + roadRayDir.x * tRoad;
            const ry = camera.position.y + roadRayDir.y * tRoad;
            const rz = camera.position.z + roadRayDir.z * tRoad;
            if (Math.hypot(bx - rx, bz - rz) < b.boundRadius + 5.6 && ry < b.height + 2.5) {
              blocking = true;
              break;
            }
          }
        }
      }

      // 3) Camera -> active vehicles sightline clearance (up to 6 actors)
      if (!blocking && !isLowChaseCam && activeVehCount > 0) {
        for (let vi = 0; vi < activeVehCount; vi++) {
          const ent = entities[vi];
          if (!ent || ent.id === 'EGO') continue;
          const [vx, vy, vz] = physToThree(ent.x, ent.y, 1.0);
          vehPosThree.set(vx, vy, vz);
          vehRayDir.subVectors(vehPosThree, camera.position);
          const vLenSq = vehRayDir.lengthSq();
          if (vLenSq < 1e-4) continue;
          const tV =
            ((bPos.x - camera.position.x) * vehRayDir.x +
              (bPos.y - camera.position.y) * vehRayDir.y +
              (bPos.z - camera.position.z) * vehRayDir.z) /
            vLenSq;
          if (tV > 0.04 && tV < 0.96) {
            const rx = camera.position.x + vehRayDir.x * tV;
            const ry = camera.position.y + vehRayDir.y * tV;
            const rz = camera.position.z + vehRayDir.z * tV;
            if (Math.hypot(bx - rx, bz - rz) < b.boundRadius + 3.2 && ry < b.height + 1.8) {
              blocking = true;
              break;
            }
          }
        }
      }

      const target = blocking ? fadedScale : 1.0;
      const prev = curAlphas[i];
      const next = prev + (target - prev) * lerpRate;

      if (Math.abs(next - prev) > 0.0015) {
        curAlphas[i] = next;
        alphaArr[i] = next;
        const startV = i * vertsPerB;
        edgeAlphaArr.fill(next, startV, startV + vertsPerB);
        dirty = true;
      }
    }

    if (dirty) {
      alphaAttr.needsUpdate = true;
      edgeAlphaAttr.needsUpdate = true;
    }
  });

  if (count === 0 || !instancedGeom || !edgeBundle) return null;

  return (
    <group name="building-massing-root">
      <instancedMesh
        key={`${scenario.code}-${count}`}
        ref={instMeshRef}
        args={[instancedGeom, fillMaterial, count]}
        frustumCulled={false}
        renderOrder={1}
      />
      <lineSegments
        key={`${scenario.code}-edges-${count}`}
        geometry={edgeBundle.geom}
        material={edgeMaterial}
        frustumCulled={false}
        renderOrder={2}
      />
    </group>
  );
}
