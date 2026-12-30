import type {
  DimensionsConfig,
  EntityType,
  OpponentMode,
  RoadGeometry,
  ScenarioMeta,
  SignalAspect,
  SignalAxis,
  SignalPhaseSnapshot,
  SimEntityState,
  SimFrame,
  TrajectoryActor,
} from '../types/tad';
import { normalizeAngleRad } from './coords';
import {
  applyHeadingSmoothingAndVruAlignment,
  extractCrosswalkZones,
  findCrosswalkApproaches,
  hasLeftTurnOpposingConflict,
  isFreewayWithRightShoulder,
  isVruOccupyingCrosswalk,
  resolveActorTrafficClassification,
  testObbOverlap2D,
  WALKING_VRU_TYPES,
  type CrosswalkApproach,
} from './taiwanTrafficRules';

/**
 * Signal prohibition tokens matching TaiwanSignalsRig (REG-012):
 * Parking lots, bridges, freeways/expressways, tunnels, rural farm roads, alleys, markets,
 * roundabouts, workzones, and road crashes do NOT use cantilever intersection traffic signals.
 */
const SIGNAL_FORBIDDEN_TOKENS = [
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

const VRU_TYPES = new Set<EntityType>([
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
  'flagger',
  'crossing_guard',
]);

/** Multi-leg urban intersections where EW cross-arterial clears first (0..10s) and EGO crosses at 11..19s. */
const CROSS_FIRST_CODES = new Set(['S10', 'S11', 'S12']);

/**
 * Whether this scenario/road uses an active cantilever traffic signal state machine.
 */
export function hasActiveTrafficSignal(
  roadGeometry: RoadGeometry | null | undefined,
  scenario?: ScenarioMeta | null
): boolean {
  if (!roadGeometry) return false;
  const signals = roadGeometry.tw_signals ?? [];
  if (
    signals.some(
      (s) => s.kind === 'flashing_yellow_red' || s.kind === 'rail_crossing'
    )
  ) {
    return false;
  }
  const blueprintId = String(roadGeometry.metadata?.blueprint_id ?? '').toLowerCase();
  const structureType = String(
    roadGeometry.metadata?.structure_type ?? ''
  ).toLowerCase();
  const roadClass = (
    scenario?.road_blueprint?.road_class ??
    scenario?.road_spec?.road_class ??
    ''
  ).toLowerCase();
  const templateId = (scenario?.template_id ?? '').toLowerCase();
  const combined = `${blueprintId} ${structureType} ${roadClass} ${templateId}`;
  return !SIGNAL_FORBIDDEN_TOKENS.some((tok) => combined.includes(tok));
}

/**
 * Resolve which world road axis (`'ew'` or `'ns'`) serves the EGO vehicle (`primaryAxis`).
 */
export function resolvePrimaryAxisWorld(
  scenario?: ScenarioMeta | null,
  _roadGeometry?: RoadGeometry | null,
  egoEntryHeading?: number
): 'ew' | 'ns' {
  const code = scenario?.code ?? '';
  if (CROSS_FIRST_CODES.has(code)) return 'ns';
  if (typeof egoEntryHeading === 'number' && Number.isFinite(egoEntryHeading)) {
    return Math.abs(Math.sin(egoEntryHeading)) > Math.abs(Math.cos(egoEntryHeading))
      ? 'ns'
      : 'ew';
  }
  return 'ew';
}

/**
 * Map a vehicle heading (physics radians, 0 = East, +PI/2 = North) to `'primary'` or `'cross'` axis.
 */
export function resolveAxisForHeading(
  headingRad: number,
  primaryAxisWorld: 'ew' | 'ns'
): SignalAxis {
  const isVehicleNs = Math.abs(Math.sin(headingRad)) > Math.abs(Math.cos(headingRad));
  if (primaryAxisWorld === 'ns') {
    return isVehicleNs ? 'primary' : 'cross';
  }
  return isVehicleNs ? 'cross' : 'primary';
}

/**
 * Single Authoritative Traffic Signal Phase State Machine.
 *
 * Hard Safety Invariants (guaranteed at EVERY `simTime`):
 * 1. Mutual Exclusion: Whenever `primary` is `GREEN` or `YELLOW`, `cross` is 100% forced `RED`
 *    (and vice versa). Simultaneous green or green-vs-yellow is mathematically impossible.
 * 2. Clearance Buffer: Every phase transition includes a mandatory `1.0s` `ALL_RED` interval.
 * 3. Single Sync Source: 3D cantilever signals (`TaiwanSignalsRig`), NPC stop-line governor,
 *    and HUD pill all read this exact function.
 */
export function resolveSignalPhase(
  simTime: number,
  scenario?: ScenarioMeta | null,
  roadGeometry?: RoadGeometry | null,
  egoEntryHeading?: number,
  primaryTransitEndS?: number
): SignalPhaseSnapshot {
  const safeT = Number.isFinite(simTime) && simTime > 0 ? simTime : 0;
  const primaryAxisWorld = resolvePrimaryAxisWorld(
    scenario,
    roadGeometry,
    egoEntryHeading
  );

  if (!hasActiveTrafficSignal(roadGeometry, scenario)) {
    return {
      active: false,
      simTime: safeT,
      primaryAxisWorld,
      primary: 'GREEN',
      cross: 'RED',
      isAllRed: false,
      primaryLeftArrow: false,
      crossLeftArrow: false,
      phaseLabel: 'UNSIGNALIZED',
      remainingSec: 0,
    };
  }

  const code = scenario?.code ?? '';
  const yellowS = 2.0;
  const allRedS = 1.0;

  let primary: SignalAspect = 'RED';
  let cross: SignalAspect = 'RED';
  let isAllRed = false;
  let primaryLeftArrow = false;
  let crossLeftArrow = false;
  let phaseLabel = 'ALL_RED';
  let remainingSec = 0;

  if (CROSS_FIRST_CODES.has(code)) {
    // S10 / S11 / S12: EW cross arterial clears 0..10s, 1.0s ALL_RED 10..11s, EGO primary green 11..23s
    const crossGreenS = 8.0;
    const primaryGreenS = 12.0;
    const t0 = crossGreenS; // 8.0
    const t1 = t0 + yellowS; // 10.0
    const t2 = t1 + allRedS; // 11.0
    const t3 = t2 + primaryGreenS; // 23.0
    const t4 = t3 + yellowS; // 25.0
    const cycle = t4 + allRedS; // 26.0
    const tMod = ((safeT % cycle) + cycle) % cycle;

    if (tMod < t0) {
      cross = 'GREEN';
      primary = 'RED';
      crossLeftArrow = tMod < 4.0;
      phaseLabel = 'CROSS_GREEN';
      remainingSec = t0 - tMod;
    } else if (tMod < t1) {
      cross = 'YELLOW';
      primary = 'RED';
      phaseLabel = 'CROSS_YELLOW';
      remainingSec = t1 - tMod;
    } else if (tMod < t2) {
      cross = 'RED';
      primary = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = t2 - tMod;
    } else if (tMod < t3) {
      primary = 'GREEN';
      cross = 'RED';
      primaryLeftArrow = tMod < t2 + 5.0;
      phaseLabel = 'PRIMARY_GREEN';
      remainingSec = t3 - tMod;
    } else if (tMod < t4) {
      primary = 'YELLOW';
      cross = 'RED';
      phaseLabel = 'PRIMARY_YELLOW';
      remainingSec = t4 - tMod;
    } else {
      primary = 'RED';
      cross = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = cycle - tMod;
    }
  } else if (code === 'S38') {
    // S38 Hospital ER mid-block signalized pedestrian crosswalk (28.0s cycle, >= 1.0s ALL_RED clearance):
    // 0..4.0s Vehicle Green -> 4.0..5.5s Yellow -> 5.5..6.5s ALL_RED
    // -> 6.5..17.5s Pedestrian Green (11.0s) -> 17.5..19.5s Pedestrian Flash (2.0s)
    // -> 19.5..20.5s ALL_RED -> 20.5..28.0s Vehicle Green
    const cycle = 28.0;
    const tMod = ((safeT % cycle) + cycle) % cycle;

    if (tMod < 4.0) {
      primary = 'GREEN';
      cross = 'RED';
      phaseLabel = 'PRIMARY_GREEN';
      remainingSec = 4.0 - tMod;
    } else if (tMod < 5.5) {
      primary = 'YELLOW';
      cross = 'RED';
      phaseLabel = 'PRIMARY_YELLOW';
      remainingSec = 5.5 - tMod;
    } else if (tMod < 6.5) {
      primary = 'RED';
      cross = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = 6.5 - tMod;
    } else if (tMod < 17.5) {
      primary = 'RED';
      cross = 'GREEN';
      phaseLabel = 'PED_CROSS_GREEN';
      remainingSec = 17.5 - tMod;
    } else if (tMod < 19.5) {
      primary = 'RED';
      cross = 'YELLOW';
      phaseLabel = 'PED_CROSS_FLASH';
      remainingSec = 19.5 - tMod;
    } else if (tMod < 20.5) {
      primary = 'RED';
      cross = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = 20.5 - tMod;
    } else {
      primary = 'GREEN';
      cross = 'RED';
      phaseLabel = 'PRIMARY_GREEN';
      remainingSec = cycle - tMod;
    }
  } else {
    // S01 (4-way standard intersection) & all straight-through EGO-green signalized corridors:
    // primaryAxis is GREEN during EGO's transit while crossAxis is 100% RED.
    const defaultPrimaryGreen = 23.0;
    const primaryGreenS =
      code === 'S01'
        ? defaultPrimaryGreen
        : Math.max(
            defaultPrimaryGreen,
            Math.min(
              42.0,
              primaryTransitEndS && Number.isFinite(primaryTransitEndS)
                ? Math.ceil(primaryTransitEndS + 1.5)
                : defaultPrimaryGreen
            )
          );
    const crossGreenS = 10.0;
    const t0 = primaryGreenS;
    const t1 = t0 + yellowS;
    const t2 = t1 + allRedS;
    const t3 = t2 + crossGreenS;
    const t4 = t3 + yellowS;
    const cycle = t4 + allRedS;
    const tMod = ((safeT % cycle) + cycle) % cycle;

    if (tMod < t0) {
      primary = 'GREEN';
      cross = 'RED';
      primaryLeftArrow = tMod < 5.5;
      phaseLabel = 'PRIMARY_GREEN';
      remainingSec = t0 - tMod;
    } else if (tMod < t1) {
      primary = 'YELLOW';
      cross = 'RED';
      phaseLabel = 'PRIMARY_YELLOW';
      remainingSec = t1 - tMod;
    } else if (tMod < t2) {
      primary = 'RED';
      cross = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = t2 - tMod;
    } else if (tMod < t3) {
      cross = 'GREEN';
      primary = 'RED';
      crossLeftArrow = tMod < t2 + 4.0;
      phaseLabel = 'CROSS_GREEN';
      remainingSec = t3 - tMod;
    } else if (tMod < t4) {
      cross = 'YELLOW';
      primary = 'RED';
      phaseLabel = 'CROSS_YELLOW';
      remainingSec = t4 - tMod;
    } else {
      primary = 'RED';
      cross = 'RED';
      isAllRed = true;
      phaseLabel = 'ALL_RED';
      remainingSec = cycle - tMod;
    }
  }

  // Hard defensive mutual-exclusion invariant clamp
  if (primary === 'GREEN' || primary === 'YELLOW') {
    cross = 'RED';
  } else if (cross === 'GREEN' || cross === 'YELLOW') {
    primary = 'RED';
  }

  return {
    active: true,
    simTime: safeT,
    primaryAxisWorld,
    primary,
    cross,
    isAllRed,
    primaryLeftArrow,
    crossLeftArrow,
    phaseLabel,
    remainingSec,
  };
}

/**
 * Identify scripted violator / emergency vehicles exempt from ambient traffic yielding (`!npc.isScriptedViolator`).
 * Delegates directly to `resolveActorTrafficClassification` in `taiwanTrafficRules.ts`.
 */
export function isScriptedViolator(
  actor: TrajectoryActor,
  scenario?: ScenarioMeta | null,
  opponentMode: OpponentMode = 'yielding'
): boolean {
  return resolveActorTrafficClassification(
    scenario?.code ?? '',
    actor,
    opponentMode
  ).isScriptedViolator;
}

export interface StopLineSpec {
  id: string;
  /** Midpoint of stop line in physics coordinates. */
  mx: number;
  my: number;
  /** Approach direction (heading radians) of vehicles required to stop at this line. */
  approachHeading: number;
  /** Orientation of the stop line segment ('vertical' blocks EW travel; 'horizontal' blocks NS travel). */
  orientation: 'vertical' | 'horizontal';
  /** Coordinate along the travel axis (x for vertical stop line, y for horizontal stop line). */
  lineCoord: number;
  /** Lateral interval [minLat, maxLat] covered by this stop line. */
  minLat: number;
  maxLat: number;
}

/**
 * Extract approach stop lines from `roadGeometry.markings` (`kind === 'stop_line'`).
 */
export function extractStopLines(
  roadGeometry: RoadGeometry | null | undefined
): StopLineSpec[] {
  if (!roadGeometry?.markings?.length) return [];
  const out: StopLineSpec[] = [];
  let idx = 0;

  for (const m of roadGeometry.markings) {
    if (m.kind !== 'stop_line' || !m.points || m.points.length < 2) continue;
    const p0 = m.points[0];
    const p1 = m.points[m.points.length - 1];
    const dx = Math.abs(p1[0] - p0[0]);
    const dy = Math.abs(p1[1] - p0[1]);
    const mx = (p0[0] + p1[0]) * 0.5;
    const my = (p0[1] + p1[1]) * 0.5;

    if (dy >= dx) {
      // Vertical segment (x = const) serving Eastbound (y < 0 right-hand lane) or Westbound (y > 0)
      const approachHeading = my <= 0 ? 0 : Math.PI;
      out.push({
        id: `sl_${idx++}`,
        mx,
        my,
        approachHeading,
        orientation: 'vertical',
        lineCoord: mx,
        minLat: Math.min(p0[1], p1[1]),
        maxLat: Math.max(p0[1], p1[1]),
      });
    } else {
      // Horizontal segment (y = const) serving Northbound (x > 0 right-hand lane) or Southbound (x < 0)
      const approachHeading = mx >= 0 ? Math.PI / 2 : -Math.PI / 2;
      out.push({
        id: `sl_${idx++}`,
        mx,
        my,
        approachHeading,
        orientation: 'horizontal',
        lineCoord: my,
        minLat: Math.min(p0[0], p1[0]),
        maxLat: Math.max(p0[0], p1[0]),
      });
    }
  }
  return out;
}

interface ActorPolyline {
  actor: TrajectoryActor;
  halfLen: number;
  halfWid: number;
  isVehicle: boolean;
  isScooter: boolean;
  isGoverned: boolean;
  /** Cumulative arc length s[k] at raw frame k. */
  s: number[];
  raw: (SimEntityState | null)[];
  totalArcLen: number;
  /** First simulation time where raw vehicle actually starts moving (speed > 0.15). */
  naturalStartT: number;
  /** Matched stop line arc-length (center s where front bumper reaches stopLine). */
  stopLineFrontS: number | null;
  stopLineHeading: number;
  /** Crosswalks crossed along this vehicle's path for VRU priority yielding. */
  crosswalkApproaches: CrosswalkApproach[];
  /** Whether this actor belongs to a freeway ramp/exit lane (exempt from mainline shoulder clamp). */
  isRampOrExit: boolean;
}

function resolveActorLength(
  actor: TrajectoryActor,
  dimensions?: DimensionsConfig | null
): number {
  if (typeof actor.length === 'number' && Number.isFinite(actor.length) && actor.length > 0.3) {
    return actor.length;
  }
  const dim = dimensions?.entities?.[actor.type];
  if (dim && typeof dim.length === 'number' && dim.length > 0.3) return dim.length;
  return actor.type === 'scooter' || actor.type === 'micro_ebike' ? 1.9 : 4.6;
}

function resolveActorWidth(
  actor: TrajectoryActor,
  dimensions?: DimensionsConfig | null
): number {
  if (typeof actor.width === 'number' && Number.isFinite(actor.width) && actor.width > 0.2) {
    return actor.width;
  }
  const dim = dimensions?.entities?.[actor.type];
  if (dim && typeof dim.width === 'number' && dim.width > 0.2) return dim.width;
  return actor.type === 'scooter' || actor.type === 'micro_ebike' ? 0.72 : 1.88;
}

function samplePolylineAtS(poly: ActorPolyline, targetS: number): SimEntityState | null {
  const sArr = poly.s;
  const raw = poly.raw;
  const n = sArr.length;
  if (n === 0) return null;
  if (targetS <= 0) {
    return raw[0];
  }
  if (targetS >= poly.totalArcLen) {
    for (let i = n - 1; i >= 0; i--) {
      if (raw[i]) return raw[i];
    }
    return raw[0];
  }

  // Binary search for segment [lo, lo + 1] bracketing targetS
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (sArr[mid] <= targetS) lo = mid;
    else hi = mid;
  }
  const e0 = raw[lo];
  const e1 = raw[hi] ?? e0;
  if (!e0) return e1;
  if (!e1 || hi === lo) return e0;

  const span = sArr[hi] - sArr[lo];
  const alpha = span > 1e-5 ? Math.max(0, Math.min(1, (targetS - sArr[lo]) / span)) : 0;
  const dH = normalizeAngleRad(e1.heading - e0.heading);

  return {
    ...e0,
    x: e0.x + (e1.x - e0.x) * alpha,
    y: e0.y + (e1.y - e0.y) * alpha,
    ...(typeof e0.z === 'number' || typeof e1.z === 'number'
      ? { z: (e0.z ?? 0) + ((e1.z ?? 0) - (e0.z ?? 0)) * alpha }
      : {}),
    ...(typeof e0.pitch === 'number' || typeof e1.pitch === 'number'
      ? { pitch: (e0.pitch ?? 0) + ((e1.pitch ?? 0) - (e0.pitch ?? 0)) * alpha }
      : {}),
    heading: normalizeAngleRad(e0.heading + dH * alpha),
    speed: e0.speed + (e1.speed - e0.speed) * alpha,
    steer: e0.steer + (e1.steer - e0.steer) * alpha,
    v: (e0.v ?? 1.0) + ((e1.v ?? 1.0) - (e0.v ?? 1.0)) * alpha,
    phase: e0.phase + (e1.phase - e0.phase) * alpha,
  };
}

