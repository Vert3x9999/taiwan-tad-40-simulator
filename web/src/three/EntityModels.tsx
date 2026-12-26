import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type {
  DimensionsConfig,
  HoveredEntity,
  SimEntityState,
  SimFrame,
  TrajectoryActor,
} from '../types/tad';
import { hashId, type ScenePalette } from './themePalette';

interface EntityModelsProps {
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  onHoverEntity: (info: HoveredEntity | null) => void;
}

/** Build a chamfered fastback side-profile extruded along Z, facing local +X */
function createFastbackGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const halfL = L * 0.5;
  const s = new THREE.Shape();
  // Side profile in (x, y) facing +X
  s.moveTo(-halfL, H * 0.16);
  s.lineTo(halfL * 0.96, H * 0.16);
  s.lineTo(halfL, H * 0.34);
  s.lineTo(halfL * 0.9, H * 0.5); // sleek low nose
  s.lineTo(halfL * 0.42, H * 0.58); // hood line
  s.lineTo(halfL * 0.14, H * 0.96); // raked windshield
  s.lineTo(-halfL * 0.26, H * 0.99); // roofline
  s.lineTo(-halfL * 0.78, H * 0.66); // fastback rear glass slope
  s.lineTo(-halfL * 0.97, H * 0.58); // ducktail trunk lip
  s.lineTo(-halfL, H * 0.32);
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

/** Build a sleek 3-box sedan profile facing local +X */
function createSedanGeometry(L: number, W: number, H: number): THREE.ExtrudeGeometry {
  const halfL = L * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-halfL, H * 0.17);
  s.lineTo(halfL * 0.96, H * 0.17);
  s.lineTo(halfL, H * 0.38);
  s.lineTo(halfL * 0.92, H * 0.53);
  s.lineTo(halfL * 0.42, H * 0.58);
  s.lineTo(halfL * 0.18, H * 0.96);
  s.lineTo(-halfL * 0.34, H * 0.96);
  s.lineTo(-halfL * 0.62, H * 0.6);
  s.lineTo(-halfL * 0.96, H * 0.57);
  s.lineTo(-halfL, H * 0.34);
  s.closePath();

  const extrudeDepth = W * 0.86;
  const geom = new THREE.ExtrudeGeometry(s, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: W * 0.035,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -extrudeDepth * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/** Reusable wheel pair + rim */
function Wheel({
  x,
  z,
  radius,
  width,
  steer = 0,
  palette,
}: {
  x: number;
  z: number;
  radius: number;
  width: number;
  steer?: number;
  palette: ScenePalette;
}) {
  return (
    <group position={[x, radius, z]} rotation={[0, steer, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[radius, radius, width, 16]} />
        <meshStandardMaterial color={palette.tire} roughness={0.92} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius * 0.54, radius * 0.54, width + 0.015, 12]} />
        <meshStandardMaterial color={palette.rim} roughness={0.5} metalness={0.35} />
      </mesh>
    </group>
  );
}

