import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type {
  CrosswalkSpec,
  Point2D,
  RoadGeometry,
  RoadMarking,
  StaticProp,
} from '../types/tad';
import { hashId, type ScenePalette } from './themePalette';

interface RoadGeometryMeshProps {
  roadGeometry: RoadGeometry;
  palette: ScenePalette;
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

/** Build a flat ribbon BufferGeometry along a 2D polyline in world (x, y) -> Three (x, elev, -y) */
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

    const base = positions.length / 3;
    // Four corners in Three.js coords (x, elev, -y)
    positions.push(
      ax + nx, elevation, -(ay + ny),
      ax - nx, elevation, -(ay - ny),
      bx + nx, elevation, -(by + ny),
      bx - nx, elevation, -(by - ny)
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
        while (localPos < segLen) {
          const cyclePos = distAcc % period;
          if (cyclePos < dashLen) {
            const step = Math.min(dashLen - cyclePos, segLen - localPos);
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
            const step = Math.min(period - cyclePos, segLen - localPos);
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
}: {
  spec: CrosswalkSpec;
  palette: ScenePalette;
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

  return (
    <group position={[spec.x, 0.006, -spec.y]} rotation={[0, spec.heading, 0]}>
      {/* Subtle architectural crossing band backing so white zebra stripes stay crisp in Light mode */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[spec.length + 0.25, spec.width + 0.2]} />
        <meshStandardMaterial
          color={palette.crosswalkBand}
          roughness={0.95}
          metalness={0}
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
            roughness={0.85}
            metalness={0}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Architectural Taiwan market stall with frame, timber counter & muted cargo blocks */
function StallProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const L = prop.length ?? 2.5;
  const W = prop.width ?? 1.4;
  const H = prop.height ?? 1.1;
  const variant = hashId(prop.id) % 3;

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      {/* Grounded shadow pad */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[L + 0.16, W + 0.16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      {/* Steel lower frame skirt */}
      <mesh position={[0, H * 0.42, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.94, H * 0.84, W * 0.9]} />
        <meshStandardMaterial color={palette.stallFrame} roughness={0.82} metalness={0.15} />
      </mesh>
      {/* Timber/steel overhanging counter top */}
      <mesh position={[0, H * 0.88, 0]} castShadow receiveShadow>
        <boxGeometry args={[L, 0.09, W]} />
        <meshStandardMaterial color={palette.stallCounter} roughness={0.75} metalness={0.05} />
      </mesh>
      {/* Muted architectural cargo/produce crates on counter */}
      <mesh position={[-L * 0.24, H * 0.88 + 0.14, -W * 0.08]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.34, 0.22, W * 0.56]} />
        <meshStandardMaterial color={palette.stallCargoA} roughness={0.88} />
      </mesh>
      <mesh position={[L * 0.18, H * 0.88 + 0.12, W * 0.06]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.3, 0.18, W * 0.48]} />
        <meshStandardMaterial color={palette.stallCargoB} roughness={0.88} />
      </mesh>
      {variant !== 0 && (
        <mesh position={[L * 0.26, H * 0.88 + 0.27, -W * 0.16]} castShadow receiveShadow>
          <boxGeometry args={[L * 0.18, 0.15, W * 0.3]} />
          <meshStandardMaterial color={palette.stallCargoA} roughness={0.85} />
        </mesh>
      )}
    </group>
  );
}

/** Octagonal two-tone architectural Taiwan street umbrella with radial ribs & grounded shadow disc */
function UmbrellaProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const R = prop.radius ?? 1.2;
  const H = prop.height ?? 2.45;
  const canopyDrop = 0.34;
  const rimY = H - canopyDrop;

  const pairIdx = useMemo(() => {
    if (prop.color_variant) {
      const n = Number.parseInt(prop.color_variant.replace(/\D/g, ''), 10);
      if (!Number.isNaN(n)) return Math.abs(n) % palette.umbrellaPairs.length;
    }
    return hashId(prop.id) % palette.umbrellaPairs.length;
  }, [prop.id, prop.color_variant, palette.umbrellaPairs.length]);

  const [colorA, colorB] = palette.umbrellaPairs[pairIdx];

  const { panelsA, panelsB, ribs } = useMemo(() => {
    const posA: number[] = [];
    const posB: number[] = [];
    const ribPos: number[] = [];
    const segs = 8;

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const x0 = Math.cos(a0) * R;
      const z0 = Math.sin(a0) * R;
      const x1 = Math.cos(a1) * R;
      const z1 = Math.sin(a1) * R;

      const target = i % 2 === 0 ? posA : posB;
      // Top-facing triangle (apex -> edge1 -> edge0 for +Y normal)
      target.push(0, H, 0, x1, rimY, z1, x0, rimY, z0);

      // Radial rib line slightly proud of canopy seam
      ribPos.push(0, H + 0.008, 0, x0, rimY + 0.008, z0);
      // Outer octagonal rim edge
      ribPos.push(x0, rimY + 0.005, z0, x1, rimY + 0.005, z1);
    }

    const gA = new THREE.BufferGeometry();
    gA.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
    gA.computeVertexNormals();

    const gB = new THREE.BufferGeometry();
    gB.setAttribute('position', new THREE.Float32BufferAttribute(posB, 3));
    gB.computeVertexNormals();

    const gRibs = new THREE.BufferGeometry();
    gRibs.setAttribute('position', new THREE.Float32BufferAttribute(ribPos, 3));

    return { panelsA: gA, panelsB: gB, ribs: gRibs };
  }, [R, H, rimY]);

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      {/* Grounded soft ambient shadow disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
        <circleGeometry args={[R * 0.94, 16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      {/* Weighted steel base plate */}
      <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.22, 0.25, 0.05, 12]} />
        <meshStandardMaterial color={palette.umbrellaPole} roughness={0.75} metalness={0.3} />
      </mesh>
      {/* Slender 0.05m radius center pole */}
      <mesh position={[0, (H - 0.12) * 0.5, 0]} castShadow>
        <cylinderGeometry args={[0.048, 0.048, H - 0.12, 10]} />
        <meshStandardMaterial color={palette.umbrellaPole} roughness={0.65} metalness={0.35} />
      </mesh>
      {/* Octagonal two-tone canopy panels */}
      <mesh geometry={panelsA} castShadow receiveShadow>
        <meshStandardMaterial
          color={colorA}
          roughness={0.86}
          metalness={0.02}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={panelsB} castShadow receiveShadow>
        <meshStandardMaterial
          color={colorB}
          roughness={0.86}
          metalness={0.02}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Crisp radial ribs */}
      <lineSegments geometry={ribs}>
        <lineBasicMaterial color={palette.umbrellaPole} transparent opacity={0.55} />
      </lineSegments>
      {/* Small finial cap */}
      <mesh position={[0, H + 0.03, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.06, 0.06, 8]} />
        <meshStandardMaterial color={palette.umbrellaPole} roughness={0.6} metalness={0.3} />
      </mesh>
    </group>
  );
}

