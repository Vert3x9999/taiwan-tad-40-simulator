import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { RoadGeometry, ThemeMode } from '../types/tad';
import { physToThree } from './coords';

export interface SpiralParkingStructureProps {
  roadGeometry: RoadGeometry;
  theme: ThemeMode;
}

const spiralTexCache = new Map<string, THREE.CanvasTexture>();

function getSpiralTex(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const hit = spiralTexCache.get(key);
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
  spiralTexCache.set(key, tex);
  return tex;
}

function getChevronTex(): THREE.CanvasTexture | null {
  const tex = getSpiralTex('spiral_chevron_512', 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#191D24';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#E0AF34';
    const step = 64;
    for (let x = -h; x < w + h; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + step, 0);
      ctx.lineTo(x + step - h * 0.75, h);
      ctx.lineTo(x - h * 0.75, h);
      ctx.closePath();
      ctx.fill();
    }
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(22, 1);
  }
  return tex;
}

function getHelixArrowTex(
  key: string,
  label: string,
  theme: ThemeMode
): THREE.CanvasTexture | null {
  return getSpiralTex(`${key}_${theme}`, 512, 1024, (ctx, w, _h) => {
    const paint = theme === 'dark' ? '#E4EAF2' : '#FFFFFF';
    ctx.fillStyle = paint;
    // Bold Taiwan parking ramp pavement arrow pointing UP (-Y on canvas -> forward along travel heading)
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 58);
    ctx.lineTo(w * 0.84, 340);
    ctx.lineTo(w * 0.64, 340);
    ctx.lineTo(w * 0.64, 650);
    ctx.lineTo(w * 0.36, 650);
    ctx.lineTo(w * 0.36, 340);
    ctx.lineTo(w * 0.16, 340);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 132px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(label, w * 0.5, 845);
  });
}

function getFloorSignTex(
  key: string,
  topText: string,
  bottomText: string,
  accent: string
): THREE.CanvasTexture | null {
  return getSpiralTex(key, 1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#18212E';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#DCE4EF';
    ctx.lineWidth = 20;
    ctx.strokeRect(20, 20, w - 40, h - 40);

    // Top color accent strip
    ctx.fillStyle = accent;
    ctx.fillRect(30, 30, w - 60, 72);

    ctx.fillStyle = '#F5F7FA';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 185px "Inter", "Noto Sans TC", sans-serif';
    ctx.fillText(topText, w * 0.5, 255);

    ctx.fillStyle = '#D5DEE9';
    ctx.font = '700 84px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillText(bottomText, w * 0.5, 412);
  });
}

/**
 * Shared single-truth helix elevation z(theta) identical to Python sim_colab/tw_road_standard.py!
 * theta in [-0.5*pi, +1.5*pi] -> z in [0.00m, 3.50m].
 */
function helixHeight(theta: number, thetaStart: number, risePerTurn: number): number {
  return Math.max(0, ((theta - thetaStart) / (2 * Math.PI)) * risePerTurn);
}

