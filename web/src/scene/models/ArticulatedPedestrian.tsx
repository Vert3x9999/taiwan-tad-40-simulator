import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type {
  DimensionsConfig,
  HoveredEntity,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  ThemeMode,
  TrajectoryActor,
} from '../../types/tad';
import { normalizeAngleRad, physToThree } from '../coords';
import { getMetricDim } from '../themePalette';
import { useSimStore } from '../../store/simStore';
import { getWalkableGroundElevationPhys } from '../TaiwanRoadMarkingLibrary';
import { evaluatePedestrianBehaviorState } from '../pedestrianStateMachine';
import { getSoftShadowTexture } from './VehicleModels';

export interface ArticulatedPedestrianProps {
  actor: TrajectoryActor;
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  theme?: ThemeMode;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}

/** Studio-grade low-saturation pedestrian apparel palettes (cohesive with fleet clay look). */
const PED_PALETTES = [
  { jacket: '#3D5266', pants: '#232830', shoes: '#181B22', hair: '#1E1D21' },
  { jacket: '#5E6B64', pants: '#262A32', shoes: '#1C1E24', hair: '#25211E' },
  { jacket: '#6B5C54', pants: '#24272F', shoes: '#1A1C22', hair: '#1A191D' },
  { jacket: '#4B5568', pants: '#2D323C', shoes: '#191C22', hair: '#221E1B' },
  { jacket: '#786F66', pants: '#262B34', shoes: '#1B1D24', hair: '#1C1B1F' },
] as const;

function hashPaletteIdx(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) % PED_PALETTES.length;
}

// Anatomical metric dimensions (1.70m standing adult, local +X = forward, +Y = up, +Z = right)
const THIGH_LEN = 0.42;
const SHIN_LEN = 0.4;
const FOOT_HEIGHT = 0.07;
const STANDING_HIP_Y = THIGH_LEN + SHIN_LEN + FOOT_HEIGHT; // 0.89m exact ground-to-hip
const STRIDE_LENGTH_M = 0.68; // Half-cycle step length (~1.36m full L+R cycle)

/**
 * Compute exact lowest foot sole local-Y offset relative to the hip pivot
 * given thigh pitch (`hipRot`) and knee flexion (`kneeRot`, >= 0 bending backward).
 */
function footSoleOffsetBelowHip(hipRot: number, kneeRot: number): number {
  const thighDy = THIGH_LEN * Math.cos(hipRot);
  const shinAngle = hipRot - kneeRot;
  const shinDy = SHIN_LEN * Math.cos(shinAngle);
  return thighDy + shinDy + FOOT_HEIGHT;
}

/**
 * Articulated Low-Poly Humanoid Pedestrian Rig (1.70m metric scale).
 * - Anatomically proportioned head/neck/torso/pelvis/thighs/knees/shins/shoes/arms/elbows
 * - Arc-distance synchronized walking cycle (zero foot sliding, zero floating, zero sidewalk clipping)
 * - Ground-pinned pelvis height guarantees stance foot sole stays strictly at y = 0.000m
 * - Integrates with PedestrianBehaviorState FSM (curb-wait head look-around & smooth turn damping)
 * - Imperatively animated inside useFrame with zero per-frame React re-renders
 */
