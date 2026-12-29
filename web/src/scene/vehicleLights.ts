import type { SimEntityState, SimFrame, TrajectoryActor } from '../types/tad';
import { normalizeAngleRad } from './coords';

export type TurnSignal = 'none' | 'left' | 'right' | 'hazard';

export interface VehicleLightState {
  turnSignal: TurnSignal;
  brakeLight: boolean;
  reverseLight: boolean;
  headLight: boolean;
  /** Global simulation-time 1.5Hz synchronized flash phase (50% duty cycle, frozen on pause). */
  blinkOn: boolean;
}

export interface LocalFrameBasis {
  /** Forward horizontal unit vector in Three.js XZ plane (+x East, -z North). */
  fx: number;
  fz: number;
  /** Driver's RIGHT horizontal unit vector in Three.js XZ plane: r = f x u = (-fz, 0, fx). */
  rx: number;
  rz: number;
}

export interface ResolveVehicleLightInput {
  actor: TrajectoryActor;
  entity: SimEntityState;
  simTime: number;
  policyFrames: SimFrame[];
  dt: number;
  accelMps2: number;
  headlightsActive: boolean;
  /** Optional index of this actor inside each frame.entities array for O(1) lookup. */
  actorIndexHint?: number;
}

const HAZARD_ACTOR_RE = /\b(crash|accident|hazard|stalled?|broken|breakdown)\b/i;
const HAZARD_ACTOR_ZH_RE = /事故|故障|拋錨/;

/**
 * Global synchronized 1.5Hz blink phase locked to simulation time (`simTime`).
 * Formula: `Math.floor(simTime * 3) % 2 === 0` => 3 half-cycles/sec = 1.5Hz, 50% duty cycle.
 * When simulation is paused (`simTime` constant), blink phase remains frozen with zero jitter.
 */
export function computeGlobalBlinkPhase(simTime: number): boolean {
  const safeT = Number.isFinite(simTime) && simTime > 0 ? simTime : 0;
  return Math.floor(safeT * 3) % 2 === 0;
}

/**
 * Compute vehicle-local horizontal forward (`f`) and driver's RIGHT (`r = f × u`) unit vectors
 * in Three.js right-handed Y-up space (`physToThree(x, y) = [x, 0, -y]`, `root.rotation.y = heading`).
 *
 * Unit-verified across all 4 cardinal headings (`u = (0, 1, 0)`):
 * - heading =  0      (East,  +X): f = ( 1, 0,  0), r = f × u = ( 0, 0, +1) [South = driver's right]
 * - heading = +PI/2   (North, -Z): f = ( 0, 0, -1), r = f × u = (+1, 0,  0) [East  = driver's right]
 * - heading =  PI     (West,  -X): f = (-1, 0,  0), r = f × u = ( 0, 0, -1) [North = driver's right]
 * - heading = -PI/2   (South, +Z): f = ( 0, 0, +1), r = f × u = (-1, 0,  0) [West  = driver's right]
 *
 * Therefore, for Three.js displacement `d = p_three(t + dt) - p_three(t)`:
 * - `dot(d, r) < 0` => driver's LEFT  (matches `turnLeftGroupRef` at local `-Z`)
 * - `dot(d, r) > 0` => driver's RIGHT (matches `turnRightGroupRef` at local `+Z`)
 */
export function computeLocalRightVector(headingRad: number): LocalFrameBasis {
  const fx = Math.cos(headingRad);
  const fz = -Math.sin(headingRad);
  // Cross product f × u where u = (0, 1, 0):
  // (fy*uz - fz*uy, fz*ux - fx*uz, fx*uy - fy*ux) = (-fz, 0, fx)
  const rx = -fz; // = Math.sin(headingRad)
  const rz = fx; // = Math.cos(headingRad)
  return { fx, fz, rx, rz };
}

/**
 * Determine whether a dynamic vehicle actor should emit synchronized double-amber hazard flashers.
 */
export function isHazardActor(
  actor: TrajectoryActor,
  entity: SimEntityState
): boolean {
  if (entity.hazard === true || actor.isHazard === true) return true;
  const tag = `${actor.id} ${actor.role} ${actor.label ?? ''} ${actor.label_en ?? ''}`;
  return HAZARD_ACTOR_RE.test(tag) || HAZARD_ACTOR_ZH_RE.test(tag);
}

interface SampledPose {
  x: number;
  y: number;
  heading: number;
  speed: number;
  v: number;
}

