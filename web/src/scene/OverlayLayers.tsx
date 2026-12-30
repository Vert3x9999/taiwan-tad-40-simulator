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
  applySlopeElevationToGeometry,
  getRoadElevationPhys,
  hasRoadSlopeGrade,
  physToThree,
} from './coords';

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
    meterLine: '#3D3B37',
  },
};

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
  elevation: number,
  roadGeometry?: RoadGeometry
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
      const p1 = physToThree(wx1, wy1, getRoadElevationPhys(wx1, wy1, roadGeometry) + elevation);
      const p2 = physToThree(wx2, wy2, getRoadElevationPhys(wx2, wy2, roadGeometry) + elevation);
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
  elevation: number,
  roadGeometry?: RoadGeometry
): THREE.BufferGeometry | null {
  if (!pts || pts.length < 3) return null;
  const positions: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const a = physToThree(ax, ay, getRoadElevationPhys(ax, ay, roadGeometry) + elevation);
    const b = physToThree(bx, by, getRoadElevationPhys(bx, by, roadGeometry) + elevation);
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

/** Build hairline DASHED lane centerlines + subtle directional chevrons, cleanly clipped outside crosswalks & yellow boxes. */
function buildDashedLaneGeometry(
  roadGeometry: RoadGeometry,
  elevation: number,
  dashLen = 1.15,
  gapLen = 1.25
): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const period = dashLen + gapLen;

  // Collect crosswalk & yellow-box keep-clear zones so diagnostic guides never slice across road markings
  const keepClearBoxes: Array<{
    x: number;
    y: number;
    cos: number;
    sin: number;
    hl: number;
    hw: number;
  }> = [];
  for (const cw of roadGeometry.crosswalks ?? []) {
    keepClearBoxes.push({
      x: cw.x,
      y: cw.y,
      cos: Math.cos(cw.heading || 0),
      sin: Math.sin(cw.heading || 0),
      hl: (cw.length || 3.8) * 0.5 + 0.35,
      hw: (cw.width || 12.0) * 0.5 + 0.35,
    });
  }
  for (const m of roadGeometry.tw_markings ?? []) {
    if (m.kind !== 'green_crosswalk_refuge' && m.kind !== 'yellow_box_junction') continue;
    keepClearBoxes.push({
      x: m.x,
      y: m.y,
      cos: Math.cos(m.heading || 0),
      sin: Math.sin(m.heading || 0),
      hl: (m.length || 3.8) * 0.5 + 0.35,
      hw: (m.width || 12.0) * 0.5 + 0.35,
    });
  }
  const insideKeepClear = (px: number, py: number): boolean => {
    for (let i = 0; i < keepClearBoxes.length; i++) {
      const b = keepClearBoxes[i];
      const dx = px - b.x;
      const dy = py - b.y;
      const u = Math.abs(dx * b.cos + dy * b.sin);
      const w = Math.abs(-dx * b.sin + dy * b.cos);
      if (u <= b.hl && w <= b.hw) return true;
    }
    return false;
  };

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
            const sx1 = ax + ux * localPos;
            const sy1 = ay + uy * localPos;
            const sx2 = ax + ux * (localPos + step);
            const sy2 = ay + uy * (localPos + step);
            const midX = (sx1 + sx2) * 0.5;
            const midY = (sy1 + sy2) * 0.5;
            if (
              !insideKeepClear(midX, midY) &&
              !insideKeepClear(sx1, sy1) &&
              !insideKeepClear(sx2, sy2)
            ) {
              const p1 = physToThree(
                sx1,
                sy1,
                getRoadElevationPhys(sx1, sy1, roadGeometry) + elevation
              );
              const p2 = physToThree(
                sx2,
                sy2,
                getRoadElevationPhys(sx2, sy2, roadGeometry) + elevation
              );
              pos.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
            }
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
      const tipX = mx + ux * 0.4;
      const tipY = my + uy * 0.4;
      const leftX = mx - ux * 0.22 - uy * 0.22;
      const leftY = my - uy * 0.22 + ux * 0.22;
      const rightX = mx - ux * 0.22 + uy * 0.22;
      const rightY = my - uy * 0.22 - ux * 0.22;
      const tip = physToThree(tipX, tipY, getRoadElevationPhys(tipX, tipY, roadGeometry) + elevation + 0.002);
      const left = physToThree(
        leftX,
        leftY,
        getRoadElevationPhys(leftX, leftY, roadGeometry) + elevation + 0.002
      );
      const right = physToThree(
        rightX,
        rightY,
        getRoadElevationPhys(rightX, rightY, roadGeometry) + elevation + 0.002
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
  elevation: number,
  roadGeometry?: RoadGeometry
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
    const p1 = physToThree(x1, y1, getRoadElevationPhys(x1, y1, roadGeometry) + elevation);
    const p2 = physToThree(x2, y2, getRoadElevationPhys(x2, y2, roadGeometry) + elevation);
    pos.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);

    // Perpendicular end ticks (0.34m half-width)
    const nx = (-dy / len) * 0.34;
    const ny = (dx / len) * 0.34;

    const t1a = physToThree(x1 - nx, y1 - ny, getRoadElevationPhys(x1 - nx, y1 - ny, roadGeometry) + elevation);
    const t1b = physToThree(x1 + nx, y1 + ny, getRoadElevationPhys(x1 + nx, y1 + ny, roadGeometry) + elevation);
    const t2a = physToThree(x2 - nx, y2 - ny, getRoadElevationPhys(x2 - nx, y2 - ny, roadGeometry) + elevation);
    const t2b = physToThree(x2 + nx, y2 + ny, getRoadElevationPhys(x2 + nx, y2 + ny, roadGeometry) + elevation);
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

function writeObbIntoBuffer(
  buf: Float32Array,
  vertOffset: number,
  entity: SimEntityState,
  L: number,
  W: number,
  H: number,
  roadGeometry?: RoadGeometry
): number {
  const hl = L * 0.5;
  const hw = W * 0.5;
  const baseZ = hasRoadSlopeGrade(roadGeometry)
    ? getRoadElevationPhys(entity.x, entity.y, roadGeometry)
    : (entity.z ?? 0);
  const y0 = baseZ + 0.015;
  const y1 = baseZ + H + 0.015;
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
        applySlopeElevationToGeometry(fillGeom, roadGeometry);
      }
      const hatchGeom = buildClippedDiagonalHatchGeometry(fz.polygon, 0.85, 0.021, roadGeometry);
      const outlineGeom = buildPolygonOutlineGeometry(fz.polygon, 0.023, roadGeometry);
      return { id: fz.id, fillGeom, hatchGeom, outlineGeom };
    });
  }, [roadGeometry]);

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
    () => buildMeterDimensionGeometry(roadGeometry.meter_annotations, 0.025, roadGeometry),
    [roadGeometry]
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

    return {
      obbNormal: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      obbYield: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      obbDeadlock: makeLineGeom(MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY),
      waitArcs: makeLineGeom(MAX_WAIT_EDGES * WAIT_VERTS_PER_EDGE),
    };
  }, []);

  useEffect(() => {
    return () => {
      dynamicGeoms.obbNormal.dispose();
      dynamicGeoms.obbYield.dispose();
      dynamicGeoms.obbDeadlock.dispose();
      dynamicGeoms.waitArcs.dispose();
    };
  }, [dynamicGeoms]);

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
              dCount = writeObbIntoBuffer(deadlockArr, dCount, ent, L, W, H, rg);
            }
          } else if (ent.ehmi || ent.state === 'yielding') {
            if (yCount + OBB_VERTS_PER_ENTITY <= MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY) {
              yCount = writeObbIntoBuffer(yieldArr, yCount, ent, L, W, H, rg);
            }
          } else {
            if (nCount + OBB_VERTS_PER_ENTITY <= MAX_OBB_ENTITIES * OBB_VERTS_PER_ENTITY) {
              nCount = writeObbIntoBuffer(normalArr, nCount, ent, L, W, H, rg);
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

          const baseZA = hasRoadSlopeGrade(rg) ? getRoadElevationPhys(a.x, a.y, rg) : (a.z ?? 0);
          const baseZB = hasRoadSlopeGrade(rg) ? getRoadElevationPhys(b.x, b.y, rg) : (b.z ?? 0);
          const baseY = 0.85;
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const arcLift = Math.min(1.6, Math.max(0.55, dist * 0.14));

          let prevP = physToThree(a.x, a.y, baseZA + baseY);
          for (let s = 1; s <= WAIT_ARC_SEGMENTS; s++) {
            const t = s / WAIT_ARC_SEGMENTS;
            const px = a.x + (b.x - a.x) * t;
            const py = a.y + (b.y - a.y) * t;
            const elev = (baseZA + (baseZB - baseZA) * t) + baseY + 4 * t * (1 - t) * arcLift;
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
            const tipElev = baseZB + baseY + 0.28;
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

    // Project 3D bounding boxes of ALL visible vehicles (EGO + fleet) to 2D screen AABBs
    // so meter labels (e.g. "7.50 m 全寬") NEVER sit over any vehicle roof
    const vehicleBoxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
    const VRU_SET = new Set([
      'pedestrian',
      'ped_stroller',
      'ped_wheelchair',
      'flagger',
      'crossing_guard',
    ]);

    const entsForAvoid = liveFrame?.entities ?? [];
    for (let ei = 0; ei < entsForAvoid.length; ei++) {
      const ent = entsForAvoid[ei];
      const actor = aMap.get(ent.id);
      const etype = actor?.type ?? (ent.id === 'EGO' ? 'ego' : 'sedan');
      if (VRU_SET.has(etype)) continue;

      const dSpec = dims?.entities?.[etype];
      const vL = actor?.length ?? dSpec?.length ?? (etype === 'ego' ? 4.79 : 4.55);
      const vW = actor?.width ?? dSpec?.width ?? (etype === 'ego' ? 1.92 : 1.85);
      const vH = actor?.height ?? dSpec?.height ?? (etype === 'ego' ? 1.62 : 1.5);
      const hl = vL * 0.5;
      const hw = vW * 0.5;
      const cosH = Math.cos(ent.heading);
      const sinH = Math.sin(ent.heading);

      let bMinX = Infinity;
      let bMinY = Infinity;
      let bMaxX = -Infinity;
      let bMaxY = -Infinity;
      let validCorners = 0;

      for (let lx = -1; lx <= 1; lx += 2) {
        for (let ly = -1; ly <= 1; ly += 2) {
          const px = ent.x + lx * hl * cosH - ly * hw * sinH;
          const py = ent.y + lx * hl * sinH + ly * hw * cosH;
          const baseElev = hasRoadSlopeGrade(rg)
            ? getRoadElevationPhys(px, py, rg)
            : (ent.z ?? 0);
          for (let iz = 0; iz <= 1; iz++) {
            const elev = baseElev + (iz === 0 ? 0.05 : vH + 0.15);
            const cornerWorld = physToThree(px, py, elev);
            scratchWorld.set(cornerWorld[0], cornerWorld[1], cornerWorld[2]);
            scratchView.copy(scratchWorld).applyMatrix4(camera.matrixWorldInverse);
            if (isPerspective && scratchView.z >= -camera.near) continue;
            scratchNdc.copy(scratchWorld).project(camera);
            if (scratchNdc.z < -1 || scratchNdc.z > 1) continue;
            const sx = (scratchNdc.x * 0.5 + 0.5) * w;
            const sy = (-scratchNdc.y * 0.5 + 0.5) * h;
            if (sx < bMinX) bMinX = sx;
            if (sx > bMaxX) bMaxX = sx;
            if (sy < bMinY) bMinY = sy;
            if (sy > bMaxY) bMaxY = sy;
            validCorners++;
          }
        }
      }

      if (validCorners >= 2) {
        const pad = etype === 'ego' ? 10 : 6;
        vehicleBoxes.push({
          minX: bMinX - pad,
          maxX: bMaxX + pad,
          minY: bMinY - pad,
          maxY: bMaxY + pad,
        });
      }
    }

    const projected: ProjectedHudAnnotation[] = [];
    const safeTop = 24;
    const safeBottom = h >= 420 ? Math.max(24, 96) : 24;

    for (let idx = 0; idx < anns.length; idx++) {
      const ann = anns[idx];
      const [ax, ay] = computeOuterEndpointAnchor(ann, rg.bounds);
      const worldPt = physToThree(ax, ay, getRoadElevationPhys(ax, ay, rg) + 0.08);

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

      // Push annotation vertically clear of ANY colliding vehicle roof screen AABB while staying >=24px inside viewport
      if (inFrustum && vehicleBoxes.length > 0) {
        const estW = Math.min(estimateHudWidthPx(text), Math.max(64, w - 48));
        const estH = 22;
        let curCenterY = anchorY - estH * 0.5 - 22;

        for (let pass = 0; pass < 3; pass++) {
          let hitBox: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
          const boxLeft = targetX - estW * 0.5;
          const boxRight = targetX + estW * 0.5;
          const boxTop = curCenterY - estH * 0.5;
          const boxBottom = curCenterY + estH * 0.5;

          for (let bi = 0; bi < vehicleBoxes.length; bi++) {
            const vb = vehicleBoxes[bi];
            if (
              boxLeft < vb.maxX &&
              boxRight > vb.minX &&
              boxTop < vb.maxY &&
              boxBottom > vb.minY
            ) {
              hitBox = vb;
              break;
            }
          }
          if (!hitBox) break;

          const vCenterY = (hitBox.minY + hitBox.maxY) * 0.5;
          const pushUpCenterY = hitBox.minY - 26;
          const pushDownCenterY = hitBox.maxY + 26;
          const canPushUp = pushUpCenterY - estH * 0.5 >= safeTop;
          const canPushDown = pushDownCenterY + estH * 0.5 <= h - safeBottom;

          if (curCenterY <= vCenterY && canPushUp) {
            curCenterY = pushUpCenterY;
          } else if (canPushDown) {
            curCenterY = pushDownCenterY;
          } else if (canPushUp) {
            curCenterY = pushUpCenterY;
          } else {
            curCenterY = Math.max(
              safeTop + estH * 0.5,
              Math.min(h - safeBottom - estH * 0.5, pushUpCenterY)
            );
            break;
          }
          targetY = curCenterY;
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

          {forbiddenParts
            .filter((part) => part.id !== 'FZ_GORE' && part.id !== 'FZ_EXIT_GORE')
            .map((part) => (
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

      {/* [ occlusion ] rendered by OcclusionLayer.tsx in SceneCanvas */}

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