/** Tapered Taiwan traffic cone with crisp white reflective collar */
function ConeProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const baseW = prop.width ?? 0.38;
  const H = prop.height ?? 0.7;

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      {/* Square weighted base */}
      <mesh position={[0, 0.028, 0]} castShadow receiveShadow>
        <boxGeometry args={[baseW, 0.055, baseW]} />
        <meshStandardMaterial color={palette.coneBase} roughness={0.9} />
      </mesh>
      {/* Tapered matte terracotta-orange body */}
      <mesh position={[0, 0.05 + (H - 0.05) * 0.5, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.042, baseW * 0.37, H - 0.05, 14]} />
        <meshStandardMaterial color={palette.coneBody} roughness={0.72} metalness={0.05} />
      </mesh>
      {/* Reflective white collar band */}
      <mesh position={[0, H * 0.62, 0]} castShadow>
        <cylinderGeometry args={[0.072, 0.098, H * 0.22, 14]} />
        <meshStandardMaterial color={palette.coneCollar} roughness={0.45} metalness={0.1} />
      </mesh>
    </group>
  );
}

/** Parked static sedan prop */
function ParkedSedanProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const L = prop.length ?? 4.55;
  const W = prop.width ?? 1.85;
  const H = prop.height ?? 1.5;
  const bodyColor = palette.sedanBodies[hashId(prop.id) % palette.sedanBodies.length];

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <planeGeometry args={[L + 0.14, W + 0.14]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.16} depthWrite={false} />
      </mesh>
      {/* Lower body */}
      <mesh position={[0, H * 0.34, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.98, H * 0.44, W * 0.94]} />
        <meshStandardMaterial color={bodyColor} roughness={0.62} metalness={0.15} />
      </mesh>
      {/* Cabin greenhouse */}
      <mesh position={[-L * 0.05, H * 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.52, H * 0.38, W * 0.8]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.3} metalness={0.25} />
      </mesh>
      {/* Roof cap */}
      <mesh position={[-L * 0.05, H * 0.93, 0]} castShadow>
        <boxGeometry args={[L * 0.44, 0.06, W * 0.74]} />
        <meshStandardMaterial color={bodyColor} roughness={0.58} metalness={0.15} />
      </mesh>
      {/* 4 wheels */}
      {[
        [L * 0.3, -W * 0.46],
        [L * 0.3, W * 0.46],
        [-L * 0.3, -W * 0.46],
        [-L * 0.3, W * 0.46],
      ].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.31, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.31, 0.31, 0.2, 14]} />
          <meshStandardMaterial color={palette.tire} roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}