function findStopLineCrossingS(
  poly: ActorPolyline,
  stopLines: StopLineSpec[]
): { frontS: number; heading: number } | null {
  if (!stopLines.length || poly.totalArcLen < 1.0) return null;
  const n = poly.raw.length;

  for (let i = 0; i < n - 1; i++) {
    const a = poly.raw[i];
    const b = poly.raw[i + 1];
    if (!a || !b) continue;
    const segLen = poly.s[i + 1] - poly.s[i];
    if (segLen < 1e-4) continue;

    for (const sl of stopLines) {
      const hDiff = Math.abs(normalizeAngleRad(a.heading - sl.approachHeading));
      if (hDiff > 0.55) continue;

      if (sl.orientation === 'vertical') {
        const dirSign = Math.cos(sl.approachHeading) >= 0 ? 1 : -1;
        // Front bumper coordinate along X
        const fA = a.x + dirSign * poly.halfLen;
        const fB = b.x + dirSign * poly.halfLen;
        const dA = (fA - sl.lineCoord) * dirSign;
        const dB = (fB - sl.lineCoord) * dirSign;
        if (dA <= 0.15 && dB >= -0.05 && dB > dA + 1e-4) {
          const frac = Math.max(0, Math.min(1, (0 - dA) / (dB - dA)));
          const crossY = a.y + (b.y - a.y) * frac;
          if (crossY >= sl.minLat - 1.5 && crossY <= sl.maxLat + 1.5) {
            return {
              frontS: poly.s[i] + segLen * frac + poly.halfLen,
              heading: sl.approachHeading,
            };
          }
        }
      } else {
        const dirSign = Math.sin(sl.approachHeading) >= 0 ? 1 : -1;
        // Front bumper coordinate along Y
        const fA = a.y + dirSign * poly.halfLen;
        const fB = b.y + dirSign * poly.halfLen;
        const dA = (fA - sl.lineCoord) * dirSign;
        const dB = (fB - sl.lineCoord) * dirSign;
        if (dA <= 0.15 && dB >= -0.05 && dB > dA + 1e-4) {
          const frac = Math.max(0, Math.min(1, (0 - dA) / (dB - dA)));
          const crossX = a.x + (b.x - a.x) * frac;
          if (crossX >= sl.minLat - 1.5 && crossX <= sl.maxLat + 1.5) {
            return {
              frontS: poly.s[i] + segLen * frac + poly.halfLen,
              heading: sl.approachHeading,
            };
          }
        }
      }
    }
  }
  return null;
}