/** Tesla Model 3/Y architectural fastback EGO vehicle (4.75 x 1.92 x 1.44m) */
function EgoMesh({
  L,
  W,
  H,
  entity,
  t,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  t: number;
  palette: ScenePalette;
}) {
  const bodyGeom = useMemo(() => createFastbackGeometry(L, W, H), [L, W, H]);
  useEffect(() => () => bodyGeom.dispose(), [bodyGeom]);
  const wheelR = 0.32;
  const blinkOn = entity.turn_signal !== 0 && Math.sin(t * 9.5) > 0;
  const isBraking = entity.state === 'stopped' || entity.state === 'deadlock' || entity.state === 'yielding';

  return (
    <group>
      {/* Subtle grounded shadow contact plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.16, W + 0.16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>

      {/* Main chamfered fastback body */}
      <mesh geometry={bodyGeom} castShadow receiveShadow>
        <meshStandardMaterial
          color={palette.egoBody}
          roughness={0.38}
          metalness={0.18}
        />
      </mesh>

      {/* Recessed dark tinted panoramic glass canopy (windshield + roof + rear glass) */}
      <mesh position={[-L * 0.07, H * 0.8, 0]} castShadow>
        <boxGeometry args={[L * 0.48, H * 0.34, W * 0.78]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.22} metalness={0.35} />
      </mesh>
      {/* Sloped front windshield plate */}
      <mesh position={[L * 0.25, H * 0.76, 0]} rotation={[0, 0, -0.56]}>
        <boxGeometry args={[L * 0.24, 0.04, W * 0.76]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.2} metalness={0.4} />
      </mesh>
      {/* Sloped fastback rear glass plate */}
      <mesh position={[-L * 0.36, H * 0.79, 0]} rotation={[0, 0, 0.44]}>
        <boxGeometry args={[L * 0.28, 0.04, W * 0.74]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.2} metalness={0.4} />
      </mesh>

      {/* Subtle lower rocker trim */}
      <mesh position={[0, H * 0.17, 0]}>
        <boxGeometry args={[L * 0.94, 0.07, W * 0.92]} />
        <meshStandardMaterial color={palette.egoTrim} roughness={0.85} />
      </mesh>

      {/* Subtle side mirrors */}
      <mesh position={[L * 0.16, H * 0.62, -W * 0.51]}>
        <boxGeometry args={[0.14, 0.09, 0.16]} />
        <meshStandardMaterial color={palette.egoBody} roughness={0.45} />
      </mesh>
      <mesh position={[L * 0.16, H * 0.62, W * 0.51]}>
        <boxGeometry args={[0.14, 0.09, 0.16]} />
        <meshStandardMaterial color={palette.egoBody} roughness={0.45} />
      </mesh>

      {/* Front headlights */}
      <mesh position={[L * 0.495, H * 0.41, -W * 0.33]}>
        <boxGeometry args={[0.06, 0.075, 0.28]} />
        <meshStandardMaterial
          color={palette.egoHeadlight}
          emissive={palette.egoHeadlight}
          emissiveIntensity={0.45}
          roughness={0.3}
        />
      </mesh>
      <mesh position={[L * 0.495, H * 0.41, W * 0.33]}>
        <boxGeometry args={[0.06, 0.075, 0.28]} />
        <meshStandardMaterial
          color={palette.egoHeadlight}
          emissive={palette.egoHeadlight}
          emissiveIntensity={0.45}
          roughness={0.3}
        />
      </mesh>

      {/* Rear architectural taillight strip */}
      <mesh position={[-L * 0.498, H * 0.49, 0]}>
        <boxGeometry args={[0.05, 0.07, W * 0.78]} />
        <meshStandardMaterial
          color={palette.egoTaillight}
          emissive={palette.egoTaillight}
          emissiveIntensity={isBraking ? 0.65 : 0.25}
          roughness={0.4}
        />
      </mesh>

      {/* Warm amber front bumper & hood-lip eHMI yield bar (ZERO neon bloom!) */}
      <mesh position={[L * 0.498, H * 0.31, 0]}>
        <boxGeometry args={[0.055, 0.08, W * 0.56]} />
        <meshStandardMaterial
          color={entity.ehmi ? palette.ehmi : palette.egoTrim}
          emissive={entity.ehmi ? palette.ehmi : '#000000'}
          emissiveIntensity={entity.ehmi ? 0.55 : 0}
          roughness={0.42}
        />
      </mesh>
      {entity.ehmi && (
        <mesh position={[L * 0.41, H * 0.585, 0]}>
          <boxGeometry args={[0.14, 0.028, W * 0.62]} />
          <meshStandardMaterial
            color={palette.ehmi}
            emissive={palette.ehmi}
            emissiveIntensity={0.5}
            roughness={0.45}
          />
        </mesh>
      )}

      {/* Turn signal indicators (-1 = left / -Z, +1 = right / +Z) */}
      {blinkOn && (
        <>
          <mesh position={[L * 0.47, H * 0.44, entity.turn_signal * W * 0.46]}>
            <boxGeometry args={[0.14, 0.07, 0.07]} />
            <meshStandardMaterial
              color={palette.ehmi}
              emissive={palette.ehmi}
              emissiveIntensity={0.6}
              roughness={0.35}
            />
          </mesh>
          <mesh position={[-L * 0.47, H * 0.49, entity.turn_signal * W * 0.45]}>
            <boxGeometry args={[0.14, 0.07, 0.07]} />
            <meshStandardMaterial
              color={palette.ehmi}
              emissive={palette.ehmi}
              emissiveIntensity={0.6}
              roughness={0.35}
            />
          </mesh>
        </>
      )}

      {/* 4 Wheels (front pair steered) */}
      <Wheel x={L * 0.31} z={-W * 0.45} radius={wheelR} width={0.21} steer={entity.steer} palette={palette} />
      <Wheel x={L * 0.31} z={W * 0.45} radius={wheelR} width={0.21} steer={entity.steer} palette={palette} />
      <Wheel x={-L * 0.3} z={-W * 0.45} radius={wheelR} width={0.21} palette={palette} />
      <Wheel x={-L * 0.3} z={W * 0.45} radius={wheelR} width={0.21} palette={palette} />
    </group>
  );
}