function findEntityInFrame(
  frame: SimFrame,
  actorId: string,
  hint?: number
): SimEntityState | null {
  const list = frame.entities;
  if (
    hint !== undefined &&
    hint >= 0 &&
    hint < list.length &&
    list[hint].id === actorId
  ) {
    return list[hint];
  }
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === actorId) return list[i];
  }
  return null;
}

function samplePoseAtTime(
  frames: SimFrame[],
  dt: number,
  actorId: string,
  targetT: number,
  hint?: number
): SampledPose | null {
  const n = frames.length;
  if (n === 0) return null;
  const maxT = frames[n - 1].t;
  const clampedT = targetT <= 0 ? 0 : targetT >= maxT ? maxT : targetT;
  const safeDt = dt > 1e-4 ? dt : 0.1;
  let i0 = Math.floor(clampedT / safeDt);
  if (i0 < 0) i0 = 0;
  if (i0 >= n) i0 = n - 1;
  // Refine in case frame spacing differs slightly from dt
  while (i0 > 0 && frames[i0].t > clampedT) i0--;
  while (i0 < n - 2 && frames[i0 + 1].t < clampedT) i0++;

  const i1 = i0 + 1 < n ? i0 + 1 : i0;
  const f0 = frames[i0];
  const f1 = frames[i1];
  const e0 = findEntityInFrame(f0, actorId, hint);
  if (!e0) return null;
  if (i0 === i1) {
    return {
      x: e0.x,
      y: e0.y,
      heading: e0.heading,
      speed: e0.speed,
      v: e0.v ?? 1.0,
    };
  }
  const e1 = findEntityInFrame(f1, actorId, hint) ?? e0;
  const span = f1.t - f0.t;
  const alpha = span > 1e-5 ? Math.max(0, Math.min(1, (clampedT - f0.t) / span)) : 0;
  const dH = normalizeAngleRad(e1.heading - e0.heading);
  return {
    x: e0.x + (e1.x - e0.x) * alpha,
    y: e0.y + (e1.y - e0.y) * alpha,
    heading: normalizeAngleRad(e0.heading + dH * alpha),
    speed: e0.speed + (e1.speed - e0.speed) * alpha,
    v: (e0.v ?? 1.0) + ((e1.v ?? 1.0) - (e0.v ?? 1.0)) * alpha,
  };
}

/**
 * Single authoritative vehicle light state resolver shared by EGO and ALL dynamic NPCs.
 *
 * - Turn signals are derived strictly from the vehicle's own local right-handed frame (`r = f × u`)
 *   against future governed trajectory poses (`t + 0.4s`, `t + 0.8s`, `t + 1.15s`), eliminating
 *   world-axis sign inversions and legacy pre-baked JSON sign conflicts.
 * - Includes 0.8s–1.2s pre-maneuver anticipation, strict deadband auto-cancel when straight,
 *   anti-straightening guard so finishing a lane change never flashes the opposite side,
 *   explicit `'hazard'` mode, independent brake light logic, and 1.5Hz sim-time blink sync.
 */
