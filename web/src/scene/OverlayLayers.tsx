import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  Locale,
  MeterAnnotation,
  OverlayFlags,
  Point2D,
  ProjectedHudAnnotation,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  ThemeMode,
  TrajectoryActor,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import {
  getEffectiveOcclusionRange,
  physToThree,
} from './coords';
import {
  buildStaticOccluders,
  computeFrameOcclusionWedges,
} from './occlusion2d';

export interface OverlayLayersProps {
  overlays: OverlayFlags;
  roadGeometry: RoadGeometry;
  actors: TrajectoryActor[];
  dimensions: DimensionsConfig | null;
  climate?: ClimateProfile | null;
  /** Optional theme override; defaults to current document data-theme or 'dark'. */
  theme?: ThemeMode;
  /** Optional frame fallback when liveFrame is not yet pushed into simStore. */
  frame?: SimFrame | null;
}

interface OverlayThemeColors {
  obbNormal: string;
  obbYield: string;
  obbDeadlock: string;
  laneDash: string;
  forbiddenFill: string;
  forbiddenHatch: string;
  waitArc: string;
  occlusionFill: string;
  occlusionNearAlpha: number;
  occlusionFarAlpha: number;
  occlusionEdge: string;
  occlusionEdgeNearAlpha: number;
  occlusionEdgeFarAlpha: number;
  meterLine: string;
}

const OVERLAY_THEME_COLORS: Record<ThemeMode, OverlayThemeColors> = {
  dark: {
    obbNormal: '#9E99B0',
    obbYield: '#D99B52',
    obbDeadlock: '#E06C62',
    laneDash: '#7C778E',
    forbiddenFill: '#C85E55',
    forbiddenHatch: '#D66B62',
    waitArc: '#E06C62',
    occlusionFill: '#C9635B',
    occlusionNearAlpha: 0.21,
    occlusionFarAlpha: 0.015,
    occlusionEdge: '#D67168',
    occlusionEdgeNearAlpha: 0.36,
    occlusionEdgeFarAlpha: 0.025,
    meterLine: '#A8A3BA',
  },
  light: {
    obbNormal: '#4F4D47',
    obbYield: '#B87A2B',
    obbDeadlock: '#C84337',
    laneDash: '#6D6B65',
    forbiddenFill: '#C84337',
    forbiddenHatch: '#C84337',
    waitArc: '#C84337',
    occlusionFill: '#C84337',
    occlusionNearAlpha: 0.18,
    occlusionFarAlpha: 0.015,
    occlusionEdge: '#B8453B',
    occlusionEdgeNearAlpha: 0.32,
    occlusionEdgeFarAlpha: 0.025,
    meterLine: '#3D3B37',
  },
};

