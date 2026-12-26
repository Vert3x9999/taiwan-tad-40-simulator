import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  EntityType,
  HoveredEntity,
  SimEntityState,
  SimFrame,
  TrajectoryActor,
} from '../../types/tad';
import { physToThree } from '../coords';
import { getMetricDim, hashId, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { useSimStore } from '../../store/simStore';

export interface VehicleModelsProps {
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  onHoverEntity: (info: HoveredEntity | null) => void;
}

const VRU_TYPES = new Set<EntityType>([
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
  'flagger',
  'crossing_guard',
]);

export function isVehicleEntityType(type: EntityType): boolean {
  return !VRU_TYPES.has(type);
}

/** Shared soft radial AO ground shadow texture */
let cachedShadowTex: THREE.CanvasTexture | null = null;
export function getSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedShadowTex) return cachedShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.34)');
  grad.addColorStop(0.84, 'rgba(0,0,0,0.09)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  cachedShadowTex = new THREE.CanvasTexture(canvas);
  return cachedShadowTex;
}

/** Shared soft trapezoidal warm headlight ground beam cone texture */
let cachedBeamTex: THREE.CanvasTexture | null = null;
function getHeadlightBeamTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedBeamTex) return cachedBeamTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  // Twin soft headlight cones fanning from left (x=0, vehicle front) to right (x=128)
  const drawCone = (cy: number) => {
    const grad = ctx.createLinearGradient(0, cy, 128, cy);
    grad.addColorStop(0, 'rgba(255,244,214,0.82)');
    grad.addColorStop(0.32, 'rgba(255,242,210,0.36)');
    grad.addColorStop(0.75, 'rgba(230,238,255,0.12)');
    grad.addColorStop(1, 'rgba(220,235,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, cy - 8);
    ctx.lineTo(128, cy - 42);
    ctx.lineTo(128, cy + 42);
    ctx.lineTo(0, cy + 8);
    ctx.closePath();
    ctx.fill();
  };
  drawCone(42);
  drawCone(86);
  cachedBeamTex = new THREE.CanvasTexture(canvas);
  return cachedBeamTex;
}

/** Soft forward headlight ground cone pool rendered when headlights are active */
function HeadlightGroundCone({
  length,
  width,
  strong,
}: {
  length: number;
  width: number;
  strong: boolean;
}) {
  const beamTex = useMemo(() => getHeadlightBeamTexture(), []);
  const reach = strong ? 8.2 : 6.0;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[length * 0.5 + reach * 0.5 - 0.1, 0.019, 0]}
      renderOrder={1}
    >
      <planeGeometry args={[reach, Math.max(width * 2.1, 3.6)]} />
      <meshBasicMaterial
        map={beamTex ?? undefined}
        color="#FFF5DC"
        transparent
        opacity={strong ? 0.52 : 0.24}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
}

/** Sculpted Tesla Model 3/Y fastback side-profile extruded along Z, facing local +X */
export function createFastbackGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL * 0.96, H * 0.16);
  s.lineTo(hL * 0.94, H * 0.16);
  s.lineTo(hL, H * 0.28);
  s.lineTo(hL * 0.96, H * 0.44); // sculpted aero nose
  s.lineTo(hL * 0.82, H * 0.52);
  s.lineTo(hL * 0.44, H * 0.57); // hood crease
  s.lineTo(hL * 0.14, H * 0.95); // raked windshield
  s.lineTo(-hL * 0.22, H * 0.99); // glass apex
  s.lineTo(-hL * 0.72, H * 0.68); // fastback sweep
  s.lineTo(-hL * 0.96, H * 0.59); // ducktail lip
  s.lineTo(-hL, H * 0.34);
  s.closePath();

  const extrudeDepth = W * 0.86;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.055,
    bevelSize: 0.04,
    bevelSegments: 3,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted 3-box sedan profile facing local +X */
export function createSedanGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL * 0.96, H * 0.17);
  s.lineTo(hL * 0.95, H * 0.17);
  s.lineTo(hL, H * 0.34);
  s.lineTo(hL * 0.93, H * 0.5);
  s.lineTo(hL * 0.45, H * 0.57);
  s.lineTo(hL * 0.18, H * 0.95);
  s.lineTo(-hL * 0.32, H * 0.96);
  s.lineTo(-hL * 0.6, H * 0.61);
  s.lineTo(-hL * 0.96, H * 0.57);
  s.lineTo(-hL, H * 0.33);
  s.closePath();

  const extrudeDepth = W * 0.85;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.05,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted 2-box crossover SUV profile facing local +X */
export function createSuvGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL * 0.96, H * 0.18);
  s.lineTo(hL * 0.95, H * 0.18);
  s.lineTo(hL, H * 0.36);
  s.lineTo(hL * 0.94, H * 0.54);
  s.lineTo(hL * 0.46, H * 0.6);
  s.lineTo(hL * 0.2, H * 0.96);
  s.lineTo(-hL * 0.64, H * 0.96);
  s.lineTo(-hL * 0.92, H * 0.68);
  s.lineTo(-hL, H * 0.42);
  s.closePath();

  const extrudeDepth = W * 0.86;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.05,
    bevelSize: 0.038,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted high-roof ambulance / van profile facing local +X */
function createHighRoofVanGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL * 0.97, H * 0.14);
  s.lineTo(hL * 0.96, H * 0.14);
  s.lineTo(hL, H * 0.34);
  s.lineTo(hL * 0.92, H * 0.52);
  s.lineTo(hL * 0.68, H * 0.88);
  s.lineTo(hL * 0.52, H * 0.96);
  s.lineTo(-hL * 0.94, H * 0.96);
  s.lineTo(-hL, H * 0.88);
  s.lineTo(-hL, H * 0.22);
  s.closePath();

  const extrudeDepth = W * 0.88;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted aerodynamic Taiwan city bus profile facing local +X */
function createCityBusGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL * 0.98, H * 0.11);
  s.lineTo(hL * 0.97, H * 0.11);
  s.lineTo(hL, H * 0.22);
  s.lineTo(hL * 0.98, H * 0.86);
  s.lineTo(hL * 0.91, H * 0.96);
  s.lineTo(-hL * 0.95, H * 0.96);
  s.lineTo(-hL, H * 0.88);
  s.lineTo(-hL, H * 0.18);
  s.closePath();

  const extrudeDepth = W * 0.9;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.038,
    bevelSize: 0.045,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted forward-control truck cab profile facing local +X */
function createTruckCabGeometry(cabLen: number, W: number, H: number): THREE.ExtrudeGeometry {
  const hL = cabLen * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hL, H * 0.2);
  s.lineTo(hL * 0.95, H * 0.2);
  s.lineTo(hL, H * 0.38);
  s.lineTo(hL * 0.95, H * 0.62);
  s.lineTo(hL * 0.72, H * 0.96);
  s.lineTo(-hL * 0.92, H * 0.96);
  s.lineTo(-hL, H * 0.88);
  s.closePath();

  const extrudeDepth = W * 0.88;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Sculpted wheel assembly with dark wheel-well arch, tire & alloy rim */
