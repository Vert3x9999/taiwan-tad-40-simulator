import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  DimensionsConfig,
  EntityType,
  RoadGeometry,
  SimEntityState,
  SimFrame,
  ThemeMode,
  TrajectoryActor,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import { computeEgoFrontBumper, getRoadElevationPhys, physToThree } from './coords';

export interface PathRibbonProps {
  egoLength: number;
  egoWidth: number;
  roadGeometry?: RoadGeometry | null;
  actors: TrajectoryActor[];
  dimensions: DimensionsConfig | null;
  theme: ThemeMode;
}

const HORIZON_SEC = 2.5;
const MAX_RIBBON_LEN_M = 12.0;
const SAMPLE_STEP_M = 0.25;
const MAX_SAMPLES = Math.floor(MAX_RIBBON_LEN_M / SAMPLE_STEP_M) + 2; // 50 centerline points
const SCAN_AHEAD_M = 6.0;
const CAR_CLEAR_THRESH_M = 0.65;
const VRU_CLEAR_THRESH_M = 0.85;
const CAR_TRUNC_MARGIN_M = 1.6;
const VRU_TRUNC_MARGIN_M = 1.4;
const MIN_RIBBON_LEN_M = 0.3;
const FEATHER_TIP_LEN_M = 1.5;
const RIBBON_Y = 0.038;

const SCOOTER_OR_VRU_TYPES = new Set<EntityType>([
  'scooter',
  'micro_ebike',
  'bicycle',
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
  'flagger',
  'crossing_guard',
]);

