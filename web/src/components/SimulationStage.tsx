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
import {
  buildGovernedPolicyFrames,
  resolveSignalPhase,
} from '../scene/signalPhaseController';
import { annotateScenarioActors } from '../scene/taiwanTrafficRules';
import {
  ENTITY_TYPE_LABELS,
  formatEndState,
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
  PlaybackSpeed,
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
  WeatherOverrideMode,
  WorkzoneScaleMode,
} from '../types/tad';

interface SimulationStageProps {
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
}

type ViewportTier = 'mobile' | 'tablet' | 'compact' | 'wide';
type BottomSheetState = 'collapsed' | 'half' | 'full';

const POLICY_IDS: PolicyId[] = [
  'fixed_priority',
  'conservative_wait',
  'cost_backoff',
  'ehmi_intent',
];

const SPEEDS: readonly PlaybackSpeed[] = [0.5, 1, 1.5, 2];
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

function getViewportTier(width: number): ViewportTier {
  if (width < 768) return 'mobile';
  if (width < 1280) return 'tablet';
  if (width < 1440) return 'compact';
  return 'wide';
}

function useViewportTier(): ViewportTier {
  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window !== 'undefined' ? getViewportTier(window.innerWidth) : 'wide'
  );

  useEffect(() => {
    const update = () => {
      const next = getViewportTier(window.innerWidth);
      setTier((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update, { passive: true });
    return () => window.removeEventListener('resize', update);
  }, []);

  return tier;
}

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
 * Consumed identically by both the Hover Tooltip and the Telemetry Rail/Bottom Sheet
 * so speed/state readouts always have delta === 0.00.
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

  // Estimate longitudinal acceleration from adjacent policy frame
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

const SHEET_HEIGHTS: Record<BottomSheetState, string> = {
  collapsed: '72px',
  half: '45vh',
  full: '82vh',
};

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
}: SimulationStageProps) {
  const { t, locale } = useT();
  const tier = useViewportTier();

  const telemetrySnapshot = useSimStore((s) => s.telemetrySnapshot);
  const hudSignalPhase = useSimStore((s) => s.hudSignalPhase);
  const qualityMode = useSimStore((s) => s.qualityMode);
  const resolvedQuality = useSimStore((s) => s.resolvedQuality);
  const cycleQualityMode = useSimStore((s) => s.cycleQualityMode);
  const autoSlowMo = useSimStore((s) => s.autoSlowMo);
  const toggleAutoSlowMo = useSimStore((s) => s.toggleAutoSlowMo);
  const loopMode = useSimStore((s) => s.loopMode);
  const cycleLoopMode = useSimStore((s) => s.cycleLoopMode);

  const [trajectory, setTrajectory] = useState<ScenarioTrajectoryFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [playheadSec, setPlayheadSec] = useState(2.8);
  const [uiFrame, setUiFrame] = useState<SimFrame | null>(null);
  const [completionHold, setCompletionHold] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(false);
  const [sheetState, setSheetState] = useState<BottomSheetState>('collapsed');
  const [hoveredEntity, setHoveredEntity] = useState<HoveredEntity | null>(null);
  const [tooltipAnchor, setTooltipAnchor] = useState<{ x: number; y: number } | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [timelineHover, setTimelineHover] = useState<{
    sec: number;
    pct: number;
    label: string;
  } | null>(null);

  // Interactive telemetry signal controls
  const [detectRate, setDetectRate] = useState(0.85);
  const [misreadRate, setMisreadRate] = useState(0.08);
  const [ehmiOverride, setEhmiOverride] = useState<EhmiOverrideMode>('auto');
  const [opponentMode, setOpponentMode] = useState<OpponentMode>('yielding');
  const [marketPeriod, setMarketPeriod] = useState<MarketPeriod>('morning');
  const [parkingDensity, setParkingDensity] = useState<ParkingDensityMode>('low');
  const [crashSeverity, setCrashSeverity] = useState<CrashSeverityMode>('moderate');
  const [weatherOverride, setWeatherOverride] = useState<WeatherOverrideMode>('default');
  const [workzoneScale, setWorkzoneScale] = useState<WorkzoneScaleMode>('single_side');
  const [activeSlider, setActiveSlider] = useState<'detect' | 'misread' | null>(null);
  const [aiHighlightTargets, setAiHighlightTargets] = useState<string[]>([]);
  const aiHighlightTimerRef = useRef<number | null>(null);
  const pendingPreset = useSimStore((s) => s.pendingPreset);

  const triggerAiHighlight = useCallback((targets: string[]) => {
    if (targets.length === 0) return;
    if (aiHighlightTimerRef.current !== null) {
      window.clearTimeout(aiHighlightTimerRef.current);
      aiHighlightTimerRef.current = null;
    }
    setAiHighlightTargets(targets);
    // Start the 640ms clear countdown after the updated scenario/controls paint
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
  const clearPendingPreset = useSimStore((s) => s.clearPendingPreset);

  const code = scenario?.code ?? 'S31';
  const playheadRef = useRef<number>(2.8);
  const lastUiSyncRef = useRef<number>(0);
  const endHoldRemainingRef = useRef<number>(0);
  const sheetDragStartYRef = useRef<number | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const layersMenuRef = useRef<HTMLDivElement | null>(null);
  const pointerClientRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredEntityRef = useRef<HoveredEntity | null>(null);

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

  // Close Layers popover on outside click or Escape key
  useEffect(() => {
    if (!layersOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        layersMenuRef.current &&
        !layersMenuRef.current.contains(e.target as Node)
      ) {
        setLayersOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLayersOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [layersOpen]);

  const effectiveClimate = useMemo<ClimateProfile | null>(() => {
    const base = scenario?.climate_profile ?? null;
    if (!base) return null;
    let next: ClimateProfile = { ...base };
    if (
      (code === 'S31' || code === 'S32' || code === 'S37' || Boolean(scenario?.market_periods?.length)) &&
      marketPeriod === 'night'
    ) {
      next = { ...next, time_of_day: 'night_urban' };
    } else if (
      (code === 'S31' || code === 'S32' || code === 'S37') &&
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
  }, [scenario, code, marketPeriod, weatherOverride]);

  // Push scenario climate (including market period & weather overrides) to shared simStore
  useEffect(() => {
    useSimStore.getState().setActiveClimate(effectiveClimate);
  }, [effectiveClimate]);

  // Keep signal controls synchronized with useSimStore
  useEffect(() => {
    const store = useSimStore.getState();
    store.setDetectRate(detectRate);
    store.setMisreadRate(misreadRate);
    store.setEhmiOverride(ehmiOverride);
  }, [detectRate, misreadRate, ehmiOverride]);

  // Reset signal sliders & scenario-specific toggles when scenario changes (honoring atomic AI deep-link preset!)
  useEffect(() => {
    const dp = scenario?.default_params;
    const preset = useSimStore.getState().pendingPreset;
    const matchPreset = preset && preset.code === code ? preset : null;

    setDetectRate(
      matchPreset?.detectRate ??
        (typeof dp?.signal_detect_rate === 'number' ? dp.signal_detect_rate : 0.85)
    );
    setMisreadRate(
      matchPreset?.misreadRate ??
        (typeof dp?.signal_misread_rate === 'number' ? dp.signal_misread_rate : 0.08)
    );
    setEhmiOverride(matchPreset?.ehmiOverride ?? 'auto');
    setOpponentMode(matchPreset?.opponentMode ?? scenario?.opponent_mode ?? 'yielding');
    setMarketPeriod(matchPreset?.marketPeriod ?? 'morning');
    setParkingDensity(
      matchPreset?.parkingDensity ??
        scenario?.default_density ??
        (code === 'S39' ? 'low' : 'high')
    );
    setCrashSeverity(matchPreset?.crashSeverity ?? scenario?.default_crash_severity ?? 'moderate');
    setWeatherOverride(matchPreset?.weatherOverride ?? 'default');
    setWorkzoneScale(matchPreset?.workzoneScale ?? scenario?.default_workzone_scale ?? 'single_side');
    if (matchPreset?.pauseForFrameStep) {
      setPlaying(false);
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
    handleHoverEntity(null);
  }, [code, scenario, handleHoverEntity, clearPendingPreset, triggerAiHighlight]);

  // Apply AI deep-link preset when targeting the already-active scenario
  useEffect(() => {
    if (!pendingPreset || pendingPreset.code !== code) return;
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
    if (pendingPreset.detectRate !== undefined) setDetectRate(pendingPreset.detectRate);
    if (pendingPreset.misreadRate !== undefined) setMisreadRate(pendingPreset.misreadRate);
    if (pendingPreset.ehmiOverride) setEhmiOverride(pendingPreset.ehmiOverride);
    if (pendingPreset.opponentMode) setOpponentMode(pendingPreset.opponentMode);
    if (pendingPreset.marketPeriod) setMarketPeriod(pendingPreset.marketPeriod);
    if (pendingPreset.parkingDensity) setParkingDensity(pendingPreset.parkingDensity);
    if (pendingPreset.crashSeverity) setCrashSeverity(pendingPreset.crashSeverity);
    if (pendingPreset.weatherOverride) setWeatherOverride(pendingPreset.weatherOverride);
    if (pendingPreset.workzoneScale) setWorkzoneScale(pendingPreset.workzoneScale);
    if (pendingPreset.pauseForFrameStep) setPlaying(false);
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0.0;
    setPlayheadSec(0.0);
    triggerAiHighlight(targets);
    clearPendingPreset();
  }, [pendingPreset, code, clearPendingPreset, triggerAiHighlight]);

  // Fetch trajectories/{code}.json on demand with in-memory cache
  useEffect(() => {
    let cancelled = false;
    const cached = trajectoryCache.get(code);
    if (cached) {
      const startSec = Math.min(3.2, cached.duration * 0.35);
      playheadRef.current = startSec;
      setTrajectory(cached);
      setLoading(false);
      setLoadError(null);
      setPlayheadSec(startSec);
      useSimStore.getState().setDuration(cached.duration);
      return;
    }

    setLoading(true);
    setLoadError(null);

    fetch(`${TRAJECTORY_BASE}${code}.json`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json() as Promise<ScenarioTrajectoryFile>;
      })
      .then((data) => {
        if (cancelled) return;
        trajectoryCache.set(code, data);
        const startSec = Math.min(3.2, data.duration * 0.35);
        playheadRef.current = startSec;
        setTrajectory(data);
        setPlayheadSec(startSec);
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

  const effectiveRoadGeometry = useMemo<RoadGeometry | null>(() => {
    if (!roadGeometry) return null;
    let next: RoadGeometry = roadGeometry;

    // 1. Pre-baked density props (e.g., S39 surface parking lot 25% vs 75% bays)
    if (roadGeometry.density_props?.[parkingDensity]) {
      next = {
        ...next,
        static_props: roadGeometry.density_props[parkingDensity],
      };
    } else if (
      code === 'S31' &&
      parkingDensity === 'low' &&
      roadGeometry.static_props?.length
    ) {
      // Off-peak wet market thinning: show ~45% fewer stalls/umbrellas so 3D street clearly opens up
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

    // 2. Pre-baked 3-level crash severity variants (S25 & S34)
    if (roadGeometry.severity_variants?.[crashSeverity]) {
      const sv = roadGeometry.severity_variants[crashSeverity];
      next = {
        ...next,
        static_props: sv.static_props,
        forbidden_zones: sv.forbidden_zones,
      };
    }

    // 3. Pre-baked workzone scale variants (S24 & S36) or safe curbside warning cones on obstacle scenarios
    if (roadGeometry.workzone_variants?.[workzoneScale]) {
      const wv = roadGeometry.workzone_variants[workzoneScale];
      next = {
        ...next,
        static_props: wv.static_props,
        forbidden_zones: wv.forbidden_zones,
      };
    } else if (
      workzoneScale === 'severe_block' &&
      ['S26', 'S27', 'S28', 'S32', 'S38'].includes(code)
    ) {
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
  }, [roadGeometry, code, parkingDensity, crashSeverity, workzoneScale]);

  const activeVariant = useMemo(() => {
    if (trajectory?.severity_modes?.[crashSeverity]) {
      return trajectory.severity_modes[crashSeverity];
    }
    if (trajectory?.workzone_modes?.[workzoneScale]) {
      return trajectory.workzone_modes[workzoneScale];
    }
    if (trajectory?.density_modes?.[parkingDensity]) {
      return trajectory.density_modes[parkingDensity];
    }
    return null;
  }, [trajectory, parkingDensity, crashSeverity, workzoneScale]);

  const hasNativeDensityMode = Boolean(trajectory?.density_modes?.[parkingDensity]);
  const hasNativeSeverityMode = Boolean(trajectory?.severity_modes?.[crashSeverity]);
  const hasNativeWorkzoneMode = Boolean(trajectory?.workzone_modes?.[workzoneScale]);
  const hasNativeOpponentMode = Boolean(trajectory?.opponent_modes?.[opponentMode]);

  const activePoliciesMap =
    activeVariant?.policies ??
    trajectory?.opponent_modes?.[opponentMode] ??
    trajectory?.policies;
  const policyData = activePoliciesMap?.[policy] ?? null;
  const duration = policyData?.duration ?? trajectory?.duration ?? 18.0;
  const dt = trajectory?.dt ?? 0.1;

  // Deterministic variant key for clean 3D actor/prop/path reset with ZERO ghost opacity caches
  const sceneVariantKey = `${code}|${crashSeverity}|${parkingDensity}|${opponentMode}|${workzoneScale}|${marketPeriod}|${weatherOverride}`;

  // Derived conflict window for Auto Slow-Mo (0.5x) & Conflict-Only Loop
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
    const startPct =
      duration > 0 ? Math.max(0, Math.min(100, (start / duration) * 100)) : 0;
    const endPct =
      duration > 0 ? Math.max(startPct, Math.min(100, (end / duration) * 100)) : 0;
    return { start, end, loopStart, loopEnd, startPct, endPct };
  }, [policyData?.timeline_milestones, scenario?.timeline_milestones, duration]);

  const conflictWindowRef = useRef(conflictWindow);
  conflictWindowRef.current = conflictWindow;

  const inConflictNow =
    playheadSec >= conflictWindow.start && playheadSec <= conflictWindow.end;

  // Keep simStore duration & speed synced when policy horizon or speed changes
  useEffect(() => {
    useSimStore.getState().setDuration(duration);
  }, [duration]);

  useEffect(() => {
    useSimStore.getState().setSpeed(speed);
  }, [speed]);
  const rawActors = useMemo(
    () => activeVariant?.actors ?? trajectory?.actors ?? EMPTY_ACTORS,
    [activeVariant, trajectory]
  );

  // For density-toggle scenarios without pre-baked density_modes (e.g. S14/S15/S19/S21/S31/S33/S35),
  // switching to 'low' (off-peak) visibly thins non-essential background traffic in 3D while preserving EGO & key partners.
  const thinTrafficToLow =
    !hasNativeDensityMode &&
    parkingDensity === 'low' &&
    ['S14', 'S15', 'S19', 'S21', 'S31', 'S33', 'S35'].includes(code);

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
            // Keep ~40% of background traffic so off-peak vs peak density change is immediately visible in 3D
            return nonEssentialIdx === 1 || nonEssentialIdx % 3 === 0;
          });
        })();
    return annotateScenarioActors(code, filtered, opponentMode);
  }, [rawActors, thinTrafficToLow, code, opponentMode]);

  const allowedActorIds = useMemo(
    () => (thinTrafficToLow ? new Set(stableActors.map((a) => a.id)) : null),
    [thinTrafficToLow, stableActors]
  );

  // Deterministic runtime Traffic Signal Stop-Line, VRU Crosswalk Yield, Left-Turn Yield,
  // Same-Lane Following & OBB Anti-Clipping Governor (Stage 1 + Stage 2)
  // (runs once per scenario/policy load; NEVER alters frame count, timestamps, duration, or EGO timeline progress)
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

  // Immediate sync helper for pause / scrub / step / reset / policy / scenario / ehmiOverride changes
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
          ? {
              ...rawFrame,
              entities: rawFrame.entities.filter((e) => allowedActorIds.has(e.id)),
            }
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
        setPlayheadSec(sec);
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

  // Sync immediately when policy, trajectory, or ehmiOverride updates
  useEffect(() => {
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    const clamped = Math.max(0, Math.min(playheadRef.current, duration));
    playheadRef.current = clamped;
    lastUiSyncRef.current = performance.now();
    pushSnapshot(clamped, true);
  }, [pushSnapshot, duration]);

  // High-frequency rAF playback loop: pushes 60fps frames into useSimStore.getState()
  // with zero per-frame React state updates; TelemetrySnapshot + UI scrubber sync at 20Hz (50ms).
  // Supports Auto Slow-Mo (0.5x inside conflict window), 3-state Loop (all / conflict / once),
  // and 1.8s gentle completion freeze on final frame.
  const lastRafRef = useRef<number | null>(null);
  useEffect(() => {
    useSimStore.getState().setPlaying(playing);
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
              // Stop cleanly on final frame keeping completion badge visible
              setPlaying(false);
              lastRafRef.current = null;
              return;
            }
            setCompletionHold(false);
            const restartSec = currentLoop === 'conflict' ? cw.loopStart : 0;
            playheadRef.current = restartSec;
            const rawReset = interpolateFrame(frames, restartSec, dt, ehmiOverride);
            const resetFrame =
              rawReset && allowedActorIds
                ? { ...rawReset, entities: rawReset.entities.filter((e) => allowedActorIds.has(e.id)) }
                : rawReset;
            store.setLiveSnapshot(resetFrame, actors, frames, dt);
            syncSignalForFrame(resetFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(
              buildTelemetrySnapshot(resetFrame, frames, actors, dt)
            );
            setPlayheadSec(restartSec);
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
                ? { ...rawLoop, entities: rawLoop.entities.filter((e) => allowedActorIds.has(e.id)) }
                : rawLoop;
            store.setLiveSnapshot(loopFrame, actors, frames, dt);
            syncSignalForFrame(loopFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(
              buildTelemetrySnapshot(loopFrame, frames, actors, dt)
            );
            setPlayheadSec(cw.loopStart);
            setUiFrame(loopFrame);
          } else if (next >= duration) {
            playheadRef.current = duration;
            endHoldRemainingRef.current = COMPLETION_HOLD_SEC;
            const rawFinal = interpolateFrame(frames, duration, dt, ehmiOverride);
            const finalFrame =
              rawFinal && allowedActorIds
                ? { ...rawFinal, entities: rawFinal.entities.filter((e) => allowedActorIds.has(e.id)) }
                : rawFinal;
            store.setLiveSnapshot(finalFrame, actors, frames, dt);
            syncSignalForFrame(finalFrame, true);
            lastUiSyncRef.current = now;
            store.setTelemetrySnapshot(
              buildTelemetrySnapshot(finalFrame, frames, actors, dt)
            );
            setPlayheadSec(duration);
            setUiFrame(finalFrame);
            setCompletionHold(true);
          } else {
            playheadRef.current = next;
            const rawFrame = interpolateFrame(frames, next, dt, ehmiOverride);
            const frame =
              rawFrame && allowedActorIds
                ? { ...rawFrame, entities: rawFrame.entities.filter((e) => allowedActorIds.has(e.id)) }
                : rawFrame;
            store.setLiveSnapshot(frame, actors, frames, dt);

            const doUiSync = now - lastUiSyncRef.current >= 50;
            syncSignalForFrame(frame, doUiSync);
            if (doUiSync) {
              lastUiSyncRef.current = now;
              const snap = buildTelemetrySnapshot(frame, frames, actors, dt);
              store.setTelemetrySnapshot(snap);
              setPlayheadSec(next);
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
    if (endHoldRemainingRef.current > 0 || completionHold) {
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      const target =
        useSimStore.getState().loopMode === 'conflict'
          ? conflictWindowRef.current.loopStart
          : 0;
      playheadRef.current = target;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(target, true);
      setPlaying(true);
      return;
    }
    setPlaying((prev) => {
      const next = !prev;
      if (!next) {
        lastUiSyncRef.current = performance.now();
        pushSnapshot(playheadRef.current, true);
      } else if (playheadRef.current >= duration - 0.05) {
        const target =
          useSimStore.getState().loopMode === 'conflict'
            ? conflictWindowRef.current.loopStart
            : 0;
        playheadRef.current = target;
        lastUiSyncRef.current = performance.now();
        pushSnapshot(target, true);
      }
      return next;
    });
  }, [completionHold, pushSnapshot, duration]);

  const handleStepFrame = useCallback(
    (deltaFrames: -1 | 1) => {
      endHoldRemainingRef.current = 0;
      setPlaying(false);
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
    const target =
      useSimStore.getState().loopMode === 'conflict'
        ? conflictWindowRef.current.loopStart
        : 0;
    playheadRef.current = target;
    lastUiSyncRef.current = performance.now();
    pushSnapshot(target, true);
    setPlaying(true);
  }, [pushSnapshot]);

  const handleCycleLoopMode = useCallback(() => {
    const prev = useSimStore.getState().loopMode;
    cycleLoopMode();
    if (prev === 'all') {
      // Transitioning into 'conflict' loop: jump into window if outside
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
      setPlaying(false);
      playheadRef.current = clamped;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(clamped, true);
    },
    [duration, pushSnapshot]
  );

  // Keyboard shortcuts (auto-disabled when Command Palette or form inputs are active)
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

  // Compute signal & parameter-matrix adjusted KPIs transparently (only applying multipliers when scenario lacks native pre-baked trajectory variant)
  const baselineDetect = scenario?.default_params?.signal_detect_rate ?? 0.85;
  const baselineMisread = scenario?.default_params?.signal_misread_rate ?? 0.08;
  const isCrashSeverityScenario = Boolean(
    code === 'S25' ||
      code === 'S34' ||
      scenario?.crash_severities?.length ||
      trajectory?.severity_modes
  );
  const matrixAdjusted =
    weatherOverride !== 'default' ||
    (!hasNativeWorkzoneMode && workzoneScale === 'severe_block') ||
    (!hasNativeOpponentMode && opponentMode === 'non_yielding') ||
    (!hasNativeDensityMode && parkingDensity === 'low' && thinTrafficToLow) ||
    (!hasNativeSeverityMode && isCrashSeverityScenario && crashSeverity !== 'moderate');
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
    const densityFactor =
      !hasNativeDensityMode && thinTrafficToLow ? 0.74 : 1.0;
    const opponentFactor =
      !hasNativeOpponentMode && opponentMode === 'non_yielding' ? 1.42 : 1.0;
    const workzoneFactor =
      !hasNativeWorkzoneMode && workzoneScale === 'severe_block' ? 1.32 : 1.0;
    const crashFactor =
      !hasNativeSeverityMode && isCrashSeverityScenario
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
    parkingDensity,
    opponentMode,
    workzoneScale,
    crashSeverity,
    hasNativeDensityMode,
    hasNativeOpponentMode,
    hasNativeWorkzoneMode,
    hasNativeSeverityMode,
    isCrashSeverityScenario,
    thinTrafficToLow,
  ]);

  const currentIndex = useMemo(
    () => scenarios.findIndex((s) => s.code === code),
    [scenarios, code]
  );

  const handleStepScenario = (delta: number) => {
    if (!scenarios.length) return;
    const nextIdx = (currentIndex + delta + scenarios.length) % scenarios.length;
    onSelectScenario(scenarios[nextIdx].code);
  };

  // Single Source of Truth readouts from telemetrySnapshot
  const egoSpeedFormatted = telemetrySnapshot
    ? formatSpeedReadout(
        telemetrySnapshot.ego.speedMps,
        telemetrySnapshot.ego.speedKmh
      )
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
      (liveEnt?.state ??
        (snapActor?.statusKey as EntityMotionState | undefined) ??
        hoveredEntity.state);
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
    pushTick('conflict', ms.conflict_start_s, t('milestoneConflict'), 'var(--text)');
    pushTick('yield', ms.yield_trigger_s, t('milestoneYield'), 'var(--ehmi)');
    if (typeof ms.special_event_s === 'number') {
      const spLabel = ms.special_event_key
        ? formatTwFeatureTag(locale, ms.special_event_key)
        : t('milestoneSpecial');
      pushTick('special', ms.special_event_s, spLabel, 'var(--alert)');
    }
    pushTick('cleared', ms.cleared_s, t('milestoneCleared'), '#38A169');
    pushTick('exit_fade', ms.exit_fade_start_s, t('milestoneExitFade'), '#B49A6A');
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
  const hasOpponentModeToggle = Boolean(
    code === 'S40' || scenario?.opponent_modes?.length || trajectory?.opponent_modes
  );
  const hasMarketPeriodToggle = Boolean(
    code === 'S31' || scenario?.market_periods?.length
  );
  // 5-Axis Parameter Matrix applicability across matching scenario categories
  const showMarketMatrix = Boolean(
    hasMarketPeriodToggle || code === 'S32' || code === 'S37'
  );
  const hasParkingDensityToggle = Boolean(
    code === 'S39' ||
      scenario?.density_modes?.length ||
      trajectory?.density_modes ||
      ['S14', 'S15', 'S19', 'S20', 'S21', 'S31', 'S33', 'S34', 'S35'].includes(code)
  );
  const hasCrashSeverityToggle = Boolean(
    code === 'S25' ||
      code === 'S34' ||
      scenario?.crash_severities?.length ||
      trajectory?.severity_modes
  );
  const showOpponentMatrix = Boolean(
    hasOpponentModeToggle ||
      ['S05', 'S06', 'S09', 'S14', 'S15', 'S18', 'S20', 'S29', 'S36'].includes(code)
  );
  const showWorkzoneMatrix = Boolean(
    ['S24', 'S26', 'S27', 'S28', 'S32', 'S34', 'S36', 'S38'].includes(code)
  );

  const handleSelectOpponentMode = useCallback(
    (nextMode: OpponentMode) => {
      setOpponentMode(nextMode);
      endHoldRemainingRef.current = 0;
      setCompletionHold(false);
      playheadRef.current = 0.0;
      setPlayheadSec(0.0);
    },
    []
  );

  const handleSelectParkingDensity = useCallback((nextMode: ParkingDensityMode) => {
    setParkingDensity(nextMode);
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0.0;
    setPlayheadSec(0.0);
  }, []);

  const handleSelectCrashSeverity = useCallback((nextMode: CrashSeverityMode) => {
    setCrashSeverity(nextMode);
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0.0;
    setPlayheadSec(0.0);
  }, []);

  const handleSelectWorkzoneScale = useCallback((nextScale: WorkzoneScaleMode) => {
    setWorkzoneScale(nextScale);
    endHoldRemainingRef.current = 0;
    setCompletionHold(false);
    playheadRef.current = 0.0;
    setPlayheadSec(0.0);
  }, []);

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

  const loopLabel =
    loopMode === 'all'
      ? t('dockLoopAll')
      : loopMode === 'conflict'
        ? t('dockLoopConflict')
        : t('dockLoopOnce');

  const qualityLabel =
    qualityMode === 'auto'
      ? t('dockQualityAuto')
      : qualityMode === 'high'
        ? t('dockQualityHigh')
        : t('dockQualityEco');

  // Mobile Bottom Sheet drag gesture handlers
  const handleSheetPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    sheetDragStartYRef.current = e.clientY;
  };

  const handleSheetPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (sheetDragStartYRef.current === null) return;
    const dy = e.clientY - sheetDragStartYRef.current;
    sheetDragStartYRef.current = null;
    if (Math.abs(dy) < 28) return;
    if (dy < 0) {
      // Swiped up -> expand one notch
      setSheetState((prev) =>
        prev === 'collapsed' ? 'half' : prev === 'half' ? 'full' : 'full'
      );
    } else {
      // Swiped down -> collapse one notch
      setSheetState((prev) =>
        prev === 'full' ? 'half' : prev === 'half' ? 'collapsed' : 'collapsed'
      );
    }
  };

  const isCompact = tier === 'compact' || tier === 'tablet';
  const isMobile = tier === 'mobile';
  const isTablet = tier === 'tablet';
  const isDesktopRail = tier === 'wide' || tier === 'compact';

  const kpiGridClass =
    tier === 'wide'
      ? 'grid grid-cols-2 gap-2.5 min-w-0'
      : 'grid grid-cols-2 gap-x-2 gap-y-2 min-w-0';
  const kpiValueClass =
    tier === 'wide'
      ? 'font-mono-tech text-[16px] font-semibold tabular-nums mt-0.5'
      : isCompact
        ? 'font-mono-tech text-[14px] font-semibold tabular-nums mt-0.5'
        : 'font-mono-tech text-[15px] font-semibold tabular-nums mt-0.5';
  const kpiLabelClass = isCompact
    ? 'text-[10.5px] font-medium text-[var(--text-secondary)] break-words'
    : 'text-[11px] font-medium text-[var(--text-secondary)] break-words';

  const detectSliderPct = `${Math.max(0, Math.min(100, ((detectRate - 0.1) / 0.9) * 100)).toFixed(1)}%`;
  const misreadSliderPct = `${Math.max(0, Math.min(100, (misreadRate / 0.5) * 100)).toFixed(1)}%`;

  // Shared Inspector Body (used in wide rail, compact rail, tablet floating drawer, and mobile bottom sheet)
  const renderInspectorBody = (includeEgoSpeedRow: boolean) => (
    <div className="flex flex-col min-w-0 max-w-full break-words box-border">
      {/* Scenario Summary */}
      <div className="px-4 py-3.5 border-b border-[var(--border-hairline)] min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--text-secondary)] min-w-0">
          <span className="font-mono-tech break-words min-w-0 tabular-nums">
            {t('railTelemetryPrefix')}
            {code}
          </span>
          <span className="shrink-0 font-mono-tech text-[10.5px] text-[var(--status-safe)]">{t('railZeroCollisions')}</span>
        </div>
        <div className="mt-1 text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug break-words min-w-0">
          {scenarioTitle}
        </div>
        <div className="mt-1 text-[11.5px] text-[var(--text-secondary)] break-words min-w-0 tabular-nums">
          {locale === 'en'
            ? scenario?.road_blueprint?.blueprint_id ?? scenario?.template_id ?? code
            : pickText(locale, scenario?.category_label_en, scenario?.category_label, code)}
          {typeof clearWidthM === 'number'
            ? ` · ${clearWidthM.toFixed(2)}${t('railClearWidthSuffix')}`
            : ''}
        </div>
        {twFeatureTags.length > 0 && (
          <div
            data-testid="tw-feature-tags"
            className="mt-2.5 flex flex-wrap items-center gap-1.5 min-w-0"
          >
            {twFeatureTags.map((tag) => (
                <span
                  key={tag.key}
                  data-testid="tw-feature-tag"
                  className="px-2 py-0.5 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10.5px] font-medium leading-tight text-[var(--text-secondary)] break-words"
                >
                  {tag.label}
                </span>
            ))}
          </div>
        )}
      </div>

      {/* 5-Axis Expandable Parameter Matrix (Weather/Market, Crash Severity, Density, Opponent Attitude, Workzone Scale) */}
      <div
        data-testid="param-matrix-section"
        data-ai-highlighted={aiHighlightTargets.includes('matrix') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--border-hairline)] min-w-0 max-w-full space-y-3 ${
          aiHighlightTargets.includes('matrix') ? 'tad-ai-highlight' : ''
        }`}
      >
        {/* Axis 1a: Real-time Weather Override (晴朗 / 暴雨 / 濃霧) */}
        <div data-testid="weather-override-toggle" className="min-w-0">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
            {t('weatherOverrideLabel')}
          </div>
          <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] min-w-0">
            {(
              [
                ['default', t('weatherPresetDefault')],
                ['clear_dry', t('weatherPresetClear')],
                ['heavy_downpour', t('weatherPresetRain')],
                ['dense_fog', t('weatherPresetFog')],
              ] as const
            ).map(([wk, label]) => {
              const active = weatherOverride === wk;
              return (
                <button
                  key={wk}
                  type="button"
                  data-testid={`weather-${wk}`}
                  aria-pressed={active}
                  onClick={() => setWeatherOverride(wk)}
                  className={`relative px-1 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer active:scale-[0.98] transition-colors duration-200 min-w-0 break-words ${
                    active
                      ? 'text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-weather-pill"
                      transition={MOTION_SPRING}
                      className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--bg-surface-solid)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Axis 1b: Market Time-of-Day Period (清晨早市 / 黃昏夜市) */}
        {showMarketMatrix && (
          <div data-testid="rail-market-period-toggle" className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
              {t('marketPeriodLabel')}
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] min-w-0">
              <button
                type="button"
                data-testid="rail-market-morning"
                aria-pressed={marketPeriod === 'morning'}
                onClick={() => setMarketPeriod('morning')}
                className={`px-2 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  marketPeriod === 'morning'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('marketPeriodMorning')}
              </button>
              <button
                type="button"
                data-testid="rail-market-night"
                aria-pressed={marketPeriod === 'night'}
                onClick={() => setMarketPeriod('night')}
                className={`px-2 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  marketPeriod === 'night'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('marketPeriodNight')}
              </button>
            </div>
          </div>
        )}

        {/* Axis 2: Crash Severity (輕微 / 中度 / 重大) */}
        {hasCrashSeverityToggle && (
          <div data-testid="s25-severity-toggle" className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
              {t('crashSeverityLabel')}
            </div>
            <div className="flex flex-col gap-1 text-[11.5px] min-w-0">
              {(
                [
                  ['minor', t('crashMinor'), 'var(--accent)'],
                  ['moderate', t('crashModerate'), 'var(--status-warn)'],
                  ['severe', t('crashSevere'), 'var(--status-danger)'],
                ] as const
              ).map(([sevKey, label, accent]) => {
                const active = crashSeverity === sevKey;
                return (
                  <button
                    key={sevKey}
                    type="button"
                    data-testid={`severity-${sevKey}`}
                    aria-pressed={active}
                    onClick={() => handleSelectCrashSeverity(sevKey)}
                    style={active ? { color: accent } : undefined}
                    className={`w-full px-2.5 py-1.5 rounded-[8px] text-left leading-snug cursor-pointer transition-colors duration-150 min-w-0 break-words ${
                      active
                        ? 'bg-[var(--bg-elevated)] border border-[var(--border-hairline)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {active ? '● ' : '○ '}
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Axis 3: Traffic & Parking Density (離峰車很少 / 尖峰車很多) */}
        {hasParkingDensityToggle && (
          <div data-testid="s39-density-toggle" className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
              {t('densityModeLabel')}
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] min-w-0">
              <button
                type="button"
                data-testid="density-low"
                aria-pressed={parkingDensity === 'low'}
                onClick={() => handleSelectParkingDensity('low')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  parkingDensity === 'low'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('densityLow')}
              </button>
              <button
                type="button"
                data-testid="density-high"
                aria-pressed={parkingDensity === 'high'}
                onClick={() => handleSelectParkingDensity('high')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  parkingDensity === 'high'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('densityHigh')}
              </button>
            </div>
          </div>
        )}

        {/* Axis 4: Opponent Attitude (對方配合 / 對方拒讓) */}
        {showOpponentMatrix && (
          <div data-testid="rail-opponent-toggle" className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
              {t('opponentModeLabel')}
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] min-w-0">
              <button
                type="button"
                data-testid="rail-opponent-yielding"
                aria-pressed={opponentMode === 'yielding'}
                onClick={() => handleSelectOpponentMode('yielding')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  opponentMode === 'yielding'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('opponentYieldingFull')}
              </button>
              <button
                type="button"
                data-testid="rail-opponent-non_yielding"
                aria-pressed={opponentMode === 'non_yielding'}
                onClick={() => handleSelectOpponentMode('non_yielding')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  opponentMode === 'non_yielding'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--status-warn)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('opponentNonYieldingFull')}
              </button>
            </div>
          </div>
        )}

        {/* Axis 5: Workzone & Obstacle Scale (單側縮減 / 佔道嚴重) */}
        {showWorkzoneMatrix && (
          <div data-testid="workzone-scale-toggle" className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
              {t('workzoneScaleLabel')}
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] min-w-0">
              <button
                type="button"
                data-testid="workzone-single_side"
                aria-pressed={workzoneScale === 'single_side'}
                onClick={() => handleSelectWorkzoneScale('single_side')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  workzoneScale === 'single_side'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('workzoneSingleSide')}
              </button>
              <button
                type="button"
                data-testid="workzone-severe_block"
                aria-pressed={workzoneScale === 'severe_block'}
                onClick={() => handleSelectWorkzoneScale('severe_block')}
                className={`px-1.5 py-1.5 rounded-[6px] text-center leading-tight cursor-pointer transition-all duration-150 min-w-0 break-words ${
                  workzoneScale === 'severe_block'
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--status-danger)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('workzoneSevereBlock')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tabular-Nums KPIs */}
      <div className="px-4 py-3.5 border-b border-[var(--border-hairline)] min-w-0 max-w-full">
        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-secondary)] mb-2.5 min-w-0">
          <span className="min-w-0 break-words">{t('railMetricsHeading')}</span>
          {isAdjusted && (
            <span className="text-[var(--status-warn)] shrink-0">{t('railMetricsAdjusted')}</span>
          )}
        </div>

        <div className={kpiGridClass}>
          <div className="min-w-0 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-2.5 py-2">
            <div className={kpiLabelClass}>{t('kpiDeadlockRate')}</div>
            <div
              className={`${kpiValueClass} tabular-nums`}
              style={{
                color:
                  displayedKpis.deadlock_rate >= 20
                    ? 'var(--status-danger)'
                    : 'var(--text-primary)',
              }}
            >
              {displayedKpis.deadlock_rate.toFixed(1)}
              <span className="text-[var(--text-muted)] text-[11px] font-normal ml-0.5">%</span>
            </div>
          </div>

          <div className="min-w-0 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-2.5 py-2">
            <div className={kpiLabelClass}>{t('kpiMeanRecovery')}</div>
            <div className={`${kpiValueClass} tabular-nums text-[var(--text-primary)]`}>
              {displayedKpis.mean_recovery_sec.toFixed(2)}
              <span className="text-[var(--text-muted)] text-[11px] font-normal ml-0.5">s</span>
            </div>
          </div>

          <div className="min-w-0 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-2.5 py-2">
            <div className={kpiLabelClass}>{t('kpiP95Wait')}</div>
            <div className={`${kpiValueClass} tabular-nums text-[var(--text-primary)]`}>
              {displayedKpis.p95_wait_sec.toFixed(2)}
              <span className="text-[var(--text-muted)] text-[11px] font-normal ml-0.5">s</span>
            </div>
          </div>

          <div className="min-w-0 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-2.5 py-2">
            <div className={kpiLabelClass}>{t('kpiMinTtc')}</div>
            <div className={`${kpiValueClass} tabular-nums text-[var(--text-primary)]`}>
              {displayedKpis.min_ttc_sec.toFixed(2)}
              <span className="text-[var(--text-muted)] text-[11px] font-normal ml-0.5">s</span>
            </div>
          </div>
        </div>

        {/* Live EGO Speed Readout — Single Source of Truth from telemetrySnapshot */}
        {includeEgoSpeedRow && (
          <div className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] min-w-0 max-w-full">
            <span className="text-[var(--text-secondary)] font-medium shrink-0">
              {t('kpiLiveEgoSpeed')}
            </span>
            <span
              data-testid="rail-ego-speed"
              className="font-mono-tech text-[11.5px] text-[var(--text-primary)] tabular-nums text-right min-w-0 break-words"
            >
              {egoSpeedFormatted}
            </span>
          </div>
        )}
      </div>

      {/* 4-Policy Selector */}
      <div className="px-4 py-3.5 border-b border-[var(--border-hairline)] min-w-0 max-w-full">
        <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2">
          {t('railPolicyHeading')}
        </div>
        <div className="space-y-1">
          {POLICY_IDS.map((pid) => {
            const active = policy === pid;
            const pLabel = POLICY_LABELS[locale][pid];
            return (
              <button
                key={pid}
                type="button"
                data-testid={`policy-${pid}`}
                title={pid}
                onClick={() => onChangePolicy(pid)}
                className={`w-full ${
                  isMobile ? 'min-h-[40px] py-2' : 'py-1.5'
                } px-2.5 rounded-[8px] flex items-center justify-between text-left text-[12px] leading-snug transition-colors duration-150 cursor-pointer min-w-0 ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="break-words">
                  {active ? '● ' : '○ '}
                  {pLabel.full}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Signal Sensitivity & eHMI Override Controls */}
      <div
        data-testid="signal-controls-section"
        data-ai-highlighted={aiHighlightTargets.includes('signal') ? 'true' : undefined}
        className={`px-4 py-3.5 border-b border-[var(--border-hairline)] space-y-2.5 min-w-0 max-w-full ${
          aiHighlightTargets.includes('signal') ? 'tad-ai-highlight' : ''
        }`}
      >
        <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
          {t('railSignalHeading')}
        </div>

        <div>
          <div className="flex items-center justify-between text-[11.5px] mb-1">
            <label htmlFor="sim-detect-rate" className="text-[var(--text-secondary)]">
              {t('signalDetectRate')}
            </label>
            <span
              className={`font-mono-tech tabular-nums transition-colors duration-150 ${
                activeSlider === 'detect'
                  ? 'px-1.5 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {detectRate.toFixed(2)}
            </span>
          </div>
          <input
            id="sim-detect-rate"
            name="detectRate"
            type="range"
            data-testid="rail-detect-slider"
            min={0.1}
            max={1.0}
            step={0.05}
            value={detectRate}
            style={{ '--slider-pct': detectSliderPct } as CSSProperties}
            aria-label={t('signalDetectAria')}
            onPointerDown={() => setActiveSlider('detect')}
            onPointerUp={() => setActiveSlider(null)}
            onFocus={() => setActiveSlider('detect')}
            onBlur={() => setActiveSlider(null)}
            onChange={(e) => setDetectRate(parseFloat(e.target.value))}
            className="tad-slider"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-[11.5px] mb-1">
            <label htmlFor="sim-misread-rate" className="text-[var(--text-secondary)]">
              {t('signalMisreadRate')}
            </label>
            <span
              className={`font-mono-tech tabular-nums transition-colors duration-150 ${
                activeSlider === 'misread'
                  ? 'px-1.5 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {misreadRate.toFixed(2)}
            </span>
          </div>
          <input
            id="sim-misread-rate"
            name="misreadRate"
            type="range"
            data-testid="rail-misread-slider"
            min={0.0}
            max={0.5}
            step={0.02}
            value={misreadRate}
            style={{ '--slider-pct': misreadSliderPct } as CSSProperties}
            aria-label={t('signalMisreadAria')}
            onPointerDown={() => setActiveSlider('misread')}
            onPointerUp={() => setActiveSlider(null)}
            onFocus={() => setActiveSlider('misread')}
            onBlur={() => setActiveSlider(null)}
            onChange={(e) => setMisreadRate(parseFloat(e.target.value))}
            className="tad-slider"
          />
        </div>

        <div className="flex items-center justify-between text-[11.5px] pt-1 gap-2">
          <span className="text-[var(--text-secondary)]">
            {t('signalEhmiOverride')}
          </span>
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
            {(['auto', 'on', 'off'] as const).map((m) => (
              <button
                key={m}
                type="button"
                data-testid={`ehmi-override-${m}`}
                aria-pressed={ehmiOverride === m}
                onClick={() => setEhmiOverride(m)}
                className={`cursor-pointer transition-all duration-150 ${
                  isMobile ? 'min-h-[36px] px-2.5 inline-flex items-center rounded-[6px]' : 'px-2 py-0.5 rounded-[6px]'
                } ${
                  ehmiOverride === m
                    ? 'bg-[var(--bg-surface-solid)] text-[var(--status-warn)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m === 'auto'
                  ? t('overrideAuto')
                  : m === 'on'
                    ? t('overrideOn')
                    : t('overrideOff')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Structured Event Log */}
      <div className="px-4 py-3.5 flex-1 min-w-0 max-w-full">
        <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2">
          {t('railEventLogPrefix')}
          {policyData?.events?.length ?? 0}
          {t('railEventLogSuffix')}
        </div>
        <div className="space-y-1 text-[11.5px]">
          {(policyData?.events ?? []).length === 0 ? (
            <div className="text-[var(--text-muted)] text-[11.5px]">
              {t('railNoEvents')}
            </div>
          ) : (
            policyData!.events.map((ev, i) => {
              const isPast = ev.t <= playheadSec + 0.05;
              const color =
                ev.severity === 'alert'
                  ? 'var(--status-danger)'
                  : ev.severity === 'yield'
                    ? 'var(--status-warn)'
                    : 'var(--text-secondary)';
              const evMsg = pickText(
                locale,
                ev.message_en,
                ev.message,
                `${ev.actor_id} · ${formatEventKind(locale, ev.kind)}`
              );
              return (
                <button
                  key={`${ev.t}-${ev.actor_id}-${i}`}
                  type="button"
                  onClick={() => handleScrub(ev.t)}
                  className={`w-full text-left ${
                    isMobile ? 'min-h-[40px] py-2' : 'py-1.5'
                  } border-b border-[var(--border-hairline)] transition-opacity cursor-pointer min-w-0 ${
                    isPast ? 'opacity-100' : 'opacity-45 hover:opacity-85'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-tech text-[11px] tabular-nums text-[var(--text-primary)]">
                      {ev.t.toFixed(1).padStart(4, '0')}
                      <span className="text-[var(--text-muted)] ml-0.5 font-normal">s</span>
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="font-mono-tech text-[11px] text-[var(--text-primary)]">{ev.actor_id}</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="font-medium text-[11px]" style={{ color }}>
                      {formatEventKind(locale, ev.kind)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug line-clamp-2 break-words">
                    {evMsg}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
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

    // Flip to cursor LEFT whenever cursorX + tooltipW + 16 > canvasRect.right
    let left =
      tooltipAnchor.x + tipW + 16 > rect.right
        ? relX - tipW - 16
        : relX + 16;
    left = Math.max(16, Math.min(Math.max(16, rect.width - tipW - 16), left));

    // Flip above cursor if near bottom edge, then safe-clamp vertically with 16px margin
    let top =
      relY + tipH + 16 > rect.height - 16 ? relY - tipH - 16 : relY + 16;
    top = Math.max(16, Math.min(Math.max(16, rect.height - tipH - 16), top));

    return { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
  }, [tooltipAnchor, hoveredEntity]);

  const dockIconBtnClass = isMobile
    ? 'min-h-[34px] min-w-[30px] px-1.5 inline-flex items-center justify-center cursor-pointer transition-colors'
    : 'h-7 min-w-[26px] px-1.5 inline-flex items-center justify-center cursor-pointer transition-colors';

  const dockPillBtnClass = isMobile
    ? 'min-h-[34px] px-1.5 inline-flex items-center justify-center cursor-pointer transition-colors'
    : 'h-7 px-2 inline-flex items-center justify-center cursor-pointer transition-colors';

  return (
    <section
      id="stage"
      data-testid="stage-section"
      data-scenario-code={code}
      data-camera-mode={cameraMode}
      className="w-full max-w-full overflow-x-hidden scroll-mt-16 pt-4 pb-10 md:pt-5 md:pb-14 lg:pt-5 lg:pb-16 border-b border-[var(--border)]"
    >
      {/* Stage Top Header */}
      <div
        data-testid="stage-header"
        className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 mb-3.5 md:mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5"
      >
        <div
          data-testid="stage-title-wrap"
          data-ai-highlighted={aiHighlightTargets.includes('title') ? 'true' : undefined}
          className={`min-w-0 flex-1 basis-[280px] pr-1 ${
            aiHighlightTargets.includes('title') ? 'tad-ai-highlight px-2 -mx-2 py-0.5' : ''
          }`}
        >
          <div className="font-mono-tech text-[11px] tracking-[0.14em] text-[var(--text-muted)] uppercase flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{t('stageEyebrow')}</span>
            <span className="opacity-40">/</span>
            <span className="text-[var(--text)]">{code}</span>
            {scenario && (
              <>
                <span className="opacity-40">/</span>
                <span className={scenario.is_official_scope ? '' : 'text-[var(--ehmi)]'}>
                  {scenario.is_official_scope ? t('scopeFullCore') : t('scopeFullExt')}
                </span>
              </>
            )}
            {scenario?.highway_subcategory && (
              <>
                <span className="opacity-40">/</span>
                <span
                  data-testid="stage-highway-sub-badge"
                  className="rounded-md bg-[var(--accent-soft)] text-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold"
                >
                  {scenario.highway_subcategory === 'exit_queue_spillback'
                    ? t('hwSubExitQueue')
                    : scenario.highway_subcategory === 'crash_lane_closure'
                      ? t('hwSubCrashClosure')
                      : scenario.highway_subcategory === 'stop_and_go_wave'
                        ? t('hwSubStopAndGo')
                        : t('hwSubRampMeter')}
                </span>
              </>
            )}
          </div>
          <h2
            title={scenarioTitle}
            className="font-display text-[clamp(1.2rem,2.3vw,2.1rem)] leading-[1.28] text-[var(--text)] mt-1.5 md:mt-2 break-words"
          >
            {scenarioTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 font-mono-tech text-[11px] shrink-0">
          <button
            type="button"
            onClick={() => handleStepScenario(-1)}
            className={`${
              isMobile ? 'min-h-[40px] px-2 inline-flex items-center' : ''
            } text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer`}
          >
            {t('stagePrev')}
          </button>
          <button
            type="button"
            onClick={() => handleStepScenario(1)}
            className={`${
              isMobile ? 'min-h-[40px] px-2 inline-flex items-center' : ''
            } text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer`}
          >
            {t('stageNext')}
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className={`${
              isMobile ? 'min-h-[40px] px-2 inline-flex items-center' : ''
            } text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer`}
          >
            {t('stageSwitch')}
          </button>
        </div>
      </div>

      {/* Full-Bleed Architectural Stage Frame */}
      <div
        className={
          isMobile
            ? 'w-full px-0'
            : 'max-w-[1440px] mx-auto px-4 lg:px-8'
        }
      >
        <div
          style={{ boxShadow: 'var(--shadow-panel)' }}
          className={`tad-specular-top relative flex ${
            isDesktopRail ? 'flex-row' : 'flex-col'
          } rounded-none md:rounded-2xl border-y md:border border-[var(--border-default)] bg-[var(--bg-surface-solid)] ${
            isMobile
              ? 'h-[calc(100svh-196px)] min-h-[530px] max-h-[720px]'
              : 'min-h-[510px] h-[calc(100svh-188px)] max-h-[820px]'
          } overflow-hidden`}
        >
          {/* WebGL 1:1 Metric Canvas Viewport (live theme-synced Obsidian / Limestone studio finish) */}
          <div
            ref={canvasWrapRef}
            data-testid="stage-canvas-wrap"
            data-canvas-theme={theme}
            data-lenis-prevent
            onPointerMove={handleCanvasPointerMove}
            style={{ backgroundColor: theme === 'dark' ? '#222529' : '#E2DFD7' }}
            className="relative flex-1 min-w-0 h-full overflow-hidden"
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
            />

            {/* Top-Left Minimal Monospace HUD (matte frosted chips, semantic status dots) */}
            <div className="pointer-events-none absolute top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-1.5 font-mono-tech text-[11px] max-w-[calc(100%-24px)]">
              <div className="px-2.5 py-1 rounded-[10px] tad-glass text-[var(--text-primary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full">
                <span className="font-semibold tabular-nums">{code}</span>
                <span className="opacity-35">|</span>
                <span>{cameraMode.toUpperCase()}</span>
                <span className="opacity-35">|</span>
                <span className="text-[var(--text-secondary)]">{activePolicyShort}</span>
              </div>

              {weatherText && (
                <div className="px-2.5 py-1 rounded-[10px] tad-glass text-[var(--text-secondary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full text-[10.5px]">
                  <span className="shrink-0">{t('railWeatherLabel')}</span>
                  <span className="opacity-35">|</span>
                  <span className="text-[var(--text-primary)]">{weatherText}</span>
                </div>
              )}

              {/* Single-source-of-truth Traffic Signal Phase HUD pill (100% synced with 3D cantilever signals) */}
              {hudSignalPhase?.active && (
                <div
                  data-testid="hud-signal-phase"
                  data-primary-aspect={hudSignalPhase.primary}
                  data-cross-aspect={hudSignalPhase.cross}
                  className="px-2.5 py-1 rounded-[10px] tad-glass text-[var(--text-primary)] inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 w-fit max-w-full text-[10.5px]"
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
                        <span className="text-[var(--text-secondary)]">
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
                        <span className="text-[var(--text-secondary)]">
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

              {/* S40 Interactive Opponent Mode Toggle: [ 對方配合 | 對方拒讓 ] (REG-018) */}
              {hasOpponentModeToggle && (
                <div
                  data-testid="s40-opponent-mode-toggle"
                  className="pointer-events-auto inline-flex items-center gap-1 p-0.5 rounded-[10px] tad-glass w-fit text-[10px]"
                >
                  <span className="px-1.5 text-[var(--text-secondary)] uppercase">
                    {t('opponentModeLabel')}
                  </span>
                  <button
                    type="button"
                    data-testid="opponent-mode-yielding"
                    aria-pressed={opponentMode === 'yielding'}
                    onClick={() => handleSelectOpponentMode('yielding')}
                    className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors duration-150 ${
                      opponentMode === 'yielding'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t('opponentModeYielding')}
                  </button>
                  <button
                    type="button"
                    data-testid="opponent-mode-non_yielding"
                    aria-pressed={opponentMode === 'non_yielding'}
                    onClick={() => handleSelectOpponentMode('non_yielding')}
                    className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors duration-150 ${
                      opponentMode === 'non_yielding'
                        ? 'bg-[var(--status-warn)]/15 text-[var(--status-warn)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t('opponentModeNonYielding')}
                  </button>
                </div>
              )}

              {/* S31 Consolidated Market Period Toggle: [ 清晨早市 | 黃昏夜市 ] (REG-025) */}
              {hasMarketPeriodToggle && (
                <div
                  data-testid="s31-market-period-toggle"
                  className="pointer-events-auto inline-flex items-center gap-1 p-0.5 rounded-[10px] tad-glass w-fit text-[10px]"
                >
                  <span className="px-1.5 text-[var(--text-secondary)] uppercase">
                    {t('marketPeriodLabel')}
                  </span>
                  <button
                    type="button"
                    data-testid="market-period-morning"
                    aria-pressed={marketPeriod === 'morning'}
                    onClick={() => setMarketPeriod('morning')}
                    className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors duration-150 ${
                      marketPeriod === 'morning'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t('marketPeriodMorning')}
                  </button>
                  <button
                    type="button"
                    data-testid="market-period-night"
                    aria-pressed={marketPeriod === 'night'}
                    onClick={() => setMarketPeriod('night')}
                    className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors duration-150 ${
                      marketPeriod === 'night'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t('marketPeriodNight')}
                  </button>
                </div>
              )}

              {hasDeadlock && (
                <div
                  className="px-2.5 py-1 rounded-[10px] tad-glass w-fit"
                  style={{ color: 'var(--status-danger)' }}
                >
                  {t('hudDeadlockPrefix')}
                  {uiFrame?.wait_edges.length}
                  {t('hudDeadlockSuffix')}
                </div>
              )}

              {egoEhmiActive && (
                <div
                  className="px-2.5 py-1 rounded-[10px] tad-glass w-fit"
                  style={{ color: 'var(--status-warn)' }}
                >
                  {t('hudEhmiActive')}
                </div>
              )}
            </div>

            {/* Canvas Legend Panel (toggled from [ 圖層 ▾ ] popover; hidden while Hover Tooltip is active) */}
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
                  <div className="text-[9.5px] tracking-[0.14em] text-[var(--text-muted)] uppercase pb-1 border-b border-[var(--border-hairline)]">
                    {t('legendTitle')}
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[var(--border-strong)] bg-[#EDF1F6]" />
                    <span>{t('legendHero')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[var(--border-hairline)] bg-[#8E97A6]" />
                    <span>{t('legendFleet')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span className="w-3 h-2 shrink-0 rounded-[2px] border border-[#8E4A4D]/70 bg-[#8E4A4D]/35" />
                    <span>{t('legendBlindSpots')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span
                      className="w-3 h-[2.5px] shrink-0 rounded-full"
                      style={{ backgroundColor: theme === 'dark' ? '#64A4D8' : '#3A78B4' }}
                    />
                    <span>{t('legendPathProceed')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span className="w-3 h-[2.5px] shrink-0 rounded-full bg-[var(--status-warn)]" />
                    <span>{t('legendPathYield')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span className="w-3 h-[2.5px] shrink-0 rounded-full bg-[var(--status-danger)]" />
                    <span>{t('legendPathHold')}</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Edge-Flipping Floating Hover Tooltip — reads identical TelemetrySnapshot as right rail */}
            {hoveredEntity && hoveredLiveInfo && (
              <div
                ref={tooltipRef}
                data-testid="entity-hover-tooltip"
                style={tooltipPosStyle}
                className="pointer-events-none absolute z-30 w-[228px] max-w-[calc(100%-32px)] rounded-[10px] tad-glass px-3.5 py-2.5 font-mono-tech text-[11px]"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-primary)] font-medium break-words">
                    {pickText(
                      locale,
                      hoveredEntity.label_en,
                      hoveredEntity.label,
                      hoveredEntity.id
                    )}
                  </span>
                  <span className="text-[10px] uppercase text-[var(--text-muted)] shrink-0">
                    {ENTITY_TYPE_LABELS[locale][hoveredEntity.type] ?? hoveredEntity.type}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--text-secondary)] shrink-0">{t('hoverSpeed')}</span>
                    <span
                      data-testid={
                        hoveredLiveInfo.isEgo ? 'hover-ego-speed' : 'hover-entity-speed'
                      }
                      className="text-[var(--text-primary)] tabular-nums text-right"
                    >
                      {hoveredLiveInfo.speedText}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{t('hoverState')}</span>
                    <span
                      style={{
                        color:
                          hoveredLiveInfo.state === 'deadlock'
                            ? 'var(--status-danger)'
                            : hoveredLiveInfo.state === 'yielding'
                              ? 'var(--status-warn)'
                              : 'var(--text-primary)',
                      }}
                    >
                      {MOTION_STATE_LABELS[locale][hoveredLiveInfo.state] ??
                        hoveredLiveInfo.state}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">{t('hoverEhmi')}</span>
                    <span
                      style={{
                        color: hoveredLiveInfo.ehmi ? 'var(--status-warn)' : 'var(--text-muted)',
                      }}
                    >
                      {hoveredLiveInfo.ehmi ? t('hoverEhmiOn') : t('hoverEhmiOff')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Loading / Error Indicator */}
            {(loading || loadError) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg-canvas)]/40">
                <div className="px-4 py-2 rounded-[10px] tad-glass font-mono-tech text-[11px] text-[var(--text-secondary)]">
                  {loadError
                    ? `${t('trajectoryErrorPrefix')}${code}${t('trajectoryErrorMid')}${loadError}${t('trajectoryErrorSuffix')}`
                    : `${t('loadingTrajectoryPrefix')}${code}${t('loadingTrajectorySuffix')}`}
                </div>
              </div>
            )}

            {/* Tablet (768–1279px) Edge Toggle Button for Collapsible Floating Drawer */}
            {isTablet && (
              <button
                type="button"
                data-testid="tablet-panel-toggle"
                aria-expanded={tabletDrawerOpen}
                onClick={() => setTabletDrawerOpen((open) => !open)}
                style={{ right: tabletDrawerOpen ? '272px' : '0px' }}
                className="absolute top-1/2 -translate-y-1/2 z-30 min-h-[40px] px-2.5 py-2 rounded-l-[10px] tad-glass border-r-0 font-mono-tech text-[11px] text-[var(--text-primary)] hover:text-[var(--accent)] transition-[right,color] duration-200 cursor-pointer"
              >
                {t('dockPanelToggle')}
              </button>
            )}

            {/* Two-Tier Floating Telemetry Playback Dock (precision frosted glass, 14px radius) */}
            <div
              data-testid="telemetry-scrubber-dock"
              data-ai-highlighted={aiHighlightTargets.includes('dock') ? 'true' : undefined}
              className={`absolute ${
                isMobile
                  ? 'bottom-[78px] w-[calc(100%-16px)] px-3 py-2'
                  : 'bottom-3 w-[calc(100%-24px)] px-4 py-2.5'
              } left-1/2 -translate-x-1/2 max-w-[820px] z-20 rounded-[14px] tad-glass flex flex-col gap-1.5 font-mono-tech text-[11px] ${
                aiHighlightTargets.includes('dock') ? 'tad-ai-highlight' : ''
              }`}
            >
              {/* Completion Status Pill floating directly above timeline (1.5s soft hold, REG-022 >= 14px gap) */}
              <AnimatePresence>
                {completionHold && (
                  <motion.div
                    key="sim-complete-badge"
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={MOTION_SPRING}
                    data-testid="sim-complete-badge"
                    data-end-state={resolvedEndState}
                    className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-4 z-30 px-3 py-1 rounded-full tad-glass font-mono-tech text-[11px] flex items-center gap-2 whitespace-nowrap max-w-[calc(100vw-24px)]"
                  >
                    <span
                      style={{
                        color:
                          resolvedEndState === 'deadlock_timeout'
                            ? 'var(--status-danger)'
                            : resolvedEndState === 'parked_complete'
                              ? 'var(--status-warn)'
                              : 'var(--status-safe)',
                      }}
                    >
                      ● {formatEndState(locale, resolvedEndState)} ({duration.toFixed(1)}s)
                    </span>
                    {finalMinClearanceM !== null && (
                      <span className="text-[var(--text-secondary)] tabular-nums hidden sm:inline">
                        · {t('simCompleteMinClearance')} {finalMinClearanceM.toFixed(2)}
                        <span className="text-[var(--text-muted)] ml-0.5">m</span>
                      </span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Tier 1: Full-Width Interactive Timeline (Current Sec | Scrubber + Milestones | Total Duration) */}
              <div className="flex items-center gap-2.5 w-full min-w-0">
                <span
                  data-testid="playhead-current"
                  className="text-[var(--text-primary)] tabular-nums shrink-0 text-[11px] min-w-[42px]"
                >
                  {playheadSec.toFixed(1).padStart(4, '0')}
                  <span className="text-[var(--text-muted)] ml-0.5 font-normal">s</span>
                </span>

                <div
                  onPointerMove={handleScrubberPointerMove}
                  onPointerLeave={() => setTimelineHover(null)}
                  className="relative flex-1 min-w-[60px] flex items-center py-2"
                >
                  {/* Subtle Conflict Window Highlight Band */}
                  {conflictWindow.endPct > conflictWindow.startPct && (
                    <div
                      aria-hidden="true"
                      data-testid="timeline-conflict-band"
                      style={{
                        left: `${conflictWindow.startPct}%`,
                        width: `${Math.max(1, conflictWindow.endPct - conflictWindow.startPct)}%`,
                      }}
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-[var(--status-warn)]/20 border-x border-[var(--status-warn)]/45"
                    />
                  )}

                  {/* Floating Hover Timestamp + Nearest Event Preview */}
                  {timelineHover && (
                    <div
                      data-testid="timeline-hover-preview"
                      style={{
                        left: `${Math.max(12, Math.min(88, timelineHover.pct))}%`,
                      }}
                      className="pointer-events-none absolute -top-8 -translate-x-1/2 z-30 px-2.5 py-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)] text-[10px] whitespace-nowrap flex items-center gap-1.5 shadow-md"
                    >
                      <span className="tabular-nums">
                        {timelineHover.sec.toFixed(1)}
                        <span className="text-[var(--text-muted)] ml-0.5">s</span>
                      </span>
                      <span className="opacity-35">·</span>
                      <span className="text-[var(--text-secondary)]">
                        {timelineHover.label}
                      </span>
                    </div>
                  )}

                  <input
                    id="sim-timeline-scrubber"
                    name="playheadSec"
                    type="range"
                    min={0}
                    max={duration}
                    step={0.05}
                    value={playheadSec}
                    style={{
                      '--slider-pct': `${
                        duration > 0
                          ? Math.min(100, Math.max(0, (playheadSec / duration) * 100)).toFixed(2)
                          : '0'
                      }%`,
                    } as CSSProperties}
                    aria-label={t('dockScrubberAria')}
                    onChange={(e) => handleScrub(parseFloat(e.target.value))}
                    className="tad-slider relative z-10"
                  />

                  {/* Clickable Milestone Dot Markers (incl. exit_fade_start_s) */}
                  {milestoneTicks.length > 0 && (
                    <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-4 z-20">
                      {milestoneTicks.map((tick) => (
                        <button
                          key={`${tick.kind}-${tick.t.toFixed(2)}`}
                          type="button"
                          tabIndex={-1}
                          data-testid="timeline-milestone-tick"
                          data-milestone-kind={tick.kind}
                          data-milestone-sec={tick.t.toFixed(1)}
                          title={`${tick.label} · ${tick.t.toFixed(1)}s`}
                          onClick={() => handleScrub(tick.t)}
                          style={{ left: `${tick.pct}%` }}
                          className="pointer-events-auto absolute top-0 -translate-x-1/2 w-3.5 h-4 flex items-start justify-center cursor-pointer group"
                        >
                          <span
                            style={{ backgroundColor: tick.color }}
                            className="block w-1.5 h-1.5 rounded-full ring-1 ring-[var(--bg-surface-solid)] opacity-90 group-hover:scale-125 group-hover:opacity-100 transition-transform"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <span
                  data-testid="playhead-duration"
                  className="text-[var(--text-secondary)] tabular-nums shrink-0 text-[11px] text-right min-w-[42px]"
                >
                  {duration.toFixed(1)}
                  <span className="text-[var(--text-muted)] ml-0.5 font-normal">s</span>
                </span>
              </div>

              {/* Tier 2: Left (Playback) | Center (Pacing) | Right (Camera + Layers Popover) */}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1.5 border-t border-[var(--border-hairline)] text-[10.5px]">
                {/* Left Group: Compact Playback Controls */}
                <div
                  className="flex items-center gap-0.5 shrink-0"
                  title={t('dockShortcutsHint')}
                >
                  <button
                    type="button"
                    data-testid="step-prev"
                    title={t('dockPrevFrameTitle')}
                    aria-label={t('dockPrevFrameTitle')}
                    onClick={() => handleStepFrame(-1)}
                    className={`${dockIconBtnClass} rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]`}
                  >
                    {t('dockPrevFrame')}
                  </button>

                  <button
                    type="button"
                    data-testid="play-pause"
                    aria-pressed={playing && !completionHold}
                    title={t('dockPlayTitle')}
                    aria-label={t('dockPlayTitle')}
                    onClick={handleTogglePlay}
                    className={`${dockIconBtnClass} rounded-[8px] transition-colors duration-150 ${
                      playing && !completionHold
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:brightness-105'
                    }`}
                  >
                    {playing && !completionHold ? t('dockPause') : t('dockPlay')}
                  </button>

                  <button
                    type="button"
                    data-testid="step-next"
                    title={t('dockNextFrameTitle')}
                    aria-label={t('dockNextFrameTitle')}
                    onClick={() => handleStepFrame(1)}
                    className={`${dockIconBtnClass} rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]`}
                  >
                    {t('dockNextFrame')}
                  </button>

                  <button
                    type="button"
                    data-testid="replay-btn"
                    title={t('dockReplayTitle')}
                    aria-label={t('dockReplayTitle')}
                    onClick={handleReplay}
                    className={`${dockIconBtnClass} rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]`}
                  >
                    {t('dockReplay')}
                  </button>
                </div>

                {/* Center Group: Speed + Slow-Mo Pill + 3-State Loop */}
                <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 shrink-0">
                  <div className="inline-flex items-center p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        data-testid={`speed-${s}`}
                        aria-pressed={speed === s}
                        onClick={() => setSpeed(s)}
                        className={`relative ${
                          isMobile ? 'min-h-[30px] px-1.5' : 'h-6 px-1.5'
                        } rounded-[6px] inline-flex items-center justify-center transition-colors duration-200 active:scale-[0.98] cursor-pointer tabular-nums ${
                          speed === s
                            ? 'text-[var(--accent)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {speed === s && (
                          <motion.span
                            layoutId="dock-speed-pill"
                            transition={MOTION_SPRING}
                            className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--bg-surface-solid)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                          />
                        )}
                        <span className="relative z-10">{s}x</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    data-testid="toggle-auto-slowmo"
                    aria-pressed={autoSlowMo}
                    onClick={toggleAutoSlowMo}
                    className={`${dockPillBtnClass} rounded-[8px] shrink-0 active:scale-[0.98] transition-all duration-200 ${
                      autoSlowMo
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {autoSlowMo && inConflictNow
                      ? t('dockSlowMoActive')
                      : t('dockSlowMo')}
                  </button>

                  <button
                    type="button"
                    data-testid="loop-mode-toggle"
                    data-loop-mode={loopMode}
                    onClick={handleCycleLoopMode}
                    className={`${dockPillBtnClass} rounded-[8px] shrink-0 active:scale-[0.98] transition-all duration-200 ${
                      loopMode === 'conflict'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : loopMode === 'once'
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {loopLabel}
                  </button>
                </div>

                {/* Right Group: Compact 3-Segment Camera Switch + [ Layers ▾ ] Upward Popover */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex items-center p-0.5 rounded-[8px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
                    {(
                      [
                        ['2d', 'camera-2d', '2D (1)', t('dockCam2d')],
                        ['2.5d', 'camera-25d', '2.5D (2)', t('dockCam25d')],
                        ['fsd', 'camera-fsd', 'FSD (3)', t('dockCamFsd')],
                      ] as const
                    ).map(([modeKey, tid, titleStr, lbl]) => {
                      const active = cameraMode === modeKey;
                      return (
                        <button
                          key={modeKey}
                          type="button"
                          data-testid={tid}
                          aria-pressed={active}
                          title={titleStr}
                          onClick={() => onChangeCameraMode(modeKey)}
                          className={`relative ${dockPillBtnClass} rounded-[6px] active:scale-[0.98] transition-colors duration-200 ${
                            active
                              ? 'text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="dock-camera-pill"
                              transition={MOTION_SPRING}
                              className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--bg-surface-solid)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
                            />
                          )}
                          <span className="relative z-10">{lbl}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Consolidated [ 圖層 ▾ ] Upward Popover Menu */}
                  <div ref={layersMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      data-testid="layers-toggle"
                      aria-expanded={layersOpen}
                      aria-haspopup="menu"
                      onClick={() => setLayersOpen((open) => !open)}
                      className={`${dockPillBtnClass} rounded-[8px] active:scale-[0.98] transition-all duration-200 ${
                        layersOpen
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t('dockLayers')}
                    </button>

                    <AnimatePresence>
                      {layersOpen && (
                        <motion.div
                          key="layers-popover"
                          initial={{ opacity: 0, y: 6, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 4, scale: 0.98 }}
                          transition={MOTION_SPRING}
                          data-testid="layers-popover"
                          role="menu"
                          className="absolute bottom-full right-0 mb-2 z-40 w-[204px] rounded-[12px] tad-glass p-1.5 space-y-0.5 font-mono-tech text-[10.5px]"
                        >
                        <div className="px-2 py-1 mb-0.5 border-b border-[var(--border-hairline)] text-[9.5px] tracking-[0.12em] text-[var(--text-muted)] uppercase">
                          {t('dockLayersTitle')}
                        </div>

                        <button
                          type="button"
                          data-testid="toggle-obb"
                          aria-pressed={overlays.obb}
                          onClick={() => onToggleOverlay('obb')}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                            overlays.obb
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>{overlays.obb ? t('dockObbOn') : t('dockObbOff')}</span>
                          <span className="text-[9px]">{overlays.obb ? '●' : '○'}</span>
                        </button>

                        <button
                          type="button"
                          data-testid="toggle-lanes"
                          aria-pressed={overlays.lanes}
                          onClick={() => onToggleOverlay('lanes')}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                            overlays.lanes
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>{overlays.lanes ? t('dockLanesOn') : t('dockLanesOff')}</span>
                          <span className="text-[9px]">{overlays.lanes ? '●' : '○'}</span>
                        </button>

                        <button
                          type="button"
                          data-testid="toggle-occlusion"
                          aria-pressed={overlays.occlusion}
                          onClick={() => onToggleOverlay('occlusion')}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                            overlays.occlusion
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>
                            {overlays.occlusion
                              ? t('dockOcclusionOn')
                              : t('dockOcclusionOff')}
                          </span>
                          <span className="text-[9px]">
                            {overlays.occlusion ? '●' : '○'}
                          </span>
                        </button>

                        <button
                          type="button"
                          data-testid="toggle-meters"
                          aria-pressed={overlays.meters}
                          onClick={() => onToggleOverlay('meters')}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                            overlays.meters
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>
                            {overlays.meters ? t('dockMetersOn') : t('dockMetersOff')}
                          </span>
                          <span className="text-[9px]">{overlays.meters ? '●' : '○'}</span>
                        </button>

                        <div className="my-1 border-t border-[var(--border-hairline)]" />

                        <button
                          type="button"
                          data-testid="quality-toggle"
                          data-quality-mode={qualityMode}
                          data-resolved-quality={resolvedQuality}
                          onClick={cycleQualityMode}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer ${
                            qualityMode === 'eco' || resolvedQuality === 'eco'
                              ? 'text-[var(--status-warn)] font-semibold'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          <span>{qualityLabel}</span>
                          <span className="text-[9px] opacity-60">↻</span>
                        </button>

                        <button
                          type="button"
                          data-testid="toggle-legend"
                          aria-pressed={legendOpen}
                          onClick={() => setLegendOpen((open) => !open)}
                          className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                            legendOpen
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>{legendOpen ? t('dockLegendOn') : t('dockLegendOff')}</span>
                          <span className="text-[9px]">{legendOpen ? '●' : '○'}</span>
                        </button>

                        {isDesktopRail && (
                          <button
                            type="button"
                            data-testid="toggle-rail"
                            aria-pressed={railOpen}
                            onClick={() => setRailOpen((r) => !r)}
                            className={`w-full px-2 py-1.5 rounded-[8px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                              railOpen
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                            }`}
                          >
                            <span>{railOpen ? t('dockRail') : t('dockRailOff')}</span>
                            <span className="text-[9px]">{railOpen ? '●' : '○'}</span>
                          </button>
                        )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Breakpoints >=1440px (328px wide) & 1280–1439px (288px compact) Docked Right Telemetry Rail */}
          {isDesktopRail && railOpen && (
            <aside
              data-lenis-prevent
              data-testid="telemetry-rail"
              className={`${
                tier === 'wide' ? 'w-[328px]' : 'w-[288px]'
              } shrink-0 box-border border-l border-[var(--border-hairline)] bg-[var(--bg-surface-solid)] flex flex-col min-w-0 max-w-full break-words overflow-y-auto overflow-x-hidden tad-scroll`}
            >
              {renderInspectorBody(true)}
            </aside>
          )}

          {/* Breakpoint 768–1279px: Collapsible Floating Drawer (272px) */}
          <AnimatePresence>
            {isTablet && tabletDrawerOpen && (
              <motion.aside
                key="tablet-telemetry-drawer"
                initial={{ x: 280, opacity: 0.4 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 280, opacity: 0 }}
                transition={MOTION_SPRING}
                data-lenis-prevent
                data-testid="telemetry-rail"
                className="absolute top-0 right-0 bottom-0 z-30 w-[272px] max-w-[85vw] tad-glass border-y-0 border-r-0 flex flex-col min-w-0 break-words overflow-y-auto overflow-x-hidden tad-scroll"
              >
                {renderInspectorBody(true)}
              </motion.aside>
            )}
          </AnimatePresence>

          {/* Breakpoint <768px: 3-State Mobile Bottom Sheet (collapsed: 72px / half: 45vh / full: 82vh) */}
          {isMobile && (
            <div
              data-testid="mobile-bottom-sheet"
              data-sheet-state={sheetState}
              style={{ height: SHEET_HEIGHTS[sheetState] }}
              className="absolute left-0 right-0 bottom-0 z-30 tad-glass border-x-0 border-b-0 flex flex-col transition-[height] duration-200 ease-out overflow-hidden"
            >
              {/* Drag / Peek Header (72px height, always shows EGO speed & touch state controls >= 40px) */}
              <div
                onPointerDown={handleSheetPointerDown}
                onPointerUp={handleSheetPointerUp}
                className="h-[72px] shrink-0 px-3 py-1.5 border-b border-[var(--border)] flex flex-col justify-between select-none touch-none"
              >
                <div className="flex justify-center">
                  <span className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
                </div>
                <div className="flex items-center justify-between gap-2 min-w-0 font-mono-tech text-[10px]">
                  <div className="min-w-0 flex flex-col">
                    <span className="text-[9.5px] text-[var(--text-muted)] uppercase">
                      {code} · {t('kpiLiveEgoSpeed')}
                    </span>
                    <span
                      data-testid="rail-ego-speed"
                      className="text-[10.5px] text-[var(--text)] tabular-nums"
                    >
                      {egoSpeedFormatted}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(
                      [
                        ['collapsed', t('sheetCollapse')],
                        ['half', t('sheetHalf')],
                        ['full', t('sheetExpand')],
                      ] as const
                    ).map(([stateKey, label]) => (
                      <button
                        key={stateKey}
                        type="button"
                        data-testid={`sheet-state-${stateKey}`}
                        aria-pressed={sheetState === stateKey}
                        onClick={() => setSheetState(stateKey)}
                        className={`min-h-[40px] px-2 rounded-md text-[10px] font-mono-tech cursor-pointer transition-colors duration-150 ${
                          sheetState === stateKey
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Independent Scroll Body */}
              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain tad-scroll"
              >
                {renderInspectorBody(false)}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
