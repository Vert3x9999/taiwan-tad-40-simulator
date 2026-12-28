import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { Point2D, RoadGeometry, ScenarioMeta, ThemeMode } from '../types/tad';
import { physToThree } from './coords';
import { useSimStore } from '../store/simStore';
import { getParkingBayTexture } from './TaiwanMarkingsLayer';
import { useClonedGlbModel } from './ModelLoader';
import { SpiralParkingStructure } from './SpiralParkingStructure';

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

/** Subtle light-grey painted parking stall number decal (e.g. A01..A12, B01..B12). */
function getStallNumberTex(label: string, theme: ThemeMode): THREE.CanvasTexture | null {
  return getStructTex(`tw_stall_num_${label}_${theme}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = theme === 'dark' ? 'rgba(205,213,225,0.68)' : 'rgba(92,98,108,0.62)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 110px "JetBrains Mono", "Inter", monospace';
    ctx.fillText(label, w * 0.5, h * 0.52);
  });
}

// ---------------------------------------------------------------------------
// 1. Open Highway Interchange Rig (Rule 6: ZERO fake tunnels; 3.65m + 3.00m shoulder + gore island)
// ---------------------------------------------------------------------------

/** Authentic compact off-road Taiwan Freeway Ramp-Metering Pole (匝道儀控燈, red->green release pulse; NOT a street signal!). */
function RampMeterPole({
  posPhys,
  greenAtS,
}: {
  posPhys: Point2D;
  greenAtS: number;
}) {
  const redMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const greenMatRef = useRef<THREE.MeshStandardMaterial | null>(null);

  useFrame(() => {
    const t = useSimStore.getState().liveFrame?.t ?? 0;
    const isGreen = t >= greenAtS;
    if (redMatRef.current) {
      redMatRef.current.emissiveIntensity = isGreen ? 0.08 : 2.1;
      redMatRef.current.color.set(isGreen ? '#3E1A1A' : '#FF3B30');
    }
    if (greenMatRef.current) {
      greenMatRef.current.emissiveIntensity = isGreen ? 2.1 : 0.08;
      greenMatRef.current.color.set(isGreen ? '#24E386' : '#143826');
    }
  });

  const pos3 = physToThree(posPhys[0], posPhys[1], 0);
  return (
    <group position={pos3} rotation={[0, 0.24, 0]} name="tw-ramp-metering-pole">
      {/* Galvanized low-profile ramp meter post strictly off-road */}
      <mesh position={[0, 1.55, 0]} castShadow>
        <cylinderGeometry args={[0.075, 0.09, 3.1, 12]} />
        <meshStandardMaterial color="#6D7686" roughness={0.44} metalness={0.62} />
      </mesh>
      {/* Compact vertical 2-aspect ramp metering head facing approaching ramp traffic (-X) */}
      <mesh position={[0, 2.75, 0]} castShadow>
        <boxGeometry args={[0.26, 0.74, 0.32]} />
        <meshStandardMaterial color="#1C2028" roughness={0.55} />
      </mesh>
      {/* Red lamp (upper) */}
      <mesh position={[-0.135, 2.91, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.1, 0.1, 0.04, 16]} />
        <meshStandardMaterial
          ref={redMatRef}
          color="#FF3B30"
          emissive="#FF3B30"
          emissiveIntensity={2.1}
          toneMapped={false}
        />
      </mesh>
      {/* Green release lamp (lower) */}
      <mesh position={[-0.135, 2.59, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.1, 0.1, 0.04, 16]} />
        <meshStandardMaterial
          ref={greenMatRef}
          color="#143826"
          emissive="#24E386"
          emissiveIntensity={0.08}
          toneMapped={false}
        />
      </mesh>
      {/* Yellow-black ramp-meter warning plaque below head */}
      <mesh position={[-0.11, 2.02, 0]}>
        <boxGeometry args={[0.05, 0.42, 0.36]} />
        <meshStandardMaterial color="#E0AF34" roughness={0.42} />
      </mesh>
    </group>
  );
}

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
  const code = scenario.code;
  const gantryTex = useMemo(() => {
    if (code === 'S15') {
      return getFreewayGantrySignTex(
        '國道1號 南下',
        'Freeway 1 South',
        '鳳山 · 台88 出口',
        'Fengshan / Prov. 88',
        '1'
      );
    }
    if (code === 'S34') {
      return getFreewayGantrySignTex(
        '國道3號 北上',
        'Freeway 3 North',
        '外側事故封閉改道',
        'Outer Lane Closed',
        '3'
      );
    }
    if (code === 'S14') {
      return getFreewayGantrySignTex(
        '國道1號 匝道交維',
        'Ramp Workzone Meter',
        '依儀控綠燈匯流',
        'Metered Merge Ahead',
        '1'
      );
    }
    return getFreewayGantrySignTex(
      '國道1號 南下',
      'Freeway 1 South',
      '內湖交流道',
      'Neihu Exit 16',
      '1'
    );
  }, [code]);
  const hazardTex = useMemo(() => getHazardStripeTex(), []);
  const rampMeterPos = roadGeometry.metadata?.ramp_meter_pos as Point2D | undefined;
  const rampMeterGreenS = Number(roadGeometry.metadata?.ramp_meter_green_s ?? 4.2);

  // Build gore crash-cushion placement ONLY for true gore zones (NEVER on S34 FZ_CRASH_LANE!)
  const goreCushion = useMemo(() => {
    const fz = (roadGeometry.forbidden_zones ?? []).find(
      (z) => z.id === 'FZ_GORE' || z.id === 'FZ_EXIT_GORE'
    );
    const poly = fz?.polygon;
    if (!poly || poly.length < 3) return null;
    const isExitDiverge = fz.id === 'FZ_EXIT_GORE' || code === 'S20' || code === 'S15';
    if (isExitDiverge) {
      // Diverging exit gore points westward (minX): recess attenuator inside triangle clear of both mainline & exit ramp!
      let minX = Infinity;
      let noseY = -0.3;
      for (const p of poly) {
        if (p[0] < minX) {
          minX = p[0];
          noseY = p[1];
        }
      }
      return { x: minX + 4.4, y: noseY - 1.35, dirSign: -1 };
    }
    // Merging on-ramp gore points eastward (maxX): recess attenuator 2.0m inside triangle
    let best: Point2D = poly[0];
    for (const p of poly) {
      if (p[0] > best[0]) best = p;
    }
    return { x: best[0] - 2.0, y: best[1] - 0.55, dirSign: 1 };
  }, [roadGeometry.forbidden_zones, code]);

  const spanX = b.maxX - b.minX;
  const topEdgeY = b.maxY;
  const metaGantryX = Number(roadGeometry.metadata?.gantry_x);
  const gantryX = Number.isFinite(metaGantryX)
    ? metaGantryX
    : code === 'S07'
      ? 14.0
      : code === 'S15' || code === 'S20'
        ? -16.0
        : code === 'S34'
          ? -18.0
          : 12.0;

  // Use authoritative off-road gantry_posts from Python metadata (>= 1.45m clear of drivable & gore) or dynamic scan
  const { gantryCenterY, gantrySpan } = useMemo(() => {
    const posts = roadGeometry.metadata?.gantry_posts as Point2D[] | undefined;
    if (Array.isArray(posts) && posts.length >= 2) {
      const yNorth = Math.max(posts[0][1], posts[1][1]);
      const ySouth = Math.min(posts[0][1], posts[1][1]);
      return {
        gantryCenterY: (yNorth + ySouth) * 0.5,
        gantrySpan: Math.max(14.0, yNorth - ySouth),
      };
    }
    let minY = Infinity;
    let maxY = -Infinity;
    const scanRing = (pts?: Point2D[]) => {
      if (!pts) return;
      for (const [px, py] of pts) {
        if (Math.abs(px - gantryX) <= 12.0) {
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    };
    scanRing(roadGeometry.drivable_polygon);
    for (const fz of roadGeometry.forbidden_zones ?? []) {
      scanRing(fz.polygon);
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
      minY = b.minY;
      maxY = b.maxY;
    }
    const yNorth = Math.max(maxY, topEdgeY) + 1.45;
    const ySouth = minY - 1.45;
    return {
      gantryCenterY: (yNorth + ySouth) * 0.5,
      gantrySpan: Math.max(14.0, yNorth - ySouth),
    };
  }, [roadGeometry.metadata, roadGeometry.drivable_polygon, roadGeometry.forbidden_zones, gantryX, b.minY, b.maxY, topEdgeY]);

  const gantryPos = physToThree(gantryX, gantryCenterY, 0);
  const steelColor = theme === 'dark' ? '#6B7485' : '#6A717E';

  // Compute exact north median barrier edge from drivable_polygon maxY so barrier hugs inner 0.65m strip cleanly
  const northBarrierY = useMemo(() => {
    let maxY = -Infinity;
    for (const [, py] of roadGeometry.drivable_polygon ?? []) {
      if (py > maxY) maxY = py;
    }
    return Number.isFinite(maxY) ? maxY + 0.55 : topEdgeY + 0.65;
  }, [roadGeometry.drivable_polygon, topEdgeY]);

  return (
    <group name="tw-open-highway-interchange">
      {/* Continuous concrete New Jersey median barrier backing driver's LEFT (North) edge strictly outside drivable_polygon */}
      <mesh
        position={physToThree((b.minX + b.maxX) * 0.5, northBarrierY, 0.5)}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[spanX, 1.0, 0.65]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#575D6B' : '#BDBBB4'}
          roughness={0.85}
        />
      </mesh>

      {/* Gore Island Crash Cushion Attenuator (黃黑防撞設施) recessed strictly inside triangular gore nose */}
      {goreCushion && (
        <group position={physToThree(goreCushion.x, goreCushion.y, 0)}>
          <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.0, 0.9, 1.1]} />
            <meshStandardMaterial
              map={hazardTex ?? undefined}
              roughness={0.52}
              metalness={0.12}
            />
          </mesh>
          {/* Reflective yellow-black gore chevron nose sign facing approaching traffic */}
          <mesh position={[goreCushion.dirSign * 1.12, 1.15, 0]} castShadow>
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

      {/* Compact Off-Road Taiwan Ramp-Metering Signal Pole (S14 Ramp Metering Cadence, ZERO street cantilever light!) */}
      {rampMeterPos && Array.isArray(rampMeterPos) && rampMeterPos.length >= 2 && (
        <RampMeterPole posPhys={rampMeterPos} greenAtS={rampMeterGreenS} />
      )}

      {/* Authentic Taiwan Freeway Overhead Green Portal Gantry (2048px sign, clearance 6.15m, towers strictly outside road/ramp) */}
      <group position={gantryPos}>
        {/* Twin steel truss portal towers (strictly outside road edges) */}
        <mesh position={[0, 3.35, -gantrySpan * 0.5]} castShadow>
          <boxGeometry args={[0.48, 6.7, 0.48]} />
          <meshStandardMaterial color={steelColor} roughness={0.46} metalness={0.62} />
        </mesh>
        <mesh position={[0, 3.35, gantrySpan * 0.5]} castShadow>
          <boxGeometry args={[0.48, 6.7, 0.48]} />
          <meshStandardMaterial color={steelColor} roughness={0.46} metalness={0.62} />
        </mesh>
        {/* Overhead steel truss box beam */}
        <mesh position={[0, 6.5, 0]} castShadow>
          <boxGeometry args={[0.44, 0.56, gantrySpan + 0.5]} />
          <meshStandardMaterial color={steelColor} roughness={0.44} metalness={0.65} />
        </mesh>
        {/* Green Taiwan Freeway Destination Sign Board facing approaching traffic (-X) */}
        <group position={[-0.28, 6.4, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.12, 1.95, Math.min(gantrySpan * 0.56, 8.6)]} />
            <meshStandardMaterial color="#0A452A" roughness={0.55} />
          </mesh>
          <mesh position={[-0.068, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[Math.min(gantrySpan * 0.56, 8.6), 1.92]} />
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
// 2. Solid Opaque Arched Long Tunnel Structure (Rule 6: >= 58m concrete vault, ZERO translucent glass/floating bars!)
// ---------------------------------------------------------------------------

function buildArchedTunnelVaultGeometry(
  innerHalfW: number,
  outerHalfW: number,
  wallH: number,
  innerCrownH: number,
  outerCrownH: number,
  tunnelLen: number,
  arcSegs = 28
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Outer arch profile CCW
  shape.moveTo(-outerHalfW, 0);
  shape.lineTo(-outerHalfW, wallH);
  for (let i = 0; i <= arcSegs; i++) {
    const a = Math.PI - (Math.PI * i) / arcSegs;
    shape.lineTo(
      outerHalfW * Math.cos(a),
      wallH + (outerCrownH - wallH) * Math.sin(a)
    );
  }
  shape.lineTo(outerHalfW, 0);
  // Inner bore profile CW
  shape.lineTo(innerHalfW, 0);
  shape.lineTo(innerHalfW, wallH);
  for (let i = 0; i <= arcSegs; i++) {
    const a = (Math.PI * i) / arcSegs;
    shape.lineTo(
      innerHalfW * Math.cos(a),
      wallH + (innerCrownH - wallH) * Math.sin(a)
    );
  }
  shape.lineTo(-innerHalfW, 0);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: tunnelLen,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // Rotate +PI/2 around Y: extrusion +Z -> world +X (0..tunnelLen), shape X -> -Z, shape Y -> +Y!
  geom.rotateY(Math.PI / 2);
  return geom;
}

/**
 * Architectural Cutaway Thick-Walled Solid Concrete Tunnel Vault (P2 Item 4):
 * - Far-side (North, sx = +outerHalfW -> -Z) full vertical wall + curved arch spanning past top crown (0° -> 114°)
 *   sheltering recessed ceiling luminaires inside solid >=0.65m concrete (ZERO floating bars, ZERO translucent glass!)
 * - Near-side (South, sx = -outerHalfW -> +Z) cleanly cut away down to a 1.50m solid concrete safety wall so 2.5D
 *   viewers see unobstructed tile-lined tunnel interior & emerging cars!
 */
function buildCutawayTunnelVaultGeometry(
  innerHalfW: number,
  outerHalfW: number,
  wallH: number,
  innerCrownH: number,
  outerCrownH: number,
  tunnelLen: number,
  cutAngleRad = Math.PI * 0.64,
  arcSegs = 24
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Start at North outer floor (+outerHalfW, 0) -> climb North outer wall -> follow outer arch to cutAngleRad
  shape.moveTo(outerHalfW, 0);
  shape.lineTo(outerHalfW, wallH);
  for (let i = 0; i <= arcSegs; i++) {
    const a = (cutAngleRad * i) / arcSegs;
    shape.lineTo(
      outerHalfW * Math.cos(a),
      wallH + (outerCrownH - wallH) * Math.sin(a)
    );
  }
  // Clean solid radial architectural section cut down to inner arch at cutAngleRad
  for (let i = arcSegs; i >= 0; i--) {
    const a = (cutAngleRad * i) / arcSegs;
    shape.lineTo(
      innerHalfW * Math.cos(a),
      wallH + (innerCrownH - wallH) * Math.sin(a)
    );
  }
  shape.lineTo(innerHalfW, 0);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: tunnelLen,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // rotateY(+PI/2): extrusion +Z -> world +X (0..tunnelLen), shape +X -> -Z (North far side)
  geom.rotateY(Math.PI / 2);
  return geom;
}

export function LongTunnelStructure({
  roadGeometry: _roadGeometry,
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const tunnelLen = Math.max(MIN_LEGAL_TUNNEL_LENGTH_M, 58.0); // Strictly 58m thick-walled solid concrete vault
  const portalHoodLen = 6.2; // Full 360° solid concrete arch collar at tunnel mouth
  const cutawayLen = tunnelLen - portalHoodLen;
  const portalX = -10.0; // Opens cleanly at x = -10.0 onto merge section, completely clearing ramp merge
  const centerY = 3.975; // Inner bore encloses mainline y in [0.00, 7.95]; walls strictly outside at [-0.65, 0.00] & [7.95, 8.60]!
  const innerHalfW = 3.975;
  const outerHalfW = 4.625; // Strictly 0.65m solid concrete wall thickness (>= 0.60m!)
  const wallH = 3.4;
  const innerCrownH = 5.85;
  const outerCrownH = 6.55;

  // Full 360° solid arch portal hood at exit mouth (x_local in [cutawayLen, tunnelLen])
  const portalHoodGeom = useMemo(
    () =>
      buildArchedTunnelVaultGeometry(
        innerHalfW,
        outerHalfW,
        wallH,
        innerCrownH,
        outerCrownH,
        portalHoodLen,
        28
      ),
    [innerHalfW, outerHalfW, wallH, innerCrownH, outerCrownH, portalHoodLen]
  );

  // Thick-walled architectural cutaway vault behind portal hood (far-side wall + full top crown solid!)
  const cutawayVaultGeom = useMemo(
    () =>
      buildCutawayTunnelVaultGeometry(
        innerHalfW,
        outerHalfW,
        wallH,
        innerCrownH,
        outerCrownH,
        cutawayLen,
        Math.PI * 0.64,
        24
      ),
    [innerHalfW, outerHalfW, wallH, innerCrownH, outerCrownH, cutawayLen]
  );

  // Solid architectural concrete portal headwall framing the arch mouth
  const headwallGeom = useMemo(() => {
    const hw = outerHalfW + 0.9;
    const hh = outerCrownH + 1.35;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-innerHalfW, 0);
    hole.lineTo(-innerHalfW, wallH);
    for (let i = 0; i <= 24; i++) {
      const a = Math.PI - (Math.PI * i) / 24;
      hole.lineTo(
        innerHalfW * Math.cos(a),
        wallH + (innerCrownH - wallH) * Math.sin(a)
      );
    }
    hole.lineTo(innerHalfW, 0);
    hole.closePath();
    shape.holes.push(hole);

    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.35, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    return g;
  }, [innerHalfW, outerHalfW, wallH, innerCrownH, outerCrownH]);

  useEffect(() => () => portalHoodGeom.dispose(), [portalHoodGeom]);
  useEffect(() => () => cutawayVaultGeom.dispose(), [cutawayVaultGeom]);
  useEffect(() => () => headwallGeom.dispose(), [headwallGeom]);

  const plaqueTex = useMemo(
    () => getTunnelPlaqueTex('自強隧道', 'Ziqiang Tunnel · 限高 4.6m'),
    []
  );
  const hazardTex = useMemo(() => getHazardStripeTex(), []);

  const luminaireXs = useMemo(() => {
    const arr: number[] = [];
    for (let x = 3.5; x <= tunnelLen - 2.5; x += 5.5) {
      arr.push(x);
    }
    return arr;
  }, [tunnelLen]);

  // Group origin sits at western entrance x = portalX - tunnelLen, centered at centerY
  const originPos = physToThree(portalX - tunnelLen, centerY, 0);
  const shellColor = theme === 'dark' ? '#3B4250' : '#B7B5AE';
  const headwallColor = theme === 'dark' ? '#495060' : '#C6C4BC';
  const cutCapColor = theme === 'dark' ? '#636B7B' : '#A4A29B';
  const tileColor = theme === 'dark' ? '#7B8392' : '#E3E1DB';
  const curbColor = theme === 'dark' ? '#525866' : '#B2B0A9';
  const southWallMidZ = (innerHalfW + outerHalfW) * 0.5; // +Z is South (near side)

  return (
    <group name="tw-long-tunnel-58m" position={originPos}>
      {/* Thick-walled architectural cutaway vault (far/North solid arch + full overhead crown sheltering luminaires) */}
      <mesh geometry={cutawayVaultGeom} castShadow receiveShadow>
        <meshStandardMaterial color={shellColor} roughness={0.86} metalness={0.04} />
      </mesh>

      {/* Near-side (South, +Z) solid 0.65m-thick lower cutaway concrete retaining wall (height 1.50m) */}
      <mesh position={[cutawayLen * 0.5, 0.75, southWallMidZ]} castShadow receiveShadow>
        <boxGeometry args={[cutawayLen, 1.5, outerHalfW - innerHalfW]} />
        <meshStandardMaterial color={shellColor} roughness={0.86} />
      </mesh>
      {/* Crisp architectural section-cut bevel cap atop near-side retaining wall */}
      <mesh position={[cutawayLen * 0.5, 1.52, southWallMidZ]}>
        <boxGeometry args={[cutawayLen, 0.06, outerHalfW - innerHalfW + 0.04]} />
        <meshStandardMaterial color={cutCapColor} roughness={0.72} />
      </mesh>

      {/* Full 360° solid concrete arch portal hood at exit mouth (last 6.2m) */}
      <mesh geometry={portalHoodGeom} position={[cutawayLen, 0, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={shellColor} roughness={0.86} metalness={0.04} />
      </mesh>

      {/* Architectural Concrete Portal Headwall Collar at exit mouth (x_local = tunnelLen) */}
      <mesh geometry={headwallGeom} position={[tunnelLen - 1.25, 0, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={headwallColor} roughness={0.82} />
      </mesh>

      {/* Green Taiwan Tunnel Name & 4.6m Clearance Plaque mounted on solid portal crown (+X face) */}
      <mesh position={[tunnelLen + 0.14, outerCrownH + 0.48, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[5.4, 1.25]} />
        <meshStandardMaterial map={plaqueTex ?? undefined} roughness={0.4} />
      </mesh>

      {/* Yellow-black portal cheek hazard plates flanking tunnel bore */}
      {[-(innerHalfW + 0.45), innerHalfW + 0.45].map((zOff, idx) => (
        <mesh key={idx} position={[tunnelLen + 0.12, 1.45, zOff]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[0.78, 2.5]} />
          <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.48} />
        </mesh>
      ))}

      {/* Interior light-grey ceramic-tile wainscoting + reflective concrete safety curbs along far/North wall & near/South lower wall */}
      <mesh position={[tunnelLen * 0.5, 1.85, -(innerHalfW - 0.04)]}>
        <boxGeometry args={[tunnelLen - 0.4, 2.65, 0.08]} />
        <meshStandardMaterial color={tileColor} roughness={0.38} metalness={0.08} />
      </mesh>
      <mesh position={[tunnelLen * 0.5, 0.92, innerHalfW - 0.04]}>
        <boxGeometry args={[tunnelLen - 0.4, 0.95, 0.08]} />
        <meshStandardMaterial color={tileColor} roughness={0.38} metalness={0.08} />
      </mesh>
      {/* Reflective safety curbs & yellow reflector strips flanking both tunnel walls */}
      {[-(innerHalfW - 0.18), innerHalfW - 0.18].map((zCurb, idx) => (
        <group key={idx}>
          <mesh position={[tunnelLen * 0.5, 0.22, zCurb]} receiveShadow>
            <boxGeometry args={[tunnelLen - 0.2, 0.44, 0.34]} />
            <meshStandardMaterial color={curbColor} roughness={0.84} />
          </mesh>
          <mesh position={[tunnelLen * 0.5, 0.45, zCurb]}>
            <boxGeometry args={[tunnelLen - 0.6, 0.04, 0.1]} />
            <meshStandardMaterial color="#E0AF34" emissive="#D4A028" emissiveIntensity={0.45} roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* Recessed ceiling luminaire housings tucked solidly inside the concrete crown (NEVER floating!) */}
      {luminaireXs.map((lx, idx) => (
        <group key={idx} position={[lx, innerCrownH - 0.18, -0.35]}>
          <mesh position={[0, 0.08, 0]}>
            <boxGeometry args={[2.2, 0.14, 1.15]} />
            <meshStandardMaterial color="#202530" roughness={0.65} metalness={0.3} />
          </mesh>
          <mesh position={[0, -0.01, -0.3]}>
            <boxGeometry args={[1.95, 0.05, 0.16]} />
            <meshStandardMaterial
              color="#FFF4DC"
              emissive="#FFE1A8"
              emissiveIntensity={1.45}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, -0.01, 0.3]}>
            <boxGeometry args={[1.95, 0.05, 0.16]} />
            <meshStandardMaterial
              color="#FFF4DC"
              emissive="#FFE1A8"
              emissiveIntensity={1.45}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Subtle interior luminance transition shadow & portal warm fill light */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[tunnelLen * 0.46, 0.0045, 0]}>
        <planeGeometry args={[tunnelLen - 4.0, innerHalfW * 2 - 0.4]} />
        <meshBasicMaterial color="#05070E" transparent opacity={0.26} depthWrite={false} />
      </mesh>
      <pointLight
        position={[tunnelLen - 4.5, innerCrownH - 0.8, 0]}
        color="#FFE7C4"
        intensity={18}
        distance={24}
        decay={2}
      />
    </group>
  );
}

// ---------------------------------------------------------------------------
// 2B. Authentic Kaohsiung-Pingtung Liling Bridge Structure (S02)
//     2 x 3.25m car lanes + 1 x 2.25m outermost white-line motorcycle lane
//     ZERO physical car/scooter divider barrier, ZERO left-side bay, ZERO traffic lights!
// ---------------------------------------------------------------------------

export function LilingBridgeStructure({
  roadGeometry,
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const b = roadGeometry.bounds;
  const bridgeLen = b.maxX - b.minX + 12.0; // 88m continuous river span
  const centerX = (b.minX + b.maxX) * 0.5;
  const centerY = -0.025; // Carriageway y in [-4.40, +4.35] -> width 8.75m
  const deckW = 9.85; // 8.75m carriageway + north median + south parapet
  const concreteColor = theme === 'dark' ? '#586070' : '#C6C3BB';
  const steelColor = theme === 'dark' ? '#7D8798' : '#737B88';
  const riverColor = theme === 'dark' ? '#121D2D' : '#7A9CB2';
  const bankColor = theme === 'dark' ? '#1E242E' : '#C9C7BF';

  const pierXs = [-28, -9.5, 9.5, 28];
  const lampXs = [-30, -15, 0, 15, 30];
  const pos = physToThree(centerX, centerY, 0);

  return (
    <group name="tw-liling-bridge-s02" position={pos}>
      {/* Expansive Gaoping River water surface beneath bridge piers */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -5.4, 0]} receiveShadow>
        <planeGeometry args={[bridgeLen + 360, 360]} />
        <meshStandardMaterial color={riverColor} roughness={0.22} metalness={0.28} />
      </mesh>

      {/* Distant riverbank embankments at both bridge ends */}
      {[-bridgeLen * 0.5 - 48, bridgeLen * 0.5 + 48].map((bx, idx) => (
        <mesh key={idx} position={[bx, -2.9, 0]} receiveShadow>
          <boxGeometry args={[96, 5.2, 360]} />
          <meshStandardMaterial color={bankColor} roughness={0.94} />
        </mesh>
      ))}

      {/* Prestressed concrete box-girder superstructure beneath asphalt carriageway (y = -0.02m down to -1.05m) */}
      <mesh position={[0, -0.54, 0]} castShadow receiveShadow>
        <boxGeometry args={[bridgeLen, 1.04, deckW]} />
        <meshStandardMaterial color={concreteColor} roughness={0.86} />
      </mesh>
      {/* Opposing-direction parallel concrete viaduct hint across central median (pure background context, north of y=+4.65) */}
      <mesh position={[0, -0.54, -9.6]} receiveShadow>
        <boxGeometry args={[bridgeLen, 1.04, 8.6]} />
        <meshStandardMaterial color={concreteColor} roughness={0.88} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, -9.6]} receiveShadow>
        <planeGeometry args={[bridgeLen, 8.0]} />
        <meshStandardMaterial color={theme === 'dark' ? '#20242E' : '#B8BBC2'} roughness={0.86} />
      </mesh>

      {/* Twin reinforced concrete cylindrical river piers & hammerhead pier caps */}
      {pierXs.map((px, idx) => (
        <group key={idx} position={[px, 0, 0]}>
          <mesh position={[0, -1.4, 0]} castShadow>
            <boxGeometry args={[1.55, 0.78, deckW - 0.8]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
          <mesh position={[0, -3.65, -deckW * 0.28]} castShadow>
            <cylinderGeometry args={[0.76, 0.86, 4.4, 16]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
          <mesh position={[0, -3.65, deckW * 0.28]} castShadow>
            <cylinderGeometry args={[0.76, 0.86, 4.4, 16]} />
            <meshStandardMaterial color={concreteColor} roughness={0.88} />
          </mesh>
        </group>
      ))}

      {/* North (Left) Central Concrete Median Barrier separating opposing carriageway (y = +4.65 -> z = -4.675) — NO left bay! */}
      <group position={[0, 0, -(deckW * 0.5 - 0.26)]}>
        <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
          <boxGeometry args={[bridgeLen, 0.96, 0.52]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        {/* Anti-glare median screen paddles */}
        <mesh position={[0, 1.12, 0]}>
          <boxGeometry args={[bridgeLen, 0.34, 0.08]} />
          <meshStandardMaterial color={steelColor} roughness={0.55} metalness={0.45} />
        </mesh>
      </group>

      {/* South (Right) Outer Bridge Parapet + Steel Wind Railing outside the 2.25m white-line scooter lane (y = -4.65 -> z = +4.675) */}
      <group position={[0, 0, deckW * 0.5 - 0.24]}>
        <mesh position={[0, 0.48, 0]} castShadow receiveShadow>
          <boxGeometry args={[bridgeLen, 0.96, 0.46]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        <mesh position={[0, 1.18, 0]}>
          <boxGeometry args={[bridgeLen, 0.09, 0.09]} />
          <meshStandardMaterial color={steelColor} roughness={0.42} metalness={0.68} />
        </mesh>
      </group>

      {/* Subtle dark iron-grey bridge expansion joints every 30m (x = -30, 0, +30) */}
      {[-30, 0, 30].map((jx, idx) => (
        <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[jx, 0.0052, 0]}>
          <planeGeometry args={[0.26, deckW - 1.12]} />
          <meshStandardMaterial
            color={theme === 'dark' ? '#323742' : '#4E5562'}
            roughness={0.55}
            metalness={0.48}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Tall tapered aluminum bridge light masts along central median top & outer parapet outer edge (NEVER blocking scooter lane!) */}
      {lampXs.map((lx, idx) => (
        <group key={idx} position={[lx, 0.95, -(deckW * 0.5 - 0.26)]}>
          <mesh position={[0, 3.0, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.095, 6.0, 8]} />
            <meshStandardMaterial color={steelColor} roughness={0.45} metalness={0.62} />
          </mesh>
          <mesh position={[0, 5.9, 0.9]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.04, 0.05, 1.8, 8]} />
            <meshStandardMaterial color={steelColor} roughness={0.45} metalness={0.62} />
          </mesh>
          <mesh position={[0, 5.85, 1.75]}>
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

      {/* Outer concrete bridge parapets + steel wind-railing (no inaccurate left-side emergency bay) */}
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
// 5B. S39 Surface Parking Scenario Rig (Wheel Stops + Subtle Bay Numbers + Exit Barrier Gate; ZERO Traffic Lights!)
// ---------------------------------------------------------------------------

export function SurfaceParkingScenarioRig({
  theme,
}: {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}) {
  const exitBoomRef = useRef<THREE.Group>(null);
  const bayCentersX = useMemo(
    () => [-12.6, -10.0, -7.4, -4.8, -2.2, 0.4, 3.0, 5.6, 8.2, 10.8, 13.4, 16.0],
    []
  );
  const northLabels = useMemo(
    () => bayCentersX.map((_, i) => getStallNumberTex(`A${String(i + 1).padStart(2, '0')}`, theme)),
    [bayCentersX, theme]
  );
  const southLabels = useMemo(
    () => bayCentersX.map((_, i) => getStallNumberTex(`B${String(i + 1).padStart(2, '0')}`, theme)),
    [bayCentersX, theme]
  );

  // Real vehicle-proximity exit barrier linkage: smoothly raises 85° upward (-X rot for +Z boom) when nearest car <= 3.5m, lowers after passing!
  useFrame((_, delta) => {
    if (!exitBoomRef.current) return;
    const frame = useSimStore.getState().liveFrame;
    const gateX = -23.5;
    const gateY = 1.65; // Westbound exit lane centerline directly beneath boom arm
    let minDist = 999;
    if (frame?.entities) {
      for (let i = 0; i < frame.entities.length; i++) {
        const e = frame.entities[i];
        const vis = typeof e.v === 'number' ? e.v : 1.0;
        if (vis <= 0.03) continue;
        if (e.id.startsWith('PED')) continue;
        const d = Math.hypot(e.x - gateX, e.y - gateY);
        if (d < minDist) minDist = d;
      }
    }
    const isOpen = minDist <= 3.6;
    const targetRot = isOpen ? -(Math.PI * 85) / 180 : -0.02;
    const blend = 1 - Math.exp(-Math.min(delta, 0.1) * 7.5);
    exitBoomRef.current.rotation.x += (targetRot - exitBoomRef.current.rotation.x) * blend;
  });

  const wheelStopColor = theme === 'dark' ? '#8E94A0' : '#B5B2AA';
  const concreteColor = theme === 'dark' ? '#4C5260' : '#C2C0B8';
  // West exit barrier sits cleanly on north curb apron (x=-23.5, y=+3.85) outside driving aisle
  const exitGatePos = physToThree(-23.5, 3.85, 0);

  return (
    <group name="tw-surface-parking-s39-rig">
      {/* Concrete wheel stops (輪擋) + subtle light-grey bay numbers across all 12 North & 12 South bays */}
      {bayCentersX.map((bx, idx) => {
        const nStopPos = physToThree(bx, 8.05, 0);
        const sStopPos = physToThree(bx, -8.05, 0);
        const nNumPos = physToThree(bx, 4.05, 0.009);
        const sNumPos = physToThree(bx, -4.05, 0.009);
        return (
          <group key={idx}>
            {/* North bay rear wheel stop */}
            <group position={nStopPos}>
              <mesh position={[0, 0.065, 0]} castShadow receiveShadow>
                <boxGeometry args={[1.8, 0.13, 0.16]} />
                <meshStandardMaterial color={wheelStopColor} roughness={0.85} />
              </mesh>
              {[-0.78, 0.78].map((sx, si) => (
                <mesh key={si} position={[sx, 0.07, 0]}>
                  <boxGeometry args={[0.24, 0.136, 0.168]} />
                  <meshStandardMaterial color="#D9A832" roughness={0.5} />
                </mesh>
              ))}
            </group>
            {/* South bay rear wheel stop */}
            <group position={sStopPos}>
              <mesh position={[0, 0.065, 0]} castShadow receiveShadow>
                <boxGeometry args={[1.8, 0.13, 0.16]} />
                <meshStandardMaterial color={wheelStopColor} roughness={0.85} />
              </mesh>
              {[-0.78, 0.78].map((sx, si) => (
                <mesh key={si} position={[sx, 0.07, 0]}>
                  <boxGeometry args={[0.24, 0.136, 0.168]} />
                  <meshStandardMaterial color="#D9A832" roughness={0.5} />
                </mesh>
              ))}
            </group>
            {/* Subtle painted light-grey bay numbers */}
            <mesh position={nNumPos} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
              <planeGeometry args={[1.05, 1.05]} />
              <meshBasicMaterial
                map={northLabels[idx] ?? undefined}
                transparent
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
              />
            </mesh>
            <mesh position={sNumPos} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
              <planeGeometry args={[1.05, 1.05]} />
              <meshBasicMaterial
                map={southLabels[idx] ?? undefined}
                transparent
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
              />
            </mesh>
          </group>
        );
      })}

      {/* Simple Taiwan Red-White Surface Parking Exit Barrier Gate (出口柵欄機) */}
      <group position={exitGatePos}>
        <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.0, 0.16, 0.68]} />
          <meshStandardMaterial color={concreteColor} roughness={0.86} />
        </mesh>
        {/* Payment / eTag scanner kiosk */}
        <mesh position={[0.55, 0.72, 0]} castShadow>
          <boxGeometry args={[0.38, 1.18, 0.42]} />
          <meshStandardMaterial color="#253447" roughness={0.44} metalness={0.32} />
        </mesh>
        {/* Barrier motor housing */}
        <mesh position={[-0.42, 0.6, 0]} castShadow>
          <boxGeometry args={[0.38, 0.94, 0.38]} />
          <meshStandardMaterial color="#D99B2A" roughness={0.42} metalness={0.25} />
        </mesh>
        {/* Red-white striped exit barrier boom reaching across west exit half-aisle (+Z = South) */}
        <group ref={exitBoomRef} position={[-0.42, 0.92, 0.2]}>
          <mesh position={[0, 0, 1.5]} castShadow>
            <boxGeometry args={[0.06, 0.095, 3.0]} />
            <meshStandardMaterial color="#E53E38" roughness={0.42} />
          </mesh>
          <mesh position={[0, 0, 0.75]}>
            <boxGeometry args={[0.064, 0.1, 0.6]} />
            <meshStandardMaterial color="#F2F4F8" roughness={0.42} />
          </mesh>
          <mesh position={[0, 0, 2.15]}>
            <boxGeometry args={[0.064, 0.1, 0.6]} />
            <meshStandardMaterial color="#F2F4F8" roughness={0.42} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 6. Underground Garage Structure (Rule 9 + REG-017 + REG-027: seamless curved retaining walls, ceiling beams, flush gate)
// ---------------------------------------------------------------------------

/** Build a single continuous seamless extruded curved concrete wall ribbon along a 2D physics centerline (ZERO vertical seam gaps!). */
function buildCurvedRetainingWallGeometry(
  centerline: Point2D[],
  offsetM: number,
  thicknessM: number,
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  if (centerline.length < 2) return new THREE.BufferGeometry();

  // Compute smooth vertex normals along the polyline
  const innerPts: Point2D[] = [];
  const outerPts: Point2D[] = [];
  const cumLen: number[] = [0];
  const halfT = thicknessM * 0.5;
  const sign = offsetM >= 0 ? 1 : -1;
  const rInner = Math.abs(offsetM) - halfT;
  const rOuter = Math.abs(offsetM) + halfT;

  for (let i = 0; i < centerline.length; i++) {
    const pPrev = centerline[Math.max(0, i - 1)];
    const pNext = centerline[Math.min(centerline.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dy = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy * sign;
    const ny = dx * sign;
    const [cx, cy] = centerline[i];
    innerPts.push([cx + nx * rInner, cy + ny * rInner]);
    outerPts.push([cx + nx * rOuter, cy + ny * rOuter]);
    if (i > 0) {
      const prev = centerline[i - 1];
      cumLen.push(cumLen[i - 1] + Math.hypot(cx - prev[0], cy - prev[1]));
    }
  }

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    u0: number,
    u1: number
  ) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < centerline.length - 1; i++) {
    const u0 = cumLen[i] * 0.25;
    const u1 = cumLen[i + 1] * 0.25;
    const i0b = physToThree(innerPts[i][0], innerPts[i][1], yBottom) as [number, number, number];
    const i1b = physToThree(innerPts[i + 1][0], innerPts[i + 1][1], yBottom) as [number, number, number];
    const i0t = physToThree(innerPts[i][0], innerPts[i][1], yTop) as [number, number, number];
    const i1t = physToThree(innerPts[i + 1][0], innerPts[i + 1][1], yTop) as [number, number, number];

    const o0b = physToThree(outerPts[i][0], outerPts[i][1], yBottom) as [number, number, number];
    const o1b = physToThree(outerPts[i + 1][0], outerPts[i + 1][1], yBottom) as [number, number, number];
    const o0t = physToThree(outerPts[i][0], outerPts[i][1], yTop) as [number, number, number];
    const o1t = physToThree(outerPts[i + 1][0], outerPts[i + 1][1], yTop) as [number, number, number];

    if (sign > 0) {
      pushQuad(i0b, i1b, i1t, i0t, u0, u1); // inner face
      pushQuad(o1b, o0b, o0t, o1t, u0, u1); // outer face
      pushQuad(i0t, i1t, o1t, o0t, u0, u1); // top cap
    } else {
      pushQuad(i1b, i0b, i0t, i1t, u0, u1); // inner face
      pushQuad(o0b, o1b, o1t, o0t, u0, u1); // outer face
      pushQuad(o0t, o1t, i1t, i0t, u0, u1); // top cap
    }
  }

  // End caps
  const nLast = centerline.length - 1;
  const s0iB = physToThree(innerPts[0][0], innerPts[0][1], yBottom) as [number, number, number];
  const s0oB = physToThree(outerPts[0][0], outerPts[0][1], yBottom) as [number, number, number];
  const s0oT = physToThree(outerPts[0][0], outerPts[0][1], yTop) as [number, number, number];
  const s0iT = physToThree(innerPts[0][0], innerPts[0][1], yTop) as [number, number, number];
  pushQuad(s0iB, s0oB, s0oT, s0iT, 0, 1);

  const e0iB = physToThree(innerPts[nLast][0], innerPts[nLast][1], yBottom) as [number, number, number];
  const e0oB = physToThree(outerPts[nLast][0], outerPts[nLast][1], yBottom) as [number, number, number];
  const e0oT = physToThree(outerPts[nLast][0], outerPts[nLast][1], yTop) as [number, number, number];
  const e0iT = physToThree(innerPts[nLast][0], innerPts[nLast][1], yTop) as [number, number, number];
  pushQuad(e0oB, e0iB, e0iT, e0oT, 0, 1);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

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

  // Animate underground garage barrier arm smoothly to 85° upward based on nearest approaching vehicle proximity
  useFrame((_, delta) => {
    if (!boomPivotRef.current) return;
    const frame = useSimStore.getState().liveFrame;
    const gatePhysX = roadGeometry ? roadGeometry.bounds.minX + 5.5 : -7.0;
    const gatePhysY = roadGeometry ? -0.8 : -1.0;
    let minDist = 999;
    if (frame?.entities) {
      for (let i = 0; i < frame.entities.length; i++) {
        const e = frame.entities[i];
        const vis = typeof e.v === 'number' ? e.v : 1.0;
        if (vis <= 0.03 || e.id.startsWith('PED')) continue;
        const d = Math.hypot(e.x - gatePhysX, e.y - gatePhysY);
        if (d < minDist) minDist = d;
      }
    }
    const open = minDist <= 4.2;
    const targetRot = open ? (Math.PI * 85) / 180 : 0.02;
    const blend = 1 - Math.exp(-Math.min(delta, 0.1) * 7.5);
    boomPivotRef.current.rotation.x += (targetRot - boomPivotRef.current.rotation.x) * blend;
  });

  // Derive gate, seamless retaining walls, ceiling cross-beams & column positions from S35 roadGeometry
  const layout = useMemo(() => {
    if (roadGeometry) {
      const b = roadGeometry.bounds;
      const pillars = (roadGeometry.static_props ?? []).filter((p) => p.type === 'garage_pillar');
      const lanePts = roadGeometry.lanes?.[0]?.centerline ?? [];
      const halfSpanY = 4.65; // Solid retaining sidewalls strictly outside 5.4m curved ramp throat
      const ceilingBeams: Array<{
        pos: [number, number, number];
        yaw: number;
        span: number;
      }> = [];

      if (lanePts.length >= 2) {
        const stride = Math.max(1, Math.floor(lanePts.length / 7));
        for (let i = stride; i < lanePts.length - 1; i += stride) {
          const j = Math.min(lanePts.length - 1, i + 1);
          const p0 = lanePts[Math.max(0, i - 1)];
          const p1 = lanePts[j];
          const dx = p1[0] - p0[0];
          const dy = p1[1] - p0[1];
          const segLen = Math.hypot(dx, dy);
          if (segLen < 0.2) continue;
          const yaw = Math.atan2(dy, dx);
          ceilingBeams.push({
            pos: physToThree(lanePts[i][0], lanePts[i][1], 0) as [number, number, number],
            yaw,
            span: halfSpanY * 2 + 0.45,
          });
        }
      }
      const startPt = lanePts[0] ?? [b.minX + 4.2, -0.2];
      const nextPt = lanePts[Math.min(2, lanePts.length - 1)] ?? [b.minX + 8.0, -0.2];
      const gateYaw = Math.atan2(nextPt[1] - startPt[1], nextPt[0] - startPt[0]);
      const gnx = -Math.sin(gateYaw);
      const gny = Math.cos(gateYaw);
      const portalX = startPt[0] + Math.cos(gateYaw) * 2.2;
      const portalY = startPt[1] + Math.sin(gateYaw) * 2.2;
      return {
        gatePos: physToThree(portalX + Math.cos(gateYaw) * 0.95 - gnx * 3.55, portalY + Math.sin(gateYaw) * 0.95 - gny * 3.55, 0) as [number, number, number],
        beamPos: physToThree(portalX, portalY, 0) as [number, number, number],
        portalYaw: gateYaw,
        beamSpan: halfSpanY * 2,
        wallCenterline: lanePts,
        halfSpanY,
        ceilingBeams,
        pillars: pillars.map((p, i) => ({
          pos: physToThree(p.x, p.y, 0) as [number, number, number],
          idx: i,
        })),
        lightSpanX: b.maxX - b.minX - 6,
        centerPos: physToThree((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, 0) as [number, number, number],
        isStandalone: false,
      };
    }
    const standaloneLine: Point2D[] = [[-9.0, 0], [12.0, 0]];
    return {
      gatePos: [-6.1, 0, 2.5] as [number, number, number],
      beamPos: [-7.0, 0, 0] as [number, number, number],
      portalYaw: 0,
      beamSpan: 7.4,
      wallCenterline: standaloneLine,
      halfSpanY: 5.6,
      ceilingBeams: [-4, 1.5, 7].map((x) => ({
        pos: [x, 0, 0] as [number, number, number],
        yaw: 0,
        span: 11.4,
      })),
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

  // REG-027: Single continuous seamless curved concrete retaining walls + continuous yellow-black dado strips (ZERO seam slits!)
  const wallGeoms = useMemo(() => {
    const pts = layout.wallCenterline;
    const hSpan = layout.halfSpanY;
    return {
      leftWall: buildCurvedRetainingWallGeometry(pts, hSpan, 0.44, 0, 3.7),
      rightWall: buildCurvedRetainingWallGeometry(pts, -hSpan, 0.44, 0, 3.7),
      leftDado: buildCurvedRetainingWallGeometry(pts, hSpan, 0.48, 0.28, 0.56),
      rightDado: buildCurvedRetainingWallGeometry(pts, -hSpan, 0.48, 0.28, 0.56),
    };
  }, [layout.wallCenterline, layout.halfSpanY]);

  useEffect(() => {
    return () => {
      wallGeoms.leftWall.dispose();
      wallGeoms.rightWall.dispose();
      wallGeoms.leftDado.dispose();
      wallGeoms.rightDado.dispose();
    };
  }, [wallGeoms]);

  const concreteColor = theme === 'dark' ? '#4C5260' : '#BFBDB6';
  const retainingWallColor = theme === 'dark' ? '#3E4553' : '#B4B2AA';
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

      {/* REG-017 + REG-027: Seamless continuous curved concrete side retaining walls with safety dado */}
      <group name="underground-retaining-sidewalls">
        <mesh geometry={wallGeoms.leftWall} castShadow receiveShadow>
          <meshStandardMaterial color={retainingWallColor} roughness={0.86} side={THREE.DoubleSide} />
        </mesh>
        <mesh geometry={wallGeoms.rightWall} castShadow receiveShadow>
          <meshStandardMaterial color={retainingWallColor} roughness={0.86} side={THREE.DoubleSide} />
        </mesh>
        <mesh geometry={wallGeoms.leftDado}>
          <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.55} side={THREE.DoubleSide} />
        </mesh>
        <mesh geometry={wallGeoms.rightDado}>
          <meshStandardMaterial map={hazardTex ?? undefined} roughness={0.55} side={THREE.DoubleSide} />
        </mesh>
      </group>

      {/* REG-017: Wall-flushed enclosed entry portal frame (FlushPortalGate) + suspended 2.1M clearance bar */}
      <group position={layout.beamPos} rotation={[0, layout.portalYaw, 0]} name="underground-flush-portal-gate">
        {/* Left & Right reinforced concrete portal jambs tied cleanly into both retaining walls */}
        <mesh position={[0, 1.9, -layout.beamSpan * 0.5]} castShadow>
          <boxGeometry args={[0.62, 3.8, 0.62]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        <mesh position={[0, 1.9, layout.beamSpan * 0.5]} castShadow>
          <boxGeometry args={[0.62, 3.8, 0.62]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        {/* Solid top concrete portal lintel closing the garage throat */}
        <mesh position={[0, 3.45, 0]} castShadow>
          <boxGeometry args={[0.72, 0.78, layout.beamSpan + 0.6]} />
          <meshStandardMaterial color={concreteColor} roughness={0.84} />
        </mesh>
        {/* Suspended yellow-black clearance bar (限高 2.1M) */}
        <mesh position={[0.18, 2.55, 0]} castShadow>
          <boxGeometry args={[0.12, 0.34, layout.beamSpan - 1.1]} />
          <meshStandardMaterial map={clearTex ?? undefined} roughness={0.44} />
        </mesh>
      </group>

      {/* Automated Parking Entry Barrier Gate (柵欄機) + eTag/Ticket Kiosk flush to right retaining wall */}
      <group position={layout.gatePos} rotation={[0, layout.portalYaw, 0]}>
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

      {/* REG-017: Structural overhead ceiling concrete cross-beams with mounted fluorescent LED tube housings (ZERO floating lights!) */}
      <group name="underground-ceiling-beam-lights">
        {layout.ceilingBeams.map((bm, idx) => (
          <group key={idx} position={bm.pos} rotation={[0, bm.yaw, 0]}>
            {/* Overhead structural concrete beam spanning wall-to-wall */}
            <mesh position={[0, 3.6, 0]} castShadow>
              <boxGeometry args={[0.38, 0.36, bm.span]} />
              <meshStandardMaterial color={concreteColor} roughness={0.85} />
            </mesh>
            {/* Metal light-fixture housing bracket bolted beneath beam */}
            <mesh position={[0, 3.38, 0]}>
              <boxGeometry args={[0.24, 0.08, Math.min(3.2, bm.span * 0.42)]} />
              <meshStandardMaterial color="#2C323E" roughness={0.5} metalness={0.5} />
            </mesh>
            {/* Fluorescent tube mounted flush underneath beam bracket */}
            <mesh position={[0, 3.32, 0]}>
              <boxGeometry args={[0.14, 0.05, Math.min(2.9, bm.span * 0.38)]} />
              <meshStandardMaterial
                color="#F2F7FF"
                emissive="#DCEBFF"
                emissiveIntensity={1.55}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
      </group>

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
  const bpId = String(roadGeometry.metadata?.blueprint_id ?? '').toLowerCase();
  const roadClass = (
    scenario.road_blueprint?.road_class ??
    scenario.road_spec?.road_class ??
    ''
  ).toLowerCase();

  // S02: Authentic Kaohsiung-Pingtung Liling River Bridge (NO physical scooter divider, NO left bay, NO traffic lights)
  if (code === 'S02' || bpId === 'river_bridge_liling' || roadClass.includes('river_bridge')) {
    return <LilingBridgeStructure roadGeometry={roadGeometry} theme={theme} />;
  }

  // S33: Real 3D Multi-Story Concrete Helical Parking Building (ZERO flat ghost ring, ZERO traffic lights)
  if (code === 'S33' || bpId === 'spiral_parking_ramp_3d' || roadClass.includes('spiral_parking')) {
    return <SpiralParkingStructure roadGeometry={roadGeometry} theme={theme} />;
  }

  // S07: Pure >= 58m Solid Cutaway Arched Long Tunnel (REG-014: separated cleanly from interchange ramps!)
  if (code === 'S07' || tpl.includes('tunnel_portal')) {
    return (
      <group name="tw-structures-s07">
        <LongTunnelStructure roadGeometry={roadGeometry} theme={theme} />
      </group>
    );
  }

  // S14 / S15 / S20 / S34: Pure Open Highway Interchange / Freeway (3.65m lanes + 3.00m right shoulder + off-road gantry, ZERO tunnel!)
  if (
    code === 'S14' ||
    code === 'S15' ||
    code === 'S20' ||
    code === 'S34' ||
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

  // S39: Surface Parking Lot (2.50m x 5.50m bays + concrete wheel stops + stall numbers + red-white exit barrier gate, ZERO traffic lights!)
  if (code === 'S39' || bpId === 'surface_parking_lot_250' || roadClass.includes('surface_parking')) {
    return (
      <SurfaceParkingScenarioRig
        roadGeometry={roadGeometry}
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