const OCCLUSION_VERTEX_SHADER = /* glsl */ `
  attribute float aFade;
  varying float vFade;
  void main() {
    vFade = aFade;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const OCCLUSION_FILL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uNearAlpha;
  uniform float uFarAlpha;
  varying float vFade;
  void main() {
    float t = pow(clamp(vFade, 0.0, 1.0), 1.6);
    float alpha = mix(uFarAlpha, uNearAlpha, t);
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const OCCLUSION_EDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uNearAlpha;
  uniform float uFarAlpha;
  varying float vFade;
  void main() {
    float t = pow(clamp(vFade, 0.0, 1.0), 1.45);
    float alpha = mix(uFarAlpha, uNearAlpha, t);
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function resolveTheme(theme?: ThemeMode): ThemeMode {
  if (theme === 'dark' || theme === 'light') return theme;
  if (typeof document !== 'undefined') {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  return 'dark';
}

function buildPolygonShape(pts: Point2D[]): THREE.Shape | null {
  if (!pts || pts.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  return shape;
}

/** Clip parallel 45° diagonal hatch lines cleanly inside an arbitrary 2D polygon */
function buildClippedDiagonalHatchGeometry(
  polygon: Point2D[],
  spacing: number,
  elevation: number
): THREE.BufferGeometry | null {
  if (!polygon || polygon.length < 3) return null;
  const c = Math.SQRT1_2;
  const s = Math.SQRT1_2;
  const rotPts = polygon.map(
    ([x, y]) => [x * c + y * s, -x * s + y * c] as Point2D
  );

  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of rotPts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const positions: number[] = [];
  const startY = Math.ceil(minY / spacing) * spacing;
  const n = rotPts.length;

  for (let scanY = startY; scanY < maxY; scanY += spacing) {
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = rotPts[i];
      const b = rotPts[(i + 1) % n];
      if ((a[1] <= scanY && b[1] > scanY) || (b[1] <= scanY && a[1] > scanY)) {
        const t = (scanY - a[1]) / (b[1] - a[1]);
        xs.push(a[0] + t * (b[0] - a[0]));
      }
    }
    xs.sort((u, v) => u - v);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const x1r = xs[j];
      const x2r = xs[j + 1];
      if (x2r - x1r < 0.08) continue;
      const wx1 = x1r * c - scanY * s;
      const wy1 = x1r * s + scanY * c;
      const wx2 = x2r * c - scanY * s;
      const wy2 = x2r * s + scanY * c;
      const p1 = physToThree(wx1, wy1, elevation);
      const p2 = physToThree(wx2, wy2, elevation);
      positions.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

function buildPolygonOutlineGeometry(
  pts: Point2D[],
  elevation: number
): THREE.BufferGeometry | null {
  if (!pts || pts.length < 3) return null;
  const positions: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = physToThree(pts[i][0], pts[i][1], elevation);
    const b = physToThree(
      pts[(i + 1) % pts.length][0],
      pts[(i + 1) % pts.length][1],
      elevation
    );
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

/** Build hairline DASHED lane centerlines + subtle directional chevrons (no solid road-spanning bars). */
function buildDashedLaneGeometry(
  roadGeometry: RoadGeometry,
  elevation: number,
  dashLen = 1.15,
  gapLen = 1.25
): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const period = dashLen + gapLen;

  for (const lane of roadGeometry.lanes ?? []) {
    const pts = lane.centerline;
    if (!pts || pts.length < 2) continue;

    let distAcc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const ay = pts[i][1];
      const bx = pts[i + 1][0];
      const by = pts[i + 1][1];
      const segLen = Math.hypot(bx - ax, by - ay);
      if (segLen < 1e-4) continue;
      const ux = (bx - ax) / segLen;
      const uy = (by - ay) / segLen;

      const EPS = 1e-5;
      let localPos = 0;
      let guard = 0;
      while (localPos < segLen - EPS && ++guard < 4096) {
        const cycleIdx = Math.floor((distAcc + EPS) / period);
        const cycleStart = cycleIdx * period;
        const dashEnd = cycleStart + dashLen;
        const cycleEnd = cycleStart + period;

        if (distAcc < dashEnd - EPS) {
          const remDash = dashEnd - distAcc;
          const remSeg = segLen - localPos;
          const step = Math.min(remDash, remSeg);
          if (step > 0.08) {
            const p1 = physToThree(
              ax + ux * localPos,
              ay + uy * localPos,
              elevation
            );
            const p2 = physToThree(
              ax + ux * (localPos + step),
              ay + uy * (localPos + step),
              elevation
            );
            pos.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
          }
          const adv = Math.max(step, 1e-4);
          localPos += adv;
          distAcc = remDash <= remSeg ? dashEnd : distAcc + adv;
        } else {
          const remGap = Math.max(0, cycleEnd - distAcc);
          const remSeg = segLen - localPos;
          const step = Math.min(remGap, remSeg);
          const adv = Math.max(step, 1e-4);
          localPos += adv;
          distAcc = remGap <= remSeg ? cycleEnd : distAcc + adv;
        }
      }
    }

    // Subtle directional chevron at lane midpoint
    const midIdx = Math.floor((pts.length - 1) * 0.5);
    const a = pts[midIdx];
    const b = pts[Math.min(midIdx + 1, pts.length - 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len > 0.25) {
      const ux = dx / len;
      const uy = dy / len;
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const tip = physToThree(mx + ux * 0.4, my + uy * 0.4, elevation + 0.002);
      const left = physToThree(
        mx - ux * 0.22 - uy * 0.22,
        my - uy * 0.22 + ux * 0.22,
        elevation + 0.002
      );
      const right = physToThree(
        mx - ux * 0.22 + uy * 0.22,
        my - uy * 0.22 - ux * 0.22,
        elevation + 0.002
      );
      pos.push(
        tip[0], tip[1], tip[2], left[0], left[1], left[2],
        tip[0], tip[1], tip[2], right[0], right[1], right[2]
      );
    }
  }

  if (pos.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geom;
}

/** Build ground-plane CAD dimension ticks for [ meters ]. */
function buildMeterDimensionGeometry(
  annotations: MeterAnnotation[] | undefined,
  elevation: number
): THREE.BufferGeometry | null {
  if (!annotations || annotations.length === 0) return null;
  const pos: number[] = [];

  for (const ann of annotations) {
    const [x1, y1] = ann.p1;
    const [x2, y2] = ann.p2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    // Main span line
    const p1 = physToThree(x1, y1, elevation);
    const p2 = physToThree(x2, y2, elevation);
    pos.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);

    // Perpendicular end ticks (0.34m half-width)
    const nx = (-dy / len) * 0.34;
    const ny = (dx / len) * 0.34;

    const t1a = physToThree(x1 - nx, y1 - ny, elevation);
    const t1b = physToThree(x1 + nx, y1 + ny, elevation);
    const t2a = physToThree(x2 - nx, y2 - ny, elevation);
    const t2b = physToThree(x2 + nx, y2 + ny, elevation);
    pos.push(
      t1a[0], t1a[1], t1a[2], t1b[0], t1b[1], t1b[2],
      t2a[0], t2a[1], t2a[2], t2b[0], t2b[1], t2b[2]
    );
  }

  if (pos.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geom;
}

const CJK_REGEX = /[\u4e00-\u9fff]/;

/** Translate/sanitize fallback if an annotation lacks label_en in English locale. */
function formatAnnotationLabel(ann: MeterAnnotation, locale: Locale): string {
  if (locale === 'en') {
    if (ann.label_en && !CJK_REGEX.test(ann.label_en)) {
      return ann.label_en;
    }
    const translated = ann.label
      .replace(/淨寬|通行淨寬/g, 'Clear width')
      .replace(/總寬|路寬/g, 'Road width')
      .replace(/快車道/g, 'Fast lane')
      .replace(/混合車道/g, 'Mixed lane')
      .replace(/機車道/g, 'Scooter lane')
      .replace(/車道寬|車道/g, 'Lane')
      .replace(/路肩/g, 'Shoulder')
      .replace(/加速匝道|匝道/g, 'Ramp')
      .replace(/偏心距|偏心偏移|偏心/g, 'Offset')
      .replace(/斜交角|夾角|偏斜/g, 'Skew')
      .replace(/攤販侵占|攤販退縮/g, 'Stall zone')
      .replace(/安全距離|安全間距/g, 'Clearance')
      .replace(/施工縮減|縮減段/g, 'Taper')
      .replace(/圓環內徑|圓環半徑/g, 'Island R')
      .replace(/環道寬/g, 'Ring width')
      .replace(/斑馬線|行穿線/g, 'Crosswalk')
      .replace(/[\u4e00-\u9fff]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return translated || 'Metric';
  }
  return ann.label;
}

// Pre-allocated capacities for zero-allocation useFrame dynamic buffers
const MAX_OBB_ENTITIES = 160;
const OBB_VERTS_PER_ENTITY = 24; // 12 box edges * 2 vertices
const MAX_WAIT_EDGES = 64;
const WAIT_ARC_SEGMENTS = 12;
const WAIT_VERTS_PER_EDGE = (WAIT_ARC_SEGMENTS + 2) * 2; // arc + 2 arrowhead segments
const MAX_OCCLUSION_TRIS = 2048;
const MAX_OCCLUSION_EDGE_SEGS = 2048;

function writeObbIntoBuffer(
  buf: Float32Array,
  vertOffset: number,
  entity: SimEntityState,
  L: number,
  W: number,
  H: number
): number {
  const hl = L * 0.5;
  const hw = W * 0.5;
  const y0 = 0.015;
  const y1 = H + 0.015;
  const c = Math.cos(entity.heading);
  const s = Math.sin(entity.heading);

  // 4 bottom corners in physics XY -> Three XZ
  const p0 = physToThree(entity.x + hl * c - hw * s, entity.y + hl * s + hw * c, y0);
  const p1 = physToThree(entity.x + hl * c + hw * s, entity.y + hl * s - hw * c, y0);
  const p2 = physToThree(entity.x - hl * c + hw * s, entity.y - hl * s - hw * c, y0);
  const p3 = physToThree(entity.x - hl * c - hw * s, entity.y - hl * s + hw * c, y0);

  let idx = vertOffset * 3;
  const pushSeg = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number
  ) => {
    buf[idx++] = ax; buf[idx++] = ay; buf[idx++] = az;
    buf[idx++] = bx; buf[idx++] = by; buf[idx++] = bz;
  };

  // Bottom loop
  pushSeg(p0[0], y0, p0[2], p1[0], y0, p1[2]);
  pushSeg(p1[0], y0, p1[2], p2[0], y0, p2[2]);
  pushSeg(p2[0], y0, p2[2], p3[0], y0, p3[2]);
  pushSeg(p3[0], y0, p3[2], p0[0], y0, p0[2]);
  // Top loop
  pushSeg(p0[0], y1, p0[2], p1[0], y1, p1[2]);
  pushSeg(p1[0], y1, p1[2], p2[0], y1, p2[2]);
  pushSeg(p2[0], y1, p2[2], p3[0], y1, p3[2]);
  pushSeg(p3[0], y1, p3[2], p0[0], y1, p0[2]);
  // Vertical pillars
  pushSeg(p0[0], y0, p0[2], p0[0], y1, p0[2]);
  pushSeg(p1[0], y0, p1[2], p1[0], y1, p1[2]);
  pushSeg(p2[0], y0, p2[2], p2[0], y1, p2[2]);
  pushSeg(p3[0], y0, p3[2], p3[0], y1, p3[2]);

  return vertOffset + OBB_VERTS_PER_ENTITY;
}

function annotationsMateriallyEqual(
  prev: readonly ProjectedHudAnnotation[],
  next: readonly ProjectedHudAnnotation[]
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.text !== b.text ||
      a.visible !== b.visible ||
      a.clamped !== b.clamped ||
      Math.abs(a.x - b.x) > 0.75 ||
      Math.abs(a.y - b.y) > 0.75 ||
      Math.abs(a.anchorX - b.anchorX) > 0.75 ||
      Math.abs(a.anchorY - b.anchorY) > 0.75
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Compute an endpoint-biased anchor point along a CAD meter segment (p1 -> p2)
 * so cross-road dimensions (e.g. "7.50 m 全寬", "4.20 m 淨通道") sit near the
 * outer road curb/segment endpoint (s = 2.0m or L - 2.5m outer edge) instead of
 * dead-center over EGO.
 */
function computeOuterEndpointAnchor(
  ann: MeterAnnotation,
  bounds: RoadGeometry['bounds']
): [number, number] {
  const [x1, y1] = ann.p1;
  const [x2, y2] = ann.p2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return [x1, y1];

  const bcx = (bounds.minX + bounds.maxX) * 0.5;
  const bcy = (bounds.minY + bounds.maxY) * 0.5;
  const d1 = Math.hypot(x1 - bcx, y1 - bcy);
  const d2 = Math.hypot(x2 - bcx, y2 - bcy);

  // Choose the outer endpoint farther from road center; break ties toward +Y (top/north edge in 2.5D)
  const useP2 =
    Math.abs(d2 - d1) > 0.35
      ? d2 > d1
      : Math.abs(y2 - y1) > 0.1
        ? y2 > y1
        : x2 >= x1;

  // Bias near the outer edge: for long spans (> 6.5m) inset up to 2.0m (L - 2.0m / s = 2.0m);
  // for cross-road spans (<= 6.5m) hug the outer curb edge (~12% inset, <= 0.65m).
  const inset =
    len > 6.5
      ? Math.min(2.0, len * 0.22)
      : Math.min(0.65, len * 0.12);

  const s = useP2 ? Math.max(0, len - inset) : Math.min(len, inset);
  const t = s / len;
  return [x1 + dx * t, y1 + dy * t];
}

function estimateHudWidthPx(text: string): number {
  let w = 16;
  for (let i = 0; i < text.length; i++) {
    w += text.charCodeAt(i) > 0x2e80 ? 11.6 : 6.9;
  }
  return Math.ceil(w);
}

export function OverlayLayers({
  overlays,
  roadGeometry,
  actors,
  dimensions,
  climate,
  theme,
  frame,
}: OverlayLayersProps) {
  const { camera, size } = useThree();
  const resolvedTheme = resolveTheme(theme);
  const colors = OVERLAY_THEME_COLORS[resolvedTheme];

  // Keep latest props in refs so useFrame reads them with zero re-subscription
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const climateRef = useRef(climate);
  climateRef.current = climate;
  const framePropRef = useRef(frame);
  framePropRef.current = frame;
  const dimensionsRef = useRef(dimensions);
  dimensionsRef.current = dimensions;
  const roadGeometryRef = useRef(roadGeometry);
  roadGeometryRef.current = roadGeometry;

  const actorMap = useMemo(() => {
    const map = new Map<string, TrajectoryActor>();
    for (const a of actors) map.set(a.id, a);
    return map;
  }, [actors]);
  const actorMapRef = useRef(actorMap);
  actorMapRef.current = actorMap;

  const staticOccluders = useMemo(
    () => buildStaticOccluders(roadGeometry.static_props, dimensions),
    [roadGeometry.static_props, dimensions]
  );
  const staticOccludersRef = useRef(staticOccluders);
  staticOccludersRef.current = staticOccluders;

  // Static [ lanes ] dashed centerlines
  const dashedLanesGeom = useMemo(
    () => buildDashedLaneGeometry(roadGeometry, 0.022),
    [roadGeometry]
  );
  useEffect(() => () => dashedLanesGeom?.dispose(), [dashedLanesGeom]);

  // Static [ lanes ] forbidden zones (hatched + hairline outline + subtle fill)
  const forbiddenParts = useMemo(() => {
    return (roadGeometry.forbidden_zones ?? []).map((fz) => {
      const shape = buildPolygonShape(fz.polygon);
      let fillGeom: THREE.ShapeGeometry | null = null;
      if (shape) {
        fillGeom = new THREE.ShapeGeometry(shape);
        fillGeom.rotateX(-Math.PI / 2);
      }
      const hatchGeom = buildClippedDiagonalHatchGeometry(fz.polygon, 0.85, 0.021);
      const outlineGeom = buildPolygonOutlineGeometry(fz.polygon, 0.023);
      return { id: fz.id, fillGeom, hatchGeom, outlineGeom };
    });
  }, [roadGeometry.forbidden_zones]);

  useEffect(() => {
    return () => {
      forbiddenParts.forEach((p) => {
        p.fillGeom?.dispose();
        p.hatchGeom?.dispose();
        p.outlineGeom?.dispose();
      });
    };
  }, [forbiddenParts]);

  // Static [ meters ] ground CAD dimension ticks
  const meterDimGeom = useMemo(
    () => buildMeterDimensionGeometry(roadGeometry.meter_annotations, 0.025),
    [roadGeometry.meter_annotations]
  );
  useEffect(() => () => meterDimGeom?.dispose(), [meterDimGeom]);

  // Dynamic pre-allocated BufferGeometries updated in-place inside useFrame (zero GC / zero re-render)
  const dynamicGeoms = useMemo(() => {
    const makeLineGeom = (maxVerts: number) => {
      const g = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3);
      attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', attr);
      g.setDrawRange(0, 0);
      return g;
    };

    const occFillGeom = new THREE.BufferGeometry();
    const occFillAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_TRIS * 3 * 3),
      3
    );
    occFillAttr.setUsage(THREE.DynamicDrawUsage);
    occFillGeom.setAttribute('position', occFillAttr);
    const occFillFadeAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_TRIS * 3),
      1
    );
    occFillFadeAttr.setUsage(THREE.DynamicDrawUsage);
    occFillGeom.setAttribute('aFade', occFillFadeAttr);
    occFillGeom.setDrawRange(0, 0);

    const occEdgeGeom = makeLineGeom(MAX_OCCLUSION_EDGE_SEGS * 2);
    const occEdgeFadeAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_EDGE_SEGS * 2),
      1
    );
    occEdgeFadeAttr.setUsage(THREE.DynamicDrawUsage);
    occEdgeGeom.setAttribute('aFade', occEdgeFadeAttr);

    return {
      obbNormal: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      obbYield: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      obbDeadlock: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      waitArcs: makeLineGeom(MAX_WAIT_EDGES * WAIT_VERTS_PER_EDGE),
      occFill: occFillGeom,
      occEdge: occEdgeGeom,
    };
  }, []);

  // Theme-aware radial-fade ShaderMaterials for occlusion wedges (Tesla/Waymo radar shadow)
  const occlusionMaterials = useMemo(() => {
    const fillMat = new THREE.ShaderMaterial({
      vertexShader: OCCLUSION_VERTEX_SHADER,
      fragmentShader: OCCLUSION_FILL_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(colors.occlusionFill) },
        uNearAlpha: { value: colors.occlusionNearAlpha },
        uFarAlpha: { value: colors.occlusionFarAlpha },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const edgeMat = new THREE.ShaderMaterial({
      vertexShader: OCCLUSION_VERTEX_SHADER,
      fragmentShader: OCCLUSION_EDGE_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(colors.occlusionEdge) },
        uNearAlpha: { value: colors.occlusionEdgeNearAlpha },
        uFarAlpha: { value: colors.occlusionEdgeFarAlpha },
      },
      transparent: true,
      depthWrite: false,
    });
    return { fillMat, edgeMat };
  }, []);

  useEffect(() => {
    occlusionMaterials.fillMat.uniforms.uColor.value.set(colors.occlusionFill);
    occlusionMaterials.fillMat.uniforms.uNearAlpha.value = colors.occlusionNearAlpha;
    occlusionMaterials.fillMat.uniforms.uFarAlpha.value = colors.occlusionFarAlpha;
    occlusionMaterials.edgeMat.uniforms.uColor.value.set(colors.occlusionEdge);
    occlusionMaterials.edgeMat.uniforms.uNearAlpha.value = colors.occlusionEdgeNearAlpha;
    occlusionMaterials.edgeMat.uniforms.uFarAlpha.value = colors.occlusionEdgeFarAlpha;
  }, [occlusionMaterials, colors]);

  useEffect(() => {
    return () => {
      occlusionMaterials.fillMat.dispose();
      occlusionMaterials.edgeMat.dispose();
    };
  }, [occlusionMaterials]);

  useEffect(() => {
    return () => {
      dynamicGeoms.obbNormal.dispose();
      dynamicGeoms.obbYield.dispose();
      dynamicGeoms.obbDeadlock.dispose();
      dynamicGeoms.waitArcs.dispose();
      dynamicGeoms.occFill.dispose();
      dynamicGeoms.occEdge.dispose();
    };
  }, [dynamicGeoms]);

  const occOriginRef = useRef<THREE.Mesh | null>(null);

  // Scratch vectors & throttle trackers for useFrame
  const scratchWorld = useMemo(() => new THREE.Vector3(), []);
  const scratchView = useMemo(() => new THREE.Vector3(), []);
  const scratchNdc = useMemo(() => new THREE.Vector3(), []);

  const lastHudSyncTimeRef = useRef(-1);
  const lastHudLocaleRef = useRef<Locale | null>(null);
  const lastHudRoadRef = useRef<RoadGeometry | null>(null);
  const lastFrameKeyRef = useRef<string>('');
  const entityMapScratch = useMemo(() => new Map<string, SimEntityState>(), []);

  // Clear HUD annotations when [ meters ] turns off or component unmounts
  useEffect(() => {
    if (!overlays.meters) {
      const cur = useSimStore.getState().hudAnnotations;
      if (cur.length > 0) {
        useSimStore.getState().setHudAnnotations([]);
      }
    }
  }, [overlays.meters]);

  useEffect(() => {
    return () => {
      const cur = useSimStore.getState().hudAnnotations;
      if (cur.length > 0) {
        useSimStore.getState().setHudAnnotations([]);
      }
    };
  }, []);

  // Force recompute dynamic buffers when road geometry, actors, climate, or overlay toggles change
  useEffect(() => {
    lastFrameKeyRef.current = '';
  }, [roadGeometry, actors, climate, overlays.obb, overlays.lanes, overlays.occlusion]);

  useFrame((state) => {
    const storeState = useSimStore.getState();
    const liveFrame = storeState.liveFrame ?? framePropRef.current ?? null;
    const activeClimate = climateRef.current ?? storeState.activeClimate;
    const ov = overlaysRef.current;
    const rg = roadGeometryRef.current;
    const dims = dimensionsRef.current;
    const aMap = actorMapRef.current;

    // ------------------------------------------------------------------
    // 1. Dynamic [ obb ], [ lanes ] wait_edges, and [ occlusion ] buffers
    // ------------------------------------------------------------------
    const egoEntity = liveFrame?.entities.find((e) => e.id === 'EGO');
    const frameKey = liveFrame
      ? `${liveFrame.t.toFixed(4)}|${liveFrame.entities.length}|${liveFrame.wait_edges?.length ?? 0}|${egoEntity ? `${egoEntity.x.toFixed(3)},${egoEntity.y.toFixed(3)},${egoEntity.heading.toFixed(3)}` : ''}|${activeClimate?.weather ?? ''}|${activeClimate?.visibility_m ?? ''}`
      : 'null';

    if (frameKey !== lastFrameKeyRef.current) {
      lastFrameKeyRef.current = frameKey;

      // 1a. [ obb ] wireframe boxes
      if (ov.obb && liveFrame) {
        const normalAttr = dynamicGeoms.obbNormal.getAttribute('position') as THREE.BufferAttribute;
        const yieldAttr = dynamicGeoms.obbYield.getAttribute('position') as THREE.BufferAttribute;
        const deadlockAttr = dynamicGeoms.obbDeadlock.getAttribute('position') as THREE.BufferAttribute;
        const normalArr = normalAttr.array as Float32Array;
        const yieldArr = yieldAttr.array as Float32Array;
        const deadlockArr = deadlockAttr.array as Float32Array;

        let nCount = 0;
        let yCount = 0;
        let dCount = 0;

        for (const ent of liveFrame.entities) {
          const actor = aMap.get(ent.id);
          const type = actor?.type ?? (ent.id === 'EGO' ? 'ego' : 'sedan');
          const dim = dims?.entities?.[type];
          const L = actor?.length ?? dim?.length ?? 4.55;
          const W = actor?.width ?? dim?.width ?? 1.85;
          const H = actor?.height ?? dim?.height ?? 1.5;

          if (ent.state === 'deadlock') {
            if (dCount + OBB_VERTS_PER_ENTITY <= MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY) {
              dCount = writeObbIntoBuffer(deadlockArr, dCount, ent, L, W, H);
            }
          } else if (ent.ehmi || ent.state === 'yielding') {
            if (yCount + OBB_VERTS_PER_ENTITY <= MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY) {
              yCount = writeObbIntoBuffer(yieldArr, yCount, ent, L, W, H);
            }
          } else {
            if (nCount + OBB_VERTS_PER_ENTITY <= MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY) {
              nCount = writeObbIntoBuffer(normalArr, nCount, ent, L, W, H);
            }
          }
        }

        dynamicGeoms.obbNormal.setDrawRange(0, nCount);
        normalAttr.needsUpdate = true;
        dynamicGeoms.obbYield.setDrawRange(0, yCount);
        yieldAttr.needsUpdate = true;
        dynamicGeoms.obbDeadlock.setDrawRange(0, dCount);
        deadlockAttr.needsUpdate = true;
      } else {
        dynamicGeoms.obbNormal.setDrawRange(0, 0);
        dynamicGeoms.obbYield.setDrawRange(0, 0);
        dynamicGeoms.obbDeadlock.setDrawRange(0, 0);
      }

      // 1b. [ lanes ] coral deadlock wait-for arcs
      if (ov.lanes && liveFrame && liveFrame.wait_edges && liveFrame.wait_edges.length > 0) {
        entityMapScratch.clear();
        for (const ent of liveFrame.entities) entityMapScratch.set(ent.id, ent);

        const waitAttr = dynamicGeoms.waitArcs.getAttribute('position') as THREE.BufferAttribute;
        const waitArr = waitAttr.array as Float32Array;
        let vCount = 0;
        const maxVerts = MAX_WAIT_EDGES * WAIT_VERTS_PER_EDGE;

        for (const [fromId, toId] of liveFrame.wait_edges) {
          if (vCount + WAIT_VERTS_PER_EDGE > maxVerts) break;
          const a = entityMapScratch.get(fromId);
          const b = entityMapScratch.get(toId);
          if (!a || !b) continue;

          const baseY = 0.85;
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const peakY = baseY + Math.min(1.6, Math.max(0.55, dist * 0.14));

          let prevP = physToThree(a.x, a.y, baseY);
          for (let s = 1; s <= WAIT_ARC_SEGMENTS; s++) {
            const t = s / WAIT_ARC_SEGMENTS;
            const px = a.x + (b.x - a.x) * t;
            const py = a.y + (b.y - a.y) * t;
            const elev = baseY + 4 * t * (1 - t) * (peakY - baseY);
            const curP = physToThree(px, py, elev);

            const o = vCount * 3;
            waitArr[o] = prevP[0]; waitArr[o + 1] = prevP[1]; waitArr[o + 2] = prevP[2];
            waitArr[o + 3] = curP[0]; waitArr[o + 4] = curP[1]; waitArr[o + 5] = curP[2];
            vCount += 2;
            prevP = curP;
          }

          // Arrowhead near target B
          if (dist > 0.6) {
            const ux = (b.x - a.x) / dist;
            const uy = (b.y - a.y) / dist;
            const tipX = b.x - ux * 0.9;
            const tipY = b.y - uy * 0.9;
            const tipElev = baseY + 0.28;
            const tip = physToThree(tipX, tipY, tipElev);
            const wingL = physToThree(
              tipX - ux * 0.48 - uy * 0.26,
              tipY - uy * 0.48 + ux * 0.26,
              tipElev + 0.08
            );
            const wingR = physToThree(
              tipX - ux * 0.48 + uy * 0.26,
              tipY - uy * 0.48 - ux * 0.26,
              tipElev + 0.08
            );
            const o = vCount * 3;
            waitArr[o] = tip[0]; waitArr[o + 1] = tip[1]; waitArr[o + 2] = tip[2];
            waitArr[o + 3] = wingL[0]; waitArr[o + 4] = wingL[1]; waitArr[o + 5] = wingL[2];
            waitArr[o + 6] = tip[0]; waitArr[o + 7] = tip[1]; waitArr[o + 8] = tip[2];
            waitArr[o + 9] = wingR[0]; waitArr[o + 10] = wingR[1]; waitArr[o + 11] = wingR[2];
            vCount += 4;
          }
        }

        dynamicGeoms.waitArcs.setDrawRange(0, vCount);
        waitAttr.needsUpdate = true;
      } else {
        dynamicGeoms.waitArcs.setDrawRange(0, 0);
      }

      // 1c. [ occlusion ] soft matte ground wedges at y = 0.03m
      if (ov.occlusion && liveFrame) {
        const maxRange = getEffectiveOcclusionRange(activeClimate);
        const result = computeFrameOcclusionWedges(
          rg,
          liveFrame,
          aMap,
          dims,
          maxRange,
          staticOccludersRef.current
        );

        const fillAttr = dynamicGeoms.occFill.getAttribute('position') as THREE.BufferAttribute;
        const fillFadeAttr = dynamicGeoms.occFill.getAttribute('aFade') as THREE.BufferAttribute;
        const edgeAttr = dynamicGeoms.occEdge.getAttribute('position') as THREE.BufferAttribute;
        const edgeFadeAttr = dynamicGeoms.occEdge.getAttribute('aFade') as THREE.BufferAttribute;
        const fillArr = fillAttr.array as Float32Array;
        const fillFadeArr = fillFadeAttr.array as Float32Array;
        const edgeArr = edgeAttr.array as Float32Array;
        const edgeFadeArr = edgeFadeAttr.array as Float32Array;

        let triVertCount = 0;
        let edgeVertCount = 0;
        const maxFillVerts = MAX_OCCLUSION_TRIS * 3;
        const maxEdgeVerts = MAX_OCCLUSION_EDGE_SEGS * 2;
        const fillY = 0.03;
        const edgeY = 0.032;

        if (result) {
          const [ox, oy] = result.origin;
          if (occOriginRef.current) {
            const originThree = physToThree(ox, oy, 0.034);
            occOriginRef.current.position.set(
              originThree[0],
              originThree[1],
              originThree[2]
            );
            occOriginRef.current.visible = true;
          }

          for (const wedge of result.wedges) {
            const n = wedge.length;
            if (n < 3) continue;

            // Star-shaped fan center M = midpoint of chord (P_L, P_R)
            const pL = wedge[0];
            const pR = wedge[n - 1];
            const midX = (pL[0] + pR[0]) * 0.5;
            const midY = (pL[1] + pR[1]) * 0.5;
            const mid = physToThree(midX, midY, fillY);

            // Compute normalized radial fade per vertex: 1.0 at occluder chord -> 0.0 at outer arc R
            const dNear = Math.min(
              Math.hypot(pL[0] - ox, pL[1] - oy),
              Math.hypot(pR[0] - ox, pR[1] - oy)
            );
            const fadeSpan = Math.max(1.2, maxRange - dNear);
            const vertexFade = (idx: number): number => {
              if (idx === 0 || idx === n - 1) return 1.0;
              const d = Math.hypot(wedge[idx][0] - ox, wedge[idx][1] - oy);
              return Math.max(0, Math.min(1, 1 - (d - dNear) / fadeSpan));
            };

            for (let i = 0; i < n - 1; i++) {
              if (triVertCount + 3 > maxFillVerts) break;
              const va = physToThree(wedge[i][0], wedge[i][1], fillY);
              const vb = physToThree(wedge[i + 1][0], wedge[i + 1][1], fillY);
              const o = triVertCount * 3;
              fillArr[o] = mid[0]; fillArr[o + 1] = mid[1]; fillArr[o + 2] = mid[2];
              fillArr[o + 3] = va[0]; fillArr[o + 4] = va[1]; fillArr[o + 5] = va[2];
              fillArr[o + 6] = vb[0]; fillArr[o + 7] = vb[1]; fillArr[o + 8] = vb[2];
              fillFadeArr[triVertCount] = 1.0;
              fillFadeArr[triVertCount + 1] = vertexFade(i);
              fillFadeArr[triVertCount + 2] = vertexFade(i + 1);
              triVertCount += 3;
            }

            // Soft radial-faded hairline perimeter (crisp near occluder, whispers out at R)
            for (let i = 0; i < n; i++) {
              if (edgeVertCount + 2 > maxEdgeVerts) break;
              const nextIdx = (i + 1) % n;
              const a = physToThree(wedge[i][0], wedge[i][1], edgeY);
              const b = physToThree(wedge[nextIdx][0], wedge[nextIdx][1], edgeY);
              const o = edgeVertCount * 3;
              edgeArr[o] = a[0]; edgeArr[o + 1] = a[1]; edgeArr[o + 2] = a[2];
              edgeArr[o + 3] = b[0]; edgeArr[o + 4] = b[1]; edgeArr[o + 5] = b[2];
              edgeFadeArr[edgeVertCount] = vertexFade(i);
              edgeFadeArr[edgeVertCount + 1] = vertexFade(nextIdx);
              edgeVertCount += 2;
            }
          }
        } else if (occOriginRef.current) {
          occOriginRef.current.visible = false;
        }

        dynamicGeoms.occFill.setDrawRange(0, triVertCount);
        fillAttr.needsUpdate = true;
        fillFadeAttr.needsUpdate = true;
        dynamicGeoms.occEdge.setDrawRange(0, edgeVertCount);
        edgeAttr.needsUpdate = true;
        edgeFadeAttr.needsUpdate = true;
      } else {
        dynamicGeoms.occFill.setDrawRange(0, 0);
        dynamicGeoms.occEdge.setDrawRange(0, 0);
        if (occOriginRef.current) {
          occOriginRef.current.visible = false;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Project [ meters ] anchors to screen pixels -> simStore (~15Hz)
    // ------------------------------------------------------------------
    if (!ov.meters) return;

    const now = state.clock.elapsedTime;
    const locale = storeState.locale;
    const forceSync =
      lastHudSyncTimeRef.current < 0 ||
      locale !== lastHudLocaleRef.current ||
      rg !== lastHudRoadRef.current;

    if (!forceSync && now - lastHudSyncTimeRef.current < 1 / 15) {
      return;
    }

    lastHudSyncTimeRef.current = now;
    lastHudLocaleRef.current = locale;
    lastHudRoadRef.current = rg;

    const anns = rg.meter_annotations ?? [];
    if (anns.length === 0) {
      if (storeState.hudAnnotations.length > 0) {
        storeState.setHudAnnotations([]);
      }
      return;
    }

    const w = size.width;
    const h = size.height;
    if (w <= 0 || h <= 0) return;

    const isPerspective =
      (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;

    // Project EGO 3D bounding box to 2D screen AABB so meter labels never sit over EGO
    let hasEgoBox = false;
    let egoMinX = Infinity;
    let egoMinY = Infinity;
    let egoMaxX = -Infinity;
    let egoMaxY = -Infinity;

    if (egoEntity) {
      const egoActor = aMap.get('EGO');
      const egoDim = dims?.entities?.ego;
      const egoL = egoActor?.length ?? egoDim?.length ?? 4.75;
      const egoW = egoActor?.width ?? egoDim?.width ?? 1.92;
      const egoH = egoActor?.height ?? egoDim?.height ?? 1.52;
      const hl = egoL * 0.5;
      const hw = egoW * 0.5;
      const cosH = Math.cos(egoEntity.heading);
      const sinH = Math.sin(egoEntity.heading);

      let validCorners = 0;
      for (let lx = -1; lx <= 1; lx += 2) {
        for (let ly = -1; ly <= 1; ly += 2) {
          const px = egoEntity.x + lx * hl * cosH - ly * hw * sinH;
          const py = egoEntity.y + lx * hl * sinH + ly * hw * cosH;
          for (let iz = 0; iz <= 1; iz++) {
            const elev = iz === 0 ? 0.05 : egoH + 0.15;
            const cornerWorld = physToThree(px, py, elev);
            scratchWorld.set(cornerWorld[0], cornerWorld[1], cornerWorld[2]);
            scratchView.copy(scratchWorld).applyMatrix4(camera.matrixWorldInverse);
            if (isPerspective && scratchView.z >= -camera.near) continue;
            scratchNdc.copy(scratchWorld).project(camera);
            if (scratchNdc.z < -1 || scratchNdc.z > 1) continue;
            const sx = (scratchNdc.x * 0.5 + 0.5) * w;
            const sy = (-scratchNdc.y * 0.5 + 0.5) * h;
            if (sx < egoMinX) egoMinX = sx;
            if (sx > egoMaxX) egoMaxX = sx;
            if (sy < egoMinY) egoMinY = sy;
            if (sy > egoMaxY) egoMaxY = sy;
            validCorners++;
          }
        }
      }

      if (validCorners >= 2) {
        hasEgoBox = true;
        egoMinX -= 8;
        egoMaxX += 8;
        egoMinY -= 8;
        egoMaxY += 8;
      }
    }

    const projected: ProjectedHudAnnotation[] = [];
    const safeTop = 24;
    const safeBottom = h >= 420 ? Math.max(24, 72) : 24;

    for (let idx = 0; idx < anns.length; idx++) {
      const ann = anns[idx];
      const [ax, ay] = computeOuterEndpointAnchor(ann, rg.bounds);
      const worldPt = physToThree(ax, ay, 0.08);

      scratchWorld.set(worldPt[0], worldPt[1], worldPt[2]);
      scratchView.copy(scratchWorld).applyMatrix4(camera.matrixWorldInverse);
      scratchNdc.copy(scratchWorld).project(camera);

      // Behind camera check (view-space -Z is forward in Three.js)
      const inFront = isPerspective ? scratchView.z < -camera.near : true;
      const inFrustum =
        inFront &&
        scratchNdc.z >= -1 &&
        scratchNdc.z <= 1 &&
        scratchNdc.x >= -1.0 &&
        scratchNdc.x <= 1.0 &&
        scratchNdc.y >= -1.0 &&
        scratchNdc.y <= 1.0;

      const anchorX = (scratchNdc.x * 0.5 + 0.5) * w;
      const anchorY = (-scratchNdc.y * 0.5 + 0.5) * h;
      const text = formatAnnotationLabel(ann, locale);

      let targetX = anchorX;
      let targetY = anchorY;

      // Push annotation vertically (24–48px) whenever its nominal box overlaps EGO's projected screen AABB
      if (inFrustum && hasEgoBox) {
        const estW = Math.min(estimateHudWidthPx(text), Math.max(64, w - 48));
        const estH = 22;
        const boxLeft = anchorX - estW * 0.5;
        const boxRight = anchorX + estW * 0.5;
        const boxTop = anchorY - estH - 22;
        const boxBottom = anchorY - 22;

        const overlapsBox =
          boxLeft < egoMaxX &&
          boxRight > egoMinX &&
          boxTop < egoMaxY &&
          boxBottom > egoMinY;
        const anchorInsideEgo =
          anchorX >= egoMinX &&
          anchorX <= egoMaxX &&
          anchorY >= egoMinY &&
          anchorY <= egoMaxY;

        if (overlapsBox || anchorInsideEgo) {
          const egoCenterY = (egoMinY + egoMaxY) * 0.5;
          const pushUpCenterY = egoMinY - 34; // 34px clear above EGO screen box (within 24-48px)
          const pushDownCenterY = egoMaxY + 34; // 34px clear below EGO screen box
          const canPushUp = pushUpCenterY - estH * 0.5 >= safeTop;
          const canPushDown = pushDownCenterY + estH * 0.5 <= h - safeBottom;

          if (anchorY <= egoCenterY && canPushUp) {
            targetY = pushUpCenterY;
          } else if (canPushDown) {
            targetY = pushDownCenterY;
          } else if (canPushUp) {
            targetY = pushUpCenterY;
          } else {
            targetY = Math.max(
              safeTop + estH * 0.5,
              Math.min(h - safeBottom - estH * 0.5, pushUpCenterY)
            );
          }
        }
      }

      projected.push({
        id: `meter-${idx}-${ann.p1[0].toFixed(1)}-${ann.p1[1].toFixed(1)}`,
        text,
        x: Math.round(targetX * 10) / 10,
        y: Math.round(targetY * 10) / 10,
        anchorX: Math.round(anchorX * 10) / 10,
        anchorY: Math.round(anchorY * 10) / 10,
        visible: inFrustum,
        clamped: false,
      });
    }

    if (!annotationsMateriallyEqual(storeState.hudAnnotations, projected)) {
      storeState.setHudAnnotations(projected);
    }
  });

  return (
    <group name="overlay-layers-root">
      {/* [ obb ] Hairline 3D wireframe boxes (L x W x H) */}
      <group name="overlay-obb" visible={overlays.obb}>
        <lineSegments geometry={dynamicGeoms.obbNormal} frustumCulled={false}>
          <lineBasicMaterial color={colors.obbNormal} transparent opacity={0.76} />
        </lineSegments>
        <lineSegments geometry={dynamicGeoms.obbYield} frustumCulled={false}>
          <lineBasicMaterial color={colors.obbYield} transparent opacity={0.86} />
        </lineSegments>
        <lineSegments geometry={dynamicGeoms.obbDeadlock} frustumCulled={false}>
          <lineBasicMaterial color={colors.obbDeadlock} transparent opacity={0.94} />
        </lineSegments>
      </group>

      {/* [ lanes ] Hairline dashed centerlines + hatched forbidden zones + deadlock wait-for arcs */}
      {overlays.lanes && (
        <group name="overlay-lanes-and-zones">
          {dashedLanesGeom && (
            <lineSegments geometry={dashedLanesGeom}>
              <lineBasicMaterial color={colors.laneDash} transparent opacity={0.45} />
            </lineSegments>
          )}

          {forbiddenParts.map((part) => (
            <group key={part.id}>
              {part.fillGeom && (
                <mesh geometry={part.fillGeom} position={[0, 0.017, 0]}>
                  <meshBasicMaterial
                    color={colors.forbiddenFill}
                    transparent
                    opacity={0.11}
                    depthWrite={false}
                  />
                </mesh>
              )}
              {part.hatchGeom && (
                <lineSegments geometry={part.hatchGeom}>
                  <lineBasicMaterial
                    color={colors.forbiddenHatch}
                    transparent
                    opacity={0.58}
                  />
                </lineSegments>
              )}
              {part.outlineGeom && (
                <lineSegments geometry={part.outlineGeom}>
                  <lineBasicMaterial
                    color={colors.forbiddenHatch}
                    transparent
                    opacity={0.78}
                  />
                </lineSegments>
              )}
            </group>
          ))}

          <lineSegments geometry={dynamicGeoms.waitArcs} frustumCulled={false}>
            <lineBasicMaterial color={colors.waitArc} transparent opacity={0.92} />
          </lineSegments>
        </group>
      )}

      {/* [ occlusion ] Soft matte radial-gradient forward-FOV ground wedges at y = 0.03m */}
      <group name="overlay-occlusion" visible={overlays.occlusion}>
        <mesh
          geometry={dynamicGeoms.occFill}
          material={occlusionMaterials.fillMat}
          frustumCulled={false}
        />
        <lineSegments
          geometry={dynamicGeoms.occEdge}
          material={occlusionMaterials.edgeMat}
          frustumCulled={false}
        />
        <mesh
          ref={occOriginRef}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
        >
          <ringGeometry args={[0.09, 0.16, 16]} />
          <meshBasicMaterial
            color={colors.occlusionEdge}
            transparent
            opacity={0.45}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* [ meters ] Ground CAD dimension lines (labels projected to SafeAreaHudOverlay) */}
      {overlays.meters && meterDimGeom && (
        <group name="overlay-meters-lines">
          <lineSegments geometry={meterDimGeom}>
            <lineBasicMaterial color={colors.meterLine} transparent opacity={0.78} />
          </lineSegments>
        </group>
      )}
    </group>
  );
}
