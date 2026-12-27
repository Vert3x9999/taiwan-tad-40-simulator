import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { Point2D, RoadGeometry, ScenarioMeta, ThemeMode } from '../types/tad';
import { physToThree } from './coords';
import { useSimStore } from '../store/simStore';
import { getParkingBayTexture } from './TaiwanMarkingsLayer';
import { useClonedGlbModel } from './ModelLoader';

export interface TaiwanStructuresRigProps {
  roadGeometry: RoadGeometry;
  scenario: ScenarioMeta;
  theme: ThemeMode;
}

/** Rule 6 hard floor: NO tunnel/underpass structure shorter than 45m is permitted. */
const MIN_LEGAL_TUNNEL_LENGTH_M = 58.0;

// ---------------------------------------------------------------------------
// Cached Crisp 2048px Civil Signage CanvasTextures (anisotropy = 16)
// ---------------------------------------------------------------------------

const structTexCache = new Map<string, THREE.CanvasTexture>();

function getStructTex(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const hit = structTexCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  structTexCache.set(key, tex);
  return tex;
}

/** Authentic Taiwan National Freeway green overhead portal gantry sign (2048x512). */
function getFreewayGantrySignTex(
  leftZh: string,
  leftEn: string,
  rightZh: string,
  rightEn: string,
  routeNum: string
): THREE.CanvasTexture | null {
  return getStructTex(
    `tw_fwy_gantry_${routeNum}_${leftZh}_${rightZh}`,
    2048,
    512,
    (ctx, w, h) => {
      // Taiwan Freeway Bureau dark emerald green
      ctx.fillStyle = '#0D5A37';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#F2F6FA';
      ctx.lineWidth = 18;
      ctx.strokeRect(20, 20, w - 40, h - 40);

      // Vertical divider between mainline & exit ramp
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w * 0.58, 42);
      ctx.lineTo(w * 0.58, h - 42);
      ctx.stroke();

      // Taiwan Freeway plum-blossom route badge (left side)
      const bx = 170;
      const by = 185;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(bx, by, 76, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0D5A37';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(bx, by, 64, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#0D5A37';
      ctx.font = '900 84px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(routeNum, bx, by + 4);

      // Mainline text
      ctx.fillStyle = '#F6F9FC';
      ctx.textAlign = 'left';
      ctx.font = '800 108px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.fillText(leftZh, 285, 172);
      ctx.font = '600 46px "Inter", sans-serif';
      ctx.fillStyle = '#DDEAF0';
      ctx.fillText(leftEn, 288, 268);

      // Straight upward lane arrows along bottom-left
      const drawUpArrow = (ax: number) => {
        ctx.fillStyle = '#F6F9FC';
        ctx.beginPath();
        ctx.moveTo(ax, 332);
        ctx.lineTo(ax + 44, 392);
        ctx.lineTo(ax + 18, 392);
        ctx.lineTo(ax + 18, 456);
        ctx.lineTo(ax - 18, 456);
        ctx.lineTo(ax - 18, 392);
        ctx.lineTo(ax - 44, 392);
        ctx.closePath();
        ctx.fill();
      };
      drawUpArrow(420);
      drawUpArrow(780);

      // Right exit panel
      ctx.fillStyle = '#F6F9FC';
      ctx.textAlign = 'left';
      ctx.font = '800 94px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.fillText(rightZh, w * 0.62, 170);
      ctx.font = '600 44px "Inter", sans-serif';
      ctx.fillStyle = '#DDEAF0';
      ctx.fillText(rightEn, w * 0.62, 262);

      // Diagonal exit arrow (↗)
      ctx.save();
      ctx.translate(w * 0.78, 394);
      ctx.rotate(Math.PI / 5);
      ctx.fillStyle = '#F6F9FC';
      ctx.beginPath();
      ctx.moveTo(0, -64);
      ctx.lineTo(44, -6);
      ctx.lineTo(18, -6);
      ctx.lineTo(18, 56);
      ctx.lineTo(-18, 56);
      ctx.lineTo(-18, -6);
      ctx.lineTo(-44, -6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  );
}

/** Taiwan tunnel portal green name plaque + 4.6m clearance badge. */
function getTunnelPlaqueTex(nameZh: string, nameEn: string): THREE.CanvasTexture | null {
  return getStructTex(`tw_tunnel_plaque_${nameZh}`, 1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0D5A37';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#F2F6FA';
    ctx.lineWidth = 14;
    ctx.strokeRect(14, 14, w - 28, h - 28);

    ctx.fillStyle = '#F6F9FC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 96px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(nameZh, w * 0.42, h * 0.42);
    ctx.font = '600 38px "Inter", sans-serif';
    ctx.fillStyle = '#DAE8F0';
    ctx.fillText(nameEn, w * 0.42, h * 0.77);

    // Yellow-black 4.6m clearance badge on right
    ctx.fillStyle = '#F2C037';
    ctx.beginPath();
    ctx.arc(w * 0.84, h * 0.5, 76, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#C8322B';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.fillStyle = '#14171D';
    ctx.font = '900 46px "Inter", sans-serif';
    ctx.fillText('4.6m', w * 0.84, h * 0.52);
  });
}

/** Yellow-black diagonal hazard stripe texture for garage columns, crash cushions & ramp guardwalls. */
function getHazardStripeTex(): THREE.CanvasTexture | null {
  return getStructTex('tw_hazard_chevron_512', 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1A1E26';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#E0AF34';
    const step = 64;
    for (let x = -h; x < w + h; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + step, 0);
      ctx.lineTo(x + step - h * 0.65, h);
      ctx.lineTo(x - h * 0.65, h);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/** Taiwan underground garage numbered column plaque (e.g., B1-A1, B1-A2). */
function getGarageColumnLabelTex(label: string): THREE.CanvasTexture | null {
  return getStructTex(`tw_garage_col_${label}`, 512, 512, (ctx, w, h) => {
    // Upper concrete neutral + green zone band + lower yellow-black hazard wrap
    ctx.fillStyle = '#D5D8DD';
    ctx.fillRect(0, 0, w, h);

    // Green parking zone header
    ctx.fillStyle = '#156A43';
    ctx.fillRect(0, 36, w, 190);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 116px "JetBrains Mono", "Inter", monospace';
    ctx.fillText(label, w * 0.5, 134);

    // Lower yellow-black diagonal hazard band
    ctx.fillStyle = '#191D24';
    ctx.fillRect(0, 260, w, h - 260);
    ctx.fillStyle = '#E0AF34';
    const step = 64;
    for (let x = -256; x < w + 256; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 260);
      ctx.lineTo(x + step, 260);
      ctx.lineTo(x + step - 160, h);
      ctx.lineTo(x - 160, h);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/** Overhead suspended garage clearance beam texture (「限高 2.1M」). */
function getClearanceBarTex(text = '限高 2.1M · 慢行'): THREE.CanvasTexture | null {
  return getStructTex(`tw_clearance_${text}`, 1024, 192, (ctx, w, h) => {
    ctx.fillStyle = '#E0AF34';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#161920';
    // Black hazard end caps
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(i * 44, 0, 22, h);
      ctx.fillRect(w - (i + 1) * 44, 0, 22, h);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(text, w * 0.5, h * 0.52);
  });
}

/** Bridge emergency pull-over bay ground label (「緊急避車帶」). */
function getEmergencyBayTex(theme: ThemeMode): THREE.CanvasTexture | null {
  return getStructTex(`tw_bridge_emerg_bay_${theme}`, 2048, 512, (ctx, w, h) => {
    const paint = theme === 'dark' ? '#D2D8E0' : '#ECEAE2';
    ctx.strokeStyle = paint;
    ctx.fillStyle = paint;
    ctx.lineWidth = 28;
    ctx.strokeRect(26, 26, w - 52, h - 52);

    ctx.font = '800 190px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('緊急避車帶  SOS', w * 0.5, h * 0.52);
  });
}

// ---------------------------------------------------------------------------
// 1. Open Highway Interchange Rig (Rule 6: ZERO fake tunnels; 3.65m + 3.00m shoulder + gore island)
// ---------------------------------------------------------------------------

export function OpenHighwayInterchangeRig({
  roadGeometry,
  scenario,
  theme,
}: {
  roadGeometry: RoadGeometry;
  scenario: ScenarioMeta;
  theme: ThemeMode;
}) {
  const b = roadGeometry.bounds;
  const isFwy3 = scenario.code === 'S15';
  const gantryTex = useMemo(
    () =>
      getFreewayGantrySignTex(
        isFwy3 ? '國道1號 南下' : '市民大道 高架',
        isFwy3 ? 'Freeway 1 South' : 'Expressway Mainline',
        isFwy3 ? '內湖交流道' : '建國北路出口',
        isFwy3 ? 'Neihu Exit 16' : 'Jianguo Exit',
        isFwy3 ? '1' : '3'
      ),
    [isFwy3]
  );
  const hazardTex = useMemo(() => getHazardStripeTex(), []);

  // Build raised triangular gore island mesh from forbidden_zones[0].polygon if present
  const goreApex = useMemo(() => {
    const fz = roadGeometry.forbidden_zones?.[0]?.polygon;
    if (!fz || fz.length < 3) return null;
    // Find rightmost (highest X) vertex as diverging/merging gore nose
    let best: Point2D = fz[0];
    for (const p of fz) {
      if (p[0] > best[0]) best = p;
    }
    return best;
  }, [roadGeometry.forbidden_zones]);

  const spanX = b.maxX - b.minX;
  const topEdgeY = b.maxY;
  const shoulderW = 3.0;
  const gantryX = isFwy3 ? 8.5 : 6.0;
  const gantryCenterY = (topEdgeY + Math.max(b.minY, -4.0)) * 0.5;
  const gantrySpan = Math.max(15.0, topEdgeY - Math.max(b.minY, -4.0) + 2.4);
  const gantryPos = physToThree(gantryX, gantryCenterY, 0);
  const shoulderPos = physToThree((b.minX + b.maxX) * 0.5, topEdgeY + shoulderW * 0.5, 0.002);
  const steelColor = theme === 'dark' ? '#6B7485' : '#6A717E';

  return (
    <group name="tw-open-highway-interchange">
      {/* 3.00m Paved Outer Freeway Emergency Shoulder along north edge + 0.15m solid edge line */}
      <mesh position={shoulderPos} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[spanX, shoulderW]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#242731' : '#B9B8B2'}
          roughness={0.86}
          metalness={0.04}
        />
      </mesh>
      <mesh
        position={physToThree((b.minX + b.maxX) * 0.5, topEdgeY + 0.08, 0.006)}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[spanX, 0.16]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#D4DAE2' : '#F4F3EE'}
          roughness={0.55}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>

      {/* Outer continuous concrete New Jersey barrier backing the 3.00m shoulder */}
      <mesh
        position={physToThree((b.minX + b.maxX) * 0.5, topEdgeY + shoulderW + 0.35, 0.5)}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[spanX, 1.0, 0.65]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#575D6B' : '#BDBBB4'}
          roughness={0.85}
        />
      </mesh>

      {/* Gore Island Crash Cushion Attenuator (黃黑防撞設施) at triangular gore nose */}
      {goreApex && (
        <group position={physToThree(goreApex[0] - 1.4, goreApex[1], 0)}>
          <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.1, 0.9, 1.15]} />
            <meshStandardMaterial
              map={hazardTex ?? undefined}
              roughness={0.52}
              metalness={0.12}
            />
          </mesh>
          {/* Reflective blue-white gore chevron nose sign */}
          <mesh position={[1.15, 1.15, 0]} castShadow>
            <boxGeometry args={[0.08, 0.62, 0.62]} />
            <meshStandardMaterial
              color="#E0AF34"
              emissive="#E0AF34"
              emissiveIntensity={0.35}
              roughness={0.4}
            />
          </mesh>
        </group>
      )}

      {/* Authentic Taiwan Freeway Overhead Green Portal Gantry (2048px sign, clearance 6.0m) */}
      <group position={gantryPos}>
        {/* Twin steel truss portal towers */}
        <mesh position={[0, 3.3, -gantrySpan * 0.5]} castShadow>
          <boxGeometry args={[0.48, 6.6, 0.48]} />
          <meshStandardMaterial color={steelColor} roughness={0.46} metalness={0.62} />
        </mesh>
        <mesh position={[0, 3.3, gantrySpan * 0.5]} castShadow>
          <boxGeometry args={[0.48, 6.6, 0.48]} />
          <meshStandardMaterial color={steelColor} roughness={0.46} metalness={0.62} />
        </mesh>
        {/* Overhead steel truss box beam */}
        <mesh position={[0, 6.45, 0]} castShadow>
          <boxGeometry args={[0.44, 0.56, gantrySpan + 0.5]} />
          <meshStandardMaterial color={steelColor} roughness={0.44} metalness={0.65} />
        </mesh>
        {/* Green Taiwan Freeway Destination Sign Board facing approaching traffic (-X) */}
        <group position={[-0.28, 6.35, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.12, 1.95, Math.min(gantrySpan * 0.62, 8.6)]} />
            <meshStandardMaterial color="#0A452A" roughness={0.55} />
          </mesh>
          <mesh position={[-0.068, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[Math.min(gantrySpan * 0.62, 8.6), 1.92]} />
            <meshStandardMaterial
              map={gantryTex ?? undefined}
              roughness={0.38}
              metalness={0.08}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 2. Real Long Tunnel Structure (Rule 6: STRICTLY >= 58m continuous coverage!)
// ---------------------------------------------------------------------------

export function LongTunnelStructure({
  roadGeometry,
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const b = roadGeometry.bounds;
  const tunnelLen = Math.max(MIN_LEGAL_TUNNEL_LENGTH_M, 58.0); // Strictly >= 55m!
  const portalX = -8.0; // Portal opens cleanly onto open acceleration merge section on S07
  const centerX = portalX - tunnelLen * 0.5;
  const minLaneY = -1.2;
  const maxLaneY = Math.max(b.maxY, 9.6);
  const centerY = (minLaneY + maxLaneY) * 0.5;
  const clearW = Math.max(10.8, maxLaneY - minLaneY + 1.4);
  const clearH = 5.4;

  const plaqueTex = useMemo(
    () => getTunnelPlaqueTex('自強長隧道', 'Ziqiang Tunnel · 58m+'),
    []
  );
  const hazardTex = useMemo(() => getHazardStripeTex(), []);

  const stripOffsets = useMemo(() => {
    const arr: number[] = [];
    for (let x = -tunnelLen * 0.46; x <= tunnelLen * 0.46; x += 4.2) {
      arr.push(x);
    }
    return arr;
  }, [tunnelLen]);

  const pos = physToThree(centerX, centerY, 0);
  const wallColor = theme === 'dark' ? '#3B414E' : '#B5B4AE';
  const liningColor = theme === 'dark' ? '#2A2F3B' : '#9E9E98';

  return (
    <group name="tw-long-tunnel-58m" position={pos}>
      {/* Far (North) solid concrete tunnel lining wall */}
      <mesh position={[0, clearH * 0.5, -(clearW * 0.5 + 0.55)]} castShadow receiveShadow>
        <boxGeometry args={[tunnelLen, clearH, 1.1]} />
        <meshStandardMaterial color={wallColor} roughness={0.86} />
      </mesh>
      {/* Near (South) low architectural cutaway retaining wall (full height near portal, lower inside for 2.5D sightlines) */}
      <mesh position={[tunnelLen * 0.38, clearH * 0.5, clearW * 0.5 + 0.55]} castShadow receiveShadow>
        <boxGeometry args={[tunnelLen * 0.24, clearH, 1.1]} />
        <meshStandardMaterial color={wallColor} roughness={0.86} />
      </mesh>
      <mesh position={[-tunnelLen * 0.12, 1.4, clearW * 0.5 + 0.55]} castShadow receiveShadow>
        <boxGeometry args={[tunnelLen * 0.76, 2.8, 0.95]} />
        <meshStandardMaterial color={liningColor} roughness={0.86} />
      </mesh>

      {/* Portal concrete headwall crown with Taiwan green tunnel plaque */}
      <mesh position={[tunnelLen * 0.5 - 0.6, clearH + 0.75, 0]} castShadow>
        <boxGeometry args={[1.3, 1.6, clearW + 2.4]} />
        <meshStandardMaterial color={wallColor} roughness={0.82} />
      </mesh>
      {/* Green Taiwan Tunnel Name Plaque facing exit side (+X) */}
      <mesh position={[tunnelLen * 0.5 + 0.08, clearH + 0.78, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[5.4, 1.25]} />
        <meshStandardMaterial map={plaqueTex ?? undefined} roughness={0.42} />
      </mesh>
      {/* Yellow-black portal cheek hazard plates */}
      {[-clearW * 0.5 - 0.1, clearW * 0.5 + 0.1].map((zOff, idx) => (
        <mesh key={idx} position={[tunnelLen * 0.5 + 0.06, 1.35, zOff]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[0.85, 2.4]} />
          <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.5} />
        </mesh>
      ))}

      {/* Continuous structural roof canopy (semi-translucent architectural deck so 2.5D view tracks traffic inside) */}
      <mesh position={[0, clearH + 0.14, 0]}>
        <boxGeometry args={[tunnelLen, 0.22, clearW + 1.6]} />
        <meshStandardMaterial
          color={liningColor}
          transparent
          opacity={0.34}
          roughness={0.85}
          depthWrite={false}
        />
      </mesh>

      {/* Continuous overhead linear ceiling LED tunnel lighting fixtures every 4.2m */}
      {stripOffsets.map((xOff, idx) => (
        <group key={idx} position={[xOff, clearH - 0.06, 0]}>
          <mesh position={[0, 0, -clearW * 0.24]}>
            <boxGeometry args={[2.6, 0.08, 0.2]} />
            <meshStandardMaterial
              color="#FFF4DC"
              emissive="#FFE1A8"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0, clearW * 0.24]}>
            <boxGeometry args={[2.6, 0.08, 0.2]} />
            <meshStandardMaterial
              color="#FFF4DC"
              emissive="#FFE1A8"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Portal luminance transition interior shading */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-4.0, 0.005, 0]}>
        <planeGeometry args={[tunnelLen - 4.0, clearW]} />
        <meshBasicMaterial color="#05070E" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      <pointLight position={[tunnelLen * 0.35, clearH - 0.6, 0]} color="#FFE7C4" intensity={18} distance={26} decay={2} />
    </group>
  );
}

// ---------------------------------------------------------------------------
// 3. Long River Bridge Structure (Rule 8: 里嶺大橋型 — piers, car/scooter barrier, emergency bay)
// ---------------------------------------------------------------------------

export function LongRiverBridgeStructure({
  position = [0, 0, 0],
  length = 48.0,
  width = 14.2,
  theme = 'dark',
}: {
  position?: [number, number, number];
  length?: number;
  width?: number;
  theme?: ThemeMode;
}) {
  const emergBayTex = useMemo(() => getEmergencyBayTex(theme), [theme]);
  const hazardTex = useMemo(() => getHazardStripeTex(), []);
  const deckColor = theme === 'dark' ? '#252933' : '#96989E';
  const concreteColor = theme === 'dark' ? '#586070' : '#C6C3BB';
  const steelColor = theme === 'dark' ? '#7D8798' : '#737B88';
  const riverColor = theme === 'dark' ? '#131D2B' : '#7E9BB0';

  const pierXOffsets = [-length * 0.34, 0, length * 0.34];
  const lampXOffsets = [-length * 0.38, -length * 0.13, length * 0.13, length * 0.38];

  return (
    <group name="tw-long-river-bridge" position={position}>
      {/* Deep slate river surface beneath the bridge piers */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -5.2, 0]} receiveShadow>
        <planeGeometry args={[length + 14, width + 22]} />
        <meshStandardMaterial
          color={riverColor}
          roughness={0.18}
          metalness={0.35}
        />
      </mesh>

      {/* Prestressed box-girder bridge deck */}
      <mesh position={[0, -0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, 0.9, width]} />
        <meshStandardMaterial color={concreteColor} roughness={0.86} />
      </mesh>
      {/* Asphalt bridge wearing surface (y = 0.000m) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
        <planeGeometry args={[length, width - 0.9]} />
        <meshStandardMaterial color={deckColor} roughness={0.8} metalness={0.05} />
      </mesh>

      {/* Reinforced concrete twin cylindrical river piers & pier caps */}
      {pierXOffsets.map((px, idx) => (
        <group key={idx} position={[px, 0, 0]}>
          <mesh position={[0, -1.25, 0]} castShadow>
            <boxGeometry args={[1.45, 0.72, width - 1.2]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
          <mesh position={[0, -3.45, -width * 0.28]} castShadow>
            <cylinderGeometry args={[0.72, 0.82, 4.2, 16]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
          <mesh position={[0, -3.45, width * 0.28]} castShadow>
            <cylinderGeometry args={[0.72, 0.82, 4.2, 16]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
        </group>
      ))}

      {/* Physical Car / Scooter Divider Guardrail (汽機車實體分隔護欄) separating fast lanes & 2.2m scooter lane */}
      <group position={[0, 0, width * 0.24]}>
        <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
          <boxGeometry args={[length - 0.6, 0.52, 0.34]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        <mesh position={[0, 0.68, 0]} castShadow>
          <boxGeometry args={[length - 0.6, 0.22, 0.14]} />
          <meshStandardMaterial color={steelColor} roughness={0.42} metalness={0.68} />
        </mesh>
      </group>

      {/* Outer concrete bridge parapets + steel wind-railing */}
      {[-width * 0.5 + 0.22, width * 0.5 - 0.22].map((zOff, idx) => (
        <group key={idx} position={[0, 0, zOff]}>
          <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
            <boxGeometry args={[length, 0.96, 0.42]} />
            <meshStandardMaterial color={concreteColor} roughness={0.84} />
          </mesh>
          <mesh position={[0, 1.16, 0]}>
            <boxGeometry args={[length, 0.08, 0.08]} />
            <meshStandardMaterial color={steelColor} roughness={0.42} metalness={0.68} />
          </mesh>
        </group>
      ))}

      {/* Bridge Deck Emergency Pull-Over Bay (橋上緊急避車帶, widened +3.00m on north side) */}
      <group position={[2.5, 0, -(width * 0.5 + 1.5)]}>
        <mesh position={[0, -0.45, 0]} castShadow receiveShadow>
          <boxGeometry args={[14.0, 0.9, 3.0]} />
          <meshStandardMaterial color={concreteColor} roughness={0.86} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} receiveShadow>
          <planeGeometry args={[13.6, 2.75]} />
          <meshStandardMaterial color={deckColor} roughness={0.8} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.009, 0]}>
          <planeGeometry args={[10.5, 2.25]} />
          <meshBasicMaterial
            map={emergBayTex ?? undefined}
            transparent
            opacity={0.86}
            depthWrite={false}
          />
        </mesh>
        {/* Outer safety parapet & orange SOS emergency telephone kiosk */}
        <mesh position={[0, 0.48, -1.35]} castShadow>
          <boxGeometry args={[14.0, 0.96, 0.34]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        <mesh position={[0, 1.25, -1.05]} castShadow>
          <boxGeometry args={[0.42, 1.1, 0.34]} />
          <meshStandardMaterial color="#E06D2B" roughness={0.48} />
        </mesh>
        <mesh position={[-6.7, 0.52, -0.1]} castShadow>
          <boxGeometry args={[0.45, 0.92, 0.65]} />
          <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.5} />
        </mesh>
      </group>

      {/* Transverse steel expansion joints */}
      {[-length * 0.47, length * 0.47].map((jx, idx) => (
        <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[jx, 0.007, 0]}>
          <planeGeometry args={[0.32, width - 0.9]} />
          <meshStandardMaterial color={steelColor} roughness={0.38} metalness={0.72} />
        </mesh>
      ))}

      {/* Tall tapered aluminum bridge light masts */}
      {lampXOffsets.map((lx, idx) => (
        <group key={idx} position={[lx, 0.95, -(width * 0.5 - 0.22)]}>
          <mesh position={[0, 2.8, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.095, 5.6, 8]} />
            <meshStandardMaterial color={steelColor} roughness={0.45} metalness={0.62} />
          </mesh>
          <mesh position={[0, 5.5, 0.8]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.04, 0.05, 1.6, 8]} />
            <meshStandardMaterial color={steelColor} roughness={0.45} metalness={0.62} />
          </mesh>
          <mesh position={[0, 5.45, 1.55]}>
            <boxGeometry args={[0.42, 0.09, 0.22]} />
            <meshStandardMaterial
              color="#FFF0D2"
              emissive="#FFE1A6"
              emissiveIntensity={1.45}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// 4. Spiral Multi-Story Parking Ramp (Rule 9: 旋轉式立體停車場 — helical ramp, guardwalls, mirrors)
// ---------------------------------------------------------------------------

function buildHelicalRibbonGeometry(
  innerR: number,
  outerR: number,
  totalTurns: number,
  risePerTurn: number,
  segments: number,
  thickness: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ang = t * totalTurns * Math.PI * 2;
    const y = t * totalTurns * risePerTurn;
    const c = Math.cos(ang);
    const s = Math.sin(ang);

    // 4 vertices per cross-section: top-inner, top-outer, bot-inner, bot-outer
    positions.push(
      innerR * c, y, -innerR * s,
      outerR * c, y, -outerR * s,
      innerR * c, y - thickness, -innerR * s,
      outerR * c, y - thickness, -outerR * s
    );

    if (i < segments) {
      const a = i * 4;
      const b = (i + 1) * 4;
      // Top driving surface
      indices.push(a + 0, a + 1, b + 0, b + 0, a + 1, b + 1);
      // Bottom soffit
      indices.push(a + 2, b + 2, a + 3, b + 2, b + 3, a + 3);
      // Outer fascia
      indices.push(a + 1, a + 3, b + 1, b + 1, a + 3, b + 3);
      // Inner fascia
      indices.push(a + 0, b + 0, a + 2, b + 0, b + 2, a + 2);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function SpiralParkingRampStructure({
  position = [0, 0, 0],
  innerR = 5.4,
  outerR = 10.6,
  turns = 1.15,
  risePerTurn = 3.5,
  theme = 'dark',
}: {
  position?: [number, number, number];
  innerR?: number;
  outerR?: number;
  turns?: number;
  risePerTurn?: number;
  theme?: ThemeMode;
}) {
  const hazardTex = useMemo(() => getHazardStripeTex(), []);
  const clearTex = useMemo(() => getClearanceBarTex('限高 2.1M · 螺旋車道'), []);

  const geoms = useMemo(() => {
    const segs = 72;
    const deck = buildHelicalRibbonGeometry(innerR, outerR, turns, risePerTurn, segs, 0.34);
    const outerWall = buildHelicalRibbonGeometry(
      outerR - 0.32,
      outerR + 0.04,
      turns,
      risePerTurn,
      segs,
      -1.08
    );
    const innerWall = buildHelicalRibbonGeometry(
      innerR - 0.04,
      innerR + 0.32,
      turns,
      risePerTurn,
      segs,
      -1.05
    );
    return { deck, outerWall, innerWall };
  }, [innerR, outerR, turns, risePerTurn]);

  useEffect(
    () => () => {
      geoms.deck.dispose();
      geoms.outerWall.dispose();
      geoms.innerWall.dispose();
    },
    [geoms]
  );

  const deckColor = theme === 'dark' ? '#2A2E38' : '#9B9B96';
  const concreteColor = theme === 'dark' ? '#586070' : '#CBC7BE';

  // Radial concrete support columns + blind-corner stainless convex safety mirrors
  const mirrorAngles = [Math.PI * 0.35, Math.PI * 0.95, Math.PI * 1.55];

  return (
    <group name="tw-spiral-parking-ramp" position={position}>
      {/* Central concrete structural core shaft */}
      <mesh position={[0, (turns * risePerTurn) * 0.5 + 0.4, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[innerR - 0.06, innerR - 0.06, turns * risePerTurn + 1.2, 32]} />
        <meshStandardMaterial color={concreteColor} roughness={0.86} />
      </mesh>
      {/* Yellow-black lower hazard stripe ring on blind inner core */}
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[innerR + 0.02, innerR + 0.02, 0.65, 32, 1, true]} />
        <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.5} />
      </mesh>

      {/* Continuous helical concrete driving ramp + curved inner/outer crash guardwalls */}
      <mesh geometry={geoms.deck} castShadow receiveShadow>
        <meshStandardMaterial color={deckColor} roughness={0.82} />
      </mesh>
      <mesh geometry={geoms.outerWall} castShadow receiveShadow>
        <meshStandardMaterial color={concreteColor} roughness={0.84} />
      </mesh>
      <mesh geometry={geoms.innerWall} castShadow receiveShadow>
        <meshStandardMaterial color={concreteColor} roughness={0.84} />
      </mesh>

      {/* Outer perimeter structural support piers */}
      {[0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].map((ang, idx) => (
        <mesh
          key={idx}
          position={[
            Math.cos(ang) * (outerR + 0.12),
            (turns * risePerTurn) * 0.5,
            -Math.sin(ang) * (outerR + 0.12),
          ]}
          castShadow
        >
          <boxGeometry args={[0.62, turns * risePerTurn + 0.6, 0.62]} />
          <meshStandardMaterial color={concreteColor} roughness={0.86} />
        </mesh>
      ))}

      {/* Blind-corner convex safety mirrors (凸面鏡) mounted along helical inner turns */}
      {mirrorAngles.map((ang, idx) => {
        const y = (ang / (Math.PI * 2)) * risePerTurn + 2.05;
        const r = innerR + 0.22;
        return (
          <group
            key={idx}
            position={[Math.cos(ang) * r, y, -Math.sin(ang) * r]}
            rotation={[0, ang + Math.PI * 0.35, 0]}
          >
            <mesh castShadow>
              <sphereGeometry args={[0.48, 16, 14]} />
              <meshStandardMaterial color="#D9532F" roughness={0.48} />
            </mesh>
            <mesh position={[0.14, 0, 0]}>
              <sphereGeometry args={[0.42, 16, 14]} />
              <meshStandardMaterial color="#E6F0FA" roughness={0.05} metalness={0.95} />
            </mesh>
          </group>
        );
      })}

      {/* Entry clearance bar (限高 2.1M) */}
      <group position={[(innerR + outerR) * 0.5, 2.35, 0.6]}>
        <mesh castShadow>
          <boxGeometry args={[outerR - innerR - 0.6, 0.32, 0.1]} />
          <meshStandardMaterial map={clearTex ?? undefined} roughness={0.42} />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 5. Surface Parking Lot Structure (Rule 9: 2.50m x 5.50m bays + concrete wheel stops)
// ---------------------------------------------------------------------------

export function SurfaceParkingLotStructure({
  position = [0, 0, 0],
  bayCount = 5,
  theme = 'dark',
}: {
  position?: [number, number, number];
  bayCount?: number;
  theme?: ThemeMode;
}) {
  const bayTex = useMemo(() => getParkingBayTexture(theme, 'perpendicular'), [theme]);
  const bayW = 2.5; // Rule 9 exact standard surface parking width
  const bayL = 5.5; // Rule 9 exact standard surface parking length
  const totalW = bayCount * bayW;
  const wheelStopColor = theme === 'dark' ? '#8E94A0' : '#B5B2AA';

  return (
    <group name="tw-surface-parking-lot" position={position}>
      {/* Paved parking lot bay apron + 6.0m driving aisle */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 2.6]} receiveShadow>
        <planeGeometry args={[totalW + 2.4, bayL + 6.4]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#242731' : '#B8B7B1'}
          roughness={0.86}
        />
      </mesh>

      {Array.from({ length: bayCount }).map((_, idx) => {
        const bx = -totalW * 0.5 + bayW * 0.5 + idx * bayW;
        return (
          <group key={idx} position={[bx, 0, 0]}>
            {/* Crisp 2048px 2.50m x 5.50m perpendicular bay line strictly aligned to curb */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.009, 0]} renderOrder={1}>
              <planeGeometry args={[bayW, bayL]} />
              <meshBasicMaterial
                map={bayTex ?? undefined}
                transparent
                opacity={0.86}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
              />
            </mesh>
            {/* Beveled concrete wheel stop (輪擋: 1.80m x 0.16m x 0.13m, 0.85m from rear line) */}
            <mesh position={[0, 0.065, -bayL * 0.5 + 0.85]} castShadow receiveShadow>
              <boxGeometry args={[1.8, 0.13, 0.16]} />
              <meshStandardMaterial color={wheelStopColor} roughness={0.85} />
            </mesh>
            {/* Yellow reflective end-caps on wheel stop */}
            {[-0.78, 0.78].map((sx, si) => (
              <mesh key={si} position={[sx, 0.07, -bayL * 0.5 + 0.85]}>
                <boxGeometry args={[0.24, 0.136, 0.168]} />
                <meshStandardMaterial color="#D9A832" roughness={0.5} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------------------
// 6. Underground Garage Structure (Rule 9: barrier gate, clearance bar, B1 numbered columns, epoxy bays)
// ---------------------------------------------------------------------------

export function UndergroundGarageStructure({
  roadGeometry,
  position,
  theme = 'dark',
}: {
  roadGeometry?: RoadGeometry;
  position?: [number, number, number];
  theme?: ThemeMode;
}) {
  const boomPivotRef = useRef<THREE.Group>(null);
  const clearTex = useMemo(() => getClearanceBarTex('限高 2.1M · B1 地下停車場'), []);
  const hazardTex = useMemo(() => getHazardStripeTex(), []);
  const bayTex = useMemo(() => getParkingBayTexture(theme, 'perpendicular'), [theme]);

  const colTextures = useMemo(
    () => ['B1-A1', 'B1-A2', 'B1-A3', 'B1-B1', 'B1-B2', 'B1-B3'].map((l) => getGarageColumnLabelTex(l)),
    []
  );

  // Animate parking barrier gate arm smoothly raising/lowering in simulation time
  useFrame(() => {
    if (!boomPivotRef.current) return;
    const t = useSimStore.getState().liveFrame?.t ?? 0;
    const open = t >= 1.5 && t <= 11.5;
    const targetZ = open ? Math.PI * 0.44 : 0.02;
    boomPivotRef.current.rotation.x += (targetZ - boomPivotRef.current.rotation.x) * 0.12;
  });

  // Derive gate & column positions from S35 roadGeometry when mounted in scenario mode
  const layout = useMemo(() => {
    if (roadGeometry) {
      const b = roadGeometry.bounds;
      const pillars = (roadGeometry.static_props ?? []).filter((p) => p.type === 'garage_pillar');
      return {
        gatePos: physToThree(b.minX + 5.5, -2.9, 0) as [number, number, number],
        beamPos: physToThree(b.minX + 4.2, -0.2, 0) as [number, number, number],
        beamSpan: 8.4,
        pillars: pillars.map((p, i) => ({
          pos: physToThree(p.x, p.y, 0) as [number, number, number],
          idx: i,
        })),
        lightSpanX: b.maxX - b.minX - 6,
        centerPos: physToThree((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, 0) as [number, number, number],
        isStandalone: false,
      };
    }
    return {
      gatePos: [-7.0, 0, 2.2] as [number, number, number],
      beamPos: [-7.0, 0, 0] as [number, number, number],
      beamSpan: 7.4,
      pillars: [
        { pos: [-2.2, 0, -4.2] as [number, number, number], idx: 0 },
        { pos: [3.2, 0, -4.2] as [number, number, number], idx: 1 },
        { pos: [8.6, 0, -4.2] as [number, number, number], idx: 2 },
        { pos: [-2.2, 0, 4.2] as [number, number, number], idx: 3 },
        { pos: [3.2, 0, 4.2] as [number, number, number], idx: 4 },
        { pos: [8.6, 0, 4.2] as [number, number, number], idx: 5 },
      ],
      lightSpanX: 18,
      centerPos: [1.5, 0, 0] as [number, number, number],
      isStandalone: true,
    };
  }, [roadGeometry]);

  const concreteColor = theme === 'dark' ? '#4C5260' : '#BFBDB6';
  const epoxyColor = theme === 'dark' ? '#1E252D' : '#899199';

  return (
    <group name="tw-underground-garage" position={position ?? [0, 0, 0]}>
      {/* Epoxy floor slab in standalone showcase mode */}
      {layout.isStandalone && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.5, 0.001, 0]} receiveShadow>
          <planeGeometry args={[21, 11.5]} />
          <meshStandardMaterial color={epoxyColor} roughness={0.34} metalness={0.12} />
        </mesh>
      )}

      {/* Suspended yellow-black clearance bar (限高 2.1M) across ramp throat */}
      <group position={layout.beamPos}>
        <mesh position={[0, 1.8, -layout.beamSpan * 0.5]} castShadow>
          <boxGeometry args={[0.35, 3.6, 0.35]} />
          <meshStandardMaterial color={concreteColor} roughness={0.85} />
        </mesh>
        <mesh position={[0, 1.8, layout.beamSpan * 0.5]} castShadow>
          <boxGeometry args={[0.35, 3.6, 0.35]} />
          <meshStandardMaterial color={concreteColor} roughness={0.85} />
        </mesh>
        <mesh position={[0, 3.45, 0]} castShadow>
          <boxGeometry args={[0.28, 0.28, layout.beamSpan + 0.3]} />
          <meshStandardMaterial color={concreteColor} roughness={0.85} />
        </mesh>
        {/* Suspended clearance bar at y = 2.35m */}
        <mesh position={[0, 2.45, 0]} castShadow>
          <boxGeometry args={[0.12, 0.34, layout.beamSpan - 1.2]} />
          <meshStandardMaterial map={clearTex ?? undefined} roughness={0.44} />
        </mesh>
      </group>

      {/* Automated Parking Entry Barrier Gate (柵欄機) + eTag/Ticket Kiosk */}
      <group position={layout.gatePos}>
        {/* Concrete island curb */}
        <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.1, 0.16, 0.72]} />
          <meshStandardMaterial color={concreteColor} roughness={0.86} />
        </mesh>
        {/* Ticket / eTag dispenser kiosk */}
        <mesh position={[-0.55, 0.78, 0]} castShadow>
          <boxGeometry args={[0.42, 1.24, 0.44]} />
          <meshStandardMaterial color="#253447" roughness={0.42} metalness={0.35} />
        </mesh>
        <mesh position={[-0.55, 1.05, -0.23]}>
          <planeGeometry args={[0.26, 0.22]} />
          <meshStandardMaterial
            color="#4AC8FF"
            emissive="#4AC8FF"
            emissiveIntensity={1.5}
            toneMapped={false}
          />
        </mesh>
        {/* Barrier motor housing */}
        <mesh position={[0.45, 0.62, 0]} castShadow>
          <boxGeometry args={[0.4, 0.96, 0.4]} />
          <meshStandardMaterial color="#D99B2A" roughness={0.42} metalness={0.25} />
        </mesh>
        {/* Animated red-white striped barrier boom arm */}
        <group ref={boomPivotRef} position={[0.45, 0.94, -0.22]}>
          <mesh position={[0, 0, -1.6]} castShadow>
            <boxGeometry args={[0.06, 0.1, 3.2]} />
            <meshStandardMaterial color="#E53E38" roughness={0.42} />
          </mesh>
          <mesh position={[0, 0, -0.8]}>
            <boxGeometry args={[0.065, 0.104, 0.65]} />
            <meshStandardMaterial color="#F2F4F8" roughness={0.42} />
          </mesh>
          <mesh position={[0, 0, -2.2]}>
            <boxGeometry args={[0.065, 0.104, 0.65]} />
            <meshStandardMaterial color="#F2F4F8" roughness={0.42} />
          </mesh>
        </group>
      </group>

      {/* Numbered B1 Concrete Structural Column Grid (wrapped with B1-A1..B3 plaques + hazard bands) */}
      {layout.pillars.map((pil) => {
        const tex = colTextures[pil.idx % colTextures.length];
        return (
          <group key={pil.idx} position={pil.pos}>
            <mesh position={[0, 1.55, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.76, 3.1, 0.76]} />
              <meshStandardMaterial
                map={tex ?? undefined}
                roughness={0.68}
                metalness={0.05}
              />
            </mesh>
          </group>
        );
      })}

      {/* Overhead linear garage LED ceiling tube fixtures */}
      {[-0.36, -0.12, 0.12, 0.36].map((frac, idx) => (
        <mesh
          key={idx}
          position={[layout.centerPos[0] + frac * layout.lightSpanX, 3.25, layout.centerPos[2]]}
        >
          <boxGeometry args={[2.2, 0.07, 0.18]} />
          <meshStandardMaterial
            color="#F2F7FF"
            emissive="#DCEBFF"
            emissiveIntensity={1.5}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* Standalone showcase underground bays + wheel stops */}
      {layout.isStandalone &&
        [0.5, 3.1, 5.7].map((bx, idx) => (
          <group key={idx} position={[bx, 0, -1.6]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.009, 0]} renderOrder={1}>
              <planeGeometry args={[2.5, 5.5]} />
              <meshBasicMaterial
                map={bayTex ?? undefined}
                transparent
                opacity={0.85}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0, 0.065, -1.9]} castShadow>
              <boxGeometry args={[1.8, 0.13, 0.16]} />
              <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.65} />
            </mesh>
          </group>
        ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// 7. Road Crash Incident Props (Rule 10: 三角警示牌 + 反光錐陣列 + 雙閃警示燈)
// ---------------------------------------------------------------------------

export function RoadCrashIncidentProps({
  position = [0, 0, 0],
  heading = 0,
}: {
  position?: [number, number, number];
  heading?: number;
}) {
  const strobeRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    if (!strobeRef.current) return;
    const pulse = Math.sin(state.clock.elapsedTime * 7.5) > 0;
    strobeRef.current.emissiveIntensity = pulse ? 2.4 : 0.15;
  });

  // Hollow equilateral red reflective warning triangle geometry
  const triangleGeom = useMemo(() => {
    const outer = new THREE.Shape();
    const rO = 0.34;
    outer.moveTo(0, rO);
    outer.lineTo(-rO * 0.866, -rO * 0.5);
    outer.lineTo(rO * 0.866, -rO * 0.5);
    outer.closePath();

    const hole = new THREE.Path();
    const rI = 0.19;
    hole.moveTo(0, rI);
    hole.lineTo(rI * 0.866, -rI * 0.5);
    hole.lineTo(-rI * 0.866, -rI * 0.5);
    hole.closePath();
    outer.holes.push(hole);

    const g = new THREE.ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: false });
    g.center();
    return g;
  }, []);

  useEffect(() => () => triangleGeom.dispose(), [triangleGeom]);

  return (
    <group name="tw-road-crash-incident-props" position={position} rotation={[0, heading, 0]}>
      {/* Folding Taiwan Red Reflective Warning Triangle (三角警示牌) */}
      <group position={[-6.5, 0, 0]}>
        <mesh position={[0, 0.03, 0]}>
          <boxGeometry args={[0.12, 0.04, 0.52]} />
          <meshStandardMaterial color="#2A2F3A" roughness={0.6} metalness={0.5} />
        </mesh>
        <mesh
          geometry={triangleGeom}
          position={[0, 0.28, 0]}
          rotation={[0, Math.PI / 2, 0]}
          castShadow
        >
          <meshStandardMaterial
            color="#E53935"
            emissive="#FF3B30"
            emissiveIntensity={1.45}
            toneMapped={false}
            roughness={0.28}
          />
        </mesh>
      </group>

      {/* Tapered reflective traffic cone array guiding bypass */}
      {[
        [-5.2, -0.35],
        [-3.8, -0.65],
        [-2.4, -0.95],
        [-1.0, -1.05],
        [0.4, -1.05],
      ].map(([cx, cz], idx) => (
        <group key={idx} position={[cx, 0, cz]}>
          <mesh position={[0, 0.03, 0]} castShadow>
            <boxGeometry args={[0.38, 0.06, 0.38]} />
            <meshStandardMaterial color="#1A1D24" roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.045, 0.145, 0.68, 12]} />
            <meshStandardMaterial color="#E65C26" roughness={0.48} />
          </mesh>
          {/* White retroreflective collar band */}
          <mesh position={[0, 0.48, 0]}>
            <cylinderGeometry args={[0.072, 0.095, 0.14, 12]} />
            <meshStandardMaterial color="#F4F6FA" emissive="#E0E6F0" emissiveIntensity={0.45} />
          </mesh>
        </group>
      ))}

      {/* Portable flashing amber incident beacon tripod */}
      <group position={[-4.8, 0, 0.55]}>
        <mesh position={[0, 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.025, 0.03, 1.0, 8]} />
          <meshStandardMaterial color="#3A404D" roughness={0.5} metalness={0.6} />
        </mesh>
        <mesh position={[0, 1.06, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 0.16, 12]} />
          <meshStandardMaterial
            ref={strobeRef}
            color="#FFB02E"
            emissive="#FF9E1B"
            emissiveIntensity={2.0}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 8. 1:1 Scale Inspection Showcase (?showcase=tw-structures ONLY — zero impact on normal UI!)
// ---------------------------------------------------------------------------

function ScaleReferenceModelY({
  position,
  rotation = [0, 0, 0],
  theme,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  theme: ThemeMode;
}) {
  const model = useClonedGlbModel('ego_sedan', theme, undefined, 'SHOWCASE_EGO');
  return (
    <group position={position} rotation={rotation}>
      <group rotation={[0, Math.PI / 2, 0]}>
        <primitive object={model.scene} />
      </group>
    </group>
  );
}

function ScaleReferenceScooter({
  position,
  rotation = [0, 0, 0],
  theme,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  theme: ThemeMode;
}) {
  const model = useClonedGlbModel('scooter_rider', theme, undefined, 'SHOWCASE_SCOOTER');
  return (
    <group position={position} rotation={rotation}>
      <group rotation={[0, Math.PI / 2, 0]}>
        <primitive object={model.scene} />
      </group>
    </group>
  );
}

export function TaiwanStructuresShowcase({ theme }: { theme: ThemeMode }) {
  return (
    <group name="tw-structures-1to1-showcase">
      {/* Ground drafting plinth */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <planeGeometry args={[180, 140]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#0D0E14' : '#ECEAE4'}
          roughness={0.96}
        />
      </mesh>

      {/* 1. Liling-Type Long River Bridge (back strip, z = -15) */}
      <LongRiverBridgeStructure position={[-2, 0, -16]} length={52} width={13.5} theme={theme} />

      {/* 2. Spiral Multi-Story Parking Ramp (front-left, x = -16, z = 10) */}
      <SpiralParkingRampStructure position={[-17, 0, 10]} innerR={5.0} outerR={9.8} turns={1.15} risePerTurn={3.4} theme={theme} />

      {/* 3. Underground Garage Barrier Gate & B1 Numbered Columns (front-center-right, x = 8, z = 6) */}
      <UndergroundGarageStructure position={[10, 0, 6]} theme={theme} />

      {/* 4. Surface 2.50m x 5.50m Parking Lot with Wheel Stops (front-right, x = 11, z = 19) */}
      <SurfaceParkingLotStructure position={[11, 0, 18]} bayCount={5} theme={theme} />

      {/* 5. Road Crash Incident Warning Triangle & Cones (on bridge emergency bay approach) */}
      <RoadCrashIncidentProps position={[-5, 0.01, -13]} heading={0} />

      {/* 1:1 Scale 2025 Tesla Model Y (4.79m) & Scooter Reference Vehicles across all 3 structures */}
      <Suspense fallback={null}>
        {/* Model Y on Long River Bridge fast lane */}
        <ScaleReferenceModelY position={[4, 0.01, -16.5]} rotation={[0, 0, 0]} theme={theme} />
        {/* Taiwan Scooter in Bridge dedicated outer scooter lane behind physical divider */}
        <ScaleReferenceScooter position={[7, 0.01, -11.3]} rotation={[0, 0, 0]} theme={theme} />
        {/* Model Y climbing upper open deck of Spiral Parking Ramp (100% unoccluded) */}
        <ScaleReferenceModelY
          position={[-17 + 7.4 * Math.cos(Math.PI * 1.35), 2.30, 10 - 7.4 * Math.sin(Math.PI * 1.35)]}
          rotation={[0, Math.PI * 1.35 + Math.PI / 2, 0.08]}
          theme={theme}
        />
        {/* Model Y approaching Underground Garage Barrier Gate */}
        <ScaleReferenceModelY position={[0.2, 0.01, 7.6]} rotation={[0, 0, 0]} theme={theme} />
        {/* Model Y cleanly parked inside 2.50m x 5.50m Surface Parking Bay */}
        <ScaleReferenceModelY position={[11, 0.01, 18.2]} rotation={[0, -Math.PI / 2, 0]} theme={theme} />
      </Suspense>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Main Scenario-Aware Civil Structures Dispatcher
// ---------------------------------------------------------------------------

export function TaiwanStructuresRig({
  roadGeometry,
  scenario,
  theme,
}: TaiwanStructuresRigProps) {
  const code = scenario.code;
  const tpl = (scenario.template_id ?? '').toLowerCase();
  const roadClass = (
    scenario.road_blueprint?.road_class ??
    scenario.road_spec?.road_class ??
    ''
  ).toLowerCase();

  // S07: Real >= 58m Long Tunnel opening onto freeway merge ramp (NEVER a <45m toy box!)
  if (code === 'S07' || tpl.includes('tunnel_portal')) {
    return (
      <group name="tw-structures-s07">
        <LongTunnelStructure roadGeometry={roadGeometry} theme={theme} />
        <OpenHighwayInterchangeRig roadGeometry={roadGeometry} scenario={scenario} theme={theme} />
      </group>
    );
  }

  // S14 / S15: Pure Open Highway Interchange (3.65m lanes + 3.00m shoulder + gore island + green gantry, ZERO tunnel!)
  if (
    code === 'S14' ||
    code === 'S15' ||
    roadClass.includes('freeway') ||
    roadClass.includes('expressway')
  ) {
    return (
      <OpenHighwayInterchangeRig
        roadGeometry={roadGeometry}
        scenario={scenario}
        theme={theme}
      />
    );
  }

  // S35: Authentic Underground Garage (barrier gate + 2.1m clearance bar + B1 numbered columns, ZERO fake tunnel!)
  if (code === 'S35' || roadClass.includes('underground_garage') || tpl.includes('garage')) {
    return (
      <UndergroundGarageStructure
        roadGeometry={roadGeometry}
        theme={theme}
      />
    );
  }

  return null;
}
