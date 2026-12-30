import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SceneCanvas } from './SceneCanvas';
import { ScenarioHeaderBar } from './simulator/ScenarioHeaderBar';
import { BottomTimelineBar } from './simulator/BottomTimelineBar';
import { ScenarioControlPanel } from './simulator/ScenarioControlPanel';
import { ScenarioShareModal } from './simulator/ScenarioShareModal';
import {
  buildGovernedPolicyFrames,
  resolveSignalPhase,
} from '../scene/signalPhaseController';
import { annotateScenarioActors } from '../scene/taiwanTrafficRules';
import { resolveScenarioCapabilities } from '../utils/scenarioCapabilities';
import {
  ENTITY_TYPE_LABELS,
  formatEventKind,
  formatTwFeatureTag,
  MOTION_STATE_LABELS,
  pickText,
  POLICY_LABELS,
  TIME_OF_DAY_LABELS,
  useT,
  WEATHER_LABELS,
} from '../i18n/dict';
import { useSimStore } from '../store/simStore';
import type {
  CameraMode,
  ClimateProfile,
  CrashSeverityMode,
  DimensionsConfig,
  EgoStatusKey,
  EhmiMode,
  EhmiOverrideMode,
  EndState,
  EntityMotionState,
  EntityType,
  HoveredEntity,
  MarketPeriod,
  OpponentMode,
  OverlayFlags,
  ParkingDensityMode,
  PolicyId,
  PolicyKpis,
  RoadGeometry,
  ScenarioMeta,
  ScenarioTrajectoryFile,
  SimEntityState,
  SimFrame,
  TelemetrySnapshot,
  ThemeMode,
  TrajectoryActor,
  WorkzoneScaleMode,
} from '../types/tad';

export interface SimulationStageProps {
  theme: ThemeMode;
  scenario: ScenarioMeta | null;
  scenarios: ScenarioMeta[];
  roadGeometry: RoadGeometry | null;
  dimensions: DimensionsConfig | null;
  policy: PolicyId;
  cameraMode: CameraMode;
  overlays: OverlayFlags;
  commandPaletteOpen?: boolean;
  onChangePolicy: (policy: PolicyId) => void;
  onChangeCameraMode: (mode: CameraMode) => void;
  onToggleOverlay: (key: keyof OverlayFlags) => void;
  onSelectScenario: (code: string) => void;
  onOpenCommandPalette: () => void;
  onBackHome: () => void;
  onToggleTheme: (originEl?: HTMLElement | null) => void;
  onAskAi: (prompt: string) => void;
  invalidRequestedCode?: string | null;
  onDismissInvalidCode?: () => void;
}

const MOTION_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.9 };
const COMPLETION_HOLD_SEC = 1.5;

const VRU_TYPES = new Set<EntityType>([
  'pedestrian',
  'ped_stroller',
  'ped_wheelchair',
  'flagger',
  'crossing_guard',
]);

const EMPTY_ACTORS: TrajectoryActor[] = [];
const TRAJECTORY_BASE = `${import.meta.env.BASE_URL}data/trajectories/`;

// Module-level trajectory cache so revisiting scenarios is instant
const trajectoryCache = new Map<string, ScenarioTrajectoryFile>();

// Memoize SceneCanvas so 20Hz TelemetrySnapshot React updates NEVER re-render the Three.js <Canvas>
const MemoSceneCanvas = memo(SceneCanvas);

function formatSpeedReadout(speedMps: number, speedKmh = speedMps * 3.6): string {
  const rawMps = Number.isFinite(speedMps) ? speedMps : 0;
  const safeMps = Math.abs(rawMps) < 0.005 ? 0 : rawMps;
  const rawKmh = Number.isFinite(speedKmh) ? speedKmh : safeMps * 3.6;
  const safeKmh = Math.abs(rawKmh) < 0.05 ? 0 : rawKmh;
  return `${safeMps.toFixed(2)} m/s (${safeKmh.toFixed(1)} km/h)`;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  return a + diff * t;
}

function interpolateFrame(
  frames: SimFrame[],
  tSec: number,
  dt: number,
  ehmiOverride: EhmiOverrideMode
): SimFrame | null {
  if (!frames.length) return null;
  if (frames.length === 1) return frames[0];

  const clampedT = Math.max(0, Math.min(tSec, frames[frames.length - 1].t));
  const rawIdx = dt > 0 ? clampedT / dt : 0;
  const i0 = Math.max(0, Math.min(frames.length - 1, Math.floor(rawIdx)));
  const i1 = Math.min(frames.length - 1, i0 + 1);
  const f0 = frames[i0];
  const f1 = frames[i1];

  const span = f1.t - f0.t;
  const alpha = span > 1e-5 ? Math.max(0, Math.min(1, (clampedT - f0.t) / span)) : 0;

  const f1Map = new Map<string, SimEntityState>();
  for (const e of f1.entities) {
    f1Map.set(e.id, e);
  }

  const entities: SimEntityState[] = f0.entities.map((e0) => {
    const e1 = f1Map.get(e0.id) ?? e0;
    const isEgo = e0.id === 'EGO';
    const baseEhmi = alpha < 0.5 ? e0.ehmi : e1.ehmi;
    const ehmi =
      isEgo && ehmiOverride !== 'auto' ? ehmiOverride === 'on' : baseEhmi;

    const hasZ = typeof e0.z === 'number' || typeof e1.z === 'number';
    const hasPitch = typeof e0.pitch === 'number' || typeof e1.pitch === 'number';
    const v0 = typeof e0.v === 'number' ? e0.v : 1.0;
    const v1 = typeof e1.v === 'number' ? e1.v : 1.0;
    const interpVis = v0 + (v1 - v0) * alpha;
    const activeTurn = alpha < 0.5 ? (e0.turn ?? e0.turn_signal) : (e1.turn ?? e1.turn_signal);

    return {
      id: e0.id,
      x: e0.x + (e1.x - e0.x) * alpha,
      y: e0.y + (e1.y - e0.y) * alpha,
      ...(hasZ ? { z: (e0.z ?? 0) + ((e1.z ?? 0) - (e0.z ?? 0)) * alpha } : {}),
      heading: lerpAngle(e0.heading, e1.heading, alpha),
      ...(hasPitch
        ? { pitch: (e0.pitch ?? 0) + ((e1.pitch ?? 0) - (e0.pitch ?? 0)) * alpha }
        : {}),
      speed: e0.speed + (e1.speed - e0.speed) * alpha,
      steer: e0.steer + (e1.steer - e0.steer) * alpha,
      state: alpha < 0.5 ? e0.state : e1.state,
      v: interpVis,
      brake: alpha < 0.5 ? e0.brake : e1.brake,
      reverse: alpha < 0.5 ? e0.reverse : e1.reverse,
      turn: activeTurn,
      ehmi,
      siren: alpha < 0.5 ? e0.siren : e1.siren,
      turn_signal: activeTurn,
      phase: e0.phase + (e1.phase - e0.phase) * alpha,
    };
  });

  const activeBase = alpha < 0.5 ? f0 : f1;
  return {
    t: clampedT,
    entities,
    wait_edges: activeBase.wait_edges,
    occlusion_sectors: activeBase.occlusion_sectors,
  };
}

function resolveEgoStatusKey(
  ego: SimEntityState | null,
  hasEgoDeadlock: boolean
): EgoStatusKey {
  if (!ego) return 'hold';
  if (hasEgoDeadlock || ego.state === 'deadlock') return 'deadlock';
  if (ego.state === 'yielding' || ego.state === 'reversing') return 'yield';
  if (ego.state === 'stopped' || ego.speed < 0.12) return 'hold';
  if (Math.abs(ego.steer) > 0.14) return 'avoid';
  return 'cruise';
}

function resolveEhmiMode(ehmiActive: boolean, statusKey: EgoStatusKey): EhmiMode {
  if (!ehmiActive) return 'off';
  if (statusKey === 'deadlock') return 'blocked_coral';
  if (statusKey === 'yield' || statusKey === 'hold') return 'yield_amber';
  return 'caution_pulse';
}

/**
 * Single Source of Truth telemetry snapshot builder.
 * Consumed identically by both the Hover Tooltip and the Control Panel so speed/state
 * readouts always have delta === 0.00.
 */