/** Civilian architectural sedan (4.55 x 1.85 x 1.50m) */
function SedanMesh({
  L,
  W,
  H,
  entity,
  t,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  t: number;
  palette: ScenePalette;
}) {
  const bodyGeom = useMemo(() => createSedanGeometry(L, W, H), [L, W, H]);
  useEffect(() => () => bodyGeom.dispose(), [bodyGeom]);
  const bodyColor = palette.sedanBodies[hashId(entity.id) % palette.sedanBodies.length];
  const blinkOn = entity.turn_signal !== 0 && Math.sin(t * 9.5) > 0;
  const wheelR = 0.31;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.14, W + 0.14]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.16} depthWrite={false} />
      </mesh>
      <mesh geometry={bodyGeom} castShadow receiveShadow>
        <meshStandardMaterial color={bodyColor} roughness={0.55} metalness={0.14} />
      </mesh>
      {/* Cabin glass band */}
      <mesh position={[-L * 0.08, H * 0.77, 0]}>
        <boxGeometry args={[L * 0.44, H * 0.32, W * 0.8]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.26} metalness={0.3} />
      </mesh>
      {/* Front headlights */}
      <mesh position={[L * 0.495, H * 0.41, -W * 0.32]}>
        <boxGeometry args={[0.05, 0.08, 0.24]} />
        <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[L * 0.495, H * 0.41, W * 0.32]}>
        <boxGeometry args={[0.05, 0.08, 0.24]} />
        <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={0.35} />
      </mesh>
      {/* Rear taillights */}
      <mesh position={[-L * 0.495, H * 0.46, -W * 0.33]}>
        <boxGeometry args={[0.05, 0.08, 0.24]} />
        <meshStandardMaterial color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.3} />
      </mesh>
      <mesh position={[-L * 0.495, H * 0.46, W * 0.33]}>
        <boxGeometry args={[0.05, 0.08, 0.24]} />
        <meshStandardMaterial color={palette.egoTaillight} emissive={palette.egoTaillight} emissiveIntensity={0.3} />
      </mesh>
      {blinkOn && (
        <mesh position={[L * 0.46, H * 0.44, entity.turn_signal * W * 0.46]}>
          <boxGeometry args={[0.14, 0.07, 0.07]} />
          <meshStandardMaterial color={palette.ehmi} emissive={palette.ehmi} emissiveIntensity={0.55} />
        </mesh>
      )}
      <Wheel x={L * 0.3} z={-W * 0.45} radius={wheelR} width={0.2} steer={entity.steer} palette={palette} />
      <Wheel x={L * 0.3} z={W * 0.45} radius={wheelR} width={0.2} steer={entity.steer} palette={palette} />
      <Wheel x={-L * 0.3} z={-W * 0.45} radius={wheelR} width={0.2} palette={palette} />
      <Wheel x={-L * 0.3} z={W * 0.45} radius={wheelR} width={0.2} palette={palette} />
    </group>
  );
}

