import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type {
  EntityType,
  StaticProp,
  ThemeMode,
  TrajectoryActor,
} from '../types/tad';

/**
 * Self-hosted asset & Draco decoder absolute paths (root-anchored to prevent sub-route 404s).
 * Zero external CDN or hardcoded host paths.
 */
const rawBase = import.meta.env.BASE_URL || '/';
const leadingBase = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
const normalizedBase = leadingBase.endsWith('/') ? leadingBase : `${leadingBase}/`;

export const MODELS_BASE_URL = `${normalizedBase}models/`;
export const DRACO_DECODER_PATH = `${normalizedBase}draco/`;

// Configure drei's default Draco path globally to self-hosted /draco/ as a second safety net
useGLTF.setDecoderPath(DRACO_DECODER_PATH);
// Eagerly preload the hero 2025 Tesla Model Y GLB so it never stalls on scenario switch
if (typeof window !== 'undefined') {
  useGLTF.preload(`${MODELS_BASE_URL}ego_sedan.glb`, DRACO_DECODER_PATH);
}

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

/** Exhaustive 19 EntityType -> ModelAssetKey mapping */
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
  micro_ebike: 'scooter_rider',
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

export interface FadeMaterialEntry {
  mat: THREE.Material;
  baseTransparent: boolean;
  baseOpacity: number;
  baseDepthWrite: boolean;
}

export interface ClonedModelInstance {
  scene: THREE.Group;
  emissives: EmissiveMaterialHandles;
  /** Pre-cached per-instance materials for zero-GC opacity fading (NEVER cloned inside useFrame!). */
  fadeMaterials: FadeMaterialEntry[];
  hasContactAo: boolean;
  /** Disposes ONLY the per-instance cloned materials (never shared geometry/cache materials). */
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

export interface ClayOverrideSpec {
  color: string;
  roughness: number;
  metallic: number;
  clearcoat: number;
  clearcoatRoughness: number;
}

export type ClayTierKey =
  | 'ego_sedan'
  | 'traffic_sedan'
  | 'heavy'
  | 'taxi'
  | 'ambulance'
  | 'micro_ebike';

/** Four low-saturation realistic metallic clearcoat paint variants shared across traffic fleet. */
export const TRAFFIC_METALLIC_PALETTE = [
  '#8D96A4',
  '#6C7482',
  '#A4ACB8',
  '#556070',
] as const;

/** Authentic Taiwan urban scooter finish variants (Pearl White, Slate Silver, Sage Graphite, Warm Titanium). */
export const SCOOTER_METALLIC_PALETTE = [
  '#E4E8EE',
  '#8D96A4',
  '#5F6E72',
  '#A6A298',
] as const;

function hashVariantIndex(seed?: string): number {
  if (!seed) return 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) % TRAFFIC_METALLIC_PALETTE.length;
}

/**
 * Unified 6-Slot Automotive Clearcoat PBR hierarchy by theme.
 * Matches `scripts/build_unified_fleet.py` so the 2025 Tesla Model Y hero and all
 * surrounding traffic vehicles share identical clearcoat specular, obsidian glass,
 * matte rubber, and gunmetal alloy rim language with zero visual mismatch.
 */
export const CLAY_THEME_OVERRIDES: Record<
  ThemeMode,
  Record<ClayTierKey, ClayOverrideSpec>
> = {
  dark: {
    ego_sedan: { color: '#F0F3F7', roughness: 0.26, metallic: 0.18, clearcoat: 0.90, clearcoatRoughness: 0.07 },
    traffic_sedan: { color: '#8D96A4', roughness: 0.28, metallic: 0.35, clearcoat: 0.78, clearcoatRoughness: 0.09 },
    heavy: { color: '#6C7482', roughness: 0.30, metallic: 0.32, clearcoat: 0.72, clearcoatRoughness: 0.10 },
    taxi: { color: '#DFB324', roughness: 0.27, metallic: 0.22, clearcoat: 0.80, clearcoatRoughness: 0.08 },
    ambulance: { color: '#ECEFF3', roughness: 0.27, metallic: 0.16, clearcoat: 0.82, clearcoatRoughness: 0.08 },
    micro_ebike: { color: '#6E9B9E', roughness: 0.32, metallic: 0.24, clearcoat: 0.62, clearcoatRoughness: 0.12 },
  },
  light: {
    ego_sedan: { color: '#F5F7FA', roughness: 0.25, metallic: 0.18, clearcoat: 0.92, clearcoatRoughness: 0.06 },
    traffic_sedan: { color: '#8D96A4', roughness: 0.28, metallic: 0.35, clearcoat: 0.78, clearcoatRoughness: 0.09 },
    heavy: { color: '#6C7482', roughness: 0.30, metallic: 0.32, clearcoat: 0.72, clearcoatRoughness: 0.10 },
    taxi: { color: '#DFB324', roughness: 0.27, metallic: 0.22, clearcoat: 0.80, clearcoatRoughness: 0.08 },
    ambulance: { color: '#ECEFF3', roughness: 0.27, metallic: 0.16, clearcoat: 0.82, clearcoatRoughness: 0.08 },
    micro_ebike: { color: '#5A8588', roughness: 0.32, metallic: 0.24, clearcoat: 0.62, clearcoatRoughness: 0.12 },
  },
};

