import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { EffectComposer, N8AO, Bloom } from '@react-three/postprocessing';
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
  ThemeMode,
  TrajectoryActor,
} from '../types/tad';
import { physToThree } from '../scene/coords';
import { SCENE_PALETTES } from '../scene/themePalette';
import {
  resolveClimateProfile,
  WeatherClimateRig,
} from '../scene/WeatherClimateRig';
import { RoadSurfaceMesh } from '../scene/RoadSurfaceMesh';
import { VehicleModels } from '../scene/models/VehicleModels';
import { VruModels } from '../scene/models/VruModels';
import { StreetPropsInstanced } from '../scene/models/StreetPropsInstanced';
import { OverlayLayers } from '../scene/OverlayLayers';
import { SafeAreaHudOverlay } from '../scene/SafeAreaHudOverlay';
import { WebGLErrorBoundary } from './WebGLErrorBoundary';
import { isLowPowerDevice, isSoftwareWebGLRenderer } from '../utils/device';
import { useSimStore } from '../store/simStore';

export interface SceneCanvasProps {
  theme: ThemeMode;
  cameraMode: CameraMode;
  overlays: OverlayFlags;
  scenario: ScenarioMeta | null;
  roadGeometry: RoadGeometry | null;
  actors: TrajectoryActor[];
  frame: SimFrame | null;
  dimensions: DimensionsConfig | null;
  onHoverEntity: (info: HoveredEntity | null) => void;
  climate?: ClimateProfile | null;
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

function computePerspectiveFit(
  bounds: RoadBounds,
  width: number,
  height: number,
  fovDeg: number
) {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanY = Math.max(bounds.maxY - bounds.minY, 12);
  const [tx, , rawTz] = physToThree(cx, cy, 0);
  // Subtle +Z target shift so bottom playback dock never crowds the foreground road edge
  const tz = rawTz + spanY * 0.04;

  // Heroic Tesla/Waymo architectural isometric angle: 41° elevation, -20° azimuth from South
  const elev = THREE.MathUtils.degToRad(41);
  const azim = THREE.MathUtils.degToRad(-20);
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

  const pad = 0.96;
  const targetY = 0.35;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [0, 3.2];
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
  bounds: RoadBounds;
}

/**
 * Smooth 2D-plan <-> 2.5D-isometric camera transition powered by maath/easing damp
 * (zero camera-swap popping; auto-frames cleanly to road bounds).
 */
function SmoothCameraRig({ cameraMode, scenarioCode, bounds }: SmoothCameraRigProps) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const initializedRef = useRef(false);
  const transitioningRef = useRef(false);

  const fit2d = useMemo(
    () => computeTopDownPlanFit(bounds, size.width, size.height, FOV_2D_NEAR_ORTHO),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height]
  );

  const fit25d = useMemo(
    () => computePerspectiveFit(bounds, size.width, size.height, FOV_25D),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height]
  );

  const goal = cameraMode === '2d' ? fit2d : fit25d;

  useEffect(() => {
    const controls = controlsRef.current;
    if (!initializedRef.current) {
      // Snap cleanly on very first mount so initial paint is framed immediately
      initializedRef.current = true;
      camera.up.set(0, 1, 0);
      camera.position.copy(goal.position);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = goal.fov;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(goal.target);
      if (controls) {
        controls.target.copy(goal.target);
        controls.update();
      }
      transitioningRef.current = false;
      return;
    }

    // Trigger smooth maath damp glide on scenario switch, cameraMode toggle, or resize
    transitioningRef.current = true;
  }, [camera, cameraMode, scenarioCode, goal]);

  useFrame((_, delta) => {
    if (!transitioningRef.current) return;
    const dt = Math.min(delta, 0.05);
    const controls = controlsRef.current;

    damp3(camera.position, goal.position, 0.2, dt);

    if (controls) {
      damp3(controls.target, goal.target, 0.2, dt);
      controls.update();
    } else {
      camera.lookAt(goal.target);
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      damp(camera, 'fov', goal.fov, 0.2, dt);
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
    // Yield immediately to user drag/zoom
    transitioningRef.current = false;
  }, []);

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

/** Restrained anti-neon post-processing: N8AO + high-threshold Bloom (>1.15) */
function StudioPostProcessing({ lowPower }: { lowPower: boolean }) {
  const gl = useThree((s) => s.gl);
  const isSoftware = useMemo(
    () => isSoftwareWebGLRenderer(gl.getContext()),
    [gl]
  );
  // On CPU software renderers (SwiftShader/llvmpipe), skip multi-pass EffectComposer
  // synchronously from frame 0 so software rasterization never stalls the compositor.
  if (isSoftware) {
    return null;
  }
  if (lowPower) {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={1.15} intensity={0.3} />
      </EffectComposer>
    );
  }
  return (
    <EffectComposer multisampling={4}>
      <N8AO aoRadius={0.6} intensity={1.35} />
      <Bloom mipmapBlur luminanceThreshold={1.15} intensity={0.35} />
    </EffectComposer>
  );
}