function WheelWithArch({
  x,
  z,
  radius,
  width,
  palette,
  steerRef,
}: {
  x: number;
  z: number;
  radius: number;
  width: number;
  palette: ScenePalette;
  steerRef?: (el: THREE.Group | null) => void;
}) {
  const insetSign = z >= 0 ? -1 : 1;
  return (
    <group position={[x, radius, z]}>
      {/* Recessed dark wheel-well arch backing */}
      <mesh
        position={[0, 0.03, insetSign * (width * 0.34)]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <cylinderGeometry args={[radius * 1.14, radius * 1.14, width * 0.65, 16, 1, false, 0, Math.PI]} />
        <meshStandardMaterial color={palette.wheelArch} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      <group ref={steerRef}>
        {/* Tire */}
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[radius, radius, width, 18]} />
          <meshStandardMaterial color={palette.tire} roughness={0.9} metalness={0.05} />
        </mesh>
        {/* Metallic alloy rim */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[radius * 0.58, radius * 0.58, width + 0.018, 12]} />
          <meshStandardMaterial color={palette.rim} roughness={0.35} metalness={0.62} />
        </mesh>
        {/* Center lug cap */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[radius * 0.2, radius * 0.2, width + 0.026, 10]} />
          <meshStandardMaterial color={palette.egoTrim} roughness={0.45} metalness={0.5} />
        </mesh>
      </group>
    </group>
  );
}

/** Soft AO ground shadow decal placed directly under a vehicle */
function GroundContactShadow({ length, width, opacity = 0.52 }: { length: number; width: number; opacity?: number }) {
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, 0]}>
      <planeGeometry args={[length * 1.18, width * 1.24]} />
      <meshBasicMaterial
        map={shadowTex ?? undefined}
        color="#000000"
        transparent
        opacity={opacity}
        depthWrite={false}
      />
    </mesh>
  );
}