const RIBBON_VERTEX_SHADER = /* glsl */ `
  attribute vec2 aRibbonCoord;
  varying vec2 vRibbonCoord;

  void main() {
    vRibbonCoord = aRibbonCoord;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uRailColor;
  uniform float uOpacity;
  uniform float uTotalLen;
  uniform float uFeatherLen;

  varying vec2 vRibbonCoord;

  void main() {
    float s = vRibbonCoord.x;
    float u = vRibbonCoord.y;

    float totalLen = max(0.3, uTotalLen);
    float feather = min(uFeatherLen, max(0.24, totalLen * 0.65));

    // Gentle entry fade near Model Y front bumper + soft forward feathered tip
    float entryFade = smoothstep(0.0, min(0.18, totalLen * 0.28), s);
    float tipStart = max(0.0, totalLen - feather);
    float tipFade = 1.0 - smoothstep(tipStart, totalLen, s);

    // Tesla Ice-Blue Autopilot ribbon: translucent fill + crisp luminous outer rails
    float edgeMask = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.92, u);
    float leftRail = smoothstep(0.14, 0.06, u) * smoothstep(0.01, 0.06, u);
    float rightRail = smoothstep(0.86, 0.94, u) * smoothstep(0.99, 0.94, u);
    float railMask = clamp(leftRail + rightRail, 0.0, 1.0);

    // Subtle center spine sheen
    float fillAlpha = uOpacity * (0.76 + 0.14 * (1.0 - abs(u - 0.5) * 2.0));
    float railAlpha = min(0.92, uOpacity * 1.85);
    float alpha = mix(fillAlpha, railAlpha, railMask) * entryFade * tipFade * edgeMask;
    if (alpha < 0.002) discard;

    vec3 col = mix(uColor, uRailColor, railMask);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function findEgoEntity(
  frame: SimFrame,
  actorMap: ReadonlyMap<string, TrajectoryActor>
): SimEntityState | null {
  for (let i = 0; i < frame.entities.length; i++) {
    const e = frame.entities[i];
    if (e.id === 'EGO' || actorMap.get(e.id)?.type === 'ego') return e;
  }
  return null;
}

function findFrameIndexAtTime(frames: readonly SimFrame[], t: number, dt: number): number {
  const n = frames.length;
  if (n === 0) return -1;
  const t0 = frames[0].t;
  let guess = dt > 1e-4 ? Math.floor((t - t0) / dt) : 0;
  guess = Math.max(0, Math.min(n - 1, guess));
  while (guess + 1 < n && frames[guess + 1].t <= t) guess++;
  while (guess > 0 && frames[guess].t > t) guess--;
  return guess;
}

/**
 * Anti-clipping Tesla FSD-style EGO Planned Path Ribbon.
 * - Reads `useSimStore.getState()` inside `useFrame` (zero React re-renders)
 * - Samples EGO's actual future trajectory (`livePolicyFrames`) for 2.5s (max 12m, ds = 0.25m)
 * - Truncates cleanly 1.6m before cars / 1.4m before scooters & VRUs inside corridor (min 0.3m)
 * - Renders at y = 0.04m, width = egoWidth * 0.88, with a 1.5m soft feathered tip
 */
export function PathRibbon({
  egoLength,
  egoWidth,
  roadGeometry,
  actors,
  dimensions,
  theme,
}: PathRibbonProps) {
  const egoLengthRef = useRef(egoLength);
  egoLengthRef.current = egoLength;
  const egoWidthRef = useRef(egoWidth);
  egoWidthRef.current = egoWidth;
  const roadGeometryRef = useRef(roadGeometry);
  roadGeometryRef.current = roadGeometry;
  const dimensionsRef = useRef(dimensions);
  dimensionsRef.current = dimensions;

  const actorMap = useMemo(() => {
    const m = new Map<string, TrajectoryActor>();
    for (const a of actors) m.set(a.id, a);
    return m;
  }, [actors]);
  const actorMapRef = useRef(actorMap);
  actorMapRef.current = actorMap;

  const colorProceed = useMemo(() => new THREE.Color('#2E8BFF'), []);
  const colorProceedRail = useMemo(() => new THREE.Color('#7CC4FF'), []);
  const colorYield = useMemo(() => new THREE.Color('#F2A33C'), []);
  const colorYieldRail = useMemo(() => new THREE.Color('#FFD28A'), []);
  const colorHold = useMemo(() => new THREE.Color('#D6685E'), []);
  const colorHoldRail = useMemo(() => new THREE.Color('#F29C94'), []);
  const currentColorRef = useRef(new THREE.Color('#2E8BFF'));
  const currentRailRef = useRef(new THREE.Color('#7CC4FF'));
  const currentOpacityRef = useRef(theme === 'dark' ? 0.44 : 0.38);

  const geometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const maxVerts = MAX_SAMPLES * 2;
    const positions = new Float32Array(maxVerts * 3);
    const coords = new Float32Array(maxVerts * 2);
    const indices: number[] = [];

    for (let i = 0; i < MAX_SAMPLES - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }

    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const coordAttr = new THREE.BufferAttribute(coords, 2);
    coordAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', posAttr);
    geom.setAttribute('aRibbonCoord', coordAttr);
    geom.setIndex(indices);
    geom.setDrawRange(0, 0);
    return geom;
  }, []);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERTEX_SHADER,
      fragmentShader: RIBBON_FRAGMENT_SHADER,
      uniforms: {
        uColor: { value: new THREE.Color('#2E8BFF') },
        uRailColor: { value: new THREE.Color('#7CC4FF') },
        uOpacity: { value: theme === 'dark' ? 0.44 : 0.38 },
        uTotalLen: { value: 6.0 },
        uFeatherLen: { value: FEATHER_TIP_LEN_M },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  // Pre-allocated scratch buffers for zero-GC useFrame execution
  const rawX = useMemo(() => new Float32Array(96), []);
  const rawY = useMemo(() => new Float32Array(96), []);
  const rawS = useMemo(() => new Float32Array(96), []);

  const sampleX = useMemo(() => new Float32Array(MAX_SAMPLES), []);
  const sampleY = useMemo(() => new Float32Array(MAX_SAMPLES), []);
  const sampleS = useMemo(() => new Float32Array(MAX_SAMPLES), []);
  const sampleTx = useMemo(() => new Float32Array(MAX_SAMPLES), []);
  const sampleTy = useMemo(() => new Float32Array(MAX_SAMPLES), []);

  const obbPtsX = useMemo(() => new Float32Array(9), []);
  const obbPtsY = useMemo(() => new Float32Array(9), []);

  useFrame((_, delta) => {
    const store = useSimStore.getState();
    const liveFrame = store.liveFrame;
    if (!liveFrame) {
      if (geometry.drawRange.count !== 0) geometry.setDrawRange(0, 0);
      return;
    }

    const aMap = actorMapRef.current;
    const ego = findEgoEntity(liveFrame, aMap);
    if (!ego) {
      if (geometry.drawRange.count !== 0) geometry.setDrawRange(0, 0);
      return;
    }

    const egoVis =
      typeof ego.v === 'number' && Number.isFinite(ego.v)
        ? THREE.MathUtils.clamp(ego.v, 0, 1)
        : 1.0;
    if (egoVis <= 0.02) {
      if (geometry.drawRange.count !== 0) geometry.setDrawRange(0, 0);
      return;
    }

    const egoLen = egoLengthRef.current || 4.79;
    const egoWid = egoWidthRef.current || 1.92;
    const corridorHalfW = egoWid * 0.88 * 0.5;

    // 1. Sample EGO's actual future front-bumper trajectory from livePolicyFrames over 2.5s
    const [bx0, by0] = computeEgoFrontBumper(ego.x, ego.y, ego.heading, egoLen);
    const startX = bx0 + Math.cos(ego.heading) * 0.05;
    const startY = by0 + Math.sin(ego.heading) * 0.05;

    let rawCount = 0;
    rawX[0] = startX;
    rawY[0] = startY;
    rawS[0] = 0;
    rawCount = 1;

    const policyFrames = store.livePolicyFrames;
    const dt = store.liveDt > 1e-4 ? store.liveDt : 0.1;

    if (policyFrames && policyFrames.length > 1) {
      const startIdx = findFrameIndexAtTime(policyFrames, liveFrame.t, dt);
      const tLimit = liveFrame.t + HORIZON_SEC;
      // Extend search up to 5.0s only when EGO is currently crawling/stopped so curve shape stays accurate
      const tExtended = liveFrame.t + 5.0;

      for (let idx = startIdx + 1; idx < policyFrames.length && rawCount < 90; idx++) {
        const pf = policyFrames[idx];
        const pastHorizon = pf.t > tLimit + 1e-4;
        if (pastHorizon && (rawS[rawCount - 1] >= 3.2 || pf.t > tExtended)) {
          break;
        }
        const fe = findEgoEntity(pf, aMap);
        if (!fe) continue;
        const [fx, fy] = computeEgoFrontBumper(fe.x, fe.y, fe.heading, egoLen);
        const seg = Math.hypot(fx - rawX[rawCount - 1], fy - rawY[rawCount - 1]);
        if (seg < 0.04) continue;

        // Ignore reversing backward jumps so forward ribbon stays cleanly ahead of bumper
        const fwdDot =
          (fx - rawX[rawCount - 1]) * Math.cos(ego.heading) +
          (fy - rawY[rawCount - 1]) * Math.sin(ego.heading);
        if (rawCount === 1 && fwdDot < -0.02) continue;

        const nextS = rawS[rawCount - 1] + seg;
        rawX[rawCount] = fx;
        rawY[rawCount] = fy;
        rawS[rawCount] = nextS;
        rawCount++;
        if (nextS >= MAX_RIBBON_LEN_M + 0.5) break;
      }
    }

    // If EGO is stopped/holding or near end of clip, extend gentle steer-curved projection
    const minProjection =
      ego.state === 'deadlock' || ego.state === 'stopped' ? 3.2 : 4.8;
    if (rawS[rawCount - 1] < minProjection) {
      let curX = rawX[rawCount - 1];
      let curY = rawY[rawCount - 1];
      let curS = rawS[rawCount - 1];
      let curHeading = ego.heading;
      if (rawCount >= 2) {
        curHeading = Math.atan2(
          rawY[rawCount - 1] - rawY[rawCount - 2],
          rawX[rawCount - 1] - rawX[rawCount - 2]
        );
      }
      const curv = THREE.MathUtils.clamp(ego.steer, -0.45, 0.45) * 0.14;
      const step = 0.4;
      while (curS < minProjection && rawCount < 90) {
        curHeading += curv * step;
        curX += Math.cos(curHeading) * step;
        curY += Math.sin(curHeading) * step;
        curS += step;
        rawX[rawCount] = curX;
        rawY[rawCount] = curY;
        rawS[rawCount] = curS;
        rawCount++;
      }
    }

    const maxAvailLen = Math.min(MAX_RIBBON_LEN_M, rawS[rawCount - 1]);
    if (maxAvailLen < MIN_RIBBON_LEN_M || rawCount < 2) {
      if (geometry.drawRange.count !== 0) geometry.setDrawRange(0, 0);
      return;
    }

    // 2. Uniformly resample centerline at ds = 0.25m up to maxAvailLen
    const resampleCenterline = (targetLen: number): number => {
      const clampedLen = Math.max(MIN_RIBBON_LEN_M, Math.min(maxAvailLen, targetLen));
      const steps = Math.max(2, Math.min(MAX_SAMPLES - 1, Math.ceil(clampedLen / SAMPLE_STEP_M)));
      let segIdx = 0;

      for (let k = 0; k <= steps; k++) {
        const sTarget = k === steps ? clampedLen : Math.min(clampedLen, k * SAMPLE_STEP_M);
        while (segIdx + 1 < rawCount - 1 && rawS[segIdx + 1] < sTarget) {
          segIdx++;
        }
        const s0 = rawS[segIdx];
        const s1 = rawS[segIdx + 1];
        const frac = s1 > s0 + 1e-6 ? Math.max(0, Math.min(1, (sTarget - s0) / (s1 - s0))) : 0;
        sampleX[k] = rawX[segIdx] + (rawX[segIdx + 1] - rawX[segIdx]) * frac;
        sampleY[k] = rawY[segIdx] + (rawY[segIdx + 1] - rawY[segIdx]) * frac;
        sampleS[k] = sTarget;
      }

      const count = steps + 1;
      for (let k = 0; k < count; k++) {
        const prev = Math.max(0, k - 1);
        const next = Math.min(count - 1, k + 1);
        const dx = sampleX[next] - sampleX[prev];
        const dy = sampleY[next] - sampleY[prev];
        const len = Math.hypot(dx, dy);
        if (len > 1e-5) {
          sampleTx[k] = dx / len;
          sampleTy[k] = dy / len;
        } else {
          sampleTx[k] = Math.cos(ego.heading);
          sampleTy[k] = Math.sin(ego.heading);
        }
      }
      return count;
    };

    const scanCount = resampleCenterline(maxAvailLen);

    // 3. Anti-clipping corridor scan 6.0m ahead for dynamic vehicles, scooters, and VRUs
    const dims = dimensionsRef.current;
    let nearestAllowedLen = maxAvailLen;
    let wasTruncated = false;

    for (let ei = 0; ei < liveFrame.entities.length; ei++) {
      const ent = liveFrame.entities[ei];
      if (ent.id === ego.id) continue;

      const actor = aMap.get(ent.id);
      const type: EntityType = actor?.type ?? 'sedan';
      if (type === 'ego') continue;

      const isVruOrScooter = SCOOTER_OR_VRU_TYPES.has(type);
      const dim = dims?.entities?.[type];
      const entL = actor?.length ?? dim?.length ?? (isVruOrScooter ? 1.2 : 4.55);
      const entW = actor?.width ?? dim?.width ?? (isVruOrScooter ? 0.72 : 1.85);
      const entBoundR = Math.hypot(entL * 0.5, entW * 0.5);

      // Quick coarse distance rejection from EGO bumper
      if (
        Math.hypot(ent.x - startX, ent.y - startY) >
        SCAN_AHEAD_M + entBoundR + 2.0
      ) {
        continue;
      }

      const clearThresh = isVruOrScooter ? VRU_CLEAR_THRESH_M : CAR_CLEAR_THRESH_M;
      const truncMargin = isVruOrScooter ? VRU_TRUNC_MARGIN_M : CAR_TRUNC_MARGIN_M;
      const latLimit = corridorHalfW + clearThresh;

      // Build 9 OBB test points (center, 4 corners, 4 edge midpoints)
      const hl = entL * 0.5;
      const hw = entW * 0.5;
      const c = Math.cos(ent.heading);
      const s = Math.sin(ent.heading);

      obbPtsX[0] = ent.x;
      obbPtsY[0] = ent.y;
      obbPtsX[1] = ent.x + hl * c - hw * s;
      obbPtsY[1] = ent.y + hl * s + hw * c;
      obbPtsX[2] = ent.x + hl * c + hw * s;
      obbPtsY[2] = ent.y + hl * s - hw * c;
      obbPtsX[3] = ent.x - hl * c + hw * s;
      obbPtsY[3] = ent.y - hl * s - hw * c;
      obbPtsX[4] = ent.x - hl * c - hw * s;
      obbPtsY[4] = ent.y - hl * s + hw * c;
      obbPtsX[5] = ent.x + hl * c;
      obbPtsY[5] = ent.y + hl * s;
      obbPtsX[6] = ent.x - hl * c;
      obbPtsY[6] = ent.y - hl * s;
      obbPtsX[7] = ent.x - hw * s;
      obbPtsY[7] = ent.y + hw * c;
      obbPtsX[8] = ent.x + hw * s;
      obbPtsY[8] = ent.y - hw * c;

      let minObsS = Infinity;

      for (let pi = 0; pi < 9; pi++) {
        const qx = obbPtsX[pi];
        const qy = obbPtsY[pi];

        // Find closest ribbon sample within the 6.0m scan horizon
        let bestDistSq = Infinity;
        let bestS = Infinity;
        let bestLat = Infinity;

        for (let k = 0; k < scanCount; k++) {
          if (sampleS[k] > SCAN_AHEAD_M + SAMPLE_STEP_M) break;
          const dx = qx - sampleX[k];
          const dy = qy - sampleY[k];
          const tx = sampleTx[k];
          const ty = sampleTy[k];
          const along = dx * tx + dy * ty;
          const lat = Math.abs(-dx * ty + dy * tx);

          if (along < -SAMPLE_STEP_M || along > SAMPLE_STEP_M) continue;
          const obsS = sampleS[k] + along;
          if (obsS < -0.15 || obsS > SCAN_AHEAD_M) continue;

          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestS = Math.max(0, obsS);
            bestLat = lat;
          }
        }

        if (bestLat < latLimit && bestS < minObsS) {
          minObsS = bestS;
        }
      }

      if (minObsS <= SCAN_AHEAD_M) {
        const candidateLen = Math.max(MIN_RIBBON_LEN_M, minObsS - truncMargin);
        if (candidateLen < nearestAllowedLen) {
          nearestAllowedLen = candidateLen;
          wasTruncated = true;
        }
      }
    }

    // 4. Rebuild resampled ribbon up to truncated length (min 0.3m ahead of bumper)
    const finalLen = Math.max(MIN_RIBBON_LEN_M, nearestAllowedLen);
    const finalCount = resampleCenterline(finalLen);

    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const coordAttr = geometry.getAttribute('aRibbonCoord') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const coordArr = coordAttr.array as Float32Array;

    const activeRoad = roadGeometryRef.current;
    for (let k = 0; k < finalCount; k++) {
      const cx = sampleX[k];
      const cy = sampleY[k];
      const nx = -sampleTy[k] * corridorHalfW;
      const ny = sampleTx[k] * corridorHalfW;

      const lx = cx + nx;
      const ly = cy + ny;
      const rx = cx - nx;
      const ry = cy - ny;
      const leftP = physToThree(lx, ly, RIBBON_Y + getRoadElevationPhys(lx, ly, activeRoad));
      const rightP = physToThree(rx, ry, RIBBON_Y + getRoadElevationPhys(rx, ry, activeRoad));

      const pOff = k * 6;
      posArr[pOff] = leftP[0];
      posArr[pOff + 1] = leftP[1];
      posArr[pOff + 2] = leftP[2];
      posArr[pOff + 3] = rightP[0];
      posArr[pOff + 4] = rightP[1];
      posArr[pOff + 5] = rightP[2];

      const cOff = k * 4;
      const sVal = sampleS[k];
      coordArr[cOff] = sVal;
      coordArr[cOff + 1] = 0.0;
      coordArr[cOff + 2] = sVal;
      coordArr[cOff + 3] = 1.0;
    }

    geometry.setDrawRange(0, (finalCount - 1) * 6);
    posAttr.needsUpdate = true;
    coordAttr.needsUpdate = true;

    // 5. State-driven color & opacity with smooth damping
    // Truncation before an approaching scooter/vehicle/pedestrian smoothly shifts to amber (#F2A33C);
    // muted coral (#D6685E) is reserved for true deadlock or emergency hard-braking.
    const snapEgo = store.telemetrySnapshot?.ego;
    const isHardBrake = snapEgo !== undefined && snapEgo.accelMps2 <= -2.5;
    const isDeadlock =
      ego.state === 'deadlock' || snapEgo?.statusKey === 'deadlock';
    const isHoldOrDeadlock = isDeadlock || (!wasTruncated && isHardBrake);
    const isYieldOrTrunc =
      wasTruncated ||
      ego.state === 'yielding' ||
      ego.state === 'stopped' ||
      ego.state === 'reversing' ||
      snapEgo?.statusKey === 'yield' ||
      snapEgo?.statusKey === 'hold';

    const targetColor = isHoldOrDeadlock
      ? colorHold
      : isYieldOrTrunc
        ? colorYield
        : colorProceed;
    const targetRail = isHoldOrDeadlock
      ? colorHoldRail
      : isYieldOrTrunc
        ? colorYieldRail
        : colorProceedRail;
    const targetOpacity = isHoldOrDeadlock
      ? 0.48
      : isYieldOrTrunc
        ? 0.46
        : theme === 'dark'
          ? 0.44
          : 0.38;

    const blend = 1 - Math.exp(-Math.min(delta, 0.1) * 10.0);
    currentColorRef.current.lerp(targetColor, blend);
    currentRailRef.current.lerp(targetRail, blend);
    currentOpacityRef.current += (targetOpacity - currentOpacityRef.current) * blend;

    material.uniforms.uColor.value.copy(currentColorRef.current);
    material.uniforms.uRailColor.value.copy(currentRailRef.current);
    material.uniforms.uOpacity.value = currentOpacityRef.current * egoVis;
    material.uniforms.uTotalLen.value = finalLen;
  });

  return (
    <mesh
      name="ego-path-ribbon"
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={3}
    />
  );
}