export function resolveVehicleLightState(
  input: ResolveVehicleLightInput
): VehicleLightState {
  const {
    actor,
    entity,
    simTime,
    policyFrames,
    dt,
    accelMps2,
    headlightsActive,
    actorIndexHint,
  } = input;

  const blinkOn = computeGlobalBlinkPhase(simTime);
  const vis = entity.v ?? 1.0;

  if (vis <= 0.12) {
    return {
      turnSignal: 'none',
      brakeLight: false,
      reverseLight: false,
      headLight: false,
      blinkOn,
    };
  }

  const reverseLight =
    Boolean(entity.reverse) || entity.speed < -0.1 || entity.state === 'reversing';

  // Brake lights are completely independent of turn signals:
  // active on deceleration < -0.45 m/s^2, explicit brake flag, or stopped/waiting/yielding/deadlock (< 0.35 m/s).
  const isStoppedTraffic =
    Math.abs(entity.speed) < 0.35 &&
    !reverseLight &&
    (entity.state === 'stopped' ||
      entity.state === 'yielding' ||
      entity.state === 'deadlock');

  const brakeLight = Boolean(entity.brake) || accelMps2 < -0.45 || isStoppedTraffic;
  const headLight = Boolean(headlightsActive);

  // Hazard mode overrides single-side turn indicators
  if (isHazardActor(actor, entity)) {
    return {
      turnSignal: 'hazard',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Bicycles do not carry amber turn indicators; ignore straight reversing
  if (actor.type === 'bicycle' || policyFrames.length < 2) {
    return {
      turnSignal: 'none',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  const pPrev = samplePoseAtTime(
    policyFrames,
    dt,
    actor.id,
    Math.max(0, simTime - 0.6),
    actorIndexHint
  );
  const pNear = samplePoseAtTime(
    policyFrames,
    dt,
    actor.id,
    simTime + 0.4,
    actorIndexHint
  );
  const pMid = samplePoseAtTime(
    policyFrames,
    dt,
    actor.id,
    simTime + 0.8,
    actorIndexHint
  );
  const pAntic = samplePoseAtTime(
    policyFrames,
    dt,
    actor.id,
    simTime + 1.15,
    actorIndexHint
  );

  if (!pMid || !pAntic || pMid.v <= 0.12) {
    return {
      turnSignal: 'none',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Determine whether this trajectory is a parallel-corridor maneuver (lane change / bypass / pull-over)
  // vs. a genuine multi-leg turn (intersection turn / roundabout / spiral ramp) purely from the
  // actor's own trajectory endpoints (100% coordinate-system invariant for any road orientation).
  const firstPose = samplePoseAtTime(policyFrames, dt, actor.id, 0, actorIndexHint);
  const lastPose = samplePoseAtTime(
    policyFrames,
    dt,
    actor.id,
    policyFrames[policyFrames.length - 1].t,
    actorIndexHint
  );
  const corridorHeadingDelta =
    firstPose && lastPose
      ? Math.abs(normalizeAngleRad(lastPose.heading - firstPose.heading))
      : Math.PI;
  const isParallelCorridor = corridorHeadingDelta < 0.34;

  // Use the vehicle's own local right-handed frame (r = f x u).
  // For parallel-corridor lane changes, projecting future displacement onto the corridor's own
  // driver-right axis (derived from the vehicle's initial straight heading) keeps the signal locked
  // to the true lane-change side across all 3 phases (0.8-1.2s anticipation, diagonal transit, and
  // final straightening) with ZERO false opposite-side flashes during counter-steering!
  const corridorHeading =
    isParallelCorridor && firstPose ? firstPose.heading : entity.heading;
  const { fx, fz, rx, rz } = computeLocalRightVector(corridorHeading);

  const dxMid3 = pMid.x - entity.x;
  const dzMid3 = -(pMid.y - entity.y);
  const latMid = dxMid3 * rx + dzMid3 * rz;
  const fwdMid = dxMid3 * fx + dzMid3 * fz;
  const dPsiMid = normalizeAngleRad(pMid.heading - entity.heading);

  const useAntic = pAntic.v > 0.12;
  const dxAntic3 = useAntic ? pAntic.x - entity.x : dxMid3;
  const dzAntic3 = useAntic ? -(pAntic.y - entity.y) : dzMid3;
  const latAntic = dxAntic3 * rx + dzAntic3 * rz;
  const fwdAntic = dxAntic3 * fx + dzAntic3 * fz;
  const dPsiAntic = useAntic
    ? normalizeAngleRad(pAntic.heading - entity.heading)
    : dPsiMid;

  // Skip turn signal while reversing straight
  if (reverseLight && Math.abs(dPsiMid) < 0.18 && Math.abs(dPsiAntic) < 0.22) {
    return {
      turnSignal: 'none',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Stationary / waiting-at-stop-line / mid-intersection-wait turn-intent signal:
  // If stopped or yielding right before a genuine turn (e.g. S12 EGO waiting for green to turn left,
  // or a left-turning NPC holding at intersection center for oncoming straight traffic), keep the
  // turn signal ON alongside `brakeLight = true` instead of extinguishing it while waiting!
  if (Math.abs(fwdAntic) < 0.45 && Math.abs(fwdMid) < 0.25 && Math.abs(dPsiAntic) < 0.12) {
    if (
      !reverseLight &&
      Math.abs(entity.speed) < 0.35 &&
      (entity.state === 'yielding' || entity.state === 'stopped')
    ) {
      const maxFrameT = policyFrames[policyFrames.length - 1].t;
      const scanEndT = Math.min(maxFrameT, simTime + 4.8);
      for (let tProbe = simTime + 0.6; tProbe <= scanEndT; tProbe += 0.5) {
        const pMove = samplePoseAtTime(
          policyFrames,
          dt,
          actor.id,
          tProbe,
          actorIndexHint
        );
        if (!pMove || pMove.v <= 0.12) break;
        const moveDist = Math.hypot(pMove.x - entity.x, pMove.y - entity.y);
        if (moveDist >= 1.4) {
          const pAfter =
            samplePoseAtTime(
              policyFrames,
              dt,
              actor.id,
              Math.min(maxFrameT, tProbe + 1.8),
              actorIndexHint
            ) ?? pMove;
          const dPsiTurn = normalizeAngleRad(pAfter.heading - entity.heading);
          if (Math.abs(dPsiTurn) >= 0.25 && moveDist <= 9.5) {
            return {
              turnSignal: dPsiTurn > 0 ? 'left' : 'right',
              brakeLight,
              reverseLight,
              headLight,
              blinkOn,
            };
          }
          break;
        }
      }
    }
    return {
      turnSignal: 'none',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Near-term lateral projection for responsiveness
  const dxNear3 = pNear && pNear.v > 0.12 ? pNear.x - entity.x : dxMid3;
  const dzNear3 = pNear && pNear.v > 0.12 ? -(pNear.y - entity.y) : dzMid3;
  const latNear = dxNear3 * rx + dzNear3 * rz;

  if (isParallelCorridor) {
    // Parallel-corridor lane change / bypass / pull-over deadband:
    // Activates 0.8-1.2s before lateral shift, stays true during diagonal transit & straightening,
    // and cancels cleanly to 'none' as soon as the vehicle stabilizes straight in its target lane.
    const CORR_LAT_MID = 0.14;
    const CORR_LAT_ANTIC = 0.20;
    if (Math.abs(latMid) < CORR_LAT_MID && Math.abs(latAntic) < CORR_LAT_ANTIC) {
      return {
        turnSignal: 'none',
        brakeLight,
        reverseLight,
        headLight,
        blinkOn,
      };
    }
    const latScore = latNear * 0.2 + latMid * 0.45 + latAntic * 0.35;
    const turnSignal: TurnSignal =
      Math.abs(latScore) >= 0.10 ? (latScore < 0 ? 'left' : 'right') : 'none';
    return {
      turnSignal,
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Non-parallel turn (intersection turn / roundabout / spiral ramp):
  // Evaluate strictly in instantaneous vehicle local frame with anti-straightening guard.
  const targetBasis = computeLocalRightVector(useAntic ? pAntic.heading : pMid.heading);
  const latEnd = dxAntic3 * targetBasis.rx + dzAntic3 * targetBasis.rz;
  const dPsiPast = pPrev ? normalizeAngleRad(entity.heading - pPrev.heading) : 0;

  const LAT_MID_THRESH = 0.16;
  const LAT_ANTIC_THRESH = 0.24;
  const DPSI_MID_THRESH = 0.065;
  const DPSI_ANTIC_THRESH = 0.095;

  const hasLatMotion =
    Math.abs(latMid) >= LAT_MID_THRESH || Math.abs(latAntic) >= LAT_ANTIC_THRESH;
  const hasYawMotion =
    Math.abs(dPsiMid) >= DPSI_MID_THRESH || Math.abs(dPsiAntic) >= DPSI_ANTIC_THRESH;

  if (!hasLatMotion && !hasYawMotion) {
    return {
      turnSignal: 'none',
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  const signLatCurr = Math.sign(Math.abs(latMid) >= 0.08 ? latMid : latAntic);
  const signLatEnd = Math.sign(Math.abs(latEnd) >= 0.08 ? latEnd : 0);
  if (
    signLatCurr !== 0 &&
    signLatEnd !== 0 &&
    signLatCurr !== signLatEnd &&
    Math.abs(dPsiMid) < 0.36 &&
    Math.abs(dPsiPast) > 0.04 &&
    Math.sign(dPsiPast) === -Math.sign(dPsiMid)
  ) {
    const turnSignal: TurnSignal =
      Math.abs(latEnd) >= 0.32 ? (latEnd < 0 ? 'left' : 'right') : 'none';
    return {
      turnSignal,
      brakeLight,
      reverseLight,
      headLight,
      blinkOn,
    };
  }

  // Combine weighted local-frame lateral projection (primary) and heading delta (fallback/tie-breaker)
  const latScore = latNear * 0.2 + latMid * 0.45 + latAntic * 0.35;
  const dPsiScore = dPsiMid * 0.6 + dPsiAntic * 0.4;

  let turnSignal: TurnSignal = 'none';
  if (Math.abs(latScore) >= 0.12) {
    turnSignal = latScore < 0 ? 'left' : 'right';
  } else if (Math.abs(dPsiScore) >= 0.06) {
    // Positive heading change (CCW) = LEFT; negative heading change (CW) = RIGHT
    turnSignal = dPsiScore > 0 ? 'left' : 'right';
  }

  return {
    turnSignal,
    brakeLight,
    reverseLight,
    headLight,
    blinkOn,
  };
}
