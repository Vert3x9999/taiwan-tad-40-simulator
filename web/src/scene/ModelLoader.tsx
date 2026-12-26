import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { EntityType, StaticProp, TrajectoryActor } from '../types/tad';

/**
 * Self-hosted asset & Draco decoder base paths built exclusively from import.meta.env.BASE_URL.
 * Zero external CDN or hardcoded host paths.
 */
const rawBase = import.meta.env.BASE_URL || '/';
const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

export const MODELS_BASE_URL = `${normalizedBase}models/`;
export const DRACO_DECODER_PATH = `${normalizedBase}draco/`;

// Configure drei's default Draco path globally to self-hosted /draco/ as a second safety net
useGLTF.setDecoderPath(DRACO_DECODER_PATH);

export type ModelAssetKey =
  | 'ego_sedan'
  | 'sedan'
  | 'suv'
  | 'taxi_tw'
  | 'ambulance_tw'
  | 'fire_truck'
  | 'bus_city'
  | 'garbage_truck'
  | 'work_truck'
  | 'heavy_truck'
  | 'semi_truck'
  | 'scooter_rider'
  | 'bicycle_rider'
  | 'pedestrian'
  | 'stroller_ped'
  | 'wheelchair_user'
  | 'flagger'
  | 'crossing_guard'
  | 'market_stall'
  | 'market_umbrella'
  | 'night_stall'
  | 'traffic_cone'
  | 'utility_pole_box';

export const MODEL_FILES: Record<ModelAssetKey, string> = {
  ego_sedan: 'ego_sedan.glb',
  sedan: 'sedan.glb',
  suv: 'suv.glb',
  taxi_tw: 'taxi_tw.glb',
  ambulance_tw: 'ambulance_tw.glb',
  fire_truck: 'fire_truck.glb',
  bus_city: 'bus_city.glb',
  garbage_truck: 'garbage_truck.glb',
  work_truck: 'work_truck.glb',
  heavy_truck: 'heavy_truck.glb',
  semi_truck: 'semi_truck.glb',
  scooter_rider: 'scooter_rider.glb',
  bicycle_rider: 'bicycle_rider.glb',
  pedestrian: 'pedestrian.glb',
  stroller_ped: 'stroller_ped.glb',
  wheelchair_user: 'wheelchair_user.glb',
  flagger: 'flagger.glb',
  crossing_guard: 'crossing_guard.glb',
  market_stall: 'market_stall.glb',
  market_umbrella: 'market_umbrella.glb',
  night_stall: 'night_stall.glb',
  traffic_cone: 'traffic_cone.glb',
  utility_pole_box: 'utility_pole_box.glb',
};

/** Exhaustive 18 EntityType -> ModelAssetKey mapping */
export const ENTITY_TYPE_TO_MODEL: Record<EntityType, ModelAssetKey> = {
  ego: 'ego_sedan',
  sedan: 'sedan',
  suv: 'suv',
  taxi: 'taxi_tw',
  ambulance: 'ambulance_tw',
  fire_truck: 'fire_truck',
  bus: 'bus_city',
  garbage_truck: 'garbage_truck',
  work_truck: 'work_truck',
  heavy_truck: 'heavy_truck',
  semi_truck: 'semi_truck',
  scooter: 'scooter_rider',
  bicycle: 'bicycle_rider',
  pedestrian: 'pedestrian',
  ped_stroller: 'stroller_ped',
  ped_wheelchair: 'wheelchair_user',
  flagger: 'flagger',
  crossing_guard: 'crossing_guard',
};

/** Key StaticPropType -> ModelAssetKey mapping (street furniture + parked vehicles) */
export const STATIC_PROP_TO_MODEL: Partial<Record<string, ModelAssetKey>> = {
  stall: 'market_stall',
  umbrella: 'market_umbrella',
  night_stall: 'night_stall',
  cone: 'traffic_cone',
  utility_pole_box: 'utility_pole_box',
  sedan: 'sedan',
  suv: 'suv',
  taxi: 'taxi_tw',
  bus: 'bus_city',
  work_truck: 'work_truck',
  garbage_truck: 'garbage_truck',
};

export function getModelUrl(key: ModelAssetKey): string {
  return `${MODELS_BASE_URL}${MODEL_FILES[key]}`;
}

export function getEntityModelKey(type: EntityType): ModelAssetKey {
  return ENTITY_TYPE_TO_MODEL[type] ?? 'sedan';
}

export function getStaticPropModelKey(type: string): ModelAssetKey | null {
  return STATIC_PROP_TO_MODEL[type] ?? null;
}

const preloadedKeys = new Set<ModelAssetKey>();

/** Preload a single .glb model using the self-hosted Draco decoder */
export function preloadModelKey(key: ModelAssetKey): void {
  if (preloadedKeys.has(key)) return;
  preloadedKeys.add(key);
  useGLTF.preload(getModelUrl(key), DRACO_DECODER_PATH);
}

