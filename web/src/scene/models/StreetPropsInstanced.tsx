import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  StaticProp,
  StaticPropType,
} from '../../types/tad';
import { physToThree } from '../coords';
import { getMetricDim, hashId, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { getSoftShadowTexture } from './VehicleModels';

export interface StreetPropsInstancedProps {
  props: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
}

/** Compose an instanced transform at physics (x,y) + heading + local offset + scale */
function composePropMatrix(
  target: THREE.Matrix4,
  prop: StaticProp,
  localPos: [number, number, number],
  scale: [number, number, number],
  localRotEuler?: [number, number, number]
) {
  const [wx, , wz] = physToThree(prop.x, prop.y, 0);
  const cos = Math.cos(prop.heading);
  const sin = Math.sin(prop.heading);
  // Rotate local (lx, ly, lz) by heading around +Y (Three.js rotation.y = heading)
  const rx = localPos[0] * cos + localPos[2] * sin;
  const rz = -localPos[0] * sin + localPos[2] * cos;

  const pos = new THREE.Vector3(wx + rx, localPos[1], wz + rz);
  const qParent = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    prop.heading
  );
  if (localRotEuler) {
    const qLocal = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(localRotEuler[0], localRotEuler[1], localRotEuler[2])
    );
    qParent.multiply(qLocal);
  }
  target.compose(pos, qParent, new THREE.Vector3(scale[0], scale[1], scale[2]));
}

