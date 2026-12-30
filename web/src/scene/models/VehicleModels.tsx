import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  EntityType,
  HoveredEntity,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  ThemeMode,
  TrajectoryActor,
} from '../../types/tad';
import { getRoadElevationPhys, hasRoadSlopeGrade, physToThree } from '../coords';
import { getMetricDim, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { useSimStore } from '../../store/simStore';
import { getEntityModelKey, useClonedGlbModel } from '../ModelLoader';
import { resolveVehicleLightState } from '../vehicleLights';

export interface VehicleModelsProps {
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  theme?: ThemeMode;
  variantKey?: string;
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

/** Shared soft radial AO ground shadow texture (fallback when a model lacks baked contact AO) */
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

/** Soft forward headlight ground beam cone rendered in night/rain/fog/tunnel climates */
function HeadlightGroundCone({
  length,
  width,
  strong,
  isTwoWheeler = false,
  matRef,
}: {
  length: number;
  width: number;
  strong: boolean;
  isTwoWheeler?: boolean;
  matRef?: React.RefObject<THREE.MeshBasicMaterial | null>;
}) {
  const beamTex = useMemo(() => getHeadlightBeamTexture(), []);
  const reach = isTwoWheeler ? (strong ? 4.2 : 3.0) : strong ? 8.2 : 5.8;
  const beamWidth = isTwoWheeler
    ? Math.max(width * 1.9, 1.35)
    : Math.max(width * 2.05, 3.2);
  const baseOpacity = isTwoWheeler
    ? strong
      ? 0.09
      : 0.06
    : strong
      ? 0.13
      : 0.08;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[length * 0.5 + reach * 0.5 - 0.1, 0.019, 0]}
      renderOrder={1}
    >
      <planeGeometry args={[reach, beamWidth]} />
      <meshBasicMaterial
        ref={matRef}
        map={beamTex ?? undefined}
        color="#FFF5DC"
        transparent
        opacity={baseOpacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
}

/** Fallback ground contact shadow decal used only if a loaded GLB does not include mesh_contact_ao */
function FallbackContactShadow({
  length,
  width,
  opacity = 0.5,
  matRef,
}: {
  length: number;
  width: number;
  opacity?: number;
  matRef?: React.RefObject<THREE.MeshBasicMaterial | null>;
}) {
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]} renderOrder={2}>
      <planeGeometry args={[length * 1.16, width * 1.22]} />
      <meshBasicMaterial
        ref={matRef}
        map={shadowTex ?? undefined}
        color="#000000"
        transparent
        opacity={opacity}
        depthWrite={false}
      />
    </mesh>
  );
}