/** Preload all models referenced by a scenario's dynamic actors and static props */
export function preloadModelsForScenario(
  actors: TrajectoryActor[],
  props: StaticProp[]
): void {
  const keys = new Set<ModelAssetKey>();
  for (const actor of actors) {
    keys.add(getEntityModelKey(actor.type));
  }
  for (const prop of props) {
    const propKey = getStaticPropModelKey(prop.type);
    if (propKey) keys.add(propKey);
  }
  keys.forEach((key) => preloadModelKey(key));
}

/** Preload all 23 fleet & prop .glb models via self-hosted Draco */
export function preloadAllModels(): void {
  (Object.keys(MODEL_FILES) as ModelAssetKey[]).forEach((key) =>
    preloadModelKey(key)
  );
}

export type EmissiveSlotKind =
  | 'headlight'
  | 'brakelight'
  | 'ehmi'
  | 'siren_red'
  | 'siren_blue'
  | 'baton'
  | 'lantern';

export interface EmissiveMaterialHandles {
  headlights: THREE.MeshStandardMaterial[];
  brakelights: THREE.MeshStandardMaterial[];
  ehmi: THREE.MeshStandardMaterial[];
  sirenRed: THREE.MeshStandardMaterial[];
  sirenBlue: THREE.MeshStandardMaterial[];
  baton: THREE.MeshStandardMaterial[];
  lantern: THREE.MeshStandardMaterial[];
  batonNodes: THREE.Object3D[];
}

export interface ClonedModelInstance {
  scene: THREE.Group;
  emissives: EmissiveMaterialHandles;
  hasContactAo: boolean;
  /** Disposes ONLY the per-instance cloned emissive materials (never shared geometry/clay materials). */
  dispose: () => void;
}

function detectEmissiveSlot(
  objectName: string,
  materialName: string
): EmissiveSlotKind | null {
  const tag = `${objectName} ${materialName}`.toLowerCase();
  if (tag.includes('headlight') || tag.includes('head_light') || tag.includes('drl')) {
    return 'headlight';
  }
  if (tag.includes('brakelight') || tag.includes('brake_light') || tag.includes('taillight') || tag.includes('tail_light')) {
    return 'brakelight';
  }
  if (tag.includes('ehmi')) {
    return 'ehmi';
  }
  if (tag.includes('siren_red') || tag.includes('beacon_red') || tag.includes('lightbar_red')) {
    return 'siren_red';
  }
  if (tag.includes('siren_blue') || tag.includes('beacon_blue') || tag.includes('lightbar_blue')) {
    return 'siren_blue';
  }
  if (tag.includes('baton') || tag.includes('wand')) {
    return 'baton';
  }
  if (tag.includes('lantern')) {
    return 'lantern';
  }
  return null;
}

function isContactAoMesh(objectName: string, materialName: string): boolean {
  const tag = `${objectName} ${materialName}`.toLowerCase();
  return tag.includes('contact_ao') || tag.includes('contactao') || tag.includes('ao_plane');
}

function prepareEmissiveClone(
  src: THREE.Material,
  slot: EmissiveSlotKind
): THREE.MeshStandardMaterial {
  const cloned =
    src instanceof THREE.MeshStandardMaterial
      ? src.clone()
      : new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.25,
          metalness: 0.05,
        });

  cloned.toneMapped = false;

  // Set sensible default emissive colors matching Tesla studio telemetry semantics
  switch (slot) {
    case 'headlight':
      cloned.emissive.set('#FFF6E0');
      cloned.emissiveIntensity = 0.35;
      break;
    case 'brakelight':
      cloned.emissive.set('#FF2E2A');
      cloned.emissiveIntensity = 0.08;
      break;
    case 'ehmi':
      cloned.emissive.set('#F5A63B');
      cloned.emissiveIntensity = 0.0;
      break;
    case 'siren_red':
      cloned.emissive.set('#FF2626');
      cloned.emissiveIntensity = 0.15;
      break;
    case 'siren_blue':
      cloned.emissive.set('#2B7FFF');
      cloned.emissiveIntensity = 0.15;
      break;
    case 'baton':
      cloned.emissive.set('#FF3B30');
      cloned.emissiveIntensity = 1.5;
      break;
    case 'lantern':
      cloned.emissive.set('#FFB85C');
      cloned.emissiveIntensity = 1.1;
      break;
  }

  return cloned;
}

function configureContactAoMaterial(mat: THREE.Material): void {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
}

/**
 * Create a lightweight cloned instance of a loaded GLTF scene:
 * - Shares ALL static BufferGeometries and shared Studio Clay PBR materials across instances
 * - Clones ONLY emissive light materials (mesh_headlight, mesh_brakelight, mesh_ehmi,
 *   mesh_siren_red, mesh_siren_blue, mesh_baton) for independent per-entity telemetry lighting
 * - Sets toneMapped = false on cloned emissives so high-threshold Bloom (1.2) catches them cleanly
 */
