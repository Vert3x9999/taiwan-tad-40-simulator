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
    paintWhite: '#ECEAE2',
    paintWhiteAlpha: 0.84,
    yellowBox: '#B8932E',
    yellowBoxAlpha: 0.8,
    greenCrosswalk: '#2B7A5B',
    greenCrosswalkAlpha: 0.82,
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
  tex.anisotropy = 8;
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
  return getCachedTexture(`tw_two_stage_${theme}_${label}`, 512, 512, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;

    // Outer white box border (~0.15m visual width)
    const pad = 22;
    ctx.lineWidth = 22;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    // Subtle inner guide corner ticks
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.45;
    ctx.strokeRect(pad + 26, pad + 26, w - (pad + 26) * 2, h - (pad + 26) * 2);
    ctx.globalAlpha = 1.0;

    // Upright non-mirrored 「待轉區」 facing oncoming traffic
    ctx.font = '700 108px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w * 0.5, h * 0.54);

    // Subtle directional chevron above text indicating queue facing
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.36, h * 0.28);
    ctx.lineTo(w * 0.5, h * 0.19);
    ctx.lineTo(w * 0.64, h * 0.28);
    ctx.stroke();

    applyWornAsphaltWear(ctx, w, h, 17, 0.24);
  });
}

function getTwoStageSignTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_two_stage_sign_${theme}`, 256, 256, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.46;

    ctx.fillStyle = pal.signBlue;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#E6ECF4';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 10, 0, Math.PI * 2);
    ctx.stroke();

    // Two-stage hook-turn arrow graphic
    ctx.strokeStyle = '#E6ECF4';
    ctx.fillStyle = '#E6ECF4';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 38, cy + 56);
    ctx.lineTo(cx + 38, cy - 30);
    ctx.lineTo(cx - 26, cy - 30);
    ctx.stroke();

    // Arrowhead pointing left
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy - 30);
    ctx.lineTo(cx - 12, cy - 54);
    ctx.lineTo(cx - 12, cy - 6);
    ctx.closePath();
    ctx.fill();

    // Waiting box icon bottom-left
    ctx.lineWidth = 8;
    ctx.strokeRect(cx - 52, cy + 16, 44, 34);
  });
}

function getNoMotorcycleTextTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_no_moto_${theme}`, 256, 768, (ctx, w, h) => {
    ctx.fillStyle = pal.paintWhite;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const chars = ['禁', '行', '機', '車'];
    // Vertically elongated Taiwan asphalt characters facing oncoming traffic
    const slotH = h / chars.length;
    for (let i = 0; i < chars.length; i++) {
      ctx.save();
      ctx.translate(w * 0.5, slotH * (i + 0.5));
      ctx.scale(0.88, 1.48);
      ctx.font = '800 112px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }

    applyWornAsphaltWear(ctx, w, h, 31, 0.28);
  });
}

function getScooterStopBoxTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_scooter_stop_${theme}`, 512, 384, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;

    // Outer stop-box perimeter (thick front stop line, side lines, rear recessed car line)
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(14, 22);
    ctx.lineTo(w - 14, 22); // Front stop line
    ctx.stroke();

    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(20, 22);
    ctx.lineTo(20, h - 22);
    ctx.moveTo(w - 20, 22);
    ctx.lineTo(w - 20, h - 22);
    ctx.stroke();

    // Recessed car stop line at rear of scooter box
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(14, h - 22);
    ctx.lineTo(w - 14, h - 22);
    ctx.stroke();

    // Minimalist scooter pictogram + label centered in box
    ctx.font = '700 66px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('機車停等區', w * 0.5, h * 0.52);

    applyWornAsphaltWear(ctx, w, h, 43, 0.26);
  });
}

function getSlowVehicleArrowTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_slow_lane_${theme}`, 256, 512, (ctx, w, h) => {
    ctx.fillStyle = pal.paintWhite;

    // Elongated straight directional priority arrow pointing forward (+Y -> +X in world)
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 42);
    ctx.lineTo(w * 0.78, 178);
    ctx.lineTo(w * 0.61, 178);
    ctx.lineTo(w * 0.61, 464);
    ctx.lineTo(w * 0.39, 464);
    ctx.lineTo(w * 0.39, 178);
    ctx.lineTo(w * 0.22, 178);
    ctx.closePath();
    ctx.fill();

    applyWornAsphaltWear(ctx, w, h, 59, 0.26);
  });
}

