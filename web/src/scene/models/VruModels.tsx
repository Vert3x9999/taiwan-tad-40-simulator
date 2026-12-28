import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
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
import { getSoftShadowTexture } from './VehicleModels';
import { useSimStore } from '../../store/simStore';
import {
  getEntityModelKey,
  useClonedGlbModel,
  useInstancedGlbParts,
} from '../ModelLoader';

export interface VruModelsProps {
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

const COLOR_BATON_RED = new THREE.Color('#FF3B30');

/**
 * 100% GLB-driven InstancedMesh crowd renderer for all `pedestrian` actors.
 * Uses pedestrian.glb parts extracted via ModelLoader (baked +PI/2 Y alignment)
 * with subtle grounded walking stride sway and zero per-frame React re-renders.
 */
function PedestrianCrowdGlbInstanced({
  pedestrians,
  roadGeometry,
  dimensions,
  theme = 'dark',
  fallbackFrameRef,
  onHoverEntity,
}: {
  pedestrians: TrajectoryActor[];
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  theme?: ThemeMode;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}) {
  const count = pedestrians.length;
  const parts = useInstancedGlbParts('pedestrian', theme);
  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  const hasBakedContactAo = useMemo(
    () => parts.some((p) => p.isContactAo),
    [parts]
  );

  // Pre-allocated scratch math objects (ZERO per-frame GC allocations)
  const scratch = useMemo(
    () => ({
      parentMat: new THREE.Matrix4(),
      worldMat: new THREE.Matrix4(),
      shadowLocal: new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0.011, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
        new THREE.Vector3(0.68, 0.68, 1)
      ),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scl: new THREE.Vector3(1, 1, 1),
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
      hiddenMat: new THREE.Matrix4().makeScale(0, 0, 0),
      entityMap: new Map<string, SimEntityState>(),
    }),
    []
  );

  const defaultH = getMetricDim(dimensions, 'pedestrian', {
    length: 0.32,
    width: 0.52,
    height: 1.7,
  }).height;

