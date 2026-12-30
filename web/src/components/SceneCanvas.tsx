import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera, useProgress } from '@react-three/drei';
import { damp, damp3 } from 'maath/easing';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type {
  CameraMode,
  ClimateProfile,
  DimensionsConfig,
  HoveredEntity,
  OverlayFlags,
  RoadBounds,
  RoadGeometry,
  ScenarioMeta,
  SimFrame,
  TrajectoryActor,
} from '../types/tad';
import { physToThree } from '../scene/coords';
import { getMetricDim } from '../scene/themePalette';
import { SIMULATION_SCENE_VISUAL_CONFIG } from '../scene/sceneVisualConfig';
import {
  resolveClimateProfile,
  WeatherClimateRig,
} from '../scene/WeatherClimateRig';
import { LookDevRig } from '../scene/LookDevRig';
import { PerfGovernor } from '../scene/PerfGovernor';
import { OcclusionLayer } from '../scene/OcclusionLayer';
import { BuildingMassing } from '../scene/BuildingMassing';
import { PathRibbon } from '../scene/PathRibbon';
import { preloadModelsForScenario } from '../scene/ModelLoader';
import { RoadSurfaceMesh } from '../scene/RoadSurfaceMesh';
import { RoadNoiseLayer } from '../scene/RoadNoiseLayer';
import { TaiwanMarkingsLayer } from '../scene/TaiwanMarkingsLayer';
import { TaiwanSignalsRig } from '../scene/TaiwanSignalsRig';
import {
  TaiwanStructuresRig,
  TaiwanStructuresShowcase,
} from '../scene/TaiwanStructuresRig';
import { VehicleModels } from '../scene/models/VehicleModels';
import { VruModels } from '../scene/models/VruModels';
import { StreetPropsInstanced } from '../scene/models/StreetPropsInstanced';
import { OverlayLayers } from '../scene/OverlayLayers';
import { SafeAreaHudOverlay } from '../scene/SafeAreaHudOverlay';
import { WebGLErrorBoundary } from './WebGLErrorBoundary';
import { isLowPowerDevice, isSoftwareWebGLRenderer } from '../utils/device';
import { useSimStore } from '../store/simStore';
import { resolveVehicleLightState } from '../scene/vehicleLights';

export interface SceneCanvasProps {
  cameraMode: CameraMode;
  overlays: OverlayFlags;
  scenario: ScenarioMeta | null;
  roadGeometry: RoadGeometry | null;
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  onHoverEntity: (info: HoveredEntity | null) => void;
  onRegisterCapture?: (fn: (() => HTMLCanvasElement | null) | null) => void;
  climate?: ClimateProfile | null;
  sceneVariantKey?: string;
}

const DEFAULT_BOUNDS: RoadBounds = {
  minX: -22,
  maxX: 22,
  minY: -14,
  maxY: 14,
};

const FOV_25D = 34;
const FOV_2D_NEAR_ORTHO = 14;

function computeTopDownPlanFit(
  bounds: RoadBounds,
  width: number,
  height: number,
  fovDeg: number
) {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const [tx, , tz] = physToThree(cx, cy, 0);

  const spanX = Math.max(bounds.maxX - bounds.minX, 12);
  const spanZ = Math.max(bounds.maxY - bounds.minY, 12);
  const aspect = Math.max(width, 1) / Math.max(height, 1);
  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const tanH = tanV * aspect;

  // Architectural 12% margin around road bounds
  const pad = 1.14;
  const distV = (spanZ * 0.5 * pad) / tanV;
  const distH = (spanX * 0.5 * pad) / tanH;
  const dist = Math.max(26, Math.min(260, Math.max(distV, distH)));

  const target = new THREE.Vector3(tx, 0, tz);
  // Tiny +Z offset keeps OrbitControls polar angle stable (+X right, -Z/+Y north up)
  const position = new THREE.Vector3(tx, dist, tz + 0.08);
  return { position, target, fov: fovDeg };
}

type CameraPresetKey =
  | 'default'
  | 'parking_spiral'
  | 'bridge'
  | 'tunnel'
  | 'highway'
  | 'narrow_farm';

interface CameraPresetConfig {
  elevDeg: number;
  azimDeg: number;
  targetY: number;
  pad: number;
  zShift: number;
}

