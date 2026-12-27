import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  OverlayFlags,
  Point2D,
  RoadGeometry,
  StaticProp,
  ThemeMode,
  TwHazardSpec,
  TwMarkingItem,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import { physToThree } from './coords';

export interface TaiwanMarkingsLayerProps {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
  visible?: boolean;
  overlays?: OverlayFlags;
}

/** Authoritative Z-layer elevation for Taiwan road markings (0.006 base < 0.009 TW < 0.015 contact AO). */
const MARKING_Y = 0.009;
const MARKING_Y_TOP = 0.0096;

interface TwPalette {
  paintWhite: string;
  paintWhiteAlpha: number;
  yellowBox: string;
  yellowBoxAlpha: number;
  greenCrosswalk: string;
  greenCrosswalkAlpha: number;
  refugeConcrete: string;
  poleMetal: string;
  signBlue: string;
  doorClay: string;
  doorGlass: string;
  doorAmber: string;
}

const TW_PALETTES: Record<ThemeMode, TwPalette> = {
  dark: {
    paintWhite: '#C8CFD8',
    paintWhiteAlpha: 0.78,
    yellowBox: '#C9A74C',
    yellowBoxAlpha: 0.76,
    greenCrosswalk: '#2F6E57',
    greenCrosswalkAlpha: 0.8,
    refugeConcrete: '#505663',
    poleMetal: '#7E8796',
    signBlue: '#1D5CA8',
    doorClay: '#929BA9',
    doorGlass: '#141923',
    doorAmber: '#F5A63B',
  },
  light: {
    paintWhite: '#F7F8FA',
    paintWhiteAlpha: 0.92,
    yellowBox: '#C49A28',
    yellowBoxAlpha: 0.84,
    greenCrosswalk: '#2B7A5B',
    greenCrosswalkAlpha: 0.84,
    refugeConcrete: '#B5B2A8',
    poleMetal: '#6B727E',
    signBlue: '#1A549C',
    doorClay: '#8D96A3',
    doorGlass: '#262C36',
    doorAmber: '#E59224',
  },
};

// ---------------------------------------------------------------------------
// Cached Procedural Worn Thermoplastic CanvasTextures (ZERO pure-white plastic)
// ---------------------------------------------------------------------------

const textureCache = new Map<string, THREE.CanvasTexture>();

function deterministicNoise(i: number, j: number, seed: number): number {
  let h = ((i * 374761393 + j * 668265263 + seed * 1442695041) | 0) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Subtly distress paint canvas so thermoplastic markings read weathered into asphalt. */
function applyWornAsphaltWear(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  wearStrength = 0.22
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const step = 4;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const n = deterministicNoise(x, y, seed);
      if (n > 0.72) {
        const a = (n - 0.72) * 2.4 * wearStrength;
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.45, a).toFixed(3)})`;
        ctx.fillRect(x, y, step, step);
      }
    }
  }
  // Subtle longitudinal tire-track wear streaks
  ctx.fillStyle = `rgba(0,0,0,${(wearStrength * 0.32).toFixed(3)})`;
  ctx.fillRect(w * 0.22, 0, w * 0.14, h);
  ctx.fillRect(w * 0.64, 0, w * 0.14, h);
  ctx.restore();
}

function getCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const hit = textureCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, width, height);
  draw(ctx, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

function getTwoStageTurnBoxTexture(
  theme: ThemeMode,
  label = '待轉區'
): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_two_stage_2k_${theme}_${label}`, 2048, 2048, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;

    // Outer white box border (exact 0.15m real-world thermoplastic stroke width)
    const pad = 64;
    ctx.lineWidth = 68;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    // Straight launch arrow aligned strictly with cross-street green launch direction (+heading -> top of canvas)
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.12);
    ctx.lineTo(w * 0.69, h * 0.30);
    ctx.lineTo(w * 0.57, h * 0.30);
    ctx.lineTo(w * 0.57, h * 0.48);
    ctx.lineTo(w * 0.43, h * 0.48);
    ctx.lineTo(w * 0.43, h * 0.30);
    ctx.lineTo(w * 0.31, h * 0.30);
    ctx.closePath();
    ctx.fill();

    // Upright non-mirrored 「待轉區」 reading along cross-street green launch direction
    ctx.font = '800 390px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w * 0.5, h * 0.72);

    applyWornAsphaltWear(ctx, w, h, 17, 0.18);
  });
}

function getTwoStageSignTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_two_stage_sign_512_${theme}`, 512, 512, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.46;

    ctx.fillStyle = pal.signBlue;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#E6ECF4';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 18, 0, Math.PI * 2);
    ctx.stroke();

    // Two-stage hook-turn arrow graphic
    ctx.strokeStyle = '#E6ECF4';
    ctx.fillStyle = '#E6ECF4';
    ctx.lineWidth = 30;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 76, cy + 112);
    ctx.lineTo(cx + 76, cy - 60);
    ctx.lineTo(cx - 52, cy - 60);
    ctx.stroke();

    // Arrowhead pointing left
    ctx.beginPath();
    ctx.moveTo(cx - 96, cy - 60);
    ctx.lineTo(cx - 24, cy - 108);
    ctx.lineTo(cx - 24, cy - 12);
    ctx.closePath();
    ctx.fill();

    // Waiting box icon bottom-left
    ctx.lineWidth = 16;
    ctx.strokeRect(cx - 104, cy + 32, 88, 68);
  });
}

function getNoMotorcycleTextTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_no_moto_2k_${theme}`, 1024, 2048, (ctx, w, h) => {
    ctx.fillStyle = pal.paintWhite;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const chars = ['禁', '行', '機', '車'];
    // Vertically elongated Taiwan asphalt characters facing oncoming traffic
    const slotH = h / chars.length;
    for (let i = 0; i < chars.length; i++) {
      ctx.save();
      ctx.translate(w * 0.5, slotH * (i + 0.5));
      ctx.scale(0.88, 1.38);
      ctx.font = '800 320px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }

    applyWornAsphaltWear(ctx, w, h, 31, 0.22);
  });
}

function getScooterStopBoxTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_scooter_stop_2k_${theme}`, 2048, 1024, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;

    // Top of canvas = front line directly behind crosswalk (0.15m white frame)
    ctx.lineWidth = 54;
    ctx.beginPath();
    ctx.moveTo(28, 36);
    ctx.lineTo(w - 28, 36);
    ctx.stroke();

    // Left & right side borders (0.15m white frame)
    ctx.lineWidth = 48;
    ctx.beginPath();
    ctx.moveTo(44, 36);
    ctx.lineTo(44, h - 68);
    ctx.moveTo(w - 44, 36);
    ctx.lineTo(w - 44, h - 68);
    ctx.stroke();

    // Bottom of canvas = authoritative 0.35m car stop line (cars strictly stop behind this line!)
    ctx.lineWidth = 118;
    ctx.beginPath();
    ctx.moveTo(16, h - 62);
    ctx.lineTo(w - 16, h - 62);
    ctx.stroke();

    // Crisp upright 「機車停等區」 text facing oncoming approach traffic (ZERO 90° rotation)
    ctx.font = '800 250px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('機車停等區', w * 0.5, h * 0.47);

    applyWornAsphaltWear(ctx, w, h, 43, 0.20);
  });
}

function getSlowVehicleArrowTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_slow_lane_2k_${theme}`, 1024, 2048, (ctx, w, h) => {
    ctx.fillStyle = pal.paintWhite;

    // Elongated straight directional priority arrow pointing forward (+Y -> +heading in world)
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 168);
    ctx.lineTo(w * 0.78, 712);
    ctx.lineTo(w * 0.61, 712);
    ctx.lineTo(w * 0.61, 1856);
    ctx.lineTo(w * 0.39, 1856);
    ctx.lineTo(w * 0.39, 712);
    ctx.lineTo(w * 0.22, 712);
    ctx.closePath();
    ctx.fill();

    applyWornAsphaltWear(ctx, w, h, 59, 0.22);
  });
}

function getOffsetLeftArrowTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_offset_left_2k_${theme}`, 1024, 2048, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;
    ctx.lineWidth = 168;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';

    // Stem curving smoothly to driver's left
    ctx.beginPath();
    ctx.moveTo(w * 0.66, 1872);
    ctx.lineTo(w * 0.66, 944);
    ctx.quadraticCurveTo(w * 0.66, 512, w * 0.34, 512);
    ctx.stroke();

    // Left-pointing arrowhead
    ctx.beginPath();
    ctx.moveTo(w * 0.12, 512);
    ctx.lineTo(w * 0.44, 256);
    ctx.lineTo(w * 0.44, 768);
    ctx.closePath();
    ctx.fill();

    applyWornAsphaltWear(ctx, w, h, 71, 0.20);
  });
}

export function getParkingBayTexture(
  theme: ThemeMode,
  kind: 'perpendicular' | 'parallel'
): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  const isPerp = kind === 'perpendicular';
  return getCachedTexture(
    `tw_parking_bay_2k_${theme}_${kind}`,
    isPerp ? 1024 : 2048,
    isPerp ? 2048 : 1024,
    (ctx, w, h) => {
      ctx.strokeStyle = pal.paintWhite;
      ctx.lineWidth = 54; // ~0.12m crisp white bay border
      const p = 32;
      if (isPerp) {
        // U-shaped 2.50m (X) x 5.50m (Y) surface parking bay open on entry (+Y/bottom)
        ctx.beginPath();
        ctx.moveTo(p, h - p);
        ctx.lineTo(p, p);
        ctx.lineTo(w - p, p);
        ctx.lineTo(w - p, h - p);
        ctx.stroke();
      } else {
        // Rectangular 6.00m (X) x 2.20m (Y) curbside parallel bay
        ctx.strokeRect(p, p, w - p * 2, h - p * 2);
      }
      applyWornAsphaltWear(ctx, w, h, isPerp ? 83 : 97, 0.16);
    }
  );
}

function getChevronBollardTexture(): THREE.CanvasTexture | null {
  return getCachedTexture('tw_refuge_chevron_bollard', 128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#232730';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#D2A63C';
    const stripeH = 38;
    for (let y = -w; y < h + w; y += stripeH * 2) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + w * 0.55);
      ctx.lineTo(w, y + w * 0.55 + stripeH);
      ctx.lineTo(0, y + stripeH);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// ---------------------------------------------------------------------------
// Polyline & Polygon Geometry Helpers (exact metric ribbons at y = 0.009m)
// ---------------------------------------------------------------------------

function buildRibbonGeom(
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
      let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0];
        const ay = pts[i][1];
        const bx = pts[i + 1][0];
        const by = pts[i + 1][1];
        const segLen = Math.hypot(bx - ax, by - ay);
        if (segLen < 1e-4) continue;
        const ux = (bx - ax) / segLen;
        const uy = (by - ay) / segLen;
        let local = 0;
        let guard = 0;
        while (local < segLen - 1e-5 && ++guard < 2048) {
          const cyc = acc % period;
          const rem = segLen - local;
          if (cyc < dashLen - 1e-5) {
            const step = Math.min(dashLen - cyc, rem);
            if (step > 0.04) {
              pushQuad(
                ax + ux * local,
                ay + uy * local,
                ax + ux * (local + step),
                ay + uy * (local + step)
              );
            }
            const adv = Math.max(step, 1e-4);
            local += adv;
            acc += adv;
          } else {
            const step = Math.min(period - cyc, rem);
            const adv = Math.max(step, 1e-4);
            local += adv;
            acc += adv;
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

/** Build yellow box junction geometry (0.20m outer border + 0.10m 45° criss-cross diagonal hatching). */
function buildYellowBoxGeometry(item: TwMarkingItem): THREE.BufferGeometry | null {
  let poly: Point2D[];
  if (item.polygon && item.polygon.length >= 3) {
    poly = item.polygon;
  } else {
    const hl = (item.length ?? 6.5) * 0.5;
    const hw = (item.width ?? 6.5) * 0.5;
    const c = Math.cos(item.heading);
    const s = Math.sin(item.heading);
    poly = [
      [item.x + hl * c - hw * s, item.y + hl * s + hw * c],
      [item.x + hl * c + hw * s, item.y + hl * s - hw * c],
      [item.x - hl * c + hw * s, item.y - hl * s - hw * c],
      [item.x - hl * c - hw * s, item.y - hl * s + hw * c],
    ];
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const appendSegment = (ax: number, ay: number, bx: number, by: number, w: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    const halfW = w * 0.5;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    const p0 = physToThree(ax + nx, ay + ny, MARKING_Y);
    const p1 = physToThree(ax - nx, ay - ny, MARKING_Y);
    const p2 = physToThree(bx + nx, by + ny, MARKING_Y);
    const p3 = physToThree(bx - nx, by - ny, MARKING_Y);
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

  // 1. 0.20m outer perimeter border
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    appendSegment(a[0], a[1], b[0], b[1], 0.2);
  }

  // 2. 0.10m 45° & -45° criss-cross diagonal hatching clipped cleanly to polygon
  const spacing = 1.05;
  for (const angle of [item.heading + Math.PI / 4, item.heading - Math.PI / 4]) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const rot = poly.map(([x, y]) => [x * c + y * s, -x * s + y * c] as Point2D);
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of rot) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const startY = Math.ceil(minY / spacing) * spacing;
    for (let sy = startY; sy < maxY; sy += spacing) {
      const xs: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = rot[i];
        const b = rot[(i + 1) % n];
        if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
          const t = (sy - a[1]) / (b[1] - a[1]);
          xs.push(a[0] + t * (b[0] - a[0]));
        }
      }
      xs.sort((u, v) => u - v);
      for (let j = 0; j + 1 < xs.length; j += 2) {
        if (xs[j + 1] - xs[j] < 0.15) continue;
        const wx1 = xs[j] * c - sy * s;
        const wy1 = xs[j] * s + sy * c;
        const wx2 = xs[j + 1] * c - sy * s;
        const wy2 = xs[j + 1] * s + sy * c;
        appendSegment(wx1, wy1, wx2, wy2, 0.1);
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

// ---------------------------------------------------------------------------
// Individual Marking Renderers
// ---------------------------------------------------------------------------

/** Two-stage scooter left-turn box (「待轉區」, 2.4m x 4.5m long edge parallel to cross-street). */
function TwoStageTurnBox({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  // Rule 1 exact box geometry: 2.40m x 4.50m (long edge parallel to cross-street launch direction)
  const width = 2.4;
  const length = 4.5;
  const boxTex = useMemo(
    () => getTwoStageTurnBoxTexture(theme, item.label || '待轉區'),
    [theme, item.label]
  );
  const signTex = useMemo(() => getTwoStageSignTexture(theme), [theme]);

  const pos = physToThree(item.x, item.y, MARKING_Y);
  const showPoleSign = item.sign_pos !== undefined && item.sign_pos !== null;

  // Roadside pole with blue circular two-stage turn sign facing oncoming traffic
  const signWorldPos = useMemo(() => {
    if (item.sign_pos) {
      return physToThree(item.sign_pos[0], item.sign_pos[1], 0);
    }
    const c = Math.cos(item.heading);
    const s = Math.sin(item.heading);
    const localFwd = length * 0.5 + 0.55;
    const localRight = width * 0.5 + 0.65;
    const sx = item.x + localFwd * c + localRight * s;
    const sy = item.y + localFwd * s - localRight * c;
    return physToThree(sx, sy, 0);
  }, [item.sign_pos, item.x, item.y, item.heading, length, width]);

  return (
    <group name={`tw-two-stage-${item.id ?? 'box'}`}>
      {/* Upright non-mirrored ground marking: arrow & 「待轉區」 strictly aligned with cross-street green launch heading */}
      <group position={pos} rotation={[0, item.heading, 0]}>
        <group rotation={[0, -Math.PI / 2, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[width, length]} />
            <meshBasicMaterial
              map={boxTex ?? undefined}
              transparent
              opacity={pal.paintWhiteAlpha}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
        </group>
      </group>

      {/* Roadside pole + blue circular Taiwan two-stage left-turn sign */}
      {showPoleSign && (
        <group position={signWorldPos} rotation={[0, item.heading - Math.PI / 2, 0]}>
          <mesh position={[0, 1.45, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.048, 2.9, 10]} />
            <meshStandardMaterial
              color={pal.poleMetal}
              roughness={0.46}
              metalness={0.62}
            />
          </mesh>
          {/* Sign plate facing approaching left-turn riders */}
          <mesh
            position={[-0.05, 2.65, 0]}
            rotation={[0, -Math.PI / 2, 0]}
            castShadow
          >
            <circleGeometry args={[0.34, 24]} />
            <meshStandardMaterial
              map={signTex ?? undefined}
              roughness={0.38}
              metalness={0.12}
            />
          </mesh>
          {/* Metallic sign backing */}
          <mesh position={[-0.042, 2.65, 0]} rotation={[0, Math.PI / 2, 0]}>
            <circleGeometry args={[0.34, 24]} />
            <meshStandardMaterial
              color={pal.poleMetal}
              roughness={0.55}
              metalness={0.55}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** 「禁行機車」 elongated vertical text facing oncoming + solid/double white boundary line. */
function NoMotorcycleLane({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const width = Math.min(2.1, item.width ?? 1.55);
  const length = THREE.MathUtils.clamp(item.length ?? 6.4, 4.2, 9.5);
  const textTex = useMemo(() => getNoMotorcycleTextTexture(theme), [theme]);

  const lineGeom = useMemo(() => {
    const lines: Point2D[][] = [];
    if (item.points && item.points.length >= 2) {
      lines.push(item.points);
    } else {
      const hl = length * 0.95;
      const hw = (item.width ?? 3.2) * 0.5;
      const c = Math.cos(item.heading);
      const s = Math.sin(item.heading);
      // Solid double white line on outer/right side separating motorcycle lane
      for (const offset of [hw - 0.08, hw + 0.12]) {
        lines.push([
          [item.x - hl * c + offset * s, item.y - hl * s - offset * c],
          [item.x + hl * c + offset * s, item.y + hl * s - offset * c],
        ]);
      }
    }
    return buildRibbonGeom(lines, 0.1, MARKING_Y);
  }, [item.points, item.x, item.y, item.heading, item.width, length]);

  useEffect(() => () => lineGeom?.dispose(), [lineGeom]);

  const pos = physToThree(item.x, item.y, MARKING_Y_TOP);

  return (
    <group name={`tw-no-moto-${item.id ?? 'lane'}`}>
      <group position={pos} rotation={[0, item.heading, 0]}>
        <group rotation={[0, -Math.PI / 2, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[width, length]} />
            <meshBasicMaterial
              map={textTex ?? undefined}
              transparent
              opacity={pal.paintWhiteAlpha}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
        </group>
      </group>
      {lineGeom && (
        <mesh geometry={lineGeom} renderOrder={1}>
          <meshBasicMaterial
            color={pal.paintWhite}
            transparent
            opacity={pal.paintWhiteAlpha * 0.85}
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

/** Scooter stop box (exact 2.80m depth directly behind crosswalk + 0.35m car stop line at rear). */
function ScooterStopBox({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const depth = 2.8;
  const width = THREE.MathUtils.clamp(item.width ?? 5.6, 2.6, 9.5);
  const tex = useMemo(() => getScooterStopBoxTexture(theme), [theme]);
  const pos = physToThree(item.x, item.y, MARKING_Y);

  return (
    <group
      name={`tw-scooter-stop-${item.id ?? 'box'}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      <group rotation={[0, -Math.PI / 2, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
          <planeGeometry args={[width, depth]} />
          <meshBasicMaterial
            map={tex ?? undefined}
            transparent
            opacity={pal.paintWhiteAlpha}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      </group>
    </group>
  );
}