/** Static 3.5T Taiwan utility work truck (e.g., S24/S25/S36 workzone) */
function StaticWorkTruckProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const L = prop.length ?? 5.1;
  const W = prop.width ?? 1.9;
  const H = prop.height ?? 2.2;

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <planeGeometry args={[L + 0.18, W + 0.18]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {/* Chassis frame */}
      <mesh position={[0, 0.46, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.96, 0.24, W * 0.86]} />
        <meshStandardMaterial color={palette.tire} roughness={0.88} />
      </mesh>
      {/* Forward flat-nose cab (+X front) */}
      <mesh position={[L * 0.31, H * 0.56, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.34, H * 0.72, W * 0.94]} />
        <meshStandardMaterial color={palette.workTruckCab} roughness={0.58} metalness={0.18} />
      </mesh>
      {/* Cab windshield */}
      <mesh position={[L * 0.485, H * 0.67, 0]}>
        <boxGeometry args={[0.04, H * 0.34, W * 0.84]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.28} metalness={0.25} />
      </mesh>
      {/* Roof caution bar (muted amber, zero bloom) */}
      <mesh position={[L * 0.33, H * 0.95, 0]} castShadow>
        <boxGeometry args={[0.26, 0.12, W * 0.58]} />
        <meshStandardMaterial
          color={palette.ehmi}
          emissive={palette.ehmi}
          emissiveIntensity={0.35}
          roughness={0.4}
        />
      </mesh>
      {/* Rear flatbed deck + side gates */}
      <mesh position={[-L * 0.17, 0.74, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.62, 0.34, W * 0.96]} />
        <meshStandardMaterial color={palette.workTruckBed} roughness={0.8} metalness={0.12} />
      </mesh>
      {/* Workzone cargo crates */}
      <mesh position={[-L * 0.08, 1.24, -W * 0.14]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.24, 0.66, W * 0.52]} />
        <meshStandardMaterial color={palette.workTruckCargo} roughness={0.85} />
      </mesh>
      <mesh position={[-L * 0.34, 1.14, W * 0.12]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.18, 0.48, W * 0.48]} />
        <meshStandardMaterial color={palette.stallCargoB} roughness={0.85} />
      </mesh>
      {/* 4 wheels */}
      {[
        [L * 0.3, -W * 0.46],
        [L * 0.3, W * 0.46],
        [-L * 0.28, -W * 0.46],
        [-L * 0.28, W * 0.46],
      ].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.36, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.36, 0.36, 0.24, 14]} />
          <meshStandardMaterial color={palette.tire} roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}