/** Taiwan High-Roof EMS Ambulance (5.40 x 2.00 x 2.45m) with roof beacon & flat ground-hugging siren pulse rings */
function AmbulanceMesh({
  L,
  W,
  H,
  entity,
  t,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  t: number;
  palette: ScenePalette;
}) {
  const wheelR = 0.35;
  const beaconFlip = Math.sin(t * 14.0) > 0;
  // Two staggered flat expanding ground acoustic pulse rings when siren === true
  const ringA = (t * 0.85) % 1;
  const ringB = (t * 0.85 + 0.5) % 1;
  const rA = 2.6 + ringA * 4.4;
  const rB = 2.6 + ringB * 4.4;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.2, W + 0.2]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.2} depthWrite={false} />
      </mesh>

      {/* Main high-roof EMS box van body */}
      <mesh position={[-L * 0.07, H * 0.53, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.82, H * 0.78, W * 0.96]} />
        <meshStandardMaterial color={palette.ambulanceBody} roughness={0.48} metalness={0.08} />
      </mesh>

      {/* Forward sloped van nose (+X) */}
      <mesh position={[L * 0.39, H * 0.39, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.2, H * 0.48, W * 0.94]} />
        <meshStandardMaterial color={palette.ambulanceBody} roughness={0.48} metalness={0.08} />
      </mesh>

      {/* Cab windshield */}
      <mesh position={[L * 0.37, H * 0.67, 0]} rotation={[0, 0, -0.45]}>
        <boxGeometry args={[L * 0.16, 0.05, W * 0.86]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.22} metalness={0.35} />
      </mesh>

      {/* Taiwan EMS crimson horizontal waist stripe */}
      <mesh position={[-L * 0.02, H * 0.42, 0]}>
        <boxGeometry args={[L * 0.94, 0.22, W * 0.985]} />
        <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.55} />
      </mesh>

      {/* Crisp EMS cross emblem on roof for immediate 2D & 2.5D identification */}
      <mesh position={[-L * 0.12, H * 0.925, 0]}>
        <boxGeometry args={[0.92, 0.03, 0.28]} />
        <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.5} />
      </mesh>
      <mesh position={[-L * 0.12, H * 0.925, 0]}>
        <boxGeometry args={[0.28, 0.03, 0.92]} />
        <meshStandardMaterial color={palette.ambulanceStripe} roughness={0.5} />
      </mesh>

      {/* Roof EMS lightbar (left/right alternating crimson & off-white, zero bloom!) */}
      <mesh position={[L * 0.26, H * 0.97, 0]} castShadow>
        <boxGeometry args={[0.3, 0.14, W * 0.72]} />
        <meshStandardMaterial color={palette.egoTrim} roughness={0.6} />
      </mesh>
      <mesh position={[L * 0.26, H * 0.975, -W * 0.22]}>
        <boxGeometry args={[0.32, 0.13, W * 0.24]} />
        <meshStandardMaterial
          color={palette.ambulanceStripe}
          emissive={palette.ambulanceStripe}
          emissiveIntensity={entity.siren ? (beaconFlip ? 0.85 : 0.25) : 0.15}
          roughness={0.35}
        />
      </mesh>
      <mesh position={[L * 0.26, H * 0.975, W * 0.22]}>
        <boxGeometry args={[0.32, 0.13, W * 0.24]} />
        <meshStandardMaterial
          color={palette.ambulanceStripe}
          emissive={palette.ambulanceStripe}
          emissiveIntensity={entity.siren ? (!beaconFlip ? 0.85 : 0.25) : 0.15}
          roughness={0.35}
        />
      </mesh>

      {/* Headlights */}
      <mesh position={[L * 0.495, H * 0.34, -W * 0.33]}>
        <boxGeometry args={[0.05, 0.12, 0.26]} />
        <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={0.45} />
      </mesh>
      <mesh position={[L * 0.495, H * 0.34, W * 0.33]}>
        <boxGeometry args={[0.05, 0.12, 0.26]} />
        <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={0.45} />
      </mesh>

      {/* Flat ground-hugging acoustic siren pulse rings when siren === true */}
      {entity.siren && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.026, 0]}>
            <ringGeometry args={[rA - 0.1, rA, 48]} />
            <meshBasicMaterial
              color={palette.alert}
              transparent
              opacity={(1 - ringA) * 0.48}
              depthWrite={false}
            />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.026, 0]}>
            <ringGeometry args={[rB - 0.1, rB, 48]} />
            <meshBasicMaterial
              color={palette.alert}
              transparent
              opacity={(1 - ringB) * 0.48}
              depthWrite={false}
            />
          </mesh>
        </>
      )}

      <Wheel x={L * 0.31} z={-W * 0.46} radius={wheelR} width={0.23} steer={entity.steer} palette={palette} />
      <Wheel x={L * 0.31} z={W * 0.46} radius={wheelR} width={0.23} steer={entity.steer} palette={palette} />
      <Wheel x={-L * 0.3} z={-W * 0.46} radius={wheelR} width={0.23} palette={palette} />
      <Wheel x={-L * 0.3} z={W * 0.46} radius={wheelR} width={0.23} palette={palette} />
    </group>
  );
}