export function createClonedModelInstance(
  sourceScene: THREE.Group
): ClonedModelInstance {
  const clonedScene = sourceScene.clone(true);
  const emissives: EmissiveMaterialHandles = {
    headlights: [],
    brakelights: [],
    ehmi: [],
    sirenRed: [],
    sirenBlue: [],
    baton: [],
    lantern: [],
    batonNodes: [],
  };
  const clonedMaterials: THREE.Material[] = [];
  let hasContactAo = false;

  const pushHandle = (slot: EmissiveSlotKind, mat: THREE.MeshStandardMaterial) => {
    switch (slot) {
      case 'headlight':
        emissives.headlights.push(mat);
        break;
      case 'brakelight':
        emissives.brakelights.push(mat);
        break;
      case 'ehmi':
        emissives.ehmi.push(mat);
        break;
      case 'siren_red':
        emissives.sirenRed.push(mat);
        break;
      case 'siren_blue':
        emissives.sirenBlue.push(mat);
        break;
      case 'baton':
        emissives.baton.push(mat);
        break;
      case 'lantern':
        emissives.lantern.push(mat);
        break;
    }
  };

  clonedScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;

    const meshName = obj.name || '';
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const firstMatName = rawMats[0]?.name || '';

    if (isContactAoMesh(meshName, firstMatName)) {
      hasContactAo = true;
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 1;
      for (const m of rawMats) {
        if (m) configureContactAoMaterial(m);
      }
      return;
    }

    obj.castShadow = true;
    obj.receiveShadow = true;

    let meshHasBaton = false;

    if (Array.isArray(obj.material)) {
      let replaced = false;
      const nextMats = obj.material.map((mat) => {
        if (!mat) return mat;
        const slot = detectEmissiveSlot(meshName, mat.name || '');
        if (!slot) return mat;
        if (slot === 'baton') meshHasBaton = true;
        replaced = true;
        const cloned = prepareEmissiveClone(mat, slot);
        clonedMaterials.push(cloned);
        pushHandle(slot, cloned);
        return cloned;
      });
      if (replaced) {
        obj.material = nextMats;
      }
    } else if (obj.material) {
      const slot = detectEmissiveSlot(meshName, obj.material.name || '');
      if (slot) {
        if (slot === 'baton') meshHasBaton = true;
        const cloned = prepareEmissiveClone(obj.material, slot);
        clonedMaterials.push(cloned);
        pushHandle(slot, cloned);
        obj.material = cloned;
      }
    }

    if (meshHasBaton || meshName.toLowerCase().includes('baton')) {
      emissives.batonNodes.push(obj);
    }
  });

  return {
    scene: clonedScene,
    emissives,
    hasContactAo,
    dispose: () => {
      for (const mat of clonedMaterials) {
        mat.dispose();
      }
    },
  };
}

/**
 * React hook that loads a .glb via self-hosted Draco and returns a cloned scene instance
 * with independent cloned emissive materials and shared static geometry/clay materials.
 */
export function useClonedGlbModel(key: ModelAssetKey): ClonedModelInstance {
  const url = getModelUrl(key);
  const gltf = useGLTF(url, DRACO_DECODER_PATH);

  const instance = useMemo(
    () => createClonedModelInstance(gltf.scene),
    [gltf.scene]
  );

  useEffect(() => () => instance.dispose(), [instance]);

  return instance;
}

export interface InstancedGlbPart {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Transform of this submesh relative to the GLTF root, including +PI/2 Y alignment (+Z -> +X). */
  localMatrix: THREE.Matrix4;
  isContactAo: boolean;
  emissiveSlot: EmissiveSlotKind | null;
}

const ROT_Y_GLTF_TO_PHYSICS = new THREE.Matrix4().makeRotationY(Math.PI / 2);

/**
 * Extract flat mesh parts (geometry + material + baked local matrix with +PI/2 orientation)
 * from a loaded GLTF scene for high-performance THREE.InstancedMesh rendering of repeated
 * street props, parked vehicles, and pedestrian crowds.
 */
export function extractInstancedParts(
  sourceScene: THREE.Object3D
): InstancedGlbPart[] {
  sourceScene.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(sourceScene.matrixWorld).invert();
  const parts: InstancedGlbPart[] = [];

  sourceScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry || !obj.material) return;

    const meshName = obj.name || 'part';
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const firstMatName = rawMats[0]?.name || '';
    const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, obj.matrixWorld);
    const alignedMat = new THREE.Matrix4().multiplyMatrices(
      ROT_Y_GLTF_TO_PHYSICS,
      relMat
    );

    const contactAo = isContactAoMesh(meshName, firstMatName);
    if (contactAo) {
      for (const m of rawMats) {
        if (m) configureContactAoMaterial(m);
      }
    }

    parts.push({
      name: meshName,
      geometry: obj.geometry,
      material: obj.material,
      localMatrix: alignedMat,
      isContactAo: contactAo,
      emissiveSlot: detectEmissiveSlot(meshName, firstMatName),
    });
  });

  return parts;
}

/**
 * React hook that loads a .glb via self-hosted Draco and extracts instanced mesh parts
 * ready to mount in THREE.InstancedMesh (1 draw call per unique material part across N instances).
 */
export function useInstancedGlbParts(key: ModelAssetKey): InstancedGlbPart[] {
  const url = getModelUrl(key);
  const gltf = useGLTF(url, DRACO_DECODER_PATH);

  return useMemo(() => extractInstancedParts(gltf.scene), [gltf.scene]);
}