/** Animated flat concentric acoustic siren rings under active emergency vehicles */
function SirenAcousticRings({
  length,
  width,
  color,
  stateRef,
}: {
  length: number;
  width: number;
  color: string;
  stateRef: React.MutableRefObject<SimEntityState | null>;
}) {
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const baseR = Math.max(length, width) * 0.56;

  useFrame((state) => {
    const active = Boolean(stateRef.current?.siren);
    const t = state.clock.elapsedTime;
    for (let i = 0; i < 3; i++) {
      const m = ringRefs.current[i];
      if (!m) continue;
      m.visible = active;
      if (!active) continue;
      const prog = (t * 0.95 + i / 3) % 1;
      const sc = 1 + prog * 1.45;
      m.scale.set(sc, sc, 1);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - prog) * 0.36;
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

const COLOR_BRAKE_ACTIVE = new THREE.Color('#FF2E2A');
const COLOR_BRAKE_RUNNING = new THREE.Color('#C92A26');
const COLOR_BRAKE_IDLE = new THREE.Color('#4A1414');
const COLOR_EHMI_AMBER = new THREE.Color('#F5A63B');
const COLOR_EHMI_OFF = new THREE.Color('#1D2028');
const COLOR_HEADLIGHT_WARM = new THREE.Color('#FFF6E0');
const COLOR_HEADLIGHT_DRL = new THREE.Color('#DCE4F2');
const COLOR_SIREN_RED = new THREE.Color('#FF2626');
const COLOR_SIREN_BLUE = new THREE.Color('#2B7FFF');
const COLOR_SIREN_IDLE_RED = new THREE.Color('#5C1616');
const COLOR_SIREN_IDLE_BLUE = new THREE.Color('#162F5C');

/**
 * 100% GLB-driven dynamic vehicle & two-wheeler actor.
 * - Loads compressed Studio Clay .glb via ModelLoader (self-hosted Draco)
 * - Wraps loaded glTF (+Y up, +Z forward) inside <group rotation={[0, Math.PI / 2, 0]}>
 *   so nose maps cleanly onto local +X (heading = 0 -> +X East, heading = +PI/2 -> -Z North)
 * - Drives brake lights, eHMI breathing amber, emergency strobe sirens, and headlights
 *   imperatively inside useFrame with zero React re-renders.
 */
function DynamicGlbVehicleActor({
  actor,
  roadGeometry,
  dimensions,
  palette,
  climate,
  theme = 'dark',
  fallbackFrameRef,
  onHoverEntity,
}: {
  actor: TrajectoryActor;
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  theme?: ThemeMode;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const leanRef = useRef<THREE.Group>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const beamMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const reverseGroupRef = useRef<THREE.Group>(null);
  const turnLeftGroupRef = useRef<THREE.Group>(null);
  const turnRightGroupRef = useRef<THREE.Group>(null);
  const latestStateRef = useRef<SimEntityState | null>(null);
  const prevSpeedRef = useRef<number | null>(null);
  const prevTimeRef = useRef<number | null>(null);
  const smoothedAccelRef = useRef<number>(0);
  const fadeActiveRef = useRef<boolean>(false);
  const lastAppliedVisRef = useRef<number>(1.0);

  const modelKey = getEntityModelKey(actor.type);
  const isMicroEbike = actor.type === 'micro_ebike';
  // Pre-cache isolated materials ONCE on mount so exit fading is 100% zero-GC (NEVER material.clone() in useFrame!)
  const model = useClonedGlbModel(
    modelKey,
    theme,
    isMicroEbike ? 'micro_ebike' : undefined,
    actor.id,
    true
  );

  const dim = getMetricDim(dimensions, actor.type, {
    length: actor.length || 4.55,
    width: actor.width || 1.85,
    height: actor.height || 1.5,
  });
  const L = actor.length || dim.length;
  const W = actor.width || dim.width;
  const H = actor.height || dim.height;

  const isTwoWheeler =
    actor.type === 'scooter' ||
    actor.type === 'micro_ebike' ||
    actor.type === 'bicycle';
  const isEmergency =
    actor.type === 'ambulance' || actor.type === 'fire_truck';
  const baseShadowOpacity = actor.type === 'ego' ? 0.54 : isTwoWheeler ? 0.42 : 0.48;
  const headlightsActive =
    isHeadlightsOn(climate.time_of_day, climate.weather) ||
    climate.weather === 'light_rain';
  const isStrongBeam =
    climate.time_of_day === 'night_urban' ||
    climate.time_of_day === 'night_glare' ||
    climate.time_of_day === 'tunnel_transition';
  const baseBeamOpacity = isTwoWheeler
    ? isStrongBeam
      ? 0.09
      : 0.06
    : isStrongBeam
      ? 0.13
      : 0.08;

  // Hard reset cached fade materials whenever model/actor mounts or switches (zero residual ghost cars!)
  useEffect(() => {
    fadeActiveRef.current = false;
    lastAppliedVisRef.current = 1.0;
    for (let i = 0; i < model.fadeMaterials.length; i++) {
      const entry = model.fadeMaterials[i];
      entry.mat.transparent = entry.baseTransparent;
      entry.mat.depthWrite = entry.baseDepthWrite;
      entry.mat.opacity = entry.baseOpacity;
      entry.mat.needsUpdate = true;
    }
    if (shadowMatRef.current) shadowMatRef.current.opacity = baseShadowOpacity;
    if (beamMatRef.current) beamMatRef.current.opacity = baseBeamOpacity;
  }, [model, actor.id, baseShadowOpacity, baseBeamOpacity]);

  useFrame((state) => {
    const storeState = useSimStore.getState();
    const live = storeState.liveFrame ?? fallbackFrameRef.current;
    const root = rootRef.current;
    if (!root) return;

    const entitiesList = live?.entities;
    let ent: SimEntityState | null = null;
    let entIdx = -1;
    if (entitiesList) {
      for (let i = 0; i < entitiesList.length; i++) {
        if (entitiesList[i].id === actor.id) {
          ent = entitiesList[i];
          entIdx = i;
          break;
        }
      }
    }
    latestStateRef.current = ent;
    if (!ent) {
      root.visible = false;
      return;
    }

    const vis =
      typeof ent.v === 'number' && Number.isFinite(ent.v)
        ? THREE.MathUtils.clamp(ent.v, 0, 1)
        : 1.0;

    // Despawned vehicle (v <= 0.02): hide group immediately without allocating/cloning anything
    if (vis <= 0.02) {
      root.visible = false;
      return;
    }

    root.visible = true;

    // Zero-GC opacity synchronization on pre-cached per-instance materials
    const wantsFade = vis < 0.99;
    if (wantsFade !== fadeActiveRef.current || Math.abs(vis - lastAppliedVisRef.current) > 0.005) {
      const flipped = wantsFade !== fadeActiveRef.current;
      fadeActiveRef.current = wantsFade;
      lastAppliedVisRef.current = vis;
      const list = model.fadeMaterials;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (wantsFade) {
          if (!entry.mat.transparent) {
            entry.mat.transparent = true;
            entry.mat.needsUpdate = true;
          }
          entry.mat.depthWrite = false;
          entry.mat.opacity = entry.baseOpacity * vis;
        } else {
          if (entry.mat.transparent !== entry.baseTransparent) {
            entry.mat.transparent = entry.baseTransparent;
            entry.mat.needsUpdate = true;
          }
          entry.mat.depthWrite = entry.baseDepthWrite;
          entry.mat.opacity = entry.baseOpacity;
        }
      }
      if (shadowMatRef.current) {
        shadowMatRef.current.opacity = baseShadowOpacity * vis;
      }
      if (beamMatRef.current) {
        beamMatRef.current.opacity = baseBeamOpacity * vis;
      }
      if (flipped && !wantsFade) {
        // Explicit clean restore on scrub/replay reset
        lastAppliedVisRef.current = 1.0;
      }
    }

    const isSloped = hasRoadSlopeGrade(roadGeometry);
    const zElev = isSloped
      ? getRoadElevationPhys(ent.x, ent.y, roadGeometry)
      : typeof ent.z === 'number' && Number.isFinite(ent.z)
        ? ent.z
        : 0;
    const grade = isSloped ? Number(roadGeometry?.metadata?.grade_pct ?? 8.0) / 100.0 : 0;
    const pitchRad = isSloped
      ? Math.atan(grade * Math.cos(ent.heading))
      : typeof ent.pitch === 'number' && Number.isFinite(ent.pitch)
        ? ent.pitch
        : 0;
    // Cross-slope roll keeps all 4 tires & contact AO flush even on 70° skewed side leg of S16!
    const rollRad = isSloped ? Math.atan(grade * Math.sin(ent.heading)) : 0;
    const [px, py, pz] = physToThree(ent.x, ent.y, zElev);
    root.position.set(px, py, pz);
    root.rotation.order = 'YXZ';
    root.rotation.set(rollRad, ent.heading, pitchRad);

    const simT = live?.t ?? state.clock.elapsedTime;
    const wallT = state.clock.elapsedTime;

    // Longitudinal acceleration estimate (m/s^2) for physical brake-light triggering
    if (prevTimeRef.current !== null && prevSpeedRef.current !== null) {
      const dt = simT - prevTimeRef.current;
      if (dt > 1e-3 && dt < 0.6) {
        const instAccel = (ent.speed - prevSpeedRef.current) / dt;
        smoothedAccelRef.current = THREE.MathUtils.lerp(
          smoothedAccelRef.current,
          instAccel,
          0.45
        );
      } else if (dt < -1e-3 || dt >= 0.6) {
        // Timeline scrubbed or looped
        smoothedAccelRef.current = 0;
      }
    }
    prevTimeRef.current = simT;
    prevSpeedRef.current = ent.speed;

    // Subtle two-wheeler turn roll pivoted cleanly at ground contact line (y = 0); upright steady when stopped
    if (leanRef.current && isTwoWheeler) {
      const absSpeed = Math.abs(ent.speed);
      if (absSpeed < 0.08) {
        leanRef.current.rotation.x *= 0.72;
        leanRef.current.rotation.z *= 0.72;
      } else {
        const speedFactor = THREE.MathUtils.clamp(absSpeed / 4.5, 0, 1);
        const targetRoll = THREE.MathUtils.clamp(
          -ent.steer * 0.42 * speedFactor,
          -0.22,
          0.22
        );
        const microBob = Math.sin(wallT * 8.5 + ent.phase) * 0.012 * speedFactor;
        leanRef.current.rotation.x +=
          (targetRoll - leanRef.current.rotation.x) * 0.22;
        leanRef.current.rotation.z = microBob;
      }
    }

    // Single authoritative vehicle light state resolver (shared by EGO & all NPCs)
    const lightState = resolveVehicleLightState({
      actor,
      entity: ent,
      simTime: simT,
      policyFrames: storeState.livePolicyFrames,
      dt: storeState.liveDt,
      accelMps2: smoothedAccelRef.current,
      headlightsActive,
      actorIndexHint: entIdx >= 0 ? entIdx : undefined,
    });

    // 1. Brake lights (independent of turn signals): decel < -0.45 m/s^2 OR red-light/following/yielding stop -> deep crimson HDR 2.8
    const isBraking = lightState.brakeLight;

    const brakeList = model.emissives.brakelights;
    if (brakeList.length > 0) {
      const brakeColor = isBraking
        ? COLOR_BRAKE_ACTIVE
        : lightState.headLight
          ? COLOR_BRAKE_RUNNING
          : COLOR_BRAKE_IDLE;
      const brakeIntensity = isBraking
        ? theme === 'light'
          ? 3.1
          : 2.8
        : lightState.headLight
          ? 0.85
          : 0.25;
      for (let i = 0; i < brakeList.length; i++) {
        brakeList[i].color.copy(brakeColor);
        brakeList[i].emissive.copy(brakeColor);
        brakeList[i].emissiveIntensity = brakeIntensity * vis;
      }
    }

    // 1B. White reverse lights (lightweight rear-inner emissive lenses, zero .glb change)
    if (reverseGroupRef.current) {
      reverseGroupRef.current.visible = lightState.reverseLight && vis > 0.12;
    }

    // 1C. Local-frame synchronized amber turn signals & hazard flashers (1.5Hz simTime sync: -Z = left, +Z = right)
    const showLeft =
      (lightState.turnSignal === 'left' || lightState.turnSignal === 'hazard') &&
      lightState.blinkOn &&
      vis > 0.12;
    const showRight =
      (lightState.turnSignal === 'right' || lightState.turnSignal === 'hazard') &&
      lightState.blinkOn &&
      vis > 0.12;
    if (turnLeftGroupRef.current) {
      turnLeftGroupRef.current.visible = showLeft;
    }
    if (turnRightGroupRef.current) {
      turnRightGroupRef.current.visible = showRight;
    }

    // 2. EGO eHMI breathing amber strip (always readable even at wave trough)
    const ehmiList = model.emissives.ehmi;
    if (ehmiList.length > 0) {
      const ehmiIntensity = ent.ehmi
        ? 1.55 + 0.75 * Math.sin(wallT * 4.0)
        : 0.0;
      const ehmiBase = ent.ehmi ? COLOR_EHMI_AMBER : COLOR_EHMI_OFF;
      for (let i = 0; i < ehmiList.length; i++) {
        ehmiList[i].color.copy(ehmiBase);
        ehmiList[i].emissive.copy(COLOR_EHMI_AMBER);
        ehmiList[i].emissiveIntensity = ehmiIntensity;
      }
    }

    // 3. Emergency sirens: alternating red & blue strobe (2.6 intensity)
    const sirenRedList = model.emissives.sirenRed;
    const sirenBlueList = model.emissives.sirenBlue;
    if (sirenRedList.length > 0 || sirenBlueList.length > 0) {
      const redPhase = Math.sin(wallT * 14.0) > 0;
      const redIntensity = ent.siren ? (redPhase ? 2.6 : 0.2) : 0.12;
      const blueIntensity = ent.siren ? (redPhase ? 0.2 : 2.6) : 0.12;
      for (let i = 0; i < sirenRedList.length; i++) {
        sirenRedList[i].color.copy(
          ent.siren && redPhase ? COLOR_SIREN_RED : COLOR_SIREN_IDLE_RED
        );
        sirenRedList[i].emissive.copy(COLOR_SIREN_RED);
        sirenRedList[i].emissiveIntensity = redIntensity;
      }
      for (let i = 0; i < sirenBlueList.length; i++) {
        sirenBlueList[i].color.copy(
          ent.siren && !redPhase ? COLOR_SIREN_BLUE : COLOR_SIREN_IDLE_BLUE
        );
        sirenBlueList[i].emissive.copy(COLOR_SIREN_BLUE);
        sirenBlueList[i].emissiveIntensity = blueIntensity;
      }
    }

    // 4. Headlights: active in night / rain / fog / tunnel (2.0 intensity)
    const headList = model.emissives.headlights;
    if (headList.length > 0) {
      const headIntensity = headlightsActive ? 2.0 : 0.35;
      const headBase = headlightsActive ? COLOR_HEADLIGHT_WARM : COLOR_HEADLIGHT_DRL;
      for (let i = 0; i < headList.length; i++) {
        headList[i].color.copy(headBase);
        headList[i].emissive.copy(COLOR_HEADLIGHT_WARM);
        headList[i].emissiveIntensity = headIntensity;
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

  return (
    <group
      ref={rootRef}
      visible={false}
      name={`vehicle-${actor.id}`}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Fallback soft ground shadow only if GLB has no baked mesh_contact_ao */}
      {!model.hasContactAo && (
        <FallbackContactShadow
          length={L}
          width={W}
          opacity={baseShadowOpacity}
          matRef={shadowMatRef}
        />
      )}

      {/* EGO Planned Path Ribbon is now rendered by dedicated anti-clipping PathRibbon.tsx in SceneCanvas */}

      {/* Flat concentric ground acoustic rings for active emergency vehicles */}
      {isEmergency && (
        <SirenAcousticRings
          length={L}
          width={W}
          color={palette.alert}
          stateRef={latestStateRef}
        />
      )}

      {/* Soft ground headlight beam cones in night / rain / fog / tunnel */}
      {headlightsActive && actor.type !== 'bicycle' && (
        <HeadlightGroundCone
          length={L}
          width={W}
          strong={isStrongBeam}
          isTwoWheeler={isTwoWheeler}
          matRef={beamMatRef}
        />
      )}

      {/* Lightweight rear-inner white reverse lights (zero .glb edits) */}
      {!isTwoWheeler && (
        <group ref={reverseGroupRef} visible={false} name="micro-reverse-lights">
          {[-W * 0.22, W * 0.22].map((zOff, idx) => (
            <mesh key={idx} position={[-L * 0.495, Math.min(0.85, H * 0.42), zOff]}>
              <boxGeometry args={[0.04, 0.075, 0.16]} />
              <meshStandardMaterial
                color="#F8FBFF"
                emissive="#FFFFFF"
                emissiveIntensity={2.6}
                toneMapped={false}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* Flush shell-mounted amber left (-Z = up x forward) & right (+Z) lamp bezel turn indicators (~1.5Hz, ZERO floating boxes) */}
      {actor.type !== 'bicycle' && (
        <>
          <group ref={turnLeftGroupRef} visible={false} name="micro-turn-left">
            {[L * (isTwoWheeler ? 0.44 : 0.478), -L * (isTwoWheeler ? 0.44 : 0.478)].map(
              (xOff, idx) => (
                <mesh
                  key={idx}
                  position={[
                    xOff,
                    isTwoWheeler ? 0.72 : Math.min(0.8, H * 0.41),
                    -W * (isTwoWheeler ? 0.28 : 0.39),
                  ]}
                >
                  <boxGeometry args={[0.018, 0.042, isTwoWheeler ? 0.065 : 0.1]} />
                  <meshStandardMaterial
                    color="#FF981A"
                    emissive="#FF8C00"
                    emissiveIntensity={theme === 'light' ? 2.55 : 2.25}
                    toneMapped={false}
                  />
                </mesh>
              )
            )}
          </group>
          <group ref={turnRightGroupRef} visible={false} name="micro-turn-right">
            {[L * (isTwoWheeler ? 0.44 : 0.478), -L * (isTwoWheeler ? 0.44 : 0.478)].map(
              (xOff, idx) => (
                <mesh
                  key={idx}
                  position={[
                    xOff,
                    isTwoWheeler ? 0.72 : Math.min(0.8, H * 0.41),
                    W * (isTwoWheeler ? 0.28 : 0.39),
                  ]}
                >
                  <boxGeometry args={[0.018, 0.042, isTwoWheeler ? 0.065 : 0.1]} />
                  <meshStandardMaterial
                    color="#FF981A"
                    emissive="#FF8C00"
                    emissiveIntensity={theme === 'light' ? 2.55 : 2.25}
                    toneMapped={false}
                  />
                </mesh>
              )
            )}
          </group>
        </>
      )}

      {/* glTF (+Y up, +Z forward) rotated +PI/2 around +Y so nose aligns strictly with local +X */}
      <group ref={leanRef}>
        <group
          rotation={[0, Math.PI / 2, 0]}
          scale={isMicroEbike ? [0.88, 0.94, 0.92] : [1, 1, 1]}
        >
          <primitive object={model.scene} />
        </group>
      </group>
    </group>
  );
}

export function VehicleModels({
  actors,
  frame,
  roadGeometry,
  dimensions,
  palette,
  climate,
  theme = 'dark',
  variantKey = '',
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
        <DynamicGlbVehicleActor
          key={`${variantKey}:${actor.id}`}
          actor={actor}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          palette={palette}
          climate={climate}
          theme={theme}
          fallbackFrameRef={fallbackFrameRef}
          onHoverEntity={onHoverEntity}
        />
      ))}
    </group>
  );
}
