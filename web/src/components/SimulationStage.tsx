import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SceneCanvas } from './SceneCanvas';
import {
  ENTITY_TYPE_LABELS,
  formatEventKind,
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
  DimensionsConfig,
  EhmiOverrideMode,
  HoveredEntity,
  OverlayFlags,
  PolicyId,
  PolicyKpis,
  RoadGeometry,
  ScenarioMeta,
  ScenarioTrajectoryFile,
  SimEntityState,
  SimFrame,
  ThemeMode,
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
  onChangePolicy: (policy: PolicyId) => void;
  onChangeCameraMode: (mode: CameraMode) => void;
  onToggleOverlay: (key: keyof OverlayFlags) => void;
  onSelectScenario: (code: string) => void;
  onOpenCommandPalette: () => void;
}

const POLICY_IDS: PolicyId[] = [
  'fixed_priority',
  'conservative_wait',
  'cost_backoff',
  'ehmi_intent',
];

const SPEEDS = [0.5, 1, 2] as const;

const TRAJECTORY_BASE = `${import.meta.env.BASE_URL}data/trajectories/`;

// Module-level trajectory cache so revisiting scenarios is instant
const trajectoryCache = new Map<string, ScenarioTrajectoryFile>();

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

    return {
      id: e0.id,
      x: e0.x + (e1.x - e0.x) * alpha,
      y: e0.y + (e1.y - e0.y) * alpha,
      heading: lerpAngle(e0.heading, e1.heading, alpha),
      speed: e0.speed + (e1.speed - e0.speed) * alpha,
      steer: e0.steer + (e1.steer - e0.steer) * alpha,
      state: alpha < 0.5 ? e0.state : e1.state,
      ehmi,
      siren: alpha < 0.5 ? e0.siren : e1.siren,
      turn_signal: alpha < 0.5 ? e0.turn_signal : e1.turn_signal,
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

export function SimulationStage({
  theme,
  scenario,
  scenarios,
  roadGeometry,
  dimensions,
  policy,
  cameraMode,
  overlays,
  onChangePolicy,
  onChangeCameraMode,
  onToggleOverlay,
  onSelectScenario,
  onOpenCommandPalette,
}: SimulationStageProps) {
  const { t, locale } = useT();

  const [trajectory, setTrajectory] = useState<ScenarioTrajectoryFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [playheadSec, setPlayheadSec] = useState(2.8);
  const [uiFrame, setUiFrame] = useState<SimFrame | null>(null);
  const [railOpen, setRailOpen] = useState(true);
  const [hoveredEntity, setHoveredEntity] = useState<HoveredEntity | null>(null);

  // Interactive telemetry signal controls
  const [detectRate, setDetectRate] = useState(0.85);
  const [misreadRate, setMisreadRate] = useState(0.08);
  const [ehmiOverride, setEhmiOverride] = useState<EhmiOverrideMode>('auto');

  const code = scenario?.code ?? 'S31';
  const playheadRef = useRef<number>(2.8);
  const lastUiSyncRef = useRef<number>(0);

  const handleHoverEntity = useCallback((info: HoveredEntity | null) => {
    setHoveredEntity(info);
    useSimStore.getState().setHoveredEntity(info);
  }, []);

  // Push scenario climate to shared simStore for 3D WeatherClimateRig & Occlusion
  useEffect(() => {
    useSimStore.getState().setActiveClimate(scenario?.climate_profile ?? null);
  }, [scenario]);

  // Reset signal sliders when scenario defaults change
  useEffect(() => {
    const dp = scenario?.default_params;
    setDetectRate(typeof dp?.signal_detect_rate === 'number' ? dp.signal_detect_rate : 0.85);
    setMisreadRate(typeof dp?.signal_misread_rate === 'number' ? dp.signal_misread_rate : 0.08);
    setEhmiOverride('auto');
    handleHoverEntity(null);
  }, [code, scenario, handleHoverEntity]);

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

  const policyData = trajectory?.policies?.[policy] ?? null;
  const duration = trajectory?.duration ?? 12.0;
  const dt = trajectory?.dt ?? 0.1;

  // Immediate sync helper when trajectory/policy/ehmiOverride/scrub changes
  const pushSnapshot = useCallback(
    (sec: number, syncReact: boolean) => {
      const actors = trajectory?.actors ?? [];
      if (!policyData?.frames?.length) {
        useSimStore.getState().setLiveSnapshot(null, actors);
        if (syncReact) setUiFrame(null);
        return;
      }
      const frame = interpolateFrame(policyData.frames, sec, dt, ehmiOverride);
      useSimStore.getState().setLiveSnapshot(frame, actors);
      if (syncReact) {
        setPlayheadSec(sec);
        setUiFrame(frame);
      }
    },
    [policyData, trajectory, dt, ehmiOverride]
  );

  // Sync immediately when policy, trajectory, or ehmiOverride updates
  useEffect(() => {
    const clamped = Math.max(0, Math.min(playheadRef.current, duration));
    playheadRef.current = clamped;
    pushSnapshot(clamped, true);
  }, [pushSnapshot, duration]);

  // High-frequency rAF playback loop: pushes 60fps frames into useSimStore.getState()
  // with zero per-frame React state updates; UI scrubber/telemetry syncs at ~12 Hz.
  const lastRafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || !policyData?.frames?.length) {
      lastRafRef.current = null;
      return;
    }

    let rafId = 0;
    const actors = trajectory?.actors ?? [];

    const tick = (now: number) => {
      if (lastRafRef.current !== null) {
        const deltaSec = Math.min(0.1, (now - lastRafRef.current) / 1000);
        let next = playheadRef.current + deltaSec * speed;
        if (next >= duration) next -= duration;
        playheadRef.current = next;

        const frame = interpolateFrame(policyData.frames, next, dt, ehmiOverride);
        useSimStore.getState().setLiveSnapshot(frame, actors);

        if (now - lastUiSyncRef.current >= 80) {
          lastUiSyncRef.current = now;
          setPlayheadSec(next);
          setUiFrame(frame);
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
  }, [playing, speed, duration, dt, policyData, trajectory, ehmiOverride]);

  const handleScrub = useCallback(
    (nextSec: number) => {
      setPlaying(false);
      playheadRef.current = nextSec;
      lastUiSyncRef.current = performance.now();
      pushSnapshot(nextSec, true);
    },
    [pushSnapshot]
  );

  const egoEntity = useMemo(
    () => uiFrame?.entities.find((e) => e.id === 'EGO') ?? null,
    [uiFrame]
  );

  // Compute signal-adjusted KPIs transparently when user adjusts sensitivity sliders
  const baselineDetect = scenario?.default_params?.signal_detect_rate ?? 0.85;
  const baselineMisread = scenario?.default_params?.signal_misread_rate ?? 0.08;
  const isAdjusted =
    Math.abs(detectRate - baselineDetect) > 0.015 ||
    Math.abs(misreadRate - baselineMisread) > 0.015 ||
    ehmiOverride !== 'auto';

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

    const riskMult = Math.max(
      0.35,
      (1 + detectDelta * 0.65 + misreadDelta * 0.95) * ehmiFactor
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

  const hasDeadlock = (uiFrame?.wait_edges?.length ?? 0) > 0;
  const scenarioTitle = scenario
    ? pickText(locale, scenario.name_en, scenario.name, code)
    : code;
  const climate = scenario?.climate_profile ?? null;
  const weatherText = climate
    ? `${WEATHER_LABELS[locale][climate.weather]} · ${TIME_OF_DAY_LABELS[locale][climate.time_of_day]}`
    : null;
  const clearWidthM =
    roadGeometry?.metadata?.clear_width_m ??
    scenario?.road_blueprint?.clear_width_m ??
    scenario?.road_spec?.clear_width_m;
  const activePolicyShort = POLICY_LABELS[locale][policy].short;

  return (
    <section
      id="stage"
      data-testid="stage-section"
      data-scenario-code={code}
      data-camera-mode={cameraMode}
      className="py-24 lg:py-28 border-b border-[var(--border)]"
    >
      {/* Stage Top Header */}
      <div className="max-w-[1440px] mx-auto px-6 lg:px-10 mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono-tech text-[11px] tracking-[0.18em] text-[var(--text-muted)] uppercase flex items-center gap-3">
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
          </div>
          <h2 className="font-display text-[clamp(1.6rem,2.8vw,2.4rem)] text-[var(--text)] mt-2">
            {scenarioTitle}
          </h2>
        </div>

        <div className="flex items-center gap-4 font-mono-tech text-[11px]">
          <button
            type="button"
            onClick={() => handleStepScenario(-1)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {t('stagePrev')}
          </button>
          <button
            type="button"
            onClick={() => handleStepScenario(1)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            {t('stageNext')}
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer"
          >
            {t('stageSwitch')}
          </button>
        </div>
      </div>

      {/* Full-Bleed Architectural Stage Frame */}
      <div className="max-w-[1440px] mx-auto px-4 lg:px-8">
        <div className="relative flex flex-col lg:flex-row border border-[var(--border)] bg-[var(--surface)] min-h-[76vh] lg:h-[78vh] lg:max-h-[860px] overflow-hidden">
          {/* WebGL 1:1 Metric Canvas Viewport (>=72% stage width) */}
          <div
            data-lenis-prevent
            className="relative flex-1 min-w-0 h-[62vh] lg:h-full bg-[var(--bg)]"
          >
            <SceneCanvas
              theme={theme}
              cameraMode={cameraMode}
              overlays={overlays}
              scenario={scenario}
              roadGeometry={roadGeometry}
              actors={trajectory?.actors ?? []}
              frame={uiFrame}
              dimensions={dimensions}
              onHoverEntity={handleHoverEntity}
            />

            {/* Top-Left Minimal Monospace HUD (no stacked road pills) */}
            <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-1.5 font-mono-tech text-[11px]">
              <div className="px-2.5 py-1 bg-[var(--surface-elevated)] backdrop-blur-sm border border-[var(--border)] text-[var(--text)] inline-flex items-center gap-2.5 w-fit">
                <span>{code}</span>
                <span className="opacity-35">|</span>
                <span>{cameraMode.toUpperCase()}</span>
                <span className="opacity-35">|</span>
                <span className="text-[var(--text-muted)]">{activePolicyShort}</span>
              </div>

              {weatherText && (
                <div className="px-2.5 py-1 bg-[var(--surface-elevated)] backdrop-blur-sm border border-[var(--border)] text-[var(--text-muted)] inline-flex items-center gap-2 w-fit text-[10.5px]">
                  <span>{t('railWeatherLabel')}</span>
                  <span className="opacity-35">|</span>
                  <span className="text-[var(--text)]">{weatherText}</span>
                </div>
              )}

              {hasDeadlock && (
                <div
                  className="px-2.5 py-1 bg-[var(--surface-elevated)] border border-[var(--border)] w-fit"
                  style={{ color: 'var(--alert)' }}
                >
                  {t('hudDeadlockPrefix')}
                  {uiFrame?.wait_edges.length}
                  {t('hudDeadlockSuffix')}
                </div>
              )}

              {egoEntity?.ehmi && (
                <div
                  className="px-2.5 py-1 bg-[var(--surface-elevated)] border border-[var(--border)] w-fit"
                  style={{ color: 'var(--ehmi)' }}
                >
                  {t('hudEhmiActive')}
                </div>
              )}
            </div>

            {/* Clean Corner Hover Tooltip (replaces cluttered on-road pills) */}
            {hoveredEntity && (
              <div
                data-testid="entity-hover-tooltip"
                className="pointer-events-none absolute top-4 right-4 z-20 min-w-[210px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] backdrop-blur-md px-3.5 py-3 font-mono-tech text-[11px]"
              >
                <div className="flex items-center justify-between gap-4 pb-2 border-b border-[var(--border)]">
                  <span className="text-[var(--text)] font-medium">
                    {pickText(
                      locale,
                      hoveredEntity.label_en,
                      hoveredEntity.label,
                      hoveredEntity.id
                    )}
                  </span>
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    {ENTITY_TYPE_LABELS[locale][hoveredEntity.type] ?? hoveredEntity.type}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">{t('hoverSpeed')}</span>
                    <span className="text-[var(--text)] tabular-nums">
                      {hoveredEntity.speed.toFixed(2)} m/s
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">{t('hoverState')}</span>
                    <span
                      style={{
                        color:
                          hoveredEntity.state === 'deadlock'
                            ? 'var(--alert)'
                            : hoveredEntity.state === 'yielding'
                            ? 'var(--ehmi)'
                            : 'var(--text)',
                      }}
                    >
                      {MOTION_STATE_LABELS[locale][hoveredEntity.state] ??
                        hoveredEntity.state}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">{t('hoverEhmi')}</span>
                    <span
                      style={{
                        color: hoveredEntity.ehmi ? 'var(--ehmi)' : 'var(--text-muted)',
                      }}
                    >
                      {hoveredEntity.ehmi ? t('hoverEhmiOn') : t('hoverEhmiOff')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Loading / Error Indicator */}
            {(loading || loadError) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg)]/40">
                <div className="px-4 py-2 border border-[var(--border-strong)] bg-[var(--surface)] font-mono-tech text-[11px] text-[var(--text-muted)]">
                  {loadError
                    ? `${t('trajectoryErrorPrefix')}${code}${t('trajectoryErrorMid')}${loadError}${t('trajectoryErrorSuffix')}`
                    : `${t('loadingTrajectoryPrefix')}${code}${t('loadingTrajectorySuffix')}`}
                </div>
              </div>
            )}

            {/* Bottom Minimal Translucent Monospace Dock */}
            <div className="absolute bottom-4 left-4 right-4 z-20 border border-[var(--border-strong)] bg-[var(--surface-elevated)] backdrop-blur-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 font-mono-tech text-[11px]">
              {/* Left Playback Controls + Timeline Scrubber */}
              <div className="flex items-center gap-3 flex-1 min-w-[260px]">
                <button
                  type="button"
                  data-testid="play-pause"
                  aria-pressed={playing}
                  onClick={() => setPlaying((p) => !p)}
                  className="text-[var(--text)] hover:opacity-70 transition-opacity cursor-pointer shrink-0"
                >
                  {playing ? t('dockPause') : t('dockPlay')}
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSpeed(s)}
                      className={`px-1 transition-colors cursor-pointer ${
                        speed === s
                          ? 'text-[var(--text)] underline underline-offset-4'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>

                <div className="flex-1 flex items-center gap-2.5 min-w-[110px]">
                  <input
                    type="range"
                    min={0}
                    max={duration}
                    step={0.05}
                    value={playheadSec}
                    aria-label={t('dockScrubberAria')}
                    onChange={(e) => handleScrub(parseFloat(e.target.value))}
                    className="tad-slider"
                  />
                  <span className="text-[var(--text)] tabular-nums shrink-0 text-[11px]">
                    {playheadSec.toFixed(1).padStart(4, '0')}s / {duration.toFixed(1)}s
                  </span>
                </div>
              </div>

              {/* Right Camera & Overlay Toggles */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="camera-2d"
                    aria-pressed={cameraMode === '2d'}
                    onClick={() => onChangeCameraMode('2d')}
                    className={`cursor-pointer transition-colors ${
                      cameraMode === '2d'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t('dockCam2d')}
                  </button>
                  <button
                    type="button"
                    data-testid="camera-25d"
                    aria-pressed={cameraMode === '2.5d'}
                    onClick={() => onChangeCameraMode('2.5d')}
                    className={`cursor-pointer transition-colors ${
                      cameraMode === '2.5d'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t('dockCam25d')}
                  </button>
                </div>

                <span className="opacity-25 hidden sm:inline">|</span>

                <button
                  type="button"
                  data-testid="toggle-obb"
                  aria-pressed={overlays.obb}
                  onClick={() => onToggleOverlay('obb')}
                  className={`cursor-pointer transition-colors ${
                    overlays.obb
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {overlays.obb ? t('dockObbOn') : t('dockObbOff')}
                </button>

                <button
                  type="button"
                  data-testid="toggle-lanes"
                  aria-pressed={overlays.lanes}
                  onClick={() => onToggleOverlay('lanes')}
                  className={`cursor-pointer transition-colors ${
                    overlays.lanes
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {overlays.lanes ? t('dockLanesOn') : t('dockLanesOff')}
                </button>

                <button
                  type="button"
                  data-testid="toggle-occlusion"
                  aria-pressed={overlays.occlusion}
                  onClick={() => onToggleOverlay('occlusion')}
                  className={`cursor-pointer transition-colors ${
                    overlays.occlusion
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {overlays.occlusion ? t('dockOcclusionOn') : t('dockOcclusionOff')}
                </button>

                <button
                  type="button"
                  data-testid="toggle-meters"
                  aria-pressed={overlays.meters}
                  onClick={() => onToggleOverlay('meters')}
                  className={`cursor-pointer transition-colors ${
                    overlays.meters
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {overlays.meters ? t('dockMetersOn') : t('dockMetersOff')}
                </button>

                <button
                  type="button"
                  data-testid="toggle-rail"
                  aria-pressed={railOpen}
                  onClick={() => setRailOpen((r) => !r)}
                  className={`cursor-pointer transition-colors ${
                    railOpen
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {t('dockRail')}
                </button>
              </div>
            </div>
          </div>

          {/* Slender Collapsible 280px Right Telemetry Rail */}
          {railOpen && (
            <aside
              data-lenis-prevent
              data-testid="telemetry-rail"
              className="w-full lg:w-[280px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--bg)] flex flex-col overflow-y-auto tad-scroll"
            >
              {/* Scenario Summary */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="flex items-center justify-between font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                  <span>
                    {t('railTelemetryPrefix')}
                    {code}
                  </span>
                  <span>{t('railZeroCollisions')}</span>
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--text)] leading-snug truncate">
                  {scenarioTitle}
                </div>
                <div className="mt-0.5 font-mono-tech text-[10px] text-[var(--text-muted)] truncate">
                  {locale === 'en'
                    ? scenario?.road_blueprint?.blueprint_id ?? scenario?.template_id ?? code
                    : pickText(locale, scenario?.category_label_en, scenario?.category_label, code)}
                  {typeof clearWidthM === 'number'
                    ? ` · ${clearWidthM.toFixed(2)}${t('railClearWidthSuffix')}`
                    : ''}
                </div>
              </div>

              {/* Tabular-Nums KPIs */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="flex items-center justify-between font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-2">
                  <span>{t('railMetricsHeading')}</span>
                  {isAdjusted && (
                    <span className="text-[var(--ehmi)]">{t('railMetricsAdjusted')}</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 font-mono-tech">
                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      {t('kpiDeadlockRate')}
                    </div>
                    <div
                      className="text-[14px] tabular-nums"
                      style={{
                        color:
                          displayedKpis.deadlock_rate >= 20
                            ? 'var(--alert)'
                            : 'var(--text)',
                      }}
                    >
                      {displayedKpis.deadlock_rate.toFixed(1)}%
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      {t('kpiMeanRecovery')}
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.mean_recovery_sec.toFixed(2)}s
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      {t('kpiP95Wait')}
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.p95_wait_sec.toFixed(2)}s
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      {t('kpiMinTtc')}
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.min_ttc_sec.toFixed(2)}s
                    </div>
                  </div>
                </div>

                {/* Live EGO Speed Readout */}
                <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10.5px]">
                  <span className="text-[var(--text-muted)]">{t('kpiLiveEgoSpeed')}</span>
                  <span className="text-[var(--text)] tabular-nums">
                    {egoEntity ? `${egoEntity.speed.toFixed(2)} m/s` : '0.00 m/s'}
                  </span>
                </div>
              </div>

              {/* 4-Policy Selector */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-1.5">
                  {t('railPolicyHeading')}
                </div>
                <div className="space-y-0.5">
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
                        className={`w-full py-1 px-2 flex items-center justify-between text-left font-mono-tech text-[10.5px] border transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]'
                            : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="truncate">
                          {active ? '● ' : '○ '}
                          {pLabel.full}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Signal Sensitivity & eHMI Override Controls */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)] space-y-1.5">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                  {t('railSignalHeading')}
                </div>

                <div>
                  <div className="flex justify-between font-mono-tech text-[10.5px]">
                    <span className="text-[var(--text-muted)]">
                      {t('signalDetectRate')}
                    </span>
                    <span className="text-[var(--text)] tabular-nums">
                      {detectRate.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={detectRate}
                    aria-label={t('signalDetectAria')}
                    onChange={(e) => setDetectRate(parseFloat(e.target.value))}
                    className="tad-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-mono-tech text-[10.5px]">
                    <span className="text-[var(--text-muted)]">
                      {t('signalMisreadRate')}
                    </span>
                    <span className="text-[var(--text)] tabular-nums">
                      {misreadRate.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.0}
                    max={0.5}
                    step={0.02}
                    value={misreadRate}
                    aria-label={t('signalMisreadAria')}
                    onChange={(e) => setMisreadRate(parseFloat(e.target.value))}
                    className="tad-slider"
                  />
                </div>

                <div className="flex items-center justify-between font-mono-tech text-[10.5px] pt-0.5">
                  <span className="text-[var(--text-muted)]">
                    {t('signalEhmiOverride')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(['auto', 'on', 'off'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setEhmiOverride(m)}
                        className={`cursor-pointer ${
                          ehmiOverride === m
                            ? 'text-[var(--ehmi)] underline underline-offset-4'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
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
              <div className="px-3.5 py-2.5 flex-1">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-1.5">
                  {t('railEventLogPrefix')}
                  {policyData?.events?.length ?? 0}
                  {t('railEventLogSuffix')}
                </div>
                <div className="space-y-1 font-mono-tech text-[10.5px]">
                  {(policyData?.events ?? []).length === 0 ? (
                    <div className="text-[var(--text-muted)] text-[10.5px]">
                      {t('railNoEvents')}
                    </div>
                  ) : (
                    policyData!.events.map((ev, i) => {
                      const isPast = ev.t <= playheadSec + 0.05;
                      const color =
                        ev.severity === 'alert'
                          ? 'var(--alert)'
                          : ev.severity === 'yield'
                          ? 'var(--ehmi)'
                          : 'var(--text-muted)';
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
                          className={`w-full text-left py-1 border-b border-[var(--border)] transition-opacity cursor-pointer ${
                            isPast ? 'opacity-100' : 'opacity-45 hover:opacity-85'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="tabular-nums text-[var(--text)]">
                              {ev.t.toFixed(1).padStart(4, '0')}s
                            </span>
                            <span className="opacity-35">·</span>
                            <span className="text-[var(--text)]">{ev.actor_id}</span>
                            <span className="opacity-35">·</span>
                            <span style={{ color }}>
                              {formatEventKind(locale, ev.kind)}
                            </span>
                          </div>
                          <div className="text-[9.5px] text-[var(--text-muted)] mt-0.5 leading-snug line-clamp-2 break-words">
                            {evMsg}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}
