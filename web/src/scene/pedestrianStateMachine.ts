import type {
  RoadGeometry,
  SignalPhaseSnapshot,
  SimEntityState,
} from '../types/tad';
import { isPointInPolygon2D } from './TaiwanRoadMarkingLibrary';

/**
 * Authoritative 7-state Pedestrian Crossing Finite State Machine
 * aligned with Taiwan Road Traffic Safety Rules (《道路交通安全規則》Art. 133 & 134):
 *
 *   WALKING_ON_SIDEWALK
 *     -> APPROACHING_CROSSWALK
 *     -> WAITING_AT_CURB
 *     -> CHECKING_SIGNAL
 *     -> CROSSING
 *     -> REACHING_OPPOSITE_SIDE
 *     -> WALKING_TO_DESTINATION
 */
export type PedestrianBehaviorState =
  | 'WALKING_ON_SIDEWALK'
  | 'APPROACHING_CROSSWALK'
  | 'WAITING_AT_CURB'
  | 'CHECKING_SIGNAL'
  | 'CROSSING'
  | 'REACHING_OPPOSITE_SIDE'
  | 'WALKING_TO_DESTINATION';

interface CrosswalkBounds {
  x: number;
  y: number;
  cos: number;
  sin: number;
  halfLen: number;
  halfWid: number;
}

function collectCrosswalks(roadGeometry?: RoadGeometry | null): CrosswalkBounds[] {
  if (!roadGeometry) return [];
  const list: CrosswalkBounds[] = [];
  for (const cw of roadGeometry.crosswalks ?? []) {
    list.push({
      x: cw.x,
      y: cw.y,
      cos: Math.cos(cw.heading || 0),
      sin: Math.sin(cw.heading || 0),
      halfLen: (cw.length || 3.8) * 0.5,
      halfWid: (cw.width || 12.0) * 0.5,
    });
  }
  for (const m of roadGeometry.tw_markings ?? []) {
    if (m.kind !== 'green_crosswalk_refuge') continue;
    const dup = list.some((c) => Math.hypot(c.x - m.x, c.y - m.y) < 1.2);
    if (!dup) {
      list.push({
        x: m.x,
        y: m.y,
        cos: Math.cos(m.heading || 0),
        sin: Math.sin(m.heading || 0),
        halfLen: (m.length || 3.8) * 0.5,
        halfWid: (m.width || 12.0) * 0.5,
      });
    }
  }
  return list;
}

export interface PedestrianStateEvalResult {
  state: PedestrianBehaviorState;
  onSidewalk: boolean;
  inCrosswalk: boolean;
  hasCrossed: boolean;
}

/**
 * Evaluate a pedestrian's deterministic behavioral state from live physical pose,
 * actual sidewalk/crosswalk geometry, active traffic/pedestrian signal phase,
 * and whether the pedestrian has already entered/completed a crossing.
 */
export function evaluatePedestrianBehaviorState(
  ent: SimEntityState,
  roadGeometry: RoadGeometry | null | undefined,
  signalPhase: SignalPhaseSnapshot | null | undefined,
  hasCrossedBefore: boolean
): PedestrianStateEvalResult {
  const sidewalks = roadGeometry?.pedestrian_walkable ?? [];
  let onSidewalk = false;
  for (const poly of sidewalks) {
    if (isPointInPolygon2D(ent.x, ent.y, poly)) {
      onSidewalk = true;
      break;
    }
  }

  const cws = collectCrosswalks(roadGeometry);
  let inCrosswalk = false;
  let nearCrosswalkCurb = false;
  let approachingCrosswalk = false;

  for (const cw of cws) {
    const dx = ent.x - cw.x;
    const dy = ent.y - cw.y;
    // u = along vehicle flow (across crosswalk depth), w = along pedestrian crossing axis
    const u = Math.abs(dx * cw.cos + dy * cw.sin);
    const w = Math.abs(-dx * cw.sin + dy * cw.cos);

    if (u <= cw.halfLen + 0.45 && w <= cw.halfWid - 0.05 && !onSidewalk) {
      inCrosswalk = true;
      break;
    }
    if (u <= cw.halfLen + 1.1 && w <= cw.halfWid + 1.6) {
      nearCrosswalkCurb = true;
    }
    if (u <= cw.halfLen + 2.4 && w <= cw.halfWid + 2.2) {
      approachingCrosswalk = true;
    }
  }

  if (inCrosswalk) {
    return {
      state: 'CROSSING',
      onSidewalk: false,
      inCrosswalk: true,
      hasCrossed: true,
    };
  }

  if (hasCrossedBefore) {
    if (nearCrosswalkCurb) {
      return {
        state: 'REACHING_OPPOSITE_SIDE',
        onSidewalk,
        inCrosswalk: false,
        hasCrossed: true,
      };
    }
    return {
      state: 'WALKING_TO_DESTINATION',
      onSidewalk,
      inCrosswalk: false,
      hasCrossed: true,
    };
  }

  if (nearCrosswalkCurb) {
    if (ent.speed < 0.14) {
      const checkingSignal =
        Boolean(signalPhase?.active) &&
        (signalPhase?.cross === 'RED' ||
          signalPhase?.isAllRed ||
          signalPhase?.primary === 'YELLOW');
      return {
        state: checkingSignal ? 'CHECKING_SIGNAL' : 'WAITING_AT_CURB',
        onSidewalk,
        inCrosswalk: false,
        hasCrossed: false,
      };
    }
    return {
      state: 'APPROACHING_CROSSWALK',
      onSidewalk,
      inCrosswalk: false,
      hasCrossed: false,
    };
  }

  if (approachingCrosswalk && ent.speed >= 0.14) {
    return {
      state: 'APPROACHING_CROSSWALK',
      onSidewalk,
      inCrosswalk: false,
      hasCrossed: false,
    };
  }

  return {
    state: 'WALKING_ON_SIDEWALK',
    onSidewalk,
    inCrosswalk: false,
    hasCrossed: false,
  };
}