export const CONTACT_AO_OPACITY: Record<ThemeMode, number> = {
  dark: 0.55,
  light: 0.34,
};

/** Extra outer feather expansion (+0.12m in X and Z) applied to mesh_contact_ao planes. */
const CONTACT_AO_EXPAND_M = 0.12;
/** Target world-Y elevation for mesh_contact_ao planes in the authoritative Z-layer stack. */
const CONTACT_AO_TARGET_Y = 0.015;

let cachedContactAoTexture: THREE.CanvasTexture | null = null;
const cachedContactAoMaterials: Partial<Record<ThemeMode, THREE.MeshBasicMaterial>> = {};
const themedClayMaterialCache = new WeakMap<
  THREE.Material,
  Map<string, THREE.Material>
>();

/** Full-range [0..1] radial alpha shadow texture so exact dark (0.53) / light (0.34) opacity applies cleanly. */
function getContactAoTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedContactAoTexture) return cachedContactAoTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, size * 0.12, half, half, half);
  grad.addColorStop(0.0, 'rgba(1, 2, 4, 1.0)');
  grad.addColorStop(0.52, 'rgba(1, 2, 4, 0.72)');
  grad.addColorStop(0.8, 'rgba(1, 2, 4, 0.24)');
  grad.addColorStop(1.0, 'rgba(1, 2, 4, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedContactAoTexture = tex;
  return tex;
}