/** Build octagonal alternating half-canopy geometry (4 panels of an 8-panel umbrella) with unit radius=1, height=1 */
function createHalfOctagonCanopyGeom(parity: 0 | 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const segs = 8;
  const apexY = 1.0;
  const rimY = 0.86;
  for (let i = 0; i < segs; i++) {
    if (i % 2 !== parity) continue;
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = Math.cos(a0);
    const z0 = Math.sin(a0);
    const x1 = Math.cos(a1);
    const z1 = Math.sin(a1);
    pos.push(0, apexY, 0, x1, rimY, z1, x0, rimY, z0);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.computeVertexNormals();
  return geom;
}

/** Build unit New Jersey concrete barrier profile extruded along X (length=1, width=1, height=1) */
function createJerseyBarrierGeom(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  // Cross section in (z, y) extruded along X
  s.moveTo(-0.5, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0.46, 0.2);
  s.lineTo(0.24, 0.42);
  s.lineTo(0.17, 1.0);
  s.lineTo(-0.17, 1.0);
  s.lineTo(-0.24, 0.42);
  s.lineTo(-0.46, 0.2);
  s.closePath();
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  geom.translate(0, 0, -0.5);
  // Extrude is along Z; rotate so length aligns with local +X and width aligns with local Z
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/** Instanced batch for Taiwan market stalls */
function StallsInstanced({
  items,
  dimensions,
  palette,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
}) {
  const count = items.length;
  const frameRef = useRef<THREE.InstancedMesh>(null);
  const counterRef = useRef<THREE.InstancedMesh>(null);
  const crateARef = useRef<THREE.InstancedMesh>(null);
  const crateBRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    const def = getMetricDim(dimensions, 'stall', { length: 2.5, width: 1.4, height: 1.1 });
    items.forEach((p, i) => {
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, H * 0.42, 0], [L * 0.94, H * 0.84, W * 0.9]);
      frameRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, H * 0.88, 0], [L, 0.09, W]);
      counterRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [-L * 0.23, H * 0.88 + 0.14, -W * 0.08], [L * 0.34, 0.22, W * 0.56]);
      crateARef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [L * 0.18, H * 0.88 + 0.12, W * 0.08], [L * 0.3, 0.18, W * 0.48]);
      crateBRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, 0.009, 0], [L * 1.12, W * 1.14, 1], [-Math.PI / 2, 0, 0]);
      shadowRef.current?.setMatrixAt(i, m);
    });
    [frameRef, counterRef, crateARef, crateBRef, shadowRef].forEach((r) => {
      if (r.current) r.current.instanceMatrix.needsUpdate = true;
    });
  }, [items, count, dimensions]);

  if (count === 0) return null;
  return (
    <group name="stalls-instanced">
      <instancedMesh ref={shadowRef} args={[undefined, undefined, count]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadowTex ?? undefined} color="#000000" transparent opacity={0.34} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={frameRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.stallFrame} roughness={0.82} metalness={0.18} />
      </instancedMesh>
      <instancedMesh ref={counterRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.stallCounter} roughness={0.74} metalness={0.05} />
      </instancedMesh>
      <instancedMesh ref={crateARef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.stallCargoA} roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={crateBRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.stallCargoB} roughness={0.88} />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for Taiwan night-market lantern canopies */
function NightStallsInstanced({
  items,
  dimensions,
  palette,
  lit,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  lit: boolean;
}) {
  const count = items.length;
  const counterRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const polesRef = useRef<THREE.InstancedMesh>(null);
  const lanternsRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    const def = getMetricDim(dimensions, 'night_stall', { length: 2.6, width: 1.45, height: 2.35 });
    items.forEach((p, i) => {
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, 0.52, 0], [L * 0.94, 0.96, W * 0.9]);
      counterRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, H - 0.1, 0], [L * 1.04, 0.12, W * 1.08]);
      roofRef.current?.setMatrixAt(i, m);

      // 4 corner poles per stall
      const corners: [number, number][] = [
        [-L * 0.45, -W * 0.42],
        [L * 0.45, -W * 0.42],
        [-L * 0.45, W * 0.42],
        [L * 0.45, W * 0.42],
      ];
      corners.forEach(([cx, cz], ci) => {
        composePropMatrix(m, p, [cx, H * 0.5, cz], [0.055, H, 0.055]);
        polesRef.current?.setMatrixAt(i * 4 + ci, m);
      });

      // 2 warm hanging lanterns per stall
      [-L * 0.25, L * 0.25].forEach((lx, li) => {
        composePropMatrix(m, p, [lx, H - 0.36, 0], [0.16, 0.22, 0.16]);
        lanternsRef.current?.setMatrixAt(i * 2 + li, m);
      });
    });
    [counterRef, roofRef, polesRef, lanternsRef].forEach((r) => {
      if (r.current) r.current.instanceMatrix.needsUpdate = true;
    });
  }, [items, count, dimensions]);

  if (count === 0) return null;
  return (
    <group name="night-stalls-instanced">
      <instancedMesh ref={counterRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.stallCounter} roughness={0.78} />
      </instancedMesh>
      <instancedMesh ref={roofRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.nightStallCanopy} roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={polesRef} args={[undefined, undefined, count * 4]} castShadow>
        <cylinderGeometry args={[0.5, 0.5, 1, 8]} />
        <meshStandardMaterial color={palette.stallFrame} roughness={0.65} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={lanternsRef} args={[undefined, undefined, count * 2]}>
        <sphereGeometry args={[0.5, 10, 8]} />
        <meshStandardMaterial
          color={palette.lanternGlow}
          emissive={palette.lanternGlow}
          emissiveIntensity={lit ? 1.55 : 0.45}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for octagonal two-tone Taiwan street umbrellas (2.4m dia / 2.45m high) */
function UmbrellasInstanced({
  items,
  dimensions,
  palette,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
}) {
  const count = items.length;
  const baseRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const canopyARef = useRef<THREE.InstancedMesh>(null);
  const canopyBRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);

  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  const geomA = useMemo(() => createHalfOctagonCanopyGeom(0), []);
  const geomB = useMemo(() => createHalfOctagonCanopyGeom(1), []);
  useEffect(() => () => { geomA.dispose(); geomB.dispose(); }, [geomA, geomB]);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    const def = getMetricDim(dimensions, 'umbrella', {
      length: 2.4,
      width: 2.4,
      height: 2.45,
      radius: 1.2,
      pole_radius: 0.05,
    });

    items.forEach((p, i) => {
      const R = p.radius ?? def.radius;
      const H = p.height ?? def.height;
      const poleR = def.pole_radius;

      composePropMatrix(m, p, [0, 0.025, 0], [0.24, 0.05, 0.24]);
      baseRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, (H - 0.1) * 0.5, 0], [poleR, H - 0.1, poleR]);
      poleRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, 0, 0], [R, H, R]);
      canopyARef.current?.setMatrixAt(i, m);
      canopyBRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, 0.008, 0], [R * 2.05, R * 2.05, 1], [-Math.PI / 2, 0, 0]);
      shadowRef.current?.setMatrixAt(i, m);

      let pairIdx = hashId(p.id) % palette.umbrellaPairs.length;
      if (p.color_variant) {
        const parsed = Number.parseInt(p.color_variant.replace(/\D/g, ''), 10);
        if (!Number.isNaN(parsed)) pairIdx = Math.abs(parsed) % palette.umbrellaPairs.length;
      }
      const [cA, cB] = palette.umbrellaPairs[pairIdx];
      canopyARef.current?.setColorAt(i, col.set(cA));
      canopyBRef.current?.setColorAt(i, col.set(cB));
    });

    [baseRef, poleRef, canopyARef, canopyBRef, shadowRef].forEach((r) => {
      if (r.current) r.current.instanceMatrix.needsUpdate = true;
    });
    if (canopyARef.current?.instanceColor) canopyARef.current.instanceColor.needsUpdate = true;
    if (canopyBRef.current?.instanceColor) canopyBRef.current.instanceColor.needsUpdate = true;
  }, [items, count, dimensions, palette.umbrellaPairs]);

  if (count === 0) return null;
  return (
    <group name="umbrellas-instanced">
      <instancedMesh ref={shadowRef} args={[undefined, undefined, count]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadowTex ?? undefined} color="#000000" transparent opacity={0.34} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={baseRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <cylinderGeometry args={[0.9, 1.0, 1, 12]} />
        <meshStandardMaterial color={palette.umbrellaPole} roughness={0.75} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={poleRef} args={[undefined, undefined, count]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 10]} />
        <meshStandardMaterial color={palette.umbrellaPole} roughness={0.62} metalness={0.38} />
      </instancedMesh>
      <instancedMesh ref={canopyARef} args={[geomA, undefined, count]} castShadow receiveShadow>
        <meshStandardMaterial color="#FFFFFF" roughness={0.84} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={canopyBRef} args={[geomB, undefined, count]} castShadow receiveShadow>
        <meshStandardMaterial color="#FFFFFF" roughness={0.84} side={THREE.DoubleSide} />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for Taiwan traffic cones */
function ConesInstanced({
  items,
  dimensions,
  palette,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
}) {
  const count = items.length;
  const baseRef = useRef<THREE.InstancedMesh>(null);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const collarRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    const def = getMetricDim(dimensions, 'cone', { length: 0.38, width: 0.38, height: 0.7 });
    items.forEach((p, i) => {
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, 0.028, 0], [W, 0.055, W]);
      baseRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, 0.05 + (H - 0.05) * 0.5, 0], [W * 0.38, H - 0.05, W * 0.38]);
      bodyRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, H * 0.62, 0], [W * 0.26, H * 0.22, W * 0.26]);
      collarRef.current?.setMatrixAt(i, m);
    });
    [baseRef, bodyRef, collarRef].forEach((r) => {
      if (r.current) r.current.instanceMatrix.needsUpdate = true;
    });
  }, [items, count, dimensions]);

  if (count === 0) return null;
  return (
    <group name="cones-instanced">
      <instancedMesh ref={baseRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.coneBase} roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={bodyRef} args={[undefined, undefined, count]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 1.0, 1, 12]} />
        <meshStandardMaterial color={palette.coneBody} roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={collarRef} args={[undefined, undefined, count]}>
        <cylinderGeometry args={[0.74, 1.0, 1, 12]} />
        <meshStandardMaterial color={palette.coneCollar} roughness={0.42} metalness={0.1} />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for New Jersey concrete barriers */