function buildTelemetrySnapshot(
  frame: SimFrame | null,
  frames: SimFrame[],
  actors: TrajectoryActor[],
  dt: number
): TelemetrySnapshot | null {
  if (!frame) return null;

  const safeDt = dt > 1e-4 ? dt : 0.1;
  const frameIndex = Math.max(
    0,
    Math.min(Math.max(0, frames.length - 1), Math.round(frame.t / safeDt))
  );
  const ego = frame.entities.find((e) => e.id === 'EGO') ?? null;

  let accelMps2 = 0;
  if (ego && frames.length > 1) {
    const prevIdx = Math.max(0, frameIndex - 1);
    const nextIdx = Math.min(frames.length - 1, frameIndex + 1);
    const fPrev = frames[prevIdx];
    const fNext = frames[nextIdx];
    const ePrev = fPrev?.entities.find((e) => e.id === 'EGO');
    const eNext = fNext?.entities.find((e) => e.id === 'EGO');
    const span = (fNext?.t ?? 0) - (fPrev?.t ?? 0);
    if (ePrev && eNext && span > 1e-4) {
      accelMps2 = Math.max(-10, Math.min(10, (eNext.speed - ePrev.speed) / span));
    }
  }

  const hasEgoDeadlock = Boolean(
    frame.wait_edges?.some(([a, b]) => a === 'EGO' || b === 'EGO')
  );
  const egoSpeedMps = ego?.speed ?? 0;
  const egoSpeedKmh = egoSpeedMps * 3.6;
  const egoStatusKey = resolveEgoStatusKey(ego, hasEgoDeadlock);
  const ehmiActive = Boolean(ego?.ehmi);
  const ehmiMode = resolveEhmiMode(ehmiActive, egoStatusKey);

  const actorMap = new Map<string, TrajectoryActor>();
  for (const a of actors) actorMap.set(a.id, a);

  const actorsById: TelemetrySnapshot['actorsById'] = {};
  let minVehicleClearanceM = Infinity;
  let minVruClearanceM = Infinity;
  let minTtcS: number | null = null;

  const egoActor = actorMap.get('EGO');
  const egoRadius = egoActor
    ? Math.hypot(egoActor.length * 0.5, egoActor.width * 0.5) * 0.72
    : 2.0;
  const egoVx = ego ? Math.cos(ego.heading) * egoSpeedMps : 0;
  const egoVy = ego ? Math.sin(ego.heading) * egoSpeedMps : 0;

  for (const ent of frame.entities) {
    const mps = ent.speed;
    actorsById[ent.id] = {
      speedMps: mps,
      speedKmh: mps * 3.6,
      statusKey: ent.state,
    };

    if (!ego || ent.id === 'EGO') continue;
    const actorMeta = actorMap.get(ent.id);
    const otherRadius = actorMeta
      ? Math.hypot(actorMeta.length * 0.5, actorMeta.width * 0.5) * 0.72
      : 1.5;
    const dx = ent.x - ego.x;
    const dy = ent.y - ego.y;
    const dist = Math.hypot(dx, dy);
    const clearance = Math.max(0, dist - egoRadius - otherRadius);

    const isVru = actorMeta ? VRU_TYPES.has(actorMeta.type) : false;
    if (isVru) {
      if (clearance < minVruClearanceM) minVruClearanceM = clearance;
    } else if (clearance < minVehicleClearanceM) {
      minVehicleClearanceM = clearance;
    }

    if (dist > 0.1) {
      const ovx = Math.cos(ent.heading) * mps;
      const ovy = Math.sin(ent.heading) * mps;
      const closing = -((dx * (ovx - egoVx) + dy * (ovy - egoVy)) / dist);
      if (closing > 0.25) {
        const ttc = Math.max(0, clearance / closing);
        if (ttc < 30 && (minTtcS === null || ttc < minTtcS)) {
          minTtcS = ttc;
        }
      }
    }
  }

  return {
    simTimeS: frame.t,
    frameIndex,
    ego: {
      speedMps: egoSpeedMps,
      speedKmh: egoSpeedKmh,
      accelMps2,
      headingRad: ego?.heading ?? 0,
      statusKey: egoStatusKey,
      ehmiActive,
      ehmiMode,
    },
    actorsById,
    minVehicleClearanceM: Number.isFinite(minVehicleClearanceM)
      ? minVehicleClearanceM
      : 99.9,
    minVruClearanceM: Number.isFinite(minVruClearanceM)
      ? minVruClearanceM
      : 99.9,
    minTtcS,
  };
}

