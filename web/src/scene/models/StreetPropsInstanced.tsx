import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  RoadGeometry,
  StaticProp,
  ThemeMode,
} from '../../types/tad';
import { getRoadElevationPhys, physToThree } from '../coords';
import { getMetricDim, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { getSoftShadowTexture } from './VehicleModels';
import { computeGlobalBlinkPhase } from '../vehicleLights';
import { isRoadsideHazardStaticProp } from '../taiwanTrafficRules';
import { useSimStore } from '../../store/simStore';
import {
  type ModelAssetKey,
  useInstancedGlbParts,
} from '../ModelLoader';

export interface StreetPropsInstancedProps {
  props: StaticProp[];
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  theme?: ThemeMode;
  variantKey?: string;
}

/** Low-saturation produce crate variation palette for Taiwan wet market stalls. */
const STALL_CRATE_TONES = ['#6F8578', '#B8AE9E', '#9B7F6E'] as const;

/** Base canopy underside height (m) of market_umbrella.glb at unit scale. */
const UMBRELLA_BASE_UNDERSIDE_M = 1.8835;
const UMBRELLA_MIN_CLEAR_UNDERSIDE_M = 2.05;

/** Deterministic [0, 1) hash from prop id, coordinates, and salt channel. */
function hashPropUnit(prop: StaticProp, index: number, salt: number): number {
  let h = (2166136261 ^ salt ^ (index * 2654435761)) >>> 0;
  const key = `${prop.id}:${prop.x.toFixed(2)}:${prop.y.toFixed(2)}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function inferThemeFromPalette(palette: ScenePalette, explicit?: ThemeMode): ThemeMode {
  if (explicit === 'dark' || explicit === 'light') return explicit;
  const c = new THREE.Color(palette.bg);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return lum > 0.45 ? 'light' : 'dark';
}

function isMarketProduceCratePart(
  modelKey: ModelAssetKey,
  material: THREE.Material | THREE.Material[]
): boolean {
  if (modelKey !== 'market_stall') return false;
  if (Array.isArray(material)) return false;
  return (material.name || '').toUpperCase().includes('MAT_CLAY_ACCENT_GREEN');
}

/** Compose an instanced transform at physics (x,y) + slope elevation + heading + local offset + scale */
function composePropMatrix(
  target: THREE.Matrix4,
  prop: StaticProp,
  localPos: [number, number, number],
  scale: [number, number, number],
  localRotEuler?: [number, number, number],
  roadGeometry?: RoadGeometry | null
) {
  const slopeY = getRoadElevationPhys(prop.x, prop.y, roadGeometry);
  const [wx, wy, wz] = physToThree(prop.x, prop.y, slopeY);
  const cos = Math.cos(prop.heading);
  const sin = Math.sin(prop.heading);
  const rx = localPos[0] * cos + localPos[2] * sin;
  const rz = -localPos[0] * sin + localPos[2] * cos;

  const pos = new THREE.Vector3(wx + rx, wy + localPos[1], wz + rz);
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

/**
 * High-performance InstancedMesh renderer for any GLB-backed street prop or parked vehicle.
 * Shares loaded GLB geometries & Studio Clay PBR materials across all instances (1 draw call per submesh).
 * Orientation (+PI/2 Y rotation mapping glTF +Z nose -> physics +X) is baked into part.localMatrix.
 */
function GlbPropInstancedGroup({
  modelKey,
  items,
  roadGeometry,
  dimensions,
  theme = 'dark',
  lit = false,
  scaleMode = 'uniform_unit',
  dimKey,
}: {
  modelKey: ModelAssetKey;
  items: StaticProp[];
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  theme?: ThemeMode;
  lit?: boolean;
  scaleMode?: 'uniform_unit' | 'uniform_radius' | 'prop_fit';
  dimKey?: string;
}) {
  const count = items.length;
  const rawParts = useInstancedGlbParts(modelKey, theme);
  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);

  // Split multi-material market_stall meshes by geometry.groups so ONLY produce crates
  // (MAT_CLAY_ACCENT_GREEN) receive per-instance setColorAt variation without tinting tables.
  const expandedBundle = useMemo(() => {
    const ownedGeoms: THREE.BufferGeometry[] = [];
    const expanded: typeof rawParts = [];

    for (const part of rawParts) {
      if (
        modelKey === 'market_stall' &&
        Array.isArray(part.material) &&
        part.geometry.groups.length > 0
      ) {
        const srcIndex = part.geometry.getIndex();
        for (let gi = 0; gi < part.geometry.groups.length; gi++) {
          const grp = part.geometry.groups[gi];
          const matIdx = grp.materialIndex ?? 0;
          const singleMat = part.material[matIdx] ?? part.material[0];
          if (!singleMat || grp.count <= 0) continue;

          const subGeom = new THREE.BufferGeometry();
          for (const attrName of Object.keys(part.geometry.attributes)) {
            subGeom.setAttribute(attrName, part.geometry.attributes[attrName]);
          }
          if (srcIndex) {
            const sliced = srcIndex.array.slice(grp.start, grp.start + grp.count);
            subGeom.setIndex(new THREE.BufferAttribute(sliced, 1));
          } else {
            subGeom.setDrawRange(grp.start, grp.count);
          }
          ownedGeoms.push(subGeom);
          expanded.push({
            ...part,
            name: `${part.name}_g${gi}`,
            geometry: subGeom,
            material: singleMat,
          });
        }
      } else {
        expanded.push(part);
      }
    }

    return { parts: expanded, ownedGeoms };
  }, [rawParts, modelKey]);

  const parts = expandedBundle.parts;

  useEffect(
    () => () => {
      for (const g of expandedBundle.ownedGeoms) g.dispose();
    },
    [expandedBundle]
  );

  // Clone lantern emissives and market produce crate materials (white base, vertexColors=false for clean instanceColor)
  const resolvedMaterials = useMemo(() => {
    const owned: THREE.Material[] = [];
    const cratePartFlags: boolean[] = [];
    const mats: (THREE.Material | THREE.Material[])[] = parts.map((part) => {
      const isCratePart = isMarketProduceCratePart(modelKey, part.material);
      cratePartFlags.push(isCratePart);

      if (isCratePart && part.material instanceof THREE.MeshStandardMaterial) {
        const cloned = part.material.clone();
        // Set neutral white base + non-vertexColor so setColorAt applies exact low-sat crate tones
        cloned.color.set('#FFFFFF');
        cloned.vertexColors = false;
        cloned.needsUpdate = true;
        owned.push(cloned);
        return cloned;
      }

      if (
        part.emissiveSlot === 'lantern' &&
        part.material instanceof THREE.MeshStandardMaterial
      ) {
        const cloned = part.material.clone();
        cloned.toneMapped = false;
        cloned.emissive.set('#FFB85C');
        cloned.emissiveIntensity = lit ? 1.85 : 0.45;
        owned.push(cloned);
        return cloned;
      }
      return part.material;
    });
    return { mats, owned, cratePartFlags };
  }, [parts, lit, modelKey]);

  useEffect(
    () => () => {
      for (const mat of resolvedMaterials.owned) mat.dispose();
    },
    [resolvedMaterials]
  );

  useLayoutEffect(() => {
    if (count === 0 || parts.length === 0) return;

    const parentMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const tmpColor = new THREE.Color();

    const def = dimKey
      ? getMetricDim(dimensions, dimKey, {
          length: 2.5,
          width: 1.4,
          height: 1.1,
          radius: 1.2,
        })
      : null;

    const isMarketStall = modelKey === 'market_stall';
    const isUmbrella = modelKey === 'market_umbrella';
    let lastToneIdx = -1;

    for (let i = 0; i < count; i++) {
      const p = items[i];
      let px = p.x;
      let py = p.y;
      let yaw = p.heading;

      if (isMarketStall) {
        // Subtle deterministic ±5° yaw & ±0.03m XY jitter to break clone uniformity
        const yawJitter = (hashPropUnit(p, i, 101) * 2 - 1) * ((5 * Math.PI) / 180);
        const xJitter = (hashPropUnit(p, i, 211) * 2 - 1) * 0.03;
        const yJitter = (hashPropUnit(p, i, 307) * 2 - 1) * 0.03;
        yaw += yawJitter;
        px += xJitter;
        py += yJitter;
      } else if (isUmbrella) {
        // Deterministic ±12° yaw stagger for market umbrellas
        const yawJitter = (hashPropUnit(p, i, 401) * 2 - 1) * ((12 * Math.PI) / 180);
        yaw += yawJitter;
      }

      const slopeY = getRoadElevationPhys(px, py, roadGeometry);
      const [wx, wy, wz] = physToThree(px, py, slopeY);
      pos.set(wx, wy, wz);
      quat.setFromAxisAngle(yAxis, yaw);

      if (scaleMode === 'uniform_radius' && def) {
        const rScale = p.radius
          ? THREE.MathUtils.clamp(p.radius / Math.max(def.radius, 0.1), 0.75, 1.35)
          : 1.0;
        let hScale = p.height
          ? THREE.MathUtils.clamp(p.height / Math.max(def.height, 0.1), 0.8, 1.25)
          : rScale;

        if (isUmbrella) {
          // ±0.08m deterministic vertical stagger while strictly maintaining >= 2.05m clear underside height
          const staggerM = (hashPropUnit(p, i, 509) * 2 - 1) * 0.08;
          const targetUndersideM = Math.max(
            UMBRELLA_MIN_CLEAR_UNDERSIDE_M,
            UMBRELLA_MIN_CLEAR_UNDERSIDE_M + 0.08 + staggerM
          );
          const minRequiredHScale = targetUndersideM / UMBRELLA_BASE_UNDERSIDE_M;
          const staggeredHScale = hScale + staggerM / Math.max(def.height, 0.1);
          hScale = Math.max(staggeredHScale, minRequiredHScale);
        }

        scl.set(rScale, hScale, rScale);
      } else if (scaleMode === 'prop_fit' && def) {
        const sx = p.length
          ? THREE.MathUtils.clamp(p.length / Math.max(def.length, 0.1), 0.7, 1.45)
          : 1.0;
        const sy = p.height
          ? THREE.MathUtils.clamp(p.height / Math.max(def.height, 0.1), 0.75, 1.35)
          : 1.0;
        const sz = p.width
          ? THREE.MathUtils.clamp(p.width / Math.max(def.width, 0.1), 0.7, 1.45)
          : 1.0;
        scl.set(sx, sy, sz);
      } else {
        // Vehicles & cones remain exact 1:1 uniform scale so round tires never squash
        scl.set(1, 1, 1);
      }

      parentMat.compose(pos, quat, scl);

      let toneIdx = Math.floor(hashPropUnit(p, i, 617) * STALL_CRATE_TONES.length);
      if (isMarketStall && toneIdx === lastToneIdx) {
        toneIdx = (toneIdx + 1) % STALL_CRATE_TONES.length;
      }
      lastToneIdx = toneIdx;
      if (isMarketStall) {
        tmpColor.set(STALL_CRATE_TONES[toneIdx]);
      }

      for (let pi = 0; pi < parts.length; pi++) {
        const instMesh = meshRefs.current[pi];
        if (!instMesh) continue;
        finalMat.multiplyMatrices(parentMat, parts[pi].localMatrix);
        instMesh.setMatrixAt(i, finalMat);
        if (resolvedMaterials.cratePartFlags[pi]) {
          instMesh.setColorAt(i, tmpColor);
        }
      }
    }

    for (let pi = 0; pi < parts.length; pi++) {
      const instMesh = meshRefs.current[pi];
      if (!instMesh) continue;
      instMesh.instanceMatrix.needsUpdate = true;
      if (resolvedMaterials.cratePartFlags[pi] && instMesh.instanceColor) {
        instMesh.instanceColor.needsUpdate = true;
      }
    }
  }, [items, count, parts, dimensions, scaleMode, dimKey, modelKey, resolvedMaterials]);

  if (count === 0) return null;

  return (
    <group name={`glb-instanced-${modelKey}`}>
      {parts.map((part, idx) => (
        <instancedMesh
          key={`${modelKey}-${part.name}-${idx}-${count}`}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          args={[part.geometry, resolvedMaterials.mats[idx], count]}
          castShadow={!part.isContactAo}
          receiveShadow={!part.isContactAo}
          renderOrder={part.isContactAo ? 1 : 0}
        />
      ))}
    </group>
  );
}

/** Build unit New Jersey concrete barrier profile extruded along X (length=1, width=1, height=1) */
function createJerseyBarrierGeom(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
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
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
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
    const def = getMetricDim(dimensions, 'jersey_barrier', {
      length: 3.0,
      width: 0.6,
      height: 0.9,
    });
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
      <instancedMesh
        key={`jb-body-${count}`}
        ref={bodyRef}
        args={[geom, undefined, count]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={palette.barrierConcrete} roughness={0.86} />
      </instancedMesh>
      <instancedMesh key={`jb-marker-${count}`} ref={markerRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color={palette.ehmi}
          emissive={palette.ehmi}
          emissiveIntensity={0.45}
        />
      </instancedMesh>
    </group>
  );
}

/** Pulsing double-amber hazard beacons on crashed vehicles (color_variant === 'crash_hazard'), zero material.clone() in useFrame */
function CrashHazardLightsInstanced({
  items,
  roadGeometry,
  dimensions,
}: {
  items: StaticProp[];
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
}) {
  const count = items.length;
  const beaconRef = useRef<THREE.InstancedMesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  useLayoutEffect(() => {
    if (count === 0 || !beaconRef.current) return;
    const m = new THREE.Matrix4();
    items.forEach((p, i) => {
      const def = getMetricDim(dimensions, p.type, {
        length: 4.55,
        width: 1.85,
        height: 1.5,
      });
      const L = p.length ?? def.length;
      const W = p.width ?? def.width;
      const H = p.height ?? def.height;
      const yLamp = Math.min(0.88, H * 0.44);
      const corners: [number, number, number][] = [
        [L * 0.48, yLamp, -W * 0.41],
        [L * 0.48, yLamp, W * 0.41],
        [-L * 0.48, yLamp, -W * 0.41],
        [-L * 0.48, yLamp, W * 0.41],
      ];
      corners.forEach((cPos, ci) => {
        composePropMatrix(m, p, cPos, [0.12, 0.08, 0.14], undefined, roadGeometry);
        beaconRef.current?.setMatrixAt(i * 4 + ci, m);
      });
    });
    beaconRef.current.instanceMatrix.needsUpdate = true;
  }, [items, count, roadGeometry, dimensions]);

  useFrame(() => {
    if (!matRef.current || count === 0) return;
    const simT = useSimStore.getState().liveFrame?.t ?? 0;
    const on = computeGlobalBlinkPhase(simT);
    matRef.current.emissiveIntensity = on ? 2.6 : 0.18;
  });

  if (count === 0) return null;
  return (
    <instancedMesh
      key={`crash-hazard-lights-${count}`}
      ref={beaconRef}
      args={[undefined, undefined, count * 4]}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial
        ref={matRef}
        color="#FFAA2B"
        emissive="#FF9618"
        emissiveIntensity={2.4}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/** Authentic Taiwan roadside red reflective warning triangles (color_variant === 'warning_triangle') */
function WarningTrianglesInstanced({
  items,
  roadGeometry,
}: {
  items: StaticProp[];
  roadGeometry?: RoadGeometry | null;
}) {
  const count = items.length;
  const frameRef = useRef<THREE.InstancedMesh>(null);
  const baseRef = useRef<THREE.InstancedMesh>(null);

  const triGeom = useMemo(() => {
    const outer = new THREE.Shape();
    outer.moveTo(0, 0.46);
    outer.lineTo(-0.26, 0.02);
    outer.lineTo(0.26, 0.02);
    outer.closePath();
    const hole = new THREE.Path();
    hole.moveTo(0, 0.34);
    hole.lineTo(-0.15, 0.09);
    hole.lineTo(0.15, 0.09);
    hole.closePath();
    outer.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(outer, { depth: 0.035, bevelEnabled: false });
    g.translate(0, 0, -0.0175);
    g.rotateY(Math.PI / 2); // face along -X toward oncoming traffic
    g.computeVertexNormals();
    return g;
  }, []);

  useEffect(() => () => triGeom.dispose(), [triGeom]);

  useLayoutEffect(() => {
    if (count === 0) return;
    const m = new THREE.Matrix4();
    items.forEach((p, i) => {
      composePropMatrix(m, p, [0, 0.02, 0], [1, 1, 1], undefined, roadGeometry);
      frameRef.current?.setMatrixAt(i, m);
      composePropMatrix(m, p, [0, 0.018, 0], [0.16, 0.035, 0.56], undefined, roadGeometry);
      baseRef.current?.setMatrixAt(i, m);
    });
    if (frameRef.current) frameRef.current.instanceMatrix.needsUpdate = true;
    if (baseRef.current) baseRef.current.instanceMatrix.needsUpdate = true;
  }, [items, count, roadGeometry]);

  if (count === 0) return null;
  return (
    <group name="warning-triangles-instanced">
      <instancedMesh
        key={`warn-tri-frame-${count}`}
        ref={frameRef}
        args={[triGeom, undefined, count]}
        castShadow
      >
        <meshStandardMaterial
          color="#E63B2E"
          emissive="#D92D20"
          emissiveIntensity={1.25}
          roughness={0.35}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh
        key={`warn-tri-base-${count}`}
        ref={baseRef}
        args={[undefined, undefined, count]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#2A2D34" roughness={0.82} />
      </instancedMesh>
    </group>
  );
}

/** Instanced batch for Highway Sound Walls, Gantries, Arcade Pillars, Garage Pillars, Guardrails, Trees */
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
  roadGeometry,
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
  roadGeometry?: RoadGeometry | null;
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
  const treeBranchRef = useRef<THREE.InstancedMesh>(null);
  const treeCanopyRef = useRef<THREE.InstancedMesh>(null);
  const treeCanopyLightRef = useRef<THREE.InstancedMesh>(null);
  const treeShadowRef = useRef<THREE.InstancedMesh>(null);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  useFrame((state) => {
    if (arrowLedMatRef.current) {
      const pulse = Math.sin(state.clock.elapsedTime * 6.5) > -0.15;
      arrowLedMatRef.current.emissiveIntensity = pulse ? 1.8 : 0.2;
    }
  });

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();

    if (soundWalls.length > 0) {
      const def = getMetricDim(dimensions, 'sound_wall', {
        length: 6.0,
        width: 0.3,
        height: 3.2,
      });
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

    if (gantries.length > 0) {
      const def = getMetricDim(dimensions, 'gantry', {
        length: 1.2,
        width: 14.0,
        height: 6.2,
      });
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
        composePropMatrix(
          m,
          p,
          [L * 0.32, H - 0.5, 0],
          [0.12, 1.35, Math.min(W * 0.46, 5.2)]
        );
        gantrySignRef.current?.setMatrixAt(i, m);
      });
      [gantryPillarRef, gantryBeamRef, gantrySignRef].forEach((r) => {
        if (r.current) r.current.instanceMatrix.needsUpdate = true;
      });
    }

    if (arcadePillars.length > 0) {
      const def = getMetricDim(dimensions, 'arcade_pillar', {
        length: 0.65,
        width: 0.65,
        height: 3.4,
      });
      arcadePillars.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.5, 0], [L, H, W]);
        arcadeRef.current?.setMatrixAt(i, m);
      });
      if (arcadeRef.current) arcadeRef.current.instanceMatrix.needsUpdate = true;
    }

    if (garagePillars.length > 0) {
      const def = getMetricDim(dimensions, 'garage_pillar', {
        length: 0.7,
        width: 0.7,
        height: 2.9,
      });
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
      if (garageHazardRef.current)
        garageHazardRef.current.instanceMatrix.needsUpdate = true;
    }

    if (guardrails.length > 0) {
      const def = getMetricDim(dimensions, 'guardrail', {
        length: 4.0,
        width: 0.35,
        height: 0.85,
      });
      guardrails.forEach((p, i) => {
        const L = p.length ?? def.length;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H * 0.72, 0], [L, 0.28, 0.12], undefined, roadGeometry);
        railBeamRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [-L * 0.36, H * 0.42, 0], [0.1, H * 0.84, 0.1], undefined, roadGeometry);
        railPostRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [L * 0.36, H * 0.42, 0], [0.1, H * 0.84, 0.1], undefined, roadGeometry);
        railPostRef.current?.setMatrixAt(i * 2 + 1, m);
      });
      if (railBeamRef.current) railBeamRef.current.instanceMatrix.needsUpdate = true;
      if (railPostRef.current) railPostRef.current.instanceMatrix.needsUpdate = true;
    }

    if (busShelters.length > 0) {
      const def = getMetricDim(dimensions, 'bus_shelter', {
        length: 4.2,
        width: 1.6,
        height: 2.55,
      });
      busShelters.forEach((p, i) => {
        const L = p.length ?? def.length;
        const W = p.width ?? def.width;
        const H = p.height ?? def.height;
        composePropMatrix(m, p, [0, H - 0.08, 0], [L, 0.14, W]);
        shelterFrameRef.current?.setMatrixAt(i * 2, m);
        composePropMatrix(m, p, [0, 0.46, -W * 0.24], [L * 0.72, 0.1, 0.44]);
        shelterFrameRef.current?.setMatrixAt(i * 2 + 1, m);
        composePropMatrix(m, p, [0, H * 0.5, -W * 0.44], [L * 0.94, H * 0.92, 0.07]);
        shelterGlassRef.current?.setMatrixAt(i, m);
      });
      if (shelterFrameRef.current)
        shelterFrameRef.current.instanceMatrix.needsUpdate = true;
      if (shelterGlassRef.current)
        shelterGlassRef.current.instanceMatrix.needsUpdate = true;
    }

    if (barricades.length > 0) {
      const def = getMetricDim(dimensions, 'barricade', {
        length: 1.8,
        width: 0.5,
        height: 1.1,
      });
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

    if (arrowBoards.length > 0) {
      const def = getMetricDim(dimensions, 'arrow_board', {
        length: 1.6,
        width: 1.1,
        height: 2.3,
      });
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
      if (arrowFrameRef.current)
        arrowFrameRef.current.instanceMatrix.needsUpdate = true;
      if (arrowLedRef.current) arrowLedRef.current.instanceMatrix.needsUpdate = true;
    }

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
        composePropMatrix(m, p, [0, H * 0.5, 0], [0.05, H, 0.05], undefined, roadGeometry);
        mirrorPoleRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0.08, H - 0.12, 0], [0.14, R * 2.1, R * 2.1], undefined, roadGeometry);
        mirrorHoodRef.current?.setMatrixAt(i, m);
        composePropMatrix(m, p, [0.14, H - 0.12, 0], [0.08, R * 1.85, R * 1.85], undefined, roadGeometry);
        mirrorGlassRef.current?.setMatrixAt(i, m);
      });
      [mirrorPoleRef, mirrorHoodRef, mirrorGlassRef].forEach((r) => {
        if (r.current) r.current.instanceMatrix.needsUpdate = true;
      });
    }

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
        const yawBase = hashPropUnit(p, i, 701) * Math.PI * 2;
        const pYaw: StaticProp = { ...p, heading: yawBase };

        // Tapered main trunk
        composePropMatrix(
          m,
          pYaw,
          [0, H * 0.25, 0],
          [def.pole_radius * 0.92, H * 0.50, def.pole_radius * 0.92],
          undefined,
          roadGeometry
        );
        treeTrunkRef.current?.setMatrixAt(i, m);

        // Two angled secondary branches splitting out toward upper crown
        composePropMatrix(
          m,
          pYaw,
          [R * 0.22, H * 0.48, R * 0.08],
          [def.pole_radius * 0.46, H * 0.28, def.pole_radius * 0.46],
          [0.14, 0, -0.52],
          roadGeometry
        );
        treeBranchRef.current?.setMatrixAt(i * 2, m);

        composePropMatrix(
          m,
          pYaw,
          [-R * 0.20, H * 0.45, -R * 0.14],
          [def.pole_radius * 0.42, H * 0.25, def.pole_radius * 0.42],
          [-0.22, 0.3, 0.48],
          roadGeometry
        );
        treeBranchRef.current?.setMatrixAt(i * 2 + 1, m);

        // Lower / core 2 dark-olive foliage clusters (staggered asymmetrical crown)
        composePropMatrix(
          m,
          pYaw,
          [-R * 0.26, H * 0.62, R * 0.18],
          [R * 0.72, H * 0.27, R * 0.68],
          [0.12, 0.6, -0.08],
          roadGeometry
        );
        treeCanopyRef.current?.setMatrixAt(i * 2, m);

        composePropMatrix(
          m,
          pYaw,
          [R * 0.30, H * 0.59, -R * 0.20],
          [R * 0.68, H * 0.24, R * 0.64],
          [-0.1, 1.4, 0.14],
          roadGeometry
        );
        treeCanopyRef.current?.setMatrixAt(i * 2 + 1, m);

        // Upper 2 sun-kissed slightly lighter foliage clusters
        composePropMatrix(
          m,
          pYaw,
          [R * 0.06, H * 0.78, R * 0.04],
          [R * 0.66, H * 0.26, R * 0.64],
          [0.08, 2.1, 0.06],
          roadGeometry
        );
        treeCanopyLightRef.current?.setMatrixAt(i * 2, m);

        composePropMatrix(
          m,
          pYaw,
          [-R * 0.16, H * 0.70, -R * 0.24],
          [R * 0.54, H * 0.22, R * 0.52],
          [-0.14, 0.9, -0.1],
          roadGeometry
        );
        treeCanopyLightRef.current?.setMatrixAt(i * 2 + 1, m);

        composePropMatrix(
          m,
          pYaw,
          [0, 0.008, 0],
          [R * 2.35, R * 2.35, 1],
          [-Math.PI / 2, 0, 0],
          roadGeometry
        );
        treeShadowRef.current?.setMatrixAt(i, m);
      });
      [
        treeTrunkRef,
        treeBranchRef,
        treeCanopyRef,
        treeCanopyLightRef,
        treeShadowRef,
      ].forEach((r) => {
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
    roadGeometry,
    dimensions,
  ]);

  return (
    <group name="architectural-structures-instanced">
      {soundWalls.length > 0 && (
        <>
          <instancedMesh
            key={`sw-panel-${soundWalls.length}`}
            ref={swPanelRef}
            args={[undefined, undefined, soundWalls.length]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.soundWallPanel}
              roughness={0.82}
              metalness={0.14}
            />
          </instancedMesh>
          <instancedMesh
            key={`sw-baffle-${soundWalls.length}`}
            ref={swBaffleRef}
            args={[undefined, undefined, soundWalls.length]}
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshPhysicalMaterial
              color={palette.busShelterGlass}
              transparent
              opacity={0.45}
              roughness={0.18}
              metalness={0.2}
            />
          </instancedMesh>
        </>
      )}

      {gantries.length > 0 && (
        <>
          <instancedMesh
            key={`gantry-pillar-${gantries.length}`}
            ref={gantryPillarRef}
            args={[undefined, undefined, gantries.length * 2]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.gantrySteel}
              roughness={0.52}
              metalness={0.5}
            />
          </instancedMesh>
          <instancedMesh
            key={`gantry-beam-${gantries.length}`}
            ref={gantryBeamRef}
            args={[undefined, undefined, gantries.length]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.gantrySteel}
              roughness={0.5}
              metalness={0.52}
            />
          </instancedMesh>
          <instancedMesh
            key={`gantry-sign-${gantries.length}`}
            ref={gantrySignRef}
            args={[undefined, undefined, gantries.length]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.gantrySign}
              roughness={0.58}
              metalness={0.1}
            />
          </instancedMesh>
        </>
      )}

      {arcadePillars.length > 0 && (
        <instancedMesh
          key={`arcade-${arcadePillars.length}`}
          ref={arcadeRef}
          args={[undefined, undefined, arcadePillars.length]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color={palette.arcadePillar} roughness={0.86} />
        </instancedMesh>
      )}

      {garagePillars.length > 0 && (
        <>
          <instancedMesh
            key={`garage-${garagePillars.length}`}
            ref={garageRef}
            args={[undefined, undefined, garagePillars.length]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.garagePillar} roughness={0.86} />
          </instancedMesh>
          <instancedMesh
            key={`garage-hazard-${garagePillars.length}`}
            ref={garageHazardRef}
            args={[undefined, undefined, garagePillars.length]}
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.garageHazardYellow}
              roughness={0.62}
            />
          </instancedMesh>
        </>
      )}

      {guardrails.length > 0 && (
        <>
          <instancedMesh
            key={`rail-beam-${guardrails.length}`}
            ref={railBeamRef}
            args={[undefined, undefined, guardrails.length]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.guardrailSteel}
              roughness={0.45}
              metalness={0.62}
            />
          </instancedMesh>
          <instancedMesh
            key={`rail-post-${guardrails.length}`}
            ref={railPostRef}
            args={[undefined, undefined, guardrails.length * 2]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.gantrySteel}
              roughness={0.55}
              metalness={0.5}
            />
          </instancedMesh>
        </>
      )}

      {busShelters.length > 0 && (
        <>
          <instancedMesh
            key={`shelter-frame-${busShelters.length}`}
            ref={shelterFrameRef}
            args={[undefined, undefined, busShelters.length * 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.busShelterFrame}
              roughness={0.55}
              metalness={0.4}
            />
          </instancedMesh>
          <instancedMesh
            key={`shelter-glass-${busShelters.length}`}
            ref={shelterGlassRef}
            args={[undefined, undefined, busShelters.length]}
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshPhysicalMaterial
              color={palette.busShelterGlass}
              transparent
              opacity={0.58}
              roughness={0.14}
              metalness={0.25}
            />
          </instancedMesh>
        </>
      )}

      {barricades.length > 0 && (
        <>
          <instancedMesh
            key={`bar-board-${barricades.length}`}
            ref={barBoardRef}
            args={[undefined, undefined, barricades.length]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.barricadeYellow} roughness={0.6} />
          </instancedMesh>
          <instancedMesh
            key={`bar-leg-${barricades.length}`}
            ref={barLegRef}
            args={[undefined, undefined, barricades.length * 2]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color={palette.barricadeDark} roughness={0.8} />
          </instancedMesh>
        </>
      )}

      {arrowBoards.length > 0 && (
        <>
          <instancedMesh
            key={`arrow-frame-${arrowBoards.length}`}
            ref={arrowFrameRef}
            args={[undefined, undefined, arrowBoards.length * 2]}
            castShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color={palette.arrowBoardFrame}
              roughness={0.7}
              metalness={0.25}
            />
          </instancedMesh>
          <instancedMesh
            key={`arrow-led-${arrowBoards.length}`}
            ref={arrowLedRef}
            args={[undefined, undefined, arrowBoards.length]}
          >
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
          <instancedMesh
            key={`mirror-pole-${convexMirrors.length}`}
            ref={mirrorPoleRef}
            args={[undefined, undefined, convexMirrors.length]}
            castShadow
          >
            <cylinderGeometry args={[1, 1, 1, 8]} />
            <meshStandardMaterial
              color={palette.gantrySteel}
              roughness={0.55}
              metalness={0.5}
            />
          </instancedMesh>
          <instancedMesh
            key={`mirror-hood-${convexMirrors.length}`}
            ref={mirrorHoodRef}
            args={[undefined, undefined, convexMirrors.length]}
            castShadow
          >
            <sphereGeometry args={[0.5, 14, 12]} />
            <meshStandardMaterial color={palette.mirrorHood} roughness={0.55} />
          </instancedMesh>
          <instancedMesh
            key={`mirror-glass-${convexMirrors.length}`}
            ref={mirrorGlassRef}
            args={[undefined, undefined, convexMirrors.length]}
          >
            <sphereGeometry args={[0.5, 14, 12]} />
            <meshStandardMaterial
              color="#E6EEF8"
              roughness={0.06}
              metalness={0.95}
            />
          </instancedMesh>
        </>
      )}

      {trees.length > 0 && (
        <>
          <instancedMesh
            key={`tree-shadow-${trees.length}`}
            ref={treeShadowRef}
            args={[undefined, undefined, trees.length]}
          >
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial
              map={shadowTex ?? undefined}
              color="#000000"
              transparent
              opacity={0.32}
              depthWrite={false}
            />
          </instancedMesh>
          <instancedMesh
            key={`tree-trunk-${trees.length}`}
            ref={treeTrunkRef}
            args={[undefined, undefined, trees.length]}
            castShadow
            receiveShadow
          >
            <cylinderGeometry args={[0.72, 1.12, 1, 10]} />
            <meshStandardMaterial color={palette.treeTrunk} roughness={0.92} />
          </instancedMesh>
          <instancedMesh
            key={`tree-branch-${trees.length}`}
            ref={treeBranchRef}
            args={[undefined, undefined, trees.length * 2]}
            castShadow
            receiveShadow
          >
            <cylinderGeometry args={[0.55, 0.92, 1, 8]} />
            <meshStandardMaterial color={palette.treeTrunk} roughness={0.92} />
          </instancedMesh>
          <instancedMesh
            key={`tree-canopy-${trees.length}`}
            ref={treeCanopyRef}
            args={[undefined, undefined, trees.length * 2]}
            castShadow
            receiveShadow
          >
            <icosahedronGeometry args={[1, 1]} />
            <meshStandardMaterial
              color={palette.treeFoliage}
              roughness={0.88}
              flatShading
            />
          </instancedMesh>
          <instancedMesh
            key={`tree-canopy-light-${trees.length}`}
            ref={treeCanopyLightRef}
            args={[undefined, undefined, trees.length * 2]}
            castShadow
            receiveShadow
          >
            <icosahedronGeometry args={[1, 1]} />
            <meshStandardMaterial
              color={palette.treeFoliage}
              emissive="#18261A"
              emissiveIntensity={0.22}
              roughness={0.84}
              flatShading
            />
          </instancedMesh>
        </>
      )}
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
        <boxGeometry
          args={[Math.max(0.4, L - 0.35), 0.04, Math.max(0.4, W - 0.35)]}
        />
        <meshStandardMaterial color={palette.islandFill} roughness={0.94} />
      </mesh>
    </group>
  );
}

export function StreetPropsInstanced({
  props,
  roadGeometry,
  dimensions,
  palette,
  climate,
  theme,
  variantKey = '',
}: StreetPropsInstancedProps) {
  const resolvedTheme = useMemo(
    () => inferThemeFromPalette(palette, theme),
    [palette, theme]
  );
  const grouped = useMemo(() => {
    const g = {
      // GLB-driven repeated Taiwan props
      stall: [] as StaticProp[],
      night_stall: [] as StaticProp[],
      umbrella: [] as StaticProp[],
      cone: [] as StaticProp[],
      warning_triangle: [] as StaticProp[],
      utility_pole_box: [] as StaticProp[],
      // GLB-driven parked vehicles (separated by exact GLB asset)
      parked_sedan: [] as StaticProp[],
      parked_suv: [] as StaticProp[],
      parked_taxi: [] as StaticProp[],
      parked_bus: [] as StaticProp[],
      parked_work_truck: [] as StaticProp[],
      parked_heavy_truck: [] as StaticProp[],
      parked_garbage_truck: [] as StaticProp[],
      crash_hazard_vehicles: [] as StaticProp[],
      // Architectural structures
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
    };

    for (const prop of props) {
      const t = prop.type as string;
      if (isRoadsideHazardStaticProp(prop)) {
        g.crash_hazard_vehicles.push(prop);
      }
      switch (t) {
        case 'stall':
          g.stall.push(prop);
          break;
        case 'night_stall':
          g.night_stall.push(prop);
          break;
        case 'umbrella':
          g.umbrella.push(prop);
          break;
        case 'cone':
          if (prop.color_variant === 'warning_triangle') {
            g.warning_triangle.push(prop);
          } else {
            g.cone.push(prop);
          }
          break;
        case 'utility_pole_box':
          g.utility_pole_box.push(prop);
          break;
        case 'sedan':
          g.parked_sedan.push(prop);
          break;
        case 'suv':
          g.parked_suv.push(prop);
          break;
        case 'taxi':
          g.parked_taxi.push(prop);
          break;
        case 'bus':
          g.parked_bus.push(prop);
          break;
        case 'work_truck':
          g.parked_work_truck.push(prop);
          break;
        case 'heavy_truck':
          g.parked_heavy_truck.push(prop);
          break;
        case 'garbage_truck':
          g.parked_garbage_truck.push(prop);
          break;
        case 'jersey_barrier':
          g.jersey_barrier.push(prop);
          break;
        case 'sound_wall':
          g.sound_wall.push(prop);
          break;
        case 'gantry':
          g.gantry.push(prop);
          break;
        case 'arcade_pillar':
          g.arcade_pillar.push(prop);
          break;
        case 'bus_shelter':
          g.bus_shelter.push(prop);
          break;
        case 'barricade':
          g.barricade.push(prop);
          break;
        case 'arrow_board':
          g.arrow_board.push(prop);
          break;
        case 'garage_pillar':
          g.garage_pillar.push(prop);
          break;
        case 'convex_mirror':
          g.convex_mirror.push(prop);
          break;
        case 'guardrail':
          g.guardrail.push(prop);
          break;
        case 'tree':
          g.tree.push(prop);
          break;
        case 'island':
          g.island.push(prop);
          break;
        default:
          break;
      }
    }
    return g;
  }, [props]);

  const lit = isHeadlightsOn(climate.time_of_day, climate.weather);

  return (
    <group key={`props-root-${variantKey}`} name="street-props-instanced-root">
      {/* 100% GLB-backed InstancedMesh Taiwan signature street props */}
      {grouped.stall.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="market_stall"
          items={grouped.stall}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="prop_fit"
          dimKey="stall"
        />
      )}
      {grouped.night_stall.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="night_stall"
          items={grouped.night_stall}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          lit={lit}
          scaleMode="prop_fit"
          dimKey="night_stall"
        />
      )}
      {grouped.umbrella.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="market_umbrella"
          items={grouped.umbrella}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_radius"
          dimKey="umbrella"
        />
      )}
      {grouped.cone.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="traffic_cone"
          items={grouped.cone}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.warning_triangle.length > 0 && (
        <WarningTrianglesInstanced
          items={grouped.warning_triangle}
          roadGeometry={roadGeometry}
        />
      )}
      {grouped.utility_pole_box.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="utility_pole_box"
          items={grouped.utility_pole_box}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}

      {/* 100% GLB-backed InstancedMesh parked vehicles */}
      {grouped.parked_sedan.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="sedan"
          items={grouped.parked_sedan}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.parked_suv.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="suv"
          items={grouped.parked_suv}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.parked_taxi.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="taxi_tw"
          items={grouped.parked_taxi}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.parked_bus.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="bus_city"
          items={grouped.parked_bus}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.parked_work_truck.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="work_truck"
          items={grouped.parked_work_truck}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}
      {grouped.parked_heavy_truck.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="work_truck"
          items={grouped.parked_heavy_truck}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="prop_fit"
          dimKey="heavy_truck"
        />
      )}
      {grouped.parked_garbage_truck.length > 0 && (
        <GlbPropInstancedGroup
          modelKey="garbage_truck"
          items={grouped.parked_garbage_truck}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={resolvedTheme}
          scaleMode="uniform_unit"
        />
      )}

      {/* Pulsing double-amber hazard beacons on crashed vehicles */}
      {grouped.crash_hazard_vehicles.length > 0 && (
        <CrashHazardLightsInstanced
          items={grouped.crash_hazard_vehicles}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
        />
      )}

      {/* Crisp architectural structures in InstancedMesh */}
      <JerseyBarriersInstanced
        items={grouped.jersey_barrier}
        dimensions={dimensions}
        palette={palette}
      />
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
        roadGeometry={roadGeometry}
        dimensions={dimensions}
        palette={palette}
        lit={lit}
      />
      {grouped.island.map((prop) => (
        <IslandProp key={prop.id} prop={prop} palette={palette} />
      ))}
    </group>
  );
}
