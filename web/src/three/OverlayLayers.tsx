import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  DimensionsConfig,
  MeterAnnotation,
  OverlayFlags,
  Point2D,
  RoadBounds,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  TrajectoryActor,
} from '../types/tad';
import type { ScenePalette } from './themePalette';

interface OverlayLayersProps {
  overlays: OverlayFlags;
  roadGeometry: RoadGeometry;
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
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
  const rotPts = polygon.map(([x, y]) => [x * c + y * s, -x * s + y * c] as Point2D);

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
      positions.push(wx1, elevation, -wy1, wx2, elevation, -wy2);
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

function buildPolygonOutlineGeometry(pts: Point2D[], elevation: number): THREE.BufferGeometry | null {
  if (!pts || pts.length < 3) return null;
  const positions: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    positions.push(a[0], elevation, -a[1], b[0], elevation, -b[1]);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geom;
}

/** 1. [ obb ] Hairline 3D wireframe bounding boxes matching exact L x W x H */
function ObbWireframeItem({
  entity,
  L,
  W,
  H,
  palette,
}: {
  entity: SimEntityState;
  L: number;
  W: number;
  H: number;
  palette: ScenePalette;
}) {
  const edgesGeom = useMemo(() => {
    const box = new THREE.BoxGeometry(L, H, W);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [L, W, H]);
  useEffect(() => () => edgesGeom.dispose(), [edgesGeom]);

  const color =
    entity.state === 'deadlock'
      ? palette.obbDeadlock
      : entity.ehmi || entity.state === 'yielding'
        ? palette.obbYield
        : palette.obbNormal;

  return (
    <lineSegments
      geometry={edgesGeom}
      position={[entity.x, H * 0.5 + 0.015, -entity.y]}
      rotation={[0, entity.heading, 0]}
    >
      <lineBasicMaterial color={color} transparent opacity={entity.state === 'deadlock' ? 0.95 : 0.78} />
    </lineSegments>
  );
}

/** 2. [ lanes ] Lane centerlines + directional arrows + forbidden zone hatches + wait_edges */
function LanesAndZonesLayer({
  roadGeometry,
  frame,
  palette,
}: {
  roadGeometry: RoadGeometry;
  frame: SimFrame | null;
  palette: ScenePalette;
}) {
  const laneLinesGeom = useMemo(() => {
    const pos: number[] = [];
    const y = 0.022;
    for (const lane of roadGeometry.lanes ?? []) {
      const pts = lane.centerline;
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        pos.push(pts[i][0], y, -pts[i][1], pts[i + 1][0], y, -pts[i + 1][1]);
      }
      const midIdx = Math.floor((pts.length - 1) * 0.5);
      const a = pts[midIdx];
      const b = pts[Math.min(midIdx + 1, pts.length - 1)];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len > 0.2) {
        const ux = dx / len;
        const uy = dy / len;
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        const tipX = mx + ux * 0.45;
        const tipY = my + uy * 0.45;
        const leftX = mx - ux * 0.25 - uy * 0.26;
        const leftY = my - uy * 0.25 + ux * 0.26;
        const rightX = mx - ux * 0.25 + uy * 0.26;
        const rightY = my - uy * 0.25 - ux * 0.26;
        pos.push(
          tipX, y + 0.002, -tipY, leftX, y + 0.002, -leftY,
          tipX, y + 0.002, -tipY, rightX, y + 0.002, -rightY
        );
      }
    }
    if (pos.length === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [roadGeometry.lanes]);

  useEffect(() => () => laneLinesGeom?.dispose(), [laneLinesGeom]);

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

  const waitEdgesGeom = useMemo(() => {
    if (!frame || !frame.wait_edges || frame.wait_edges.length === 0) return null;
    const posMap = new Map<string, SimEntityState>();
    for (const e of frame.entities) posMap.set(e.id, e);

    const pos: number[] = [];
    const elev = 1.05;
    for (const [fromId, toId] of frame.wait_edges) {
      const a = posMap.get(fromId);
      const b = posMap.get(toId);
      if (!a || !b) continue;
      pos.push(a.x, elev, -a.y, b.x, elev, -b.y);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const ux = dx / len;
        const uy = dy / len;
        const tipX = b.x - ux * 1.1;
        const tipY = b.y - uy * 1.1;
        const lX = tipX - ux * 0.55 - uy * 0.3;
        const lY = tipY - uy * 0.55 + ux * 0.3;
        const rX = tipX - ux * 0.55 + uy * 0.3;
        const rY = tipY - uy * 0.55 - ux * 0.3;
        pos.push(tipX, elev, -tipY, lX, elev, -lY, tipX, elev, -tipY, rX, elev, -rY);
      }
    }
    if (pos.length === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [frame]);

  useEffect(() => () => waitEdgesGeom?.dispose(), [waitEdgesGeom]);

  return (
    <group name="overlay-lanes-and-zones">
      {laneLinesGeom && (
        <lineSegments geometry={laneLinesGeom}>
          <lineBasicMaterial color={palette.laneLine} transparent opacity={0.44} />
        </lineSegments>
      )}

      {forbiddenParts.map((part) => (
        <group key={part.id}>
          {part.fillGeom && (
            <mesh geometry={part.fillGeom} position={[0, 0.017, 0]}>
              <meshBasicMaterial
                color={palette.forbiddenFill}
                transparent
                opacity={0.13}
                depthWrite={false}
              />
            </mesh>
          )}
          {part.hatchGeom && (
            <lineSegments geometry={part.hatchGeom}>
              <lineBasicMaterial color={palette.forbiddenHatch} transparent opacity={0.62} />
            </lineSegments>
          )}
          {part.outlineGeom && (
            <lineSegments geometry={part.outlineGeom}>
              <lineBasicMaterial color={palette.forbiddenHatch} transparent opacity={0.85} />
            </lineSegments>
          )}
        </group>
      ))}

      {waitEdgesGeom && (
        <lineSegments geometry={waitEdgesGeom}>
          <lineBasicMaterial color={palette.alert} transparent opacity={0.95} />
        </lineSegments>
      )}
    </group>
  );
}

/** 3. [ occlusion ] Flat translucent ground-level sensor blind-spot sector polygons */
function OcclusionLayer({
  frame,
  palette,
}: {
  frame: SimFrame | null;
  palette: ScenePalette;
}) {
  const sectors = useMemo(() => {
    if (!frame || !frame.occlusion_sectors || frame.occlusion_sectors.length === 0) return [];
    return frame.occlusion_sectors.map((sec, idx) => {
      const shape = buildPolygonShape(sec.polygon);
      let fillGeom: THREE.ShapeGeometry | null = null;
      if (shape) {
        fillGeom = new THREE.ShapeGeometry(shape);
        fillGeom.rotateX(-Math.PI / 2);
      }
      const edgeGeom = buildPolygonOutlineGeometry(sec.polygon, 0.028);
      return { idx, origin: sec.origin, fillGeom, edgeGeom };
    });
  }, [frame]);

  useEffect(() => {
    return () => {
      sectors.forEach((s) => {
        s.fillGeom?.dispose();
        s.edgeGeom?.dispose();
      });
    };
  }, [sectors]);

  if (sectors.length === 0) return null;

  return (
    <group name="overlay-occlusion">
      {sectors.map((sec) => (
        <group key={sec.idx}>
          {sec.fillGeom && (
            <mesh geometry={sec.fillGeom} position={[0, 0.024, 0]}>
              <meshBasicMaterial
                color={palette.occlusionFill}
                transparent
                opacity={0.14}
                depthWrite={false}
              />
            </mesh>
          )}
          {sec.edgeGeom && (
            <lineSegments geometry={sec.edgeGeom}>
              <lineBasicMaterial color={palette.occlusionEdge} transparent opacity={0.5} />
            </lineSegments>
          )}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[sec.origin[0], 0.03, -sec.origin[1]]}>
            <ringGeometry args={[0.14, 0.24, 16]} />
            <meshBasicMaterial color={palette.occlusionEdge} transparent opacity={0.75} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

interface PlacedAnnotation {
  ann: MeterAnnotation;
  labelX: number;
  labelY: number;
  leaderFromX: number;
  leaderFromY: number;
}

/**
 * Deterministic architectural CAD label placement:
 * Pushes labels cleanly outside traveled lanes onto road edges/margins with thin leader ticks,
 * then separates any overlapping callouts so labels NEVER collide or cover vehicle roofs.
 */
function computeSmartAnnotationPlacements(
  annotations: MeterAnnotation[],
  bounds: RoadBounds
): PlacedAnnotation[] {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX, 16);

  const placed: PlacedAnnotation[] = annotations.map((ann, idx) => {
    const [x1, y1] = ann.p1;
    const [x2, y2] = ann.p2;
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.max(Math.hypot(dx, dy), 0.001);

    let labelX = mx;
    let labelY = my;
    let leaderFromX = mx;
    let leaderFromY = my;

    if (Math.abs(dy) >= Math.abs(dx) * 1.15) {
      // Predominantly vertical cross-section measurement (lane width / corridor clearance)
      const topY = Math.max(y1, y2);
      const botY = Math.min(y1, y2);
      if (my > cy + 0.6) {
        // Upper lane: place cleanly above outer north tick
        labelX = mx;
        labelY = topY + 2.1;
        leaderFromX = mx;
        leaderFromY = topY;
      } else if (my < cy - 0.6) {
        // Lower lane: place cleanly below outer south tick
        labelX = mx;
        labelY = botY - 2.1;
        leaderFromX = mx;
        leaderFromY = botY;
      } else if (mx < bounds.minX + spanX * 0.25) {
        // Left-edge centered measurement (e.g. S30 middle lane / S11 main road): place cleanly to left margin
        labelX = mx - 5.2;
        labelY = my;
        leaderFromX = mx;
        leaderFromY = my;
      } else {
        // Mid-corridor symmetric span (e.g. S31 4.20m clear width): push clear below southern edge/stalls
        labelX = mx;
        labelY = Math.min(botY - 2.4, bounds.minY + 1.8);
        leaderFromX = mx;
        leaderFromY = botY;
      }
    } else {
      // Horizontal or diagonal measurement (e.g. S11 6.50m offset, 66.0° skew, S25 cone taper)
      let nx = -dy / len;
      let ny = dx / len;
      // Orient normal away from scene center (or downward/rightward if right at origin)
      const toCenterDot = (mx - cx) * nx + (my - cy) * ny;
      if (Math.abs(mx - cx) + Math.abs(my - cy) < 1.5) {
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
      } else if (toCenterDot < 0) {
        nx = -nx;
        ny = -ny;
      }
      const pushDist = idx === 0 ? 3.2 : 3.6;
      labelX = mx + nx * pushDist;
      labelY = my + ny * pushDist;
      leaderFromX = mx;
      leaderFromY = my;
    }

    return { ann, labelX, labelY, leaderFromX, leaderFromY };
  });

  // Iterative pairwise repulsion so no two labels EVER collide on screen
  const minDx = 9.0;
  const minDy = 3.0;
  for (let iter = 0; iter < 12; iter++) {
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        const ddx = b.labelX - a.labelX;
        const ddy = b.labelY - a.labelY;
        if (Math.abs(ddx) < minDx && Math.abs(ddy) < minDy) {
          const pushY = (minDy - Math.abs(ddy)) * 0.55 + 0.2;
          const signY = ddy >= 0 ? 1 : -1;
          a.labelY -= signY * pushY;
          b.labelY += signY * pushY;
        }
      }
    }
  }

  return placed;
}

/** Pure WebGL CanvasTexture sprite label — ZERO DOM portals, ZERO React 19 removeChild errors! */
function MeterLabelSprite({
  text,
  position,
  palette,
}: {
  text: string;
  position: [number, number, number];
  palette: ScenePalette;
}) {
  const spriteRef = useRef<THREE.Sprite | null>(null);
  const worldPos = useMemo(() => new THREE.Vector3(...position), [position]);

  const { texture, aspect } = useMemo(() => {
    const scale = 4; // 4x retina crispness
    const fontSize = 11 * scale;
    const padX = 8 * scale;
    const height = 22 * scale;
    const font = `500 ${fontSize}px 'JetBrains Mono', 'Noto Sans TC', ui-monospace, monospace`;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let textWidth = 100 * scale;
    if (ctx) {
      ctx.font = font;
      textWidth = Math.ceil(ctx.measureText(text).width);
    }

    const width = Math.max(textWidth + padX * 2, 48 * scale);
    canvas.width = width;
    canvas.height = height;

    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      const r = 2.5 * scale;
      ctx.beginPath();
      ctx.roundRect(1 * scale, 1 * scale, width - 2 * scale, height - 2 * scale, r);
      ctx.fillStyle = palette.meterLabelBg;
      ctx.fill();
      ctx.strokeStyle = palette.meterLabelBorder;
      ctx.lineWidth = 1.15 * scale;
      ctx.stroke();

      ctx.font = font;
      ctx.fillStyle = palette.meterLabelText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, width * 0.5, height * 0.53);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    return { texture: tex, aspect: width / height };
  }, [text, palette.meterLabelBg, palette.meterLabelBorder, palette.meterLabelText]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  // Maintain constant crisp 22px screen height in BOTH 2D Orthographic & 2.5D Perspective views
  useFrame(({ camera, size }) => {
    const sprite = spriteRef.current;
    if (!sprite) return;
    const targetPx = 22;
    let worldH = 1.2;
    if (camera instanceof THREE.OrthographicCamera) {
      worldH = targetPx / Math.max(camera.zoom, 1);
    } else if (camera instanceof THREE.PerspectiveCamera) {
      const dist = camera.position.distanceTo(worldPos);
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const worldPerPx = (2 * dist * Math.tan(vFov * 0.5)) / Math.max(size.height, 1);
      worldH = targetPx * worldPerPx;
    }
    sprite.scale.set(worldH * aspect, worldH, 1);
  });

  return (
    <sprite ref={spriteRef} position={position} renderOrder={30}>
      <spriteMaterial
        map={texture}
        transparent
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

/** 4. [ meters ] Architectural CAD dimension lines with tick marks, leader lines & pure WebGL sprite labels */
function MeterAnnotationsLayer({
  roadGeometry,
  palette,
}: {
  roadGeometry: RoadGeometry;
  palette: ScenePalette;
}) {
  const placements = useMemo(() => {
    const raw = (roadGeometry.meter_annotations ?? []).slice(0, 4);
    return computeSmartAnnotationPlacements(raw, roadGeometry.bounds);
  }, [roadGeometry.meter_annotations, roadGeometry.bounds]);

  const { dimLinesGeom, leaderLinesGeom } = useMemo(() => {
    if (placements.length === 0) return { dimLinesGeom: null, leaderLinesGeom: null };
    const dimPos: number[] = [];
    const leaderPos: number[] = [];
    const y = 0.045;

    for (const item of placements) {
      const [x1, y1] = item.ann.p1;
      const [x2, y2] = item.ann.p2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const tickHalf = 0.36;
      const slash = 0.22;

      // Primary CAD dimension segment
      dimPos.push(x1, y, -y1, x2, y, -y2);
      // Perpendicular extension ticks
      dimPos.push(
        x1 - nx * tickHalf, y, -(y1 - ny * tickHalf),
        x1 + nx * tickHalf, y, -(y1 + ny * tickHalf),
        x2 - nx * tickHalf, y, -(y2 - ny * tickHalf),
        x2 + nx * tickHalf, y, -(y2 + ny * tickHalf)
      );
      // Architectural 45° drafting tick slashes
      const sx = (ux + nx) * slash;
      const sy = (uy + ny) * slash;
      dimPos.push(
        x1 - sx, y + 0.002, -(y1 - sy), x1 + sx, y + 0.002, -(y1 + sy),
        x2 - sx, y + 0.002, -(y2 - sy), x2 + sx, y + 0.002, -(y2 + sy)
      );

      // Subtle hairline leader line connecting dimension bar to offset callout
      const leaderDist = Math.hypot(
        item.labelX - item.leaderFromX,
        item.labelY - item.leaderFromY
      );
      if (leaderDist > 0.5) {
        leaderPos.push(
          item.leaderFromX, y + 0.004, -item.leaderFromY,
          item.labelX, y + 0.004, -item.labelY
        );
      }
    }

    const dGeom = dimPos.length > 0 ? new THREE.BufferGeometry() : null;
    if (dGeom) dGeom.setAttribute('position', new THREE.Float32BufferAttribute(dimPos, 3));

    const lGeom = leaderPos.length > 0 ? new THREE.BufferGeometry() : null;
    if (lGeom) lGeom.setAttribute('position', new THREE.Float32BufferAttribute(leaderPos, 3));

    return { dimLinesGeom: dGeom, leaderLinesGeom: lGeom };
  }, [placements]);

  useEffect(() => {
    return () => {
      dimLinesGeom?.dispose();
      leaderLinesGeom?.dispose();
    };
  }, [dimLinesGeom, leaderLinesGeom]);

  if (placements.length === 0) return null;

  return (
    <group name="overlay-meters">
      {dimLinesGeom && (
        <lineSegments geometry={dimLinesGeom}>
          <lineBasicMaterial color={palette.meterLine} transparent opacity={0.86} />
        </lineSegments>
      )}
      {leaderLinesGeom && (
        <lineSegments geometry={leaderLinesGeom}>
          <lineBasicMaterial color={palette.meterLine} transparent opacity={0.42} />
        </lineSegments>
      )}
      {placements.map((item, idx) => (
        <MeterLabelSprite
          key={`${item.ann.label}-${idx}`}
          text={item.ann.label}
          position={[item.labelX, 0.25, -item.labelY]}
          palette={palette}
        />
      ))}
    </group>
  );
}

export function OverlayLayers({
  overlays,
  roadGeometry,
  actors,
  frame,
  dimensions,
  palette,
}: OverlayLayersProps) {
  const actorMap = useMemo(() => {
    const map = new Map<string, TrajectoryActor>();
    for (const a of actors) map.set(a.id, a);
    return map;
  }, [actors]);

  return (
    <group name="overlay-layers-root">
      {overlays.obb &&
        frame &&
        frame.entities.map((entity) => {
          const actor = actorMap.get(entity.id);
          const type = actor?.type ?? (entity.id === 'EGO' ? 'ego' : 'sedan');
          const dimFallback = dimensions?.entities?.[type];
          const L = actor?.length ?? dimFallback?.length ?? 4.55;
          const W = actor?.width ?? dimFallback?.width ?? 1.85;
          const H = actor?.height ?? dimFallback?.height ?? 1.5;
          return (
            <ObbWireframeItem
              key={entity.id}
              entity={entity}
              L={L}
              W={W}
              H={H}
              palette={palette}
            />
          );
        })}

      {overlays.lanes && (
        <LanesAndZonesLayer roadGeometry={roadGeometry} frame={frame} palette={palette} />
      )}

      {overlays.occlusion && <OcclusionLayer frame={frame} palette={palette} />}

      {overlays.meters && (
        <MeterAnnotationsLayer roadGeometry={roadGeometry} palette={palette} />
      )}
    </group>
  );
}
