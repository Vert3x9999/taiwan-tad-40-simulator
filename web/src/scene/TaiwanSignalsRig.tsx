import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  RoadGeometry,
  ScenarioMeta,
  SignalAxis,
  ThemeMode,
  TwSignalItem,
} from '../types/tad';
import { useSimStore } from '../store/simStore';
import { physToThree } from './coords';
import {
  resolvePrimaryAxisWorld,
  resolveSignalPhase,
} from './signalPhaseController';

export interface TaiwanSignalsRigProps {
  roadGeometry: RoadGeometry;
  scenario?: ScenarioMeta | null;
  theme: ThemeMode;
}

// ---------------------------------------------------------------------------
// Cached Crisp Signal CanvasTextures (Zero External Assets)
// ---------------------------------------------------------------------------

const signalTexCache = new Map<string, THREE.CanvasTexture>();

function getSignalCanvasTex(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const hit = signalTexCache.get(key);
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
  signalTexCache.set(key, tex);
  return tex;
}

/** Crisp directional green arrow lens texture for Taiwan 4–5 aspect signal heads. */
function getSignalArrowLensTex(
  dir: 'left' | 'straight' | 'right'
): THREE.CanvasTexture | null {
  return getSignalCanvasTex(`sig_lens_arrow_${dir}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#070A0F';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    if (dir === 'left') ctx.rotate(-Math.PI / 2);
    else if (dir === 'right') ctx.rotate(Math.PI / 2);

    ctx.fillStyle = '#2CF08E';
    ctx.beginPath();
    ctx.moveTo(0, -82);
    ctx.lineTo(66, -12);
    ctx.lineTo(28, -12);
    ctx.lineTo(28, 76);
    ctx.lineTo(-28, 76);
    ctx.lineTo(-28, -12);
    ctx.lineTo(-66, -12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}

/** Authentic Taiwan green-background white-text hanging road name plaque (綠底白字懸掛路名牌). */
function getTaiwanRoadNameSignTex(
  zhName: string,
  enName: string
): THREE.CanvasTexture | null {
  return getSignalCanvasTex(`sig_road_sign_${zhName}_${enName}`, 1024, 256, (ctx, w, h) => {
    // Taiwan Highway Administration green (#0E5D38)
    ctx.fillStyle = '#0E5D38';
    ctx.fillRect(0, 0, w, h);

    // Rounded white retroreflective inner border
    ctx.strokeStyle = '#F2F5F8';
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    // Traditional Chinese street name (upper 60%)
    ctx.fillStyle = '#F5F8FB';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 106px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(zhName, w * 0.5, h * 0.42);

    // English street name (lower 28%)
    ctx.font = '600 44px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#E4EDF4';
    ctx.fillText(enName, w * 0.5, h * 0.78);
  });
}

/** Blue circular 「機慢車兩段左轉」 sign mounted on cantilever arm facing oncoming traffic. */
function getCantileverTwoStageSignTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_cantilever_2stage_blue', 512, 512, (ctx, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.46;

    ctx.fillStyle = '#1B5AA6';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#EEF3F9';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 18, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#EEF3F9';
    ctx.fillStyle = '#EEF3F9';
    ctx.lineWidth = 30;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 76, cy + 112);
    ctx.lineTo(cx + 76, cy - 58);
    ctx.lineTo(cx - 52, cy - 58);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 96, cy - 58);
    ctx.lineTo(cx - 24, cy - 106);
    ctx.lineTo(cx - 24, cy - 10);
    ctx.closePath();
    ctx.fill();

    ctx.lineWidth = 16;
    ctx.strokeRect(cx - 104, cy + 32, 88, 68);
  });
}

function getGreenArrowTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_green_arrow', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0A0E14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#33E68D';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.84);
    ctx.lineTo(w * 0.2, h * 0.46);
    ctx.lineTo(w * 0.38, h * 0.46);
    ctx.lineTo(w * 0.38, h * 0.16);
    ctx.lineTo(w * 0.62, h * 0.16);
    ctx.lineTo(w * 0.62, h * 0.46);
    ctx.lineTo(w * 0.8, h * 0.46);
    ctx.closePath();
    ctx.fill();
  });
}

function getRedXTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_red_x', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0A0E14';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#FF423E';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 26);
    ctx.lineTo(w - 26, h - 26);
    ctx.moveTo(w - 26, 26);
    ctx.lineTo(26, h - 26);
    ctx.stroke();
  });
}

function getPedGreenManTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_ped_green_man', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0A0E14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2FE58A';
    ctx.strokeStyle = '#2FE58A';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Head
    ctx.beginPath();
    ctx.arc(w * 0.52, h * 0.24, 11, 0, Math.PI * 2);
    ctx.fill();

    // Walking torso & limbs (Taiwan "Little Green Man" 小綠人)
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.52, h * 0.35);
    ctx.lineTo(w * 0.48, h * 0.62);
    // Arms
    ctx.moveTo(w * 0.3, h * 0.52);
    ctx.lineTo(w * 0.51, h * 0.42);
    ctx.lineTo(w * 0.72, h * 0.5);
    // Legs mid-stride
    ctx.moveTo(w * 0.48, h * 0.62);
    ctx.lineTo(w * 0.32, h * 0.86);
    ctx.moveTo(w * 0.48, h * 0.62);
    ctx.lineTo(w * 0.68, h * 0.84);
    ctx.stroke();
  });
}

function getPedRedManTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_ped_red_man', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0A0E14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FF3E3A';
    ctx.strokeStyle = '#FF3E3A';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Head
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.24, 11, 0, Math.PI * 2);
    ctx.fill();

    // Standing torso & closed legs (Taiwan "Little Red Man" 小紅人)
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.35);
    ctx.lineTo(w * 0.5, h * 0.63);
    // Arms down at sides
    ctx.moveTo(w * 0.5, h * 0.41);
    ctx.lineTo(w * 0.36, h * 0.59);
    ctx.moveTo(w * 0.5, h * 0.41);
    ctx.lineTo(w * 0.64, h * 0.59);
    // Standing straight legs
    ctx.moveTo(w * 0.44, h * 0.63);
    ctx.lineTo(w * 0.43, h * 0.86);
    ctx.moveTo(w * 0.56, h * 0.63);
    ctx.lineTo(w * 0.57, h * 0.86);
    ctx.stroke();
  });
}

function getRailBarrierStripeTex(): THREE.CanvasTexture | null {
  return getSignalCanvasTex('sig_rail_barrier_stripes', 256, 32, (ctx, w, h) => {
    ctx.fillStyle = '#EAECEF';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#D93B36';
    const step = 32;
    for (let x = -h; x < w + h; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + step, 0);
      ctx.lineTo(x + step - h * 0.45, h);
      ctx.lineTo(x - h * 0.45, h);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// ---------------------------------------------------------------------------
// 1. Reversible Lane Overhead Steel Gantry (Red X / Green Arrow boxes)
// ---------------------------------------------------------------------------

function ReversibleGantrySignal({
  item,
  theme,
}: {
  item: TwSignalItem;
  theme: ThemeMode;
}) {
  const lanes = item.gantry_lanes ?? [
    { offset_m: -1.85, state: 'green_arrow' as const },
    { offset_m: 0.95, state: 'green_arrow' as const, switch_s: 9.0 },
    { offset_m: 2.45, state: 'red_x' as const },
  ];

  const greenTex = useMemo(() => getGreenArrowTex(), []);
  const redTex = useMemo(() => getRedXTex(), []);

  // Compute span from lane offsets with generous curb pillar clearance
  const { minZ, maxZ, spanW, centerZ } = useMemo(() => {
    let mn = Infinity;
    let mx = -Infinity;
    for (const l of lanes) {
      const z = -l.offset_m;
      if (z < mn) mn = z;
      if (z > mx) mx = z;
    }
    const pad = 2.6;
    const z0 = mn - pad;
    const z1 = mx + pad;
    return { minZ: z0, maxZ: z1, spanW: Math.max(8.5, z1 - z0), centerZ: (z0 + z1) * 0.5 };
  }, [lanes]);

  const faceMatsRef = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const pos = physToThree(item.x, item.y, 0);
  const steelColor = theme === 'dark' ? '#5E6676' : '#6A717E';
  const boxColor = '#171B22';
  const beamY = 5.4;

  useFrame(() => {
    const t = useSimStore.getState().liveFrame?.t ?? 0;
    for (let i = 0; i < lanes.length; i++) {
      const mat = faceMatsRef.current[i];
      if (!mat) continue;
      const lane = lanes[i];
      const switched = lane.switch_s !== undefined && t >= lane.switch_s;
      const isGreen = switched
        ? lane.state !== 'green_arrow'
        : lane.state === 'green_arrow';
      const preWarn =
        lane.switch_s !== undefined &&
        t >= lane.switch_s - 1.5 &&
        t < lane.switch_s &&
        Math.sin(t * 10.0) > 0;

      const desiredTex = isGreen ? greenTex : redTex;
      if (mat.map !== desiredTex) {
        mat.map = desiredTex;
        mat.emissiveMap = desiredTex;
        mat.needsUpdate = true;
      }
      if (preWarn) {
        mat.emissive.set('#F5A63B');
        mat.emissiveIntensity = 1.9;
      } else if (isGreen) {
        mat.emissive.set('#2BE588');
        mat.emissiveIntensity = 1.85;
      } else {
        mat.emissive.set('#FF423E');
        mat.emissiveIntensity = 1.95;
      }
    }
  });

  return (
    <group
      name={`tw-signal-gantry-${item.id ?? 'rev'}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Left & Right lightweight steel columns */}
      <mesh position={[0, beamY * 0.5, minZ]} castShadow>
        <boxGeometry args={[0.28, beamY, 0.28]} />
        <meshStandardMaterial color={steelColor} roughness={0.48} metalness={0.58} />
      </mesh>
      <mesh position={[0, beamY * 0.5, maxZ]} castShadow>
        <boxGeometry args={[0.28, beamY, 0.28]} />
        <meshStandardMaterial color={steelColor} roughness={0.48} metalness={0.58} />
      </mesh>
      {/* Overhead horizontal cross-beam */}
      <mesh position={[0, beamY - 0.14, centerZ]} castShadow>
        <boxGeometry args={[0.24, 0.28, spanW + 0.3]} />
        <meshStandardMaterial color={steelColor} roughness={0.45} metalness={0.6} />
      </mesh>

      {/* Per-lane Red X / Green Arrow emissive signal boxes */}
      {lanes.map((lane, idx) => (
        <group key={idx} position={[0, beamY - 0.55, -lane.offset_m]}>
          <mesh castShadow>
            <boxGeometry args={[0.26, 0.72, 0.72]} />
            <meshStandardMaterial color={boxColor} roughness={0.62} metalness={0.2} />
          </mesh>
          {/* Oncoming face (-X) */}
          <mesh position={[-0.135, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[0.58, 0.58]} />
            <meshStandardMaterial
              ref={(el) => {
                faceMatsRef.current[idx] = el;
              }}
              map={(lane.state === 'green_arrow' ? greenTex : redTex) ?? undefined}
              emissiveMap={
                (lane.state === 'green_arrow' ? greenTex : redTex) ?? undefined
              }
              color="#FFFFFF"
              emissive={lane.state === 'green_arrow' ? '#2BE588' : '#FF423E'}
              emissiveIntensity={1.85}
              toneMapped={false}
              roughness={0.25}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// 2. Flashing Yellow / Red Unsignalized Junction Signal (1Hz pulse)
// ---------------------------------------------------------------------------

function FlashingYellowRedSignal({
  item,
  theme,
}: {
  item: TwSignalItem;
  theme: ThemeMode;
}) {
  const majorMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const minorMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const cycleS = item.cycle_s ?? 1.0;
  const phaseOff = item.phase_offset_s ?? 0;
  const isRedPrimary = item.signal_role === 'red';
  const pos = physToThree(item.x, item.y, 0);
  const poleColor = theme === 'dark' ? '#687182' : '#6A717E';

  useFrame(() => {
    const t = useSimStore.getState().liveFrame?.t ?? 0;
    const on = Math.sin(((t + phaseOff) / Math.max(0.2, cycleS)) * Math.PI * 2) > 0;

    const onBoost = theme === 'light' ? 2.55 : 2.3;
    if (majorMatRef.current) {
      majorMatRef.current.emissiveIntensity = on ? onBoost : 0.14;
    }
    if (minorMatRef.current) {
      minorMatRef.current.emissiveIntensity = !on ? onBoost + 0.08 : 0.14;
    }
  });

  const primaryColor = isRedPrimary ? '#FF3A35' : '#F5B53B';
  const secondaryColor = isRedPrimary ? '#F5B53B' : '#FF3A35';

  return (
    <group
      name={`tw-signal-flash-${item.id ?? 'yr'}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Vertical pole + slim cantilevered arm */}
      <mesh position={[0, 2.55, 0]} castShadow>
        <cylinderGeometry args={[0.065, 0.08, 5.1, 10]} />
        <meshStandardMaterial color={poleColor} roughness={0.48} metalness={0.58} />
      </mesh>
      <mesh position={[0, 4.95, 0.95]} castShadow>
        <boxGeometry args={[0.11, 0.12, 2.0]} />
        <meshStandardMaterial color={poleColor} roughness={0.48} metalness={0.58} />
      </mesh>

      {/* Dual-direction visored flashing beacon (STRICTLY ONLY for flashing_yellow_red minor junctions) */}
      <group position={[0, 5.18, 1.85]}>
        <mesh castShadow>
          <boxGeometry args={[0.42, 0.46, 0.42]} />
          <meshStandardMaterial color="#181C24" roughness={0.62} metalness={0.22} />
        </mesh>
        {/* Cylindrical sun visors strictly over TOP (+Y upper half-circle), protruding 0.22m outward */}
        <mesh position={[-0.32, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, 0.22, 18, 1, true, -Math.PI * 0.08, Math.PI * 1.16]} />
          <meshStandardMaterial color="#12151C" roughness={0.7} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0, -0.32]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.16, 0.16, 0.22, 18, 1, true, Math.PI * 0.42, Math.PI * 1.16]} />
          <meshStandardMaterial color="#12151C" roughness={0.7} side={THREE.DoubleSide} />
        </mesh>
        {/* Major-road aspect (-X) */}
        <mesh position={[-0.215, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <circleGeometry args={[0.145, 18]} />
          <meshStandardMaterial
            ref={majorMatRef}
            color={primaryColor}
            emissive={primaryColor}
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
        {/* Minor-road orthogonal aspect (-Z) */}
        <mesh position={[0, 0, -0.215]} rotation={[0, Math.PI, 0]}>
          <circleGeometry args={[0.145, 18]} />
          <meshStandardMaterial
            ref={minorMatRef}
            color={secondaryColor}
            emissive={secondaryColor}
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 3. Compact Pedestrian Signal Lamp (Flashing Green-Man / LPI / Exclusive)
// ---------------------------------------------------------------------------

function PedestrianSignalLamp({
  item,
  roadGeometry,
  scenario,
  theme,
}: {
  item: TwSignalItem;
  roadGeometry: RoadGeometry;
  scenario?: ScenarioMeta | null;
  theme: ThemeMode;
}) {
  const greenMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const topMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const greenManTex = useMemo(() => getPedGreenManTex(), []);
  const redManTex = useMemo(() => getPedRedManTex(), []);

  const pos = physToThree(item.x, item.y, 0);
  const poleColor = theme === 'dark' ? '#6A7384' : '#6C7380';
  const flashStart = item.flashing_start_s ?? 5.5;
  const cycleS = item.cycle_s ?? 10.0;
  const lpiWindow = item.phase_offset_s ?? 4.0;
  const syncToPhase = Boolean(item.sync_to_signal_phase);

  useFrame(() => {
    const store = useSimStore.getState();
    const t = store.liveFrame?.t ?? 0;
    const gMat = greenMatRef.current;
    const tMat = topMatRef.current;
    if (!gMat || !tMat) return;

    if (syncToPhase) {
      const liveSig = store.liveSignalPhase;
      const snap =
        liveSig && liveSig.active && Math.abs(liveSig.simTime - t) < 0.05
          ? liveSig
          : resolveSignalPhase(t, scenario, roadGeometry);

      const pedAspect = snap.cross;
      if (pedAspect === 'GREEN') {
        if (gMat.map !== greenManTex) {
          gMat.map = greenManTex;
          gMat.emissiveMap = greenManTex;
          gMat.needsUpdate = true;
        }
        gMat.emissive.set('#2FE58A');
        gMat.emissiveIntensity = 2.25;
        tMat.emissive.set('#2FE58A');
        tMat.emissiveIntensity = 0.55;
      } else if (pedAspect === 'YELLOW') {
        // 2Hz flashing Little Green Man clearance warning
        const blink = Math.sin(t * Math.PI * 4.0) > 0;
        if (gMat.map !== greenManTex) {
          gMat.map = greenManTex;
          gMat.emissiveMap = greenManTex;
          gMat.needsUpdate = true;
        }
        gMat.emissive.set('#2FE58A');
        gMat.emissiveIntensity = blink ? 2.25 : 0.14;
        tMat.emissive.set('#F5A63B');
        tMat.emissiveIntensity = blink ? 1.8 : 0.3;
      } else {
        // Red Standing Man (Do Not Walk)
        if (gMat.map !== redManTex) {
          gMat.map = redManTex;
          gMat.emissiveMap = redManTex;
          gMat.needsUpdate = true;
        }
        gMat.emissive.set('#FF3E3A');
        gMat.emissiveIntensity = 2.15;
        tMat.emissive.set('#FF3E3A');
        tMat.emissiveIntensity = 1.45;
      }
      return;
    }

    let greenIntensity = 1.65;
    let amberIntensity = 0.25;

    if (item.kind === 'flashing_ped_signal') {
      if (t >= flashStart) {
        const blink = Math.sin(t * Math.PI * 4.0) > 0; // 2Hz countdown flash
        greenIntensity = blink ? 2.15 : 0.12;
        amberIntensity = blink ? 1.55 : 0.35;
      }
    } else if (item.kind === 'leading_ped_interval') {
      const inLpi = t % Math.max(4, cycleS) < lpiWindow;
      greenIntensity = inLpi ? 2.2 : 1.1;
      amberIntensity = inLpi ? 1.4 : 0.2;
    } else if (item.kind === 'exclusive_ped_phase') {
      if (t >= flashStart) {
        const blink = Math.sin(t * Math.PI * 4.0) > 0;
        greenIntensity = blink ? 2.15 : 0.15;
        amberIntensity = 1.5;
      } else {
        greenIntensity = 2.05;
        amberIntensity = 0.9;
      }
    }

    gMat.emissiveIntensity = greenIntensity;
    tMat.emissiveIntensity = amberIntensity;
  });

  return (
    <group
      name={`tw-signal-ped-${item.id ?? item.kind}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Compact pedestrian signal post */}
      <mesh position={[0, 1.45, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.052, 2.9, 10]} />
        <meshStandardMaterial color={poleColor} roughness={0.48} metalness={0.55} />
      </mesh>
      {/* Dual-window Taiwan pedestrian signal housing */}
      <group position={[0, 2.68, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.24, 0.68, 0.3]} />
          <meshStandardMaterial color="#181C24" roughness={0.62} metalness={0.2} />
        </mesh>
        {/* Upper countdown indicator lens */}
        <mesh position={[-0.125, 0.15, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[0.2, 0.2]} />
          <meshStandardMaterial
            ref={topMatRef}
            color="#F5A63B"
            emissive="#F5A63B"
            emissiveIntensity={0.45}
            toneMapped={false}
          />
        </mesh>
        {/* Lower animated Taiwan Little Green Man lens */}
        <mesh position={[-0.125, -0.15, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[0.22, 0.22]} />
          <meshStandardMaterial
            ref={greenMatRef}
            map={greenManTex ?? undefined}
            emissiveMap={greenManTex ?? undefined}
            color="#FFFFFF"
            emissive="#2FE58A"
            emissiveIntensity={1.85}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 4. Railway Crossing Mast, Alternating Twin Red Flashers & Animated Barrier Arm
// ---------------------------------------------------------------------------

function RailCrossingSignal({
  item,
  theme,
}: {
  item: TwSignalItem;
  theme: ThemeMode;
}) {
  const armPivotRef = useRef<THREE.Group>(null);
  const leftLampRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightLampRef = useRef<THREE.MeshStandardMaterial>(null);
  const stripeTex = useMemo(() => getRailBarrierStripeTex(), []);

  const gateCloseS = item.gate_close_s ?? 4.5;
  const gateOpenS = item.gate_open_s ?? 13.5;
  const pos = physToThree(item.x, item.y, 0);
  const poleColor = theme === 'dark' ? '#707888' : '#6A717E';

  // Determine whether barrier arm extends toward -Z (from south curb y < 0) or +Z (from north curb y > 0)
  const armSideSign = item.y <= 0 ? -1 : 1;
  const armLen = 4.6;

  useFrame(() => {
    const t = useSimStore.getState().liveFrame?.t ?? 0;

    // 1. Barrier arm angle: 0 rad = upright (+Y), armSideSign * PI/2 = horizontal across lane
    const dropDur = 1.4;
    const liftDur = 1.4;
    let downFrac = 0;

    if (t >= gateCloseS && t <= gateOpenS + liftDur) {
      if (t < gateCloseS + dropDur) {
        const u = (t - gateCloseS) / dropDur;
        downFrac = u * u * (3 - 2 * u); // smoothstep lowering
      } else if (t <= gateOpenS) {
        downFrac = 1.0;
      } else {
        const u = (t - gateOpenS) / liftDur;
        downFrac = Math.max(0, 1 - u * u * (3 - 2 * u));
      }
    }

    if (armPivotRef.current) {
      // Resting upright at slight 5° cant, lowering smoothly to horizontal (90°)
      const restAngle = (5 * Math.PI) / 180;
      const downAngle = Math.PI * 0.5;
      armPivotRef.current.rotation.x =
        armSideSign * (restAngle + (downAngle - restAngle) * downFrac);
    }

    // 2. Alternating twin red flashers active from 1.5s before gate drop until gate clears
    const warningActive = t >= gateCloseS - 1.5 && t <= gateOpenS + liftDur;
    const phase = Math.sin(t * Math.PI * 3.2) > 0;
    if (leftLampRef.current && rightLampRef.current) {
      leftLampRef.current.emissiveIntensity = warningActive
        ? phase
          ? 2.6
          : 0.12
        : 0.1;
      rightLampRef.current.emissiveIntensity = warningActive
        ? !phase
          ? 2.6
          : 0.12
        : 0.1;
    }
  });

  useEffect(() => {
    // Cleanup handled by module-level cache for shared stripe texture
  }, []);

  return (
    <group
      name={`tw-signal-rail-${item.id ?? 'crossing'}`}
      position={pos}
      rotation={[0, item.heading, 0]}
    >
      {/* Yellow-black pedestal base + steel crossing mast */}
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.38, 0.9, 0.38]} />
        <meshStandardMaterial color="#D4A63A" roughness={0.58} metalness={0.18} />
      </mesh>
      <mesh position={[0, 1.85, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.07, 3.7, 10]} />
        <meshStandardMaterial color={poleColor} roughness={0.46} metalness={0.58} />
      </mesh>

      {/* Crossbuck X sign near mast top */}
      <group position={[-0.08, 3.25, 0]}>
        <mesh rotation={[Math.PI / 4, 0, 0]} castShadow>
          <boxGeometry args={[0.04, 0.92, 0.14]} />
          <meshStandardMaterial color="#E6EAF0" roughness={0.45} />
        </mesh>
        <mesh rotation={[-Math.PI / 4, 0, 0]} castShadow>
          <boxGeometry args={[0.04, 0.92, 0.14]} />
          <meshStandardMaterial color="#E6EAF0" roughness={0.45} />
        </mesh>
      </group>

      {/* Twin alternating red warning flasher lamps */}
      <group position={[-0.09, 2.55, 0]}>
        <mesh>
          <boxGeometry args={[0.08, 0.1, 0.72]} />
          <meshStandardMaterial color="#1A1E26" roughness={0.6} />
        </mesh>
        <mesh position={[-0.05, 0, -0.26]} rotation={[0, -Math.PI / 2, 0]}>
          <circleGeometry args={[0.13, 18]} />
          <meshStandardMaterial
            ref={leftLampRef}
            color="#FF3430"
            emissive="#FF3430"
            emissiveIntensity={0.12}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[-0.05, 0, 0.26]} rotation={[0, -Math.PI / 2, 0]}>
          <circleGeometry args={[0.13, 18]} />
          <meshStandardMaterial
            ref={rightLampRef}
            color="#FF3430"
            emissive="#FF3430"
            emissiveIntensity={0.12}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Animated red-white striped barrier arm pivoting smoothly across road */}
      <group ref={armPivotRef} position={[0.12, 0.96, 0]}>
        <mesh position={[0, armLen * 0.5, 0]} castShadow>
          <boxGeometry args={[0.07, armLen, 0.11]} />
          <meshStandardMaterial
            map={stripeTex ?? undefined}
            roughness={0.44}
            metalness={0.1}
          />
        </mesh>
        {/* Counterweight stub */}
        <mesh position={[0, -0.45, 0]} castShadow>
          <boxGeometry args={[0.12, 0.65, 0.16]} />
          <meshStandardMaterial color="#2A2F3A" roughness={0.65} metalness={0.35} />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 5. Standard Taiwan 3–5 Aspect Horizontal Cantilever Traffic Signal (Rule 4)
//    - L-shaped steel pole + arm at exact 5.10m bottom clearance
//    - Matte black visored horizontal 3 / 4 / 5 aspect lamp box
//    - Green-background white-text hanging street-name plaque (綠底白字懸掛路名牌)
//    - Optional blue circular two-stage left-turn sign on arm facing oncoming
// ---------------------------------------------------------------------------

export interface CantileverSignalSpec {
  id: string;
  x: number;
  y: number;
  /** Direction oncoming traffic travels toward the signal (signal lenses face -heading). */
  heading: number;
  /** Which side the arm reaches from the curb pole (+1 = left of heading / -Z, -1 = right / +Z). */
  armDirZ: 1 | -1;
  armLength: number;
  aspectCount: 3 | 4 | 5;
  /** Authoritative axis role driven by SignalPhaseController ('primary' vs 'cross'). */
  axis: SignalAxis;
  phaseOffsetS: number;
  roadNameZh: string;
  roadNameEn: string;
  includeTwoStageSign?: boolean;
}

export function StandardTaiwanCantileverSignal({
  spec,
  roadGeometry,
  scenario,
  theme,
}: {
  spec: CantileverSignalSpec;
  roadGeometry: RoadGeometry;
  scenario?: ScenarioMeta | null;
  theme: ThemeMode;
}) {
  const redRef = useRef<THREE.MeshStandardMaterial>(null);
  const yellowRef = useRef<THREE.MeshStandardMaterial>(null);
  const greenRef = useRef<THREE.MeshStandardMaterial>(null);
  const leftArrowRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightArrowRef = useRef<THREE.MeshStandardMaterial>(null);

  const leftTex = useMemo(() => getSignalArrowLensTex('left'), []);
  const straightTex = useMemo(() => getSignalArrowLensTex('straight'), []);
  const rightTex = useMemo(() => getSignalArrowLensTex('right'), []);
  const streetSignTex = useMemo(
    () => getTaiwanRoadNameSignTex(spec.roadNameZh, spec.roadNameEn),
    [spec.roadNameZh, spec.roadNameEn]
  );
  const twoStageSignTex = useMemo(
    () => (spec.includeTwoStageSign ? getCantileverTwoStageSignTex() : null),
    [spec.includeTwoStageSign]
  );

  const pos = physToThree(spec.x, spec.y, 0);
  const poleColor = theme === 'dark' ? '#70798A' : '#6A717E';
  const armY = 5.56; // Arm centerline -> housing bottom sits strictly at 5.10m clearance!
  const headY = 5.31; // Housing height = 0.42m -> bottom edge = 5.10m exact
  const aspectPitch = 0.38;
  const headWidth = spec.aspectCount * aspectPitch + 0.18;
  const headCenterZ = spec.armDirZ * (spec.armLength * 0.72);
  const signCenterZ = spec.armDirZ * Math.max(1.45, spec.armLength * 0.30);
  const twoStageZ = spec.armDirZ * Math.min(spec.armLength - 0.35, spec.armLength * 0.94);

  // Horizontal offsets of each lamp along local Z (reading Left -> Right from oncoming driver facing +X:
  // looking along +X, driver's LEFT is -Z, driver's RIGHT is +Z!)
  const lensZOffsets = useMemo(() => {
    const out: number[] = [];
    const half = ((spec.aspectCount - 1) * aspectPitch) * 0.5;
    for (let i = 0; i < spec.aspectCount; i++) {
      out.push(-half + i * aspectPitch);
    }
    return out;
  }, [spec.aspectCount]);

  useFrame(() => {
    const store = useSimStore.getState();
    const t = store.liveFrame?.t ?? 0;
    const liveSig = store.liveSignalPhase;
    // Read single authoritative SignalPhaseController output (100% synced with NPCs & HUD)
    const snap =
      liveSig && liveSig.active && Math.abs(liveSig.simTime - t) < 0.05
        ? liveSig
        : resolveSignalPhase(t, scenario, roadGeometry);

    const aspect = spec.axis === 'primary' ? snap.primary : snap.cross;
    const isRed = aspect === 'RED';
    const isYellow = aspect === 'YELLOW';
    const isGreen = aspect === 'GREEN';
    const isLeftArrow =
      isGreen &&
      (spec.axis === 'primary' ? snap.primaryLeftArrow : snap.crossLeftArrow);

    const isLightTheme = theme === 'light';
    if (redRef.current) redRef.current.emissiveIntensity = isRed ? (isLightTheme ? 2.65 : 2.4) : 0.06;
    if (yellowRef.current) yellowRef.current.emissiveIntensity = isYellow ? (isLightTheme ? 2.55 : 2.3) : 0.06;
    if (greenRef.current) greenRef.current.emissiveIntensity = isGreen ? (isLightTheme ? 2.55 : 2.3) : 0.06;
    if (leftArrowRef.current) {
      leftArrowRef.current.emissiveIntensity = isLeftArrow ? (isLightTheme ? 2.5 : 2.3) : 0.05;
    }
    if (rightArrowRef.current) {
      rightArrowRef.current.emissiveIntensity = isGreen ? (isLightTheme ? 2.45 : 2.25) : 0.05;
    }
  });

  // Render a single visored horizontal aspect lens facing oncoming (-X)
  const renderLens = (
    zOff: number,
    ref: React.RefObject<THREE.MeshStandardMaterial | null>,
    color: string,
    tex?: THREE.CanvasTexture | null,
    key?: string
  ) => (
    <group key={key} position={[0, 0, zOff]}>
      {/* Black cylindrical overhead visor hood strictly over TOP (+Y upper half-circle), protruding 0.22m outward (-X) */}
      <mesh position={[-0.25, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry
          args={[0.156, 0.156, 0.22, 18, 1, true, -Math.PI * 0.08, Math.PI * 1.16]}
        />
        <meshStandardMaterial
          color="#101319"
          roughness={0.72}
          metalness={0.2}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Active emissive LED signal lens */}
      <mesh position={[-0.146, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <circleGeometry args={[0.138, 22]} />
        <meshStandardMaterial
          ref={ref}
          map={tex ?? undefined}
          emissiveMap={tex ?? undefined}
          color={tex ? '#FFFFFF' : color}
          emissive={color}
          emissiveIntensity={0.08}
          toneMapped={false}
          roughness={0.22}
        />
      </mesh>
    </group>
  );

  return (
    <group
      name={`tw-cantilever-signal-${spec.id}`}
      position={pos}
      rotation={[0, spec.heading, 0]}
    >
      {/* Octagonal concrete base plinth + tapered vertical steel mast */}
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.22, 0.26, 0.44, 8]} />
        <meshStandardMaterial color="#6D727C" roughness={0.86} />
      </mesh>
      <mesh position={[0, (armY + 0.22) * 0.5, 0]} castShadow>
        <cylinderGeometry args={[0.095, 0.135, armY + 0.22, 12]} />
        <meshStandardMaterial color={poleColor} roughness={0.44} metalness={0.62} />
      </mesh>

      {/* Horizontal cantilever arm reaching over traffic lanes at 5.56m */}
      <mesh
        position={[0, armY, spec.armDirZ * (spec.armLength * 0.5)]}
        rotation={[Math.PI / 2, 0, 0]}
        castShadow
      >
        <cylinderGeometry args={[0.072, 0.095, spec.armLength, 10]} />
        <meshStandardMaterial color={poleColor} roughness={0.44} metalness={0.62} />
      </mesh>
      {/* Diagonal truss brace near pole elbow */}
      <mesh
        position={[0, armY - 0.34, spec.armDirZ * 0.55]}
        rotation={[spec.armDirZ * 0.52, 0, 0]}
      >
        <cylinderGeometry args={[0.036, 0.036, 1.15, 8]} />
        <meshStandardMaterial color={poleColor} roughness={0.48} metalness={0.6} />
      </mesh>

      {/* Horizontal 3 / 4 / 5-Aspect Taiwan Signal Head (bottom edge strictly at y = 5.10m) */}
      <group position={[0, headY, headCenterZ]}>
        {/* Matte aluminum signal housing + retroreflective yellow rim */}
        <mesh castShadow>
          <boxGeometry args={[0.28, 0.42, headWidth]} />
          <meshStandardMaterial color="#161920" roughness={0.64} metalness={0.26} />
        </mesh>
        <mesh position={[-0.136, 0, 0]}>
          <boxGeometry args={[0.014, 0.46, headWidth + 0.05]} />
          <meshStandardMaterial color="#101319" roughness={0.7} />
        </mesh>

        {/* Aspect layout (Taiwan standard Left -> Right: Red | Yellow | [Left Arrow] | Green/Through | [Right Arrow]) */}
        {renderLens(lensZOffsets[0], redRef, '#FF3430', null, 'red')}
        {renderLens(lensZOffsets[1], yellowRef, '#FFB72B', null, 'yellow')}
        {spec.aspectCount === 3 &&
          renderLens(lensZOffsets[2], greenRef, '#22E885', null, 'green')}
        {spec.aspectCount === 4 && (
          <>
            {renderLens(lensZOffsets[2], leftArrowRef, '#22E885', leftTex, 'left')}
            {renderLens(lensZOffsets[3], greenRef, '#22E885', straightTex, 'straight')}
          </>
        )}
        {spec.aspectCount === 5 && (
          <>
            {renderLens(lensZOffsets[2], leftArrowRef, '#22E885', leftTex, 'left')}
            {renderLens(lensZOffsets[3], greenRef, '#22E885', straightTex, 'straight')}
            {renderLens(lensZOffsets[4], rightArrowRef, '#22E885', rightTex, 'right')}
          </>
        )}
      </group>

      {/* Authentic Taiwan green-background white-text hanging street-name plaque */}
      <group position={[0, 5.18, signCenterZ]}>
        {/* Twin steel hanger rods to cantilever arm */}
        <mesh position={[0, 0.28, -0.52]}>
          <cylinderGeometry args={[0.018, 0.018, 0.24, 6]} />
          <meshStandardMaterial color={poleColor} roughness={0.5} metalness={0.6} />
        </mesh>
        <mesh position={[0, 0.28, 0.52]}>
          <cylinderGeometry args={[0.018, 0.018, 0.24, 6]} />
          <meshStandardMaterial color={poleColor} roughness={0.5} metalness={0.6} />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[0.05, 0.42, 1.68]} />
          <meshStandardMaterial color="#0D5232" roughness={0.5} metalness={0.18} />
        </mesh>
        {/* Front plaque (-X facing oncoming traffic) */}
        <mesh position={[-0.028, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[1.64, 0.4]} />
          <meshStandardMaterial
            map={streetSignTex ?? undefined}
            roughness={0.42}
            metalness={0.08}
          />
        </mesh>
        {/* Back plaque (+X readable from reverse angle) */}
        <mesh position={[0.028, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[1.64, 0.4]} />
          <meshStandardMaterial
            map={streetSignTex ?? undefined}
            roughness={0.42}
            metalness={0.08}
          />
        </mesh>
      </group>

      {/* Optional blue circular 「機慢車兩段左轉」 sign mounted on cantilever arm */}
      {spec.includeTwoStageSign && twoStageSignTex && (
        <group position={[0, 5.26, twoStageZ]}>
          <mesh position={[0, 0.25, 0]}>
            <cylinderGeometry args={[0.02, 0.02, 0.24, 6]} />
            <meshStandardMaterial color={poleColor} roughness={0.5} metalness={0.6} />
          </mesh>
          <mesh position={[-0.03, 0, 0]} rotation={[0, -Math.PI / 2, 0]} castShadow>
            <circleGeometry args={[0.34, 24]} />
            <meshStandardMaterial
              map={twoStageSignTex}
              roughness={0.38}
              metalness={0.1}
            />
          </mesh>
          <mesh position={[0.03, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <circleGeometry args={[0.34, 24]} />
            <meshStandardMaterial color={poleColor} roughness={0.55} metalness={0.5} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/**
 * Absolute Traffic Signal Prohibition Blocklist (Rule 4 / Problems 2, 7, 9):
 * ZERO intersection traffic lights or green street-name plaques allowed on ANY parking lot/garage/ramp,
 * river bridge, freeway/expressway, rural farm road, mountain road, narrow alley, wet/night market,
 * roundabout, workzone, or crash scene.
 */
/**
 * Strict Code-Level Hard Signal Blocklist (P2 Item 1):
 * Intercepts IMMEDIATELY at TaiwanSignalsRig entry (returns null) so ZERO traffic lights
 * and ZERO green street-name plaques (e.g. 仁愛路) ever enter the Three.js scene graph on
 * parking_spiral, parking_flat, parking_underground, bridge, highway, or narrow_farm.
 */
const HARD_SIGNAL_BLOCKLIST_TOKENS = [
  'parking_spiral',
  'parking_flat',
  'parking_underground',
  'spiral_parking',
  'surface_parking',
  'underground_garage',
  'parking',
  'garage',
  'river_bridge',
  'bridge',
  'highway',
  'freeway',
  'expressway',
  'tunnel_portal',
  'narrow_farm',
  'rural_ultra_narrow_farm',
] as const;

export function isHardSignalBlocklisted(
  roadGeometry: RoadGeometry,
  scenario?: ScenarioMeta | null
): boolean {
  const blueprintId = String(roadGeometry.metadata?.blueprint_id ?? '').toLowerCase();
  const structureType = String(roadGeometry.metadata?.structure_type ?? '').toLowerCase();
  const roadClass = (
    scenario?.road_blueprint?.road_class ??
    scenario?.road_spec?.road_class ??
    ''
  ).toLowerCase();
  const templateId = (scenario?.template_id ?? '').toLowerCase();
  const combined = `${blueprintId} ${structureType} ${roadClass} ${templateId}`;
  return HARD_SIGNAL_BLOCKLIST_TOKENS.some((tok) => combined.includes(tok));
}

const SIGNAL_FORBIDDEN_TOKENS = [
  'river_bridge',
  'bridge',
  'spiral_parking',
  'surface_parking',
  'underground_garage',
  'parking',
  'garage',
  'freeway',
  'expressway',
  'rural',
  'farm',
  'mountain',
  'hillside',
  'roundabout',
  'narrow_alley',
  't_junction_alley',
  'community_lane',
  'alley_bottleneck',
  'asymmetric_alley',
  'peak_market',
  'night_market',
  'old_street',
  'temple_procession',
  'workzone',
  'road_crash',
] as const;

function isTrafficSignalForbidden(
  roadGeometry: RoadGeometry,
  scenario?: ScenarioMeta | null
): boolean {
  const blueprintId = String(roadGeometry.metadata?.blueprint_id ?? '').toLowerCase();
  const structureType = String(roadGeometry.metadata?.structure_type ?? '').toLowerCase();
  const roadClass = (
    scenario?.road_blueprint?.road_class ??
    scenario?.road_spec?.road_class ??
    ''
  ).toLowerCase();
  const templateId = (scenario?.template_id ?? '').toLowerCase();
  const combined = `${blueprintId} ${structureType} ${roadClass} ${templateId}`;
  return SIGNAL_FORBIDDEN_TOKENS.some((tok) => combined.includes(tok));
}

function buildStandardCantileverSignals(
  roadGeometry: RoadGeometry,
  scenario?: ScenarioMeta | null
): CantileverSignalSpec[] {
  const signals = roadGeometry.tw_signals ?? [];
  // Rule 4: Single-lens flashing beacons belong EXCLUSIVELY to flashing_yellow_red minor junctions
  if (signals.some((s) => s.kind === 'flashing_yellow_red' || s.kind === 'rail_crossing')) {
    return [];
  }

  if (isTrafficSignalForbidden(roadGeometry, scenario)) {
    return [];
  }

  const code = scenario?.code ?? '';
  const b = roadGeometry.bounds;
  const spanY = b.maxY - b.minY;
  const cws = roadGeometry.crosswalks ?? [];
  const marks = roadGeometry.tw_markings ?? [];
  const hasTwoStage = marks.some((m) => m.kind === 'two_stage_turn_box');
  const hasOffsetLeft = marks.some((m) => m.kind === 'offset_left_turn');
  const isWideArterial = (roadGeometry.lanes?.length ?? 0) >= 4 || spanY >= 16;
  const primaryWorld = resolvePrimaryAxisWorld(scenario, roadGeometry);
  const ewAxis: SignalAxis = primaryWorld === 'ew' ? 'primary' : 'cross';
  const nsAxis: SignalAxis = primaryWorld === 'ns' ? 'primary' : 'cross';

  // Multi-leg wide intersections (S01 standard 4-way, S10 6-way Zuoying, S12 5-way Neihu, S11 66° skewed)
  if (spanY >= 36 && cws.length >= 2) {
    const eastCw = cws.find((c) => c.x > 8) ?? cws[0];
    const westCw = cws.find((c) => c.x < -8) ?? cws[1];
    const halfW = Math.max(4.0, (eastCw.width ?? 12.0) * 0.5);
    const majorAspects: 3 | 4 | 5 =
      code === 'S01' || code === 'S12' ? 5 : hasOffsetLeft || isWideArterial ? 4 : 3;
    const majorRoadZh =
      code === 'S01' ? '民權東路六段' : code === 'S10' ? '博愛二路' : code === 'S12' ? '瑞光路' : '中正路';
    const majorRoadEn =
      code === 'S01' ? 'Minquan E. Rd. Sec. 6' : code === 'S10' ? "Bo'ai 2nd Rd." : code === 'S12' ? 'Ruiguang Rd.' : 'Zhongzheng Rd.';
    const crossRoadZh =
      code === 'S01' ? '成功路二段' : code === 'S10' ? '裕誠路' : code === 'S12' ? '港墘路' : '民生東路';
    const crossRoadEn =
      code === 'S01' ? 'Chenggong Rd. Sec. 2' : code === 'S10' ? 'Yucheng Rd.' : code === 'S12' ? 'Gangqian Rd.' : 'Minsheng E. Rd.';

    const list: CantileverSignalSpec[] = [
      // Far-NE corner facing Eastbound oncoming traffic (heading = 0 -> lenses face -X)
      {
        id: `${code}_cant_ne`,
        x: eastCw.x + 2.5,
        y: halfW + 1.25,
        heading: 0,
        armDirZ: 1, // +Z in Three = South (-Y) reaching across eastbound/westbound lanes
        armLength: Math.min(6.4, halfW * 0.92),
        aspectCount: majorAspects,
        axis: ewAxis,
        phaseOffsetS: 0,
        roadNameZh: majorRoadZh,
        roadNameEn: majorRoadEn,
        includeTwoStageSign: hasTwoStage,
      },
      // Far-SW corner facing Westbound oncoming traffic (heading = PI -> lenses face +X)
      {
        id: `${code}_cant_sw`,
        x: westCw.x - 2.5,
        y: -(halfW + 1.25),
        heading: Math.PI,
        armDirZ: 1,
        armLength: Math.min(6.4, halfW * 0.92),
        aspectCount: majorAspects,
        axis: ewAxis,
        phaseOffsetS: 0,
        roadNameZh: majorRoadZh,
        roadNameEn: majorRoadEn,
        includeTwoStageSign: hasTwoStage,
      },
    ];

    // Orthogonal South-leg cantilever signal (Northbound approach facing -Y)
    const southCw = cws.find((c) => Math.abs(Math.sin(c.heading)) > 0.7 && c.y < -5);
    if (southCw) {
      const southHalfW = Math.max(3.4, (southCw.width ?? 6.6) * 0.5);
      list.push({
        id: `${code}_cant_s_ortho`,
        x: southCw.x + southHalfW + 1.4,
        y: halfW + 1.6,
        heading: Math.PI / 2,
        armDirZ: -1, // reaches West (-X) over northbound lane
        armLength: Math.min(6.0, southHalfW * 0.9),
        aspectCount: code === 'S01' ? 4 : 3,
        axis: nsAxis,
        phaseOffsetS: 0,
        roadNameZh: crossRoadZh,
        roadNameEn: crossRoadEn,
        includeTwoStageSign: false,
      });
    }
    // Orthogonal North-leg cantilever signal on 4-way S01 (Southbound approach facing +Y)
    const northCw = cws.find((c) => Math.abs(Math.sin(c.heading)) > 0.7 && c.y > 5);
    if (northCw) {
      const northHalfW = Math.max(3.4, (northCw.width ?? 6.6) * 0.5);
      list.push({
        id: `${code}_cant_n_ortho`,
        x: northCw.x - northHalfW - 1.4,
        y: -(halfW + 1.6),
        heading: -Math.PI / 2,
        armDirZ: -1,
        armLength: Math.min(6.0, northHalfW * 0.9),
        aspectCount: code === 'S01' ? 4 : 3,
        axis: nsAxis,
        phaseOffsetS: 0,
        roadNameZh: crossRoadZh,
        roadNameEn: crossRoadEn,
        includeTwoStageSign: false,
      });
    }
    return list;
  }

  // Straight urban signalized corridors & school/commercial/hospital crosswalk arterials
  const greenCwMark = marks.find((m) => m.kind === 'green_crosswalk_refuge');
  const cwX =
    cws.length > 0
      ? cws[0].x
      : greenCwMark
        ? greenCwMark.x
        : hasTwoStage
          ? 18.8
          : 4.0;
  // Mid-block hospital crosswalk (S38) has no cross street: use 3-aspect (R/Y/G) heads without left-turn arrows!
  const aspects: 3 | 4 | 5 =
    code === 'S38' ? 3 : isWideArterial || hasOffsetLeft ? 4 : 3;
  const xOffsetPastCrosswalk = code === 'S38' ? 2.9 : 2.4;
  const roadZh =
    code === 'S21' || code === 'S19' || code === 'S28'
      ? '南京東路'
      : code === 'S23'
        ? '敦化南路'
        : code === 'S30' || code === 'S38'
          ? '忠孝東路'
          : '仁愛路';
  const roadEn =
    code === 'S21' || code === 'S19' || code === 'S28'
      ? 'Nanjing E. Rd.'
      : code === 'S23'
        ? 'Dunhua S. Rd.'
        : code === 'S30' || code === 'S38'
          ? 'Zhongxiao E. Rd.'
          : "Ren'ai Rd.";

  const polyPts = roadGeometry.drivable_polygon ?? [];
  let roadMinY = b.minY + 1.8;
  let roadMaxY = b.maxY - 1.8;
  if (polyPts.length >= 3) {
    roadMinY = Infinity;
    roadMaxY = -Infinity;
    for (const pt of polyPts) {
      if (pt[1] < roadMinY) roadMinY = pt[1];
      if (pt[1] > roadMaxY) roadMaxY = pt[1];
    }
  }
  const roadSpanY = Math.max(6.0, roadMaxY - roadMinY);
  const corridorArmLen = Math.min(6.2, Math.max(4.0, roadSpanY * 0.38));
  const poleYTop = roadMaxY + 0.78;
  const poleYBot = roadMinY - 0.78;

  return [
    {
      id: `${code}_corr_e`,
      x: Math.min(b.maxX - 2.5, cwX + xOffsetPastCrosswalk),
      y: poleYBot,
      heading: 0,
      armDirZ: -1, // reaches North (+Y -> -Z) over eastbound lanes
      armLength: corridorArmLen,
      aspectCount: aspects,
      axis: ewAxis,
      phaseOffsetS: 0,
      roadNameZh: roadZh,
      roadNameEn: roadEn,
      includeTwoStageSign: hasTwoStage,
    },
    {
      id: `${code}_corr_w`,
      x: Math.max(b.minX + 2.5, cwX - xOffsetPastCrosswalk),
      y: poleYTop,
      heading: Math.PI,
      armDirZ: -1, // reaches South (-Y) over westbound lanes
      armLength: corridorArmLen,
      aspectCount: aspects,
      axis: ewAxis,
      phaseOffsetS: 0,
      roadNameZh: roadZh,
      roadNameEn: roadEn,
      includeTwoStageSign: false,
    },
  ];
}

// ---------------------------------------------------------------------------
// Main Rig Export
// ---------------------------------------------------------------------------

/**
 * Dynamic Taiwan traffic signals & level-crossing rig.
 * Mounts authentic 3–5 aspect horizontal cantilever signals (Rule 4) on signalized junctions,
 * reserving single-aspect beacons exclusively for flashing_yellow_red minor roads.
 */
export function TaiwanSignalsRig({
  roadGeometry,
  scenario,
  theme,
}: TaiwanSignalsRigProps) {
  // Code-level absolute traffic signal blocklist: guarantee 0 signals & 0 street plaques in scene graph
  const blocked = isHardSignalBlocklisted(roadGeometry, scenario);
  const signals = blocked ? [] : roadGeometry.tw_signals ?? [];
  const cantileverSignals = useMemo(
    () => (blocked ? [] : buildStandardCantileverSignals(roadGeometry, scenario)),
    [blocked, roadGeometry, scenario]
  );

  if (blocked) {
    return null;
  }

  if (signals.length === 0 && cantileverSignals.length === 0) return null;

  return (
    <group name="taiwan-signals-rig-root">
      {cantileverSignals.map((spec) => (
        <StandardTaiwanCantileverSignal
          key={spec.id}
          spec={spec}
          roadGeometry={roadGeometry}
          scenario={scenario}
          theme={theme}
        />
      ))}

      {signals.map((item, idx) => {
        const key = `${item.kind}-${item.id ?? idx}`;
        switch (item.kind) {
          case 'reversible_gantry':
            return <ReversibleGantrySignal key={key} item={item} theme={theme} />;
          case 'flashing_yellow_red':
            return <FlashingYellowRedSignal key={key} item={item} theme={theme} />;
          case 'flashing_ped_signal':
          case 'exclusive_ped_phase':
          case 'leading_ped_interval':
            return (
              <PedestrianSignalLamp
                key={key}
                item={item}
                roadGeometry={roadGeometry}
                scenario={scenario}
                theme={theme}
              />
            );
          case 'rail_crossing':
            return <RailCrossingSignal key={key} item={item} theme={theme} />;
          default:
            return null;
        }
      })}
    </group>
  );
}