const CAMERA_PRESETS: Record<CameraPresetKey, CameraPresetConfig> = {
  default: { elevDeg: 41, azimDeg: -20, targetY: 0.35, pad: 0.96, zShift: 0.04 },
  parking_spiral: { elevDeg: 37, azimDeg: -26, targetY: 1.75, pad: 0.86, zShift: 0.01 },
  bridge: { elevDeg: 25, azimDeg: -44, targetY: 0.55, pad: 0.80, zShift: 0.0 },
  tunnel: { elevDeg: 27, azimDeg: 32, targetY: 1.25, pad: 0.78, zShift: 0.01 },
  highway: { elevDeg: 28, azimDeg: -34, targetY: 1.0, pad: 0.82, zShift: 0.02 },
  narrow_farm: { elevDeg: 21, azimDeg: -50, targetY: 0.5, pad: 0.78, zShift: 0.0 },
};

function resolveCameraPresetKey(
  scenario?: ScenarioMeta | null,
  roadGeometry?: RoadGeometry | null
): CameraPresetKey {
  const code = scenario?.code ?? '';
  const bp = String(roadGeometry?.metadata?.blueprint_id ?? '').toLowerCase();
  const rc = (
    scenario?.road_blueprint?.road_class ??
    scenario?.road_spec?.road_class ??
    ''
  ).toLowerCase();

  if (code === 'S33' || bp.includes('spiral_parking') || rc.includes('spiral_parking')) {
    return 'parking_spiral';
  }
  if (code === 'S02' || bp.includes('river_bridge') || rc.includes('river_bridge')) {
    return 'bridge';
  }
  if (code === 'S07' || bp.includes('tunnel_portal')) {
    return 'tunnel';
  }
  if (
    code === 'S14' ||
    code === 'S15' ||
    code === 'S20' ||
    bp.includes('freeway') ||
    bp.includes('expressway') ||
    rc.includes('freeway') ||
    rc.includes('expressway')
  ) {
    return 'highway';
  }
  if (code === 'S40' || bp.includes('rural_ultra_narrow_farm') || rc.includes('rural_ultra_narrow_farm')) {
    return 'narrow_farm';
  }
  return 'default';
}

function computePerspectiveFit(
  bounds: RoadBounds,
  width: number,
  height: number,
  fovDeg: number,
  presetKey: CameraPresetKey = 'default'
) {
  const preset = CAMERA_PRESETS[presetKey] ?? CAMERA_PRESETS.default;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanY = Math.max(bounds.maxY - bounds.minY, 12);
  const [tx, , rawTz] = physToThree(cx, cy, 0);
  // Subtle +Z target shift so bottom playback dock never crowds the foreground road edge
  const tz = rawTz + spanY * preset.zShift;

  const elev = THREE.MathUtils.degToRad(preset.elevDeg);
  const azim = THREE.MathUtils.degToRad(preset.azimDeg);
  const dir = new THREE.Vector3(
    Math.cos(elev) * Math.sin(azim),
    Math.sin(elev),
    Math.cos(elev) * Math.cos(azim)
  ).normalize();

  const forward = dir.clone().negate();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(forward, worldUp).normalize();
  const camUp = new THREE.Vector3().crossVectors(right, forward).normalize();

  const aspect = Math.max(width, 1) / Math.max(height, 1);
  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const tanH = tanV * aspect;

  const pad = preset.pad;
  const targetY = preset.targetY;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [0, presetKey === 'parking_spiral' ? 5.2 : 3.2];
  const zs = [-bounds.maxY, -bounds.minY];

  let reqDist = 14;
  const v = new THREE.Vector3();
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        v.set(x - tx, y - targetY, z - tz);
        const px = Math.abs(v.dot(right));
        const py = Math.abs(v.dot(camUp));
        const pz = v.dot(forward);
        const dH = (px * pad) / tanH - pz;
        const dV = (py * pad) / tanV - pz;
        if (dH > reqDist) reqDist = dH;
        if (dV > reqDist) reqDist = dV;
      }
    }
  }

  const target = new THREE.Vector3(tx, targetY, tz);
  const position = target.clone().addScaledVector(dir, reqDist);
  return { position, target, fov: fovDeg };
}

interface SmoothCameraRigProps {
  cameraMode: CameraMode;
  scenarioCode: string;
  presetKey: CameraPresetKey;
  bounds: RoadBounds;
  transitioningRef: React.MutableRefObject<boolean>;
  orbitTargetRef: React.MutableRefObject<THREE.Vector3>;
  showcaseCamLockRef: React.MutableRefObject<boolean>;
}

/**
 * Smooth 2D-plan <-> 2.5D-isometric <-> FSD chase camera transition powered by maath/easing damp
 * (frame-rate independent exponential damping; immediately yields 100% control on user drag/pan/wheel).
 */
