import type {
  EntityType,
  OpponentMode,
  RoadGeometry,
  ScenarioMeta,
  SimEntityState,
  SimFrame,
  StaticProp,
  TrafficParticipantRole,
  TrajectoryActor,
} from '../types/tad';
import { normalizeAngleRad } from './coords';

export const VRU_ENTITY_TYPES = new Set<EntityType>([
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
  'flagger',
  'crossing_guard',
]);

export const WALKING_VRU_TYPES = new Set<EntityType>([
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
]);

const STATIC_VEHICLE_PROP_TYPES = new Set<string>([
  'sedan',
  'suv',
  'taxi',
  'bus',
  'work_truck',
  'heavy_truck',
  'garbage_truck',
]);

const ROADSIDE_HAZARD_PROP_ID_RE =
  /^(CRASH_|OCC_BLOCKER|PARK_ILLEGAL|PARK_DOUBLE|PARK_PARENT|WORK_TRUCK|WORK_ARROW|DELIV_TRUCK|HAZARD_)/i;

const VIOLATOR_LABEL_RE = /violator|red_light_run|闖紅燈|違規闖|逆向竄出/i;

export interface ScriptedViolatorSpec {
  scenarioCode: string;
  actorIds: string[];
  reasonZh: string;
  reasonEn: string;
  onlyWhenOpponentNonYielding?: boolean;
}

/**
 * Authoritative S01–S40 Scripted Hazard / Violator Registry.
 * Preserves each scenario's core ADAS stress-test conflict & TTC boundary while guaranteeing
 * every other `ambient_traffic` vehicle obeys Taiwan traffic laws, stop lines, VRU right-of-way,
 * and OBB separation 100%.
 */
