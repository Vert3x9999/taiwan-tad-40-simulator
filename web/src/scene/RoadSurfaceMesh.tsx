import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type {
  ClimateProfile,
  CrosswalkSpec,
  Point2D,
  RoadGeometry,
  RoadMarking,
  ThemeMode,
} from '../types/tad';
import {
  applySlopeElevationToGeometry,
  getRoadElevation,
  getRoadElevationPhys,
  hasRoadSlopeGrade,
  physToThree,
} from './coords';
import {
  computeZebraStripeOffsets,
  deduplicateRoadMarkings,
  TAIWAN_MARKING_Z_LAYERS,
  TAIWAN_ROAD_MARKING_SPECS,
} from './TaiwanRoadMarkingLibrary';
import { type ScenePalette } from './themePalette';
import { getRoadWeatherSurface } from './WeatherClimateRig';

export interface RoadSurfaceMeshProps {
  roadGeometry: RoadGeometry;
  palette: ScenePalette;
  climate: ClimateProfile;
  theme: ThemeMode;
  lowPower?: boolean;
}

/** Cached procedural Canvas micro-grain asphalt textures (generated once, ZERO external fetches) */
interface AsphaltTextureSet {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedAsphaltTextures: AsphaltTextureSet | null = null;

function hash2DPeriodic(x: number, y: number, period: number, seed: number): number {
  const xi = ((x % period) + period) % period;
  const yi = ((y % period) + period) % period;
  let h = (xi * 374761393 + yi * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoisePeriodic(
  u: number,
  v: number,
  period: number,
  seed: number
): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2DPeriodic(x0, y0, period, seed);
  const n10 = hash2DPeriodic(x0 + 1, y0, period, seed);
  const n01 = hash2DPeriodic(x0, y0 + 1, period, seed);
  const n11 = hash2DPeriodic(x0 + 1, y0 + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function getAsphaltMicroTextures(): AsphaltTextureSet | null {
  if (typeof document === 'undefined') return null;
  if (cachedAsphaltTextures) return cachedAsphaltTextures;

  // Compute crisp 512px periodic aggregate base + upscale with fine mineral grain to 2048x2048
  // with Anisotropy=16 & trilinear Mipmaps (eliminates road-surface aliasing in FSD chase cam!)
  const baseSize = 512;
  const outSize = 2048;
  const heightField = new Float32Array(baseSize * baseSize);

  for (let y = 0; y < baseSize; y++) {
    const v = y / baseSize;
    for (let x = 0; x < baseSize; x++) {
      const u = x / baseSize;
      const coarse = valueNoisePeriodic(u, v, 16, 11) * 0.28;
      const medium = valueNoisePeriodic(u, v, 48, 29) * 0.38;
      const fine = valueNoisePeriodic(u, v, 128, 53) * 0.28;
      const grit = hash2DPeriodic(x, y, baseSize, 97) * 0.06;
      heightField[y * baseSize + x] = coarse + medium + fine + grit;
    }
  }

  const baseNormalCanvas = document.createElement('canvas');
  baseNormalCanvas.width = baseSize;
  baseNormalCanvas.height = baseSize;
  const bnCtx = baseNormalCanvas.getContext('2d');
  if (!bnCtx) return null;
  const nImg = bnCtx.createImageData(baseSize, baseSize);
  const nData = nImg.data;
  const strength = 1.5;

  const sampleH = (px: number, py: number) => {
    const wx = (px + baseSize) & (baseSize - 1);
    const wy = (py + baseSize) & (baseSize - 1);
    return heightField[wy * baseSize + wx];
  };

  for (let y = 0; y < baseSize; y++) {
    for (let x = 0; x < baseSize; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * baseSize + x) * 4;
      nData[idx + 0] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  bnCtx.putImageData(nImg, 0, 0);

  // Tile 4x4 into 2048x2048 high-res normal canvas with subtle macro variation
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = outSize;
  normalCanvas.height = outSize;
  const nCtx = normalCanvas.getContext('2d');
  if (!nCtx) return null;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      nCtx.drawImage(baseNormalCanvas, tx * baseSize, ty * baseSize);
    }
  }

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(0.08, 0.08); // ~12.5m macro tile with crisp 6mm texel grain
  normalMap.anisotropy = 16;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.needsUpdate = true;

  // 2. Paired 2048x2048 micro-roughness map (subtle wheel-track polish + aggregate speckle)
  const baseRoughCanvas = document.createElement('canvas');
  baseRoughCanvas.width = baseSize;
  baseRoughCanvas.height = baseSize;
  const brCtx = baseRoughCanvas.getContext('2d');
  if (!brCtx) return null;
  const rImg = brCtx.createImageData(baseSize, baseSize);
  const rData = rImg.data;

  for (let y = 0; y < baseSize; y++) {
    const v = y / baseSize;
    for (let x = 0; x < baseSize; x++) {
      const u = x / baseSize;
      const h = heightField[y * baseSize + x];
      const patch = valueNoisePeriodic(u, v, 8, 131);
      const val = THREE.MathUtils.clamp(0.70 + h * 0.22 + patch * 0.10, 0.66, 1.0);
      const byte = Math.round(val * 255);
      const idx = (y * baseSize + x) * 4;
      rData[idx + 0] = byte;
      rData[idx + 1] = byte;
      rData[idx + 2] = byte;
      rData[idx + 3] = 255;
    }
  }
  brCtx.putImageData(rImg, 0, 0);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = outSize;
  roughCanvas.height = outSize;
  const rCtx = roughCanvas.getContext('2d');
  if (!rCtx) return null;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      rCtx.drawImage(baseRoughCanvas, tx * baseSize, ty * baseSize);
    }
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(0.08, 0.08);
  roughnessMap.anisotropy = 16;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.needsUpdate = true;

  cachedAsphaltTextures = { normalMap, roughnessMap };
  return cachedAsphaltTextures;
}

/** Cached procedural Taiwan slotted roadside storm drain grate texture */
let cachedDrainGrateTex: THREE.CanvasTexture | null = null;

function getStormDrainGrateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedDrainGrateTex) return cachedDrainGrateTex;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Dark cast-iron surround frame
  ctx.fillStyle = '#3A3E48';
  ctx.fillRect(0, 0, 128, 128);