function JerseyBarriersInstanced({
  items,
  dimensions,
  palette,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
}) {
  const count = items.length;
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const markerRef = useRef<THREE.InstancedMesh>(null);
  const geom = useMemo(() => createJerseyBarrierGeom(), []);
  useEffect(() => () => geom.dispose(), [geom]);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    const def = getMetricDim(dimensions, 'jersey_barrier', { length: 3.0, width: 0.6, height: 0.9 });
    items.forEach((p, i) => {
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, 0, 0], [L, H, W]);
      bodyRef.current?.setMatrixAt(i, m);

      composePropMatrix(m, p, [0, H + 0.025, 0], [L * 0.25, 0.05, 0.14]);
      markerRef.current?.setMatrixAt(i, m);
    });
    if (bodyRef.current) bodyRef.current.instanceMatrix.needsUpdate = true;
    if (markerRef.current) markerRef.current.instanceMatrix.needsUpdate = true;
  }, [items, count, dimensions]);

  if (count === 0) return null;
  return (
    <group name="jersey-barriers-instanced">
      <instancedMesh ref={bodyRef} args={[geom, undefined, count]} castShadow receiveShadow>
        <meshStandardMaterial color={palette.barrierConcrete} roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={markerRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={palette.ehmi} emissive={palette.ehmi} emissiveIntensity={0.45} />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for Highway Sound Walls, Gantries, Arcade Pillars, Garage Pillars, Guardrails */
function ArchitecturalStructuresInstanced({
  soundWalls,
  gantries,
  arcadePillars,
  garagePillars,
  guardrails,
  busShelters,
  barricades,
  arrowBoards,
  convexMirrors,
  trees,
  dimensions,
  palette,
  lit,
}: {
  soundWalls: StaticProp[];
  gantries: StaticProp[];
  arcadePillars: StaticProp[];
  garagePillars: StaticProp[];
  guardrails: StaticProp[];
  busShelters: StaticProp[];
  barricades: StaticProp[];
  arrowBoards: StaticProp[];
  convexMirrors: StaticProp[];
  trees: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  lit: boolean;
}) {
  const swPanelRef = useRef<THREE.InstancedMesh>(null);
  const swBaffleRef = useRef<THREE.InstancedMesh>(null);
  const gantryPillarRef = useRef<THREE.InstancedMesh>(null);
  const gantryBeamRef = useRef<THREE.InstancedMesh>(null);
  const gantrySignRef = useRef<THREE.InstancedMesh>(null);
  const arcadeRef = useRef<THREE.InstancedMesh>(null);
  const garageRef = useRef<THREE.InstancedMesh>(null);
  const garageHazardRef = useRef<THREE.InstancedMesh>(null);
  const railBeamRef = useRef<THREE.InstancedMesh>(null);
  const railPostRef = useRef<THREE.InstancedMesh>(null);
  const shelterFrameRef = useRef<THREE.InstancedMesh>(null);
  const shelterGlassRef = useRef<THREE.InstancedMesh>(null);
  const barBoardRef = useRef<THREE.InstancedMesh>(null);
  const barLegRef = useRef<THREE.InstancedMesh>(null);
  const arrowFrameRef = useRef<THREE.InstancedMesh>(null);
  const arrowLedRef = useRef<THREE.InstancedMesh>(null);
  const arrowLedMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const mirrorPoleRef = useRef<THREE.InstancedMesh>(null);
  const mirrorHoodRef = useRef<THREE.InstancedMesh>(null);
  const mirrorGlassRef = useRef<THREE.InstancedMesh>(null);
  const treeTrunkRef = useRef<THREE.InstancedMesh>(null);
  const treeCanopyRef = useRef<THREE.InstancedMesh>(null);
  const treeShadowRef = useRef<THREE.InstancedMesh>(null);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  useFrame((state) => {
    if (arrowLedMatRef.current) {
      const pulse = Math.sin(state.clock.elapsedTime * 6.5) > -0.15;
      arrowLedMatRef.current.emissiveIntensity = pulse ? 1.75 : 0.2;
    }
  });

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();

    // Sound walls
    if (soundWalls.length > 0) {
      const def = getMetricDim(dimensions, 'sound_wall', { length: 6.0, width: 0.3, height: 3.2 });
      soundWalls.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.35, 0], [L, H * 0.7, W]);
        swPanelRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0, H * 0.85, 0], [L * 0.98, H * 0.3, W * 0.5]);
        swBaffleRef.current?.setMatrixAt(i, m);
      });
      if (swPanelRef.current) swPanelRef.current.instanceMatrix.needsUpdate = true;
      if (swBaffleRef.current) swBaffleRef.current.instanceMatrix.needsUpdate = true;
    }

    // Highway gantries
    if (gantries.length > 0) {
      const def = getMetricDim(dimensions, 'gantry', { length: 1.2, width: 14.0, height: 6.2 });
      gantries.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.5, -W * 0.48], [0.45, H, 0.45]);
        gantryPillarRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [0, H * 0.5, W * 0.48], [0.45, H, 0.45]);
        gantryPillarRef.current?.setMatrixAt(i * 2 + 1, m);
        composePropMatrix(m, p, [0, H - 0.35, 0], [L * 0.55, 0.55, W]);
        gantryBeamRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [L * 0.32, H - 0.5, 0], [0.12, 1.35, Math.min(W * 0.46, 5.2)]);
        gantrySignRef.current?.setMatrixAt(i, m);
      });
      [gantryPillarRef, gantryBeamRef, gantrySignRef].forEach((r) => {
        if (r.current) r.current.instanceMatrix.needsUpdate = true;
      });
    }

    // Arcade pillars
    if (arcadePillars.length > 0) {
      const def = getMetricDim(dimensions, 'arcade_pillar', { length: 0.65, width: 0.65, height: 3.4 });
      arcadePillars.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.5, 0], [L, H, W]);
        arcadeRef.current?.setMatrixAt(i, m);
      });
      if (arcadeRef.current) arcadeRef.current.instanceMatrix.needsUpdate = true;
    }

    // Garage pillars
    if (garagePillars.length > 0) {
      const def = getMetricDim(dimensions, 'garage_pillar', { length: 0.7, width: 0.7, height: 2.9 });
      garagePillars.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.5, 0], [L, H, W]);
        garageRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0, 0.65, 0], [L * 1.04, 0.9, W * 1.04]);
        garageHazardRef.current?.setMatrixAt(i, m);
      });
      if (garageRef.current) garageRef.current.instanceMatrix.needsUpdate = true;
      if (garageHazardRef.current) garageHazardRef.current.instanceMatrix.needsUpdate = true;
    }

    // Guardrails
    if (guardrails.length > 0) {
      const def = getMetricDim(dimensions, 'guardrail', { length: 4.0, width: 0.35, height: 0.85 });
      guardrails.forEach((p, i) => {
        const L = p.length ?? def.length;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.72, 0], [L, 0.28, 0.12]);
        railBeamRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [-L * 0.36, H * 0.42, 0], [0.1, H * 0.84, 0.1]);
        railPostRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [L * 0.36, H * 0.42, 0], [0.1, H * 0.84, 0.1]);
        railPostRef.current?.setMatrixAt(i * 2 + 1, m);
      });
      if (railBeamRef.current) railBeamRef.current.instanceMatrix.needsUpdate = true;
      if (railPostRef.current) railPostRef.current.instanceMatrix.needsUpdate = true;
    }

    // Bus shelters
    if (busShelters.length > 0) {
      const def = getMetricDim(dimensions, 'bus_shelter', { length: 4.2, width: 1.6, height: 2.55 });
      busShelters.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        // Cantilevered roof canopy
        composePropMatrix(m, p, [0, H - 0.08, 0], [L, 0.14, W]);
        shelterFrameRef.current?.setMatrixAt(i * 2, m);
        // Bench seat
        composePropMatrix(m, p, [0, 0.46, -W * 0.24], [L * 0.72, 0.1, 0.44]);
        shelterFrameRef.current?.setMatrixAt(i * 2 + 1, m);
        // Tinted back glass wall
        composePropMatrix(m, p, [0, H * 0.5, -W * 0.44], [L * 0.94, H * 0.92, 0.07]);
        shelterGlassRef.current?.setMatrixAt(i, m);
      });
      if (shelterFrameRef.current) shelterFrameRef.current.instanceMatrix.needsUpdate = true;
      if (shelterGlassRef.current) shelterGlassRef.current.instanceMatrix.needsUpdate = true;
    }

    // Barricades
    if (barricades.length > 0) {
      const def = getMetricDim(dimensions, 'barricade', { length: 1.8, width: 0.5, height: 1.1 });
      barricades.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.72, 0], [L, 0.34, 0.08]);
        barBoardRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [-L * 0.38, H * 0.48, 0], [0.09, H * 0.96, W * 0.85]);
        barLegRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [L * 0.38, H * 0.48, 0], [0.09, H * 0.96, W * 0.85]);
        barLegRef.current?.setMatrixAt(i * 2 + 1, m);
      });
      if (barBoardRef.current) barBoardRef.current.instanceMatrix.needsUpdate = true;
      if (barLegRef.current) barLegRef.current.instanceMatrix.needsUpdate = true;
    }

    // Arrow boards
    if (arrowBoards.length > 0) {
      const def = getMetricDim(dimensions, 'arrow_board', { length: 1.6, width: 1.1, height: 2.3 });
      arrowBoards.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.64, 0], [0.22, H * 0.54, W]);
        arrowFrameRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [0, 0.35, 0], [L * 0.78, 0.25, W * 0.82]);
        arrowFrameRef.current?.setMatrixAt(i * 2 + 1, m);
        composePropMatrix(m, p, [0.13, H * 0.66, 0], [0.05, H * 0.32, W * 0.74]);
        arrowLedRef.current?.setMatrixAt(i, m);
      });
      if (arrowFrameRef.current) arrowFrameRef.current.instanceMatrix.needsUpdate = true;
      if (arrowLedRef.current) arrowLedRef.current.instanceMatrix.needsUpdate = true;
    }

    // Convex mirrors
    if (convexMirrors.length > 0) {
      const def = getMetricDim(dimensions, 'convex_mirror', {
        length: 0.9,
        width: 0.9,
        height: 2.2,
        radius: 0.45,
        pole_radius: 0.05,
      });
      convexMirrors.forEach((p, i) => {
        const R = p.radius ?? def.radius;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.5, 0], [0.05, H, 0.05]);
        mirrorPoleRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0.08, H - 0.12, 0], [0.14, R * 2.1, R * 2.1]);
        mirrorHoodRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0.14, H - 0.12, 0], [0.08, R * 1.85, R * 1.85]);
        mirrorGlassRef.current?.setMatrixAt(i, m);
      });
      [mirrorPoleRef, mirrorHoodRef, mirrorGlassRef].forEach((r) => {
        if (r.current) r.current.instanceMatrix.needsUpdate = true;
      });
    }

    // Street trees
    if (trees.length > 0) {
      const def = getMetricDim(dimensions, 'tree', {
        length: 2.7,
        width: 2.7,
        height: 4.8,
        radius: 1.35,
        pole_radius: 0.18,
      });
      trees.forEach((p, i) => {
        const R = p.radius ?? def.radius;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.28, 0], [def.pole_radius, H * 0.56, def.pole_radius]);
        treeTrunkRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0, H * 0.68, 0], [R, H * 0.42, R]);
        treeCanopyRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0, 0.008, 0], [R * 2.2, R * 2.2, 1], [-Math.PI / 2, 0, 0]);
        treeShadowRef.current?.setMatrixAt(i, m);
      });
      [treeTrunkRef, treeCanopyRef, treeShadowRef].forEach((r) => {
        if (r.current) r.current.instanceMatrix.needsUpdate = true;
      });
    }
  }, [
    soundWalls,
    gantries,
    arcadePillars,
    garagePillars,
    guardrails,
    busShelters,
    barricades,
    arrowBoards,
    convexMirrors,
    trees,
    dimensions,
  ]);

  return (
    <group name="architectural-structures-instanced">
      {soundWalls.length > 0 && (
        <>
          <instancedMesh ref={swPanelRef} args={[undefined, undefined, soundWalls.length]} castShadow receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.soundWallPanel} roughness={0.82} metalness={0.14} />
          </instancedMesh>
          <instancedMesh ref={swBaffleRef} args={[undefined, undefined, soundWalls.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshPhysicalMaterial color={palette.busShelterGlass} transparent opacity={0.45} roughness={0.18} metalness={0.2} />
          </instancedMesh>
        </>
      )}

      {gantries.length > 0 && (
        <>
          <instancedMesh ref={gantryPillarRef} args={[undefined, undefined, gantries.length * 2]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.gantrySteel} roughness={0.52} metalness={0.5} />
          </instancedMesh>
          <instancedMesh ref={gantryBeamRef} args={[undefined, undefined, gantries.length]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.gantrySteel} roughness={0.5} metalness={0.52} />
          </instancedMesh>
          <instancedMesh ref={gantrySignRef} args={[undefined, undefined, gantries.length]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.gantrySign} roughness={0.58} metalness={0.1} />
          </instancedMesh>
        </>
      )}

      {arcadePillars.length > 0 && (
        <instancedMesh ref={arcadeRef} args={[undefined, undefined, arcadePillars.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color={palette.arcadePillar} roughness={0.86} />
        </instancedMesh>
      )}

      {garagePillars.length > 0 && (
        <>
          <instancedMesh ref={garageRef} args={[undefined, undefined, garagePillars.length]} castShadow receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.garagePillar} roughness={0.86} />
          </instancedMesh>
          <instancedMesh ref={garageHazardRef} args={[undefined, undefined, garagePillars.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.garageHazardYellow} roughness={0.62} />
          </instancedMesh>
        </>
      )}

      {guardrails.length > 0 && (
        <>
          <instancedMesh ref={railBeamRef} args={[undefined, undefined, guardrails.length]} castShadow receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.guardrailSteel} roughness={0.45} metalness={0.62} />
          </instancedMesh>
          <instancedMesh ref={railPostRef} args={[undefined, undefined, guardrails.length * 2]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.gantrySteel} roughness={0.55} metalness={0.5} />
          </instancedMesh>
        </>
      )}

      {busShelters.length > 0 && (
        <>
          <instancedMesh ref={shelterFrameRef} args={[undefined, undefined, busShelters.length * 2]} castShadow receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.busShelterFrame} roughness={0.55} metalness={0.4} />
          </instancedMesh>
          <instancedMesh ref={shelterGlassRef} args={[undefined, undefined, busShelters.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshPhysicalMaterial color={palette.busShelterGlass} transparent opacity={0.58} roughness={0.14} metalness={0.25} />
          </instancedMesh>
        </>
      )}

      {barricades.length > 0 && (
        <>
          <instancedMesh ref={barBoardRef} args={[undefined, undefined, barricades.length]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.barricadeYellow} roughness={0.6} />
          </instancedMesh>
          <instancedMesh ref={barLegRef} args={[undefined, undefined, barricades.length * 2]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.barricadeDark} roughness={0.8} />
          </instancedMesh>
        </>
      )}

      {arrowBoards.length > 0 && (
        <>
          <instancedMesh ref={arrowFrameRef} args={[undefined, undefined, arrowBoards.length * 2]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.arrowBoardFrame} roughness={0.7} metalness={0.25} />
          </instancedMesh>
          <instancedMesh ref={arrowLedRef} args={[undefined, undefined, arrowBoards.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              ref={arrowLedMatRef}
              color={palette.arrowBoardLed}
              emissive={palette.arrowBoardLed}
              emissiveIntensity={lit ? 1.65 : 1.25}
              toneMapped={false}
            />
          </instancedMesh>
        </>
      )}

      {convexMirrors.length > 0 && (
        <>
          <instancedMesh ref={mirrorPoleRef} args={[undefined, undefined, convexMirrors.length]} castShadow>
            <cylinderGeometry args={[1, 1, 1, 8]} />
            <meshStandardMaterial color={palette.gantrySteel} roughness={0.55} metalness={0.5} />
          </instancedMesh>
          <instancedMesh ref={mirrorHoodRef} args={[undefined, undefined, convexMirrors.length]} castShadow>
            <sphereGeometry args={[0.5, 14, 12]} />
            <meshStandardMaterial color={palette.mirrorHood} roughness={0.55} />
          </instancedMesh>
          <instancedMesh ref={mirrorGlassRef} args={[undefined, undefined, convexMirrors.length]}>
            <sphereGeometry args={[0.5, 14, 12]} />
            <meshStandardMaterial color="#E6EEF8" roughness={0.06} metalness={0.95} />
          </instancedMesh>
        </>
      )}

      {trees.length > 0 && (
        <>
          <instancedMesh ref={treeShadowRef} args={[undefined, undefined, trees.length]}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial map={shadowTex ?? undefined} color="#000000" transparent opacity={0.32} depthWrite={false} />
          </instancedMesh>
          <instancedMesh ref={treeTrunkRef} args={[undefined, undefined, trees.length]} castShadow receiveShadow>
            <cylinderGeometry args={[0.85, 1.1, 1, 10]} />
            <meshStandardMaterial color={palette.treeTrunk} roughness={0.9} />
          </instancedMesh>
          <instancedMesh ref={treeCanopyRef} args={[undefined, undefined, trees.length]} castShadow receiveShadow>
            <dodecahedronGeometry args={[1, 1]} />
            <meshStandardMaterial color={palette.treeFoliage} roughness={0.86} flatShading />
          </instancedMesh>
        </>
      )}
    </group>
  );
}

/** Unit sculpted flat-nose truck/bus body (length=1, width=1, height=1) */
function createUnitCommercialGeom(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.48, 0.14);
  s.lineTo(0.48, 0.14);
  s.lineTo(0.5, 0.28);
  s.lineTo(0.48, 0.86);
  s.lineTo(0.41, 0.96);
  s.lineTo(-0.47, 0.96);
  s.lineTo(-0.5, 0.88);
  s.lineTo(-0.5, 0.2);
  s.closePath();
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.88,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -0.44);
  geom.computeVertexNormals();
  return geom;
}

/** Unit sculpted sedan body with unit-proportional bevel (length=1, width=1, height=1) */
function createUnitSedanGeom(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.48, 0.17);
  s.lineTo(0.47, 0.17);
  s.lineTo(0.5, 0.34);
  s.lineTo(0.46, 0.51);
  s.lineTo(0.22, 0.58);
  s.lineTo(0.09, 0.95);
  s.lineTo(-0.16, 0.96);
  s.lineTo(-0.3, 0.61);
  s.lineTo(-0.48, 0.57);
  s.lineTo(-0.5, 0.33);
  s.closePath();
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.86,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -0.43);
  geom.computeVertexNormals();
  return geom;
}