export const SCRIPTED_VIOLATOR_REGISTRY: readonly ScriptedViolatorSpec[] = [
  {
    scenarioCode: 'S06',
    actorIds: ['VEH_S'],
    reasonZh: '盲區支巷探頭盲匯計程車（測試雨夜窄巷遮蔽預判）',
    reasonEn: 'Blind side-alley creep-and-peek taxi testing occluded-corner yield boundary',
  },
  {
    scenarioCode: 'S15',
    actorIds: ['VEH_CUTIN'],
    reasonZh: '國道中線意圖臨時插隊休旅車（測試鳳山／台88 出口回堵防插隊）',
    reasonEn: 'Middle-lane late exit-queue cut-in SUV testing spillback anti-cut-in TTC',
  },
  {
    scenarioCode: 'S16',
    actorIds: ['VEH_SIDE'],
    reasonZh: '8% 山坡斜岔探頭計程車（測試縱坡盲區重煞與會車）',
    reasonEn: '8% hillside skewed-leg blind-merge taxi testing slope braking margin',
  },
  {
    scenarioCode: 'S18',
    actorIds: ['SCOOT_1'],
    reasonZh: 'Ｔ字巷口盲區高速通過機車（測試無標線盲角讓行）',
    reasonEn: 'Blind T-junction high-speed arterial scooter testing blind-corner merge',
  },
  {
    scenarioCode: 'S19',
    actorIds: ['SCOOT_4', 'SCOOT_3'],
    reasonZh: '側切匯入與車縫鑽行機車（測試汽機車高密度併行混流）',
    reasonEn: 'Cut-in and lane-filtering scooters testing dense mixed-traffic lateral buffer',
  },
  {
    scenarioCode: 'S20',
    actorIds: ['VEH_CUTIN'],
    reasonZh: '國道出口臨近硬切插隊休旅車（測試走走停停波浪與切入防撞）',
    reasonEn: 'Late freeway exit-ramp cut-in SUV testing stop-and-go wave intervention',
  },
  {
    scenarioCode: 'S21',
    actorIds: ['SCOOT_4', 'SCOOT_3'],
    reasonZh: '待轉區溢流與斜切白牌機車（測試待轉區溢流交織）',
    reasonEn: 'Waiting-box overflow and diagonal cut-in scooters testing junction weaving',
  },
  {
    scenarioCode: 'S23',
    actorIds: ['SCOOT_1'],
    reasonZh: '閃避開門殺急偏家長機車（測試學區臨停區突發側閃）',
    reasonEn: 'Dooring-evasive parent scooter testing school-zone sudden lateral swerve',
  },
  {
    scenarioCode: 'S26',
    actorIds: ['SCOOT_1'],
    reasonZh: '公車後方盲區鑽出機車（測試公車停靠視覺遮蔽）',
    reasonEn: 'Bus-rear blind-spot emerging scooter testing occlusion-zone braking',
  },
  {
    scenarioCode: 'S27',
    actorIds: ['SCOOT_4', 'SCOOT_3'],
    reasonZh: '閃避併排違停開門殺切入與鑽縫機車（測試併排違停跨線風險）',
    reasonEn: 'Dooring-evasive detour and inner-gap scooters around double-parked vehicles',
  },
  {
    scenarioCode: 'S28',
    actorIds: ['SCOOT_4'],
    reasonZh: '騎樓逆向竄出外送機車（測試雨夜騎樓開門／逆向突竄盲區）',
    reasonEn: 'Arcade-emerging counterflow delivery scooter testing blind curb emergence',
  },
  {
    scenarioCode: 'S29',
    actorIds: ['VEH_1'],
    reasonZh: '閃光路口閃燈語意歧義對向車（測試閃燈禮讓／催促衝突）',
    reasonEn: 'Flashing-headlight opposing sedan testing implicit-signal ambiguity',
  },
  {
    scenarioCode: 'S30',
    actorIds: ['AMB_1', 'FIRE_1'],
    reasonZh: '鳴笛優先救護車與消防車（緊急特種車輛不受一般紅燈停等限制）',
    reasonEn: 'Priority siren ambulance and fire engine exempt from standard red-light hold',
  },
  {
    scenarioCode: 'S38',
    actorIds: ['AMB_1'],
    reasonZh: '急診鳴笛救護車（緊急特種車輛優先通行）',
    reasonEn: 'ER priority siren ambulance exempt from standard red-light hold',
  },
  {
    scenarioCode: 'S39',
    actorIds: ['VEH_BACKOUT'],
    reasonZh: '平面停車場倒車出庫盲區休旅車（測試停車場突發倒車衝突）',
    reasonEn: 'Blind-spot parking-lot backing-out SUV testing aisle yield recovery',
  },
  {
    scenarioCode: 'S40',
    actorIds: ['WT_1'],
    reasonZh: '農路拒讓模式對向農用貨車（強制驗證 EGO 倒車讓行破局）',
    reasonEn: 'Non-yielding oncoming farm truck forcing EGO reverse-yield deadlock recovery',
    onlyWhenOpponentNonYielding: true,
  },
];

const VIOLATOR_LOOKUP = new Map<string, ScriptedViolatorSpec>();
for (const spec of SCRIPTED_VIOLATOR_REGISTRY) {
  VIOLATOR_LOOKUP.set(spec.scenarioCode, spec);
}

export interface ActorTrafficClassification {
  trafficRole: TrafficParticipantRole;
  isScriptedViolator: boolean;
  reasonZh?: string;
  reasonEn?: string;
}

/**
 * Single authoritative classifier dividing every participant into:
 * `'ego' | 'scripted_hazard' | 'ambient_traffic' | 'vru'` + `isScriptedViolator`.
 */
export function resolveActorTrafficClassification(
  scenarioCode: string,
  actor: TrajectoryActor,
  opponentMode: OpponentMode = 'yielding'
): ActorTrafficClassification {
  if (actor.id === 'EGO' || actor.type === 'ego') {
    return { trafficRole: 'ego', isScriptedViolator: false };
  }
  if (VRU_ENTITY_TYPES.has(actor.type)) {
    return { trafficRole: 'vru', isScriptedViolator: false };
  }
  if (actor.isScriptedViolator === true) {
    return { trafficRole: 'scripted_hazard', isScriptedViolator: true };
  }

  const spec = VIOLATOR_LOOKUP.get(scenarioCode);
  if (spec && spec.actorIds.includes(actor.id)) {
    if (!spec.onlyWhenOpponentNonYielding || opponentMode === 'non_yielding') {
      return {
        trafficRole: 'scripted_hazard',
        isScriptedViolator: true,
        reasonZh: spec.reasonZh,
        reasonEn: spec.reasonEn,
      };
    }
  }

  if (actor.type === 'ambulance' || actor.type === 'fire_truck') {
    return {
      trafficRole: 'scripted_hazard',
      isScriptedViolator: true,
      reasonZh: '緊急鳴笛車輛優先通行',
      reasonEn: 'Emergency siren priority vehicle',
    };
  }

  const tag = `${actor.id} ${actor.role} ${actor.label ?? ''} ${actor.label_en ?? ''}`;
  if (VIOLATOR_LABEL_RE.test(tag)) {
    return { trafficRole: 'scripted_hazard', isScriptedViolator: true };
  }

  return { trafficRole: 'ambient_traffic', isScriptedViolator: false };
}

