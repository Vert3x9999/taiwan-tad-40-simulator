import { useEffect, useMemo, useRef, useState } from 'react';
import { SceneCanvas } from './SceneCanvas';
import type {
  CameraMode,
  DimensionsConfig,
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

const POLICIES: { id: PolicyId; label: string; zh: string }[] = [
  { id: 'fixed_priority', label: 'fixed_priority', zh: '固定路權規則' },
  { id: 'conservative_wait', label: 'conservative_wait', zh: '保守停等防禦' },
  { id: 'cost_backoff', label: 'cost_backoff', zh: '成本倒車退讓' },
  { id: 'ehmi_intent', label: 'ehmi_intent', zh: 'eHMI 意圖協商' },
];

const SPEEDS = [0.5, 1, 2] as const;

type EhmiOverrideMode = 'auto' | 'on' | 'off';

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
  const [trajectory, setTrajectory] = useState<ScenarioTrajectoryFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [playheadSec, setPlayheadSec] = useState(2.8);
  const [railOpen, setRailOpen] = useState(true);
  const [hoveredEntity, setHoveredEntity] = useState<HoveredEntity | null>(null);

  // Interactive telemetry signal controls
  const [detectRate, setDetectRate] = useState(0.85);
  const [misreadRate, setMisreadRate] = useState(0.08);
  const [ehmiOverride, setEhmiOverride] = useState<EhmiOverrideMode>('auto');

  const code = scenario?.code ?? 'S31';

  // Reset signal sliders when scenario defaults change
  useEffect(() => {
    const dp = scenario?.default_params;
    setDetectRate(typeof dp?.signal_detect_rate === 'number' ? dp.signal_detect_rate : 0.85);
    setMisreadRate(typeof dp?.signal_misread_rate === 'number' ? dp.signal_misread_rate : 0.08);
    setEhmiOverride('auto');
    setHoveredEntity(null);
  }, [code, scenario]);

  // Fetch /data/trajectories/{code}.json on demand with in-memory cache
  useEffect(() => {
    let cancelled = false;
    const cached = trajectoryCache.get(code);
    if (cached) {
      setTrajectory(cached);
      setLoading(false);
      setLoadError(null);
      setPlayheadSec(Math.min(3.2, cached.duration * 0.35));
      return;
    }

    setLoading(true);
    setLoadError(null);

    fetch(`/data/trajectories/${code}.json`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json() as Promise<ScenarioTrajectoryFile>;
      })
      .then((data) => {
        if (cancelled) return;
        trajectoryCache.set(code, data);
        setTrajectory(data);
        setPlayheadSec(Math.min(3.2, data.duration * 0.35));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Load failed');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  const policyData = trajectory?.policies?.[policy] ?? null;
  const duration = trajectory?.duration ?? 12.0;
  const dt = trajectory?.dt ?? 0.1;

  // Smooth rAF playback loop
  const lastRafRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || !policyData?.frames?.length) {
      lastRafRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastRafRef.current !== null) {
        const deltaSec = Math.min(0.1, (now - lastRafRef.current) / 1000);
        setPlayheadSec((prev) => {
          const next = prev + deltaSec * speed;
          return next >= duration ? next - duration : next;
        });
      }
      lastRafRef.current = now;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      lastRafRef.current = null;
    };
  }, [playing, speed, duration, policyData]);

  const currentFrame = useMemo(() => {
    if (!policyData?.frames?.length) return null;
    return interpolateFrame(policyData.frames, playheadSec, dt, ehmiOverride);
  }, [policyData, playheadSec, dt, ehmiOverride]);

  const egoEntity = useMemo(
    () => currentFrame?.entities.find((e) => e.id === 'EGO') ?? null,
    [currentFrame]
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

  const hasDeadlock = (currentFrame?.wait_edges?.length ?? 0) > 0;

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
            <span>STAGE // 1:1 METRIC SIMULATION</span>
            <span className="opacity-40">/</span>
            <span className="text-[var(--text)]">{code}</span>
            {scenario && (
              <>
                <span className="opacity-40">/</span>
                <span className={scenario.is_official_scope ? '' : 'text-[var(--ehmi)]'}>
                  {scenario.is_official_scope ? '官方揭露核心維度' : '研究延伸細分情境'}
                </span>
              </>
            )}
          </div>
          <h2 className="font-display text-[clamp(1.6rem,2.8vw,2.4rem)] text-[var(--text)] mt-2">
            {scenario?.name ?? code}
          </h2>
        </div>

        <div className="flex items-center gap-4 font-mono-tech text-[11px]">
          <button
            type="button"
            onClick={() => handleStepScenario(-1)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            [ ← prev ]
          </button>
          <button
            type="button"
            onClick={() => handleStepScenario(1)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            [ next → ]
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="text-[var(--text)] hover:opacity-75 transition-opacity cursor-pointer"
          >
            [ ⌘K switch ]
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
              frame={currentFrame}
              dimensions={dimensions}
              onHoverEntity={setHoveredEntity}
            />

            {/* Top-Left Minimal Monospace HUD (no stacked road pills) */}
            <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-1.5 font-mono-tech text-[11px]">
              <div className="px-2.5 py-1 bg-[var(--surface-elevated)] backdrop-blur-sm border border-[var(--border)] text-[var(--text)] inline-flex items-center gap-2.5 w-fit">
                <span>{code}</span>
                <span className="opacity-35">|</span>
                <span>{cameraMode.toUpperCase()}</span>
                <span className="opacity-35">|</span>
                <span className="text-[var(--text-muted)]">{policy}</span>
              </div>

              {hasDeadlock && (
                <div
                  className="px-2.5 py-1 bg-[var(--surface-elevated)] border border-[var(--border)] w-fit"
                  style={{ color: 'var(--alert)' }}
                >
                  ● WAIT-FOR DEADLOCK ({currentFrame?.wait_edges.length})
                </div>
              )}

              {egoEntity?.ehmi && (
                <div
                  className="px-2.5 py-1 bg-[var(--surface-elevated)] border border-[var(--border)] w-fit"
                  style={{ color: 'var(--ehmi)' }}
                >
                  ◆ eHMI INTENT SIGNAL ACTIVE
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
                    {hoveredEntity.id}
                  </span>
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    {hoveredEntity.type}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[11px]">
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">SPEED</span>
                    <span className="text-[var(--text)] tabular-nums">
                      {hoveredEntity.speed.toFixed(2)} m/s
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">STATE</span>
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
                      {hoveredEntity.state.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-[var(--text-muted)]">eHMI</span>
                    <span
                      style={{
                        color: hoveredEntity.ehmi ? 'var(--ehmi)' : 'var(--text-muted)',
                      }}
                    >
                      {hoveredEntity.ehmi ? 'ACTIVE' : 'OFF'}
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
                    ? `[ trajectory ${code} unavailable: ${loadError} ]`
                    : `[ loading 10Hz metric trajectory ${code}... ]`}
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
                  onClick={() => setPlaying((p) => !p)}
                  className="text-[var(--text)] hover:opacity-70 transition-opacity cursor-pointer shrink-0"
                >
                  {playing ? '[ pause ]' : '[ play ]'}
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
                    aria-label="Simulation timeline scrubber"
                    onChange={(e) => {
                      setPlaying(false);
                      setPlayheadSec(parseFloat(e.target.value));
                    }}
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
                    onClick={() => onChangeCameraMode('2d')}
                    className={`cursor-pointer transition-colors ${
                      cameraMode === '2d'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    [ 2d ]
                  </button>
                  <button
                    type="button"
                    data-testid="camera-25d"
                    onClick={() => onChangeCameraMode('2.5d')}
                    className={`cursor-pointer transition-colors ${
                      cameraMode === '2.5d'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    [ 2.5d ]
                  </button>
                </div>

                <span className="opacity-25 hidden sm:inline">|</span>

                <button
                  type="button"
                  data-testid="toggle-obb"
                  onClick={() => onToggleOverlay('obb')}
                  className={`cursor-pointer transition-colors ${
                    overlays.obb
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  [ obb: {overlays.obb ? 'on' : 'off'} ]
                </button>

                <button
                  type="button"
                  data-testid="toggle-lanes"
                  onClick={() => onToggleOverlay('lanes')}
                  className={`cursor-pointer transition-colors ${
                    overlays.lanes
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  [ lanes: {overlays.lanes ? 'on' : 'off'} ]
                </button>

                <button
                  type="button"
                  data-testid="toggle-occlusion"
                  onClick={() => onToggleOverlay('occlusion')}
                  className={`cursor-pointer transition-colors ${
                    overlays.occlusion
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  [ occlusion: {overlays.occlusion ? 'on' : 'off'} ]
                </button>

                <button
                  type="button"
                  data-testid="toggle-meters"
                  onClick={() => onToggleOverlay('meters')}
                  className={`cursor-pointer transition-colors ${
                    overlays.meters
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  [ meters: {overlays.meters ? 'on' : 'off'} ]
                </button>

                <button
                  type="button"
                  data-testid="toggle-rail"
                  onClick={() => setRailOpen((r) => !r)}
                  className={`cursor-pointer transition-colors ${
                    railOpen
                      ? 'text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  [ rail ]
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
                  <span>TELEMETRY // {code}</span>
                  <span>0 COLLISIONS</span>
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--text)] leading-snug truncate">
                  {scenario?.name ?? code}
                </div>
                <div className="mt-0.5 font-mono-tech text-[10px] text-[var(--text-muted)]">
                  {scenario?.template_id}
                  {roadGeometry?.metadata?.clear_width_m
                    ? ` · ${roadGeometry.metadata.clear_width_m.toFixed(2)}m clear`
                    : ''}
                </div>
              </div>

              {/* Tabular-Nums KPIs */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="flex items-center justify-between font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-2">
                  <span>RUN METRICS</span>
                  {isAdjusted && (
                    <span className="text-[var(--ehmi)]">ADJUSTED</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 font-mono-tech">
                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      DEADLOCK RATE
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
                      MEAN RECOVERY
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.mean_recovery_sec.toFixed(2)}s
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      P95 WAIT
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.p95_wait_sec.toFixed(2)}s
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[var(--text-muted)]">
                      MIN TTC
                    </div>
                    <div className="text-[14px] text-[var(--text)] tabular-nums">
                      {displayedKpis.min_ttc_sec.toFixed(2)}s
                    </div>
                  </div>
                </div>

                {/* Live EGO Speed Readout */}
                <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10.5px]">
                  <span className="text-[var(--text-muted)]">LIVE EGO SPEED</span>
                  <span className="text-[var(--text)] tabular-nums">
                    {egoEntity ? `${egoEntity.speed.toFixed(2)} m/s` : '0.00 m/s'}
                  </span>
                </div>
              </div>

              {/* 4-Policy Selector */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-1.5">
                  NEGOTIATION POLICY
                </div>
                <div className="space-y-0.5">
                  {POLICIES.map((p) => {
                    const active = policy === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`policy-${p.id}`}
                        onClick={() => onChangePolicy(p.id)}
                        className={`w-full py-1 px-2 flex items-center justify-between text-left font-mono-tech text-[10.5px] border transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]'
                            : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="truncate">
                          {active ? '● ' : '○ '}
                          {p.label}
                        </span>
                        <span className="text-[9.5px] opacity-70 shrink-0 ml-2">
                          {p.zh}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Signal Sensitivity & eHMI Override Controls */}
              <div className="px-3.5 py-2.5 border-b border-[var(--border)] space-y-1.5">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase">
                  SIGNAL SENSITIVITY
                </div>

                <div>
                  <div className="flex justify-between font-mono-tech text-[10.5px]">
                    <span className="text-[var(--text-muted)]">detect_rate</span>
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
                    aria-label="Signal detection rate"
                    onChange={(e) => setDetectRate(parseFloat(e.target.value))}
                    className="tad-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-mono-tech text-[10.5px]">
                    <span className="text-[var(--text-muted)]">misread_rate</span>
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
                    aria-label="Signal misread rate"
                    onChange={(e) => setMisreadRate(parseFloat(e.target.value))}
                    className="tad-slider"
                  />
                </div>

                <div className="flex items-center justify-between font-mono-tech text-[10.5px] pt-0.5">
                  <span className="text-[var(--text-muted)]">ehmi_override</span>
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
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Structured Event Log */}
              <div className="px-3.5 py-2.5 flex-1">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[var(--text-muted)] uppercase mb-1.5">
                  EVENT LOG ({policyData?.events?.length ?? 0})
                </div>
                <div className="space-y-1 font-mono-tech text-[10.5px]">
                  {(policyData?.events ?? []).length === 0 ? (
                    <div className="text-[var(--text-muted)] text-[10.5px]">
                      — no discrete events logged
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
                      return (
                        <button
                          key={`${ev.t}-${ev.actor_id}-${i}`}
                          type="button"
                          onClick={() => {
                            setPlaying(false);
                            setPlayheadSec(ev.t);
                          }}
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
                            <span style={{ color }}>{ev.kind.toUpperCase()}</span>
                          </div>
                          <div className="text-[9.5px] text-[var(--text-muted)] mt-0.5 leading-tight truncate">
                            {ev.message}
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
