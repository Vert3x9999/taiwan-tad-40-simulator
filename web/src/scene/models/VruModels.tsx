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
import { physToThree } from '../coords';
import { getMetricDim, type ScenePalette } from '../themePalette';
import { isHeadlightsOn } from '../WeatherClimateRig';
import { getSoftShadowTexture } from './VehicleModels';
import { useSimStore } from '../../store/simStore';
import {
  getEntityModelKey,
  useClonedGlbModel,
} from '../ModelLoader';
import { getWalkableGroundElevationPhys } from '../TaiwanRoadMarkingLibrary';
import { ArticulatedPedestrian } from './ArticulatedPedestrian';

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
    const zElev =
      typeof ent.z === 'number' && Number.isFinite(ent.z) && ent.z > 0.25
        ? ent.z
        : getWalkableGroundElevationPhys(ent.x, ent.y, roadGeometry);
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
      {pedestrians.map((actor) => (
        <ArticulatedPedestrian
          key={`${variantKey}:ped:${actor.id}`}
          actor={actor}
          roadGeometry={roadGeometry}
          dimensions={dimensions}
          theme={theme}
          fallbackFrameRef={fallbackFrameRef}
          onHoverEntity={onHoverEntity}
        />
      ))}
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