/**
 * Annotate all scenario actors with explicit `trafficRole` and `isScriptedViolator` flags.
 */
export function annotateScenarioActors(
  scenarioCode: string,
  actors: TrajectoryActor[],
  opponentMode: OpponentMode = 'yielding'
): TrajectoryActor[] {
  return actors.map((actor) => {
    const cls = resolveActorTrafficClassification(scenarioCode, actor, opponentMode);
    if (
      actor.trafficRole === cls.trafficRole &&
      actor.isScriptedViolator === cls.isScriptedViolator
    ) {
      return actor;
    }
    return {
      ...actor,
      trafficRole: cls.trafficRole,
      isScriptedViolator: cls.isScriptedViolator,
    };
  });
}

/**
 * Whether a static vehicle prop is a roadside encroaching / double-parked / breakdown /
 * workzone / bus-stop / unloading / crash obstacle that should flash double-amber `'hazard'` lights.
 * Excludes legally parked parking-lot bays (`LOT_CAR_*`) and legal blind-corner props.
 */
export function isRoadsideHazardStaticProp(prop: StaticProp): boolean {
  if (!STATIC_VEHICLE_PROP_TYPES.has(prop.type as string)) return false;
  if (prop.color_variant === 'crash_hazard') return true;
  if (ROADSIDE_HAZARD_PROP_ID_RE.test(prop.id || '')) return true;
  return false;
}

// ---------------------------------------------------------------------------
// 2D SAT Oriented Bounding Box (OBB) Overlap Checker (Zero Allocations)
// ---------------------------------------------------------------------------

export interface Obb2D {
  x: number;
  y: number;
  heading: number;
  halfLen: number;
  halfWid: number;
}

/**
 * Exact 4-axis 2D Separating Axis Theorem (SAT) OBB overlap check in metric physics space.
 * Returns `true` if the two padded boxes overlap.
 */