/** Build a solid extruded helical ribbon (deck slab, outer guardwall, or helical stripe) in exact Three.js coords. */
function buildHelicalSolidGeometry(
  rInner: number,
  rOuter: number,
  yBottomOffset: number,
  yTopOffset: number,
  thetaStart: number,
  thetaBegin: number,
  thetaEnd: number,
  risePerTurn: number,
  segments = 144,
  uvRepeatU = 1
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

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

  for (let i = 0; i < segments; i++) {
    const f0 = i / segments;
    const f1 = (i + 1) / segments;
    const th0 = thetaBegin + (thetaEnd - thetaBegin) * f0;
    const th1 = thetaBegin + (thetaEnd - thetaBegin) * f1;
    const z0 = helixHeight(th0, thetaStart, risePerTurn);
    const z1 = helixHeight(th1, thetaStart, risePerTurn);

    const c0 = Math.cos(th0);
    const s0 = Math.sin(th0);
    const c1 = Math.cos(th1);
    const s1 = Math.sin(th1);

    const inTop0 = physToThree(rInner * c0, rInner * s0, z0 + yTopOffset);
    const outTop0 = physToThree(rOuter * c0, rOuter * s0, z0 + yTopOffset);
    const inTop1 = physToThree(rInner * c1, rInner * s1, z1 + yTopOffset);
    const outTop1 = physToThree(rOuter * c1, rOuter * s1, z1 + yTopOffset);

    const inBot0 = physToThree(rInner * c0, rInner * s0, z0 + yBottomOffset);
    const outBot0 = physToThree(rOuter * c0, rOuter * s0, z0 + yBottomOffset);
    const inBot1 = physToThree(rInner * c1, rInner * s1, z1 + yBottomOffset);
    const outBot1 = physToThree(rOuter * c1, rOuter * s1, z1 + yBottomOffset);

    const u0 = f0 * uvRepeatU;
    const u1 = f1 * uvRepeatU;

    // Top surface (+Y normal)
    pushQuad(inTop0, outTop0, outTop1, inTop1, u0, u1);
    // Bottom soffit (-Y normal)
    pushQuad(outBot0, inBot0, inBot1, outBot1, u0, u1);
    // Outer vertical rim
    pushQuad(outBot0, outBot1, outTop1, outTop0, u0, u1);
    // Inner vertical rim (faces inward toward helix lanes)
    pushQuad(inBot1, inBot0, inTop0, inTop1, u0, u1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Build a helical painted pavement ribbon floating slightly above the concrete deck. */
function buildHelicalStripeGeometry(
  rMid: number,
  stripeWidth: number,
  yOffset: number,
  thetaStart: number,
  thetaBegin: number,
  thetaEnd: number,
  risePerTurn: number,
  segments = 144
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const r0 = rMid - stripeWidth * 0.5;
  const r1 = rMid + stripeWidth * 0.5;

  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const th = thetaBegin + (thetaEnd - thetaBegin) * f;
    const z = helixHeight(th, thetaStart, risePerTurn) + yOffset;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const pIn = physToThree(r0 * c, r0 * s, z);
    const pOut = physToThree(r1 * c, r1 * s, z);
    positions.push(...pIn, ...pOut);
    normals.push(0, 1, 0, 0, 1, 0);
    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

/** Build cutaway 2F upper parking deck floor slab sector (rear northwest-northeast quadrant only). */
function buildCutawayUpperSlab(
  rInner: number,
  rOuter: number,
  yBottom: number,
  yTop: number,
  th0: number,
  th1: number,
  segments = 40
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const th = th0 + ((th1 - th0) * i) / segments;
    const x = rOuter * Math.cos(th);
    const y = rOuter * Math.sin(th);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const th = th0 + ((th1 - th0) * i) / segments;
    shape.lineTo(rInner * Math.cos(th), rInner * Math.sin(th));
  }
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: yTop - yBottom,
    bevelEnabled: false,
  });
  // ExtrudeGeometry builds in XY and extrudes along +Z; rotateX(-PI/2) maps (x, y, z_ext) -> (x, z_ext, -y) = physToThree!
  geom.rotateX(-Math.PI / 2);
  geom.translate(0, yBottom, 0);
  return geom;
}

/**
 * Full architectural multi-story 3D Concrete Helical Parking Structure for S33 (`spiral_parking_ramp_3d`).
 * Features:
 *  - Continuous helical concrete ramp deck matching Python z(theta) = ((theta + pi/2)/(2*pi)) * 3.50m to 0.00m
 *  - Solid cylindrical central concrete core shaft with floor plaques (`2F ↑` / `B1 ↓`) & helical crash bumper
 *  - Continuous 1.15m solid outer concrete guardwall with yellow-black interior hazard chevron band
 *  - 12 architectural perimeter structural columns, daylighting spandrel beams & ventilated louver railings
 *  - Blind-corner convex mirrors mounted around the core at exact helical height z(theta) + 2.05m
 *  - Cutaway rear 2F upper parking floor slab framing multi-story scale without occluding foreground traffic
 */
export function SpiralParkingStructure({
  roadGeometry,
  theme,
}: SpiralParkingStructureProps) {
  const meta = roadGeometry.metadata ?? {};
  const innerR = Number(meta.helix_inner_r ?? 5.0);
  const outerR = Number(meta.helix_outer_r ?? 12.2);
  const risePerTurn = Number(meta.helical_rise_m ?? 3.5);
  const thetaStart = Number(meta.helix_theta_start ?? -Math.PI * 0.5);
  const thetaBegin = Number(meta.helix_theta_begin ?? -Math.PI * 0.55);
  const thetaEnd = Number(meta.helix_theta_end ?? Math.PI * 2.0);
  const maxHelixH = helixHeight(thetaEnd, thetaStart, risePerTurn);

  const chevronTex = useMemo(() => getChevronTex(), []);
  const sign2FTex = useMemo(
    () => getFloorSignTex('spiral_sign_2f', '1F→2F ↑', '外圈上坡 · 慢行', '#2A72B5'),
    []
  );
  const signB1Tex = useMemo(
    () => getFloorSignTex('spiral_sign_b1', '2F→1F ↓', '內圈下坡 · 注意來車', '#C88428'),
    []
  );
  const upArrowTex = useMemo(
    () => getHelixArrowTex('helix_arrow_up', '上坡', theme),
    [theme]
  );
  const downArrowTex = useMemo(
    () => getHelixArrowTex('helix_arrow_dn', '下坡', theme),
    [theme]
  );

  // 1. Continuous 1.25+ turn helical concrete ramp slab (top surface strictly matches Python z(theta))
  const rampDeckGeom = useMemo(
    () =>
      buildHelicalSolidGeometry(
        innerR,
        outerR,
        -0.34,
        0.0,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192,
        1
      ),
    [innerR, outerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );

  // 2. Continuous 1.15m solid outer concrete guardwall hugging outer rim (R = 12.20..12.60m)
  const outerWallGeom = useMemo(
    () =>
      buildHelicalSolidGeometry(
        outerR,
        outerR + 0.4,
        -0.34,
        1.15,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192,
        1
      ),
    [outerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );

  // 3. Continuous interior yellow-black chevron hazard band along outer guardwall & inner core bumper
  const outerHazardGeom = useMemo(
    () =>
      buildHelicalSolidGeometry(
        outerR - 0.04,
        outerR + 0.01,
        0.52,
        0.92,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192,
        30
      ),
    [outerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );
  const innerBumperGeom = useMemo(
    () =>
      buildHelicalSolidGeometry(
        innerR - 0.02,
        innerR + 0.06,
        0.46,
        0.84,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192,
        18
      ),
    [innerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );

  // 4. Helical pavement markings (double-yellow center, white edge stripes, subtle concrete tire wear tracks)
  const centerLineLeftGeom = useMemo(
    () =>
      buildHelicalStripeGeometry(
        8.5,
        0.1,
        0.016,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192
      ),
    [thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );
  const centerLineRightGeom = useMemo(
    () =>
      buildHelicalStripeGeometry(
        8.7,
        0.1,
        0.016,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192
      ),
    [thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );
  const innerEdgeGeom = useMemo(
    () =>
      buildHelicalStripeGeometry(
        innerR + 0.25,
        0.12,
        0.015,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192
      ),
    [innerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );
  const outerEdgeGeom = useMemo(
    () =>
      buildHelicalStripeGeometry(
        outerR - 0.25,
        0.12,
        0.015,
        thetaStart,
        thetaBegin,
        thetaEnd,
        risePerTurn,
        192
      ),
    [outerR, thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );

  // Subtle dark rubber tire wear tracks centered in outer ascending (R=10.35m) & inner descending (R=6.95m) lanes
  const tireTrackGeoms = useMemo(
    () =>
      [6.23, 7.67, 9.63, 11.07].map((rTrack) =>
        buildHelicalStripeGeometry(
          rTrack,
          0.42,
          0.011,
          thetaStart,
          thetaBegin,
          thetaEnd,
          risePerTurn,
          160
        )
      ),
    [thetaStart, thetaBegin, thetaEnd, risePerTurn]
  );

  // 5. Cutaway rear upper 2F deck & elevated roof canopy slab (rear NW-NE sector only -> foreground stays wide open cutaway!)
  const upperSlabGeom = useMemo(
    () => buildCutawayUpperSlab(outerR + 0.1, outerR + 6.4, 3.46, 3.82, Math.PI * 0.12, Math.PI * 1.05, 42),
    [outerR]
  );
  const upperParapetGeom = useMemo(
    () => buildCutawayUpperSlab(outerR + 6.0, outerR + 6.4, 3.82, 4.92, Math.PI * 0.12, Math.PI * 1.05, 42),
    [outerR]
  );
  const cutawayRoofGeom = useMemo(
    () => buildCutawayUpperSlab(outerR + 0.15, outerR + 6.4, 7.15, 7.48, Math.PI * 0.14, Math.PI * 1.02, 42),
    [outerR]
  );

  useEffect(() => () => rampDeckGeom.dispose(), [rampDeckGeom]);
  useEffect(() => () => outerWallGeom.dispose(), [outerWallGeom]);
  useEffect(() => () => outerHazardGeom.dispose(), [outerHazardGeom]);
  useEffect(() => () => innerBumperGeom.dispose(), [innerBumperGeom]);
  useEffect(() => () => centerLineLeftGeom.dispose(), [centerLineLeftGeom]);
  useEffect(() => () => centerLineRightGeom.dispose(), [centerLineRightGeom]);
  useEffect(() => () => innerEdgeGeom.dispose(), [innerEdgeGeom]);
  useEffect(() => () => outerEdgeGeom.dispose(), [outerEdgeGeom]);
  useEffect(() => () => tireTrackGeoms.forEach((g) => g.dispose()), [tireTrackGeoms]);
  useEffect(() => () => upperSlabGeom.dispose(), [upperSlabGeom]);
  useEffect(() => () => upperParapetGeom.dispose(), [upperParapetGeom]);
  useEffect(() => () => cutawayRoofGeom.dispose(), [cutawayRoofGeom]);

  // Perimeter ventilated structural columns ONLY along rear/side arcs (foreground camera-facing South cutaway arc kept unobstructed!)
  const perimeterColumns = useMemo(() => {
    const arr: Array<{ pos: [number, number, number]; angle: number }> = [];
    const count = 14;
    for (let i = 0; i < count; i++) {
      const th = (i / count) * Math.PI * 2;
      // Cutaway foreground open window: omit tall outer columns in southern camera sightline [1.18*pi .. 1.85*pi]
      if (th > Math.PI * 1.18 && th < Math.PI * 1.85) continue;
      const r = outerR + 0.52;
      const p = physToThree(r * Math.cos(th), r * Math.sin(th), 0);
      arr.push({ pos: p, angle: th });
    }
    return arr;
  }, [outerR]);

  // Painted directional pavement arrows flush on helical deck (outer R=10.35m ascending ↑ CCW, inner R=6.95m descending ↓ CW)
  const laneArrows = useMemo(() => {
    const out: Array<{
      pos: [number, number, number];
      heading: number;
      pitch: number;
      isUp: boolean;
    }> = [];
    const upThetas = [-Math.PI * 0.22, Math.PI * 0.25, Math.PI * 0.72, Math.PI * 1.2, Math.PI * 1.68];
    const upSlope = Math.atan(risePerTurn / (2 * Math.PI * 10.35));
    for (const th of upThetas) {
      const z = helixHeight(th, thetaStart, risePerTurn);
      out.push({
        pos: physToThree(10.35 * Math.cos(th), 10.35 * Math.sin(th), z + 0.019),
        heading: th + Math.PI * 0.5,
        pitch: upSlope,
        isUp: true,
      });
    }
    const dnThetas = [-Math.PI * 0.12, Math.PI * 0.45, Math.PI * 0.98, Math.PI * 1.52];
    const dnSlope = Math.atan(risePerTurn / (2 * Math.PI * 6.95));
    for (const th of dnThetas) {
      const z = helixHeight(th, thetaStart, risePerTurn);
      out.push({
        pos: physToThree(6.95 * Math.cos(th), 6.95 * Math.sin(th), z + 0.019),
        heading: th - Math.PI * 0.5,
        pitch: -dnSlope,
        isUp: false,
      });
    }
    return out;
  }, [thetaStart, risePerTurn]);

  // REG-016 + REG-032: Blind-corner convex mirrors strictly mounted UPRIGHT on solid outer concrete guardwall/columns
  // (height 1.72m, pitched -10° down toward oncoming curve traffic; strictly outside South foreground cutaway window so NEVER floating/back-facing!)
  const convexMirrors = useMemo(() => {
    const thetas = [Math.PI * 0.12, Math.PI * 0.72, Math.PI * 1.05];
    return thetas.map((th) => {
      const z = helixHeight(th, thetaStart, risePerTurn);
      const rMount = outerR - 0.12;
      const p = physToThree(rMount * Math.cos(th), rMount * Math.sin(th), z + 1.72);
      // Local +X points radially inward toward center core; shift yaw -0.34 rad to face oncoming CCW traffic along the curve!
      return { pos: p, yaw: th + Math.PI - 0.34, wallYaw: th + Math.PI };
    });
  }, [outerR, thetaStart, risePerTurn]);

  const deckColor = theme === 'dark' ? '#2B303C' : '#9FA3AB';
  const concreteWallColor = theme === 'dark' ? '#4C5362' : '#CBC7BE';
  const coreColor = theme === 'dark' ? '#3B414F' : '#BEB9AF';
  const louverColor = theme === 'dark' ? '#6B7486' : '#7E8592';
  const yellowPaint = theme === 'dark' ? '#D6AC46' : '#C2962E';
  const whitePaint = theme === 'dark' ? '#D4DAE2' : '#FFFFFF';

  return (
    <group name="tw-spiral-parking-3d-building">
      {/* Ground foundation apron beneath the spiral tower */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <circleGeometry args={[outerR + 3.4, 48]} />
        <meshStandardMaterial
          color={theme === 'dark' ? '#1A1D26' : '#D5D4CE'}
          roughness={0.94}
        />
      </mesh>

      {/* Continuous 1.25+ turn helical concrete ramp deck (top surface strictly matches Python z(theta)) */}
      <mesh geometry={rampDeckGeom} castShadow receiveShadow>
        <meshStandardMaterial color={deckColor} roughness={0.82} metalness={0.04} />
      </mesh>

      {/* Subtle rubber tire wear ribbons along inner & outer concrete lanes */}
      {tireTrackGeoms.map((tg, idx) => (
        <mesh key={idx} geometry={tg}>
          <meshBasicMaterial
            color="#11141C"
            transparent
            opacity={theme === 'dark' ? 0.22 : 0.14}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Continuous 1.15m solid concrete outer guardwall */}
      <mesh geometry={outerWallGeom} castShadow receiveShadow>
        <meshStandardMaterial color={concreteWallColor} roughness={0.86} metalness={0.03} />
      </mesh>

      {/* Interior yellow-black chevron hazard stripes along outer guardwall & central core */}
      <mesh geometry={outerHazardGeom}>
        <meshStandardMaterial map={chevronTex ?? undefined} roughness={0.55} />
      </mesh>
      <mesh geometry={innerBumperGeom}>
        <meshStandardMaterial map={chevronTex ?? undefined} roughness={0.55} />
      </mesh>

      {/* Helical double-yellow centerline & white edge stripes */}
      <mesh geometry={centerLineLeftGeom}>
        <meshStandardMaterial color={yellowPaint} roughness={0.45} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      <mesh geometry={centerLineRightGeom}>
        <meshStandardMaterial color={yellowPaint} roughness={0.45} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      <mesh geometry={innerEdgeGeom}>
        <meshStandardMaterial color={whitePaint} roughness={0.5} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      <mesh geometry={outerEdgeGeom}>
        <meshStandardMaterial color={whitePaint} roughness={0.5} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>

      {/* Painted Taiwan right-hand directional arrows (↑ 上坡 outer / ↓ 下坡 inner) flush on helical deck */}
      {laneArrows.map((ar, idx) => (
        <group key={idx} position={ar.pos} rotation={[0, ar.heading, ar.pitch]}>
          <mesh rotation={[-Math.PI / 2, 0, -Math.PI / 2]} renderOrder={1}>
            <planeGeometry args={[1.55, 3.1]} />
            <meshBasicMaterial
              map={(ar.isUp ? upArrowTex : downArrowTex) ?? undefined}
              transparent
              opacity={theme === 'dark' ? 0.86 : 0.92}
              toneMapped={theme !== 'light'}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-2}
            />
          </mesh>
        </group>
      ))}

      {/* Solid cylindrical central concrete core shaft (full 2-story height >= maxHelixH + 3.0m) */}
      <mesh position={[0, (maxHelixH + 3.1) * 0.5, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[innerR - 0.04, innerR - 0.04, maxHelixH + 3.1, 40]} />
        <meshStandardMaterial color={coreColor} roughness={0.88} />
      </mesh>
      <mesh position={[0, maxHelixH + 3.22, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[innerR + 0.18, innerR + 0.06, 0.28, 40]} />
        <meshStandardMaterial color={concreteWallColor} roughness={0.84} />
      </mesh>

      {/* Core shaft 1F→2F ↑ / 2F→1F ↓ directional signage plaques */}
      {[
        { th: -Math.PI * 0.25, y: 2.35, tex: sign2FTex },
        { th: Math.PI * 0.45, y: 3.65, tex: sign2FTex },
        { th: Math.PI * 1.15, y: 4.85, tex: signB1Tex },
        { th: -Math.PI * 0.65, y: 2.15, tex: signB1Tex },
      ].map((s, idx) => {
        const p = physToThree((innerR + 0.06) * Math.cos(s.th), (innerR + 0.06) * Math.sin(s.th), s.y);
        return (
          <mesh key={idx} position={p} rotation={[0, s.th + Math.PI / 2, 0]}>
            <planeGeometry args={[2.25, 1.12]} />
            <meshStandardMaterial map={s.tex ?? undefined} roughness={0.38} />
          </mesh>
        );
      })}

      {/* Ventilated rear/side perimeter structural columns (foreground South cutaway stays 100% open to camera) */}
      {perimeterColumns.map((col, idx) => (
        <group key={idx} position={col.pos} rotation={[0, col.angle, 0]}>
          <mesh position={[0, 3.7, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.52, 7.4, 0.58]} />
            <meshStandardMaterial color={concreteWallColor} roughness={0.86} />
          </mesh>
          <mesh position={[0.28, 3.7, 0]}>
            <boxGeometry args={[0.08, 7.0, 0.12]} />
            <meshStandardMaterial color={louverColor} roughness={0.48} metalness={0.55} />
          </mesh>
        </group>
      ))}

      {/* Cutaway rear 2F upper parking deck + elevated architectural roof canopy slab */}
      <mesh geometry={upperSlabGeom} castShadow receiveShadow>
        <meshStandardMaterial color={deckColor} roughness={0.86} />
      </mesh>
      <mesh geometry={upperParapetGeom} castShadow receiveShadow>
        <meshStandardMaterial color={concreteWallColor} roughness={0.86} />
      </mesh>
      <mesh geometry={cutawayRoofGeom} castShadow receiveShadow>
        <meshStandardMaterial color={concreteWallColor} roughness={0.86} />
      </mesh>

      {/* REG-016 + REG-032: Upright blind-corner convex mirrors wall-mounted on outer guardwall (height 1.72m, pitched -10° downward facing oncoming curve traffic; NEVER facing +Y sky!) */}
      {convexMirrors.map((m, idx) => (
        <group key={idx} position={m.pos} name="outer-wall-convex-mirror">
          {/* Wall anchor flange & galvanized L-bracket bolted cleanly into outer concrete guardwall */}
          <group rotation={[0, m.wallYaw, 0]}>
            <mesh position={[-0.16, 0, 0]} castShadow>
              <boxGeometry args={[0.06, 0.24, 0.2]} />
              <meshStandardMaterial color={louverColor} roughness={0.45} metalness={0.68} />
            </mesh>
            <mesh position={[-0.08, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.028, 0.032, 0.2, 8]} />
              <meshStandardMaterial color={louverColor} roughness={0.45} metalness={0.65} />
            </mesh>
            {/* Vertical support stem tying down cleanly into guardwall top */}
            <mesh position={[-0.14, -0.32, 0]}>
              <cylinderGeometry args={[0.03, 0.034, 0.64, 8]} />
              <meshStandardMaterial color={louverColor} roughness={0.45} metalness={0.65} />
            </mesh>
          </group>

          {/* Upright mirror head aimed inward along curve, pitched -10° downward so dome normal points horizontally toward oncoming headlights */}
          <group rotation={[0, m.yaw, 0]} name="convex-mirror-upright-head">
            <group rotation={[0, 0, -Math.PI / 2 - (10 * Math.PI) / 180]}>
              {/* Reflective safety orange hood rim (local +Y axis now points along +X inward & -10° downward!) */}
              <mesh castShadow>
                <cylinderGeometry args={[0.42, 0.44, 0.1, 24]} />
                <meshStandardMaterial color="#E06D28" roughness={0.42} />
              </mesh>
              {/* Dark back shell */}
              <mesh position={[0, -0.055, 0]}>
                <cylinderGeometry args={[0.4, 0.36, 0.04, 24]} />
                <meshStandardMaterial color="#2A303C" roughness={0.62} metalness={0.35} />
              </mesh>
              {/* Convex wide-angle specular mirror dome protruding along local +Y (world inward -10° down) */}
              <mesh position={[0, 0.02, 0]}>
                <sphereGeometry args={[0.37, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42]} />
                <meshStandardMaterial color="#EAF2FA" roughness={0.05} metalness={0.95} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </group>
  );
}
