import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type {
  ClimateProfile,
  RoadGeometry,
  ThemeMode,
  VisualNoiseItem,
} from '../types/tad';
import { physToThree } from './coords';

export interface RoadNoiseLayerProps {
  roadGeometry: RoadGeometry;
  climate: ClimateProfile;
  theme: ThemeMode;
}

/** Authoritative Z-layer elevation: asphalt 0.000 < RoadNoiseLayer 0.004 < base markings 0.006. */
const NOISE_Y = 0.004;

// ---------------------------------------------------------------------------
// Cached Procedural Visual-Noise Textures
// ---------------------------------------------------------------------------

const noiseTexCache = new Map<string, THREE.CanvasTexture>();

function getNoiseTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const hit = noiseTexCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  noiseTexCache.set(key, tex);
  return tex;
}

function getAsphaltPatchTex(theme: ThemeMode): THREE.CanvasTexture | null {
  return getNoiseTexture(`vn_patch_${theme}`, 256, 128, (ctx, w, h) => {
    // Slightly darker fresh utility trench repair with bitumen tar seam edge
    ctx.fillStyle = theme === 'dark' ? 'rgba(18,21,28,0.88)' : 'rgba(98,101,106,0.52)';
    ctx.fillRect(6, 6, w - 12, h - 12);

    ctx.strokeStyle = theme === 'dark' ? 'rgba(9,11,15,0.92)' : 'rgba(64,67,72,0.68)';
    ctx.lineWidth = 6;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    // Subtle aggregate grain variation inside patch
    ctx.fillStyle = theme === 'dark' ? 'rgba(42,47,58,0.28)' : 'rgba(130,133,138,0.22)';
    for (let i = 0; i < 160; i++) {
      const px = ((i * 73) % (w - 20)) + 10;
      const py = ((i * 41) % (h - 20)) + 10;
      ctx.fillRect(px, py, 3, 2);
    }
  });
}

function getManholeCoverTex(): THREE.CanvasTexture | null {
  return getNoiseTexture('vn_manhole_circle', 128, 128, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = '#383D47';
    ctx.beginPath();
    ctx.arc(cx, cy, 58, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#191C22';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 55, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#4F5664';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Radial cast-iron ribs
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
      ctx.lineTo(cx + Math.cos(a) * 50, cy + Math.sin(a) * 50);
      ctx.stroke();
    }
  });
}

function getDrainGrateTex(): THREE.CanvasTexture | null {
  return getNoiseTexture('vn_drain_grate', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#3A404B';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#565D6A';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    ctx.fillStyle = '#111419';
    const slots = 7;
    const pad = 12;
    const gap = 5;
    const slotW = (w - pad * 2 - gap * (slots - 1)) / slots;
    for (let i = 0; i < slots; i++) {
      const sx = pad + i * (slotW + gap);
      ctx.fillRect(sx, 14, slotW, 44);
      ctx.fillRect(sx, 70, slotW, 44);
    }
  });
}

function getWetGhostTex(): THREE.CanvasTexture | null {
  return getNoiseTexture('vn_wet_ghost', 256, 128, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.48);
    grad.addColorStop(0.0, 'rgba(210, 224, 245, 0.55)');
    grad.addColorStop(0.45, 'rgba(180, 200, 228, 0.25)');
    grad.addColorStop(1.0, 'rgba(160, 185, 220, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle longitudinal headlight/marking reflection streaks
    ctx.fillStyle = 'rgba(235, 242, 255, 0.22)';
    ctx.fillRect(w * 0.14, h * 0.34, w * 0.72, h * 0.08);
    ctx.fillRect(w * 0.2, h * 0.58, w * 0.62, h * 0.07);
  });
}