/** Dynamic 3.5T Work Truck (5.10 x 1.90 x 2.20m) */
function WorkTruckMesh({
  L,
  W,
  H,
  entity,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  palette: ScenePalette;
}) {
  const wheelR = 0.36;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.18, W + 0.18]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.96, 0.24, W * 0.86]} />
        <meshStandardMaterial color={palette.tire} roughness={0.88} />
      </mesh>
      <mesh position={[L * 0.31, H * 0.56, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.34, H * 0.72, W * 0.94]} />
        <meshStandardMaterial color={palette.workTruckCab} roughness={0.58} metalness={0.16} />
      </mesh>
      <mesh position={[L * 0.485, H * 0.66, 0]}>
        <boxGeometry args={[0.04, H * 0.34, W * 0.84]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.25} metalness={0.25} />
      </mesh>
      <mesh position={[-L * 0.17, 0.74, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.62, 0.34, W * 0.96]} />
        <meshStandardMaterial color={palette.workTruckBed} roughness={0.82} />
      </mesh>
      <mesh position={[-L * 0.12, 1.22, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.36, 0.62, W * 0.72]} />
        <meshStandardMaterial color={palette.workTruckCargo} roughness={0.86} />
      </mesh>
      <Wheel x={L * 0.3} z={-W * 0.46} radius={wheelR} width={0.23} steer={entity.steer} palette={palette} />
      <Wheel x={L * 0.3} z={W * 0.46} radius={wheelR} width={0.23} steer={entity.steer} palette={palette} />
      <Wheel x={-L * 0.28} z={-W * 0.46} radius={wheelR} width={0.23} palette={palette} />
      <Wheel x={-L * 0.28} z={W * 0.46} radius={wheelR} width={0.23} palette={palette} />
    </group>
  );
}