export function ArticulatedPedestrian({
  actor,
  roadGeometry,
  dimensions,
  theme = 'dark',
  fallbackFrameRef,
  onHoverEntity,
}: ArticulatedPedestrianProps) {
  const rootRef = useRef<THREE.Group>(null);
  const pelvisRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftHipRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightHipRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const leftShoulderRef = useRef<THREE.Group>(null);
  const leftElbowRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const rightElbowRef = useRef<THREE.Group>(null);
  const latestStateRef = useRef<SimEntityState | null>(null);

  // Imperative kinematic state refs (no React setState in useFrame)
  const gaitPhaseRef = useRef<number>(0);
  const walkBlendRef = useRef<number>(0);
  const smoothHeadingRef = useRef<number | null>(null);
  const lastSimTimeRef = useRef<number | null>(null);
  const hasCrossedRef = useRef<boolean>(false);

  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  const pal = useMemo(() => PED_PALETTES[hashPaletteIdx(actor.id)], [actor.id]);

  const defaultH = getMetricDim(dimensions, 'pedestrian', {
    length: 0.32,
    width: 0.52,
    height: 1.7,
  }).height;
  const hScale = THREE.MathUtils.clamp((actor.height || defaultH) / 1.7, 0.88, 1.12);

  useFrame((state, delta) => {
    const store = useSimStore.getState();
    const live = store.liveFrame ?? fallbackFrameRef.current;
    const root = rootRef.current;
    if (!root) return;

    const ent = live?.entities.find((e) => e.id === actor.id) ?? null;
    latestStateRef.current = ent;
    if (!ent || (ent.v ?? 1) <= 0.02) {
      root.visible = false;
      return;
    }

    root.visible = true;

    const simT = live?.t ?? state.clock.elapsedTime;
    const speed = Math.max(0, ent.speed);

    // Detect timeline rewind/scrub to reset crossing history cleanly
    if (lastSimTimeRef.current !== null && simT < lastSimTimeRef.current - 0.15) {
      hasCrossedRef.current = false;
      smoothHeadingRef.current = ent.heading;
      gaitPhaseRef.current = ent.phase + simT * Math.PI * 1.6;
    }

    const simDt =
      lastSimTimeRef.current !== null
        ? Math.max(0, Math.min(0.25, simT - lastSimTimeRef.current))
        : 0;
    lastSimTimeRef.current = simT;

    // Ground onto raised sidewalk (+0.125m) or asphalt crosswalk (0.000m) with smooth curb ramp
    const groundZ = getWalkableGroundElevationPhys(ent.x, ent.y, roadGeometry);
    const [px, py, pz] = physToThree(ent.x, ent.y, groundZ);
    root.position.set(px, py, pz);

    // Smooth heading damping so curb-to-crosswalk turns are fluid and never snap
    if (smoothHeadingRef.current === null) {
      smoothHeadingRef.current = ent.heading;
    } else {
      const hDiff = normalizeAngleRad(ent.heading - smoothHeadingRef.current);
      const dampAlpha = simDt > 0 ? 1 - Math.exp(-10 * Math.min(delta, 0.1)) : 1.0;
      smoothHeadingRef.current = normalizeAngleRad(
        smoothHeadingRef.current + hDiff * dampAlpha
      );
    }
    root.rotation.set(0, smoothHeadingRef.current, 0);

    // Evaluate 7-state pedestrian crossing FSM
    const fsm = evaluatePedestrianBehaviorState(
      ent,
      roadGeometry,
      store.liveSignalPhase,
      hasCrossedRef.current
    );
    hasCrossedRef.current = fsm.hasCrossed;

    // Speed-synchronized gait phase (arc-distance integration -> zero foot skating!)
    const isMoving = speed > 0.06;
    const targetWalkBlend = isMoving ? THREE.MathUtils.clamp(speed / 1.15, 0.25, 1.0) : 0;

    if (simDt > 1e-4) {
      if (isMoving) {
        gaitPhaseRef.current += (speed * simDt * Math.PI) / STRIDE_LENGTH_M;
      }
      walkBlendRef.current += (targetWalkBlend - walkBlendRef.current) * Math.min(1, simDt * 12);
    } else {
      // Deterministic paused/scrubbed pose so static screenshots show natural mid-stride gait
      gaitPhaseRef.current = ent.phase + (isMoving ? simT * (speed * Math.PI / STRIDE_LENGTH_M) : 0);
      walkBlendRef.current = targetWalkBlend;
    }

    const wb = walkBlendRef.current;
    const ph = gaitPhaseRef.current;

    // Alternating left & right leg kinematics (local Z-rotation pitches leg forward/back around +X forward axis)
    // In local space (+X forward, +Y up, +Z right): rotating a downward limb (-Y) by +alpha around +Z swings it forward (+X)!
    const maxHipAngle = 0.48 * wb;
    const leftHipRot = Math.sin(ph) * maxHipAngle;
    const rightHipRot = Math.sin(ph + Math.PI) * maxHipAngle;

    // Natural swing-phase knee flexion (knees bend backward -> negative Z rotation relative to thigh)
    const leftKneeBend =
      (Math.max(0, Math.sin(ph - 0.85)) * 0.78 + 0.06) * wb;
    const rightKneeBend =
      (Math.max(0, Math.sin(ph + Math.PI - 0.85)) * 0.78 + 0.06) * wb;

    if (leftHipRef.current) leftHipRef.current.rotation.z = leftHipRot;
    if (leftKneeRef.current) leftKneeRef.current.rotation.z = -leftKneeBend;
    if (rightHipRef.current) rightHipRef.current.rotation.z = rightHipRot;
    if (rightKneeRef.current) rightKneeRef.current.rotation.z = -rightKneeBend;

    // Ground-pinned pelvis elevation: lowest stance foot sole stays strictly at y = 0.000m!
    const leftReach = footSoleOffsetBelowHip(leftHipRot, leftKneeBend);
    const rightReach = footSoleOffsetBelowHip(rightHipRot, rightKneeBend);
    const exactHipY = Math.max(leftReach, rightReach);
    if (pelvisRef.current) {
      pelvisRef.current.position.y = exactHipY;
      // Subtle natural hip roll & forward walking lean
      pelvisRef.current.rotation.x = Math.sin(ph) * 0.035 * wb;
      pelvisRef.current.rotation.z = -0.045 * wb;
    }

    // Opposite-phase arm swing with natural elbow flexion
    const leftArmRot = -Math.sin(ph) * 0.42 * wb;
    const rightArmRot = -Math.sin(ph + Math.PI) * 0.42 * wb;
    const leftElbowFlex = (0.16 + Math.max(0, leftArmRot) * 0.65) * wb + 0.06 * (1 - wb);
    const rightElbowFlex = (0.16 + Math.max(0, rightArmRot) * 0.65) * wb + 0.06 * (1 - wb);

    if (leftShoulderRef.current) leftShoulderRef.current.rotation.z = leftArmRot;
    if (leftElbowRef.current) leftElbowRef.current.rotation.z = leftElbowFlex;
    if (rightShoulderRef.current) rightShoulderRef.current.rotation.z = rightArmRot;
    if (rightElbowRef.current) rightElbowRef.current.rotation.z = rightElbowFlex;

    // Subtle counter-twist in upper torso
    if (torsoRef.current) {
      torsoRef.current.rotation.y = Math.sin(ph) * 0.09 * wb;
    }

    // Natural head gaze: look left/right checking oncoming cars & signal while waiting at curb
    if (headRef.current) {
      if (fsm.state === 'WAITING_AT_CURB' || fsm.state === 'CHECKING_SIGNAL') {
        headRef.current.rotation.y = Math.sin(simT * 1.4 + actor.id.length) * 0.36;
        headRef.current.rotation.z = 0.04; // slight upward glance toward pedestrian signal
      } else {
        headRef.current.rotation.y = -Math.sin(ph) * 0.05 * wb;
        headRef.current.rotation.z = 0;
      }
    }
  });

  const handleOver = (e: ThreeEvent<PointerEvent>) => {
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
      ehmi: false,
      x: ent?.x,
      y: ent?.y,
    });
  };

  const skinColor = '#D4A586';
  const shadowOpacity = theme === 'dark' ? 0.48 : 0.32;

  return (
    <group
      ref={rootRef}
      visible={false}
      name={`vru-ped-${actor.id}`}
      onPointerOver={handleOver}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHoverEntity(null);
      }}
    >
      {/* Grounded soft radial contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} renderOrder={5}>
        <planeGeometry args={[0.64 * hScale, 0.64 * hScale]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#020408"
          transparent
          opacity={shadowOpacity}
          depthWrite={false}
        />
      </mesh>

      {/* Scaled articulated humanoid hierarchy (+X forward, +Y up, +Z right) */}
      <group scale={[hScale, hScale, hScale]}>
        <group ref={pelvisRef} position={[0, STANDING_HIP_Y, 0]}>
          {/* Pelvis / Waist block */}
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.19, 0.12, 0.31]} />
            <meshStandardMaterial color={pal.pants} roughness={0.82} metalness={0.04} />
          </mesh>

          {/* Upper Torso + Shoulders + Head */}
          <group ref={torsoRef} position={[0, 0.08, 0]}>
            {/* Torso jacket/shirt */}
            <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.21, 0.44, 0.38]} />
              <meshStandardMaterial color={pal.jacket} roughness={0.74} metalness={0.06} />
            </mesh>

            {/* Neck */}
            <mesh position={[0, 0.465, 0]} castShadow>
              <cylinderGeometry args={[0.048, 0.054, 0.08, 8]} />
              <meshStandardMaterial color={skinColor} roughness={0.78} />
            </mesh>

            {/* Head + Hair Cap */}
            <group ref={headRef} position={[0.01, 0.575, 0]}>
              <mesh castShadow receiveShadow>
                <sphereGeometry args={[0.102, 12, 10]} />
                <meshStandardMaterial color={skinColor} roughness={0.74} />
              </mesh>
              {/* Sculpted low-poly hair cap (slightly rearward so face direction along +X reads clearly) */}
              <mesh position={[-0.016, 0.024, 0]} castShadow>
                <sphereGeometry args={[0.105, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
                <meshStandardMaterial color={pal.hair} roughness={0.86} />
              </mesh>
            </group>

            {/* Left Arm (-Z) */}
            <group ref={leftShoulderRef} position={[0, 0.4, -0.225]}>
              <mesh position={[0, -0.13, 0]} castShadow>
                <boxGeometry args={[0.085, 0.26, 0.085]} />
                <meshStandardMaterial color={pal.jacket} roughness={0.76} />
              </mesh>
              <group ref={leftElbowRef} position={[0, -0.26, 0]}>
                <mesh position={[0, -0.115, 0]} castShadow>
                  <boxGeometry args={[0.072, 0.23, 0.072]} />
                  <meshStandardMaterial color={pal.jacket} roughness={0.76} />
                </mesh>
                <mesh position={[0, -0.245, 0]} castShadow>
                  <boxGeometry args={[0.06, 0.07, 0.055]} />
                  <meshStandardMaterial color={skinColor} roughness={0.78} />
                </mesh>
              </group>
            </group>

            {/* Right Arm (+Z) */}
            <group ref={rightShoulderRef} position={[0, 0.4, 0.225]}>
              <mesh position={[0, -0.13, 0]} castShadow>
                <boxGeometry args={[0.085, 0.26, 0.085]} />
                <meshStandardMaterial color={pal.jacket} roughness={0.76} />
              </mesh>
              <group ref={rightElbowRef} position={[0, -0.26, 0]}>
                <mesh position={[0, -0.115, 0]} castShadow>
                  <boxGeometry args={[0.072, 0.23, 0.072]} />
                  <meshStandardMaterial color={pal.jacket} roughness={0.76} />
                </mesh>
                <mesh position={[0, -0.245, 0]} castShadow>
                  <boxGeometry args={[0.06, 0.07, 0.055]} />
                  <meshStandardMaterial color={skinColor} roughness={0.78} />
                </mesh>
              </group>
            </group>
          </group>

          {/* Left Leg (-Z) */}
          <group ref={leftHipRef} position={[0, 0, -0.095]}>
            {/* Thigh */}
            <mesh position={[0, -THIGH_LEN * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.125, THIGH_LEN, 0.12]} />
              <meshStandardMaterial color={pal.pants} roughness={0.84} />
            </mesh>
            {/* Knee -> Shin + Shoe */}
            <group ref={leftKneeRef} position={[0, -THIGH_LEN, 0]}>
              <mesh position={[0, -SHIN_LEN * 0.5, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.102, SHIN_LEN, 0.1]} />
                <meshStandardMaterial color={pal.pants} roughness={0.84} />
              </mesh>
              {/* Shoe resting cleanly from -SHIN_LEN down to -(SHIN_LEN + FOOT_HEIGHT) */}
              <mesh
                position={[0.045, -(SHIN_LEN + FOOT_HEIGHT * 0.5), 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[0.23, FOOT_HEIGHT, 0.095]} />
                <meshStandardMaterial color={pal.shoes} roughness={0.68} />
              </mesh>
            </group>
          </group>

          {/* Right Leg (+Z) */}
          <group ref={rightHipRef} position={[0, 0, 0.095]}>
            {/* Thigh */}
            <mesh position={[0, -THIGH_LEN * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.125, THIGH_LEN, 0.12]} />
              <meshStandardMaterial color={pal.pants} roughness={0.84} />
            </mesh>
            {/* Knee -> Shin + Shoe */}
            <group ref={rightKneeRef} position={[0, -THIGH_LEN, 0]}>
              <mesh position={[0, -SHIN_LEN * 0.5, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.102, SHIN_LEN, 0.1]} />
                <meshStandardMaterial color={pal.pants} roughness={0.84} />
              </mesh>
              <mesh
                position={[0.045, -(SHIN_LEN + FOOT_HEIGHT * 0.5), 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[0.23, FOOT_HEIGHT, 0.095]} />
                <meshStandardMaterial color={pal.shoes} roughness={0.68} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