/**
 * Deterministic, Non-Mutating Runtime Traffic Signal, Taiwan Right-of-Way & OBB Safety Governor.
 *
 * Runs ONCE per scenario/policy load (< 3ms) to produce scrub-safe governed frames:
 * - NEVER modifies `rawFrames.length`, `frame.t`, or `EGO`'s `(x, y)` trajectory (timeline `progress: 0 -> 1`
 *   is 100% independent and guaranteed to complete smoothly across all S01–S40).
 * - Governs all non-violator ambient vehicle NPCs (`!isScriptedViolator`):
 *   Rule A: Red/yellow stop-line braking (`1.2–2.2m` before `stopLineS`, already-past clears cleanly).
 *   Rule B: Same-lane car-following (`minGap = 2.0 + v * 0.65`, zero overlap/Z-fighting).
 *   Rule C: Crosswalk VRU priority yielding (`2.0–3.0m` before occupied crosswalk) + general VRU protection.
 *   Rule D: Intersection left-turn yield to oncoming straight traffic (`brake = true`, `turnSignal = 'left'`).
 *   Rule E: Scooter lateral clearance (`>= 0.60m`) + final-layer 2D SAT OBB Anti-Clipping Safety Guard.
 *   Rule F: Freeway `3.00m` rightmost shoulder protection + post-pass heading smoothing & VRU walk-vector alignment.
 */
