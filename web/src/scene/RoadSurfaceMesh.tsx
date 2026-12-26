import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type {
  ClimateProfile,
  CrosswalkSpec,
  Point2D,
  RoadGeometry,
  RoadMarking,
  ThemeMode,
} from '../types/tad';
import { physToThree } from './coords';
import { type ScenePalette } from './themePalette';
import { getRoadWeatherSurface } from './WeatherClimateRig';

export interface RoadSurfaceMeshProps {
  roadGeometry: RoadGeometry;
  palette: ScenePalette;
  climate: ClimateProfile;
  theme: ThemeMode;
  lowPower?: boolean;
}

/** Remove consecutive duplicate points and trailing closing duplicate */
function cleanRing(pts: Point2D[]): Point2D[] {
  if (!pts || pts.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
      out.push(p);
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
      out.pop();
    }
  }
  return out.length >= 3 ? out : [];
}

function buildShape(outer: Point2D[], holes?: Point2D[][]): THREE.Shape | null {
  const ring = cleanRing(outer);
  if (ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0], ring[i][1]);
  }
  shape.closePath();

  if (holes && holes.length > 0) {
    for (const rawHole of holes) {
      const holeRing = cleanRing(rawHole);
      if (holeRing.length < 3) continue;
      const holePath = new THREE.Path();
      holePath.moveTo(holeRing[0][0], holeRing[0][1]);
      for (let i = 1; i < holeRing.length; i++) {
        holePath.lineTo(holeRing[i][0], holeRing[i][1]);
      }
      holePath.closePath();
      shape.holes.push(holePath);
    }
  }
  return shape;
}