/** Heavy Container Truck (8.50 x 2.50 x 3.20m) */
function HeavyTruckMesh({
  L,
  W,
  H,
  entity,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  palette: ScenePalette;
}) {
  const wheelR = 0.46;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.24, W + 0.24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.2} depthWrite={false} />
      </mesh>
      {/* Cab-over tractor (+X) */}
      <mesh position={[L * 0.36, H * 0.47, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.25, H * 0.74, W * 0.94]} />
        <meshStandardMaterial color={palette.heavyTruckCab} roughness={0.58} metalness={0.18} />
      </mesh>
      <mesh position={[L * 0.488, H * 0.58, 0]}>
        <boxGeometry args={[0.05, H * 0.32, W * 0.84]} />
        <meshStandardMaterial color={palette.egoGlass} roughness={0.25} metalness={0.3} />
      </mesh>
      {/* Architectural cargo container */}
      <mesh position={[-L * 0.14, H * 0.57, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.7, H * 0.78, W * 0.98]} />
        <meshStandardMaterial color={palette.heavyTruckContainer} roughness={0.72} metalness={0.1} />
      </mesh>
      {/* 6 wheels */}
      <Wheel x={L * 0.35} z={-W * 0.46} radius={wheelR} width={0.28} steer={entity.steer} palette={palette} />
      <Wheel x={L * 0.35} z={W * 0.46} radius={wheelR} width={0.28} steer={entity.steer} palette={palette} />
      <Wheel x={-L * 0.22} z={-W * 0.46} radius={wheelR} width={0.28} palette={palette} />
      <Wheel x={-L * 0.22} z={W * 0.46} radius={wheelR} width={0.28} palette={palette} />
      <Wheel x={-L * 0.38} z={-W * 0.46} radius={wheelR} width={0.28} palette={palette} />
      <Wheel x={-L * 0.38} z={W * 0.46} radius={wheelR} width={0.28} palette={palette} />
    </group>
  );
}

/** Taiwan White-Plate Scooter (1.90 x 0.72 x 1.45m, visibly slim <40% car width) */
function ScooterMesh({
  L,
  W,
  H,
  entity,
  palette,
}: {
  L: number;
  W: number;
  H: number;
  entity: SimEntityState;
  palette: ScenePalette;
}) {
  const h = hashId(entity.id);
  const bodyColor = palette.scooterBodies[h % palette.scooterBodies.length];
  const helmetColor = palette.riderHelmets[(h >>> 3) % palette.riderHelmets.length];
  // Subtle banking lean into turns
  const leanAngle = THREE.MathUtils.clamp(-entity.steer * 0.38, -0.22, 0.22);

  return (
    <group rotation={[leanAngle, 0, 0]}>
      {/* Slim ground shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[L + 0.08, W + 0.08]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.16} depthWrite={false} />
      </mesh>
      {/* Front & rear slim tires */}
      <mesh position={[L * 0.36, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 0.12, 12]} />
        <meshStandardMaterial color={palette.tire} roughness={0.92} />
      </mesh>
      <mesh position={[-L * 0.35, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 0.12, 12]} />
        <meshStandardMaterial color={palette.tire} roughness={0.92} />
      </mesh>
      {/* Step-through lower chassis deck */}
      <mesh position={[-0.02, 0.34, 0]} castShadow receiveShadow>
        <boxGeometry args={[L * 0.72, 0.22, W * 0.62]} />
        <meshStandardMaterial color={bodyColor} roughness={0.52} metalness={0.15} />
      </mesh>
      {/* Front fairing / leg shield (+X) */}
      <mesh position={[L * 0.3, 0.62, 0]} rotation={[0, 0, 0.22]} castShadow>
        <boxGeometry args={[0.28, 0.54, W * 0.66]} />
        <meshStandardMaterial color={bodyColor} roughness={0.5} metalness={0.15} />
      </mesh>
      {/* Headlight */}
      <mesh position={[L * 0.38, 0.84, 0]}>
        <boxGeometry args={[0.07, 0.1, 0.16]} />
        <meshStandardMaterial color={palette.egoHeadlight} emissive={palette.egoHeadlight} emissiveIntensity={0.45} />
      </mesh>
      {/* Handlebars */}
      <mesh position={[L * 0.22, 0.93, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.025, 0.025, W * 0.94, 8]} />
        <meshStandardMaterial color={palette.egoTrim} roughness={0.7} />
      </mesh>
      {/* Saddle seat */}
      <mesh position={[-L * 0.16, 0.64, 0]} castShadow>
        <boxGeometry args={[0.66, 0.14, W * 0.56]} />
        <meshStandardMaterial color={palette.tire} roughness={0.88} />
      </mesh>
      {/* Sculpted Rider Torso */}
      <mesh position={[-L * 0.08, 1.02, 0]} rotation={[0, 0, -0.15]} castShadow>
        <boxGeometry args={[0.3, 0.5, W * 0.62]} />
        <meshStandardMaterial color={palette.riderCoat} roughness={0.82} />
      </mesh>
      {/* Rider Helmet (high-contrast matte sphere for instant silhouette clarity) */}
      <mesh position={[-L * 0.02, H - 0.14, 0]} castShadow>
        <sphereGeometry args={[0.145, 14, 12]} />
        <meshStandardMaterial color={helmetColor} roughness={0.42} metalness={0.12} />
      </mesh>
    </group>
  );
}

