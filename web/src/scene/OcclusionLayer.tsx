import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  ClimateProfile,
  DimensionsConfig,
  RoadGeometry,
  SimFrame,
  ThemeMode,
  TrajectoryActor,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import { getEffectiveOcclusionRange, getRoadElevationPhys, physToThree } from './coords';
import {
  buildStaticOccluders,
  computeClippedFrameOcclusionWedges,
  getBufferedRoadPolygon,
  prepareClipRegion,
} from './occlusion2d';

export interface OcclusionLayerProps {
  visible: boolean;
  roadGeometry: RoadGeometry;
  actors: TrajectoryActor[];
  dimensions: DimensionsConfig | null;
  climate?: ClimateProfile | null;
  theme?: ThemeMode;
  frame?: SimFrame | null;
}

const MAX_OCCLUSION_TRIS = 4096;
const MAX_OCCLUSION_VERTS = MAX_OCCLUSION_TRIS * 3;
const OCCLUSION_Y = 0.024;

const THEME_OCCLUSION_STYLE: Record<
  ThemeMode,
  { color: string; maxAlpha: number }
> = {
  dark: { color: '#8E4A4D', maxAlpha: 0.16 },
  light: { color: '#6E6366', maxAlpha: 0.13 },
};

const OCCLUSION_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aChord;
  attribute vec2 aOrigin;
  attribute vec3 aAngleInfo;

  varying vec2 vPhysPos;
  varying vec4 vChord;
  varying vec2 vOrigin;
  varying vec3 vAngleInfo;

  void main() {
    // physToThree(x, y, elev) -> [x, elev, -y], so physics (x, y) = (position.x, -position.z)
    vPhysPos = vec2(position.x, -position.z);
    vChord = aChord;
    vOrigin = aOrigin;
    vAngleInfo = aAngleInfo;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const OCCLUSION_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uMaxAlpha;
  uniform float uFadeDist;

  varying vec2 vPhysPos;
  varying vec4 vChord;
  varying vec2 vOrigin;
  varying vec3 vAngleInfo;

  const float PI = 3.14159265359;
  const float TWO_PI = 6.28318530718;
  const float SIDE_FEATHER_RAD = 0.10471975512; // 6 degrees in radians

  float distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float lenSq = dot(ab, ab);
    if (lenSq < 1e-8) return length(p - a);
    float t = clamp(dot(p - a, ab) / lenSq, 0.0, 1.0);
    return length(p - (a + ab * t));
  }

  float wrapAngle(float a) {
    a = mod(a + PI, TWO_PI);
    if (a < 0.0) a += TWO_PI;
    return a - PI;
  }

  void main() {
    // Distance from nearest occluder chord (pL -> pR)
    float d_obs = distToSegment(vPhysPos, vChord.xy, vChord.zw);
    float fadeDist = max(0.25, uFadeDist);
    float radialFade = 1.0 - smoothstep(0.0, 1.0, clamp(d_obs / fadeDist, 0.0, 1.0));

    // Inner 6-degree feather on both radial sides of the occlusion wedge
    vec2 fromOrigin = vPhysPos - vOrigin;
    float angle = atan(fromOrigin.y, fromOrigin.x);
    float relAngle = wrapAngle(angle - vAngleInfo.x);
    float relL = vAngleInfo.y;
    float relR = vAngleInfo.z;
    float span = max(0.002, relL - relR);
    float feather = min(SIDE_FEATHER_RAD, span * 0.45);

    float dLeft = max(0.0, relL - relAngle);
    float dRight = max(0.0, relAngle - relR);
    float sideEdgeFeather =
      smoothstep(0.0, feather, dLeft) * smoothstep(0.0, feather, dRight);

    float alpha = uMaxAlpha * radialFade * sideEdgeFeather;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function resolveTheme(theme?: ThemeMode): ThemeMode {
  if (theme === 'dark' || theme === 'light') return theme;
  if (typeof document !== 'undefined') {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  return 'dark';
}

/**
 * Denoised blind-spot occlusion ground wedge renderer clipped cleanly to the
 * buffered road footprint (`road_buffered_polygon` or 2.5m expanded `drivable_polygon`).
 * Updates pre-allocated BufferGeometry in-place inside `useFrame` (zero React re-renders).
 */
export function OcclusionLayer({
  visible,
  roadGeometry,
  actors,
  dimensions,
  climate,
  theme,
  frame,
}: OcclusionLayerProps) {
  const resolvedTheme = resolveTheme(theme);
  const style = THEME_OCCLUSION_STYLE[resolvedTheme];

  // Refs for zero-re-subscription useFrame reads
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const roadGeometryRef = useRef(roadGeometry);
  roadGeometryRef.current = roadGeometry;
  const dimensionsRef = useRef(dimensions);
  dimensionsRef.current = dimensions;
  const climateRef = useRef(climate);
  climateRef.current = climate;
  const framePropRef = useRef(frame);
  framePropRef.current = frame;

  const actorMap = useMemo(() => {
    const m = new Map<string, TrajectoryActor>();
    for (const a of actors) m.set(a.id, a);
    return m;
  }, [actors]);
  const actorMapRef = useRef(actorMap);
  actorMapRef.current = actorMap;

  const staticOccluders = useMemo(
    () => buildStaticOccluders(roadGeometry.static_props, dimensions),
    [roadGeometry.static_props, dimensions]
  );
  const staticOccludersRef = useRef(staticOccluders);
  staticOccludersRef.current = staticOccluders;

  const clipRegion = useMemo(
    () => prepareClipRegion(getBufferedRoadPolygon(roadGeometry, 2.5)),
    [roadGeometry]
  );
  const clipRegionRef = useRef(clipRegion);
  clipRegionRef.current = clipRegion;

  const geometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_VERTS * 3),
      3
    );
    posAttr.setUsage(THREE.DynamicDrawUsage);

    const chordAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_VERTS * 4),
      4
    );
    chordAttr.setUsage(THREE.DynamicDrawUsage);

    const originAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_VERTS * 2),
      2
    );
    originAttr.setUsage(THREE.DynamicDrawUsage);

    const angleAttr = new THREE.BufferAttribute(
      new Float32Array(MAX_OCCLUSION_VERTS * 3),
      3
    );
    angleAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', posAttr);
    geom.setAttribute('aChord', chordAttr);
    geom.setAttribute('aOrigin', originAttr);
    geom.setAttribute('aAngleInfo', angleAttr);
    geom.setDrawRange(0, 0);
    return geom;
  }, []);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: OCCLUSION_VERTEX_SHADER,
      fragmentShader: OCCLUSION_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color(style.color) },
        uMaxAlpha: { value: style.maxAlpha },
        uFadeDist: { value: 8.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }, []);

  useEffect(() => {
    material.uniforms.uColor.value.set(style.color);
    material.uniforms.uMaxAlpha.value = style.maxAlpha;
  }, [material, style.color, style.maxAlpha]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  const lastKeyRef = useRef('');

  useEffect(() => {
    lastKeyRef.current = '';
  }, [visible, roadGeometry, actors, dimensions, climate]);

  useFrame(() => {
    if (!visibleRef.current) {
      if (geometry.drawRange.count !== 0) {
        geometry.setDrawRange(0, 0);
      }
      return;
    }

    const store = useSimStore.getState();
    const liveFrame = store.liveFrame ?? framePropRef.current ?? null;
    const activeClimate = climateRef.current ?? store.activeClimate;
    if (!liveFrame) {
      if (geometry.drawRange.count !== 0) {
        geometry.setDrawRange(0, 0);
      }
      return;
    }

    const ego = liveFrame.entities.find((e) => e.id === 'EGO');
    const maxRange = getEffectiveOcclusionRange(activeClimate);
    const frameKey = `${liveFrame.t.toFixed(4)}|${liveFrame.entities.length}|${
      ego
        ? `${ego.x.toFixed(3)},${ego.y.toFixed(3)},${ego.heading.toFixed(3)}`
        : ''
    }|${maxRange.toFixed(2)}`;

    if (frameKey === lastKeyRef.current) return;
    lastKeyRef.current = frameKey;

    const fadeDist = Math.min(8.0, maxRange * 0.45);
    material.uniforms.uFadeDist.value = fadeDist;

    const result = computeClippedFrameOcclusionWedges(
      roadGeometryRef.current,
      liveFrame,
      actorMapRef.current,
      dimensionsRef.current,
      maxRange,
      staticOccludersRef.current,
      clipRegionRef.current
    );

    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const chordAttr = geometry.getAttribute('aChord') as THREE.BufferAttribute;
    const originAttr = geometry.getAttribute('aOrigin') as THREE.BufferAttribute;
    const angleAttr = geometry.getAttribute('aAngleInfo') as THREE.BufferAttribute;

    const posArr = posAttr.array as Float32Array;
    const chordArr = chordAttr.array as Float32Array;
    const originArr = originAttr.array as Float32Array;
    const angleArr = angleAttr.array as Float32Array;

    let vertCount = 0;

    if (result && result.wedges.length > 0) {
      const [ox, oy] = result.origin;
      const heading = result.heading;

      for (const wedge of result.wedges) {
        const [pLx, pLy] = wedge.pL;
        const [pRx, pRy] = wedge.pR;
        const relL = wedge.relL;
        const relR = wedge.relR;

        const activeRoad = roadGeometryRef.current;
        for (const poly of wedge.polygons) {
          const n = poly.length;
          if (n < 3) continue;
          const v0 = physToThree(
            poly[0][0],
            poly[0][1],
            OCCLUSION_Y + getRoadElevationPhys(poly[0][0], poly[0][1], activeRoad)
          );

          for (let i = 1; i < n - 1; i++) {
            if (vertCount + 3 > MAX_OCCLUSION_VERTS) break;
            const va = physToThree(
              poly[i][0],
              poly[i][1],
              OCCLUSION_Y + getRoadElevationPhys(poly[i][0], poly[i][1], activeRoad)
            );
            const vb = physToThree(
              poly[i + 1][0],
              poly[i + 1][1],
              OCCLUSION_Y + getRoadElevationPhys(poly[i + 1][0], poly[i + 1][1], activeRoad)
            );

            const pOff = vertCount * 3;
            posArr[pOff] = v0[0];
            posArr[pOff + 1] = v0[1];
            posArr[pOff + 2] = v0[2];
            posArr[pOff + 3] = va[0];
            posArr[pOff + 4] = va[1];
            posArr[pOff + 5] = va[2];
            posArr[pOff + 6] = vb[0];
            posArr[pOff + 7] = vb[1];
            posArr[pOff + 8] = vb[2];

            for (let k = 0; k < 3; k++) {
              const vi = vertCount + k;
              const cOff = vi * 4;
              chordArr[cOff] = pLx;
              chordArr[cOff + 1] = pLy;
              chordArr[cOff + 2] = pRx;
              chordArr[cOff + 3] = pRy;

              const oOff = vi * 2;
              originArr[oOff] = ox;
              originArr[oOff + 1] = oy;

              const aOff = vi * 3;
              angleArr[aOff] = heading;
              angleArr[aOff + 1] = relL;
              angleArr[aOff + 2] = relR;
            }

            vertCount += 3;
          }
        }
      }
    }

    geometry.setDrawRange(0, vertCount);
    posAttr.needsUpdate = true;
    chordAttr.needsUpdate = true;
    originAttr.needsUpdate = true;
    angleAttr.needsUpdate = true;
  });

  return (
    <group name="occlusion-layer-root" visible={visible}>
      <mesh
        geometry={geometry}
        material={material}
        frustumCulled={false}
        renderOrder={2}
      />
    </group>
  );
}