function getThemedContactAoMaterial(theme: ThemeMode): THREE.MeshBasicMaterial {
  const existing = cachedContactAoMaterials[theme];
  if (existing) return existing;

  const mat = new THREE.MeshBasicMaterial({
    map: getContactAoTexture() ?? undefined,
    color: '#020408',
    transparent: true,
    opacity: CONTACT_AO_OPACITY[theme],
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  mat.name = `MAT_CONTACT_AO_${theme.toUpperCase()}`;
  cachedContactAoMaterials[theme] = mat;
  return mat;
}

function resolveClayTier(
  materialName: string,
  modelKey?: ModelAssetKey,
  clayOverrideTier?: ClayTierKey
): ClayTierKey | null {
  const name = materialName.toUpperCase();
  const isPaint = name.includes('UNI_PAINT') || name.includes('MAT_CLAY');
  if (!isPaint) return null;

  // Dedicated low-saturation teal-gray body tint for micro_ebike reusing scooter_rider.glb
  if (
    clayOverrideTier === 'micro_ebike' &&
    (name.includes('TRAFFIC') || name === 'MAT_CLAY_ACCENT_BLUE')
  ) {
    return 'micro_ebike';
  }

  // Preserve accent colors (orange cones, red stripes, green crates, warm skin, blue accents, fire truck red)
  if (name.includes('ACCENT') || name.includes('FIRE') || name.includes('RED_STRIPE')) return null;

  if (name === 'UNI_PAINT_EGO' || name === 'MAT_CLAY_EGO') {
    return modelKey === 'ego_sedan' || !modelKey ? 'ego_sedan' : null;
  }
  if (name === 'UNI_PAINT_AMBULANCE' || name === 'MAT_CLAY_AMBULANCE') return 'ambulance';
  if (name === 'UNI_PAINT_TAXI' || name === 'MAT_CLAY_TAXI') return 'taxi';
  if (name === 'MAT_CLAY_HEAVY') return 'heavy';
  if (name.startsWith('UNI_PAINT_TRAFFIC') || name === 'MAT_CLAY_TRAFFIC') {
    if (
      modelKey === 'bus_city' ||
      modelKey === 'work_truck' ||
      modelKey === 'heavy_truck' ||
      modelKey === 'semi_truck'
    ) {
      return 'heavy';
    }
    return 'traffic_sedan';
  }
  return null;
}

function getThemedClayMaterial(
  src: THREE.Material,
  theme: ThemeMode,
  modelKey?: ModelAssetKey,
  clayOverrideTier?: ClayTierKey,
  variantSeed?: string
): THREE.Material {
  const tier = resolveClayTier(src.name || '', modelKey, clayOverrideTier);
  if (!tier) return src;

  const spec = CLAY_THEME_OVERRIDES[theme][tier];
  const isScooter = modelKey === 'scooter_rider' && tier === 'traffic_sedan';
  const useVariant =
    (tier === 'traffic_sedan' || tier === 'heavy') && Boolean(variantSeed);
  const vIdx = useVariant ? hashVariantIndex(variantSeed) : -1;
  const resolvedColor =
    vIdx >= 0
      ? isScooter
        ? SCOOTER_METALLIC_PALETTE[vIdx]
        : TRAFFIC_METALLIC_PALETTE[vIdx]
      : spec.color;
  const cacheKey = `${theme}:${tier}:${isScooter ? 'scoot' : 'car'}:${vIdx}`;
  let perSrc = themedClayMaterialCache.get(src);
  if (!perSrc) {
    perSrc = new Map<string, THREE.Material>();
    themedClayMaterialCache.set(src, perSrc);
  }
  const hit = perSrc.get(cacheKey);
  if (hit) return hit;

  const cloned = src.clone();
  if (cloned instanceof THREE.MeshStandardMaterial) {
    cloned.color.set(resolvedColor);
    cloned.roughness = spec.roughness;
    cloned.metalness = spec.metallic;
    if (cloned instanceof THREE.MeshPhysicalMaterial) {
      cloned.clearcoat = spec.clearcoat;
      cloned.clearcoatRoughness = spec.clearcoatRoughness;
    }
    cloned.needsUpdate = true;
  }
  perSrc.set(cacheKey, cloned);
  return cloned;
}

function computeContactAoAdjust(
  geometry: THREE.BufferGeometry
): { sx: number; sz: number; deltaY: number } {
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  const bb = geometry.boundingBox;
  if (!bb) return { sx: 1.06, sz: 1.06, deltaY: CONTACT_AO_TARGET_Y - 0.008 };
  const sizeX = Math.max(0.25, bb.max.x - bb.min.x);
  const sizeZ = Math.max(0.25, bb.max.z - bb.min.z);
  const sx = THREE.MathUtils.clamp(
    (sizeX + CONTACT_AO_EXPAND_M) / sizeX,
    1.0,
    1.35
  );
  const sz = THREE.MathUtils.clamp(
    (sizeZ + CONTACT_AO_EXPAND_M) / sizeZ,
    1.0,
    1.35
  );
  const curY = (bb.min.y + bb.max.y) * 0.5;
  const deltaY = CONTACT_AO_TARGET_Y - curY;
  return { sx, sz, deltaY };
}

/**
 * Create a lightweight cloned instance of a loaded GLTF scene:
 * - Shares ALL static BufferGeometries and themed Studio Clay PBR materials across instances
 * - Clones ONLY emissive light materials (mesh_headlight, mesh_brakelight, mesh_ehmi,
 *   mesh_siren_red, mesh_siren_blue, mesh_baton) for independent per-entity telemetry lighting
 * - Sets toneMapped = false on cloned emissives so high-threshold Bloom (1.2) catches them cleanly
 * - Deepens mesh_contact_ao shadow opacity by theme (Dark 0.53 / Light 0.34) & expands +0.12m in X/Z
 */
export function createClonedModelInstance(
  sourceScene: THREE.Group,
  modelKey?: ModelAssetKey,
  theme: ThemeMode = 'dark',
  clayOverrideTier?: ClayTierKey,
  variantSeed?: string,
  isolatedForFade = false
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
  const fadeMaterials: FadeMaterialEntry[] = [];
  const fadeDedup = new Map<THREE.Material, THREE.Material>();
  const registerFadeMat = (mat: THREE.Material, alreadyCloned: boolean): THREE.Material => {
    if (!isolatedForFade) return mat;
    if (alreadyCloned) {
      fadeMaterials.push({
        mat,
        baseTransparent: mat.transparent,
        baseOpacity: mat.opacity,
        baseDepthWrite: mat.depthWrite,
      });
      return mat;
    }
    const existing = fadeDedup.get(mat);
    if (existing) return existing;
    const isolated = mat.clone();
    fadeDedup.set(mat, isolated);
    clonedMaterials.push(isolated);
    fadeMaterials.push({
      mat: isolated,
      baseTransparent: isolated.transparent,
      baseOpacity: isolated.opacity,
      baseDepthWrite: isolated.depthWrite,
    });
    return isolated;
  };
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
      obj.renderOrder = 2;
      const { sx, sz, deltaY } = computeContactAoAdjust(obj.geometry);
      obj.scale.x *= sx;
      obj.scale.z *= sz;
      obj.position.y += deltaY;
      const aoMat = registerFadeMat(getThemedContactAoMaterial(theme), false);
      obj.material = Array.isArray(obj.material)
        ? obj.material.map(() => aoMat)
        : aoMat;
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
        if (slot) {
          if (slot === 'baton') meshHasBaton = true;
          replaced = true;
          const cloned = prepareEmissiveClone(mat, slot);
          clonedMaterials.push(cloned);
          pushHandle(slot, cloned);
          return registerFadeMat(cloned, true);
        }
        const themed = getThemedClayMaterial(mat, theme, modelKey, clayOverrideTier, variantSeed);
        const finalMat = registerFadeMat(themed, false);
        if (finalMat !== mat) replaced = true;
        return finalMat;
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
        obj.material = registerFadeMat(cloned, true);
      } else {
        const themed = getThemedClayMaterial(
          obj.material,
          theme,
          modelKey,
          clayOverrideTier,
          variantSeed
        );
        const finalMat = registerFadeMat(themed, false);
        if (finalMat !== obj.material) {
          obj.material = finalMat;
        }
      }
    }

    if (meshHasBaton || meshName.toLowerCase().includes('baton')) {
      emissives.batonNodes.push(obj);
    }
  });

  return {
    scene: clonedScene,
    emissives,
    fadeMaterials,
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
 * with theme-aware Studio Clay overrides, deeper contact AO, and independent emissive clones.
 * Set `isolatedForFade = true` for dynamic vehicles so materials are pre-cached once on mount
 * (ZERO material.clone() in useFrame!).
 */
export function useClonedGlbModel(
  key: ModelAssetKey,
  theme: ThemeMode = 'dark',
  clayOverrideTier?: ClayTierKey,
  variantSeed?: string,
  isolatedForFade = false
): ClonedModelInstance {
  const url = getModelUrl(key);
  const gltf = useGLTF(url, DRACO_DECODER_PATH);

  const instance = useMemo(
    () =>
      createClonedModelInstance(
        gltf.scene,
        key,
        theme,
        clayOverrideTier,
        variantSeed,
        isolatedForFade
      ),
    [gltf.scene, key, theme, clayOverrideTier, variantSeed, isolatedForFade]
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
  sourceScene: THREE.Object3D,
  modelKey?: ModelAssetKey,
  theme: ThemeMode = 'dark'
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
    let resolvedMat: THREE.Material | THREE.Material[] = obj.material;

    if (contactAo) {
      const { sx, sz, deltaY } = computeContactAoAdjust(obj.geometry);
      const expandMat = new THREE.Matrix4().makeScale(sx, 1, sz);
      alignedMat.multiply(expandMat);
      alignedMat.elements[13] += deltaY;
      const aoMat = getThemedContactAoMaterial(theme);
      resolvedMat = Array.isArray(obj.material)
        ? obj.material.map(() => aoMat)
        : aoMat;
    } else if (Array.isArray(obj.material)) {
      resolvedMat = obj.material.map((m) =>
        m ? getThemedClayMaterial(m, theme, modelKey) : m
      );
    } else {
      resolvedMat = getThemedClayMaterial(obj.material, theme, modelKey);
    }

    parts.push({
      name: meshName,
      geometry: obj.geometry,
      material: resolvedMat,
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
export function useInstancedGlbParts(
  key: ModelAssetKey,
  theme: ThemeMode = 'dark'
): InstancedGlbPart[] {
  const url = getModelUrl(key);
  const gltf = useGLTF(url, DRACO_DECODER_PATH);

  return useMemo(
    () => extractInstancedParts(gltf.scene, key, theme),
    [gltf.scene, key, theme]
  );
}