/** Architectural scale figure for Pedestrian & Workzone Flagger (0.32 x 0.52 x 1.70m) */
function PedestrianMesh({
  W,
  H,
  entity,
  isFlagger,
  t,
  palette,
}: {
  W: number;
  H: number;
  entity: SimEntityState;
  isFlagger: boolean;
  t: number;
  palette: ScenePalette;
}) {
  const bodyColor = isFlagger
    ? palette.flaggerVest
    : palette.pedestrianBodies[hashId(entity.id) % palette.pedestrianBodies.length];
  const pantsColor = isFlagger ? palette.flaggerPants : palette.riderCoat;

  const movingFactor = Math.min(entity.speed / 1.1, 1.0);
  const strideAngle = Math.sin(entity.phase * 4.5 + t * 5.0) * 0.42 * movingFactor;
  // Flagger waves right arm & red baton smoothly even while standing!
  const flaggerWave = isFlagger ? -0.95 + Math.sin(t * 5.5 + entity.phase) * 0.58 : -strideAngle * 0.7;

  return (
    <group>
      {/* Grounded subtle contact disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <circleGeometry args={[0.24, 14]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>

      {/* Left leg (-Z) */}
      <group position={[0, 0.74, -W * 0.2]} rotation={[0, 0, strideAngle]}>
        <mesh position={[0, -0.36, 0]} castShadow>
          <boxGeometry args={[0.13, 0.72, 0.13]} />
          <meshStandardMaterial color={pantsColor} roughness={0.86} />
        </mesh>
      </group>
      {/* Right leg (+Z) */}
      <group position={[0, 0.74, W * 0.2]} rotation={[0, 0, -strideAngle]}>
        <mesh position={[0, -0.36, 0]} castShadow>
          <boxGeometry args={[0.13, 0.72, 0.13]} />
          <meshStandardMaterial color={pantsColor} roughness={0.86} />
        </mesh>
      </group>

      {/* Torso / shoulders */}
      <mesh position={[0, 1.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.24, 0.58, W * 0.78]} />
        <meshStandardMaterial color={bodyColor} roughness={0.78} />
      </mesh>

      {/* Left arm (-Z) */}
      <group position={[0, 1.3, -W * 0.44]} rotation={[0, 0, strideAngle * 0.7]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.1, 0.48, 0.1]} />
          <meshStandardMaterial color={bodyColor} roughness={0.8} />
        </mesh>
      </group>

      {/* Right arm (+Z) — holds waving red baton for flagger */}
      <group position={[0, 1.3, W * 0.44]} rotation={[isFlagger ? 0.35 : 0, 0, flaggerWave]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.1, 0.48, 0.1]} />
          <meshStandardMaterial color={bodyColor} roughness={0.8} />
        </mesh>
        {isFlagger && (
          <group position={[0.04, -0.48, 0]} rotation={[0, 0, -0.65]}>
            {/* Baton handle */}
            <mesh position={[0, -0.06, 0]}>
              <cylinderGeometry args={[0.022, 0.022, 0.14, 8]} />
              <meshStandardMaterial color={palette.tire} roughness={0.8} />
            </mesh>
            {/* Crisp coral-red baton wand */}
            <mesh position={[0, -0.36, 0]} castShadow>
              <cylinderGeometry args={[0.026, 0.026, 0.5, 10]} />
              <meshStandardMaterial
                color={palette.flaggerBaton}
                emissive={palette.flaggerBaton}
                emissiveIntensity={0.45}
                roughness={0.35}
              />
            </mesh>
          </group>
        )}
      </group>

      {/* Head / Helmet */}
      <mesh position={[0, H - 0.14, 0]} castShadow>
        <sphereGeometry args={[0.135, 14, 12]} />
        <meshStandardMaterial
          color={isFlagger ? palette.flaggerHelmet : palette.pedestrianHead}
          roughness={isFlagger ? 0.45 : 0.78}
        />
      </mesh>
    </group>
  );
}