function SmoothCameraRig({
  cameraMode,
  scenarioCode,
  presetKey,
  bounds,
  transitioningRef,
  orbitTargetRef,
  showcaseCamLockRef,
}: SmoothCameraRigProps) {
  const { camera, size, gl } = useThree();
  const cameraResetNonce = useSimStore((s) => s.cameraResetNonce);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const initializedRef = useRef(false);

  const fit2d = useMemo(
    () => computeTopDownPlanFit(bounds, size.width, size.height, FOV_2D_NEAR_ORTHO),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height]
  );

  const fit25d = useMemo(
    () => computePerspectiveFit(bounds, size.width, size.height, FOV_25D, presetKey),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height, presetKey]
  );

  const goal = cameraMode === '2d' ? fit2d : fit25d;
  const fsdPosTarget = useMemo(() => new THREE.Vector3(), []);
  const fsdLookTarget = useMemo(() => new THREE.Vector3(), []);
  const fsdLookCurrentRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const fsdSnappedRef = useRef(false);
  const prevCameraModeRef = useRef<CameraMode>(cameraMode);

  // Immediately cancel any automated camera glide on raw pointerdown / wheel / touchstart
  // so OrbitControls NEVER fights the user for even a single frame.
  useEffect(() => {
    const dom = gl.domElement;
    const cancelTransition = () => {
      transitioningRef.current = false;
    };
    dom.addEventListener('pointerdown', cancelTransition, { passive: true });
    dom.addEventListener('wheel', cancelTransition, { passive: true });
    dom.addEventListener('touchstart', cancelTransition, { passive: true });
    return () => {
      dom.removeEventListener('pointerdown', cancelTransition);
      dom.removeEventListener('wheel', cancelTransition);
      dom.removeEventListener('touchstart', cancelTransition);
    };
  }, [gl, transitioningRef]);

  useEffect(() => {
    const controls = controlsRef.current;
    const prevMode = prevCameraModeRef.current;
    prevCameraModeRef.current = cameraMode;

    if (cameraMode === 'fsd') {
      // Smoothly glide into FSD when transitioning from 2D/2.5D; snap only if first mount
      if (initializedRef.current && controls) {
        fsdLookCurrentRef.current.copy(controls.target);
        fsdSnappedRef.current = true;
      } else {
        fsdSnappedRef.current = false;
      }
      transitioningRef.current = false;
      return;
    }

    if (prevMode === 'fsd' && controls) {
      // Seed OrbitControls target from FSD look target for a smooth exit glide
      controls.target.copy(fsdLookCurrentRef.current);
      orbitTargetRef.current.copy(fsdLookCurrentRef.current);
      controls.update();
    }

    if (!initializedRef.current) {
      initializedRef.current = true;
      camera.up.set(0, 1, 0);
      camera.position.copy(goal.position);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = goal.fov;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(goal.target);
      orbitTargetRef.current.copy(goal.target);
      if (controls) {
        controls.target.copy(goal.target);
        controls.update();
      }
      transitioningRef.current = false;
      return;
    }

    transitioningRef.current = true;
  }, [camera, cameraMode, scenarioCode, cameraResetNonce, goal, transitioningRef, orbitTargetRef]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.16);
    const controls = controlsRef.current;

    if (showcaseCamLockRef.current) {
      if (controls && controls.enabled) {
        controls.enabled = false;
      }
      return;
    }
    if (controls) {
      const shouldEnable = cameraMode !== 'fsd';
      if (controls.enabled !== shouldEnable) {
        controls.enabled = shouldEnable;
      }
    }

    // Tesla FSD Chase Camera: pulled back 9.5m behind Model Y center (height 3.65m, looking 8.4m ahead at -0.85m)
    // so full rear bumper, rear wheels, and ground contact shadow sit cleanly >=110px above the two-tier floating dock.
    if (cameraMode === 'fsd') {
      const liveFrame = useSimStore.getState().liveFrame;
      const ego = liveFrame?.entities.find((e) => e.id === 'EGO') ?? null;
      if (ego) {
        const fwdX = Math.cos(ego.heading);
        const fwdY = Math.sin(ego.heading);
        const camPhysX = ego.x - fwdX * 9.5;
        const camPhysY = ego.y - fwdY * 9.5;
        const lookPhysX = ego.x + fwdX * 8.4;
        const lookPhysY = ego.y + fwdY * 8.4;

        const [cx, cy, cz] = physToThree(camPhysX, camPhysY, 3.65);
        const [lx, ly, lz] = physToThree(lookPhysX, lookPhysY, -0.85);
        fsdPosTarget.set(cx, cy, cz);
        fsdLookTarget.set(lx, ly, lz);

        camera.up.set(0, 1, 0);
        if (!fsdSnappedRef.current) {
          camera.position.copy(fsdPosTarget);
          fsdLookCurrentRef.current.copy(fsdLookTarget);
          orbitTargetRef.current.copy(fsdLookTarget);
          if (camera instanceof THREE.PerspectiveCamera) {
            camera.fov = 44;
            camera.updateProjectionMatrix();
          }
          camera.lookAt(fsdLookCurrentRef.current);
          fsdSnappedRef.current = true;
        } else {
          damp3(camera.position, fsdPosTarget, 0.2, dt);
          damp3(fsdLookCurrentRef.current, fsdLookTarget, 0.2, dt);
          orbitTargetRef.current.copy(fsdLookCurrentRef.current);
          camera.lookAt(fsdLookCurrentRef.current);
          if (camera instanceof THREE.PerspectiveCamera) {
            damp(camera, 'fov', 44, 0.2, dt);
            camera.updateProjectionMatrix();
          }
        }
      }
      return;
    }

    if (controls) {
      orbitTargetRef.current.copy(controls.target);
    }

    if (!transitioningRef.current) return;

    damp3(camera.position, goal.position, 0.22, dt);

    if (controls) {
      damp3(controls.target, goal.target, 0.22, dt);
      orbitTargetRef.current.copy(controls.target);
      controls.update();
    } else {
      camera.lookAt(goal.target);
      orbitTargetRef.current.copy(goal.target);
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      damp(camera, 'fov', goal.fov, 0.22, dt);
      camera.updateProjectionMatrix();
    }

    const posDist = camera.position.distanceTo(goal.position);
    const tgtDist = controls ? controls.target.distanceTo(goal.target) : 0;
    const fovDiff =
      camera instanceof THREE.PerspectiveCamera
        ? Math.abs(camera.fov - goal.fov)
        : 0;

    if (posDist < 0.04 && tgtDist < 0.03 && fovDiff < 0.06) {
      camera.position.copy(goal.position);
      if (controls) {
        controls.target.copy(goal.target);
        orbitTargetRef.current.copy(goal.target);
        controls.update();
      }
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = goal.fov;
        camera.updateProjectionMatrix();
      }
      transitioningRef.current = false;
    }
  });

  const handleControlStart = useCallback(() => {
    transitioningRef.current = false;
  }, [transitioningRef]);

  return (
    <>
      <PerspectiveCamera
        makeDefault
        fov={goal.fov}
        near={0.25}
        far={600}
        position={[goal.position.x, goal.position.y, goal.position.z]}
      />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={cameraMode !== 'fsd'}
        enableDamping
        dampingFactor={0.08}
        enableRotate={cameraMode === '2.5d'}
        screenSpacePanning={cameraMode === '2d'}
        maxPolarAngle={cameraMode === '2.5d' ? Math.PI * 0.43 : 0.02}
        minPolarAngle={cameraMode === '2.5d' ? 0.14 : 0}
        minDistance={8}
        maxDistance={320}
        onStart={handleControlStart}
      />
    </>
  );
}