export function SimulationStage({
  theme,
  scenario,
  scenarios,
  roadGeometry,
  dimensions,
  policy,
  cameraMode,
  overlays,
  commandPaletteOpen = false,
  onChangePolicy,
  onChangeCameraMode,
  onToggleOverlay,
  onSelectScenario,
  onOpenCommandPalette,
  onBackHome,
  onToggleTheme,
  onAskAi,
  invalidRequestedCode = null,
  onDismissInvalidCode,
}: SimulationStageProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';

  // Global persistent preferences from simStore
  const sidebarOpen = useSimStore((s) => s.sidebarOpen);
  const toggleSidebar = useSimStore((s) => s.toggleSidebar);
  const qualityMode = useSimStore((s) => s.qualityMode);
  const resolvedQuality = useSimStore((s) => s.resolvedQuality);
  const cycleQualityMode = useSimStore((s) => s.cycleQualityMode);

  // Scenario-scoped isolated state from simStore
  const playing = useSimStore((s) => s.playing);
  const setPlaying = useSimStore((s) => s.setPlaying);
  const speed = useSimStore((s) => s.speed);
  const setSpeed = useSimStore((s) => s.setSpeed);
  const autoSlowMo = useSimStore((s) => s.autoSlowMo);
  const toggleAutoSlowMo = useSimStore((s) => s.toggleAutoSlowMo);
  const loopMode = useSimStore((s) => s.loopMode);
  const cycleLoopMode = useSimStore((s) => s.cycleLoopMode);
  const playheadSec = useSimStore((s) => s.playheadSec);
  const setPlayheadSec = useSimStore((s) => s.setPlayheadSec);

  const detectRate = useSimStore((s) => s.detectRate);
  const setDetectRate = useSimStore((s) => s.setDetectRate);
  const misreadRate = useSimStore((s) => s.misreadRate);
  const setMisreadRate = useSimStore((s) => s.setMisreadRate);
  const ehmiOverride = useSimStore((s) => s.ehmiOverride);
  const setEhmiOverride = useSimStore((s) => s.setEhmiOverride);

  const weatherOverride = useSimStore((s) => s.weatherOverride);
  const setWeatherOverride = useSimStore((s) => s.setWeatherOverride);
  const marketPeriod = useSimStore((s) => s.marketPeriod);
  const setMarketPeriod = useSimStore((s) => s.setMarketPeriod);
  const parkingDensity = useSimStore((s) => s.parkingDensity);
  const setParkingDensity = useSimStore((s) => s.setParkingDensity);
  const crashSeverity = useSimStore((s) => s.crashSeverity);
  const setCrashSeverity = useSimStore((s) => s.setCrashSeverity);
  const opponentMode = useSimStore((s) => s.opponentMode);
  const setOpponentMode = useSimStore((s) => s.setOpponentMode);
  const workzoneScale = useSimStore((s) => s.workzoneScale);
  const setWorkzoneScale = useSimStore((s) => s.setWorkzoneScale);

  const telemetrySnapshot = useSimStore((s) => s.telemetrySnapshot);
  const hudSignalPhase = useSimStore((s) => s.hudSignalPhase);
  const pendingPreset = useSimStore((s) => s.pendingPreset);
  const clearPendingPreset = useSimStore((s) => s.clearPendingPreset);

  // Local transient UI state (not persisted across scenarios)
  const [trajectory, setTrajectory] = useState<ScenarioTrajectoryFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uiFrame, setUiFrame] = useState<SimFrame | null>(null);
  const [completionHold, setCompletionHold] = useState(false);
  const [hoveredEntity, setHoveredEntity] = useState<HoveredEntity | null>(null);
  const [tooltipAnchor, setTooltipAnchor] = useState<{ x: number; y: number } | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const captureSceneRef = useRef<(() => HTMLCanvasElement | null) | null>(null);
  const handleRegisterCapture = useCallback((fn: (() => HTMLCanvasElement | null) | null) => {
    captureSceneRef.current = fn;
  }, []);
  const handleCaptureScene = useCallback(() => {
    return captureSceneRef.current ? captureSceneRef.current() : null;
  }, []);
  const [timelineHover, setTimelineHover] = useState<{
    sec: number;
    pct: number;
    label: string;
  } | null>(null);
  const [aiHighlightTargets, setAiHighlightTargets] = useState<string[]>([]);
  const aiHighlightTimerRef = useRef<number | null>(null);

  const code = scenario?.code ?? 'S01';
  const playheadRef = useRef<number>(0);
  const lastUiSyncRef = useRef<number>(0);
  const endHoldRemainingRef = useRef<number>(0);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const railAsideRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const pointerClientRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredEntityRef = useRef<HoveredEntity | null>(null);
  const lastResetCodeRef = useRef<string | null>(null);

  // Strictly guard against async cross-scenario trajectory leakage during switches
  const activeTrajectory = useMemo(
    () => (trajectory && trajectory.code === code ? trajectory : null),
    [trajectory, code]
  );

  // Data-driven capabilities for the active scenario (eliminates ad-hoc code checks)
  const capabilities = useMemo(
    () => resolveScenarioCapabilities(scenario, activeTrajectory, roadGeometry),
    [scenario, activeTrajectory, roadGeometry]
  );

  const triggerAiHighlight = useCallback((targets: string[]) => {
    if (targets.length === 0) return;
    if (aiHighlightTimerRef.current !== null) {
      window.clearTimeout(aiHighlightTimerRef.current);
      aiHighlightTimerRef.current = null;
    }
    setAiHighlightTargets(targets);
    window.requestAnimationFrame(() => {
      aiHighlightTimerRef.current = window.setTimeout(() => {
        setAiHighlightTargets([]);
        aiHighlightTimerRef.current = null;
      }, 640);
    });
  }, []);

  useEffect(
    () => () => {
      if (aiHighlightTimerRef.current !== null) {
        window.clearTimeout(aiHighlightTimerRef.current);
      }
    },
    []
  );

  const handleHoverEntity = useCallback((info: HoveredEntity | null) => {
    hoveredEntityRef.current = info;
    setHoveredEntity(info);
    useSimStore.getState().setHoveredEntity(info);
    if (info && pointerClientRef.current) {
      setTooltipAnchor(pointerClientRef.current);
    } else if (!info) {
      setTooltipAnchor(null);
    }
  }, []);

  const handleCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const next = { x: e.clientX, y: e.clientY };
      pointerClientRef.current = next;
      if (hoveredEntityRef.current) {
        setTooltipAnchor(next);
      }
    },
    []
  );

  // ===========================================================================
  // ATOMIC SCENARIO LIFECYCLE ISOLATION (Sx -> Sy):
  // Resets playhead to 0, clears prior scenario overrides/slow-mo, loads new
  // defaults & camera focus, while preserving theme & sidebarOpen preferences.
  // ===========================================================================
  useEffect(() => {
    if (!scenario) return;
    if (lastResetCodeRef.current === scenario.code) return;
    lastResetCodeRef.current = scenario.code;

    const store = useSimStore.getState();
    const cached = trajectoryCache.get(scenario.code) ?? null;
    const preset = store.pendingPreset;
    const matchPreset = preset && preset.code === scenario.code ? preset : null;

    store.switchScenarioAtomic(scenario, cached, roadGeometry, matchPreset);
    const syncedPolicy = useSimStore.getState().policy;
    if (syncedPolicy !== policy) {
      onChangePolicy(syncedPolicy);
    }

    playheadRef.current = 0;
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    setTimelineHover(null);
    handleHoverEntity(null);
    if (railAsideRef.current) {
      railAsideRef.current.scrollTop = 0;
    }

    if (matchPreset) {
      const targets: string[] = ['title'];
      if (
        matchPreset.weatherOverride ||
        matchPreset.marketPeriod ||
        matchPreset.crashSeverity ||
        matchPreset.parkingDensity ||
        matchPreset.opponentMode ||
        matchPreset.workzoneScale
      ) {
        targets.push('matrix');
      }
      if (
        matchPreset.detectRate !== undefined ||
        matchPreset.misreadRate !== undefined ||
        matchPreset.ehmiOverride
      ) {
        targets.push('signal');
      }
      if (
        matchPreset.cameraMode ||
        matchPreset.autoSlowMo !== undefined ||
        matchPreset.obb !== undefined ||
        matchPreset.pauseForFrameStep
      ) {
        targets.push('dock');
      }
      triggerAiHighlight(targets);
      clearPendingPreset();
    }
    // Intentionally keyed on scenario.code so theme toggles or roadGeometry ref churn NEVER reset state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario?.code]);

  // Apply AI deep-link preset when targeting the already-active scenario
  useEffect(() => {
    if (!pendingPreset || pendingPreset.code !== code) return;
    const store = useSimStore.getState();
    const targets: string[] = ['title'];
    if (
      pendingPreset.detectRate !== undefined ||
      pendingPreset.misreadRate !== undefined ||
      pendingPreset.ehmiOverride
    ) {
      targets.push('signal');
    }
    if (
      pendingPreset.opponentMode ||
      pendingPreset.marketPeriod ||
      pendingPreset.parkingDensity ||
      pendingPreset.crashSeverity ||
      pendingPreset.weatherOverride ||
      pendingPreset.workzoneScale
    ) {
      targets.push('matrix');
    }
    if (
      pendingPreset.cameraMode ||
      pendingPreset.autoSlowMo !== undefined ||
      pendingPreset.obb !== undefined ||
      pendingPreset.pauseForFrameStep
    ) {
      targets.push('dock');
    }
    if (pendingPreset.detectRate !== undefined) store.setDetectRate(pendingPreset.detectRate);
    if (pendingPreset.misreadRate !== undefined) store.setMisreadRate(pendingPreset.misreadRate);
    if (pendingPreset.ehmiOverride) store.setEhmiOverride(pendingPreset.ehmiOverride);
    if (pendingPreset.opponentMode) store.setOpponentMode(pendingPreset.opponentMode);
    if (pendingPreset.marketPeriod) store.setMarketPeriod(pendingPreset.marketPeriod);
    if (pendingPreset.parkingDensity) store.setParkingDensity(pendingPreset.parkingDensity);
    if (pendingPreset.crashSeverity) store.setCrashSeverity(pendingPreset.crashSeverity);
    if (pendingPreset.weatherOverride) store.setWeatherOverride(pendingPreset.weatherOverride);
    if (pendingPreset.workzoneScale) store.setWorkzoneScale(pendingPreset.workzoneScale);
    if (pendingPreset.pauseForFrameStep) store.setPlaying(false);
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0;
    store.setPlayheadSec(0);
    triggerAiHighlight(targets);
    clearPendingPreset();
  }, [pendingPreset, code, clearPendingPreset, triggerAiHighlight]);

  // Fetch trajectories/{code}.json on demand with in-memory cache (starts cleanly at 0.0s)
  useEffect(() => {
    let cancelled = false;
    const cached = trajectoryCache.get(code);
    if (cached) {
      playheadRef.current = 0;
      setTrajectory(cached);
      setLoading(false);
      setLoadError(null);
      useSimStore.getState().setPlayheadSec(0);
      useSimStore.getState().setDuration(cached.duration);
      return;
    }

    setTrajectory(null);
    setLoading(true);
    setLoadError(null);

    fetch(`${TRAJECTORY_BASE}${code}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<ScenarioTrajectoryFile>;
      })
      .then((data) => {
        if (cancelled) return;
        trajectoryCache.set(code, data);
        playheadRef.current = 0;
        setTrajectory(data);
        useSimStore.getState().setPlayheadSec(0);
        useSimStore.getState().setDuration(data.duration);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'HTTP error');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  // Effective Climate Profile (data-driven via capabilities + weather override)
  const effectiveClimate = useMemo<ClimateProfile | null>(() => {
    const base = scenario?.climate_profile ?? null;
    if (!base) return null;
    let next: ClimateProfile = { ...base };
    if (capabilities.hasMarketPeriod && marketPeriod === 'night') {
      next = { ...next, time_of_day: 'night_urban' };
    } else if (
      capabilities.hasMarketPeriod &&
      marketPeriod === 'morning' &&
      base.time_of_day === 'night_urban'
    ) {
      next = { ...next, time_of_day: 'dawn_low_sun' };
    }
    if (weatherOverride === 'clear_dry') {
      next = {
        ...next,
        weather: 'clear_dry',
        rain_intensity: 0,
        fog_density: 0,
        friction_mu: 0.88,
        visibility_m: 120,
        misread_delta: 0,
      };
    } else if (weatherOverride === 'heavy_downpour') {
      next = {
        ...next,
        weather: 'heavy_downpour',
        rain_intensity: 0.92,
        fog_density: 0.0085,
        friction_mu: 0.56,
        visibility_m: 16,
        misread_delta: Math.max(next.misread_delta, 0.14),
      };
    } else if (weatherOverride === 'dense_fog') {
      next = {
        ...next,
        weather: 'dense_fog',
        rain_intensity: 0,
        fog_density: 0.017,
        friction_mu: 0.72,
        visibility_m: 12,
        misread_delta: Math.max(next.misread_delta, 0.16),
      };
    }
    return next;
  }, [scenario, capabilities.hasMarketPeriod, marketPeriod, weatherOverride]);

  useEffect(() => {
    useSimStore.getState().setActiveClimate(effectiveClimate);
  }, [effectiveClimate]);

  // Effective Road Geometry (data-driven variants + capability-driven thinning/cones)
  const effectiveRoadGeometry = useMemo<RoadGeometry | null>(() => {
    if (!roadGeometry) return null;
    let next: RoadGeometry = roadGeometry;

    if (roadGeometry.density_props?.[parkingDensity]) {
      next = {
        ...next,
        static_props: roadGeometry.density_props[parkingDensity],
      };
    } else if (
      capabilities.supportsStallThinning &&
      parkingDensity === 'low' &&
      roadGeometry.static_props?.length
    ) {
      let stallIdx = 0;
      let umbIdx = 0;
      next = {
        ...next,
        static_props: next.static_props.filter((p) => {
          if (p.type === 'stall' || p.type === 'night_stall') {
            stallIdx += 1;
            return stallIdx % 2 === 1;
          }
          if (p.type === 'umbrella') {
            umbIdx += 1;
            return umbIdx % 2 === 1;
          }
          return true;
        }),
      };
    }

    if (roadGeometry.severity_variants?.[crashSeverity]) {
      const sv = roadGeometry.severity_variants[crashSeverity];
      next = {
        ...next,
        static_props: sv.static_props,
        forbidden_zones: sv.forbidden_zones,
      };
    }

    if (roadGeometry.workzone_variants?.[workzoneScale]) {
      const wv = roadGeometry.workzone_variants[workzoneScale];
      next = {
        ...next,
        static_props: wv.static_props,
        forbidden_zones: wv.forbidden_zones,
      };
    } else if (capabilities.supportsCurbsideConeAugmentation && workzoneScale === 'severe_block') {
      const anchorProp =
        next.static_props.find((p) =>
          ['bus', 'work_truck', 'sedan', 'suv', 'barricade'].includes(p.type)
        ) ?? null;
      if (anchorProp) {
        const extraCones: RoadGeometry['static_props'] = [
          {
            id: `WZ_EXTRA_CONE_1_${code}`,
            type: 'cone',
            x: Math.round((anchorProp.x - 3.6) * 100) / 100,
            y: anchorProp.y,
            heading: 0,
            color_variant: 'safety_orange',
          },
          {
            id: `WZ_EXTRA_CONE_2_${code}`,
            type: 'cone',
            x: Math.round((anchorProp.x + 3.6) * 100) / 100,
            y: anchorProp.y,
            heading: 0,
            color_variant: 'safety_orange',
          },
          {
            id: `WZ_EXTRA_BAR_${code}`,
            type: 'barricade',
            x: Math.round((anchorProp.x - 5.2) * 100) / 100,
            y: anchorProp.y,
            heading: 0.15,
            color_variant: 'striped',
          },
        ];
        next = {
          ...next,
          static_props: [...next.static_props, ...extraCones],
        };
      }
    }

    return next;
  }, [roadGeometry, code, capabilities, parkingDensity, crashSeverity, workzoneScale]);

  const activeVariant = useMemo(() => {
    if (activeTrajectory?.severity_modes?.[crashSeverity]) {
      return activeTrajectory.severity_modes[crashSeverity];
    }
    if (activeTrajectory?.workzone_modes?.[workzoneScale]) {
      return activeTrajectory.workzone_modes[workzoneScale];
    }
    if (activeTrajectory?.density_modes?.[parkingDensity]) {
      return activeTrajectory.density_modes[parkingDensity];
    }
    return null;
  }, [activeTrajectory, parkingDensity, crashSeverity, workzoneScale]);

  const hasNativeDensityMode = Boolean(activeTrajectory?.density_modes?.[parkingDensity]);
  const hasNativeSeverityMode = Boolean(activeTrajectory?.severity_modes?.[crashSeverity]);
  const hasNativeWorkzoneMode = Boolean(activeTrajectory?.workzone_modes?.[workzoneScale]);
  const hasNativeOpponentMode = Boolean(activeTrajectory?.opponent_modes?.[opponentMode]);

  const activePoliciesMap =
    activeVariant?.policies ??
    activeTrajectory?.opponent_modes?.[opponentMode] ??
    activeTrajectory?.policies;
  const policyData = activePoliciesMap?.[policy] ?? null;
  const duration = policyData?.duration ?? activeTrajectory?.duration ?? 18.0;
  const dt = activeTrajectory?.dt ?? 0.1;

  const sceneVariantKey = `${code}|${crashSeverity}|${parkingDensity}|${opponentMode}|${workzoneScale}|${marketPeriod}|${weatherOverride}`;

  // Conflict window for Auto Slow-Mo & Conflict Loop
  const conflictWindow = useMemo(() => {
    const ms = policyData?.timeline_milestones ?? scenario?.timeline_milestones;
    const rawStart =
      typeof ms?.conflict_start_s === 'number' && Number.isFinite(ms.conflict_start_s)
        ? ms.conflict_start_s
        : Math.min(2.0, duration * 0.2);
    const rawEnd =
      typeof ms?.cleared_s === 'number' && Number.isFinite(ms.cleared_s)
        ? ms.cleared_s
        : Math.min(duration, Math.max(rawStart + 4.0, duration * 0.78));
    const start = Math.max(0, Math.min(duration, rawStart));
    const end = Math.max(Math.min(duration, start + 0.5), Math.min(duration, rawEnd));
    const loopStart = Math.max(0, start - 1.0);
    const loopEnd = Math.min(duration, end + 1.0);
    const startPct = duration > 0 ? Math.max(0, Math.min(100, (start / duration) * 100)) : 0;
    const endPct = duration > 0 ? Math.max(startPct, Math.min(100, (end / duration) * 100)) : 0;
    return { start, end, loopStart, loopEnd, startPct, endPct };
  }, [policyData?.timeline_milestones, scenario?.timeline_milestones, duration]);

  const conflictWindowRef = useRef(conflictWindow);
  conflictWindowRef.current = conflictWindow;

  const inConflictNow = playheadSec >= conflictWindow.start && playheadSec <= conflictWindow.end;

  useEffect(() => {
    useSimStore.getState().setDuration(duration);
  }, [duration]);

  const rawActors = useMemo(
    () => activeVariant?.actors ?? activeTrajectory?.actors ?? EMPTY_ACTORS,
    [activeVariant, activeTrajectory]
  );

  const thinTrafficToLow =
    !hasNativeDensityMode && parkingDensity === 'low' && capabilities.supportsTrafficThinning;

  const stableActors = useMemo(() => {
    const filtered = !thinTrafficToLow
      ? rawActors
      : (() => {
          let nonEssentialIdx = 0;
          return rawActors.filter((a) => {
            if (
              a.id === 'EGO' ||
              a.type === 'ambulance' ||
              a.type === 'fire_truck' ||
              a.type === 'flagger' ||
              a.type === 'crossing_guard'
            ) {
              return true;
            }
            nonEssentialIdx += 1;
            return nonEssentialIdx === 1 || nonEssentialIdx % 3 === 0;
          });
        })();
    return annotateScenarioActors(code, filtered, opponentMode);
  }, [rawActors, thinTrafficToLow, code, opponentMode]);

  const allowedActorIds = useMemo(
    () => (thinTrafficToLow ? new Set(stableActors.map((a) => a.id)) : null),
    [thinTrafficToLow, stableActors]
  );

  // Authoritative Traffic Signal, VRU Priority & Anti-Clipping Governor (UNTOUCHED)
  const governedFrames = useMemo(
    () =>
      buildGovernedPolicyFrames(
        policyData?.frames ?? [],
        stableActors,
        scenario,
        effectiveRoadGeometry,
        dimensions,
        dt,
        opponentMode
      ),
    [policyData, stableActors, scenario, effectiveRoadGeometry, dimensions, dt, opponentMode]
  );

  const signalTimingMeta = useMemo(() => {
    const firstEgo = governedFrames[0]?.entities.find((e) => e.id === 'EGO');
    const egoEntryHeading = firstEgo?.heading ?? 0;
    let egoTransitEndS = 0;
    for (let k = 0; k < governedFrames.length; k++) {
      const e = governedFrames[k].entities.find((ent) => ent.id === 'EGO');
      if (e && (e.v ?? 1) > 0.15 && Math.abs(e.speed) > 0.25) {
        egoTransitEndS = governedFrames[k].t;
      }
    }
    return { egoEntryHeading, egoTransitEndS };
  }, [governedFrames]);

  const initialCanvasFrame = useMemo(() => {
    const f0 = governedFrames[0] ?? null;
    if (!f0 || !allowedActorIds) return f0;
    return {
      ...f0,
      entities: f0.entities.filter((e) => allowedActorIds.has(e.id)),
    };
  }, [governedFrames, allowedActorIds]);

  const pushSnapshot = useCallback(
    (sec: number, syncReact: boolean) => {
      const store = useSimStore.getState();
      const actors = stableActors;
      const frames = governedFrames;
      if (!frames.length) {
        store.setLiveSnapshot(null, actors, [], dt);
        store.setLiveSignalPhase(null);
        if (syncReact) {
          store.setTelemetrySnapshot(null);
          store.setHudSignalPhase(null);
          setUiFrame(null);
        }
        return;
      }
      const rawFrame = interpolateFrame(frames, sec, dt, ehmiOverride);
      const frame =
        rawFrame && allowedActorIds
          ? { ...rawFrame, entities: rawFrame.entities.filter((e) => allowedActorIds.has(e.id)) }
          : rawFrame;
      store.setLiveSnapshot(frame, actors, frames, dt);
      const sigPhase = frame
        ? resolveSignalPhase(
            frame.t,
            scenario,
            effectiveRoadGeometry,
            signalTimingMeta.egoEntryHeading,
            signalTimingMeta.egoTransitEndS
          )
        : null;
      store.setLiveSignalPhase(sigPhase);
      if (syncReact) {
        const snap = buildTelemetrySnapshot(frame, frames, actors, dt);
        store.setTelemetrySnapshot(snap);
        store.setHudSignalPhase(sigPhase);
        store.setPlayheadSec(sec);
        setUiFrame(frame);
      }
    },
    [
      governedFrames,
      stableActors,
      allowedActorIds,
      dt,
      ehmiOverride,
      scenario,
      effectiveRoadGeometry,
      signalTimingMeta,
    ]
  );

  // Sync immediately whenever policy, trajectory, or ehmiOverride updates
  useEffect(() => {
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    const clamped = Math.max(0, Math.min(playheadRef.current, duration));
    playheadRef.current = clamped;
    lastUiSyncRef.current = performance.now();
    pushSnapshot(clamped, true);
  }, [pushSnapshot, duration]);

  // High-frequency rAF playback loop (60fps imperative store mutation, 20Hz UI sync, independent progress 0 -> 1)
  const lastRafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || !governedFrames.length) {
      lastRafRef.current = null;
      return;
    }

    let rafId = 0;
    const actors = stableActors;
    const frames = governedFrames;

    const tick = (now: number) => {
      if (lastRafRef.current !== null) {
        const deltaSec = Math.min(0.1, (now - lastRafRef.current) / 1000);
        const store = useSimStore.getState();
        const isSlowMo = store.autoSlowMo;
        const currentLoop = store.loopMode;
        const cw = conflictWindowRef.current;

        const syncSignalForFrame = (fr: SimFrame | null, syncHud: boolean) => {
          const sp = fr
            ? resolveSignalPhase(
                fr.t,
                scenario,
                effectiveRoadGeometry,
                signalTimingMeta.egoEntryHeading,
                signalTimingMeta.egoTransitEndS
              )
            : null;
          store.setLiveSignalPhase(sp);
          if (syncHud) store.setHudSignalPhase(sp);
        };

        if (endHoldRemainingRef.current > 0) {
          endHoldRemainingRef.current -= deltaSec;
          if (endHoldRemainingRef.current <= 0) {
            endHoldRemainingRef.current = 0;
            if (currentLoop === 'once') {
              store.setPlaying(false);
              lastRafRef.current = null;
              return;
            }
            setCompletionHold(false);
            const restartSec = currentLoop === 'conflict' ? cw.loopStart : 0;
            playheadRef.current = restartSec;
            const rawReset = interpolateFrame(frames, restartSec, dt, ehmiOverride);
            const resetFrame =
              rawReset && allowedActorIds
                ? {
                    ...rawReset,
                    entities: rawReset.entities.filter((e) => allowedActorIds.has(e.id)),
                  }
                : rawReset;
            store.setLiveSnapshot(resetFrame, actors, frames, dt);
            syncSignalForFrame(resetFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(buildTelemetrySnapshot(resetFrame, frames, actors, dt));
            store.setPlayheadSec(restartSec);
            setUiFrame(resetFrame);
          }
        } else {
          const inConflict =
            playheadRef.current >= cw.start && playheadRef.current <= cw.end;
          const effRate = speed * (isSlowMo && inConflict ? 0.5 : 1.0);
          const next = playheadRef.current + deltaSec * effRate;

          if (currentLoop === 'conflict' && next >= cw.loopEnd) {
            playheadRef.current = cw.loopStart;
            const rawLoop = interpolateFrame(frames, cw.loopStart, dt, ehmiOverride);
            const loopFrame =
              rawLoop && allowedActorIds
                ? {
                    ...rawLoop,
                    entities: rawLoop.entities.filter((e) => allowedActorIds.has(e.id)),
                  }
                : rawLoop;
            store.setLiveSnapshot(loopFrame, actors, frames, dt);
            syncSignalForFrame(loopFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(buildTelemetrySnapshot(loopFrame, frames, actors, dt));
            store.setPlayheadSec(cw.loopStart);
            setUiFrame(loopFrame);
          } else if (next >= duration) {
            playheadRef.current = duration;
            endHoldRemainingRef.current = COMPLETION_HOLD_SEC;
            const rawFinal = interpolateFrame(frames, duration, dt, ehmiOverride);
            const finalFrame =
              rawFinal && allowedActorIds
                ? {
                    ...rawFinal,
                    entities: rawFinal.entities.filter((e) => allowedActorIds.has(e.id)),
                  }
                : rawFinal;
            store.setLiveSnapshot(finalFrame, actors, frames, dt);
            syncSignalForFrame(finalFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(buildTelemetrySnapshot(finalFrame, frames, actors, dt));
            store.setPlayheadSec(duration);
            setUiFrame(finalFrame);
            setCompletionHold(true);
          } else {
            playheadRef.current = next;
            const rawFrame = interpolateFrame(frames, next, dt, ehmiOverride);
            const frame =
              rawFrame && allowedActorIds
                ? {
                    ...rawFrame,
                    entities: rawFrame.entities.filter((e) => allowedActorIds.has(e.id)),
                  }
                : rawFrame;
            store.setLiveSnapshot(frame, actors, frames, dt);

            const doUiSync = now - lastUiSyncRef.current >= 50;
            syncSignalForFrame(frame, doUiSync);
            if (doUiSync) {
              lastUiSyncRef.current = now;
              const snap = buildTelemetrySnapshot(frame, frames, actors, dt);
              store.setTelemetrySnapshot(snap);
              store.setPlayheadSec(next);
              setUiFrame(frame);
            }
          }
        }
      }
      lastRafRef.current = now;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      lastRafRef.current = null;
    };
  }, [
    playing,
    speed,
    duration,
    dt,
    governedFrames,
    stableActors,
    allowedActorIds,
    ehmiOverride,
    scenario,
    effectiveRoadGeometry,
    signalTimingMeta,
  ]);

  const handleTogglePlay = useCallback(() => {
    const store = useSimStore.getState();
    if (endHoldRemainingRef.current > 0 || completionHold) {
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      const target =
        store.loopMode === 'conflict' ? conflictWindowRef.current.loopStart : 0;
      playheadRef.current = target;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(target, true);
      store.setPlaying(true);
      return;
    }
    const next = !store.playing;
    if (!next) {
      lastUiSyncRef.current = performance.now();
      pushSnapshot(playheadRef.current, true);
    } else if (playheadRef.current >= duration - 0.05) {
      const target =
        store.loopMode === 'conflict' ? conflictWindowRef.current.loopStart : 0;
      playheadRef.current = target;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(target, true);
    }
    store.setPlaying(next);
  }, [completionHold, pushSnapshot, duration]);

  const handleStepFrame = useCallback(
    (deltaFrames: -1 | 1) => {
      endHoldRemainingRef.current = 0;
      useSimStore.getState().setPlaying(false);
      const stepSec = dt > 0 ? dt : 0.1;
      const next = Math.max(
        0,
        Math.min(
          duration,
          Math.round((playheadRef.current + deltaFrames * stepSec) * 100) / 100
        )
      );
      setCompletionHold(next >= duration - 0.01);
      playheadRef.current = next;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(next, true);
    },
    [dt, duration, pushSnapshot]
  );

  const handleReplay = useCallback(() => {
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    const store = useSimStore.getState();
    const target =
      store.loopMode === 'conflict' ? conflictWindowRef.current.loopStart : 0;
    playheadRef.current = target;
    lastUiSyncRef.current = performance.now();
    pushSnapshot(target, true);
    store.setPlaying(true);
  }, [pushSnapshot]);

  const handleCycleLoopMode = useCallback(() => {
    const prev = useSimStore.getState().loopMode;
    cycleLoopMode();
    if (prev === 'all') {
      const cw = conflictWindowRef.current;
      if (playheadRef.current < cw.loopStart || playheadRef.current > cw.loopEnd) {
        endHoldRemainingRef.current = 0;
        setCompletionHold(false);
        playheadRef.current = cw.loopStart;
        lastUiSyncRef.current = performance.now();
        pushSnapshot(cw.loopStart, true);
      }
    }
  }, [cycleLoopMode, pushSnapshot]);

  const handleScrub = useCallback(
    (nextSec: number) => {
      endHoldRemainingRef.current = 0;
      const clamped = Math.max(0, Math.min(duration, nextSec));
      setCompletionHold(clamped >= duration - 0.01);
      useSimStore.getState().setPlaying(false);
      playheadRef.current = clamped;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(clamped, true);
    },
    [duration, pushSnapshot]
  );

  // Reset current scenario's parameters & camera focus cleanly
  const handleResetScenarioParams = useCallback(() => {
    useSimStore.getState().resetScenarioParams(scenario, activeTrajectory, roadGeometry);
    const resetPolicy = useSimStore.getState().policy;
    if (resetPolicy !== policy) {
      onChangePolicy(resetPolicy);
    }
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0;
    lastUiSyncRef.current = performance.now();
    pushSnapshot(0, true);
  }, [scenario, activeTrajectory, roadGeometry, policy, onChangePolicy, pushSnapshot]);

  // Keyboard shortcuts
  useEffect(() => {
    if (commandPaletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReplay();
      } else if (e.key === '1') {
        e.preventDefault();
        onChangeCameraMode('2d');
      } else if (e.key === '2') {
        e.preventDefault();
        onChangeCameraMode('2.5d');
      } else if (e.key === '3') {
        e.preventDefault();
        onChangeCameraMode('fsd');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    commandPaletteOpen,
    handleTogglePlay,
    handleStepFrame,
    handleReplay,
    onChangeCameraMode,
  ]);

  // Parameter-matrix adjusted KPIs
  const baselineDetect = scenario?.default_params?.signal_detect_rate ?? 0.85;
  const baselineMisread = scenario?.default_params?.signal_misread_rate ?? 0.08;
  const matrixAdjusted =
    weatherOverride !== 'default' ||
    (!hasNativeWorkzoneMode && workzoneScale === 'severe_block') ||
    (!hasNativeOpponentMode && opponentMode === 'non_yielding') ||
    (!hasNativeDensityMode && parkingDensity === 'low' && thinTrafficToLow) ||
    (!hasNativeSeverityMode && capabilities.hasCrashSeverity && crashSeverity !== 'moderate');
  const isAdjusted =
    Math.abs(detectRate - baselineDetect) > 0.015 ||
    Math.abs(misreadRate - baselineMisread) > 0.015 ||
    ehmiOverride !== 'auto' ||
    matrixAdjusted;

  const displayedKpis = useMemo<PolicyKpis>(() => {
    const base = policyData?.kpis ?? {
      deadlock_rate: 0,
      mean_recovery_sec: 0,
      p95_wait_sec: 0,
      min_ttc_sec: 0,
    };
    if (!isAdjusted) return base;

    const detectDelta = baselineDetect - detectRate;
    const misreadDelta = misreadRate - baselineMisread;
    const ehmiFactor =
      ehmiOverride === 'on' ? 0.58 : ehmiOverride === 'off' ? 1.38 : 1.0;
    const weatherFactor =
      weatherOverride === 'heavy_downpour'
        ? 1.24
        : weatherOverride === 'dense_fog'
          ? 1.3
          : weatherOverride === 'clear_dry'
            ? 0.88
            : 1.0;
    const densityFactor = !hasNativeDensityMode && thinTrafficToLow ? 0.74 : 1.0;
    const opponentFactor =
      !hasNativeOpponentMode && opponentMode === 'non_yielding' ? 1.42 : 1.0;
    const workzoneFactor =
      !hasNativeWorkzoneMode && workzoneScale === 'severe_block' ? 1.32 : 1.0;
    const crashFactor =
      !hasNativeSeverityMode && capabilities.hasCrashSeverity
        ? crashSeverity === 'severe'
          ? 1.35
          : crashSeverity === 'minor'
            ? 0.78
            : 1.0
        : 1.0;

    const riskMult = Math.max(
      0.35,
      (1 + detectDelta * 0.65 + misreadDelta * 0.95) *
        ehmiFactor *
        weatherFactor *
        densityFactor *
        opponentFactor *
        workzoneFactor *
        crashFactor
    );

    return {
      deadlock_rate: Math.max(0, Math.min(99.5, base.deadlock_rate * riskMult)),
      mean_recovery_sec: Math.max(0.2, base.mean_recovery_sec * (0.65 + 0.35 * riskMult)),
      p95_wait_sec: Math.max(0.5, base.p95_wait_sec * (0.7 + 0.3 * riskMult)),
      min_ttc_sec: Math.max(0.25, base.min_ttc_sec / (0.82 + 0.18 * riskMult)),
    };
  }, [
    policyData,
    isAdjusted,
    baselineDetect,
    baselineMisread,
    detectRate,
    misreadRate,
    ehmiOverride,
    weatherOverride,
    opponentMode,
    workzoneScale,
    crashSeverity,
    hasNativeDensityMode,
    hasNativeOpponentMode,
    hasNativeWorkzoneMode,
    hasNativeSeverityMode,
    capabilities.hasCrashSeverity,
    thinTrafficToLow,
  ]);

  const currentIndex = useMemo(
    () => scenarios.findIndex((s) => s.code === code),
    [scenarios, code]
  );

  const handleStepScenario = useCallback(
    (delta: -1 | 1) => {
      if (!scenarios.length) return;
      const nextIdx = (currentIndex + delta + scenarios.length) % scenarios.length;
      onSelectScenario(scenarios[nextIdx].code);
    },
    [scenarios, currentIndex, onSelectScenario]
  );

  const egoSpeedFormatted = telemetrySnapshot
    ? formatSpeedReadout(telemetrySnapshot.ego.speedMps, telemetrySnapshot.ego.speedKmh)
    : formatSpeedReadout(0, 0);

  const hoveredLiveInfo = useMemo(() => {
    if (!hoveredEntity) return null;
    const isEgo = hoveredEntity.id === 'EGO';
    const liveEnt = uiFrame?.entities.find((e) => e.id === hoveredEntity.id) ?? null;

    if (isEgo && telemetrySnapshot) {
      const liveState: EntityMotionState = liveEnt?.state ?? hoveredEntity.state;
      return {
        isEgo: true,
        speedText: formatSpeedReadout(
          telemetrySnapshot.ego.speedMps,
          telemetrySnapshot.ego.speedKmh
        ),
        state: liveState,
        ehmi: telemetrySnapshot.ego.ehmiActive,
      };
    }

    const snapActor = telemetrySnapshot?.actorsById[hoveredEntity.id];
    const speedText = snapActor
      ? formatSpeedReadout(snapActor.speedMps, snapActor.speedKmh)
      : formatSpeedReadout(hoveredEntity.speed, hoveredEntity.speed * 3.6);
    const liveState: EntityMotionState =
      liveEnt?.state ??
      (snapActor?.statusKey as EntityMotionState | undefined) ??
      hoveredEntity.state;
    const liveEhmi = liveEnt ? liveEnt.ehmi : hoveredEntity.ehmi;

    return {
      isEgo,
      speedText,
      state: liveState,
      ehmi: liveEhmi,
    };
  }, [hoveredEntity, telemetrySnapshot, uiFrame]);

  const hasDeadlock = (uiFrame?.wait_edges?.length ?? 0) > 0;
  const egoEhmiActive = Boolean(telemetrySnapshot?.ego.ehmiActive);
  const resolvedEndState: EndState =
    policyData?.end_state ??
    scenario?.end_state ??
    (hasDeadlock ? 'deadlock_timeout' : 'cleared');
  const finalMinClearanceM = useMemo(() => {
    if (!telemetrySnapshot) return null;
    const minVal = Math.min(
      telemetrySnapshot.minVehicleClearanceM,
      telemetrySnapshot.minVruClearanceM
    );
    return Number.isFinite(minVal) && minVal < 90 ? minVal : null;
  }, [telemetrySnapshot]);

  const milestoneTicks = useMemo(() => {
    const ms = policyData?.timeline_milestones ?? scenario?.timeline_milestones;
    if (!ms || duration <= 0) return [];
    const items: Array<{
      kind: 'conflict' | 'yield' | 'special' | 'cleared' | 'exit_fade';
      t: number;
      pct: number;
      label: string;
      color: string;
    }> = [];
    const pushTick = (
      kind: 'conflict' | 'yield' | 'special' | 'cleared' | 'exit_fade',
      tVal: number | null | undefined,
      label: string,
      color: string
    ) => {
      if (typeof tVal !== 'number' || !Number.isFinite(tVal)) return;
      if (tVal < 0 || tVal > duration) return;
      items.push({
        kind,
        t: tVal,
        pct: Math.max(0.5, Math.min(99.5, (tVal / duration) * 100)),
        label,
        color,
      });
    };
    pushTick('conflict', ms.conflict_start_s, t('milestoneConflict'), 'var(--color-text-primary)');
    pushTick('yield', ms.yield_trigger_s, t('milestoneYield'), 'var(--status-warn)');
    if (typeof ms.special_event_s === 'number') {
      const spLabel = ms.special_event_key
        ? formatTwFeatureTag(locale, ms.special_event_key)
        : t('milestoneSpecial');
      pushTick('special', ms.special_event_s, spLabel, 'var(--status-danger)');
    }
    pushTick('cleared', ms.cleared_s, t('milestoneCleared'), 'var(--status-safe)');
    pushTick('exit_fade', ms.exit_fade_start_s, t('milestoneExitFade'), 'var(--color-gold)');
    return items;
  }, [policyData?.timeline_milestones, scenario?.timeline_milestones, duration, t, locale]);

  const twFeatureTags = useMemo(() => {
    const raw =
      scenario?.tw_feature_tags && scenario.tw_feature_tags.length > 0
        ? scenario.tw_feature_tags
        : [
            ...(scenario?.tw_markings ?? []),
            ...(scenario?.tw_signals ?? []),
            ...(scenario?.tw_hazards ?? []),
          ];
    const seenKeys = new Set<string>();
    const seenLabels = new Set<string>();
    const out: Array<{ key: string; label: string }> = [];
    for (const tag of raw) {
      const norm = tag.trim().toLowerCase();
      if (!norm || seenKeys.has(norm)) continue;
      seenKeys.add(norm);
      const label = formatTwFeatureTag(locale, norm);
      if (seenLabels.has(label)) continue;
      seenLabels.add(label);
      out.push({ key: norm, label });
      if (out.length >= 4) break;
    }
    return out;
  }, [scenario, locale]);

  const scenarioTitle = scenario
    ? pickText(locale, scenario.name_en, scenario.name, code)
    : code;
  const climate = effectiveClimate;
  const weatherText = climate
    ? `${WEATHER_LABELS[locale][climate.weather]} · ${TIME_OF_DAY_LABELS[locale][climate.time_of_day]}`
    : null;
  const clearWidthM =
    roadGeometry?.road_width_spec?.clear_width_m ??
    scenario?.road_width_spec?.clear_width_m ??
    roadGeometry?.metadata?.clear_width_m ??
    scenario?.road_blueprint?.clear_width_m ??
    scenario?.road_spec?.clear_width_m;
  const activePolicyShort = POLICY_LABELS[locale][policy].short;

  // Scenario capability mutators (restart episode cleanly from 0.0s so trajectory variant change is immediately observable)
  const handleSelectOpponentMode = useCallback(
    (nextMode: OpponentMode) => {
      setOpponentMode(nextMode);
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      playheadRef.current = 0;
      setPlayheadSec(0);
    },
    [setOpponentMode, setPlayheadSec]
  );

  const handleSelectParkingDensity = useCallback(
    (nextMode: ParkingDensityMode) => {
      setParkingDensity(nextMode);
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      playheadRef.current = 0;
      setPlayheadSec(0);
    },
    [setParkingDensity, setPlayheadSec]
  );

  const handleSelectCrashSeverity = useCallback(
    (nextMode: CrashSeverityMode) => {
      setCrashSeverity(nextMode);
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      playheadRef.current = 0;
      setPlayheadSec(0);
    },
    [setCrashSeverity, setPlayheadSec]
  );

  const handleSelectWorkzoneScale = useCallback(
    (nextScale: WorkzoneScaleMode) => {
      setWorkzoneScale(nextScale);
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      playheadRef.current = 0;
      setPlayheadSec(0);
    },
    [setWorkzoneScale, setPlayheadSec]
  );

  const handleSelectMarketPeriod = useCallback(
    (nextPeriod: MarketPeriod) => {
      setMarketPeriod(nextPeriod);
    },
    [setMarketPeriod]
  );

  const handleAskAiAboutScenario = useCallback(() => {
    const prompt = isEn
      ? `Analyze scenario ${code} (${scenarioTitle}) under ${POLICY_LABELS.en[policy].full} policy: what are the key Taiwan road risks and Level 2 TAD takeover boundaries?`
      : `請解析 ${code}（${scenarioTitle}）在「${POLICY_LABELS['zh-TW'][policy].full}」策略下的台灣路況風險重點，以及 Level 2 輔助駕駛需要留意哪些接手邊界？`;
    onAskAi(prompt);
  }, [isEn, code, scenarioTitle, policy, onAskAi]);

  const handleScrubberPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const sec = Math.round(ratio * duration * 10) / 10;

      let label = '';
      let bestDist = 0.85;
      for (const tick of milestoneTicks) {
        const d = Math.abs(tick.t - sec);
        if (d < bestDist) {
          bestDist = d;
          label = tick.label;
        }
      }
      if (!label && policyData?.events?.length) {
        let bestEvDist = 1.05;
        for (const ev of policyData.events) {
          const d = Math.abs(ev.t - sec);
          if (d < bestEvDist) {
            bestEvDist = d;
            label = `${ev.actor_id} · ${formatEventKind(locale, ev.kind)}`;
          }
        }
      }
      if (!label) {
        label =
          sec >= conflictWindow.start && sec <= conflictWindow.end
            ? t('dockHoverConflict')
            : t('dockHoverClear');
      }
      setTimelineHover({ sec, pct: ratio * 100, label });
    },
    [duration, milestoneTicks, policyData, locale, conflictWindow, t]
  );

  // Edge-Flipping Floating Tooltip positioning inside stage-canvas-wrap (16px safe padding)
  const tooltipPosStyle = useMemo<CSSProperties>(() => {
    const wrap = canvasWrapRef.current;
    if (!tooltipAnchor || !wrap) {
      return { top: '16px', right: '16px' };
    }
    const rect = wrap.getBoundingClientRect();
    const tipW = tooltipRef.current?.offsetWidth || 228;
    const tipH = tooltipRef.current?.offsetHeight || 118;
    const relX = tooltipAnchor.x - rect.left;
    const relY = tooltipAnchor.y - rect.top;

    let left =
      tooltipAnchor.x + tipW + 16 > rect.right ? relX - tipW - 16 : relX + 16;
    left = Math.max(16, Math.min(Math.max(16, rect.width - tipW - 16), left));

    let top =
      relY + tipH + 16 > rect.height - 16 ? relY - tipH - 16 : relY + 16;
    top = Math.max(16, Math.min(Math.max(16, rect.height - tipH - 16), top));

    return { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
  }, [tooltipAnchor, hoveredEntity]);

  const handleCloseLayers = useCallback(() => setLayersOpen(false), []);

  return (
    <section
      id="stage"
      data-testid="stage-section"
      data-scenario-code={code}
      data-camera-mode={cameraMode}
      className="tad-marble-canvas w-full max-w-[100vw] min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden overflow-x-hidden flex flex-col"
    >
      {/* 1. Unified Scenario Header Bar */}
      <ScenarioHeaderBar
        theme={theme}
        scenario={scenario}
        scenarios={scenarios}
        code={code}
        scenarioTitle={scenarioTitle}
        sidebarOpen={sidebarOpen}
        aiHighlighted={aiHighlightTargets.includes('title')}
        onBackHome={onBackHome}
        onStepScenario={handleStepScenario}
        onSelectScenario={onSelectScenario}
        onOpenCommandPalette={onOpenCommandPalette}
        onOpenShare={() => setShareOpen(true)}
        onToggleTheme={onToggleTheme}
        onToggleSidebar={toggleSidebar}
      />

      {/* Friendly Invalid Scenario Code Redirect Notice */}
      {invalidRequestedCode && (
        <div
          data-testid="invalid-scenario-notice"
          className="surface-matte-stone border-x-0 border-t-0 border-b border-[var(--color-border)] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] shrink-0"
        >
          <span className="text-[var(--color-text-secondary)]">
            {isEn ? (
              <>
                Scenario code <strong className="font-mono-tech text-[var(--status-warn)]">{invalidRequestedCode}</strong> was not found. Redirected safely to <strong className="font-mono-tech text-[var(--color-text-primary)]">S01</strong>.
              </>
            ) : (
              <>
                找不到情境代碼「<strong className="font-mono-tech text-[var(--status-warn)]">{invalidRequestedCode}</strong>」，已為您安全切換至 <strong className="font-mono-tech text-[var(--color-text-primary)]">S01</strong>。
              </>
            )}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackHome}
              className="text-[11.5px] font-medium text-[var(--color-brand-orange)] hover:underline cursor-pointer"
            >
              {isEn ? 'Back to Home' : '返回平台首頁'}
            </button>
            {onDismissInvalidCode && (
              <button
                type="button"
                onClick={onDismissInvalidCode}
                aria-label={isEn ? 'Dismiss notice' : '關閉提示'}
                className="text-[11.5px] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Responsive Workspace Body: Viewport (minmax(0,1fr)) + Control Panel (clamp(310px,24vw,368px)) */}
      <div
        data-testid="workspace-body"
        className={`flex-1 min-h-0 grid grid-cols-1 ${
          sidebarOpen
            ? 'lg:grid-cols-[minmax(0,1fr)_clamp(310px,24vw,368px)]'
            : 'lg:grid-cols-1'
        }`}
      >
        {/* 2A. ScenarioViewport: 3D SceneCanvas + Compact Top-Left HUD + Unified BottomTimelineBar */}
        <div
          data-testid="scenario-viewport"
          className="relative min-w-0 min-h-[54dvh] lg:min-h-0 lg:h-full flex flex-col overflow-hidden"
        >
          {/* 3D WebGL Metric Canvas */}
          <div
            ref={canvasWrapRef}
            data-testid="stage-canvas-wrap"
            data-canvas-theme={theme}
            data-lenis-prevent
            onPointerMove={handleCanvasPointerMove}
            style={{ backgroundColor: theme === 'dark' ? '#292E33' : '#D8D3C9' }}
            className="relative flex-1 min-h-[46dvh] lg:min-h-0 min-w-0 overflow-hidden"
          >
            <MemoSceneCanvas
              theme={theme}
              cameraMode={cameraMode}
              overlays={overlays}
              scenario={scenario}
              roadGeometry={effectiveRoadGeometry}
              actors={stableActors}
              frame={initialCanvasFrame}
              dimensions={dimensions}
              climate={effectiveClimate}
              sceneVariantKey={sceneVariantKey}
              onHoverEntity={handleHoverEntity}
              onRegisterCapture={handleRegisterCapture}
            />

            {/* Top-Left Compact Safe-Area HUD (Status / Weather / Signal / Clear Width — never blocks center lane) */}
            <div className="pointer-events-none absolute top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-1.5 font-mono-tech text-[11px] max-w-[min(340px,calc(100%-24px))]">
              <div className="px-2.5 py-1 rounded-[9px] tad-glass text-[var(--color-text-primary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full">
                <span className="font-semibold tabular-nums text-[var(--color-brand-orange)]">
                  {code}
                </span>
                <span className="opacity-35">|</span>
                <span>{cameraMode === 'fsd' ? '3D' : cameraMode.toUpperCase()}</span>
                <span className="opacity-35">|</span>
                <span className="text-[var(--color-text-secondary)]">{activePolicyShort}</span>
                {typeof clearWidthM === 'number' && (
                  <>
                    <span className="opacity-35">|</span>
                    <span className="tabular-nums text-[var(--color-text-secondary)]">
                      {clearWidthM.toFixed(2)}m
                    </span>
                  </>
                )}
              </div>

              {weatherText && (
                <div className="px-2.5 py-1 rounded-[9px] tad-glass text-[var(--color-text-secondary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full text-[10.5px]">
                  <span className="shrink-0">{t('railWeatherLabel')}</span>
                  <span className="opacity-35">|</span>
                  <span className="text-[var(--color-text-primary)]">{weatherText}</span>
                </div>
              )}

              {hudSignalPhase?.active && (
                <div
                  data-testid="hud-signal-phase"
                  data-primary-aspect={hudSignalPhase.primary}
                  data-cross-aspect={hudSignalPhase.cross}
                  className="px-2.5 py-1 rounded-[9px] tad-glass text-[var(--color-text-primary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full text-[10.5px]"
                >
                  {hudSignalPhase.isAllRed ? (
                    <span
                      className="inline-flex items-center gap-1.5 font-semibold"
                      style={{ color: 'var(--status-danger)' }}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: 'var(--status-danger)' }}
                      />
                      <span>{t('hudSignalAllRed')}</span>
                    </span>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor:
                              hudSignalPhase.primary === 'GREEN'
                                ? 'var(--status-safe)'
                                : hudSignalPhase.primary === 'YELLOW'
                                  ? 'var(--status-warn)'
                                  : 'var(--status-danger)',
                          }}
                        />
                        <span className="text-[var(--color-text-secondary)]">
                          {t('hudSignalPrimary')}
                        </span>
                        <span className="font-semibold">
                          {hudSignalPhase.primary === 'GREEN'
                            ? t('hudSignalGreen')
                            : hudSignalPhase.primary === 'YELLOW'
                              ? t('hudSignalYellow')
                              : t('hudSignalRed')}
                        </span>
                      </span>
                      <span className="opacity-35">|</span>
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor:
                              hudSignalPhase.cross === 'GREEN'
                                ? 'var(--status-safe)'
                                : hudSignalPhase.cross === 'YELLOW'
                                  ? 'var(--status-warn)'
                                  : 'var(--status-danger)',
                          }}
                        />
                        <span className="text-[var(--color-text-secondary)]">
                          {t('hudSignalCross')}
                        </span>
                        <span className="font-semibold">
                          {hudSignalPhase.cross === 'GREEN'
                            ? t('hudSignalGreen')
                            : hudSignalPhase.cross === 'YELLOW'
                              ? t('hudSignalYellow')
                              : t('hudSignalRed')}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              )}

              {hasDeadlock && (
                <div
                  className="px-2.5 py-1 rounded-[9px] tad-glass w-fit"
                  style={{ color: 'var(--status-danger)' }}
                >
                  {t('hudDeadlockPrefix')}
                  {uiFrame?.wait_edges.length}
                  {t('hudDeadlockSuffix')}
                </div>
              )}

              {egoEhmiActive && (
                <div
                  className="px-2.5 py-1 rounded-[9px] tad-glass w-fit"
                  style={{ color: 'var(--status-warn)' }}
                >
                  {t('hudEhmiActive')}
                </div>
              )}
            </div>

            {/* Canvas Legend Panel */}
            <AnimatePresence>
              {legendOpen && !hoveredEntity && (
                <motion.div
                  key="canvas-legend-panel"
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={MOTION_SPRING}
                  data-testid="canvas-legend-panel"
                  className="absolute top-3 right-3 sm:top-4 sm:right-4 z-10 w-[212px] rounded-[10px] tad-glass px-3 py-2.5 space-y-1.5 font-mono-tech text-[10px]"
                >
                  <div className="text-[9.5px] tracking-[0.14em] text-[var(--color-gold)] uppercase pb-1 border-b border-[var(--color-border-subtle)]">
                    {t('legendTitle')}
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-primary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[var(--color-border-strong)] bg-[#EDF1F6]" />
                    <span>{t('legendHero')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[var(--color-border)] bg-[#8E97A6]" />
                    <span>{t('legendFleet')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[#8E4A4D]/70 bg-[#8E4A4D]/35" />
                    <span>{t('legendBlindSpots')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                    <span
                      className="w-3 h-[2.5px] shrink-0 rounded-full"
                      style={{ backgroundColor: theme === 'dark' ? '#64A4D8' : '#3A78B4' }}
                    />
                    <span>{t('legendPathProceed')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                    <span className="w-3 h-[2.5px] shrink-0 rounded-full bg-[var(--status-warn)]" />
                    <span>{t('legendPathYield')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
                    <span className="w-3 h-[2.5px] shrink-0 rounded-full bg-[var(--status-danger)]" />
                    <span>{t('legendPathHold')}</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Edge-Flipping Floating Hover Tooltip */}
            {hoveredEntity && hoveredLiveInfo && (
              <div
                ref={tooltipRef}
                data-testid="entity-hover-tooltip"
                style={tooltipPosStyle}
                className="pointer-events-none absolute z-30 w-[228px] max-w-[calc(100%-32px)] rounded-[10px] tad-glass px-3.5 py-2.5 font-mono-tech text-[11px]"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--color-border-subtle)]">
                  <span className="text-[var(--color-text-primary)] font-medium break-words">
                    {pickText(locale, hoveredEntity.label_en, hoveredEntity.label, hoveredEntity.id)}
                  </span>
                  <span className="text-[10px] uppercase text-[var(--color-text-muted)] shrink-0">
                    {ENTITY_TYPE_LABELS[locale][hoveredEntity.type] ?? hoveredEntity.type}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--color-text-secondary)] shrink-0">
                      {t('hoverSpeed')}
                    </span>
                    <span
                      data-testid={
                        hoveredLiveInfo.isEgo ? 'hover-ego-speed' : 'hover-entity-speed'
                      }
                      className="text-[var(--color-text-primary)] tabular-nums text-right"
                    >
                      {hoveredLiveInfo.speedText}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--color-text-secondary)]">{t('hoverState')}</span>
                    <span
                      style={{
                        color:
                          hoveredLiveInfo.state === 'deadlock'
                            ? 'var(--status-danger)'
                            : hoveredLiveInfo.state === 'yielding'
                              ? 'var(--status-warn)'
                              : 'var(--color-text-primary)',
                      }}
                    >
                      {MOTION_STATE_LABELS[locale][hoveredLiveInfo.state] ?? hoveredLiveInfo.state}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--color-text-secondary)]">{t('hoverEhmi')}</span>
                    <span
                      style={{
                        color: hoveredLiveInfo.ehmi
                          ? 'var(--status-warn)'
                          : 'var(--color-text-muted)',
                      }}
                    >
                      {hoveredLiveInfo.ehmi ? t('hoverEhmiOn') : t('hoverEhmiOff')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Loading / Error Overlay */}
            {(loading || loadError) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[var(--color-bg)]/40">
                <div className="px-4 py-2 rounded-[10px] tad-glass font-mono-tech text-[11px] text-[var(--color-text-secondary)]">
                  {loadError
                    ? `${t('trajectoryErrorPrefix')}${code}${t('trajectoryErrorMid')}${loadError}${t('trajectoryErrorSuffix')}`
                    : `${t('loadingTrajectoryPrefix')}${code}${t('loadingTrajectorySuffix')}`}
                </div>
              </div>
            )}
          </div>

          {/* Unified Bottom Timeline Bar */}
          <BottomTimelineBar
            playing={playing}
            completionHold={completionHold}
            resolvedEndState={resolvedEndState}
            finalMinClearanceM={finalMinClearanceM}
            playheadSec={playheadSec}
            duration={duration}
            speed={speed}
            autoSlowMo={autoSlowMo}
            inConflictNow={inConflictNow}
            loopMode={loopMode}
            cameraMode={cameraMode}
            overlays={overlays}
            qualityMode={qualityMode}
            resolvedQuality={resolvedQuality}
            legendOpen={legendOpen}
            layersOpen={layersOpen}
            sidebarOpen={sidebarOpen}
            conflictWindow={{
              startPct: conflictWindow.startPct,
              endPct: conflictWindow.endPct,
            }}
            milestoneTicks={milestoneTicks}
            timelineHover={timelineHover}
            aiHighlighted={aiHighlightTargets.includes('dock')}
            onTogglePlay={handleTogglePlay}
            onStepFrame={handleStepFrame}
            onReplay={handleReplay}
            onCycleLoopMode={handleCycleLoopMode}
            onScrub={handleScrub}
            onScrubberPointerMove={handleScrubberPointerMove}
            onScrubberPointerLeave={() => setTimelineHover(null)}
            onChangeSpeed={setSpeed}
            onToggleAutoSlowMo={toggleAutoSlowMo}
            onChangeCameraMode={onChangeCameraMode}
            onToggleLayersOpen={() => setLayersOpen((o) => !o)}
            onCloseLayers={handleCloseLayers}
            onToggleOverlay={onToggleOverlay}
            onCycleQualityMode={cycleQualityMode}
            onToggleLegend={() => setLegendOpen((o) => !o)}
          />
        </div>

        {/* 2B. Unified 6-Section Scenario Control Panel (Docked Right on lg+, Clean Below-Viewport Drawer on <1024px) */}
        {sidebarOpen && (
          <aside
            ref={railAsideRef}
            data-testid="telemetry-rail"
            data-lenis-prevent
            className="surface-matte-stone border-x-0 border-b-0 border-t lg:border-t-0 lg:border-l border-[var(--color-border)] lg:h-full lg:min-h-0 lg:overflow-y-auto overflow-x-hidden tad-scroll min-w-0 max-w-full"
          >
            <ScenarioControlPanel
              code={code}
              scenario={scenario}
              scenarioTitle={scenarioTitle}
              clearWidthM={clearWidthM}
              twFeatureTags={twFeatureTags}
              capabilities={capabilities}
              climate={climate}
              weatherOverride={weatherOverride}
              marketPeriod={marketPeriod}
              crashSeverity={crashSeverity}
              parkingDensity={parkingDensity}
              opponentMode={opponentMode}
              workzoneScale={workzoneScale}
              policy={policy}
              detectRate={detectRate}
              misreadRate={misreadRate}
              ehmiOverride={ehmiOverride}
              overlays={overlays}
              telemetrySnapshot={telemetrySnapshot}
              hudSignalPhase={hudSignalPhase}
              egoSpeedFormatted={egoSpeedFormatted}
              displayedKpis={displayedKpis}
              isAdjusted={isAdjusted}
              events={policyData?.events ?? []}
              playheadSec={playheadSec}
              aiHighlightTargets={aiHighlightTargets}
              onSelectWeatherOverride={setWeatherOverride}
              onSelectMarketPeriod={handleSelectMarketPeriod}
              onSelectCrashSeverity={handleSelectCrashSeverity}
              onSelectParkingDensity={handleSelectParkingDensity}
              onSelectOpponentMode={handleSelectOpponentMode}
              onSelectWorkzoneScale={handleSelectWorkzoneScale}
              onChangePolicy={onChangePolicy}
              onChangeDetectRate={setDetectRate}
              onChangeMisreadRate={setMisreadRate}
              onChangeEhmiOverride={setEhmiOverride}
              onToggleOverlay={onToggleOverlay}
              onScrubEvent={handleScrub}
              onResetParams={handleResetScenarioParams}
              onAskAiAboutScenario={handleAskAiAboutScenario}
            />
          </aside>
        )}
      </div>

      {/* Lightweight Scenario Share & 1080×1920 IG Story Card Modal */}
      <ScenarioShareModal
        open={shareOpen}
        theme={theme}
        code={code}
        title={scenarioTitle}
        categoryLabel={
          scenario
            ? pickText(locale, scenario.category_label_en, scenario.category_label, scenario.category)
            : ''
        }
        description={
          scenario
            ? pickText(locale, scenario.description_en, scenario.description, scenarioTitle)
            : scenarioTitle
        }
        clearWidthM={clearWidthM}
        weatherText={weatherText}
        cameraMode={cameraMode}
        playheadSec={playheadSec}
        onCaptureScene={handleCaptureScene}
        onClose={() => setShareOpen(false)}
      />
    </section>
  );
}