  // Subtle recessed inner bevel
  ctx.strokeStyle = '#555A66';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 120);

  // Deep shadow slots typical of Taiwan roadside steel drainage grates
  ctx.fillStyle = '#111318';
  const slotCount = 7;
  const marginX = 12;
  const slotGap = 5;
  const usableW = 128 - marginX * 2;
  const slotW = (usableW - slotGap * (slotCount - 1)) / slotCount;
  for (let i = 0; i < slotCount; i++) {
    const sx = marginX + i * (slotW + slotGap);
    ctx.fillRect(sx, 14, slotW, 44);
    ctx.fillRect(sx, 70, slotW, 44);
  }

  // Center structural rib
  ctx.fillStyle = '#484D58';
  ctx.fillRect(10, 58, 108, 12);

  cachedDrainGrateTex = new THREE.CanvasTexture(canvas);
  cachedDrainGrateTex.anisotropy = 4;
  cachedDrainGrateTex.colorSpace = THREE.SRGBColorSpace;
  cachedDrainGrateTex.needsUpdate = true;
  return cachedDrainGrateTex;
}

/** Remove consecutive duplicate points and trailing closing duplicate */
function cleanRing(pts: Point2D[]): Point2D[] {
  if (!pts || pts.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
      out.push(p);
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
      out.pop();
    }
  }
  return out.length >= 3 ? out : [];
}

/** Signed area of 2D polygon ring (>0 for CCW, <0 for CW) */
function signedRingArea(ring: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

function buildShape(outer: Point2D[], holes?: Point2D[][]): THREE.Shape | null {
  const ring = cleanRing(outer);
  if (ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0], ring[i][1]);
  }
  shape.closePath();

  if (holes && holes.length > 0) {
    for (const rawHole of holes) {
      const holeRing = cleanRing(rawHole);
      if (holeRing.length < 3) continue;
      const holePath = new THREE.Path();
      holePath.moveTo(holeRing[0][0], holeRing[0][1]);
      for (let i = 1; i < holeRing.length; i++) {
        holePath.lineTo(holeRing[i][0], holeRing[i][1]);
      }
      holePath.closePath();
      shape.holes.push(holePath);
    }
  }
  return shape;
}

/**
 * Build true chamfered 3D concrete curbs along road perimeter rings & roundabout holes.
 * Offsets cleanly outward from the drivable asphalt so tires never clip the curb.
 * Cross-section (road-facing -> outer back):
 *   (d=0.00, y=0.00) -> (d=0.06, y=0.115) [45° chamfer] -> (d=0.22, y=0.115) [top] -> (d=0.24, y=0.00) [back]
 */