export function testObbOverlap2D(
  a: Obb2D,
  b: Obb2D,
  padLen = 0,
  padWid = 0
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const aHL = a.halfLen + padLen;
  const aHW = a.halfWid + padWid;
  const bHL = b.halfLen + padLen;
  const bHW = b.halfWid + padWid;

  // Quick bounding-circle rejection
  const maxR = Math.hypot(aHL, aHW) + Math.hypot(bHL, bHW);
  if (dx * dx + dy * dy > maxR * maxR) return false;

  const aCos = Math.cos(a.heading);
  const aSin = Math.sin(a.heading);
  const bCos = Math.cos(b.heading);
  const bSin = Math.sin(b.heading);

  // Axis 1: a forward (aCos, aSin)
  const a1DotB1 = Math.abs(aCos * bCos + aSin * bSin);
  const a1DotB2 = Math.abs(-aCos * bSin + aSin * bCos);
  if (Math.abs(dx * aCos + dy * aSin) > aHL + bHL * a1DotB1 + bHW * a1DotB2) {
    return false;
  }

  // Axis 2: a left (-aSin, aCos)
  const a2DotB1 = Math.abs(-aSin * bCos + aCos * bSin);
  const a2DotB2 = Math.abs(aSin * bSin + aCos * bCos);
  if (Math.abs(-dx * aSin + dy * aCos) > aHW + bHL * a2DotB1 + bHW * a2DotB2) {
    return false;
  }

  // Axis 3: b forward (bCos, bSin)
  if (Math.abs(dx * bCos + dy * bSin) > bHL + aHL * a1DotB1 + aHW * a2DotB1) {
    return false;
  }

  // Axis 4: b left (-bSin, bCos)
  if (Math.abs(-dx * bSin + dy * bCos) > bHW + aHL * a1DotB2 + aHW * a2DotB2) {
    return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// Crosswalk VRU Priority Yielding Helpers
// ---------------------------------------------------------------------------

export interface CrosswalkZone {
  id: string;
  x: number;
  y: number;
  heading: number;
  cos: number;
  sin: number;
  halfLen: number;
  halfWid: number;
}

export interface CrosswalkApproach {
  zone: CrosswalkZone;
  /** Arc-length (center s + halfLen) where the vehicle's front bumper enters the crosswalk edge. */
  entryFrontS: number;
}

export function extractCrosswalkZones(
  roadGeometry: RoadGeometry | null | undefined
): CrosswalkZone[] {
  const cws = roadGeometry?.crosswalks ?? [];
  const zones: CrosswalkZone[] = cws.map((cw, i) => ({
    id: `cw_${i}`,
    x: cw.x,
    y: cw.y,
    heading: cw.heading,
    cos: Math.cos(cw.heading),
    sin: Math.sin(cw.heading),
    halfLen: (cw.length || 3.8) * 0.5,
    halfWid: (cw.width || 6.0) * 0.5,
  }));
  const twMarks = roadGeometry?.tw_markings ?? [];
  for (let i = 0; i < twMarks.length; i++) {
    const m = twMarks[i];
    if (m.kind !== 'green_crosswalk_refuge') continue;
    const dup = zones.some((z) => Math.hypot(z.x - m.x, z.y - m.y) < 1.2);
    if (dup) continue;
    const h = m.heading || 0;
    zones.push({
      id: m.id ?? `tw_cw_${i}`,
      x: m.x,
      y: m.y,
      heading: h,
      cos: Math.cos(h),
      sin: Math.sin(h),
      halfLen: (m.length || 3.8) * 0.5,
      halfWid: (m.width || 12.0) * 0.5,
    });
  }
  return zones;
}

/**
 * Whether any active walking VRU (pedestrian / stroller / wheelchair) requires `vehiclePose`
 * to stop and yield before the crosswalk (aligned to Taiwan's 3-zebra-stripe / 3m lateral yield rule):
 * - On the crosswalk roadway itself (`w <= halfWid + 0.25`) within 5.0m laterally of the vehicle's lane
 *   (or actively walking toward the vehicle's lane).
 * - On the near curb edge (`w <= halfWid + 1.35`) within 3.5m laterally of the vehicle's lane
 *   (yields to near-curb stepping pedestrians like S11 PED_1 without falsely freezing vehicles
 *   on the far opposite side of a multi-lane road like S29 SCOOT_1 vs stationary far-curb PED_1).
 */
export function isVruOccupyingCrosswalk(
  cw: CrosswalkZone,
  activeVrus: readonly SimEntityState[],
  vehiclePose?: { x: number; y: number }
): boolean {
  const vehW = vehiclePose
    ? -(vehiclePose.x - cw.x) * cw.sin + (vehiclePose.y - cw.y) * cw.cos
    : null;

  for (let i = 0; i < activeVrus.length; i++) {
    const v = activeVrus[i];
    const dx = v.x - cw.x;
    const dy = v.y - cw.y;
    const u = Math.abs(dx * cw.cos + dy * cw.sin);
    const signedW = -dx * cw.sin + dy * cw.cos;
    const w = Math.abs(signedW);

    if (u <= cw.halfLen + 0.8 && w <= cw.halfWid + 0.25) {
      if (vehW === null) return true;
      const latDelta = vehW - signedW;
      if (Math.abs(latDelta) <= 5.0) return true;
      // Also yield if pedestrian on roadway is actively walking toward the vehicle's lane
      const vMoveW =
        (-Math.cos(v.heading) * cw.sin + Math.sin(v.heading) * cw.cos) * v.speed;
      if (Math.abs(vMoveW) > 0.15 && Math.sign(vMoveW) === Math.sign(latDelta)) {
        return true;
      }
    } else if (u <= cw.halfLen + 1.15 && w <= cw.halfWid + 1.35) {
      if (vehW === null) {
        if (v.speed > 0.15) return true;
      } else if (Math.abs(vehW - signedW) <= 3.5) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Find all crosswalks a vehicle's trajectory enters, returning the exact front-bumper arc length
 * where the vehicle reaches each crosswalk's entry edge.
 */
export function findCrosswalkApproaches(
  sArr: readonly number[],
  rawArr: readonly (SimEntityState | null)[],
  halfLen: number,
  zones: readonly CrosswalkZone[]
): CrosswalkApproach[] {
  if (!zones.length || sArr.length < 2) return [];
  const out: CrosswalkApproach[] = [];

  for (const cw of zones) {
    for (let i = 0; i < rawArr.length - 1; i++) {
      const a = rawArr[i];
      const b = rawArr[i + 1];
      if (!a || !b) continue;
      const segLen = sArr[i + 1] - sArr[i];
      if (segLen < 1e-4) continue;

      const fxA = a.x + Math.cos(a.heading) * halfLen;
      const fyA = a.y + Math.sin(a.heading) * halfLen;
      const fxB = b.x + Math.cos(b.heading) * halfLen;
      const fyB = b.y + Math.sin(b.heading) * halfLen;

      const uA = Math.abs((fxA - cw.x) * cw.cos + (fyA - cw.y) * cw.sin);
      const wA = Math.abs(-(fxA - cw.x) * cw.sin + (fyA - cw.y) * cw.cos);
      const uB = Math.abs((fxB - cw.x) * cw.cos + (fyB - cw.y) * cw.sin);
      const wB = Math.abs(-(fxB - cw.x) * cw.sin + (fyB - cw.y) * cw.cos);

      const inA = uA <= cw.halfLen && wA <= cw.halfWid + 0.6;
      const inB = uB <= cw.halfLen && wB <= cw.halfWid + 0.6;

      if (!inA && inB) {
        const entryFrontS = sArr[i] + segLen * 0.5 + halfLen;
        out.push({ zone: cw, entryFrontS });
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Intersection Left-Turn Yield to Oncoming Straight Traffic
// ---------------------------------------------------------------------------

/**
 * Detect whether a vehicle is entering a left turn (CCW heading increase > 0.32 rad
 * over the upcoming 12m arc length) and has an opposing straight vehicle approaching
 * within 16m of its conflict path.
 */
export function hasLeftTurnOpposingConflict(
  myPose: SimEntityState,
  upcomingHeading: number,
  otherEntities: Iterable<SimEntityState>,
  myId: string,
  vehicleIds: ReadonlySet<string>
): boolean {
  const dPsi = normalizeAngleRad(upcomingHeading - myPose.heading);
  // Genuine left turn (CCW > +18 deg)
  if (dPsi < 0.32) return false;

  const myCos = Math.cos(myPose.heading);
  const mySin = Math.sin(myPose.heading);

  for (const other of otherEntities) {
    if (other.id === myId || !vehicleIds.has(other.id)) continue;
    if ((other.v ?? 1.0) <= 0.12 || other.speed < 1.0) continue;

    // Oncoming direction (~PI opposite to our pre-turn heading)
    const oppErr = Math.abs(normalizeAngleRad(other.heading - (myPose.heading + Math.PI)));
    if (oppErr > 0.55) continue;

    const dx = other.x - myPose.x;
    const dy = other.y - myPose.y;
    const longDist = dx * myCos + dy * mySin;
    const latDist = -dx * mySin + dy * myCos; // positive = to our LEFT (opposing lane)

    // Approaching from ahead (2.5m..16.0m) in opposing lanes to our left (0.8m..9.0m)
    if (longDist >= 2.5 && longDist <= 16.0 && latDist >= 0.8 && latDist <= 9.0) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Freeway Rightmost 3.00m Shoulder Discipline Helper
// ---------------------------------------------------------------------------

const FREEWAY_CODES = new Set(['S07', 'S14', 'S15', 'S20', 'S34']);

/**
 * Check if a scenario is a Taiwan freeway with a rightmost 3.00m shoulder (y in [-3.0, 0.0]).
 */
export function isFreewayWithRightShoulder(
  scenario?: ScenarioMeta | null,
  roadGeometry?: RoadGeometry | null
): boolean {
  const code = scenario?.code ?? '';
  if (FREEWAY_CODES.has(code)) return true;
  const bp = String(roadGeometry?.metadata?.blueprint_id ?? '').toLowerCase();
  return bp.includes('freeway') || bp.includes('fengshan_exit');
}

// ---------------------------------------------------------------------------
// Post-Pass Heading Smoothing (Zero 90-deg Snaps / Spin Glitches) &
// VRU Walk-Vector Heading Alignment (Zero Side-Slip / Backwards Walking)
// ---------------------------------------------------------------------------

/**
 * Clean post-processing pass over governed frames:
 * 1. Walking VRUs (`pedestrian`, `ped_stroller`, `ped_wheelchair`) ALWAYS face their actual
 *    displacement vector when moving (eliminates side-slip or backwards walking).
 *    Stationary `flagger` / `crossing_guard` orientations are preserved untouched.
 * 2. Eliminates unphysical low-speed spin glitches (e.g. `S23 SCOOT_1` 109-deg backward spin
 *    while creeping 0.08m) and damps sharp yaw spikes (e.g. `S13 EGO` 4.24 rad/s exit snap,
 *    `S27 SCOOT_1` 3.78 rad/s corner jitter) without changing `(x, y)` or `frame.t`!
 */
export function applyHeadingSmoothingAndVruAlignment(
  frames: SimFrame[],
  actors: readonly TrajectoryActor[],
  dt: number
): SimFrame[] {
  const n = frames.length;
  if (n < 3) return frames;
  const safeDt = dt > 1e-4 ? dt : 0.1;

  const actorMap = new Map<string, TrajectoryActor>();
  for (const a of actors) actorMap.set(a.id, a);

  // Clone entity objects only when a heading adjustment is actually needed
  const outFrames: SimFrame[] = frames.map((f) => ({
    ...f,
    entities: f.entities.slice(),
  }));

  const entityIds = frames[0].entities.map((e) => e.id);

  for (const id of entityIds) {
    const actor = actorMap.get(id);
    if (!actor) continue;

    // Collect indices where this actor appears in each frame
    const idxPerFrame = new Int32Array(n).fill(-1);
    for (let k = 0; k < n; k++) {
      const ents = outFrames[k].entities;
      for (let i = 0; i < ents.length; i++) {
        if (ents[i].id === id) {
          idxPerFrame[k] = i;
          break;
        }
      }
    }

    // 1. Walking VRU heading-to-motion alignment (pedestrian / stroller / wheelchair)
    if (WALKING_VRU_TYPES.has(actor.type)) {
      let lastValidHeading: number | null = null;
      for (let k = 0; k < n; k++) {
        const ei = idxPerFrame[k];
        if (ei < 0) continue;
        const cur = outFrames[k].entities[ei];
        if ((cur.v ?? 1.0) <= 0.12) continue;

        const nextK = k + 1 < n && idxPerFrame[k + 1] >= 0 ? k + 1 : k;
        const prevK = k > 0 && idxPerFrame[k - 1] >= 0 ? k - 1 : k;
        const pNext = outFrames[nextK].entities[idxPerFrame[nextK]];
        const pPrev = outFrames[prevK].entities[idxPerFrame[prevK]];

        const dx = pNext.x - pPrev.x;
        const dy = pNext.y - pPrev.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 0.04) {
          const moveH = Math.atan2(dy, dx);
          const err = Math.abs(normalizeAngleRad(moveH - cur.heading));
          const targetH = err > 0.25 ? moveH : cur.heading;
          const smoothed: number =
            lastValidHeading !== null
              ? normalizeAngleRad(
                  lastValidHeading +
                    normalizeAngleRad(targetH - lastValidHeading) * 0.55
                )
              : targetH;
          if (Math.abs(normalizeAngleRad(smoothed - cur.heading)) > 0.02) {
            outFrames[k].entities[ei] = { ...cur, heading: smoothed };
          }
          lastValidHeading = smoothed;
        } else if (lastValidHeading !== null) {
          // Keep settled facing while momentarily paused
          lastValidHeading = cur.heading;
        }
      }
      continue;
    }

    // Leave stationary flaggers / crossing guards untouched
    if (VRU_ENTITY_TYPES.has(actor.type)) continue;

    // 2. Vehicle anti-spin glitch & yaw-rate smoother
    const isTwoWheeler =
      actor.type === 'scooter' ||
      actor.type === 'micro_ebike' ||
      actor.type === 'bicycle';
    const maxYawStep = (isTwoWheeler ? 2.2 : 1.75) * safeDt; // rad per frame

    // Pass A: detect & bridge transient low-speed spin glitches (e.g. S23 SCOOT_1 109-deg flip at t=7.7..8.0s)
    const headings = new Array<number>(n);
    for (let k = 0; k < n; k++) {
      const ei = idxPerFrame[k];
      headings[k] = ei >= 0 ? outFrames[k].entities[ei].heading : 0;
    }

    for (let k = 1; k < n - 1; k++) {
      const ei = idxPerFrame[k];
      const eiPrev = idxPerFrame[k - 1];
      if (ei < 0 || eiPrev < 0) continue;
      const cur = outFrames[k].entities[ei];
      const prev = outFrames[k - 1].entities[eiPrev];
      if ((cur.v ?? 1.0) <= 0.12 || (prev.v ?? 1.0) <= 0.12) continue;
      // Preserve intentional reversing maneuvers (S39 VEH_BACKOUT / S40 EGO)
      if (cur.reverse || cur.speed < -0.05 || cur.state === 'reversing') continue;

      const stepDist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const dh = Math.abs(normalizeAngleRad(headings[k] - headings[k - 1]));

      // Unphysical sudden heading flip (> 35 deg in 0.1s while moving < 2.2 m/s or step < 0.25m)
      if (dh > 0.60 && (stepDist < 0.25 || cur.speed < 2.2)) {
        // Scan ahead up to 1.2s (12 frames) to find where heading settles back near prev heading
        let settleK = -1;
        for (let j = k + 1; j < Math.min(n, k + 14); j++) {
          if (idxPerFrame[j] < 0) continue;
          const errFromPrev = Math.abs(
            normalizeAngleRad(headings[j] - headings[k - 1])
          );
          if (errFromPrev < 0.55) {
            settleK = j;
            break;
          }
        }
        if (settleK > k) {
          const hStart = headings[k - 1];
          const hEnd = headings[settleK];
          const totalDelta = normalizeAngleRad(hEnd - hStart);
          for (let j = k; j < settleK; j++) {
            const frac = (j - (k - 1)) / (settleK - (k - 1));
            headings[j] = normalizeAngleRad(hStart + totalDelta * frac);
          }
        }
      }
    }

    // Pass B: gentle yaw-rate clamp for remaining sharp corner snaps (e.g. S13 EGO, S27 SCOOT_1)
    let modifiedAny = false;
    for (let k = 1; k < n; k++) {
      const ei = idxPerFrame[k];
      const eiPrev = idxPerFrame[k - 1];
      if (ei < 0 || eiPrev < 0) continue;
      const cur = outFrames[k].entities[ei];
      const prev = outFrames[k - 1].entities[eiPrev];
      if ((cur.v ?? 1.0) <= 0.12 || (prev.v ?? 1.0) <= 0.12) continue;
      if (cur.reverse || cur.speed < -0.05 || cur.state === 'reversing') continue;

      const diff = normalizeAngleRad(headings[k] - headings[k - 1]);
      if (Math.abs(diff) > maxYawStep) {
        headings[k] = normalizeAngleRad(
          headings[k - 1] + Math.sign(diff) * maxYawStep
        );
      }

      if (Math.abs(normalizeAngleRad(headings[k] - cur.heading)) > 1e-4) {
        modifiedAny = true;
      }
    }

    if (modifiedAny) {
      for (let k = 0; k < n; k++) {
        const ei = idxPerFrame[k];
        if (ei < 0) continue;
        const cur = outFrames[k].entities[ei];
        if (Math.abs(normalizeAngleRad(headings[k] - cur.heading)) > 1e-4) {
          outFrames[k].entities[ei] = { ...cur, heading: headings[k] };
        }
      }
    }
  }

  return outFrames;
}