/** Instanced batch for parked static vehicles (sculpted ExtrudeGeometry bodies + glass + 4 wheels) */
function ParkedVehiclesInstanced({
  items,
  dimensions,
  palette,
}: {
  items: StaticProp[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
}) {
  const cars = useMemo(
    () => items.filter((p) => p.type === 'sedan' || p.type === 'suv' || p.type === 'taxi'),
    [items]
  );
  const commercials = useMemo(
    () => items.filter((p) => p.type === 'work_truck' || p.type === 'bus' || p.type === 'garbage_truck'),
    [items]
  );

  const carBodyRef = useRef<THREE.InstancedMesh>(null);
  const commBodyRef = useRef<THREE.InstancedMesh>(null);
  const glassRef = useRef<THREE.InstancedMesh>(null);
  const wheelRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);

  const unitSedanGeom = useMemo(() => createUnitSedanGeom(), []);
  const unitCommGeom = useMemo(() => createUnitCommercialGeom(), []);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  useEffect(() => () => { unitSedanGeom.dispose(); unitCommGeom.dispose(); }, [unitSedanGeom, unitCommGeom]);

  const totalCount = items.length;

  useLayoutEffect(() => {
    if (totalCount === 0) return;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();

    cars.forEach((p, i) => {
      const def = getMetricDim(dimensions, p.type, { length: 4.55, width: 1.85, height: 1.5 });
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, 0, 0], [L, H, W]);
      carBodyRef.current?.setMatrixAt(i, m);
      let cHex = palette.sedanBodies[hashId(p.id) % palette.sedanBodies.length];
      if (p.type === 'taxi') cHex = palette.taxiBody;
      else if (p.type === 'suv') cHex = palette.suvBodies[hashId(p.id) % palette.suvBodies.length];
      carBodyRef.current?.setColorAt(i, col.set(cHex));
    });

    commercials.forEach((p, i) => {
      const def = getMetricDim(dimensions, p.type, { length: 5.1, width: 1.9, height: 2.2 });
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      composePropMatrix(m, p, [0, 0, 0], [L, H, W]);
      commBodyRef.current?.setMatrixAt(i, m);
      let cHex = palette.workTruckCab;
      if (p.type === 'bus') cHex = palette.busBody;
      else if (p.type === 'garbage_truck') cHex = palette.garbageTruckBody;
      commBodyRef.current?.setColorAt(i, col.set(cHex));
    });

    items.forEach((p, i) => {
      const def = getMetricDim(dimensions, p.type, { length: 4.55, width: 1.85, height: 1.5 });
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      const isCommercial = p.type === 'work_truck' || p.type === 'bus' || p.type === 'garbage_truck';

      if (isCommercial) {
        composePropMatrix(m, p, [L * 0.44, H * 0.66, 0], [L * 0.1, H * 0.3, W * 0.84]);
      } else {
        composePropMatrix(m, p, [-L * 0.06, H * 0.76, 0], [L * 0.48, H * 0.32, W * 0.8]);
      }
      glassRef.current?.setMatrixAt(i, m);

      const wheelR = Math.min(0.46, Math.max(0.3, H * 0.2));
      const wheels: [number, number][] = [
        [L * 0.3, -W * 0.45],
        [L * 0.3, W * 0.45],
        [-L * 0.3, -W * 0.45],
        [-L * 0.3, W * 0.45],
      ];
      wheels.forEach(([wx, wz], wi) => {
        composePropMatrix(m, p, [wx, wheelR, wz], [wheelR, 0.22, wheelR], [Math.PI / 2, 0, 0]);
        wheelRef.current?.setMatrixAt(i * 4 + wi, m);
      });

      composePropMatrix(m, p, [0, 0.01, 0], [L * 1.15, W * 1.2, 1], [-Math.PI / 2, 0, 0]);
      shadowRef.current?.setMatrixAt(i, m);
    });

    [carBodyRef, commBodyRef, glassRef, wheelRef, shadowRef].forEach((r) => {
      if (r.current) r.current.instanceMatrix.needsUpdate = true;
    });
    if (carBodyRef.current?.instanceColor) carBodyRef.current.instanceColor.needsUpdate = true;
    if (commBodyRef.current?.instanceColor) commBodyRef.current.instanceColor.needsUpdate = true;
  }, [items, cars, commercials, totalCount, dimensions, palette]);

  if (totalCount === 0) return null;
  return (
    <group name="parked-vehicles-instanced">
      <instancedMesh ref={shadowRef} args={[undefined, undefined, totalCount]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={shadowTex ?? undefined} color="#000000" transparent opacity={0.48} depthWrite={false} />
      </instancedMesh>
      {cars.length > 0 && (
        <instancedMesh ref={carBodyRef} args={[unitSedanGeom, undefined, cars.length]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#FFFFFF" roughness={0.38} metalness={0.2} clearcoat={0.42} />
        </instancedMesh>
      )}
      {commercials.length > 0 && (
        <instancedMesh ref={commBodyRef} args={[unitCommGeom, undefined, commercials.length]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#FFFFFF" roughness={0.44} metalness={0.16} clearcoat={0.32} />
        </instancedMesh>
      )}
      <instancedMesh ref={glassRef} args={[undefined, undefined, totalCount]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshPhysicalMaterial color={palette.egoGlass} roughness={0.14} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={wheelRef} args={[undefined, undefined, totalCount * 4]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 14]} />
        <meshStandardMaterial color={palette.tire} roughness={0.92} />
      </instancedMesh>
    </group>
  );
}

/** Roundabout / median island architectural element */
function IslandProp({ prop, palette }: { prop: StaticProp; palette: ScenePalette }) {
  const pos = physToThree(prop.x, prop.y, 0);
  const radius = prop.radius;
  const L = prop.length ?? 4.0;
  const W = prop.width ?? 2.0;

  if (radius && radius > 0) {
    return (
      <group position={pos}>
        <mesh position={[0, 0.09, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[radius, radius + 0.08, 0.18, 48]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.185, 0]} receiveShadow>
          <cylinderGeometry args={[radius - 0.35, radius - 0.35, 0.06, 48]} />
          <meshStandardMaterial color={palette.islandFill} roughness={0.94} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.22, 0]}>
          <ringGeometry args={[radius * 0.56, radius * 0.61, 48]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[radius * 0.16, radius * 0.19, 0.62, 24]} />
          <meshStandardMaterial color={palette.islandCurb} roughness={0.8} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={pos} rotation={[0, prop.heading, 0]}>
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[L, 0.16, W]} />
        <meshStandardMaterial color={palette.islandCurb} roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.175, 0]} receiveShadow>
        <boxGeometry args={[Math.max(0.4, L - 0.35), 0.04, Math.max(0.4, W - 0.35)]} />
        <meshStandardMaterial color={palette.islandFill} roughness={0.94} />
      </mesh>
    </group>
  );
}