export function SceneCanvas({
  theme,
  cameraMode,
  overlays,
  scenario,
  roadGeometry,
  actors,
  frame,
  dimensions,
  onHoverEntity,
  climate,
}: SceneCanvasProps) {
  const palette = SCENE_PALETTES[theme];
  const bounds = roadGeometry?.bounds ?? DEFAULT_BOUNDS;
  const scenarioCode = scenario?.code ?? 'NONE';

  const [lowPower, setLowPower] = useState<boolean>(() => isLowPowerDevice());
  const [softwareRenderer, setSoftwareRenderer] = useState<boolean>(false);
  const [remountKey, setRemountKey] = useState(0);

  const activeClimate = useMemo(
    () => resolveClimateProfile(scenario, climate),
    [scenario, climate]
  );

  // Sync active climate into zustand store for OverlayLayers & HUD consumers
  useEffect(() => {
    useSimStore.getState().setActiveClimate(activeClimate);
  }, [activeClimate]);

  // Sync frame & actors into zustand store without triggering React re-renders
  useEffect(() => {
    useSimStore.getState().setLiveSnapshot(frame, actors);
  }, [frame, actors]);

  const glConfig = useMemo(
    () => ({
      antialias: !lowPower,
      alpha: false,
      powerPreference: 'high-performance' as const,
      preserveDrawingBuffer: true,
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: 1.0,
    }),
    [lowPower]
  );

  const handleCreated = useCallback(
    ({ gl }: { gl: THREE.WebGLRenderer }) => {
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
          dpr={softwareRenderer ? 1 : [1, 1.5]}
          gl={glConfig}
          onCreated={handleCreated}
          onPointerMissed={() => onHoverEntity(null)}
        >
          <WeatherClimateRig
            bounds={bounds}
            roadGeometry={roadGeometry}
            climate={activeClimate}
            palette={palette}
            theme={theme}
            lowPower={lowPower}
          />

          <SmoothCameraRig
            cameraMode={cameraMode}
            scenarioCode={scenarioCode}
            bounds={bounds}
          />

          {roadGeometry && (
            <>
              <RoadSurfaceMesh
                roadGeometry={roadGeometry}
                palette={palette}
                climate={activeClimate}
                theme={theme}
                lowPower={lowPower}
              />
              <StreetPropsInstanced
                props={roadGeometry.static_props ?? []}
                dimensions={dimensions}
                palette={palette}
                climate={activeClimate}
              />
              <VehicleModels
                actors={actors}
                frame={frame}
                dimensions={dimensions}
                palette={palette}
                climate={activeClimate}
                onHoverEntity={onHoverEntity}
              />
              <VruModels
                actors={actors}
                frame={frame}
                dimensions={dimensions}
                palette={palette}
                climate={activeClimate}
                onHoverEntity={onHoverEntity}
              />
              <OverlayLayers
                overlays={overlays}
                roadGeometry={roadGeometry}
                actors={actors}
                dimensions={dimensions}
                climate={activeClimate}
                theme={theme}
                frame={frame}
              />
            </>
          )}

          <StudioPostProcessing lowPower={lowPower} />
        </Canvas>
      </WebGLErrorBoundary>

      {/* Safe-Area clamped HTML HUD overlay for metric annotations (owned by Member 2) */}
      <SafeAreaHudOverlay
        theme={theme}
        visible={overlays.meters && Boolean(roadGeometry)}
      />
    </div>
  );
}