/** Tesla FSD-style Planned Path Ribbon on the ground ahead of EGO */
function EgoPlannedPathRibbon({
  egoLength,
  egoWidth,
  palette,
  stateRef,
}: {
  egoLength: number;
  egoWidth: number;
  palette: ScenePalette;
  stateRef: React.MutableRefObject<SimEntityState | null>;
}) {
  const SEGMENTS = 18;
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  const ribbonGeom = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array((SEGMENTS + 1) * 2 * 3);
    const uvs = new Float32Array((SEGMENTS + 1) * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      const v = i / SEGMENTS;
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;
      if (i < SEGMENTS) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    return geom;
  }, []);

  const alphaTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Vertical gradient along path length (flipY=true => v=0 samples bottom y=128 near bumper, v=1 samples top y=0 at far tip)
    const gradY = ctx.createLinearGradient(0, 128, 0, 0);
    gradY.addColorStop(0, 'rgba(255,255,255,0.0)');
    gradY.addColorStop(0.08, 'rgba(255,255,255,0.92)');
    gradY.addColorStop(0.58, 'rgba(255,255,255,0.52)');
    gradY.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = gradY;
    ctx.fillRect(0, 0, 64, 128);
    // Subtle lateral soft edge feathering
    ctx.globalCompositeOperation = 'destination-in';
    const gradX = ctx.createLinearGradient(0, 0, 64, 0);
    gradX.addColorStop(0, 'rgba(255,255,255,0.0)');
    gradX.addColorStop(0.14, 'rgba(255,255,255,1.0)');
    gradX.addColorStop(0.5, 'rgba(255,255,255,0.82)');
    gradX.addColorStop(0.86, 'rgba(255,255,255,1.0)');
    gradX.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = gradX;
    ctx.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => ribbonGeom.dispose(), [ribbonGeom]);
  useEffect(() => () => alphaTex?.dispose(), [alphaTex]);

  const colorProceed = useMemo(() => new THREE.Color(palette.pathProceed), [palette.pathProceed]);
  const colorYield = useMemo(() => new THREE.Color(palette.pathYield), [palette.pathYield]);
  const colorDeadlock = useMemo(() => new THREE.Color(palette.pathDeadlock), [palette.pathDeadlock]);

  useFrame((_, delta) => {
    const ent = stateRef.current;
    const mat = matRef.current;
    if (!ent || !mat) return;

    const isDeadlock = ent.state === 'deadlock';
    const isYield = ent.state === 'yielding' || ent.state === 'stopped' || ent.state === 'reversing';
    const targetColor = isDeadlock ? colorDeadlock : isYield ? colorYield : colorProceed;
    mat.color.lerp(targetColor, Math.min(1, delta * 8));

    const reach = isDeadlock
      ? 4.6
      : isYield
        ? Math.max(5.5, 4.8 + ent.speed * 0.75)
        : Math.max(7.2, Math.min(14.5, 6.2 + ent.speed * 0.9));

    const startX = egoLength * 0.5 + 0.18;
    const halfBaseW = egoWidth * 0.36;
    const steerCurv = THREE.MathUtils.clamp(ent.steer, -0.45, 0.45) * 0.16;

    const posAttr = ribbonGeom.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i <= SEGMENTS; i++) {
      const u = i / SEGMENTS;
      const s = u * reach;
      const x = startX + s;
      // Lateral curve in Three.js -Z (left) / +Z (right) corresponding to physics +y / -y
      const zCenter = -steerCurv * s * s;
      const slopeDzDx = -2 * steerCurv * s;
      const normLen = Math.hypot(1, slopeDzDx);
      const nx = -slopeDzDx / normLen;
      const nz = 1 / normLen;
      const hw = halfBaseW * (1 - u * 0.34);

      const idx = i * 6;
      arr[idx + 0] = x - nx * hw;
      arr[idx + 1] = 0.024;
      arr[idx + 2] = zCenter - nz * hw;

      arr[idx + 3] = x + nx * hw;
      arr[idx + 4] = 0.024;
      arr[idx + 5] = zCenter + nz * hw;
    }
    posAttr.needsUpdate = true;
    ribbonGeom.computeBoundingSphere();
  });

  return (
    <mesh ref={meshRef} geometry={ribbonGeom} renderOrder={2}>
      <meshBasicMaterial
        ref={matRef}
        color={palette.pathProceed}
        alphaMap={alphaTex ?? undefined}
        transparent
        opacity={0.56}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** Animated flat concentric acoustic siren rings under emergency vehicles */
function SirenAcousticRings({
  L,
  W,
  color,
  stateRef,
}: {
  L: number;
  W: number;
  color: string;
  stateRef: React.MutableRefObject<SimEntityState | null>;
}) {
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const baseR = Math.max(L, W) * 0.56;

  useFrame((state) => {
    const active = Boolean(stateRef.current?.siren);
    const t = state.clock.elapsedTime;
    for (let i = 0; i < 3; i++) {
      const m = ringRefs.current[i];
      if (!m) continue;
      m.visible = active;
      if (!active) continue;
      const prog = ((t * 0.95 + i / 3) % 1);
      const sc = 1 + prog * 1.45;
      m.scale.set(sc, sc, 1);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - prog) * 0.34;
    }
  });

  return (
    <group position={[0, 0.022, 0]}>
      {[0, 1, 2].map((i) => (
        <mesh
          key={i}
          ref={(el) => {
            ringRefs.current[i] = el;
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
        >
          <ringGeometry args={[baseR * 0.94, baseR * 1.0, 40]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.25}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Single dynamically-driven sculpted vehicle instance (zero per-frame React re-render) */
function DynamicVehicleActor({
  actor,
  dimensions,
  palette,
  climate,
  fallbackFrameRef,
  onHoverEntity,
}: {
  actor: TrajectoryActor;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const leanRef = useRef<THREE.Group>(null);
  const frontWheelRefs = useRef<(THREE.Group | null)[]>([null, null]);
  const brakeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const ehmiMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const beaconLeftMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const beaconRightMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const leftTurnMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightTurnMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const latestStateRef = useRef<SimEntityState | null>(null);

  const fallbackDim = {
    length: actor.length || 4.55,
    width: actor.width || 1.85,
    height: actor.height || 1.5,
  };
  const dim = getMetricDim(dimensions, actor.type, fallbackDim);
  const L = actor.length || dim.length;
  const W = actor.width || dim.width;
  const H = actor.height || dim.height;

  const headlightsActive = isHeadlightsOn(climate.time_of_day, climate.weather);
  const isNight =
    climate.time_of_day === 'night_urban' ||
    climate.time_of_day === 'night_glare' ||
    climate.weather === 'dense_fog';
  const colorSeed = hashId(actor.id);

  // Build sculpted ExtrudeGeometry per vehicle category
  const bodyGeom = useMemo(() => {
    switch (actor.type) {
      case 'ego':
        return createFastbackGeometry(L, W, H);
      case 'suv':
        return createSuvGeometry(L, W, H);
      case 'ambulance':
        return createHighRoofVanGeometry(L, W, H);
      case 'bus':
        return createCityBusGeometry(L, W, H);
      case 'work_truck':
        return createTruckCabGeometry(L * 0.34, W * 0.96, H * 0.9);
      case 'heavy_truck':
        return createTruckCabGeometry(L * 0.25, W * 0.94, H * 0.88);
      case 'semi_truck':
        return createTruckCabGeometry(L * 0.22, W * 0.96, H * 0.9);
      case 'fire_truck':
        return createTruckCabGeometry(L * 0.32, W * 0.96, H * 0.9);
      case 'garbage_truck':
        return createTruckCabGeometry(L * 0.29, W * 0.94, H * 0.88);
      case 'scooter':
      case 'bicycle':
        return null;
      case 'taxi':
      case 'sedan':
      default:
        return createSedanGeometry(L, W, H);
    }
  }, [actor.type, L, W, H]);

  useEffect(() => () => bodyGeom?.dispose(), [bodyGeom]);

  useFrame((state) => {
    const live = useSimStore.getState().liveFrame ?? fallbackFrameRef.current;
    const root = rootRef.current;
    if (!root) return;

    const ent = live?.entities.find((e) => e.id === actor.id) ?? null;
    latestStateRef.current = ent;
    if (!ent) {
      root.visible = false;
      return;
    }

    root.visible = true;
    const [px, py, pz] = physToThree(ent.x, ent.y, 0);
    root.position.set(px, py, pz);
    root.rotation.set(0, ent.heading, 0);

    // Front wheel steering
    const steerAngle = THREE.MathUtils.clamp(ent.steer, -0.48, 0.48);
    for (const w of frontWheelRefs.current) {
      if (w) w.rotation.y = steerAngle;
    }

    // Two-wheeler body roll lean on steer
    if (leanRef.current) {
      const targetRoll = THREE.MathUtils.clamp(-ent.steer * 0.45, -0.25, 0.25);
      leanRef.current.rotation.x += (targetRoll - leanRef.current.rotation.x) * 0.25;
    }

    const t = live?.t ?? state.clock.elapsedTime;
    const braking = ent.state === 'stopped' || ent.state === 'deadlock' || ent.state === 'yielding';

    // Brake light subtle HDR glow (>1.15 catches restrained Bloom)
    if (brakeMatRef.current) {
      brakeMatRef.current.emissiveIntensity = braking ? 1.45 : headlightsActive ? 0.55 : 0.12;
    }

    // EGO eHMI amber intent strip (>1.15 when active)
    if (ehmiMatRef.current) {
      const pulse = ent.ehmi ? 1.35 + Math.sin(t * 7.0) * 0.22 : 0.0;
      ehmiMatRef.current.emissiveIntensity = pulse;
      ehmiMatRef.current.opacity = ent.ehmi ? 0.98 : 0.08;
    }

    // Turn signals
    const blinkOn = ent.turn_signal !== 0 && Math.sin(t * 9.5) > 0;
    if (leftTurnMatRef.current) {
      leftTurnMatRef.current.emissiveIntensity = blinkOn && ent.turn_signal === 1 ? 1.4 : 0.05;
    }
    if (rightTurnMatRef.current) {
      rightTurnMatRef.current.emissiveIntensity = blinkOn && ent.turn_signal === -1 ? 1.4 : 0.05;
    }

    // Emergency roof beacon alternating flash (>1.15 catches restrained Bloom)
    if (beaconLeftMatRef.current && beaconRightMatRef.current) {
      if (ent.siren) {
        const flashA = Math.sin(t * 15) > 0;
        beaconLeftMatRef.current.emissiveIntensity = flashA ? 2.1 : 0.25;
        beaconRightMatRef.current.emissiveIntensity = flashA ? 0.25 : 2.1;
      } else {
        beaconLeftMatRef.current.emissiveIntensity = 0.2;
        beaconRightMatRef.current.emissiveIntensity = 0.2;
      }
    }
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const ent = latestStateRef.current;
    onHoverEntity({
      id: actor.id,
      label: actor.label,
      label_en: actor.label_en,
      type: actor.type,
      role: actor.role,
      speed: ent?.speed ?? 0,
      state: ent?.state ?? 'moving',
      ehmi: ent?.ehmi ?? false,
      siren: ent?.siren ?? false,
      x: ent?.x,
      y: ent?.y,
    });
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverEntity(null);
  };

  const headEmissive = headlightsActive ? (isNight ? 1.6 : 1.28) : 0.2;

  const renderBody = () => {
    switch (actor.type) {
      case 'ego': {
        const wheelR = 0.32;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.56} />
            <EgoPlannedPathRibbon egoLength={L} egoWidth={W} palette={palette} stateRef={latestStateRef} />
            {bodyGeom && (
              <mesh geometry={bodyGeom} castShadow receiveShadow>
                <meshPhysicalMaterial
                  color={palette.egoBody}
                  roughness={0.28}
                  metalness={0.22}
                  clearcoat={0.65}
                  clearcoatRoughness={0.18}
                />
              </mesh>
            )}
            {/* Panoramic glossy dark glass canopy */}
            <mesh position={[-L * 0.06, H * 0.8, 0]}>
              <boxGeometry args={[L * 0.46, H * 0.33, W * 0.78]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.1} metalness={0.35} clearcoat={0.8} />
            </mesh>
            <mesh position={[L * 0.25, H * 0.76, 0]} rotation={[0, 0, -0.56]}>
              <boxGeometry args={[L * 0.25, 0.04, W * 0.76]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.1} metalness={0.35} clearcoat={0.8} />
            </mesh>
            <mesh position={[-L * 0.36, H * 0.8, 0]} rotation={[0, 0, 0.44]}>
              <boxGeometry args={[L * 0.28, 0.04, W * 0.76]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.1} metalness={0.35} clearcoat={0.8} />
            </mesh>
            {/* Side aero mirrors */}
            <mesh position={[L * 0.16, H * 0.62, W * 0.48]} castShadow>
              <boxGeometry args={[0.16, 0.08, 0.15]} />
              <meshStandardMaterial color={palette.egoBody} roughness={0.32} metalness={0.2} />
            </mesh>
            <mesh position={[L * 0.16, H * 0.62, -W * 0.48]} castShadow>
              <boxGeometry args={[0.16, 0.08, 0.15]} />
              <meshStandardMaterial color={palette.egoBody} roughness={0.32} metalness={0.2} />
            </mesh>
            {/* Slim DRL LED headlamp bars */}
            <mesh position={[L * 0.495, H * 0.43, W * 0.3]}>
              <boxGeometry args={[0.04, 0.065, W * 0.22]} />
              <meshStandardMaterial
                color={palette.egoHeadlight}
                emissive={palette.egoHeadlight}
                emissiveIntensity={headEmissive}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[L * 0.495, H * 0.43, -W * 0.3]}>
              <boxGeometry args={[0.04, 0.065, W * 0.22]} />
              <meshStandardMaterial
                color={palette.egoHeadlight}
                emissive={palette.egoHeadlight}
                emissiveIntensity={headEmissive}
                toneMapped={false}
              />
            </mesh>
            {/* Headlight ground beam wash at dusk/night/fog */}
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            {/* Full-width rear LED tail & brake light bar */}
            <mesh position={[-L * 0.498, H * 0.48, 0]}>
              <boxGeometry args={[0.04, 0.075, W * 0.82]} />
              <meshStandardMaterial
                ref={brakeMatRef}
                color={palette.egoTaillight}
                emissive={palette.egoTaillight}
                emissiveIntensity={0.25}
                toneMapped={false}
              />
            </mesh>
            {/* eHMI amber intent light bar along front nose + windshield header */}
            <mesh position={[L * 0.502, H * 0.35, 0]}>
              <boxGeometry args={[0.045, 0.065, W * 0.72]} />
              <meshStandardMaterial
                ref={ehmiMatRef}
                color={palette.ehmi}
                emissive={palette.ehmi}
                emissiveIntensity={0}
                transparent
                opacity={0.1}
                toneMapped={false}
              />
            </mesh>
            {/* Turn signal indicators */}
            <mesh position={[L * 0.48, H * 0.36, -W * 0.42]}>
              <boxGeometry args={[0.06, 0.055, 0.1]} />
              <meshStandardMaterial
                ref={leftTurnMatRef}
                color={palette.ehmi}
                emissive={palette.ehmi}
                emissiveIntensity={0.05}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[L * 0.48, H * 0.36, W * 0.42]}>
              <boxGeometry args={[0.06, 0.055, 0.1]} />
              <meshStandardMaterial
                ref={rightTurnMatRef}
                color={palette.ehmi}
                emissive={palette.ehmi}
                emissiveIntensity={0.05}
                toneMapped={false}
              />
            </mesh>
            {/* 4 Wheels with arches */}
            <WheelWithArch x={L * 0.3} z={-W * 0.44} radius={wheelR} width={0.22} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.44} radius={wheelR} width={0.22} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.3} z={-W * 0.44} radius={wheelR} width={0.22} palette={palette} />
            <WheelWithArch x={-L * 0.3} z={W * 0.44} radius={wheelR} width={0.22} palette={palette} />
          </group>
        );
      }

      case 'taxi':
      case 'sedan':
      case 'suv': {
        const isTaxi = actor.type === 'taxi';
        const isSuv = actor.type === 'suv';
        const bodyColor = isTaxi
          ? palette.taxiBody
          : isSuv
            ? palette.suvBodies[colorSeed % palette.suvBodies.length]
            : palette.sedanBodies[colorSeed % palette.sedanBodies.length];
        const wheelR = isSuv ? 0.35 : 0.31;

        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.5} />
            {bodyGeom && (
              <mesh geometry={bodyGeom} castShadow receiveShadow>
                <meshPhysicalMaterial
                  color={bodyColor}
                  roughness={0.36}
                  metalness={0.2}
                  clearcoat={0.45}
                  clearcoatRoughness={0.24}
                />
              </mesh>
            )}
            {/* Recessed glossy cabin greenhouse */}
            <mesh position={[-L * (isSuv ? 0.16 : 0.06), H * 0.77, 0]}>
              <boxGeometry args={[L * (isSuv ? 0.56 : 0.44), H * 0.32, W * 0.8]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.14} metalness={0.32} clearcoat={0.65} />
            </mesh>
            <mesh position={[L * 0.24, H * 0.76, 0]} rotation={[0, 0, -0.52]}>
              <boxGeometry args={[L * 0.24, 0.04, W * 0.76]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.14} metalness={0.32} />
            </mesh>
            {/* Taiwan Taxi rooftop illuminated sign */}
            {isTaxi && (
              <mesh position={[L * 0.02, H * 1.02, 0]} castShadow>
                <boxGeometry args={[0.24, 0.14, 0.48]} />
                <meshStandardMaterial
                  color={palette.taxiSign}
                  emissive={palette.taxiSign}
                  emissiveIntensity={headlightsActive ? 1.38 : 0.25}
                  toneMapped={false}
                />
              </mesh>
            )}
            {/* SUV roof rails */}
            {isSuv && (
              <>
                <mesh position={[-L * 0.16, H * 0.99, -W * 0.34]}>
                  <boxGeometry args={[L * 0.56, 0.04, 0.04]} />
                  <meshStandardMaterial color={palette.egoTrim} roughness={0.5} metalness={0.5} />
                </mesh>
                <mesh position={[-L * 0.16, H * 0.99, W * 0.34]}>
                  <boxGeometry args={[L * 0.56, 0.04, 0.04]} />
                  <meshStandardMaterial color={palette.egoTrim} roughness={0.5} metalness={0.5} />
                </mesh>
              </>
            )}
            {/* Headlights */}
            <mesh position={[L * 0.495, H * 0.42, W * 0.3]}>
              <boxGeometry args={[0.04, 0.08, W * 0.2]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.495, H * 0.42, -W * 0.3]}>
              <boxGeometry args={[0.04, 0.08, W * 0.2]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            {/* Taillights */}
            <mesh position={[-L * 0.495, H * 0.46, 0]}>
              <boxGeometry args={[0.04, 0.08, W * 0.78]} />
              <meshStandardMaterial ref={brakeMatRef} color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.2} toneMapped={false} />
            </mesh>
            {/* 4 Wheels */}
            <WheelWithArch x={L * 0.3} z={-W * 0.45} radius={wheelR} width={0.21} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.45} radius={wheelR} width={0.21} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.3} z={-W * 0.45} radius={wheelR} width={0.21} palette={palette} />
            <WheelWithArch x={-L * 0.3} z={W * 0.45} radius={wheelR} width={0.21} palette={palette} />
          </group>
        );
      }

      case 'ambulance': {
        const wheelR = 0.36;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.55} />
            <SirenAcousticRings L={L} W={W} color={palette.ambulanceStripe} stateRef={latestStateRef} />
            {bodyGeom && (
              <mesh geometry={bodyGeom} castShadow receiveShadow>
                <meshPhysicalMaterial
                  color={palette.ambulanceBody}
                  roughness={0.34}
                  metalness={0.14}
                  clearcoat={0.5}
                />
              </mesh>
            )}
            {/* Windshield & cab side glass */}
            <mesh position={[L * 0.39, H * 0.66, 0]} rotation={[0, 0, -0.34]}>
              <boxGeometry args={[0.08, H * 0.3, W * 0.84]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.12} metalness={0.35} />
            </mesh>
            {/* Taiwan 119 crimson waist stripe */}
            <mesh position={[-L * 0.04, H * 0.46, 0]}>
              <boxGeometry args={[L * 0.88, 0.16, W * 0.96]} />
              <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.48} />
            </mesh>
            {/* Roof red cross emblem */}
            <mesh position={[-L * 0.12, H * 0.975, 0]}>
              <boxGeometry args={[0.78, 0.03, 0.24]} />
              <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.5} />
            </mesh>
            <mesh position={[-L * 0.12, H * 0.975, 0]}>
              <boxGeometry args={[0.24, 0.03, 0.78]} />
              <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.5} />
            </mesh>
            {/* Red/Blue Roof Light Bar (only beacons glow >1.15 for restrained bloom) */}
            <mesh position={[L * 0.2, H * 1.01, -W * 0.22]}>
              <boxGeometry args={[0.26, 0.14, W * 0.34]} />
              <meshStandardMaterial
                ref={beaconLeftMatRef}
                color="#FF4747"
                emissive="#FF3636"
                emissiveIntensity={1.6}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[L * 0.2, H * 1.01, W * 0.22]}>
              <boxGeometry args={[0.26, 0.14, W * 0.34]} />
              <meshStandardMaterial
                ref={beaconRightMatRef}
                color="#4B8BFF"
                emissive="#3D7EFF"
                emissiveIntensity={1.6}
                toneMapped={false}
              />
            </mesh>
            {/* Headlights & taillights */}
            <mesh position={[L * 0.495, H * 0.34, W * 0.32]}>
              <boxGeometry args={[0.05, 0.12, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.495, H * 0.34, -W * 0.32]}>
              <boxGeometry args={[0.05, 0.12, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            <mesh position={[-L * 0.5, H * 0.38, 0]}>
              <boxGeometry args={[0.05, 0.14, W * 0.82]} />
              <meshStandardMaterial ref={brakeMatRef} color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.25} toneMapped={false} />
            </mesh>
            <WheelWithArch x={L * 0.3} z={-W * 0.45} radius={wheelR} width={0.24} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.45} radius={wheelR} width={0.24} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.28} z={-W * 0.45} radius={wheelR} width={0.24} palette={palette} />
            <WheelWithArch x={-L * 0.28} z={W * 0.45} radius={wheelR} width={0.24} palette={palette} />
          </group>
        );
      }

      case 'fire_truck': {
        const wheelR = 0.44;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.58} />
            <SirenAcousticRings L={L} W={W} color={palette.fireTruckBody} stateRef={latestStateRef} />
            {/* Chassis & front steel bumper step */}
            <mesh position={[0, 0.54, 0]} castShadow>
              <boxGeometry args={[L * 0.96, 0.28, W * 0.88]} />
              <meshStandardMaterial color={palette.tire} roughness={0.88} />
            </mesh>
            <mesh position={[L * 0.495, 0.46, 0]} castShadow>
              <boxGeometry args={[0.24, 0.24, W * 0.98]} />
              <meshStandardMaterial color={palette.fireTruckTrim} roughness={0.32} metalness={0.72} />
            </mesh>
            {/* Sculpted crimson crew cab (separated cleanly from equipment body) */}
            {bodyGeom && (
              <mesh geometry={bodyGeom} position={[L * 0.33, 0, 0]} castShadow receiveShadow>
                <meshPhysicalMaterial color={palette.fireTruckBody} roughness={0.32} metalness={0.22} clearcoat={0.55} />
              </mesh>
            )}
            {/* Recessed dark wrap-around windshield + crew side windows */}
            <mesh position={[L * 0.478, H * 0.68, 0]} rotation={[0, 0, -0.1]}>
              <boxGeometry args={[0.07, H * 0.3, W * 0.86]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.1} metalness={0.38} clearcoat={0.75} />
            </mesh>
            <mesh position={[L * 0.33, H * 0.68, 0]}>
              <boxGeometry args={[L * 0.24, H * 0.26, W * 0.955]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.12} metalness={0.35} />
            </mesh>
            {/* Dark chrome radiator grille */}
            <mesh position={[L * 0.488, H * 0.36, 0]}>
              <boxGeometry args={[0.06, H * 0.2, W * 0.54]} />
              <meshStandardMaterial color={palette.egoTrim} roughness={0.45} metalness={0.6} />
            </mesh>
            {/* Rear equipment body with recessed lower step + white reflective waist stripe */}
            <mesh position={[-L * 0.19, H * 0.56, 0]} castShadow receiveShadow>
              <boxGeometry args={[L * 0.59, H * 0.72, W * 0.95]} />
              <meshPhysicalMaterial color={palette.fireTruckBody} roughness={0.38} metalness={0.2} clearcoat={0.42} />
            </mesh>
            <mesh position={[-L * 0.02, H * 0.38, 0]}>
              <boxGeometry args={[L * 0.94, 0.11, W * 0.975]} />
              <meshStandardMaterial color="#F2F0EB" roughness={0.45} />
            </mesh>
            {/* 3 Brushed-aluminum roller-shutter equipment bays per side */}
            {[-L * 0.38, -L * 0.19, 0.0].map((bx, idx) => (
              <mesh key={idx} position={[bx, H * 0.58, 0]}>
                <boxGeometry args={[L * 0.145, H * 0.42, W * 0.97]} />
                <meshStandardMaterial color={palette.fireTruckTrim} roughness={0.3} metalness={0.72} />
              </mesh>
            ))}
            {/* Detailed roof aluminum extension ladder (side rails + rungs) */}
            <group position={[-L * 0.14, H * 0.96, 0]}>
              <mesh position={[0, 0.05, -W * 0.2]} castShadow>
                <boxGeometry args={[L * 0.74, 0.12, 0.07]} />
                <meshStandardMaterial color={palette.fireTruckTrim} roughness={0.28} metalness={0.76} />
              </mesh>
              <mesh position={[0, 0.05, W * 0.2]} castShadow>
                <boxGeometry args={[L * 0.74, 0.12, 0.07]} />
                <meshStandardMaterial color={palette.fireTruckTrim} roughness={0.28} metalness={0.76} />
              </mesh>
              {[-0.32, -0.2, -0.08, 0.04, 0.16, 0.28].map((frac, rIdx) => (
                <mesh key={rIdx} position={[L * frac, 0.05, 0]}>
                  <boxGeometry args={[0.06, 0.05, W * 0.4]} />
                  <meshStandardMaterial color={palette.fireTruckTrim} roughness={0.32} metalness={0.72} />
                </mesh>
              ))}
            </group>
            {/* Roof emergency red/white light bar */}
            <mesh position={[L * 0.37, H * 0.94, -W * 0.26]}>
              <boxGeometry args={[0.26, 0.14, W * 0.32]} />
              <meshStandardMaterial ref={beaconLeftMatRef} color="#FF4040" emissive="#FF3030" emissiveIntensity={1.6} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.37, H * 0.94, W * 0.26]}>
              <boxGeometry args={[0.26, 0.14, W * 0.32]} />
              <meshStandardMaterial ref={beaconRightMatRef} color="#FF4040" emissive="#FF3030" emissiveIntensity={1.6} toneMapped={false} />
            </mesh>
            {/* Headlights + ground beams */}
            <mesh position={[L * 0.495, H * 0.32, W * 0.34]}>
              <boxGeometry args={[0.05, 0.13, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.495, H * 0.32, -W * 0.34]}>
              <boxGeometry args={[0.05, 0.13, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            <WheelWithArch x={L * 0.32} z={-W * 0.46} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.32} z={W * 0.46} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.24} z={-W * 0.46} radius={wheelR} width={0.3} palette={palette} />
            <WheelWithArch x={-L * 0.24} z={W * 0.46} radius={wheelR} width={0.3} palette={palette} />
          </group>
        );
      }

      case 'bus': {
        const wheelR = 0.48;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.58} />
            {bodyGeom && (
              <mesh geometry={bodyGeom} castShadow receiveShadow>
                <meshPhysicalMaterial color={palette.busBody} roughness={0.38} metalness={0.14} clearcoat={0.4} />
              </mesh>
            )}
            {/* City bus accent livery stripe */}
            <mesh position={[0, H * 0.36, 0]}>
              <boxGeometry args={[L * 0.97, H * 0.14, W * 0.97]} />
              <meshStandardMaterial color={palette.busAccent} roughness={0.48} metalness={0.15} />
            </mesh>
            {/* Continuous tinted passenger window band */}
            <mesh position={[L * 0.02, H * 0.65, 0]}>
              <boxGeometry args={[L * 0.95, H * 0.32, W * 0.965]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.12} metalness={0.35} clearcoat={0.7} />
            </mesh>
            {/* Front amber LED route destination display */}
            <mesh position={[L * 0.498, H * 0.84, 0]}>
              <boxGeometry args={[0.04, 0.2, W * 0.64]} />
              <meshStandardMaterial color={palette.ehmi} emissive={palette.ehmi} emissiveIntensity={1.25} toneMapped={false} />
            </mesh>
            {/* Rooftop HVAC pod */}
            <mesh position={[-L * 0.05, H * 1.0, 0]} castShadow>
              <boxGeometry args={[L * 0.42, 0.22, W * 0.62]} />
              <meshStandardMaterial color={palette.busBody} roughness={0.55} />
            </mesh>
            {/* Headlights & taillights */}
            <mesh position={[L * 0.498, H * 0.24, W * 0.34]}>
              <boxGeometry args={[0.05, 0.14, 0.28]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.498, H * 0.24, -W * 0.34]}>
              <boxGeometry args={[0.05, 0.14, 0.28]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            <mesh position={[-L * 0.498, H * 0.28, 0]}>
              <boxGeometry args={[0.05, 0.16, W * 0.82]} />
              <meshStandardMaterial ref={brakeMatRef} color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.25} toneMapped={false} />
            </mesh>
            <WheelWithArch x={L * 0.3} z={-W * 0.47} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.47} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.27} z={-W * 0.47} radius={wheelR} width={0.32} palette={palette} />
            <WheelWithArch x={-L * 0.27} z={W * 0.47} radius={wheelR} width={0.32} palette={palette} />
          </group>
        );
      }

      case 'garbage_truck': {
        const wheelR = 0.42;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.56} />
            <mesh position={[0, 0.5, 0]} castShadow>
              <boxGeometry args={[L * 0.96, 0.26, W * 0.86]} />
              <meshStandardMaterial color={palette.tire} roughness={0.9} />
            </mesh>
            {/* Taiwan yellow flat-nose cab */}
            {bodyGeom && (
              <mesh geometry={bodyGeom} position={[L * 0.33, 0, 0]} castShadow receiveShadow>
                <meshPhysicalMaterial color={palette.garbageTruckBody} roughness={0.42} metalness={0.14} clearcoat={0.35} />
              </mesh>
            )}
            <mesh position={[L * 0.47, H * 0.66, 0]}>
              <boxGeometry args={[0.06, H * 0.3, W * 0.84]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.14} metalness={0.32} />
            </mesh>
            {/* Rear compactor drum hopper */}
            <mesh position={[-L * 0.14, H * 0.56, 0]} castShadow receiveShadow>
              <boxGeometry args={[L * 0.58, H * 0.68, W * 0.95]} />
              <meshStandardMaterial color={palette.garbageTruckHopper} roughness={0.52} metalness={0.16} />
            </mesh>
            {/* Angled hydraulic tailgate chute */}
            <mesh position={[-L * 0.44, H * 0.48, 0]} rotation={[0, 0, 0.25]} castShadow>
              <boxGeometry args={[L * 0.16, H * 0.54, W * 0.9]} />
              <meshStandardMaterial color={palette.workTruckBed} roughness={0.72} metalness={0.25} />
            </mesh>
            {/* Amber roof warning beacon */}
            <mesh position={[L * 0.34, H * 0.93, 0]}>
              <cylinderGeometry args={[0.1, 0.12, 0.14, 12]} />
              <meshStandardMaterial color={palette.ehmi} emissive={palette.ehmi} emissiveIntensity={1.45} toneMapped={false} />
            </mesh>
            <WheelWithArch x={L * 0.3} z={-W * 0.46} radius={wheelR} width={0.26} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.46} radius={wheelR} width={0.26} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.24} z={-W * 0.46} radius={wheelR} width={0.28} palette={palette} />
            <WheelWithArch x={-L * 0.24} z={W * 0.46} radius={wheelR} width={0.28} palette={palette} />
          </group>
        );
      }

      case 'work_truck': {
        const wheelR = 0.36;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.52} />
            <mesh position={[0, 0.44, 0]} castShadow>
              <boxGeometry args={[L * 0.96, 0.22, W * 0.84]} />
              <meshStandardMaterial color={palette.tire} roughness={0.88} />
            </mesh>
            {bodyGeom && (
              <mesh geometry={bodyGeom} position={[L * 0.31, 0, 0]} castShadow receiveShadow>
                <meshPhysicalMaterial color={palette.workTruckCab} roughness={0.44} metalness={0.18} clearcoat={0.35} />
              </mesh>
            )}
            <mesh position={[L * 0.47, H * 0.66, 0]}>
              <boxGeometry args={[0.05, H * 0.3, W * 0.84]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.14} metalness={0.32} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            {/* Amber roof caution light bar */}
            <mesh position={[L * 0.33, H * 0.94, 0]}>
              <boxGeometry args={[0.24, 0.11, W * 0.56]} />
              <meshStandardMaterial color={palette.ehmi} emissive={palette.ehmi} emissiveIntensity={1.3} toneMapped={false} />
            </mesh>
            {/* Flatbed & work crates */}
            <mesh position={[-L * 0.17, 0.72, 0]} castShadow receiveShadow>
              <boxGeometry args={[L * 0.62, 0.32, W * 0.96]} />
              <meshStandardMaterial color={palette.workTruckBed} roughness={0.78} metalness={0.15} />
            </mesh>
            <mesh position={[-L * 0.08, 1.2, -W * 0.12]} castShadow>
              <boxGeometry args={[L * 0.24, 0.64, W * 0.52]} />
              <meshStandardMaterial color={palette.workTruckCargo} roughness={0.85} />
            </mesh>
            <mesh position={[-L * 0.34, 1.1, W * 0.14]} castShadow>
              <boxGeometry args={[L * 0.18, 0.46, W * 0.48]} />
              <meshStandardMaterial color={palette.stallCargoB} roughness={0.85} />
            </mesh>
            <WheelWithArch x={L * 0.3} z={-W * 0.45} radius={wheelR} width={0.22} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.3} z={W * 0.45} radius={wheelR} width={0.22} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            <WheelWithArch x={-L * 0.28} z={-W * 0.45} radius={wheelR} width={0.24} palette={palette} />
            <WheelWithArch x={-L * 0.28} z={W * 0.45} radius={wheelR} width={0.24} palette={palette} />
          </group>
        );
      }

      case 'heavy_truck':
      case 'semi_truck': {
        const isSemi = actor.type === 'semi_truck';
        const wheelR = 0.46;
        const cabX = isSemi ? L * 0.37 : L * 0.35;
        const boxLen = isSemi ? L * 0.72 : L * 0.7;
        const boxX = isSemi ? -L * 0.14 : -L * 0.14;
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.6} />
            {/* Chassis rail */}
            <mesh position={[0, 0.58, 0]} castShadow>
              <boxGeometry args={[L * 0.96, 0.26, W * 0.84]} />
              <meshStandardMaterial color={palette.tire} roughness={0.9} />
            </mesh>
            {/* Sculpted tractor cab + aero wind deflector */}
            {bodyGeom && (
              <mesh geometry={bodyGeom} position={[cabX, 0, 0]} castShadow receiveShadow>
                <meshPhysicalMaterial
                  color={isSemi ? palette.semiCab : palette.heavyTruckCab}
                  roughness={0.38}
                  metalness={0.26}
                  clearcoat={0.42}
                />
              </mesh>
            )}
            <mesh position={[cabX - 0.12, H * 0.9, 0]} rotation={[0, 0, 0.22]} castShadow>
              <boxGeometry args={[L * 0.14, H * 0.14, W * 0.82]} />
              <meshPhysicalMaterial color={isSemi ? palette.semiCab : palette.heavyTruckCab} roughness={0.38} metalness={0.24} />
            </mesh>
            <mesh position={[L * 0.48, H * 0.64, 0]}>
              <boxGeometry args={[0.06, H * 0.28, W * 0.84]} />
              <meshPhysicalMaterial color={palette.egoGlass} roughness={0.12} metalness={0.38} />
            </mesh>
            {/* Cargo container / semi trailer — cool architectural silver/slate with trim & chevron */}
            <mesh position={[boxX, H * 0.59, 0]} castShadow receiveShadow>
              <boxGeometry args={[boxLen, H * 0.74, W * 0.95]} />
              <meshPhysicalMaterial
                color={isSemi ? palette.semiTrailer : palette.heavyTruckContainer}
                roughness={0.46}
                metalness={0.28}
                clearcoat={0.22}
              />
            </mesh>
            {/* Roof & bottom metallic frame rails along container */}
            <mesh position={[boxX, H * 0.96, 0]}>
              <boxGeometry args={[boxLen * 1.005, 0.08, W * 0.965]} />
              <meshStandardMaterial color={palette.gantrySteel} roughness={0.42} metalness={0.55} />
            </mesh>
            <mesh position={[boxX, H * 0.24, 0]}>
              <boxGeometry args={[boxLen * 1.005, 0.1, W * 0.965]} />
              <meshStandardMaterial color={palette.egoTrim} roughness={0.62} metalness={0.35} />
            </mesh>
            {/* Subtle structural side ribs */}
            {[-0.28, -0.1, 0.08, 0.26].map((frac, rIdx) => (
              <mesh key={rIdx} position={[boxX + boxLen * frac, H * 0.59, 0]}>
                <boxGeometry args={[0.07, H * 0.7, W * 0.965]} />
                <meshStandardMaterial color={palette.gantrySteel} roughness={0.48} metalness={0.42} />
              </mesh>
            ))}
            {/* Rear safety chevron bar */}
            <mesh position={[boxX - boxLen * 0.502, H * 0.3, 0]}>
              <boxGeometry args={[0.04, 0.18, W * 0.84]} />
              <meshStandardMaterial color={palette.alert} roughness={0.55} />
            </mesh>
            {/* Side underride safety bars */}
            <mesh position={[boxX, 0.52, W * 0.47]}>
              <boxGeometry args={[boxLen * 0.55, 0.14, 0.04]} />
              <meshStandardMaterial color={palette.gantrySteel} roughness={0.5} metalness={0.5} />
            </mesh>
            <mesh position={[boxX, 0.52, -W * 0.47]}>
              <boxGeometry args={[boxLen * 0.55, 0.14, 0.04]} />
              <meshStandardMaterial color={palette.gantrySteel} roughness={0.5} metalness={0.5} />
            </mesh>
            {/* Headlights & taillights */}
            <mesh position={[L * 0.495, H * 0.28, W * 0.34]}>
              <boxGeometry args={[0.05, 0.14, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            <mesh position={[L * 0.495, H * 0.28, -W * 0.34]}>
              <boxGeometry args={[0.05, 0.14, 0.26]} />
              <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
            </mesh>
            {headlightsActive && (
              <HeadlightGroundCone length={L} width={W} strong={isNight} />
            )}
            <mesh position={[-L * 0.495, H * 0.24, 0]}>
              <boxGeometry args={[0.05, 0.14, W * 0.82]} />
              <meshStandardMaterial ref={brakeMatRef} color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.25} toneMapped={false} />
            </mesh>
            {/* Multi-axle wheels */}
            <WheelWithArch x={L * 0.35} z={-W * 0.47} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[0] = el; }} />
            <WheelWithArch x={L * 0.35} z={W * 0.47} radius={wheelR} width={0.28} palette={palette} steerRef={(el) => { frontWheelRefs.current[1] = el; }} />
            {isSemi && (
              <>
                <WheelWithArch x={L * 0.16} z={-W * 0.47} radius={wheelR} width={0.3} palette={palette} />
                <WheelWithArch x={L * 0.16} z={W * 0.47} radius={wheelR} width={0.3} palette={palette} />
              </>
            )}
            <WheelWithArch x={-L * 0.22} z={-W * 0.47} radius={wheelR} width={0.3} palette={palette} />
            <WheelWithArch x={-L * 0.22} z={W * 0.47} radius={wheelR} width={0.3} palette={palette} />
            <WheelWithArch x={-L * 0.36} z={-W * 0.47} radius={wheelR} width={0.3} palette={palette} />
            <WheelWithArch x={-L * 0.36} z={W * 0.47} radius={wheelR} width={0.3} palette={palette} />
          </group>
        );
      }

      case 'scooter': {
        const scooterColor = palette.scooterBodies[colorSeed % palette.scooterBodies.length];
        const helmetColor = palette.riderHelmets[colorSeed % palette.riderHelmets.length];
        return (
          <group>
            <GroundContactShadow length={L * 0.95} width={W * 1.15} opacity={0.44} />
            <group ref={leanRef}>
              {/* Step-through floorboard */}
              <mesh position={[0.04, 0.27, 0]} castShadow receiveShadow>
                <boxGeometry args={[L * 0.56, 0.08, W * 0.58]} />
                <meshStandardMaterial color={palette.egoTrim} roughness={0.78} />
              </mesh>
              {/* Sculpted front fairing / leg shield */}
              <mesh position={[L * 0.29, 0.64, 0]} rotation={[0, 0, 0.24]} castShadow receiveShadow>
                <boxGeometry args={[0.24, 0.66, W * 0.64]} />
                <meshPhysicalMaterial color={scooterColor} roughness={0.36} metalness={0.2} clearcoat={0.45} />
              </mesh>
              {/* Rear sculpted cowling & seat */}
              <mesh position={[-L * 0.18, 0.54, 0]} castShadow receiveShadow>
                <boxGeometry args={[L * 0.48, 0.32, W * 0.62]} />
                <meshPhysicalMaterial color={scooterColor} roughness={0.38} metalness={0.2} clearcoat={0.4} />
              </mesh>
              <mesh position={[-L * 0.16, 0.74, 0]} castShadow>
                <boxGeometry args={[L * 0.42, 0.11, W * 0.52]} />
                <meshStandardMaterial color={palette.tire} roughness={0.85} />
              </mesh>
              {/* Handlebars + glowing front LED headlamp */}
              <mesh position={[L * 0.22, 0.98, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.025, 0.025, W * 0.92, 8]} />
                <meshStandardMaterial color={palette.egoTrim} roughness={0.5} metalness={0.4} />
              </mesh>
              <mesh position={[L * 0.38, 0.94, 0]}>
                <boxGeometry args={[0.08, 0.1, 0.18]} />
                <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={headEmissive} toneMapped={false} />
              </mesh>
              {/* Taiwan white license plate at rear */}
              <mesh position={[-L * 0.44, 0.42, 0]} rotation={[0, 0, 0.18]}>
                <boxGeometry args={[0.025, 0.14, 0.24]} />
                <meshStandardMaterial color="#F4F4F0" roughness={0.6} />
              </mesh>
              {/* Rear brake light */}
              <mesh position={[-L * 0.43, 0.62, 0]}>
                <boxGeometry args={[0.04, 0.08, 0.2]} />
                <meshStandardMaterial ref={brakeMatRef} color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.25} toneMapped={false} />
              </mesh>
              {/* Front & rear scooter tires */}
              <mesh position={[L * 0.34, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.24, 0.24, 0.12, 16]} />
                <meshStandardMaterial color={palette.tire} roughness={0.92} />
              </mesh>
              <mesh position={[-L * 0.32, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.24, 0.24, 0.13, 16]} />
                <meshStandardMaterial color={palette.tire} roughness={0.92} />
              </mesh>
              {/* Helmeted Taiwan commuter rider */}
              <mesh position={[-L * 0.06, 1.06, 0]} rotation={[0, 0, -0.14]} castShadow>
                <capsuleGeometry args={[0.15, 0.34, 6, 10]} />
                <meshStandardMaterial color={palette.riderCoat} roughness={0.78} />
              </mesh>
              {/* Arms reaching to handlebars */}
              <mesh position={[L * 0.08, 1.04, -0.22]} rotation={[0, 0, 0.95]} castShadow>
                <capsuleGeometry args={[0.045, 0.28, 4, 8]} />
                <meshStandardMaterial color={palette.riderCoat} roughness={0.8} />
              </mesh>
              <mesh position={[L * 0.08, 1.04, 0.22]} rotation={[0, 0, 0.95]} castShadow>
                <capsuleGeometry args={[0.045, 0.28, 4, 8]} />
                <meshStandardMaterial color={palette.riderCoat} roughness={0.8} />
              </mesh>
              {/* Helmet + glossy visor */}
              <mesh position={[-L * 0.03, Math.min(H - 0.12, 1.38), 0]} castShadow>
                <sphereGeometry args={[0.145, 14, 12]} />
                <meshPhysicalMaterial color={helmetColor} roughness={0.3} metalness={0.18} clearcoat={0.55} />
              </mesh>
              <mesh position={[L * 0.05, Math.min(H - 0.14, 1.36), 0]}>
                <boxGeometry args={[0.07, 0.09, 0.19]} />
                <meshPhysicalMaterial color={palette.egoGlass} roughness={0.12} metalness={0.35} />
              </mesh>
            </group>
          </group>
        );
      }

      case 'bicycle': {
        const riderCoat = palette.pedestrianBodies[colorSeed % palette.pedestrianBodies.length];
        return (
          <group>
            <GroundContactShadow length={L * 0.9} width={W * 1.15} opacity={0.36} />
            <group ref={leanRef}>
              {/* Slender tubular frame */}
              <mesh position={[0, 0.56, 0]} rotation={[0, 0, 0.12]} castShadow>
                <cylinderGeometry args={[0.022, 0.022, L * 0.58, 8]} />
                <meshStandardMaterial color={palette.bicycleFrame} roughness={0.38} metalness={0.45} />
              </mesh>
              {/* Front UBike basket */}
              <mesh position={[L * 0.34, 0.78, 0]} castShadow>
                <boxGeometry args={[0.24, 0.2, 0.3]} />
                <meshStandardMaterial color={palette.egoTrim} roughness={0.65} metalness={0.3} />
              </mesh>
              {/* Handlebars */}
              <mesh position={[L * 0.24, 0.94, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.018, 0.018, W * 0.95, 8]} />
                <meshStandardMaterial color={palette.rim} roughness={0.4} metalness={0.6} />
              </mesh>
              {/* Front & rear spoked wheels */}
              <mesh position={[L * 0.35, 0.33, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.33, 0.33, 0.05, 18]} />
                <meshStandardMaterial color={palette.tire} roughness={0.9} />
              </mesh>
              <mesh position={[-L * 0.35, 0.33, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.33, 0.33, 0.05, 18]} />
                <meshStandardMaterial color={palette.tire} roughness={0.9} />
              </mesh>
              {/* Cyclist */}
              <mesh position={[-0.08, 1.02, 0]} rotation={[0, 0, -0.22]} castShadow>
                <capsuleGeometry args={[0.13, 0.32, 6, 10]} />
                <meshStandardMaterial color={riderCoat} roughness={0.82} />
              </mesh>
              <mesh position={[0.02, Math.min(H - 0.1, 1.32), 0]} castShadow>
                <sphereGeometry args={[0.125, 12, 10]} />
                <meshStandardMaterial color={palette.pedestrianHead} roughness={0.78} />
              </mesh>
            </group>
          </group>
        );
      }

      default: {
        // Safe neutral sedan fallback for any unexpected vehicle type
        const bodyColor = palette.sedanBodies[colorSeed % palette.sedanBodies.length];
        return (
          <group>
            <GroundContactShadow length={L} width={W} opacity={0.48} />
            {bodyGeom && (
              <mesh geometry={bodyGeom} castShadow receiveShadow>
                <meshStandardMaterial color={bodyColor} roughness={0.42} metalness={0.18} />
              </mesh>
            )}
            <WheelWithArch x={L * 0.3} z={-W * 0.44} radius={0.31} width={0.2} palette={palette} />
            <WheelWithArch x={L * 0.3} z={W * 0.44} radius={0.31} width={0.2} palette={palette} />
            <WheelWithArch x={-L * 0.3} z={-W * 0.44} radius={0.31} width={0.2} palette={palette} />
            <WheelWithArch x={-L * 0.3} z={W * 0.44} radius={0.31} width={0.2} palette={palette} />
          </group>
        );
      }
    }
  };

  return (
    <group
      ref={rootRef}
      visible={false}
      name={`vehicle-${actor.id}`}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {renderBody()}
    </group>
  );
}

export function VehicleModels({
  actors,
  frame,
  dimensions,
  palette,
  climate,
  onHoverEntity,
}: VehicleModelsProps) {
  const fallbackFrameRef = useRef<SimFrame | null>(frame);
  fallbackFrameRef.current = frame;

  const vehicleActors = useMemo(
    () => actors.filter((a) => isVehicleEntityType(a.type)),
    [actors]
  );

  return (
    <group name="vehicle-models-root">
      {vehicleActors.map((actor) => (
        <DynamicVehicleActor
          key={actor.id}
          actor={actor}
          dimensions={dimensions}
          palette={palette}
          climate={climate}
          fallbackFrameRef={fallbackFrameRef}
          onHoverEntity={onHoverEntity}
        />
      ))}
    </group>
  );
}