/** Landscaped minimalist architectural island (e.g., S13 roundabout center island) */
function IslandProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const radius = prop.radius;
  const L = prop.length ?? 4.0;
  const W = prop.width ?? 2.0;

  if (radius && radius > 0) {
    return (
      <group position={[prop.x, 0, -prop.y]}>
        {/* Outer raised stone curb */}
        <mesh position={[0, 0.09, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[radius, radius + 0.08, 0.18, 48]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.88} />
        </mesh>
        {/* Minimalist muted turf / dry-garden platter */}
        <mesh position={[0, 0.185, 0]} receiveShadow>
          <cylinderGeometry args={[radius - 0.35, radius - 0.35, 0.06, 48]} />
          <meshStandardMaterial color={palette.islandFill} roughness={0.95} />
        </mesh>
        {/* Subtle concentric architectural stone ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.22, 0]}>
          <ringGeometry args={[radius * 0.56, radius * 0.61, 48]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.88} />
        </mesh>
        {/* Center sculptural monolith / plinth */}
        <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[radius * 0.16, radius * 0.19, 0.62, 24]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.82} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[prop.x, 0, -prop.y]} rotation={[0, prop.heading, 0]}>
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[L, 0.16, W]} />
        <meshStandardMaterial color={palette.islandCurb} roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.175, 0]} receiveShadow>
        <boxGeometry args={[Math.max(0.4, L - 0.35), 0.04, Math.max(0.4, W - 0.35)]} />
        <meshStandardMaterial color={palette.islandFill} roughness={0.95} />
      </mesh>
    </group>
  );
}