function getBlackedOutMarkingTex(theme: ThemeMode): THREE.CanvasTexture | null {
  return getNoiseTexture(`vn_blacked_out_${theme}`, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = theme === 'dark' ? 'rgba(15,17,22,0.82)' : 'rgba(72,75,82,0.58)';
    ctx.fillRect(4, 10, w - 8, h - 20);
    // Faint scarred remnant of old paint peeking beneath blackout tar
    ctx.fillStyle = theme === 'dark' ? 'rgba(140,146,158,0.16)' : 'rgba(220,220,214,0.22)';
    for (let x = 14; x < w - 24; x += 26) {
      ctx.fillRect(x, 22, 16, 20);
    }
  });
}

function getBridgeShadowStripeTex(): THREE.CanvasTexture | null {
  return getNoiseTexture('vn_bridge_stripe', 64, 128, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(0,0,0,0.0)');
    grad.addColorStop(0.22, 'rgba(0,0,0,0.82)');
    grad.addColorStop(0.78, 'rgba(0,0,0,0.82)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
}

function getRoadSignTex(kind: 'stop' | 'yield'): THREE.CanvasTexture | null {
  return getNoiseTexture(`vn_sign_${kind}`, 128, 128, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    if (kind === 'stop') {
      // Taiwan red octagonal STOP (停)
      const r = 56;
      ctx.fillStyle = '#C93832';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ECEEF2';
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.fillStyle = '#F2F4F7';
      ctx.font = '800 54px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('停', cx, cy + 2);
    } else {
      // Taiwan inverted red-white YIELD triangle (讓)
      ctx.fillStyle = '#F0F2F5';
      ctx.strokeStyle = '#C93832';
      ctx.lineWidth = 11;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(16, 22);
      ctx.lineTo(w - 16, 22);
      ctx.lineTo(cx, h - 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#20242C';
      ctx.font = '800 40px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('讓', cx, cy - 8);
    }
  });
}

// ---------------------------------------------------------------------------
// Instanced Ground Noise Batches (Single draw call per visual noise kind)
// ---------------------------------------------------------------------------

function InstancedGroundPlanes({
  items,
  elevation,
  texture,
  color = '#FFFFFF',
  opacity = 1.0,
  roughness = 0.72,
  metalness = 0.05,
  name,
}: {
  items: { x: number; y: number; heading: number; length: number; width: number }[];
  elevation: number;
  texture: THREE.CanvasTexture | null;
  color?: string;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  name: string;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = items.length;

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || count === 0) return;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scl = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const it = items[i];
      const [px, py, pz] = physToThree(it.x, it.y, elevation);
      pos.set(px, py, pz);
      euler.set(-Math.PI / 2, it.heading, 0, 'YXZ');
      quat.setFromEuler(euler);
      scl.set(it.length, it.width, 1);
      mat.compose(pos, quat, scl);
      mesh.setMatrixAt(i, mat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [items, count, elevation]);

  if (count === 0) return null;

  return (
    <instancedMesh
      key={`${name}-${count}`}
      ref={meshRef}
      args={[undefined, undefined, count]}
      name={name}
      renderOrder={0}
    >
      <planeGeometry args={[1, 1]} />
      <meshStandardMaterial
        map={texture ?? undefined}
        color={color}
        transparent
        opacity={opacity}
        roughness={roughness}
        metalness={metalness}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </instancedMesh>
  );
}

/** Roadside Stop/Yield sign partially overlapped by low-poly tree branch canopy while remaining legible. */
function BranchOccludedSign({
  item,
  theme,
}: {
  item: VisualNoiseItem;
  theme: ThemeMode;
}) {
  const signKind = item.sign_kind === 'stop' ? 'stop' : 'yield';
  const signTex = useMemo(() => getRoadSignTex(signKind), [signKind]);
  const pos = physToThree(item.x, item.y, 0);
  const poleColor = theme === 'dark' ? '#6D7584' : '#6A717E';
  const foliageColor = theme === 'dark' ? '#364A3E' : '#587461';
  const trunkColor = theme === 'dark' ? '#3E3630' : '#6A5B4E';

  return (
    <group
      name={`vn-branch-sign-${item.id ?? signKind}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Signpost */}
      <mesh position={[0, 1.2, 0]} castShadow>
        <cylinderGeometry args={[0.038, 0.045, 2.4, 8]} />
        <meshStandardMaterial color={poleColor} roughness={0.5} metalness={0.55} />
      </mesh>
      {/* Sign plate facing oncoming (-X) */}
      <mesh position={[-0.05, 2.15, 0]} rotation={[0, -Math.PI / 2, 0]} castShadow>
        <planeGeometry args={[0.68, 0.68]} />
        <meshStandardMaterial
          map={signTex ?? undefined}
          transparent
          alphaTest={0.2}
          roughness={0.38}
          metalness={0.08}
        />
      </mesh>
      {/* Adjacent overhanging roadside tree trunk + low-poly branch partially grazing upper-right sign corner */}
      <group position={[0.42, 0, 0.95]}>
        <mesh position={[0, 1.45, 0]} castShadow>
          <cylinderGeometry args={[0.11, 0.16, 2.9, 8]} />
          <meshStandardMaterial color={trunkColor} roughness={0.9} />
        </mesh>
        {/* Main upper canopy */}
        <mesh position={[-0.1, 3.05, -0.22]} castShadow>
          <dodecahedronGeometry args={[1.05, 0]} />
          <meshStandardMaterial color={foliageColor} roughness={0.86} flatShading />
        </mesh>
        {/* Low overhanging twig cluster gently overlapping top-outer edge of sign (legible center kept clear) */}
        <mesh position={[-0.56, 2.46, -0.68]} castShadow>
          <dodecahedronGeometry args={[0.38, 0]} />
          <meshStandardMaterial
            color={foliageColor}
            roughness={0.86}
            flatShading
            transparent
            opacity={0.88}
          />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Main Layer Export
// ---------------------------------------------------------------------------

/**
 * Environmental road-surface visual noise layer at y = 0.004m (strictly above asphalt
 * 0.000m and below base markings 0.006m, depthWrite: false, polygonOffsetFactor: -1).
 */
export function RoadNoiseLayer({
  roadGeometry,
  climate,
  theme,
}: RoadNoiseLayerProps) {
  const items = roadGeometry.visual_noise ?? [];

  const isWet =
    climate.weather === 'light_rain' ||
    climate.weather === 'heavy_downpour' ||
    climate.rain_intensity > 0.1;

  const grouped = useMemo(() => {
    const patches: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const grates: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const manholes: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const wetGhosts: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const blackedOut: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const bridgeStripes: { x: number; y: number; heading: number; length: number; width: number }[] = [];
    const branchSigns: VisualNoiseItem[] = [];

    for (const item of items) {
      switch (item.kind) {
        case 'asphalt_patch':
          patches.push({
            x: item.x,
            y: item.y,
            heading: item.heading,
            length: item.length ?? 4.2,
            width: item.width ?? 2.2,
          });
          break;
        case 'drain_manhole':
          if (item.shape === 'circle') {
            manholes.push({
              x: item.x,
              y: item.y,
              heading: item.heading,
              length: item.length ?? 0.78,
              width: item.width ?? 0.78,
            });
          } else {
            grates.push({
              x: item.x,
              y: item.y,
              heading: item.heading,
              length: item.length ?? 0.9,
              width: item.width ?? 0.55,
            });
          }
          break;
        case 'wet_ghost_reflection':
          wetGhosts.push({
            x: item.x,
            y: item.y,
            heading: item.heading,
            length: item.length ?? 14.0,
            width: item.width ?? 4.8,
          });
          break;
        case 'blacked_out_markings':
          blackedOut.push({
            x: item.x,
            y: item.y,
            heading: item.heading,
            length: item.length ?? 8.5,
            width: item.width ?? 0.35,
          });
          break;
        case 'elevated_bridge_stripes': {
          const count = Math.max(2, Math.min(12, item.count ?? 6));
          const spacing = item.spacing_m ?? 4.5;
          const stripeW = item.width ?? 10.0;
          const stripeLen = Math.max(1.2, spacing * 0.42);
          const c = Math.cos(item.heading);
          const s = Math.sin(item.heading);
          const startAlong = -((count - 1) * spacing) * 0.5;
          for (let i = 0; i < count; i++) {
            const along = startAlong + i * spacing;
            bridgeStripes.push({
              x: item.x + along * c,
              y: item.y + along * s,
              heading: item.heading,
              length: stripeLen,
              width: stripeW,
            });
          }
          break;
        }
        case 'branch_occluded_sign':
          branchSigns.push(item);
          break;
        default:
          break;
      }
    }

    return {
      patches,
      grates,
      manholes,
      wetGhosts,
      blackedOut,
      bridgeStripes,
      branchSigns,
    };
  }, [items]);

  const patchTex = useMemo(() => getAsphaltPatchTex(theme), [theme]);
  const grateTex = useMemo(() => getDrainGrateTex(), []);
  const manholeTex = useMemo(() => getManholeCoverTex(), []);
  const wetGhostTex = useMemo(() => getWetGhostTex(), []);
  const blackOutTex = useMemo(() => getBlackedOutMarkingTex(theme), [theme]);
  const bridgeStripeTex = useMemo(() => getBridgeShadowStripeTex(), []);

  if (items.length === 0) return null;

  return (
    <group name="road-noise-layer-root">
      <InstancedGroundPlanes
        name="vn-asphalt-patches"
        items={grouped.patches}
        elevation={NOISE_Y}
        texture={patchTex}
        opacity={theme === 'dark' ? 0.72 : 0.62}
        roughness={0.44}
        metalness={0.04}
      />

      <InstancedGroundPlanes
        name="vn-drain-grates"
        items={grouped.grates}
        elevation={NOISE_Y + 0.0002}
        texture={grateTex}
        color={theme === 'dark' ? '#9AA3B2' : '#7D828C'}
        opacity={0.92}
        roughness={0.36}
        metalness={0.58}
      />

      <InstancedGroundPlanes
        name="vn-manhole-covers"
        items={grouped.manholes}
        elevation={NOISE_Y + 0.0002}
        texture={manholeTex}
        color={theme === 'dark' ? '#929AA8' : '#7B808A'}
        opacity={0.92}
        roughness={0.4}
        metalness={0.55}
      />

      {isWet && (
        <InstancedGroundPlanes
          name="vn-wet-ghost-reflections"
          items={grouped.wetGhosts}
          elevation={NOISE_Y + 0.0004}
          texture={wetGhostTex}
          color={theme === 'dark' ? '#B9D0EE' : '#D8E3F2'}
          opacity={climate.weather === 'heavy_downpour' ? 0.42 : 0.28}
          roughness={0.08}
          metalness={0.32}
        />
      )}

      <InstancedGroundPlanes
        name="vn-blacked-out-markings"
        items={grouped.blackedOut}
        elevation={NOISE_Y + 0.0003}
        texture={blackOutTex}
        opacity={theme === 'dark' ? 0.62 : 0.52}
        roughness={0.38}
        metalness={0.06}
      />

      <InstancedGroundPlanes
        name="vn-elevated-bridge-stripes"
        items={grouped.bridgeStripes}
        elevation={NOISE_Y + 0.0005}
        texture={bridgeStripeTex}
        color="#05070B"
        opacity={theme === 'dark' ? 0.28 : 0.2}
        roughness={0.95}
        metalness={0}
      />

      {grouped.branchSigns.map((sign, idx) => (
        <BranchOccludedSign
          key={`vn-branch-${sign.id ?? idx}`}
          item={sign}
          theme={theme}
        />
      ))}
    </group>
  );
}