/** Build a flat ribbon BufferGeometry along 2D polylines using authoritative physToThree */
function buildPolylineRibbonGeometry(
  polylines: Point2D[][],
  width: number,
  elevation: number,
  dashed?: { dashLen: number; gapLen: number }
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;

  const pushQuad = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;

    const p0 = physToThree(ax + nx, ay + ny, elevation);
    const p1 = physToThree(ax - nx, ay - ny, elevation);
    const p2 = physToThree(bx + nx, by + ny, elevation);
    const p3 = physToThree(bx - nx, by - ny, elevation);

    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2]
    );
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  };

  for (const pts of polylines) {
    if (!pts || pts.length < 2) continue;
    if (!dashed) {
      for (let i = 0; i < pts.length - 1; i++) {
        pushQuad(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      }
    } else {
      const { dashLen, gapLen } = dashed;
      const period = dashLen + gapLen;
      const EPS = 1e-5;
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
        let localPos = 0;
        let guard = 0;
        while (localPos < segLen - EPS && ++guard < 4096) {
          const cyclePos = distAcc % period;
          const remaining = segLen - localPos;
          if (cyclePos < dashLen - EPS) {
            const rawStep = Math.min(dashLen - cyclePos, remaining);
            const step = Math.min(remaining, Math.max(rawStep, 1e-4));
            if (step > 0.05) {
              pushQuad(
                ax + ux * localPos,
                ay + uy * localPos,
                ax + ux * (localPos + step),
                ay + uy * (localPos + step)
              );
            }
            localPos += step;
            distAcc += step;
          } else {
            const gapRem = period - cyclePos;
            const rawStep = gapRem < EPS ? period : gapRem;
            const step = Math.min(remaining, Math.max(rawStep, 1e-4));
            localPos += step;
            distAcc += step;
          }
        }
      }
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

function buildClosedLoop(pts: Point2D[]): Point2D[] {
  const ring = cleanRing(pts);
  if (ring.length < 3) return [];
  return [...ring, ring[0]];
}

function CrosswalkMesh({
  spec,
  palette,
  roughness,
}: {
  spec: CrosswalkSpec;
  palette: ScenePalette;
  roughness: number;
}) {
  const stripeW = spec.stripe_width || 0.4;
  const stripeGap = spec.stripe_gap || 0.4;
  const pitch = stripeW + stripeGap;
  const count = Math.max(1, Math.floor((spec.width + stripeGap) / pitch));
  const totalSpan = count * stripeW + (count - 1) * stripeGap;

  const offsets = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < count; i++) {
      arr.push(-totalSpan * 0.5 + stripeW * 0.5 + i * pitch);
    }
    return arr;
  }, [count, totalSpan, stripeW, pitch]);

  const pos = physToThree(spec.x, spec.y, 0.006);

  return (
    <group position={pos} rotation={[0, spec.heading, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[spec.length + 0.25, spec.width + 0.2]} />
        <meshStandardMaterial
          color={palette.crosswalkBand}
          roughness={Math.max(0.28, roughness)}
          metalness={0.02}
        />
      </mesh>
      {offsets.map((zOff, idx) => (
        <mesh
          key={idx}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.004, zOff]}
          receiveShadow
        >
          <planeGeometry args={[spec.length, stripeW]} />
          <meshStandardMaterial
            color={palette.crosswalkStripe}
            roughness={Math.max(0.24, roughness * 0.9)}
            metalness={0.02}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Subtle reflective wet puddle patches visible during heavy_downpour */
function WetPuddlePatches({
  roadGeometry,
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const puddles = useMemo(() => {
    const lanes = roadGeometry.lanes ?? [];
    const list: { x: number; y: number; rx: number; rz: number; rot: number }[] = [];
    for (let i = 0; i < lanes.length && list.length < 10; i++) {
      const pts = lanes[i].centerline;
      if (!pts || pts.length < 2) continue;
      const mid = pts[Math.floor(pts.length * 0.5)];
      const q1 = pts[Math.floor(pts.length * 0.28)];
      const q3 = pts[Math.floor(pts.length * 0.72)];
      for (const [idx, p] of [q1, mid, q3].entries()) {
        if (list.length >= 10) break;
        const seed = Math.abs(Math.sin(p[0] * 1.7 + p[1] * 2.9 + idx));
        list.push({
          x: p[0] + (seed - 0.5) * 1.1,
          y: p[1] + ((seed * 3.7) % 1 - 0.5) * 0.8,
          rx: 1.5 + seed * 1.8,
          rz: 0.7 + seed * 0.85,
          rot: seed * Math.PI,
        });
      }
    }
    return list;
  }, [roadGeometry.lanes]);

  const puddleTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(255,255,255,0.65)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.28)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => puddleTex?.dispose(), [puddleTex]);

  return (
    <group name="wet-puddles">
      {puddles.map((p, idx) => {
        const [px, py, pz] = physToThree(p.x, p.y, 0.005);
        return (
          <mesh
            key={idx}
            position={[px, py, pz]}
            rotation={[-Math.PI / 2, 0, p.rot]}
          >
            <planeGeometry args={[p.rx * 2, p.rz * 2]} />
            <meshPhysicalMaterial
              color={theme === 'dark' ? '#1E273B' : '#9AA9BE'}
              alphaMap={puddleTex ?? undefined}
              transparent
              opacity={theme === 'dark' ? 0.55 : 0.44}
              roughness={0.05}
              metalness={0.35}
              clearcoat={0.95}
              clearcoatRoughness={0.06}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export function RoadSurfaceMesh({
  roadGeometry,
  palette,
  climate,
  theme,
  lowPower = false,
}: RoadSurfaceMeshProps) {
  const { bounds } = roadGeometry;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX, 20);
  const spanY = Math.max(bounds.maxY - bounds.minY, 20);
  const plinthW = spanX + 16;
  const plinthD = spanY + 14;

  const surface = useMemo(
    () => getRoadWeatherSurface(climate.weather, theme),
    [climate.weather, theme]
  );

  const asphaltColor = useMemo(() => {
    const dry = new THREE.Color(palette.asphalt);
    const wet = new THREE.Color(palette.asphaltWet);
    dry.lerp(wet, surface.wetBlend);
    return `#${dry.getHexString()}`;
  }, [palette.asphalt, palette.asphaltWet, surface.wetBlend]);

  // 5m monochrome architectural drafting cross-ticks
  const draftingTicksGeom = useMemo(() => {
    const pos: number[] = [];
    const minX = Math.floor((cx - plinthW * 0.48) / 5) * 5;
    const maxX = Math.ceil((cx + plinthW * 0.48) / 5) * 5;
    const minY = Math.floor((cy - plinthD * 0.48) / 5) * 5;
    const maxY = Math.ceil((cy + plinthD * 0.48) / 5) * 5;
    const halfTick = 0.22;
    const elev = -0.004;

    for (let x = minX; x <= maxX; x += 5) {
      for (let y = minY; y <= maxY; y += 5) {
        const a = physToThree(x - halfTick, y, elev);
        const b = physToThree(x + halfTick, y, elev);
        const c = physToThree(x, y - halfTick, elev);
        const d = physToThree(x, y + halfTick, elev);
        pos.push(...a, ...b, ...c, ...d);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [cx, cy, plinthW, plinthD]);

  const plinthBorderGeom = useMemo(() => {
    const hw = plinthW * 0.5;
    const hd = plinthD * 0.5;
    const y = -0.003;
    const c0 = physToThree(cx - hw, cy - hd, y);
    const c1 = physToThree(cx + hw, cy - hd, y);
    const c2 = physToThree(cx + hw, cy + hd, y);
    const c3 = physToThree(cx - hw, cy + hd, y);
    const pos = [...c0, ...c1, ...c1, ...c2, ...c2, ...c3, ...c3, ...c0];
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [cx, cy, plinthW, plinthD]);

  // 1. Drivable road polygon (with roundabout drivable_holes punched out)
  const drivableGeom = useMemo(() => {
    const shape = buildShape(roadGeometry.drivable_polygon, roadGeometry.drivable_holes);
    if (!shape) return null;
    const geom = new THREE.ShapeGeometry(shape, 16);
    geom.rotateX(-Math.PI / 2);
    return geom;
  }, [roadGeometry.drivable_polygon, roadGeometry.drivable_holes]);

  // 2. Curb perimeter ribbon
  const roadEdgeRibbon = useMemo(() => {
    const loops: Point2D[][] = [];
    const outerLoop = buildClosedLoop(roadGeometry.drivable_polygon);
    if (outerLoop.length > 0) loops.push(outerLoop);
    if (roadGeometry.drivable_holes) {
      for (const h of roadGeometry.drivable_holes) {
        const hl = buildClosedLoop(h);
        if (hl.length > 0) loops.push(hl);
      }
    }
    return buildPolylineRibbonGeometry(loops, 0.18, 0.009);
  }, [roadGeometry.drivable_polygon, roadGeometry.drivable_holes]);

  // 3. Pedestrian walkable raised sidewalk blocks
  const sidewalkGeoms = useMemo(() => {
    if (!roadGeometry.pedestrian_walkable) return [];
    const list: THREE.BufferGeometry[] = [];
    for (const poly of roadGeometry.pedestrian_walkable) {
      const shape = buildShape(poly);
      if (!shape) continue;
      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: 0.11,
        bevelEnabled: false,
        curveSegments: 8,
      });
      geom.rotateX(-Math.PI / 2);
      list.push(geom);
    }
    return list;
  }, [roadGeometry.pedestrian_walkable]);

  // 4. Batched road markings by kind
  const markingGeoms = useMemo(() => {
    const grouped: Record<RoadMarking['kind'], Point2D[][]> = {
      solid: [],
      dashed: [],
      stop_line: [],
      curb: [],
      red_line: [],
      gore_hatch: [],
    };
    for (const m of roadGeometry.markings ?? []) {
      if (m.points && m.points.length >= 2 && grouped[m.kind]) {
        grouped[m.kind].push(m.points);
      }
    }
    return {
      solid: buildPolylineRibbonGeometry(grouped.solid, 0.12, 0.011),
      dashed: buildPolylineRibbonGeometry(grouped.dashed, 0.1, 0.011, {
        dashLen: 2.0,
        gapLen: 2.0,
      }),
      stop_line: buildPolylineRibbonGeometry(grouped.stop_line, 0.32, 0.013),
      curb: buildPolylineRibbonGeometry(grouped.curb, 0.15, 0.012),
      red_line: buildPolylineRibbonGeometry(grouped.red_line, 0.1, 0.013),
      gore_hatch: buildPolylineRibbonGeometry(grouped.gore_hatch, 0.15, 0.014),
    };
  }, [roadGeometry.markings]);

  useEffect(() => () => drivableGeom?.dispose(), [drivableGeom]);
  useEffect(() => () => roadEdgeRibbon?.dispose(), [roadEdgeRibbon]);
  useEffect(() => () => sidewalkGeoms.forEach((g) => g.dispose()), [sidewalkGeoms]);
  useEffect(() => () => Object.values(markingGeoms).forEach((g) => g?.dispose()), [markingGeoms]);
  useEffect(() => () => draftingTicksGeom.dispose(), [draftingTicksGeom]);
  useEffect(() => () => plinthBorderGeom.dispose(), [plinthBorderGeom]);

  const groundPos = physToThree(cx, cy, -0.06);
  const plinthPos = physToThree(cx, cy, -0.032);

  return (
    <group name="road-surface-root">
      {/* Expansive matte architectural ground surround plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={groundPos} receiveShadow>
        <planeGeometry args={[spanX + 260, spanY + 260]} />
        <meshStandardMaterial color={palette.ground} roughness={0.97} metalness={0} />
      </mesh>

      {/* Architectural scale-model presentation plinth/mat */}
      <mesh position={plinthPos} receiveShadow>
        <boxGeometry args={[plinthW, 0.054, plinthD]} />
        <meshStandardMaterial color={palette.plinth} roughness={0.93} metalness={0} />
      </mesh>
      <lineSegments geometry={plinthBorderGeom}>
        <lineBasicMaterial color={palette.plinthBorder} transparent opacity={0.7} />
      </lineSegments>
      <lineSegments geometry={draftingTicksGeom}>
        <lineBasicMaterial color={palette.draftingTick} transparent opacity={0.055} />
      </lineSegments>

      {/* Main metric drivable asphalt surface — weather-reactive roughness & clearcoat */}
      {drivableGeom && (
        <mesh geometry={drivableGeom} position={[0, 0, 0]} receiveShadow>
          {lowPower ? (
            <meshStandardMaterial
              color={asphaltColor}
              roughness={surface.roughness}
              metalness={surface.metalness}
            />
          ) : (
            <meshPhysicalMaterial
              color={asphaltColor}
              roughness={surface.roughness}
              metalness={surface.metalness}
              clearcoat={surface.clearcoat}
              clearcoatRoughness={surface.clearcoatRoughness}
              reflectivity={surface.hasPuddles ? 0.85 : 0.45}
            />
          )}
        </mesh>
      )}

      {/* Wet puddle reflective patches in heavy_downpour */}
      {surface.hasPuddles && <WetPuddlePatches roadGeometry={roadGeometry} theme={theme} />}

      {/* Curb perimeter ribbon */}
      {roadEdgeRibbon && (
        <mesh geometry={roadEdgeRibbon} receiveShadow>
          <meshStandardMaterial color={palette.curb} roughness={0.86} metalness={0} />
        </mesh>
      )}

      {/* Raised pedestrian sidewalks */}
      {sidewalkGeoms.map((geom, idx) => (
        <mesh key={idx} geometry={geom} position={[0, -0.01, 0]} receiveShadow castShadow>
          <meshStandardMaterial
            color={palette.sidewalk}
            roughness={Math.max(0.45, surface.roughness)}
            metalness={0}
          />
        </mesh>
      ))}

      {/* Zebra crosswalks */}
      {(roadGeometry.crosswalks ?? []).map((cw, idx) => (
        <CrosswalkMesh
          key={idx}
          spec={cw}
          palette={palette}
          roughness={surface.roughness}
        />
      ))}

      {/* Crisp metric ribbon markings */}
      {markingGeoms.curb && (
        <mesh geometry={markingGeoms.curb}>
          <meshStandardMaterial color={palette.curb} roughness={0.85} />
        </mesh>
      )}
      {markingGeoms.dashed && (
        <mesh geometry={markingGeoms.dashed}>
          <meshStandardMaterial color={palette.markingSecondary} roughness={Math.max(0.35, surface.roughness)} />
        </mesh>
      )}
      {markingGeoms.solid && (
        <mesh geometry={markingGeoms.solid}>
          <meshStandardMaterial color={palette.markingPrimary} roughness={Math.max(0.35, surface.roughness)} />
        </mesh>
      )}
      {markingGeoms.stop_line && (
        <mesh geometry={markingGeoms.stop_line}>
          <meshStandardMaterial color={palette.markingPrimary} roughness={Math.max(0.32, surface.roughness)} />
        </mesh>
      )}
      {markingGeoms.red_line && (
        <mesh geometry={markingGeoms.red_line}>
          <meshStandardMaterial color={palette.redLine} roughness={0.75} transparent opacity={0.85} />
        </mesh>
      )}
      {markingGeoms.gore_hatch && (
        <mesh geometry={markingGeoms.gore_hatch}>
          <meshStandardMaterial color={palette.alert} transparent opacity={0.76} roughness={0.78} />
        </mesh>
      )}
    </group>
  );
}