/** Slow vehicle priority lane (outer solid line + worn directional priority arrows). */
function SlowVehicleLane({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const laneLen = item.length ?? 26.0;
  const laneW = item.width ?? 2.2;
  const arrowTex = useMemo(() => getSlowVehicleArrowTexture(theme), [theme]);

  const borderGeom = useMemo(() => {
    const lines: Point2D[][] = [];
    if (item.points && item.points.length >= 2) {
      lines.push(item.points);
    } else {
      const hl = laneLen * 0.5;
      const leftOff = laneW * 0.5;
      const c = Math.cos(item.heading);
      const s = Math.sin(item.heading);
      lines.push([
        [item.x - hl * c - leftOff * s, item.y - hl * s + leftOff * c],
        [item.x + hl * c - leftOff * s, item.y + hl * s + leftOff * c],
      ]);
    }
    return buildRibbonGeom(lines, 0.14, MARKING_Y);
  }, [item.points, item.x, item.y, item.heading, laneLen, laneW]);

  useEffect(() => () => borderGeom?.dispose(), [borderGeom]);

  const arrowOffsets = useMemo(() => {
    const step = 11.0;
    const count = Math.max(1, Math.min(4, Math.floor(laneLen / step)));
    const arr: number[] = [];
    for (let i = 0; i < count; i++) {
      arr.push(((i + 0.5) / count - 0.5) * laneLen * 0.72);
    }
    return arr;
  }, [laneLen]);

  return (
    <group name={`tw-slow-lane-${item.id ?? 'lane'}`}>
      {borderGeom && (
        <mesh geometry={borderGeom} renderOrder={1}>
          <meshBasicMaterial
            color={pal.paintWhite}
            transparent
            opacity={pal.paintWhiteAlpha * 0.85}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      {arrowOffsets.map((along, idx) => {
        const ax = item.x + Math.cos(item.heading) * along;
        const ay = item.y + Math.sin(item.heading) * along;
        const p = physToThree(ax, ay, MARKING_Y_TOP);
        return (
          <group key={idx} position={p} rotation={[0, item.heading, 0]}>
            <group rotation={[0, -Math.PI / 2, 0]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
                <planeGeometry args={[1.15, 3.0]} />
                <meshBasicMaterial
                  map={arrowTex ?? undefined}
                  transparent
                  opacity={pal.paintWhiteAlpha * 0.82}
                  depthWrite={false}
                  polygonOffset
                  polygonOffsetFactor={-1}
                  polygonOffsetUnits={-1}
                />
              </mesh>
            </group>
          </group>
        );
      })}
    </group>
  );
}

/** Yellow box junction (0.20m border + 0.10m 45° diagonal hatching, muted warm yellow). */
function YellowBoxJunction({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const geom = useMemo(() => buildYellowBoxGeometry(item), [item]);
  useEffect(() => () => geom?.dispose(), [geom]);

  if (!geom) return null;
  return (
    <mesh
      name={`tw-yellow-box-${item.id ?? 'grid'}`}
      geometry={geom}
      renderOrder={1}
    >
      <meshBasicMaterial
        color={pal.yellowBox}
        transparent
        opacity={pal.yellowBoxAlpha}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  );
}

/**
 * Recessed green crosswalk (3.80m depth, 0.40m zebra stripes).
 * Rule 5 strict gating: raised concrete pedestrian refuge island (>= 1.80m wide + yellow-black chevron bollards)
 * is ONLY generated on wide >= 4-lane divided arterials (crosswalk span >= 11.5m), NEVER on 2-lane narrow roads!
 */
function GreenCrosswalkRefuge({
  item,
  theme,
  allowRefugeIsland,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
  allowRefugeIsland: boolean;
}) {
  const pal = TW_PALETTES[theme];
  const length = Math.max(3.8, item.length ?? 3.8);
  const width = item.width ?? 10.5;
  const bollardTex = useMemo(() => getChevronBollardTexture(), []);

  const stripeOffsets = useMemo(() => {
    const stripeW = 0.4;
    const pitch = 0.8;
    const count = Math.max(2, Math.floor(width / pitch));
    const total = count * stripeW + (count - 1) * (pitch - stripeW);
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(-total * 0.5 + stripeW * 0.5 + i * pitch);
    }
    return out;
  }, [width]);

  const pos = physToThree(item.x, item.y, MARKING_Y);
  const refuge = item.refuge_island;
  const refugeW = Math.max(1.85, refuge?.width ?? 1.9);
  const refugeL = Math.max(2.4, refuge?.length ?? Math.min(length + 1.0, 4.6));
  const refugePos = refuge
    ? physToThree(refuge.x, refuge.y, 0)
    : physToThree(item.x, item.y, 0);
  const refugeHeading = refuge?.heading ?? item.heading;

  return (
    <group name={`tw-green-crosswalk-${item.id ?? 'cw'}`}>
      {/* Green recessed anti-skid crosswalk backing */}
      <group position={pos} rotation={[0, item.heading, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
          <planeGeometry args={[length + 0.35, width + 0.25]} />
          <meshBasicMaterial
            color={pal.greenCrosswalk}
            transparent
            opacity={pal.greenCrosswalkAlpha}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
        {/* Worn white 0.40m zebra stripes above green backing */}
        {stripeOffsets.map((zOff, idx) => (
          <mesh
            key={idx}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.0007, zOff]}
            renderOrder={1}
          >
            <planeGeometry args={[length, 0.4]} />
            <meshBasicMaterial
              color={pal.paintWhite}
              transparent
              opacity={pal.paintWhiteAlpha}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
        ))}
      </group>

      {/* Rule 5: Raised central pedestrian refuge island ONLY on wide >= 4-lane divided arterials */}
      {allowRefugeIsland && (
        <group position={refugePos} rotation={[0, refugeHeading, 0]}>
          <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
            <boxGeometry args={[refugeL, 0.16, refugeW]} />
            <meshStandardMaterial
              color={pal.refugeConcrete}
              roughness={0.86}
              metalness={0.04}
            />
          </mesh>
          {/* Subtle inset refuge top cap */}
          <mesh position={[0, 0.168, 0]} receiveShadow>
            <boxGeometry args={[refugeL - 0.18, 0.02, refugeW - 0.18]} />
            <meshStandardMaterial
              color={pal.greenCrosswalk}
              roughness={0.88}
            />
          </mesh>
          {/* Yellow-black diagonal chevron bollards at both ends of refuge island */}
          {[-refugeL * 0.42, refugeL * 0.42].map((xOff, bi) => (
            <group key={bi} position={[xOff, 0.16, 0]}>
              <mesh position={[0, 0.44, 0]} castShadow>
                <cylinderGeometry args={[0.085, 0.095, 0.88, 12]} />
                <meshStandardMaterial
                  map={bollardTex ?? undefined}
                  roughness={0.48}
                  metalness={0.1}
                />
              </mesh>
              <mesh position={[0, 0.9, 0]}>
                <cylinderGeometry args={[0.086, 0.086, 0.05, 12]} />
                <meshStandardMaterial
                  color="#D2A63C"
                  emissive="#D2A63C"
                  emissiveIntensity={0.3}
                  roughness={0.35}
                />
              </mesh>
            </group>
          ))}
        </group>
      )}
    </group>
  );
}

/** Offset left-turn lane pocket (smoothly offset guide centerlines + curved left-turn arrow). */
function OffsetLeftTurn({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const arrowTex = useMemo(() => getOffsetLeftArrowTexture(theme), [theme]);

  const guideGeom = useMemo(() => {
    const lines: Point2D[][] = [];
    if (item.points && item.points.length >= 2) {
      lines.push(item.points);
    } else {
      const len = item.length ?? 11.0;
      const w = item.width ?? 3.0;
      const c = Math.cos(item.heading);
      const s = Math.sin(item.heading);
      // Tapered pocket boundary on left & right of offset left-turn lane
      const leftLine: Point2D[] = [];
      const rightLine: Point2D[] = [];
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const along = -len * 0.5 + len * t;
        // Smooth S-curve lateral shift opening pocket toward intersection
        const shift = 0.65 * (t * t * (3 - 2 * t));
        leftLine.push([
          item.x + along * c - (w * 0.5 + shift) * s,
          item.y + along * s + (w * 0.5 + shift) * c,
        ]);
        rightLine.push([
          item.x + along * c + (w * 0.5 - shift * 0.4) * s,
          item.y + along * s - (w * 0.5 - shift * 0.4) * c,
        ]);
      }
      lines.push(leftLine, rightLine);
    }
    return buildRibbonGeom(lines, 0.11, MARKING_Y, {
      dashLen: 1.1,
      gapLen: 0.9,
    });
  }, [item.points, item.x, item.y, item.heading, item.length, item.width]);

  useEffect(() => () => guideGeom?.dispose(), [guideGeom]);

  const pos = physToThree(item.x, item.y, MARKING_Y_TOP);

  return (
    <group name={`tw-offset-left-${item.id ?? 'turn'}`}>
      {guideGeom && (
        <mesh geometry={guideGeom} renderOrder={1}>
          <meshBasicMaterial
            color={pal.paintWhite}
            transparent
            opacity={pal.paintWhiteAlpha * 0.85}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      <group position={pos} rotation={[0, item.heading, 0]}>
        <group rotation={[0, -Math.PI / 2, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
            <planeGeometry args={[1.45, 3.2]} />
            <meshBasicMaterial
              map={arrowTex ?? undefined}
              transparent
              opacity={pal.paintWhiteAlpha}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/**
 * Animated car-side dooring hazard: opens 0° → 58° around `trigger_s` read from
 * `useSimStore.getState().liveFrame?.t` (zero React re-renders) with subtle transient amber rim.
 */
function DooringEventPanel({
  hazard,
  staticProps,
  theme,
}: {
  hazard: TwHazardSpec;
  staticProps: readonly StaticProp[];
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const hingeRef = useRef<THREE.Group>(null);
  const rimMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const placement = useMemo(() => {
    const targetProp = hazard.target_prop_id
      ? staticProps.find((p) => p.id === hazard.target_prop_id)
      : undefined;
    const x = hazard.x ?? targetProp?.x ?? 0;
    const y = hazard.y ?? targetProp?.y ?? 0;
    const heading = hazard.heading ?? targetProp?.heading ?? 0;
    const carL = targetProp?.length ?? 4.55;
    const carW = targetProp?.width ?? 1.85;
    // Default road-facing driver side ('left' = -Z in vehicle local coords)
    const sideSign = hazard.side === 'right' ? 1 : -1;
    return {
      pos: physToThree(x, y, 0),
      heading,
      hingeX: carL * 0.14, // Front door A-pillar hinge slightly ahead of car center
      hingeZ: sideSign * (carW * 0.5 + 0.01),
      sideSign,
    };
  }, [hazard, staticProps]);

  const triggerS = hazard.trigger_s ?? 5.5;
  const durationS = hazard.duration_s ?? 4.2;
  const maxOpenRad = (58 * Math.PI) / 180;

  useFrame(() => {
    const hinge = hingeRef.current;
    if (!hinge) return;
    const t = useSimStore.getState().liveFrame?.t ?? 0;

    let openFrac = 0;
    const openRamp = 0.65;
    const closeRamp = 0.85;
    const endS = triggerS + durationS;

    if (t >= triggerS && t <= endS + closeRamp) {
      if (t < triggerS + openRamp) {
        const u = (t - triggerS) / openRamp;
        openFrac = 1 - Math.pow(1 - u, 3); // Ease-out cubic swing open
      } else if (t <= endS) {
        openFrac = 1.0;
      } else {
        const u = (t - endS) / closeRamp;
        openFrac = Math.max(0, 1 - u * u);
      }
    }

    // Swing door outward from vehicle body:
    // Door panel extends along -X from A-pillar hinge;
    // Left side (-Z, sideSign=-1): rotateY(-angle) swings -X tail outward into -Z.
    // Right side (+Z, sideSign=+1): rotateY(+angle) swings -X tail outward into +Z.
    hinge.rotation.y = placement.sideSign * maxOpenRad * openFrac;

    if (rimMatRef.current) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 7.0);
      rimMatRef.current.opacity = openFrac > 0.02 ? 0.68 * openFrac * pulse : 0.0;
    }
  });

  const doorLen = 1.02;

  return (
    <group
      name={`tw-dooring-${hazard.id ?? 'event'}`}
      position={placement.pos}
      rotation={[0, placement.heading, 0]}
    >
      <group ref={hingeRef} position={[placement.hingeX, 0.36, placement.hingeZ]}>
        {/* Lower painted studio-clay door body extending rearward (-X) from hinge */}
        <mesh position={[-doorLen * 0.5, 0.28, 0]} castShadow receiveShadow>
          <boxGeometry args={[doorLen, 0.56, 0.075]} />
          <meshStandardMaterial
            color={pal.doorClay}
            roughness={0.52}
            metalness={0.08}
          />
        </mesh>
        {/* Upper tinted side window frame */}
        <mesh position={[-doorLen * 0.48, 0.72, 0]} castShadow>
          <boxGeometry args={[doorLen * 0.86, 0.32, 0.045]} />
          <meshStandardMaterial
            color={pal.doorGlass}
            roughness={0.14}
            metalness={0.25}
          />
        </mesh>
        {/* Subtle transient amber safety edge rim when door opens */}
        <mesh position={[-doorLen, 0.34, 0]}>
          <boxGeometry args={[0.045, 0.68, 0.095]} />
          <meshBasicMaterial
            ref={rimMatRef}
            color={pal.doorAmber}
            transparent
            opacity={0}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// P1 Extended Markings & Off-Tracking Blindspot Overlay
// ---------------------------------------------------------------------------

/** Optical speed bars (wedge bars 1.0m x 0.25m, 45° backward slant, 0.08m edge offset, 1.0m pitch). */
function OpticalSpeedBars({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const geom = useMemo(() => {
    const laneW = THREE.MathUtils.clamp(item.width ?? 3.2, 2.4, 4.5);
    const spanLen = THREE.MathUtils.clamp(item.length ?? 11.0, 4.0, 28.0);
    const pitch = 1.0;
    const barW = 0.25;
    const barLen = 1.0;
    const edgeOffset = 0.08;
    // 45° backward slant inward from both lane edges
    const invSqrt2 = Math.SQRT1_2;
    const inwardProj = Math.min(barLen * invSqrt2, laneW * 0.34);
    const backProj = inwardProj;

    const c = Math.cos(item.heading);
    const s = Math.sin(item.heading);

    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    const toWorld = (along: number, lat: number): [number, number, number] => {
      // lat > 0 = left of heading (-Z in Three), lat < 0 = right of heading (+Z in Three)
      const wx = item.x + along * c - lat * s;
      const wy = item.y + along * s + lat * c;
      return physToThree(wx, wy, MARKING_Y);
    };

    const pushWedge = (startAlong: number, side: 1 | -1) => {
      const edgeLat = side * (laneW * 0.5 - edgeOffset);
      const innerLat = edgeLat - side * inwardProj;
      const p0 = toWorld(startAlong + barW * 0.5, edgeLat);
      const p1 = toWorld(startAlong - barW * 0.5, edgeLat);
      const p2 = toWorld(startAlong - backProj + barW * 0.5, innerLat);
      const p3 = toWorld(startAlong - backProj - barW * 0.5, innerLat);

      const base = positions.length / 3;
      positions.push(
        p0[0], p0[1], p0[2],
        p1[0], p1[1], p1[2],
        p2[0], p2[1], p2[2],
        p3[0], p3[1], p3[2]
      );
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      if (side > 0) {
        indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      } else {
        indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
      }
    };

    const count = Math.max(2, Math.floor(spanLen / pitch));
    const startA = -((count - 1) * pitch) * 0.5;
    for (let i = 0; i < count; i++) {
      const a = startA + i * pitch;
      pushWedge(a, 1);
      pushWedge(a, -1);
    }

    if (positions.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setIndex(indices);
    return g;
  }, [item.x, item.y, item.heading, item.width, item.length]);

  useEffect(() => () => geom?.dispose(), [geom]);
  if (!geom) return null;

  return (
    <mesh
      name={`tw-optical-speed-${item.id ?? 'bars'}`}
      geometry={geom}
      renderOrder={1}
    >
      <meshBasicMaterial
        color={pal.paintWhite}
        transparent
        opacity={pal.paintWhiteAlpha * 0.88}
        depthWrite={false}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  );
}

/** Reversible lane: double white dashed lines (4m dash / 6m gap / 0.10m width / 0.10m separation). */
function ReversibleLane({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const geom = useMemo(() => {
    const laneW = item.width ?? 3.5;
    const halfW = laneW * 0.5;
    const halfSep = 0.1; // 0.10m width + 0.10m separation => 0.20m center-to-center => ±0.10m
    const basePts: Point2D[] =
      item.points && item.points.length >= 2
        ? item.points
        : [
            [
              item.x - Math.cos(item.heading) * (item.length ?? 36) * 0.5,
              item.y - Math.sin(item.heading) * (item.length ?? 36) * 0.5,
            ],
            [
              item.x + Math.cos(item.heading) * (item.length ?? 36) * 0.5,
              item.y + Math.sin(item.heading) * (item.length ?? 36) * 0.5,
            ],
          ];

    const offsetPolyline = (pts: Point2D[], latOffset: number): Point2D[] => {
      const out: Point2D[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        out.push([pts[i][0] + nx * latOffset, pts[i][1] + ny * latOffset]);
      }
      return out;
    };

    const lines: Point2D[][] = [
      offsetPolyline(basePts, halfW - halfSep),
      offsetPolyline(basePts, halfW + halfSep),
      offsetPolyline(basePts, -halfW - halfSep),
      offsetPolyline(basePts, -halfW + halfSep),
    ];

    return buildRibbonGeom(lines, 0.1, MARKING_Y, {
      dashLen: 4.0,
      gapLen: 6.0,
    });
  }, [item.points, item.x, item.y, item.heading, item.width, item.length]);

  useEffect(() => () => geom?.dispose(), [geom]);
  if (!geom) return null;

  return (
    <mesh
      name={`tw-reversible-lane-${item.id ?? 'lane'}`}
      geometry={geom}
      renderOrder={1}
    >
      <meshBasicMaterial
        color={pal.paintWhite}
        transparent
        opacity={pal.paintWhiteAlpha * 0.9}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  );
}

/** Low-poly physical fast/slow divider island with gap + dashed cut-in guide lines. */
function DividerGapIsland({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const bollardTex = useMemo(() => getChevronBollardTexture(), []);

  const layout = useMemo(() => {
    const totalLen = item.length ?? 36.0;
    const width = THREE.MathUtils.clamp(item.width ?? 0.45, 0.3, 1.2);
    const gapLen = THREE.MathUtils.clamp(item.gap_length ?? 7.5, 3.0, totalLen * 0.6);
    const c = Math.cos(item.heading);
    const s = Math.sin(item.heading);

    let gapAlong = 0;
    if (item.gap_center) {
      gapAlong =
        (item.gap_center[0] - item.x) * c + (item.gap_center[1] - item.y) * s;
    }

    const startA = -totalLen * 0.5;
    const endA = totalLen * 0.5;
    const gapStart = Math.max(startA + 1.5, gapAlong - gapLen * 0.5);
    const gapEnd = Math.min(endA - 1.5, gapAlong + gapLen * 0.5);

    const segs: { centerAlong: number; len: number; noseAlong: number }[] = [];
    if (gapStart - startA > 1.0) {
      segs.push({
        centerAlong: (startA + gapStart) * 0.5,
        len: gapStart - startA,
        noseAlong: gapStart - 0.18,
      });
    }
    if (endA - gapEnd > 1.0) {
      segs.push({
        centerAlong: (gapEnd + endA) * 0.5,
        len: endA - gapEnd,
        noseAlong: gapEnd + 0.18,
      });
    }

    const guidePts: Point2D[] = [
      [item.x + gapStart * c, item.y + gapStart * s],
      [item.x + gapEnd * c, item.y + gapEnd * s],
    ];
    const guideGeom = buildRibbonGeom([guidePts], 0.11, MARKING_Y, {
      dashLen: 0.7,
      gapLen: 0.55,
    });

    return { width, segs, guideGeom };
  }, [item.x, item.y, item.heading, item.length, item.width, item.gap_center, item.gap_length]);

  useEffect(() => () => layout.guideGeom?.dispose(), [layout.guideGeom]);

  const pos = physToThree(item.x, item.y, 0);

  return (
    <group name={`tw-divider-gap-${item.id ?? 'island'}`}>
      {layout.guideGeom && (
        <mesh geometry={layout.guideGeom} renderOrder={1}>
          <meshBasicMaterial
            color={pal.paintWhite}
            transparent
            opacity={pal.paintWhiteAlpha * 0.85}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      <group position={pos} rotation={[0, item.heading, 0]}>
        {layout.segs.map((seg, idx) => (
          <group key={idx}>
            {/* Physical low-poly concrete fast/slow divider curb */}
            <mesh position={[seg.centerAlong, 0.09, 0]} castShadow receiveShadow>
              <boxGeometry args={[seg.len, 0.18, layout.width]} />
              <meshStandardMaterial
                color={pal.refugeConcrete}
                roughness={0.86}
                metalness={0.04}
              />
            </mesh>
            {/* Subtle yellow-black nose bollard marking the gap opening */}
            <mesh position={[seg.noseAlong, 0.44, 0]} castShadow>
              <cylinderGeometry args={[0.06, 0.065, 0.54, 10]} />
              <meshStandardMaterial
                map={bollardTex ?? undefined}
                roughness={0.48}
                metalness={0.1}
              />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** Dual steel railway rails + dark wood sleepers across a Taiwan TRA level crossing. */
function RailTracksCrossing({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const length = item.length ?? 11.0;
  const gaugeHalf = 0.534; // Taiwan TRA 1067mm narrow gauge
  const tieCount = Math.max(4, Math.floor(length / 0.65));

  const tieOffsets = useMemo(() => {
    const out: number[] = [];
    const span = (tieCount - 1) * 0.65;
    for (let i = 0; i < tieCount; i++) {
      out.push(-span * 0.5 + i * 0.65);
    }
    return out;
  }, [tieCount]);

  const pos = physToThree(item.x, item.y, MARKING_Y);
  const tieColor = theme === 'dark' ? '#2A231E' : '#4E433A';
  const railColor = theme === 'dark' ? '#8A94A3' : '#636B78';
  const ballastColor = theme === 'dark' ? '#1E2027' : '#8A8882';

  return (
    <group
      name={`tw-rail-tracks-${item.id ?? 'crossing'}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Recessed dark ballast/crossing deck pad */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0005, 0]} renderOrder={1}>
        <planeGeometry args={[length, 2.55]} />
        <meshStandardMaterial
          color={ballastColor}
          roughness={0.94}
          metalness={0.02}
          transparent
          opacity={0.78}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Dark weathered wood ties across crossing */}
      {tieOffsets.map((xOff, idx) => (
        <mesh
          key={idx}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[xOff, 0.0003, 0]}
          renderOrder={1}
        >
          <planeGeometry args={[0.22, 2.15]} />
          <meshStandardMaterial
            color={tieColor}
            roughness={0.92}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      ))}

      {/* Dual brushed steel rails */}
      {[-gaugeHalf, gaugeHalf].map((zOff, ri) => (
        <mesh key={ri} position={[0, 0.012, zOff]} receiveShadow>
          <boxGeometry args={[length, 0.022, 0.075]} />
          <meshStandardMaterial
            color={railColor}
            roughness={0.32}
            metalness={0.78}
          />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Optional subtle amber inner-wheel off-tracking sweep arc attached to heavy
 * right-turning vehicles — ONLY visible when `overlays?.lanes` is enabled.
 */
function OffTrackingBlindspotArc({
  hazard,
  theme,
}: {
  hazard: TwHazardSpec;
  theme: ThemeMode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const radius = THREE.MathUtils.clamp(hazard.sweep_radius_m ?? 6.5, 3.0, 10.0);
  const arcRad = THREE.MathUtils.clamp(hazard.sweep_arc_rad ?? 0.65, 0.25, 1.35);
  const innerR = Math.max(0.8, radius * 0.26);
  const triggerS = hazard.trigger_s ?? 4.5;

  const arcGeom = useMemo(() => {
    // Sector spanning inner right-rear off-tracking zone on +Z side (right side of heading)
    const g = new THREE.RingGeometry(innerR, radius * 0.52, 24, 1, -arcRad, arcRad);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [innerR, radius, arcRad]);

  useEffect(() => () => arcGeom.dispose(), [arcGeom]);

  useFrame(() => {
    const grp = groupRef.current;
    const mat = matRef.current;
    if (!grp || !mat) return;

    const frame = useSimStore.getState().liveFrame;
    if (!frame || !hazard.actor_id) {
      grp.visible = false;
      return;
    }

    const ent = frame.entities.find((e) => e.id === hazard.actor_id);
    if (!ent) {
      grp.visible = false;
      return;
    }

    const [px, , pz] = physToThree(ent.x, ent.y, MARKING_Y_TOP);
    grp.position.set(px, MARKING_Y_TOP, pz);
    grp.rotation.set(0, ent.heading, 0);
    grp.visible = true;

    const t = frame.t;
    const activeWindow = t >= triggerS - 1.5 && t <= triggerS + 8.0;
    const turningRight = ent.steer < -0.02;
    const baseAlpha = theme === 'dark' ? 0.22 : 0.2;
    const targetAlpha =
      activeWindow || turningRight ? baseAlpha : baseAlpha * 0.45;
    mat.opacity += (targetAlpha - mat.opacity) * 0.14;
  });

  return (
    <group
      ref={groupRef}
      name={`tw-off-tracking-${hazard.id ?? 'arc'}`}
      visible={false}
    >
      {/* Offset slightly to inner right side (+Z) behind cab */}
      <mesh geometry={arcGeom} position={[-1.4, 0, 1.05]} renderOrder={1}>
        <meshBasicMaterial
          ref={matRef}
          color={theme === 'dark' ? '#E09A42' : '#C87C22'}
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Rule 1 & Rule 5 Taiwan Intersection Geometric Normalizer
// ---------------------------------------------------------------------------

/** Synthesized zebra crosswalk for corridor approaches with scooter_stop_box but no crosswalk in raw JSON. */
function SynthesizedZebraCrosswalk({
  x,
  y,
  heading,
  width,
  theme,
}: {
  x: number;
  y: number;
  heading: number;
  width: number;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const depth = 3.8;
  const stripeOffsets = useMemo(() => {
    const stripeW = 0.4;
    const pitch = 0.8;
    const count = Math.max(2, Math.floor(width / pitch));
    const total = count * stripeW + (count - 1) * (pitch - stripeW);
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      out.push(-total * 0.5 + stripeW * 0.5 + i * pitch);
    }
    return out;
  }, [width]);

  const pos = physToThree(x, y, 0.0061);
  return (
    <group name="tw-synth-crosswalk" position={pos} rotation={[0, heading, 0]}>
      {stripeOffsets.map((zOff, idx) => (
        <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, zOff]} renderOrder={1}>
          <planeGeometry args={[depth, 0.4]} />
          <meshBasicMaterial
            color={pal.paintWhite}
            transparent
            opacity={pal.paintWhiteAlpha}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Curbside parallel (2.20m x 6.00m) parking bay lines strictly parallel to curb heading. */
function CurbsideParallelBays({
  staticProps,
  theme,
}: {
  staticProps: readonly StaticProp[];
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const bayTex = useMemo(() => getParkingBayTexture(theme, 'parallel'), [theme]);

  const bays = useMemo(() => {
    // Only draw curbside parallel bays under parked roadside cars (not workzone trucks/buses)
    return staticProps
      .filter((p) => p.type === 'sedan' || p.type === 'suv' || p.type === 'taxi')
      .slice(0, 6);
  }, [staticProps]);

  if (bays.length === 0) return null;

  return (
    <group name="tw-curbside-parallel-bays">
      {bays.map((b, idx) => {
        const pos = physToThree(b.x, b.y, MARKING_Y);
        return (
          <group key={b.id || idx} position={pos} rotation={[0, b.heading, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
              {/* Exact Taiwan curbside parallel bay: 6.00m along curb (local X) x 2.20m wide (local Z) */}
              <planeGeometry args={[6.0, 2.2]} />
              <meshBasicMaterial
                map={bayTex ?? undefined}
                transparent
                opacity={pal.paintWhiteAlpha * 0.78}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-1}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

interface NormalizedMarkingsBundle {
  markings: TwMarkingItem[];
  synthCrosswalks: Array<{ x: number; y: number; heading: number; width: number }>;
}

/**
 * Enforces Rule 1 (Neihu/Zuoying intersection sequence: Car Stop Line 0.35m -> Scooter Stop Box 2.80m
 * -> Zebra Crosswalk 3.80m -> Intersection Conflict Square, and Two-Stage Turn Box 2.4m x 4.5m in inner
 * right corner directly ahead of cross-street crosswalk facing cross-street green launch direction)
 * and Rule 5 (Pedestrian Refuge Island ONLY on >= 4-lane divided wide arterials, width >= 11.5m).
 */
function normalizeTaiwanMarkings(roadGeometry: RoadGeometry): NormalizedMarkingsBundle {
  const rawMarkings = roadGeometry.tw_markings ?? [];
  const crosswalks = roadGeometry.crosswalks ?? [];
  const bounds = roadGeometry.bounds;
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const isMultiLeg = spanY >= 36 && crosswalks.length >= 2;
  const cwHalfDepth = 1.9; // 3.80m zebra crosswalk half-depth
  const boxGap = 0.35;
  const scooterBoxHalfDepth = 1.4; // 2.80m scooter stop box half-depth
  const behindCwDist = cwHalfDepth + boxGap + scooterBoxHalfDepth; // 3.65m behind crosswalk center
  const twoStageHalfLen = 2.25; // 4.50m two-stage turn box half-length
  const aheadCwDist = cwHalfDepth + boxGap + twoStageHalfLen; // 4.50m ahead of crosswalk center

  const out: TwMarkingItem[] = [];
  const synthCrosswalks: Array<{ x: number; y: number; heading: number; width: number }> = [];

  // Track which crosswalk approaches already received a scooter stop box
  const coveredApproaches = new Set<string>();

  for (const item of rawMarkings) {
    if (item.kind === 'scooter_stop_box') {
      // Find matching crosswalk along this approach
      let matchedCw = null as (typeof crosswalks)[number] | null;
      let bestDist = Infinity;
      for (const cw of crosswalks) {
        const d = Math.hypot(cw.x - item.x, cw.y - item.y);
        if (d < 12.0 && d < bestDist) {
          bestDist = d;
          matchedCw = cw;
        }
      }

      if (matchedCw) {
        // Place scooter stop box STRICTLY on the outer (-heading) side behind the crosswalk!
        const c = Math.cos(item.heading);
        const s = Math.sin(item.heading);
        const nx = matchedCw.x - c * behindCwDist;
        const ny = matchedCw.y - s * behindCwDist;
        // Keep lateral offset on the right-hand approach half of the road
        const latOffset =
          -(item.x - matchedCw.x) * s + (item.y - matchedCw.y) * c;
        const halfRoad = Math.max(2.6, (matchedCw.width ?? 6.0) * 0.25);
        const clampedLat =
          Math.abs(latOffset) > 0.4
            ? Math.sign(latOffset) * Math.min(Math.abs(latOffset), halfRoad)
            : -halfRoad;
        const boxX = nx - s * clampedLat;
        const boxY = ny + c * clampedLat;
        const boxW = Math.min(
          Math.max(item.width ?? halfRoad * 1.9, 3.0),
          Math.max(3.2, (matchedCw.width ?? 6.0) * 0.47)
        );
        coveredApproaches.add(
          `${Math.round(matchedCw.x)},${Math.round(matchedCw.y)},${Math.round(item.heading * 10)}`
        );
        out.push({
          ...item,
          x: boxX,
          y: boxY,
          width: boxW,
          length: 2.8,
        });
      } else {
        // Corridor arterial (e.g. S19/S21/S28): ensure crosswalk sits AHEAD of scooter_stop_box
        const c = Math.cos(item.heading);
        const s = Math.sin(item.heading);
        const roadCenterY = (bounds.minY + bounds.maxY) * 0.5;
        const roadW = Math.max(6.0, Math.min(13.0, spanY - 1.2));
        const cwX = Math.min(bounds.maxX - 9.5, item.x + behindCwDist);
        const boxX = cwX - behindCwDist;
        const synthKey = `${Math.round(cwX)},${Math.round(roadCenterY)}`;
        if (!coveredApproaches.has(`synth:${synthKey}`)) {
          coveredApproaches.add(`synth:${synthKey}`);
          synthCrosswalks.push({
            x: cwX,
            y: roadCenterY,
            heading: item.heading,
            width: roadW,
          });
        }
        out.push({
          ...item,
          x: boxX,
          y: item.y,
          length: 2.8,
        });
      }
      continue;
    }

    if (item.kind === 'two_stage_turn_box') {
      if (isMultiLeg) {
        // Place two-stage turn box in inner right-side corner directly AHEAD of wide cross-street crosswalks
        // (width >= 10m) so it never blocks a narrow 1-lane leg and strictly aligns with cross-street launch!
        const eastCw = crosswalks.find(
          (cw) => Math.abs(Math.cos(cw.heading)) > 0.7 && cw.x > 8 && (cw.width ?? 0) >= 10.0
        );
        const southWideCw = crosswalks.find(
          (cw) => Math.abs(Math.sin(cw.heading)) > 0.7 && cw.y < -5 && (cw.width ?? 0) >= 10.0
        );

        if (eastCw) {
          // NE inner corner directly AHEAD of East-leg crosswalk, facing WEST (PI) launch direction
          out.push({
            ...item,
            id: `${item.id ?? '2stage'}_ne`,
            x: eastCw.x - aheadCwDist,
            y: eastCw.y + Math.min(4.85, (eastCw.width ?? 12.4) * 0.37),
            heading: Math.PI,
            width: 2.4,
            length: 4.5,
            sign_pos: [eastCw.x - 1.2, eastCw.y + (eastCw.width ?? 12.4) * 0.5 + 1.15],
          });
        }
        if (southWideCw) {
          // SE inner corner directly AHEAD of wide South-leg crosswalk, facing NORTH (+PI/2) launch direction
          out.push({
            ...item,
            id: `${item.id ?? '2stage'}_se`,
            x: southWideCw.x + Math.min(4.2, (southWideCw.width ?? 12.0) * 0.34),
            y: southWideCw.y + aheadCwDist,
            heading: Math.PI / 2,
            width: 2.4,
            length: 4.5,
            sign_pos: undefined,
          });
        }
        if (!eastCw && !southWideCw) {
          out.push({ ...item, width: 2.4, length: 4.5, heading: item.heading + Math.PI / 2 });
        }
      } else {
        // Straight corridor arterial (S19/S21/S28): place AHEAD of east crosswalk in right-side inner corner
        // facing cross-street NORTH launch (+PI/2) with long 4.5m edge parallel to cross-street
        const cwX = synthCrosswalks.length > 0 ? synthCrosswalks[0].x : 18.8;
        const boxX = Math.min(bounds.maxX - 3.0, cwX + cwHalfDepth + boxGap + 1.35);
        const boxY = Math.max(bounds.minY + 2.45, Math.min(bounds.maxY - 2.45, -1.0));
        out.push({
          ...item,
          x: boxX,
          y: boxY,
          heading: Math.PI / 2,
          width: 2.4,
          length: 4.5,
          sign_pos: [boxX + 1.7, bounds.minY + 0.4],
        });
      }
      continue;
    }

    out.push(item);
  }

  // On wide multi-leg intersections (e.g. S10, S12), auto-complete matching outer-to-inner
  // Scooter Stop Boxes + 0.35m Car Stop Lines on EVERY crosswalk approach that lacks one!
  if (isMultiLeg && spanX >= 45) {
    for (const cw of crosswalks) {
      const isEastWestArm = Math.abs(Math.cos(cw.heading)) > 0.7;
      if (isEastWestArm) {
        // East arm (x > 0): westbound approach has heading PI, right half is y > 0
        // West arm (x < 0): eastbound approach has heading 0, right half is y < 0
        const approachHeading = cw.x > 0 ? Math.PI : 0;
        const key = `${Math.round(cw.x)},${Math.round(cw.y)},${Math.round(approachHeading * 10)}`;
        if (!coveredApproaches.has(key) && cw.width >= 8.0) {
          coveredApproaches.add(key);
          const dirX = Math.cos(approachHeading);
          const rightY = cw.x > 0 ? cw.width * 0.25 : -cw.width * 0.25;
          out.push({
            id: `TWM_SBOX_AUTO_${cw.x > 0 ? 'E' : 'W'}`,
            kind: 'scooter_stop_box',
            x: cw.x - dirX * behindCwDist,
            y: cw.y + rightY,
            heading: approachHeading,
            width: Math.min(6.2, cw.width * 0.46),
            length: 2.8,
            label: '機車停等區',
          });
        }
      } else {
        // South arm (y < 0): northbound approach has heading +PI/2, right half is x > 0
        const approachHeading = cw.y < 0 ? Math.PI / 2 : -Math.PI / 2;
        const key = `${Math.round(cw.x)},${Math.round(cw.y)},${Math.round(approachHeading * 10)}`;
        if (!coveredApproaches.has(key) && cw.width >= 5.5) {
          coveredApproaches.add(key);
          const dirY = Math.sin(approachHeading);
          const rightX = cw.y < 0 ? cw.width * 0.25 : -cw.width * 0.25;
          out.push({
            id: `TWM_SBOX_AUTO_${cw.y < 0 ? 'S' : 'N'}`,
            kind: 'scooter_stop_box',
            x: cw.x + rightX,
            y: cw.y - dirY * behindCwDist,
            heading: approachHeading,
            width: Math.min(5.6, cw.width * 0.45),
            length: 2.8,
            label: '機車停等區',
          });
        }
      }
    }
  }

  return { markings: out, synthCrosswalks };
}

// ---------------------------------------------------------------------------
// Main Layer Export
// ---------------------------------------------------------------------------

/**
 * Authentic Taiwan road marking & hazard overlay layer at y = 0.009m
 * (between base RoadSurfaceMesh markings at 0.006m and mesh_contact_ao at 0.015m).
 * All textures render at 2048px with anisotropy = 16, depthWrite: false, and polygonOffsetFactor: -1.
 */
export function TaiwanMarkingsLayer({
  roadGeometry,
  theme,
  visible = true,
  overlays,
}: TaiwanMarkingsLayerProps) {
  const normalized = useMemo(
    () => normalizeTaiwanMarkings(roadGeometry),
    [roadGeometry]
  );
  const markings = normalized.markings;
  const synthCrosswalks = normalized.synthCrosswalks;
  const dooringHazards = useMemo(
    () =>
      (roadGeometry.tw_hazards ?? []).filter((h) => h.kind === 'dooring_event'),
    [roadGeometry.tw_hazards]
  );
  const offTrackingHazards = useMemo(
    () =>
      (roadGeometry.tw_hazards ?? []).filter(
        (h) => h.kind === 'off_tracking_blindspot'
      ),
    [roadGeometry.tw_hazards]
  );

  const showOffTracking = Boolean(overlays?.lanes) && offTrackingHazards.length > 0;
  const hasCurbsideCars = (roadGeometry.static_props ?? []).some(
    (p) => p.type === 'sedan' || p.type === 'suv' || p.type === 'taxi'
  );

  if (
    !visible ||
    (markings.length === 0 &&
      synthCrosswalks.length === 0 &&
      dooringHazards.length === 0 &&
      !showOffTracking &&
      !hasCurbsideCars)
  ) {
    return null;
  }

  return (
    <group name="taiwan-markings-layer-root">
      {synthCrosswalks.map((cw, idx) => (
        <SynthesizedZebraCrosswalk
          key={`synth-cw-${idx}`}
          x={cw.x}
          y={cw.y}
          heading={cw.heading}
          width={cw.width}
          theme={theme}
        />
      ))}

      {markings.map((item, idx) => {
        const key = `${item.kind}-${item.id ?? idx}`;
        switch (item.kind) {
          case 'two_stage_turn_box':
            return <TwoStageTurnBox key={key} item={item} theme={theme} />;
          case 'no_motorcycle_lane':
            return <NoMotorcycleLane key={key} item={item} theme={theme} />;
          case 'scooter_stop_box':
            return <ScooterStopBox key={key} item={item} theme={theme} />;
          case 'slow_vehicle_lane':
            return <SlowVehicleLane key={key} item={item} theme={theme} />;
          case 'yellow_box_junction':
            return <YellowBoxJunction key={key} item={item} theme={theme} />;
          case 'green_crosswalk_refuge': {
            // Rule 5 strict gate: ONLY wide >= 4-lane divided arterials (span >= 11.5m) get a concrete refuge island!
            const allowRefugeIsland = (item.width ?? 0) >= 11.5;
            return (
              <GreenCrosswalkRefuge
                key={key}
                item={item}
                theme={theme}
                allowRefugeIsland={allowRefugeIsland}
              />
            );
          }
          case 'offset_left_turn':
            return <OffsetLeftTurn key={key} item={item} theme={theme} />;
          case 'optical_speed_bars':
            return <OpticalSpeedBars key={key} item={item} theme={theme} />;
          case 'reversible_lane':
            return <ReversibleLane key={key} item={item} theme={theme} />;
          case 'divider_gap':
            return <DividerGapIsland key={key} item={item} theme={theme} />;
          case 'rail_tracks':
            return <RailTracksCrossing key={key} item={item} theme={theme} />;
          default:
            return null;
        }
      })}

      {/* Rule 1 curbside parallel parking bay calibration (2.20m x 6.00m strictly aligned to curb) */}
      {hasCurbsideCars && (
        <CurbsideParallelBays
          staticProps={roadGeometry.static_props ?? []}
          theme={theme}
        />
      )}

      {dooringHazards.map((hazard, idx) => (
        <DooringEventPanel
          key={`dooring-${hazard.id ?? idx}`}
          hazard={hazard}
          staticProps={roadGeometry.static_props ?? []}
          theme={theme}
        />
      ))}

      {showOffTracking &&
        offTrackingHazards.map((hazard, idx) => (
          <OffTrackingBlindspotArc
            key={`offtrack-${hazard.id ?? idx}`}
            hazard={hazard}
            theme={theme}
          />
        ))}
    </group>
  );
}