function buildChamferedCurbGeometry(
  outerPoly: Point2D[],
  holes?: Point2D[][]
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const indices: number[] = [];

  // Profile stations: [outwardOffsetM, heightM]
  const profile: [number, number][] = [
    [0.0, 0.0],
    [0.055, 0.115],
    [0.21, 0.115],
    [0.23, 0.0],
  ];

  const appendRingCurb = (rawPts: Point2D[], isHole: boolean) => {
    const ring = cleanRing(rawPts);
    if (ring.length < 3) return;
    const area = signedRingArea(ring);
    // For CCW outer ring (area > 0), right-hand edge normal (dy, -dx) points outward.
    // For holes, outward from drivable asphalt means inward into the hole -> flip sign.
    const outwardSign = (area >= 0 ? 1 : -1) * (isHole ? -1 : 1);

    const n = ring.length;
    const miterOffsets: [number, number][] = [];

    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n];
      const curr = ring[i];
      const next = ring[(i + 1) % n];

      const e1x = curr[0] - prev[0];
      const e1y = curr[1] - prev[1];
      const l1 = Math.hypot(e1x, e1y) || 1;
      const n1x = (e1y / l1) * outwardSign;
      const n1y = (-e1x / l1) * outwardSign;

      const e2x = next[0] - curr[0];
      const e2y = next[1] - curr[1];
      const l2 = Math.hypot(e2x, e2y) || 1;
      const n2x = (e2y / l2) * outwardSign;
      const n2y = (-e2x / l2) * outwardSign;

      let mx = n1x + n2x;
      let my = n1y + n2y;
      const mLen = Math.hypot(mx, my);
      if (mLen < 1e-3) {
        mx = n2x;
        my = n2y;
      } else {
        mx /= mLen;
        my /= mLen;
        // Clamp miter length on acute corners to prevent spikes
        const dot = Math.max(0.45, mx * n2x + my * n2y);
        const miterScale = Math.min(1.6, 1 / dot);
        mx *= miterScale;
        my *= miterScale;
      }
      miterOffsets.push([mx, my]);
    }

    const pushSegmentQuad = (
      a0: [number, number, number],
      a1: [number, number, number],
      b0: [number, number, number],
      b1: [number, number, number]
    ) => {
      const base = positions.length / 3;
      positions.push(
        a0[0], a0[1], a0[2],
        a1[0], a1[1], a1[2],
        b0[0], b0[1], b0[2],
        b1[0], b1[1], b1[2]
      );
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    };

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const pA = ring[i];
      const pB = ring[j];
      if (Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) < 0.05) continue;

      const mA = miterOffsets[i];
      const mB = miterOffsets[j];

      for (let k = 0; k < profile.length - 1; k++) {
        const [d0, h0] = profile[k];
        const [d1, h1] = profile[k + 1];

        const a0 = physToThree(pA[0] + mA[0] * d0, pA[1] + mA[1] * d0, h0);
        const a1 = physToThree(pA[0] + mA[0] * d1, pA[1] + mA[1] * d1, h1);
        const b0 = physToThree(pB[0] + mB[0] * d0, pB[1] + mB[1] * d0, h0);
        const b1 = physToThree(pB[0] + mB[0] * d1, pB[1] + mB[1] * d1, h1);

        if (outwardSign > 0) {
          pushSegmentQuad(a0, a1, b0, b1);
        } else {
          pushSegmentQuad(b0, b1, a0, a1);
        }
      }
    }
  };

  appendRingCurb(outerPoly, false);
  if (holes) {
    for (const h of holes) {
      appendRingCurb(h, true);
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Build a flat ribbon BufferGeometry along 2D polylines using authoritative physToThree */
function buildPolylineRibbonGeometry(
  polylines: Point2D[][],
  width: number,
  elevation: number,
  dashed?: { dashLen: number; gapLen: number }
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const halfW = width * 0.5;

  const pushQuad = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;

    const p0 = physToThree(ax + nx, ay + ny, elevation);
    const p1 = physToThree(ax - nx, ay - ny, elevation);
    const p2 = physToThree(bx + nx, by + ny, elevation);
    const p3 = physToThree(bx - nx, by - ny, elevation);

    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2]
    );
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  };

  for (const pts of polylines) {
    if (!pts || pts.length < 2) continue;
    if (!dashed) {
      for (let i = 0; i < pts.length - 1; i++) {
        pushQuad(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      }
    } else {
      const { dashLen, gapLen } = dashed;
      const period = dashLen + gapLen;
      const EPS = 1e-5;
      let distAcc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0];
        const ay = pts[i][1];
        const bx = pts[i + 1][0];
        const by = pts[i + 1][1];
        const segLen = Math.hypot(bx - ax, by - ay);
        if (segLen < 1e-4) continue;
        const ux = (bx - ax) / segLen;
        const uy = (by - ay) / segLen;
        let localPos = 0;
        let guard = 0;
        while (localPos < segLen - EPS && ++guard < 4096) {
          const cyclePos = distAcc % period;
          const remaining = segLen - localPos;
          if (cyclePos < dashLen - EPS) {
            const rawStep = Math.min(dashLen - cyclePos, remaining);
            const step = Math.min(remaining, Math.max(rawStep, 1e-4));
            if (step > 0.05) {
              pushQuad(
                ax + ux * localPos,
                ay + uy * localPos,
                ax + ux * (localPos + step),
                ay + uy * (localPos + step)
              );
            }
            localPos += step;
            distAcc += step;
          } else {
            const gapRem = period - cyclePos;
            const rawStep = gapRem < EPS ? period : gapRem;
            const step = Math.min(remaining, Math.max(rawStep, 1e-4));
            localPos += step;
            distAcc += step;
          }
        }
      }
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

/** Instanced subtle Taiwan roadside cast-iron storm drain grates tucked along curb edges */
function RoadsideDrainGratesInstanced({
  roadGeometry,
  outerPoly,
  theme,
  roughness,
}: {
  roadGeometry: RoadGeometry;
  outerPoly: Point2D[];
  theme: ThemeMode;
  roughness: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const grateTex = useMemo(() => getStormDrainGrateTexture(), []);

  const placements = useMemo(() => {
    const ring = cleanRing(outerPoly);
    if (ring.length < 3) return [];
    const area = signedRingArea(ring);
    // Inward normal points toward the road surface so grate sits cleanly in the gutter beside the curb
    const inwardSign = area >= 0 ? -1 : 1;
    const out: { x: number; y: number; heading: number }[] = [];

    for (let i = 0; i < ring.length && out.length < 28; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen < 5.0) continue;

      const ux = dx / segLen;
      const uy = dy / segLen;
      const inX = (dy / segLen) * inwardSign;
      const inY = (-dx / segLen) * inwardSign;
      const heading = Math.atan2(dy, dx);

      const spacing = 12.5;
      const count = Math.min(4, Math.floor((segLen - 3.0) / spacing) + 1);
      for (let k = 0; k < count && out.length < 28; k++) {
        const dist = ((k + 0.5) / count) * segLen;
        if (dist < 1.8 || dist > segLen - 1.8) continue;
        out.push({
          x: a[0] + ux * dist + inX * 0.24,
          y: a[1] + uy * dist + inY * 0.24,
          heading,
        });
      }
    }
    return out;
  }, [outerPoly]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || placements.length === 0) return;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3(0.56, 0.34, 1);

    placements.forEach((g, idx) => {
      const slopeZ = getRoadElevationPhys(g.x, g.y, roadGeometry);
      const [px, py, pz] = physToThree(g.x, g.y, slopeZ + 0.0045);
      pos.set(px, py, pz);
      euler.set(-Math.PI / 2, g.heading, 0, 'YXZ');
      quat.setFromEuler(euler);
      m.compose(pos, quat, scl);
      mesh.setMatrixAt(idx, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [placements, roadGeometry]);

  if (placements.length === 0) return null;

  return (
    <instancedMesh
      key={placements.length}
      ref={meshRef}
      args={[undefined, undefined, placements.length]}
      receiveShadow
      name="roadside-storm-drains"
    >
      <planeGeometry args={[1, 1]} />
      <meshStandardMaterial
        map={grateTex ?? undefined}
        color={theme === 'dark' ? '#9BA2B0' : '#7C8088'}
        roughness={Math.max(0.38, roughness * 0.72)}
        metalness={0.35}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </instancedMesh>
  );
}

function CrosswalkMesh({
  spec,
  palette,
  roughness,
}: {
  spec: CrosswalkSpec;
  palette: ScenePalette;
  roughness: number;
}) {
  // Art. 185 Taiwan zebra crosswalk standard via TaiwanRoadMarkingLibrary: stripe 0.40m, gap 0.40-0.80m uniform, depth 3.80m
  const cwDepth = Math.max(
    TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.defaultLengthM,
    spec.length || TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.defaultLengthM
  );
  const stripeW = Math.max(
    TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.stripeWidthM,
    spec.stripe_width || TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.stripeWidthM
  );
  const stripeGap = spec.stripe_gap || TAIWAN_ROAD_MARKING_SPECS.ZEBRA_CROSSWALK.defaultGapM;

  const offsets = useMemo(
    () => computeZebraStripeOffsets(spec.width, stripeW, stripeGap),
    [spec.width, stripeW, stripeGap]
  );

  const pos = physToThree(spec.x, spec.y, TAIWAN_MARKING_Z_LAYERS.greenCrosswalkBacking);
  const thermoRough = Math.max(0.22, roughness * 0.52);

  return (
    <group position={pos} rotation={[0, spec.heading, 0]}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        renderOrder={TAIWAN_MARKING_Z_LAYERS.renderOrder.greenCrosswalkBacking}
        receiveShadow
      >
        <planeGeometry args={[cwDepth + 0.25, spec.width + 0.2]} />
        <meshStandardMaterial
          color={palette.crosswalkBand}
          roughness={Math.max(0.28, roughness)}
          metalness={0.02}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      {/* Thermoplastic zebra stripes strictly above backing (renderOrder=3 prevents alpha-sort washout) */}
      {offsets.map((zOff, idx) => (
        <mesh
          key={idx}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, TAIWAN_MARKING_Z_LAYERS.zebraStripes - TAIWAN_MARKING_Z_LAYERS.greenCrosswalkBacking, zOff]}
          renderOrder={TAIWAN_MARKING_Z_LAYERS.renderOrder.zebraStripes}
          receiveShadow
        >
          <planeGeometry args={[cwDepth, stripeW]} />
          <meshStandardMaterial
            color={palette.crosswalkStripe}
            roughness={thermoRough}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-3}
            polygonOffsetUnits={-3}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Fast 2D point-in-polygon check for keeping puddles strictly inside road / bridge deck. */
function pointInPoly2D(x: number, y: number, ring?: Point2D[]): boolean {
  if (!ring || ring.length < 3) return true;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Subtle reflective wet puddle patches visible during heavy_downpour */
function WetPuddlePatches({
  roadGeometry,
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const puddles = useMemo(() => {
    const lanes = roadGeometry.lanes ?? [];
    const ring = roadGeometry.drivable_polygon;
    const isBridge =
      String(roadGeometry.metadata?.blueprint_id ?? '').toLowerCase() === 'river_bridge_liling';
    const list: { x: number; y: number; rx: number; rz: number; rot: number }[] = [];
    for (let i = 0; i < lanes.length && list.length < 10; i++) {
      const pts = lanes[i].centerline;
      if (!pts || pts.length < 2) continue;
      const mid = pts[Math.floor(pts.length * 0.5)];
      const q1 = pts[Math.floor(pts.length * 0.28)];
      const q3 = pts[Math.floor(pts.length * 0.72)];
      for (const [idx, p] of [q1, mid, q3].entries()) {
        if (list.length >= 10) break;
        const seed = Math.abs(Math.sin(p[0] * 1.7 + p[1] * 2.9 + idx));
        const px = p[0] + (seed - 0.5) * 0.9;
        const py = p[1] + ((seed * 3.7) % 1 - 0.5) * (isBridge ? 0.35 : 0.75);
        const rx = isBridge ? 1.15 + seed * 0.9 : 1.45 + seed * 1.65;
        const rz = isBridge ? 0.45 + seed * 0.35 : 0.65 + seed * 0.75;
        const margin = Math.max(rz + 0.35, 0.95);
        if (
          pointInPoly2D(px, py, ring) &&
          pointInPoly2D(px, py + margin, ring) &&
          pointInPoly2D(px, py - margin, ring) &&
          pointInPoly2D(px + 0.8, py, ring) &&
          pointInPoly2D(px - 0.8, py, ring)
        ) {
          list.push({
            x: px,
            y: py,
            rx,
            rz,
            rot: isBridge ? (seed - 0.5) * 0.25 : seed * Math.PI,
          });
        }
      }
    }
    return list;
  }, [roadGeometry.lanes, roadGeometry.drivable_polygon, roadGeometry.metadata]);

  const puddleTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(255,255,255,0.65)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.28)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => puddleTex?.dispose(), [puddleTex]);

  return (
    <group name="wet-puddles">
      {puddles.map((p, idx) => {
        const [px, py, pz] = physToThree(p.x, p.y, 0.005);
        return (
          <mesh
            key={idx}
            position={[px, py, pz]}
            rotation={[-Math.PI / 2, 0, p.rot]}
          >
            <planeGeometry args={[p.rx * 2, p.rz * 2]} />
            <meshPhysicalMaterial
              color={theme === 'dark' ? '#1E273B' : '#9AA9BE'}
              alphaMap={puddleTex ?? undefined}
              transparent
              opacity={theme === 'dark' ? 0.55 : 0.44}
              roughness={0.05}
              metalness={0.35}
              clearcoat={0.95}
              clearcoatRoughness={0.06}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export function RoadSurfaceMesh({
  roadGeometry,
  palette,
  climate,
  theme,
  lowPower = false,
}: RoadSurfaceMeshProps) {
  const { bounds } = roadGeometry;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX, 20);
  const spanY = Math.max(bounds.maxY - bounds.minY, 20);
  const plinthW = spanX + 16;
  const plinthD = spanY + 14;

  const surface = useMemo(
    () => getRoadWeatherSurface(climate.weather, theme),
    [climate.weather, theme]
  );

  const asphaltTextures = useMemo(() => getAsphaltMicroTextures(), []);

  // Modulate micro-grain normal relief: damp wet rain normal amplitude strongly so wet clearcoat NEVER produces salt-and-pepper curb speckle!
  const asphaltNormalScale = useMemo(() => {
    const amp = surface.hasPuddles
      ? 0.04
      : surface.wetBlend > 0.3
        ? 0.09
        : theme === 'dark'
          ? 0.24
          : 0.2;
    return new THREE.Vector2(amp, amp);
  }, [surface.hasPuddles, surface.wetBlend, theme]);

  const asphaltColor = useMemo(() => {
    const dry = new THREE.Color(palette.asphalt);
    const wet = new THREE.Color(palette.asphaltWet);
    dry.lerp(wet, surface.wetBlend);
    return `#${dry.getHexString()}`;
  }, [palette.asphalt, palette.asphaltWet, surface.wetBlend]);

  // 5m monochrome architectural drafting cross-ticks
  const draftingTicksGeom = useMemo(() => {
    const pos: number[] = [];
    const minX = Math.floor((cx - plinthW * 0.48) / 5) * 5;
    const maxX = Math.ceil((cx + plinthW * 0.48) / 5) * 5;
    const minY = Math.floor((cy - plinthD * 0.48) / 5) * 5;
    const maxY = Math.ceil((cy + plinthD * 0.48) / 5) * 5;
    const halfTick = 0.22;
    const elev = -0.004;

    for (let x = minX; x <= maxX; x += 5) {
      for (let y = minY; y <= maxY; y += 5) {
        const a = physToThree(x - halfTick, y, elev);
        const b = physToThree(x + halfTick, y, elev);
        const c = physToThree(x, y - halfTick, elev);
        const d = physToThree(x, y + halfTick, elev);
        pos.push(...a, ...b, ...c, ...d);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [cx, cy, plinthW, plinthD]);

  const plinthBorderGeom = useMemo(() => {
    const hw = plinthW * 0.5;
    const hd = plinthD * 0.5;
    const y = -0.003;
    const c0 = physToThree(cx - hw, cy - hd, y);
    const c1 = physToThree(cx + hw, cy - hd, y);
    const c2 = physToThree(cx + hw, cy + hd, y);
    const c3 = physToThree(cx - hw, cy + hd, y);
    const pos = [...c0, ...c1, ...c1, ...c2, ...c2, ...c3, ...c3, ...c0];
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geom;
  }, [cx, cy, plinthW, plinthD]);

  // 1. Drivable road polygon (with roundabout drivable_holes punched out & continuous slope elevation applied on S16!)
  const drivableGeom = useMemo(() => {
    const shape = buildShape(roadGeometry.drivable_polygon, roadGeometry.drivable_holes);
    if (!shape) return null;
    const geom = new THREE.ShapeGeometry(shape, 16);
    geom.rotateX(-Math.PI / 2);
    return applySlopeElevationToGeometry(geom, roadGeometry);
  }, [roadGeometry]);

  // 2. Chamfered 3D concrete curbs along drivable perimeter & roundabout islands (continuously sloped on S16)
  const chamferedCurbGeom = useMemo(
    () =>
      applySlopeElevationToGeometry(
        buildChamferedCurbGeometry(
          roadGeometry.drivable_polygon,
          roadGeometry.drivable_holes
        ),
        roadGeometry
      ),
    [roadGeometry]
  );

  // 3. Pedestrian walkable raised sidewalk blocks (continuously sloped on S16)
  const sidewalkGeoms = useMemo(() => {
    if (!roadGeometry.pedestrian_walkable) return [];
    const list: THREE.BufferGeometry[] = [];
    for (const poly of roadGeometry.pedestrian_walkable) {
      const shape = buildShape(poly);
      if (!shape) continue;
      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
        curveSegments: 8,
      });
      geom.rotateX(-Math.PI / 2);
      applySlopeElevationToGeometry(geom, roadGeometry);
      list.push(geom);
    }
    return list;
  }, [roadGeometry]);

  // 4. Base thermoplastic road markings via TaiwanRoadMarkingLibrary (deduplicated, statutory widths & Z-layers)
  const markingGeoms = useMemo(() => {
    const grouped: Record<RoadMarking['kind'], Point2D[][]> = {
      solid: [],
      double_yellow: [],
      dashed: [],
      stop_line: [],
      road_edge: [],
      curb: [],
      red_line: [],
      gore_hatch: [],
    };
    const doubleYellow: Point2D[][] = [];

    const hasOpposingLanes = (() => {
      const lanes = roadGeometry.lanes ?? [];
      for (let i = 0; i < lanes.length; i++) {
        const a = lanes[i].centerline;
        if (!a || a.length < 2) continue;
        const dax = a[a.length - 1][0] - a[0][0];
        const day = a[a.length - 1][1] - a[0][1];
        const la = Math.hypot(dax, day) || 1;
        for (let j = i + 1; j < lanes.length; j++) {
          const b = lanes[j].centerline;
          if (!b || b.length < 2) continue;
          const dbx = b[b.length - 1][0] - b[0][0];
          const dby = b[b.length - 1][1] - b[0][1];
          const lb = Math.hypot(dbx, dby) || 1;
          if ((dax * dbx + day * dby) / (la * lb) < -0.75) return true;
        }
      }
      return false;
    })();

    const isNearCenterAxis = (pts: Point2D[]): boolean => {
      if (!hasOpposingLanes || pts.length < 2) return false;
      const mid = pts[Math.floor(pts.length * 0.5)];
      const dx = pts[pts.length - 1][0] - pts[0][0];
      const dy = pts[pts.length - 1][1] - pts[0][1];
      const len = Math.hypot(dx, dy);
      if (len < 6.0) return false;
      // Horizontal centerline near y=0 or vertical centerline near x=0
      const horizCenter = Math.abs(dy) < 0.8 && Math.abs(mid[1]) < 0.35;
      const vertCenter = Math.abs(dx) < 0.8 && Math.abs(mid[0]) < 0.35;
      return horizCenter || vertCenter;
    };

    const offsetPoly = (pts: Point2D[], shift: number): Point2D[] =>
      pts.map((pt, idx) => {
        const a = pts[Math.max(0, idx - 1)];
        const b = pts[Math.min(pts.length - 1, idx + 1)];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        return [pt[0] + (-dy / l) * shift, pt[1] + (dx / l) * shift];
      });

    const dedupedMarkings = deduplicateRoadMarkings(roadGeometry.markings);
    for (const m of dedupedMarkings) {
      if (!m.points || m.points.length < 2) continue;
      if (m.kind === 'double_yellow' || (m.kind === 'solid' && isNearCenterAxis(m.points))) {
        // Art. 181 Taiwan double-yellow solid line: 0.10m line width, 0.10m gap -> +-0.10m center offset
        const halfSep =
          (TAIWAN_ROAD_MARKING_SPECS.YELLOW_CENTER_LINE.widthM +
            TAIWAN_ROAD_MARKING_SPECS.YELLOW_CENTER_LINE.doubleGapM) *
          0.5;
        doubleYellow.push(offsetPoly(m.points, -halfSep), offsetPoly(m.points, halfSep));
      } else if (grouped[m.kind]) {
        grouped[m.kind].push(m.points);
      }
    }

    return {
      solid: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(
          grouped.solid,
          TAIWAN_ROAD_MARKING_SPECS.WHITE_LANE_LINE.widthM,
          TAIWAN_MARKING_Z_LAYERS.laneLine
        ),
        roadGeometry
      ),
      double_yellow: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(
          doubleYellow,
          TAIWAN_ROAD_MARKING_SPECS.YELLOW_CENTER_LINE.widthM,
          TAIWAN_MARKING_Z_LAYERS.centerLine
        ),
        roadGeometry
      ),
      dashed: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(
          grouped.dashed,
          TAIWAN_ROAD_MARKING_SPECS.WHITE_LANE_LINE.widthM,
          TAIWAN_MARKING_Z_LAYERS.laneLine,
          {
            dashLen: TAIWAN_ROAD_MARKING_SPECS.WHITE_LANE_LINE.dashM,
            gapLen: TAIWAN_ROAD_MARKING_SPECS.WHITE_LANE_LINE.gapM,
          }
        ),
        roadGeometry
      ),
      stop_line: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(
          grouped.stop_line,
          TAIWAN_ROAD_MARKING_SPECS.STOP_LINE.defaultWidthM,
          TAIWAN_MARKING_Z_LAYERS.stopLine
        ),
        roadGeometry
      ),
      road_edge: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(
          grouped.road_edge,
          TAIWAN_ROAD_MARKING_SPECS.ROAD_EDGE_LINE.widthM,
          TAIWAN_MARKING_Z_LAYERS.roadEdge
        ),
        roadGeometry
      ),
      curb: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(grouped.curb, 0.15, TAIWAN_MARKING_Z_LAYERS.curbLine),
        roadGeometry
      ),
      red_line: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(grouped.red_line, 0.06, 0.0062, {
          dashLen: 0.8,
          gapLen: 0.6,
        }),
        roadGeometry
      ),
      gore_hatch: applySlopeElevationToGeometry(
        buildPolylineRibbonGeometry(grouped.gore_hatch, 0.15, 0.0064),
        roadGeometry
      ),
    };
  }, [roadGeometry]);

  useEffect(() => () => drivableGeom?.dispose(), [drivableGeom]);
  useEffect(() => () => chamferedCurbGeom?.dispose(), [chamferedCurbGeom]);
  useEffect(() => () => sidewalkGeoms.forEach((g) => g.dispose()), [sidewalkGeoms]);
  useEffect(() => () => Object.values(markingGeoms).forEach((g) => g?.dispose()), [markingGeoms]);
  useEffect(() => () => draftingTicksGeom.dispose(), [draftingTicksGeom]);
  useEffect(() => () => plinthBorderGeom.dispose(), [plinthBorderGeom]);

  const groundPos = physToThree(cx, cy, -0.06);
  const plinthPos = physToThree(cx, cy, -0.032);
  const thermoplasticRoughness = Math.max(0.22, surface.roughness * 0.54);
  const blueprintId = String(roadGeometry.metadata?.blueprint_id ?? '');
  const isSpiral3D = blueprintId === 'spiral_parking_ramp_3d';
  const isRiverBridge = blueprintId === 'river_bridge_liling';
  const isSlopedHill = hasRoadSlopeGrade(roadGeometry);
  const slopeGradePct = Number(roadGeometry.metadata?.grade_pct ?? 8.0);
  const slopeGradeRad = Math.atan(slopeGradePct / 100.0);
  const slopeOriginX = Number(roadGeometry.metadata?.slope_origin_x ?? bounds.minX);
  const slopeCenterElev = getRoadElevation(cx, -cy, roadGeometry);
  const hasExplicitDrainNoise = (roadGeometry.visual_noise ?? []).some(
    (v) => v.kind === 'drain_manhole'
  );
  // Skip rendering a redundant white CrosswalkMesh underneath a green_crosswalk_refuge at the same position (zero seam/double-draw!)
  const greenCwList = useMemo(
    () => (roadGeometry.tw_markings ?? []).filter((m) => m.kind === 'green_crosswalk_refuge'),
    [roadGeometry.tw_markings]
  );
  const visibleCrosswalks = useMemo(
    () =>
      (roadGeometry.crosswalks ?? []).filter(
        (cw) =>
          !greenCwList.some(
            (g) => Math.hypot(g.x - cw.x, g.y - cw.y) < 1.2
          )
      ),
    [roadGeometry.crosswalks, greenCwList]
  );
  const isHighwayGore =
    blueprintId.includes('freeway') ||
    blueprintId.includes('expressway') ||
    (roadGeometry.forbidden_zones ?? []).some(
      (fz) => fz.id === 'FZ_GORE' || fz.id === 'FZ_EXIT_GORE'
    );

  return (
    <group name="road-surface-root">
      {/* Expansive matte architectural ground surround plane (sloped continuously under S16 hillside; omitted under river bridge) */}
      {!isRiverBridge && (
        <>
          {isSlopedHill ? (
            <group
              position={[cx, slopeCenterElev - 0.06, -cy]}
              rotation={[0, 0, slopeGradeRad]}
              name="hillside-sloped-terrain"
            >
              <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                <planeGeometry args={[spanX + 260, spanY + 260]} />
                <meshStandardMaterial color={palette.ground} roughness={0.97} metalness={0} />
              </mesh>
              <mesh position={[0, 0.028, 0]} receiveShadow>
                <boxGeometry args={[plinthW + 4, 0.054, plinthD + 4]} />
                <meshStandardMaterial color={palette.plinth} roughness={0.93} metalness={0} />
              </mesh>
            </group>
          ) : (
            <>
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={groundPos} receiveShadow>
                <planeGeometry args={[spanX + 260, spanY + 260]} />
                <meshStandardMaterial color={palette.ground} roughness={0.97} metalness={0} />
              </mesh>

              {/* Architectural scale-model presentation plinth/mat */}
              <mesh position={plinthPos} receiveShadow>
                <boxGeometry args={[plinthW, 0.054, plinthD]} />
                <meshStandardMaterial color={palette.plinth} roughness={0.93} metalness={0} />
              </mesh>
              <lineSegments geometry={plinthBorderGeom}>
                <lineBasicMaterial color={palette.plinthBorder} transparent opacity={0.7} />
              </lineSegments>
              <lineSegments geometry={draftingTicksGeom}>
                <lineBasicMaterial color={palette.draftingTick} transparent opacity={0.055} />
              </lineSegments>
            </>
          )}
          {/* Suppress unused var warning while keeping exact origin reference */}
          {slopeOriginX === Infinity ? null : null}
        </>
      )}

      {/* Main metric drivable asphalt surface — omitted on S33 (SpiralParkingStructure renders full 3D helical concrete deck) */}
      {!isSpiral3D && drivableGeom && (
        <mesh geometry={drivableGeom} position={[0, 0, 0]} receiveShadow>
          {lowPower ? (
            <meshStandardMaterial
              color={asphaltColor}
              normalMap={asphaltTextures?.normalMap ?? null}
              normalScale={asphaltNormalScale}
              roughnessMap={asphaltTextures?.roughnessMap ?? null}
              roughness={surface.roughness}
              metalness={surface.metalness}
              envMapIntensity={theme === 'light' ? 0.25 : 0.75}
            />
          ) : (
            <meshPhysicalMaterial
              color={asphaltColor}
              normalMap={asphaltTextures?.normalMap ?? null}
              normalScale={asphaltNormalScale}
              roughnessMap={asphaltTextures?.roughnessMap ?? null}
              roughness={surface.roughness}
              metalness={surface.metalness}
              clearcoat={surface.clearcoat}
              clearcoatRoughness={surface.clearcoatRoughness}
              reflectivity={surface.hasPuddles ? 0.85 : 0.35}
              envMapIntensity={theme === 'light' ? 0.25 : 0.75}
            />
          )}
        </mesh>
      )}

      {/* Wet puddle reflective patches in heavy_downpour */}
      {!isSpiral3D && surface.hasPuddles && (
        <WetPuddlePatches roadGeometry={roadGeometry} theme={theme} />
      )}

      {/* Chamfered 3D concrete curbs along road edges & roundabout islands (omitted on S33 3D spiral & S02 bridge parapets) */}
      {!isSpiral3D && !isRiverBridge && chamferedCurbGeom && (
        <mesh geometry={chamferedCurbGeom} receiveShadow castShadow>
          <meshStandardMaterial
            color={palette.curb}
            roughness={Math.max(0.52, surface.roughness * 0.92)}
            metalness={0.02}
          />
        </mesh>
      )}

      {/* Subtle Taiwan roadside slotted storm drain grates (skipped when visual_noise already places grates to avoid Z-fighting) */}
      {!isSpiral3D && !isRiverBridge && !hasExplicitDrainNoise && (
        <RoadsideDrainGratesInstanced
          roadGeometry={roadGeometry}
          outerPoly={roadGeometry.drivable_polygon}
          theme={theme}
          roughness={surface.roughness}
        />
      )}

      {/* Raised pedestrian sidewalks with chamfered edge */}
      {!isSpiral3D &&
        sidewalkGeoms.map((geom, idx) => (
          <mesh key={idx} geometry={geom} position={[0, -0.01, 0]} receiveShadow castShadow>
            <meshStandardMaterial
              color={palette.sidewalk}
              roughness={Math.max(0.45, surface.roughness)}
              metalness={0}
            />
          </mesh>
        ))}

      {/* Zebra crosswalks with raised thermoplastic stripes (omits duplicates overlaid by green_crosswalk_refuge) */}
      {!isSpiral3D &&
        visibleCrosswalks.map((cw, idx) => (
          <CrosswalkMesh
            key={idx}
            spec={cw}
            palette={palette}
            roughness={surface.roughness}
          />
        ))}

      {/* Base thermoplastic road markings (y = 0.006m, depthWrite: false, polygonOffsetFactor: -1) */}
      {!isSpiral3D && markingGeoms.curb && (
        <mesh geometry={markingGeoms.curb} receiveShadow>
          <meshStandardMaterial
            color={palette.curb}
            roughness={0.82}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.dashed && (
        <mesh geometry={markingGeoms.dashed} receiveShadow>
          <meshStandardMaterial
            color={palette.markingSecondary}
            roughness={thermoplasticRoughness}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.solid && (
        <mesh geometry={markingGeoms.solid} receiveShadow>
          <meshStandardMaterial
            color={palette.markingPrimary}
            roughness={thermoplasticRoughness}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.double_yellow && (
        <mesh geometry={markingGeoms.double_yellow} receiveShadow>
          <meshStandardMaterial
            color={theme === 'dark' ? '#D6AC46' : '#C2962E'}
            roughness={thermoplasticRoughness}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.road_edge && (
        <mesh geometry={markingGeoms.road_edge} receiveShadow>
          <meshStandardMaterial
            color={palette.markingPrimary}
            roughness={thermoplasticRoughness}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.stop_line && (
        <mesh
          geometry={markingGeoms.stop_line}
          renderOrder={TAIWAN_MARKING_Z_LAYERS.renderOrder.stopLine}
          receiveShadow
        >
          <meshStandardMaterial
            color={palette.markingPrimary}
            roughness={thermoplasticRoughness}
            metalness={0.05}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.red_line && (
        <mesh geometry={markingGeoms.red_line} receiveShadow>
          <meshStandardMaterial
            color={theme === 'dark' ? '#B85A56' : '#A8443F'}
            roughness={Math.max(0.28, thermoplasticRoughness * 1.1)}
            metalness={0.03}
            transparent
            opacity={theme === 'dark' ? 0.42 : 0.38}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {!isSpiral3D && markingGeoms.gore_hatch && (
        <mesh geometry={markingGeoms.gore_hatch} receiveShadow>
          <meshStandardMaterial
            color={
              isHighwayGore
                ? theme === 'dark'
                  ? '#E8EEF5'
                  : '#FFFFFF'
                : palette.alert
            }
            transparent
            opacity={isHighwayGore ? (theme === 'light' ? 0.96 : 0.9) : 0.78}
            roughness={Math.max(0.28, thermoplasticRoughness * 1.05)}
            toneMapped={!(isHighwayGore && theme === 'light')}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
    </group>
  );
}
