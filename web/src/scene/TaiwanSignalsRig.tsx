import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { RoadGeometry, ThemeMode, TwSignalItem } from '../types/tad';
import { useSimStore } from '../store/simStore';
import { physToThree } from './coords';

export interface TaiwanSignalsRigProps {
  roadGeometry: RoadGeometry;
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
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  signalTexCache.set(key, tex);
  return tex;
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

    if (majorMatRef.current) {
      majorMatRef.current.emissiveIntensity = on ? 2.3 : 0.14;
    }
    if (minorMatRef.current) {
      minorMatRef.current.emissiveIntensity = !on ? 2.4 : 0.14;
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

      {/* Dual-direction flashing head at cantilever tip */}
      <group position={[0, 4.72, 1.85]}>
        <mesh castShadow>
          <boxGeometry args={[0.42, 0.46, 0.42]} />
          <meshStandardMaterial color="#181C24" roughness={0.62} metalness={0.22} />
        </mesh>
        {/* Major-road aspect (-X & +X) */}
        <mesh position={[-0.215, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <circleGeometry args={[0.14, 18]} />
          <meshStandardMaterial
            ref={majorMatRef}
            color={primaryColor}
            emissive={primaryColor}
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
        {/* Minor-road orthogonal aspect (-Z & +Z) */}
        <mesh position={[0, 0, -0.215]} rotation={[0, Math.PI, 0]}>
          <circleGeometry args={[0.14, 18]} />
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
  theme,
}: {
  item: TwSignalItem;
  theme: ThemeMode;
}) {
  const greenMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const topMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const greenManTex = useMemo(() => getPedGreenManTex(), []);

  const pos = physToThree(item.x, item.y, 0);
  const poleColor = theme === 'dark' ? '#6A7384' : '#6C7380';
  const flashStart = item.flashing_start_s ?? 5.5;
  const cycleS = item.cycle_s ?? 10.0;
  const lpiWindow = item.phase_offset_s ?? 4.0;

  useFrame(() => {
    const t = useSimStore.getState().liveFrame?.t ?? 0;
    const gMat = greenMatRef.current;
    const tMat = topMatRef.current;
    if (!gMat || !tMat) return;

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
// Main Rig Export
// ---------------------------------------------------------------------------

/**
 * Dynamic Taiwan traffic signals & level-crossing rig.
 * Reads `useSimStore.getState().liveFrame?.t` inside `useFrame` with zero React re-renders.
 */
export function TaiwanSignalsRig({
  roadGeometry,
  theme,
}: TaiwanSignalsRigProps) {
  const signals = roadGeometry.tw_signals ?? [];
  if (signals.length === 0) return null;

  return (
    <group name="taiwan-signals-rig-root">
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
            return <PedestrianSignalLamp key={key} item={item} theme={theme} />;
          case 'rail_crossing':
            return <RailCrossingSignal key={key} item={item} theme={theme} />;
          default:
            return null;
        }
      })}
    </group>
  );
}
