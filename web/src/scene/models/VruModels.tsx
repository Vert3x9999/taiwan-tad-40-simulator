import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  HoveredEntity,
  SimEntityState,
  SimFrame,
  TrajectoryActor,
} from '../../types/tad';
import { physToThree } from '../coords';
import { getMetricDim, hashId, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { getSoftShadowTexture } from './VehicleModels';
import { useSimStore } from '../../store/simStore';

export interface VruModelsProps {
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  climate: ClimateProfile;
  onHoverEntity: (info: HoveredEntity | null) => void;
}

/**
 * InstancedMesh crowd renderer for all `pedestrian` actors (zero per-pedestrian React meshes).
 * Articulated torso, head, left/right legs, left/right arms & soft ground shadow disc updated in useFrame.
 */
function PedestrianCrowdInstanced({
  pedestrians,
  dimensions,
  palette,
  fallbackFrameRef,
  onHoverEntity,
}: {
  pedestrians: TrajectoryActor[];
  dimensions: DimensionsConfig | null;
  palette: ScenePalette;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}) {
  const count = pedestrians.length;
  const torsoRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const legLRef = useRef<THREE.InstancedMesh>(null);
  const legRRef = useRef<THREE.InstancedMesh>(null);
  const armLRef = useRef<THREE.InstancedMesh>(null);
  const armRRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);

  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  // Pre-allocated scratch math objects (ZERO per-frame GC allocations)
  const scratch = useMemo(
    () => ({
      parentMat: new THREE.Matrix4(),
      localMat: new THREE.Matrix4(),
      worldMat: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scl: new THREE.Vector3(1, 1, 1),
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
      yAxis: new THREE.Vector3(0, 1, 0),
      hiddenMat: new THREE.Matrix4().makeScale(0, 0, 0),
      color: new THREE.Color(),
    }),
    []
  );

  // Per-instance coat colors
  useEffect(() => {
    const torso = torsoRef.current;
    const armL = armLRef.current;
    const armR = armRRef.current;
    if (!torso || count === 0) return;

    for (let i = 0; i < count; i++) {
      const idx = hashId(pedestrians[i].id) % palette.pedestrianBodies.length;
      scratch.color.set(palette.pedestrianBodies[idx]);
      torso.setColorAt(i, scratch.color);
      armL?.setColorAt(i, scratch.color);
      armR?.setColorAt(i, scratch.color);
    }
    if (torso.instanceColor) torso.instanceColor.needsUpdate = true;
    if (armL?.instanceColor) armL.instanceColor.needsUpdate = true;
    if (armR?.instanceColor) armR.instanceColor.needsUpdate = true;
  }, [pedestrians, count, palette.pedestrianBodies, scratch]);

  const defaultH = getMetricDim(dimensions, 'pedestrian', {
    length: 0.32,
    width: 0.52,
    height: 1.7,
  }).height;

  useFrame((state) => {
    if (count === 0) return;
    const torso = torsoRef.current;
    const head = headRef.current;
    const legL = legLRef.current;
    const legR = legRRef.current;
    const armL = armLRef.current;
    const armR = armRRef.current;
    const shadow = shadowRef.current;
    if (!torso || !head || !legL || !legR || !armL || !armR || !shadow) return;

    const live = useSimStore.getState().liveFrame ?? fallbackFrameRef.current;
    const t = live?.t ?? state.clock.elapsedTime;
    const entityMap = new Map<string, SimEntityState>();
    if (live) {
      for (const e of live.entities) entityMap.set(e.id, e);
    }

    for (let i = 0; i < count; i++) {
      const actor = pedestrians[i];
      const ent = entityMap.get(actor.id);
      if (!ent) {
        torso.setMatrixAt(i, scratch.hiddenMat);
        head.setMatrixAt(i, scratch.hiddenMat);
        legL.setMatrixAt(i, scratch.hiddenMat);
        legR.setMatrixAt(i, scratch.hiddenMat);
        armL.setMatrixAt(i, scratch.hiddenMat);
        armR.setMatrixAt(i, scratch.hiddenMat);
        shadow.setMatrixAt(i, scratch.hiddenMat);
        continue;
      }

      const hScale = (actor.height || defaultH) / 1.7;
      const [px, py, pz] = physToThree(ent.x, ent.y, 0);
      const speed = Math.max(0, ent.speed);
      const walkAmp = Math.min(0.55, speed * 0.38);
      const swing = Math.sin(t * 6.4 + ent.phase) * walkAmp;
      const bob = Math.abs(Math.sin(t * 6.4 + ent.phase)) * walkAmp * 0.06;

      // Base actor transform
      scratch.pos.set(px, py, pz);
      scratch.quat.setFromAxisAngle(scratch.yAxis, ent.heading);
      scratch.scl.set(hScale, hScale, hScale);
      scratch.parentMat.compose(scratch.pos, scratch.quat, scratch.scl);

      // Ground shadow
      scratch.euler.set(-Math.PI / 2, 0, 0);
      scratch.localMat.compose(
        scratch.pos.set(0, 0.012, 0),
        scratch.quat.setFromEuler(scratch.euler),
        scratch.scl.set(0.68, 0.68, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      shadow.setMatrixAt(i, scratch.worldMat);

      // Torso
      scratch.localMat.compose(
        scratch.pos.set(0, 1.06 + bob, 0),
        scratch.quat.identity(),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      torso.setMatrixAt(i, scratch.worldMat);

      // Head
      scratch.localMat.compose(
        scratch.pos.set(0.01, 1.54 + bob, 0),
        scratch.quat.identity(),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      head.setMatrixAt(i, scratch.worldMat);

      // Left leg (z = -0.095)
      scratch.euler.set(0, 0, swing);
      scratch.localMat.compose(
        scratch.pos.set(Math.sin(swing) * 0.12, 0.39 + bob * 0.3, -0.095),
        scratch.quat.setFromEuler(scratch.euler),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      legL.setMatrixAt(i, scratch.worldMat);

      // Right leg (z = +0.095)
      scratch.euler.set(0, 0, -swing);
      scratch.localMat.compose(
        scratch.pos.set(-Math.sin(swing) * 0.12, 0.39 + bob * 0.3, 0.095),
        scratch.quat.setFromEuler(scratch.euler),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      legR.setMatrixAt(i, scratch.worldMat);

      // Left arm (swings opposite to left leg)
      scratch.euler.set(0, 0, -swing * 0.8);
      scratch.localMat.compose(
        scratch.pos.set(-Math.sin(swing) * 0.08, 1.02 + bob, -0.22),
        scratch.quat.setFromEuler(scratch.euler),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      armL.setMatrixAt(i, scratch.worldMat);

      // Right arm
      scratch.euler.set(0, 0, swing * 0.8);
      scratch.localMat.compose(
        scratch.pos.set(Math.sin(swing) * 0.08, 1.02 + bob, 0.22),
        scratch.quat.setFromEuler(scratch.euler),
        scratch.scl.set(1, 1, 1)
      );
      scratch.worldMat.multiplyMatrices(scratch.parentMat, scratch.localMat);
      armR.setMatrixAt(i, scratch.worldMat);
    }

    torso.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    legL.instanceMatrix.needsUpdate = true;
    legR.instanceMatrix.needsUpdate = true;
    armL.instanceMatrix.needsUpdate = true;
    armR.instanceMatrix.needsUpdate = true;
    shadow.instanceMatrix.needsUpdate = true;
  });

  if (count === 0) return null;

  const handleHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined) return;
    const actor = pedestrians[e.instanceId];
    if (!actor) return;
    const live = useSimStore.getState().liveFrame ?? fallbackFrameRef.current;
    const ent = live?.entities.find((item) => item.id === actor.id);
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

  return (
    <group name="pedestrian-crowd-instanced">
      <instancedMesh ref={shadowRef} args={[undefined, undefined, count]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#000000"
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </instancedMesh>
      <instancedMesh
        ref={torsoRef}
        args={[undefined, undefined, count]}
        castShadow
        receiveShadow
        frustumCulled={false}
        onPointerOver={handleHover}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverEntity(null);
        }}
      >
        <capsuleGeometry args={[0.145, 0.34, 6, 10]} />
        <meshStandardMaterial color="#FFFFFF" roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <sphereGeometry args={[0.115, 12, 10]} />
        <meshStandardMaterial color={palette.pedestrianHead} roughness={0.76} />
      </instancedMesh>
      <instancedMesh ref={legLRef} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <capsuleGeometry args={[0.055, 0.44, 4, 8]} />
        <meshStandardMaterial color={palette.pedestrianPants} roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={legRRef} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <capsuleGeometry args={[0.055, 0.44, 4, 8]} />
        <meshStandardMaterial color={palette.pedestrianPants} roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={armLRef} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <capsuleGeometry args={[0.042, 0.32, 4, 8]} />
        <meshStandardMaterial color="#FFFFFF" roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={armRRef} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <capsuleGeometry args={[0.042, 0.32, 4, 8]} />
        <meshStandardMaterial color="#FFFFFF" roughness={0.84} />
      </instancedMesh>
    </group>
  );
}

/** Articulated specialized VRU: ped_stroller, ped_wheelchair, flagger, crossing_guard */
function SpecialVruActor({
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
  const legLRef = useRef<THREE.Mesh>(null);
  const legRRef = useRef<THREE.Mesh>(null);
  const waveArmRef = useRef<THREE.Group>(null);
  const latestStateRef = useRef<SimEntityState | null>(null);

  const shadowTex = useMemo(() => getSoftShadowTexture(), []);
  const dim = getMetricDim(dimensions, actor.type, {
    length: actor.length || 0.6,
    width: actor.width || 0.55,
    height: actor.height || 1.68,
  });
  const L = actor.length || dim.length;
  const W = actor.width || dim.width;
  const H = actor.height || dim.height;
  const isLowLight = isHeadlightsOn(climate.time_of_day, climate.weather);
  const coatColor = palette.pedestrianBodies[hashId(actor.id) % palette.pedestrianBodies.length];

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

    const t = live?.t ?? state.clock.elapsedTime;
    const walkAmp = Math.min(0.45, Math.max(0, ent.speed) * 0.36);
    const swing = Math.sin(t * 6.0 + ent.phase) * walkAmp;

    if (legLRef.current) legLRef.current.rotation.z = swing;
    if (legRRef.current) legRRef.current.rotation.z = -swing;

    if (waveArmRef.current) {
      if (actor.type === 'flagger') {
        waveArmRef.current.rotation.x = Math.sin(t * 5.2 + ent.phase) * 0.68 - 0.35;
      } else if (actor.type === 'crossing_guard') {
        waveArmRef.current.rotation.x = Math.sin(t * 3.8 + ent.phase) * 0.45 - 0.25;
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

  return (
    <group
      ref={rootRef}
      visible={false}
      name={`vru-${actor.id}`}
      onPointerOver={handleOver}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHoverEntity(null);
      }}
    >
      {/* Soft ground shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <planeGeometry args={[Math.max(0.75, L * 1.15), Math.max(0.75, W * 1.3)]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#000000"
          transparent
          opacity={0.42}
          depthWrite={false}
        />
      </mesh>

      {actor.type === 'ped_stroller' && (
        <group>
          {/* Walking parent behind stroller (local -X) */}
          <group position={[-L * 0.26, 0, 0]}>
            <mesh ref={legLRef} position={[0, 0.38, -0.09]} castShadow>
              <capsuleGeometry args={[0.055, 0.42, 4, 8]} />
              <meshStandardMaterial color={palette.pedestrianPants} roughness={0.86} />
            </mesh>
            <mesh ref={legRRef} position={[0, 0.38, 0.09]} castShadow>
              <capsuleGeometry args={[0.055, 0.42, 4, 8]} />
              <meshStandardMaterial color={palette.pedestrianPants} roughness={0.86} />
            </mesh>
            <mesh position={[0, 1.05, 0]} castShadow>
              <capsuleGeometry args={[0.14, 0.34, 6, 10]} />
              <meshStandardMaterial color={coatColor} roughness={0.8} />
            </mesh>
            <mesh position={[0.02, Math.min(H - 0.14, 1.52), 0]} castShadow>
              <sphereGeometry args={[0.115, 12, 10]} />
              <meshStandardMaterial color={palette.pedestrianHead} roughness={0.76} />
            </mesh>
            {/* Arms pushing stroller handle */}
            <mesh position={[0.2, 1.02, -0.18]} rotation={[0, 0, 1.15]} castShadow>
              <capsuleGeometry args={[0.04, 0.34, 4, 8]} />
              <meshStandardMaterial color={coatColor} roughness={0.82} />
            </mesh>
            <mesh position={[0.2, 1.02, 0.18]} rotation={[0, 0, 1.15]} castShadow>
              <capsuleGeometry args={[0.04, 0.34, 4, 8]} />
              <meshStandardMaterial color={coatColor} roughness={0.82} />
            </mesh>
          </group>
          {/* Sculpted baby stroller in front (local +X) */}
          <group position={[L * 0.2, 0, 0]}>
            {/* Bassinet / seat body */}
            <mesh position={[0.02, 0.56, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.56, 0.32, W * 0.78]} />
              <meshStandardMaterial color={palette.strollerCanopy} roughness={0.72} />
            </mesh>
            {/* Rounded sun canopy */}
            <mesh position={[-0.1, 0.82, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[W * 0.38, W * 0.38, 0.46, 12, 1, false, 0, Math.PI]} />
              <meshStandardMaterial color={palette.strollerCanopy} roughness={0.74} side={THREE.DoubleSide} />
            </mesh>
            {/* Handle bar */}
            <mesh position={[-0.24, 0.94, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.02, 0.02, W * 0.78, 8]} />
              <meshStandardMaterial color={palette.strollerFrame} roughness={0.5} metalness={0.5} />
            </mesh>
            {/* 4 small stroller wheels */}
            {[
              [0.24, -W * 0.36],
              [0.24, W * 0.36],
              [-0.2, -W * 0.36],
              [-0.2, W * 0.36],
            ].map(([wx, wz], idx) => (
              <mesh key={idx} position={[wx, 0.11, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.11, 0.11, 0.05, 12]} />
                <meshStandardMaterial color={palette.tire} roughness={0.9} />
              </mesh>
            ))}
          </group>
        </group>
      )}

      {actor.type === 'ped_wheelchair' && (
        <group>
          {/* Large rear spoked wheels */}
          {[-W * 0.46, W * 0.46].map((wz, idx) => (
            <group key={idx} position={[-0.12, 0.32, wz]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <torusGeometry args={[0.31, 0.028, 8, 20]} />
                <meshStandardMaterial color={palette.tire} roughness={0.9} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.24, 0.24, 0.02, 12]} />
                <meshStandardMaterial color={palette.wheelchairFrame} roughness={0.4} metalness={0.6} transparent opacity={0.45} />
              </mesh>
            </group>
          ))}
          {/* Front small casters */}
          {[-W * 0.38, W * 0.38].map((wz, idx) => (
            <mesh key={idx} position={[0.34, 0.1, wz]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.1, 0.1, 0.04, 12]} />
              <meshStandardMaterial color={palette.tire} roughness={0.9} />
            </mesh>
          ))}
          {/* Wheelchair seat & backrest */}
          <mesh position={[0, 0.5, 0]} castShadow>
            <boxGeometry args={[0.48, 0.08, W * 0.72]} />
            <meshStandardMaterial color={palette.strollerFrame} roughness={0.75} />
          </mesh>
          <mesh position={[-0.22, 0.82, 0]} castShadow>
            <boxGeometry args={[0.08, 0.56, W * 0.72]} />
            <meshStandardMaterial color={palette.strollerFrame} roughness={0.75} />
          </mesh>
          {/* Seated person */}
          <mesh position={[-0.08, 0.84, 0]} castShadow>
            <capsuleGeometry args={[0.14, 0.28, 6, 10]} />
            <meshStandardMaterial color={coatColor} roughness={0.82} />
          </mesh>
          <mesh position={[0.14, 0.52, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <capsuleGeometry args={[0.09, 0.22, 4, 8]} />
            <meshStandardMaterial color={palette.pedestrianPants} roughness={0.86} />
          </mesh>
          <mesh position={[-0.04, Math.min(H - 0.12, 1.2), 0]} castShadow>
            <sphereGeometry args={[0.115, 12, 10]} />
            <meshStandardMaterial color={palette.pedestrianHead} roughness={0.76} />
          </mesh>
        </group>
      )}

      {(actor.type === 'flagger' || actor.type === 'crossing_guard') && (
        <group>
          {/* Legs */}
          <mesh ref={legLRef} position={[0, 0.39, -0.095]} castShadow>
            <capsuleGeometry args={[0.058, 0.44, 4, 8]} />
            <meshStandardMaterial color={palette.flaggerPants} roughness={0.86} />
          </mesh>
          <mesh ref={legRRef} position={[0, 0.39, 0.095]} castShadow>
            <capsuleGeometry args={[0.058, 0.44, 4, 8]} />
            <meshStandardMaterial color={palette.flaggerPants} roughness={0.86} />
          </mesh>
          {/* High-vis safety vest torso */}
          <mesh position={[0, 1.07, 0]} castShadow>
            <capsuleGeometry args={[0.155, 0.34, 6, 10]} />
            <meshStandardMaterial
              color={actor.type === 'flagger' ? palette.flaggerVest : palette.guardVest}
              roughness={0.62}
            />
          </mesh>
          {/* Reflective silver horizontal vest band */}
          <mesh position={[0, 1.04, 0]}>
            <cylinderGeometry args={[0.162, 0.162, 0.08, 12]} />
            <meshStandardMaterial color="#E8EEF5" roughness={0.3} metalness={0.45} />
          </mesh>
          {/* Head + hard hat / cap */}
          <mesh position={[0.01, 1.52, 0]} castShadow>
            <sphereGeometry args={[0.115, 12, 10]} />
            <meshStandardMaterial color={palette.pedestrianHead} roughness={0.76} />
          </mesh>
          <mesh position={[0.01, 1.61, 0]} castShadow>
            <sphereGeometry args={[0.128, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            <meshStandardMaterial
              color={actor.type === 'flagger' ? palette.flaggerHelmet : palette.guardVest}
              roughness={0.45}
            />
          </mesh>
          {/* Left arm */}
          <mesh position={[0, 1.02, -0.22]} castShadow>
            <capsuleGeometry args={[0.044, 0.32, 4, 8]} />
            <meshStandardMaterial color={palette.flaggerPants} roughness={0.84} />
          </mesh>
          {/* Articulated waving right arm + red LED baton / STOP flag */}
          <group ref={waveArmRef} position={[0.05, 1.24, 0.22]}>
            <mesh position={[0.1, 0.1, 0.06]} rotation={[0.45, 0, -0.45]} castShadow>
              <capsuleGeometry args={[0.044, 0.3, 4, 8]} />
              <meshStandardMaterial color={palette.flaggerPants} roughness={0.84} />
            </mesh>
            {actor.type === 'flagger' ? (
              <mesh position={[0.22, 0.34, 0.16]} rotation={[0.35, 0, -0.35]}>
                <cylinderGeometry args={[0.024, 0.024, 0.52, 10]} />
                <meshStandardMaterial
                  color={palette.flaggerBaton}
                  emissive={palette.flaggerBaton}
                  emissiveIntensity={isLowLight ? 1.65 : 1.2}
                  toneMapped={false}
                />
              </mesh>
            ) : (
              <group position={[0.2, 0.32, 0.14]} rotation={[0.25, 0, -0.3]}>
                <mesh>
                  <cylinderGeometry args={[0.016, 0.016, 0.56, 8]} />
                  <meshStandardMaterial color={palette.rim} roughness={0.5} metalness={0.4} />
                </mesh>
                <mesh position={[0.02, 0.2, 0.12]}>
                  <boxGeometry args={[0.02, 0.26, 0.28]} />
                  <meshStandardMaterial color={palette.guardFlag} roughness={0.6} />
                </mesh>
              </group>
            )}
          </group>
        </group>
      )}
    </group>
  );
}

export function VruModels({
  actors,
  frame,
  dimensions,
  palette,
  climate,
  onHoverEntity,
}: VruModelsProps) {
  const fallbackFrameRef = useRef<SimFrame | null>(frame);
  fallbackFrameRef.current = frame;

  const pedestrians = useMemo(
    () => actors.filter((a) => a.type === 'pedestrian'),
    [actors]
  );
  const specialVrus = useMemo(
    () =>
      actors.filter(
        (a) =>
          a.type === 'ped_stroller' ||
          a.type === 'ped_wheelchair' ||
          a.type === 'flagger' ||
          a.type === 'crossing_guard'
      ),
    [actors]
  );

  return (
    <group name="vru-models-root">
      <PedestrianCrowdInstanced
        pedestrians={pedestrians}
        dimensions={dimensions}
        palette={palette}
        fallbackFrameRef={fallbackFrameRef}
        onHoverEntity={onHoverEntity}
      />
      {specialVrus.map((actor) => (
        <SpecialVruActor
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