const PARKED_VEHICLE_TYPES = new Set<StaticPropType>([
  'sedan',
  'suv',
  'taxi',
  'work_truck',
  'bus',
  'garbage_truck',
]);

export function StreetPropsInstanced({
  props,
  dimensions,
  palette,
  climate,
}: StreetPropsInstancedProps) {
  const grouped = useMemo(() => {
    const g = {
      stall: [] as StaticProp[],
      night_stall: [] as StaticProp[],
      umbrella: [] as StaticProp[],
      cone: [] as StaticProp[],
      jersey_barrier: [] as StaticProp[],
      sound_wall: [] as StaticProp[],
      gantry: [] as StaticProp[],
      arcade_pillar: [] as StaticProp[],
      bus_shelter: [] as StaticProp[],
      barricade: [] as StaticProp[],
      arrow_board: [] as StaticProp[],
      garage_pillar: [] as StaticProp[],
      convex_mirror: [] as StaticProp[],
      guardrail: [] as StaticProp[],
      tree: [] as StaticProp[],
      island: [] as StaticProp[],
      parkedVehicles: [] as StaticProp[],
    };
    for (const prop of props) {
      if (PARKED_VEHICLE_TYPES.has(prop.type)) {
        g.parkedVehicles.push(prop);
      } else if (prop.type in g) {
        (g[prop.type as keyof typeof g] as StaticProp[]).push(prop);
      }
    }
    return g;
  }, [props]);

  const lit = isHeadlightsOn(climate.time_of_day, climate.weather);

  return (
    <group name="street-props-instanced-root">
      <StallsInstanced items={grouped.stall} dimensions={dimensions} palette={palette} />
      <NightStallsInstanced items={grouped.night_stall} dimensions={dimensions} palette={palette} lit={lit} />
      <UmbrellasInstanced items={grouped.umbrella} dimensions={dimensions} palette={palette} />
      <ConesInstanced items={grouped.cone} dimensions={dimensions} palette={palette} />
      <JerseyBarriersInstanced items={grouped.jersey_barrier} dimensions={dimensions} palette={palette} />
      <ArchitecturalStructuresInstanced
        soundWalls={grouped.sound_wall}
        gantries={grouped.gantry}
        arcadePillars={grouped.arcade_pillar}
        garagePillars={grouped.garage_pillar}
        guardrails={grouped.guardrail}
        busShelters={grouped.bus_shelter}
        barricades={grouped.barricade}
        arrowBoards={grouped.arrow_board}
        convexMirrors={grouped.convex_mirror}
        trees={grouped.tree}
        dimensions={dimensions}
        palette={palette}
        lit={lit}
      />
      <ParkedVehiclesInstanced items={grouped.parkedVehicles} dimensions={dimensions} palette={palette} />
      {grouped.island.map((prop) => (
        <IslandProp key={prop.id} prop={prop} palette={palette} />
      ))}
    </group>
  );
}