function getOffsetLeftArrowTexture(theme: ThemeMode): THREE.CanvasTexture | null {
  const pal = TW_PALETTES[theme];
  return getCachedTexture(`tw_offset_left_${theme}`, 256, 512, (ctx, w, h) => {
    ctx.strokeStyle = pal.paintWhite;
    ctx.fillStyle = pal.paintWhite;
    ctx.lineWidth = 42;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';

    // Stem curving smoothly to driver's left (-X on canvas -> -Z left in world)
    ctx.beginPath();
    ctx.moveTo(w * 0.66, 468);
    ctx.lineTo(w * 0.66, 236);
    ctx.quadraticCurveTo(w * 0.66, 128, w * 0.34, 128);
    ctx.stroke();

    // Left-pointing arrowhead
    ctx.beginPath();
    ctx.moveTo(w * 0.12, 128);
    ctx.lineTo(w * 0.44, 64);
    ctx.lineTo(w * 0.44, 192);
    ctx.closePath();
    ctx.fill();

    applyWornAsphaltWear(ctx, w, h, 71, 0.24);
  });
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

/** Two-stage scooter left-turn box (「待轉區」) + roadside circular blue sign pole. */
function TwoStageTurnBox({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const width = THREE.MathUtils.clamp(item.width ?? 2.4, 2.0, 3.2);
  const length = THREE.MathUtils.clamp(item.length ?? 4.4, 3.2, 6.2);
  const boxTex = useMemo(
    () => getTwoStageTurnBoxTexture(theme, item.label || '待轉區'),
    [theme, item.label]
  );
  const signTex = useMemo(() => getTwoStageSignTexture(theme), [theme]);

  const pos = physToThree(item.x, item.y, MARKING_Y);

  // Roadside pole with blue circular two-stage turn sign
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
      {/* Upright non-mirrored ground marking: outer rotateY(-PI/2) + plane rotateX(-PI/2) */}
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
      <group position={signWorldPos} rotation={[0, item.heading, 0]}>
        <mesh position={[0, 1.35, 0]} castShadow>
          <cylinderGeometry args={[0.038, 0.045, 2.7, 10]} />
          <meshStandardMaterial
            color={pal.poleMetal}
            roughness={0.46}
            metalness={0.62}
          />
        </mesh>
        {/* Sign plate facing oncoming traffic (-X) */}
        <mesh
          position={[-0.05, 2.48, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          castShadow
        >
          <circleGeometry args={[0.32, 24]} />
          <meshStandardMaterial
            map={signTex ?? undefined}
            roughness={0.38}
            metalness={0.12}
          />
        </mesh>
        {/* Metallic sign backing */}
        <mesh position={[-0.042, 2.48, 0]} rotation={[0, Math.PI / 2, 0]}>
          <circleGeometry args={[0.32, 24]} />
          <meshStandardMaterial
            color={pal.poleMetal}
            roughness={0.55}
            metalness={0.55}
          />
        </mesh>
      </group>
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

/** Scooter stop box (2.5–3.5m deep frame behind crosswalk + recessed car stop line). */
function ScooterStopBox({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const depth = THREE.MathUtils.clamp(item.length ?? 3.0, 2.5, 3.6);
  const width = THREE.MathUtils.clamp(item.width ?? 5.2, 2.4, 9.5);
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

/** Recessed green crosswalk + low-poly central pedestrian refuge island (>= 1.8m wide) with chevron bollard. */
function GreenCrosswalkRefuge({
  item,
  theme,
}: {
  item: TwMarkingItem;
  theme: ThemeMode;
}) {
  const pal = TW_PALETTES[theme];
  const length = item.length ?? 3.6;
  const width = item.width ?? 10.5;
  const bollardTex = useMemo(() => getChevronBollardTexture(), []);

  const stripeOffsets = useMemo(() => {
    const stripeW = 0.42;
    const pitch = 0.84;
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
  const refugeW = Math.max(1.8, refuge?.width ?? 1.9);
  const refugeL = Math.max(2.2, refuge?.length ?? Math.min(length + 1.2, 4.8));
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
        {/* Worn white zebra stripes above green backing */}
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

      {/* Low-poly central pedestrian refuge island (>= 1.8m wide) + yellow-black chevron bollards */}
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
// Main Layer Export
// ---------------------------------------------------------------------------

/**
 * Authentic Taiwan road marking & hazard overlay layer at y = 0.009m
 * (between base RoadSurfaceMesh markings at 0.006m and mesh_contact_ao at 0.015m).
 * Renders worn translucent CanvasTextures (zero pure-white plastic glare) with
 * depthWrite: false and polygonOffsetFactor: -1 to eliminate Z-fighting.
 */
export function TaiwanMarkingsLayer({
  roadGeometry,
  theme,
  visible = true,
  overlays,
}: TaiwanMarkingsLayerProps) {
  const markings = roadGeometry.tw_markings ?? [];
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

  if (
    !visible ||
    (markings.length === 0 && dooringHazards.length === 0 && !showOffTracking)
  ) {
    return null;
  }

  return (
    <group name="taiwan-markings-layer-root">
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
          case 'green_crosswalk_refuge':
            return <GreenCrosswalkRefuge key={key} item={item} theme={theme} />;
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