  useFrame((state) => {
    if (count === 0) return;

    const live = useSimStore.getState().liveFrame ?? fallbackFrameRef.current;
    const t = live?.t ?? state.clock.elapsedTime;
    scratch.entityMap.clear();
    if (live) {
      for (let i = 0; i < live.entities.length; i++) {
        const e = live.entities[i];
        scratch.entityMap.set(e.id, e);
      }
    }

    const shadowMesh = shadowRef.current;

    for (let i = 0; i < count; i++) {
      const actor = pedestrians[i];
      const ent = scratch.entityMap.get(actor.id);
      if (!ent) {
        for (let p = 0; p < parts.length; p++) {
          meshRefs.current[p]?.setMatrixAt(i, scratch.hiddenMat);
        }
        shadowMesh?.setMatrixAt(i, scratch.hiddenMat);
        continue;
      }

      const hScale = THREE.MathUtils.clamp(
        (actor.height || defaultH) / 1.7,
        0.85,
        1.15
      );
      const zElev = hasRoadSlopeGrade(roadGeometry)
        ? getRoadElevationPhys(ent.x, ent.y, roadGeometry)
        : typeof ent.z === 'number' && Number.isFinite(ent.z)
          ? ent.z
          : 0;
      const [px, py, pz] = physToThree(ent.x, ent.y, zElev);
      const speed = Math.max(0, ent.speed);
      const walkAmp = Math.min(1.0, speed * 0.72);
      const stridePhase = t * 6.2 + ent.phase;

      // Subtle grounded walking lean & elastic stride scale anchored at y = 0 (never floats!)
      const rollSway = Math.sin(stridePhase) * walkAmp * 0.048;
      const pitchLean = walkAmp * 0.032 + Math.cos(stridePhase * 2) * walkAmp * 0.012;
      const strideStretchY = 1.0 + Math.abs(Math.sin(stridePhase)) * walkAmp * 0.018;

      scratch.pos.set(px, py, pz);
      scratch.euler.set(rollSway, ent.heading, -pitchLean, 'YXZ');
      scratch.quat.setFromEuler(scratch.euler);
      scratch.scl.set(hScale, hScale * strideStretchY, hScale);
      scratch.parentMat.compose(scratch.pos, scratch.quat, scratch.scl);

      for (let p = 0; p < parts.length; p++) {
        const instMesh = meshRefs.current[p];
        if (!instMesh) continue;
        scratch.worldMat.multiplyMatrices(
          scratch.parentMat,
          parts[p].localMatrix
        );
        instMesh.setMatrixAt(i, scratch.worldMat);
      }

      if (shadowMesh && !hasBakedContactAo) {
        scratch.euler.set(0, ent.heading, 0, 'YXZ');
        scratch.quat.setFromEuler(scratch.euler);
        scratch.scl.set(hScale, hScale, hScale);
        scratch.parentMat.compose(scratch.pos, scratch.quat, scratch.scl);
        scratch.worldMat.multiplyMatrices(
          scratch.parentMat,
          scratch.shadowLocal
        );
        shadowMesh.setMatrixAt(i, scratch.worldMat);
      }
    }

    for (let p = 0; p < parts.length; p++) {
      const instMesh = meshRefs.current[p];
      if (instMesh) instMesh.instanceMatrix.needsUpdate = true;
    }
    if (shadowMesh && !hasBakedContactAo) {
      shadowMesh.instanceMatrix.needsUpdate = true;
    }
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
    <group name="pedestrian-crowd-glb-instanced">
      {!hasBakedContactAo && (
        <instancedMesh
          key={`ped-shadow-${count}`}
          ref={shadowRef}
          args={[undefined, undefined, count]}
          frustumCulled={false}
        >
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            map={shadowTex ?? undefined}
            color="#000000"
            transparent
            opacity={0.38}
            depthWrite={false}
          />
        </instancedMesh>
      )}
      {parts.map((part, idx) => (
        <instancedMesh
          key={`${part.name}-${idx}-${count}`}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          args={[part.geometry, part.material, count]}
          castShadow={!part.isContactAo}
          receiveShadow={!part.isContactAo}
          renderOrder={part.isContactAo ? 1 : 0}
          frustumCulled={false}
          onPointerOver={part.isContactAo ? undefined : handleHover}
          onPointerOut={
            part.isContactAo
              ? undefined
              : (e) => {
                  e.stopPropagation();
                  onHoverEntity(null);
                }
          }
        />
      ))}
    </group>
  );
}

/**
 * 100% GLB-driven specialized VRU: ped_stroller, ped_wheelchair, flagger, crossing_guard.
 * Wraps loaded glTF (+Y up, +Z forward) inside <group rotation={[0, Math.PI / 2, 0]}>
 * and animates flagger baton glow/swing & subtle grounded gait without ever floating off y = 0.
 */
function SpecialVruGlbActor({
  actor,
  roadGeometry,
  dimensions,
  climate,
  theme = 'dark',
  fallbackFrameRef,
  onHoverEntity,
}: {
  actor: TrajectoryActor;
  roadGeometry?: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  climate: ClimateProfile;
  theme?: ThemeMode;
  fallbackFrameRef: React.MutableRefObject<SimFrame | null>;
  onHoverEntity: (info: HoveredEntity | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const animRef = useRef<THREE.Group>(null);
  const latestStateRef = useRef<SimEntityState | null>(null);
  const batonPivotRef = useRef<
    WeakMap<
      THREE.Object3D,
      { pivot: THREE.Vector3; basePos: THREE.Vector3; baseQuat: THREE.Quaternion }
    >
  >(new WeakMap());
  const scratchBaton = useMemo(
    () => ({
      swingEuler: new THREE.Euler(),
      swingQuat: new THREE.Quaternion(),
      rotatedPivot: new THREE.Vector3(),
      box: new THREE.Box3(),
      center: new THREE.Vector3(),
    }),
    []
  );

  const modelKey = getEntityModelKey(actor.type);
  const model = useClonedGlbModel(modelKey, theme);
  const shadowTex = useMemo(() => getSoftShadowTexture(), []);

  const dim = getMetricDim(dimensions, actor.type, {
    length: actor.length || 0.6,
    width: actor.width || 0.55,
    height: actor.height || 1.68,
  });
  const L = actor.length || dim.length;
  const W = actor.width || dim.width;
  const isLowLight =
    isHeadlightsOn(climate.time_of_day, climate.weather) ||
    climate.weather === 'light_rain';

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
    const zElev = hasRoadSlopeGrade(roadGeometry)
      ? getRoadElevationPhys(ent.x, ent.y, roadGeometry)
      : typeof ent.z === 'number' && Number.isFinite(ent.z)
        ? ent.z
        : 0;
    const [px, py, pz] = physToThree(ent.x, ent.y, zElev);
    root.position.set(px, py, pz);
    root.rotation.set(0, ent.heading, 0);

    const wallT = state.clock.elapsedTime;
    const speed = Math.max(0, ent.speed);

    if (animRef.current) {
      if (actor.type === 'flagger') {
        // Subtle signaling cadence anchored cleanly at y = 0
        animRef.current.rotation.y =
          Math.PI / 2 + Math.sin(wallT * 2.8 + ent.phase) * 0.14;
        animRef.current.rotation.x = Math.sin(wallT * 5.6 + ent.phase) * 0.025;
        animRef.current.scale.set(1, 1, 1);
      } else if (actor.type === 'crossing_guard') {
        animRef.current.rotation.y =
          Math.PI / 2 + Math.sin(wallT * 2.2 + ent.phase) * 0.16;
        animRef.current.rotation.x = Math.sin(wallT * 4.4 + ent.phase) * 0.02;
        animRef.current.scale.set(1, 1, 1);
      } else if (actor.type === 'ped_stroller') {
        const walkAmp = Math.min(1.0, speed * 0.72);
        animRef.current.rotation.y = Math.PI / 2;
        animRef.current.rotation.x =
          Math.sin(wallT * 5.8 + ent.phase) * walkAmp * 0.025;
        animRef.current.scale.set(
          1,
          1 + Math.abs(Math.sin(wallT * 5.8 + ent.phase)) * walkAmp * 0.012,
          1
        );
      } else {
        // ped_wheelchair stays firmly seated and level on wheels at y = 0
        animRef.current.rotation.set(0, Math.PI / 2, 0);
        animRef.current.scale.set(1, 1, 1);
      }
    }

    // Drive flagger/guard LED baton glow + subtle local baton swing
    const batonMats = model.emissives.baton;
    if (batonMats.length > 0) {
      const batonIntensity =
        (isLowLight ? 2.3 : 1.65) + Math.sin(wallT * 6.0 + ent.phase) * 0.25;
      for (let i = 0; i < batonMats.length; i++) {
        batonMats[i].color.copy(COLOR_BATON_RED);
        batonMats[i].emissive.copy(COLOR_BATON_RED);
        batonMats[i].emissiveIntensity = batonIntensity;
      }
    }

    const batonNodes = model.emissives.batonNodes;
    if (batonNodes.length > 0) {
      const swing = Math.sin(wallT * 5.2 + ent.phase) * 0.24;
      for (let i = 0; i < batonNodes.length; i++) {
        const node = batonNodes[i];
        let info = batonPivotRef.current.get(node);
        if (!info) {
          const pivot = new THREE.Vector3(0, 1.15, 0);
          if (node instanceof THREE.Mesh && node.geometry) {
            node.geometry.computeBoundingBox();
            if (node.geometry.boundingBox) {
              scratchBaton.box.copy(node.geometry.boundingBox);
              scratchBaton.box.getCenter(scratchBaton.center);
              // Pivot at lower grip end of baton so it swings cleanly from the hand
              pivot.set(
                scratchBaton.center.x,
                scratchBaton.box.min.y + 0.06,
                scratchBaton.center.z
              );
            }
          }
          info = {
            pivot,
            basePos: node.position.clone(),
            baseQuat: node.quaternion.clone(),
          };
          batonPivotRef.current.set(node, info);
        }

        scratchBaton.swingEuler.set(swing, 0, swing * 0.45);
        scratchBaton.swingQuat.setFromEuler(scratchBaton.swingEuler);
        node.quaternion.copy(info.baseQuat).multiply(scratchBaton.swingQuat);
        scratchBaton.rotatedPivot
          .copy(info.pivot)
          .applyQuaternion(scratchBaton.swingQuat);
        node.position
          .copy(info.basePos)
          .add(info.pivot)
          .sub(scratchBaton.rotatedPivot);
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
      {/* Fallback ground shadow only if GLB lacks baked mesh_contact_ao */}
      {!model.hasContactAo && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, 0]} renderOrder={1}>
          <planeGeometry args={[Math.max(0.75, L * 1.12), Math.max(0.75, W * 1.24)]} />
          <meshBasicMaterial
            map={shadowTex ?? undefined}
            color="#000000"
            transparent
            opacity={0.4}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* glTF (+Y up, +Z forward) oriented +PI/2 around +Y so forward maps strictly onto local +X */}
      <group ref={animRef} rotation={[0, Math.PI / 2, 0]}>
        <primitive object={model.scene} />
      </group>
    </group>
  );
}

export function VruModels({
  actors,
  frame,
  roadGeometry,
  dimensions,
  palette: _palette,
  climate,
  theme = 'dark',
  variantKey = '',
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
      {pedestrians.length > 0 && (
        <PedestrianCrowdGlbInstanced
          key={`ped-crowd-${variantKey}-${pedestrians.length}`}
          pedestrians={pedestrians}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={theme}
          fallbackFrameRef={fallbackFrameRef}
          onHoverEntity={onHoverEntity}
        />
      )}
      {specialVrus.map((actor) => (
        <SpecialVruGlbActor
          key={`${variantKey}:${actor.id}`}
          actor={actor}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          climate={climate}
          theme={theme}
          fallbackFrameRef={fallbackFrameRef}
          onHoverEntity={onHoverEntity}
        />
      ))}
    </group>
  );
}