export function buildGovernedPolicyFrames(
  rawFrames: SimFrame[],
  actors: TrajectoryActor[],
  scenario: ScenarioMeta | null | undefined,
  roadGeometry: RoadGeometry | null | undefined,
  dimensions: DimensionsConfig | null | undefined,
  dt: number,
  opponentMode: OpponentMode = 'yielding'
): SimFrame[] {
  if (!rawFrames.length || !actors.length) return rawFrames;

  const signalActive = hasActiveTrafficSignal(roadGeometry, scenario);
  const stopLines = signalActive ? extractStopLines(roadGeometry) : [];
  const crosswalkZones = extractCrosswalkZones(roadGeometry);
  const isFreewayShoulder = isFreewayWithRightShoulder(scenario, roadGeometry);
  const safeDt = dt > 1e-4 ? dt : 0.1;

  // Determine EGO entry heading for primaryAxis detection
  const egoFirst = rawFrames[0].entities.find((e) => e.id === 'EGO');
  const egoEntryHeading = egoFirst?.heading ?? 0;

  // Estimate EGO transit end time for straight-through corridors
  let egoTransitEndS = 0;
  for (let k = 0; k < rawFrames.length; k++) {
    const e = rawFrames[k].entities.find((ent) => ent.id === 'EGO');
    if (e && (e.v ?? 1) > 0.15 && Math.abs(e.speed) > 0.25) {
      egoTransitEndS = rawFrames[k].t;
    }
  }

  // Build per-actor 1D polylines
  const actorMap = new Map<string, TrajectoryActor>();
  for (const a of actors) actorMap.set(a.id, a);

  const entityIds = rawFrames[0].entities.map((e) => e.id);
  const polylines = new Map<string, ActorPolyline>();
  const vehicleIdSet = new Set<string>();

  for (const id of entityIds) {
    const actor = actorMap.get(id);
    if (!actor) continue;
    const isVehicle = !VRU_TYPES.has(actor.type);
    if (isVehicle) vehicleIdSet.add(id);
    const isScooter =
      actor.type === 'scooter' ||
      actor.type === 'micro_ebike' ||
      actor.type === 'bicycle';
    const halfLen = resolveActorLength(actor, dimensions) * 0.5;
    const halfWid = resolveActorWidth(actor, dimensions) * 0.5;
    const sArr = new Array<number>(rawFrames.length);
    const rawArr = new Array<SimEntityState | null>(rawFrames.length);

    let cumS = 0;
    let prevX: number | null = null;
    let prevY: number | null = null;
    let naturalStartT = Infinity;
    let minRawY = Infinity;

    for (let k = 0; k < rawFrames.length; k++) {
      const ent = rawFrames[k].entities.find((e) => e.id === id) ?? null;
      rawArr[k] = ent;
      if (ent) {
        if (ent.y < minRawY) minRawY = ent.y;
        if (prevX !== null && prevY !== null) {
          const stepDist = Math.hypot(ent.x - prevX, ent.y - prevY);
          // Only accumulate forward arc length (ignore pure reversing)
          const fwdDot =
            (ent.x - prevX) * Math.cos(ent.heading) +
            (ent.y - prevY) * Math.sin(ent.heading);
          if (fwdDot > -0.02) {
            cumS += stepDist;
          }
        }
        prevX = ent.x;
        prevY = ent.y;
        if (naturalStartT === Infinity && ent.speed > 0.15) {
          naturalStartT = rawFrames[k].t;
        }
      }
      sArr[k] = cumS;
    }

    // Check if actor reverses anywhere (reversing maneuvers like S40/parking bypass longitudinal governor)
    const hasReversing = rawArr.some(
      (e) => e && (Boolean(e.reverse) || e.speed < -0.1 || e.state === 'reversing')
    );

    const isGoverned =
      isVehicle &&
      id !== 'EGO' &&
      !hasReversing &&
      cumS >= 0.5 &&
      !isScriptedViolator(actor, scenario, opponentMode);

    const isRampOrExit =
      /^Q_EXIT_|RAMP|EXIT/i.test(id) || (isFreewayShoulder && minRawY < -2.2);

    const poly: ActorPolyline = {
      actor,
      halfLen,
      halfWid,
      isVehicle,
      isScooter,
      isGoverned,
      s: sArr,
      raw: rawArr,
      totalArcLen: cumS,
      naturalStartT: Number.isFinite(naturalStartT) ? naturalStartT : 0,
      stopLineFrontS: null,
      stopLineHeading: rawArr[0]?.heading ?? 0,
      crosswalkApproaches: [],
      isRampOrExit,
    };

    if (isGoverned && stopLines.length > 0) {
      const match = findStopLineCrossingS(poly, stopLines);
      if (match) {
        poly.stopLineFrontS = match.frontS;
        poly.stopLineHeading = match.heading;
      }
    }

    if (isGoverned && crosswalkZones.length > 0) {
      poly.crosswalkApproaches = findCrosswalkApproaches(
        sArr,
        rawArr,
        halfLen,
        crosswalkZones
      );
    }

    polylines.set(id, poly);
  }

  // Pre-compute initial frame-0 pairwise gaps so tight pre-existing queues never snap backward
  const initialPairGap = new Map<string, number>();
  const f0Vehicles = rawFrames[0].entities.filter((e) => polylines.get(e.id)?.isVehicle);
  for (let i = 0; i < f0Vehicles.length; i++) {
    const a = f0Vehicles[i];
    const pA = polylines.get(a.id)!;
    const cosA = Math.cos(a.heading);
    const sinA = Math.sin(a.heading);
    for (let j = 0; j < f0Vehicles.length; j++) {
      if (i === j) continue;
      const b = f0Vehicles[j];
      const pB = polylines.get(b.id)!;
      if (Math.abs(normalizeAngleRad(b.heading - a.heading)) > 0.45) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const longDist = dx * cosA + dy * sinA;
      const latDist = Math.abs(-dx * sinA + dy * cosA);
      if (longDist > 0 && latDist < 1.35) {
        initialPairGap.set(`${a.id}->${b.id}`, longDist - pA.halfLen - pB.halfLen);
      }
    }
  }

  // Per-actor runtime kinematic state
  const curS = new Map<string, number>();
  const curV = new Map<string, number>();
  const diverged = new Map<string, boolean>();

  for (const [id, poly] of polylines) {
    curS.set(id, 0);
    curV.set(id, Math.max(0, poly.raw[0]?.speed ?? 0));
    diverged.set(id, false);
  }

  const COMF_DECEL = 3.0; // m/s^2 (within 2.5-3.5 m/s^2 spec)
  const MAX_DECEL = 3.5;
  const MAX_ACCEL = 2.6;
  const STOP_MARGIN_TARGET = 1.65; // m before stop line (within 1.2-2.2m spec)
  const STOP_MARGIN_HARD = 1.25; // hard front-bumper clearance guard

  const outFrames: SimFrame[] = new Array(rawFrames.length);
  let prevFrameEntities: SimEntityState[] = rawFrames[0].entities;

  for (let k = 0; k < rawFrames.length; k++) {
    const rawFrame = rawFrames[k];
    const t = rawFrame.t;
    const phase = signalActive
      ? resolveSignalPhase(t, scenario, roadGeometry, egoEntryHeading, egoTransitEndS)
      : null;

    if (k === 0) {
      outFrames[0] = rawFrame;
      prevFrameEntities = rawFrame.entities;
      continue;
    }

    const nextEntities: SimEntityState[] = new Array(rawFrame.entities.length);

    // Map previous-step vehicle states and active walking VRUs for Rules B/C/D/E
    const prevById = new Map<string, SimEntityState>();
    const activeWalkingVrus: SimEntityState[] = [];
    for (let i = 0; i < prevFrameEntities.length; i++) {
      const pe = prevFrameEntities[i];
      prevById.set(pe.id, pe);
      const act = actorMap.get(pe.id);
      if (act && WALKING_VRU_TYPES.has(act.type) && (pe.v ?? 1.0) > 0.12) {
        activeWalkingVrus.push(pe);
      }
    }

    for (let idx = 0; idx < rawFrame.entities.length; idx++) {
      const rawEnt = rawFrame.entities[idx];
      const poly = polylines.get(rawEnt.id);

      if (!poly || !poly.isGoverned) {
        nextEntities[idx] = rawEnt;
        continue;
      }

      const prevS = curS.get(rawEnt.id) ?? 0;
      const prevV = curV.get(rawEnt.id) ?? 0;
      const wasDiverged = diverged.get(rawEnt.id) ?? false;

      const curPose = samplePolylineAtS(poly, prevS) ?? rawEnt;
      const curVis = curPose.v ?? 1.0;

      // If already despawned at road end, freeze cleanly
      if (curVis <= 0.05 && prevS >= poly.totalArcLen - 0.5) {
        nextEntities[idx] = { ...curPose, speed: 0, v: 0, brake: false };
        continue;
      }

      // Natural desired speed: respect scripted departure time and never run ahead of raw polyline s[k]
      const rawS = poly.s[k];
      let vTarget = t < poly.naturalStartT ? 0 : Math.max(0, rawEnt.speed);
      if (wasDiverged && t >= poly.naturalStartT && prevS < poly.totalArcLen - 0.4) {
        if (prevS < rawS - 0.25) {
          // Catch up smoothly along polyline once red light turns green or lead car clears,
          // never exceeding raw trajectory position `rawS`.
          const aheadPose = samplePolylineAtS(poly, Math.min(poly.totalArcLen, prevS + 2.0));
          const cruiseSpeed = Math.max(curPose.speed, aheadPose?.speed ?? 0, 4.2);
          const gapToRaw = Math.max(0, rawS - prevS);
          const remToEnd = Math.max(0, poly.totalArcLen - prevS);
          const catchupCap = Math.max(rawEnt.speed, Math.sqrt(2 * 2.5 * gapToRaw));
          const endCap = remToEnd < 4.0 ? Math.sqrt(2 * 2.5 * remToEnd) : cruiseSpeed;
          vTarget = Math.min(cruiseSpeed, catchupCap, endCap);
        } else {
          vTarget = Math.max(0, rawEnt.speed);
        }
      }

      let holdingForRed = false;
      let brakingForFollow = false;
      let holdingForVru = false;
      let holdingForLeftTurn = false;
      let holdingForObb = false;
      let obbHardFreeze = false;
      let cwHardStopFrontS: number | null = null;

      // ---------------------------------------------------------------------
      // Rule A: Signalized Intersection Stop-Line Control (Non-Violators)
      // ---------------------------------------------------------------------
      if (phase && phase.active && poly.stopLineFrontS !== null) {
        const sFront = prevS + poly.halfLen;
        // Only govern vehicles that have NOT already crossed the stop line
        if (sFront <= poly.stopLineFrontS - 0.35) {
          const axis = resolveAxisForHeading(
            poly.stopLineHeading,
            phase.primaryAxisWorld
          );
          const aspect = axis === 'primary' ? phase.primary : phase.cross;
          const targetFrontStopS = poly.stopLineFrontS - STOP_MARGIN_TARGET;
          const distToStop = targetFrontStopS - sFront;
          const safeStopDist = (prevV * prevV) / (2 * COMF_DECEL) + 0.45;

          const mustStop =
            aspect === 'RED' || (aspect === 'YELLOW' && distToStop > safeStopDist);

          if (mustStop && distToStop < 22.0) {
            holdingForRed = true;
            const vStopCap =
              distToStop <= 0.06 ? 0 : Math.sqrt(2 * COMF_DECEL * distToStop);
            if (vStopCap < vTarget) {
              vTarget = vStopCap;
            }
          }
        }
      }

      // ---------------------------------------------------------------------
      // Rule C: Crosswalk VRU Priority Yielding (2.0-3.0m before occupied crosswalk)
      //         + General Forward VRU Collision Avoidance
      // ---------------------------------------------------------------------
      if (activeWalkingVrus.length > 0) {
        const sFront = prevS + poly.halfLen;
        for (let cwi = 0; cwi < poly.crosswalkApproaches.length; cwi++) {
          const app = poly.crosswalkApproaches[cwi];
          // Only govern vehicles that have NOT yet entered the crosswalk
          if (sFront > app.entryFrontS - 0.3) continue;
          if (!isVruOccupyingCrosswalk(app.zone, activeWalkingVrus, curPose)) continue;

          const targetCwStopFrontS = app.entryFrontS - 2.4; // squarely inside 2.0-3.0m
          const distToCwStop = targetCwStopFrontS - sFront;
          if (distToCwStop < 18.0) {
            holdingForVru = true;
            cwHardStopFrontS = app.entryFrontS - 1.95;
            const vCwCap =
              distToCwStop <= 0.06 ? 0 : Math.sqrt(2 * COMF_DECEL * distToCwStop);
            if (vCwCap < vTarget) {
              vTarget = vCwCap;
            }
          }
        }

        // Check whether ungoverned EGO is directly behind us in the same narrow lane
        const egoPrev = prevById.get('EGO');
        let egoTrailingClose = false;
        if (egoPrev && (egoPrev.v ?? 1.0) > 0.2 && egoPrev.speed > 0.25) {
          const edx = curPose.x - egoPrev.x;
          const edy = curPose.y - egoPrev.y;
          const eCos = Math.cos(egoPrev.heading);
          const eSin = Math.sin(egoPrev.heading);
          const eLong = edx * eCos + edy * eSin;
          const eLat = Math.abs(-edx * eSin + edy * eCos);
          if (eLong > 0.5 && eLong < 9.5 && eLat < 1.35) {
            egoTrailingClose = true;
          }
        }

        // Non-crosswalk forward VRU collision-avoidance guard (only for imminent collision inside swept path,
        // without causing ungoverned EGO directly behind in a single-lane market to rear-end a lead scooter)
        if (!egoTrailingClose) {
          const myCosV = Math.cos(curPose.heading);
          const mySinV = Math.sin(curPose.heading);
          for (let vi = 0; vi < activeWalkingVrus.length; vi++) {
            const vEnt = activeWalkingVrus[vi];
            const dx = vEnt.x - curPose.x;
            const dy = vEnt.y - curPose.y;
            const longDist = dx * myCosV + dy * mySinV - poly.halfLen;
            if (longDist <= 0.05 || longDist > 2.4) continue;
            const latDist = Math.abs(-dx * mySinV + dy * myCosV);
            if (latDist < poly.halfWid + 0.28) {
              const distToVruStop = longDist - 1.6;
              holdingForVru = true;
              const vVruCap =
                distToVruStop <= 0.05 ? 0 : Math.sqrt(2 * COMF_DECEL * distToVruStop);
              if (vVruCap < vTarget) {
                vTarget = vVruCap;
              }
            }
          }
        }
      }

      // ---------------------------------------------------------------------
      // Rule D: Intersection Left-Turn Yield to Oncoming Straight Traffic
      // ---------------------------------------------------------------------
      if (!holdingForRed && prevS + 10.0 <= poly.totalArcLen) {
        const aheadTurnPose = samplePolylineAtS(
          poly,
          Math.min(poly.totalArcLen, prevS + 10.0)
        );
        if (
          aheadTurnPose &&
          hasLeftTurnOpposingConflict(
            curPose,
            aheadTurnPose.heading,
            prevById.values(),
            rawEnt.id,
            vehicleIdSet
          )
        ) {
          holdingForLeftTurn = true;
          vTarget = Math.min(vTarget, 0);
        }
      }

      // ---------------------------------------------------------------------
      // Rule B: Same-Lane Car-Following Anti-Overlap Guard
      //   minGap = 2.0 + v * 0.65 (meters bumper-to-bumper)
      // ---------------------------------------------------------------------
      const myCos = Math.cos(curPose.heading);
      const mySin = Math.sin(curPose.heading);
      let tightestGap = Infinity;
      let tightestMinGap = 2.0;
      let leadSpeed = Infinity;

      for (const [otherId, otherEnt] of prevById) {
        if (otherId === rawEnt.id) continue;
        const otherPoly = polylines.get(otherId);
        if (!otherPoly || !otherPoly.isVehicle) continue;
        if ((otherEnt.v ?? 1.0) <= 0.12) continue;
        if (Math.abs(normalizeAngleRad(otherEnt.heading - curPose.heading)) > 0.45) {
          continue;
        }
        const dx = otherEnt.x - curPose.x;
        const dy = otherEnt.y - curPose.y;
        const longDist = dx * myCos + dy * mySin;
        if (longDist <= 0.1 || longDist > 30.0) continue;
        const latDist = Math.abs(-dx * mySin + dy * myCos);
        // For ambient scooters passing cars, require >= 0.60m lateral clearance buffer
        const laneCheckWidth =
          poly.isScooter && !otherPoly.isScooter
            ? poly.halfWid + otherPoly.halfWid + 0.58
            : 1.35;
        if (latDist >= laneCheckWidth) continue;

        const gap = longDist - poly.halfLen - otherPoly.halfLen;
        const specMinGap = 2.0 + Math.max(0, prevV) * 0.65;
        const initGap = initialPairGap.get(`${rawEnt.id}->${otherId}`);
        const effMinGap =
          initGap !== undefined && initGap < specMinGap
            ? Math.min(specMinGap, Math.max(1.2, initGap))
            : specMinGap;

        if (gap < tightestGap) {
          tightestGap = gap;
          tightestMinGap = effMinGap;
          leadSpeed = Math.max(0, otherEnt.speed);
        }
      }

      if (tightestGap < tightestMinGap + 10.0) {
        const excess = Math.max(0, tightestGap - tightestMinGap);
        // Exact kinematic braking curve: decelerate at COMF_DECEL to match leadSpeed right at tightestMinGap
        const vFollowCap =
          excess <= 0.06
            ? Math.max(0, leadSpeed)
            : Math.sqrt(leadSpeed * leadSpeed + 2 * COMF_DECEL * excess);
        if (vFollowCap < vTarget - 0.08) {
          vTarget = vFollowCap;
          if (tightestGap < tightestMinGap + 4.5) {
            brakingForFollow = true;
          }
        }
      }

      // ---------------------------------------------------------------------
      // Rule E: Final-Layer 2D SAT OBB Anti-Clipping Safety Guard
      //   Predicts BOTH candidate vehicle and other vehicle forward by `lookT = 0.35s`
      //   against EGO and other active vehicles to prevent non-scripted overlaps.
      // ---------------------------------------------------------------------
      const lookT = 0.35;
      const lookAheadS = Math.min(
        poly.totalArcLen,
        prevS + Math.max(0.4, prevV * lookT)
      );
      const predPose = samplePolylineAtS(poly, lookAheadS);
      if (predPose && (predPose.v ?? 1.0) > 0.12) {
        const predObb = {
          x: predPose.x,
          y: predPose.y,
          heading: predPose.heading,
          halfLen: poly.halfLen,
          halfWid: poly.halfWid,
        };
        for (const [otherId, otherEnt] of prevById) {
          if (otherId === rawEnt.id) continue;
          const otherPoly = polylines.get(otherId);
          if (!otherPoly || !otherPoly.isVehicle) continue;
          if ((otherEnt.v ?? 1.0) <= 0.12) continue;
          // Only brake if the other vehicle is ahead or crossing our front hemisphere
          const relDx = otherEnt.x - curPose.x;
          const relDy = otherEnt.y - curPose.y;
          const relFwd = relDx * myCos + relDy * mySin;
          if (relFwd < -0.25) continue;

          const otherCurObb = {
            x: otherEnt.x,
            y: otherEnt.y,
            heading: otherEnt.heading,
            halfLen: otherPoly.halfLen,
            halfWid: otherPoly.halfWid,
          };
          // Skip if already overlapping at current frame (do not freeze permanently)
          const currentlyOverlapping = testObbOverlap2D(
            {
              x: curPose.x,
              y: curPose.y,
              heading: curPose.heading,
              halfLen: poly.halfLen,
              halfWid: poly.halfWid,
            },
            otherCurObb,
            0,
            0
          );
          if (currentlyOverlapping) continue;

          // Forward-predict other vehicle by the same `lookT` so an accelerating lead vehicle
          // never triggers a false overlap against its stale previous-frame position!
          const otherPredObb = {
            x: otherEnt.x + Math.cos(otherEnt.heading) * otherEnt.speed * lookT,
            y: otherEnt.y + Math.sin(otherEnt.heading) * otherEnt.speed * lookT,
            heading: otherEnt.heading,
            halfLen: otherPoly.halfLen,
            halfWid: otherPoly.halfWid,
          };

          const padWid =
            poly.isScooter && !otherPoly.isScooter ? 0.28 : 0.08;
          if (testObbOverlap2D(predObb, otherPredObb, 0.16, padWid)) {
            holdingForObb = true;
            const sameDir =
              Math.abs(normalizeAngleRad(otherEnt.heading - curPose.heading)) < 0.45;
            if (sameDir && otherEnt.speed >= 0.4) {
              vTarget = Math.min(vTarget, Math.max(0, otherEnt.speed - 0.25));
            } else {
              vTarget = Math.min(vTarget, Math.min(Math.max(0, otherEnt.speed), 0.35));
              obbHardFreeze = true;
            }
            break;
          }
        }
      }

      // Fast path: if never diverged and no rule is restricting, keep exact unmodified raw state
      if (
        !wasDiverged &&
        !holdingForRed &&
        !brakingForFollow &&
        !holdingForVru &&
        !holdingForLeftTurn &&
        !holdingForObb
      ) {
        curS.set(rawEnt.id, rawS);
        curV.set(rawEnt.id, Math.max(0, rawEnt.speed));
        nextEntities[idx] = rawEnt;
        continue;
      }

      diverged.set(rawEnt.id, true);

      // Smooth kinematic speed update with comfortable acceleration / deceleration bounds
      let vNext = prevV;
      if (vTarget < prevV) {
        const decelRate =
          (holdingForRed && vTarget <= 0.05) ||
          (holdingForVru && vTarget <= 0.05) ||
          holdingForObb ||
          tightestGap <= tightestMinGap
            ? MAX_DECEL
            : COMF_DECEL;
        vNext = Math.max(vTarget, prevV - decelRate * safeDt);
      } else {
        vNext = Math.min(vTarget, prevV + MAX_ACCEL * safeDt);
      }
      if (vNext < 0.03 && vTarget < 0.05) vNext = 0;

      // Invariant: governed ambient vehicles NEVER run ahead of their pre-baked trajectory `rawS`
      // (prevents early launch into EGO's lane-change gap, e.g. S07 BUS_1).
      let sNext = Math.min(
        poly.totalArcLen,
        rawS,
        prevS + 0.5 * (prevV + vNext) * safeDt
      );
      if (sNext >= rawS - 1e-4 && prevS + 0.5 * (prevV + vNext) * safeDt > rawS) {
        vNext = Math.min(vNext, Math.max(0, rawEnt.speed));
      }

      // Hard front-bumper clamp before stop line while holding for red light
      if (holdingForRed && poly.stopLineFrontS !== null) {
        const maxAllowedCenterS = poly.stopLineFrontS - STOP_MARGIN_HARD - poly.halfLen;
        if (prevS <= maxAllowedCenterS + 0.05 && sNext > maxAllowedCenterS) {
          sNext = Math.max(prevS, maxAllowedCenterS);
          vNext = 0;
        }
      }

      // Hard front-bumper clamp before occupied crosswalk while VRU is crossing
      if (holdingForVru && cwHardStopFrontS !== null) {
        const maxCwCenterS = cwHardStopFrontS - poly.halfLen;
        if (prevS <= maxCwCenterS + 0.05 && sNext > maxCwCenterS) {
          sNext = Math.max(prevS, maxCwCenterS);
          vNext = 0;
        }
      }

      // Hard anti-overlap clamp behind lead vehicle or stopped/crossing OBB threat
      if (
        (brakingForFollow && tightestGap <= Math.max(1.0, tightestMinGap - 0.15)) ||
        (obbHardFreeze && vNext < 0.35)
      ) {
        sNext = prevS;
        vNext = Math.min(vNext, Math.min(leadSpeed, 0.2));
      }

      const accel = (vNext - prevV) / safeDt;
      curS.set(rawEnt.id, sNext);
      curV.set(rawEnt.id, vNext);

      const sampled = samplePolylineAtS(poly, sNext) ?? rawEnt;
      // Rule F (Freeway 3.00m rightmost shoulder protection for non-ramp ambient mainline vehicles)
      const safeY =
        isFreewayShoulder && !poly.isRampOrExit && sampled.y < 0.85
          ? Math.max(0.85, sampled.y)
          : sampled.y;

      const isBraking =
        Boolean(sampled.brake) ||
        accel < -0.45 ||
        (holdingForRed && vNext < 0.35) ||
        (holdingForVru && vNext < 0.35) ||
        (holdingForLeftTurn && vNext < 0.35) ||
        (holdingForObb && vNext < 0.35) ||
        (brakingForFollow && vNext < 0.35);

      const nextState: SimEntityState['state'] =
        holdingForRed && vNext < 0.25
          ? 'stopped'
          : (holdingForVru || holdingForLeftTurn || holdingForObb || brakingForFollow) &&
              vNext < 0.35
            ? 'yielding'
            : vNext > 0.35 && sampled.state === 'stopped'
              ? 'moving'
              : sampled.state;

      nextEntities[idx] = {
        ...sampled,
        y: safeY,
        speed: vNext,
        brake: isBraking,
        state: nextState,
      };
    }

    const governedFrame: SimFrame = {
      t: rawFrame.t,
      entities: nextEntities,
      wait_edges: rawFrame.wait_edges,
      occlusion_sectors: rawFrame.occlusion_sectors,
    };
    outFrames[k] = governedFrame;
    prevFrameEntities = nextEntities;
  }

  // Rule F post-pass: eliminate low-speed spin glitches (e.g. S23 SCOOT_1), damp sharp yaw snaps
  // (e.g. S13 EGO, S27 SCOOT_1), and guarantee walking VRUs always face their exact motion vector!
  return applyHeadingSmoothingAndVruAlignment(outFrames, actors, safeDt);
}