export function RoadGeometryMesh({ roadGeometry, palette }: RoadGeometryMeshProps) {
  const { bounds } = roadGeometry;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX, 20);
  const spanY = Math.max(bounds.maxY - bounds.minY, 20);
  const plinthW = spanX + 16;
  const plinthD = spanY + 14;

  // Architectural 5m monochrome drafting cross-ticks on the presentation plinth (NO sci-fi grid)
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
        pos.push(
          x - halfTick, elev, -y, x + halfTick, elev, -y,
          x, elev, -(y - halfTick), x, elev, -(y + halfTick)
        );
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
    const x0 = cx - hw;
    const x1 = cx + hw;
    const z0 = -cy - hd;
    const z1 = -cy + hd;
    const pos = [
      x0, y, z0, x1, y, z0,
      x1, y, z0, x1, y, z1,
      x1, y, z1, x0, y, z1,
      x0, y, z1, x0, y, z0,
    ];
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

  // 2. Subtle road edge curb perimeter ribbon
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

  // 4. Batched road markings by kind into crisp flat metric ribbons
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
      solid: buildPolylineRibbonGeometry(grouped.solid, 0.13, 0.011),
      dashed: buildPolylineRibbonGeometry(grouped.dashed, 0.11, 0.011, {
        dashLen: 2.0,
        gapLen: 2.0,
      }),
      stop_line: buildPolylineRibbonGeometry(grouped.stop_line, 0.34, 0.013),
      curb: buildPolylineRibbonGeometry(grouped.curb, 0.16, 0.012),
      red_line: buildPolylineRibbonGeometry(grouped.red_line, 0.14, 0.014),
      gore_hatch: buildPolylineRibbonGeometry(grouped.gore_hatch, 0.16, 0.015),
    };
  }, [roadGeometry.markings]);

  useEffect(() => {
    return () => {
      drivableGeom?.dispose();
    };
  }, [drivableGeom]);

  useEffect(() => {
    return () => {
      roadEdgeRibbon?.dispose();
    };
  }, [roadEdgeRibbon]);

  useEffect(() => {
    return () => {
      sidewalkGeoms.forEach((g) => g.dispose());
    };
  }, [sidewalkGeoms]);

  useEffect(() => {
    return () => {
      Object.values(markingGeoms).forEach((g) => g?.dispose());
    };
  }, [markingGeoms]);

  useEffect(() => {
    return () => {
      draftingTicksGeom.dispose();
    };
  }, [draftingTicksGeom]);

  useEffect(() => {
    return () => {
      plinthBorderGeom.dispose();
    };
  }, [plinthBorderGeom]);

  return (
    <group name="road-geometry-root">
      {/* Expansive matte architectural ground surround plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[cx, -0.06, -cy]}
        receiveShadow
      >
        <planeGeometry args={[spanX + 240, spanY + 240]} />
        <meshStandardMaterial color={palette.ground} roughness={0.97} metalness={0} />
      </mesh>

      {/* Architectural scale-model presentation plinth/mat under the road corridor */}
      <mesh position={[cx, -0.032, -cy]} receiveShadow>
        <boxGeometry args={[plinthW, 0.054, plinthD]} />
        <meshStandardMaterial color={palette.plinth} roughness={0.94} metalness={0} />
      </mesh>
      <lineSegments geometry={plinthBorderGeom}>
        <lineBasicMaterial color={palette.plinthBorder} transparent opacity={0.7} />
      </lineSegments>
      {/* Ultra-faint 5m monochrome architectural drafting cross-ticks */}
      <lineSegments geometry={draftingTicksGeom}>
        <lineBasicMaterial color={palette.draftingTick} transparent opacity={0.055} />
      </lineSegments>

      {/* Main metric drivable asphalt surface */}
      {drivableGeom && (
        <mesh geometry={drivableGeom} position={[0, 0, 0]} receiveShadow>
          <meshStandardMaterial color={palette.asphalt} roughness={0.92} metalness={0.02} />
        </mesh>
      )}

      {/* Subtle architectural curb edge ribbon around drivable perimeter */}
      {roadEdgeRibbon && (
        <mesh geometry={roadEdgeRibbon} receiveShadow>
          <meshStandardMaterial color={palette.curb} roughness={0.88} metalness={0} />
        </mesh>
      )}

      {/* Raised pedestrian walkable sidewalks */}
      {sidewalkGeoms.map((geom, idx) => (
        <mesh key={idx} geometry={geom} position={[0, -0.01, 0]} receiveShadow castShadow>
          <meshStandardMaterial color={palette.sidewalk} roughness={0.92} metalness={0} />
        </mesh>
      ))}

      {/* Zebra crosswalks (0.40m metric stripes) */}
      {(roadGeometry.crosswalks ?? []).map((cw, idx) => (
        <CrosswalkMesh key={idx} spec={cw} palette={palette} />
      ))}

      {/* Crisp metric ribbon markings */}
      {markingGeoms.curb && (
        <mesh geometry={markingGeoms.curb}>
          <meshStandardMaterial color={palette.curb} roughness={0.86} />
        </mesh>
      )}
      {markingGeoms.dashed && (
        <mesh geometry={markingGeoms.dashed}>
          <meshStandardMaterial color={palette.markingSecondary} roughness={0.85} />
        </mesh>
      )}
      {markingGeoms.solid && (
        <mesh geometry={markingGeoms.solid}>
          <meshStandardMaterial color={palette.markingPrimary} roughness={0.82} />
        </mesh>
      )}
      {markingGeoms.stop_line && (
        <mesh geometry={markingGeoms.stop_line}>
          <meshStandardMaterial color={palette.markingPrimary} roughness={0.8} />
        </mesh>
      )}
      {markingGeoms.red_line && (
        <mesh geometry={markingGeoms.red_line}>
          <meshStandardMaterial color={palette.redLine} roughness={0.78} />
        </mesh>
      )}
      {markingGeoms.gore_hatch && (
        <mesh geometry={markingGeoms.gore_hatch}>
          <meshStandardMaterial
            color={palette.alert}
            transparent
            opacity={0.78}
            roughness={0.8}
          />
        </mesh>
      )}

      {/* Static props: stalls, octagonal umbrellas, cones, parked sedans, work trucks, islands */}
      {(roadGeometry.static_props ?? []).map((prop) => {
        switch (prop.type) {
          case 'stall':
            return <StallProp key={prop.id} prop={prop} palette={palette} />;
          case 'umbrella':
            return <UmbrellaProp key={prop.id} prop={prop} palette={palette} />;
          case 'cone':
            return <ConeProp key={prop.id} prop={prop} palette={palette} />;
          case 'sedan':
            return <ParkedSedanProp key={prop.id} prop={prop} palette={palette} />;
          case 'work_truck':
            return <StaticWorkTruckProp key={prop.id} prop={prop} palette={palette} />;
          case 'island':
            return <IslandProp key={prop.id} prop={prop} palette={palette} />;
          default:
            return null;
        }
      })}
    </group>
  );
}
