import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import {
  OrbitControls,
  OrthographicCamera,
  PerspectiveCamera,
} from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type {
  CameraMode,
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
import { SCENE_PALETTES, type ScenePalette } from '../three/themePalette';
import { RoadGeometryMesh } from '../three/RoadGeometryMesh';
import { EntityModels } from '../three/EntityModels';
import { OverlayLayers } from '../three/OverlayLayers';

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
}

const DEFAULT_BOUNDS: RoadBounds = {
  minX: -22,
  maxX: 22,
  minY: -14,
  maxY: 14,
};

function computeOrthoFitZoom(
  bounds: RoadBounds,
  width: number,
  height: number
): number {
  const spanX = Math.max(bounds.maxX - bounds.minX, 12);
  const spanZ = Math.max(bounds.maxY - bounds.minY, 12);
  // Crisp architectural 8% margin per side -> factor 1.16
  const fitZoom = Math.min(
    Math.max(width, 1) / (spanX * 1.16),
    Math.max(height, 1) / (spanZ * 1.16)
  );
  return Math.max(4, Math.min(fitZoom, 85));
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
  // Subtle +Z target shift so bottom playback dock never crowds the road's foreground edge
  const cz = -cy + spanY * 0.05;

  // Tighter heroic architectural isometric angle: 42° elevation, -20° azimuth from South
  const elev = THREE.MathUtils.degToRad(42);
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

  // Tight heroic pad (0.96) brings the full corridor ~25% closer to command the stage
  const pad = 0.96;
  const targetY = 0.35;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [0, 3.0];
  const zs = [-bounds.maxY, -bounds.minY];

  let reqDist = 14;
  const v = new THREE.Vector3();
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        v.set(x - cx, y - targetY, z - cz);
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

  const target = new THREE.Vector3(cx, targetY, cz);
  const position = target.clone().addScaledVector(dir, reqDist);
  return { position, target };
}

interface CameraRigProps {
  cameraMode: CameraMode;
  scenarioCode: string;
  bounds: RoadBounds;
}

function CameraRig({ cameraMode, scenarioCode, bounds }: CameraRigProps) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const cz = -cy;

  const fitZoom = useMemo(
    () => computeOrthoFitZoom(bounds, size.width, size.height),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height]
  );

  const perspFit = useMemo(
    () => computePerspectiveFit(bounds, size.width, size.height, 34),
    [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, size.width, size.height]
  );

  // Re-frame camera cleanly on scenario switch, cameraMode switch, or viewport resize
  useEffect(() => {
    const controls = controlsRef.current;

    if (cameraMode === '2d') {
      // CRITICAL: keep camera.up = [0, 1, 0] with tiny +0.001 Z offset so OrbitControls
      // polar angle stays 0 (straight top-down plan view, +X right, -Z/+Y north up)!
      camera.up.set(0, 1, 0);
      camera.position.set(cx, 80, cz + 0.001);
      camera.lookAt(cx, 0, cz);
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = fitZoom;
        camera.updateProjectionMatrix();
      }
      if (controls) {
        controls.target.set(cx, 0, cz);
        controls.update();
      }
    } else {
      camera.up.set(0, 1, 0);
      camera.position.copy(perspFit.position);
      camera.lookAt(perspFit.target);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 34;
        camera.updateProjectionMatrix();
      }
      if (controls) {
        controls.target.copy(perspFit.target);
        controls.update();
      }
    }
  }, [
    camera,
    cameraMode,
    scenarioCode,
    cx,
    cz,
    fitZoom,
    perspFit,
  ]);

  return (
    <>
      {cameraMode === '2d' ? (
        <OrthographicCamera
          makeDefault
          position={[cx, 80, cz + 0.001]}
          up={[0, 1, 0]}
          near={0.1}
          far={300}
          zoom={fitZoom}
        />
      ) : (
        <PerspectiveCamera
          makeDefault
          fov={34}
          near={0.2}
          far={400}
          position={[perspFit.position.x, perspFit.position.y, perspFit.position.z]}
        />
      )}

      <OrbitControls
        key={cameraMode}
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enableRotate={cameraMode === '2.5d'}
        screenSpacePanning={cameraMode === '2d'}
        maxPolarAngle={cameraMode === '2.5d' ? Math.PI * 0.43 : 0.001}
        minPolarAngle={cameraMode === '2.5d' ? 0.18 : 0}
        minDistance={8}
        maxDistance={150}
        minZoom={4}
        maxZoom={90}
        target={
          cameraMode === '2.5d'
            ? [perspFit.target.x, perspFit.target.y, perspFit.target.z]
            : [cx, 0, cz]
        }
      />
    </>
  );
}

/** Purely procedural studio/daylight lighting rig (ZERO external HDR/Environment CDN fetches) */
function ArchitecturalLights({
  bounds,
  palette,
}: {
  bounds: RoadBounds;
  palette: ScenePalette;
}) {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const cz = -cy;
  const shadowExtent = Math.max(
    (bounds.maxX - bounds.minX) * 0.65,
    (bounds.maxY - bounds.minY) * 0.65,
    24
  );

  return (
    <>
      <ambientLight color={palette.ambientColor} intensity={palette.ambientIntensity} />
      <hemisphereLight
        args={[palette.hemiSky, palette.hemiGround, palette.hemiIntensity]}
      />
      <directionalLight
        position={[cx + 26, 46, cz + 22]}
        color={palette.sunColor}
        intensity={palette.sunIntensity}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={5}
        shadow-camera-far={160}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      {/* Subtle cool rim/fill directional light to define vehicle chamfers */}
      <directionalLight
        position={[cx - 28, 22, cz - 24]}
        color={palette.fillColor}
        intensity={palette.fillIntensity}
      />
    </>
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
}: SceneCanvasProps) {
  const palette = SCENE_PALETTES[theme];
  const bounds = roadGeometry?.bounds ?? DEFAULT_BOUNDS;
  const scenarioCode = scenario?.code ?? 'NONE';

  const glConfig = useMemo(
    () => ({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance' as const,
      preserveDrawingBuffer: true,
    }),
    []
  );

  return (
    <div
      data-lenis-prevent
      className="relative h-full w-full overflow-hidden select-none"
      style={{ backgroundColor: palette.bg }}
      onPointerLeave={() => onHoverEntity(null)}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={glConfig}
        onPointerMissed={() => onHoverEntity(null)}
      >
        <color attach="background" args={[palette.bg]} />

        <ArchitecturalLights bounds={bounds} palette={palette} />

        <CameraRig
          cameraMode={cameraMode}
          scenarioCode={scenarioCode}
          bounds={bounds}
        />

        {roadGeometry && (
          <>
            <RoadGeometryMesh roadGeometry={roadGeometry} palette={palette} />
            <EntityModels
              actors={actors}
              frame={frame}
              dimensions={dimensions}
              palette={palette}
              onHoverEntity={onHoverEntity}
            />
            <OverlayLayers
              overlays={overlays}
              roadGeometry={roadGeometry}
              actors={actors}
              frame={frame}
              dimensions={dimensions}
              palette={palette}
            />
          </>
        )}
      </Canvas>
    </div>
  );
}