export function EntityModels({
  actors,
  frame,
  dimensions,
  palette,
  onHoverEntity,
}: EntityModelsProps) {
  const actorMap = useMemo(() => {
    const map = new Map<string, TrajectoryActor>();
    for (const a of actors) {
      map.set(a.id, a);
    }
    return map;
  }, [actors]);

  if (!frame || frame.entities.length === 0) return null;

  return (
    <group name="dynamic-entities-root">
      {frame.entities.map((entity) => {
        const actor = actorMap.get(entity.id);
        const type = actor?.type ?? (entity.id === 'EGO' ? 'ego' : 'sedan');
        const dimFallback = dimensions?.entities?.[type];
        const L = actor?.length ?? dimFallback?.length ?? 4.55;
        const W = actor?.width ?? dimFallback?.width ?? 1.85;
        const H = actor?.height ?? dimFallback?.height ?? 1.5;

        const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHoverEntity({
            id: entity.id,
            label: actor?.label ?? entity.id,
            type,
            role: actor?.role ?? type,
            speed: entity.speed,
            state: entity.state,
            ehmi: entity.ehmi,
            siren: entity.siren,
            x: entity.x,
            y: entity.y,
          });
        };

        const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHoverEntity(null);
        };

        return (
          <group
            key={entity.id}
            position={[entity.x, 0, -entity.y]}
            rotation={[0, entity.heading, 0]}
            onPointerOver={handlePointerOver}
            onPointerOut={handlePointerOut}
          >
            {type === 'ego' && (
              <EgoMesh L={L} W={W} H={H} entity={entity} t={frame.t} palette={palette} />
            )}
            {type === 'sedan' && (
              <SedanMesh L={L} W={W} H={H} entity={entity} t={frame.t} palette={palette} />
            )}
            {type === 'ambulance' && (
              <AmbulanceMesh L={L} W={W} H={H} entity={entity} t={frame.t} palette={palette} />
            )}
            {type === 'work_truck' && (
              <WorkTruckMesh L={L} W={W} H={H} entity={entity} palette={palette} />
            )}
            {type === 'heavy_truck' && (
              <HeavyTruckMesh L={L} W={W} H={H} entity={entity} palette={palette} />
            )}
            {type === 'scooter' && (
              <ScooterMesh L={L} W={W} H={H} entity={entity} palette={palette} />
            )}
            {(type === 'pedestrian' || type === 'flagger') && (
              <PedestrianMesh
                W={W}
                H={H}
                entity={entity}
                isFlagger={type === 'flagger'}
                t={frame.t}
                palette={palette}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}