/** Ultra-slim top-edge GLB decode progress hairline (zero black-screen flicker). */
function GlbProgressBar() {
  const { active, progress } = useProgress();
  const visible = active && progress < 100;
  return (
    <div
      aria-hidden="true"
      data-testid="glb-progress-bar"
      className={`pointer-events-none absolute top-0 inset-x-0 z-30 h-[2px] overflow-hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className="h-full bg-[var(--accent)] transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ width: `${Math.max(8, Math.min(100, Math.round(progress)))}%` }}
      />
    </div>
  );
}

/** Read-only Three.js scene-tree audit bridge for Playwright verification of zero forbidden traffic signals & fog cleanliness. */
function SceneAuditBridge({
  scenarioCode,
  presetKey,
  cameraMode,
  cameraTransitioningRef,
  orbitTargetRef,
  showcaseCamLockRef,
}: {
  scenarioCode: string;
  presetKey: CameraPresetKey;
  cameraMode: CameraMode;
  cameraTransitioningRef: React.MutableRefObject<boolean>;
  orbitTargetRef: React.MutableRefObject<THREE.Vector3>;
  showcaseCamLockRef: React.MutableRefObject<boolean>;
}) {
  const { scene, camera, gl } = useThree();
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    win.__TAD_SCENE_AUDIT__ = () => {
      const signalNodes: string[] = [];
      const structureNodes: string[] = [];
      let fogVeilCount = 0;
      scene.traverse((obj) => {
        const n = obj.name || '';
        if (
          n.startsWith('tw-cantilever-signal-') ||
          n === 'tw-signals-rig' ||
          n.startsWith('signal-')
        ) {
          signalNodes.push(n);
        }
        if (n.startsWith('tw-')) {
          structureNodes.push(n);
        }
        if (n === 'fog-veil-layers') {
          fogVeilCount += 1;
        }
      });
      return {
        scenarioCode,
        presetKey,
        signalCount: signalNodes.length,
        signalNodes,
        structureNodes,
        fogVeilCount,
        hasFogExp2: scene.fog instanceof THREE.FogExp2,
      };
    };
    win.__TAD_PROJECT_ENTITIES__ = () => {
      const rect = gl.domElement.getBoundingClientRect();
      const liveFrame = useSimStore.getState().liveFrame;
      const entities: Array<{
        id: string;
        visible: boolean;
        px: number;
        py: number;
        rearPx: number;
        rearPy: number;
      }> = [];
      const vec = new THREE.Vector3();
      const rearVec = new THREE.Vector3();
      camera.updateMatrixWorld();

      for (const ent of liveFrame?.entities ?? []) {
        const vis = (ent.v ?? 1) > 0.05;
        const elev = ent.z ?? 0;
        const [wx, wy, wz] = physToThree(ent.x, ent.y, elev + 0.72);
        vec.set(wx, wy, wz).project(camera);
        const px = rect.left + (vec.x * 0.5 + 0.5) * rect.width;
        const py = rect.top + (-vec.y * 0.5 + 0.5) * rect.height;

        const halfLen = ent.id === 'EGO' ? 2.45 : 2.1;
        const rxPhys = ent.x - Math.cos(ent.heading) * halfLen;
        const ryPhys = ent.y - Math.sin(ent.heading) * halfLen;
        const [rwx, rwy, rwz] = physToThree(rxPhys, ryPhys, elev + 0.05);
        rearVec.set(rwx, rwy, rwz).project(camera);
        const rearPx = rect.left + (rearVec.x * 0.5 + 0.5) * rect.width;
        const rearPy = rect.top + (-rearVec.y * 0.5 + 0.5) * rect.height;

        const inFrustum = vec.z >= -1 && vec.z <= 1;
        entities.push({
          id: ent.id,
          visible: vis && inFrustum,
          px,
          py,
          rearPx,
          rearPy,
        });
      }
      return {
        canvasRect: {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
        entities,
      };
    };
    win.__TAD_STAGE1_AUDIT__ = () => {
      const st = useSimStore.getState();
      const liveFrame = st.liveFrame;
      const simTime = liveFrame?.t ?? 0;
      const dur = st.duration > 0 ? st.duration : 1;
      const progress = Math.max(0, Math.min(1, simTime / dur));
      const actorMap = new Map(st.liveActors.map((a) => [a.id, a]));
      const vehicleLights: Record<
        string,
        {
          turnSignal: string;
          brakeLight: boolean;
          reverseLight: boolean;
          headLight: boolean;
          blinkOn: boolean;
          trafficRole?: string;
          isScriptedViolator?: boolean;
          x: number;
          y: number;
          heading: number;
          speed: number;
          state: string;
        }
      > = {};
      if (liveFrame) {
        for (let i = 0; i < liveFrame.entities.length; i++) {
          const ent = liveFrame.entities[i];
          const act = actorMap.get(ent.id);
          if (!act) continue;
          const ls = resolveVehicleLightState({
            actor: act,
            entity: ent,
            simTime,
            policyFrames: st.livePolicyFrames,
            dt: st.liveDt,
            accelMps2: 0,
            headlightsActive: false,
            actorIndexHint: i,
          });
          vehicleLights[ent.id] = {
            ...ls,
            trafficRole: act.trafficRole,
            isScriptedViolator: act.isScriptedViolator,
            x: ent.x,
            y: ent.y,
            heading: ent.heading,
            speed: ent.speed,
            state: ent.state,
          };
        }
      }
      return {
        scenarioCode,
        simTime,
        duration: dur,
        progress,
        signalPhase: st.liveSignalPhase,
        hudSignalPhase: st.hudSignalPhase,
        vehicleLights,
      };
    };
    win.__TAD_STAGE2_AUDIT__ = win.__TAD_STAGE1_AUDIT__;
    win.__TAD_CAMERA_AUDIT__ = () => ({
      cameraMode,
      scenarioCode,
      transitioning: cameraTransitioningRef.current,
      pos: [
        Number(camera.position.x.toFixed(2)),
        Number(camera.position.y.toFixed(2)),
        Number(camera.position.z.toFixed(2)),
      ],
      target: [
        Number(orbitTargetRef.current.x.toFixed(2)),
        Number(orbitTargetRef.current.y.toFixed(2)),
        Number(orbitTargetRef.current.z.toFixed(2)),
      ],
    });
    win.__TAD_SET_SHOWCASE_CAM__ = (
      cfg: { pos: [number, number, number]; target: [number, number, number]; fov?: number } | null
    ) => {
      if (!cfg) {
        showcaseCamLockRef.current = false;
        return;
      }
      showcaseCamLockRef.current = true;
      cameraTransitioningRef.current = false;
      camera.up.set(0, 1, 0);
      camera.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = cfg.fov ?? 36;
        camera.updateProjectionMatrix();
      }
      orbitTargetRef.current.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      camera.lookAt(cfg.target[0], cfg.target[1], cfg.target[2]);
      camera.updateMatrixWorld();
      gl.setRenderTarget(null);
      gl.render(scene, camera);
    };
    win.__TAD_CAPTURE_RAW_PNG__ = (): string | null => {
      try {
        gl.setRenderTarget(null);
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    };
    return () => {
      delete win.__TAD_SCENE_AUDIT__;
      delete win.__TAD_PROJECT_ENTITIES__;
      delete win.__TAD_STAGE1_AUDIT__;
      delete win.__TAD_STAGE2_AUDIT__;
      delete win.__TAD_CAMERA_AUDIT__;
      delete win.__TAD_SET_SHOWCASE_CAM__;
      delete win.__TAD_CAPTURE_RAW_PNG__;
    };
  }, [scene, camera, gl, scenarioCode, presetKey, cameraMode, cameraTransitioningRef, orbitTargetRef, showcaseCamLockRef]);
  return null;
}

/**
 * Controlled synchronous WebGL capture bridge (Anti-Black-Screen).
 * Executes `gl.setRenderTarget(null); gl.render(scene, camera)` and copies the framebuffer
 * inside the exact same synchronous JS call stack so captures preserve live theme, camera,
 * vehicle pose, and timestamp without interrupting playback or returning black frames.
 */
function CaptureBridge({
  onRegisterCapture,
}: {
  onRegisterCapture?: (fn: (() => HTMLCanvasElement | null) | null) => void;
}) {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    if (!onRegisterCapture) return;
    const captureSync = (): HTMLCanvasElement | null => {
      try {
        gl.setRenderTarget(null);
        gl.render(scene, camera);
        const src = gl.domElement;
        if (!src || src.width === 0 || src.height === 0) return null;
        const snapshot = document.createElement('canvas');
        snapshot.width = src.width;
        snapshot.height = src.height;
        const ctx = snapshot.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(src, 0, 0);
        return snapshot;
      } catch {
        return null;
      }
    };
    onRegisterCapture(captureSync);
    return () => onRegisterCapture(null);
  }, [gl, scene, camera, onRegisterCapture]);

  return null;
}

export function SceneCanvas({
  cameraMode,
  overlays,
  scenario,
  roadGeometry,
  actors,
  frame,
  dimensions,
  onHoverEntity,
  onRegisterCapture,
  climate,
  sceneVariantKey = '',
}: SceneCanvasProps) {
  // Architecturally decoupled from UI Dark/Light ThemeMode:
  // 3D viewport background, materials, lighting, shadows & exposure depend ONLY
  // on SIMULATION_SCENE_VISUAL_CONFIG + physical scenario climate (weather / time_of_day).
  const sceneTheme = SIMULATION_SCENE_VISUAL_CONFIG.renderProfile;
  const palette = SIMULATION_SCENE_VISUAL_CONFIG.palette;
  const isStructureShowcase = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('showcase') === 'tw-structures';
  }, []);
  const bounds = isStructureShowcase
    ? { minX: -28, maxX: 28, minY: -24, maxY: 24 }
    : roadGeometry?.bounds ?? DEFAULT_BOUNDS;
  const scenarioCode = isStructureShowcase ? 'SHOWCASE' : scenario?.code ?? 'NONE';
  const cameraPresetKey = useMemo<CameraPresetKey>(
    () =>
      isStructureShowcase
        ? 'default'
        : resolveCameraPresetKey(scenario, roadGeometry),
    [isStructureShowcase, scenario, roadGeometry]
  );

  const [lowPower, setLowPower] = useState<boolean>(() => isLowPowerDevice());
  const [softwareRenderer, setSoftwareRenderer] = useState<boolean>(false);
  const [remountKey, setRemountKey] = useState(0);
  const cameraTransitioningRef = useRef<boolean>(false);
  const orbitTargetRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const showcaseCamLockRef = useRef<boolean>(false);
  const resolvedQuality = useSimStore((s) => s.resolvedQuality);
  const effectiveLowPower = lowPower || resolvedQuality === 'eco';

  const egoDim = useMemo(
    () =>
      getMetricDim(dimensions, 'ego', {
        length: 4.79,
        width: 1.92,
        height: 1.62,
      }),
    [dimensions]
  );

  const activeClimate = useMemo(() => {
    if (isStructureShowcase) {
      return {
        time_of_day: 'noon_harsh' as const,
        weather: 'clear_dry' as const,
        friction_mu: 0.85,
        misread_delta: 0,
        visibility_m: 26,
        rain_intensity: 0,
        fog_density: 0,
        wind_mps: 1,
      };
    }
    return resolveClimateProfile(scenario, climate);
  }, [isStructureShowcase, scenario, climate]);

  // Sync active climate into zustand store for OverlayLayers & HUD consumers
  useEffect(() => {
    useSimStore.getState().setActiveClimate(activeClimate);
  }, [activeClimate]);

  // Sync frame & actors into zustand store without triggering React re-renders
  useEffect(() => {
    useSimStore.getState().setLiveSnapshot(frame, actors);
  }, [frame, actors]);

  // Preload active scenario .glb models via self-hosted Draco as soon as actors/props load
  useEffect(() => {
    preloadModelsForScenario(actors, roadGeometry?.static_props ?? []);
  }, [actors, roadGeometry?.static_props]);

  const glConfig = useMemo(
    () => ({
      antialias: !lowPower,
      alpha: false,
      powerPreference: 'high-performance' as const,
      preserveDrawingBuffer: true,
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: SIMULATION_SCENE_VISUAL_CONFIG.toneMappingExposure,
    }),
    [lowPower]
  );

  const handleCreated = useCallback(
    ({ gl }: { gl: THREE.WebGLRenderer }) => {
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = SIMULATION_SCENE_VISUAL_CONFIG.toneMappingExposure;
      gl.outputColorSpace = THREE.SRGBColorSpace;

      const ctx = gl.getContext();
      if (isSoftwareWebGLRenderer(ctx)) {
        setSoftwareRenderer(true);
        setLowPower(true);
      } else if (isLowPowerDevice(ctx)) {
        setLowPower(true);
      }

      const dom = gl.domElement;
      const onContextLost = (event: Event) => {
        event.preventDefault();
      };
      const onContextRestored = () => {
        setRemountKey((k) => k + 1);
      };
      dom.addEventListener('webglcontextlost', onContextLost, false);
      dom.addEventListener('webglcontextrestored', onContextRestored, false);
    },
    []
  );

  const handleBoundaryRetry = useCallback(() => {
    setRemountKey((k) => k + 1);
  }, []);

  return (
    <div
      data-lenis-prevent
      className="relative h-full w-full overflow-hidden select-none"
      style={{ backgroundColor: palette.bg }}
      onPointerLeave={() => onHoverEntity(null)}
    >
      <WebGLErrorBoundary onRetry={handleBoundaryRetry}>
        <Canvas
          key={remountKey}
          shadows="percentage"
          dpr={
            softwareRenderer
              ? 1
              : resolvedQuality === 'eco'
                ? [1, 1.25]
                : [1, 2]
          }
          gl={glConfig}
          onCreated={handleCreated}
          onPointerMissed={() => onHoverEntity(null)}
        >
          <PerfGovernor />

          <WeatherClimateRig
            bounds={bounds}
            roadGeometry={roadGeometry}
            climate={activeClimate}
            palette={palette}
            theme={sceneTheme}
            lowPower={effectiveLowPower}
          />

          {/* Studio Look-Dev Rig: ACESFilmic + SRGB + 3-Lightformer IBL + N8AO/Bloom */}
          <LookDevRig
            theme={sceneTheme}
            climate={activeClimate}
            lowPower={effectiveLowPower}
          />

          <SmoothCameraRig
            cameraMode={cameraMode}
            scenarioCode={scenarioCode}
            presetKey={cameraPresetKey}
            bounds={bounds}
            transitioningRef={cameraTransitioningRef}
            orbitTargetRef={orbitTargetRef}
            showcaseCamLockRef={showcaseCamLockRef}
          />

          <SceneAuditBridge
            scenarioCode={scenarioCode}
            presetKey={cameraPresetKey}
            cameraMode={cameraMode}
            cameraTransitioningRef={cameraTransitioningRef}
            orbitTargetRef={orbitTargetRef}
            showcaseCamLockRef={showcaseCamLockRef}
          />

          <CaptureBridge onRegisterCapture={onRegisterCapture} />

          {isStructureShowcase ? (
            <TaiwanStructuresShowcase theme={sceneTheme} />
          ) : (
            roadGeometry && (
              <>
                <RoadSurfaceMesh
                  roadGeometry={roadGeometry}
                  palette={palette}
                  climate={activeClimate}
                  theme={sceneTheme}
                  lowPower={effectiveLowPower}
                />

                {/* Environmental perception noise (y = 0.004m): patches, grates, ghost reflections, bridge shadows */}
                <RoadNoiseLayer
                  roadGeometry={roadGeometry}
                  climate={activeClimate}
                  theme={sceneTheme}
                />

                {/* Taiwan-specific road markings (y = 0.009m), refuge islands, rail tracks, dooring & off-tracking */}
                <TaiwanMarkingsLayer
                  roadGeometry={roadGeometry}
                  theme={sceneTheme}
                  overlays={overlays}
                />

                {/* Dynamic Taiwan 3–5 aspect horizontal cantilever signals, flashing beacons, LGM & rail gates */}
                <TaiwanSignalsRig
                  roadGeometry={roadGeometry}
                  scenario={scenario}
                  theme={sceneTheme}
                />

                {/* Real Taiwan civil structures: >=58m long tunnel, open freeway interchange, underground garage */}
                {scenario && (
                  <TaiwanStructuresRig
                    roadGeometry={roadGeometry}
                    scenario={scenario}
                    theme={sceneTheme}
                  />
                )}

                {/* Solid modern urban digital twin buildings (Rule 3 25m road-end exit corridors + lit night windows) */}
                {scenario && (
                  <BuildingMassing
                    roadGeometry={roadGeometry}
                    scenario={scenario}
                    theme={sceneTheme}
                    climate={activeClimate}
                  />
                )}

                {/* Anti-clipping EGO Planned Path Ribbon along actual future trajectory */}
                <PathRibbon
                  key={`ribbon-${sceneVariantKey}`}
                  egoLength={egoDim.length}
                  egoWidth={egoDim.width}
                  roadGeometry={roadGeometry}
                  actors={actors}
                  dimensions={dimensions}
                  theme={sceneTheme}
                />

                {/* Clipped GLSL blind-spot occlusion wedges */}
                <OcclusionLayer
                  visible={overlays.occlusion}
                  roadGeometry={roadGeometry}
                  actors={actors}
                  dimensions={dimensions}
                  climate={activeClimate}
                  theme={sceneTheme}
                  frame={frame}
                />

                {/* 100% GLB-backed dynamic fleet, VRUs, and street props wrapped in Suspense */}
                <Suspense fallback={null}>
                  <StreetPropsInstanced
                    props={roadGeometry.static_props ?? []}
                    roadGeometry={roadGeometry}
                    dimensions={dimensions}
                    palette={palette}
                    climate={activeClimate}
                    theme={sceneTheme}
                    variantKey={sceneVariantKey}
                  />
                  <VehicleModels
                    actors={actors}
                    frame={frame}
                    roadGeometry={roadGeometry}
                    dimensions={dimensions}
                    palette={palette}
                    climate={activeClimate}
                    theme={sceneTheme}
                    variantKey={sceneVariantKey}
                    onHoverEntity={onHoverEntity}
                  />
                  <VruModels
                    actors={actors}
                    frame={frame}
                    roadGeometry={roadGeometry}
                    dimensions={dimensions}
                    palette={palette}
                    climate={activeClimate}
                    theme={sceneTheme}
                    variantKey={sceneVariantKey}
                    onHoverEntity={onHoverEntity}
                  />
                </Suspense>

                <OverlayLayers
                  overlays={overlays}
                  roadGeometry={roadGeometry}
                  actors={actors}
                  dimensions={dimensions}
                  climate={activeClimate}
                  theme={sceneTheme}
                  frame={frame}
                />
              </>
            )
          )}
        </Canvas>
      </WebGLErrorBoundary>

      {/* Ultra-slim GLB loading progress hairline (zero black-screen flicker) */}
      <GlbProgressBar />

      {/* Safe-Area clamped HTML HUD overlay for metric annotations (locked to scene config) */}
      <SafeAreaHudOverlay
        theme={sceneTheme}
        visible={overlays.meters && Boolean(roadGeometry)}
      />
    </div>
  );
}
